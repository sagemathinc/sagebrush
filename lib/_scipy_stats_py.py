"""scipy.stats' statistics functions for Sagebrush (scipy.stats imports this
module at the first call of one of them: its own library chunk in the
browser, mod-scipy-stats-py): skew, kurtosis, pearsonr, spearmanr, linregress,
rankdata, ttest_ind, levene, bartlett, fligner, fisher_exact (2x2 tables),
jarque_bera, describe, zscore, iqr, sem, kendalltau, tests of normality,
Kolmogorov-Smirnov tests and multiscale graph correlation, as SciPy 1.18's:
their arguments (axis, bias, fisher, nan_policy, alternative, equal_var,
center, ...), their result objects (tuples with named fields: PearsonRResult,
SignificanceResult, LinregressResult, TtestResult, LeveneResult,
BartlettResult, FlignerResult, DescribeResult) and their
values.  The formulas follow SciPy's scipy/stats/_stats_py.py and
_morestats.py (BSD 3-Clause, see NOTICE.md); the p-values come from
scipy.stats' distributions, each tail computed directly."""

import functools as _functools
import math as _math

import numpy as np

import scipy.special as _sc

_NAN = float("nan")
_INF = float("inf")
_EPS = 2.220446049250313e-16


# ------------------------------------------------------------------ results

def _tuple_bunch(typename, field_names, extra_field_names=()):
    """SciPy's _make_tuple_bunch (scipy/_lib/_bunch.py): a tuple of the named fields, read-only, with extra fields
    outside the tuple (in the instance's __dict__, with any other attribute set later, as spearmanr's correlation),
    _asdict(), and copy and pickle through __getnewargs_ex__ (the tuple and that __dict__)"""
    field_names = tuple(field_names)
    extra_field_names = tuple(extra_field_names)
    all_names = field_names + extra_field_names

    def __new__(_cls, *args, **extra_fields):
        vals = list(args)
        if len(vals) > len(field_names):
            raise TypeError("%s.__new__() takes %d positional arguments but %d were given"
                            % (typename, len(field_names) + 1, len(vals) + 1))
        for name in field_names[len(vals):]:
            if name not in extra_fields:
                raise TypeError("%s.__new__() missing 1 required positional argument: '%s'" % (typename, name))
            vals.append(extra_fields[name])
        return tuple.__new__(_cls, vals)

    def __init__(self, *args, **extra_fields):
        extra = {k: v for k, v in extra_fields.items() if k not in field_names}
        for key in self._extra_fields:
            if key not in extra:
                raise TypeError("missing keyword argument '%s'" % (key,))
        for key, val in extra.items():
            if key not in self._extra_fields:
                raise TypeError("unexpected keyword argument '%s'" % (key,))
            self.__dict__[key] = val

    def __setattr__(self, key, val):
        if key in field_names:
            raise AttributeError("can't set attribute %r of class %r" % (key, self.__class__.__name__))
        self.__dict__[key] = val

    def __repr__(self):
        d = self._asdict()
        return self.__class__.__name__ + "(" + ", ".join("%s=%r" % (k, d[k]) for k in all_names) + ")"

    def _asdict(self):
        out = dict(zip(self._fields, self))
        out.update(self.__dict__)
        return out

    def __getnewargs_ex__(self):
        return tuple(self), self.__dict__

    ns = {"__doc__": "%s(%s)" % (typename, ", ".join(all_names)), "_fields": field_names, "__new__": __new__,
          "__init__": __init__, "__repr__": __repr__, "__setattr__": __setattr__, "_asdict": _asdict,
          "_extra_fields": extra_field_names, "__getnewargs_ex__": __getnewargs_ex__, "_field_defaults": {},
          "_replace": None}
    for i, name in enumerate(field_names):
        ns[name] = property(lambda self, i=i: self[i])
    for name in extra_field_names:
        ns[name] = property(lambda self, name=name: self.__dict__[name])
    cls = type(typename, (tuple,), ns)
    cls.__module__ = __name__
    return cls


def _namedtuple(typename, fields):
    import collections
    return collections.namedtuple(typename, fields, module=__name__)


ConfidenceInterval = _namedtuple("ConfidenceInterval", ["low", "high"])
DescribeResult = _namedtuple("DescribeResult", ["nobs", "minmax", "mean", "variance", "skewness", "kurtosis"])
SignificanceResult = _tuple_bunch("SignificanceResult", ["statistic", "pvalue"])
PearsonRResultBase = _tuple_bunch("PearsonRResultBase", ["statistic", "pvalue"])


def _correlation_result(statistic, pvalue, correlation):
    # (SciPy's _pack_CorrelationResult: a SignificanceResult with the legacy correlation attribute, outside the tuple)
    res = SignificanceResult(statistic, pvalue)
    res.correlation = correlation
    return res


class PearsonRResult(PearsonRResultBase):
    """(statistic, pvalue), with confidence_interval(): SciPy's PearsonRResult"""

    def __init__(self, statistic, pvalue, alternative, n, x, y, axis):
        super().__init__(statistic, pvalue)
        self._alternative = alternative
        # (n as a scalar of the samples' type, and the samples themselves not kept: they serve only SciPy's
        # bootstrap interval, which Sagebrush refuses; so a result of scalars copies and pickles)
        self._n = _sq(n)
        self._x = None
        self._y = None
        self._axis = axis
        self.correlation = statistic

    def confidence_interval(self, confidence_level=0.95, method=None):
        """Fisher's transformation (method=None), as SciPy's _pearsonr_fisher_ci, in the statistic's dtype"""
        if method is not None:
            if type(method).__name__ == "BootstrapMethod":
                raise NotImplementedError("scipy.stats.PearsonRResult.confidence_interval: a BootstrapMethod is not "
                                          "supported in Sagebrush")
            raise ValueError("`method` must be an instance of `BootstrapMethod` or None.")
        return _pearsonr_fisher_ci(self.statistic, self._n, confidence_level, self._alternative)


def _pearsonr_fisher_ci(r, n, confidence_level, alternative):
    r = np.asarray(r)
    ones = np.ones_like(r)
    n = np.asarray(n, dtype=r.dtype)
    confidence_level = np.asarray(confidence_level, dtype=r.dtype)
    with np.errstate(divide="ignore", invalid="ignore"):
        zr = np.arctanh(r)
        se = np.sqrt(1 / (n - 3))
    # (ndtri in the statistic's type, as SciPy's float32 loop)
    if alternative == "two-sided":
        h = np.asarray(_sc.ndtri(0.5 + confidence_level / 2)).astype(r.dtype)
        rlo = np.tanh(zr - h * se)
        rhi = np.tanh(zr + h * se)
    elif alternative == "less":
        h = np.asarray(_sc.ndtri(confidence_level)).astype(r.dtype)
        rhi = np.tanh(zr + h * se)
        rlo = -ones
    else:
        h = np.asarray(_sc.ndtri(confidence_level)).astype(r.dtype)
        rlo = np.tanh(zr - h * se)
        rhi = ones
    mask = np.broadcast_to(n <= 3, np.shape(rlo))
    rlo = np.where(mask, np.asarray(-1, dtype=np.asarray(rlo).dtype), rlo)
    rhi = np.where(mask, np.asarray(1, dtype=np.asarray(rhi).dtype), rhi)
    rlo = _sq(rlo)
    rhi = _sq(rhi)
    return ConfidenceInterval(low=rlo, high=rhi)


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
        # (in the statistic's type: float32 for float32 samples)
        f = np.asarray(self[0]).dtype.type
        level = f(np.asarray(confidence_level).item())  # (an array of one level too)

        def q(p):
            return np.asarray(st.t.ppf(np.float64(p), np.asarray(df, dtype=float)), dtype=f)
        inf = np.asarray(_math.inf, dtype=f)
        if self._alternative == "less":
            q_lo, q_hi = -inf, q(level)
        elif self._alternative == "greater":
            q_lo, q_hi = q(1 - level), inf
        else:
            tail = (1 - level) / 2
            q_lo, q_hi = q(tail), q(1 - tail)
        shape = np.shape(self[0])
        with np.errstate(invalid="ignore", over="ignore"):
            # (n-d tests: both bounds arrays of the tests' shape, a one-sided interval's infinite end too)
            return ConfidenceInterval(*[_sq(np.asarray(np.broadcast_to(v, shape) * se + est, dtype=f)) for v in (q_lo, q_hi)])


# (SciPy's LeveneResult, BartlettResult and FlignerResult are named tuples: _asdict, _replace, _make)
LeveneResult = _namedtuple("LeveneResult", ["statistic", "pvalue"])


# ------------------------------------------------------------------ input handling

def _scalar_or(a):
    if isinstance(a, np.ndarray):
        return a[()] if a.ndim == 0 else a
    return np.float64(a) if isinstance(a, float) else a


def _array(a, axis):
    """a with the reduction axis last (axis=None: flattened), and the shape of the result"""
    a = np.asarray(a)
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


def _out(vals, shape, dtype=float):
    v = np.array(vals, dtype=dtype).reshape(shape)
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


def _sq(a):
    """a 0-d result as its scalar, as SciPy's a[()]"""
    a = np.asarray(a)
    return a[()] if a.ndim == 0 else a


def _promote_float(*arrays):
    """SciPy's xp_promote(..., force_floating=True): the arrays in their common type, an integer or boolean one
    as float64 (float32 stays float32)"""
    arrs = [np.asarray(a) for a in arrays]
    dt = np.result_type(*arrs, 1.0)
    # (astype keeps the array's layout, as NumPy's order='K')
    return [a if a.dtype == dt else _lay(a.astype(dt), a) for a in arrs]


def _sample(s):
    """a sample as an array. Integers beyond 2**53, which Sagebrush's int64 and uint64 arrays don't hold, as float64:
    what SciPy's statistics compute with. SciPy's functions take no object array (its errors come from the first
    operation that meets one, an AttributeError or a TypeError): a TypeError here"""
    if s is None:
        raise TypeError("a sample must be an array of numbers, not None")
    try:
        a = np.asarray(s)
    except NotImplementedError:
        if not _big_ints(s):
            raise
        a = np.asarray(_floats(s))
    return a


def _floats(s):
    return [_floats(v) for v in s] if isinstance(s, (list, tuple, range)) else float(int(s))


def _big_ints(s):
    """whether s is a (nested) sequence of integers that NumPy would hold in int64 or uint64 (or, of both kinds, in
    float64)"""
    if isinstance(s, (list, tuple, range)):
        return all(_big_ints(v) for v in s)
    return isinstance(s, (int, np.integer)) and -2 ** 63 <= int(s) < 2 ** 64


def _no_objects(a):
    if a.dtype.kind == "O":
        raise TypeError("a sample must be an array of numbers, not of objects (dtype object)")


def _parse_strings(samples):
    """the samples of a function that SciPy lets take strings: when one is of strings, SciPy promotes all of them to
    strings, then converts those to float64 (a float32 0.1 by way of '0.1'); None when none is"""
    arrs = [_sample(s) for s in samples]
    if not any(a.dtype.kind == "U" for a in arrs):
        return None
    out = []
    for a in arrs:
        _no_objects(a)
        # (a float64's shortest string gives it back; a number's string that isn't a float's is a ValueError)
        vals = [float(str(v)) for v in a.reshape(-1).tolist()] if a.dtype != np.float32 else \
            [float(str(v)) for v in a.reshape(-1)]
        out.append(np.array(vals, dtype=float).reshape(a.shape))
    return out


def _count(x, axis):
    # (SciPy's _count_nonmasked for NumPy arrays: the size of the reduced axes, a tuple's too)
    if axis is None:
        return x.size
    return int(np.prod(np.asarray(x.shape)[np.asarray(axis)]))


def _demean(a, mean, axis, precision_warning=True):
    """SciPy's _demean: a - mean (mean of a along axis, keepdims), warning of catastrophic cancellation"""
    import warnings
    a_zero_mean = _lay(a - mean, a)
    if a_zero_mean.size == 0 or not precision_warning:
        return a_zero_mean
    eps = np.finfo(mean.dtype).eps * 10
    with np.errstate(divide="ignore", invalid="ignore"):
        rel_diff = np.max(np.abs(a_zero_mean), axis=axis, keepdims=True) / np.abs(mean)
    n = _count(a, axis)
    with np.errstate(invalid="ignore"):
        precision_loss = np.any(np.asarray(rel_diff < eps) & np.asarray(n > 1))
    if precision_loss:
        warnings.warn("Precision loss occurred in moment calculation due to catastrophic cancellation. This occurs "
                      "when the data are nearly identical. Results may be unreliable.", RuntimeWarning, stacklevel=5)
    return a_zero_mean


def _moment(a, order, center):
    """SciPy's _moment along the last axis, about center (keepdims): mean((a - center)**order)"""
    if a.dtype.kind == "b":
        a = a.astype(float)  # (as the numbers 0 and 1; SciPy casts the order to bool, so that it is 1)
    a_zero_mean = _demean(a, center, -1)
    # (a square by a product: pow's number, sooner)
    power = a_zero_mean * a_zero_mean if order == 2 else a_zero_mean ** np.asarray(order, dtype=a.dtype)
    res = np.mean(_lay(power, a), axis=-1, keepdims=True)
    return np.squeeze(res, axis=-1)


def _unpack1(res, _):
    return (res,)


# ------------------------------------------------------------------ skew, kurtosis

def _skew(a, axis=-1, bias=True):
    """SciPy's skew body, along the last axis (_axis_nan_policy has moved it there)"""
    n = a.shape[-1]
    mean = np.mean(a, axis=-1, keepdims=True)
    mean_reduced = np.squeeze(mean, axis=-1)
    m2 = _moment(a, 2, mean)
    m3 = _moment(a, 3, mean)
    with np.errstate(all="ignore"):
        eps = np.finfo(m2.dtype).eps
        zero = _le(m2, (eps * mean_reduced) ** 2)
        vals = np.where(zero, np.nan, m3 / m2 ** 1.5)
    if not bias:
        can_correct = ~zero & (n > 2)
        if np.any(can_correct):
            with np.errstate(all="ignore"):
                nval = ((n - 1.0) * n) ** 0.5 / (n - 2.0) * m3 / m2 ** 1.5
            vals = np.where(can_correct, nval, vals)
    return _sq(vals)


def _kurtosis(a, axis=-1, fisher=True, bias=True):
    """SciPy's kurtosis body, along the last axis"""
    n = a.shape[-1]
    mean = np.mean(a, axis=-1, keepdims=True)
    mean_reduced = np.squeeze(mean, axis=-1)
    m2 = _moment(a, 2, mean)
    m4 = _moment(a, 4, mean)
    with np.errstate(all="ignore"):
        zero = _le(m2, (np.finfo(m2.dtype).eps * mean_reduced) ** 2)
        vals = np.where(zero, np.nan, m4 / m2 ** 2.0)
    if not bias:
        can_correct = ~zero & (n > 3)
        if np.any(can_correct):
            with np.errstate(all="ignore"):
                nval = 1.0 / (n - 2) / (n - 3) * ((n ** 2 - 1.0) * m4 / m2 ** 2.0 - 3 * (n - 1) ** 2.0)
            vals = np.where(can_correct, nval + 3.0, vals)
    vals = vals - 3 if fisher else vals
    return _sq(vals)


def skew(a, axis=0, bias=True, nan_policy="propagate", *, keepdims=False):
    """the sample skewness m3 / m2^(3/2) (bias=False: times sqrt(n (n-1))/(n-2), the adjusted Fisher-Pearson
    coefficient), as SciPy's: its arithmetic in the sample's type, axis an int, a tuple or None, keepdims"""
    return _axis_nan_policy(_skew, lambda v: v, [a], {"bias": bias}, axis, nan_policy, keepdims, n_out=1,
                            unpack=_unpack1, big=True)


def kurtosis(a, axis=0, fisher=True, bias=True, nan_policy="propagate", *, keepdims=False):
    """the sample kurtosis m4 / m2^2 (fisher: minus 3; bias=False: the unbiased estimator of the excess kurtosis,
    plus 3 for Pearson's), as SciPy's: its arithmetic in the sample's type, axis an int, a tuple or None, keepdims"""
    return _axis_nan_policy(_kurtosis, lambda v: v, [a], {"fisher": fisher, "bias": bias}, axis, nan_policy,
                            keepdims, n_out=1, unpack=_unpack1, big=True)


# ------------------------------------------------------------------ sem, iqr

def _sem(a, axis=-1, ddof=1):
    n = a.shape[-1]
    return np.std(a, axis=-1, ddof=ddof) / n ** 0.5


def sem(a, axis=0, ddof=1, nan_policy="propagate", *, keepdims=False):
    """the standard error of the mean, std(a, ddof) / sqrt(n), as SciPy's (a sample of at most one value: NaN, with
    SmallSampleWarning)"""
    return _axis_nan_policy(_sem, lambda v: v, [a], {"ddof": ddof}, axis, nan_policy, keepdims, n_out=1,
                            too_small=1, unpack=_unpack1, big=True, objects=True)


