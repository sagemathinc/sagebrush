"""Linear algebra with SciPy 1.18 conventions on Sagebrush's NumPy.

Most single precision inputs use double precision work arrays. Factorizations
can differ from LAPACK in rounding, eigenvalue order and choice of bases.
Overwrite flags permit storage reuse. Banded systems use dense workspace.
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
           "lstsq", "svd", "svdvals", "cholesky", "lu", "lu_factor", "lu_solve", "qr", "expm",
           "solve_triangular", "solve_banded", "solveh_banded", "pinv", "pinvh", "diagsvd", "cho_factor",
           "cho_solve", "rq", "schur", "rsf2csf", "hessenberg", "logm", "sqrtm", "funm", "sinm", "cosm", "tanm",
           "null_space", "orth", "block_diag", "toeplitz", "circulant", "hankel", "hilbert", "invhilbert",
           "companion", "issymmetric", "ishermitian", "bandwidth", "fractional_matrix_power", "polar",
           "eigh_tridiagonal", "eigvalsh_tridiagonal", "eig_banded", "eigvals_banded", "orthogonal_procrustes",
           "subspace_angles", "cholesky_banded", "cho_solve_banded", "matmul_toeplitz", "solve_toeplitz",
           "solve_circulant", "solve_sylvester", "solve_lyapunov", "solve_continuous_lyapunov",
           "solve_discrete_lyapunov", "solve_continuous_are", "solve_discrete_are", "ldl", "hadamard", "pascal",
           "invpascal", "helmert", "leslie", "fiedler", "fiedler_companion", "convolution_matrix", "khatri_rao",
           "clarkson_woodruff_transform", "sinhm", "coshm", "tanhm", "signm", "expm_frechet", "expm_cond",
           "matrix_balance", "cdf2rdf", "qz", "ordqz", "cossin", "qr_multiply", "qr_update", "qr_insert",
           "qr_delete", "find_best_blas_type", "get_blas_funcs", "get_lapack_funcs"]

# scipy.linalg's other public names: listed by dir(), as SciPy's are, but each a miss (the _not_yet module's
# AttributeError, which says it is not in Sagebrush yet), so hasattr() answers False rather than raising
_NOT_YET = ("dft",)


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
    """LAPACK can represent every 8- or 16-bit integer in single precision."""
    return (a.dtype in (np.float32, np.float16, np.complex64)
            or (a.dtype.kind in "biu" and a.dtype.itemsize <= 2))


def _single_pair(a, b):
    return _single(a) and _single(b)


def _solve_dtype(a, b):
    # solve and lstsq promote the common dtype, including bool, to inexact.
    dt = np.result_type(a.dtype, b.dtype)
    return np.float64 if dt.kind in "biu" else dt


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


def _dense_solve(a, b):
    if a.dtype.kind != "c" and b.dtype.kind != "c":
        return np.linalg.solve(_work(a), _work(b))
    if a.ndim > 2 or b.ndim > 2:
        return _batch(_dense_solve, (a, 2), (b, min(b.ndim, 2)))
    factors = _packed_lu(a)
    if (np.diag(factors[0]) == 0).any():
        raise _singular()
    return lu_solve(factors, b, check_finite=False)


# ---------------------------------------------------------------- eigenvalues

def _match(w, target):
    """Pair two computations of the same spectrum without reusing columns."""
    available = list(range(len(w)))
    indices = []
    for value in target:
        j = min(available, key=lambda k: abs(w[k] - value))
        indices.append(j)
        available.remove(j)
    return indices


def _eig_both(a):
    single = _single(a)
    w, v = np.linalg.eig(_work(a))
    w = np.asarray(w).astype(np.complex128)
    v = np.asarray(v)
    if a.dtype.kind != "c" and v.dtype.kind == "c" and not w.imag.any():
        v = v.real.copy()
    # Follow the real double-shift QR deflation order. Keep eigenvectors
    # computed with balancing, particularly for poorly scaled problems.
    if a.dtype.kind != "c" and len(a) > 2:
        t, z = schur(_work(a))
        order = []
        i = 0
        while i < len(t):
            if i+1 < len(t) and t[i+1, i]:
                b = _math.sqrt(abs(t[i, i+1])) * _math.sqrt(abs(t[i+1, i]))
                order.extend([complex(t[i, i], b), complex(t[i, i], -b)])
                i += 2
            else:
                order.append(t[i, i])
                i += 1
        ix = _match(w, order)
        w, v = w[ix], v[:, ix]
        for i in range(len(w)):
            if w[i].imag == 0 and (z[:, i] @ v[:, i]).real < 0:
                v[:, i] *= -1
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
    single = _single(a) if b is None else _single_pair(a, b)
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
    else:
        if b is not None:
            if homogeneous_eigvals and not np.array_equal(b, b[0, 0] * np.eye(len(b))):
                raise _unsupported("homogeneous generalized eigenvalues for this pencil")
            try:
                m = _dense_solve(_work(b), m)
            except LinAlgError:
                raise _unsupported("a nondiagonal pencil with singular b") from None
        w, vr = _eig_both(m)
        alpha, beta = w, np.ones_like(w)
        if b is not None and homogeneous_eigvals:
            beta *= abs(b[0, 0])
            alpha = w * beta
        if left:
            u, vl = _eig_both(_adj(m))
            vl = vl[:, _match(u, w.conj())] if len(w) else vl
            if b is not None:
                vl = _dense_solve(_adj(_work(b)), vl)
                vl /= norm(vl, axis=0)
            elif m.dtype.kind != "c" and len(w):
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
                              "could not be completed and no eigenvalues or eigenvectors were computed." % _pd_info(l)) from None
        m = _structured(m, "her", lower)
        if type == 1:
            tmp = solve_triangular(l, m, lower=True)
            m = _adj(solve_triangular(l, _adj(tmp), lower=True))
        else:
            m = _adj(l) @ m @ l
    if m.dtype.kind == "c":
        t, v = schur(_structured(m, "her", lower))
        ix = np.argsort(np.diag(t).real)
        w, v = np.diag(t).real[ix], v[:, ix]
    else:
        w, v = np.linalg.eigh(m, UPLO="L" if lower else "U")
        if n == 2 and not eigvals_only and subset_by_value is None and subset_by_index is None:
            off = m[1, 0] if lower else m[0, 1]
            if off or (b is None and driver in (None, "evr")):
                v = _symmetric_pair(float(m[0, 0]), float(off), float(m[1, 1]))
    if subset_by_index is not None:
        w, v = w[lo:hi+1], v[:, lo:hi+1]
    if subset_by_value is not None:
        keep = (w > lo) & (w <= hi)
        w, v = w[keep], v[:, keep]
    if eigvals_only:
        return _back(w, single)
    if b is not None:
        v = l @ v if type == 3 else solve_triangular(l, v, trans=2, lower=True)
    return _back(w, single), _back(v, single)


def eigvalsh(a, b=None, *, lower=True, overwrite_a=False, overwrite_b=False, type=1, check_finite=True,
             subset_by_index=None, subset_by_value=None, driver=None):
    """Ascending eigenvalues of the Hermitian problem."""
    if not all(np.shape(a)[:-2]) or (b is not None and not all(np.shape(b)[:-2])):
        raise ValueError("`eigvalsh` does not support zero-size batches.")
    return eigh(a, b, lower=lower, type=type, check_finite=check_finite, subset_by_index=subset_by_index,
                subset_by_value=subset_by_value, driver=driver, eigvals_only=True)


# ---------------------------------------------------------------- inverse, solve, determinant

def _checked_solve(a, b, assume_a, single):
    """Solve each slice and collect condition warnings in one message.
    b=None requests the inverse, including the diagonal-only fast path.
    """
    import _nplinalg
    eps = np.finfo(np.float32 if single else float).eps
    issues = []

    def record(rc):
        if single:
            rc = np.float32(rc)
        issues.append("slice %d has rcond = %s" % (len(issues), float(rc)))

    def one(m, rhs=None):
        m = _work(m)
        general = assume_a in ("gen", "general")
        diagonal = assume_a == "diagonal"
        if assume_a is None:
            below, above = np.tril(m, -1).any(), np.triu(m, 1).any()
            diagonal = not (below or above)
            general = below and above
        if diagonal:
            d = np.diag(m)
            if (d == 0).any():
                raise _singular()
            # A diagonal solve never mixes rows, even with check_finite=False.
            x = np.diag(1. / d) if rhs is None else _work(rhs) / d[:, None]
            ad = abs(d)
            ratio = float(ad.max()) / float(ad.min())
            # SciPy labels the direct ratio as rcond for this driver.
            if ratio > 1 / eps:
                record(ratio)
            return x
        # SciPy's general driver pairs the maximum row sum of A with
        # an estimate of the maximum column sum of its inverse.
        anorm = norm(m, np.inf if general else 1, check_finite=False)
        if rhs is not None and m.dtype.kind != "c" and rhs.dtype.kind != "c":
            x, rc = _nplinalg.solve(m, _work(rhs), anorm)
        else:
            if m.dtype.kind == "c" or (rhs is not None and rhs.dtype.kind == "c"):
                factors = _packed_lu(m)
                if (np.diag(factors[0]) == 0).any():
                    raise _singular()
                inverse = lu_solve(factors, np.eye(len(m)), check_finite=False)
                x = inverse if rhs is None else lu_solve(factors, _work(rhs), check_finite=False)
            else:
                x = inverse = np.linalg.inv(m)
            invnorm = norm(inverse, 1, check_finite=False)
            rc = 1. / invnorm / anorm if invnorm and anorm else 0.
        if rc < eps:
            record(rc)
        return x

    result = _batch(one, (a, 2)) if b is None else _batch(one, (a, 2), (b, 2))
    if issues:
        _warnings.warn("An ill-conditioned matrix detected: " + ",".join(issues) + ".", LinAlgWarning, stacklevel=3)
    return result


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
    m = _structured(a, assume_a, lower)
    try:
        r = _checked_solve(m, None, assume_a, _single(a))
    except LinAlgError:
        raise _singular() from None
    if assume_a == "diagonal":
        # SciPy inverts only the diagonal in the input copy.
        r += np.triu(a, 1) + np.tril(a, -1)
    r = _back(r, _single(a))
    return _reuse(a, r, overwrite_a)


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
    matrix of right-hand sides); LinAlgError if a is singular."""
    a1 = _validated(a, check_finite)
    b1 = _validated(b, check_finite)
    a1 = a1.reshape((1,) * (2 - a1.ndim) + a1.shape) if a1.ndim < 2 else a1
    if a1.shape[-1] != a1.shape[-2]:
        raise ValueError("Expected square matrix, got a1.shape=%s" % (a1.shape,))
    b2 = b1.reshape(-1, 1) if b1.ndim < 2 else b1
    if a1.shape[-1] == 1 and b1.ndim == 1:
        b2 = b1.reshape(1, -1)
    if b2.shape[-2] != a1.shape[-1]:
        raise ValueError("incompatible shapes: a1.shape=%s and b1.shape=%s" % (a1.shape, b2.shape))
    m = _structured(a1, assume_a, lower)
    if transposed:
        if m.dtype.kind == "c" or b1.dtype.kind == "c":
            raise NotImplementedError("scipy.linalg.solve can currently not solve a^T x = b or a^H x = b for complex matrices.")
        m = np.swapaxes(m, -1, -2)
    dt = _solve_dtype(a1, b1)
    single = dt in (np.float32, np.complex64)
    if not a1.size or not b2.size:
        lead = np.broadcast_shapes(a1.shape[:-2], b2.shape[:-2])
        tail = b1.shape if b1.ndim < 2 else b2.shape[-2:]
        return np.empty(lead + tail, dtype=dt)
    # When the input is usable as LAPACK workspace, solve from the
    # factors stored there. Diagonal and triangular solves leave a intact.
    kind = None
    if (overwrite_a and a1.ndim == b2.ndim == 2 and not np.shares_memory(a1, b2) and a1.flags.f_contiguous
            and a1.flags.writeable and a1.dtype == dt):
        kind = _STRUCTURES.get(assume_a)
        if kind is None and np.tril(a1, -1).any() and np.triu(a1, 1).any():
            kind = "pos" if np.array_equal(a1, _adj(a1)) else "gen"
    try:
        if kind == "gen":
            factors = _packed_lu(a1, True)
            if (np.diag(factors[0]) == 0).any():
                raise _singular()
            x = lu_solve(factors, b2, trans=int(transposed), check_finite=False)
        elif kind == "pos":
            try:
                factors = cho_factor(a1, lower, overwrite_a=True, check_finite=False)
            except LinAlgError:
                # An automatically detected Hermitian matrix may be indefinite.
                x = _checked_solve(m, b2, assume_a, single)
            else:
                x = cho_solve(factors, b2, check_finite=False)
        else:
            x = _checked_solve(m, b2, assume_a, single)
        if b1.ndim < 2:
            x = x.reshape(x.shape[:-2] + (b1.size,))
    except LinAlgError:
        if a1.size == 1:
            raise LinAlgError("A singular matrix detected.") from None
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
    return _reuse(b, _back(_tri_solve(t, x, lower), _single_pair(a, b)), overwrite_b)


