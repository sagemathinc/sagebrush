"""scipy.stats' statistics functions for Sagebrush (scipy.stats imports this
module at the first call of one of them: its own library chunk in the
browser, mod-scipy-stats-py): skew, kurtosis, pearsonr, spearmanr, linregress,
rankdata, ttest_ind, levene, bartlett, fligner, fisher_exact (2x2 tables),
jarque_bera, describe and zscore, as SciPy 1.18's:
their arguments (axis, bias, fisher, nan_policy, alternative, equal_var,
center, ...), their result objects (tuples with named fields: PearsonRResult,
SignificanceResult, LinregressResult, TtestResult, LeveneResult,
BartlettResult, FlignerResult, DescribeResult) and their
values.  The formulas follow SciPy's scipy/stats/_stats_py.py and
_morestats.py (BSD 3-Clause, see NOTICE.md); the p-values come from
scipy.stats' distributions, each tail computed directly."""

import math as _math

import numpy as np

import scipy.special as _sc

_NAN = float("nan")
_INF = float("inf")
_EPS = 2.220446049250313e-16


# ------------------------------------------------------------------ results

class ConfidenceInterval(tuple):
    """(low, high): SciPy's ConfidenceInterval"""
    _fields = ("low", "high")

    def __new__(cls, low, high):
        return tuple.__new__(cls, (low, high))

    low = property(lambda self: self[0])
    high = property(lambda self: self[1])

    def __repr__(self):
        return "ConfidenceInterval(low=%r, high=%r)" % (self[0], self[1])


class PearsonRResult(tuple):
    """(statistic, pvalue), with confidence_interval(): SciPy's PearsonRResult"""

    def __new__(cls, statistic, pvalue, n=0, alternative="two-sided"):
        self = tuple.__new__(cls, (statistic, pvalue))
        self._n = n
        self._alternative = alternative
        return self

    statistic = property(lambda self: self[0])
    pvalue = property(lambda self: self[1])

    def __repr__(self):
        return "PearsonRResult(statistic=%r, pvalue=%r)" % (self[0], self[1])

    def confidence_interval(self, confidence_level=0.95, method=None):
        """Fisher's transformation, as SciPy's (method=None)"""
        if method is not None:
            raise NotImplementedError("scipy.stats.PearsonRResult.confidence_interval: method= is not supported in Sagebrush")
        r, n = float(self[0]), self._n
        # (three samples or fewer: the whole interval, (-1, 1), for any alternative, as SciPy's)
        if n <= 3:
            return ConfidenceInterval(np.float64(-1.0), np.float64(1.0))
        # (an undefined r stays undefined: atanh(nan) is nan, not an infinity of nan's sign)
        z = r if r != r else _math.atanh(r) if abs(r) < 1 else _math.copysign(_math.inf, r)
        se = 1 / _math.sqrt(n - 3)
        if self._alternative == "two-sided":
            h = float(_sc.ndtri(0.5 + confidence_level / 2))
            lo, hi = z - h * se, z + h * se
        elif self._alternative == "less":
            lo, hi = -_math.inf, z + float(_sc.ndtri(confidence_level)) * se
        else:
            lo, hi = z - float(_sc.ndtri(confidence_level)) * se, _math.inf
        return ConfidenceInterval(np.float64(_math.tanh(lo)), np.float64(_math.tanh(hi)))


class SignificanceResult(tuple):
    """(statistic, pvalue): SciPy's SignificanceResult (spearmanr's also as .correlation)"""

    def __new__(cls, statistic, pvalue):
        return tuple.__new__(cls, (statistic, pvalue))

    statistic = property(lambda self: self[0])
    pvalue = property(lambda self: self[1])
    correlation = property(lambda self: self[0])

    def __repr__(self):
        return "SignificanceResult(statistic=%r, pvalue=%r)" % (self[0], self[1])


class TtestResult(tuple):
    """(statistic, pvalue), with df and confidence_interval(): SciPy's TtestResult"""

    def __new__(cls, statistic, pvalue, df, estimate=None, se=None, alternative="two-sided"):
        self = tuple.__new__(cls, (statistic, pvalue))
        self._df, self._estimate, self._se, self._alternative = df, estimate, se, alternative
        return self

    statistic = property(lambda self: self[0])
    pvalue = property(lambda self: self[1])
    df = property(lambda self: self._df)

    def __repr__(self):
        return "TtestResult(statistic=%r, pvalue=%r, df=%r)" % (self[0], self[1], self._df)

    def confidence_interval(self, confidence_level=0.95):
        """as SciPy's _t_confidence_interval: t's quantiles (one-sided: an infinite one) scaled by the standard error
        and shifted by the estimate, low = q_low * se + estimate, so that an undefined or zero se leaves an
        undefined end, not an infinite one"""
        import scipy.stats as st
        if confidence_level < 0 or confidence_level > 1:
            raise ValueError("`confidence_level` must be a number between 0 and 1.")
        est, se, df = self._estimate, self._se, self._df
        inf = np.float64(_math.inf)
        if self._alternative == "less":
            q_lo, q_hi = -inf, st.t.ppf(confidence_level, df)
        elif self._alternative == "greater":
            q_lo, q_hi = st.t.ppf(1 - confidence_level, df), inf
        else:
            tail = (1 - confidence_level) / 2
            q_lo, q_hi = st.t.ppf(tail, df), st.t.ppf(1 - tail, df)
        with np.errstate(invalid="ignore", over="ignore"):
            lo = np.asarray(q_lo, dtype=float) * se + est
            hi = np.asarray(q_hi, dtype=float) * se + est
        # (n-d tests: both bounds arrays of the tests' shape, a one-sided interval's infinite end too)
        if np.ndim(lo) or np.ndim(hi):
            shape = np.shape(lo) if np.ndim(lo) else np.shape(hi)
            return ConfidenceInterval(np.asarray(lo, dtype=float) + np.zeros(shape), np.asarray(hi, dtype=float) + np.zeros(shape))
        return ConfidenceInterval(np.float64(float(lo)), np.float64(float(hi)))


class LeveneResult(tuple):
    """(statistic, pvalue): SciPy's LeveneResult"""

    def __new__(cls, statistic, pvalue):
        return tuple.__new__(cls, (statistic, pvalue))

    statistic = property(lambda self: self[0])
    pvalue = property(lambda self: self[1])

    def __repr__(self):
        return "LeveneResult(statistic=%r, pvalue=%r)" % (self[0], self[1])


class DescribeResult(tuple):
    """(nobs, minmax, mean, variance, skewness, kurtosis): SciPy's DescribeResult"""
    _fields = ("nobs", "minmax", "mean", "variance", "skewness", "kurtosis")

    def __new__(cls, *vals):
        return tuple.__new__(cls, vals)

    nobs = property(lambda self: self[0])
    minmax = property(lambda self: self[1])
    mean = property(lambda self: self[2])
    variance = property(lambda self: self[3])
    skewness = property(lambda self: self[4])
    kurtosis = property(lambda self: self[5])

    def __repr__(self):
        return "DescribeResult(%s)" % ", ".join("%s=%r" % (f, v) for f, v in zip(self._fields, self))


# ------------------------------------------------------------------ input handling

def _scalar_or(a):
    if isinstance(a, np.ndarray):
        return a[()] if a.ndim == 0 else a
    return np.float64(a) if isinstance(a, float) else a


def _array(a, axis):
    """a as a float64 array with the reduction axis last (axis=None: flattened), and the shape of the result"""
    a = np.asarray(a, dtype=float)
    if axis is None:
        return a.reshape(-1), ()
    if a.ndim == 0:
        a = a.reshape(1)
    # (an axis in range, a negative one counted from the end; beyond, SciPy's AxisError, not wrapped)
    if not -a.ndim <= axis < a.ndim:
        raise AxisError("`axis` is out of bounds for array of dimension %d" % a.ndim)
    ax = axis % a.ndim
    a = np.moveaxis(a, ax, -1)
    return a, a.shape[:-1]


def _check_nan_policy(nan_policy):
    if nan_policy not in ("propagate", "omit", "raise"):
        raise ValueError("nan_policy must be one of {'omit', 'raise', 'propagate'}.")


def _rows(a, shape, nan_policy):
    """each 1-d slice along the (last) axis, its nans dropped for nan_policy='omit' (a ValueError for 'raise')"""
    _check_nan_policy(nan_policy)
    # (the rows' count given, not inferred: an axis of length 0 leaves -1 nothing to infer it from)
    flat = a.reshape(int(np.prod(a.shape[:-1])), a.shape[-1]) if a.ndim > 1 else a.reshape(1, a.size)
    rows = []
    for r in flat:
        has = np.any(r != r)
        if has and nan_policy == "raise":
            raise ValueError("The input contains nan values")
        rows.append(r[r == r] if (has and nan_policy == "omit") else r)
    return rows


def _out(vals, shape):
    v = np.array(vals, dtype=float).reshape(shape)
    return _scalar_or(v)


def _moments(r):
    """(n, mean, m2, m3, m4): the central moments as SciPy's _moment, about the mean, by repeated multiplication"""
    n = r.size
    if n == 0:
        return 0, _NAN, _NAN, _NAN, _NAN
    mean = float(np.mean(r))
    d = r - mean
    d2 = d * d
    return n, mean, float(np.mean(d2)), float(np.mean(d2 * d)), float(np.mean(d2 * d2))


def _degenerate(r, mean, m2):
    # (SciPy's: a variance below the mean's rounding, (eps |mean|)^2, is zero: the moments' ratios are nan there)
    return m2 <= (_EPS * mean) ** 2


# ------------------------------------------------------------------ skew, kurtosis

def skew(a, axis=0, bias=True, nan_policy="propagate", *, keepdims=False):
    """the sample skewness m3 / m2^(3/2) (bias=False: times sqrt(n (n-1))/(n-2), the adjusted Fisher-Pearson
    coefficient), as SciPy's"""
    if keepdims:
        raise NotImplementedError("scipy.stats.skew: keepdims=True is not supported in Sagebrush")
    arr, shape = _array(a, axis)
    out = []
    for r in _rows(arr, shape, nan_policy):
        n, mean, m2, m3, _ = _moments(r)
        if n == 0 or _degenerate(r, mean, m2):
            out.append(_NAN)
            continue
        v = m3 / m2 ** 1.5
        if not bias and n > 2:
            # (SciPy's: corrected where it can be, n > 2; the biased value kept below)
            v = _math.sqrt((n - 1.0) * n) / (n - 2.0) * v
        out.append(v)
    return _out(out, shape)


