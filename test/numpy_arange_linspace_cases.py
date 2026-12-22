# np.arange and np.linspace element for element as NumPy's: arange's length
# (NumPy's _calc_length) and its values (the first two set, the rest filled
# as start + i * delta in the dtype's arithmetic); linspace in float64,
# floored for an integer dtype (test/numpy-arange-linspace.test.ts).
import random
from decimal import Decimal
from fractions import Fraction
import numpy as np


def show(label, f):
    try:
        a = f()
    except Exception as e:
        print(label, "ERR", type(e).__name__, e)
        return
    if isinstance(a, tuple):
        a, step = a
        print(label, "step", float(step).hex())
    v = a.tolist()
    if a.dtype.kind == "f":
        v = [float(x).hex() for x in v]
    elif a.dtype.kind == "c":
        v = [(complex(x).real.hex(), complex(x).imag.hex()) for x in v]
    print(label, str(a.dtype), len(v), v)


ARANGE = [
    (-1, 1, 0.1), (0, 1, 0.1), (1, 0, -0.1), (0, -2, -0.3), (0.5, 3.7, 0.4), (10, 1, -1.5),
    (0, 5, 0.5, int), (0, 5, 0.5, np.int32), (0, -5, -0.7, int), (0.3, 4, 0.9, int),
    (0, 6, 1.5, np.uint8), (0, 300, 50, np.int8), (0, 70000, 9000, np.int16),
    (0, 1, 0.1, np.float32), (-1, 1, 0.1, np.float32), (0.25, 7, 0.3, np.float32),
    (2, 10, 3, float), (0, 10, 3), (10, 0, -3), (-7, 7, 2), (0, 2**40, 2**38),
    (1e16, 1e16 + 10, 2.0), (0, 1, 3), (0, 0, 1), (5, 1, 1), (0.1, 0.30000000000000004, 0.1),
    (0, 1e-300, 1e300), (0, -1e-300, 1e300), (1e-300, 0, 1e300),
    (0, 3, 1, complex), (0, 2, 0.5, np.complex64), (0, 1, 0.5, bool), (0, 2, 1, bool), (0, 3, 1, bool),
    (3,), (2.5,), (-3, 3), (0, float("nan")), (0, float("inf")), (0, 5, float("inf")),
]
for args in ARANGE:
    if len(args) == 4:
        show("arange%r" % (args,), lambda: np.arange(args[0], args[1], args[2], dtype=args[3]))
    else:
        show("arange%r" % (args,), lambda: np.arange(*args))

LINSPACE = [
    (0, 1, 5), (0, 1, 5, False), (-1, 0, 4, True, int), (-2.5, 2.5, 6, True, int), (0, 10, 4, False, int),
    (-7, 3, 9, True, np.int8), (0, 1, 1), (0, 1, 0), (0, 1, 1, False), (1, 0, 7), (0, 5e-324, 3),
    (0, 1e-320, 4), (0, 1.5e-323, 7), (2e-323, 0, 9, False), (0, float("inf"), 1), (0, float("inf"), 3), (0.1, 0.7, 7), (0, 1, 3, True, np.float32),
    (3, 3, 4), (1, 10, 10, True, np.int32), (-1, 1, 5, True, np.uint8), (0, 2, 3, True, complex),
]
for args in LINSPACE:
    kw = {}
    if len(args) > 3:
        kw["endpoint"] = args[3]
    if len(args) > 4:
        kw["dtype"] = args[4]
    show("linspace%r" % (args,), lambda: np.linspace(args[0], args[1], args[2], **kw))
# sizes NumPy refuses on any machine: past intp, its ValueError; 6.94 EiB, its MemoryError
show("arange 1e18", lambda: np.arange(0, 1e18))
show("arange 2e18", lambda: np.arange(0, 2e18))
show("arange int 2**61..", lambda: np.arange(0, 2**61, dtype=np.int64))
show("linspace 2**62", lambda: np.linspace(0, 1, 2**62))
show("linspace 2**60", lambda: np.linspace(0, 1, 2**60))
show("zeros 2**61 complex", lambda: np.zeros(2**61, complex))
show("linspace retstep", lambda: np.linspace(0, 1, 5, retstep=True))
show("linspace float num", lambda: np.linspace(0, 1, 2.5))
# num as a NumPy scalar: an integer one taken, the others refused by their NumPy names (the correctness review's CORR-PR55-1)
for v in (np.float32(5), np.float64(5), np.complex64(5), np.complex128(5), np.bool_(True), np.int8(5), np.int64(5), np.uint16(5), True):
    show("linspace num %s" % type(v).__name__, lambda: np.linspace(0, 1, v))
# axis: the samples' axis moved there (scalar endpoints: 0 and -1 the same, any other an AxisError, retstep too)
for ax in (0, -1, 1, -2, 2):
    show("linspace axis %d" % ax, lambda: np.linspace(0, 1, 3, axis=ax))
show("linspace retstep axis -1", lambda: np.linspace(0, 1, 3, retstep=True, axis=-1))
show("linspace retstep axis 1", lambda: np.linspace(0, 1, 3, retstep=True, axis=1))
# (the axis checked before the dtype: an out-of-bounds axis is the AxisError for any dtype, castable or not)
for d in (">f4", "float16", "object", "str", "U4", "S4", "datetime64[D]", "timedelta64[D]"):
    show("linspace axis 1 dtype %s" % d, lambda: np.linspace(0, 1, 3, dtype=d, axis=1))
