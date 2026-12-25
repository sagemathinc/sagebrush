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

from ._pd_dtypes import STR, SMALL_INTS, INTS, FLOATS, StringDtype, infer, is_missing, refuse_complex, resolve_dtype
from ._pd_datetime import DT, NAT_INT, from_us, as_us, is_time, to_us

__all__ = ["Column", "column_from", "astype_column", "refuse_complex_column"]

_NUMERIC = ("int64", "float64", "float32", "bool") + SMALL_INTS


class Column(object):
    """A dtype ('int64', 'float64', 'bool', STR or 'object') and its values
    (a numpy array or a list), of one length."""

    __slots__ = ("_pd_dtype", "_pd_values", "_pd_writes", "_pd_source")

    def __init__(self, dtype, values):
        self._pd_dtype = dtype
        self._pd_values = values
        # (the number of in-place writes to these values, by set_values: DataFrame.apply's check that its func
        # leaves the frame's columns unchanged)
        self._pd_writes = 0
        # (a frame's column taken as a Series: that column and its writes then, for groupby(df["k"]), see is_column_of)
        self._pd_source = None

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

    def is_column_of(self, col):
        """Whether this is still the values taken from col, neither written
        since (pandas: the two share their values)."""
        src = self._pd_source
        return src is not None and src[0] is col and src[1] == col._pd_writes and not self._pd_writes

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

    def reindexed(self, positions):
        """The values at positions (None: a label the column lacks, NaN
        there) as pandas' reindex fills them, for column_from to type: a
        bool column with a missing label becomes numpy's astype(object), of
        Python bools (so object arithmetic runs Python's operators on them,
        as pandas'), others the values value() gives."""
        if self._pd_dtype == "bool" and any(p is None for p in positions):
            v = self._pd_values
            return [float("nan") if p is None else bool(v[p]) for p in positions]
        return [float("nan") if p is None else self.value(p) for p in positions]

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
        raise NotImplementedError("pandas: setting a value in a%s %s column is not in Sagebrush's pandas 0.x subset" % ("n" if dtype.startswith("int") else "", dtype))
    return v


_I64 = (-(2 ** 63), 2 ** 63 - 1)


def set_values(col, positions, values):
    """Set values (a list, one per position) at positions in col, in place,
    with pandas 3.1's rules; returns the column, a new float64 one when a
    missing value goes into int64."""
    d = col.dtype
    if d == "int64" and any(is_missing(v) for v in values):
        col = Column("float64", col._pd_values.astype("float64"))
        d = "float64"
    held = [_holdable(d, v) for v in values]
    if len(positions) and len(held):
        # (counted before writing, so a write that fails midway still counts; an empty selection leaves the
        # column as it was and does not)
        col._pd_writes += 1
    vals = col._pd_values
    for p, v in zip(positions, held):
        vals[p] = v
    return col


_STR_ARRAY = "Invalid value for dtype 'str'. Value should be a string or missing value (or array of those)."


