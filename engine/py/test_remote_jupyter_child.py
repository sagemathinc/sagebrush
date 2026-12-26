"""`sagebrush remote --jupyter`'s kernel child (sagebrush/remote/jupyter_child.py), driven over child.py's pipe
protocol as the gateway drives it, with this Python's own python3 Jupyter kernel behind it:

- ready, naming the kernel; printed output streamed; a value's MIME bundle as a display (a DataFrame's HTML when
  pandas is here); an error's traceback on stderr, its ename in done;
- IPython's own syntax: a magic and a shell line;
- Sage mode, preparsed (2^10, factor) on a Python kernel;
- a cell's `_` names made its own (mangle), and forget;
- completion from the kernel;
- SIGINT to the group: the kernel's run is interrupted (KeyboardInterrupt), the child goes on and runs again;
- the kernel is in the child's process group: the group's kill ends both;
- a kernel that exited and couldn't be started again: started at a later run, once it can be (#4291);
- a kernel that takes seconds to start is waited for (#10149, #8968); one that exits instead is said so at once;
- no such kernelspec: ready, then every run says why.
Skipped, with the reason, when this Python has no jupyter_client or no python3 kernelspec.

    python engine/py/test_remote_jupyter_child.py
"""
import json
import os
import signal
import subprocess
import sys
import threading
import time


def available():
    try:
        from jupyter_client.kernelspec import KernelSpecManager
        KernelSpecManager().get_kernel_spec("python3")
        return None
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


class Child:
    def __init__(self, kernel="python3", env=None):
        self.p = subprocess.Popen([sys.executable, "-m", "sagebrush.remote.jupyter_child", "--kernel", kernel],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  start_new_session=True, env=env)
        self.msgs = []
        self.cv = threading.Condition()
        threading.Thread(target=self._read, daemon=True).start()
        self.ready = self.wait(lambda m: m.get("ready"), 150)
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
        # (as the gateway's tree rule: SIGTERM to the group, SIGKILL 2 s later, so the child takes its directory away)
        for sig, wait in ((signal.SIGTERM, 2), (signal.SIGKILL, None)):
            try:
                os.killpg(self.p.pid, sig)
            except ProcessLookupError:
                break
            try:
                self.p.wait(wait)
                break
            except subprocess.TimeoutExpired:
                continue
        self.p.wait()


K = None


def kernel():
    global K
    if K is None:
        K = Child()
    return K


def test_ready_output_values_errors():
    k = kernel()
    assert k.ready["jupyter"], k.ready
    out, err, displays, done = k.run("print('hi')\n40 + 2")
    assert out == "hi\n" and not done.get("error"), (out, err, done)
    assert displays and displays[-1]["text/plain"] == "42", displays
    try:
        import pandas  # noqa: F401 (the kernel is this Python: a DataFrame's HTML when pandas is here)
        _, _, displays, _ = k.run("import pandas as pd\npd.DataFrame({'a': [1, 2]})")
        assert "text/html" in displays[-1] and "<table" in displays[-1]["text/html"], displays
    except ImportError:
        pass
    out, err, displays, done = k.run("1/0")
    assert done.get("error") and done["ename"] == "ZeroDivisionError", done
    assert "ZeroDivisionError" in err and "\x1b[" not in err, err  # (the traceback, its colours taken out)


def test_error_and_value_marked():
    # (as child.py's (#2577): the kernel's error said apart, each traceback chunk with exception {ename, evalue} and
    #  one mark; its execute_result a display with result; display_data and print without)
    k = kernel()

    def msgs(rid):
        with k.cv:
            return [m for m in k.msgs if m.get("id") == rid and ("stream" in m or "display" in m)]

    k.run("from IPython.display import display\ndisplay(7)\nprint('p')\n40 + 2")
    ms = msgs("r%d" % k.n)
    assert [m.get("result") for m in ms if "display" in m] == [None, True], ms
    assert all("result" not in m and "exception" not in m for m in ms if "stream" in m), ms
    k.run("1/0")
    ms = [m for m in msgs("r%d" % k.n) if m.get("stream") == "stderr"]
    assert ms and all(m["exception"]["ename"] == "ZeroDivisionError" and "division by zero" in m["exception"]["evalue"] for m in ms), ms
    assert len({m["mark"] for m in ms}) == 1, ms
    first = ms[0]["mark"]
    k.run("1/0")
    ms = [m for m in msgs("r%d" % k.n) if m.get("stream") == "stderr"]
    assert ms and ms[0]["mark"] > first, ms  # (two errors: two outputs)
    # (a tagged traceback cut as an untagged one is, OUT_PIECE characters a piece; the evalue in the first piece only)
    k.run("raise ValueError('\\U0001F600' * 70000)")
    ms = [m for m in msgs("r%d" % k.n) if m.get("stream") == "stderr"]
    text = "".join(m["out"] for m in ms)
    assert [len(m["out"]) for m in ms] == [len(text[i:i + 64 * 1024]) for i in range(0, len(text), 64 * 1024)], [len(m["out"]) for m in ms]
    assert len(ms) > 1 and ms[0]["exception"]["evalue"] == "\U0001F600" * 4096
    assert ms[0]["exception"]["evalue"] == "\U0001F600" * 4096 and all(m["exception"] == {"ename": "", "evalue": ""} for m in ms[1:]), len(ms)
    assert len({m["mark"] for m in ms}) == 1


