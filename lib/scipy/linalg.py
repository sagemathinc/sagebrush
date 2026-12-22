"""scipy.linalg for Sagebrush: eigvals, eig, eigh, eigvalsh, inv, solve,
det, norm, lstsq, svd, svdvals, cholesky, lu, lu_factor, lu_solve, qr and
expm, on Sagebrush's numpy.linalg, with SciPy 1.18's conventions where they
differ from NumPy's: eigvals and eig's eigenvalues are always complex,
cholesky gives the upper factor by default, lu gives (p, l, u) with
A = p @ l @ u, qr gives the full Q by default, a matrix with an Inf or NaN
is refused (check_finite), and SciPy's messages.  (Under CPython, use SciPy
itself.)

Written for Sagebrush and matched to SciPy 1.18.1 by its behaviour, not its
code (expm apart).  Results agree with SciPy's to rounding, and to the last bit for
small matrices; SciPy calls LAPACK's own routines (and picks a solver by the
matrix's structure), so from about 3 x 3 on the last bits can differ.
float32 matrices are computed in float64 and given back as float32.  expm
is the scaling and squaring method with Pade approximants (N. J. Higham,
SIAM J. Matrix Anal. Appl. 26, 2005; A. H. Al-Mohy and N. J. Higham, ibid.
31, 2009), its degree and scaling chosen as SciPy's
scipy/linalg/src/_matfuncs_expm.c does.  What is not here (generalized
eigenproblems, LAPACK driver choices, assume_a's banded structures, qr's
pivoting, ...) raises NotImplementedError, never a plausible answer.
"""
try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)
import math as _math
import warnings as _warnings
import numpy as np
from numpy.linalg import LinAlgError

__all__ = ["LinAlgError", "LinAlgWarning", "eigvals", "eig", "eigh", "eigvalsh", "inv", "solve", "det", "norm",
           "lstsq", "svd", "svdvals", "cholesky", "lu", "lu_factor", "lu_solve", "qr", "expm"]

# scipy.linalg's other public names: listed by dir(), as SciPy's are, but each a miss (the _not_yet module's
# AttributeError, which says it is not in Sagebrush yet), so hasattr() answers False rather than raising
_NOT_YET = ("bandwidth", "block_diag", "cdf2rdf", "cho_factor", "cho_solve", "cho_solve_banded", "cholesky_banded",
            "circulant", "clarkson_woodruff_transform", "companion", "convolution_matrix", "coshm", "cosm", "cossin",
            "dft", "diagsvd", "eig_banded", "eigh_tridiagonal", "eigvals_banded", "eigvalsh_tridiagonal",
            "expm_cond", "expm_frechet", "fiedler", "fiedler_companion", "fractional_matrix_power", "funm",
            "hadamard", "hankel", "helmert", "hessenberg", "hilbert", "invhilbert", "invpascal", "ishermitian",
            "issymmetric", "khatri_rao", "ldl", "leslie", "logm", "matmul_toeplitz", "matrix_balance", "null_space",
            "ordqz", "orth", "orthogonal_procrustes", "pascal", "pinv", "pinvh", "polar", "qr_delete", "qr_insert",
            "qr_multiply", "qr_update", "qz", "rq", "rsf2csf", "schur", "signm", "sinhm", "sinm", "solve_banded",
            "solve_circulant", "solve_continuous_are", "solve_continuous_lyapunov", "solve_discrete_are",
            "solve_discrete_lyapunov", "solve_lyapunov", "solve_sylvester", "solve_toeplitz", "solve_triangular",
            "solveh_banded", "sqrtm", "subspace_angles", "tanhm", "tanm", "toeplitz")

# (an argument not given)
_NO_VALUE = object()


class LinAlgWarning(RuntimeWarning):
    """A warning that a linear algebra result may be inaccurate."""


def __getattr__(name):
    msg = "module 'scipy.linalg' has no attribute %r" % name
    raise _missing(msg, name, __name__)


def __dir__():
    return sorted(list(globals()) + list(_NOT_YET))


def _unsupported(what):
    return NotImplementedError("scipy.linalg: %s is not in Sagebrush yet" % what)


def _validated(a, check_finite=True):
    """a as an array; an object array refused, and with check_finite an Inf or
    NaN, as SciPy refuses them"""
    a = np.asarray(a)
    if a.dtype == object:
        raise ValueError("object arrays are not supported")
    if check_finite and a.dtype.kind in "fc" and a.size and not np.isfinite(a).all():
        raise ValueError("array must not contain infs or NaNs")
    return a


def _single(a):
    """whether SciPy computes a in single precision (float32, float16, complex64, bool, integers of 8 or 16 bits)"""
    return a.dtype in (np.float32, np.float16, np.complex64) or a.dtype.kind in "biu" and a.dtype.itemsize <= 2


def _single_pair(a, b):
    """whether SciPy solves a @ x = b in single precision: when a's and b's common type is float32 or complex64 (a
    float64 b, or one of 32 or 64 bit integers, keeps a float32 a's system in double)"""
    return np.result_type(a.dtype, b.dtype) in (np.float32, np.complex64)


def _work(a):
    """a in float64, or complex128 for a complex a"""
    return a.astype(np.complex128 if a.dtype.kind == "c" else np.float64)


