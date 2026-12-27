"""DBSCAN over the kernels of engine/algo-density-dbscan: `dbscan` with the arguments, results and messages of
scikit-learn 1.9.1's sklearn.cluster.dbscan.

Where it differs on purpose:
- Real weights are added in the order of the points, in float64; scikit-learn's numpy.sum adds in another order, so a
  sum within rounding of min_samples can fall on the other side.
- Distances given by the caller have to say the same both ways: otherwise what DBSCAN finds isn't defined, and it is a
  ValueError (scikit-learn computes something).
- p=None is 2 for metric="minkowski" too, where scikit-learn 1.9.1 fails.
- A negative variance V is a ValueError, and so is a VI that isn't positive semidefinite, whether its eigenvalues show that or
  the square of a distance between two of the points: they define no distance.
- By a metric with a name every point is within eps of itself, also a row of zeros where the formula gives it another distance
  from itself (russellrao, dice, sokalsneath); scikit-learn has it so only in some of its searches.
- metric="matching" is "hamming", and "wminkowski" is "minkowski" with its weights w, where scikit-learn fails.
- eps is compared in float64 also with float32 points, whose distances can be above it by float32's rounding: 0 and
  np.float32(0.1) aren't within 0.1.  So have it scikit-learn's trees; its brute force, taken for few points, rounds eps.
- algorithm, leaf_size and n_jobs are checked and don't choose the search, which goes by the data.  Only for whole numbers with
  metric="braycurtis" does algorithm change a result, as there: it says which of two formulas is meant (see _between).
- Points in a sparse matrix are made dense.
"""

import math
import numbers
import sys
import warnings

import numpy as np
import _algos

# (the metrics that have a kernel; the others are computed here, all pairs, a block of rows at a time)
_KERNEL = {"euclidean": 0, "l2": 0, "nan_euclidean": 0, "manhattan": 1, "l1": 1, "cityblock": 1, "chebyshev": 2}
_BOOLEAN = {"dice", "jaccard", "rogerstanimoto", "russellrao", "sokalsneath", "yule"}
_METRICS = {*_KERNEL, *_BOOLEAN, "braycurtis", "canberra", "correlation", "cosine", "hamming", "haversine", "mahalanobis",
            "matching", "minkowski", "precomputed", "seuclidean", "sqeuclidean", "wminkowski"}
_SPARSE = {"cityblock", "cosine", "euclidean", "l1", "l2", "manhattan", "minkowski", "precomputed"}
_NOT_TREE = {"ball_tree": {"correlation", "cosine", "nan_euclidean", "precomputed", "sqeuclidean", "yule"}}
_NOT_TREE["kd_tree"] = _METRICS - {"chebyshev", "cityblock", "euclidean", "l1", "l2", "manhattan", "minkowski"}
_NAN = """
DBSCAN does not accept missing values encoded as NaN natively. For supervised learning, you might want to consider \
sklearn.ensemble.HistGradientBoostingClassifier and Regressor which accept missing values encoded as NaNs natively. \
Alternatively, it is possible to preprocess the data, for instance by using an imputer transformer in a pipeline or drop \
samples with missing values. See https://scikit-learn.org/stable/modules/impute.html You can find a list of all \
estimators that handle NaN values at the following page: \
https://scikit-learn.org/stable/modules/impute.html#estimators-that-handle-nan-values"""


class InvalidParameterError(ValueError, TypeError):
    """a parameter of a wrong type or value (scikit-learn's class of this name is the same)"""


def _names(options):
    return "a str among {%s}" % ", ".join(repr(o) for o in sorted(options))


def _arraylike(x):
    return any(hasattr(x, a) for a in ("__len__", "shape", "__array__")) and not np.isscalar(x)


