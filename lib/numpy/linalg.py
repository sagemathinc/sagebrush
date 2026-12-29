"""numpy.linalg: LU, QR, Cholesky, eigenvalues (symmetric and general) and
the SVD, from src/runtime/numpy_linalg.ts, with numpy's API on top.
Stacks of matrices (..., M, N) are handled one matrix at a time.
"""

import math as _math
import operator as _operator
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


def _single(*xs):
    """True when every input, as an array (a list of float32 values too), is float32: NumPy's result type is then
    single precision; it computes in double and casts the results back, and so does Sagebrush"""
    # (by name: a byte-swapped float32 too)
    return all(_np.asarray(x).dtype.name == "float32" for x in xs)


def _to_single(r):
    if isinstance(r, tuple):
        items = [_to_single(x) for x in r]
        return tuple(items) if type(r) is tuple else type(r)(*items)
    if isinstance(r, (_np.ndarray, _np.generic)):
        if r.dtype == _np.float64:
            return r.astype(_np.float32) if isinstance(r, _np.ndarray) else _np.float32(r)
        if r.dtype == _np.complex128:
            return r.astype(_np.complex64) if isinstance(r, _np.ndarray) else _np.complex64(r)
    return r


def _single_out(r, *inputs):
    """r in single precision when every input is float32, else as it is"""
    return _to_single(r) if _single(*inputs) else r


@_np._quiet
def _ldexp(x, k):
    """x * 2^k for any integer k (2.0**k alone overflows past 1023)."""
    while k > 1000:
        x, k = x * 2.0 ** 1000, k - 1000
    while k < -1000:
        x, k = x * 2.0 ** -1000, k + 1000
    return x * 2.0 ** k


def _scaled(m):
    """(m * 2^k, k), for the SVD: the largest entry brought to the nearer edge of [2^-459, 2^459] when it is outside,
    as LAPACK's dgesdd scales, so that no square overflows or vanishes (at 1e308 the singular value was inf).  To the
    edge, not to 1, which would take more small entries beside a large one to 0"""
    big = float(_np.max(_np.abs(m))) if m.size else 0.0
    if big == 0.0 or big != big or big == float("inf") or 2.0 ** -459 <= big <= 2.0 ** 459:
        return m, 0
    k = (459 if big > 1 else -458) - _math.frexp(big)[1]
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
    return _single_out(_det(a), a)


def _det(a):
    a = _float(a)
    _square(a)
    r = _np._fp_folded("det", _stacked(lambda m: _L.det(m), a, empty=lambda m, n, dt: ((), dt)), a)
    if _np._fp_watch and a.size:
        _fp_nan("det", r, a)
        # (NumPy's determinant is the exponential of its logarithm: too small, it underflows)
        with _np.errstate(all="ignore"):
            log = _slogdet(a)[1]
        if _np.any(_np.isfinite(log) & (log < (-87.33654475055310 if _single(a) else -708.3964185322641))):
            _fp_error("under", "det")
    # (a stack of 0 x 0 matrices: each determinant 1, a float as NumPy's)
    return _np.float64(r) if not isinstance(r, _np.ndarray) else r.astype(_np.float64)


def _fp_nan(name, r, a):
    # (NumPy's elimination compares a NaN: an invalid value)
    if _np.isnan(r).any() and _np.isnan(a).any():
        _fp_error("invalid", name)


def slogdet(a):
    r = _slogdet(a)
    if _np._fp_watch:
        _fp_nan("slogdet", r[1], _float(a))
    return _single_out(r, a)


def _slogdet(a):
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
    return _single_out(_solve(a, b), a, b)


def _solve(a, b):
    a, b = _float(a), _float(b)
    _square(a)
    if b.ndim == 0:
        raise ValueError("solve: Input operand 1 does not have enough dimensions (has 0, gufunc core with signature "
                         "(m,m),(m,n)->(m,n) requires 2)")
    # (a stack of right-hand sides, an empty one too, broadcasts a single matrix as the gufunc does)
    if a.ndim == 2 and b.ndim <= 2:
        return _L.solve(a, b)
    m = a.shape[-1]
    # (b's core dimension checked even for an empty stack, as NumPy's gufunc checks it; the stack's count given,
    # not -1, which a zero beside it leaves undetermined, so an empty result takes its broadcast shape)
    if b.ndim == 1:
        if b.shape[0] != m:
            raise ValueError("solve1: Input operand 1 has a mismatch in its core dimension 0, with gufunc signature "
                             "(m,m),(m)->(m) (size %d is different from %d)" % (b.shape[0], m))
        lead, tail = a.shape[:-2], (m,)
        A, B = a.reshape((_count(lead),) + a.shape[-2:]), None
    else:
        if b.shape[-2] != m:
            raise ValueError("solve: Input operand 1 has a mismatch in its core dimension 0, with gufunc signature "
                             "(m,m),(m,n)->(m,n) (size %d is different from %d)" % (b.shape[-2], m))
        lead, tail = _np.broadcast_shapes(a.shape[:-2], b.shape[:-2]), b.shape[-2:]
        A = _np.broadcast_to(a, lead + a.shape[-2:]).reshape((_count(lead),) + a.shape[-2:])
        B = _np.broadcast_to(b, lead + tail).reshape((_count(lead),) + tail)
    return _np.array([_L.solve(A[i], b if B is None else B[i]) for i in range(A.shape[0])]).reshape(lead + tail)


