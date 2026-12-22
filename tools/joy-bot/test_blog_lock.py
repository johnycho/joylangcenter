"""임시 HOME과 합성 프로세스 목록·RSS로 실제 링크 진입점을 검사한다."""
import json
import os
import subprocess
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


class BlogLockTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        self.state = home / ".orca/bots/joy-bot/state"
        self.state.mkdir(parents=True)
        self.script = self.state.parent / "precheck.sh"
        self.script.symlink_to(Path(__file__).resolve().with_name("precheck.sh"))
        self.lock = self.state / "running.lock"
        self.marker = self.state / "last-handled"
        self.env = dict(HOME=str(home), PATH=f"{home}:/usr/bin:/bin")
        curl = home / "curl"
        curl.write_text("""#!/bin/sh
echo '<item><pubDate>Thu, 01 Jan 1970 00:01:40 +0000</pubDate></item>'
""")
        ps = home / "ps"
        ps.write_text("""#!/bin/sh
[ "$MODE" != error ] || exit 1
echo "$PPID 900 S Mon Feb  1 12:00:00 2021 python3"
echo "900 999999 S Mon Feb  1 12:00:00 2021 /bin/zsh"
[ "$MODE" = dead ] || echo "999999 1 S Mon Feb  1 12:00:00 ${YEAR:-2021} /bin/codex"
""")
        for exe in (curl, ps):
            exe.chmod(0o700)

    def call(self, *args, **env):
        result = subprocess.run([str(self.script), *args], env={**self.env, **env},
                                text=True, capture_output=True, timeout=10)
        return result.returncode, result.stdout.strip()

    def expect(self, code, *args, **env):
        actual, output = self.call(*args, **env)
        self.assertEqual(actual, code, (args, output))
        return output

    def age(self):
        data = json.loads(self.lock.read_text())
        data["created"] -= 14400
        self.lock.write_text(json.dumps(data))

    def test_contention_and_finish(self):
        with ThreadPoolExecutor(4) as pool:
            for args in [(), ("claim",)]:
                results = list(pool.map(lambda _: self.call(*args), range(4)))
                self.assertEqual(sorted(code for code, _ in results), [0, 4, 4, 4])
        key, = [out for code, out in results if code == 0]
        self.age()
        self.expect(4)
        self.expect(4, MODE="error")
        self.expect(4, "record", key, "100", YEAR="2022")
        self.assertFalse(self.marker.exists())
        self.expect(0, "record", key, "100")
        self.expect(4, "record", key, "100")
        self.expect(4)
        self.expect(0, "finish", key)
        self.assertFalse(self.lock.exists())
        self.expect(1)

    def test_crash_and_reuse(self):
        self.expect(0)
        self.expect(4)
        self.age()
        self.expect(0)
        for env in (dict(MODE="dead"), dict(YEAR="2022")):
            old = self.expect(0, "claim")
            self.expect(0, **env)
            new = self.expect(0, "claim")
            self.assertNotEqual(old, new)
            self.expect(4, "fail", old, "늦은 실패")
            self.expect(4, "finish", old)
            self.expect(4, "record", old, "100")
            self.assertEqual(json.loads(self.lock.read_text())["generation"], new)
            self.expect(0, MODE="dead")

    def test_crash_after_record(self):
        self.expect(0)
        key = self.expect(0, "claim")
        self.expect(0, "record", key, "100")
        self.expect(1, MODE="dead")
        self.assertFalse(self.lock.exists())
        self.assertEqual(self.marker.read_text().strip(), "100")
        self.expect(4, "fail", key, "늦은 실패")
        self.assertFalse((self.state / "failed").exists())

    def test_incomplete_lock(self):
        for raw in ("{", '{"owner":{"pid":999999}}'):
            self.lock.write_text(raw)
            self.expect(4, MODE="dead")
            self.assertEqual(self.lock.read_text(), raw)

    def test_failure(self):
        self.expect(0)
        key = self.expect(0, "claim")
        self.expect(0, "fail", key, "빌드 실패")
        self.assertFalse(self.lock.exists())
        self.expect(3)
        self.assertEqual((self.state / "failed").read_text().strip(), "빌드 실패")

    def test_legacy(self):
        now = int(time.time())
        self.lock.write_text(str(now - 15000))
        self.marker.write_text("100")
        self.expect(4)
        before = dict(started=(now - 40) * 1000, handled=90, head="a"*40)
        (self.state / "blog-before.json").write_text(json.dumps(before))
        os.utime(self.marker, (now - 20, now - 20))
        receipt = self.state / "receipts/blog-100.json"
        receipt.parent.mkdir()
        row = dict(task="blog", started=(now - 10)*1000)
        receipt.write_text(json.dumps(row))
        self.expect(4)
        row.update(ok=True, channel="C0BAN5MU2R5", ts=f"{now}.000000", head="b"*40)
        receipt.write_text(json.dumps(row))
        self.expect(1)
        self.assertFalse(self.lock.exists())
        self.assertEqual(json.loads(receipt.read_text()), row)


if __name__ == "__main__":
    unittest.main()
