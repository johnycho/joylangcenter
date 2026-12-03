// Fetches the last 7 days of Naver Search Advisor "콘텐츠 노출/클릭" for joylangcenter.com into
// ~/.orca/bots/joy-bot/state/seo-latest.json. Search Advisor has no public API, so this runs in the
// logged-in ego-browser and calls the console's own JSON API.
//
// Usage: ego-browser nodejs < seo-fetch.mjs
//
// If the Naver session has expired it signs in again with the account in the macOS keychain
// (service joy-bot-naver). A CAPTCHA or new-device check stops the run with SEO_FETCH_LOGIN_BLOCKED,
// since only a person can clear those.

const SITE = "https://joylangcenter.com";
const REPORT = `https://searchadvisor.naver.com/console/site/report/expose?site=${encodeURIComponent(SITE)}`;
const OUT = "/Users/hyeonjun.cho/.orca/bots/joy-bot/state/seo-latest.json";

const {execFileSync} = await import("node:child_process");
const fs = await import("node:fs/promises");

function keychain(...args) {
  return execFileSync("security", ["find-generic-password", "-s", "joy-bot-naver", ...args], {encoding: "utf8"});
}

async function signIn(page) {
  const account = keychain().match(/"acct"<blob>="([^"]+)"/)[1];
  const password = keychain("-w").trim();
  await page.fill('input[name="id"]', account);
  await page.fill('input[name="pw"]', password);
  const keep = await page.evaluate(() => document.querySelector("#keep, input[name='nvlong']")?.checked);
  if (keep === false) await page.click("text=로그인 상태 유지", {label: "check stay signed in"});
  await page.click('loc=role:button[name="로그인"]', {label: "submit naver login"});
  await page.waitForTimeout(4000);
}

const task = await taskSpace(`joy-bot seo report ${Date.now()}`);
try {
  const page = task.page("p1");
  await page.goto(REPORT, {timeout: 30000});
  await page.waitForTimeout(2500);
  if ((await page.url()).includes("nid.naver.com")) {
    await signIn(page);
    if (!(await page.url()).startsWith("https://searchadvisor.naver.com/")) {
      throw new Error(`SEO_FETCH_LOGIN_BLOCKED still at ${await page.url()}`);
    }
    await page.goto(REPORT, {timeout: 30000});
    await page.waitForTimeout(2500);
  }

  // The API path carries a per-site hash the console resolves itself; take it from the page's own request.
  await page.waitForFunction(
    () => performance.getEntriesByType("resource").some((e) => e.name.includes("/api-console/report/expose/")),
    undefined, {timeout: 20000});
  const seen = await page.evaluate(
    () => performance.getEntriesByType("resource").map((e) => e.name).find((u) => u.includes("/api-console/report/expose/")));
  const api = new URL(seen);
  api.searchParams.set("period", "7");
  api.searchParams.set("device", "d"); // PC + Mobile
  api.searchParams.set("topN", "30");

  const response = await page.fetch(api.toString(), {timeout: 20000});
  const body = JSON.parse(response.body);
  if (response.status !== 200 || body.code !== 0 || !body.items?.[0]) {
    throw new Error(`SEO_FETCH_API ${response.status} ${response.body.slice(0, 200)}`);
  }
  const report = {site: SITE, fetchedAt: new Date().toISOString(), latestDate: body.meta?.latestDate, ...body.items[0]};
  await fs.writeFile(OUT, JSON.stringify(report, null, 1));
  console.log(`SEO_FETCH_OK ${report.latestDate} keywords=${report.querys.length} urls=${report.urls.length}`);
} finally {
  await task.finish({keep: []});
}
