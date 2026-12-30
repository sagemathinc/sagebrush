"""HDBSCAN as scikit-learn 1.9.1's sklearn.cluster.HDBSCAN has it, over the kernel of engine/algo-density-hdbscan.

`fit` takes the estimator's parameters (all but leaf_size, n_jobs and copy, which change no result: X is never written
to) and gives an object with its labels_, probabilities_, centroids_, medoids_ and dbscan_clustering.  The rules and the
messages are those of scikit-learn's sklearn/cluster/_hdbscan/hdbscan.py (BSD 3-Clause, see NOTICE.md).

Where it differs on purpose (the kernel's own points: engine/algo-density-hdbscan/SPEC.md, "Deviations"):
- Edges of equal weight, which are normal for min_samples > 1, are taken in the order they were found.  scikit-learn's
  sort leaves that order open, so there its labels can be others.  merged=True instead merges equal heights at once: the
  clusters don't depend on the order of the rows then, and few dimensions are much faster.
- A matrix of distances may be asymmetric by rounding, as there; the larger entry counts.  Entries below 0 and a diagonal
  that isn't 0 are taken as 0 where that is rounding (1 - numpy.corrcoef(X) has both), and refused otherwise.
- Rows with NaN or infinity don't disturb the centres.
- Metrics with parameters of their own (seuclidean, mahalanobis, wminkowski), those on booleans, haversine and
  nan_euclidean, and sparse input, are refused.
"""

import warnings
from operator import index

import numpy as np

_KERNEL = {"euclidean": 0, "l2": 0, "manhattan": 1, "cityblock": 1, "l1": 1, "chebyshev": 2, "infinity": 2,
           "minkowski": 3, "p": 3}
_NAMES = ("euclidean", "cityblock", "chebyshev", "minkowski")  # (scipy.spatial.distance's)
_BALL = ("braycurtis", "canberra", "hamming")  # (by matrix here, but scikit-learn's ball tree takes them)
_MATRIX = _BALL + ("correlation", "cosine", "sqeuclidean")
_REFUSED = ("dice", "haversine", "jaccard", "mahalanobis", "matching", "nan_euclidean", "pyfunc", "rogerstanimoto",
            "russellrao", "seuclidean", "sokalmichener", "sokalsneath", "wminkowski", "yule")
_ERRORS = {-10: "min_cluster_size must be at least 2",
           -11: "min_samples must be between 1 and the number of samples without NaN or infinity",
           -12: "alpha must be a finite number above 0",
           -13: "cluster_selection_epsilon must be finite and not negative",
           -14: "the Minkowski metric needs p >= 1",
           -15: "np.nan values found in precomputed-dense",
           -16: "a distance is negative",
           -17: "the distance matrix is asymmetric",
           -18: "the distance of a sample to itself is not 0",
           -19: "HDBSCAN requires more than one sample",
           -20: "too many samples for the address space",
           -21: "a distance is larger than the largest float64"}
_BLOCK = 256
_ROUNDING = 1e-9


def _must(name, what, value):
    return ValueError(f"The {name!r} parameter of HDBSCAN must be {what}. Got {value!r} instead.")


def _count(name, value, least, what):
    try:
        n = index(value)
    except TypeError:
        n = least - 1
    if n < least or isinstance(value, bool) and least > 1:
        raise _must(name, what, value)
    return n


def _real(name, value, what, ok):
    if not isinstance(value, (int, float, np.integer, np.floating)) or not ok(value):
        raise _must(name, what, value)
    return float(value)


def _table(X):
    if hasattr(X, "tocsr"):
        raise NotImplementedError("HDBSCAN of a sparse matrix is not supported; pass a dense array")
    X = np.asarray(X)
    if X.dtype.kind == "c":
        raise ValueError(f"Complex data not supported\n{X}\n")
    X = X.astype(np.float64, copy=False)
    if X.ndim < 2:
        kind = "scalar" if X.ndim == 0 else "1D"
        raise ValueError(f"Expected 2D array, got {kind} array instead:\narray={X}.\nReshape your data either using "
                         "array.reshape(-1, 1) if your data has a single feature or array.reshape(1, -1) if it contains "
                         "a single sample.")
    if X.ndim > 2:
        raise ValueError(f"Found array with dim {X.ndim}, while dim <= 2 is required by HDBSCAN.")
    for n, what in zip(X.shape, ("sample", "feature")):
        if n == 0:
            raise ValueError(f"Found array with 0 {what}(s) (shape={X.shape}) while a minimum of 1 is required by HDBSCAN.")
    return np.ascontiguousarray(X)