def _parameters(who, X, eps, min_samples, metric, metric_params, algorithm, leaf_size, p, sample_weight, n_jobs):
    def real(v, zero):
        return isinstance(v, numbers.Real) and (0 <= v if zero else 0 < v) and v < math.inf

    def whole(v):
        return isinstance(v, numbers.Integral) and v >= 1

    for name, value, right, what in (
            ("X", X, _arraylike(X), "an array-like or a sparse array or matrix"),
            ("sample_weight", sample_weight, sample_weight is None or _arraylike(sample_weight), "an array-like or None"),
            ("eps", eps, real(eps, False), "a float in the range (0.0, inf)"),
            ("min_samples", min_samples, whole(min_samples), "an int in the range [1, inf)"),
            ("metric", metric, callable(metric) or isinstance(metric, str) and metric in _METRICS, _names(_METRICS) + " or a callable"),
            ("metric_params", metric_params, metric_params is None or isinstance(metric_params, dict), "an instance of 'dict' or None"),
            ("algorithm", algorithm, isinstance(algorithm, str) and algorithm in ("auto", "ball_tree", "kd_tree", "brute"),
             _names(["auto", "ball_tree", "kd_tree", "brute"])),
            ("leaf_size", leaf_size, whole(leaf_size), "an int in the range [1, inf)"),
            ("p", p, p is None or real(p, True), "a float in the range [0.0, inf) or None"),
            ("n_jobs", n_jobs, n_jobs is None or isinstance(n_jobs, numbers.Integral), "an instance of 'int' or None")):
        if not right:
            raise InvalidParameterError(f"The {name!r} parameter of {who} must be {what}. Got {value!r} instead.")


def _finite(a, name, more=""):
    if not np.isfinite(a).all():
        if np.isnan(a).any():
            raise ValueError(f"Input {name} contains NaN.{more}")
        raise ValueError(f"Input {name} contains infinity or a value too large for dtype('float64').")


def _numbers(a):
    """An array's numbers as float64."""
    if a.dtype.kind in "SU":
        raise ValueError("dtype='numeric' is not compatible with arrays of bytes/strings."
                         "Convert your data to numeric values explicitly instead.")
    if a.dtype.kind == "c":
        raise ValueError(f"Complex data not supported\n{a}\n")
    return a.astype(np.float64, copy=False)


def _table(X):
    X = np.asarray(X)
    if X.ndim < 2 and X.dtype.kind not in "SUc":
        raise ValueError(f"Expected 2D array, got {('scalar', '1D')[X.ndim]} array instead:\narray={X}.\nReshape your data either using "
                         "array.reshape(-1, 1) if your data has a single feature or array.reshape(1, -1) if it contains a single sample.")
    given, X = X.dtype, _numbers(X)
    if X.ndim > 2:
        raise ValueError(f"Found array with dim {X.ndim}, while dim <= 2 is required by DBSCAN.")
    _finite(X, "X", _NAN)
    _some(X.shape)
    return np.ascontiguousarray(X), given


def _some(shape):
    for size, what in zip(shape, ("sample", "feature")):
        if size < 1:
            raise ValueError(f"Found array with 0 {what}(s) (shape={shape}) while a minimum of 1 is required by DBSCAN.")


def _weights(w, n):
    if w is None:
        return None
    w = np.asarray(w)
    if w.dtype.kind == "c":
        raise ValueError(f"Complex data not supported\n{w}\n")
    w = w.astype(np.float64, copy=False)
    _finite(w, "sample_weight")
    if w.size == 0:
        raise ValueError(f"Found array with 0 sample(s) (shape={w.shape}) while a minimum of 1 is required.")
    if w.ndim != 1:
        raise ValueError(f"Sample weights must be 1D array or scalar, got {w.ndim}D array. Expected either a scalar value "
                         f"or a 1D array of length {n}.")
    if w.shape != (n,):
        raise ValueError(f"sample_weight.shape == {w.shape}, expected {(n,)}!")
    if not w.any():
        raise ValueError("Sample weights must contain at least one non-zero number.")
    return np.ascontiguousarray(w)


def _least(min_samples, w, n):
    """min_samples as the kernels take it, a whole number below 2^32, and the weights in its unit."""
    if w is None:
        return min(min_samples, n + 1), w
    if min_samples < 2**32:
        return min_samples, w
    # the least float64 that isn't smaller, as an odd number times a power of two
    try:
        least = float(min_samples)
    except OverflowError:
        return 1, np.zeros(n)
    if least < min_samples:
        least = math.nextafter(least, math.inf)
    if least == math.inf:
        return 1, np.zeros(n)
    least, power = int(least), 0
    while least % 2 == 0:
        least, power = least // 2, power + 1
    if least >= 2**32:
        raise ValueError(f"min_samples={min_samples} with weights: from 2**32 on it must be a number below 2**32 times a power of two")
    # (weights so small that they lose digits here change no sum of this size)
    return least, w * 0.5**power


