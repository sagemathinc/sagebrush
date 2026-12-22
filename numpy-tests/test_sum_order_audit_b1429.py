# B1429: float32 sums of non-contiguous, transposed and buffered arrays, exactly as NumPy 2.5.1 sums them: its
# reduction iterator's axis order (the output taking part), coalescing, 8192-element buffers (an unaligned or cast
# operand, a narrow out rounded between buffers), the reduce double loop and pairwise summation in each inner loop;
# results, casts, copies and diagonals keeping their parent's memory layout; errstate over a reduction; axis=2**31.
import numpy as np, struct, warnings
f32, f64 = np.float32, np.float64


def bits(x):
    x = np.asarray(x)
    if x.dtype == f32:
        b = [struct.unpack("<I", struct.pack("<f", v))[0] for v in x.ravel(order="C").tolist()]
    elif x.dtype.kind == "c":
        b = [struct.unpack("<Q", struct.pack("<d", p))[0] for v in x.ravel(order="C").tolist() for p in (v.real, v.imag)]
    else:
        b = [struct.unpack("<Q", struct.pack("<d", float(v)))[0] for v in x.ravel(order="C").tolist()]
    if len(b) <= 8:
        return [hex(v) for v in b]
    h = 0
    for v in b:
        h = (h * 1000003 + v) % (2 ** 61 - 1)
    return ["n=%d" % len(b), hex(b[0]), hex(b[-1]), "h=%x" % h]


def show(tag, f):
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            r = f()
        ws = sorted({type(x.message).__name__ for x in w if issubclass(x.category, Warning)})
        if isinstance(r, (np.ndarray, np.generic)):
            print(tag, "|", np.asarray(r).dtype.name, np.shape(r), bits(r), ws or "")
        else:
            print(tag, "|", repr(r), ws or "")
    except Exception as e:
        print(tag, "| !!", type(e).__name__, e)