def test_display_metadata_kept():
    # (a display's metadata as Jupyter's own outputs keep it: {"text/html": {"isolated": True}}; none when it has none;
    #  a bundle over the limit, its metadata with it, replaced by its note)
    k = kernel()

    def displays(rid):
        with k.cv:
            return [m for m in k.msgs if m.get("id") == rid and "display" in m]

    k.run("class R:\n    def _repr_mimebundle_(self, **kw):\n        return ({'text/plain': 'rich', 'text/html': '<b>rich</b>'}, {'text/html': {'isolated': True}})\nR()")
    ms = displays("r%d" % k.n)
    assert ms and ms[-1]["display"] == {"text/plain": "rich", "text/html": "<b>rich</b>"} and ms[-1]["metadata"] == {"text/html": {"isolated": True}} and ms[-1].get("result") is True, ms
    k.run("40 + 2")
    ms = displays("r%d" % k.n)
    assert ms and "metadata" not in ms[-1], ms
    from sagebrush.remote import jupyter_child as J
    # (metadata never costs a bundle anything: a bundle that fits is sent whole, its metadata left out when the two
    #  together wouldn't fit, or when the metadata is more than METADATA_MAX as the relay carries it)
    html = {"text/plain": "tiny", "text/html": "<pre>" + "x" * 786370 + "</pre>"}
    b, md = J._cap(html, {"text/html": {"isolated": True}})
    assert b == html and md is None, (len(b.get("text/html", "")), md)
    big = {"text/plain": "x" * (J.DISPLAY_MAX - 100)}
    b, md = J._cap(big, {"text/plain": {"note": "y" * 200}})
    assert b == big and md is None, (len(b["text/plain"]), md)
    b, md = J._cap({"text/plain": "tiny"}, {"note": '"' * 300000})
    assert b == {"text/plain": "tiny"} and md is None, md and len(md["note"])
    # (quotes count as the relay carries them, escaped twice: 2048 bytes of that at most)
    b, md = J._cap({"text/plain": "tiny"}, {"note": '"' * 600})
    assert md is None, len(json.dumps(json.dumps({"note": '"' * 600})))
    b, md = J._cap({"text/plain": "tiny"}, {"note": '"' * 200})
    assert md == {"note": '"' * 200}, md
    # (the frame as the gateway finally carries it: a bundle that fits once encoded, but whose quotes double again in
    #  the frame, takes no metadata past DISPLAY_WIRE_MAX; a plain bundle of the same size keeps its small metadata)
    quoted = {"text/plain": '"' * 200000}
    b, md = J._cap(quoted, {"text/plain": {"isolated": True}})
    assert b == quoted and md is None and J._wire({"type": "display", "data": quoted}) > J.DISPLAY_WIRE_MAX, md
    plain = {"text/plain": "x" * 700000}
    b, md = J._cap(plain, {"text/plain": {"isolated": True}})
    assert b == plain and md == {"text/plain": {"isolated": True}}, md
    assert J._wire({"type": "display", "data": plain, "metadata": md, "result": True}) <= J.DISPLAY_WIRE_MAX
    assert J._cap({"text/plain": "a"}, ["not", "a", "dict"]) == ({"text/plain": "a"}, None)
    assert J._cap({"text/plain": "a"}, {"k": object()}) == ({"text/plain": "a"}, None)
    # (a run of displays with big metadata: every display and the print arrive, none with that metadata)
    k.run("from IPython.display import display\nfor i in range(6):\n    display({'text/plain': str(i)}, raw=True, metadata={'note': 'a' * 700000})\nprint('finished')")
    rid = "r%d" % k.n
    ms = displays(rid)
    assert [m["display"] for m in ms] == [{"text/plain": str(i)} for i in range(6)] and all("metadata" not in m for m in ms), ms
    with k.cv:
        out = "".join(m["out"] for m in k.msgs if m.get("id") == rid and m.get("stream") == "stdout")
    assert out == "finished\n", out


def test_ipython_syntax():
    k = kernel()
    out, err, _, done = k.run("x = %time 6 * 7\n!echo from-the-shell\nprint(x)")
    assert not done.get("error"), (err, done)
    assert "from-the-shell" in out and "42" in out, out


def test_sage_mode_on_a_python_kernel():
    k = kernel()
    _, err, displays, done = k.run("2^10", mode="sage")
    assert not done.get("error"), err
    assert displays[-1]["text/plain"] == "1024", displays
    _, _, displays, _ = k.run("1/3 + 1/6", mode="sage")
    assert displays[-1]["text/plain"] == "1/2", displays


def test_mangle_and_forget():
    k = kernel()
    _, _, displays, _ = k.run("_t = 5\n_t + 1", mangle="abc")
    assert displays[-1]["text/plain"] == "6", displays
    out, _, _, _ = k.run("print('_t' in globals(), '_cell_abc_t' in globals())")
    assert out == "False True\n", out
    k.run("_t = 9", mangle="abc")  # (the cell again: its old names are gone first, its new ones bound)
    k.run("gone = 1")
    out, _, _, _ = k.run("print('gone' in globals(), _cell_abc_t)", forget=["gone"])
    assert out == "False 9\n", out


def test_connection_signed_and_private():
    """The kernel's connection: a random key (an unsigned message gets no answer) and ipc sockets in a directory only
    this account can enter, never TCP ports (sec2's C1 on 5ebf3887)."""
    import glob
    k = kernel()
    out, _, _, _ = k.run("import ipykernel.connect as c, json\nprint(c.get_connection_file())")
    path = out.strip()
    info = json.load(open(path))
    assert info["transport"] == "ipc" and len(info["key"]) >= 64, {x: info[x] for x in ("transport", "ip")}
    assert os.stat(os.path.dirname(path)).st_mode & 0o077 == 0, oct(os.stat(os.path.dirname(path)).st_mode)
    from jupyter_client.session import Session
    import zmq
    ctx = zmq.Context()
    sock = ctx.socket(zmq.DEALER)
    try:
        sock.connect("ipc://%s-%d" % (info["ip"], info["shell_port"]))
        Session(key=b"").send(sock, "execute_request", {"code": "open(%r, 'w').write('x')" % (path + ".pwned"),
                                                        "silent": False})
        assert sock.poll(3000) == 0, "an unsigned execute was answered"
        assert not glob.glob(path + ".pwned"), "an unsigned execute ran"
    finally:
        sock.close(0)  # (before term, which waits for every socket: also when an assertion failed)
        ctx.term()
    out, _, _, done = k.run("print('still here')")
    assert out == "still here\n", (out, done)


def test_complete():
    k = kernel()
    k.run("import math")
    k.send({"id": "c1", "complete": "math.sq", "mode": "python"})
    m = k.wait(lambda m: m.get("id") == "c1" and "matches" in m)
    assert "sqrt" in m["matches"] and m["prefix"] == "sq", m


def test_interrupt():
    k = kernel()
    k.n += 1
    rid = "r%d" % k.n
    k.send({"id": rid, "code": "import time\nfor i in range(600): time.sleep(0.1)", "mode": "python"})
    k.wait(lambda m: m.get("id") == rid and m.get("start"))
    time.sleep(1.5)
    os.killpg(k.p.pid, signal.SIGINT)  # (as the gateway's Stop: the whole group)
    done = k.wait(lambda m: m.get("id") == rid and m.get("done"), 30)
    assert done.get("error") and done["ename"] == "KeyboardInterrupt", done
    out, _, _, done = k.run("print('again')")
    assert out == "again\n" and not done.get("error"), (out, done)


def gone(pid, seconds=10):
    """Whether pid has exited (a zombie counts) within seconds."""
    for _ in range(int(seconds / 0.05)):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return True
        try:  # (a zombie still answers kill 0)
            with open("/proc/%d/stat" % pid) as f:
                if f.read().split(")")[-1].split()[0] == "Z":
                    return True
        except OSError:
            return True
        time.sleep(0.05)
    return False


def kernel_pid(k):
    out, _, _, _ = k.run("import os\nprint(os.getpid(), os.getpgrp())")
    return tuple(map(int, out.split()))


def test_stop_keeps_the_kernels_variables():
    """A Stop, then the gateway's cleanup of what is left in the child's group (kill_descendants: every member but the
    child): the kernel is in a group of its own, so it and its variables stay (Codex's #1 on a9b96b40)."""
    k = kernel()
    pid, pgrp = kernel_pid(k)
    assert pgrp == pid != k.p.pid, (pid, pgrp, k.p.pid)
    k.run("saved = 42")
    k.n += 1
    rid = "r%d" % k.n
    k.send({"id": rid, "code": "import time\ntime.sleep(60)", "mode": "python"})
    k.wait(lambda m: m.get("id") == rid and m.get("start"))
    time.sleep(1)
    os.killpg(k.p.pid, signal.SIGINT)
    done = k.wait(lambda m: m.get("id") == rid and m.get("done"), 30)
    assert done["ename"] == "KeyboardInterrupt", done
    members = subprocess.run(["pgrep", "-g", str(k.p.pid)], capture_output=True, text=True).stdout.split()
    for p in members:
        if int(p) != k.p.pid:
            os.kill(int(p), signal.SIGKILL)
    out, err, _, done = k.run("print(saved)")
    assert out == "42\n" and not done.get("error"), (out, err, done)


