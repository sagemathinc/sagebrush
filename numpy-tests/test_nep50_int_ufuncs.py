# np.gcd, np.lcm and np.heaviside compute in the loop NumPy selects, a Python scalar weak (NEP 50): beside an array or
# NumPy scalar of its kind or a higher one it takes that operand's type, so an int32 array with a Python int is int32
# and a uint16 array with a Python int computes heaviside in float32; beside a lower kind (an int beside bools, a
# float beside ints) it is its default dtype. gcd and lcm compute in the integer type the operands promote to (none
# for bools, floats, or a uint64 with a signed int: NumPy's UFuncTypeError), their values wrapped to it; a Python
# int out of the loop's range is NumPy's OverflowError. heaviside's float16 loop (bools, 8-bit ints) isn't shown:
# Sagebrush has no float16 (#14616; found by the NumPy differential fuzzer, #14608).
import numpy as np
import warnings


def fmt(v):
    return "%.12g" % v if isinstance(v, float) else repr(v)


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        with np.errstate(all="ignore"):
            try:
                r = f()
                a = np.asarray(r)
                res = "%s %s %s" % (type(r).__name__, a.dtype, [fmt(v) for v in a.ravel().tolist()])
            except Exception as e:
                res = "%s: %s" % (type(e).__name__, e)
    print(label, "->", res, sorted(set(x.category.__name__ for x in w)))


INTS = ["int8", "uint8", "int16", "uint16", "int32", "uint32", "int64", "uint64"]

print("== the fuzzer's reproductions")
show("gcd(int32 [4], 6)", lambda: np.gcd(np.array([4], dtype=np.int32), 6))
show("lcm(int32 [4], 6)", lambda: np.lcm(np.array([4], dtype=np.int32), 6))
show("heaviside(uint16 [1], 0)", lambda: np.heaviside(np.array([1], dtype=np.uint16), 0))

print("== gcd and lcm with a Python int keep the array's or NumPy scalar's type")
for f in (np.gcd, np.lcm):
    for dt in INTS:
        a = np.array([4, 6, 0, 9], dt)
        s = np.dtype(dt).type(12)
        for yl, y in [("6", 6), ("0", 0), ("True", True), ("100", 100)]:
            show("%s(%s, %s)" % (f.__name__, dt, yl), lambda: f(a, y))
            show("%s(%s, %s) reversed" % (f.__name__, dt, yl), lambda: f(y, a))
            show("%s(%s scalar, %s)" % (f.__name__, dt, yl), lambda: f(s, y))
        show("%s(%s, 0-d int64)" % (f.__name__, dt), lambda: f(a, np.array(6)))
print("== gcd and lcm of NumPy types: their promotion")
for f in (np.gcd, np.lcm):
    for d1 in INTS + ["bool"]:
        for d2 in INTS + ["bool"]:
            show("%s(%s, %s)" % (f.__name__, d1, d2), lambda: f(np.array([4, 6], d1), np.array([6, 9], d2)).dtype)
print("== gcd and lcm: Python scalars alone, bools, floats")
for f in (np.gcd, np.lcm):
    for x, y in [(4, 6), (4, True), (True, True), (12, -18), (np.array([True]), 3), (np.array([True]), True),
                 (np.array([4.0]), 6), (np.array([4]), 2.5), (3, 2.5), (np.array([4], np.int8), 1j), ([4, 6], 3),
                 ([4, 6], [True, False]), (np.float32(4), 6)]:
        show("%s(%r, %r)" % (f.__name__, x, y), lambda: f(x, y))
print("== gcd and lcm: wrapped values and Python ints out of range")
for f in (np.gcd, np.lcm):
    for x, y in [(np.array([-128], np.int8), 0), (np.array([100], np.int8), 3), (np.array([-4], np.int8), 6),
                 (np.array([-128], np.int8), 3), (np.array([200], np.uint8), 3), (np.array([2 ** 40]), 3),
                 (np.array([4], np.int8), 300), (np.array([4], np.uint8), -1), (np.array([4], np.int16), 70000),
                 (np.array([4], np.uint32), 2 ** 32), (np.array([4], np.uint32), 2 ** 63), (np.array([4]), 2 ** 63),
                 (np.array([4], np.uint8), 2 ** 63), (np.array([4], np.uint64), -1), (np.array([4], np.uint64), 2 ** 64),
                 (3, 2 ** 63), (np.array([4], np.int8), -2 ** 63 - 1)]:
        show("%s(%r, %r)" % (f.__name__, x, y), lambda: f(x, y))
print("== heaviside with a Python scalar: the float loop the array's type selects")
for dt in ["int16", "uint16", "int32", "uint32", "int64", "uint64", "float32", "float64"]:
    a = np.array([-2, 0, 3], dt) if dt[0] != "u" else np.array([0, 3], dt)
    for yl, y in [("0", 0), ("1", 1), ("0.5", 0.5), ("True", True), ("70000", 70000), ("nan", np.nan)]:
        show("heaviside(%s, %s)" % (dt, yl), lambda: np.heaviside(a, y))
        show("heaviside(%s, %s) reversed" % (yl, dt), lambda: np.heaviside(y, a))
    show("heaviside(%s scalar, 0.5)" % dt, lambda: np.heaviside(np.dtype(dt).type(0), 0.5))
