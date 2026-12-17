"""Tests of score.py on notebooks made here: the census, the classes, the
output comparison, and (when nbclient and the bundled CLI are there) a run
through Sagebrush's kernel.

    python3 bench/notebooks/test_score.py
"""
import json, os, re, shutil, subprocess, sys, tempfile, unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import score  # noqa: E402


def cell(src, outputs=()):
    return {"cell_type": "code", "metadata": {}, "execution_count": None, "source": src, "outputs": list(outputs)}


def stdout(text):
    return {"output_type": "stream", "name": "stdout", "text": text}


def notebook(cells, kernel="python3", language="python"):
    for i, c in enumerate(cells):
        c["id"] = "c%d" % i
    return {"nbformat": 4, "nbformat_minor": 5, "cells": cells,
            "metadata": {"kernelspec": {"name": kernel, "language": language, "display_name": kernel},
                         "language_info": {"name": language}}}


def write(d, name, nb):
    p = os.path.join(d, name)
    with open(p, "w") as f:
        json.dump(nb, f)
    return p


class Census(unittest.TestCase):
    def test_modes(self):
        for k, lang, mode in [("python3", "python", "python"), ("sagemath-10.4", "sage", "sage"),
                              ("sagebrush", "sage", "sage"), ("octave", "octave", "matlab"),
                              ("imatlab", "matlab", "matlab"), ("magma", "magma", "magma"),
                              ("ir", "R", None), ("k", "sage", "sage"), ("k", "octave", "matlab"),
                              ("k", "matlab", "matlab"), ("k", "magma", "magma"), ("sagebrush-python", "python", "python"),
                              ("sagebrush-matlab", "matlab", "matlab"), ("sagebrush-rill", "r", None), ("julia-1.10", "julia", None), ("", "", "python")]:
            self.assertEqual(score.mode_of(k, lang), mode, (k, lang))

    def test_census(self):
        d = tempfile.mkdtemp()
        try:
            open(os.path.join(d, "a.csv"), "w").close()
            p = write(d, "n.ipynb", notebook([
                cell("import numpy as np, scipy.io\nfrom matplotlib import pyplot as plt\nimport ipywidgets\n"),
                cell("x = np.loadtxt('a.csv')\ny = np.load(\"data/b.npy\")\nu = 'https://example.org/z.csv'\n",
                     [{"output_type": "display_data", "data": {"image/png": "", "text/plain": "<Figure>"}, "metadata": {}}]),
                cell("%matplotlib inline\n!ls\nfiles = !ls\n%%time\n", [stdout("hi\n")]),
                {"cell_type": "markdown", "metadata": {}, "source": "import os"},
            ]))
            c = score.census(p)
            self.assertEqual(c["code_cells"], 3)
            self.assertEqual(c["imports"], ["ipywidgets", "matplotlib", "numpy", "scipy"])
            self.assertEqual(c["widgets"], ["ipywidgets"])
            self.assertEqual(c["data_present"], ["a.csv"])
            self.assertEqual(c["data_missing"], ["data/b.npy"])
            self.assertEqual(c["urls"], {"example.org": 1})
            self.assertEqual(c["shell_lines"], 2)
            self.assertEqual(c["magics"], {"matplotlib": 1, "time": 1})
            self.assertEqual(c["outputs"], {"image/png": 1, "text/plain": 1, "stream": 1})
            self.assertEqual(c["mode"], "python")
        finally:
            shutil.rmtree(d)


class Classify(unittest.TestCase):
    def test_classes(self):
        cases = [
            ("ModuleNotFoundError", "No module named 'nosuch'", "missing-package", "nosuch"),
            ("ModuleNotFoundError", "No module named 'scipy.nosuch'", "missing-package", "scipy.nosuch"),
            ("ModuleNotFoundError", "No module named 'plotly.express'", "display", "plotly"),
            ("ImportError", "cannot import name 'thing' from 'scipy.special' (x)", "unsupported-feature", "scipy.special.thing"),
            ("NotImplementedError", "not in Sagebrush yet", "unsupported-feature", "not in Sagebrush yet"),
            ("AttributeError", "module 'numpy' has no attribute 'thing'", "unsupported-feature", "numpy.thing"),
            ("AttributeError", "'Axes' object has no attribute 'twinx'", "unsupported-feature", "Axes.twinx"),
            ("TypeError", "plot() got an unexpected keyword argument 'zorder'", "unsupported-feature", "plot('zorder')"),
            ("UsageError", "shell commands are not available in Sagebrush: no shell", "kernel", "shell line"),
            ("UsageError", "Line magic function `%load` not found (Sagebrush has %time).", "kernel", "%load"),
            ("FileNotFoundError", "[Errno 2] No such file or directory: 'data/b.npy'", "data-file", "b.npy"),
            ("URLError", "<urlopen error no-snapshot: no snapshot in this folder>", "data-file", "network"),
            ("EOFError", "EOF when reading a line", "kernel", "input()"),
            ("KeyboardInterrupt", "", "timeout", ""),
            ("RecursionError", "maximum recursion depth exceeded", "crash", "RecursionError"),
            ("ValueError", "bad value\nmore", "error", "ValueError: bad value"),
            ("PermissionError", "[Errno 13] this notebook isn't allowed to change this", "permission", "writes a file"),
            ("SyntaxError", "(unicode error) 'unicodeescape' codec can't decode bytes: unknown Unicode character name",
             "unsupported-feature", "\\N{name} string escapes"),
            ("RuntimeError", "FRED live data needs the Sagebrush web app (with your own key)", "data-file", "live data (the web app only)"),
            ("NotImplementedError", "read_csv from a URL isn't supported; download the file first", "data-file", "network"),
            ("MemoryError", "prime_range over [2, 10^11) is not supported in Sagebrush: past its heap", "unsupported-feature",
             "prime_range over [2, 10^11) is not supported in Sagebrush: past its heap"),
        ]
        for ename, evalue, cls, detail in cases:
            self.assertEqual(score.classify(ename, evalue), (cls, detail), ename + ": " + evalue)

    def test_python2(self):
        self.assertEqual(score.classify("SyntaxError", "invalid syntax", "python2"), ("kernel", "Python 2"))
        self.assertEqual(score.classify("SyntaxError", "invalid syntax", "python3")[0], "error")

    def test_optional_package(self):
        if not score.OPTIONAL:
            self.skipTest("no optional packages in this checkout")
        mod = sorted(score.OPTIONAL)[0]
        self.assertEqual(score.classify("ModuleNotFoundError", "No module named '%s'" % mod),
                         ("missing-package", mod + " (optional)"))


