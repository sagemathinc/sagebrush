"""Moving sums, means, variances and the like over the kernels of engine/algo-windows-roll-moments.

`moving` is what MATLAB's movsum, movmean, movvar and movstd ask (lib/_matlab_data.py).  `rolling`, `expanding` and
`weighted` are pandas' windows on plain arrays, with pandas 3.1.2's arguments, defaults and messages: for a front end that
has the labels.  A window's result depends on that window alone, whatever large values another one holds.  A sum is the
double nearest the exact one, a mean too but for ties beyond 30 digits, also where the window's values cancel;
engine/algo-windows-roll-moments/SPEC.md has the bounds of the others, and lists where pandas' differs.
"""

from operator import index

import numpy as np
import _algos

_STATS = {"count": 0, "sum": 1, "mean": 2, "var": 3, "std": 4, "sem": 5, "skew": 6, "kurt": 7, "cov": 8, "corr": 9}
_CLOSED = {"right": 0, "left": 1, "both": 2, "neither": 3}
_ERRORS = {-10: "a window ends after the last row",
           -11: "index values must be monotonic",
           -12: "the weights must be finite, and for a variance not negative",
           -13: "too many rows for the arithmetic"}
# how the windows are given: ROLL in engine/algos-windows/src/roll_moments.rs
_ARRAYS, _FIXED, _AROUND = 0, 1, 2


def _done(got):
    if type(got) is int:
        raise ValueError(_ERRORS[got])
    return got


def _roll(x, columns, stat, ddof, least, windows, y=None, center=False, closed=0, step=1, least_rows=0, nan=False,
          inf=False, single=False):
    """The statistic of the columns that x holds one after the other: a row for each.  windows: (how, p, q), or the arrays
    of first rows and of the rows after the last."""
    start = end = None
    longest = p = q = 0
    if len(windows) == 2:
        start, end = windows
        how, longest = _ARRAYS, int(np.max(end.astype(np.int64) - start, initial=0))
    else:
        how, p, q = windows
    return _done(_algos.call("windows", "roll-moments", (x, y, start, end),
                             (x.size // columns, columns, how, p, q, center, closed, step, _STATS[stat], ddof, least,
                              least_rows, nan, inf, single, longest)))[0]


def moving(A, kb, kf, stat, w, omit, ends):
    """MATLAB's movsum, movmean, movvar or movstd down the columns of A, real and not empty: the kb rows before each and
    the kf after it.  w: 1 divides a variance by the number of values; omit: NaN left out; ends: 'shrink', 'fill',
    'discard' or a real number.  None where that number would be needed far more often than there are data."""
    L, R = A.shape
    k = kb + kf + 1
    x = np.ascontiguousarray(A.T, dtype=np.float64)
    windows, least_rows = (_AROUND, kb, kf), 0
    if ends == "discard" or not isinstance(ends, str) and ends == ends:
        if ends != "discard":
            if k > 4 * L:
                return None  # (the column would be mostly padding)
            padded = np.full((R, L + kb + kf), ends, dtype=np.float64)
            padded[:, kb:kb + L] = x
            x = padded
        start = np.arange(x.shape[1] - k + 1, dtype=np.uint32)
        windows = start, start + np.uint32(k)
    elif ends != "shrink" and not omit:
        least_rows = k  # ('fill': NaN beyond the ends)
    return _roll(x, R, stat, 1 - w, 0, windows, least_rows=least_rows, nan=not omit, inf=True, single=w == 0).T


# ------------------------------------------------------------------ pandas' windows

def _whole(v):
    return isinstance(v, (int, np.integer)) and not isinstance(v, (bool, np.bool_))


def _check(center, min_periods, closed, step, window=None, span=False):
    """pandas' checks, in its order; window: None for expanding"""
    if not isinstance(center, (bool, np.bool_)):
        raise ValueError("center must be a boolean")
    if min_periods is not None:
        if not _whole(min_periods):
            raise ValueError("min_periods must be an integer")
        if min_periods < 0:
            raise ValueError("min_periods must be >= 0")
        if _whole(window) and not span and min_periods > window:
            raise ValueError(f"min_periods {min_periods} must be <= window {window}")
    if closed is not None and closed not in _CLOSED:
        raise ValueError("closed must be 'right', 'left', 'both' or 'neither'")
    if step is not None:
        if not _whole(step):
            raise ValueError("step must be an integer")
        if step < 0:
            raise ValueError("step must be >= 0")
    if window is not None and (not _whole(window) or window < 0):
        raise ValueError("window must be an integer 0 or greater")
    if step == 0:
        raise ZeroDivisionError("division by zero")


def _floats(x):
    x = np.asarray(x)
    if x.dtype.kind == "c":
        raise TypeError("moving statistics of complex numbers are not supported")
    return x.astype(np.float64, copy=False)


def _columns(x):
    """x, a column or a table with rows first, as contiguous columns; how many; and whether it was a table"""
    x = _floats(x)
    if x.ndim not in (1, 2):
        raise ValueError("the data must have one dimension or two")
    return np.ascontiguousarray(x.T), x.shape[1] if x.ndim == 2 else 1, x.ndim == 2


def _ddof(ddof):
    ddof = index(ddof)
    if ddof < 0:
        raise ValueError("ddof must be >= 0")
    return ddof


def _groups(groups, n):
    g = np.array([index(v) for v in groups], dtype=np.int64)
    if np.any(g < 0) or g.sum() != n:
        raise ValueError("the groups' numbers of rows must add up to the number of rows")
    return g


def _halves(times):
    # (an int64 as two uint32: a kernel takes no int64)
    return np.frombuffer(np.asarray(times, dtype=np.int64).tobytes(), dtype=np.uint32)


