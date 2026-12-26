"""k-means for Sagebrush's scikit-learn subset (sagebrush.kmeans).

Lloyd's and Elkan's iterations from given centres and greedy k-means++
seeding from given random numbers (engine/algo-kmeans; its SPEC.md has the
rules), in a WebAssembly module of its own area, compiled at the first call.

    import numpy as np
    from sagebrush import kmeans
    X = np.array([[0.0], [1.0], [10.0], [11.0]])
    kmeans.fit(X, X[:2])   # labels, inertia, centres, iterations
"""

from operator import index

import numpy as np

__all__ = ["fit", "seeds"]

_ERRORS = {-10: "the shapes of the points, the centres and the weights don't fit together",
           -11: "the points and the centres must be finite",
           -12: "the number of clusters must be positive",
           -13: "there are fewer points than clusters",
           -14: "a weight is negative or not finite",
           -15: "all weights are zero",
           -16: "the positive weights are too far apart",
           -17: "max_iter must be positive, tol nonnegative and finite",
           -18: "the draws must be in [0, 1): one, and `trials` for each further centre",
           -19: "the problem is too large for the address space"}


def _points(X):
    X = np.asarray(X)
    if X.ndim != 2:
        raise ValueError("X must be a 2-D array, one point a row")
    return np.ascontiguousarray(X if X.dtype == np.float32 else X.astype(np.float64, copy=False))


def _weights(w):
    return None if w is None else np.ascontiguousarray(np.asarray(w, dtype=np.float64))


def _call(*args):
    import _algos  # (which a page fetches: not needed to import this module)
    return _done(_algos.call(*args))


def _done(r):
    if type(r) is int:
        raise ValueError(_ERRORS[r])
    return r


def fit(X, centers, *, weights=None, algorithm="lloyd", max_iter=300, tol=1e-4):
    """k-means of the rows of X from the given centres.

    algorithm "lloyd" or "elkan" (the same result, by other work).  Stops when
    the labels repeat, when the centres' squared moves sum to at most tol
    times the mean variance of X's columns, or after max_iter iterations.
    Returns (labels, inertia, centres, iterations)."""
    X = _points(X)
    centers = np.ascontiguousarray(np.asarray(centers, dtype=np.float64))
    if centers.ndim != 2 or centers.shape[1] != X.shape[1] or centers.size == 0:
        raise ValueError(_ERRORS[-10])
    if algorithm not in ("lloyd", "elkan"):
        raise ValueError("algorithm must be 'lloyd' or 'elkan'")
    max_iter, tol = index(max_iter), float(tol)
    if not 0 < max_iter < 2**32:
        raise ValueError(_ERRORS[-17])
    # arrays: the points (values; row starts and column indices if they are sparse), weights, first centres
    labels, found, (inertia, n_iter) = _call(
        "cluster", "kmeans", (X, None, None, _weights(weights), centers),
        (*X.shape, len(centers), algorithm == "elkan", max_iter, tol))
    return labels.astype(np.int32), float(inertia), found, int(n_iter)


def seeds(X, n_clusters, draws, *, weights=None, trials):
    """The rows of X that greedy k-means++ takes as centres.

    draws are uniform numbers in [0, 1): one for the first centre, then
    `trials` for each further one, of which the best candidate is taken."""
    X = _points(X)
    draws = np.ascontiguousarray(np.asarray(draws, dtype=np.float64))
    n_clusters, trials = index(n_clusters), index(trials)
    if draws.ndim != 1 or draws.size == 0 or n_clusters < 1 or trials < 1:
        raise ValueError(_ERRORS[-18])
    rows, = _call("cluster", "seeds", (X, None, None, _weights(weights), draws),
                  (*X.shape, n_clusters, trials))
    return rows.astype(np.int64)
