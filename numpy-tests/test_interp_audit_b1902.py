# np.interp as NumPy 2.5.1 computes it (its arr_interp and arr_interp_complex): the knot found by its search with the
# previous value's index as the guess, so that a NaN or an unsorted xp gives NumPy's knot (audit B1902); one knot
# with no search, a NaN x its fp (#2999 item 9, #3006 item 7); no knots and no values an empty result (#3006 item 17);
# a complex x refused (#2999 item 28); the conversions, checks and errors in NumPy's order; NaN, infinities, signed
# zeros, a period, complex fp, left and right, duplicate and unsorted knots. Every result printed as its type, dtype,
# shape and bytes.
import warnings
import numpy as np

warnings.simplefilter("ignore")
inf, nan = float("inf"), float("nan")
nnan = float(-np.float64(nan))


def hx(r):
    a = np.asarray(r)
    return "%s %s %s %s" % (type(r).__name__, a.dtype, a.shape, a.tobytes().hex())


def show(tag, f):
    try:
        with np.errstate(all="ignore"):
            r = f()
        print(tag, "|", hx(r))
    except Exception as e:
        print(tag, "| !!", type(e).__name__, e)


# the audit's witness and its interior-NaN variants: exact knots next to a NaN knot
show("b1902 witness", lambda: np.interp(0.0, np.array([0.0, np.nan]), np.array([3.0, 4.0])))
show("b1902 witness array", lambda: np.interp(np.array([0.0]), np.array([0.0, np.nan]), np.array([3.0, 4.0])))
xpn = np.array([0.0, 1.0, np.nan, 3.0])
fpn = np.array([3.0, 4.0, 5.0, 6.0])
for v in [0.0, 0.5, 1.0, 2.0, 3.0, -1.0, 4.0]:
    show("interior nan knot %r" % v, lambda: np.interp(v, xpn, fpn))
show("interior nan knots array", lambda: np.interp(np.array([0.0, 1.0, 3.0, 0.5, 2.5]), xpn, fpn))
xpn7 = np.array([0.0, 1.0, np.nan, 3.0, 4.0, 5.0, 6.0])
for xs in [[0.0, 1.0, 3.0], [3.0, 1.0, 0.0], [6.0, 5.0, 4.0, 3.0, 1.0], [4.5, 0.5, 5.5], [1.0, 1.0, 6.0, 0.0]]:
    show("nan knot 7 %r" % xs, lambda: np.interp(np.array(xs), xpn7, np.arange(7.0)))
    for v in xs:
        show("nan knot 7 scalar %r" % v, lambda: np.interp(v, xpn7, np.arange(7.0)))
show("nan first knot", lambda: np.interp(np.array([0.0, 1.0, 2.0, -1.0]), np.array([np.nan, 1.0, 2.0]), np.array([1.0, 2.0, 3.0])))
show("nan both ends", lambda: np.interp(np.array([-9.682, 1e308]), np.array([nan, 3.0, 0.5, -2.0, -3.978, 8.907, -9.695, 1e308, 0.0, -3.703, -9.682, nan]),
                                        np.array([3.618, inf, 4.781, -7.416, 0.969, 1.385, -0.888, -2.0, -3.935, -6.186, -2.562, 0.5])))
show("nan both ends scalar", lambda: np.interp(-9.682, np.array([nan, 3.0, 0.5, -2.0, -3.978, 8.907, -9.695, 1e308, 0.0, -3.703, -9.682, nan]),
                                               np.array([3.618, inf, 4.781, -7.416, 0.969, 1.385, -0.888, -2.0, -3.935, -6.186, -2.562, 0.5])))