def _banded(ab, b, bands, lower, check_finite, overwrite_b=False):
    ab, b = _validated(ab, check_finite), _validated(b, check_finite)
    if ab.ndim > 2 or b.ndim > 2:
        return _batch(lambda a, x: _banded(a, x, bands, lower, False), (ab, 2), (b, min(b.ndim, 2)))
    ab = np.atleast_2d(ab)
    rows, n = ab.shape
    if not b.ndim or n != b.shape[0]:
        raise ValueError("shapes of ab and b are not compatible.")
    if bands is None:
        if n == 1 and rows == 2:
            raise ValueError("unexpected array size: new_size=1, got array with arr_size=0\n")
        l, u = (rows - 1, 0) if lower else (0, rows - 1)
    else:
        l, u = bands
        if l + u + 1 != rows:
            raise ValueError("invalid values for the number of lower and upper diagonals: "
                             "l+u+1 (%d) does not equal ab.shape[0] (%d)" % (l + u + 1, rows))
        if min(l, u) < 0:
            raise ValueError("negative bandwidth")
        # General banded solves convert the operands independently.
        if ab.dtype.kind in "biu":
            ab = ab.astype(float)
        if b.dtype.kind in "biu":
            b = b.astype(float)
        if n == 1 and b.size:
            x = b.copy()
            x /= ab[u, 0]
            return _reuse(b, x, overwrite_b)
    a = np.zeros((n, n), dtype=ab.dtype)
    for j in range(n):
        start, stop = max(j - u, 0), min(j + l + 1, n)
        a[start:stop, j] = ab[start + u - j:stop + u - j, j]
    if bands is None:
        try:
            f = cho_factor(a, lower, check_finite=False)
        except LinAlgError:
            raise LinAlgError("%dth leading minor not positive definite" %
                              _pd_info(_work(a if lower else _adj(a)))) from None
        return cho_solve(f, b, overwrite_b=overwrite_b, check_finite=False)
    try:
        return solve(a, b, overwrite_b=overwrite_b, check_finite=False)
    except LinAlgError:
        raise LinAlgError("singular matrix") from None


def solve_banded(l_and_u, ab, b, overwrite_ab=False, overwrite_b=False, check_finite=True):
    """Solve with ab[u + i - j, j] storing a[i, j]."""
    return _banded(ab, b, l_and_u, False, check_finite, overwrite_b)


def solveh_banded(ab, b, overwrite_ab=False, overwrite_b=False, lower=False, check_finite=True):
    """Solve a positive definite Hermitian system given one band triangle."""
    return _banded(ab, b, None, lower, check_finite, overwrite_b)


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


def _deprecated_dtype(name, a):
    _warnings.warn("Calling %s with arguments of dtype=%s (a.dtype.char = '%s') is deprecated in SciPy 1.18.0 "
                   "and will be removed in SciPy 1.20.0. Please cast array inputs to one of np.float{32,64} "
                   "or np.complex{64,128} manually." % (name, a.dtype, a.dtype.char),
                   DeprecationWarning, stacklevel=3)


def det(a, overwrite_a=False, check_finite=True):
    """The determinant of the square matrix a (an array of them for a stack)."""
    a = np.asarray(a)
    if a.dtype.kind in "OUS":
        _deprecated_dtype("linalg.det", a)
    else:
        a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("The input array must be at least two-dimensional.")
    if a.shape[-1] != a.shape[-2]:
        raise ValueError("Last 2 dimensions of the array must be square but received shape %s." % (a.shape,))
    if a.dtype.kind in "OUS":
        raise TypeError("The dtype %s cannot be cast to float(32, 64) or complex(64, 128)." % a.dtype)
    if not a.size:
        r = np.ones(a.shape[:-2], dtype=np.complex128 if a.dtype.kind == "c" else np.float64)
        return r[()]
    # Singleton determinants preserve the sign of zero. A singular LU
    # returns positive zero regardless of the row permutation.
    if a.shape[-1] == 1:
        return _work(a)[..., 0, 0]
    if a.dtype.kind == "c":
        def complex_det(x):
            f, perm = _lu_one(_work(x))
            d = np.diag(f)
            if (d == 0).any():
                return np.complex128(0j)
            swaps = sum(i > j for k, i in enumerate(perm) for j in perm[k+1:])
            return np.prod(d) * (-1)**swaps
        return _batch(complex_det, (a, 2))
    # (as SciPy's: the product of U's diagonal from the LU factorization, in order, and the permutation's sign;
    # numpy.linalg.det's own product rounds otherwise, det([[2, 0], [0, 4]]) not 8.0)
    import _nplinalg
    n = a.shape[-1]
    stack = _work(a).reshape((-1, n, n))
    out = []
    for i in range(stack.shape[0]):
        d, _perm, sign, info, _blocked = _nplinalg.lu_factors(np.ascontiguousarray(stack[i]), False, False, False, True, True)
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

def _finite_norm(a, r):
    """a vector's 2-norm, without the overflow or underflow of squaring: r if
    it is finite and not lost to underflow, else math.hypot's"""
    if r == r and r != _math.inf and (r >= _math.sqrt(np.finfo(float).tiny) or not a.any()):
        return float(r)
    return _math.hypot(*(abs(complex(v)) if a.dtype.kind == "c" else float(v) for v in a.tolist()))


def norm(a, ord=None, axis=None, keepdims=False, check_finite=True):
    """A matrix or vector norm, as numpy.linalg.norm's (ord, axis and keepdims
    as there); an Inf or NaN is refused unless check_finite is False."""
    a = np.asarray(a)
    if a.dtype.kind in "OUS":
        _deprecated_dtype("norm", a)
        if a.dtype.kind == "O" and not all(isinstance(x, (int, float)) for x in a.ravel().tolist()):
            raise _unsupported("norm of non-real Python objects")
        return np.linalg.norm(a.astype(float), ord=ord, axis=axis, keepdims=keepdims)
    a = _validated(a, check_finite)
    if a.size and a.dtype.char in "fdFD" and axis is None and not keepdims:
        # (SciPy's LAPACK and BLAS paths, which give a Python float: a vector's 2-norm, a matrix's 1- and Inf-norms)
        if a.ndim == 1 and ord in (None, 2):
            # BLAS snrm2/scnrm2 return a single rounded norm. Squaring
            # in single precision can lose most of a subnormal product.
            if a.dtype in (np.float32, np.complex64):
                return float(np.float32(np.linalg.norm(_work(a))))
            return _finite_norm(a, np.linalg.norm(a))
        if a.ndim == 2 and ord in (1, np.inf):
            return float(np.linalg.norm(a, ord))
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


