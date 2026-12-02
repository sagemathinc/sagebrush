"""`sagebrush remote --relay-fd N` (sagebrush/remote/relay.py, FdLeg; design remote-engine-over-channel d2, SEC R1
and R5): the relay protocol over an inherited, connected Unix stream socket, the host daemon's end played here over a
socketpair with test_remote_relay.py's RelaySide (its framing swapped for FdLeg's: a 4-byte big-endian length, the
top bit for binary):

- an engine page (test_remote_engine_page.py's kernel double): attach, text and binary both ways, a receipt acked;
- a kernel page: the hello and a gateway RPC (g.bind) with real DPoP proofs (node), then page-close;
- a terminal page: page-open, its hello (node), page-close, nothing left held;
- refusals that end the leg (and the command, exit 0, no redial): an oversize length, a zero length, binary to a
  runner without engine pages, text that isn't UTF-8;
- the fd: a pipe, a datagram socket, an unconnected and a listening socket refused (and by the command, exit 2);
  --relay-fd with any other option refused;
- an fd above a lowered RLIMIT_NOFILE closed all the same (SEC B H1); an fd table that can't be listed refuses the
  start (fail closed, the amended H1);
- the command as a process: every other inherited fd closed at start (a pipe's write end sees its reader's EOF), the
  relay fd close-on-exec, a receipt acked over it, and exit 0 when the host closes its end.

    python engine/py/test_remote_relay_fd.py
"""
import asyncio
import io
import json
import os
import socket
import sys
import time
from contextlib import redirect_stderr

from sagebrush.remote import relay as R
from sagebrush.remote import pair as P
from sagebrush.remote.gateway import drain_groups

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from test_remote_pair import Signer, Page, aio  # noqa: E402
from test_remote_relay import RelaySide, NODE, hello, b64u  # noqa: E402
from test_remote_engine_page import Kernel, open_engine, msg  # noqa: E402


class FdSide(RelaySide):
    """The host daemon's end of the socketpair: RelaySide's page and relay roles, FdLeg's framing."""

    def __init__(self, reader, writer):
        super().__init__(type("Host", (), {"window": None})(), reader, writer, b"")

    def _frame(self):
        b = self.buf
        if len(b) < 4:
            return None
        w = int.from_bytes(b[:4], "big")
        n = w & 0x7FFFFFFF
        assert n > 0, "the runner sent a zero-length message"
        if len(b) < 4 + n:
            return None
        payload = bytes(b[4:4 + n])
        del b[:4 + n]
        return (0x2 if w & 0x80000000 else 0x1), payload

    def raw(self, op, payload, fin=True, masked=False, rsv=0):
        assert op in (0x1, 0x2), "no control frames on the fd"
        self.w.write(fd_frame(payload, op == 0x2))


def fd_frame(payload, binary=False):
    return (len(payload) | (0x80000000 if binary else 0)).to_bytes(4, "big") + payload


class Run:
    """A RelayRunner on one end of a socketpair (run(stop, sock)), the host's FdSide on the other."""

    async def start(self, kernels=False):
        Kernel.made = []
        a, b = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        self.said = []
        self.runner = R.RelayRunner(None, err=self.said.append, kernels=Kernel if kernels else None)
        self.stop = asyncio.Event()
        self.task = asyncio.ensure_future(self.runner.run(self.stop, a))
        self.host_sock = b
        r, w = await asyncio.open_unix_connection(sock=b)
        self.side = FdSide(r, w)
        return self

    async def end(self):
        self.stop.set()
        try:
            await asyncio.wait_for(self.task, 10)
        except Exception:
            pass
        self.runner.gateway.shutdown()
        if self.runner.engine is not None:
            self.runner.engine.stop_all("the runner stopped")
        await drain_groups(3.0)
        self.side.w.close()


async def settle():
    await asyncio.sleep(0.15)


# ================= pages over the fd

