"""numpy.linalg: LU, QR, Cholesky, eigenvalues (symmetric and general) and
the SVD, from src/runtime/numpy_linalg.ts, with numpy's API on top.
Stacks of matrices (..., M, N) are handled one matrix at a time.
"""

import cmath as _cmath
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
    a = _np.asarray(a)
    if a.dtype.kind == "c":
        return _ceigvals(a)
    return eig(a)[0]


def _ceigvals(a):
    """The eigenvalues of complex matrices (complex64 for complex64, as NumPy's): balanced (permuted and scaled, as
    real matrices are), reduced to Hessenberg form by Householder reflections, then the shifted QR algorithm with Givens
    rotations (as LAPACK's zlahqr without the Schur form), its eigenvalues stored where they deflate, as LAPACK
    stores them."""
    if a.ndim < 2:
        raise LinAlgError("%d-dimensional array given. Array must be at least two-dimensional" % a.ndim)
    _square(a)
    if not _np.all(_np.isfinite(a)):
        raise LinAlgError("Array must not contain infs or NaNs")
    t = _np.complex64 if a.dtype == _np.complex64 else _np.complex128
    n = a.shape[-1]
    lead = a.shape[:-2]
    if n == 0 or a.size == 0:
        return _np.zeros(lead + (n,), dtype=t)
    flat = a.reshape((-1, n, n))
    out = _np.empty((flat.shape[0], n), dtype=_np.complex128)
    for i in range(flat.shape[0]):
        out[i] = _ceigvals1([[complex(z) for z in row] for row in flat[i].tolist()], n)
    return out.reshape(lead + (n,)).astype(t)


