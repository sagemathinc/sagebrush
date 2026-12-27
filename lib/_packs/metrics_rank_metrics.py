"""Scores of a model from ranks and probabilities (engine/algo-metrics-rank-metrics; its SPEC.md has the definitions):
curves, areas, losses and measures with one number a row.

Labels are 0 and 1 (or booleans), classes 0 to K-1, scores and probabilities numbers without NaN: names of classes and
the checks of what a person gives are the caller's.  Weights are finite and not negative."""

from math import frexp
from operator import index

import numpy as np
import _algos

_CURVES = {"counts": 0, "roc": 1, "precision_recall": 2, "det": 3}
_MEASURES = {"roc_auc": 0, "average_precision": 1, "partial_auc": 2}
_AVERAGES = {"macro": 0, "weighted": 1, "micro": 2, "samples": 3}
_ROWS = {"dcg": (0, np.float64), "ndcg": (1, np.float64), "top_k": (2, np.uint32), "coverage": (3, np.uint8),
         "ranking_loss": (4, np.uint8), "ranking_average_precision": (5, np.uint8)}

_ERRORS = {-10: "too many scores: at most 2**32 - 1",
           -11: "a score is NaN",
           -12: "the weights must be finite, not negative, and the positive ones at most a factor 2**400 apart",
           -13: "the relevances must be finite, not negative, and the positive ones at most a factor 2**400 apart",
           -14: "a probability is not between 0 and 1",
           -15: "a class number is not below the number of columns",
           -16: "at least two classes are needed",
           -17: "the largest false positive rate must be positive, at least 2**-200, and at most 1",
           -18: "k must be at least 1",
           -19: "there is no row of positive weight",
           -20: "all rows of positive weight belong to one class"}


def _call(kernel, arrays, numbers):
    got = _algos.call("metrics", kernel, arrays, numbers)
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    return got


def _array(x, dtype=np.float64):
    # (complex numbers in a list are numpy's TypeError)
    if getattr(getattr(x, "dtype", None), "kind", "") == "c":
        raise ValueError(f"Complex data not supported\n{x}\n")
    return np.ascontiguousarray(np.asarray(x, dtype=dtype))


def _scores(x):
    """Scores for the kernel, of which only the order counts, and None; or, where float64 would make different whole numbers
    equal (from 2**53 on), their places among the distinct ones, and these in float64."""
    a = _array(x)
    if a.size and getattr(getattr(x, "dtype", None), "kind", "O") != "f" and np.abs(a).max() >= 2.0**53:
        # (Python compares whole numbers of any size, and with floats, exactly)
        given = (x if hasattr(x, "dtype") else np.array(x, dtype=object)).reshape(-1).tolist()
        values = sorted(set(given))
        place = {v: i for i, v in enumerate(values)}
        return _array([place[v] for v in given]).reshape(a.shape), np.array([float(v) for v in values])
    return a, None