def kurtosis(a, axis=0, fisher=True, bias=True, nan_policy="propagate", *, keepdims=False):
    """the sample kurtosis m4 / m2^2 (fisher: minus 3; bias=False: the unbiased estimator of the excess kurtosis,
    plus 3 for Pearson's), as SciPy's"""
    if keepdims:
        raise NotImplementedError("scipy.stats.kurtosis: keepdims=True is not supported in Sagebrush")
    arr, shape = _array(a, axis)
    out = []
    for r in _rows(arr, shape, nan_policy):
        n, mean, m2, _, m4 = _moments(r)
        if n == 0 or _degenerate(r, mean, m2):
            out.append(_NAN)
            continue
        v = m4 / (m2 * m2)
        if not bias and n > 3:
            # (SciPy's: corrected where it can be, n > 3; the biased value kept below)
            v = 1.0 / (n - 2) / (n - 3) * ((n * n - 1.0) * m4 / (m2 * m2) - 3 * (n - 1) ** 2.0) + 3.0
        out.append(v - 3 if fisher else v)
    return _out(out, shape)


# ------------------------------------------------------------------ ranks and correlations

def rankdata(a, method="average", *, axis=None, nan_policy="propagate"):
    """the ranks of a (from 1), ties by method ('average', 'min', 'max', 'dense' or 'ordinal'), as float64 as
    SciPy's; a nan propagates to every rank of its slice"""
    if method not in ("average", "min", "max", "dense", "ordinal"):
        raise ValueError('unknown method "%s"' % method)
    _check_nan_policy(nan_policy)
    arr = np.asarray(a)
    if axis is None:
        arr = arr.reshape(-1)
        res = _rank1(arr.astype(float), method, nan_policy)
        return np.asarray(res, dtype=float)
    # (an axis beyond the array's: SciPy's IndexError, not wrapped)
    if not -max(arr.ndim, 1) <= axis < max(arr.ndim, 1):
        raise IndexError("list index out of range")
    moved = np.moveaxis(np.asarray(arr, dtype=float), axis % max(arr.ndim, 1), -1)
    # (the rows' count given, not inferred, so that an empty axis or array ranks to an empty array of its shape)
    flat = moved.reshape(int(np.prod(moved.shape[:-1])), moved.shape[-1])
    out = np.array([_rank1(r, method, nan_policy) for r in flat], dtype=float).reshape(moved.shape)
    return np.moveaxis(out, -1, axis % max(arr.ndim, 1))


def _rank1(r, method, nan_policy):
    n = r.size
    if np.any(r != r):
        if nan_policy == "raise":
            raise ValueError("The input contains nan values")
        if nan_policy == "propagate":
            return [_NAN] * n
        # (omit: the nans keep nan, the others are ranked among themselves)
        keep = r == r
        sub = _rank1(r[keep], method, "propagate")
        out = [_NAN] * n
        it = iter(sub)
        for i in range(n):
            if keep[i]:
                out[i] = next(it)
        return out
    # (the values as a list, the sort stable: ties in index order)
    v = r.tolist()
    order = sorted(range(n), key=v.__getitem__)
    ranks = [0.0] * n
    if method == "ordinal":
        for pos, i in enumerate(order):
            ranks[i] = pos + 1.0
        return ranks
    pos = 0
    dense = 0
    while pos < n:
        end = pos
        while end + 1 < n and v[order[end + 1]] == v[order[pos]]:
            end += 1
        dense += 1
        val = {"average": (pos + end + 2) / 2.0, "min": pos + 1.0, "max": end + 1.0, "dense": float(dense)}[method]
        for j in range(pos, end + 1):
            ranks[order[j]] = val
        pos = end + 1
    return ranks


def _alt_p(st_dist, stat, alternative, *args):
    """a test statistic's p-value under st_dist for the alternative, each tail directly"""
    if alternative == "two-sided":
        return 2 * st_dist.sf(abs(stat), *args)
    if alternative == "greater":
        return st_dist.sf(stat, *args)
    if alternative == "less":
        return st_dist.cdf(stat, *args)
    raise ValueError("alternative must be 'less', 'greater' or 'two-sided'")


def pearsonr(x, y, *, alternative="two-sided", method=None, axis=0):
    """Pearson's r and its p-value under a bivariate normal's independence, SciPy's: r from the inputs
    normalized about their means; the p-value from r's exact distribution, a beta on [-1, 1] with
    a = b = n/2 - 1: 2 I_((1-|r|)/2)(a, a) for two-sided"""
    if method is not None:
        raise NotImplementedError("scipy.stats.pearsonr: method= is not supported in Sagebrush")
    if axis not in (0, -1):
        raise NotImplementedError("scipy.stats.pearsonr: axis=%r is not supported in Sagebrush" % (axis,))
    x = np.asarray(x, dtype=float).reshape(-1)
    y = np.asarray(y, dtype=float).reshape(-1)
    if x.size != y.size:
        raise ValueError("`x` and `y` must be broadcastable.")
    n = x.size
    if n < 2:
        raise ValueError("`x` and `y` must have length at least 2.")
    xm = x - np.mean(x)
    ym = y - np.mean(y)
    # (each norm as SciPy forms it, scaled by the largest |deviation| first, so that squaring neither overflows nor
    # underflows at any scale: max|xm| * sqrt(dot(xm/max, xm/max)))
    with np.errstate(invalid="ignore", divide="ignore", over="ignore"):
        xmax, ymax = float(np.max(np.abs(xm))), float(np.max(np.abs(ym)))
        if xmax == 0 or ymax == 0 or bool(np.all(x == x[0])) or bool(np.all(y == y[0])):
            r = _NAN
        else:
            ux, uy = xm / xmax, ym / ymax
            nx, ny = xmax * float(np.sqrt(np.dot(ux, ux))), ymax * float(np.sqrt(np.dot(uy, uy)))
            r = float(np.dot(xm / nx, ym / ny))
            r = max(min(r, 1.0), -1.0) if r == r else r
    if r != r:
        return PearsonRResult(np.float64(_NAN), np.float64(_NAN), n, alternative)
    ab = n / 2.0 - 1
    if n == 2:
        # (two samples: r is exactly 1 or -1, and the p-value 1 for every alternative, as SciPy's)
        r = float(round(r))
        p = 1.0
    elif alternative == "two-sided":
        p = 2 * float(_sc.betainc(ab, ab, (1 - abs(r)) / 2)) if abs(r) < 1 else 0.0
    elif alternative == "greater":
        p = float(_sc.betainc(ab, ab, (1 - r) / 2))
    elif alternative == "less":
        p = float(_sc.betainc(ab, ab, (1 + r) / 2))
    else:
        raise ValueError("alternative must be 'less', 'greater' or 'two-sided'")
    return PearsonRResult(np.float64(r), np.float64(min(p, 1.0)), n, alternative)


def spearmanr(a, b=None, axis=0, nan_policy="propagate", alternative="two-sided"):
    """Spearman's rho, Pearson's r of the ranks (rankdata 'average'), and its p-value from t = rho sqrt((n-2)/(1-rho^2))
    on n - 2 degrees of freedom, as SciPy's for two 1-d samples"""
    import scipy.stats as st
    if axis is None:
        # (axis=None: both samples flattened into one pair of variables, as SciPy's; one sample alone is one variable)
        if b is None:
            raise ValueError("`spearmanr` needs at least 2 variables to compare")
    else:
        if b is None:
            raise NotImplementedError("scipy.stats.spearmanr: a 2-d array of variables is not supported in Sagebrush (give two samples)")
        # (two n-d samples: SciPy's matrix of the variables' correlations, which Sagebrush doesn't compute: refused,
        # never the two flattened into one correlation)
        if np.ndim(a) > 1 or np.ndim(b) > 1:
            raise NotImplementedError("scipy.stats.spearmanr: 2-d samples (a matrix of the variables' correlations) are not supported in Sagebrush (give two 1-d samples)")
    _check_nan_policy(nan_policy)
    x = np.asarray(a, dtype=float).reshape(-1)
    y = np.asarray(b, dtype=float).reshape(-1)
    if x.size != y.size:
        raise ValueError("all the input array dimensions except for the concatenation axis must match exactly, but along "
                         "dimension 0, the array at index 0 has size %d and the array at index 1 has size %d" % (x.size, y.size))
    if x.size <= 1:
        # (an empty pair or a single observation: SciPy's (nan, nan), before it looks at NaNs, under every policy)
        return SignificanceResult(_NAN, _NAN)
    bad = (x != x) | (y != y)
    if np.any(bad):
        if nan_policy == "raise":
            raise ValueError("The input contains nan values")
        if nan_policy == "omit" and axis is None:
            # (SciPy 1.18's own failure here, for any samples: its omit path indexes a shape axis=None has flattened)
            raise IndexError("tuple index out of range")
        if nan_policy == "propagate":
            # (SciPy's: two Python floats here)
            return SignificanceResult(_NAN, _NAN)
        x, y = x[~bad], y[~bad]
    n = x.size
    rx, ry = rankdata(x), rankdata(y)
    # (rho as SciPy's spearmanr forms it, np.corrcoef of the ranks, not as its pearsonr: the two differ in the last
    # bits; a constant sample's rho nan)
    if n > 1 and not (bool(np.all(rx == rx[0])) or bool(np.all(ry == ry[0]))):
        with np.errstate(invalid="ignore", divide="ignore"):
            rho = max(min(float(np.corrcoef(rx, ry)[0, 1]), 1.0), -1.0)
    else:
        rho = _NAN
    if rho != rho:
        return SignificanceResult(np.float64(_NAN), np.float64(_NAN))
    dof = n - 2
    with np.errstate(divide="ignore", invalid="ignore"):
        t = rho * _math.sqrt(dof / ((rho + 1.0) * (1.0 - rho))) if abs(rho) < 1 else _math.copysign(_math.inf, rho)
    p = float(_alt_p(st.t, t, alternative, dof)) if dof > 0 else _NAN
    return SignificanceResult(np.float64(rho), np.float64(p))


class LinregressResult(tuple):
    """(slope, intercept, rvalue, pvalue, stderr), with intercept_stderr: SciPy's LinregressResult, a tuple bunch
    (_make_tuple_bunch): its fields read-only, intercept_stderr an extra field outside the tuple, _asdict(), and copy
    and pickle through __getnewargs_ex__"""
    _fields = ("slope", "intercept", "rvalue", "pvalue", "stderr")
    _extra_fields = ("intercept_stderr",)
    _field_defaults = {}
    _replace = None

    def __new__(cls, slope, intercept, rvalue, pvalue, stderr, **extra_fields):
        return tuple.__new__(cls, (slope, intercept, rvalue, pvalue, stderr))

    def __init__(self, slope, intercept, rvalue, pvalue, stderr, **extra_fields):
        for key in self._extra_fields:
            if key not in extra_fields:
                raise TypeError("missing keyword argument '%s'" % (key,))
        for key, val in extra_fields.items():
            if key not in self._extra_fields:
                raise TypeError("unexpected keyword argument '%s'" % (key,))
            self.__dict__[key] = val

    def __setattr__(self, key, val):
        if key in LinregressResult._fields:
            raise AttributeError("can't set attribute %r of class %r" % (key, self.__class__.__name__))
        self.__dict__[key] = val

    slope = property(lambda self: self[0])
    intercept = property(lambda self: self[1])
    rvalue = property(lambda self: self[2])
    pvalue = property(lambda self: self[3])
    stderr = property(lambda self: self[4])
    intercept_stderr = property(lambda self: self.__dict__["intercept_stderr"])

    def _asdict(self):
        out = dict(zip(self._fields, self))
        out.update(self.__dict__)
        return out

    def __getnewargs_ex__(self):
        return tuple(self), dict(self.__dict__)

    def __repr__(self):
        return "LinregressResult(%s)" % ", ".join("%s=%r" % kv for kv in self._asdict().items())


