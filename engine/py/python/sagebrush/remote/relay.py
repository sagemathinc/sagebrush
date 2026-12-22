"""`sagebrush remote`: this computer as a runner for its account's sagebrush.space pages, through the cloud relay
(design remote-v1 §2-§5 and §13.6; build step b3b).  The runner dials out, so it works behind NAT and proxies; the
gateway (gateway.py) and the kernel child (child.py) are the loopback runner's, unchanged.

One outbound WebSocket, wss://<origin>/api/remote/v1/runner, RFC 6455 as a client (masked frames, server frames
unmasked, text only, no extensions), over `ssl` (and an HTTP CONNECT proxy from HTTPS_PROXY, honouring NO_PROXY):

  - its upgrade is authenticated by the enrolled key (keys.py): a challenge from POST /api/remote/v1/challenge,
    signed (ES256, native) over "sb-remote-chal/1\\n" + challenge, sent as the x-sb-remote-challenge and
    x-sb-remote-signature headers; a fresh challenge for every connection;
  - the relay's control messages are recognized only by the exact bytes {"relay":" at the start, and strict-parsed
    against a fixed schema (<= 256 bytes, the one serialization, `relay` first, a fixed key list per op, no other
    values); anything else is the page's application message, strict JSON, refused (1008) if it has a top-level
    `relay` key (R17-CONTROL: neither side can forge the other's controls);
  - page-open starts a page (one at a time: a new one replaces the old), which pairs with a hello carrying its DPoP
    key and no code (the relay authenticated the page's session; a code or session hello is refused here, as a
    codeless one is on loopback); page-close ends it; a receipt is acked at once, after every byte before it was read;
    pings every 15 s, and a leg with 2 pings unanswered is dead;
  - the runner closes one page with {"relay":"close","gen":n} (r1.9): a refused hello, an unpair, an answer the page
    isn't reading (1013) end that page only, never the leg; the relay answers with that page's page-close;
  - generations only go up, across page-close too: a page-open whose gen isn't above every gen seen is refused;
  - (T1.4 §T2) page-open names the page's channel, and every application message on the leg carries its page's
    generation as a prefix, `<gen>\n`, both ways; the runner keeps its pages by generation (one kernel page at a
    time; a terminal page is answered with close {gen} until b5), and a message for no page it holds is refused;
  - the output gate counts this leg's own transport buffer only; the relay's per-page window (8 MiB, receipts from
    the page) is the authority on a page that doesn't read (r1.9: the runner never sees those receipts);
  - a lost leg leaves the bindings and their kernels running (R1); dialing again backs off 1, 2, 4 ... 60 s, +-20%;
  - revoked ({"relay":"revoked"} or close 4403), or replaced by another runner with this key (4009): every kernel
    stopped by the tree rule, and the command ends.  4429 (the account's day budget): back off the longest.

The engine channel (remote r3.3, design/remote-r3.md; step P2a): a notebook's kernel page for one kernel entry, bound by
the relay (P1) to the account, this remote, the notebook (nb), the entry, the notebook's session generation (sgen) and
the remote's connection generation (cgen).  It is offered only when the runner has kernels to give (a kernel factory),
and then the upgrade says x-sb-remote-caps: engine/1; a runner without one is never sent an engine page.  Here:
  - page-open carries the identity; a page whose cgen is below the highest this runner has seen, or whose sgen isn't
    above its notebook's last, is refused (its page only, close {gen}); a higher cgen ({"relay":"cgen"}, or a page-open)
    detaches every engine page of the older one: their kernels keep running, unreachable until a page of the new
    generation opens them (H2, H5);
  - one kernel per (notebook, entry), kept across page loss and reconnects; a page for the notebook with another entry
    stops the notebook's other kernel (H4); the notebook's newer page detaches the older one;
  - engine messages are text (the kernel's control JSON) or binary (the kernel's byte stream), each with its page's
    generation prefix, at most ENGINE_FRAME after it; what a kernel does with them is the kernel's (P2c, P2d).

The agent channel (--serve-agents, off by default): a page on channel "agent" chats with the person's own agent, a
child process of this runner (agent_child.py), at most one per kind the runner offers (--agent NAME=COMMAND, at most
AGENT_KINDS; --agent-cmd is the kind "default").  The hello's "agent" names the kind (none: the first one given), checked
before anything changes; the answer's "agent" and "agents" say which one is attached and which are offered.  Each kind
has its own child, resume secret, grace and page: a resume secret is good for its own kind only, and a page's messages
reach only its own kind's child while that child has it attached.  This assumes the relay forwards messages as written,
as the kernel and terminal channels already do: what this adds is that every page message after the hello is bound to the paired page's
key, this runner, this page's generation and its exact bytes, and can't be replayed:
  - the hello is an envelope {"a": "", "p": proof, "m": hello-text}, self-signed by the page's key: htu
    "sb-agent-hello:<remote_id>#<sha256 of hello-text>", jti and iat as dpop.py checks them;
  - every later message is {"a": "DPoP <token>", "p": proof, "m": payload}: htu
    "sb-agent:<remote_id>/<incarnation>/<gen>#<sha256 of payload>"; the runner checks it, then forwards the payload's
    exact bytes and a newline to the child, never re-serialized ({"unpair":true} and {"interrupt":true} it handles);
  - the hello's result carries limits.frame (AGENT_FRAME), the bound on the whole serialized envelope the page sends: a
    page must measure each envelope against it and refuse in words over it (the relay would close it 1009, wordless).
    maxFrameBytes (4 MiB less 4 KiB) is a payload that fits only when JSON escapes nothing in it: quotes and
    backslashes double inside the envelope's "m" string;
  - asked to remember, the hello's result carries a resume secret (kept as its SHA-256,
    bound to the page key's thumbprint): a later page with it takes the chat over (one transition, no await), and a
    detached child (no page) is kept AGENT_GRACE_MS for that;
  - memory: the leg reads one message at most max(kernel frame, AGENT_FRAME) = 4 MiB less 2 KiB, and each message is
    checked against its own page's channel cap after the generation prefix; agent_child.py states the child's bounds.

The host channel (`sagebrush remote --relay-fd N`, design remote-engine-over-channel d2, SEC R1 and R5): the same
protocol, over a connected AF_UNIX stream socket the host daemon made (a socketpair) and handed down as fd N, instead
of the WebSocket.  FdLeg states its framing; RelayRunner's message handling is the one above, unchanged.
"""

import asyncio
import base64
import hashlib
import hmac
import json
import os
import random
import re
import socket
import ssl
import stat
import sys
import time
import urllib.parse
import urllib.request

from sagebrush.remote import dpop as _dpop
from sagebrush.remote import agent_runtime
from sagebrush.remote import keys as _keys
from sagebrush.remote.agent_child import AGENT_ADVERTISED, AGENT_FRAME, AGENT_GRACE_MS, AgentChild, AgentLog
from sagebrush.remote.enroll import USER_AGENT, EnrollError, _post, check_origin
from sagebrush.remote.gateway import Gateway
from sagebrush.remote.pair import GUID, PAIR_LIMITS, RealTimers, _close_status_ok, b64url, page_key_error, strict_json

RELAY_PATH = "/api/remote/v1/runner"
CHAL_TAG = "sb-remote-chal/1\n"
CONTROL_PREFIX = '{"relay":"'
RELAY_LIMITS = {
    "control": 256,             # a control message's bytes
    "pingMs": 15_000,           # between pings
    "missedPongs": 2,           # pings unanswered: the leg is dead
    "backoffMs": (1_000, 60_000),
    "jitter": 0.2,
    "budgetBackoffMs": 60_000,  # after 4429
    "stableMs": 60_000,         # a leg up this long resets the backoff
    "connectMs": 30_000,        # TCP, proxy, TLS and the upgrade's answer
    "head": 8 * 1024,           # the upgrade's (or the proxy's) answer head
    # (a message from the relay: the largest channel this runner serves plus its `<gen>\n` prefix (at most 17 bytes);
    # each page is then held to its own channel's cap, after the prefix. Without --serve-agents the kernel's frame is
    # the largest; with it, the agent channel's 4 MiB less 2 KiB)
    "inbound": PAIR_LIMITS["frame"] + 17,
    "inboundAgents": max(PAIR_LIMITS["frame"], AGENT_FRAME) + 17,
    # (with the engine channel: its frame, 4 MiB less 2 KiB, the relay's RUNNER_ENGINE_FRAME)
    "inboundEngine": max(PAIR_LIMITS["frame"], AGENT_FRAME, 4 * 1024 * 1024 - 2048) + 17,
    "fragments": 1024,
    "outData": PAIR_LIMITS["outData"],
    "outTotal": PAIR_LIMITS["outTotal"],
}
_SAFE = 2 ** 53 - 1
CHANNELS = ("kernel", "terminal", "agent", "engine")  # (terminal addendum T1.4 §T2; terminal pages by default since T-3; agent pages with --serve-agents; engine pages with a kernel factory, r3 P2a)
ENGINE_FRAME = 4 * 1024 * 1024 - 2048  # (an engine page's message after its prefix, either way: the relay's RUNNER_ENGINE_FRAME)
ENGINE_CAP = "engine/1"  # (x-sb-remote-caps: what this runner says it speaks, when it serves engine pages)
# (the kernel entries a notebook's engine page may name: r3.3 D1, refined; the relay's ENGINE_ENTRIES, in order)
ENGINE_ENTRIES = ("sagebrush-python", "sagebrush-sage", "sagebrush-magma", "sagebrush-matlab", "python")
_NB = re.compile(r"[A-Za-z0-9_-]{1,43}")
AGENT_NAME = re.compile(r"[a-z][a-z0-9-]{0,15}\Z")  # (an agent kind's name: --agent NAME=COMMAND, the hello's "agent")
AGENT_KINDS = 4  # (the most kinds one runner offers, so the most agent children it has at once)
AGENT_START_WAIT_S = 10  # (at the runner's exit: how long a start under way is given, then again after its cancel)
TERMINAL_FRAME = 65_536  # (a terminal message's whole serialization, either way: T2's terminal row, T12-CAP-1)
_GEN_PREFIX = re.compile(r"([1-9][0-9]{0,15})\n")
_CONN = re.compile(r"[A-Za-z0-9_-]{1,64}")
_TOKEN = re.compile(r"[A-Za-z0-9_-]{22}")
# (relay -> peer: each op's keys after "relay", in order, and each value's check)
_IN_OPS = {
    "page-open": ("conn", "kind", "chan", "gen"),
    "page-close": ("conn", "gen"),
    "receipt": ("r", "upto"),
    "revoked": (),
    "dropped": ("gen", "bytes"),
    "pong": (),
    "cgen": ("cgen",),
}
# (an engine page's page-open: the same op, with its identity after the generation; only for chan "engine", and the
# plain form never for it)
_ENGINE_OPEN = ("conn", "kind", "chan", "gen", "nb", "entry", "sgen", "cgen")
_CHECK = {
    "conn": lambda v: isinstance(v, str) and bool(_CONN.fullmatch(v)),
    "kind": lambda v: v in ("runner", "agent"),
    "chan": lambda v: v in CHANNELS,
    "gen": lambda v: type(v) is int and 1 <= v <= _SAFE,
    "r": lambda v: isinstance(v, str) and bool(_TOKEN.fullmatch(v)),
    "upto": lambda v: type(v) is int and 0 <= v <= _SAFE,
    "bytes": lambda v: type(v) is int and 0 <= v <= _SAFE,
    "nb": lambda v: isinstance(v, str) and bool(_NB.fullmatch(v)),
    "entry": lambda v: v in ENGINE_ENTRIES,
    "sgen": lambda v: type(v) is int and 1 <= v <= _SAFE,
    "cgen": lambda v: type(v) is int and 1 <= v <= _SAFE,
}


