"""Mini-batch and bisecting k-means over the kernels of engine/algo-partition-kmeans-variants (its SPEC.md has the rules).

What scikit-learn's MiniBatchKMeans and BisectingKMeans draw at random is an argument here: the batches, the rows that
replace light centres, and the draws for the start of each split.  With the same choices the results are scikit-learn
1.9.1's, but for ties and rounding; where they part on purpose, each function's text says so.

Points are numbers in rows; all is computed, and given back, in float64.
"""

from collections import namedtuple
from operator import index

import numpy as np
import _algos

_ERRORS = {-10: "the shapes of the points, the centres and the weights don't fit together",
           -11: "the points and the centres must be finite",
           -12: "the number of clusters must be positive",
           -13: "there are fewer points than clusters",
           -14: "a weight is negative or not finite",
           -15: "all weights are zero",
           -16: "the positive weights are too far apart (more than 500 powers of two)",
           -17: "an option is out of its range",
           -18: "there must be two draws in [0, 1) for each trial of each split",
           -19: "a batch has no rows",
           -20: "a batch has a row that doesn't exist",
           -21: "picks must have min(k, half the batch's length) different positions for each batch",
           -24: "the problem is too large for the arithmetic"}

MiniBatch = namedtuple("MiniBatch", "labels inertia centers counts steps stop smoothed replaced since")
_Bisecting = namedtuple("Bisecting", "labels inertia centers inertias sizes splits tree")
_BATCH_STOPS = "batches", "tol", "no improvement"
_STOPS = "fixed", "tol", "max_iter", "rounding"


class Bisecting(_Bisecting):
    """what `bisecting` found"""

    __slots__ = ()

    def predict(self, X):
        """For each row of X two leaves: the one reached down the tree of the splits by going to the nearer centre each time
        (BisectingKMeans.predict), and the one with the nearest centre."""
        X = _points(X)
        nodes, centers, shift, top = self.tree
        if X.shape[1] != centers.shape[1]:
            raise ValueError(f"X has {X.shape[1]} columns, but the points of the fit had {centers.shape[1]}")
        down, near = _done(_algos.call("partition", "bisecting_predict", (X, nodes, centers), (*X.shape, shift, top)))
        return down.astype(np.int32), near.astype(np.int32)


def _numbers(a, what):
    a = np.asarray(a)
    if a.dtype.kind not in "biufO":
        raise ValueError(f"{what} must be real numbers, not {a.dtype}")
    return np.ascontiguousarray(a.astype(np.float64, copy=False))


def _points(X, what="X"):
    X = _numbers(X, what)
    if X.ndim != 2:
        raise ValueError(f"{what} must be a 2-D array, one point a row")
    return X


def _row(a, n, what):
    """n numbers, or None"""
    if a is None:
        return None
    a = _numbers(a, what)
    if a.shape != (n,):
        raise ValueError(f"{what} must have shape ({n},), not {a.shape}")
    return a


def _centers(centers, X):
    centers = _points(centers, "centers")
    if centers.shape[1] != X.shape[1]:
        raise ValueError(f"centers have {centers.shape[1]} columns, but X has {X.shape[1]}")
    return centers


def _lists(parts, what):
    """lists of row numbers, one after the other as uint32, and the length of each"""
    parts = [np.asarray(p) for p in parts]
    for p in parts:
        if p.ndim != 1 or p.size and p.dtype.kind not in "iu":
            raise ValueError(f"{what} must be lists of whole numbers, one for each batch")
        if p.size and (p.min() < 0 or p.max() >= 2**32 - 1):
            raise ValueError(_ERRORS[-20 if what == "batches" else -21])
    lengths = np.array([p.size for p in parts], dtype=np.int64)
    whole = np.concatenate([p.astype(np.uint32, copy=False) for p in parts]) if parts else np.zeros(0, np.uint32)
    return np.ascontiguousarray(whole), lengths


def _count(value, least, what):
    value = index(value)
    if not least <= value < 2**32:
        raise ValueError(f"{what} must be a whole number of at least {least} and below 2**32")
    return value


def _tol(tol):
    tol = float(tol)
    if not 0 <= tol < np.inf:
        raise ValueError("tol must be nonnegative and finite")
    return tol


def _done(r):
    if type(r) is int:
        raise ValueError(_ERRORS[r])
    return r


