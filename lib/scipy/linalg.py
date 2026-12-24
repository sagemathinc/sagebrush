"""scipy.linalg for Sagebrush: eigvals, eig, eigh, eigvalsh, inv, solve,
det, norm, lstsq, svd, svdvals, cholesky, lu, lu_factor, lu_solve, qr and
expm, plus dft, on Sagebrush's numpy.linalg, with SciPy 1.18's conventions where they
differ from NumPy's: eigvals and eig's eigenvalues are always complex,
cholesky gives the upper factor by default, lu gives (p, l, u) with
A = p @ l @ u, qr gives the full Q by default, a matrix with an Inf or NaN
is refused (check_finite), and SciPy's messages.  (Under CPython, use SciPy
itself.)

Written for Sagebrush and matched to SciPy 1.18.1 by its behaviour, not its
code (expm apart).  Results agree with SciPy's to rounding, and to the last bit for
small matrices; SciPy calls LAPACK's own routines (and picks a solver by the
matrix's structure), so from about 3 x 3 on the last bits can differ.
float32 matrices are computed in float64 and given back as float32; where
that shows a pivot of lu_factor to be 0 to single precision, it is given
back as 0, with LinAlgWarning, also where SciPy's rounding hides it.  expm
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
           "lstsq", "svd", "svdvals", "cholesky", "lu", "lu_factor", "lu_solve", "qr", "expm", "dft"]

# scipy.linalg's other public names: listed by dir(), as SciPy's are, but each a miss (the _not_yet module's
# AttributeError, which says it is not in Sagebrush yet), so hasattr() answers False rather than raising
_NOT_YET = ("bandwidth", "block_diag", "cdf2rdf", "cho_factor", "cho_solve", "cho_solve_banded", "cholesky_banded",
            "circulant", "clarkson_woodruff_transform", "companion", "convolution_matrix", "coshm", "cosm", "cossin",
            "diagsvd", "eig_banded", "eigh_tridiagonal", "eigvals_banded", "eigvalsh_tridiagonal",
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


def dft(n, scale=None):
    """Return the matrix of the n-point discrete Fourier transform."""
    if scale not in (None, "sqrtn", "n"):
        raise ValueError(f"scale must be None, 'sqrtn', or 'n'; {scale!r} is not valid.")
    if n < 0 and scale == "sqrtn":
        raise ValueError(f"expected a nonnegative input, got {float(n)}")
    if n <= 0:
        return np.empty((0, 0), complex)
    k = np.arange(n)
    matrix = np.exp((-2j * np.pi / n) * k[:, None]) ** k
    if scale is not None:
        matrix /= _math.sqrt(n) if scale == "sqrtn" else n
    return matrix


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
    if x.dtype.kind == "c":
        # (the parts apart: inf * 0 in a complex product)
        y = np.empty(np.broadcast_shapes(x.shape, np.shape(k)), x.dtype)
        y.real, y.imag = _times_power2(x.real, k), _times_power2(x.imag, k)
        return y
    half = np.asarray(k) // 2
    for e in (half, k - half):
        x = x * np.exp2(np.asarray(e, dtype=float))
    return x


def _uneven(a):
    """whether a nonzero entry of the matrix a is so large or so small that its
    square overflows or underflows"""
    x = np.abs(a)
    return bool(((x >= 2.0 ** 490) | (x <= 2.0 ** -460) & (x > 0)).any())


def _reach(a):
    """R[i, j]: whether a path of nonzero entries of a leads from i to j (i to i: always)"""
    r = ((a != 0) | np.eye(a.shape[0], dtype=bool)).astype(float)
    for _ in range(a.shape[0].bit_length()):
        r = (r @ r > 0).astype(float)
    return r > 0


def _blocks(a):
    """the indices of a's irreducible diagonal blocks (lists), in an order
    that makes a block upper triangular"""
    reach = _reach(a)
    both = reach & reach.T
    count = reach.sum(axis=1).tolist()
    first = both.argmax(axis=1).tolist()
    # (what a block reaches: less than what a block before it does)
    out = {}
    for i, f in enumerate(first):
        out.setdefault(f, []).append(i)
    return [out[f] for f in sorted(out, key=lambda f: (-count[f], f))]


def _balancing(a):
    """integers d that even out the off-diagonal entries a[i, j] 2**(d[j] - d[i])
    of each row and its column: Osborne's balancing, on the entries' logarithms"""
    n = a.shape[0]
    x = np.abs(a) * (1 - np.eye(n))
    with np.errstate(divide="ignore"):
        big = np.log2(x)
    d = [0] * n
    for _ in range(60):
        moved = False
        for i in range(n):
            row, col = float(big[i].max()), float(big[:, i].max())
            if row == -_math.inf or col == -_math.inf:
                continue
            f = round((row - col) / 2)
            if f:
                moved = True
                d[i] += f
                big[i] -= f
                big[:, i] += f
        if not moved:
            break
    return d


def _balanced(a, d):
    """a[i, j] 2**(d[j] - d[i])"""
    d = np.array(d)
    return _times_power2(a, d[None, :] - d[:, None])


def _solve_complex(m, b):
    """m @ y = b for a complex m, as the real system of twice the size"""
    if not m.imag.any():
        y = np.linalg.solve(m.real, np.stack([b.real, b.imag], axis=1))
        return y[:, 0] + 1j * y[:, 1]
    n = m.shape[0]
    y = np.linalg.solve(np.block([[m.real, -m.imag], [m.imag, m.real]]), np.concatenate([b.real, b.imag]))
    return y[:n] + 1j * y[n:]


def _scaled_rows(y, d):
    """(z, k): y[i] 2**d[i] = z[i] 2**k, z's largest entry about 1"""
    size = np.abs(y)
    e = np.where(size > 0, np.floor(np.log2(np.where(size > 0, size, 1.0))) + d, -_math.inf)
    k = int(e.max()) + 1
    return _times_power2(y, np.maximum(d - k, -4000)), k


