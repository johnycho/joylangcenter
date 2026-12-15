#!/usr/bin/python3
"""Posts one issue of the "JOY 언어치료 매거진" to the case-study Slack channel as the joyalarm bot, with Block Kit.

Usage:
  trend-notify.py [--dry-run] < issue.json

The issue JSON format is described in .ai-agent-common/skills/slp-trend/SKILL.md. --dry-run prints the blocks instead of
posting. After a successful post the issue is appended to state/trend-history.jsonl, which numbers the issues
(Vol.N) and lets the next run avoid repeating a topic.

The bot token is read from the macOS keychain (service joy-bot-slack) at run time.
"""

import datetime
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

# #케이스스터디 in the 조이 언어발달센터 workspace.
CHANNEL = "C0B8ZBL82H4"
HISTORY = Path.home() / ".orca/bots/joy-bot/state/trend-history.jsonl"
WEEKDAYS = "월화수목금토일"


def token() -> str:
    done = subprocess.run(["security", "find-generic-password", "-s", "joy-bot-slack", "-w"],
                          capture_output=True, text=True)
    if done.returncode != 0 or not done.stdout.strip():
        sys.exit("slack token missing in keychain")
    return done.stdout.strip()


def history() -> list[dict]:
    if not HISTORY.exists():
        return []
    return [json.loads(line) for line in HISTORY.read_text(encoding="utf-8").splitlines() if line.strip()]


def esc(text) -> str:
    """Escapes Slack mrkdwn control characters and trims to a block-safe length."""
    text = str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").strip()
    return text if len(text) <= 900 else text[:899] + "…"


def section(text: str) -> dict:
    return {"type": "section", "text": {"type": "mrkdwn", "text": text[:3000]}}


def context(text: str) -> dict:
    return {"type": "context", "elements": [{"type": "mrkdwn", "text": text[:3000]}]}


def bullets(items: list, mark: str = "•") -> str:
    return "\n".join(f"{mark} {esc(item)}" for item in items)


def evidence_block(number: int, paper: dict) -> dict:
    title = esc(paper["title"])
    link = f"<{paper['url']}|{title}>" if paper.get("url") else title
    source = " · ".join(esc(part) for part in (paper.get("authors"), paper.get("journal"), paper.get("year")) if part)
    method = " · ".join(esc(part) for part in (paper.get("design"), paper.get("participants")) if part)
    lines = [f"*{number}. {link}*", f"_{source}_"]
    if method:
        lines.append(f"🔬 {method}")
    lines.append(f"→ {esc(paper['finding'])}")
    return section("\n".join(lines))


def blocks_of(issue: dict, volume: int, today: datetime.date) -> list:
    evidence = issue["evidence"][:4]
    date = f"{today:%Y.%m.%d}({WEEKDAYS[today.weekday()]})"
    blocks = [
        {"type": "header", "text": {"type": "plain_text", "text": f"📰 JOY 언어치료 매거진 · Vol.{volume}", "emoji": True}},
        context(f"🗓 {date}  |  🏷 {esc(issue['area'])}  |  📚 근거 {len(evidence)}편"),
        section(f"*✨ {esc(issue['topic'])}*\n\n{esc(issue['why'])}"),
        section("*📌 3줄 요약*\n" + bullets(issue["summary"], "✔️")),
        {"type": "divider"},
        section("*📚 이번 호의 근거*"),
    ]
    blocks += [evidence_block(number, paper) for number, paper in enumerate(evidence, 1)]
    blocks += [
        {"type": "divider"},
        section("*🩺 임상 적용 포인트*\n" + bullets(issue["clinical"])),
        section("*⚠️ 읽을 때 주의할 점*\n" + bullets(issue["caution"])),
        {"type": "divider"},
        section("*💬 케이스 스터디 토론*\n" + "\n".join(f"*Q{n}.* {esc(q)}" for n, q in enumerate(issue["questions"], 1))),
        context("🔎 원문을 직접 확인한 논문·학회 자료만 인용했어요  |  🤖 joy-bot이 매주 월요일 보내 드려요"),
    ]
    return blocks


def validate(issue: dict) -> None:
    missing = [key for key in ("topic", "area", "why", "summary", "evidence", "clinical", "caution", "questions")
               if not issue.get(key)]
    if missing:
        sys.exit(f"issue is missing: {', '.join(missing)}")
    for paper in issue["evidence"]:
        if not (paper.get("title") and paper.get("finding") and str(paper.get("url", "")).startswith("http")):
            sys.exit(f"evidence needs title, finding and url: {paper.get('title', '?')}")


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
    issue = json.load(sys.stdin)
    validate(issue)
    today = datetime.date.today()
    volume = len(history()) + 1
    blocks = blocks_of(issue, volume, today)
    text = f"📰 JOY 언어치료 매거진 Vol.{volume} — {esc(issue['topic'])}"
    if dry_run:
        print(json.dumps({"text": text, "blocks": blocks}, ensure_ascii=False, indent=1))
        return 0
    if not CHANNEL:
        sys.exit("CHANNEL is not set in trend-notify.py")
    reply = post(text, blocks)
    if not reply.get("ok"):
        print(f"error: {reply.get('error')} {reply.get('response_metadata', '')}")
        return 1
    HISTORY.parent.mkdir(parents=True, exist_ok=True)
    with HISTORY.open("a", encoding="utf-8") as file:
        record = {"volume": volume, "date": today.isoformat(), "topic": issue["topic"], "area": issue["area"],
                  "urls": [paper["url"] for paper in issue["evidence"]]}
        file.write(json.dumps(record, ensure_ascii=False) + "\n")
    print(f"ok Vol.{volume}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
