"""The column store of Sagebrush's pandas (plan-pandas r7 §B, §C2, §C3).

A column is a dtype and its values:
- int64, float64, bool: a 1-D numpy array of that dtype;
- str (StringDtype) and object: a Python list (Sagebrush's numpy has no
  object arrays), missing values NaN (str) or as given (object);
- datetime64[us] (_pd_datetime.DT): an int64 array of microseconds since
  1970, NaT as int64's minimum (Sagebrush's numpy has no datetime64 yet);
- int8, int16, int32, uint8, uint16, uint32: a numpy array of that dtype
  (int32 is what .dt.year and an index's .year give; the others come from
  astype).

Columns are copied eagerly when an object is derived from another (M1's
Copy-on-Write, §C3): a column is never shared between two pandas objects,
and never with a caller's array.
"""

import numpy as np

from ._pd_dtypes import STR, SMALL_INTS, INTS, FLOATS, StringDtype, infer, is_missing, resolve_dtype
from ._pd_datetime import DT, NAT_INT, NaT, from_us, as_us, is_time, to_us

__all__ = ["Column", "column_from", "astype_column"]

_NUMERIC = ("int64", "float64", "float32", "bool") + SMALL_INTS


class Column(object):
    """A dtype ('int64', 'float64', 'bool', STR or 'object') and its values
    (a numpy array or a list), of one length."""

    # (_pd_base: a weak reference to the frame column this one is a view of, see view_root)
    __slots__ = ("_pd_dtype", "_pd_values", "_pd_base", "__weakref__")

    def __init__(self, dtype, values):
        self._pd_dtype = dtype
        self._pd_values = values

    def __len__(self):
        return len(self._pd_values)

    @property
    def dtype(self):
        return self._pd_dtype

    @property
    def is_numeric(self):
        return self._pd_dtype in INTS or self._pd_dtype in FLOATS

    @property
    def is_list(self):
        return not isinstance(self._pd_values, np.ndarray)

    def copy(self):
        v = self._pd_values
        return Column(self._pd_dtype, list(v) if self.is_list else v.copy())

    def take(self, positions):
        """A new column of the values at positions (a list of ints)."""
        v = self._pd_values
        if self.is_list:
            return Column(self._pd_dtype, [v[i] for i in positions])
        return Column(self._pd_dtype, v[np.asarray(positions, dtype=np.int64)] if positions else v[:0].copy())

    def slice(self, start, stop, step):
        v = self._pd_values
        return Column(self._pd_dtype, list(v[start:stop:step]) if self.is_list else v[start:stop:step].copy())

    def value(self, i):
        """The value at position i as pandas returns it: a numpy scalar for
        a numeric or bool column, a Timestamp or NaT for a datetime one, else
        the stored object."""
        v = self._pd_values
        if self._pd_dtype is DT:
            return from_us(v[i])
        return v[i]

    def isna(self):
        """A bool numpy array: which values are missing."""
        v = self._pd_values
        if self._pd_dtype in FLOATS:
            return v != v
        if self._pd_dtype in INTS or self._pd_dtype == "bool":
            return np.zeros(len(v), dtype=bool)
        if self._pd_dtype is DT:
            return v == NAT_INT
        return np.array([is_missing(x) for x in v], dtype=bool)

    def tolist(self):
        v = self._pd_values
        if self.is_list:
            return list(v)
        if self._pd_dtype is DT:
            return [from_us(x) for x in v.tolist()]
        return v.tolist()


def _type_name(v):
    return type(v).__name__


def _invalid(v, dtype):
    if dtype is STR:
        return TypeError("Invalid value '%s' for dtype 'str'. Value should be a string or missing value, got '%s' instead." % (v, _type_name(v)))
    return TypeError("Invalid value '%s' for dtype '%s'" % (v, dtype))


