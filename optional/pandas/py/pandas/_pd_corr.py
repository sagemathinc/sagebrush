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
  (read-only arrays where pandas passes a view of its one block of floats,
  as far as Sagebrush knows the frame's blocks: DataFrame._pd_one_block),
  its result stored as NumPy stores a scalar into a float64 array.
- DataFrame.cov without missing values and Series.cov: numpy's cov (the
  rows' means, the centred products' sums, times 1 / (n - ddof), with
  NumPy's checks, warnings and errors). NumPy's dot of two or more rows is
  OpenBLAS's syrk: each sum in k-blocks of 256 rows (a remainder between
  256 and 512 halved), each block's products added in order from 0, the
  blocks' sums added in order. Sagebrush adds them so, which is pandas' own
  result where OpenBLAS's kernel has no fused multiply-add
  (OPENBLAS_CORETYPE=Sandybridge); a kernel with FMA rounds each product
  into the sum instead, so pandas' last bits, and under cancellation more,
  depend on the machine (known.json's value_divergences).
- Series.corr (Pearson): nanops' _pearson_corr with numpy (centred, scaled,
  np.dot).

min_periods is converted as each of pandas' routines takes it: nancorr's
int64 (a number's __int__, truncated; None is 1), nancorr_spearman's and
nancorr_kendall's Py_ssize_t (an index only), a callable's comparison with
a numpy int64.
"""

import decimal
import math
import operator
import warnings

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import INTS, FLOATS, is_missing
from ._pd_datetime import DT

__all__ = ["check_method", "numeric_positions", "numeric_labels", "float_arrays", "frame_corr", "frame_cov",
           "series_corr", "series_cov"]

_NAN = float("nan")
_METHOD_ERROR = "method must be either 'pearson', 'spearman', 'kendall', or a callable, '%s' was supplied"


class _UFuncTypeError(TypeError):
    """NumPy's UFuncTypeError (a TypeError) by name: the Core API has no
    numpy class to raise."""


_UFuncTypeError.__name__ = _UFuncTypeError.__qualname__ = "UFuncTypeError"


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


def _float(v):
    # (a value as NumPy stores it into a float64 array: float(), bytes parsed as their ASCII text)
    if isinstance(v, (bytes, bytearray)):
        try:
            return float(bytes(v).decode("ascii"))
        except (UnicodeDecodeError, ValueError):
            raise ValueError("could not convert string to float: %r" % (v,)) from None
    return float(v)


def _block_order(cols):
    """The positions in the order pandas converts a frame's blocks: as its
    constructor forms them, one per dtype in the order the dtypes first
    appear, a dtype's columns in order."""
    keys = {}
    for j, c in enumerate(cols):
        k = c.dtype if isinstance(c.dtype, str) else id(c.dtype)
        keys.setdefault(k, []).append(j)
    return [j for js in keys.values() for j in js]


def float_arrays(cols, owner, blocks=False):
    """Each column as a float64 array (to_numpy(dtype=float, na_value=nan)):
    numbers as they are, str and object values through float() column by
    column, a frame's (blocks) in the order pandas converts its blocks, so
    the first failure is pandas'."""
    out = [None] * len(cols)
    for j in (_block_order(cols) if blocks else range(len(cols))):
        c = cols[j]
        if c.dtype is DT:
            raise _unsupported("%s of a datetime64[us] column" % owner)
        if c.is_list:
            out[j] = np.array([_NAN if is_missing(v) else _float(v) for v in c._pd_values], dtype=np.float64)
        else:
            out[j] = np.array(c._pd_values, dtype=np.float64)
    return out


def _int64_arg(minp):
    # (nancorr's <int64_t>minp: Cython takes an index, else any object through its type's __int__ (a float, a
    # Decimal, a Fraction, a 0-d array, truncated); a str or a complex is "an integer is required")
    if minp is None:
        return 1
    _zero_dim(minp)
    try:
        v = operator.index(minp)
    except TypeError:
        if isinstance(minp, (str, bytes, bytearray, complex)):
            # (no __int__: int() parses a str, Cython doesn't)
            raise TypeError("an integer is required") from None
        try:
            v = int(minp)
        except TypeError:
            raise TypeError("an integer is required") from None
    if not -(1 << 63) <= v < (1 << 63):
        raise OverflowError("Python int too large to convert to C long")
    return v


def _ssize_arg(minp):
    # (nancorr_spearman's and nancorr_kendall's Py_ssize_t minp: an index only, None too refused)
    if isinstance(minp, np.ndarray) and (minp.ndim or minp.dtype.kind not in "iu"):
        raise TypeError("only integer scalar arrays can be converted to a scalar index")
    try:
        v = operator.index(minp)
    except TypeError:
        if isinstance(minp, np.generic):
            # (CPython's message names a numpy scalar's type as 'numpy.float64', a Decimal's as 'decimal.Decimal')
            raise TypeError("'numpy.%s' object cannot be interpreted as an integer" % type(minp).__name__) from None
        if isinstance(minp, decimal.Decimal):
            raise TypeError("'decimal.Decimal' object cannot be interpreted as an integer") from None
        raise
    if not -(1 << 63) <= v < (1 << 63):
        raise OverflowError("Python int too large to convert to C ssize_t")
    return v


def _zero_dim(x):
    # (NumPy 2.5's int() and float() of an array: only a 0-d one)
    if isinstance(x, np.ndarray) and x.ndim:
        raise TypeError("only 0-dimensional arrays can be converted to Python scalars")


def _fp_error(kind, what):
    # (a floating-point error NumPy's dot reports, as np.errstate has it reported)
    mode = np.geterr()[kind]
    if mode == "ignore":
        return
    msg = "%s encountered in %s" % ({"invalid": "invalid value", "over": "overflow", "divide": "divide by zero"}[kind], what)
    if mode == "raise":
        raise FloatingPointError(msg)
    warnings.warn(msg, RuntimeWarning, stacklevel=5)


def _checked(what, r, *xs):
    """r, the result of NumPy's elementwise what of xs, with the errors
    NumPy reports after it (np.errstate's modes): an overflow where finite
    operands give an infinity, an invalid value where operands without NaN
    give NaN."""
    finite = nonnan = True
    for x in xs:
        finite = finite & np.isfinite(x)
        nonnan = nonnan & ~np.isnan(x)
    if bool(_scalar((np.isinf(r) & finite).any())):
        _fp_error("over", what)
    if bool(_scalar((np.isnan(r) & nonnan).any())):
        _fp_error("invalid", what)
    return r


def _rows_ok(X, pairs=False):
    """For _checked of a reduction over X's rows: whether each row (each
    pair of rows if pairs) is finite, and has no NaN."""
    finite = np.isfinite(X).all(axis=1)
    nonnan = (~np.isnan(X)).all(axis=1)
    if pairs:
        finite = finite.reshape((-1, 1)) & finite.reshape((1, -1))
        nonnan = nonnan.reshape((-1, 1)) & nonnan.reshape((1, -1))
    return np.where(finite, 0.0, np.where(nonnan, np.inf, _NAN)),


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
    is refused, bytes parsed, a NumPy complex's real part with a
    ComplexWarning)."""
    if c is None:
        return _NAN
    if isinstance(c, np.ndarray):
        if c.ndim:
            raise ValueError("setting an array element with a sequence.")
        c = c[()]
    elif isinstance(c, (list, tuple)):
        raise ValueError("setting an array element with a sequence.")
    if isinstance(c, np.complexfloating):
        from numpy.exceptions import ComplexWarning
        warnings.warn("Casting complex values to real discards the imaginary part", ComplexWarning, stacklevel=4)
        return float(c.real)
    return _float(c)


def _below(count, minp):
    """valid.sum() < min_periods: a numpy int64 compared as NumPy compares
    it (with an array or a list elementwise, then its truth; with a complex
    number by real, then imaginary part)."""
    n = np.int64(count)
    if isinstance(minp, (complex, np.complexfloating)):
        return count < minp.real or (count == minp.real and 0 < minp.imag)
    if isinstance(minp, (list, tuple, np.ndarray)):
        a = np.asarray(minp)
        if a.dtype.kind == "c":
            r = (count < a.real) | ((count == a.real) & (0 < a.imag))
        else:
            r = n < a
        return bool(r)
    return n < minp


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
            if _below(_scalar(valid.sum()), min_periods):
                c = _NAN
            elif i == j:
                c = 1.0
            elif not bool(_scalar(valid.all())):
                c = method(arrays[i][valid], arrays[j][valid])
            else:
                c = method(arrays[i], arrays[j])
            # (stored twice, at [i, j] and [j, i], as pandas stores it: a ComplexWarning each time)
            out[i][j] = _stored(c)
            out[j][i] = _stored(c) if i != j else out[i][j]
    return out


# --- DataFrame.corr and DataFrame.cov -------------------------------------------

def _data(frame, numeric_only):
    js = numeric_positions(frame._pd_cols, numeric_only)
    cols = [frame._pd_cols[j] for j in js]
    return cols, numeric_labels(frame._pd_columns, js, len(js) == len(frame._pd_cols))


def _is(method, name):
    # (pandas' method == name, by its truth: an array of the name compares elementwise, one of two values is
    # ambiguous)
    return method == name if isinstance(method, str) else bool(method == name)


def frame_corr(frame, method, min_periods, numeric_only):
    cols, labels = _data(frame, numeric_only)
    arrays = float_arrays(cols, "DataFrame.corr", True)
    if _is(method, "pearson"):
        out = nancorr(arrays, min_periods)
    elif _is(method, "spearman"):
        out = nancorr_spearman(arrays, min_periods)
    elif _is(method, "kendall"):
        out = nancorr_kendall(arrays, min_periods)
    elif callable(method):
        # (pandas passes rows of its float64 array: read-only where it is a view of the frame's one block, its
        # columns floats of one dtype in a frame as the constructor consolidated it; integers and bools, floats of
        # two dtypes, or a frame whose columns are in several blocks (a column added or replaced, pd.concat's,
        # read_csv's, copy=False's) give a writable copy. Frames other methods derive are taken as several blocks:
        # writable, where pandas' may be read-only)
        readonly = bool(cols) and cols[0].dtype in FLOATS and all(c.dtype == cols[0].dtype for c in cols) and \
            frame._pd_one_block()
        out = callable_corr(arrays, method, min_periods, readonly)
    else:
        raise ValueError(_METHOD_ERROR % (method,))
    return _frame(out, labels)


_GEMM_Q = 256


def _k_blocks(n):
    # (OpenBLAS's level-3 k loop: blocks of GEMM_Q, a remainder between GEMM_Q and 2 * GEMM_Q in two halves)
    out, ls = [], 0
    while ls < n:
        m = n - ls
        if m >= 2 * _GEMM_Q:
            m = _GEMM_Q
        elif m > _GEMM_Q:
            m = (m + 1) // 2
        out.append(m)
        ls += m
    return out


def _syrk_sum(p):
    """The sum of the products p as OpenBLAS's syrk adds them without FMA:
    each k-block's in order from 0, then the blocks' sums in order."""
    sizes = _k_blocks(len(p))
    full = 0
    while full < len(sizes) and sizes[full] == _GEMM_Q:
        full += 1
    parts = [np.zeros(1)]
    if full:
        head = np.concatenate((np.zeros((full, 1)), p[:full * _GEMM_Q].reshape((full, _GEMM_Q))), axis=1)
        parts.append(np.cumsum(head, axis=1)[:, -1])
    at = full * _GEMM_Q
    for m in sizes[full:]:
        parts.append(np.cumsum(np.concatenate((np.zeros(1), p[at:at + m])))[-1:])
        at += m
    return float(_scalar(np.cumsum(np.concatenate(parts))[-1]))


def _fact(n, ddof):
    """numpy's fact = X.shape[1] - ddof, ddof's type kept (a numpy unsigned
    integer wraps around, with NumPy's overflow warning)."""
    if isinstance(ddof, np.unsignedinteger):
        bits = 8 * ddof.dtype.itemsize
        if n >= 1 << bits:
            raise OverflowError("Python integer %d out of bounds for %s" % (n, ddof.dtype))
        v = n - int(ddof)
        if v < 0:
            mode = np.geterr()["over"]
            if mode == "raise":
                raise FloatingPointError("overflow encountered in scalar subtract")
            if mode != "ignore":
                warnings.warn("overflow encountered in scalar subtract", RuntimeWarning, stacklevel=5)
            v += 1 << bits
        # (a value past 2**53 as float64 holds it: the reciprocal is NumPy's)
        return float(v)
    return n - ddof


def _np_cov(arrays, ddof):
    """numpy's cov of the rows (each array one variable): a K x K float64
    array."""
    if ddof is not None:
        _zero_dim(ddof)
        if ddof != int(ddof):
            raise ValueError("ddof must be integer")
    if ddof is None:
        ddof = 1
    k = len(arrays)
    if not k:
        # (numpy's cov of no variables: an empty result, after the check of ddof)
        return np.zeros((0, 0))
    n = len(arrays[0])
    X = np.array(arrays, dtype=np.float64).reshape((k, n))
    # (NumPy's floating-point errors and warnings, step by step: the mean's overflow and invalid value are numpy's
    # own, its reduction reporting them; the later steps' are checked here)
    if n:
        avg = X.mean(axis=1)
    else:
        warnings.warn("Mean of empty slice", RuntimeWarning, stacklevel=4)
        _fp_error("invalid", "divide")
        avg = np.full(k, _NAN)
    fact = _fact(n, ddof)
    if fact <= 0:
        warnings.warn("Degrees of freedom <= 0 for slice", RuntimeWarning, stacklevel=4)
        fact = 0.0
    avg = avg.reshape((k, 1))
    X = _checked("subtract", X - avg, X, avg)
    c = np.zeros((k, k))
    for i in range(k):
        for j in range(i + 1):
            c[i, j] = c[j, i] = _syrk_sum(X[i] * X[j])
    # (dot's errors, which NumPy reports after the BLAS call)
    _checked("dot", c, *_rows_ok(X, True))
    if not isinstance(fact, (int, float, np.integer, np.floating)) and \
            not (isinstance(fact, np.ndarray) and fact.dtype.kind in "biuf"):
        # (an object (a Fraction, a Decimal): np.true_divide(1, fact) is an object, which c *= refuses)
        raise _UFuncTypeError("Cannot cast ufunc 'multiply' output from dtype('O') to dtype('float64') with casting "
                              "rule 'same_kind'")
    if fact == 0:
        _fp_error("divide", "divide")
    scale = np.true_divide(1, fact)
    return _checked("multiply", c * scale, c, scale)


def frame_cov(frame, min_periods, ddof, numeric_only):
    cols, labels = _data(frame, numeric_only)
    if any(c.dtype is DT for c in frame._pd_cols):
        raise TypeError("DataFrame contains columns with dtype datetime64 or timedelta64, which are not supported for cov.")
    arrays = float_arrays(cols, "DataFrame.cov", True)
    if all(not bool(_scalar(np.isnan(a).any())) for a in arrays):
        n = len(arrays[0]) if arrays else len(frame)
        if min_periods is not None and min_periods > n:
            out = [[_NAN] * len(arrays) for _ in arrays]
        else:
            c = _np_cov(arrays, ddof)
            out = [[float(_scalar(c[i, j])) for j in range(len(arrays))] for i in range(len(arrays))]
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
    return np.float64(float(_scalar(_np_cov(list(pair), ddof)[0, 1])))
