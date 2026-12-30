"""Optimal transport over the kernels of engine/algo-convex-transport.

scipy.stats.wasserstein_distance, wasserstein_distance_nd and energy_distance have the arguments, checks and messages of
SciPy 1.18.1, taken from its documentation and from runs, not from its source.  `assignment` is the short way of
scipy.optimize.linear_sum_assignment.
What is computed, and how exactly: engine/algo-convex-transport/SPEC.md.
"""

import warnings

import numpy as np
import _algos

_ROOM = -10
_OVERFLOW = -18
_ERRORS = {-11: "the sizes of the arrays don't fit together", -12: "there must be at least one point and one measure",
           -13: "the numbers must be finite", -14: "weights must not be negative", -15: "the weights must not all be zero",
           -16: "the total weights must be equal", -17: "the problem is too large for the kernel's integers",
           _OVERFLOW: "the result is out of the range of a double"}


def _ask(kernel, arrays, numbers):
    """a kernel's results, or its error's number"""
    return _algos.call("convex", "transport_" + kernel, arrays, numbers)


def _ask_exact(kernel, arrays, numbers=()):
    """The same for the exact solver: at first with the memory that nearly all problems get by with.  It says itself, early,
    when the costs need copies or wider integers."""
    got = _ask(kernel, arrays, (0, *numbers))
    return _ask(kernel, arrays, (1, *numbers)) if type(got) is int and got == _ROOM else got


def _done(got):
    if type(got) is int:
        raise (OverflowError if got == _OVERFLOW else ValueError)("optimal transport: " + _ERRORS.get(got, "the kernel refused the problem"))
    return got


# ------------------------------------------------------------------ scipy.stats

def _check(values, weights):
    """SciPy's checks of one distribution; its weights as float64, or None"""
    if len(values) == 0:
        raise ValueError("Distribution can't be empty.")
    if weights is None:
        return None
    weights = np.asarray(weights, dtype=np.float64)
    if len(weights) != len(values) or weights.size != len(values):
        raise ValueError("Value and weight array-likes for the same empirical distribution must be of the same size.")
    if np.any(weights < 0):
        raise ValueError("All weights must be non-negative.")
    if not 0 < np.sum(weights) < np.inf:
        raise ValueError("Weight array-like sum must be positive and finite. Set as None for an equal distribution of weight.")
    return np.ascontiguousarray(weights.reshape(-1))


def _without_empty(values, weights):
    """without the points of weight 0"""
    if weights is None or weights.all():
        return values, weights
    held = weights > 0
    return np.ascontiguousarray(values[held]), np.ascontiguousarray(weights[held])


# (beyond this, sums and differences of coordinates could leave the range though the distance doesn't)
_HUGE = 1e290
_SCALE = 2.0 ** 100


def _line(op, u_values, v_values, u_weights, v_weights):
    """SciPy's distances on the line: 0 for Wasserstein's, 1 for the energy distance"""
    u = np.asarray(u_values, dtype=np.float64)
    a = _check(u, u_weights)
    v = np.asarray(v_values, dtype=np.float64)
    b = _check(v, v_weights)
    if u.ndim != 1 or v.ndim != 1:
        np.concatenate((u, v))  # (NumPy's words where they don't fit together)
        raise ValueError("object too deep for desired array")
    if np.isnan(u).any() or np.isnan(v).any():
        return np.float64(np.nan)
    (u, a), (v, b) = _without_empty(u, a), _without_empty(v, b)
    top = max(np.abs(u).max(), np.abs(v).max())
    if top == np.inf:
        # infinitely far, unless two points are at the same infinity: then there is no number
        every = np.concatenate((u, v))
        if max((every == np.inf).sum(), (every == -np.inf).sum()) < 2:
            return np.float64(np.inf)
        warnings.warn("invalid value encountered in subtract", RuntimeWarning, stacklevel=4)
        return np.float64(np.nan)
    scale = 1.0
    if top > _HUGE:
        u, v, scale = u / _SCALE, v / _SCALE, _SCALE
    # (the weights as they came: [3, 7] and [1, 2, 7] are the same shares, but not once each is divided by 10 and rounded)
    got, = _done(_ask("line", (np.ascontiguousarray(u), a, np.ascontiguousarray(v), b), (op,)))
    return np.float64(float(got[0]) * (scale if op == 0 else scale ** 0.5))


