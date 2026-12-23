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


# linspace's retstep: endpoint read twice (for div and the end point); the step a float64 here, nan for div <= 0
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

# review round 1: full of a range is its items, a dict is an object; an object in a sequence into int64 is int()'d
show("full range U4", lambda: np.full(3, range(3), dtype="U4"))
show("full dict U8", lambda: np.full(2, {1: 2}, dtype="U8"))
show("full set U8", lambda: np.full(2, {1, 2}, dtype="U8"))
show("full Decimal U4", lambda: np.full(2, Decimal("1.5"), dtype="U4"))
show("full seq 2**63 Fraction", lambda: np.full(2, [2 ** 63, Fraction(3, 2)], dtype=np.int64))
show("full seq below int64 Fraction", lambda: np.full(2, [-2 ** 63 - 1, Fraction(1)], dtype=np.int64))
show("full seq Fractions", lambda: np.full(2, [Fraction(7, 2), Fraction(-7, 2)], dtype=np.int64))
show("full seq int wraps", lambda: np.full(2, [2 ** 63, 1], dtype=np.int64))
# merge with order='F' full: a list fill holding an object item is an object array first, as NumPy discovers it
show("full seq 2**63 Fraction F", lambda: np.full((2, 2), [2 ** 63, Fraction(3, 2)], dtype=np.int64, order="F"))
show("full seq int Fraction", lambda: np.full(2, [1, Fraction(3, 2)], dtype=np.int64))
show("full seq Fraction float", lambda: np.full(2, [Fraction(7, 2)], dtype=np.float64))
show("full seq None float", lambda: np.full(2, [None, 1.5], dtype=np.float64))


def rec_list():
    r = []
    r.append(r)
    return r


show("full seq self int", lambda: np.full(1, rec_list(), dtype=np.int64))
show("full seq self float F", lambda: np.full((1, 1), rec_list(), dtype=np.float64, order="F"))
show("full seq nested Fraction F", lambda: np.full((2, 2), [[Fraction(1, 2)], [3]], dtype=np.float64, order="F"))


# into object a list fill's Decimals and Fractions stay themselves, into a string dtype each is its str (NumPy's
# discovery makes the list an object array first); a plain number list into object is its discovered array's items
def show_items(label, f):
    try:
        r = f()
        print(label, r.dtype, r.shape, r.flags.f_contiguous,
              [(type(x).__name__, x) for x in r.ravel().tolist()] if r.dtype == object else r.tolist())
    except Exception as e:
        print(label, "raises", type(e).__name__, e)


D1, D2, F1, F2 = Decimal("0.10"), Decimal("0.20"), Fraction(1, 3), Fraction(2, 3)
for o in ("C", "F"):
    show_items("full dec obj " + o, lambda: np.full((2, 2), [D1, D2], dtype=object, order=o))
    show_items("full frac obj " + o, lambda: np.full((2, 2), [F1, F2], dtype=object, order=o))
    show_items("full frac U4 " + o, lambda: np.full((2, 2), [F1, F2], dtype="U4", order=o))
    show_items("full frac rev U4 " + o, lambda: np.full((2, 2), [F2, F1], dtype="U4", order=o))