class ControlError(ValueError):
    pass


def parse_control(text):
    """A relay -> peer control message, strictly (design §5, r1.8 R17-CONTROL), or ControlError.  The caller has
    already seen the exact prefix {"relay":" (and only then calls this)."""
    if not text.startswith(CONTROL_PREFIX):
        raise ControlError("not a control message")
    if len(text.encode("utf-8", "surrogatepass")) > RELAY_LIMITS["control"]:
        raise ControlError("a control message over 256 bytes")

    def pairs(kv):
        names = [k for k, _ in kv]
        if len(set(names)) != len(names):
            raise ControlError("a key twice")
        return kv

    def no_float(s):
        raise ControlError("a number not an integer")

    def no_const(s):
        raise ControlError("not JSON: %s" % s)
    try:
        v = json.loads(text, object_pairs_hook=pairs, parse_float=no_float, parse_constant=no_const)
    except ControlError:
        raise
    except (ValueError, RecursionError):
        raise ControlError("malformed")
    if not isinstance(v, list) or not v or v[0][0] != "relay" or not isinstance(v[0][1], str):
        raise ControlError("relay first")
    op = v[0][1]
    fields = _IN_OPS.get(op)
    if fields is None:
        raise ControlError("an unknown op")
    keys = [k for k, _ in v]
    if op == "page-open" and keys == ["relay", *_ENGINE_OPEN]:
        fields = _ENGINE_OPEN
    if keys != ["relay", *fields]:
        raise ControlError("the op's keys, in order")
    d = dict(v)
    if op == "page-open" and (fields is _ENGINE_OPEN) != (d["chan"] == "engine"):
        raise ControlError("an engine page's identity, and only an engine page's")
    for f in fields:
        if not _CHECK[f](d[f]):
            raise ControlError("a bad %s" % f)
    if json.dumps(d, separators=(",", ":"), ensure_ascii=False) != text:
        raise ControlError("not the one serialization")
    return d


def split_prefix(text):
    """(gen, payload) of an application message on the peer leg: `<gen>\n` then the exact bytes (T1.4 §T2: closed,
    canonical: no zero, no leading zero, at most 2^53 - 1, the newline required), or ControlError."""
    m = _GEN_PREFIX.match(text)
    if m is None:
        raise ControlError("an application message without its generation prefix")
    gen = int(m.group(1))
    if gen > _SAFE:
        raise ControlError("a generation over 2^53 - 1")
    return gen, text[m.end():]


def split_prefix_bytes(data):
    """(gen, payload) of a binary application message: the same ASCII prefix, read from its first 17 bytes at most,
    then the exact bytes; or ControlError."""
    m = _GEN_PREFIX.match(bytes(data[:17]).decode("latin-1"))
    if m is None:
        raise ControlError("an application message without its generation prefix")
    gen = int(m.group(1))
    if gen > _SAFE:
        raise ControlError("a generation over 2^53 - 1")
    return gen, bytes(data[m.end():])


