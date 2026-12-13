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

    __slots__ = ("_pd_dtype", "_pd_values", "_pd_writes")

    def __init__(self, dtype, values):
        self._pd_dtype = dtype
        self._pd_values = values
        # (the number of in-place writes to these values, by set_values: DataFrame.apply's check that its func
        # leaves the frame's columns unchanged)
        self._pd_writes = 0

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