def _holdable(dtype, v):
    """v as stored in a column of dtype, or raise pandas 3.1's TypeError
    (setting never upcasts, except a missing value into int64)."""
    if dtype == "int64":
        if isinstance(v, (bool, np.bool_)):
            raise _invalid(v, dtype)
        if isinstance(v, (int, np.integer)):
            if not _I64[0] <= int(v) <= _I64[1]:
                raise ValueError("Invalid integer data type 'O'.")
            return int(v)
        if isinstance(v, (float, np.floating)) and v == v and float(v).is_integer():
            return int(v)
        raise _invalid(v, dtype)
    if dtype in FLOATS:
        if v is None:
            return float("nan")
        if isinstance(v, (bool, np.bool_)):
            raise _invalid(v, dtype)
        if isinstance(v, (int, float, np.integer, np.floating)):
            return float(v)
        raise _invalid(v, dtype)
    if dtype == "bool":
        if isinstance(v, (bool, np.bool_)):
            return bool(v)
        raise _invalid("nan" if v is None else v, dtype)
    if dtype is STR:
        if is_missing(v):
            return float("nan")
        if isinstance(v, str):
            return v
        raise _invalid(v, dtype)
    if dtype is DT:
        if is_missing(v):
            return NAT_INT
        if is_time(v):
            return as_us(v)
        raise TypeError("Invalid value '%s' for dtype 'datetime64[us]'" % (v,))
    if dtype in SMALL_INTS:
        # (pandas 3.1: an integer, or an integral float, within the type's range; anything else its TypeError)
        if isinstance(v, (int, np.integer, float, np.floating)) and not isinstance(v, (bool, np.bool_)):
            if isinstance(v, (float, np.floating)) and not (v == v and float(v).is_integer()):
                raise _invalid(v, dtype)
            info = np.iinfo(dtype)
            if info.min <= int(v) <= info.max:
                return int(v)
        raise _invalid(v, dtype)
    return v


_I64 = (-(2 ** 63), 2 ** 63 - 1)


def _holdable_float_in_int64(v):
    # (an integral float beyond int64: pandas' ValueError, as for an int beyond it)
    if isinstance(v, (float, np.floating)) and v == v and float(v).is_integer() and not _I64[0] <= int(v) <= _I64[1]:
        raise ValueError("Invalid integer data type 'O'.")


def _int_array_upcast(d, src, values, array=True):
    """pandas' np_can_hold_element for an array (or a Series' values) of
    dtype src set into the integer column d: raises its TypeError where d
    can't hold it; True where the column becomes float64 instead (a float
    array of int64 integers and missing values that d can't hold as they
    are, pandas' has_only_ints_or_nan)."""
    if src in FLOATS:
        if any(not is_missing(v) and not _fits_int("int64", v) for v in values):
            raise TypeError
        return any(is_missing(v) or not _fits_int(d, v) for v in values)
    if src in INTS:
        if d.startswith("u") and not src.startswith("u") and array:
            # (a signed array (not a list) into an unsigned column: its values as they are, when they fit)
            if any(not _fits_int(d, int(v)) for v in values):
                raise TypeError
            return False
        if d.startswith("u") and not src.startswith("u") and any(int(v) < 0 for v in values):
            raise TypeError
        if np.dtype(d).itemsize < np.dtype(src).itemsize:
            raise TypeError
        return False
    if src == "bool":
        raise TypeError
    return False