def _done(got):
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    labels, core = got
    # (noise is 2^32 - 1)
    return core.astype(np.int64), labels.astype(np.int32).astype(np.int64)


_INDEFINITE = "metric_params: VI isn't positive semidefinite, so it defines no distance"
_ERRORS = {-10: "metric='precomputed': the distances must be symmetric, but for some points i and j only one of X[i, j] and "
                "X[j, i] is within eps",
           -11: "a point must be its own neighbour",
           -12: "the points must be finite",
           -13: "there are too many points for the address space"}


def _lists(i, j, own, least, w):
    """The clusters by pairs of neighbours i, j, each in both directions but none of a point with itself; own: whether
    each point is within eps of itself.

    The kernel counts a point as its own neighbour.  One that isn't gets a neighbour with the opposite weight, which takes
    that away again and is never a core point (its ball weighs 0)."""
    n, alone = len(own), np.flatnonzero(~own)
    if len(alone):
        more = np.arange(n, n + len(alone))
        i, j = np.concatenate([i, alone, more]), np.concatenate([j, more, alone])
        w = np.ones(n) if w is None else w
        w = np.concatenate([w, -w[alone]])
    size, order = n + len(alone), np.argsort(i, kind="stable")
    starts = np.zeros(size + 1, dtype=np.uint32)
    starts[1:] = np.cumsum(np.bincount(i, minlength=size))
    core, labels = _done(_algos.call("density", "dbscan_lists", (starts, np.ascontiguousarray(j[order].astype(np.uint32)), w), (size, least)))
    return core, labels[:n].copy()


def _precomputed(X, eps, min_samples, sample_weight):
    from scipy import sparse
    sparsely = sparse.issparse(X)
    if sparsely:
        X = X.tocsr(copy=True)
        X.sum_duplicates()
        given, data = X.data.dtype, _numbers(X.data)
        _finite(data, "X", _NAN)
        _some(X.shape)
    else:
        X, given = _table(X)
    n = X.shape[0]
    w = _weights(sample_weight, n)
    if n != X.shape[1]:
        raise ValueError(f"Precomputed matrix must be square. Input is a {n}x{X.shape[1]} matrix.")
    if ((data if sparsely else X) < 0).any():
        raise ValueError(f"Negative values in data passed to {'precomputed distance matrix' if sparsely else 'X'}.")
    least, w = _least(min_samples, w, n)
    # (float32 distances: eps as float32, as NumPy and scikit-learn compare them; 0.1 is within 0.1)
    if given == np.float32:
        with np.errstate(over="ignore"):
            # (one that is 0 or infinite there: the least or largest float64 has the same neighbours)
            eps = min(max(float(np.float32(eps)), 5e-324), sys.float_info.max)
    if sparsely:
        i, j, near = np.repeat(np.arange(n), np.diff(X.indptr)), X.indices, data <= eps
        own, others = np.ones(n, bool), near & (i != j)
        own[i[~near & (i == j)]] = False
        return _lists(i[others], j[others], own, least, w)
    got = _algos.call("density", "dbscan_matrix", (X, w), (n, eps, least))
    if type(got) is not int or got not in (-10, -11):
        return _done(got)
    # What counts is who is within eps, so distances that differ both ways by rounding, or aren't 0 from a point to itself,
    # are no error yet.
    near = X <= eps
    own = near.diagonal().copy()
    if own.all():
        return _done(_algos.call("density", "dbscan_matrix", (np.ascontiguousarray((~near).astype(np.float64)), w), (n, 0.5, least)))
    np.fill_diagonal(near, False)
    return _lists(*np.nonzero(near), own, least, w)