def _back(x, single):
    """a result in the input's precision: float32 (complex64) for a single precision input"""
    x = np.asarray(x)
    if single and x.dtype.kind in "fc":
        return x.astype(np.complex64 if x.dtype.kind == "c" else np.float32)
    return x


def _square_or_raise(a, msg):
    if a.ndim < 2 or a.shape[-1] != a.shape[-2]:
        raise ValueError(msg)


def _singular():
    return LinAlgError("A singular matrix detected: slice(s) [0] are singular.")


# ---------------------------------------------------------------- eigenvalues

def _eig_checks(a, b, check_finite, homogeneous_eigvals):
    if b is not None:
        raise _unsupported("the generalized eigenproblem (b)")
    if homogeneous_eigvals:
        raise _unsupported("homogeneous_eigvals=True")
    a = _validated(a, check_finite)
    if a.ndim < 2 or a.shape[-1] != a.shape[-2]:
        raise ValueError("Expected a square matrix or a batch of square matrices. Got a.shape = %s" % (a.shape,))
    return a


def _in_range(a):
    """(a / 2**k, k), k an exponent for each matrix of the stack a: 0 unless
    the squares of its entries would overflow or underflow.  Entries that are
    too large are scaled down only as far as needed, as in LAPACK's
    eigenvalue drivers: small ones beside them count, and underflow last"""
    top = np.abs(a).max(axis=(-2, -1)) if a.size else np.zeros(a.shape[:-2])
    k = [0 if not 0 < t < _math.inf or 2.0 ** -460 < t < 2.0 ** 490 else _math.frexp(t)[1] - (490 if t > 1 else 0)
         for t in np.asarray(top).ravel().tolist()]
    if not any(k):
        return a, None
    k = np.array(k).reshape(a.shape[:-2])
    return _times_power2(a, -k[..., None, None]), k[..., None]


def _times_power2(x, k):
    """x * 2**k, k an integer or an array of them (2**k itself may be out of
    range); x if k is None"""
    if k is None:
        return x
    half = np.asarray(k) // 2
    for e in (half, k - half):
        x = x * np.array([2.0 ** n for n in e.ravel().tolist()]).reshape(e.shape)
    return x


def _eig_both(a):
    single = _single(a)
    a1, k = _in_range(_work(a))
    w, v = np.linalg.eig(a1)
    w = _times_power2(np.asarray(w).astype(np.complex128), k)
    v = np.asarray(v)
    # (a real matrix's eigenvectors are real when every eigenvalue is, as LAPACK's dgeev gives them)
    if a.dtype.kind != "c" and v.dtype.kind == "c" and not w.imag.any():
        v = v.real.copy()
    return _back(w, single), _back(v, single)


def eigvals(a, b=None, overwrite_a=False, check_finite=True, homogeneous_eigvals=False):
    """The eigenvalues of the square matrix a, always complex."""
    a = _eig_checks(a, b, check_finite, homogeneous_eigvals)
    if a.shape[-1] == 0:
        return _back(np.zeros(a.shape[:-1], dtype=np.complex128), _single(a))
    return _eig_both(a)[0]


def eig(a, b=None, left=False, right=True, overwrite_a=False, overwrite_b=False, check_finite=True,
        homogeneous_eigvals=False):
    """The eigenvalues w (always complex) and the right eigenvectors vr of
    the square matrix a, as (w, vr): a @ vr[:, i] = w[i] * vr[:, i]."""
    if left:
        raise _unsupported("eig's left eigenvectors (left=True)")
    a = _eig_checks(a, b, check_finite, homogeneous_eigvals)
    if a.shape[-1] == 0:
        w = _back(np.zeros(a.shape[:-1], dtype=np.complex128), _single(a))
        return (w, _back(np.zeros(a.shape, dtype=np.float64), _single(a))) if right else w
    w, v = _eig_both(a)
    return (w, v) if right else w


def _eigh_checks(a, b, check_finite, type, subset_by_index, subset_by_value, driver):
    if b is not None:
        raise _unsupported("the generalized eigenproblem (b)")
    if subset_by_index is not None or subset_by_value is not None:
        raise _unsupported("a subset of the eigenvalues (subset_by_index, subset_by_value)")
    if driver is not None:
        raise _unsupported("a LAPACK driver choice (driver)")
    if type != 1:
        raise _unsupported("type=%r (a generalized eigenproblem)" % (type,))
    a = _validated(a, check_finite)
    if a.ndim < 2 or a.shape[-1] != a.shape[-2]:
        raise ValueError('expected square "a" matrix')
    return a


def eigh(a, b=None, *, lower=True, eigvals_only=False, overwrite_a=False, overwrite_b=False, type=1,
         check_finite=True, subset_by_index=None, subset_by_value=None, driver=None):
    """The eigenvalues (ascending, real) and eigenvectors of the symmetric or
    Hermitian matrix a, as (w, v); only the lower (lower=True) or upper
    triangle of a is read."""
    a = _eigh_checks(a, b, check_finite, type, subset_by_index, subset_by_value, driver)
    single = _single(a)
    a1, k = _in_range(np.tril(_work(a)) if lower else np.triu(_work(a)))
    w, v = np.linalg.eigh(a1, UPLO="L" if lower else "U")
    w, v = _back(_times_power2(w, k), single), _back(v, single)
    if eigvals_only:
        return w
    # (a stack of matrices gives a list, as SciPy's)
    return [w, v] if a.ndim > 2 else (w, v)


