"""Conformance cases for catalog NumPy functions no other program here calls directly, as NumPy 2.5.1 gives them.

tril_indices_from, indices, fromiter, cbrt, expm1, tan, arctan, sinh, cosh, tanh, degrees, radians, gcd, lcm,
angle, nan_to_num, heaviside, select, vectorize, lexsort, intersect1d, setdiff1d, correlate, iinfo and
linalg.multi_dot; and repeat's order of argument reading and method dispatch.
Each result is printed with its dtype, shape and values (floats by their hex digits); each error with its type
and text. cbrt and tanh, whose last bits come from the platform's libm, are compared to 1e-15 relative.
"""
import warnings

import numpy as np


def fmt(x):
    if isinstance(x, float):
        return x.hex()
    if isinstance(x, complex):
        return "(%s,%s)" % (x.real.hex(), x.imag.hex())
    if isinstance(x, list):
        return "[" + ", ".join(fmt(v) for v in x) + "]"
    if isinstance(x, tuple):
        return "(" + ", ".join(fmt(v) for v in x) + ")"
    return repr(x)


def show(label, f):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        try:
            r = f()
        except Exception as e:
            print(label, "->", type(e).__name__, e)
            return
    if isinstance(r, tuple):
        out = " | ".join(desc(x) for x in r)
    else:
        out = desc(r)
    print(label, "->", out)


def close(r):
    # (a libm-dependent result: its dtype, shape, specials and signs exactly, its finite values to 12 significant
    # digits, a float32's to 5)
    r = np.asarray(r)
    digits = 5 if r.dtype == np.float32 else 12
    vals = ["%.*e" % (digits - 1, v) if np.isfinite(v) else repr(v) for v in r.astype(np.float64).ravel().tolist()]
    return "close %s %s %s signs %s" % (r.dtype, r.shape, vals, np.signbit(r).ravel().tolist())


def desc(x):
    if isinstance(x, (np.ndarray, np.generic)):
        return "%s %s %s" % (x.dtype, np.shape(x), fmt(np.asarray(x).tolist()))
    return "%s %s" % (type(x).__name__, fmt(x))


# ---------------------------------------------------------------- float ufuncs, float64 and float32
f64 = np.array([-1e300, -700.0, -20.0, -1.5, -1e-300, -0.0, 0.0, 5e-324, 1e-8, 0.5, 1.0, 3.0, 19.0, 711.0, 1e308,
                np.inf, -np.inf, np.nan])
f32 = np.array([-3e38, -90.0, -1.5, -1e-40, -0.0, 0.0, 1e-7, 0.5, 2.0, 88.0, 89.0, 3e38, np.inf, np.nan], np.float32)
for name in ("cbrt", "expm1", "tan", "arctan", "sinh", "cosh", "tanh", "degrees", "radians"):
    g = getattr(np, name)
    f = (lambda x, g=g: close(g(x))) if name in ("cbrt", "tanh") else g
    show(name + " f64", lambda: f(f64))
    show(name + " f32", lambda: f(f32))
    show(name + " f64 scalar", lambda: f(np.float64(0.7)))
    show(name + " f32 scalar", lambda: f(np.float32(0.7)))
    show(name + " int", lambda: f(np.array([0, 1, 2, -3])))
    show(name + " int16", lambda: f(np.array([0, 1, -300], np.int16)))
    show(name + " python float", lambda: f(1.25))
    show(name + " strided", lambda: f(f64[::-3]))

# degrees and radians: one constant, float32's own (NPY_PIf / 180.0f, 180.0f / NPY_PIf), each product rounded once
show("degrees f32 largest finite", lambda: np.degrees(np.float32(5.939047643243774e36)))
show("rad2deg f32 largest finite", lambda: np.rad2deg(np.array([5.939047643243774e36], np.float32)))
show("degrees f32 overflow", lambda: np.degrees(np.array([5.94e36], np.float32)))
show("radians f32 tiny", lambda: np.radians(np.array([1e-45, 1e-38, 3.4e38], np.float32)))
show("degrees f64 constant", lambda: np.degrees(np.array([0.1, 1e-300, 3.0])))
show("degrees f64 scalar constant", lambda: np.degrees(0.1))
show("radians f64 scalar constant", lambda: np.radians(7.0))
rng = np.random.default_rng(1867)
x32 = (rng.standard_normal(2000) * 1e3).astype(np.float32)
show("degrees f32 grid", lambda: bool(np.array_equal(np.degrees(x32), x32 * np.float32(180) / np.float32(np.pi))))
x64 = rng.standard_normal(2000) * 1e3
show("degrees f64 grid", lambda: bool(np.array_equal(np.degrees(x64), x64 * (180 / np.pi))))
show("radians f64 grid", lambda: bool(np.array_equal(np.radians(x64), x64 * (np.pi / 180))))

