"""The Jupyter kernel: one child process of `sagebrush remote --jupyter [NAME]`, speaking child.py's protocol
(one JSON message per line; the same messages in and out) to the page, and Jupyter's to a real kernel of this
machine: the kernelspec NAME (python3 when not given) that `jupyter kernelspec list` shows, with its own Python,
packages, magics (%matplotlib, !ls) and display machinery.  The escape hatch: whatever Sagebrush's own engine lacks,
the machine's kernel has (a CoCalc project's python3 or sagemath, a lab's R).

The kernel is started from its kernelspec's argv here, without a session of its own, so it is in this child's
process group: the runner's Stop (SIGINT to the group) reaches it as Jupyter's own signal interrupt does, and the
tree rule (SIGTERM, then SIGKILL, to the group) ends it with this child.  This child ignores SIGINT itself.

What it maps (Jupyter's iopub, for the run's own request only):
    stream                                  -> {out, stream, id}
    display_data, update_display_data,
    execute_result                          -> {id, display: bundle}   (each at most child.DISPLAY_MAX)
    error                                   -> its traceback on stderr, then {id, done, error, ename}
    the reply's status                      -> {id, done, ms, error?, ename?}
    complete_reply                          -> {id, matches, prefix}
Sage mode: a kernel whose language is Sage (sagemath's) is sent the cell as written; any other is sent it
preparsed, after `from sagebrush.sage import *` once (so its Python needs sagebrush installed).  A Python kernel's
cell has its `_` names made its own (mangle.py), when it parses as Python (a magic doesn't: it is sent as written),
and `forget` and `seed` are run before it, silently.  Other languages get the cell as written.
Not here: input() (allow_stdin is off: the kernel says so), widgets and JavaScript (the page's output frame admits
neither from a remote kernel).
"""

import ast
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time

from sagebrush.remote.child import DISPLAY_MAX, _CELL, _NAME, _SEED

READY_S = 120  # (a kernel's start: a sagemath kernel's first start can take a minute)
_ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


class Unavailable(Exception):
    """This Python can't run a Jupyter kernel (no jupyter_client, or no such kernelspec): said once, in words."""


def _out(proto, lock):
    def send(msg):
        with lock:
            proto.write(json.dumps(msg) + "\n")
            proto.flush()
    return send


def _cap(bundle):
    """A display's bundle as the page takes it: strings and JSON values, at most DISPLAY_MAX as JSON."""
    b = {k: v for k, v in bundle.items() if isinstance(k, str)}
    try:
        text = json.dumps(b)
    except (TypeError, ValueError):
        return {"text/plain": str(b.get("text/plain", "(an output that could not be sent)"))}
    if len(text) > DISPLAY_MAX:
        plain = b.get("text/plain")
        note = "(an output of %d bytes, over this remote's limit of %d for one output)" % (len(text), DISPLAY_MAX)
        return {"text/plain": (plain[:4096] + "\n" if isinstance(plain, str) else "") + note}
    return b


