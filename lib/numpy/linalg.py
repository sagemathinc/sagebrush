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
    return _chol(a, upper, True)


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


def eigh(a, UPLO="L"):
    a = _float(a)
    _square(a)
    w, v = _stacked(lambda m: _L.eigh(m, UPLO == "U"), a, empty=lambda m, n, dt: [((n,), _np.float64), ((n, n), dt)])
    return EighResult(w, v)


def eigvalsh(a, UPLO="L"):
    return eigh(a, UPLO)[0]


def _svd1(m, full, uv):
    m, k = _scaled(m)
    if not uv:
        return _ldexp(_L.svd(m, False, False), -k)
    u, s, vh = _L.svd(m, full, True)
    return u, _ldexp(s, -k), vh


def svd(a, full_matrices=True, compute_uv=True, hermitian=False):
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
    if mode not in ("reduced", "complete", "r", "raw"):
        import warnings
        if mode in ("f", "full"):
            warnings.warn("The 'full' option is deprecated in favor of 'reduced'.\n"
                          "For backward compatibility let mode default.", DeprecationWarning, stacklevel=2)
            mode = "reduced"
        elif mode in ("e", "economic"):
            warnings.warn("The 'economic' option is deprecated.", DeprecationWarning, stacklevel=2)
            mode = "economic"
        else:
            raise ValueError(f"Unrecognized mode '{mode}'")
    if mode in ("r", "raw", "economic"):
        return _qr_raw(a, mode)
    a = _float(a)

    def qr1(m):
        m, k = _scaled(m)
        q, r = _L.qr(m, mode == "complete")
        return q, _ldexp(r, -k)
    def qr_empty(m, n, dt):
        k = min(m, n)
        return [((m, m) if mode == "complete" else (m, k), dt), ((m, n) if mode == "complete" else (k, n), dt)]
    q, r = _stacked(qr1, a, empty=qr_empty)
    return QRResult(q, r)


def _qr_raw(a, mode):
    """qr's modes from LAPACK dgeqrf's output (h, tau), as NumPy's: "raw", (h transposed, tau); "r", R (the upper
    triangle of h's first min(M, N) rows); "economic" (deprecated), h itself."""
    rt = _real_t(a)
    a = _float(a)
    h, tau = _stacked(lambda m: tuple(_L.qr_raw(m)), a, empty=lambda m, n, dt: [((m, n), dt), ((min(m, n),), dt)])
    if mode == "r":
        return _np.triu(h[..., :min(a.shape[-2:]), :]).astype(rt)
    if mode == "raw":
        return _np.swapaxes(h, -1, -2).astype(rt), tau.astype(rt)
    return h.astype(rt)


def _real_t(*arrays):
    """NumPy linalg's result type for real inputs: float32 when every input is float32, else float64 (computed in
    float64 either way, as NumPy's _commonType)."""
    return _np.float32 if all(_np.asarray(x).dtype == _np.float32 for x in arrays) else _np.float64


