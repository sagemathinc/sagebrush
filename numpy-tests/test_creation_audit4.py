# The range functions over every kind of endpoint: arange with narrow and unsigned NumPy scalars, linspace's result type
# and array endpoints, logspace with an array base and an axis, geomspace across signs in a complex dtype and its
# refused dtypes; cumulative_sum and cumulative_prod with include_initial. Each with checks computed another way.
import warnings
from fractions import Fraction
from decimal import Decimal

import numpy as np


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            for x in r if isinstance(r, tuple) else (r,):
                print(label, repr(x), getattr(x, "dtype", None), getattr(x, "shape", None), type(x).__name__)
        except Exception as e:
            print(label, "raises", type(e).__name__, e)
    # (a NumPy integer scalar's overflow warning is left out: Sagebrush's scalar arithmetic has none yet)
    for x in w:
        if "in scalar" not in str(x.message):
            print("   warning", x.category.__name__, x.message)


REAL = [np.int8, np.uint8, np.int16, np.uint16, np.int32, np.uint32, np.int64, np.float32, np.float64]
ALL = [np.bool_] + REAL + [np.complex64, np.complex128]

# arange: the length and the second sample in the operands' own arithmetic, wrapping in a narrow or unsigned type
show("arange uint8 down", lambda: np.arange(np.uint8(3), np.uint8(1), -1))
for t in REAL:
    n = t.__name__
    show("arange scalars " + n, lambda: np.arange(t(3), t(1), -1))
    show("arange 0-d " + n, lambda: np.arange(np.array(t(3)), np.array(t(1)), -1))
    show("arange start " + n, lambda: np.arange(t(3), 1, -1))
    show("arange stop " + n, lambda: np.arange(3, t(1), -1))
    show("arange step " + n, lambda: np.arange(1, 6, t(2)))
    if n[0] != "u":
        show("arange down " + n, lambda: np.arange(t(7), t(1), t(-2)))
    show("arange up " + n, lambda: np.arange(t(1), t(4)))
    show("arange one " + n, lambda: np.arange(t(3)))
    show("arange dtype " + n, lambda: np.arange(t(1), t(4), dtype=np.float32))
    show("arange dtype int16 " + n, lambda: np.arange(t(1), t(4), t(1), np.int16))
show("arange int8 span", lambda: np.arange(np.int8(-100), np.int8(100), 50))
show("arange int8 span down", lambda: np.arange(np.int8(100), np.int8(-100), np.int8(-50)))
show("arange uint8 second", lambda: np.arange(np.uint8(200), np.uint8(100), 100))
show("arange uint8 int16", lambda: np.arange(np.uint8(3), np.int16(1), -1))
show("arange uint8 300", lambda: np.arange(np.uint8(3), np.uint8(1), 300))
show("arange uint64", lambda: np.arange(np.uint64(5)))
show("arange uint64 int64", lambda: np.arange(np.int64(1), np.uint64(5)))
show("arange uint64 down", lambda: np.arange(np.uint64(3), 5, -1))
show("arange bool", lambda: np.arange(np.bool_(False), np.bool_(True)))
show("arange bool int", lambda: np.arange(np.bool_(True), 4))
show("arange float32", lambda: np.arange(np.float32(0.1), np.float32(0.5), np.float32(0.1)))
show("arange complex", lambda: np.arange(1 + 0j, 4 + 2j, 1 + 1j))
show("arange complex64", lambda: np.arange(np.complex64(1), np.complex64(3)))
show("arange 0-d complex", lambda: np.arange(np.array(1 + 0j), np.array(4 + 2j), 1 + 1j))
show("arange 0-d complex64", lambda: np.arange(np.array(np.complex64(3))))
show("arange 1-d", lambda: np.arange(np.array([1]), np.array([3])))
show("arange lists", lambda: np.arange([1], [3]))
# (without a wrap the values are Python's own range)
for t in REAL:
    for a in ((1, 9, 3), (0, 100, 7), (5, 5, 1), (90, 100, 4)):
        got = np.arange(*[t(x) for x in a])
        print("arange is range", t.__name__, a, got.tolist() == list(range(*a)))
