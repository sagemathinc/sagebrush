"""The measures of a clustering of scikit-learn 1.9.1's sklearn.metrics and sklearn.metrics.cluster, over the kernels of
engine/algo-metrics-cluster-metrics.

Arguments, defaults, checks and messages are scikit-learn's (from its documentation and its output).  On purpose different:
- The values are the definitions', to a few units in the last place (the pack's SPEC.md): far from the origin, for very large
  or small numbers, for constant clusters and near independence, where scikit-learn's lose digits or are wrong.
- adjusted_mutual_info_score is 0 where the agreement is exactly that of chance (scikit-learn: a rounding error, divided).
- v_measure_score(beta=0) with one true cluster is 0, not a ZeroDivisionError.
- Refused with a ValueError instead of a wrong number: distances that aren't finite, are negative or aren't 0 from a point to itself,
  whatever metric made them; a contingency table with counts that aren't whole, or more than 2**31 in all.
"""

import math
import numbers
import warnings

import numpy as np
import _algos

__all__ = ["adjusted_mutual_info_score", "adjusted_rand_score", "calinski_harabasz_score", "completeness_score",
           "contingency_matrix", "davies_bouldin_score", "expected_mutual_information", "fowlkes_mallows_score",
           "homogeneity_completeness_v_measure", "homogeneity_score", "mutual_info_score",
           "normalized_mutual_info_score", "pair_confusion_matrix", "rand_score", "silhouette_samples",
           "silhouette_score", "v_measure_score"]


class InvalidParameterError(ValueError, TypeError):
    """An argument of the wrong type or outside its range."""


class DataConversionWarning(UserWarning):
    """The data was converted on the way."""


# the pack's errors that the checks here leave to the kernel (engine/algos-metrics/src/cluster_metrics.rs, `code`)
_ERRORS = {-10: "the shapes of the data and the labels don't fit together",
           -11: "more than 2**31 points (or counts in a contingency table) are beyond the kernel's arithmetic",
           -13: "a distance is not finite: the metric is not defined for all pairs of these points",
           -14: "Negative values in data passed to `pairwise_distances`. Precomputed distance  need to have "
                "non-negative values..",
           -15: "The precomputed distance matrix contains non-zero elements on the diagonal. Use "
                "np.fill_diagonal(X, 0).",
           -16: "beta must be finite and at least 0",
           -17: "a cell lies outside the contingency table"}


def _call(kernel, arrays, numbers):
    got = _algos.call("metrics", kernel, arrays, numbers)
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    return got


# ---- the arguments

def _refuse(func, name, what, value):
    raise InvalidParameterError(f"The {name!r} parameter of {func} must be {what}. Got {value!r} instead.")


def _is_sparse(a):
    # (an array has none of these; scipy.sparse isn't loaded to ask)
    return hasattr(a, "tocsr") and hasattr(a, "nnz")


def _array_like(a):
    return not _is_sparse(a) and not np.isscalar(a) and any(hasattr(a, x) for x in ("__len__", "shape", "__array__"))


def _need_arrays(func, *named, what="an array-like"):
    for name, a in named:
        if not _array_like(a):
            _refuse(func, name, what, a)


def _finite(a, name="", dtype=None):
    """a, if it holds no NaN, infinity or complex number (dtype: the one a message names)"""
    if a.dtype.kind == "c":
        raise ValueError(f"Complex data not supported\n{a}\n")
    if a.dtype.kind == "O" and any(v != v for v in a.reshape(-1).tolist()):
        raise ValueError("Input contains NaN")
    if a.dtype.kind == "f" and not np.isfinite(a).all():
        name = f" {name}" if name else ""
        if np.isnan(a).any():
            raise ValueError(f"Input{name} contains NaN.")
        raise ValueError(f"Input{name} contains infinity or a value too large for dtype({(dtype or a.dtype.name)!r}).")
    return a