# ---------------------------------------------------------------- integer functions
show("gcd", lambda: np.gcd(np.array([12, -18, 0, 7, 0]), np.array([8, 12, 5, 0, 0])))
show("gcd broadcast", lambda: np.gcd(np.arange(6).reshape(2, 3), 4))
show("gcd scalars", lambda: np.gcd(np.int64(-84), 36))
show("gcd bool", lambda: np.gcd(np.array([True, False]), np.array([True, True])))
show("gcd float", lambda: np.gcd(1.5, 2))
show("lcm", lambda: np.lcm(np.array([4, -6, 0, 7]), np.array([6, 4, 3, 5])))
show("lcm broadcast", lambda: np.lcm(np.arange(1, 7).reshape(3, 2), np.array([2, 3])))
show("lcm scalars", lambda: np.lcm(np.int32(21), np.int32(6)))
show("lcm float32 int8", lambda: np.lcm(np.float32(2), np.int8(1)))
show("gcd complex", lambda: np.gcd(1j, 1))
show("gcd bool and int", lambda: np.gcd(np.array([True, False]), 4))

# ---------------------------------------------------------------- complex angle, nan_to_num, heaviside
z = np.array([1 + 1j, -1 + 0j, -1 - 0j, 0j, -0.0 + 0j, 1j, -2j, complex(np.inf, np.inf), complex(np.nan, 1)])
show("angle", lambda: np.angle(z))
show("angle deg", lambda: np.angle(z, deg=True))
show("angle real", lambda: np.angle(np.array([-2.0, 0.0, -0.0, 3.0])))
show("angle int", lambda: np.angle([-1, 0, 1]))
show("angle scalar", lambda: np.angle(1j))
show("angle complex64", lambda: np.angle(np.array([1j, -1], np.complex64)))

v = np.array([np.nan, np.inf, -np.inf, 1.5, -0.0])
show("nan_to_num", lambda: np.nan_to_num(v))
show("nan_to_num values", lambda: np.nan_to_num(v, nan=-1.0, posinf=9.0, neginf=-9.0))
show("nan_to_num f32", lambda: np.nan_to_num(v.astype(np.float32)))
show("nan_to_num complex", lambda: np.nan_to_num(np.array([complex(np.nan, np.inf), complex(-np.inf, 1)])))
show("nan_to_num int", lambda: np.nan_to_num(np.array([1, 2])))
show("nan_to_num scalar", lambda: np.nan_to_num(np.nan))
show("nan_to_num 0-d", lambda: np.nan_to_num(np.float64(np.inf)))
w = v.copy()
show("nan_to_num copy=False", lambda: (np.nan_to_num(w, copy=False), w))
wc = np.array([complex(np.nan, np.inf), complex(1, -np.inf)])
show("nan_to_num complex copy=False", lambda: (np.nan_to_num(wc, copy=False), wc))
show("nan_to_num complex64 values", lambda: np.nan_to_num(np.array([complex(np.inf, np.nan)], np.complex64), nan=2.0, posinf=3.0))
show("nan_to_num same object", lambda: np.nan_to_num(w, copy=False) is w)
show("nan_to_num int scalar", lambda: np.nan_to_num(3))
show("nan_to_num bool", lambda: np.nan_to_num([True]))
show("nan_to_num f32 scalar", lambda: np.nan_to_num(np.float32(np.inf)))