def _times(a, e):
    """a * 2**e (2.0**e itself may be no double)"""
    return a * 2.0 ** (e // 2) * 2.0 ** (e - e // 2)


def _ranged(a):
    """Weights or relevances, and e: the kernel takes them in [2**-200, 2**200], so others get a factor 2**e."""
    if a is None:
        return None, 0
    a = _array(a)
    most = float(np.max(a)) if a.size else 0.0
    if not 0 < most < np.inf or (most <= 2.0**200 and not bool(np.any((a > 0) & (a < 2.0**-200)))):
        return a, 0
    e = 200 - frexp(most)[1]
    return _times(a, e), e


def _same(shape, *arrays):
    for a in arrays:
        if a is not None and a.shape != shape:
            raise ValueError("the lengths of the arguments don't fit together")


def curve(kind, y, scores, weights=None, drop=False):
    """A curve of one ranking: x, y, the thresholds, and "both", "positives" or "negatives" for the classes there.

    kind "counts" (weights of the false and true positives at each distinct score, falling), "roc", "precision_recall"
    (x is the recall) or "det".  drop leaves out points between two others that change nothing.  Whole scores
    of any size count as they are; the thresholds are float64."""
    y, (scores, values), (weights, e) = _array(y, np.uint8), _scores(scores), _ranged(weights)
    _same((y.size,), y, scores, weights)
    a, b, t, (status,) = _call("rank-curve", (y, scores, weights), (_CURVES[kind], bool(drop)))
    if values is not None:
        # (a threshold is a score, or infinite for the point before the first score)
        first = np.isinf(t)
        t = np.where(first, t, values[np.where(first, 0, t).astype(np.int64)])
    if kind == "counts" and e:
        a, b = _times(a, -e), _times(b, -e)
    return a, b, t, ("both", "positives", "negatives")[int(status)]


def average(measure, y, scores, weights=None, how="macro", max_fpr=1.0):
    """(mean, parts, weights of the parts) of "roc_auc", "average_precision" or "partial_auc" (standardized, up to
    max_fpr) over the columns of two matrices, alike ("macro") or by their positives ("weighted"), over their rows
    ("samples"), or for all cells as one ranking ("micro").  A part without one of the classes is NaN (average
    precision without positives: 0), and so is the mean if that part has weight."""
    y, (scores, _), (weights, e) = _array(y, np.uint8), _scores(scores), _ranged(weights)
    if y.ndim != 2 or not y.shape[1]:
        raise ValueError("the labels must be a matrix with a column at least")
    _same(y.shape, scores)
    _same(y.shape[:1], weights)
    parts, w, (mean,) = _call("rank-average", (y.reshape(-1), scores.reshape(-1), weights),
                              (y.shape[1], _MEASURES[measure], _AVERAGES[how], float(max_fpr)))
    return float(mean), parts, _times(w, -e) if e and how in ("weighted", "samples") else w


def pairs(y, scores, prevalence=False):
    """The mean area under the ROC curve over all pairs of classes (Hand and Till): alike, or by the pairs' rows.
    NaN if a class has no row."""
    y, (scores, _) = _array(y, np.uint32), _scores(scores)
    if scores.ndim != 2:
        raise ValueError("the scores must be a matrix with a column for each class")
    _same(scores.shape[:1], y)
    (mean,), = _call("rank-pairs", (y, scores.reshape(-1)), (scores.shape[1], bool(prevalence)))
    return float(mean)


def loss(kind, y, p, weights=None, single=False):
    """(weighted mean, weighted sum, rows of positive weight that don't add up to 1) of "log" loss or "brier" score.

    p has a column for each class, or is the probability of class 1.  The Brier score of a matrix is the sum over all
    classes, not halved.  single: p came as float32, so log loss keeps float32's distance from 0 and 1, and a row's sum may
    be off by float32's rounding."""
    y, p, (weights, e) = _array(y, np.uint32), _array(p), _ranged(weights)
    if p.ndim not in (1, 2):
        raise ValueError("the probabilities must be a row of numbers or a matrix")
    _same(p.shape[:1], y, weights)
    (mean, total, off), = _call("rank-loss", (y, p.reshape(-1), weights),
                                (p.shape[1] if p.ndim == 2 else 1, {"log": 0, "brier": 1}[kind], bool(single)))
    return float(mean), float(_times(total, -e)), int(off)


def rows(kind, right, scores, k=None, last=False, weights=None):
    """(weighted mean, the rows' numbers) of "dcg" or "ndcg" (right: relevances), "top_k" accuracy (class numbers),
    "coverage", "ranking_loss" or "ranking_average_precision" (0 and 1).

    Tied scores count as the mean over their orders, or with last=True the larger column number comes first.  k: only
    the first k columns count."""
    number, dtype = _ROWS[kind]
    (scores, _), (weights, _) = _scores(scores), _ranged(weights)
    if scores.ndim != 2 or not scores.shape[1]:
        raise ValueError("the scores must be a matrix with a column at least")
    right, e = _ranged(right) if number < 2 else (_array(right, dtype), 0)
    _same(scores.shape[:1] if kind == "top_k" else scores.shape, right)
    _same(scores.shape[:1], weights)
    if k is not None:
        k = min(index(k), scores.shape[1])
        if k < 1:
            raise ValueError(_ERRORS[-18])
    each, (mean,) = _call("rank-rows", (right.reshape(-1), scores.reshape(-1), weights),
                          (number, scores.shape[1], k or 0, bool(last)))
    if e and kind == "dcg":
        each, mean = _times(each, -e), _times(mean, -e)
    return float(mean), each