def lstsq(a, b, cond=None, overwrite_a=False, overwrite_b=False, check_finite=True, lapack_driver=None):
    """The least-squares solution x of a @ x = b, as (x, residues, rank, s):
    residues the squared 2-norms of b - a @ x's columns for tall systems
    (NaN if deficient), s the singular values. With gelsy the residues are
    empty and s is None."""
    if lapack_driver not in (None, "gelsd", "gelsy", "gelss"):
        raise ValueError('LAPACK driver "%s" is not found' % (lapack_driver,))
    if not hasattr(a, "shape"):
        raise _unsupported("lstsq with a coefficient matrix without a shape attribute")
    a1 = _validated(a, check_finite)
    b1 = np.atleast_1d(_validated(b, check_finite))
    if a1.ndim < 2:
        raise ValueError("Input array a should be at least 2D, got {a.shape = }")
    dt = _solve_dtype(a1, b1)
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
    if m == 0 or n == 0:
        res = np.linalg.norm(b1.astype(dt), axis=0)**2 if n == 0 else np.empty(0)
        return np.zeros((n,) + b1.shape[1:], dtype=dt), res, 0, np.empty(0)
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
    if cond is not None and cond < 0:
        raise ValueError("Expected rcond >= 0.")
    single = dt in (np.float32, np.complex64)
    # (the default cutoff is the machine epsilon of the precision SciPy solves in)
    rcond = cond if cond is not None else np.finfo(np.float32 if single else np.float64).eps
    if lapack_driver == "gelsy":
        # Rank-revealing QR followed by the minimum-norm solution of the
        # retained rows. Estimate conditioning on the leading triangular blocks.
        q, r, p = qr(_work(a1), mode="economic", pivoting=True)
        rank = _qr_rank(r, rcond)
        target = _adj(q[:, :rank]) @ _work(b1)
        basis, tri = qr(_adj(r[:rank]), mode="economic")
        y = solve_triangular(tri, target, trans=2)
        x = (basis @ y)[np.argsort(p)]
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
                raise LinAlgError("Internal potrf return info = [%d] for slices [%d]." % (_pd_info(m), i)) from None
        raise
    return _reuse(a1, _back(r, _single(a1)), overwrite_a, allow_c=True)


def _lu_one(m):
    """Packed factors and the input row now at each row."""
    if m.dtype.kind == "c" or _single(m):
        # Form the Schur complement one column and one row at a time.
        # As in the real double kernel, subtract the complete dot product.
        # Keep the pivot comparison in the LAPACK precision.
        f = m.astype(_lapack_dtype(m))
        perm = list(range(len(f)))
        for i in range(min(f.shape)):
            if i:
                f[i:, i] -= f[i:, :i] @ f[:i, i]
            col = f[i:, i]
            j = i + int(np.argmax(abs(col.real) + abs(col.imag)))
            if i != j:
                f[[i, j]] = f[[j, i]]
                perm[i], perm[j] = perm[j], perm[i]
            if i:
                f[i, i+1:] -= f[i, :i] @ f[:i, i+1:]
            if abs(f[i, i]) >= np.finfo(f.real.dtype).tiny:
                f[i+1:, i] *= 1. / f[i, i]
            elif f[i, i] != 0:
                f[i+1:, i] /= f[i, i]
        return f, perm
    import _nplinalg
    lu_, perm, _sign, info, _blocked = _nplinalg.lu_factors(
        np.ascontiguousarray(m, dtype=np.float64), False, True, False, False, True)
    if info == -1:
        raise _unsupported("lu of a matrix with an Inf or NaN (check_finite=False)")
    return np.asarray(lu_), [int(p) for p in np.asarray(perm).tolist()]


def lu(a, permute_l=False, overwrite_a=False, check_finite=True, p_indices=False):
    """The LU factorization with partial pivoting a = p @ l @ u, as (p, l, u):
    l unit lower triangular (m x k), u upper triangular (k x n), k =
    min(m, n); (pl, u) with pl = p @ l for permute_l=True, and p as row
    indices (a = l[p] @ u) for p_indices=True."""
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("The input array must be at least two-dimensional.")
    single = _single(a)
    M, N = a.shape[-2:]
    K = min(M, N)
    lead = a.shape[:-2]
    if not a.size:
        l, u = _work(a)[..., :K], _work(a)[..., :K, :]
        if permute_l:
            return _back(l, single), _back(u, single)
        p = np.empty(lead + (0,), dtype=np.int32) if p_indices else _back(np.empty(lead + (0, 0)), single)
        return p, _back(l, single), _back(u, single)
    stack = a.reshape((-1, M, N))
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
    eye = np.eye(M, dtype=L.dtype if M == N == 1 else float)
    Pm = np.array([eye[p].T for p in P]).reshape(lead + (M, M))
    return _back(Pm, single), _back(L, single), _back(U, single)


def lu_factor(a, overwrite_a=False, check_finite=True):
    """The packed LU factorization of a, as (lu, piv) for lu_solve: lu holds
    l below the diagonal (its unit diagonal not stored) and u on and above
    it; row i was interchanged with row piv[i]."""
    a = _validated(a, check_finite)
    if a.ndim > 2:
        return _batch(lambda m: lu_factor(m, check_finite=False), (a, 2), wrapped="lu_factor")
    if not a.size:
        return np.empty_like(a), np.zeros(0, dtype=np.int32)
    if a.ndim < 2:
        # A vector is one column for pivoting. Keep its original rank.
        f, piv = lu_factor(a.reshape(-1, 1), check_finite=False)
        return _reuse(a, f.reshape(a.shape), overwrite_a), piv
    factors = _packed_lu(a, overwrite_a)
    zeros = np.nonzero(np.diag(factors[0]) == 0)[0]
    if zeros.size:
        _warnings.warn("Diagonal number %d is exactly zero. Singular matrix." % (int(zeros[0])+1),
                       LinAlgWarning, stacklevel=2)
    return factors


def _packed_lu(a, overwrite_a=False):
    M, N = a.shape
    f, perm = _lu_one(a)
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
    return _reuse(a, _back(f, _single(a)), overwrite_a), np.array(piv, dtype=np.int32)


def lu_solve(lu_and_piv, b, trans=0, overwrite_b=False, check_finite=True):
    """The solution x of a @ x = b (trans=0) or a.T @ x = b (trans=1 or 2)
    from lu_factor's (lu, piv) of the square a."""
    lu_, piv = lu_and_piv
    lu_ = _validated(lu_, check_finite)
    b1 = _validated(b, check_finite)
    if trans not in (0, 1, 2):
        raise ValueError("trans must be 0, 1 or 2")
    if lu_.ndim > 2:
        return _batch(lambda f, p, x: lu_solve((f, p), x, trans, check_finite=False),
                      (lu_, 2), (np.asarray(piv), 1), (b1, min(2, b1.ndim)), wrapped="lu_solve")
    if lu_.ndim != 2 or lu_.shape[0] != lu_.shape[1]:
        raise _unsupported("lu_solve with factors that are not of a square matrix")
    n = lu_.shape[0]
    # (b of 3 or more dimensions is a stack of (n, k) right-hand sides, its last two axes, as SciPy's)
    core = b1.shape[-2:] if b1.ndim > 2 else b1.shape
    if core[:1] != (n,):
        raise ValueError("Shapes of lu %s and b %s are incompatible" % (lu_.shape, core))
    if n == 0:
        return _work(b1)
    f = _work(lu_)
    if trans == 2:
        f = f.conj()
    moved = np.moveaxis(b1, -2, 0) if b1.ndim > 2 else b1
    x = moved.astype(np.result_type(f.dtype, b1.dtype)).reshape(n, -1).copy()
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
    return _reuse(b1, _back(x, _single_pair(lu_, b1)), overwrite_b)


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


def qr(a, overwrite_a=False, lwork=None, mode="full", pivoting=False, check_finite=True):
    """QR decomposition, with optional column pivoting (a[:, p] = q @ r)."""
    if mode not in ("full", "qr", "r", "raw", "economic"):
        raise ValueError("Mode argument should be one of ['full', 'qr', 'r', 'raw', 'economic']")
    a = _validated(a, check_finite)
    if a.ndim < 2:
        raise ValueError("Expected at least a 2-D array")
    m, n = a.shape[-2:]
    k = min(m, n)
    if lwork not in (None, -1) and lwork <= m:
        raise ValueError("lwork should be None, -1 or > M, got %s" % lwork)
    if not all(a.shape[:-2]):
        lead, dt = a.shape[:-2], _lapack_dtype(a)
        r = np.empty(lead + (k if mode in ("economic", "raw") else m, n), dtype=dt)
        if mode == "raw":
            factors = ((np.empty(a.shape, dtype=dt), np.empty(lead + (k,), dtype=dt)), r)
        elif mode == "r":
            factors = (r,)
        else:
            factors = (np.empty(lead + (m, k if mode == "economic" else m), dtype=dt), r)
        return factors + (np.arange(n, dtype=np.int32),) if pivoting else factors
    if a.ndim > 2:
        return _batch(lambda x: qr(x, mode=mode, pivoting=pivoting, check_finite=False), (a, 2))
    single = _single(a)
    if pivoting:
        import _nplinalg
        h, taus, p, q = _nplinalg.scipy_qr(_work(a), False, mode)
    elif a.dtype.kind != "c":
        packed, taus = np.linalg.qr(_work(a), mode="raw")
        h = packed.T
    else:
        h = _work(a)
        taus = np.empty(k, dtype=h.dtype)
        for i in range(k):
            beta, tau, v = _reflector(h[i:, i])
            _left(h[i:, i+1:], v, tau)
            h[i, i], h[i+1:, i], taus[i] = beta, v[1:], tau
    r = _back(np.triu(h[:k] if mode in ("economic", "raw") else h), single)
    if mode == "raw":
        factors = ((_back(h, single), _back(taus, single)), r)
    elif mode == "r":
        factors = (r,)
    elif pivoting:
        factors = (_back(q, single), r)
    else:
        q = np.eye(m, k if mode == "economic" else m, dtype=h.dtype)
        for i in reversed(range(k)):
            v = h[i:, i].copy()
            v[0] = 1
            _left(q[i:, i:], v, taus[i].conjugate())
        factors = (_back(q, single), r)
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
    if a.size and lwork not in (None, -1) and (lwork < m or (mode == "full" and lwork < n)):
        routine = "gerqf" if lwork < m else ("ungrq" if a.dtype.kind == "c" else "orgrq")
        raise _flapack_error("(lwork>=m||lwork==-1) failed for 1st keyword lwork: %s%s:lwork=%s"
                    % (_lapack_prefix(a), routine, lwork))

    import _nplinalg
    h, _, _, q = _nplinalg.scipy_qr(_work(a), True, mode)
    if mode == "economic" and m < n:
        h = h[:, n - m:]
    r = _back(np.triu(h, h.shape[1] - m), _single(a))
    if mode == "r":
        return r
    return r, _back(q, _single(a))


