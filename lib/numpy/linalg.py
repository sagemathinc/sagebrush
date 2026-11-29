"""numpy.linalg: LU, QR, Cholesky, eigenvalues (symmetric and general) and
the SVD, from src/runtime/numpy_linalg.ts, with numpy's API on top.
Stacks of matrices (..., M, N) are handled one matrix at a time.
"""

import math as _math
import numpy as _np
import _nplinalg as _L

__all__ = ["LinAlgError", "det", "slogdet", "solve", "inv", "pinv", "matrix_rank", "eig", "eigvals", "eigh",
           "eigvalsh", "svd", "svdvals", "qr", "cholesky", "lstsq", "norm", "cond", "matrix_power", "multi_dot",
           "vector_norm", "matrix_norm", "trace", "outer", "cross", "matmul", "diagonal", "tensorsolve", "tensorinv"]


class LinAlgError(ValueError):
    pass


_L.set_error(LinAlgError)


def _float(a):
    a = _np.asarray(a)
    if a.dtype.kind == "c":
        raise NotImplementedError("complex matrices are not supported by sagebrush's numpy.linalg yet")
    return a if a.dtype == _np.float64 else a.astype(_np.float64)


def _ldexp(x, k):
    """x * 2^k for any integer k (2.0**k alone overflows past 1023)."""
    while k > 1000:
        x, k = x * 2.0 ** 1000, k - 1000
    while k < -1000:
        x, k = x * 2.0 ** -1000, k + 1000
    return x * 2.0 ** k


def _scaled(m):
    """(m * 2^k, k), the largest entry brought near 1 when it is outside
    [2^-500, 2^500] (as LAPACK scales): exact, and QR, SVD and least squares
    neither underflow nor overflow (at 1e-320 least squares was NaN, at
    1e308 the singular value inf: the systematic review's R2-NUM-F4)."""
    big = float(_np.max(_np.abs(m))) if m.size else 0.0
    if big == 0.0 or big != big or big == float("inf") or 2.0 ** -500 < big < 2.0 ** 500:
        return m, 0
    k = -_math.frexp(big)[1]
    return _ldexp(m, k), k


def _stacked(f, a, *rest, empty=None):
    """Apply f to each matrix of a stack (..., M, N); results are stacked back."""
    a = _float(a)
    if a.ndim < 2:
        raise LinAlgError("%d-dimensional array given. Array must be at least two-dimensional" % a.ndim)
    if a.ndim == 2:
        return f(a, *rest)
    lead = a.shape[:-2]
    count = 1
    for d in lead:
        count *= d
    # (the stack's count, not -1: a matrix axis of 0 leaves -1 undetermined)
    flat = a.reshape((count,) + a.shape[-2:])
    if count == 0:
        # (an empty stack: no matrix to decompose, every output empty. empty(m, n, dtype) gives each output's
        # per-matrix shape and dtype, from the operation's definition: O(1), whatever m and n are)
        out = empty(a.shape[-2], a.shape[-1], a.dtype)
        if isinstance(out, list):
            return tuple(_np.zeros(lead + sh, dtype=dt) for sh, dt in out)
        return _np.zeros(lead + out[0], dtype=out[1])
    res = [f(flat[i], *rest) for i in range(flat.shape[0])]
    if isinstance(res[0], tuple):
        return tuple(_np.array([r[k] for r in res]).reshape(lead + _np.asarray(res[0][k]).shape) for k in range(len(res[0])))
    return _np.array(res).reshape(lead + _np.asarray(res[0]).shape)


def _square(a):
    # (an array of fewer than 2 dimensions first, with NumPy's error, before its shape[-2] is read)
    if a.ndim < 2:
        raise LinAlgError("%d-dimensional array given. Array must be at least two-dimensional" % a.ndim)
    if a.shape[-1] != a.shape[-2]:
        raise LinAlgError("Last 2 dimensions of the array must be square")


def det(a):
    a = _float(a)
    _square(a)
    r = _stacked(lambda m: _L.det(m), a, empty=lambda m, n, dt: ((), dt))
    return _np.float64(r) if not isinstance(r, _np.ndarray) else r


