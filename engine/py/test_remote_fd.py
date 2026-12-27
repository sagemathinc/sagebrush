"""The native CPython kernel over the agent host's fd transport (sagebrush.remote.fd), end to end: the host's side of a
connected Unix socket as the page (its key from Node's WebCrypto, remote_test_signer.mjs), the process as the agent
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
    """The page's key (Node's WebCrypto)."""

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

    def __init__(self, *extra, cwd=None, inherit=()):
        self.host, child = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        env = child_env()
        self.p = subprocess.Popen([sys.executable, "-m", "sagebrush.remote.fd", "--gateway-fd", str(child.fileno()), *extra],
                                  pass_fds=[child.fileno(), *inherit], env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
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
    from sagebrush.remote.fd import PAIR_LIMITS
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


def test_page_key():
    """page_key_error by itself: each refusal of a hello's key (the length before any other check, the shape, canonical
    base64url, a point on the curve, the thumbprint), and a good key taken."""
    if not need_node():
        return
    from sagebrush.remote import fd as F
    sg = Signer()
    try:
        x, y = sg.jwk["x"], sg.jwk["y"]

        def keyed(x, y, **over):
            jwk = {"kty": "EC", "crv": "P-256", "x": x, "y": y, **over}
            return {"jwk": jwk, "jkt": F.jwk_thumbprint(jwk)}
        abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
        loose = x[:-1] + abc[abc.index(x[-1]) ^ 1]  # (an unused bit set)
        assert base64.urlsafe_b64decode(loose + "=") == base64.urlsafe_b64decode(x + "=") and loose != x
        zero, long = F.b64url(bytes(32)), "A" * (F.PAIR_LIMITS["keyChars"] + 1)  # ((0, 0) isn't on P-256)
        stats = {"thumbprints": 0}
        for p, why in [
            (keyed(x, y), None),
            (keyed(zero, zero), "the page's key isn't a point on P-256"),
            (keyed(loose, y), "the page's key is not canonical base64url"),
            ({**keyed(x, y), "jkt": long}, "the page's key is too long"),
            (keyed(long, y), "the page's key is too long"),
            (keyed(x, long), "the page's key is too long"),
            (keyed(x, y, crv="P-384"), "the page's key must be an EC P-256 public key"),
            (keyed(x, y, d="x"), "the page's key must be an EC P-256 public key"),
            ({"jkt": sg.jkt}, "the page's key must be an EC P-256 public key"),
            ({**keyed(x, y), "jkt": F.b64url(bytes(32))}, "the key's thumbprint doesn't match"),
        ]:
            assert F.page_key_error(p, stats) == why, (why, F.page_key_error(p))
        assert stats["thumbprints"] == 2, stats  # (only the good key and the wrong thumbprint got that far)
    finally:
        sg.close()


def test_strict_json():
    from sagebrush.remote import fd as F
    assert F.strict_json('{"a": [1, null]}') == {"a": [1, None]}
    for bad in ('{"a": 1, "a": 2}', '{"b": {"a": 1, "a": 2}}', "[NaN]", "[Infinity]", "{"):
        try:
            F.strict_json(bad)
        except ValueError:
            continue
        raise AssertionError("%s was taken" % bad)


def test_fd_refused():
    """What take_stream_fd refuses: anything but a connected Unix stream socket, left as it was found."""
    from sagebrush.remote import fd as F

    def refused(fd, words):
        try:
            F.take_stream_fd(fd)
        except ValueError as e:
            assert words in str(e), (words, e)
        else:
            raise AssertionError("fd %d was taken" % fd)
    r, w = os.pipe()
    d1, d2 = socket.socketpair(socket.AF_UNIX, socket.SOCK_DGRAM)
    lone = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    lis = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    path = "/tmp/sb-stream-fd-%d" % os.getpid()
    lis.bind(path)
    lis.listen(1)
    try:
        refused(r, "isn't a socket")
        refused(d1.fileno(), "isn't a Unix stream socket")
        refused(lone.fileno(), "isn't a connected socket")
        refused(lis.fileno(), "listening")
        closed = os.dup(r)
        os.close(closed)
        refused(closed, "isn't open")
        for s in (d1, lone, lis):
            os.fstat(s.fileno())  # (a refused fd is left as it was found)
        a, b = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        a.set_inheritable(True)
        s = F.take_stream_fd(a.detach())
        assert s.family == socket.AF_UNIX and s.type == socket.SOCK_STREAM and not s.get_inheritable()
        s.close()
        b.close()
    finally:
        for x in (r, w):
            os.close(x)
        for s in (d1, d2, lone, lis):
            s.close()
        os.unlink(path)


def test_inherited_pipe_closed():
    """The command as a process: a pipe it inherited besides its stream is closed at start (its reader sees EOF while
    the process runs), and the stream still answers."""
    r, w = os.pipe()
    k = Kernel(inherit=[w])
    try:
        os.close(w)
        os.set_blocking(r, False)
        end = time.monotonic() + 60
        while True:
            try:
                assert os.read(r, 1) == b""
                break
            except BlockingIOError:
                assert time.monotonic() < end, "the inherited pipe stayed open"
                time.sleep(0.02)
        assert k.p.poll() is None, "the pipe closed only because the process ended"
        k.host.shutdown(socket.SHUT_WR)
        assert k.closed_with() == (1000, "the host ended the stream")
        assert k.wait() == 0
    finally:
        os.close(r)
        k.end()


def test_close_other_fds_beyond_lowered_limit():
    """An fd inherited above a lowered RLIMIT_NOFILE (soft and hard) is still closed; the kept fd survives."""
    import subprocess
    code = (
        "import os, resource, sys\n"
        "from sagebrush.remote import fd as F\n"
        "r, w = os.pipe()\n"
        "os.dup2(r, 100); os.dup2(w, 7)\n"
        "resource.setrlimit(resource.RLIMIT_NOFILE, (50, 50))\n"
        "F.close_other_fds(7)\n"
        "try:\n    os.fstat(100); sys.exit('fd 100 survived')\nexcept OSError: pass\n"
        "os.fstat(7)\n"
        "print('ok')\n")
    p = subprocess.run([sys.executable, "-c", code], env=child_env(), capture_output=True, text=True, timeout=60)
    assert p.returncode == 0 and p.stdout.strip() == "ok", (p.returncode, p.stdout, p.stderr)


def test_close_other_fds_refuses_when_table_unlistable():
    """When the fd table can't be listed (EMFILE with every slot under a lowered limit held, or no
    /proc and no /dev/fd), close_other_fds refuses (RuntimeError) rather than start with a possibly leaked fd, and the
    command exits 2.  The listing failure is forced (os.listdir raising EMFILE), since whether a real full table gives
    EMFILE depends on the kernel; a second row runs the real lowered-limit case and accepts only a refusal or fd 100
    actually closed."""
    import subprocess
    forced = (
        "import errno, os, sys\n"
        "from sagebrush.remote import fd as F\n"
        "r, w = os.pipe(); os.dup2(r, 100); os.dup2(w, 9)\n"
        "def boom(path='.'):\n    raise OSError(errno.EMFILE, 'Too many open files')\n"
        "os.listdir = boom\n"
        "try:\n    F.close_other_fds(9)\nexcept RuntimeError as e:\n    print('refused')\nelse:\n    print('started')\n")
    p = subprocess.run([sys.executable, "-c", forced], env=child_env(), capture_output=True, text=True, timeout=60)
    assert p.returncode == 0 and p.stdout.strip() == "refused", (p.returncode, p.stdout, p.stderr)
    real = (
        "import os, resource, sys\n"
        "from sagebrush.remote import fd as F\n"
        "r, w = os.pipe(); os.dup2(r, 100); os.dup2(w, 3); os.close(r); os.close(w)\n"
        "resource.setrlimit(resource.RLIMIT_NOFILE, (4, 4))\n"
        "try:\n    F.close_other_fds(3)\nexcept RuntimeError:\n    print('refused'); sys.exit(0)\n"
        "try:\n    os.fstat(100)\nexcept OSError:\n    print('closed'); sys.exit(0)\n"
        "print('ran with fd 100 open')\n")
    p = subprocess.run([sys.executable, "-c", real], env=child_env(), capture_output=True, text=True, timeout=60)
    assert p.returncode == 0 and p.stdout.strip() in ("refused", "closed"), (p.returncode, p.stdout, p.stderr)


def aio(f):
    import functools
    return functools.wraps(f)(lambda: asyncio.run(f()))


@aio
async def test_drain_groups():
    """The exit awaits the escalation: a group that ignores SIGTERM is empty once
    drain_groups returns (its SIGKILL at 2 s, or at the 3 s deadline), and a group that obeys SIGTERM returns at once."""
    from sagebrush.remote import gateway as G
    for script, slow in (("trap '' TERM; sleep 30 & wait", True), ("sleep 30 & wait", False)):
        p = await asyncio.create_subprocess_exec("sh", "-c", script, start_new_session=True)
        await asyncio.sleep(0.2)
        assert G._group_members(p.pid), script
        t0 = time.monotonic()
        G._kill_tree(p.pid)
        left = await G.drain_groups(3.0)
        took = time.monotonic() - t0
        assert not G._group_members(p.pid) and p.pid not in G.ENDING_GROUPS, (script, left)
        assert (1.5 < took < 3.5) if slow else took < 1.0, (script, took)
        await p.wait()
    # (the 2 s SIGKILL firing just before a drain, in the same tick: the drain still waits for the group to be empty;
    # it isn't taken out of ENDING_GROUPS by the kill, only by the drain once empty)
    loop = asyncio.get_running_loop()
    real_later, timers = loop.call_later, []
    loop.call_later = lambda delay, fn, *a: (timers.append(fn), real_later(delay, fn, *a))[1]
    try:
        p = await asyncio.create_subprocess_exec("sh", "-c", "trap '' TERM; sleep 30 & wait", start_new_session=True)
        await asyncio.sleep(0.2)
        G._kill_tree(p.pid)
    finally:
        loop.call_later = real_later
    # (the tree's own SIGKILL, now, while the group's membership still reports alive: the kill must not take it out)
    real_members = G._group_members
    G._group_members = lambda g: [g] if g == p.pid else real_members(g)
    try:
        timers[-1]()
        assert p.pid in G.ENDING_GROUPS, "the kill took the group out before it was empty"
    finally:
        G._group_members = real_members
    assert await G.drain_groups(3.0) == []
    assert not G._group_members(p.pid) and p.pid not in G.ENDING_GROUPS
    await p.wait()
    # (no drain at all: the killed group is still taken out of ENDING_GROUPS promptly, once empty, so no stale pgid
    # stays for the kernel's lifetime; a second kill of it is harmless)
    p = await asyncio.create_subprocess_exec("sh", "-c", "trap '' TERM; sleep 30 & wait", start_new_session=True)
    await asyncio.sleep(0.2)
    G._kill_tree(p.pid)
    assert p.pid in G.ENDING_GROUPS
    end = time.monotonic() + 3.5  # (the 2 s SIGKILL, then a 50 ms check: a bound on this wait, not a timeout raised)
    while p.pid in G.ENDING_GROUPS:
        assert time.monotonic() < end, "a killed group stayed in ENDING_GROUPS"
        await asyncio.sleep(0.05)
    assert not G._group_members(p.pid)
    G._forget_when_empty(p.pid, asyncio.get_running_loop())  # (idempotent: already out)
    await p.wait()
    # (a group is ended once, and the delayed SIGKILL never signals a pgid no longer ending)
    sent = []
    real_killpg = os.killpg
    os.killpg = lambda g, sig: (sent.append((g, sig)), real_killpg(g, sig))[1]
    real_later, timers = loop.call_later, []
    try:
        p = await asyncio.create_subprocess_exec("sh", "-c", "trap '' TERM; sleep 30 & wait", start_new_session=True)
        await asyncio.sleep(0.2)
        loop.call_later = lambda delay, fn, *a: (timers.append(fn), real_later(delay, fn, *a))[1]
        G._kill_tree(p.pid)
        G._kill_tree(p.pid)  # (terminate() and the run's exit both end it)
        loop.call_later = real_later
        assert sent == [(p.pid, signal.SIGTERM)] and len(timers) == 1, (sent, timers)
        assert await G.drain_groups(0.3) == [p.pid] and p.pid not in G.ENDING_GROUPS  # (SIGKILLed at the deadline, out)
        sent.clear()
        timers[0]()  # (the 2 s timer, after the drain took the group out: possibly a reused pgid by now)
        assert sent == [], sent
    finally:
        os.killpg = real_killpg
        loop.call_later = real_later
    await p.wait()
    # A group still alive at drain's deadline, before the tree's own SIGKILL at 2 s, is SIGKILLed by drain
    p = await asyncio.create_subprocess_exec("sh", "-c", "trap '' TERM; sleep 30 & wait", start_new_session=True)
    await asyncio.sleep(0.2)
    G._kill_tree(p.pid)
    assert await G.drain_groups(0.3) == [p.pid]
    end = time.monotonic() + 0.5
    while G._group_members(p.pid):
        assert time.monotonic() < end, "drain left the group alive"
        await asyncio.sleep(0.02)
    await p.wait()


def test_forget_when_empty_rechecks():
    """A killed group is checked at once, then every 50 ms while it still has members, and
    taken out on the first check that finds it empty; at most 100 rechecks (5 s), after which it stays for the exit's
    drain.  Driven with a stub membership and a loop that only records its timers."""
    from sagebrush.remote import gateway as G

    class Loop:
        def __init__(self):
            self.timers = []

        def call_later(self, delay, fn, *a):
            self.timers.append((delay, fn, a))

    def run(alive_checks):
        pgid = 2 ** 30 + 7  # (no such group: only the stub answers for it)
        checks = []
        real = G._group_members
        G._group_members = lambda g: (checks.append(g), [g] if len(checks) <= alive_checks else [])[1] if g == pgid else real(g)
        loop = Loop()
        G.ENDING_GROUPS.add(pgid)
        try:
            G._forget_when_empty(pgid, loop)
            while loop.timers:
                delay, fn, a = loop.timers.pop(0)
                assert delay == 0.05, delay
                fn(*a)
            return len(checks), pgid in G.ENDING_GROUPS
        finally:
            G._group_members = real
            G.ENDING_GROUPS.discard(pgid)
    for k in (0, 1, 3):
        n, kept = run(k)
        assert (n, kept) == (k + 1, False), (k, n, kept)  # (taken out on check k + 1, after k timers of 50 ms)
    n, kept = run(10 ** 6)
    assert (n, kept) == (101, True), (n, kept)  # (the first check, then 100 rechecks: then left for the drain)


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            f()
            print("ok", name)
    print("all remote fd tests passed")