def _symmetric(D):
    """D as the kernel takes it: exactly symmetric, with a diagonal of 0; D itself if it is so already."""
    n = len(D)
    if D.shape[1] != n:
        raise ValueError("The precomputed distance matrix is expected to be symmetric, however it has shape "
                         f"{D.shape}. Please verify that the distance matrix was constructed correctly.")
    if np.isnan(D).any():
        raise ValueError("np.nan values found in precomputed-dense")
    parts = [slice(i, i + _BLOCK) for i in range(0, n, _BLOCK)]
    scale = max(float(np.max(np.where(np.isinf(D[p]), 0, np.abs(D[p])))) for p in parts)
    if D.min() < -_ROUNDING * scale:
        raise ValueError("The precomputed distance matrix has negative values. Please verify that the distance matrix "
                         "was constructed correctly.")
    if np.abs(np.diagonal(D)).max() > _ROUNDING * scale:
        raise ValueError("The precomputed distance matrix is expected to have zeros on its diagonal. Please verify that "
                         "the distance matrix was constructed correctly.")
    out = None
    if D.min() < 0 or np.diagonal(D).any():
        out = np.maximum(D, 0)
        np.fill_diagonal(out, 0)
        D = out
    for p in parts:
        a, b = D[p], D[:, p].T
        if (a == b).all():
            continue
        larger = np.maximum(a, b)
        # (scikit-learn's tolerance; in small units its absolute part is made smaller)
        far = a != b
        if not (np.abs(a[far] - b[far]) <= 1e-7 * np.minimum(a, b)[far] + 1e-9 * min(1.0, scale)).all():
            raise ValueError("The precomputed distance matrix is expected to be symmetric, however its values appear to be "
                             "asymmetric. Please verify that the distance matrix was constructed correctly.")
        if out is None:
            out = D = D.copy()
        out[p] = larger
        out[:, p] = larger.T
    return D


def _between(A, B, metric, options, trees=False):
    """The distances of A's rows to B's.  trees: as scikit-learn's ball tree has them, where that isn't as SciPy."""
    if callable(metric) or "w" in options or _KERNEL.get(metric) == 0 or metric == "sqeuclidean":
        from scipy.spatial.distance import cdist
        return cdist(A, B, metric if callable(metric) or metric not in _KERNEL else _NAMES[_KERNEL[metric]], **options)
    p = options.get("p")
    if options.keys() - ({"p"} if _KERNEL.get(metric) == 3 else ()):
        raise TypeError(f"the metric {metric!r} got an unexpected keyword argument {next(iter(options))!r}")
    if metric in ("cosine", "correlation"):
        def unit(M):
            if metric == "correlation":
                M = M - M.mean(axis=1, keepdims=True)
            size = np.sqrt((M * M).sum(axis=1))
            # (scikit-learn: a row of zeros is at the distance 1 from any other; a correlation with one is NaN)
            size[size == 0] = 1 if metric == "cosine" else np.nan
            return M / size[:, None]
        return np.clip(1 - unit(A) @ unit(B).T, 0, 2)
    # (column by column: scipy.spatial.distance goes from pair to pair in Python)
    D, below = np.zeros((len(A), len(B))), 0
    for x, y in zip(A.T, B.T):
        gap = np.abs(x[:, None] - y)
        if metric == "hamming":
            D += gap != 0
        elif metric == "canberra":
            size = np.abs(x)[:, None] + np.abs(y)
            D += gap / np.where(size == 0, 1, size)
        elif metric == "braycurtis":
            D += gap
            below = below + (np.abs(x)[:, None] + np.abs(y) if trees else np.abs(x[:, None] + y))
        elif _KERNEL[metric] == 2 or p == np.inf:
            np.maximum(D, gap, out=D)
        else:
            D += gap if p is None else gap**p
    if metric == "hamming":
        D /= A.shape[1]
    elif metric == "braycurtis":
        D /= np.where((below == 0) & (D == 0), 1, below)
    elif p is not None and p != np.inf:
        D **= 1 / p
    return D


def _all_pairs(X, metric, options, trees):
    if callable(metric):
        from scipy.spatial.distance import pdist, squareform
        return squareform(pdist(X, metric, **options))
    D = np.empty((len(X), len(X)))
    for i in range(0, len(X), _BLOCK):
        D[i:i + _BLOCK] = _between(X[i:i + _BLOCK], X, metric, options, trees)
    np.fill_diagonal(D, 0)
    return D


