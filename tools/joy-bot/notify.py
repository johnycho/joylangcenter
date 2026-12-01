#!/usr/bin/python3
"""Posts the result of a run to the #마케팅 Slack channel as the joyalarm bot, laid out with Block Kit.

Usage:
  notify.py < result.json
    {"status": "success",
     "posts": [{"title": "...", "url": "https://joylangcenter.com/blog/<slug>"}]}
  notify.py --failure ["<post title>"]

Readers are not developers: the failure message says only that publishing stopped and someone will look,
never the technical reason (that stays in state/failed and the bot's chat).

Links are unfurled so each post shows Slack's preview (title, description, og:image). Slack reads the page once
when the message is posted and caches what it gets, so we wait until the deploy serves every post page and its
og:image before posting. If that never happens the message still goes out, just without a preview.

The bot token is read from the macOS keychain (service joy-bot-slack) at run time.
"""

import json
import re
import subprocess
import sys
import time
import urllib.request

CHANNEL = "C0BAN5MU2R5"
# Mentioned on failures so the person who fixes them is notified.
OWNER = "U0BA184JZPG"
# How long to wait for the deploy to serve the new pages before posting anyway.
DEPLOY_WAIT_SECONDS = 600


def token() -> str:
    done = subprocess.run(["security", "find-generic-password", "-s", "joy-bot-slack", "-w"],
                          capture_output=True, text=True)
    if done.returncode != 0 or not done.stdout.strip():
        sys.exit("slack token missing in keychain")
    return done.stdout.strip()


def fetch(url: str, method: str = "GET") -> tuple[int, str, bytes]:
    request = urllib.request.Request(url, method=method, headers={"User-Agent": "joy-bot"})
    with urllib.request.urlopen(request, timeout=10) as response:
        return response.status, response.headers.get_content_maintype(), response.read() if method == "GET" else b""


def deployed(url: str) -> bool:
    """The post page is live and the og:image it points to is served."""
    try:
        status, _, body = fetch(url)
        found = re.search(rb'property="og:image" content="([^"]+)"', body)
        if status != 200 or not found:
            return False
        status, kind, _ = fetch(found.group(1).decode(), "HEAD")
        return status == 200 and kind == "image"
    except Exception:
        return False


def wait_until_deployed(urls: list[str]) -> None:
    pending = set(urls)
    deadline = time.monotonic() + DEPLOY_WAIT_SECONDS
    while True:
        pending = {url for url in pending if not deployed(url)}
        if not pending or time.monotonic() > deadline:
            return
        time.sleep(15)


def success_blocks(result: dict) -> tuple[str, list]:
    posts = result.get("posts") or []
    wait_until_deployed([post["url"] for post in posts])
    blocks = [{"type": "header", "text": {"type": "plain_text", "text": f"📝 홈페이지에 새 글 {len(posts)}건을 올렸습니다"}}]
    blocks += [{"type": "section", "text": {"type": "mrkdwn", "text": f"<{post['url']}|{post['title']}>"}} for post in posts]
    return f"홈페이지에 새 글 {len(posts)}건을 올렸습니다: " + ", ".join(p["title"] for p in posts), blocks


def failure_blocks(title: str) -> tuple[str, list]:
    message = f"업로드가 실패했습니다. <@{OWNER}>"
    text = f"*{title}*\n└ {message}" if title else message
    blocks = [
        {"type": "header", "text": {"type": "plain_text", "text": "⚠️ 홈페이지 새 글 반영 실패"}},
        {"type": "section", "text": {"type": "mrkdwn", "text": text}},
    ]
    return text, blocks


def post(text: str, blocks: list) -> dict:
    request = urllib.request.Request(
        "https://slack.com/api/chat.postMessage",
        data=json.dumps({"channel": CHANNEL, "text": text, "blocks": blocks,
                         "unfurl_links": True, "unfurl_media": True}).encode(),
        headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json; charset=utf-8"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


def main() -> int:
    args = sys.argv[1:]
    if args[:1] == ["--failure"]:
        reply = post(*failure_blocks(args[1] if len(args) > 1 else ""))
    else:
        reply = post(*success_blocks(json.load(sys.stdin)))
    print("ok" if reply.get("ok") else f"error: {reply.get('error')} {reply.get('response_metadata', '')}")
    return 0 if reply.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
