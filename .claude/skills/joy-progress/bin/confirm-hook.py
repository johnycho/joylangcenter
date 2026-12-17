#!/usr/bin/env python3
"""Claude Code PreToolUse 훅: 이 mod 의 `request-approval.sh --confirm <요청ID>` 를 확인 창(ask)으로 바꾼다.

mod 는 tool.check 로 확인 창을 띄울 수 없어(기본 보안 플러그인이 먼저 처리) 사용자 설정 훅으로 띄운다.
확인 창이 뜨면 그 탭이 Orca 에서 입력 대기 중으로 보인다. 허용·거부 결과 기록과 전달은 mod 가 한다.
등록은 같은 폴더의 install-hook.sh 가 ~/.claude/settings.json 에 한다(사용자가 실행).
"""
import json
import os
import re
import sys

MOD = os.path.basename(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))


def main():
    try:
        data = json.load(sys.stdin)
    except ValueError:
        return
    if data.get("tool_name") != "Bash":
        return
    cmd = str((data.get("tool_input") or {}).get("command") or "")
    m = re.search(re.escape(MOD) + r"/bin/request-approval\.sh\s+--confirm\s+(\S+)", cmd)
    if not m:
        return
    rid = m.group(1)
    title = ""
    try:
        with open(os.path.expanduser("~/.local/state/claude-approvals/requests.jsonl"), encoding="utf-8") as fp:
            for line in fp:
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                if r.get("id") == rid:
                    title = r.get("title") or ""
    except OSError:
        pass
    if not title:
        return  # 결정할 요청이 없으면 확인 창을 띄우지 않는다(명령은 아무것도 기록하지 않음)
    # 확인 창을 띄웠다는 표시 — mod 는 이 표시가 있을 때만 허용·거부를 승인·거절로 기록한다
    # (훅이 없어 확인 창 없이 실행된 --confirm 은 승인되지 않게)
    asked = os.path.expanduser("~/.local/state/claude-approvals/asked")
    os.makedirs(asked, exist_ok=True)
    with open(os.path.join(asked, rid), "w", encoding="utf-8") as fp:
        fp.write("asked")
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "ask",
        "permissionDecisionReason": f"🙋 승인 요청: {title} — 허용 = 승인, 거부 = 거절",
    }}, ensure_ascii=False))


if __name__ == "__main__":
    main()
