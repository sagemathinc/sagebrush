"""The Jupyter kernel: one child process of `sagebrush remote --jupyter [NAME]`, speaking child.py's protocol
(one JSON message per line; the same messages in and out) to the page, and Jupyter's to a real kernel of this
machine: the kernelspec NAME (python3 when not given) that `jupyter kernelspec list` shows, with its own Python,
packages, magics (%matplotlib, !ls) and display machinery.  The escape hatch: whatever Sagebrush's own engine lacks,
the machine's kernel has (a CoCalc project's python3 or sagemath, a lab's R).

The kernel is started from its kernelspec (argv, env with ${VAR}s, {resource_dir}, as Jupyter's KernelManager does)
in a process group of its own, so the gateway's cleanup after a Stop (what is left in this child's group) never ends
it: its variables stay.  The runner's Stop (SIGINT to this child's group) is passed on to the kernel's group, as
Jupyter's own signal interrupt does.  It ends with this child: SIGTERM here closes it; a SIGKILL here ends it too
(PR_SET_PDEATHSIG on Linux; JPY_PARENT_PID, ipykernel's own parent poller, elsewhere).  A kernel that exits (a cell's
os._exit, a crash) is started again at the next run, which says so.

What it maps (Jupyter's iopub, for the run's own request only):
    stream                                  -> {out, stream, id}   (in pieces of at most 64 KiB, as child.py's)
    display_data, update_display_data,
    execute_result                          -> {id, display: bundle, metadata?, result: true}   (the bundle at most
                                               child.DISPLAY_MAX; its metadata, if small, METADATA_MAX)
    clear_output                            -> {id, clear: true}   (with wait, held until just before the run's
                                               next output, not an update_display_data; none comes after it:
                                               the outputs stay, as Jupyter's; inside an ipywidgets Output
                                               widget's capture, none: the widget's, not the cell's)
    error                                   -> its traceback on stderr, each piece with {exception: {ename,
                                               evalue}, mark} (child.py's tag: the ename and evalue in the first
                                               piece, "" in the rest; the pieces as untagged ones), then
                                               {id, done, error, ename}
    the reply's status                      -> {id, done, ms, error?, ename?}
    complete_reply                          -> {id, matches, prefix}
Sage mode: a kernel whose language is Sage (sagemath's) is sent the cell as written; any other is sent it
preparsed, after `from sagebrush.sage import *` once, run silently on its own (so its Python needs sagebrush installed).  A Python kernel's
cell has its `_` names made its own (mangle.py), when it parses as Python (a magic doesn't: it is sent as written),
and `forget` and `seed` are run before it, silently.  Other languages get the cell as written.
Not here: input() (allow_stdin is off: the kernel says so), widgets and JavaScript (the page's output frame admits
neither from a remote kernel).
"""

import ast
import io
import json
import os
import re
import signal
import string
import subprocess
import sys
import tempfile
import threading
import time
import tokenize

from sagebrush.remote.child import DISPLAY_MAX, _CELL, _NAME, _SEED

READY_S = 120  # (a kernel's start: a sagemath kernel's first start can take a minute)
OUT_PIECE = 64 * 1024  # (a stream's text in pieces of at most this many characters: one protocol line each)
EVALUE_MAX = 4096  # (child.py's: an error's evalue, clipped, in its first piece only)
IPC_PATH_MAX = 100  # (an ipc socket's path, under AF_UNIX's 104-108 bytes with the port's digits)
_ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


class Unavailable(Exception):
    """This Python can't run a Jupyter kernel (no jupyter_client, or no such kernelspec): said once, in words."""


def _out(proto, lock):
    def send(msg):
        with lock:
            proto.write(json.dumps(msg) + "\n")
            proto.flush()
    return send


# (a display's metadata, as the relay carries it (encoded twice, the event's JSON inside the frame's), at most this:
# what Jupyter's outputs carry there is a few dozen bytes (an image's size, "isolated"); more is left out, so metadata
# never takes an output or a run's replay past what it was without it)
METADATA_MAX = 2048
# (and the display with its metadata, as the gateway's frame finally carries it (its event's JSON as the answer's
# body, that body again as a string in the frame), at most this: DISPLAY_MAX less the frame's own fields, a frame the
# size of the largest bundle sent alone; past it the metadata is left out, never the bundle)
DISPLAY_WIRE_MAX = DISPLAY_MAX - 4096


