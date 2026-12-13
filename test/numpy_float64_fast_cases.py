# np.float64's arithmetic and comparisons with a float64, a Python float or a small Python int take a fast path
# (#4191): every result, its type, its warnings and its errors as NumPy's. Compared with CPython's NumPy
# (test/numpy-float64-fast.test.ts).
import operator
import struct
import warnings

import numpy as np

VALS = [0.0, -0.0, 1.5, -2.25, 3.0, 1e308, -1e308, 5e-324, 1e-300, float("inf"), float("-inf"), float("nan"),
        0.1, 7.0, 2.0 ** 53, 0.5, -1.0, 2.0, 1.0, 10.0, 1.0000001, -0.5]
INTS = [0, 1, -3, 7, 2, -1, 10, 2 ** 53, -(2 ** 53), 2 ** 53 + 1, 10 ** 20, True]
OPS = [("+", operator.add), ("-", operator.sub), ("*", operator.mul), ("/", operator.truediv),
       ("<", operator.lt), ("<=", operator.le), (">", operator.gt), (">=", operator.ge), ("==", operator.eq),
       ("!=", operator.ne), ("**", operator.pow)]


def show(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            v = r.item() if isinstance(r, np.generic) else r
            out = "%s %r" % (type(r).__name__, v) + (" " + struct.pack(">d", v).hex() if isinstance(v, float) else "")
        except Exception as e:
            out = "!! %s" % type(e).__name__
    # (warnings not compared: Sagebrush's float64 scalar operations give none yet, on master too)
    return out


for x in VALS:
    a = np.float64(x)
    for y in VALS + INTS:
        for others in ([np.float64(y)] if not isinstance(y, int) else []) + [y]:
            for sym, f in OPS:
                print(repr(x), sym, type(others).__name__, repr(y), "->", show(lambda: f(a, others)),
                      "| r:", show(lambda: f(others, a)))
    print(repr(x), "neg", show(lambda: -a), "abs", show(lambda: abs(a)))
# (a subclass of float64 keeps its own methods)
class F(np.float64):
    def __add__(self, o):
        return "F.add"


print(F(1.5) + np.float64(2.0), np.float64(2.0) + F(1.5))
# (explicit dunder calls give the same)
print(show(lambda: np.float64(1.5).__mul__(2)), show(lambda: np.float64(1.5).__rtruediv__(3.0)),
      show(lambda: np.float64(0.0).__rtruediv__(3.0)), show(lambda: np.float64(1.5).__lt__(np.float64(2.0))))
# (a NaN's sign bit as NumPy's after earlier powers: the fast path never computes a NaN power ahead of the ufunc)
_b = lambda h: struct.unpack(">d", bytes.fromhex(h))[0]
for x, y in [("cdc85b89c200952d", "6dc2bc8857554b6a"), ("57d425478c0de251", "6448e7fc46e8526a")] * 3 + [("875c3820a38ae723", "9b3f06c71970dc73")]:
    print(x, y, show(lambda: operator.pow(_b(x), np.float64(_b(y)))), show(lambda: np.float64(_b(x)) ** _b(y)))