def _human_s(s):
    return "%dd" % (s // 86400) if s % 86400 == 0 else "%dh" % (s // 3600) if s % 3600 == 0 else "%dm" % (s // 60)


IDLE_PASS_S = 30  # (how often the idle stop looks: a kernel is stopped at most this long after its --idle)
IDLE_OMITTED = object()  # (RelayRunner's idle_s when not given: the default, never confused with None, "never")


def ping_text():
    return '{"relay":"ping"}'


def ack_text(r):
    return '{"relay":"ack","r":"%s"}' % r


def close_text(gen):
    return '{"relay":"close","gen":%d}' % gen


class Fatal(Exception):
    """The runner stops: revoked, replaced, or never enrolled."""

    def __init__(self, message, code):
        super().__init__(message)
        self.code = code


class Retry(Exception):
    """This leg failed; dial again (after the backoff, or at least delay_ms)."""

    def __init__(self, message, delay_ms=0):
        super().__init__(message)
        self.delay_ms = delay_ms


def backoff_ms(attempt, rnd=random.random):
    """1, 2, 4 ... 60 s, +-20% (design §4)."""
    lo, hi = RELAY_LIMITS["backoffMs"]
    base = min(hi, lo * (2 ** min(attempt, 16)))
    j = RELAY_LIMITS["jitter"]
    return int(base * (1 - j + 2 * j * rnd()))


def _mask(payload, key):
    n = len(payload)
    if not n:
        return b""
    rep = (key * (n // 4 + 1))[:n]
    return (int.from_bytes(payload, "little") ^ int.from_bytes(rep, "little")).to_bytes(n, "little")


def client_frame(op, payload, key=None):
    """A client frame: FIN, the opcode, masked (RFC 6455 §5.3: a client masks every frame)."""
    key = key if key is not None else os.urandom(4)
    n = len(payload)
    if n < 126:
        head = bytes([0x80 | op, 0x80 | n])
    elif n < 65536:
        head = bytes([0x80 | op, 0x80 | 126]) + n.to_bytes(2, "big")
    else:
        head = bytes([0x80 | op, 0x80 | 127]) + n.to_bytes(8, "big")
    return head + key + _mask(payload, key)


def _proxy_for(host, scheme):
    """The proxy URL for this host, from the environment (HTTPS_PROXY, NO_PROXY), or None."""
    if scheme != "https":
        return None
    p = urllib.request.getproxies_environment().get("https")
    if not p or urllib.request.proxy_bypass_environment(host):
        return None
    return p


def _left(deadline):
    """Seconds left before deadline (time.monotonic()), or Retry if none: one absolute deadline for the whole dial."""
    t = deadline - time.monotonic()
    if t <= 0:
        raise Retry("the connection to the relay timed out")
    return t


def _dial(host, port, deadline, proxy=None):
    """A connected blocking socket to host:port, directly or through an HTTP CONNECT proxy (run in a thread), by the
    absolute deadline: the connect and every read of the proxy's answer get only what is left of it (astra's #768
    first look: a per-read timeout restarted with each byte, so a slow proxy could hold the dial far past it)."""
    if not proxy:
        return socket.create_connection((host, port), timeout=_left(deadline))
    u = urllib.parse.urlsplit(proxy if "://" in proxy else "http://" + proxy)
    if u.scheme not in ("http", ""):
        raise Retry("only an http:// proxy is supported (HTTPS_PROXY=%s)" % u.scheme)
    s = socket.create_connection((u.hostname, u.port or 80), timeout=_left(deadline))
    try:
        auth = ""
        if u.username:
            cred = "%s:%s" % (urllib.parse.unquote(u.username), urllib.parse.unquote(u.password or ""))
            auth = "Proxy-Authorization: Basic %s\r\n" % base64.b64encode(cred.encode("utf-8")).decode("ascii")
        s.sendall(("CONNECT %s:%d HTTP/1.1\r\nHost: %s:%d\r\n%s\r\n" % (host, port, host, port, auth)).encode("ascii"))
        head = b""
        while b"\r\n\r\n" not in head:
            s.settimeout(_left(deadline))
            chunk = s.recv(1)  # (byte by byte: nothing past the head may be consumed; it's the TLS server's)
            if not chunk:
                raise Retry("the proxy closed the connection")
            head += chunk
            if len(head) > RELAY_LIMITS["head"]:
                raise Retry("the proxy's answer is too long")
        status = head.split(b"\r\n", 1)[0].split(b" ")
        if len(status) < 2 or status[1] != b"200":
            raise Retry("the proxy refused: %s" % head.split(b"\r\n", 1)[0].decode("latin-1")[:80])
        return s
    except BaseException:
        s.close()
        raise


class Leg:
    """One connection to the relay: the upgrade, then frames.  on_text(text) gets each whole message; on_end(code,
    reason) once, when it ends however it ends."""

    def __init__(self, reader, writer, on_text, on_end, inbound=None, on_binary=None):
        self.r, self.w = reader, writer
        self.inbound = RELAY_LIMITS["inbound"] if inbound is None else inbound
        self.on_text, self.on_end = on_text, on_end
        self.on_binary = on_binary  # (binary messages: an engine runner's only; without it, 1003 as before)
        self.binary = False  # (the message being read is binary)
        self.buf = bytearray()
        self.parts, self.parts_len, self.in_msg, self.fragments = [], 0, False, 0
        self.closed = False
        self.ended = False
        self.task = None
        self.stats = {"maxBuffered": 0, "overflows": 0}

    # ---- the gate: the only writer
    def _buffered(self):
        try:
            return self.w.transport.get_write_buffer_size()
        except Exception:
            return 0

    def write(self, frame, kind):
        if self.closed:
            return False
        buffered = self._buffered()
        if buffered + len(frame) <= (RELAY_LIMITS["outData"] if kind == "data" else RELAY_LIMITS["outTotal"]):
            self.w.write(frame)
            self.stats["maxBuffered"] = max(self.stats["maxBuffered"], buffered + len(frame))
            return True
        self.stats["overflows"] += 1
        if kind == "data":
            self.close(1013, "the page isn't reading its answers")
        else:
            self.abort("the relay isn't reading")
        return False

    # ---- the transport's own: a message's framing (FdLeg has its own)
    def overhead(self, n):
        return 6 if n < 126 else 8 if n < 65536 else 14  # (a client frame's header and its mask)

    def message_frame(self, data, binary):
        return client_frame(0x2 if binary else 0x1, data)

    def fits(self, n, kind):
        frame = n + self.overhead(n)
        return not self.closed and self._buffered() + frame <= (RELAY_LIMITS["outData"] if kind == "data" else RELAY_LIMITS["outTotal"])

    def send_message(self, data, binary=False, kind="data"):
        """One whole message (its bytes, a page's with their generation prefix), framed by this transport."""
        return self.write(self.message_frame(bytes(data), binary), kind)

    def send_text(self, text, kind="data"):
        return self.send_message(text.encode("utf-8", "surrogatepass"), False, kind)

    def send_bytes(self, data, kind="data"):
        return self.send_message(data, True, kind)

    def close(self, code, reason=""):
        if self.closed:
            return
        self.write(client_frame(0x8, code.to_bytes(2, "big") + reason[:120].encode("utf-8")), "control")
        self.closed = True
        self._end(code, reason)
        try:
            self.w.close()
        except Exception:
            pass

    def abort(self, reason):
        self.closed = True
        try:
            self.w.transport.abort()
        except Exception:
            pass
        self._end(1006, reason)

    def _end(self, code, reason):
        if not self.ended:
            self.ended = True
            self.buf, self.parts = bytearray(), []
            self.on_end(code, reason)

    # ---- reading: the relay's frames, as a client must read a server's
    def start(self):
        self.task = asyncio.ensure_future(self.run(getattr(self, "first", b"")))
        return self

    async def run(self, first=b""):
        try:
            if first:
                self.feed(first)
            while not self.closed:
                chunk = await self.r.read(65536)
                if not chunk:
                    break
                self.feed(chunk)
        except (OSError, ssl.SSLError, asyncio.IncompleteReadError):
            pass
        finally:
            if not self.ended:
                self.abort("the relay connection was lost")

    def feed(self, chunk):
        if self.closed:
            return
        self.buf += chunk
        while not self.closed and len(self.buf) >= 2:
            b0, b1 = self.buf[0], self.buf[1]
            fin, rsv, op, masked = bool(b0 & 0x80), b0 & 0x70, b0 & 0x0F, bool(b1 & 0x80)
            if rsv:
                return self.close(1002, "reserved bits")
            if masked:
                return self.close(1002, "a server frame must not be masked")
            n, at = b1 & 0x7F, 2
            if n == 126:
                if len(self.buf) < 4:
                    return
                n, at = int.from_bytes(self.buf[2:4], "big"), 4
                if n < 126:
                    return self.close(1002, "a length not in its shortest form")
            elif n == 127:
                if len(self.buf) < 10:
                    return
                big = int.from_bytes(self.buf[2:10], "big")
                if big >> 63:
                    return self.close(1002, "a 64-bit length's top bit must be 0")
                if big < 65536:
                    return self.close(1002, "a length not in its shortest form")
                n, at = big, 10
            control = op >= 0x8
            if control and (n > 125 or not fin):
                return self.close(1002, "bad control frame")
            if not control and self.parts_len + n > self.inbound:
                return self.close(1009, "message too big")
            if len(self.buf) < at + n:
                return
            payload = bytes(self.buf[at:at + n])
            del self.buf[:at + n]
            if op == 0x8:
                # (as pair.py reads a client's: RFC 6455 §5.5.1, §7.4)
                if len(payload) == 1:
                    return self.close(1002, "a close status is two bytes")
                if len(payload) >= 2 and not _close_status_ok(int.from_bytes(payload[:2], "big")):
                    return self.close(1002, "a close status a peer may not send")
                try:
                    reason = payload[2:].decode("utf-8")
                except UnicodeDecodeError:
                    return self.close(1007, "a close reason not UTF-8")
                code = int.from_bytes(payload[:2], "big") if len(payload) >= 2 else 1005
                if not self.closed:
                    # (answer the close, then end: the relay's code is what on_end reports)
                    echo = payload[:2] if len(payload) >= 2 else b""
                    self.write(client_frame(0x8, echo), "control")
                    self.closed = True
                    self._end(code, reason)
                    try:
                        self.w.close()
                    except Exception:
                        pass
                return
            if op == 0x9:
                self.write(client_frame(0xA, payload), "control")
                continue
            if op == 0xA:
                continue
            if op == 0x2 and self.on_binary is None:
                return self.close(1003, "text frames only")
            if op in (0x1, 0x2):
                if self.in_msg:
                    return self.close(1002, "a new message inside a fragmented one")
                self.in_msg, self.fragments, self.binary = True, 0, op == 0x2
            elif op == 0x0:
                if not self.in_msg:
                    return self.close(1002, "a continuation with nothing to continue")
            else:
                return self.close(1002, "reserved opcode")
            self.fragments += 1
            if self.fragments > RELAY_LIMITS["fragments"]:
                return self.close(1009, "too many fragments")
            if payload:
                self.parts.append(payload)
                self.parts_len += len(payload)
            if not fin:
                continue
            whole = b"".join(self.parts)
            self.parts, self.parts_len, self.in_msg, self.fragments = [], 0, False, 0
            if self.binary:
                self.on_binary(whole)
                continue
            try:
                text = whole.decode("utf-8")
            except UnicodeDecodeError:
                return self.close(1007, "not UTF-8")
            self.on_text(text)


# ---- the host channel's transport: `sagebrush remote --relay-fd N`
#
# The fd is one end of a connected AF_UNIX SOCK_STREAM socket (a socketpair the host daemon made; the fd is the trust:
# no challenge, signature, enrollment, origin, TLS, proxy or HTTP upgrade on this path).  Both directions carry the
# relay protocol's messages, each exactly as the WebSocket would carry it (controls, `<gen>\n`-prefixed application
# messages), framed as:
#
#     a 4-byte big-endian unsigned word W, then exactly L = W & 0x7FFFFFFF bytes of payload.
#     W's top bit (0x80000000) clear: a text message, L bytes of UTF-8.  This is every control, every kernel and
#       terminal page message, and an engine page's control JSON.
#     W's top bit set: a binary message, L bytes (an engine page's kernel stream, `<gen>\n` then the bytes; the
#       WebSocket's binary opcode).  Only to a runner serving engine pages (none sends one otherwise).
#     No other header, padding or trailer; messages follow each other back to back; no fragments, no masking, no
#       close/ping frames (the relay protocol's own {"relay":"ping"} / {"relay":"pong"} keep the leg alive; the
#       host must answer each ping with {"relay":"pong"} or the runner ends the leg after 2 unanswered, 30-45 s).
#
# The runner refuses (and closes the fd, ending the command) on: L = 0; L over the largest message it takes (its
# largest channel's cap plus the 17-byte prefix: RELAY_LIMITS inbound / inboundAgents / inboundEngine, as the
# WebSocket leg's 1009); a binary message to a runner without engine pages; text that isn't UTF-8.  Each page is then
# held to its own channel's cap after the prefix, as on the relay.  What the runner sends obeys the same caps (the
# page's channel cap, ENGINE_FRAME for engine pages).  There is no close status on the wire: the runner's reason goes
# to its stderr, and either side ends the leg by closing its end.
#
# A lost leg leaves the kernels running, as on the relay (R1), but this leg can't be dialed again: when the fd closes
# (EOF, an error, or a refusal above) the command ends, exit 0, every kernel stopped by the tree rule; the host
# daemon starts it again.  The environment is the host's to scrub (R5: no fleet, lease or other keys, tokens or
# secrets); on this path the runner reads no key file, enrollment, origin or proxy setting from it.
FD_BINARY = 0x80000000


class FdLeg(Leg):
    """The leg over the host's inherited socket: Leg's gate and life, FdLeg's framing (above)."""

    def overhead(self, n):
        return 4

    def message_frame(self, data, binary):
        n = len(data)
        if not 0 < n < FD_BINARY:
            # (never: every message has a prefix or is a control, and the gate holds it far under 2^31)
            raise ValueError("a message of %d bytes can't be framed" % n)
        return (n | (FD_BINARY if binary else 0)).to_bytes(4, "big") + data

    def close(self, code, reason=""):
        """No close frame on this transport: the leg ends, the fd is closed (after what is already written)."""
        if self.closed:
            return
        self.closed = True
        self._end(code, reason)
        try:
            self.w.close()
        except Exception:
            pass

    def feed(self, chunk):
        if self.closed:
            return
        self.buf += chunk
        while not self.closed and len(self.buf) >= 4:
            word = int.from_bytes(self.buf[:4], "big")
            binary, n = bool(word & FD_BINARY), word & (FD_BINARY - 1)
            if n == 0:
                return self.close(1002, "a zero-length message")
            if n > self.inbound:
                return self.close(1009, "message too big")
            if binary and self.on_binary is None:
                return self.close(1003, "text messages only")
            if len(self.buf) < 4 + n:
                return
            payload = bytes(self.buf[4:4 + n])
            del self.buf[:4 + n]
            if binary:
                self.on_binary(payload)
                continue
            try:
                text = payload.decode("utf-8")
            except UnicodeDecodeError:
                return self.close(1007, "not UTF-8")
            self.on_text(text)


def close_other_fds(keep):
    """Every inherited fd above 2 except keep closed (R1, R5: the runner holds only stdio and its relay fd); or
    RuntimeError, and the runner doesn't start (fail closed).  An fd can outlive a sweep bounded by any limit (a parent
    may lower RLIMIT_NOFILE, soft and hard, after opening it), so the process's own fd table is the authority: the fds
    below keep go first (freeing a slot for the listing), then the table is listed (/proc/self/fd, else /dev/fd) and
    each fd in it but stdio and keep closed, and listed again to prove only those remain.  If no table can be listed
    (no /proc or /dev/fd, or EMFILE with every slot under a lowered limit held), nothing proves a high inherited fd is
    gone, so the runner refuses to start (SEC B, the amended H1)."""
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


def take_relay_fd(n):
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


async def _in_thread(fn, *args, cleanup=None):
    """fn(*args) in a thread, awaited so that cancelling the await returns at once (Stop): the thread runs to its own
    end (bounded by its deadline), and what it then returns goes to cleanup (a socket: closed), never leaked."""
    fut = asyncio.ensure_future(asyncio.to_thread(fn, *args))
    try:
        return await asyncio.shield(fut)
    except asyncio.CancelledError:
        if cleanup is not None:
            fut.add_done_callback(lambda f: None if f.cancelled() or f.exception() is not None else cleanup(f.result()))
        raise


def _close_quietly(sock):
    try:
        sock.close()
    except OSError:
        pass


async def open_leg(origin, key, on_text, on_end, post=_post, connect_ms=None, inbound=None, agents=None, on_binary=None):
    """A fresh challenge, signed; the connection (proxy, TLS); the upgrade.  A Leg, running, or Retry / Fatal.
    agents: the agent kinds this runner offers, in order, sent on the upgrade as x-sb-remote-agents so the account's
    computer list can name them before a page connects (a hint there only: a page's hello decides); none, no header."""
    connect_ms = connect_ms or RELAY_LIMITS["connectMs"]
    try:
        status, d = await _in_thread(post, origin, "/api/remote/v1/challenge", {"remote_id": key.remote_id})
    except EnrollError as e:
        raise Retry(str(e))
    if status == 404:
        raise Fatal("the relay doesn't know this computer (revoked, or remote compute isn't enabled there): enroll "
                    "it again with sagebrush remote login --force", 3)
    if status == 429:
        raise Retry("too many connections from here", RELAY_LIMITS["budgetBackoffMs"])
    c = d.get("challenge")
    if status != 200 or not isinstance(c, str) or not 1 <= len(c) <= 600 or any(ord(ch) < 0x21 or ord(ch) > 0x7E for ch in c):
        raise Retry("the challenge was refused (%s)" % (d.get("error") or status))
    sig = b64url(key.sign((CHAL_TAG + c).encode("ascii")))
    u = urllib.parse.urlsplit(origin)
    tls = u.scheme == "https"
    host, port = u.hostname, u.port or (443 if tls else 80)
    deadline = time.monotonic() + connect_ms / 1000

    def left():
        return max(0.001, deadline - time.monotonic())
    try:
        sock = await _in_thread(_dial, host, port, deadline, _proxy_for(host, u.scheme), cleanup=_close_quietly)
        sock.setblocking(False)
        ctx = ssl.create_default_context() if tls else None
        reader, writer = await asyncio.wait_for(
            asyncio.open_connection(sock=sock, ssl=ctx, server_hostname=host if tls else None,
                                    limit=RELAY_LIMITS["head"] * 2), left())
    except (OSError, ssl.SSLError, asyncio.TimeoutError) as e:
        raise Retry("can't reach the relay (%s)" % (e.__class__.__name__ if not str(e) else e))
    try:
        wskey = base64.b64encode(os.urandom(16)).decode("ascii")
        hostport = host if u.port is None else "%s:%d" % (host, u.port)
        kinds = "x-sb-remote-agents: %s\r\n" % ",".join(agents) if agents else ""
        if on_binary is not None:
            kinds += "x-sb-remote-caps: %s\r\n" % ENGINE_CAP  # (engine pages: only with a kernel factory)
        writer.write(("GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                      "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\nUser-Agent: %s\r\n"
                      "x-sb-remote-challenge: %s\r\nx-sb-remote-signature: %s\r\n%s\r\n"
                      % (RELAY_PATH, hostport, wskey, USER_AGENT, c, sig, kinds)).encode("ascii"))
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = await asyncio.wait_for(reader.read(4096), left())
            if not chunk:
                raise Retry("the relay closed the connection during the upgrade")
            head += chunk
            if len(head) > RELAY_LIMITS["head"] and b"\r\n\r\n" not in head[:RELAY_LIMITS["head"] + 4]:
                raise Retry("the relay's answer head is too long")
        head, rest = head.split(b"\r\n\r\n", 1)
        lines = head.decode("latin-1").split("\r\n")
        parts = lines[0].split(" ", 2)
        status = int(parts[1]) if len(parts) >= 2 and parts[1].isdigit() else 0
        if status != 101:
            if status in (401, 403, 404):
                raise Retry("the relay refused this computer's key (%d)" % status)
            if status == 429:
                raise Retry("the relay is limiting this account (429)", RELAY_LIMITS["budgetBackoffMs"])
            raise Retry("the relay answered %d" % status)
        h = {}
        for line in lines[1:]:
            k, _, v = line.partition(":")
            k = k.strip().lower()
            if k in h:
                raise Retry("the relay repeated the header %s" % k)
            h[k] = v.strip()
        accept = base64.b64encode(hashlib.sha1((wskey + GUID).encode("ascii")).digest()).decode("ascii")
        tokens = [t.strip().lower() for t in h.get("connection", "").split(",")]
        if (h.get("upgrade", "").lower() != "websocket" or "upgrade" not in tokens
                or h.get("sec-websocket-accept") != accept or "sec-websocket-extensions" in h or "sec-websocket-protocol" in h):
            raise Retry("the relay's upgrade answer isn't a plain WebSocket")
    except BaseException:
        writer.transport.abort()
        raise
    leg = Leg(reader, writer, on_text, on_end, inbound=inbound, on_binary=on_binary)
    leg.first = rest  # (read by start(): the caller starts the leg once it holds it, so no message comes before)
    return leg


def agent_envelope(msg):
    """An agent page's message, (auth, proof, payload) or None: an object with exactly "a", "p" and "m", each a string,
    the payload one line (no line feed or carriage return: it goes to the child as one)."""
    if not (isinstance(msg, dict) and sorted(msg) == ["a", "m", "p"]):
        return None
    a, pr, m = msg["a"], msg["p"], msg["m"]
    if not (isinstance(a, str) and isinstance(pr, str) and isinstance(m, str)) or "\n" in m or "\r" in m:
        return None
    return a, pr, m


def _sha(text):
    return b64url(hashlib.sha256(text.encode("utf-8", "surrogatepass")).digest())


class RelayPage:
    """A page, from page-open to page-close (or its replacement): what the gateway sees as a socket."""

    def __init__(self, runner, leg, conn, gen, chan="kernel"):
        self.runner, self.leg, self.conn, self.gen, self.chan = runner, leg, conn, gen, chan
        self.prefix = "%d\n" % gen
        self.closed = False
        self.paired = False
        self.token = None
        self.jkt = None
        self.hello_timer = None
        self.grant = None  # (a terminal page's attachment grant, terminal.py)
        self.jtis = {}     # (a terminal page's (and an agent page's) proofs' jtis: once each)
        self.nonce = None  # (an agent page's DPoP nonce, for its life)
        self.slot = None   # (an agent page's kind, an AgentSlot, from its hello)
        self.engine = None  # (an engine page's identity: {nb, entry, sgen, cgen}; its kernel, while attached)
        self.kernel = None

    # ---- an agent page, as agent_child.AgentChild sees it
    def deliver(self, text):
        """One message from the agent; False if the leg has no room for it yet (the caller holds it and retries)."""
        if self.closed:
            return True  # (gone: the child's pump looks again and finds no page)
        n = len(text.encode("utf-8", "surrogatepass"))
        if not self.leg.fits(n + len(self.prefix), "data"):
            return False
        return self.send_text(text, "data") or True

    def told(self, text, code):
        """The agent's end, said to this page in words, then the page closed."""
        if not self.closed:
            self.send({"jsonrpc": "2.0", "method": "agent.ended", "params": {"text": text}})
            self.close(code, text[:100])

    def notice(self, text):
        if not self.closed:
            self.send({"jsonrpc": "2.0", "method": "agent.notice", "params": {"text": text}})

    def fits(self, n, kind):
        return not self.closed and self.leg.fits(n + len(self.prefix), kind)

    def over_engine_cap(self, n):
        """An engine page's outgoing message over ENGINE_FRAME (n: its payload's bytes, after the prefix): that page
        ends (1009), before anything is written, never the leg (the relay's cap would close the whole leg, every other
        notebook's page with it).  True when refused."""
        if self.chan == "engine" and n > ENGINE_FRAME:
            self.close(1009, "a message over the engine page's cap")
            return True
        return False

    def send_text(self, text, kind):
        if self.closed:
            return False
        payload = text.encode("utf-8", "surrogatepass")
        if self.over_engine_cap(len(payload)):
            return False
        data = self.prefix.encode("ascii") + payload
        if not self.leg.fits(len(data), kind):
            # (this page's answers aren't leaving: this page ends, 1013; the leg and any next page go on)
            self.close(1013, "the page isn't reading its answers")
            return False
        return self.leg.send_message(data, False, kind)

    def send(self, obj):
        return self.send_text(json.dumps(obj, separators=(",", ":")), "data")

    def send_bytes(self, data, kind="data"):
        """An engine page's binary message (the kernel's stream), with its generation prefix; as send_text otherwise."""
        if self.closed or self.over_engine_cap(len(data)):
            return False
        frame = self.prefix.encode("ascii") + bytes(data)
        if not self.leg.fits(len(frame), kind):
            self.close(1013, "the page isn't reading its answers")
            return False
        return self.leg.send_message(frame, True, kind)

    def close(self, code, reason=""):
        """This page only: ended here, and {"relay":"close","gen":n} to the relay, which closes the page's leg and
        answers with its page-close (r1.9).  (code and reason are the runner's own log; the page sees its leg end.)"""
        if self.closed:
            return
        self.runner.page_gone(self)
        self.runner.stats["pageCloses"] += 1
        self.leg.send_text(close_text(self.gen), "control")


class AgentSlot:
    """One agent kind this runner offers: its name and command, and its child (if any) with that child's resume secret's
    SHA-256 and the page key it is bound to."""

    def __init__(self, name, cmd, builtin=False):
        self.name, self.cmd = name, list(cmd)
        self.builtin = builtin  # (the built-in agent (agent_runtime.py): its tree verified, or built, before each start)
        self.child = None
        self.resume = None
        self.resume_jkt = None
        self.log = None  # (its AgentLog, made at its first child)


def agent_kinds(kinds):
    """[(name, argv)], checked as the runner takes them: valid unique names, each with a command, at most AGENT_KINDS;
    or raises ValueError with the reason."""
    kinds = [(name, list(cmd)) for name, cmd in kinds]
    names = [name for name, _ in kinds]
    for name, cmd in kinds:
        if not isinstance(name, str) or not AGENT_NAME.match(name):
            raise ValueError("an agent's name is a lowercase letter, then up to 15 lowercase letters, digits or -: %r" % (name,))
        if not cmd or not all(isinstance(a, str) for a in cmd):
            raise ValueError("--agent %s needs the agent's command" % name)
    if len(set(names)) != len(names):
        raise ValueError("an agent's name is given twice: %s" % ", ".join(sorted(n for n in set(names) if names.count(n) > 1)))
    if len(kinds) > AGENT_KINDS:
        raise ValueError("at most %d agents per runner" % AGENT_KINDS)
    return kinds


class EngineKernels:
    """The engine channel's kernels, one per (notebook, entry), made by `factory(nb, entry, on_end, charge)` (P2c's
    engine, P2d's Native (Python); tests: a double).  A kernel has attach(page, fresh), detach(page), page_text(page,
    text), page_bytes(page, data) and stop(why), and an `idle` IdleClock it tells of its cells' starts and ends; it
    calls charge.started() when its process tree exists, ledger.reconcile(charge) once ready, and charge.reaped() once
    its tree is gone (charge.ended_unreaped() before that, if it stopped or failed).  A new kernel is admitted by the
    ledger first (admission.py); a page reattaching to a kernel is never charged again.  The table outlives pages and
    legs; the runner's exit stops every kernel."""

    def __init__(self, factory, ledger=None, idle_s=None, clock=time.monotonic):
        self.factory = factory
        self.ledger = ledger
        self.idle_s, self.clock = idle_s, clock
        self.by_key = {}

    def get(self, nb, entry):
        return self.by_key.get((nb, entry))

    def start(self, nb, entry):
        """A new kernel, admitted first: the kernel, or Refused (admission.py) with the words to show."""
        charge = self.ledger.admit(entry) if self.ledger is not None else None
        try:
            k = self.factory(nb, entry, lambda: self.ended(nb, entry, k), charge)
        except BaseException:
            # (refunded here only if nothing was spawned (the factory never called charge.started()); once something
            # was, the factory's own teardown reports the reap (charge.reaped()), and until then the charge is held)
            if charge is not None:
                if charge.started_at is None:
                    charge.reaped()
                else:
                    charge.ended_unreaped()
            raise
        from sagebrush.remote.admission import IdleClock
        k.idle = IdleClock(self.idle_s, self.clock)
        self.by_key[(nb, entry)] = k
        return k

    def idle_due(self):
        """The kernels idle has come for (quiescent past --idle): stopped by the caller."""
        return [(key, k) for key, k in self.by_key.items() if getattr(k, "idle", None) is not None and k.idle.due()]

    def ended(self, nb, entry, k):
        if self.by_key.get((nb, entry)) is k:
            del self.by_key[(nb, entry)]

    def stop_other_entries(self, nb, entry, why):
        """H4: a notebook's page for one entry ends the notebook's kernels of every other entry."""
        for (n, e), k in list(self.by_key.items()):
            if n == nb and e != entry:
                del self.by_key[(n, e)]
                k.stop(why)

    def stop_all(self, why):
        for k in list(self.by_key.values()):
            k.stop(why)
        self.by_key.clear()


class RelayRunner:
    """The gateway's host on the relay: its pages, its leg, and dialing again."""

    def __init__(self, key, timers=None, cwd=None, err=None, post=_post, rnd=random.random, sleep=asyncio.sleep, port=None,
                 terminals=True, agents=False, agent_cmd=None, agent_grace_ms=AGENT_GRACE_MS, agent_log=None,
                 now_ms=None, agent_cmds=None, kernels=None, ledger=None, idle_s=IDLE_OMITTED, builtin_agent=False,
                 allow_endpoint=False):
        self.key = key
        # (--allow-agent-endpoint: the agent's child keeps the provider endpoint variables; otherwise child_env strips them)
        self.allow_endpoint = allow_endpoint
        # (engine pages (r3 P2a): only with a kernel factory, kernels(nb, entry, on_end) -> a kernel; the connection
        # generation is the highest seen, across legs; each notebook's session generation likewise)
        from sagebrush.remote.admission import IDLE_DEFAULT_S
        # (idle_s: seconds, None for never (parse_idle("never")), or omitted for the default; never isn't the default)
        self.engine = EngineKernels(kernels, ledger, IDLE_DEFAULT_S if idle_s is IDLE_OMITTED else idle_s) if kernels is not None else None
        self.idle_task = None
        self.cgen = 0
        self.nb_sgen = {}
        self.nb_page = {}  # (each notebook's attached engine page)
        # (agent pages (agent_child.py): off unless --serve-agents, with each kind's command: agent_cmds [(name, argv)],
        # in the order given, the first the default; agent_cmd alone is the one kind "default")
        kinds = agent_kinds(agent_cmds if agent_cmds else [("default", agent_cmd)] if agent_cmd else [])
        self.slots = {name: AgentSlot(name, cmd, builtin=(name == "default" and builtin_agent)) for name, cmd in kinds}
        self.agent_default = kinds[0][0] if kinds else None
        self.serve_agents = bool(agents and kinds)
        self.agent_grace_ms = agent_grace_ms
        self.agent_log = agent_log  # (the first kind's log, if given; every other kind's is its own file in that folder)
        self.agent_starts = set()   # (children's starts under way: the runner's exit waits for them, bounded)
        self.hello_jtis = {}        # (agent hellos' proofs' jtis, runner-wide)
        self.now_ms = now_ms or (lambda: int(time.time() * 1000))
        # (terminal pages (terminal.py): on by default (terminal addendum T6, William Nov 6: a kernel on this runner can
        # already run any shell command as the box user, so a terminal adds no capability); terminals=False refuses
        # them at once, with no PTY opened)
        self.serve_terminals = terminals
        self.terms = None
        self.cwd = cwd
        # (key None: the host channel (--relay-fd), with no key, origin or agent pages)
        self.origin = check_origin(key.origin) if key is not None else None
        self.timers = timers or RealTimers()
        self.err = err or (lambda s: (sys.stderr.write(s), sys.stderr.flush()))
        self.post, self.rnd, self.sleep = post, rnd, sleep
        self.incarnation = os.urandom(8).hex()
        self.paired_conn = None
        self.page = None   # (the kernel page, if one is open)
        self.pages = {}    # (every page this leg has open or owes a page-close for, by generation)
        self.leg = None
        self.leg_ended = None
        self.end_code = None
        self.end_reason = None
        self.fatal = None
        self.pings_unanswered = 0
        self.stopping = False
        self.stats = {"legs": 0, "acks": 0, "pings": 0, "violations": 0, "thumbprints": 0, "pageCloses": 0}
        self.last_gen = 0      # (the highest page generation seen on this leg: they only go up (R768-GEN-1))
        self.delays = []  # (each wait before dialing again, ms: the backoff as it went)
        self.gateway = Gateway(self, port=port, cwd=cwd)

    # ---- the leg's messages
    def on_text(self, text):
        if text.startswith(CONTROL_PREFIX):
            try:
                c = parse_control(text)
            except ControlError as e:
                return self.violation("a malformed relay control (%s)" % e)
            return self.control(c)
        try:
            gen, text = split_prefix(text)
        except ControlError as e:
            return self.violation(str(e))
        page = self.pages.get(gen)
        if page is None:
            return self.violation("a page's message for no page this runner holds")
        if page.closed:
            return  # (a page this runner ended (close {gen}) or replaced, whose page-close is still to come)
        n = len(text.encode("utf-8", "surrogatepass"))
        if page.chan == "engine":
            # (the kernel's control JSON, exactly as sent: never parsed here)
            if n > ENGINE_FRAME:
                return page.close(1009, "message too big")
            if page.kernel is not None:
                page.kernel.page_text(page, text)
            return
        if not page.paired and n > PAIR_LIMITS["preHello"]:
            return page.close(1009, "message too big")
        if page.chan == "terminal" and n > TERMINAL_FRAME:
            return page.close(1009, "message too big")
        # (the leg reads up to the largest channel's cap; each page is held to its own channel's)
        if page.chan == "kernel" and n > PAIR_LIMITS["frame"]:
            return page.close(1009, "message too big")
        if page.chan == "agent" and n > AGENT_FRAME:
            return page.close(1009, "message too big")
        try:
            msg = strict_json(text)
        except (ValueError, RecursionError):
            return page.close(1007, "malformed JSON")
        if isinstance(msg, dict) and "relay" in msg:
            # (an alternate serialization of a control, or a forged one: never acted on (R17-CONTROL))
            return self.violation("a page's message with a relay key")
        self.page_message(page, msg)

    def on_binary(self, data):
        """A binary message on the leg: an engine page's only (the kernel's stream)."""
        try:
            gen, payload = split_prefix_bytes(data)
        except ControlError as e:
            return self.violation(str(e))
        page = self.pages.get(gen)
        if page is None:
            return self.violation("a page's message for no page this runner holds")
        if page.closed:
            return
        if page.chan != "engine":
            return self.violation("a binary message for a page that isn't an engine page")
        if len(payload) > ENGINE_FRAME:
            return page.close(1009, "message too big")
        if page.kernel is not None:
            page.kernel.page_bytes(page, payload)

    def control(self, c):
        op = c["relay"]
        if op == "cgen":
            return self.advance_cgen(c["cgen"])
        if op == "pong":
            self.pings_unanswered = 0
        elif op == "receipt":
            # (every byte before this receipt has been read: ordered socket, handled in order (design §5))
            self.stats["acks"] += 1
            self.leg.send_text(ack_text(c["r"]), "control")
        elif op == "page-open":
            if c["kind"] != "runner":
                return self.violation("a page for another kind of peer")
            if c["gen"] <= self.last_gen:
                return self.violation("a page's generation went back")
            self.last_gen = c["gen"]
            if c["chan"] == "engine":
                return self.open_engine(c)
            self.open_page(c["conn"], c["gen"], c["chan"])
        elif op == "page-close":
            p = self.pages.get(c["gen"])
            # (a page this runner holds: open, or ended or replaced here and owed its page-close)
            if p is None or p.conn != c["conn"]:
                return self.violation("a page-close for no page this runner holds")
            self.page_gone(p)
            del self.pages[c["gen"]]  # (the relay forwards nothing more for it: a message now is a violation)
            if self.page is p:
                self.page = None
        elif op == "revoked":
            self.fatal = Fatal("this computer's enrollment was revoked: it no longer runs code for the account", 3)
            self.leg.close(1000, "revoked")
        elif op == "dropped":
            pass  # (a runner only answers: nothing of its was sent without a page; nothing to do)

    def violation(self, why):
        self.stats["violations"] += 1
        self.err("The relay sent something this runner refuses (%s); reconnecting.\n" % why)
        if self.leg is not None:
            self.leg.close(1008, why[:100])

    # ---- pages
    def open_page(self, conn, gen, chan="kernel"):
        p = RelayPage(self, self.leg, conn, gen, chan)
        self.pages[gen] = p
        if chan == "terminal" and self.serve_terminals:
            pass  # (any number the relay admits (4 per remote); each its own generation and grant)
        elif chan == "agent":
            pass  # (its hello decides: refused, with how to start it, when this runner doesn't serve agents)
        elif chan != "kernel":
            # (a channel this runner doesn't serve: that page ended at once, nothing opened for it)
            return p.close(1008, "this runner doesn't offer %s pages" % chan)
        else:
            if self.page is not None and not self.page.closed:
                self.page_gone(self.page)  # (one kernel page at a time: the newer one replaces it)
            self.page = p

        def no_hello():
            if self.pages.get(gen) is p and not p.paired and not p.closed:
                p.close(1008, "no hello in time")
        p.hello_timer = self.timers.set_timeout(no_hello, PAIR_LIMITS["helloMs"])

    # ---- engine pages (r3 P2a)
    def idle_pass(self):
        """The idle stop's pass (every IDLE_PASS_S while the runner runs): each quiescent kernel past --idle stopped by
        its tree rule; its charge refunded only once reaped (the kernel's own)."""
        if self.engine is None:
            return []
        due = self.engine.idle_due()
        for (nb, entry), k in due:
            if self.engine.by_key.get((nb, entry)) is k:
                del self.engine.by_key[(nb, entry)]
            k.stop("idle for %s with no page and no running cell" % _human_s(k.idle.limit))
        return due

    def advance_cgen(self, cgen):
        """The relay's connection generation went up (a disconnect, sync off or reset): every engine page of an older
        one is detached; their kernels go on, unreachable until a page of this generation opens them."""
        if cgen <= self.cgen:
            return
        self.cgen = cgen
        for p in list(self.pages.values()):
            if p.chan == "engine" and not p.closed and p.engine["cgen"] < cgen:
                p.close(4412, "the connection's generation went up")

    def open_engine(self, c):
        p = RelayPage(self, self.leg, c["conn"], c["gen"], "engine")
        p.engine = {k: c[k] for k in ("nb", "entry", "sgen", "cgen")}
        self.pages[c["gen"]] = p
        nb, entry = c["nb"], c["entry"]
        if self.engine is None:
            return p.close(1008, "this runner doesn't offer engine pages")
        if c["cgen"] < self.cgen:
            return p.close(4409, "an older connection generation")
        if c["sgen"] <= self.nb_sgen.get(nb, 0):
            return p.close(4409, "an older page for this notebook")
        self.advance_cgen(c["cgen"])
        self.nb_sgen[nb] = c["sgen"]
        old = self.nb_page.get(nb)
        if old is not None and not old.closed:
            old.close(4009, "the notebook was opened in another page")
        self.engine.stop_other_entries(nb, entry, "the notebook's kernel changed")
        k = self.engine.get(nb, entry)
        fresh = k is None
        if fresh:
            from sagebrush.remote.admission import Refused
            try:
                k = self.engine.start(nb, entry)
            except Refused as e:
                # (said to the page in words, then that page ends; nothing else changes)
                p.paired = True
                p.send({"engine": "refused", "why": str(e)})
                return p.close(1008, "refused: %s" % str(e)[:80])
        p.paired = True  # (no hello: the relay bound the page's identity (H1); the kernel speaks first)
        p.kernel = k
        self.nb_page[nb] = p
        if getattr(k, "idle", None) is not None:
            k.idle.attach()
        k.attach(p, fresh)

    def terminals(self):
        if self.terms is None:
            from sagebrush.remote.terminal import Terminals
            self.terms = Terminals(self, asyncio.get_running_loop(), cwd=self.cwd)
        return self.terms

    # (the first kind's child and resume secret: on a runner with one kind, its only ones)
    @property
    def agent(self):
        slot = self.slots.get(self.agent_default)
        return slot.child if slot is not None else None

    @property
    def agent_resume(self):
        slot = self.slots.get(self.agent_default)
        return slot.resume if slot is not None else None

    @property
    def agent_resume_jkt(self):
        slot = self.slots.get(self.agent_default)
        return slot.resume_jkt if slot is not None else None

    def page_gone(self, p):
        if p.closed:
            return
        p.closed = True
        self.timers.clear_timeout(p.hello_timer)
        if p.chan == "engine":
            k, p.kernel = p.kernel, None
            if p.engine is not None and self.nb_page.get(p.engine["nb"]) is p:
                del self.nb_page[p.engine["nb"]]
            if k is not None:
                if getattr(k, "idle", None) is not None and k.page is p:
                    k.idle.detach()
                k.detach(p)  # (the kernel goes on, detached; a later page of its notebook and entry finds it)
            return
        if p.chan == "terminal":
            if self.terms is not None:
                self.terms.page_gone(p)  # (its grant ends; its session goes on, detached)
            p.token = None
            return
        if p.chan == "agent":
            a = p.slot.child if p.slot is not None else None
            if a is not None and a.page is p:
                a.detach()  # (the child stays for its grace; its page may come back)
            p.token = None
            return
        if p.paired:
            if self.paired_conn is p:
                self.paired_conn = None
            p.token = None
            self.gateway.socket_lost(p)

    def _refuse(self, p, rid, kind, message):
        # (said on this computer's terminal too: a page that can't pair is never silent here)
        chan = getattr(p, "chan", None) or "new"
        self.err("%s %s page was refused: %s\n" % ("An" if chan[0] in "aeiou" else "A", chan, message))
        p.send({"jsonrpc": "2.0", "id": rid if isinstance(rid, str) else None,
                "error": {"code": -32000, "message": message, "data": {"code": kind, "message": message}}})
        p.close(1008 if kind == "refused" else 1002, message)

    def page_message(self, p, msg):
        if not p.paired:
            return self.hello(p, msg)
        if p.chan == "terminal":
            return self.terminals().page_message(p, msg)
        if p.chan == "agent":
            return self.agent_message(p, msg)
        plain = isinstance(msg, dict)
        if plain and msg.get("unpair") is True and len(msg) == 1:
            self.gateway.shutdown()
            return p.close(1000, "unpaired")
        if plain and len(msg) == 1 and "cancel" in msg:
            return self.gateway.cancel(p, msg["cancel"])
        if plain and "id" in msg:
            return self.gateway.frame(p, msg)
        return p.close(1002, "not a message of this protocol")

    def hello(self, p, msg):
        envelope = None
        if p.chan == "agent":
            envelope = agent_envelope(msg)
            if envelope is None:
                return self._refuse(p, None, "protocol", "the first message must be the hello, signed")
            try:
                msg = strict_json(envelope[2])
            except (ValueError, RecursionError):
                return self._refuse(p, None, "protocol", "the first message must be the hello")
        ok = (isinstance(msg, dict) and msg.get("jsonrpc") == "2.0" and isinstance(msg.get("id"), str)
              and msg.get("method") == "hello" and isinstance(msg.get("params"), dict))
        rid = msg.get("id") if isinstance(msg, dict) else None
        if not ok:
            return self._refuse(p, rid, "protocol", "the first message must be the hello")
        q = msg["params"]
        if q.get("protocol") != 1 or isinstance(q.get("protocol"), bool):
            return self._refuse(p, rid, "protocol", "protocol 1 only")
        # (the transport picks the trust mode, never the message: on the relay, the page's session was checked by
        # the relay, so a code or session hello is refused here, as a codeless one is on loopback (§13.2))
        if "code" in q or "session" in q:
            return self._refuse(p, rid, "refused", "a code or session hello on the relay")
        if "via" in q and q["via"] != "relay":
            return self._refuse(p, rid, "refused", "this is the relay")
        # (a page's purpose is its channel's: a kernel page pairs as a kernel, a terminal page as a terminal)
        if q.get("purpose") != p.chan:
            other = "terminal" if p.chan == "kernel" else "kernel"
            why = "this page is paired for a %s, not a %s" % (p.chan, other) if q.get("purpose") == other else "this page is paired for a %s" % p.chan
            return self._refuse(p, rid, "refused", why)
        bad = page_key_error(q, self.stats)
        if bad:
            return self._refuse(p, rid, "refused", bad)
        if p.chan == "agent":
            if not self.serve_agents:
                return self._refuse(p, rid, "refused", "This computer's runner doesn't offer agent pages. "
                                    "Start it with: sagebrush remote --serve-agents --agent-cmd \"<your agent's command>\"")
            why = self.agent_proof(envelope, q["jkt"], "", None, "sb-agent-hello:%s" % self.key.remote_id, self.hello_jtis)
            if why:
                return self._refuse(p, rid, "refused", why)
            slot, why = self.agent_slot(q)
            if why:
                return self._refuse(p, rid, "refused", why)
            p.slot = slot
        self.timers.clear_timeout(p.hello_timer)
        p.paired = True
        p.jkt = q["jkt"]
        p.token = b64url(os.urandom(32))  # (this page's and this key's; never written anywhere)
        if p.chan == "agent":
            self.err("An agent page is paired (%s).\n" % p.slot.name)
            return self.agent_hello(p, rid, q)
        if p.chan == "terminal":
            self.err("A terminal page is paired.\n")
            # (its token is good for this page's terminal opens only: no kernel binding, nothing in the gateway)
            return p.send({"jsonrpc": "2.0", "id": rid, "result": {
                "protocol": 1, "purpose": "terminal", "via": "relay", "token": p.token,
                "nonce": self.gateway.current_nonce(), "limits": {"frame": TERMINAL_FRAME},
                # (the page's generation on this leg: its open's proof binds it (T5), and only the runner knows it)
                "gen": p.gen, "incarnation": self.incarnation, "channels": self.channels()}})
        self.paired_conn = p
        self.gateway.socket_paired(p)
        self.err("A page is paired.\n")
        p.send({"jsonrpc": "2.0", "id": rid, "result": {
            "protocol": 1, "purpose": "kernel", "via": "relay", "token": p.token, "nonce": self.gateway.current_nonce(),
            "limits": {"frame": PAIR_LIMITS["frame"]}, "incarnation": self.incarnation, "channels": self.channels()}})

    # ---- the agent channel (agent_child.py)
    def agent_proof(self, envelope, jkt, token, nonce, htu_base, jtis):
        """Why an agent page's signed message is refused, or None: dpop.py's check, with htu bound to this runner (and
        the page's generation, after the hello) and to the payload's SHA-256."""
        auth, proof, payload = envelope
        bad = _dpop.check(auth, proof, token=token, jkt=jkt, method="AGENT", htu="%s#%s" % (htu_base, _sha(payload)),
                          now_ms=self.now_ms(), jtis=jtis, nonce=nonce)
        if bad is None:
            return None
        if bad[0] == 503:
            return "Too many messages at once. Wait a moment, then try again."
        return "a message this runner can't verify (%s)" % bad[2]

    def agent_slot(self, q):
        """(the kind a hello asks for, None) or (None, why it's refused): its "agent", or the first kind when it names
        none.  Nothing changes here, for any kind."""
        if "agent" not in q:
            return self.slots[self.agent_default], None
        name, offered = q["agent"], ", ".join(self.slots)
        if not isinstance(name, str) or not AGENT_NAME.match(name):
            return None, "That isn't an agent's name. This computer's runner offers: %s." % offered
        if name not in self.slots:
            return None, "This computer's runner doesn't offer %s. It offers: %s." % (name, offered)
        return self.slots[name], None

    def agent_hello(self, p, rid, q):
        """The hello's verdict for its own kind, one transition with no await: take over, attach, start a fresh child,
        or refuse.  Another kind's child, page and resume secret are never looked at."""
        slot = p.slot
        resume, fresh, remember = q.get("resume"), q.get("fresh") is True, q.get("remember") is True
        a = slot.child if slot.child is not None and not slot.child.ended else None
        matches = (a is not None and isinstance(resume, str) and slot.resume is not None
                   and hmac.compare_digest(hashlib.sha256(resume.encode("utf-8", "surrogatepass")).digest(), slot.resume)
                   and hmac.compare_digest(p.jkt, slot.resume_jkt or ""))
        secret = None
        if matches:
            old = a.page
            if old is not None and old is not p and not old.closed:
                old.told("This chat is now open in another tab. Open it here again to bring it back.", 1000)
            a.attach(p)
        elif a is not None and a.page is not None and not a.page.closed:
            return self._refuse(p, rid, "refused", "The agent is already open in another page or tab. Close it there, then connect again here.")
        elif a is not None and not fresh:
            if isinstance(resume, str):
                return self._refuse(p, rid, "refused", "This agent session has ended. Connect again to start a new one.")
            return self._refuse(p, rid, "refused", "A chat is running on this runner. Reopen it from its tab, or start a new chat here, which ends that one.")
        else:
            if a is not None:
                a.stop("the person started a new chat")
            a = slot.child = AgentChild(slot.cmd, cwd=self.cwd, log=self.slot_log(slot), grace_ms=self.agent_grace_ms,
                                        on_exit=self._agent_exited, allow_endpoint=self.allow_endpoint)
            slot.resume = slot.resume_jkt = None
            if remember:
                secret = b64url(os.urandom(32))
                slot.resume = hashlib.sha256(secret.encode("ascii")).digest()
                slot.resume_jkt = p.jkt
            a.attach(p)
            t = asyncio.ensure_future(self._agent_start(slot, a))
            self.agent_starts.add(t)
            t.add_done_callback(self.agent_starts.discard)
        p.paired = True
        p.nonce = b64url(os.urandom(16))
        result = {"protocol": 1, "purpose": "agent", "via": "relay", "token": p.token, "nonce": p.nonce,
                  "maxFrameBytes": AGENT_ADVERTISED, "limits": {"frame": AGENT_FRAME}, "gen": p.gen,
                  "incarnation": self.incarnation, "remote_id": self.key.remote_id, "channels": self.channels(),
                  "resumed": bool(matches), "agent": slot.name, "agents": list(self.slots)}
        if secret is not None:
            result["resume"] = secret
        p.send({"jsonrpc": "2.0", "id": rid, "result": result})

    def slot_log(self, slot):
        """A kind's log: the first kind's is agent.log (the given one, if any); every other kind's is its own file in
        the same folder, agent-<name>.log, whatever its name ("default" included), so no two kinds share one."""
        if slot.log is None:
            base = self.agent_log
            if slot.name == self.agent_default:
                slot.log = base if base is not None else AgentLog()
            else:
                slot.log = AgentLog(base.folder if base else None, **({"max_bytes": base.max} if base else {}), name=slot.name)
        return slot.log

    async def _agent_start(self, slot, a):
        try:
            if slot.builtin:
                # (the built-in agent's tree, verified before this start, or built again from its pins: never run as
                # it was if it changed)
                inst = await asyncio.to_thread(agent_runtime.ensure, None, None, None, lambda t: self.err(t + "\n"))
                a.argv = inst.argv()
            await a.start()
        except (OSError, ValueError, agent_runtime.AgentRuntimeError) as e:
            a.ended = True
            if slot.child is a:
                slot.child = None
                slot.resume = slot.resume_jkt = None
            how = "--agent-cmd" if slot.name == "default" else "--agent %s=..." % slot.name
            terminal, words = agent_runtime.start_failure(e, None if slot.builtin else slot.cmd, how)
            self.err(("%s\n" % terminal) if slot.name == self.agent_default else ("[agent %s] %s\n" % (slot.name, terminal)))
            page = a.page
            if page is not None and not page.closed:
                page.told(words, 1011)

    def _agent_exited(self, a):
        for slot in self.slots.values():
            if slot.child is a:  # (a replaced child's exit changes nothing for its kind's new one)
                slot.child = None
                slot.resume = slot.resume_jkt = None
        # (on this computer's terminal: what ended it and the last line it wrote, redacted as the log is; the page
        # gets the exit's words only, never the agent's stderr)
        if a.exit_text and not a.stopped_by_runner:
            last = a.log.last if a.log is not None else None
            self.err("%s.%s\n" % (a.exit_text, (" Its last words: %s" % last) if last else "")
                     + ("  (the whole log: %s)\n" % a.log.path if a.log is not None and getattr(a.log, "path", None) else ""))

    def stop_slot(self, slot, why):
        a, slot.child = slot.child, None
        slot.resume = slot.resume_jkt = None
        if a is not None:
            a.stop(why)

    def stop_agent(self, why):
        """Every kind's child, a start under way included (its stop ends the group once it exists)."""
        for slot in self.slots.values():
            self.stop_slot(slot, why)

    def agent_message(self, p, msg):
        """A paired agent page's message: verified before anything, then handled (unpair, interrupt) or forwarded."""
        env = agent_envelope(msg)
        if env is None:
            return p.close(1002, "not a message of this protocol")
        slot = p.slot
        a = slot.child if slot is not None else None
        if a is None or a.page is not p:
            return  # (a page its kind's child no longer has attached: its message has no effect)
        why = self.agent_proof(env, p.jkt, p.token, p.nonce,
                               "sb-agent:%s/%s/%d" % (self.key.remote_id, self.incarnation, p.gen), p.jtis)
        if why:
            return p.notice(why)
        payload = env[2]
        try:
            inner = strict_json(payload)
        except (ValueError, RecursionError):
            return p.notice("a message that isn't JSON")
        if not isinstance(inner, dict) or "relay" in inner:
            return p.notice("a message this connection doesn't carry")
        if inner == {"unpair": True}:
            self.stop_slot(slot, "the person disconnected it")  # (its own kind's only)
            return p.close(1000, "unpaired")
        if inner == {"interrupt": True}:
            return a.interrupt()
        if not a.send(payload):
            text = "The agent isn't reading messages right now. Try again in a moment."
            if isinstance(inner.get("id"), (str, int)) and "method" in inner:
                return p.send({"jsonrpc": "2.0", "id": inner["id"], "error": {"code": -32002, "message": text,
                                                                              "data": {"code": "busy"}}})
            return p.notice(text)

    def inbound_limit(self):
        """The largest message this runner takes from the relay: its largest channel's cap plus the generation prefix."""
        if self.engine is not None:
            return RELAY_LIMITS["inboundEngine"]
        return RELAY_LIMITS["inboundAgents" if self.serve_agents else "inbound"]

    def channels(self):
        """The page channels this runner serves (T6: the page offers Terminal when it is listed)."""
        return (["kernel"] + (["terminal"] if self.serve_terminals else []) + (["agent"] if self.serve_agents else [])
                + (["engine"] if self.engine is not None else []))

    # ---- the leg's life
    def on_end(self, code, reason):
        for p in list(self.pages.values()):
            self.page_gone(p)
        self.pages.clear()
        self.page = None
        self.end_code, self.end_reason = code, reason
        if code == 4403 and self.fatal is None:
            self.fatal = Fatal("this computer's enrollment was revoked: it no longer runs code for the account", 3)
        elif code == 4009 and self.fatal is None:
            self.fatal = Fatal("another `sagebrush remote` with this computer's key took over", 4)
        if code in (4403, 4009):
            self.stop_agent("this runner's enrollment was revoked or replaced")  # (before anything could re-attach)
        if self.leg_ended is not None and not self.leg_ended.done():
            self.leg_ended.set_result(code)

    async def pinger(self, leg):
        while not leg.closed:
            await self.sleep(RELAY_LIMITS["pingMs"] / 1000)
            if leg.closed:
                return
            if self.pings_unanswered >= RELAY_LIMITS["missedPongs"]:
                self.err("The relay stopped answering; reconnecting.\n")
                return leg.abort("no pong")
            self.pings_unanswered += 1
            self.stats["pings"] += 1
            leg.send_text(ping_text(), "control")

    async def idle_loop(self):
        """The idle stop's pass every IDLE_PASS_S, for the runner's whole life: through legs, losses and backoffs alike
        (kernels outlive legs); cancelled when run() ends."""
        while True:
            await self.sleep(IDLE_PASS_S)
            self.idle_pass()

    async def run(self, stop, sock=None):
        """Dial, serve, dial again, until stop is set or a Fatal; returns the exit status.  With sock (--relay-fd):
        serve that one leg, never dialed again, until it ends."""
        if self.engine is not None and self.idle_task is None:
            self.idle_task = asyncio.ensure_future(self.idle_loop())
        try:
            return await (self._run(stop) if sock is None else self._run_fd(stop, sock))
        finally:
            if self.idle_task is not None:
                self.idle_task.cancel()
                try:
                    await self.idle_task
                except BaseException:
                    pass
                self.idle_task = None

    async def _run_fd(self, stop, sock):
        """The host channel's one leg (FdLeg): served until it ends or stop is set; 0, or a Fatal's code (revoked)."""
        self.leg_ended = asyncio.get_running_loop().create_future()
        self.pings_unanswered = 0
        self.last_gen, self.page, self.pages = 0, None, {}
        sock.setblocking(False)
        reader, writer = await asyncio.open_unix_connection(sock=sock)
        self.leg = FdLeg(reader, writer, self.on_text, self.on_end, inbound=self.inbound_limit(),
                         on_binary=self.on_binary if self.engine is not None else None).start()
        self.stats["legs"] += 1
        self.err("Serving pages over the host's connection.\n")
        ping = asyncio.ensure_future(self.pinger(self.leg))
        stopping = asyncio.ensure_future(stop.wait())
        await asyncio.wait([self.leg_ended, stopping], return_when=asyncio.FIRST_COMPLETED)
        ping.cancel()
        stopping.cancel()
        if not self.leg.closed:
            self.leg.close(1001, "the runner stopped")
        if self.fatal is not None:
            self.err("Stopped: %s.\n" % self.fatal)
            return self.fatal.code
        if not stop.is_set():
            # (no dialing again on this path: the command ends, its kernels stopped; the host starts it again)
            self.err("The host's connection ended (%s%s); stopping.\n"
                     % (self.end_code, ": %s" % self.end_reason if self.end_reason else ""))
        return 0

    async def _run(self, stop):
        attempt = 0
        first = True
        while not stop.is_set():
            delay = 0
            up_at = None
            try:
                self.leg_ended = asyncio.get_running_loop().create_future()
                self.pings_unanswered = 0
                self.last_gen, self.page, self.pages = 0, None, {}  # (generations are the leg's)
                # (Stop while connecting returns at once: the challenge or the dial in its thread is let go, and a
                # socket it makes later is closed (_in_thread))
                opening = asyncio.ensure_future(open_leg(self.origin, self.key, self.on_text, self.on_end, post=self.post,
                                                         inbound=self.inbound_limit(),
                                                         agents=list(self.slots) if self.serve_agents else None,
                                                         on_binary=self.on_binary if self.engine is not None else None))
                stopped = asyncio.ensure_future(stop.wait())
                await asyncio.wait([opening, stopped], return_when=asyncio.FIRST_COMPLETED)
                stopped.cancel()
                if not opening.done():
                    opening.cancel()
                    try:
                        await opening
                    except BaseException:
                        pass
                    break
                self.leg = opening.result()
                if stop.is_set():
                    break
                self.leg.start()
                self.stats["legs"] += 1
                up_at = time.monotonic()
                self.err("Connected to %s as %s. In a notebook, choose \"Remote: %s\" in the menu next to Run all, or open Terminal on your computer from its ... menu.\n" % (self.origin, self.key.name, self.key.name)
                         if first else "Reconnected.\n")
                first = False
                ping = asyncio.ensure_future(self.pinger(self.leg))
                stopping = asyncio.ensure_future(stop.wait())
                await asyncio.wait([self.leg_ended, stopping], return_when=asyncio.FIRST_COMPLETED)
                ping.cancel()
                stopping.cancel()
                if stop.is_set():
                    break
                if self.end_code == 4429:
                    delay = RELAY_LIMITS["budgetBackoffMs"]
                    self.err("The account's daily relay budget is used up; trying again later.\n")
            except Retry as e:
                delay = e.delay_ms
                self.err("Can't connect: %s.\n" % e)
            except Fatal as e:
                self.fatal = e
            if self.fatal is not None:
                break
            if up_at is not None and time.monotonic() - up_at >= RELAY_LIMITS["stableMs"] / 1000:
                attempt = 0
            delay = max(delay, backoff_ms(attempt, self.rnd))
            attempt += 1
            self.delays.append(delay)
            waiting = asyncio.ensure_future(stop.wait())
            try:
                await asyncio.wait_for(asyncio.shield(waiting), delay / 1000)
            except asyncio.TimeoutError:
                pass
            waiting.cancel()
        if self.leg is not None and not self.leg.closed:
            self.leg.close(1001, "the runner stopped")
        if self.fatal is not None:
            self.err("Stopped: %s.\n" % self.fatal)
            return self.fatal.code
        return 0


async def finish_agent_starts(runner, wait_s=None):
    """At the runner's exit, after stop_agent: a start still under way.  Its process, if it exists, was already ended
    with its group (its pid is known from the spawn on); the start is given wait_s to tidy up, then cancelled, which
    tidies up the same way (the group ended, the process reaped), before drain_groups looks.  Returns the starts that
    were cancelled."""
    wait_s = AGENT_START_WAIT_S if wait_s is None else wait_s
    if not runner.agent_starts:
        return set()
    _, pending = await asyncio.wait(list(runner.agent_starts), timeout=wait_s)
    for t in pending:
        t.cancel()
    if pending:
        runner.err("An agent start still under way at the exit was cancelled after %g s.\n" % wait_s)
        await asyncio.wait(pending, timeout=wait_s)
    return pending


async def run_relay(key, err=None, cwd=None, agents=False, agent_cmds=None, builtin_agent=False, sock=None, jupyter=None,
                    allow_endpoint=False):
    """`sagebrush remote`: until Ctrl-C or SIGTERM (close 1001, the kernels' groups stopped: R8), or a Fatal; with sock
    (--relay-fd, key None), until that leg ends too.  jupyter: a kernelspec's name, whose Jupyter kernel each notebook
    gets (jupyter_child.py) instead of the runner's own Python (child.py)."""
    port = None
    if jupyter is not None:
        from sagebrush.remote.gateway import ChildPort
        port = ChildPort(cwd, module="sagebrush.remote.jupyter_child", args=["--kernel", jupyter])
    runner = RelayRunner(key, err=err, cwd=cwd, agents=agents, agent_cmds=agent_cmds, builtin_agent=builtin_agent, port=port,
                         allow_endpoint=allow_endpoint)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    import signal
    for s in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(s, stop.set)
        except (NotImplementedError, RuntimeError):
            pass
    try:
        code = await runner.run(stop, sock)
    finally:
        runner.stop_agent("the runner stopped")
        if runner.engine is not None:
            runner.engine.stop_all("the runner stopped")
        await finish_agent_starts(runner)  # (it says so when it cancels a start)
        runner.gateway.shutdown()
        if runner.terms is not None:
            runner.terms.stop_all()
            from sagebrush.remote.terminal import drain_sessions
            left = await drain_sessions(3.0)  # (every PTY session empty, a late group included, before drain_groups)
            if left:
                runner.err("Terminal sessions %s were killed at the deadline.\n" % ", ".join(map(str, left)))
        from sagebrush.remote.gateway import drain_groups
        left = await drain_groups(3.0)
        if left:
            runner.err("Process groups %s were killed at the deadline.\n" % ", ".join(map(str, left)))
    return code


USAGE = """usage: sagebrush remote [--jupyter [KERNEL]] [--serve-agents --agent-cmd COMMAND | --serve-agents --agent NAME=COMMAND ...] [--allow-agent-endpoint]
       sagebrush remote --relay-fd N

  --jupyter [KERNEL]   each notebook runs on a real Jupyter kernel of this computer: the kernelspec KERNEL (python3
                       when not given; `jupyter kernelspec list` shows the names), with its own packages, magics
                       (%matplotlib, !ls) and display, instead of this Python with the Sagebrush engine.  This Python
                       needs jupyter_client.  Sage mode on a Python kernel needs sagebrush installed in its Python
                       too; a sagemath kernel takes Sage cells as written.

  --relay-fd N         the host daemon's runner: serve kernel and terminal pages over fd N, a connected Unix stream
                       socket it passed down, instead of the cloud relay (no key, enrollment, origin or agents; it
                       takes no other option).  The command ends when that socket closes.

  --serve-agents       also serve agent pages: the person's own agent, chatting beside their notebooks.  The agent
                       runs as you, in the folder this command was started in, and can change files there.
                       Without --agent-cmd or --agent, it's the built-in agent: the reviewed sagebrush-agent
                       release and a Node to run it, fetched and checked by the runner itself the first time
                       (about 200 MB, kept under ~/.local/state/sagebrush/remote/agent). You need only
                       Claude Code, installed and signed in.
  --agent-cmd COMMAND  your own agent's command instead (split like a shell's words, never run through a shell).
                       Its name is "default".
  --agent NAME=COMMAND another agent the page can pick by NAME (a lowercase letter, then up to 15 lowercase letters,
                       digits or -), started with COMMAND as --agent-cmd's is; repeat it for each, at most 4 in all.
                       Of --agent-cmd and the --agent options, the first given is the one a page gets when it names none.
  --allow-agent-endpoint
                       with --serve-agents: let the agent use a provider endpoint set in this terminal
                       (ANTHROPIC_BASE_URL, OPENAI_BASE_URL and the like), for your own agent against your own proxy.
                       Without it, a runner serving agents won't start with one set, and its agent never sees one.
                       It says each endpoint it lets through (scheme, host and port only).  (The built-in agent still
                       refuses another Anthropic endpoint itself.)

The agent gets one JSON message per line on stdin and answers on stdout. The runner's own lines start with
{"relay": ...}: first {"relay":{"start":{"frame":F,"protocol":1,"epoch":0}}}, where F is the largest message in
bytes either way, then {"relay":{"page":"detached",...}} and {"relay":{"page":"attached",...}} as pages go and
come. An agent must ignore a relay line it doesn't know, and must never send one: an agent that does is stopped.
"""


def parse_args(argv):
    """(agents, [(name, argv)]) in the order given, or raises ValueError with the reason."""
    import shlex
    agents, kinds, default = False, [], False
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--serve-agents":
            agents = True
        elif a == "--agent-cmd":
            if i + 1 >= len(argv) or not shlex.split(argv[i + 1]):
                raise ValueError("--agent-cmd needs the agent's command")
            if default:
                raise ValueError("--agent-cmd is given twice")
            default = True
            kinds.append(("default", shlex.split(argv[i + 1])))
            i += 1
        elif a == "--agent":
            if i + 1 >= len(argv) or "=" not in argv[i + 1]:
                raise ValueError("--agent needs NAME=COMMAND")
            name, cmd = argv[i + 1].split("=", 1)
            kinds.append((name, shlex.split(cmd)))
            i += 1
        else:
            raise ValueError("unknown argument %s" % a)
        i += 1
    if kinds and not agents:
        raise ValueError("--agent-cmd and --agent need --serve-agents")
    return agents, agent_kinds(kinds)


_KERNEL_NAME = re.compile(r"^(?!\.\.?$)[A-Za-z0-9_.][A-Za-z0-9._-]{0,63}$")


def endpoint_shown(value):
    """An endpoint variable's value as the runner says it: only its scheme, host and port, parsed as a URL; never its
    userinfo, path, query or fragment, where a credential may sit; "set" for a value that isn't such a URL (a
    CLAUDE_CODE_USE_* switch). One line, printable ASCII only (sec2 and Codex on #12677)."""
    from urllib.parse import urlsplit
    v = value.strip()
    # (a backslash or a control character: parsers disagree on where the host ends (WHATWG reads \ as /), so the value
    #  isn't named at all (Codex on #12677))
    if "\\" in v or any(ord(c) < 0x20 or ord(c) == 0x7f for c in v):
        return "set"
    try:
        u = urlsplit(v)
        host, port = u.hostname, u.port
    except ValueError:
        return "set"
    if u.scheme not in ("http", "https") or not host or not re.fullmatch(r"[A-Za-z0-9.:\[\]-]{1,253}", host):
        return "set"
    return "%s://%s%s" % (u.scheme, "[%s]" % host if ":" in host else host, "" if port is None else ":%d" % port)


def take_allow_endpoint(argv):
    """(argv without --allow-agent-endpoint, whether it was given). Only an option counts: the value of --agent-cmd or
    --agent is never read as the flag, whatever it is (Codex on #12677)."""
    rest, allow, i = [], False, 0
    while i < len(argv):
        a = argv[i]
        if a in ("--agent-cmd", "--agent") and i + 1 < len(argv):
            rest += argv[i:i + 2]
            i += 2
            continue
        if a == "--allow-agent-endpoint":
            allow = True
        else:
            rest.append(a)
        i += 1
    return rest, allow


def take_jupyter(argv):
    """(argv without --jupyter [KERNEL], the kernel's name or None), or raises ValueError.  KERNEL is the next
    argument when it isn't an option; a kernelspec's name is letters, digits, ., _ and -."""
    rest, name, i = [], None, 0
    while i < len(argv):
        a = argv[i]
        if a == "--jupyter" or a.startswith("--jupyter="):
            if name is not None:
                raise ValueError("--jupyter is given twice")
            if a.startswith("--jupyter="):
                name = a[len("--jupyter="):]
            elif i + 1 < len(argv) and not argv[i + 1].startswith("-"):
                name = argv[i + 1]
                i += 1
            else:
                name = "python3"
            if not _KERNEL_NAME.match(name):
                raise ValueError("--jupyter takes a kernelspec's name (letters, digits, ., _ and -): %r" % name)
        else:
            rest.append(a)
        i += 1
    return rest, name


def is_relay_fd(argv):
    return any(a == "--relay-fd" or a.startswith("--relay-fd=") for a in argv)


def main_fd(argv):
    """`sagebrush remote --relay-fd N`: the host channel's runner (see FdLeg).  Only that option: never with an origin,
    enrollment, key, loopback, port or agent option.  Every other inherited fd above 2 is closed first; then fd N must
    be a connected Unix stream socket.  Reads no key file and no key from the environment."""
    if len(argv) == 2 and argv[0] == "--relay-fd":
        n = argv[1]
    elif len(argv) == 1 and argv[0].startswith("--relay-fd="):
        n = argv[0][len("--relay-fd="):]
    else:
        sys.stderr.write("sagebrush remote: --relay-fd N takes no other option (no origin, login, key, loopback, port "
                         "or agents): %s\n" % " ".join(argv))
        return 2
    # (at most 10 significant digits before int(): no long-integer parse, and nothing above 2**31 - 1, an fd's
    # ceiling; leading zeros don't count, so 0003 is fd 3)
    if not (n.isascii() and n.isdigit() and len(n.lstrip("0")) <= 10) or not 3 <= int(n.lstrip("0") or "0") <= 2**31 - 1:
        sys.stderr.write("sagebrush remote: --relay-fd takes a file descriptor number, 3 to 2147483647\n")
        return 2
    if os.name == "nt":
        sys.stderr.write("sagebrush remote: --relay-fd is not on Windows\n")
        return 2
    n = int(n.lstrip("0"))
    try:
        close_other_fds(n)
    except RuntimeError as e:
        sys.stderr.write("sagebrush remote: --relay-fd refused: %s\n" % e)
        return 2
    try:
        sock = take_relay_fd(n)
    except ValueError as e:
        sys.stderr.write("sagebrush remote: --relay-fd refused: %s\n" % e)
        return 2
    return asyncio.run(run_relay(None, sock=sock))


def main(argv):
    """`sagebrush remote`: enroll first if this computer isn't, then serve its account's pages through the relay."""
    if argv and argv[0] in ("-h", "--help"):
        sys.stdout.write(USAGE)
        return 0
    if is_relay_fd(argv):
        return main_fd(argv)
    try:
        # (--jupyter first, as before this flag: what parse_args then sees as --agent-cmd's value is unchanged, and the
        #  endpoint flag is read only where parse_args would read an option (Codex on #12677))
        argv, jupyter = take_jupyter(argv)
        argv, allow_endpoint = take_allow_endpoint(argv)
        agents, agent_cmds = parse_args(argv)
    except ValueError as e:
        sys.stderr.write("sagebrush remote: %s\n%s" % (e, USAGE))
        return 2
    if jupyter is not None:
        # (first, before an enrollment that may wait for an approval, as the agent's preflight: a missing
        # jupyter_client or kernelspec, with its fix)
        try:
            from jupyter_client.kernelspec import KernelSpecManager, NoSuchKernel
        except ImportError:
            sys.stderr.write("sagebrush remote: --jupyter needs jupyter_client in this Python (%s)\n  To fix it: %s -m pip "
                             "install jupyter_client\n" % (sys.executable, sys.executable))
            return 2
        try:
            KernelSpecManager().get_kernel_spec(jupyter)
        except NoSuchKernel:
            sys.stderr.write("sagebrush remote: no Jupyter kernel named %r here (`jupyter kernelspec list` shows the "
                             "names)\n" % jupyter)
            return 2
    # (first, before an enrollment that may wait for an approval: what the agent will need here, and the built-in
    # agent itself, so a person sees a missing Claude Code before they go and approve this computer)
    builtin = agents and not agent_cmds
    if agents:
        # (an endpoint variable in this terminal would send the person's key or sign-in elsewhere: the runner doesn't
        #  start, whichever agent it serves (the security review's secret-destination audit, Dec 11 2026))
        bad = agent_runtime.endpoint_refusals()
        if bad and allow_endpoint:
            # (the person's explicit flag: said at the start, each variable with its value, so it is never silent)
            for k in bad:
                sys.stderr.write("sagebrush remote: --allow-agent-endpoint: the agent gets %s (%s)\n"
                                 % (k, endpoint_shown(os.environ[k])))
        elif bad:
            sys.stderr.write("sagebrush remote: %s %s set in this terminal, and the agent never runs against another "
                             "endpoint. To fix it: unset %s   (then start the runner again)\n"
                             % (", ".join(bad), "is" if len(bad) == 1 else "are", " ".join(bad)))
            return 2
        # (before anything connects: what the agent will need on this computer and isn't here, each with its fix)
        for problem, fix in agent_runtime.preflight(None if builtin else agent_cmds[0][1]):
            sys.stderr.write("For the agent: %s\n  To fix it: %s\n" % (problem, fix))
    if builtin:
        try:
            inst = agent_runtime.ensure(say=lambda t: sys.stderr.write(t + "\n"))
            cmd = inst.argv()
        except agent_runtime.AgentRuntimeError as e:
            # (notebooks and terminals still work; an agent page is told this, and the next start tries again)
            sys.stderr.write("The built-in agent couldn't be set up: %s\nNotebooks and terminals still work; the "
                             "agent is tried again when a page starts a chat.\n" % e)
            cmd = ["<the built-in agent>"]
        agent_cmds = agent_kinds([("default", cmd)])
    try:
        key = _keys.load()
    except _keys.OldKeyFile:
        key = None  # (an older release's key file: enrolled again below, as with none; login keeps the old one aside)
    except _keys.KeyFileError as e:
        sys.stderr.write("sagebrush remote: %s\n" % e)
        return 1
    if key is None:
        from sagebrush.remote.enroll import main as login_main
        code = login_main([], continuing=True)
        if code:
            return code
        key = _keys.load()
    try:
        check_origin(key.origin)
    except EnrollError as e:
        sys.stderr.write("sagebrush remote: the key file's origin: %s\n" % e)
        return 1
    return asyncio.run(run_relay(key, agents=agents, agent_cmds=agent_cmds, builtin_agent=builtin, jupyter=jupyter,
                                 allow_endpoint=allow_endpoint))
