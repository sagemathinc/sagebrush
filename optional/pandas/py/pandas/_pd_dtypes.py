"""The dtypes of Sagebrush's pandas (plan-pandas r7 §B, §C2), and how data
infers them, as pandas 3.1 does without pyarrow.

The dtypes:
- int64, float64 and bool are numpy dtypes; their columns are numpy arrays;
- str is pandas 3's default string dtype, StringDtype(storage='python',
  na_value=nan): a Python list of str, with NaN for a missing value;
- object is mixed values, also a Python list.

Inference, measured on the oracle (pandas 3.1.0):
- all bool -> bool;
- all int (Python or numpy ints within int64) -> int64;
- ints and floats, or ints with a missing value (None/NaN) -> float64;
- all str, with missing values -> str;
- a bool with a missing value, bools mixed with ints, or anything else ->
  object;
- no values, or only None -> object.
An int in [2^63, 2^64) is uint64 in pandas, and beyond that object: neither
is in the 0.x subset (NotImplementedError), rather than another dtype.
"""

import decimal

import numpy as np

__all__ = ["StringDtype", "STR", "SMALL_INTS", "INTS", "FLOATS", "is_missing", "checknull", "infer", "refuse_complex", "resolve_dtype"]

# (numpy's smaller integers: a column of one holds a numpy array of that dtype, as int64 does; astype gives them)
SMALL_INTS = ("int8", "int16", "int32", "uint8", "uint16", "uint32")
INTS = ("int64",) + SMALL_INTS
# (float32 as numpy's: a column of it holds a float32 array; it computes and prints as pandas' float32 does)
FLOATS = ("float64", "float32")

_I64_MIN, _I64_MAX = -(2 ** 63), 2 ** 63 - 1


# (pandas.StringDtype's default na_value, pd.NA, which the subset doesn't have: the str dtype's NaN stands in)
_NA_DEFAULT = object()


class StringDtype(object):
    """pandas' StringDtype, its default str dtype: storage 'python', missing
    values NaN (there is no pyarrow here)."""

    __slots__ = ()
    name = "str"
    storage = "python"
    kind = "O"

    def __new__(cls, storage=None, na_value=_NA_DEFAULT):
        # (pandas.StringDtype(storage=None, na_value=pd.NA): only the str dtype, na_value=np.nan with Python storage,
        # is in the subset; pyarrow storage is refused. With no na_value, the str dtype too, as before this class
        # was public (and as a pickle written then loads): known.json's value_divergences)
        if storage is not None and not isinstance(storage, str):
            raise ValueError("Storage must be 'python' or 'pyarrow'. Got %s instead." % (storage,))
        if storage == "pyarrow":
            raise NotImplementedError("pandas.StringDtype with storage='pyarrow' is not in Sagebrush's pandas 0.x "
                                      "subset (there is no pyarrow here)")
        if storage not in (None, "python"):
            raise ValueError("Storage must be 'python' or 'pyarrow'. Got %s instead." % (storage,))
        if na_value is _NA_DEFAULT:
            return object.__new__(cls)
        # (a float NaN, np.float64's too; NumPy's other floating scalars are refused, as pandas refuses them: here
        # np.float32 is a float subclass, so it is excluded by name. The value in the message as format() gives it,
        # as pandas' f-string does: np.float32(0.1) as 0.10000000149011612, and an object's __format__, not its __str__)
        if (not (isinstance(na_value, float) and na_value != na_value)
                or isinstance(na_value, np.floating) and not isinstance(na_value, np.float64)):
            raise ValueError("'na_value' must be np.nan or pd.NA, got {}".format(na_value))
        return object.__new__(cls)

    def __getnewargs__(self):
        return ("python", np.nan)

    @property
    def na_value(self):
        return np.nan

    def __repr__(self):
        return "<StringDtype(storage='python', na_value=nan)>"

    def __str__(self):
        return "str"

    def __eq__(self, other):
        return isinstance(other, StringDtype) or (isinstance(other, str) and other in ("str", "string"))

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash("str")

    def __reduce_ex__(self, protocol):
        # (the str dtype itself pickles as itself, so that a pickled column's dtype is still STR; another instance,
        # or a subclass's with its attributes, as any object: a new one of its class)
        if self is STR:
            return (_string_dtype, ())
        return object.__reduce_ex__(self, protocol)


STR = StringDtype(na_value=np.nan)


def is_other_array(v):
    """Whether v is another library's array, as Pint's Quantity of one: it
    makes an array of itself (__array__) and has items. One value (a Quantity
    of a number) isn't, nor what pandas and numpy have."""
    if v is None or isinstance(v, (bool, int, float, complex, str, bytes, list, tuple, range, dict, type, np.ndarray, np.generic)):
        return False
    from ._pd_category import Categorical
    from ._pd_frame import DataFrame
    from ._pd_index import Index
    from ._pd_series import Series
    if isinstance(v, (Series, DataFrame, Index, Categorical)):
        return False
    try:
        v.__array__
        iter(v)
    except (AttributeError, TypeError):
        return False
    return True