def eigvalsh(a, b=None, *, lower=True, overwrite_a=False, overwrite_b=False, type=1, check_finite=True,
             subset_by_index=None, subset_by_value=None, driver=None):
    """The eigenvalues (ascending, real) of the symmetric or Hermitian matrix a."""
    a = _eigh_checks(a, b, check_finite, type, subset_by_index, subset_by_value, driver)
    a1, k = _in_range(np.tril(_work(a)) if lower else np.triu(_work(a)))
    return _back(_times_power2(np.linalg.eigvalsh(a1, UPLO="L" if lower else "U"), k), _single(a))


# ---------------------------------------------------------------- inverse, solve, determinant

def inv(a, overwrite_a=False, check_finite=True, *, assume_a=None, lower=False):
    """The inverse of the square matrix a; LinAlgError if a is singular."""
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("Expected at least ndim=2, got a1.ndim=%d" % a.ndim)
    if a.shape[-1] != a.shape[-2]:
        raise ValueError("Expected square matrix, got a1.shape=%s" % (a.shape,))
    m = _structured(a, assume_a, lower)
    try:
        r = np.linalg.inv(_work(m))
    except LinAlgError:
        raise _singular() from None
    return _back(r, _single(a))


_STRUCTURES = {"general": "gen", "gen": "gen", "symmetric": "sym", "sym": "sym", "hermitian": "her", "her": "her",
               "positive definite": "pos", "pos": "pos", "diagonal": "diagonal", "upper triangular": "upper",
               "lower triangular": "lower", "tridiagonal": None, "banded": None}


def _structured(a, assume_a, lower):
    """a as the full matrix assume_a says it is, from the part of it that is
    read: one triangle for sym, her and pos (lower's), the triangle itself
    for a triangular one, the diagonal for diagonal"""
    if assume_a is None:
        return a
    if assume_a not in _STRUCTURES:
        raise ValueError("%s is not a recognized matrix structure" % (assume_a,))
    kind = _STRUCTURES[assume_a]
    if kind is None:
        raise _unsupported("assume_a=%r" % (assume_a,))
    if kind == "gen":
        return a
    if a.ndim != 2:
        raise _unsupported("assume_a=%r for a stack of matrices" % (assume_a,))
    if kind == "upper":
        return np.triu(a)
    if kind == "lower":
        return np.tril(a)
    if kind == "diagonal":
        return np.diag(np.diag(a))
    t = np.tril(a, -1) if lower else np.triu(a, 1)
    d = np.diag(np.diag(a))
    if kind == "sym":
        return t + d + t.T
    full = t + (d.real if a.dtype.kind == "c" else d) + t.conj().T
    if kind == "pos" and full.shape[0]:
        try:
            np.linalg.cholesky(_work(full))
        except LinAlgError:
            raise _singular() from None
    return full


def solve(a, b, lower=False, overwrite_a=False, overwrite_b=False, check_finite=True, assume_a=None,
          transposed=False):
    """The solution x of a @ x = b for the square matrix a (b a vector or a
    matrix of right-hand sides); LinAlgError if a is singular."""
    a1 = _validated(a, check_finite)
    b1 = _validated(b, check_finite)
    a1 = a1.reshape((1,) * (2 - a1.ndim) + a1.shape) if a1.ndim < 2 else a1
    if a1.shape[-1] != a1.shape[-2]:
        raise ValueError("Expected square matrix, got a1.shape=%s" % (a1.shape,))
    if b1.ndim == 0:
        b1 = b1.reshape(1)
    b2 = b1.reshape(-1, 1) if b1.ndim < 2 else b1
    # (a single number a divides a b of any length)
    if b2.shape[-2] != a1.shape[-1] and a1.size != 1:
        raise ValueError("incompatible shapes: a1.shape=%s and b1.shape=%s" % (a1.shape, b2.shape))
    single = _single_pair(a1, b1)
    if a1.shape[-1] == 0 or b1.size == 0 or a1.size == 1:
        # (nothing to solve, or a division: whatever the structure, but its name is checked)
        if assume_a is not None and assume_a not in _STRUCTURES:
            raise ValueError("%s is not a recognized matrix structure" % (assume_a,))
        if transposed and a1.dtype.kind == "c":
            raise _unsupported("transposed=True for a complex matrix")
        if a1.size == 1 and b1.size:
            if a1.item() == 0:
                raise LinAlgError("A singular matrix detected.")
            x = _work(b2) / _work(a1)
        else:
            x = np.zeros(np.broadcast_shapes(a1.shape[:-2], b2.shape[:-2]) + b2.shape[-2:],
                         dtype=np.result_type(_work(a1), _work(b1)))
        return _back(x[..., 0] if b1.ndim == 1 else x, single)
    m = _structured(a1, assume_a, lower)
    if transposed:
        if m.dtype.kind == "c":
            raise _unsupported("transposed=True for a complex matrix")
        m = np.swapaxes(m, -1, -2)
    try:
        x = np.linalg.solve(_work(m), _work(b1))
    except LinAlgError:
        raise _singular() from None
    return _back(x, single)