class SmallSampleWarning(RuntimeWarning):
    """SciPy's warning that a sample is too small for a statistic, whose values are then all NaN
    (scipy.stats._axis_nan_policy.SmallSampleWarning)"""


SmallSampleWarning.__module__ = "scipy.stats._axis_nan_policy"


def _flat_items(a):
    """the elements of a (nested) list or tuple, or of an object array, as Python objects"""
    if isinstance(a, np.ndarray):
        return a.reshape(-1).tolist() if a.dtype.kind == "O" else []
    if isinstance(a, (list, tuple)):
        out = []
        for v in a:
            out.extend(_flat_items(v) if isinstance(v, (list, tuple, np.ndarray)) else [v])
        return out
    return [a]


def _dot(a, b, f):
    """a . b in the result type f, as NumPy's dot (BLAS's): below 16 elements a plain sum in order, as BLAS's loop
    there; from 16, its kernel's lanes, whose order differs between machines: here the correctly rounded sum of the
    products (float32's multiplied in float64, exactly), which a near-perfect fit's 1 - r^2 needs; an overflow or
    an infinity of each sign: the plain sum's inf or nan"""
    if a.size < 16:
        return f(np.dot(a, b))
    vals = (np.asarray(a, dtype=float) * np.asarray(b, dtype=float)).tolist()
    try:
        return f(_math.fsum(vals))
    except (OverflowError, ValueError):
        return f(np.dot(a, b))


def linregress(x, y, alternative="two-sided", *, axis=0, nan_policy="propagate", keepdims=False):
    """The least-squares line through (x, y), with r, the p-value of a zero slope (t on n - 2 degrees of
    freedom) and the standard errors of the slope and the intercept, as SciPy's for two 1-d samples (broadcast
    against each other): its formulas in their order, in the samples' floating type (float32 stays float32); its
    sample checks (a NaN under nan_policy, too small a sample's SmallSampleWarning and NaNs)."""
    import warnings
    from decimal import Decimal
    from fractions import Fraction
    import scipy.stats as st
    if nan_policy not in ("propagate", "omit", "raise"):
        raise ValueError("nan_policy must be one of {'propagate', 'raise', 'omit'}.")
    xr, yr = np.asarray(x), np.asarray(y)
    # (keepdims: one dimension of length 1 for each of the larger sample's, as SciPy's)
    kdims = (1,) * max(xr.ndim, yr.ndim, 1)
    # (axis=None: each sample raveled on its own, so their sizes may differ; one of them of at most one element is
    # then too small a sample, as SciPy's)
    short = False
    if axis is None:
        xr, yr = xr.reshape(-1), yr.reshape(-1)
        short = xr.size != yr.size and min(xr.size, yr.size) <= 1
    else:
        if xr.ndim > 1 or yr.ndim > 1:
            raise NotImplementedError("scipy.stats.linregress: 2-d samples are not supported in Sagebrush")
        if not isinstance(axis, (int, np.integer)) or isinstance(axis, bool):
            raise NotImplementedError("scipy.stats.linregress: axis=%r is not supported in Sagebrush" % (axis,))
        if not -1 <= axis < 1:
            raise AxisError("source: axis %d is out of bounds for array of dimension 1" % axis)
    try:
        shape = (min(xr.size, yr.size),) if short else tuple(np.broadcast_shapes(xr.shape, yr.shape))
    except ValueError:
        raise ValueError("Array shapes are incompatible for broadcasting.") from None
    n = int(np.prod(shape)) if shape else 1
    # (SciPy's for a sample NumPy makes an object array: a None fails in the mean's sum, a Decimal or a Fraction in
    # the dtype check; a complex sample in the p-value's stdtr)
    for raw in (x, y):
        items = _flat_items(raw)
        if any(v is None for v in items):
            if n <= 1:
                raise AttributeError("'float' object has no attribute 'dtype'")
            total = items[0]
            for v in items[1:]:
                total = total + v
        if any(isinstance(v, (Decimal, Fraction)) for v in items):
            raise AttributeError("'numpy.dtypes.ObjectDType' object has no attribute 'dtype'")
    if xr.dtype.kind in "US":
        xr = xr.astype(float)
    if yr.dtype.kind in "US":
        yr = yr.astype(float)
    if xr.dtype.kind == "O":
        xr = xr.astype(float)
    if yr.dtype.kind == "O":
        yr = yr.astype(float)
    dt = np.result_type(xr, yr)
    if dt.kind == "c":
        raise TypeError("ufunc 'stdtr' not supported for the input types, and the inputs could not be safely coerced to "
                        "any supported types according to the casting rule ''safe''")
    if dt.kind != "f":
        dt = np.dtype(np.float64)
    if dt not in (np.dtype(np.float32), np.dtype(np.float64)):
        raise NotImplementedError("scipy.stats.linregress: %s samples are not supported in Sagebrush (give float32 or "
                                  "float64)" % dt)
    f = dt.type

    def result(vals):
        if keepdims:
            return LinregressResult(*[np.full(kdims, v, dtype=dt) for v in vals[:5]],
                                    intercept_stderr=np.full(kdims, vals[5], dtype=dt))
        return LinregressResult(*[f(v) for v in vals[:5]], intercept_stderr=f(vals[5]))

    if short:
        xs, ys = xr.astype(dt), yr.astype(dt)
        nans = bool(np.any(xs != xs) or np.any(ys != ys))
        if nans and nan_policy == "raise":
            raise ValueError("The input contains nan values")
        if nans and nan_policy == "propagate":
            return result([_NAN] * 6)
        warnings.warn("One or more sample arguments is too small; all returned values will be NaN. See documentation "
                      "for sample size requirements.", SmallSampleWarning, stacklevel=2)
        return result([_NAN] * 6)
    xs = np.broadcast_to(xr.astype(dt), shape).reshape(-1)
    ys = np.broadcast_to(yr.astype(dt), shape).reshape(-1)
    bad = (xs != xs) | (ys != ys)
    nans = bool(np.any(bad))
    if nans and nan_policy == "raise":
        raise ValueError("The input contains nan values")
    omitted = False
    if nans and nan_policy == "omit":
        xs, ys = xs[~bad], ys[~bad]
        n, nans, omitted = xs.size, False, True
    # (a NaN under 'propagate': every field NaN, a sample of one too, with no warning)
    if nans:
        return result([_NAN] * 6)
    if n <= 1:
        warnings.warn(("After omitting NaNs, one or more sample arguments is too small; " if omitted else
                       "One or more sample arguments is too small; ") +
                      "all returned values will be NaN. See documentation for sample size requirements.",
                      SmallSampleWarning, stacklevel=2)
        return result([_NAN] * 6)

    # (SciPy's formulas, in their order, in the samples' type)
    TINY = f(1.0e-20)
    nf = f(n)
    with np.errstate(all="ignore"):
        xmean = f(np.mean(xs))
        ymean = f(np.mean(ys))
        x_ = (xs - xmean).astype(dt)
        y_ = (ys - ymean).astype(dt)
        # (SciPy's _demean: x's deviations all below its mean's rounding)
        if xmean != 0 and float(np.max(np.abs(x_))) / abs(float(xmean)) < float(np.finfo(dt).eps) * 10:
            warnings.warn("Precision loss occurred in moment calculation due to catastrophic cancellation. This "
                          "occurs when the data are nearly identical. Results may be unreliable.",
                          RuntimeWarning, stacklevel=2)
        ssxm = _dot(x_, x_, f) / nf
        ssym = _dot(y_, y_, f) / nf
        ssxym = _dot(x_, y_, f) / nf
        if ssxm == 0.0 or ssym == 0.0:
            r = f(_NAN) if ssxym == 0 else f(0.0)
        else:
            r = f(ssxym / f(np.sqrt(f(ssxm * ssym))))
            if r == r:
                r = f(min(max(float(r), -1.0), 1.0))
        slope = f(ssxym / ssxm)
        intercept = f(ymean - f(slope * xmean))
        df = n - 2
        t = f(r * f(np.sqrt(f(f(df) / f(f(f(f(1.0) - r) + TINY) * f(f(f(1.0) + r) + TINY))))))
        if alternative not in ("two-sided", "less", "greater"):
            raise ValueError("`alternative` must be 'less', 'greater', or 'two-sided'.")
        if df <= 0 or t != t:
            prob = f(_NAN)
        elif alternative == "two-sided":
            prob = f(2) * f(st.t.sf(abs(float(t)), df))
        elif alternative == "greater":
            prob = f(st.t.sf(float(t), df))
        else:
            prob = f(st.t.cdf(float(t), df))
        slope_stderr = f(np.sqrt(f(f(f(f(f(1) - f(r * r)) * ssym) / ssxm) / f(df))))
        intercept_stderr = f(slope_stderr * f(np.sqrt(f(ssxm + f(xmean * xmean)))))
    return result([slope, intercept, r, prob, slope_stderr, intercept_stderr])


# ------------------------------------------------------------------ tests

def ttest_ind(a, b, axis=0, equal_var=True, nan_policy="propagate", permutations=None, random_state=None,
              alternative="two-sided", trim=0, method=None, *, keepdims=False):
    """the t-test of two independent samples' means: pooled variance (equal_var) or Welch's, as SciPy's; the p-value
    from t on its degrees of freedom; along axis, one test a slice (axis=None: the samples flattened)"""
    if permutations is not None or trim or method is not None or keepdims:
        raise NotImplementedError("scipy.stats.ttest_ind: permutations, trim, method and keepdims are not supported in Sagebrush")
    _check_nan_policy(nan_policy)
    # (the axis checked first, against the samples' larger dimension, a scalar's counted as 1, as SciPy's)
    if axis is not None:
        nd = max(np.ndim(a), np.ndim(b), 1)
        if not -nd <= axis < nd:
            raise AxisError("`axis` is out of bounds for array of dimension %d" % nd)
    if axis is None or (np.ndim(a) <= 1 and np.ndim(b) <= 1):
        return _ttest_ind_1d(np.asarray(a, dtype=float).reshape(-1), np.asarray(b, dtype=float).reshape(-1),
                             equal_var, nan_policy, alternative)
    # (n-d samples: one test a slice along axis, as SciPy's: the samples left-padded with dimensions of length 1 to
    # the same rank first, then the axis taken, then the other dimensions broadcast against each other)
    pa, pb = np.asarray(a, dtype=float), np.asarray(b, dtype=float)
    pa = pa.reshape((1,) * (nd - pa.ndim) + pa.shape)
    pb = pb.reshape((1,) * (nd - pb.ndim) + pb.shape)
    xa, shape_a = _array(pa, axis)
    xb, shape_b = _array(pb, axis)
    try:
        shape = tuple(np.broadcast_shapes(shape_a, shape_b))
    except ValueError:
        raise ValueError("Array shapes are incompatible for broadcasting.") from None
    xa = np.broadcast_to(xa, shape + (xa.shape[-1],))
    xb = np.broadcast_to(xb, shape + (xb.shape[-1],))
    ra = xa.reshape(int(np.prod(shape)), xa.shape[-1])
    rb = xb.reshape(int(np.prod(shape)), xb.shape[-1])
    res = [_ttest_ind_1d(x, y, equal_var, nan_policy, alternative) for x, y in zip(ra, rb)]
    def field(get):
        return np.array([float(get(r_)) for r_ in res], dtype=float).reshape(shape)
    return TtestResult(field(lambda r_: r_[0]), field(lambda r_: r_[1]), field(lambda r_: r_._df),
                       field(lambda r_: r_._estimate), field(lambda r_: r_._se), alternative)