def _count(shape):
    n = 1
    for d in shape:
        n *= d
    return n


def inv(a):
    return _single_out(_inv(a), a)


def _inv(a):
    a = _float(a)
    _square(a)
    return _stacked(_L.inv, a, empty=lambda m, n, dt: ((n, n), dt))


_scalar_types = None


def _numpy_scalar_types():
    # (NumPy's own scalar classes, the generic subclasses the numpy module itself exposes)
    global _scalar_types
    if _scalar_types is None:
        _scalar_types = tuple(c for c in vars(_np).values() if isinstance(c, type) and issubclass(c, _np.generic))
    return _scalar_types


def matrix_power(a, n):
    a = _np.asarray(a)
    _square(a)
    # (as NumPy's: the exponent through operator.index, anything else its TypeError; an array of one or more
    # dimensions is no index there, even with one integer element; by its real type, so an object that only
    # claims an array's class, with its own __index__, is taken through the index protocol)
    if issubclass(type(n), _np.ndarray) and n.ndim != 0:
        raise TypeError("exponent must be an integer") from TypeError("only integer scalar arrays can be converted to a scalar index")
    try:
        n = _operator.index(n)
    except TypeError as e:
        # (one of NumPy's own scalar types named as its C type names it, with its module: not a subclass of one,
        # nor another class of the module; found by identity, so no other class's name or metadata is read; the
        # message changed in place, so the cause keeps its frames and stays the exception's context)
        t = type(n)
        if issubclass(t, _np.generic) and any(t is c for c in _numpy_scalar_types()) and not hasattr(t, "__index__"):
            e.args = ("'numpy.%s' object cannot be interpreted as an integer" % t.__name__,)
        raise TypeError("exponent must be an integer") from e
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
    return _single_out(_cholesky(a, upper=upper), a)


def _cholesky(a, *, upper=False):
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


def _threads():
    """engine/nd's thread pool for large matrix products (each dimension at
    least 256) in this session: "threads", what a product gets now (1 until
    the pool is ready); "state" ("none" before the first such product,
    "starting", "ready", or "off" for the rest of the session); "why" not
    more; and "products", the products so far by the participants each
    actually ran on ({participants: count}).  For benchmarks and tests: the
    bits of a product never depend on any of it."""
    threads, state, why, products = _L._threads()
    return {"threads": threads, "state": state, "why": why, "products": {k: c for k, c in products}}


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


def _pencil_error(a, b, w, v):
    """The largest ||a x - w b x|| / ((||a|| + |w| ||b||) ||x||) of the eigenvectors x, the columns of v, of 2-norm 1: how far
    the pencil is, relatively, from one that has this eigenvalue and vector. NaN if the squares in it leave the range of numbers."""
    with _np.errstate(all="ignore"):
        size = _np.sqrt((a.real**2).sum() + (a.imag**2).sum()) + abs(w) * _np.sqrt((b.real**2).sum() + (b.imag**2).sum())
        if a.dtype.kind == "c" or v.dtype.kind != "c":
            r = a @ v - b @ (v * w if v.dtype.kind == "c" else v * w.real)
            r = (r.real**2).sum(axis=0) + (r.imag**2).sum(axis=0) if r.dtype.kind == "c" else (r**2).sum(axis=0)
        else:
            # (real products: of a x = w b x the real and the imaginary part, and of a pair one vector)
            keep = w.imag >= 0
            x, y, p, q = v.real[:, keep], v.imag[:, keep], w.real[keep], w.imag[keep]
            size, some = size[keep], q != 0
            r = (a @ x - b @ (x * p - y * q))**2
            r = r.sum(axis=0)
            y, q = y[:, some], q[some]
            r[some] += ((a @ y - b @ (y * p[some] + x[:, some] * q))**2).sum(axis=0)
        return (_np.sqrt(r) / _np.where(size > 2.**-450, size, _np.nan)).max()


def _eigvals(a, balance=True):
    """_eig's eigenvalues, the same bits, without the eigenvectors' work"""
    a = _float(a)
    _square(a)
    nobalance = not balance
    return _stacked(lambda m: _L.eigvals(m, nobalance), a, empty=lambda m, n, dt: ((n,), dt))


def eig(a):
    """Eigenvalues and right eigenvectors, complex (as NumPy 2.5 returns
    them, also when they are real)."""
    # (converted once, as NumPy's)
    a = _np.asarray(a)
    if a.dtype.kind == "c":
        from numpy._linalg_complex import ceig
        return EigResult(*ceig(a))
    # (complex64 for float32, as NumPy's)
    t = _np.complex64 if _single(a) else _np.complex128
    w, v = _eig(a)
    return EigResult(_np.asarray(w).astype(t), _np.asarray(v).astype(t))


