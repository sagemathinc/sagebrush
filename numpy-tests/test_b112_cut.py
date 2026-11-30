# numpy.linalg's cutoffs and norms (B112): lstsq (LAPACK dgelsd's rank rule and scaling), pinv and matrix_rank
# (rcond, rtol, tol, broadcasting, float32), qr's modes ("raw", "r", deprecated ones), norm, matrix_norm, vector_norm.
import sys
import warnings
import numpy as np

L = np.linalg


def fmt(x):
    # (an element below 1e-13 of the array's largest finite magnitude printed as 0: rounding noise, which differs
    # between LAPACK builds)
    x = np.asarray(x)
    if x.dtype.kind != "f":
        return "%s %s %s" % (x.dtype, x.shape, x.ravel().tolist())
    vals = x.ravel().tolist()
    fin = [abs(v) for v in vals if v == v and abs(v) != float("inf")]
    big = max(fin) if fin else 0.0
    vals = ["%.8e" % (0.0 if v == v and abs(v) != float("inf") and abs(v) <= 1e-13 * big else v + 0.0) for v in vals]
    return "%s %s %s" % (x.dtype, x.shape, vals)


class quiet:
    """Standard output closed at the file-descriptor level: some LAPACK builds print xerbla diagnostics for
    nonfinite input there."""

    def __enter__(self):
        self.saved = None
        try:
            import os
            sys.stdout.flush()
            self.saved = os.dup(1)
            null = os.open(os.devnull, os.O_WRONLY)
            os.dup2(null, 1)
            os.close(null)
        except Exception:
            self.saved = None

    def __exit__(self, *exc):
        if self.saved is not None:
            import os
            try:
                import ctypes
                ctypes.CDLL(None).fflush(None)
            except Exception:
                pass
            os.dup2(self.saved, 1)
            os.close(self.saved)


def show(name, f):
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            with quiet():
                r = f()
        ws = ["%s: %s" % (x.category.__name__, x.message) for x in w]
        if isinstance(r, tuple):
            print(name, type(r).__name__, [fmt(v) if not isinstance(v, (int, np.integer)) else "%s %s" % (type(v).__name__, v) for v in r], ws)
        elif isinstance(r, (int, np.integer)):
            print(name, type(r).__name__, int(r), ws)
        else:
            print(name, fmt(r), ws)
    except Exception as e:
        print(name, "raises", type(e).__name__, e)