def _matrix(X, name="X", dtype=None):
    """X as a C-contiguous array of finite float64, in rows, and whether it was float32"""
    A = np.asarray(X.toarray() if _is_sparse(X) else X)
    if A.dtype.kind in "USV":
        raise ValueError("dtype='numeric' is not compatible with arrays of bytes/strings.Convert your data to numeric "
                         "values explicitly instead.")
    if A.dtype.kind == "O" and A.ndim:
        A = A.astype(np.float64)
    if A.ndim < 2:
        raise ValueError(f"Expected 2D array, got {'1D' if A.ndim else 'scalar'} array instead:\narray={A}.\n"
                         "Reshape your data either using array.reshape(-1, 1) if your data has a single feature or "
                         "array.reshape(1, -1) if it contains a single sample.")
    if A.ndim > 2:
        raise ValueError(f"Found array with dim {A.ndim}, while dim <= 2 is required.")
    _finite(A, name, dtype)
    for size, what in zip(A.shape, ("sample", "feature")):
        if size == 0:
            raise ValueError(f"Found array with 0 {what}(s) (shape={A.shape}) while a minimum of 1 is required.")
    return np.ascontiguousarray(A.astype(np.float64, copy=False)), A.dtype == np.float32


def _same_length(*sizes):
    if len(set(sizes)) > 1:
        raise ValueError(f"Found input variables with inconsistent numbers of samples: {list(sizes)}")


def _codes(a):
    """labels as uint32, equal where the labels are and in their order, and the largest"""
    if a.size == 0:
        return np.zeros(0, dtype=np.uint32), 0
    if a.dtype.kind in "iub":
        low, high = int(a.min()), int(a.max())
        if high - low < 2**32:
            # (whole numbers without a sort: the kernel numbers them)
            a = a if a.dtype == np.uint64 else a.astype(np.int64)
            return np.ascontiguousarray((a - a.dtype.type(low)).astype(np.uint32)), high - low
    values, codes = np.unique(a, return_inverse=True)
    return np.ascontiguousarray(codes.reshape(-1).astype(np.uint32)), len(values) - 1


def _points(func, X, labels, sparse=False):
    """the points and their labels, checked; whether X was float32"""
    _need_arrays(func, *(() if sparse and _is_sparse(X) else (("X", X),)),
                 what="an array-like or a sparse array or matrix" if sparse else "an array-like")
    _need_arrays(func, ("labels", labels))
    # (this one converts before it checks)
    X, single = _matrix(X, dtype="float64" if func == "calinski_harabasz_score" else None)
    y = np.asarray(labels)
    if y.ndim > 2:
        raise ValueError(f"Found array with dim {y.ndim}, while dim <= 2 is required.")
    if y.ndim == 2 and y.shape[1] == 1:
        warnings.warn("A column-vector y was passed when a 1d array was expected. Please change the shape of y to "
                      "(n_samples, ), for example using ravel().", DataConversionWarning, stacklevel=4)
        y = y.reshape(-1)
    if y.ndim != 1:
        raise ValueError(f"y should be a 1d array, got an array of shape {y.shape} instead.")
    _finite(y, "y")
    _same_length(len(X), len(y))
    return X, y, single


def _tiny(X):
    """whether all numbers are below 2**-400 in size: the kernel then takes a second copy"""
    limit = 2.0**-400
    return bool((np.abs(X[:1]) < limit).all() and (np.abs(X) < limit).all())


def _clusters_error(codes, n):
    raise ValueError(f"Number of labels is {len(np.unique(codes))}. Valid values are 2 to n_samples - 1 (inclusive)")


# ---- measures from the data

_KERNEL_METRICS = {"euclidean": 0, "l2": 0, "nan_euclidean": 0, "sqeuclidean": 1, "manhattan": 2, "cityblock": 2,
                   "l1": 2, "precomputed": 3}
_BOOLEAN = ("dice", "jaccard", "rogerstanimoto", "russellrao", "sokalsneath", "yule")
_METRICS = {*_KERNEL_METRICS, *_BOOLEAN, "braycurtis", "canberra", "chebyshev", "correlation", "cosine", "hamming",
            "haversine", "mahalanobis", "matching", "minkowski", "seuclidean", "wminkowski"}
# (what refuses an argument it doesn't have, as there)
_NAMED = {"euclidean": "euclidean_distances", "l2": "euclidean_distances", "nan_euclidean": "nan_euclidean_distances",
          "manhattan": "manhattan_distances", "l1": "manhattan_distances", "cityblock": "manhattan_distances",
          "cosine": "cosine_distances", "haversine": "haversine_distances"}