def wasserstein_distance(u_values, v_values, u_weights, v_weights):
    return _line(0, u_values, v_values, u_weights, v_weights)


def energy_distance(u_values, v_values, u_weights, v_weights):
    return _line(1, u_values, v_values, u_weights, v_weights)


def _balanced(a, n, b, m):
    """the weights of n and of m points (None: equal ones) with one sum: whole numbers unrounded, others as shares of their sum"""
    a, b = (np.ones(k) if w is None else w for w, k in ((a, n), (b, m)))
    p, q = float(a.sum()), float(b.sum())
    if p == q or p * q <= 2.0 ** 53 and all((w == np.floor(w)).all() for w in (a, b)):
        return (a, b) if p == q else (a * q, b * p)
    return a / p, b / q


def wasserstein_distance_nd(u_values, v_values, u_weights, v_weights):
    u, v = np.asarray(u_values), np.asarray(v_values)
    if u.ndim > 2 or v.ndim > 2:
        raise ValueError("Invalid input values. The inputs must have either one or two dimensions.")
    len(u_values), len(v_values)  # (a number is a TypeError)
    if u.ndim != v.ndim:
        raise ValueError("Invalid input values. Dimensions of inputs must be equal.")
    if u.ndim == 1:
        return _line(0, u_values, v_values, u_weights, v_weights)
    a, b = _check(u, u_weights), _check(v, v_weights)
    if u.shape[1] != v.shape[1]:
        raise ValueError("Invalid input values. If two-dimensional, `u_values` and `v_values` must have the same number of columns.")
    u, v = u.astype(np.float64), v.astype(np.float64)
    if np.isnan(u).any() or np.isnan(v).any():
        return float("nan")
    if u.shape[1] == 0:
        return 0.0
    (u, a), (v, b) = _without_empty(u, a), _without_empty(v, b)
    top = max(np.abs(u).max(), np.abs(v).max())
    if top == np.inf:
        # as on the line: no number if two points are at the same infinity in a coordinate
        every = np.concatenate((u, v))
        return float("nan" if max((every == np.inf).sum(axis=0).max(), (every == -np.inf).sum(axis=0).max()) > 1 else "inf")
    if u.shape[1] == 1:
        # (on a line: exact in the weights, and faster)
        return float(_line(0, u[:, 0], v[:, 0], a, b))
    scale = 1.0
    if top > _HUGE:
        u, v, scale = u / _SCALE, v / _SCALE, _SCALE
    n, m = len(u), len(v)
    if a is None and b is None:
        # (whole numbers of equal sum: no weight is rounded)
        a, b = np.full(n, float(m)), np.full(m, float(n))
    else:
        a, b = _balanced(a, n, b, m)
    got, = _done(_ask_exact("points", (np.ascontiguousarray(u), np.ascontiguousarray(v), a, b), (u.shape[1],)))
    return float(got[0]) * scale


# ------------------------------------------------------------------ scipy.optimize.linear_sum_assignment

def assignment(cost, maximize):
    """The best assignment for a matrix of float64, or None: if there may be more than one (which one SciPy gives depends on its
    order of search), if a cost isn't finite, or if the kernel can't be had."""
    if not np.isfinite(cost).all():
        return None
    tall = cost.shape[0] > cost.shape[1]
    if tall:
        cost = cost.T
    n, m = cost.shape
    # the columns that are left over go to one more row, which costs nothing
    c = np.zeros((n + (m > n), m))
    c[:n] = -cost if maximize else cost
    try:
        got = _ask_exact("assignment", (c,), (n, m))
    except (ImportError, RuntimeError, MemoryError):
        return None
    if type(got) is int or got[1][0] != 1:
        return None
    owner = got[0]
    columns = np.flatnonzero(owner < n)
    rows = owner[columns].astype(np.int64)
    if tall:
        return columns.astype(np.int64), rows
    order = np.argsort(rows)
    return rows[order], columns[order].astype(np.int64)
