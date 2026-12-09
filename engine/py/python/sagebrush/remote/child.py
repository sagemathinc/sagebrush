"""The native kernel: one child process of `sagebrush remote`, holding one
notebook binding's namespace in the box's own CPython (its packages, its
GPUs), with the Sagebrush engine and Sage syntax (design remote-v1 §4).

Started in its own session and process group (start_new_session), so the
runner can end it with everything it started (§4's tree rule).

The protocol: one JSON message per line, in on stdin, out on the original
stdout (fd 1 is moved to stderr, so stray C-level writes don't corrupt it).
In:
    {id, code, mode: "python" | "sage", forget?: [names], mangle?: cell id, seed?: 64 hex}
    {id, complete: code, mode}
Out:
    {ready: true, python: "3.x.y", pid}
    {id, start: true}
    {out: text, stream: "stdout" | "stderr", id, exception?, result?, mark?}
                                                    (session._Capture's chunks, each line <= 64 KiB; `exception`:
                                                    {ename, evalue}, the text is the run's error's traceback;
                                                    `result`: true, the text is the run's value; `mark`: which
                                                    one, the same number in each chunk of one, as
                                                    src/notebook-session.ts says them; an error's evalue is in its
                                                    first chunk, the later ones say "")
    {id, display: {mime: data}, result?}            (a MIME bundle, each at most DISPLAY_MAX; `result`: the run's
                                                    value, not a display() call's)
    {id, done: true, ms, error?: true, ename?}     (ename: the exception's type name, KeyboardInterrupt for a Stop)
    {id, matches: [...], prefix}                    (completion)
SIGINT interrupts the running code (KeyboardInterrupt, the Rust engines too).
"""

import ast
import base64
import json
import os
import re
import sys
import threading
import time

DISPLAY_MAX = 768 * 1024  # (one display's JSON: a relay frame is at most 1 MiB, with its envelope)
# (and one display event in the gateway's frame to the page (_frame: its JSON again as a string, so each quote or
# backslash is escaped twice), at most this: the relay's frame for a kernel page; a bundle within DISPLAY_MAX but past
# this (quote-heavy text) is replaced by its note, never sent to close the relay)
DISPLAY_FRAME_MAX = 1024 * 1024
FLUSH_S = 0.05            # (printed output goes out at most every 50 ms while code runs)
EVALUE_MAX = 4096         # (an error's str() as its evalue, clipped: it goes with each chunk of its traceback)
_NAME = re.compile(r"^[^\W\d]\w*$")
_SEED = re.compile(r"^[0-9a-fA-F]{64}$")
_CELL = re.compile(r"^[A-Za-z0-9]+$")


def _wire(obj):
    """obj's bytes as the gateway's frame finally carries them: its compact JSON (the gateway's frame_text), that
    text again as a JSON string, in UTF-8."""
    text = json.dumps(obj, separators=(",", ":"), ensure_ascii=False)
    return len(json.dumps(text, ensure_ascii=False).encode("utf-8", "surrogatepass"))


def _frame(ev):
    """ev's bytes in the gateway's subscription frame (gateway.py's listener), at the longest frame id the page sends
    (t and 15 digits) and the largest seq (2^53 - 1): {id, chunk: "id: <seq>\\ndata: <{seq, ...ev}>\\n\\n"}, in UTF-8."""
    seq = 2 ** 53 - 1
    text = json.dumps({"seq": seq, **ev}, separators=(",", ":"), ensure_ascii=False)
    frame = {"id": "t" + "9" * 15, "chunk": "id: %d\ndata: %s\n\n" % (seq, text)}
    return len(json.dumps(frame, separators=(",", ":"), ensure_ascii=False).encode("utf-8", "surrogatepass"))


def _too_big(text):
    """A display's size against the limits, or None when it fits: (its size, the limit it is over).  text: its JSON,
    measured as the gateway parses it again (a key twice, as 1 and "1": the last one only)."""
    if len(text) > DISPLAY_MAX:
        return len(text), DISPLAY_MAX
    n = _frame({"type": "display", "data": json.loads(text), "result": True})
    return (n, DISPLAY_FRAME_MAX) if n > DISPLAY_FRAME_MAX else None