def _distances(X, metric, kwds):
    """all distances between the rows of X"""
    n = len(X)
    # (refused before they are computed, if there is no room for them)
    _algos.room("metrics", "silhouette", (n * n, n), (n, n, 3, n, 0))
    if metric == "cosine":
        size = np.sqrt((X * X).sum(axis=1))
        unit = X / np.where(size == 0, 1.0, size)[:, None]
        D = np.clip(1.0 - unit @ unit.T, 0.0, 2.0)
        np.fill_diagonal(D, 0.0)
        return D
    if metric == "nan_euclidean":
        # (over the columns that both rows have, times all columns over these)
        here, total = X != kwds["missing_values"], 0.0
        both = here.astype(np.float64)
        for x, h in zip(X.T, here.T):
            total = total + np.where(h[:, None] & h, (x[:, None] - x)**2, 0.0)
        with np.errstate(divide="ignore", invalid="ignore"):
            total = total / (both @ both.T) * X.shape[1]
        return np.ascontiguousarray(total if kwds["squared"] else np.sqrt(total))
    if metric == "haversine":
        if X.shape[1] != 2:
            raise ValueError("Haversine distance only valid in 2 dimensions")
        (a, b), c = X.T, np.cos(X[:, 0])
        h = np.sin((a[:, None] - a) / 2)**2 + c[:, None] * c * np.sin((b[:, None] - b) / 2)**2
        return 2.0 * np.arcsin(np.sqrt(np.clip(h, 0.0, 1.0)))
    from scipy.spatial.distance import cdist
    if metric in _BOOLEAN:
        if ((X != 0) & (X != 1)).any():
            warnings.warn(f"Data was converted to boolean for metric {metric}", DataConversionWarning, stacklevel=4)
        X = X != 0
    elif metric == "seuclidean" and kwds.get("V") is None:
        kwds = {**kwds, "V": np.var(X, axis=0, ddof=1)}
    elif metric == "mahalanobis" and kwds.get("VI") is None:
        kwds = {**kwds, "VI": np.linalg.inv(np.cov(X.T)).T}
    elif metric == "matching":
        metric = "hamming"
    elif metric == "wminkowski":
        raise ValueError("Unknown Distance Metric: wminkowski")
    return np.ascontiguousarray(cdist(X, X, metric, **kwds).astype(np.float64, copy=False))


def _silhouettes(func, X, y, single, metric, kwds):
    """the silhouettes, and their mean"""
    n, (codes, top) = len(X), _codes(y)
    kwds = {k: v for k, v in kwds.items() if k != "n_jobs"}  # (one thread: the same result)
    if metric == "minkowski" and not set(kwds) - {"p"} and kwds.get("p", 2) in (1, 2):
        metric, kwds = "euclidean" if kwds.get("p", 2) == 2 else "manhattan", {}
    kind = _KERNEL_METRICS.get(metric) if isinstance(metric, str) else None
    if isinstance(metric, str) and metric in ("euclidean", "l2", "nan_euclidean") and kwds.pop("squared", False):
        kind = 1
    if isinstance(metric, str) and metric == "nan_euclidean":
        # (points have no NaN here, so without another mark for a missing value it is euclidean)
        kwds.pop("copy", None)
        given = kwds.pop("missing_values", np.nan)
        missing = float(given)
        if single and not isinstance(given, (np.generic, np.ndarray)):
            # (Python's numbers are compared in the type of the data, NumPy's in the wider one of both)
            missing = float(np.float32(missing))
        if not kwds and (X == missing).any():
            X, kind = _distances(X, metric, {"missing_values": missing, "squared": kind == 1}), 3
    if kwds and isinstance(metric, str) and metric in _NAMED:
        raise TypeError(f"{_NAMED[metric]}() got an unexpected keyword argument {next(iter(kwds))!r}")
    if not 1 < n or top == 0:
        _clusters_error(codes, n)
    if kind == 3:
        if X.shape[1] != n:
            raise ValueError(f"Precomputed metric requires shape (n_queries, n_indexed). Got {X.shape} for {n} indexed.")
    elif kind is None or (kind == 1 and kwds):
        X, kind = _distances(X, metric, kwds), 3
        if (X.diagonal() > 1e-6).any():
            raise ValueError(f"the metric {metric!r} gives a point a distance other than 0 from itself")
    if kind == 3:
        own = np.abs(X.diagonal())
        # (rounding errors, as large as scikit-learn takes them, are no distance)
        if own.any() and (own <= 100 * np.finfo(np.float32 if single else np.float64).eps).all():
            X = X.copy()
            np.fill_diagonal(X, 0.0)
    # arrays: the points or the distances, the labels; numbers: rows, columns, the metric, the largest label, tiny numbers
    got = _algos.call("metrics", "silhouette", (X, codes), (*X.shape, kind, top, _tiny(X)))
    if got == -12:
        _clusters_error(codes, n)
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    return got