# the issues' items
show("2999-9 one knot nan", lambda: np.interp(np.nan, [0], [1]))
show("2999-28 complex x", lambda: np.interp(np.array([2j]), [0, 2], [1, 3]))
show("3006-7 one knot nan", lambda: float(np.interp(np.nan, [1], [3])))
show("3006-17 empty", lambda: np.interp([], [], []).tolist())
show("empty x no knots 2-d", lambda: np.interp(np.zeros((0, 3)), [], []))
show("empty x one knot", lambda: np.interp(np.zeros((2, 0)), [1.0], [2.0], left="unused"))
show("no knots", lambda: np.interp(1.0, [], []))
show("no knots array", lambda: np.interp([1.0, 2.0], np.array([]), np.array([])))
show("lengths", lambda: np.interp(2.5, [1, 2, 3], [3, 4]))
show("lengths empty x", lambda: np.interp([], [], [1]))
for v in [-1.0, 1.0, 2.0, nan, nnan, inf, -inf, -0.0]:
    show("one knot %r" % v, lambda: np.interp(np.array([v]), [1.0], [3.0], left=-5.0, right=5.0))
    show("one knot complex %r" % v, lambda: np.interp(np.array([v]), [1.0], [3 + 1j], left=-5j, right=5.0))

# the conversions and their errors, in NumPy's order
show("complex x scalar", lambda: np.interp(2j, [0, 2], [1, 3]))
show("complex x list", lambda: np.interp([2j], [0, 2], [1, 3]))
show("complex xp", lambda: np.interp(1.0, np.array([0j, 2]), [1, 3]))
show("numpy complex scalar x", lambda: np.interp(np.complex128(1 + 2j), [0, 2], [1, 3]))
show("str x", lambda: np.interp("0.5", [0, 2], [1, 3]))
show("str list x", lambda: np.interp(["0.5", "1"], [0, 2], [1, 3]))
show("str array x", lambda: np.interp(np.array(["0.5"]), [0, 2], [1, 3]))
show("object fp", lambda: np.interp(0.5, [0, 2], np.array([1, 3], dtype=object)))
show("None in fp", lambda: np.interp(0.5, [0, 2], [1, None]))
show("2-d xp list", lambda: np.interp(1, [[0, 1]], [1, 2]))
show("2-d xp array", lambda: np.interp(0.5, np.array([[0, 2]]), [1, 3]))
show("2-d fp", lambda: np.interp(0.5, [0, 2], [[1, 3]]))
show("0-d xp", lambda: np.interp(1, 0, 1))
show("2-d x", lambda: np.interp(np.array([[0.5, -1], [3, 1.5]]), [0, 2], [1, 3]))
show("float32 x 0-d", lambda: np.interp(np.array(0.5, dtype=np.float32), [0, 2], [1, 3]))
show("uint64 xp", lambda: np.interp(0.5, np.array([0, 2], dtype=np.uint64), [1, 3]))
show("int fp", lambda: np.interp([0.5, 1.25], [0, 2], np.array([1, 4], dtype=np.int64)))
show("bool fp", lambda: np.interp([-1.0, 0.25, 0.5, 2.0], [0.0, 1.0], np.array([True, False])))
show("float32 fp", lambda: np.interp([0.1, 0.7], [0.0, 1.0], np.array([0.1, 0.3], dtype=np.float32)))
show("strided", lambda: np.interp(np.arange(8.0)[::3] / 2, np.arange(10.0)[::2], np.arange(20.0)[::-4]))

# left and right: converted only where there are values, as PyFloat_AsDouble (PyComplex_*AsDouble for complex fp)
for left in [None, -7.5, 3, True, np.float32(0.1), np.int64(2), np.array(2.5), nan, -0.0, 2 ** 70]:
    show("left %r" % (left,), lambda: np.interp(np.array([-1.0, 0.5, 3.0]), [0, 2], [1, 3], left=left, right=-left if type(left) is float else None))
show("left str", lambda: np.interp(1, [0, 1], [1, 2], left="a"))
show("left complex", lambda: np.interp(-1, [0, 1], [1, 2], left=1j))
show("left 1-d array", lambda: np.interp(0.5, [0, 2], [1, 3], left=np.array([2.0])))
show("left 2-d array", lambda: np.interp(-0.5, [0, 2], [1, 3], left=np.array([[1.0]])))
show("left huge int", lambda: np.interp(np.array([-0.5]), [0, 2], [1, 3], left=2 ** 1100))
show("complex left real", lambda: np.interp(-1, [0, 1], [1j, 2], left=1))
show("complex left str", lambda: np.interp(-1, [0, 1], [1j, 2], left="x"))
show("complex left float32", lambda: np.interp(np.array([-0.5]), [0, 2], [1j, 3], left=np.float32(0.1)))
show("complex left 0-d", lambda: np.interp(np.array([-0.5, 9.0]), [0, 2], [1j, 3], left=np.array(1j), right=2 - 1j))
show("complex left 1-d", lambda: np.interp(-0.5, [0, 2], [1j, 3], left=np.array([1.0])))

