"""Reductions (sum, mean, min, max, count) and the comparisons that make
boolean masks (plan-pandas-m1-r1 §0), as pandas 3.1.0 computes them
(measured on the oracle):

- int64: sum and min/max are np.int64, mean np.float64;
- float64: NaN skipped unless skipna=False; the sum of nothing is 0.0, the
  mean, min and max of nothing NaN;
- bool: sum counts (np.int64), mean is a fraction, min/max np.bool_;
- str: sum concatenates, min/max compare, mean raises TypeError;
- count is np.int64 for every dtype.

These replace pandas/_libs and nanops routines with numpy: the float sums
use numpy's own (pairwise) summation, as pandas' nanops do.  Sagebrush's
numpy returns a 0-d array where NumPy returns a scalar (a known bug), so
each result is taken with [()].
"""

import decimal
import functools
import operator

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import STR, INTS, FLOATS, is_missing
from ._pd_datetime import DT, NAT_INT, NaT, from_us

__all__ = ["check_args", "numpy_keywords", "reduce_column", "moment_column", "truth_column", "compare", "logical",
           "cumulative_column", "arg_column", "round_column"]


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


# (pandas' NumPy compatibility, pandas.compat.numpy.function: the keywords a NumPy function hands a pandas method, np.sum
# its out=, say, each taken at its default only)
_SUM = {"dtype": None, "out": None, "axis": None, "keepdims": False, "initial": None}
_MINMAX = {"axis": None, "dtype": None, "out": None, "keepdims": False}
_LOGICAL = {"out": None, "keepdims": False}
_CUM = {"dtype": None, "out": None}
_DDOF = {"dtype": None, "out": None, "keepdims": False}
_NUMPY_KEYWORDS = {"sum": _SUM, "prod": _SUM, "mean": _SUM, "min": _MINMAX, "max": _MINMAX, "std": _DDOF, "var": _DDOF,
                   "any": _LOGICAL, "all": _LOGICAL, "cumsum": _CUM, "cumprod": _CUM, "argmax": {"out": None},
                   "argmin": {"out": None}, "round": {"out": None}}


def numpy_keywords(fname, kwargs):
    """pandas' validation of the keywords NumPy passes on to its method
    fname: a keyword it doesn't know a TypeError, one away from its default
    a ValueError, as pandas'."""
    defaults = _NUMPY_KEYWORDS[fname]
    # (pandas' argmin validates with argmax's name, so its errors say argmax())
    fname = "argmax" if fname == "argmin" else fname
    for k in kwargs:
        if k not in defaults:
            raise TypeError("%s() got an unexpected keyword argument '%s'" % (fname, k))
    for k, v in kwargs.items():
        d = defaults[k]
        if (v is None) != (d is None):
            same = False
        else:
            # (pandas compares with ==, and with `is` where that gives no bool)
            try:
                same = v == d
                if isinstance(same, np.ndarray) and same.ndim == 0:
                    same = same[()]
                if not isinstance(same, (bool, np.bool_)):
                    raise ValueError
            except ValueError:
                same = v is d
        if not same:
            raise ValueError("the '%s' parameter is not supported in the pandas implementation of %s()" % (k, fname))


def check_args(name, axis, kwargs, min_count=0, axes=(None, 0, "index")):
    if kwargs:
        fname = name.rsplit(".", 1)[-1]
        if fname not in _NUMPY_KEYWORDS:
            raise _unsupported("%s(%s=)" % (name, ", ".join(sorted(kwargs))))
        numpy_keywords(fname, kwargs)
    if axis not in axes:
        raise _unsupported("%s(axis=%r)" % (name, axis))
    if min_count != 0:
        raise _unsupported("%s(min_count=)" % name)


def _scalar(x):
    if isinstance(x, np.ndarray):
        return x[()]
    return x


_INT_SCALARS = {"int64": np.int64, "int32": np.int32, "int16": np.int16, "int8": np.int8,
                "uint32": np.uint32, "uint16": np.uint16, "uint8": np.uint8}


