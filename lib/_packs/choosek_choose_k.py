"""Choosing the number of clusters: the gap statistic and consensus clustering (engine/algo-choosek-choose-k).

In public, in sagebrush.cluster: gap_statistic, choose_k, consensus_clustering, consensus_calibrate, consensus_delta.

    gap(X, k_max, n_refs)                the gap statistic's curve
    choose(gap, s, rule)                 k by one of five rules
    consensus(k, resamples, X=X)         the consensus matrix of clustered resamples, its ambiguity, the final clusters
    calibrate(X, ks, resamples, n_refs)  the ambiguity of reference data without clusters
    delta(areas)                         the paper's Delta(k)

`cluster` is a function (rows, k) that returns a label for each row, at most k different ones; without it the rows are
clustered by k-means, Lloyd's from `n_init` random choices of k rows, the best of them.  If a resample can have a row
twice (a bootstrap), both must get the same label.

W is the sum of the squared distances to the clusters' means: R's clusGap with d.power = 2 (its default is 1), and
MATLAB's evalclusters with its default distance.
"""

from fractions import Fraction
from operator import index
from types import SimpleNamespace
import warnings

import numpy as np
import _algos

_ERRORS = {-10: "the numbers in X must be at most 2**900 in size",
           -11: "the numbers of clusters, of resamples and the thresholds don't fit together",
           -12: "the clusterer gave more than k different labels",
           -13: "a row that is twice in a resample has two labels (k-means: it needs more iterations)",
           -14: "all rows of the data, or of a reference set, are equal: there is no gap curve",
           -15: "no two rows were ever in the same resample",
           -16: "the principal axes were not found: the iteration did not converge"}
_BOXES = {"uniform": 0, "pca": 1}
_RULES = ("tibshirani", "globalmax", "firstmax", "globalse", "firstse")


def _call(kernel, arrays, numbers, functions=(), rng=None):
    got = _algos.call("choosek", "choose-k-" + kernel, arrays, numbers, functions, rng)
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    return got


def _data(X):
    X = np.asarray(X)
    if X.dtype.kind == "c":
        raise TypeError("X must be real")
    X = np.ascontiguousarray(X, dtype=np.float64) if X.ndim else X
    if X.ndim != 2:
        raise ValueError(f"X must be a 2-D array, one observation a row, not {X.ndim}-D")
    if X.size == 0:
        raise ValueError(f"X has no {'rows' if len(X) == 0 else 'columns'}")
    if not np.isfinite(X).all():
        raise ValueError("X must be finite, without NaN")
    return X


def _count(x, name, most=None):
    x = index(x)
    if x < 1 or most is not None and x > most:
        raise ValueError(f"{name} must be at least 1" + ("" if most is None else f" and at most {most}") + f", not {x}")
    return x


def _box(box):
    if box not in _BOXES:
        raise ValueError(f"box must be 'pca' or 'uniform', not {box!r}")
    return _BOXES[box]


def _functions(cluster):
    """The two functions of the kernel for the caller's one: what is asked for, and the rows' labels."""
    if cluster is None:
        return ()
    if not callable(cluster):
        raise TypeError("cluster must be a function (rows, k)")
    k, nothing = [0], np.zeros(1)

    def which(x):
        k[0] = int(x[0, 2])
        return nothing

    def labels(X):
        got = np.asarray(cluster(X, k[0]))
        if got.shape != (len(X),):
            raise ValueError(f"cluster must return a label for each of the {len(X)} rows, not an array of shape {got.shape}")
        different, got = np.unique(got, return_inverse=True)
        if len(different) > k[0]:
            raise ValueError(f"cluster returned {len(different)} different labels for k = {k[0]}")
        return got.astype(np.float64)
    return which, labels


def _finished(unfinished, max_iter):
    if unfinished:
        warnings.warn(f"k-means did not converge in {max_iter} iterations, {int(unfinished)} times", RuntimeWarning, stacklevel=3)


