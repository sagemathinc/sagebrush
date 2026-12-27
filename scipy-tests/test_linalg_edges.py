# scipy.linalg at the edges: expm's scaling, matrices whose entries' squares overflow or underflow, infinities, a
# 1 x 1 or scalar system, small integer dtypes, qr's lwork (#15364).  Where SciPy's own answer is wrong the row is in
# test/scipy-linalg-scales.test.ts instead, against higher precision.
import math
import warnings
import numpy as np
from _check import check
from scipy import linalg

inf, nan = np.inf, np.nan


def show(name, f):
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        try:
            v = f()
            out = "%s%s %r" % (v.dtype, v.shape, v.tolist()) if isinstance(v, np.ndarray) else repr(v)
        except Exception as e:
            out = "!! %s: %s" % (type(e).__name__, e)
    print(name, out)
    for w in ws:
        # (SciPy 1.18 deprecates bool arrays; Sagebrush doesn't say so)
        if "dtype=bool" not in str(w.message):
            print("  warning", w.category.__name__, w.message, w.filename == __file__)


def near(name, f, rtol=1e-12):
    # (relative to the largest entry, or rather to a power of 2 above it, the same for both)
    try:
        v = np.asarray(f())
        print(name, v.dtype, v.shape)
        check(name, v, rtol, rtol * 2.0 ** min(1023, math.frexp(float(np.abs(v).max()) * 1.1)[1]) if np.isfinite(v).all() else 0.0)
    except Exception as e:
        print(name, "!!", type(e).__name__, e)


# ---------------------------------------------------------------- expm: a large entry off the diagonal is no reason to scale
r = np.random.RandomState(1)
D = r.standard_normal((5, 5))
bad = D.copy()
bad[0] *= 1e6
bad[:, 0] /= 1e6
for name, a in (("1e18", [[1, 1e18], [0, 1]]), ("1e6", [[1, 1e6], [0, 1]]), ("lower", [[1, 0], [1e18, 1]]),
                ("3", [[1, 1e10, 3], [0, -2, 1e5], [0, 0, 0.5]]), ("nilpotent", [[0, 1e9, 2], [0, 0, 3e9], [0, 0, 0]]),
                ("balance", bad), ("dense", D), ("dense-large", 20 * D), ("dense-tiny", D / 1e4), ("dense-0.1", D / 10),
                ("dense-0.3", D / 3), ("upper", np.triu(D)), ("upper-large", 30 * np.triu(D)), ("rotation", [[0, 20.0], [-20, 0]]),
                ("ints", [[1, 2], [3, 4]]), ("stack", [[[1, 1e18], [0, 1]], [[1, 2], [3, 4]]]),
                ("float32", np.array([[1, 1e6], [0, 1]], np.float32))):
    # (each entry on its own scale too, where the matrix is triangular)
    near("expm-" + name, lambda: linalg.expm(a), 1e-6 if name == "float32" else 1e-12)
    if name in ("1e18", "1e6", "lower", "3", "upper"):
        near("expm-log-" + name, lambda: np.log(np.abs(linalg.expm(a)[np.asarray(a) != 0])))

# (subnormal column sums, in the matrix or in a power of it)
for name, a in (("subnormal", [[0, 5e-324], [0, 0]]), ("subnormal-dense", [[1e-310, 2e-310], [3e-310, 1e-310]]),
                ("small", [[1e-308, 1e-309], [0, 0]]), ("small-power", [[0, 1], [1e-310, 0]])):
    near("expm-" + name, lambda: linalg.expm(a))

# ---------------------------------------------------------------- expm: a diagonal matrix is its entries' exponentials
for name, d in (("-inf", [-inf, 1.0]), ("inf", [inf, 1.0]), ("nan", [nan, 0.0]), ("finite", [0.0, -800.0, 800.0])):
    show("expm-diagonal-" + name, lambda: linalg.expm(np.diag(d)))
show("expm-number", lambda: linalg.expm(0.0))
show("expm-number-float32", lambda: linalg.expm(np.float32(0)))
show("expm-one-element", lambda: linalg.expm([0.0]))
show("expm-bool", lambda: [float(round(linalg.expm(v).item(), 2)) for v in (True, [False])])
show("expm-vector", lambda: linalg.expm([1.0, 2.0]))