show_items("full dec sum", lambda: np.array([sum(np.full(2, [D1, D2], dtype=object).tolist())], dtype=object))
show_items("full dec int obj", lambda: np.full(2, [D1, 1], dtype=object))
show_items("full int dec obj", lambda: np.full(2, [1, D1], dtype=object))
show_items("full int float obj", lambda: np.full(2, [1, 2.5], dtype=object))
show_items("full int frac U8", lambda: np.full(2, [1, F1], dtype="U8"))
show_items("full frac int U8", lambda: np.full(2, [F1, 1], dtype="U8"))
show_items("full float frac U8", lambda: np.full(2, [0.5, F1], dtype="U8"))
show_items("full none frac U8", lambda: np.full(2, [None, F1], dtype="U8"))
show_items("full str frac U8", lambda: np.full(2, ["ab", F1], dtype="U8"))
show_items("full frac str U8", lambda: np.full(2, [F1, "ab"], dtype="U8"))
show_items("full str frac obj", lambda: np.full(2, ["ab", F1], dtype=object))
show_items("full nested frac obj", lambda: np.full((2, 2), [[F1, 2]], dtype=object))
show_items("full nested frac U8", lambda: np.full((2, 2), [[F1], [2]], dtype="U8"))
show_items("full nested dec F obj", lambda: np.full((2, 2), [[D1], [1]], dtype=object, order="F"))
show_items("full ragged frac obj", lambda: np.full(2, [[F1], 3], dtype=object))
show_items("full ragged frac U8", lambda: np.full(2, [[F1], 3], dtype="U8"))
show_items("full ragged frac int", lambda: np.full(2, [[F1], 3], dtype=np.int64))
show_items("full dec float", lambda: np.full(2, [D1, 1], dtype=float))
show_items("full tuple dec obj", lambda: np.full(2, (D1, D2), dtype=object))
show_items("full plain int list", lambda: np.full((2, 3), [1, 2, 3], dtype=np.int64, order="F"))
show_items("full np scalars list", lambda: np.full(2, [np.float32(1.5), np.int8(2)], dtype=np.float64))

# review round 3: an explicit object array fill is cast as NumPy casts from object, each item checked: 2**63 into
# int64 is OverflowError, nan ValueError, 1+2j TypeError (never wrapped as a plain list's integer array is); controls
# over the other targets and object items, both orders, and the plain lists that do wrap
for o in ("C", "F"):
    show("full obj 2**63 int64 " + o, lambda: np.full((2, 1), np.array([2 ** 63], dtype=object), dtype=np.int64, order=o))
    show("full obj nan int64 " + o, lambda: np.full((2, 2), np.array([1, np.nan], dtype=object), dtype=np.int64, order=o))
    show("full obj 1+2j int64 " + o, lambda: np.full((1, 1), np.array([1 + 2j], dtype=object), dtype=np.int64, order=o))
    show("full obj ints int64 " + o, lambda: np.full((2, 2), np.array([1, -2], dtype=object), dtype=np.int64, order=o))
for t in (np.int64, np.int32, np.uint8, np.float64, np.bool_, np.complex128):
    for x in (2 ** 63, -2 ** 63 - 1, np.nan, np.inf, 1 + 2j, Fraction(3, 2), Decimal("2.5"), None, 7):
        show("full obj %s %r" % (np.dtype(t).name, x), lambda: np.full(2, np.array([x], dtype=object), dtype=t))
show("full obj 2-d int64", lambda: np.full((2, 2), np.array([[1], [2 ** 63]], dtype=object), dtype=np.int64))
show("full obj 2**64 int64", lambda: np.full(1, np.array([2 ** 64], dtype=object), dtype=np.int64))
show("full list 2**63 int64", lambda: np.full(1, [2 ** 63], dtype=np.int64))
show("full uint64 arr int64", lambda: np.full(1, np.array([2 ** 63], dtype=np.uint64), dtype=np.int64))

# geomspace into a complex dtype from real endpoints of one sign
show("geomspace complex64", lambda: np.geomspace(1, 100, 3, dtype=np.complex64))
show("geomspace complex", lambda: np.geomspace(1, 100, 3, dtype=complex))
show("geomspace complex negative", lambda: np.geomspace(-1, -100, 3, dtype=complex))
show("geomspace complex no end", lambda: np.geomspace(1, 100, 3, endpoint=False, dtype=complex))
show("geomspace complex64 float32", lambda: np.geomspace(np.float32(1), np.float32(100), 3, dtype=np.complex64))
show("geomspace complex64 values", lambda: np.geomspace(2, 1000, 7, dtype=np.complex64).tolist())
show("geomspace complex64 down", lambda: np.geomspace(5, 0.25, 6, dtype=np.complex64).tolist())