# NaN, signed zeros, infinities, overflowing slopes
for v in [nan, nnan, inf, -inf, 0.0, -0.0, 5e-324, -5e-324, 1e308]:
    show("x %r" % v, lambda: np.interp(v, [-1.0, 0.0, 1.0], [2.0, -0.0, 1e308]))
    show("x array %r" % v, lambda: np.interp(np.array([v, 0.5, v]), [-1.0, 0.0, 1.0], [2.0, -0.0, 1e308]))
show("nan payload kept", lambda: np.interp(np.array([nnan, nan, 0.5]), [0.0, 1.0], [0.0, 1.0]))
show("complex nan x", lambda: np.interp(np.array([nnan, nan, 0.5]), [0.0, 1.0], [1 + 2j, 3 + 4j]))
show("signed zero knots", lambda: np.interp(np.array([-0.0, 0.0]), [-0.0, 0.0, 1.0], [-1.0, 1.0, 2.0]))
show("zero-width", lambda: np.interp(np.array([0.0, 0.5, 1.0]), [0.0, 0.0, 1.0, 1.0], [1.0, 2.0, 3.0, 4.0]))
show("overflow slope", lambda: np.interp([5e-301, 0.5e-300], [0, 1e-300], [1e308, -1e308]))
show("inf fp", lambda: np.interp([0.25, 0.5, 1.0, 1.5], [0.0, 1.0, 2.0], [-inf, inf, inf]))
show("nan fp signs", lambda: np.interp([0.25, 0.75, 1.5, 2.5], [0.0, 1.0, 2.0, 3.0], [nan, nnan, inf, -inf]))
show("nan fp signs complex", lambda: np.interp([0.25, 0.75, 1.5], [0.0, 1.0, 2.0, 3.0], [complex(nan, nnan), complex(nnan, inf), complex(inf, nan), 1j]))
show("inf knots", lambda: np.interp(np.array([-1e308, 0.0, 1e308, inf, -inf]), [-inf, 0.0, inf], [1.0, 2.0, 3.0]))

# unsorted and duplicate knots: NumPy's search with its guess, the values in order and reversed
xpu = np.array([3.0, 1.0, 4.0, 1.0, 5.0, 9.0, 2.0, 6.0, 5.0, 3.0, 5.0, 8.0, 9.0, 7.0, 9.0, 3.0, 2.0, 3.0, 8.0, 4.0])
fpu = np.arange(20.0) * 1.5 - 7.0
xsu = np.array([0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 6.0, 7.5, 8.0, 9.0, 9.5, 2.25, 8.75, 0.0, 4.0, 3.0])
show("unsorted", lambda: np.interp(xsu, xpu, fpu))
show("unsorted reversed", lambda: np.interp(xsu[::-1].copy(), xpu, fpu))
show("unsorted few values", lambda: np.interp(xsu[:5], xpu, fpu))
show("unsorted complex", lambda: np.interp(xsu, xpu, fpu + 1j * fpu[::-1]))
for v in xsu[:8]:
    show("unsorted scalar %r" % float(v), lambda: np.interp(float(v), xpu, fpu))
show("duplicates", lambda: np.interp(np.array([0.0, 1.0, 1.0, 2.0, 0.5, 1.5]), [0.0, 1.0, 1.0, 1.0, 2.0], [0.0, 1.0, 5.0, 7.0, 8.0]))
big = np.linspace(0.0, 100.0, 1001)
show("long sorted guess walk", lambda: np.interp(np.array([0.05, 0.15, 3.3, 3.31, 99.9, 50.0, 0.0, 100.0, 49.95, 50.05]), big, np.sqrt(big)))