def eigvals(a):
    a = _np.asarray(a)
    if a.dtype.kind == "c":
        # (complex matrices' own module, loaded on the first complex call)
        from numpy._linalg_complex import ceigvals
        return ceigvals(a)
    # (complex64 for float32, as NumPy's)
    t = _np.complex64 if _single(a) else _np.complex128
    return _np.asarray(_eigvals(a)).astype(t)


def eigh(a, UPLO="L"):
    return _single_out(_eigh(a, UPLO), a)


def _eigh(a, UPLO="L", vectors=True):
    UPLO = UPLO.upper()
    if UPLO not in ("L", "U"):
        raise ValueError("UPLO argument must be 'L' or 'U'")
    a = _np.asarray(a)
    if a.dtype.kind == "c":
        _square(a)
        from _packs.eigen_eig_dense import stacked_eigh
        return EighResult(*stacked_eigh(a, UPLO == "U", vectors))
    a = _float(a)
    _square(a)
    w, v = _stacked(lambda m: _L.eigh(m, UPLO == "U"), a, empty=lambda m, n, dt: [((n,), _np.float64), ((n, n), dt)])
    return EighResult(w, v)


def eigvalsh(a, UPLO="L"):
    return _single_out(_eigh(a, UPLO, False)[0], a)


def _svd_kernel(m, full, uv):
    """The decomposition by the packs' kernel, or None where the engine's own does as well: from the sizes on where the
    kernel saves more than its first call takes to load, about 0.1 s (and it isn't there without a connection).  Never the
    values of 50 rows or columns and fewer (complex: 25, the engine's real matrix has twice as many), of which the engine
    proves the small ones; nor values that span 2^30 by divide and conquer, which loses the small ones."""
    k, l = sorted(m.shape[-2:])
    if m.dtype.kind == "c":
        large = k > 25 and l * k * k >= 5e6
    elif uv and full and k < l:
        large = k > 0 and l >= 250  # (the engine completes the bases in l^3 steps)
    else:
        large = k > 50 and l * k * k >= (1.25e8 if uv else 3e7)
    if not large:
        return None
    try:
        from _packs import linear_svd_dense as _side
        if not uv:
            return _side.decompose(m, _side.NONE)
        found = _side.decompose(m, _side.FULL if full else _side.THIN, False)
        if found is None or not _side.graded(found[1]):
            return found
        if k == l or not full:
            return None
        if k > 50:
            return _side.decompose(m, _side.FULL, True)
        # (the engine's thin factors, and the kernel's for the rest of the basis)
        u, s, vh = _svd1(m, False, True)
        tall = m.shape[0] > k
        basis = _np.asarray(u if tall else vh.T)
        rest = _side.decompose(basis, _side.FULL)[0][:, k:]
        basis = _np.hstack([basis, rest])
        return (basis, s, vh) if tall else (u, s, basis.T)
    except (ImportError, MemoryError, RuntimeError):
        return None


def _svd1(m, full, uv, hermitian=False, nan_kept=False):
    found = None if hermitian else _svd_kernel(m, full, uv)
    if found is not None:
        return found
    # (bool: for the runtime a np.bool_ is an object, so true)
    m, k, full, hermitian = *_scaled(m), bool(full), bool(hermitian)
    if not uv:
        return _ldexp(_L.svd(m, False, False, hermitian), -k)
    u, s, vh = _L.svd(m, full, True, hermitian, nan_kept)
    return u, _ldexp(s, -k), vh


def svd(a, full_matrices=True, compute_uv=True, hermitian=False):
    """The singular value decomposition, as NumPy's. Of a matrix with at most 50 rows or 50 columns, small singular values
    that NumPy's method loses are looked for too, and given where they are proved; above that size the result is LAPACK's."""
    a = _np.asarray(a)
    if a.dtype.kind == "c":
        # (its vectors are the packs' kernel's; its values alone need no kernel)
        from numpy._linalg_complex import csvd
        return csvd(a, full_matrices, compute_uv, hermitian)
    return _single_out(_svd(a, full_matrices, compute_uv, hermitian), a)


def _svd(a, full_matrices=True, compute_uv=True, hermitian=False, nan_kept=False):
    if hermitian:
        # (the matrix of the lower triangle, as NumPy's: the entries above the diagonal are not read)
        a = _np.asarray(a)
        _square(a)
        a = _np.tril(a) + _np.swapaxes(_np.tril(a, -1), -1, -2)
    a = _float(a)
    if not compute_uv:
        return _stacked(lambda m: _svd1(m, False, False, hermitian), a, empty=lambda m, n, dt: ((min(m, n),), _np.float64))
    def svd_empty(m, n, dt):
        k = min(m, n)
        return [((m, m) if full_matrices else (m, k), dt), ((k,), _np.float64), ((n, n) if full_matrices else (k, n), dt)]
    u, s, vh = _stacked(lambda m: _svd1(m, full_matrices, True, hermitian, nan_kept), a, empty=svd_empty)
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
    return _single_out(_qr(a, mode), a)