# (float(special.erfinv(0.5) * 2.0 * math.sqrt(2.0)), SciPy's _scale_conversions['normal'])
_IQR_NORMAL = 1.3489795003921636
_Q_HF = ("inverted_cdf", "averaged_inverted_cdf", "closest_observation", "hazen", "interpolated_inverted_cdf",
         "linear", "median_unbiased", "normal_unbiased", "weibull")
_Q_BC = ("_lower", "_midpoint", "_higher", "_nearest")
_Q_W = ("round_outward", "round_inward", "round_nearest")


def _quantile_last(x, p, method):
    """SciPy's stats.quantile(x, p, axis=-1, method=method, keepdims=True), nan_policy='propagate', no weights,
    for a 1-d p: each slice's quantiles along the last axis"""
    if x.dtype.kind not in "iuf":
        raise ValueError("`x` must have real dtype.")
    methods = set(_Q_HF + _Q_BC + _Q_W + ("harrell-davis",))
    if method not in methods:
        raise ValueError("`method` must be one of %s" % (methods,))
    if method == "harrell-davis":
        raise NotImplementedError("scipy.stats.iqr: interpolation='harrell-davis' is not supported in Sagebrush")
    dtype = np.result_type(x, p, 1.0)
    x = x.astype(dtype, copy=False)
    p = np.asarray(p, dtype=dtype)
    contains_nans = _anp_contains_nan(x, "propagate")
    if x.shape[-1] == 0:
        x = np.full(x.shape[:-1] + (1,), np.nan, dtype=dtype)
    large = np._large_rows(x, "between", p, 0, -1)
    y = np.sort(x, axis=-1) if large is None else x
    p = np.broadcast_to(p, y.shape[:-1] + p.shape)
    n = y.shape[-1]
    nan_out = None
    if contains_nans:
        nan_out = np.any(np.isnan(y), axis=-1, keepdims=True)
        if np.any(nan_out):
            y = np.where(nan_out, np.nan, y)
    n = np.asarray(n, dtype=dtype)
    p_mask = (p > 1) | (p < 0) | np.isnan(p)
    if nan_out is not None:
        p_mask = p_mask | nan_out
    if np.any(p_mask):
        p = np.where(p_mask, 0.5, p)

    def take(k):
        if large is not None:  # (every row's places are the same)
            return large[..., k.astype(np.int64).reshape(-1, k.shape[-1])[0]]
        return np.take_along_axis(y, k.astype(np.int64), axis=-1)

    if method in _Q_HF:
        ms = dict(inverted_cdf=0, averaged_inverted_cdf=0, closest_observation=-0.5, interpolated_inverted_cdf=0,
                  hazen=0.5, weibull=p, linear=1 - p, median_unbiased=p / 3 + 1 / 3, normal_unbiased=p / 4 + 3 / 8)
        m = ms[method]
        jg = p * n + m
        jp1 = jg // 1
        j = jp1 - 1
        g = jg % 1
        if method == "inverted_cdf":
            g = (g > 0).astype(jg.dtype)
        elif method == "averaged_inverted_cdf":
            g = (1 + (g > 0).astype(jg.dtype)) / 2
        elif method == "closest_observation":
            g = 1 - ((g == 0) & (j % 2 == 1)).astype(jg.dtype)
        if method in ("inverted_cdf", "averaged_inverted_cdf", "closest_observation"):
            g = np.where(jg < 0, 0, g).astype(jg.dtype)
        g = np.where(j < 0, 0, g).astype(jg.dtype)
        j = np.clip(j, 0., n - 1)
        jp1 = np.clip(jp1, 0., n - 1)
        res = (1 - g) * take(j) + g * take(jp1)
    elif method in _Q_BC:
        ij = p * (n - 1)
        if method == "_midpoint":
            res = (take(np.floor(ij)) + take(np.ceil(ij))) / 2
        else:
            k = {"_lower": np.floor, "_higher": np.ceil, "_nearest": np.round}[method](ij)
            res = take(k)
    else:
        left, right = {"round_outward": (np.floor, np.ceil), "round_inward": (np.ceil, np.floor),
                       "round_nearest": (np.round, np.round)}[method]
        res = take(np.where(p < 0.5, left(p * n), right(n * p - 1)))
    return np.where(p_mask, np.nan, res).astype(dtype, copy=False)


def _iqr(x, axis=-1, rng=(25, 75), scale=1.0, interpolation="linear"):
    """SciPy's iqr body, along the last axis"""
    if isinstance(scale, str):
        scale_key = scale.lower()
        if scale_key not in ("normal",):
            raise ValueError("%s not a valid scale for `iqr`" % scale)
        scale = _IQR_NORMAL
    if len(rng) != 2:
        raise TypeError("`rng` must be a two element sequence.")
    if np.isnan(rng).any():
        raise ValueError("`rng` must not contain NaNs.")
    rng = (rng[0] / 100, rng[1] / 100) if rng[0] < rng[1] else (rng[1] / 100, rng[0] / 100)
    if rng[0] < 0 or rng[1] > 1:
        raise ValueError("Elements of `rng` must be in the range [0, 100].")
    if interpolation in ("lower", "midpoint", "higher", "nearest"):
        interpolation = "_" + interpolation
    if x.dtype.kind not in "iuf":
        raise ValueError("`x` must have real dtype.")
    p = np.asarray(rng, dtype=np.result_type(x, 1.0))
    pct = _quantile_last(x, p, interpolation)
    out = pct[..., 1:2] - pct[..., 0:1]
    if scale != 1.0:
        out = out / np.asarray(scale).astype(out.dtype) if np.ndim(scale) else out / scale
    out = np.squeeze(out, axis=-1)
    return _sq(out)


def iqr(x, axis=None, rng=(25, 75), scale=1.0, nan_policy="propagate", interpolation="linear", keepdims=False):
    """the interquartile range (the difference of the rng percentiles, scaled), as SciPy's: its quantiles
    (interpolation 'linear', 'lower', 'higher', 'midpoint', 'nearest' or another of stats.quantile's methods), axis
    None by default, an int or a tuple, nan_policy, keepdims"""
    kwds = {"rng": rng, "scale": scale, "interpolation": interpolation}
    return _axis_nan_policy(_iqr, lambda v: v, [x], kwds, axis, nan_policy, keepdims, n_out=1,
                            nan_propagation=False, unpack=_unpack1)


# ------------------------------------------------------------------ ranks and correlations

def rankdata(a, method="average", *, axis=None, nan_policy="propagate"):
    """the ranks of a (from 1), ties by method ('average', 'min', 'max', 'dense' or 'ordinal'), as SciPy's: in a's
    own order (strings as strings), float64 (a float32 or complex array's own type); a NaN gives NaN to every rank of
    its slice (nan_policy='omit': to its own rank only)"""
    methods = ("average", "min", "max", "dense", "ordinal")
    if method not in methods:
        raise ValueError('unknown method "%s"' % method)
    x = np.asarray(a)
    if axis is None:
        x = x.reshape(-1)
        axis = -1
    dtype = x.dtype if x.dtype.kind in "fc" else np.dtype(np.float64)
    if x.size == 0:
        return np.empty(x.shape, dtype=dtype)
    contains_nan = _anp_contains_nan(x, nan_policy)
    # (SciPy's xp_swapaxes: the axes' list indexed, so an axis out of range is an IndexError)
    axes = list(range(x.ndim))
    axes[axis], axes[-1] = axes[-1], axes[axis]
    x = np.transpose(x, axes)
    ranks = _rank_rows(x, method, dtype)
    if contains_nan:
        i_nan = np.isnan(x) if nan_policy == "omit" else np.any(np.isnan(x), axis=-1, keepdims=True)
        ranks = np.where(np.broadcast_to(i_nan, ranks.shape), np.nan, ranks).astype(dtype, copy=False)
    return np.transpose(ranks, axes)


def _rank_rows(x, method, dtype):
    """SciPy's _rankdata, each slice along the last axis: a stable argsort, the ties' runs in sorted order (a NaN its
    own run), each run's rank in the result type"""
    shape = x.shape
    n = shape[-1]
    flat = x.reshape(int(np.prod(shape[:-1])), n)
    out = np.empty(flat.shape, dtype=dtype)
    ordinal = np.arange(1, n + 1, dtype=dtype)
    for k in range(flat.shape[0]):
        row = flat[k]
        j = np.argsort(row, kind="stable")
        if method == "ordinal":
            out[k][j] = ordinal
            continue
        y = row[j]
        i = np.concatenate((np.ones(1, dtype=bool), np.asarray(y[:-1] != y[1:], dtype=bool)))
        starts = np.flatnonzero(i)
        counts = np.diff(np.append(starts, n))
        if method == "min":
            r = ordinal[starts]
        elif method == "max":
            r = ordinal[starts] + counts.astype(dtype) - 1
        elif method == "average":
            r = ordinal[starts] + (counts.astype(dtype) - 1) / 2
        else:
            r = np.cumsum(i.astype(dtype))[i]
        out[k][j] = np.repeat(r, counts)
    return out.reshape(shape)


def _get_pvalue(statistic, cdf, sf, alternative, symmetric=True):
    """SciPy's _get_pvalue: the statistic's p-value from its null distribution's cdf and sf"""
    if alternative == "less":
        return cdf(statistic)
    if alternative == "greater":
        return sf(statistic)
    if alternative == "two-sided":
        return 2 * (sf(np.abs(statistic)) if symmetric else np.minimum(cdf(statistic), sf(statistic)))
    raise ValueError("`alternative` must be 'less', 'greater', or 'two-sided'.")


@_functools.lru_cache(maxsize=256, typed=True)
def _lanczos24(z, scaled=True):
    """Boost.Math's float32 lanczos6m24 sum, optionally scaled by exp(-g) (see NOTICE.md)."""
    num = (14.026143287499648, 43.74732405540314, 50.59547402616589, 26.90456680562548,
           6.595765571169315, 0.600785401051529)
    if not scaled:
        num = (58.52061591769096, 182.52489625958943, 211.097109302851, 112.25265478836681,
               27.51920151974554, 2.5066285851525696)
    den = (0, 24, 50, 35, 10, 1)

    def poly(p):
        if z > 1:
            p = p[::-1]
            w, w2 = 1 / z, 1 / (z*z)
        else:
            w, w2 = z, z*z
        odd = (np.float32(p[5]) * w2 + p[3]) * w2 + p[1]
        even = (np.float32(p[4]) * w2 + p[2]) * w2 + p[0]
        return odd * w + even

    return poly(num) / poly(den)


def _ibeta_step32(a, b, x, y, n=20):
    """I_x(a,b) - I_x(a+n,b) by the beta recurrence (Boost's ibeta_a_step)."""
    f = np.float32
    g = 0.9284561350941658
    c = a + b
    ag, bg, cg = a + f(g), b + f(g), c + f(g)
    r = _lanczos24(c) / (_lanczos24(a) * _lanczos24(b))
    r *= np.sqrt(bg / f(_math.e))
    r *= np.sqrt(ag / cg)
    u, v = (x*b - y*a - y*f(g)) / ag, (y*a - x*b - x*f(g)) / bg
    if min(abs(u), abs(v)) < 0.2:
        r *= f(_math.exp(a * f(_math.log1p(u)))) if abs(u) < 0.1 else f(_math.pow(x*cg/ag, a))
        r *= f(_math.exp(b * f(_math.log1p(v)))) if abs(v) < 0.1 else f(_math.pow(y*cg/bg, b))
    else:
        r *= f(_math.pow(x*cg/ag, a)) * f(_math.pow(y*cg/bg, b))
    prefix = r / a
    if prefix == 0:
        return prefix  # (the sum may overflow)
    total = term = f(1)
    for i in range(n - 1):
        term *= (c + i) * x / (a + i + 1)
        total += term
    return prefix * total


_BGRAT_HALF = []  # (_ibeta_half32's coefficients p[0], p[1], ..., which depend on b = 1/2 alone)


def _ibeta_half32(a, x, y, invert, step=0):
    """I_x(a,1/2) plus any accumulated recurrence terms. Shift a into the range for the large-a expansion."""
    f = np.float32
    b = f(0.5)
    step = f(step)
    if a < 15:
        step = _ibeta_step32(a, b, x, y)
        a += 20
    # DiDonato and Morris BGRAT (Boost's beta_small_b_large_a_series).
    # Add the terms to the existing sum individually, in the working precision.
    t = a + (b - 1) / 2
    lx = f(_math.log1p(-y))
    u = -t * lx
    # Boost evaluates Gamma(1/2) with the same float32 Lanczos sum.
    # Its rounding matters in both the prefix and the initial J term.
    g = f(1.4284561350941658)
    gamma_half = _lanczos24(b, False) * (1 / f(_math.exp(g)))
    h = f(_math.pow(u, b)) * f(_math.exp(-u)) / gamma_half
    if h <= np.finfo(f).tiny:
        return 1 - step if invert else step
    ag = a + g - 0.5
    ratio = f(_math.exp((0.5 - a) * f(_math.log1p(b / ag))))
    ratio *= _lanczos24(a, False) / _lanczos24(a + b, False)
    ratio *= f(_math.pow(f(_math.e) / (ag + b), b))
    prefix = h / ratio / f(_math.pow(t, b))
    # Q(1/2, u) = erfc(sqrt(u)). Boost evaluates z*erfcx(z) and exp(-z*z)/z separately.
    z = np.sqrt(u)
    j = f(_sc.erfcx(float(z)) * float(z)) * (f(_math.exp(-z*z)) / z) / h
    total = (step - 1 if invert else step) + prefix * j
    p = _BGRAT_HALF
    if not p:
        p.append(f(1))
    power = f(1)
    n = 1
    while True:
        z = b + 2 * (n-1)
        j = (z * (z+1) * j + (u + z + 1) * power) / (4 * t * t)
        if n == len(p):
            coeff = sum((m*b - n) * p[n-m] / _math.factorial(2*m+1) for m in range(1, n)) / n
            p.append(coeff + (b-1) / _math.factorial(2*n+1))
        term = prefix * p[n] * j
        total += term
        if not abs(term) > abs(total) * 2**-23:
            return -total if invert else total
        power *= (lx/2)**2
        n += 1


def _log1p32(x):
    # On the reduced interval, evaluate log(1+x) = 2 atanh(x/(2+x))
    # in float32. Separate x - x*x/2 to retain the rounding of log1pf.
    if x < _math.sqrt(0.5) - 1:
        return np.float32(_math.log1p(x))
    h = x*x / 2
    s = x / (2 + x)
    r = s*s
    rest = r * (2/3 + r * (2/5 + r * (2/7 + r * (2/9 + r * 2/11))))
    return x - (h - s * (h + rest))


def _ibeta32(a, b, x, invert):
    """The float32 incomplete beta in Boost's Student and F tails. Sum the small-argument series
    from -1 for the complement. For small b and moderate a, step a up before the remaining tail
    (Boost.Math beta.hpp, ibeta_series and ibeta_a_step)."""
    f = np.float32
    y = 1 - x
    if x == 0 or x == 1:
        return y if invert else x
    if a == b == 0.5:
        return f(_math.asin(np.sqrt(y if invert else x))) / f(_math.pi/2)
    if a == 1:
        a, b, x, y, invert = b, a, y, x, not invert
    if b == 1:
        if a == 1:
            return y if invert else x
        if y < 0.5:
            z = a * _log1p32(-y)
            return -f(_math.expm1(z)) if invert else f(_math.exp(z))
        if invert and (abs(a * (x - 1)) < 0.5 or a < 0.2):
            return -f(_math.expm1(a * f(_math.log(x))))
        t = f(_math.pow(x, a))
        return 1 - t if invert else t
    if a > 1 and b > 1:
        # F tails: orient by the mean and reduce a half-integer b
        # to 1/2 before the large-a expansion. Keep both rounded
        # arguments, since subtracting twice loses a bit.
        if a*y < b*x:
            a, b, x, y, invert = b, a, y, x, not invert
        if a % 1 == 0.5 and b < 40 and b % 1 == 0 and b*x > 0.7:
            # Reduce integer b to one. After Boost's shift of small a
            # the remaining I_x(a, 1) is simply x**a.
            step = _ibeta_step32(f(1), a, y, x, int(b) - 1)
            if a <= 15:
                step += _ibeta_step32(a, f(1), x, y)
                a += 20
            tail = f(_math.pow(x, a))
            return -((step - 1) + tail) if invert else step + tail
        if a >= 15 and b < 40 and b % 1 == 0.5 and b*x > 0.7:
            step = _ibeta_step32(f(0.5), a, y, x, int(b))
            return _ibeta_half32(a, x, y, invert, step)
    if x > 0.5:
        a, b, x, y, invert = b, a, y, x, not invert
    g = 0.9284561350941658
    if a < 1 and b > 1 and not (x < 0.1 and (b * x)**a <= 0.7):
        a, b, x, y, invert = b, a, y, x, not invert
    c = a + b
    if b == 0.5 and x > 0.7:
        return _ibeta_half32(a, x, y, invert)
    if (a < 1 or b < 1) and x <= 0.7:
        ag, bg, cg = [f(float(z) + g) for z in (a, b, c)]
        r = _lanczos24(c) / (_lanczos24(a) * _lanczos24(b))
        if a * b < bg * 10:
            r *= f(_math.exp((b - 0.5) * f(_math.log1p(a / bg))))
        else:
            r *= f(_math.pow(cg / bg, b - 0.5))
        r *= f(_math.pow(x * cg / ag, a))
        r *= np.sqrt(ag / f(_math.e))
        total = f(-1 if invert else 0)
        if r < np.finfo(f).tiny:
            return f(1 if invert else 0)
        k = 0
        while True:
            term = r / (a + k)
            total += term
            if not abs(term) > abs(total) * 2**-23:
                return -total if invert else total
            k += 1
            r *= (k - b) * x / k
    if x > 0.5:
        a, b, x, invert = b, a, y, not invert
    fn = _sc.betaincc if invert else _sc.betainc
    return f(fn(float(a), float(b), float(x)))


