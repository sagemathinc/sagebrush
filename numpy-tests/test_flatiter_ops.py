"""numpy.flatiter, checked against live NumPy (including after next())."""
import sys
import warnings
import numpy as np

sys.tracebacklimit = 0


def show(label, op):
    try:
        r = op()
        if isinstance(r, np.ndarray):
            print(label, r.shape, r.dtype, r.tolist())
        else:
            print(label, r)
    except Exception as e:
        print(label, type(e).__name__, str(e))


x = np.arange(6).reshape(2, 3).T
y = np.arange(6, 12).reshape(2, 3).T
show("hits", lambda: np.count_nonzero(x.flat == 3))
show("self", lambda: np.all(x.flat == x.flat))
show("array", lambda: np.array([x.flat, y.flat]))
show("asarray", lambda: np.asarray([x.flat, y.flat]))


def overlap(dtype):
    a = np.arange(4).astype(dtype).reshape(2, 2)
    a.T.flat = a
    return a


def reverse_rows():
    a = np.arange(6).reshape(2, 3).T
    a.flat = a[::-1]
    return a


for dtype in ("int64", "complex128", "<U3", object):
    show("flat transpose", lambda: overlap(dtype))
show("flat reverse rows", reverse_rows)

for m in (np.array([True, False]), np.array([[True, False], [True, False]]).T):
    f = m.flat
    if m.ndim > 1:
        next(f)
    show("bool square", lambda: np.square(f))
    show("bool positive", lambda: np.positive(f))
    show("bool sign", lambda: np.sign(f))
    print("bool cursor", f.index, f.coords)


def assign(a, f, k, v):
    f[k] = v
    return a.tolist(), f.index, f.coords


def store(a, f):
    out = np.empty(6, dtype=a.dtype)
    out[:] = f
    return out


# Indexed writes and an already F-contiguous source still read live values.
a = np.arange(4).reshape(2, 2)
show("flat slice overlap", lambda: assign(a, a.T.flat, slice(None), a))
a = np.arange(4).reshape(2, 2)
a.T.flat = a[0]
print("flat cycle overlap", a.tolist())


def check(a, b):
    f, g = a.flat, b.flat
    print(a.dtype, a.shape, isinstance(f, np.flatiter), iter(f) is f, f.base is a,
          repr(f).startswith("<numpy.flatiter object at 0x"), str(f) == repr(f))
    print(len(f), f.index, f.coords, next(f), f.index, f.coords)
    for name, op in [
        ("eq", lambda: f == g), ("ne", lambda: f != g),
        ("lt", lambda: f < g), ("le", lambda: f <= g),
        ("gt", lambda: f > g), ("ge", lambda: f >= g),
        ("scalar", lambda: f == a[0, 0]), ("ufunc", lambda: np.equal(f, g)),
        ("nested", lambda: np.array([[f, g]])), ("pair", lambda: np.asarray((f, g))),
        ("object", lambda: np.array([f, g], dtype=object)),
        ("concat", lambda: np.concatenate([f, g])), ("stack", lambda: np.stack((f, g), axis=1)),
        ("add", lambda: np.add(f, g)), ("right", lambda: f + g.copy()),
        ("left", lambda: g.copy() + f), ("times", lambda: np.multiply(f, 2)),
        ("float rows", lambda: np.array([f, g], dtype=float)),
        ("out", lambda: store(a, f)), ("copy", f.copy),
        ("protocol", lambda: f.__array__(dtype=float, copy=False)),
        ("array", lambda: np.array(f, copy=True)), ("asarray", lambda: np.asarray(f, copy=False)),
    ]:
        show(name, op)
    print("ownership", [v.flags.owndata for v in (f.copy(), f.__array__(), np.asarray(f), np.array(f))])
    print("cursor", f.index, f.coords, len(f), next(f))
    mask = np.array([True, False, True, True, False, True])
    for k in (-1, np.int32(1), np.array(2), slice(None, None, -2), slice(0, 0), Ellipsis,
              (), [2, -1, 0], np.array([[4, 3], [0, 1]]), mask, [], [True, False],
              np.array([False]), np.array([], dtype=bool), (1, 2), 6, -7, np.array([1.5])):
        show("get", lambda: f[k])
    print("remaining", list(f) == list(a.flat), f.index, f.coords, next(f, None))
    for k in (1, -1, slice(1, None, 2), [[2, 1], [4, 2]], mask, slice(None, None, -1)):
        show("set", lambda: assign(a, f, k, g[0] if isinstance(k, int) else g[:2]))
    z = f[:]
    z[0] = g[-1]
    print("independent", a.tolist(), z.tolist())
    a.flat = g[::2]
    print("cycle", a.tolist())


