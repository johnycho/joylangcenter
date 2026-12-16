#!/usr/bin/env bash
# Claude Code 훅 어댑터. 사용법(.claude/settings.json 등록): run-check.sh <검사> [<검사>...]
# Claude 훅 입력(stdin JSON)을 정규화 입력(HOOK_* 환경변수)으로 바꿔 .ai-agent-common/hooks/<검사>.sh 를 차례로 실행하고,
# 결과를 Claude 훅 출력으로 바꾼다. 검사 약속은 .ai-agent-common/README.md 의 "검사 스크립트 약속".
#
# 입력 변환
#   hook_event_name PreToolUse|PostToolUse|UserPromptSubmit → HOOK_EVENT=pre_tool|post_tool|user_prompt (그 밖 other)
#   tool_name Bash → HOOK_TOOL=shell, HOOK_CMD=tool_input.command
#   tool_name Edit|Write|MultiEdit|NotebookEdit → HOOK_TOOL=edit, HOOK_PATHS=tool_input.file_path // notebook_path
#   prompt → HOOK_PROMPT, cwd → HOOK_CWD, HOOK_PROJECT_DIR=CLAUDE_PROJECT_DIR (없으면 이 레포 루트)
# 결과 변환
#   검사 exit 0          → exit 0 (stderr 그대로, user_prompt 의 stdout 은 대화에 더할 내용으로 그대로 출력)
#   검사 exit 2 + stderr → exit 2 + stderr (차단, 첫 차단에서 멈춘다)
#   검사 exit 3 + stdout → exit 0 + {"hookSpecificOutput":{"permissionDecision":"ask",...}} (pre_tool 의 확인 창)
#   그 밖의 종료코드     → exit 1 (훅 실행 오류 — Claude 는 막지 않고 진행)

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
CHECKS="$ROOT/.ai-agent-common/hooks"

input="$(cat)"
fields="$(printf '%s' "$input" | /usr/bin/env jq -r '
  "event_name=\(.hook_event_name // "" | tostring | @sh)",
  "tool_name=\(.tool_name // "" | tostring | @sh)",
  "HOOK_CMD=\(.tool_input.command? // "" | tostring | @sh)",
  "HOOK_PATHS=\([.tool_input.file_path?, .tool_input.notebook_path?] | map(select(. != null and . != "") | tostring) | .[0:1] | join("") | @sh)",
  "HOOK_PROMPT=\(.prompt // "" | tostring | @sh)",
  "HOOK_CWD=\(.cwd // "" | tostring | @sh)"
')" || { echo "[run-check] 훅 입력을 해석하지 못했습니다" >&2; exit 1; }
eval "$fields"

case "$event_name" in
  PreToolUse) HOOK_EVENT=pre_tool ;;
  PostToolUse) HOOK_EVENT=post_tool ;;
  UserPromptSubmit) HOOK_EVENT=user_prompt ;;
  *) HOOK_EVENT=other ;;
esac
case "$tool_name" in
  Bash) HOOK_TOOL=shell; HOOK_PATHS="" ;;
  Edit|Write|MultiEdit|NotebookEdit) HOOK_TOOL=edit; HOOK_CMD="" ;;
  *) HOOK_TOOL=other; HOOK_CMD=""; HOOK_PATHS="" ;;
esac
HOOK_AGENT=claude
HOOK_PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$ROOT}"
export HOOK_AGENT HOOK_EVENT HOOK_TOOL HOOK_CMD HOOK_PATHS HOOK_PROMPT HOOK_CWD HOOK_PROJECT_DIR

ask=""
failed=0
for check in "$@"; do
  exe="$CHECKS/$check.sh"
  if [[ ! -f "$exe" ]]; then
    echo "[run-check] 검사를 찾지 못했습니다: $check" >&2
    failed=1
    continue
  fi
  out="$(bash "$exe" </dev/null)"
  rc=$?
  case "$rc" in
    0) [[ "$HOOK_EVENT" == user_prompt && -n "$out" ]] && printf '%s\n' "$out" ;;
    2) exit 2 ;;
    3) [[ -n "$ask" ]] || ask="${out:-확인이 필요한 작업입니다}" ;;
    *) failed=1 ;;
  esac
done

if [[ -n "$ask" ]]; then
  if [[ "$HOOK_EVENT" != pre_tool ]]; then
    printf '%s\n' "$ask" >&2
    exit 2
  fi
  /usr/bin/env jq -n --arg r "$ask" '{
    hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $r}
  }'
  exit 0
fi
[[ "$failed" == 0 ]] || exit 1
exit 0
