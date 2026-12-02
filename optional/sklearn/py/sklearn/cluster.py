"""Dense Lloyd KMeans, based on scikit-learn 1.9.1's sklearn/cluster."""

import math
import warnings
from numbers import Integral, Number, Real

import numpy as np

from ._sk_limits import MATRIX_CELLS, budget, limit_value
from ._sk_missing import missing as _sk_missing
from .base import BaseEstimator, _fit_context
from .exceptions import ConvergenceWarning
from .utils._sk_param import Interval, StrOptions, _is_arraylike_not_scalar
from .utils.validation import (
    _check_sample_weight, check_array, check_is_fitted, check_random_state, validate_data,
)


__all__ = ["KMeans"]


def _labels(X, centers):
    # The n_samples x n_clusters block is charged before it is formed. The labels' n_samples cells fit within it.
    budget(MATRIX_CELLS, (X.shape[0], centers.shape[0]), "KMeans distances")
    # The sample squared norm is common to every center and drops out of argmin.
    distances = X @ centers.T
    distances *= -2
    distances += np.sum(centers * centers, axis=1)
    return np.argmin(distances, axis=1).astype(np.int32)


def _squared_distances(centers, X, x_norms, dtype):
    distances = centers @ X.T
    distances *= -2
    distances += np.sum(centers * centers, axis=1)[:, None]
    distances += x_norms
    return np.maximum(distances, 0).astype(dtype, copy=False)


def _kmeans_plusplus(X, n_clusters, weights, rng):
    n_samples, n_features = X.shape
    centers = np.empty((n_clusters, n_features), dtype=X.dtype)
    n_trials = 2 + int(math.log(n_clusters))
    centers[0] = X[rng.choice(n_samples, p=weights / weights.sum())]
    if n_clusters == 1:
        return centers

    # The reference computes float32 seed distances in float64 and casts them
    # back before accumulating sampling weights.
    data = X.astype(np.float64, copy=False)
    norms = np.sum(data * data, axis=1)
    closest = _squared_distances(centers[:1].astype(data.dtype, copy=False),
                                 data, norms, X.dtype)[0]
    potential = closest @ weights
    for i in range(1, n_clusters):
        draws = rng.uniform(size=n_trials) * potential
        candidates = np.searchsorted(np.cumsum(weights * closest), draws)
        candidates = np.minimum(candidates, n_samples - 1)
        distances = _squared_distances(data[candidates], data, norms, X.dtype)
        np.minimum(closest, distances, out=distances)
        potentials = distances @ weights
        best = int(np.argmin(potentials))
        centers[i] = X[int(candidates[best])]
        closest = distances[best]
        potential = potentials[best]
    return centers


def _relocate_empty(X, weights, labels, centers, totals, sums, weighted_X):
    empty = np.flatnonzero(totals == 0)
    if empty.size == 0:
        return
    delta = X - centers[labels]
    distances = np.sum(delta * delta, axis=1)
    farthest_distance = np.max(distances)
    if farthest_distance == 0:
        return
    # NumPy's argpartition order and tie breaking can depend on SIMD dispatch.
    # Sagebrush currently implements the ndarray method with a full sort.
    if empty.size == 1:
        cutoff = farthest_distance
    else:
        cutoff = np.sort(distances)[-empty.size]
    eligible = np.flatnonzero(distances >= cutoff)
    if eligible.size > 1:
        first = eligible[0]
        if (np.any(X[eligible] != X[first]) or np.any(weights[eligible] != weights[first])
                or np.any(labels[eligible] != labels[first])):
            raise NotImplementedError(
                "sklearn.cluster.KMeans relocating empty clusters to several farthest samples in NumPy's "
                "argpartition order is not in Sagebrush's sklearn 0.x subset")
    farthest = eligible[:empty.size]
    for target, sample in zip(empty, farthest):
        source = labels[sample]
        sums[source] -= weighted_X[sample]
        sums[target] = weighted_X[sample]
        weight = weights[sample]
        totals[target] = weight
        totals[source] -= weight