def strides(a):
    return tuple(s // a.itemsize for s in a.strides)


A = np.array([[1e8, -1e8, 1], [1, 1, 1]], f32).T
V = [1e8, 0, 0, 0, -1e8, 1, 0, 0]

# 1: an unaligned operand is buffered, 8192 elements a time
v = np.zeros(8193, f32)
v[0], v[-2], v[-1] = 1e8, -1e8, 1
u = np.frombuffer(b"x" + v.tobytes(), f32, offset=1).reshape(1, -1).T
show("1 unaligned", lambda: u.sum())
show("1 unaligned flags", lambda: [u.flags.aligned, np.frombuffer(b"xxxx" + v.tobytes(), f32, offset=4).flags.aligned])
show("1 aligned control", lambda: v.reshape(1, -1).T.sum())
show("1 unaligned axis0", lambda: u.sum(axis=0))
show("1 unaligned f64", lambda: np.frombuffer(b"x" + v.astype(f64).tobytes(), f64, offset=1).sum())

# 2: initial=None
show("2 initial=None", lambda: A.sum(axis=0, initial=None))
show("2 initial=None axis1", lambda: A.sum(axis=1, initial=None))
show("2 initial=None all", lambda: A.sum(initial=None))
show("2 initial=None C", lambda: np.ascontiguousarray(A).sum(axis=0, initial=None))
show("2 add.reduce initial=None", lambda: np.add.reduce(A, axis=0, initial=None))
show("2 initial=0 axis0", lambda: A.sum(axis=0, initial=0))
show("2 initial=5", lambda: A.sum(axis=0, initial=5.0))

# 3: an out overlapping the operand
a3 = np.array([V, [0] * 8], f32).T
show("3 overlapping out", lambda: (lambda a: (a.sum(axis=0, out=a[0]), a)[1])(a3.copy()))
show("3 disjoint out", lambda: a3.sum(axis=0, out=np.empty(2, f32)))
show("3 plain", lambda: a3.sum(axis=0))

# 4: out's strides take part in the iteration order
s = np.zeros((2, 8, 2), f32)
s[0, :, 0] = V
a4 = np.asfortranarray(s).transpose(0, 2, 1)
show("4 out C", lambda: a4.sum(axis=2, out=np.empty((2, 2), f32)))
show("4 out F", lambda: a4.sum(axis=2, out=np.empty((2, 2), f32, order="F")))
show("4 allocated", lambda: a4.sum(axis=2))
show("4 allocated strides", lambda: strides(a4.sum(axis=2)))
show("4 keepdims strides", lambda: strides(a4.sum(axis=2, keepdims=True)))

# 5: a cast operand keeps its order
B = np.array([[2.0 ** 54, -2.0 ** 54, 1], [1, 1, 1]], f32).T
show("5 add.reduce dtype f64", lambda: np.add.reduce(B, axis=None, dtype=f64))
show("5 sum dtype f64", lambda: B.sum(dtype=f64))
show("5 sum dtype f64 axis0", lambda: B.sum(axis=0, dtype=f64))
show("5 C control", lambda: np.ascontiguousarray(B).sum(dtype=f64))

# 6: a narrow out rounded between buffers
v6 = np.zeros(8193, f32)
v6[0], v6[1], v6[-1] = 1e8, 1, -1e8
show("6 narrow out", lambda: v6.reshape(1, -1).T.sum(axis=0, dtype=f64, out=np.empty(1, f32)))
show("6 narrow out 1-d", lambda: v6.sum(dtype=f64, out=np.empty((), f32)))
show("6 wide out", lambda: v6.reshape(1, -1).T.sum(axis=0, dtype=f64, out=np.empty(1, f64)))
show("6 f32 into f64 out", lambda: v6.reshape(1, -1).T.sum(axis=0, out=np.empty(1, f64)))
v6b = np.zeros(20000, f32)
v6b[0], v6b[1], v6b[9000], v6b[17000] = 1e8, 1, -1e8, 3
show("6 three buffers", lambda: v6b.reshape(1, -1).T.sum(axis=0, dtype=f64, out=np.empty(1, f32)))

# 7: a Fortran-order mask changes the buffering
a7 = np.zeros((2, 2, 2049), f32).transpose(2, 0, 1)[::-1, ::-1, :]
a7[-1, 0, 0], a7[0, 0, 1], a7[1, 0, 1] = 1e8, -1e8, 1
m7 = np.asfortranarray(np.ones(a7.shape, bool))
show("7 F mask", lambda: a7.sum(axis=(0, 2), where=m7))
show("7 C mask", lambda: a7.sum(axis=(0, 2), where=np.ones(a7.shape, bool)))
show("7 no mask", lambda: a7.sum(axis=(0, 2)))
show("7 where=True", lambda: a7.sum(axis=(0, 2), where=True))

# 8: a sum's result keeps the operand's layout
show("8 chained", lambda: A[None, ...].sum(axis=0).sum())
show("8 strides", lambda: strides(A[None, ...].sum(axis=0)))
show("8 flags", lambda: [A[None, ...].sum(axis=0).flags.f_contiguous, A[None, ...].sum(axis=0).flags.c_contiguous])

# 9: arithmetic, casts and masks keep the layout
show("9 A+0", lambda: (A + 0).sum())
show("9 A+0 strides", lambda: strides(A + 0))
show("9 astype", lambda: A.astype(f64).astype(f32).sum())
show("9 astype strides", lambda: strides(A.astype(f64)))
show("9 where A!=0", lambda: A.sum(where=A != 0))
show("9 -A", lambda: (-A).sum())
show("9 A*1", lambda: (A * f32(1)).sum())
show("9 A+A", lambda: (A + A).sum())
show("9 sqrt strides", lambda: strides(np.sqrt(np.abs(A))))
show("9 C+F strides", lambda: strides(np.ascontiguousarray(A) + A))

# 10: constructors with order='K'
show("10 array K", lambda: np.array(A, copy=True, order="K").sum())
show("10 array K strides", lambda: strides(np.array(A, copy=True, order="K")))
show("10 copy K", lambda: A.copy(order="K").sum())
show("10 copy C", lambda: A.copy().sum())
show("10 F mask", lambda: A.sum(where=np.ones(A.shape, bool, order="F")))
show("10 ones F strides", lambda: strides(np.ones(A.shape, bool, order="F")))

# 11: diagonal views
b = np.array([[[1e8, -1e8, 1], [0, 0, 0]], [[0, 0, 0], [1, 1, 1]]], f32).T
show("11 diagonal", lambda: np.diagonal(b, axis1=1, axis2=2).sum())
show("11 diagonal strides", lambda: strides(np.diagonal(b, axis1=1, axis2=2)))
show("11 method", lambda: b.diagonal(0, 1, 2).sum())

# 12: errstate over a reduction
big = np.array([[2.0 ** 127, 2.0 ** 127]], f32).T[::-1]
for kw in ({"over": "raise"}, {"over": "warn"}, {"over": "ignore"}):
    def f12(kw=kw):
        with np.errstate(**kw):
            return big.sum()
    show(f"12 overflow {kw}", f12)
inf2 = np.array([[np.inf, -np.inf]], f32).T[::-1]
for kw in ({"invalid": "raise"}, {"invalid": "warn"}, {"invalid": "ignore"}):
    def g12(kw=kw):
        with np.errstate(**kw):
            return inf2.sum()
    show(f"12 invalid {kw}", g12)
def h12():
    with np.errstate(over="raise"):
        return np.array([1e30, 1e30], f32).sum(axis=0)
show("12 contiguous overflow", h12)

# 13: axis past a C int
for ax in (2 ** 31, -2 ** 31 - 1, 2 ** 31 - 1, 2 ** 63, (0, 2 ** 31), 2):
    for name, f in (("sum", np.sum), ("max", np.max), ("add.reduce", np.add.reduce), ("any", np.any), ("prod", np.prod)):
        show(f"13 {name} axis {ax}", lambda: f(A, axis=ax))

# controls: contiguous and strided sums as before
rs = np.random.RandomState(1429)
x = (rs.randn(300, 70) * 10.0 ** rs.randint(-3, 4, (300, 70))).astype(f32)
for name, y in (("C", x), ("F", np.asfortranarray(x)), ("T", x.T), ("step", x[::2, ::3]), ("rev", x[::-1]),
                ("Tstep", x.T[::-2])):
    for ax in (None, 0, 1, (0, 1)):
        show(f"ctl {name} ax={ax}", lambda: y.sum(axis=ax))
        show(f"ctl {name} ax={ax} f64", lambda: y.sum(axis=ax, dtype=f64))
        show(f"ctl {name} ax={ax} keep", lambda: y.sum(axis=ax, keepdims=True))
        show(f"ctl {name} ax={ax} mean", lambda: y.mean(axis=ax))
x3 = (rs.randn(9, 40, 30) * 1e3).astype(f32)
for perm in ((0, 1, 2), (2, 1, 0), (1, 0, 2), (0, 2, 1)):
    y = x3.transpose(perm)
    for ax in (None, 0, 1, 2, (0, 2), (1, 2), (0, 1)):
        show(f"ctl3 {perm} ax={ax}", lambda: y.sum(axis=ax))
        show(f"ctl3 {perm} ax={ax} init None", lambda: y.sum(axis=ax, initial=None))
big1 = (rs.randn(20000) * 1e4).astype(f32)
show("ctl long", lambda: big1.sum())
show("ctl long step", lambda: big1[::3].sum())
show("ctl long 2d T", lambda: big1.reshape(100, 200).T.sum(axis=1))
show("ctl long f64 cast", lambda: big1.reshape(200, 100).T.sum(dtype=f64))
show("ctl long where", lambda: big1.reshape(200, 100).T.sum(where=big1.reshape(200, 100).T > 0))
show("ctl long out f32", lambda: big1.reshape(200, 100).T.sum(axis=1, out=np.empty(100, f32)))
show("ctl long out f64", lambda: big1.reshape(200, 100).T.sum(axis=0, dtype=f64, out=np.empty(200, f32)))
xd = rs.randn(50, 60)
show("ctl f64 T", lambda: xd.T.sum())
show("ctl f64 T ax", lambda: xd.T.sum(axis=1))
show("ctl f64 complex", lambda: (xd + 1j * xd[::-1]).T.sum(axis=0))
show("ctl int", lambda: np.arange(12).reshape(3, 4).T.sum(axis=0))
# more controls: out with keepdims, initial and where; copies and creation orders; diagonal views
y3 = x3.transpose(2, 0, 1)
show("out keepdims", lambda: y3.sum(axis=(0, 2), keepdims=True, out=np.empty((1, 9, 1), f32)))
show("out initial", lambda: y3.sum(axis=1, initial=2.5, out=np.empty((30, 40), f32, order="F")))
show("out where", lambda: y3.sum(axis=2, where=y3 > 0, out=np.empty((30, 9), f64)))
show("out initial None", lambda: y3.sum(axis=0, initial=None, out=np.empty((9, 40), f32)))
show("add.reduce out f64 dtype f32", lambda: np.add.reduce(y3, axis=1, dtype=f32, out=np.empty((30, 40), f64)))
show("overlap out later rows", lambda: (lambda z: (np.add.reduce(z, axis=1, out=z[:, 0]), z)[1])(x3[0].copy()))
show("int into f32 out", lambda: np.arange(24).reshape(4, 6).T.sum(axis=0, out=np.empty(4, f32)))
show("int sum f32", lambda: np.arange(24).reshape(4, 6).T.sum(dtype=f32))
show("bool sum f64", lambda: (np.arange(24).reshape(4, 6).T > 5).sum(axis=1, dtype=f64))
for order in ("C", "F", "A", "K"):
    show(f"copy {order} strides", lambda: strides(x3.transpose(1, 2, 0).copy(order=order)))
    show(f"np.copy {order} strides", lambda: strides(np.copy(x3.transpose(1, 2, 0), order=order)))
    show(f"astype {order} strides", lambda: strides(x3.transpose(1, 2, 0).astype(f64, order=order)))
    show(f"array {order} strides", lambda: strides(np.array(x3.transpose(1, 2, 0), order=order)))
show("astype default strides", lambda: strides(x3[:, ::2].transpose(2, 0, 1).astype(f64)))

# asarray's numeric cast keeps the source axis order by default. For the F input
# the float64 sum then reduces a whole column pairwise, even through the cast buffer.
moved = np.arange(24.).reshape(2, 3, 4)
for name, src in (("move3", np.moveaxis(moved, 0, -1)), ("move4", np.moveaxis(moved.reshape(2, 3, 2, 2), 0, -1)),
                  ("broadcast", np.broadcast_to(np.arange(4.), (2, 3, 4)))):
    for order in (None, "A", "C", "F"):
        show(f"asarray {name} {order}", lambda: np.asarray(src, dtype=f32, order=order).strides)
cancel = np.array([[2.**54, 1., -2.**54, 1., 0., 0., 0., 0.], [0.] * 8]).T
for order in (None, "K", "C", "F", "A"):
    show(f"asarray {order} sum", lambda: np.sum(np.asarray(cancel, dtype=f32, order=order), axis=0, dtype=f64))

# The axis-0 mean of eight nearly equal samples differs by one ulp between C and F.
big = [1e8] * 8
big[5] += 43 * 2.**-26
for name, a in (("C", np.ascontiguousarray(np.array([big, [0.] * 8]).T)), ("F", np.array([big, [0.] * 8]).T)):
    show(f"samples {name} sum", lambda: np.sum(a, axis=0))
    show(f"samples {name} mean", lambda: np.mean(a, axis=0, keepdims=True))
    show(f"samples {name} var", lambda: np.var(a, axis=0, dtype=f64))
    show(f"samples {name} nansum", lambda: np.nansum(a, axis=0, where=~np.isnan(a), out=np.empty(2)))
    show(f"samples {name} wide", lambda: np.sum(np.asarray(a, dtype=f32), axis=0, dtype=f64))

show("zeros F", lambda: [strides(np.zeros((2, 3, 4), order="F")), np.zeros((2, 3), order="F").flags.owndata])
show("full F", lambda: [strides(np.full((2, 3), 7, order="F")), np.full((2, 3), 7, order="F").tolist()])
show("empty F", lambda: strides(np.empty((2, 3), f32, order="F")))
show("ufunc 3d strides", lambda: [strides(x3.transpose(2, 0, 1) * 2), strides(np.exp(x3.transpose(1, 2, 0) / 1e4))])
show("ufunc broadcast strides", lambda: strides(x3.transpose(2, 0, 1) + np.ones(40, f32)))
d = np.diagonal(b, axis1=1, axis2=2)
show("diagonal flags", lambda: [d.flags.writeable, d.flags.owndata, np.diag(np.arange(9.0).reshape(3, 3).T).tolist()])
show("diagonal offset", lambda: [np.diagonal(x3, 2, 1, 2).shape, strides(np.diagonal(x3, -3, 0, 2))])
def wd():
    d[0, 0] = 1
show("diagonal write", wd)
show("complex T where", lambda: (xd + 1j * xd[::-1]).T.sum(axis=1, where=xd.T > 0))
show("complex initial", lambda: (xd + 1j).T.sum(axis=0, initial=1 + 2j))
def f64over():
    with np.errstate(over="raise"):
        return np.array([[1e308, 1e308]]).T.sum(axis=0)
show("f64 overflow raise", f64over)
def f64mean():
    with np.errstate(over="raise"):
        return np.array([1e308, 1e308]).mean()
show("f64 mean overflow raise", f64mean)
def inf_initial():
    with np.errstate(all="raise"):
        return [np.array([[1.0, 2.0]], f32).T.sum(initial=np.inf), np.array([[1.0, 2.0]]).T.sum(axis=0, initial=np.nan)]
show("inf initial", inf_initial)

# review round 1: broadcast fills in Fortran order
show("r1 full F broadcast", lambda: [np.full((2, 2), [1, 2], order="F").tolist(), np.full((2, 3), [1, 2, 3], order="F").tolist(),
                                     strides(np.full((2, 3), [1, 2, 3], order="F")), np.full((2, 3), [[1], [2]], order="F").tolist()])
show("r1 full F 3d", lambda: [strides(np.full((2, 3, 4), np.arange(4.0), order="F")), np.full((2, 3, 4), np.arange(4.0), order="F").sum(axis=(0, 1)).tolist()])
show("r1 lower f", lambda: [strides(np.zeros((2, 3), order="f")), strides(np.ones((2, 3), order="f")), strides(np.empty((2, 3), order="f")),
                            strides(np.full((2, 3), 1.0, order="f"))])
# explicit ufunc orders
T2 = np.array([[2.0 ** 54, -2.0 ** 54, 1.0], [1.0, 1.0, 1.0]]).T
C2 = np.arange(6.0).reshape(3, 2)
show("r1 add order C sum", lambda: np.add(T2, 0, order="C").sum())
show("r1 add order K sum", lambda: np.add(T2, 0, order="K").sum())
for o in ("C", "F", "A", "K", "c", None):
    show(f"r1 order {o}", lambda: [strides(np.add(T2, T2, order=o)), strides(np.add(T2, C2, order=o)), strides(np.add(T2, 0, order=o)),
                                   strides(np.add(T2, np.ones(2), order=o)), strides(np.add(C2, np.ones(2), order=o)),
                                   strides(np.add(np.ones((3, 1), order="F"), 0, order=o)), strides(np.sin(T2, order=o)),
                                   strides(np.add(T2, [1.0, 2.0], order=o)), strides(np.add([[1.0, 2.0]], [[1.0], [2.0]], order=o)),
                                   strides(np.multiply(T2, 1, order=o))])
show("r1 order bad", lambda: np.add(T2, 0, order="X"))
# .flat writes
def flat_two():
    a = np.arange(6).reshape(2, 3).T
    f, g = a.flat, a.flat
    f[0] = 9
    g[1] = 8
    return a
show("r1 flat two iterators", flat_two)
def flat_set(k, v, base=None):
    a = np.arange(6).reshape(2, 3).T if base is None else base
    a.flat[k] = v
    return a
show("r1 flat step", lambda: flat_set(slice(None, None, 2), [9, 8]))
show("r1 flat fancy", lambda: flat_set([0, 5], 7))
show("r1 flat slice", lambda: flat_set(slice(1, 3), -1))
show("r1 flat more values", lambda: flat_set([0, 1], [7, 8, 9]))
show("r1 flat empty value", lambda: flat_set(slice(None), []))
show("r1 flat 2d value", lambda: flat_set(slice(0, 4), [[1, 2], [3, 4]]))
show("r1 flat float", lambda: flat_set(0, 1.7))
show("r1 flat bool", lambda: flat_set(np.array([True, False] * 3), [5, 6]))
show("r1 flat neg", lambda: flat_set(-1, 9))
show("r1 flat out of bounds", lambda: flat_set(6, 9))
show("r1 flat repeated", lambda: flat_set([0, 0], [1, 2]))
show("r1 flat single sequence", lambda: [flat_set(1, [7]), flat_set(1, np.array([4, 5]))])
show("r1 flat single", lambda: [flat_set(1, 2.5).tolist(), flat_set(1, np.float64(3.5)).tolist(), flat_set(np.int64(2), 5).tolist()])
def flat_loop():
    a = np.arange(6).reshape(2, 3).T
    f = a.flat
    for i in range(6):
        f[i] = 10 * i
    return a
show("r1 flat loop", flat_loop)
show("r1 flat contiguous step", lambda: flat_set(slice(None, None, 2), [9, 8], np.arange(6).reshape(2, 3)))
show("r1 flat complex", lambda: flat_set(slice(None), [1j, 2], np.zeros((2, 3), complex).T))
def flat_attr(v):
    a = np.arange(6).reshape(2, 3).T
    a.flat = v
    return a
show("r1 flat attr", lambda: [flat_attr([1, 2]).tolist(), flat_attr(range(7)).tolist(), flat_attr(2.5).tolist()])
def flat_ro():
    a = np.arange(6).reshape(2, 3).T
    a.flags.writeable = False
    a.flat[0] = 1
show("r1 flat read-only", flat_ro)
def flat_out(c):
    a = np.arange(6.0).reshape(2, 3)
    a = a if c else a.T
    f = a.flat
    np.add(f, 1, out=f)
    return a
show("r1 flat out", lambda: flat_out(False))
show("r1 flat out C", lambda: flat_out(True))
show("r1 flat reduce out", lambda: np.add.reduce(np.arange(6.0), out=np.arange(6.0).flat))
# a ufunc's layout under a working-memory cap: one result (its values and strides here)
show("r1 T+0", lambda: [(np.arange(24.0).reshape(4, 6).T + 0).tolist() == np.arange(24.0).reshape(4, 6).T.tolist(),
                        strides(np.arange(24.0).reshape(4, 6).T + 0)])
# overlapping out= under errstate
def over_out(mode, axis=None):
    a = np.array([2.0 ** 127, 2.0 ** 127], f32)
    try:
        with np.errstate(over=mode):
            r = a.sum(out=a[:1].reshape(()))
        return [float(r), a.tolist()]
    except FloatingPointError as e:
        return ["raised", str(e), a.tolist()]
for mode in ("raise", "warn", "ignore"):
    show(f"r1 overlap out over {mode}", lambda: over_out(mode))
def over_out_axis():
    a = np.array([[2.0 ** 127, 2.0 ** 127], [1, 1]], f32)
    try:
        with np.errstate(over="raise"):
            return a.sum(axis=1, out=a[:, 0]).tolist()
    except FloatingPointError as e:
        return ["raised", a.tolist()]
show("r1 overlap out axis", over_out_axis)
def invalid_out():
    a = np.array([np.inf, -np.inf])
    try:
        with np.errstate(invalid="raise"):
            return float(a.sum(out=a[:1].reshape(())))
    except FloatingPointError as e:
        return ["raised", a.tolist()]
show("r1 overlap out invalid", invalid_out)
# a float64 operand cast to float32: its overflow under where=
def cast_over(mode="raise", **kw):
    with np.errstate(over=mode):
        return np.array([1e40]).sum(dtype=f32, **kw)
show("r1 cast over where=False", lambda: cast_over(where=False))
show("r1 cast over where=[False]", lambda: cast_over(where=[False]))
show("r1 cast over", lambda: cast_over())
show("r1 cast over warn", lambda: cast_over("warn", where=False))
show("r1 cast over initial", lambda: cast_over(where=False, initial=0.0))
def cast_over_arr(x, **kw):
    with np.errstate(over="raise"):
        return np.array(x).sum(dtype=f32, **kw)
show("r1 cast over partial", lambda: cast_over_arr([1e40, 1.0], where=[False, True]))
show("r1 cast over axis", lambda: cast_over_arr([[1e40, 1.0]], axis=0, where=False))
show("r1 cast over int", lambda: cast_over_arr([2 ** 62], where=False))
# float sums into integer and bool out=, cast after each buffer
z8 = np.zeros(8193)
z8[0] = z8[-1] = 0.6
for t in ("int8", "int64", "uint8", "int32", "bool"):
    show(f"r1 int out {t}", lambda: z8.sum(dtype=f64, out=np.empty((), t)))
show("r1 int out one buffer", lambda: z8[1:].sum(dtype=f64, out=np.empty((), np.int8)))
show("r1 int out dtype None", lambda: [int(z8.sum(out=np.empty((), np.int8))), int(z8.sum(out=np.empty((), np.int64)))])
show("r1 int out f32", lambda: z8.sum(dtype=f32, out=np.empty((), np.int32)))
show("r1 int out axis", lambda: np.tile(z8, (2, 1)).sum(axis=1, dtype=f64, out=np.empty(2, np.int16)))
show("r1 int out wrap", lambda: [int(np.array([300.0]).sum(dtype=f64, out=np.empty((), np.int8))), int(np.arange(10.0).sum(dtype=f64, out=np.empty((), np.int32))),
                                 int(np.arange(10).sum(dtype=f64, out=np.empty((), np.int8))), int(np.arange(10.0).sum(dtype=f64, out=np.empty((), np.uint64)))])
# a sequence operand takes part in the layout
show("r1 seq sum", lambda: [float((T2 + [0.0, 0.0]).sum()), float((T2 + np.array([0.0, 0.0])).sum())])
show("r1 seq strides", lambda: [strides(T2 + [0.0, 0.0]), strides([0.0, 0.0] + T2), strides(np.add(T2, [0.0, 0.0])),
                                strides(T2 + [[0.0, 0.0]] * 3), strides(T2 + (0.0, 0.0)), strides(T2 + 0.0)])
# length-1 axes of a Fortran-ordered result
show("r1 singleton strides", lambda: [strides(np.zeros((3, 1, 2), order="F") + 2), strides(np.zeros((3, 1, 2)) + 2),
                                      strides(np.zeros((3, 1, 2, 1), order="F") + 2), strides(np.zeros((1, 3, 2), order="F") + 2),
                                      strides(np.zeros((3, 2, 1), order="F") + 2), strides(np.sin(np.zeros((3, 1, 2), order="F")))])
# creation orders
T6 = np.arange(6).reshape(2, 3).T
show("r1 array orders", lambda: [strides(np.array([[1, 2], [3, 4]], order=o)) for o in ("F", "C", "A", "K", "f")])
show("r1 array 3d F", lambda: strides(np.array([[[1.0, 2], [3, 4]]], order="F")))
for o in ("C", "F", "A", "K"):
    show(f"r1 ndmin {o}", lambda: [strides(np.array(T6, ndmin=3, order=o)), strides(np.array(C2, ndmin=3, order=o)),
                                   strides(np.array([[1.0, 2.0], [3, 4]], ndmin=3, order=o)), strides(np.array([1.0, 2.0], ndmin=3, order=o)),
                                   strides(np.array([[1.0]], ndmin=3, order=o)), strides(np.array(T6, ndmin=3, order=o, copy=None)),
                                   strides(np.array(np.ones((4, 6))[::2, ::2], ndmin=3, order=o))])
show("r1 ndmin more", lambda: [strides(np.array(T6, ndmin=4)), strides(np.array(np.ones((3, 1)), ndmin=3, order="F")),
                               strides(np.array(np.ones((3, 1), order="F"), ndmin=3)), strides(np.array(np.ones((1, 3)), ndmin=3)),
                               np.array(T6, ndmin=3).tolist(), np.array(T6, ndmin=3).flags.owndata])
# string copies and casts
S = np.array([["a", "b"], ["c", "d"]])
show("r1 str layout", lambda: [strides(np.copy(S.T)), strides(T6.astype("U4")), strides(S.T.copy()), strides(S.T.copy(order="K")),
                               strides(np.array([["a", "bb"], ["c", "d"]]).T.astype("U3")), strides(np.array(S.T)),
                               strides(np.array([["1", "2"], ["3", "4"]]).T.astype(float)), np.copy(S.T).tolist(), T6.astype("U4").tolist()])
show("r1 str F", lambda: [strides(np.array([["a", "b"], ["c", "d"]], order="F")), strides(S.copy(order="F")), strides(np.array(S, order="F"))])
# alignment flags
show("r1 frombuffer aligned", lambda: [np.frombuffer(b"x", f32, offset=1).flags.aligned, np.frombuffer(b"x" + bytes(4), f32, offset=1).flags.aligned,
                                       np.frombuffer(b"xy", f32, offset=2).flags.aligned, np.frombuffer(b"x" + bytes(16), np.int64, offset=1, count=0).flags.aligned,
                                       np.frombuffer(b"x" + bytes(8), np.int64, offset=1).flags.aligned, np.frombuffer(b"x" + bytes(8), np.uint8, offset=1).flags.aligned])
def set_aligned(buf, v, how="attr"):
    a = np.frombuffer(buf, f32, offset=1)
    if how == "attr":
        a.flags.aligned = v
    elif how == "key":
        a.flags["ALIGNED"] = v
    else:
        a.setflags(align=v)
    return a.flags.aligned
show("r1 set aligned", lambda: set_aligned(b"x" + bytes(4), True))
show("r1 set aligned key", lambda: set_aligned(b"x" + bytes(4), True, "key"))
show("r1 setflags align", lambda: set_aligned(b"x" + bytes(4), True, "setflags"))
show("r1 set aligned False", lambda: set_aligned(b"x" + bytes(4), False))
show("r1 set aligned empty", lambda: set_aligned(b"x", True))
def realign():
    a, b = np.frombuffer(bytes(8), f32), np.zeros(3)
    a.flags.aligned = False
    a.flags.aligned = True
    b.flags.aligned = False
    b.flags.aligned = True
    return [a.flags.aligned, b.flags.aligned]
show("r1 realign", realign)
show("r1 flat index kinds", lambda: [flat_set((np.array([0, 5]),), 4).tolist(), flat_set((slice(1, 3),), 4).tolist(), flat_set(..., [1, 2]).tolist(),
                                     flat_set(np.zeros(1000, np.int64), np.ones(1)).tolist(), flat_set([[0, 1], [2, 3]], [5, 6, 7, 8]).tolist(),
                                     flat_set(np.array([-1, -6]), [3, 4]).tolist()])
show("r1 flat bool list", lambda: flat_set([True, False] * 3, [5, 6]))
show("r1 flat index errors", lambda: flat_set(np.array([0, 6]), 1))
# one position: a sequence or array refused (NumPy's single-item words), but into a bool array its truth
def flat_one(dt, k, v):
    a = np.arange(6).reshape(2, 3).astype(dt).T
    try:
        a.flat[k] = v
        return a.ravel().tolist()
    except Exception as e:
        return [type(e).__name__, str(e)]
for dt in ("bool", "int8", "int32", "int64", "uint8", "float32", "float64", "complex128"):
    show(f"r2 flat single {dt}", lambda: [flat_one(dt, k, v) for k in (0, -1, 3)
                                         for v in ([5], np.array([5]), np.array([[5]]), [[2.5]], [5, 6], np.array([5, 6]), [], np.array(5), (5,), [0], 0.0, np.array([0]))])
show("r2 flat single bool more", lambda: [flat_one("bool", 0, v) for v in (np.array([]), np.zeros((1, 1, 1)), "x", None, np.float64(0), [[0]])])
show("r2 flat single contiguous", lambda: (lambda a: (a.flat.__setitem__(0, [5]), a.tolist())[1])(np.zeros(3, bool)))
# an index or value sharing the array's memory: read as the writes go, as NumPy's flatiter reads them
def alias(mk, k, v):
    a = mk()
    try:
        a.flat[k(a)] = v(a)
        return a.tolist()
    except Exception as e:
        return [type(e).__name__, str(e), a.tolist()]
show("r2 alias", lambda: [
    alias(lambda: np.zeros(3, int), lambda a: np.array([0, 6, 1]), lambda a: 7),
    alias(lambda: np.array([1, 0, 2]), lambda a: a, lambda a: [9, 8, 7]),
    alias(lambda: np.array([1, 0, 2]), lambda a: a[::-1], lambda a: [9, 8, 7]),
    alias(lambda: np.array([2, 0, 1]), lambda a: a, lambda a: [1, 2, 0]),
    alias(lambda: np.array([2, 0, 1]), lambda a: a, lambda a: [0, 0, 0]),
    alias(lambda: np.array([[1, 0, 2], [0, 1, 2]]).T, lambda a: a[:, 0], lambda a: [5, 4, 3]),
    alias(lambda: np.array([[1, 0], [2, 3]]).T, lambda a: a.ravel(), lambda a: [3, 1, 0, 2]),
    alias(lambda: np.array([-1, 0, 2]), lambda a: a, lambda a: [-3, 8, 7]),
    alias(lambda: np.array([1, 2, 3]), lambda a: [1, 2], lambda a: a),
    alias(lambda: np.array([1, 2, 3]), lambda a: slice(1, 3), lambda a: a),
    alias(lambda: np.array([1.0, 2, 3]), lambda a: [1, 2], lambda a: a),
    alias(lambda: np.array([[1, 2], [3, 4]]).T, lambda a: [1, 2, 3], lambda a: a[0]),
    alias(lambda: np.array([True, False, True]), lambda a: a, lambda a: [False, True]),
    alias(lambda: np.zeros(3, int), lambda a: [0, 6, 1], lambda a: 7),
    alias(lambda: np.zeros(3, int), lambda a: [0, -4, 1], lambda a: 7),
    alias(lambda: np.zeros(3, int), lambda a: slice(None), lambda a: [1, 2]),
    alias(lambda: np.array([1, 0, 2], np.int32), lambda a: a, lambda a: [9, 8, 7]),
    alias(lambda: np.array([1.0, 0, 2]), lambda a: a.astype(int), lambda a: [9, 8, 7]),
    alias(lambda: np.zeros(6, int), lambda a: np.array([[0, 7], [1, 2]]), lambda a: 1)])
# a float sum's initial (or first elements) into an integer out=: cast into it first, as a cast warns or raises, out
# keeping the cast; the reduction warns again at its end
def int_out(a, dt, init, mode, shape=(), **kw):
    out = np.full(shape, 99, dt)
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            with np.errstate(invalid=mode):
                np.asarray(a).sum(dtype=f64, out=out, initial=init, **kw)
        return [out.tolist(), [str(x.message) for x in w]]
    except Exception as e:
        return [type(e).__name__, str(e), out.tolist()]
for mode in ("ignore", "warn", "raise"):
    show(f"r3 initial int out {mode}", lambda: [int_out([0.0], np.int32, 1e30, mode), int_out([0.0], np.int8, 1e30, mode), int_out([0.0], np.int64, 1e30, mode),
                                                int_out([0.0], np.uint32, 1e30, mode), int_out([0.0], np.bool_, 1e30, mode), int_out(np.zeros(0), np.int32, 1e30, mode),
                                                int_out([1.0], np.int32, float("nan"), mode), int_out(np.zeros((2, 3)), np.int32, 1e30, mode, (2,), axis=1),
                                                int_out([1.5, 2.0], np.int32, 0.7, mode), int_out([1e30, 0.0], np.int32, None, mode),
                                                int_out([[1e30, 0.0], [2.5, 1.0]], np.int32, None, mode, (2,), axis=1),
                                                int_out([0.0, 1.0], np.int32, 1e30, mode, where=[False, True])])
# an empty array is aligned, whatever its memory: the flag may be set True
def empty_aligned(a, how):
    r = [a.flags.aligned]
    if how == "attr":
        a.flags.aligned = True
    elif how == "key":
        a.flags["ALIGNED"] = True
    else:
        a.setflags(align=True)
    r.append(a.flags.aligned)
    a.flags.aligned = False
    return r + [a.flags.aligned]
MIS = np.frombuffer(b"x" + bytes(8), f32, offset=1)
for how in ("attr", "key", "setflags"):
    show(f"r3 empty view aligned {how}", lambda: [empty_aligned(MIS[:0], how), empty_aligned(MIS[1:1], how), empty_aligned(MIS.reshape(2, 1)[:, :0], how)])
show("r3 nonempty view aligned", lambda: [MIS[:1].flags.aligned, MIS.flags.aligned])
show("r3 nonempty view set aligned", lambda: empty_aligned(MIS[:1], "attr"))
# a refused .flat write on a read-only array leaves the iterator and the array as they were
def flat_readonly(a, k, v):
    f = a.flat
    a.flags.writeable = False
    try:
        f[k] = v
        r = "no error"
    except ValueError as e:
        r = str(e)
    return [r, int(f[0]), int(a.ravel()[0]), a.tolist()]
show("r3 flat read-only", lambda: [flat_readonly(np.arange(6).reshape(2, 3).T, slice(None, None, 2), [9, 8]),
                                   flat_readonly(np.arange(6).reshape(2, 3).T, 0, 9), flat_readonly(np.arange(6).reshape(2, 3).T, [0, 1], 9),
                                   flat_readonly(np.arange(6).reshape(2, 3), slice(None, None, 2), [9, 8]), flat_readonly(np.arange(6).reshape(2, 3), 0, 9)])
# a mask keeps an explicit order: the result laid out as asked, and summed in that layout
def masked_order(o):
    a = np.array([[2.0 ** 54, -2.0 ** 54, 1.0], [1.0, 1.0, 1.0]]).T
    b = np.add(a, 0, out=None, order=o, where=np.ones(a.shape, dtype=bool))
    o2 = np.zeros((3, 2))
    np.add(a, 1, out=o2, order=o, where=np.ones(a.shape, dtype=bool))
    s = np.sqrt(np.ones((2, 3)), out=np.zeros((2, 3)), order=o, where=np.ones((2, 3), bool))
    return [strides(b), float(b.sum()), b.tolist(), strides(o2), o2.tolist(), strides(s)]
show("r3 masked order", lambda: [masked_order(o) for o in ("F", "C")])
# a.flat = v, NumPy's array_flat_set: v taken F-contiguous where the array is F-contiguous, so that a value of its
# dtype sharing its memory is copied first unless already F-contiguous; a.flat[...] = v reads such a value live
def flat_over(dt, mk, sel, val, k=None):
    a = mk().astype(dt)
    try:
        if k is None:
            sel(a).flat = val(a)
        else:
            sel(a).flat[k] = val(a)
        return a.tolist()
    except Exception as e:
        return [type(e).__name__, str(e), a.tolist()]
SQ, V4, CUBE, COL = (lambda: np.arange(4).reshape(2, 2)), (lambda: np.arange(4)), (lambda: np.arange(8).reshape(2, 2, 2)), (lambda: np.arange(3).reshape(3, 1))
for dt in ("bool", "uint8", "int32", "int64", "float32", "float64", "complex128"):
    show(f"r4 flat overlap {dt}", lambda: [
        flat_over(dt, SQ, lambda a: a.T, lambda a: a), flat_over(dt, SQ, lambda a: a.T, lambda a: a, slice(None)),
        flat_over(dt, SQ, lambda a: a.T, lambda a: a, ...), flat_over(dt, SQ, lambda a: a.T, lambda a: a.T),
        flat_over(dt, SQ, lambda a: a.T, lambda a: a[0]), flat_over(dt, SQ, lambda a: a.T, lambda a: a[:, 0]),
        flat_over(dt, SQ, lambda a: a.T, lambda a: a[:, 0], slice(None)), flat_over(dt, SQ, lambda a: a.T, lambda a: a[::-1]),
        flat_over(dt, SQ, lambda a: a.T, lambda a: np.broadcast_to(a[0], (2, 2))),
        flat_over(dt, SQ, lambda a: a.T, lambda a: np.broadcast_to(a[1], (3, 2))),
        flat_over(dt, SQ, lambda a: a, lambda a: np.broadcast_to(a[:, 1:], (2, 2))),
        flat_over(dt, SQ, lambda a: a[::-1], lambda a: a), flat_over(dt, SQ, lambda a: a, lambda a: a[::-1]),
        flat_over(dt, SQ, lambda a: a.T, lambda a: a.astype("float64" if a.dtype.kind in "biu" else "int32")),
        flat_over(dt, SQ, lambda a: a.T, lambda a: a.tolist()), flat_over(dt, SQ, lambda a: a.T, lambda a: a[1, 1]),
        flat_over(dt, SQ, lambda a: a.T, lambda a: a[:0]), flat_over(dt, SQ, lambda a: a.T[:, :1], lambda a: a),
        flat_over(dt, V4, lambda a: a[::-1], lambda a: a), flat_over(dt, V4, lambda a: a[::-1], lambda a: a, slice(None)),
        flat_over(dt, V4, lambda a: a, lambda a: a[::-1]), flat_over(dt, V4, lambda a: a, lambda a: a[::-1], slice(None)),
        flat_over(dt, V4, lambda a: a, lambda a: a[::2][::-1]), flat_over(dt, V4, lambda a: a[1:], lambda a: a[:3]),
        flat_over(dt, V4, lambda a: a[:3], lambda a: a[1:]), flat_over(dt, COL, lambda a: a, lambda a: a[::-1]),
        flat_over(dt, CUBE, lambda a: a.T, lambda a: a), flat_over(dt, CUBE, lambda a: a.T, lambda a: a, slice(None)),
        flat_over(dt, CUBE, lambda a: a.transpose(1, 0, 2), lambda a: a), flat_over(dt, CUBE, lambda a: a.T, lambda a: a[0])])
def flat_ro_attr():
    a = np.arange(4).reshape(2, 2)
    a.flags.writeable = False
    try:
        a.T.flat = 1
    except ValueError as e:
        return [str(e), a.tolist()]
show("r4 flat attr read-only", flat_ro_attr)
# a flat iterator's index refused in NumPy's words: more than one index, None, an ellipsis beside an index; an empty
# tuple or a lone ellipsis assigned to
def flat_ix(mk, k, set_):
    a = mk()
    try:
        if set_:
            a.flat[k] = 7
            return a.tolist()
        r = a.flat[k]
        return r.tolist() if hasattr(r, "tolist") else r
    except Exception as e:
        return [type(e).__name__, str(e), a.tolist()]
for set_ in (True, False):
    show(f"r4 flat index refused {'set' if set_ else 'get'}", lambda: [flat_ix(mk, k, set_)
        for mk in ((lambda: np.arange(6)), (lambda: np.arange(6).reshape(2, 3)), (lambda: np.arange(6.0).reshape(2, 3).T))
        for k in ((0, 1), (0, slice(None)), (slice(None), 0), (Ellipsis,), None, (0, Ellipsis), (np.array([0, 1]), np.array([0])),
                  (0,), (slice(1, 3),), [0, 1], (), (Ellipsis, Ellipsis), (None, 0), (0, None), (np.int64(1),))])
# a comparison of complex64 operands gives bool: laid out as any bool ufunc result (NumPy's iterator order), not as
# a complex64 result's loop; a boolean mask from it picks the right elements of the array raveled alike
def c64_mask():
    x = np.arange(6, dtype=np.complex64).reshape(2, 3).T
    m = x == 1
    return [x.ravel(order="K")[m.ravel(order="K")].tolist(), strides(m), m.flags.c_contiguous, m.flags.f_contiguous]
show("r5 complex64 mask", c64_mask)
def c64_cmp(r):
    return [r.dtype.name, r.tolist(), strides(r), r.flags.c_contiguous, r.flags.f_contiguous] if isinstance(r, np.ndarray) else [type(r).__name__, r]
C64 = {"C": lambda: np.arange(6, dtype=np.complex64).reshape(2, 3), "F": lambda: np.asfortranarray(np.arange(6, dtype=np.complex64).reshape(2, 3)),
       "T": lambda: np.arange(6, dtype=np.complex64).reshape(2, 3).T, "col": lambda: np.arange(3, dtype=np.complex64).reshape(3, 1),
       "row": lambda: np.arange(3, dtype=np.complex64).reshape(1, 3), "step": lambda: np.arange(24, dtype=np.complex64).reshape(4, 6)[::2, ::3],
       "3d": lambda: np.arange(24, dtype=np.complex64).reshape(2, 3, 4).transpose(2, 0, 1)}
# (no 0-d array here: a ufunc of 0-d arrays gives NumPy a scalar and Sagebrush a 0-d array, for every dtype, as on
# master; a gap of its own, reported, not this layout's)
OTHERS = {"c64": lambda x: np.complex64(1), "c128": lambda x: np.complex128(1 + 0j), "f32": lambda x: np.float32(2), "int": lambda x: 1,
          "self": lambda x: x, "selfT": lambda x: x.T.copy().T, "c128arr": lambda x: x.astype(np.complex128).copy(order="C"),
          "f32arr": lambda x: np.asfortranarray(x.real.astype(np.float32))}
for name, mk in C64.items():
    show(f"r5 complex64 operators {name}", lambda: [c64_cmp(op(mk(), o(mk()))) for o in OTHERS.values()
        for op in ((lambda a, b: a == b), (lambda a, b: a != b), (lambda a, b: b == a), (lambda a, b: b != a))])
    for order in (None, "C", "F", "A", "K"):
        # (not here: order A for a (3,1) or (1,3) array, C- and F-contiguous both, with an operand cast for the loop
        # (complex128, a float32 array): NumPy's iterator then gives its length-1 axis an F stride where Sagebrush
        # gives it NumPy's trivial loop's C one. Values and element order agree; known, backlog, as with signature=)
        cast = order == "A" and name in ("col", "row")
        show(f"r5 complex64 ufuncs {name} order {order}", lambda: [c64_cmp(f(mk(), o(mk()), order=order) if order else f(mk(), o(mk())))
            for k, o in OTHERS.items() if not (cast and k in ("c128", "c128arr", "f32arr")) for f in (np.equal, np.not_equal)])


def reduction_warnings():
    a = np.full((4, 8193), 1.e308)
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        with np.errstate(over="warn"):
            np.sum(a, axis=1)
            np.sum(a.T, axis=0)
    return [str(w.message) for w in seen]


# Both arithmetic paths on the same view, and the string ufunc's object fallback.
from fractions import Fraction
view = np.arange(6).reshape(2, 3).T
show("one warning per reduction", reduction_warnings)
show("buffer no copy", lambda: np.asarray(memoryview(bytearray(4)), dtype=f32, copy=False, order="K"))
show("reflected fraction", lambda: (Fraction(1, 2) - view).tolist())
show("compare fraction", lambda: (view > Fraction(1, 2)).tolist())
show("operator layouts", lambda: ((5 - view).strides, (view >= 2).strides, np.add(view, 3, order="C").strides))
show("string maximum", lambda: np.maximum(np.array(["a", "c"]), np.array(["b", "b"], dtype=object)).tolist())


# A delegated sum can call back into an ordered ufunc and the array reduction.
# The stepped transpose gives different layouts for order A and K.
class OrderedSum:
    def sum(self, axis, out):
        x = np.arange(12, dtype=f32).reshape(2, 6).T[::2]
        a = np.add(x, 1, order="A")
        k = np.negative(x, order="K")
        return a.strides, np.negative(x, order="A").strides, k.strides, np.sum(a + k, axis=axis, out=out).tolist()

    def __array_ufunc__(self, ufunc, method, *args, **kw):
        return ufunc.__name__, method, kw.get("order")


show("delegated ordered sum", lambda: np.sum(OrderedSum(), axis=1))
show("ordered override", lambda: np.add(view, OrderedSum(), order="F"))
show("plain override", lambda: np.negative(OrderedSum()))


# A forced copy owns its data. Its layout decides which axis sums pairwise.
def copied_sum(order):
    b = np.asarray(cancel, dtype=f32, order=order, copy=True)
    b[0, 1] = 3
    return b.strides, b.flags.owndata, cancel[0, 1].item(), b.sum(axis=0, dtype=f64).tolist()


for order in ("C", "A", "F", "K"):
    show(f"copied sum {order}", lambda: copied_sum(order))
show("divmod layouts", lambda: tuple(x.strides for x in divmod(view, 2)))
show("reflected override", lambda: view.__rsub__(OrderedSum()))
show("reflected matmul override", lambda: view.__rmatmul__(OrderedSum()))
