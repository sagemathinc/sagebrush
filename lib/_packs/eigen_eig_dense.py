"""Dense eigenproblems over the kernels of engine/algo-eigen-eig-dense: for numpy.linalg (complex matrices), scipy.linalg
(schur, hessenberg, eigh, matrix_balance, eigh_tridiagonal) and MATLAB's eig, schur, hess, balance and condeig.

The checks, messages and results of matrix_balance and eigh_tridiagonal are those of SciPy 1.18.1's
scipy/linalg/_basic.py and _decomp.py (BSD 3-Clause, see NOTICE.md)."""

import numpy as np
from numpy.linalg import LinAlgError

import _algos

# the kernels' own errors (engine/algos-eigen/src/eig_dense.rs)
NOT_FINITE, OVERFLOW = -10, -12
_ERRORS = {-13: "bad argument", -14: "the matrix is too large for the address space"}


def _columns(a):
    """a matrix by columns, as the kernels take it: float64, a complex entry as two numbers"""
    n = len(a)
    if a.dtype.kind != "c":
        return np.array(a.T, dtype=np.float64, order="C")
    out = np.empty((n, n, 2))
    out[..., 0], out[..., 1] = a.real.T, a.imag.T
    return out


def _matrix(r):
    """a kernel's matrix, a column a row, in NumPy's order; complex if it has two numbers an entry"""
    n, m = r.shape
    if n == m:
        return np.ascontiguousarray(r.T)
    r = r.reshape(n, n, 2)
    out = np.empty((n, n), np.complex128)
    out.real, out.imag = r[..., 0].T, r[..., 1].T
    return out


def _call(kernel, a, *numbers, scaled=1):
    """the results of a kernel for the square matrix a, or its error's code.  A result that leaves float64's range is inf,
    as LAPACK has it: the first `scaled` results are computed for a / 2^40 then, and brought back"""
    z = a.dtype.kind == "c"
    got = _algos.call("eigen", kernel, (_columns(a),), (len(a), z, *numbers))
    if type(got) is int and got == OVERFLOW:
        got = _algos.call("eigen", kernel, (_columns(a) * 2.0 ** -40,), (len(a), z, *numbers))
        if type(got) is not int:
            with np.errstate(over="ignore"):
                got = tuple(r * 2.0 ** 40 if i < scaled else r for i, r in enumerate(got))
    if type(got) is int and got in _ERRORS:
        raise ValueError("eigenvalues: " + _ERRORS[got])
    return got


def _values(w):
    out = np.empty(len(w), np.complex128)
    out.real, out.imag = w[:, 0], w[:, 1]
    return out


# ---------------------------------------------------------------- numpy.linalg


def eig(a, *, balance=True, left=False, right=True):
    """(w, then the left and the right vectors asked for) of a square matrix; w is complex, the vectors are real if a and w are"""
    got = _call("eig_dense", a, balance, left, right, False)
    if got == NOT_FINITE:
        raise LinAlgError("Array must not contain infs or NaNs")
    if type(got) is int:
        raise LinAlgError("Eigenvalues did not converge")
    return (_values(got[0]), *map(_matrix, got[1:]))


def eigh(a, upper=False, vectors=True):
    """(w, v) of a Hermitian matrix of which one triangle is read, or (w,)"""
    got = _call("eigh", a, upper, vectors)
    if type(got) is int:  # (for a NaN too, NumPy's words from order 3 on; it gives numbers for order 2)
        raise LinAlgError("Eigenvalues did not converge")
    return (got[0], *map(_matrix, got[1:]))


def stacked_eigh(a, upper, vectors):
    """eigh of each matrix of a stack of complex ones, in complex64 and float32 for complex64"""
    n, lead = a.shape[-1], a.shape[:-2]
    single = a.dtype.name == "complex64"
    w = np.empty(lead + (n,), np.float32 if single else np.float64)
    v = np.empty(a.shape if vectors else 0, np.complex64 if single else np.complex128)
    for i in np.ndindex(*lead) if a.size else ():
        got = eigh(a[i], upper, vectors)
        w[i] = got[0]
        if vectors:
            v[i] = got[1]
    return (w, v) if vectors else (w,)


# ---------------------------------------------------------------- scipy.linalg


def schur(a):
    """(T, Z), T real with blocks of two or complex as a is; None where an entry isn't finite"""
    got = _call("schur", a, True)
    if got == NOT_FINITE:
        return None
    if type(got) is int:
        raise LinAlgError("Schur form not found. Possibly ill-conditioned.")
    return tuple(map(_matrix, got))


def hessenberg(a, calc_q):
    """(H, Q) or (H,); None where an entry isn't finite"""
    got = _call("hessenberg", a, calc_q)
    return None if type(got) is int else tuple(map(_matrix, got))


def _balance(a, permute, scale):
    """(B, factors, order): B = T^-1 a T where column j of T has factors[j] in row order[j] and is 0 elsewhere"""
    b, scale, (lo, hi) = _call("balance", a, permute, scale)
    n, lo, hi = len(a), int(lo), int(hi)
    factors = np.ones(n)
    factors[lo:hi] = scale[lo:hi]
    order = list(range(n))
    # (the interchanges in the order they were made: the rows after the block from the last on, then those before it)
    for i in [*range(n - 1, hi - 1, -1), *range(lo)]:
        j = int(scale[i])
        order[i], order[j] = order[j], order[i]
    return _matrix(b), factors, np.array(order, dtype=np.int64)


