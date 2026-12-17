#!/usr/bin/env bash
# 승인 요청을 남긴다. 사용자가 입력창 위 카드에서 누르면 이 세션에 결과 메시지가 온다(따로 알려 줄 필요 없음).
#
#   request-approval.sh --title "<무엇을 승인받나>" [--detail "<근거·영향>"]
#       결정 승인 요청. 같은 범위(inbound·johny-dev·joylangcenter)의 모든 Claude 세션 입력창 위에
#       🙋 카드([승인]·[거절])가 뜨고, 누르면 이 세션에 "✅ 승인"/"❌ 거절" 이 온다.
#   request-approval.sh
#       승인 도장(rule-sync) 승인을 기다린다. 승인 카드의 [승인]으로 도장이 찍히면 이 세션에 "✅ 승인 완료" 가 온다.
set -euo pipefail
id="${CLAUDE_CODE_SESSION_ID:?Claude Code 세션 안에서 실행하세요}"
mod="$(basename "$(cd "$(dirname "$0")/.." && pwd -P)")"
now="$(date +%s)"
json() { python3 -c 'import json,sys; print(json.dumps(sys.argv[1], ensure_ascii=False))' "$1"; }

if [[ $# -eq 0 ]]; then
  dir="$HOME/.local/state/$mod"
  mkdir -p "$dir"
  printf '{"sessionId":"%s","at":%s}\n' "$id" "$now" >>"$dir/approval-waiters.jsonl"
  echo "승인 도장 대기 등록: $id — 승인 카드에서 [승인]을 누르면 이 세션에 알립니다"
  exit 0
fi

title="" detail=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --title) title="${2:?--title 값이 없습니다}"; shift 2 ;;
    --detail) detail="${2:?--detail 값이 없습니다}"; shift 2 ;;
    *) echo "알 수 없는 인자: $1 (사용법: --title <제목> [--detail <내용>])" >&2; exit 2 ;;
  esac
done
[[ -n "$title" ]] || { echo "--title 이 필요합니다" >&2; exit 2; }

cwd="$(pwd -P)"
case "$cwd" in
  "$HOME/IdeaProjects/inbound-rules"* | "$HOME/IdeaProjects/worktrees/"*) scope=inbound ;;
  "$HOME/Documents/johny-dev"*) scope=johny-dev ;;
  "$HOME/Documents/joylangcenter"*) scope=joylangcenter ;;
  *) scope=other ;;
esac
rid="$(date +%s)-$$-$RANDOM"
dir="$HOME/.local/state/claude-approvals"
mkdir -p "$dir"
printf '{"id":"%s","sessionId":"%s","scope":"%s","title":%s,"detail":%s,"cwd":%s,"at":%s}\n' \
  "$rid" "$id" "$scope" "$(json "$title")" "$(json "$detail")" "$(json "$cwd")" "$now" >>"$dir/requests.jsonl"
echo "승인 요청 등록($scope): $title — 입력창 위 🙋 카드에서 [승인]/[거절]을 누르면 이 세션에 결과가 옵니다"
