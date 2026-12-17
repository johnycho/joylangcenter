#!/usr/bin/env python3
"""Claude Code PreToolUse 훅: 이 mod 의 `request-approval.sh --title …` 를 확인 창(ask)으로 바꾼다.

승인이 필요한 세션이 이 명령을 실행하면 그 탭에 Claude Code 확인 창이 뜬다(Orca 입력 대기 중).
허용하면 명령이 실행돼 승인, 거부하면 명령이 실행되지 않아 거절이다 — 일반 권한 확인(ask)과 같다.
확인 창을 띄울 때 세션별 표시 파일을 남겨, 훅 없이(확인 창 없이) 실행된 명령은 스크립트가 승인으로 보지 않게 한다.
등록은 같은 폴더의 install-hook.sh(사용자가 PC 마다 한 번 실행)가 ~/.claude/settings.json 에 한다.
"""
import json
import os
import re
import shlex
import sys
import time

MOD = os.path.basename(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
ASKED = os.path.expanduser("~/.local/state/claude-approvals/asked")


def option(args, name):
    for i, a in enumerate(args):
        if a == name and i + 1 < len(args):
            return args[i + 1]
        if a.startswith(name + "="):
            return a[len(name) + 1:]
    return ""


def invoked_args(cmd):
    """명령 안에서 이 mod 의 request-approval.sh 를 실제로 실행하는 부분의 인자. 없으면 None.

    grep·cat·문서 편집처럼 경로가 글자로만 들어간 명령에는 반응하지 않도록, 명령을 ; && || | 로 나눈
    각 부분의 맨 앞(또는 bash/sh 다음)이 그 스크립트일 때만 본다.
    """
    try:
        lex = shlex.shlex(cmd, posix=True, punctuation_chars=True)
        lex.whitespace_split = True
        tokens = list(lex)
    except ValueError:
        return None
    seg = []
    for tok in tokens + [";"]:
        if tok in (";", "&&", "||", "|", "&", ";;"):
            words = [w for w in seg if not re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", w)]
            if words and words[0] in ("bash", "sh", "exec"):
                words = words[1:]
            if words and words[0].endswith(MOD + "/bin/request-approval.sh"):
                return words[1:]
            seg = []
        else:
            seg.append(tok)
    return None


def main():
    try:
        data = json.load(sys.stdin)
    except ValueError:
        return
    if data.get("tool_name") != "Bash":
        return
    cmd = str((data.get("tool_input") or {}).get("command") or "")
    args = invoked_args(cmd)
    if args is None:
        return
    title, detail = option(args, "--title"), option(args, "--detail")
    if not title:
        return
    session = str(data.get("session_id") or "")
    if session:
        os.makedirs(ASKED, exist_ok=True)
        with open(os.path.join(ASKED, session), "w", encoding="utf-8") as fp:
            json.dump({"title": title, "at": time.time()}, fp, ensure_ascii=False)
    reason = f"🙋 승인 요청: {title}" + (f" — {detail}" if detail else "") + " (허용 = 승인, 거부 = 거절)"
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "ask",
        "permissionDecisionReason": reason,
    }}, ensure_ascii=False))


if __name__ == "__main__":
    main()