def check_hold(dtype, value, upcast=True):
    """Raise pandas 3.1's TypeError when a column of dtype (int64, a float,
    bool or str) can't hold the list-like value set into it as a whole (its
    np_can_hold_element, before any value is written): value a list or
    tuple (taken as numpy makes it an array), or a numpy array (a Series' or
    an Index's values). An int64 column holds integers, and a float array
    whose values are integers (or, with upcast, integers and NaN: the column
    becomes float64, as set_values makes it; pandas refuses that upcast for
    a 2-D value and for a whole column); a float column integers and floats
    (a float32 one an array only where its values cast exactly); a bool one
    bools; a str one strings and missing values, not a numeric array. An
    object array, a list with None or a str in it, or a list of floats into
    int64 is refused, whatever its values. Returns a list or tuple's values
    as numpy makes them (a bool among ints is an int), else None."""
    if dtype is STR:
        if isinstance(value, np.ndarray) and value.dtype.kind in "iufcb":
            raise TypeError(_STR_ARRAY)
        if not isinstance(value, np.ndarray) or value.dtype.kind == "O":
            for v in (value.tolist() if isinstance(value, np.ndarray) else value):
                if not isinstance(v, str) and not is_missing(v):
                    raise TypeError(_STR_ARRAY)
        return None
    if dtype != "int64" and dtype not in FLOATS and dtype != "bool":
        return None
    nd = isinstance(value, np.ndarray)
    if nd:
        arr = value
    else:
        try:
            arr = np.asarray(value)
        except ValueError:
            # (a ragged list: numpy's object array, which no numeric column holds)
            arr = None
    k = arr.dtype.kind if arr is not None else "O"
    held = None if nd or arr is None or arr.ndim != 1 else arr.tolist()
    if dtype == "int64":
        if k in "iu":
            return held
        if k == "f" and nd:
            finite = ~np.isnan(arr)
            if (upcast or bool(np.all(finite))) and bool(np.all(np.floor(arr[finite]) == arr[finite])) and \
                    bool(np.all(np.abs(arr[finite]) < 2.0 ** 63)):
                return None
    elif dtype in FLOATS:
        if k in "iuf":
            if nd and dtype != "float64" and (arr.dtype.itemsize > np.dtype(dtype).itemsize or k != "f"):
                with np.errstate(over="ignore", invalid="ignore"):
                    casted = arr.astype(dtype)
                if not np.array_equal(casted, arr, equal_nan=k == "f"):
                    raise TypeError("Invalid value '%s' for dtype '%s'" % (value, dtype))
            return held
    elif k == "b" or k == "O" and nd and all(isinstance(v, (bool, np.bool_)) for v in arr.tolist()):
        return None
    raise TypeError("Invalid value '%s' for dtype '%s'" % (value, dtype))


_ENLARGE_WARNING = ("Setting an item of incompatible dtype is deprecated and will raise an error in a future version "
                    "of pandas. The existing dtype %s cannot hold the value being set, so the result has dtype %s. "
                    "Cast the object to %s before this operation to retain the current behavior.")


def _value_kind(v):
    # (what pandas infers for one value on its own)
    from ._pd_datetime import NaT
    if v is NaT:
        return "nat"
    if v is None:
        return "missing"
    if isinstance(v, (bool, np.bool_)):
        return "bool"
    if isinstance(v, (int, np.integer)):
        return "int"
    if isinstance(v, (float, np.floating)):
        return "missing" if v != v else "float"
    if isinstance(v, str):
        return "str"
    if is_time(v):
        return "time"
    return "other"


def _plain(v):
    # (a numpy scalar as the Python value an object column holds)
    return v.item() if isinstance(v, np.generic) else v