def det(a, overwrite_a=False, check_finite=True):
    """The determinant of the square matrix a (an array of them for a stack)."""
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("The input array must be at least two-dimensional.")
    if a.shape[-1] != a.shape[-2]:
        raise ValueError("Last 2 dimensions of the array must be square but received shape %s." % (a.shape,))
    if a.shape[-1] == 0:
        r = np.ones(a.shape[:-2], dtype=np.complex128 if a.dtype.kind == "c" else np.float64)
        return r[()]
    if a.dtype.kind == "c":
        return np.asarray(np.linalg.det(_work(a)))[()]
    # (as SciPy's: the product of U's diagonal from the LU factorization, in order, and the permutation's sign;
    # numpy.linalg.det's own product rounds otherwise, det([[2, 0], [0, 4]]) not 8.0)
    import _nplinalg
    n = a.shape[-1]
    stack = _work(a).reshape((-1, n, n))
    out = []
    for i in range(stack.shape[0]):
        d, _perm, sign, info, _blocked = _nplinalg.lu_factors(np.ascontiguousarray(stack[i]), False, False, False, True)
        if info == -1:
            out.append(float(np.linalg.det(stack[i])))
            continue
        r = 1.0
        for v in np.asarray(d).tolist():
            r *= v
        # (a zero determinant is +0.0, as SciPy's, whatever the signs of the product)
        out.append(r * sign + 0.0)
    return np.array(out, dtype=np.float64).reshape(a.shape[:-2])[()]


# ---------------------------------------------------------------- norm

def _norm2(a):
    """the 2-norm of a's entries, as BLAS's nrm2 gives it: no overflow or
    underflow from the squares, and a float32 a's summed in double"""
    single = a.dtype in (np.float32, np.complex64)
    a1, k = _in_range(_work(a).reshape(1, -1))
    r = float(_times_power2(np.linalg.norm(a1.ravel()), None if k is None else int(k[0])))
    return float(np.float32(r)) if single else r


def norm(a, ord=None, axis=None, keepdims=False, check_finite=True):
    """A matrix or vector norm, as numpy.linalg.norm's (ord, axis and keepdims
    as there); an Inf or NaN is refused unless check_finite is False."""
    a = _validated(a, check_finite) if check_finite else np.asarray(a)
    if a.size and a.dtype.char in "fdFD" and axis is None and not keepdims:
        # (SciPy's LAPACK and BLAS paths, which give a Python float: a vector's 2-norm, a matrix's 1- and Inf-norms)
        if a.ndim == 1 and ord in (None, 2):
            return _norm2(a)
        if a.ndim == 2 and ord in (1, np.inf):
            return float(np.linalg.norm(a, ord))
        if a.ndim == 2 and ord in (None, "fro"):
            # (SciPy's squares overflow or underflow here: inf, 0 or a few right digits)
            top, e = float(np.abs(a).max()), 50 if a.dtype.char in "fF" else 460
            if 0 < top < _math.inf and not 2.0 ** -e < top < 2.0 ** e:
                return np.float64(_norm2(a)).astype(a.real.dtype)
    return np.linalg.norm(a, ord=ord, axis=axis, keepdims=keepdims)


# ---------------------------------------------------------------- least squares, SVD

def lstsq(a, b, cond=None, overwrite_a=False, overwrite_b=False, check_finite=True, lapack_driver=None):
    """The least-squares solution x of a @ x = b, as (x, residues, rank, s):
    residues the squared 2-norms of b - a @ x's columns (an empty array unless
    a has more rows than columns and full rank), s a's singular values."""
    if lapack_driver not in (None, "gelsd"):
        if lapack_driver in ("gelsy", "gelss"):
            raise _unsupported("lapack_driver=%r (only gelsd's)" % (lapack_driver,))
        raise ValueError('LAPACK driver "%s" is not found' % (lapack_driver,))
    a1 = _validated(a, check_finite)
    b1 = _validated(b, check_finite)
    if a1.ndim != 2:
        raise _unsupported("lstsq of an array that is not a matrix")
    if b1.ndim not in (1, 2):
        raise _unsupported("lstsq with b of %d dimensions" % b1.ndim)
    m, n = a1.shape
    if b1.shape[0] != m:
        raise ValueError("Shape mismatch: a and b should have the same number of rows (%d != %d)." % (m, b1.shape[0]))
    if m == 0 or n == 0 or (b1.ndim == 2 and b1.shape[1] == 0):
        raise _unsupported("lstsq of an empty matrix")
    if cond is not None and cond < 0:
        raise ValueError("Expected rcond >= 0.")
    single = _single_pair(a1, b1)
    # (the default cutoff is the machine epsilon of the precision SciPy solves in)
    rcond = cond if cond is not None else np.finfo(np.float32 if single else np.float64).eps
    x, res, rank, s = np.linalg.lstsq(_work(a1), _work(b1), rcond=rcond)
    if m > n:
        shape = () if b1.ndim == 1 else (b1.shape[1],)
        if rank == n:
            res = np.asarray(res).reshape(shape)
        else:
            res = np.full(shape, np.nan)
    else:
        res = np.zeros(0)
    return _back(x, single), _back(res, single), np.int64(rank), _back(s, single)


