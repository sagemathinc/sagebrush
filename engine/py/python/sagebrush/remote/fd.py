"""`python -m sagebrush.remote.fd --gateway-fd N [--dir DIR]`: the native CPython kernel for ONE page whose transport
is the connected Unix stream socket inherited as fd N, the same protocol `sagebrush --gateway-fd N` speaks
(src/gateway-fd.ts), so the agent host's kernel provider (sagebrush-agent's kernel-provider.mjs, `kernel_cmd`) can
run a real CPython (torch, CUDA) behind the page it already serves.  The host spawns it per kernel stream with stdio
[ignore, pipe, pipe, pipe] and N = 3, and appends `--gateway-fd 3 [--dir <kernel_workdir>]` to `kernel_cmd`.

The host's channel has already authenticated the person (its Noise session, the host-scope grant), so there is no
pairing code or remembered session here: a code or session hello is refused.  A page key is still
required, and binds every request's DPoP proof.  Everything after the hello is the gateway's (gateway.py), unchanged:
DPoP on every request bound to this process's token and the page's key, the fence, the bounds.

Framing (as src/gateway-fd.ts): one JSON message per line, both ways, each line at most PAIR_LIMITS["frame"] bytes in
(longer: close 1009), strict UTF-8 (else 1007) and strict JSON (else 1007).
  in:  the hello {jsonrpc: "2.0", id, method: "hello", params: {protocol: 1, purpose: "kernel", jwk, jkt}}, first,
       within PAIR_LIMITS["helloMs"] (else 1008); then gateway frames {id, rpc, ref, auth, dpop, accept, body?},
       {cancel: "t<n>"} and {unpair: true}
  out: the hello's answer {jsonrpc, id, result: {protocol: 1, purpose: "kernel", via: "fd", token, nonce,
       limits: {frame}}} or its error; the gateway's answers, chunks and control frames; and last, once,
       {close: code, reason}
Output goes through a gate: an answer that would put more than PAIR_LIMITS["outData"] bytes in the socket's unsent
buffer closes the transport (1013); the close line is given GATE_DRAIN_S to leave, then the process exits, 0 after a
close 1000 and 1 otherwise.  `--pages` (the shared session's multiplexing, design/shared-kernel-session.md) isn't
implemented here, as in src/gateway-fd.ts: it is refused.
"""

# Only the older fleet page (/agents/fleet/) still uses this; it goes with that page once the new hosts are on in production, so build nothing on it.

import argparse
import asyncio
import base64
import hashlib
import json
import os
import re
import secrets
import signal
import socket
import stat
import sys
import time

from sagebrush._native import remote as _es256
from sagebrush.remote.gateway import Gateway, drain_groups

GATE_DRAIN_S = 2.0
# (a lone surrogate, which the gateway's ensure_ascii=False JSON can carry from a kernel's output, as its \\uXXXX
#  escape: the line stays valid JSON and valid UTF-8 for a strict reader, as JavaScript's JSON.stringify writes it)
_LONE = re.compile(r"[\ud800-\udfff]")
READ_CHUNK = 64 * 1024
PAIR_LIMITS = {
    "helloMs": 30_000,        # from the start to the hello
    "frame": int(2.25 * 1024 * 1024) + 64 * 1024,  # a message: a run's body and its envelope
    "outData": 7 * 1024 * 1024,   # the stream's unsent output plus an answer
    "outTotal": 8 * 1024 * 1024,  # ... plus a control message's (room for the 1013 close)
    "keyChars": 64,           # jkt and the key's x and y, before any other check of them
}
_B64URL43 = re.compile(r"[A-Za-z0-9_-]{43}")


