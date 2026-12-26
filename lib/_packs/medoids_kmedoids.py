"""k-medoids for Sagebrush, over the kernels of engine/algo-medoids-kmedoids: k of the points, the medoids, such that the
sum of each point's distance to the nearest one is small.

    fit(X, k)            FasterPAM from BUILD, for points or a matrix of costs; other methods by name
    line(x, k)           the optimum for points on a line, without a matrix
    gap(X, medoids)      how much nearer the nearest medoid is than the next

Nothing is random.  Every comparison is that of the exact sums of the distances as doubles, so a result doesn't depend on
rounding in sums; ties go to the smallest index (engine/algo-medoids-kmedoids/SPEC.md).  In public:
sagebrush.cluster.k_medoids, k_medoids_line and k_medoids_gap.
"""

from math import frexp
from operator import index
from typing import NamedTuple

import numpy as np
import _algos

_METRICS = {"euclidean": 0, "sqeuclidean": 1, "cityblock": 2, "chebyshev": 3}
_METHODS = {"fasterpam": 0, "fastpam1": 1, "alternate": 2, "exact": 3, "clara": 4, "evaluate": 5}
_STATUS = ("evaluated", "swap-optimal", "stable", "optimal", "limit")
_ERRORS = {-10: "the shapes don't fit together",
           -11: "k must be at least 1 and at most the number of points",
           -12: "the numbers must be finite",
           -13: "distances and weights must not be negative",
           -14: "the distance of a point to itself must be 0",
           -15: "an index is not below the number of points",
           -16: "an index occurs twice",
           -17: "each sample needs at least k points",
           -18: "too many points",
           -19: "a distance is above the largest float64",
           -20: "the exact search needs more than max_iter nodes"}


class Clustering(NamedTuple):
    """medoids: indices, ascending.  labels: for each point the position in medoids of the nearest one (ties: the first).
    cost: the weighted sum of the distances, the exact sum rounded once; an int where all numbers given are integers.
    status: "optimal"; "swap-optimal" (no exchange of one medoid lowers the cost); "stable" (alternation changes nothing
    more); "limit" (max_iter was reached with an improvement at hand); "evaluated" (nothing is claimed).
    n_swaps, n_iter: the swaps, and the rounds or, for "exact", nodes.  sample: the one CLARA took, else None."""
    medoids: np.ndarray
    labels: np.ndarray
    cost: float
    status: str
    n_swaps: int
    n_iter: int
    sample: int


def _numbers(x, what, ndim):
    """x as a C-contiguous array of doubles, and whether it holds integers"""
    x = np.asarray(x)
    if x.ndim != ndim:
        raise ValueError(f"{what} must be a {ndim}-D array")
    if x.dtype.kind not in "biuf":
        raise TypeError(f"{what} must hold real numbers, not {x.dtype}")
    # (an integer array has no number beyond 2**53 here: each is a double)
    return np.ascontiguousarray(x, dtype=np.float64), x.dtype.kind != "f"


def _indices(x, what, n):
    x = np.asarray(x)
    if x.ndim != 1:
        raise ValueError(f"{what} must be a 1-D array of indices")
    if x.size and x.dtype.kind not in "iu":
        raise TypeError(f"{what} must hold integers, not {x.dtype}")
    # (before they become uint32, where -1 would be another index)
    if x.size and not (0 <= x.min() and x.max() < n):
        raise ValueError(_ERRORS[-15])
    return np.ascontiguousarray(x, dtype=np.uint32)


def _data(X, metric, weights):
    if metric != "precomputed" and metric not in _METRICS:
        raise ValueError(f"metric must be 'precomputed' or one of {', '.join(map(repr, _METRICS))}, not {metric!r}; for another "
                         "one give the matrix of distances, as scipy.spatial.distance.cdist(X, X, metric) makes it")
    X, whole = _numbers(X, "X", 2)
    n, d = X.shape
    if n == 0:
        raise ValueError("there are no points")
    if metric == "precomputed":
        if n != d:
            raise ValueError(f"a matrix of distances must be square, not {n} x {d}")
        d = 0
    elif d == 0:
        raise ValueError("the points have no coordinates")
    else:
        whole = False
    if weights is not None:
        weights, w = _numbers(weights, "weights", 1)
        whole = whole and w
        if weights.size != n:
            raise ValueError(f"there are {n} points, but {weights.size} weights")
    return X, weights, whole, (n, d, _METRICS.get(metric, 0))


def _done(r):
    if type(r) is int:
        raise ValueError(_ERRORS[r])
    return r


def _clustering(r, whole, weights, distances, sample=False):
    labels, medoids, (cost, status, swaps, passes, which) = _done(r)
    medoids, labels = medoids.astype(np.int64), labels.astype(np.int64)
    cost = float(cost)
    if whole and cost < 2.0**53:
        cost = int(cost)
    elif whole:
        ds = map(int, distances(medoids[labels]).tolist())
        cost = sum(ds) if weights is None else sum(int(w) * d for w, d in zip(weights.tolist(), ds))
    return Clustering(medoids, labels, cost, _STATUS[int(status)], int(swaps), int(passes), int(which) if sample else None)


