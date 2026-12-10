"""corr and cov, as pandas 3.1.0 computes them, ported from
pandas/core/frame.py, pandas/core/series.py, pandas/core/nanops.py and
pandas/_libs/algos.pyx, with numpy's cov (BSD-3-Clause, see _pd_license.py
and NOTICE.md):

- DataFrame.corr (Pearson) and DataFrame.cov with missing values:
  libalgos.nancorr, Welford's updates over the rows where both columns are
  finite, in row order. A column's running means depend only on the rows
  taken, so they are computed once per column (and set of rows); every
  other step is elementwise, and each running sum is a sequential sum
  (numpy's cumsum, from +0.0), so the floats are pandas'.
- spearman: libalgos.nancorr_spearman, each column ranked (rank_1d's
  average ranks, NaN kept, infinities ranked), re-ranked over the rows both
  have where their finite rows differ, then the centred sums.
- kendall: the tau-b of libalgos.nancorr_kendall (as measured on the
  oracle) over the rows where both are finite, from the concordant,
  discordant and tied pairs, counted here by sorting and a merge count of
  inversions (n log n); 1 on the diagonal where a column has min_periods
  finite values.
- a callable: each pair of columns over the rows where both are finite
  (read-only arrays where pandas passes a view of its one block of floats),
  its result stored as NumPy stores a scalar into a float64 array.
- DataFrame.cov without missing values and Series.cov: numpy's cov (the
  rows' means, the centred products' sums, times 1 / (n - ddof)). Each sum
  is numpy's pairwise sum where NumPy's dot calls OpenBLAS, whose order
  depends on the machine, so the last bits can differ (known.json's
  value_divergences).
- Series.corr (Pearson): nanops' _pearson_corr with numpy (centred, scaled,
  np.dot).

min_periods is converted as each of pandas' routines takes it: nancorr's
int64 (any real number, truncated; None is 1), nancorr_spearman's and
nancorr_kendall's Py_ssize_t (an index only), a callable's comparison.
"""

import math
import numbers
import operator

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import INTS, FLOATS, is_missing
from ._pd_datetime import DT

__all__ = ["check_method", "numeric_positions", "numeric_labels", "float_arrays", "frame_corr", "frame_cov",
           "series_corr", "series_cov"]

_NAN = float("nan")
_METHOD_ERROR = "method must be either 'pearson', 'spearman', 'kendall', or a callable, '%s' was supplied"


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _scalar(x):
    # (Sagebrush's numpy returns a 0-d array where NumPy returns a scalar)
    return x[()] if isinstance(x, np.ndarray) else x


def check_method(method, owner):
    """Series.corr's check (before any work there): Spearman's and Kendall's
    need scipy for a Series."""
    if method in ("pearson", "spearman", "kendall") or callable(method):
        if method in ("spearman", "kendall"):
            raise _unsupported("%s(method='%s') (a rank correlation)" % (owner, method))
        return
    raise ValueError(_METHOD_ERROR % (method,))


# --- the columns -------------------------------------------------------------