@aio
async def test_engine_page_round_trip():
    t = await Run().start(kernels=True)
    try:
        side = t.side
        assert t.runner.origin is None and t.runner.channels() == ["kernel", "terminal", "engine"]
        open_engine(side, 1, nb="nbA", entry="python")
        assert await msg(side) == ("text", 1, {"engine": "attached", "nb": "nbA", "entry": "python", "fresh": True})
        side.send_text("1\nhello kernel")
        assert await msg(side) == ("text", 1, "echo:hello kernel")
        side.raw(0x2, b"1\n" + b"\x01\x02\x03")
        assert await msg(side) == ("binary", 1, b"\x03\x02\x01")
        r22 = b64u(os.urandom(16))
        side.control(relay="receipt", r=r22, upto=10)
        await settle()
        assert {"relay": "ack", "r": r22} in side.controls, side.controls
        side.control(relay="page-close", conn="c1", gen=1)
        await settle()
        k = Kernel.made[0]
        assert ("detach", 1) in k.events and not any(e[0] == "stop" for e in k.events), k.events
        assert not t.task.done() and t.runner.stats["violations"] == 0
    finally:
        await t.end()
    # (the kernel is stopped at the runner's end only)
    assert Kernel.made[0].events[-1] == ("stop", "the runner stopped"), Kernel.made[0].events


@aio
async def test_kernel_page_rpc():
    if NODE is None:
        print("  (no node) SKIPPED")
        return
    sg = await Signer().start()
    t = await Run().start()
    try:
        side = t.side
        side.control(relay="page-open", conn="c1", kind="runner", gen=1)
        side.send(hello(sg))
        r = await side.json()
        assert r["result"]["via"] == "relay" and r["result"]["incarnation"] == t.runner.incarnation, r
        page = Page(side, sg, r["result"]["token"], r["result"]["nonce"])
        st, b = await page.answer(await page.request("g.bind", {}, {}))
        assert st == 200 and b["binding"] == "b1", (st, b)
        side.control(relay="page-close", conn="c1", gen=1)
        await settle()
        assert t.runner.paired_conn is None and not t.runner.pages and not t.task.done()
    finally:
        await t.end()
        sg.close()


@aio
async def test_terminal_page_open_close():
    t = await Run().start()
    sg = await Signer().start() if NODE is not None else None
    try:
        side = t.side
        side.control(relay="page-open", conn="c1", kind="runner", chan="terminal", gen=1)
        await settle()
        assert t.runner.pages[1].chan == "terminal" and not t.runner.pages[1].closed
        if sg is not None:
            side.send(hello(sg, purpose="terminal"))
            r = await side.json()
            res = r["result"]
            assert res["purpose"] == "terminal" and res["gen"] == 1 and res["limits"]["frame"] == R.TERMINAL_FRAME, r
        side.control(relay="page-close", conn="c1", gen=1)
        await settle()
        assert not t.runner.pages and not t.task.done() and t.runner.stats["violations"] == 0
        # (a message for the closed page is a violation: the leg ends, and with it the command, exit 0)
        side.send({"id": "x"}, gen=1)
        assert await side.closed_with() is None  # (eof: no close frame on this transport)
        assert await asyncio.wait_for(t.task, 10) == 0
        assert any("ended" in s for s in t.said), t.said
    finally:
        await t.end()
        if sg is not None:
            sg.close()


# ================= refusals that end the leg

async def ends_with(write, kernels=False):
    t = await Run().start(kernels=kernels)
    try:
        t.side.control(relay="page-open", conn="c1", kind="runner", chan="terminal", gen=1)
        write(t.side.w)
        assert await t.side.closed_with() is None
        assert await asyncio.wait_for(t.task, 10) == 0  # (no redial: the command ends)
        return t.runner.end_code
    finally:
        await t.end()