# linspace's step in the endpoints' result type: np.float32 for float32 endpoints, the object's own for Fractions
for ep in (True, False):
    for n in (1, 2, 3, 7, 50, 101):
        show("linspace float32 step %s %d" % (ep, n),
             lambda: np.linspace(np.float32(0.1), np.float32(0.9), n, endpoint=ep, retstep=True)[1])
show("linspace float32 step", lambda: np.linspace(np.float32(0), np.float32(1), 4, retstep=True)[1])
show("linspace float32 float step", lambda: np.linspace(np.float32(0.1), 0.9, 3, retstep=True)[1])
show("linspace float32 float64 step", lambda: np.linspace(np.float32(0.1), np.float64(0.9), 3, retstep=True)[1])
show("linspace float32 0-d step", lambda: np.linspace(np.array(np.float32(0)), np.float32(1), 4, retstep=True)[1])
show("linspace float32 dtype step", lambda: np.linspace(np.float32(0), np.float32(1), 4, retstep=True, dtype=np.float64)[1])
show("linspace int8 step", lambda: np.linspace(np.int8(0), np.int8(1), 3, retstep=True)[1])
show("linspace Fraction step", lambda: np.linspace(Fraction(0), Fraction(1), 4, retstep=True)[1])
show("linspace Fraction int step", lambda: np.linspace(Fraction(0), 1, 4, retstep=True)[1])
show("linspace Decimal step", lambda: np.linspace(Decimal(0), Decimal(1), 4, retstep=True)[1])
show("linspace Fraction 1 step", lambda: np.linspace(Fraction(0), Fraction(1), 1, retstep=True)[1])


# retstep read once, after the samples
class Flags:
    def __init__(self, *values):
        self.values = iter(values)

    def __bool__(self):
        return next(self.values)


class Refused:
    def __bool__(self):
        raise RuntimeError("bool")


show("linspace retstep False then True", lambda: np.linspace(0, 1, 3, retstep=Flags(False, True)))
show("linspace retstep True then False", lambda: np.linspace(0, 1, 3, retstep=Flags(True, False)))
show("linspace retstep refused", lambda: np.linspace(0, 1, 3, retstep=Refused()))
show("linspace num before retstep", lambda: np.linspace(0, 1, -1, retstep=Refused()))

# arange: a 0-d array or NumPy scalar beside a Fraction; NumPy float32 scalars as the object arithmetic sees them
show("arange Fraction 0-d stop", lambda: np.arange(Fraction(0), np.array(3)))
show("arange Fraction 0-d step", lambda: np.arange(Fraction(0), Fraction(3), np.array(1)))
show("arange Fraction 0-d float stop", lambda: np.arange(Fraction(0), np.array(1.5)))
show("arange Fraction 0-d float32 stop", lambda: np.arange(Fraction(0), np.array(np.float32(1.5))))
show("arange Fraction int64 stop", lambda: np.arange(Fraction(0), np.int64(3)))
show("arange Fraction 1-d stop", lambda: np.arange(Fraction(0), np.array([3])))
show("arange Decimal 0-d stop", lambda: np.arange(Decimal(0), np.array(3)))
show("arange Fraction 0-d float", lambda: np.arange(Fraction(1, 2), np.array(3), dtype=float))
show("arange Fraction float32 step", lambda: np.arange(Fraction(1, 10), Fraction(4, 10), np.float32(0.1)))
show("arange float32 start Fraction", lambda: np.arange(np.float32(0.1), Fraction(1, 2), Fraction(1, 10)))
show("arange Fraction float32 stop", lambda: np.arange(Fraction(1, 10), np.float32(0.5), Fraction(1, 10)))
show("arange Fraction float64 step", lambda: np.arange(Fraction(1, 10), Fraction(4, 10), np.float64(0.1)))
show("arange Fraction int64 step", lambda: np.arange(Fraction(1, 10), Fraction(4, 10), np.int64(1)))
show("arange int8 Fraction", lambda: np.arange(np.int8(1), Fraction(5), 1))
show("arange Fraction complex64 step", lambda: np.arange(Fraction(1, 10), Fraction(4, 10), np.complex64(0.1)))
# a narrow output's indices in its own type; wrapping as NumPy's fill
show("arange Fraction uint8 100", lambda: np.arange(Fraction(0), Fraction(100), dtype=np.uint8)[-3:])
show("arange Fraction uint8 wraps", lambda: np.arange(Fraction(0), Fraction(300), dtype=np.uint8)[250:260])
show("arange Fraction int8 wraps", lambda: np.arange(Fraction(0), Fraction(200), dtype=np.int8)[120:135])
show("arange Fraction float32 half", lambda: np.arange(Fraction(0), Fraction(5), Fraction(1, 2), dtype=np.float32))
# a length past a double: NumPy's size error, of either sign
show("arange Fraction 10**400", lambda: np.arange(Fraction(0), Fraction(10 ** 400)))
show("arange Fraction -10**400", lambda: np.arange(Fraction(0), Fraction(-10 ** 400)))
show("arange Fraction down 10**400", lambda: np.arange(Fraction(10 ** 400), Fraction(0), -1))
show("arange Fraction step 10**-400", lambda: np.arange(Fraction(0), Fraction(1), Fraction(1, 10 ** 400)))
show("arange Fraction step 10**-400 down", lambda: np.arange(Fraction(0), Fraction(-1), Fraction(1, 10 ** 400)))
show("arange Decimal 1e400", lambda: np.arange(Decimal(0), Decimal("1e400")))
show("arange Decimal -1e400", lambda: np.arange(Decimal(0), Decimal("-1e400")))
show("arange Fraction 10**300", lambda: np.arange(Fraction(0), Fraction(10 ** 300)))