# lstsq: the rank rule (one singular value: rank 1 unless it is 0; rcond <= 0 or >= 1 means 2^-53)
show("lstsq rcond=1", lambda: L.lstsq([[1.0]], [1.0], rcond=1))
show("lstsq rcond=-1", lambda: L.lstsq(np.diag([1.0, 0]), [1.0, 1], rcond=-1))
show("lstsq rcond=1 2x2", lambda: L.lstsq(np.diag([2.0, 1]), [1.0, 1], rcond=1))
show("lstsq rcond=.5 equal", lambda: L.lstsq(np.diag([1.0, 0.5]), [1.0, 1], rcond=0.5))
show("lstsq rcond=.5 cutoff 1.0", lambda: L.lstsq(np.diag([2.0, 1]), [1.0, 1], rcond=0.5))
show("lstsq rcond=.4", lambda: L.lstsq(np.diag([2.0, 1]), [1.0, 1], rcond=0.4))
show("lstsq 1e-16 rcond=-1", lambda: L.lstsq(np.diag([1.0, 1.0e-16]), [1.0, 1], rcond=-1))
show("lstsq 1.2e-16 rcond=0", lambda: L.lstsq(np.diag([1.0, 1.2e-16]), [1.0, 1], rcond=0))
show("lstsq wide rcond=5", lambda: L.lstsq([[-2.0, 0, 0]], [4.0], rcond=5))
show("lstsq zero", lambda: L.lstsq([[0.0], [0]], [1.0, 2]))
# lstsq: A and B scaled into range as dgelsd scales them (the residual left in B's scaled units)
show("lstsq tiny A", lambda: L.lstsq([[1e-300], [0]], [0, 1e20]))
show("lstsq huge A", lambda: L.lstsq([[1e300], [1e300]], [1.0, 0]))
show("lstsq tiny B", lambda: L.lstsq([[1.0], [1]], [1e-300, 0]))
show("lstsq huge B", lambda: L.lstsq([[1.0], [0]], [1e300, 1e300]))
show("lstsq mixed B", lambda: L.lstsq([[1.0], [0]], [1e295, 1.0]))
show("lstsq tiny A 3x2", lambda: L.lstsq([[1e-300, 0], [0, 2e-300], [0, 0]], [1.0, 1, 1]))
show("lstsq inf B", lambda: L.lstsq([[1.0, 0], [0, 1], [1, 1]], [[np.inf, 1], [1, 1], [1, 1]]))
show("lstsq nan A", lambda: L.lstsq([[np.nan]], [1.0]))
show("lstsq inf A", lambda: L.lstsq([[1.0, np.inf], [0, 1]], [1.0, 1]))
# lstsq: shapes, errors, types
show("lstsq m=0", lambda: L.lstsq(np.zeros((0, 2)), np.zeros(0)))
show("lstsq n=0", lambda: L.lstsq(np.zeros((2, 0)), np.ones((2, 2))))
show("lstsq k=0", lambda: L.lstsq(np.ones((3, 2)), np.ones((3, 0))))
show("lstsq 1-d", lambda: L.lstsq([1.0], [1.0]))
show("lstsq 3-d", lambda: L.lstsq(np.ones((1, 2, 2)), np.ones(2)))
show("lstsq incompatible", lambda: L.lstsq(np.ones((3, 2)), np.ones(2)))
show("lstsq float32", lambda: L.lstsq(np.float32([[1, 0], [0, 1], [1, 1]]), np.float32([1, 2, 4])))
show("lstsq float32 float64", lambda: L.lstsq(np.float32([[1], [2]]), np.array([1.0, 1])))
show("lstsq int", lambda: L.lstsq([[1, 0], [0, 1], [1, 1]], [1, 2, 4]))
# (review: a subnormal singular value kept; a rank-1 matrix at rcond=-1, decided from the bidiagonal; a NaN in a
# residual row the reflectors don't reach; an invalid rcond)
show("lstsq subnormal", lambda: L.lstsq(np.diag([2e-292, 1e-310]), [2e-292, 1e-310], rcond=1e-22))
show("lstsq rank-1 rcond=-1", lambda: L.lstsq(np.tile(np.arange(1.0, 5.0)[:, None], (1, 3)), np.ones(4), rcond=-1))
show("lstsq rank-1", lambda: L.lstsq(np.tile(np.arange(1.0, 5.0)[:, None], (1, 3)), np.ones(4)))
show("lstsq rank-2 5x5", lambda: L.lstsq(np.outer([1.0, 2, 3, 4, 5], [1.0, 1, 2, 3, 5]) + np.outer([1.0, 0, 1, 0, 1], [0, 1.0, 0, 1, 0]), np.ones(5)))
show("lstsq NaN residual row", lambda: L.lstsq([[2.0], [0.0]], [1.0, np.nan]))
show("lstsq NaN residual row 3x2", lambda: L.lstsq([[2.0, 0], [0.0, 1], [0, 0]], [[1.0, 1], [2, 2], [np.nan, 1]]))
show("lstsq rcond str", lambda: L.lstsq([[2.0]], [3.0], rcond="bad"))
show("lstsq rcond str 2x2", lambda: L.lstsq([[2.0, 1], [1, 1]], [3.0, 1], rcond="bad"))
print("lstsq rank type", type(L.lstsq([[1.0]], [1.0])[2]).__name__)
# (second review: a singular value exactly at the cutoff; one below eps max(s) kept, accurate relative to itself; a
# rank-2 integer matrix at rcond=-1; several cutoffs, broadcast as the gufunc's input; a NaN cutoff (dlascl's argument
# error leaves B's row as it is); a NaN in B of a wide system, kept out of the row the LQ's reflectors don't reach)
show("lstsq at cutoff", lambda: L.lstsq([[1.5, 0.5], [0.5, 1.5]], [1.0, 0], rcond=0.5))
show("lstsq tiny kept", lambda: L.lstsq([[1.0, 1], [0, 1e-16]], [0, 1e-16], rcond=1e-18))
show("lstsq tiny kept s", lambda: L.lstsq([[1.0, 1], [0, 1e-16]], [0, 1e-16], rcond=1e-18)[3][-1] * 1e17)
show("lstsq rank-2 rcond=-1", lambda: L.lstsq([[1.0, 3, 4], [-3, 0, -3], [-2, 2, 0], [-2, -1, -3]], [-2.0, -3, -4, -1], rcond=-1))
show("lstsq rcond list 1x1", lambda: L.lstsq([[2.0]], [1.0], rcond=[0.3, 0.6]))
show("lstsq rcond list 2x2", lambda: L.lstsq([[1.5, 0.5], [0.5, 1.5]], [1.0, 0], rcond=[0.3, 0.6]))
show("lstsq rcond [0.5]", lambda: L.lstsq([[1.5, 0.5], [0.5, 1.5]], [1.0, 0], rcond=[0.5]))
show("lstsq rcond [[0.5]] tall", lambda: L.lstsq([[1.0, 2], [3, 4], [5, 7]], [1.0, 0, 2], rcond=[[0.5]]))
show("lstsq rcond nan", lambda: L.lstsq(np.diag([1.0, 0]), [1.0, 1], rcond=np.nan))
show("lstsq NaN B wide", lambda: L.lstsq([[1.0, 0, 0], [0, 1, 0]], [1.0, np.nan]))
show("lstsq NaN B wide 2x3", lambda: L.lstsq([[1.0, 2, 0], [0, 1, 1]], [[1.0, 1], [np.nan, 2]]))
show("lstsq wide 3x4", lambda: L.lstsq([[1.0, 2, 0, 1], [0, 1, 1, 2], [1, 0, 3, 1]], [1.0, 2, 3]))