# ---------------------------------------------------------------- expm

# (Pade approximants' coefficients b_0..b_m of degree m, and the largest 1-norm each is used for: Higham 2005,
# Table 2.3 and Algorithm 2.3)
_PADE = {
    3: (120., 60., 12., 1.),
    5: (30240., 15120., 3360., 420., 30., 1.),
    7: (17297280., 8648640., 1995840., 277200., 25200., 1512., 56., 1.),
    9: (17643225600., 8821612800., 2075673600., 302702400., 30270240., 2162160., 110880., 3960., 90., 1.),
    13: (64764752532480000., 32382376266240000., 7771770303897600., 1187353796428800., 129060195264000.,
         10559470521600., 670442572800., 33522128640., 1323241920., 40840800., 960960., 16380., 182., 1.),
}
_THETA = ((3, 1.495585217958292e-2), (5, 2.539398330063230e-1), (7, 9.504178996162932e-1),
          (9, 2.097847961257068e0))
_THETA13 = 5.371920351148152e0


def _expm_one(A):
    n = A.shape[0]
    if n == 1:
        return np.exp(A)
    if not np.isfinite(A).all():
        if not np.triu(A, 1).any() and not np.tril(A, -1).any():
            return np.diag(np.exp(np.diag(A)))
        # Casting a real NaN to complex would silently zero the sine.
        invalid = complex(np.nan, np.nan) if A.dtype.kind == "c" else np.nan
        return np.full(A.shape, invalid, dtype=A.dtype)
    off = A - np.diag(np.diag(A))
    if not off.any():
        return np.diag(np.exp(np.diag(A))).astype(A.dtype)
    I = np.eye(n, dtype=A.dtype)
    nrm = float(np.abs(A).sum(axis=0).max())
    # Avoid overscaling nonnormal matrices: ||A|| may dwarf the growth
    # of the powers in the Pade series. Use the fourth and sixth roots
    # (Al-Mohy and Higham) when their products are safe to form.
    if nrm > _THETA13:
        if nrm > np.finfo(float).max / _PADE[13][0]:
            raise _unsupported("expm with overflowing Pade coefficients")
        with np.errstate(over="ignore", invalid="ignore"):
            a2 = A @ A
            a4 = a2 @ a2
            a6 = a4 @ a2
        if np.isfinite(a4).all() and np.isfinite(a6).all():
            nrm = max(float(abs(a4).sum(axis=0).max()) ** .25,
                      float(abs(a6).sum(axis=0).max()) ** (1/6))
        del a2, a4, a6
    for m, theta in _THETA:
        if nrm <= theta:
            b = _PADE[m]
            P = [I, A @ A]
            while len(P) < (m + 1) // 2:
                P.append(P[-1] @ P[1])
            U = A @ sum(b[2 * k + 1] * P[k] for k in range(len(P)))
            V = sum(b[2 * k] * P[k] for k in range(len(P)))
            return _dense_solve(V - U, V + U)
    s = max(0, int(_math.ceil(_math.log2(nrm / _THETA13))))
    lower = not np.triu(A, 1).any()
    triangular = lower or not np.tril(A, -1).any()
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
    if triangular:
        # Suppress fill from pivoting in the Padé solve before squaring.
        R = np.tril(R) if lower else np.triu(R)
        d = np.diag(original)
    for step in range(s, -1, -1):
        if step < s:
            R = R @ R
        if triangular:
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


def expm(A):
    """The matrix exponential of the square matrix A (of each, for a stack):
    scaling and squaring with a Pade approximant."""
    a = np.asarray(A)
    if a.dtype == object:
        a = a.astype(np.float64)
    if a.dtype.kind not in "biufc":
        raise TypeError("ufunc 'exp' not supported for the input types, and the inputs could not be safely coerced "
                        "to any supported types according to the casting rule ''safe''")
    if a.ndim < 2:
        if a.size == 1:
            a = a.reshape(1, 1)
        else:
            raise LinAlgError("The input array must be at least two-dimensional")
    if a.shape[-1] != a.shape[-2]:
        raise LinAlgError("Last 2 dimensions of the array must be square")
    if a.size and a.shape[-1] == 1 and a.dtype.kind in "biu":
        if a.dtype.itemsize == 1:
            raise _unsupported("expm with a float16 result")
        if a.dtype.itemsize == 2:
            raise _unsupported("expm with a float32 exponential of 16-bit integers")
    single = a.dtype in (np.float32, np.float16, np.complex64)
    w = _work(a)
    n = a.shape[-1]
    if not w.size:
        return _back(w, single)
    stack = w.reshape((-1, n, n))
    out = np.array([_expm_one(stack[i]) for i in range(stack.shape[0])]).reshape(a.shape)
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

    # Exchange adjacent blocks A, B by orthogonalizing the invariant
    # subspace [X; I] of B, A X - X B = -C. Each block has order 1 or 2.
    i = count = 0
    skipped = []
    while i < len(t):
        k = 2 if real and i+1 < len(t) and t[i+1, i] != 0 else 1
        w = complex(t[i, i])
        if k == 2:
            w += 1j * _math.sqrt(abs(t[i, i+1])) * _math.sqrt(abs(t[i+1, i]))
        if selected(w) or (k == 2 and selected(w.conjugate())):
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
            count += k
        else:
            skipped.append(k)
        i += k
    if real:
        _standardize(t, z)
    return count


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
        t, z = _ceigvals1(a.astype(complex).tolist(), len(a), True, schur=True)
    else:
        import _nplinalg
        w = _work(a)
        scale = _lapack_scale(w)
        t, z = _nplinalg.real_schur(w / scale)
        _standardize(t, z)
        t *= scale
    count = _order_schur(t, z, sort) if sort is not None else None
    single = _single(a) and a.dtype.kind not in "iu"
    pair = _reuse(a, _back(t, single), overwrite_a), _back(z, single)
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
    single = _single(a) and a.dtype.kind not in "iu"
    if evaluate is _triangular_root:
        single = a.dtype in (np.float32, np.complex64)
    return _back(result, single and evaluate is not _triangular_log)


def sqrtm(A):
    """Principal square root by a triangular recurrence in a Schur basis."""
    a = _validated(A, False)
    if a.ndim < 2:
        if a.size == 1:
            raise _unsupported("sqrtm of a scalar or singleton vector")
        raise LinAlgError("The input array must be at least two-dimensional")
    if a.shape[-1] != a.shape[-2]:
        raise LinAlgError("Last 2 dimensions of the array must be square")
    if a.shape[-1] == 1 and a.size:
        if a.dtype.kind != "c" and (a < 0).any():
            a = a.astype(_lapack_dtype(a, force_complex=True))
        elif a.dtype.kind in "biu":
            if a.dtype.itemsize == 1:
                raise _unsupported("sqrtm with a float16 result")
            a = a.astype(_lapack_dtype(a))
        return np.sqrt(a)
    if not np.isfinite(a).all():
        raise _unsupported("sqrtm of a nonfinite matrix larger than 1 by 1")
    if not a.size and a.dtype.kind in "biu":
        a = _work(a)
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
    if a.size and a.dtype in (np.float32, np.complex64, np.bool_) and (a != np.eye(a.shape[-1])).any():
        raise _unsupported("logm with single precision intermediate results")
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
    a = np.asarray(A)
    if a.ndim >= 2 and a.dtype in (np.float32, np.complex64) and (np.tril(a, -1).any() or np.triu(a, 1).any()):
        raise _unsupported("tanm of a nondiagonal single precision matrix")
    return solve(cosm(a), sinm(a))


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
        return _batch(toeplitz, (c, 1), (r, 1), wrapped="_toeplitz")
    values = np.concatenate((c, r[:0:-1]))
    return values[np.arange(len(c))[:, None] - np.arange(len(r))]


def circulant(c):
    """Circulant matrix with first column c."""
    c = np.atleast_1d(c)
    if not all(c.shape[:-1]):
        return np.empty(c.shape + c.shape[-1:], dtype=c.dtype)
    return toeplitz(c, np.concatenate((c[..., :1], c[..., :0:-1]), axis=-1))


def hankel(c, r=None):
    """Constant antidiagonals, first column c and last row r."""
    c = np.asarray(c)
    r = np.zeros_like(c) if r is None else np.asarray(r)
    if not r.ndim:
        raise IndexError("too many indices for array: array is 0-dimensional, but 1 were indexed")
    if not c.ndim:
        raise ValueError("zero-dimensional arrays cannot be concatenated")
    c, r = c.ravel(), r.ravel()
    values = np.concatenate((c, r[1:]))
    return values[np.arange(len(c))[:, None] + np.arange(len(r))]


def hilbert(n):
    if not hasattr(n, "__index__"):
        raise TypeError("slice indices must be integers or None or have an __index__ method")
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


# ---------------------------------------------------------------- symmetry and spectral functions

def _symmetric(a, hermitian, atol, rtol):
    a = np.asarray(a)
    if a.ndim < 2:
        raise ValueError("Input array must be a 2D NumPy array.")
    if a.ndim > 2:
        name = "ishermitian" if hermitian else "issymmetric"
        return _batch(lambda x: _symmetric(x, hermitian, atol, rtol), (a, 2), wrapped=name)
    _square_or_raise(a, "Input array must be square.")
    other = _adj(a) if hermitian else a.T
    if (atol is not None or rtol is not None) and a.dtype.kind in "fc":
        return bool(np.allclose(a, other, atol=atol or 0., rtol=rtol or 0.))
    if hermitian and a.dtype.kind == "c" and not np.array_equal(np.diag(a), np.diag(other)):
        return False
    # The exact comparison skips the diagonal, even for NaNs.
    return bool(np.array_equal(np.triu(a, 1), np.triu(other, 1)))


def issymmetric(a, atol=None, rtol=None):
    return _symmetric(a, False, atol, rtol)