@aio
async def test_oversize_zero_and_malformed_close():
    cap = R.RELAY_LIMITS["inbound"]
    # (an oversize length is refused from its header: nothing of its body is awaited)
    assert await ends_with(lambda w: w.write((cap + 1).to_bytes(4, "big"))) == 1009
    assert await ends_with(lambda w: w.write((0x7FFFFFFF).to_bytes(4, "big"))) == 1009
    big_binary = (R.RELAY_LIMITS["inboundEngine"] + 1 | 0x80000000).to_bytes(4, "big")
    assert await ends_with(lambda w: w.write(big_binary), kernels=True) == 1009
    assert await ends_with(lambda w: w.write(b"\0\0\0\0")) == 1002
    assert await ends_with(lambda w: w.write(fd_frame(b"1\n\x07", binary=True))) == 1003  # (no engine pages here)
    assert await ends_with(lambda w: w.write(fd_frame(b"1\n\xff\xfe"))) == 1007
    # (exactly the cap is read, then held to its page's channel cap: that page closed, the leg kept)
    t = await Run().start()
    try:
        t.side.control(relay="page-open", conn="c1", kind="runner", chan="terminal", gen=1)
        t.side.w.write(fd_frame(b"1\n" + b"x" * (cap - 2)))
        await settle()
        assert {"relay": "close", "gen": 1} in t.side.controls and not t.task.done(), t.side.controls
    finally:
        await t.end()


def test_framing_out():
    leg = R.FdLeg(None, None, lambda t: None, lambda c, r: None)
    assert leg.message_frame(b"1\nab", False) == b"\0\0\0\x041\nab"
    assert leg.message_frame(b"1\nab", True) == b"\x80\0\0\x041\nab"
    assert leg.overhead(10) == 4
    try:
        leg.message_frame(b"", False)
        raise AssertionError("an empty message was framed")
    except ValueError:
        pass


# ================= the fd itself

def test_fd_refused():
    def refused(fd, words):
        try:
            R.take_relay_fd(fd)
        except ValueError as e:
            assert words in str(e), (words, e)
        else:
            raise AssertionError("fd %d was taken" % fd)
    r, w = os.pipe()
    d1, d2 = socket.socketpair(socket.AF_UNIX, socket.SOCK_DGRAM)
    lone = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    lis = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    path = "/tmp/sb-relay-fd-%d" % os.getpid()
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
        s = R.take_relay_fd(a.detach())
        assert s.family == socket.AF_UNIX and s.type == socket.SOCK_STREAM and not s.get_inheritable()
        s.close()
        b.close()
    finally:
        for x in (r, w):
            os.close(x)
        for s in (d1, d2, lone, lis):
            s.close()
        os.unlink(path)


def test_cli_refusals():
    """--relay-fd with any other option, or no fd number, is refused before anything is touched (exit 2)."""
    for argv in (["--relay-fd", "5", "--serve-agents"], ["--serve-agents", "--relay-fd=5"],
                 ["--loopback", "--relay-fd", "5"], ["--relay-fd", "5", "--port", "1"], ["--relay-fd"],
                 ["--relay-fd", "x"], ["--relay-fd", "2"], ["--relay-fd", "-4"],
                 ["--relay-fd", "5", "--origin", "https://a.b"],
                 # (any order: --help doesn't skip the refusal)
                 ["--help", "--relay-fd", "5"], ["--relay-fd", "5", "--help"], ["-h", "--relay-fd=5"],
                 # (out of range or too long: a refusal, never a traceback)
                 ["--relay-fd", "2147483648"], ["--relay-fd", "9" * 4301], ["--relay-fd=99999999999"],
                 ["--relay-fd", "0" * 30], ["--relay-fd", "0" * 20 + "2147483648"],
                 # (in login's arguments, wherever login would read an option: --help there doesn't skip it either)
                 ["login", "--help", "--relay-fd", "5"], ["login", "--relay-fd", "5"], ["login", "--force", "--relay-fd=5"],
                 ["login", "--name", "x", "--relay-fd", "5"]):
        err = io.StringIO()
        with redirect_stderr(err):
            assert P.main(argv) == 2, argv
        assert "--relay-fd" in err.getvalue(), (argv, err.getvalue())
    # (the value of login's --origin or --name is login's own: a name that looks like --relay-fd goes to enrollment
    # as before, never to the fd runner)
    import sagebrush.remote.enroll as E
    seen = []
    real_login, real_fd = E.main, R.main_fd
    E.main = lambda args: seen.append(list(args)) or 0
    R.main_fd = lambda args: (_ for _ in ()).throw(AssertionError("routed to --relay-fd: %r" % (args,)))
    try:
        assert P.main(["login", "--name", "--relay-fd=lab"]) == 0
        assert P.main(["login", "--origin", "--relay-fd", "--force"]) == 0
    finally:
        E.main, R.main_fd = real_login, real_fd
    assert seen == [["--name", "--relay-fd=lab"], ["--origin", "--relay-fd", "--force"]], seen