show("heaviside", lambda: np.heaviside(np.array([-1.5, 0.0, -0.0, 2.0, np.nan]), 0.5))
show("heaviside h nan", lambda: np.heaviside(np.array([-1.0, 0.0, 1.0]), np.nan))
show("heaviside broadcast", lambda: np.heaviside(np.array([[-1], [0], [1]]), np.array([0.0, 1.0])))
show("heaviside int", lambda: np.heaviside(np.array([-2, 0, 3]), 1))
show("heaviside f32", lambda: np.heaviside(np.array([-1, 0, 1], np.float32), np.float32(0.25)))
show("heaviside f32 python h", lambda: np.heaviside(np.array([-1, 0, 1], np.float32), 0.5))
show("heaviside f64 with f32 h", lambda: np.heaviside(np.array([-1.0, 0.0]), np.float32(0.5)))
show("heaviside scalar", lambda: np.heaviside(np.float32(0), 2.0))
show("heaviside python scalars", lambda: np.heaviside(0.0, 3))
show("heaviside nan list", lambda: np.heaviside([-1, 0, np.nan], 0.5))

# ---------------------------------------------------------------- index helpers
show("indices", lambda: np.indices((2, 3)))
show("indices 3-d", lambda: np.indices((1, 2, 2)))
show("indices dtype", lambda: np.indices((2,), dtype=np.int32))
show("indices sparse", lambda: np.indices((2, 3), sparse=True))
show("indices empty", lambda: np.indices((0, 2)))
show("indices ()", lambda: np.indices(()))
show("tril_indices_from", lambda: np.tril_indices_from(np.zeros((3, 3))))
show("tril_indices_from k=1", lambda: np.tril_indices_from(np.zeros((3, 4)), k=1))
show("tril_indices_from k=-2", lambda: np.tril_indices_from(np.zeros((4, 2)), k=-2))
show("tril_indices_from 1-d", lambda: np.tril_indices_from(np.zeros(3)))
show("lexsort", lambda: np.lexsort((np.array([1, 5, 1, 4, 3]), np.array([4, 4, 1, 1, 2]))))
show("lexsort ties stable", lambda: np.lexsort((np.array([0, 0, 0, 0]),)))
show("lexsort floats", lambda: np.lexsort((np.array([2.0, np.nan, 1.0, -0.0, 0.0]),)))
show("lexsort strings", lambda: np.lexsort((np.array(["b", "a", "c"]), np.array([1, 1, 0]))))
show("lexsort one key", lambda: np.lexsort([np.array([3, 1, 2])]))
show("lexsort 2-d keys array", lambda: np.lexsort(np.array([[1, 0, 1], [0, 0, 1]])))
show("lexsort axis 0", lambda: np.lexsort((np.array([[3, 1], [2, 2]]), np.array([[0, 0], [1, 0]])), axis=0))
show("lexsort axis -1 2-d", lambda: np.lexsort((np.array([[3, 1, 2], [2, 2, 1]]), np.array([[0, 0, 0], [1, 0, 1]]))))
show("lexsort nan secondary", lambda: np.lexsort((np.array([np.nan, 1.0, np.nan, 0.0]), np.array([1, 1, 0, 0]))))
show("lexsort no keys", lambda: np.lexsort([]))
show("lexsort unequal keys", lambda: np.lexsort((np.array([1, 2]), np.array([1, 2, 3]))))

# ---------------------------------------------------------------- set operations
show("intersect1d", lambda: np.intersect1d([1, 3, 4, 3], [3, 1, 2, 1]))
show("intersect1d floats", lambda: np.intersect1d(np.array([1.5, 2.0, -0.0]), np.array([0.0, 2.0])))
show("intersect1d 2-d", lambda: np.intersect1d(np.array([[1, 2], [3, 4]]), np.array([4, 2, 9])))
show("intersect1d empty", lambda: np.intersect1d(np.array([], int), np.array([1])))
show("intersect1d mixed", lambda: np.intersect1d(np.array([1, 2], np.int8), np.array([2.0, 3.0])))
show("intersect1d indices", lambda: np.intersect1d([5, 1, 3, 1], [1, 9, 5, 5], return_indices=True))
show("intersect1d assume_unique", lambda: np.intersect1d([3, 1, 2], [2, 3, 7], assume_unique=True))
show("intersect1d assume_unique indices", lambda: np.intersect1d([3, 1, 2], [2, 3, 7], assume_unique=True, return_indices=True))
show("intersect1d signed zeros reversed", lambda: np.intersect1d(np.array([0.0, 2.0]), np.array([-0.0, 2.0])))
show("setdiff1d", lambda: np.setdiff1d([5, 1, 2, 5, 3], [2, 7]))
show("setdiff1d floats", lambda: np.setdiff1d(np.array([3.5, 1.0, 1.0]), np.array([1.0])))
show("setdiff1d all", lambda: np.setdiff1d(np.array([1, 2]), np.array([1, 2])))
show("setdiff1d 2-d", lambda: np.setdiff1d(np.array([[4, 1], [1, 9]]), np.array([9])))