def _qr(a, mode="reduced"):
    a = _float(a)

    def qr_empty(m, n, dt):
        k = min(m, n)
        return [((m, m) if mode == "complete" else (m, k), dt), ((m, n) if mode == "complete" else (k, n), dt)]
    # (scaled in the runtime, near the ends of the range only)
    q, r = _stacked(lambda m: tuple(_L.qr(m, mode == "complete")), a, empty=qr_empty)
    return QRResult(q, r)


def _qr_raw(a, mode):
    """qr's modes from LAPACK dgeqrf's output (h, tau), as NumPy's: "raw", (h transposed, tau); "r", R (the upper
    triangle of h's first min(M, N) rows); "economic" (deprecated), h itself."""
    rt = _real_t(a)
    a = _float(a)
    if mode == "r":
        return _to(_stacked(lambda m: _L.qr_raw(m, True), a, empty=lambda m, n, dt: ((min(m, n), n), dt)), rt)
    h, tau = _stacked(lambda m: tuple(_L.qr_raw(m)), a, empty=lambda m, n, dt: [((m, n), dt), ((min(m, n),), dt)])
    if mode == "raw":
        return _to(_np.swapaxes(h, -1, -2), rt), _to(tau, rt)
    return _to(h, rt)


def _real_t(*arrays):
    """NumPy linalg's result type (_commonType's) for real inputs: float32 if every input is, else float64."""
    return _np.float32 if _single(*arrays) else _np.float64


def _to(x, t):
    """x.astype(t), NumPy's overflow in cast (np.errstate)."""
    y = _np._cast_quietly(x, t)
    if _np.any(_np.isinf(y) > _np.isinf(x)):
        _fp_error("over", "cast")
    return y


def pinv(a, rcond=None, hermitian=False, *, rtol=_np._NoValue):
    """As NumPy 2.5's: the cutoff rcond (default 1e-15), or rtol (None: max(M, N) eps of the result dtype), relative to each
    matrix's largest singular value, broadcast against the stack ([..., newaxis])."""
    a = _np.asarray(a)
    dtype = _np.dtype(_np.float64) if a.dtype.kind in "biu" else a.dtype
    if rcond is None:
        if rtol is _np._NoValue:
            rcond = 1e-15
        elif rtol is None:
            if dtype.kind not in "fc":
                raise ValueError("data type %r not compatible with finfo" % (dtype,))
            rcond = max(a.shape[-2:]) * _np.finfo(dtype).eps
        else:
            rcond = rtol
    elif rtol is not _np._NoValue:
        raise ValueError("`rtol` and `rcond` can't be both set.")
    rcond = _np.asarray(rcond)
    if a.size == 0 and _math.prod(a.shape[-2:]) == 0:
        # (no singular values: the pseudoinverse of an m x n empty matrix is n x m, empty, per matrix, of the result dtype;
        # an empty stack of nonempty matrices takes the ordinary path, as NumPy's)
        m, n = a.shape[-2:]
        return _np.zeros(a.shape[:-2] + (n, m), dtype=dtype)
    if a.dtype.kind == "c":
        # (of the conjugate, so that the transposes below are A's adjoints)
        u, s, vt = svd(_np.conj(a), False, True, hermitian)
        rt = s.dtype
    else:
        u, s, vt = _svd(a, False, True, hermitian, True)
        rt = _real_t(a)
        u, s, vt = _to(u, rt), _to(s, rt), _to(vt, rt)
    s0 = s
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
    # (in a's precision: a float32 1/s past float32's range overflows, as NumPy's)
    with _np.errstate(all="ignore"):
        s = _np.where(large, 1 / _np.where(large, s, 1), 0).astype(rt)
    if _np.any(_np.isinf(s) & (large & (s0 != 0))):
        _fp_error("over", "divide")
    if _np._fp_watch:
        with _np.errstate(divide="ignore", over="ignore", invalid="ignore"):
            _np._np._fp_check("true_divide", "divide", [_np.ones((), rt), s0], s, _np.broadcast_to(large, s.shape))
    ut = _np.swapaxes(u, -1, -2)
    with _np.errstate(all="ignore"):
        p = _np.multiply(s[..., _np.newaxis], ut)
    # (Inf times 0: in the product s U^T, then in V (s U^T))
    if _np.any(_np.isinf(s)[..., _np.newaxis] & (ut == 0)):
        _fp_error("invalid", "multiply")
    v = _np.swapaxes(vt, -1, -2)
    # (NumPy's order, V (s U^T), its NaNs with an Inf; MATLAB's pinv keeps its own)
    res = _np.matmul(v, p)
    if _np.any(_np.isinf(p)) and _np.any(_np.isnan(_np.matmul(v, _np.where(_np.isnan(p), 0, p)))):
        _fp_error("invalid", "matmul")
    return res


