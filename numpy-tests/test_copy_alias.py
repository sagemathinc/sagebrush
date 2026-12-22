# np.array(copy=None|False|True), np.asarray (dtype, order, copy), np.asanyarray and ndarray.astype(copy=False) as
# NumPy 2's: the input itself where no copy is needed (its dtype the one asked for, its layout satisfying the order),
# so writes through the result reach it; else a copy laid out as the order asks; copy=False refused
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


def desc(a, r):
    # Check the layout of copies too, including K and A casts of permuted inputs.
    s = "is=%s share=%s dt=%s own=%s shape=%s" % (r is a, shares(a, r), r.dtype, r.flags.owndata, r.shape)
    return s + " C=%s F=%s strides=%s" % (r.flags.c_contiguous, r.flags.f_contiguous, r.strides)


def run(label, f, a):
    try:
        print(label, desc(a, f()))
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
                run("array %s dt=%s o=%s c=%s" % (name, dt, order, copy), lambda: np.array(a, dtype=dt, copy=copy, order=order), a)
                run("asarray %s dt=%s o=%s c=%s" % (name, dt, order, copy), lambda: np.asarray(a, dtype=dt, copy=copy, order=order), a)
                run("asanyarray %s dt=%s o=%s c=%s" % (name, dt, order, copy), lambda: np.asanyarray(a, dtype=dt, copy=copy, order=order), a)
                run("astype %s dt=%s o=%s c=%s" % (name, dt, order, copy), lambda: a.astype(a.dtype if dt is None else dt, order=order, copy=copy), a)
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
    run("astype-order-C %s" % name, lambda: a.astype(np.float32, order="C"), a)
    run("astype-order-F %s" % name, lambda: a.astype(np.float32, order="F"), a)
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
# the first axis's extent)
ins = {"1d": np.arange(3.0), "0d": np.array(5.0), "row": np.arange(3.0).reshape(1, 3), "C": np.arange(6.0).reshape(2, 3),
       "F": np.asfortranarray(np.arange(6.0).reshape(2, 3)), "rev": np.arange(4.0)[::-1], "strided": np.arange(12.0).reshape(3, 4)[:, ::2],
       "empty": np.zeros((0, 3)), "col": np.arange(3.0).reshape(3, 1), "bcast": np.broadcast_to(np.arange(3.0), (2, 3))}
for name, a in ins.items():
    for o in "KACF":
        for c in [None, True]:
            for dt in [None, "float32"]:
                try:
                    r = np.array(a, ndmin=3, order=o, copy=c, dtype=dt)
                    print("ndmin-order", name, o, c, dt, r.strides, r.flags.c_contiguous, r.flags.f_contiguous)
                except Exception as e:
                    print("ndmin-order", name, o, c, dt, type(e).__name__, e)


def show(f, env=None):
    try:
        print(f, "->", repr(eval(f, globals(), env or {})))
    except Exception as e:
        print(f, "->", type(e).__name__, str(e).splitlines()[0])


# (.flat item assignment writes through any layout, in C order: an F-ordered copy, astype's F and A ones, a transposed
# view, a reversed one, string and object ones; an int, a slice, an index list, a mask, an augmented assignment)
def flat_write(tag, mk, key, val, base=None):
    r = mk()
    try:
        r.flat[key] = val
        print("flat-write", tag, "->", r.tolist(), None if base is None else base.tolist())
    except Exception as e:
        print("flat-write", tag, "->", type(e).__name__, e)


m = np.array([[1, 2], [3, 4]])
flat_write("array F", lambda: np.array(m, order="F"), 1, 9)
flat_write("asarray F", lambda: np.asarray(m, order="F", dtype=float), -1, 9)
flat_write("astype F", lambda: m.astype(float, order="F"), 1, 9)
flat_write("astype A of T", lambda: m.T.astype(float, order="A"), 1, 9)
flat_write("complex F", lambda: np.array(m, dtype=complex, order="F"), 2, 1j)
base = np.arange(6.0).reshape(2, 3)
flat_write("T int", lambda: base.T, 1, -1, base)
flat_write("T slice", lambda: base.T, slice(2, 5), [7, 8, 9], base)
flat_write("T list", lambda: base.T, [0, 5], -2, base)
flat_write("T mask", lambda: base.T, np.array([True, False, True, False, False, True]), 0, base)
flat_write("rev", lambda: base[:, ::-1], 0, 50, base)
flat_write("str T", lambda: np.array([["a", "b"], ["c", "d"]]).T, 1, "z")
flat_write("obj T", lambda: np.array([[1, "b"], [None, 2]], dtype=object).T, 1, "z")
ro = np.arange(4.0).reshape(2, 2).T; ro.flags.writeable = False
try:
    ro.flat[0] = 1
