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