def _stdtr32(df, t):
    f = np.float32
    if not _math.isfinite(t) or t == 0:
        return f(0.5 if t == 0 else int(t > 0))
    if df > 1 / np.finfo(f).eps:
        return f(_sc.ndtr(float(t)))
    t2 = t * t
    if df > 2 * t2:
        p = _ibeta32(f(0.5), df / 2, t2 / (df + t2), True) / 2
    else:
        p = _ibeta32(df / 2, f(0.5), df / (df + t2), False) / 2
    return 1 - p if t > 0 else p


def _stdtr(df, t):
    """scipy.special.stdtr(df, t), t's cdf, elementwise in the result type; NaN where df <= 0"""
    import scipy.stats as st
    t = np.asarray(t)
    df = np.asarray(df)
    dt = np.result_type(t, df, 1.0)
    if dt.kind == "c":
        raise TypeError("ufunc 'stdtr' not supported for the input types, and the inputs could not be safely coerced "
                        "to any supported types according to the casting rule ''safe''")
    tt, dd = np.broadcast_arrays(t, df)
    out = np.full(tt.shape, _NAN, dtype=dt)
    ok = (dd > 0) & (tt == tt)
    if dt == np.float32:
        out[ok] = [_stdtr32(np.float32(d), np.float32(v)) for d, v in zip(dd[ok].tolist(), tt[ok].tolist())]
    elif np.any(ok):
        out[ok] = st.t.cdf(tt[ok], dd[ok])
    return _sq(out)


def _blas_dot(a, b):
    """a . b of two 1-d arrays of one floating type, as NumPy's dot and vecdot: OpenBLAS's ?dot where both strides
    are positive, NumPy's own loop (a plain sum in the type) where one is 0.  Contiguous: float32 below 32 elements
    each product rounded to float32 and summed in float64 (sdot), larger float32 in Haswell order. Float64 below
    16 a plain sum in order; from there OpenBLAS's kernel lanes: here the correctly rounded sum of the exact
    products, which a near-perfect fit's 1 - r^2 needs (an overflow or an infinity of each sign: the plain sum's inf
    or nan).  Strided: float64 as ddot's loop, products in fours summed in two accumulators; float32 adjacent pairs summed in
    float32, accumulated in float64"""
    f = np.result_type(a, b).type
    n = a.size
    size = np.dtype(f).itemsize
    sa = a.strides[0] if a.ndim == 1 and n > 1 else size
    sb = b.strides[0] if b.ndim == 1 and n > 1 else size
    if sa <= 0 or sb <= 0 or sa != size or sb != size:
        products = a * b
        if sa > 0 and sb > 0 and f is np.float32:
            # Haswell's strided sdot rounds each adjacent pair before accumulation.
            k = n & -2
            pairs = products[:k:2] + products[1:k:2]
            return f(sum(pairs.tolist()) + (float(products[k]) if k < n else 0.))
        p = products.tolist()
        if sa > 0 and sb > 0:
            n1 = n & -4
            t1 = t2 = 0.0
            for i in range(0, n1, 4):
                t1 += p[i] + p[i + 2]
                t2 += p[i + 1] + p[i + 3]
            for i in range(n1, n):
                t1 += p[i]
            return f(t1 + t2)
        acc = f(0)
        for v in p:
            acc = f(acc + f(v))
        return acc
    if f is np.float32:
        # NumPy 2.5.1 vecdot, Haswell sdot: four eight-lane accumulators,
        # then fold each register in half before combining the four.
        k = n & -32
        acc = 0.0
        if k:
            lanes = np.zeros(32, dtype=np.float32)
            for i in range(0, k, 32):
                lanes[:] = a[i:i+32].astype(float)*b[i:i+32] + lanes
            p = lanes.reshape(4, 8)
            p = p[:, :4] + p[:, 4:]
            s = (p[0] + p[1]) + (p[2] + p[3])
            acc = float((s[0] + s[1]) + (s[2] + s[3]))
        for v in (a[k:] * b[k:]).tolist():
            acc += v
        return f(acc)
    if f is not np.float32 and n < 16:
        return f(np.dot(a, b))
    vals = (np.asarray(a, dtype=float) * np.asarray(b, dtype=float)).tolist()
    try:
        return f(_math.fsum(vals))
    except (OverflowError, ValueError):
        return f(np.dot(a, b))


def _vecdot(a, b):
    """NumPy's vecdot(a, b, axis=-1): _blas_dot of each pair of last-axis slices (their own strides), the leading
    axes broadcast"""
    a, b = np.asarray(a), np.asarray(b)
    n = a.shape[-1]
    if b.shape[-1] != n:
        raise ValueError("vecdot: Input operand 1 has a mismatch in its core dimension 0, with gufunc signature "
                         "(n),(n)->() (size %d is different from %d)" % (b.shape[-1], n))
    shape = tuple(np.broadcast_shapes(a.shape[:-1], b.shape[:-1]))
    dt = np.result_type(a, b)
    out = np.empty(shape, dtype=dt)
    da, db = len(shape) - (a.ndim - 1), len(shape) - (b.ndim - 1)
    import itertools
    for idx in itertools.product(*[range(k) for k in shape]):
        ia = tuple(0 if a.shape[k - da] == 1 else idx[k] for k in range(da, len(shape)))
        ib = tuple(0 if b.shape[k - db] == 1 else idx[k] for k in range(db, len(shape)))
        out[idx] = _blas_dot(a[ia], b[ib])
    return out


def _lay(r, ref):
    """r (an elementwise result of ref's shape) laid out in memory as ref is, as NumPy's ufuncs give it (order K):
    the reductions along its axes then add in NumPy's order"""
    r = np.asarray(r)
    if r.ndim < 2 or r.shape != ref.shape:
        return r
    st = ref.strides
    perm = sorted(range(r.ndim), key=lambda k: -abs(st[k]) if ref.shape[k] > 1 else 0)
    if perm == sorted(perm) and r.strides == tuple(sorted(r.strides, key=lambda v: -abs(v))):
        return r
    inv = [perm.index(k) for k in range(r.ndim)]
    return np.transpose(np.ascontiguousarray(np.transpose(r, perm)), inv)


# (the fast paths of pearsonr and linregress, #17197: a plain call, two 1-d samples of float64 or integers with the
# default axis (and nan_policy and keepdims), as in a resampling loop, skips the general path's broadcasting, axis
# moves, layouts, _vecdot's index loop and the axis/nan_policy decorator: the same arithmetic on the same arrays in
# the same order, so the same bits.  Any sample the general path warns about or treats apart (constant or nearly
# constant, a NaN or an infinity, an overflow, catastrophic cancellation, too short) is declined, with no warning
# given, and the general path takes it from the start.)

_F64 = np.dtype(np.float64)
_PEARSON_THRESHOLD = None


def _plain_1d(a):
    """a 1-d ndarray (not a subclass) of float64 or of integers: what the fast paths take"""
    return type(a) is np.ndarray and a.ndim == 1 and (a.dtype == _F64 or a.dtype.kind in "iu")


def _fast_samples(x, y):
    """the two samples as float64, as _promote_float gives them (an integer type and float64 promote to float64), if
    both are plain 1-d and of one length n >= 2, with their means (np.mean's sum, the one pairwise sum along the one
    axis whether or not it is named), if both are finite; else None"""
    if not (_plain_1d(x) and _plain_1d(y)):
        return None
    n = x.shape[0]
    if y.shape[0] != n or n < 2:
        return None
    if x.dtype != _F64:
        x = x.astype(_F64)
    if y.dtype != _F64:
        y = y.astype(_F64)
    xmean = np.mean(x)
    ymean = np.mean(y)
    # (a finite mean: no NaN, no infinity and no overflow in the sum)
    if not (_math.isfinite(xmean) and _math.isfinite(ymean)):
        return None
    return x, y, n, xmean, ymean


def _pearsonr_1d(x, y, alternative):
    """pearsonr's general path for two plain 1-d samples, step for step (the keepdims arrays of one element as
    scalars, the same operations on them), or None where it declines"""
    global _PEARSON_THRESHOLD
    with np.errstate(all="ignore"):
        s = _fast_samples(x, y)
        if s is None:
            return None
        x, y, n, xmean, ymean = s
        if bool(np.all(x == x[0])) or bool(np.all(y == y[0])):
            return None
        xm = x - xmean
        ym = y - ymean
        xmax = np.max(np.abs(xm))
        ymax = np.max(np.abs(ym))
        if not (_math.isfinite(xmax) and _math.isfinite(ymax)):
            return None
        ux, uy = xm / xmax, ym / ymax
        normxm = xmax * np.sqrt(np.sum(ux * ux))
        normym = ymax * np.sqrt(np.sum(uy * uy))
        if not (_math.isfinite(normxm) and _math.isfinite(normym)):
            return None
        if _PEARSON_THRESHOLD is None:
            _PEARSON_THRESHOLD = np.finfo(_F64).eps ** 0.75
        if normxm < _PEARSON_THRESHOLD * np.abs(xmean) or normym < _PEARSON_THRESHOLD * np.abs(ymean):
            return None
        r = _blas_dot(xm / normxm, ym / normym)
        # (np.clip's: r is not NaN here)
        r = 1.0 if r > 1.0 else -1.0 if r < -1.0 else float(r)
    if n == 2:
        return _pearsonr_finish(np.asarray(r, dtype=_F64), np.asarray(n, dtype=_F64), _F64, alternative, x, y, -1)
    # (_pearsonr_finish for n > 2 and r not NaN, in floats: the same float64 operations, and betainc and betaincc's
    # scalar loop, the value of their 'd' loop)
    ab = n / 2 - 1
    p = _get_pvalue(r, lambda v: _sc.betainc._real(ab, ab, float((v - -1) / 2)),
                    lambda v: _sc.betaincc._real(ab, ab, float((v - -1) / 2)), alternative)
    return PearsonRResult(statistic=np.float64(r), pvalue=np.float64(p), n=np.asarray(n, dtype=_F64),
                          alternative=alternative, x=x, y=y, axis=-1)


def pearsonr(x, y, *, alternative="two-sided", method=None, axis=0):
    """Pearson's r and its p-value under a bivariate normal's independence, as SciPy's, step for step and in the
    samples' type (float32 stays float32): r from the samples centred and scaled by their norms (each slice along
    axis, broadcast), clipped to [-1, 1]; the p-value from r's beta distribution on [-1, 1] with a = b = n/2 - 1;
    ConstantInputWarning (r NaN) and NearConstantInputWarning"""
    import warnings
    if method is None and type(axis) is int and axis == 0:
        fast = _pearsonr_1d(x, y, alternative)
        if fast is not None:
            return fast
    x, y = _promote_float(x, y)
    dtype = x.dtype
    if axis is None:
        x = x.reshape(-1)
        y = y.reshape(-1)
        axis = -1
    axis_int = int(axis)
    if axis_int != axis:
        raise ValueError("`axis` must be an integer.")
    axis = axis_int
    try:
        np.broadcast_shapes(x.shape, y.shape)
    except ValueError:
        raise ValueError("`x` and `y` must be broadcastable.") from None
    ndim = max(x.ndim, y.ndim)
    x = x.reshape((1,) * (ndim - x.ndim) + x.shape)
    y = y.reshape((1,) * (ndim - y.ndim) + y.shape)
    if x.shape[axis] != y.shape[axis]:
        raise ValueError("`x` and `y` must have the same length along `axis`.")
    if x.shape[axis] < 2:
        raise ValueError("`x` and `y` must have length at least 2.")
    n = np.asarray(x.shape[axis], dtype=dtype)
    x = np.moveaxis(x, axis, -1)
    y = np.moveaxis(y, axis, -1)
    axis = -1
    if dtype.kind == "c":
        raise ValueError("This function does not support complex data")
    threshold = np.finfo(dtype).eps ** 0.75
    const_x = np.asarray(np.all(x == x[..., 0:1], axis=-1))
    const_y = np.asarray(np.all(y == y[..., 0:1], axis=-1))
    const_xy = const_x | const_y
    if np.any(const_xy):
        warnings.warn(ConstantInputWarning("An input array is constant; the correlation coefficient is not "
                                           "defined."), stacklevel=2)
        x = _lay(np.where(const_x[..., np.newaxis], np.nan, x), x)
        y = _lay(np.where(const_y[..., np.newaxis], np.nan, y), y)
    if method is not None:
        if type(method).__name__ in ("PermutationMethod", "MonteCarloMethod"):
            raise NotImplementedError("scipy.stats.pearsonr: method=%s is not supported in Sagebrush"
                                      % type(method).__name__)
        raise ValueError("`method` must be an instance of `PermutationMethod`, `MonteCarloMethod`, or None.")
    xmean = np.mean(x, axis=-1, keepdims=True)
    ymean = np.mean(y, axis=-1, keepdims=True)
    # (each elementwise result laid out as its sample, as NumPy's ufuncs leave it: the sums along the axis then add
    # in NumPy's order)
    xm = _lay(x - xmean, x)
    ym = _lay(y - ymean, y)
    # (each norm scaled by the largest |deviation| first, as SciPy's: max|xm| * norm(xm / max), the norm NumPy's
    # linalg.norm along an axis, sqrt(add.reduce(v * v)))
    xmax = np.max(np.abs(xm), axis=-1, keepdims=True)
    ymax = np.max(np.abs(ym), axis=-1, keepdims=True)
    with np.errstate(invalid="ignore", divide="ignore"):
        ux, uy = _lay(xm / xmax, x), _lay(ym / ymax, y)
        normxm = xmax * np.sqrt(np.sum(_lay(ux * ux, x), axis=-1, keepdims=True))
        normym = ymax * np.sqrt(np.sum(_lay(uy * uy, y), axis=-1, keepdims=True))
    with np.errstate(invalid="ignore"):
        nconst_x = np.any(normxm < threshold * np.abs(xmean), axis=-1)
        nconst_y = np.any(normym < threshold * np.abs(ymean), axis=-1)
    if np.any((nconst_x | nconst_y) & ~const_xy):
        warnings.warn(NearConstantInputWarning("An input array is nearly constant; the computed correlation "
                                               "coefficient may be inaccurate."), stacklevel=2)
    with np.errstate(invalid="ignore", divide="ignore"):
        r = _vecdot(_lay(xm / normxm, x), _lay(ym / normym, y))
    r = np.clip(r, -1., 1.)
    r = np.where(const_xy, np.nan, r).astype(dtype, copy=False)
    return _pearsonr_finish(r, n, dtype, alternative, x, y, axis)


def _pearsonr_finish(r, n, dtype, alternative, x, y, axis):
    """pearsonr's p-value from r (an array) and its result"""
    # (r's null distribution, a beta on (-1, 1) with a = b = n/2 - 1: SciPy's _SimpleBeta(ab, ab, loc=-1, scale=2))
    ab = np.asarray(n / 2 - 1, dtype=dtype)
    with np.errstate(invalid="ignore"):
        pvalue = _get_pvalue(r, lambda v: _sc.betainc(ab, ab, (v - -1) / 2), lambda v: _sc.betaincc(ab, ab, (v - -1) / 2),
                             alternative)
    pvalue = np.asarray(pvalue)
    if n == 2:
        # (two samples: r exactly 1 or -1, its p-value 1, as SciPy promises)
        r = np.asarray(np.round(r))
        pvalue = np.where(np.isnan(r), np.nan, np.ones_like(r)).astype(dtype, copy=False)
    r = _sq(r)
    pvalue = _sq(pvalue)
    return PearsonRResult(statistic=r, pvalue=pvalue, n=n, alternative=alternative, x=x, y=y, axis=axis)


def _chk_asarray(a, axis):
    if axis is None:
        a = np.asarray(a).reshape(-1)
        outaxis = 0
    else:
        a = np.asarray(a)
        outaxis = axis
    if a.ndim == 0:
        a = a.reshape(-1)
    return a, outaxis