class Clustering:
    """What `fit` found: labels_, probabilities_ and, if asked for, centroids_ and medoids_."""

    def dbscan_clustering(self, cut_distance, min_cluster_size=5):
        """The clusters of DBSCAN without border points at the distance cut_distance; smaller ones are noise."""
        if isinstance(cut_distance, str):
            raise TypeError("must be real number, not str")
        cut, least = float(cut_distance), int(min_cluster_size)
        n, low = len(self.labels_), self._merged
        up, rank = list(range(n)), [0] * n

        def find(i):
            while up[i] != i:
                up[i] = up[up[i]]
                i = up[i]
            return i

        order = np.argsort(self._weights, kind="stable")
        order = order[self._weights[order] < cut]
        rows = np.flatnonzero(self.labels_ > -2)
        for a, b in rows[self._ends[order]].tolist():
            a, b = find(a), find(b)
            # A cluster is numbered by its root: its first point if merged, else the one that scikit-learn's joins by
            # rank arrive at (a new node of the tree is joined to a, and then b to both).
            if low:
                up[max(a, b)] = min(a, b)
                continue
            rank[a] = max(rank[a], 1)
            if rank[b] < rank[a]:
                up[b] = a
            else:
                rank[b] += rank[a] == rank[b]
                up[a] = b
        root = np.array([find(i) for i in range(n)])
        # (all rows count here, those with NaN and infinity too, each alone)
        big = np.bincount(root, minlength=n) >= least
        big &= root == np.arange(n)
        number = np.where(big, np.cumsum(big) - 1, -1)
        return np.where(self.labels_ < -1, self.labels_, number[root]).astype(np.int64)


def _centers(found, X, metric, options, which):
    count = int(found.labels_.max(initial=-1)) + 1
    if which != "medoid":
        found.centroids_ = np.empty((count, X.shape[1]))
    if which != "centroid":
        found.medoids_ = np.empty((count, X.shape[1]))
    for k in range(count):
        mine = found.labels_ == k
        points, weights = X[mine], found.probabilities_[mine]
        # (a cluster selected together with one that holds it may have no point of its own)
        if len(points) == 0:
            for name in ("centroids_", "medoids_"):
                if hasattr(found, name):
                    getattr(found, name)[k] = np.nan
            continue
        if which != "medoid":
            found.centroids_[k] = np.average(points, weights=weights, axis=0)
        if which != "centroid":
            sums = [(_between(points[i:i + _BLOCK], points, metric, options) * weights).sum(axis=1)
                    for i in range(0, len(points), _BLOCK)]
            found.medoids_[k] = points[np.argmin(np.concatenate(sums))]