class Page(unittest.TestCase):
    """What the notebook page wrote, read back: its error, and its saved controls."""

    def test_page_error(self):
        err = lambda t: score.page_error([{"output_type": "stream", "name": "stderr", "text": t}])
        self.assertEqual(err("Traceback (most recent call last):\n  File \"<cell>\", line 1, in <module>\n    import x\n"
                             "ModuleNotFoundError: No module named 'x'\nSagebrush runs Python in this page: it has a, b.\n"),
                         ("ModuleNotFoundError", "No module named 'x'"))
        self.assertEqual(err("  File \"<cell>\", line 1\n    print(1\n         ^\nSyntaxError: '(' was never closed\n"),
                         ("SyntaxError", "'(' was never closed"))
        self.assertEqual(err("Traceback (most recent call last):\n  File \"<cell>\", line 1, in <module>\n"
                             "numpy.linalg.LinAlgError: Singular matrix\n"), ("LinAlgError", "Singular matrix"))
        self.assertEqual(err("Not run: cell 3, which this cell depends on, raised an error.\n")[0], "NotRun")
        self.assertIsNone(err("a warning: about something\n"))
        self.assertIsNone(score.page_error([{"output_type": "stream", "name": "stdout",
                                             "text": "Traceback (most recent call last):\nValueError: printed\n"}]))

    def test_sidecar_files(self):
        # (node only: neither web/dist nor Chromium) the files beside a notebook that the browser level serves: regular files only, no symlink followed
        p = subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "test-sidecar.mjs")], capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)

    def test_judge(self):
        row = {}
        score.judge(row, ("NotRun", "Not run: cell 3, which this cell depends on"), [], [], "", "python3", False)
        self.assertEqual(row["status"], "after-failure")
        row = {}
        score.judge(row, ("ModuleNotFoundError", "No module named 'helpers'"), [], [], "", "python3", False, ["helpers"])
        self.assertEqual((row["status"], row["detail"]), ("missing-package", "helpers (a module beside the notebook)"))
        row = {}
        page = [stdout("[interactive controls: run the cell to use them]\nsum: 2.5\n")]
        score.judge(row, None, page, [stdout("sum: 2.5\n")], "", "python3", False)
        self.assertEqual(row["status"], "ok")

    def test_defines(self):
        code = "x = 1\nf(T) = T^2\ndef g(): pass\nimport numpy as np\nfor i, j in z: pass\na, b = 1, 2\nif y == 3: pass\nwith open(p) as fh: pass"
        code += "\n%time t = prime_g(10^7); t"
        for name in ("x", "f", "g", "np", "i", "j", "a", "b", "fh", "t"):
            self.assertTrue(score.defines(code, name), name)
        code += "\nplot(lambda x: prime_pi(x) - Li(x), (2, 100), plot_points=1000)"
        for name in ("y", "T", "stats", "z", "Li"):
            self.assertFalse(score.defines(code, name), name)

    def test_judge_names_and_timings(self):
        row = {}
        score.judge(row, ("NameError", "name 'stats' is not defined"), [], [], "", "sagemath", False, code="t = stats.TimeSeries(v)")
        self.assertEqual((row["status"], row["detail"]), ("unsupported-feature", "stats (not defined in the notebook)"))
        row = {}
        score.judge(row, ("NameError", "name 't' is not defined"), [], [], "", "sagemath", True, code="t = stats.TimeSeries(v)")
        self.assertEqual(row["status"], "after-failure")
        row = {}
        score.judge(row, None, [stdout("3 ms per loop\n")], [stdout("75 us per loop\n")], "%timeit f(3)", "python3", False)
        self.assertEqual((row["status"], row["output"]), ("ok", "timing"))

    def test_local_modules(self):
        d = tempfile.mkdtemp()
        try:
            open(os.path.join(d, "helpers.py"), "w").close()
            os.mkdir(os.path.join(d, "_code"))
            open(os.path.join(d, "_code", "__init__.py"), "w").close()
            os.mkdir(os.path.join(d, "data"))
            self.assertEqual(score.census(write(d, "n.ipynb", notebook([cell("1")])))["local_modules"], ["_code", "helpers"])
        finally:
            shutil.rmtree(d)


