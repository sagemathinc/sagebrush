"""Findings of an audit of December 27 and their neighbours: clip's one loop for its three operands, searchsorted's side
and sorter, sums of byte-swapped floats, stable sorts of signed zeros, genfromtxt's narrow integers, pad, linspace into
narrow integers, wide Python integers, nested masks, overrides of ufuncs, stacks of matrices."""
import warnings
from decimal import Decimal
from fractions import Fraction

import numpy as np

warnings.simplefilter("ignore")
nan = np.nan


def t(name, f, words=False):
    try:
        r = f()
        print(name, type(r).__name__, r.tolist() if hasattr(r, "tolist") else r, getattr(r, "dtype", ""))
    except Exception as e:
        print(name, type(e).__name__, e if words else "")


# ---- clip: the three operands cast to one loop first
arrays = [np.array([1, -5, 100], "i1"), np.array([1, 5, 200], "u1"), np.array([1, 5, 200]), np.array([1, 5, 2000000000], "i4"),
          np.array([1.5, nan, 3e10], "f4"), np.array([1 + 1j, complex(nan, 1), complex(1, nan)]), [1, 2, 3], np.array(3), 7]
bounds = [None, 0, 128, -129, 300, 2.5, nan, 2**40, 1 + 2j, complex(1, nan), np.int16(2), np.float32(1.5), [1, 2, 3]]
for i, a in enumerate(arrays):
    for lo in bounds:
        for hi in bounds:
            t(("clip", i, lo, hi), lambda: np.clip(a, lo, hi))
    for lo, hi in ((0, 2), (None, 2), (1, None), (0, 300), (1.5, 2.5), (None, None), (1, 1j)):
        for dt in ("i4", "f4", "f8", "c8", "u1", "i8"):
            for casting in ("same_kind", "unsafe", "safe"):
                t(("clip dtype", i, lo, hi, dt, casting), lambda: np.clip(a, lo, hi, dtype=dt, casting=casting))
        s = np.shape(a)
        t(("clip out", i, lo, hi), lambda: np.clip(a, lo, hi, out=np.zeros(s), dtype="f4"))
        t(("clip where", i, lo, hi), lambda: np.clip(a, lo, hi, out=np.zeros(s), where=np.arange(np.size(a)).reshape(s) % 2 == 0, dtype="f8"))
t("bool", lambda: np.clip(np.array([True, False]), True, True))
print(np.clip([16777217], 0, 20000000, dtype="f4", where=[True], out=np.zeros(1)))
print(np.clip([1.5], 0, 2, dtype=int, casting="unsafe", where=[[True]]))
x = np.arange(3)
print(np.shares_memory(x, np.clip(x, None, None)), np.shares_memory(x, np.clip(x, -2**63, None)), np.clip(x, 0, 1, x) is x)

# ---- searchsorted
for side in ("left", "right", "l", "R", "Left", "", "bad", b"left", b"right", b"bad", None, 1, np.str_("left")):
    t(("side", side), lambda: np.searchsorted([1, 2, 2, 3], 2, side=side))
    t(("side of text", side), lambda: np.searchsorted(["a", "b"], ["a", "b"], side=side))
    t(("side, method", side), lambda: np.array([1, 2, 2]).searchsorted([2, 3], side))
for sorter in ([0, 1], [False, True], [0.0, 1.0], [[0, 1]], np.array([0, 1], object), [], [0], [0, 1, 2], 0, [1, 0], [5, 6], (0, 1), range(2), None):
    for v in (1, [0, 1], []):
        t(("sorter", sorter, v), lambda: np.searchsorted([1, 2], v, sorter=sorter))
    t(("sorter of text", sorter), lambda: np.searchsorted(["1", "2"], "1", sorter=sorter))
for a in (["1"], ["1", "2.0", "3"], ["a"]):
    for v in ([1, 2.0], [1, "2"], (1, nan), 1, 1.0, [], [True, 1], [[1, 2.0]], np.array([1, 2.0]), [1j, 2]):
        t(("mixed keys", a, v), lambda: np.searchsorted(a, v))

