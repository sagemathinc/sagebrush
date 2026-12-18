# np.interp's cases for test/numpy-interp-native.test.ts: each line one result as its type, dtype, shape and bytes
# (or its exception), the generated grid's as a digest of its four results per case.  NumPy 2.5.1's lines are
# recorded in test/numpy_interp_oracle.json (regenerate with the reference interpreter:
#   python3 test/numpy_interp_cases.py > out.txt, and record its lines as "lines").
import hashlib
import struct
import numpy as np

inf, nan = float("inf"), float("nan")
nnan = struct.unpack("<d", bytes.fromhex("000000000000f8ff"))[0]
pay = struct.unpack(">d", bytes.fromhex("7ff8000000000042"))[0]


def hx(r):
    a = np.asarray(r)
    return "%s %s %s %s" % (type(r).__name__, a.dtype, a.shape, a.tobytes().hex())


def res(f):
    try:
        with np.errstate(all="ignore"):
            return hx(f())
    except Exception as e:
        return "!! %s %s" % (type(e).__name__, e)


def show(tag, f):
    print(tag, "|", res(f))


# the fast paths' ends, exact knots and errors
xp = np.arange(3000.0)
fp = xp * 0.5
show("knots 3000 inner", lambda: np.interp(10.25, xp, fp))
show("knots 3000 below", lambda: np.interp(-1, xp, fp))
show("knots 3000 right", lambda: np.interp(5000, xp, fp, right=-7))
show("knots 3000 nan", lambda: np.interp(nan, xp, fp))
show("knots 3000 payload", lambda: np.interp(np.array([pay, nnan, 2999.5]), xp, fp))
show("knots 3000 many", lambda: np.interp(np.linspace(-3, 3003, 41), xp, fp))
show("2-d x duplicate knot", lambda: np.interp([[0.5, 2.0]], [0, 1, 1, 2], [0, 10, 20, 30]))
show("overflowing slope", lambda: np.interp(5e-301, [0, 1e-300], [1e308, -1e308]))
show("complex fp", lambda: np.interp(1.5, [1, 2], [1 + 2j, 3]))
show("period", lambda: np.interp(0.5, [1, 2], [3, 4], period=3))
show("no knots", lambda: np.interp(1.0, [], []))
show("no knots no values", lambda: np.interp([], [], []))
show("short fp", lambda: np.interp(2.5, [1, 2, 3], [3, 4]))
show("one knot nan", lambda: np.interp(nan, [0], [1]))
show("nan knot witness", lambda: np.interp(0.0, np.array([0.0, nan]), np.array([3.0, 4.0])))
show("interior nan knot", lambda: np.interp(np.array([0.0, 1.0, 3.0]), np.array([0.0, 1.0, nan, 3.0, 4, 5, 6]), np.arange(7.0)))
show("complex x", lambda: np.interp(np.array([2j]), [0, 2], [1, 3]))
# (a bool buffer's raw byte 2 is True, 1.0; endpoints converted by PyFloat_AsDouble, used or not)
show("bool raw byte", lambda: np.interp([-1., 0., .5, 1., 2.], [0., 1.], np.frombuffer(b"\x02\x00", dtype=np.bool_)))
show("bool endpoints", lambda: np.interp(.5, [0., 1.], [0., 1.], left=np.bool_(True), right=np.bool_(False)))


class UnorderedInt(int):
    def __lt__(self, o):
        raise TypeError("UnorderedInt disallows ordering")
    __le__ = __gt__ = __ge__ = __lt__


class Endpoint(np.int64):
    def __new__(cls, value):
        if issubclass(np.int64, int):
            return int.__new__(cls, value)
        return np.int64.__new__(cls, value)

    def __int__(self):
        raise TypeError("integer conversion disabled")


show("int subclass endpoint", lambda: np.interp(.5, [0., 1.], [0., 1.], left=UnorderedInt(2)))
show("int subclass endpoint used", lambda: np.interp(-.5, [0., 1.], [0., 1.], left=UnorderedInt(2)))
show("np.int64 subclass endpoints", lambda: np.interp([-1.0, 0.5, 2.0], [0., 1.], [0., 1.], left=Endpoint(2), right=Endpoint(3)))
show("wide int endpoint", lambda: np.interp(-1, [0., 1.], [0., 1.], left=2 ** 60))
show("str endpoint", lambda: np.interp(-1, [0., 1.], [0., 1.], left="1"))
show("complex endpoint", lambda: np.interp(-1, [0., 1.], [0., 1.], left=1j))