except ValueError:
    print("flat-write read-only refused", ro.tolist())
b = np.arange(6.0).reshape(2, 3)
try:
    b.T.flat[1] += 100
    print("flat-iadd", b.tolist())
except ValueError as e:
    print("flat-iadd", e)


# (a kept .flat of a non-C array, the array written after it was made: an assignment through it writes only the
# elements its key assigns, the later write kept, and its reads see the array as it is now (#14787))
def kept_flat(tag, mk, write, key, val):
    a = mk()
    f = a.flat
    write(a)
    try:
        f[key] = val
        print("kept-flat", tag, "->", a.tolist())
    except Exception as e:
        print("kept-flat", tag, "->", type(e).__name__, e)


def w00(a):
    a[(0,) * a.ndim] = -5


def T24():
    return np.arange(1, 25).reshape(4, 6).T


kept_flat("repro slice", T24, w00, slice(1, 3), 77)
kept_flat("list", T24, w00, [1, 2], 77)
kept_flat("array", T24, w00, np.array([1, 2]), 77)
kept_flat("mask", T24, w00, np.arange(24) == 3, 77)
kept_flat("int", T24, w00, 1, 77)
kept_flat("slice vec", T24, lambda a: a.__setitem__((3, 3), -6), slice(20, 23), [1, 2, 3])
kept_flat("step", T24, lambda a: a.__setitem__((slice(None), 1), 0), slice(None, None, 5), -1)
kept_flat("F float", lambda: np.asfortranarray(np.arange(6.0).reshape(2, 3)), w00, slice(4, None), 9.5)
kept_flat("rev", lambda: np.arange(6).reshape(2, 3)[:, ::-1], w00, [3, 4], 0)
kept_flat("complex F", lambda: np.asfortranarray(np.array([[1 + 1j, 2], [3, 4]])), lambda a: a.__setitem__((1, 1), 9), slice(0, 1), 0)
kept_flat("str T", lambda: np.array([["a", "c"], ["b", "d"]]).T, lambda a: a.__setitem__((1, 1), "z"), slice(0, 1), "q")
kept_flat("obj T", lambda: np.array([[1, 3], [2, 4]], dtype=object).T, lambda a: a.__setitem__((1, 1), "z"), [0], "q")
a = T24(); f = a.flat; a[0, 0] = -5; a[0, 1] = -9
print("kept-flat read", f[0], f[0:2].tolist(), f[[1, 0]].tolist(), [int(x) for x in f][:3])
a = T24(); f = a.flat; a[...] = 0; f[1:3] = f[0:2] + 1
print("kept-flat rhs", a.ravel()[:4].tolist())
a = T24(); f = a.flat; g = f[0:3]; f[0:3] = 5
print("kept-flat item copy", g.tolist(), a.ravel()[:4].tolist())
# (a sequence into one item through .flat of a non-C array: NumPy's ValueError for numbers and strings, by its truth
# for bool, the item itself for object)
for lab, mk, v in [("int arr", T24, np.array([5])), ("int list", T24, [5]), ("float tuple", lambda: np.arange(1.0, 25).reshape(4, 6).T, (5.0,)),
                   ("str arr", lambda: np.array([["a", "b"], ["c", "d"]]).T, np.array(["z"])),
                   ("bool arr", lambda: np.ones((2, 3), bool).T, np.array([False])),
                   ("obj list", lambda: np.array([[1, 2], [3, 4]], dtype=object).T, [5])]:
    for key in [1, (1,), -1]:
        a = mk()
        try:
            a.flat[key] = v
            print("flat-item-seq", lab, key, a.tolist())
        except ValueError as e:
            print("flat-item-seq", lab, key, "ValueError", e)