# ---- byte-swapped arrays
for dt in ("f4", "f8", "c8", "i2", "u4"):
    for order in "><":
        a = np.array([2**14, 1, 3, 7, 11, 2**14 + 1], dt).astype(order + dt)
        for name, f in (("sum", np.sum), ("prod", np.prod), ("max", np.max)):
            t((name, order + dt), lambda: f(a[:4]))
            t(("initial", order + dt), lambda: f(a[:4], initial=2))
            t(("axis", order + dt), lambda: f(a.reshape(2, 3), axis=1, initial=2))
            t(("where", order + dt), lambda: f(a, initial=2, where=[True, False] * 3))
print(np.sum(np.array([2**24, 1, -2**24], ">f4")), np.sum(np.array([1], ">f4"), initial=1))
for make in (lambda a: np.asarray(a, dtype=">f4"), lambda a: np.asanyarray(a, ">f4"), lambda a: np.asarray(a, a.dtype), np.asarray,
             lambda a: np.asarray(a, "<f4")):
    a = np.array([1], ">f4")
    b = make(a)
    print(b is a, np.shares_memory(a, b))
a = np.array([1], ">f4")
b = np.asarray(a, dtype=">f4").reshape(())
print(a.shape, b.shape)
for dt in (">i2", ">i8", "<i4", ">u1"):
    g = np.random.default_rng(0)
    t(("integers", dt), lambda: g.integers(0, 9, 3, dtype=dt), True)
    print(g.integers(0, 9, 3))

# ---- a stable sort keeps 0.0 and -0.0 as they come
zeros = [0.0, -0.0, 1.0, -1.0, nan, -0.0, 0.0]
for dt in ("f4", "f8", ">f4", ">f8", "c8"):
    a = np.array(zeros * 2 + [-0.0] * 40 + [0.0] * 40, dt) if dt != "c8" else np.array([0, -0.0, complex(-0.0, -0.0)], dt)
    for kw in ({"stable": True}, {"kind": "stable"}, {"kind": "mergesort"}):
        for x in (a, a[::-1], a[3:], a[::3], a[:2], np.array([-0.0, -0.0], dt), np.array([0.0, 1], dt), a[:0]):
            print(dt, np.sort(x, **kw).tolist())
        y = a[:12].reshape(3, 4) if dt != "c8" else a.reshape(1, 3)
        print([np.sort(y, axis=axis, **kw).tolist() for axis in (0, 1, None)])
        z = a.copy()
        z.sort(**kw)
        print(z.tolist())

# ---- genfromtxt: a field of a narrow integer dtype is any number, of a 64-bit one an integer
for lines in (["1e2", "3"], ["3.7", "-2.9"], ["nan", "1"], ["x", "1"], ["12", "1"], ["inf", "1"], ["1e10", "1"]):
    for dt in ("i1", "i2", "i4", "i8", "u4"):
        for loose in (True, False):
            t(("genfromtxt", lines, dt, loose), lambda: np.genfromtxt(lines, dtype=dt, loose=loose))

# ---- pad
for dt in ("i1", "u1", "i2", "u2", "i4", "f4", "?"):
    for c in (-1, 300, [-1, 2], [300, 1], [[1, 300]], [[-1, 2], [3, 4]], 1.7, -1.5, 2**40, np.int64(300), True, 1e10, [1.5, 2], nan):
        if dt == "u2" and c in (1e10, -1.5) or dt[0] == "u" and c is nan:
            continue
        t(("pad", dt, c), lambda: np.pad(np.array([[1, 2], [3, 4]], dt), 1, constant_values=c))
a = np.array(1)
np.pad(a, 1)[...] = 2
b = np.array([1, 2])
np.pad(b, 0)[...] = 7
print(a, b)
for a, w in (([], 1), ([], 0), ([[]], 1), (np.zeros((0, 2)), 1), (np.zeros((0, 2)), ((0, 0), (1, 1)))):
    for mode in ("edge", "constant"):
        t(("pad empty", mode), lambda: np.pad(a, w, mode=mode), True)

# ---- linspace into narrow integers casts as astype does
for dt in ("i1", "u1", "i2", "i4", "u4"):
    for lo, hi, n in ((2**32, 2**32, 1), (0, 2**33, 3), (2**32, 2**33, 2), (-5, 300.7, 4), (0, 1e30, 3), (nan, 1, 2), (-3, -1, 3)):
        t(("linspace", dt, lo, hi), lambda: np.linspace(lo, hi, n, dtype=dt))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    np.linspace(0, 1e30, 3, dtype="i4")
print([str(x.message) for x in w])