def _eig_block(a):
    """the eigenvalues and vectors of one irreducible matrix, balanced and then
    brought in range"""
    if a.shape[0] == 1:
        return a[0].astype(np.complex128), np.ones((1, 1), np.complex128)
    d = _balancing(a)
    b, k = _in_range(_balanced(a, d))
    w, v = np.linalg.eig(b)
    v = _times_power2(np.asarray(v).astype(np.complex128), np.array([x - max(d) for x in d])[:, None])
    v = v / np.abs(v).max(axis=0)
    return _times_power2(np.asarray(w).astype(np.complex128), k), v / np.sqrt((np.abs(v) ** 2).sum(axis=0))


def _eig_uneven(a):
    """eig of a matrix with entries of very different sizes: each irreducible
    diagonal block by itself, at its own scale, and the eigenvectors' other
    parts by back substitution, block by block"""
    n = a.shape[0]
    w, v = np.zeros(n, np.complex128), np.zeros((n, n), np.complex128)
    blocks = _blocks(a)
    # (a quarter of a / n: no sum or difference below overflows)
    t = n.bit_length() + 2
    small = _times_power2(a, np.array([[-t]]))
    up_blocks = {}
    for idx in blocks:
        b = small[np.ix_(idx, idx)]
        du = _balancing(b)
        up_blocks[idx[0]] = _balanced(b, du), np.array(du)
    for q, idx in enumerate(blocks):
        wq, vq = _eig_block(a[np.ix_(idx, idx)])
        for c, i in enumerate(idx):
            w[i] = wq[c]
            x = np.zeros(n, np.complex128)
            x[idx] = vq[:, c]
            lam = complex(wq[c]) * 2.0 ** -t
            for up in reversed(blocks[:q]):
                rhs = -(small[up] @ x)
                if not rhs.any():
                    continue
                # (the block balanced: D^-1 m D z = D^-1 rhs, y = D z, D the powers 2**du)
                block, du = up_blocks[up[0]]
                rhs, kr = _scaled_rows(rhs, -du)
                m = block - lam * np.eye(len(up))
                size = float(np.abs(m).max())
                # (an eigenvalue the blocks share: moved by a rounding error, as LAPACK's dtrevc3)
                least = max(2.0 ** -52 * max(abs(lam), float(np.abs(block).max())), 2.0 ** -1000)
                km = _math.frexp(max(size, least))[1]
                m = _times_power2(m, np.array([[-km]]))
                try:
                    y = _solve_complex(m, rhs) if size else None
                except LinAlgError:
                    y = None
                if y is None or not np.isfinite(y).all():
                    y = _solve_complex(m + _math.ldexp(least, -km) * np.eye(len(up)), rhs)
                # (x and y 2**e, the larger brought to about 1)
                y, ky = _scaled_rows(y, du)
                e = kr - km + ky
                if e > 0:
                    x = _times_power2(x, np.array([-e]))
                x[up] = _times_power2(y, np.array([min(e, 0)]))
            x = x / np.abs(x).max()
            v[:, i] = x / _math.sqrt(float((np.abs(x) ** 2).sum()))
    return w, v


def _eig_both(a):
    single = _single(a)
    a1 = _work(a)
    if _uneven(a1) and np.isfinite(a1).all():
        n = a.shape[-1]
        parts = [_eig_uneven(m) for m in a1.reshape((-1, n, n))]
        w = np.array([p[0] for p in parts]).reshape(a.shape[:-1])
        v = np.array([p[1] for p in parts]).reshape(a.shape)
    else:
        w, v = np.linalg.eig(a1)
        w, v = np.asarray(w).astype(np.complex128), np.asarray(v)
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
        return (w, _back(np.zeros(a.shape, dtype=_work(a).dtype), _single(a))) if right else w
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


def _eigh_both(a, lower):
    """eigh of the triangular part a"""
    if a.size and np.isfinite(a).all():
        x = np.abs(a)
        rows = np.maximum(x.max(axis=-1), x.max(axis=-2))
        if ((rows < rows.max(axis=-1, keepdims=True) * 2.0 ** -20) & (rows > 0)).any() or _uneven(a):
            n = a.shape[-1]
            parts = [_eigh_uneven(m, lower) for m in a.reshape((-1, n, n))]
            return np.array([p[0] for p in parts]).reshape(a.shape[:-1]), np.array([p[1] for p in parts]).reshape(a.shape)
    return np.linalg.eigh(a, UPLO="L" if lower else "U")


