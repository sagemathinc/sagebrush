"""A Python float, complex or bool compared with a NumPy integer or bool scalar, as doubles, the integers past 2**53 too;
the scalar types called with a range or an array's .flat; divmod with an operand that refuses ufuncs; a 0-d array in place
with an operand whose result can't be cast back; a bytearray compared with an array's bytes."""
import array
import math
import warnings

import numpy as np

warnings.simplefilter("ignore")


def show(label, f):
    try:
        r = f()
        print(label, type(r).__name__, repr(r).replace("\n", ""))
    except Exception as e:
        # (UFuncTypeError is a TypeError)
        print(label, "TypeError" if isinstance(e, TypeError) else type(e).__name__)


ns, u, a = np.int64(1700000000000000001), np.uint64(2**64 - 1), np.array([1.0, 2.0])
m = np.array([1, 2], np.uint8)
grid = np.array([[1, 2], [3, 4]], np.uint8)
OPS = ("==", "!=", "<", "<=", ">", ">=")
for x in ("ns", "u", "np.int64(3)", "np.uint8(3)", "np.bool_(True)", "np.int64(2**53+1)", "np.int64(0)"):
    for v in ("0.0", "1.5", "3.0", "True", "False", "1j", "3+0j", "3+1j", "complex('nan')", "complex(3,math.nan)",
              "complex(2,math.nan)", "math.nan", "math.inf", "1.7e18", "2.0**64", "2.0**53", "-0.0"):
        for o in OPS:
            for s in ("%s %s %s" % (v, o, x), "%s %s %s" % (x, o, v)):
                show(s, lambda: eval(s))
    for s in ("sorted([%s, 1.5])", "(1.5,) == (%s,)", "1 if 0.5 < %s else 0", "min(%s, 1.5)", "2.5 in [%s]"):
        show(s % x, lambda: eval(s % x))


class Refuses(list):
    __array_ufunc__ = None


class Declines(list):
    def __array_ufunc__(self, *args, **kw):
        return NotImplemented


for s in ("np.bool_(a.flat)", "np.float64(a.flat)", "np.float32(a.flat)", "np.float64(a[:1].flat)", "np.bool_([1,0])",
          "np.bool_([])", "np.bool_(np.array(0))", "np.bool_('')", "np.bool_(None)", "np.bool_(np.array([]).flat)",
          "np.float64(range(3))", "np.float32(range(3))", "np.complex64(a.flat)", "np.complex64(range(3))", "np.bool_(range(3))",
          "divmod(Refuses([1,2]), np.array([3,4]))", "divmod(Declines([1,2]), np.array([3,4]))",
          "divmod(np.array([3,4]), Refuses([1,2]))", "divmod(np.array([3,4]), Declines([1,2]))", "divmod([7,9], np.array([3,4]))",
          "bytearray(b'\\1\\2') == m", "bytearray(b'\\1\\2') != m", "bytearray(b'\\1\\3') == m", "bytearray() == np.array([2,3])",
          "bytearray(16) == np.zeros(2)", "bytearray(b'\\1\\2\\3\\4') == grid", "m == bytearray(b'\\1\\3')", "b'ab' == m"):
    show(s, lambda: eval(s))


class Reflected:
    def __rand__(self, o):
        return "rand"

    def __radd__(self, o):
        return "radd"


def inplace(op, v, dtype):
    x = np.array(3, dtype)
    y = x
    if op == "*":
        x *= v
    elif op == "+":
        x += v
    else:
        x &= v
    return x is y, x


for v in ("ab", b"ab", Reflected(), 2):
    for op in "*+&":
        for dtype in (float, int):
            show("0-d %s= %s %s" % (op, type(v).__name__, dtype.__name__), lambda: inplace(op, v, dtype))

# dict keys and set elements: CPython compares the full hashes first, so a float (or complex) and an integer that
# compare equal as doubles are two keys unless they are the same number
for n in (1234567890123456789, 2**53 + 1, 2**53, 2**60, 5):
    for dtype in (np.int64, np.uint64):
        for kind in (float, complex, int):
            c, x = dtype(n), kind(n)
            for a, b in ((c, x), (x, c), ((c,), (x,)), (frozenset([x]), frozenset([c]))):
                show("keys %s %s %s" % (n, dtype.__name__, kind.__name__), lambda: (
                    {a: 1}.get(b), b in {a}, len(dict.fromkeys([a, b])), len({a} - {b}), len({a} & {b}), {a} == {b},
                    {a: 1} == {b: 1}, {a: 1}.pop(b, 3), hash(a) == hash(b)))

# a scalar's reductions with a 0-d integer array as the axis
axis = np.array([0, 0])[1, ...]
for dtype in (np.float64, np.int8, np.bool_, np.complex64):
    for method in ("sum", "prod", "max", "min", "any", "all", "argmax", "argmin", "mean"):
        show("%s.%s 0-d axis" % (dtype.__name__, method), lambda: (
            getattr(dtype(1), method)(axis=axis), getattr(dtype(1), method)(axis)))

# a float scalar type called on a sequence gives an array of its own; a bytearray subclass keeps the comparison
for dtype in (np.float64, np.float32):
    r = dtype([1.0, 2.0])
    print(dtype.__name__, r, r.base is None, r.flags.owndata)


class Buffer(bytearray):
    pass


for b in (b"ab", b"\x01\x02", b"\x01\x02\x03"):
    print(b, Buffer(b) == np.array([1, 2], np.uint8), Buffer(b) != np.array([1, 2], np.uint8), Buffer(b) != np.array([1, 2]))
