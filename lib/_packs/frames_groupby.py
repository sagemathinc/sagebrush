"""Groups of rows by equal keys, and values per group, over the kernels of engine/algo-frames-groupby.

    ids, first = numbers([a, b])           the group of each row (-1: none), and the first row of each group
    starts, order = rows(ids, G)           group g has the rows order[starts[g]:starts[g + 1]], ascending
    x, ok = aggregate(ids, G, v, "mean")   one value per group; ok is False where it is missing
    x, ok = running(ids, G, v, "cumsum")   one value per row
    quantiles, mode, covariance, correlation

Used by MATLAB's findgroups and accumarray (lib/_matlab_everyday.py, lib/_matlab_poly.py).

A NaN, and a cell whose flag in `valid` is False, is missing: left out, or with skipna=False the group's result is
missing.  Missing floats come back as NaN, missing integers as 0 and missing bools as False.  Integers stay exact: a
sum, product or difference outside int64 is an OverflowError, where NumPy and pandas wrap around.  Float sums are
compensated (Neumaier), so their last bits can differ from pandas', which uses Kahan's method.
"""

from operator import index

import numpy as np
import _algos

_AREA = "frames"
# (the numbers of `aggregate` and of RUNNING in engine/algos-frames/src/groupby.rs)
_AGGREGATES = {name: k for k, name in enumerate((
    "size", "count", "sum", "prod", "mean", "var", "std", "skew", "min", "max", "idxmin", "idxmax", "nth", "nth_row",
    "any", "all", "median", "nunique", "first", "last"))}
# (those whose results are integers whatever the values are, and floats: the others keep the values' type)
_INTEGERS = {"size", "count", "idxmin", "idxmax", "nunique"}
_FLOATS = {"mean", "var", "std", "skew", "median"}
_RUNNING = {"cumcount": 0, "cumsum": 1, "cumprod": 2, "cummin": 3, "cummax": 4, "zscore": 5, "shift": 6, "diff": 7,
            "pct_change": 8}
_RANKS = {"average": 10, "min": 11, "max": 12, "dense": 13, "ordinal": 14}
# (the bounds of an int32 group number)
_MAX_ROWS = 2 ** 31 - 2


def _done(got):
    if type(got) is not int:
        return got
    if got == -10:
        raise ValueError("at least one key is needed")
    if got == -11:
        raise ValueError("more than 2147483646 rows or groups")
    if got == -12:
        raise ValueError("a probability must be in [0, 1]")
    if got == -13:
        raise OverflowError("an integer result is outside the range of int64")
    if got == -14:
        # (NumPy's words here for such an int64)
        raise NotImplementedError("int64 values beyond 2**53 are not supported yet")
    raise SystemError("the kernel's error %d" % got)


def _call(kernel, arrays, numbers):
    return _done(_algos.call(_AREA, kernel, arrays, numbers))


def _column(x, what):
    """A real column as float64, or a bool's uint8, C-contiguous; and its kind, "f", "i" or "b"."""
    x = np.asarray(x)
    if x.ndim != 1:
        raise ValueError("%s must be one-dimensional" % what)
    kind = x.dtype.kind
    if kind == "b":
        return np.ascontiguousarray(x.astype(np.uint8)), "b"
    if kind == "f" and x.dtype.itemsize <= 8:
        return np.ascontiguousarray(x.astype(np.float64)), "f"
    if kind == "i" or kind == "u" and (x.dtype.itemsize < 8 or not x.size or x.max() < 2 ** 63):
        # (an int64 is kept as a double: this loses nothing)
        return np.ascontiguousarray(x.astype(np.float64)), "i"
    raise TypeError("%s of dtype %s: floats up to 64 bits, integers within int64 and bools can be grouped" % (what, x.dtype))


def _back(x, ok, whole):
    return x.astype(bool) if x.dtype == np.uint8 else x.astype(np.int64) if whole else x, ok.astype(bool)


def _flags(valid, n):
    if valid is None:
        return None
    valid = np.asarray(valid, dtype=bool)
    if valid.shape != (n,):
        raise ValueError("valid must have a flag for each row")
    return np.ascontiguousarray(valid.astype(np.uint8))


def _ids(ids, groups):
    ids, groups = np.asarray(ids), index(groups)
    if ids.ndim != 1 or ids.dtype.kind not in "iu" and ids.size:
        raise TypeError("the group numbers must be a one-dimensional array of integers")
    if not 0 <= groups <= _MAX_ROWS:
        raise ValueError("the number of groups must be from 0 to 2147483646")
    if ids.size and not (ids.min() >= -1 and ids.max() < groups):
        raise ValueError("a group number must be from -1 to the number of groups less 1")
    return np.ascontiguousarray(ids.astype(np.int32).astype(np.uint32)), groups


def _grouped(ids, groups, values, valid):
    ids, groups = _ids(ids, groups)
    x, kind = _column(values, "values")
    if x.shape != ids.shape:
        raise ValueError("values must have a cell for each row")
    return ids, groups, x, _flags(valid, ids.size), kind


def _count(k, what):
    k = index(k)
    if not 0 <= k < 2 ** 32:
        raise ValueError("%s must be a nonnegative integer below 2^32" % what)
    return k