def spearmanr(a, b=None, axis=0, nan_policy="propagate", alternative="two-sided"):
    """Spearman's rho, Pearson's r of the ranks (rankdata 'average', in each sample's own order: strings as strings),
    and its p-value from t = rho sqrt((n-2)/(1-rho^2)) on n - 2 degrees of freedom, as SciPy's for two variables (two
    1-d samples, or the two columns (axis=0) or rows (axis=1) of a 2-d one); nan_policy='omit' as SciPy's masked
    path, which drops infinities too"""
    import warnings
    if axis is not None and axis > 1:
        raise ValueError("spearmanr only handles 1-D or 2-D arrays, supplied axis argument %s, please use only values "
                         "0, 1 or None for axis" % (axis,))
    a, axisout = _chk_asarray(a, axis)
    if a.ndim > 2:
        raise ValueError("spearmanr only handles 1-D or 2-D arrays")
    if b is None:
        if a.ndim < 2:
            raise ValueError("`spearmanr` needs at least 2 variables to compare")
    else:
        b, _ = _chk_asarray(b, axis)
        a = np.column_stack((a, b)) if axisout == 0 else np.vstack((a, b))
    n_vars = a.shape[1 - axisout]
    n_obs = a.shape[axisout]
    if n_obs <= 1:
        return _correlation_result(_NAN, _NAN, _NAN)
    if n_vars != 2:
        raise NotImplementedError("scipy.stats.spearmanr: %d variables (a matrix of their correlations) are not "
                                  "supported in Sagebrush (give two variables)" % n_vars)
    cols = a if axisout == 0 else a.T
    if np.any(np.all(cols == cols[0, :], axis=0)):
        warnings.warn(ConstantInputWarning("An input array is constant; the correlation coefficient is not "
                                           "defined."), stacklevel=2)
    if _anp_contains_nan(a, nan_policy):
        if nan_policy == "omit":
            if axis is None:
                # (SciPy 1.18's own failure here, for any samples: its masked path indexes a shape axis=None has
                # flattened)
                raise IndexError("tuple index out of range")
            return _spearmanr_omit(cols, alternative)
        if nan_policy == "propagate":
            return _correlation_result(_NAN, _NAN, _NAN)
    ranked = [rankdata(cols[:, k]) for k in range(2)]
    with np.errstate(invalid="ignore", divide="ignore"):
        rs = _corrcoef(np.vstack(ranked))
    dof = n_obs - 2
    rho = rs[1, 0]
    with np.errstate(divide="ignore", invalid="ignore"):
        t = rho * np.sqrt(np.clip(dof / ((rho + 1.0) * (1.0 - rho)), 0, None))
    p = _get_pvalue(t, lambda v: _stdtr(dof, v), lambda v: _stdtr(dof, -v), alternative)
    return _correlation_result(rho, np.float64(p), rho)


def _corrcoef(X):
    """NumPy's corrcoef of the rows of X, step for step: the covariance scaled by 1/(n - 1) (a product, not a
    quotient), then divided by each row's standard deviation in turn, clipped to [-1, 1]"""
    X = X - np.mean(X, axis=1)[:, None]
    c = np.dot(X, X.T)
    c = c * np.true_divide(1, X.shape[1] - 1)
    stddev = np.sqrt(np.diag(c))
    c = c / stddev[:, None]
    c = c / stddev[None, :]
    return np.clip(c, -1, 1)


def _spearmanr_omit(x, alternative):
    """SciPy's spearmanr with NaNs under nan_policy='omit': scipy.stats.mstats' spearmanr of the two columns with the
    invalid values (NaN and infinities) masked, each row with one dropped; the correlation numpy.ma's corrcoef"""
    keep = ~np.any(~np.isfinite(x), axis=1)
    x = x[keep]
    if not np.any(x):
        return _correlation_result(_NAN, _NAN, _NAN)
    n_obs = x.shape[0]
    dof = n_obs - 2
    if dof < 0:
        raise ValueError("The input must have at least 3 entries!")
    # (scipy.stats.mstats' ranks are float64, a complex sample's too, unlike rankdata's)
    xr = np.column_stack((np.real(rankdata(x[:, 0])), np.real(rankdata(x[:, 1]))))
    xc = xr - np.mean(xr, axis=0)[None, :]
    with np.errstate(divide="ignore", invalid="ignore"):
        c = np.dot(xc.T, xc) / float(np.float32(n_obs - 1))
        std = np.sqrt(np.diagonal(c))
        rs = c[1, 0] / (std[1] * std[0])
        t = rs * np.sqrt(np.clip(dof / ((rs + 1.0) * (1.0 - rs)), 0, None))
    if alternative == "less":
        p = _stdtr(dof, t)
    elif alternative == "greater":
        p = _stdtr(dof, -t)
    elif alternative == "two-sided":
        p = _stdtr(dof, -np.abs(t)) * 2
    else:
        raise ValueError("alternative must be 'less', 'greater' or 'two-sided'")
    return _correlation_result(np.float64(rs), np.float64(p), np.float64(rs))


def _kendall_dis(x, y):
    """the discordant pairs of x (dense ranks, sorted) and y (dense ranks), as SciPy's _kendall_dis: for each run of
    equal x, the earlier elements with a larger y, counted with a Fenwick tree"""
    sup = 1 + max(y)
    arr = [0] * (sup + 1)
    i = k = dis = 0
    size = len(x)
    while i < size:
        while k < size and x[i] == x[k]:
            dis += i
            idx = y[k]
            while idx != 0:
                dis -= arr[idx]
                idx &= idx - 1
            k += 1
        while i < k:
            idx = y[i]
            while idx < sup:
                arr[idx] += 1
                idx += idx & -idx
            i += 1
    return dis