# ---- Python integers past 2**53
for name in ("abs", "negative", "positive", "square", "invert"):
    for v in (2**53 + 1, -2**53 - 1, 2**63 - 1, 2**63, 2**64 - 1, -2**63, 2**64, 2**70, -2**63 - 1):
        r = getattr(np, name)(v)
        print(name, v, r, getattr(r, "dtype", "object"))

# ---- where keeps a Decimal or a Fraction
for v in (Decimal("1e-400"), Fraction(1, 3)):
    print(repr(np.where([True], v, [1])), repr(np.where([True, False], 1.5, v)), repr(np.where(True, v, v)))


# ---- masks that hold array-protocol objects ask them for bool
class Mask:
    def __init__(self, v):
        self.v = v

    def __array__(self, dtype=None, copy=None):
        return np.array(self.v, dtype=int if dtype is None else dtype)


for m in ([Mask([0.5])], [Mask([0.5, 0])], [True, Mask(0.5)], Mask([0.5, 0])):
    print(np.sum([[3, 4]], where=m), np.prod([[3, 4]], where=m), np.max([[3, 4]], where=m, initial=0))


# ---- overrides: the class first, then its base, then the rest
def kind(name, answer, base=object):
    return type(name, (base,), {"__array_ufunc__": lambda self, *a, **k: answer})


A = kind("A", "A")
B, C, B2 = kind("B", NotImplemented, A), kind("C", "C"), kind("B2", "B2", A)
BB = kind("BB", NotImplemented, B)
for p in (A, B, C, B2, BB):
    for q in (A, B, C, B2, BB):
        for out in (A, B, C, B2, BB):
            t((p.__name__, q.__name__, out.__name__), lambda: np.add(p(), q(), out=out()))
for s in (np.int64(1), np.float64(1), np.float32(1), np.bool_(1), np.complex128(1)):
    print(s == A(), s != A(), s < A(), A() == s)
for name in ("gcd", "lcm", "float_power", "heaviside"):
    f = getattr(np, name)
    print(f(A(), 2), f(2, A()))
    t(name, lambda: f(B(), 2))
print(np.conjugate(A()))

# ---- matrices
m = np.matrix([[1, 2], [3, 4]])
r = np.negative(m, subok=False)
print(type(r).__name__, r * r, type(np.negative(m)).__name__, type(np.add(m, 1, subok=False)).__name__)
for shape, n, axis in (((1, 1), 1, 0), ((1, 2), 1, 0), ((1, 2), 2, 0), ((1, 2), 2, 1), ((2, 1), 2, 0), ((2, 1), 2, 2), ((2, 2), 1, 0),
                       ((2, 2), 2, 1), ((2, 2), 1, 2), ((3, 1), 1, 0)):
    x = np.matrix(np.arange(shape[0] * shape[1]).reshape(shape))
    t(("stack", shape, n, axis), lambda: np.stack([x] * n, axis=axis))
for casting in ("no", "equiv", "safe", "same_kind", "unsafe", "x"):
    for a, b in (([1, 2], [3, 4]), ([1.5, 2], [3, 4]), (np.eye(2, dtype="f4"), np.ones(2, "i2"))):
        t(("matmul", casting), lambda: np.matmul(a, b, casting=casting))
        for dt in ("f4", "i4", "c16"):
            t(("matmul", casting, dt), lambda: np.matmul(a, b, casting=casting, dtype=dt))

# ---- convolve and correlate take one axis; poly1d
for a, v in (([[1]], [2]), ([1], [[2]]), ([[1, 2]], [[2]]), ([], [1])):
    t("convolve", lambda: np.convolve(a, v))
    t("correlate", lambda: np.correlate(a, v))
print(np.convolve(2, [1, 2]), np.convolve([1, 2, 3], [0, 1]))
p = np.poly1d([1, 2], variable="z")
q = np.poly1d(p, True)
print(q(1), q.variable, np.poly1d(p, variable="w").variable, repr(np.poly1d([1, 2], True)))
print(repr(p / np.array(2)), repr(p / 2), repr(3 / p), repr(np.poly1d([1, 3, 2]) / [1, 1]))

# ---- clip: which zero is given where the array and a bound are 0 and -0: an array of bounds gives its own
for dt in ("f8", "f4"):
    for x, lo, hi in [(p, q, r) for p in (0.0, -0.0) for q in (0.0, -0.0) for r in (0.0, -0.0)]:
        a = np.full(3, x, dt)
        for lows, highs in ((lo, hi), (np.full(3, lo, dt), hi), (lo, np.full(3, hi, dt)), (np.full(3, lo, dt), np.full(3, hi, dt))):
            print("clip zeros", dt, x, lo, hi, np.signbit(np.clip(a, lows, highs)).tolist())
