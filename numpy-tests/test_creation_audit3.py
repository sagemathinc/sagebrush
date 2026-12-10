# Creation functions on edge inputs: arange over exact (object) operands, linspace's retstep with an endpoint read
# twice, falsy dtypes, tri with NumPy-integer sizes, geomspace in float32, full's sequence and object fills,
# linspace past uint64, logspace with an object base; each with controls.
import warnings
from decimal import Decimal
from fractions import Fraction

import numpy as np


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            if isinstance(r, tuple):
                print(label, [(repr(x), type(x).__name__) for x in r])
            else:
                print(label, repr(r), getattr(r, "dtype", None), getattr(r, "shape", None))
        except Exception as e:
            print(label, "raises", type(e).__name__, e)
        for x in w:
            print("   warning", x.category.__name__, x.message)


# arange: the length from the operands' own arithmetic; an object result unless a dtype is given
show("arange Fraction", lambda: np.arange(Fraction(1, 10), Fraction(4, 10), Fraction(1, 10)))
show("arange Fraction float", lambda: np.arange(Fraction(1, 10), Fraction(4, 10), Fraction(1, 10), dtype=float))
show("arange Decimal float", lambda: np.arange(Decimal("0.1"), Decimal("0.4"), Decimal("0.1"), dtype=float))
show("arange Decimal", lambda: np.arange(Decimal("0.1"), Decimal("0.4"), Decimal("0.1")))
show("arange Fraction int", lambda: np.arange(Fraction(1, 2), Fraction(9, 2), dtype=int))
show("arange Fraction uint8", lambda: np.arange(Fraction(1, 2), Fraction(9, 2), 1, np.uint8))
show("arange Fraction float32", lambda: np.arange(Fraction(1, 2), Fraction(9, 2), 1, np.float32))
show("arange Fraction complex", lambda: np.arange(Fraction(1, 2), Fraction(9, 2), 1, complex))
show("arange stop only", lambda: np.arange(Fraction(7, 2)))
show("arange mixed", lambda: np.arange(0, Fraction(1, 2), 0.1))
show("arange empty", lambda: np.arange(Fraction(1), Fraction(0)))
show("arange tiny step", lambda: np.arange(Fraction(0), Fraction(1), Fraction(10 ** 400)))
show("arange zero step", lambda: np.arange(Fraction(1), Fraction(2), Fraction(0)))
show("arange bool 3", lambda: np.arange(Fraction(0), Fraction(3), 1, bool))
show("arange bool 2", lambda: np.arange(Fraction(0), Fraction(2), 1, bool))
show("arange too long", lambda: np.arange(Fraction(0), Fraction(10 ** 19)))
show("arange nan", lambda: np.arange(Decimal(0), Decimal("NaN")))
show("arange float control", lambda: np.arange(0.1, 0.4, 0.1))
show("arange int control", lambda: np.arange(1, 10, 3))

log = []


class Num:
    """a number that records each operation arange performs on it"""

    def __init__(self, v):
        self.v = v

    def __repr__(self):
        return "Num(%r)" % (self.v,)

    @staticmethod
    def _v(o):
        return o.v if isinstance(o, Num) else o

    def __sub__(self, o):
        log.append(("sub", self.v, self._v(o)))
        return Num(self.v - self._v(o))

    def __rsub__(self, o):
        log.append(("rsub", self.v, self._v(o)))
        return Num(self._v(o) - self.v)

    def __add__(self, o):
        log.append(("add", self.v, self._v(o)))
        return Num(self.v + self._v(o))

    def __truediv__(self, o):
        log.append(("div", self.v, self._v(o)))
        return Num(self.v / self._v(o))

    def __eq__(self, o):
        log.append(("eq", self.v, self._v(o)))
        return self.v == self._v(o)

    def __ne__(self, o):
        log.append(("ne", self.v, self._v(o)))
        return self.v != self._v(o)

    def __float__(self):
        log.append(("float", self.v))
        return float(self.v)


for args in [(Num(1), Num(9), Num(2)), (Num(1), Num(9), Num(2), float), (Num(5),), (Num(5), 1)]:
    show("arange Num", lambda: np.arange(*args))
    print("   ops", log)
    log.clear()


# linspace's retstep: endpoint read twice (for div and the end point); the step a float64, nan for div <= 0
class Once:
    def __init__(self):
        self.calls = 0

    def __bool__(self):
        self.calls += 1
        return self.calls == 1


e = Once()
show("linspace once", lambda: np.linspace(0, 4, 3, endpoint=e, retstep=True))
print("   calls", e.calls)
show("linspace retstep", lambda: np.linspace(0, 1, 7, endpoint=False, retstep=True))
show("linspace retstep int", lambda: np.linspace(1, 2, 5, dtype=int, retstep=True))
show("linspace retstep tiny", lambda: np.linspace(0, 1e-320, 3, retstep=True))
show("linspace retstep 1", lambda: np.linspace(0, 4, 1, retstep=True))
show("linspace retstep 0", lambda: np.linspace(0, 4, 0, endpoint=False, retstep=True))