def fit(X, *, min_cluster_size=5, min_samples=None, cluster_selection_epsilon=0.0, max_cluster_size=None,
        metric="euclidean", metric_params=None, alpha=1.0, algorithm="auto", cluster_selection_method="eom",
        allow_single_cluster=False, store_centers=None, merged=False):
    """HDBSCAN of the rows of X, or of a matrix of distances with metric="precomputed" (inf: no connection)."""
    m = _count("min_cluster_size", min_cluster_size, 2, "an int in the range [2, inf)")
    k = m if min_samples is None else _count("min_samples", min_samples, 1, "an int in the range [1, inf) or None")
    largest = 0 if max_cluster_size is None else _count("max_cluster_size", max_cluster_size, 1,
                                                        "None or an int in the range [1, inf)")
    epsilon = _real("cluster_selection_epsilon", cluster_selection_epsilon, "a float in the range [0.0, inf)",
                    lambda v: 0 <= v < np.inf)
    alpha = _real("alpha", alpha, "a float in the range (0.0, inf)", lambda v: 0 < v < np.inf)
    if algorithm not in ("auto", "brute", "kd_tree", "ball_tree"):
        raise _must("algorithm", "a str among {'auto', 'ball_tree', 'brute', 'kd_tree'}", algorithm)
    if cluster_selection_method not in ("eom", "leaf"):
        raise _must("cluster_selection_method", "a str among {'eom', 'leaf'}", cluster_selection_method)
    if not isinstance(allow_single_cluster, (bool, np.bool_)):
        raise _must("allow_single_cluster", "an instance of 'bool' or an instance of 'numpy.bool'", allow_single_cluster)
    if store_centers not in (None, "centroid", "medoid", "both"):
        raise _must("store_centers", "None or a str among {'both', 'centroid', 'medoid'}", store_centers)
    if not (metric_params is None or isinstance(metric_params, dict)):
        raise _must("metric_params", "an instance of 'dict' or None", metric_params)
    options, given = dict(metric_params or {}), metric == "precomputed"
    if not (callable(metric) or given or metric in _KERNEL or metric in _MATRIX):
        if metric not in _REFUSED:
            names = ", ".join(map(repr, sorted({"precomputed", *_KERNEL, *_MATRIX, *_REFUSED})))
            raise _must("metric", f"a str among {{{names}}} or a callable", metric)
        raise NotImplementedError(f"HDBSCAN with metric={metric!r} is not supported; pass the matrix of distances, with "
                                  "metric='precomputed'")
    if given and store_centers is not None:
        raise ValueError("Cannot store centers when using a precomputed distance matrix.")

    X = _table(X)
    if given:
        if np.isnan(X).any():
            raise ValueError("np.nan values found in precomputed-dense")
        usable = np.ones(len(X), bool)
    else:
        usable = np.isfinite(X).all(axis=1)
    n = int(usable.sum())
    if n == 1:
        raise ValueError("n_samples=1 while HDBSCAN requires more than one sample")
    if k > n:
        raise ValueError(f"min_samples ({k}) must be at most the number of samples in X ({n})")
    if algorithm == "kd_tree" and metric not in _KERNEL:
        raise ValueError(f"{metric} is not a valid metric for a KDTree-based algorithm. Please select a different metric.")
    if algorithm == "ball_tree" and metric not in _KERNEL and metric not in _BALL:
        raise ValueError(f"{metric} is not a valid metric for a BallTree-based algorithm. Please select a different metric.")
    # which of scikit-learn's two ways: they number and join clusters differently, and divide by alpha differently
    brute = algorithm == "brute" or algorithm == "auto" and metric not in _KERNEL and metric not in _BALL

    p = 2.0
    direct = metric in _KERNEL
    if direct and _KERNEL[metric] == 3:
        p = _real("p", options.pop("p", 2), "a float above 0", lambda v: v > 0)
        if options.get("w", 0) is None:
            del options["w"]
        if options.keys() - {"w"}:
            raise TypeError(f"the metric {metric!r} got an unexpected keyword argument {min(options.keys() - {'w'})!r}")
        # (the kernel has neither weights nor exponents below 1: brute force has)
        if p < 1 and not brute:
            name = "ball_tree" if algorithm == "ball_tree" else "kd_tree"
            raise ValueError(f'algorithm="{name}" does not support 0 < p < 1 for the Minkowski metric. To resolve this '
                             'problem either set p >= 1 or algorithm="brute".')
        direct = p >= 1 and not options
        options["p"] = p
    elif direct and options:
        raise TypeError(f"the metric {metric!r} got an unexpected keyword argument {next(iter(options))!r}")
    # (only the usable rows: the kernel's estimate of its memory counts no copy without the others)
    table = X if n == len(X) else np.ascontiguousarray(X[usable])
    if not direct:
        table = _symmetric(table if given else _all_pairs(table, metric, options, not brute))

    import _algos  # (which a page fetches: not needed to import this module)
    got = _algos.call("density", "hdbscan", (table,),
                      (len(table), table.shape[1] if direct else 0, _KERNEL.get(metric, 0) if direct else 0, p, min(m, 2**32), k,
                       alpha, epsilon, cluster_selection_method == "leaf", bool(allow_single_cluster), min(largest, 2**32),
                       0 if merged else 2 if brute else 1))
    if type(got) is int:
        raise ValueError(_ERRORS.get(got, "HDBSCAN: the kernel refused the problem"))
    labels, strength, ends, weights = got
    if given and np.isinf(weights).any():
        warnings.warn("The minimum spanning tree contains edge weights with value infinity. Potentially, you are missing "
                      "too many distances in the initial distance matrix for the given neighborhood size.", UserWarning,
                      stacklevel=2)
    found = Clustering()
    labels = labels.astype(np.int64) - 3
    if n < len(X):
        # (scikit-learn's type here, and int64 otherwise)
        missing = np.isnan(X).any(axis=1)
        found.labels_ = np.where(missing, -3, -2).astype(np.int32)
        found.probabilities_ = np.where(missing, np.nan, 0.0)
        found.labels_[usable], found.probabilities_[usable] = labels, strength
    else:
        found.labels_, found.probabilities_ = labels, strength
    found._ends, found._weights, found._merged = ends.astype(np.int64), weights, merged
    if store_centers is not None:
        _centers(found, X, metric, options, store_centers)
    return found