def _complex_svals(A, hermitian=False):
    """The singular values of a complex matrix (or stack), largest first, as matrix_rank reads them: those of its real
    embedding [[Re, -Im], [Im, Re]], whose singular values are A's, each twice; float32 for complex64, as NumPy's.
    hermitian: the Hermitian matrix of A's lower triangle (its diagonal's real part), as NumPy's eigvalsh reads it.
    Not finite (not hermitian), as LAPACK leaves it: a NaN entry with no infinite part is "SVD did not converge", else
    every value NaN (matrix_rank refuses those); hermitian ones go to the real eigvalsh as they are"""
    t = _np.float32 if A.dtype.name == "complex64" else _np.float64
    if hermitian:
        if A.shape[-1] != A.shape[-2]:
            raise LinAlgError("Last 2 dimensions of the array must be square")
        low = _np.tril(A, -1)
        d = _np.diagonal(A, axis1=-2, axis2=-1).real
        A = low + _np.conj(_np.swapaxes(low, -1, -2)) + _np.where(_np.eye(A.shape[-1], dtype=bool), d[..., :, _np.newaxis], 0)
    re, im = A.real.astype(_np.float64), A.imag.astype(_np.float64)
    bad = ~(_np.isfinite(re) & _np.isfinite(im))
    nonfinite = None
    if not hermitian and _np.any(bad):
        if _np.any((_np.isnan(re) | _np.isnan(im)) & ~(_np.isinf(re) | _np.isinf(im))):
            raise LinAlgError("SVD did not converge")
        nonfinite = _np.asarray(_np.any(bad, axis=(-2, -1)))  # (an array for one matrix too, to index below)
        re, im = _np.where(bad, 0.0, re), _np.where(bad, 0.0, im)
        A = _np.where(bad, 0.0, A)
    S = _svd_kernel(A, False, False) if not hermitian and A.size and _np.all(_np.isfinite(A)) else None
    if S is None:
        top = _np.concatenate([re, -im], axis=-1)
        bottom = _np.concatenate([im, re], axis=-1)
        S = _svd(_np.concatenate([top, bottom], axis=-2), False, False, hermitian)[..., ::2]
    if nonfinite is not None:
        S = _np.where(nonfinite[..., _np.newaxis], _np.nan, S)
    return _to(S, t)


def _vector_rank(v, tol, rtol):
    # A vector's one singular value is its Euclidean length (numpy#7906). The result is an int for a scalar tolerance,
    # as NumPy's, and has the tolerance's shape for an array of them, as for the matrix v[None, :]. A zero vector has
    # rank 0 and, as in NumPy, one with an entry that isn't finite has rank 1. The length is above rtol times itself
    # exactly when rtol < 1, whatever over- or underflows; it is compared with tol in float64, a float32 vector's too.
    cut = tol if rtol is None else rtol
    if type(cut) is not float and type(cut) is not int:
        cut = _np.asarray(cut)
        if cut.dtype.kind == "f":
            cut = cut.astype(_np.float64)
    if v.dtype.kind in "fc":
        v = v.astype(_np.float64 if v.dtype.kind == "f" else _np.complex128)
    if not _np.any(v != 0):
        above = 0
    elif not _np.all(_np.isfinite(v)):
        above = 1
    elif rtol is not None:
        above = cut < 1
    else:
        length = _math.sqrt(v @ v) if v.dtype.kind == "f" else 0.0
        if not 3.2e-16 <= length < _math.inf:
            with _np.errstate(over="ignore"):
                length = float(norm(v))
        above = length > cut
    if isinstance(cut, _np.ndarray) and cut.ndim:
        return _np.full(cut.shape, above, int) if type(above) is int else above.astype(int)
    return int(above)


def matrix_rank(A, tol=None, hermitian=False, *, rtol=None):
    """As NumPy 2.5's: singular values above tol (or rtol, default max(M, N) eps of the singular values' dtype, times
    the largest), tol and rtol broadcast against the stack ([..., newaxis]).  A matrix with a NaN singular value (an Inf
    in it), or an infinite one to which the cutoff is relative, has no rank we know: LinAlgError, where NumPy counts
    none and says 0, the rank of a zero matrix (numpy#4280)."""
    if rtol is not None and tol is not None:
        raise ValueError("`tol` and `rtol` can't be both set.")
    A = _np.asarray(A)
    if A.ndim == 1 and not (tol is None and rtol is None):
        return _vector_rank(A, tol, rtol)
    if A.ndim < 2:
        return int(not _np.all(A == 0))
    if A.dtype.kind == "c":
        S = _complex_svals(A, hermitian)
    else:
        S = _to(_svd(A, False, False, hermitian), _real_t(A))
    if _np.any(_np.isnan(S) if tol is not None else ~_np.isfinite(S)):
        raise LinAlgError("the singular values are not finite, so the rank is not known")
    if tol is None:
        if rtol is None:
            rtol = max(A.shape[-2:]) * _np.finfo(S.dtype).eps
        else:
            rtol = _np.asarray(rtol)[..., _np.newaxis]
        tol = S.max(axis=-1, keepdims=True, initial=0) * rtol
    else:
        tol = _np.asarray(tol)[..., _np.newaxis]
    return _np.count_nonzero(S > tol, axis=-1)