# (with one, the length is that of the wrapped span)
for a, b, s in ((3, 1, -1), (200, 100, 9), (1, 200, 7), (255, 0, 1)):
    span = (b - a) % 256
    print("arange wrapped span", a, b, s, len(np.arange(np.array(np.uint8(a)), np.array(np.uint8(b)), s)) == max(-(-span // s), 0))

# linspace: its dtype, and arrays, 0-d arrays and lists as endpoints
show("linspace float32", lambda: np.linspace(np.float32(1), np.float32(2), 5))
show("linspace lists", lambda: np.linspace([1, 2], [3, 4], 3, retstep=True))
for t in ALL:
    n = t.__name__
    for num in (0, 1, 4):
        for ep in (True, False):
            k = dict(num=num, endpoint=ep, retstep=True)
            show("linspace scalars %s %d %s" % (n, num, ep), lambda: np.linspace(t(0), t(1), **k))
            show("linspace 0-d %s %d %s" % (n, num, ep), lambda: np.linspace(np.array(t(0)), 3, **k))
            show("linspace array %s %d %s" % (n, num, ep), lambda: np.linspace(np.array([0, 1], t), [[3], [1]], **k))
    show("linspace dtype " + n, lambda: np.linspace([0, 3], [1, 5], 4, dtype=t, axis=1))
    show("linspace scalar dtype " + n, lambda: np.linspace(np.float32(0), 3, 4, dtype=t, retstep=True))
show("linspace weak float32", lambda: np.linspace(0.1, np.float32(1), 7).tolist())
show("linspace weak complex64", lambda: np.linspace(0.1, np.complex64(1), 7, endpoint=False).tolist())
show("linspace complex", lambda: np.linspace(0, 1 + 2j, 5, retstep=True))
for ax in (0, 1, 2, -1, -3, 3, -4, 1.0):
    show("linspace axis %r" % ax, lambda: np.linspace([[1, 2, 3]], [[4], [5]], 2, axis=ax))
show("linspace floor", lambda: np.linspace([-3, 1], [2, 2], 4, dtype=int))
show("linspace subnormal", lambda: np.linspace([0, 1], [1e-320, 2], 3))
show("linspace empty", lambda: np.linspace(np.zeros((0, 2)), 1, 3, axis=1))
show("linspace num", lambda: np.linspace([0], [1], -2, axis=9))
show("linspace num float", lambda: np.linspace([0], [1], 2.5))
show("linspace shapes", lambda: np.linspace([1, 2], [1, 2, 3]))
show("linspace 2**64 list", lambda: np.linspace([0], 2 ** 64, 3))
show("linspace Fraction", lambda: np.linspace(Fraction(0), Fraction(1), 4, retstep=True))
show("linspace Fraction int", lambda: np.linspace(Fraction(-1), Fraction(1), 4, dtype=int))
show("linspace Fraction float", lambda: np.linspace(Fraction(0), 1, 3, endpoint=False, dtype=float))
show("linspace Decimal", lambda: np.linspace(Decimal(0), Decimal(1), 5))
for a in (([1, 2], 3), (np.float32(1), 2), (np.array(1), 2), (1, 2)):
    for d in (None, np.float64, np.float32):
        for num in (1, 3):
            show("linspace owndata %r %r %d" % (a, d, num), lambda: np.linspace(*a, num, dtype=d).flags.owndata)
# (the ends exact, each column the scalar call, the step the difference of the samples)
lo, hi = np.array([0.1, -7.3, 1e10]), np.array([0.7, 5.1, -1e10])
for num in (2, 3, 11, 50):
    y, step = np.linspace(lo, hi, num, retstep=True)
    print("linspace ends", num, (y[0] == lo).all(), (y[-1] == hi).all(),
          all((y[:, i] == np.linspace(float(lo[i]), float(hi[i]), num)).all() for i in range(3)),
          np.allclose(y[1:] - y[:-1], step, rtol=1e-6), (np.linspace(lo, hi, num, axis=-1) == y.T).all())
x = np.linspace(np.float32(0.1), np.float32(0.9), 9)
print("linspace float32 near float64", np.abs(x - np.linspace(0.1, 0.9, 9)).max() < 1e-7)

# logspace: an array base, broadcast with the endpoints, and the axis
show("logspace base list", lambda: np.logspace(0, 2, 2, base=[2, 3]))
for ax in (0, 1, 2, -1, -2, -3, 3, 1.0):
    show("logspace axis %r" % ax, lambda: np.logspace(0, 2, 3, base=2, axis=ax))
    show("logspace base axis %r" % ax, lambda: np.logspace(0, 2, 3, base=[2, 3], axis=ax))
    show("logspace base 2-d axis %r" % ax, lambda: np.logspace([0, 1], 2, 2, base=[[2, 3], [4, 5]], axis=ax))
for t in ALL:
    n = t.__name__
    for num in (0, 1, 3):
        show("logspace base %s %d" % (n, num), lambda: np.logspace(0, 2, num, base=np.array([1, 2], t)))
        show("logspace 0-d base %s %d" % (n, num), lambda: np.logspace(0, 2, num, base=np.array(t(1)), endpoint=False))
        show("logspace ends %s %d" % (n, num), lambda: np.logspace(np.array([0, 1], t), 1, num, base=2))
    show("logspace dtype " + n, lambda: np.logspace([0, 1], 2, 3, base=[2, 1], dtype=t, axis=-1))
show("logspace float32", lambda: np.logspace(np.float32(0), np.float32(3), 4))
show("logspace shapes", lambda: np.logspace([0, 1], 2, 3, base=[1, 2, 3]))
show("logspace empty base", lambda: np.logspace(0, 1, 3, base=[]))
show("logspace num", lambda: np.logspace(0, 1, -1, base=[2]))
show("logspace Fraction ends", lambda: np.logspace(Fraction(0), Fraction(2), 3, base=2))
# (base ** linspace, one base at a time by Python's float power)
bases, ends = [2.0, 0.5, 10.0], (-1.5, 3.25)
for num in (1, 2, 5, 20):
    y = np.logspace(*ends, num, base=bases)
    e = np.linspace(*ends, num).tolist()
    print("logspace is base**linspace", num, np.allclose(y, [[b ** x for b in bases] for x in e], rtol=1e-14, atol=0),
          (np.logspace(*ends, num, base=bases, axis=1) == y.T).all())

# geomspace: across signs in a complex dtype. The samples off the axes carry rounding noise of the complex power, so
# they are printed rounded
for a in ((1, -1, 3), (1, 1j, 5), (-1, -1j, 4), (1 + 1j, -4, 4), (1j, 1000j, 4), (2, -32, 5), (-1, 1, 3), (1, 1j, 1),
          (-1j, 1, 0), ([1, 1j], [-1, -1j], 3)):
    for ep in (True, False):
        for d in (complex, np.complex64):
            y = np.geomspace(*a, endpoint=ep, dtype=d)
            z = [(round(x.real, 5) + 0.0, round(x.imag, 5) + 0.0) for x in y.ravel().tolist()]
            print("geomspace", a, ep, y.dtype, y.shape, z)
            if a[2] > 1:
                print("   ends", (y[0] == np.array(a[0])).all(), np.allclose(y[-1], a[1], rtol=1e-14, atol=0) == ep)
y = np.geomspace(2, -32, 9, dtype=complex)
print("geomspace one ratio", np.allclose(y[1:] / y[:-1], (-16 + 0j) ** 0.125, rtol=1e-13))
show("geomspace real signs", lambda: np.geomspace(1, -4, 3))
show("geomspace one sign complex", lambda: np.geomspace([1, -1], [100, -100], 3, dtype=complex))
show("geomspace zero object", lambda: np.geomspace(0, 4, 3, dtype=object))
for d in (object, "U10", str):
    for a in ((1, 4, 3), (1, 4, 0), (np.float32(1), np.uint8(4), 3), ([1, 2], [4, 8], 3), (True, 4, 3)):
        show("geomspace dtype %s %r" % (d, a), lambda: np.geomspace(*a, dtype=d))
show("geomspace Fraction", lambda: np.geomspace(Fraction(1), Fraction(4), 3))
for t in ALL:
    show("geomspace dtype " + t.__name__, lambda: np.geomspace([1, 2], [100, 32], 3, dtype=t))
    show("geomspace ends " + t.__name__, lambda: np.geomspace(t(1), t(1), 3))
for ax in (0, 1, 2, -1, 3):
    show("geomspace axis %r" % ax, lambda: np.geomspace([1, 2], [[4], [8]], 3, axis=ax))


# floating-point errors, under np.errstate
def err(mode, f):
    with np.errstate(all=mode):
        return f()


for mode in ("ignore", "warn", "raise"):
    for label, f in (
            ("linspace float32 over", lambda: np.linspace(np.float32(-3e38), np.float32(3e38), 3)),
            ("linspace float64 over", lambda: np.linspace([-1.7e308], [1.7e308], 3)),
            ("linspace inf", lambda: np.linspace(0, np.inf, 3)),
            ("linspace cast over", lambda: np.linspace([0], [3e39], 3, dtype=np.float32)),
            ("logspace over", lambda: np.logspace(0, 400, 3)),
            ("logspace base over", lambda: np.logspace(0, 400, 3, base=[2, 10])),
            ("logspace invalid", lambda: np.logspace(0, 1, 3, base=[-2, 1])),
            ("logspace pole", lambda: np.logspace(-1, 1, 3, base=[0, 2])),
            ("logspace cast over", lambda: np.logspace(0, 40, 3, dtype=np.float32)),
            ("geomspace invalid", lambda: np.geomspace(1, -4, 3)),
            ("geomspace complex cast over", lambda: np.geomspace(1, 1e40, 3, dtype=np.complex64))):
        show("%s %s" % (label, mode), lambda: err(mode, f))

# cumulative_sum and cumulative_prod with include_initial
for F in (np.cumulative_sum, np.cumulative_prod):
    s = F.__name__
    show(s, lambda: F([1, 2], include_initial=True))
    for t in ALL:
        a = np.array([[1, 0, 1], [1, 1, 0]], t)
        for ax in (0, 1, -1, 2, None):
            show("%s %s axis %r" % (s, t.__name__, ax), lambda: F(a, axis=ax, include_initial=True))
        show("%s %s 0-d" % (s, t.__name__), lambda: F(t(1), include_initial=True))
        show("%s %s empty" % (s, t.__name__), lambda: F(a[:, :0], axis=1, include_initial=True))
        show("%s %s dtype" % (s, t.__name__), lambda: F(a[0], dtype=np.complex64, include_initial=True))
    show(s + " 3-d", lambda: F(np.arange(24).reshape(2, 3, 4) % 5, axis=1, include_initial=True))
    show(s + " False", lambda: F([1, 2], include_initial=False))
    out = np.full((2, 4), 7.0)
    print(s, "out", F([[1, 2, 3], [4, 5, 6]], axis=1, out=out, include_initial=True) is out, out.tolist())
    try:
        F([1, 2, 3], out=np.zeros(5), include_initial=True)
    except ValueError:
        print(s, "out shape refused")
a = np.array([[3, 1, 4], [1, 5, 9]])
for ax in (0, 1):
    c, p = (F(a, axis=ax, include_initial=True) for F in (np.cumulative_sum, np.cumulative_prod))
    c, p = np.moveaxis(c, ax, 0), np.moveaxis(p, ax, 0)
    print("cumulative undone", ax, (c[1:] - c[:-1] == np.moveaxis(a, ax, 0)).all(), (c[0] == 0).all(),
          (p[1:] / p[:-1] == np.moveaxis(a, ax, 0)).all(), (p[0] == 1).all(), (c[-1] == a.sum(ax)).all())