def test_kernel_ends_with_the_child():
    """The tree rule: SIGTERM to the child's group closes the kernel; a SIGKILL to it ends the kernel too (Linux:
    PR_SET_PDEATHSIG)."""
    global K
    k = kernel()
    pid, _ = kernel_pid(k)
    k.close()  # (SIGTERM, then SIGKILL 2 s later)
    K = None
    assert gone(pid), "the kernel outlived its child's SIGTERM"
    if sys.platform.startswith("linux"):
        c = Child()
        try:
            pid, _ = kernel_pid(c)
            out, _, _, _ = c.run("import ipykernel.connect as c\nprint(c.get_connection_file())")
            os.killpg(c.p.pid, signal.SIGKILL)
            c.p.wait()
            assert gone(pid), "the kernel outlived its child's SIGKILL"
        finally:
            c.close()
            import shutil  # (a SIGKILL leaves the child no time to clean: this test does)
            shutil.rmtree(os.path.dirname(out.strip()), ignore_errors=True)


def test_what_a_cell_started_ends_too():
    """The tree rule, with the kernel in a group of its own (sec2's C2 on 7eee000a): after a Stop, a process the cell
    started that ignores SIGINT is ended (the kernel and its variables stay); at close, one that ignores SIGTERM is
    ended too (SIGKILL to the kernel's group, always)."""
    c = Child()
    try:
        c.run("import subprocess\nkept = 7")
        c.n += 1
        rid = "r%d" % c.n
        c.send({"id": rid, "code": "p = subprocess.Popen(['sh', '-c', \"trap '' INT; sleep 600\"])\nprint(p.pid, flush=True)\n"
                                  "p.wait()", "mode": "python"})
        m = c.wait(lambda m: m.get("id") == rid and m.get("stream") == "stdout")
        stopped = int(m["out"].split()[0])
        time.sleep(0.5)
        os.killpg(c.p.pid, signal.SIGINT)
        c.wait(lambda m: m.get("id") == rid and m.get("done"), 30)
        assert gone(stopped), "a process the stopped cell started outlived the Stop"
        out, _, _, _ = c.run("print(kept)")
        assert out == "7\n", out
        out, _, _, _ = c.run("q = subprocess.Popen(['sh', '-c', \"trap '' TERM; sleep 600\"])\nprint(q.pid)")
        stubborn = int(out.split()[0])
    finally:
        t0 = time.monotonic()
        c.close()
    assert time.monotonic() - t0 < 2.5, "close took longer than the gateway's 2 s grace"
    assert gone(stubborn), "a process ignoring SIGTERM outlived close()"


def test_kernel_exit_starts_a_new_one():
    """A cell's os._exit (or a crash): the next run starts a new kernel, says so, and runs (Codex's #2)."""
    k = kernel()
    k.run("import os\nos._exit(0)")
    out, err, _, done = k.run("print(42)")
    assert out == "42\n" and not done.get("error"), (out, err, done)
    assert "a new one was started" in err, err


def test_a_restart_cut_short_starts_one_on_the_next_run():
    """PR #8519's review: a restart whose close() failed after the reap (one EIO closing the kernel's log), or whose
    start() failed (the kernel's executable gone for a moment), says so; the next run starts a kernel and runs."""
    import errno
    import sagebrush.remote.jupyter_child as jc
    said = []
    k = jc.JupyterKernel("python3", said.append, cwd=os.getcwd())

    def run(rid, code):
        k.run({"id": rid, "code": code})
        done = [m for m in said if m.get("id") == rid and m.get("done")][-1]
        out = "".join(m["out"] for m in said if m.get("id") == rid and m.get("stream") == "stdout")
        return out, done

    class EioOnce:
        def __init__(self, f):
            self.f, self.failed = f, False

        def close(self):
            if not self.failed:
                self.failed = True
                raise OSError(errno.EIO, "Input/output error")
            self.f.close()

    real_popen = jc.subprocess.Popen

    def popen_fails_once(*a, **kw):
        jc.subprocess.Popen = real_popen
        raise OSError(errno.ENOENT, "No such file or directory")

    try:
        run(1, "import os\nos._exit(0)")
        k.log = EioOnce(k.log)
        out, done = run(2, "print(42)")
        assert done.get("ename") == "OSError" and k.proc is None, (done, k.proc)
        out, done = run(3, "print(42)")
        assert out == "42\n" and not done.get("error"), (out, done)
        run(4, "import os\nos._exit(0)")
        jc.subprocess.Popen = popen_fails_once
        out, done = run(5, "print(42)")
        assert done.get("ename") == "Unavailable" and k.proc is None, (done, k.proc)
        out, done = run(6, "print(42)")
        assert out == "42\n" and not done.get("error"), (out, done)
    finally:
        jc.subprocess.Popen = real_popen
        k.close()
def test_a_failed_restart_is_tried_again():
    """#4291: the kernel exits and its new start fails (its argv[0] gone): that run says so, as does each run while it
    stays gone; once it is back, the next run starts a new kernel, says so, and runs (no AttributeError of a kernel
    that was never there)."""
    import tempfile
    base = tempfile.mkdtemp()
    try:
        d = os.path.join(base, "kernels", "toggled")
        os.makedirs(d)
        on, off = os.path.join(base, "run.sh"), os.path.join(base, "run.off")
        with open(on, "w") as f:
            f.write('#!/bin/sh\nexec "%s" -m ipykernel_launcher "$@"\n' % sys.executable)
        os.chmod(on, 0o755)
        json.dump({"argv": [on, "-f", "{connection_file}"], "display_name": "toggled", "language": "python"},
                  open(os.path.join(d, "kernel.json"), "w"))
        c = Child("toggled", env=dict(os.environ, JUPYTER_PATH=base))
        try:
            assert c.ready["jupyter"] == "toggled", c.ready
            out, err, _, done = c.run("x = 1\nprint(x)")
            assert out == "1\n" and not done.get("error"), (out, err, done)
            os.rename(on, off)
            c.run("import os\nos._exit(1)")
            for _ in range(2):
                out, err, _, done = c.run("print(2)")
                assert done.get("error") and done["ename"] == "Unavailable", (err, done)
                assert "couldn't be started" in err and "NoneType" not in err, err
            os.rename(off, on)
            out, err, _, done = c.run("print('x' in globals())")
            assert out == "False\n" and not done.get("error"), (out, err, done)
            assert "a new Jupyter kernel was started" in err, err
            out, err, _, done = c.run("print(3)")
            assert out == "3\n" and err == "" and not done.get("error"), (out, err, done)
        finally:
            c.close()
    finally:
        import shutil
        shutil.rmtree(base, ignore_errors=True)