def ishermitian(a, atol=None, rtol=None):
    return _symmetric(a, True, atol, rtol)


def bandwidth(a):
    """Distances of the outermost nonzero diagonals from the main diagonal."""
    a = np.asarray(a)
    if a.ndim < 2:
        raise ValueError("Input array must be at least 2D.")
    if a.ndim > 2:
        return _batch(bandwidth, (a, 2), wrapped="bandwidth")
    i, j = np.nonzero(a)
    if not len(i):
        return 0, 0
    return max(0, int((i-j).max())), max(0, int((j-i).max()))


def fractional_matrix_power(A, t):
    """Integer powers and the principal real power of a Hermitian matrix."""
    a = _validated(A)
    _square_or_raise(a, "expected square array_like input")
    if a.ndim > 2:
        return _batch(lambda x: fractional_matrix_power(x, t), (a, 2), wrapped="fractional_matrix_power")
    if int(t) == t:
        return np.linalg.matrix_power(a, int(t))
    if not ishermitian(a):
        raise _unsupported("fractional_matrix_power of a non-Hermitian matrix")
    if a.dtype in (np.float32, np.complex64) and bandwidth(a) != (0, 0):
        raise _unsupported("fractional_matrix_power requiring single precision Schur factors")
    w, v = eigh(_work(a))
    if w.size and (abs(w) <= len(w) * np.finfo(float).eps * abs(w).max()).any():
        raise _unsupported("fractional_matrix_power near a zero eigenvalue")
    if (w < 0).any():
        w = w.astype(complex)
    return (v * (w ** t)) @ _adj(v)


def polar(a, side="right"):
    """Polar decomposition from the thin SVD."""
    if side not in ("right", "left"):
        raise ValueError("`side` must be either 'right' or 'left'")
    a = _validated(a)
    if a.ndim < 2:
        raise ValueError("`a` must be a 2-D array.")
    if a.ndim > 2:
        return _batch(lambda x: polar(x, side), (a, 2), wrapped="polar")
    u, s, vh = svd(a, full_matrices=False)
    basis = u if side == "left" else _adj(vh)
    return u @ vh, (basis * s) @ _adj(basis)


def _selected_eigh(a, only, select, bounds, lower):
    if select in ("a", "all", 0):
        bounds = None
    elif select not in ("i", "index", 2, "v", "value", 1):
        raise ValueError("invalid argument for select")
    elif np.shape(bounds) != (2,) or bounds[0] > bounds[1]:
        raise ValueError("select_range must be a 2-element array-like in nondecreasing order")
    by_index = select in ("i", "index", 2)
    if by_index and np.asarray(bounds).dtype.kind not in "iu":
        dt = np.asarray(bounds).dtype
        raise ValueError('when using select="i", select_range must contain integers, got dtype %s (%s)' %
                         (dt, dt.char))
    if by_index and (bounds[0] < 0 or bounds[1] >= len(a)):
        raise ValueError("select_range out of bounds")
    return eigh(a, lower=lower, eigvals_only=only, driver="evd" if bounds is None else None,
                subset_by_index=bounds if by_index else None,
                subset_by_value=None if by_index else bounds)


def eigh_tridiagonal(d, e, eigvals_only=False, select="a", select_range=None, check_finite=True,
                     tol=0., lapack_driver="auto"):
    """Symmetric tridiagonal eigenproblem, using dense workspace."""
    d, e = _validated(d, check_finite), _validated(e, check_finite)
    if d.ndim > 1 or e.ndim > 1:
        return _batch(lambda x, y: eigh_tridiagonal(x, y, eigvals_only, select, select_range, False,
                                                    tol, lapack_driver), (d, 1), (e, 1), wrapped="eigh_tridiagonal")
    if d.dtype.kind == "c" or e.dtype.kind == "c":
        raise TypeError("Only real arrays currently supported")
    if d.ndim != 1 or e.ndim != 1:
        raise ValueError("expected a 1-D array")
    if len(d) != len(e)+1:
        raise ValueError("d (%d) must have one more element than e (%d)" % (len(d), len(e)))
    drivers = ("auto", "stemr", "sterf", "stebz", "stev", "stevd")
    if lapack_driver not in drivers:
        raise ValueError("lapack_driver must be one of %s, got %s" % (drivers, lapack_driver))
    if tol or lapack_driver != "auto":
        raise _unsupported("eigh_tridiagonal with explicit tolerance or LAPACK driver")
    if len(d) == 1 and select == "a":
        return d.copy() if eigvals_only else (d.copy(), np.eye(1, dtype=d.dtype))
    a = np.diag(d.astype(_lapack_dtype(d, e))) + np.diag(e, -1)
    return _selected_eigh(a, eigvals_only, select, select_range, True)


def eigvalsh_tridiagonal(d, e, select="a", select_range=None, check_finite=True, tol=0., lapack_driver="auto"):
    return eigh_tridiagonal(d, e, True, select, select_range, check_finite, tol, lapack_driver)


def _unpack_band(ab, lower):
    rows, n = ab.shape
    a = np.zeros((n, n), dtype=ab.dtype)
    for k in range(min(rows, n)):
        i = np.arange(n-k)
        if lower:
            a[i+k, i] = ab[k, :n-k]
        else:
            a[i, i+k] = ab[rows-1-k, k:]
    return a


def eig_banded(a_band, lower=False, eigvals_only=False, overwrite_a_band=False, select="a",
               select_range=None, max_ev=0, check_finite=True):
    """Hermitian band eigenproblem, using dense workspace."""
    ab = _validated(a_band, check_finite)
    if ab.ndim > 2:
        return _batch(lambda x: eig_banded(x, lower, eigvals_only, False, select, select_range, max_ev, False),
                      (ab, 2), wrapped="eig_banded")
    if max_ev or ab.ndim != 2 or not ab.shape[0]:
        raise _unsupported("eig_banded with max_ev or malformed band storage")
    return _selected_eigh(_unpack_band(ab, lower), eigvals_only, select, select_range, lower)


def eigvals_banded(a_band, lower=False, overwrite_a_band=False, select="a", select_range=None, check_finite=True):
    return eig_banded(a_band, lower, True, overwrite_a_band, select, select_range, check_finite=check_finite)


def orthogonal_procrustes(A, B, check_finite=True):
    a, b = _validated(A, check_finite), _validated(B, check_finite)
    if a.ndim > 2 or b.ndim > 2:
        return _batch(orthogonal_procrustes, (a, 2), (b, 2), wrapped="orthogonal_procrustes")
    if a.ndim != 2:
        raise ValueError("expected ndim to be 2, but observed %d" % a.ndim)
    if a.shape != b.shape:
        raise ValueError("the shapes of A and B differ (%s vs %s)" % (a.shape, b.shape))
    u, s, vh = svd(_adj(a) @ b)
    return u @ vh, s.sum()


def subspace_angles(A, B):
    """Principal angles, computing small angles from the orthogonal residual."""
    a, b = _validated(A), _validated(B)
    if a.ndim > 2 or b.ndim > 2:
        return _batch(subspace_angles, (a, 2), (b, 2), wrapped="subspace_angles")
    for x in (a, b):
        if x.ndim != 2:
            raise ValueError("expected 2D array, got shape %s" % (x.shape,))
    if len(a) != len(b):
        raise ValueError("A and B must have the same number of rows, got %d and %d" % (len(a), len(b)))
    u, v = orth(a), orth(b)
    if u.shape[1] < v.shape[1]:
        u, v = v, u
    cross = _adj(u) @ v
    c = svdvals(cross)[::-1]
    s = svdvals(v - u @ cross)
    # In mixed spectra SciPy may recover near-zero angles by arccos.
    # A one-ulp change in the cosine can then cost sqrt(eps) radians.
    if c.size and c[0] < _math.sqrt(.5) and s[-1] < _math.sqrt(np.finfo(s.dtype).eps):
        raise _unsupported("subspace_angles with both large and numerically zero angles")
    return np.where(c >= _math.sqrt(.5), np.arcsin(np.minimum(s, 1)), np.arccos(np.minimum(c, 1)))


# ---------------------------------------------------------------- structured solvers

def cholesky_banded(ab, overwrite_ab=False, lower=False, check_finite=True):
    """Factor a positive definite band, leaving unused padding intact."""
    ab = _validated(ab, check_finite)
    if ab.ndim > 2:
        return _batch(lambda x: cholesky_banded(x, lower=lower), (ab, 2), wrapped="cholesky_banded")
    if ab.ndim != 2 or not ab.shape[0]:
        raise _unsupported("cholesky_banded with malformed band storage")
    a = _work(_unpack_band(ab, lower))
    try:
        c = _chol(a, upper=not lower)
    except LinAlgError:
        raise LinAlgError("%d-th leading minor not positive definite" % _pd_info(a if lower else _adj(a))) from None
    rows, n = ab.shape
    out = ab.astype(_lapack_dtype(ab))
    for k in range(min(rows, n)):
        if lower:
            out[k, :n-k] = np.diag(c, -k)
        else:
            out[rows-1-k, k:] = np.diag(c, k)
    return _reuse(ab, out, overwrite_ab)


def cho_solve_banded(cb_and_lower, b, overwrite_b=False, check_finite=True):
    cb, lower = cb_and_lower
    cb, b = _validated(cb, check_finite), _validated(b, check_finite)
    if cb.ndim > 2 or b.ndim > 2:
        return _batch(lambda x, y: cho_solve_banded((x, lower), y), (cb, 2), (b, min(b.ndim, 2)),
                      wrapped="cho_solve_banded")
    if cb.ndim != 2 or not b.ndim or cb.shape[1] != len(b):
        raise ValueError("shapes of cb and b are not compatible.")
    return cho_solve((_unpack_band(cb, lower), lower), b, overwrite_b, False)