# matrix_rank
show("rank float32", lambda: L.matrix_rank(np.diag(np.float32([1, 1e-8]))))
show("rank float32 rtol=None", lambda: L.matrix_rank(np.diag(np.float32([1, 1e-7])), rtol=None))
show("rank tol broadcast", lambda: L.matrix_rank(np.eye(2), tol=[0.5, 1.5]))
show("rank tol 2-d", lambda: L.matrix_rank(np.eye(2), tol=np.array([[0.5], [1.5]])))
show("rank rtol stack", lambda: L.matrix_rank(np.stack([np.eye(2), np.eye(2)]), rtol=[0.5, 1.5]))
show("rank rtol=None", lambda: L.matrix_rank(np.diag([1, 5e-16]), rtol=None))
show("rank tol and rtol", lambda: L.matrix_rank([[1.0]], tol=0.1, rtol=0.1))
show("rank empty", lambda: L.matrix_rank(np.zeros((0, 3))))
show("rank empty stack", lambda: L.matrix_rank(np.zeros((2, 0, 3))))
show("rank 1-d", lambda: L.matrix_rank([0, 1]))
show("rank hermitian", lambda: L.matrix_rank(np.array([[2.0, 1], [1, 3]]), hermitian=True))

# pinv
show("pinv rtol broadcast", lambda: L.pinv(np.ones((2, 1, 1)), rtol=[0, 2]))
show("pinv rcond array", lambda: L.pinv(np.ones((2, 1, 1)), rcond=np.array([0, 2])))
show("pinv rtol=None", lambda: L.pinv(np.diag([1, 5e-16]), rtol=None)[1, 1] / 1e15)
show("pinv default", lambda: L.pinv(np.diag([1, 5e-16]))[1, 1])
show("pinv rtol=None int", lambda: L.pinv(np.eye(2, dtype=int), rtol=None))
show("pinv rcond and rtol", lambda: L.pinv([[1.0]], rcond=0.1, rtol=0.1))
show("pinv []", lambda: L.pinv([]))
show("pinv 1-d", lambda: L.pinv([1.0, 2]))
show("pinv float32", lambda: L.pinv(np.float32([[1, 2], [3, 4]])).dtype)
show("pinv float32 rtol=None", lambda: L.pinv(np.diag(np.float32([1, 1e-7])), rtol=None))
show("pinv empty", lambda: L.pinv(np.zeros((0, 3), dtype=int)))
show("pinv empty stack float32", lambda: L.pinv(np.zeros((0, 2, 3), dtype=np.float32)))
show("pinv rtol unbroadcastable", lambda: L.pinv(np.ones((2, 1, 1)), rtol=[0, 2, 3]))
show("pinv rtol too many", lambda: L.pinv(np.eye(2), rtol=[0.5, 2, 3]))
show("pinv rcond=-1 pattern", lambda: np.isnan(L.pinv(np.diag([1.0, 0.0]), rcond=-1)))


