# NumPy strings compared with a scalar holding NULs, and numpy.linalg's result dtypes and values (the Codex audit
# Z05): a scalar operand is compared as an element is stored (trailing NULs dropped, embedded ones kept); float32
# inputs (arrays, or lists of float32 values) give float32 results (complex64 for eig), mixed and integer inputs
# float64, the empty cases too; solve over stacks with a zero gives NumPy's empty results.  Values are exact (each
# float's repr) in single precision, to 12 digits in double, below 1e-12 as 0 (Sagebrush's LAPACK and OpenBLAS's
# differ in the last bits there), except: float32 pinv and cond, whose last bits depend on the BLAS kernel's
# float32 summation (NumPy's too), are shown as their dtype and shape and whether they are within rtol 1e-5,
# atol 1e-6 of the same runtime's double-precision result; and the vectors of QR, SVD and eig/eigh, which aren't
# unique: each vector is scaled so its largest entry is real and positive, and shown to 5 decimals.  Compared with CPython's NumPy by
# numpy-str-nul-linalg-single.test.ts
import itertools
import sys
import numpy as np
import warnings
warnings.simplefilter("ignore")
def fmt(x, exact=True):
    if isinstance(x, tuple): return "(" + ", ".join(fmt(t, exact) for t in x) + ")"
    if isinstance(x, (np.ndarray, np.generic)):
        a = np.asarray(x)
        if a.dtype.kind in "fc" and not exact:
            r = lambda t: np.round(t.astype(float), 5) + 0.0
            v = (r(a.real) + 1j * r(a.imag)).tolist() if a.dtype.kind == "c" else r(a).tolist()
        elif a.dtype in (np.float64, np.complex128):
            # (double precision to 12 digits, below 1e-12 as 0: Sagebrush's own LAPACK and OpenBLAS's differ in the
            # last bits, and a zero comes out as either one's rounding noise)
            g = lambda t: 0.0 if abs(t) < 1e-12 else float("%.12g" % t)
            v = [complex(g(t.real), g(t.imag)) if a.dtype.kind == "c" else g(t) for t in a.ravel().tolist()]
            v = np.array(v).reshape(a.shape).tolist() if a.ndim else v[0]
        else:
            v = a.tolist()
        return f"{a.dtype}{list(a.shape)}:{v}"
    return type(x).__name__ + ":" + repr(x)
def show(t, f):
    try: print(t, "|", fmt(f()))
    except Exception as e: print(t, "| !!", type(e).__name__, e)
def tol32(f):
    """f's float32 result as its dtype, shape and closeness to f of the input in double precision"""
    def g(x, *rest):
        r = f(x, *rest)
        if np.asarray(r).dtype != np.float32: return r
        ref = f(np.asarray(x, dtype=np.float64), *rest)
        return f"{np.asarray(r).dtype}{list(np.shape(r))} close to double: {bool(np.allclose(r, ref, rtol=1e-5, atol=1e-6))}"
    return g
class Vectors:
    """vectors (columns) of a decomposition, each scaled so its largest entry is real and positive, to 5 decimals"""
    def __init__(self, v): self.v = v
def phases(v):
    """per column (the last axis) of each matrix, the phase of its largest entry (the first such), 1 for a zero one"""
    v = np.asarray(v)
    ph = np.ones(v.shape[:-2] + v.shape[-1:], dtype=complex if v.dtype.kind == "c" else float)
    for idx in itertools.product(*map(range, v.shape[:-2])):
        m = v[idx]
        for c in range(m.shape[-1]):
            col = m[:, c]
            if col.size:
                big = col[int(np.argmax(np.abs(col)))]
                if big != 0:
                    ph[idx + (c,)] = big / abs(big)
    return ph
def vec(v):
    v = np.asarray(v)
    return fmt((v / phases(v)[..., None, :]).astype(v.dtype), False)
def showv(t, f):
    """f gives (vectors, other results...): the vectors normalized, the rest exact"""
    try:
        r = f()
        print(t, "|", " ".join(vec(x.v) if isinstance(x, Vectors) else x if isinstance(x, str) else fmt(x) for x in r))
    except Exception as e: print(t, "| !!", type(e).__name__, e)
def qr_n(x, mode="reduced"):
    q, r = L.qr(x, mode=mode)
    ph = phases(q)
    return (Vectors(q), fmt((r * ph[..., :, None]).astype(r.dtype), False))
