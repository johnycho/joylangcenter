#!/usr/bin/env python3
"""Checks that a hook gives the same result in Claude Code and, through claude-bridge, in Codex.

Each case is one situation written twice: the input Claude Code sends and the input Codex sends.
The Claude side runs the hooks of a settings file the way Claude Code does. The Codex side runs
claude-bridge.sh. Results are compared as pass, deny or ask.

Nothing real is touched: `gh` is a stub whose active account lives in a temp file, and the cases
that need hooks this repo does not have (edits, asking, user prompts) use a temp settings file,
temp hook scripts and a temp .rules file.

Usage: python3 .codex/hooks/claude-bridge.test.py     (exit 1 if any case differs)
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
BRIDGE = os.path.join(HERE, "claude-bridge.sh")
REAL_SETTINGS = os.path.join(ROOT, ".claude", "settings.json")
TMP = tempfile.mkdtemp(prefix="claude-bridge-test.")
GH_STATE = os.path.join(TMP, "gh-active")

GH_STUB = """#!/usr/bin/env bash
# gh 대역: 활성 계정을 임시 파일에 둔다 (auth status, auth switch --user 만 흉내)
state="$GH_STUB_STATE"
if [ "$1 $2" = "auth status" ]; then
  for account in johnycho johny-cho; do
    echo "  ✓ Logged in to github.com account $account (keyring)"
    [ "$(cat "$state")" = "$account" ] && echo "  - Active account: true" || echo "  - Active account: false"
  done
elif [ "$1 $2 $3" = "auth switch --user" ]; then
  echo "$4" > "$state"
fi
"""

# 이 레포에 아직 없는 종류의 훅(편집 차단, 확인 요청, 사용자 메시지, 편집 후처리)
EXTRA_HOOKS = {
    "guard-edit.sh": """input=$(cat)
