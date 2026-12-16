#!/usr/bin/env python3
"""Codex 훅 신뢰가 지금 .codex/hooks.json 내용과 맞는지 확인한다 (--trust 면 신뢰를 기록한다).

사용법: python3 .codex/hooks/trust-check.py [--trust]
  (옵션 없음) 이 레포 .codex/hooks.json 에서 온 훅마다 신뢰 상태를 한 줄씩 낸다.
             trusted 가 아닌 훅이 있으면 exit 1 과 "Codex 에서 /hooks 로 다시 신뢰" 안내.
               untrusted = 신뢰 기록 없음, modified = 기록은 있지만 hooks.json 내용이 바뀜
  --trust    trusted 가 아닌 이 레포 훅에 Codex 가 계산한 현재 해시를 신뢰로 기록한다(/hooks 에서 신뢰하는 것과 같은 기록).
             쓰기 전에 Codex 설정 파일(<CODEX_HOME 또는 ~/.codex>/config.toml)을 config.toml.bak-<시각> 으로 백업한다.
             다른 레포·사용자 범위 훅은 건드리지 않는다.
해시는 직접 계산하지 않고 Codex 에 묻는다: `codex app-server`(stdin/stdout 줄 단위 JSON-RPC)에
initialize → initialized → hooks/list, 기록은 config/value/write(keyPath hooks.state, upsert).
codex 가 없으면 건너뛴다고 알리고 exit 0.
"""
import datetime
import json
import os
import select
import shutil
import subprocess
import sys

ROOT = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
HOOKS_JSON = os.path.join(ROOT, ".codex", "hooks.json")
TIMEOUT = 30


class AppServer:
    def __init__(self, codex: str):
        self.proc = subprocess.Popen([codex, "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.DEVNULL, text=True, bufsize=1)
        self.next_id = 0
        self.call("initialize", {"clientInfo": {"name": "joylangcenter", "version": "1"}})
        self.send({"method": "initialized"})

    def send(self, message: dict):
        self.proc.stdin.write(json.dumps(message, ensure_ascii=False) + "\n")
        self.proc.stdin.flush()

    def call(self, method: str, params: dict):
        self.next_id += 1
        self.send({"id": self.next_id, "method": method, "params": params})
        while True:
            ready, _, _ = select.select([self.proc.stdout], [], [], TIMEOUT)
            line = self.proc.stdout.readline() if ready else ""
            if not line:
                raise RuntimeError(f"codex app-server 가 응답하지 않습니다: {method}")
            try:
                message = json.loads(line)
            except ValueError:
                continue
            if message.get("id") == self.next_id:
                if "error" in message:
                    raise RuntimeError(f"{method}: {message['error']}")
                return message.get("result") or {}

    def close(self):
        try:
            self.proc.stdin.close()
        except OSError:
            pass
        self.proc.terminate()
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()


def our_hooks(server: AppServer) -> list:
    """hooks/list 결과 중 이 레포 .codex/hooks.json 에서 온 훅."""
    result = server.call("hooks/list", {"cwds": [ROOT]})
    hooks = []
    for entry in result.get("data") or []:
        for hook in entry.get("hooks") or []:
            source = hook.get("sourcePath") or ""
            if source and os.path.realpath(source) == HOOKS_JSON:
                hooks.append(hook)
    return hooks


def backup_config() -> str:
    home = os.environ.get("CODEX_HOME") or os.path.join(os.path.expanduser("~"), ".codex")
    config = os.path.join(home, "config.toml")
    if not os.path.exists(config):
        return ""
    target = f"{config}.bak-{datetime.datetime.now().strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(config, target)
    return target


def report(hooks: list) -> bool:
    for hook in hooks:
        print(f"{hook.get('trustStatus') or '?'}\t{hook.get('key') or '?'}")
    return bool(hooks) and all(hook.get("trustStatus") == "trusted" for hook in hooks)


def main() -> int:
    args = sys.argv[1:]
    if args not in ([], ["--trust"]):
        print("사용법: python3 .codex/hooks/trust-check.py [--trust]", file=sys.stderr)
        return 2
    trust = args == ["--trust"]
    codex = shutil.which("codex") or next((p for p in [os.path.expanduser("~/.local/bin/codex")] if os.access(p, os.X_OK)), "")
    if not codex:
        print("[trust-check] codex 가 없어 Codex 훅 신뢰 확인을 건너뜁니다")
        return 0

    server = AppServer(codex)
    try:
        hooks = our_hooks(server)
        if not hooks:
            print(f"[trust-check] Codex 가 {HOOKS_JSON} 의 훅을 찾지 못했습니다 (프로젝트 신뢰·hooks.json 확인)", file=sys.stderr)
            return 1
        if trust:
            pending = [hook for hook in hooks if hook.get("trustStatus") != "trusted"]
            if pending:
                saved = backup_config()
                if saved:
                    print(f"[trust-check] Codex 설정 백업: {saved}")
                for hook in pending:
                    server.call("config/value/write", {"keyPath": "hooks.state", "mergeStrategy": "upsert",
                                                       "value": {hook["key"]: {"trusted_hash": hook["currentHash"]}}})
                print(f"[trust-check] {len(pending)}개 훅의 현재 해시를 신뢰로 기록했습니다")
            hooks = our_hooks(server)
    except (RuntimeError, OSError, KeyError) as error:
        print(f"[trust-check] {error}", file=sys.stderr)
        return 1
    finally:
        server.close()

    if report(hooks):
        print("[trust-check] 이 레포 Codex 훅이 모두 신뢰된 상태입니다")
        return 0
    print("[trust-check] 신뢰되지 않은 훅이 있습니다 (untrusted = 기록 없음, modified = hooks.json 이 바뀜). "
          "Codex 에서 /hooks 로 다시 신뢰하세요 (또는 python3 .codex/hooks/trust-check.py --trust)", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