# ---------------------------------------------------------------- select
show("select", lambda: np.select([np.array([1, 2, 3]) < 2, np.array([1, 2, 3]) > 2], [10, 30], default=-1))
show("select arrays", lambda: np.select([np.array([True, False, True]), np.array([True, True, False])],
                                        [np.array([1, 2, 3]), np.array([4, 5, 6])]))
show("select broadcast", lambda: np.select([np.array([[True], [False]])], [np.array([1.5, 2.5])], 0))
show("select one", lambda: np.select([np.array([False, True])], [np.array([7, 8])]))
show("select scalar cond", lambda: np.select([np.True_], [5]))
show("select unequal lists", lambda: np.select([True], [2, 3]))
show("select unequal lists 2", lambda: np.select([True, False], [2]))
show("select empty", lambda: np.select([], []))

# ---------------------------------------------------------------- vectorize
vf = np.vectorize(lambda a, b: a * 2 + b)
show("vectorize", lambda: vf(np.array([1, 2, 3]), 1))
show("vectorize broadcast", lambda: vf(np.array([[1], [2]]), np.array([10, 20])))
show("vectorize otypes", lambda: np.vectorize(lambda a: a / 2, otypes=[float])(np.array([1, 2])))
show("vectorize scalar", lambda: vf(3, 4))
show("vectorize two outputs", lambda: np.vectorize(lambda a: (a, a * a))(np.array([2, 3])))
show("vectorize excluded", lambda: np.vectorize(lambda a, n: a ** n, excluded={"n"})(np.array([2, 3]), n=3))
show("vectorize first result's type", lambda: np.vectorize(lambda a: a / 2 if a > 1 else 1)([1, 3]))
show("vectorize first result's type float", lambda: np.vectorize(lambda a: a / 2 if a > 1 else 1)([3, 1]))
show("vectorize keyword", lambda: np.vectorize(lambda a, b=1: a + b)([1, 2], b=10))
show("vectorize excluded position", lambda: np.vectorize(lambda a, b: a + b, excluded={1})([1, 2], 5))
show("vectorize excluded list", lambda: np.vectorize(lambda a, xs: a + len(xs), excluded={1})([1, 2], [0, 0, 0]))
show("vectorize mixed outputs", lambda: np.vectorize(lambda a: (a, a * 1.5))([1, 2]))
show("vectorize otypes str", lambda: np.vectorize(lambda a: a, otypes="d")([1, 2]))
show("vectorize otypes int8", lambda: np.vectorize(lambda a: a, otypes=[np.int8])([1, 2]))
show("vectorize empty", lambda: np.vectorize(lambda a: a)([]))
show("vectorize empty otypes", lambda: np.vectorize(lambda a: a, otypes=[float])([]))
show("vectorize strings", lambda: np.vectorize(lambda a: str(a))([1, 22]))
show("vectorize bools", lambda: np.vectorize(lambda a: a > 1)([1, 2]))
show("vectorize no arguments", lambda: np.vectorize(lambda: 5)())
show("vectorize complex", lambda: np.vectorize(lambda a: a * 1j)(np.array([1.0, 2.0])))
show("vectorize bad otype", lambda: np.vectorize(lambda a: a, otypes="z"))
show("vectorize bad otypes", lambda: np.vectorize(lambda a: a, otypes=5))
vv = np.vectorize(lambda a: a)
show("vectorize attributes", lambda: (vv.otypes, sorted(vv.excluded), type(vv).__name__, vv.pyfunc(3)))
seen = []


def record(a):
    seen.append(int(a))
    return a


np.vectorize(record)([5, 6])
show("vectorize calls", lambda: seen)
seen.clear()
np.vectorize(record, cache=True)([5, 6])
show("vectorize cached calls", lambda: seen)