def truth_column(col, op, skipna):
    """Series.any / Series.all: each value's truth (numbers: nonzero; str
    and object: Python's), missing values skipped; with skipna=False every
    value is Python's bool of it, as pandas (None is False, NaN True), an
    np.bool_ as pandas gives."""
    from ._pd_datetime import DT
    from . import _pd_category as CT
    if col.dtype is DT:
        raise _unsupported("Series.%s of a datetime64[us] column" % op)
    if isinstance(col, CT.CatColumn):
        CT.reduce(col, op, skipna)
    vals = col.tolist()
    miss = col.isna().tolist()
    if skipna:
        truths = [bool(v) for v, m in zip(vals, miss) if not m]
    else:
        truths = [bool(v) for v in vals]
    return np.bool_(any(truths) if op == "any" else all(truths))


def reduce_column(col, op, skipna):
    d = col.dtype
    if op == "count":
        return np.int64(int(len(col) - int(_scalar(col.isna().sum()))))
    from . import _pd_category as CT
    if isinstance(col, CT.CatColumn):
        return CT.reduce(col, op, skipna)
    if d is DT:
        # (min and max a Timestamp, NaT for no time or, with skipna=False, any missing one)
        if op == "sum":
            raise TypeError("'DatetimeArray' with dtype datetime64[us] does not support operation 'sum'")
        if op == "mean":
            raise _unsupported("Series.mean of a datetime64[us] column")
        v = col._pd_values
        present = v[v != NAT_INT]
        if not len(present) or (len(present) < len(v) and not skipna):
            return NaT
        return from_us(_scalar(present.min() if op == "min" else present.max()))
    if d in INTS or d == "bool":
        # (a smaller integer, as numpy and pandas 3.1: summed in int64, or uint64 when unsigned, averaged in float64,
        # its min/max a scalar of its own dtype)
        v = col._pd_values
        if op == "sum":
            if d.startswith("uint"):
                return np.uint64(int(_scalar(v.astype("uint64").sum())) if len(v) else 0)
            try:
                return np.int64(int(_scalar(v.astype("int64").sum())) if len(v) else 0)
            except NotImplementedError:
                # (Sagebrush's numpy refuses an int64 sum passing 2**53 on the way: summed exactly, as numpy's int64
                # sum is when it doesn't wrap, so [2**53, 1, -2**53] gives 1; a sum itself beyond 2**53 still refuses)
                r = sum(int(x) for x in v.tolist())
                if abs(r) > 2 ** 53:
                    raise
                return np.int64(r)
        if op == "mean":
            return float("nan") if not len(v) else np.float64(float(_scalar(v.astype("float64").mean())))
        if not len(v):
            return float("nan")
        r = _scalar(v.min() if op == "min" else v.max())
        return np.bool_(bool(r)) if d == "bool" else _INT_SCALARS[d](int(r))
    if d == "float32":
        return _reduce_float32(col._pd_values, op, skipna)
    if d == "float64":
        v = col._pd_values
        if not len(v):
            return np.float64(0.0) if op == "sum" else float("nan")
        mask = v != v
        nmissing = int(_scalar(mask.sum()))
        if skipna and nmissing:
            if nmissing == len(v):
                # (all missing: the sum 0.0 and min/max NaN are NumPy's; the
                # mean is a Python float, as for no values)
                if op == "mean":
                    return float("nan")
                return np.float64(0.0 if op == "sum" else float("nan"))
            if op in ("sum", "mean"):
                # (pandas' nanops: the missing values filled with 0 in place, then numpy's pairwise sum of them all
                # (over the count for the mean), so the order of the additions is the row's, NaN or not)
                filled = v.copy()
                filled[mask] = 0.0
                r = float(_scalar(filled.sum()))
                return np.float64(r if op == "sum" else r / (len(v) - nmissing))
            v = v[~mask]
        elif nmissing:
            return np.float64(float("nan"))
        if op == "sum":
            return np.float64(float(_scalar(v.sum())))
        r = v.mean() if op == "mean" else (v.min() if op == "min" else v.max())
        return np.float64(float(_scalar(r)))
    # (str and object: Python values)
    vals = col._pd_values
    if skipna and op == "sum" and d is not STR and vals and any(is_missing(x) for x in vals) and not all(is_missing(x) for x in vals):
        # (pandas' nansum: an object column's missing values are added as 0, so a str beside one is Python's TypeError)
        return functools.reduce(operator.add, [0 if is_missing(x) else x for x in vals])
    if d is STR and op == "mean":
        raise TypeError("Cannot perform reduction 'mean' with string dtype")
    if skipna:
        vals = [x for x in vals if not is_missing(x)]
    elif any(is_missing(x) and (op != "sum" or not isinstance(x, (complex, np.complexfloating, decimal.Decimal)))
             for x in vals):
        # (pandas sums complex and Decimal NaNs with the rest: (nan+1j) + 1j is (nan+2j), not a float NaN; an object
        # mean's NaN is NumPy's)
        return np.float64(float("nan")) if op == "mean" else float("nan")
    if d is STR:
        if op == "mean":
            raise TypeError("Cannot perform reduction 'mean' with string dtype")
        if op == "sum":
            return "".join(vals)
    if op == "mean" and not vals:
        # (no values, or only missing ones: NaN, as for any other dtype)
        return float("nan")
    if op == "mean":
        raise NotImplementedError("pandas.Series.mean of an object Series is not in Sagebrush's pandas 0.x subset")
    if not vals:
        return float("nan") if op != "sum" else 0
    if op == "sum":
        return functools.reduce(operator.add, vals)
    return min(vals) if op == "min" else max(vals)