# linspace: an endpoint past uint64 refused before the samples are made, after num's checks
show("linspace 2**64 int", lambda: np.linspace(0, 2 ** 64, 2, dtype=int))
show("linspace 2**64 object", lambda: np.linspace(0, 2 ** 64, 2, dtype=object))
show("linspace 2**64 num -1", lambda: np.linspace(0, 2 ** 64, -1, dtype=int))
show("linspace 2**64 num float", lambda: np.linspace(0, 2 ** 64, 2.5, dtype=int))
show("linspace below int64 float", lambda: np.linspace(-2 ** 63 - 1, 0, 2, dtype=float))

# linspace's axis: an out-of-bounds one is AxisError after num's checks and the endpoints' range, before the samples
show("linspace num -1 axis 5", lambda: np.linspace(0, 1, -1, axis=5))
show("linspace num float axis 5", lambda: np.linspace(0, 1, 2.5, axis=5))
show("linspace num 0 axis 5", lambda: np.linspace(0, 1, 0, axis=5))
show("linspace 2**64 axis 5", lambda: np.linspace(0, 2 ** 64, 3, axis=5))
show("linspace int64 range axis 3", lambda: np.linspace(-2 ** 63, 2 ** 63 - 1, 3, dtype=np.int64, axis=3))
show("linspace uint64 axis -2", lambda: np.linspace(0, 2 ** 63 + 5, 3, axis=-2))
show("linspace axis 1 dtype int", lambda: np.linspace(0, 1, 5, axis=1, dtype=int))
show("linspace axis -1 control", lambda: np.linspace(0.5, 1, 3, axis=-1))

# tri with a k past every row or column, within and past int64
for k in (np.int64(2 ** 55), -2 ** 55, 2 ** 62, 2 ** 63 - 1, 2 ** 63, -2 ** 63, -2 ** 63 + 3, 2 ** 70):
    show("tri k %d" % k, lambda: np.tri(2, 3, k))
show("tri k 3", lambda: np.tri(3, 3, 3))
show("tri k -3", lambda: np.tri(3, 4, -3))
show("tri k -2", lambda: np.tri(3, 4, -2))

