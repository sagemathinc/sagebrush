"""Filling the gaps of columns, over the kernels of engine/algo-frames-fill: MATLAB's fillmissing for the methods previous,
next, nearest and linear (lib/_matlab_data.py), and ffill, bfill and interpolate on arrays as pandas 3 defines them, for
a data frame to call.

Linear interpolation gives the double nearest the exact value; pandas rounds several times, so last digits differ.
"""

import numpy as np
import _algos

_PREVIOUS, _NEXT, _NEAREST_LOWER, _NEAREST_UPPER = range(4)
_LEAVE, _HOLD, _EXTRAPOLATE = range(3)
_FIRST, _LAST, _REFUSE, _REFUSE_IF_MISSING = range(4)
_FORWARD, _BACKWARD, _BOTH = range(3)
_SPAN = 2
_NONE = 2 ** 32 - 1

_DIRECTIONS = {"forward": _FORWARD, "backward": _BACKWARD, "both": _BOTH}
_AREAS = {None: 0, "inside": 1, "outside": 2}


def _done(got):
    if got == -10:
        raise NotImplementedError("Interpolation with NaNs in the index has not been implemented. Try filling those "
                                  "NaNs before interpolating.")
    if got == -11:
        raise ValueError("Expect x to not have duplicates")
    return got


def _numbers(missing, by, limit=None, direction=_FORWARD, area=0, gap=None, ends=(_LEAVE, _LEAVE), duplicates=_LAST):
    """a call's numbers, as engine/algos-frames/src/fill.rs lists them; missing has a row for each column"""
    columns, rows = missing.shape
    codes = () if by is None else by[by != _NONE]
    groups = int(codes.max()) + 1 if len(codes) else 0
    # (a gap has no more rows than its column, so a larger limit is that)
    return (rows, columns, groups, -1 if limit is None else min(limit, rows), direction, area,
            0 if gap is None else _SPAN, 0 if gap is None else gap, *ends, duplicates)


def _source(missing, copy, index=None, by=None, **rules):
    """for each cell the row of its column that it is copied from, _NONE if it stays missing"""
    got = _done(_algos.call("frames", "fill-source", (missing, index, by), (copy, *_numbers(missing, by, **rules))))
    return got[0]


def _linear(values, missing, index=None, by=None, **rules):
    """the values, and what each is: 0 known, 1 filled, 2 missing"""
    return _done(_algos.call("frames", "fill-linear", (values, missing, index, by), _numbers(missing, by, **rules)))


# ------------------------------------------------------------------ MATLAB's fillmissing

def _whole(t):
    """whether all distances of t are exact in double arithmetic"""
    return bool(np.all((np.abs(t) <= 2.0 ** 52) & (t == np.floor(t))))


def _wide(Fm, t, maxgap):
    """The missing entries whose gap is wider than maxgap, as _fill_vector of lib/_matlab_data.py measures it: from known value
    to known value, or to the first or last sample point, where a single missing entry is never too wide."""
    n, known = len(t), ~Fm.T
    # (the known values' places in all columns one after the other, and how many there are up to each entry)
    at, start = np.append(np.flatnonzero(known), [known.size, -1]), np.arange(len(known))[:, None] * n
    upto = np.cumsum(known.reshape(-1)).reshape(known.shape)
    before = np.maximum(at[upto - 1] - start, -1).T
    after = np.minimum(at[upto - known] - start, n).T
    size = t[np.minimum(after, n - 1)] - t[np.maximum(before, 0)]
    single = (before < 0) & (after == 1) | (after == n) & (before == n - 2)
    return Fm & ((before >= 0) | (after < n)) & ~single & ~(size <= maxgap)


