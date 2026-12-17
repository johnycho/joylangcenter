#!/usr/bin/env bash
# 승인 요청을 남긴다. 사용자가 입력창 위 카드에서 누르면 결과가 이 세션에 온다(따로 알려 줄 필요 없음).
# 기다리는 동안 Orca 작업 공간을 안 읽음 + 메모 "🙋 승인 대기" 로 표시하고, 처리되면 mod 가 원래 메모로 되돌린다.
#
#   request-approval.sh --title "<무엇을 승인받나>" [--detail "<근거·영향>"] [--wait]
#       결정 승인 요청. 이 mod 범위의 모든 Claude 세션 입력창 위에
#       🙋 카드([승인]·[거절])가 뜬다.
#       --wait 이면 턴을 끝내지 않고 결정될 때까지 기다린다(그동안 Orca 상태 "작업 중").
#         승인 → 종료코드 0, 거절 → 1, 9분 안에 결정이 없으면 → 3 (--wait-id <요청ID> 로 이어서 기다린다).
#         셸 명령 제한 시간은 10분(600000ms)으로 준다.
#       --wait 없이 쓰면 턴을 끝내도 되고, 결정되면 이 세션에 "✅ 승인"/"❌ 거절" 메시지가 온다.
#   request-approval.sh --confirm <요청ID>|stamp
#       이 탭에 Claude Code 확인 창을 띄워(mod 가 '사람에게 묻기'로 바꿈) Orca 상태를 확인 대기로 한다.
#       허용 = 승인, 거부 = 거절(mod 가 기록). stamp 는 승인 도장(허용하면 mod 가 approve.sh 를 실행한다).
#       셸 제한 시간 600000ms 로 실행한다.
#   request-approval.sh --wait-id <요청ID>
#       이미 남긴 요청의 결정을 이어서 기다린다.
#   request-approval.sh [--wait]
#       승인 도장(rule-sync) 승인을 기다린다. 승인 카드의 [승인]으로 도장이 찍히면 알린다(--wait 이면 그때 종료코드 0).
set -euo pipefail
id="${CLAUDE_CODE_SESSION_ID:?Claude Code 세션 안에서 실행하세요}"
mod="$(basename "$(cd "$(dirname "$0")/.." && pwd -P)")"
now="$(date +%s)"
wait_max="${APPROVAL_WAIT_SECONDS:-540}"
adir="$HOME/.local/state/claude-approvals"
json() { python3 -c 'import json,sys; print(json.dumps(sys.argv[1], ensure_ascii=False))' "$1"; }

# Orca 작업 공간을 안 읽음 + 메모 "<표시>" 로 바꾼다(Orca 가 없거나 실패하면 건너뜀). 원래 메모를 출력한다.
orca_mark() {
  local path="$1" mark="$2" prev=""
  command -v orca >/dev/null 2>&1 || return 0
  prev="$(orca worktree show --worktree "path:$path" --json 2>/dev/null | python3 -c 'import json,re,sys
try:
    d=json.loads(re.sub(r"[\x00-\x1f]"," ",sys.stdin.read())); w=d.get("result",{}); w=w.get("worktree",w)
    print(w.get("comment") or "")
except Exception: pass' 2>/dev/null || true)"
  case "$prev" in "🙋 승인 대기"*|"✍️ 승인 대기"*) prev="" ;; esac
  orca worktree set --worktree "path:$path" --comment "$mark" --unread >/dev/null 2>&1 || true
  printf '%s' "$prev"
}
top="$(git rev-parse --show-toplevel 2>/dev/null || pwd -P)"
# 요청한 세션의 작업 공간(Orca). 이 mod 범위 밖의 세션이 요청하면, 범위 안 세션 하나가 함께 기다려 그 탭도 작업 중으로 보이게 한다
origin="${ORCA_WORKTREE_ID##*::}"; [[ "$origin" == "${ORCA_WORKTREE_ID:-}" ]] && origin=""