def enlarge_column(col, v, frame):
    """col with the value v appended, as pandas 3.1 sets with enlargement
    (df.loc[new_label] = row when frame, else s.loc[new_label] = v): returns
    (the new Column, the dtype pandas' Pandas4Warning names, or None).

    A frame appends the row by concat, then casts back each column whose
    dtype changed where the values allow: bool with an int is int64, int64
    with a bool int64, a float column holds a bool as a number. A Series
    concatenates with numpy's rules but a bool never mixes with a number
    (object). Either way an integral float stays in an int64 column, a
    float32 column stays float32 while every value is within 5e-4 of its
    float32 (pandas' downcast), and a missing value turns int64 into
    float64 without the warning."""
    from . import _pd_category as CT
    d = col.dtype
    if isinstance(col, CT.CatColumn):
        raise CT.refuse("setting with enlargement into a category column")
    k = _value_kind(v)
    old = col.tolist()

    def as_object(val):
        return Column("object", old + [_plain(val)]), (None if d == "object" else "object")

    if d in SMALL_INTS:
        # (a smaller integer keeps its dtype for a value it holds: an int in range, an integral float, a frame's
        # bool as its number; a missing value makes it float64 without the warning; an int out of range int64
        # (numpy's promotion for a numpy int), a float float64 (float32 for a float32 one where numpy promotes
        # to it), each with the warning; a Series' bool and anything else object)
        lo, hi = _int_range(d)
        if k == "missing":
            return Column("float64", np.append(col._pd_values.astype(np.float64), float("nan"))), None
        if k == "bool":
            if frame:
                return Column(d, np.append(col._pd_values, int(bool(v))).astype(d)), None
            return as_object(v)
        if k == "int":
            iv = int(v)
            if lo <= iv <= hi:
                return Column(d, np.append(col._pd_values, iv).astype(d)), None
            if not _I64[0] <= iv <= _I64[1]:
                raise NotImplementedError("pandas: an integer outside int64 (%d) is not in Sagebrush's pandas 0.x subset" % iv)
            to = _int_promote(d, str(v.dtype)) if isinstance(v, np.integer) else "int64"
            return Column(to, np.array(old + [iv], dtype=to)), to
        if k == "float":
            f = float(v)
            if f == f and f.is_integer() and lo <= f <= hi:
                return Column(d, np.append(col._pd_values, int(f)).astype(d)), None
            to = "float32" if isinstance(v, np.float32) and d in ("int8", "int16", "uint8", "uint16") else "float64"
            return Column(to, np.append(col._pd_values.astype(to), np.array([f], dtype=to))), to
        return as_object(v)
    if d == "object":
        return as_object(v)
    if d is DT:
        if k in ("missing", "nat"):
            return Column(DT, np.append(col._pd_values, np.int64(NAT_INT))), None
        if k == "time":
            return Column(DT, np.append(col._pd_values, np.int64(as_us(v)))), None
        return as_object(v)
    if d is STR:
        if k == "str":
            return Column(STR, old + [str(v)]), None
        if k == "missing":
            return Column(STR, old + [float("nan")]), None
        return as_object(v)
    if k == "int" and not _I64[0] <= int(v) <= _I64[1]:
        raise NotImplementedError("pandas: an integer outside int64 (%d) is not in Sagebrush's pandas 0.x subset" % int(v))
    if d == "bool":
        if k == "bool":
            return Column("bool", np.append(col._pd_values, bool(v))), None
        if frame and k == "int":
            return Column("int64", np.array(old + [int(v)], dtype=np.int64)), "int64"
        return as_object(float("nan") if (k == "missing" and not frame) else v)
    if k == "bool" and not frame:
        return as_object(v)
    if k not in ("bool", "int", "float", "missing"):
        return as_object(v)
    x = float("nan") if k == "missing" else v
    if d == "int64":
        if k in ("bool", "int"):
            return Column("int64", np.append(col._pd_values, np.int64(int(x)))), None
        f = float(x)
        if f == f and f.is_integer() and -2.0 ** 63 <= f < 2.0 ** 63:
            return Column("int64", np.append(col._pd_values, np.int64(int(f)))), None
        out = Column("float64", np.append(col._pd_values.astype(np.float64), f))
        return out, (None if f != f else "float64")
    if d == "float32":
        vals = np.append(col._pd_values.astype(np.float64), float(x))
        with np.errstate(over="ignore", invalid="ignore"):
            cast = vals.astype(np.float32).astype(np.float64)
            ok = (vals != vals) | (cast == vals) | (np.abs(cast - vals) <= 5e-4)
        if bool(ok.all()):
            return Column("float32", vals.astype(np.float32)), None
        return Column("float64", vals), "float64"
    return Column(d, np.append(col._pd_values, float(x)).astype(d)), None


def _int_range(d):
    bits = int(d.lstrip("uint"))
    return (0, 2 ** bits - 1) if d.startswith("u") else (-(2 ** (bits - 1)), 2 ** (bits - 1) - 1)


def _int_promote(a, b):
    # (numpy's promotion of two integer dtypes, up to int64)
    sa, sb = not a.startswith("u"), not b.startswith("u")
    ba, bb = int(a.lstrip("uint")), int(b.lstrip("uint"))
    if sa == sb:
        return a if ba >= bb else b
    s, u = (ba, bb) if sa else (bb, ba)
    return "int%d" % (s if s > u else min(2 * u, 64))


_F32_MAX = 3.4028234663852886e38


