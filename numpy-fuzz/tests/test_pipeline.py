import json
import os
from unittest.mock import patch
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from fz_common import lines, parse, read


class Pipeline(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.out = Path(temp.name)
        self.fake = HERE / "fake_engine.py"

    def invoke(self, command, *args, code=0):
        cmd = [sys.executable, ROOT / (command + ".py"), "--out", self.out,
               "--gen-module", HERE / "stub_gen.py"]
        if command != "triage":
            cmd += ["--numpy-python", sys.executable, "--observer", self.fake]
        p = subprocess.run(cmd + list(args), text=True, capture_output=True)
        self.assertEqual(p.returncode, code, p.stderr)
        return p

    def run_suite(self, count=5, mode="buggy", *extra):
        self.invoke("run", "--sagebrush", f"master={sys.executable} {self.fake} {mode}",
                    "--seed", "9", "--count", str(count), "--no-provenance-check", *extra)
        return list(lines(self.out / "results.jsonl"))

    def test_pipeline(self):
        records = self.run_suite(5, "buggy", "--sagebrush", f"head={sys.executable}",
                                 "--shuffle-frac", "1", "--sagebrush-commit", "master=abc")
        self.assertEqual([r["engines"]["master"]["class"] for r in records],
                         ["crash", "data loss", "silent wrong", "refusal", "crash"])
        self.assertIn("order", records[0]["engines"]["master"])
        self.assertEqual(records[1]["gate"]["fix"], ["final.a.bits[1]"])
        self.assertEqual(read(self.out / "provenance.json")["provenance"], "unchecked")
        stats = read(self.out / "run-stats.json")
        self.assertEqual(stats["shuffle_batches"], 1)
        self.assertGreaterEqual(stats["isolated_reruns"], 2)
        self.assertTrue(all(t > 0 for t in stats["per_engine_seconds"].values()))
        self.invoke("shrink", "--sagebrush", f"master={sys.executable} {self.fake} buggy",
                    "--max-cases", "3", "--budget", "6")
        shrunk = list(lines(self.out / "shrunk/index.jsonl"))
        self.assertEqual([s["id"] for s in shrunk], ["9-0", "9-4", "9-1"])
        self.assertTrue(all(s["oracle_runs"] <= 6 for s in shrunk))
        self.assertEqual(read(self.out / "shrunk/9-0.ast.json")["stmts"][0]["node"]["n"], 0)
        self.assertEqual(read(self.out / "shrunk/9-1.ast.json")["stmts"][0]["node"]["n"], 0)
        self.invoke("triage", "--cost", ".12")
        # 9-2 (silent wrong) was not shrunk (--max-cases 3): it waits, grouped, with no draft.
        self.assertEqual(len(read(self.out / "signatures.json")), 3)
        self.assertEqual(len(list((self.out / "issues").glob("*.md"))), 3)
        summary = (self.out / "summary.txt").read_text()
        self.assertEqual(len(summary.splitlines()), 1)
        for word in ("3 blockers", "unshrunk 1", "fmod/int64 1", "$0.1200", "crash 2"):
            self.assertIn(word, summary)
        self.assertIn("- silent wrong add 1", (self.out / "report.md").read_text())
        state = records[1]["engines"]["master"]
        draft = (self.out / "issues" / (state["signature"] + ".md")).read_text()
        for text in ["abc", "final.a.bits[1]", "NPFUZZ-OBS", "Provenance", "master", "numpy"]:
            self.assertIn(text, draft)
        entry = {"owner": "numeric", "backlog": "1", "reason": "fixture",
                 "observed": {"final.a.bits[1]": 3}}
        known = self.out / "known.json"
        known.write_text(json.dumps({state["signature"]: entry, "missing": entry}))
        self.invoke("triage", "--known", known)
        self.assertEqual(len(read(self.out / "signatures.json")), 2)
        self.assertIn("missing unseen", (self.out / "report.md").read_text())
        entry["observed"]["final.a.bits[1]"] = 5
        known.write_text(json.dumps({state["signature"]: entry}))
        self.invoke("triage", "--known", known)
        self.assertIn(state["signature"] + " changed", (self.out / "report.md").read_text())

    def test_confirmation(self):
        records = self.run_suite(2, "transient")
        self.assertEqual(records[1]["engines"]["master"]["class"], "match")
        self.assertEqual(read(self.out / "run-stats.json")["isolated_reruns"], 1)

    def test_canary_deadline(self):
        self.run_suite(2, "leak")
        stats = read(self.out / "run-stats.json")
        self.assertEqual(stats["canary_leaks"][0]["engines"], ["master"])
        self.assertEqual(stats["isolated_reruns"], 4)
        self.assertEqual(self.run_suite(2, "leak", "--deadline", "1"), [])
        self.assertTrue(read(self.out / "run-stats.json")["truncated"])

    def test_sandybridge_and_timeout(self):
        records = self.run_suite(9, "buggy", "--timeout", "0.6")
        state = records[6]["engines"]["master"]
        self.assertEqual(state["class"], "noise")
        self.assertEqual(state["noise"], {"blas-order": 1})
        self.assertEqual(records[7]["engines"]["master"]["class"], "crash")
        self.assertEqual(records[8]["engines"]["master"]["status"], "timeout")
        self.assertEqual(records[8]["engines"]["master"]["class"], "crash")

    def test_unstable_oracle(self):
        with patch.dict(os.environ, {"FUZZ_TEST_UNSTABLE": "1"}):
            records = self.run_suite(5, "faithful", "--shuffle-frac", "1")
        self.assertEqual(records[0]["engines"]["master"]["class"], "excluded")
        self.assertNotIn("gate", records[0])
        self.assertEqual(read(self.out / "run-stats.json")["generator_bugs"],
                         [{"id": "9-0", "reason": "NumPy order dependence"}])

    def test_invalid_oracle(self):
        result = self.invoke("run", "--sagebrush", "master=test", "--seed", "1", "--count", "1",
                             "--numpy-python", "no-such-oracle-interpreter", code=2)
        self.assertIn("provenance failure", result.stderr)
        self.assertFalse((self.out / "results.jsonl").exists())

    def test_protocol(self):
        path = [Path("a.py")]
        good = 'NPFUZZ-BEGIN a\nNPFUZZ-OBS a {"id":"a"}\nNPFUZZ-END a\n'
        for out, err, code in [(good, "RuntimeError: unreachable", 0),
                               (good, "TypeError: internal error", 0),
                               (good, "", 1), (good[:-14], "", 0)]:
            states, _ = parse(out, err, code, False, path)
            self.assertEqual(states["a"]["status"], "crash")


if __name__ == "__main__":
    unittest.main()
