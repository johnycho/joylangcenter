#!/usr/bin/env bash
# Codex 훅 어댑터. 사용법(.codex/hooks.json 등록): run-check.sh <이벤트> [<검사>...]
# Codex 훅 입력(stdin JSON)을 정규화 입력(HOOK_* 환경변수)으로 바꿔 .ai-agent-common/hooks/<검사>.sh 를 차례로 실행하고,
# 결과를 Codex 훅 출력으로 바꾼다. 검사 약속은 .ai-agent-common/README.md 의 "검사 스크립트 약속".
# 검사를 주지 않으면 .claude/settings.json 에 Claude 용으로 등록한 검사(…/run-check.sh <검사>...)를 같은 이벤트·도구 기준으로
# 같은 순서로 실행한다 — 검사 목록은 그 파일 하나에만 적고, 검사를 더해도 .codex/hooks.json(다시 신뢰 필요)은 고치지 않는다.
#
# 입력 변환
#   hook_event_name(없으면 첫 인자) PreToolUse|PostToolUse|UserPromptSubmit → HOOK_EVENT=pre_tool|post_tool|user_prompt
#   셸 도구(Bash, shell, local_shell, exec_command, shell_command, unified_exec)
#     → HOOK_TOOL=shell, HOOK_CMD=tool_input.command (배열이면 필요한 낱말만 셸 인용해 공백으로 합침)
#   apply_patch(·Edit|Write) → HOOK_TOOL=edit, HOOK_PATHS=패치 머리줄(*** Add|Update|Delete File: / *** Move to:)의 경로,
#     상대 경로는 cwd(+tool_input.workdir) 기준 절대 경로로
#   prompt → HOOK_PROMPT, HOOK_CWD=cwd(+workdir), HOOK_PROJECT_DIR=이 파일이 있는 레포 루트
#     (Codex 에는 CLAUDE_PROJECT_DIR 가 없고, Claude 세션에서 띄운 Codex 는 그 변수를 물려받으므로 환경변수로 판별하지 않는다)
# 결과 변환
#   검사 exit 0          → exit 0 (stderr 그대로, user_prompt 의 stdout 은 대화에 더할 내용으로 그대로 출력)
#   검사 exit 2 + stderr → PreToolUse: {"hookSpecificOutput":{"permissionDecision":"deny",...}}, 그 밖: exit 2 + stderr
#   검사 exit 3 + stdout → Codex 훅은 확인 창을 띄울 수 없다. .codex/rules/*.rules 의 prompt 규칙이 잡는 단독 셸 명령이면
#                          exit 0(Codex 가 rules 로 확인 창을 띄운다), 아니면 막고 다시 실행하는 법을 안내한다
#   그 밖의 종료코드     → exit 1 (훅 실행 오류)

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
CHECKS="$ROOT/.ai-agent-common/hooks"
SETTINGS="$ROOT/.claude/settings.json"

arg_event="${1:-}"
[[ $# -gt 0 ]] && shift

input="$(cat)"
fields="$(printf '%s' "$input" | /usr/bin/env jq -r '
  def word: tostring | if test("^[A-Za-z0-9_@%+=:,./-]+$") then . else @sh end;
  def cmdstr: if type == "array" then map(word) | join(" ") else (. // "" | tostring) end;
  "event_name=\(.hook_event_name // "" | tostring | @sh)",
  "tool_name=\(.tool_name // "" | tostring | @sh)",
  "HOOK_CMD=\(.tool_input.command? | cmdstr | @sh)",
  "patch=\([.tool_input.input?, .tool_input.patch?] | map(select(. != null)) | .[0] // "" | tostring | @sh)",
  "file=\([.tool_input.file_path?, .tool_input.path?] | map(select(. != null and . != "") | tostring) | .[0] // "" | @sh)",
  "workdir=\(.tool_input.workdir? // "" | tostring | @sh)",
  "HOOK_PROMPT=\(.prompt // "" | tostring | @sh)",
  "session_cwd=\(.cwd // "" | tostring | @sh)"
')" || { echo "[run-check] 훅 입력을 해석하지 못했습니다" >&2; exit 1; }
eval "$fields"
event_name="${event_name:-$arg_event}"

case "$event_name" in
  PreToolUse) HOOK_EVENT=pre_tool ;;
  PostToolUse) HOOK_EVENT=post_tool ;;
  UserPromptSubmit) HOOK_EVENT=user_prompt ;;
  *) HOOK_EVENT=other ;;
esac