def matrix_balance(A, permute, scale, separate, single):
    """scipy.linalg.matrix_balance for one matrix; single: whether SciPy computes in single precision"""
    whole = A.dtype.kind == "c"
    dtype = np.dtype((np.complex64 if whole else np.float32) if single else np.complex128 if whole else np.float64)
    if not A.size:
        # (SciPy's factors have A's own type here)
        return A.astype(dtype), (np.ones(0, A.dtype), np.arange(0)) if separate else np.empty((0, 0))
    B, factors, order = _balance(A, permute, scale)
    B = B.astype(dtype)
    if separate:
        return B, (factors, order)
    T = np.zeros(B.shape)
    T[order, np.arange(len(T))] = factors
    return B, T


_SELECT = {0: 0, 1: 1, 2: 2, "all": 0, "value": 1, "index": 2, "a": 0, "v": 1, "i": 2}
_DRIVERS = ("auto", "stemr", "sterf", "stebz", "stev", "stevd")


def _selection(select, select_range, n):
    """(0, 1 for values or 2 for indices, the range's ends)"""
    try:
        kind = _SELECT[select.lower() if isinstance(select, str) else select]
    except KeyError as e:
        raise ValueError("invalid argument for select") from e
    if kind == 0:
        return 0, 0, 0
    sr = np.asarray(select_range)
    if sr.ndim != 1 or sr.size != 2 or sr[1] < sr[0]:
        raise ValueError("select_range must be a 2-element array-like in nondecreasing order")
    lo, hi = sr.tolist()
    if kind == 2:
        if sr.dtype.kind not in "iu":
            raise ValueError("when using select=\"i\", select_range must contain integers, got dtype "
                             f"{sr.dtype} ({sr.dtype.char})")
        if lo < 0 or hi >= n:
            raise ValueError("select_range out of bounds")
    return kind, lo, hi


def eigh_tridiagonal(d, e, eigvals_only, select, select_range, tol, driver, single):
    """scipy.linalg.eigh_tridiagonal for one matrix of validated arrays; single: whether SciPy computes in single precision"""
    for x in (d, e):
        if x.ndim != 1:
            raise ValueError("expected a 1-D array")
        if x.dtype.kind == "c":
            raise TypeError("Only real arrays currently supported")
    n = d.size
    if n != e.size + 1:
        raise ValueError(f"d ({n}) must have one more element than e ({e.size})")
    kind, lo, hi = _selection(select, select_range, n)
    if not isinstance(driver, str):
        raise TypeError("lapack_driver must be str")
    if driver not in _DRIVERS:
        raise ValueError(f"lapack_driver must be one of {_DRIVERS}, got {driver}")
    if driver == "auto":
        driver = "stebz" if kind else "stevd"
    if n == 1:
        # (in d's own type, as SciPy)
        found = kind != 1 or lo < d[0] <= hi
        w = d.copy() if found else np.array([])
        return w if eigvals_only else (w, np.ones((1, int(found)), d.dtype))
    if driver in ("sterf", "stev", "stevd") and kind:
        raise ValueError(f'{driver} can only be used when select == "a"')
    if driver == "sterf" and not eigvals_only:
        raise ValueError("sterf can only be used when eigvals_only is True")
    if driver == "stebz":
        float(tol)
    if kind == 1 and not lo < hi:
        raise ValueError("illegal value in argument %s" % ("5 of internal stebz (eigh_tridiagonal)" if driver == "stebz"
                                                           else "7 of internal stemr_lwork"))
    if kind and eigvals_only:
        # (some of the eigenvalues: by bisection, to about 2**-54 of the matrix's size, whatever tol and the driver are)
        from _packs import eigen_banded
        try:
            return eigen_banded.eigenvalues(d, e, kind == 2, lo, hi).astype(np.float32 if single else np.float64)
        except eigen_banded.Unsuitable:
            raise ValueError("array must not contain infs or NaNs") from None
    got = _algos.call("eigen", "tridiagonal", [np.array(x, dtype=np.float64, order="C") for x in (d, e)],
                      (not eigvals_only,))
    if type(got) is int:
        raise LinAlgError(f"{driver} (eigh_tridiagonal) did not converge")
    w = got[0]
    if kind == 1:
        lo, hi = np.searchsorted(w, [lo, hi], side="right").tolist()
    elif kind == 2:
        hi += 1
    else:
        lo, hi = 0, n
    t = np.float32 if single else np.float64
    w = w[lo:hi].astype(t)
    return w if eigvals_only else (w, np.array(got[1][lo:hi].T, dtype=t, order="C"))


# ---------------------------------------------------------------- MATLAB: the matrices are NumPy's, in MATLAB's orientation


def condeig(A):
    """(V, the eigenvalues, their condition numbers)"""
    got = _call("eig_dense", A, True, False, True, True)
    if type(got) is int:
        raise LinAlgError("Eigenvalues did not converge")
    return _matrix(got[1]), _values(got[0]), got[2]


def balance(A, permute=True):
    """(T, B, S, P) of MATLAB's balance: T(:, P) = diag(S), P counted from 1"""
    n = len(A)
    B, factors, order = _balance(A, permute, True)
    T, S, P = np.zeros((n, n)), np.empty(n), np.empty(n)
    T[order, np.arange(n)] = factors
    S[order], P[order] = factors, np.arange(1.0, n + 1)
    return T, B, S, P