def fillmissing(F, Fm, t, method, endv, maxgap):
    """The columns of F filled where Fm is true, at the sample points t (None: 1, 2, 3, ...), as fillmissing's 'previous',
    'next', 'nearest' and 'linear' do, with its EndValues and MaxGap: the result, the entries filled, and the columns that
    aren't done here.  None if none is.

    Left to the caller: 'nearest' at sample points that aren't whole numbers, and with these MaxGap but for 'linear', whose
    distances it rounds (0.1, 0.5 and 0.9 are evenly spaced for a person, not for the kernel); and, for 'linear', columns with a
    known value that isn't finite."""
    if t is not None:
        if maxgap is not None and method == "linear" and np.all(np.isfinite(t)) and not _whole(t):
            # (which gaps are too wide by the rounded distances, the values between by the exact ones)
            wide = _wide(Fm, t, maxgap)
            out, filled, left = fillmissing(F, Fm, t, method, endv, None)
            return np.where(wide, F, out), filled & ~wide, left
        if not (_whole(t) if method == "nearest" or maxgap is not None else method != "linear" or np.all(np.isfinite(t))):
            return None
        t = np.ascontiguousarray(t, dtype=np.float64)
    if np.iscomplexobj(F):
        # (each part as real data, put together without arithmetic)
        parts = [fillmissing(x, Fm, t, method, e, maxgap) for x, e in
                 ((F.real, endv if isinstance(endv, str) else endv.real), (F.imag, endv if isinstance(endv, str) else endv.imag))]
        (re, _, left), (im, _, more) = parts
        out = np.zeros(F.shape, dtype=np.complex128)
        out.real, out.imag = re, im
        return out, Fm & ~np.isnan(re) & ~np.isnan(im), left | more
    missing = np.ascontiguousarray(Fm.T, dtype=np.uint8)
    values = np.ascontiguousarray(F.T, dtype=np.float64)
    own = {"previous": (_LEAVE, _HOLD), "next": (_HOLD, _LEAVE), "nearest": (_HOLD, _HOLD),
           "linear": (_EXTRAPOLATE, _EXTRAPOLATE), "none": (_LEAVE, _LEAVE)}
    constant = not isinstance(endv, str)
    ends = own["none" if constant else method if endv == "extrap" else endv]
    rules = {"direction": _BOTH, "gap": maxgap, "duplicates": _REFUSE}
    if method == "linear":
        out, state = _linear(values, missing, t, ends=ends, **rules)
        filled = state == 1
        out = np.where(filled, out, values)
        left = np.any((missing == 0) & ~np.isfinite(values), axis=1)
    else:
        copy = {"previous": _PREVIOUS, "next": _NEXT, "nearest": _NEAREST_UPPER}[method]
        out, filled = _copied(values, missing, _source(missing, copy, t, ends=ends, **rules))
        left = np.zeros(len(values), dtype=bool)
    gaps = missing != 0
    empty = np.all(gaps, axis=1)[:, None]

    def reached(area):
        # (the entries of gaps no wider than MaxGap, there, and all of a column without a known value)
        return gaps & (empty | (_source(missing, _PREVIOUS, t, ends=own["nearest"], area=_AREAS[area], **rules) != _NONE))

    if constant:
        at = reached("outside")
        out = np.where(at, endv, out)
        filled = (filled | at) & ~np.isnan(out)
    rest = gaps & ~filled & ~np.isnan(values)
    if rest.any():
        # (a number declared missing: NaN where its gap was to be filled and there was no value for it)
        out = np.where(rest & reached("inside" if endv == "none" else None), np.nan, out)
    return out.T, filled.T, left


def _copied(values, missing, source):
    """the values gathered, and which were filled: a known NaN fills nothing"""
    found = (missing != 0) & (source != _NONE)
    out = np.where(found, np.take_along_axis(values, np.where(found, source, 0).astype(np.int64), 1), values)
    return out, found & ~np.isnan(out)


# ------------------------------------------------------------------ pandas' ffill, bfill and interpolate, on arrays

def _limit(limit, by):
    if limit is None:
        return None
    if isinstance(limit, (bool, np.bool_)) or not isinstance(limit, (int, np.integer)):
        raise ValueError("Limit must be an integer")
    if by is not None:
        # (a groupby's: -1 is none, and any other below 1 fills nothing)
        return None if limit == -1 else max(0, int(limit))
    if limit < 1:
        raise ValueError("Limit must be greater than 0")
    return int(limit)


