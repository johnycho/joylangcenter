#!/bin/bash
# Runs before each scheduled run. Exit 0 starts the bot; any other exit skips this round.
# Starts only when the Naver blog has a post newer than the last one put on the homepage,
# no run is in progress (lock younger than 3 hours) and the last run did not fail.
set -u
STATE="$HOME/.orca/bots/joy-bot/state"
mkdir -p "$STATE"

if [ -f "$STATE/failed" ]; then
  echo "last run failed: $(head -c 300 "$STATE/failed")"
  exit 3
fi
if [ -f "$STATE/running.lock" ]; then
  age=$(( $(date +%s) - $(stat -f %m "$STATE/running.lock") ))
  if [ "$age" -lt 10800 ]; then
    echo "a run is in progress (${age}s)"
    exit 4
  fi
fi

latest=$(curl -fsS --max-time 20 https://rss.blog.naver.com/joylangcenter.xml | /usr/bin/python3 -c '
import re, sys
from email.utils import parsedate_to_datetime
# Only items count: the channel header carries its own pubDate, which is the time of the request.
items = re.findall(r"<item>.*?</item>", sys.stdin.read(), re.S)
dates = [parsedate_to_datetime(d).timestamp() for i in items for d in re.findall(r"<pubDate>([^<]+)</pubDate>", i)]
print(int(max(dates)) if dates else "")
') || { echo "rss read failed"; exit 5; }
[ -n "$latest" ] || { echo "rss has no posts"; exit 5; }

handled=$(cat "$STATE/last-handled" 2>/dev/null || echo 0)
if [ "$latest" -le "$handled" ]; then
  echo "no new post (latest $latest, handled $handled)"
  exit 1
fi

date +%s > "$STATE/running.lock"
echo "new post: $latest > $handled"
exit 0
