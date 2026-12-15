"""Exercise the driver and its remote shell without a VM or oracle."""
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import time
import unittest

STUBS = Path(__file__).resolve().parent
FUZZ = STUBS.parents[1]


class Driver(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = self.root = Path(tmp.name)
        self.env = dict(os.environ, FIXTURE=str(root), PATH=f"{root}:{os.environ['PATH']}",
                        NPFUZZ_OUT=str(root / "copy"), NPFUZZ_BIN_DIR=str(root))
        for key in ("NPFUZZ_VM_START", "NPFUZZ_NUMPY_PYTHON", "RUN_STATUS"):
            self.env.pop(key, None)
        for name in ("run.py", "shrink.py", "triage.py"):
            (root / name).symlink_to(STUBS / "phase.py")
        for name in ("cheapest.py", "sbvm.py", "ssh", "scp", "pnpm", "node"):
            (root / name).symlink_to(STUBS / "tool.py")
        self.out = root / "local out"
        self.args = ["--out", str(self.out), "--seed", "1", "--count", "1",
                     "--numpy-python", "oracle python", "--sagebrush", "master=node a b",
                     "--sagebrush", "head=node c", "--sagebrush-commit", "master=abc",
                     "--sagebrush-commit", "head=def", "-j", "2", "--minutes", "10",
                     "--dollars-per-hour", "360"]

    def command(self, *args, status=0):
        result = subprocess.run(args, cwd=self.root, env=self.env, text=True,
                                capture_output=True, timeout=15)
        self.assertEqual(result.returncode, status, result.stderr + result.stdout)
        return result.stdout.strip()

    def read(self, name):
        return json.loads((self.out / (name + ".json")).read_text())

    def test_run(self):
        lines = self.command(FUZZ / "nightly.sh", "run", *self.args).splitlines()
        record = self.read("nightly")
        self.assertEqual(record["args"], self.args)
        seconds = record["seconds"]
        self.assertEqual(set(seconds), {"run", "shrink", "triage"})
        self.assertAlmostEqual(sum(seconds.values()), record["end"] - record["start"])
        cost = f"{(seconds['run'] + seconds['shrink']) / 10:.2f}"
        self.assertGreater(float(cost), 0)
        self.assertEqual(self.read("triage")["cost"], cost)
        self.assertEqual(record["cost"], float(cost))
        self.assertEqual(lines, ["stub run", "stub shrink", "stub triage", f"stub summary ${cost}"])
        for phase, delta in (("run", 420), ("shrink", 570)):
            call = self.read(phase)
            self.assertEqual(call["deadline"], int(record["start"] + delta))
            self.assertEqual(call["env"], ["X86_V4 AVX512_ICL AVX512_SPR", "Haswell",
                                           "1", "1", "C.UTF-8", "UTC", "0"])
            self.assertEqual(call["sagebrush"], ["master=node a b", "head=node c"])
            self.assertEqual(call["numpy_python"], "oracle python")
            self.assertEqual(call["j"], 2)
        self.assertEqual(self.read("run")["sagebrush_commit"], ["master=abc", "head=def"])

    def test_abort(self):
        self.env["RUN_STATUS"] = "2"
        output = self.command(FUZZ / "nightly.sh", "run", *self.args, status=2)
        self.assertEqual(output.splitlines(), ["stub run", "ABORT provenance"])
        self.assertEqual(list(self.out.iterdir()), [self.out / "run.json"])

    def test_other_failure(self):
        self.env["RUN_STATUS"] = "9"
        output = self.command(FUZZ / "nightly.sh", "run", *self.args, status=9)
        self.assertEqual(output, "stub run")
        self.assertFalse((self.out / "report.md").exists())

    def vm(self, *args):
        # Two tiny commits with distinct contents. No dependency on a live remote.
        def git(*cmd):
            return self.command("git", *cmd)

        self.out = self.root / "copy"
        (self.root / "remote").mkdir()
        scripts = self.root / "numpy-fuzz"
        scripts.mkdir()
        for script in ("nightly.sh", "teardown-watch.sh"):
            shutil.copy(FUZZ / script, scripts)
        git("init", "-q")
        git("config", "user.name", "Fixture")
        git("config", "user.email", "fixture")
        self.commits = []
        for rev in ("master", "head"):
            (scripts / "revision").write_text(rev)
            git("add", "numpy-fuzz")
            git("commit", "-qm", rev)
            self.commits.append(f"{rev}={git('rev-parse', 'HEAD')}")
            git("update-ref", f"refs/remotes/origin/{rev}", "HEAD")
        return [scripts / "nightly.sh", "vm", "--gcp-dir", self.root,
                "--name", "fixture", *args]

    def events(self):
        return [json.loads(line) for line in (self.root / "events").read_text().splitlines()]

    def test_vm(self):
        self.command(*self.vm("--track", "origin/head", "--image", "test-image",
                              "--seed", "42", "--count", "7"))
        events = self.events()
        self.assertEqual(events[0][:2], ["cheapest.py", ["fixture", "--image", "test-image",
                         "--hours", "1", "--max", "0.20", "--purpose", "numpy-fuzz-nightly"]])
        self.assertEqual([e[0] for e in events[-2:]], ["scp", "sbvm.py"])
        self.assertTrue((self.root / "deleted").exists())
        for tree in ("master", "head"):
            checkout = self.root / "remote" / tree
            self.assertEqual((checkout / "numpy-fuzz/revision").read_text(), tree)
            self.assertEqual((checkout / "build.log").read_text().splitlines(), [
                "pnpm install --frozen-lockfile --ignore-scripts",
                "node scripts/wasm-fetch.mjs", "pnpm run build:cli"])
        run = self.read("run")
        self.assertEqual(run["sagebrush_commit"], self.commits)
        self.assertEqual(run["sagebrush"], ["master=node dist/src/cli.js", "head=node ../head/dist/src/cli.js"])
        self.assertEqual((run["seed"], run["count"], run["j"]), (42, 7, 14))
        self.assertEqual(run["numpy_python"], str(self.root / "remote/venv-ci/bin/python"))
        self.assertIn("0.137", self.read("nightly")["args"])
        self.assertTrue((self.out / "summary.txt").exists())

    def test_master_only_and_cancel(self):
        self.command(*self.vm("--minutes", "0.06", "--max", "0.18"))
        self.assertEqual(self.read("run")["sagebrush_commit"], self.commits[:1])
        self.assertEqual(self.read("run")["count"], 20000)
        self.assertFalse((self.root / "remote/head").exists())
        self.assertTrue((self.root / "deleted").exists())
        watcher = int((self.out / "teardown.log").read_text().split()[1])
        with self.assertRaises(ProcessLookupError):
            os.kill(watcher, 0)

    def test_build_failure(self):
        (self.root / "fail-build").touch()
        self.command(*self.vm(), status=17)
        self.assertTrue((self.root / "deleted").exists())
        self.assertNotIn("scp", [e[0] for e in self.events()])

    def wait_for(self, condition, seconds):
        end = time.monotonic() + seconds
        while not condition():
            self.assertLess(time.monotonic(), end)
            time.sleep(0.02)

    def test_failed_delete_leaves_watcher(self):
        (self.root / "fail-once").touch()
        self.env["RUN_STATUS"] = "2"
        output = self.command(*self.vm("--minutes", "0.05"), status=2)
        self.assertTrue(output.endswith("ABORT provenance"))
        self.assertNotIn("scp", [e[0] for e in self.events()])
        self.wait_for((self.root / "deleted").exists, 5)
        self.assertEqual([e[0] for e in self.events()].count("sbvm.py"), 2)

    def test_detached_deadline_and_retry(self):
        (self.root / "booting").touch()
        (self.root / "fail-once").touch()
        with subprocess.Popen(self.vm("--minutes", "0.02"), cwd=self.root, env=self.env,
                              start_new_session=True) as driver:
            try:
                self.wait_for(lambda: (self.root / "events").exists() and
                              "ssh" in [e[0] for e in self.events()], 3)
            finally:
                os.killpg(driver.pid, signal.SIGKILL)
        self.wait_for((self.root / "deleted").exists, 5)
        events = self.events()
        deletes = [e[2] for e in events if e[0] == "sbvm.py"]
        self.assertEqual(len(deletes), 2)
        self.assertAlmostEqual(deletes[0] - events[0][2], 1.2, delta=0.5)
        self.assertGreaterEqual(deletes[1] - deletes[0], 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