def _reduce_float32(v, op, skipna):
    # (pandas' nanops for float32: missing values filled in place (0 for the sum, +-inf for min/max), the sum and the
    # mean in float32 (numpy's float32 pairwise sum, then over a float32 count), each a np.float32)
    mask = v != v
    nmissing = int(_scalar(mask.sum()))
    if nmissing and not skipna:
        return np.float32(float("nan"))
    count = len(v) - nmissing
    if op == "sum":
        filled = v.copy()
        filled[mask] = 0.0
        return np.float32(_scalar(filled.sum())) if len(v) else np.float32(0.0)
    if op == "mean":
        if not count:
            return float("nan")
        filled = v.copy()
        filled[mask] = 0.0
        return np.float32(_scalar(filled.sum())) / np.float32(count)
    if not len(v):
        return float("nan")
    if not count:
        return np.float32(float("nan"))
    bound = v.copy()
    bound[mask] = float("inf") if op == "min" else float("-inf")
    return np.float32(_scalar(bound.min() if op == "min" else bound.max()))


_OPS = {
    "eq": operator.eq, "ne": operator.ne, "lt": operator.lt,
    "le": operator.le, "gt": operator.gt, "ge": operator.ge,
}


_REVERSED = {"lt": "gt", "le": "ge", "gt": "lt", "ge": "le"}


def compare_array(col, a, op):
    """A bool array: col <op> a, for an ndarray of one or more dimensions whose length is the column's. pandas leaves
    numbers to numpy, whose broadcasting gives a wider array for a 2-D one; its other arrays take one dimension."""
    from . import _pd_category as CT
    from ._pd_datetime import DT
    n, kind = len(col), a.dtype.kind
    if isinstance(col, CT.CatColumn):
        if a.ndim != 1:
            raise ValueError("Data must be 1-dimensional, got ndarray of shape %r instead" % (tuple(a.shape),))
        return compare(col, Column("object", a.tolist()), op)._pd_values
    if col.dtype is STR:
        if a.ndim != 1:
            raise NotImplementedError("pandas: str values compared with an array of %d dimensions" % a.ndim)
    elif col.dtype is DT:
        if kind == "U" or kind == "O" and a.ndim > 1:
            return _times_array(col, a, op)
        if kind != "O":
            return _no_order(col, op)
    elif col.is_list:
        if a.ndim != 1:
            raise ValueError("Shapes must match", (n,), tuple(a.shape))
    elif kind in "US":
        return _no_order(col, op)
    else:
        return compare_numbers(col, a, op)
    return compare(col, Column("object", a.tolist()), op, None)._pd_values