# ---------------------------------------------------------------- norm: no overflow or underflow of the squares
for name, v in (("1.6e-162", [1.6e-162] * 2), ("3e-160", [3e-160, 4e-160]), ("3e200", [3e200, 4e200]), ("subnormal", [3 * 5e-324, 4 * 5e-324]),
                ("mixed", [1e-150, 3e-170]), ("zero", [0.0, -0.0]), ("complex", [3e-162 + 4e-162j, 0]), ("complex-large", [3e200 + 4e200j]),
                ("over", [1.7e308, 1.7e308])):
    near("norm-" + name, lambda: linalg.norm(v), 1e-15)
    near("norm-2-" + name, lambda: linalg.norm(np.array(v), 2), 1e-15)
for name, v in (("small", [3e-23, 4e-23]), ("large", [3e30, 4e30]), ("plain", [0.1, 0.2, 0.3])):
    show("norm-float32-" + name, lambda: linalg.norm(np.array(v, np.float32)))
show("norm-int", lambda: linalg.norm([3, 4]))
show("norm-empty", lambda: linalg.norm([]))

# ---------------------------------------------------------------- eigenvalues: a matrix whose squares are out of range
S = D + D.T
for s in (1e200, 1e-300, 1e-200, 1e250, 1e-310):
    near("eigvals-rotation-%g" % s, lambda: np.sort(linalg.eigvals([[0, s], [-s, 0]]).imag) / s)
    near("eig-%g" % s, lambda: np.sort(linalg.eig(np.array([[2.0, 1], [1, 3]]) * s)[0].real) / s)
    near("eigvals-5-%g" % s, lambda: np.sort(np.abs(linalg.eigvals(D * s)) / s), 1e-10)
    near("eigvalsh-5-%g" % s, lambda: linalg.eigvalsh(S * s) / s, 1e-10)
    near("eigvalsh-upper-5-%g" % s, lambda: linalg.eigvalsh(np.triu(S) * s, lower=False) / s, 1e-10)

    def residual():
        w, v = linalg.eigh(S * s)
        return bool(np.abs(S @ v - v * (w / s)).max() < 1e-12)
    show("eigh-residual-5-%g" % s, residual)

    def residual():
        w, v = linalg.eig(D * s)
        # (w / s by parts: a complex division by 1e-310 overflows)
        return bool(np.abs(D @ v - v * (w.real / s + 1j * (w.imag / s))).max() < 1e-12), v.dtype, w.dtype
    show("eig-vectors-5-%g" % s, residual)
stack = np.array([[[2, 1], [1, 3.0]], [[2e-200, 1e-200], [1e-200, 3e-200]], [[2e250, 1e250], [1e250, 3e250]]])
near("eigvals-stack", lambda: np.sort(linalg.eigvals(stack).real) / np.array([[1], [1e-200], [1e250]]))
near("eigvalsh-stack", lambda: linalg.eigvalsh(stack) / np.array([[1], [1e-200], [1e250]]))
show("eigvalsh-only-lower-is-read", lambda: linalg.eigvalsh([[1.0, nan], [0.0, 2.0]], check_finite=False))
# (small entries that count beside a large one)
for name, a in (("cross", [[0, 1e200], [1e-200, 0]]), ("cross-2", [[1, 1e200], [1e-200, 2]]), ("cross-155", [[1, 1e155], [1e-155, 2]]),
                ("block", [[1e200, 0, 0], [0, 2, 1], [0, 1, 3]]), ("diagonal", [[1e200, 0], [0, 1e-200]])):
    near("eigvals-mixed-" + name, lambda: np.log(np.sort(np.abs(linalg.eigvals(a)))))
show("eigvals-empty", lambda: [linalg.eigvals(np.zeros((0, 0), t)).dtype.name for t in ("f", "d", "i1", "i8")])
show("eigvals-zero", lambda: linalg.eigvals(np.zeros((2, 2))))