print(np.signbit(np.clip(np.array([0, 5]), np.array([-0.0, 1.0]), 4)).tolist())
# ---- pad: an array without axes takes no constant, so none is converted
print(repr(np.pad(np.int8(1), 0, constant_values=float("nan"))))

# ---- clip: bounds in a buffer or an array-protocol object, casting=, complex bounds of the array's own dtype
from array import array


class Two:
    def __array__(self, dtype=None, copy=None):
        return np.array([2, 3], "i2")


n1 = complex(0, nan)
for i, a in enumerate((np.array([1, 4]), np.array([1, 4], "i1"), np.array([1.5, -0.0], "f4"), np.array([1 + 2j, n1]), [1, 4])):
    for j, b in enumerate((array("i", [2, 3]), array("b", [2, 3]), array("f", [2, 3]), bytearray(b"ab"), memoryview(b"ab"), Two(),
                           (2, 3), range(2, 4), 2, 2.0, np.int8(2), np.float32(2), np.array([n1, 2 + 0j]))):
        for lo, hi in ((b, None), (None, b), (b, 5), (b, b)):
            t(("clip bound", i, j), lambda: np.clip(a, lo, hi))
            t(("clip bound where", i, j), lambda: np.clip(a, lo, hi, where=[True, False], out=np.zeros(2, "c16")))
            for casting in ("no", "equiv", "safe", "unsafe"):
                t(("clip bound", i, j, casting), lambda: np.clip(a, lo, hi, casting=casting))
t("out", lambda: np.clip(np.array([1, 4]), array("i", [2, 3]), 5, out=np.zeros(2, dtype=int)))

# ---- a matrix and an array of one row, one under another
m = np.matrix([[1, 2]])
for ms in ([m, np.asarray(m)], [np.asarray(m), m], [m, [[3, 4]], m], [np.matrix([[1, 2], [3, 4]]), np.ones((2, 2))]):
    t("stack mixed", lambda: np.stack(ms))


# ---- a mask in an object whose __array__ gives no array
class NoArray:
    def __array__(self, dtype=None, copy=None):
        return [0, 1]


for g in (np.sum, np.mean, np.any, np.std, np.max):
    for mask in ([NoArray()], NoArray(), (NoArray(),)):
        t("mask", lambda: g([[2, 3]], where=mask, **({"initial": 0} if g is np.max else {})), True)
t("mask", lambda: np.add([[2, 3]], 1, where=[NoArray()]), True)

for dt in (">f4", ">i8", np.dtype(">c8"), "=f4", "<f4", ">u1"):
    for casting in ("same_kind", "unsafe"):
        t(("matmul", dt), lambda: np.matmul([2], [3], dtype=dt, casting=casting), True)


# ---- what an operand's override is given
class Seen:
    def __array_ufunc__(self, uf, method, *xs, **kw):
        return uf.__name__, [type(x).__name__ for x in xs], sorted(kw.items())


for x in (np.int64(1), np.float32(1), np.bool_(1), np.complex128(1), np.uint8(1)):
    print(x == Seen(), x != Seen(), x < Seen(), x >= Seen(), np.equal(x, Seen()), np.equal(Seen(), x))
for name in ("gcd", "lcm", "heaviside", "float_power", "add"):
    uf = getattr(np, name)
    print(uf(Seen(), 1), uf(1, Seen(), subok=True), uf(Seen(), 1, subok=False))
print(np.conjugate(Seen()), np.conjugate(Seen(), subok=True), np.conjugate(Seen(), subok=False))

for a, v in (([1, 2, 3], 2), (2, [1, 2, 3]), (2, 3), ([1, 2, 3], [2])):
    for mode in ("valid", "same", "full"):
        t("correlate 0-d", lambda: np.correlate(a, v, mode), True)
        t("convolve 0-d", lambda: np.convolve(a, v, mode))
for x in (np.int64(0), np.float32(3), np.complex64(1j), np.uint8(2), 0, 3.0):
    print(repr(x / np.poly1d([1, 2])), repr(np.poly1d([1, 2]) / np.float64(2)))