def slogdet(a):
    a = _float(a)
    _square(a)
    if a.ndim == 2:
        s, l = _L.slogdet(a)
        return _SlogdetResult(_np.float64(s), _np.float64(l))
    s, l = _stacked(lambda m: tuple(_L.slogdet(m)), a, empty=lambda m, n, dt: [((), dt), ((), _np.float64)])
    return _SlogdetResult(_np.asarray(s, _np.float64), _np.asarray(l, _np.float64))


class _SlogdetResult(tuple):
    def __new__(cls, sign, logabsdet):
        t = tuple.__new__(cls, (sign, logabsdet))
        return t

    @property
    def sign(self):
        return self[0]

    @property
    def logabsdet(self):
        return self[1]

    def __repr__(self):
        return "SlogdetResult(sign=%r, logabsdet=%r)" % (self[0], self[1])


def solve(a, b):
    """NumPy 2: b of shape (M,) is one vector for every matrix of the stack;
    otherwise b is (..., M, K), its stack dimensions broadcast with a's."""
    a, b = _float(a), _float(b)
    _square(a)
    if a.ndim == 2:
        return _L.solve(a, b)
    if b.ndim == 1:
        flat = a.reshape((-1,) + a.shape[-2:])
        return _np.array([_L.solve(flat[i], b) for i in range(flat.shape[0])]).reshape(a.shape[:-1])
    lead = _np.broadcast_shapes(a.shape[:-2], b.shape[:-2])
    A = _np.broadcast_to(a, lead + a.shape[-2:]).reshape((-1,) + a.shape[-2:])
    B = _np.broadcast_to(b, lead + b.shape[-2:]).reshape((-1,) + b.shape[-2:])
    return _np.array([_L.solve(A[i], B[i]) for i in range(A.shape[0])]).reshape(lead + b.shape[-2:])


def inv(a):
    a = _float(a)
    _square(a)
    return _stacked(_L.inv, a, empty=lambda m, n, dt: ((n, n), dt))


def matrix_power(a, n):
    a = _np.asarray(a)
    _square(a)
    if n == 0:
        return _np.broadcast_to(_np.eye(a.shape[-1], dtype=a.dtype), a.shape).copy()
    if n < 0:
        a = inv(a)
        n = -n
    result = None
    base = a
    while n:
        if n & 1:
            result = base if result is None else result @ base
        n >>= 1
        if n:
            base = base @ base
    return result


def cholesky(a, *, upper=False):
    a = _np.asarray(a)
    L = _chol(a, upper, True)
    return L.astype(_np.float32) if _single(a) else L


def _chol(a, upper, numpy_nan):
    # (numpy_nan: NumPy's rule, OpenBLAS potrf's, refusing only a pivot <= 0, so a NaN pivot passes and fills the
    # rest with NaN; without it MATLAB's, refusing any pivot not > 0, NaN included: MATLAB mode calls this so)
    a = _float(a)
    _square(a)
    # (upper=True reads the upper triangle, as NumPy's (LAPACK uplo='U'): the lower kernel factors the transpose,
    # whose lower triangle it is, and its factor transposed is the upper one; the lower triangle is not read)
    if upper:
        a = _np.swapaxes(a, -1, -2)
    L = _stacked(lambda m: _L.cholesky(m, False, numpy_nan), a, empty=lambda m, n, dt: ((n, n), dt))
    return _np.swapaxes(L, -1, -2) if upper else L


def _kernels():
    """Which code Sagebrush's linear algebra runs in this session: for each
    function backed by engine/nd, its path ("engine/nd", "typescript", or
    "undecided" before its first call that could use it), the kernel, why not
    engine/nd, the smallest n it is used for (below it, the older code,
    which is faster there), and whether the module was compiled ahead
    ("warm": "ready" once compiled; it changes the time of the first call,
    never its result), and the module memory's maximum in bytes ("memory_max":
    4 GiB, or less where so much address space can't be reserved; past it a
    call is refused; 0 before engine/nd runs)."""
    path, kernel, why, chol, lu, warm, memory_max = _L._kernels()
    k = lambda n: {"path": path, "kernel": kernel, "why": why, "from_n": n, "warm": warm, "memory_max": memory_max}
    return {"cholesky": k(chol), "solve": k(lu), "det": k(lu), "slogdet": k(lu), "inv": k(lu)}