def unzero(v):
    """A 0-d array (a[0, ...] of one) as its NumPy scalar, another library's
    array as the array it makes of itself, as pandas reads one given for a
    column's values; anything else as it is"""
    if is_other_array(v):
        return np.asarray(v)
    return v[()] if isinstance(v, np.ndarray) and v.ndim == 0 else v


def _string_dtype():
    """The str dtype, as a pickled StringDtype loads."""
    return STR


def is_missing(v):
    """None, a float NaN, numpy's NaN, a complex or Decimal NaN, or NaT:
    pandas' missing values."""
    if v is None or v is _NaT():
        return True
    if isinstance(v, (float, complex)):
        return v != v
    if isinstance(v, (np.floating, np.complexfloating)):
        return bool(v != v)
    if isinstance(v, decimal.Decimal):
        # (a signaling NaN compared, so it raises InvalidOperation in the default context, as in pandas; any other
        # Decimal by is_nan(), which is what pandas' v != v answers through C Decimal's own __ne__: a subclass that
        # overrides only __eq__ keeps that __ne__ in CPython, while _pydecimal has none to inherit)
        if v.is_snan():
            return v != v
        return v.is_nan()
    return False


def checknull(v, quiet=False):
    """pandas' checknull (missing.pyx), as an object column's counts and
    ranks read it: is_missing's values, and a complex NaN and a Decimal NaN
    (compared with itself, so a signaling one raises, or sets the context's
    InvalidOperation flag). quiet: a Decimal NaN found by is_nan(), which
    signals nothing, for callers where pandas doesn't call checknull."""
    from decimal import Decimal
    if quiet and isinstance(v, Decimal):
        # (before is_missing, whose v != v signals on a signaling NaN)
        return v.is_nan()
    if is_missing(v):
        return True
    if isinstance(v, (complex, np.complexfloating)):
        return bool(v != v)
    # (a Decimal is_missing didn't take is no NaN: is_missing compares only a signaling one, so that a subclass's
    # own __eq__ never decides here, as C Decimal's __ne__ doesn't call it in pandas)
    return False


class _NanInTuple(object):
    # (what a tuple's NaN is looked up by: equal to no label)
    __slots__ = ("_pd_name",)

    def __init__(self, name):
        self._pd_name = name

    def __repr__(self):
        return "<%s>" % self._pd_name


_NAN_IN, _CNAN_IN = _NanInTuple("NaN"), _NanInTuple("complex NaN")


def tuple_key(v):
    """The key a dict or set finds the value v by as pandas' object hash
    table does: a tuple's Python float NaNs all alike, its complex NaNs by
    their parts, in tuples within it too (pandas' pyobject_cmp); every other
    value itself (a NaN of another type, or in a frozenset, by identity)."""
    if type(v) is not tuple:
        return v
    out = None
    for i, x in enumerate(v):
        t = type(x)
        if t is float:
            if x == x:
                continue
            k = _NAN_IN
        elif t is complex:
            if x == x:
                continue
            k = (_CNAN_IN, _NAN_IN if x.real != x.real else x.real, _NAN_IN if x.imag != x.imag else x.imag)
        elif t is tuple:
            k = tuple_key(x)
            if k is x:
                continue
        else:
            continue
        if out is None:
            out = list(v)
        out[i] = k
    return v if out is None else tuple(out)


def _NaT():
    from ._pd_datetime import NaT
    return NaT


def _is_bool(v):
    return isinstance(v, (bool, np.bool_))


def _is_int(v):
    return isinstance(v, (int, np.integer)) and not _is_bool(v)


def _is_float(v):
    return isinstance(v, (float, np.floating))


def infer(values):
    """The dtype pandas 3.1 infers for a list of Python values: 'int64',
    'float64', 'bool', STR, datetime64[us] (datetimes and Timestamps, with
    missing values; not bare dates) or 'object'.  An int outside int64 is
    kept in an object column (beside a str, a bool, a time or any other
    object, as pandas does); where the column would be numeric it raises
    NotImplementedError (pandas makes it uint64, float64, complex128 or
    object)."""
    big = []
    dtype = _infer(values, big)
    # (with complex values and only numbers or missing values beside them,
    # pandas makes complex128, not object: refused as well)
    if big and (dtype != "object" or all(v is None or _is_int(v) or _is_float(v) or isinstance(v, (complex, np.complexfloating)) for v in values)):
        raise NotImplementedError("pandas: an integer outside int64 (%d) is not in Sagebrush's pandas 0.x subset" % big[0])
    return dtype