# (string and object arrays: kept only where their layout satisfies the order, as number arrays are; their copies laid
# out as the order asks, F too)
for dt in [str, object]:
    sa = np.array(["a", "b"], dtype=dt)[::-1]
    sm = np.array([["a", "b"], ["c", "d"]], dtype=dt)
    for f in ["(lambda b: (b is sa, sa.tolist()))(sa.astype(sa.dtype, order='A', copy=False))", "np.array(sa, order='C', copy=False)",
              "np.array(sa, order='C', copy=None) is sa", "np.array(sm, order='F', copy=None) is sm", "np.array(sm, order='F', copy=False)",
              "np.array(sm, order='F', copy=True).strides", "np.array(sm, order='F', copy=None).strides", "sm.astype(sm.dtype, order='F').strides",
              "np.array(sm.T, order='C', copy=None).strides", "np.array(sm.T, order='A', copy=True).strides", "np.array(sm.T, copy=False) is sm.base",
              "np.array(sm.T, order='F', copy=False).base is sm", "np.asarray(sm.T, order='C').flags.c_contiguous", "sm.T.astype(sm.dtype, order='C', copy=False).strides",
              "(lambda r: (r.flags.owndata, r.base is None))(np.array(sm, order='F'))", "np.array(sm, dtype='bogus', copy=False)"]:
        show(f, {"sa": sa, "sm": sm})

# (an equivalent dtype that is another descriptor: a new view, so the input's flags are its own; the array's own
# descriptor, an unsized string one or str: the array itself)
for a, dt in [(np.arange(2), "q"), (np.array(["ab"]), np.dtype("U2")), (np.array(["ab"]), "U2")]:
    r = np.array(a, dtype=dt, copy=None); r.flags.writeable = False
    print("equivalent", a.dtype, dt, r is a, r.base is a, a.flags.writeable)
s = np.array(["ab"])
for f in ["np.asarray(s, s.dtype) is s", "np.asanyarray(s, str) is s", "np.asarray(s, 'U2').base is s", "np.asarray(s, 'U') is s",
          "np.dtype('U2') is np.dtype('U2')", "np.dtype('U2') == s.dtype", "np.dtype(s.dtype) is s.dtype", "np.array(s, dtype=np.dtype(str), copy=None) is s",
          "np.array(s, dtype=np.dtype('U2'), copy=True).base is None", "s.astype(np.dtype('U2'), copy=False) is s", "np.array(np.arange(2), dtype='i8', copy=None).base"]:
    show(f, {"s": s})

# (#14780: longlong named as a string ('q', '<q', '=q', 'longlong'): a view, never x itself, so a flag set on the
# result leaves x's alone; 'l', 'i8', 'int64', int and x's own descriptor: x. The type np.longlong is the same object as
# np.int64 here (#4349), so it is left out: it gives x, as np.int64 does, where NumPy gives a view (documented #4349
# deviation, not printed), and np.dtype('q') is x's own descriptor here (#4349 too, not printed))
for dt in ["'q'", "'<q'", "'=q'", "'longlong'", "'l'", "'i8'", "'int64'", "'long'", "int", "x.dtype", "np.dtype('l')"]:
    x = np.arange(4)
    r = eval("np.array(x, dtype=%s, copy=None)" % dt); r.flags.writeable = False
    print("14780", dt, x.flags.writeable)
    x = np.arange(4)
    print("14780 asarray", dt, eval("np.asarray(x, %s)" % dt) is x, eval("np.array(x, dtype=%s, copy=False, order='C')" % dt) is x)