# period: x and xp modulo the period, xp sorted (distinct values modulo it: ties sort per platform in NumPy)
show("period", lambda: np.interp([0.5, 7.25, -3.1], [0, 1, 2.2, 3.4, 1.5], [1, 2, 5, -1, 8], period=2.5))
show("period complex", lambda: np.interp([0.5, 7.25, -3.1], [0, 1, 2], [1j, 2, 5], period=2.5))
show("period negative", lambda: np.interp([0.5, -0.25], [0, 1], [1, 2], period=-0.75))
show("period complex number", lambda: np.interp(0.5, [0, 1], [1, 2], period=1j))
show("period float32", lambda: np.interp(0.5, [0, 1], [1, 2], period=np.float32(0.3)))
show("period ignores left", lambda: np.interp([-0.5, 9.0], [0, 1], [1, 2], period=2, left=7, right=8))
show("period degrees", lambda: np.interp([-180, -170, -185, 185, -10, -5, 0, 365], [190, -190, 350, -350], [5, 10, 3, 4], period=360))
show("period zero", lambda: np.interp(0.5, [0, 1], [1, 2], period=0))
show("period str", lambda: np.interp(0.5, [0, 1], [1, 2], period="a"))
show("period inf", lambda: np.interp(np.array([0.5, -0.5]), [0, 1], [1, 2], period=np.inf))
show("period nan", lambda: np.interp(0.5, [0, 1], [1, 2], period=np.nan))
show("period empty", lambda: np.interp(0.5, [], [], period=1))
show("period lengths", lambda: np.interp(0.5, [0, 1], [1, 2, 3], period=1))
show("period 2-d", lambda: np.interp(0.5, [[0, 1]], [1, 2], period=1))
show("period complex x", lambda: np.interp(np.array([0.5 + 1j]), [0, 1], [1, 2], period=3))


# a generated grid (a fixed xorshift): sorted, NaN-holding and unsorted knots, special values, real and complex fp,
# left and right, strided and float32 arrays, each as an array, scalars and reversed
state = [0x9E3779B97F4A7C15]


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


for case in range(300):
    n = choice([1, 2, 3, 4, 5, 6, 9, 12, 30])
    m = rnd()
    if m < 0.35:
        xp = sorted(float(int(rnd() * 11) - 5) for _ in range(n))
    elif m < 0.6:
        xp = sorted(round(rnd() * 20 - 10, 2) for _ in range(n))
        for _ in range(int(rnd() * 3)):
            xp[int(rnd() * n)] = choice([nan, inf, -inf, nnan])
    else:
        xp = [val() for _ in range(n)]
    cplx = rnd() < 0.2
    fp = [complex(val(), val()) if cplx else val() for _ in range(n)]
    xs = [choice(xp) if rnd() < 0.35 else val() for _ in range(choice([1, 2, 5, 12, 40]))]
    kw = {}
    if rnd() < 0.3:
        kw["left"] = choice([-99.5, 7, nan, -0.0, np.float32(0.1)] + ([2 - 3j] if cplx else []))
    if rnd() < 0.3:
        kw["right"] = choice([99.25, -3, inf, np.int64(2), True] + ([1j] if cplx else []))
    k = rnd()
    xpa, fpa = np.array(xp), np.array(fp)
    if k < 0.15 and not cplx:
        fpa = fpa.astype(np.float32)
    elif k < 0.3:
        xpa, fpa = np.array(xp + xp)[::2], np.array(fp + fp)[::2]
    elif k < 0.4:
        xpa, fpa = xp, fp
    xv = np.array(xs)
    show("grid %d" % case, lambda: np.interp(xv, xpa, fpa, **kw))
    show("grid %d reversed" % case, lambda: np.interp(xv[::-1].copy(), xpa, fpa, **kw))
    show("grid %d first" % case, lambda: np.interp(xs[0], xpa, fpa, **kw))
    show("grid %d last" % case, lambda: np.interp(np.float64(xs[-1]), xpa, fpa, **kw))


