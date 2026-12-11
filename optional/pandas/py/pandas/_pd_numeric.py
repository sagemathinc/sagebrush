"""pd.to_numeric (pandas 3.1.0's, without dtype_backend).

Values are read as pandas' maybe_convert_numeric reads them (measured on the
oracle, pandas 3.1.0):
- a float (NaN is missing), an int, a bool (1 or 0) or None (missing);
- a string or bytes: ASCII whitespace around [+-]digits[.digits][e[+-]digits]
  (an int without '.' or an exponent), or exactly [+-]inf or [+-]infinity in
  any case (no whitespace); an empty one is missing, anything else ('nan',
  '1,000', ' ') can't be parsed: ValueError, or NaN with errors='coerce';
- a string with a lone surrogate gives pandas' TypeError ('function takes
  exactly 5 arguments (1 given)', no position), or NaN with errors='coerce';
- an integer string of more than CPython's 4300 digits gives CPython's
  ValueError with the position, or NaN with errors='coerce';
- anything else with a length of 0 (an empty list, range, bytearray, dict,
  Series) is missing; other objects (times, NaT) are invalid: TypeError, or
  NaN with errors='coerce'. A list or tuple of only empty sequences is a 2-D
  array to numpy, which pandas refuses (ValueError).
The result is float64 when any value is a float or missing, else int64 when
any is an int (a bool counts 1 or 0), else bool; no values give int64.

Refused (NotImplementedError), where pandas gives a dtype outside the subset
or a value of another kind: an int outside int64 (pandas makes uint64, or
keeps the objects), complex values, Decimal and Fraction values, nested
sequences, a Timestamp alone, dtype_backend, a Series or Index result of
uint64 (a downcast), and an int64 array result holding an integer beyond
2**53 (Sagebrush's numpy arrays can't hold one yet; a scalar can, and
downcast='float' gives pandas' float32 or float64 array).
"""

import math
import numbers

import numpy as np

from ._pd_dtypes import FLOATS, SMALL_INTS
from ._pd_datetime import DT, NaT, Timestamp

__all__ = ["to_numeric"]

_I64_MIN, _I64_MAX = -(2 ** 63), 2 ** 63 - 1
# (the whitespace pandas' float parser skips: C's isspace in the "C" locale)
_SPACE = " \t\n\v\f\r"
_INF = {"inf": 1.0, "+inf": 1.0, "-inf": -1.0, "infinity": 1.0, "+infinity": 1.0, "-infinity": -1.0}
_DIGITS = "0123456789"
_NO_DEFAULT = object()
# (the integers an int64 array of Sagebrush's numpy holds)
_EXACT = 2 ** 53
# (CPython's default limit on an integer string's digits, sys.int_info.default_max_str_digits, which pandas'
# int() meets; Sagebrush's int() has none)
_MAX_STR_DIGITS = 4300
# (the TypeError pandas 3.1 raises for a string it can't encode as UTF-8: its UnicodeEncodeError built wrongly)
_SURROGATE_ERROR = "function takes exactly 5 arguments (1 given)"

# (downcast's candidate dtypes, smallest first, as np.typecodes orders them; pandas skips float16)
_CANDIDATES = {
    "integer": ("int8", "int16", "int32", "int64"),
    "signed": ("int8", "int16", "int32", "int64"),
    "unsigned": ("uint8", "uint16", "uint32", "uint64"),
    "float": ("float32", "float64"),
}
# (what the subset's Series holds: a downcast to anything else is refused)
_COLUMN_DTYPES = ("int64", "bool") + FLOATS + SMALL_INTS


class _Wide(Exception):
    # (an int64 result holding an integer beyond 2**53: the ints, for downcast='float' or a scalar)
    def __init__(self, ints):
        Exception.__init__(self)
        self.ints = ints


def _unsupported(what):
    return NotImplementedError("pandas.to_numeric of %s is not in Sagebrush's pandas 0.x subset" % what)


def _digits(s, i):
    # (the end of the run of ASCII digits from i)
    while i < len(s) and s[i] in _DIGITS:
        i += 1
    return i


