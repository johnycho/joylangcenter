#!/usr/bin/env python3
"""Checks trust-check.py against a fake `codex app-server` — the real Codex config is never read or written.

The fake codex answers initialize, hooks/list and config/value/write from a temp state file, lists one
hook of another repo next to this repo's hooks (it must be left alone), and logs every write.
CODEX_HOME and HOME point to a temp folder, so the --trust backup lands there too.

Usage: python3 .codex/hooks/trust-check.test.py     (exit 1 if any case fails)
"""
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.realpath(os.path.join(HERE, "..", ".."))
SCRIPT = os.path.join(HERE, "trust-check.py")
OURS = os.path.join(ROOT, ".codex", "hooks.json")
OTHER = "/elsewhere/repo/.codex/hooks.json"

FAKE_CODEX = r'''#!/usr/bin/env python3
import json, os, sys
state_path, log_path = os.environ["FAKE_STATE"], os.environ["FAKE_LOG"]
assert sys.argv[1:] == ["app-server"], sys.argv
for line in sys.stdin:
    msg = json.loads(line)
    method, mid = msg.get("method"), msg.get("id")
    with open(log_path, "a") as log:
        log.write(json.dumps(msg) + "\n")
    if mid is None:
        continue
    state = json.load(open(state_path))
    if method == "initialize":
        result = {"userAgent": "fake"}
    elif method == "hooks/list":
        hooks = [{"key": k, "sourcePath": v["source"], "trustStatus": v["status"], "currentHash": "sha256:" + k[-6:]}
                 for k, v in state.items()]
        result = {"data": [{"cwd": msg["params"]["cwds"][0], "hooks": hooks}]}
    elif method == "config/value/write":
        p = msg["params"]
        assert p["keyPath"] == "hooks.state" and p["mergeStrategy"] == "upsert", p
        for key, value in p["value"].items():
            assert value["trusted_hash"] == "sha256:" + key[-6:], value
            state[key]["status"] = "trusted"
        json.dump(state, open(state_path, "w"))
        result = {"status": "ok"}
    else:
        print(json.dumps({"id": mid, "error": {"message": "unknown " + method}}), flush=True)
        continue
    print(json.dumps({"id": mid, "result": result}), flush=True)
'''


def setup(tmp: str, statuses: dict) -> dict:
    os.makedirs(os.path.join(tmp, "bin"), exist_ok=True)
    os.makedirs(os.path.join(tmp, "codex-home"), exist_ok=True)
    fake = os.path.join(tmp, "bin", "codex")
    with open(fake, "w") as handle:
        handle.write(FAKE_CODEX)
    os.chmod(fake, 0o755)
    with open(os.path.join(tmp, "codex-home", "config.toml"), "w") as handle:
        handle.write("# fake config\n")
    state = {f"{OURS}:{event}:0:0": {"source": OURS, "status": status} for event, status in statuses.items()}
    state[f"{OTHER}:pre_tool_use:0:0"] = {"source": OTHER, "status": "untrusted"}
    with open(os.path.join(tmp, "state.json"), "w") as handle:
        json.dump(state, handle)
    open(os.path.join(tmp, "log.jsonl"), "w").close()
    return {"PATH": os.path.join(tmp, "bin") + os.pathsep + "/usr/bin:/bin", "HOME": tmp,
            "CODEX_HOME": os.path.join(tmp, "codex-home"), "FAKE_STATE": os.path.join(tmp, "state.json"),
            "FAKE_LOG": os.path.join(tmp, "log.jsonl")}


def run(env: dict, *args) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True, env=env, timeout=60)


def writes(tmp: str) -> list:
    with open(os.path.join(tmp, "log.jsonl")) as handle:
        return [json.loads(l)["params"] for l in handle if json.loads(l).get("method") == "config/value/write"]


def main() -> int:
    results = []

    def case(name, ok, detail=""):
        results.append(ok)
        print(f"| {name} | {'통과' if ok else '실패'} | {detail} |")

    print("| 경우 | 결과 | 확인 내용 |\n|---|---|---|")
    all_trusted = {"pre_tool_use": "trusted", "post_tool_use": "trusted", "user_prompt_submit": "trusted"}
    mixed = {"pre_tool_use": "modified", "post_tool_use": "untrusted", "user_prompt_submit": "trusted"}

    with tempfile.TemporaryDirectory() as tmp:
        env = setup(tmp, all_trusted)
        done = run(env)
        case("모두 trusted", done.returncode == 0 and "모두 신뢰" in done.stdout and OTHER not in done.stdout,
             f"exit {done.returncode}, 다른 레포 훅 안 나옴")

    with tempfile.TemporaryDirectory() as tmp:
        env = setup(tmp, mixed)
        done = run(env)
        case("modified·untrusted 있음", done.returncode == 1 and "/hooks" in done.stderr
             and "modified" in done.stdout and "untrusted" in done.stdout and not writes(tmp),
             f"exit {done.returncode}, /hooks 안내, 기록 없음")

    with tempfile.TemporaryDirectory() as tmp:
        env = setup(tmp, mixed)
        done = run(env, "--trust")
        sent = writes(tmp)
        keys = sorted(k for p in sent for k in p["value"])
        backups = glob.glob(os.path.join(tmp, "codex-home", "config.toml.bak-*"))
        expected = sorted([f"{OURS}:pre_tool_use:0:0", f"{OURS}:post_tool_use:0:0"])
        case("--trust", done.returncode == 0 and keys == expected and len(backups) == 1,
             f"exit {done.returncode}, 기록 {len(sent)}건(이 레포 훅 중 trusted 아닌 것만, 다른 레포 제외), 백업 {len(backups)}개")
        again = run(env, "--trust")
        case("--trust 다시 (할 일 없음)", again.returncode == 0 and len(writes(tmp)) == len(sent)
             and len(glob.glob(os.path.join(tmp, "codex-home", "config.toml.bak-*"))) == 1,
             "추가 기록·백업 없음")

    with tempfile.TemporaryDirectory() as tmp:
        env = setup(tmp, all_trusted)
        os.remove(os.path.join(tmp, "bin", "codex"))
        done = run(env)
        case("codex 없음", done.returncode == 0 and "건너뜁니다" in done.stdout, f"exit {done.returncode}")

    with tempfile.TemporaryDirectory() as tmp:
        env = setup(tmp, all_trusted)
        done = run(env, "--bogus")
        case("잘못된 옵션", done.returncode == 2, f"exit {done.returncode}")

    failed = results.count(False)
    print(f"\n실패: {failed}건")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