def svd_n(x, full=True):
    u, s, vh = L.svd(x, full_matrices=full)
    k = s.shape[-1]
    ph = phases(u[..., :, :k]) if k else np.ones(u.shape[:-2] + (0,))
    return (Vectors(u[..., :, :k]), s, fmt((vh[..., :k, :] * ph[..., :, None]).astype(vh.dtype), False), f"U {u.dtype}{list(u.shape)} Vh {vh.dtype}{list(vh.shape)}")
def eigh_n(x):
    w, v = L.eigh(x)
    return (w, Vectors(v))
def eig_n(x):
    w, v = L.eig(x)
    w2, v2 = w.copy(), v.copy()
    for idx in itertools.product(*map(range, w.shape[:-1])):
        o = np.argsort(w[idx].real, kind="stable")
        w2[idx] = w[idx][o]
        v2[idx] = v[idx][:, o]
    return (w2, Vectors(v2))
# trailing and embedded NULs against a string array, either side, every comparison
for s in ["b", "b\x00", "b\x00\x00", "a\x00b", "\x00", "", "c", "a"]:
    for op in ("==", "!=", "<", "<=", ">", ">="):
        show(f"str {op} {s!r}", lambda: eval(f"np.array(['b', 'a\\x00b', '']) {op} s"))
        show(f"rstr {op} {s!r}", lambda: eval(f"s {op} np.array(['b', 'a\\x00b', ''])"))
    show(f"np.str_ == {s!r}", lambda: np.array(['b']) == np.str_(s))
    show(f"equal {s!r}", lambda: np.equal(np.array(['b', 'b\x00x']), s))
# linalg result dtypes: float32, float64 and int32 inputs; square, stacked, rectangular and empty
L = np.linalg
def sq(n, lead=()):
    m = np.arange(1, n * n + 1).reshape(n, n) % 7 + np.eye(n) * 5 if n else np.empty((0, 0))
    return np.broadcast_to(m, lead + m.shape).copy()
shapes = {"2x2": sq(2), "3x3": sq(3), "0x0": sq(0), "(2,2,2)": sq(2, (2,)), "(0,2,2)": sq(2, (0,)), "(2,0,0)": np.empty((2, 0, 0)), "(0,0,0)": np.empty((0, 0, 0))}
rect = {"3x2": np.arange(6.).reshape(3, 2) + np.eye(3, 2), "2x3": np.arange(6.).reshape(2, 3) + np.eye(2, 3), "0x2": np.empty((0, 2)), "2x0": np.empty((2, 0))}
spd = lambda a: a @ np.swapaxes(a, -1, -2) + np.eye(a.shape[-1]) if a.shape[-1] else a
for dt in ("float32", "float64", "int32"):
    for lab, m in shapes.items():
        a = m.astype(dt)
        for name, f in [("det", L.det), ("slogdet", L.slogdet), ("inv", L.inv), ("eigh", lambda x: eigh_n(spd(x).astype(dt))), ("eigvalsh", lambda x: L.eigvalsh(spd(x).astype(dt))),
                        ("cholesky", lambda x: L.cholesky(spd(x).astype(dt))), ("solve vec", lambda x: L.solve(x, np.ones(x.shape[-1], dt))), ("solve mat", lambda x: L.solve(x, np.ones(x.shape[:-1] + (2,), dt))),
                        ("solve f64 rhs", lambda x: L.solve(x, np.ones(x.shape[:-1] + (1,)))), ("eig", eig_n), ("matrix_power -1", lambda x: L.matrix_power(x, -1)), ("matrix_power 2", lambda x: L.matrix_power(x, 2))]:
            (showv if name in ("eigh", "eig", "qr", "qr complete", "svd", "svd thin") else show)(f"{name} {dt} {lab}", lambda: f(a))
    for lab, m in list(shapes.items()) + list(rect.items()):
        a = m.astype(dt)
        for name, f in [("qr", qr_n), ("qr complete", lambda x: qr_n(x, "complete")), ("svd", svd_n), ("svd thin", lambda x: svd_n(x, False)),
                        ("svdvals", lambda x: L.svd(x, compute_uv=False)), ("pinv", tol32(L.pinv)), ("cond", tol32(L.cond)), ("cond fro", tol32(lambda x: L.cond(x, "fro"))), ("matrix_rank", L.matrix_rank), ("norm", L.norm)]:
            if name == "pinv" and dt == "int32" and 0 in a.shape[-2:]:
                # numpy#18527. Empty integer cores now have the ordinary result dtype.
                inverse = f(a)
                assert inverse.shape == a.shape[:-2] + a.shape[-2:][::-1]
                assert inverse.dtype == (np.float64 if sys.implementation.name == "pyjs" else np.int32)
                continue
            (showv if name in ("eigh", "eig", "qr", "qr complete", "svd", "svd thin") else show)(f"{name} {dt} {lab}", lambda: f(a))
    for lab, m in rect.items():
        a = m.astype(dt)
        show(f"lstsq {dt} {lab}", lambda: L.lstsq(a, np.ones(a.shape[0], dt)))
        show(f"lstsq f64 rhs {dt} {lab}", lambda: L.lstsq(a, np.ones(a.shape[0])))