def svd(a, full_matrices=True, compute_uv=True, overwrite_a=False, check_finite=True, lapack_driver="gesdd"):
    """The singular value decomposition a = u @ diag(s) @ vh, as (u, s, vh),
    s descending; s alone with compute_uv=False."""
    if lapack_driver not in ("gesdd", "gesvd"):
        raise ValueError('lapack_driver must be "gesdd" or "gesvd", not "%s"' % (lapack_driver,))
    if lapack_driver == "gesvd":
        raise _unsupported('lapack_driver="gesvd" (only gesdd\'s)')
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("Expected at least ndim=2, got a1.ndim=%d" % a.ndim)
    single = _single(a)
    r = np.linalg.svd(_work(a), full_matrices=full_matrices, compute_uv=compute_uv)
    if not compute_uv:
        return _back(r, single)
    u, s, vh = r
    return _back(u, single), _back(s, single), _back(vh, single)


def svdvals(a, overwrite_a=False, check_finite=True):
    """The singular values of a, descending."""
    return svd(a, compute_uv=False, check_finite=check_finite)


# ---------------------------------------------------------------- Cholesky, LU, QR

def _pd_info(m):
    """the order of m's first leading minor that is not positive definite
    (LAPACK potrf's info), m not positive definite: by bisection, as each
    leading minor past the first such one is not either"""
    lo, hi = 0, m.shape[0]
    while hi - lo > 1:
        mid = (lo + hi) // 2
        try:
            np.linalg.cholesky(m[:mid, :mid])
            lo = mid
        except LinAlgError:
            hi = mid
    return hi


def cholesky(a, lower=False, overwrite_a=False, check_finite=True):
    """The Cholesky factor of the symmetric (Hermitian) positive definite
    matrix a: upper u with a = u.conj().T @ u, or lower l with a = l @
    l.conj().T for lower=True; only that triangle of a is read."""
    a = _validated(a, check_finite)
    a1 = a.reshape((1,) * (2 - a.ndim) + a.shape) if a.ndim < 2 else a
    if a1.shape[-1] != a1.shape[-2]:
        raise ValueError("Expected a square matrix or batch thereof, got a1.shape=%s" % (a1.shape,))
    w = _work(a1)
    try:
        r = np.linalg.cholesky(w, upper=not lower)
    except LinAlgError:
        stack = w.reshape((-1,) + w.shape[-2:])
        for i in range(stack.shape[0]):
            # (the lower triangle's own factor, of the matrix that triangle says: the upper triangle transposed)
            m = stack[i] if lower else np.swapaxes(stack[i], -1, -2).conj()
            try:
                np.linalg.cholesky(m)
            except LinAlgError:
                raise LinAlgError("Internal potrf return info = [%d] for slices [%d]." % (_pd_info(m), i)) from None
        raise
    return _back(r, _single(a1))


def _lu_one(m):
    """(packed factors, perm) of the real m x n matrix m: partial pivoting, perm[i] the row of m now at row i"""
    import _nplinalg
    lu_, perm, _sign, info, _blocked = _nplinalg.lu_factors(np.ascontiguousarray(m, dtype=np.float64), False, True)
    if info == -1:
        raise _unsupported("lu of a matrix with an Inf or NaN (check_finite=False)")
    return np.asarray(lu_), [int(p) for p in np.asarray(perm).tolist()]


def _lu_checks(a, check_finite):
    a = _validated(a, check_finite)
    if a.dtype.kind == "c":
        raise _unsupported("the LU factorization of a complex matrix")
    return a


def lu(a, permute_l=False, overwrite_a=False, check_finite=True, p_indices=False):
    """The LU factorization with partial pivoting a = p @ l @ u, as (p, l, u):
    l unit lower triangular (m x k), u upper triangular (k x n), k =
    min(m, n); (pl, u) with pl = p @ l for permute_l=True, and p as row
    indices (a = l[p] @ u) for p_indices=True."""
    a = _lu_checks(a, check_finite)
    if a.ndim < 2:
        raise ValueError("The input array must be at least two-dimensional.")
    single = _single(a)
    M, N = a.shape[-2:]
    K = min(M, N)
    lead = a.shape[:-2]
    stack = _work(a).reshape((-1, M, N))
    P, L, U = [], [], []
    for i in range(stack.shape[0]):
        if K:
            f, perm = _lu_one(stack[i])
        else:
            f, perm = np.zeros((M, N)), list(range(M))
        L.append(np.tril(f[:, :K], -1) + np.eye(M, K))
        U.append(np.triu(f[:K, :]))
        P.append(perm)
    L = np.array(L).reshape(lead + (M, K))
    U = np.array(U).reshape(lead + (K, N))
    perms = np.array(P, dtype=np.int32).reshape(lead + (M,))
    if permute_l:
        # (p @ l: l's rows in a's order)
        inv_perm = np.argsort(perms, axis=-1)
        pl = np.take_along_axis(L, inv_perm[..., :, None], axis=-2)
        return _back(pl, single), _back(U, single)
    if p_indices:
        # (SciPy's indices put l's rows in a's order, a == l[p] @ u: the inverse of perm; int64 for 1 x 1, as SciPy)
        p = np.argsort(perms, axis=-1).astype(np.int64 if M == N == 1 else np.int32)
        return p, _back(L, single), _back(U, single)
    # (p[perm[i], i] = 1: row i of l @ u is a's row perm[i])
    eye = np.eye(M)
    Pm = np.array([eye[p].T for p in P]).reshape(lead + (M, M))
    return _back(Pm, single), _back(L, single), _back(U, single)


