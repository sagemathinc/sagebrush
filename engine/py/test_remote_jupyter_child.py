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
    def __init__(self, kernel="python3"):
        self.p = subprocess.Popen([sys.executable, "-m", "sagebrush.remote.jupyter_child", "--kernel", kernel],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  start_new_session=True)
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


def test_kernel_in_the_childs_group():
    global K
    k = kernel()
    out, _, _, _ = k.run("import os\nprint(os.getpid(), os.getpgrp())")
    pid, pgrp = map(int, out.split())
    assert pgrp == k.p.pid, (pgrp, k.p.pid)  # (the child leads the group; the kernel is in it)
    k.close()
    K = None
    for _ in range(100):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            break
        try:  # (a zombie still answers kill 0)
            with open("/proc/%d/stat" % pid) as f:
                if f.read().split(")")[-1].split()[0] == "Z":
                    break
        except OSError:
            break
        time.sleep(0.05)
    else:
        raise AssertionError("the kernel outlived its group's kill")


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


def test_no_such_kernel():
    c = Child("no-such-kernel-here")
    try:
        assert c.ready["ready"] and c.ready["jupyter"] is None, c.ready
        _, err, _, done = c.run("1")
        assert done["error"] and done["ename"] == "Unavailable" and "no-such-kernel-here" in err, (err, done)
    finally:
        c.close()


def check_take_jupyter():
    """--jupyter [KERNEL] taken out of the relay's arguments (no kernel needed: run even when skipped)."""
    from sagebrush.remote.relay import take_jupyter
    assert take_jupyter([]) == ([], None)
    assert take_jupyter(["--jupyter"]) == ([], "python3")
    assert take_jupyter(["--jupyter", "sagemath"]) == ([], "sagemath")
    assert take_jupyter(["--jupyter=ir"]) == ([], "ir")
    assert take_jupyter(["--jupyter", "--serve-agents"]) == (["--serve-agents"], "python3")
    assert take_jupyter(["--serve-agents", "--jupyter", "python3", "--agent-cmd", "x"]) == (
        ["--serve-agents", "--agent-cmd", "x"], "python3")
    for bad in (["--jupyter", "a/b"], ["--jupyter=../x"], ["--jupyter="], ["--jupyter", "--jupyter"]):
        try:
            take_jupyter(bad)
        except ValueError:
            continue
        raise AssertionError("taken: %r" % bad)


if __name__ == "__main__":
    check_take_jupyter()
    print("ok take_jupyter")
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