show("tensorinv f32", lambda: L.tensorinv(np.eye(4, dtype="float32").reshape(4, 2, 2), ind=1))
show("tensorsolve f32", lambda: L.tensorsolve(np.eye(4, dtype="float32").reshape(2, 2, 2, 2), np.ones((2, 2), "float32")))
# solve over stacks with a zero: an empty stack, 0 x 0 systems, no right-hand columns; b's core dimension checked
for ash, bsh in [((2, 0, 0), (0,)), ((2, 0, 0), (0, 3)), ((0, 2, 2), (2, 0)), ((0, 2, 2), (2,)), ((0, 2, 2), (2, 3)), ((2, 2, 2), (2, 0)),
                 ((3, 0, 0), (3, 0, 0)), ((1, 0, 0), (4, 0, 2)), ((0, 3, 3), (1, 3, 1)), ((2, 1, 2, 2), (3, 2, 1)), ((0, 2, 2), (3,)),
                 ((0, 2, 2), (3, 1)), ((2, 0, 0), (1,)), ((2, 0, 0), (2, 1, 0)), ((2, 2, 2), (2,))]:
    for dt in ("float64", "float32"):
        a = (np.zeros(ash) + np.eye(ash[-1])).astype(dt)
        show(f"solve stack {ash} {bsh} {dt}", lambda: L.solve(a, np.ones(bsh, dt)))
# float32 given as lists and tuples of float32 values, and mixed with float64 or int: the result type from the
# inputs as arrays
f4 = np.float32
lists = {"list": [[f4(2), f4(1)], [f4(1), f4(3)]], "tuple": ((f4(2), f4(1)), (f4(1), f4(3)))}
for lab, m in lists.items():
    for name, f in [("det", L.det), ("slogdet", L.slogdet), ("inv", L.inv), ("cholesky", L.cholesky), ("eigvalsh", L.eigvalsh),
                    ("svdvals", lambda x: L.svd(x, compute_uv=False)), ("pinv", tol32(L.pinv)), ("cond", tol32(L.cond)), ("cond 1", tol32(lambda x: L.cond(x, 1))),
                    ("solve", lambda x: L.solve(x, [f4(4), f4(1)])), ("lstsq", lambda x: L.lstsq(x, (f4(1), f4(2)))[0])]:
        show(f"{name} {lab} of float32", lambda: f(m))
    showv(f"eigh {lab} of float32", lambda: eigh_n(m))
    showv(f"qr {lab} of float32", lambda: qr_n(m))
    showv(f"svd {lab} of float32", lambda: svd_n(m))
show("solve float32 a, float64 b", lambda: L.solve(np.eye(2, dtype=f4), np.ones(2)))
show("solve float32 a, int b", lambda: L.solve(np.eye(2, dtype=f4), [1, 2]))
show("solve float32 a, float32 list b", lambda: L.solve(np.eye(2, dtype=f4), [f4(1), f4(2)]))
show("det [[float32, float]]", lambda: L.det([[f4(2), 0.5], [0.0, 3.0]]))
show("det float32 scalar list", lambda: L.det([[f4(2)]]))
# a 0-d right-hand side: NumPy's ValueError, however a is stacked
for ash in ((2, 2), (0, 2, 2), (3, 2, 2)):
    for b in (np.array(1.0), 1.0, np.float32(2)):
        show(f"solve {ash} 0-d {type(b).__name__}", lambda: L.solve(np.zeros(ash) + np.eye(2), b))