# Codex review of #9994, round 1: each case's result or exception, and the warnings it gives (category and text)
def show_w(tag, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            out = hx(r)
        except Exception as e:
            out = "!! %s %s" % (type(e).__name__, e)
    print(tag, "|", out, "|", [("%s: %s" % (x.category.__name__, x.message)) for x in w])


# (item 2) periodic x, xp and fp of bool buffers with a nonzero byte other than 1: read as True
b2 = np.frombuffer(b"\x02\x00", dtype=bool)
show_w("periodic bool fp", lambda: np.interp(.5, [0, 1], b2, period=3))
show_w("periodic bool fp complex x", lambda: np.interp([.5, 2.5], [0, 1], b2, period=3))
show_w("periodic bool x", lambda: np.interp(np.frombuffer(b"\x02", dtype=bool), [0, 1.5], [1, 3], period=3))
show_w("periodic bool xp", lambda: np.interp(.5, np.frombuffer(b"\x00\x02", dtype=bool), [1, 3], period=3))
show_w("bool fp", lambda: np.interp(.5, [0, 1], b2))
# (item 3) a 0-d object period: its value's abs
for p in [np.array(3, dtype=object), np.array(-3, dtype=object), np.array(3.0), np.array([3.0]), np.array(2.5, dtype=object)]:
    show_w("period %r" % (p,), lambda: np.interp([.5, 4.25], [0, 1], [1, 3], period=p))
    show_w("period %r complex" % (p,), lambda: np.interp([.5], [0, 1], [1j, 3j], period=p))
# (items 5, 8) NumPy complex scalars as real fill values, x and knots: their real part with the ComplexWarning; a Python
# complex or a complex array refused
c = np.complex128(2 + 3j)
for kw in [{"left": c}, {"right": c}, {"left": np.complex64(2 + 3j)}, {"left": np.array(2 + 3j)}, {"left": 2 + 3j}]:
    for q in [.5, -1, 2, [-1, .5, 2]]:
        show_w("real fill %r x %r" % (kw, q), lambda: np.interp(q, [0, 1], [1, 3], **kw))
q = np.complex128(.5 + 1j)
for per in [None, 3]:
    show_w("complex128 x period %r" % per, lambda: np.interp(q, [0, 1], [1, 3], period=per))
    show_w("complex128 x list period %r" % per, lambda: np.interp([q, 0.25], [0, 1], [1, 3], period=per))
    show_w("complex64 xp period %r" % per, lambda: np.interp(.5, [0, np.complex64(1 + 1j)], [1, 3], period=per))
    show_w("Python complex x list period %r" % per, lambda: np.interp([.5 + 1j], [0, 1], [1, 3], period=per))
    show_w("complex array x period %r" % per, lambda: np.interp(np.array([.5 + 1j]), [0, 1], [1, 3], period=per))
    show_w("complex128 fp period %r" % per, lambda: np.interp(.5, [0, 1], [np.complex128(1 + 1j), 3], period=per))


# (item 6) a complex fill's __complex__ looked up on its type, called once for each part; a complex subclass's own
# value, with CPython's DeprecationWarning
class Cx:
    def __complex__(self):
        return 2 + 3j


cx = Cx()
cx.__complex__ = lambda: 7 + 8j


class CS(complex):
    real = property(lambda self: 99.0)
    imag = property(lambda self: 98.0)


class Csub:
    def __complex__(self):
        return CS(2 + 3j)


class Ccount:
    n = 0

    def __complex__(self):
        Ccount.n += 1
        return complex(Ccount.n, 10 * Ccount.n)


class Cbad:
    def __complex__(self):
        return 2.0


for v in [cx, Csub(), Ccount(), Cbad(), CS(2 + 3j), np.complex128(2 + 3j), 4, np.float32(0.5)]:
    show_w("complex fill %s" % type(v).__name__, lambda: np.interp([-1, .5, 2], [0, 1], [1j, 3j], left=v, right=v))
# (item 7) a NumPy scalar or a float as xp or fp: no 1-d array, refused before any cast
for xpv, fpv in [(np.float64(0), [1]), ([0.], np.float64(1)), (np.int64(0), [1]), (np.complex128(0), [1]), (0.0, [1]),
                 (np.float64(0), np.float64(1)), (np.bool_(True), [1])]:
    show_w("scalar knots %r %r" % (xpv, fpv), lambda: np.interp(.5, xpv, fpv))


# (item 9) the periodic remainder's invalid value under np.errstate: an infinite x or xp with a period not NaN
def under(mode, f):
    def g():
        with np.errstate(invalid=mode):
            return f()
    return g


for mode in ["ignore", "warn", "raise"]:
    for per in [3, 0.5, inf, -inf, nan, 1e308]:
        show_w("remainder %s period %r x" % (mode, per), under(mode, lambda: np.interp([inf, 0.5], [0, 1], [1, 3], period=per)))
        show_w("remainder %s period %r -x" % (mode, per), under(mode, lambda: np.interp(-inf, [0, 1], [1, 3], period=per)))
        show_w("remainder %s period %r xp" % (mode, per), under(mode, lambda: np.interp([0.5], [0, inf, 1], [1, 3, 4], period=per)))
        show_w("remainder %s period %r finite" % (mode, per), under(mode, lambda: np.interp([0.5, -1e308], [0, 1], [1, 3], period=per)))


# (a TESTS review of #9994) __complex__ found on the type and bound through the descriptor protocol before the call,
# as CPython's _PyObject_LookupSpecial: a staticmethod, a classmethod, a property returning a callable, a function, a
# callable instance (called unbound), a non-callable value or None, another descriptor; looked up again for each part
class DS:
    @staticmethod
    def __complex__():
        return 2 + 3j


class DC:
    @classmethod
    def __complex__(cls):
        return 4 + 5j


class DP:
    @property
    def __complex__(self):
        return lambda: 6 + 7j


class DPN:
    @property
    def __complex__(self):
        return 5


class DF:
    def __complex__(self):
        return 1 + 2j


class Call:
    def __call__(self, *a):
        return complex(len(a), 9)


class DI:
    __complex__ = Call()


class DN:
    __complex__ = 3


class DNone:
    __complex__ = None


class Desc:
    def __get__(self, obj, typ):
        return lambda: complex(1 if obj is not None else 0, 1 if typ is DD else 0)


class DD:
    __complex__ = Desc()


class DPC:
    n = 0

    @property
    def __complex__(self):
        DPC.n += 1
        return lambda: complex(DPC.n, 0)


class DSub(DS):
    pass


for v in [DS(), DC(), DP(), DPN(), DF(), DI(), DN(), DNone(), DD(), DPC(), DSub()]:
    show_w("complex fill bound %s" % type(v).__name__, lambda: np.interp([-1, .5, 2], [0, 1], [1j, 3j], left=v, right=v))
print("property lookups", DPC.n)


# (a second TESTS review of #9994) __complex__ read from the types' own dicts, as CPython's _PyType_Lookup: a
# metaclass __getattribute__ overriding __dict__, __mro__ or __complex__, a metaclass __getattr__, a class
# __getattribute__ on the instance, and a metaclass property named __dict__ are never consulted
class FakeC:
    def __complex__(self):
        return 7 + 8j


class MetaDict(type):
    def __getattribute__(cls, name):
        if name == "__dict__":
            return {"__complex__": lambda self: 7 + 8j}
        if name == "__mro__":
            return (FakeC, object)
        if name == "__complex__":
            return lambda self: 7 + 8j
        return type.__getattribute__(cls, name)


class MD(metaclass=MetaDict):
    def __complex__(self):
        return 2 + 3j


class MDNone(metaclass=MetaDict):
    pass


class MetaGetattr(type):
    def __getattr__(cls, name):
        return lambda *a: 7 + 8j


class MG(metaclass=MetaGetattr):
    def __complex__(self):
        return 2 + 3j


class MGNone(metaclass=MetaGetattr):
    pass


class IGA:
    def __getattribute__(self, name):
        return lambda *a: 7 + 8j

    def __complex__(self):
        return 2 + 3j


class IGANone:
    def __getattribute__(self, name):
        return lambda *a: 7 + 8j


class MetaProp(type):
    @property
    def __dict__(cls):
        return {"__complex__": lambda self: 7 + 8j}


class MP(metaclass=MetaProp):
    def __complex__(self):
        return 2 + 3j


class MDSub(MD):
    pass


class MDStatic(metaclass=MetaDict):
    @staticmethod
    def __complex__():
        return 4 + 5j


for v in [MD(), MDNone(), MG(), MGNone(), IGA(), IGANone(), MP(), MDSub(), MDStatic()]:
    show_w("complex fill meta %s" % type(v).__name__, lambda: np.interp([-1, .5, 2], [0, 1], [1j, 3j], left=v, right=v))
# (the same lookups for a real fill's __float__ and __index__)
for v in [MDNone(), MGNone(), IGANone(), MD()]:
    show_w("real fill meta %s" % type(v).__name__, lambda: np.interp([-1, .5, 2], [0, 1], [1, 3], left=v, right=v))
