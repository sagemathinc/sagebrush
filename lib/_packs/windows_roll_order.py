"""Rolling minimum, maximum, median, quantile and rank, over the kernels of engine/algo-windows-roll-order.

`moving` is for MATLAB's movmin, movmax and movmedian (lib/_matlab_data.py), `ranks` for SciPy's rank filters
(lib/scipy/ndimage.py); `rolling`, `expanding` and `listed` take pandas' arguments, for a pandas that has them.  A call
takes O(log(window)) time a row at most, whatever the data.
"""

from operator import index

import numpy as np
import _algos

_STATS = {"min": 0, "max": 1, "median": 2, "quantile": 3, "rank": 4}
_HOW = {"linear": 0, "lower": 1, "higher": 2, "midpoint": 3, "nearest": 4}
_TIES = {"average": 0, "min": 1, "max": 2}
_CLOSED = {None: 0, "right": 0, "left": 1, "both": 2, "neither": 3}
_FIXED, _AROUND, _EXPANDING, _LISTED = range(4)
# (the kernel's own errors, in its order)
_ERRORS = ("a series may have at most 4294967294 rows", "the quantile must be in [0, 1]", "step must be at least 1",
           "the width of a time window must be positive", "index values must be monotonic",
           "the windows' starts and ends must not decrease", "a window ends outside the data")


def _done(got):
    if type(got) is int:
        raise ValueError(_ERRORS[-10 - got])
    return got


def ready():
    """Fetch the kernels, or raise what says why they aren't there: for a caller that can do without them."""
    _algos.room("windows", "roll-order", (0,), (0,) * 16)