# ---------------------------------------------------------------- solve: a of one number, b a number
A = [[2.0, 1], [1, 3]]
for name, a, b in (("scalar", [[2]], 1), ("1", [[2]], [1]), ("2", [[2]], [1, 2]), ("3", [[2]], [1, 2, 3]), ("1x2", [[2]], [[1, 2]]),
                   ("2x1", [[2]], [[1], [2]]), ("0", [[2]], []), ("number-scalar", 2, 1), ("number-2", 2, [1, 2]),
                   ("vector-2", [2], [1, 2]), ("one-stack", [[[2]]], [1, 2]), ("stack-2", [[[2]], [[4]]], [1]),
                   ("stack-scalar", [[[2]], [[4]]], 1), ("singular", [[0]], [1, 2]), ("singular-scalar", [[0.0]], 1),
                   ("matrix-scalar", A, 1), ("matrix-3", A, [1, 2, 3]), ("subnormal", [[1e-310]], [1e-310]),
                   ("float32", np.array([[2]], np.float32), np.array([1, 2], np.float32)),
                   ("bool", np.array([[True]]), np.array([True])), ("bool-2", np.eye(2) > 0, np.array([True, False]))):
    show("solve-" + name, lambda: linalg.solve(a, b))
for name in ("pos", "sym", "upper", "banded", "foo"):
    show("solve-one-" + name, lambda: linalg.solve([[-2.0]], [1, 2], assume_a=name))
show("solve-singular-empty", lambda: linalg.solve([[0.0]], []))
show("solve-matrix-empty", lambda: linalg.solve([[1.0, 1], [1, 1]], np.zeros((2, 0))))
show("solve-empty-float32", lambda: linalg.solve(np.zeros((0, 0), "f"), np.zeros(0, "f")))
near("solve-matrix-2", lambda: linalg.solve(A, [1, 2]))

# ---------------------------------------------------------------- dtypes: integers of 8 and 16 bits are single precision


def dtypes(v):
    return [dtypes(x) for x in v] if isinstance(v, (tuple, list)) else str(getattr(v, "dtype", type(v).__name__))


for t in ("?", "i1", "u1", "i2", "u2", "i4", "u4", "i8", "u8", "f4", "f8"):
    a, b, e = np.array([[1, 0], [1, 1]], t), np.array([1, 1], t), np.eye(2).astype(t)
    for name, f in (("eigvals", lambda: linalg.eigvals(a)), ("eig", lambda: linalg.eig(a)), ("eigh", lambda: linalg.eigh(e)),
                    ("eigvalsh", lambda: linalg.eigvalsh(e)), ("inv", lambda: linalg.inv(a)), ("det", lambda: linalg.det(a)),
                    ("norm", lambda: linalg.norm(b)), ("svd", lambda: linalg.svd(a)), ("svdvals", lambda: linalg.svdvals(a)),
                    ("cholesky", lambda: linalg.cholesky(e)), ("lu", lambda: linalg.lu(a)), ("lu_factor", lambda: linalg.lu_factor(a)),
                    ("lu_solve", lambda: linalg.lu_solve(linalg.lu_factor(a), b)), ("qr", lambda: linalg.qr(a)),
                    ("expm", lambda: linalg.expm(a)), ("solve", lambda: linalg.solve(a, b)), ("solve-f8", lambda: linalg.solve(a, [1.0, 1])),
                    ("lstsq", lambda: linalg.lstsq(a, b))):
        show("dtype-%s-%s" % (t, name), lambda: dtypes(f()))
show("int8-inverse", lambda: linalg.inv(np.array([[3]], np.int8)))

# ---------------------------------------------------------------- qr's lwork: checked, and deprecated
for lwork in (None, -1, 0, 2, 3, -2, 2.5, 100, "a"):
    show("qr-lwork-%s" % lwork, lambda: linalg.qr(A, lwork=lwork)[1].shape)
show("qr-no-lwork", lambda: linalg.qr(A)[1].shape)