def _boolean(metric, d, both, first, second):
    """scikit-learn's distances of true and false, by how many are true in both rows, in each one."""
    only, other = first - both, second - both
    differ = only + other
    if metric == "dice":
        return differ / (2 * both + differ)
    if metric == "jaccard":
        return differ / np.maximum(both + differ, 1)
    if metric == "rogerstanimoto":
        return 2 * differ / (d + differ)
    if metric == "russellrao":
        return (d - both) / d
    if metric == "sokalsneath":
        return 2 * differ / (both + 2 * differ)
    cross = only * other  # yule
    return 2 * cross / np.maximum((d - differ - both) * both + cross, 1)


def _present(X, missing, given):
    """The options of nan_euclidean: X with NaN for its missing values, or None if it has none.  given: X's type before it
    was float64."""
    mark = float(missing)
    if given == np.float32 and not isinstance(missing, (np.generic, np.ndarray)):
        # (Python's numbers are compared in the type of the data, NumPy's in the wider one of both)
        mark = float(np.float32(mark))
    gone = X == mark
    return np.where(gone, np.nan, X) if gone.any() else None


def _nan_euclidean(X, squared):
    """Distances over the columns that both rows have, times all columns over these (NaN: there is none)."""
    here = (~np.isnan(X)).astype(np.float64)

    def square(k, u, v):
        gap = (u - v)**2
        return np.where(np.isnan(gap), 0, gap)
    total = _columns(X, square, lambda s: s)

    def distances(a, b):
        got = total(a, b) / (here[a:b] @ here[a:].T) * X.shape[1]
        return got if squared else np.sqrt(got)
    return distances


def _between(X, metric, params, given, brute):
    """A function of a, b: the distances of the rows a to b from the rows a to the end.  brute: whether scikit-learn would
    search without a tree."""
    n, d = X.shape
    if metric == "haversine":
        if d != 2:
            raise ValueError("Haversine distance only valid in 2 dimensions")
        lat, lon = X.T

        def haversine(a, b):
            u, v = lat[a:b, None], lon[a:b, None]
            h = np.sin(0.5 * (u - lat[a:]))**2 + np.cos(u) * np.cos(lat[a:]) * np.sin(0.5 * (v - lon[a:]))**2
            return 2 * np.arcsin(np.sqrt(np.minimum(h, 1)))
        return haversine
    if metric in _BOOLEAN and given != np.bool_:
        warnings.warn(f"Data was converted to boolean for metric {metric}", UserWarning, stacklevel=4)
        X = (X != 0).astype(np.float64)
    # (of all points, not of a block)
    if metric == "nan_euclidean":
        return _nan_euclidean(X, params["squared"])
    if metric == "seuclidean" and params.get("V") is None:
        params["V"] = np.var(X, axis=0, ddof=1)
    if metric == "mahalanobis" and params.get("VI") is None:
        params["VI"] = np.linalg.inv(np.atleast_2d(np.cov(X.T))).T

    # Whole blocks at a time, where SciPy's cdist here goes pair by pair.
    if metric in ("cosine", "correlation") and not params:
        if metric == "correlation":
            X = X - X.mean(axis=1, keepdims=True)
        size = np.sqrt((X * X).sum(axis=1, keepdims=True))
        # (a zero vector is at cosine distance 1 from the others; without a correlation there is no neighbour)
        size[size == 0] = 1 if metric == "cosine" else np.nan
        X = X / size
        return lambda a, b: np.clip(1 - X[a:b] @ X[a:].T, 0, 2)
    if metric in _BOOLEAN and not params:
        true = X.sum(axis=1)
        return lambda a, b: _boolean(metric, d, X[a:b] @ X[a:].T, true[a:b, None], true[a:])
    if metric == "minkowski" and set(params) <= {"p", "w", "unit"}:
        unit, p, by = params.get("unit", 1.0), params["p"], np.ones(d) if params.get("w") is None else np.asarray(params["w"], dtype=np.float64)
        if by.shape != (d,) or not (by >= 0).all():
            raise ValueError(f"metric_params: w must be {d} weights >= 0, one for each column")
        return _columns(X, lambda k, u, v: by[k] * (np.abs(u - v) / unit)**p, lambda s: s**(1 / p))
    if metric == "seuclidean" and set(params) == {"V"}:
        V = np.asarray(params["V"], dtype=np.float64)
        if V.shape != (d,):
            raise ValueError(f"metric_params: V must be {d} variances, one for each column")
        if not (V >= 0).all():
            raise ValueError("metric_params: a variance in V is negative or NaN")
        return _columns(X, lambda k, u, v: (u - v)**2 / V[k], np.sqrt)
    if metric == "canberra" and not params:
        def share(k, u, v):
            size = np.abs(u) + np.abs(v)
            return np.abs(u - v) / np.where(size > 0, size, 1)
        return _columns(X, share, lambda s: s)
    if metric in ("hamming", "matching") and not params:
        return _columns(X, lambda k, u, v: u != v, lambda s: s / d)
    if metric == "braycurtis" and not params:
        above = _columns(X, lambda k, u, v: np.abs(u - v), lambda s: s)
        if brute and given.kind != "O" and given not in (np.float32, np.float64):
            # (scikit-learn 1.9.1 asks SciPy about whole numbers in a search without a tree, which divides by the sum of |x + y|)
            below = _columns(X, lambda k, u, v: np.abs(u + v), lambda s: s)
            return lambda a, b: above(a, b) / below(a, b)
        below = _columns(X, lambda k, u, v: np.abs(u) + np.abs(v), lambda s: np.where(s > 0, s, 1))
        return lambda a, b: above(a, b) / below(a, b)
    if metric == "mahalanobis" and set(params) == {"VI"}:
        VI = np.asarray(params["VI"], dtype=np.float64)
        if VI.shape != (d, d):
            raise ValueError(f"metric_params: VI must be a {d}x{d} matrix")
        # (else the square of a distance could be negative)
        own = np.linalg.eigvalsh((VI + VI.T) / 2) if np.isfinite(VI).all() else np.array([np.nan])
        if not own.min() >= -1e-12 * abs(own).max():
            raise ValueError(_INDEFINITE)

        def mahalanobis(a, b):
            total = 0
            for k in range(d):
                gap = X[a:b, k, None] - X[a:, k]
                total = total + gap * sum(VI[k, m] * (X[a:b, m, None] - X[a:, m]) for m in range(d))
            below = total < 0
            if below.any():
                i, j = np.nonzero(below)
                # A rounding error below 0 is 0 (at most about (d + 1) eps of the sum of the terms' sizes, and as much again for
                # a VI that is rounded itself); more comes from an eigenvalue that is small beside another one.
                gap = np.abs(X[a + i] - X[a + j])
                if (total[i, j] < -4 * (d + 2) * sys.float_info.epsilon * ((gap @ np.abs(VI)) * gap).sum(axis=1)).any():
                    raise ValueError(_INDEFINITE)
            return np.sqrt(np.maximum(total, 0))
        return mahalanobis
    from scipy.spatial.distance import cdist
    return lambda a, b: cdist(X[a:b], X[a:], metric, **params)