def _jacobi(a):
    """eigh of a small real symmetric matrix by Jacobi's rotations, each entry
    made small beside its own row's and column's diagonal ones: the small
    eigenvalues of a graded matrix keep their digits (Demmel and Veselic 1992)"""
    n = a.shape[0]
    a = a.tolist()
    v = [[float(i == j) for j in range(n)] for i in range(n)]  # (rows: the eigenvectors)
    for _ in range(60):
        done = True
        for i in range(n - 1):
            for j in range(i + 1, n):
                x, p, q = a[i][j], a[i][i], a[j][j]
                if abs(x) <= 2.0 ** -53 * _math.sqrt(abs(p)) * _math.sqrt(abs(q)):
                    continue
                done = False
                half = (q - p) / 2
                t = 1.0 if half == 0 else _math.copysign(1.0, half) * (x / (abs(half) + _math.hypot(half, x)))
                c = 1 / _math.sqrt(1 + t * t)
                s = t * c
                ai, aj = a[i], a[j]
                a[i], a[j] = [c * y - s * z for y, z in zip(ai, aj)], [s * y + c * z for y, z in zip(ai, aj)]
                for k in range(n):
                    if k != i and k != j:
                        a[k][i], a[k][j] = a[i][k], a[j][k]
                a[i][i], a[j][j], a[i][j], a[j][i] = p - t * x, q + t * x, 0.0, 0.0
                v[i], v[j] = [c * y - s * z for y, z in zip(v[i], v[j])], [s * y + c * z for y, z in zip(v[i], v[j])]
        if done:
            break
    return np.array([a[i][i] for i in range(n)]), np.array(v).T


def _eigh_uneven(a, lower):
    """eigh of a matrix with rows of very different sizes: the parts that no
    entry connects each by itself, at its own scale, the rows of each in
    ascending order of size, in which the QL iteration keeps the digits of the
    small eigenvalues"""
    n = a.shape[0]
    full = a + (np.tril(a, -1) if lower else np.triu(a, 1)).conj().T
    size = np.abs(full).max(axis=0).tolist()
    reach = _reach(full)
    w, v = [0.0] * n, np.zeros((n, n), a.dtype)
    for f in sorted(set(reach.argmax(axis=1).tolist())):
        idx = sorted(np.nonzero(reach[f])[0].tolist(), key=lambda i: size[i])
        if len(idx) == 1:
            w[f], v[f, f] = float(full[f, f].real), 1.0
            continue
        b, k = _in_range(full[np.ix_(idx, idx)])
        wb, vb = _jacobi(b) if b.dtype.kind != "c" and len(idx) <= 24 else np.linalg.eigh(b)
        for c, x in enumerate(_times_power2(wb, k).tolist()):
            w[idx[c]] = x
        v[np.ix_(idx, idx)] = vb
    order = sorted(range(n), key=lambda i: w[i])
    return np.array([w[i] for i in order]), v[:, order]


def eigh(a, b=None, *, lower=True, eigvals_only=False, overwrite_a=False, overwrite_b=False, type=1,
         check_finite=True, subset_by_index=None, subset_by_value=None, driver=None):
    """The eigenvalues (ascending, real) and eigenvectors of the symmetric or
    Hermitian matrix a, as (w, v); only the lower (lower=True) or upper
    triangle of a is read."""
    a = _eigh_checks(a, b, check_finite, type, subset_by_index, subset_by_value, driver)
    single = _single(a)
    w, v = _eigh_both(np.tril(_work(a)) if lower else np.triu(_work(a)), lower)
    w, v = _back(w, single), _back(v, single)
    if eigvals_only:
        return w
    # (a stack of matrices gives a list, as SciPy's)
    return [w, v] if a.ndim > 2 else (w, v)


def eigvalsh(a, b=None, *, lower=True, overwrite_a=False, overwrite_b=False, type=1, check_finite=True,
             subset_by_index=None, subset_by_value=None, driver=None):
    """The eigenvalues (ascending, real) of the symmetric or Hermitian matrix a."""
    a = _eigh_checks(a, b, check_finite, type, subset_by_index, subset_by_value, driver)
    return _back(_eigh_both(np.tril(_work(a)) if lower else np.triu(_work(a)), lower)[0], _single(a))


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
    if transposed and "c" in (a1.dtype.kind, b1.dtype.kind):
        raise _unsupported("transposed=True for a complex matrix or right-hand side (nor in SciPy)")
    if a1.shape[-1] == 0 or b1.size == 0 or a1.size == 1:
        # (nothing to solve, or a division: whatever the structure, but its name is checked)
        if assume_a is not None and assume_a not in _STRUCTURES:
            raise ValueError("%s is not a recognized matrix structure" % (assume_a,))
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
    if cond is None and not single and a1.dtype.kind == "c":
        # (solved as a real matrix of twice the size, whose singular values are right to a few eps: with SciPy's cutoff
        # a zero one could count, and x had entries of 1e14; design/scipy-deviations.md)
        rcond *= max(4.0, max(m, n) ** 0.5)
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
    a = np.asarray(a)
    if a.dtype == object:
        a = a.astype(np.float64)
    a = _validated(a, check_finite)
    if a.dtype.kind == "c" and a.size:
        raise _unsupported("the LU factorization of a complex matrix")
    return a


def _lu_single(*arrays):
    """whether LAPACK's LU routines take these in single precision: every one bool, an 8- or 16-bit integer, float32 or
    complex64, whatever NumPy's common type of them is"""
    for a in arrays:
        if a.dtype.kind not in "biufc" or a.dtype.itemsize > (8 if a.dtype.kind == "c" else 4 if a.dtype.kind == "f" else 2):
            return False
    return True