def mini_batch(X, centers, batches, *, weights=None, counts=None, since=None, picks=None, tol=0.0,
               max_no_improvement=10, reassignment_ratio=0.01, weighted_steps=True):
    """Mini-batch k-means of the rows of X from the given centres.

    batches: for each step the numbers of its rows; a row may come more than once.  picks: for each batch
    min(len(centers), len(batch) // 2) different positions in it, whose rows replace centres lighter than
    reassignment_ratio times the heaviest; needed unless reassignment_ratio is 0.  counts and since: the weights the
    centres have already, and the rows gone by since light centres were last looked for, both of an earlier result, to go on
    from its centers; since is needed with counts unless reassignment_ratio is 0 (0: none).  The rules for stopping, tol and
    max_no_improvement, begin anew.  tol is relative to the mean variance of X's columns; 0 turns that rule off.
    max_no_improvement: stop after so many steps without a new least smoothed inertia, or None.  weighted_steps=False
    gives each row of a batch the weight 1, for batches drawn by weight, as MiniBatchKMeans.fit does; True is
    MiniBatchKMeans.partial_fit.

    Returns labels, inertia, centers, counts, steps, stop ("batches", "tol", "no improvement"), smoothed (the smoothed inertia of the
    batches, None before the second step), replaced (how many times a centre was) and since.

    Unlike scikit-learn: with tol > 0 and all points equal it stops at the second step; of equally light centres the first
    are replaced; a reassignment_ratio above 1 is an error; since counts the rows of each batch, where partial_fit counts as many
    for each as the first one had."""
    X = _points(X)
    centers = _centers(centers, X)
    n, k = len(X), len(centers)
    if k == 0 or k > n:
        raise ValueError(_ERRORS[-13 if k else -12])
    rows, lengths = _lists(batches, "batches")
    if rows.size and rows.max() >= n:
        raise ValueError(_ERRORS[-20])
    ratio = float(reassignment_ratio)
    if not 0 <= ratio <= 1:
        raise ValueError("reassignment_ratio must be in [0, 1]")
    if ratio == 0:
        places = np.zeros(0, np.uint32)  # (none are looked at)
    elif picks is None:
        raise ValueError("picks must be given unless reassignment_ratio is 0")
    else:
        places, held = _lists(picks, "picks")
        if held.tolist() != np.minimum(k, lengths // 2).tolist():
            raise ValueError(_ERRORS[-21])
    if counts is None:
        if since:
            raise ValueError("since goes with counts, those of the same earlier result")
    elif since is None and ratio > 0:
        raise ValueError("counts need since, of the same earlier result, unless reassignment_ratio is 0")
    since = _count(since or 0, 0, "since")
    patience = -1 if max_no_improvement is None else _count(max_no_improvement, 0, "max_no_improvement")
    # arrays and numbers: engine/algos-partition/src/kmeans_variants.rs, MINI_BATCH
    labels, found, held, (inertia, steps, stop, smoothed, replaced, since) = _done(_algos.call(
        "partition", "mini_batch",
        (X, _row(weights, n, "weights"), centers, _row(counts, k, "counts"), rows, np.cumsum(lengths).astype(np.uint32), places),
        (*X.shape, k, _tol(tol), patience, ratio, bool(weighted_steps), since)))
    steps = int(steps)
    return MiniBatch(labels.astype(np.int32), float(inertia), found, held, steps, _BATCH_STOPS[int(stop)],
                     float(smoothed) if steps > 1 else None, int(replaced), int(since))


def bisecting(X, n_clusters, draws, *, weights=None, strategy="biggest_inertia", trials=1, max_iter=300, tol=0.0,
              absolute_tol=False):
    """Bisecting k-means of the rows of X: the worst leaf is split in two until there are n_clusters.

    draws: uniform numbers in [0, 1), two for each trial of each of the n_clusters - 1 splits, split by split: they choose the
    two rows a trial starts from, by weight, the second among those that differ from the first.  strategy:
    "biggest_inertia" or "largest_cluster".  tol is relative to the mean variance of X's columns, or with
    absolute_tol a squared length, as BisectingKMeans's is.

    Returns labels, inertia, centers, inertias and sizes (of each cluster), splits (a row for each: the leaf, the trial that
    was kept, its two rows, its iterations and why it ended: 0 nothing moved, 1 tol, 2 max_iter, 3 rounding), tree, and the
    method predict.

    Unlike BisectingKMeans: with fewer than n_clusters different points there are fewer clusters (len(centers));
    n_clusters=1 with weights gives the weighted mean."""
    X = _points(X)
    k, trials = _count(n_clusters, 0, "n_clusters"), _count(trials, 1, "trials")
    if strategy not in ("biggest_inertia", "largest_cluster"):
        raise ValueError("strategy must be 'biggest_inertia' or 'largest_cluster'")
    draws = _numbers(draws, "draws")
    if k and draws.shape != (2 * trials * (k - 1),) and k <= len(X):
        raise ValueError(_ERRORS[-18])
    # arrays and numbers: engine/algos-partition/src/kmeans_variants.rs, BISECTING
    labels, centers, inertias, sizes, splits, nodes, scaled, (inertia, shift, top) = _done(_algos.call(
        "partition", "bisecting", (X, _row(weights, len(X), "weights"), draws),
        (*X.shape, k, strategy == "largest_cluster", trials, _count(max_iter, 1, "max_iter"), _tol(tol), bool(absolute_tol))))
    return Bisecting(labels.astype(np.int32), float(inertia), centers, inertias, sizes.astype(np.int64),
                     splits.astype(np.int64), (nodes, scaled, int(shift), float(top)))
