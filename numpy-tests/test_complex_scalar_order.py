"""<, <=, > and >= of NumPy's complex scalars, with NaN parts, as their scalar math: by the real part, then the imaginary
part, a NaN mattering only where it is compared. np.less, the arrays, a 0-d array, np.bool_'s own operators and a
complex64 with a float64 or an int64 go by the ufunc, which says False for any NaN (and warns of one it compares)."""
import itertools
import operator
import warnings
from enum import IntEnum

import numpy as np

nan, inf = float("nan"), float("inf")
OPS = [operator.lt, operator.le, operator.gt, operator.ge, operator.eq, operator.ne]
PARTS = [0.0, 1.0, -1.0, nan, inf]
VALUES = [complex(a, b) for a in PARTS for b in PARTS]
SIDES = [("complex128", np.complex128), ("complex64", np.complex64), ("complex", complex), ("float64", lambda z: np.float64(z.real)),
         ("float32", lambda z: np.float32(z.real)), ("int64", lambda z: np.int64(1)), ("int8", lambda z: np.int8(1)), ("float", lambda z: z.real),
         ("int", lambda z: 1), ("0-d array", np.array), ("bool_", lambda z: np.bool_(True)), ("bool", lambda z: True)]


def answer(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            r = f"{type(r).__name__} {r}"
        except Exception as e:
            r = f"{type(e).__name__}: {e}"
        return r + "".join(f" [{x.message}]" for x in w)


print("== every pair")
warnings.simplefilter("ignore")
for (n, f), (m, g) in itertools.product(SIDES, SIDES):
    if "complex128" in (n, m) or "complex64" in (n, m):
        for o in OPS:
            print(n, o.__name__, m, "".join(str(int(o(f(x), g(y)))) for x in VALUES for y in VALUES))

print("== the ufuncs and arrays")
a = np.array(VALUES)
for u in (np.less, np.less_equal, np.greater, np.greater_equal):
    print(u.__name__, "".join(str(int(v)) for v in u.outer(a, a).ravel()), answer(lambda: u(np.complex128(0), complex(1, nan))))
print(a < np.complex128(1), np.complex128(1) > a)

print("== elements, results and other operands")
s = np.array([1 + 1j, 0, complex(1, nan)], dtype=np.complex64)
d = s.astype(complex)
ITEMS = [("z", np.complex128(0)), ("zn", np.complex128(complex(1, nan))), ("d[2]", d[2]), ("s[2]", s[2]), ("s[2]*s[0]", s[2] * s[0]),
         ("d.sum()", d.sum()), ("s[1]+s[1]", s[1] + s[1]), ("s[:2].sum()", s[:2].sum()), ("c64(.1)", np.complex64(.1)), ("c128(.1)", np.complex128(.1)),
         ("array[()]", np.array(3 + 1j)[()])]
OTHERS = [("0-d", np.array(complex(1, nan))), ("d", d), (".1", .1), ("2**70", 2**70), ("-2**70", -2**70), ("float64 nan", np.float64(nan)),
          ("float32", np.float32(.1)), ("uint8", np.uint8(3)), ("'a'", "a"), ("None", None), ("[1, 2]", [1, 2]), ("True", True), ("abs", np.abs(s[0])),
          ("int64 2**62+1", np.int64(2**62 + 1))]
for n, x in ITEMS:
    for m, y in ITEMS + OTHERS:
        print(n, m, "|", *(answer(lambda: o(x, y)) for o in OPS[:4]), "|", *(answer(lambda: o(y, x)) for o in OPS[:4]))

print("== errstate, sorted, max")
with np.errstate(all="raise"):
    print(answer(lambda: np.complex128(nan) < np.complex128(1)), answer(lambda: np.complex64(complex(1, nan)) < 1), answer(lambda: np.less(np.complex128(nan), 1)))
print(np.complex128(0).__lt__(complex(1, nan)), sorted([np.complex128(complex(2, nan)), np.complex128(1), np.complex64(3)]),
      max(np.complex128(0), np.complex128(complex(1, nan))))

print("== classes made from numbers, and a complex64's overflow")


class Whole(IntEnum):
    ONE = 1


class I(int):
    pass


class F(float):
    pass


class C(complex):
    pass


class Z(np.complex128):
    def __complex__(self):
        return -1 + 0j


class S(np.complex64):
    pass


LEFT = [np.complex128(0), np.complex128(complex(2, nan)), np.complex64(0), np.complex64(complex(2, nan)), Z(3), Z(complex(1, nan)), S(1), S(complex(3, nan))]
RIGHT = LEFT + [Whole.ONE, I(1), F(1.5), C(1, nan), C(2), 1, True, complex(1, nan), 1e40, -1e40, 1e-40, complex(1e40, nan), complex(0, 1e40), 10**30, inf, 3.4028235677973366e+38, 2.0**-150]
for mode in ("warn", "raise"):
    with np.errstate(all=mode):
        for i, x in enumerate(LEFT):
            for j, y in enumerate(RIGHT):
                print(mode, type(x).__name__, i, type(y).__name__, j, *(answer(lambda: o(a, b)) for o in (operator.lt, operator.ge) for a, b in ((x, y), (y, x))), sep=" | ")