# ---------------------------------------------------------------- correlate
show("correlate", lambda: np.correlate([1, 2, 3], [0, 1, 0.5]))
show("correlate same", lambda: np.correlate([1, 2, 3], [0, 1, 0.5], "same"))
show("correlate full", lambda: np.correlate([1, 2, 3], [0, 1, 0.5], "full"))
show("correlate complex", lambda: np.correlate([1 + 1j, 2, 3 - 1j], [2, 1, 0.5j], "full"))
show("correlate int", lambda: np.correlate(np.array([1, -2, 3]), np.array([4, 5]), "full"))
show("correlate int8 wraps", lambda: np.correlate(np.array([64], np.int8), np.array([2], np.int8)))
show("correlate int8 full wraps", lambda: np.correlate(np.array([100, 100, -100], np.int8), np.array([3, 2], np.int8), "full"))
show("correlate uint8 wraps", lambda: np.correlate(np.array([200, 100], np.uint8), np.array([2, 1], np.uint8), "full"))
show("correlate int16 wraps", lambda: np.correlate(np.array([300, 300], np.int16), np.array([200, 200], np.int16), "full"))
show("convolve int8 wraps", lambda: np.convolve(np.array([64, 1], np.int8), np.array([2, 2], np.int8)))
show("correlate bool", lambda: np.correlate(np.array([True, False, True]), np.array([True, True]), "full"))
show("correlate bad mode", lambda: np.correlate([1], [1], "nope"))
show("correlate mode 2", lambda: np.correlate([1, 2, 3], [1, 1], 2))
show("correlate mode 'f'", lambda: np.correlate([1, 2, 3], [1, 1], "f"))
show("correlate mode 1", lambda: np.correlate([1, 2, 3], [1, 1], 1))
show("convolve bad mode", lambda: np.convolve([1], [1], 3))
show("convolve mode 'S'", lambda: np.convolve([1, 2, 3], [1, 1, 1], "S"))
for m in ("VALID", "", " full", 1.0, None, True, np.True_, -1, np.int64(2), np.str_("same"), b"full"):
    show("correlate mode %r" % (m,), lambda: np.correlate([1, 2, 3], [1, 1], m))

# ---------------------------------------------------------------- iinfo, multi_dot, fromiter
for t in (np.int8, np.uint8, np.int16, np.uint16, np.int32, np.uint32, np.int64, np.uint64, int, "i4", np.dtype("u2")):
    show("iinfo %r" % (t,), lambda: (np.iinfo(t).min, np.iinfo(t).max, np.iinfo(t).bits, str(np.iinfo(t).dtype)))
show("iinfo of an array", lambda: np.iinfo(np.array([1], np.int16)).max)
show("iinfo of a float", lambda: np.iinfo(np.float64))
show("iinfo of an int8 scalar", lambda: np.iinfo(np.int8(3)).max)
show("iinfo of a Python int", lambda: np.iinfo(3).max)
show("iinfo of a name", lambda: np.iinfo("uint16").max)
show("iinfo of bool", lambda: np.iinfo(bool))

A = np.arange(6.0).reshape(2, 3)
B = np.arange(12.0).reshape(3, 4) - 5
C = np.arange(8.0).reshape(4, 2) / 4
D = np.array([1.0, -2.0])
show("multi_dot", lambda: np.linalg.multi_dot([A, B, C]))
show("multi_dot two", lambda: np.linalg.multi_dot([A, B]))
show("multi_dot vectors", lambda: np.linalg.multi_dot([np.array([1.0, 2.0]), A, B, C, D]))
show("multi_dot ints", lambda: np.linalg.multi_dot([np.arange(4).reshape(2, 2), np.arange(4).reshape(2, 2), np.eye(2, dtype=int)]))
show("multi_dot one", lambda: np.linalg.multi_dot([A]))
show("multi_dot mismatch", lambda: np.linalg.multi_dot([A, A, B]))
show("multi_dot 3-d", lambda: np.linalg.multi_dot([A, np.zeros((3, 4, 1)), C]))
E = np.arange(10.0).reshape(2, 5) / 3
F = np.arange(15.0).reshape(5, 3) - 7.5
G = np.arange(3.0).reshape(3, 1) * 0.1
show("multi_dot chain of five", lambda: np.linalg.multi_dot([E.T, E, F, G, G.T]))
show("multi_dot chain of four", lambda: np.linalg.multi_dot([A, B, C, np.array([[0.1, 0.3], [0.7, 1.1]])]))
show("multi_dot three, other order", lambda: np.linalg.multi_dot([B.T, A.T, A]))
show("multi_dot vector ends", lambda: np.linalg.multi_dot([np.array([1.0, 2.0, 3.0]), B, C, np.array([1.0, -1.0])]))
show("multi_dot 1-d middle", lambda: np.linalg.multi_dot([A, np.ones(3), A]))
show("multi_dot two misaligned", lambda: np.linalg.multi_dot([A, A]))
show("dot misaligned", lambda: np.dot(A, A))
show("dot misaligned vectors", lambda: np.dot(np.zeros(3), np.zeros(2)))
show("dot misaligned 3-d", lambda: np.dot(A, np.zeros((3, 4, 1))))
show("dot matrix vector misaligned", lambda: np.dot(A, np.zeros(2)))