def compare_numbers(col, a, op):
    """A bool array: a numeric or bool column <op> an array, by numpy's operator (no number equals a string)."""
    if a.dtype.kind == "U" and op in ("eq", "ne"):
        return _no_order(col, op)
    with np.errstate(all="ignore"):
        return np.asarray(_OPS[op](col._pd_values, a), dtype=bool)


def _no_order(col, op):
    """A column with an array of values that none of it equals, and that have no order with it."""
    if op in ("eq", "ne"):
        return np.full(len(col), op == "ne", dtype=bool)
    raise TypeError("Invalid comparison between dtype=%s and ndarray" % col.dtype)


def _times_array(col, a, op):
    """A datetime column with an array of strings, or a wider one of times: each read as a time."""
    from ._pd_datetime import NAT_INT, Timestamp, to_us
    from ._pd_index import inferred_times
    values = a.reshape(-1).tolist()
    if a.dtype.kind == "O" and not inferred_times([x for x in values if not is_missing(x)]):
        raise ValueError("Buffer has wrong number of dimensions (expected 1, got %d)" % a.ndim)
    try:
        r = [NAT_INT if is_missing(x) else to_us(Timestamp(x)) for x in values]
    except ValueError:
        return _no_order(col, op)
    v, r = col._pd_values, np.array(r, dtype=np.int64).reshape(a.shape)
    out = np.asarray(_OPS[op](v, r), dtype=bool)
    out[(v == NAT_INT) | (r == NAT_INT)] = op == "ne"
    return out


def array_name_of(col):
    """compare()'s array_name for a Series', an index's or a frame's column: an empty object or str one has an order
    with times (None); an empty one of numbers, or an empty list ("ndarray"), has none."""
    return None if col.dtype == "object" or col.dtype is STR else "ndarray"