# a falsy dtype is a dtype, not the default
show("logspace dtype ''", lambda: np.logspace(0, 1, 2, dtype=""))
show("identity dtype ''", lambda: np.identity(2, dtype=""))
show("identity int", lambda: np.identity(2, dtype=int))
show("logspace control", lambda: np.logspace(0, 3, 4))
show("logspace float32", lambda: np.logspace(0, 3, 4, base=2, dtype=np.float32))
show("logspace int", lambda: np.logspace(0, 2, 3, base=2, dtype=int))
show("logspace complex base", lambda: np.logspace(0, 1, 2, base=2j))

# tri: NumPy integer sizes are Python ints, so M - k never wraps
show("tri int8", lambda: np.tri(1, np.int8(1), -127))
show("tri int8 wide", lambda: np.tri(np.int8(3), np.int8(100), 100).sum())
show("tri control", lambda: np.tri(1, 1, -127))
show("tri uint64", lambda: np.tri(np.uint64(2), np.uint64(3), np.int64(0)))
show("tri int", lambda: np.tri(3, 4, 1, dtype=int))
show("tri float", lambda: np.tri(2.0, 3))
show("tri empty", lambda: np.tri(0))
show("tri tall", lambda: np.tri(200, 3, -150).sum())
show("tri huge k", lambda: np.tri(2, 2, 2 ** 40))
show("tril", lambda: np.tril(np.ones((3, 3)), -1))

# geomspace in its result type: a float32 sample overflows with power's warning
x = np.float32(3.4028234663852886e38)
show("geomspace float32 max", lambda: np.geomspace(x, x, 3, dtype=np.float32))
show("geomspace control", lambda: np.geomspace(1, 1000, 4))
show("geomspace no end", lambda: np.geomspace(1, 256, 9, endpoint=False))
show("geomspace negative", lambda: np.geomspace(-1000, -1, 4))
show("geomspace int", lambda: np.geomspace(1, 1000, 4, dtype=int))
show("geomspace float32 in", lambda: np.geomspace(np.float32(1), np.float32(1000), 4))
show("geomspace float32 out", lambda: np.geomspace(1, 1000, 4, dtype=np.float32))
show("geomspace 0", lambda: np.geomspace(1, 2, 0))
show("geomspace 1", lambda: np.geomspace(1, 2, 1))
show("geomspace zero", lambda: np.geomspace(0, 2, 3))
show("geomspace arrays", lambda: np.geomspace([1, 10], [100, 1000], 3))
show("geomspace axis", lambda: np.geomspace([1, 10], [100, 1000], 3, axis=1))
show("geomspace wide", lambda: np.geomspace(1e-300, 1e300, 7))
show("geomspace subnormal", lambda: np.geomspace(1e-320, 1, 5))
show("geomspace values", lambda: np.geomspace(3, 7, 11).tolist())
show("geomspace negative num", lambda: np.geomspace(1, 1000, -1))

# full: a sequence cast as copyto casts it; an object fill into a string dtype is its str
show("full seq 2**63", lambda: np.full(1, [2 ** 63], dtype=np.int64))
show("full seq 2**64", lambda: np.full(1, [2 ** 64], dtype=np.int64))
show("full seq mixed", lambda: np.full(2, [2 ** 63, -1], dtype=np.int64))
show("full scalar 2**63", lambda: np.full(1, 2 ** 63, dtype=np.int64))
show("full seq float", lambda: np.full(2, [1.5], dtype=np.int64))
show("full seq control", lambda: np.full((2, 2), [1, 2], dtype=np.int64))
show("full None U4", lambda: np.full(1, None, dtype="U4"))
show("full Fraction U2", lambda: np.full(2, Fraction(1, 3), dtype="U2"))
show("full str U4", lambda: np.full(1, "ab", dtype="U4"))
show("full int U4", lambda: np.full(1, 3, dtype="U4"))

# linspace: a Python int endpoint past uint64 is an object NumPy's subtract refuses
show("linspace 2**64", lambda: np.linspace(0, 2 ** 64, 1))
show("linspace 2**64-1", lambda: np.linspace(0, 2 ** 64 - 1, 1))
show("linspace below int64", lambda: np.linspace(-2 ** 63 - 1, 0, 1))
show("linspace int64 min", lambda: np.linspace(-2 ** 63, 0, 2))

# logspace with an object base: NumPy's object power loop
show("logspace None empty", lambda: np.logspace(0, 1, 0, base=None))
show("logspace None", lambda: np.logspace(0, 1, 2, base=None))