def _toeplitz_system(c_or_cr, x, check_finite, square):
    if isinstance(c_or_cr, tuple):
        c, r = c_or_cr
        r = _validated(r, check_finite)
    else:
        c, r = c_or_cr, None
    c, x = _validated(c, check_finite), _validated(x, check_finite)
    if c.ndim != 1 or (r is not None and r.ndim != 1) or x.ndim not in (1, 2):
        raise _unsupported("batched Toeplitz systems")
    if r is None:
        r = c.conj()
    if len(x) != len(r) or (square and len(c) != len(r)):
        raise ValueError("Incompatible dimensions.")
    dtype = complex if any(v.dtype.kind == "c" for v in (c, r, x)) else float
    return toeplitz(c.astype(dtype), r.astype(dtype)), x.astype(dtype)


def matmul_toeplitz(c_or_cr, x, check_finite=False, workers=None):
    if workers == 0:
        raise ValueError("workers must not be zero")
    a, x = _toeplitz_system(c_or_cr, x, check_finite, False)
    return a @ x


def solve_toeplitz(c_or_cr, b, check_finite=True):
    """Eliminate without pivoting so a singular leading minor stops the solve."""
    a, x = _toeplitz_system(c_or_cr, b, check_finite, True)
    for k in range(len(a)):
        if a[k, k] == 0:
            raise LinAlgError("Singular principal minor")
        factors = a[k+1:, k] / a[k, k]
        a[k+1:, k+1:] -= np.outer(factors, a[k, k+1:])
        x[k+1:] -= (factors if x.ndim == 1 else factors[:, None]) * x[k]
    return _tri_solve(a, x, False)


def solve_circulant(c, b, singular="raise", tol=None, caxis=-1, baxis=0, outaxis=0):
    """Diagonalize by FFT, dropping small eigenvalues for a least-squares solve."""
    c, b = np.asarray(c), np.asarray(b)
    n = c.shape[caxis]
    if n != b.shape[baxis]:
        raise ValueError("Shapes of c %s and b %s are incompatible" % (c.shape, b.shape))
    if not b.size:
        dt = np.result_type(*(x.dtype if x.dtype.kind in "fc" else float for x in (c, b)))
        return np.empty(b.shape, dtype=dt)
    fc = np.fft.fft(np.moveaxis(c, caxis, -1))
    fb = np.fft.fft(np.moveaxis(b, baxis, -1))
    if tol is None:
        tol = n * np.finfo(float).eps * abs(fc).max(axis=-1, keepdims=True)
    small = abs(fc) <= tol
    if small.any() and singular == "raise":
        raise LinAlgError("near singular circulant matrix.")
    x = np.fft.ifft(np.where(small, np.zeros_like(fb), fb / np.where(small, np.ones_like(fc), fc)))
    if c.dtype.kind != "c" and b.dtype.kind != "c":
        x = x.real
    return np.moveaxis(x, -1, outaxis)


def _matrix_equation(a, b, q, discrete):
    # Row-major vectorization: vec(A X B) = (A kron B.T) vec(X).
    if q.shape != (len(a), len(b)):
        raise _unsupported("incompatible matrix equation dimensions")
    import _numpy
    _numpy._admit_work(96 * q.size**2, "matrix equation")
    if discrete:
        op = np.eye(q.size) - np.kron(_work(a), _work(b).T)
    else:
        op = np.kron(_work(a), np.eye(len(b))) + np.kron(np.eye(len(a)), _work(b).T)
    try:
        result = _dense_solve(op, _work(q).ravel()).reshape(q.shape)
    except LinAlgError:
        if discrete:
            raise LinAlgError("A singular matrix detected.") from None
        raise _unsupported("Sylvester equation with overlapping spectra") from None
    single = not discrete and all(_single(x) and x.dtype.kind not in "iu" for x in (a, b, q))
    return _back(result, single)


def solve_sylvester(a, b, q):
    a, b, q = _validated(a), _validated(b), _validated(q)
    if max(a.ndim, b.ndim, q.ndim) > 2:
        return _batch(solve_sylvester, (a, 2), (b, 2), (q, 2), wrapped="solve_sylvester")
    _square_or_raise(a, "expected square matrix")
    _square_or_raise(b, "expected square matrix")
    return _matrix_equation(a, b, q, False)


def solve_continuous_lyapunov(a, q):
    a, q = _validated(a), _validated(q)
    if max(a.ndim, q.ndim) > 2:
        return _batch(solve_continuous_lyapunov, (a, 2), (q, 2), wrapped="solve_continuous_lyapunov")
    _square_or_raise(a, "Matrix a should be square.")
    _square_or_raise(q, "Matrix q should be square.")
    if a.shape != q.shape:
        raise ValueError("Matrix a and q should have the same shape.")
    return _matrix_equation(a, _adj(a), q, False)


solve_lyapunov = solve_continuous_lyapunov


def solve_discrete_lyapunov(a, q, method=None):
    a, q = _validated(a), _validated(q)
    if max(a.ndim, q.ndim) > 2:
        return _batch(lambda x, y: solve_discrete_lyapunov(x, y, method), (a, 2), (q, 2),
                      wrapped="solve_discrete_lyapunov")
    if method is not None and method.lower() != "direct":
        if method.lower() == "bilinear":
            raise _unsupported("solve_discrete_lyapunov by the bilinear method")
        raise ValueError("Unknown solver %s" % method)
    if a.shape != q.shape or a.ndim != 2 or len(a) != a.shape[1]:
        raise _unsupported("solve_discrete_lyapunov with incompatible shapes")
    return _matrix_equation(a, _adj(a), q, True)


def _diagonal_are(a, b, q, r, e, s, discrete):
    """Stabilizing root of each independent scalar Riccati equation."""
    args = [_validated(x) for x in (a, b, q, r)]
    if any(x.dtype.kind in "bu" for x in args):
        raise _unsupported("Riccati equations with boolean or unsigned input")
    if (e is not None or s is not None or
            any(x.ndim != 2 or x.shape != args[0].shape or len(x) != x.shape[1] or x.dtype.kind == "c"
                or bandwidth(x) != (0, 0) for x in args)):
        raise _unsupported("Riccati equations outside real diagonal systems with e=s=None")
    a, b, q, r = [np.diag(_work(x)) for x in args]
    if not discrete and (r == 0).any():
        raise ValueError("Matrix r is numerically singular.")
    if (r <= 0).any() or (q <= 0).any() or (b == 0).any():
        raise _unsupported("diagonal Riccati equations without positive weights and nonzero controls")
    # g*x**2 - h*x - q = 0. Rationalize the root for negative h.
    g = b*b / r
    h = a*a - 1 + g*q if discrete else 2*a
    delta = np.sqrt(h*h + 4*g*q)
    x = np.where(h >= 0, (h + delta)/(2*g), 2*q/(delta-h))
    if not np.isfinite(x).all() or (x <= 0).any():
        raise _unsupported("ill-scaled diagonal Riccati equation")
    return np.diag(x)


def solve_continuous_are(a, b, q, r, e=None, s=None, balanced=True):
    return _diagonal_are(a, b, q, r, e, s, False)


def solve_discrete_are(a, b, q, r, e=None, s=None, balanced=True):
    return _diagonal_are(a, b, q, r, e, s, True)


def ldl(A, lower=True, hermitian=True, overwrite_a=False, check_finite=True):
    """Symmetric indefinite factorization for unpermuted scalar pivots."""
    a = _validated(A, check_finite)
    _square_or_raise(a, 'The input array "a" should be square.')
    if a.ndim > 2:
        return _batch(lambda x: ldl(x, lower, hermitian), (a, 2), wrapped="ldl")
    if not lower:
        l, d, p = ldl(a[::-1, ::-1], True, hermitian)
        return l[::-1, ::-1], d[::-1, ::-1], p
    w = _work(a)
    n = len(w)
    l = np.eye(n, dtype=w.dtype)
    d = np.zeros_like(w)
    for k in range(n):
        pivot = w[k, k].real if hermitian else w[k, k]
        col = w[k+1:, k]
        # Bunch-Kaufman's sufficient test for accepting the diagonal.
        if col.size and abs(pivot) < (1 + _math.sqrt(17))/8 * (abs(col.real) + abs(col.imag)).max():
            raise _unsupported("ldl requiring pivot selection or a 2 by 2 block")
        d[k, k] = pivot
        if pivot:
            v = col / pivot
            l[k+1:, k] = v
            w[k+1:, k+1:] -= np.outer(v, col.conj() if hermitian else col)
    return _back(l, _single(a)), _back(d, _single(a)), np.arange(n)


# ---------------------------------------------------------------- special matrices

def hadamard(n, dtype=int):
    """Sylvester construction, doubling the leading block at each step."""
    if n < 1 or int(n) != n or int(n) & (int(n)-1):
        raise ValueError("n must be a positive integer, and n must be a power of 2")
    n = int(n)
    h = np.empty((n, n), dtype=dtype)
    h[0, 0] = 1
    k = 1
    while k < n:
        h[:k, k:2*k] = h[k:2*k, :k] = h[:k, :k]
        h[k:2*k, k:2*k] = -h[:k, :k]
        k *= 2
    return h


def _pascal(n, kind, exact, inverse):
    if kind not in ("symmetric", "lower", "upper"):
        if inverse:
            raise ValueError("'kind' must be 'symmetric', 'lower' or 'upper'.")
        raise ValueError("kind must be 'symmetric', 'lower', or 'upper'")
    # SciPy switches both exact families to Python integers at order 35.
    dtype = object if n >= 35 else (np.int64 if inverse else np.uint64)
    a = np.zeros((n, n), dtype=dtype if exact else float)
    for i in range(n):
        for j in range(i+1):
            if kind == "symmetric":
                if inverse:
                    value = sum(_math.comb(k, i) * _math.comb(k, j) for k in range(i, n))
                else:
                    value = _math.comb(i+j, j)
            else:
                value = _math.comb(i, j)
            if inverse and (i-j) % 2:
                value = -value
            a[i, j] = value if exact else float(value)
            if kind == "symmetric":
                a[j, i] = a[i, j]
    return a.T if kind == "upper" else a


def pascal(n, kind="symmetric", exact=True):
    return _pascal(n, kind, exact, False)


def invpascal(n, kind="symmetric", exact=True):
    return _pascal(n, kind, exact, True)