class Compare(unittest.TestCase):
    def test_text(self):
        self.assertTrue(score.same_text("x = 1.0000000001 y", "x = 1.0 y"))
        self.assertFalse(score.same_text("x = 1.01", "x = 1.0"))
        self.assertFalse(score.same_text("a 1", "b 1"))
        self.assertTrue(score.same_text("1e-20", "0"))

    def test_compare(self):
        fig = {"output_type": "display_data", "data": {"image/png": "", "text/plain": "<Figure size 640x480>"}}
        svg = {"output_type": "display_data", "data": {"image/svg+xml": "<svg/>", "text/plain": "<Figure>"}}
        widget = {"output_type": "execute_result", "data": {"application/vnd.jupyter.widget-view+json": {}, "text/plain": "Output()"}}
        html = {"output_type": "display_data", "data": {"text/html": "<b>x</b>", "text/plain": "x"}}
        err = {"output_type": "stream", "name": "stderr", "text": "a notice\n"}
        self.assertEqual(score.compare([], [stdout("x")]), "none")
        self.assertEqual(score.compare([err], [stdout("x")]), "none")
        self.assertEqual(score.compare([stdout("2\n")], [stdout("2\n")]), "same")
        self.assertEqual(score.compare([stdout("2\n")], [stdout("3\n")]), "differs")
        self.assertEqual(score.compare([fig], [svg]), "same")
        self.assertEqual(score.compare([fig], []), "missing-figure")
        self.assertEqual(score.compare([fig], [svg, stdout("a widget's text")]), "same")
        self.assertEqual(score.compare([widget], [html]), "same")
        latex = {"output_type": "execute_result", "data": {"text/plain": "1.5", "text/latex": "1.5"}}
        self.assertEqual(score.compare([stdout("1.5\n")], [latex]), "same")
        self.assertEqual(score.compare([stdout("2.5\n")], [latex]), "differs")
        self.assertEqual(score.compare([widget], [stdout("Output()")]), "missing-rich")
        self.assertEqual(score.compare([stdout("<f at 0x7f00>")], [stdout("<f at 0x5501>")]), "same")
        note = "[The Sagebrush kernel can't show interact controls in Jupyter yet, so f ran once with its default values: n=8]\n"
        self.assertEqual(score.compare([stdout("sum: 2.5\n")], [stdout(note + "sum: 2.5\n")]), "same")