def _parse(s):
    """A string as pandas reads it: ('int', n), ('float', x), or None when it
    can't be parsed."""
    if s.lower() in _INF:
        return ("float", _INF[s.lower()] * float("inf"))
    t = s.strip(_SPACE)
    i = 1 if t[:1] in ("+", "-") else 0
    j = _digits(t, i)
    whole = j > i
    frac = False
    if j < len(t) and t[j] == ".":
        k = _digits(t, j + 1)
        frac = True
        whole = whole or k > j + 1
        j = k
    if not whole:
        return None
    exp = False
    if j < len(t) and t[j] in "eE":
        k = j + 2 if t[j + 1:j + 2] in ("+", "-") else j + 1
        e = _digits(t, k)
        if e == k:
            return None
        exp = True
        j = e
    if j != len(t):
        return None
    if frac or exp:
        return ("float", float(t))
    limit = _max_str_digits()
    if limit and j - i > limit:
        return ("error", "Exceeds the limit (%d digits) for integer string conversion: value has %d digits; "
                         "use sys.set_int_max_str_digits() to increase the limit" % (limit, j - i))
    n = int(t)
    if not _I64_MIN <= n <= _I64_MAX:
        raise _unsupported("an integer outside int64 (pandas gives uint64, or keeps the values)")
    return ("int", n)


def _max_str_digits():
    import sys
    try:
        n = sys.get_int_max_str_digits()
    except AttributeError:
        n = 0
    return n if n else _MAX_STR_DIGITS


def _has_surrogate(s):
    try:
        s.encode("utf-8")
    except UnicodeEncodeError:
        return True
    return False


# (the values numpy reads as a sequence when it makes an object array of a list: the ones 1-D)
def _sequence_len(v):
    from ._pd_series import Series
    from ._pd_index import Index
    if isinstance(v, np.ndarray):
        return len(v) if v.ndim == 1 else None
    if isinstance(v, (list, tuple, range, bytearray, memoryview, Series, Index)):
        return len(v)
    return None


def _empty(v):
    # (an object with a length of 0, not a str or bytes)
    try:
        return len(v) == 0
    except TypeError:
        return False


def _check_dims(values):
    """numpy's object array of a list or tuple: 2-D when every value is a
    sequence of the same length, as pandas refuses it; 1-D when their
    lengths differ."""
    from ._pd_frame import DataFrame
    if not values:
        return
    lens = []
    for v in values:
        if isinstance(v, DataFrame) or isinstance(v, np.ndarray) and v.ndim != 1:
            lens.append(None)
            continue
        n = _sequence_len(v)
        if n is None:
            # (a scalar among them: a 1-D object array)
            return
        lens.append(n)
    if None in lens:
        raise _unsupported("a list of only arrays, some of more than one dimension")
    if len(set(lens)) > 1:
        # (sequences of different lengths: a 1-D object array, each value converted on its own)
        return
    if all(n == 0 for n in lens):
        raise ValueError("Buffer has wrong number of dimensions (expected 1, got 2)")
    raise _unsupported("nested sequences")


def _is_number(v):
    return isinstance(v, (bool, int, float, complex, np.number, np.bool_))


def _convert(values, coerce):
    """A list of values as a numpy array (float64, int64 or bool), with
    pandas' errors at the first value that can't be read (its position)."""
    floats = []
    ints = []
    seen_float = seen_int = seen_bool = False
    for i, v in enumerate(values):
        f = n = None
        if isinstance(v, (float, np.floating)):
            f = float(v)
            seen_float = True
        elif isinstance(v, (bool, np.bool_)):
            n = int(bool(v))
            seen_bool = True
        elif isinstance(v, (int, np.integer)):
            n = int(v)
            if not _I64_MIN <= n <= _I64_MAX:
                raise _unsupported("an integer outside int64 (pandas gives uint64, or keeps the values)")
            seen_int = True
        elif v is None:
            seen_float = True
        elif isinstance(v, (complex, np.complexfloating)):
            raise _unsupported("complex values (complex128)")
        elif isinstance(v, numbers.Number):
            raise _unsupported("a value of type %s" % type(v).__name__)
        elif isinstance(v, (str, bytes)):
            if len(v) == 0:
                seen_float = True
            elif isinstance(v, str) and _has_surrogate(v):
                if not coerce:
                    raise TypeError(_SURROGATE_ERROR)
                seen_float = True
            else:
                p = None
                if isinstance(v, str) or all(b < 128 for b in v):
                    p = _parse(v if isinstance(v, str) else v.decode("ascii"))
                if p is None or p[0] == "error":
                    if not coerce:
                        if p is not None:
                            raise ValueError("%s at position %d" % (p[1], i))
                        raise ValueError("Unable to parse string %r at position %d" % (v, i))
                    seen_float = True
                elif p[0] == "int":
                    n = p[1]
                    seen_int = True
                    # Keep the textual sign if another value requires the floating result.
                    # An all-integer result still uses n, where zero has no sign.
                    if n == 0 and (v if isinstance(v, str) else v.decode("ascii")).strip(_SPACE).startswith("-"):
                        f = -0.0
                else:
                    f = p[1]
                    seen_float = True
        elif _empty(v):
            seen_float = True
        elif isinstance(v, (list, tuple, np.ndarray)) or _sequence_len(v) is not None and not isinstance(v, (range, bytearray, memoryview)):
            # (numpy may make a 2-D object array of them, which pandas refuses differently)
            raise _unsupported("nested sequences")
        else:
            # (times, dates, NaT, other objects)
            if not coerce:
                raise TypeError("Invalid object type at position %d" % i)
            seen_float = True
        floats.append(float("nan") if f is None and n is None else (f if f is not None else float(n)))
        ints.append(n if n is not None else 0)
    if seen_float:
        return np.array(floats, dtype=np.float64)
    if seen_int or not seen_bool:
        if any(not -_EXACT <= n <= _EXACT for n in ints):
            raise _Wide(ints)
        return np.array(ints, dtype=np.int64)
    return np.array([n == 1 for n in ints], dtype=bool)


