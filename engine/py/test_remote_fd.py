"""The native CPython kernel over the agent host's fd transport (sagebrush.remote.fd), end to end: the host's side of a
connected Unix socket as the page (its key from Node's WebCrypto, as test_remote_pair's), the process as the agent
host's kernel provider spawns it (`--gateway-fd N`), one JSON line per message both ways, as src/gateway-fd.ts."""

import asyncio
import base64
import hashlib
import json
import os
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
NODE = shutil.which("node")
PY = os.path.join(HERE, "python")
# Which sagebrush this test and the kernel child import, always the same one (#5551):
# - a sagebrush this process has already imported (a runner that loaded the installed wheel first): that one;
# - else the source tree when it holds a native module THIS interpreter can load (a local in-place build: the
#   extension's suffix is one of importlib.machinery.EXTENSION_SUFFIXES, so a leftover build for another Python
#   doesn't count);
# - else the installed package (as CI's engine-cpython job installs the wheel it built), with the source tree taken off
#   both paths, an inherited PYTHONPATH that names it included.
import importlib.machinery as _machinery

# (exactly "_native" + a suffix this interpreter loads, as its importer looks: "_native.cpython-312-....so" ends with
#  ".so" but is no file this interpreter would load as sagebrush._native)
def built(root):
    """Whether root/sagebrush holds a native module this interpreter can load."""
    return any(os.path.isfile(os.path.join(root, "sagebrush", "_native" + x)) for x in _machinery.EXTENSION_SUFFIXES)


SOURCE_BUILT = built(PY)


def _is_source(p):
    return bool(p) and os.path.realpath(p) == os.path.realpath(PY)


def _uses_source():
    """Whether this process's sagebrush is (or, not yet imported, will be) the source tree's."""
    m = sys.modules.get("sagebrush")
    if m is not None and getattr(m, "__file__", None):
        return _is_source(os.path.dirname(os.path.dirname(os.path.abspath(m.__file__))))
    return SOURCE_BUILT


def child_env():
    """The kernel child's environment: the same sagebrush as this process, the source tree first or not at all."""
    inherited = [p for p in os.environ.get("PYTHONPATH", "").split(os.pathsep) if p and not _is_source(p)]
    return {**os.environ, "PYTHONPATH": os.pathsep.join(([PY] if _uses_source() else []) + inherited)}


def use_source():
    """This process's imports: the source tree first when it is the one in use, else off sys.path."""
    rest = [p for p in sys.path if not _is_source(p)]
    sys.path[:] = ([PY] if _uses_source() else []) + rest


def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