def _wire(obj):
    """obj's bytes as the gateway's frame finally carries them: its compact JSON (the gateway's frame_text), that
    text again as a JSON string, in UTF-8."""
    text = json.dumps(obj, separators=(",", ":"), ensure_ascii=False)
    return len(json.dumps(text, ensure_ascii=False).encode("utf-8", "surrogatepass"))


def _cap(bundle, metadata=None):
    """A display's bundle and its metadata as the page takes them: (bundle, metadata or None).  The bundle as before:
    strings and JSON values, at most DISPLAY_MAX as JSON, else its note.  The metadata only when it is a JSON object
    of at most METADATA_MAX as the relay carries it and the display event with it stays within DISPLAY_WIRE_MAX as
    the frame finally carries it; else left out, the bundle kept whole."""
    b = {k: v for k, v in bundle.items() if isinstance(k, str)} if isinstance(bundle, dict) else {}
    try:
        text = json.dumps(b)
    except (TypeError, ValueError):
        return {"text/plain": str(b.get("text/plain", "(an output that could not be sent)"))}, None
    if len(text) > DISPLAY_MAX:
        plain = b.get("text/plain")
        note = "(an output of %d bytes, over this remote's limit of %d for one output)" % (len(text), DISPLAY_MAX)
        return {"text/plain": (plain[:4096] + "\n" if isinstance(plain, str) else "") + note}, None
    md = {k: v for k, v in metadata.items() if isinstance(k, str)} if isinstance(metadata, dict) and metadata else None
    if md is not None:
        try:
            ok = _wire(md) <= METADATA_MAX and _wire({"type": "display", "data": b, "metadata": md, "result": True}) <= DISPLAY_WIRE_MAX
        except (TypeError, ValueError):
            ok = False
        if not ok:
            md = None
    return b, md


