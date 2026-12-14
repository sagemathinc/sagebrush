# np.array(copy=None|False|True), np.asarray (dtype, order, copy), np.asanyarray and ndarray.astype(copy=False) as
# NumPy 2's: the input itself where no copy is needed (its dtype the one asked for, its layout satisfying the order),
# so writes through the result reach it; else a copy laid out as the order asks (but K: see desc); copy=False refused
# where a copy is needed (np.array and asarray; astype copies); ndmin a view with axes in front (#14615, found by
# the NumPy differential fuzzer, #14608)
import numpy as np

# (the fuzzer's repro: b is a, and b += 1 writes a)
a = np.array([1, 2]); b = np.array(a, copy=None); b += 1
print("repro", a, b is a)
a = np.array([1, 2]); b = a.astype(a.dtype, copy=False); b += 1
print("repro astype", a, b is a)
a = np.array([1.0, 2.0]); b = np.asarray(a, dtype=np.float64, copy=False); b[0] = 7
print("repro asarray", a, b is a)
a = np.array([1, 2]); b = np.array(a); b += 1
print("copy=True", a, b is a)


def shares(a, r):
    # (whether r is a's memory: a write through r seen in a, then undone)
    if not isinstance(a, np.ndarray) or a.size == 0 or r.size == 0:
        return None
    old = a.copy()
    r[(0,) * r.ndim] = 99
    s = not (a == old).all()
    a[...] = old
    return s


def desc(a, r, kish):
    # (a copy's layout shown where Sagebrush lays it out as NumPy does: order C, F and A, and K of a C-contiguous
    # input; K's copy of another is C-contiguous here, where NumPy keeps the input's axis order, as a copy that isn't
    # C-contiguous would have a read-only .flat)
    s = "is=%s share=%s dt=%s own=%s shape=%s" % (r is a, shares(a, r), r.dtype, r.flags.owndata, r.shape)
    if r is a or shares(a, r) or not kish or not isinstance(a, np.ndarray) or a.flags.c_contiguous:
        s += " C=%s F=%s strides=%s" % (r.flags.c_contiguous, r.flags.f_contiguous, r.strides)
    return s


def run(label, f, a, kish=True):
    try:
        print(label, desc(a, f(), kish))
    except Exception as e:
        print(label, type(e).__name__, e)


def inputs():
    yield "C", np.arange(6.0).reshape(2, 3)
    yield "F", np.asfortranarray(np.arange(6.0).reshape(2, 3))
    yield "T", np.arange(6.0).reshape(2, 3).T
    yield "strided", np.arange(12.0).reshape(3, 4)[:, ::2]
    yield "rev", np.arange(4.0)[::-1]
    yield "1d", np.arange(3)
    yield "0d", np.array(5)
    yield "row", np.arange(3.0).reshape(1, 3)
    yield "3dperm", np.arange(24.0).reshape(2, 3, 4).transpose(1, 2, 0)
    yield "view", np.arange(10, dtype=np.int32)[2:8].reshape(2, 3)
    yield "bool", np.array([[True, False], [False, True]])[:, ::-1]
    yield "c128", np.arange(4.0).reshape(2, 2).astype(complex).T