def _ttest_ind_1d(x, y, equal_var, nan_policy, alternative):
    import scipy.stats as st
    for v in (x, y):
        if np.any(v != v) and nan_policy == "raise":
            raise ValueError("The input contains nan values")
    if nan_policy == "omit":
        x, y = x[x == x], y[y == y]
    n1, n2 = x.size, y.size
    nan = np.float64(_NAN)
    # (an empty sample, or a NaN under nan_policy 'propagate': every result undefined, as SciPy's)
    if n1 == 0 or n2 == 0 or (nan_policy == "propagate" and (bool(np.any(x != x)) or bool(np.any(y != y)))):
        if alternative not in ("two-sided", "less", "greater"):
            raise ValueError("alternative must be 'less', 'greater' or 'two-sided'")
        return TtestResult(nan, nan, nan, nan, nan, alternative)
    m1, m2 = np.float64(np.mean(x)), np.float64(np.mean(y))
    # (SciPy's: the second moment times n/(n-1), NaN for one sample; the arithmetic below IEEE's, in float64)
    v1 = np.float64(np.var(x, ddof=1)) if n1 > 1 else nan
    v2 = np.float64(np.var(y, ddof=1)) if n2 > 1 else nan
    f1, f2 = np.float64(n1), np.float64(n2)
    with np.errstate(divide="ignore", invalid="ignore"):
        if equal_var:
            # (a sample of one adds no squared deviations: its (n - 1) v is 0, so the pooled variance is defined)
            if n1 == 1:
                v1 = np.float64(0.0)
            if n2 == 1:
                v2 = np.float64(0.0)
            df = f1 + f2 - 2.0
            svar = ((f1 - 1) * v1 + (f2 - 1) * v2) / df
            se = np.sqrt(svar * (1.0 / f1 + 1.0 / f2))
        else:
            vn1, vn2 = v1 / f1, v2 / f2
            df = (vn1 + vn2) ** 2 / (vn1 ** 2 / (f1 - 1) + vn2 ** 2 / (f2 - 1))
            # (an undefined df: both variances zero, where df doesn't matter; SciPy's 1)
            if df != df:
                df = np.float64(1.0)
            se = np.sqrt(vn1 + vn2)
        d = m1 - m2
        t = d / se
    p = np.float64(_alt_p(st.t, float(t), alternative, float(df))) if t == t else nan
    return TtestResult(np.float64(t), p, np.float64(df), np.float64(d), np.float64(se), alternative)


# ------------------------------------------------------------------ k-sample variance tests

# (levene, bartlett and fligner as SciPy 1.18's: each function's arithmetic on the samples' own dtype, along the last
# axis, under a port of SciPy's _axis_nan_policy decorator (scipy/stats/_axis_nan_policy.py), which promotes the
# samples to one dtype, takes the axis (an int, a tuple or None) to the end, handles nan_policy, empty and NaN
# slices and keepdims)

_TOO_SMALL_1D = ("One or more sample arguments is too small; all returned values will be NaN. "
                 "See documentation for sample size requirements.")
_TOO_SMALL_1D_OMIT = ("After omitting NaNs, one or more sample arguments is too small; all returned values will be "
                      "NaN. See documentation for sample size requirements.")
_TOO_SMALL_ND = ("All axis-slices of one or more sample arguments are too small; all elements of returned arrays "
                 "will be NaN. See documentation for sample size requirements.")
_TOO_SMALL_ND_OMIT = ("After omitting NaNs, one or more axis-slices of one or more sample arguments is too small; "
                      "corresponding elements of returned arrays will be NaN. See documentation for sample size "
                      "requirements.")


def _named_result(name, fields=("statistic", "pvalue")):
    def __new__(cls, *vals):
        return tuple.__new__(cls, vals)

    def __repr__(self):
        return "%s(%s)" % (name, ", ".join("%s=%r" % (f, v) for f, v in zip(fields, self)))
    ns = {"__new__": __new__, "__repr__": __repr__, "_fields": fields, "__doc__": "(%s): SciPy's %s" % (", ".join(fields), name)}
    for i, f in enumerate(fields):
        ns[f] = property(lambda self, i=i: self[i])
    return type(name, (tuple,), ns)


BartlettResult = _named_result("BartlettResult")
FlignerResult = _named_result("FlignerResult")


def _anp_shapes(shapes, axis):
    """SciPy's _broadcast_shapes: the shapes broadcast against each other except along axis (validated as SciPy's:
    integers, in range, distinct); each sample's own shape with its axis lengths kept (axis None: one shape)"""
    if axis is not None:
        msg = "`axis` must be an integer, a tuple of integers, or `None`."
        items = list(axis) if isinstance(axis, (tuple, list, np.ndarray)) else [axis]
        ints = []
        for a in items:
            try:
                ai = int(a)
            except (TypeError, ValueError, OverflowError):
                raise AxisError(msg) from None
            if isinstance(a, str) or ai != a:
                raise AxisError(msg)
            ints.append(ai)
        axis = ints
    n_dims = max(len(s) for s in shapes)
    rows = [[1] * (n_dims - len(s)) + [int(v) for v in s] for s in shapes]
    removed = None
    if axis is not None:
        axis = sorted(a + n_dims if a < 0 else a for a in axis)
        if axis[-1] >= n_dims or axis[0] < 0:
            raise AxisError("`axis` is out of bounds for array of dimension %d" % n_dims)
        if len(set(axis)) != len(axis):
            raise AxisError("`axis` must contain only distinct elements")
        removed = [[r[a] for a in axis] for r in rows]
        rows = [[v for j, v in enumerate(r) if j not in axis] for r in rows]
    width = len(rows[0])
    new = [max(r[j] for r in rows) * all(r[j] for r in rows) for j in range(width)]
    if any(r[j] != 1 and r[j] != new[j] for r in rows for j in range(width)):
        raise ValueError("Array shapes are incompatible for broadcasting.")
    if axis is None:
        return tuple(new)
    out = []
    for rem in removed:
        s = list(new)
        for j, a in enumerate(axis):
            s.insert(a, rem[j])
        out.append(tuple(s))
    return out


def _anp_contains_nan(a, nan_policy):
    _check_nan_policy(nan_policy)
    if a.size == 0:
        return False
    k = a.dtype.kind
    if k == "f":
        has = bool(np.isnan(np.max(a)))
    elif k == "c":
        has = bool(np.isnan(np.max(np.real(a))) | np.isnan(np.max(np.imag(a))))
    elif k == "O":
        has = any(isinstance(v, (float, complex, np.floating, np.complexfloating)) and v != v for v in a.ravel().tolist())
    else:
        return False
    if nan_policy == "raise" and has:
        raise ValueError("The input contains nan values")
    return has


def _anp_add_axes(res, reduced_axes, keepdims):
    return [np.expand_dims(o, reduced_axes) for o in res] if keepdims else list(res)


def _axis_nan_policy(fn, result, samples, kwds, axis, nan_policy, keepdims, n_out=2):
    """SciPy's _axis_nan_policy decorator for an n-sample function fn(*samples, axis=-1, **kwds) (paired=False,
    too_small=0): a slice with an empty sample, or a NaN under nan_policy 'propagate', gives NaNs"""
    import warnings
    args = [np.asarray(s) if np.iterable(s) else s for s in samples]
    if args:
        dtype = np.result_type(*args)
        samples = [np.atleast_1d(np.asarray(s, dtype=dtype)) for s in args]
    reduced_axes = axis
    if axis is None:
        if samples:
            reduced_axes = tuple(range(max(s.ndim for s in samples)))
        samples = [s.reshape(-1) for s in samples]
    elif samples:
        shapes = _anp_shapes([s.shape for s in samples], axis)
        samples = [np.broadcast_to(s, sh) for s, sh in zip(samples, shapes)]
        ax = (axis,) if np.isscalar(axis) else tuple(axis)
        n = len(ax)
        samples = [np.moveaxis(s, ax, tuple(range(-n, 0))) for s in samples]
        samples = [s.reshape(s.shape[:-n] + (int(np.prod(s.shape[-n:])),)) for s in samples]
    nan_dtype = np.result_type(*samples, 1.0) if samples else np.dtype(np.float64)

    def nans(shape=n_out):
        return np.full(shape, np.nan, dtype=nan_dtype)

    def too_small(ss):
        return any(s.shape[-1] <= 0 for s in ss)

    if all(s.ndim <= 1 for s in samples):
        has = [_anp_contains_nan(s, nan_policy) for s in samples]
        if any(has) and nan_policy == "propagate":
            r = nans()
            return result(*_anp_add_axes([r[i] for i in range(n_out)], reduced_axes, keepdims))
        msg = _TOO_SMALL_1D
        if any(has) and nan_policy == "omit":
            samples = [s[~np.isnan(s)] for s in samples]
            msg = _TOO_SMALL_1D_OMIT
        if too_small(samples):
            warnings.warn(msg, SmallSampleWarning, stacklevel=3)
            r = nans()
            return result(*_anp_add_axes([r[i] for i in range(n_out)], reduced_axes, keepdims))
        return result(*_anp_add_axes(fn(*samples, **kwds), reduced_axes, keepdims))

    if any(s.size == 0 for s in samples):
        shape = list(_anp_shapes([s.shape for s in samples], [-1])[0])
        del shape[-1]
        size = int(np.prod(shape))
        if too_small(samples) or size == 0:
            if too_small(samples) and size != 0:
                warnings.warn(_TOO_SMALL_ND, SmallSampleWarning, stacklevel=3)
            return result(*_anp_add_axes([nans(tuple(shape)) for _ in range(n_out)], reduced_axes, keepdims))

    lengths = [s.shape[-1] for s in samples]
    shapes = _anp_shapes([s.shape for s in samples], [-1])
    x = np.concatenate([np.broadcast_to(s, sh) for s, sh in zip(samples, shapes)], axis=-1)
    has = _anp_contains_nan(x, nan_policy)
    if not has:
        return result(*_anp_add_axes(fn(*samples, axis=-1, **kwds), reduced_axes, keepdims))
    # (a NaN somewhere: one test a slice, each slice's samples split from the concatenation)
    rest = x.shape[:-1]
    splits = np.cumsum(lengths).tolist()
    outs = []
    for row in x.reshape(int(np.prod(rest)), x.shape[-1]):
        ss = [row[a:b] for a, b in zip([0] + splits[:-1], splits)]
        if nan_policy == "omit":
            ss = [s[~np.isnan(s)] for s in ss]
            if too_small(ss):
                warnings.warn(_TOO_SMALL_ND_OMIT, SmallSampleWarning, stacklevel=3)
                outs.append(nans())
                continue
        elif bool(np.isnan(row).any()):
            outs.append(nans())
            continue
        outs.append(np.asarray(tuple(fn(*ss, **kwds))))
    out = np.empty((len(outs), n_out), dtype=outs[0].dtype)
    for i, o in enumerate(outs):
        out[i] = o
    res = [out[:, j].reshape(rest) for j in range(n_out)]
    return result(*_anp_add_axes(res, reduced_axes, keepdims))