def prepare_set(col, positions, values, shown=None, upcast_missing=False, listed=False, full=False, vdtype=None):
    """Check that values (a list, one per position) can be set at positions
    in col, with pandas 3.1's rules, without changing col; returns what
    commit_set needs. A missing value turns an integer column into a new
    float64 one (upcast_missing: a missing scalar does so even for no
    position, as pandas' .loc/.iloc do). shown: the list-like value as given,
    for pandas' message about it ("Invalid value '[1.5, 2]' ..."); listed:
    that value is a list or tuple, whose missing values (and floats) an
    integer column refuses (pandas' TypeError) where an array's or a
    Series' missing values make it float64; full: a frame column set
    whole, which takes no missing value into an integer column."""
    d = col.dtype
    if listed and d in INTS and any(is_missing(v) or isinstance(v, (float, np.floating)) for v in values):
        # (a list's floats make numpy a float array, which pandas sets into no integer column)
        raise TypeError("Invalid value '%s' for dtype '%s'" % (shown, d))
    if (full or listed) and d in FLOATS and any(v is None for v in values):
        # (a frame column set whole, or a list (numpy's object array), takes no None into a float column)
        raise TypeError("Invalid value '%s' for dtype '%s'" % (shown if shown is not None else values[0], d))
    if full and d in INTS and any(is_missing(v) for v in values):
        # (a frame column set whole (a slice of all its rows) takes no missing value, pandas' in-place setting)
        raise TypeError("Invalid value '%s' for dtype '%s'" % (shown if shown is not None else values[0], d))
    upcast = False
    src = vdtype
    if listed:
        # (a list of integers is numpy's int64 array)
        src = "int64" if all(isinstance(v, (int, np.integer)) and not isinstance(v, (bool, np.bool_)) for v in values) else None
        if src and values and all(isinstance(v, np.integer) for v in values):
            # (numpy's array of numpy integers has their common dtype: a list of int8 values is an int8 array)
            src = str(np.result_type(*[v.dtype for v in values]))
    if d in INTS and src is not None and values:
        # (an array or a Series is held as pandas' np_can_hold_element decides)
        try:
            upcast = _int_array_upcast(d, src, values, not listed)
        except TypeError:
            raise TypeError("Invalid value '%s' for dtype '%s'" % (shown, d)) from None
        if src in INTS and src.startswith("u") and not d.startswith("u"):
            # (an unsigned array into a signed column of its size: pandas lets numpy's cast wrap a value beyond the
            # column's range around)
            top = 1 << (8 * np.dtype(d).itemsize)
            values = [int(v) - top if int(v) >= top // 2 else v for v in values]
    if d in FLOATS and not listed and vdtype is not None and values and \
            (vdtype in INTS or vdtype in FLOATS and np.dtype(vdtype).itemsize > np.dtype(d).itemsize):
        # (an integer array, or a float array of a larger item, only as the column's floats hold it exactly: pandas'
        # np_can_hold_element)
        for v in values:
            if not is_missing(v) and float(np.array([v], dtype=d)[0]) != v:
                raise TypeError("Invalid value '%s' for dtype '%s'" % (shown, d))
    if d in INTS and (upcast or upcast_missing or any(is_missing(v) for v in values)) and not any(v is NaT for v in values):
        # (NaT makes no integer column float64: pandas' TypeError, below)
        col = Column("float64", col._pd_values.astype("float64"))
        d = "float64"
    try:
        if d == "int64":
            for v in values:
                _holdable_float_in_int64(v)
        held = [_holdable(d, v) for v in values]
    except (TypeError, ValueError):
        if shown is None:
            raise
        if d is STR:
            raise TypeError("Invalid value for dtype 'str'. Value should be a string or missing value (or array of those).") from None
        raise TypeError("Invalid value '%s' for dtype '%s'" % (shown, d)) from None
    vals = col._pd_values
    if isinstance(vals, np.ndarray):
        # (the values as the column's own array first: a value numpy can't hold yet is refused here, before any is
        # written)
        held = np.array(held, dtype=vals.dtype) if held else None
    return col, positions, held


def commit_set(prepared):
    col, positions, held = prepared
    vals = col._pd_values
    if isinstance(vals, np.ndarray):
        if positions:
            vals[np.asarray(positions, dtype=np.int64)] = held
    else:
        for p, v in zip(positions, held):
            vals[p] = v
    # (a new column object over the values: a column set is a view no longer, nor the root of any, as pandas' copy on
    # write copies a block another object references; see view_root and _pd_groupby._in_frame)
    return Column(col._pd_dtype, vals)


def set_values(col, positions, values, shown=None, upcast_missing=False, listed=False, vdtype=None):
    """Set values (a list, one per position) at positions in col, in place,
    with pandas 3.1's rules; returns the column, a new float64 one when a
    missing value goes into an integer column. Nothing is written unless
    every value can be."""
    return commit_set(prepare_set(col, positions, values, shown, upcast_missing, listed, False, vdtype))


def _fits_int(d, v):
    # (v an integer, or an integral finite float, within the integer type d's range)
    if isinstance(v, (bool, np.bool_)) or not isinstance(v, (int, np.integer, float, np.floating)):
        return False
    if isinstance(v, (float, np.floating)) and not (v == v and float(v).is_integer()):
        return False
    lo, hi = _I64 if d == "int64" else (int(np.iinfo(d).min), int(np.iinfo(d).max))
    return lo <= int(v) <= hi


def _number_beyond_float32(v):
    """Whether a float32 column can't take the number v when enlarged, as
    pandas 3.1 decides: an integer not exactly a float32 (within int64), a
    float whose float32 differs from it by more than 5e-4 (pandas'
    maybe_downcast_numeric; an overflow to infinity does)."""
    if isinstance(v, (bool, np.bool_)) or not isinstance(v, (int, float, np.integer, np.floating)):
        return False
    if isinstance(v, (int, np.integer)):
        return _I64[0] <= int(v) <= _I64[1] and float(np.float32(float(int(v)))) != int(v)
    x = float(v)
    if x != x or x in (float("inf"), float("-inf")):
        return False
    with np.errstate(over="ignore"):
        f = float(np.float32(x))
    return not abs(f - x) <= 5e-4


def enlarge_column(col, v):
    """col with the value v appended (a new column), as pandas 3.1's setting
    with enlargement makes it (.loc[new_label] = v), and the message of its
    Pandas4Warning when the column's dtype can't hold v (None if none): an
    integer column keeps its type for an integer or integral float that fits
    it (a missing value makes it float64, without a warning), a bool column
    takes a missing value as NaN in an object column."""
    from ._pd_category import CatColumn
    d = col.dtype
    old = col.tolist()
    if isinstance(col, CatColumn):
        new = column_from(old + [v])
    elif d in INTS and is_missing(v):
        return column_from(old + [float("nan")], "float64"), None
    elif d in INTS and _fits_int(d, v):
        return Column(d, np.array(old + [int(v)], dtype=d)), None
    elif d == "object" and old:
        # (an object column holds any value as given, missing values too; pandas infers the appended values again as
        # it does an object array's (maybe_infer_to_datetimelike): of strings and missing values, str; of times and
        # missing values, datetime64)
        both = old + [v]
        if all(is_missing(x) for x in both):
            return Column("object", both), None
        if all(isinstance(x, str) or is_missing(x) for x in both):
            return column_from(both), None
        if all(is_time(x) or is_missing(x) for x in both):
            return column_from(both, DT), None
        return Column("object", both), None
    elif d in FLOATS and is_missing(v):
        return column_from(old + [float("nan")], d), None
    elif d == "float32" and _number_beyond_float32(v):
        new = column_from(old + [float(v)], "float64")
    elif d == "bool" and is_missing(v):
        new = Column("object", old + [float("nan")])
    else:
        try:
            new = column_from(old + [v], d if infer([v]) == d or (d in FLOATS and infer([v]) in ("int64", "float64")) else None)
        except (TypeError, ValueError):
            new = column_from(old + [v])
    msg = None
    if not isinstance(col, CatColumn) and new.dtype != d and (d in INTS or d in FLOATS or d == "bool" or d is STR or d is DT):
        nd = new.dtype
        msg = ("Setting an item of incompatible dtype is deprecated and will raise an error in a future version of "
               "pandas. The existing dtype %s cannot hold the value being set, so the result has dtype %s. Cast the "
               "object to %s before this operation to retain the current behavior." % (d, nd, nd))
    return new, msg


def _as_values(data):
    # (a list of Python values from a list, tuple, range or 1-D numpy array)
    if isinstance(data, np.ndarray):
        if data.ndim != 1:
            raise ValueError("Data must be 1-dimensional, got ndarray of shape %r instead" % (tuple(data.shape),))
        return None
    if isinstance(data, (list, tuple, range)):
        return list(data)
    raise NotImplementedError("pandas: data of type %s is not in Sagebrush's pandas 0.x subset" % type(data).__name__)


def view_root(col):
    """The frame column col is a view of, else col itself. Pandas' shallow
    copies and selections of all the rows in order (df[mask of all True],
    df[[labels]], .iloc[[0, 1, ...]], copy(deep=False)) share their source's
    block references, which groupby's is_in_obj reads (_pd_groupby._in_frame);
    Sagebrush copies the values and keeps that root."""
    try:
        ref = col._pd_base
    except AttributeError:
        return col
    root = ref() if ref is not None else None
    return col if root is None else root


def mark_views(new_cols, old_cols):
    """Each of new_cols a view of the matching one of old_cols (its root)."""
    import weakref
    for n, o in zip(new_cols, old_cols):
        n._pd_base = weakref.ref(view_root(o))


def column_from(data, dtype=None):
    """A new Column from a list, tuple, range or 1-D numpy array (always a
    copy, never the caller's storage), with pandas 3.1's inference or the
    dtype given."""
    from . import _pd_category as CT
    if isinstance(data, CT.Categorical):
        if dtype is None or CT.is_category(dtype):
            return CT.column_to_category(data._pd_col, dtype if isinstance(dtype, CT.CategoricalDtype) else None)
        return astype_column(data._pd_col, dtype)
    if CT.is_category(dtype):
        # (categories from the values as given, as pandas infers them: [3, None, 2] has int categories, not the
        # float ones of the column it would make)
        cdt = dtype if isinstance(dtype, CT.CategoricalDtype) else None
        if isinstance(data, (list, tuple, range)):
            return CT.encode(list(data), cdt)
        return CT.column_to_category(column_from(data), cdt)
    want = resolve_dtype(dtype)
    from ._pd_index import Index
    if isinstance(data, Index):
        col = data._pd_column()
        if want is None or want == col.dtype:
            return col.copy()
        data = col.tolist()
    if isinstance(data, np.ndarray):
        if data.ndim != 1:
            raise ValueError("Data must be 1-dimensional, got ndarray of shape %r instead" % (tuple(data.shape),))
        kind = str(data.dtype)
        if kind not in _NUMERIC:
            raise NotImplementedError("pandas: an array of dtype %s is not in Sagebrush's pandas 0.x subset" % kind)
        if want is None or want == kind:
            return Column(kind, data.copy())
        if want in _NUMERIC:
            return Column(want, data.astype(want))
        return _cast_list(data.tolist(), want)
    values = _as_values(data)
    if want is None:
        want = infer(values)
    return _cast_list(values, want)


def _cast_list(values, want):
    if want == "int64":
        # (pandas 3.1's errors, in its order: None, NaN, a fractional
        # float, then the range)
        out = []
        fractional = False
        for v in values:
            if v is None:
                raise TypeError("int() argument must be a string, a bytes-like object or a real number, not 'NoneType'")
            if isinstance(v, (float, np.floating)):
                if v != v:
                    raise ValueError("cannot convert float NaN to integer")
                if v in (float("inf"), float("-inf")):
                    raise OverflowError("cannot convert float infinity to integer")
                fractional = fractional or not float(v).is_integer()
            out.append(int(v))
        if fractional:
            raise ValueError("Trying to coerce float values to integers")
        if out and (min(out) < -(2 ** 63) or max(out) > 2 ** 63 - 1):
            raise OverflowError("The elements provided in the data cannot all be casted to the dtype int64")
        return Column("int64", np.array(out, dtype=np.int64))
    if want in FLOATS:
        return Column(want, np.array([float("nan") if v is None else float(v) for v in values], dtype=want))
    if want == "bool":
        return Column("bool", np.array([bool(v) for v in values], dtype=bool))
    if want is STR or isinstance(want, StringDtype):
        return Column(STR, [float("nan") if is_missing(v) else str(v) for v in values])
    if want is DT:
        return Column(DT, np.array([to_us(v) for v in values], dtype=np.int64))
    if want in SMALL_INTS:
        raise NotImplementedError("pandas: dtype %s from values is not in Sagebrush's pandas 0.x subset (astype gives one)" % want)
    return Column("object", list(values))


def _str_of(v):
    # (astype(str) of one value: str() of its Python value, a missing value kept as NaN)
    if is_missing(v):
        return float("nan")
    return str(v)


def _scalar_any(mask):
    r = mask.any()
    return r[()] if isinstance(r, np.ndarray) else r


def astype_column(col, dtype):
    """col as dtype (a new column), with pandas 3.1's rules: a float with NaN
    or infinity to an integer raises IntCastingNaNError, a float to an integer
    truncates toward zero, an integer to a smaller one wraps as numpy's
    astype does, str parses as int() and float() do, anything to str is str()
    of each value with missing values kept (NaN)."""
    from .errors import IntCastingNaNError
    from . import _pd_category as CT
    if CT.is_category(dtype):
        return CT.column_to_category(col, dtype if isinstance(dtype, CT.CategoricalDtype) else None)
    if isinstance(col, CT.CatColumn):
        # (a category column as another dtype: its values, as the categories' dtype holds them, cast; a missing
        # value to an integer is pandas' error first)
        target = resolve_dtype(dtype)
        if target == "object":
            # (the categories' own values, missing as NaN: int categories stay ints)
            return Column("object", col.tolist())
        if target in INTS and bool(col.isna().any()):
            raise ValueError("Cannot convert float NaN to integer")
        if (target in INTS or target in FLOATS) and col.dtype.categories.dtype is STR:
            raise ValueError("Cannot cast str dtype to %s" % target)
        col = col.decoded()
    want = resolve_dtype(dtype)
    d = col.dtype
    if want == d and (want is not STR or d is STR):
        return col.copy()
    if d is DT or want is DT:
        if want is DT:
            return column_from(col.tolist(), DT)
        raise NotImplementedError("pandas: astype of a datetime64[us] column is not in Sagebrush's pandas 0.x subset")
    if want is STR:
        # (a float32's text is its own shortest repr, as numpy's str of the scalar)
        return Column(STR, [_str_of(v) for v in (list(col._pd_values) if d == "float32" else col.tolist())])
    if want == "object":
        return Column("object", col.tolist())
    if not col.is_list:
        v = col._pd_values
        if want in INTS and d in FLOATS:
            if len(v) and not bool(np.isfinite(v).all()):
                raise IntCastingNaNError("Cannot convert non-finite values (NA or inf) to integer. Replace or remove non-finite values or cast to an integer type that supports these values (e.g. 'Int64')")
            # (a negative float to an unsigned type: pandas' own ValueError, before the range)
            if want.startswith("u") and len(v) and bool(_scalar_any(v < 0)):
                raise ValueError("Cannot losslessly cast from %s to %s" % (d, want))
            # (a float beyond the integer type's range: numpy's cast is undefined (INT_MIN on x86), so it's refused
            # rather than given another value)
            info = np.iinfo(want)
            if len(v) and (float(v.min()) <= info.min - 1 or float(v.max()) >= info.max + 1):
                raise NotImplementedError("pandas: astype of float values beyond %s's range (numpy's cast is undefined) is not in Sagebrush's pandas 0.x subset" % (want,))
        return Column(want, v.astype(want))
    # (str and object values)
    vals = col.tolist()
    if want in INTS:
        out = []
        for x in vals:
            if is_missing(x):
                raise ValueError("cannot convert float NaN to integer")
            out.append(int(x))
        return Column(want, np.array(out, dtype=np.int64).astype(want))
    if want in FLOATS:
        return Column(want, np.array([float("nan") if is_missing(x) else float(x) for x in vals], dtype=want))
    if want == "bool":
        return Column("bool", np.array([bool(x) for x in vals], dtype=bool))
    raise NotImplementedError("pandas: astype to %s is not in Sagebrush's pandas 0.x subset" % (want,))