x = np.arange(4); r = np.array(x, dtype='q', copy=None, order='C', ndmin=1); r.flags.writeable = False; print("14780 C", r.base is x, x.flags.writeable)
# (#14829 review round 2: a type object (np.int64, np.intp, np.int_, int) is x's own dtype: x itself through asarray,
# with or without order=, asanyarray and np.array(copy=None), so a write through it after x is made read-only is
# refused, as NumPy's; the string 'q' a view, whose write goes through (NumPy's too))
for dt in ["np.int64", "np.intp", "np.int_", "int", "'q'"]:
    for call in ["np.asarray(x, dtype=%s)", "np.asarray(x, dtype=%s, order='C')", "np.asanyarray(x, dtype=%s)", "np.asanyarray(x, dtype=%s, order='C')",
                 "np.array(x, dtype=%s, copy=None)", "np.array(x, dtype=%s, copy=None, order='C')"]:
        f = call % dt
        x = np.arange(4); r = eval(f)
        s = r is x
        r.flags.writeable = False; flag = x.flags.writeable; r.flags.writeable = True
        x.flags.writeable = False
        try:
            r[0] = 99; w = "wrote x[0]=%s" % x[0]
        except ValueError as e:
            w = type(e).__name__
        print("14829r2", f, s, flag, w)
# (#14801: each string array made from data has its own descriptor; another array's of the same size, or np.dtype('U2'),
# gives a view of a in that descriptor, never a itself; a's own (or a view's or copy's of a) gives a)
a = np.array(["ab"]); b = np.array(["cd"])
c = np.asarray(a, b.dtype); c.flags.writeable = False
print("14801", c is a, c.base is a, c.dtype is b.dtype, a.flags.writeable, a.dtype is b.dtype, a.dtype == b.dtype)
for f in ["np.asarray(a, b.dtype) is a", "np.array(a, dtype=b.dtype, copy=None).dtype is b.dtype", "np.asarray(a, a[...].dtype) is a",
          "np.asarray(a, a.copy().dtype) is a", "np.asarray(a.T, a.dtype) is a", "np.array(a, dtype=b.dtype, copy=True).dtype is b.dtype",
          "a.astype(b.dtype, copy=False) is a", "a.astype(b.dtype).dtype is b.dtype", "np.array(a, dtype=b.dtype, copy=False).base is a",
          "np.asarray(np.array([['ab', 'c'], ['d', 'ef']]).T, b.dtype).base is not None"]:
    show(f, {"a": a, "b": b})
# (#14829 finding 11: an array made with a string descriptor has that descriptor itself as its dtype)
for f in ["np.array(['a'], dtype=d).dtype is d", "np.asarray(['a'], dtype=d).dtype is d", "np.zeros(2, dtype=d).dtype is d", "np.full(2, 'x', dtype=d).dtype is d",
          "np.array(['b']).astype(d).dtype is d", "np.array(np.arange(2), dtype=d).dtype is d", "np.array(['abc'], dtype=d).dtype is d", "np.array(['a'], dtype=d).tolist()"]:
    for spec in ["'U1'", "'U3'"]:
        show(f, {"d": eval("np.dtype(%s)" % spec)})

# (ndmin keeps exact strides, a size-0 array's past 2**53 too; ndmin an integer as NumPy reads it)
show("np.array(np.zeros(0, 'i1').reshape(0, 100000001, 100000001), copy=False, ndmin=4).strides")
for nd in ["1.5", "2.0", "np.int64(2)", "True", "-1", "'2'", "None", "np.float64(2.0)", "65"]:
    show("np.array([1], ndmin=%s).shape" % nd)

# (copy=False's checks after the input's own: a dtype not understood, a ragged list, an order not understood)
for f in ["np.array([1], dtype='bogus', copy=False)", "np.asarray([[1], [2, 3]], copy=False)", "np.array([[1], [2, 3]], copy=False)",
          "np.array(np.array(['a']), dtype='bogus', copy=False)", "np.array(np.array([None]), dtype='bogus', copy=False)",
          "np.array(np.arange(2), dtype='bogus', copy=False)", "np.array([1], dtype=object, copy=False)", "np.array(['a'], dtype='U3', copy=False)",
          "np.array(3, copy=False)", "np.array([1], order='Z', copy=False)"]:
    show(f)