class _Result(tuple):
    _fields = ()

    def __new__(cls, *values):
        return tuple.__new__(cls, values)

    def __getattr__(self, name):
        if name in self._fields:
            return self[self._fields.index(name)]
        raise AttributeError(name)

    def __repr__(self):
        return "%s(%s)" % (type(self).__name__, ", ".join("%s=%r" % (f, v) for f, v in zip(self._fields, self)))


class EigResult(_Result):
    _fields = ("eigenvalues", "eigenvectors")


class EighResult(_Result):
    _fields = ("eigenvalues", "eigenvectors")


class SVDResult(_Result):
    _fields = ("U", "S", "Vh")


class QRResult(_Result):
    _fields = ("Q", "R")


def _eig(a, balance=True):
    """eig with real results where they are real (Sagebrush's own callers:
    MATLAB's eig, Sage's matrices, np.roots); balanced first, as LAPACK's
    dgeev (so NumPy's eig) is, unless balance is False (MATLAB's
    eig(A, "nobalance"))"""
    a = _float(a)
    _square(a)
    nobalance = not balance
    return _stacked(lambda m: _L.eig(m, nobalance), a, empty=lambda m, n, dt: [((n,), dt), ((n, n), dt)])


def _eigvals(a, balance=True):
    return _eig(a, balance)[0]


def eig(a):
    """Eigenvalues and right eigenvectors, complex (as NumPy 2.5 returns
    them, also when they are real)."""
    # (complex64 for float32, as NumPy's)
    t = _np.complex64 if _np.asarray(a).dtype == _np.float32 else _np.complex128
    w, v = _eig(a)
    return EigResult(_np.asarray(w).astype(t), _np.asarray(v).astype(t))


def eigvals(a):
    return eig(a)[0]


def _uplo(UPLO):
    # (NumPy's: either case, anything else a ValueError, checked before the array is looked at)
    UPLO = UPLO.upper()
    if UPLO not in ("L", "U"):
        raise ValueError("UPLO argument must be 'L' or 'U'")
    return UPLO


def _single(a):
    """float32 when NumPy computes a's decomposition in single precision (a float32 array): Sagebrush computes in
    float64 and rounds the results to float32, as NumPy returns them."""
    return getattr(a, "dtype", None) == _np.float32


def eigh(a, UPLO="L"):
    return _eigh(a, UPLO, False)


def _eigh(a, UPLO, _values):
    UPLO = _uplo(UPLO)
    a = _np.asarray(a)
    single = _single(a)
    a = _float(a)
    _square(a)
    w, v = _stacked(lambda m: _L.eigh(m, UPLO == "U", _values), a, empty=lambda m, n, dt: [((n,), _np.float64), ((n, n), dt)])
    if single:
        w, v = w.astype(_np.float32), v.astype(_np.float32)
    return EighResult(w, v)


def eigvalsh(a, UPLO="L"):
    # (the eigenvalues as eigh's, but for a 2 x 2 with a NaN or an Inf, where LAPACK's values-only path differs)
    return _eigh(a, UPLO, True)[0]


def _svd1(m, full, uv):
    m, k = _scaled(m)
    if not uv:
        return _ldexp(_L.svd(m, False, False), -k)
    u, s, vh = _L.svd(m, full, True)
    return u, _ldexp(s, -k), vh