@unittest.skipUnless(os.path.exists(score.CLI), "the bundled CLI is not built (npm run build:cli)")
class Run(unittest.TestCase):
    """A run through Sagebrush's kernel: each class from a real cell."""

    @classmethod
    def setUpClass(cls):
        try:
            import nbclient  # noqa: F401
        except ImportError:
            raise unittest.SkipTest("nbclient is not installed")

    def test_run(self):
        d = tempfile.mkdtemp()
        try:
            src = os.path.join(d, "corpus")
            os.mkdir(src)
            with open(os.path.join(src, "d.csv"), "w") as f:
                f.write("1,2\n")
            write(src, "n.ipynb", notebook([
                cell("print(open('d.csv').read().strip())\n_ = open('written.txt', 'w').write('x')", [stdout("1,2\n")]),
                cell("import nosuchmodule_for_the_test"),
                cell("held = open('missing.csv')"),
                cell("print(1.0000000001)", [stdout("1.0\n")]),
                cell("print(3)", [stdout("4\n")]),
                cell("import random\nprint(random.random())", [stdout("0.25\n")]),
                cell("!ls"),
                cell("import math\nmath.no_such_function()"),
                cell("held + 1"),
            ]))
            write(src, "r.ipynb", notebook([cell("1 + 1")], kernel="ir", language="R"))
            with open(os.path.join(src, "bad.ipynb"), "w") as f:
                f.write("{not json")
            out = os.path.join(d, "r.json")
            p = subprocess.run([sys.executable, score.__file__, src, "-j", "2", "--cell-timeout", "120", "--out", out],
                               capture_output=True, text=True, timeout=600)
            self.assertEqual(p.returncode, 0, p.stderr)
            res = {os.path.basename(r["notebook"]): r for r in json.load(open(out))}
            n = res["n.ipynb"]
            self.assertEqual([(c["status"], c.get("detail")) for c in n["cells"]], [
                ("ok", None),
                ("missing-package", "nosuchmodule_for_the_test"),
                ("data-file", "missing.csv"),
                ("ok", None),
                ("wrong-output", None),
                ("wrong-output", "random"),
                ("kernel", "shell line"),
                ("unsupported-feature", "math.no_such_function"),
                ("after-failure", "NameError: name 'held' is not defined"),
            ])
            self.assertEqual((n["cls"], n["ok_cells"], n["fully_works"]), ("missing-package", 2, False))
            r = res["r.ipynb"]
            self.assertEqual((r["cls"], r["detail"], r["ok_cells"]), ("kernel", "ir", 0))
            # (relative writes land in the copy)
            self.assertEqual(res["bad.ipynb"]["cls"], "unreadable")
            self.assertEqual(sorted(os.listdir(src)), ["bad.ipynb", "d.csv", "n.ipynb", "r.ipynb"])
            self.assertIn("| missing-package | 1 | 1 |", p.stdout)
            self.assertIn("Unreadable notebooks: 1.", p.stdout)
            # (a corpus that can be written to is warned about: the copy is not a sandbox)
            self.assertIn("can be written to", p.stderr)
        finally:
            shutil.rmtree(d)

    def test_timeouts(self):
        d = tempfile.mkdtemp()
        try:
            src = os.path.join(d, "corpus")
            os.mkdir(src)
            write(src, "n.ipynb", notebook([cell("while True: pass"), cell("print(2)", [stdout("2\n")])]))
            out = os.path.join(d, "r.json")
            # a cell past --cell-timeout is stopped, and the next one runs
            subprocess.run([sys.executable, score.__file__, src, "--cell-timeout", "4", "--out", out],
                           capture_output=True, text=True, timeout=300)
            self.assertEqual([c["status"] for c in json.load(open(out))[0]["cells"]], ["timeout", "ok"])
            # past --timeout, the cell running is stopped and the rest are not run
            t0 = __import__("time").time()
            subprocess.run([sys.executable, score.__file__, src, "--cell-timeout", "100", "--timeout", "4", "--out", out],
                           capture_output=True, text=True, timeout=300)
            r = json.load(open(out))[0]
            self.assertEqual(([c["status"] for c in r["cells"]], r["cls"]), (["timeout", "not-run"], "timeout"))
            self.assertLess(__import__("time").time() - t0, 60)
        finally:
            shutil.rmtree(d)


# (the Chrome start tests' own directories: inside this checkout, never derived from TMPDIR or a profile's path, and
# removed only after checking that they are)
OWN_TMP = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".test-tmp")


def _own_dir():
    os.makedirs(OWN_TMP, exist_ok=True)
    return tempfile.mkdtemp(prefix="sbp-", dir=OWN_TMP)


def _remove(d):
    d = os.path.realpath(d)
    if os.path.dirname(d) != os.path.realpath(OWN_TMP) or not os.path.basename(d).startswith("sbp-"):
        raise AssertionError("refusing to remove %r: not one of this test's own directories" % d)
    for root, dirs, _ in os.walk(d):
        for x in dirs:
            os.chmod(os.path.join(root, x), 0o700)
    shutil.rmtree(d)


