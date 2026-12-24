"""The calls Sagebrush answers by a shortcut (take, .flat = values, ufuncs of small arrays, out=, full, astype with a
casting rule, setdiff1d, randint, copies), each beside the general case it must agree with: every line as NumPy's."""
import warnings
import numpy as np

warnings.simplefilter("always")


def show(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            if isinstance(r, np.ndarray):
                r = "%s %s %s c%d f%d" % (r.dtype, r.shape, r.tolist(), r.flags.c_contiguous, r.flags.f_contiguous)
            else:
                r = "%s %r" % (type(r).__name__, r)
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
    print(name, "|", r, "|", ["%s: %s" % (x.category.__name__, x.message) for x in w if x.category is not RuntimeWarning])


base = np.arange(24.0)
arrays = {"1d": base[:6].copy(), "step": base[::3], "rev": base[5::-1], "2d": base[:12].reshape(3, 4), "T": base[:12].reshape(3, 4).T,
          "sub": base.reshape(4, 6)[1:3, ::2], "i8": np.arange(5), "f4": np.arange(5, dtype="f4") / 3, "c16": np.arange(4) * (1 + 2j),
          "bool": np.array([True, False, True]), "0d": np.array(3.5), "empty": np.zeros(0), "e2": np.zeros((2, 0)), "u1": np.arange(4, dtype="u1")}
indices = {"list": [0, 1], "neg": [-1, 0], "far": [0, 40], "farneg": [-40], "int": 1, "negint": -1, "farint": 99, "npint": np.int64(1),
           "i8": np.array([1, 0, 1]), "i8 2d": np.array([[0, 1], [1, 0]]), "i8 step": np.arange(6)[::-3] % 3, "i4": np.array([0, 1], "i4"),
           "u8": np.array([0, 1], "u8"), "u1": np.array([0, 1], "u1"), "bool": np.array([True, False]), "0d": np.array(1), "none": np.zeros(0, int),
           "flist": [0.5], "f8": np.array([0.0]), "elist": [], "True": True, "wide": np.array([-7, 13, 2, 100])}
for an, a in arrays.items():
    for i, ind in indices.items():
        for mode in ("raise", "clip", "wrap"):
            for axis in ((None,) if a.ndim < 2 else (None, 0, 1, -1)):
                show("take %s %s %s %s" % (an, i, mode, axis), lambda: a.take(ind, axis=axis, mode=mode))
        show("np.take %s %s" % (an, i), lambda: np.take(a, ind))
        if isinstance(ind, np.ndarray):
            show("tuple index %s %s" % (an, i), lambda: a[ind,])
show("take out", lambda: base.take(np.array([1, 2]), out=np.zeros(2)))
show("take is a copy", lambda: (lambda a: (a.take(np.array([0, 1])).__setitem__(0, 9), a.tolist())[1])(np.arange(3)))

# a.flat = values and a.flat[slice] = values
targets = {"1d": lambda: np.zeros(7), "2d": lambda: np.zeros((3, 4)), "F": lambda: np.zeros((3, 4), order="F"), "T": lambda: np.zeros((4, 3)).T,
           "step": lambda: np.zeros((4, 6))[::2, ::-2], "i4": lambda: np.zeros((2, 3), "i4"), "c": lambda: np.zeros((2, 3), complex, order="F"),
           "b": lambda: np.zeros(5, bool), "f4": lambda: np.zeros((2, 2), "f4").T, "u1": lambda: np.zeros(5, "u1"), "0d": lambda: np.zeros(()),
           "none": lambda: np.zeros((0, 3)), "bcast": lambda: np.zeros((3, 1)), "3d": lambda: np.zeros((2, 3, 2)).transpose(1, 0, 2)}
values = {"scalar": 3, "list": [1, 2, 3], "arr": np.arange(1.0, 6), "long": np.arange(1.0, 40), "2d": np.arange(1.0, 7).reshape(2, 3), "F": np.arange(1.0, 7).reshape(2, 3).T,
          "rev": np.arange(1.0, 9)[::-1], "ints": np.arange(1, 4), "nan": np.array([np.nan, 1.5]), "cplx": np.array([1 + 2j, 3]), "empty": [], "big": [300, -1], "text": "7",
          "bool": np.array([True, False])}
for tn, make in targets.items():
    for vn, v in values.items():
        for key in (None, slice(None), slice(1, None), slice(None, None, 2), slice(1, 4), slice(None, None, -1), slice(3, 1)):
            def run():
                a = make()
                if key is None:
                    a.flat = v
                else:
                    a.flat[key] = v
                return a
            show("flat %s %s %s" % (tn, vn, key), run)
for lo in (0, 1, 2):
    def run():
        a = np.arange(8.0)
        a[lo:].flat = a[:3]
        return a
    show("flat overlap %d" % lo, run)
def run():
    a = np.arange(12.0).reshape(3, 4)
    a.flat = a.T
    return a
show("flat of its transpose", run)
def run():
    a = np.arange(6.0)
    a.flat = a[::-1]
    return a
show("flat of its reverse", run)
def run():
    a = np.zeros(3)
    a.flags.writeable = False
    a.flat = 1
show("flat read-only", run)
z = np.zeros((300, 400))
z.T.flat = np.arange(120000.0)
show("flat large", lambda: (float(z[7, 13]), float(z[299, 399]), float((z * z).sum())))
z = np.zeros(200000)
z.flat[5:] = np.arange(70000.0)
show("flat cycles", lambda: (z[:8].tolist(), z[70003:70008].tolist(), z[-3:].tolist()))

# ufuncs: small operands of every kind, and out=
ops = {"f": np.array([1.5, -2.0, np.inf, np.nan]), "f1": np.array([2.0]), "f4": np.array([0.1, 1e38, 3, 4], "f4"), "i": np.array([1, -2, 3, 2 ** 40]),
       "i1": np.array([100, -128, 5, 0], "i1"), "b": np.array([True, False, True, True]), "c": np.array([1j, 2, 0, np.nan]), "0": np.array(2.5), "0i": np.array(7),
       "2d": np.arange(8.0).reshape(2, 4), "2dF": np.arange(8.0).reshape(4, 2).T, "3": np.zeros(3), "none": np.zeros(0),
       "py2": 2, "pyf": 0.5, "pyT": True, "pyc": 1 + 1j, "big": 2 ** 70, "list": [1, 2, 3, 4], "tup": (1.5, 2, 3, 4), "np8": np.int8(3), "nf4": np.float32(0.1), "nf": np.float64(3)}
for fn in ("add", "subtract", "multiply", "true_divide", "maximum", "minimum", "less", "logical_and", "power", "bitwise_and"):
    f = getattr(np, fn)
    for xn, x in ops.items():
        for yn, y in ops.items():
            # (left out: complex logical ufuncs, comparisons of two Python integers past 64 bits, and powers whose last bit
            # or range is the platform's)
            pair = {xn, yn}
            if pair & {"c", "pyc", "big"} and fn in ("logical_and", "power", "less") or fn == "power" and pair & {"i", "0i"}:
                continue
            show("%s %s %s" % (fn, xn, yn), lambda: f(x, y))
            if fn in ("add", "true_divide", "maximum") and isinstance(x, np.ndarray) and isinstance(y, np.ndarray):
                for dt in ("f8", "i8", "f4"):
                    def run():
                        out = np.full(np.broadcast_shapes(x.shape, y.shape), 9, dt)
                        r = f(x, y, out=out)
                        return r if r is out else "another array"
                    show("%s %s %s out %s" % (fn, xn, yn, dt), run)
for fn in ("sqrt", "sin", "negative", "sign", "square", "isnan", "logical_not"):
    for xn, x in ops.items():
        # (NumPy computes sqrt and sin of 8-bit integers and bools in float16, which Sagebrush lacks)
        if xn != "big" and not (fn in ("sqrt", "sin") and xn in ("i1", "b", "pyT", "np8", "c", "pyc")) and not (fn == "sign" and xn in ("c", "pyc")):
            show("%s %s" % (fn, xn), lambda: getattr(np, fn)(x))
a = np.arange(5.0)
show("out overlaps", lambda: np.add(a[1:], a[:-1], out=a[1:]))
show("out itself", lambda: np.multiply(a, a, out=a))
def run():
    out = np.zeros(3)
    out.flags.writeable = False
    np.add(np.ones(3), np.ones(3), out=out)
show("out read-only", run)
show("out broader", lambda: np.add(np.ones(3), np.ones(3), out=np.zeros((2, 3))))
show("out reversed", lambda: np.add(np.arange(3.0), 1.0, out=np.zeros(6)[::-2]))
show("i8 wraps", lambda: np.add(np.array([2 ** 62]), np.array([2 ** 62]), out=np.zeros(1, int)))


class Wrapping:
    __array_priority__ = 5

    def __init__(self, a):
        self.a = np.asarray(a)

    def __array__(self, dtype=None, copy=None):
        return self.a

    def __array_wrap__(self, a, context=None, return_scalar=False):
        return ("wrapped", a.tolist(), None if context is None else context[0].__name__, return_scalar)


w = Wrapping([1.0, 2.0])
show("wrap add", lambda: np.add(w, 1))
show("wrap add right", lambda: np.add(np.ones(2), w))
show("wrap sqrt", lambda: np.sqrt(w))
show("wrap matmul", lambda: np.matmul(w, np.ones(2)))
show("wrap sum", lambda: np.sum(w))
show("wrap reduce", lambda: np.add.reduce(w))
show("wrap accumulate", lambda: np.add.accumulate(w))
show("wrap clip", lambda: np.clip(w, 0, 1))
show("wrap take", lambda: np.take(w, [0]))


class Refusing:
    __array_ufunc__ = None


class Taking:
    def __array_ufunc__(self, ufunc, method, *args, **kw):
        return ufunc.__name__, method, len(args), sorted(kw)


for o in (Refusing(), Taking()):
    n = type(o).__name__
    show("%s add" % n, lambda: np.add(np.ones(2), o))
    show("%s matmul" % n, lambda: np.matmul(np.ones(2), o))
    show("%s out" % n, lambda: np.add(np.ones(2), np.ones(2), out=o))
    show("%s reduce" % n, lambda: np.add.reduce(o))
m = np.arange(6.0).reshape(2, 3)
for args in ((m, m.T), (m, m), (m, np.ones(3)), (np.ones(3), np.ones(3)), (m, 2), (m, np.array(2.0)), (m.tolist(), m.T), (np.ones((2, 2, 3)), m.T), (m,), (m, m, m, m)):
    show("matmul", lambda: np.matmul(*args))
show("matmul float32", lambda: np.matmul(m.astype("f4"), m.T.astype("f4")))
show("matmul ints", lambda: np.matmul(np.arange(4).reshape(2, 2), np.arange(4).reshape(2, 2)))

# reductions and accumulations by their plain and full spellings
for an in ("1d", "2d", "i8", "f4", "c16", "bool", "0d", "empty", "e2", "u1"):
    a = arrays[an]
    for fn in ("add", "multiply", "maximum", "logical_or"):
        if fn == "logical_or" and an == "c16":
            continue
        f = getattr(np, fn)
        show("%s.reduce %s" % (fn, an), lambda: f.reduce(a))
        for ax in (0, 1, -1, None, (0,), (0, 1), np.int64(0), True, 1.0, "0"):
            show("%s.reduce %s %r" % (fn, an, ax), lambda: f.reduce(a, ax))
        show("%s.reduce %s keep" % (fn, an), lambda: f.reduce(a, keepdims=True))
        if an != "c16":
            show("%s.reduce %s dtype" % (fn, an), lambda: f.reduce(a, 0, "f4"))
        show("%s.accumulate %s" % (fn, an), lambda: f.accumulate(a))
        if a.ndim > 1:
            show("%s.accumulate %s 1" % (fn, an), lambda: f.accumulate(a, 1).tolist())
        show("%s.accumulate %s dtype" % (fn, an), lambda: f.accumulate(a, 0, float))
    show("sum %s" % an, lambda: np.sum(a))
    show("sum %s axis" % an, lambda: np.sum(a, axis=-1, keepdims=True))
    show("sum %s where" % an, lambda: np.sum(a, where=False))
    show("sum %s initial" % an, lambda: np.sum(a, initial=2))
    show("sum %s out" % an, lambda: np.sum(a, axis=0, out=np.zeros(a.shape[1:], a.dtype)))
    show("clip %s" % an, lambda: np.clip(a, 1, 3))
    show("dot %s 2.0" % an, lambda: np.dot(a, 2.0))
    show("dot %s 2" % an, lambda: np.dot(a, 2))

# full, copies, astype
for shape in (3, (2, 3), (2, 1), (0, 3), (), (2, 0), -1, (2, -1), (3, 2)):
    for fn, v in (("1d", np.arange(3.0)), ("col", np.ones((2, 1))), ("lead", np.ones((1, 1, 3))), ("one", np.array([7])), ("0d", np.array(4)), ("list", [1, 2, 3]),
                  ("none", np.zeros(0)), ("int", 5), ("wide", np.ones((2, 2, 3)))):
        for kw in ({}, {"dtype": "i4"}, {"order": "F"}, {"dtype": object}):
            show("full %s %s %s" % (shape, fn, kw), lambda: np.full(shape, v, **kw))
for an, a in arrays.items():
    for k in ("C", "F", "A", "K"):
        show("copy %s %s" % (an, k), lambda: a.copy(k))
    show("copy owns %s" % an, lambda: (a.copy().base is None, a.copy().flags.writeable))
    for dt in ("f8", float, int, np.float32, "c16", bool, "U4", object, np.dtype("f8"), np.dtype("i8"), "nonsense", None):
        for casting in ("unsafe", "safe", "same_kind", "no", "equiv", "same_value"):
            show("astype %s %s %s" % (an, dt, casting), lambda: a.astype(dt, casting=casting))
    show("astype %s own" % an, lambda: [a.astype(a.dtype, casting=c, copy=False) is a for c in ("safe", "same_kind", "unsafe")])
    show("astype %s own copy" % an, lambda: a.astype(a.dtype, casting="safe") is a)
    show("astype %s F" % an, lambda: a.astype(a.dtype, "F", "safe"))
    show("astype %s Z" % an, lambda: a.astype("U1", "Z", "safe"))
nans = np.frombuffer(np.array([0x7FF0000000000001, 0xFFF8000000000123, 0x7FF8000000000000], "u8").tobytes() if False else b"\x23\x01\x00\x00\x00\x00\xf8\xff\x00\x00\x00\x00\x00\x00\xf8\x7f", "f8")
show("copy keeps a NaN's bits", lambda: nans.copy().tobytes().hex())
show("copy of a slice keeps them", lambda: nans[:1].copy().tobytes().hex())

# setdiff1d, constructors, arange, random integers
sets = {"f": np.array([3.0, 1, np.nan, 2, np.nan, -0.0, np.inf]), "g": np.array([1.0, 0.0, np.nan]), "i": np.array([[3, 1], [2, 3]]), "j": np.array([3]), "b": np.array([True, False]),
        "f4": np.array([0.1, 0.5], "f4"), "f8": np.array([0.1, 0.5]), "none": np.array([]), "list": [5, 3, 5], "u": np.array([1, 2, 255], "u1"), "0d": np.array(3)}
for xn, x in sets.items():
    for yn, y in sets.items():
        show("setdiff1d %s %s" % (xn, yn), lambda: np.setdiff1d(x, y))
        show("setdiff1d %s %s unique" % (xn, yn), lambda: np.setdiff1d(x, y, True))
for t in (np.float64, np.bool_):
    for v in (0, 1, 2.5, True, np.float32(0.5), np.int8(0), np.array(3), np.array([0, 1]), [1, 0], (), range(2), "1", 2 ** 80, np.nan, np.zeros(2).flat):
        show("%s(%r)" % (t.__name__, "flat" if type(v).__name__ == "flatiter" else v), lambda: t(v))
for args in ((5,), (2, 5), (5, 2), (0,), (-3, 3), (True,), (2, None), (2 ** 60, 2 ** 60), (3.0,), (0, 3, 2), (1, 4, None), (0, 2.5), (np.int32(4),), (np.array(3),)):
    show("arange %r" % (args,), lambda: np.arange(*args))
    show("arange %r f4" % (args,), lambda: np.arange(*args, dtype="f4"))
for args in ((0, 10, 5), (10, None, 5), (-5, 5, (2, 3)), (0, 2 ** 32, 3), (0, 2 ** 32 + 1, 3), (0, 2 ** 40, 3), (5, 5, 2), (5, 4, 2), (0, 1, 4), (0, 10, 0), (0, 10, -1), (0, 10, None), (0, 2 ** 64, 1), (-2 ** 53 + 1, -2 ** 53 + 9, 2)):
    def run():
        r = np.random.RandomState(7)
        return np.array(r.randint(*args)).tolist(), int(r.randint(0, 1000))
    show("randint %r" % (args,), run)
    def run():
        r = np.random.default_rng(7)
        return np.array(r.integers(*args, endpoint=True)).tolist(), int(r.integers(0, 1000))
    show("integers %r" % (args,), run)


# take's bounds and exceptions, astype's order of checks, copies of empty arrays, setdiff1d's reading, scalars through .flat
def shown(f):
    try: r=f(); print(repr(r), getattr(r,'strides',''))
    except Exception as e: print(type(e).__name__, str(e).split('\n')[0])
for n in (9999991,3*10**6+1):
    for v in (-2**53+1,2**53-1,-2**52-1): shown(lambda: np.arange(n).take(np.array([v]),mode="wrap"))
shown(lambda: np.arange(5).take(np.array([-5,-10,5,0,-1,7]),mode="wrap"))
for v in (2**70,-2**70,2**63,-2**63): 
    shown(lambda: np.arange(3.).take(v)); shown(lambda: np.ones((2,2)).take(v)); shown(lambda: np.array([1,None]).take(v))
for c in ("safe","same_kind","unsafe","no"):
    for d in ("foo","f8","i4"): shown(lambda: np.arange(3.).astype(d,order="Z",casting=c))
class D:
    n=0
    @property
    def dtype(s): D.n+=1; return np.dtype("i4")
for c in ("safe","same_kind","unsafe","no","equiv","same_value"):
    for o in "KZ":
        D.n=0; shown(lambda: np.arange(3).astype(D(),casting=c,order=o)); print(c,o,D.n)
for d in (None,"i4","f4","c16",bool,float,int,np.int8,np.dtype("f8"),"f8"): shown(lambda: np.arange(3).astype(d).dtype)
shown(lambda: np.arange(5)[3:3].copy()); shown(lambda: np.array(np.arange(5.)[2:2])); shown(lambda: np.arange(5)[1:4].copy())
class A:
    def __init__(s,k): s.k=k
    def __array__(s,dtype=None,copy=None): print("read",s.k); return np.array([1])
shown(lambda: np.setdiff1d(np.array([None,1],object),A("b")))
for u in (False,True): shown(lambda: np.setdiff1d(A("a"),A("b"),u)); shown(lambda: np.setdiff1d([3,1,2],A("b"),u)); shown(lambda: np.setdiff1d([3.,np.nan,1],[1.],u))
for dt in ("f8","f4","i8","i2","c16","c8","?","u1"):
    for sh in ((3,4),(40,),(2,3,3)):
        for v in (1,[1,0],[0,1,1],list(range(2))*20):
            a=np.zeros(sh,dt); a.flat=v; print(a.tolist()); b=np.zeros(sh,dt); b.flat[1:]=v; print(b.tolist())
            c=np.zeros(sh,dt).T; c.flat=v; print(c.tolist()); e=np.zeros((6,)+sh,dt)[::2]; e.flat[2:-1]=v; print(e.tolist())
a=np.zeros(4); a.flat=np.nan; print(a); a.flat[1:3]=-0.0; print(a); a=np.zeros(200000); a.flat=3; print(a.sum()); a.flat[7:]=[1,2]; print(a.sum())
for v in (0.0,-0.0,1.0,2,True,1.5,float("inf"),float("nan"),np.float64(3.0),np.float32(.1),10**20,2**63,"4"):
    def f(): a=np.zeros((2,3)); a.flat=v; b=np.zeros(5); b[1:4].flat[1:]=v; c=np.arange(6.).reshape(2,3); c.flat[2:4]=v; print(a.tolist(),b.tolist(),c.tolist()); return np.signbit(a[0])
    shown(f)


# .flat of targets whose last axis has length 1 (its stride says nothing), inside a larger array that must stay as it is
for dt in ("f8", "f4", "i8", "i2", "c16", "c8", "?", "u1"):
    for name, view in (("b[:1].T", lambda b: b[:1].T), ("b[0][:, None]", lambda b: b[0][:, None]), ("b[:, :1]", lambda b: b[:, :1]),
                       ("b[:3, None]", lambda b: b[:3, None]), ("b.T[1:2].T", lambda b: b.T[1:2].T), ("b[1:2, :1]", lambda b: b[1:2, :1]),
                       ("b[1][None, :, None]", lambda b: b[1][None, :, None]), ("b[:, None, :1]", lambda b: b[:, None, :1])):
        for shape in ((4, 3), (3, 40)):
            for v in (1, [1, 0], [1, 1, 0], list(range(2)) * 12, 2.5, np.arange(3)):
                b = np.zeros(shape, dt)
                view(b).flat = v
                print(dt, name, shape, b.astype("c16").ravel().tolist() if v is not None else None)
                b = np.zeros(shape, dt)
                view(b).flat[1:] = v
                print(b.ravel().tolist())


class Unreadable:
    def __array__(self, dtype=None, copy=None):
        raise RuntimeError("read")


shown(lambda: np.setdiff1d(Unreadable(), [1], np.array([1, 2])))
shown(lambda: np.setdiff1d(Unreadable(), [1], True))
for v in ([1, 2], [], [[0, 1], [2, 0]], [-1], [9], [1.0], [True]):
    shown(lambda: np.arange(5.).take(v))
    shown(lambda: np.arange(6).reshape(2, 3).T.take(v))

import warnings
for d in (float, "i4", complex, bool, "f4"):
    for n in (0, 2):
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            print(n, np.zeros(n, complex).astype(d, casting="same_value").dtype, [str(x.message) for x in w])
for a in (np.arange(3), np.arange(3.)[::2], np.zeros(0), np.arange(4, dtype="f4")[::-1]):
    for d in (None, int, "f4", complex, np.dtype("i2"), bool, "U3", object):
        for v in (0, 2.5, 7, True, -1):
            shown(lambda: np.full_like(a, v, dtype=d))
        shown(lambda: np.ones_like(a, dtype=d))
        shown(lambda: np.zeros_like(a, dtype=d))
for a, b in ((np.arange(3), np.arange(3)), (np.ones((2, 3)), np.ones((3, 2))), (np.ones((2, 2)), np.ones(2)),
             (np.ones(2), np.ones(3)), (np.ones(0), np.ones(0)), (np.ones(2, "c8"), np.ones(2, "f4")), (np.array([True, False]), np.array([True, True]))):
    shown(lambda: a @ b)
    shown(lambda: type(a @ b).__name__)
for o in ("K", "C", "F", "A", "k", "f", b"C", "Z", None, 1):
    for x in ([1, 2], [[1, 2], [3, 4]], np.arange(6).reshape(2, 3).T):
        shown(lambda: np.array(x, order=o))
        shown(lambda: np.asarray(x, order=o))
        shown(lambda: np.asarray(x, dtype="f4", order=o))

for dt in ("f8", "f4", "i8", "u1", "?", "c16"):
    for sh in ((), (0,), (5,), (2, 3), (0, 3), (70000,)):
        for k in (None, 0, -1):
            x = np.zeros(sh, dt)
            if k is not None and x.size:
                x.reshape(-1)[k] = 1
            for y in (x, 1 - x.real.astype("f8")):
                print(np.any(y), np.all(y), type(np.any(y)).__name__, y.any(keepdims=True).shape, np.all(y.T[::-1]) if y.ndim else None)
print(np.any([np.nan]), np.all(np.array([np.nan, np.inf])), np.any(np.array([-0.0])), np.any(np.array(["", "a"])), np.all(np.array([""])))
for l in ([0.1, 2.0], [1, 2], [1.5, 2], [1e39], [3.4028235e38], [3.4028235677973366e38], [np.nan, -np.inf], [-0.0, 1e-46], [True, 1.5], (0.1, 0.2), [np.float64(0.1), 0.3], [np.float32(0.1)], []):
    for d in ("f4", np.float32, np.dtype("f4"), "f8", float, "i4", "c8", bool, int):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            shown(lambda: np.array(l, dtype=d))
            shown(lambda: np.asarray(l, d))


class Two:
    def __index__(self):
        return 2


class Order(str):
    pass


for nd in (0, 1, 2, 4, 64, 65, -1, -70, 2.0, 2.5, True, None, "2", Two(), 2**31, -2**31 - 1, 2**70, np.int64(3), np.float64(2)):
    for x in ([1, 2, 3], base[:6].reshape(2, 3).T, base[::5], 5):
        shown(lambda: np.array(x, ndmin=nd).shape)
        shown(lambda: np.array(x, ndmin=nd).strides)
for o in ("C", "F", "A", "K", "c", "f", b"F", Order("F"), Order("x"), "", "CF", None, 1, ["F"], np.str_("F")):
    for x in ([[1, 2], [3, 4]], base[:6].reshape(2, 3), base[:6].reshape(2, 3).T, base[:6].reshape(2, 3)[:, ::2]):
        shown(lambda: np.array(x, order=o))
        shown(lambda: np.array(x, order=o, ndmin=3).strides)

# what the shortcuts must leave to the general case: a view too large to copy, a bool that isn't 0 or 1 in its buffer,
# and an argument that only compares equal to the default
wide = lambda n, dt: np.broadcast_to(np.array([1], dt), (n,))
for dt in ("f8", "i8", "c16"):
    show("same_value, a view past memory %s" % dt, lambda: wide(2 ** 55, dt).astype("f4", casting="same_value").shape)
odd = np.frombuffer(b"\x02\x03\x00", dtype=bool)
for name, f in (("copy", lambda: odd.copy()), ("array", lambda: np.array(odd)), ("astype", lambda: odd.astype(bool)), ("part", lambda: odd[1:].copy())):
    show("odd bools, " + name, lambda: f().astype(int))
show("odd bools, unique", lambda: np.unique(odd))
show("odd bools, sum", lambda: odd.copy().sum())


class Loose(str):
    def __eq__(self, other):
        return True
    __hash__ = str.__hash__


a3 = np.arange(3)
for mode in (np.array("raise"), Loose("clip"), Loose("wrap"), np.str_("x"), np.str_("clip"), b"raise", None, 2):
    show("take, mode %s" % type(mode).__name__, lambda: a3.take(1, mode=mode))
    show("take 7, mode %s" % type(mode).__name__, lambda: a3.take([7], mode=mode))
for order in (np.array("K"), Loose("C"), b"K", None, "k", 0):
    show("full_like, order %s" % type(order).__name__, lambda: np.full_like(a3, 4, order=order))
    for make in (np.zeros_like, np.ones_like, np.empty_like):
        show("%s, order %s" % (make.__name__, type(order).__name__), lambda: make(a3, dtype="f8", order=order).shape)
# (runs longer than one bounded piece)
big = np.zeros((2, 70000))
big[:, ::2].flat = np.arange(70000.0)
show("long strided runs", lambda: (big[0, -2:].tolist(), big[1, -2:].tolist(), big.sum()))
big[:, ::2].flat = 3
show("long strided runs, one value", lambda: (big[0, -2:].tolist(), big[1, -2:].tolist(), big.sum()))


# arrays over a buffer's own bytes: swapped, misaligned, overlapping or read-only ones, left to the general case
def over():
    f = np.arange(1.0, 7.0)
    yield ">f8", np.ndarray((5,), ">f8", bytearray(f.astype(">f8").tobytes()))
    yield "odd f8", np.ndarray((5,), "f8", bytearray(b"\0" * 3 + f.tobytes()), offset=3)
    yield "back f8", np.ndarray((5,), "f8", bytearray(f.tobytes()), offset=32, strides=(-8,))
    yield "odd f4", np.ndarray((5,), "f4", bytearray(b"\0" + f.astype("f4").tobytes()), offset=1)
    yield ">f4", np.array([1.5, 0.0, -2.5], ">f4")
    yield ">i4", np.frombuffer(bytearray(np.arange(-2, 4).astype(">i4").tobytes()), ">i4")
    yield "odd i8", np.ndarray((5,), "i8", bytearray(b"\0" * 5 + np.arange(6).tobytes()), offset=5)
    yield "overlap", np.ndarray((5,), "i4", bytearray(range(24)), strides=(2,))
    yield "2d >f8", np.ndarray((2, 3), ">f8", bytearray(f.astype(">f8").tobytes()))
    yield "bytes", np.frombuffer(f.tobytes(), "f8", 5)


def raw(name, f):
    # (the result's byte order and bytes too)
    def g():
        r = f()
        return (r.dtype.str, r.shape, r.tolist(), r.tobytes()) if isinstance(r, np.ndarray) else r
    show(name, g)


def after(make, change):
    a = make()
    change(a)
    return a


reads = {"copy": lambda a: a.copy(), "array": lambda a: np.array(a), "asarray f8": lambda a: np.asarray(a, "f8"), "a is": lambda a: np.asarray(a) is a,
         "a[1]": lambda a: a[1], "a[[1, 0]]": lambda a: a[np.array([1, 0])], "a[>i4]": lambda a: a[np.array([1, -1], ">i4")], "take": lambda a: a.take(np.array([1, 0], ">i8")),
         "wrap": lambda a: a.take(np.array([-7, 13], ">i8"), mode="wrap"), "clip mode": lambda a: a.take([-7, 13], mode="clip"), "a[a > 1]": lambda a: a[a > 1],
         "flat[1:]": lambda a: a.flat[1:], "sum": lambda a: a.sum(), "max": lambda a: a.max(), "argmin": lambda a: a.argmin(), "any": lambda a: a.any(), "all": lambda a: np.all(a),
         "cumsum": lambda a: a.cumsum(), "a + a": lambda a: a + a, "2 * a": lambda a: 2 * a, "a < 2": lambda a: a < 2, "add out": lambda a: np.add(a, a, out=np.zeros_like(a)),
         "round": lambda a: np.round(a, 1), "clip": lambda a: np.clip(a, 1, 3), "astype f4": lambda a: a.astype("f4"), "astype >f8": lambda a: a.astype(">f8", casting="safe", copy=False),
         "same_value": lambda a: a.astype("f4", casting="same_value"), "setdiff1d": lambda a: np.setdiff1d(a, a[:1]), "full_like": lambda a: np.full_like(a, 2), "dot": lambda a: np.dot(a, 2)}
writes = {"flat = 1.5": lambda a: setattr(a, "flat", 1.5), "flat = list": lambda a: setattr(a, "flat", [1, 2]), "flat = a[::-1]": lambda a: setattr(a, "flat", a[::-1]),
          "fill": lambda a: a.fill(3), "a[1:] = a[:-1]": lambda a: a.__setitem__(slice(1, None), a[:-1]), "a[:] = a[::-1]": lambda a: a.__setitem__(slice(None), a[::-1]),
          "add out=a": lambda a: np.add(a, a, out=a), "add out=a[::-1]": lambda a: np.add(a, a, out=a[::-1])}
for k, (name, _) in enumerate(over()):
    make = lambda: list(over())[k][1]
    for f in reads:
        raw("%s: %s" % (name, f), lambda: reads[f](make()))
    for f in writes:
        raw("%s: %s" % (name, f), lambda: after(make, writes[f]))

# a copy of a view in the other byte order holds that order's bytes, whatever writes it next
for d in ("f8", "f4", "i4", "u2", "c16"):
    make = lambda: np.arange(4).astype(d).view(">" + d).copy()
    for f in ("flat = 1.5", "flat = list", "fill"):
        if d[0] in "fc" or f != "flat = 1.5":
            raw("view >%s copied: %s" % (d, f), lambda: after(make, writes[f] if f != "flat = list" else lambda a: setattr(a, "flat", [1, 2, 3, 4])))