def lu_factor(a, overwrite_a=False, check_finite=True):
    """The packed LU factorization of a, as (lu, piv) for lu_solve: lu holds
    l below the diagonal (its unit diagonal not stored) and u on and above
    it; row i was interchanged with row piv[i]."""
    a = _lu_checks(a, check_finite)
    if a.ndim != 2:
        raise _unsupported("lu_factor of an array that is not a matrix")
    M, N = a.shape
    if min(M, N) == 0:
        return _back(np.zeros((M, N)), _single(a)), np.zeros(0, dtype=np.int32)
    f, perm = _lu_one(_work(a))
    # (LAPACK's interchanges from the final row order: at step i, the row now at i came from piv[i])
    cur = list(range(M))
    where = list(range(M))
    piv = []
    for i in range(min(M, N)):
        j = where[perm[i]]
        piv.append(j)
        ri, rj = cur[i], cur[j]
        cur[i], cur[j] = rj, ri
        where[rj], where[ri] = i, j
    return _back(f, _single(a)), np.array(piv, dtype=np.int32)


def lu_solve(lu_and_piv, b, trans=0, overwrite_b=False, check_finite=True):
    """The solution x of a @ x = b (trans=0) or a.T @ x = b (trans=1 or 2)
    from lu_factor's (lu, piv) of the square a."""
    lu_, piv = lu_and_piv
    lu_ = _validated(lu_, check_finite)
    b1 = _validated(b, check_finite)
    if trans not in (0, 1, 2):
        raise ValueError("trans must be 0, 1 or 2")
    if lu_.ndim != 2 or lu_.shape[0] != lu_.shape[1]:
        raise _unsupported("lu_solve with factors that are not of a square matrix")
    n = lu_.shape[0]
    # (b of 3 or more dimensions is a stack of (n, k) right-hand sides, its last two axes, as SciPy's)
    core = b1.shape[-2:] if b1.ndim > 2 else b1.shape
    if core[:1] != (n,):
        raise ValueError("Shapes of lu %s and b %s are incompatible" % (lu_.shape, core))
    if lu_.dtype.kind == "c" or b1.dtype.kind == "c":
        raise _unsupported("lu_solve with complex factors or right-hand sides")
    f = lu_.astype(np.float64)
    moved = np.moveaxis(b1, -2, 0) if b1.ndim > 2 else b1
    x = moved.astype(np.float64).reshape(n, -1).copy()
    piv = [int(p) for p in np.asarray(piv).tolist()]
    L = np.tril(f, -1) + np.eye(n)
    U = np.triu(f)
    if trans == 0:
        for i, p in enumerate(piv):
            if p != i:
                x[[i, p]] = x[[p, i]]
        x = _tri_solve(L, x, True)
        x = _tri_solve(U, x, False)
    else:
        x = _tri_solve(U.T, x, True)
        x = _tri_solve(L.T, x, False)
        for i in range(len(piv) - 1, -1, -1):
            p = piv[i]
            if p != i:
                x[[i, p]] = x[[p, i]]
    x = np.moveaxis(x.reshape(moved.shape), 0, -2) if b1.ndim > 2 else x.reshape(b1.shape)
    return _back(x, _single(lu_) and _single(b1))


def _tri_solve(T, x, lower):
    """T @ y = x for the triangular T, by substitution, row by row"""
    n = T.shape[0]
    y = np.zeros_like(x)
    rows = range(n) if lower else range(n - 1, -1, -1)
    for i in rows:
        s = x[i] - (T[i, :i] @ y[:i] if lower else T[i, i + 1:] @ y[i + 1:])
        y[i] = s / T[i, i]
    return y


def qr(a, overwrite_a=False, lwork=_NO_VALUE, mode="full", pivoting=False, check_finite=True):
    """The QR factorization a = q @ r, as (q, r): q orthogonal (unitary) and
    m x m, r upper triangular m x n (mode="full"); q m x k and r k x n, k =
    min(m, n) (mode="economic"); (r,) alone, m x n (mode="r")."""
    if mode not in ("full", "qr", "r", "raw", "economic"):
        raise ValueError("Mode argument should be one of ['full', 'qr', 'r', 'raw', 'economic']")
    if mode in ("qr", "raw"):
        raise _unsupported("qr's mode=%r" % (mode,))
    if pivoting:
        raise _unsupported("qr with column pivoting (pivoting=True)")
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("Expected at least a 2-D array")
    if lwork is not _NO_VALUE:
        if lwork is not None and lwork != -1 and lwork <= a.shape[-2]:
            raise ValueError("lwork should be None, -1 or > M, got %s" % (lwork,))
        _warnings.warn("scipy.linalg: the `lwork` keyword is deprecated and no longer in use as of SciPy 1.18.0 and will be "
                       "removed in SciPy 1.20.0", DeprecationWarning, stacklevel=2)
    single = _single(a)
    q, r = np.linalg.qr(_work(a), mode="reduced" if mode == "economic" else "complete")
    if mode == "r":
        return (_back(r, single),)
    return _back(q, single), _back(r, single)


