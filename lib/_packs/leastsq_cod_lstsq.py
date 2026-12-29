"""Least squares by QR with column pivoting and the complete orthogonal decomposition (engine/algo-leastsq-cod-lstsq):
what scipy.linalg.lstsq's 'gelsy', scipy.linalg.qr with pivoting, and MATLAB mode's A\\B, lsqminnorm and
[Q, R, P] = qr(A) call.  Its module is fetched and compiled at the first call.

    import numpy as np
    from _packs import leastsq_cod_lstsq as side
    side.gelsy(np.ones((2, 2)), np.array([[1.0], [3.0]]), 2.0**-52)   # x = [[1], [1]], rank 1
"""

import math

import numpy as np

# The kernel's own errors (engine/algos-leastsq/src/cod_lstsq.rs).
NOT_FINITE, _TOLERANCE, _OVERFLOW = -10, -11, -12


def _columns(a):
    """a's columns one after another, in float64: the parts of a complex entry beside each other"""
    if a.dtype.kind != "c":
        return np.ascontiguousarray(a.T)
    parts = np.empty((a.shape[1], 2 * a.shape[0]))
    parts[:, ::2], parts[:, 1::2] = a.real.T, a.imag.T
    return parts


def _matrix(x, kind):
    """the matrix whose columns are x's rows"""
    return _complex(x[:, ::2], x[:, 1::2]).T if kind == "c" else x.T


def _complex(re, im):
    z = np.empty(re.shape, dtype=np.complex128)
    z.real, z.imag = re, im
    return z


def _solve(kernel, a, b, *numbers):
    """x and the kernel's second result for float64 or complex128 matrices a and b; or None if a value of theirs isn't
    finite.  An entry of x over the largest double is an infinity, as in LAPACK."""
    import _algos
    kind = np.result_type(a, b).kind
    dt = np.complex128 if kind == "c" else np.float64
    a, b = np.asarray(a, dtype=dt), np.asarray(b, dtype=dt)
    A = _columns(a)

    def call(b):
        return _algos.call("leastsq", kernel, (A, _columns(b)), (*a.shape, b.shape[1], kind == "c", *numbers))

    r = call(b)
    if type(r) is not int:
        return _matrix(r[0], kind), r[1]
    if r == NOT_FINITE:
        return None
    if r == _TOLERANCE:
        raise ValueError("the tolerance must be a number, and not negative")
    # (x is out of range for a column of b, and that is the whole call's error: the columns one by one)
    x = np.empty((a.shape[1], b.shape[1]), dtype=dt)
    for j in range(b.shape[1]):
        c = b[:, j:j + 1]
        r = call(c)
        e = 0
        if r == _OVERFLOW:
            # (for a right-hand side of size 2^-1000, and x multiplied up again)
            top = max(float(np.abs(c.real).max()), float(np.abs(c.imag).max()))
            e = math.frexp(top)[1] + 1000
            r = call(_times_power2(c, -e))
        if type(r) is int:
            raise OverflowError("the least-squares solution is out of the range of a double")
        x[:, j:j + 1] = _times_power2(_matrix(r[0], kind), e)
    return x, r[1]


def _times_power2(x, e):
    """x 2^e, by a few exact factors (2^e itself can be out of range); too large a result is an infinity"""
    if x.dtype.kind == "c":
        # (part by part: an infinity times a complex number would make the other part NaN)
        return _complex(_times_power2(x.real, e), _times_power2(x.imag, e))
    with np.errstate(over="ignore", under="ignore"):
        while e:
            k = max(-1000, min(1000, e))
            x, e = x * 2.0 ** k, e - k
    return x


def gelsy(a, b, cond):
    """(x, rank) of LAPACK's xGELSY for matrices of float64 or complex128: x of least norm among those that make
    norm(b - a x) least, the rank by the condition number 1 / cond.  A value that isn't finite makes its column of x NaN
    if it is b's, and all of x if it is a's (then the rank is 1)."""
    # (a NaN keeps one column there, as 1 and more do)
    cond = 1.0 if cond != cond else cond
    r = _solve("cod_lstsq_gelsy", a, b, cond)
    if r is None:
        bad = ~np.isfinite(b).all(axis=0)
        x, rank = np.full((a.shape[1], b.shape[1]), np.nan, dtype=np.result_type(a, b)), 1
        if np.isfinite(a).all():
            x, rank = gelsy(a, np.where(bad, 0.0, b), cond)
            x[:, bad] = np.nan
        return x, rank
    return r[0], int(r[1][0])


def mldivide(a, b):
    """(X, warning) of MATLAB's a\\b for a rectangular a, or None for a value that isn't finite: the basic solution, with at
    most as many entries that aren't 0 as the rank; the warning is None or (rank, tolerance)."""
    r = _solve("cod_lstsq_matlab", a, b, 0, 0, 0.0)
    return None if r is None else (r[0], _warning(r[1]))


def lsqminnorm(a, b, tol=None):
    """(X, warning) as for `mldivide`, with the X of least norm; tol is what R's diagonal is compared with
    (None: max(size(a)) 2^-52 times its first entry)."""
    r = _solve("cod_lstsq_matlab", a, b, 1, tol is not None, 0.0 if tol is None else float(tol))
    return None if r is None else (r[0], _warning(r[1]))