def _columns(X, term, end):
    """Distances that are sums over the columns: of term(column's number, its values of the rows a to b, those from a on)."""
    def distances(a, b):
        total = 0
        for k, column in enumerate(X.T):
            total = total + term(k, column[a:b, None], column[a:])
        return end(total)
    return distances


def dbscan(X, eps=0.5, *, min_samples=5, metric="minkowski", metric_params=None, algorithm="auto", leaf_size=30, p=2,
           sample_weight=None, n_jobs=None, who="dbscan"):
    """Perform DBSCAN clustering from vector array or distance matrix: the core points' numbers, and each point's cluster
    (-1 for noise).  `who` is what a message calls the function."""
    _parameters(who, X, eps, min_samples, metric, metric_params, algorithm, leaf_size, p, sample_weight, n_jobs)
    eps, min_samples, params = float(eps), int(min_samples), dict(metric_params or {})
    from scipy import sparse
    sparsely = sparse.issparse(X)
    if algorithm != "auto" and not sparsely and not callable(metric) and metric in _NOT_TREE.get(algorithm, ()):
        raise ValueError(f"Metric '{metric}' not valid. Use sorted(sklearn.neighbors.VALID_METRICS['{algorithm}']) to get "
                         "valid options. Metric can also be a callable function.")
    if metric == "precomputed":
        return _precomputed(X, eps, min_samples, sample_weight)
    if sparsely:
        if not callable(metric) and metric not in _SPARSE:
            raise ValueError(f"Metric '{metric}' not valid for sparse input. Use sorted(sklearn.neighbors.VALID_METRICS_SPARSE"
                             "['brute']) to get valid options. Metric can also be a callable function.")
        if algorithm in ("ball_tree", "kd_tree"):
            warnings.warn("cannot use tree with sparse input: using brute force", UserWarning, stacklevel=2)
        X = X.toarray()
    X, given = _table(X)
    n, d = X.shape
    least, w = _least(min_samples, _weights(sample_weight, n), n)

    if metric == "wminkowski":
        metric = "minkowski"
    if not callable(metric) and "p" in params:
        warnings.warn("Parameter p is found in metric_params. The corresponding parameter from __init__ is ignored.",
                      SyntaxWarning, stacklevel=2)
        p = params.pop("p")
    p = 2.0 if p is None else p
    if metric == "minkowski":
        if not p > 0:
            raise InvalidParameterError(f"The 'p' parameter of {who} must be a float in the range (0.0, inf] or None. Got {p!r} instead.")
        if p < 1 and algorithm in ("ball_tree", "kd_tree"):
            raise ValueError(f'algorithm="{algorithm}" does not support 0 < p < 1 for the Minkowski metric. To resolve this '
                             'problem either set p >= 1 or algorithm="brute".')
        if p < 1:
            warnings.warn("Mind that for 0 < p < 1, Minkowski metrics are not distance metrics. Continuing the execution with "
                          "`algorithm='brute'`.", UserWarning, stacklevel=2)
    masked = None
    if metric == "nan_euclidean":
        # (points have no NaN here, so without another mark for a missing value it is euclidean)
        params.pop("copy", None)
        squared, missing = bool(params.pop("squared", False)), params.pop("missing_values", np.nan)
        masked = None if params else _present(X, missing, given)
        if masked is not None:
            X, params["squared"] = masked, squared
        elif squared and not params:
            metric = "sqeuclidean"
    if metric in _KERNEL and masked is None or metric == "minkowski" and p >= 1:
        if params.get("w") is None:
            params.pop("w", None)
        if params and (metric != "minkowski" or set(params) != {"w"}):
            raise TypeError(f"metric_params: {metric} has no parameter {sorted(params)[0]!r}")
        if not params:
            # (compared as scikit-learn's trees compare: sums in float64, of squares with eps*eps)
            return _done(_algos.call("density", "dbscan", (X, w), (n, d, eps, least, _KERNEL.get(metric, 3), p)))
    if metric == "minkowski":
        if p == math.inf:
            raise ValueError("MinkowskiDistance requires finite p. For p=inf, use ChebyshevDistance.")
        params["p"] = p
        with np.errstate(over="ignore", under="ignore"):
            if not 1e-290 < np.float64(eps)**p < 1e290:
                # (powers of the distances would be lost: lengths in units of eps)
                params["unit"], eps = eps, 1.0

    # All pairs, once each; so a metric that rounds differently both ways can't contradict itself.
    # (scikit-learn's own choice; nothing but a formula for whole numbers hangs on it here)
    brute = algorithm == "brute" or algorithm == "auto" and (n < 12 or d > 15)
    between, own, first, second, a = _between(X, metric, params, given, brute), np.empty(n, bool), [], [], 0
    while a < n:
        b = min(n, a + max(1, 2**20 // (n - a)))
        with np.errstate(divide="ignore", invalid="ignore", over="ignore", under="ignore"):
            near = between(a, b) <= eps
        # (by a metric with a name a point is its own neighbour, also a zero vector, for which some formulas give 1 or NaN:
        # scikit-learn has it so for a C-contiguous array, not for other layouts of the same numbers; one without any value
        # that isn't missing has no distance from itself either, there and here)
        own[a:b] = near.diagonal() | (not callable(metric) and masked is None)
        i, j = np.nonzero(near)
        later = j > i
        first.append((i[later] + a).astype(np.uint32))
        second.append((j[later] + a).astype(np.uint32))
        a = b
    i, j = np.concatenate(first), np.concatenate(second)
    return _lists(np.concatenate([i, j]), np.concatenate([j, i]), own, least, w)