@unittest.skipUnless(shutil.which("node"), "the browser level's runner needs node")
class BrowserStartup(unittest.TestCase):
    """A Chrome that can't start: the record says so, from the runner's own {page: "error"}, not its last stderr line
    (the merge-queue flake of run 46832884433: every cell not-run, and why lost).  Chrome starts before the site, so no
    built site is needed."""

    def test_chrome_exits_at_once(self):
        d = tempfile.mkdtemp(prefix="sbp-")
        try:
            src = os.path.join(d, "c")
            os.mkdir(src)
            write(src, "n.ipynb", notebook([cell("print(1)", [stdout("1\n")])]))
            # (a stand-in Chrome that exits at once, both attempts: no real browser, nothing killed but its own)
            fake = os.path.join(d, "chrome")
            with open(fake, "w") as f:
                f.write("#!/bin/sh\nexit 1\n")
            os.chmod(fake, 0o755)
            out = os.path.join(d, "r.json")
            p = subprocess.run([sys.executable, score.__file__, src, "--browser", "--out", out], capture_output=True, text=True,
                               timeout=300, env=dict(os.environ, CHROME=fake, TMPDIR="/tmp"))
            self.assertEqual(p.returncode, 0, p.stderr)
            with open(out) as f:
                r = json.load(f)[0]
            self.assertEqual([c["status"] for c in r["cells"]], ["not-run"])
            self.assertTrue(r.get("harness_error", "").startswith("the page: Chrome: Chrome startup failed after 2 attempts: "
                                                                  "Chrome exited (1) before saying its DevTools port"), r)
        finally:
            shutil.rmtree(d)

    # A stand-in Chrome launcher, a shell script (no real browser): it logs its profile, says on stderr which attempt it
    # is, drops a marker in its profile, starts a long-lived helper in its own process group (as Chrome's launcher
    # starts its zygote and GPU helpers), records the helper's PID, and then, per FAKE_MODE: "hang" (never says a port),
    # "exit" (exits 7 at once) or "exit-lock" (makes the test's own TMPDIR read-only, so that the next profile can't be
    # made, and exits 7).  Before starting its helper, a second launcher logs whether the first one's helper is still
    # there.  Every path it names is quoted (a TMPDIR with a space).  It removes nothing, and touches nothing at all
    # unless its profile is inside the test's own TMPDIR (T).
    FAKE = r"""#!/bin/sh
L=%s
T=%s
for a; do case "$a" in --user-data-dir=*) p="${a#--user-data-dir=}";; esac; done
case "$p" in "$T"/*) ;; *) echo "[stand-in chrome] refused: profile $p is not in $T" >&2; exit 9;; esac
echo "profile $p" >> "$L"
if [ -s "$L.h" ]; then
  h=$(cat "$L.h"); st=$(cut -d' ' -f3 "/proc/$h/stat" 2>/dev/null)
  case "$st" in ""|Z) st=gone;; esac
  echo "before the retry, the first helper: $st" >> "$L"
fi
touch "$p/marker-$$"
sleep 300 </dev/null >/dev/null 2>&1 &
echo $! > "$L.h"; echo "helper $!" >> "$L"
case "$FAKE_MODE" in
  hang) echo "[stand-in chrome $$] hung in $p" >&2; exec sleep 300;;
  exit-lock) echo "[stand-in chrome $$] no usable sandbox in $p" >&2; chmod 500 "$T"; exit 7;;
  *) echo "[stand-in chrome $$] no usable sandbox in $p" >&2; exit 7;;
esac
"""

    @classmethod
    def setUpClass(cls):
        # (the stand-in's profiles must land in the test's own TMPDIR: a node binary with file capabilities runs in
        # glibc's secure mode, which drops TMPDIR, and would put them in the shared /tmp)
        d = _own_dir()
        try:
            seen = subprocess.run(["node", "-p", "require('node:os').tmpdir()"], capture_output=True, text=True,
                                  env=dict(os.environ, TMPDIR=d)).stdout.strip()
        finally:
            _remove(d)
        cls.tmpdir_honoured = seen == d

    def setUp(self):
        if not self.tmpdir_honoured:
            self.skipTest("this node ignores TMPDIR (file capabilities: glibc's secure mode)")

    def _fake(self, d):
        """The stand-in launcher in d, its log, and a TMPDIR of its own (with a space in its name)."""
        import shlex
        fake, log, tmp = os.path.join(d, "chrome"), os.path.join(d, "a log"), os.path.join(d, "t mp")
        os.mkdir(tmp)
        with open(fake, "w") as f:
            f.write(self.FAKE % (shlex.quote(log), shlex.quote(tmp)))
        os.chmod(fake, 0o755)
        return fake, log, tmp

    @staticmethod
    def _log(log):
        try:
            with open(log) as f:
                return f.read().splitlines()
        except FileNotFoundError:
            return []

    @staticmethod
    def _alive(pid):
        try:
            with open("/proc/%d/stat" % pid) as f:
                return f.read().rsplit(")", 1)[1].split()[0] != "Z"
        except (FileNotFoundError, ProcessLookupError):
            return False

    def _reap_helpers(self, log):
        # (only the helpers the stand-in recorded, each only while it is still that stand-in's `sleep 300`: a failing run
        # never leaves one behind)
        for line in self._log(log):
            if line.startswith("helper "):
                pid = int(line.split()[1])
                try:
                    with open("/proc/%d/cmdline" % pid, "rb") as f:
                        if f.read().split(b"\0")[:2] == [b"sleep", b"300"]:
                            os.kill(pid, 9)
                except (FileNotFoundError, ProcessLookupError):
                    pass

    # A supervisor that is a child subreaper (prctl PR_SET_CHILD_SUBREAPER) and reaps nothing until score.py has ended:
    # each killed helper, orphaned when its launcher dies, is re-parented to it and stays a zombie (state Z) in its
    # process group until then.  It runs score.py (argv[2:]), waits for that PID alone, then says on its stdout, as one
    # JSON line, the state each helper the stand-in recorded (in the log, argv[1]) had at that moment, and only then
    # reaps (never blocking: a helper still running is the test's to kill).
    SUPERVISOR = r"""import ctypes, json, os, subprocess, sys
if ctypes.CDLL(None, use_errno=True).prctl(36, 1, 0, 0, 0) != 0:
    sys.exit("PR_SET_CHILD_SUBREAPER failed")
code = subprocess.Popen(sys.argv[2:]).wait()
states = {}
try:
    helpers = [int(l.split()[1]) for l in open(sys.argv[1]) if l.startswith("helper ")]
except FileNotFoundError:
    helpers = []
for h in helpers:
    try:
        states[h] = open("/proc/%d/stat" % h).read().rsplit(")", 1)[1].split()[0]
    except OSError:
        states[h] = "gone"
print(json.dumps({"code": code, "helpers": states}), flush=True)
while True:
    try:
        if os.waitpid(-1, os.WNOHANG) == (0, 0):
            break
    except ChildProcessError:
        break
"""

    def _score(self, d, mode, extra=(), supervised=False):
        src = os.path.join(d, "c")
        os.mkdir(src)
        write(src, "n.ipynb", notebook([cell("print(1)", [stdout("1\n")])]))
        fake, log, tmp = self._fake(d)
        out = os.path.join(d, "r.json")
        cmd = [sys.executable, score.__file__, src, "--browser", "--out", out] + list(extra)
        if supervised:
            cmd = [sys.executable, "-c", self.SUPERVISOR, log] + cmd
        t0 = __import__("time").time()
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=300, env=dict(os.environ, CHROME=fake, TMPDIR=tmp, FAKE_MODE=mode))
        self.assertEqual(p.returncode, 0, p.stderr)
        if supervised:
            said = json.loads(p.stdout.strip().split("\n")[-1])
            self.assertEqual(said["code"], 0, p.stderr)
            self.supervised = {int(k): v for k, v in said["helpers"].items()}
        with open(out) as f:
            r = json.load(f)[0]
        return r, log, tmp, __import__("time").time() - t0

    def test_chrome_failure_says_why_each_attempt_fresh_profile(self):
        # (the Dec 3 flake, job 144365529427: both attempts failed and the record was cut at 160 characters, before Chrome's
        # stderr and its profile; and the retry reused the first attempt's profile.  Both attempts exit 7: the record
        # keeps both attempts' exit codes, stderr tails and profile listings, each attempt has a profile of its own, both
        # are gone afterwards, and the first launcher's helper was gone before the second launcher started: the launcher
        # had exited, its process group had not.)
        d = _own_dir()
        log = os.path.join(d, "a log")
        try:
            r, log, tmp, _ = self._score(d, "exit")
            self.assertEqual([c["status"] for c in r["cells"]], ["not-run"])
            lines = self._log(log)
            profiles = [l[len("profile "):] for l in lines if l.startswith("profile ")]
            self.assertEqual(len(profiles), 2, lines)
            self.assertNotEqual(profiles[0], profiles[1], "each attempt a profile of its own")
            self.assertIn("before the retry, the first helper: gone", lines)
            why = r.get("harness_error", "")
            self.assertTrue(why.startswith("the page: Chrome: Chrome startup failed after 2 attempts: Chrome exited (7)"), why)
            # each attempt's exit code, profile listing (its marker) and stderr tail, the second's first, then the first's
            first, second = why.split("(attempt 1: ", 1)
            for text, prof in ((second, profiles[0]), (first, profiles[1])):
                self.assertRegex(text, r"Chrome exited \(7\) before saying its DevTools port \(%s: 1 profile entries: marker-(\d+)\); "
                                 r"its stderr ends: \[stand-in chrome \1\] no usable sandbox in %s" % (re.escape(prof), re.escape(prof)))
            self.assertEqual([x for x in profiles if os.path.exists(x)], [], "each attempt's profile removed")
            self.assertEqual(os.listdir(tmp), [])
            helpers = [int(l.split()[1]) for l in lines if l.startswith("helper ")]
            self.assertEqual([h for h in helpers if self._alive(h)], [], "every helper killed")
        finally:
            self._reap_helpers(log)
            _remove(d)

    def test_hung_chrome_fits_the_scorers_deadline(self):
        # (Chrome hangs on both attempts, its launcher alive with a helper in its process group: each attempt's wait is
        # cut to what is left before score.py's own deadline (--timeout 0 and, here, a 20 s grace rather than 120), so the
        # record is the startup error, both attempts' reasons in it, not a timeout; the first attempt's whole group was
        # gone before the second launcher started; and nothing is left afterwards: no launcher, no helper, no profile.)
        d = _own_dir()
        log = os.path.join(d, "a log")
        try:
            r, log, tmp, took = self._score(d, "hang", ["--timeout", "0", "--grace", "20"])
            lines = self._log(log)
            self.assertNotIn("timedout", r)
            why = r.get("harness_error", "")
            self.assertTrue(why.startswith("the page: Chrome: Chrome startup failed after 2 attempts: devtoolsPort"), why)
            self.assertIn("(attempt 1: devtoolsPort", why)
            self.assertEqual(why.count("still running at the deadline, killed"), 2, why)
            self.assertEqual(len(re.findall(r"\[stand-in chrome \d+\] hung in ", why)), 2, why)
            self.assertLess(took, 20, why)
            self.assertIn("before the retry, the first helper: gone", lines)
            self.assertEqual(os.listdir(tmp), [], "no profile left")
            helpers = [int(l.split()[1]) for l in lines if l.startswith("helper ")]
            self.assertEqual(len(helpers), 2, lines)
            self.assertEqual([h for h in helpers if self._alive(h)], [], "every helper killed")
        finally:
            self._reap_helpers(log)
            _remove(d)

    @unittest.skipUnless(sys.platform.startswith("linux"), "a child subreaper is Linux's")
    def test_hung_chrome_zombie_helpers_still_report_both_attempts(self):
        # (Codex's #3662 HOLD: --browser --timeout 0, both Chrome launches hang with a helper, and a supervisor reaps the
        # killed helpers only when scoring ends.  Counting those zombies as running, each cleanup wait ran out its whole
        # allowance and the record became the watchdog's "no end within", neither attempt's reason in it.  Here (a 20 s
        # grace rather than 120: the same failure) the record is the startup error with both attempts' reasons and
        # stderr tails, no cleanup wait ran out ("its kill failed"), it is said before the runner's watchdog (the
        # deadline less CLEANUP_MS) and well before score.py's, and the cleanup still happened: both helpers dead (zombies
        # still, awaiting the supervisor), the first gone before the retry started, no profile left.)
        d = _own_dir()
        log = os.path.join(d, "a log")
        grace = 20
        try:
            r, log, tmp, took = self._score(d, "hang", ["--timeout", "0", "--grace", str(grace)], supervised=True)
            lines = self._log(log)
            why = r.get("harness_error", "")
            self.assertNotIn("timedout", r)
            self.assertTrue(why.startswith("the page: Chrome: Chrome startup failed after 2 attempts: devtoolsPort"), why)
            self.assertIn("(attempt 1: devtoolsPort", why)
            self.assertEqual(why.count("still running at the deadline, killed"), 2, why)
            self.assertEqual(len(re.findall(r"\[stand-in chrome \d+\] hung in ", why)), 2, why)
            self.assertNotIn("its kill failed", why)
            self.assertNotIn("no end within", why)
            self.assertLess(took, grace - 5, why)
            helpers = [int(l.split()[1]) for l in lines if l.startswith("helper ")]
            self.assertEqual(len(helpers), 2, lines)
            self.assertEqual(sorted(self.supervised), sorted(helpers))
            self.assertEqual(set(self.supervised.values()), {"Z"}, "both helpers killed, left unreaped by the supervisor")
            self.assertIn("before the retry, the first helper: gone", lines)
            self.assertEqual(os.listdir(tmp), [], "no profile left")
        finally:
            self._reap_helpers(log)
            _remove(d)

    def test_retry_setup_error_keeps_the_first_failure(self):
        # (the first launcher says why on stderr, makes TMPDIR read-only and exits 7: the second attempt's profile can't be
        # made.
        # The record keeps the first attempt's exit code and stderr beside the second's setup error.)
        d = _own_dir()
        log = os.path.join(d, "a log")
        try:
            if os.geteuid() == 0:
                self.skipTest("root writes to a read-only directory")
            r, log, tmp, _ = self._score(d, "exit-lock")
            os.chmod(tmp, 0o700)
            why = r.get("harness_error", "")
            self.assertTrue(why.startswith("the page: Chrome: Chrome startup failed after 2 attempts: attempt 2 could not be "
                                           "set up: EACCES"), why)
            self.assertRegex(why, r"\(attempt 1: Chrome exited \(7\) before saying its DevTools port .*; its stderr ends: "
                                  r"\[stand-in chrome \d+\] no usable sandbox in ")
            self.assertEqual(len([l for l in self._log(log) if l.startswith("profile ")]), 1)
        finally:
            self._reap_helpers(log)
            _remove(d)

    def test_sigterm_cleans_up(self):
        # (score.py's own deadline stops the worker's process group with SIGTERM first: the page runner, stopped while
        # its Chrome hangs, kills that Chrome's process group and removes its profile before it goes.  The runner is this
        # test's own child, stopped by its recorded PID.)
        d = _own_dir()
        log = os.path.join(d, "a log")
        try:
            nb = write(d, "n.ipynb", notebook([cell("print(1)", [stdout("1\n")])]))
            fake, log, tmp = self._fake(d)
            p = subprocess.Popen(["node", os.path.join(os.path.dirname(score.__file__), "browser.mjs"), nb], stdout=subprocess.PIPE,
                                 stderr=subprocess.PIPE, text=True, env=dict(os.environ, CHROME=fake, TMPDIR=tmp, FAKE_MODE="hang"))
            t = __import__("time")
            for _ in range(200):
                if any(l.startswith("helper ") for l in self._log(log)):
                    break
                t.sleep(0.05)
            p.terminate()
            out, _ = p.communicate(timeout=30)
            self.assertIn('"detail":"stopped by SIGTERM"', out)
            helpers = [int(l.split()[1]) for l in self._log(log) if l.startswith("helper ")]
            self.assertEqual(len(helpers), 1)
            t.sleep(0.2)
            self.assertEqual([h for h in helpers if self._alive(h)], [], "the helper killed")
            self.assertEqual(os.listdir(tmp), [], "no profile left")
        finally:
            self._reap_helpers(log)
            _remove(d)

    def test_uncaught_throw_says_why_and_cleans_up(self):
        # (a stand-in Chrome whose page target names no usable socket URL: the runner throws where nothing catches it)
        d = tempfile.mkdtemp(prefix="sbp-")
        # (what the finally reads, set before anything can fail: a failure above the stand-in is never masked)
        pidfile, fake = os.path.join(d, "pid"), os.path.join(d, "chrome")
        try:
            src = os.path.join(d, "c")
            os.mkdir(src)
            write(src, "n.ipynb", notebook([cell("print(1)", [stdout("1\n")])]))
            with open(fake, "w") as f:
                f.write("#!%s\n" % sys.executable + """import http.server, os, sys
prof = next(a for a in sys.argv if a.startswith("--user-data-dir=")).split("=", 1)[1]
open(%r, "w").write(str(os.getpid()))
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        b = b'[{"type": "page", "webSocketDebuggerUrl": "not a url"}]'
        self.send_response(200); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass
s = http.server.HTTPServer(("127.0.0.1", 0), H)
open(os.path.join(prof, "DevToolsActivePort"), "w").write("%%d\\n/x\\n" %% s.server_port)
s.serve_forever()
""" % pidfile)
            os.chmod(fake, 0o755)
            out = os.path.join(d, "r.json")
            p = subprocess.run([sys.executable, score.__file__, src, "--browser", "--out", out], capture_output=True, text=True,
                               timeout=300, env=dict(os.environ, CHROME=fake, TMPDIR="/tmp"))
            self.assertEqual(p.returncode, 0, p.stderr)
            with open(out) as f:
                r = json.load(f)[0]
            self.assertEqual([c["status"] for c in r["cells"]], ["not-run"])
            self.assertTrue(r.get("harness_error", "").startswith("the page: the page runner: SyntaxError"), r)
            # the stand-in, the runner's own child, is gone with it (signal 0 only asks whether it is there)
            with open(pidfile) as f:
                pid = int(f.read())
            for _ in range(50):
                try:
                    os.kill(pid, 0)
                except ProcessLookupError:
                    break
                __import__("time").sleep(0.1)
            else:
                self.fail("the stand-in Chrome %d outlived the runner" % pid)
        finally:
            # (a failed run leaves no stand-in behind: that one recorded PID, ours, if it is still the stand-in; no pattern kill)
            # (no stand-in yet, its pidfile missing or partial: nothing to kill; the temp dir goes either way)
            try:
                with open(pidfile) as f:
                    pid = int(f.read())
                with open("/proc/%d/cmdline" % pid, "rb") as f:
                    if fake.encode() in f.read():
                        os.kill(pid, 9)
            except (OSError, ValueError):
                pass
            finally:
                shutil.rmtree(d, ignore_errors=True)