def _roll(x, stat, kind, a=0, b=0, center=False, closed=0, least=1, propagate=False, infinite=False, bounds=(None, None),
          first=0, second=0, pct=False):
    """A statistic of the windows of each row of x: a row of results for each.  (The numbers of ROLL in
    engine/algos-windows/src/roll_order.rs; a and b are at most a little more than the rows, where more changes nothing.)"""
    x = np.ascontiguousarray(x, dtype=np.float64)
    series, rows = x.shape
    if kind == _FIXED:
        widest, results = a + 1, -(-rows // b)
    elif kind == _AROUND:
        widest, results = a + b + 1, rows
    elif kind == _EXPANDING:
        widest, results = rows, rows
    else:
        start, end = bounds
        results = len(start)
        widest = max(0, int((end.astype(np.int64) - start).max())) if results else 0
    # (more observations than rows are never there)
    least = min(least, rows + 1)
    return _done(_algos.call("windows", "roll-order", (x, *bounds), (
        rows, series, results, widest, kind, a, b, center, closed, least, propagate, infinite, _STATS[stat], first,
        second, pct)))[0]


def moving(A, before, after, stat, omit, ends, middle):
    """MATLAB's movmin, movmax and movmedian down the columns of a real A: over each element, `before` before it and
    `after` after it.  omit: without the NaN; ends: "shrink", "discard" (with a window that fits), "fill" or a number;
    middle(lo, hi): the mean of a median's middle two."""
    n = A.shape[0]
    x = A.T
    v = None if ends in ("shrink", "discard") else ends
    if ends == "fill":
        v = {"max": -np.inf, "min": np.inf, "median": np.nan}[stat]
    kb, kf, at = min(before, n), min(after, n), 0
    if v is not None and stat == "median" and v == v:
        # The value stands before and after the data.  2 n + 2 of them are enough: a window that reaches past these
        # has more copies of it than twice its other values, so both middle values are v, with these and with more.
        kb, kf = min(before, 2 * n + 2), min(after, 2 * n + 2)
        at = kb
        wide = np.full((x.shape[0], kb + n + kf), v, dtype=np.float64)
        wide[:, kb:kb + n] = x
        x, v = wide, None
    more = dict(kind=_AROUND, a=kb, b=kf, propagate=not omit)
    if stat == "median":
        lo, hi = (_roll(x, "quantile", first=0.5, second=_HOW[how], **more)[:, at:at + n] for how in ("lower", "higher"))
        # (hi where they are equal: 0 for -0 and 0)
        got = np.where(lo == hi, hi, middle(lo, hi))
    else:
        got = _roll(x, stat, **more)
    if v is not None:
        i = np.arange(n)
        cut = (i < min(before, n)) | (i + min(after, n) > n - 1)  # (a window may be longer than an int64 holds)
        if v != v:
            if not omit:
                got[:, cut] = np.nan
        else:
            # (a window of missing values alone has v, unless a missing value makes it missing)
            op = {("max", True): np.fmax, ("max", False): np.maximum, ("min", True): np.fmin, ("min", False): np.minimum}
            got[:, cut] = op[stat, bool(omit)](got[:, cut], v)
    if stat != "median":
        got = _last_zero(got, x, before, after, v)
    return got[:, before:n - after].T if ends == "discard" else got.T


def _last_zero(got, x, before, after, v):
    """Extremes `got` that are 0 with the sign of the last zero in their window, v beyond the ends included: what the loop
    for small windows (lib/_matlab_data.py) gives, so that a zero's sign doesn't depend on the size."""
    none = got == 0
    if not none.any():
        return got
    zero, outside, n = x == 0, v is not None and v == 0, x.shape[1]
    minus = np.signbit(np.where(zero, x, 0.0))
    if not outside and (not minus.any() or np.array_equal(minus, zero)):
        return got
    i = np.arange(n)
    end = i + min(after, n)
    # (the zeros' places in all rows one after the other, and how many there are up to each window's end)
    at, row = np.append(np.flatnonzero(zero), -1), np.arange(len(x))[:, None] * n
    last = at[np.cumsum(zero.reshape(-1)).reshape(x.shape)[:, np.minimum(end, n - 1)] - 1]
    of = x.reshape(-1)[last]
    last = last - row
    if outside:
        # (a window longer than the data on one side has its v last, as there)
        of = np.where((last < np.maximum(i - min(before, n), 0)) | (end > n - 1) | (max(before, after) > n - 1), v, of)
    return np.where(none, of, got)


def ranks(x, size, rank):
    """The value with `rank` smaller ones, in order, among each `size` neighbours along x's last axis (without NaN):
    size - 1 fewer than x has."""
    rows = x.shape[-1]
    n = rows - size + 1
    # (position rank of size: the nearest one to q (size - 1), whichever way that is rounded)
    got = _roll(x.reshape(-1, rows), "quantile", _AROUND, 0, size - 1, first=rank / (size - 1) if size > 1 else 0.0,
                second=_HOW["nearest"])
    return got[:, :n].reshape(x.shape[:-1] + (n,))


# ------------------------------------------------------------------ pandas' arguments

def _whole(x):
    return isinstance(x, (int, np.integer)) and not isinstance(x, (bool, np.bool_))


def _least(min_periods, default):
    if min_periods is None:
        return default
    if not _whole(min_periods):
        raise ValueError("min_periods must be an integer")
    if min_periods < 0:
        raise ValueError("min_periods must be >= 0")
    return index(min_periods)


def _pandas(x, stat, options, **windows):
    """The statistic of a series, or of each column of a table, with the options of pandas' method of that name."""
    if stat not in _STATS:
        raise ValueError(f"stat must be one of {', '.join(_STATS)}, not {stat!r}")
    x = np.asarray(x)
    if x.dtype.kind not in "biuf":
        raise TypeError("No numeric types to aggregate")
    if x.ndim not in (1, 2):
        raise ValueError("a series or a table is needed")
    known = {"quantile": {"q": None, "interpolation": "linear"},
             "rank": {"method": "average", "ascending": True, "pct": False}}.get(stat, {})
    for name in options:
        if name not in known:
            raise TypeError(f"{stat}() got an unexpected keyword argument {name!r}")
    options = {**known, **options}
    if stat == "quantile":
        q, how = options["q"], options["interpolation"]
        if q is None or isinstance(q, str):
            raise TypeError(f"must be real number, not {type(q).__name__}")
        q = float(q)
        if not 0 <= q <= 1:
            raise ValueError(f"quantile value {q} not in [0, 1]")
        if how not in _HOW:
            raise ValueError(f"Interpolation '{how}' is not supported")
        windows.update(first=q, second=_HOW[how])
    elif stat == "rank":
        if options["method"] not in _TIES:
            raise ValueError(f"Method '{options['method']}' is not supported")
        windows.update(first=_TIES[options["method"]], second=bool(options["ascending"]), pct=bool(options["pct"]))
    got = _roll(x.T if x.ndim == 2 else x[None], stat, infinite=True, **windows)
    return got.T if x.ndim == 2 else got[0]


def _indices(a):
    """window bounds as the kernel takes them"""
    a = np.asarray(a)
    if a.ndim != 1 or a.size and a.dtype.kind not in "iu":
        raise ValueError("the windows' starts and ends must be integers in a row")
    if a.size and (a.min() < 0 or a.max() >= 2**32):
        raise ValueError(_ERRORS[6])
    return np.ascontiguousarray(a, dtype=np.uint32)


def rolling(x, stat, window, min_periods=None, center=False, closed=None, step=None, times=None, **options):
    """pandas' x.rolling(window, min_periods, center, closed=closed, step=step).stat(**options), as an array.

    stat: "min", "max", "median", "quantile" (q, interpolation) or "rank" (method, ascending, pct).  With `times` (the
    index as int64, rising or falling) the window is a length of time in the same unit.  NaN and the infinities are
    missing.  Unlike pandas 3.1: a rank is always that of the window's own rows (pandas repeats the last one where rows
    leave a window and none comes in), linear quantiles are correctly rounded, a median of large numbers doesn't
    overflow, -0 counts as less than 0, and a q that is NaN, a step of 0 and a length of time that isn't positive are
    refused."""
    # (the checks in pandas' order)
    least = _least(min_periods, 1 if times is not None else None)
    if times is None and least is not None and _whole(window) and least > window:
        raise ValueError(f"min_periods {least} must be <= window {window}")
    if center is not None and not isinstance(center, (bool, np.bool_)):
        raise ValueError("center must be a boolean")
    if closed not in _CLOSED:
        raise ValueError("closed must be 'right', 'left', 'both' or 'neither'")
    if step is not None:
        if not _whole(step):
            raise ValueError("step must be an integer")
        if step < 0:
            raise ValueError("step must be >= 0")
        if step == 0:
            raise ValueError("step must be at least 1")
    rows, closed, center = np.shape(x)[0], _CLOSED[closed], bool(center)
    if times is None:
        if not _whole(window) or window < 0:
            raise ValueError("window must be an integer 0 or greater")
        window = index(window)
        least = window if least is None else least
        # (a window of more than twice the rows holds them all from every row, centred or not)
        return _pandas(x, stat, options, kind=_FIXED, a=min(window, 2 * rows + 2), b=min(index(step or 1), max(rows, 1)),
                       center=center, closed=closed, least=least)
    if step is not None:
        raise NotImplementedError("step is not supported with frequency windows")
    t = np.array(times)
    if t.shape != (rows,) or rows and t.dtype.kind not in "iu":
        raise ValueError("times must be integers, one for each row")
    t = t.astype(np.int64)
    if rows and t[0] > t[-1]:
        t = ~t  # (falling: the same distances, rising)
    halves = np.frombuffer(np.append(t, np.int64(index(window))).tobytes(), dtype=np.uint32)
    bounds = _done(_algos.call("windows", "roll-times", (halves,), (center, closed)))
    return _pandas(x, stat, options, kind=_LISTED, bounds=tuple(bounds), least=least)


def expanding(x, stat, min_periods=1, **options):
    """pandas' x.expanding(min_periods).stat(**options), as an array: each row's window is all rows up to it."""
    return _pandas(x, stat, options, kind=_EXPANDING, least=_least(min_periods, 1))


def listed(x, stat, start, end, min_periods=1, **options):
    """The statistic of the rows start[i] <= j < end[i] for each i, as pandas has it with a BaseIndexer.  Neither the
    starts nor the ends may decrease."""
    start, end = _indices(start), _indices(end)
    if len(start) != len(end):
        raise ValueError(f"start ({len(start)}) and end ({len(end)}) bounds must be the same length")
    return _pandas(x, stat, options, kind=_LISTED, bounds=(start, end), least=_least(min_periods, 1))