path=$(printf '%s' "$input" | jq -r '.tool_input.file_path')
text=$(printf '%s' "$input" | jq -r '.tool_input.content // .tool_input.new_string // ""')
case "$path" in "$CLAUDE_PROJECT_DIR"/static/protected/*) echo "보호 폴더는 고칠 수 없습니다: $path" >&2; exit 2;; esac
case "$path" in /*) ;; *) echo "절대 경로가 아닙니다: $path" >&2; exit 2;; esac
printf '%s' "$text" | grep -q 'data:image/png;base64' && { echo "base64 이미지는 넣지 않습니다" >&2; exit 2; }
exit 0
""",
    "ask-deploy.sh": """input=$(cat)
printf '%s' "$input" | jq -r '.tool_input.command' | grep -Eq '(^|[;&|[:space:]])vercel([[:space:]]|$)' || exit 0
jq -n '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "Vercel 배포는 사용자 확인 후 진행"}}'
""",
    "prompt.sh": """input=$(cat)
printf '%s' "$input" | jq -r '.prompt' | grep -q '금지어' && { echo "이 메시지는 받을 수 없습니다" >&2; exit 2; }
echo "참고: 세션 $(printf '%s' "$input" | jq -r '.session_id')"
""",
    "after-edit.sh": """input=$(cat)
printf '%s' "$input" | jq -r '.tool_input.file_path' | grep -q '\\.mdx$' && { echo "mdx 를 고쳤으면 빌드로 확인하세요" >&2; exit 2; }
exit 0
""",
}

RULES = """prefix_rule(
    pattern = ["vercel"],
    decision = "prompt",
    justification = "Vercel 배포 — 실행 전에 사용자 확인",
    match = [["vercel", "--prod"]],
    not_match = [["npm", "run", "build"]],
)
"""

COMMIT = "git commit -m x"
PUSH = "git push origin main"


def setup() -> str:
    """Writes the stub, the extra hooks, the rules and a settings file that adds them to the real hooks."""
    os.makedirs(os.path.join(TMP, "bin"))
    os.makedirs(os.path.join(TMP, "rules"))
    stub = os.path.join(TMP, "bin", "gh")
    with open(stub, "w", encoding="utf-8") as handle:
        handle.write(GH_STUB)
    os.chmod(stub, 0o755)
    for name, body in EXTRA_HOOKS.items():
        with open(os.path.join(TMP, name), "w", encoding="utf-8") as handle:
            handle.write(body)
    with open(os.path.join(TMP, "rules", "test.rules"), "w", encoding="utf-8") as handle:
        handle.write(RULES)
    with open(REAL_SETTINGS, encoding="utf-8") as handle:
        settings = json.load(handle)
    hook = lambda name: {"type": "command", "command": f'bash "{TMP}/{name}"'}
    hooks = settings["hooks"]
    hooks["PreToolUse"] += [{"matcher": "Edit|Write", "hooks": [hook("guard-edit.sh")]},
                            {"matcher": "Bash", "hooks": [hook("ask-deploy.sh")]}]
    hooks["PostToolUse"] += [{"matcher": "Edit|Write", "hooks": [hook("after-edit.sh")]}]
    hooks["UserPromptSubmit"] = [{"hooks": [hook("prompt.sh")]}]
    extended = os.path.join(TMP, "settings.json")
    with open(extended, "w", encoding="utf-8") as handle:
        json.dump(settings, handle)
    return extended


def environment(account: str) -> dict:
    with open(GH_STATE, "w", encoding="utf-8") as handle:
        handle.write(account)
    return {**os.environ, "PATH": os.path.join(TMP, "bin") + os.pathsep + os.environ["PATH"],
            "GH_STUB_STATE": GH_STATE, "CLAUDE_PROJECT_DIR": ROOT}


def active() -> str:
    with open(GH_STATE, encoding="utf-8") as handle:
        return handle.read().strip()


def claude(settings: str, calls: list, account: str) -> tuple:
    """What Claude Code does with these inputs: every matching hook runs, a deny wins over an ask."""
    env, result = environment(account), "통과"
    with open(settings, encoding="utf-8") as handle:
        hooks = json.load(handle)["hooks"]
    for call in calls:
        event = call["hook_event_name"]
        for group in hooks.get(event) or []:
            matcher = group.get("matcher")
            if "tool_name" in call and matcher and not re.fullmatch(matcher, call["tool_name"]):
                continue
            for hook in group["hooks"]:
                done = subprocess.run(["bash", "-c", hook["command"]], input=json.dumps(call), capture_output=True,
                                      text=True, env=env, cwd=ROOT)
                if done.returncode == 2:
                    return "차단", active()
                decision = ""
                if done.stdout.lstrip().startswith("{"):
                    decision = (json.loads(done.stdout).get("hookSpecificOutput") or {}).get("permissionDecision", "")
                if decision == "deny":
                    return "차단", active()
                if decision == "ask":
                    result = "확인"
    return result, active()


def codex(settings: str, call: dict, account: str, launcher: bool = False) -> tuple:
    """What Codex gets back from the bridge for this input."""
    env = {**environment(account), "CLAUDE_BRIDGE_SETTINGS": settings,
           "CLAUDE_BRIDGE_RULES_DIR": os.path.join(TMP, "rules")}
    env.pop("CLAUDE_PROJECT_DIR")  # Codex 에는 이 변수가 없다. 브리지가 스스로 정해야 한다
    command = ["bash", BRIDGE, call["hook_event_name"]]
    if launcher:  # .codex/hooks.json 에 적힌 명령 그대로 (레포 하위 폴더에서 실행)
        with open(os.path.join(ROOT, ".codex", "hooks.json"), encoding="utf-8") as handle:
            command = ["sh", "-c", json.load(handle)["hooks"][call["hook_event_name"]][0]["hooks"][0]["command"]]
    done = subprocess.run(command, input=json.dumps(call), capture_output=True, text=True, env=env,
                          cwd=os.path.join(ROOT, "src") if launcher else ROOT)
    denied = done.returncode == 2
    if done.stdout.lstrip().startswith("{"):
        specific = json.loads(done.stdout).get("hookSpecificOutput") or {}
        denied = denied or specific.get("permissionDecision") == "deny"
    if denied:
        return ("차단(확인 안내)" if "[확인 필요]" in done.stderr else "차단"), active()
    if done.returncode != 0:
        return f"오류({done.returncode})", active()
    # 통과한 셸 명령이 rules 의 prompt 에 걸리면 Codex 가 확인 창을 띄운다
    if call.get("tool_name") == "Bash" and isinstance(call["tool_input"]["command"], str):
        check = subprocess.run(["codex", "execpolicy", "check", "--rules", os.path.join(TMP, "rules", "test.rules"),
                                "--"] + call["tool_input"]["command"].split(), capture_output=True, text=True)
        if check.returncode == 0 and json.loads(check.stdout).get("decision") == "prompt":
            return "확인", active()
    return "통과", active()


def bash(event: str, command, **extra) -> dict:
    return {"session_id": "s1", "cwd": ROOT, "hook_event_name": event, "tool_name": "Bash",
            "tool_input": {"command": command}, **extra}


def edit(event: str, tool: str, path: str, **tool_input) -> dict:
    return {"session_id": "s1", "cwd": ROOT, "hook_event_name": event, "tool_name": tool,
            "tool_input": {"file_path": os.path.join(ROOT, path), **tool_input}}


def patch(event: str, body: str, cwd: str = ROOT) -> dict:
    return {"session_id": "s1", "cwd": cwd, "hook_event_name": event, "tool_name": "apply_patch",
            "tool_input": {"command": f"*** Begin Patch\n{body}\n*** End Patch"}}


def prompt(text: str) -> dict:
    return {"session_id": "s1", "cwd": ROOT, "hook_event_name": "UserPromptSubmit", "prompt": text}


def cases(extended: str) -> list:
    """(settings, name, gh account before, Claude inputs, Codex input, expected Codex result or None for 'same')."""
    real, pre, post = REAL_SETTINGS, "PreToolUse", "PostToolUse"
    rows = [
        (real, "커밋, 계정 johny-cho", "johny-cho", [bash(pre, COMMIT)], bash(pre, COMMIT)),
        (real, "커밋, 계정 johnycho", "johnycho", [bash(pre, COMMIT)], bash(pre, COMMIT)),
        (real, "푸시, 계정 johny-cho", "johny-cho", [bash(pre, PUSH)], bash(pre, PUSH)),
        (real, "푸시, 묶은 명령", "johny-cho", [bash(pre, "git add -A && " + PUSH)], bash(pre, "git add -A && " + PUSH)),
        (real, "다른 명령", "johny-cho", [bash(pre, "npm run build")], bash(pre, "npm run build")),
        (real, "커밋 (Codex 명령이 배열)", "johny-cho", [bash(pre, COMMIT)], bash(pre, COMMIT.split())),
        (real, "푸시 후 계정 원복", "johnycho", [bash(post, PUSH, tool_response={"stdout": ""})],
         bash(post, PUSH, tool_response={"stdout": ""})),
        (real, "다른 명령 후 (원복 없음)", "johnycho", [bash(post, "ls")], bash(post, "ls")),
        (real, "파일 편집 (등록된 훅 없음)", "johny-cho", [edit(pre, "Edit", "blog/a.mdx", old_string=COMMIT, new_string="b")],
         patch(pre, f"*** Update File: blog/a.mdx\n@@\n-{COMMIT}\n+b")),
        (real, "사용자 메시지 (등록된 훅 없음)", "johny-cho", [prompt(PUSH + " 해줘")], prompt(PUSH + " 해줘")),
        (extended, "새 파일, 일반 경로", "johny-cho", [edit(pre, "Write", "blog/new.mdx", content="본문")],
         patch(pre, "*** Add File: blog/new.mdx\n+본문")),
        (extended, "새 파일, 보호 폴더", "johny-cho", [edit(pre, "Write", "static/protected/a.txt", content="x")],
         patch(pre, "*** Add File: static/protected/a.txt\n+x")),
        (extended, "수정, 보호 폴더 (하위 폴더에서 상대 경로)", "johny-cho",
         [edit(pre, "Edit", "static/protected/a.txt", old_string="a", new_string="b")],
         patch(pre, "*** Update File: protected/a.txt\n@@\n-a\n+b", cwd=os.path.join(ROOT, "static"))),
        (extended, "수정, 내용에 base64 이미지", "johny-cho",
         [edit(pre, "Edit", "blog/a.mdx", old_string="a", new_string="![](data:image/png;base64,AAAA)")],
         patch(pre, "*** Update File: blog/a.mdx\n@@\n 앞줄\n-a\n+![](data:image/png;base64,AAAA)")),
        (extended, "삭제, 보호 폴더", "johny-cho", [edit(pre, "Edit", "static/protected/a.txt", old_string="a", new_string="")],
         patch(pre, "*** Delete File: static/protected/a.txt")),
        (extended, "이름 바꾸기, 보호 폴더로", "johny-cho",
         [edit(pre, "Edit", "blog/a.mdx", old_string="a", new_string="b"), edit(pre, "Write", "static/protected/b.mdx", content="b")],
         patch(pre, "*** Update File: blog/a.mdx\n*** Move to: static/protected/b.mdx\n@@\n-a\n+b")),
        (extended, "여러 파일 중 하나가 보호 폴더", "johny-cho",
         [edit(pre, "Write", "blog/ok.mdx", content="x"), edit(pre, "Write", "static/protected/no.txt", content="x")],
         patch(pre, "*** Add File: blog/ok.mdx\n+x\n*** Add File: static/protected/no.txt\n+x")),
        (extended, "배포 (확인), 단독 명령", "johny-cho", [bash(pre, "vercel --prod")], bash(pre, "vercel --prod")),
        (extended, "배포 (확인) + 커밋 계정 차단", "johny-cho", [bash(pre, COMMIT + "; vercel --prod")],
         bash(pre, COMMIT + "; vercel --prod")),
        (extended, "사용자 메시지, 일반", "johny-cho", [prompt("안녕")], prompt("안녕")),
        (extended, "사용자 메시지, 차단어", "johny-cho", [prompt("금지어 포함")], prompt("금지어 포함")),
        (extended, "편집 후처리, mdx", "johny-cho", [edit(post, "Edit", "blog/a.mdx", old_string="a", new_string="b")],
         patch(post, "*** Update File: blog/a.mdx\n@@\n-a\n+b")),
        (extended, "편집 후처리, 다른 파일", "johny-cho", [edit(post, "Edit", "src/a.ts", old_string="a", new_string="b")],
         patch(post, "*** Update File: src/a.ts\n@@\n-a\n+b")),
    ]
    rows = [row + (None,) for row in rows]
    # Codex 훅은 확인 창을 띄울 수 없다: rules 가 알아보지 못하는 형태는 막고 다시 실행하게 한다 (설계상 차이)
    rows.append((extended, "배포 (확인), 묶은 명령", "johny-cho", [bash(pre, "cd tools/joyutils && vercel --prod")],
                 bash(pre, "cd tools/joyutils && vercel --prod"), "차단(확인 안내)"))
    return rows


def main() -> int:
    extended = setup()
    different = 0
    print("| 훅 설정 | 상황 | 이벤트 | Claude | Codex | gh 계정 (Claude / Codex) | 판정 |")
    print("|---|---|---|---|---|---|---|")
    try:
        for settings, name, account, claude_calls, codex_call, expected in cases(extended):
            left, left_account = claude(settings, claude_calls, account)
            right, right_account = codex(settings, codex_call, account)
            same = left_account == right_account and right == (expected or left)
            different += not same
            verdict = ("같음" if not expected else "설계상 차이") if same else "다름"
            source = "실제" if settings == REAL_SETTINGS else "임시"
            print(f"| {source} | {name} | {codex_call['hook_event_name']} / {codex_call.get('tool_name', '-')} "
                  f"| {left} | {right} | {left_account} / {right_account} | {verdict} |")
        # .codex/hooks.json 에 적힌 명령 그대로, 레포 하위 폴더에서
        launched, _ = codex(REAL_SETTINGS, bash("PreToolUse", COMMIT), "johny-cho", launcher=True)
        different += launched != "차단"
        print(f"| 실제 | hooks.json 명령 그대로 (하위 폴더에서 커밋) | PreToolUse / Bash | 차단 | {launched} | - "
              f"| {'같음' if launched == '차단' else '다름'} |")
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
    print(f"\n다른 결과: {different}건")
    return 1 if different else 0


if __name__ == "__main__":
    sys.exit(main())