def _bundle(v):
    """A value's MIME bundle, as IPython's formatters would make it, or None."""
    b = {}
    f = getattr(v, "_repr_mimebundle_", None)
    if callable(f) and not isinstance(v, type):
        try:
            r = f()
            if isinstance(r, tuple):
                r = r[0]
            if isinstance(r, dict):
                b.update({k: x for k, x in r.items() if isinstance(k, str)})
        except Exception:
            pass
    for mime, attr in (("text/html", "_repr_html_"), ("text/markdown", "_repr_markdown_"), ("image/svg+xml", "_repr_svg_"),
                       ("image/png", "_repr_png_"), ("image/jpeg", "_repr_jpeg_"), ("text/latex", "_repr_latex_"),
                       ("application/json", "_repr_json_")):
        if mime in b:
            continue
        f = getattr(v, attr, None)
        if not callable(f) or isinstance(v, type):
            continue
        try:
            r = f()
        except Exception:
            continue
        if r is None:
            continue
        if isinstance(r, tuple):
            r = r[0]
        if isinstance(r, (bytes, bytearray)):
            r = base64.b64encode(r).decode("ascii")
        b[mime] = r
    return b or None


class _Kernel:
    def __init__(self, sender, capture_cls, hold):
        self.sender = sender
        self.Capture = capture_cls
        self.hold = hold
        self.ns = {"__name__": "__main__"}
        self.rid = None
        self.out = None
        self.seeded = False
        self.sage = False
        self.marks = 0  # (one number per tagged write in this kernel: two values in a row are two outputs)
        self.mangled = None  # (the run's cell's renamed-name prefix, "_cell_<id>", while a mangled run runs)

    # ---- output
    def tagged(self, text, stream, tag):
        """text written as the run's error or its value: in messages of its own, each with tag and its mark (tag's
        "rest", when given, is what the chunks after the first say instead)."""
        self.out.flush()
        self.marks += 1
        tag = {**tag, "mark": self.marks}
        if "rest" in tag:
            tag["rest"] = {**tag["rest"], "mark": self.marks}
        self.out.write(text, stream, tag)
        self.out.flush()

    def tagged_error(self, text, ename, evalue):
        """A run's error: its traceback text, tagged with {exception: {ename, evalue}} as a local kernel says it; this
        run's renamed `_` names (its own cell's prefix only, so a string that merely looks like one stays as written)
        shown as written in ename and evalue, as the traceback shows them; the ename and the evalue (clipped) go with
        the first chunk only, the rest say empty ones (the page takes both from the first), so a long traceback's
        chunks carry no repeated copies of them (the gateway's retained events are bounded in bytes)."""
        def unmangle(x):
            return re.sub(r"\b%s(?=_\w)" % re.escape(self.mangled), "", x) if self.mangled else x

        self.tagged(re.sub(r"\b_cell_[A-Za-z0-9]+(?=_\w)", "", text), "stderr",
                    {"exception": {"ename": unmangle(ename)[:64], "evalue": unmangle(evalue)[:EVALUE_MAX]},
                     "rest": {"exception": {"ename": "", "evalue": ""}}})

    def display_bundle(self, bundle, result=False):
        try:
            text = json.dumps(bundle)
        except (TypeError, ValueError):
            bundle = {"text/plain": str(bundle.get("text/plain", "(an output that could not be sent)"))}
            text = json.dumps(bundle)
        over = _too_big(text)
        if over:
            plain = bundle.get("text/plain")
            note = "(an output of %d bytes, over this remote's limit of %d for one output)" % over
            bundle = {"text/plain": (plain[:4096] + "\n" if isinstance(plain, str) else "") + note}
        if self.out is not None:
            self.out.flush()
        self.sender.send({"id": self.rid, "display": bundle, "result": True} if result else {"id": self.rid, "display": bundle})

    def display(self, *objs):
        """builtins.display, as Jupyter's."""
        for v in objs:
            b = _bundle(v)
            if b is None:
                print(repr(v))
            else:
                b.setdefault("text/plain", repr(v))
                self.display_bundle(b)

    def show_value(self, v, mode, result=False):
        """v shown: the run's value when result (its last expression's), else a display (show(), IPython.display)."""
        b = _bundle(v)
        if b is not None:
            b.setdefault("text/plain", repr(v))
            self.display_bundle(b, result)
        elif result and self.out is not None:
            self.tagged(self.text_of(v, mode) + "\n", "stdout", {"result": True})
        else:
            sys.stdout.write(self.text_of(v, mode) + "\n")

    def text_of(self, v, mode):
        if mode == "python":
            try:
                import pprint
                return pprint.pformat(v)
            except Exception:
                pass
        return repr(v)

    def figures(self):
        """matplotlib's open figures, shown and closed at a run's end (as the inline backend does)."""
        plt = sys.modules.get("matplotlib.pyplot")
        if plt is None:
            return
        try:
            import io
            for num in list(plt.get_fignums()):
                fig = plt.figure(num)
                buf = io.BytesIO()
                fig.savefig(buf, format="png", bbox_inches="tight")
                self.display_bundle({"image/png": base64.b64encode(buf.getvalue()).decode("ascii"), "text/plain": repr(fig)})
            plt.close("all")
        except Exception:
            pass

    # ---- a run
    def prepare(self, req):
        seed = req.get("seed")
        if isinstance(seed, str) and _SEED.match(seed):
            words = [int(seed[8 * i:8 * i + 8], 16) for i in range(8)]
            import builtins
            builtins.__pyjs_seed__ = (int(seed, 16), words, [0])
            import random
            random.seed(int(seed, 16))
            npr = sys.modules.get("numpy.random")
            if npr is not None:
                try:
                    npr.seed(words)
                except Exception:
                    pass
            self.seeded = True
        elif self.seeded:
            import builtins
            builtins.__pyjs_seed__ = None
            self.seeded = False
        forget = req.get("forget")
        if isinstance(forget, list):
            for n in forget:
                if isinstance(n, str) and _NAME.match(n):
                    self.ns.pop(n, None)
        cell = req.get("mangle")
        if isinstance(cell, str) and _CELL.match(cell):
            from sagebrush.remote.mangle import local_prefix
            p = local_prefix(cell)
            for k in [k for k in self.ns if k.startswith(p)]:
                del self.ns[k]
            return cell
        return None

    def run(self, req):
        from sagebrush.session import _format_exception_value
        mode = req.get("mode", "python")
        code = req.get("code", "")
        self.rid = req.get("id")
        self.mangled = None
        self.sender.send({"id": self.rid, "start": True})
        self.out = self.Capture(self.sender, self.rid)
        stop = threading.Event()

        def flusher(out=self.out):
            while not stop.wait(FLUSH_S):
                out.flush()

        t = threading.Thread(target=flusher, daemon=True)
        t.start()
        error = False
        ename = None  # (the exception's type name: the page marks a KeyboardInterrupt "interrupted")
        t0 = time.perf_counter()
        import contextlib
        try:
            with contextlib.redirect_stdout(self.out.stream("stdout")), contextlib.redirect_stderr(self.out.stream("stderr")):
                try:
                    cell = self.prepare(req)
                    if cell is not None:
                        from sagebrush.remote.mangle import local_prefix
                        self.mangled = local_prefix(cell)[:-1]  # (its names: the prefix, then the name's own "_")
                    if mode == "sage" and not self.sage:
                        exec("from sagebrush.sage import *", self.ns)  # (the Sage environment, loaded at its first cell)
                        self.sage = True
                    src = code
                    if mode == "sage":
                        from sagebrush.preparse import preparse
                        src = preparse(code)
                    # (the cell's source for its tracebacks' lines: what runs, so Sage mode's preparsed text)
                    import linecache
                    linecache.cache["<cell>"] = (len(src), None, src.splitlines(True), "<cell>")
                    tree = ast.parse(src, "<cell>", "exec")
                    if cell is not None:
                        from sagebrush.remote.mangle import mangle
                        mangle(tree, cell, sage=(mode == "sage"))
                    last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) else None
                    exec(compile(tree, "<cell>", "exec"), self.ns)
                    if last is not None:
                        v = eval(compile(ast.Expression(last.value), "<cell>", "eval"), self.ns)
                        if v is not None:
                            self.ns["_"] = v
                            self.show_value(v, mode, result=True)
                    self.figures()
                except KeyboardInterrupt as e:  # (a Stop, or one raised: the run's error either way, as a local kernel's)
                    error, ename = True, "KeyboardInterrupt"  # (done's ename: the page marks the run interrupted)
                    self.tagged_error("KeyboardInterrupt: the computation was interrupted\n", type(e).__name__,
                                      _format_exception_value(e, None)[1])
                except BaseException as e:  # (SystemExit too: the kernel survives)
                    error, ename = True, type(e).__name__
                    text, evalue = _format_exception_value(e, e.__traceback__)
                    self.tagged_error(text + "\n", ename, evalue)
        except KeyboardInterrupt:
            error, ename = True, "KeyboardInterrupt"
        finally:
            stop.set()
        # (the end: what is left of the output drained, once, then done; an interrupt now is for nothing)
        done = []
        while not done:
            try:
                with self.hold, self.sender.lock:
                    self.out._flush()
                    self.out.sealed = True
                    msg = {"id": self.rid, "done": True, "ms": round((time.perf_counter() - t0) * 1000, 3)}
                    if error:
                        msg["error"] = True
                        msg["ename"] = (ename or "Exception")[:64]
                    self.sender.send(msg, lambda: done.append(True))
            except KeyboardInterrupt:
                continue
        self.out = None

    def complete(self, req):
        rid = req.get("id")
        code = req.get("complete", "")
        m = re.search(r"[A-Za-z_][\w.]*$", code if isinstance(code, str) else "")
        prefix = m.group(0) if m else ""
        matches = []
        try:
            import rlcompleter
            c = rlcompleter.Completer(self.ns)
            deadline = time.monotonic() + 0.2
            i = 0
            while time.monotonic() < deadline and i < 200:
                s = c.complete(prefix, i)
                if s is None:
                    break
                matches.append(s)
                i += 1
        except BaseException:
            matches = []
        self.sender.send({"id": rid, "matches": matches, "prefix": prefix})