def lstsq(a, b, rcond=None):
    """As NumPy 2.5's (_nplinalg's dgelsd): an int32 rank, residuals only when the rank is N and
    M > N, float32 results for float32 inputs, an array rcond broadcast as the gufunc's third input."""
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
    if rcond is None:
        rcond = _np.finfo(_np.float64).eps * max(n, m)
    # (NumPy's rcond: float() refuses a Python complex, the cast any other non-real)
    if type(rcond) is complex:
        float(rcond)
    r = _np.asarray(rcond)
    if r.dtype.kind not in "biuf":
        raise _np._UFuncTypeError("Cannot cast ufunc 'lstsq' input 2 from %r to dtype('float64') with casting rule "
                                  "'same_kind'" % (r.dtype,))
    cs = r.astype(_np.float64).ravel().tolist()
    if a.dtype.kind == "c" or b.dtype.kind == "c":
        # (zgelsd's problem, in numpy._linalg_complex, loaded on the first call)
        from numpy._linalg_complex import lstsq_stacked
        return lstsq_stacked(a, b[:, 0] if is_1d else b, r, cs)
    rt = _real_t(a, b)
    a, B = _float(a), _float(b)
    res = [_L.gelsd(a, B, c) for c in cs]
    rank = _np.array([t[2] for t in res], dtype=_np.int32).reshape(r.shape)[()]
    # (several cutoffs, or none: NumPy's ambiguous truth value)
    full = not (rank != n or m <= n)
    x, resid, s = (_np.array([t[i] for t in res]).reshape(r.shape + res[0][i].shape) for i in (0, 1, 3))
    if is_1d:
        x = x[..., 0]
    return _to(x, rt), _to(resid if full else _np.zeros(0), rt), rank, _to(s, rt)


def _fp_error(kind, what):
    """NumPy's floating-point error of the kind ("divide", "over", "under" or "invalid") under the error state
    (np.seterr)."""
    if _np._fp_watch and _np._np._fp_note(kind, what):
        return  # (kept until the operation that found it is done)
    msg = {"divide": "divide by zero", "over": "overflow", "under": "underflow"}.get(kind, "invalid value") + " encountered in " + what
    mode = _np.geterr()[kind]
    if mode not in ("ignore", "warn"):
        _np._np._fp_say([(kind, what)])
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
    s = _complex_svals(y) if y.dtype.kind == "c" else _to(_svd(y, False, False), _real_t(x))
    return op(s, axis=-1) if initial is None else op(s, axis=-1, initial=initial)


def _rescaled(rows, r):
    # The Euclidean lengths of rows, where the first attempt r overflowed or is below sqrt(tiny / eps). Powers of two
    # scale the entries exactly, to where neither the squares nor their sum can leave the normal range (an entry that
    # still underflows beside a huge one doesn't count).
    up, down = (2.0 ** 100, 2.0 ** -80) if r.dtype == _np.float32 else (2.0 ** 900, 2.0 ** -600)
    f = _np.where(r == _math.inf, down, up).astype(r.dtype)
    g = f[:, None]
    if rows.dtype.kind == "c":
        re, im = rows.real * g, rows.imag * g
        squares = re * re + im * im
    else:
        squares = rows * g
        squares = squares * squares
    out = _np.sqrt(_np.add.reduce(squares, axis=1)) / f
    over = out == _math.inf
    if _np.count_nonzero(over) and _np.count_nonzero(_np.isfinite(rows[over]).all(axis=1)):
        _fp_error("over", "reduce")
    return out


_set_modes = _np._np._set_invalid_mode


def _length(squares, axis=None, keepdims=False):
    # The square root of the sum, silent about an overflow, which _rescaled makes good or reports. (The mode is set
    # directly, as np.errstate costs more than a short sum.)
    e = _np._err
    _set_modes(e["invalid"], e["divide"], "ignore", e["under"])
    try:
        return _np.sqrt(_np.sum(squares) if axis is None else _np.add.reduce(squares, axis=axis, keepdims=keepdims))
    finally:
        _set_modes(e["invalid"], e["divide"], e["over"], e["under"])


def _length_again(x, r):
    # The length of all of x, where the usual arithmetic gave r, not in [3.2e-16, inf).
    if r != r or (r >= 1.1e-146 and r != _math.inf and r.dtype != _np.float32) or (r == 0 and not x.any()):
        return r
    return _rescaled(x.reshape(1, -1), _np.asarray(r).reshape(1))[0]


def _euclidean(x, axis, keepdims=False):
    # The usual arithmetic, then again on scaled entries for just the reductions whose squares overflowed, or
    # underflowed enough to lose digits (numpy#19097): below sqrt(tiny / eps), 3.2e-16 for float32 and 1.1e-146 for
    # float64. (An error is reported where a length itself overflows, not its squares.)
    if _np._fp_watch:
        with _np.errstate(all="ignore"):
            r = _euclidean(x, axis, keepdims)
        return _np._fp_folded("multiply", r, x)
    r = _length((x.conj() * x).real if x.dtype.kind == "c" else x * x, axis, keepdims)
    if r.size <= 64:
        # (a few lengths: as floats, faster than by array operations)
        v = r.tolist() if r.ndim == 1 else _np.ravel(r).tolist()
        if v and min(v) >= 3.2e-16 and max(v) < _math.inf:
            return r
    return _lengths_again(x, r, axis)