class JupyterKernel:
    def __init__(self, name, send, cwd=None):
        try:
            from jupyter_client.kernelspec import KernelSpecManager, NoSuchKernel
            from jupyter_client.connect import write_connection_file
            from jupyter_client.blocking import BlockingKernelClient
        except ImportError:
            raise Unavailable("--jupyter needs jupyter_client in this Python (%s): python3 -m pip install jupyter_client"
                              % sys.executable)
        try:
            spec = KernelSpecManager().get_kernel_spec(name)
        except NoSuchKernel:
            raise Unavailable("no Jupyter kernel named %r here (jupyter kernelspec list shows the names)" % name)
        self.send = send
        self.name = name
        self.display_name = spec.display_name or name
        self.language = (spec.language or "").lower()
        self.dir = tempfile.mkdtemp(prefix="sagebrush-jupyter-")
        # (signed, and local to this account: a random key, so the kernel takes no unsigned message, and ipc sockets in
        # the 0700 directory, not TCP ports on 127.0.0.1 that any other user of a shared machine could reach)
        conn, _ = write_connection_file(os.path.join(self.dir, "kernel.json"), transport="ipc",
                                        ip=os.path.join(self.dir, "kernel"), key=os.urandom(32).hex().encode("ascii"))
        argv = [a.replace("{connection_file}", conn) for a in spec.argv]
        # (a kernelspec's bare "python" is the Python that reads it, as Jupyter's own KernelManager takes it)
        if argv and argv[0] in ("python", "python3") and self.language == "python":
            argv[0] = sys.executable
        env = dict(os.environ)
        env.update(spec.env or {})
        # (in this child's process group, not a session of its own: see the module's docstring)
        self.log = open(os.path.join(self.dir, "kernel.log"), "w+b")  # (its own output: what it said if it died)
        self.proc = subprocess.Popen(argv, env=env, cwd=cwd, stdin=subprocess.DEVNULL, stdout=self.log, stderr=self.log)
        self.kc = BlockingKernelClient(connection_file=conn)
        self.kc.load_connection_file()
        self.kc.start_channels()
        try:
            self.kc.wait_for_ready(timeout=READY_S)
        except RuntimeError as e:
            self.log.seek(0)
            said = self.log.read()[-1500:].decode("utf-8", "replace").strip()
            self.close()
            raise Unavailable("the Jupyter kernel %r didn't start: %s%s" % (name, str(e)[:300], ("\n" + said) if said else ""))
        self.sage_loaded = False

    def python(self):
        return self.language == "python"

    def silent(self, code):
        """Code run for its effect only (no output, no history), waited for."""
        mid = self.kc.execute(code, silent=True, store_history=False, allow_stdin=False)
        self._drain(mid, None)

    def source(self, req):
        """The code the kernel is sent for a request, after its forget, seed and old cell-local names are done."""
        mode = req.get("mode", "python")
        code = req.get("code", "")
        if not isinstance(code, str):
            code = ""
        if mode == "sage" and self.language != "sage":
            from sagebrush.preparse import preparse
            code = preparse(code)
            if not self.sage_loaded:
                code = "from sagebrush.sage import *\n" + code
                self.sage_loaded = True
        if not self.python():
            return code
        pre = []
        forget = req.get("forget")
        if isinstance(forget, list):
            names = [n for n in forget if isinstance(n, str) and _NAME.match(n)]
            if names:
                pre.append("for __sb_n in %r: globals().pop(__sb_n, None)" % names)
        seed = req.get("seed")
        if isinstance(seed, str) and _SEED.match(seed):
            words = [int(seed[8 * i:8 * i + 8], 16) for i in range(8)]
            pre.append("import random as __sb_r; __sb_r.seed(%d)" % int(seed, 16))
            pre.append("import sys as __sb_s\nif 'numpy.random' in __sb_s.modules:\n"
                       "    __sb_s.modules['numpy.random'].seed(%r)" % words)
        cell = req.get("mangle")
        if isinstance(cell, str) and _CELL.match(cell):
            from sagebrush.remote.mangle import local_prefix, mangle
            p = local_prefix(cell)
            pre.append("for __sb_n in [k for k in globals() if k.startswith(%r)]: del globals()[__sb_n]" % p)
            try:
                tree = ast.parse(code, "<cell>", "exec")
            except SyntaxError:
                tree = None  # (a magic or a shell line: IPython's syntax, sent as written)
            if tree is not None:
                mangle(tree, cell, sage=(mode == "sage"))
                code = ast.unparse(tree)
        if pre:
            self.silent("\n".join(pre) + "\nfor __sb_n in [k for k in globals() if k.startswith('__sb_')]: del globals()[__sb_n]")
        return code

    def run(self, req):
        rid = req.get("id")
        self.send({"id": rid, "start": True})
        t0 = time.perf_counter()
        try:
            code = self.source(req)
            mid = self.kc.execute(code, store_history=True, allow_stdin=False)
            error, ename = self._drain(mid, rid)
        except Exception as e:  # (the kernel died, or its channel broke: said, and the run ends)
            self.send({"out": "the Jupyter kernel failed: %s\n" % str(e)[:300], "stream": "stderr", "id": rid})
            error, ename = True, type(e).__name__
        msg = {"id": rid, "done": True, "ms": round((time.perf_counter() - t0) * 1000, 3)}
        if error:
            msg["error"] = True
            msg["ename"] = (ename or "Exception")[:64]
        self.send(msg)

    def _drain(self, mid, rid):
        """The run's iopub messages until its kernel is idle again, then its reply: (error, ename)."""
        error, ename = False, None
        while True:
            if self.proc.poll() is not None:
                raise RuntimeError("it exited (status %s)" % self.proc.returncode)
            try:
                m = self.kc.get_iopub_msg(timeout=0.5)
            except Exception:  # (queue.Empty: nothing yet)
                continue
            if m.get("parent_header", {}).get("msg_id") != mid:
                continue
            t, c = m.get("msg_type"), m.get("content", {})
            if t == "status" and c.get("execution_state") == "idle":
                break
            if rid is None:
                continue
            if t == "stream":
                self.send({"out": c.get("text", ""), "stream": "stderr" if c.get("name") == "stderr" else "stdout", "id": rid})
            elif t in ("display_data", "update_display_data", "execute_result"):
                self.send({"id": rid, "display": _cap(c.get("data", {}))})
            elif t == "error":
                error, ename = True, c.get("ename") or "Exception"
                tb = "\n".join(c.get("traceback") or ["%s: %s" % (ename, c.get("evalue", ""))])
                self.send({"out": _ANSI.sub("", tb) + "\n", "stream": "stderr", "id": rid})
        try:
            reply = self.kc.get_shell_msg(timeout=5)
            while reply.get("parent_header", {}).get("msg_id") != mid:
                reply = self.kc.get_shell_msg(timeout=5)
            c = reply.get("content", {})
            if c.get("status") == "error":
                error, ename = True, ename or c.get("ename") or "Exception"
            elif c.get("status") == "aborted":
                error, ename = True, ename or "KeyboardInterrupt"
        except Exception:
            pass
        return error, ename

    def complete(self, req):
        rid = req.get("id")
        code = req.get("complete", "")
        if not isinstance(code, str):
            code = ""
        matches, prefix = [], ""
        try:
            mid = self.kc.complete(code, len(code))
            deadline = time.monotonic() + 2
            while time.monotonic() < deadline:
                r = self.kc.get_shell_msg(timeout=max(0.05, deadline - time.monotonic()))
                if r.get("parent_header", {}).get("msg_id") == mid:
                    c = r.get("content", {})
                    s, e = c.get("cursor_start", len(code)), c.get("cursor_end", len(code))
                    prefix = code[s:e]
                    matches = [x for x in c.get("matches", []) if isinstance(x, str)][:200]
                    break
        except Exception:
            matches = []
        self.send({"id": rid, "matches": matches, "prefix": prefix})

    def close(self):
        import shutil
        try:
            self.kc.stop_channels()
        except Exception:
            pass
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(2)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.log.close()
        shutil.rmtree(self.dir, ignore_errors=True)


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    name = argv[argv.index("--kernel") + 1] if "--kernel" in argv[:-1] else "python3"
    # (a Stop's SIGINT is the kernel's: this child waits on, and goes on)
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    # (the tree rule's SIGTERM, to the group: an exit, so close() below runs and takes the key, log and sockets away)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    proto = os.fdopen(os.dup(1), "w", encoding="utf-8")
    try:
        os.dup2(2, 1)
    except OSError:
        pass
    sys.stdout = sys.stderr
    send = _out(proto, threading.Lock())
    try:
        k = JupyterKernel(name, send, cwd=os.getcwd())
    except Unavailable as e:
        # (ready, so the page has a kernel to tell it to: each run says why it can't)
        send({"ready": True, "python": sys.version.split()[0], "pid": os.getpid(), "jupyter": None})
        why = str(e)
        k = None
    else:
        send({"ready": True, "python": sys.version.split()[0], "pid": os.getpid(), "jupyter": k.display_name})
    import io
    inp = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8")
    try:
        while True:
            line = inp.readline()
            if not line:
                return
            try:
                req = json.loads(line)
            except ValueError:
                continue
            if not isinstance(req, dict):
                continue
            if k is None:
                rid = req.get("id")
                if "complete" in req:
                    send({"id": rid, "matches": [], "prefix": ""})
                else:
                    send({"id": rid, "start": True})
                    send({"out": why + "\n", "stream": "stderr", "id": rid})
                    send({"id": rid, "done": True, "ms": 0, "error": True, "ename": "Unavailable"})
            elif "complete" in req:
                k.complete(req)
            else:
                k.run(req)
    finally:
        if k is not None:
            k.close()


if __name__ == "__main__":
    main()
    sys.exit(0)