# ---------------------------------------------------------------- entries of very different sizes, each eigenvalue on its own scale
for name, a, symmetric in (("1e308 beside 0.001", [[1e308, 0, 0], [0, 0, 0.001], [0, 0.001, 0]], True), ("coupled above", [[1e308, 1, 0], [0, 0, 0.001], [0, 0.001, 0]], False),
                           ("coupled below", [[1e308, 0, 0], [5.0, 0, 0.001], [0, 0.001, 0]], False), ("1e200 beside a block", [[1e200, 0, 0], [0, 2, 1], [0, 1, 3]], True),
                           ("1e20 beside a block", [[1e20, 0, 0], [0, 2, 1], [0, 1, 3]], True), ("graded", [[1e200, 1e190], [1e190, 1]], True), ("graded 1e90", [[1e100, 1e90], [1e90, 1]], True)):
    for f in ("eigvals", "eigvalsh") if symmetric else ("eigvals",):
        w = np.sort(np.asarray(getattr(linalg, f)(a)).real)
        print(name, f, np.sign(w).tolist())
        check("%s %s" % (f, name), [math.log2(abs(x)) for x in w.tolist()], 1e-14)
    w, v = linalg.eig(a)
    print(name, "eig", v.dtype, bool(np.abs(np.asarray(a) / 1e308 @ v - v * (w / 1e308)).max() < 1e-15), bool(np.abs((np.abs(v) ** 2).sum(axis=0) - 1).max() < 1e-14))
    check("eig " + name, np.sort(np.array([math.log2(abs(x)) for x in w.tolist()])).tolist(), 1e-14)
for name, a in (("generator", [[-6e15, 6e15], [6e15, -6e15]]), ("generator-3", [[-3000.0, 1000, 2000], [4, -5, 1], [7, 80, -87]])):
    near("expm-" + name, lambda: linalg.expm(a), 1e-12)
for t in ("i2", "u2", "i4", "f4", "f8"):
    for shape in ((1, 1), (2, 1, 1), (2, 2), (0, 0), (1,)):
        show("expm-dtype-%s-%r" % (t, shape), lambda: dtypes(linalg.expm(np.ones(shape, t))))
for a, b in (([[1.0]], [1j]), ([[1j]], [1.0]), ([[1.0, 2], [3, 4]], [1j, 2]), ([[1.0]], [2.0]), ([[1.0, 2], [3, 4]], [1.0, 2]), (np.zeros((0, 0)), np.zeros(0, complex))):
    try:
        print("solve-transposed", linalg.solve(a, b, transposed=True).dtype)
    except NotImplementedError:
        print("solve-transposed refused")

# ---------------------------------------------------------------- eig's order and signs, real qr, eigh's diagonal
# (up to 75 rows LAPACK finds the eigenvalues by the double-shift iteration, whose order is followed)
r = np.random.RandomState(7)
for n in (3, 4, 9, 30, 74, 75):
    a = r.standard_normal((n, n))
    w, v = linalg.eig(a)
    check("eig-order-%d" % n, [w.real.tolist(), w.imag.tolist()], 1e-9, 1e-9)
    check("eigvals-order-%d" % n, linalg.eigvals(a).real, 1e-9, 1e-9)
    k = np.nonzero(w.imag == 0)[0]
    check("eig-sign-%d" % n, v[:, k].real, 1e-7, 1e-7)
    vl = linalg.eig(a, left=True, right=False)[1]
    check("eig-left-sign-%d" % n, vl[:, k].real, 1e-7, 1e-7)
a = r.standard_normal((76, 76))
w = linalg.eigvals(a)
check("eigvals-76", np.sort(w.real), 1e-9, 1e-9)
w, vl, v = linalg.eig(a, left=True)
print("eig-76", bool(np.abs(a @ v - v * w).max() < 1e-12), bool(np.abs(a.T @ vl.conj() - vl.conj() * w).max() < 1e-12))
for a in ([[0.0, 1], [0, 0]], np.eye(4), np.zeros((5, 5)), np.diag([3.0, 1, 2]), np.array([[0.0, 1, 0], [0, 0, 1], [1, 0, 0]])):
    w, v = linalg.eig(np.array(a))
    check("eig-plain", np.concatenate([w.real, w.imag, np.abs(v).ravel()]), 1e-12, 1e-12)
