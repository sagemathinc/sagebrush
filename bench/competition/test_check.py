#!/usr/bin/env python3
"""Tests of check.py --merge: joining parts/SYSTEM/* into SYSTEM.json.

  python3 bench/competition/test_check.py
"""

import json
import os
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check  # noqa: E402


class Merge(unittest.TestCase):
    def setUp(self):
        self.res = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.res)
        self.pdir = os.path.join(self.res, "parts", "flatter")
        os.makedirs(self.pdir)

    def part(self, pid, code=None, answer=None, raw=None):
        if code is not None:
            with open(os.path.join(self.pdir, pid + ".exit"), "w") as fh:
                fh.write("%s\n" % code)
        open(os.path.join(self.pdir, pid + ".log"), "w").close()
        if answer is not None:
            raw = json.dumps({"system": "flatter", "version": "1", "results": {pid: answer}})
        if raw is not None:
            with open(os.path.join(self.pdir, pid + ".json"), "w") as fh:
                fh.write(raw)

    def merged(self):
        with redirect_stdout(StringIO()):
            check.merge(self.res, "flatter")
        with open(os.path.join(self.res, "flatter.json")) as fh:
            return json.load(fh)["results"]

    def test_timeout_kill_without_answer_is_timeout(self):
        # timeout -k's KILL (exit 137) before the driver wrote its JSON (#4651)
        self.part("N1", 137)
        self.assertEqual(self.merged()["N1"]["status"], "timeout")

    def test_timeout_term_without_answer_is_timeout(self):
        self.part("N1", 124)
        self.assertEqual(self.merged()["N1"]["status"], "timeout")

    def test_kill_with_truncated_answer_is_timeout(self):
        self.part("N1", 137, raw='{"system": "flatter", "res')
        self.assertEqual(self.merged()["N1"]["status"], "timeout")

    def test_other_failures_are_errors(self):
        self.part("N1", 1)
        self.part("N2", 139)
        self.part("N3")
        r = self.merged()
        for pid, code in (("N1", "1"), ("N2", "139"), ("N3", "None")):
            self.assertEqual(r[pid]["status"], "error", pid)
            self.assertIn("status %s " % code, r[pid]["error"])

    def test_answer_wins_over_exit_status(self):
        self.part("N1", 0, {"status": "ok", "answer": [1, -2]})
        self.assertEqual(self.merged()["N1"], {"status": "ok", "answer": [1, -2]})


if __name__ == "__main__":
    unittest.main()