for name, a in inputs():
    for dt in [None, a.dtype, a.dtype.str, "float32", "int64"]:
        for order in ["K", "A", "C", "F"]:
            for copy in [None, False, True]:
                # (np.array's A with a cast lays the copy out as K)
                kish = order == "K" or (order == "A" and dt is not None and np.dtype(dt) != a.dtype)
                run("array %s dt=%s o=%s c=%s" % (name, dt, order, copy), lambda: np.array(a, dtype=dt, copy=copy, order=order), a, kish)
                run("asarray %s dt=%s o=%s c=%s" % (name, dt, order, copy), lambda: np.asarray(a, dtype=dt, copy=copy, order=order), a, kish)
                run("asanyarray %s dt=%s o=%s c=%s" % (name, dt, order, copy), lambda: np.asanyarray(a, dtype=dt, copy=copy, order=order), a, kish)
                run("astype %s dt=%s o=%s c=%s" % (name, dt, order, copy), lambda: a.astype(a.dtype if dt is None else dt, order=order, copy=copy), a, order == "K")
        for nd in [0, 1, 3, 4]:
            for copy in [None, False, True]:
                run("ndmin %s dt=%s nd=%d c=%s" % (name, dt, nd, copy), lambda: np.array(a, dtype=dt, copy=copy, ndmin=nd), a)
    for subok in [False, True]:
        for copy in [None, False, True]:
            run("subok %s %s c=%s" % (name, subok, copy), lambda: np.array(a, copy=copy, subok=subok), a)
            run("astype-subok %s %s c=%s" % (name, subok, copy), lambda: a.astype(a.dtype, subok=subok, copy=copy), a)
    run("asarray-default %s" % name, lambda: np.asarray(a), a)
    run("asarray-dtype %s" % name, lambda: np.asarray(a, dtype=np.float32), a)
    run("asanyarray-default %s" % name, lambda: np.asanyarray(a), a)
    run("astype-order-None %s" % name, lambda: a.astype(np.float64, order=None, copy=False), a)
    run("astype-order-C %s" % name, lambda: a.astype(np.float32, order="C"), a, False)
    run("astype-order-F %s" % name, lambda: a.astype(np.float32, order="F"), a, False)
    run("array-order-None %s" % name, lambda: np.array(a, order=None, copy=None), a)

# (ndmin's views: their base the array (or its own base), writes through them reaching it)
for name, a in inputs():
    for copy in [None, False]:
        r = np.array(a, copy=copy, ndmin=a.ndim + 2)
        print("ndmin-base", name, copy, r.base is a or (a.base is not None and r.base is a.base), r.flags.owndata)
        r[(0,) * r.ndim] = 42
        print("ndmin-write", name, copy, a.flat[0] == 42)

# (Python data: always copied, so copy=False refused; order F lays a new array out in Fortran order)
for obj in [[1, 2], (1.0, 2.0), 3, 2.5, np.float64(1.5), np.int64(3), [[1, 2], [3, 4]], [[1.5, 2], [3, 4j]]]:
    for copy in [None, False, True]:
        for order in ["K", "C", "F", "A"]:
            run("py %r c=%s o=%s" % (obj, copy, order), lambda: np.array(obj, copy=copy, order=order), None)
            run("pyasarray %r c=%s o=%s" % (obj, copy, order), lambda: np.asarray(obj, copy=copy, order=order), None)

# (the arguments as NumPy reads them)
a = np.arange(6.0).reshape(2, 3)
for f in ["np.array(a, order='c', copy=None) is a", "np.array(a, order='f', copy=None).flags.f_contiguous", "np.array(a, order='x')",
          "np.array(a, order=b'F').flags.f_contiguous", "np.array(a, order=1)", "np.array(a, order='KK')", "np.array(a, copy='yes')",
          "np.asarray(a, copy='yes')", "a.astype(float, copy='yes') is a", "a.astype(float, copy=None) is a", "a.astype(float, order='x')",
          "np.asarray(a, order='x')", "np.asanyarray(a, order=1)", "np.array(a, order=None, copy=None) is a", "a.astype(float, copy=0) is a",
          "np.asarray(a, copy=0) is a", "np.array(a, copy=1) is a", "np.asanyarray(a, dtype=float, order='C', copy=False) is a",
          "np.array(a, like=None, copy=None) is a", "np.array(a, dtype=np.float64, copy=False, order='F')",
          "np.asarray(a.T, dtype=float, order='C', copy=False)", "np.array(a[:, ::2], copy=False, order='F')",
          "np.array(a, dtype=np.float32, copy=False)", "np.array(np.arange(3), dtype=np.int64, copy=False).flags.owndata"]:
    try:
        print(f, "->", repr(eval(f)))
    except Exception as e:
        print(f, "->", type(e).__name__, e)