def _close(new, old, atol):
    # (numpy's allclose(new, old, rtol=0, atol=atol, equal_nan=True), in float64)
    a = new.astype(np.float64)
    b = old.astype(np.float64)
    nan = (a != a) & (b != b)
    same = a == b
    finite = np.isfinite(a) & np.isfinite(b)
    ok = nan | same | (finite & (np.abs(np.where(finite, a, 0.0) - np.where(finite, b, 0.0)) <= atol))
    return bool(ok.all())


def _cast(a, target):
    """a as target if pandas' maybe_downcast_numeric takes it there, else
    None."""
    dt = np.dtype(target)
    if len(a) == 0:
        return a.astype(dt)
    if dt.kind == a.dtype.kind and a.dtype.itemsize <= dt.itemsize:
        return a
    if dt.kind in "iu":
        info = np.iinfo(dt)
        if a.dtype.kind == "f":
            # (pandas' floats_fit_integer_dtype: every value finite, >= the target's min and < its max + 1,
            # compared before the cast truncates them toward 0; then kept when within 1e-8 of every value)
            if not bool(np.isfinite(a).all()):
                return None
            if float(a.min()) < float(info.min) or float(a.max()) >= float(info.max) + 1.0:
                return None
            t = np.trunc(a)
            if not bool((np.abs(t - a) <= 1e-8).all()):
                return None
            return t.astype(dt)
        if int(a.min()) < info.min or int(a.max()) > info.max:
            return None
        return a.astype(dt)
    new = a.astype(dt)
    return new if _close(new, a, 5e-4 if dt.itemsize == 4 else 5e-8) else None


def _cast_complex(a, target):
    """A complex array as float target when pandas' maybe_downcast_numeric
    takes it there (every value within the tolerance of its real part cast),
    else None; to an integer dtype only when empty."""
    dt = np.dtype(target)
    if len(a) == 0:
        return np.zeros(0, dtype=dt)
    if dt.kind != "f":
        # (pandas returns a complex array when its first value isn't a real number)
        return None
    re = a.real.astype(np.float64)
    im = a.imag.astype(np.float64)
    new = re.astype(dt)
    d = new.astype(np.float64)
    atol = 5e-4 if dt.itemsize == 4 else 5e-8
    for x, r, j in zip(d.tolist(), re.tolist(), im.tolist()):
        # (numpy's isclose of a real x and a complex r + ij, equal_nan=True)
        if (r != r or j != j) and x != x:
            continue
        if x != x or r != r or j != j:
            return None
        if x in (float("inf"), float("-inf")) or r in (float("inf"), float("-inf")) or j in (float("inf"), float("-inf")):
            if not (x == r and j == 0):
                return None
            continue
        if not math.hypot(x - r, j) <= atol:
            return None
    return new


def _downcast(a, downcast):
    """pandas' downcast of a numeric array: the first candidate dtype no
    wider than a's that holds its values (within pandas' tolerances). A bool
    array goes to an integer dtype only when empty; a complex one to an
    integer dtype only when empty, to a float one when within the tolerance."""
    if downcast is None or a.dtype.kind not in "biufc":
        return a
    if a.dtype.kind == "b":
        # (pandas casts an empty bool array; a bool isn't a number to its maybe_downcast_numeric)
        if len(a) or downcast == "float":
            return a
        return a.astype(_CANDIDATES[downcast][0])
    if a.dtype.kind == "c":
        for c in _CANDIDATES[downcast]:
            if np.dtype(c).itemsize > a.dtype.itemsize:
                continue
            r = _cast_complex(a, c)
            if r is not None:
                return r
        return a
    if downcast == "unsigned" and len(a) and not bool(a.min() >= 0):
        return a
    for c in _CANDIDATES[downcast]:
        if np.dtype(c).itemsize > a.dtype.itemsize:
            continue
        r = _cast(a, c)
        if r is not None:
            return r
    return a