def pinv(a, rcond=None, hermitian=False, *, rtol=_np._NoValue):
    """As NumPy 2.5's: the cutoff rcond (default 1e-15), or rtol (None: max(M, N) eps of a's dtype), relative to each
    matrix's largest singular value, broadcast against the stack ([..., newaxis])."""
    a = _np.asarray(a)
    if rcond is None:
        if rtol is _np._NoValue:
            rcond = 1e-15
        elif rtol is None:
            # (finfo of a's own dtype, as NumPy's: an integer or boolean array is refused)
            if a.dtype.kind not in "fc":
                raise ValueError("data type %r not compatible with finfo" % (a.dtype,))
            rcond = max(a.shape[-2:]) * _np.finfo(a.dtype).eps
        else:
            rcond = rtol
    elif rtol is not _np._NoValue:
        raise ValueError("`rtol` and `rcond` can't be both set.")
    rcond = _np.asarray(rcond)
    if a.size == 0 and _math.prod(a.shape[-2:]) == 0:
        # (no singular values: the pseudoinverse of an m x n empty matrix is n x m, empty, per matrix, of a's dtype;
        # an empty stack of nonempty matrices takes the ordinary path, as NumPy's)
        m, n = a.shape[-2:]
        return _np.zeros(a.shape[:-2] + (n, m), dtype=a.dtype)
    u, s, vt = svd(a, full_matrices=False, hermitian=hermitian)
    rt = _real_t(a)
    u, s, vt = u.astype(rt), s.astype(rt), vt.astype(rt)
    cutoff = rcond[..., _np.newaxis] * _np.amax(s, axis=-1, keepdims=True)
    large = s > cutoff
    if large.shape != s.shape:
        # (NumPy's divide(1, s, where=large, out=s): the cutoffs' stack must fit the singular values')
        sh = lambda t: "(%s%s)" % (",".join(str(d) for d in t), "," if len(t) == 1 else "")
        raise ValueError("non-broadcastable output operand with shape %s doesn't match the broadcast shape %s"
                         % (sh(s.shape), sh(large.shape)))
    # (NumPy's floating-point errors: 1/0 for a zero singular value kept (a negative cutoff), then the Inf times
    # a zero of U, and in the product)
    if _np.any(large & (s == 0)):
        _fp_error("divide", "divide")
    s = _np.where(large, 1 / _np.where(large, s, 1), 0).astype(rt)
    ut = _np.swapaxes(u, -1, -2)
    p = _np.multiply(s[..., _np.newaxis], ut)
    # (Inf times 0: in the product s U^T, then in V (s U^T))
    if _np.any(_np.isinf(s)[..., _np.newaxis] & (ut == 0)):
        _fp_error("invalid", "multiply")
    v = _np.swapaxes(vt, -1, -2)
    res = _np.matmul(v, p)
    if _np.any(_np.isinf(p)) and _np.any(_np.matmul((v == 0).astype(_np.float64), _np.isinf(p).astype(_np.float64)) > 0):
        _fp_error("invalid", "matmul")
    return res


def matrix_rank(A, tol=None, hermitian=False, *, rtol=None):
    """As NumPy 2.5's: singular values above tol (or rtol, default max(M, N) eps of the singular values' dtype, times
    the largest), tol and rtol broadcast against the stack ([..., newaxis])."""
    if rtol is not None and tol is not None:
        raise ValueError("`tol` and `rtol` can't be both set.")
    A = _np.asarray(A)
    if A.ndim < 2:
        return int(not _np.all(A == 0))
    S = svd(A, compute_uv=False, hermitian=hermitian).astype(_real_t(A))
    if tol is None:
        if rtol is None:
            rtol = max(A.shape[-2:]) * _np.finfo(S.dtype).eps
        else:
            rtol = _np.asarray(rtol)[..., _np.newaxis]
        tol = S.max(axis=-1, keepdims=True, initial=0) * rtol
    else:
        tol = _np.asarray(tol)[..., _np.newaxis]
    return _np.count_nonzero(S > tol, axis=-1)


# LAPACK's dlamch("S") (the safe minimum), and dgelsd's range for A and B: smlnum = dlamch("S") / dlamch("P")
_SAFMIN = 2.2250738585072014e-308
_SMLNUM = _SAFMIN / 2.220446049250313e-16
_BIGNUM = 1 / _SMLNUM


def _dlascl(x, cfrom, cto):
    """LAPACK's dlascl: x * (cto / cfrom), in steps of safmin or 1/safmin that neither overflow nor underflow (an
    infinite cfrom multiplies by cto / cfrom, a 0 or infinite cto by cto itself)."""
    small, big = _SAFMIN, 1 / _SAFMIN
    cfromc, ctoc = cfrom, cto
    while True:
        cfrom1 = cfromc * small
        if cfrom1 == cfromc:
            mul, done = ctoc / cfromc, True
        else:
            cto1 = ctoc / big
            if cto1 == ctoc:
                mul, done, cfromc = ctoc, True, 1.0
            elif abs(cfrom1) > abs(ctoc) and ctoc != 0:
                mul, done, cfromc = small, False, cfrom1
            elif abs(cto1) > abs(cfromc):
                mul, done, ctoc = big, False, cto1
            else:
                mul, done = ctoc / cfromc, True
                if mul == 1:
                    return x
        x = x * mul
        if done:
            return x


