"""Series.clip and DataFrame.clip (and so numpy's clip, which calls them),
as pandas 3.1 computes them for integer and float columns:

- a missing scalar bound, or a list-like one of only missing values, is no
  bound; two scalar bounds are put in order;
- a scalar bound is a weak scalar: an integer column keeps its dtype for
  an integer value that fits (int8 clipped at 300 is int16, at 1.5 float64);
- a Series bound lines up by label, with the Series' index or, for a
  frame, the rows (axis=0) or the columns (axis=1); a label it lacks makes
  the value NaN, a missing value in it is no bound there; a list or array
  is a Series on the Series' index or, for a frame, a row (or with axis=0
  a column); a 2-D array or a frame of the frame's shape is one per value;
- the values are replaced as pandas' where replaces them: a column whose
  values all stay keeps its dtype, as does one whose bounds it can hold
  (an integer column with integral float bounds); else the column takes
  numpy's common dtype of the two;
- the upper bound applies to the lower one's result; an array bound
  compares the original values, a scalar one that result's.

Other dtypes, inplace=True and a frame bound with other labels are refused.
"""

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import INTS, FLOATS, is_missing


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _is_number(v):
    return isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, (bool, np.bool_))


def _list_like(v):
    from ._pd_index import Index
    from ._pd_series import Series
    from ._pd_frame import DataFrame
    return isinstance(v, (list, tuple, range, np.ndarray, Index, Series, DataFrame)) and not (
        isinstance(v, np.ndarray) and v.ndim == 0)


def _all_missing(v):
    from ._pd_series import Series
    from ._pd_frame import DataFrame
    if isinstance(v, DataFrame):
        return all(bool(c.isna().all()) for c in v._pd_cols)
    if isinstance(v, Series):
        return bool(v._pd_col.isna().all())
    vals = np.asarray(v).ravel().tolist() if isinstance(v, np.ndarray) else list(v)
    return all(is_missing(x) for x in vals)


def _bound(b, owner):
    # (pandas: a missing scalar, or a list-like of only missing values (an empty one too), is no bound)
    if b is None:
        return None
    if isinstance(b, np.ndarray) and b.ndim == 0:
        b = b[()]
    if _list_like(b):
        return None if _all_missing(b) else b
    if is_missing(b):
        return None
    if not _is_number(b):
        raise _unsupported("%s with a %s bound" % (owner, type(b).__name__))
    return b


def _check_kwargs(kwargs):
    for k, v in kwargs.items():
        if k != "out":
            raise TypeError("clip() got an unexpected keyword argument '%s'" % k)
        if v is not None:
            raise ValueError("the 'out' parameter is not supported in the pandas implementation of clip()")


def _check_column(col, owner):
    if not isinstance(col.dtype, str) or col.dtype not in INTS + FLOATS:
        raise _unsupported("%s of a %s column" % (owner, col.dtype))


# --- one column, one bound -------------------------------------------------------


def _scalar_dtype(d, t):
    """The dtype a column of dtype d takes where a scalar t replaces values
    (pandas' where: kept if d holds t, else find_result_type)."""
    if d in FLOATS:
        return d
    if isinstance(t, (float, np.floating)):
        t = float(t)
        if t == t and t not in (float("inf"), float("-inf")) and t.is_integer():
            t = int(t)
        else:
            return "float64"
    t = int(t)
    info = np.iinfo(d)
    if info.min <= t <= info.max:
        return d
    # (find_result_type: the smallest type of t, as signed unless d is unsigned or t negative)
    # (numpy's min_scalar_type: the smallest unsigned type of a positive t, signed of a negative one)
    kind = "uint" if t >= 0 else "int"
    bits = next((b for b in (8, 16, 32, 64) if np.iinfo("%s%d" % (kind, b)).min <= t <= np.iinfo("%s%d" % (kind, b)).max), None)
    if bits is None:
        raise _unsupported("clip with a bound of %d (an integer outside 64 bits)" % t)
    rt = "%s%d" % (kind, bits)
    if not d.startswith("u") and t > 0 and t <= np.iinfo(rt).max:
        rt = "int%d" % bits
    return str(np.result_type(np.dtype(d), np.dtype(rt)))