def gap(X, k_max, n_refs, *, box="pca", cluster=None, n_init=10, max_iter=300, rng=None):
    """The gap statistic (Tibshirani, Walther and Hastie, 2001) for k = 1 to k_max.

    n_refs reference sets, uniform over the ranges of X's columns (box "uniform") or over those along its principal
    axes ("pca").  For each set the entries are rng.random(X.shape); k-means draws its starts from rng too.

    gap, s, sd, mean_ref, short_refs: entry k - 1 is for k clusters; sd has the divisor n_refs, short_refs counts the
    sets that got fewer than k.  w, ln_w, clusters_used: of the data.  ln_w_ref: a row for each set.
    The curve ends before the first k where W is 0 for the data or a set, since it has no logarithm there: stop is then
    (k, None) or (k, the set's number), else None.  A curve that stops has not seen the k behind."""
    X, box, functions = _data(X), _box(box), _functions(cluster)
    k_max, n_refs = _count(k_max, "k_max", len(X)), _count(n_refs, "n_refs")
    n_init, max_iter = _count(n_init, "n_init"), _count(max_iter, "max_iter")
    # (what each number and result is: the kernels' rows in engine/algos-choosek/src/choose_k.rs)
    w, ln_w, used, gap, s, sd, mean_ref, short, ln_w_ref, (at, whose, unfinished) = _call(
        "gap", (X,), (*X.shape, k_max, n_refs, box, n_init, max_iter, bool(functions)), functions, np.random.default_rng(rng))
    _finished(unfinished, max_iter)
    return SimpleNamespace(gap=gap, s=s, sd=sd, mean_ref=mean_ref, w=w, ln_w=ln_w, ln_w_ref=ln_w_ref,
                           clusters_used=used.astype(np.int64), short_refs=short.astype(np.int64),
                           stop=(int(at), int(whose) - 1 if whose else None) if at else None)


def choose(gap, s, rule):
    """(k, status) for the gaps and their s of k = 1, 2 ...

    rule "tibshirani": the smallest k with gap(k) >= gap(k+1) - s(k+1); "globalmax": the largest gap; "firstmax": the
    smallest k with gap(k) >= gap(k+1); "globalse", "firstse": the smallest k whose gap is within s of that maximum.
    status "ok", "none qualified" (tibshirani: the last k is given) or "maximum at the end" (the curve may still rise)."""
    if rule not in _RULES:
        raise ValueError(f"rule must be one of {', '.join(_RULES)}, not {rule!r}")
    gap, s = (np.ascontiguousarray(x, dtype=np.float64) for x in (gap, s))
    if gap.ndim != 1 or gap.shape != s.shape:
        raise ValueError("gap and s must be 1-D and of the same length")
    if len(gap) == 0:
        raise ValueError(_ERRORS[-14])
    if not (np.isfinite(gap).all() and np.isfinite(s).all() and (s >= 0).all()):
        raise ValueError("gap and s must be finite, and s not negative")
    (k, status), = _call("rule", (gap, s), (_RULES.index(rule),))
    return int(k), ("ok", "none qualified", "maximum at the end")[int(status)]


def _thresholds(ambiguous):
    # (0.1 is meant as 1/10: the fraction nearest to the double, exactly every t/s with s up to 2**26)
    try:
        low, high = (Fraction(u).limit_denominator(2**32 - 1) for u in ambiguous)
    except (OverflowError, ValueError):  # (infinite, NaN)
        low, high = 1, 0
    if not 0 <= low < high <= 1:
        raise ValueError("ambiguous must be two numbers, 0 <= low < high <= 1")
    return low.numerator, low.denominator, high.numerator, high.denominator


def _resamples(resamples, n, k):
    """The items one after the other, where each resample begins (and the end), the largest one's size."""
    sets = [np.asarray(r) for r in resamples]
    if not sets:
        raise ValueError("there are no resamples")
    if any(r.ndim != 1 for r in sets):
        raise ValueError("a resample must be a 1-D array of row numbers")
    sizes = [len(r) for r in sets]
    if min(sizes) < k:
        raise ValueError(f"a resample has {min(sizes)} rows, fewer than k = {k}")
    begin, items = np.cumsum([0] + sizes), np.concatenate(sets)
    if any(d.kind not in "iu" for d in {r.dtype for r in sets}):
        raise ValueError("a resample must be a 1-D array of row numbers")
    if items.min() < 0 or items.max() >= n:
        raise IndexError(f"a resample has a row number outside 0 to {n - 1}")
    if begin[-1] >= 2**32:
        raise MemoryError("the resamples have 2**32 rows or more")
    return items.astype(np.uint32), begin.astype(np.uint32), max(sizes)


