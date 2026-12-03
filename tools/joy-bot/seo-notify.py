#!/usr/bin/python3
"""Posts the weekly Naver search report to the #마케팅 Slack channel as the joyalarm bot, with Block Kit.

Usage:
  seo-notify.py [--dry-run] [< insights.json]

Reads state/seo-latest.json (written by seo-fetch.mjs). Optional stdin is {"insights": ["...", ...]}: two or
three short observations the bot writes from the numbers. Keywords that were not in the previous week's top 30
are marked 🆕, comparing against the last report kept in state/seo-history/. --dry-run prints the blocks
instead of posting. After a successful post the report is copied into state/seo-history/<latestDate>.json.

The bot token is read from the macOS keychain (service joy-bot-slack) at run time.
"""

import datetime
import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

CHANNEL = "C0BAN5MU2R5"
STATE = Path.home() / ".orca/bots/joy-bot/state"
LATEST = STATE / "seo-latest.json"
HISTORY = STATE / "seo-history"
REPO = Path("/Users/hyeonjun.cho/Documents/joylangcenter")
SITE = "https://joylangcenter.com"
KEYWORDS_SHOWN = 10
PAGES_SHOWN = 5
SPARK = "▁▂▃▄▅▆▇█"
WEEKDAYS = "월화수목금토일"


def token() -> str:
    done = subprocess.run(["security", "find-generic-password", "-s", "joy-bot-slack", "-w"],
                          capture_output=True, text=True)
    if done.returncode != 0 or not done.stdout.strip():
        sys.exit("slack token missing in keychain")
    return done.stdout.strip()