def pinv_raise():
    with np.errstate(all="raise"):
        return L.pinv(np.diag([1.0, 0.0]), rcond=-1)


show("pinv rcond=-1 raise", pinv_raise)


def pinv_f32_over():
    with np.errstate(over="raise"):
        return L.pinv(np.diag(np.float32([1e-40, 2e-40])), rcond=0)


show("pinv float32 overflow raise", pinv_f32_over)
show("pinv float32 overflow", lambda: np.isnan(L.pinv(np.diag(np.float32([1e-40, 2e-40])), rcond=0)))
show("pinv hermitian", lambda: L.pinv(np.array([[2.0, 1], [1, 3]]), hermitian=True))

# qr's modes
show("qr raw 1x1", lambda: L.qr([[1.0]], mode="raw"))
show("qr raw 3x2", lambda: L.qr([[1.0, 2], [3, 4], [5, 6]], mode="raw"))
show("qr raw 2x3", lambda: L.qr([[1.0, 2, 3], [4, 5, 6]], mode="raw"))
show("qr raw 4x3", lambda: L.qr(np.array([[1.0, 2, 3], [4, 5, 6], [7, 8, 10], [1, 0, 1]]), mode="raw"))
show("qr raw stack", lambda: L.qr(np.arange(12.0).reshape(2, 3, 2), mode="raw"))
show("qr raw zero column", lambda: L.qr([[0.0, 1], [0, 2]], mode="raw"))
show("qr raw alpha 0", lambda: L.qr([[0.0], [4]], mode="raw"))
show("qr raw -0", lambda: L.qr(np.array([[-0.0, 1], [1, 1]]), mode="raw"))
show("qr raw tiny", lambda: L.qr([[3e-310], [4e-310]], mode="raw"))
show("qr raw huge", lambda: L.qr([[1e300], [1e300]], mode="raw"))
show("qr raw empty", lambda: L.qr(np.zeros((0, 3)), mode="raw"))
show("qr raw empty stack", lambda: L.qr(np.zeros((0, 2, 3)), mode="raw"))
show("qr raw float32", lambda: L.qr(np.float32([[1, 2], [3, 4]]), mode="raw"))
show("qr raw int", lambda: L.qr([[1, 2], [3, 4]], mode="raw"))
show("qr r 3x2", lambda: L.qr([[1.0, 2], [3, 4], [5, 6]], mode="r"))
show("qr r 2x3", lambda: L.qr([[0.0, 0, 1], [0, 0, 1]], mode="r"))
show("qr r empty", lambda: L.qr(np.zeros((3, 0)), mode="r"))
show("qr r float32", lambda: L.qr(np.float32([[1, 2]]), mode="r"))
show("qr economic", lambda: L.qr([[1.0, 2], [3, 4], [5, 6]], mode="economic"))
show("qr e", lambda: L.qr([[1.0, 2], [3, 4]], mode="e"))
show("qr full", lambda: L.qr([[1.0, 2], [3, 4], [5, 6]], mode="full")[0].shape)
show("qr bad", lambda: L.qr([[1.0]], mode="bad"))
show("qr None", lambda: L.qr([[1.0]], mode=None))
show("qr r 1-d", lambda: L.qr([1.0, 2], mode="r"))