def helmert(n, full=False):
    h = np.zeros((n, n))
    if not n:
        raise IndexError("index 0 is out of bounds for axis 0 with size 0")
    h[0] = 1 / _math.sqrt(n)
    for i in range(1, n):
        scale = 1 / _math.sqrt(i * (i+1))
        h[i, :i] = scale
        h[i, i] = -i * scale
    return h if full else h[1:]


def leslie(f, s):
    f, s = np.atleast_1d(f), np.atleast_1d(s)
    if f.shape[-1] != s.shape[-1]+1:
        raise ValueError("Incorrect lengths for f and s. The length of s along the last axis must be "
                         "one less than the length of f.")
    if not s.shape[-1]:
        raise ValueError("The length of s must be at least 1.")
    if f.ndim > 1 or s.ndim > 1:
        return _batch(leslie, (f, 1), (s, 1), wrapped="leslie")
    a = np.zeros((len(f), len(f)), dtype=np.result_type(f, s))
    a[0] = f
    a[1:, :-1] = np.diag(s)
    return a


def fiedler(a):
    a = np.atleast_1d(a)
    if a.ndim == 1 and len(a) <= 1:
        return np.zeros((len(a), len(a)))
    return abs(a[..., :, None] - a[..., None, :])


def fiedler_companion(a):
    """Pentadiagonal companion of a polynomial in descending order."""
    a = np.atleast_1d(a)
    if a.ndim > 1:
        return _batch(fiedler_companion, (a, 1), wrapped="fiedler_companion")
    n = len(a)-1
    if n <= 0:
        return np.empty((0, 0) if n == 0 else (0,), dtype=a.dtype)
    if n > 1 and a[0] == 0:
        raise ValueError("Leading coefficient is zero.")
    a = a / a[0]
    c = np.zeros((n, n), dtype=a.dtype)
    c[0, 0] = -a[1]
    for i in range(1, n):
        if i % 2:
            c[i, max(0, i-2)] = 1
            c[i-1, i] = -a[i+1]
        else:
            c[i-2, i] = 1
            c[i, i-1] = -a[i+1]
    return c


def convolution_matrix(a, n, mode="full"):
    """Toeplitz operator for the selected slice of a linear convolution."""
    a = np.atleast_1d(a)
    if a.ndim > 1:
        return _batch(lambda x: convolution_matrix(x, n, mode), (a, 1), wrapped="convolution_matrix")
    m = len(a)
    if not m:
        raise ValueError("len(a) must be at least 1.")
    if n < 1:
        raise ValueError("n must be a positive integer.")
    if not hasattr(n, "__index__"):
        raise TypeError("`pad_width` must be of integral type.")
    if mode == "full":
        start, rows = 0, n+m-1
    elif mode == "valid":
        start, rows = min(m, n)-1, abs(m-n)+1
    elif mode == "same":
        start, rows = (min(m, n)-1)//2, max(m, n)
    else:
        raise ValueError("'mode' argument must be one of ('full', 'valid', 'same')")
    i = np.arange(start, start+rows)[:, None] - np.arange(n)
    return np.where((i >= 0) & (i < m), a[i % m], np.zeros((), dtype=a.dtype))


def khatri_rao(a, b):
    """Columnwise Kronecker product."""
    a, b = np.asarray(a), np.asarray(b)
    if a.ndim < 2 or b.ndim < 2:
        raise ValueError("The both arrays should be 2-dimensional.")
    if a.ndim > 2 or b.ndim > 2:
        return _batch(khatri_rao, (a, 2), (b, 2), wrapped="khatri_rao")
    if a.shape[1] != b.shape[1]:
        raise ValueError("The number of columns for both arrays should be equal.")
    return (a[:, None, :] * b[None, :, :]).reshape(len(a)*len(b), a.shape[1])


def clarkson_woodruff_transform(input_matrix, sketch_size, rng=None, *, seed=None):
    """Apply a signed row sketch without materializing the sparse matrix."""
    a = np.asarray(input_matrix)
    if a.ndim < 2 or rng is not None or not isinstance(seed, int):
        raise _unsupported("clarkson_woodruff_transform outside dense matrices with integer seed")
    state = np.random.RandomState(seed)
    rows = state.randint(0, sketch_size, a.shape[-2])
    signs = state.choice([1, -1], a.shape[-2])
    out = np.zeros(a.shape[:-2] + (sketch_size, a.shape[-1]), dtype=np.result_type(a, signs))
    for i in range(len(rows)):
        out[..., rows[i], :] += signs[i] * a[..., i, :]
    return out


# ---------------------------------------------------------------- functions of a matrix

def _hyperbolic(A, name):
    a = np.asarray(A)
    _square_or_raise(a, "expected square array_like input")
    if a.ndim > 2:
        return _batch(lambda x: _hyperbolic(x, name), (a, 2), wrapped=name)
    if a.dtype.kind == "u":
        raise _unsupported(name + " with unsigned input and wrapping negation")
    plus, minus = expm(a), expm(-a)
    if name == "tanhm":
        return solve((plus + minus)/2, (plus - minus)/2)
    return (plus + minus)/2 if name == "coshm" else (plus - minus)/2


def sinhm(A):
    return _hyperbolic(A, "sinhm")


def coshm(A):
    return _hyperbolic(A, "coshm")


def tanhm(A):
    return _hyperbolic(A, "tanhm")


def signm(A):
    """Matrix sign on the Hermitian and diagonal cases."""
    a = _validated(A)
    _square_or_raise(a, "expected square array_like input")
    if a.ndim > 2:
        return _batch(signm, (a, 2), wrapped="signm")
    if bandwidth(a) == (0, 0):
        w, v = np.diag(_work(a)), np.eye(len(a))
    elif ishermitian(a):
        w, v = eigh(_work(a))
    else:
        raise _unsupported("signm of a non-Hermitian nondiagonal matrix")
    single = _single(a) and a.dtype.kind not in "iu"
    eps = np.finfo(np.float32 if single else float).eps
    cutoff = 1000 * eps * (abs(w).max() if w.size else 0)
    signs = np.where(abs(w.real) > cutoff, np.sign(w.real), 0.)
    result = (v * signs) @ _adj(v)
    if ((abs(w.real) > 0) & (abs(w.real) <= cutoff)).any():
        raise _unsupported("signm with unresolved eigenvalues near the imaginary axis")
    return _back(result.astype(complex) if a.dtype.kind == "c" else result, single)


def expm_frechet(A, E, method=None, compute_expm=True, check_finite=True):
    """Extract the derivative from the upper block of a block exponential."""
    a, e = _validated(A, check_finite), _validated(E, check_finite)
    if a.ndim > 2 or e.ndim > 2:
        return _batch(lambda x, y: expm_frechet(x, y, method, compute_expm, False),
                      (a, 2), (e, 2), wrapped="expm_frechet")
    _square_or_raise(a, "expected A to be a square matrix")
    _square_or_raise(e, "expected E to be a square matrix")
    if a.shape != e.shape:
        raise ValueError("expected A and E to be the same shape")
    if method not in (None, "SPS", "blockEnlarge"):
        raise ValueError("Unknown implementation %s" % method)
    if a.dtype.kind in "bu" or e.dtype.kind in "bu":
        raise _unsupported("expm_frechet with boolean or unsigned operands")
    if a.dtype in (np.float32, np.complex64) or e.dtype in (np.float32, np.complex64):
        raise _unsupported("expm_frechet with single precision operands")
    n = len(a)
    block = np.zeros((2*n, 2*n), dtype=np.result_type(_work(a), _work(e)))
    block[:n, :n] = block[n:, n:] = a
    block[:n, n:] = e
    value = expm(block)
    derivative = value[:n, n:]
    return (value[:n, :n], derivative) if compute_expm else derivative


def expm_cond(A, check_finite=True):
    """Relative condition number in Frobenius norm."""
    a = _validated(A, check_finite)
    _square_or_raise(a, "expected a square matrix")
    if a.ndim > 2:
        return _batch(expm_cond, (a, 2), wrapped="expm_cond")
    if not a.size or a.dtype in (np.float32, np.complex64):
        raise _unsupported("expm_cond for empty or single precision matrices")
    a = _work(a)
    jac = np.empty((a.size, a.size), dtype=a.dtype)
    e = np.zeros_like(a)
    for i in range(a.size):
        index = divmod(i, len(a))
        e[index] = 1
        jac[:, i] = expm_frechet(a, e, compute_expm=False).ravel()
        e[index] = 0
    return svdvals(jac)[0] * norm(a) / norm(expm(a))


# ---------------------------------------------------------------- transformations and updates

def matrix_balance(A, permute=True, scale=True, separate=False, overwrite_a=False):
    """Isolate rows and columns, then balance by powers of two."""
    a = _validated(A)
    _square_or_raise(a, "The data matrix for balancing should be square.")
    if a.ndim > 2:
        return _batch(lambda x: matrix_balance(x, permute, scale, separate), (a, 2), wrapped="matrix_balance")
    n = len(a)
    b = _work(a)
    p, d = np.arange(n), np.ones(n)
    lo, hi = 0, n

    def swap(i, j):
        if i != j:
            b[[i, j]] = b[[j, i]]
            b[:, [i, j]] = b[:, [j, i]]
            p[[i, j]] = p[[j, i]]

    if permute:
        while hi > lo+1:
            for i in reversed(range(lo, hi)):
                if not b[i, lo:i].any() and not b[i, i+1:hi].any():
                    hi -= 1
                    swap(i, hi)
                    break
            else:
                break
        while hi > lo+1:
            for i in range(lo, hi):
                if not b[lo:i, i].any() and not b[i+1:hi, i].any():
                    swap(i, lo)
                    lo += 1
                    break
            else:
                break
    changed = scale
    while changed:
        changed = False
        for i in range(lo, hi):
            c, r = norm(b[lo:hi, i]), norm(b[i, lo:hi])
            if not c or not r:
                continue
            total, f = c+r, 1.
            if not _math.isfinite(total):
                raise _unsupported("matrix_balance with overflowing norms")
            while c < r/2:
                c, r, f = c*2, r/2, f*2
            while r <= c/2:
                c, r, f = c/2, r*2, f/2
            if c+r < .95*total:
                if not f or not _math.isfinite(f) or not d[i]*f or not _math.isfinite(d[i]*f):
                    raise _unsupported("matrix_balance with extreme scales")
                changed = True
                d[i] *= f
                b[i, :] /= f
                b[:, i] *= f
    transform = (d, p) if separate else np.eye(n)[:, p] * d
    return _back(b, _single(a)), transform


