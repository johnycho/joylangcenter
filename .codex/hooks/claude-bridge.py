#!/usr/bin/env python3
"""Runs the Claude Code hooks registered in .claude/settings.json from a Codex hook.

.codex/hooks.json registers this one script for every event. It reads the Codex hook input on stdin,
rewrites it into the input a Claude hook expects, runs the matching hooks in the order settings.json
lists them, and turns their results into what Codex understands. The hook list lives only in
.claude/settings.json, so a hook added there also runs in Codex without touching .codex/hooks.json.

Input (Codex → Claude)
  shell tools (Bash, ...)   tool_name "Bash", tool_input.command as one string
  apply_patch               one call per file in the patch:
                              *** Add File     → Write {file_path, content}
                              *** Update File  → Edit  {file_path, old_string, new_string, edits}
                              *** Delete File  → Edit  {file_path, old_string, new_string: ""}
                              *** Move to      → the old path as Edit, the new path as Write
                            file_path is absolute (relative paths resolve against workdir, then cwd)
  everything else           passed through unchanged
  CLAUDE_PROJECT_DIR        the repo this script lives in

Result (Claude → Codex)
  exit 0                    pass (stderr is forwarded)
  exit 2, or a deny/block   PreToolUse: {"hookSpecificOutput": {"permissionDecision": "deny", ...}}
  decision in stdout JSON   other events: exit 2 with the reason on stderr
  permissionDecision "ask"  Codex hooks cannot ask. A lone shell command that a .codex/rules/*.rules
                            prompt rule matches passes (Codex then shows its own approval prompt);
                            anything else is denied with a note on how to get the confirmation
  other exit codes          not blocking, as in Claude: stderr is forwarded and this script exits 1

CLAUDE_BRIDGE_SETTINGS and CLAUDE_BRIDGE_RULES_DIR point the script at other files, for tests.
"""

import glob
import json
import os
import re
import shlex
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SETTINGS = os.environ.get("CLAUDE_BRIDGE_SETTINGS") or os.path.join(ROOT, ".claude", "settings.json")
RULES_DIR = os.environ.get("CLAUDE_BRIDGE_RULES_DIR") or os.path.join(ROOT, ".codex", "rules")
SHELL_TOOLS = {"Bash", "shell", "local_shell", "exec_command", "shell_command", "unified_exec"}
TOOL_EVENTS = {"PreToolUse", "PostToolUse", "PermissionRequest"}
DEFAULT_TIMEOUT = 60


def patch_files(patch: str) -> list:
    """Splits an apply_patch body into (operation, path, move_to, old_text, new_text, hunks) per file."""
    files, current = [], None
    for line in patch.splitlines():
        header = re.match(r"^\*\*\* (Add|Update|Delete) File: (.+?)\s*$", line)
        if header:
            current = {"op": header.group(1), "path": header.group(2), "move_to": None, "hunks": [[[], []]]}
            files.append(current)
        elif current is None or line.startswith("*** End"):
            continue
        elif line.startswith("*** Move to: "):
            current["move_to"] = line[len("*** Move to: "):].strip()
        elif line.startswith("@@"):
            current["hunks"].append([[], []])
        elif line.startswith("+"):
            current["hunks"][-1][1].append(line[1:])
        elif line.startswith("-"):
            current["hunks"][-1][0].append(line[1:])
        elif line.startswith(" "):
            current["hunks"][-1][0].append(line[1:])
            current["hunks"][-1][1].append(line[1:])
    for entry in files:
        entry["hunks"] = [("\n".join(old), "\n".join(new)) for old, new in entry["hunks"] if old or new]
        entry["old"] = "\n".join(old for old, _ in entry["hunks"])
        entry["new"] = "\n".join(new for _, new in entry["hunks"])
    return files


def claude_calls(data: dict) -> list:
    """The Claude-format hook inputs that one Codex hook input stands for."""
    if data.get("hook_event_name") not in TOOL_EVENTS:
        return [data]
    name, tool_input = data.get("tool_name") or "", data.get("tool_input") or {}
    if not isinstance(tool_input, dict):
        tool_input = {"command": tool_input}
    command = tool_input.get("command")
    if name in SHELL_TOOLS:
        if isinstance(command, list):
            command = shlex.join(str(part) for part in command)
        return [{**data, "tool_name": "Bash", "tool_input": {**tool_input, "command": command or ""}}]
    if name != "apply_patch":
        return [data]

    base = data.get("cwd") or os.getcwd()
    if tool_input.get("workdir"):
        base = os.path.join(base, tool_input["workdir"])
    absolute = lambda path: os.path.normpath(os.path.join(base, path))
    patch = command if isinstance(command, str) else str(tool_input.get("input") or tool_input.get("patch") or "")
    calls = []
    for entry in patch_files(patch):
        path = absolute(entry["path"])
        if entry["op"] == "Add":
            calls.append(("Write", {"file_path": path, "content": entry["new"]}))
            continue
        edits = [{"old_string": old, "new_string": new} for old, new in entry["hunks"]]
        new = "" if entry["op"] == "Delete" else entry["new"]
        calls.append(("Edit", {"file_path": path, "old_string": entry["old"], "new_string": new, "edits": edits}))
        if entry["move_to"]:
            calls.append(("Write", {"file_path": absolute(entry["move_to"]), "content": entry["new"]}))
    return [{**data, "tool_name": tool, "tool_input": converted} for tool, converted in calls]