def _check_metric(func, metric):
    if not callable(metric) and not (isinstance(metric, str) and metric in _METRICS):
        _refuse(func, "metric", f"a str among {{{', '.join(map(repr, sorted(_METRICS)))}}} or a callable", metric)


def silhouette_samples(X, labels, *, metric="euclidean", **kwds):
    """The silhouette coefficient of each row of X: (b - a) / max(a, b), with a the mean distance to the other points of
    its cluster and b the least mean distance to the points of another one; 0 for a point alone in its cluster."""
    X, y, single = _points("silhouette_samples", X, labels, sparse=True)
    _check_metric("silhouette_samples", metric)
    samples = _silhouettes("silhouette_samples", X, y, single, metric, kwds)[0]
    # (scikit-learn computes these metrics in the type of the data)
    keeps = metric in ("euclidean", "l2", "nan_euclidean", "cosine", "precomputed") if isinstance(metric, str) else False
    return samples.astype(np.float32) if single and keeps else samples


def silhouette_score(X, labels, *, metric="euclidean", sample_size=None, random_state=None, **kwds):
    """The mean silhouette coefficient of all rows of X, or of `sample_size` of them drawn at random."""
    func = "silhouette_score"
    _need_arrays(func, *(() if _is_sparse(X) else (("X", X),)), what="an array-like or a sparse array or matrix")
    _need_arrays(func, ("labels", labels))
    _check_metric(func, metric)
    if sample_size is not None and not (isinstance(sample_size, numbers.Integral) and sample_size >= 1):
        _refuse(func, "sample_size", "an int in the range [1, inf) or None", sample_size)
    whole = isinstance(random_state, numbers.Integral) and 0 <= random_state <= 4294967295
    if not (random_state is None or whole or isinstance(random_state, np.random.RandomState)):
        _refuse(func, "random_state", "an int in the range [0, 4294967295], an instance of "
                "'numpy.random.mtrand.RandomState' or None", random_state)
    X, y, single = _points(func, X, labels, sparse=True)
    if sample_size is not None:
        rng = np.random.RandomState(random_state) if whole else random_state or np.random.mtrand._rand
        rows = rng.permutation(len(X))[:int(sample_size)]
        X, y = X[rows], y[rows]
        if isinstance(metric, str) and metric == "precomputed":
            X = X[:, rows]
        X = np.ascontiguousarray(X)
    return float(_silhouettes(func, X, y, single, metric, kwds)[1][0])


def _from_centroids(func, index, X, labels):
    X, y, _ = _points(func, X, labels)
    codes, top = _codes(y)
    # arrays: the points, the labels; numbers: rows, columns, the index, the largest label, tiny numbers
    got = _algos.call("metrics", "centroids", (X, codes), (*X.shape, index, top, _tiny(X)))
    if got == -12:
        _clusters_error(codes, len(X))
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    return float(got[0][0])


def calinski_harabasz_score(X, labels):
    """The spread between the clusters over the spread within them: B (n - k) / (W (k - 1)); 1.0 if W is 0."""
    return _from_centroids("calinski_harabasz_score", 0, X, labels)


def davies_bouldin_score(X, labels):
    """The mean over the clusters of the largest (s_k + s_l) / |c_k - c_l|, with s the mean distance of a cluster's points to
    its centroid c; the smaller the better."""
    return _from_centroids("davies_bouldin_score", 1, X, labels)


# ---- the agreement of two clusterings

# the kernel's measures (engine/algos-metrics/src/cluster_metrics.rs, AGREEMENT)
_CELLS, _PAIRS, _RAND, _ADJUSTED_RAND, _FOWLKES, _INFORMATION, _HOMOGENEITY, _NORMALIZED, _ADJUSTED, _EXPECTED = range(10)
_MEANS = {"arithmetic": 0, "geometric": 1, "min": 2, "max": 3}


def _agreement(measure, a, b, option=0):
    (a, top), (b, other) = _codes(a), _codes(b)
    return _call("agreement", (a, b, None, None, None), (measure, option, top, other))


def _kind(a):
    if a.dtype.kind == "f" and (a != np.trunc(a)).any():
        return "continuous"
    return "multiclass" if len(np.unique(a)) > 2 else "binary"


