"""네이버 블로그 예약 진입과 워커의 상태 변경을 한 곳에서 직렬화한다."""
import fcntl
import json
import os
import re
import secrets
import select
import subprocess
import sys
import time
from contextlib import closing, contextmanager
from email.utils import parsedate_to_datetime
from pathlib import Path

STATE = Path.home() / ".orca/bots/joy-bot/state"
LOCK = STATE / "running.lock"
MARKER = STATE / "last-handled"
FAILED = STATE / "failed"
# 10분 주기에서 RSS 조회와 스케줄 지연을 감안한다.
CLAIM_TIMEOUT = 9 * 60


def write(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(str(value) + "\n")
    tmp.replace(path)


def processes():
    # 짧게 실행되는 셸과 precheck 자체는 소유자가 될 수 없다.
    output = subprocess.check_output(
        ["ps", "-axwwo", "pid=,ppid=,stat=,lstart=,comm="],
        env=dict(os.environ, LC_ALL="C", TZ="UTC"), text=True, errors="replace", timeout=5)
    rows = {}
    for line in output.splitlines():
        fields = line.split(None, 8)
        if len(fields) >= 8 and "Z" not in fields[2]:
            rows[int(fields[0])] = (int(fields[1]), " ".join(fields[3:8]),
                                    Path(fields[8]).name if len(fields) == 9 else "")
    if os.getpid() not in rows:
        raise ValueError("프로세스 조회 불가")
    return rows


def agent():
    rows = processes()
    pid = rows[os.getpid()][0]
    while pid in rows:
        parent, started, name = rows[pid]
        if name.lower() in ("claude", "codex"):
            return {"pid": pid, "started": started}
        pid = parent
    raise ValueError("부모 Claude/Codex 프로세스 확인 불가")


def alive(owner):
    pid = owner["pid"]
    if type(pid) is not int or pid <= 1 or not isinstance(owner["started"], str) or not owner["started"]:
        raise ValueError("소유자 기록 오류")
    row = processes().get(pid)
    if row:
        return row[1] == owner["started"]
    # 목록이 불완전하면 사망으로 단정하지 않는다.
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def legacy_done(epoch, handled):
    if not 0 < epoch <= MARKER.stat().st_mtime or handled > time.time():
        return False
    before = json.loads((STATE / "blog-before.json").read_text())
    receipt = json.loads((STATE / "receipts" / f"blog-{handled}.json").read_text())
    return (before["handled"] < handled
            and epoch * 1000 <= before["started"] <= MARKER.stat().st_mtime_ns // 1000000
            <= receipt["started"] <= float(receipt["ts"]) * 1000 <= (time.time() + 60) * 1000
            and receipt["task"] == "blog" and receipt["ok"] is True
            and receipt["channel"] == "C0BAN5MU2R5"
            and re.fullmatch(r"\d{10}\.\d{6}", receipt["ts"])
            and re.fullmatch(r"[0-9a-f]{40}", receipt["head"])
            and receipt["head"] != before["head"])


def close():
    LOCK.replace(STATE / "blog-last.lock")


def check():
    if FAILED.exists():
        print("last run failed:", FAILED.read_text()[:300])
        return 3
    handled = int(MARKER.read_text()) if MARKER.exists() else 0
    if LOCK.exists():
        lock = json.loads(LOCK.read_text())
        if type(lock) is int:
            busy = not legacy_done(lock, handled)
        elif lock["owner"] is None:
            busy = time.time() - lock["created"] < CLAIM_TIMEOUT
        else:
            busy = alive(lock["owner"])
        if busy:
            print("a run is in progress or unverified")
            return 4
        close()

    try:
        rss = subprocess.check_output(
            ["curl", "-fsS", "--max-time", "20", "https://rss.blog.naver.com/joylangcenter.xml"],
            text=True)
        items = re.findall(r"<item>.*?</item>", rss, re.S)
        latest = max(int(parsedate_to_datetime(d).timestamp()) for item in items
                     for d in re.findall(r"<pubDate>([^<]+)</pubDate>", item))
    except (OSError, ValueError, subprocess.SubprocessError):
        print("rss read failed")
        return 5
    if latest <= handled:
        print(f"no new post (latest {latest}, handled {handled})")
        return 1
    write(LOCK, json.dumps(dict(created=time.time(), generation=secrets.token_hex(16), owner=None)))
    print(f"new post: {latest} > {handled}")
    return 0


@contextmanager
def guarded():
    # 교체되는 running.lock과 별개로 같은 inode에서만 경합한다.
    with (STATE / "blog.guard").open("a") as guard:
        fcntl.flock(guard, fcntl.LOCK_EX)
        yield


def start_watcher(generation):
    if not hasattr(select, "kqueue"):
        return
    try:
        subprocess.Popen(
            [sys.executable, __file__, "--watch", generation],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            close_fds=True, start_new_session=True)
    except OSError:
        # 감시자를 실행하지 못해도 다음 예약 검사가 회수한다.
        pass


def watch(generation):
    # record도 파일을 교체하므로 디렉터리 변경 때마다 현재 세대를 확인한다.
    directory = os.open(STATE, os.O_RDONLY)
    try:
        with closing(select.kqueue()) as queue:
            queue.control([select.kevent(
                directory, filter=select.KQ_FILTER_VNODE,
                flags=select.KQ_EV_ADD | select.KQ_EV_CLEAR,
                fflags=select.KQ_NOTE_WRITE)], 0, 0)
            wait_for_exit(queue, generation)
    finally:
        os.close(directory)


def register_owner(queue, owner):
    try:
        queue.control([select.kevent(
            owner["pid"], filter=select.KQ_FILTER_PROC,
            flags=select.KQ_EV_ADD | select.KQ_EV_ONESHOT,
            fflags=select.KQ_NOTE_EXIT)], 0, 0)
        registered = True
    except ProcessLookupError:
        registered = False
    # 등록 직전 종료와 PID 재사용을 확인한다. 조회 실패 시 예약 검사에 맡긴다.
    if not alive(owner):
        close()
        return False
    return registered


def wait_for_exit(queue, generation):
    owner = None
    exited = False
    while True:
        with guarded():
            if not LOCK.exists():
                return
            current = json.loads(LOCK.read_text())
            if not isinstance(current, dict) or current.get("generation") != generation:
                return
            if owner is None:
                owner = current["owner"]
                if not owner or not register_owner(queue, owner):
                    return
            elif current.get("owner") != owner:
                return
            elif exited:
                close()
                return

        # 대기 중에는 guard를 점유하지 않는다.
        event, = queue.control(None, 1)
        if event.flags & select.KQ_EV_ERROR:
            return
        exited = event.filter == select.KQ_FILTER_PROC and bool(event.fflags & select.KQ_NOTE_EXIT)


def worker(args):
    lock = json.loads(LOCK.read_text())
    if args == ["claim"] and lock["owner"] is None and not FAILED.exists():
        lock["owner"] = agent()
        write(LOCK, json.dumps(lock))
        start_watcher(lock["generation"])
        print(lock["generation"])
        return 0
    if len(args) < 2 or args[1] != lock["generation"] or lock["owner"] != agent():
        raise ValueError("잠금 소유권 불일치")
    if args[0] == "record" and len(args) == 3 and not FAILED.exists():
        value = int(args[2])
        if "handled" in lock or value <= (int(MARKER.read_text()) if MARKER.exists() else 0):
            raise ValueError("이미 처리한 게시글")
        write(MARKER, value)
        write(LOCK, json.dumps(dict(lock, handled=value)))
    elif args[0] == "finish" and len(args) == 2 and "handled" in lock:
        close()
    elif args[0] == "fail" and len(args) == 3 and args[2].strip() and "handled" not in lock:
        if not FAILED.exists():
            write(FAILED, args[2])
        close()
    else:
        raise ValueError("잘못된 잠금 전환")
    return 0


def main():
    STATE.mkdir(parents=True, exist_ok=True)
    if len(sys.argv) == 3 and sys.argv[1] == "--watch":
        watch(sys.argv[2])
        return 0
    with guarded():
        return worker(sys.argv[1:]) if sys.argv[1:] else check()


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, TypeError, KeyError, OverflowError, subprocess.SubprocessError) as exc:
        print(f"잠금 확인 중단: {exc}", file=sys.stderr)
        sys.exit(4)