def test_cli_fd_leading_zeros():
    """Leading zeros don't count toward the 10-digit bound: 00000000003 is fd 3, as 3 and 0000000003 are."""
    taken = []
    real_close, real_take = R.close_other_fds, R.take_relay_fd
    R.close_other_fds = lambda n: None
    R.take_relay_fd = lambda n: taken.append(n) or (_ for _ in ()).throw(ValueError("stub: not served"))
    try:
        for a in ("3", "0000000003", "00000000003", "0" * 40 + "2147483647"):
            with redirect_stderr(io.StringIO()):
                assert R.main_fd(["--relay-fd", a]) == 2
            with redirect_stderr(io.StringIO()):
                assert R.main_fd(["--relay-fd=" + a]) == 2
    finally:
        R.close_other_fds, R.take_relay_fd = real_close, real_take
    assert taken == [3, 3, 3, 3, 3, 3, 2147483647, 2147483647], taken


async def spawn(*fds):
    """`sagebrush remote --relay-fd <fds[0]>` as a process, inheriting fds."""
    argv = [sys.executable, "-m", "sagebrush.cli", "remote", "--relay-fd", str(fds[0])]
    return await asyncio.create_subprocess_exec(*argv, pass_fds=fds, cwd=HERE, stdout=asyncio.subprocess.PIPE,
                                                stderr=asyncio.subprocess.PIPE)


@aio
async def test_cli_non_socket_refused():
    r, w = os.pipe()
    try:
        p = await spawn(r)
        assert await asyncio.wait_for(p.wait(), 60) == 2
        err = (await p.stderr.read()).decode()
        assert "--relay-fd refused: fd %d isn't a socket" % r in err, err
    finally:
        os.close(r)
        os.close(w)


@aio
async def test_cli_closes_other_fds():
    """The command as a process: the pipe it inherited besides its relay fd is closed at start (its reader sees EOF
    while the runner runs), the relay fd is close-on-exec, the leg works, and closing the host's end ends it, exit 0."""
    a, b = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
    pr, pw = os.pipe()
    os.set_blocking(pr, False)
    relay_n = a.fileno()
    p = await spawn(relay_n, pw)
    a.close()
    os.close(pw)
    try:
        # (within 40 s: under the 2 unanswered pings (45 s from the leg's start) that would end the runner, and its
        # pipe with it, however it was held)
        end = time.monotonic() + 40
        while True:
            try:
                assert os.read(pr, 1) == b"", "the pipe's write end gave data"
                break  # (EOF: no process holds the write end any more)
            except BlockingIOError:
                assert time.monotonic() < end, "the runner kept the inherited pipe"
                assert p.returncode is None
                await asyncio.sleep(0.05)
        r, w = await asyncio.open_unix_connection(sock=b)
        side = FdSide(r, w)
        r22 = b64u(os.urandom(16))
        side.control(relay="receipt", r=r22, upto=1)
        end = time.monotonic() + 30
        while {"relay": "ack", "r": r22} not in side.controls:
            assert time.monotonic() < end, side.controls
            await asyncio.sleep(0.05)
        assert p.returncode is None, "the runner ended before its fd closed"
        if os.path.isdir("/proc/%d/fd" % p.pid):
            fds = sorted(int(f) for f in os.listdir("/proc/%d/fd" % p.pid))
            assert relay_n in fds and pw not in fds, fds
            with open("/proc/%d/fdinfo/%d" % (p.pid, relay_n)) as f:
                flags = int([ln for ln in f.read().splitlines() if ln.startswith("flags:")][0].split()[1], 8)
            assert flags & 0o2000000, "the relay fd is inheritable"
        w.close()
        assert await asyncio.wait_for(p.wait(), 30) == 0
        err = (await p.stderr.read()).decode()
        assert "Serving pages over the host's connection" in err and "The host's connection ended" in err, err
    finally:
        if p.returncode is None:
            p.kill()
        os.close(pr)
        b.close()


