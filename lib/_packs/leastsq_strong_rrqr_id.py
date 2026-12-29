"""scipy.linalg.interpolative for Sagebrush, over the kernels of engine/algo-leastsq-strong-rrqr-id.

The arguments, results and exceptions are those of SciPy 1.18.1, found by running it; engine/algo-leastsq-strong-rrqr-id/SPEC.md lists
where the two part.  The coefficients come from the strong rank-revealing QR factorization of Gu and Eisenstat, so none is over 2.
"""

import math

import numpy as np
import _algos

_BLOCK = 256
_ARRAYS = (np.ndarray, np.matrix)


def _checked(A):
    if A.dtype != np.float64 and A.dtype != np.complex128:
        raise ValueError("invalid input dtype (input must be float64 or complex128)")
    if A.ndim != 2:
        raise ValueError(f"Buffer has wrong number of dimensions (expected 2, got {A.ndim})")
    return A


def _matrix(A):
    """A as an array; an operator's matrix is its products with the unit vectors, a block of them at a time."""
    if isinstance(A, _ARRAYS):
        return _checked(np.asarray(A))
    from scipy.sparse.linalg import LinearOperator
    if not isinstance(A, LinearOperator):
        raise TypeError("invalid input type (must be array or LinearOperator)")
    m, n = A.shape
    a = _checked(np.empty((m, n), dtype=A.dtype))
    for j in range(0, n, _BLOCK):
        w = min(_BLOCK, n - j)
        units = np.zeros((n, w), dtype=a.dtype)
        units[np.arange(j, j + w), np.arange(w)] = 1
        a[:, j:j + w] = A.matmat(units)
    return a


def _call(kernel, a, *numbers):
    """a kernel of a matrix, which it takes by columns, a complex entry as two numbers"""
    pairs = a.dtype == np.complex128
    if pairs:
        by_columns = np.empty((*a.T.shape, 2))
        by_columns[..., 0], by_columns[..., 1] = a.real.T, a.imag.T
    else:
        by_columns = np.ascontiguousarray(a.T)
    return _algos.call("leastsq", kernel, (by_columns,), (*a.shape, pairs, *numbers))


def _refused(error, eps):
    # (own errors in the order of engine/algos-leastsq/src/strong_rrqr_id.rs)
    return ValueError({
        -10: "array must not contain infs or NaNs",
        -11: f"the precision must be a number that is not negative, not {eps!r}",
        -12: "the rank must be at most min(A.shape)",
        -13: "entries of the matrix are too far apart in size (over 2**1800) to decide its rank",
        -14: "a number of the answer is over the largest float",
    }.get(error, "the kernel refused the matrix"))


def _seed(rng):
    return int(np.random.default_rng(rng).integers(1 << 53))


def interp_decomp(A, eps_or_k, rand, rng):
    a = _matrix(A)
    m, n = a.shape
    by_precision = bool(eps_or_k < 1)
    asked = float(eps_or_k) if by_precision else int(eps_or_k)
    if not by_precision and asked > min(m, n):
        raise ValueError(f"the rank must be at most min(A.shape), {min(m, n)}, not {asked}")
    # (checked, but not used: the matrix itself decides, not a sketch.  SciPy's results are the same with rand as without it, and those of
    # a sketch are about half as good, for half the time)
    bool(rand), np.random.default_rng(rng)
    got = _call("strong-rrqr-id", a, asked)
    if type(got) is int:
        raise _refused(got, eps_or_k)
    idx, coefficients = got
    idx = idx.astype(np.int64)
    if a.dtype == np.complex128:
        pairs = coefficients
        coefficients = np.empty(pairs.shape[:2], dtype=np.complex128)
        coefficients.real, coefficients.imag = pairs[..., 0], pairs[..., 1]
    proj = coefficients.T
    k = proj.shape[0]
    if by_precision:
        return k, idx, proj
    if k < asked:
        # A has a smaller rank: any further columns do, with coefficients 0
        proj = np.vstack([proj[:, asked - k:], np.zeros((asked - k, n - asked), dtype=proj.dtype)])
    return idx, proj


def estimate_rank(A, eps, rng):
    a = _matrix(A)
    np.random.default_rng(rng)  # (not used: the count is exact)
    got = _call("strong-rrqr-id-rank", a, math.ldexp(eps, 0))
    if type(got) is int:
        raise _refused(got, eps)
    return int(got[0][0])


def _steps(its):
    try:
        return max(0, math.trunc(its))
    except TypeError:
        raise TypeError("an integer is required") from None


def estimate_spectral_norm(A, its, rng):
    from scipy.sparse.linalg import aslinearoperator
    its = _steps(its)
    if isinstance(A, _ARRAYS):
        a = _checked(np.atleast_2d(np.asarray(A)))
        got = _call("strong-rrqr-id-norm", a, its, _seed(rng))
        if got == -10:
            return math.nan
        if type(got) is int:
            raise _refused(got, None)
        return float(got[0][0])
    A = aslinearoperator(A)
    if A.dtype != np.float64 and A.dtype != np.complex128:
        raise ValueError("invalid input dtype (input must be float64 or complex128)")
    # the kernel's steps, with the operator's own products
    rng, n = np.random.default_rng(rng), A.shape[1]
    x = rng.uniform(-1, 1, n)
    if A.dtype == np.complex128:
        x = x + 1j * rng.uniform(-1, 1, n)
    best = 0.0
    for _ in range(its):
        size = np.linalg.norm(x)
        if size == 0:
            break
        y = A.matvec(x / size)
        size = float(np.linalg.norm(y))
        if not math.isfinite(size):
            return math.nan
        best = max(best, size)
        if size == 0:
            break
        x = A.rmatvec(y / size)
    return best