def _windows(n, window, center, closed, step, on, groups):
    """the first rows of the windows, and the rows after their last, by time (`on`) or within groups of rows"""
    if on is not None:
        on = np.asarray(on)
        if on.dtype.kind not in "iu":
            raise TypeError("on must be int64 times")
        if on.shape != (n,):
            raise ValueError("on must have a time for each row")
        g = None if groups is None else groups.astype(np.uint32)
        return _done(_algos.call("windows", "roll-moments-times", (_halves(on), _halves([window]), g),
                                 (center, closed, step)))
    counts = -(-groups // step)
    size, base = np.repeat(groups, counts), np.repeat(np.cumsum(groups) - groups, counts)
    i = (np.arange(size.size) - np.repeat(np.cumsum(counts) - counts, counts)) * step
    # (as Bounds::fixed: the window's first and last row, counted from row i, then the ends)
    window = min(window, 2 * n + 2)  # (no int64 overflows)
    last = max((window - 1) // 2, 0) if center else 0
    first = last - window + 1 - (closed in (1, 2)) - (window == 0 and closed == 2)
    last -= closed in (1, 3) or window == 0 and closed == 2
    end = np.clip(i + last + 1, 0, size)
    return tuple((base + v).astype(np.uint32) for v in (np.minimum(np.clip(i + first, 0, size), end), end))


def _table(x, stat, ddof, bias, least, windows, other, **options):
    if stat not in _STATS:
        raise ValueError(f"no moving statistic {stat!r}")
    data, columns, table = _columns(x)
    y = None
    if stat in ("cov", "corr"):
        y = np.ascontiguousarray(_floats(other))
        if table or y.shape != data.shape:
            raise ValueError("a moving covariance takes two columns of one length")
    if table and columns == 0:
        rows = len(windows[0]) if len(windows) == 2 else -(-len(x) // options.get("step", 1))
        return np.empty((rows, 0))
    got = _roll(data, columns, stat, not bias if stat in ("skew", "kurt") else _ddof(ddof), least, windows, y, **options)
    return got.T if table else got[0]


def rolling(x, stat, window, min_periods=None, center=False, closed=None, step=None, *, ddof=1, bias=False, other=None,
            on=None, groups=None, bounds=None):
    """pandas' rolling(window, ...).stat() of a column, or of each column of a table: float64.

    stat: count, sum, mean, var, std, sem, skew, kurt, and with `other`, a second column, cov and corr.  on: a sorted int64
    time for each row; the window is then a span in its unit.  groups: the numbers of rows of groups that follow one another
    (groupby().rolling()).  bounds: arrays of the windows' first rows and of the rows after their last (an indexer's), the
    window, if given, being the default of min_periods, else 0."""
    if window is None and bounds is None:
        raise ValueError("window must be an integer 0 or greater")
    _check(center, min_periods, closed, step, window, on is not None)
    if on is not None and window == 0:
        raise ValueError("the window must be a positive span of time")
    if min_periods is None:
        min_periods = 1 if on is not None else 0 if window is None else window
    n, ends, step = len(x), _CLOSED[closed or "right"], 1 if step is None else index(step)
    if bounds is not None:
        start, end = (np.asarray(b) for b in bounds)
        if start.ndim != 1 or start.shape != end.shape or start.dtype.kind not in "iu" or end.dtype.kind not in "iu":
            raise ValueError("start and end must be integer arrays of one length")
        if np.any(end > n) or np.any(start < 0) or np.any(end < 0):
            raise ValueError("start and end must be rows of the data")
        end = np.ascontiguousarray(end, dtype=np.uint32)
        return _table(x, stat, ddof, bias, min_periods, (np.minimum(start, end).astype(np.uint32), end), other)
    if on is None and groups is None:
        return _table(x, stat, ddof, bias, min_periods, (_FIXED, window, 0), other, center=center, closed=ends, step=step)
    groups = None if groups is None else _groups(groups, n)
    return _table(x, stat, ddof, bias, min_periods, _windows(n, window, center, ends, step, on, groups), other)


def expanding(x, stat, min_periods=1, *, ddof=1, bias=False, other=None, groups=None):
    """pandas' expanding(min_periods).stat(): the window of a row is all rows up to it, in its group if there are `groups`"""
    _check(False, min_periods, None, None)
    n = len(x)
    windows = (_AROUND, n, 0) if groups is None else _windows(n, n, False, 0, 1, None, _groups(groups, n))
    return _table(x, stat, ddof, bias, min_periods, windows, other)


def weighted(x, stat, weights, min_periods=None, center=False, closed=None, step=None, *, ddof=1):
    """pandas' rolling(len(weights), win_type=...).stat() of a column: sum, mean, var or std, the last weight at the row itself
    (`closed` changes nothing, as in pandas).  var is sum w (x - m)^2 / W times n / (n - ddof), n the number of weights
    other than 0: the same for a window whatever came before it, as pandas' is not."""
    if stat not in ("sum", "mean", "var", "std"):
        raise ValueError(f"no weighted moving statistic {stat!r}")
    x, w = (np.ascontiguousarray(_floats(v)) for v in (x, weights))
    if x.ndim != 1 or w.ndim != 1:
        raise ValueError("the data and the weights must have one dimension")
    k = len(w)
    _check(center, min_periods, closed, step, k)
    before = k - 1 - ((k - 1) // 2 if center else 0) if k else 0
    return _done(_algos.call("windows", "roll-moments-weighted", (x, w),
                             (before, 1 if step is None else step, _STATS[stat], _ddof(ddof),
                              max(k if min_periods is None else min_periods, 1), 0, False, False, False)))[0]