def numbers(keys, sort=True, dropna=True, valid=None):
    """The group of each row (int32, -1 for a row in none) and the first row of each group, for a list of key columns:
    rows are in one group when all their keys are equal.  The groups are in the order of their keys, the first key
    first, or with sort=False in that of their first rows.  A row with a missing key is in no group, or with
    dropna=False a missing key is a key of its own, after the others.  valid: None, or for each key None or flags."""
    # (a bool's and an integer's order and equality are its double's)
    keys = [_column(k, "a key")[0].astype(np.float64) for k in keys]
    if len({k.size for k in keys}) > 1:
        raise ValueError("the keys must have the same length")
    n, flags = keys[0].size if keys else 0, None
    if valid is not None and any(v is not None for v in valid):
        if len(valid) != len(keys):
            raise ValueError("valid must have an entry for each key")
        flags = np.concatenate([np.ones(n, np.uint8) if v is None else _flags(v, n) for v in valid])
    cells = None if not keys else keys[0] if len(keys) == 1 else np.concatenate(keys)
    ids, first = _call("group", (cells, flags), (n, len(keys), bool(sort), bool(dropna)))
    return ids.astype(np.int32), first


def rows(ids, groups):
    """Where the rows of each group start in the second result (and the end), and the rows, group by group."""
    ids, groups = _ids(ids, groups)
    return _call("rows", (ids,), (groups,))


def aggregate(ids, groups, values, how, param=None, valid=None, skipna=True, min_count=0):
    """One value per group and whether it is there.  how: a name of _AGGREGATES; param: ddof for "var" and "std" (1 by
    default), k for "nth" (the k-th valid cell, from the end if negative) and "nth_row" (the k-th row)."""
    ids, groups, x, flags, kind = _grouped(ids, groups, values, valid)
    if how not in _AGGREGATES:
        raise ValueError("no aggregate %r" % (how,))
    if how in ("var", "std"):
        param = _count(1 if param is None else param, "ddof")
    elif how in ("nth", "nth_row"):
        param = max(-2 ** 32, min(index(param), 2 ** 32))
    elif param is not None:
        raise TypeError("%r takes no parameter" % how)
    whole = how in _INTEGERS or kind != "f" and how not in _FLOATS
    return _back(*_call("aggregate", (ids, x, flags), (groups, _AGGREGATES[how], param or 0, not skipna,
                                                       _count(min_count, "min_count"), kind == "i")), whole)


def quantiles(ids, groups, values, probabilities, valid=None, skipna=True, min_count=0):
    """Quantiles by linear interpolation (NumPy's default method): a row for each probability, a column for each group."""
    ids, groups, x, flags, kind = _grouped(ids, groups, values, valid)
    p = np.ascontiguousarray(probabilities, dtype=np.float64)
    if p.ndim != 1:
        raise ValueError("the probabilities must be one-dimensional")
    return _call("quantiles", (ids, x, flags, p), (groups, not skipna, _count(min_count, "min_count"), kind == "i"))[0]


def mode(ids, groups, values, valid=None, skipna=True, min_count=0):
    """The most frequent value of each group (the smallest of them), whether it is there, and how often it occurs."""
    ids, groups, x, flags, kind = _grouped(ids, groups, values, valid)
    x, ok, count = _call("mode", (ids, x, flags), (groups, not skipna, _count(min_count, "min_count"), kind == "i"))
    return (*_back(x, ok, kind == "i"), count.astype(np.int64))


def _pair(ids, groups, x, y, correlation, ddof, valid, skipna, min_count):
    ids, groups, x, flags, kind = _grouped(ids, groups, x, valid[0])
    _, _, y, more, second = _grouped(ids.astype(np.int32), groups, y, valid[1])
    return _call("pairs", (ids, x, flags, y, more),
                 (groups, correlation, _count(ddof, "ddof"), not skipna, _count(min_count, "min_count"), kind == "i",
                  second == "i"))[0]


def covariance(ids, groups, x, y, ddof=1, valid=(None, None), skipna=True, min_count=0):
    """The covariance of two columns in each group, over the rows where both are there."""
    return _pair(ids, groups, x, y, False, ddof, valid, skipna, min_count)


def correlation(ids, groups, x, y, valid=(None, None), skipna=True, min_count=0):
    """Pearson's correlation of two columns in each group; NaN where one of them is constant."""
    return _pair(ids, groups, x, y, True, 0, valid, skipna, min_count)


def running(ids, groups, values, how, param=None, valid=None):
    """One value per row and whether it is there.  how: a name of _RUNNING; param: k for "shift", "diff" and
    "pct_change" (1 by default), ddof for "zscore" (1 by default).  "cumcount" takes None for the values."""
    if how not in _RUNNING:
        raise ValueError("no running function %r" % (how,))
    if how == "cumcount":
        ids, groups = _ids(ids, groups)
        return _back(*_call("running", (ids, None, None), (groups, 0, 0, False)), True)
    ids, groups, x, flags, kind = _grouped(ids, groups, values, valid)
    if how in ("shift", "diff", "pct_change"):
        param = max(-2 ** 32, min(index(1 if param is None else param), 2 ** 32))
    elif how == "zscore":
        param = _count(1 if param is None else param, "ddof")
    elif param is not None:
        raise TypeError("%r takes no parameter" % how)
    return _back(*_call("running", (ids, x, flags), (groups, _RUNNING[how], param or 0, kind == "i")),
                 kind != "f" and how not in ("zscore", "pct_change"))


def rank(ids, groups, values, method="average", descending=False, valid=None):
    """The rank of each cell in its group, from 1, and whether it has one.  method: a name of _RANKS."""
    ids, groups, x, flags, kind = _grouped(ids, groups, values, valid)
    if method not in _RANKS:
        raise ValueError("no method %r of ranking" % (method,))
    return _back(*_call("running", (ids, x, flags), (groups, _RANKS[method], bool(descending), kind == "i")),
                 method != "average")