# (the samples' own axis, 0 or -1, with a cast: the result owns its data, as NumPy's, not a view)
for ax in (0, -1):
    a = np.linspace(0, 1, 3, dtype=np.float32, axis=ax)
    print("linspace axis %d float32 owns its data" % ax, a.flags.owndata, a.base is None)

# (#3970: samples with a step between them (two or more, or one without the endpoint), in the dtype NumPy computes in,
# are a view of that buffer, as NumPy's; otherwise, or cast to another dtype, its own; a moved axis a view of any)
for n in (0, 1, 2, 3):
    for ax in (0, -1):
        for dt in (None, float, np.float64, int, np.float32, complex):
            for ep in (True, False):
                a = np.linspace(0, 1, n, endpoint=ep, dtype=dt, axis=ax)
                print("linspace num %d axis %d dtype %s endpoint %s owndata" % (n, ax, dt, ep), a.flags.owndata, a.base is None, a.dtype)
a = np.linspace(np.float32(0), np.float32(1), 3, dtype=np.float64)
print("linspace float32 endpoints dtype float64 owndata", a.flags.owndata, a.base is None)
a = np.linspace(0, 1, 3, retstep=True)[0]
a[0] = 7
print("linspace retstep view written", a.flags.owndata, a.flags.writeable, a.tolist())
# (num through its index: an __index__ object, and an unsigned 0 or 1 without wrapping round, no warning)
_Count = type("_Count", (), {"__index__": lambda self: 3})
for ep in (True, False):
    a = np.linspace(0, 1, _Count(), endpoint=ep)
    print("linspace num __index__ endpoint %s" % ep, a.tolist(), a.flags.owndata, a.base is None)
for v in (np.uint8(0), np.uint64(0), np.uint8(1), np.uint8(3)):
    for ep in (True, False):
        a = np.linspace(0, 1, v, endpoint=ep)
        print("linspace num %r endpoint %s" % (v, ep), a.tolist(), a.flags.owndata, a.base is None)
# (Fraction and Decimal endpoints are computed in object: a dtype given is a cast, the result its own)
for e in ((Fraction(0), Fraction(1)), (Decimal(0), Decimal(1)), (Fraction(0), 1), (0, Decimal(1))):
    for dt in (float, np.float64, np.float32, int):
        a = np.linspace(e[0], e[1], 3, dtype=dt)
        print("linspace %s %s endpoints dtype %s" % (type(e[0]).__name__, type(e[1]).__name__, dt), a.tolist(), a.dtype, a.flags.owndata, a.base is None)
# (an int or float subclass endpoint is a plain number of its type: a dtype property on it is not read)


class _Reading(int):
    @property
    def dtype(self):
        raise NotImplementedError("dtype requires a backing array")


class _FReading(float):
    @property
    def dtype(self):
        raise NotImplementedError("dtype requires a backing array")


for e in ((_Reading(0), 1), (0, _Reading(1)), (_FReading(0.0), 1)):
    for kw in ({}, {"dtype": float}, {"dtype": int}, {"axis": -1}):
        show("linspace %s %s endpoints %r" % (type(e[0]).__name__, type(e[1]).__name__, kw), lambda: np.linspace(e[0], e[1], 3, **kw))
        a = np.linspace(e[0], e[1], 3, **kw)
        print("linspace %s %s endpoints %r owndata" % (type(e[0]).__name__, type(e[1]).__name__, kw), a.flags.owndata, a.base is None)
# (num's __index__ called once, as NumPy's)
_calls = []


class _CountedCount:
    def __index__(self):
        _calls.append(1)
        return 3


for kw in ({}, {"endpoint": False}, {"axis": -1}, {"dtype": int}):
    del _calls[:]
    show("linspace num counted %r" % (kw,), lambda: np.linspace(0, 1, _CountedCount(), **kw))
    print("linspace num counted %r __index__ calls" % (kw,), len(_calls))


class _LastAxis:
    def __index__(self):
        return -1


a = np.linspace(0, 1, 3, dtype=np.float32, axis=_LastAxis())
print("linspace axis __index__ -1 float32 owns its data", a.tolist(), a.flags.owndata, a.base is None)
show("linspace axis __index__ 1", lambda: np.linspace(0, 1, 3, axis=type("_One", (), {"__index__": lambda self: 1})()))
# (an axis equal to 0 that is no index is NumPy's no-op, as `axis != 0` is false for it)
for ax in (0.0, np.float32(0), np.bool_(False)):
    show("linspace axis %r" % (ax,), lambda: np.linspace(0, 1, 3, axis=ax))

# many float progressions, every element to the bit
rng = random.Random(20261023)
for k in range(300):
    start = rng.uniform(-100, 100)
    step = rng.choice([1, -1]) * rng.uniform(0.01, 10) * rng.choice([1, 1e-3, 1e3])
    stop = start + step * rng.uniform(0, 60)
    show("sweep%d" % k, lambda: np.arange(start, stop, step))
    show("sweep32_%d" % k, lambda: np.arange(start, stop, step, dtype=np.float32))
    show("sweeplin%d" % k, lambda: np.linspace(start, stop, rng.randrange(0, 40), endpoint=rng.random() < 0.5))