# ---------------------------------------------------------------- expm

# (Pade approximants' coefficients b_0..b_m of degree m: Higham 2005)
_PADE = {
    3: (120., 60., 12., 1.),
    5: (30240., 15120., 3360., 420., 30., 1.),
    7: (17297280., 8648640., 1995840., 277200., 25200., 1512., 56., 1.),
    9: (17643225600., 8821612800., 2075673600., 302702400., 30270240., 2162160., 110880., 3960., 90., 1.),
    13: (64764752532480000., 32382376266240000., 7771770303897600., 1187353796428800., 129060195264000.,
         10559470521600., 670442572800., 33522128640., 1323241920., 40840800., 960960., 16380., 182., 1.),
}
# (the largest scale each degree is used for, and the leading coefficient of its backward error over the unit roundoff:
# Al-Mohy and Higham 2009, Table 3.1 and equation (5.1))
_THETA = {3: 1.495585217958292e-2, 5: 2.539398330063230e-1, 7: 9.504178996162932e-1, 9: 2.097847961257068e0, 13: 4.25}
_LOG2_C = {m: _math.log2(_math.factorial(m) ** 2 / (_math.factorial(2 * m) * _math.factorial(2 * m + 1))) + 53.0
           for m in _THETA}


def _norm1(A):
    sums = np.abs(A).sum(axis=0).tolist()
    return max(sums) if sum(sums) == sum(sums) else _math.nan


class _PowerNorms:
    """log2 of the 1-norms of |A|'s powers"""

    def __init__(self, A):
        self.absT = np.abs(A).T
        top = max(self.absT.sum(axis=1).tolist())
        self.scaled = None
        if 2.0 ** -1000 < top < _math.inf:
            # (|A| over a power of 2, of norm at most 1: its powers don't overflow)
            self.log2 = _math.ceil(_math.log2(top))
            self.scaled = self.absT * 2.0 ** -self.log2
            self.first = _math.log2(top)
        else:
            self.first = self.stepwise(1)

    def __call__(self, p):
        if self.scaled is not None:
            if len(self.absT) <= 16:
                v = np.linalg.matrix_power(self.scaled, p).sum(axis=1)
            else:
                v = np.ones(len(self.absT))
                for _ in range(p):
                    v = self.scaled @ v
            top = max(v.tolist())
            if top > 2.0 ** -900:
                return _math.log2(top) + p * self.log2
        return self.stepwise(p)

    def stepwise(self, p):
        """by products with a vector, brought back in range after each"""
        # (from 1 / 2**k, so that no column's sum overflows)
        k = self.absT.shape[0].bit_length()
        v, log2 = np.full(self.absT.shape[0], 2.0 ** -k), k
        for _ in range(p):
            v = self.absT @ v
            top = float(v.max())
            if top == 0:
                return -_math.inf
            e = max(_math.frexp(top)[1], -1000)
            v = v * 2.0 ** -e
            log2 += e
        return log2 + _math.log2(float(v.max()))


def _extra(norms, log2_first, m, s=0):
    """how many more halvings degree m needs of A / 2**s for its backward error
    to be within the unit roundoff (0: none): the rounding errors of |A|'s
    powers count too"""
    if log2_first - s + _LOG2_C[m] / (2 * m) <= 0:
        # (the norm of a power is at most the norm's power)
        return 0
    alpha = norms(2 * m + 1) - log2_first - 2 * m * s + _LOG2_C[m]
    return max(0, _math.ceil(alpha / (2 * m))) if alpha > -_math.inf else 0


def _pade(A, m, P):
    """the degree m Pade approximant of exp(A), P = [I, A^2, A^4, ...]"""
    # (over a power of 2, exactly, so that the products stay in range as long as A does)
    b = [x / 2.0 ** _math.frexp(_PADE[m][0])[1] for x in _PADE[m]]
    if m == 13:
        I, A2, A4, A6 = P[:4]
        U = A @ (A6 @ (b[13] * A6 + b[11] * A4 + b[9] * A2) + b[7] * A6 + b[5] * A4 + b[3] * A2 + b[1] * I)
        V = A6 @ (b[12] * A6 + b[10] * A4 + b[8] * A2) + b[6] * A6 + b[4] * A4 + b[2] * A2 + b[0] * I
    else:
        k = (m + 1) // 2
        U = A @ sum(b[2 * i + 1] * P[i] for i in range(k))
        V = sum(b[2 * i] * P[i] for i in range(k))
    return np.linalg.solve(V - U, V + U)


def _exp(x):
    return _math.exp(x) if x < 709 else float(np.exp(x))


def _exp_above(x, y, c):
    """the entry above the diagonal of exp([[x, c], [0, y]]):
    c (exp(y) - exp(x)) / (y - x), c exp(x) for y = x, without the
    cancellation when they are close, and in range whenever it is itself"""
    if c == 0:
        return 0.0
    top, gap = max(x, y), abs(y - x)
    c = c * (-_math.expm1(-gap) / gap) if gap else c
    if -700 < top < 709:
        return c * _exp(top)
    # (the exponential itself overflows or underflows)
    half = _exp(top / 2)
    return c * half * half


