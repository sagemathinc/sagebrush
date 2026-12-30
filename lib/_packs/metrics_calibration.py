"""Calibration of classifier scores, over the kernels of engine/algo-metrics-calibration: isotonic regression, Platt's sigmoid,
temperature scaling and calibration curves, for scipy.optimize.isotonic_regression and scikit-learn's isotonic and calibration.

isotonic_regression has the arguments, checks and messages of SciPy 1.18.1's scipy/optimize/_isotonic.py (BSD 3-Clause, see NOTICE.md).
The other functions take arrays whose lengths fit; labels are 0..K-1.
"""

from math import frexp, ldexp

import numpy as np
import _algos

_LEAST, _MOST = 1e-100, 1e100
_APART = "the weights are too far apart: the largest may be at most 1e200 times the smallest one that isn't 0"
_ERRORS = {-10: "the arrays' lengths don't fit, or there are no rows",
           -11: "the data must be finite",
           -12: "a weight must be 0 or between 1e-100 and 1e100, and at least one must be positive",
           -13: "a label is not the number of a class",
           -14: "a value is out of range: probabilities are in [0, 1]; logits are at most 1e200 in size, and their largest "
                "difference within a row is 0 or at least 1e-200",
           -15: "a parameter is out of range",
           -16: "a point is outside the fitted range",
           -17: "too many rows or bins"}


def _checked(got):
    if type(got) is int:
        raise ValueError(_ERRORS.get(got, "the kernel refused the data"))
    return got


def _call(kernel, arrays, numbers=()):
    return _checked(_algos.call("metrics", "calibration-" + kernel, arrays, numbers))


def _floats(a):
    return np.ascontiguousarray(np.asarray(a, dtype=np.float64))


def _call_scaled(kernel, arrays, w, numbers):
    """A call where only the ratios of the weights count: if the kernel finds one out of its range, all are multiplied by a power of
    two, which is given back with the results"""
    w = None if w is None else _floats(w)
    got = _algos.call("metrics", "calibration-" + kernel, (*arrays, w), numbers)
    if got != -12 or type(got) is not int or not np.all(np.isfinite(w)) or not w.max(initial=0) > 0 or w.min(initial=0) < 0:
        return _checked(got), 1.0, 1.0
    by = frexp(_MOST)[1] - 1 - frexp(float(w.max()))[1]
    one, two = ldexp(1.0, by // 2), ldexp(1.0, by - by // 2)
    # (a power of two changes no digit, unless a weight becomes subnormal, and those are refused)
    scaled = w * one * two
    if np.any((w > 0) & (scaled < _LEAST)):
        raise ValueError(_APART)
    return _call(kernel, (*arrays, scaled), numbers), one, two


def isotonic_regression(y, weights, increasing):
    """scipy.optimize.isotonic_regression"""
    from scipy.optimize import OptimizeResult

    y = np.atleast_1d(y)
    increasing = bool(increasing)
    if weights is not None:
        weights = np.atleast_1d(weights)
        if not (y.ndim == weights.ndim == 1 and y.shape[0] == weights.shape[0]):
            raise ValueError("Input arrays y and w must have one dimension of equal length.")
        if np.any(weights <= 0):
            raise ValueError("Weights w must be strictly positive.")
        weights = _floats(weights)
    y = _floats(y)
    if y.ndim != 1:
        raise ValueError(f"array has incorrect number of dimensions: {y.ndim}; expected 1")
    if not np.all(np.isfinite(y)):
        raise ValueError("y must be finite.")
    if weights is not None and not np.all(np.isfinite(weights)):
        raise ValueError("Weights w must be finite.")
    n = y.shape[0]
    if n == 0:
        return OptimizeResult(x=np.empty(0), weights=np.empty(0), blocks=np.zeros(1, dtype=np.intp))
    (x, blocks, sums), one, two = _call_scaled("regression", (y,), weights, (increasing,))
    if one != 1.0 or two != 1.0:
        sums = sums / one / two
    return OptimizeResult(x=x, weights=sums, blocks=blocks.astype(np.intp))


def isotonic_fit(x, y, weights, increasing, low=None, high=None):
    """The thresholds of the monotone function nearest to the points, and its values there"""
    low = np.nan if low is None else float(low)
    high = np.nan if high is None else float(high)
    if low > high:
        raise ValueError(f"y_min={low} is larger than y_max={high}")
    return _call_scaled("isotonic", (_floats(x), _floats(y)), weights,
                        (bool(increasing), np.nan if low == -np.inf else low, np.nan if high == np.inf else high))[0]


def isotonic_values(thresholds, values, x, clip):
    """The function through the thresholds; outside them the value at the nearer end, or NaN"""
    return _call("values", (_floats(thresholds), _floats(values), _floats(x)), (bool(clip),))[0]


def increases(x, y):
    """Whether Spearman's correlation is not negative, decided in integers"""
    return bool(_call("increases", (_floats(x), _floats(y)))[0][0])


def sigmoid_fit(scores, positive, weights=None):
    """A and B of 1/(1 + exp(A f + B)), and five numbers for sigmoid_values, which keep the digits that A and B lose"""
    got = _call("sigmoid", (_floats(scores), np.ascontiguousarray(np.asarray(positive, dtype=bool).astype(np.uint8)),
                            None if weights is None else _floats(weights)))[0]
    if np.isnan(got[2]):
        raise ValueError("no sigmoid was found whose error is known to be small: the weights are too large, or too far apart")
    return got[0], got[1], got[3:].copy()


def sigmoid_values(parts, scores):
    return _call("sigmoid-values", (_floats(parts), _floats(scores)))[0]


def _table(z, probabilities):
    z = _floats(z)
    columns = z.shape[1]
    return z.reshape(-1), columns, 2 if probabilities else 0 if columns == 1 else 1


def temperature_fit(z, labels, weights, probabilities):
    """The inverse temperature in [e^-10, e^10] with the least cross-entropy.  z has a column for each class, or one for two classes: a
    score s for the logits (-s, s), or the second class's probability."""
    z, columns, kind = _table(z, probabilities)
    got = _call_scaled("temperature", (z, np.ascontiguousarray(np.asarray(labels, dtype=np.uint32))), weights,
                       (columns, kind, float(np.exp(-10.0)), float(np.exp(10.0))))[0]
    return got[0][0]


def temperature_values(beta, z, probabilities):
    """softmax(beta z), a column for each class"""
    z, columns, kind = _table(z, probabilities)
    return _call("softmax", (z,), (columns, kind, float(beta)))[0]


def curve(p, positive, bins, quantile=False, exact=False):
    """For the bins that aren't empty the share of positives, the mean probability and how many rows; and the expected and the maximum
    calibration error.  exact: a probability is compared with the edge i/bins itself, not with scikit-learn's rounded one."""
    share, mean, count, (expected, maximum) = _call(
        "curve", (_floats(p), np.ascontiguousarray(np.asarray(positive, dtype=bool).astype(np.uint8))),
        (bins, bool(quantile), not exact))
    return share, mean, count.astype(np.int64), expected, maximum