def _svd_hermitian(a, compute_uv=True):
    """The SVD of the Hermitian (real symmetric) matrices a (..., N, N), as
    NumPy's svd(a, hermitian=True): from eigh of the lower triangle (only it
    is read), the singular values the eigenvalues' absolute values in
    descending order, U the eigenvectors in that order and Vh = (U * sign)^T,
    the signs (copysign(1, eigenvalue), as NumPy 2's) moved into Vh.
    full_matrices plays no part. For pinv's and matrix_rank's
    hermitian=True too."""
    if not compute_uv:
        s = _np.abs(eigvalsh(a))
        return _np.sort(s, axis=-1)[..., ::-1]
    s, u = eigh(a)
    sgn = _np.copysign(1.0, s)
    s = _np.abs(s)
    sidx = _np.argsort(s, axis=-1)[..., ::-1]
    # (take_along_axis on the last axis, by rows of the flattened stack)
    n = s.shape[-1]
    if s.size == 0:
        return SVDResult(u, s, _np.swapaxes(u, -1, -2))
    rows = _np.arange(s.size // n)[:, None]
    idx = sidx.reshape(-1, n)
    sgn = sgn.reshape(-1, n)[rows, idx].reshape(s.shape)
    s = s.reshape(-1, n)[rows, idx].reshape(s.shape)
    ut = _np.swapaxes(u, -1, -2).reshape(-1, n, n)[rows, idx]
    u = _np.swapaxes(ut.reshape(u.shape), -1, -2)
    vt = _np.swapaxes(u * sgn[..., None, :], -1, -2)
    return SVDResult(u, s, vt)


def svd(a, full_matrices=True, compute_uv=True, hermitian=False):
    a = _np.asarray(a)
    if hermitian:
        return _svd_hermitian(a, compute_uv)
    single = _single(a)
    a = _float(a)
    if a.ndim >= 2 and not _L.allfinite(a):
        r = _svd_nonfinite(a, full_matrices, compute_uv)
    else:
        r = _svd(a, full_matrices, compute_uv)
    if single:
        return r.astype(_np.float32) if not compute_uv else SVDResult(*(x.astype(_np.float32) for x in r))
    return r


def _svd_nonfinite(a, full_matrices, compute_uv):
    """svd of a stack with a NaN or an Inf, as NumPy 2.5.1's: a NaN is
    LinAlgError (dgesdd refuses it). A matrix with an Inf and no NaN has NaN
    singular values: dgesdd scales it by 0, NaN at each Inf, 0 elsewhere.
    Infs on the diagonal only: U and Vh permutations, dbdsqr's sort of that
    diagonal (NaN compares false; 1 x 1: U = -1, NaN's sign bit on x86);
    elsewhere they are NaN (NumPy's are NaN, or partly)."""
    if _np.isnan(a).any():
        raise LinAlgError("SVD did not converge")

    def one(m):
        if _L.allfinite(m):
            return _svd1(m, full_matrices, compute_uv)
        r, c = m.shape
        k = min(r, c)
        s = _np.full(k, _np.nan)
        if not compute_uv:
            return s
        u, v = _np.eye(r), _np.eye(c)
        if (~_np.isfinite(m) & ~_np.eye(r, c, dtype=bool)).any():
            u[:], v[:] = _np.nan, _np.nan
        elif k == 1:
            u[0, 0] = -1.0
        else:
            z = _np.isfinite(_np.diagonal(m)).tolist()
            p = list(range(k))
            for i in range(k - 1):
                j = max([0] + [j for j in range(1, k - i) if z[0] and z[j]])
                e = k - 1 - i
                z[j], z[e], p[j], p[e] = z[e], z[j], p[e], p[j]
            u[:, :k], v[:k] = u[:, p], v[p]
        return (u if full_matrices else u[:, :k], s, v if full_matrices else v[:k])
    r = _stacked(one, a)
    return r if not compute_uv else SVDResult(*r)


def _svd(a, full_matrices=True, compute_uv=True):
    """svd in float64, a NaN or an Inf passed through to the results rather
    than refused (MATLAB's norm, cond and svd, and Sage's, call this)."""
    a = _float(a)
    if not compute_uv:
        return _stacked(lambda m: _svd1(m, False, False), a, empty=lambda m, n, dt: ((min(m, n),), _np.float64))
    def svd_empty(m, n, dt):
        k = min(m, n)
        return [((m, m) if full_matrices else (m, k), dt), ((k,), _np.float64), ((n, n) if full_matrices else (k, n), dt)]
    u, s, vh = _stacked(lambda m: _svd1(m, full_matrices, True), a, empty=svd_empty)
    return SVDResult(u, s, vh)


def svdvals(x):
    return svd(x, compute_uv=False)


def qr(a, mode="reduced"):
    a = _np.asarray(a)
    single = _single(a)
    a = _float(a)

    def qr1(m):
        m, k = _scaled(m)
        q, r = _L.qr(m, mode == "complete")
        return q, _ldexp(r, -k)
    def qr_empty(m, n, dt):
        k = min(m, n)
        return [((m, m) if mode == "complete" else (m, k), dt), ((m, n) if mode == "complete" else (k, n), dt)]
    q, r = _stacked(qr1, a, empty=qr_empty)
    if single:
        q, r = q.astype(_np.float32), r.astype(_np.float32)
    if mode == "r":
        return r
    return QRResult(q, r)


def pinv(a, rcond=None, hermitian=False, *, rtol=None):
    a0 = _np.asarray(a)
    a = _float(a)
    if rtol is None:
        rtol = 1e-15 if rcond is None else rcond
    if a.ndim >= 2 and (a.shape[-1] == 0 or a.shape[-2] == 0 or a.size == 0):
        # (no singular values: the pseudoinverse of an m x n empty matrix is n x m, empty, per matrix)
        # (the input's dtype only when the matrices themselves are empty, as NumPy's: an empty stack of
        # nonempty matrices takes NumPy's ordinary path, and comes back float64)
        keep = a.shape[-1] * a.shape[-2] == 0
        return _np.zeros(a.shape[:-2] + (a.shape[-1], a.shape[-2]), dtype=a0.dtype if keep else _np.float64)
    u, s, vh = svd(a, full_matrices=False)
    cutoff = rtol * _np.max(s, axis=-1, keepdims=True)
    sinv = _np.where(s > cutoff, 1.0 / _np.where(s > cutoff, s, 1.0), 0.0)
    return _np.matmul(_np.swapaxes(vh, -1, -2) * sinv[..., None, :], _np.swapaxes(u, -1, -2))


def matrix_rank(A, tol=None, hermitian=False, *, rtol=None):
    A = _float(A)
    if A.ndim < 2:
        return int(not _np.all(A == 0))
    S = svd(A, compute_uv=False)
    if S.shape[-1] == 0:
        # (no singular values: rank 0 for each matrix)
        return _np.zeros(A.shape[:-2], dtype=_np.int64) if A.ndim > 2 else 0
    if tol is None:
        if rtol is None:
            rtol = max(A.shape[-2:]) * _np.finfo(_np.float64).eps
        tol = S.max(axis=-1, keepdims=True) * rtol
    return _np.count_nonzero(S > tol, axis=-1)


def lstsq(a, b, rcond=None):
    a, b = _float(a), _float(b)
    m, n = a.shape
    vec = b.ndim == 1
    B = b.reshape(-1, 1) if vec else b
    # a and b scaled alike leave x unchanged (and 1/s representable)
    a0, B0 = a, B
    a, k = _scaled(a)
    B = _ldexp(B, k)
    u, s, vh = svd(a, full_matrices=False)
    if rcond is None:
        rcond = _np.finfo(_np.float64).eps * max(m, n)
    cutoff = rcond * (s.max() if s.size else 0.0)
    keep = s > cutoff
    rank = int(_np.sum(keep))
    sinv = _np.where(keep, 1.0 / _np.where(keep, s, 1.0), 0.0)
    x = vh.T @ (sinv[:, None] * (u.T @ B))
    if rank == n and m > n:
        r = B0 - a0 @ x
        resid = _np.sum(r * r, axis=0)
    else:
        resid = _np.zeros(0)
    if vec:
        x = x.ravel()
    return x, resid, rank, _ldexp(s, -k)


def norm(x, ord=None, axis=None, keepdims=False):
    x = _np.asarray(x)
    if x.dtype.kind not in "fc":
        x = x.astype(_np.float64)
    if axis is None and ord is None:
        r = _np.sqrt(_np.sum((x * x.conj()).real if x.dtype.kind == "c" else x * x))
        if keepdims:
            return r.reshape((1,) * x.ndim) if isinstance(r, _np.ndarray) else _np.full((1,) * x.ndim, r)
        return r
    if axis is None:
        axis = tuple(range(x.ndim)) if x.ndim <= 2 else None
        if x.ndim == 1:
            axis = (0,)
    if isinstance(axis, int):
        axis = (axis,)
    if len(axis) == 1:
        a = _np.abs(x)
        if ord is None or ord == 2:
            return _np.sqrt(_np.sum(a * a, axis=axis, keepdims=keepdims))
        if ord == _np.inf:
            return _np.max(a, axis=axis, keepdims=keepdims)
        if ord == -_np.inf:
            return _np.min(a, axis=axis, keepdims=keepdims)
        if ord == 0:
            return _np.sum(a != 0, axis=axis, keepdims=keepdims).astype(_np.float64)
        if ord == 1:
            return _np.sum(a, axis=axis, keepdims=keepdims)
        return _np.sum(a ** ord, axis=axis, keepdims=keepdims) ** (1.0 / ord)
    r0, r1 = axis
    a = _np.abs(x)
    if ord is None or ord == "fro":
        r = _np.sqrt(_np.sum(a * a, axis=axis))
    elif ord == "nuc":
        r = _np.sum(svd(_np.moveaxis(x, axis, (-2, -1)), compute_uv=False), axis=-1)
    elif ord in (2, -2):
        s = svd(_np.moveaxis(x, axis, (-2, -1)), compute_uv=False)
        if s.shape[-1] == 0:
            # (no singular values: NumPy's 2-norm is 0 (its maximum starts at 0); the -2 norm, a minimum, has none)
            if ord == -2:
                raise ValueError("zero-size array to reduction operation minimum which has no identity")
            r = _np.zeros(s.shape[:-1]) if s.ndim > 1 else _np.float64(0.0)
        else:
            r = _np.max(s, axis=-1) if ord == 2 else _np.min(s, axis=-1)
    elif ord in (1, -1):
        cs = _np.sum(a, axis=r0)
        r = _np.max(cs, axis=r1 - 1 if r1 > r0 else r1) if ord == 1 else _np.min(cs, axis=r1 - 1 if r1 > r0 else r1)
    elif ord in (_np.inf, -_np.inf):
        rs = _np.sum(a, axis=r1)
        r = _np.max(rs, axis=r0 if r0 < r1 else r0 - 1) if ord == _np.inf else _np.min(rs, axis=r0 if r0 < r1 else r0 - 1)
    else:
        raise ValueError("Invalid norm order for matrices.")
    if keepdims:
        shape = list(x.shape)
        shape[r0] = shape[r1] = 1
        r = _np.asarray(r).reshape(shape)
    return r


def vector_norm(x, /, *, axis=None, keepdims=False, ord=2):
    x = _np.asarray(x)
    if axis is None:
        return norm(x.ravel(), ord=ord, keepdims=False) if not keepdims else norm(x.ravel(), ord=ord).reshape((1,) * x.ndim)
    return norm(x, ord=ord, axis=axis, keepdims=keepdims)


def matrix_norm(x, /, *, keepdims=False, ord="fro"):
    return norm(x, ord=ord, axis=(-2, -1), keepdims=keepdims)


def cond(x, p=None):
    x = _float(x)
    if x.ndim >= 2 and x.shape[-1] * x.shape[-2] == 0:
        raise LinAlgError("cond is not defined on empty arrays")
    if p is None or p in (2, -2):
        # (as NumPy 2.5.1's: svd's singular values (its errors: fewer than 2 dimensions, a NaN; an Inf gives NaN), and
        # a NaN ratio Inf unless the matrix has a NaN)
        s = svd(x, compute_uv=False)
        with _np.errstate(all="ignore"):
            r = s[..., 0] / s[..., -1] if p != -2 else s[..., -1] / s[..., 0]
        nan_mask = _np.isnan(r) & ~_np.asarray(_np.isnan(x).any(axis=(-2, -1)))
        if nan_mask.any():
            r = _np.where(nan_mask, _np.inf, r)
            r = r if r.ndim else _np.float64(float(r))
        return r
    return norm(x, p, axis=(-2, -1)) * norm(inv(x), p, axis=(-2, -1))


def multi_dot(arrays, *, out=None):
    r = _np.asarray(arrays[0])
    for a in arrays[1:]:
        r = r @ _np.asarray(a)
    return r


def trace(x, /, *, offset=0, dtype=None):
    return _np.trace(x, offset)


def outer(x1, x2, /):
    return _np.outer(x1, x2)


def cross(x1, x2, /, *, axis=-1):
    return _np.cross(x1, x2)


def matmul(x1, x2, /):
    return _np.matmul(x1, x2)


def diagonal(x, /, *, offset=0):
    return _np.diagonal(x, offset)


def tensorsolve(a, b, axes=None):
    a, b = _np.asarray(a), _np.asarray(b)
    n = b.size
    return solve(a.reshape(n, -1), b.ravel()).reshape(a.shape[b.ndim:])


def tensorinv(a, ind=2):
    a = _np.asarray(a)
    oshape = a.shape[:ind]
    ishape = a.shape[ind:]
    n = 1
    for s in oshape:
        n *= s
    return inv(a.reshape(n, -1)).reshape(ishape + oshape)