# norm, matrix_norm, vector_norm
show("norm negative axes", lambda: L.norm([[[1.0]], [[2]]], 1, axis=(-2, -1)))
show("matrix_norm ord=1", lambda: L.matrix_norm(np.array([[[1.0]], [[2]]]), ord=1))
show("vector_norm axes (0, 1)", lambda: L.vector_norm(np.eye(2), axis=(0, 1)))
show("vector_norm keepdims", lambda: L.vector_norm([3.0], keepdims=True))
show("vector_norm axes (2, 0)", lambda: L.vector_norm(np.arange(24.0).reshape(2, 3, 4), axis=(2, 0)))
show("vector_norm axes kd", lambda: L.vector_norm(np.arange(24.0).reshape(2, 3, 4), axis=(-1, 0), keepdims=True))
show("vector_norm 0-d kd", lambda: L.vector_norm(np.float64(3), keepdims=True))
show("vector_norm fro", lambda: L.vector_norm(np.ones(2), ord="fro"))
show("vector_norm duplicate", lambda: L.vector_norm(np.ones((2, 2)), axis=(0, 0)))
show("norm [] inf", lambda: L.norm([], ord=np.inf))
show("norm [] -inf", lambda: L.norm([], ord=-np.inf))
show("norm -2 zero", lambda: L.norm([0.0, 1], ord=-2))
show("norm -1 zero", lambda: L.norm([0.0, 1], ord=-1))


def raised():
    with np.errstate(all="raise"):
        return L.norm([0.0, 1], ord=-2)


show("norm -2 errstate raise", raised)
def raised_float():
    with np.errstate(divide="raise"):
        return L.norm([0.0, 1], ord=-1.0)


def raised_int():
    with np.errstate(divide="raise"):
        return L.norm([0.0, 1], ord=-1)


show("norm -1.0 errstate raise", raised_float)
show("norm -1 errstate raise", raised_int)
show("norm [] -2", lambda: L.norm(np.zeros(0), ord=-2))
show("norm 3 float32", lambda: L.norm(np.float32([3, 4]), ord=3))
show("norm 2 float32 matrix", lambda: L.norm(np.float32([[3, 4], [1, 2]]), ord=2))
show("norm 0 float32", lambda: L.norm(np.float32([3, 0]), ord=0))
show("norm fro vector", lambda: L.norm([3.0, 4], ord="fro"))
show("norm three axes", lambda: L.norm(np.ones((2, 2, 2)), axis=(0, 1, 2)))
show("norm duplicate axes", lambda: L.norm(np.ones((2, 2)), axis=(0, -2)))
show("norm 3-d ord", lambda: L.norm(np.ones((2, 2, 2)), ord=1))
show("norm empty matrix 1", lambda: L.norm(np.zeros((0, 2)), ord=1))
show("norm empty matrix -1", lambda: L.norm(np.zeros((0, 2)), ord=-1))
show("norm empty matrix -2", lambda: L.norm(np.zeros((0, 2)), ord=-2))
show("norm axis float", lambda: L.norm(np.ones(2), axis=0.5))
show("norm axis str", lambda: L.norm(np.ones(2), axis="a"))
show("norm axis out of bounds", lambda: L.norm(np.ones((2, 2)), axis=(0, 2)))
show("norm keepdims matrix", lambda: L.norm(np.ones((2, 3, 4)), ord=1, axis=(-1, 0), keepdims=True))
show("norm nuc keepdims", lambda: L.norm(np.arange(8.0).reshape(2, 2, 2), ord="nuc", axis=(-1, 0), keepdims=True))
show("norm keepdims", lambda: L.norm(np.ones((2, 2)), keepdims=True))
show("norm bad matrix ord", lambda: L.norm(np.ones((2, 2)), ord=3))


