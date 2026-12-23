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

# Concatenation uses the whole iterator, including after next(), and
# discovers object dtype from either a sequence or the iterator itself.
f = x.flat
next(f)
show("concat None", lambda: np.concatenate((f, [None, 7])))
show("concat object flat", lambda: np.concatenate(([2.5], x.astype(object).flat), axis=None))
print("concat cursor", f.index, f.coords)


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
        if name in ("add", "right", "left", "times", "float rows") and a.dtype.kind in "OU":
            continue  # (arithmetic of object arrays is refused by name, and "times" of strings has another message)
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

bad = np.array([1+1j, complex(1, np.nan)]).flat
with np.errstate(invalid="raise"):
    show("invalid", lambda: np.less(bad, 1+2j))
    show("masked", lambda: np.less(bad, 1+2j, where=[True, False], out=np.zeros(2, dtype=bool)))

with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always")
    show("boolean current", lambda: f[np.array(True)])
    show("legacy index", lambda: f[[2.5, 1.0]])
    print([(w.category.__name__, str(w.message)) for w in caught])


# Operators flatten a flatiter for comparison. Direct ufunc calls present
# the original operands to an override, even for an object loop.
class Hook:
    def __array_ufunc__(self, ufunc, method, *args, **kw):
        def describe(x):
            return x.tolist() if isinstance(x, np.ndarray) else type(x).__name__
        return ufunc.__name__, ufunc.nout, method, tuple(map(describe, args)), kw.get("out", (None,))[0] is args[0]

    def __array__(self, *args, **kw):
        raise AssertionError("converted before dispatch")


class Reflected:
    __array_ufunc__ = None

    def __gt__(self, other):
        return type(other).__name__

    def __rdivmod__(self, other):
        return "reflected"


def inplace(a, b):
    original = a
    a += b
    return (a is original, a.tolist()) if isinstance(a, np.ndarray) else a


def store_object(k):
    a = np.empty(4, object)
    a[k] = f
    return "iterator" if a[0] is f else a.tolist()


a, h = np.arange(1, 5), Hook()
show("forward override", lambda: a - h)
show("reverse override", lambda: h - a)
show("inplace override", lambda: inplace(a.copy(), h))
show("divmod defer", lambda: divmod(a, Reflected()))
show("reverse divmod refuse", lambda: divmod(Reflected(), a))
for dt in (int, object, "<U2"):
    f = a.astype(dt).reshape(2, 2).T.flat
    next(f)
    show("flat less", lambda: f < h)
    show("flat reflected", lambda: h < f)
    show("flat defer", lambda: f < Reflected())
    show("flat ufunc", lambda: np.less(f, h))
    show("flat left", lambda: np.add(f, h))
    show("flat right", lambda: np.add(h, f))
    show("flat out", lambda: np.negative(f, out=h))
    if dt is int:  # (of object and string arrays: refused by name)
        show("flat inplace", lambda: inplace(a.astype(dt), f))
        show("flat numeric target", lambda: inplace(a.copy(), f))
        show("flat divmod", lambda: divmod(a, f))
        show("flat reverse divmod", lambda: divmod(f, a))
    show("flat scalar store", lambda: store_object(0))
    show("flat gather store", lambda: store_object([3, 2, 1, 0]))
    show("flat before bounds", lambda: store_object([1, 5]))
    print("flat after dispatch", f.index, f.coords)
    if dt is int:
        show("flat larger than output", lambda: inplace(a[:1].astype(dt), f))
show("flat cast", lambda: inplace(a.copy(), np.array([1.5]).flat))


# An override sees a flattened array. Legacy priority instead defers
# before conversion, so the reflected comparison sees the iterator.
class Priority:
    __array_priority__ = 1

    def __gt__(self, other):
        return type(other).__name__

    def __rdivmod__(self, other):
        return "reflected"


class Both(Hook, Priority):
    pass


a = np.arange(1, 7).reshape(2, 3).T
f = np.arange(1, 3).flat
for other in (Priority(), Both()):
    show("flat priority", lambda: a.flat < other)
show("flat broadcast strides", lambda: ((a < f).strides, (f - a).strides,
                                        divmod(a, f)[0].strides, divmod(f, a)[1].strides))

# Index conversion precedes writes, even through a noncontiguous view.
for dt in (np.int32, np.int64):
    a = np.array([2, 0, 1], dtype=dt)[::-1]
    show("flat index alias", lambda: assign(a, a.flat, a, [9, 8, 7]))
    print("flat after alias", a.tolist())
for key in (Ellipsis, (Ellipsis,), (0, Ellipsis)):
    a = np.arange(3)
    show("flat ellipsis", lambda: assign(a, a.flat, key, 7))


# NumPy can order a complex product even though it is not a real sign.
for dt in (np.complex64, np.complex128):
    product = dt(complex(-.4, 1.)) * dt(complex(.6, 1.))
    show("complex product", lambda: (product > 0, np.greater(np.array([product]).flat, 0).tolist()))