def _lengths_again(x, r, axis):
    low = r < (3.2e-16 if r.dtype == _np.float32 else 1.1e-146)
    high = r == _math.inf
    count = _np.count_nonzero(low)
    some = _np.count_nonzero(high)
    if not count and not some:
        return r
    if count == r.size and not x.any():
        return r
    flat = _np.array(r).reshape(-1)
    bad = _np.flatnonzero(low | high if some else low)
    axes = axis if isinstance(axis, tuple) else (axis,)
    rows = _np.moveaxis(x, axes, tuple(range(-len(axes), 0))).reshape(flat.size, -1)[bad]
    flat[bad] = _rescaled(rows, flat[bad])
    return flat.reshape(r.shape)[()]


def norm(x, ord=None, axis=None, keepdims=False):
    """As NumPy 2.5's."""
    x = _np.asarray(x)
    kind = x.dtype.kind
    if kind not in "fc":
        x = x.astype(_np.float64)
    if axis is None:
        if ord is None or (isinstance(ord, str) and ord in ("f", "fro") and x.ndim == 2) or (ord == 2 and x.ndim == 1):
            if _np._fp_watch:
                with _np.errstate(all="ignore"):
                    r = norm(x, ord, axis, keepdims)
                return _np._fp_folded("dot", r, x)
            r = _length((x * x.conj()).real if kind == "c" else x * x)
            if not 3.2e-16 <= float(r) < _math.inf:
                r = _length_again(x, r)
            if keepdims:
                return _reshape(r, (1,) * x.ndim)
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
            return _euclidean(x, axis, keepdims)
        absx = _np.abs(x)
        # For negative orders a zero contributes infinity, giving norm zero.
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
        ret = _euclidean(x, axis)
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
    x = _np.asarray(x)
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
    return norm(_np.asarray(x), axis=(-2, -1), keepdims=keepdims, ord=ord)


def _inv_or_nan(m):
    """The inverse of one matrix, all NaN when it is singular (NumPy's cond reads the inverse with errors ignored)."""
    try:
        return _L.inv(m)
    except LinAlgError:
        return _np.full(m.shape, _np.nan)


def cond(x, p=None):
    return _single_out(_cond(x, p), x)


def _cond(x, p=None):
    x0 = _np.asarray(x)
    x = x0 if x0.dtype.kind == "c" and (p is None or p in (2, -2)) else _float(x)
    if x.size == 0 and 0 in x.shape[-2:]:
        raise LinAlgError("cond is not defined on empty arrays")
    # (NumPy's cast points: the singular values in the result's precision, then divided; else the input's norm in
    # its own precision times the inverse's, the inverse computed in double)
    xr = x0 if _single(x0) else x
    if p is None or p in (2, -2):
        s = svd(xr, compute_uv=False)
        with _np.errstate(all="ignore"):
            r = s[..., 0] / s[..., -1] if p != -2 else s[..., -1] / s[..., 0]
    else:
        _square(x)
        inv = _stacked(_inv_or_nan, x, empty=lambda m, n, dt: ((n, n), dt))
        if p == "nuc" and _np.isnan(inv).any():
            # (the singular values of a NaN matrix, a 1 by 1 one too)
            raise LinAlgError("SVD did not converge")
        with _np.errstate(all="ignore"):
            r = norm(xr, p, axis=(-2, -1)) * norm(inv, p, axis=(-2, -1))
    # (a NaN is inf unless the matrix itself has a NaN, as NumPy's: float32 singular values past its range are inf,
    # and inf / inf is such a NaN)
    nan = _np.asarray(_np.isnan(r)) & ~_np.asarray(_np.isnan(x).any(axis=(-2, -1)))
    if _np.any(nan):
        r = _np.where(nan, _np.inf, r).astype(_np.asarray(r).dtype)
        if r.ndim == 0:
            r = r[()]
    return r


def _chain_factors(arrays):
    """The two operands of the final dot in a minimum-cost product."""
    n = len(arrays)
    if n == 2:
        return arrays
    if n == 3:
        a, b, c = arrays
        m, k = a.shape
        q, p = c.shape
        if m * q * (k + p) < k * p * (m + q):
            return _np.dot(a, b), c
        return a, _np.dot(b, c)

    # Matrix-chain order (Cormen et al.). For each interval keep the first
    # split attaining the least cost, so ties associate as in NumPy.
    dims = [a.shape[0] for a in arrays] + [arrays[-1].shape[1]]
    cost = _np.zeros((n, n))
    split = _np.empty((n, n), dtype=_np.intp)
    for width in range(1, n):
        for i in range(n - width):
            j = i + width
            best = _math.inf
            for k in range(i, j):
                work = cost[i, k] + cost[k + 1, j] + dims[i] * dims[k + 1] * dims[j + 1]
                if work < best:
                    best = work
                    split[i, j] = k
            cost[i, j] = best

    def product(i, j):
        if i == j:
            return arrays[i]
        k = int(split[i, j])
        return _np.dot(product(i, k), product(k + 1, j))

    k = int(split[0, n - 1])
    return product(0, k), product(k + 1, n - 1)