def _codes(by, rows):
    """the groups' codes as the kernel takes them, a negative one for no group"""
    if by is None:
        return None
    by = np.asarray(by)
    if by.ndim != 1 or len(by) != rows or by.dtype.kind not in "iu":
        raise ValueError("the groups must be integer codes, one for each row")
    none = by < 0
    if len(by) and by.max() >= 2 * rows:
        by = np.unique(by, return_inverse=True)[1]  # (numbers far apart, such as postal codes, would only cost memory)
    return np.where(none, _NONE, by.astype(np.int64)).astype(np.uint32)


def _missing(a):
    if a.dtype.kind in "fc":
        return np.isnan(a)
    if a.dtype.kind == "O":
        return np.array([x is None or (isinstance(x, (float, np.floating)) and x != x) for x in a.reshape(-1)],
                        dtype=bool).reshape(a.shape)
    return np.zeros(a.shape, dtype=bool)


def _table(a):
    """an array of one or two dimensions, and it with a column for each column"""
    a = np.asarray(a)
    if a.ndim not in (1, 2):
        raise ValueError("the values must have one or two dimensions")
    return a, a.reshape(len(a), -1 if len(a) else 1) if a.ndim == 1 else a


def _carry(values, limit, limit_area, by, back):
    a, A = _table(values)
    by = _codes(by, len(a))
    if by is None and (not a.size or a.dtype.kind not in "fcO"):
        return a.copy()  # (as pandas: no argument is looked at)
    limit, m = _limit(limit, by), _missing(A)
    if limit_area not in _AREAS:
        raise ValueError(f"Invalid limit_area: expecting one of ['inside', 'outside'], got {limit_area}.")
    source = _source(np.ascontiguousarray(m.T, dtype=np.uint8), _NEXT if back else _PREVIOUS, by=by, limit=limit,
                     area=_AREAS[limit_area], direction=_BACKWARD if back else _FORWARD,
                     ends=(_HOLD, _LEAVE) if back else (_LEAVE, _HOLD)).T
    found = source != _NONE
    out = np.take_along_axis(A, np.where(found, source, 0).astype(np.int64), 0) if len(A) else A.copy()
    if not found.all():
        # (what no value reached is missing: integers become floats, as in pandas)
        if out.dtype.kind in "iu":
            out = out.astype(np.float64)
        elif out.dtype.kind not in "fcO":
            out = out.astype(object)
        out[~found] = np.nan
        if by is None and out.dtype.kind == "O":
            out = np.where(found, out, _left_missing(A, m, limit, limit_area, back))
    return out.reshape(a.shape)


def _left_missing(A, m, limit, limit_area, back):
    """What pandas has in an object array where no value reached: the entry itself, None or NaN, but the ones before the first
    value (bfill: after the last) are copies of the first (last) of them, as far as limit and limit_area let it go."""
    if limit_area == "inside" or not len(A):
        return A
    run, i = np.logical_and.accumulate(m[::-1] if back else m, axis=0), np.arange(len(A))[:, None]
    copied = run & (i <= (len(A) if limit is None else limit))
    return np.where(copied[::-1] if back else copied, A[-1] if back else A[0], A)


def ffill(values, limit=None, limit_area=None, by=None):
    """Each missing entry (NaN, or None in an object array) as the last known one before it in its column, at most limit
    in a row; by: group codes, one a row, negative for no group.  In an object array an entry that no value reaches is as in
    pandas: None stays None."""
    return _carry(values, limit, limit_area, by, False)


def bfill(values, limit=None, limit_area=None, by=None):
    """Each missing entry as the next known one after it in its column: see ffill."""
    return _carry(values, limit, limit_area, by, True)


_METHODS = {"linear": (None, (_HOLD, _HOLD), _LAST), "time": (None, (_HOLD, _HOLD), _LAST),
            "index": (None, (_HOLD, _HOLD), _LAST), "values": (None, (_HOLD, _HOLD), _LAST),
            "slinear": (None, (_LEAVE, _LEAVE), _REFUSE_IF_MISSING), "zero": (_PREVIOUS, (_LEAVE, _LEAVE), _REFUSE_IF_MISSING),
            "nearest": (_NEAREST_LOWER, (_LEAVE, _LEAVE), _FIRST)}