def _holds(d, v, k):
    """Whether a column of dtype d holds the value v (of kind k) as it is
    (pandas' can_hold_element): no warning when setting it."""
    if d == "object":
        return True
    if k == "bool":
        return d == "bool"
    if k == "int":
        iv = int(v)
        if d in INTS:
            lo, hi = _int_range(d) if d in SMALL_INTS else _I64
            return lo <= iv <= hi
        if d == "float64":
            return float(iv) == iv
        if d == "float32":
            return abs(iv) <= _F32_MAX and float(np.float32(float(iv))) == iv
        return False
    if k == "float":
        f = float(v)
        if d in INTS:
            lo, hi = _int_range(d) if d in SMALL_INTS else _I64
            return f == f and f.is_integer() and lo <= f <= hi
        if d == "float64":
            return True
        if d == "float32":
            return isinstance(v, np.float32) or f != f or abs(f) == float("inf") or abs(f) <= _F32_MAX
        return False
    if k == "str":
        return d is STR
    if k == "time":
        return d is DT
    return False


def enlarge_empty(col, v, frame):
    """The column of one value v that an empty column becomes when set with
    enlargement (df.loc[new_label] = row when frame, else s.loc[new_label]
    = v), as pandas 3.1: (the new Column, the dtype pandas' Pandas4Warning
    names, or None).

    The value's own dtype, except where the column holds it: an integer
    column keeps its dtype for an int or an integral float, float32 for a
    float; a missing value is missing in the column's own way (float32
    stays float32, an integer becomes float64, a Series' datetime NaT, a
    Series' object holds None), a frame's None from a list or dict row is
    object. The warning names the new dtype where the column can't hold the
    value."""
    from . import _pd_category as CT
    d = col.dtype
    if isinstance(col, CT.CatColumn):
        raise CT.refuse("setting with enlargement into a category column")
    k = _value_kind(v)
    nan = float("nan")
    if k == "missing":
        f32 = isinstance(v, np.float32)
        if frame and v is None:
            return Column("object", [None]), (None if d == "object" or d is STR else "object")
        if d == "object":
            if v is None:
                return Column("object", [None]), None
            return Column("float32" if f32 else "float64", np.array([nan], dtype=np.float32 if f32 else np.float64)), None
        if d is DT and not frame:
            return Column(DT, np.array([NAT_INT], dtype=np.int64)), None
        if d == "float32" or (f32 and frame):
            # (a float32 NaN keeps its dtype in a frame's row, whatever the column; a Series' integer or float64
            # column makes it float64, its bool or str one too with the warning)
            return Column("float32", np.array([nan], dtype=np.float32)), \
                (None if d == "float32" or d == "float64" or d in INTS else "float32")
        if d == "float64" or d in INTS:
            return Column("float64", np.array([nan])), None
        return Column("float64", np.array([nan])), "float64"
    if k == "nat":
        if d is DT and not frame:
            return Column(DT, np.array([NAT_INT], dtype=np.int64)), None
        # (pandas makes a datetime64[s] column of it)
        raise NotImplementedError("pandas: setting NaT with enlargement into an empty column is not in Sagebrush's pandas 0.x subset")
    if k == "int" and not _I64[0] <= int(v) <= _I64[1]:
        raise NotImplementedError("pandas: an integer outside int64 (%d) is not in Sagebrush's pandas 0.x subset" % int(v))
    if isinstance(v, np.integer) and v.dtype != np.int64:
        return _enlarge_empty_numpy_int(d, v)
    holds = _holds(d, v, k)
    if holds and ((k == "int" and d in INTS) or (k == "float" and (d in INTS or d == "float32"))):
        return Column(d, np.array([float(v) if k == "float" else int(v)]).astype(d)), None
    own = column_from([v])
    from ._pd_series import dtype_object
    return own, (None if holds else str(dtype_object(own.dtype)))


def _enlarge_empty_numpy_int(d, v):
    # (a numpy integer smaller than int64, or uint64, as an empty column's first value: pandas' downcast of the
    # value's own array to the column's dtype. An integer column keeps the value's dtype where it is of the
    # column's signedness and no wider, else its own dtype where the value fits; otherwise, and for every other
    # column, the value's dtype, with the warning where the column can't hold an array of it: an integer column
    # one no wider, an unsigned one a signed value in its range, a float or object column any)
    t = str(v.dtype)
    if d in INTS:
        if t.startswith("u") == d.startswith("u") and v.dtype.itemsize <= np.dtype(d).itemsize:
            to = t
        else:
            lo, hi = _int_range(d) if d in SMALL_INTS else _I64
            to = d if lo <= int(v) <= hi else t
    else:
        to = t
    if to not in INTS:
        raise NotImplementedError("pandas: setting a numpy %s scalar with enlargement into an empty %s column is not in Sagebrush's pandas 0.x subset" % (t, d))
    if to == d:
        holds = True
    elif d in INTS:
        if d.startswith("u") and not to.startswith("u"):
            lo, hi = _int_range(d)
            holds = lo <= int(v) <= hi
        else:
            holds = np.dtype(d).itemsize >= np.dtype(to).itemsize
    else:
        holds = _holds(d, v, "int")
    return Column(to, np.array([int(v)], dtype=to)), (None if holds else str(to))