def _ceigvals1(H, n):
    abs1 = lambda z: abs(z.real) + abs(z.imag)
    # balance, as the real case's (src/runtime/numpy_linalg.ts balance): rows and columns isolating an eigenvalue
    # moved out of the active block, then rows and columns scaled by powers of 2 until their off-diagonal norms
    # are near each other
    def exchange(i, j):
        for row in H:
            row[i], row[j] = row[j], row[i]
        H[i], H[j] = H[j], H[i]
    lo, hi = 0, n - 1
    found = True
    while found and hi > 0:
        found = False
        for j in range(hi, -1, -1):
            if all(k == j or H[j][k] == 0 for k in range(lo, hi + 1)):
                exchange(j, hi)
                hi -= 1
                found = True
                break
    found = True
    while found and lo < hi:
        found = False
        for j in range(lo, hi + 1):
            if all(k == j or H[k][j] == 0 for k in range(lo, hi + 1)):
                exchange(j, lo)
                lo += 1
                found = True
                break
    D = [1.0] * n
    again, sweep = True, 0
    while again and sweep < 100:
        again, sweep = False, sweep + 1
        for i in range(lo, hi + 1):
            c = sum(abs1(H[j][i]) for j in range(lo, hi + 1) if j != i)
            r = sum(abs1(H[i][j]) for j in range(lo, hi + 1) if j != i)
            if c == 0.0 or r == 0.0:
                continue
            g, f, s = r / 2.0, 1.0, c + r
            while c < g and f < 2.0 ** 1000:
                f, c = f * 2.0, c * 4.0
            g = r * 2.0
            while c >= g and f > 2.0 ** -1000:
                f, c = f / 2.0, c / 4.0
            if f == 1.0 or (c + r) / f >= 0.95 * s or not 2.0 ** -500 <= D[i] * f <= 2.0 ** 500:
                continue
            D[i] *= f
            again = True
            for j in range(n):
                if j != i:
                    H[i][j] /= f
                    H[j][i] *= f
    # Hessenberg form (a column already zero below the subdiagonal is left alone)
    for k in range(n - 2):
        x = [H[i][k] for i in range(k + 1, n)]
        if all(z == 0 for z in x[1:]):
            continue
        alpha = _math.sqrt(sum(abs(z) ** 2 for z in x))
        v = list(x)
        v[0] += (x[0] / abs(x[0]) if x[0] != 0 else 1.0) * alpha
        vv = sum(abs(z) ** 2 for z in v)
        for j in range(k, n):
            f = 2.0 * sum(v[i].conjugate() * H[k + 1 + i][j] for i in range(len(v))) / vv
            for i in range(len(v)):
                H[k + 1 + i][j] -= f * v[i]
        for i in range(n):
            f = 2.0 * sum(H[i][k + 1 + j] * v[j] for j in range(len(v))) / vv
            for j in range(len(v)):
                H[i][k + 1 + j] -= f * v[j].conjugate()
        for i in range(k + 2, n):
            H[i][k] = 0j
    # LAPACK's zlahqr (eigenvalues only: rows and columns of the active block)
    w = [0j] * n
    for i in list(range(lo)) + list(range(hi + 1, n)):
        w[i] = H[i][i]
    ilo, ihi = lo, hi
    for i in range(ilo + 1, ihi + 1):
        # (real subdiagonal entries)
        if H[i][i - 1].imag != 0:
            sc = H[i][i - 1] / abs1(H[i][i - 1])
            sc = sc.conjugate() / abs(sc)
            H[i][i - 1] = complex(abs(H[i][i - 1]))
            for j in range(i, ihi + 1):
                H[i][j] *= sc
            for j in range(ilo, min(ihi, i + 1) + 1):
                H[j][i] *= sc.conjugate()
    ulp = 2.0 ** -52
    smlnum = 2.0 ** -1022 * ((ihi - ilo + 1) / ulp)
    itmax = 30 * max(10, ihi - ilo + 1)
    kdefl = 0
    i = ihi
    while i >= ilo:
        l = ilo
        for its in range(itmax + 1):
            # (a single small subdiagonal entry)
            k = i
            while k > l:
                if abs1(H[k][k - 1]) <= smlnum:
                    break
                tst = abs1(H[k - 1][k - 1]) + abs1(H[k][k])
                if tst == 0:
                    if k - 2 >= ilo:
                        tst += abs(H[k - 1][k - 2].real)
                    if k + 1 <= ihi:
                        tst += abs(H[k + 1][k].real)
                if abs(H[k][k - 1].real) <= ulp * tst:
                    ab = max(abs1(H[k][k - 1]), abs1(H[k - 1][k]))
                    ba = min(abs1(H[k][k - 1]), abs1(H[k - 1][k]))
                    aa = max(abs1(H[k][k]), abs1(H[k - 1][k - 1] - H[k][k]))
                    bb = min(abs1(H[k][k]), abs1(H[k - 1][k - 1] - H[k][k]))
                    s = aa + ab
                    if ba * (ab / s) <= max(smlnum, ulp * (bb * (aa / s))):
                        break
                k -= 1
            l = k
            if l > ilo:
                H[l][l - 1] = 0j
            if l >= i:
                break
            kdefl += 1
            i1, i2 = l, i
            if kdefl % 20 == 0:
                t = 0.75 * abs(H[i][i - 1].real) + H[i][i]
            elif kdefl % 10 == 0:
                t = 0.75 * abs(H[l + 1][l].real) + H[l][l]
            else:
                # (Wilkinson's shift)
                t = H[i][i]
                u = _cmath.sqrt(H[i - 1][i]) * _cmath.sqrt(H[i][i - 1])
                s = abs1(u)
                if s != 0:
                    x = 0.5 * (H[i - 1][i - 1] - t)
                    sx = abs1(x)
                    s = max(s, sx)
                    y = s * _cmath.sqrt((x / s) ** 2 + (u / s) ** 2)
                    if sx > 0 and (x / sx).real * y.real + (x / sx).imag * y.imag < 0:
                        y = -y
                    t = t - u * (u / (x + y))
            # (two consecutive small subdiagonal entries)
            m = i - 1
            while m > l:
                h11, h22 = H[m][m], H[m + 1][m + 1]
                h11s = h11 - t
                h21 = H[m + 1][m].real
                s = abs1(h11s) + abs(h21)
                h11s, h21 = h11s / s, h21 / s
                v = [h11s, complex(h21)]
                h10 = H[m][m - 1].real
                if abs(h10) * abs(h21) <= ulp * (abs1(h11s) * (abs1(h11) + abs1(h22))):
                    break
                m -= 1
            else:
                h11s = H[l][l] - t
                s = abs1(h11s) + abs(H[l + 1][l].real)
                v = [h11s / s, complex(H[l + 1][l].real / s)]
            # (the single-shift QR step)
            for k in range(m, i):
                if k > m:
                    v = [H[k][k - 1], H[k + 1][k - 1]]
                v0, t1 = _zlarfg2(v[0], v[1])
                if k > m:
                    H[k][k - 1] = v0
                    H[k + 1][k - 1] = 0j
                v2 = v[1] if t1 == 0 else v[1] / (v[0] - v0)
                t2 = (t1 * v2).real
                for j in range(k, i2 + 1):
                    sm = t1.conjugate() * H[k][j] + t2 * H[k + 1][j]
                    H[k][j] -= sm
                    H[k + 1][j] -= sm * v2
                for j in range(i1, min(k + 2, i) + 1):
                    sm = t1 * H[j][k] + t2 * H[j][k + 1]
                    H[j][k] -= sm
                    H[j][k + 1] -= sm * v2.conjugate()
                if k == m and m > l:
                    temp = 1 - t1
                    temp = temp / abs(temp)
                    H[m + 1][m] *= temp.conjugate()
                    if m + 2 <= i:
                        H[m + 2][m + 1] *= temp
                    for j in range(m, i + 1):
                        if j != m + 1:
                            for jj in range(j + 1, i2 + 1):
                                H[j][jj] *= temp
                            for jj in range(i1, j):
                                H[jj][j] *= temp.conjugate()
            temp = H[i][i - 1]
            if temp.imag != 0:
                rtemp = abs(temp)
                H[i][i - 1] = complex(rtemp)
                temp = temp / rtemp
                for jj in range(i + 1, i2 + 1):
                    H[i][jj] *= temp.conjugate()
                for jj in range(i1, i):
                    H[jj][i] *= temp
        else:
            raise LinAlgError("Eigenvalues did not converge")
        w[i] = H[i][i]
        kdefl = 0
        i = l - 1
    return w