# 결정 기록(decisions.jsonl)에서 요청 ID 의 결과를 기다린다
wait_decision() {
  local rid="$1" waited=0 line
  echo "승인 대기 중… (요청 ID: $rid, 최대 $((wait_max / 60))분)"
  while (( waited < wait_max )); do
    if [[ -f "$adir/decisions.jsonl" ]] && line="$(grep -F "\"id\":\"$rid\"" "$adir/decisions.jsonl" | tail -1)" && [[ -n "$line" ]]; then
      if printf '%s' "$line" | grep -q '"ok":true'; then echo "✅ 승인: $line"; exit 0; fi
      echo "❌ 거절: $line"; exit 1
    fi
    sleep 2; waited=$((waited + 2))
  done
  echo "아직 결정되지 않았습니다. 같은 요청을 이어서 기다리려면: $0 --wait-id $rid"
  exit 3
}

# 승인 도장 대기 기록이 mod 에 의해 지워질 때까지 기다린다
wait_stamp() {
  local file="$1" waited=0
  echo "승인 도장 대기 중… (최대 $((wait_max / 60))분)"
  while (( waited < wait_max )); do
    if ! grep -qF "\"sessionId\":\"$id\"" "$file" 2>/dev/null; then echo "✅ 승인 도장이 찍혔습니다"; exit 0; fi
    sleep 2; waited=$((waited + 2))
  done
  echo "아직 승인되지 않았습니다. 다시 기다리려면: $0 --wait"
  exit 3
}

title="" detail="" wait="" wait_id="" confirm=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --title) title="${2:?--title 값이 없습니다}"; shift 2 ;;
    --detail) detail="${2:?--detail 값이 없습니다}"; shift 2 ;;
    --wait) wait=1; shift ;;
    --wait-id) wait_id="${2:?--wait-id 값이 없습니다}"; shift 2 ;;
    --confirm) confirm="${2:?--confirm 값이 없습니다}"; shift 2 ;;
    *) echo "알 수 없는 인자: $1 (사용법: --title <제목> [--detail <내용>] [--wait] | --wait-id <ID> | [--wait])" >&2; exit 2 ;;
  esac
done

wflag=false; [[ -n "$wait" ]] && wflag=true
[[ -n "$wait_id" ]] && wait_decision "$wait_id"

# --confirm: 확인 창은 mod 가 띄우고, 허용·거부 기록(승인 도장 포함)도 mod 가 한다. 이 스크립트는 기록하지 않는다
# (mod 가 없는 세션에서 확인 창 없이 승인되지 않도록).
if [[ -n "$confirm" ]]; then
  echo "확인 창 응답을 받았습니다(요청: $confirm). 결과는 mod 가 기록하고 요청한 세션에 알립니다"
  exit 0
fi

if [[ -z "$title" ]]; then
  dir="$HOME/.local/state/$mod"
  mkdir -p "$dir"
  if ! grep -qF "\"sessionId\":\"$id\"" "$dir/approval-waiters.jsonl" 2>/dev/null; then
    prev="$(orca_mark "$top" "✍️ 승인 대기: 승인 도장")"
    printf '{"sessionId":"%s","at":%s,"orcaPath":%s,"prevComment":%s,"wait":%s,"origin":%s}\n' "$id" "$now" "$(json "$top")" "$(json "$prev")" "$wflag" "$(json "$origin")" >>"$dir/approval-waiters.jsonl"
    echo "승인 도장 대기 등록: $id — 승인 카드에서 [승인]을 누르면 알립니다"
  fi
  [[ -n "$wait" ]] && wait_stamp "$dir/approval-waiters.jsonl"
  exit 0
fi

cwd="$(pwd -P)"
# 이 mod 의 범위: 같은 범위의 세션에만 카드가 뜬다
scope="joylangcenter"
rid="$(date +%s)-$$-$RANDOM"
mkdir -p "$adir"
prev="$(orca_mark "$top" "🙋 승인 대기: $title")"
printf '{"id":"%s","sessionId":"%s","scope":"%s","title":%s,"detail":%s,"cwd":%s,"at":%s,"orcaPath":%s,"prevComment":%s,"wait":%s,"origin":%s}\n' \
  "$rid" "$id" "$scope" "$(json "$title")" "$(json "$detail")" "$(json "$cwd")" "$now" "$(json "$top")" "$(json "$prev")" "$wflag" "$(json "$origin")" >>"$adir/requests.jsonl"
echo "승인 요청 등록($scope): $title — 입력창 위 🙋 카드에서 [승인]/[거절]"
[[ -n "$wait" ]] && wait_decision "$rid"
echo "결정되면 이 세션에 메시지가 옵니다(요청 ID: $rid)"