HOOK_CWD="${session_cwd:-$PWD}"
if [[ -n "$workdir" ]]; then
  [[ "$workdir" == /* ]] && HOOK_CWD="$workdir" || HOOK_CWD="$HOOK_CWD/$workdir"
fi
absolute() { [[ "$1" == /* ]] && printf '%s\n' "$1" || printf '%s\n' "$HOOK_CWD/$1"; }

HOOK_PATHS=""
case "$tool_name" in
  Bash|shell|local_shell|exec_command|shell_command|unified_exec) HOOK_TOOL=shell ;;
  apply_patch|Edit|Write|MultiEdit)
    HOOK_TOOL=edit
    [[ -n "$patch" ]] || patch="$HOOK_CMD"
    paths="$(printf '%s\n' "$patch" | sed -nE 's/^\*\*\* (Add|Update|Delete) File: (.+)$/\2/p; s/^\*\*\* Move to: (.+)$/\1/p' | sed 's/[[:space:]]*$//')"
    [[ -n "$file" ]] && paths="$file${paths:+$'\n'$paths}"
    while IFS= read -r p; do
      [[ -n "$p" ]] && HOOK_PATHS="${HOOK_PATHS:+$HOOK_PATHS$'\n'}$(absolute "$p")"
    done <<<"$paths"
    HOOK_CMD="" ;;
  *) HOOK_TOOL=other; HOOK_CMD="" ;;
esac
HOOK_AGENT=codex
HOOK_PROJECT_DIR="$ROOT"
export HOOK_AGENT HOOK_EVENT HOOK_TOOL HOOK_CMD HOOK_PATHS HOOK_PROMPT HOOK_CWD HOOK_PROJECT_DIR

# .claude/settings.json 에 이 이벤트·도구로 등록한 검사 이름 (등록 순서 그대로)
registered_checks() {
  local tools
  case "$HOOK_TOOL" in
    shell) tools='["Bash"]' ;;
    edit) tools='["Edit","Write"]' ;;
    *) tools='[]' ;;
  esac
  /usr/bin/env jq -r --arg event "$event_name" --argjson tools "$tools" '
    .hooks[$event][]?
    | select($event == "UserPromptSubmit" or (.matcher as $m | any($tools[]; test("^(" + ($m // ".*") + ")$"))))
    | .hooks[]? | .command // empty
  ' "$SETTINGS" | while IFS= read -r command; do
    if [[ "$command" == *"/.claude/hooks/run-check.sh"* ]]; then
      printf '%s\n' "$command" | sed -E 's#.*/\.claude/hooks/run-check\.sh"?[[:space:]]*##' | tr -s '[:space:]' '\n'
    else
      echo "[run-check] Codex 에서 실행하지 않는 Claude 훅(검사 형식이 아님): $command" >&2
    fi
  done
}

# Codex 가 .codex/rules 의 prompt 규칙으로 확인 창을 띄울 단독 셸 명령인지
rules_prompt() {
  local -a rules=("$ROOT"/.codex/rules/*.rules) words=() args=()
  local w r
  [[ -f "${rules[0]}" && -n "$HOOK_CMD" ]] || return 1
  # 다른 명령과 묶였거나 치환·재지정이 있으면 rules 의 접두 일치로는 판단할 수 없다
  [[ "$HOOK_CMD" == *[\;\&\|\<\>\(\)\`]* || "$HOOK_CMD" == *$'\n'* ]] && return 1
  command -v codex >/dev/null 2>&1 || return 1
  while IFS= read -r -d '' w; do words+=("$w"); done \
    < <(printf '%s' "$HOOK_CMD" | python3 -c 'import shlex,sys; sys.stdout.write("".join(w + "\0" for w in shlex.split(sys.stdin.read())))' 2>/dev/null)
  [[ ${#words[@]} -gt 0 ]] || return 1
  for r in "${rules[@]}"; do args+=(--rules "$r"); done
  [[ "$(codex execpolicy check "${args[@]}" -- "${words[@]}" 2>/dev/null | /usr/bin/env jq -r '.decision // empty')" == prompt ]]
}

block() { # <사유>
  local reason="${1:-훅이 이 작업을 막았습니다}"
  printf '%s\n' "$reason" >&2
  [[ "$event_name" == PreToolUse ]] || exit 2
  /usr/bin/env jq -n --arg r "$reason" '{
    hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $r}
  }'
  exit 0
}

[[ "$HOOK_EVENT" == user_prompt || ( "$HOOK_EVENT" != other && "$HOOK_TOOL" != other ) ]] || exit 0

checks=("$@")
if [[ ${#checks[@]} -eq 0 ]]; then
  while IFS= read -r c; do [[ -n "$c" ]] && checks+=("$c"); done < <(registered_checks)
fi

[[ -d "$HOOK_CWD" ]] && cd "$HOOK_CWD"
ask=""
failed=0
errf="$(mktemp "${TMPDIR:-/tmp}/run-check.XXXXXX")"
trap 'rm -f "$errf"' EXIT
for check in ${checks[@]+"${checks[@]}"}; do
  exe="$CHECKS/$check.sh"
  if [[ ! -f "$exe" ]]; then
    echo "[run-check] 검사를 찾지 못했습니다: $check" >&2
    failed=1
    continue
  fi
  out="$(bash "$exe" </dev/null 2>"$errf")"
  rc=$?
  case "$rc" in
    0) [[ -s "$errf" ]] && cat "$errf" >&2
       [[ "$HOOK_EVENT" == user_prompt && -n "$out" ]] && printf '%s\n' "$out" ;;
    2) block "$(cat "$errf")" ;;
    3) [[ -s "$errf" ]] && cat "$errf" >&2
       [[ -n "$ask" ]] || ask="${out:-확인이 필요한 작업입니다}" ;;
    *) cat "$errf" >&2; failed=1 ;;
  esac
done

if [[ -n "$ask" ]]; then
  [[ "$HOOK_TOOL" == shell ]] && rules_prompt && exit 0
  block "[확인 필요] $ask
Codex 훅은 확인 창을 띄울 수 없어 막았습니다. .codex/rules/*.rules 의 prompt 규칙이 알아보는 형태(다른 명령과 묶지 않은 단독 명령)로 다시 실행하면 Codex 확인 창이 뜹니다. 맞는 규칙이 없으면 사용자에게 번호 선택지로 확인받고, 사용자가 직접 실행하게 안내하세요."
fi
[[ "$failed" == 0 ]] || exit 1
exit 0