def lu(a, permute_l=False, overwrite_a=False, check_finite=True, p_indices=False):
    """The LU factorization with partial pivoting a = p @ l @ u, as (p, l, u):
    l unit lower triangular (m x k), u upper triangular (k x n), k =
    min(m, n); (pl, u) with pl = p @ l for permute_l=True, and p as row
    indices (a = l[p] @ u) for p_indices=True."""
    a = _lu_checks(a, check_finite)
    if a.ndim < 2:
        raise ValueError("The input array must be at least two-dimensional.")
    single = _lu_single(a)
    M, N = a.shape[-2:]
    K = min(M, N)
    lead = a.shape[:-2]
    if a.size == 0:
        # (SciPy's: no rows to permute, even where a has some, or an empty stack of them)
        dtype = _work(a).dtype
        L, U = _back(np.zeros(lead + (M, K), dtype), single), _back(np.zeros(lead + (K, N), dtype), single)
        if permute_l:
            return L, U
        return np.zeros(lead + (0,), dtype=np.int32) if p_indices else _back(np.zeros(lead + (0, 0)), single), L, U
    stack = _work(a).reshape((-1, M, N))
    P, L, U = [], [], []
    for i in range(stack.shape[0]):
        f, perm = _lu_one(stack[i])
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
    it; row i was interchanged with row piv[i].  For a stack of matrices, the
    stacks of both, in a list."""
    a = np.asarray(a)
    if a.ndim <= 2:
        return _lu_factor_one(a, check_finite)
    lead = a.shape[:-2]
    if 0 in lead:
        raise ValueError("`lu_factor` does not support zero-size batches.")
    each = [_lu_factor_one(m, check_finite) for m in a.reshape((_math.prod(lead),) + a.shape[-2:])]
    return [np.array([x[k] for x in each], dtype=each[0][k].dtype).reshape(lead + each[0][k].shape) for k in (0, 1)]


def _lu_factor_one(a, check_finite):
    if a.size == 0:
        # (SciPy's: a itself, in its own type, and no interchanges)
        return a.copy(), np.zeros(0, dtype=np.int32)
    a = _lu_checks(a, check_finite)
    if a.ndim != 2:
        raise _unsupported("lu_factor of an array that is not a matrix")
    M, N = a.shape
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
    single = _lu_single(a)
    if single:
        # (f was computed in double.  A pivot that cancelled to below 2**-40 of the terms it is the sum of is 0 to single
        #  precision, whose rounding of the factors alone changes that sum by up to 2**-24 of them: given back as 0, with
        #  the warning, not as the rounding error it is, which would solve a singular system to large wrong numbers)
        K = min(M, N)
        d = np.abs(np.diag(f)[:K])
        terms = d + (np.abs(np.tril(f, -1)[:K, :K]) * np.abs(np.triu(f, 1)[:K, :K]).T).sum(axis=1)
        for i in np.flatnonzero(d < terms * 2.0 ** -40).tolist():
            f[i, i] = 0.0
    f = _back(f, single)
    for i in range(min(M, N)):
        if f[i, i] == 0:
            _warnings.warn("Diagonal number %d is exactly zero. Singular matrix." % (i + 1), LinAlgWarning, stacklevel=3)
            break
    return f, np.array(piv, dtype=np.int32)


def lu_solve(lu_and_piv, b, trans=0, overwrite_b=False, check_finite=True):
    """The solution x of a @ x = b (trans=0) or a.T @ x = b (trans=1 or 2)
    from lu_factor's (lu, piv) of the square a.  Stacks of factors, of
    interchanges and of right-hand sides (their last two axes) are broadcast
    together."""
    arrays = lu_, piv, b1 = [np.asarray(x) for x in (*lu_and_piv, b)]
    leads = lu_.shape[:-2], piv.shape[:-1], b1.shape[:-2]
    if any(leads):
        lead = np.broadcast_shapes(*leads)
        if 0 in lead:
            raise ValueError("`_lu_solve` does not support zero-size batches.")
        if leads[0] or leads[1]:
            count = _math.prod(lead)
            each = [np.broadcast_to(x, lead + x.shape[len(l):]).reshape((count,) + x.shape[len(l):])
                    for x, l in zip(arrays, leads)]
            each = [_lu_solve_one(each[0][i], each[1][i], each[2][i], trans, check_finite) for i in range(count)]
            return np.array(each, dtype=each[0].dtype).reshape(lead + each[0].shape)
    return _lu_solve_one(lu_, piv, b1, trans, check_finite)


def _lu_solve_one(lu_, piv, b1, trans, check_finite):
    # (b1 of 3 or more dimensions: a stack of right-hand sides for these factors, solved together)
    if b1.dtype != object:
        b1 = _validated(b1, check_finite)
    core = b1.shape[-2:]
    if lu_.shape[0] != core[0]:
        raise ValueError("Shapes of lu %s and b %s are incompatible" % (lu_.shape, core))
    single = _lu_single(lu_, b1)
    if b1.size == 0:
        # (SciPy solves a 2 x 2 system of these types for the result's, so it reads the text in a string array's place)
        if lu_.dtype.kind in "SU":
            raise ValueError("could not convert string to float: np.%s" % ("str_('')" if lu_.dtype.kind == "U" else "bytes_(b'')"))
        return _back(np.zeros(b1.shape, np.complex128 if "c" in lu_.dtype.kind + b1.dtype.kind else np.float64), single)
    if trans not in (0, 1, 2):
        raise ValueError("trans must be 0, 1 or 2")
    if lu_.ndim != 2 or lu_.shape[0] != lu_.shape[1]:
        raise _unsupported("lu_solve with factors that are not of a square matrix")
    if lu_.dtype.kind == "c" or b1.dtype.kind == "c":
        raise _unsupported("lu_solve with complex factors or right-hand sides")
    n = lu_.shape[0]
    piv = [int(p) for p in piv.tolist()]
    if len(piv) != n:
        raise ValueError("unexpected array size: new_size=%d, got array with arr_size=%d" % (n, len(piv)))
    if min(piv) < 0 or max(piv) >= n:
        raise ValueError("piv must hold row numbers from 0 to %d" % (n - 1))
    f = lu_.astype(np.float64)
    moved = np.moveaxis(b1, -2, 0) if b1.ndim > 2 else b1
    x = moved.astype(np.float64).reshape(n, -1).copy()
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
        for i in range(n - 1, -1, -1):
            p = piv[i]
            if p != i:
                x[[i, p]] = x[[p, i]]
    x = np.moveaxis(x.reshape(moved.shape), 0, -2) if b1.ndim > 2 else x.reshape(b1.shape)
    return _back(x, single)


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


_LN2_HI, _LN2_LO = 0.6931471803691238, 1.9082149292705877e-10


def _exp2(x):
    """exp(x) as (m, e), m 2**e with m about 1: e a float, so that x may be any"""
    if not -1e5 < x < 1e5:
        return 1.0, x / _math.log(2)
    k = round(x / _math.log(2))
    return _math.exp((x - k * _LN2_HI) - k * _LN2_LO), float(k)


def _exp_above2(x, y, c):
    """the entry above the diagonal of exp([[x, c], [0, y]]) as (m, e), m 2**e:
    c (exp(y) - exp(x)) / (y - x), c exp(x) for y = x, without the
    cancellation when they are close"""
    if c == 0:
        return 0.0, 0.0
    top, half = max(x, y), abs(y / 2 - x / 2)
    m, e = _exp2(top)
    mc, ec = _math.frexp(c)
    f, ef = 1.0, 0
    if half:
        f, ef = _math.frexp(-_math.expm1(-2 * half) if half < 400 else 1.0)
        mh, eh = _math.frexp(half)
        f, ef = f / mh, ef - eh - 1
    return m * mc * f, e + ec + ef


def _exp_above(x, y, c):
    """_exp_above2's number"""
    return _number(*_exp_above2(x, y, c))