def cdf2rdf(w, v):
    """Replace conjugate eigenpairs with real two-column blocks."""
    w, v = np.asarray(w), np.asarray(v)
    if w.ndim != 1 or v.ndim != 2:
        raise _unsupported("cdf2rdf of stacked eigenpairs")
    if v.shape != (len(w), len(w)):
        raise ValueError("expected the same number of eigenvalues as eigenvectors")
    wr, vr = np.diag(w.real), v.real.astype(float)
    indices = np.nonzero(w.imag)[0]
    if len(indices) % 2:
        raise ValueError("expected complex-conjugate pairs of eigenvalues")
    for j, k in zip(indices[::2], indices[1::2]):
        wr[j, k], wr[k, j] = w[j].imag, w[k].imag
        vr[:, j] = (v[:, k].imag - v[:, j].imag)/2
        vr[:, k] = (v[:, j].real + v[:, k].real)/2
    return wr, vr


def qz(A, B, output="real", lwork=None, sort=None, overwrite_a=False, overwrite_b=False, check_finite=True):
    """Generalized Schur form of a real diagonal pencil."""
    if sort is not None:
        raise ValueError("The 'sort' input of qz() has to be None and will be removed in a future release. "
                         "Use ordqz instead.")
    a, b = _validated(A, check_finite), _validated(B, check_finite)
    if (output != "real" or lwork is not None or a.shape != b.shape or a.ndim != 2 or len(a) != a.shape[1]
            or any(x.dtype.kind == "c" or bandwidth(x) != (0, 0) for x in (a, b))):
        raise _unsupported("qz outside real diagonal pencils with default workspace")
    dtype = _lapack_dtype(a, b)
    z = np.where(np.diag(b) < 0, -1., 1.).astype(dtype)
    return a.astype(dtype) * z, b.astype(dtype) * z, np.eye(len(a), dtype=dtype), np.diag(z)


def ordqz(A, B, sort="lhp", output="real", overwrite_a=False, overwrite_b=False, check_finite=True):
    aa, bb, q, z = qz(A, B, output, check_finite=check_finite)
    alpha, beta = np.diag(aa).astype(_lapack_dtype(aa, force_complex=True)), np.diag(bb)
    if callable(sort):
        selected = sort(alpha, beta)
    elif sort in ("lhp", "rhp"):
        selected = (beta != 0) & ((alpha.real < 0) if sort == "lhp" else (alpha.real > 0))
    elif sort in ("iuc", "ouc"):
        selected = abs(alpha) < beta if sort == "iuc" else abs(alpha) > beta
    else:
        raise _unsupported("ordqz with unknown sort selector")
    if any(selected[i] and not selected[i-1] for i in range(1, len(alpha))):
        raise _unsupported("ordqz requiring Schur block exchanges")
    return aa, bb, alpha, beta, q, z


def cossin(X, p=None, q=None, separate=False, swap_sign=False, compute_u=True, compute_vh=True):
    """Cosine-sine decomposition of real plane rotations and reflections."""
    a = _validated(X)
    if (a.shape != (2, 2) or p != 1 or q != 1 or swap_sign or not compute_u or not compute_vh
            or a.dtype.kind == "c" or not np.allclose(_work(a).T @ _work(a), np.eye(2), rtol=0., atol=1.e-14)):
        raise _unsupported("cossin outside real plane orthogonal matrices with both factors")
    c, s = abs(float(a[0, 0])), abs(float(a[1, 0]))
    u1 = -1. if a[0, 0] < 0 else 1.
    u2 = -1. if a[1, 0] < 0 else 1.
    v2 = u1 * u2 * (1. if det(a) > 0 else -1.)
    dtype = _lapack_dtype(a)
    if separate:
        one = np.ones((1, 1), dtype=dtype)
        return (one*u1, one*u2), np.array([_math.atan2(s, c)], dtype=dtype), (one, one*v2)
    return (np.diag(np.array([u1, u2], dtype=dtype)), np.array([[c, -s], [s, c]], dtype=dtype),
            np.diag(np.array([1., v2], dtype=dtype)))


def qr_multiply(a, c, mode="right", pivoting=False, conjugate=False, overwrite_a=False, overwrite_c=False):
    if mode not in ("left", "right"):
        raise ValueError("Mode argument can only be 'left' or 'right' but not '%s'" % mode)
    a, c = np.atleast_2d(a), np.asarray(c)
    if a.ndim != 2 or c.ndim not in (1, 2) or (overwrite_c and mode == "left"):
        raise _unsupported("qr_multiply with batches or padded left operand")
    factors = qr(a, mode="economic", pivoting=pivoting)
    q = factors[0].conj() if conjugate else factors[0]
    if mode == "left":
        if c.shape[0] != q.shape[1]:
            raise ValueError("Array shapes are not compatible for Q @ c operation: %s vs %s" %
                             (a.shape, c.shape if c.ndim == 2 else (c.size, 1)))
        result = q @ c
    else:
        if c.shape[-1] != q.shape[0]:
            raise ValueError("Array shapes are not compatible for c @ Q operation: %s vs %s" %
                             (np.atleast_2d(c).shape, a.shape))
        result = c @ q
    return (result,) + factors[1:]


def _qr_inputs(q, r, check_finite, name):
    q, r = _validated(q, check_finite), _validated(r, check_finite)
    if (q.ndim != 2 or r.ndim != 2 or q.shape != (len(r), len(r)) or q.dtype.kind != "f"
            or r.dtype != q.dtype):
        raise _unsupported(name + " outside full real QR factors of matching dtype")
    return q.copy(), r.copy()


def _rotate_qr(q, r, i, j, a, b):
    """Apply a real Givens rotation to R and its inverse to Q."""
    if not b:
        return
    # LAPACK's real plane rotation uses the first component's sign.
    radius = _math.copysign(_math.hypot(a, b), a if a else 1.)
    c, s = a/radius, b/radius
    r[i], r[j] = c*r[i] + s*r[j], c*r[j] - s*r[i]
    q[:, i], q[:, j] = c*q[:, i] + s*q[:, j], c*q[:, j] - s*q[:, i]


def _restore_qr(q, r, start):
    for i in range(start, min(len(q)-1, r.shape[1])):
        _rotate_qr(q, r, i, i+1, r[i, i], r[i+1, i])
        r[i+1, i] = 0
    return q, r


def qr_update(Q, R, u, v, overwrite_qruv=False, check_finite=True):
    q, r = _qr_inputs(Q, R, check_finite, "qr_update")
    u, v = _validated(u, check_finite), _validated(v, check_finite)
    if u.shape != (len(q),) or v.shape != (r.shape[1],) or u.dtype != q.dtype or v.dtype != q.dtype:
        raise _unsupported("qr_update outside matching real rank-one updates")
    # Rotate Q.T u into the first coordinate, leaving R Hessenberg.
    for j in reversed(range(1, len(q))):
        _rotate_qr(q, r, j-1, j, q[:, j-1] @ u, q[:, j] @ u)
    r[0] += (q[:, 0] @ u) * v
    return _restore_qr(q, r, 0)


def qr_insert(Q, R, u, k, which="row", rcond=None, overwrite_qru=False, check_finite=True):
    q, r = _qr_inputs(Q, R, check_finite, "qr_insert")
    u = _validated(u, check_finite)
    m, n = r.shape
    if rcond is not None or u.dtype != q.dtype or u.ndim != 1:
        raise _unsupported("qr_insert outside a single real vector with default rcond")
    if which == "row" and len(u) == n and 0 <= k <= m:
        q = block_diag(q, np.eye(1, dtype=q.dtype))
        r = np.vstack((r, u))
        for i in range(min(m, n)):
            _rotate_qr(q, r, i, m, r[i, i], r[m, i])
            r[m, i] = 0
        return np.concatenate((q[:k], q[m:], q[k:m])), r
    if which == "col" and len(u) == m and 0 <= k <= n:
        r = np.column_stack((r[:, :k], q.T @ u, r[:, k:]))
        for j in reversed(range(k+1, m)):
            _rotate_qr(q, r, j-1, j, r[j-1, k], r[j, k])
            r[j, k] = 0
        return q, r
    raise _unsupported("qr_insert with incompatible vector, axis or position")


def qr_delete(Q, R, k, p=1, which="row", overwrite_qr=False, check_finite=True):
    q, r = _qr_inputs(Q, R, check_finite, "qr_delete")
    if p == 1 and which == "col" and 0 <= k < r.shape[1]:
        return _restore_qr(q, np.column_stack((r[:, :k], r[:, k+1:])), k)
    if p == 1 and which == "row" and 0 <= k < len(q):
        for j in reversed(range(1, len(q))):
            _rotate_qr(q, r, j-1, j, q[k, j-1], q[k, j])
        return np.vstack((q[:k, 1:], q[k+1:, 1:])), r[1:]
    raise _unsupported("qr_delete outside one in-range row or column")


def find_best_blas_type(arrays=(), dtype=None):
    """BLAS prefix, promoted dtype and layout preference."""
    if not arrays:
        sample = np.empty(0, dtype=float if dtype is None else dtype)
        return _lapack_prefix(sample), np.dtype(_lapack_dtype(sample)), False
    prefixes = [_lapack_prefix(a) for a in arrays]
    best = max(prefixes, key="sdcz".index)
    prefer = arrays[prefixes.index(best)].flags.f_contiguous
    if best == "c" and "d" in prefixes:
        best = "z"
    return best, np.dtype({"s": np.float32, "d": float, "c": np.complex64, "z": complex}[best]), prefer


def get_blas_funcs(names, arrays=(), dtype=None, ilp64="preferred"):
    raise _unsupported("get_blas_funcs low-level BLAS wrappers")


def get_lapack_funcs(names, arrays=(), dtype=None, ilp64="preferred"):
    raise _unsupported("get_lapack_funcs low-level LAPACK wrappers")


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