def matches(matcher, tool_name: str) -> bool:
    if matcher in (None, "", "*"):
        return True
    try:
        return re.fullmatch(matcher, tool_name) is not None
    except re.error:
        return matcher == tool_name


def verdict(event: str, code: int, stdout: str, stderr: str):
    """(decision, reason) of one Claude hook run: pass, deny, ask or error."""
    if code == 2:
        return "deny", stderr.strip()
    if code != 0:
        return "error", stderr.strip()
    try:
        out = json.loads(stdout) if stdout.lstrip().startswith("{") else {}
    except ValueError:
        out = {}
    specific = out.get("hookSpecificOutput") or {}
    decision = specific.get("permissionDecision") if event == "PreToolUse" else None
    reason = specific.get("permissionDecisionReason") or out.get("reason") or out.get("stopReason") or ""
    if decision in ("deny", "ask"):
        return decision, reason
    if out.get("decision") == "block" or out.get("continue") is False:
        return "deny", reason
    return "pass", ""


def rules_prompt(command: str) -> bool:
    """Whether a .codex/rules prompt rule matches this command run on its own."""
    rules = sorted(glob.glob(os.path.join(RULES_DIR, "*.rules")))
    if not rules or not command.strip():
        return False
    try:
        lexer = shlex.shlex(command, posix=True, punctuation_chars=True)
        lexer.whitespace_split = True
        words = list(lexer)
    except ValueError:
        return False
    # 다른 명령과 묶였거나 치환·재지정이 있으면 rules 의 접두 일치로는 판단할 수 없다
    if not words or any(set(word) <= set("();<>|&") for word in words) or re.search(r"[`\n]|\$\(", command):
        return False
    args = ["codex", "execpolicy", "check"]
    for path in rules:
        args += ["--rules", path]
    try:
        done = subprocess.run(args + ["--"] + words, capture_output=True, text=True, timeout=20)
        return json.loads(done.stdout).get("decision") == "prompt"
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return False


def block(event: str, reason: str) -> int:
    reason = reason or "훅이 이 작업을 막았습니다"
    print(reason, file=sys.stderr)
    if event != "PreToolUse":
        return 2
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                             "permissionDecisionReason": reason}}, ensure_ascii=False))
    return 0


def main() -> int:
    raw = sys.stdin.read()
    try:
        data = json.loads(raw) if raw.strip() else {}
    except ValueError:
        print("[claude-bridge] 훅 입력을 해석하지 못했습니다", file=sys.stderr)
        return 1
    event = data.get("hook_event_name") or (sys.argv[1] if len(sys.argv) > 1 else "")
    data["hook_event_name"] = event
    try:
        with open(SETTINGS, encoding="utf-8") as handle:
            groups = (json.load(handle).get("hooks") or {}).get(event) or []
    except (OSError, ValueError) as error:
        print(f"[claude-bridge] {SETTINGS} 을 읽지 못했습니다: {error}", file=sys.stderr)
        return 1
    if not groups:
        return 0

    calls = claude_calls(data)
    cwd = data.get("cwd") if os.path.isdir(data.get("cwd") or "") else ROOT
    env = {**os.environ, "CLAUDE_PROJECT_DIR": ROOT}
    ask, failed, context = None, False, []
    for group in groups:
        for hook in group.get("hooks") or []:
            if hook.get("type", "command") != "command" or not hook.get("command"):
                continue
            for call in calls:
                if event in TOOL_EVENTS and not matches(group.get("matcher"), call.get("tool_name") or ""):
                    continue
                try:
                    done = subprocess.run(["bash", "-c", hook["command"]], input=json.dumps(call, ensure_ascii=False),
                                          capture_output=True, text=True, cwd=cwd, env=env,
                                          timeout=hook.get("timeout") or DEFAULT_TIMEOUT)
                    code, stdout, stderr = done.returncode, done.stdout, done.stderr
                except subprocess.TimeoutExpired:
                    code, stdout, stderr = 1, "", f"[claude-bridge] 훅 시간 초과: {hook['command']}"
                decision, reason = verdict(event, code, stdout, stderr)
                if decision == "deny":
                    return block(event, reason)
                if decision == "ask":
                    ask = ask or (call, reason)
                    continue
                if stderr.strip():
                    print(stderr.strip(), file=sys.stderr)
                if decision == "error":
                    failed = True
                # 사용자 메시지·세션 시작 훅의 표준 출력은 Claude 에서 대화에 더해지는 내용이다
                elif event in ("UserPromptSubmit", "SessionStart") and stdout.strip():
                    context.append(stdout.strip())

    if ask:
        call, reason = ask
        if call.get("tool_name") == "Bash" and rules_prompt(call["tool_input"].get("command") or ""):
            return 0
        return block(event, (
            f"[확인 필요] {reason}\n"
            "Codex 훅은 확인 창을 띄울 수 없어 막았습니다. .codex/rules/*.rules 의 prompt 규칙이 알아보는 형태"
            "(다른 명령과 묶지 않은 단독 명령)로 다시 실행하면 Codex 확인 창이 뜹니다. "
            "맞는 규칙이 없으면 사용자에게 번호 선택지로 확인받고, 사용자가 직접 실행하게 안내하세요."))
    if context:
        print("\n".join(context))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