def _chrome():
    # (CHROME may be a path or a name on PATH: CI says CHROME=google-chrome, the Chrome its web tests start)
    c = os.environ.get("CHROME")
    c = (shutil.which(c) if c and os.sep not in c else c) if c else shutil.which("chromium") or shutil.which("google-chrome")
    return c if c and os.path.exists(c) else None


@unittest.skipUnless(os.path.exists(os.path.join(score.ROOT, "web", "dist", "index.html")) and _chrome(),
                     "the browser level needs the built site (bun web/build.ts) and Chromium (CHROME=...)")
class Browser(unittest.TestCase):
    """The browser level: a notebook on the notebook page, reactively and top to bottom."""

    def test_page(self):
        d = tempfile.mkdtemp(prefix="sbp-")
        try:
            src = os.path.join(d, "c")
            os.mkdir(src)
            with open(os.path.join(src, "d.csv"), "w") as f:
                f.write("1,2\n")
            write(src, "n.ipynb", notebook([
                cell("print(open('d.csv').read().strip())", [stdout("1,2\n")]),
                cell("import nosuchmodule_for_the_test"),
                cell("print(3)", [stdout("4\n")]),
                cell("open('out.txt', 'w').write('x')"),
                cell("print(1"),
                cell("print('last')", [stdout("last\n")]),
            ]))
            env = dict(os.environ, CHROME=_chrome(), TMPDIR="/tmp")
            for extra in ([], ["--classic"]):
                out = os.path.join(d, "r.json")
                p = subprocess.run([sys.executable, score.__file__, src, "--browser", "--cell-timeout", "60", "--out", out] + extra,
                                   capture_output=True, text=True, timeout=600, env=env)
                self.assertEqual(p.returncode, 0, p.stderr)
                r = json.load(open(out))[0]
                self.assertEqual([(c["status"], c.get("detail")) for c in r["cells"]], [
                    ("ok", None),
                    ("missing-package", "nosuchmodule_for_the_test"),
                    ("wrong-output", None),
                    ("permission", "writes a file"),
                    ("error", "_IncompleteInputError: incomplete input"),
                    ("ok", None),
                # (a run with no cell rows is all not-run: why is the record's harness_error, the page runner's word)
                ], (extra, r.get("harness_error"), r.get("cls"), r.get("detail"), p.stderr[-2000:]))
                self.assertEqual(sorted(os.listdir(src)), ["d.csv", "n.ipynb"])
        finally:
            shutil.rmtree(d)


if __name__ == "__main__":
    unittest.main()
