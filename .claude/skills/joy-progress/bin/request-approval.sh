#!/usr/bin/env bash
# 사용자 승인을 받는다 — 일반 권한 확인(ask)과 같다.
#
#   request-approval.sh --title "<무엇을 승인받나>" [--detail "<근거·영향>"]
#
# 이 명령을 실행하면 사용자 설정 훅(bin/confirm-hook.py)이 이 탭에 Claude Code 확인 창을 띄운다(Orca 입력 대기 중).
# 허용하면 이 명령이 실행돼 "✅ 승인" 을 출력하고 종료코드 0. 거부하면 명령이 실행되지 않고 거부 결과가 돌아온다(= 거절).
# 훅이 없어 확인 창 없이 실행되면 승인으로 보지 않는다(종료코드 2) — 훅 등록: bash <이 폴더>/install-hook.sh
set -euo pipefail
title="" detail=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --title) title="${2:?--title 값이 없습니다}"; shift 2 ;;
    --detail) detail="${2:?--detail 값이 없습니다}"; shift 2 ;;
    *) echo "알 수 없는 인자: $1 (사용법: --title <무엇을> [--detail <근거>])" >&2; exit 2 ;;
  esac
done
[[ -n "$title" ]] || { echo "--title 이 필요합니다" >&2; exit 2; }

marker="$HOME/.local/state/claude-approvals/asked/${CLAUDE_CODE_SESSION_ID:-none}"
ok="$(python3 - "$marker" "$title" <<'PY'
import json, os, sys, time
path, title = sys.argv[1], sys.argv[2]
try:
    d = json.load(open(path))
    os.remove(path)
except (OSError, ValueError):
    print("no"); sys.exit(0)
print("yes" if d.get("title") == title and time.time() - float(d.get("at", 0)) < 3600 else "no")
PY
)"
if [[ "$ok" != yes ]]; then
  echo "확인 창 없이 실행돼 승인으로 보지 않습니다 — 확인 창 훅을 등록하세요: bash $(cd "$(dirname "$0")" && pwd)/install-hook.sh" >&2
  exit 2
fi
echo "✅ 승인: $title"