class JupyterKernel:
    def __init__(self, name, send, cwd=None):
        try:
            from jupyter_client.kernelspec import KernelSpecManager, NoSuchKernel  # noqa: F401
        except ImportError:
            raise Unavailable("--jupyter needs jupyter_client in this Python (%s): python3 -m pip install jupyter_client"
                              % sys.executable)
        try:
            self.spec = KernelSpecManager().get_kernel_spec(name)
        except NoSuchKernel:
            raise Unavailable("no Jupyter kernel named %r here (jupyter kernelspec list shows the names)" % name)
        self.send = send
        self.name = name
        self.cwd = cwd
        self.display_name = self.spec.display_name or name
        self.language = (self.spec.language or "").lower()
        self.proc = self.kc = self.log = self.dir = self.pgid = None
        self.stopped = False
        self.marks = 0  # (one number per error said, as child.py's: two errors are two outputs)
        self.outputs = set()  # (the comm ids of the kernel's ipywidgets Output widgets, whichever run made them)
        self.start()

    def start(self):
        """A kernel, from the spec: its connection signed and private, in a group of its own (the module's docstring)."""
        from jupyter_client.connect import write_connection_file
        from jupyter_client.blocking import BlockingKernelClient
        self.sage_loaded = False
        try:
            self.dir = tempfile.mkdtemp(prefix="sagebrush-jupyter-")
            if len(os.path.join(self.dir, "kernel-00000")) > IPC_PATH_MAX:
                # (a long TMPDIR: the sockets' paths would be over AF_UNIX's limit; /tmp's are short)
                os.rmdir(self.dir)
                self.dir = tempfile.mkdtemp(prefix="sb-jupyter-", dir="/tmp")
            # (signed, and local to this account: a random key, so the kernel takes no unsigned message, and ipc
            # sockets in the 0700 directory, not TCP ports on 127.0.0.1 that any other user of a shared machine
            # could reach)
            conn, _ = write_connection_file(os.path.join(self.dir, "kernel.json"), transport="ipc",
                                            ip=os.path.join(self.dir, "kernel"), key=os.urandom(32).hex().encode("ascii"))
            spec = self.spec
            subs = {"connection_file": conn, "resource_dir": spec.resource_dir or ""}
            argv = [re.sub(r"\{(connection_file|resource_dir)\}", lambda m: subs[m.group(1)], a) for a in spec.argv]
            # (a kernelspec's bare "python" is the Python that reads it, as Jupyter's own KernelManager takes it)
            if argv and argv[0] in ("python", "python3") and self.language == "python":
                argv[0] = sys.executable
            env = dict(os.environ)
            # (its env's ${VAR}s from this environment, as Jupyter's KernelManager substitutes them)
            env.update({k: string.Template(str(v)).safe_substitute(os.environ) for k, v in (spec.env or {}).items()})
            env["JPY_PARENT_PID"] = str(os.getpid())
            self.log = open(os.path.join(self.dir, "kernel.log"), "w+b")  # (its own output: what it said if it died)
            try:
                self.proc = subprocess.Popen(argv, env=env, cwd=self.cwd, stdin=subprocess.DEVNULL, stdout=self.log,
                                             stderr=self.log, start_new_session=True, preexec_fn=_die_with_parent)
            except OSError as e:
                raise Unavailable("the Jupyter kernel %r couldn't be started: %s" % (self.name, e))
            self.pgid = self.proc.pid  # (its own group's: kept after the kernel itself is reaped, for close())
            # (whose this directory and group are: a later child sweeps them if this one was killed outright)
            with open(os.path.join(self.dir, "owner.json"), "w") as f:
                json.dump({"child": os.getpid(), "pgid": self.pgid}, f)
            kernel = self

            class Client(BlockingKernelClient):
                """jupyter_client's, but whether the kernel lives while it starts is asked of its process: with no
                KernelManager it goes by the heartbeat, and calls a kernel dead that hasn't answered in its first
                seconds (#10149, #8968).  An exit is raised, not returned: wait_for_ready() waits out its whole
                timeout for a client that isn't alive yet."""
                def is_alive(self):  # (what jupyter_client 7's wait_for_ready() asks)
                    was = kernel._exited()
                    if was is not None:
                        raise RuntimeError("it exited (status %s) before it was ready" % was)
                    return True

                async def _async_is_alive(self):  # (and 8's)
                    return self.is_alive()

            self.kc = Client(connection_file=conn)
            self.kc.load_connection_file()
            self.kc.start_channels()
            try:
                self.kc.wait_for_ready(timeout=READY_S)
            except RuntimeError as e:
                self.log.seek(0)
                said = self.log.read()[-1500:].decode("utf-8", "replace").strip()
                raise Unavailable("the Jupyter kernel %r didn't start: %s%s" % (self.name, str(e)[:300],
                                                                               ("\n" + said) if said else ""))
        except BaseException:  # (Unavailable, or SIGTERM's exit while starting: nothing of it left behind)
            self.close()
            raise

    def python(self):
        return self.language == "python"

    def _exited(self):
        """The kernel's exit status once it has exited, else None, without reaping it (os.waitid's WNOWAIT): until
        close() reaps it, its pid, and so its group's id, can't be another process's, so the group signals below
        never reach an unrelated job of this account (#3813)."""
        if self.proc is None:  # (none: a close() cut short after its reap, or a start that failed; the next run starts one)
            return -1
        if not hasattr(os, "waitid"):  # (macOS's CPython has none: poll(), which reaps, as before #3813)
            return self.proc.poll()
        try:
            r = os.waitid(os.P_PID, self.proc.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
        except ChildProcessError:  # (already reaped)
            return self.proc.returncode if self.proc.returncode is not None else -1
        if r is None:
            return None
        # (a signal's death as Popen.returncode says it: -N, never the plain N an exit(N) gives)
        return -r.si_status if r.si_code in (os.CLD_KILLED, os.CLD_DUMPED) else r.si_status

    def _reaped(self):
        """Whether the kernel has been reaped (its group's id free to be reused): Popen's returncode is set, or, when a
        signal's exit cut Popen.wait() short after its waitpid, the pid is no longer this process's child.  Where
        there's no os.waitid (macOS), False: _exited()'s poll() reaps there, and close() signals the group after it,
        as before #3813."""
        if not hasattr(os, "waitid"):
            return False
        if self.proc.returncode is not None:
            return True
        try:
            os.waitid(os.P_PID, self.proc.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
        except ChildProcessError:
            return True
        return False

    def interrupt(self):
        """A Stop: SIGINT to the kernel's group, as Jupyter's signal interrupt (and a cell's subprocess with it)."""
        if self.proc is not None and self._exited() is None:
            self.stopped = True
            try:
                os.killpg(self.pgid, signal.SIGINT)
            except (ProcessLookupError, PermissionError):
                pass

    def end_leftovers(self):
        """After a stopped run, as the gateway's kill_descendants does in the child's group: what the run left in the
        kernel's group (a process that ignored the SIGINT) gets SIGTERM, and SIGKILL 1 s later.  The kernel stays."""
        from sagebrush.remote.gateway import _group_members
        if self.pgid is None:
            return
        left = [p for p in _group_members(self.pgid) if p != self.proc.pid]
        for sig in (signal.SIGTERM, signal.SIGKILL):
            for p in left:
                try:
                    os.kill(p, sig)
                except (ProcessLookupError, PermissionError):
                    pass
            if sig == signal.SIGTERM and left:
                time.sleep(1)
                left = [p for p in _group_members(self.pgid) if p in left]

    def silent(self, code):
        """Code run for its effect only (no output, no history), waited for: (error, ename)."""
        mid = self.kc.execute(code, silent=True, store_history=False, allow_stdin=False)
        return self._drain(mid, None)

    def source(self, req, rid):
        """The code the kernel is sent for a request, after its Sage environment, forget, seed and old cell-local names
        are done (each silently, in expressions that bind no name of their own)."""
        mode = req.get("mode", "python")
        code = req.get("code", "")
        if not isinstance(code, str):
            code = ""
        if mode == "sage" and self.language != "sage":
            from sagebrush.preparse import preparse
            if not self.sage_loaded:
                error, ename = self.silent("from sagebrush.sage import *")
                if error:
                    self.send({"out": "Sage mode needs sagebrush in this kernel's Python (%s)\n" % ename,
                               "stream": "stderr", "id": rid})
                else:
                    self.sage_loaded = True
            code = preparse(code)
        if not self.python():
            return code
        pre = []
        forget = req.get("forget")
        if isinstance(forget, list):
            names = [n for n in forget if isinstance(n, str) and _NAME.match(n)]
            if names:
                pre.append("(lambda g: [g.pop(n, None) for n in %r])(globals())" % names)
        seed = req.get("seed")
        if isinstance(seed, str) and _SEED.match(seed):
            words = [int(seed[8 * i:8 * i + 8], 16) for i in range(8)]
            pre.append("__import__('random').seed(%d)" % int(seed, 16))
            pre.append("(lambda m: m['numpy.random'].seed(%r) if 'numpy.random' in m else None)(__import__('sys').modules)"
                       % words)
        cell = req.get("mangle")
        if isinstance(cell, str) and _CELL.match(cell):
            from sagebrush.remote.mangle import local_prefix, mangle
            p = local_prefix(cell)
            pre.append("(lambda g: [g.pop(k) for k in [k for k in g if k.startswith(%r)]])(globals())" % p)
            try:
                tree = ast.parse(code, "<cell>", "exec")
            except SyntaxError:
                tree = None  # (a magic or a shell line: IPython's syntax, sent as written)
            if tree is not None:
                mangle(tree, cell, sage=(mode == "sage"))
                quiet = _ends_with_semicolon(code)
                code = ast.unparse(tree) + (";" if quiet else "")
        if pre:
            self.silent("\n".join(pre))
        return code

    def run(self, req):
        rid = req.get("id")
        self.send({"id": rid, "start": True})
        t0 = time.perf_counter()
        try:
            if self.proc is None:
                # (no kernel: the last start, after it exited, failed (#4291): started again now, or said again)
                self.start()
                self.send({"out": "(a new Jupyter kernel was started: earlier variables are gone)\n", "stream": "stderr",
                           "id": rid})
            was = self._exited()
            if was is not None:
                # (it exited since the last run: a cell's os._exit, a crash; a new one, said, and this run goes on)
                self.close()
                self.start()
                self.send({"out": "(the Jupyter kernel had exited (status %s); a new one was started: earlier variables "
                                  "are gone)\n" % was, "stream": "stderr", "id": rid})
            code = self.source(req, rid)
            self.stopped = False
            mid = self.kc.execute(code, store_history=True, allow_stdin=False)
            error, ename = self._drain(mid, rid)
            if self.stopped:
                self.end_leftovers()
        except Unavailable as e:
            self.send({"out": "%s\n" % e, "stream": "stderr", "id": rid})
            error, ename = True, "Unavailable"
        except Exception as e:  # (the kernel died, or its channel broke: said, and the run ends)
            self.send({"out": "the Jupyter kernel failed: %s\n" % str(e)[:300], "stream": "stderr", "id": rid})
            error, ename = True, type(e).__name__
        msg = {"id": rid, "done": True, "ms": round((time.perf_counter() - t0) * 1000, 3)}
        if error:
            msg["error"] = True
            msg["ename"] = (ename or "Exception")[:64]
        self.send(msg)

    def _out(self, text, stream, rid, tag=None, rest=None):
        # (tagged or not, the same pieces, so what a gateway retains of them is the same; a tag rides on top of each
        #  line, the first piece's with the ename and evalue, the rest's with rest, a few bytes)
        for i in range(0, len(text), OUT_PIECE):
            t = (tag if i == 0 else (rest or tag)) or {}
            self.send({"out": text[i:i + OUT_PIECE], "stream": stream, "id": rid, **t})

    def _drain(self, mid, rid):
        """The run's iopub messages until its kernel is idle again, then its reply: (error, ename)."""
        error, ename = False, None
        wait = False  # (a clear_output(wait=True) not yet sent: it goes just before the run's next output)
        widgets = set()  # (the ipywidgets Output widgets capturing this run's output now: their comm ids)
        while True:
            st = self._exited()
            if st is not None:
                raise RuntimeError("it exited (status %s)" % st)
            try:
                m = self.kc.get_iopub_msg(timeout=0.5)
            except Exception:  # (queue.Empty: nothing yet)
                continue
            t, c = m.get("msg_type"), m.get("content", {})
            if t == "comm_open":
                # (an Output widget, by its model's name: only its msg_id is a capture, never another widget's)
                d = c.get("data") if isinstance(c.get("data"), dict) else {}
                state = d.get("state") if isinstance(d.get("state"), dict) else {}
                if state.get("_model_name") == "OutputModel":
                    self.outputs.add(c.get("comm_id"))
            elif t == "comm_close":
                self.outputs.discard(c.get("comm_id"))
            if m.get("parent_header", {}).get("msg_id") != mid:
                continue
            if t == "status" and c.get("execution_state") == "idle":
                break
            if t == "error":
                error, ename = True, c.get("ename") or "Exception"
            if t == "comm_msg":
                # (an Output widget's `with out:` sets its msg_id to the run's own while it captures, "" after: a
                #  clear then is the widget's, never the cell's; what it captures is still shown in the cell)
                d = c.get("data") if isinstance(c.get("data"), dict) else {}
                state = d.get("state") if d.get("method") == "update" and isinstance(d.get("state"), dict) else {}
                if "msg_id" in state and c.get("comm_id") in self.outputs:
                    (widgets.add if state["msg_id"] == mid else widgets.discard)(c.get("comm_id"))
                continue
            if rid is None:
                continue
            if t == "clear_output":
                if widgets:
                    continue
                if c.get("wait"):
                    wait = True
                else:
                    wait = False
                    self.send({"id": rid, "clear": True})
                continue
            # (an update of an earlier display is no new output: a deferred clear waits on, as Jupyter's)
            if wait and not widgets and t in ("stream", "display_data", "execute_result", "error"):
                wait = False
                self.send({"id": rid, "clear": True})
            if t == "stream":
                self._out(c.get("text", ""), "stderr" if c.get("name") == "stderr" else "stdout", rid)
            elif t in ("display_data", "update_display_data", "execute_result"):
                # (with its metadata, as Jupyter's own outputs keep it: {"text/html": {"isolated": true}}, an image's size)
                bundle, md = _cap(c.get("data", {}), c.get("metadata"))
                msg = {"id": rid, "display": bundle}
                if md:
                    msg["metadata"] = md
                if t == "execute_result":
                    msg["result"] = True
                self.send(msg)
            elif t == "error":
                tb = "\n".join(c.get("traceback") or ["%s: %s" % (ename, c.get("evalue", ""))])
                self.marks += 1
                en = str(c.get("ename") or "Exception")[:64]
                tag = {"exception": {"ename": en, "evalue": str(c.get("evalue", ""))[:EVALUE_MAX]}, "mark": self.marks}
                self._out(_ANSI.sub("", tb) + "\n", "stderr", rid, tag, {"exception": {"ename": "", "evalue": ""}, "mark": self.marks})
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
        if self.kc is not None:
            try:
                self.kc.stop_channels()
            except Exception:
                pass
        if self.pgid is not None and not self._reaped():
            # (the kernel's whole group, everything it started too: SIGTERM, up to 1 s for the kernel to go, then
            # SIGKILL to the group always, even once the kernel itself has exited, so a process that ignores SIGTERM
            # ends too; all inside the gateway's 2 s before its own SIGKILL of this child)
            # (the kernel is reaped last: until then its pid holds the group's id, so the id is still this group's)
            try:
                os.killpg(self.pgid, signal.SIGTERM)
            except (ProcessLookupError, PermissionError):
                pass
            end = time.monotonic() + 1
            while self._exited() is None and time.monotonic() < end:
                time.sleep(0.02)
            try:
                os.killpg(self.pgid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass
            try:
                self.proc.wait(1)
            except subprocess.TimeoutExpired:
                pass
        if self.proc is not None and (self.proc.returncode is not None or self._reaped()):
            # (reaped: from now on its group's id may be another process's, so a close() again (a SIGTERM's exit
            # that cut this one short, then main()'s) signals no group (#3955))
            self.proc = self.pgid = None
        if self.log is not None:
            self.log.close()
        if self.dir is not None:
            shutil.rmtree(self.dir, ignore_errors=True)
        self.proc = self.kc = self.log = self.dir = self.pgid = None


def sweep_stale(roots=None):
    """What an earlier child left when it was killed outright (SIGKILL, no close()): its directory (the key, the log,
    the sockets) and, on Linux, what its kernel had started.  Only this account's directories with an owner.json whose
    child is gone; a process is killed only if it is in that group and its environment names that child
    (JPY_PARENT_PID, which the kernel's descendants inherit), so a reused id is never another job's (#3813)."""
    import glob
    import shutil
    roots = roots or [tempfile.gettempdir(), "/tmp"]
    seen = set()
    for root in roots:
        for d in glob.glob(os.path.join(root, "sagebrush-jupyter-*")) + glob.glob(os.path.join(root, "sb-jupyter-*")):
            if d in seen:
                continue
            seen.add(d)
            try:
                if os.lstat(d).st_uid != os.getuid():
                    continue
                with open(os.path.join(d, "owner.json")) as f:
                    owner = json.load(f)
                child, pgid = int(owner["child"]), int(owner["pgid"])
            except (OSError, ValueError, KeyError, TypeError):
                continue
            if child == os.getpid() or _alive(child):
                continue
            if os.path.isdir("/proc/self"):
                from sagebrush.remote.gateway import _group_members
                # (pass after pass until one kills nothing: a marked process may fork another into the group after a
                # pass lists it, and once the directory is gone no later start finds the group again; a killed process
                # forks no more, so this ends; a group still making marked processes after every pass keeps its
                # directory, for the next start to sweep again (#3956))
                # (a pass is quiet only when every member it listed was checked and found unmarked: a member gone or
                # exiting before its check may have forked a marked one first, so it counts as found too)
                for _ in range(_SWEEP_PASSES):
                    if all([_kill_if_marked(p, child) is False for p in _group_members(pgid)]):
                        break
                    time.sleep(0.01)  # (a killed process a moment to exit, so the next pass doesn't count it again)
                else:
                    continue
            shutil.rmtree(d, ignore_errors=True)


_SWEEP_PASSES = 10  # (sweep_stale's list-and-kill passes over one group at most)


def _kill_if_marked(pid, child):
    """SIGKILL pid if its environment names `child` (JPY_PARENT_PID): True if it was signalled, False if it is not
    marked (or not this account's), None if it was gone or exiting before it could be checked (#3956: it may have
    forked a marked process first).  Through a pidfd where there is one: it is opened before the check and the signal
    goes to it, so a pid reused between the check and the kill is never signalled."""
    fd = None
    if hasattr(os, "pidfd_open") and hasattr(signal, "pidfd_send_signal"):
        try:
            fd = os.pidfd_open(pid)
        except ProcessLookupError:
            return None  # (gone already)
        except OSError:  # (ENOSYS before Linux 5.3, or a seccomp filter: os.kill, as without pidfd)
            fd = None
    try:
        with open("/proc/%d/environ" % pid, "rb") as f:
            env = f.read()
        if not env and _exiting(pid):
            return None  # (a process exiting since the listing: its environment reads empty)
        if b"JPY_PARENT_PID=%d" % child not in env.split(b"\0"):
            return False
        if fd is not None:
            signal.pidfd_send_signal(fd, signal.SIGKILL)
        else:
            os.kill(pid, signal.SIGKILL)
        return True
    except OSError:  # (gone since the listing, or a zombie, whose environment can't be read: unknown; else not ours)
        return None if _exiting(pid) else False
    finally:
        if fd is not None:
            os.close(fd)


def _exiting(pid):
    """Whether pid is gone, a zombie or dying (Linux /proc state Z, X or x)."""
    try:
        with open("/proc/%d/stat" % pid, "rb") as f:
            st = f.read()
    except OSError:
        return True
    fields = st[st.rfind(b")") + 2:].split()
    return not fields or fields[0] in (b"Z", b"X", b"x")


def _alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    try:  # (a zombie is gone)
        with open("/proc/%d/stat" % pid) as f:
            return f.read().split(")")[-1].split()[0] != "Z"
    except OSError:
        return True


def _die_with_parent():
    """In the kernel, before exec: on Linux, a SIGKILL when this child dies, however it dies (PR_SET_PDEATHSIG)."""
    if sys.platform.startswith("linux"):
        try:
            import ctypes
            ctypes.CDLL(None, use_errno=True).prctl(1, signal.SIGKILL)  # (PR_SET_PDEATHSIG = 1)
        except Exception:
            pass


def _ends_with_semicolon(code):
    """Whether the cell's last token (comments and blank lines aside) is a `;`: IPython shows no value then."""
    last = None
    try:
        for t in tokenize.generate_tokens(io.StringIO(code).readline):
            if t.type not in (tokenize.COMMENT, tokenize.NL, tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT,
                              tokenize.ENDMARKER):
                last = t
    except (tokenize.TokenError, SyntaxError):
        return False
    return last is not None and last.type == tokenize.OP and last.string == ";"


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    name = argv[argv.index("--kernel") + 1] if "--kernel" in argv[:-1] else "python3"
    k = None
    # (a Stop's SIGINT, to this child's group: passed on to the kernel's group; this child goes on)
    signal.signal(signal.SIGINT, lambda *_: k is not None and k.interrupt())
    # (the tree rule's SIGTERM, to the group: an exit, so close() runs and takes the kernel, key, log and sockets away;
    # while the kernel starts too)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    proto = os.fdopen(os.dup(1), "w", encoding="utf-8")
    try:
        os.dup2(2, 1)
    except OSError:
        pass
    sys.stdout = sys.stderr
    send = _out(proto, threading.Lock())
    try:
        sweep_stale()
    except Exception:  # (a sweep that fails leaves things as they were; this child starts anyway)
        pass
    try:
        k = JupyterKernel(name, send, cwd=os.getcwd())
    except Unavailable as e:
        # (ready, so the page has a kernel to tell it to: each run says why it can't)
        send({"ready": True, "python": sys.version.split()[0], "pid": os.getpid(), "jupyter": None})
        why = str(e)
    else:
        send({"ready": True, "python": sys.version.split()[0], "pid": os.getpid(), "jupyter": k.display_name})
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