def fit(X, k=None, *, metric="euclidean", method="fasterpam", init=None, weights=None, samples=None, max_iter=None):
    """k medoids of the rows of X.

    metric: "euclidean", "sqeuclidean", "cityblock" or "chebyshev" (as in scipy.spatial.distance.cdist), or "precomputed": X
    is the square matrix of the costs X[i, j] of serving point i from medoid j, which need not be symmetric.
    method: "fasterpam", "fastpam1" (always the best swap, as in PAM), "alternate" (as in k-means), "exact" (the optimum;
    may take exponential time), "clara" (FastPAM1 on each of `samples`, lists of indices; the best of them for all points),
    "evaluate" (the medoids `init` as they are).
    init: the first medoids; None: those of BUILD.  max_iter: the most swaps, rounds ("alternate") or nodes ("exact", where
    needing more is an error); None: no limit."""
    if method not in _METHODS:
        raise ValueError(f"method must be one of {', '.join(map(repr, _METHODS))}, not {method!r}")
    X, weights, whole, (n, d, m) = _data(X, metric, weights)
    if init is not None:
        if method in ("exact", "clara"):
            raise ValueError(f"method {method!r} takes no first medoids")
        init = _indices(init, "init", n)
        if k is not None and index(k) != init.size:
            raise ValueError(f"k is {index(k)}, but init has {init.size} medoids")
        k = init.size
    elif method == "evaluate":
        raise ValueError("method 'evaluate' needs the medoids: init")
    elif k is None:
        raise TypeError("the number of medoids k is missing")
    k = index(k)
    if not 1 <= k <= n:
        raise ValueError(_ERRORS[-11])
    limit = -1 if max_iter is None else index(max_iter)
    if max_iter is not None and limit < 0:
        raise ValueError("max_iter must not be negative")
    chosen = lengths = None
    if (samples is None) == (method == "clara"):
        raise ValueError("method 'clara' needs samples" if samples is None else "only method 'clara' takes samples")
    if samples is not None:
        lists = [_indices(s, "a sample", n) for s in samples]
        if not lists or min(s.size for s in lists) < k:
            raise ValueError(_ERRORS[-17])
        chosen, lengths = np.concatenate(lists), np.array([s.size for s in lists], dtype=np.uint32)
    r = _algos.call("medoids", "kmedoids", (X, weights, init, chosen, lengths),
                    (n, d, m, _METHODS[method], k, min(limit, 2**53), 0 if lengths is None else int(lengths.max())))
    return _clustering(r, whole, weights, lambda at: X[np.arange(n), at], method == "clara")


def gap(X, medoids, *, metric="euclidean", weights=None):
    """1 - d1/d2 for each point, d1 and d2 its distances to the nearest and the second nearest medoid (1 where d1 is 0, and
    with one medoid), and their weighted mean (NaN if all weights are 0)."""
    X, weights, _, (n, d, m) = _data(X, metric, weights)
    medoids = _indices(medoids, "medoids", n)
    if medoids.size == 0:
        raise ValueError(_ERRORS[-11])
    values, mean = _done(_algos.call("medoids", "kmedoids_gap", (X, weights, medoids), (n, d, m)))
    return values, float(mean[0])


def _bits(x):
    """how many bits hold every number of x as a multiple of one power of two, at least"""
    x = np.abs(x[x != 0])
    if x.size == 0 or not np.isfinite(x).all():
        return 1
    low = 0 if (x == np.floor(x)).all() else max(frexp(float(x.min()))[1] - 53, -1074)
    return frexp(float(x.max()))[1] - low


def line(x, k, *, weights=None):
    """k medoids of the points x on a line with the least cost there is, for the distance |x - y| (of the numbers as they
    are: it is not rounded).  Of several optima any one."""
    x, whole = _numbers(x, "x", 1)
    if x.size == 0:
        raise ValueError("there are no points")
    if weights is not None:
        weights, w = _numbers(weights, "weights", 1)
        whole = whole and w
        if weights.size != x.size:
            raise ValueError(f"there are {x.size} points, but {weights.size} weights")
    k = index(k)
    if not 1 <= k <= x.size:
        raise ValueError(_ERRORS[-11])
    bits = _bits(x) + 1 + (1 if weights is None else _bits(weights))
    r = _algos.call("medoids", "kmedoids_line", (x, weights), (x.size, k, bits))
    # (whole numbers below 2**53: their differences are below 2**54, so rounded; as ints they are not)
    return _clustering(r, whole, weights, lambda at: np.array([abs(int(a) - int(b)) for a, b in zip(x.tolist(), x[at].tolist())], dtype=object))