class Signer:
    """The page's key (Node's WebCrypto), as test_remote_pair's."""

    def __init__(self):
        self.p = subprocess.Popen([NODE, os.path.join(HERE, "remote_test_signer.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        k = json.loads(self.p.stdout.readline())
        self.jwk, self.jkt, self.n = k["jwk"], k["jkt"], 0

    def sign(self, text):
        self.n += 1
        self.p.stdin.write((json.dumps({"id": self.n, "input": text}) + "\n").encode())
        self.p.stdin.flush()
        return json.loads(self.p.stdout.readline())["sig"]

    def proof(self, method, htu, token, nonce):
        h = b64u(json.dumps({"typ": "dpop+jwt", "alg": "ES256", "jwk": self.jwk}).encode())
        c = b64u(json.dumps({"jti": b64u(secrets.token_bytes(24)), "htm": method, "htu": htu, "iat": int(time.time()),
                             "ath": b64u(hashlib.sha256(token.encode()).digest()), "nonce": nonce}).encode())
        return "%s.%s.%s" % (h, c, self.sign(h + "." + c))

    def close(self):
        self.p.stdin.close()
        self.p.kill()
        self.p.wait()


class Kernel:
    """`python -m sagebrush.remote.fd --gateway-fd N` on one end of a socketpair; this test holds the other (the host)."""

    def __init__(self, *extra, cwd=None):
        self.host, child = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        env = child_env()
        self.p = subprocess.Popen([sys.executable, "-m", "sagebrush.remote.fd", "--gateway-fd", str(child.fileno()), *extra],
                                  pass_fds=[child.fileno()], env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                  stderr=subprocess.PIPE, start_new_session=True, cwd=cwd)
        child.close()
        self.host.settimeout(60)
        self.buf = b""

    def send(self, obj):
        self.host.sendall((json.dumps(obj) + "\n").encode())

    def send_raw(self, b):
        self.host.sendall(b)

    def recv(self):
        while b"\n" not in self.buf:
            chunk = self.host.recv(65536)
            if not chunk:
                raise EOFError("the kernel ended its side")
            self.buf += chunk
        line, self.buf = self.buf.split(b"\n", 1)
        return json.loads(line)

    def closed_with(self):
        while True:
            m = self.recv()
            if "close" in m and len(m) == 2:
                return m["close"], m["reason"]

    def wait(self, t=30):
        return self.p.wait(t)

    def end(self):
        try:
            self.host.close()
        except OSError:
            pass
        if self.p.poll() is None:
            os.killpg(self.p.pid, signal.SIGKILL)
            self.p.wait()


def hello(sg, **over):
    p = {"protocol": 1, "purpose": "kernel", "jwk": sg.jwk, "jkt": sg.jkt}
    p.update(over)
    return {"jsonrpc": "2.0", "id": "p1", "method": "hello", "params": p}


class Page:
    def __init__(self, k, sg, token, nonce):
        self.k, self.sg, self.token, self.nonce, self.n = k, sg, token, nonce, 0

    def request(self, rpc, ref, body=None):
        from sagebrush.remote.gateway import SYNTHETIC_BASE, TABLE
        self.n += 1
        method, _, path = TABLE[rpc]
        f = {"id": "t%d" % self.n, "rpc": rpc, "ref": ref, "auth": "DPoP " + self.token,
             "dpop": self.sg.proof(method, SYNTHETIC_BASE + path(ref), self.token, self.nonce),
             "accept": "text/event-stream" if rpc == "g.events" else "application/json"}
        if body is not None:
            f["body"] = json.dumps(body)
        self.k.send(f)
        return f["id"]

    def answer(self, rid):
        while True:
            m = self.k.recv()
            if m.get("id") == rid and "status" in m:
                self.nonce = m["headers"].get("dpop-nonce", self.nonce)
                return m["status"], (json.loads(m["body"]) if "body" in m else None)

    def events(self, rid):
        out = []
        while True:
            m = self.k.recv()
            if m.get("id") != rid:
                continue
            if "chunk" in m:
                out.append(json.loads(m["chunk"].split("data: ", 1)[1]))
            if m.get("end") or "streamError" in m:
                return out


def need_node():
    if NODE is None:
        print("  (no node: the page's key needs WebCrypto) SKIPPED")
        return False
    use_source()
    return True


def test_end_to_end_cpython_then_unpair():
    """The hello answers via "fd"; a run is real CPython; {unpair} closes 1000 and the process exits 0."""
    if not need_node():
        return
    sg, k = Signer(), Kernel()
    try:
        k.send(hello(sg))
        r = k.recv()["result"]
        assert r["via"] == "fd" and r["purpose"] == "kernel" and r["protocol"] == 1 and len(r["token"]) >= 43, r
        page = Page(k, sg, r["token"], r["nonce"])
        st, b = page.answer(page.request("g.bind", {}, {}))
        assert st == 200 and b["binding"] == "b1", (st, b)
        payload = {"code": "import sys\nx = 6 * 7\nprint('hello from', sys.implementation.name)\nx", "mode": "python"}
        st, a = page.answer(page.request("g.run", {"b": "b1"}, {"request": "r1", "epoch": 1, "payload": payload}))
        assert (st, a) == (202, {"request": "r1", "state": "admitted"}), (st, a)
        ev = page.events(page.request("g.events", {"b": "b1", "r": "r1", "after": 0}))
        text = "".join(e.get("text", "") for e in ev if e["type"] == "stream")
        assert text == "hello from cpython\n42\n" and ev[-1]["outcome"]["status"] == "ok", ev
        # (a proof for another path is refused: the htu is rebuilt from the ref, as on every transport)
        page.n += 1
        bad = sg.proof("GET", "https://local.sagebrush.invalid/api/compute/v1/bindings/b1/runs/zz", page.token, page.nonce)
        k.send({"id": "t%d" % page.n, "rpc": "g.record", "ref": {"b": "b1", "r": "r1"}, "auth": "DPoP " + page.token, "dpop": bad, "accept": "application/json"})
        assert page.answer("t%d" % page.n) == (401, {"error": "invalid_dpop_proof"})
        k.send({"unpair": True})
        assert k.closed_with() == (1000, "unpaired")
        assert k.wait() == 0
    finally:
        k.end()
        sg.close()


def test_relative_dir_runs_there():
    """--dir given relative (to the spawning host's cwd) is resolved once: the kernel runs, in that directory."""
    if not need_node():
        return
    import tempfile
    base = tempfile.mkdtemp(prefix="sb-fd-dir-")
    os.mkdir(os.path.join(base, "work"))
    sg, k = Signer(), Kernel("--dir", "work", cwd=base)
    try:
        k.send(hello(sg))
        r = k.recv()["result"]
        page = Page(k, sg, r["token"], r["nonce"])
        page.answer(page.request("g.bind", {}, {}))
        payload = {"code": "import os\nprint(os.getcwd())", "mode": "python"}
        st, a = page.answer(page.request("g.run", {"b": "b1"}, {"request": "r1", "epoch": 1, "payload": payload}))
        assert st == 202, (st, a)
        ev = page.events(page.request("g.events", {"b": "b1", "r": "r1", "after": 0}))
        text = "".join(e.get("text", "") for e in ev if e["type"] == "stream")
        assert ev[-1]["type"] == "terminal" and ev[-1]["outcome"]["status"] == "ok", ev
        assert os.path.realpath(text.strip()) == os.path.realpath(os.path.join(base, "work")), text
    finally:
        k.end()
        sg.close()
        shutil.rmtree(base, ignore_errors=True)


def test_dir_resolved_as_chdir_resolves_it():
    """--dir is the directory os.chdir reaches: a symlink then ".." follows the link (as CPython's chdir does), and a
    missing or non-directory component is refused (exit 2), never collapsed lexically to a directory beside it."""
    if not need_node():
        return
    import tempfile
    root = tempfile.mkdtemp(prefix="sb-fd-dir2-")
    launch, target = os.path.join(root, "launch"), os.path.join(root, "target")
    for d, mark in [(launch, "launch-work"), (target, "target-work")]:
        os.makedirs(os.path.join(d, "work"))
        with open(os.path.join(d, "work", "marker"), "w") as f:
            f.write(mark)
    os.makedirs(os.path.join(target, "sub"))
    os.symlink("../target/sub", os.path.join(launch, "link"))
    open(os.path.join(launch, "regular"), "w").close()
    try:
        sg, k = Signer(), Kernel("--dir", "link/../work", cwd=launch)
        try:
            k.send(hello(sg))
            r = k.recv()["result"]
            page = Page(k, sg, r["token"], r["nonce"])
            page.answer(page.request("g.bind", {}, {}))
            payload = {"code": "print(open('marker').read())", "mode": "python"}
            st, a = page.answer(page.request("g.run", {"b": "b1"}, {"request": "r1", "epoch": 1, "payload": payload}))
            assert st == 202, (st, a)
            ev = page.events(page.request("g.events", {"b": "b1", "r": "r1", "after": 0}))
            text = "".join(e.get("text", "") for e in ev if e["type"] == "stream")
            assert ev[-1]["type"] == "terminal" and ev[-1]["outcome"]["status"] == "ok", ev
            assert text.strip() == "target-work", text
        finally:
            k.end()
            sg.close()
        for bad in ["missing/../work", "regular/../work"]:
            sg, k = Signer(), Kernel("--dir", bad, cwd=launch)
            try:
                assert k.wait() == 2, bad
            finally:
                k.end()
                sg.close()
    finally:
        shutil.rmtree(root, ignore_errors=True)


def test_package_choice():
    """#5551: the test and its kernel child always import the same sagebrush: a foreign-ABI native doesn't count as a
    build; an inherited PYTHONPATH naming the source tree is dropped when the installed package is in use; a sagebrush
    already imported decides for both."""
    import tempfile
    import types
    g = globals()
    saved = (g["PY"], g["SOURCE_BUILT"], os.environ.get("PYTHONPATH"), sys.modules.get("sagebrush"), list(sys.path))
    root = tempfile.mkdtemp(prefix="sb-fd-choice-")
    try:
        os.mkdir(os.path.join(root, "sagebrush"))
        open(os.path.join(root, "sagebrush", "_native.cpython-39-x86_64-linux-gnu.so"), "w").close()
        assert not built(root), "a native built for another Python is no build for this one"
        open(os.path.join(root, "sagebrush", "_native" + _machinery.EXTENSION_SUFFIXES[0]), "w").close()
        assert built(root)
        g["PY"] = root
        sys.modules.pop("sagebrush", None)
        os.environ["PYTHONPATH"] = os.pathsep.join([root, "/other"])
        g["SOURCE_BUILT"] = False
        assert child_env()["PYTHONPATH"] == "/other", "the installed package: the inherited source entry is dropped"
        use_source()
        assert root not in sys.path
        g["SOURCE_BUILT"] = True
        assert child_env()["PYTHONPATH"] == os.pathsep.join([root, "/other"]), "the source tree first, once"
        # (a sagebrush this process already imported from elsewhere decides, even with the source tree built)
        sys.modules["sagebrush"] = types.SimpleNamespace(__file__="/elsewhere/site-packages/sagebrush/__init__.py")
        assert child_env()["PYTHONPATH"] == "/other"
        sys.modules["sagebrush"] = types.SimpleNamespace(__file__=os.path.join(root, "sagebrush", "__init__.py"))
        assert child_env()["PYTHONPATH"].split(os.pathsep)[0] == root
    finally:
        g["PY"], g["SOURCE_BUILT"] = saved[0], saved[1]
        if saved[2] is None:
            os.environ.pop("PYTHONPATH", None)
        else:
            os.environ["PYTHONPATH"] = saved[2]
        if saved[3] is None:
            sys.modules.pop("sagebrush", None)
        else:
            sys.modules["sagebrush"] = saved[3]
        sys.path[:] = saved[4]
        shutil.rmtree(root, ignore_errors=True)


def test_hello_refusals_close_the_stream():
    """A code or session hello is refused on the host's channel (1008), as is a wrong purpose; a first message that
    isn't the hello is a protocol error (1002)."""
    if not need_node():
        return
    sg = Signer()
    try:
        for over, code, msg in [({"code": "ABCD-EFGH"}, 1008, "a code or session hello on the host's channel"),
                                ({"session": "x"}, 1008, "a code or session hello on the host's channel"),
                                ({"purpose": "engine"}, 1008, 'this is a kernel\'s channel (purpose "kernel")')]:
            k = Kernel()
            try:
                k.send(hello(sg, **over))
                e = k.recv()
                assert e["error"]["data"]["code"] == "refused" and e["error"]["message"] == msg, e
                assert k.closed_with() == (code, msg)
                assert k.wait() == 1
            finally:
                k.end()
        k = Kernel()
        try:
            k.send({"jsonrpc": "2.0", "id": "x", "method": "run"})
            assert k.recv()["error"]["data"]["code"] == "protocol"
            assert k.closed_with()[0] == 1002
        finally:
            k.end()
    finally:
        sg.close()


def test_framing_strict():
    """A line that isn't UTF-8 closes 1007; malformed JSON (a key twice included) closes 1007; a line over the frame
    bound closes 1009, the unterminated case included."""
    for raw, close in [(b"\xff\xfe\n", (1007, "not UTF-8")), (b"{\"a\":1,\"a\":2}\n", (1007, "malformed JSON")), (b"not json\n", (1007, "malformed JSON"))]:
        k = Kernel()
        try:
            k.send_raw(raw)
            assert k.closed_with() == close, raw
        finally:
            k.end()
    use_source()
    from sagebrush.remote.pair import PAIR_LIMITS
    k = Kernel()
    try:
        try:
            k.send_raw(b"x" * (PAIR_LIMITS["frame"] + 10))
        except (BrokenPipeError, ConnectionResetError):
            pass
        assert k.closed_with()[0] == 1009
    finally:
        k.end()


def test_deep_nesting_closes_and_exits():
    """A line nested past the JSON parser's depth (well within the frame bound) closes 1007 and the process exits,
    before and after the hello; an unexpected error under the reader closes 1011, never a hang."""
    for line in [b"[" * 100000 + b"\n"]:
        k = Kernel()
        try:
            k.send_raw(line)
            assert k.closed_with() == (1007, "malformed JSON")
            assert k.wait() == 1
        finally:
            k.end()
    if not need_node():
        return
    sg, k = Signer(), Kernel()
    try:
        k.send(hello(sg))
        k.recv()
        k.send_raw(b"[" * 100000 + b"\n")
        assert k.closed_with() == (1007, "malformed JSON")
        assert k.wait() == 1
    finally:
        k.end()
        sg.close()


def test_reader_failure_never_hangs():
    """Any exception escaping the reader (here, the gateway's frame handler failing) closes 1011 and exits."""
    use_source()
    import asyncio as _a
    from sagebrush.remote import fd as F

    async def run():
        a, b = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        orig = F.FdServer.line
        F.FdServer.line = lambda self, text: (_ for _ in ()).throw(RuntimeError("boom"))
        try:
            task = _a.ensure_future(F.serve_fd(b))
            a.sendall(b"{}\n")
            code = await _a.wait_for(task, 20)
        finally:
            F.FdServer.line = orig
        data = b""
        a.settimeout(5)
        while b"\n" not in data:
            chunk = a.recv(65536)
            if not chunk:
                break
            data += chunk
        a.close()
        return code, json.loads(data.split(b"\n")[0])
    code, last = _a.run(run())
    assert code == 1 and last == {"close": 1011, "reason": "internal error"}, (code, last)


def test_host_end_and_stop():
    """The host ending its side closes 1000 and exits 0; SIGTERM closes 1001 and exits 1."""
    k = Kernel()
    try:
        k.host.shutdown(socket.SHUT_WR)
        assert k.closed_with() == (1000, "the host ended the stream")
        assert k.wait() == 0
    finally:
        k.end()
    k = Kernel()
    try:
        time.sleep(0.5)
        k.p.send_signal(signal.SIGTERM)
        assert k.closed_with() == (1001, "the kernel was stopped")
        assert k.wait() == 1
    finally:
        k.end()


def test_arguments():
    """--pages (the shared session's multiplexing) is refused, as src/gateway-fd.ts refuses it; so are an fd below 3
    and one that isn't a connected Unix socket."""
    env = child_env()
    for args, words in [(["--gateway-fd", "3", "--pages"], "unknown argument --pages"), (["--gateway-fd", "2"], "3 or above")]:
        r = subprocess.run([sys.executable, "-m", "sagebrush.remote.fd", *args], env=env, capture_output=True, text=True, timeout=60)
        assert r.returncode != 0 and words in r.stderr, (args, r.returncode, r.stderr)
    r = subprocess.run([sys.executable, "-m", "sagebrush.remote.fd", "--gateway-fd", "77"], env=env, capture_output=True, text=True, timeout=60)
    assert r.returncode == 2 and "fd 77 isn't open" in r.stderr, r.stderr


def test_lone_surrogate_output_stays_valid_utf8():
    """A kernel's output holding a lone surrogate goes out escaped (\\udxxx inside the JSON string), so every line is
    valid UTF-8 for a strict host, as src/gateway-fd.ts's JSON.stringify writes it."""
    if not need_node():
        return
    sg, k = Signer(), Kernel()
    try:
        k.send(hello(sg))
        r = k.recv()["result"]
        page = Page(k, sg, r["token"], r["nonce"])
        page.answer(page.request("g.bind", {}, {}))
        payload = {"code": "print('a\\ud800b')", "mode": "python"}
        page.answer(page.request("g.run", {"b": "b1"}, {"request": "r1", "epoch": 1, "payload": payload}))
        raw = []
        orig = k.recv

        def recv():
            while b"\n" not in k.buf:
                chunk = k.host.recv(65536)
                if not chunk:
                    raise EOFError
                k.buf += chunk
            line, k.buf = k.buf.split(b"\n", 1)
            raw.append(line)
            return json.loads(line)
        k.recv = recv
        ev = page.events(page.request("g.events", {"b": "b1", "r": "r1", "after": 0}))
        k.recv = orig
        for line in raw:
            line.decode("utf-8")  # (strict: raises on a lone surrogate's bytes)
        text = "".join(e.get("text", "") for e in ev if e["type"] == "stream")
        assert text == "a\ud800b\n", repr(text)
    finally:
        k.end()
        sg.close()


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            f()
            print("ok", name)
    print("all remote fd tests passed")