def _kendall_p_exact(n, c, alternative="two-sided"):
    """SciPy's mstats_basic._kendall_p_exact: the exact null distribution of the concordant pairs, without ties"""
    in_right_tail = (c >= (n * (n - 1)) // 2 - c)
    alternative_greater = (alternative == "greater")
    c = int(min(c, (n * (n - 1)) // 2 - c))
    if n <= 0:
        raise ValueError("n (%d) must be positive" % n)
    elif c < 0 or 4 * c > n * (n - 1):
        raise ValueError("c (%d) must satisfy 0 <= 4c <= n(n-1) = %d." % (c, n * (n - 1)))
    elif n == 1:
        prob = 1.0
        p_mass_at_c = 1
    elif n == 2:
        prob = 1.0
        p_mass_at_c = 0.5
    elif c == 0:
        prob = 2.0 / _math.factorial(n) if n < 171 else 0.0
        p_mass_at_c = prob / 2
    elif c == 1:
        prob = 2.0 / _math.factorial(n - 1) if n < 172 else 0.0
        p_mass_at_c = (n - 1) / _math.factorial(n)
    elif 4 * c == n * (n - 1) and alternative == "two-sided":
        prob = 1.0
    elif n < 171:
        new = np.zeros(c + 1)
        new[0:2] = 1.0
        for j in range(3, n + 1):
            new = np.cumsum(new)
            if j <= c:
                new[j:] = new[j:] - new[:c + 1 - j].copy()
        prob = 2.0 * np.sum(new) / _math.factorial(n)
        p_mass_at_c = new[-1] / _math.factorial(n)
    else:
        new = np.zeros(c + 1)
        new[0:2] = 1.0
        for j in range(3, n + 1):
            new = np.cumsum(new) / j
            if j <= c:
                new[j:] = new[j:] - new[:c + 1 - j].copy()
        prob = np.sum(new)
        p_mass_at_c = new[-1] / 2
    if alternative != "two-sided":
        if in_right_tail == alternative_greater:
            prob /= 2
        else:
            prob = 1 - prob / 2 + p_mass_at_c
    return np.clip(prob, 0, 1)


def _kendalltau(x, y, method="auto", variant="b", alternative="two-sided"):
    """SciPy's _kendalltau body for one pair of 1-d samples"""
    x = np.asarray(x).ravel()
    y = np.asarray(y).ravel()
    if x.size != y.size:
        raise ValueError("Array shapes are incompatible for broadcasting.")
    elif not x.size or not y.size:
        nan = _sq(np.full((), np.nan, dtype=np.result_type(x, y, 1.0)))
        return _correlation_result(nan, nan, nan)

    def dense(v):
        return np.cumsum(np.concatenate((np.ones(1, dtype=bool), np.asarray(v[1:] != v[:-1], dtype=bool))),
                         dtype=np.intp)

    def count_rank_tie(ranks):
        cnt = np.bincount(ranks).astype("int64", copy=False)
        cnt = cnt[cnt > 1]
        return (int((cnt * (cnt - 1) // 2).sum()), int((cnt * (cnt - 1.) * (cnt - 2)).sum()),
                int((cnt * (cnt - 1.) * (2 * cnt + 5)).sum()))

    size = x.size
    perm = np.argsort(y, kind="stable")
    x, y = x[perm], y[perm]
    y = dense(y)
    perm = np.argsort(x, kind="stable")
    x, y = x[perm], y[perm]
    x = dense(x)
    xl, yl = x.tolist(), y.tolist()
    dis = _kendall_dis(xl, yl)
    obs = [True] + [xl[i + 1] != xl[i] or yl[i + 1] != yl[i] for i in range(size - 1)] + [True]
    marks = [i for i, v in enumerate(obs) if v]
    ntie = sum((b - a) * (b - a - 1) // 2 for a, b in zip(marks[:-1], marks[1:]))
    xtie, x0, x1 = count_rank_tie(x)
    ytie, y0, y1 = count_rank_tie(y)
    tot = (size * (size - 1)) // 2
    if xtie == tot or ytie == tot:
        nan = _sq(np.full((), np.nan, dtype=np.result_type(x, y, 1.0)))
        return _correlation_result(nan, nan, nan)
    con_minus_dis = tot - xtie - ytie + ntie - 2 * dis
    if variant == "b":
        tau = con_minus_dis / np.sqrt(tot - xtie) / np.sqrt(tot - ytie)
    elif variant == "c":
        minclasses = min(len(set(xl)), len(set(yl)))
        tau = 2 * con_minus_dis / (size ** 2 * (minclasses - 1) / minclasses)
    else:
        raise ValueError("Unknown `variant` '%s' specified. `variant` must be 'b' or 'c'." % (variant,))
    tau = np.minimum(1., max(-1., tau))
    if method == "exact" and (xtie != 0 or ytie != 0):
        raise ValueError("Ties found; exact method cannot be used.")
    if method == "auto":
        if (xtie == 0 and ytie == 0) and (size <= 33 or min(dis, tot - dis) <= 1):
            method = "exact"
        else:
            method = "asymptotic"
    if xtie == 0 and ytie == 0 and method == "exact":
        pvalue = _kendall_p_exact(size, tot - dis, alternative)
    elif method == "asymptotic":
        m = size * (size - 1.)
        var = ((m * (2 * size + 5) - x1 - y1) / 18 + (2 * xtie * ytie) / m + x0 * y0 / (9 * m * (size - 2)))
        z = con_minus_dis / np.sqrt(var)
        pvalue = _get_pvalue(z, lambda v: _sc.ndtr(v), lambda v: _sc.ndtr(-v), alternative)
    else:
        raise ValueError("Unknown `method` '%s' specified.  `method` must be'auto', 'exact' or 'asymptotic'."
                         % (method,))
    return _correlation_result(np.float64(tau), np.float64(pvalue), np.float64(tau))


def kendalltau(x, y, *, nan_policy="propagate", method="auto", variant="b", alternative="two-sided", axis=None,
               keepdims=False):
    """Kendall's tau (variant 'b' or 'c') and its p-value (method 'auto', 'exact' (no ties) or 'asymptotic'), as
    SciPy 1.18's: the pairs' discordances counted exactly, the exact null distribution's recurrence, ties' variance
    correction; axis None by default (both flattened), an int or a tuple, nan_policy, keepdims"""
    x, y = _promote_float(x, y)
    dtype = x.dtype
    kwds = {"method": method, "variant": variant, "alternative": alternative}
    res = _axis_nan_policy(_kendalltau, _correlation_result, [x, y], kwds, axis, nan_policy, keepdims, n_out=3,
                           paired=True, too_small=1, vectorized=False,
                           unpack=lambda r, _: (r.statistic, r.pvalue, r.correlation), objects=True)
    vals = []
    for v in (res.statistic, res.pvalue, res.statistic):
        v = np.asarray(v, dtype=dtype)
        vals.append(_sq(v))
    return _correlation_result(*vals)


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


def _pack_linregress(slope, intercept, rvalue, pvalue, stderr, intercept_stderr):
    return LinregressResult(slope, intercept, rvalue, pvalue, stderr, intercept_stderr=intercept_stderr)


def _linregress(x, y, axis=-1, alternative="two-sided"):
    """SciPy's linregress body, along the last axis, its formulas in their order in the samples' floating type"""
    x, y = _promote_float(x, y)
    dt = x.dtype
    if dt.kind == "c":
        raise TypeError("ufunc 'stdtr' not supported for the input types, and the inputs could not be safely coerced to "
                        "any supported types according to the casting rule ''safe''")
    if dt not in (np.dtype(np.float32), np.dtype(np.float64)):
        raise NotImplementedError("scipy.stats.linregress: %s samples are not supported in Sagebrush (give float32 or "
                                  "float64)" % dt)
    TINY = 1.0e-20
    n = x.shape[-1]
    xmean = np.mean(x, axis=-1, keepdims=True)
    ymean = np.mean(y, axis=-1, keepdims=True)
    with np.errstate(all="ignore"):
        x_ = _demean(x, xmean, -1)
        y_ = _demean(y, ymean, -1, precision_warning=False)
        xmean = np.squeeze(xmean, axis=-1)
        ymean = np.squeeze(ymean, axis=-1)
        ssxm = _vecdot(x_, x_) / n
        ssym = _vecdot(y_, y_) / n
        ssxym = _vecdot(x_, y_) / n
        degenerate = (ssxm == 0.0) | (ssym == 0.0)
        nan = np.asarray(np.nan, dtype=ssxym.dtype)
        r = np.where(~degenerate, np.clip(ssxym / np.sqrt(ssxm * ssym), -1.0, 1.0), np.where(ssxym == 0, nan, 0.0))
        r = np.asarray(r, dtype=ssxym.dtype)
        slope = ssxym / ssxm
        intercept = ymean - slope * xmean
        df = n - 2
        t = r * np.sqrt(df / ((1.0 - r + TINY) * (1.0 + r + TINY)))
        dft = np.asarray(df, dtype=t.dtype)
        prob = np.asarray(_get_pvalue(t, lambda v: _stdtr(dft, v), lambda v: _stdtr(dft, -v), alternative))
        slope_stderr = np.sqrt((1 - r ** 2) * ssym / ssxm / df)
        intercept_stderr = slope_stderr * np.sqrt(ssxm + xmean ** 2)
    outs = []
    for o in (slope, intercept, r, prob, slope_stderr, intercept_stderr):
        o = np.asarray(o, dtype=dt)
        outs.append(_sq(o))
    return LinregressResult(*outs[:5], intercept_stderr=outs[5])


def _t_cdf1(tv, dv):
    """float(scipy.stats.t.cdf(tv, dv)) for a float tv (not NaN) and dv > 0 (not NaN), as its general evaluation
    gives it (loc 0 and scale 1, so z = tv): 0 and 1 at the infinities, else t's _cdf on the one point"""
    import scipy.stats as st
    if tv == _INF:
        return 1.0
    if tv == -_INF:
        return 0.0
    return float(st.t._cdf(np.array([tv], dtype=float), np.array([dv], dtype=float))[0])


def _stdtr1(df, t):
    """_stdtr(df, t) for a 0-d float64 df and a float64 scalar t"""
    tv, dv = float(t), float(df)
    return np.float64(_NAN if (dv <= 0 or tv != tv or dv != dv) else _t_cdf1(tv, dv))


def _linregress_1d(x, y, alternative):
    """linregress's general path (_axis_nan_policy, then _linregress) for two plain 1-d samples, step for step, or
    None where it declines: _vecdot of two 1-d arrays is their _blas_dot, _stdtr of a scalar is _stdtr1"""
    with np.errstate(all="ignore"):
        s = _fast_samples(x, y)
        if s is None:
            return None
        x, y, n, xmean, ymean = s
        TINY = 1.0e-20
        x_ = x - xmean
        # (_demean's catastrophic cancellation, whose warning the general path gives (n > 1 here))
        if np.max(np.abs(x_)) / np.abs(xmean) < np.finfo(_F64).eps * 10:
            return None
        y_ = y - ymean
        # (the means as the general path's np.squeeze leaves them, 0-d arrays)
        xmean = np.asarray(xmean)
        ymean = np.asarray(ymean)
        ssxm = _blas_dot(x_, x_) / n
        ssym = _blas_dot(y_, y_) / n
        ssxym = _blas_dot(x_, y_) / n
        degenerate = (ssxm == 0.0) | (ssym == 0.0)
        nan = np.asarray(np.nan, dtype=ssxym.dtype)
        r = np.where(~degenerate, np.clip(ssxym / np.sqrt(ssxm * ssym), -1.0, 1.0), np.where(ssxym == 0, nan, 0.0))
        r = np.asarray(r, dtype=ssxym.dtype)
        slope = ssxym / ssxm
        intercept = ymean - slope * xmean
        df = n - 2
        t = r * np.sqrt(df / ((1.0 - r + TINY) * (1.0 + r + TINY)))
        dft = np.asarray(df, dtype=t.dtype)
        prob = np.asarray(_get_pvalue(t, lambda v: _stdtr1(dft, v), lambda v: _stdtr1(dft, -v), alternative))
        slope_stderr = np.sqrt((1 - r ** 2) * ssym / ssxm / df)
        intercept_stderr = slope_stderr * np.sqrt(ssxm + xmean ** 2)
    outs = [_sq(np.asarray(o, dtype=_F64)) for o in (slope, intercept, r, prob, slope_stderr, intercept_stderr)]
    return LinregressResult(*outs[:5], intercept_stderr=outs[5])


def linregress(x, y, alternative="two-sided", *, axis=0, nan_policy="propagate", keepdims=False):
    """The least-squares line through (x, y), with r, the p-value of a zero slope (t on n - 2 degrees of
    freedom) and the standard errors of the slope and the intercept, as SciPy's (paired samples broadcast against
    each other, each slice along axis: an int, a tuple or None): its formulas in their order, in the samples'
    floating type (float32 stays float32, its sums of products as OpenBLAS's sdot); its sample checks (a NaN under
    nan_policy, too small a sample's SmallSampleWarning and NaNs)."""
    if type(axis) is int and axis == 0 and type(nan_policy) is str and nan_policy == "propagate" and keepdims is False:
        fast = _linregress_1d(x, y, alternative)
        if fast is not None:
            return fast
    from decimal import Decimal
    from fractions import Fraction
    if nan_policy not in ("propagate", "omit", "raise"):
        raise ValueError("nan_policy must be one of {'propagate', 'raise', 'omit'}.")
    xr, yr = np.asarray(x), np.asarray(y)
    # (the samples' shapes first, as SciPy's decorator broadcasts them: axis=None ravels each on its own, sizes that
    # differ then fine only where one is at most one value (too small a sample))
    if axis is None:
        xs, ys = xr.reshape(-1), yr.reshape(-1)
        short = xs.size != ys.size and min(xs.size, ys.size) <= 1
    else:
        xs, ys, short = xr, yr, False
    try:
        n = min(xs.size, ys.size) if short else int(np.prod(np.broadcast_shapes(xs.shape, ys.shape)))
    except ValueError:
        raise ValueError("Array shapes are incompatible for broadcasting.") from None
    # (SciPy's for a sample NumPy makes an object array: a None fails in the mean's sum, a Decimal or a Fraction in
    # the dtype check, as any other object array)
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
    if xr.dtype.kind == "O" or yr.dtype.kind == "O":
        raise AttributeError("'numpy.dtypes.ObjectDType' object has no attribute 'dtype'")
    if xr.dtype.kind in "US":
        xr = xr.astype(float)
    if yr.dtype.kind in "US":
        yr = yr.astype(float)
    return _axis_nan_policy(_linregress, _pack_linregress, [xr, yr], {"alternative": alternative}, axis, nan_policy,
                            keepdims, n_out=6, paired=True, too_small=1,
                            unpack=lambda r, _: tuple(r) + (r.intercept_stderr,))


# ------------------------------------------------------------------ tests

def ttest_ind(a, b, axis=0, equal_var=True, nan_policy="propagate", permutations=None, random_state=None,
              alternative="two-sided", trim=0, method=None, *, keepdims=False):
    """the t-test of two independent samples' means: pooled variance (equal_var) or Welch's, trim > 0 Yuen's on
    trimmed means and Winsorized variances, as SciPy's, in the samples' type; the p-value from t on its degrees of
    freedom; axis an int, a tuple or None (the samples flattened), nan_policy, keepdims"""
    if permutations is not None or method is not None:
        raise NotImplementedError("scipy.stats.ttest_ind: permutations and method are not supported in Sagebrush")
    parsed = _parse_strings([a, b])
    policy = {}
    if parsed is not None:
        # (SciPy looks for no NaN in strings)
        a, b = parsed
        _check_nan_policy(nan_policy)
        nan_policy, policy = "propagate", {"nan_propagation": False}
    # (the sixth output, SciPy's integer code of the alternative, makes the results of samples taken slice by slice
    # float64, float32 samples' too)
    return _axis_nan_policy(_ttest_ind, lambda *r: TtestResult(*r[:5], alternative), [a, b],
                            {"equal_var": equal_var, "alternative": alternative, "trim": trim}, axis, nan_policy,
                            keepdims, n_out=6, big=True, **policy)


def _ttest_ind(a, b, equal_var=True, alternative="two-sided", trim=0, axis=-1):
    """SciPy's ttest_ind body, along the last axis: (statistic, pvalue, df, estimate, standard error,
    the alternative's code)"""
    a, b = _promote_float(a, b)
    if not 0 <= trim < .5:
        raise ValueError("Trimming percentage should be 0 <= `trim` < .5.")
    with np.errstate(divide="ignore", invalid="ignore"):
        (v1, m1, n1), (v2, m2, n2) = _ttest_moments(a, trim), _ttest_moments(b, trim)
        if equal_var:
            # (a sample of one adds no squared deviations: its (n - 1) v is 0, so the pooled variance is defined)
            v1 = np.zeros_like(v1) if n1 == 1 else v1
            v2 = np.zeros_like(v2) if n2 == 1 else v2
            df = n1 + n2 - 2.0
            svar = ((n1 - 1) * v1 + (n2 - 1) * v2) / np.float64(df).astype(v1.dtype)
            se = np.sqrt(svar * (1.0 / n1 + 1.0 / n2))
            df = np.asarray(df, dtype=se.dtype)
        else:
            vn1, vn2 = v1 / n1, v2 / n2
            # (n - 1 = 0: an infinite or undefined term, as NumPy's, not Python's error)
            d1, d2 = (np.asarray(n - 1, dtype=v1.dtype) for n in (n1, n2))
            df = (vn1 + vn2) ** 2 / (vn1 ** 2 / d1 + vn2 ** 2 / d2)
            # (an undefined df: both variances zero, where df doesn't matter)
            df = np.where(np.isnan(df), np.asarray(1.0, dtype=df.dtype), df)
            se = np.sqrt(vn1 + vn2)
        d = m1 - m2
        t = d / se
    df = np.broadcast_to(df, np.shape(t))
    p = _get_pvalue(t, lambda v: _stdtr(df, v), lambda v: _stdtr(df, -v), alternative)
    code = np.full(np.shape(t), {"less": -1, "two-sided": 0, "greater": 1}[alternative])
    return tuple(_sq(np.asarray(v)) for v in (t, p, df, d, se, code))


def _ttest_moments(a, trim):
    """(variance, mean, count) of a sample along the last axis: with trim, SciPy's _ttest_trim_var_mean_len: the
    Winsorized variance, the trimmed mean and the count left"""
    n = a.shape[-1]
    if trim == 0:
        return np.asarray(_central_var(a, 1)), np.mean(a, axis=-1), n
    # (each in the sample's memory layout, as NumPy's sort and copy: their sums round in its order)
    a = _lay(np.sort(a, axis=-1), a)
    g = int(n * trim)
    if g == 0:
        v = _central_var(a, 1)
    else:
        # (Winsorized in place: SciPy's trimmed mean is of these values too, so its rounding is of their order)
        nan = np.any(np.isnan(a), axis=-1)  # (NaNs sort last, so they'd be Winsorized away)
        a[..., :g] = a[..., g:g + 1]
        a[..., -g:] = a[..., -g - 1:-g]
        v = np.where(nan, np.asarray(np.nan, dtype=a.dtype), _central_var(a, 2 * g + 1))
    return np.asarray(v), _trim_mean(a, trim), n - 2 * g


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


BartlettResult = _namedtuple("BartlettResult", ["statistic", "pvalue"])
FlignerResult = _namedtuple("FlignerResult", ["statistic", "pvalue"])


def _anp_shapes(shapes, axis):
    """SciPy's _broadcast_shapes: the shapes broadcast against each other except along axis (validated as SciPy's:
    integers, in range, distinct); each sample's own shape with its axis lengths kept (axis None: one shape)"""
    if axis is not None:
        msg = "`axis` must be an integer, a tuple of integers, or `None`."
        items = np.atleast_1d(axis).tolist() if isinstance(axis, np.ndarray) else list(axis) if isinstance(axis, (tuple, list)) else [axis]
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
    """SciPy's _add_reduced_axes: with keepdims, each output (but a Python int) through array_api_extra's
    expand_dims, which takes an int or a tuple (a list or an array axis fails there, as in SciPy)"""
    if not keepdims:
        return list(res)
    out = []
    for o in res:
        if type(o) is int:
            out.append(o)
            continue
        axis = reduced_axes if isinstance(reduced_axes, tuple) else (reduced_axes,)
        ndim = np.ndim(o) + len(axis)
        if axis != () and (min(axis) < -ndim or max(axis) >= ndim):
            raise IndexError("a provided axis position is out of bounds for array of dimension %d" % np.ndim(o))
        axis = tuple(dim % ndim for dim in axis)
        if len(set(axis)) != len(axis):
            raise ValueError("Duplicate dimensions specified in `axis`.")
        out.append(np.expand_dims(o, axis=axis))
    return out


def _axis_nan_policy(fn, result, samples, kwds, axis, nan_policy, keepdims, n_out=2, *, paired=False, too_small=0,
                     nan_propagation=True, vectorized=True, unpack=None, big=False, objects=False):
    """SciPy's _axis_nan_policy decorator for a function fn(*samples, axis=-1, **kwds) of the samples' last axis
    (axis: an int, a tuple or None), its result object result(*outputs) (unpack(res, n_out): its outputs, by
    default the result itself): paired samples broadcast whole (unpaired: except along axis); a sample of at most
    too_small values along the axis gives NaNs (with SmallSampleWarning), as does a slice with a NaN under
    nan_policy 'propagate' (unless nan_propagation is False: fn handles them); 'omit' drops each slice's NaNs (paired:
    a NaN in either sample drops the pair); fn called on the whole arrays when vectorized and no slice needs it,
    else on each slice. big: fn's arithmetic on integers is float64's from its first step, so samples of integers beyond
    2**53 are taken as float64 (else refused: a comparison or difference of the integers themselves would be lost).
    objects: SciPy's fn takes samples of objects"""
    import warnings
    if unpack is None:
        def unpack(res, _):
            return res
    args = [(_sample(s) if big or s is None else np.asarray(s)) if s is None or np.iterable(s) else s for s in samples]
    if args:
        dtype = np.result_type(*args)
        samples = [np.atleast_1d(np.asarray(s, dtype=dtype)) for s in args]
    reduced_axes = axis
    if axis is None:
        if samples:
            reduced_axes = tuple(range(max(s.ndim for s in samples)))
        samples = [s.reshape(-1) for s in samples]
    elif samples:
        if paired:
            shape = _anp_shapes([s.shape for s in samples], None)
            shapes = [shape] * len(samples)
        else:
            shapes = _anp_shapes([s.shape for s in samples], axis)
        samples = [np.broadcast_to(s, sh) for s, sh in zip(samples, shapes)]
        ax = (axis,) if np.isscalar(axis) else axis
        n = len(ax)  # (a 0-d array axis: TypeError, as SciPy's)
        samples = [np.moveaxis(s, ax, tuple(range(-n, 0))) for s in samples]
        # (one axis: the moved view itself, its layout kept, as NumPy's reshape to the same shape)
        samples = [s if n == 1 else s.reshape(s.shape[:-n] + (int(np.prod(s.shape[-n:])),)) for s in samples]
    if samples and samples[0].dtype.kind == "O" and not objects:
        for s in samples:
            _anp_contains_nan(s, nan_policy)  # (nan_policy 'raise': a NaN's ValueError first, as SciPy's)
        _no_objects(samples[0])
    nan_dtype = np.result_type(*samples, 1.0) if samples else np.dtype(np.float64)
    check_nan = nan_policy != "propagate" or nan_propagation

    def nans(shape=n_out):
        return np.full(shape, np.nan, dtype=nan_dtype)

    def is_too_small(ss):
        return any(s.shape[-1] <= too_small for s in ss)

    def remove_nans(ss):
        if not paired:
            return [s[~np.isnan(s)] for s in ss]
        bad = np.isnan(ss[0])
        for s in ss[1:]:
            bad = bad | np.isnan(s)
        out = []
        for s in ss:
            if s.shape != bad.shape:
                raise IndexError("boolean index did not match indexed array along axis 0; size of axis is %d but size "
                                 "of corresponding boolean axis is %d" % (s.shape[0], bad.shape[0]))
            out.append(s[~bad])
        return out

    def finish(res):
        return result(*_anp_add_axes(res, reduced_axes, keepdims))

    if all(s.ndim <= 1 for s in samples):
        has = [_anp_contains_nan(s, nan_policy) for s in samples] if check_nan else [False] * len(samples)
        if any(has) and nan_policy == "propagate" and nan_propagation:
            r = nans()
            return finish([r[i] for i in range(n_out)])
        msg = _TOO_SMALL_1D
        if any(has) and nan_policy == "omit":
            samples = remove_nans(samples)
            msg = _TOO_SMALL_1D_OMIT
        if is_too_small(samples):
            warnings.warn(msg, SmallSampleWarning, stacklevel=3)
            r = nans()
            return finish([r[i] for i in range(n_out)])
        return finish(unpack(fn(*samples, **kwds), n_out))

    if any(s.size == 0 for s in samples):
        shape = list(_anp_shapes([s.shape for s in samples], [-1])[0])
        del shape[-1]
        size = int(np.prod(shape))
        if is_too_small(samples) or size == 0:
            if is_too_small(samples) and size != 0:
                warnings.warn(_TOO_SMALL_ND, SmallSampleWarning, stacklevel=3)
            return finish([nans(tuple(shape)) for _ in range(n_out)])

    lengths = [s.shape[-1] for s in samples]
    if paired:
        shape = _anp_shapes([s.shape for s in samples], None)
        shapes = [shape] * len(samples)
    else:
        shapes = _anp_shapes([s.shape for s in samples], [-1])
    x = np.concatenate([np.broadcast_to(s, sh) for s, sh in zip(samples, shapes)], axis=-1)
    has = _anp_contains_nan(x, nan_policy) if check_nan else False
    if vectorized and not has:
        return finish(unpack(fn(*samples, axis=-1, **kwds), n_out))
    # (one call a slice, each slice's samples split from the concatenation)
    rest = x.shape[:-1]
    splits = np.cumsum(lengths).tolist()
    outs = []
    for row in x.reshape(int(np.prod(rest)), x.shape[-1]):
        ss = [row[a:b] for a, b in zip([0] + splits[:-1], splits)]
        if has and nan_policy == "omit":
            ss = remove_nans(ss)
            if is_too_small(ss):
                warnings.warn(_TOO_SMALL_ND_OMIT, SmallSampleWarning, stacklevel=3)
                outs.append(nans())
                continue
        elif has and nan_policy == "propagate" and nan_propagation and bool(np.isnan(row).any()):
            outs.append(nans())
            continue
        elif is_too_small(ss):
            outs.append(nans())
            continue
        outs.append(np.asarray(tuple(unpack(fn(*ss, **kwds), n_out))))
    out = np.empty((len(outs), n_out), dtype=outs[0].dtype)
    for i, o in enumerate(outs):
        out[i] = o
    res = [out[:, j].reshape(rest) for j in range(n_out)]
    return finish(res)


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
            if x.dtype == np.float32:
                a, b = np.float32(n), np.float32(d)
                vals = []
                for v in x[fin]:
                    ax = a * v
                    if ax > b:
                        vals.append(_ibeta32(b / 2, a / 2, b / (b + ax), False))
                    else:
                        vals.append(_ibeta32(a / 2, b / 2, ax / (b + ax), True))
                out[fin] = vals
            else:
                out[fin] = st.f.sf(xf[fin], n, d)
    out = out.astype(np.float32 if x.dtype == np.float32 else np.float64)
    return _sq(out)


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
    return _sq(out)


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
    W = _sq(W)
    return W, pval


def levene(*samples, center="median", proportiontocut=0.05, axis=0, nan_policy="propagate", keepdims=False):
    """Levene's test for equal variances (center 'median': Brown and Forsythe's, 'mean': Levene's, 'trimmed'), as
    SciPy's: W = (N - k)/(k - 1) sum n_i (Z_i. - Z..)^2 / sum sum (Z_ij - Z_i.)^2, Z_ij = |Y_ij - center_i|, in the
    samples' dtype; the p-value F's upper tail on (k - 1, N - k); along axis (an int, a tuple or None), one test a
    slice"""
    return _axis_nan_policy(_levene, LeveneResult, samples, {"center": center, "proportiontocut": proportiontocut},
                            axis, nan_policy, keepdims, big=True)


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
    T = _sq(T)
    return T, pvalue


def bartlett(*samples, axis=0, nan_policy="propagate", keepdims=False):
    """Bartlett's test for equal variances, as SciPy's: T = ((N - k) log s_p^2 - sum (n_i - 1) log s_i^2) / (1 +
    (sum 1/(n_i - 1) - 1/(N - k))/(3 (k - 1))), the p-value chi-squared's upper tail on k - 1 degrees of freedom;
    along axis (an int, a tuple or None), one test a slice"""
    return _axis_nan_policy(_bartlett, BartlettResult, samples, {}, axis, nan_policy, keepdims, big=True)


def _fligner(*samples, center="median", proportiontocut=0.05, axis=-1):
    if center not in ("mean", "median", "trimmed"):
        raise ValueError("center must be 'mean', 'median' or 'trimmed'.")
    k = len(samples)
    if k < 2:
        raise ValueError("Must provide at least two samples.")
    dtype = np.result_type(*samples, 1.0)
    # (astype keeps each sample's memory layout, order 'K', as NumPy's: a mean along a strided axis then sums in
    # NumPy's order)
    samples = [_k_order(s.astype(dtype), s) for s in samples]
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
    parsed = _parse_strings(samples)
    policy = {}
    if parsed is not None:
        # (as ttest_ind: SciPy looks for no NaN in strings)
        samples = parsed
        _check_nan_policy(nan_policy)
        nan_policy, policy = "propagate", {"nan_propagation": False}
    return _axis_nan_policy(_fligner, FlignerResult, samples, {"center": center, "proportiontocut": proportiontocut},
                            axis, nan_policy, keepdims, big=True, **policy)


# ------------------------------------------------------------------ Pearson's chi-squared test

Power_divergenceResult = _namedtuple("Power_divergenceResult", ["statistic", "pvalue"])


def _chisquare(obs, exp=None, axis=-1, ddof=0, sum_check=True):
    from scipy.stats import chi2
    # Include ddof in xp_promote, keeping Python scalars weak.
    dtype = np.result_type(obs, ddof, 1.)
    obs = np.asarray(obs, dtype=dtype)
    if exp is None:
        exp = np.mean(obs, axis=axis, keepdims=True)
    else:
        exp = np.asarray(exp, dtype=dtype)
        obs, exp = np.broadcast_arrays(obs, exp)
        if sum_check:
            a = np.sum(obs.astype(float), axis=axis, keepdims=True)
            b = np.sum(exp, axis=axis, keepdims=True)
            with np.errstate(invalid="ignore", divide="ignore"):
                diff = np.abs(a - b) / np.minimum(a, b)
            if np.any(diff > np.finfo(obs.dtype).eps**.5):
                raise ValueError("The observed and expected frequencies must have matching sums.")
    stat = np.sum((obs - exp)**2 / exp, axis=axis)
    df = obs.shape[axis] - 1 - np.asarray(ddof, dtype=dtype)
    # (no degrees of freedom left: all the mass at 0, where the public chi2.sf has no distribution)
    p = np.where((df == 0) & (stat > 0), 0., chi2.sf(stat, df)).astype(dtype)
    return _scalar_or(np.asarray(stat)), _scalar_or(p)


def chisquare(f_obs, f_exp=None, ddof=0, axis=0, *, sum_check=True, nan_policy="propagate", keepdims=False):
    samples = [f_obs] if f_exp is None else [f_obs, f_exp]
    return _axis_nan_policy(_chisquare, Power_divergenceResult, samples, {"ddof": ddof, "sum_check": sum_check},
                            axis, nan_policy, keepdims, paired=True, too_small=-1)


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
    chi-squared's upper tail on 2 degrees of freedom, as SciPy's: in the sample's type; axis None by default (the
    sample flattened), an int or a tuple, nan_policy, keepdims"""
    return _axis_nan_policy(_jarque_bera, SignificanceResult, [x], {}, axis, nan_policy, keepdims, big=True)


def _jarque_bera(x, axis=-1):
    # (the skewness and kurtosis of the deviations, as SciPy's)
    d = x - _xp_mean(x, axis=-1, keepdims=True)
    s, k = _skew(d), _kurtosis(d)
    jb = np.asarray(x.shape[-1], dtype=d.dtype) / 6 * (s ** 2 + k ** 2 / 4)
    return _sq(jb), _chdtrc(np.asarray(2, dtype=d.dtype), jb)


def describe(a, axis=0, ddof=1, bias=True, nan_policy="propagate"):
    """(nobs, (min, max), mean, variance (ddof), skewness, kurtosis (Fisher's)), as SciPy's: the smallest and largest
    in the sample's own type, the rest in its arithmetic (float64 for integers)"""
    given, a = a, _sample(a)
    # (the extrema of integers that only float64 holds here: from the integers themselves, below)
    big = a.dtype.kind == "f" and a.size and isinstance(given, (list, tuple, range)) and np.max(np.abs(a)) >= 2 ** 53 and _big_ints(given)
    if axis is None:
        a = a.reshape(-1)
    ax = 0 if axis is None else axis
    if a.ndim == 0:
        a = a.reshape(1)
    nan = _anp_contains_nan(a, nan_policy)
    if a.size == 0:
        raise ValueError("The input must not be empty.")
    if not -a.ndim <= ax < a.ndim:
        # (SciPy's errors for an axis out of range: NumPy's AxisError on its masked path, else NumPy's IndexError
        # indexing the shape)
        if nan and nan_policy == "omit":
            raise AxisError("axis %d is out of bounds for array of dimension %d" % (ax, a.ndim))
        raise IndexError("index %d is out of bounds for axis 0 with size %d" % (ax, a.ndim))
    _no_objects(a)
    if nan and nan_policy == "omit":
        if a.dtype.kind == "c":
            raise NotImplementedError("scipy.stats.describe: nan_policy='omit' for complex samples with NaNs is not supported in Sagebrush")
        return _describe_masked(*_array(a, ax), ddof, bias)
    a = np.moveaxis(a, ax, -1)
    mm = _big_extrema(given, axis) if big else (np.min(a, axis=-1), np.max(a, axis=-1))
    a, = _promote_float(a)
    n = np.int64(a.shape[-1])
    return DescribeResult(n, mm, np.mean(a, axis=-1), _sq(_central_var(a, ddof)), skew(a, -1, bias), kurtosis(a, -1, bias=bias))


def _big_extrema(given, axis):
    """the smallest and largest, along axis (None: of all), of (nested) sequences of integers beyond 2**53, exact in
    NumPy's type for them"""
    raw = np.array(_ints(given), dtype=object)
    values = raw.reshape(-1).tolist()
    lo, hi = min(values), max(values)
    if hi >= 2 ** 63 and lo < 0:
        t = np.float64  # (int64 and uint64: float64 in NumPy too)
    else:
        t = np.uint64 if hi >= 2 ** 63 else np.int64
    if axis is None or raw.ndim == 1:
        return t(lo), t(hi)
    raw = np.moveaxis(raw, axis, -1)
    rows, shape = raw.reshape(-1, raw.shape[-1]).tolist(), raw.shape[:-1]
    try:
        return tuple(np.array([f(row) for row in rows], dtype=t).reshape(shape) for f in (min, max))
    except NotImplementedError:  # (Sagebrush's integer arrays don't hold them)
        raise NotImplementedError("scipy.stats.describe: extrema do not fit exact integer array storage") from None


def _ints(s):
    return [_ints(v) for v in s] if isinstance(s, (list, tuple, range)) else int(s)


def _central_var(a, ddof):
    """SciPy's _var along the last axis: the second central moment times n / (n - ddof), so a ddof of n is inf (nan
    for a constant slice) and a larger ddof is negative (-0.0 for a constant slice)"""
    v = _moment(a, 2, np.mean(a, axis=-1, keepdims=True))
    if ddof != 0:
        n = np.asarray(a.shape[-1], dtype=a.dtype)
        v = np.asarray(v * (n / (n - ddof)), dtype=v.dtype)
    return v


def _describe_masked(arr, shape, ddof, bias):
    """describe of a sample with NaNs under nan_policy='omit', as SciPy's: scipy.stats.mstats.describe of the
    NaNs masked. Each slice has its own count. A constant slice (m2 at most (1e-15 mean)^2, NumPy's resolution)
    has skewness 0 and kurtosis -3, corrected (bias=False) only where it isn't constant and n > 2 (skewness) or
    n > 3 (kurtosis). What SciPy masks (a slice with no finite value; a variance of count <= ddof) is nan here, in
    plain arrays: Sagebrush has no masked arrays. A scalar variance (a 1-d sample, or axis=None) is masked only
    where count - ddof is 0, as numpy.ma's: below it, the sum of squares divided by count - ddof."""
    invalid = ~np.isfinite(arr)
    mask = np.all(invalid, axis=-1)
    nan = arr.dtype.type(_NAN)
    mins = np.where(mask, nan, np.min(np.where(invalid, np.inf, arr), axis=-1))[()]
    maxs = np.where(mask, nan, np.max(np.where(invalid, -np.inf, arr), axis=-1))[()]
    # The sums are SciPy's: over whole slices, zero where masked, the sample's own in its dtype, then divided by the
    # integer counts.
    n = np.asarray(np.sum(~invalid, axis=-1))
    total = lambda v: np.asarray(np.sum(_lay(np.where(invalid, v.dtype.type(0), v), arr), axis=-1))
    with np.errstate(all="ignore"):
        mean = np.asarray(total(arr) / n)
        d = np.where(invalid, 0.0, arr - mean[..., None])
        d2 = d ** 2
        squares = total(d2)
        m2, m3, m4 = squares / n, total(d2 * d) / n, total(d2 ** 2) / n
        free = n - ddof
        # (a scalar result, as numpy.ma's: masked only where count - ddof is 0; below it, the sum of squares divided by
        # count - ddof, a negative number (-0.0 for a single value))
        var = np.where(mask | (free == 0 if shape == () else free <= 0), _NAN, squares / free)
        flat = m2 <= (1e-15 * mean) ** 2
        sk, ku = m3 / m2 ** 1.5, m4 / m2 ** 2.0
        if not bias:
            sk = np.where(n > 2, np.sqrt((n - 1.0) * n) / (n - 2.0) * m3 / m2 ** 1.5, sk)
            ku = np.where(n > 3, 1.0 / (n - 2) / (n - 3) * ((n * n - 1.0) * m4 / m2 ** 2.0 - 3 * (n - 1) ** 2.0) + 3.0, ku)
        sk = np.where(mask, _NAN, np.where(flat, 0.0, sk))
        ku = np.where(mask, _NAN, np.where(flat, 0.0, ku) - 3)
    return DescribeResult(n[()], (mins, maxs), mean[()], var[()], sk[()], ku[()])


def _le(a, b):
    """a <= b, NumPy's order for complex values too (lexicographic: the real parts, then the imaginary ones)"""
    a, b = np.asarray(a), np.asarray(b)
    if a.dtype.kind != "c" and b.dtype.kind != "c":
        return a <= b
    return (a.real < b.real) | ((a.real == b.real) & (a.imag <= b.imag))


def _gt0(a):
    """a > 0, NumPy's order for complex a too"""
    a = np.asarray(a)
    if a.dtype.kind != "c":
        return a > 0
    return (a.real > 0) | ((a.real == 0) & (a.imag > 0))


def _xp_mean(x, axis=None, keepdims=False, nan_policy="propagate"):
    """SciPy's _xp_mean without weights: the mean along axis (an int, a tuple or None); nan_policy 'omit' as the
    weighted mean with the NaNs' weights 0 (SmallSampleWarning for a slice of NaNs only)"""
    import warnings
    if x.size == 0:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            with np.errstate(all="ignore"):
                res = np.mean(x, axis=axis, keepdims=keepdims)
        if np.size(res) != 0:
            warnings.warn(_TOO_SMALL_1D if (x.ndim == 1 or axis is None) else _TOO_SMALL_ND, SmallSampleWarning,
                          stacklevel=2)
        return res
    contains_nan = _anp_contains_nan(x, nan_policy)
    if nan_policy == "omit" and contains_nan:
        nan_mask = np.isnan(x)
        if np.any(np.all(nan_mask, axis=axis)):
            warnings.warn(_TOO_SMALL_1D_OMIT if (x.ndim == 1 or axis is None) else _TOO_SMALL_ND_OMIT,
                          SmallSampleWarning, stacklevel=2)
        weights = np.where(nan_mask, 0., np.ones_like(x))
        x = np.where(nan_mask, 0., x)
        norm = np.sum(weights, axis=axis)
        wsum = np.sum(x * weights, axis=axis)
        with np.errstate(divide="ignore", invalid="ignore"):
            res = np.asarray(wsum / norm)
        if keepdims:
            if axis is None:
                final_shape = (1,) * x.ndim
            else:
                axes = (axis,) if np.isscalar(axis) else axis
                final_shape = list(x.shape)
                for i in axes:
                    final_shape[i] = 1
            res = res.reshape(tuple(final_shape))
        return _sq(res)
    return np.mean(x, axis=axis, keepdims=keepdims)


def _xp_var(x, axis=None, correction=0, keepdims=False, nan_policy="propagate"):
    """SciPy's _xp_var: the mean of the squared deviations (|deviation|^2 for complex), times n / (n - correction)
    (NaN where n <= correction), n the slice's count less its NaNs under 'omit'"""
    mean = np.asarray(_xp_mean(x, axis=axis, keepdims=True, nan_policy=nan_policy))
    x = np.asarray(x, dtype=mean.dtype)
    x_mean = _demean(x, mean, axis)
    x_mean_conj = np.conj(x_mean) if x_mean.dtype.kind == "c" else x_mean
    var = np.asarray(_xp_mean(x_mean * x_mean_conj, axis=axis, keepdims=keepdims, nan_policy=nan_policy))
    if correction != 0:
        n = np.asarray(_count(x, axis), dtype=var.dtype)
        if nan_policy == "omit":
            nan_mask = np.isnan(x).astype(var.dtype)
            n = n - np.sum(nan_mask, axis=axis, keepdims=keepdims)
        nc = n - correction
        pos = _gt0(nc)
        with np.errstate(divide="ignore", invalid="ignore"):
            factor = np.where(pos, n / np.where(pos, nc, 1), np.nan)
        var = np.asarray(var * factor, dtype=var.dtype)
    return _sq(var)


def zscore(a, axis=0, ddof=0, nan_policy="propagate"):
    """(a - mean) / std (ddof) along axis (an int, a tuple or None), as SciPy's zscore (zmap of a against itself):
    in a's floating type (complex too), nan_policy, NaN where the standard deviation is below the mean's rounding"""
    import warnings
    scores = compare = _promote_float(a)[0]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", SmallSampleWarning)
        mn = _xp_mean(compare, axis=axis, keepdims=True, nan_policy=nan_policy)
        std = _xp_var(compare, axis=axis, correction=ddof, keepdims=True, nan_policy=nan_policy) ** 0.5
    with np.errstate(invalid="ignore", divide="ignore"):
        z = np.asarray(scores - mn) / std
    eps = np.finfo(z.dtype).eps
    with np.errstate(invalid="ignore"):
        zero = np.broadcast_to(_le(std, np.abs(eps * mn)), z.shape)
    if np.any(zero):
        z = np.where(zero, np.nan, z).astype(z.dtype, copy=False)
    return z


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
    def __init__(self, msg=None):
        self.args = ("Degenerate data encountered; results may not be reliable." if msg is None else msg,)


class ConstantInputWarning(DegenerateDataWarning):
    """SciPy's warning that an input is constant, so that a correlation is not defined
    (scipy.stats.ConstantInputWarning)"""
    def __init__(self, msg=None):
        self.args = ("All values in data are exactly equal; results may not be reliable." if msg is None else msg,)


class NearConstantInputWarning(DegenerateDataWarning):
    """SciPy's warning that an input is nearly constant, so that a correlation may be inaccurate
    (scipy.stats.NearConstantInputWarning)"""
    def __init__(self, msg=None):
        self.args = ("All values in data are nearly equal; results may not be reliable." if msg is None else msg,)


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
        return _sq(res)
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


# ------------------------------------------------------------------ tests of normality

SkewtestResult = _namedtuple("SkewtestResult", ["statistic", "pvalue"])
KurtosistestResult = _namedtuple("KurtosistestResult", ["statistic", "pvalue"])
NormaltestResult = _namedtuple("NormaltestResult", ["statistic", "pvalue"])
ShapiroResult = _namedtuple("ShapiroResult", ["statistic", "pvalue"])


def _skew_z(a):
    b = _skew(a)
    # On the vectorized path the axis wrapper passes short nonempty slices through.
    n = np.asarray(a.shape[-1] if a.shape[-1] >= 8 else np.nan, dtype=b.dtype)
    y = b * np.sqrt(((n + 1) * (n + 3)) / (6.0 * (n - 2)))
    beta2 = (3.0 * (n**2 + 27*n - 70) * (n+1) * (n+3) /
             ((n-2.0) * (n+5) * (n+7) * (n+9)))
    w2 = -1 + np.sqrt(2 * (beta2 - 1))
    delta = 1 / np.sqrt(0.5 * np.log(w2))
    alpha = np.sqrt(2.0 / (w2 - 1))
    # SciPy uses 1, including for an exactly symmetric sample.
    y = np.where(y == 0, 1., y)
    return delta * np.log(y / alpha + np.sqrt((y / alpha)**2 + 1))


def _kurtosis_z(a):
    b = _kurtosis(a, fisher=False)
    n = np.asarray(a.shape[-1] if a.shape[-1] >= 5 else np.nan, dtype=b.dtype)
    mean = 3.0 * (n-1) / (n+1)
    var = 24.0*n*(n-2)*(n-3) / ((n+1)*(n+1.)*(n+3)*(n+5))
    x = (b - mean) / var**0.5
    root = 6.0*(n*n-5*n+2)/((n+7)*(n+9)) * (6.0*(n+3)*(n+5) / (n*(n-2)*(n-3)))**0.5
    A = 6.0 + 8.0/root * (2.0/root + (1+4.0/root**2)**0.5)
    denom = 1 + x * (2/(A-4.0))**0.5
    term = np.sign(denom) * np.where(denom == 0, np.nan, ((1-2.0/A)/np.abs(denom))**(1/3))
    return (1 - 2/(9.0*A) - term) / (2/(9.0*A))**0.5


def _normality(a, kind, alternative="two-sided", axis=-1):
    with np.errstate(all="ignore"):
        if kind == "normal":
            z = _skew_z(a)**2 + _kurtosis_z(a)**2
            p = _chdtrc(np.asarray(2, dtype=z.dtype), z)
        else:
            z = _skew_z(a) if kind == "skew" else _kurtosis_z(a)
            p = _get_pvalue(z, _sc.ndtr, lambda x: _sc.ndtr(-x), alternative)
    return _sq(z), _sq(p)


def skewtest(a, axis=0, nan_policy="propagate", alternative="two-sided", *, keepdims=False):
    return _axis_nan_policy(_normality, SkewtestResult, [a], {"kind": "skew", "alternative": alternative},
                            axis, nan_policy, keepdims, too_small=7, big=True)


def kurtosistest(a, axis=0, nan_policy="propagate", alternative="two-sided", *, keepdims=False):
    return _axis_nan_policy(_normality, KurtosistestResult, [a], {"kind": "kurtosis", "alternative": alternative},
                            axis, nan_policy, keepdims, too_small=4, big=True)


def normaltest(a, axis=0, nan_policy="propagate", *, keepdims=False):
    return _axis_nan_policy(_normality, NormaltestResult, [a], {"kind": "normal"},
                            axis, nan_policy, keepdims, too_small=7, big=True)


def _swilk(x, axis=-1):
    # Royston's weights and normal approximation, as SciPy 1.18.1's _morestats._swilk.
    import warnings
    n = x.shape[-1]
    if n < 3:
        raise ValueError("Data must be at least length 3.")
    if n > 5000:
        warnings.warn("scipy.stats.shapiro: For N > 5000, computed p-value may not be accurate. Current N is %d." % n)
    y = _promote_float(np.sort(x, axis=-1) - x[..., n//2:n//2+1])[0]
    # NumPy sort keeps the order of the axes in memory. Column reductions
    # therefore use strided vecdot even after sorting and shifting.
    y = _lay(y, x)
    if n == 3:
        c = _math.sqrt(2) / 2
        a = np.asarray([-c, 0, c])
    else:
        i = np.arange(1, n + 1, dtype=y.dtype)
        m = _sc.ndtri((i - 3/8) / (n + 1/4))
        u = n**(-0.5)
        mtm = _blas_dot(m, m)
        c = mtm**(-0.5) * m
        an = c[-1] + 0.221157*u - 0.147981*u**2 - 2.071190*u**3 + 4.434685*u**4 - 2.706056*u**5
        num, den = mtm - 2*m[-1]**2, 1 - 2*an**2
        if n > 5:
            an1 = c[-2] + 0.042981*u - 0.293762*u**2 - 1.752461*u**3 + 5.682633*u**4 - 3.582633*u**5
            num, den = num - 2*m[-2]**2, den - 2*an1**2
        a = (num / den)**(-0.5) * m
        if n > 5:
            a[1], a[-2] = -an1, an1
        a[0], a[-1] = -an, an
    centered = _demean(y, np.mean(y, axis=-1, keepdims=True), -1)
    with np.errstate(all="ignore"):
        w = _vecdot(a, y)**2 / _vecdot(centered, centered)
        if n == 3:
            w = np.clip(w, 0.75, 1.)
            p = np.clip(1 - 6/np.pi * np.arccos(np.sqrt(w)), 0., 1.)
        elif n <= 11:
            gamma = -2.273 + 0.459*n
            mu = 0.5440 - 0.39978*n + 0.025054*n**2 - 0.0006714*n**3
            sigma = _math.exp(1.3822 - 0.77857*n + 0.062767*n**2 - 0.0020322*n**3)
            p = _sc.ndtr((mu + np.log(gamma - np.log(1 - w))) / sigma)
        else:
            u = _math.log(n)
            mu = -1.5861 - 0.31082*u - 0.083751*u**2 + 0.0038915*u**3
            sigma = _math.exp(-0.4803 - 0.082676*u + 0.0030302*u**2)
            p = _sc.ndtr((mu - np.log(1 - w)) / sigma)
    return _sq(w), _sq(p)


def shapiro(x, *, axis=None, nan_policy="propagate", keepdims=False):
    return _axis_nan_policy(_swilk, ShapiroResult, [x], {}, axis, nan_policy, keepdims, too_small=2)


AndersonResult = _tuple_bunch("AndersonResult", ["statistic", "critical_values", "significance_level"], ["fit_result"])
FitParams = _namedtuple("FitParams", ["loc", "scale"])


class FitResult:
    """The normal fit returned by anderson."""
    def __init__(self, x, loc, scale):
        self._data = x
        self.params = FitParams(loc, scale)
        self.success = bool(np.isfinite(scale) and scale > 0)
        self.message = ("`anderson` successfully fit the distribution to the data." if self.success else
                        "Optimization converged to parameter values that are inconsistent with the data.")

    def __repr__(self):
        return "  params: %r\n success: %r\n message: %r" % (self.params, self.success, self.message)

    def nllf(self, params=None, data=None):
        from scipy.stats import norm
        loc, scale = self.params if params is None else params
        if not scale > 0:
            return _INF
        value = -np.sum(norm.logpdf(self._data if data is None else data, loc, scale))
        return _INF if np.isnan(value) else value


def anderson(x, dist="norm", *, method=None):
    import warnings
    if dist.lower() != "norm":
        if dist.lower() not in ("expon", "logistic", "gumbel", "extreme1", "gumbel_l", "gumbel_r", "weibull_min"):
            raise ValueError("Invalid distribution")
        raise NotImplementedError("scipy.stats.anderson: only dist='norm' is supported in Sagebrush")
    x = np.asarray(x)
    if x.ndim != 1:
        raise ValueError("scipy.stats.anderson requires a one-dimensional sample")
    y = np.sort(x)
    n = len(y)
    loc, scale = np.mean(x), np.std(x, ddof=1)
    with np.errstate(all="ignore"):
        z = ((y - loc) / scale).astype(float)
        a2 = -n - np.sum((2*np.arange(1, n+1) - 1.) / n * (_sc.log_ndtr(z) + _sc.log_ndtr(-z[::-1])))
    sig = np.array([15, 10, 5, 2.5, 1])
    critical = np.round(np.array([0.561, 0.631, 0.752, 0.873, 1.035]) / (1.0 + 0.75/n + 2.25/n/n), 3)
    if method == "interpolate":
        return SignificanceResult(_sq(a2), _sq(np.interp(a2, critical, sig / 100)))
    if method is not None:
        raise ValueError("`method` must be either 'interpolate' or an instance of `MonteCarloMethod`.")
    warnings.warn("Specify method='interpolate' for a p-value. The critical values and fit result are deprecated.",
                  FutureWarning, stacklevel=2)
    return AndersonResult(_sq(a2), critical, sig, fit_result=FitResult(y, loc, scale))


# ------------------------------------------------------------------ Kolmogorov-Smirnov distributions

def _smirnov(n, x, density=False):
    """One-sided tail. Sum Smirnov's positive terms in log space, factoring out the binomial mode."""
    if x <= 0 or x >= 1:
        # (for n = 1 the law is uniform on [0, 1])
        return float(x <= 0 or (density and n == 1 and x == 1))
    if n*x <= 1:
        return ((1 + n*x) * (1+x)**(n-2) if density else 1 - x * (1+x)**(n-1))
    if 2*n*x*x > 745:
        return 0.
    if n*x >= n-1:
        return n*(1-x)**(n-1) if density else (1-x)**n
    if not density and n <= 140 and x >= 0.5:
        # Here the binomial factors fit in float64. Evaluate the positive
        # terms directly so the derivative across 1/2 avoids log-gamma error.
        t = n*x
        return _math.fsum([(1-x)**n] + [
            x * _math.comb(n, j) * ((t+j)/n)**(j-1) * ((n-j-t)/n)**(n-j)
            for j in range(1, n-int(t))])
    if n > 1000000:  # SciPy special.smirnov's large-n approximation
        p = _math.exp(-(6*n*x + 1)**2 / (18*n))
        return p * (6*n*x + 1) * 2/3 if density else p

    def correction(k):
        # log(k!) - log(sqrt(2*pi*k) * (k/e)**k)
        if k < 10:
            return _math.lgamma(k+1) - (k+0.5)*_math.log(k) + k - 0.9189385332046727
        v = 1. / (k*k)
        return (1/12 - v*(1/360 - v*(1/1260 - v*(1/1680 - v*(1/1188 - v*691/360360))))) / k

    t = n*x
    cn = correction(n)
    total = n*(1-x)**(n-1) if density else (1-x)**n
    for j in range(1, n - int(t)):
        k = n-j
        if k <= t:
            break
        logp = (0.5*_math.log(n / (2*_math.pi*j*k)) + cn - correction(j) - correction(k)
                + j*_math.log1p(t/j) + k*_math.log1p(-t/k))
        p = t/(j+t) * _math.exp(logp)
        if density:
            p *= k*n/(k-t) - (j-1)*n/(j+t) - 1/x
        total += p
    return total


def _durbin(n, t):
    """Durbin's finite-sample CDF at t/n by scaled matrix powering (SciPy's DMTW)."""
    k = _math.ceil(t)
    m, h = 2*k-1, k-t
    H = np.zeros((m, m))
    w = np.empty(m)
    v = np.empty(m)
    fac = 1.
    for j in range(m):
        w[j] = fac
        fac /= j+1
        v[j] = (1 - h**(j+1)) * fac
    v[-1] = (1 + max(2*h - 1., 0.)**m - 2*h**m) * fac
    for j in range(1, m):
        H[j-1:, j] = w[:m-j+1]
    H[:, 0] = v
    H[-1, :] = v[::-1]
    power = np.eye(m)
    scale = exponent = 0
    nn = n
    while nn:
        if nn % 2:
            power = power @ H
            exponent += scale
        H = H @ H
        scale *= 2
        if H[k-1, k-1] > 2.**128:
            H *= 2.**-128
            scale += 128
        nn //= 2
    p = float(power[k-1, k-1])
    for i in range(1, n+1):
        p = i*p/n
        if p < 2.**-128:
            p *= 2.**128
            exponent -= 128
    return _math.ldexp(p, exponent)


def _pomeranz(n, t):
    """Pomeranz recursion for the intermediate finite KS CDF (SciPy _ksstats)."""
    k = int(t)
    f = t - k
    g = min(f, 1-f)
    up, half = int(f > 0), int(f > 0.5)

    def powers(step):
        p = [1.]
        for j in range(1, 2*k+2):
            p.append(p[-1] * step / j)
        return np.asarray(p)

    edge, odd, even = powers(g/n), powers(2*g/n), powers((1-2*g)/n)
    # Keep only the nonzero band of each row. The convolution starts
    # at the previous row's lower bound and ends at the new upper bound.
    row = np.zeros(edge.size)
    row[0] = 1.
    start = exponent = 0
    for i in range(1, 2*n+2):
        j = (i+1)//2
        if i == 2*n+1:
            lo, hi = n-k-up+1, n
        elif i % 2:
            lo, hi = j-k-half, j+k+up-2
        else:
            lo, hi = j-k, j+k+half-1
        lo, hi = max(lo, 0), min(hi, n)
        p = edge if i in (1, 2*n+1) else odd if i % 2 else even
        width = hi-start+1
        band = np.convolve(row[:width], p[:width])[lo-start:width]
        row.fill(0.)
        row[:band.size] = band
        start = lo
        if 0 < np.max(row) < 2.**-128:
            row *= 2.**128
            exponent -= 128
    prob = float(row[n-start])
    for i in range(1, n+1):
        if prob > 2.**128:
            prob *= 2.**-128
            exponent += 128
        prob *= i
    return _math.ldexp(prob, exponent)


def _pelz_good(n, z):
    """SciPy _ksstats' Pelz-Good expansion through n**(-3/2), z = sqrt(n)*x."""
    pi = _math.pi
    z2, z3, z4, z6 = z**2, z**3, z**4, z**6
    qlog = -pi**2 / 8 / z2
    if qlog < -708:
        return 0.
    # Keep _kolmogn_PelzGood's evaluation order. Differences in the
    # last bit of the CDF are magnified by both differentiation and ISF.
    q = _math.exp(qlog)
    b1 = pi**2 / 4
    c0 = 6*z6 + 2*z4
    c1 = (2*z4 - 5*z2)*pi**2 / 4
    c2 = pi**4 * (1 - 2*z2) / 16
    d0 = -30*z6 - 90*z**8
    d1 = pi**2 * (135*z4 - 96*z6) / 4
    d2 = pi**4 * (-60*z2 + 212*z4) / 16
    d3 = pi**6 * (5 - 30*z2) / 64
    a = b = c = d = 0.
    terms = _math.ceil(16*z/pi)
    for k in range(terms, 0, -1):
        m = 2*k-1
        mult = q**(8*k)
        a = a*mult + 1
        b = b*mult + (-z2 + b1*m**2)
        c = c*mult + (c0 + c1*m**2 + c2*m**4)
        d = d*mult + (d0 + d1*m**2 + d2*m**4 + d3*m**6)
    root = _math.sqrt(2*pi)
    a = a*q*root/z
    b = b*q*root/(6*z4)
    c = c*q*root/(72*z**7)
    d = d*q*root/(6480*z**10)
    q = _math.exp(-pi**2 / 2 / z2)
    k = np.arange(terms, 0, -1)
    extra = q**(k**2)
    t = _math.sqrt(3)*z
    c += float(np.sum(k**2 * extra)) * (pi**2 * root / (-36*z3))
    d += float(np.sum((t+pi*k)*(t-pi*k)*k**2 * extra)) * (pi**2 * root / (216*z6))
    return a + b/n**0.5 + c/n + d/n**1.5


def _ks_prob(x, n, sf):
    """Two-sided CDF or survival function. n=None denotes the limiting distribution."""
    if _math.isnan(x):
        return _NAN
    if n is not None and n < 1:
        return _NAN
    if x <= 0:
        return float(sf)
    if n is None:
        # The two Jacobi theta series converge rapidly on opposite sides of the crossover.
        if x < 0.04:
            return float(sf)
        if x <= 0.82:
            q = _math.exp(-_math.pi**2 / (8*x*x))
            cdf = _math.sqrt(2*_math.pi) / x * (q + q**9 + q**25 + q**49)
            return 1-cdf if sf else cdf
        q = _math.exp(-2*x*x)
        tail = 2*(q - q**4 + q**9 - q**16 + q**25 - q**36)
        return tail if sf else 1-tail
    if x >= 1:
        return float(not sf)
    t = n*x
    z2 = t*x
    if t <= 0.5:
        return float(sf)
    if t <= 1:
        if n <= 140:
            cdf = _math.prod(i/n * (2*t-1) for i in range(1, n+1))
        else:
            cdf = _math.exp(_math.lgamma(n+1) - n*_math.log(n) + n*_math.log(2*t-1))
    elif t >= n-1:
        tail = 2*(1-x)**n
        return tail if sf else 1-tail
    elif n > 140 and sf and z2 >= 370:
        return 0.
    elif x >= 0.5 or (n <= 140 and z2 > 4) or (n > 140 and sf and z2 >= 2.2):
        tail = min(1., 2*_smirnov(n, x))
        return tail if sf else 1-tail
    elif n <= 140 and z2 > 0.754693:
        # The last bits of these probabilities matter in the five-point PDF.
        cdf = _pomeranz(n, t)
    elif n <= 140 or (n <= 100000 and n*x**1.5 <= 1.4):
        cdf = _durbin(n, t)
    elif z2 >= 18:
        cdf = 1.
    else:
        cdf = _pelz_good(n, _math.sqrt(n)*x)
    cdf = max(0., min(cdf, 1.))
    return 1-cdf if sf else cdf


def _ks_density(x, n):
    if n is None:
        if x < 0.04 or x > 20:
            return 0.
        if x <= 0.82:
            u = _math.pi**2/(8*x*x)
            return _math.sqrt(2*_math.pi)/x**2 * sum((2*u*j-1)*_math.exp(-u*j) for j in (1, 9, 25, 49))
        return 8*x*sum((-1)**(j+1)*j*j*_math.exp(-2*x*x*j*j) for j in range(1, 7))
    if n*x <= 1:
        return 2*n*n*_ks_prob(x, n, False)/(2*n*x-1)
    if n*x >= n-1:
        return 2*n*(1-x)**(n-1)
    if x >= 0.5:
        return 2*_smirnov(n, x, density=True)
    # As in _ksstats, differentiate the piecewise polynomial away from the end intervals.
    h = min(x/65536, x - 1/n, 0.5-x)
    a, b, c, d = [_ks_prob(x+i*h, n, False) for i in (-2, -1, 1, 2)]
    # _finite_differences._derivative applies each weight before adding.
    # Factoring out 1/12 loses the tail when adjacent CDFs round to one.
    return ((1/12)*a - (8/12)*b + (8/12)*c - (1/12)*d)/h


def _ks_quantile(p, n, sf):
    if n is None:
        if p > 0.5:
            p, sf = 1-p, not sf
        lo, hi = 0., 1.
        while sf and _ks_prob(hi, None, True) > p:
            hi *= 2
    else:
        # Finite n: _ksstats inverts the CDF even for isf. The two approximations
        # have different crossover points, so inverting the SF gives different roots.
        p, q = (1-p, p) if sf else (p, 1-p)
        delta = _math.exp((_math.log(p) - _math.lgamma(n+1))/n)
        if delta <= 1/n:
            return (delta + 1/n)/2
        end = -_math.expm1((_math.log(q) - _math.log(2))/n)
        if end >= 1-1/n:
            return end
        # SciPy _kolmogni brackets with the limiting quantile. Brent
        # returns the upper endpoint immediately if its CDF equals p.
        from scipy.integrate import _brentq
        hi = 1-1/n if p == 1 else min(_ks_quantile(p, None, False)/_math.sqrt(n), 1-1/n)
        return _brentq(lambda x: _ks_prob(x, n, False) - p, 1/n, hi, xtol=1e-14, rtol=4*_EPS)
    while True:
        mid = (lo+hi)/2
        if mid == lo or mid == hi:
            # One Newton correction rounds the limiting upper quantile
            # before it is used as the finite distribution's bracket.
            if sf:
                density = _ks_density(mid, None)
                if density > 0:
                    return min(hi, max(lo, mid + (_ks_prob(mid, None, True) - p)/density))
            return mid
        if (_ks_prob(mid, n, sf) < p) != sf:
            lo = mid
        else:
            hi = mid


def _ks_dist(which, x, n=None):
    f = {"cdf": _ks_prob, "sf": _ks_prob, "ppf": _ks_quantile, "isf": _ks_quantile}.get(which)
    sizes = n.tolist() if n is not None else [None]*len(x)
    out = []
    for v, k in zip(x.tolist(), sizes):
        k = None if k is None else int(k)
        out.append(_ks_density(v, k) if which == "pdf" else f(v, k, which in ("sf", "isf")))
    return np.array(out)


# ------------------------------------------------------------------ Kolmogorov-Smirnov tests

KstestResult = _tuple_bunch("KstestResult", ["statistic", "pvalue"], ["statistic_location", "statistic_sign"])


def _ks_result(d, p, location, sign):
    return KstestResult(d, p, statistic_location=location, statistic_sign=sign)


def _ks_cdf(name):
    from scipy import stats
    if name == "norm":
        return _sc.ndtr
    if name.startswith("_") or name not in stats.__all__ or not hasattr(getattr(stats, name), "cdf"):
        raise AttributeError("module 'scipy.stats.distributions' has no attribute '%s'" % name)
    return getattr(stats, name).cdf


def _ks_slices(*samples, axis=-1, **kw):
    # Preserve the separate dtypes of the two floating results, sample locations and int8 signs.
    if samples[0].ndim == 1:
        return _ks_two(*samples, **kw)
    shape = samples[0].shape[:-1]
    rows = [s.reshape(-1, s.shape[-1]) for s in samples]
    results = [_ks_two(*pair, **kw) for pair in zip(*rows)]
    return [np.asarray(column).reshape(shape) for column in zip(*results)]


def _ks_deviation(x, values, sign):
    # SciPy _compute_d: empirical ranks use the sample dtype even when
    # the CDF returns a higher precision. Keep the first maximum per row.
    n = values.shape[-1]
    d = (np.arange(1., n+1, dtype=x.dtype)/n - values if sign > 0 else
         values - np.arange(0., n, dtype=x.dtype)/n)
    idx = np.argmax(d, axis=-1, keepdims=True)
    return (np.take_along_axis(d, idx, axis=-1)[..., 0],
            np.take_along_axis(x, idx, axis=-1)[..., 0])


def _ks_one(x, cdf, args, alternative, method, axis=-1):
    if method not in ("auto", "exact", "approx", "asymp"):
        raise ValueError("Invalid value for method: %r. Must be one of 'auto', 'exact', 'approx', 'asymp'." % method)
    alt = alternative.lower()[0]
    if alt not in ("t", "g", "l"):
        raise ValueError("Unexpected value alternative=%r" % alternative)
    x = _promote_float(np.sort(x, axis=-1))[0]
    n = x.shape[-1]
    values = cdf(x, *args)
    ones = np.ones(x.shape[:-1], dtype=np.int8)
    if alt == "t":
        plus, xp = _ks_deviation(x, values, 1)
        minus, xm = _ks_deviation(x, values, -1)
        pick = plus > minus
        d = np.where(pick, plus, minus)
        loc = np.where(pick, xp, xm)
        sign = np.where(pick, ones, -ones)
    else:
        sign = ones if alt == "g" else -ones
        d, loc = _ks_deviation(x, values, 1 if alt == "g" else -1)

    def probability(v):
        if _math.isnan(v):
            return _NAN
        if alt != "t" or method == "approx":
            return min(1., (2 if alt == "t" else 1) * _smirnov(n, v))
        if method == "asymp":
            return _ks_prob(v * _math.sqrt(n), None, True)
        return _ks_prob(v, n, True)

    d = np.asarray(d)
    p = np.asarray([probability(v) for v in d.ravel().tolist()], dtype=x.dtype).reshape(d.shape)
    return _sq(d), _sq(p), _sq(loc), _sq(sign)


def ks_1samp(x, cdf, args=(), alternative="two-sided", method="auto", *, axis=0, nan_policy="propagate", keepdims=False):
    kw = {"cdf": cdf, "args": args, "alternative": alternative, "method": method}
    return _axis_nan_policy(_ks_one, _ks_result, [x], kw, axis, nan_policy, keepdims, n_out=4)


def _ks_paths(m, n, g, h, both):
    """Probability of a lattice path reaching a boundary. Store only the preceding row."""
    if h == 0:
        return 1.
    if m == n:
        # SciPy's factored alternating sum of binomial ratios for a square.
        p = 0.
        for k in range(n//h if both else 0, -1, -1):
            ratio = 1.
            for j in range(h):
                ratio = (n-k*h-j)*ratio / (n+k*h+j+1)
            p = ratio*(1-p)
        return 2*p if both else p
    # For the one-sided test, reversing a path interchanges the two boundaries.
    # The recurrence weights the last step by the proportion of steps in that direction.
    a, b = m//g, n//g
    row = [0.]*(n+1)
    for i in range(m+1):
        start = max(0, (b*i-h)//a + 1)
        stop = min(n+1, (b*i+h+a-1)//a) if both else n+1
        left = 1. if start else 0.
        if stop <= start:
            return 1.
        for j in range(max(start, 1), stop):
            left = (row[j]*i + left*j)/(i+j)
            row[j] = left
        if stop <= n:
            row[stop] = 1.
    return row[n]


def _ks_two_prob(d, m, n, alt, method):
    m, n = max(m, n), min(m, n)
    both = alt == "t"
    # SciPy's auto crossover and exact calculation's int32 lattice check.
    if method == "auto":
        method = "exact" if m <= 10000 else "asymp"
    if method == "exact":
        g = _math.gcd(m, n)
        lcm = m//g*n
        if (m//g)*(n//g) < 2147483647:
            h = round(d*lcm)
            # For unequal lengths SciPy's one-sided exact path count falls back to
            # Hodges when the total number of paths overflows a double.
            overflow = (not both and m != n and h and
                        _math.lgamma(m+n+1) - _math.lgamma(m+1) - _math.lgamma(n+1) > 709.782712893384)
            p = _NAN if overflow else _ks_paths(m, n, g, h, both)
            if 0 <= p <= 1:
                return p
            d = h/lcm
        import warnings
        warnings.warn("ks_2samp: Exact calculation unsuccessful. Switching to method=asymp.", RuntimeWarning)
    en = m*n/(m+n)
    if both:
        return _ks_prob(d, round(en), True)
    z = _math.sqrt(en)*d
    return _math.exp(-2*z**2 - 2*z*(m+2*n)/_math.sqrt(m*n*(m+n))/3.)


def _ks_two(x, y, alternative, method):
    if method not in ("auto", "exact", "asymp"):
        raise ValueError("Invalid value for mode: %s" % method)
    alt = alternative.lower()[0]
    if alt not in ("t", "g", "l"):
        raise ValueError("Invalid value for alternative: %s" % alternative)
    m, n = len(x), len(y)
    dtype = np.result_type(x, y, 1.)
    pooled = np.sort(np.concatenate([x, y]))
    # Use the same linspace values as SciPy, including the rounding at tied maxima.
    f = np.linspace(0., 1., m+1, dtype=dtype)[np.searchsorted(np.sort(x), pooled, side="right")]
    g = np.linspace(0., 1., n+1, dtype=dtype)[np.searchsorted(np.sort(y), pooled, side="right")]
    diff = f - g
    i, j = int(np.argmin(diff)), int(np.argmax(diff))
    if alt == "l" or (alt == "t" and -diff[i] > diff[j]):
        d, loc, sign = max(-diff[i], 0.), pooled[i], -1
    else:
        d, loc, sign = diff[j], pooled[j], 1
    p = _ks_two_prob(float(d), m, n, alt, method)
    return dtype.type(d), dtype.type(p), loc, np.int8(sign)


def ks_2samp(data1, data2, alternative="two-sided", method="auto", *, axis=0, nan_policy="propagate", keepdims=False):
    return _axis_nan_policy(_ks_slices, _ks_result, [data1, data2], {"alternative": alternative, "method": method},
                            axis, nan_policy, keepdims, n_out=4)


def kstest(rvs, cdf, args=(), N=20, alternative="two-sided", method="auto", *, axis=0, nan_policy="propagate",
           keepdims=False):
    if alternative == "two_sided":
        alternative = "two-sided"
    if alternative not in ("two-sided", "greater", "less"):
        raise ValueError("Unexpected alternative: %s" % alternative)
    # SciPy 1.18.1's axis wrapper treats rvs as sample data.
    if isinstance(rvs, str):
        raise ValueError("could not convert string to float: %r" % np.str_(rvs))
    if isinstance(cdf, str):
        cdf = _ks_cdf(cdf)
    kw = {"axis": axis, "nan_policy": nan_policy, "keepdims": keepdims}
    if callable(cdf):
        return ks_1samp(rvs, cdf, args, alternative, method, **kw)
    return ks_2samp(rvs, cdf, alternative, method, **kw)


# ------------------------------------------------------------------ multiscale graph correlation

MGCResult = _tuple_bunch("MGCResult", ["statistic", "pvalue", "mgc_dict"])


def _euclidean_dist(x):
    # cdist(x, x) accumulates the squared differences in coordinate order.
    d = np.zeros((len(x), len(x)))
    for col in x.T:
        diff = col[:, None] - col
        d += diff*diff
    return np.sqrt(d)


def _mgc_center(dist):
    n = len(dist)
    centered = dist - (np.mean(dist, axis=0)*n)/(n-1)
    i = np.arange(n)
    centered[i, i] = 0.
    return centered


def _mgc_cov(a, b, rx, ry):
    """Local covariance of a and b.T. Keep _stats.pyx's traversal and prefix sum order for permutation ties."""
    n = len(a)
    m, k = int(np.max(rx))+1, int(np.max(ry))+1
    cov = [[0.]*k for i in range(m)]
    ex, ey = [0.]*m, [0.]*k
    for u, v, i, j in zip(a.ravel().tolist(), b.T.ravel().tolist(), rx.ravel().tolist(), ry.T.ravel().tolist()):
        cov[i][j] += u*v
        ex[i] += u
        ey[j] += v
    for j in range(1, k):
        cov[0][j] += cov[0][j-1]
    for i in range(1, m):
        row, prev = cov[i], cov[i-1]
        row[0] += prev[0]
        for j in range(1, k):
            row[j] += row[j-1] + prev[j] - prev[j-1]
    return np.asarray(cov) - np.cumsum(ex)[:, None]*np.cumsum(ey)/n**2


def _mgc_scale(corr, threshold):
    """Largest four-connected region above the global correlation and beta threshold."""
    m, n = corr.shape
    stat = corr[-1, -1]
    if min(m, n) == 1:
        return stat, m*n
    mask = (corr > max(threshold, stat)).ravel().tolist()
    best = []
    for i in range(m*n):
        if not mask[i]:
            continue
        mask[i] = False
        component = [i]
        for j in component:
            for k in (j-n, j+n, j-1 if j % n else -1, j+1 if (j+1) % n else -1):
                if 0 <= k < m*n and mask[k]:
                    mask[k] = False
                    component.append(k)
        if len(component) > len(best):
            best = component
    if len(best) < _math.ceil(0.02*max(m, n))*min(m, n):
        return stat, [m, n]
    # Last maximum in row-major order. Scales are 1-based.
    flat = corr.ravel()
    stat, index = max((flat[i], i) for i in best)
    return stat, [np.int64(index//n + 1), np.int64(index % n + 1)]


def multiscale_graphcorr(x, y, compute_distance=_euclidean_dist, reps=1000, workers=1, is_twosamp=False,
                         random_state=None):
    """Multiscale graph correlation and its permutation test (SciPy 1.18.1, _mgc.py)."""
    import warnings
    from scipy.stats import _random_state
    if not isinstance(x, np.ndarray) or not isinstance(y, np.ndarray):
        raise ValueError("x and y must be ndarrays")
    for name, a in (("x", x), ("y", y)):
        if a.ndim not in (1, 2):
            raise ValueError("Expected a 2-D array `%s`, found shape %s" % (name, a.shape))
        _anp_contains_nan(a, "raise")
        if np.any(np.isinf(a)):
            raise ValueError("Inputs contain infinities")
    if x.ndim == 1:
        x = x[:, None]
    if y.ndim == 1:
        y = y[:, None]
    nx, ny = len(x), len(y)
    if nx != ny:
        if x.shape[1] != y.shape[1]:
            raise ValueError("Shape mismatch, x and y must have shape [n, p] and [n, q] or have shape [n, p] and [m, p].")
        is_twosamp = True
    if min(nx, ny) < 5:
        raise ValueError("MGC requires at least 5 samples to give reasonable results.")
    if compute_distance is not None and not callable(compute_distance):
        raise ValueError("Compute_distance must be a function.")
    if not isinstance(reps, int) or reps < 0:
        raise ValueError("Number of reps must be an integer greater than 0.")
    if reps < 1000:
        warnings.warn("The number of replications is low (under 1000), and p-value calculations may be unreliable. "
                      "Use the p-value result, with caution!", RuntimeWarning, stacklevel=2)
    if not callable(workers) and workers != -1 and workers < 1:
        raise ValueError("Number of workers specified must be -1, an int >= 1, or a map-like callable")
    x, y = x.astype(float), y.astype(float)
    if is_twosamp:
        if compute_distance is None:
            raise ValueError("Cannot run if inputs are distance matrices")
        x = np.concatenate([x, y])
        y = np.concatenate([np.zeros(nx), np.ones(ny)])[:, None]
    n = len(x)
    if compute_distance is not None:
        x, y = compute_distance(x), compute_distance(y)
    if x.shape != (n, n) or y.shape != (n, n):
        raise ValueError("scipy.stats.multiscale_graphcorr requires square distance matrices")
    rx, ry = [rankdata(d, method="dense", axis=0).astype(int)-1 for d in (x, y)]
    a = _mgc_center(x)
    vx = np.diagonal(_mgc_cov(a, a, rx, rx))
    t = (n-1)*(n-4)/4 - 0.5
    threshold = float(_sc.betaincinv(t, t, 1 - 0.02/(n-1))) * 2 - 1

    def statistic(dist, ranks):
        b = _mgc_center(dist)
        vy = np.diagonal(_mgc_cov(b, b, ranks, ranks))
        with np.errstate(all="ignore"):
            corr = _mgc_cov(a, b, rx, ranks) / np.sqrt(vx[:, None]*vy)
        corr = np.where((vx[:, None] <= 0) | (vy <= 0), 0., np.minimum(corr, 1.))
        value, scale = _mgc_scale(corr, threshold)
        return value, scale, corr

    stat, scale, corr = statistic(y, ry)
    rng = _random_state(random_state)
    draw = rng.integers if isinstance(rng, np.random.Generator) else rng.randint
    # One independent MT19937 stream per replicate, including for a Generator seed.
    seeds = draw(1 << 32, size=(reps, 4), dtype=np.uint32)

    def permute(i):
        order = np.random.RandomState(seeds[i]).permutation(n)
        # NumPy's y[order][:, order] is column-contiguous. Its means are pairwise sums.
        dist = np.ascontiguousarray(y[order][:, order].T).T
        return statistic(dist, ry[order][:, order])[0]

    mapper = workers if callable(workers) else map
    null = np.asarray(list(mapper(permute, range(reps))), dtype=float)
    p = (1 + np.sum(null >= stat))/(1 + reps)
    res = MGCResult(stat, _sq(p), {"mgc_map": corr, "opt_scale": scale, "null_dist": null})
    res.stat = stat
    return res