# NumPy's np.partition (numpy/_core/src/npysort/selection.cpp, introselect_, Copyright (c) 2005-2025, NumPy
# Developers, BSD-3-Clause, see NOTICE.md), step for step: the order it leaves the elements in decides how a trimmed
# mean's pairwise sum rounds.  Several kth: NumPy's generic introselect, not its single-kth SIMD selection.

def _part_less(kind):
    if kind == "f":
        return lambda a, b: a < b or (b != b and a == a)
    if kind == "c":
        def less(a, b):
            ar, ai, br, bi = a.real, a.imag, b.real, b.imag
            if ar < br:
                return ai == ai or bi != bi
            if ar > br:
                return bi != bi and ai == ai
            if ar == br or (ar != ar and br != br):
                return ai < bi or (bi != bi and ai == ai)
            return br != br
        return less
    return lambda a, b: a < b


def _store_pivot(pivot, kth, pivots):
    if pivots is None:
        return
    if pivot == kth and len(pivots) == 50:
        pivots[-1] = pivot
    elif pivot >= kth and len(pivots) < 50:
        pivots.append(pivot)


def _dumb_select(v, o, num, kth, less):
    for i in range(kth + 1):
        mi, mv = i, v[o + i]
        for k in range(i + 1, num):
            if less(v[o + k], mv):
                mi, mv = k, v[o + k]
        v[o + i], v[o + mi] = v[o + mi], v[o + i]


def _median5(v, o, less):
    def sw(i, j):
        v[o + i], v[o + j] = v[o + j], v[o + i]
    if less(v[o + 1], v[o]):
        sw(1, 0)
    if less(v[o + 4], v[o + 3]):
        sw(4, 3)
    if less(v[o + 3], v[o]):
        sw(3, 0)
    if less(v[o + 4], v[o + 1]):
        sw(4, 1)
    if less(v[o + 2], v[o + 1]):
        sw(2, 1)
    if less(v[o + 3], v[o + 2]):
        return 1 if less(v[o + 3], v[o + 1]) else 3
    return 2


