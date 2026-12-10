"""The remote runner's kernel child (sagebrush/remote/child.py; design
remote-v1 §4), driven over its pipe protocol as the gateway will drive it:

- ready, then runs: the last expression's value, printed output streamed,
  stderr, an error with its traceback, SystemExit survived;
- Sage mode (the preparser: 2^10, 1/3 exact), Python mode untouched (2^10 is xor);
- a value with a MIME bundle sent as a display; matplotlib figures as PNG;
- forget (the reactive engine's invalidation) and a cell's `_` names (mangle);
- a seed: the same seed, the same random numbers (NumPy's too, when the run imports it first);
- SIGINT: interrupts a busy loop, the kernel survives and runs again;
- completion;
- its own session and process group (start_new_session), so the gateway's
  tree kill reaches what it started.

    python engine/py/test_remote_child.py
"""
import json
import os
import signal
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))


class Child:
    def __init__(self):
        env = dict(os.environ)  # (the installed sagebrush, as CI's engine-cpython job installs the wheel; locally PYTHONPATH)
        self.p = subprocess.Popen([sys.executable, "-m", "sagebrush.remote.child"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, env=env, start_new_session=True)
        self.msgs = []
        self.cv = threading.Condition()
        threading.Thread(target=self._read, daemon=True).start()
        self.ready = self.wait(lambda m: m.get("ready"), 60)
        self.n = 0

    def _read(self):
        for line in self.p.stdout:
            with self.cv:
                self.msgs.append(json.loads(line))
                self.cv.notify_all()

    def wait(self, pred, timeout=60):
        end = time.monotonic() + timeout
        with self.cv:
            while True:
                for m in self.msgs:
                    if pred(m):
                        return m
                left = end - time.monotonic()
                assert left > 0, ("timed out", self.msgs[-5:])
                self.cv.wait(left)

    def send(self, req):
        self.p.stdin.write((json.dumps(req) + "\n").encode())
        self.p.stdin.flush()

    def run(self, code, mode="python", timeout=120, **kw):
        self.n += 1
        rid = "r%d" % self.n
        self.send({"id": rid, "code": code, "mode": mode, **kw})
        done = self.wait(lambda m: m.get("id") == rid and m.get("done"), timeout)
        with self.cv:
            mine = [m for m in self.msgs if m.get("id") == rid]
        out = "".join(m["out"] for m in mine if m.get("stream") == "stdout")
        err = "".join(m["out"] for m in mine if m.get("stream") == "stderr")
        displays = [m["display"] for m in mine if "display" in m]
        return out, err, displays, done

    def close(self):
        try:
            os.killpg(self.p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        self.p.wait()


K = None


def kernel():
    global K
    if K is None:
        K = Child()
    return K


def test_ready():
    k = kernel()
    assert k.ready["pid"] == k.p.pid and k.ready["python"].startswith("3."), k.ready


def test_values_output_errors():
    k = kernel()
    out, err, _, done = k.run("x = 2 + 3\nprint('hi')\nx")
    assert out == "hi\n5\n" and err == "" and "error" not in done, (out, err, done)
    out, err, _, done = k.run("import sys\nprint('e', file=sys.stderr)")
    assert err == "e\n" and "error" not in done
    out, err, _, done = k.run("def f():\n    return 1/0\nf()")
    assert done.get("error") and "ZeroDivisionError" in err and "f()" in err, err
    assert done.get("ename") == "ZeroDivisionError", done
    out, err, _, done = k.run("raise SystemExit(3)")
    assert done.get("error")
    out, _, _, done = k.run("x * 2")  # (the kernel survived, its namespace kept)
    assert out == "10\n", out


def untagged_line(m):
    # (a chunk's line as it would be without its tag: what WIRE_MAX bounds, the tag riding on top)
    return len(json.dumps({k: v for k, v in m.items() if k not in ("exception", "result", "mark")})) + 1


def test_capture_cuts_tagged_text_as_untagged():
    # (tagged text is cut where the same text untagged is, so a gateway retains the same chunks as before tags;
    #  astral characters, which escape to 12 bytes each, and a 4096-point evalue in the first chunk's tag)
    import threading
    from sagebrush import session as S

    class Sender:
        def __init__(self):
            self.lock, self.dumps, self.sent = threading.RLock(), json.dumps, []

        def send(self, msg, committed=None):
            self.sent.append(msg)
            if committed:
                committed()

    text = "Traceback (most recent call last):\n" + "\U0001F600" * 1045990 + "x" * 70000 + "\n"
    cuts = []
    for tag in (None, {"exception": {"ename": "ValueError", "evalue": "\U0001F600" * 4096}, "mark": 1,
                       "rest": {"exception": {"ename": "", "evalue": ""}, "mark": 1}}):
        s = Sender()
        c = S._Capture(s, "r")
        c.write(text, "stderr", tag)
        c.flush()
        assert "".join(m["out"] for m in s.sent) == text
        cuts.append([len(m["out"]) for m in s.sent])
        if tag:
            assert s.sent[0]["exception"]["evalue"] == "\U0001F600" * 4096 and all(m["exception"]["evalue"] == "" for m in s.sent[1:])
    assert cuts[0] == cuts[1], (len(cuts[0]), len(cuts[1]))


def test_error_and_value_marked():
    # (the run's error and its value are said apart, as src/notebook-session.ts's tagged: each chunk of a traceback
    #  carries exception {ename, evalue} and one mark; a value's text carries result and its own mark; printed text,
    #  display() and show() carry nothing, so the page saves Jupyter's error, execute_result and streams)
    k = kernel()

    def msgs(rid):
        with k.cv:
            return [m for m in k.msgs if m.get("id") == rid and ("stream" in m or "display" in m)]

    k.run("print('p')\n6 * 7")
    ms = msgs("r%d" % k.n)
    assert [(m["out"], m.get("result"), "exception" in m) for m in ms] == [("p\n", None, False), ("42\n", True, False)], ms
    first = ms[1]["mark"]
    k.run("6 * 7")
    ms = msgs("r%d" % k.n)
    assert ms[0].get("result") is True and ms[0]["mark"] > first, ms  # (two values in a row: two outputs)
    _, err, _, done = k.run("raise ValueError('bad')")
    ms = msgs("r%d" % k.n)
    assert ms and all(m["stream"] == "stderr" and m["exception"] == {"ename": "ValueError", "evalue": "bad"} for m in ms), ms
    assert len({m["mark"] for m in ms}) == 1 and "ValueError: bad" in err and done.get("ename") == "ValueError", (ms, done)
    # (a long one: every chunk tagged, the same mark, each line within the wire's bound; the evalue, clipped, in the
    #  first chunk only, the rest say "", so the retained events carry no copies of it)
    k.run("raise ValueError('x' * 200000)")
    ms = msgs("r%d" % k.n)
    assert len(ms) > 2 and len({m["mark"] for m in ms}) == 1, len(ms)
    assert ms[0]["exception"] == {"ename": "ValueError", "evalue": "x" * 4096}, ms[0]["exception"]
    assert all(m["exception"] == {"ename": "", "evalue": ""} for m in ms[1:])  # (ename and evalue in the first only)
    assert max(untagged_line(m) for m in ms) <= 64 * 1024, max(untagged_line(m) for m in ms)  # (cut as untagged)
    k.run("raise ValueError('\\U0001F600' * 4096)")  # (the clip counts code points: all 4096, none cut in two)
    ms = msgs("r%d" % k.n)
    assert ms[0]["exception"]["evalue"] == "\U0001F600" * 4096 and max(untagged_line(m) for m in ms) <= 64 * 1024
    # (an error whose str() raises: traceback's own text for it, str() run once, as the traceback shows it)
    k.run("calls = []\nclass E(Exception):\n    def __str__(self):\n        calls.append(1)\n        raise RuntimeError\nraise E()")
    ms = msgs("r%d" % k.n)
    assert ms and ms[0]["exception"] == {"ename": "E", "evalue": "<exception str() failed>"}, ms
    out, _, _, _ = k.run("len(calls)")
    assert out == "1\n", out
    k.run("calls = []\nclass Counted(Exception):\n    def __str__(self):\n        calls.append(None)\n        return str(len(calls))\nraise Counted()")
    ms = msgs("r%d" % k.n)
    assert ms[0]["exception"] == {"ename": "Counted", "evalue": "1"} and "Counted: 1" in "".join(m["out"] for m in ms), ms[0]
    out, _, _, _ = k.run("len(calls)")
    assert out == "1\n", out  # (its __str__ ran once: for the traceback and the evalue both)
    # (one whose str() raises SystemExit: the kernel survives, as before)
    _, err, _, done = k.run("class Bad(Exception):\n    def __str__(self):\n        raise SystemExit(7)\nraise Bad()")
    assert done.get("ename") == "Bad" and "Bad" in err, (err, done)
    out, _, _, done = k.run("42")
    assert out == "42\n" and "error" not in done, (out, done)
    # (a KeyboardInterrupt raised, as a Stop's: the run's error, its str() its evalue, the text as before)
    _, err, _, done = k.run("raise KeyboardInterrupt('manual')")
    ms = msgs("r%d" % k.n)
    assert [m.get("exception") for m in ms] == [{"ename": "KeyboardInterrupt", "evalue": "manual"}], ms
    assert err == "KeyboardInterrupt: the computation was interrupted\n" and done.get("ename") == "KeyboardInterrupt", (err, done)
    # (a reactive cell's renamed `_` names: as written in ename and evalue, as the traceback shows them)
    k.run("_nope_q + 1", mangle="c9")
    ms = msgs("r%d" % k.n)
    assert ms[0]["exception"] == {"ename": "NameError", "evalue": "name '_nope_q' is not defined"}, ms[0]
    k.run("class _Oops(Exception):\n    pass\nraise _Oops('x')", mangle="c9")
    ms = msgs("r%d" % k.n)
    assert ms[0]["exception"] == {"ename": "_Oops", "evalue": "x"} and "_cell_" not in "".join(m["out"] for m in ms), ms[0]
    # (only this run's own renamed names: text that merely looks like one, mangled or not, is kept as written)
    for mangle in (None, "c9"):
        k.run("raise ValueError('_cell_demo_name')", **({"mangle": mangle} if mangle else {}))
        ms = msgs("r%d" % k.n)
        assert ms[0]["exception"] == {"ename": "ValueError", "evalue": "_cell_demo_name"}, (mangle, ms[0])
        k.run("raise type('_cell_demo_error', (Exception,), {})('literal')", **({"mangle": mangle} if mangle else {}))
        ms = msgs("r%d" % k.n)
        assert ms[0]["exception"] == {"ename": "_cell_demo_error", "evalue": "literal"}, (mangle, ms[0])
    # (a KeyboardInterrupt's subclass: its own name, as Jupyter's ename; done still says KeyboardInterrupt, a Stop's)
    _, _, _, done = k.run("class Cancelled(KeyboardInterrupt):\n    pass\nraise Cancelled('manual')")
    ms = msgs("r%d" % k.n)
    assert ms[0]["exception"] == {"ename": "Cancelled", "evalue": "manual"} and done.get("ename") == "KeyboardInterrupt", (ms, done)
    # (a rich value: its display says result; display() and a value's show() don't)
    k.run("class R:\n    def _repr_html_(self):\n        return '<b>r</b>'\ndisplay(R())\nR()")
    ms = msgs("r%d" % k.n)
    assert [("display" in m, m.get("result")) for m in ms] == [(True, None), (True, True)], ms
    k.run("shown = __pyjs_display__(R())")  # (show()'s path; a statement, so no value of its own)
    ms = msgs("r%d" % k.n)
    assert [("display" in m, m.get("result")) for m in ms] == [(True, None)], ms


def test_sage_mode():
    k = kernel()
    out, err, _, done = k.run("2^10", mode="sage")
    assert out.strip() == "1024", (out, err)
    out, err, displays, _ = k.run("1/3", mode="sage")  # (a Rational: its MIME bundle, LaTeX and text)
    assert out == "" and displays == [{"text/latex": "$\\frac{1}{3}$", "text/plain": "1/3"}], (out, err, displays)
    out, _, _, _ = k.run("2^10")
    assert out.strip() == "8", out  # (Python mode: xor)


def test_display():
    k = kernel()
    out, err, displays, _ = k.run("class H:\n    def _repr_html_(self):\n        return '<b>h</b>'\nH()")
    assert displays and displays[0]["text/html"] == "<b>h</b>" and "text/plain" in displays[0], (displays, err)
    out, err, displays, _ = k.run("display(H(), 7)")
    assert displays[0]["text/html"] == "<b>h</b>" and out == "7\n", (out, displays)


def test_matplotlib_figure():
    try:
        import matplotlib  # noqa: F401
    except ImportError:
        print("  (matplotlib not installed here: skipped)")
        return
    k = kernel()
    _, err, displays, _ = k.run("import matplotlib.pyplot as plt\nplt.plot([1, 2, 3])\nNone")
    assert any("image/png" in d for d in displays), (displays, err)


def test_forget_and_mangle():
    k = kernel()
    k.run("y = 1")
    out, err, _, done = k.run("y", forget=["y"])
    assert done.get("error") and "NameError" in err, err
    out, err, _, _ = k.run("_t = 41\n_t + 1", mangle="c1")
    assert out == "42\n", (out, err)
    out, err, _, done = k.run("_t")  # (another cell, unmangled, doesn't see c1's _t)
    assert done.get("error") and "NameError" in err, err
    out, _, _, _ = k.run("sorted(k for k in globals() if k.startswith('_cell_c1_'))")
    assert "_cell_c1_t" in out, out
    k.run("_u = 1", mangle="c1")  # (c1 runs again: its old names are dropped first)
    out, _, _, _ = k.run("sorted(k for k in globals() if k.startswith('_cell_c1_'))")
    assert "_cell_c1_t" not in out and "_cell_c1_u" in out, out


def test_seed():
    k = kernel()
    seed = "ab" * 32
    a, _, _, _ = k.run("import random\nrandom.random()", seed=seed)
    b, _, _, _ = k.run("random.random()", seed=seed)
    c, _, _, _ = k.run("random.random()", seed="cd" * 32)
    assert a == b != c, (a, b, c)


def numpy_seeded_draws(n=1):
    """What explicitly seeded NumPy draws (n times) for the seed "12345678" * 8 (its words), or None without NumPy
    here."""
    try:
        import numpy as np
    except ImportError:
        print("  (numpy not installed here: skipped)")
        return None
    np.random.seed([0x12345678] * 8)
    return "".join("%r\n" % np.random.randint(0, 2**31, 3).tolist() for _ in range(n))


def test_seed_numpy_at_its_first_import():
    """#3811: a seeded run whose first act is importing NumPy gets numpy.random seeded with the run's words (an import
    hook), as NumPy seeded explicitly gives, and so does a later run with NumPy loaded; an unseeded run's first import
    of NumPy, after a seeded run that didn't import it, isn't seeded."""
    want = numpy_seeded_draws()
    if want is None:
        return
    code = "import numpy as np\nprint(np.random.randint(0, 2**31, 3).tolist())"
    k = Child()  # (a kernel of its own: NumPy not imported yet)
    try:
        out, err, _, _ = k.run(code, seed="12345678" * 8)
        assert out == want, (out, err, want)
        k.run("np.random.random()")
        out, err, _, _ = k.run(code, seed="12345678" * 8)
        assert out == want, (out, err, want)
    finally:
        k.close()
    k = Child()
    try:
        k.run("1", seed="12345678" * 8)
        out, err, _, _ = k.run(code)
        assert out.startswith("[") and out != want, (out, err)
    finally:
        k.close()


def test_seed_numpy_first_import_only_in_its_run():
    """Codex's review of #8424: the seed's import hook seeds only NumPy's first import, and only in its run.  A reload
    of numpy.random in a seeded run goes on with NumPy's stream (its second explicitly seeded draw), as NumPy and
    master do; a completion after a seeded run (`np.random.ran`, which imports numpy.random) doesn't seed it, so the
    next, unseeded, run's draw isn't the seeded one."""
    want = numpy_seeded_draws(2)
    if want is None:
        return
    draw = "print(r.randint(0, 2**31, 3).tolist())"
    k = Child()
    try:
        k.run("import numpy.random as r")
        out, err, _, _ = k.run(draw + "\nimport importlib\nr = importlib.reload(r)\n" + draw, seed="12345678" * 8)
        assert out == want, (out, err, want)
    finally:
        k.close()
    k = Child()
    try:
        k.run("import numpy as np", seed="12345678" * 8)
        k.send({"id": "c1", "complete": "np.random.ran", "mode": "python"})
        k.wait(lambda m: m.get("id") == "c1" and "matches" in m)
        out, err, _, _ = k.run("import sys\nprint('numpy.random' in sys.modules)")
        assert out == "True\n", (out, err)
        out, err, _, _ = k.run("print(np.random.randint(0, 2**31, 3).tolist())")
        assert out.startswith("[") and out != want.split("\n")[0] + "\n", (out, err)
    finally:
        k.close()


def test_python_semantics():
    """grader's #762 group E, each against CPython's own behaviour: `_` is the last value (C8); a traceback names a
    cell's private name as written, not mangled (C9); a run without a seed after a seeded one isn't deterministic
    (C7); a method doesn't see its class body's names (M2)."""
    k = kernel()
    out, _, _, _ = k.run("1 + 1")
    out, err, _, _ = k.run("_ * 10")
    assert out == "20\n", (out, err)
    _, err, _, done = k.run("_nope_q + 1", mangle="c9")
    assert done.get("error") and "NameError" in err and "_nope_q" in err and "_cell_" not in err, err
    # (a seed holds for its run only: the engine's seed hook is set for it, and cleared for the next unseeded run)
    out, _, _, _ = k.run("__import__('builtins').__pyjs_seed__ is not None", seed="12" * 32)
    assert out == "True\n", out
    out, _, _, _ = k.run("__import__('builtins').__pyjs_seed__ is None")
    assert out == "True\n", out
    code = "_a = 1\nclass K:\n    _a = 2\n    def f(self):\n        return _a\nK().f()"
    want = {}
    exec(compile(code.rsplit("\n", 1)[0], "x", "exec"), want)
    out, err, _, _ = k.run(code, mangle="m2")
    assert out == "%r\n" % want["K"]().f() == "1\n", (out, err)


def test_interrupt():
    k = kernel()
    k.n += 1
    rid = "r%d" % k.n
    k.send({"id": rid, "code": "import time\nwhile True:\n    time.sleep(0.01)", "mode": "python"})
    k.wait(lambda m: m.get("id") == rid and m.get("start"))
    time.sleep(0.3)
    os.kill(k.p.pid, signal.SIGINT)
    done = k.wait(lambda m: m.get("id") == rid and m.get("done"), 30)
    assert done.get("error")
    err = "".join(m["out"] for m in k.msgs if m.get("id") == rid and m.get("stream") == "stderr")
    assert "KeyboardInterrupt" in err, err
    assert done.get("ename") == "KeyboardInterrupt", done
    out, _, _, _ = k.run("1 + 1")
    assert out == "2\n", out


def test_complete():
    k = kernel()
    k.run("import math")
    k.send({"id": "c1", "complete": "math.sq", "mode": "python"})
    m = k.wait(lambda m: m.get("id") == "c1" and "matches" in m)
    assert m["prefix"] == "math.sq" and "math.sqrt(" in m["matches"], m


def test_process_group():
    k = kernel()
    assert os.getpgid(k.p.pid) == k.p.pid and os.getsid(k.p.pid) == k.p.pid
    out, _, _, _ = k.run("import subprocess\np = subprocess.Popen(['sleep', '300'])\np.pid")
    grandchild = int(out)
    assert os.getpgid(grandchild) == k.p.pid
    k.close()
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        try:
            os.kill(grandchild, 0)
        except ProcessLookupError:
            break
        try:  # (reaped by init once orphaned; a zombie still answers kill 0)
            with open("/proc/%d/stat" % grandchild) as f:
                if f.read().split(")")[-1].split()[0] == "Z":
                    break
        except OSError:
            break
        time.sleep(0.05)
    else:
        raise AssertionError("the grandchild outlived its process group's kill")


if __name__ == "__main__":
    try:
        for name, f in list(globals().items()):
            if name.startswith("test_") and callable(f):
                f()
                print("ok", name)
    finally:
        if K is not None and K.p.poll() is None:
            K.close()
    print("all remote child tests passed")