for dtype in ("int64", "float32", "bool", "complex128", "<U3", object):
    for transposed in (False, True):
        a = np.arange(6).astype(dtype).reshape(2, 3)
        b = np.arange(5, -1, -1).astype(dtype).reshape(2, 3)
        check(a.T if transposed else a, b.T if transposed else b)

for a in (np.arange(6), x, x[::-1], np.arange(12).reshape(2, 2, 3).T,
          np.array(4), np.empty((2, 0), dtype=int)):
    f = a.flat
    print("iterate", a.shape, [(int(v), f.index, f.coords) for v in f], len(f), bool(f))
    one = np.array(1)
    for name, op in [
        ("add", lambda: np.add(f, 1)), ("negative", lambda: np.negative(f)),
        ("reduce", lambda: np.add.reduce(f)), ("sum", lambda: np.sum(f)),
        ("shape", lambda: np.shape(f)), ("take", lambda: np.take(f, [0, -1] if a.size else [])),
        ("eq None", lambda: f == None), ("ne str", lambda: f != "1"),
        ("divmod", lambda: divmod(f, np.array(2))[0]),
        ("plus", lambda: f + one), ("minus", lambda: one - f),
        ("mul", lambda: f * np.int64(2)), ("divide", lambda: np.float64(2) / (f + one)),
        ("python", lambda: f + 1), ("two", lambda: f * f),
        ("cast", lambda: np.asarray(f, dtype=float)),
        ("nocopy", lambda: np.array(f, dtype=float, copy=False)),
        ("hash", lambda: hash(f)),
    ]:
        show(name, op)
    if a.size:
        v = np.asarray(f)
        show("write", lambda: v.__setitem__(0, 77))
        print("alias", v.flags.writeable, f[0], v[0])

a = np.broadcast_to(np.arange(3), (2, 3))
show("readonly", lambda: assign(a, a.flat, 1, 2))

z = np.array([1+2j, 1+3j, 1+4j, complex(0, np.nan)]).reshape(2, 2).T
show("complex lt", lambda: z.flat < 1+3j)
show("complex ge", lambda: np.greater_equal(z.flat, 1+3j))

# Boolean scalars act at the current cursor. A boolean array is a mask.
a = np.arange(6).reshape(2, 3).T
f = a.flat
next(f)
show("true", lambda: f[True])
show("false", lambda: f[False])
show("set true", lambda: assign(a, f, True, 42))
show("set false", lambda: assign(a, f, False, 99))
show("set empty", lambda: assign(a, f, slice(None), []))
show("set bad", lambda: assign(a, f, 1, [9]))
show("set partial", lambda: assign(a, f, [1, 6], [4, 5]))
print(a.tolist())
o = np.array([[1, 2], [3, 4]], dtype=object).T
show("negative object", lambda: np.negative(o.flat))
show("power object", lambda: o.flat ** np.array(2))

bad = np.array([1+1j, complex(1, np.nan)]).flat
with np.errstate(invalid="raise"):
    show("invalid", lambda: np.less(bad, 1+2j))
    show("masked", lambda: np.less(bad, 1+2j, where=[True, False], out=np.zeros(2, dtype=bool)))

with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always")
    show("boolean current", lambda: f[np.array(True)])
    show("legacy index", lambda: f[[2.5, 1.0]])
    print([(w.category.__name__, str(w.message)) for w in caught])
