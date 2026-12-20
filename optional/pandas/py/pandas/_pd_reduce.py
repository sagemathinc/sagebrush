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

__all__ = ["sequential_sum", "check_args", "reduce_column", "truth_column", "compare", "logical"]


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def check_args(name, axis, kwargs, min_count=0, axes=(None, 0, "index")):
    if kwargs:
        raise _unsupported("%s(%s=)" % (name, ", ".join(sorted(kwargs))))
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


def sequential_sum(col, op):
    """The sum (or mean) of a float column added one value after another
    in its own dtype, as NumPy reduces a column of a block whose rows are
    contiguous (pandas' block of a cast 2-D array or a transposed frame)
    rather than pairwise; a np.float32 or np.float64, as reduce_column."""
    v = col._pd_values
    s = _scalar(np.cumsum(v)[-1])
    if col.dtype == "float32":
        s = np.float32(s)
        return s if op == "sum" else s / np.float32(len(v))
    s = np.float64(s)
    return s if op == "sum" else s / np.float64(len(v))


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


def compare(col, right, op, array_name="ndarray"):
    """A bool Column: col <op> right (a scalar or a Column of the same
    length).  A missing value compares False (True for ne), as pandas."""
    from . import _pd_category as CT
    if isinstance(col, CT.CatColumn):
        return CT.compare(col, right, op)
    if isinstance(right, CT.CatColumn):
        right = right.decoded()
    f = _OPS[op]
    from ._pd_datetime import DT
    if col.dtype is DT:
        return _compare_times(col, right, op, f, array_name)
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


def _compare_times(col, right, op, f, array_name="ndarray"):
    # (a datetime64[us] column: microseconds compared, NaT on either side comparing False, True for ne; a
    # string is parsed as pandas parses it; another value is equal to none, and ordering by it raises)
    from ._pd_datetime import DT, NAT_INT, Timestamp, as_us, is_time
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
        if d is STR:
            try:
                r = np.array([NAT_INT if is_missing(x) else as_us(Timestamp(x)) for x in rv], dtype=np.int64)
            except ValueError:
                if op in ("eq", "ne"):
                    return Column("bool", np.full(n, op == "ne", dtype=bool))
                raise TypeError("Invalid comparison between dtype=datetime64[us] and StringArray") from None
        elif all(isinstance(x, str) or (is_missing(x) and type(x).__name__ != "NaTType") for x in rv):
            # (object values that are all strings (None or NaN missing; NaT makes them mixed, as pandas infers):
            # parsed when every one parses, else compared one by one)
            try:
                r = np.array([NAT_INT if is_missing(x) else as_us(Timestamp(x)) for x in rv], dtype=np.int64)
            except ValueError:
                r = None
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
        if isinstance(right, str):
            try:
                r = as_us(Timestamp(right))
            except ValueError:
                r = None
        elif is_time(right) and not (isinstance(right, _datetime.date) and not isinstance(right, _datetime.datetime)):
            r = as_us(right)
        if r is None:
            if op in ("eq", "ne"):
                return Column("bool", np.full(n, op == "ne", dtype=bool))
            raise TypeError("Invalid comparison between dtype=datetime64[us] and %s" % type(right).__name__)
        miss = v == NAT_INT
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