def _number(m, e):
    """m 2**e, m not large or small, in float64"""
    if m == 0:
        return 0.0
    if e != e or e > 1000:
        return m * _math.inf if e > 1100 else m * 2.0 ** 500 * 2.0 ** (e - 500)
    return _math.ldexp(m, int(max(e, -2000)))


def _expm_2x2(a, b, c, d):
    """exp([[a, b], [c, d]]) for b and c nonzero, from its eigenvalues m + q
    and m - q: every entry a sum of positive terms when b c > 0"""
    from fractions import Fraction as F
    m, h = a / 2 + d / 2, a / 2 - d / 2
    g = _math.sqrt(abs(b)) * _math.sqrt(abs(c))
    if (b > 0) != (c > 0):
        # (h^2 - |b c|, exactly when the two nearly cancel)
        # (x 4**k)
        k = max(0, _math.frexp(max(abs(h), g))[1] - 400)
        if abs(abs(h) - g) <= 0.1 * g:
            x = float((((F(a) - F(d)) / 2) ** 2 + F(b) * F(c)) / 4 ** k)
        else:
            x = _math.ldexp(abs(h) - g, -k) * _math.ldexp(abs(h) + g, -k)
        if x < 1 and (k or x < -2.0 ** 90):
            # (an angle so large that its rounding error is a turn)
            return None
        if x < 1:
            w = _math.sqrt(-x) if x <= -1 else 0.0
            if w:
                co, si = _math.cos(w), _math.sin(w) / w
            else:
                # (cosh q and sinh(q) / q, q^2 = x: the terms down to a rounding error)
                co, si, t = 0.0, 0.0, 1.0
                for i in range(10):
                    co, si, t = co + t, si + t / (2 * i + 1), t * x / ((2 * i + 1) * (2 * i + 2))
            if abs(h) > 1e300:
                return None
            e, k = _exp2(m)
            (fb, eb), (fc, ec) = _math.frexp(b), _math.frexp(c)
            return [[_number(e * (co + h * si), k), _number(e * si * fb, k + eb)],
                    [_number(e * si * fc, k + ec), _number(e * (co - h * si), k)]]
        q, sign = _math.ldexp(_math.sqrt(x), k), -1
    else:
        q, sign = _math.hypot(h, g), 1
        if q == _math.inf:
            return None
    # (minus = sign (g / q) (g / (q + |h|)) / 2 = small 2**es, below float64's range too)
    (mg, eg), (mq, eq), (mt, et) = _math.frexp(g), _math.frexp(q), _math.frexp(q / 2 + abs(h) / 2)
    small, es = sign * mg * mg / (mq * mt), 2 * eg - eq - et - 2
    minus = _math.ldexp(small, es)
    # (the eigenvalue near 0 from the determinant)
    lo, hi = m - q, m + q
    if not (abs(lo) < _math.inf and abs(hi) < _math.inf):
        return None
    if min(abs(lo), abs(hi)) < 0.1 * abs(m):
        det = F(a) * F(d) - F(b) * F(c)
        if m < 0:
            hi = float(det / F(lo))
        else:
            lo = float(det / F(hi))
    (e1, k1), (e2, k2) = _exp2(hi), _exp2(lo)
    big = 1.0 - minus

    def term(x, y):
        # (weights of exp(hi) and exp(lo): 1 - minus and minus)
        return _number(e1 * (big if x else small), k1 + (0 if x else es)) + _number(e2 * (big if y else small), k2 + (0 if y else es))

    def above(c):
        f = -_math.expm1(-2 * q) if q < 400 else 1.0
        (f, ef), (c, ec), (h, eh) = _math.frexp(f), _math.frexp(c), _math.frexp(q)
        return _number(e1 * c * f / h, k1 + ec + ef - eh - 1)

    up = h >= 0
    return [[term(up, not up), above(b)], [above(c), term(not up, up)]]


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