def _clusterings(labels_true, labels_pred):
    """both labellings as arrays, checked"""
    both = [np.asarray(x) for x in (labels_true, labels_pred)]
    for a in both:
        if a.ndim > 2:
            raise ValueError(f"Found array with dim {a.ndim}, while dim <= 2 is required.")
        _finite(a)
    if any(a.dtype.kind == "f" and (a != np.trunc(a)).any() for a in both):
        label, target = map(_kind, both)
        warnings.warn("Clustering metrics expects discrete values but received "
                      f"{label} values for label, and {target} values for target", UserWarning, stacklevel=4)
    for name, a in zip(("labels_true", "labels_pred"), both):
        if a.ndim != 1:
            raise ValueError(f"{name} must be 1D: shape is {a.shape}")
    _same_length(*map(len, both))
    return both


def _checked(func, labels_true, labels_pred):
    _need_arrays(func, ("labels_true", labels_true), ("labels_pred", labels_pred))
    return _clusterings(labels_true, labels_pred)


def _check_average(func, average_method):
    if not (isinstance(average_method, str) and average_method in _MEANS):
        _refuse(func, "average_method", f"a str among {{{', '.join(map(repr, sorted(_MEANS)))}}}", average_method)


def contingency_matrix(labels_true, labels_pred, *, eps=None, sparse=False, dtype=np.int64):
    """How many points have each pair of labels: a row for each true label, a column for each predicted one, both in order."""
    func = "contingency_matrix"
    for name, a in (("labels_true", labels_true), ("labels_pred", labels_pred)):
        _need_arrays(func, (name, a), what="an array-like" if a is None else "an array-like or None")
    if eps is not None and not (isinstance(eps, numbers.Real) and 0 <= eps < math.inf):
        _refuse(func, "eps", "a float in the range [0.0, inf) or None", eps)
    if not isinstance(sparse, (bool, np.bool_)):
        _refuse(func, "sparse", "an instance of 'bool' or an instance of 'numpy.bool'", sparse)
    if eps is not None and sparse:
        raise ValueError("Cannot set 'eps' when sparse=True")
    a, b = np.asarray(labels_true), np.asarray(labels_pred)
    if a.ndim != 1 or b.ndim != 1:
        raise ValueError("coordinates and data arrays must be 1-D")
    if len(a) != len(b):
        raise ValueError("all index and data arrays must have the same length")
    rows, columns, counts, shape = _agreement(_CELLS, a, b)
    shape = tuple(shape.tolist())
    rows, columns, counts = rows.astype(np.int64), columns.astype(np.int64), counts.astype(dtype)
    if sparse:
        from scipy.sparse import csr_matrix
        return csr_matrix((counts, (rows, columns)), shape=shape, dtype=dtype)
    table = np.zeros(shape, dtype=dtype)
    table[rows, columns] = counts
    return table if eps is None else table + eps


def pair_confusion_matrix(labels_true, labels_pred):
    """[[TN, FP], [FN, TP]] over all ordered pairs of points; positive is a pair in one cluster."""
    halves, = _agreement(_PAIRS, *_checked("pair_confusion_matrix", labels_true, labels_pred))
    tn, fp, fn, tp = (low + (high << 32) for low, high in halves.tolist())
    return np.array([[tn, fp], [fn, tp]], dtype=np.int64)


def rand_score(labels_true, labels_pred):
    """The part of the pairs of points on which the clusterings agree."""
    return float(_agreement(_RAND, *_checked("rand_score", labels_true, labels_pred))[0][0])


def adjusted_rand_score(labels_true, labels_pred):
    """The Rand index, adjusted for chance: 1 for equal clusterings, 0 on average for random ones."""
    return float(_agreement(_ADJUSTED_RAND, *_checked("adjusted_rand_score", labels_true, labels_pred))[0][0])


def fowlkes_mallows_score(labels_true, labels_pred):
    """TP / sqrt((TP + FP) (TP + FN)) over the pairs of points."""
    return float(_agreement(_FOWLKES, *_checked("fowlkes_mallows_score", labels_true, labels_pred))[0][0])