def enlarge_warn(dtype, to):
    import warnings
    from .errors import Pandas4Warning
    warnings.warn(_ENLARGE_WARNING % (dtype, to, to), Pandas4Warning, stacklevel=4)


def _as_values(data):
    # (a list of Python values from a list, tuple, range or 1-D numpy array)
    if isinstance(data, np.ndarray):
        if data.ndim != 1:
            raise ValueError("Data must be 1-dimensional, got ndarray of shape %r instead" % (tuple(data.shape),))
        return None
    if isinstance(data, (list, tuple, range)):
        return list(data)
    raise NotImplementedError("pandas: data of type %s is not in Sagebrush's pandas 0.x subset" % type(data).__name__)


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
        if want in INTS:
            return _cast_array_int(data.tolist(), "bool" if kind == "bool" else kind.rstrip("0123456789"), want)
        if want in _NUMERIC:
            return Column(want, data.astype(want))
        return _cast_list(data.tolist(), want)
    values = _as_values(data)
    if want is None:
        narrow = _numpy_scalars_dtype(values)
        if narrow == "uint64":
            raise NotImplementedError("pandas: a uint64 column is not in Sagebrush's pandas 0.x subset")
        if narrow == "object":
            return Column("object", list(values))
        if narrow is not None:
            return Column(narrow, np.array(values, dtype=narrow))
        want = infer(values)
    return _cast_list(values, want)


def _numpy_scalars_dtype(values):
    """The dtype pandas 3.1 infers for a list holding numpy numbers, when
    it isn't the int64 or float64 a list of Python numbers makes: numpy
    numbers alone keep their kind at their largest itemsize ([np.int8(1)]
    is int8, [np.int8(1), np.int16(2)] int16, [np.int8(1), np.float32(1)]
    float32); a Python number or None among them makes it int64 or float64
    (None: infer's), unsigned ones uint64; signed and unsigned numpy
    integers together, or an unsigned one with a negative Python int, are
    object whatever else is there (pandas' maybe_convert_objects). 'uint64'
    is for arithmetic's operands (operand_column); a column refuses it.
    numpy bools, and anything else, are left to infer."""
    np_seen = False
    for v in values:
        if isinstance(v, (np.integer, np.floating)):
            np_seen = True
        elif v is None or (isinstance(v, (int, float)) and not isinstance(v, bool)):
            pass
        else:
            return None
    if not np_seen:
        return None
    nums = [v for v in values if isinstance(v, (np.integer, np.floating))]
    py = [v for v in values if not isinstance(v, (np.integer, np.floating))]
    signed = any(isinstance(v, np.signedinteger) for v in nums)
    unsigned = any(isinstance(v, np.unsignedinteger) for v in nums)
    if unsigned and (signed or any(isinstance(v, int) and v < 0 for v in py)):
        return "object"
    size = max(v.dtype.itemsize for v in nums)
    if any(isinstance(v, np.floating) or isinstance(v, float) or v is None for v in values):
        if py or size == 8:
            return None
        if size == 4:
            return "float32"
        raise NotImplementedError("pandas: a float16 column is not in Sagebrush's pandas 0.x subset")
    if unsigned:
        return "uint64" if py or size == 8 else "uint%d" % (8 * size)
    if py or size == 8:
        return None
    return "int%d" % (8 * size)


def refuse_complex_column(col):
    """Refuse an object column inferred from a caller's values that pandas
    makes complex (refuse_complex). Called where a user's data becomes a
    column, after its length is checked and before anything is changed; not in
    column_from, which also builds labels, operands and keys that stay object."""
    if col.dtype == "object":
        refuse_complex(col._pd_values)