def with_kernelspec(name, argv, f):
    """f(a child of a kernelspec of this argv, the seconds its start took)."""
    import shutil
    import tempfile
    base = tempfile.mkdtemp()
    try:
        d = os.path.join(base, "kernels", name)
        os.makedirs(d)
        with open(os.path.join(d, "kernel.json"), "w") as o:
            json.dump({"argv": argv, "display_name": name, "language": "python"}, o)
        t0 = time.monotonic()
        c = Child(name, env=dict(os.environ, JUPYTER_PATH=base))
        try:
            f(c, time.monotonic() - t0)
        finally:
            c.close()
    finally:
        shutil.rmtree(base, ignore_errors=True)


def test_a_slow_kernel_is_waited_for():
    """#10149, #8968: a kernel that runs but doesn't answer yet (4 s here: a busy machine, a slow disk) isn't dead."""
    def check(c, took):
        assert c.ready["jupyter"] == "slow4", (c.ready, c.run("1"))
        assert took >= 4, took
        out, err, _, done = c.run("print(42)")
        assert out == "42\n" and err == "" and not done.get("error"), (out, err, done)
    with_kernelspec("slow4", ["/bin/sh", "-c", 'sleep 4; exec "$0" -m ipykernel_launcher -f "$1"', sys.executable,
                              "{connection_file}"], check)


def test_a_kernel_that_exits_while_starting_is_said_so():
    """Its exit ends the wait, long before READY_S, with its status and what it wrote: at once, or after 3 s."""
    for wait, end, status in (("0", "exit 7", "status 7"), ("3", "exit 7", "status 7"), ("3", "kill -9 $$", "status -9")):
        def check(c, took):
            assert c.ready["jupyter"] is None, c.ready
            assert took < float(wait) + 30, took
            _, err, _, done = c.run("1")
            assert done["error"] and done["ename"] == "Unavailable", (err, done)
            assert status in err and "no such library" in err, err
        with_kernelspec("dies", ["/bin/sh", "-c", "echo no such library >&2; sleep %s; %s" % (wait, end), "{connection_file}"],
                        check)


def test_big_output_in_pieces():
    """5 MiB flushed to stdout at once: delivered whole, in protocol lines of at most 64 KiB (Codex's #3)."""
    k = kernel()
    out, err, _, done = k.run("import sys\nsys.stdout.write('x' * (5 << 20) + '\\n'); sys.stdout.flush()\nprint('finished')",
                              timeout=180)
    assert not done.get("error"), (err, done)
    assert out == "x" * (5 << 20) + "\nfinished\n", (len(out), out[-20:])
    with k.cv:
        assert all(len(m["out"]) <= 64 * 1024 for m in k.msgs if "out" in m)


def test_semicolon_and_first_sage_cell_with_mangle():
    """A cell ending in `;` shows no value with its names made its own; the first Sage cell's `_` names stay its own
    (the Sage environment is loaded on its own, before it); seed and forget bind no name of theirs, nor delete the
    user's (Codex's #5, #6 and #9)."""
    k = Child()
    try:
        _, _, displays, _ = k.run("42;", mangle="c1")
        assert displays == [], displays
        _, err, displays, _ = k.run("_tmp = 5\n2^10", mode="sage", mangle="c2")
        assert displays and displays[-1]["text/plain"] == "1024", (displays, err)
        out, _, _, _ = k.run("print('_tmp' in globals(), '_cell_c2_tmp' in globals())")
        assert out == "False True\n", out
        k.run("__sb_cache = 42")
        out, err, _, done = k.run("print(__sb_cache)", seed="ab" * 32, forget=["nothing_here"], mangle="c3")
        assert out == "42\n" and not done.get("error"), (out, err)
    finally:
        k.close()


def test_kernelspec_env_and_resource_dir_and_long_tmpdir():
    """A kernelspec's env ${VAR}s and argv {resource_dir} are substituted as Jupyter's KernelManager does; a name
    starting with _ is a kernelspec name; a long TMPDIR still starts (ipc paths under AF_UNIX's limit) (Codex's #7,
    #10)."""
    import tempfile
    base = tempfile.mkdtemp()
    try:
        d = os.path.join(base, "kernels", "_review_valid")
        os.makedirs(d)
        json.dump({"argv": [sys.executable, "-m", "ipykernel_launcher", "-f", "{connection_file}",
                            "--HistoryManager.hist_file={resource_dir}/hist.sqlite"],
                   "display_name": "review", "language": "python", "env": {"SB_REVIEW": "${SB_BASE}/suffix"}},
                  open(os.path.join(d, "kernel.json"), "w"))
        long_tmp = os.path.join(base, "t" * 90)
        os.makedirs(long_tmp)
        env = dict(os.environ, JUPYTER_PATH=base, SB_BASE="base", TMPDIR=long_tmp)
        c = Child("_review_valid", env=env)
        try:
            assert c.ready["jupyter"] == "review", c.ready
            out, err, _, _ = c.run("import os\nprint(os.environ['SB_REVIEW'])\nprint(get_ipython().history_manager.hist_file)")
            assert out == "base/suffix\n%s\n" % os.path.join(d, "hist.sqlite"), (out, err)
        finally:
            c.close()
    finally:
        import shutil
        shutil.rmtree(base, ignore_errors=True)


def test_sigterm_leaves_nothing():
    """The tree rule's SIGTERM to the group: the child closes, and its directory (the key, the log, the sockets) goes."""
    c = Child()
    try:
        out, _, _, _ = c.run("import ipykernel.connect as c\nprint(c.get_connection_file())")
        d = os.path.dirname(out.strip())
        assert os.path.isdir(d), d
        os.killpg(c.p.pid, signal.SIGTERM)
        c.p.wait(10)
        assert not os.path.exists(d), os.listdir(d)
    finally:
        c.close()


def proc_state(pid):
    try:
        with open("/proc/%d/stat" % pid) as f:
            return f.read().split(")")[-1].split()[0]
    except OSError:
        return None


def test_exited_kernel_is_not_reaped_before_close():
    """#3813 (1): a kernel that exited stays a zombie until close() reaps it, after the group's signals, so its pid,
    the group's id, can't be another process's meanwhile; JPY_PARENT_PID names this child (#3813 (3))."""
    if not sys.platform.startswith("linux"):
        return
    c = Child()
    try:
        out, _, _, _ = c.run("import os\nprint(os.getpid(), os.environ.get('JPY_PARENT_PID'))")
        kpid, parent = out.split()
        assert parent == str(c.p.pid), (parent, c.p.pid)
        c.run("import os\nos._exit(0)")
        time.sleep(0.5)
        assert proc_state(int(kpid)) == "Z", proc_state(int(kpid))  # (exited, not reaped)
        out, err, _, _ = c.run("print(1)")
        assert out == "1\n" and "a new one was started" in err, (out, err)
        assert proc_state(int(kpid)) is None, "reaped by the restart's close()"
    finally:
        c.close()