def compare(col, right, op, array_name="ndarray"):
    """A bool Column: col <op> right (a scalar or a Column of the same
    length).  A missing value compares False (True for ne), as pandas."""
    from . import _pd_category as CT
    if isinstance(col, CT.CatColumn):
        return CT.compare(col, right, op)
    if isinstance(right, CT.CatColumn):
        right = right.decoded()
    f = _OPS[op]
    from ._pd_datetime import DT, NAT_INT
    if col.dtype is DT:
        return _compare_times(col, right, op, f, array_name)
    if isinstance(right, Column) and right.dtype is DT:
        # (pandas hands the comparison to the times' side)
        mirror = _REVERSED.get(op, op)
        if col.dtype is STR:
            # (a str column's strings opposite a NaT aren't read)
            nat = (right._pd_values == NAT_INT).tolist()
            col = Column(STR, [float("nan") if m else v for m, v in zip(nat, col.tolist())])
        return _compare_times(right, col, mirror, _OPS[mirror], array_name_of(col))
    if isinstance(right, Column) and right.dtype is STR and col.dtype is not STR:
        # (pandas hands the comparison to the strings' side)
        return compare(right, col, _REVERSED.get(op, op))
    if isinstance(right, Column) and right.dtype == "object" and not col.is_list:
        # (numbers with objects compare as numpy's object loop does, missing values too: 1 < None raises)
        return Column("bool", np.array([bool(f(a, b)) for a, b in zip(col._pd_values.tolist(), right.tolist())], dtype=bool))
    if isinstance(right, (tuple, range)):
        # (an object column's labels each compared with the whole value: a tuple label can equal it)
        out = []
        for a in col.tolist():
            try:
                # (a numpy number compares with each value: an array, true or false if it has one value)
                b = np.array(list(right)) if isinstance(a, (np.number, np.bool_)) else right
                out.append(op == "ne" if is_missing(a) else bool(f(a, b)))
            except TypeError:
                raise TypeError("'%s' not supported between instances of '%s' and '%s'"
                                % ({"lt": "<", "le": "<=", "gt": ">", "ge": ">="}[op],
                                   type(a).__name__, type(right).__name__)) from None
        return Column("bool", np.array(out, dtype=bool))
    if isinstance(right, str) and op not in ("eq", "ne") and not col.is_list and (col.dtype in INTS or col.dtype in FLOATS
                                                                               or col.dtype == "bool"):
        # (pandas' message for ordering numbers against a string)
        raise TypeError("Invalid comparison between dtype=%s and str" % col.dtype)
    if not col.is_list and (not isinstance(right, Column) or not right.is_list) and not isinstance(right, str):
        rv = right._pd_values if isinstance(right, Column) else right
        if col.dtype == "float32" and isinstance(rv, (int, float)) and not isinstance(rv, (bool, np.generic)):
            # (NumPy 2's weak promotion: a Python number compares with a float32 column as a float32; a numpy
            # number, or a 0-d array, is strong: a float64 one compares at float64)
            rv = np.float32(rv)
        if rv is None:
            return Column("bool", np.full(len(col), op == "ne", dtype=bool))
        try:
            out = f(col._pd_values, rv)
        except TypeError:
            out = False
        if np.ndim(out) == 0:
            # (numpy can't compare its numbers with this value, a Timestamp say: equal to none, and no order)
            if op in ("eq", "ne"):
                return Column("bool", np.full(len(col), op == "ne", dtype=bool))
            raise TypeError("'%s' not supported between instances of 'numpy.ndarray' and '%s'"
                            % ({"lt": "<", "le": "<=", "gt": ">", "ge": ">="}[op], type(rv).__name__))
        return Column("bool", np.asarray(out, dtype=bool))
    left = col.tolist()
    rvals = right.tolist() if isinstance(right, Column) else [right] * len(left)
    out = []
    for a, b in zip(left, rvals):
        if is_missing(a) or is_missing(b):
            out.append(op == "ne")
        else:
            try:
                out.append(bool(f(a, b)))
            except TypeError:
                if op in ("eq", "ne"):
                    out.append(op == "ne")
                else:
                    raise TypeError("'%s' not supported between instances of '%s' and '%s'"
                                    % ({"lt": "<", "le": "<=", "gt": ">", "ge": ">="}[op],
                                       type(a).__name__, type(b).__name__)) from None
    return Column("bool", np.array(out, dtype=bool))


def compare_each(col, values, op):
    """A bool Column: each value of col <op> the one beside it, by Python's comparison."""
    f = _OPS[op]
    return Column("bool", np.array([bool(f(a, b)) for a, b in zip(col.tolist(), values)], dtype=bool))