print("== heaviside of NumPy types")
for d1 in ["int16", "uint16", "int32", "int64", "uint64", "float32", "float64"]:
    for d2 in ["bool", "int8", "uint8", "int16", "uint16", "int32", "int64", "float32", "float64"]:
        show("heaviside(%s, %s)" % (d1, d2), lambda: np.heaviside(np.array([0, 1], d1), np.array([5, 5], d2)))
print("== heaviside: bools or ints beside a Python int or float are float64; NaN, scalars, errors")
for x, y in [(np.array([True, False]), 3), (np.array([True, False]), 2.5), (np.array([-1, 0], np.int8), 2.5),
             (np.array([0, 1], np.uint8), 0.5), (2, 0.5), (0, 3), (0.0, 0.5), (np.array(0.0, np.float32), 0.5),
             (np.array([np.nan, -np.inf, np.inf, -0.0]), 0.5), (np.array([1.0, 0.0]), np.nan),
             (np.array([1j]), 1), (1j, 0.5), (np.array([1.0]), 1j), (np.array([1.0, 2.0, 3.0]), np.array([1.0, 2.0])),
             (np.array([1.0]), 10 ** 400), ([[-1.0], [0.0]], [0.25, 0.75])]:
    show("heaviside(%r, %r)" % (x, y), lambda: np.heaviside(x, y))
from enum import IntEnum


class Factor(IntEnum):
    SEVEN = 7


class I(int):
    pass


class F(float):
    pass


class Reading:
    """an array-like whose every conversion reads the next value: converted once, it is the first"""
    def __init__(self, values):
        self.values = iter(values)

    def __array__(self, dtype=None, copy=None):
        return np.array([next(self.values)], dtype=dtype)


print("== a subclass of int or float (an IntEnum) is strong, an int64 or float64, not weak")
for f in (np.gcd, np.lcm):
    show("%s(int8 [100], Factor.SEVEN)" % f.__name__, lambda: f(np.array([100], np.int8), Factor.SEVEN))
    show("%s(Factor.SEVEN, int8 [100])" % f.__name__, lambda: f(Factor.SEVEN, np.array([100], np.int8)))
    show("%s(int8 [100], I(300))" % f.__name__, lambda: f(np.array([100], np.int8), I(300)))
    show("%s(uint16 [12], I(18))" % f.__name__, lambda: f(np.array([12], np.uint16), I(18)))
    show("%s(I(4), I(6))" % f.__name__, lambda: f(I(4), I(6)))
    show("%s(I(4), 6)" % f.__name__, lambda: f(I(4), 6))
    show("%s(Reading, 4)" % f.__name__, lambda: f(Reading([12, 18]), 4))
show("heaviside(F(1e-50), float32 [0.5])", lambda: np.heaviside(F(1e-50), np.array([0.5], np.float32)))
show("heaviside(float32 [0], F(0.1))", lambda: np.heaviside(np.array([0.0], np.float32), F(0.1)))
show("heaviside(uint16 [0], I(1))", lambda: np.heaviside(np.array([0], np.uint16), I(1)))
show("heaviside(uint16 [0], Factor.SEVEN)", lambda: np.heaviside(np.array([0], np.uint16), Factor.SEVEN))
show("heaviside(Reading, 2.)", lambda: np.heaviside(Reading([0.0, 1.0]), 2.0))
print("== heaviside: a Python int past 2**53 goes to the float loop as float() converts it, not through int64")
for x, y in [(np.array([0.0]), 2 ** 53 + 1), (2 ** 53 + 1, np.array([0.0])), (np.array([0.0], np.float32), 2 ** 60 + 2 ** 36 + 1),
             (np.array([0.0]), -2 ** 63 - 1), (2 ** 53 + 1, 2 ** 64), (np.array([0.0]), 2 ** 1024),
             (np.array([0], np.uint16), 2 ** 64)]:
    show("heaviside(%r, %r)" % (x, y), lambda: np.heaviside(x, y))
print("== heaviside: NaN where x1 is NaN, of no sign (a -NaN x1's sign isn't kept); x2's sign is")
nn = -np.nan
for x, y in [(np.array([nn]), np.nan), (np.array([nn]), 0.5), (np.array([nn], np.float32), 0.5), (nn, 0.5),
             (np.array([0.0]), nn), (np.array([-0.0]), np.array([nn])), (np.array([0.0, nn, np.nan]), np.array([nn, nn, nn]))]:
    show("signbit(heaviside(%r, %r))" % (x, y), lambda: np.signbit(np.heaviside(x, y)))
print("== heaviside: a Python float past float32's range into the float32 loop: NumPy's overflow in cast, under np.errstate")
for mode in ("raise", "warn", "ignore"):
    for x, y in [(np.array([0], np.float32), 1e40), (-1e40, np.array([0], np.float32)), (np.array([0], np.float32), np.inf),
                 (np.array([0], np.float32), 3.4028235677973366e38), (np.array([0], np.float32), 3.4028235e38 * 1.0000000001),
                 (np.array([0], np.float32), 2 ** 200), (np.array([0], np.int16), 1e40), (np.array([0], np.float32), -np.inf)]:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            with np.errstate(over=mode):
                try:
                    r = np.heaviside(x, y)
                    res = "%s %s" % (r.dtype, r.tolist())
                except Exception as e:
                    res = "%s: %s" % (type(e).__name__, e)
        print("heaviside(%r, %r) over=%s ->" % (x, y, mode), res, [str(m.message) for m in w])