# logspace with an exact scalar base: NumPy's object power loop
show("logspace Fraction base", lambda: np.logspace(0, 3, 4, base=Fraction(1, 3)))
show("logspace Fraction base float", lambda: np.logspace(0, 3, 4, base=Fraction(1, 3), dtype=float))
show("logspace Fraction base empty", lambda: np.logspace(0, 3, 0, base=Fraction(1, 3)))
show("logspace Fraction 2 base", lambda: np.logspace(0, 3, 4, base=Fraction(2)))

# geomspace's overflow in every error mode: power's in float32, the final cast's from float64
fmax = np.finfo(np.float32).max


def geom_over(mode, a, b):
    with np.errstate(over=mode):
        return np.geomspace(a, b, 3, dtype=np.float32)


for mode in ("ignore", "warn", "raise", "call", "log"):
    show("geomspace power over " + mode, lambda: geom_over(mode, fmax, fmax))
    show("geomspace cast over " + mode, lambda: geom_over(mode, 1, 1e40))
show("geomspace cast over start", lambda: np.geomspace(1e40, 1, 3, dtype=np.float32))
show("geomspace cast over float64", lambda: np.geomspace(np.float64(1), np.float64(1e40), 3, dtype=np.float32))

# review round 4: an explicit object array of bytes into a str dtype is each item decoded, as NumPy's cast from
# object (b'AA' is 'AA'); an empty destination casts nothing; a fill whose items are sequences is NumPy's ValueError
for o in ("C", "F"):
    show("full obj bytes U2 " + o, lambda: np.full((2, 2), np.array([b"AA", b"BB"], dtype=object), dtype="U2", order=o))
show("full obj bytes+str U3", lambda: np.full((2,), np.array([b"ab", "cd"], dtype=object), dtype="U3"))
show("full obj bytes U1 truncated", lambda: np.full((2,), np.array([b"AA", b"B"], dtype=object), dtype="U1"))
show("full obj empty int64", lambda: np.full((0, 2), np.array([1, np.nan], dtype=object), dtype=np.int64))
show("full obj empty int64 (0,)", lambda: np.full((0,), np.array([2 ** 63], dtype=object), dtype=np.int64))

# review round 5: an object fill's item that is itself a sequence is one item, cast as NumPy's astype from object:
# into bool its truth (bool([0, 1]) is True), never unpacked; into the other dtypes each one's own error


def objs(*items):
    a = np.empty(len(items), dtype=object)
    for i, x in enumerate(items):
        a[i] = x
    return a


SEQ_ITEMS = {"list01": [0, 1], "list0": [0], "empty": [], "tup": (1, 2), "tup1": (5,), "arr": np.array([1, 2]),
             "arr1": np.array([3]), "arr0d": np.array(4), "nested": [[1]], "liststr": ["a"]}
for dt in ("bool", "int64", "uint8", "float64", "float32", "complex128"):
    for k, it in SEQ_ITEMS.items():
        show("full seq-item %s %s" % (dt, k), lambda: np.full(2, objs(it), dtype=dt))
        show("full seq-item 2d %s %s" % (dt, k), lambda: np.full((2, 2), objs(it, 1), dtype=dt))
    show("full seq-item fromiter " + dt, lambda: np.full(2, np.fromiter([[0, 1]], dtype=object), dtype=dt))
    show("full seq-item mixed " + dt, lambda: np.full(3, objs(1, [0, 1], 2), dtype=dt))
    show("full seq-item after bad " + dt, lambda: np.full(2, objs("x", [0, 1]), dtype=dt))
    show("full_like seq-item " + dt, lambda: np.full_like(np.zeros(2), np.fromiter([[0, 1]], dtype=object), dtype=dt))
for o in ("C", "F"):
    show("full seq-item bool order " + o, lambda: np.full((2, 3), objs([0, 1], [], (0,)), dtype=bool, order=o))
show("full seq-item float (2, 1)", lambda: np.full((2, 1), objs((5,)), dtype=float))

# Object fills honor the requested order even when cast to a numeric dtype.
for order in ("C", "F"):
    filled = np.full((2, 2), [Fraction(1, 2), Decimal("0.25")], dtype=float, order=order)
    print(order, filled.tolist(), filled.strides, filled.flags.owndata)