def _compare_times(col, right, op, f, array_name="ndarray"):
    # (a datetime64[us] column: microseconds compared, NaT on either side comparing False, True for ne; a
    # string is parsed as pandas parses it; another value is equal to none, and ordering by it raises)
    from ._pd_datetime import DT, NAT_INT, Timestamp, as_us, is_time, never_equal, times_equal, to_us
    from ._pd_index import inferred_times
    import datetime as _datetime
    v = col._pd_values
    n = len(v)
    if isinstance(right, Column) and right.dtype is DT:
        r = right._pd_values
        miss = (v == NAT_INT) | (r == NAT_INT)
    elif isinstance(right, Column):
        # (another array, as pandas infers it: numbers or bools are equal to none, with no order; strings are
        # parsed, all of them or none; values of mixed types are compared one by one)
        d = right.dtype
        rv = right.tolist()
        if not rv and op not in ("eq", "ne") and array_name is not None:
            # (an empty operand of the operators has no order with times: pandas' error names it; the named
            # comparisons make a Series of it, and give an empty result)
            raise TypeError("Invalid comparison between dtype=datetime64[us] and %s" % array_name)
        if d in INTS or d in FLOATS or d == "bool":
            if op in ("eq", "ne"):
                return Column("bool", np.full(n, op == "ne", dtype=bool))
            raise TypeError("Invalid comparison between dtype=datetime64[us] and %s" % (array_name or "ndarray"))
        if all(is_missing(x) for x in rv):
            return Column("bool", np.full(n, op == "ne", dtype=bool))
        r = None
        if op in ("eq", "ne") and (d is STR or all(isinstance(x, str) or (is_missing(x) and type(x).__name__ != "NaTType") for x in rv)):
            try:
                same = times_equal(v, rv)
            except ValueError:
                same = np.zeros(n, dtype=bool)
            return Column("bool", same if op == "eq" else ~same)
        if d is STR:
            try:
                r = np.array([NAT_INT if is_missing(x) else to_us(Timestamp(x)) for x in rv], dtype=np.int64)
            except ValueError:
                raise TypeError("Invalid comparison between dtype=datetime64[us] and StringArray") from None
        elif all(isinstance(x, str) or (is_missing(x) and type(x).__name__ != "NaTType") for x in rv):
            # (object values that are all strings (None or NaN missing; NaT makes them mixed, as pandas infers):
            # parsed when every one parses, else compared one by one)
            try:
                r = np.array([NAT_INT if is_missing(x) else to_us(Timestamp(x)) for x in rv], dtype=np.int64)
            except ValueError:
                r = None
        elif inferred_times([x for x in rv if not is_missing(x)]):
            # (object values that are all times or dates, or missing, are read as times: a date as its midnight)
            r = np.array([NAT_INT if is_missing(x) else to_us(Timestamp(x)) for x in rv], dtype=np.int64)
        if r is not None:
            miss = (v == NAT_INT) | (r == NAT_INT)
        else:
            left = col.tolist()
            out = []
            for a, b in zip(left, rv):
                if is_missing(a) or is_missing(b):
                    out.append(op == "ne")
                else:
                    out.append(bool(f(a, b)))
            return Column("bool", np.array(out, dtype=bool))
    else:
        r = None
        if is_missing(right):
            if op in ("eq", "ne") or type(right).__name__ == "NaTType":
                return Column("bool", np.full(n, op == "ne", dtype=bool))
            # (only NaT has an order with times; None and NaN don't)
            raise TypeError("Invalid comparison between dtype=datetime64[us] and %s" % type(right).__name__)
        if isinstance(right, str) and op in ("eq", "ne") and never_equal(right):
            return Column("bool", np.full(n, op == "ne", dtype=bool))
        if isinstance(right, str):
            try:
                t = Timestamp(right)
            except ValueError:
                t = None
            if t is NaT:
                return Column("bool", np.full(n, op == "ne", dtype=bool))
            r = None if t is None else as_us(t)
        elif is_time(right) and not (isinstance(right, _datetime.date) and not isinstance(right, _datetime.datetime)):
            r = as_us(right)
        if r is None:
            if op in ("eq", "ne"):
                return Column("bool", np.full(n, op == "ne", dtype=bool))
            raise TypeError("Invalid comparison between dtype=datetime64[us] and %s" % type(right).__name__)
        miss = (v == NAT_INT) | (r == NAT_INT)
    out = np.asarray(f(v, r), dtype=bool)
    out[miss] = op == "ne"
    return Column("bool", out)


def logical(col, right, op):
    if col.dtype != "bool" or (isinstance(right, Column) and right.dtype != "bool"):
        raise _unsupported("logical operators on non-bool Series")
    a = col._pd_values
    b = right._pd_values if isinstance(right, Column) else bool(right)
    if op == "and":
        r = a & b
    elif op == "or":
        r = a | b
    else:
        r = a ^ b
    return Column("bool", np.asarray(r, dtype=bool))


# --- prod, std, var, cumsum, cumprod, argmax, argmin, round --------------