def _centers(X, weights, labels, centers, weighted_X):
    n_clusters = centers.shape[0]
    sums = np.zeros_like(centers)
    if X.dtype == np.float64:
        totals = np.bincount(labels, weights=weights, minlength=n_clusters)
        for feature in range(X.shape[1]):
            sums[:, feature] = np.bincount(labels, weights=weighted_X[:, feature], minlength=n_clusters)
    else:
        # bincount accumulates in float64. For float32 keep the reference's
        # float32 accumulators and the order in which each cluster sees samples.
        totals = np.zeros(n_clusters, dtype=X.dtype)
        for cluster in range(n_clusters):
            members = labels == cluster
            group = weights[members]
            if group.size:
                totals[cluster] = np.cumsum(group)[-1]
                sums[cluster] = np.cumsum(weighted_X[members], axis=0)[-1]

    _relocate_empty(X, weights, labels, centers, totals, sums, weighted_X)
    positive = totals > 0
    largest = int(np.argmax(totals))
    largest_sum = sums[largest].copy()
    sums[positive] *= (1.0 / totals[positive])[:, None]
    for cluster in np.flatnonzero(~positive):
        sums[cluster] = largest_sum if cluster <= largest else sums[largest]
    return sums


def _inertia(X, weights, centers, labels):
    delta = X - centers[labels]
    return float(np.sum(weights * np.sum(delta * delta, axis=1)))


def _lloyd(X, weights, centers, max_iter, tol, verbose):
    labels_old = None
    strict = False
    weighted_X = X * weights[:, None]
    for i in range(max_iter):  # Sagebrush polls Stop at the start of each Python loop iteration.
        labels = _labels(X, centers)
        updated = _centers(X, weights, labels, centers, weighted_X)
        if verbose:
            print(f"Iteration {i}, inertia {_inertia(X, weights, centers, labels)}.")
        shift = centers - updated
        centers = updated
        if labels_old is not None and np.array_equal(labels, labels_old):
            strict = True
            if verbose:
                print(f"Converged at iteration {i}: strict convergence.")
            break
        center_shift = np.sqrt(np.sum(shift * shift, axis=1))
        shift_total = np.sum(center_shift ** 2)
        if shift_total <= tol:
            if verbose:
                print(f"Converged at iteration {i}: center shift {float(shift_total)} within tolerance {float(tol)}.")
            break
        labels_old = labels

    if not strict:
        labels = _labels(X, centers)
    return labels, _inertia(X, weights, centers, labels), centers, i + 1


def _pandas_frame_or_series(x):
    # (exactly Sagebrush's pandas DataFrame or Series, told by type, not by name. The name is only a filter, so that
    # pandas is imported only for an object whose class claims to be one of them; then pandas is already loaded)
    t = type(x)
    if t.__name__ not in ("DataFrame", "Series") or t.__module__.split(".")[0] != "pandas":
        return False
    try:
        import pandas as pd
    except ImportError:
        return False
    return t is pd.DataFrame or t is pd.Series


def _init_shape(init):
    """The shape np.asarray would give an array init, read without converting or copying it, or None where that can't
    be learned without converting it.
    - Only concrete types whose conversion can't substitute another array have their .shape trusted: an ndarray, and
      a pandas DataFrame or Series, whose values check_array reads itself.
    - Any other object that NumPy would convert through __array__ or __array_interface__ gives None, whatever .shape
      it reports and even if it is a sequence: either protocol can return an array of any shape.
    - A number, a NumPy scalar, a string or None reads as ().
    - Any other sized, indexable sequence (a list, a tuple, a range, or an object with __len__ and __getitem__) reads
      as its length, then the shape of its first element. A ragged sequence's probe can be wrong, but converting that
      sequence fails anyway.
    - A sized container that can't be indexed (a set, say), and any other object, give None."""
    dims = []
    x = init
    while len(dims) <= 64:
        if isinstance(x, np.ndarray) or _pandas_frame_or_series(x):
            return tuple(dims) + tuple(int(n) for n in x.shape)
        try:
            x.__array__
            return None
        except AttributeError:
            pass
        try:
            x.__array_interface__
            return None
        except AttributeError:
            pass
        if x is None or isinstance(x, (Number, np.generic, str, bytes)):
            return tuple(dims)
        try:
            n = len(x)
        except TypeError:
            return None
        dims.append(int(n))
        if n == 0:
            return tuple(dims)
        try:
            x = x[0]
        except Exception:
            return None
    # (NumPy refuses more than 64 dimensions when it converts the sequence)
    return tuple(dims)


