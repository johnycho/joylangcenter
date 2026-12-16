#!/usr/bin/env python3
"""Checks that a hook check gives the same result in Claude Code and in Codex.

Each case is one situation written twice: the input Claude Code sends and the input Codex sends.
The Claude side runs the hooks of .claude/settings.json the way Claude Code does (matcher, exit code,
permissionDecision). The Codex side runs the command written in .codex/hooks.json, from a subfolder,
the way Codex does. Results are compared as pass, deny or ask, plus the gh account left afterwards.

With --before <git ref> the same cases also run on the hook files of that ref (for example HEAD
before a hook refactor), so a refactor can be checked to keep every result.

Nothing real is touched: every run uses a temp copy of the hook files in a temp git repo, `gh` is a
stub whose active account lives in a temp file, and the extra checks that this repo does not have yet
(edits, asking, user prompts) and a .rules file exist only in that temp copy.

Usage: python3 .codex/hooks/run-check.test.py [--before HEAD]     (exit 1 if any case differs)
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
TMP = os.path.realpath(tempfile.mkdtemp(prefix="run-check-test."))
GH_STATE = os.path.join(TMP, "gh-active")
HOOK_FILES = [".ai-agent-common/hooks", ".claude/settings.json", ".claude/hooks", ".codex/hooks.json", ".codex/hooks"]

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

# 이 레포에 아직 없는 종류의 검사(편집 차단, 확인 요청, 사용자 메시지, 편집 후처리) — 정규화 입력(HOOK_*)을 읽는 형식
EXTRA_CHECKS = {
    "guard-edit": """while IFS= read -r path; do
  case "$path" in "$HOOK_PROJECT_DIR"/static/protected/*) echo "보호 폴더는 고칠 수 없습니다: $path" >&2; exit 2;; esac
  case "$path" in /*) ;; *) echo "절대 경로가 아닙니다: $path" >&2; exit 2;; esac
done <<<"$HOOK_PATHS"
exit 0
""",
    "ask-deploy": """printf '%s' "$HOOK_CMD" | grep -Eq '(^|[;&|[:space:]])vercel([[:space:]]|$)' || exit 0
echo "Vercel 배포는 사용자 확인 후 진행"; exit 3
""",
    "prompt": """printf '%s' "$HOOK_PROMPT" | grep -q '금지어' && { echo "이 메시지는 받을 수 없습니다" >&2; exit 2; }
echo "참고: 메시지를 받았습니다"
""",
    "after-edit": """printf '%s\\n' "$HOOK_PATHS" | grep -q '\\.mdx$' && { echo "mdx 를 고쳤으면 빌드로 확인하세요" >&2; exit 2; }
exit 0
""",
}

# 같은 검사를 옛 형식(Claude 훅 입력 JSON 을 stdin 으로 읽는 훅 — claude-bridge 시절)으로 쓴 것, --before 용
LEGACY_EXTRA_HOOKS = {
    "guard-edit": """input=$(cat)
path=$(printf '%s' "$input" | jq -r '.tool_input.file_path')
case "$path" in "$CLAUDE_PROJECT_DIR"/static/protected/*) echo "보호 폴더는 고칠 수 없습니다: $path" >&2; exit 2;; esac
case "$path" in /*) ;; *) echo "절대 경로가 아닙니다: $path" >&2; exit 2;; esac
exit 0
""",
    "ask-deploy": """input=$(cat)
printf '%s' "$input" | jq -r '.tool_input.command' | grep -Eq '(^|[;&|[:space:]])vercel([[:space:]]|$)' || exit 0
jq -n '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "Vercel 배포는 사용자 확인 후 진행"}}'
""",
    "prompt": """input=$(cat)
printf '%s' "$input" | jq -r '.prompt' | grep -q '금지어' && { echo "이 메시지는 받을 수 없습니다" >&2; exit 2; }
echo "참고: 메시지를 받았습니다"
""",
    "after-edit": """input=$(cat)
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


def make_root(name: str, ref, extended: bool) -> str:
    """A temp git repo holding the hook files of `ref` (None: the working tree), with the extra checks if `extended`."""
    root = os.path.join(TMP, name)
    os.makedirs(root)
    if ref is None:
        for path in HOOK_FILES:
            source = os.path.join(REPO, path)
            if os.path.isdir(source):
                shutil.copytree(source, os.path.join(root, path), ignore=shutil.ignore_patterns("*.test.py"))
            elif os.path.exists(source):
                os.makedirs(os.path.dirname(os.path.join(root, path)), exist_ok=True)
                shutil.copy2(source, os.path.join(root, path))
    else:
        listed = subprocess.run(["git", "-C", REPO, "ls-tree", "--name-only", ref, "--"] + HOOK_FILES,
                                capture_output=True, text=True, check=True).stdout.split()
        archive = subprocess.run(["git", "-C", REPO, "archive", ref, "--"] + listed, capture_output=True, check=True)
        subprocess.run(["tar", "-x", "-C", root], input=archive.stdout, check=True)
    os.makedirs(os.path.join(root, "src"), exist_ok=True)
    subprocess.run(["git", "init", "-q", root], check=True)

    if extended:
        legacy = not os.path.exists(os.path.join(root, ".claude", "hooks", "run-check.sh"))
        for check, body in (LEGACY_EXTRA_HOOKS if legacy else EXTRA_CHECKS).items():
            with open(os.path.join(root, ".ai-agent-common", "hooks", check + ".sh"), "w", encoding="utf-8") as handle:
                handle.write(body)
        os.makedirs(os.path.join(root, ".codex", "rules"), exist_ok=True)
        with open(os.path.join(root, ".codex", "rules", "test.rules"), "w", encoding="utf-8") as handle:
            handle.write(RULES)
        settings_path = os.path.join(root, ".claude", "settings.json")
        with open(settings_path, encoding="utf-8") as handle:
            settings = json.load(handle)
        if legacy:
            hook = lambda check: {"type": "command", "command": f'bash "$CLAUDE_PROJECT_DIR/.ai-agent-common/hooks/{check}.sh"'}
        else:
            hook = lambda check: {"type": "command", "command": f'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/run-check.sh" {check}'}
        hooks = settings["hooks"]
        hooks["PreToolUse"] += [{"matcher": "Edit|Write", "hooks": [hook("guard-edit")]},
                                {"matcher": "Bash", "hooks": [hook("ask-deploy")]}]
        hooks["PostToolUse"] += [{"matcher": "Edit|Write", "hooks": [hook("after-edit")]}]
        hooks["UserPromptSubmit"] = [{"hooks": [hook("prompt")]}]
        with open(settings_path, "w", encoding="utf-8") as handle:
            json.dump(settings, handle)
    return root


def environment(account: str) -> dict:
    with open(GH_STATE, "w", encoding="utf-8") as handle:
        handle.write(account)
    env = {**os.environ, "PATH": os.path.join(TMP, "bin") + os.pathsep + os.environ["PATH"], "GH_STUB_STATE": GH_STATE}
    env.pop("CLAUDE_PROJECT_DIR", None)
    return env


def active() -> str:
    with open(GH_STATE, encoding="utf-8") as handle:
        return handle.read().strip()


def localize(call: dict, root: str) -> dict:
    """Puts the case's placeholder repo path (@ROOT@) onto this root."""
    return json.loads(json.dumps(call).replace("@ROOT@", root))


def claude(root: str, calls: list, account: str) -> tuple:
    """What Claude Code does with these inputs: every matching hook runs, a deny wins over an ask."""
    env, result = {**environment(account), "CLAUDE_PROJECT_DIR": root}, "통과"
    with open(os.path.join(root, ".claude", "settings.json"), encoding="utf-8") as handle:
        hooks = json.load(handle)["hooks"]
    for call in calls:
        call = localize(call, root)
        for group in hooks.get(call["hook_event_name"]) or []:
            matcher = group.get("matcher")
            if "tool_name" in call and matcher and not re.fullmatch(matcher, call["tool_name"]):
                continue
            for hook in group["hooks"]:
                done = subprocess.run(["bash", "-c", hook["command"]], input=json.dumps(call), capture_output=True,
                                      text=True, env=env, cwd=root)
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


def codex(root: str, call: dict, account: str) -> tuple:
    """What Codex gets back from the command written in .codex/hooks.json, run from a subfolder of the repo."""
    call = localize(call, root)
    with open(os.path.join(root, ".codex", "hooks.json"), encoding="utf-8") as handle:
        command = json.load(handle)["hooks"][call["hook_event_name"]][0]["hooks"][0]["command"]
    done = subprocess.run(["sh", "-c", command], input=json.dumps(call), capture_output=True, text=True,
                          env=environment(account), cwd=os.path.join(root, "src"))
    denied = done.returncode == 2
    if done.stdout.lstrip().startswith("{"):
        denied = denied or (json.loads(done.stdout).get("hookSpecificOutput") or {}).get("permissionDecision") == "deny"
    if denied:
        return ("차단(확인 안내)" if "[확인 필요]" in done.stderr else "차단"), active()
    if done.returncode != 0:
        return f"오류({done.returncode})", active()
    # 통과한 셸 명령이 rules 의 prompt 에 걸리면 Codex 가 확인 창을 띄운다
    rules = os.path.join(root, ".codex", "rules", "test.rules")
    if os.path.exists(rules) and call.get("tool_name") == "Bash" and isinstance(call["tool_input"]["command"], str):
        check = subprocess.run(["codex", "execpolicy", "check", "--rules", rules, "--"]
                               + call["tool_input"]["command"].split(), capture_output=True, text=True)
        if check.returncode == 0 and json.loads(check.stdout).get("decision") == "prompt":
            return "확인", active()
    return "통과", active()


def bash(event: str, command, **extra) -> dict:
    return {"session_id": "s1", "cwd": "@ROOT@", "hook_event_name": event, "tool_name": "Bash",
            "tool_input": {"command": command}, **extra}


def edit(event: str, tool: str, path: str, **tool_input) -> dict:
    return {"session_id": "s1", "cwd": "@ROOT@", "hook_event_name": event, "tool_name": tool,
            "tool_input": {"file_path": "@ROOT@/" + path, **tool_input}}


def patch(event: str, body: str, cwd: str = "@ROOT@") -> dict:
    return {"session_id": "s1", "cwd": cwd, "hook_event_name": event, "tool_name": "apply_patch",
            "tool_input": {"command": f"*** Begin Patch\n{body}\n*** End Patch"}}


def prompt(text: str) -> dict:
    return {"session_id": "s1", "cwd": "@ROOT@", "hook_event_name": "UserPromptSubmit", "prompt": text}


def cases() -> list:
    """(extended, name, gh account before, Claude inputs, Codex input, expected Codex result or None for 'same as Claude')."""
    pre, post = "PreToolUse", "PostToolUse"
    rows = [
        (False, "커밋, 계정 johny-cho (차단)", "johny-cho", [bash(pre, COMMIT)], bash(pre, COMMIT)),
        (False, "커밋, 계정 johnycho (통과)", "johnycho", [bash(pre, COMMIT)], bash(pre, COMMIT)),
        (False, "푸시, 계정 johny-cho (차단)", "johny-cho", [bash(pre, PUSH)], bash(pre, PUSH)),
        (False, "푸시, 묶은 명령", "johny-cho", [bash(pre, "git add -A && " + PUSH)], bash(pre, "git add -A && " + PUSH)),
        (False, "다른 명령 (통과)", "johny-cho", [bash(pre, "npm run build")], bash(pre, "npm run build")),
        (False, "커밋 (Codex 명령이 배열)", "johny-cho", [bash(pre, COMMIT)], bash(pre, COMMIT.split())),
        (False, "푸시 후 계정 원복", "johnycho", [bash(post, PUSH, tool_response={"stdout": ""})],
         bash(post, PUSH, tool_response={"stdout": ""})),
        (False, "다른 명령 후 (원복 없음)", "johnycho", [bash(post, "ls")], bash(post, "ls")),
        (False, "파일 편집 (등록된 검사 없음)", "johny-cho", [edit(pre, "Edit", "blog/a.mdx", old_string=COMMIT, new_string="b")],
         patch(pre, f"*** Update File: blog/a.mdx\n@@\n-{COMMIT}\n+b")),
        (False, "사용자 메시지 (등록된 검사 없음)", "johny-cho", [prompt(PUSH + " 해줘")], prompt(PUSH + " 해줘")),
        (True, "새 파일, 일반 경로", "johny-cho", [edit(pre, "Write", "blog/new.mdx", content="본문")],
         patch(pre, "*** Add File: blog/new.mdx\n+본문")),
        (True, "새 파일, 보호 폴더", "johny-cho", [edit(pre, "Write", "static/protected/a.txt", content="x")],
         patch(pre, "*** Add File: static/protected/a.txt\n+x")),
        (True, "수정, 보호 폴더 (하위 폴더에서 상대 경로)", "johny-cho",
         [edit(pre, "Edit", "static/protected/a.txt", old_string="a", new_string="b")],
         patch(pre, "*** Update File: protected/a.txt\n@@\n-a\n+b", cwd="@ROOT@/static")),
        (True, "삭제, 보호 폴더", "johny-cho", [edit(pre, "Edit", "static/protected/a.txt", old_string="a", new_string="")],
         patch(pre, "*** Delete File: static/protected/a.txt")),
        (True, "이름 바꾸기, 보호 폴더로", "johny-cho",
         [edit(pre, "Edit", "blog/a.mdx", old_string="a", new_string="b"), edit(pre, "Write", "static/protected/b.mdx", content="b")],
         patch(pre, "*** Update File: blog/a.mdx\n*** Move to: static/protected/b.mdx\n@@\n-a\n+b")),
        (True, "여러 파일 중 하나가 보호 폴더", "johny-cho",
         [edit(pre, "Write", "blog/ok.mdx", content="x"), edit(pre, "Write", "static/protected/no.txt", content="x")],
         patch(pre, "*** Add File: blog/ok.mdx\n+x\n*** Add File: static/protected/no.txt\n+x")),
        (True, "배포 (확인), 단독 명령", "johny-cho", [bash(pre, "vercel --prod")], bash(pre, "vercel --prod")),
        (True, "배포 (확인) + 커밋 계정 차단", "johny-cho", [bash(pre, COMMIT + "; vercel --prod")],
         bash(pre, COMMIT + "; vercel --prod")),
        (True, "사용자 메시지, 일반", "johny-cho", [prompt("안녕")], prompt("안녕")),
        (True, "사용자 메시지, 차단어", "johny-cho", [prompt("금지어 포함")], prompt("금지어 포함")),
        (True, "편집 후처리, mdx", "johny-cho", [edit(post, "Edit", "blog/a.mdx", old_string="a", new_string="b")],
         patch(post, "*** Update File: blog/a.mdx\n@@\n-a\n+b")),
        (True, "편집 후처리, 다른 파일", "johny-cho", [edit(post, "Edit", "src/a.ts", old_string="a", new_string="b")],
         patch(post, "*** Update File: src/a.ts\n@@\n-a\n+b")),
    ]
    rows = [row + (None,) for row in rows]
    # Codex 훅은 확인 창을 띄울 수 없다: rules 가 알아보지 못하는 형태는 막고 다시 실행하게 한다 (설계상 차이)
    rows.append((True, "배포 (확인), 묶은 명령", "johny-cho", [bash(pre, "cd tools/joyutils && vercel --prod")],
                 bash(pre, "cd tools/joyutils && vercel --prod"), "차단(확인 안내)"))
    return rows


# 검사가 명령만 보게 바뀌며 생긴 차이(--before 비교용): 옛 훅은 입력 JSON 전체에서 글자를 찾아 명령 밖 필드에도 걸렸다
INPUT_FIELD_CASES = [
    ("설명 필드에만 'git commit' (명령은 git status)", "johny-cho",
     bash("PreToolUse", "git status", tool_input={"command": "git status", "description": "git commit 전 상태 확인"})),
    ("명령 출력에만 'git commit' (명령은 git log) 뒤 원복", "johnycho",
     bash("PostToolUse", "git log -1", tool_response={"stdout": "chore: git commit 규칙 정리"})),
]


def run(before) -> int:
    os.makedirs(os.path.join(TMP, "bin"))
    stub = os.path.join(TMP, "bin", "gh")
    with open(stub, "w", encoding="utf-8") as handle:
        handle.write(GH_STUB)
    os.chmod(stub, 0o755)
    roots = {(when, extended): make_root(f"{when}-{'ext' if extended else 'real'}", ref, extended)
             for when, ref in [("after", None)] + ([("before", before)] if before else [])
             for extended in (False, True)}

    different = 0
    if before:
        print("| 검사 | 상황 | 이벤트 / 도구 | 전 Claude | 후 Claude | 전 Codex | 후 Codex | gh 계정 (전 C / 후 C / 전 X / 후 X) | 판정 |")
        print("|---|---|---|---|---|---|---|---|---|")
    else:
        print("| 검사 | 상황 | 이벤트 / 도구 | Claude | Codex | gh 계정 (Claude / Codex) | 판정 |")
        print("|---|---|---|---|---|---|---|")
    for extended, name, account, claude_calls, codex_call, expected in cases():
        after_claude = claude(roots["after", extended], claude_calls, account)
        after_codex = codex(roots["after", extended], codex_call, account)
        same = after_codex[1] == after_claude[1] and after_codex[0] == (expected or after_claude[0])
        cells = []
        if before:
            before_claude = claude(roots["before", extended], claude_calls, account)
            before_codex = codex(roots["before", extended], codex_call, account)
            same = same and before_claude == after_claude and before_codex == after_codex
            cells = [before_claude[0], after_claude[0], before_codex[0], after_codex[0],
                     " / ".join(x[1] for x in (before_claude, after_claude, before_codex, after_codex))]
        else:
            cells = [after_claude[0], after_codex[0], f"{after_claude[1]} / {after_codex[1]}"]
        different += not same
        verdict = ("같음" if not expected else "설계상 차이(Codex 확인 창 없음)") if same else "다름"
        print(f"| {'실제+임시' if extended else '실제'} | {name} | {codex_call['hook_event_name']} / "
              f"{codex_call.get('tool_name', '-')} | " + " | ".join(cells) + f" | {verdict} |")

    if before:
        print("\n입력 필드 차이 (Claude 입력, 전 → 후)\n")
        print("| 상황 | 전 | 후 | gh 계정 (전 / 후) |")
        print("|---|---|---|---|")
        for name, account, call in INPUT_FIELD_CASES:
            old = claude(roots["before", False], [call], account)
            new = claude(roots["after", False], [call], account)
            print(f"| {name} | {old[0]} | {new[0]} | {old[1]} / {new[1]} |")
    print(f"\n다른 결과: {different}건")
    return 1 if different else 0


def main() -> int:
    before = None
    if len(sys.argv) == 3 and sys.argv[1] == "--before":
        before = sys.argv[2]
    elif len(sys.argv) != 1:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    try:
        return run(before)
    finally:
        shutil.rmtree(TMP, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