# (in-place work through the result reaches the input: NumPy code that relies on no-copy semantics)
a = np.zeros((2, 3)); np.asarray(a)[0] = 1; np.array(a, copy=None)[1, 0] = 2; a.astype(float, copy=False)[1, 1] = 3
np.asanyarray(a, order="C")[1, 2] = 4; np.array(a, copy=False, ndmin=3)[0, 0, 1] = 5
print(a)
f = np.asfortranarray(np.zeros((2, 2))); np.asarray(f, order="F", copy=False)[0, 1] = 1; f.astype(f.dtype, order="A", copy=False)[1, 0] = 2
np.asarray(f, order="C")[1, 1] = 3
print(f)
v = np.arange(12.0).reshape(3, 4)[:, 1::2]; np.array(v, copy=None)[0, 0] = -1; np.asarray(v, order="C")[2, 1] = -2; v.astype(v.dtype, order="A", copy=False)[1, 1] = -3
print(v)

# (string arrays: the array itself with no dtype, its own dtype or an unsized one; another size a new array)
s = np.array(["ab", "c"])
for f in ["np.array(s, copy=None) is s", "np.array(s, copy=False) is s", "np.array(s) is s", "np.array(s, dtype='U', copy=None) is s",
          "np.array(s, dtype=s.dtype, copy=None) is s", "np.array(s, dtype='<U3', copy=False)", "np.array(s, dtype='<U3', copy=None)",
          "s.astype('<U2', copy=False) is s", "s.astype(str, copy=False) is s", "s.astype('<U4', copy=False) is s", "np.asarray(s) is s",
          "np.array(s, ndmin=2, copy=None).base is s", "np.array(np.arange(3), dtype=object, copy=False)",
          "np.array(np.arange(3.0), dtype=str, copy=False)", "np.array(s, dtype=float, copy=False)"]:
    try:
        print(f, "->", repr(eval(f)))
    except Exception as e:
        print(f, "->", type(e).__name__, e)
t = np.array(s, copy=None); t[0] = "zz"; print(s)

# (a copy written through .flat, the input left alone: np.tile's all-ones copy and astype's)
m = np.array([[1, 2], [3, 4]])
for tag, mk in [("array(m.T)", lambda: np.array(m.T)), ("asarray(m.T, float)", lambda: np.asarray(m.T, dtype=float)),
                ("m.T.astype(float)", lambda: m.T.astype(float)), ("m.T.astype(int)", lambda: m.T.astype(int)),
                ("array(m[:, ::-1], ndmin=3)", lambda: np.array(m[:, ::-1], ndmin=3)), ("tile(m.T, 1)", lambda: np.tile(m.T, 1))]:
    r = mk()
    r.flat[0] = 99
    print(tag, "->", r.tolist(), m.tolist())

# (ndmin's axes in front with an order: their stride the itemsize for order F, a 0-d array or an F-ordered one, else
# the first axis's extent; K and A shown where nothing is copied, or the input is C-contiguous)
ins = {"1d": np.arange(3.0), "0d": np.array(5.0), "row": np.arange(3.0).reshape(1, 3), "C": np.arange(6.0).reshape(2, 3),
       "F": np.asfortranarray(np.arange(6.0).reshape(2, 3)), "rev": np.arange(4.0)[::-1], "strided": np.arange(12.0).reshape(3, 4)[:, ::2],
       "empty": np.zeros((0, 3)), "col": np.arange(3.0).reshape(3, 1), "bcast": np.broadcast_to(np.arange(3.0), (2, 3))}
for name, a in ins.items():
    for o in "KACF":
        for c in [None, True]:
            for dt in [None, "float32"]:
                if o in "KA" and (dt is not None or c) and not a.flags.c_contiguous:
                    continue
                try:
                    r = np.array(a, ndmin=3, order=o, copy=c, dtype=dt)
                    print("ndmin-order", name, o, c, dt, r.strides, r.flags.c_contiguous, r.flags.f_contiguous)
                except Exception as e:
                    print("ndmin-order", name, o, c, dt, type(e).__name__, e)