# one float on float64 knots (the one-call path): exact knots, ends, NaN payloads, float32 and reversed fp
xq = np.array([-1.0, 0.0, 0.0, 2.0, 5.0])
fq = np.array([3.0, -0.0, 1e308, -1e308, pay])
for v in [-2.0, -1.0, -0.5, 0.0, -0.0, 1.0, 2.0, 3.5, 5.0, 9.0, nan, pay, nnan, inf, -inf, 5e-324]:
    for name, f in (("f8", fq), ("f4", fq.astype(np.float32)), ("rev", fq[::-1].copy())):
        show("one float %r %s" % (v, name), lambda: np.interp(v, xq, f))
show("one float -inf fp", lambda: np.interp(1.0, [0.0, 2.0], [-inf, 4.0]))
for args in [(0.5, [0.0, 1.0], [1.0, 2.0]), (0.5, np.array([0, 1]), np.array([1.0, 2.0])),
             (0.5, xq, fq.astype(complex)), (0.5, xq, np.arange(5)), (0.5, xq, fq[:3]),
             (0.5, np.array([]), np.array([])), (1, xq, fq), (np.float64(0.5), xq, fq)]:
    show("one float args %r" % (args[0],), lambda: np.interp(*args))

# the generated grid (a fixed xorshift): sorted, NaN-holding and unsorted knots, special values (both NaN signs),
# real and complex fp, left and right, int, bool, float32 and strided arrays, n-d x; each case's array, reversed,
# first-value and last-value results digested together
state = [0x2545F4914F6CDD1D]


def rnd():
    s = state[0]
    s ^= (s << 13) & 0xFFFFFFFFFFFFFFFF
    s ^= s >> 7
    s ^= (s << 17) & 0xFFFFFFFFFFFFFFFF
    state[0] = s
    return s / 2 ** 64


def choice(seq):
    return seq[int(rnd() * len(seq))]


special = [0.0, -0.0, 1.0, 0.5, 1e308, -1e308, 1.7e308, -1.7e308, 5e-324, inf, -inf, nan, nnan]


def val():
    k = rnd()
    return choice(special) if k < 0.25 else float(int(rnd() * 9) - 4) if k < 0.5 else round(rnd() * 20 - 10, 3)


for case in range(600):
    n = choice([1, 2, 3, 4, 5, 6, 9, 12, 30])
    m = rnd()
    if m < 0.35:
        xs_ = sorted(float(int(rnd() * 11) - 5) for _ in range(n))
    elif m < 0.6:
        xs_ = sorted(round(rnd() * 20 - 10, 2) for _ in range(n))
        for _ in range(int(rnd() * 3)):
            xs_[int(rnd() * n)] = choice([nan, inf, -inf, nnan])
    else:
        xs_ = [val() for _ in range(n)]
    cplx = rnd() < 0.2
    fs_ = [complex(val(), val()) if cplx else val() for _ in range(n)]
    xs = [choice(xs_) if rnd() < 0.35 else val() for _ in range(choice([1, 2, 5, 12, 40]))]
    kw = {}
    if rnd() < 0.3:
        kw["left"] = choice([-99.5, 7, nan, -0.0, np.float32(0.1), True] + ([2 - 3j] if cplx else []))
    if rnd() < 0.3:
        kw["right"] = choice([99.25, -3, inf, np.int64(2)] + ([1j] if cplx else []))
    k = rnd()
    xpa, fpa = np.array(xs_), np.array(fs_)
    if cplx:
        # (parts set directly: complex arithmetic would mix the NaNs of both parts)
        fpa = np.zeros(n, complex)
        fpa.real[:] = [c.real for c in fs_]
        fpa.imag[:] = [c.imag for c in fs_]
    elif k < 0.12:
        fpa = np.array([t != 0 for t in fs_])
    elif k < 0.24:
        xpa, fpa = xpa.astype(np.float32), fpa.astype(np.float32)
    elif k < 0.32 and all(t == t and abs(t) < 1e9 for t in fs_):
        fpa = np.array([int(t) for t in fs_], dtype=np.int64)
    if 0.32 <= k < 0.45:
        xpa, fpa = np.concatenate([xpa, xpa])[::2], np.concatenate([fpa, fpa])[::2]
    elif 0.45 <= k < 0.52:
        xpa, fpa = list(xs_), list(fpa)
    xv = np.array(xs).reshape(2, -1) if len(xs) % 2 == 0 and rnd() < 0.3 else np.array(xs)
    out = [res(lambda: np.interp(xv, xpa, fpa, **kw)), res(lambda: np.interp(xv[::-1].copy(), xpa, fpa, **kw)),
           res(lambda: np.interp(xs[0], xpa, fpa, **kw)), res(lambda: np.interp(np.float64(xs[-1]), xpa, fpa, **kw))]
    print("grid", case, hashlib.sha256("\n".join(out).encode()).hexdigest()[:16])