def _wrapped(r, unsigned):
    # (an exact integer product as NumPy's int64 or uint64 product loop leaves it: modulo 2**64)
    r %= 2 ** 64
    return np.uint64(r) if unsigned else np.int64(r - 2 ** 64 if r >= 2 ** 63 else r)


def _numeric(col, op):
    d = col.dtype
    if d is STR:
        raise TypeError("Cannot perform reduction '%s' with string dtype" % op)
    if not (d in INTS or d in FLOATS or d == "bool"):
        raise _unsupported("Series.%s of a %s column" % (op, d))
    return d


def bool_skipna(skipna):
    """pandas' validate_bool_kwarg for skipna (sum, prod, std, var, ...)."""
    if not isinstance(skipna, (bool, np.bool_)):
        raise ValueError('For argument "skipna" expected type bool, received type %s.' % type(skipna).__name__)
    return bool(skipna)


def cumulative_skipna(skipna, fname):
    """pandas' cumsum/cumprod skipna: None is True; any other value that
    isn't a bool is taken as NumPy's dtype argument, refused as pandas
    refuses it."""
    if skipna is None:
        return True
    if not isinstance(skipna, (bool, np.bool_)):
        raise ValueError("the 'dtype' parameter is not supported in the pandas implementation of %s()" % fname)
    return bool(skipna)


def numeric_scalars_column(vals):
    """A frame reduction's results, one numpy number per column, of
    different dtypes: a column of NumPy's promotion of them (uint64 with
    int64 float64, uint8 with int64 int64), as pandas types its result;
    None where they aren't all numpy numbers, or are of one dtype. A uint64
    result is outside the subset: refused."""
    if not vals or not all(isinstance(v, (np.integer, np.floating)) for v in vals):
        return None
    kinds = set(type(v) for v in vals)
    if len(kinds) < 2:
        return None
    d = str(np.result_type(*kinds))
    if d not in INTS and d not in FLOATS:
        raise _unsupported("a frame reduction whose result is %s" % d)
    return Column(d, np.array([v.item() for v in vals], dtype=d))


def moment_column(col, op, skipna, ddof=1, min_count=0):
    """Series.prod, std or var of one column, as pandas 3.1's nanops
    (nanprod, nanvar, nanstd; measured on the oracle):

    - prod: an integer or bool column's product in int64 (uint64 when
      unsigned), wrapping as NumPy's; a float column's in its own dtype, its
      missing values taken as 1 (with skipna=False, NaN); fewer values than
      min_count NaN (np.float32 or np.float64 for a float column, else a
      Python float);
    - var: the values in float64 (a float column's missing ones skipped, or
      with skipna=False making it NaN), their mean, the squared deviations
      summed over count - ddof (NaN when count <= ddof), back to a float
      column's dtype; std its root; no values a Python float NaN;
    - str: pandas' TypeError; datetime, category and object columns refused."""
    d = _numeric(col, op)
    v = col._pd_values
    floats = d in FLOATS
    mask = (v != v) if floats and skipna else None
    missing = int(_scalar(mask.sum())) if mask is not None else 0
    if op == "prod":
        if floats:
            if missing:
                v = v.copy()
                v[mask] = 1
            r = _scalar(v.prod())
            r = np.float32(r) if d == "float32" else np.float64(r)
        else:
            r = functools.reduce(operator.mul, (int(x) for x in v.tolist()), 1)
            r = _wrapped(r, d.startswith("uint"))
        if min_count > 0 and len(v) - missing < min_count:
            return np.float32("nan") if d == "float32" else np.float64("nan") if d == "float64" else float("nan")
        return r
    if not len(v):
        return float("nan")
    count = len(v) - missing
    if float(count) <= ddof:  # (pandas' count is a float: a ddof of None its TypeError)
        var = float("nan")
    else:
        work = v.astype("float64")
        if missing:
            work[mask] = 0.0
        with np.errstate(all="ignore"):
            avg = np.float64(_scalar(work.sum())) / np.float64(count)
        sqr = (avg - work) ** 2
        if missing:
            sqr[mask] = 0.0
        with np.errstate(all="ignore"):
            var = float(np.float64(_scalar(sqr.sum())) / np.float64(count - ddof))
    r = np.float32(var) if d == "float32" else np.float64(var)
    return np.sqrt(r) if op == "std" else r