# (r0400 review: Inf - Inf in pinv's product is invalid, as Inf times 0; the float32 results' casts overflow under
# np.errstate; a complex rcond array is refused by the cast, a Python complex by float())
def errstate(f, **kw):
    def g():
        with np.errstate(**kw):
            return f()
    return g


sub = np.float32([[1e-41, 2e-41], [3e-41, 4e-41]])
big = np.float32([[3e38], [3e38]])
show("pinv float32 Inf - Inf raise", errstate(lambda: L.pinv(sub, rcond=0), over="ignore", invalid="raise"))
show("pinv float32 Inf - Inf", errstate(lambda: np.isnan(L.pinv(sub, rcond=0)), over="ignore"))
show("lstsq float32 cast overflow raise", errstate(lambda: L.lstsq(np.float32([[1e-40]]), np.float32([1.0])), over="raise"))
show("qr r float32 cast overflow raise", errstate(lambda: L.qr(big, mode="r"), over="raise"))
show("qr raw float32 cast overflow raise", errstate(lambda: L.qr(big, mode="raw"), over="raise"))
show("matrix_norm 2 float32 cast overflow raise", errstate(lambda: L.matrix_norm(big, ord=2), over="raise"))
show("matrix_rank float32 cast overflow raise", errstate(lambda: L.matrix_rank(big), over="raise"))
show("qr r float32 cast overflow", lambda: L.qr(big, mode="r"))
show("lstsq rcond complex array", lambda: L.lstsq([[1.0]], [1.0], rcond=np.array([1 + 0j])))
show("lstsq rcond complex128", lambda: L.lstsq([[1.0]], [1.0], rcond=np.complex128(1)))
show("lstsq rcond Python complex", lambda: L.lstsq([[1.0]], [1.0], rcond=1j))


# (r0745 review: the noise check compares each right-hand side's residual on its own, scaled, so a scaled A and b,
# a NaN in another column or a genuine small singular value that one column needs keep NumPy's answer)
def rank_and_fit(A, b, rcond):
    from fractions import Fraction
    A, b = np.asarray(A, dtype=float), np.asarray(b, dtype=float).reshape(len(A), -1)
    x, _, rank, _ = L.lstsq(A, b, rcond=rcond)
    fit = []
    for j in range(b.shape[1]):
        if not np.all(np.isfinite(b[:, j])):
            fit.append("nonfinite b")
            continue
        r = [sum(Fraction(float(A[i, l])) * Fraction(float(x[l, j])) for l in range(A.shape[1])) - Fraction(float(b[i, j]))
             for i in range(A.shape[0])]
        sc = Fraction(float(np.max(np.abs(b[:, j])))) or 1
        fit.append("%.6e" % float(sum((t / sc) ** 2 for t in r)) ** 0.5)
    return int(rank), fit


c6 = np.array([[-4.0, -2, 2, 6, -2, 4]] * 2).T
b6 = np.array([-4.0, -3, -3, -2, 0, 2])
d53 = 2.0 ** -53
print("lstsq equal columns rcond=0", rank_and_fit(c6, b6, 0))
print("lstsq equal columns 2^600 rcond=0", rank_and_fit(c6 * 2.0 ** 600, b6 * 2.0 ** 600, 0))
print("lstsq equal columns 2^-600 rcond=0", rank_and_fit(c6 * 2.0 ** -600, b6 * 2.0 ** -600, 0))
print("lstsq equal columns NaN column rcond=0", rank_and_fit(c6, np.array([b6, [1, 0, 0, 0, 0, np.nan]]).T, 0))
print("lstsq det -7d two columns rcond=1e-30", rank_and_fit([[1, 3], [2 * d53, -d53]], [[11, 1], [1, 7 / 128]], 1e-30))
print("lstsq det -7d second column rcond=1e-30", rank_and_fit([[1, 3], [2 * d53, -d53]], [1, 7 / 128], 1e-30))