def _can_hold(d, other):
    # (np_can_hold_element for an array: every value, kept or not, fits d without loss)
    if d == "float64":
        return True
    k = other.dtype.kind
    if d == "float32":
        if k in "iu":
            return bool((other.astype(np.float32).astype(other.dtype) == other).all())
        return str(other.dtype) == "float32" or bool(
            ((other.astype(np.float32).astype(np.float64) == other) | np.isnan(other)).all())
    info = np.iinfo(d)
    if k in "iu":
        # (an unsigned column holds signed values that cast back to themselves; else an integer array no wider)
        if d.startswith("u") and k == "i":
            return bool((other.astype(d).astype(other.dtype) == other).all())
        return np.dtype(d).itemsize >= other.dtype.itemsize
    if not np.isfinite(other).all():
        return False
    return bool(((other == np.floor(other)) & (other >= info.min) & (other <= info.max)).all())


def _one_bound(orig, cur, t, present, lower):
    """cur with its values replaced where orig is beyond the bound t (a
    scalar, or an array with present marking the labels the bound has):
    a new Column."""
    x = orig._pd_values
    cna = cur.isna()
    if present is None:
        beyond = (x < t) if lower else (x > t)
        keep = cna | ~beyond
        if keep.all():
            return cur.copy()
        d = _scalar_dtype(cur.dtype, t)
        vals = cur._pd_values.astype(d)
        vals[~keep] = t
        return Column(d, vals)
    with np.errstate(invalid="ignore"):
        tinf = np.where(np.isnan(t), -np.inf if lower else np.inf, t) if t.dtype.kind == "f" else t
        ok = (x >= tinf) if lower else (x <= tinf)
    keep = cna | (present & ok)
    if keep.all():
        return cur.copy()
    d = cur.dtype
    if not _can_hold(d, t):
        d = str(np.result_type(np.dtype(d), t.dtype))
    vals = cur._pd_values.astype(d)
    vals[~keep] = t[~keep].astype(d)
    return Column(d, vals)


def _clip_column(col, lo, hi):
    # (lo and hi: None, ("scalar", t) or ("array", values, present))
    out = col
    for b, lower in ((lo, True), (hi, False)):
        if b is None:
            continue
        if b[0] == "scalar":
            # (pandas clips a scalar bound on the result so far, comparing its values)
            out = _one_bound(out, out, b[1], None, lower)
        else:
            out = _one_bound(col, out, b[1], b[2], lower)
    return out if out is not col else col.copy()


# --- bounds lined up --------------------------------------------------------------


def _numeric_values(col, owner):
    d = col.dtype
    if not isinstance(d, str) or d not in INTS + FLOATS:
        raise _unsupported("%s with a bound of %s values" % (owner, d))
    return col._pd_values


def _aligned(s, labels, owner):
    """A Series bound at labels: (values, present), the values float64 with
    NaN where s lacks a label."""
    vals = _numeric_values(s._pd_col, owner)
    if s._pd_index.equals(labels):
        return vals.copy(), np.ones(len(vals), dtype=bool)
    if not s._pd_index.is_unique or not labels.is_unique:
        raise _unsupported("%s with a bound whose labels repeat" % owner)
    n = len(labels)
    present = np.zeros(n, dtype=bool)
    pos = []
    for k, lab in enumerate(labels.tolist()):
        try:
            p = s._pd_index._pd_positions(lab)
        except KeyError:
            pos.append(0)
            continue
        present[k] = True
        pos.append(p)
    if present.all():
        return vals[np.array(pos, dtype=np.int64)] if n else vals[:0].copy(), present
    out = np.full(n, np.nan)
    for k in range(n):
        if present[k]:
            out[k] = vals[pos[k]]
    return out, present


def _as_series(values, index):
    from ._pd_series import Series
    if isinstance(values, range):
        values = list(values)
    return Series(values.copy() if isinstance(values, np.ndarray) else values, index=index.copy())


def _series_bound(s, b, owner):
    from ._pd_series import Series
    from ._pd_index import Index
    if b is None:
        return None
    if not _list_like(b):
        return ("scalar", b)
    if isinstance(b, Index):
        b = b._pd_column()._pd_values.copy() if b._pd_column().dtype in INTS + FLOATS else b.tolist()
    if not isinstance(b, Series):
        if isinstance(b, np.ndarray) and b.ndim != 1:
            raise _unsupported("%s with a %d-dimensional bound" % (owner, b.ndim))
        b = _as_series(b, s._pd_index)
    vals, present = _aligned(b, s._pd_index, owner)
    return ("array", vals, present)