def cumulative_column(col, op, skipna, name):
    """Series.cumsum or cumprod of one column (op "sum" or "prod"), as
    pandas 3.1 (measured on the oracle): an integer or bool column's in int64
    (an unsigned one's is uint64, not in the subset: refused); a float
    column's in its own dtype, its missing values left missing and skipped
    (with skipna=False, NaN from the first one on); a str column's cumprod
    pandas' TypeError (its cumsum, which concatenates, refused); others
    refused."""
    d = col.dtype
    if d is STR and op == "prod":
        raise TypeError("operation 'cumprod' not supported for dtype 'str'")
    f = np.cumsum if op == "sum" else np.cumprod
    v = col._pd_values
    if d in FLOATS:
        mask = v != v
        if skipna and bool(mask.any()):
            filled = v.copy()
            filled[mask] = 0 if op == "sum" else 1
            r = f(filled)
            r[mask] = np.nan
            return Column(d, r)
        return Column(d, f(v))
    if d == "bool" or (d in INTS and not d.startswith("uint")):
        return Column("int64", f(v.astype("int64")))
    raise _unsupported("%s of a %s column" % (name, d))


def arg_column(col, op, skipna):
    """Series.argmax or argmin (op "max" or "min") of one column, as pandas
    3.1's nanargmax: the position of the first largest (smallest) value,
    missing values skipped; pandas' ValueErrors for no values, for a missing
    value with skipna=False and for all missing; numbers, bools and str
    without missing values, others refused."""
    name = "arg" + op
    v = col._pd_values
    if not len(v):
        raise ValueError("attempt to get %s of an empty sequence" % name)
    d = col.dtype
    if d in FLOATS:
        mask = v != v
        if bool(mask.any()):
            if not skipna:
                raise ValueError("Encountered an NA value with skipna=False")
            if bool(mask.all()):
                raise ValueError("Encountered all NA values")
            # (as pandas: the first largest (smallest) of the values present, a missing one never winning a tie)
            keep = [i for i, m in enumerate(mask.tolist()) if not m]
            sub = v[np.array(keep, dtype=np.int64)]
            return np.int64(keep[int(_scalar(np.argmax(sub) if op == "max" else np.argmin(sub)))])
        return np.int64(int(_scalar(np.argmax(v) if op == "max" else np.argmin(v))))
    if d in INTS or d == "bool":
        return np.int64(int(_scalar(np.argmax(v) if op == "max" else np.argmin(v))))
    if d is STR and not bool(col.isna().any()):
        best = 0
        for i in range(1, len(v)):
            if (v[i] > v[best]) if op == "max" else (v[i] < v[best]):
                best = i
        return np.int64(best)
    raise _unsupported("Series.%s of a %s column" % (name, "str with missing values" if d is STR else d))


def round_column(col, decimals, frame=False):
    """Series.round of one column, as pandas 3.1: a float column rounded as
    NumPy rounds it (half to even), in its own dtype; an integer one too
    for negative decimals, else unchanged; bool and str unchanged; others
    refused (a frame's left as they are, as DataFrame.round leaves its
    non-numeric columns)."""
    d = col.dtype
    v = col._pd_values
    if d in FLOATS or d in INTS:
        # (pandas rounds the values with NumPy's round, which takes decimals as an index: 1.5 its TypeError; an integer
        # column with decimals >= 0 comes back unchanged)
        decimals = operator.index(decimals)
        return Column(d, np.round(v, decimals) if d in FLOATS or decimals < 0 else v.copy())
    if d in INTS or d == "bool" or d is STR or frame:
        return col.copy()
    raise _unsupported("Series.round of a %s column" % d)
