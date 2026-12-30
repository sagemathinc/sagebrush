"""MATLAB's outlier tests, moving median absolute deviations, weighted least squares and piecewise trends, over the kernels of
engine/algo-resistant-base-stats (SPEC.md there), for lib/_matlab_fn/data_outliers.py and lib/_matlab_data.py.

A matrix is a two-dimensional array of real numbers, in MATLAB's axis order, and each of its columns a vector of its own; none is
empty.  A window is a tuple of numbers: (w,), a length, or (b, f), the distances before and after.  Points are the places of the rows,
or None where these are 1 apart.
"""

import numpy as np
import _algos

_METHODS = ("median", "mean", "quartiles", "percentiles", "grubbs", "gesd", "movmedian", "movmean")
_FILLS = ("previous", "next", "nearest", "linear", "spline", "pchip", "makima")

# (the refusals, in the order of `code` in engine/algos-resistant/src/base_stats.rs)
_REFUSED = ("the covariance matrix must be symmetric positive semidefinite.",
            "the linear system has no solution: b is not in the column space of [A T], T*T' = C.",
            "A, b and the weights or covariances must be finite in Sagebrush.")


class Refused(ValueError):
    """in words, for the caller to put the function's name before"""


def _call(kernel, arrays, numbers):
    got = _algos.call("resistant", kernel, arrays, numbers)
    if type(got) is int:
        raise Refused(_REFUSED[-10 - got])
    return got


def _columns(A, dtype=np.float64):
    return np.ascontiguousarray(A.T, dtype=dtype)


def _points(x):
    return None if x is None else np.ascontiguousarray(x, dtype=np.float64)


def _window(w):
    return (0, w[0], 0) if len(w) == 1 else (1, *w)


def outliers(A, method, param, factor, points):
    """which entries are outliers, and the lower and upper thresholds and centers; param: the percentiles, the window, or for 'gesd' the
    most outliers, or None"""
    kind, p, q = 0, np.nan, np.nan
    if method in ("movmedian", "movmean"):
        kind, p, q = _window(param)
    elif method == "percentiles":
        p, q = param
    elif method == "gesd" and param is not None:
        p = param
    numbers = (A.shape[0], _METHODS.index(method), p, q, kind, np.nan if factor is None else factor)
    flags, *rest = _call("outliers", (_columns(A), _points(points)), numbers)
    return [flags.T != 0] + [t.T for t in rest]


def fill(A, marked, method, points):
    """A with its marked entries replaced from the others of their column that are not NaN"""
    return _call("fill-outliers", (_columns(A), _columns(marked, np.uint8), _points(points)), (A.shape[0], _FILLS.index(method)))[0].T


def movmad(A, window, omit, ends, points):
    """the moving median absolute deviations; ends: 'shrink', 'discard' or the value beyond the ends"""
    how, value = ({"shrink": 0, "discard": 1}[ends], 0.0) if isinstance(ends, str) else (2, ends)
    return _call("movmad", (_columns(A), _points(points)), (A.shape[0], *_window(window), omit, how, value))[0].T


def lscov(A, b, w, C, orthogonal):
    """x, its standard errors, the mean squared errors, the covariance matrix of x (for one right-hand side) and the rank"""
    x, std, mse, cov, rank = _call("lscov", (_columns(A), _columns(b), _points(w), None if C is None else _columns(C)), (*A.shape, b.shape[1], orthogonal))
    return x.T, std.T, mse, cov.T, int(rank[0])


def detrend(A, degree, breaks, continuous, omit, points):
    """A less the piecewise polynomial trend of each column"""
    return _call("detrend", (_columns(A), _points(breaks), _points(points)), (A.shape[0], degree, continuous, omit))[0].T
