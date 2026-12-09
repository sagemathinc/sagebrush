"""pd.qcut: quantile bins, as pandas 3.1 makes them.

The steps are pandas':
- the quantiles: q+1 evenly spaced in [0, 1] for an int q (each rounded up
  to the next float where q times it isn't the integer it stands for), or
  the list given (each in [0, 1]);
- the bin edges: numpy's linear quantiles of the values present (NaN
  dropped; all NaN when none are);
- the bins: repeated edges raise pandas' ValueError, or with
  duplicates='drop' are dropped (in order of first appearance); each value
  falls in the bin whose right edge is the first edge >= it, the lowest
  edge included in the first bin; values outside the edges, and missing
  values, are missing;
- the labels: by default Intervals between the edges, rounded to the
  fewest digits from precision (the 'precision' digits after a number's
  leading zeros) that keep them distinct, the first left edge lowered by
  10**-precision; or the labels given (unique, one fewer than the edges);
  or with labels=False the bins' numbers (float64 when one is missing);
- the result: an ordered Categorical (a Series of it, with the input's
  index and name, for a Series), and with retbins=True the edges, a float64
  array.

The values must be numbers or bools (a str or object input raises pandas'
TypeError, a category or datetime one is refused), in a list, tuple, 1-D
array, Index or Series.
"""

import math

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import STR

__all__ = ["qcut"]