def _labels(labels, begin, k):
    runs = [np.asarray(r) for r in labels]
    sizes = np.diff(begin.astype(np.int64))
    if len(runs) != len(sizes) or [r.shape for r in runs] != [(m,) for m in sizes.tolist()]:
        raise ValueError("labels must have one label for each row of each resample")
    different, given = np.unique(np.concatenate(runs), return_inverse=True)
    most = np.bincount(np.unique(np.repeat(np.arange(len(runs)), sizes) * len(different) + given) // len(different)).max()
    if most > k:
        raise ValueError(f"a resample has {most} different labels, more than k = {k}")
    return given.astype(np.uint32)


def consensus(k, resamples, *, X=None, labels=None, n=None, cluster=None, ambiguous=(0.1, 0.9), clusters=True,
              n_init=10, max_iter=300, rng=None):
    """Consensus clustering (Monti and others, 2003) into k clusters.

    resamples: arrays of row numbers; each resample's rows of X are clustered, or `labels` has their labels
    already, an array for each resample, and `n` is the number of rows there are.  The consensus of two rows is how often they were in one
    cluster, divided by how often in one resample.

    pac: the share of pairs with low < consensus <= high (ambiguous), of the `defined` ones; `undefined` pairs were never in
    one resample and count nowhere.  area: under the distribution of the consensus, 1 less its mean; area_printed: the
    paper's formula (6), which is 1 for every perfect consensus.  values, counts: the distribution.
    With clusters=True also matrix (NaN: undefined), labels (average linkage of 1 - matrix, numbered by first appearance),
    merges and heights (a cluster is named by its smallest row), undefined_merges, exact, cluster_consensus and
    item_consensus (NaN: no other member)."""
    k, limits = _count(k, "k"), _thresholds(ambiguous)
    n_init, max_iter = _count(n_init, "n_init"), _count(max_iter, "max_iter")
    if (X is None) == (labels is None):
        raise TypeError("give either X or labels")
    if labels is None:
        X = _data(X)
        if n is not None and index(n) != len(X):
            raise ValueError(f"n = {n}, but X has {len(X)} rows")
        n, p, functions = len(X), X.shape[1], _functions(cluster)
    else:
        if cluster is not None or n is None:
            raise TypeError("with labels, give n and no cluster")
        n, p, functions = index(n), 0, ()
    if n < 2:
        raise ValueError("at least 2 rows are needed")
    _count(k, "k", n)
    items, begin, most = _resamples(resamples, n, 1 if labels is not None else k)
    if labels is not None:
        labels = _labels(labels, begin, k)
    (among, defined, undefined, printed, area, unfinished), num, den, counts, *rest = _call(
        "consensus", (X, items, begin, labels), (n, p, k, *limits, bool(clusters), most, n_init, max_iter, bool(functions)),
        functions, np.random.default_rng(rng))
    _finished(unfinished, max_iter)
    r = SimpleNamespace(k=k, pac=float(among / defined), ambiguous=int(among), defined=int(defined), undefined=int(undefined),
                        area=float(area), area_printed=float(printed), values=num / den, counts=counts.astype(np.int64))
    if clusters:
        together, sampled, found, merges, heights, each, item, (undefined_merges, exact) = rest
        M, at = np.eye(n), 0
        with np.errstate(invalid="ignore"):
            pairs = together / sampled
        for i in range(n - 1):
            M[i, i + 1:] = M[i + 1:, i] = pairs[at:at + n - 1 - i]
            at += n - 1 - i
        r.matrix, r.labels, r.merges, r.heights = M, found.astype(np.int64), merges.astype(np.int64), heights
        r.undefined_merges, r.exact, r.cluster_consensus, r.item_consensus = int(undefined_merges), bool(exact), each, item
    return r


def calibrate(X, ks, resamples, n_refs, *, box="pca", cluster=None, ambiguous=(0.1, 0.9), n_init=10, max_iter=300, rng=None):
    """The ambiguity for each k in ks of X, and of n_refs reference sets without clusters, clustered with the same resamples.

    pac, null_pac (a row for each k), at_most_observed (how many sets are at most as ambiguous as X).  No p-value is
    claimed.  suggested: the k of the smallest pac, the first in ks on ties; advice, not a test."""
    X, box, functions, limits = _data(X), _box(box), _functions(cluster), _thresholds(ambiguous)
    n_refs, n_init, max_iter = _count(n_refs, "n_refs"), _count(n_init, "n_init"), _count(max_iter, "max_iter")
    if len(X) < 2:
        raise ValueError("at least 2 rows are needed")
    ks = [_count(k, "k", len(X)) for k in ks]
    if not ks:
        raise ValueError("ks is empty")
    items, begin, most = _resamples(resamples, len(X), max(ks))
    seen, null, below, (defined, unfinished) = _call(
        "calibrate", (X, items, begin, np.array(ks, dtype=np.uint32)),
        (*X.shape, max(ks), *limits, n_refs, box, most, n_init, max_iter, bool(functions)), functions, np.random.default_rng(rng))
    _finished(unfinished, max_iter)
    return SimpleNamespace(ks=ks, pac=seen / defined, null_pac=null / defined, at_most_observed=below.astype(np.int64),
                           suggested=ks[int(np.argmin(seen))])


def delta(areas, *, printed=False, running_max=False):
    """The relative change of the areas for k = 2, 3 ...: Delta(2) is the first area, then from k - 1 to k, as the paper's
    figures have it, or from k to k + 1, as its formula (7) is printed.  running_max: from the largest area so far.
    NaN where there is none."""
    areas = np.ascontiguousarray(areas, dtype=np.float64)
    if areas.ndim != 1:
        raise ValueError("areas must be 1-D")
    if len(areas) == 0:
        return areas.copy()
    return _call("delta", (areas,), (not printed, bool(running_max)))[0]