def clip_series(s, lower, upper, axis, inplace, kwargs):
    from ._pd_series import Series
    _check_kwargs(kwargs)
    if axis not in (None, 0, "index", "rows"):
        raise ValueError("No axis named %s for object type Series" % (axis,))
    if inplace:
        raise _unsupported("Series.clip(inplace=True)")
    _check_column(s._pd_col, "Series.clip")
    lower, upper = _bound(lower, "Series.clip"), _bound(upper, "Series.clip")
    if lower is not None and upper is not None and not _list_like(lower) and not _list_like(upper):
        lower, upper = min(lower, upper), max(lower, upper)
    lo = _series_bound(s, lower, "Series.clip")
    hi = _series_bound(s, upper, "Series.clip")
    return Series._pd_new(_clip_column(s._pd_col, lo, hi), s._pd_index.copy(), s._pd_name)


def _frame_bounds(f, b, ax, owner):
    """A frame's bound as one per column: None, or a list of ("scalar", t)
    or ("array", values, present)."""
    from ._pd_series import Series
    from ._pd_frame import DataFrame
    from ._pd_index import Index
    k, n = len(f._pd_cols), len(f)
    if b is None:
        return None
    if not _list_like(b):
        return [("scalar", b)] * k
    if isinstance(b, DataFrame):
        if not (b._pd_index.equals(f._pd_index) and b._pd_columns.equals(f._pd_columns)):
            raise _unsupported("%s with a DataFrame bound of other labels" % owner)
        return [("array", _numeric_values(c, owner).copy(), np.ones(n, dtype=bool)) for c in b._pd_cols]
    if isinstance(b, Index):
        b = b._pd_column()._pd_values.copy() if b._pd_column().dtype in INTS + FLOATS else b.tolist()
    if isinstance(b, np.ndarray) and b.ndim == 2:
        # (as arithmetic takes a 2-D array: the frame's shape, (rows, 1) across the columns, or (1, columns) a
        # list-like for the axis)
        r, c = b.shape
        every = np.ones(n, dtype=bool)
        if (r, c) == (n, k):
            return [("array", b[:, j].copy(), every) for j in range(k)]
        if (r, c) == (n, 1):
            return [("array", b[:, 0].copy(), every) for j in range(k)]
        if (r, c) != (1, k):
            raise ValueError("Unable to coerce to DataFrame, shape must be (%d, %d): given (%d, %d)" % (n, k, r, c))
        b = b[0, :].copy()
    if isinstance(b, np.ndarray) and b.ndim > 2:
        raise ValueError("Unable to coerce to Series/DataFrame, dimension must be <= 2: %r" % (b.shape,))
    if not isinstance(b, Series):
        target = f._pd_index if ax == 0 else f._pd_columns
        if len(b) != len(target):
            raise ValueError("Unable to coerce to Series, length must be %d: given %d" % (len(target), len(b)))
        b = _as_series(b, target)
        if ax is None:
            ax = 1
    elif ax is None:
        raise ValueError("Must specify axis=0 or 1")
    if ax == 0:
        vals, present = _aligned(b, f._pd_index, owner)
        return [("array", vals, present)] * k
    if not f._pd_columns.is_unique:
        raise _unsupported("%s of a frame with repeated column labels" % owner)
    vals, present = _aligned(b, f._pd_columns, owner)
    return [("array", np.full(n, vals[j], dtype=vals.dtype), np.full(n, bool(present[j]))) for j in range(k)]


def clip_frame(f, lower, upper, axis, inplace, kwargs):
    from ._pd_frame import DataFrame
    _check_kwargs(kwargs)
    if axis is None:
        ax = None
    elif axis in (0, "index", "rows"):
        ax = 0
    elif axis in (1, "columns"):
        ax = 1
    else:
        raise ValueError("No axis named %s for object type DataFrame" % (axis,))
    if inplace:
        raise _unsupported("DataFrame.clip(inplace=True)")
    for c in f._pd_cols:
        _check_column(c, "DataFrame.clip")
    lower, upper = _bound(lower, "DataFrame.clip"), _bound(upper, "DataFrame.clip")
    if lower is not None and upper is not None and not _list_like(lower) and not _list_like(upper):
        lower, upper = min(lower, upper), max(lower, upper)
    lo = _frame_bounds(f, lower, ax, "DataFrame.clip")
    hi = _frame_bounds(f, upper, ax, "DataFrame.clip")
    cols = [_clip_column(c, None if lo is None else lo[j], None if hi is None else hi[j])
            for j, c in enumerate(f._pd_cols)]
    return DataFrame._pd_new(cols, f._pd_columns.copy(), f._pd_index.copy())
