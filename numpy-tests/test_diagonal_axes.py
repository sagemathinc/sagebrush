import numpy as np
from numpy.exceptions import AxisError

# diagonal and trace over any two axes (#3427): np.diagonal, ndarray.diagonal, np.trace, ndarray.trace and
# np.linalg.diagonal / np.linalg.trace, with negative axes normalized, an offset of either sign, 2-D through 4-D
# inputs; the two axes removed and the diagonal appended last; and NumPy's errors for an axis out of range, the same
# axis twice, too few dimensions and arguments that are not C ints


def show(name, f):
    try:
        r = f()
        if isinstance(r, np.ndarray):
            print(name, r.shape, r.dtype, r.tolist())
        else:
            print(name, type(r).__name__, r)
    except AxisError as e:
        print(name, "AxisError", e.axis, e.ndim, str(e))
    except (ValueError, TypeError, OverflowError) as e:
        print(name, type(e).__name__, str(e))


arrays = [np.arange(12.0).reshape(3, 4), np.arange(18.0).reshape(2, 3, 3), np.arange(24).reshape(2, 3, 4),
          np.arange(120).reshape(2, 3, 4, 5)]
for a in arrays:
    nd = a.ndim
    for ax1 in range(-nd, nd):
        for ax2 in range(-nd, nd):
            for off in (-3, -1, 0, 1, 2):
                tag = "%s %d %d %d" % (a.shape, ax1, ax2, off)
                show("diagonal " + tag, lambda: np.diagonal(a, off, ax1, ax2))
                show("method " + tag, lambda: a.diagonal(offset=off, axis1=ax1, axis2=ax2))
                show("trace " + tag, lambda: np.trace(a, off, ax1, ax2))
                show("mtrace " + tag, lambda: a.trace(offset=off, axis1=ax1, axis2=ax2))

# the issue's case, and the defaults
b = np.arange(18.0).reshape(2, 3, 3)
show("issue", lambda: np.diagonal(b, axis1=-2, axis2=-1))
show("issue 1 2", lambda: np.diagonal(b, axis1=1, axis2=2))
show("default 3-D", lambda: np.diagonal(b))
show("default trace 3-D", lambda: np.trace(b))
show("list", lambda: np.diagonal([[1, 2], [3, 4]], axis1=-1, axis2=-2))
show("offset past the end", lambda: np.diagonal(b, 10, -1, -2))
show("offset before the start", lambda: np.diagonal(b, -10, -2, -1))

# trace's dtype and out
show("trace bool", lambda: np.trace(np.ones((2, 2), bool)))
show("trace int8 dtype", lambda: str(np.trace(np.ones((2, 2), np.int8)).dtype))
show("trace float32", lambda: np.trace(np.ones((2, 2, 3)), dtype=np.float32, axis1=-1, axis2=0))
o = np.zeros(2)
show("trace out", lambda: np.trace(b, 1, -1, -2, out=o) is o)
print("out", o.tolist())


# trace's out: checked before anything is written, as NumPy's sum checks it (a wrong shape refused, out left as it
# was); a fitting out filled, cast to its dtype, and returned itself, by the function and the method alike
def into(name, f, o):
    before = o.copy()
    try:
        r = f(o)
        print(name, "same" if r is o else "OTHER", o.shape, o.dtype, o.tolist())
    except (ValueError, TypeError) as e:
        print(name, type(e).__name__, str(e), "unchanged" if np.array_equal(o, before) else "WRITTEN", o.tolist())


a2 = np.arange(16.0).reshape(4, 4)
a3 = np.arange(24.0).reshape(2, 3, 4)  # (the diagonal over axes 0 and 1 has shape (4, 2): trace's shape (4,))
outs = [((), float), ((1,), float), ((2,), float), ((4,), float), ((1, 4), float), ((4, 1), float), ((2, 4), float),
        ((3,), float), ((1, 1), float), ((4,), np.float32), ((4,), np.int64), ((), np.int64), ((), np.float32),
        ((4,), np.complex128), ((4,), bool)]