def _dlange_max(x):
    """LAPACK's dlange("M"): the largest |x|, NaN when x has a NaN, 0 when x is empty."""
    if x.size == 0:
        return 0.0
    if _np.any(_np.isnan(x)):
        return float("nan")
    return float(_np.max(_np.abs(x)))


def _lstsq1(a, B, rcond, m, n):
    """LAPACK dgelsd's least squares (NumPy's lstsq): (x, the residual rows' sums of squares, rank, s). A and B
    brought into [smlnum, bignum] first, and x and s back after, as dgelsd's dlascl calls (the residual rows are
    left in B's scaled units, as dgelsd leaves them); one singular value: rank 1 unless it is 0 (dlalsd's case
    n = 1); otherwise singular values s <= rcnd max(s) are 0, rcnd = rcond, or dlamch("E") = 2^-53 when rcond <= 0
    or rcond >= 1 (dlalsd)."""
    k = B.shape[1]
    mn = min(m, n)
    if m == 0 or n == 0:
        # (dgelsd's quick return: rank 0, B untouched, so with n = 0 the residual rows are all of B)
        return _np.zeros((n, k)), _np.sum(B * B, axis=0), 0, _np.zeros(0)
    if not _np.all(_np.isfinite(a)):
        raise LinAlgError("SVD did not converge in Linear Least Squares")
    anrm = float(_np.max(_np.abs(a)))
    if anrm == 0:
        return _np.zeros((n, k)), _np.zeros(k), 0, _np.zeros(mn)
    iascl = 0
    if anrm < _SMLNUM:
        a, iascl = _dlascl(a, anrm, _SMLNUM), 1
    elif anrm > _BIGNUM:
        a, iascl = _dlascl(a, anrm, _BIGNUM), 2
    bnrm = _dlange_max(B)
    ibscl = 0
    if 0 < bnrm < _SMLNUM:
        B, ibscl = _dlascl(B, bnrm, _SMLNUM), 1
    elif bnrm > _BIGNUM:
        B, ibscl = _dlascl(B, bnrm, _BIGNUM), 2
    if m > n and not _np.all(_np.isfinite(B)):
        # (an Inf or NaN in B: Q^T B by dgeqrf's reflectors first, as dgelsd transforms B, so a row the reflectors
        # don't reach (tau = 0) stays out of x, and the rest solved from R)
        h, _tau, C = _L.qr_raw_qtb(a, B)
        u, s, vh = svd(_np.triu(h[:n]), full_matrices=False)
        Bn, tail = C[:n], C[n:]
    else:
        u, s, vh = svd(a, full_matrices=False)
        Bn, tail = B, None
    if mn == 1:
        keep = s != 0
    else:
        rcnd = 2.0 ** -53 if (rcond <= 0 or rcond >= 1) else rcond
        smax = s.max()
        tol = rcnd * smax
        if _np.any(_np.abs(s - tol) <= 64 * max(m, n) * 2.220446049250313e-16 * smax):
            # (a singular value within the SVD's rounding of the cutoff: the rank from dgelsd's bidiagonal, whose
            # singular values are accurate relative to themselves; the largest that many are kept)
            keep = _np.arange(mn) < mn - _L.gelsd_count(a, float(tol))
        else:
            keep = ~(s <= tol)
    rank = int(_np.count_nonzero(keep))
    # (u^T B divided by s, not multiplied by 1/s: 1/s overflows for a subnormal s)
    c = u.T @ Bn
    x = vh.T @ _np.where(keep[:, None], c / _np.where(keep, s, 1.0)[:, None], 0.0)
    if rank == n and m > n and k:
        # (the rows past n of Q^T B, as dgelsd leaves them in B)
        if tail is None:
            tail = _L.qr_qtb(a, B, True)[0][n:]
        resid = _np.sum(tail * tail, axis=0)
    else:
        resid = _np.zeros(k)
    if iascl == 1:
        x, s = _dlascl(x, anrm, _SMLNUM), _dlascl(s, _SMLNUM, anrm)
    elif iascl == 2:
        x, s = _dlascl(x, anrm, _BIGNUM), _dlascl(s, _BIGNUM, anrm)
    if ibscl == 1:
        x = _dlascl(x, _SMLNUM, bnrm)
    elif ibscl == 2:
        x = _dlascl(x, _BIGNUM, bnrm)
    return x, resid, rank, s


