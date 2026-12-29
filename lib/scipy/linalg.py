"""Linear algebra with SciPy 1.18 conventions on Sagebrush's NumPy.

Single precision inputs use double precision work arrays; where that shows
a pivot of lu_factor to be 0 to single precision, it is given back as 0,
with LinAlgWarning, also where SciPy's rounding hides it. Factorizations
can differ from LAPACK in rounding, eigenvalue order and choice of bases.
Overwrite flags permit storage reuse. Banded systems and the eigenvalues of
tridiagonal matrices are computed by a compiled kernel (engine/algo-eigen-banded).
expm is the scaling and squaring method with Pade approximants (N. J. Higham,
SIAM J. Matrix Anal. Appl. 26, 2005; A. H. Al-Mohy and N. J. Higham, ibid.
31, 2009), its degree and scaling chosen as SciPy's
scipy/linalg/src/_matfuncs_expm.c does.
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
from operator import index as _index

# (scipy.linalg.interpolative and scipy.linalg.lapack are files of their own, in the folder beside this one)
__path__ = [__file__[:-len(".py")]]

__all__ = ["LinAlgError", "LinAlgWarning", "eigvals", "eig", "eigh", "eigvalsh", "inv", "solve", "det", "norm",
           "lstsq", "svd", "svdvals", "cholesky", "lu", "lu_factor", "lu_solve", "qr", "expm", "solve_triangular",
           "solve_banded", "solveh_banded", "pinv", "pinvh", "diagsvd", "cho_factor", "cho_solve", "rq", "schur",
           "rsf2csf", "hessenberg", "qz", "ordqz", "logm", "sqrtm", "funm", "sinm", "cosm", "tanm", "null_space", "orth",
           "block_diag", "toeplitz", "circulant", "hankel", "hilbert", "invhilbert", "companion", "dft",
           "matrix_balance", "eigh_tridiagonal", "eigvalsh_tridiagonal", "cholesky_banded", "cho_solve_banded", "ldl",
           "subspace_angles", "polar", "solve_sylvester", "solve_continuous_lyapunov", "solve_discrete_lyapunov",
           "solve_lyapunov", "solve_continuous_are", "solve_discrete_are"]

# scipy.linalg's other public names: listed by dir(), as SciPy's are, but each a miss (the _not_yet module's
# AttributeError, which says it is not in Sagebrush yet), so hasattr() answers False rather than raising
_NOT_YET = ("bandwidth", "cdf2rdf", "clarkson_woodruff_transform", "convolution_matrix", "coshm", "cossin", "eig_banded",
            "eigvals_banded", "expm_cond", "expm_frechet", "fiedler", "fiedler_companion",
            "fractional_matrix_power", "hadamard", "helmert", "invpascal", "ishermitian", "issymmetric",
            "khatri_rao", "leslie", "matmul_toeplitz", "orthogonal_procrustes",
            "pascal", "qr_delete", "qr_insert", "qr_multiply", "qr_update", "signm", "sinhm",
            "solve_circulant", "solve_toeplitz", "tanhm")

# (an argument not given)
_NO_VALUE = object()


class LinAlgWarning(RuntimeWarning):
    """A warning that a linear algebra result may be inaccurate."""


def __getattr__(name):
    if name in ("lapack", "interpolative"):
        # (both are there after `import scipy.linalg`, as in SciPy)
        import importlib
        return importlib.import_module("scipy.linalg." + name)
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


def _lapack_dtype(a, b=None, force_complex=False):
    single = _single(a) if b is None else _single_pair(a, b)
    if force_complex or a.dtype.kind == "c" or (b is not None and b.dtype.kind == "c"):
        return np.complex64 if single else np.complex128
    return np.float32 if single else np.float64


def _batch(func, *args, wrapped=None):
    """Broadcast (array, number of core axes) pairs and stack each result."""
    lead = np.broadcast_shapes(*(x.shape[:-k] for x, k in args))
    if not lead:
        return func(*(x for x, k in args))
    if not all(lead):
        if wrapped:
            raise ValueError("`%s` does not support zero-size batches." % wrapped)
        raise _unsupported("empty batches")
    count = _math.prod(lead)
    arrays = [np.broadcast_to(x, lead + x.shape[-k:]).reshape((count,) + x.shape[-k:]) for x, k in args]
    rows = [func(*(x[i] for x in arrays)) for i in range(count)]

    def collect(items):
        if items[0] is None:
            return None
        if isinstance(items[0], tuple):
            return tuple(collect(col) for col in zip(*items))
        return np.stack(items).reshape(lead + np.shape(items[0]))
    result = collect(rows)
    # SciPy's apply-over-batch decorator collects multiple results in a list.
    return list(result) if wrapped and isinstance(result, tuple) else result


def _adj(a):
    return np.swapaxes(a, -1, -2).conj()


def _dense_solve(a, b, rconds=None, general=False):
    """The solution of a @ x = b. rconds, a list, receives a's reciprocal
    condition number (each one's, for a stack), as a tuple of _condition's
    arguments."""
    if a.ndim > 2 or b.ndim > 2:
        return _batch(lambda m, x: _dense_solve(m, x, rconds, general), (a, 2), (b, min(b.ndim, 2)))
    if b.ndim == 1:
        return _dense_solve(a, b[:, None], rconds, general)[:, 0]
    if a.dtype.kind != "c":
        # (a triangle by substitution, so a zero on its diagonal isn't hidden behind a rounding error)
        m = np.ascontiguousarray(_work(a))
        parts = _work(b) if b.dtype.kind != "c" else np.concatenate([_work(b).real, _work(b).imag], axis=1)
        x, code, _column, _structure, rc = _lu_or_triangle(m, np.ascontiguousarray(parts))
        if code == 2 or code == 3 and _triangle(m) is not None and (np.diag(m) == 0).any():
            raise _singular()
        if rc < 1e-10 and _triangle(m) is None:
            # (it multiplies by a pivot's reciprocal, and 107 * (1 / 107) isn't 1: a rounding error where a singular
            # matrix has a 0. NumPy's solve divides, so near a singular matrix that one decides)
            try:
                x = np.linalg.solve(m, parts)
            except LinAlgError:
                raise _singular() from None
        if code == 3:
            # (an Inf or NaN in a or b)
            if b.dtype.kind == "c":
                return _dense_solve(m.astype(np.complex128), b, rconds, general)
            x = np.linalg.solve(m, _work(b))
            rc = _rcond_real(m) if rconds is not None and np.isfinite(m).all() else _math.nan
        elif b.dtype.kind == "c":
            # (the parts put together, not added: 1j * inf has a NaN in it)
            y = np.empty(b.shape, dtype=np.complex128)
            y.real, y.imag = x[:, :b.shape[1]], x[:, b.shape[1]:]
            x = y
        if rconds is not None:
            rconds.append((m, rc, general))
        return x
    rc = _math.nan
    lower = _triangle(a)
    if lower is not None:
        if (np.diag(a) == 0).any():
            raise _singular()
        t = _work(a)
        if lower and not np.tril(t, -1).any():
            def solve_t(m, y, _lower):
                return y / np.diag(m)[:, None]
        else:
            solve_t = _tri_solve
        x = solve_t(t, b.astype(np.complex128), lower)
        if rconds is not None:
            rc = _rcond(t, lambda y: solve_t(t, y, lower), lambda y: solve_t(_adj(t), y, not lower))
    else:
        f, piv = _lu_packed(a)
        factors = _back(f, _single(a)), piv
        if (np.diag(factors[0]) == 0).any():
            raise _singular()
        x = lu_solve(factors, b, check_finite=False)
        if rconds is not None:
            rc = _rcond(_work(a), lambda y: lu_solve((f, piv), y, check_finite=False),
                        lambda y: lu_solve((f, piv), y, trans=2, check_finite=False))
    if rconds is not None:
        rconds.append((a, rc, general))
    return x


def _lu_or_triangle(m, b):
    """_nplinalg.mldivide without its Cholesky factorization, whose rounding hides that a matrix is singular:
    -m has no positive diagonal, and LU does the same with it as with m"""
    import _nplinalg
    if len(m) > 16 and m[0, 0] > 0 and np.array_equal(m[0], m[:, 0]) and np.array_equal(m, m.T):
        m, b = -m, -b
    return _nplinalg.mldivide(m, b)


def _condition(a, rc, general=False):
    """(a's reciprocal condition number for SciPy's warning, the 1-norm of a's
    inverse), from rc, the reciprocal condition number in the 1-norm. For a
    matrix that isn't solved as a triangle SciPy takes the product of a's
    largest row sum and the inverse's largest column sum."""
    with np.errstate(all="ignore"):
        size = np.abs(a)
        norm = float(size.sum(axis=0).max())
        inverse = _math.inf if not rc or not norm else 1.0 / rc / norm
        t = _triangle(a)
        if rc != rc and t and not np.tril(a, -1).any():
            return 1.0, 0.0     # (a NaN on a diagonal matrix's diagonal: no warning)
        if general or t is None:
            rows = float(size.sum(axis=1).max())
            if 0 < rows < _math.inf and norm < _math.inf:
                rc = min(1.0, rc * (norm / rows)) if rc == rc else rc
    return rc, inverse


def _triangle(a):
    """True for a lower triangular matrix (a diagonal one too), False for an upper one, None for any other"""
    if not np.triu(a, 1).any():
        return True
    return None if np.tril(a, -1).any() else False


def _norm1(a):
    return float(np.abs(a).sum(axis=0).max())


def _ratio(anorm, inverse_norm):
    """1 / (anorm * inverse_norm), at most 1, without the product's overflow"""
    if anorm != anorm or inverse_norm != inverse_norm:
        return _math.nan
    if not anorm or not inverse_norm or anorm == _math.inf:
        return 0.0
    small, large = sorted((anorm, inverse_norm))
    return min(1.0, 1.0 / large / small)


def _rcond(a, solve, solve_adjoint):
    """The reciprocal condition number of a in the 1-norm, that of a's inverse
    estimated from products with it (N. J. Higham, ACM TOMS 14, 1988,
    Algorithm 674, as in LAPACK's dlacn2 and zlacn2)"""
    n = len(a)
    real = a.dtype.kind != "c"

    def sign(x):
        if real:
            return np.where(x >= 0, 1.0, -1.0)
        size = np.abs(x)
        return np.where(size > 0, x / np.where(size > 0, size, 1.0), 1.0)
    with np.errstate(all="ignore"):
        x = solve(np.full((n, 1), 1.0 / n, dtype=a.dtype))
        best = float(np.abs(x).sum())
        if n > 1 and _math.isfinite(best):
            xi, last = sign(x), -1
            for _ in range(4):
                z = np.abs(solve_adjoint(xi))
                j = int(z.argmax())
                if last >= 0 and z[last, 0] == z[j, 0]:
                    break
                e = np.zeros((n, 1), dtype=a.dtype)
                e[j, 0] = 1.0
                x = solve(e)
                size, new = float(np.abs(x).sum()), sign(x)
                same = real and (new == xi).all()
                if size <= best or size != size:
                    break
                best, xi, last = size, new, j
                if same:
                    break
            k = np.arange(n)
            x = solve(((-1.0) ** k * (1.0 + k / (n - 1))).astype(a.dtype).reshape(n, 1))
            best = max(best, 2.0 * float(np.abs(x).sum()) / (3.0 * n))
        return _ratio(_norm1(a), best)


def _rcond_real(a):
    return _lu_or_triangle(a, np.zeros((len(a), 1)))[4]


def _warn_ill_conditioned(rconds, single):
    """SciPy's warning, for the matrices whose reciprocal condition number is below the precision's epsilon (0 in
    single precision if the inverse's norm is past its range). rconds is a list of _condition's arguments."""
    eps = 2.0 ** -23 if single else 2.0 ** -52
    bad = []
    for i, (a, rc, *general) in enumerate(rconds):
        # (the largest row sum is at most n times the largest column sum)
        if single or not rc >= eps * len(a):
            rc, inverse = _condition(a, rc, *general)
            if single and inverse > 3.4028234663852886e38:
                rc = 0.0
            if not rc >= eps:
                bad.append("slice %d has rcond = %s" % (i, float(rc)))
    if bad:
        _warnings.warn("An ill-conditioned matrix detected: %s." % ",".join(bad), LinAlgWarning, stacklevel=3)


def _indefinite_solve(a, b, lower, kind):
    """(x, a's reciprocal condition number) with a @ x = b by the Bunch-Kaufman factorization of a's triangle
    (engine/algo-linear-ldl-bk), as SciPy solves for assume_a "sym" and "her"; LinAlgError for a singular a.  None where LU
    does it instead: many real right-hand sides, for which it is faster, a matrix with NaN, a solution out of range, no
    kernels at hand"""
    n, columns = b.shape
    if a.dtype.kind != "c" and b.dtype.kind != "c" and n >= 250 and 8 * columns > n:
        return None
    try:
        from _packs import linear_ldl_bk as _side
        return _side.solve(a, b, bool(lower), kind == "her")
    except (ImportError, RuntimeError, MemoryError):
        return None


# ---------------------------------------------------------------- eigenvalues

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


@np._quiet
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


# (the largest matrix that LAPACK's dhseqr gives to dlahqr)
_DOUBLE_SHIFT = 75


def _eig_both(a):
    single = _single(a)
    a1 = _work(a)
    if _uneven(a1) and np.isfinite(a1).all():
        w, v = _eig_uneven(a1)
        if a.dtype.kind != "c" and not w.imag.any():
            v = v.real.copy()
        return _back(w, single), _back(v, single)
    w, v = np.linalg.eig(a1)
    w = np.asarray(w).astype(np.complex128)
    v = np.asarray(v)
    if a.dtype.kind != "c" and v.dtype.kind == "c" and not w.imag.any():
        v = v.real.copy()
    return _back(w, single), _back(v, single)


def eigvals(a, b=None, overwrite_a=False, overwrite_b=False, check_finite=True, homogeneous_eigvals=False):
    """The eigenvalues of a square matrix or regular pencil."""
    return eig(a, b, right=False, check_finite=check_finite, homogeneous_eigvals=homogeneous_eigvals)


def _real_diagonal_pair(a, b):
    """A two by two real pencil with nonnegative diagonal B.

    For a real first root, its right vector starts the orthogonal
    reduction Z. Normalizing B Z[:, 0] gives the first column of Q.
    The diagonals of Q.T A Z and Q.T B Z are the homogeneous pairs.
    A zero row of B instead determines the finite invariant line.
    """
    if a.dtype.kind == "c" or b.dtype.kind == "c" or a.shape != (2, 2):
        return None
    if b[1, 0] or b[0, 1] or b[0, 0] < 0 or b[1, 1] < 0:
        return None
    if not b[0, 0] and not b[1, 1]:
        return None
    if not b[0, 0]:
        z = np.eye(2)
        first = a[:, 0]
    else:
        if not b[1, 1]:
            v = np.array([a[1, 1], -a[1, 0]])
        else:
            w, vectors = _eig_both(_dense_solve(b, a))
            if w.imag.any() or w[0] == w[1]:
                return None
            v = vectors[:, 0]
        if not v[0]:
            return None
        v = v * _math.copysign(1., v[0]) / norm(v)
        z = np.array([[v[0], -v[1]], [v[1], v[0]]])
        first = b @ v
    if not norm(first):
        return None
    u = first / norm(first)
    q = np.array([[u[0], -u[1]], [u[1], u[0]]])
    s = q.T @ a @ z
    t = q.T @ b @ z
    alpha = np.diag(s).astype(complex)
    beta = np.diag(t).astype(complex)
    w = np.empty(2, dtype=complex)
    vr, vl = z.copy(), q.copy()
    for i in range(2):
        if not beta[i] and not alpha[i]:
            return None
        x, y = alpha[i].real, beta[i].real
        w[i] = x / y if y else complex(np.inf)
        # The pencil is homogeneous. Normalize the coefficients before
        # forming the shift so products of two large entries cannot overflow.
        size = max(abs(x), abs(y))
        shifted = (y / size) * s - (x / size) * t
        if not shifted[1-i, 1-i]:
            return None
        factor = shifted[0, 1] / shifted[1-i, 1-i]
        if i:
            vr[:, 1] -= factor * z[:, 0]
        else:
            vl[:, 0] -= factor * q[:, 1]
    return w, alpha, beta, vl / norm(vl, axis=0), vr / norm(vr, axis=0)


def _left_vectors(m, w):
    """the left eigenvectors of m for its eigenvalues w"""
    import _nplinalg
    u, vl = _eig_both(_adj(m))
    return vl[:, _nplinalg.pair_spectra(u.astype(np.complex128), w.conj().astype(np.complex128))] if len(w) else vl


def _pencil_by_solve(a, b, left):
    """`_pencil`'s result from the eigenproblem of b^-1 a, and the largest `np.linalg._pencil_error` of its vectors (infinity where b is
    singular or b^-1 a leaves the range of numbers)"""
    try:
        m = _dense_solve(b, a)
        w, vr = _eig_both(m)
        error, vl = np.linalg._pencil_error(a, b, w, vr), None
        if left:
            vl = _dense_solve(_adj(b), _left_vectors(m, w))
            vl /= norm(vl, axis=0)
            error = np.maximum(error, np.linalg._pencil_error(_adj(a), _adj(b), w.conj(), vl))
        return (w, w, np.ones_like(w), vl, vr), error
    except (LinAlgError, ValueError):
        return None, np.inf


def _pencil(a, b, left, right, homogeneous):
    """(w, alpha, beta, left vectors, right vectors) of a pencil, both matrices in double precision.

    By the QZ algorithm (engine/algo-linear-qz), or for a real pencil by the eigenproblem of b^-1 a where its vectors show
    that the result is as good: that is faster for large matrices, in LAPACK's order more often, and needs no kernel."""
    if a.dtype != b.dtype:
        a, b = a.astype(np.complex128), b.astype(np.complex128)
    # (by b^-1 a complex pencils take a thousand times longer, and left vectors ten times)
    solve = not (homogeneous or a.dtype.kind == "c" or left and len(a) > 30)
    found, error = _pencil_by_solve(a, b, left) if solve else (None, np.inf)
    if error <= 4 * len(a) * 2.**-52:
        return found
    try:
        from _packs import linear_qz as qz
        try:
            alpha, beta, w, vl, vr, singular = qz.eig(a, b, left, right)
        except qz.QZError as e:
            if e.code == qz.NO_CONVERGENCE:
                raise LinAlgError("generalized eig algorithm (ggev) did not converge (LAPACK info=%d)" % len(a)) from None
            raise LinAlgError("generalized eigenvalue problem: %s" % e) from None
    except (ImportError, RuntimeError):
        # (the kernel can't be had, without a connection say: b^-1 a's, unless half of the digits are lost)
        if not (solve or homogeneous):
            found, error = _pencil_by_solve(a, b, left)
        if error <= 2.**-26:
            return found
        raise
    if singular:
        import warnings
        warnings.warn("The pencil (a, b) can't be told from a singular one, for which every number is an eigenvalue: the "
                      "eigenvalues returned are arbitrary.", LinAlgWarning, stacklevel=3)
    return w, alpha, beta.astype(np.complex128), vl, vr


def eig(a, b=None, left=False, right=True, overwrite_a=False, overwrite_b=False, check_finite=True,
        homogeneous_eigvals=False):
    """Eigenvalues and optional normalized left and right eigenvectors."""
    original = a
    a = _validated(a, check_finite)
    if a.ndim < 2 or a.shape[-1] != a.shape[-2]:
        # SciPy formats its diagnostic with the original argument's shape.
        if not hasattr(original, "shape"):
            raise AttributeError("'%s' object has no attribute 'shape'" % type(original).__name__)
        raise ValueError("Expected a square matrix or a batch of square matrices. Got a.shape = %s" % (a.shape,))
    args = [(a, 2)]
    if b is not None:
        b = _validated(b, check_finite)
        _square_or_raise(b, "expected square matrix")
        if a.shape[-2:] != b.shape[-2:]:
            raise ValueError("a and b must have the same shape")
        args.append((b, 2))
    if any(x.ndim > 2 for x, k in args):
        lead = np.broadcast_shapes(*(x.shape[:-2] for x, k in args))
        if not all(lead):
            dt = _lapack_dtype(a, b)
            n = a.shape[-1]
            w = np.empty(lead + ((2, n) if homogeneous_eigvals else (n,)),
                         dtype=_lapack_dtype(a, b, force_complex=True))
            vectors = [np.empty(lead + (n, n), dtype=dt) for flag in (left, right) if flag]
            return (w, *vectors) if vectors else w
        return _batch(lambda *xs: eig(*xs, left=left, right=right, check_finite=False,
                                      homogeneous_eigvals=homogeneous_eigvals), *args)
    single = _single(a) and (b is None or _single(b)) or b is not None and _single_pair(a, b)
    m = _work(a)
    diagonal = b is not None and not (m - np.diag(np.diag(m))).any() and not (b - np.diag(np.diag(b))).any()
    pair = _real_diagonal_pair(m, _work(b)) if b is not None and not diagonal else None
    if pair is not None:
        w, alpha, beta, vl, vr = pair
    elif diagonal:
        alpha = np.diag(m).astype(complex)
        beta = np.diag(b).astype(complex)
        vr = np.eye(len(m), dtype=np.result_type(m, b))
        vl = vr.copy()
        for i in range(len(m)):
            if beta[i]:
                phase = beta[i].conjugate() / abs(beta[i])
                alpha[i] *= phase
                beta[i] = abs(beta[i])
                vr[i, i] = phase if vr.dtype.kind == "c" else phase.real
        with np.errstate(divide="ignore", invalid="ignore"):
            w = alpha / beta
        for i in range(len(m)):
            if beta[i] == 0:
                w[i] = complex(np.inf) if alpha[i] else complex(np.nan)
    elif b is not None and not (homogeneous_eigvals and b[0, 0] and np.array_equal(b, b[0, 0] * np.eye(len(b)))):
        w, alpha, beta, vl, vr = _pencil(m, _work(b), left, right, homogeneous_eigvals)
    else:
        if b is not None:
            m = _dense_solve(_work(b), m)
        w, vr = _eig_both(m)
        alpha, beta = w, np.ones_like(w)
        if b is not None:
            beta *= abs(b[0, 0])
            alpha = w * beta
        if left:
            vl = _left_vectors(m, w)
            if b is not None:
                vl = _dense_solve(_adj(_work(b)), vl)
                vl /= norm(vl, axis=0)
            elif m.dtype.kind != "c" and 0 < len(w) <= _DOUBLE_SHIFT:
                # Orient each real eigenvector along the corresponding
                # Schur vector. In a conjugate pair use the larger component.
                t, z = schur(m)
                for i in range(len(w)):
                    if w[i].imag == 0:
                        if (z[:, i] @ vl[:, i]).real < 0:
                            vl[:, i] *= -1
                    elif w[i].imag > 0 and i+1 < len(w):
                        if abs(t[i+1, i]) >= abs(t[i, i+1]) and t[i+1, i] > 0:
                            vl[:, i:i+2] *= -1
    out = [_back(np.stack((alpha, beta)) if homogeneous_eigvals else w, single)]
    if left:
        out.append(_back(vl, single))
    if right:
        out.append(_back(vr, single))
    return tuple(out) if len(out) > 1 else out[0]


def _symmetric_pair(a, b, c):
    """The plane rotation of a real symmetric two-by-two block (LAEV2).

    Form the larger component first to avoid cancellation. LAEV2 reports
    the root of larger magnitude first, eigh uses ascending order.
    """
    scale = max(abs(a), abs(b), abs(c))
    if scale:
        a, b, c = a / scale, b / scale, c / scale
    d = a - c
    t = 2 * b
    # LAEV2 branches on d >= 0, which includes negative zero.
    r = _math.hypot(d, t)
    u = d + r if d >= 0 else d - r
    if abs(u) > abs(t):
        x, y = -t / u, 1.
    elif t:
        x, y = 1., -u / t
    else:
        x, y = 1., 0.
    if (a+c >= 0) == (d >= 0):
        x, y = -y, x
    v = np.array([[x, -y], [y, x]]) / _math.hypot(x, y)
    return v[:, ::-1] if a+c >= 0 else v


def _kernel(name, size, least, *args):
    """a function of the dense eigenproblems' kernel for a matrix of order `size`; None where the code here is sooner done
    than the kernel is loaded (`least`: fixed, so that a matrix has one result), or where it can't be (without a connection)"""
    if size < least:
        return None
    try:
        import _packs.eigen_eig_dense as kernels
        return getattr(kernels, name)(*args)
    except (ImportError, RuntimeError):
        return None


def _eigh_complex(a, vectors=True):
    """eigh of the full Hermitian matrix a, from its Schur form if it is small"""
    got = _kernel("eigh", len(a), 10, a, False, vectors)
    if got:
        return got if vectors else (*got, None)
    t, v = schur(a)
    ix = np.argsort(np.diag(t).real)
    return np.diag(t).real[ix], v[:, ix]


def _graded(a):
    """whether the triangle a of a symmetric matrix has rows, or entries, of very different sizes"""
    if not a.size or not np.isfinite(a).all():
        return False
    x = np.abs(a)
    rows = np.maximum(x.max(axis=-1), x.max(axis=-2))
    return bool(((rows < rows.max() * 2.0 ** -20) & (rows > 0)).any()) or _uneven(a)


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
        wb, vb = _eigh_complex(b) if b.dtype.kind == "c" else _jacobi(b) if len(idx) <= 24 else np.linalg.eigh(b)
        for c, x in enumerate(_times_power2(wb, k).tolist()):
            w[idx[c]] = x
        v[np.ix_(idx, idx)] = vb
    order = sorted(range(n), key=lambda i: w[i])
    return np.array([w[i] for i in order]), v[:, order]


def eigh(a, b=None, *, lower=True, eigvals_only=False, overwrite_a=False, overwrite_b=False, type=1,
         check_finite=True, subset_by_index=None, subset_by_value=None, driver=None):
    """Hermitian eigenproblem, optionally reduced by a Cholesky factor of b."""
    a = _validated(a, check_finite)
    _square_or_raise(a, 'expected square "a" matrix')
    args = [(a, 2)]
    if b is not None:
        b = _validated(b, check_finite)
        _square_or_raise(b, 'expected square "b" matrix')
        if b.shape[-2:] != a.shape[-2:]:
            raise ValueError("wrong b dimensions %s, should be %s" % (b.shape, a.shape))
        if type not in (1, 2, 3):
            raise ValueError('"type" keyword only accepts 1, 2, and 3.')
        args.append((b, 2))
    if any(x.ndim > 2 for x, k in args):
        return _batch(lambda *xs: eigh(*xs, lower=lower, eigvals_only=eigvals_only, type=type, check_finite=False,
                                       subset_by_index=subset_by_index, subset_by_value=subset_by_value, driver=driver),
                      *args, wrapped="eigh")
    if driver not in (None, "ev", "evd", "evr", "evx", "gv", "gvd", "gvx"):
        raise ValueError('"%s" is unknown. Possible values are "None", "ev", "evd", "evr", "evx", "gv", "gvd", "gvx".' % driver)
    if driver and driver.startswith("g") and b is None:
        raise ValueError("%s requires input b array to be supplied for generalized eigenvalue problems." % driver)
    if driver and driver.startswith("e") and b is not None:
        raise ValueError('"%s" does not accept input b array for standard eigenvalue problems.' % driver)
    n = len(a)
    if subset_by_index is not None and subset_by_value is not None:
        raise ValueError("Either index or value subset can be requested.")
    if subset_by_index is not None:
        lo, hi = map(int, subset_by_index)
        if not 0 <= lo <= hi < n:
            raise ValueError("Requested eigenvalue indices are not valid. Valid range is [0, %d] and start <= end, "
                             "but start=%d, end=%d is given" % (n-1, lo, hi))
    if subset_by_value is not None:
        lo, hi = subset_by_value
        if not lo < hi:
            raise ValueError("Requested eigenvalue bounds are not valid. Valid range is (-inf, inf) and low < high, "
                             "but low=%s, high=%s is given" % (lo, hi))
    if (subset_by_index is not None or subset_by_value is not None) and driver in ("ev", "evd", "gv", "gvd"):
        raise ValueError('"%s" cannot compute subsets of eigenvalues' % driver)
    single = _single(a) if b is None else _single_pair(a, b)
    m = _work(a)
    if b is not None:
        l = _work(b) if lower else _adj(_work(b))
        try:
            l = _chol(l)
        except LinAlgError:
            raise LinAlgError("The leading minor of order %d of B is not positive definite. The factorization of B "
                              "could not be completed and no eigenvalues or eigenvectors were computed." % _posdef_info(l)) from None
        m = _structured(m, "her", lower)
        if type == 1:
            tmp = solve_triangular(l, m, lower=True)
            m = _adj(solve_triangular(l, _adj(tmp), lower=True))
        else:
            m = _adj(l) @ m @ l
    if m.dtype.kind == "c":
        # (LAPACK doesn't look at the diagonal's imaginary parts)
        m[range(n), range(n)] = np.diag(m).real
    graded = np.tril(m) if lower else np.triu(m)
    if b is None and _graded(graded):
        w, v = _eigh_uneven(graded, lower)
    elif m.dtype.kind == "c":
        w, v = _eigh_complex(_structured(m, "her", lower), not eigvals_only)
    else:
        w, v = np.linalg.eigh(m, UPLO="L" if lower else "U")
        if n == 2 and not eigvals_only and subset_by_value is None and subset_by_index is None:
            off = m[1, 0] if lower else m[0, 1]
            if off or (b is None and driver in (None, "evr")):
                v = _symmetric_pair(float(m[0, 0]), float(off), float(m[1, 1]))
    if subset_by_index is not None:
        w, v = w[lo:hi+1], v[:, lo:hi+1] if v is not None else v
    if subset_by_value is not None:
        keep = (w > lo) & (w <= hi)
        w, v = w[keep], v[:, keep] if v is not None else v
    if eigvals_only:
        return _back(w, single)
    if b is not None:
        v = l @ v if type == 3 else solve_triangular(l, v, trans=2, lower=True)
    return _back(w, single), _back(v, single)


def eigvalsh(a, b=None, *, lower=True, overwrite_a=False, overwrite_b=False, type=1, check_finite=True,
             subset_by_index=None, subset_by_value=None, driver=None):
    """Ascending eigenvalues of the Hermitian problem."""
    return eigh(a, b, lower=lower, type=type, check_finite=check_finite, subset_by_index=subset_by_index,
                subset_by_value=subset_by_value, driver=driver, eigvals_only=True)


# ---------------------------------------------------------------- inverse, solve, determinant

def inv(a, overwrite_a=False, check_finite=True, *, assume_a=None, lower=False):
    """The inverse of the square matrix a; LinAlgError if a is singular."""
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("Expected at least ndim=2, got a1.ndim=%d" % a.ndim)
    if a.shape[-1] != a.shape[-2]:
        raise ValueError("Expected square matrix, got a1.shape=%s" % (a.shape,))
    if assume_a is not None and (assume_a not in _STRUCTURES or assume_a in ("tridiagonal", "banded")):
        raise KeyError(assume_a)
    if not a.size:
        return np.empty(a.shape, dtype=_lapack_dtype(a))
    kind = _STRUCTURES.get(assume_a)
    m = _structured(a, assume_a, lower)
    try:
        found = (_indefinite_solve(a, np.eye(len(a)), lower, kind)
                 if kind in ("sym", "her") and a.ndim == 2 and a.dtype.kind == "c" else None)
        r = found[0] if found else _batch(_inverse, (m, 2))
    except LinAlgError:
        raise _singular() from None
    # (the inverse is here, so its norm needs no estimate)
    pairs = [(m, r)] if m.ndim == 2 else zip(m.reshape((-1,) + m.shape[-2:]), r.reshape((-1,) + r.shape[-2:]))
    with np.errstate(all="ignore"):
        rconds = [(x, _ratio(_norm1(_work(x)), _norm1(y)), kind == "gen") for x, y in pairs]
    _warn_ill_conditioned(rconds, _single(a))
    if assume_a == "diagonal":
        # SciPy inverts only the diagonal in the input copy.
        r += np.triu(a, 1) + np.tril(a, -1)
    r = _back(r, _single(a))
    return _reuse(a, r, overwrite_a)


def _silent_inv(a):
    """inv of one matrix without its warning (for scipy.sparse.linalg)"""
    a = _validated(a)
    return _back(_inverse(a), _single(a)) if a.size else np.empty(a.shape, dtype=_lapack_dtype(a))


def _inverse(m):
    # (a triangle by substitution: its zeros stay zeros, and a zero on its diagonal isn't hidden)
    if m.dtype.kind == "c" or not (m[0, 1:].any() and m[1:, 0].any()) and _triangle(m) is not None:
        return _dense_solve(m, np.eye(len(m)))
    return np.linalg.inv(_work(m))


def _reuse(a, result, overwrite, allow_c=False):
    """A LAPACK output can replace a writable input of matching layout."""
    if (overwrite and a.shape == result.shape and a.dtype == result.dtype and a.flags.writeable
            and (a.flags.f_contiguous or (allow_c and a.flags.c_contiguous))):
        a[...] = result
        return a
    return result


_STRUCTURES = {"general": "gen", "gen": "gen", "symmetric": "sym", "sym": "sym", "hermitian": "her", "her": "her",
               "positive definite": "pos", "pos": "pos", "diagonal": "diagonal", "upper triangular": "upper",
               "lower triangular": "lower", "tridiagonal": "tri", "banded": "gen"}


def _structured(a, assume_a, lower):
    """a as the full matrix assume_a says it is, from the part of it that is
    read: one triangle for sym, her and pos (lower's), the triangle itself
    for a triangular one, the diagonal for diagonal"""
    if assume_a is None:
        return a
    if assume_a not in _STRUCTURES:
        raise ValueError("%s is not a recognized matrix structure" % (assume_a,))
    kind = _STRUCTURES[assume_a]
    if kind == "gen":
        return a
    if not a.size:
        return a
    if a.ndim > 2:
        return _batch(lambda m: _structured(m, assume_a, lower), (a, 2))
    if kind == "tri":
        return np.tril(np.triu(a, -1), 1)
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
            _chol(_work(full))
        except LinAlgError:
            raise _singular() from None
    return full


def solve(a, b, lower=False, overwrite_a=False, overwrite_b=False, check_finite=True, assume_a=None,
          transposed=False):
    """The solution x of a @ x = b for the square matrix a (b a vector or a
    matrix of right-hand sides); LinAlgError if a is singular, LinAlgWarning
    if it is nearly so (its reciprocal condition number below epsilon)."""
    rconds = []
    x = _solve(a, b, lower, overwrite_a, overwrite_b, check_finite, assume_a, transposed, rconds)
    _warn_ill_conditioned(rconds, _single_pair(np.asarray(a), np.asarray(b)))
    return x


def _solve(a, b, lower=False, overwrite_a=False, overwrite_b=False, check_finite=True, assume_a=None,
           transposed=False, rconds=None):
    a1 = _validated(a, check_finite)
    b1 = _validated(b, check_finite)
    a1 = a1.reshape((1,) * (2 - a1.ndim) + a1.shape) if a1.ndim < 2 else a1
    if a1.shape[-1] != a1.shape[-2]:
        raise ValueError("Expected square matrix, got a1.shape=%s" % (a1.shape,))
    if b1.ndim == 0:
        b1 = b1.reshape(1)
    b2 = b1.reshape(-1, 1) if b1.ndim < 2 else b1
    # (a single number a divides a b of any length)
    if b2.shape[-2] != a1.shape[-1] and a1.shape[-1] == 1 and b1.ndim == 1:
        b2 = b1.reshape(1, -1)
    if b2.shape[-2] != a1.shape[-1] and a1.size != 1:
        raise ValueError("incompatible shapes: a1.shape=%s and b1.shape=%s" % (a1.shape, b2.shape))
    single = _single_pair(a1, b1)
    if transposed and "c" in (a1.dtype.kind, b1.dtype.kind):
        raise NotImplementedError("scipy.linalg.solve can currently not solve a^T x = b or a^H x = b for complex matrices.")
    if a1.shape[-1] == 0 or not b2.size or not a1.size or a1.size == 1:
        # (nothing to solve, or a division: whatever the structure, but its name is checked)
        if assume_a is not None and assume_a not in _STRUCTURES:
            raise ValueError("%s is not a recognized matrix structure" % (assume_a,))
        if a1.size == 1 and b1.size:
            if a1.item() == 0:
                raise LinAlgError("A singular matrix detected.")
            x = _work(b2) / _work(a1)
            if b1.ndim < 2:
                x = x.reshape(x.shape[:-2] + (b1.size,))
            return _reuse(b1, _back(x, single), overwrite_b)
        lead = np.broadcast_shapes(a1.shape[:-2], b2.shape[:-2])
        return np.empty(lead + (b1.shape if b1.ndim < 2 else b2.shape[-2:]), dtype=_lapack_dtype(a1, b1))
    if _STRUCTURES.get(assume_a) in ("sym", "her") and a1.ndim == b2.ndim == 2:
        # (transposed: the same system, as both are real then)
        try:
            found = _indefinite_solve(a1, b2, lower, _STRUCTURES[assume_a])
        except LinAlgError:
            raise _singular() from None
        if found:
            x, rc = found
            if rconds is not None:
                rconds.append((_structured(a1, assume_a, lower), rc))
            return _reuse(b1, _back(x.reshape(-1) if b1.ndim < 2 else x, single), overwrite_b)
    m = _structured(a1, assume_a, lower)
    if m.dtype.kind == "c" and not single:
        # (a complex64 matrix beside a float64 right-hand side: a system in double precision)
        m = _work(m)
    if transposed:
        m = np.swapaxes(m, -1, -2)
    # When the input is usable as LAPACK workspace, solve from the
    # factors stored there. Diagonal and triangular solves leave a intact.
    kind = None
    if (overwrite_a and a1.ndim == b2.ndim == 2 and not np.shares_memory(a1, b2) and a1.flags.f_contiguous
            and a1.flags.writeable and a1.dtype == _lapack_dtype(a1, b1)):
        kind = _STRUCTURES.get(assume_a)
        if kind is None and np.tril(a1, -1).any() and np.triu(a1, 1).any():
            kind = "pos" if np.array_equal(a1, _adj(a1)) else "gen"
    if kind in ("gen", "pos"):
        original = np.ascontiguousarray(_work(m))
    try:
        if kind == "gen":
            f, piv = _lu_packed(a1)
            factors = _reuse(a1, _back(f, _single(a1)), True), piv
            if (np.diag(factors[0]) == 0).any():
                raise _singular()
            x = lu_solve(factors, b2, trans=int(transposed), check_finite=False)
            if original.dtype.kind == "c":
                rc = _rcond(original, lambda y: lu_solve((f, piv), y, check_finite=False),
                            lambda y: lu_solve((f, piv), y, trans=2, check_finite=False))
            else:
                rc = _rcond_real(original)
            if rconds is not None:
                rconds.append((original, rc, True))
        elif kind == "pos":
            try:
                factors = cho_factor(a1, lower, overwrite_a=True, check_finite=False)
            except LinAlgError:
                # An automatically detected Hermitian matrix may be indefinite.
                x = _dense_solve(m, b2, rconds)
            else:
                x = cho_solve(factors, b2, check_finite=False)
                rc = (_rcond_real(original) if original.dtype.kind != "c" else
                      _rcond(original, *[lambda y: cho_solve(factors, y, check_finite=False)] * 2))
                if not rc:
                    raise _singular()
                if rconds is not None:
                    rconds.append((original, rc))
        else:
            general = _STRUCTURES.get(assume_a) == "gen"
            x = _dense_solve(m, b2, None if transposed else rconds, general)
            if transposed and rconds is not None:
                # (the condition number is a's, not its transpose's)
                for t in _work(np.swapaxes(m, -1, -2)).reshape((-1,) + m.shape[-2:]):
                    rconds.append((t, _rcond_real(np.ascontiguousarray(t)), general))
        if b1.ndim < 2:
            x = x.reshape(x.shape[:-2] + (b1.size,))
    except LinAlgError:
        raise _singular() from None
    return _reuse(b1, _back(x, single), overwrite_b)


def solve_triangular(a, b, trans=0, lower=False, unit_diagonal=False, overwrite_b=False, check_finite=True):
    """Solve a triangular system, optionally transposed or conjugate transposed."""
    a, b = _validated(a, check_finite), _validated(b, check_finite)
    _square_or_raise(a, "expected square matrix")
    if a.ndim > 2 or b.ndim > 2:
        return _batch(lambda t, x: solve_triangular(t, x, trans, lower, unit_diagonal, check_finite=False),
                      (a, 2), (b, min(b.ndim, 2)), wrapped="solve_triangular")
    if a.shape[0] != b.shape[0]:
        raise ValueError("shapes of a %s and b %s are incompatible" % (a.shape, b.shape))
    t = _work(a)
    if unit_diagonal:
        for i in range(len(t)):
            t[i, i] = 1
    else:
        for i in range(len(t)):
            if t[i, i] == 0:
                raise LinAlgError("singular matrix: resolution failed at diagonal %d" % i)
    if trans not in (0, "N"):
        t = t.T.conj() if trans in (2, "C") else t.T
        lower = not lower
    x = b.astype(np.result_type(t.dtype, b.dtype))
    single = _single(a) and _single(b) or _single_pair(a, b)
    return _reuse(b, _back(_tri_solve(t, x, lower), single), overwrite_b)


def _banded(ab, b, bands, lower, check_finite, overwrite_b=False):
    ab, b = _validated(ab, check_finite), _validated(b, check_finite)
    if ab.ndim > 2 or b.ndim > 2:
        return _batch(lambda a, x: _banded(a, x, bands, lower, False), (ab, 2), (b, min(b.ndim, 2)),
                      wrapped="_solve_banded" if bands is not None else "solveh_banded")
    ab = np.atleast_2d(ab)
    rows, n = ab.shape
    if not b.ndim or n != b.shape[0]:
        raise ValueError("shapes of ab and b are not compatible.")
    if bands is None:
        if n == 1 and rows == 2:
            raise ValueError("unexpected array size: new_size=1, got array with arr_size=0\n")
        if not rows and n:
            raise ValueError("illegal value in 3th argument of internal pbsv")
        l, u = (rows - 1, 0) if lower else (0, rows - 1)
    else:
        l, u = bands
        if l + u + 1 != rows:
            raise ValueError("invalid values for the number of lower and upper diagonals: "
                             "l+u+1 (%d) does not equal ab.shape[0] (%d)" % (l + u + 1, rows))
        if min(l, u) < 0:
            raise ValueError("negative bandwidth")
        bands = l, u = (1, 1) if l == u == 1 else (_index(l), _index(u))
    x = _by_kernel(ab, b, bands, lower, n)
    if x is not None:
        return _reuse(b, _back(x, _single_pair(ab, b)), overwrite_b)
    a = np.zeros((n, n), dtype=ab.dtype)
    for j in range(n):
        start, stop = max(j - u, 0), min(j + l + 1, n)
        a[start:stop, j] = ab[start + u - j:stop + u - j, j]
    if bands is None:
        try:
            f = cho_factor(a, lower, check_finite=False)
        except LinAlgError:
            raise LinAlgError("%dth leading minor not positive definite" %
                              _posdef_info(_work(a if lower else _adj(a)))) from None
        return cho_solve(f, b, overwrite_b=overwrite_b, check_finite=False)
    try:
        # (without the warning: SciPy's banded solver doesn't look at the condition number)
        return _solve(a, b, overwrite_b=overwrite_b, check_finite=False)
    except LinAlgError:
        raise LinAlgError("singular matrix") from None


def _by_kernel(ab, b, bands, lower, n):
    """the solution of a banded system by its kernel, or None: for small systems, which take a few ms as full matrices
    (the kernel's first call takes some 150), where the kernel can't be had, and for NaN, infinities and results too large
    for a double, which it leaves to the full matrix"""
    if n < 100 or not b.size:
        return None
    try:
        from _packs import eigen_banded as _side
    except ImportError:
        return None
    try:
        return _side.solve_definite(ab, b, lower) if bands is None else _side.solve(ab, b, *bands)
    except _side.Unsuitable:
        return None
    except LinAlgError as e:
        k = e.args[0]
        raise LinAlgError("%dth leading minor not positive definite" % k if type(k) is int else k) from None


def solve_banded(l_and_u, ab, b, overwrite_ab=False, overwrite_b=False, check_finite=True):
    """Solve with ab[u + i - j, j] storing a[i, j]."""
    return _banded(ab, b, l_and_u, False, check_finite, overwrite_b)


def solveh_banded(ab, b, overwrite_ab=False, overwrite_b=False, lower=False, check_finite=True):
    """Solve a positive definite Hermitian system given one band triangle."""
    return _banded(ab, b, None, lower, check_finite, overwrite_b)


def cholesky_banded(ab, overwrite_ab=False, lower=False, check_finite=True):
    """The Cholesky factor of a positive definite Hermitian band matrix, given one band triangle, in the same places."""
    ab = _validated(ab, check_finite)
    if ab.ndim > 2:
        return _batch(lambda a: cholesky_banded(a, lower=lower, check_finite=False), (ab, 2), wrapped="cholesky_banded")
    a = ab if ab.ndim == 2 else ab.reshape(-1, 1)
    if not a.size:
        return np.empty(ab.shape, _lapack_dtype(ab))
    from _packs import eigen_banded as _side
    try:
        c = _side.cholesky(a, lower)
    except _side.Unsuitable:
        raise ValueError("array must not contain infs or NaNs") from None
    except LinAlgError as e:
        raise LinAlgError("%d-th leading minor not positive definite" % e.args[0]) from None
    return _reuse(ab, _back(c, _single(ab)).reshape(ab.shape), overwrite_ab)


def cho_solve_banded(cb_and_lower, b, overwrite_b=False, check_finite=True):
    """Solve a @ x = b given cholesky_banded's factor of a and its `lower`."""
    cb, lower = cb_and_lower
    cb, b = _validated(cb, check_finite), _validated(b, check_finite)
    if cb.ndim > 2 or b.ndim > 2:
        return _batch(lambda c, x: cho_solve_banded((c, lower), x, check_finite=False), (np.atleast_2d(cb), 2),
                      (b, min(b.ndim, 2)), wrapped="_cho_solve_banded")
    cb = np.atleast_2d(cb)
    if not b.ndim or cb.shape[-1] != b.shape[0]:
        raise ValueError("shapes of cb and b are not compatible.")
    if not b.size:
        return np.empty(b.shape, _lapack_dtype(cb, b))
    if not len(cb):
        raise ValueError("illegal value in 3th argument of internal pbtrs")
    from _packs import eigen_banded as _side
    return _reuse(b, _back(_side.cho_solve(cb, b, lower), _single_pair(cb, b)), overwrite_b)


def _chol(a, upper=False):
    if a.dtype.kind != "c":
        return np.linalg.cholesky(a, upper=upper)
    if not a.size:
        return a.copy()
    if a.ndim > 2:
        return _batch(lambda x: _chol(x, upper), (a, 2))
    if upper:
        return _adj(_chol(_adj(a)))
    f = np.zeros_like(a)
    for i in range(len(a)):
        d = float(a[i, i].real) - float(np.sum(abs(f[i, :i]) ** 2))
        if d <= 0:
            raise LinAlgError("Matrix is not positive definite")
        f[i, i] = _math.sqrt(d)
        f[i+1:, i] = (a[i+1:, i] - f[i+1:, :i] @ f[i, :i].conj()) / f[i, i]
    return f


def cho_factor(a, lower=False, overwrite_a=False, check_finite=True):
    """Return the Cholesky factor and the triangle flag used by cho_solve."""
    original = a
    a = _validated(a, check_finite)
    c = cholesky(a, lower, check_finite=False)
    if not hasattr(original, "shape"):
        raise AttributeError("'%s' object has no attribute 'shape'" % type(original).__name__)
    if overwrite_a and a.dtype == c.dtype:
        c += np.triu(a, 1) if lower else np.tril(a, -1)
        c = _reuse(a, c, overwrite_a, allow_c=True)
    return c, np.full(c.shape[:-2], lower, dtype=bool)


def cho_solve(c_and_lower, b, overwrite_b=False, check_finite=True):
    """Solve with a packed upper or lower Cholesky factor."""
    c, lower = c_and_lower
    c, b = _validated(c, check_finite), _validated(b, check_finite)
    _square_or_raise(c, "The factored matrix c is not square.")
    if c.ndim > 2 or b.ndim > 2:
        return _batch(lambda t, x, flag: cho_solve((t, bool(flag[0])), x, check_finite=False),
                      (c, 2), (b, min(b.ndim, 2)), (np.asarray(lower)[..., None], 1), wrapped="cho_solve")
    if b.shape[:1] != c.shape[:1]:
        raise ValueError("incompatible dimensions (%s and %s)" % (c.shape, b.shape))
    l = c if lower else _adj(c)
    # A supplied factor is trusted, even when singular (potrs).
    y = _tri_solve(l, b.astype(np.result_type(_work(c), b)), True)
    return _reuse(b, _back(_tri_solve(_adj(l), y, False), _single_pair(c, b)), overwrite_b)


def ldl(A, lower=True, hermitian=True, overwrite_a=False, check_finite=True):
    """The factorization a = lu @ d @ lu.conj().T of a symmetric or Hermitian matrix, or, for a complex one with
    hermitian=False, a = lu @ d @ lu.T, as (lu, d, perm): lu[perm] is unit lower (upper) triangular, d has blocks of 1 x 1
    and 2 x 2 on its diagonal.  Only the triangle that lower says is read.  LinAlgError where SciPy has inf or nan in the
    factors: an entry beyond the largest number."""
    a = _validated(A, check_finite)
    a = a.reshape((1,) * (2 - a.ndim) + a.shape)
    if a.ndim > 2:
        return _batch(lambda m: ldl(m, lower, hermitian, check_finite=False), (a, 2), wrapped="ldl")
    if a.shape[0] != a.shape[1]:
        raise ValueError('The input array "a" should be square.')
    if a.size == 0:
        return np.empty_like(a), np.empty_like(a), np.array([], dtype=int)
    if lower is not None and lower not in (0, 1):
        raise ValueError("lower must be True or False, not %r" % (lower,))
    if a.dtype.kind == "c" and hermitian and np.diag(a).imag.any():
        _warnings.warn("scipy.linalg.ldl():\nThe imaginary parts of the diagonalare ignored. Use \"hermitian=False\" for "
                       "factorization ofcomplex symmetric arrays.", np.exceptions.ComplexWarning, stacklevel=2)
    from _packs import linear_ldl_bk as _side
    return _side.ldl(_work(a), bool(lower), bool(hermitian), _single(a))


def det(a, overwrite_a=False, check_finite=True):
    """The determinant of the square matrix a (an array of them for a stack)."""
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("The input array must be at least two-dimensional.")
    if a.shape[-1] != a.shape[-2]:
        raise ValueError("Last 2 dimensions of the array must be square but received shape %s." % (a.shape,))
    if not a.size:
        r = np.ones(a.shape[:-2], dtype=np.complex128 if a.dtype.kind == "c" else np.float64)
        return r[()]
    if a.dtype.kind == "c":
        def complex_det(x):
            f, perm = _lu_one(_work(x))
            swaps = sum(i > j for k, i in enumerate(perm) for j in perm[k+1:])
            return np.prod(np.diag(f)) * (-1)**swaps
        return _batch(complex_det, (a, 2))
    # (as SciPy's: the product of U's diagonal from the LU factorization, in order, and the permutation's sign;
    # numpy.linalg.det's own product rounds otherwise, det([[2, 0], [0, 4]]) not 8.0)
    import _nplinalg
    n = a.shape[-1]
    stack = _work(a).reshape((-1, n, n))
    out = []
    for i in range(stack.shape[0]):
        d, _perm, sign, info, _blocked = _nplinalg.lu_factors(np.ascontiguousarray(stack[i]), False, False, False, True)
        if info == -1:
            # (an Inf or NaN)
            out.append(_det_not_finite(stack[i]))
            continue
        r = 1.0
        for v in np.asarray(d).tolist():
            r *= v
        # (a zero determinant is +0.0, as SciPy's, whatever the signs of the product)
        out.append(r * sign + 0.0)
    return np.array(out, dtype=np.float64).reshape(a.shape[:-2])[()]


def _det_not_finite(a):
    """The determinant of a real matrix with an Inf or NaN, by the elimination that SciPy's LAPACK does: no step
    skipped, 0 for a pivot that is 0, and the multipliers of an infinite pivot 0"""
    a, r, singular = a.copy(), 1.0, False
    with np.errstate(all="ignore"):
        for i in range(len(a)):
            column = np.abs(a[i:, i])
            j = 0
            for k, v in enumerate(column.tolist()):
                # (a NaN is taken only from the first place)
                if v > column[j]:
                    j = k
            if j:
                a[[i, i + j]] = a[[i + j, i]]
                r = -r
            pivot = float(a[i, i])
            r *= pivot
            if pivot == 0:
                singular = True
                multipliers = a[i+1:, i]
            else:
                multipliers = np.zeros(len(a) - i - 1) if _math.isinf(pivot) else a[i+1:, i] / pivot
            a[i+1:, i+1:] -= np.outer(multipliers, a[i, i+1:])
    return 0.0 if singular else r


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
        # (a strided matrix goes to NumPy's norm, which keeps a's precision)
        if a.ndim == 2 and ord in (1, np.inf) and (a.flags.c_contiguous or a.flags.f_contiguous):
            return float(np.linalg.norm(a, ord))
        if a.ndim == 2 and ord in (None, "fro"):
            # (SciPy's squares overflow or underflow here: inf, 0 or a few right digits)
            top, e = float(np.abs(a).max()), 50 if a.dtype.char in "fF" else 460
            if 0 < top < _math.inf and not 2.0 ** -e < top < 2.0 ** e:
                return np.float64(_norm2(a)).astype(a.real.dtype)
    return np.linalg.norm(a, ord=ord, axis=axis, keepdims=keepdims)


# ---------------------------------------------------------------- least squares, SVD

def _qr_rank(r, rcond):
    # Incremental condition estimation. Restrict each growing block of R
    # to the preceding estimated extreme left singular vector and the new
    # coordinate, as in LAIC1. This only needs two small SVDs per column.
    if r[0, 0] == 0:
        return 0
    estimates = [abs(r[0, 0])] * 2
    vectors = [np.ones(1, dtype=r.dtype)] * 2
    for j in range(1, min(r.shape)):
        for i in (0, 1):
            x = vectors[i]
            cross = x.conj() @ r[:j, j]
            block = np.array([[estimates[i], cross], [0, r[j, j]]])
            u, s, vh = svd(block)
            estimates[i] = s[i]
            vectors[i] = np.concatenate((u[0, i] * x, u[1:, i]))
        if not estimates[1] or estimates[1] < rcond * estimates[0]:
            return j
    return min(r.shape)


def _gelsy(a, b, rcond):
    """(x, rank) for matrices a and b: what `lstsq` does with small ones, and without the kernel's files"""
    # Rank-revealing QR followed by the minimum-norm solution of the
    # retained rows. Estimate conditioning on the leading triangular blocks.
    q, r, p = qr(a, mode="economic", pivoting=True)
    rank = _qr_rank(r, rcond)
    target = _adj(q[:, :rank]) @ b
    if rank == a.shape[1]:
        # (as in LAPACK: no second factorization, whose rounding errors are as large as x's largest entry)
        return solve_triangular(r, target)[np.argsort(p)], rank
    basis, tri = qr(_adj(r[:rank]), mode="economic")
    y = solve_triangular(tri, target, trans=2)
    return (basis @ y)[np.argsort(p)], rank


def lstsq(a, b, cond=None, overwrite_a=False, overwrite_b=False, check_finite=True, lapack_driver=None):
    """The least-squares solution x of a @ x = b, as (x, residues, rank, s):
    residues the squared 2-norms of b - a @ x's columns for tall systems
    (NaN if deficient), s the singular values. With gelsy the residues are
    empty and s is None."""
    if lapack_driver not in (None, "gelsd", "gelsy", "gelss"):
        raise ValueError('LAPACK driver "%s" is not found' % (lapack_driver,))
    a1 = _validated(a, check_finite)
    b1 = _validated(b, check_finite)
    if a1.ndim < 2:
        if not hasattr(a, "shape"):
            raise AttributeError("'%s' object has no attribute 'shape'" % type(a).__name__)
        raise ValueError("Input array a should be at least 2D, got {a.shape = }")
    dt = _lapack_dtype(a1, b1)
    if b1.ndim == 0:
        b1 = b1.reshape(1)
    if a1.ndim > 2 or b1.ndim > 2:
        lead = np.broadcast_shapes(a1.shape[:-2], b1.shape[:-2])
        if not all(lead):
            m, n = a1.shape[-2:]
            cols = () if b1.ndim == 1 else b1.shape[-1:]
            x = np.empty(lead + (n,) + cols, dtype=dt)
            count = (cols or (1,))[0] if m > n and lapack_driver != "gelsy" else 0
            res = np.empty(lead + (count,), dtype=dt)
            s = None if lapack_driver == "gelsy" else np.empty(lead + (min(m, n),), dtype=x.real.dtype)
            return x, res, np.empty(lead, dtype=np.int64), s
        return _batch(lambda x, y: lstsq(x, y, cond, check_finite=False, lapack_driver=lapack_driver),
                      (a1, 2), (b1, min(2, b1.ndim)))
    m, n = a1.shape
    if b1.shape[0] != m:
        raise ValueError("Shape mismatch: a and b should have the same number of rows (%d != %d)." % (m, b1.shape[0]))
    if m and n and b1.ndim == 2 and b1.shape[1] == 0:
        if lapack_driver in (None, "gelsd"):
            raise ValueError("Internal LAPACK errors: slice 0 emits lapack info=-4.")
        x = np.empty((n, 0), dtype=dt)
        if lapack_driver == "gelsy":
            return x, np.empty(0, dtype=dt), np.int64(0), None
        _, _, rank, s = lstsq(a1, np.zeros(m), cond, lapack_driver="gelss")
        return x, np.empty(0, dtype=dt), rank, s
    if m == 0 or n == 0:
        res = (abs(_work(b1))**2).sum(axis=0).astype(np.float32 if dt in (np.float32, np.complex64) else np.float64) if n == 0 else np.empty(0)
        return np.zeros((n,) + b1.shape[1:], dtype=dt), res, 0, np.empty(0)
    cond = None if cond is None else float(cond)
    if cond is not None and cond < 0:
        raise ValueError("Expected rcond >= 0.")
    single = _single_pair(a1, b1)
    # (the default cutoff is the machine epsilon of the precision SciPy solves in)
    rcond = cond if cond is not None else np.finfo(np.float32 if single else np.float64).eps
    if lapack_driver == "gelsy":
        if cond is None and not single:
            # (that is no more than the rounding errors that a dependent column leaves: a quarter of the constant 2 x 2
            # matrices would get rank 2, and x of 1e15.  max(m, n) eps is NumPy's cutoff)
            rcond *= max(m, n)
        matrix, columns = _work(a1), _work(b1).reshape((m, -1))
        gelsy = _gelsy
        if min(m, n) >= 20 or m * n >= 5000 or not (rcond < 1 and np.isfinite(matrix).all() and np.isfinite(columns).all()):
            # (the same rules in a kernel, where it saves more than it takes to load; without its file the code above)
            try:
                import _algos
                from _packs.leastsq_cod_lstsq import gelsy
            except ImportError:
                pass
        x, rank = gelsy(matrix, columns, rcond)
        x = np.ascontiguousarray(x).reshape((n,) + b1.shape[1:])
        return _back(x, single), np.empty(0, dtype=dt), np.int64(rank), None
    x, res, rank, s = np.linalg.lstsq(_work(a1), _work(b1), rcond=rcond)
    if lapack_driver == "gelss" and rcond >= 1:
        x = np.zeros_like(x)
        rank = 0
    if m > n:
        shape = () if b1.ndim == 1 else (b1.shape[1],)
        if rank == n:
            res = np.asarray(res).reshape(shape)
        else:
            res = np.full(shape, np.nan)
    else:
        res = np.zeros(0)
    return _back(x, single), np.asarray(res, dtype=dt), np.int64(rank), _back(s, single)


def _lapack_scale(a):
    # GESDD and GEES scale to the nearest edge of the safe interval.
    # Normalizing to unit norm instead can underflow small singular values.
    small = _math.sqrt(np.finfo(float).tiny) / np.finfo(float).eps
    size = float(abs(a).max()) if a.size else 0
    if 0 < size < small:
        return size / small
    if size > 1 / small:
        return size * small
    return 1.


def _svd_kernel(w, full, driver):
    """u, s and vh by the packs' kernel, or None: for the sizes from which it saves more than its first call takes to load,
    about 0.1 s, and where it is there (a page without a connection may not have it)."""
    k, l = sorted(w.shape)
    if (k < 35 if w.dtype.kind == "c" else l * k * (l if full else k) < 1e7):
        return None
    try:
        from _packs import linear_svd_dense as _side
        return _side.decompose(w, _side.FULL if full else _side.THIN, driver == "gesvd" or None)
    except (ImportError, MemoryError, RuntimeError):
        return None


def _svd_vectors(a, full):
    """Bidiagonal QR, reducing wide matrices by LQ first."""
    import _nplinalg
    m, n = a.shape
    if not min(m, n):
        k = min(m, n)
        return np.eye(m, m if full else k, dtype=a.dtype), np.empty(k), np.eye(n if full else k, n, dtype=a.dtype)
    # GESDD switches from direct lower bidiagonalization to LQ at
    # floor(11 min(m, n) / 6). The reductions choose different bases.
    if m < n < 11 * m // 6 and a.dtype.kind != "c":
        ut, s, vh = _nplinalg.svd_bidiagonal(a.T, full, True)
        return np.asarray(ut).T, np.asarray(s), np.asarray(vh)
    if m < n:
        q, r = qr(_adj(a), mode="full" if full else "economic", check_finite=False)
        u, s, vh = _svd_vectors(_adj(r[:m]), True)
        top = vh @ _adj(q[:, :m])
        return u, s, np.vstack((top, _adj(q[:, m:]))) if full else top
    if a.dtype.kind != "c":
        ut, s, vh = _nplinalg.svd_bidiagonal(a, full, False)
        return np.asarray(ut).T, np.asarray(s), np.asarray(vh)
    # Complex reflectors put a real bidiagonal between two unitary bases.
    z = a.copy()
    vh = np.eye(n, dtype=a.dtype)
    refs = []
    for i in range(n):
        beta, tau, v = _reflector(z[i:, i])
        _left(z[i:, i+1:], v, tau)
        refs.append((v, tau))
        z[i, i], z[i+1:, i] = beta, 0
        if i + 1 < n:
            beta, tau, v = _reflector(z[i, i+1:].conj())
            _right(z[i+1:, i+1:], v, tau)
            _left(vh[i+1:], v, tau)
            z[i, i+1], z[i, i+2:] = beta, 0
    u, s, vt = _svd_vectors(z.real, full)
    u = u.astype(a.dtype)
    for i in reversed(range(n)):
        v, tau = refs[i]
        _left(u[i:], v, tau.conjugate())
    return u, s, vt @ vh


def svd(a, full_matrices=True, compute_uv=True, overwrite_a=False, check_finite=True, lapack_driver="gesdd"):
    """Singular vectors and descending singular values, or just the values."""
    if lapack_driver not in ("gesdd", "gesvd"):
        raise ValueError('lapack_driver must be "gesdd" or "gesvd", not "%s"' % (lapack_driver,))
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("Expected at least ndim=2, got a1.ndim=%d" % a.ndim)
    single = _single(a)
    if not all(a.shape[:-2]):
        lead, m, n = a.shape[:-2], a.shape[-2], a.shape[-1]
        s = np.empty(lead + (0,), dtype=np.float32 if single else float)
        if not compute_uv:
            return s
        u = np.empty(lead + (m, m if full_matrices else 0), dtype=_lapack_dtype(a))
        vh = np.empty(lead + (n if full_matrices else 0, n), dtype=_lapack_dtype(a))
        return u, s, vh
    if not check_finite and lapack_driver == "gesdd":
        invalid = np.isnan(a)
        if invalid.any():
            index = int(np.argmax(invalid)) // (a.shape[-2] * a.shape[-1])
            raise ValueError("slice %d has a NaN entry" % index)
    if a.ndim > 2:
        return _batch(lambda x: svd(x, full_matrices, compute_uv, check_finite=False,
                                    lapack_driver=lapack_driver), (a, 2))
    w = _work(a)
    found = _svd_kernel(w, full_matrices, lapack_driver) if compute_uv else None
    if found is not None:
        return tuple(_back(x, single) for x in found)
    scale = _lapack_scale(w)
    if not compute_uv and a.dtype.kind != "c" and np.isfinite(w).all():
        return _back(np.linalg.svd(w / scale, compute_uv=False) * scale, single)
    u, s, vh = _svd_vectors(w / scale, full_matrices and compute_uv)
    s = _back(s * scale, single)
    if not compute_uv:
        return s
    return _back(u, single), s, _back(vh, single)


def diagsvd(s, M, N):
    """Place the singular values on the diagonal of an M by N matrix."""
    s = np.asarray(s)
    if s.ndim > 1:
        return _batch(lambda x: diagsvd(x, M, N), (s, 1), wrapped="diagsvd")
    if len(s) not in (M, N):
        raise ValueError("Length of s must be M or N.")
    if len(s) > min(M, N):
        raise ValueError("negative dimensions are not allowed")
    d = np.zeros((M, N), dtype=s.dtype)
    for i in range(len(s)):
        d[i, i] = s[i]
    return d


def _rank_mask(s, shape, atol, rtol):
    atol = 0 if atol is None else atol
    rtol = max(shape) * np.finfo(s.dtype).eps if rtol is None else rtol
    if atol < 0 or rtol < 0:
        raise ValueError("atol and rtol values must be positive.")
    return abs(s) > atol + rtol * (abs(s).max() if s.size else 0)


def pinv(a, *, atol=None, rtol=None, return_rank=False, check_finite=True):
    """Moore-Penrose inverse using the retained singular triplets."""
    a = _validated(a, check_finite)
    if not all(a.shape[:-2]):
        p = np.empty(a.shape[:-2] + a.shape[-2:][::-1], dtype=_lapack_dtype(a))
        return (p, np.empty(a.shape[:-2], dtype=np.int64)) if return_rank else p
    if a.ndim > 2:
        return _batch(lambda x: pinv(x, atol=atol, rtol=rtol, return_rank=return_rank, check_finite=False), (a, 2))
    u, s, vh = svd(a, full_matrices=False, check_finite=False)
    rank = np.int64(_rank_mask(s, a.shape, atol, rtol).sum())
    p = _adj(vh[:rank]) @ _adj(u[:, :rank] / s[:rank])
    return (p, rank) if return_rank else p


def pinvh(a, atol=None, rtol=None, lower=True, return_rank=False, check_finite=True):
    """Hermitian pseudoinverse, retaining signed eigenvalues above the cutoff in magnitude."""
    a = _validated(a, check_finite)
    if a.ndim > 2:
        return _batch(lambda x: pinvh(x, atol, rtol, lower, return_rank, False), (a, 2), wrapped="pinvh")
    w, v = eigh(a, lower=lower, check_finite=False)
    keep = _rank_mask(w, a.shape, atol, rtol)
    u = v[:, keep]
    p = (u / w[keep]) @ _adj(u)
    return (p, int(keep.sum())) if return_rank else p


def _subspace_rank(s, shape, rcond):
    # Unlike pinv, orth and null_space accept negative relative cutoffs.
    if rcond is None:
        rcond = max(shape) * np.finfo(s.dtype).eps
    return int((s > rcond * (s.max() if s.size else 0)).sum())


def orth(A, rcond=None):
    """An orthonormal basis for the column space."""
    a = _validated(A)
    if a.ndim > 2:
        return _batch(lambda x: orth(x, rcond), (a, 2), wrapped="orth")
    u, s, vh = svd(a, full_matrices=False)
    return u[:, :_subspace_rank(s, a.shape, rcond)]


def null_space(A, rcond=None, *, overwrite_a=False, check_finite=True, lapack_driver="gesdd"):
    """An orthonormal basis for the right null space."""
    a = _validated(A, check_finite)
    if a.ndim > 2:
        return _batch(lambda x: null_space(x, rcond, check_finite=False, lapack_driver=lapack_driver),
                      (a, 2), wrapped="null_space")
    u, s, vh = svd(a, check_finite=False, lapack_driver=lapack_driver)
    return _adj(vh[_subspace_rank(s, a.shape, rcond):])


def subspace_angles(A, B):
    """The angles between the column spaces of A and B, in radians, descending."""
    from _packs import linear_subspace  # (a kernel, fetched when it is needed)
    return linear_subspace.subspace_angles(A, B)


def polar(a, side="right"):
    """The polar decomposition: u and p with a = u @ p, or a = p @ u for side='left'."""
    from _packs import linear_subspace
    return linear_subspace.polar(a, side)


def svdvals(a, overwrite_a=False, check_finite=True):
    """The singular values of a, descending."""
    return svd(a, compute_uv=False, check_finite=check_finite)


# ---------------------------------------------------------------- Cholesky, LU, QR

def _posdef_info(m):
    """the order of m's first leading minor that is not positive definite
    (LAPACK potrf's info), m not positive definite: by bisection, as each
    leading minor past the first such one is not either"""
    lo, hi = 0, m.shape[0]
    while hi - lo > 1:
        mid = (lo + hi) // 2
        try:
            _chol(m[:mid, :mid])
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
        r = _chol(w, upper=not lower)
    except LinAlgError:
        stack = w.reshape((-1,) + w.shape[-2:])
        for i in range(stack.shape[0]):
            # (the lower triangle's own factor, of the matrix that triangle says: the upper triangle transposed)
            m = stack[i] if lower else np.swapaxes(stack[i], -1, -2).conj()
            try:
                _chol(m)
            except LinAlgError:
                raise LinAlgError("Internal potrf return info = [%d] for slices [%d]." % (_posdef_info(m), i)) from None
        raise
    return _reuse(a1, _back(r, _single(a1)), overwrite_a, allow_c=True)


def _lu_one(m):
    """Packed factors and the input row now at each row."""
    if m.dtype.kind == "c":
        f = m.copy()
        perm = list(range(len(f)))
        for i in range(min(f.shape)):
            col = f[i:, i]
            j = i + int(np.argmax(abs(col.real) + abs(col.imag)))
            if i != j:
                f[[i, j]] = f[[j, i]]
                perm[i], perm[j] = perm[j], perm[i]
            if f[i, i] != 0:
                f[i+1:, i] /= f[i, i]
                f[i+1:, i+1:] -= np.outer(f[i+1:, i], f[i, i+1:])
        return f, perm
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
        return _lu_factor_one(a, check_finite, overwrite_a)
    lead = a.shape[:-2]
    if 0 in lead:
        raise ValueError("`lu_factor` does not support zero-size batches.")
    each = [_lu_factor_one(m, check_finite) for m in a.reshape((_math.prod(lead),) + a.shape[-2:])]
    return [np.array([x[k] for x in each], dtype=each[0][k].dtype).reshape(lead + each[0][k].shape) for k in (0, 1)]


def _lu_packed(a):
    """The packed factors of a matrix in double precision, and LAPACK's interchanges"""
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
    return f, np.array(piv, dtype=np.int32)


def _lu_factor_one(a, check_finite, overwrite_a=False):
    if a.size == 0:
        # (SciPy's: a itself, in its own type, and no interchanges)
        return a.copy(), np.zeros(0, dtype=np.int32)
    a = _lu_checks(a, check_finite)
    a = np.atleast_2d(a)
    M, N = a.shape
    f, piv = _lu_packed(a)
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
    return _reuse(a, f, overwrite_a), piv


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
    return _lu_solve_one(lu_, piv, b1, trans, check_finite, overwrite_b)


def _lu_solve_one(lu_, piv, b1, trans, check_finite, overwrite_b=False):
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
    n = lu_.shape[0]
    piv = [int(p) for p in piv.tolist()]
    if len(piv) != n:
        raise ValueError("unexpected array size: new_size=%d, got array with arr_size=%d" % (n, len(piv)))
    if min(piv) < 0 or max(piv) >= n:
        raise ValueError("piv must hold row numbers from 0 to %d" % (n - 1))
    f = _work(lu_)
    if trans == 2:
        f = f.conj()
    moved = np.moveaxis(b1, -2, 0) if b1.ndim > 2 else b1
    x = moved.astype(np.complex128 if "c" in f.dtype.kind + b1.dtype.kind else np.float64).reshape(n, -1).copy()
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
    return _reuse(b1, _back(x, single), overwrite_b)


def _tri_solve(T, x, lower):
    """T @ y = x for the triangular T, by substitution, row by row"""
    n = T.shape[0]
    y = np.zeros_like(x)
    rows = range(n) if lower else range(n - 1, -1, -1)
    for i in rows:
        s = x[i] - (T[i, :i] @ y[:i] if lower else T[i, i + 1:] @ y[i + 1:])
        y[i] = s / T[i, i]
    return y


def _reflector(x):
    """H = I - tau v v.H with H.H x a real multiple of e1."""
    from numpy._linalg_complex import _zlarfg
    values = x.tolist()
    beta, tau, tail = _zlarfg(complex(values[0]), values[1:])
    if x.dtype.kind != "c":
        return beta.real, tau.real, np.array([1.] + [z.real for z in tail])
    return beta, tau, np.array([1.] + tail, dtype=x.dtype)


def _left(a, v, tau):
    if tau and a.size:
        a -= np.outer(v, tau.conjugate() * (v.conj() @ a))


def _right(a, v, tau):
    if tau and a.size:
        a -= np.outer(tau * (a @ v), v.conj())


# (a LAPACK wrapper's invalid-argument error, as SciPy's private _flapack.error; it is not a public
# scipy.linalg name)
_flapack_error = type("error", (Exception,), {"__doc__": "Invalid argument to a LAPACK wrapper.", "__module__": "_flapack"})


def _lapack_prefix(a, force_complex=False):
    dt = _lapack_dtype(a, force_complex=force_complex)
    return {np.float32: "s", np.float64: "d", np.complex64: "c", np.complex128: "z"}[dt]


def _qr_dtype(a):
    # The LAPACK dispatcher also promotes small integers to single.
    return np.float32 if a.dtype.kind in "iu" and a.dtype.itemsize <= 2 else _lapack_dtype(a)


def qr(a, overwrite_a=False, lwork=_NO_VALUE, mode="full", pivoting=False, check_finite=True):
    """QR decomposition, with optional column pivoting (a[:, p] = q @ r)."""
    if mode not in ("full", "qr", "r", "raw", "economic"):
        raise ValueError("Mode argument should be one of ['full', 'qr', 'r', 'raw', 'economic']")
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("Expected at least a 2-D array")
    m, n = a.shape[-2:]
    k = min(m, n)
    if lwork is not _NO_VALUE:
        if lwork is not None and lwork != -1 and lwork <= a.shape[-2]:
            raise ValueError("lwork should be None, -1 or > M, got %s" % (lwork,))
        _warnings.warn("scipy.linalg: the `lwork` keyword is deprecated and no longer in use as of SciPy 1.18.0 and will be "
                       "removed in SciPy 1.20.0", DeprecationWarning, stacklevel=2)
    if not all(a.shape[:-2]):
        lead, dt = a.shape[:-2], _qr_dtype(a)
        r = np.empty(lead + (k if mode in ("economic", "raw") else m, n), dtype=dt)
        if mode == "raw":
            factors = ((np.empty(a.shape, dtype=dt), np.empty(lead + (k,), dtype=dt)), r)
        elif mode == "r":
            factors = (r,)
        else:
            factors = (np.empty(lead + (m, k if mode == "economic" else m), dtype=dt), r)
        return factors + (np.arange(n, dtype=np.int32),) if pivoting else factors
    if a.ndim > 2:
        result = _batch(lambda x: qr(x, mode=mode, pivoting=pivoting, check_finite=False), (a, 2))
        if pivoting and not a.size:
            return result[:-1] + (np.arange(n, dtype=np.int32),)
        return result
    if pivoting and mode != "raw" and (m * n * k >= 8000000 or m * n >= 40000):
        # (the factors from a kernel, where it saves more than it takes to load, though of columns whose norms are equal it can
        # take another one first than LAPACK; without its file the code below)
        try:
            from _packs import leastsq_cod_lstsq as _side
            f = _side.scipy_qr(_work(a), mode)
        except ImportError:
            f = None
        if f is not None:
            dt = _qr_dtype(a)
            return tuple(np.ascontiguousarray(x.astype(dt)) for x in f[:2] if x is not None) + (f[2],)
    import _nplinalg
    h, taus, p, q = _nplinalg.scipy_qr(a.astype(_qr_dtype(a)), False, mode, pivoting)
    r = np.triu(h[:k] if mode in ("economic", "raw") else h)
    if mode == "raw":
        factors = ((h, taus), r)
    elif mode == "r":
        factors = (r,)
    else:
        factors = (q, r)
    return factors + (p,) if pivoting else factors


def rq(a, overwrite_a=False, lwork=None, mode="full", check_finite=True):
    """RQ decomposition by Householder reflections from the right."""
    if mode not in ("full", "r", "economic"):
        raise ValueError("Mode argument should be one of ['full', 'r', 'economic']")
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("expected matrix")

    if a.ndim > 2:
        return _batch(lambda x: rq(x, lwork=lwork, mode=mode, check_finite=False), (a, 2), wrapped="rq")
    m, n = a.shape
    if not a.size:
        if mode == "r":
            return a.copy()
        if mode == "economic":
            return np.empty((m, 0), dtype=a.dtype), np.empty((0, n), dtype=a.dtype)
        return a.copy(), np.eye(n, dtype=a.dtype)
    if lwork not in (None, -1) and (lwork < m or (mode == "full" and lwork < n)):
        routine = "gerqf" if lwork < m else ("ungrq" if a.dtype.kind == "c" else "orgrq")
        raise _flapack_error("(lwork>=m||lwork==-1) failed for 1st keyword lwork: %s%s:lwork=%s"
                    % (_lapack_prefix(a), routine, lwork))

    import _nplinalg
    h, _, _, q = _nplinalg.scipy_qr(a.astype(_qr_dtype(a)), True, mode, False)
    if mode == "economic" and m < n:
        h = h[:, n - m:]
    r = np.triu(h, h.shape[1] - m)
    if mode == "r":
        return r
    return r, q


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
    """matrices m 2**e, the exponents e floats beside the entries m (0, or 1/2
    to 1 in size, so that e tells how large an entry is): products whose
    entries are out of float64's range"""

    def __init__(self, m, e):
        size = np.abs(m)
        k = np.ceil(np.log2(np.where(size > 0, size, 1.0)))
        self.m = _times_power2(m, -k)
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
    """exp(A) of a complex A, finite and not triangular: the real exponential of the matrix of twice the size with
    [[re, -im], [im, re]] for each entry (entry by entry, not in four blocks: a triangular A stays nearly so)"""
    n = A.shape[0]
    B = np.empty((2 * n, 2 * n))
    B[::2, ::2] = B[1::2, 1::2] = A.real
    B[1::2, ::2] = A.imag
    B[::2, 1::2] = -A.imag
    E = _expm_one(B, bool(np.tril(B, -1).any()), bool(np.triu(B, 1).any()), True)
    return E[::2, ::2] + 1j * E[1::2, ::2]


def _expm_complex_triangular(A, lower):
    """exp(A) of a complex triangular A, finite and not diagonal: the Pade degree and the halvings from the 1-norm (Higham
    2005). Its diagonal and the one beside it are computed directly: nearer than _expm_complex, and than SciPy where
    diagonal entries are close"""
    n = A.shape[0]
    I = np.eye(n, dtype=A.dtype)
    nrm = float(np.abs(A).sum(axis=0).max())
    for m in (3, 5, 7, 9):
        if nrm <= _THETA[m]:
            b = _PADE[m]
            P = [I, A @ A]
            while len(P) < (m + 1) // 2:
                P.append(P[-1] @ P[1])
            U = A @ sum(b[2 * k + 1] * P[k] for k in range(len(P)))
            V = sum(b[2 * k] * P[k] for k in range(len(P)))
            return _dense_solve(V - U, V + U)
    s = max(0, int(_math.ceil(_math.log2(nrm / _THETA[13]))))
    original = A
    A = A / 2.0 ** s
    b = _PADE[13]
    A2 = A @ A
    A4 = A2 @ A2
    A6 = A4 @ A2
    U = A @ (A6 @ (b[13] * A6 + b[11] * A4 + b[9] * A2) + b[7] * A6 + b[5] * A4 + b[3] * A2 + b[1] * I)
    V = A6 @ (b[12] * A6 + b[10] * A4 + b[8] * A2) + b[6] * A6 + b[4] * A4 + b[2] * A2 + b[0] * I
    R = _dense_solve(V - U, V + U)
    # For a triangular matrix avoid amplifying rounding of the diagonal
    # through repeated squaring. Recompute the adjacent diagonal with
    # the exponential divided difference, including its coincident limit.
    # Suppress fill from pivoting in the Padé solve before squaring.
    R = np.tril(R) if lower else np.triu(R)
    d = np.diag(original)
    for step in range(s, -1, -1):
        if step < s:
            R = R @ R
        factor = 2.0 ** -step
        diagonal = np.exp(d * factor)
        for i in range(n):
            R[i, i] = diagonal[i]
            if i:
                delta = (d[i] - d[i-1]) * factor
                if abs(delta) < 1.e-5:
                    slope = diagonal[i-1] * (1 + delta * (0.5 + delta / 6))
                else:
                    slope = (diagonal[i] - diagonal[i-1]) / delta
                j, k = (i, i-1) if lower else (i-1, i)
                R[j, k] = original[j, k] * factor * slope
    return R


def _expm_one(A, below, above, finite):
    """exp(A), told whether A has nonzero entries below and above its diagonal,
    and only finite ones"""
    if not below and not above:
        return np.diag(np.exp(np.diag(A))).astype(A.dtype)
    if not finite:
        # (both parts of a complex one, so that sinm's imaginary part is NaN too)
        return np.full(A.shape, complex(np.nan, np.nan) if A.dtype.kind == "c" else np.nan, dtype=A.dtype)
    if A.dtype.kind == "c":
        if not A.imag.any():
            return _expm_one(A.real, below, above, True)
        return _expm_complex(A) if below and above else _expm_complex_triangular(A, below)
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
    if not w.size:
        return _back(w, single)
    stack = w.reshape((-1, n, n))
    parts = zip(stack, (np.tril(stack, -1) != 0).any(axis=(1, 2)).tolist(), (np.triu(stack, 1) != 0).any(axis=(1, 2)).tolist(),
                np.isfinite(stack).all(axis=(1, 2)).tolist())
    out = np.array([_expm_one(*p) for p in parts], dtype=w.dtype).reshape(a.shape)
    return _back(out, single)


# ---------------------------------------------------------------- Schur forms

def hessenberg(a, calc_q=False, overwrite_a=False, check_finite=True):
    """Reduce by unitary similarities to upper Hessenberg form."""
    a = _validated(a, check_finite)
    _square_or_raise(a, "expected square matrix")
    if a.ndim > 2:
        return _batch(lambda x: hessenberg(x, calc_q, check_finite=False), (a, 2), wrapped="hessenberg")
    n = len(a)
    if n <= 2:
        return (a, np.eye(n)) if calc_q else a
    h = _work(a)
    got = _kernel("hessenberg", n, 48, h, bool(calc_q))
    if got:
        got = tuple(_back(x, _single(a)) for x in got)
        return got if calc_q else got[0]
    q = np.eye(n, dtype=h.dtype) if calc_q else None
    for i in range(1, n):
        beta, tau, v = _reflector(h[i:, i-1])
        _right(h[:, i:], v, tau)
        _left(h[i:, i:], v, tau)
        h[i, i-1], h[i+1:, i-1] = beta, 0
        if calc_q:
            _right(q[:, i:], v, tau)
    h = _back(h, _single(a))
    return (h, _back(q, _single(a))) if calc_q else h


def _similarity(t, z, i, q):
    block = slice(i, i + len(q))
    t[block, :] = _adj(q) @ t[block, :]
    t[:, block] = t[:, block] @ q
    z[:, block] = z[:, block] @ q


def _standardize(t, z):
    # Equal diagonals in a conjugate pair by a real plane rotation.
    for i in range(len(t) - 1):
        if t[i+1, i] == 0:
            continue
        diff = float(t[i, i] - t[i+1, i+1])
        off = float(t[i, i+1] + t[i+1, i])
        if diff != 0:
            r = _math.hypot(diff, off)
            c = _math.sqrt(0.5 * (1 + abs(off) / r))
            s = -diff / (2 * c * _math.copysign(r, off))
            # Preserve the trace before roundoff in the rotation can
            # change the half-plane of a purely imaginary pair.
            center = (t[i, i] + t[i+1, i+1]) / 2
            _similarity(t, z, i, np.array([[c, -s], [s, c]]))
            t[i, i] = t[i+1, i+1] = center


def _order_schur(t, z, sort):
    real = t.dtype.kind != "c"

    def selected(w):
        if callable(sort):
            if real:
                try:
                    return sort(w.real, w.imag)
                except TypeError:
                    return sort(w.real)
            return sort(w)
        if sort == "lhp":
            return w.real < 0
        if sort == "rhp":
            return w.real >= 0
        if sort == "iuc":
            return abs(w) <= 1
        if sort == "ouc":
            return abs(w) > 1
        raise ValueError("'sort' parameter must either be 'None', or a callable, or one of ('lhp','rhp','iuc','ouc')")

    # What moves: whole blocks, a pair if one of its eigenvalues is selected.
    def chosen(t):
        i, out = 0, []
        while i < len(t):
            k = 2 if real and i+1 < len(t) and t[i+1, i] != 0 else 1
            w = complex(t[i, i])
            if k == 2:
                w += 1j * _math.sqrt(abs(t[i, i+1])) * _math.sqrt(abs(t[i+1, i]))
            out += [bool(selected(w) or (k == 2 and selected(w.conjugate())))] * k
            i += k
        return out

    keys = chosen(t)
    count = sum(keys)
    if all(keys[:count]):
        return t, z, count
    # A few exchanges of single eigenvalues take less than loading the kernel, and give the same (the Python loop needs
    # some 0.4 ms for each).  Pairs always go to it: it tests each exchange, and has LAPACK's signs.
    behind = np.cumsum(np.logical_not(keys))
    if (behind[np.array(keys)].sum() < 200
            and not (real and np.diag(t, -1).any()) and 1e-290 < abs(t).max() < 1e290):
        _exchange(t, z, keys)
    else:
        try:
            from _packs import linear_schur_reorder as _side
            t, z, _, _ = _side.reorder(t, z, keys)
        except (ImportError, MemoryError, RuntimeError):
            # (without the kernels' files, or the room for them)
            t0, z0 = t.copy(), z.copy()
            _exchange(t, z, keys)
            if real:
                _standardize(t, z)
            w = _adj(z0) @ z
            if not norm(t0 @ w - w @ t) <= 100 * len(t) * 2.**-53 * norm(t0):
                raise LinAlgError("Eigenvalues could not be separated for reordering.") from None
        except _side.Failed as e:
            raise LinAlgError("Eigenvalues could not be separated for reordering." if e.error == _side.REFUSED else
                              "schur: %s" % e) from None
    # (rounding may have moved an eigenvalue across the border)
    keys = chosen(t)
    if not all(keys[:count]) or any(keys[count:]):
        raise LinAlgError("Leading eigenvalues do not satisfy sort condition.")
    return t, z, count


def _exchange(t, z, keys):
    # Exchange adjacent blocks A, B by orthogonalizing the invariant
    # subspace [X; I] of B, A X - X B = -C. Each block has order 1 or 2.
    real = t.dtype.kind != "c"
    i = 0
    skipped = []
    while i < len(t):
        k = 2 if real and i+1 < len(t) and t[i+1, i] != 0 else 1
        if keys[i]:
            j = i
            for m in reversed(skipped):
                a, b, c = t[j-m:j, j-m:j], t[j:j+k, j:j+k], t[j-m:j, j:j+k]
                if m == k == 1:
                    # Givens rotation of [C, B-A] with real, positive cosine.
                    f, g = c[0, 0], b[0, 0] - a[0, 0]
                    r = _math.hypot(abs(f), abs(g))
                    cs = abs(f) / r
                    sn = (f.conjugate() / abs(f) if f else 1) * g / r
                    q = np.array([[cs, -sn.conjugate()], [sn, cs]])
                else:
                    op = np.kron(a, np.eye(k)) - np.kron(np.eye(m), b.T)
                    x = _dense_solve(op, -c.ravel()).reshape(m, k)
                    q, _ = qr(np.vstack((x, np.eye(k))))
                _similarity(t, z, j-m, q)
                j -= m
                t[j+k:j+k+m, j:j+k] = 0
        else:
            skipped.append(k)
        i += k


def schur(a, output="real", lwork=None, overwrite_a=False, sort=None, check_finite=True):
    """Real quasi-triangular or complex triangular Schur decomposition."""
    a = _validated(a, check_finite)
    _square_or_raise(a, "expected square matrix")
    if output not in ("real", "complex", "r", "c"):
        raise ValueError("argument must be 'real', or 'complex'")
    if a.ndim > 2:
        return _batch(lambda x: schur(x, output, lwork=lwork, sort=sort, check_finite=False),
                      (a, 2), wrapped="schur")
    if a.size and lwork not in (None, -1):
        prefix = _lapack_prefix(a, output in ("c", "complex"))
        if lwork < 2 * len(a):
            raise _flapack_error("((lwork==-1)||(lwork >= MAX(1,2*n))) failed for 3rd keyword lwork: %sgees:lwork=%s"
                        % (prefix, lwork))
        if prefix in ("s", "d") and lwork < 3 * len(a):
            raise ValueError("illegal value in 13-th argument of internal gees")
    if not a.size:
        t = a.astype(complex) if output in ("complex", "c") else _work(a)
        z = t.copy()
    elif a.dtype.kind == "c" or output in ("c", "complex"):
        import _numpy
        from numpy._linalg_complex import _ceigvals1
        _numpy._admit_work(128 * a.size, "schur")
        if not np.isfinite(a).all():
            raise LinAlgError("Schur form not found. Possibly ill-conditioned.")
        t, z = (_kernel("schur", len(a), 10, a.astype(complex))
                or _ceigvals1(a.astype(complex).tolist(), len(a), True, schur=True))
    else:
        import _nplinalg
        w = _work(a)
        got = _kernel("schur", len(a), 160, w)
        if got:
            t, z = got
        else:
            scale = _lapack_scale(w)
            t, z = _nplinalg.real_schur(w / scale)
            _standardize(t, z)
            t *= scale
    count = None
    if sort is not None:
        t, z, count = _order_schur(t, z, sort)
    # (in Fortran order, as LAPACK's are)
    t, z = (np.asfortranarray(_back(x, _single(a))) for x in (t, z))
    pair = _reuse(a, t, overwrite_a), z
    return pair if count is None else pair + (count,)


def rsf2csf(T, Z, check_finite=True):
    """Convert the two-by-two blocks in a real Schur form to complex triangular form."""
    t, z = _validated(T, check_finite), _validated(Z, check_finite)
    _square_or_raise(z, "Input 'Z' must be square.")
    _square_or_raise(t, "Input 'T' must be square.")
    if t.shape[-2:] != z.shape[-2:]:
        raise ValueError("Input array shapes must match: Z: %s vs. T: %s" % (z.shape, t.shape))
    if t.ndim > 2 or z.ndim > 2:
        return _batch(lambda x, y: rsf2csf(x, y, False), (t, 2), (z, 2), wrapped="rsf2csf")
    single = _single_pair(t, z)
    t, z = t.astype(complex), z.astype(complex)
    for j in range(len(t)-1, 0, -1):
        i = j - 1
        x = t[j, i]
        if x == 0:
            continue
        mu = eigvals(t[i:j+1, i:j+1].real)[0] - t[j, j]
        r = _math.hypot(abs(mu), abs(x))
        c, s = mu / r, x / r
        _similarity(t, z, i, np.array([[c, -s.conjugate()], [s, c.conjugate()]]))
        t[j, i] = 0
    return _back(t, single), _back(z, single)


def matrix_balance(A, permute=True, scale=True, separate=False, overwrite_a=False):
    """A diagonal similarity that evens out the norms of A's rows and columns, after a permutation that isolates eigenvalues."""
    A = np.atleast_2d(_validated(A))
    _square_or_raise(A, "The data matrix for balancing should be square.")
    from _packs.eigen_eig_dense import matrix_balance as balance

    def one(a):
        return balance(a, bool(permute), bool(scale), separate, _single(a))
    if A.ndim == 2:
        return one(A)
    # (a stack's factors and orders are in one array, as in SciPy)
    return _batch(lambda a: (lambda b, t: (b, np.stack(t) if separate else t))(*one(a)), (A, 2), wrapped="matrix_balance")


def eigh_tridiagonal(d, e, eigvals_only=False, select="a", select_range=None, check_finite=True, tol=0.0,
                     lapack_driver="auto"):
    """Eigenvalues, ascending, and optionally vectors of the real symmetric tridiagonal matrix with diagonal d and off-diagonal e."""
    return _tridiagonal("eigh_tridiagonal", d, e, eigvals_only, select, select_range, check_finite, tol, lapack_driver)


def _tridiagonal(name, d, e, eigvals_only, select, select_range, check_finite, tol, lapack_driver):
    d, e = _validated(d, check_finite), _validated(e, check_finite)
    from _packs.eigen_eig_dense import eigh_tridiagonal as solve

    def one(d, e):
        return solve(d, e, eigvals_only, select, select_range, tol, lapack_driver, _single(d) and _single(e))
    if d.ndim < 2 and e.ndim < 2:
        return one(d, e)
    return _batch(one, (d, 1), (e, 1), wrapped=name)


def eigvalsh_tridiagonal(d, e, select="a", select_range=None, check_finite=True, tol=0.0, lapack_driver="auto"):
    """Eigenvalues, ascending, of the real symmetric tridiagonal matrix with diagonal d and off-diagonal e."""
    return _tridiagonal("eigvalsh_tridiagonal", d, e, True, select, select_range, check_finite, tol, lapack_driver)


# ---------------------------------------------------------------- generalized Schur form

def _c_int(value, what):
    """value as the C int an f2py wrapper makes of it: an int as it is, then whatever int() takes, a complex number's
    real part, and a sequence's first item, in this order."""
    message = "%s can't be converted to int" % what
    x = value
    for depth in range(10000):
        if isinstance(x, int):
            n = int.__index__(x)
            break
        try:
            n = int(x)
            break
        except Exception as e:
            error = e
        if isinstance(x, complex):
            x = x.real
        elif isinstance(x, (str, bytes, dict, np.generic)) or not hasattr(x, "__getitem__"):
            raise type(error)(message) from None
        else:
            try:
                x = x[0]
            except Exception as e:
                raise type(e)(message) from None
    else:
        # (its own first item, say, which f2py follows until the stack runs out)
        raise RecursionError(message)
    if not -2**31 <= n < 2**31:
        raise OverflowError(message if depth else "Python int too large to convert to C int")
    return n


def _gges(A, B, output, lwork, overwrite_a, overwrite_b, check_finite):
    """(AA, BB, alpha, beta, Q, Z) of one pencil, with SciPy's checks, and whether the QZ iteration converged."""
    if output not in ("real", "complex", "r", "c"):
        raise ValueError("argument must be 'real', or 'complex'")
    a, b = np.asarray(A), np.asarray(B)
    if check_finite:
        for x in (a, b):
            if x.dtype.kind in "fc" and not np.isfinite(x).all():
                raise ValueError("array must not contain infs or NaNs")
    a_m, a_n = a.shape
    b_m, b_n = b.shape
    if not (a_m == a_n == b_m == b_n):
        raise ValueError("Array dimensions must be square and agree")

    def lapack(x):
        if output in ("complex", "c") and x.dtype.char not in ("F", "D"):
            # (only these are double: SciPy takes unsigned integers of any size to single here)
            return x.astype(np.complex128 if x.dtype.char in ("i", "l", "d") else np.complex64)
        # LAPACK's dispatcher computes the integers of up to 16 bits in single precision
        if x.dtype.kind in "iu":
            return x.astype(np.float32 if x.dtype.itemsize <= 2 else np.float64)
        # (An object array counts as real. Paired with a complex matrix the pencil is complex, though; SciPy picks
        # the real routine and drops the imaginary part.)
        return x if x.dtype.kind in "bfc" else x.astype(np.float64)

    a, b = lapack(a), lapack(b)
    n, single = a_n, _single(a) and _single(b)
    is_complex = "c" in (a.dtype.kind, b.dtype.kind)
    name = {(True, False): "s", (False, False): "d", (True, True): "c", (False, True): "z"}[single, is_complex] + "gges"
    least = max(1, 2*n if is_complex else max(8*n, 6*n + 16))
    if lwork is None or lwork == -1:
        lwork = least if n else 0  # (0 is what LAPACK's workspace query answers for n = 0)
    else:
        lwork = _c_int(lwork, "_flapack.%s() 6th keyword (lwork)" % name)
    # (a -1 that only the conversion makes, from [-1] say, is a query to SciPy, which returns the inputs as factors)
    if lwork != -1 and lwork < least:
        raise _flapack_error("(lwork>=MAX(1,%s)||lwork==-1) failed for 6th keyword lwork: %s:lwork=%d"
                             % ("2*n" if is_complex else "MAX(8*n, 6*n+16)", name, lwork))
    if n == 0:
        raise ValueError("Illegal value in argument 7 of gges")
    import _nplinalg
    dt = np.complex128 if is_complex else np.float64
    *factors, info = _nplinalg.scipy_qz(a.astype(dt), b.astype(dt))
    aa, bb, alpha, beta, q, z = [np.asfortranarray(_back(x, single)) for x in factors]
    if info:
        import warnings
        warnings.warn("The QZ iteration failed. (a,b) are not in Schur form, but ALPHAR(j), ALPHAI(j), and BETA(j) "
                      "should be correct for J=%d,...,N" % (info - 1), LinAlgWarning, stacklevel=3)
    return _reuse(a, aa, overwrite_a), _reuse(b, bb, overwrite_b), alpha, beta, q, z


def qz(A, B, output="real", lwork=None, sort=None, overwrite_a=False, overwrite_b=False, check_finite=True):
    """The generalized Schur form of a pencil: A = Q @ AA @ Z*, B = Q @ BB @ Z*."""
    A, B = np.asarray(A), np.asarray(B)
    if A.ndim > 2 or B.ndim > 2:
        return _batch(lambda a, b: qz(a, b, output, lwork, sort, check_finite=check_finite), (A, 2), (B, 2),
                      wrapped="qz")
    if sort is not None:
        raise ValueError("The 'sort' input of qz() has to be None and will be removed in a future release. "
                         "Use ordqz instead.")
    aa, bb, alpha, beta, q, z = _gges(A, B, output, lwork, overwrite_a, overwrite_b, check_finite)
    return aa, bb, q, z


def _pencil_selector(sort):
    """SciPy's predicates on (alpha, beta), for eigenvalues alpha / beta. (0, 0) is in none of the four sets, and
    an infinite eigenvalue only outside the unit circle.

    SciPy forms the quotient, which can underflow to 0 or overflow for a pencil of opposite scales. beta is real
    and not negative here, so signs and sizes decide without it.
    """
    if callable(sort):
        return sort
    # (compared as SciPy does, so that an array holding the name will do)
    for name in ("lhp", "rhp", "iuc", "ouc"):
        if sort == name:
            break
    else:
        raise ValueError("sort parameter must be None, a callable, or one of ('lhp','rhp','iuc','ouc')")

    def select(alpha, beta):
        x, y, d = alpha.real.astype(np.float64), alpha.imag.astype(np.float64), beta.real.astype(np.float64)
        if name == "lhp":
            return (x < 0) & (d != 0)
        if name == "rhp":
            return (x > 0) & (d != 0)
        # (a subnormal modulus has too few digits; one that overflows is larger than any beta)
        size = np.maximum(np.maximum(abs(x), abs(y)), d)
        factor = np.where(size < 2.**-500, 2.**600, 1.)
        r = np.hypot(x * factor, y * factor)
        if name == "iuc":
            return r < d * factor
        return np.where(d != 0, r > d * factor, (x != 0) | (y != 0))
    return select


def _selection(select, n, name):
    """The callable's answer as one integer per eigenvalue, refused as SciPy's LAPACK wrapper refuses it."""
    # An array is cast, but only once its shape is right. Anything else is converted item by item before that, and an item
    # that is no 32-bit integer is an error.
    given = isinstance(select, np.ndarray)
    if not given:
        items = np.asarray(select)
        if items.dtype.kind == "c":
            for x in np.array(select, dtype=object).flat:
                # (only a NumPy complex number loses its imaginary part)
                if type(x) is complex:
                    int(x)
                elif not isinstance(x, np.complexfloating):
                    np.array(x, dtype=np.int32)
        select = items.astype(np.int32) if items.dtype.kind in "cO" else np.array(select, dtype=np.int32)
    fixed = ("_flapack._flapack.%s: failed to create array from the 1st argument `select` -- 0-th dimension must be "
             "fixed to %d but got %d")
    if select.ndim == 0 and n > 1:
        raise ValueError("0-th dimension must be %d but got 0 (not defined).\n" % n)
    if select.ndim == 1:
        if len(select) > 1 and len(select) != n:
            raise ValueError(fixed % (name, n, len(select)))
        if len(select) != n:
            raise ValueError("unexpected array size: new_size=%d, got array with arr_size=%d\n" % (n, len(select)))
    if select.ndim > 1:
        # one axis longer than 1 is as good as a vector
        long = [i for i, k in enumerate(select.shape) if k > 1]
        if len(long) > 1:
            raise ValueError("too many axes: %d (effrank=%d), expected rank=1\n" % (select.ndim, len(long)))
        if long and select.shape[long[0]] != n:
            raise ValueError((fixed + " (real index=%d)\n") % (name, n, select.shape[long[0]], long[0]))
        if select.size != n:
            raise ValueError("unexpected array size: size=%d, arr_size=%d, rank=1, effrank=%d, arr.nd=%d, dims=[ %d ], "
                             "arr.dims=[ %s ]\n" % (n, select.size, len(long), select.ndim, n,
                                                   " ".join(str(k) for k in select.shape)))
    if given and select.dtype != bool:
        select = select.astype(np.int32)
    return (select.reshape(n) != 0).astype(np.float64)


def ordqz(A, B, sort="lhp", output="real", overwrite_a=False, overwrite_b=False, check_finite=True):
    """The generalized Schur form with the selected eigenvalues first: (AA, BB, alpha, beta, Q, Z)."""
    A, B = np.asarray(A), np.asarray(B)
    if A.ndim > 2 or B.ndim > 2:
        return _batch(lambda a, b: ordqz(a, b, sort, output, check_finite=check_finite), (A, 2), (B, 2),
                      wrapped="ordqz")
    aa, bb, alpha, beta, q, z = _gges(A, B, output, None, overwrite_a, overwrite_b, check_finite)
    select = _pencil_selector(sort)(alpha, beta)
    single = _single(aa)
    is_complex = aa.dtype.kind == "c"
    name = ("c" if single else "z") if is_complex else "s" if single else "d"
    import _nplinalg
    *factors, ok = _nplinalg.scipy_ordqz(*(_work(x) for x in (aa, bb, q, z)), _selection(select, len(aa), name + "tgsen"))
    if not ok:
        raise ValueError("Reordering of (A, B) failed because the transformed matrix pair (A, B) would be too far from "
                         "generalized Schur form; the problem is very ill-conditioned. (A, B) may have been partially "
                         "reordered.")
    if single and not is_complex:
        # The factor alpha and beta share for a complex pair suits double precision. Where it doesn't suit single, take
        # beta from the diagonal of BB: beta**2 is the product of its two entries.
        bb, alpha, beta = factors[1:4]
        size = np.maximum(abs(alpha), beta)
        for i in range(len(beta) - 1):
            if alpha[i].imag > 0 and (size[i] > 2.**120 or min(abs(alpha[i]), beta[i]) < 2.**-120):
                scale = _math.sqrt(bb[i, i]) * _math.sqrt(bb[i+1, i+1])
                alpha[i:i+2] = alpha[i:i+2] / beta[i] * scale
                beta[i:i+2] = scale
    return tuple(np.asfortranarray(_back(x, single)) for x in factors)


# ---------------------------------------------------------------- matrix functions

def _triangular_root(t):
    diag = np.diag(t)
    if (diag.imag == 0).all() and (diag.real >= 0).all() and (t.imag == 0).all():
        t = t.real
    r = np.diag(np.sqrt(np.diag(t)))
    for gap in range(1, len(t)):
        for i in range(len(t) - gap):
            j = i + gap
            x = t[i, j] - r[i, i+1:j] @ r[i+1:j, j]
            if x != 0:
                r[i, j] = x / (r[i, i] + r[j, j])
    return r


def _matrix_function(a, evaluate):
    if a.ndim > 2:
        if not all(a.shape[:-2]) and evaluate is _triangular_root:
            return np.empty(a.shape, dtype=_lapack_dtype(a))
        return _batch(lambda x: _matrix_function(x, evaluate), (a, 2),
                      wrapped="sqrtm" if evaluate is _triangular_root else "logm")
    if not np.tril(a, -1).any():
        # Already triangular. Schur scaling here could flush a nonzero
        # diagonal entry before taking its root or logarithm.
        t = a.astype(complex)
        result = evaluate(t)
    else:
        t, z = schur(_work(a))
        if t.dtype.kind != "c":
            t, z = rsf2csf(t, z)
        result = z @ evaluate(t) @ _adj(z)
    if a.dtype.kind == "c":
        result = result.astype(complex)
    elif evaluate is _triangular_root:
        # A negative real eigenvalue lies on the branch cut, however
        # small its magnitude. Conjugate pairs alone give a real root.
        d = np.diag(t)
        if not ((d.imag == 0) & (d.real < 0)).any():
            result = result.real
    elif (abs(result.imag) < 1e3 * np.finfo(float).eps).all():
        result = result.real
    return _back(result, _single(a) and evaluate is not _triangular_log)


def sqrtm(A):
    """Principal square root by a triangular recurrence in a Schur basis."""
    a = _validated(A, False)
    if a.ndim < 2:
        raise LinAlgError("The input array must be at least two-dimensional")
    if a.shape[-1] != a.shape[-2]:
        raise LinAlgError("Last 2 dimensions of the array must be square")
    if a.dtype.kind in "fc" and not np.isfinite(a).all():
        if a.ndim > 2:
            return _batch(sqrtm, (a, 2), wrapped="sqrtm")
        d = np.diagonal(a)
        if np.count_nonzero(a) != np.count_nonzero(d):
            raise ValueError("array must not contain infs or NaNs")
        # A diagonal matrix has the roots of its diagonal, infinite ones too.
        # As in SciPy, a NaN there spreads over the entries whose recurrence
        # passes it: (i, j) with a NaN among the diagonal's i to j.
        if (d.real < 0).any():
            d = d.astype(complex)
        d = np.sqrt(_work(d))
        r = np.diag(d)
        lost = np.isnan(d)
        seen = np.cumsum(lost)
        r[np.triu(seen + lost[:, None] > seen[:, None], 1)] = complex(np.nan, np.nan) if d.dtype.kind == "c" else np.nan
        return _back(r, _single(a))
    return _matrix_function(a, _triangular_root)


def _triangular_log(t):
    # Inverse scaling and squaring, then log(T) = 2 atanh((T-I)/(T+I)).
    if not len(t):
        raise ValueError("attempt to get argmax of an empty sequence")
    eye = np.eye(len(t))
    for i in range(len(t)):
        if t[i, i] == 0:
            t[i, i] = 1.e-20
    diag = np.log(np.diag(t))
    scale = 1
    while norm(t - eye, 1) > 0.5:
        root = _triangular_root(t)
        if not np.isfinite(root).all() or np.array_equal(root, t):
            raise LinAlgError("Matrix logarithm did not converge")
        t = root
        scale *= 2
    term = solve_triangular(t + eye, t - eye)
    square = term @ term
    total = term.copy()
    k = 1
    while True:
        term = term @ square
        k += 2
        new = total + term / k
        if not np.isfinite(new).all():
            raise LinAlgError("Matrix logarithm did not converge")
        if np.array_equal(total, new):
            break
        total = new
    total *= 2 * scale
    for i in range(len(t)):
        total[i, i] = diag[i] if total.dtype.kind == "c" else diag[i].real
    return total


def logm(A):
    """Principal matrix logarithm."""
    a = _validated(A)
    _square_or_raise(a, "expected a square matrix")
    return _matrix_function(a, _triangular_log)


def funm(A, func, disp=True):
    """Apply a vectorized scalar function by the Schur-Parlett recurrence."""
    a = _validated(A)
    _square_or_raise(a, "expected square array_like input")
    if a.ndim > 2:
        return _batch(lambda x: funm(x, func, disp), (a, 2), wrapped="funm")
    eps = np.finfo(np.float32 if _single(a) else float).eps
    err = eps

    def evaluate(t):
        nonlocal err
        f = np.diag(func(np.diag(t))).astype(complex)
        sep = abs(t[0, 0])
        for gap in range(1, len(t)):
            for i in range(len(t) - gap):
                j = i + gap
                x = t[i, j] * (f[j, j] - f[i, i])
                x += t[i, i+1:j] @ f[i+1:j, j] - f[i, i+1:j] @ t[i+1:j, j]
                d = t[j, j] - t[i, i]
                sep = min(sep, abs(d))
                f[i, j] = x / d if d else x
        err = min(1, max(eps, eps / (sep or eps) * norm(np.triu(t, 1), 1)))
        return f
    result = _matrix_function(a, evaluate)
    if disp:
        if err > 1000 * eps:
            print("funm result may be inaccurate, approximate err =", err)
        return result
    return result, err


def _trig(A, sine):
    a = np.asarray(A)
    _square_or_raise(a, "expected square array_like input")
    if not all(a.shape[:-2]):
        raise ValueError("`%s` does not support zero-size batches." % ("sinm" if sine else "cosm"))
    plus = expm(1j * a)
    if a.dtype.kind != "c":
        return plus.imag if sine else plus.real
    minus = expm(-1j * a)
    return (plus - minus) / (2j) if sine else (plus + minus) / 2


def sinm(A):
    return _trig(A, True)


def cosm(A):
    return _trig(A, False)


def tanm(A):
    if not all(np.shape(A)[:-2]):
        raise ValueError("`tanm` does not support zero-size batches.")
    return solve(cosm(A), sinm(A))


# ---------------------------------------------------------------- structured matrices



def block_diag(*arrs):
    """Place the matrices along a common diagonal, broadcasting batches."""
    blocks = [np.atleast_2d(x) for x in (arrs or ([],))]
    lead = np.broadcast_shapes(*(a.shape[:-2] for a in blocks))
    shape = (sum(a.shape[-2] for a in blocks), sum(a.shape[-1] for a in blocks))
    result = np.zeros(lead + shape, dtype=np.result_type(*(a.dtype for a in blocks)))
    i = j = 0
    for a in blocks:
        m, n = a.shape[-2:]
        result[..., i:i+m, j:j+n] = a
        i += m
        j += n
    return result


def toeplitz(c, r=None):
    """Matrix with constant diagonals, using c[0] at the origin."""
    c = np.atleast_1d(c)
    r = c.conj() if r is None else np.atleast_1d(r)
    if c.ndim > 1 or r.ndim > 1:
        return _batch(toeplitz, (c, 1), (r, 1))
    values = np.concatenate((c, r[:0:-1]))
    return values[np.arange(len(c))[:, None] - np.arange(len(r))]


def circulant(c):
    """Circulant matrix with first column c."""
    c = np.atleast_1d(c)
    return toeplitz(c, np.concatenate((c[..., :1], c[..., :0:-1]), axis=-1))


def hankel(c, r=None):
    """Constant antidiagonals, first column c and last row r."""
    c = np.ravel(c)
    r = np.zeros_like(c) if r is None else np.ravel(r)
    values = np.concatenate((c, r[1:]))
    return values[np.arange(len(c))[:, None] + np.arange(len(r))]


def hilbert(n):
    i = np.arange(n, dtype=float)
    return 1 / (1 + i[:, None] + i)


def invhilbert(n, exact=False):
    """Inverse Hilbert matrix by the integer binomial formula."""
    choose = _math.comb
    dtype = (np.int64 if n <= 14 else object) if exact else float
    a = np.empty((n, n), dtype=dtype)
    for i in range(n):
        for j in range(i+1):
            x = ((-1)**(i+j) * (i+j+1) * choose(n+i, n-j-1) * choose(n+j, n-i-1)
                 * choose(i+j, i)**2)
            a[i, j] = a[j, i] = x if exact else float(x)
    return a


def companion(a):
    """Companion matrix of polynomial coefficients in descending order."""
    a = np.atleast_1d(a)
    if a.shape[-1] < 2:
        raise ValueError("The length of `a` along the last axis must be at least 2.")
    if (a[..., 0] == 0).any():
        raise ValueError("The first coefficient(s) of `a` (i.e. elements of `a[..., 0]`) must not be zero.")
    row = -a[..., 1:] / a[..., :1]
    n = row.shape[-1]
    m = np.zeros(row.shape + (n,), dtype=row.dtype)
    m[..., 0, :] = row
    m[..., 1:, :] = np.eye(n-1, n)
    return m


def solve_sylvester(a, b, q):
    """The solution X of the Sylvester equation a X + X b = q.

    LinAlgError if the equation is singular to working precision (a and -b
    share an eigenvalue), where SciPy returns numbers; LinAlgWarning if it is
    so nearly singular that the result may not be accurate."""
    from _packs import mateq_mateq
    return mateq_mateq.solve_sylvester(a, b, q)


def solve_continuous_lyapunov(a, q):
    """The solution X of the continuous Lyapunov equation a X + X a^H = q
    (exactly Hermitian if q is). Errors as in solve_sylvester."""
    from _packs import mateq_mateq
    return mateq_mateq.solve_continuous_lyapunov(a, q)


solve_lyapunov = solve_continuous_lyapunov


def solve_discrete_lyapunov(a, q, method=None):
    """The solution X of the discrete Lyapunov equation a X a^H - X + q = 0
    (exactly Hermitian if q is). method, "direct" or "bilinear", is checked,
    but changes nothing: one method does both. Errors as in solve_sylvester."""
    from _packs import mateq_mateq
    return mateq_mateq.solve_discrete_lyapunov(a, q, method)


def solve_continuous_are(a, b, q, r, e=None, s=None, balanced=True):
    """The stabilizing solution X of the continuous-time algebraic Riccati
    equation a^H X e + e^H X a - (e^H X b + s) r^-1 (b^H X e + s^H) + q = 0.

    An X is returned only if it was found to stabilize and its error to be
    small. LinAlgError otherwise: there is no stabilizing solution, or none
    was found that is known to three digits (as for a strongly unstable a with
    few inputs, or X = 0 with q or s not 0)."""
    from _packs import mateq_mateq
    return mateq_mateq.solve_are(False, a, b, q, r, e, s, balanced)


def solve_discrete_are(a, b, q, r, e=None, s=None, balanced=True):
    """The stabilizing solution X of the discrete-time algebraic Riccati
    equation a^H X a - e^H X e - (a^H X b + s) (r + b^H X b)^-1 (b^H X a + s^H)
    + q = 0; r may be singular. Errors as in solve_continuous_are."""
    from _packs import mateq_mateq
    return mateq_mateq.solve_are(True, a, b, q, r, e, s, balanced)


try:
    __import__("_not_yet").install(__name__, "interpolative")
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