# 40 literal float32 matrices (multiples of 1/8, exact in any runtime): pinv and cond in float32, within the stated
# tolerance of double precision, and cond in double to 12 digits
for i in range(40):
    n, m = 2 + i % 3, 2 + (i // 3) % 3
    a = np.array([[((r * 7 + c * 3 + i * 5) % 17 - 8) / 8 + (r == c) * (2 + i % 4) for c in range(m)] for r in range(n)], dtype=f4)
    show(f"pinv literal {i} {n}x{m}", lambda: tol32(L.pinv)(a))
    show(f"cond literal {i} {n}x{m}", lambda: tol32(L.cond)(a))
    if n == m:
        for p_ in (1, -1, np.inf, "fro", -2):
            show(f"cond {p_} literal {i}", lambda: tol32(L.cond)(a, p_))
            show(f"cond {p_} double literal {i}", lambda: L.cond(a.astype(np.float64), p_))
# pinv's cutoff keeps rtol's type: a float32 rtol makes a float32 cutoff, which can drop a singular value (exact:
# diagonal matrices, no summation)
d = np.diag(np.array([10, 7], dtype=f4))
for kw in ("rtol", "rcond"):
    for r_ in (f4(0.7), np.array(0.7, dtype=f4), 0.7, np.float64(0.7)):
        show(f"pinv diag {kw}={type(r_).__name__}", lambda: L.pinv(d, **{kw: r_}))
# pinv of a single column or row in float32: no summation in the product (its inner dimension is 1), so exact; 1/s
# in single precision, as NumPy's
for i, col in enumerate(([2, 3], [1, 1], [3, 4], [1, 2, 2], [7, 1, 5], [0.5, 1.25], [10, 7, 3, 1], [1, 3, 5, 7, 9])):
    c = np.array(col, dtype=f4)
    show(f"pinv column {i}", lambda: L.pinv(c[:, None]))
    show(f"pinv row {i}", lambda: L.pinv(c[None, :]))
# (the review's holds) a stack of right-hand sides with a single matrix, an empty stack too; one rtol per matrix of a
# stack; cond past float32's range is inf, not NaN, unless the matrix has a NaN
for bsh in ((0, 2, 1), (3, 2, 1), (2, 0, 2, 2)):
    for dt in (f4, np.float64):
        show(f"solve eye(2) {dt.__name__}, b {bsh}", lambda: L.solve(np.eye(2, dtype=dt), np.ones(bsh, dtype=dt)))
st = np.array([np.diag([10, 7]), np.diag([20, 10])], dtype=f4)
for kw in ("rtol", "rcond"):
    for r_ in (np.array([0.9, 0.1], dtype=f4), np.array([0.9, 0.1]), [0.1, 0.9]):
        show(f"pinv stack {kw}={r_!r}", lambda: L.pinv(st, **{kw: r_}))
big = np.array([[3e38, 3e38], [3e38, -3e38]], dtype=f4)
for p_ in (None, 2, -2):
    show(f"cond float32 past range p={p_}", lambda: L.cond(big, p_))
    show(f"cond float32 past range stacked p={p_}", lambda: L.cond(np.array([big, np.eye(2, dtype=f4)]), p_))
for p_ in (1, np.inf):
    show(f"cond with a NaN p={p_}", lambda: L.cond(np.array([[np.nan, 1], [1, 1]], dtype=f4), p_))
# (the second review's holds) a cutoff that would widen pinv's stack is NumPy's ValueError (s is its out= operand);
# norm's axis pair normalized as NumPy's (the same axis twice its ValueError, out of range its AxisError); a scalar
# with many NULs before a non-NUL compares, and is stored, in linear time
st4 = np.array([[[[10, 0], [0, 7]]], [[[20, 0], [0, 10]]]])
for kw in ("rtol", "rcond"):
    for dt in (f4, np.float64):
        show(f"pinv {dt.__name__} stack widened by {kw}", lambda: L.pinv(st4.astype(dt), **{kw: np.array([[.9, .1, .9]], dtype=dt)}))
for ax in ((-3, -3), (-1, -1), (0, -3), (1, 1), (5, 5), (0, 3), (-4, 0), (-3, -1)):
    for p_ in (1, -1, np.inf, None, "fro", 2):
        show(f"norm axis={ax} ord={p_}", lambda: L.norm(np.ones((2, 3, 4), dtype=f4), p_, axis=ax))
# (the third review's hold) a tuple of other than two axes is NumPy's ValueError before any axis is checked
for ax in ((0, 1, 2**31), (0, 1, 3), (0, 1, 2), (), (0, 0, 0), (-9, 1, 2, 0)):
    for p_ in (1, None, "fro"):
        show(f"norm axis={ax} ord={p_}", lambda: L.norm(np.ones((2, 3, 4), dtype=f4), p_, axis=ax))
# matrix_power's exponent through operator.index: a float, string or None is NumPy's TypeError, after the square check
for n_ in (1.5, 2.0, np.float64(2), np.float32(-1), "2", None, True, False, np.int8(2), np.int64(-1), np.uint8(3)):
    show(f"matrix_power n={n_!r}", lambda: L.matrix_power(np.array([[1., 2.], [3., 4.]]), n_))
# and the TypeError it chains from names a NumPy scalar type with its module, a Python one without
class _NoIndex: pass
for n_ in (np.float32(2), np.float64(2), np.str_("2"), np.complex64(2), np.bool_(True), 2.0, "2", _NoIndex()):
    try: L.matrix_power(np.eye(2), n_)
    except TypeError as e: print(f"matrix_power n={type(n_).__name__} cause | {type(e.__cause__).__name__} {e.__cause__} | context is cause: {e.__context__ is e.__cause__}")
# (only NumPy's own scalar types: not its other classes, a subclass claiming its module, or a class whose metaclass refuses __module__)
class _F32Sub(np.float32): __module__ = "numpy"
class _RefusesModule(type):
    @property
    def __module__(cls): raise RuntimeError("module lookup")
class _WithMetaclass(metaclass=_RefusesModule): pass
# (and a scalar subclass whose metaclass names it with a str subclass)
class _DisplayName(str): pass
class _NamesWithSubclass(type):
    @property
    def __name__(cls): return _DisplayName("_NamedScalar")
class _NamedScalar(np.float32, metaclass=_NamesWithSubclass): pass
for lab, n_ in (("poly1d", lambda: np.poly1d([1, 2])), ("finfo", lambda: np.finfo("float32")), ("iinfo", lambda: np.iinfo("int64")),
                ("errstate", lambda: np.errstate()), ("float32 subclass", lambda: _F32Sub(2)), ("metaclass", lambda: _WithMetaclass()),
                ("str-subclass name", lambda: _NamedScalar(2))):
    try: L.matrix_power(np.eye(2), n_())
    except Exception as e: print(f"matrix_power n={lab} | {type(e).__name__} {e} | cause {type(e.__cause__).__name__} {e.__cause__}")
show("matrix_power non-square n=1.5", lambda: L.matrix_power(np.ones((2, 3)), 1.5))
# an array exponent: only a zero-dimensional integer one is an index (one element of rank 1 or 2 is not)
for lab, n_ in (("array(2)", np.array(2)), ("array([2])", np.array([2])), ("array([[2]])", np.array([[2]])),
                ("array(2.0)", np.array(2.0)), ("array([True])", np.array([True]))):
    show(f"matrix_power n={lab}", lambda: L.matrix_power(np.array([[0., 1.], [1., 0.]]), n_))



class _IndexProxy:
    # (claims an array's class, with its own __index__: an index, not an array of rank 1)
    def __init__(self, array):
        self.array = array

    @property
    def __class__(self):
        return type(self.array)

    def __getattr__(self, name):
        return getattr(self.array, name)

    def __index__(self):
        return self.array.item()


show("matrix_power n=index proxy of array([2])", lambda: L.matrix_power(np.array([[0., 1.], [1., 0.]]), _IndexProxy(np.array([2]))))
# an array of fewer than two dimensions: the square check's LinAlgError, raised while the unpack of its last two
# axes fails, so its __context__ is that ValueError (#3978); qr, svd, pinv and cond check without one
for f_, args in (("matrix_power", ([1., 2.], 1.5)), ("matrix_power", (np.float64(1.), 2)), ("inv", ([1., 2.],)),
                 ("det", (3.,)), ("slogdet", ([1., 2.],)), ("solve", ([1., 2.], [1., 2.])), ("cholesky", ([1., 2.],)),
                 ("eig", ([1., 2.],)), ("eigh", ([1., 2.],)), ("eigvals", ([1., 2.],)), ("eigvals", ([1j, 2.],)),
                 ("qr", ([1., 2.],)), ("svd", ([1., 2.],)), ("pinv", ([1., 2.],)), ("cond", ([1., 2.],))):
    try:
        getattr(L, f_)(*args)
    except Exception as e:
        print(f"{f_} {args!r} context | {type(e).__name__} {e} <- {e.__context__!r}")
import time
for n in (40_000, 200_000):
    s = "a" + "\0" * n + "b"
    for t, f in (("str ==", lambda: np.array(["a"]) == s), ("rstr <", lambda: s < np.array(["a"])),
                 ("stored ==", lambda: np.array([s]) == "a")):
        t0 = time.perf_counter()
        r = f().tolist()
        print(f"{t} 'a' + {n} NULs + 'b' | {r} within 2 s: {time.perf_counter() - t0 < 2}")