def b64url(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode("ascii")


def jwk_thumbprint(jwk):
    """The RFC 7638 thumbprint of an EC P-256 public JWK: SHA-256 over {crv, kty, x, y} in that order."""
    canon = json.dumps({"crv": jwk["crv"], "kty": jwk["kty"], "x": jwk["x"], "y": jwk["y"]}, separators=(",", ":"))
    return b64url(hashlib.sha256(canon.encode("utf-8")).digest())


def _canonical32(c):
    """32 bytes as canonical base64url: 43 characters, the last one's unused bits zero."""
    if not isinstance(c, str) or not _B64URL43.fullmatch(c):
        return False
    try:
        raw = base64.urlsafe_b64decode(c + "=")
    except ValueError:
        return False
    return len(raw) == 32 and b64url(raw) == c


def strict_json(text):
    """Strict JSON: valid JSON with no key twice in an object, no NaN or Infinity, or ValueError."""
    def pairs(items):
        d = {}
        for k, v in items:
            if k in d:
                raise ValueError("a key twice")
            d[k] = v
        return d

    def const(name):
        raise ValueError("not JSON: %s" % name)
    return json.loads(text, object_pairs_hook=pairs, parse_constant=const)


def page_key_error(p, stats=None):
    """Why the hello's DPoP key (params jwk and jkt) is refused, or None: lengths first, then the shape, canonical
    base64url, a point on P-256, and only then the thumbprint (the one costly step, counted in stats)."""
    jwk = p.get("jwk")
    jx = jwk.get("x") if isinstance(jwk, dict) else None
    jy = jwk.get("y") if isinstance(jwk, dict) else None

    def too_long(v):
        return isinstance(v, str) and len(v) > PAIR_LIMITS["keyChars"]
    if too_long(p.get("jkt")) or too_long(jx) or too_long(jy):
        return "the page's key is too long"
    if not (isinstance(jwk, dict) and sorted(jwk) == ["crv", "kty", "x", "y"] and jwk["kty"] == "EC" and jwk["crv"] == "P-256"
            and isinstance(jx, str) and isinstance(jy, str)):
        return "the page's key must be an EC P-256 public key"
    if not (isinstance(p.get("jkt"), str) and _B64URL43.fullmatch(p["jkt"]) and _canonical32(jx) and _canonical32(jy)):
        return "the page's key is not canonical base64url"
    if not _es256.es256_key_ok(base64.urlsafe_b64decode(jx + "="), base64.urlsafe_b64decode(jy + "=")):
        return "the page's key isn't a point on P-256"
    if stats is not None:
        stats["thumbprints"] += 1
    if p["jkt"] != jwk_thumbprint(jwk):
        return "the key's thumbprint doesn't match"
    return None


class RealTimers:
    def now(self):
        return int(time.time() * 1000)

    def set_timeout(self, fn, ms):
        return asyncio.get_running_loop().call_later(ms / 1000, fn)

    def clear_timeout(self, h):
        if h is not None:
            h.cancel()


def close_other_fds(keep):
    """Every inherited fd above 2 except keep closed (the kernel holds only stdio and its stream); or
    RuntimeError, and it doesn't start (fail closed).  An fd can outlive a sweep bounded by any limit (a parent
    may lower RLIMIT_NOFILE, soft and hard, after opening it), so the process's own fd table is the authority: the fds
    below keep go first (freeing a slot for the listing), then the table is listed (/proc/self/fd, else /dev/fd) and
    each fd in it but stdio and keep closed, and listed again to prove only those remain.  If no table can be listed
    (no /proc or /dev/fd, or EMFILE with every slot under a lowered limit held), nothing proves a high inherited fd is
    gone, so it refuses to start."""
    os.closerange(3, keep)

    def listing():
        for table in ("/proc/self/fd", "/dev/fd"):
            try:
                return [int(x) for x in os.listdir(table)]
            except (OSError, ValueError):
                continue
        return None

    listed = listing()
    if listed is None:
        raise RuntimeError("the process's fd table can't be listed, so an inherited fd might stay open")
    for fd in listed:
        if fd > 2 and fd != keep:
            try:
                os.close(fd)
            except OSError:
                pass  # (the listing's own fd, already gone)
    left = listing()
    if left is None:
        raise RuntimeError("the process's fd table can't be listed, so an inherited fd might stay open")
    # (the second listing holds one fd of its own while it reads: it is closed by the time it returns, so whatever is
    #  still open now is one of the listed fds; any above 2 but keep is a leak)
    still = [fd for fd in left if fd > 2 and fd != keep]
    still = [fd for fd in still if _is_open(fd)]
    if still:
        raise RuntimeError("inherited fds still open after closing: %s" % ", ".join(map(str, sorted(still))))


def _is_open(fd):
    try:
        os.fstat(fd)
        return True
    except OSError:
        return False


def take_stream_fd(n):
    """fd n as a socket, if it is a connected AF_UNIX SOCK_STREAM socket, made non-inheritable; or ValueError."""
    try:
        st = os.fstat(n)
    except OSError:
        raise ValueError("fd %d isn't open" % n)
    if not stat.S_ISSOCK(st.st_mode):
        raise ValueError("fd %d isn't a socket" % n)
    try:
        s = socket.socket(fileno=n)
    except OSError as e:
        raise ValueError("fd %d isn't a usable socket (%s)" % (n, e))
    try:
        if s.family != socket.AF_UNIX or s.type != socket.SOCK_STREAM:
            raise ValueError("fd %d isn't a Unix stream socket" % n)
        if getattr(socket, "SO_ACCEPTCONN", None) is not None and s.getsockopt(socket.SOL_SOCKET, socket.SO_ACCEPTCONN):
            raise ValueError("fd %d is a listening socket, not a connected one" % n)
        try:
            s.getpeername()
        except OSError:
            raise ValueError("fd %d isn't a connected socket" % n)
        s.set_inheritable(False)
    except BaseException:
        s.detach()
        raise
    return s


class FdConn:
    """The one transport, shaped as the gateway's conn (closed, token, jkt, send_text, fits, close)."""

    def __init__(self, transport, on_close, caps=None):
        self.transport = transport
        self.on_close = on_close
        self.caps = caps or {"data": PAIR_LIMITS["outData"], "total": PAIR_LIMITS["outTotal"]}
        self.closed = False
        self.paired = False
        self.token = None
        self.jkt = None

    def _buffered(self):
        try:
            return self.transport.get_write_buffer_size()
        except Exception:
            return 0

    def _write(self, line, kind):
        if self.closed:
            return False
        data = _LONE.sub(lambda m: "\\u%04x" % ord(m.group()), line).encode("utf-8") + b"\n"
        if self._buffered() + len(data) <= (self.caps["data"] if kind == "data" else self.caps["total"]):
            self.transport.write(data)
            return True
        if kind == "data":
            self.close(1013, "the page isn't reading its answers")
        else:
            self._end(1013)
        return False

    def fits(self, n, kind):
        return not self.closed and self._buffered() + n + 1 <= (self.caps["data"] if kind == "data" else self.caps["total"])

    def send_text(self, text, kind):
        return self._write(text, kind)

    def send(self, obj):
        self._write(json.dumps(obj, separators=(",", ":")), "data")

    def close(self, code, reason=""):
        if self.closed:
            return
        self._write(json.dumps({"close": code, "reason": reason[:120]}, separators=(",", ":")), "control")
        self._end(code)

    def _end(self, code):
        if self.closed:
            return
        self.closed = True
        self.on_close(code)


class FdServer:
    """The gateway's view of its server: the timers and the paired conn (none until the hello)."""

    def __init__(self, conn, cwd=None, port=None, err=None):
        self.conn = conn
        self.paired_conn = None
        self.stats = {"thumbprints": 0}
        self.timers = RealTimers()
        self.err = err or (lambda s: sys.stderr.write(s))
        self.gateway = Gateway(self, port=port, cwd=cwd)
        self.hello_timer = self.timers.set_timeout(self._too_slow, PAIR_LIMITS["helloMs"])

    def _too_slow(self):
        if not self.conn.paired:
            self.conn.close(1008, "no hello in time")

    def _refuse(self, rid, kind, message):
        self.conn.send({"jsonrpc": "2.0", "id": rid if isinstance(rid, str) else None,
                        "error": {"code": -32000, "message": message, "data": {"code": kind, "message": message}}})
        self.conn.close(1008 if kind == "refused" else 1002, message)

    def line(self, text):
        """One line from the host."""
        if self.conn.closed:
            return
        if len(text.encode("utf-8", "surrogatepass")) > PAIR_LIMITS["frame"]:
            return self.conn.close(1009, "message too big")
        try:
            msg = strict_json(text)
        except (ValueError, RecursionError):  # (a line nested past the parser's depth too)
            return self.conn.close(1007, "malformed JSON")
        if not self.conn.paired:
            return self._hello(msg)
        plain = isinstance(msg, dict)
        if plain and msg.get("unpair") is True and len(msg) == 1:
            self.gateway.shutdown()
            return self.conn.close(1000, "unpaired")
        if plain and len(msg) == 1 and "cancel" in msg:
            return self.gateway.cancel(self.conn, msg["cancel"])
        if plain and "id" in msg:
            return self.gateway.frame(self.conn, msg)
        return self.conn.close(1002, "not a message of this protocol")

    def _hello(self, msg):
        ok = (isinstance(msg, dict) and msg.get("jsonrpc") == "2.0" and isinstance(msg.get("id"), str) and msg.get("method") == "hello"
              and isinstance(msg.get("params"), dict))
        rid = msg.get("id") if isinstance(msg, dict) else None
        if not ok:
            return self._refuse(rid, "protocol", "the first message must be the hello")
        p = msg["params"]
        if p.get("protocol") != 1 or isinstance(p.get("protocol"), bool):
            return self._refuse(rid, "protocol", "protocol 1 only")
        # (the transport is the trust: the host authenticated the person, so a code or a session here is refused; a
        #  page key is still required, and binds every request's DPoP proof)
        if "code" in p or "session" in p:
            return self._refuse(rid, "refused", "a code or session hello on the host's channel")
        if p.get("purpose") != "kernel":
            return self._refuse(rid, "refused", "this is a kernel's channel (purpose \"kernel\")")
        bad = page_key_error(p, self.stats)
        if bad:
            return self._refuse(rid, "refused", bad)
        self.timers.clear_timeout(self.hello_timer)
        c = self.conn
        c.paired = True
        c.jkt = p["jkt"]
        c.token = b64url(secrets.token_bytes(32))  # (this process's and this key's; never written anywhere)
        self.paired_conn = c
        self.gateway.socket_paired(c)
        self.err("A page is paired (fd).\n")
        c.send({"jsonrpc": "2.0", "id": rid, "result": {"protocol": 1, "purpose": "kernel", "via": "fd", "token": c.token,
                                                        "nonce": self.gateway.current_nonce(), "limits": {"frame": PAIR_LIMITS["frame"]}}})

    def stop(self):
        """The transport ended or closed: the binding fenced and the kernel ended."""
        self.timers.clear_timeout(self.hello_timer)
        if self.paired_conn is not None:
            self.gateway.socket_lost(self.paired_conn)
        self.paired_conn = None
        self.gateway.shutdown()


async def serve_fd(sock, cwd=None, port=None, caps=None):
    """Serve one page on the connected socket `sock` until it closes; the exit status (0 after a close 1000)."""
    loop = asyncio.get_running_loop()
    reader, writer = await asyncio.open_unix_connection(sock=sock, limit=PAIR_LIMITS["frame"] + READ_CHUNK)
    closed_with = []
    done = asyncio.Event()

    def on_close(code):
        closed_with.append(code)
        done.set()

    conn = FdConn(writer.transport, on_close, caps)
    server = FdServer(conn, cwd=cwd, port=port)
    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        try:
            loop.add_signal_handler(sig, lambda: conn.close(1001, "the kernel was stopped"))
        except (NotImplementedError, RuntimeError):
            pass

    async def read_lines():
        # (bytes, split on "\n" and each line decoded strictly: a line that isn't UTF-8 closes 1007, never a U+FFFD the
        #  gateway would then accept)
        buf = bytearray()
        while not conn.closed:
            try:
                chunk = await reader.read(READ_CHUNK)
            except (ConnectionError, OSError):
                return conn.close(1011, "the stream broke")
            if not chunk:
                return conn.close(1000, "the host ended the stream")
            buf += chunk
            while not conn.closed:
                i = buf.find(b"\n")
                if i < 0:
                    break
                line = bytes(buf[:i])
                del buf[:i + 1]
                if not line:
                    continue
                if len(line) > PAIR_LIMITS["frame"]:
                    return conn.close(1009, "message too big")
                try:
                    text = line.decode("utf-8")
                except UnicodeDecodeError:
                    return conn.close(1007, "not UTF-8")
                server.line(text)
            # (a line still unterminated past the frame bound is refused now, not buffered without end)
            if len(buf) > PAIR_LIMITS["frame"]:
                return conn.close(1009, "message too big")

    reading = asyncio.ensure_future(read_lines())

    def read_ended(task):
        # (the reader ending with anything unexpected (from the parser, the gateway, anywhere under server.line) closes
        #  the stream, so `done` is always set and the process always exits: never a kernel left hanging)
        if not task.cancelled() and task.exception() is not None:
            conn.close(1011, "internal error")
    reading.add_done_callback(read_ended)
    await done.wait()
    reading.cancel()
    server.stop()
    # (the close line leaves, or GATE_DRAIN_S passes: a host that stopped reading doesn't hold the process)
    try:
        await asyncio.wait_for(writer.drain(), GATE_DRAIN_S)
    except Exception:
        pass
    writer.close()
    try:
        await drain_groups(3.0)
    except Exception:
        pass
    return 0 if closed_with and closed_with[0] == 1000 else 1


_FD = re.compile(r"(?:[3-9]|[1-9][0-9]{1,9})")


def parse_args(argv):
    """`--gateway-fd N [--dir DIR]`; or SystemExit with the reason, as src/gateway-fd.ts refuses an unknown argument
    (`--pages` among them)."""
    ap = argparse.ArgumentParser(prog="python -m sagebrush.remote.fd", add_help=False, allow_abbrev=False)
    ap.add_argument("--gateway-fd", required=True)
    ap.add_argument("--dir")
    a, extra = ap.parse_known_args(argv)
    if extra:
        raise SystemExit("sagebrush.remote.fd: unknown argument %s" % extra[0])
    if not _FD.fullmatch(a.gateway_fd) or int(a.gateway_fd) > 2 ** 31 - 1:
        raise SystemExit("sagebrush.remote.fd: --gateway-fd takes the protocol's file descriptor, 3 or above")
    return int(a.gateway_fd), a.dir


def main(argv=None):
    fd, cwd = parse_args(sys.argv[1:] if argv is None else argv)
    try:
        sock = take_stream_fd(fd)
        close_other_fds(fd)
    except (ValueError, RuntimeError) as e:
        sys.stderr.write("sagebrush.remote.fd: %s\n" % e)
        return 2
    if cwd:
        # (the directory os.chdir reaches, as the filesystem resolves it (a symlink then "..", a missing or non-directory
        #  component refused as chdir refuses it), and the kernel child is started in that same resolved directory: a
        #  relative --dir is never applied a second time from inside it, nor collapsed lexically before resolution)
        try:
            os.chdir(cwd)
        except OSError as e:
            sys.stderr.write("sagebrush.remote.fd: --dir %s: %s\n" % (cwd, e.strerror or e))
            return 2
        cwd = os.getcwd()
    return asyncio.run(serve_fd(sock, cwd=cwd))


if __name__ == "__main__":
    sys.exit(main())