def _is_same_clustering(labels, previous):
    # Group by the new labels and check that each group maps to one old label.
    order = np.argsort(labels)
    new, old = labels[order], previous[order]
    return not np.any((new[1:] == new[:-1]) & (old[1:] != old[:-1]))


class KMeans(BaseEstimator):
    """Cluster dense samples into n_clusters with Lloyd's algorithm."""

    _parameter_constraints = {
        "n_clusters": [Interval(Integral, 1, None, closed="left")],
        "init": [StrOptions({"k-means++", "random"}), callable, "array-like"],
        "n_init": [StrOptions({"auto"}), Interval(Integral, 1, None, closed="left")],
        "max_iter": [Interval(Integral, 1, None, closed="left")],
        "tol": [Interval(Real, 0, None, closed="left")],
        "verbose": ["verbose"],
        "random_state": ["random_state"],
        "copy_x": ["boolean"],
        "algorithm": [StrOptions({"lloyd", "elkan"})],
    }

    def __init__(self, n_clusters=8, *, init="k-means++", n_init="auto", max_iter=300,
                 tol=1e-4, verbose=0, random_state=None, copy_x=True, algorithm="lloyd"):
        self.n_clusters = n_clusters
        self.init = init
        self.n_init = n_init
        self.max_iter = max_iter
        self.tol = tol
        self.verbose = verbose
        self.random_state = random_state
        self.copy_x = copy_x
        self.algorithm = algorithm

    def __sklearn_tags__(self):
        tags = super().__sklearn_tags__()
        tags.estimator_type = "clusterer"
        return tags

    def _check_centers(self, X, centers):
        if centers.shape[0] != self.n_clusters:
            raise ValueError(f"The shape of the initial centers {centers.shape} does not "
                             f"match the number of clusters {self.n_clusters}.")
        if centers.shape[1] != X.shape[1]:
            raise ValueError(f"The shape of the initial centers {centers.shape} does not "
                             f"match the number of features of the data {X.shape[1]}.")

    @_fit_context(prefer_skip_nested_validation=True)
    def fit(self, X, y=None, sample_weight=None):
        X = validate_data(self, X, dtype=[np.float64, np.float32], order="C", copy=self.copy_x)
        n_samples = X.shape[0]
        n_clusters = int(self.n_clusters)
        if n_samples < n_clusters:
            raise ValueError(f"n_samples={n_samples} should be >= n_clusters={n_clusters}.")
        if self.algorithm != "lloyd":
            raise NotImplementedError(
                "sklearn.cluster.KMeans(algorithm='elkan') is not in Sagebrush's sklearn 0.x subset: use algorithm='lloyd'")

        tol = np.mean(np.var(X, axis=0)) * self.tol if self.tol else 0
        init = self.init
        array_init = _is_arraylike_not_scalar(init)
        n_init = self.n_init
        kmeans_plus_plus = isinstance(init, str) and init == "k-means++"
        if n_init == "auto":
            n_init = 1 if array_init or kmeans_plus_plus else 10
        if array_init and n_init != 1:
            warnings.warn("Explicit initial center position passed: performing only"
                          f" one init in {type(self).__name__} instead of n_init={n_init}.",
                          RuntimeWarning, stacklevel=2)
            n_init = 1

        rng = check_random_state(self.random_state)
        weights = _check_sample_weight(sample_weight, X, dtype=X.dtype)
        if array_init:
            # check_array copies the init, so its cells are charged first, from its shape read without converting it.
            # A well-formed init is charged as the n_clusters x n_features centers, any other shape at its own size.
            # An init that fits is then converted and checked, so it gets scikit-learn's errors in scikit-learn's
            # order. (The distance block, which the init's checks don't allocate, is charged after them, below.)
            shape = _init_shape(init)
            if shape is None:
                # (with a finite limit the init's cells can't be charged before converting it, and converting is
                # the allocation the limit is for. With no limit, the default, it is converted as before)
                limit = limit_value(MATRIX_CELLS)
                if limit is not None:
                    raise NotImplementedError(
                        f"sklearn.cluster.KMeans(init=<{type(init).__name__} object>) under Sagebrush's limit "
                        f"{MATRIX_CELLS!r} ({limit}) is not in Sagebrush's sklearn 0.x subset: the init's shape can't "
                        "be checked against the limit without converting it, so pass an ndarray")
            elif shape == (n_clusters, X.shape[1]):
                budget(MATRIX_CELLS, shape, "KMeans cluster_centers_")
            else:
                budget(MATRIX_CELLS, shape, "KMeans init")
            init = check_array(init, dtype=X.dtype, copy=True, order="C")
            self._check_centers(X, init)

        # Charged before seeding and before a callable init runs: the n_samples x n_clusters distance block (k-means++'s
        # candidate block, n_trials x n_samples with n_trials = 2 + int(log(n_clusters)) <= n_clusters, fits within it)
        # and the n_clusters x n_features centers. Each restart replaces the last one's arrays: nothing grows with n_init.
        budget(MATRIX_CELLS, (n_samples, n_clusters), "KMeans distances")
        budget(MATRIX_CELLS, (n_clusters, X.shape[1]), "KMeans cluster_centers_")
        mean = X.mean(axis=0)
        if array_init:
            init -= mean
        X -= mean
        try:
            best = None
            for _ in range(n_init):
                if array_init:
                    centers = init
                elif callable(init):
                    centers = check_array(init(X, n_clusters, random_state=rng), dtype=X.dtype, order="C")
                    self._check_centers(X, centers)
                elif kmeans_plus_plus:
                    centers = _kmeans_plusplus(X, n_clusters, weights, rng)
                else:
                    seeds = rng.choice(n_samples, size=n_clusters, replace=False, p=weights / weights.sum())
                    centers = X[seeds]

                if self.verbose:
                    print("Initialization complete")
                run = _lloyd(X, weights, centers, self.max_iter, tol, self.verbose)
                if best is None or (run[1] < best[1] and not _is_same_clustering(run[0], best[0])):
                    best = run
        finally:
            if not self.copy_x:
                X += mean

        labels, inertia, centers, n_iter = best
        distinct = len(set(labels.tolist()))
        if distinct < n_clusters:
            warnings.warn(f"Number of distinct clusters ({distinct}) found smaller than n_clusters "
                          f"({n_clusters}). Possibly due to duplicate points in X.",
                          ConvergenceWarning, stacklevel=2)
        self.cluster_centers_ = centers + mean
        self.labels_ = labels
        self.inertia_ = inertia
        self.n_iter_ = n_iter
        return self

    def fit_predict(self, X, y=None, sample_weight=None):
        return self.fit(X, y, sample_weight=sample_weight).labels_

    def _check_test_data(self, X):
        check_is_fitted(self, "cluster_centers_")
        X = validate_data(self, X, reset=False, dtype=[np.float64, np.float32], order="C")
        if X.dtype != self.cluster_centers_.dtype:
            expected, got = ("float", "double") if X.dtype == np.float32 else ("double", "float")
            raise ValueError(f"Buffer dtype mismatch, expected 'const {expected}' but got '{got}'")
        return X

    def predict(self, X):
        return _labels(self._check_test_data(X), self.cluster_centers_)

    def score(self, X, y=None, sample_weight=None):
        X = self._check_test_data(X)
        weights = _check_sample_weight(sample_weight, X, dtype=X.dtype)
        return -_inertia(X, weights, self.cluster_centers_, _labels(X, self.cluster_centers_))


def __getattr__(name):
    return _sk_missing('sklearn.cluster', name)