def _zlarfg2(alpha, x):
    """LAPACK's zlarfg for a vector of 2, (alpha, x): (beta, tau), the reflector's v2 being x / (alpha - beta)"""
    if x == 0 and alpha.imag == 0:
        return alpha, 0j
    beta = -_math.copysign(_math.sqrt(alpha.real ** 2 + alpha.imag ** 2 + abs(x) ** 2), alpha.real)
    return complex(beta), complex((beta - alpha.real) / beta, -alpha.imag / beta)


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
    a = _float(a)

    def qr1(m):
        m, k = _scaled(m)
        q, r = _L.qr(m, mode == "complete")
        return q, _ldexp(r, -k)
    def qr_empty(m, n, dt):
        k = min(m, n)
        return [((m, m) if mode == "complete" else (m, k), dt), ((m, n) if mode == "complete" else (k, n), dt)]
    q, r = _stacked(qr1, a, empty=qr_empty)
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
    a, b = _np.asarray(a), _np.asarray(b)
    if a.dtype.kind == "c" or b.dtype.kind == "c":
        return _clstsq(a, b, rcond)
    a, b = _float(a), _float(b)
    m, n = a.shape
    # (LAPACK's SVD fails on a matrix with an infinity or a NaN; NumPy reports that)
    if not _np.all(_np.isfinite(a)):
        raise LinAlgError("SVD did not converge in Linear Least Squares")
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
    # (the rank a NumPy int32, as NumPy's gufunc gives it)
    rank = _np.int32(_np.sum(keep))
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


def _clstsq(a, b, rcond):
    """lstsq with complex a or b, from real least squares problems: for a real a, one for each of b's real and
    imaginary parts; for a complex a, the real problem [[Re a, -Im a], [Im a, Re a]] [Re x; Im x] = [Re b; Im b],
    whose singular values are a's, each twice, and whose minimum norm solution is x's (an exact equivalence)."""
    if a.ndim != 2:
        raise LinAlgError("%d-dimensional array given. Array must be two-dimensional" % a.ndim)
    m, n = a.shape
    if rcond is None:
        rcond = _np.finfo(_np.float64).eps * max(m, n)
    vec = b.ndim == 1
    B = b.reshape(-1, 1) if vec else b
    k = B.shape[1]
    br, bi = _float(B.real), _float(B.imag)
    if a.dtype.kind != "c":
        x, resid, rank, s = lstsq(a, _np.concatenate([br, bi], axis=1), rcond)
        x = x[:, :k] + 1j * x[:, k:]
        if resid.size:
            resid = resid[:k] + resid[k:]
    else:
        ar, ai = _float(a.real), _float(a.imag)
        M = _np.concatenate([_np.concatenate([ar, -ai], axis=1), _np.concatenate([ai, ar], axis=1)], axis=0)
        x, resid, rank, s = lstsq(M, _np.concatenate([br, bi], axis=0), rcond)
        x = x[:n] + 1j * x[n:]
        rank = _np.int32(rank // 2)
        s = _np.sort(s)[::-1][::2].copy()
    if vec:
        x = x.ravel()
    return x, resid, rank, s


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