def _median_of_median5(v, o, num, less, inexact):
    nmed = num // 5
    for i in range(nmed):
        sub = 5 * i
        m = _median5(v, o + sub, less)
        v[o + sub + m], v[o + i] = v[o + i], v[o + sub + m]
    if nmed > 2:
        _introselect(v, o, nmed, nmed // 2, None, less, inexact)
    return nmed // 2


def _introselect(v, o, num, kth, pivots, less, inexact):
    def sw(i, j):
        v[o + i], v[o + j] = v[o + j], v[o + i]
    low, high = 0, num - 1
    while pivots:
        if pivots[-1] > kth:
            high = pivots[-1] - 1
            break
        if pivots[-1] == kth:
            return
        low = pivots[-1] + 1
        pivots.pop()
    if kth - low < 3:
        _dumb_select(v, o + low, high - low + 1, kth - low, less)
        _store_pivot(kth, kth, pivots)
        return
    if inexact and kth == num - 1:
        mi, mv = low, v[o + low]
        for k in range(low + 1, num):
            if not less(v[o + k], mv):
                mi, mv = k, v[o + k]
        sw(kth, mi)
        return
    depth = (num.bit_length() - 1) * 2
    while low + 1 < high:
        ll, hh = low + 1, high
        if depth > 0 or hh - ll < 5:
            mid = low + (high - low) // 2
            if less(v[o + high], v[o + mid]):
                sw(high, mid)
            if less(v[o + high], v[o + low]):
                sw(high, low)
            if less(v[o + low], v[o + mid]):
                sw(low, mid)
            sw(mid, low + 1)
        else:
            mid = ll + _median_of_median5(v, o + ll, hh - ll, less, inexact)
            sw(mid, low)
            ll -= 1
            hh += 1
        depth -= 1
        pivot = v[o + low]
        while True:
            ll += 1
            while less(v[o + ll], pivot):
                ll += 1
            hh -= 1
            while less(pivot, v[o + hh]):
                hh -= 1
            if hh < ll:
                break
            sw(ll, hh)
        sw(low, hh)
        if hh != kth:
            _store_pivot(hh, kth, pivots)
        if hh >= kth:
            high = hh - 1
        if hh <= kth:
            low = ll
    if high == low + 1 and less(v[o + high], v[o + low]):
        sw(high, low)
    _store_pivot(kth, kth, pivots)


def _partition(a, kth):
    """np.partition(a, kth, axis=-1) as NumPy's, for a non-empty a"""
    n = a.shape[-1]
    ks = []
    for k in kth:
        k = int(k)
        if k < 0:
            k += n
        if k < 0 or k >= n:
            raise ValueError("kth(=%d) out of bounds (%d)" % (k, n))
        ks.append(k)
    ks.sort()
    less, inexact = _part_less(a.dtype.kind), a.dtype.kind in "fc"
    rows = a.reshape(int(np.prod(a.shape[:-1])), n).tolist()
    for v in rows:
        pivots = []
        for k in ks:
            _introselect(v, 0, n, k, pivots, less, inexact)
    return np.array(rows, dtype=a.dtype).reshape(a.shape)


def _trim_mean(a, proportiontocut):
    """SciPy's trim_mean(a, proportiontocut, axis=-1) for a non-empty a"""
    nobs = a.shape[-1]
    lowercut = int(proportiontocut * nobs)
    uppercut = nobs - lowercut
    if lowercut > uppercut:
        raise ValueError("Proportion too big.")
    trimmed = _k_order(_partition(a, (lowercut, uppercut - 1)), a)[..., lowercut:uppercut]
    dt = np.result_type(trimmed, 1.0)
    if trimmed.dtype != dt:
        trimmed = _k_order(trimmed.astype(dt), trimmed)
    return np.mean(trimmed, axis=-1)


def _k_order(arr, ref):
    """arr's values laid out in memory as NumPy lays out a ufunc's output for the input ref (order 'K': its axes by
    stride, as NumPy's iterator orders them, npyiter_find_best_axis_ordering): a reduction along an axis that isn't
    the innermost then sums in NumPy's order, not pairwise along it"""
    nd = ref.ndim
    if nd < 2:
        return arr
    st_ = [0 if ref.shape[a] == 1 else abs(ref.strides[a]) for a in range(nd)]
    perm = list(range(nd))[::-1]
    for i0 in range(1, nd):
        ipos, j0 = i0, perm[i0]
        for i1 in range(i0 - 1, -1, -1):
            s0, s1 = st_[j0], st_[perm[i1]]
            if s0 != 0 and s1 != 0:
                if s1 <= s0:
                    break
                ipos = i1
        if ipos != i0:
            perm[ipos + 1:i0 + 1] = perm[ipos:i0]
            perm[ipos] = j0
    order = perm[::-1]
    if order == list(range(nd)):
        return arr
    inv = [order.index(a) for a in range(nd)]
    return np.transpose(np.ascontiguousarray(np.transpose(arr, order)), inv)


def _center_func(center, proportiontocut):
    if center == "median":
        return lambda x: np.median(x, axis=-1, keepdims=True)
    if center == "mean":
        return lambda x: np.mean(x, axis=-1, keepdims=True)
    return lambda x: np.asarray(_trim_mean(x, proportiontocut))[..., np.newaxis]


def _fdtrc(dfn, dfd, x):
    """scipy.special.fdtrc (Boost's F upper tail): NaN outside its domain, 0 at x = inf; in x's precision"""
    import scipy.stats as st
    x = np.asarray(x)
    n, d = float(dfn), float(dfd)
    xf = x.astype(np.float64)
    out = np.full(xf.shape, np.nan)
    if n > 0 and d > 0:
        out[xf == _INF] = 0.0
        fin = (xf >= 0) & (xf < _INF)
        if np.any(fin):
            out[fin] = st.f.sf(xf[fin], n, d)
    out = out.astype(np.float32 if x.dtype == np.float32 else np.float64)
    return out[()] if out.ndim == 0 else out


def _chdtrc(df, x):
    """scipy.special.chdtrc: Q(df/2, x/2), NaN for x < 0; in the arguments' precision (float32 for float32's)"""
    if np.asarray(df).dtype.kind == "c" or np.asarray(x).dtype.kind == "c":
        raise TypeError("ufunc 'chdtrc' not supported for the input types, and the inputs could not be safely "
                        "coerced to any supported types according to the casting rule ''safe''")
    x = np.asarray(x)
    xf = x.astype(np.float64)
    out = np.full(xf.shape, np.nan)
    ok = xf >= 0
    if np.any(ok):
        out[ok] = _sc.gammaincc(float(df) / 2.0, xf[ok] / 2.0)
    f32 = np.result_type(np.asarray(df).dtype, x.dtype) == np.float32
    out = out.astype(np.float32 if f32 else np.float64)
    return out[()] if out.ndim == 0 else out


def _levene(*samples, center="median", proportiontocut=0.05, axis=-1):
    if center not in ("mean", "median", "trimmed"):
        raise ValueError("center must be 'mean', 'median' or 'trimmed'.")
    k = len(samples)
    if k < 2:
        raise ValueError("Must provide at least two samples.")
    func = _center_func(center, proportiontocut)
    Nis = [s.shape[-1] for s in samples]
    Ycis = [func(s) for s in samples]
    Ntot = sum(Nis)
    Zijs = [_k_order(np.abs(s - Yc), s) for s, Yc in zip(samples, Ycis)]
    Zbaris = [np.mean(Z, axis=-1, keepdims=True) for Z in Zijs]
    Zbar = sum(Ni * Zbari for Ni, Zbari in zip(Nis, Zbaris)) / Ntot
    dfd = Ntot - k
    numer = dfd * sum(Ni * (Zbari - Zbar) ** 2 for Ni, Zbari in zip(Nis, Zbaris))
    dfn = k - 1.0
    denom = dfn * sum(np.sum(_k_order((Z - Zbari) ** 2, Z), axis=-1, keepdims=True) for Z, Zbari in zip(Zijs, Zbaris))
    W = numer / denom
    W = np.squeeze(W, axis=-1)
    pval = _fdtrc(np.asarray(dfn, dtype=W.dtype), np.asarray(dfd, dtype=W.dtype), W)
    W = W[()] if W.ndim == 0 else W
    return W, pval


def levene(*samples, center="median", proportiontocut=0.05, axis=0, nan_policy="propagate", keepdims=False):
    """Levene's test for equal variances (center 'median': Brown and Forsythe's, 'mean': Levene's, 'trimmed'), as
    SciPy's: W = (N - k)/(k - 1) sum n_i (Z_i. - Z..)^2 / sum sum (Z_ij - Z_i.)^2, Z_ij = |Y_ij - center_i|, in the
    samples' dtype; the p-value F's upper tail on (k - 1, N - k); along axis (an int, a tuple or None), one test a
    slice"""
    return _axis_nan_policy(_levene, LeveneResult, samples, {"center": center, "proportiontocut": proportiontocut},
                            axis, nan_policy, keepdims)


def _bartlett(*samples, axis=-1):
    k = len(samples)
    if k < 2:
        raise ValueError("Must enter at least two input sample vectors.")
    Ni = [np.broadcast_to(np.asarray(s.shape[-1], dtype=s.dtype), samples[0].shape[:-1])[np.newaxis, ...]
          for s in samples]
    ssq = [np.asarray(np.var(s, ddof=1, axis=-1))[np.newaxis, ...] for s in samples]
    Ni = np.concatenate(Ni, axis=0)
    Ni[Ni == 0] = np.nan
    ssq = np.concatenate(ssq, axis=0)
    dtype = Ni.dtype
    Ntot = np.sum(Ni, axis=0)
    spsq = np.sum((Ni - 1) * ssq, axis=0, dtype=dtype) / (Ntot - k)
    numer = (Ntot - k) * np.log(spsq) - np.sum((Ni - 1) * np.log(ssq), axis=0, dtype=dtype)
    denom = 1 + 1 / (3 * (k - 1)) * ((np.sum(1 / (Ni - 1), axis=0)) - 1 / (Ntot - k))
    T = numer / denom
    pvalue = _chdtrc(np.asarray(k - 1, dtype=dtype), T)
    T = np.clip(T, 0.0, _INF)
    T = T[()] if T.ndim == 0 else T
    return T, pvalue


def bartlett(*samples, axis=0, nan_policy="propagate", keepdims=False):
    """Bartlett's test for equal variances, as SciPy's: T = ((N - k) log s_p^2 - sum (n_i - 1) log s_i^2) / (1 +
    (sum 1/(n_i - 1) - 1/(N - k))/(3 (k - 1))), the p-value chi-squared's upper tail on k - 1 degrees of freedom;
    along axis (an int, a tuple or None), one test a slice"""
    return _axis_nan_policy(_bartlett, BartlettResult, samples, {}, axis, nan_policy, keepdims)


def _fligner(*samples, center="median", proportiontocut=0.05, axis=-1):
    if center not in ("mean", "median", "trimmed"):
        raise ValueError("center must be 'mean', 'median' or 'trimmed'.")
    k = len(samples)
    if k < 2:
        raise ValueError("Must provide at least two samples.")
    dtype = np.result_type(*samples, 1.0)
    samples = [s.astype(dtype) for s in samples]
    for s in samples:
        if s.size == 0:
            nan = np.full((), np.nan, dtype=dtype)[()]
            return nan, nan
    func = _center_func(center, proportiontocut)
    lengths = [s.shape[-1] for s in samples]
    ni = lengths
    N = sum(ni)
    Xibar = [func(s) for s in samples]
    Xij_Xibar = np.concatenate([np.abs(s - Xb) for s, Xb in zip(samples, Xibar)], axis=-1)
    ranks = rankdata(Xij_Xibar, method="average", axis=-1)
    if Xij_Xibar.dtype == np.float32:
        ranks = ranks.astype(np.float32)
    a_Ni = _sc.ndtri(ranks / (2 * (N + 1.0)) + 0.5)
    splits = [0]
    for n_ in lengths:
        splits.append(splits[-1] + n_)
    Ai = [a_Ni[..., i:j] for i, j in zip(splits[:-1], splits[1:])]
    Aibar = [np.mean(A, axis=-1) for A in Ai]
    abar = np.mean(a_Ni, axis=-1)
    V2 = np.var(a_Ni, axis=-1, ddof=1)
    statistic = sum(n_ * (Ab - abar) ** 2 for n_, Ab in zip(ni, Aibar)) / V2
    pval = _chdtrc(np.asarray(k - 1, dtype=dtype), statistic)
    return statistic, pval


def fligner(*samples, center="median", proportiontocut=0.05, axis=0, nan_policy="propagate", keepdims=False):
    """the Fligner-Killeen test for equal variances, as SciPy's: the normal scores of the ranks of |x_ij - center_i|
    over all samples, the statistic sum n_i (mean_i - mean)^2 / their variance, the p-value chi-squared's upper tail on
    k - 1 degrees of freedom; along axis (an int, a tuple or None), one test a slice"""
    return _axis_nan_policy(_fligner, FlignerResult, samples, {"center": center, "proportiontocut": proportiontocut},
                            axis, nan_policy, keepdims)


# ------------------------------------------------------------------ Fisher's exact test

# (the hypergeometric distribution's pmf, cdf and sf as SciPy's, which are Boost's: boost/math/distributions/detail/
# hypergeometric_pdf.hpp and hypergeometric_cdf.hpp (Boost Software License 1.0, see NOTICE.md), step for step: the
# pmf a ratio of factorials for a population of at most 170, of prime powers up to 104723; the cdf and sf the pmf
# summed by its recurrence.  Larger populations take Boost's Lanczos path, which Sagebrush lacks)

_HG_PRIMES = []


def _hg_primes():
    if not _HG_PRIMES:
        m = 104730
        sieve = bytearray([1]) * m
        sieve[0] = sieve[1] = 0
        for i in range(2, int(m ** 0.5) + 1):
            if sieve[i]:
                sieve[i * i::i] = bytearray(len(range(i * i, m, i)))
        _HG_PRIMES.extend(i for i in range(m) if sieve[i])
    return _HG_PRIMES


def _hg_int_power(x, ex):
    if ex < 0:
        return 1.0 / _hg_int_power(x, -ex)
    if ex == 0:
        return 1.0
    if ex == 1:
        return x
    if ex == 2:
        return x * x
    if ex == 3:
        return x * x * x
    if ex <= 8:
        # (boost::math::pow<ex>: by squaring, an odd power's base first)
        def pw(e):
            if e == 1:
                return x
            h = pw(e // 2)
            return x * h * h if e % 2 else h * h
        return pw(ex)
    return float(int(x) ** ex)


_DBL_MAX = 1.7976931348623157e308
_DBL_MIN = 2.2250738585072014e-308


def _hg_pdf(x, r, n, N):
    if N <= 170:
        f = _math.factorial
        result = float(f(n))
        num = [float(f(r)), float(f(N - n)), float(f(N - r))]
        den = [float(f(N)), float(f(x)), float(f(n - x)), float(f(r - x)), float(f(N - n - r + x))]
        i = j = 0
        while i < 3 or j < 5:
            while j < 5 and (result >= 1 or i >= 3):
                result /= den[j]
                j += 1
            while i < 3 and (result <= 1 or j >= 5):
                result *= num[i]
                i += 1
    elif N <= 104723:
        chain = [1.0]
        for p in _hg_primes():
            if p > N:
                break
            base, pp = p, 0
            while base <= N:
                pp += n // base + r // base + (N - n) // base + (N - r) // base
                pp -= N // base + x // base + (n - x) // base + (r - x) // base + (N - n - r + x) // base
                base *= p
            if pp:
                P = _hg_int_power(float(p), pp)
                if (P > 1 and _DBL_MAX / P < chain[-1]) or (P < 1 and _DBL_MIN / P > chain[-1]):
                    chain.append(P)
                    continue
                chain[-1] *= P
        lst = chain[::-1]
        m = len(lst)

        def nxt(k, big):
            while k < m and (lst[k] >= 1) != big:
                k += 1
            return k
        i, j = nxt(0, True), nxt(0, False)
        result = 1.0
        while i < m or j < m:
            while i < m and (result <= 1 or j >= m):
                result *= lst[i]
                i = nxt(i + 1, True)
            while j < m and (result >= 1 or i >= m):
                result *= lst[j]
                j = nxt(j + 1, False)
    else:
        raise NotImplementedError("scipy.stats.fisher_exact: a table of more than 104723 observations (Boost's "
                                  "Lanczos path for the hypergeometric pmf) is not supported in Sagebrush")
    return min(max(result, 0.0), 1.0)


def _hg_cdf(x, r, n, N, invert):
    result = 0.0
    mode = _math.floor(float(r + 1) * float(n + 1) / float(N + 2))
    if x < mode:
        result = _hg_pdf(x, r, n, N)
        diff = result
        lower = max(0, n + r - N)
        while diff > (1.0 if invert else result) * _EPS:
            diff = float(x) * float((N + x) - n - r) * diff / (float(1 + n - x) * float(1 + r - x))
            result += diff
            if x == lower:
                break
            x -= 1
    else:
        invert = not invert
        upper = min(r, n)
        if x != upper:
            x += 1
            result = _hg_pdf(x, r, n, N)
            diff = result
            while x <= upper and diff > (1.0 if invert else result) * _EPS:
                diff = float(n - x) * float(r - x) * diff / (float(x + 1) * float((N + x + 1) - n - r))
                result += diff
                x += 1
    if invert:
        result = 1 - result
    return min(max(result, 0.0), 1.0)


# (scipy.stats.hypergeom(M, n, N)'s pmf, cdf and sf at an integer k, rv_discrete's support handling included: Boost's
# defective r = n, sample count N, total M)
def _hg_support(M, n, N):
    return max(N - (M - n), 0), min(n, N)


def _hypergeom_pmf(k, M, n, N):
    a, b = _hg_support(M, n, N)
    return np.float64(_hg_pdf(k, n, N, M) if a <= k <= b else 0.0)


def _hypergeom_cdf(k, M, n, N):
    a, b = _hg_support(M, n, N)
    if k >= b:
        return np.float64(1.0)
    return np.float64(_hg_cdf(k, n, N, M, False) if k >= a else 0.0)


def _hypergeom_sf(k, M, n, N):
    a, b = _hg_support(M, n, N)
    if k < a:
        return np.float64(1.0)
    return np.float64(_hg_cdf(k, n, N, M, True) if k < b else 0.0)


def _fisher_binary_search(a, d, lo, hi):
    # (SciPy's _binary_search_for_binom_tst)
    while lo < hi:
        mid = lo + (hi - lo) // 2
        midval = a(mid)
        if midval < d:
            lo = mid + 1
        elif midval > d:
            hi = mid - 1
        else:
            lo = hi = mid
    return lo if a(lo) <= d else lo - 1


def fisher_exact(table, alternative=None, *, method=None):
    """Fisher's exact test on a 2x2 contingency table, as SciPy's: the statistic the sample odds ratio (c00 c11)/(c10
    c01), the p-value the hypergeometric probability of a table at least as extreme ('two-sided', 'less' or
    'greater').  An r x c table's permutation or Monte Carlo p-value is not supported in Sagebrush"""
    c = np.asarray(table, dtype=np.int64)
    if not c.ndim == 2:
        raise ValueError("The input `table` must have two dimensions.")
    if np.any(c < 0):
        raise ValueError("All values in `table` must be nonnegative.")
    if not c.shape == (2, 2) or method is not None:
        if alternative is not None:
            raise ValueError("`alternative` must be the default (None) unless `table` has shape `(2, 2)` and "
                             "`method is None`.")
        if c.size == 0:
            raise ValueError("`table` must have at least one row and one column.")
        if c.shape[0] == 1 or c.shape[1] == 1 or np.all(c == 0):
            return SignificanceResult(1.0, 1.0)
        raise NotImplementedError("scipy.stats.fisher_exact: an r x c table, or a method (its permutation or Monte "
                                  "Carlo p-value), is not supported in Sagebrush")
    alternative = "two-sided" if alternative is None else alternative
    if bool(np.any(c.sum(axis=0) == 0)) or bool(np.any(c.sum(axis=1) == 0)):
        return SignificanceResult(np.nan, 1.0)
    c00, c01, c10, c11 = (int(v) for v in c.ravel().tolist())
    if c10 > 0 and c01 > 0:
        oddsratio = np.int64(c00) * np.int64(c11) / (np.int64(c10) * np.int64(c01))
    else:
        oddsratio = np.inf
    n1 = c00 + c01
    n2 = c10 + c11
    n = c00 + c10
    M = n1 + n2

    def pmf(x):
        return _hypergeom_pmf(x, M, n1, n)

    if alternative == "less":
        pvalue = _hypergeom_cdf(c00, M, n1, n)
    elif alternative == "greater":
        pvalue = _hypergeom_cdf(c01, M, n1, c01 + c11)
    elif alternative == "two-sided":
        mode = int(float((n + 1) * (n1 + 1)) / float(n1 + n2 + 2))
        pexact = pmf(c00)
        pmode = pmf(mode)
        epsilon = 1e-14
        gamma = 1 + epsilon
        if np.abs(pexact - pmode) / np.maximum(pexact, pmode) <= epsilon:
            return SignificanceResult(oddsratio, 1.0)
        elif c00 < mode:
            plower = _hypergeom_cdf(c00, M, n1, n)
            if pmf(n) > pexact * gamma:
                return SignificanceResult(oddsratio, plower)
            guess = _fisher_binary_search(lambda x: -pmf(x), -pexact * gamma, mode, n)
            pvalue = plower + _hypergeom_sf(guess, M, n1, n)
        else:
            pupper = _hypergeom_sf(c00 - 1, M, n1, n)
            if pmf(0) > pexact * gamma:
                return SignificanceResult(oddsratio, pupper)
            guess = _fisher_binary_search(pmf, pexact * gamma, 0, mode)
            pvalue = pupper + _hypergeom_cdf(guess, M, n1, n)
    else:
        raise ValueError("`alternative` should be one of {'two-sided', 'less', 'greater'}")
    pvalue = min(pvalue, 1.0)
    return SignificanceResult(oddsratio, pvalue)


def jarque_bera(x, *, axis=None, nan_policy="propagate", keepdims=False):
    """the Jarque-Bera statistic n/6 (S^2 + K^2/4) (the biased skewness and excess kurtosis) and its p-value,
    chi-squared's upper tail on 2 degrees of freedom, as SciPy's"""
    import scipy.stats as st
    if keepdims:
        raise NotImplementedError("scipy.stats.jarque_bera: keepdims=True is not supported in Sagebrush")
    arr = np.asarray(x, dtype=float)
    arr = arr.reshape(-1) if axis is None else arr
    if axis is not None and arr.ndim > 1:
        raise NotImplementedError("scipy.stats.jarque_bera: an axis of a 2-d array is not supported in Sagebrush")
    r = _rows(arr.reshape(-1), (), nan_policy)[0]
    if r.size == 0:
        raise ValueError("At least one observation is required.")
    n, mean, m2, m3, m4 = _moments(r)
    s = m3 / m2 ** 1.5 if m2 > 0 else _NAN
    kk = m4 / (m2 * m2) - 3 if m2 > 0 else _NAN
    jb = n / 6.0 * (s * s + kk * kk / 4.0)
    return SignificanceResult(np.float64(jb), np.float64(st.chi2.sf(jb, 2)))


def describe(a, axis=0, ddof=1, bias=True, nan_policy="propagate"):
    """(nobs, (min, max), mean, variance (ddof), skewness, kurtosis (Fisher's)), as SciPy's"""
    _check_nan_policy(nan_policy)
    x = np.asarray(a, dtype=float)
    nan = bool(np.any(x != x))
    if nan and nan_policy == "raise":
        raise ValueError("The input contains nan values")
    nd = max(x.ndim, 1)
    if axis is not None and not -nd <= axis < nd:
        # (SciPy's errors for an axis out of range: NumPy's AxisError on its masked path, else NumPy's IndexError
        # indexing the shape)
        if nan and nan_policy == "omit":
            raise AxisError("axis %d is out of bounds for array of dimension %d" % (axis, nd))
        raise IndexError("index %d is out of bounds for axis 0 with size %d" % (axis, nd))
    arr, shape = _array(x, axis)
    if nan and nan_policy == "omit":
        return _describe_masked(arr, shape, ddof, bias)
    rows = _rows(arr, shape, nan_policy)
    if any(r.size == 0 for r in rows):
        raise ValueError("The input must not be empty.")
    n = np.int64(rows[0].size)
    mins = _out([float(np.min(r)) for r in rows], shape)
    maxs = _out([float(np.max(r)) for r in rows], shape)
    means = _out([float(np.mean(r)) for r in rows], shape)
    vars_ = _out([_var(r, ddof) for r in rows], shape)
    sk = skew(arr.reshape(-1) if axis is None else np.moveaxis(arr, -1, 0), axis=0, bias=bias, nan_policy=nan_policy)
    ku = kurtosis(arr.reshape(-1) if axis is None else np.moveaxis(arr, -1, 0), axis=0, bias=bias, nan_policy=nan_policy)
    return DescribeResult(n, (mins, maxs), means, vars_, sk, ku)


def _var(r, ddof):
    """SciPy's describe variance: the second central moment times n / (n - ddof), so a ddof of n is inf (nan
    for a constant slice) and a larger ddof is negative (-0.0 for a constant slice)"""
    m2 = float(np.mean((r - np.mean(r)) ** 2))
    if ddof == 0:
        return m2
    n = r.size
    return m2 * (n / (n - ddof) if n != ddof else _INF)


def _describe_masked(arr, shape, ddof, bias):
    """describe of a sample with NaNs under nan_policy='omit', as SciPy's: scipy.stats.mstats.describe of the
    NaNs masked. Each slice has its own count. A constant slice (m2 at most (1e-15 mean)^2, NumPy's resolution)
    has skewness 0 and kurtosis -3, corrected (bias=False) only where it isn't constant and n > 2 (skewness) or
    n > 3 (kurtosis). What SciPy masks (a slice with no values; a variance of count <= ddof) is nan here: Sagebrush
    has no masked arrays. A scalar result (a 1-d sample, or axis=None) is masked only where count - ddof is 0, as
    numpy.ma's: below it, the sum of squares divided by count - ddof."""
    nobs, mins, maxs, means, vars_, sks, kus = [], [], [], [], [], [], []
    for r in _rows(arr, shape, "omit"):
        n = r.size
        nobs.append(n)
        if n == 0:
            for out in (mins, maxs, means, vars_, sks, kus):
                out.append(_NAN)
            continue
        mins.append(float(np.min(r)))
        maxs.append(float(np.max(r)))
        _, mean, m2, m3, m4 = _moments(r)
        means.append(mean)
        if n - ddof > 0:
            vars_.append(float(np.var(r, ddof=ddof)))
        elif shape == () and n - ddof < 0:
            # (a scalar result, as numpy.ma's: masked only where count - ddof is 0; below it, the sum of squares
            # divided by count - ddof, a negative number (-0.0 for a single value))
            d = r - mean
            vars_.append(float(np.sum(d * d)) / (n - ddof))
        else:
            vars_.append(_NAN)
        if m2 <= (1e-15 * mean) ** 2:
            sks.append(0.0)
            kus.append(-3.0)
            continue
        sk = m3 / m2 ** 1.5
        ku = m4 / m2 ** 2.0
        if not bias and n > 2:
            sk = _math.sqrt((n - 1.0) * n) / (n - 2.0) * m3 / m2 ** 1.5
        if not bias and n > 3:
            ku = 1.0 / (n - 2) / (n - 3) * ((n * n - 1.0) * m4 / m2 ** 2.0 - 3 * (n - 1) ** 2.0) + 3.0
        sks.append(sk)
        kus.append(ku - 3)
    n_out = np.array(nobs, dtype=np.int64).reshape(shape)
    return DescribeResult(n_out[()] if n_out.ndim == 0 else n_out, (_out(mins, shape), _out(maxs, shape)),
                          _out(means, shape), _out(vars_, shape), _out(sks, shape), _out(kus, shape))


def zscore(a, axis=0, ddof=0, nan_policy="propagate"):
    """(a - mean) / std (ddof), along axis, as SciPy's"""
    _check_nan_policy(nan_policy)
    arr = np.asarray(a, dtype=float)
    if np.any(arr != arr) and nan_policy == "raise":
        raise ValueError("The input contains nan values")
    if nan_policy == "omit":
        mn = np.nanmean(arr, axis=axis, keepdims=True)
        sd = np.nanstd(arr, axis=axis, ddof=ddof, keepdims=True)
    else:
        mn = np.mean(arr, axis=axis, keepdims=True)
        sd = np.std(arr, axis=axis, ddof=ddof, keepdims=True)
        # (no degrees of freedom left (count <= ddof): SciPy's std is nan, not NumPy's inf)
        if (arr.size if axis is None else arr.shape[axis]) - ddof <= 0:
            sd = np.full_like(sd, _NAN)
    with np.errstate(divide="ignore", invalid="ignore"):
        return (arr - mn) / sd


# ------------------------------------------------------------------ bootstrap

class BootstrapResult:
    """SciPy's BootstrapResult: confidence_interval (low, high), bootstrap_distribution (the statistic of each
    resample, along the last axis) and standard_error (that distribution's standard deviation, ddof 1)"""

    def __init__(self, confidence_interval, bootstrap_distribution, standard_error):
        self.confidence_interval = confidence_interval
        self.bootstrap_distribution = bootstrap_distribution
        self.standard_error = standard_error

    def __repr__(self):
        return "BootstrapResult(confidence_interval=%r, bootstrap_distribution=%r, standard_error=%r)" % (
            self.confidence_interval, self.bootstrap_distribution, self.standard_error)


# (NumPy's numpy.exceptions.AxisError, a ValueError and an IndexError, which SciPy raises for an axis a sample lacks)
AxisError = np.exceptions.AxisError


class DegenerateDataWarning(RuntimeWarning):
    """SciPy's warning for data a method can't use (scipy.stats.DegenerateDataWarning)"""


def _vectorized(statistic):
    """an n-sample statistic made to take axis=: applied to each 1-d slice along the axis, as SciPy's
    _vectorize_statistic (the samples concatenated, split again for each call)"""
    def stat_nd(*data, axis=0):
        lengths = [s.shape[axis] for s in data]
        cuts = np.cumsum(lengths)[:-1].tolist()
        z = np.concatenate([np.moveaxis(s, axis, -1) for s in data], axis=-1)
        flat = z.reshape(-1, z.shape[-1])
        out = []
        for row in flat:
            parts = [row[a:b] for a, b in zip([0] + cuts, cuts + [row.shape[0]])]
            out.append(statistic(*parts))
        res = np.array(out, dtype=float).reshape(z.shape[:-1])
        return res[()] if res.ndim == 0 else res
    return stat_nd


def _quantile7(sorted_rows, p):
    """SciPy's stats.quantile, method "linear" (Hyndman and Fan's 7), of rows sorted ascending, at p: the
    position j + g = p n + 1 - p, between the j-th and the next (1-based), as SciPy computes it"""
    n = sorted_rows.shape[-1]
    jg = p * n + (1 - p)
    jp1 = _math.floor(jg)
    j = jp1 - 1
    g = jg % 1
    if j < 0:
        g = 0.0
    j = min(max(j, 0), n - 1)
    jp1 = min(max(jp1, 0), n - 1)
    return (1 - g) * sorted_rows[..., j] + g * sorted_rows[..., jp1]


def bootstrap(data, statistic, *, n_resamples=9999, batch=None, vectorized=None, paired=False, axis=0,
              confidence_level=0.95, alternative="two-sided", method="BCa", bootstrap_result=None, rng=None,
              random_state=None):
    """A two-sided (or one-sided) bootstrap confidence interval of a statistic of one or more samples, as SciPy
    1.18's bootstrap: n_resamples resamples drawn as SciPy draws them (rng: a Generator or a seed for
    default_rng; random_state: SciPy's older argument, a seed for a RandomState), so a seed gives SciPy's
    resamples; the percentile, basic or BCa (bias-corrected and accelerated, by the jackknife) interval."""
    import inspect
    import warnings
    if random_state is not None and rng is not None:
        raise TypeError("bootstrap() got an unexpected keyword argument 'random_state'")
    if vectorized not in (True, False, None):
        raise ValueError("`vectorized` must be `True`, `False`, or `None`.")
    if vectorized is None:
        try:
            vectorized = "axis" in inspect.signature(statistic).parameters
        except (TypeError, ValueError):
            vectorized = False
    if not vectorized:
        statistic = _vectorized(statistic)
    axis_int = int(axis)
    if axis != axis_int:
        raise ValueError("`axis` must be an integer.")
    try:
        n_samples = len(data)
    except TypeError:
        raise ValueError("`data` must be a sequence of samples.") from None
    if n_samples == 0:
        raise ValueError("`data` must contain at least one sample.")
    samples = [np.asarray(s) for s in data]
    for s in samples:
        if not -s.ndim <= axis_int < s.ndim:
            # (SciPy's: NumPy's AxisError, from a sample without that axis, a number among them, as when an
            #  array is passed where a tuple of samples belongs)
            raise AxisError("`axis` is out of bounds for array of dimension %d" % s.ndim)
    if any(s.dtype.kind not in "biuf" for s in samples):
        samples = [np.asarray(s, dtype=float) for s in samples]
    # (broadcast all but the axis, as SciPy's _broadcast_arrays with axis)
    nd = max(s.ndim for s in samples)
    samples = [s.reshape((1,) * (nd - s.ndim) + s.shape) for s in samples]
    ax = axis_int % nd if nd else 0
    other = [tuple(d for i, d in enumerate(s.shape) if i != ax) for s in samples]
    common = np.broadcast_shapes(*other)
    out = []
    for s in samples:
        moved = np.moveaxis(s, ax, -1)
        out.append(np.broadcast_to(moved, common + (moved.shape[-1],)))
    data_iv = []
    for s in out:
        if s.shape[-1] <= 1:
            raise ValueError("each sample in `data` must contain two or more observations along `axis`.")
        data_iv.append(np.array(s))
    if paired not in (True, False):
        raise ValueError("`paired` must be `True` or `False`.")
    if paired:
        n = data_iv[0].shape[-1]
        for s in data_iv[1:]:
            if s.shape[-1] != n:
                raise ValueError("When `paired is True`, all samples must have the same length along `axis`")
        unpaired, originals = statistic, data_iv

        def statistic(i, axis=-1):
            return unpaired(*[s[..., i] for s in originals], axis=axis)
        data_iv = [np.arange(n)]
    cl = float(confidence_level)
    alternative = alternative.lower()
    if alternative not in ("two-sided", "less", "greater"):
        # (SciPy's message prints a set, in an order that varies from run to run; here, its source's order)
        raise ValueError("`alternative` must be one of {'two-sided', 'less', 'greater'}")
    n_res = int(n_resamples)
    if n_resamples != n_res or n_res < 0:
        raise ValueError("`n_resamples` must be a non-negative integer.")
    if batch is not None:
        b = int(batch)
        if batch != b or b <= 0:
            raise ValueError("`batch` must be a positive integer or None.")
        batch = b
    method = method.lower()
    if method not in ("percentile", "basic", "bca"):
        raise ValueError("`method` must be in {'percentile', 'basic', 'bca'}")
    if bootstrap_result is not None and not hasattr(bootstrap_result, "bootstrap_distribution"):
        raise ValueError("`bootstrap_result` must have attribute `bootstrap_distribution'")
    if (bootstrap_result is None or not np.asarray(bootstrap_result.bootstrap_distribution).size) and n_res == 0:
        raise ValueError("Either `bootstrap_result.bootstrap_distribution.size` or `n_resamples` must be positive.")
    if rng is not None:
        g = rng if isinstance(rng, np.random.Generator) else np.random.default_rng(rng)
    else:
        from scipy.stats import _random_state
        g = _random_state(random_state)
    draw = g.integers if isinstance(g, np.random.Generator) else g.randint
    # the resamples, batch by batch, each sample's in turn (SciPy's order of draws)
    parts = [] if bootstrap_result is None else [np.asarray(bootstrap_result.bootstrap_distribution, dtype=float)]
    step = batch or n_res or 1
    for k in range(0, n_res, step):
        m = min(step, n_res - k)
        res = []
        for s in data_iv:
            n = s.shape[-1]
            i = draw(0, n, (m, n))
            res.append(s[..., i])
        parts.append(np.asarray(statistic(*res, axis=-1), dtype=float))
    theta_b = np.concatenate(parts, axis=-1)
    alpha = (1 - cl) / 2 if alternative == "two-sided" else (1 - cl)
    lead = theta_b.shape[:-1]
    if method == "bca":
        theta_hat = np.asarray(statistic(*data_iv, axis=-1), dtype=float)
        B = theta_b.shape[-1]
        th = theta_hat[..., None]
        pct = (np.count_nonzero(theta_b < th, axis=-1) + np.count_nonzero(theta_b <= th, axis=-1)) / (2 * B)
        z0 = _sc.ndtri(pct)
        nums, dens = 0.0, 0.0
        for j, s in enumerate(data_iv):
            n = s.shape[-1]
            jack = np.stack([np.delete(s, i, axis=-1) for i in range(n)], axis=-2)
            others = [x[..., None, :] for x in data_iv]
            others[j] = jack
            shapes = [x.shape[:-1] for x in others]
            full = np.broadcast_shapes(*shapes)
            args = [np.broadcast_to(x, full + (x.shape[-1],)) for x in others]
            theta_i = np.asarray(statistic(*args, axis=-1), dtype=float)
            nj = float(theta_i.shape[-1])
            dot = np.mean(theta_i, axis=-1, keepdims=True)
            U = (nj - 1) * (dot - theta_i)
            nums = nums + np.sum(U ** 3, axis=-1) / nj ** 3
            dens = dens + np.sum(U ** 2, axis=-1) / nj ** 2
        a_hat = 1 / 6 * nums / dens ** (3 / 2)
        z_alpha = float(_sc.ndtri(alpha))
        num1 = z0 + z_alpha
        lo_p = _sc.ndtr(z0 + num1 / (1 - a_hat * num1))
        num2 = z0 - z_alpha
        hi_p = _sc.ndtr(z0 + num2 / (1 - a_hat * num2))
    else:
        lo_p = np.full(lead, alpha)
        hi_p = np.full(lead, 1 - alpha)
    lo_p, hi_p = np.broadcast_to(np.asarray(lo_p, dtype=float), lead), np.broadcast_to(np.asarray(hi_p, dtype=float), lead)
    srt = np.sort(theta_b, axis=-1)
    flat, fl, fh = srt.reshape(-1, srt.shape[-1]), lo_p.reshape(-1).tolist(), hi_p.reshape(-1).tolist()
    nan = float("nan")

    def q(row, p):
        if p != p or not 0 <= p <= 1 or np.isnan(row).any():
            return nan
        return float(_quantile7(row, p))
    ci_l = np.array([q(r, p) for r, p in zip(flat, fl)], dtype=float).reshape(lead)
    ci_u = np.array([q(r, p) for r, p in zip(flat, fh)], dtype=float).reshape(lead)
    if np.isnan(ci_l).any() or np.isnan(ci_u).any():
        warnings.warn(DegenerateDataWarning("The BCa confidence interval cannot be calculated. This problem is known "
                                            "to occur when the distribution is degenerate or the statistic is np.min."),
                      stacklevel=2)
    if method == "basic":
        theta_hat = np.asarray(statistic(*data_iv, axis=-1), dtype=float)
        ci_l, ci_u = 2 * theta_hat - ci_u, 2 * theta_hat - ci_l
    if alternative == "less":
        ci_l = np.full_like(ci_l, -np.inf)
    elif alternative == "greater":
        ci_u = np.full_like(ci_u, np.inf)
    se = np.std(theta_b, ddof=1, axis=-1)

    def one(v):
        # (a 0-d result as a NumPy scalar, as SciPy's)
        return np.float64(float(np.asarray(v))) if np.ndim(v) == 0 else v
    return BootstrapResult(ConfidenceInterval(one(ci_l), one(ci_u)), theta_b, one(se))