def test_close_other_fds_beyond_lowered_limit():
    """SEC B H1: an fd inherited above a lowered RLIMIT_NOFILE (soft and hard) is still closed; the kept fd survives."""
    import subprocess
    code = (
        "import os, resource, sys\n"
        "from sagebrush.remote import relay as R\n"
        "r, w = os.pipe()\n"
        "os.dup2(r, 100); os.dup2(w, 7)\n"
        "resource.setrlimit(resource.RLIMIT_NOFILE, (50, 50))\n"
        "R.close_other_fds(7)\n"
        "try:\n    os.fstat(100); sys.exit('fd 100 survived')\nexcept OSError: pass\n"
        "os.fstat(7)\n"
        "print('ok')\n")
    p = subprocess.run([sys.executable, "-c", code], cwd=HERE, capture_output=True, text=True, timeout=60)
    assert p.returncode == 0 and p.stdout.strip() == "ok", (p.returncode, p.stdout, p.stderr)


def test_close_other_fds_refuses_when_table_unlistable():
    """SEC B (amended H1): when the fd table can't be listed (EMFILE with every slot under a lowered limit held, or no
    /proc and no /dev/fd), close_other_fds refuses (RuntimeError) rather than start with a possibly leaked fd, and the
    command exits 2.  The listing failure is forced (os.listdir raising EMFILE), since whether a real full table gives
    EMFILE depends on the kernel; a second row runs the real lowered-limit case and accepts only a refusal or fd 100
    actually closed."""
    import subprocess
    forced = (
        "import errno, os, sys\n"
        "from sagebrush.remote import relay as R\n"
        "r, w = os.pipe(); os.dup2(r, 100); os.dup2(w, 9)\n"
        "def boom(path='.'):\n    raise OSError(errno.EMFILE, 'Too many open files')\n"
        "os.listdir = boom\n"
        "try:\n    R.close_other_fds(9)\nexcept RuntimeError as e:\n    print('refused')\nelse:\n    print('started')\n")
    p = subprocess.run([sys.executable, "-c", forced], cwd=HERE, capture_output=True, text=True, timeout=60)
    assert p.returncode == 0 and p.stdout.strip() == "refused", (p.returncode, p.stdout, p.stderr)
    real = (
        "import os, resource, sys\n"
        "from sagebrush.remote import relay as R\n"
        "r, w = os.pipe(); os.dup2(r, 100); os.dup2(w, 3); os.close(r); os.close(w)\n"
        "resource.setrlimit(resource.RLIMIT_NOFILE, (4, 4))\n"
        "try:\n    R.close_other_fds(3)\nexcept RuntimeError:\n    print('refused'); sys.exit(0)\n"
        "try:\n    os.fstat(100)\nexcept OSError:\n    print('closed'); sys.exit(0)\n"
        "print('ran with fd 100 open')\n")
    p = subprocess.run([sys.executable, "-c", real], cwd=HERE, capture_output=True, text=True, timeout=60)
    assert p.returncode == 0 and p.stdout.strip() in ("refused", "closed"), (p.returncode, p.stdout, p.stderr)

if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            f()
            print("ok", name)
    print("all remote relay fd tests passed")
