# The bracketing root finders (brentq, brenth, bisect, ridder): every iterate as SciPy's to the last bit, and the
# arguments its C layer reads as doubles and 32-bit ints (#15369, #15370).  ridder's negative roots with a large rtol
# are not here: SciPy's tolerance is wrong there (test/scipy-roots-ridder.test.ts).
import random
import warnings
from array import array
from collections import deque
from fractions import Fraction
import numpy as np
from scipy.optimize import brentq, brenth, bisect, ridder


def show(name, f):
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        try:
            out = repr(f()).replace("\n", ";")
        except Exception as e:
            out = "!! %s: %s" % (type(e).__name__, e)
    print(name, out)
    for w in ws:
        print("  warning", w.category.__name__, w.message)


def shifted(x):
    return x - .375


# ---------------------------------------------------------------- the iterates
show("line", lambda: brentq(shifted, 0, 1, full_output=True))
show("line-brenth", lambda: brenth(shifted, 0, 1, full_output=True))
R = random.Random(5)
for k in range(250):
    c = [R.uniform(-3, 3) * 10 ** R.randint(-3, 3) for _ in range(R.randint(2, 6))]
    kind, scale = R.randrange(5), float("1e%d" % R.choice([0, 0, 0, -200, 200, -9, 9]))

    def f(x):
        # (+, -, * and / only, which are the same everywhere)
        if kind == 4:
            return scale * (-1.0 if x < c[0] else 2.0)
        v = 0.0
        for a in c:
            v = v * x + a
        if kind == 1:
            v = v / (1 + x * x)
        if kind == 2:
            v = v * v * v
        if kind == 3:
            v = v if v > 0 else 1e-3 * v
        return v * scale
    a, b = R.uniform(-10, 10), R.uniform(-10, 10)
    if R.random() < .3:
        a, b = float(int(a)), float(int(b))
    kw = dict(xtol=float("1e%d" % R.randint(-14, -1)), rtol=float("1e%d" % R.randint(-15, -2)), maxiter=R.choice([100, 100, 5, 1]))
    for solver in (brentq, brenth, bisect, ridder):
        lo, hi = (abs(a), abs(b)) if solver is ridder else (a, b)
        trace = []

        def g(x):
            trace.append(x)
            return f(x)
        try:
            x, r = solver(g, lo, hi, full_output=True, disp=False, **kw)
            print(k, solver.__name__, x, r.iterations, r.function_calls, r.flag, trace)
        except ValueError as e:
            print(k, solver.__name__, e)

# ---------------------------------------------------------------- xtol, rtol and the ends as doubles
for name, v in (("128", np.complex128(1e-5 + 1j)), ("64", np.complex64(1e-5)), ("0", np.complex128(0)), ("0-above", np.complex128(1j)),
                ("0-below", np.complex128(-1j)), ("negative", np.complex128(-1 + 1j)), ("small", np.complex128(1e-17)),
                ("eps", np.complex128(4 * np.finfo(float).eps)), ("eps-below", np.complex128(complex(4 * np.finfo(float).eps, -1))),
                ("nan", np.complex128(complex(np.nan, 1))), ("nan-im", np.complex128(complex(1e-5, np.nan))),
                ("0d", np.array(1e-5 + 1j)), ("1d", np.array([1e-5 + 0j])), ("real-0d", np.array(1e-5)), ("real-1d", np.array([1e-5])),
                ("float32", np.float32(1e-5)), ("fraction", Fraction(1, 1000)), ("inf", np.inf), ("nan-real", np.nan), ("negative-real", -1.0),
                ("0-real", 0)):
    show("xtol-" + name, lambda: brentq(shifted, 0, 1, xtol=v))
    show("rtol-" + name, lambda: brentq(shifted, 0, 1, rtol=v))
    show("a-" + name, lambda: bisect(shifted, v, 1))
    show("b-" + name, lambda: ridder(shifted, 0, v))
# (NumPy orders a NaN imaginary part differently in a complex128 scalar, a complex64 one, an array and a Python complex)
for t in (np.complex128, np.complex64, np.array, lambda v: np.array([v]), complex):
    for re in (-1, 0, 1e-17, 2 ** -50, 1e-5, np.nan):
        show("xtol-nan-im", lambda: brentq(shifted, 0, 1, xtol=t(complex(re, np.nan))))
        show("rtol-nan-im", lambda: brentq(shifted, 0, 1, rtol=t(complex(re, np.nan))))


class Number:
    def __init__(self, v):
        self.v = v

    def __float__(self):
        if isinstance(self.v, type):
            raise self.v("no")
        return float(self.v)

    def __index__(self):
        if isinstance(self.v, type):
            raise self.v("no")
        return self.v


for name, v in (("complex", 1e-5 + 1j), ("complex-negative", -1 + 1j), ("list", [1e-5]), ("list-2", [1e-5, 1]), ("list-small", [0.0]),
                ("complex-2", np.array([1j, 1])), ("large", 10 ** 400), ("negative-large", -10 ** 400), ("true", True)):
    show("rtol-" + name, lambda: brentq(shifted, 0, 1, rtol=v))
for name, v in (("bytearray", bytearray(b"1")), ("memoryview", memoryview(b"1")), ("KeyError", Number(KeyError)), ("ValueError", Number(ValueError)),
                ("object", Number(1)), ("large", 10 ** 400)):
    show("b-" + name, lambda: bisect(shifted, 0, v))
for name, v in (("0", Number(0)), ("1", Number(1)), ("KeyError", Number(KeyError)), ("ValueError", Number(ValueError))):
    show("disp-index-" + name, lambda: brentq(shifted, -1, 1.5, maxiter=0, disp=v))
    show("disp-fails-index-" + name, lambda: bisect(shifted, -1, 1.5, maxiter=1, disp=v))