def _cast_list(values, want):
    if want in INTS:
        return _cast_list_int(values, want)
    if want in FLOATS:
        return Column(want, np.array([float("nan") if v is None else float(v) for v in values], dtype=want))
    if want == "bool":
        return Column("bool", np.array([bool(v) for v in values], dtype=bool))
    if want is STR or isinstance(want, StringDtype):
        return Column(STR, [float("nan") if is_missing(v) else str(v) for v in values])
    if want is DT:
        return Column(DT, np.array([to_us(v) for v in values], dtype=np.int64))
    return Column("object", list(values))


def _too_wide(want):
    return OverflowError("The elements provided in the data cannot all be casted to the dtype %s" % want)


def _ints_of(values, want):
    """Each value as an int, as numpy converts a list into the integer dtype want, one value after another: None,
    NaN, infinity or a value outside want raises there, a float is truncated, a str or bytes parsed as int() does
    (pandas 3.1 wraps numpy's OverflowError in its own message). Into an unsigned dtype a numpy scalar is cast,
    not checked: its int is kept here, and the check that nothing was lost catches it."""
    info = np.iinfo(want)
    lo, hi = int(info.min), int(info.max)
    wraps = want.startswith("u")
    out = []
    for v in values:
        if v is None:
            raise TypeError("int() argument must be a string, a bytes-like object or a real number, not 'NoneType'")
        if isinstance(v, (float, np.floating)):
            if v != v:
                raise ValueError("cannot convert float NaN to integer")
            if v in (float("inf"), float("-inf")):
                raise _too_wide(want)
        i = int(v)
        if not lo <= i <= hi and not (wraps and isinstance(v, (np.integer, np.floating))):
            raise _too_wide(want)
        out.append(i)
    return out


def _cast_list_int(values, want):
    """A list (of a Series, an Index or a dict's column) as the integer dtype want, with pandas 3.1's rules: numpy's
    conversion of each value (_ints_of), then pandas' check that nothing was lost, against the array numpy makes
    of the values: str values must read back as the ints exactly (so "01", "1.0" or True with a str are lossy;
    bytes among them read back as their text, as numpy's str array holds them), then a negative value into an unsigned dtype, then a fractional float."""
    out = _ints_of(values, want)
    if any(isinstance(v, str) for v in values):
        if any(_as_text(v) != str(i) or not _fits(i, want) for v, i in zip(values, out)):
            raise ValueError("string values cannot be losslessly cast to %s" % want)
    elif any(isinstance(v, bytes) for v in values):
        if want.startswith("u"):
            raise NotImplementedError("pandas: bytes values with dtype %s are not in Sagebrush's pandas 0.x subset" % want)
        raise ValueError("values cannot be losslessly cast to %s" % want)
    elif any(v != i for v, i in zip(values, out)) or not all(_fits(i, want) for i in out):
        if want.startswith("u") and any(v < 0 for v in values):
            raise OverflowError("Trying to coerce negative values to unsigned integers")
        if any(isinstance(v, (float, np.floating)) for v in values):
            raise ValueError("Trying to coerce float values to integers")
        raise _lossy_ints(want)
    return Column(want, np.array(out, dtype=want))


def _as_text(v):
    return v.decode("ascii") if isinstance(v, bytes) else str(v)


def _fits(i, want):
    info = np.iinfo(want)
    return int(info.min) <= i <= int(info.max)


def _lossy_ints(want):
    return ValueError("Values are too large to be losslessly converted to %s. To cast anyway, use pd.Series(values).astype(%s)" % (want, want))