def _refuse(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _is_integer(v):
    return isinstance(v, (int, np.integer)) and not isinstance(v, (bool, np.bool_))


def _is_list_like(v):
    from ._pd_index import Index
    from ._pd_series import Series
    from ._pd_category import Categorical
    return isinstance(v, (list, tuple, set, frozenset, range, dict, np.ndarray, Index, Series, Categorical))


# (_values' result for a str column holding no strings)
_NO_STRINGS = object()


def _check_ragged(items):
    """Raise numpy's inhomogeneous-shape ValueError if the nested list
    items is ragged, as numpy's array of it finds its shape: a list, tuple
    or range is a dimension of its length, an array its shape, an empty
    sequence or anything else ends the nesting; the dimensions are the
    deepest all elements agree on."""
    from ._pd_index import Index
    from ._pd_series import Series
    from ._pd_category import Categorical
    shape = []
    state = {"max": 64, "ends": False, "ragged": False}

    def update(depth, dims, sequence):
        ragged = False
        n = len(dims)
        if depth + n > state["max"]:
            ragged = True
            n = state["max"] - depth
        elif not sequence and state["max"] != depth + n:
            state["max"] = depth + n
            ragged = state["ends"]
        for i in range(n):
            if depth + i >= len(shape):
                shape.append(dims[i])
            elif shape[depth + i] != dims[i]:
                state["max"] = depth + i
                ragged = True
                break
        if not sequence:
            state["ends"] = True
        if ragged:
            state["ragged"] = True
        return ragged

    seen = set()

    def walk(v, depth):
        if isinstance(v, (list, tuple, range)):
            try:
                n = len(v)
            except OverflowError:
                # (numpy takes a range too long for a length as a scalar)
                n = None
        if isinstance(v, np.ndarray):
            update(depth, tuple(int(d) for d in v.shape), False)
        elif isinstance(v, (Series, Index, Categorical)):
            update(depth, (len(v),), False)
        elif isinstance(v, (list, tuple, range)) and n is not None:
            if not n:
                # (an empty sequence is the last dimension, as an empty array)
                update(depth, (0,), False)
                return
            if (id(v), depth) in seen:
                # (the same sequence at the same depth finds nothing new: a list holding itself, or shared twice, ends)
                return
            seen.add((id(v), depth))
            if update(depth, (n,), True):
                return
            for e in v:
                walk(e, depth + 1)
        else:
            update(depth, (), False)

    walk(items, 0)
    if state["ragged"]:
        raise ValueError(
            "setting an array element with a sequence. The requested array has an inhomogeneous shape "
            "after %d dimensions. The detected shape was %r + inhomogeneous part."
            % (state["max"], tuple(shape[:state["max"]])))


def _values(x):
    """x's values as a numeric 1-D numpy array (int64 or float64), as
    pandas' Index of x holds them."""
    from ._pd_index import Index
    from ._pd_series import Series
    from ._pd_category import CatColumn, Categorical
    from ._pd_datetime import DT
    if isinstance(x, Series):
        col = x._pd_col
    elif isinstance(x, Index):
        col = x._pd_column()
    elif isinstance(x, Categorical):
        col = x._pd_col
    elif isinstance(x, np.ndarray):
        if x.ndim != 1:
            raise ValueError("Input array must be 1 dimensional")
        col = None
        arr = x
    else:
        if not _is_list_like(x) or isinstance(x, (set, frozenset, dict)):
            # (numpy makes a 0-d array of a scalar, a set or a dict)
            raise ValueError("Input array must be 1 dimensional")
        items = list(x)
        if any(isinstance(v, (list, tuple, np.ndarray)) for v in items):
            _check_ragged(items)
            raise ValueError("Input array must be 1 dimensional")
        if not items:
            return np.array([], dtype=np.float64)
        if any(v is None for v in items):
            # (numpy makes an object array of them, whose quantiles pandas computes or fails on by the values' types)
            raise _refuse("qcut of a list or tuple holding None (use NaN)")
        col = Index(items)._pd_column()
    if col is not None:
        if isinstance(col, CatColumn):
            raise _refuse("qcut of a category column")
        if col.dtype is DT:
            raise _refuse("qcut of a datetime64 column")
        if col.dtype is STR or (col.dtype == "object" and any(isinstance(v, str) for v in col.tolist())):
            if col.dtype is STR and not any(isinstance(v, str) for v in col.tolist()):
                return _NO_STRINGS
            return None
        if col.dtype == "object":
            raise _refuse("qcut of an object column")
        if col.dtype not in ("int64", "float64", "bool"):
            raise _refuse("qcut of %s values" % col.dtype)
        arr = col._pd_values
    kind = arr.dtype.kind
    if kind == "U":
        return None
    if kind == "b":
        return arr.astype(np.int64)
    if str(arr.dtype) not in ("int64", "float64"):
        raise _refuse("qcut of %s values" % arr.dtype)
    return arr.copy()


def _quantiles(q):
    if _is_integer(q):
        if q < 1:
            raise ValueError("`q` should be a positive integer.")
        q = int(q)
        qs = np.linspace(0, 1, q + 1)
        # (rounded up rather than to nearest where k/q isn't exact in binary, as pandas does)
        return np.where(q * qs != np.arange(q + 1), np.nextafter(qs, 1), qs)
    if not _is_list_like(q) or isinstance(q, dict):
        if isinstance(q, dict):
            raise TypeError("'>=' not supported between instances of 'dict' and 'int'")
        raise ValueError("`q` should be a positive integer or list-like of quantiles.")
    from ._pd_index import Index
    from ._pd_series import Series
    vals = q.tolist() if isinstance(q, (np.ndarray, Index, Series)) else list(q)
    for v in vals:
        if not (0 <= v <= 1):
            raise ValueError("percentiles should all be in the interval [0, 1]")
    return np.array([float(v) for v in vals], dtype=np.float64)


def _unique(values):
    """The distinct values in order of first appearance, NaN once (pandas'
    algos.unique)."""
    out = []
    seen = set()
    nan = False
    for v in values:
        if v != v:
            if not nan:
                nan = True
                out.append(v)
        elif v not in seen:
            seen.add(v)
            out.append(v)
    return out


def _round_frac(x, precision):
    """x rounded to precision digits after its leading zeros when it is
    below 1 in size, else to precision decimals (pandas' _round_frac)."""
    if not math.isfinite(x) or x == 0:
        return x
    frac, whole = math.modf(x)
    if whole == 0:
        digits = -int(np.floor(np.log10(abs(frac)))) - 1 + precision
    else:
        digits = precision
    return np.around(np.float64(x), digits)


def _infer_precision(base, bins):
    for precision in range(base, 20):
        if len(_unique([_round_frac(b, precision) for b in bins])) == len(bins):
            return precision
    return base


def _format_labels(bins, precision):
    from ._pd_interval import IntervalIndex
    precision = _infer_precision(precision, bins)
    breaks = [_round_frac(b, precision) for b in bins]
    if breaks:
        # (right-closed bins including the lowest value: the first edge lowered)
        breaks[0] = breaks[0] - 10 ** (-precision)
    return IntervalIndex._pd_from_breaks(breaks, closed="right")


def _bins_repr(bins):
    from ._pd_index import Index
    return repr(Index(np.array(bins, dtype=np.float64)))


def qcut(x, q, labels=None, retbins=False, precision=3, duplicates="raise"):
    """Quantile-based discretization: x's values into bins of (about) equal
    counts, as pandas 3.1's qcut."""
    from ._pd_index import Index
    from ._pd_series import Series
    from ._pd_category import Categorical, CategoricalDtype, CatColumn, _codes_dtype
    values = _values(x)
    qs = _quantiles(q)
    if values is None:
        raise TypeError("unsupported operand type(s) for -: 'str' and 'str'")
    if values is _NO_STRINGS:
        # (pandas' quantiles of it are NaN, a StringArray it can't build; with no quantiles an empty float64 array, whose dtype it names)
        raise ValueError("StringArray requires a sequence of strings or pandas.NA"
                         + (". Got 'float64' dtype instead." if not len(qs) else ""))
    missing = values != values if values.dtype.kind == "f" else np.zeros(len(values), dtype=bool)
    present = values[~missing]
    if len(present):
        edges = np.quantile(present, qs)
    else:
        edges = np.full(len(qs), np.nan)
    bins = [float(v) for v in edges.tolist()]

    if duplicates not in ("raise", "drop"):
        raise ValueError("invalid value for 'duplicates' parameter, valid options are: raise, drop")
    unique = _unique(bins)
    if len(unique) < len(bins) and len(bins) != 2:
        if duplicates == "raise":
            raise ValueError("Bin edges must be unique: %s.\nYou can drop duplicate edges by setting the 'duplicates' kwarg"
                             % _bins_repr(bins))
        bins = unique
    edge_arr = np.array(bins, dtype=np.float64)
    # (right-closed bins: a value equal to an edge falls in the bin that edge closes)
    ids = np.searchsorted(edge_arr, values, side="left").astype(np.int64)
    if len(bins):
        ids[values == edge_arr[0]] = 1
    na = missing | (ids == len(bins)) | (ids == 0)

    if labels is not False:
        if not (labels is None or _is_list_like(labels)):
            raise ValueError("Bin labels must either be False, None or passed in as a list-like argument")
        if labels is None:
            cats = _format_labels(bins, precision)
            source_codes = None
        else:
            items = labels.tolist() if isinstance(labels, (np.ndarray, Index, Series, Categorical)) else list(labels)
            if len(set(items)) != len(items):
                raise ValueError("labels must be unique if ordered=True; pass ordered=False for duplicate labels")
            if len(items) != len(bins) - 1:
                raise ValueError("Bin labels must be one fewer than the number of bin edges")
            if isinstance(labels, Categorical):
                # (a Categorical's values are taken: its own categories stay)
                cats = labels.categories
                source_codes = labels.codes.astype(np.int64)
                dtype = labels.dtype
            else:
                cats = labels.copy() if isinstance(labels, Index) else Index(labels.copy() if isinstance(labels, np.ndarray) else items)
                source_codes = None
        if source_codes is None:
            dtype = CategoricalDtype(cats, ordered=True)
        pos = np.where(na, 0, ids - 1)
        if source_codes is not None:
            pos = source_codes[pos] if len(pos) else pos
        codes = np.where(na, -1, pos).astype(_codes_dtype(len(cats)))
        result = Categorical._pd_from_column(CatColumn(dtype, codes))
    else:
        result = ids - 1
        if na.any():
            result = result.astype(np.float64)
            result[na] = np.nan

    if isinstance(x, Series):
        if isinstance(result, Categorical):
            result = Series._pd_new(result._pd_col, x._pd_index.copy(), x._pd_name)
        else:
            result = Series._pd_new(Column(str(result.dtype), result), x._pd_index.copy(), x._pd_name)
    if not retbins:
        return result
    return result, edge_arr