show("xtol-python-complex", lambda: brentq(shifted, 0, 1, xtol=1e-5 + 1j))

# ---------------------------------------------------------------- full_output, disp and maxiter as 32-bit ints
for name, v in (("2^31", 2 ** 31), ("2^31-1", 2 ** 31 - 1), ("-2^31", -2 ** 31), ("-2^31-1", -2 ** 31 - 1), ("2^63", 2 ** 63), ("2^70", 2 ** 70),
                ("int64", np.int64(2 ** 31)), ("uint64", np.uint64(1)), ("0d", np.array(1)), ("-1", -1), ("0", 0), ("float", 1.0),
                ("none", None), ("str", "a")):
    for solver in (brentq, brenth, bisect, ridder):
        show("full_output-%s-%s" % (name, solver.__name__), lambda: solver(shifted, 0, 1, full_output=v))
    show("disp-" + name, lambda: brentq(shifted, 0, 1, disp=v))
    show("disp-fails-" + name, lambda: bisect(lambda x: x - .3, 0, 1, maxiter=2, disp=v))
    show("maxiter-" + name, lambda: brentq(shifted, 0, 1, maxiter=v))
# (which error comes first)
show("order-xtol", lambda: brentq(shifted, 0, 1, xtol=-1, full_output=2 ** 31))
show("order-maxiter-xtol", lambda: brentq(shifted, 0, 1, xtol=-1, maxiter=1.5))
show("order-maxiter-disp", lambda: brentq(shifted, 0, 1, maxiter=-1, disp=2 ** 31))
show("order-maxiter-end", lambda: brentq(shifted, "a", 1, maxiter=-1))
show("order-complex-disp", lambda: brentq(shifted, np.complex128(0), 1, disp=2 ** 31))
show("order-signs-disp", lambda: brentq(shifted, 2, 3, disp=2 ** 31))

# ---------------------------------------------------------------- what C reads as a double: the type's __float__ or __index__
FLOAT = {"__float__": lambda self: 1.0}
kinds = [type("%s_f" % t.__name__, (t,), FLOAT)(v) for t, v in (
    (bytearray, b"1"), (float, 1), (str, "0"), (list, []), (complex, 2), (int, 1))]
kinds += [type("float_0", (float,), {"__float__": lambda self: 0.0})(1), type("bytearray_i", (bytearray,), {"__index__": lambda self: 1})(b"1"),
          type("none_f", (), {"__float__": None})(), type("int_f", (), {"__float__": lambda self: 1})(), type("both", (), {
              "__float__": lambda self: 1.0, "__index__": lambda self: 0})()]
attribute = type("Plain", (), {})()
attribute.__float__ = lambda: 1.0
kinds += [attribute, "1", b"1", bytearray(b"1"), bytearray(b"\0"), bytearray(), memoryview(b"1"), array("B", [49]), array("d", [1.0]), deque([1.0]), range(1),
          range(1, 2), range(2), [], (), [1.0], [[1.0]], [1j], {}, {1}, None, 1 + 0j, len, float, Fraction(10 ** 400), 10 ** 400, np.array([]),
          np.array("1"), np.array(b"1"), np.array("x"), np.array(["1"]), np.str_("1"), np.array(Fraction(1)), np.array(None),
          np.array(1 + 0j), np.array([1.0]), np.True_]
for k, v in enumerate(kinds):
    show("b-kind-%d" % k, lambda: bisect(shifted, 0, v))
    # (what cannot be compared with a float has NumPy's words for it, not always the same)
    if not isinstance(v, (str, bytes, dict, set, type(None), type, type(len), np.str_)) and not (
            isinstance(v, np.ndarray) and v.dtype.kind in "USO") and not type(v).__mro__[1:] == (object,):
        show("rtol-kind-%d" % k, lambda: bisect(shifted, 0, 1, rtol=v))
show("value-float-subclass", lambda: bisect(lambda x: kinds[6] if x else -1.0, 0, 1))
show("value-bytearray", lambda: bisect(lambda x: kinds[0] if x else -1.0, 0, 1))
show("value-complex-subclass", lambda: bisect(lambda x: kinds[4] if x else -1.0, 0, 1))
with warnings.catch_warnings():
    warnings.simplefilter("error", RuntimeWarning)
    try:
        print(bisect(shifted, 0, 1, rtol=np.complex64(complex(2 ** -50, np.nan))))
    except RuntimeWarning as e:
        print("RuntimeWarning", e)


# (full_output's int says what C returns, its truth what is made of that)
class Full:
    def __init__(self, v, true):
        self.v, self.true = v, true

    def __index__(self):
        return self.v

    def __bool__(self):
        return self.true


for v in (0, 1, 2):
    for true in (True, False):
        for solver in (brentq, brenth, bisect, ridder):
            show("full_output-%d-%s-%s" % (v, true, solver.__name__), lambda: solver(lambda x: x - .5, 0, 1, full_output=Full(v, true)))
        show("full_output-fails-%d-%s" % (v, true), lambda: bisect(shifted, 0, 1.1, maxiter=2, disp=False, full_output=Full(v, true)))
show("full_output-fails-disp", lambda: bisect(shifted, 0, 1.1, maxiter=2, full_output=Full(0, True)))

# ---------------------------------------------------------------- ridder's first step, with a wide tolerance
for lo, hi in ((0, 1), (1, 0)):
    for rtol in (.01, .1, .5):
        show("ridder-first", lambda: ridder(lambda x: x - .01, lo, hi, rtol=rtol, maxiter=1, disp=False, full_output=True))