def lstsq(a, b, rcond=None):
    """As NumPy 2.5's (LAPACK dgelsd): rank as a NumPy int32, the residuals only when the rank is N and M > N,
    float32 results for float32 inputs."""
    a, b = _np.asarray(a), _np.asarray(b)
    is_1d = b.ndim == 1
    if is_1d:
        b = b[:, _np.newaxis]
    for x in (a, b):
        if x.ndim != 2:
            raise LinAlgError("%d-dimensional array given. Array must be two-dimensional" % x.ndim)
    m, n = a.shape
    if b.shape[0] != m:
        raise LinAlgError("Incompatible dimensions")
    rt = _real_t(a, b)
    a, B = _float(a), _float(b)
    if rcond is None:
        rcond = _np.finfo(_np.float64).eps * max(n, m)
    else:
        # (rcond is the gufunc's float64 input: a string or complex one refused as NumPy's cast refuses it)
        r = _np.asarray(rcond)
        if r.dtype.kind == "c":
            raise TypeError("float() argument must be a string or a real number, not 'complex'")
        if r.dtype.kind not in "biuf":
            raise _np._UFuncTypeError("Cannot cast ufunc 'lstsq' input 2 from %r to dtype('float64') with casting rule "
                                      "'same_kind'" % (r.dtype,))
    with _np.errstate(all="ignore"):
        x, resid, rank, s = _lstsq1(a, B, rcond, m, n)
    if is_1d:
        x = x[:, 0]
    if rank != n or m <= n:
        resid = _np.zeros(0)
    return x.astype(rt), resid.astype(rt), _np.int32(rank), s.astype(rt)


def _fp_error(kind, what):
    """NumPy's floating-point error of the kind ("divide" or "invalid") under the error state (np.seterr)."""
    msg = ("divide by zero" if kind == "divide" else "invalid value") + " encountered in " + what
    mode = _np.geterr()[kind]
    if mode == "raise":
        raise FloatingPointError(msg)
    if mode == "warn":
        import warnings
        warnings.warn(msg, RuntimeWarning, stacklevel=3)


def _reshape(r, shape):
    """r.reshape(shape) as NumPy's, for an array or a NumPy scalar (a scalar to () stays a scalar)."""
    if not isinstance(r, _np.ndarray) and len(shape) == 0:
        return r
    return _np.reshape(r, shape)


def _multi_svd_norm(x, row_axis, col_axis, op, initial=None):
    y = _np.moveaxis(x, (row_axis, col_axis), (-2, -1))
    s = svd(y, compute_uv=False).astype(_real_t(x))
    return op(s, axis=-1) if initial is None else op(s, axis=-1, initial=initial)