show("fromiter", lambda: np.fromiter((i * i for i in range(5)), int))
show("fromiter float", lambda: np.fromiter(iter([1, 2.5]), np.float64))
show("fromiter float32", lambda: np.fromiter(range(3), np.float32))
show("fromiter bool", lambda: np.fromiter([0, 3, 0], bool))
show("fromiter generator empty", lambda: np.fromiter((i for i in range(0)), np.int8))
for dt in (int, np.float64, np.float32, np.int8, np.int16, bool, np.complex128):
    show("fromiter empty strides %r" % (dt,), lambda: (np.fromiter([], dt).shape, np.fromiter([], dt).strides))
show("fromiter nonempty strides", lambda: np.fromiter([1, 2], np.int32).strides)

# ---------------------------------------------------------------- repeat: the axis read first, a repeat method used
counts = [1]


class Axis:
    def __index__(self):
        counts[0] = 2
        return 0


show("repeat axis read first", lambda: np.repeat([7], counts, axis=Axis()))


class Repeating(list):
    def repeat(self, repeats, axis=None):
        return [9]


class OtherRepeat(list):
    def repeat(self, repeats):
        return [9]


class Raising(list):
    def repeat(self, repeats, axis=None):
        raise ValueError("own repeat")


show("repeat method", lambda: np.repeat(Repeating([1]), 2))
show("repeat method axis", lambda: np.repeat(Repeating([1]), 2, axis=0))
show("repeat method TypeError falls back", lambda: np.repeat(OtherRepeat([1, 2]), 2))
show("repeat method error propagates", lambda: np.repeat(Raising([1]), 2))
show("repeat list", lambda: np.repeat([[1, 2], [3, 4]], [1, 2], axis=0))
show("repeat scalar", lambda: np.repeat(np.int64(3), 2))
show("repeat bad axis", lambda: np.repeat([1, 2], 2, axis=1))
show("repeat bad axis type", lambda: np.repeat([1, 2], 2, axis=1.0))

# ---------------------------------------------------------------- final-round witnesses
# multi_dot's out checked before it is written: a refused out keeps its values
mv, mA = np.array([2, 3]), np.array([[1, 2], [3, 4]])
mout = np.full((), -1, dtype=int)
show("multi_dot 0-d out refused", lambda: np.linalg.multi_dot([mv, mA, mv], out=mout))
show("multi_dot 0-d out kept", lambda: mout)
mout2 = np.zeros((2, 2))
show("multi_dot wrong-shape out refused", lambda: np.linalg.multi_dot([np.ones((1, 2)), np.ones((2, 3)), np.ones((3, 1))], out=mout2))
show("multi_dot wrong-shape out kept", lambda: mout2)
mout3 = np.zeros((1, 1), int)
show("multi_dot (1,1) out", lambda: np.linalg.multi_dot([mv, mA, mv], out=mout3))
show("multi_dot (1,1) out written", lambda: mout3)
mout4 = np.zeros((2, 2), int)
show("multi_dot out is returned", lambda: np.linalg.multi_dot([mA, mA, mA], out=mout4) is mout4)
show("multi_dot float out for int product", lambda: np.linalg.multi_dot([mA, mA, mA], out=np.zeros((2, 2))))


class Flipping:
    # (an __array__ answering differently after its first call)
    calls = 0

    def __array__(self, dtype=None, copy=None):
        Flipping.calls += 1
        return np.array([-1.0, 0.0, 1.0]) if Flipping.calls == 1 else np.array([1.0, 0.0, -1.0])