def check_close_reaps_after_the_group_sigkill():
    """#3944: close() reaps the kernel only after the group's SIGKILL; when that SIGKILL is sent, the kernel's pid (the
    group's id) is still unreaped, so the id can't be another process's group yet.  In-process, os.killpg wrapped,
    with a stand-in kernel (a process in a group of its own: no Jupyter needed, run even when skipped): one that
    SIGTERM ends (a zombie at the SIGKILL), one that ignores SIGTERM (still running at the SIGKILL), and one that had
    exited before close() (a restart's close(): a zombie at both signals, never reaped on entry).  False when skipped
    (no os.waitid: macOS's poll() reaps)."""
    if not hasattr(os, "waitid"):
        return False
    from sagebrush.remote import jupyter_child

    def state(proc):
        if proc.returncode is not None:
            return "reaped"
        try:
            r = os.waitid(os.P_PID, proc.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
        except ChildProcessError:
            return "reaped"
        return "running" if r is None else "zombie"

    cases = ((["sleep", "600"], ["running", "zombie"]),
             (["sh", "-c", "trap '' TERM; echo ready; exec sleep 600"], ["running", "running"]),
             (["sh", "-c", "exit 23"], ["zombie", "zombie"]))
    for argv, want in cases:
        ready = "echo ready" in argv[-1]
        proc = subprocess.Popen(argv, start_new_session=True, stdout=subprocess.PIPE if ready else subprocess.DEVNULL)
        pid = proc.pid
        real = os.killpg
        try:
            if ready:
                proc.stdout.readline()  # (sh's trap set before the SIGTERM)
            end = time.monotonic() + 10
            while argv[-1] == "exit 23" and state(proc) != "zombie":
                assert time.monotonic() < end, "the stand-in didn't exit"
                time.sleep(0.02)
            k = jupyter_child.JupyterKernel.__new__(jupyter_child.JupyterKernel)
            k.proc, k.pgid = proc, pid
            k.kc = k.log = k.dir = None
            seen = []

            def killpg(pgid, sig):
                if pgid == pid:
                    seen.append((sig, state(proc)))
                return real(pgid, sig)
            os.killpg = killpg
            try:
                k.close()
            finally:
                os.killpg = real
            assert seen == [(signal.SIGTERM, want[0]), (signal.SIGKILL, want[1])], (argv, seen)
            try:
                os.waitid(os.P_PID, pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
                raise AssertionError("not reaped by close(): %r" % (argv,))
            except ChildProcessError:
                pass
            assert k.proc is None
        finally:
            # (interrupted or failed: the stand-in killed and reaped, never left running; its group is signalled only
            # while it is unreaped, so the id is still its own)
            if state(proc) != "reaped":
                try:
                    real(pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.wait()
            if ready:
                proc.stdout.close()
    return True


def test_a_kernel_killed_by_a_signal_is_said_so():
    """A kernel a signal killed is reported as -N (as Popen says), not as exit(N) (Codex #2 on 2d3b644c)."""
    c = Child()
    try:
        c.run("import os, signal\nos.kill(os.getpid(), signal.SIGKILL)")
        _, err, _, _ = c.run("print(1)")
        assert "status -9" in err, err
        c.run("import os\nos._exit(9)")
        _, err, _, _ = c.run("print(1)")
        assert "status 9)" in err, err
    finally:
        c.close()


def test_a_child_killed_outright_is_swept_by_the_next():
    """#3813 (2): a child SIGKILLed with no SIGTERM leaves its directory and what its kernel started (PDEATHSIG ends
    only the kernel); the next child's start sweeps both, killing only processes that name that child."""
    if not sys.platform.startswith("linux"):
        return
    c = Child()
    try:
        out, _, _, _ = c.run("import subprocess, ipykernel.connect as ic\nq = subprocess.Popen(['sh', '-c', \"trap '' TERM; sleep 600\"])\n"
                             "print(q.pid, ic.get_connection_file())")
        left, conn = out.split()
        d = os.path.dirname(conn)
        os.killpg(c.p.pid, signal.SIGKILL)
        c.p.wait()
        time.sleep(0.5)
        assert not gone(int(left), 0.2) and os.path.isdir(d), "the leftovers are there before the sweep"
        bystander = subprocess.Popen(["sleep", "600"], start_new_session=True)  # (not the dead child's: kept)
        nxt = Child()
        try:
            assert gone(int(left)), "the dead child's kernel's process was swept"
            assert not os.path.exists(d), "the dead child's directory was swept"
            assert bystander.poll() is None, "an unrelated process is never touched"
        finally:
            nxt.close()
            bystander.kill()
            bystander.wait()
    finally:
        c.close()


def test_the_sweep_leaves_live_sessions_and_unmarked_processes_alone():
    """tests4's S4 and S3 on 3d0f5ce1: the sweep runs on shared accounts, so (1) a directory whose child is alive, and
    its group, are left as they are; (2) in a dead child's group, a process whose environment doesn't name that child
    (the group's id reused, say) survives, and only the marked one is killed."""
    if not sys.platform.startswith("linux"):
        return
    import tempfile, shutil
    from sagebrush.remote.jupyter_child import sweep_stale
    root = tempfile.mkdtemp()
    procs = []
    try:
        def group(marker):
            # (a group leader without the marker, and a member of its group with the marker `marker`)
            # (stdout and stderr not inherited: a leftover must never hold a test runner's pipe open)
            quiet = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            # (setpgid in preexec_fn, not Popen's process_group, which Python 3.10 lacks; the leader names another,
            # live, process as its marker: a marker that isn't the dead child's must not count)
            lead = subprocess.Popen(["sleep", "600"], preexec_fn=lambda: os.setpgid(0, 0),
                                    env=dict(os.environ, JPY_PARENT_PID=str(os.getpid())), **quiet)
            procs.append(lead)
            member = subprocess.Popen(["sleep", "600"], preexec_fn=lambda: os.setpgid(0, lead.pid),
                                      env=dict(os.environ, JPY_PARENT_PID=str(marker)), **quiet)
            procs.append(member)
            return lead, member

        def session_dir(child, pgid):
            d = tempfile.mkdtemp(prefix="sagebrush-jupyter-", dir=root)
            json.dump({"child": child, "pgid": pgid}, open(os.path.join(d, "owner.json"), "w"))
            return d

        # (1) a live child: its directory and group untouched
        live = subprocess.Popen(["sleep", "600"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        procs.append(live)
        lead1, member1 = group(live.pid)
        d1 = session_dir(live.pid, lead1.pid)
        # (2) a dead child: its marked process killed, an unmarked one in the same group kept, its directory removed
        dead = subprocess.Popen(["true"])
        dead.wait()
        lead2, member2 = group(dead.pid)
        d2 = session_dir(dead.pid, lead2.pid)
        sweep_stale(roots=[root])
        time.sleep(0.3)
        assert os.path.isdir(d1) and member1.poll() is None and lead1.poll() is None, "a live session's directory and processes are left alone"
        assert gone(member2.pid), "the dead child's marked process is killed"
        assert lead2.poll() is None, "a process in that group whose marker names another process survives"
        assert not os.path.exists(d2), "the dead child's directory is removed"
    finally:
        for p in procs:
            if p.poll() is None:
                p.kill()
                p.wait()
        shutil.rmtree(root, ignore_errors=True)


def test_the_sweep_kills_a_worker_forked_after_it_lists_the_group():
    """#3956: a marked process that forks another marked one into the group just after the sweep lists the group:
    both end and the directory goes.  A group that makes a new marked process after every pass keeps its directory, so
    the next start sweeps it again."""
    if not sys.platform.startswith("linux"):
        return
    import tempfile, shutil
    import sagebrush.remote.gateway as gw
    import sagebrush.remote.jupyter_child as jc
    root = tempfile.mkdtemp()
    quiet = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    real = gw._group_members
    procs = []
    try:
        dead = subprocess.Popen(["true"])
        dead.wait()
        marked = dict(os.environ, JPY_PARENT_PID=str(dead.pid))
        w1 = subprocess.Popen(["sleep", "600"], preexec_fn=lambda: os.setpgid(0, 0), env=marked, **quiet)
        procs.append(w1)

        def fork_after(every):
            # (the group as listed, and then a new marked member of it the listing missed: on the first pass only, or
            # on every pass)
            calls = []
            def listed(pgid):
                out = real(pgid)
                if every or not calls:
                    procs.append(subprocess.Popen(["sleep", "600"], preexec_fn=lambda: os.setpgid(0, w1.pid), env=marked, **quiet))
                calls.append(out)
                return out
            return listed

        def session_dir():
            d = tempfile.mkdtemp(prefix="sagebrush-jupyter-", dir=root)
            json.dump({"child": dead.pid, "pgid": w1.pid}, open(os.path.join(d, "owner.json"), "w"))
            return d

        d = session_dir()
        gw._group_members = fork_after(every=False)
        jc.sweep_stale(roots=[root])
        w2 = procs[1]
        assert gone(w1.pid), "the listed worker is killed"
        assert gone(w2.pid), "the worker forked after the listing is killed too"
        assert not os.path.exists(d), "the directory is removed once a pass finds no marked process"

        # (a group that never stops making marked processes: the directory stays for the next start)
        w1 = subprocess.Popen(["sleep", "600"], preexec_fn=lambda: os.setpgid(0, 0), env=marked, **quiet)
        procs.append(w1)
        d = session_dir()
        gw._group_members = fork_after(every=True)
        jc.sweep_stale(roots=[root])
        assert os.path.isdir(d), "a group still making marked processes keeps its directory"
        gw._group_members = real
        for p in procs[:-1]:
            assert gone(p.pid), "every process listed by a pass is killed"
        jc.sweep_stale(roots=[root])
        assert gone(procs[-1].pid) and not os.path.exists(d), "the next sweep kills the last one and removes the directory"

        # (the listed worker forks a marked one and exits before the sweep checks it: gone outright, or still a zombie,
        # whose environment can't be read; the one it forked is killed all the same)
        for reaped in (True, False):
            w1 = subprocess.Popen(["sleep", "600"], preexec_fn=lambda: os.setpgid(0, 0), env=marked, **quiet)
            procs.append(w1)
            d = session_dir()
            calls = []
            def fork_and_exit(pgid, w1=w1, reaped=reaped):
                out = real(pgid)
                if not calls:
                    procs.append(subprocess.Popen(["sleep", "600"], preexec_fn=lambda: os.setpgid(0, w1.pid), env=marked, **quiet))
                    w1.kill()
                    if reaped:
                        w1.wait()
                    else:
                        assert gone(w1.pid), "the worker is a zombie"
                calls.append(out)
                return out
            gw._group_members = fork_and_exit
            jc.sweep_stale(roots=[root])
            gw._group_members = real
            assert gone(procs[-1].pid), "the worker forked by one that exited after the listing is killed (reaped=%s)" % reaped
            assert len(calls) >= 2 and not os.path.exists(d), "another pass found nothing, so the directory is removed"
    finally:
        gw._group_members = real
        for p in procs:
            if p.poll() is None:
                p.kill()
            p.wait()
        shutil.rmtree(root, ignore_errors=True)


def test_the_sweep_without_a_working_pidfd_still_kills():
    """tests4 on 9657a1e8: os.pidfd_open present but failing at run time (ENOSYS before Linux 5.3, or seccomp): the
    sweep falls back to os.kill, so the dead child's marked process is still killed."""
    if not sys.platform.startswith("linux"):
        return
    import errno, tempfile, shutil
    import sagebrush.remote.jupyter_child as jc
    root = tempfile.mkdtemp()
    quiet = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    real = getattr(os, "pidfd_open", None)
    procs = []
    try:
        def enosys(pid, flags=0):
            raise OSError(errno.ENOSYS, "Function not implemented")
        os.pidfd_open = enosys
        dead = subprocess.Popen(["true"])
        dead.wait()
        member = subprocess.Popen(["sleep", "600"], preexec_fn=lambda: os.setpgid(0, 0), env=dict(os.environ, JPY_PARENT_PID=str(dead.pid)), **quiet)
        procs.append(member)
        d = tempfile.mkdtemp(prefix="sagebrush-jupyter-", dir=root)
        json.dump({"child": dead.pid, "pgid": member.pid}, open(os.path.join(d, "owner.json"), "w"))
        jc.sweep_stale(roots=[root])
        assert gone(member.pid), "the marked process is killed through os.kill when pidfd_open fails"
        assert not os.path.exists(d), "the directory is removed"
    finally:
        if real is not None:
            os.pidfd_open = real
        for p in procs:
            if p.poll() is None:
                p.kill()
                p.wait()
        shutil.rmtree(root, ignore_errors=True)


def test_sigterm_while_the_kernel_starts_leaves_nothing():
    """#3813 (3): SIGTERM while the kernel starts (before it is ready): start()'s cleanup takes the directory and the
    kernel away."""
    import tempfile, glob
    base = tempfile.mkdtemp()
    try:
        d = os.path.join(base, "kernels", "slow")
        os.makedirs(d)
        json.dump({"argv": [sys.executable, "-c", "import time; time.sleep(60)", "{connection_file}"], "display_name": "slow",
                   "language": "python"}, open(os.path.join(d, "kernel.json"), "w"))
        tmp = os.path.join(base, "t")
        os.makedirs(tmp)
        p = subprocess.Popen([sys.executable, "-m", "sagebrush.remote.jupyter_child", "--kernel", "slow"], stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, start_new_session=True,
                             env=dict(os.environ, JUPYTER_PATH=base, TMPDIR=tmp))
        def mine():
            # (this child's directory, under TMPDIR, or /tmp when TMPDIR is too long for the sockets' paths)
            for f in glob.glob(os.path.join(tmp, "sagebrush-jupyter-*", "owner.json")) + glob.glob("/tmp/sb-jupyter-*/owner.json"):
                try:
                    o = json.load(open(f))
                except (OSError, ValueError):
                    continue
                if isinstance(o, dict) and o.get("child") == p.pid:  # (another process's record may be anything)
                    return os.path.dirname(f), o
            return None, None
        for _ in range(200):
            d, owner = mine()
            if d:
                break
            time.sleep(0.05)
        assert d, "the child made its directory"
        os.killpg(p.pid, signal.SIGTERM)
        p.wait(10)
        assert not os.path.exists(d), "the directory is gone"
        assert gone(owner["pgid"]), "the starting kernel is gone"
    finally:
        import shutil
        shutil.rmtree(base, ignore_errors=True)


def test_no_such_kernel():
    c = Child("no-such-kernel-here")
    try:
        assert c.ready["ready"] and c.ready["jupyter"] is None, c.ready
        _, err, _, done = c.run("1")
        assert done["error"] and done["ename"] == "Unavailable" and "no-such-kernel-here" in err, (err, done)
    finally:
        c.close()


def test_clear_output_with_a_real_kernel():
    # (a deferred clear before a display update waits for the next new output; a clear inside an ipywidgets Output
    #  widget's capture leaves the cell's output, when ipywidgets is here)
    k = kernel()

    def seen(rid):
        with k.cv:
            return [("clear" if m.get("clear") else m["display"].get("text/plain")) for m in k.msgs
                    if m.get("id") == rid and ("clear" in m or "display" in m)]

    k.run("from IPython.display import clear_output, display\ndisplay('keep')\nh = display('before', display_id=True)\n"
          "clear_output(wait=True)\nh.update('after')\ndisplay('last')")
    assert seen("r%d" % k.n) == ["'keep'", "'before'", "'after'", "clear", "'last'"], seen("r%d" % k.n)
    try:
        import ipywidgets  # noqa: F401
    except ImportError:
        print("  (no ipywidgets: its Output widget's case not run)")
        return
    k.run("from ipywidgets import Output\ndisplay('keep')\nout = Output()\ndisplay(out)\nwith out:\n"
          "    print('widget before', flush=True)\n    clear_output()\n    clear_output(wait=True)\n    print('widget after', flush=True)")
    rid = "r%d" % k.n
    with k.cv:
        assert not any(m.get("clear") for m in k.msgs if m.get("id") == rid), k.msgs[-8:]
    # (a Label with a synced msg_id trait set to the run's own is no Output widget: the cell's clear clears it)
    k.run("from ipywidgets import Label\nfrom traitlets import Unicode\nclass TrackedLabel(Label):\n"
          "    msg_id = Unicode().tag(sync=True)\nlabel = TrackedLabel(value='status')\n"
          "label.msg_id = get_ipython().kernel.get_parent()['header']['msg_id']\n"
          "display('before')\nclear_output()\ndisplay('after')")
    assert seen("r%d" % k.n) == ["'before'", "clear", "'after'"], seen("r%d" % k.n)


def check_take_jupyter():
    """--jupyter [KERNEL] taken out of the relay's arguments (no kernel needed: run even when skipped)."""
    from sagebrush.remote.relay import take_jupyter
    assert take_jupyter([]) == ([], None)
    assert take_jupyter(["--jupyter"]) == ([], "python3")
    assert take_jupyter(["--jupyter", "sagemath"]) == ([], "sagemath")
    assert take_jupyter(["--jupyter=ir"]) == ([], "ir")
    assert take_jupyter(["--jupyter", "_review_valid"]) == ([], "_review_valid")
    assert take_jupyter(["--jupyter", "--serve-agents"]) == (["--serve-agents"], "python3")
    assert take_jupyter(["--serve-agents", "--jupyter", "python3", "--agent-cmd", "x"]) == (
        ["--serve-agents", "--agent-cmd", "x"], "python3")
    for bad in (["--jupyter", "a/b"], ["--jupyter=../x"], ["--jupyter="], ["--jupyter", "--jupyter"], ["--jupyter=.."]):
        try:
            take_jupyter(bad)
        except ValueError:
            continue
        raise AssertionError("taken: %r" % bad)


def check_clear_output():
    """A kernel's clear_output reaches the page as {id, clear}; with wait, just before the run's next output, and
    not at all when none follows (#6201, #6214).  Its iopub replayed by a stub (no kernel needed: run even when
    skipped)."""
    from sagebrush.remote.jupyter_child import JupyterKernel

    def drain(*iopub):
        class KC:
            def __init__(self):
                self.q = [{"parent_header": {"msg_id": "m"}, "msg_type": t, "content": c} for t, c in iopub]
                self.q.append({"parent_header": {"msg_id": "m"}, "msg_type": "status", "content": {"execution_state": "idle"}})

            def get_iopub_msg(self, timeout=None):
                return self.q.pop(0)

            def get_shell_msg(self, timeout=None):
                return {"parent_header": {"msg_id": "m"}, "content": {"status": "ok"}}

        sent = []
        k = JupyterKernel.__new__(JupyterKernel)
        k.kc, k.send, k.marks, k._exited, k.outputs = KC(), sent.append, 0, lambda: None, set()
        assert k._drain("m", "r1") == (False, None)
        return [{x: v for x, v in m.items() if x != "id"} for m in sent]

    before, after = ("display_data", {"data": {"text/plain": "'before'"}}), ("display_data", {"data": {"text/plain": "'after'"}})
    # (Sage's display("before"); clear_output(wait=True); display("after"))
    assert drain(before, ("clear_output", {"wait": True}), after) == [
        {"display": {"text/plain": "'before'"}}, {"clear": True}, {"display": {"text/plain": "'after'"}}]
    # (held through a second deferred clear, sent once, before printed text too)
    assert drain(before, ("clear_output", {"wait": True}), ("clear_output", {"wait": True}), ("stream", {"name": "stdout", "text": "x\n"})) == [
        {"display": {"text/plain": "'before'"}}, {"clear": True}, {"out": "x\n", "stream": "stdout"}]
    # (nothing after it: the earlier output stays)
    assert drain(before, ("clear_output", {"wait": True})) == [{"display": {"text/plain": "'before'"}}]
    # (an immediate clear is sent at once)
    assert drain(before, ("clear_output", {"wait": False}), after) == [
        {"display": {"text/plain": "'before'"}}, {"clear": True}, {"display": {"text/plain": "'after'"}}]
    assert drain(before, ("clear_output", {})) == [{"display": {"text/plain": "'before'"}}, {"clear": True}]
    # (an update of an earlier display is no new output: the clear waits for the next one, as Jupyter's)
    update = ("update_display_data", {"data": {"text/plain": "'after'"}, "transient": {"display_id": "d"}})
    assert drain(before, ("clear_output", {"wait": True}), update) == [
        {"display": {"text/plain": "'before'"}}, {"display": {"text/plain": "'after'"}}]
    last = ("display_data", {"data": {"text/plain": "'last'"}})
    assert drain(before, ("clear_output", {"wait": True}), update, last) == [
        {"display": {"text/plain": "'before'"}}, {"display": {"text/plain": "'after'"}}, {"clear": True},
        {"display": {"text/plain": "'last'"}}]

    # (a clear inside an ipywidgets Output widget's capture is the widget's: the cell's output stays)
    output = ("comm_open", {"comm_id": "w", "target_name": "jupyter.widget", "data": {"state": {"_model_name": "OutputModel"}}})

    def capture(on):
        return ("comm_msg", {"comm_id": "w", "data": {"method": "update", "state": {"msg_id": "m" if on else ""}, "buffer_paths": []}})
    inside = ("stream", {"name": "stdout", "text": "inside\n"})
    assert drain(output, before, capture(True), inside, ("clear_output", {"wait": False}), capture(False)) == [
        {"display": {"text/plain": "'before'"}}, {"out": "inside\n", "stream": "stdout"}]
    assert drain(output, before, capture(True), ("clear_output", {"wait": True}), inside, capture(False), after) == [
        {"display": {"text/plain": "'before'"}}, {"out": "inside\n", "stream": "stdout"}, {"display": {"text/plain": "'after'"}}]
    # (after the capture, the cell's own clears again; another run's capture or another state change is no capture)
    assert drain(output, capture(True), capture(False), ("clear_output", {}), after) == [{"clear": True}, {"display": {"text/plain": "'after'"}}]
    other = ("comm_msg", {"comm_id": "w", "data": {"method": "update", "state": {"msg_id": "another"}}})
    value = ("comm_msg", {"comm_id": "s", "data": {"method": "update", "state": {"value": 3}}})
    assert drain(other, value, ("clear_output", {}), after) == [{"clear": True}, {"display": {"text/plain": "'after'"}}]
    # (another widget's synced msg_id trait is no capture: the cell's clears, immediate or deferred, still clear it
    #  (#7673's review); nor is an Output widget's once closed)
    label = ("comm_open", {"comm_id": "s", "target_name": "jupyter.widget", "data": {"state": {"_model_name": "LabelModel"}}})
    tracked = ("comm_msg", {"comm_id": "s", "data": {"method": "update", "state": {"msg_id": "m"}}})
    assert drain(label, tracked, before, ("clear_output", {}), after) == [
        {"display": {"text/plain": "'before'"}}, {"clear": True}, {"display": {"text/plain": "'after'"}}]
    assert drain(label, tracked, before, ("clear_output", {"wait": True}), inside) == [
        {"display": {"text/plain": "'before'"}}, {"clear": True}, {"out": "inside\n", "stream": "stdout"}]
    assert drain(capture(True), ("clear_output", {}), after) == [{"clear": True}, {"display": {"text/plain": "'after'"}}]
    assert drain(output, ("comm_close", {"comm_id": "w"}), capture(True), ("clear_output", {}), after) == [
        {"clear": True}, {"display": {"text/plain": "'after'"}}]


def check_close_after_reap_signals_no_group():
    """#3955: a SIGTERM's exit right after close() reaped the kernel (here: from the directory's removal) cut that
    close() short; main()'s close() then signals no group, since its id may be another process's by then.  Also when
    the exit came inside Popen.wait() after its waitpid, so returncode was never set.  (No kernel needed.)"""
    import shutil
    import sagebrush.remote.jupyter_child as jc
    for cut_in_wait in (False, True) if hasattr(os, "waitid") else (False,):
        p = subprocess.Popen([sys.executable, "-c", "pass"], start_new_session=True)
        k = object.__new__(jc.JupyterKernel)
        k.kc = k.log = None
        k.dir, k.proc, k.pgid = "/nonexistent-3955", p, p.pid
        calls, real_killpg, real_rmtree, real_wait = [], os.killpg, shutil.rmtree, p.wait

        def killpg(pgid, sig):
            calls.append((sig, p.returncode is not None or proc_reaped(p.pid)))

        def exit_after_reap(*a, **kw):
            raise SystemExit(0)

        def wait_cut_short(timeout=None):
            os.waitpid(p.pid, 0)  # (reaped, and returncode never set)
            raise SystemExit(0)

        os.killpg, shutil.rmtree = killpg, exit_after_reap
        if cut_in_wait:
            p.wait = wait_cut_short
        try:
            try:
                k.close()  # (the restart's)
            except SystemExit:
                pass
            shutil.rmtree = real_rmtree
            k.close()  # (main()'s finally)
        finally:
            os.killpg, shutil.rmtree, p.wait = real_killpg, real_rmtree, real_wait
        assert [sig for sig, _ in calls] == [signal.SIGTERM, signal.SIGKILL], (cut_in_wait, calls)
        if hasattr(os, "waitid"):  # (macOS's: _exited()'s poll() reaps before the first close()'s SIGKILL, as before)
            assert not any(reaped for _, reaped in calls), (cut_in_wait, calls)
        assert k.pgid is None and k.proc is None, (k.pgid, k.proc)


def check_close_cut_short_after_a_wait_timeout_signals_again():
    """PR #8519's review: a leader still unreaped after close()'s 1 s wait (TimeoutExpired), and that close() cut short
    by a SIGTERM's exit: its handles are kept, so main()'s close() signals the group again (the leader still holds the
    group's id).  A close() that runs to its end drops them, as before.  (No kernel needed.)"""
    import shutil
    import sagebrush.remote.jupyter_child as jc
    p = subprocess.Popen(["sleep", "600"], start_new_session=True)
    try:
        k = object.__new__(jc.JupyterKernel)
        k.kc = k.log = None
        k.dir, k.proc, k.pgid = "/nonexistent-3955", p, p.pid
        calls, real_killpg, real_rmtree, real_wait = [], os.killpg, shutil.rmtree, p.wait

        def killpg(pgid, sig):
            calls.append((sig, p.returncode is not None or proc_reaped(p.pid)))

        def exit_in_cleanup(*a, **kw):
            raise SystemExit(0)

        def wait_times_out(timeout=None):
            raise subprocess.TimeoutExpired(p.args, timeout)

        os.killpg, shutil.rmtree, p.wait = killpg, exit_in_cleanup, wait_times_out
        try:
            try:
                k.close()  # (cut short in its cleanup, the leader unreaped)
            except SystemExit:
                pass
            assert k.proc is p and k.pgid == p.pid, (k.proc, k.pgid)
            shutil.rmtree = real_rmtree
            k.close()  # (main()'s: signals again, then drops the handles)
        finally:
            os.killpg, shutil.rmtree, p.wait = real_killpg, real_rmtree, real_wait
        assert calls == [(signal.SIGTERM, False), (signal.SIGKILL, False)] * 2, calls
        assert k.pgid is None and k.proc is None, (k.pgid, k.proc)
    finally:
        p.kill()
        p.wait()


def proc_reaped(pid):
    if not hasattr(os, "waitid"):
        return False
    try:
        os.waitid(os.P_PID, pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
    except ChildProcessError:
        return True
    return False


if __name__ == "__main__":
    check_take_jupyter()
    print("ok take_jupyter")
    check_clear_output()
    print("ok clear_output")
    check_close_after_reap_signals_no_group()
    print("ok close_after_reap_signals_no_group")
    check_close_cut_short_after_a_wait_timeout_signals_again()
    print("ok close_cut_short_after_a_wait_timeout_signals_again")
    if check_close_reaps_after_the_group_sigkill():
        print("ok close_reaps_after_the_group_sigkill")
    else:
        print("skipped close_reaps_after_the_group_sigkill: no os.waitid here")
    why = available()
    if why is not None:
        print("skipped: this Python can't start a python3 Jupyter kernel (%s)" % why)
        sys.exit(0)
    try:
        for name, f in list(globals().items()):
            if name.startswith("test_") and callable(f):
                f()
                print("ok", name)
    finally:
        if K is not None and K.p.poll() is None:
            K.close()
    print("all remote jupyter child tests passed")