for a in (a2, a3, a3 + 0.5):
    for shp, dt in outs:
        tag = "%s %s %s" % (a.shape, shp, np.dtype(dt).name)
        into("trace out " + tag, lambda o: np.trace(a, out=o), np.full(shp, -7, dt))
        into("mtrace out " + tag, lambda o: a.trace(out=o), np.full(shp, -7, dt))
        into("mtrace out dtype " + tag, lambda o: a.trace(0, 0, 1, np.float32, o), np.full(shp, -7, dt))
        into("trace out axes " + tag, lambda o: np.trace(a, 1, -1, 0, out=o), np.full(shp, -7, dt))
into("trace out int8 sum", lambda o: np.trace(np.full((3, 3), 100, np.int8), out=o), np.zeros((), np.int8))
into("trace out int8 dtype", lambda o: np.trace(np.full((3, 3), 100, np.int8), dtype=np.int64, out=o), np.zeros((), np.int16))
into("trace out read-only", lambda o: np.trace(a2, out=o), np.broadcast_to(np.zeros(()), ()))
into("trace out read-only wrong", lambda o: np.trace(a2, out=o), np.broadcast_to(np.zeros(1), (1,)))

# np.linalg: always the last two axes
for a in arrays:
    for off in (-1, 0, 1):
        show("linalg.diagonal %s %d" % (a.shape, off), lambda: np.linalg.diagonal(a, offset=off))
        show("linalg.trace %s %d" % (a.shape, off), lambda: np.linalg.trace(a, offset=off))
show("linalg.trace dtype", lambda: np.linalg.trace(np.arange(8).reshape(2, 2, 2), dtype=np.float64))

# errors
show("axis1 out", lambda: np.diagonal(b, axis1=3))
show("axis2 out", lambda: np.diagonal(b, axis2=-4))
show("both out", lambda: np.diagonal(b, 0, 5, -7))
show("axis2 out 2-D", lambda: np.diagonal(np.ones((2, 2)), 0, 1, -7))
show("same", lambda: np.diagonal(b, 0, 1, -2))
show("same method", lambda: b.diagonal(0, -1, 2))
show("trace axis out", lambda: np.trace(b, axis1=5))
show("trace same", lambda: b.trace(0, 1, 1))
show("trace same neg", lambda: np.trace(b, 0, -3, 0))
show("1-D", lambda: np.diagonal(np.arange(3)))
show("0-D", lambda: np.diagonal(np.float64(1)))
show("1-D bad axes", lambda: np.diagonal(np.arange(3), 0, 5, 7))
show("1-D trace same", lambda: np.trace(np.arange(4), axis1=0, axis2=0))
show("linalg 1-D", lambda: np.linalg.diagonal(np.arange(3)))
show("linalg trace 1-D", lambda: np.linalg.trace(np.arange(3)))
show("diag 3-D", lambda: np.diag(b))
show("diag 0-D", lambda: np.diag(np.float64(2)))
show("float offset", lambda: np.diagonal(b, 1.0))
show("float offset 1-D", lambda: np.diagonal(np.arange(3), 1.0))
show("float axis", lambda: np.diagonal(b, 0, 1.0, 2))
show("str axis", lambda: np.diagonal(b, 0, "x", 1))
show("bool offset", lambda: np.diagonal(b, True))
show("int64 offset", lambda: np.diagonal(b, np.int64(1), np.int64(-1), np.int64(-2)))
show("offset 2**31-1", lambda: np.diagonal(b, 2 ** 31 - 1))
show("offset 2**40", lambda: np.diagonal(b, 2 ** 40))
show("offset -2**40", lambda: np.diagonal(b, -2 ** 40))
show("offset 2**70", lambda: np.diagonal(b, 2 ** 70))
show("axis 2**40", lambda: np.diagonal(b, 0, 2 ** 40, 1))
show("axis 2**70", lambda: np.diagonal(b, 0, 2 ** 70, 1))