def _array_kind(values):
    """The kind of the array pandas 3.1 infers for a DataFrame column made from rows, records or a flat list:
    'bool', 'int' (int64), 'uint' (uint64: an int past int64, or a numpy unsigned scalar, with no negative int and,
    with an int past int64, no numpy signed scalar),
    'float' (numbers with a float or a missing value) or 'object'."""
    if values and all(isinstance(v, (bool, np.bool_)) for v in values):
        return "bool"
    has_float = has_number = unsigned = negative = big = signed_scalar = False
    for v in values:
        if isinstance(v, (bool, np.bool_)):
            return "object"
        if isinstance(v, (int, np.integer)):
            i = int(v)
            if not -(2 ** 63) <= i <= 2 ** 64 - 1:
                return "object"
            big = big or i > 2 ** 63 - 1
            unsigned = unsigned or big or isinstance(v, np.unsignedinteger)
            signed_scalar = signed_scalar or isinstance(v, np.signedinteger)
            negative = negative or i < 0
            has_number = True
        elif isinstance(v, (float, np.floating)) or v is None:
            has_float = True
            has_number = has_number or v is not None
        else:
            return "object"
    if not has_number or (unsigned and negative) or (big and signed_scalar):
        return "object"
    return "float" if has_float else "uint" if unsigned else "int"


def _cast_array_int(values, kind, want):
    """The values of an array of kind 'bool', 'int', 'uint', 'float' or 'object' (an ndarray's, or what
    _array_kind infers) as the integer dtype want, with pandas 3.1's rules for an array: a missing or infinite
    float raises IntCastingNaNError; an object array's values convert as a list's (_ints_of); then a value that
    doesn't survive the cast raises, a negative one into an unsigned dtype first."""
    from .errors import IntCastingNaNError
    info = np.iinfo(want)
    lo, hi = int(info.min), int(info.max)
    unsigned = want.startswith("u")
    if kind == "float":
        values = [float("nan") if v is None else v for v in values]
        # (into an unsigned dtype a negative float is the first error, before a missing one)
        if unsigned and any(v < 0 for v in values):
            raise OverflowError("Trying to coerce negative values to unsigned integers")
        if any(v != v or v in (float("inf"), float("-inf")) for v in values):
            raise IntCastingNaNError("Cannot convert non-finite values (NA or inf) to integer")
        lossy = any(not float(v).is_integer() or not lo <= v <= hi for v in values)
    elif kind == "object":
        lossy = any(v != i or not lo <= i <= hi for v, i in zip(values, _ints_of(values, want)))
    else:
        lossy = any(not lo <= int(v) <= hi for v in values)
    if lossy:
        # (numpy's < over the whole array: a str anywhere raises Python's TypeError, wherever a negative is)
        if unsigned and any([v < 0 for v in values]):
            raise OverflowError("Trying to coerce negative values to unsigned integers")
        if kind == "uint" and not unsigned:
            raise ValueError("values cannot be losslessly cast to %s" % want)
        if kind in ("float", "object"):
            raise ValueError("Trying to coerce %s values to integers" % kind)
        raise _lossy_ints(want)
    return Column(want, np.array([int(v) for v in values], dtype=want))


def column_of_rows(values, dtype):
    """A DataFrame column made from rows, records or a flat list (pandas infers the column's array first, then
    casts it to dtype: an integer dtype has the array's rules, _cast_array_int)."""
    want = resolve_dtype(dtype)
    if want in INTS:
        return _cast_array_int(values, _array_kind(values), want)
    return column_from(values, dtype)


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
        if target == "bool" and len(col.dtype.categories) and bool(col.isna().any()):
            return Column("object", [float("nan") if is_missing(v) else bool(v) for v in col.tolist()])
        if target in INTS and bool(col.isna().any()):
            raise ValueError("Cannot convert float NaN to integer")
        if (target in INTS or target in FLOATS) and col.dtype.categories.dtype is STR:
            raise ValueError("Cannot cast str dtype to %s" % target)
        from ._pd_interval import IntervalDtype
        cats = col.dtype.categories.dtype
        if isinstance(cats, IntervalDtype):
            # (Interval categories (qcut's) have no column dtype to decode to: to str, each value's str(), missing
            # kept as NaN; to a number, pandas' error while there are categories, but an empty column, or one of
            # missing values only with no categories (a float target here), casts as its values)
            if target is STR:
                return Column(STR, [_str_of(v) for v in col.tolist()])
            if target in INTS or target in FLOATS:
                if len(col) and len(col.dtype.categories):
                    raise ValueError("Cannot cast %s dtype to %s" % (cats, target))
                return Column(target, np.full(len(col), np.nan).astype(target))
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