def norm(x, ord=None, axis=None, keepdims=False):
    """As NumPy 2.5's."""
    x = _np.asarray(x)
    if x.dtype.kind not in "fc":
        x = x.astype(_np.float64)
    if axis is None:
        ndim = x.ndim
        if ord is None or (isinstance(ord, str) and ord in ("f", "fro") and ndim == 2) or (ord == 2 and ndim == 1):
            r = _np.sqrt(_np.sum((x * x.conj()).real if x.dtype.kind == "c" else x * x))
            if keepdims:
                return _reshape(r, (1,) * ndim)
            return r
    nd = x.ndim
    if axis is None:
        axis = tuple(range(nd))
    elif not isinstance(axis, tuple):
        try:
            axis = int(axis)
        except Exception as e:
            raise TypeError("'axis' must be None, an integer or a tuple of integers") from e
        axis = (axis,)
    if len(axis) == 1:
        if isinstance(ord, str):
            raise ValueError(f"Invalid norm order '{ord}' for vectors")
        if ord == _np.inf:
            return _np.abs(x).max(axis=axis, keepdims=keepdims, initial=0)
        if ord == -_np.inf:
            return _np.abs(x).min(axis=axis, keepdims=keepdims)
        if ord == 0:
            return (x != 0).astype(x.real.dtype).sum(axis=axis, keepdims=keepdims)
        if ord == 1:
            return _np.add.reduce(_np.abs(x), axis=axis, keepdims=keepdims)
        if ord is None or ord == 2:
            s = (x.conj() * x).real
            return _np.sqrt(_np.add.reduce(s, axis=axis, keepdims=keepdims))
        absx = _np.abs(x)
        if ord < 0 and _np.any(absx == 0):
            _fp_error("divide", "reciprocal" if type(ord) is int and ord == -1 else "power")
        with _np.errstate(divide="ignore"):
            absx = absx ** ord
        ret = _np.add.reduce(absx, axis=axis, keepdims=keepdims)
        p = _np.reciprocal(ord, dtype=ret.dtype)
        if p < 0 and _np.any(ret == 0):
            _fp_error("divide", "power" if isinstance(ret, _np.ndarray) else "scalar power")
        with _np.errstate(divide="ignore"):
            return ret ** p
    if len(axis) != 2:
        raise ValueError("Improper number of dimensions to norm.")
    row_axis = _np._normalize_axis_index(axis[0], nd)
    col_axis = _np._normalize_axis_index(axis[1], nd)
    if row_axis == col_axis:
        raise ValueError("Duplicate axes given.")
    if ord == 2:
        ret = _multi_svd_norm(x, row_axis, col_axis, _np.amax, 0)
    elif ord == -2:
        ret = _multi_svd_norm(x, row_axis, col_axis, _np.amin)
    elif ord == 1:
        if col_axis > row_axis:
            col_axis -= 1
        ret = _np.add.reduce(_np.abs(x), axis=row_axis).max(axis=col_axis, initial=0)
    elif ord == _np.inf:
        if row_axis > col_axis:
            row_axis -= 1
        ret = _np.add.reduce(_np.abs(x), axis=col_axis).max(axis=row_axis, initial=0)
    elif ord == -1:
        if col_axis > row_axis:
            col_axis -= 1
        ret = _np.add.reduce(_np.abs(x), axis=row_axis).min(axis=col_axis)
    elif ord == -_np.inf:
        if row_axis > col_axis:
            row_axis -= 1
        ret = _np.add.reduce(_np.abs(x), axis=col_axis).min(axis=row_axis)
    elif ord is None or (isinstance(ord, str) and ord in ("fro", "f")):
        ret = _np.sqrt(_np.add.reduce((x.conj() * x).real, axis=axis))
    elif isinstance(ord, str) and ord == "nuc":
        ret = _multi_svd_norm(x, row_axis, col_axis, _np.sum, 0)
    else:
        raise ValueError("Invalid norm order for matrices.")
    if keepdims:
        ret_shape = list(x.shape)
        ret_shape[axis[0]] = 1
        ret_shape[axis[1]] = 1
        ret = _reshape(ret, ret_shape)
    return ret


def vector_norm(x, /, *, axis=None, keepdims=False, ord=2):
    """As NumPy 2.5's: any number of axes, flattened together into one."""
    x = _np.asanyarray(x)
    shape = list(x.shape)
    if axis is None:
        x = x.ravel()
        _axis = 0
    elif isinstance(axis, tuple):
        normalized_axis = _np._normalize_axis_tuple(axis, x.ndim)
        rest = tuple(i for i in range(x.ndim) if i not in normalized_axis)
        newshape = axis + rest
        x = _np.transpose(x, newshape).reshape((_math.prod([x.shape[i] for i in axis]), *[x.shape[i] for i in rest]))
        _axis = 0
    else:
        _axis = axis
    res = norm(x, axis=_axis, ord=ord)
    if keepdims:
        _axis = _np._normalize_axis_tuple(range(len(shape)) if axis is None else axis, len(shape))
        for i in _axis:
            shape[i] = 1
        res = _reshape(res, tuple(shape))
    return res


def matrix_norm(x, /, *, keepdims=False, ord="fro"):
    return norm(_np.asanyarray(x), axis=(-2, -1), keepdims=keepdims, ord=ord)


def cond(x, p=None):
    x = _float(x)
    if x.ndim >= 2 and x.shape[-1] * x.shape[-2] == 0:
        raise LinAlgError("cond is not defined on empty arrays")
    if p is None or p in (2, -2):
        s = svd(x, compute_uv=False)
        return s[..., 0] / s[..., -1] if p != -2 else s[..., -1] / s[..., 0]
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
