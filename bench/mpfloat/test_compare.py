"""Tests of compare.py on the checked-in corpus runs and on runs cut from them:
a run counts only if it covers exactly corpus.py's cases (corpus.keys()), so
two runs cut short alike, each with a matching end line, are rejected (#6721).
Needs no field (neither Sagebrush's package nor Sage).

    python3 -I bench/mpfloat/test_compare.py
"""
import json, os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import corpus  # noqa: E402

COMPARE = os.path.join(HERE, "compare.py")
RESULTS = os.path.join(HERE, "results")
RUNS = [os.path.join(RESULTS, f) for f in sorted(os.listdir(RESULTS)) if f.endswith(".jsonl")]


def rows(path):
    with open(path) as f:
        return [json.loads(line) for line in f][:-1]


class Compare(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.full = rows(RUNS[0])

    def tearDown(self):
        self.dir.cleanup()

    def write(self, name, body, end=None):
        path = os.path.join(self.dir.name, name)
        with open(path, "w") as f:
            for r in body:
                f.write(json.dumps(r, sort_keys=True) + "\n")
            f.write(json.dumps({"end": len(body) if end is None else end}) + "\n")
        return path

    def compare(self, a, b):
        p = subprocess.run([sys.executable, "-I", COMPARE, a, b], capture_output=True, text=True)
        return p.returncode, p.stdout + p.stderr

    def test_keys_are_the_checked_in_runs(self):
        keys = corpus.keys()
        self.assertEqual(len(set(keys)), len(keys))
        for path in RUNS:
            self.assertEqual([(r["prec"], r["rnd"], r["case"], r["op"]) for r in rows(path)], keys, path)

    def test_full_run_with_itself(self):
        code, out = self.compare(RUNS[0], RUNS[0])
        self.assertEqual(code, 0, out)
        self.assertIn("%d results, 0 differ" % len(self.full), out)

    def test_full_runs_that_differ(self):
        a = self.write("a.jsonl", self.full)
        changed = [dict(r) for r in self.full]
        changed[7]["result"] = "nan" if changed[7]["result"] != "nan" else "+0"
        code, out = self.compare(a, self.write("b.jsonl", changed))
        self.assertEqual(code, 1, out)
        self.assertIn("%d results, 1 differ" % len(self.full), out)

    def test_cut_short_alike(self):
        # the issue's run: the first four results and a matching end line, against itself
        for n in (4, 340, len(self.full) - 340, len(self.full) - 1):
            p = self.write("p%d.jsonl" % n, self.full[:n])
            code, out = self.compare(p, p)
            self.assertEqual(code, 1, out)
            self.assertIn("not the whole corpus (%d results of %d" % (n, len(self.full)), out)

    def test_not_the_corpus(self):
        extra = dict(self.full[-1], case="extra")
        swapped = self.full[:]
        swapped[0], swapped[1] = swapped[1], swapped[0]
        dropped = self.full[:100] + self.full[101:] + [self.full[100]]
        renamed = [dict(r) for r in self.full]
        renamed[5000]["op"] = "tan"
        for name, body in [("extra", self.full + [extra]), ("swapped", swapped),
                           ("dropped", dropped), ("renamed", renamed)]:
            p = self.write(name + ".jsonl", body)
            code, out = self.compare(p, p)
            self.assertEqual(code, 1, name + ": " + out)
            self.assertIn("not the whole corpus", out, name)

    def test_end_line(self):
        for name, body, end in [("empty", [], 0), ("wrong-end", self.full, len(self.full) - 1)]:
            p = self.write(name + ".jsonl", body, end)
            code, out = self.compare(p, p)
            self.assertEqual(code, 1, name + ": " + out)
            self.assertIn("incomplete run", out, name)
        p = os.path.join(self.dir.name, "no-end.jsonl")
        with open(RUNS[0]) as f, open(p, "w") as g:
            g.writelines(f.readlines()[:-1])
        code, out = self.compare(p, p)
        self.assertEqual(code, 1, out)
        self.assertIn("incomplete run", out)

    def test_through_a_symlink(self):
        # compare.py finds corpus.py beside the file the link points to, not beside the link
        link = os.path.join(self.dir.name, "compare-link.py")
        os.symlink(COMPARE, link)
        p = subprocess.run([sys.executable, "-I", link, RUNS[0], RUNS[0]], capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertIn("%d results, 0 differ" % len(self.full), p.stdout)

    def test_one_side_cut_short(self):
        code, out = self.compare(RUNS[0], self.write("p.jsonl", self.full[:4]))
        self.assertEqual(code, 1, out)
        self.assertIn("not the whole corpus", out)


if __name__ == "__main__":
    unittest.main()