def _exact_bands(R, d, e, k):
    """R's diagonal and first superdiagonal, for the upper triangular T / 2**k
    with diagonal d and superdiagonal e (of T), from the exponentials
    themselves"""
    scale = 2.0 ** -k
    d = [x * scale for x in d]
    for i, x in enumerate(d):
        R[i, i] = _exp(x)
    for i, x in enumerate(e):
        R[i, i + 1] = _exp_above(d[i], d[i + 1], x * scale)


def _expm_one(A, below, above, finite):
    """exp(A), told whether A has nonzero entries below and above its diagonal,
    and only finite ones"""
    if not below and not above:
        return np.diag(np.exp(np.diag(A))).astype(A.dtype)
    if not finite:
        return np.full(A.shape, np.nan, dtype=A.dtype)
    if A.dtype.kind != "c" and not above:
        return _expm_one(A.T, above, below, finite).T
    triangular = A.dtype.kind != "c" and not below
    with np.errstate(over="ignore", invalid="ignore", under="ignore"):
        m, s, P = _degree(A)
        if s:
            A0, A = A, A * 2.0 ** -s
            P = [P[0]] + [X * 2.0 ** (-2 * k * s) for k, X in enumerate(P[1:], 1)]
            if not all(np.isfinite(X).all() for X in P):
                # (A's own powers overflow: A / 2**s's)
                A2 = A @ A
                P = [P[0], A2, A2 @ A2, A2 @ A2 @ A2]
        R = _pade(A, m, P)
        if triangular:
            T = A0 if s else A
            d, e = np.diag(T).tolist(), np.diag(T, 1).tolist()
            large = max(d)
            R = np.triu(R)
            _exact_bands(R, d, e, s)
        for i in range(s - 1, -1, -1):
            R = R @ R
            if triangular:
                # (inf * 0 below the diagonal)
                R = R if large * 2.0 ** -i < 709 else np.triu(R)
                _exact_bands(R, d, e, i)
    return R


def _degree(A):
    """(m, s, P): the Pade degree and the number of halvings for A, and A's
    even powers.  From the norms of the powers, which tell how large A really
    is: a large entry above the diagonal of a triangular matrix is no reason
    to halve it (Al-Mohy and Higham 2009, Algorithm 5.1)."""
    I = np.eye(A.shape[0], dtype=A.dtype)
    norms = _PowerNorms(A)
    first = norms.first
    A2 = A @ A
    A4 = A2 @ A2
    A6 = A4 @ A2
    P = [I, A2, A4, A6]
    d4, d6 = _norm1(A4) ** 0.25, _norm1(A6) ** (1 / 6)
    eta = max(d4, d6)
    for m in (3, 5):
        if eta < _THETA[m] and not _extra(norms, first, m):
            return m, 0, P
    A8 = A4 @ A4
    d8 = _norm1(A8) ** 0.125
    eta = max(d6, d8)
    for m in (7, 9):
        if eta < _THETA[m] and not _extra(norms, first, m):
            return m, 0, P + [A8]
    d10 = _norm1(A4 @ A6) ** 0.1
    eta = min(eta, max(d8, d10))
    if not eta < _math.inf:
        # (a power overflows: by the 1-norm)
        s = first - _math.log2(_THETA[13])
    else:
        s = _math.log2(eta / _THETA[13]) if eta else 0
    s = max(0, _math.ceil(s))
    return 13, s + _extra(norms, first, 13, s), P


def expm(A):
    """The matrix exponential of the square matrix A (of each, for a stack):
    scaling and squaring with a Pade approximant, the scaling from the norms
    of A's powers.  A triangular A's first two diagonals are its
    exponentials' own to rounding."""
    a = np.asarray(A)
    if a.dtype == object:
        a = a.astype(np.float64)
    if a.size == 1 and a.ndim < 2 and a.dtype.kind in "biufc":
        # (SciPy's exponential of the Python number)
        return np.array([[np.exp(a.item() if a.dtype.kind != "b" else float(a.item()))]])
    if a.dtype.kind not in "biufc":
        raise TypeError("ufunc 'exp' not supported for the input types, and the inputs could not be safely coerced "
                        "to any supported types according to the casting rule ''safe''")
    if a.ndim < 2:
        raise LinAlgError("The input array must be at least two-dimensional")
    if a.shape[-1] != a.shape[-2]:
        raise LinAlgError("Last 2 dimensions of the array must be square")
    single = a.dtype in (np.float32, np.float16, np.complex64)
    w = _work(a)
    n = a.shape[-1]
    if n == 0:
        return _back(w, single)
    stack = w.reshape((-1, n, n))
    parts = zip(stack, (np.tril(stack, -1) != 0).any(axis=(1, 2)).tolist(), (np.triu(stack, 1) != 0).any(axis=(1, 2)).tolist(),
                np.isfinite(stack).all(axis=(1, 2)).tolist())
    out = np.array([_expm_one(*p) for p in parts]).reshape(a.shape)
    return _back(out, single)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
