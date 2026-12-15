#!/usr/bin/env bash
# Codex 훅 → Claude 훅 브리지. .codex/hooks.json 이 이벤트마다 이 스크립트 하나를 부른다.
# 실제 변환·실행은 claude-bridge.py 가 한다(.claude/settings.json 에 등록된 훅 — 원본은 .ai-agent-common/hooks/ — 을 그대로 읽어 같은 순서로 실행).
# 레포 위치는 이 파일의 위치로 정한다(환경변수로 판별하지 않는다).
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if ! command -v python3 >/dev/null 2>&1; then
  cat >/dev/null
  echo "[claude-bridge] python3 가 없어 .claude 훅을 실행하지 못했습니다" >&2
  exit 1
fi
exec python3 "$here/claude-bridge.py" "$@"