# (__array__: called with copy= only for copy True or False, never None, as NumPy's; looked up once; its result held
# to copy=False's dtype and order)
def proto(ret, legacy=False):
    log = []
    if legacy:
        def arr(self, dtype=None):
            log.append(("dtype", dtype is not None)); return ret
    else:
        def arr(self, *args, **kw):
            log.append(sorted(kw)); return ret
    return type("P", (), {"__array__": arr})(), log


for lab, call in [("array", lambda p: np.array(p)), ("array None", lambda p: np.array(p, copy=None)), ("array False", lambda p: np.array(p, copy=False)),
                  ("asarray", lambda p: np.asarray(p)), ("asarray C", lambda p: np.asarray(p, order="C")), ("asarray F", lambda p: np.asarray(p, order="F")),
                  ("asarray True", lambda p: np.asarray(p, copy=True)), ("asarray False", lambda p: np.asarray(p, copy=False)),
                  ("asanyarray C", lambda p: np.asanyarray(p, order="C")), ("asarray F False", lambda p: np.asarray(p, order="F", copy=False)),
                  ("asarray C False T", lambda p: np.asarray(p, order="C", copy=False)), ("asarray float False", lambda p: np.asarray(p, dtype=float, copy=False)),
                  ("asarray i8 False", lambda p: np.asarray(p, dtype="i8", copy=False)), ("asarray C T", lambda p: np.asarray(p, order="C"))]:
    for kind in ["C", "T"]:
        keep = np.arange(4).reshape(2, 2)
        if kind == "T":
            keep = keep.T
        p, log = proto(keep)
        try:
            r = call(p)
            print("proto", lab, kind, r.dtype, r.strides, r is keep, log)
        except Exception as e:
            print("proto", lab, kind, type(e).__name__, str(e).splitlines()[0], log)
keep = np.arange(3)
p, log = proto(keep, legacy=True)
try:
    print("proto legacy None", np.array(p, copy=None) is keep, log)
except TypeError as e:
    print("proto legacy None", type(e).__name__, log)
show("np.asarray(type('P', (), {'__array__': lambda self, **kw: np.array(['copy' in kw])})(), order='C').tolist()")

n = [0]


def counted(ret):
    def get(self):
        n[0] += 1
        return lambda dtype=None, copy=None: ret(dtype)
    return type("Q", (), {"__array__": property(get)})()


for lab, call in [("obj False", lambda: np.array(counted(lambda d: np.array([0], dtype=d)), dtype=object, copy=False)),
                  ("None False", lambda: np.array(counted(lambda d: np.array([0], dtype=d)), copy=False)),
                  ("float False", lambda: np.array(counted(lambda d: np.array([0.0], dtype=d)), dtype=float, copy=False)),
                  ("str False", lambda: np.array(counted(lambda d: np.array(["a"])), copy=False)),
                  ("obj None", lambda: np.array(counted(lambda d: np.array([0], dtype=d)), dtype=object, copy=None))]:
    n[0] = 0
    try:
        print("lookups", lab, call().tolist(), n[0])
    except Exception as e:
        print("lookups", lab, type(e).__name__, e, n[0])

# (order F of Python data: F's strides on every axis, a length-1 one too)
for shp in [(1, 2), (2, 1), (2, 1, 1), (3, 1, 2), (1, 1, 3), (2, 3)]:
    x = np.arange(int(np.prod(shp)), dtype=float).reshape(shp).tolist()
    print("py-F", shp, np.asarray(x, order="F").strides, np.array(tuple(x), order="F").strides)

# Kept iterators over transposes see later writes, while a slice keeps the values at the time of the read.
for dt in [str, object, float, complex]:
    a = np.array([[1, 2], [3, 4]], dtype=dt).T
    f = a.flat
    a[1, 0] = 8
    old = f[:]
    f[0] = 7
    print("live flat", old.tolist(), f[:].tolist(), a.tolist())

# A top-level string protocol result may alias only if its layout satisfies the request.
for order in "KFC":
    keep = np.array([["x", "y"], ["z", "w"]]).T
    p, log = proto(keep)
    try:
        r = np.asarray(p, copy=False, order=order)
        print("str protocol", order, r is keep, r.strides, log)
    except ValueError as e:
        print("str protocol", order, type(e).__name__, str(e).splitlines()[0], log)