_SMOOTH = ("quadratic", "cubic", "barycentric", "polynomial", "krogh", "piecewise_polynomial", "spline", "pchip", "akima",
           "cubicspline", "from_derivatives")


def interpolate(values, method="linear", index=None, limit=None, limit_direction=None, limit_area=None, by=None):
    """Missing entries of each column by interpolation: linear (rows evenly spaced), index, values or time (by index, a
    number for each row), slinear, nearest or zero, as pandas' interpolate; by: group codes, as in ffill."""
    a, A = _table(values)
    if not a.size:
        return a.copy()  # (as pandas: no argument is looked at)
    if not isinstance(method, str):
        raise ValueError(f"'method' should be a string, not {method}.")
    if method in _SMOOTH:
        raise NotImplementedError(f"interpolate with method={method!r} is not supported in Sagebrush")
    if method not in _METHODS:
        raise ValueError(f"Can not interpolate with method={method}.")
    if a.dtype.kind not in "biufc":
        raise TypeError(f"cannot interpolate with {a.dtype} dtype")
    x = None
    if method != "linear" and index is not None:
        x = np.asarray(index)
        if x.shape != (len(a),) or x.dtype.kind not in "biuf":
            raise ValueError("the index must be numbers, one for each row")
        # (exact: an int64 array holds no whole number here that a double doesn't)
        x = np.ascontiguousarray(x, dtype=np.float64)
        if np.isnan(x).any():
            _done(-10)
    by = _codes(by, len(a))
    if a.dtype.kind in "biu" and by is None:
        return a.copy()
    direction = "forward" if limit_direction is None else str(limit_direction).lower()
    if direction not in _DIRECTIONS:
        raise ValueError(f"Invalid limit_direction: expecting one of {list(_DIRECTIONS)}, got '{limit_direction}'.")
    area = None if limit_area is None else str(limit_area).lower()
    if area not in _AREAS:
        raise ValueError(f"Invalid limit_area: expecting one of ['inside', 'outside'], got {limit_area}.")
    limit, m = _limit(limit, by), _missing(A)
    copy, ends, duplicates = _METHODS[method]
    m = np.ascontiguousarray(m.T, dtype=np.uint8)
    rules = {"limit": limit, "direction": _DIRECTIONS[direction], "area": _AREAS[area], "ends": ends, "duplicates": duplicates}
    if method == "slinear":
        _two_known(m, by)
    if copy is not None:
        source = _source(m, copy, x, by, **rules).T
        found = source != _NONE
        out = np.where(found, np.take_along_axis(A, np.where(found, source, 0).astype(np.int64), 0), np.nan)
    else:
        parts = [_linear(np.ascontiguousarray(p.T, dtype=np.float64), m, x, by, **rules)[0].T
                 for p in ((A.real, A.imag) if a.dtype.kind == "c" else (A,))]
        out = parts[0]
        if len(parts) == 2:
            out = np.zeros(A.shape, dtype=np.complex128)
            out.real, out.imag = parts
    # (integers are floats now: a row of no group is missing)
    return np.ascontiguousarray(out, dtype=None if a.dtype.kind in "biu" else a.dtype).reshape(a.shape)


def _two_known(m, by):
    """slinear needs two known entries wherever one is missing, unless none is known"""
    if by is None:
        known = np.sum(m == 0, axis=1)
        bad = (known == 1) & (known < m.shape[1])
    else:
        at = by != _NONE
        bad = np.zeros(1, dtype=bool)
        for row in m:
            size, gaps = np.bincount(by[at]), np.bincount(by[at], weights=row[at])
            bad = bad | np.any((size - gaps == 1) & (gaps > 0))
    if np.any(bad):
        raise ValueError("x and y arrays must have at least 2 entries")