class _Wide:
    """matrices m 2**e, the exponents e floats beside the entries m (0, or
    2**-60 to 2**60 in size): products whose entries are out of float64's range"""

    def __init__(self, m, e):
        size = np.abs(m)
        far = (size > 2.0 ** 60) | (size < 2.0 ** -60) & (size > 0)
        k = 0.0
        if far.any():
            k = np.zeros(m.shape)
            k[far] = np.ceil(np.log2(size[far]))
            m = _times_power2(m, -k)
        self.m = m
        # (a zero: below every other entry; 2**(1e300): as good as infinite)
        self.e = np.where(size > 0, np.clip(e + k, -1e300, 1e300), -_math.inf)

    def _levels(self):
        return np.floor(np.where(self.e > -_math.inf, self.e, 0.0) / 512)

    def _sorted(self, low):
        """{p: the entries with exponents from 512 p to 512 p + 511, over 2**(512 p + 256)}"""
        return {p: np.where((low == p) & (self.m != 0), self.m * np.exp2(np.clip(self.e - 512 * p - 256, -256.0, 256.0)), 0.0)
                for p in set(low.ravel().tolist())}

    def __add__(self, other):
        top = np.maximum(self.e, other.e)
        top = np.where(top > -_math.inf, top, 0.0)
        return _Wide(sum(x.m * np.exp2(np.clip(x.e - top, -1000.0, 0.0)) for x in (self, other)), top)

    def __matmul__(self, other):
        n = self.m.shape[0]
        if n > 8:
            a, b = self._levels(), other._levels()
            if len(set(a.ravel().tolist())) * len(set(b.ravel().tolist())) <= n:
                a, b = self._sorted(a), other._sorted(b)
                # (float64 products of the parts, whose entries are in range)
                sums = {}
                for p, x in a.items():
                    for q, y in b.items():
                        sums[p + q] = sums[p + q] + x @ y if p + q in sums else x @ y
                total = None
                for t in sorted(sums):
                    x = _Wide(sums[t], 512 * t + 512)
                    total = x if total is None else total + x
                return total
        # (some rows at a time, each entry's terms at the largest one's scale)
        m, e, rows = [], [], max(1, 2 ** 17 // n ** 2)
        for i in range(0, n, rows):
            te = self.e[i:i + rows, :, None] + other.e[None]
            top = te.max(axis=1)
            top = np.where(top > -_math.inf, top, 0.0)
            e.append(top)
            near = te >= top[:, None] - 120
            if 4 * near.sum() < near.size:
                # (few terms that count)
                r, k, j = np.nonzero(near)
                terms = self.m[i + r, k] * other.m[k, j] * np.exp2(te[near] - top[r, j])
                m.append(np.bincount(r * n + j, terms, minlength=top.size).reshape(top.shape))
            else:
                te = np.exp2(np.maximum(te - top[:, None], -1000.0))
                m.append((self.m[i:i + rows, :, None] * other.m[None] * te).sum(axis=1))
        return _Wide(np.concatenate(m), np.concatenate(e))

    def set(self, i, j, m, e):
        m, k = _math.frexp(m)
        self.m[i, j], self.e[i, j] = m, max(-1e300, min(1e300, e + k)) if m else -_math.inf

    def array(self, d):
        """the entries m 2**(e + d[i] - d[j]) in float64"""
        d = np.array(d, dtype=float)
        e = np.clip(self.e + (d[:, None] - d[None, :]), -2000.0, 2000.0)
        return _times_power2(self.m, e.astype(int))


def _parts(A):
    """the sets of indices that no nonzero entry of A connects"""
    reach = _reach((A != 0) | (A != 0).T)
    first = reach.argmax(axis=1).tolist()
    return [[i for i, g in enumerate(first) if g == f] for f in sorted(set(first))]


def _by_parts(A, parts):
    """exp(A), its unconnected parts each by itself"""
    R = np.zeros_like(A)
    for idx in parts:
        B = A[np.ix_(idx, idx)]
        R[np.ix_(idx, idx)] = _expm_one(B, bool(np.tril(B, -1).any()), bool(np.triu(B, 1).any()), True)
    return R


def _expm_wide(A, below):
    """exp(A) for a finite A with entries, or with exponentials, near the ends
    of float64's range or beyond: a Taylor polynomial of B / 2**s and s
    squarings with exponents of their own, B the matrix A 2**(d[j] - d[i])
    whose entries d evens out (its irreducible blocks each balanced, then those
    of the later ones scaled until the entries between blocks are at most 1)"""
    n = A.shape[0]
    parts = _parts(A)
    if len(parts) > 1:
        return _by_parts(A, parts)
    blocks = _blocks(A)
    d = [0] * n
    for idx in blocks:
        for i, x in zip(idx, _balancing(A[np.ix_(idx, idx)])):
            d[i] = x
    with np.errstate(divide="ignore"):
        big = np.log2(np.abs(A))
    done = list(blocks[0])
    for idx in blocks[1:]:
        dd = np.array(d, dtype=float)
        top = float((big[np.ix_(done, idx)] + dd[idx][None, :] - dd[done][:, None]).max())
        if top > 0:
            for i in idx:
                d[i] -= _math.ceil(top)
        done += idx
    e = np.array(d, dtype=float)
    B = _Wide(A, e[None, :] - e[:, None])
    # (the norm: n times the largest entry; and at least 4 parts of A for each
    # index, so that few of the factors of an entry's leading term, one for
    # each step from index to index, fall in one part)
    with np.errstate(divide="ignore"):
        size = _math.ceil(float((B.e + np.log2(np.abs(B.m))).max()))
    s = max(0, size + n.bit_length() + 1, n.bit_length() + 2 if n > 2 else 0)
    X = _Wide(B.m, B.e - s)
    R = _Wide(np.eye(n), np.zeros((n, n)))
    for k in range(18, 0, -1):
        P = X @ R
        R = _add_one(P, k)
    bands = not below
    if bands:
        diag, sup = np.diag(A).tolist(), [(float(B.m[i, i + 1]), float(B.e[i, i + 1])) for i in range(n - 1)]
        _wide_bands(R, diag, sup, s)
    sums = _equal_sums(A)
    signs, steady = None, np.ones((n, n), dtype=bool)
    for i in range(s - 1, -1, -1):
        R = R @ R
        if i < 8:
            last, signs = signs, np.sign(R.m)
            steady &= last is None or signs == last
        if bands:
            _wide_bands(R, diag, sup, i)
        elif sums is not None:
            R = _keep_wide_sums(R, sums, i, d)
    if bands or sums is not None or size <= 45:
        return R.array(d)
    # (each squaring doubles the rounding errors so far: exponents within
    # about noise.  What they leave certain is what overflows or underflows
    # all the same, and the blocks that are small by themselves)
    noise = n * 2.0 ** min(size - 50, 1000)
    top = float(R.e.max())
    e = R.e + (e[:, None] - e[None, :])
    sure = (R.m == 0) | (e + (top - R.e) + noise < -1100) | steady & (e - noise > 1100) & (R.e >= top - 40)
    out = np.where(sure, R.array(d), np.nan)
    if len(blocks) > 1:
        for idx in blocks:
            b = A[np.ix_(idx, idx)]
            out[np.ix_(idx, idx)] = _expm_one(b, bool(np.tril(b, -1).any()), bool(np.triu(b, 1).any()), True)
    return out


def _add_one(P, k):
    """I + P / k"""
    m, e = P.m / k, P.e.copy()
    for i in range(P.m.shape[0]):
        # (within float64's range: |P / k| < 1)
        m[i, i], e[i, i] = 1.0 + (m[i, i] * 2.0 ** max(-1074.0, float(e[i, i])) if m[i, i] else 0.0), 0.0
    return _Wide(m, e)


def _wide_bands(R, diag, sup, k):
    """_exact_bands for a _Wide R, sup's (m, e) the superdiagonal m 2**e"""
    scale = 2.0 ** -k
    d = [x * scale for x in diag]
    for i, x in enumerate(d):
        R.set(i, i, *_exp2(x))
    for i, (m, e) in enumerate(sup):
        if m:
            x, y = _exp_above2(d[i], d[i + 1], m)
            R.set(i, i + 1, x, y + e - k)


def _equal_sums(A):
    """(c, axis): the sum that all of A's rows (axis 1) or columns (axis 0)
    have, exactly, as a Markov process's generator has 0; None if they differ,
    or if an entry off the diagonal is negative: the exponential's entries are
    then of both signs, and their sum tells nothing about each"""
    if ((A < 0) & ~np.eye(A.shape[0], dtype=bool)).any():
        return None
    for axis, rows in ((1, A.tolist()), (0, A.T.tolist())):
        try:
            if len(rows) > 1 and _math.fsum(rows[0]) != _math.fsum(rows[1]):
                continue
            c = {_math.fsum(row) for row in rows}
            if len(c) == 1 and all(_math.fsum(row + [-x for x in c]) == 0 for row in rows):
                return c.pop(), axis
        except OverflowError:
            pass
    return None


def _keep_sums(R, sums, k):
    """R, near exp(A / 2**k), with its rows' (columns') sums made the
    exp(c / 2**k) that they are: the one rounding error that each squaring
    would double"""
    if sums is None:
        return R
    c, axis = sums
    want, have = _exp(c * 2.0 ** -k), R.sum(axis=axis, keepdims=True)
    return R * (want / have) if 2.0 ** -500 < want < 2.0 ** 500 and (np.abs(have / want - 1) < 0.25).all() else R


def _keep_wide_sums(R, sums, k, d):
    """_keep_sums for a _Wide R of the matrix scaled by d"""
    plain = R.array(d)
    kept = _keep_sums(plain, sums, k) if np.isfinite(plain).all() else plain
    return R if kept is plain else _Wide(R.m * np.where(plain != 0, kept / np.where(plain != 0, plain, 1.0), 1.0), R.e)


# (the largest 1-norm the degree 13 approximant is used for: Higham 2005)
def _expm_complex(A):
    """exp(A) of a complex A, finite and not diagonal: the real exponential of the matrix of twice the size with
    [[re, -im], [im, re]] for each entry (entry by entry, not in four blocks: a triangular A stays nearly so)"""
    n = A.shape[0]
    B = np.empty((2 * n, 2 * n))
    B[::2, ::2] = B[1::2, 1::2] = A.real
    B[1::2, ::2] = A.imag
    B[::2, 1::2] = -A.imag
    E = _expm_one(B, bool(np.tril(B, -1).any()), bool(np.triu(B, 1).any()), True)
    return E[::2, ::2] + 1j * E[1::2, ::2]


def _expm_one(A, below, above, finite):
    """exp(A), told whether A has nonzero entries below and above its diagonal,
    and only finite ones"""
    if not below and not above:
        return np.diag(np.exp(np.diag(A))).astype(A.dtype)
    if not finite:
        return np.full(A.shape, np.nan, dtype=A.dtype)
    if A.dtype.kind == "c":
        return _expm_complex(A) if A.imag.any() else _expm_one(A.real, below, above, True)
    if not above:
        return _expm_one(A.T, above, below, finite).T
    triangular = not below
    if A.shape[0] == 2 and not triangular:
        R = _expm_2x2(*A.ravel().tolist())
        if R is not None:
            return np.array(R)
    with np.errstate(over="ignore", invalid="ignore", under="ignore"):
        x = np.abs(A)
        off = x * (1 - np.eye(A.shape[0]))
        if (off > 2.0 ** 200).any():
            return _expm_wide(A, below)
        if not triangular:
            rows, columns = off.max(axis=1), off.max(axis=0)
            if ((np.minimum(rows, columns) > 0) & ((rows > 1024 * columns) | (columns > 1024 * rows))).any() and _equal_sums(A) is None:
                # (rows and columns of very different sizes: balanced first)
                d = _balancing(A)
                R = _expm_one(_balanced(A, d), below, above, finite)
                if ((np.abs(R) < 2.0 ** -900) & _reach(A)).any():
                    # (entries that go out of range on the way)
                    return _expm_wide(A, below)
                return _balanced(R, [-x for x in d])
        m, s, P = _degree(A)
        if s > 4 and not triangular and ((A == 0) & (A.T == 0)).any():
            parts = _parts(A)
            if len(parts) > 1:
                return _by_parts(A, parts)
        if s:
            A0, A = A, A * 2.0 ** -s
            P = [P[0]] + [X * 2.0 ** (-2 * k * s) for k, X in enumerate(P[1:], 1)]
            if not all(np.isfinite(X).all() for X in P):
                # (A's own powers overflow: A / 2**s's)
                A2 = A @ A
                P = [P[0], A2, A2 @ A2, A2 @ A2 @ A2]
        R = _pade(A, m, P)
        whole = A0 if s else A
        if s > 45 and not triangular and _equal_sums(whole) is None:
            # (the squarings' rounding errors: as large as the result)
            return _expm_wide(whole, below)
        sums = _equal_sums(whole) if s > 4 and not triangular else None
        n = A.shape[0]
        tiny = np.abs(np.triu(R) if triangular else R) < 2.0 ** -900
        if tiny.sum() > (n * (n - 1) // 2 if triangular else 0) and (tiny & _reach(whole)).any():
            # (entries that the squarings may bring back in range)
            return _expm_wide(whole, below)
        R = _keep_sums(R, sums, s)
        if triangular:
            T = A0 if s else A
            d, e = np.diag(T).tolist(), np.diag(T, 1).tolist()
            large = max(d)
            R = np.triu(R)
            _exact_bands(R, d, e, s)
        for i in range(s - 1, -1, -1):
            R = _keep_sums(R @ R, sums, i)
            if triangular:
                # (inf * 0 below the diagonal)
                R = R if large * 2.0 ** -i < 709 else np.triu(R)
                _exact_bands(R, d, e, i)
        if not np.isfinite(R).all():
            return _expm_wide(whole, below)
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
    n = a.shape[-1]
    # (a 1 x 1 matrix: numpy.exp's type, float32 for 16 bit integers)
    single = a.dtype in (np.float32, np.float16, np.complex64) or n == 1 and a.dtype in (np.int16, np.uint16) and a.size > 0
    w = _work(a)
    if n == 0:
        return _back(w, single)
    stack = w.reshape((-1, n, n))
    parts = zip(stack, (np.tril(stack, -1) != 0).any(axis=(1, 2)).tolist(), (np.triu(stack, 1) != 0).any(axis=(1, 2)).tolist(),
                np.isfinite(stack).all(axis=(1, 2)).tolist())
    out = np.array([_expm_one(*p) for p in parts], dtype=w.dtype).reshape(a.shape)
    return _back(out, single)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
