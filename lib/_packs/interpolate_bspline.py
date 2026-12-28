"""The Python side of the B-spline kernels (engine/algo-interpolate-bspline), for lib/scipy/_bsplines.py: the parts of
scipy.interpolate's BSpline.design_matrix, make_interp_spline and make_lsq_spline that compute.  The checks of the
arguments, whose messages are SciPy's, are there."""

import numpy as np
import _algos

_OVERFLOW = "the B-splines' values, or a number on the way to them, are too large for a double"
_SINGULAR = -13


def _plain(a):
    return np.ascontiguousarray(a, dtype=np.float64)


def _refuse(error):
    if error == -12:
        raise OverflowError(_OVERFLOW)
    # (the callers have checked the rest: here are knots of which all inner ones are equal)
    raise ValueError("Need at least two internal knots." if error == -10 else "the points must be finite and within the knots")


def design(x, t, k, extrapolate):
    """The design matrix as a csr_array: k+1 entries in each row, the zeros among them too, as SciPy's.

    Two results differ from SciPy 1.18.1's, which are wrong.  Where the last knots of the base interval are repeated
    more than k+1 times (or, to extrapolate, the first ones), a point at that end belongs to the last interval that isn't
    empty, so its row still adds up to 1; SciPy's is all zeros, or for k = 0 belongs to a function that is 0 everywhere.
    And values that a double can't hold are an OverflowError, not inf and nan."""
    from scipy.sparse._arrays import _pack, csr_array

    got = _algos.call("interpolate", "bspline_design", (_plain(t), _plain(x)), (k, 0, extrapolate))
    if type(got) is int:
        _refuse(got)
    first, data = got
    n, stored = len(t) - k - 1, data.size
    kind = np.int32 if max(stored, n) < 2**31 else np.int64
    columns = (first.astype(kind)[:, None] + np.arange(k + 1, dtype=kind)).reshape(-1)
    rows = np.arange(0, stored + 1, k + 1, dtype=kind)
    # (put together as it is: csr_array's own constructor looks at each entry, 1 s for 100,000 points)
    return _pack(csr_array((1, 1)), (len(x), n), data.reshape(-1), columns, rows, kind)


def _columns(a):
    """the columns of a matrix, a complex one's parts apart, as the rows of a float64 matrix"""
    a = a.T
    return _plain(np.concatenate((a.real, a.imag)) if np.iscomplexobj(a) else a)


def _matrix(rows, like):
    """back from there"""
    c = rows.T
    if not np.iscomplexobj(like):
        return np.ascontiguousarray(c)
    half = c.shape[1] // 2
    out = np.empty((len(c), half), dtype=np.complex128)
    out.real, out.imag = c[:, :half], c[:, half:]
    return out


def interpolate(t, k, x, left, right, rhs):
    """The coefficients (n, r) for right-hand sides (n, r): derivatives of the orders `left` at x[0], values, and those of
    the orders `right` at x[-1].  None where the caller's own elimination is to answer or to say what is wrong: an
    order given twice, numbers that aren't finite or overflow."""
    orders = []
    for o in (left, right):
        if len(np.unique(o)) != len(o):
            return None
        orders.append(np.ascontiguousarray(o, dtype=np.uint32) if len(o) else None)
    b = _columns(rhs)
    if not (np.isfinite(b).all() and np.isfinite(x).all()):
        return None
    got = _algos.call("interpolate", "bspline_interpolate", (_plain(t), _plain(x), *orders, b), (k, len(b)))
    if type(got) is int:
        if got == _SINGULAR:
            raise np.linalg.LinAlgError("Colocation matrix is singular.")
        return None
    return _matrix(got[0], rhs)


def least_squares(x, y, t, k, w):
    """The coefficients (n, r) of the least-squares spline for values (m, r) and weights, by the normal equations."""
    rows = y
    if np.iscomplexobj(y):
        rows = np.concatenate((y.real, y.imag), axis=1)
    n, bad = len(t) - k - 1, ~np.isfinite(rows).all(axis=0)
    # (with check_finite=False: what isn't finite in a column of values makes all its coefficients NaN, and in the
    # weights all coefficients, as in SciPy)
    if not np.isfinite(w).all():
        return np.full((n, y.shape[1]), np.nan * (1 + 1j) if np.iscomplexobj(y) else np.nan)
    if bad.any():
        rows = np.where(bad, 0.0, rows)
    got = _algos.call("interpolate", "bspline_least_squares", (_plain(t), _plain(x), _plain(w), _plain(rows)), (k, rows.shape[1]))
    if type(got) is int:
        if got == -12:
            raise ValueError("array must not contain infs or NaNs")
        _refuse(got)
    c = got[0]
    if c.ndim == 1:
        raise np.linalg.LinAlgError("%d-th leading minor not positive definite" % (int(c[0]) + 1))
    c[bad] = np.nan
    return _matrix(c, y)
