#!/usr/bin/env bash
# 이 mod 의 확인 창 훅(bin/confirm-hook.py)을 사용자 설정 ~/.claude/settings.json 의 PreToolUse(Bash)에 등록한다.
# 이미 등록돼 있으면 아무것도 하지 않는다. 레포 설정은 건드리지 않는다(Codex 어댑터가 레포 설정 훅을 함께 읽으므로).
# Claude 가 자기 설정을 바꾸는 일이라 사용자가 직접 실행한다: ! bash ~/.claude/skills/<mod>/bin/install-hook.sh
set -euo pipefail
mod="$(basename "$(cd "$(dirname "$0")/.." && pwd -P)")"
hook="python3 \"\$HOME/.claude/skills/$mod/bin/confirm-hook.py\""
settings="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"
python3 - "$settings" "$hook" <<'PY'
import json, os, sys
path, hook = sys.argv[1], sys.argv[2]
data = json.load(open(path)) if os.path.exists(path) else {}
pre = data.setdefault("hooks", {}).setdefault("PreToolUse", [])
if any(h.get("command") == hook for g in pre for h in g.get("hooks", [])):
    print(f"확인 창 훅: 변경 없음 — {hook}")
    sys.exit(0)
pre.append({"matcher": "Bash", "hooks": [{"type": "command", "command": hook}]})
tmp = path + ".tmp"
with open(tmp, "w") as fp:
    json.dump(data, fp, ensure_ascii=False, indent=2)
    fp.write("\n")
os.replace(tmp, path)
print(f"확인 창 훅 등록: {hook}")
PY