def esc(text) -> str:
    return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def frontmatter(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---"):
        return {}
    head = text.split("\n---", 1)[0]
    return {key: value.strip().strip("\"'") for key, value in re.findall(r"^(\w+):[ \t]*(.+)$", head, re.M)}


def page_titles() -> dict:
    """Site path → readable title, from the blog posts' and docs' frontmatter."""
    titles = {"/": "홈페이지 메인"}
    for mdx in (REPO / "blog").glob("*.mdx"):
        meta = frontmatter(mdx)
        if meta.get("slug") and meta.get("title"):
            titles[f"/blog/{meta['slug']}"] = meta["title"]
    docs = REPO / "docs"
    for mdx in docs.rglob("*.md*"):
        meta = frontmatter(mdx)
        folder = mdx.parent.relative_to(docs).as_posix()
        name = "" if mdx.stem == "index" else meta.get("slug", mdx.stem).lstrip("/")
        path = "/docs/" + "/".join(part for part in (folder if folder != "." else "", name) if part)
        title = meta.get("sidebar_label") or meta.get("title", "").split(" | ")[0]
        if title:
            titles[path] = title
    return titles


def change(ratio, unit: str = "%") -> str:
    if ratio is None:
        return ""
    arrow = "🔺" if ratio > 0 else "🔻" if ratio < 0 else "➖"
    return f"{arrow} {abs(ratio):g}{unit}"


def day(date: str) -> str:
    d = datetime.datetime.strptime(date, "%Y%m%d").date()
    return f"{d:%m.%d}({WEEKDAYS[d.weekday()]})"


def previous_keywords(latest_date: str) -> "set | None":
    if not HISTORY.exists():
        return None
    older = sorted(p for p in HISTORY.glob("*.json") if p.stem < latest_date)
    if not older:
        return None
    return {q["key"] for q in json.loads(older[-1].read_text(encoding="utf-8")).get("querys", [])}


def blocks_of(report: dict, insights: list) -> list:
    period, logs = report["period"], sorted(report.get("logs", []), key=lambda log: log["date"])
    span = f"{day(logs[0]['date'])} ~ {day(logs[-1]['date'])}" if logs else f"~ {day(report['latestDate'])}"
    known = previous_keywords(report["latestDate"])
    titles = page_titles()

    clicks = [log["clickCount"] for log in logs]
    top = max(clicks) if clicks and max(clicks) else 1
    spark = "".join(SPARK[round(c / top * (len(SPARK) - 1))] for c in clicks)
    daily = "  ".join(f"{day(log['date'])[3:5]}일 {log['clickCount']}" for log in logs)

    keyword_lines = []
    for n, q in enumerate(report["querys"][:KEYWORDS_SHOWN], 1):
        new = " 🆕" if known is not None and q["key"] not in known else ""
        keyword_lines.append(f"`{n:>2}` *{esc(q['key'])}*{new}   클릭 {q['clickCount']} · 노출 {q['exposeCount']:,} · CTR {q['ctr']:g}%")

    page_lines = []
    for n, u in enumerate(report["urls"][:PAGES_SHOWN], 1):
        path = u["key"].removeprefix(SITE) or "/"
        page_lines.append(f"`{n}` <{u['key']}|{esc(titles.get(path.rstrip('/') or '/', path))}>   클릭 {u['clickCount']} · 노출 {u['exposeCount']:,}")

    blocks = [
        {"type": "header", "text": {"type": "plain_text", "text": "📈 주간 네이버 검색 리포트", "emoji": True}},
        {"type": "context", "elements": [{"type": "mrkdwn", "text": f"🗓 {span}  |  joylangcenter.com  |  PC + Mobile  |  출처: 네이버 서치어드바이저"}]},
        {"type": "section", "fields": [
            {"type": "mrkdwn", "text": f"*👆 검색 클릭*\n*{period['clickCount']:,}*회  {change(period.get('prevClickRatio'))}"},
            {"type": "mrkdwn", "text": f"*👀 검색 노출*\n*{period['exposeCount']:,}*회  {change(period.get('prevExposeRatio'))}"},
            {"type": "mrkdwn", "text": f"*🎯 평균 CTR*\n*{period['ctr']:g}%*  {change(period.get('prevCtrRatio'))}"},
            {"type": "mrkdwn", "text": f"*📊 일별 클릭*\n`{spark}`"},
        ]},
        {"type": "context", "elements": [{"type": "mrkdwn", "text": f"증감은 지난 7일 대비  |  {daily}"}]},
        {"type": "divider"},
        {"type": "section", "text": {"type": "mrkdwn", "text": f"*🔎 검색 키워드 TOP {KEYWORDS_SHOWN}*\n" + "\n".join(keyword_lines)}},
        {"type": "section", "text": {"type": "mrkdwn", "text": f"*📄 많이 찾은 페이지 TOP {PAGES_SHOWN}*\n" + "\n".join(page_lines)}},
    ]
    if insights:
        blocks += [
            {"type": "divider"},
            {"type": "section", "text": {"type": "mrkdwn", "text": "*💡 이번 주 포인트*\n" + "\n".join(f"• {esc(i)}" for i in insights)}},
        ]
    legend = "🆕 지난주 TOP 30에 없던 키워드  |  " if known is not None else ""
    blocks.append({"type": "context", "elements": [{"type": "mrkdwn", "text": f"{legend}🤖 joy-bot이 매주 월요일 보내 드려요"}]})
    return blocks


def post(text: str, blocks: list) -> dict:
    request = urllib.request.Request(
        "https://slack.com/api/chat.postMessage",
        data=json.dumps({"channel": CHANNEL, "text": text, "blocks": blocks,
                         "unfurl_links": False, "unfurl_media": False}).encode(),
        headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json; charset=utf-8"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


def main() -> int:
    dry_run = "--dry-run" in sys.argv[1:]
    report = json.loads(LATEST.read_text(encoding="utf-8"))
    stdin = "" if sys.stdin.isatty() else sys.stdin.read().strip()
    insights = (json.loads(stdin).get("insights") or []) if stdin else []
    blocks = blocks_of(report, insights)
    text = f"📈 주간 네이버 검색 리포트 — 클릭 {report['period']['clickCount']:,} · 노출 {report['period']['exposeCount']:,}"
    if dry_run:
        print(json.dumps({"text": text, "blocks": blocks}, ensure_ascii=False, indent=1))
        return 0
    reply = post(text, blocks)
    if not reply.get("ok"):
        print(f"error: {reply.get('error')} {reply.get('response_metadata', '')}")
        return 1
    HISTORY.mkdir(parents=True, exist_ok=True)
    (HISTORY / f"{report['latestDate']}.json").write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
    print("ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