for t in ("f4", "f8", "i4"):
    for m, n in ((8, 8), (9, 8), (8, 9), (40, 3), (3, 40), (60, 60), (170, 165), (165, 170)):
        a = (r.standard_normal((m, n)) * 100).astype(t)
        tol = 2e-3 if t == "f4" else 1e-9
        for mode in ("full", "economic", "r", "raw"):
            f = linalg.qr(a, mode=mode)
            f = [*f[0], f[1]] if mode == "raw" else list(f)
            if mode == "full":
                f[0] = f[0][:, :min(m, n)]
            for i, x in enumerate(f):
                print("qr", t, m, n, mode, i, x.dtype, x.shape, x.flags.c_contiguous or x.flags.f_contiguous)
                check("qr-%s-%dx%d-%s-%d" % (t, m, n, mode, i), x, tol, tol * 10)
        q = linalg.qr(a)[0].astype("f8")
        print(bool(np.abs(q.T @ q - np.eye(m)).max() < (1e-5 if t == "f4" else 1e-13)))
a = r.standard_normal((20, 12))
for x in (inf, nan):
    b = a.copy()
    b[4, 11] = x
    q, f = linalg.qr(b, check_finite=False)
    print("qr-nonfinite", x, np.isfinite(f[:, :11]).all(), np.isnan(f[11, 11]))
    try:
        linalg.qr(b)
    except ValueError as e:
        print(e)
# (LAPACK doesn't look at the imaginary parts of a Hermitian matrix's diagonal)
for scale in (1.0, 1e150, 1e-160, 1e300):
    a = np.array([[1 + 2j, 0.5 - 1j], [0.3 + 0.1j, -0.7 + 0.4j]]) * scale
    for lower in (False, True):
        check("eigh-diagonal", linalg.eigvalsh(a, lower=lower) / scale, 1e-13)
        check("eigh-diagonal", linalg.eigh(a, lower=lower)[0] / scale, 1e-13)
# (two operands of small integers are solved in single precision, as inv and lu do; one of 32 bits makes it double)
for s in "?", "b", "B", "h", "H", "i", "l", "f", "d":
    for t in "b", "h", "i", "f":
        show("solve_triangular %s %s" % (s, t), lambda: linalg.solve_triangular(np.array([[1, 0], [1, 1]], s),
                                                                               np.array([2, 1], t), lower=True))
for a in ([[inf]], [[nan]], [[-inf]], [[inf, 0], [0, 4.]], np.float32([[inf, 0], [0, 4]])):
    show("sqrtm-infinite", lambda: linalg.sqrtm(a))
# (a sparse vector's norm is a scalar but for the orders 1, 2 and inf, which keep the axis)
from scipy import sparse
from scipy.sparse.linalg import norm as sparse_norm
for x in ([1., -3, 0], [2, 0, 5], []):
    for order in (None, 0, 1, 2, 3, .5) + ((inf, -inf) if x else ()):
        for axis in (None, 0):
            v = sparse_norm(sparse.csr_array(x), order, axis)
            print("sparse-norm", x, order, axis, np.shape(v), round(float(np.ravel(v)[0]), 12))
for x in ([1e15, 1e15], [1e-20, 1e-20], [3, 4], [1e30, 1e30]):
    x = np.float32(x)
    for order in (1, 2, 3, .5, inf, -inf, -1, -2):
        for v in (sparse_norm(sparse.csr_array(x), order), sparse_norm(sparse.csr_array(x[None]), order, axis=1)):
            print("sparse-norm float32", x, order, v.dtype, "%.12g" % np.ravel(v)[0])
# (the roots of diagonal matrices with NaNs and infinities, stacked too)
for d in ([nan, 4], [4, nan], [inf, nan], [nan, -4], [-inf, 4], [1, nan, 4]):
    show("sqrtm-nan", lambda: linalg.sqrtm(np.diag(np.array(d, float))))
    show("sqrtm-nan stacked", lambda: linalg.sqrtm(np.array([np.diag(np.array(d, float)), np.eye(len(d))])))
show("sqrtm-nan float32", lambda: linalg.sqrtm(np.diag(np.float32([nan, 4]))))