def _converted(values, coerce, downcast, scalar=False):
    """values converted and downcast; an int64 result beyond 2**53 as
    pandas gives it where Sagebrush can (a scalar, or downcast='float'),
    else refused."""
    try:
        a = _convert(values, coerce)
    except _Wide as w:
        if downcast == "float":
            # (pandas compares the float32 cast with the int64 values in float64: the float64 values themselves)
            return _downcast(np.array([float(n) for n in w.ints], dtype=np.float64), "float")
        if scalar and len(w.ints) == 1:
            n = w.ints[0]
            if downcast == "unsigned" and n >= 0:
                return [np.uint64(n)]
            return [np.int64(n)]
        raise _unsupported("an int64 array holding an integer beyond 2**53 (Sagebrush's numpy arrays can't hold one "
                           "yet; downcast='float' works)")
    return _downcast(a, downcast)


def _column_values(col):
    """A column's values as to_numeric reads them: a numeric array as it is,
    a datetime column's int64 microseconds, else a list to convert."""
    from ._pd_category import CatColumn
    if isinstance(col, CatColumn):
        return col.tolist()
    if col.dtype is DT or col.dtype in _COLUMN_DTYPES:
        return col._pd_values.copy()
    return list(col._pd_values)


def to_numeric(arg, errors="raise", downcast=None, dtype_backend=_NO_DEFAULT):
    """arg's values as numbers: a scalar gives a number, a list, tuple or
    array a numpy array, a Series a Series and an Index an Index, with
    pandas 3.1's parsing, result dtypes, errors ('raise' or 'coerce') and
    downcast ('integer', 'signed', 'unsigned' or 'float')."""
    from ._pd_series import Series
    from ._pd_frame import DataFrame
    from ._pd_index import Index
    from ._pd_column import Column
    if downcast not in (None, "integer", "signed", "unsigned", "float"):
        raise ValueError("invalid downcasting method provided")
    if errors not in ("raise", "coerce"):
        raise ValueError("invalid error value specified")
    if dtype_backend is not _NO_DEFAULT:
        if dtype_backend not in ("numpy_nullable", "pyarrow"):
            raise ValueError("dtype_backend %s is invalid, only 'numpy_nullable' and 'pyarrow' are allowed." % (dtype_backend,))
        raise _unsupported("dtype_backend= (nullable or pyarrow dtypes)")
    coerce = errors == "coerce"
    if isinstance(arg, (Series, Index)):
        col = arg._pd_column() if isinstance(arg, Index) else arg._pd_col
        vals = _column_values(col)
        a = _downcast(vals, downcast) if isinstance(vals, np.ndarray) else _converted(vals, coerce, downcast)
        kind = str(a.dtype)
        if kind not in _COLUMN_DTYPES:
            raise _unsupported("a%s to %s" % (" Series" if isinstance(arg, Series) else "n Index", kind))
        if isinstance(arg, Index):
            return Index(Column(kind, a), name=arg.name)
        return Series._pd_new(Column(kind, a), arg.index.copy(), arg.name)
    if isinstance(arg, DataFrame):
        raise TypeError("arg must be a list, tuple, 1-d array, or Series")
    if isinstance(arg, np.ndarray):
        if arg.ndim > 1:
            raise TypeError("arg must be a list, tuple, 1-d array, or Series")
        if arg.dtype.kind in "biufc":
            if downcast is None:
                return arg
            if arg.ndim != 1:
                raise _unsupported("a 0-d array with downcast=")
            return _downcast(arg, downcast)
        if arg.dtype.kind != "U":
            raise _unsupported("an array of dtype %s" % arg.dtype)
        if arg.ndim != 1:
            raise ValueError("Buffer has wrong number of dimensions (expected 1, got 0)")
        return _converted(arg.tolist(), coerce, downcast)
    if isinstance(arg, (list, tuple, range)):
        if not isinstance(arg, range):
            _check_dims(arg)
        return _converted(list(arg), coerce, downcast)
    if isinstance(arg, (dict, set, frozenset)):
        raise ValueError("Buffer has wrong number of dimensions (expected 1, got 0)")
    if isinstance(arg, Timestamp):
        raise _unsupported("a Timestamp (pandas gives its integer value in the Timestamp's unit)")
    if _is_number(arg):
        # (a number is returned as it is, whatever downcast)
        return arg
    if isinstance(arg, numbers.Number):
        raise _unsupported("a value of type %s" % type(arg).__name__)
    if arg is None or arg is NaT or isinstance(arg, (str, bytes)) or _is_time_like(arg):
        return _converted([arg], coerce, downcast, scalar=True)[0]
    raise _unsupported("a value of type %s" % type(arg).__name__)


def _is_time_like(v):
    import datetime
    return isinstance(v, (datetime.date, datetime.time, datetime.timedelta))