def numeric_positions(cols, numeric_only):
    """_get_numeric_data's columns where numeric_only is true (its truth
    tested as pandas does), else all of them."""
    if numeric_only:
        return [j for j, c in enumerate(cols) if c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool"]
    return list(range(len(cols)))


def numeric_labels(columns, js, every):
    """The labels of positions js (all of them when every): pandas takes
    them from the columns, so a RangeIndex keeps its step for one label
    or none."""
    from ._pd_index import RangeIndex
    if every:
        return columns
    if type(columns) is RangeIndex and len(js) <= 1:
        start = columns._pd_start + columns._pd_step * (js[0] if js else 0)
        return RangeIndex(start, start + columns._pd_step * len(js), columns._pd_step, name=columns._pd_name)
    return columns._pd_take(js)


def float_arrays(cols, owner):
    """Each column as a float64 array (to_numpy(dtype=float, na_value=nan)):
    numbers as they are, str values through float() column by column (as
    pandas converts its blocks), so the first failure is pandas'."""
    out = []
    for c in cols:
        if c.dtype is DT:
            raise _unsupported("%s of a datetime64[us] column" % owner)
        if c.is_list:
            out.append(np.array([_NAN if is_missing(v) else float(v) for v in c._pd_values], dtype=np.float64))
        else:
            out.append(np.array(c._pd_values, dtype=np.float64))
    return out


def _int64_arg(minp):
    # (nancorr's <int64_t>minp: Cython takes any number through __int__, a str is "an integer is required")
    if minp is None:
        return 1
    try:
        v = operator.index(minp)
    except TypeError:
        # (a float, or another real number, truncated as its __int__ does)
        if not isinstance(minp, numbers.Real):
            raise TypeError("an integer is required") from None
        v = int(minp)
    if not -(1 << 63) <= v < (1 << 63):
        raise OverflowError("Python int too large to convert to C long")
    return v


def _ssize_arg(minp):
    # (nancorr_spearman's and nancorr_kendall's Py_ssize_t minp: an index only, None too refused)
    try:
        v = operator.index(minp)
    except TypeError:
        if isinstance(minp, np.generic):
            # (CPython's message names a numpy scalar's type as 'numpy.float64')
            raise TypeError("'numpy.%s' object cannot be interpreted as an integer" % type(minp).__name__) from None
        raise
    if not -(1 << 63) <= v < (1 << 63):
        raise OverflowError("Python int too large to convert to C ssize_t")
    return v


def _csqrt(v):
    # (C's sqrt: NaN for a negative number, no exception)
    return math.sqrt(v) if v >= 0 else _NAN


def _seqsum(terms):
    # (a C loop's s += t from s = 0.0, in order: numpy's cumsum is sequential)
    return float(_scalar(np.cumsum(np.concatenate((np.zeros(1), terms)))[-1]))


def _frame(out, labels):
    from ._pd_frame import DataFrame
    k = len(out)
    cols = [Column("float64", np.array([out[i][j] for i in range(k)], dtype=np.float64)) for j in range(k)]
    return DataFrame._pd_new(cols, labels, labels.copy())


# --- nancorr (Pearson's, and the covariance with missing values) -------------

def _running_means(v):
    # (Welford's mean after each value: mean += 1. / nobs * (v - mean))
    xs = v.tolist()
    out = [0.0] * len(xs)
    m = 0.0
    for i in range(len(xs)):
        m += 1.0 / (i + 1) * (xs[i] - m)
        out[i] = m
    return np.array(out, dtype=np.float64)


def _previous(means):
    return np.concatenate((np.zeros(1), means[:-1]))


def nancorr(arrays, minp, cov=False):
    """libalgos.nancorr of float64 columns: a K x K list."""
    minpv = _int64_arg(minp)
    k = len(arrays)
    finite = [np.isfinite(a) for a in arrays]
    whole = [bool(_scalar(f.all())) for f in finite]
    own = {}

    def steps(i, valid):
        # (column i over the rows of valid (None: all): its values minus its running means after and before
        # each update, and its sum of squares; those over its own finite rows are kept for the other pairs)
        mine = valid is None or bool(_scalar((valid == finite[i]).all()))
        if mine and i in own:
            return own[i]
        x = arrays[i] if mine and whole[i] else arrays[i][finite[i] if mine else valid]
        m = _running_means(x)
        ex, dx = x - m, x - _previous(m)
        got = (ex, dx, _seqsum(ex * dx))
        if mine:
            own[i] = got
        return got

    out = [[_NAN] * k for _ in range(k)]
    for xi in range(k):
        for yi in range(xi + 1):
            valid = None if whole[xi] and whole[yi] else finite[xi] & finite[yi]
            nobs = len(arrays[xi]) if valid is None else int(_scalar(valid.sum()))
            if nobs < minpv:
                continue
            ex, dx, ssqdmx = steps(xi, valid)
            if xi == yi:
                ssqdmy = covxy = ssqdmx
            else:
                ey, dy, ssqdmy = steps(yi, valid)
                covxy = _seqsum(ex * dy)
            divisor = (nobs - 1.0) if cov else _csqrt(ssqdmx * ssqdmy)
            if divisor != 0:
                val = covxy / divisor
                if not cov:
                    if val > 1.0:
                        val = 1.0
                    elif val < -1.0:
                        val = -1.0
                out[xi][yi] = out[yi][xi] = val
    return out


# --- nancorr_spearman ----------------------------------------------------------

def _rank_average(v):
    """rank_1d's average ranks (1-based; ties share their mean rank), NaN
    for NaN, infinities ranked as values."""
    present = ~np.isnan(v)
    whole = bool(_scalar(present.all()))
    vals = v if whole else v[present]
    m = len(vals)
    order = np.argsort(vals, kind="stable")
    s = np.take(vals, order)
    new = np.concatenate((np.ones(1, dtype=bool), s[1:] != s[:-1]))
    if bool(_scalar(new.all())):
        # (no ties: each value's place in the sorted order)
        ranks = np.argsort(order).astype(np.float64) + 1.0
    else:
        starts = np.flatnonzero(new).astype(np.float64)
        ends = np.concatenate((starts[1:], np.array([float(m)])))
        avg = (starts + 1.0 + ends) / 2.0
        ranks = np.empty(m)
        ranks[order] = np.take(avg, np.cumsum(new) - 1)
    if whole:
        return ranks
    out = np.full(len(v), _NAN)
    out[present] = ranks
    return out


def nancorr_spearman(arrays, minp):
    minp = _ssize_arg(minp)
    k = len(arrays)
    n = len(arrays[0]) if k else 0
    out = [[_NAN] * k for _ in range(k)]
    if n < minp:
        return out
    finite = [np.isfinite(a) for a in arrays]
    whole = [bool(_scalar(f.all())) for f in finite]
    ranked = [_rank_average(a) for a in arrays]
    own = {}

    def centred(i, valid, rerank):
        # (column i's ranks over the rows of valid, re-ranked there if asked, minus their mean, and the sum of
        # their squares; those of the whole column are kept for the other pairs)
        if valid is None and i in own:
            return own[i]
        r = ranked[i] if valid is None else ranked[i][valid]
        if rerank:
            r = _rank_average(r)
        v = r - (len(r) + 1) / 2.0
        got = (v, _seqsum(v * v))
        if valid is None:
            own[i] = got
        return got

    for xi in range(k):
        for yi in range(xi + 1):
            if whole[xi] and whole[yi]:
                valid, all_ranks, nobs = None, True, n
            else:
                all_ranks = bool(_scalar((finite[xi] == finite[yi]).all()))
                valid = finite[xi] & finite[yi]
                nobs = int(_scalar(valid.sum()))
            if nobs < minp:
                continue
            vx, sumxx = centred(xi, valid, not all_ranks)
            if xi == yi:
                sumx = sumyy = sumxx
            else:
                vy, sumyy = centred(yi, valid, not all_ranks)
                sumx = _seqsum(vx * vy)
            divisor = _csqrt(sumxx * sumyy)
            if divisor != 0:
                out[xi][yi] = out[yi][xi] = sumx / divisor
    return out


# --- nancorr_kendall -------------------------------------------------------------
# (the counts are integers held in float64 arrays, exact below 2**53: numpy's
# float arithmetic is the fast one in Sagebrush)

def _dense_ranks(v, f):
    # (0-based ranks of the finite values, equal values equal, as floats; -1 elsewhere)
    r = np.full(len(v), -1.0)
    vals = v[f]
    if len(vals):
        order = np.argsort(vals, kind="stable")
        s = np.take(vals, order)
        g = np.cumsum(np.concatenate((np.zeros(1), (s[1:] != s[:-1]).astype(np.float64))))
        dense = np.empty(len(vals))
        dense[order] = g
        r[f] = dense
    return r


def _tied_pairs(sorted_keys):
    # (the pairs of equal values among sorted ones)
    n = len(sorted_keys)
    if n < 2:
        return 0
    starts = np.flatnonzero(np.concatenate((np.ones(1, dtype=bool), sorted_keys[1:] != sorted_keys[:-1])))
    if len(starts) == n:
        return 0
    t = np.diff(np.concatenate((starts, np.array([n])))).astype(np.float64)
    return int(_scalar((t * (t - 1.0) / 2.0).sum()))


def _inversions(seq):
    """The pairs i < j with seq[i] > seq[j]: a merge count, top-down, one bit
    of the positions at a time. cur holds the positions grouped by their
    higher bits (positions c * 2w ... start at index c * 2w) and in value
    order within each group (equal values by position); each level counts,
    for the positions with the bit set, the ones without it in their group
    after them in value order, then splits the groups by the bit."""
    n = len(seq)
    if n < 2:
        return 0
    cur = np.argsort(seq, kind="stable").astype(np.float64)
    k = np.arange(n, dtype=np.float64)
    total = 0
    for b in range((n - 1).bit_length() - 1, -1, -1):
        width = float(1 << b)
        start = np.floor(cur / (2.0 * width)) * (2.0 * width)
        one = np.floor(cur / width) - start / width
        czero = np.concatenate((np.zeros(1), np.cumsum(1.0 - one)))
        before = czero[:-1] - np.take(czero, start.astype(np.int64))
        zeros = np.minimum(start + width, float(n)) - start
        total += int(_scalar(((zeros - before) * one).sum()))
        idx = start + before + one * (zeros + k - start - 2.0 * before)
        new = np.empty(n)
        new[idx.astype(np.int64)] = cur
        cur = new
    return total


def _tau_b(rx, ry):
    n = len(rx)
    tot = n * (n - 1) // 2
    xtie = _tied_pairs(np.sort(rx))
    ytie = _tied_pairs(np.sort(ry))
    key = rx * (float(_scalar(ry.max())) + 1.0 if n else 1.0) + ry
    order = np.argsort(key, kind="stable")
    ntie = _tied_pairs(np.take(key, order)) if xtie and ytie else 0
    dis = _inversions(np.take(ry, order))
    con_minus_dis = tot - xtie - ytie + ntie - 2 * dis
    denom = float(tot - xtie) * float(tot - ytie)
    if denom == 0:
        return _NAN
    tau = con_minus_dis / math.sqrt(denom)
    return min(1.0, max(-1.0, tau))


def nancorr_kendall(arrays, minp):
    minp = _ssize_arg(minp)
    k = len(arrays)
    finite = [np.isfinite(a) for a in arrays]
    ranks = [_dense_ranks(a, f) for a, f in zip(arrays, finite)]
    out = [[_NAN] * k for _ in range(k)]
    for xi in range(k):
        for yi in range(xi + 1, k):
            valid = finite[xi] & finite[yi]
            if int(_scalar(valid.sum())) < minp:
                continue
            out[xi][yi] = out[yi][xi] = _tau_b(ranks[xi][valid], ranks[yi][valid])
        out[xi][xi] = 1.0 if int(_scalar(finite[xi].sum())) >= minp else _NAN
    return out


# --- a callable --------------------------------------------------------------------

def _stored(c):
    """c as NumPy stores it into a float64 array (None is NaN, a sequence
    is refused)."""
    if c is None:
        return _NAN
    if isinstance(c, np.ndarray):
        if c.ndim:
            raise ValueError("setting an array element with a sequence.")
        c = c[()]
    elif isinstance(c, (list, tuple)):
        raise ValueError("setting an array element with a sequence.")
    return float(c)


def callable_corr(arrays, method, min_periods, readonly):
    """DataFrame.corr with a function of two arrays: each pair over the rows
    where both are finite, 1.0 on the diagonal."""
    if min_periods is None:
        min_periods = 1
    k = len(arrays)
    if readonly:
        arrays = [a.view() for a in arrays]
        for a in arrays:
            a.flags.writeable = False
    finite = [np.isfinite(a) for a in arrays]
    out = [[_NAN] * k for _ in range(k)]
    for i in range(k):
        for j in range(i, k):
            valid = finite[i] & finite[j]
            if np.int64(_scalar(valid.sum())) < min_periods:
                c = _NAN
            elif i == j:
                c = 1.0
            elif not bool(_scalar(valid.all())):
                c = _stored(method(arrays[i][valid], arrays[j][valid]))
            else:
                c = _stored(method(arrays[i], arrays[j]))
            out[i][j] = out[j][i] = c
    return out


# --- DataFrame.corr and DataFrame.cov -------------------------------------------

def _data(frame, numeric_only):
    js = numeric_positions(frame._pd_cols, numeric_only)
    cols = [frame._pd_cols[j] for j in js]
    return cols, numeric_labels(frame._pd_columns, js, len(js) == len(frame._pd_cols))


def frame_corr(frame, method, min_periods, numeric_only):
    cols, labels = _data(frame, numeric_only)
    arrays = float_arrays(cols, "DataFrame.corr")
    if isinstance(method, str) and method == "pearson":
        out = nancorr(arrays, min_periods)
    elif isinstance(method, str) and method == "spearman":
        out = nancorr_spearman(arrays, min_periods)
    elif isinstance(method, str) and method == "kendall":
        out = nancorr_kendall(arrays, min_periods)
    elif callable(method):
        # (pandas passes rows of its float64 array: read-only where the columns are floats of one dtype, one block
        # in pandas, as measured; integers and bools, or floats of two dtypes, give a writable copy)
        readonly = bool(cols) and cols[0].dtype in FLOATS and all(c.dtype == cols[0].dtype for c in cols)
        out = callable_corr(arrays, method, min_periods, readonly)
    else:
        raise ValueError(_METHOD_ERROR % (method,))
    return _frame(out, labels)


def _ddof_check(ddof):
    if ddof is not None and ddof != int(ddof):
        raise ValueError("ddof must be integer")


def _np_cov(arrays, ddof):
    """numpy's cov of the rows (each array one variable): a K x K list."""
    _ddof_check(ddof)
    if ddof is None:
        ddof = 1
    k = len(arrays)
    if not k:
        return []
    n = len(arrays[0])
    X = np.array(arrays, dtype=np.float64).reshape((k, n))
    fact = n - ddof
    if fact <= 0:
        import warnings
        warnings.warn("Degrees of freedom <= 0 for slice", RuntimeWarning, stacklevel=4)
        fact = 0.0
    with np.errstate(all="ignore"):
        avg = X.mean(axis=1)
        X = X - avg.reshape((k, 1))
        scale = np.inf if fact == 0 else 1.0 / fact
        c = [[0.0] * k for _ in range(k)]
        for i in range(k):
            for j in range(i + 1):
                c[i][j] = c[j][i] = float(_scalar((X[i] * X[j]).sum())) * scale
    return c


def frame_cov(frame, min_periods, ddof, numeric_only):
    cols, labels = _data(frame, numeric_only)
    if any(c.dtype is DT for c in frame._pd_cols):
        raise TypeError("DataFrame contains columns with dtype datetime64 or timedelta64, which are not supported for cov.")
    arrays = float_arrays(cols, "DataFrame.cov")
    if all(not bool(_scalar(np.isnan(a).any())) for a in arrays):
        n = len(arrays[0]) if arrays else len(frame)
        if min_periods is not None and min_periods > n:
            out = [[_NAN] * len(arrays) for _ in arrays]
        else:
            out = _np_cov(arrays, ddof)
    else:
        out = nancorr(arrays, min_periods, cov=True)
    return _frame(out, labels)


# --- Series.corr and Series.cov ------------------------------------------------

def _pearson(a, b):
    """nanops._pearson_corr of two float arrays without missing values."""
    if len(a) < 2:
        return _NAN
    a = a - _scalar(a.mean())
    b = b - _scalar(b.mean())
    a_scale = _scalar(np.max(np.abs(a)))
    b_scale = _scalar(np.max(np.abs(b)))
    if a_scale == 0 or b_scale == 0:
        return _NAN
    a = a / a_scale
    b = b / b_scale
    fact = len(a) - 1
    divisor = math.sqrt(float(_scalar(np.dot(a, a))) / fact)
    if divisor == 0:
        return _NAN
    result = float(_scalar(np.dot(a, b))) / fact / divisor
    divisor = math.sqrt(float(_scalar(np.dot(b, b))) / fact)
    if divisor == 0:
        return _NAN
    return np.float64(min(max(result / divisor, -1.0), 1.0))


def _present_pairs(x, y, min_periods):
    # (nanops: the pairs where neither is NaN, then None if there are fewer than min_periods of them)
    if min_periods is None:
        min_periods = 1
    valid = ~(np.isnan(x) | np.isnan(y))
    if not bool(_scalar(valid.all())):
        x, y = x[valid], y[valid]
    if len(x) < min_periods:
        return None
    return x, y


def series_corr(x, y, method, min_periods, readonly):
    """nanops.nancorr of two float64 arrays."""
    pair = _present_pairs(x, y, min_periods)
    if pair is None:
        return _NAN
    a, b = pair
    if callable(method):
        if a is x:
            # (all present: pandas passes its read-only views of float64 Series)
            a, b = a.view(), b.view()
            a.flags.writeable = not readonly[0]
            b.flags.writeable = not readonly[1]
        return method(a, b)
    return _pearson(a, b)


def series_cov(x, y, min_periods, ddof):
    """nanops.nancov: numpy's cov of the pairs present."""
    pair = _present_pairs(x, y, min_periods)
    if pair is None:
        return _NAN
    return np.float64(_np_cov(list(pair), ddof)[0][1])