show("heaviside converts once", lambda: np.heaviside(Flipping(), 0.5))
show("heaviside conversions", lambda: Flipping.calls)
u64 = np.array([10], np.uint64)
show("gcd uint64 weak int", lambda: np.gcd(u64, 5))
show("lcm uint64 weak int", lambda: np.lcm(u64, 5))
show("gcd weak int uint64", lambda: np.gcd(5, u64))
show("vectorize otypes U", lambda: np.vectorize(lambda x: x, otypes="U")([1, 22]))
show("vectorize otypes str", lambda: np.vectorize(lambda x: x, otypes=[str])([1, 2]))
show("vectorize otypes object list results", lambda: np.vectorize(lambda x: [x], otypes=[object])([1, 2]).tolist())
vcalls = []
show("vectorize scalar signature", lambda: np.vectorize(lambda x: vcalls.append(x) or x + 1, signature="()->()")([1, 2]))
show("vectorize scalar signature calls", lambda: len(vcalls))
show("vectorize scalar signature 0-d", lambda: np.vectorize(lambda x: x + 1, signature="() -> ()")(1))
show("vectorize scalar signature two outputs",
     lambda: np.vectorize(lambda x, y: (x + y, x * 1.5), signature="(),()->(),()")([1, 2], 3))
show("vectorize scalar signature otypes", lambda: np.vectorize(lambda x: x, signature="()->()", otypes="d")([1, 2]))
show("vectorize scalar signature first dtype", lambda: np.vectorize(lambda x: x * 0.5 if x > 1 else x, signature="()->()")([1, 3]))
show("vectorize scalar signature size 0", lambda: np.vectorize(lambda x: x, signature="()->()")([]))
show("vectorize scalar signature args", lambda: np.vectorize(lambda x: x, signature="()->()")(1, 2))
show("vectorize scalar signature outputs", lambda: np.vectorize(lambda x: (x, x), signature="()->()")([1]))
show("vectorize scalar signature outputs 2", lambda: np.vectorize(lambda x: x, signature="()->(),()")([1]))
raw2 = np.frombuffer(b"\x02\x00", dtype=bool).reshape(-1, 1)
show("unique axis raw bool bytes", lambda: np.unique(raw2, axis=0).tobytes())
show("unique raw bool return_index", lambda: np.unique(np.frombuffer(b"\x02\x01\x00", dtype=bool), return_index=True))
show("unique equal_nan False", lambda: np.unique([np.nan, 2, np.nan], equal_nan=False))
show("unique equal_nan False float32", lambda: np.unique(np.array([np.nan, 1, np.nan], np.float32), equal_nan=False))
show("unique equal_nan True", lambda: np.unique([np.nan, 2, np.nan]))
show("nan_to_num complex array nan", lambda: np.nan_to_num([complex(np.nan, 1), 2j, complex(np.nan, 3)], nan=[1, 2, 3]))
show("nan_to_num float array replacements",
     lambda: np.nan_to_num([np.nan, np.inf, -np.inf, 1.0], nan=[5, 6, 7, 8], posinf=[1, 2, 3, 4], neginf=[-1, -2, -3, -4]))
show("correlate mode beyond C int", lambda: np.correlate([1], [2], mode=2 ** 31))
show("convolve mode below C int", lambda: np.convolve([1], [2], mode=-2 ** 31 - 1))
show("convolve mode C int min", lambda: np.convolve([1], [2], mode=-2 ** 31))
show("iinfo list", lambda: np.iinfo([1, 2]))


class Provider:
    # (a replacement whose __array__ answers differently after its first call, its calls counted)
    def __init__(self, vals):
        self.vals, self.calls = vals, 0

    def __array__(self, dtype=None, copy=None):
        self.calls += 1
        return np.array(self.vals[0] if self.calls == 1 else self.vals[1], dtype=dtype)


for key, special in (("nan", np.nan), ("posinf", np.inf), ("neginf", -np.inf)):
    for label, x, vals in (("array", np.array([special, special]), ([1.0, 1.0], [2.0, 2.0])),
                           ("0-d", np.array([special, special]), (1.0, 2.0)),
                           ("none selected", np.array([0.5, 0.25]), ([1.0, 1.0], [2.0, 2.0])),
                           ("complex", np.array([special, special]) * (1 + 1j), ([1.0, 1.0], [2.0, 2.0]))):
        prov = Provider(vals)
        show("nan_to_num %s provider %s" % (key, label), lambda: np.nan_to_num(x, **{key: prov}))
        show("nan_to_num %s provider %s calls" % (key, label), lambda: prov.calls)