def _infer(values, big):
    # (big collects the first int outside int64, for infer to refuse when
    # the column would be numeric)
    if not values:
        return "object"
    from ._pd_datetime import DT, NaT, is_time
    has_missing = has_bool = has_int = has_float = has_str = has_other = has_time = has_nat = False
    for v in values:
        if v is NaT:
            has_nat = True
        elif v is None:
            has_missing = True
        elif _is_bool(v):
            has_bool = True
        elif _is_int(v):
            if not big and not _I64_MIN <= int(v) <= _I64_MAX:
                big.append(int(v))
            has_int = True
        elif _is_float(v):
            if v != v:
                has_missing = True
            has_float = True
        elif isinstance(v, str):
            has_str = True
        elif is_time(v):
            has_time = True
        else:
            has_other = True
    if has_time or has_nat:
        # (times with missing values -- None, NaN, NaT -- are datetime64; with anything else, object)
        return DT if not (has_other or has_str or has_bool or has_int or (has_float and not _all_nan_floats(values))) and has_time else "object"
    if has_other:
        return "object"
    if has_str:
        return STR if not (has_bool or has_int or has_float and not _all_nan_floats(values)) else "object"
    if has_bool:
        return "bool" if not (has_missing or has_int or has_float) else "object"
    if has_int and not has_float and not has_missing:
        return "int64"
    if has_float and all(isinstance(v, np.float32) for v in values):
        # (numpy float32 scalars, and nothing else, make a float32 column, as pandas infers them)
        return "float32"
    if has_int or has_float:
        return "float64"
    return "object"   # (only None)


def refuse_complex(values):
    """Raise NotImplementedError when pandas 3.1 infers a complex dtype from
    values that infer() makes object: complex values (Python's, numpy's
    complex64 or complex128) with only ints, floats and None or NaN.
    pandas makes those complex128 (complex64 for numpy complex64 values with
    float32 ones), which is not in the subset; with a bool, str, time, NaT or
    other value, pandas too gives object."""
    found = False
    for v in values:
        if isinstance(v, (complex, np.complexfloating)):
            found = True
        elif not (v is None or _is_int(v) or _is_float(v)):
            return
    if found:
        raise NotImplementedError("pandas: complex values (pandas' complex dtypes) are not in Sagebrush's pandas 0.x subset")


def _all_nan_floats(values):
    # (str with NaN for missing values stays str: the only floats are NaN)
    return all(not _is_float(v) or v != v for v in values)


def resolve_dtype(dtype):
    """A dtype argument as one of 'int64', 'float64', 'bool', STR, 'object'
    or None; others raise NotImplementedError (not in M1's table)."""
    if dtype is None:
        return None
    if dtype is STR or isinstance(dtype, StringDtype):
        return STR
    from ._pd_datetime import DT
    if dtype is DT or (isinstance(dtype, str) and dtype in ("datetime64[us]", "M8[us]", "<M8[us]")):
        return DT
    if isinstance(dtype, str):
        if dtype == "str":
            return STR
        if dtype == "category":
            raise NotImplementedError("pandas: the category dtype is not in Sagebrush's pandas 0.x subset yet")
        if dtype in SMALL_INTS:
            return dtype
        # ('string' is StringDtype(na_value=pd.NA), the nullable variant:
        # out, as pd.NA is)
        if dtype in ("int64", "int", "i8"):
            return "int64"
        if dtype in ("float64", "float", "f8"):
            return "float64"
        if dtype in ("float32", "f4"):
            return "float32"
        if dtype in ("bool", "?"):
            return "bool"
        if dtype in ("object", "O"):
            return "object"
    if dtype is int:
        return "int64"
    if dtype is float:
        return "float64"
    if dtype is bool:
        return "bool"
    if dtype is str:
        return STR
    if dtype is object:
        return "object"
    try:
        nd = np.dtype(dtype)
    except Exception:
        nd = None
    if nd is not None and str(nd) in ("int64", "bool") + FLOATS + SMALL_INTS:
        return str(nd)
    raise NotImplementedError("pandas: dtype=%r is not in Sagebrush's pandas 0.x subset" % (dtype,))


def listed(data):
    """Data as pandas takes it before building: an iterator (a generator,
    map, zip, iter()) or a dict view consumed into a list; a set refused with
    pandas' TypeError; anything else as given."""
    import collections.abc as abc
    if isinstance(data, (set, frozenset)):
        raise TypeError("'%s' type is unordered" % type(data).__name__)
    if isinstance(data, (abc.Iterator, abc.KeysView, abc.ValuesView, abc.ItemsView)):
        return list(data)
    return data