def main():
    from sagebrush import session as S

    proto = os.fdopen(os.dup(1), "w", encoding="utf-8")
    try:
        os.dup2(2, 1)
    except OSError:
        pass
    sys.stdout = sys.stderr
    os.environ.setdefault("MPLBACKEND", "Agg")
    S._HOLD.install()
    if S._print_borrows_stdout():
        S._strong_print()
    sender = S._Sender(proto)
    k = _Kernel(sender, S._Capture, S._HOLD)
    import builtins
    builtins.display = k.display
    builtins.__pyjs_display__ = lambda v: (k.show_value(v, "sage"), True)[1]
    import random  # (imported now, so a seeded run reseeds it)
    S._send_until_committed(sender, {"ready": True, "python": sys.version.split()[0], "pid": os.getpid()})
    import io
    inp = io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8")
    while True:
        try:
            line = inp.readline()
        except KeyboardInterrupt:
            continue
        if not line:
            return
        try:
            req = json.loads(line)
        except ValueError:
            continue
        if not isinstance(req, dict):
            continue
        try:
            if "complete" in req:
                k.complete(req)
            else:
                k.run(req)
        except KeyboardInterrupt:
            continue  # (an interrupt between runs: for nothing)


if __name__ == "__main__":
    main()
    sys.exit(0)