def multi_dot(arrays, *, out=None):
    n = len(arrays)
    if n < 2:
        raise ValueError("Expecting at least two arrays.")
    arrays = [_np.asarray(a) for a in arrays]
    first = n > 2 and arrays[0].ndim == 1
    last = n > 2 and arrays[-1].ndim == 1
    if first:
        arrays[0] = arrays[0][None, :]
    if last:
        arrays[-1] = arrays[-1][:, None]
    if n > 2:
        for a in arrays:
            if a.ndim != 2:
                raise LinAlgError("%d-dimensional array given. Array must be two-dimensional" % a.ndim)

    # dot requires an exact output buffer, before undoing vector promotion.
    a, b = _chain_factors(arrays)
    if out is not None:
        if not isinstance(out, _np.ndarray):
            raise TypeError("'out' must be an array")
        if not a.ndim or not b.ndim:
            shape = a.shape + b.shape
        else:
            shape = a.shape[:-1] + b.shape[:-2] + (b.shape[-1:] if b.ndim > 1 else ())
        if out.dtype != _np.result_type(a, b) or out.ndim != len(shape) or not out.flags.carray:
            raise ValueError("output array is not acceptable (must have the right datatype, number of dimensions, and be a C-Array)")
        if out.shape != shape:
            raise ValueError("output array has wrong dimensions")
    r = _np.dot(a, b, out=out)
    if out is not None and out.ndim == 0:
        return out[()]
    if first and last:
        return r[0, 0]
    if first or last:
        return r.ravel()
    return r


def trace(x, /, *, offset=0, dtype=None):
    return _np.trace(x, offset, -2, -1, dtype)


def outer(x1, x2, /):
    x1, x2 = _np.asarray(x1), _np.asarray(x2)
    if x1.ndim != 1 or x2.ndim != 1:
        raise ValueError("Input arrays must be one-dimensional, but they are x1.ndim=%d and x2.ndim=%d." % (x1.ndim, x2.ndim))
    return _np.outer(x1, x2)


def cross(x1, x2, /, *, axis=-1):
    return _np.cross(x1, x2, axis=axis)


def matmul(x1, x2, /):
    return _np.matmul(x1, x2)


def diagonal(x, /, *, offset=0):
    return _np.diagonal(x, offset, -2, -1)


def tensorsolve(a, b, axes=None):
    a, b = _np.asarray(a), _np.asarray(b)
    if axes is not None:
        # (these axes of a go to its end, in the order given; NumPy 2.5.1 refuses negative ones, numpy#33488)
        order = list(range(a.ndim))
        for k in axes:
            k += a.ndim if k < 0 else 0
            order.remove(k)
            order.append(k)
        a = a.transpose(order)
    shape = a.shape[-(a.ndim - b.ndim):]
    n = _math.prod(shape)
    if a.size != n ** 2:
        raise LinAlgError("Input arrays must satisfy the requirement prod(a.shape[b.ndim:]) == prod(a.shape[:b.ndim])")
    return solve(a.reshape(n, n), b.ravel()).reshape(shape)


def tensorinv(a, ind=2):
    a = _np.asarray(a)
    if ind <= 0:
        raise ValueError("Invalid ind argument.")
    n = _math.prod(a.shape[ind:])
    return inv(a.reshape(n, -1)).reshape(a.shape[ind:] + a.shape[:ind])


# (matrix operands give matrix factors and solutions, and plain vectors of values, as NumPy's)
def _factors(r, args, kw):
    if isinstance(r, tuple):
        items = [_factors(x, args, kw) for x in r]
        return type(r)(*items) if hasattr(r, "_fields") else tuple(items)
    return _np._as_matrix(r) if isinstance(r, _np.ndarray) and r.ndim == 2 else r


def _like_b(r, args, kw):
    if not isinstance(kw.get("b", args[1] if len(args) > 1 else None), _np.matrix):
        return r
    return (_np._as_matrix(r[0]), _np._as_matrix(r[1])) + r[2:] if isinstance(r, tuple) else _np._as_matrix(r)


for _n in ("cholesky", "eig", "eigh", "inv", "matrix_power", "pinv", "qr", "svd"):
    globals()[_n] = _np._keeps_matrix(globals()[_n], _factors)
matmul, tensorsolve = _np._keeps_matrix(matmul), _np._keeps_matrix(tensorsolve)
multi_dot = _np._keeps_matrix(multi_dot, nested="rows")  # (a scalar where both ends are vectors, as NumPy's)
for _n in ("lstsq", "solve"):
    globals()[_n] = _np._keeps_matrix(globals()[_n], _like_b)
del _n


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