def _cells(contingency):
    """the nonempty cells of a contingency table (rows, columns, counts), and its shape"""
    if _is_sparse(contingency):
        table = contingency.tocoo()
        shape, rows, columns, counts = table.shape, table.row, table.col, np.asarray(table.data)
        _finite(counts)
    else:
        table = np.asarray(contingency)
        if table.ndim == 2 and table.dtype.kind in "iub":
            _finite(table)
        else:
            table = _matrix(contingency, "")[0]
        shape, (rows, columns) = table.shape, np.nonzero(table)
        counts = table[rows, columns]
    counts = np.ascontiguousarray(counts.astype(np.float64))
    if (counts != np.trunc(counts)).any():
        raise ValueError("the counts of a contingency table must be whole numbers")
    if counts.size and counts.min() < 0:
        raise ValueError("the counts of a contingency table must not be negative")
    # (as scikit-learn, whose logarithm refuses it: there is no information in no points)
    if not counts.any():
        raise ValueError("expected a positive input, got 0.0")
    return [np.ascontiguousarray(rows.astype(np.uint32)), np.ascontiguousarray(columns.astype(np.uint32)), counts], shape


def mutual_info_score(labels_true, labels_pred, *, contingency=None):
    """The mutual information of the clusterings in nats, from their labels or from their contingency table."""
    func = "mutual_info_score"
    for name, a in (("labels_true", labels_true), ("labels_pred", labels_pred)):
        if a is not None:
            _need_arrays(func, (name, a), what="an array-like or None")
    if contingency is None:
        a, b = _clusterings(labels_true, labels_pred)
        if not len(a):
            raise ValueError("expected a positive input, got 0.0")
        return float(_agreement(_INFORMATION, a, b)[0][0])
    if not _is_sparse(contingency):
        _need_arrays(func, ("contingency", contingency), what="an array-like, a sparse array or matrix or None")
    cells, shape = _cells(contingency)
    return float(_call("agreement", (None, None, *cells), (_INFORMATION, 0, *shape))[0][0])


def expected_mutual_information(contingency, n_samples):
    """The mean mutual information of random clusterings with the clusters' sizes of this contingency table."""
    cells, shape = _cells(contingency)
    if cells[2].sum() != n_samples:
        raise ValueError("n_samples must be the sum of the contingency table")
    return float(_call("agreement", (None, None, *cells), (_EXPECTED, 0, *shape))[0][0])


def _homogeneity(func, labels_true, labels_pred, beta=1.0):
    _need_arrays(func, ("labels_true", labels_true), ("labels_pred", labels_pred))
    if not (isinstance(beta, numbers.Real) and 0 <= beta < math.inf):
        _refuse(func, "beta", "a float in the range [0.0, inf)", beta)
    return tuple(_agreement(_HOMOGENEITY, *_clusterings(labels_true, labels_pred), float(beta))[0].tolist())


def homogeneity_completeness_v_measure(labels_true, labels_pred, *, beta=1.0):
    """Homogeneity (each cluster has points of one class), completeness (each class is in one cluster), and their weighted
    harmonic mean (1 + beta) h c / (beta h + c)."""
    return _homogeneity("homogeneity_completeness_v_measure", labels_true, labels_pred, beta)


def homogeneity_score(labels_true, labels_pred):
    """How far each cluster has points of one class only: 1 if all have."""
    return _homogeneity("homogeneity_score", labels_true, labels_pred)[0]


def completeness_score(labels_true, labels_pred):
    """How far the points of each class are in one cluster: 1 if all are."""
    return _homogeneity("completeness_score", labels_true, labels_pred)[1]


def v_measure_score(labels_true, labels_pred, *, beta=1.0):
    """The weighted harmonic mean of homogeneity and completeness."""
    return _homogeneity("v_measure_score", labels_true, labels_pred, beta)[2]


def normalized_mutual_info_score(labels_true, labels_pred, *, average_method="arithmetic"):
    """The mutual information over a mean of the two entropies."""
    func = "normalized_mutual_info_score"
    _need_arrays(func, ("labels_true", labels_true), ("labels_pred", labels_pred))
    _check_average(func, average_method)
    return float(_agreement(_NORMALIZED, *_clusterings(labels_true, labels_pred), _MEANS[average_method])[0][0])


def adjusted_mutual_info_score(labels_true, labels_pred, *, average_method="arithmetic"):
    """The mutual information adjusted for chance: (MI - E) / (mean of the entropies - E)."""
    func = "adjusted_mutual_info_score"
    _need_arrays(func, ("labels_true", labels_true), ("labels_pred", labels_pred))
    _check_average(func, average_method)
    return float(_agreement(_ADJUSTED, *_clusterings(labels_true, labels_pred), _MEANS[average_method])[0][0])