def _warning(w):
    return (int(w[0]), float(w[1])) if w.size else None


def qr_pivoted(a, econ, ties=0):
    """(Q, R, p) with a[:, p] = Q R and the absolute values of R's diagonal decreasing, or None for a value that isn't finite.
    Of the remaining columns the first of the largest norm is taken; with ties = 1, the first whose norm is within 1e-12 of it."""
    import _algos
    kind = a.dtype.kind
    r = _algos.call("leastsq", "cod_lstsq_qr", (_columns(a),), (*a.shape, kind == "c", econ, ties))
    if type(r) is int:
        if r == NOT_FINITE:
            return None
        raise OverflowError("an entry of R is out of the range of a double")
    return _matrix(r[0], kind), _matrix(r[1], kind), r[2].astype(np.int64)


def scipy_qr(a, mode):
    """(q, r, p) of scipy.linalg.qr(a, mode=mode, pivoting=True) for a matrix of float64 or complex128, q None for mode 'r'; or
    None for one that the code there takes better: with a value that isn't finite, or with an entry of R out of range."""
    # (for 'r' no Q of m columns is made: R's other rows are zeros)
    try:
        r = qr_pivoted(a, mode in ("r", "economic"))
    except OverflowError:
        return None
    if r is None:
        return None
    q, t, p = r
    if mode == "r":
        q = None
        if t.shape[0] < a.shape[0]:
            t = np.vstack([t, np.zeros((a.shape[0] - t.shape[0], t.shape[1]), dtype=t.dtype)])
    return q, t, p.astype(np.int32)


# ---- MATLAB mode's functions, of its values (lib/_matlab.py)


def matlab_qr(M, econ, vector):
    """[Q, R, P] = qr(M) for a full matrix M, "econ" or not; P a matrix or a row vector"""
    import _matlab as _m
    r = qr_pivoted(M, econ, 1)
    if r is None:
        raise _m._err("qr: the column permutation P of a matrix with Inf or NaN is not supported in Sagebrush.")
    Q, R, p = r
    # (P's columns are those of the identity in p's order)
    P = (p + 1.0).reshape((1, -1)) if vector else np.eye(M.shape[1])[:, p]
    return [_m._unmat(Q), _m._unmat(R), _m._unmat(P)]


def matlab_lsqminnorm(a, b, args):
    """lsqminnorm(a, b, args...)"""
    import _matlab as _m
    _err, args = _m._err, list(args)

    def scalar(v, what):
        if _m._istext(v) or not _m._isnumlike(v) or _m._numel(v) != 1 or _m.class_(v) not in ("double", "single") or not _m.isreal_(v):
            raise _err("lsqminnorm: %s must be a real scalar." % what)
        return float(_m._scalar(v))

    if type(a) is _m.Sparse or type(b) is _m.Sparse:
        raise _err("lsqminnorm: sparse matrices are not supported in Sagebrush. Use lsqminnorm(full(A), full(B)).")
    for v in (a, b):
        _m._need_float(v, "lsqminnorm")
    tol, warn, alpha = None, False, 0.0
    if args and not _m._istext(args[0]):
        tol = scalar(args.pop(0), "the tolerance")
        if not tol >= 0:
            raise _err("lsqminnorm: the tolerance must be nonnegative.")
    if args and _m._istext(args[0]) and _m._text(args[0]).lower() in ("warn", "nowarn"):
        warn = _m._text(args.pop(0)).lower() == "warn"
    while args:
        if not _m._istext(args[0]) or _m._text(args[0]).lower() != "regularizationfactor":
            raise _err("lsqminnorm: after A and B come a tolerance, \"warn\" or \"nowarn\", and RegularizationFactor=alpha.")
        if len(args) < 2:
            raise _err("lsqminnorm: RegularizationFactor needs a value.")
        alpha, args = scalar(args[1], "RegularizationFactor"), args[2:]
        if not math.isfinite(alpha):
            raise _err("lsqminnorm: RegularizationFactor must be finite.")
    A, B, single = _m._mat(a), _m._mat(b), "single" in (_m.class_(a), _m.class_(b))
    m, n = A.shape
    if B.shape[0] != m:
        raise _err("Matrix dimensions must agree.", "MATLAB:dimagree")
    _m._solve_finite("lsqminnorm", a, b, rows=n, cols=B.shape[1])
    if alpha:
        if tol is not None:
            raise _err("lsqminnorm: a tolerance together with RegularizationFactor is not supported in Sagebrush.")
        # (norm(A*x-b)^2 + alpha^2*norm(x)^2 is the squared residual of these m + n equations)
        A, B = np.vstack([A, alpha * np.eye(n)]), np.vstack([B, np.zeros((n, B.shape[1]))])
    if single and tol is None and A.size:
        # (the default tolerance is that of A's precision: R's first diagonal entry is the largest norm of a column)
        tol = max(A.shape) * _m._EPS_SINGLE * float(_m._col_norms(A).max())
    X, deficient = lsqminnorm(A, B, tol)
    if warn and deficient is not None:
        _m.warning_("Rank deficient, rank = %d, tol =  %e." % deficient)
    return _m._finish(_m._farr(_m._unmat(X)), "single" if single else "double")
