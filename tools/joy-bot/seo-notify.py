#!/usr/bin/python3
"""Posts the weekly Naver search report to the #마케팅 Slack channel as the joyalarm bot, with Block Kit.

Usage:
  seo-notify.py [--dry-run] [< insights.json]

Reads state/seo-latest.json (written by seo-fetch.mjs). Optional stdin is {"insights": ["...", ...]}: two or
three short observations the bot writes from the numbers. A site path written as {/blog/<slug>} in an insight
becomes a link titled with that page's real title. Keywords that were not in the previous week's top 30
are marked 🆕, comparing against the last report kept in state/seo-history/. Rankings go in Block Kit tables and
the daily clicks in a bar chart image rendered by QuickChart (only the dates and click counts go to it). --dry-run prints the blocks
instead of posting. After a successful post the report is copied into state/seo-history/<latestDate>.json.

The bot token is read from the macOS keychain (service joy-bot-slack) at run time.
"""

import datetime
import json
import re
import subprocess
import sys
import urllib.parse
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
CHART = "https://quickchart.io/chart"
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


def change(ratio) -> str:
    if ratio is None:
        return ""
    arrow = "🔺" if ratio > 0 else "🔻" if ratio < 0 else "➖"
    return f"{arrow} {abs(ratio):g}%"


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


def text_cell(text) -> dict:
    return {"type": "raw_text", "text": str(text)}


def bold_cell(text) -> dict:
    return {"type": "rich_text", "elements": [{"type": "rich_text_section", "elements": [
        {"type": "text", "text": str(text), "style": {"bold": True}}]}]}


def link_cell(text: str, url: str) -> dict:
    return {"type": "rich_text", "elements": [{"type": "rich_text_section", "elements": [
        {"type": "link", "text": text, "url": url}]}]}


def table(header: list, rows: list, aligns: list) -> dict:
    return {"type": "table",
            "column_settings": [{"align": align, "is_wrapped": align == "left"} for align in aligns],
            "rows": [[bold_cell(h) for h in header]] + rows}


def chart_url(logs: list) -> str:
    """A bar chart of daily clicks, each date labelled with its weekday, as in 12/01(월)."""
    config = {
        "type": "bar",
        "data": {"labels": [f"{log['date'][4:6]}/{log['date'][6:]}({WEEKDAYS[datetime.datetime.strptime(log['date'], '%Y%m%d').weekday()]})"
                            for log in logs],
                 "datasets": [{"data": [log["clickCount"] for log in logs], "backgroundColor": "#f39c12"}]},
        "options": {"legend": {"display": False}, "layout": {"padding": {"top": 30}},
                    "scales": {"yAxes": [{"ticks": {"beginAtZero": True, "precision": 0, "fontSize": 14}}],
                               "xAxes": [{"ticks": {"fontSize": 14}, "gridLines": {"display": False}}]},
                    "plugins": {"datalabels": {"anchor": "end", "align": "top", "color": "#333",
                                               "font": {"size": 16, "weight": "bold"}}}},
    }
    query = {"c": json.dumps(config, separators=(",", ":")), "w": 600, "h": 260, "bkg": "white", "f": "png"}
    return f"{CHART}?{urllib.parse.urlencode(query)}"


def insight_text(insight: str, titles: dict) -> str:
    """Escapes an insight and turns each {/path} into a link titled with that page's title."""
    def link(found: re.Match) -> str:
        path = found.group(1).rstrip("/") or "/"
        return f"<{SITE}{'' if path == '/' else path}|{esc(titles.get(path, path))}>"
    parts = re.split(r"(\{/[^{}\s]*\})", insight)
    return "".join(link(re.match(r"\{(/[^{}\s]*)\}", part)) if re.fullmatch(r"\{/[^{}\s]*\}", part) else esc(part)
                   for part in parts)


def blocks_of(report: dict, insights: list) -> list:
    period, logs = report["period"], sorted(report.get("logs", []), key=lambda log: log["date"])
    span = f"{day(logs[0]['date'])} ~ {day(logs[-1]['date'])}" if logs else f"~ {day(report['latestDate'])}"
    known = previous_keywords(report["latestDate"])
    titles = page_titles()

    keyword_rows = []
    for n, q in enumerate(report["querys"][:KEYWORDS_SHOWN], 1):
        new = " 🆕" if known is not None and q["key"] not in known else ""
        keyword_rows.append([text_cell(n), text_cell(q["key"] + new), text_cell(q["clickCount"]),
                             text_cell(f"{q['exposeCount']:,}"), text_cell(f"{q['ctr']:g}%")])

    page_rows = []
    for n, u in enumerate(report["urls"][:PAGES_SHOWN], 1):
        path = u["key"].removeprefix(SITE).rstrip("/") or "/"
        page_rows.append([text_cell(n), link_cell(titles.get(path, path), u["key"]), text_cell(u["clickCount"]),
                          text_cell(f"{u['exposeCount']:,}"), text_cell(f"{u['ctr']:g}%")])

    blocks = [
        {"type": "header", "text": {"type": "plain_text", "text": "📈 주간 네이버 검색 리포트", "emoji": True}},
        {"type": "context", "elements": [{"type": "mrkdwn", "text": f"🗓 {span}   |   joylangcenter.com   |   PC + Mobile   |   출처: 네이버 서치어드바이저"}]},
        table(["지표", "최근 7일", "직전 7일 대비"], [
            [text_cell("👆 검색 클릭"), bold_cell(f"{period['clickCount']:,}회"), text_cell(change(period.get("prevClickRatio")))],
            [text_cell("👀 검색 노출"), bold_cell(f"{period['exposeCount']:,}회"), text_cell(change(period.get("prevExposeRatio")))],
            [text_cell("🎯 평균 CTR"), bold_cell(f"{period['ctr']:g}%"), text_cell(change(period.get("prevCtrRatio")))],
        ], ["left", "right", "right"]),
    ]
    if logs:
        blocks += [
            {"type": "section", "text": {"type": "mrkdwn", "text": "*📊 일별 검색 클릭*"}},
            {"type": "image", "image_url": chart_url(logs), "alt_text": "일별 검색 클릭 막대그래프"},
        ]
    blocks += [
        {"type": "divider"},
        {"type": "section", "text": {"type": "mrkdwn", "text": f"*🔎 검색 키워드 TOP {KEYWORDS_SHOWN}*"}},
        table(["순위", "키워드", "클릭", "노출", "CTR"], keyword_rows, ["center", "left", "right", "right", "right"]),
        {"type": "divider"},
        {"type": "section", "text": {"type": "mrkdwn", "text": f"*📄 많이 찾은 페이지 TOP {PAGES_SHOWN}*"}},
        table(["순위", "페이지", "클릭", "노출", "CTR"], page_rows, ["center", "left", "right", "right", "right"]),
    ]
    if insights:
        blocks += [
            {"type": "divider"},
            {"type": "section", "text": {"type": "mrkdwn", "text": "*💡 이번 주 포인트*\n" + "\n".join(f"• {insight_text(i, titles)}" for i in insights)}},
        ]
    legend = "🆕 지난주 TOP 30에 없던 키워드   |   " if known is not None else ""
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
    text = f"📈 주간 네이버 검색 리포트 — 클릭 {report['period']['clickCount']:,}회, 노출 {report['period']['exposeCount']:,}회"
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
