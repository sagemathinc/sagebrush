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

The values must be numbers or bools (a str input raises pandas'
TypeError, a category or datetime one is refused), in a list, tuple, 1-D
array, Index or Series. An object column of bools and numbers (NaN for a
missing one) is taken as float64; its edges with retbins=True are then an
object Index, as pandas gives them (a list's are a float64 array).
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
    # (a 0-d ndarray is a scalar to pandas' is_list_like)
    if isinstance(v, np.ndarray):
        return v.ndim > 0
    return isinstance(v, (list, tuple, set, frozenset, range, dict, Index, Series, Categorical))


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


def _object_numbers(items, boxed):
    """An object column's bools and real numbers as float64 (None, complex
    numbers, ints past 2**53, and NaN other than in a list's refused; in
    another object column, numpy scalars other than int64, float64 and bool,
    and numpy bools with no number, which pandas computes on as their own
    type)."""
    if boxed:
        for v in items:
            if isinstance(v, (np.integer, np.floating)) and not isinstance(v, (np.int64, np.float64)):
                raise _refuse("qcut of an object column holding numpy %s values" % type(v).__name__)
        if any(isinstance(v, np.bool_) for v in items) and all(isinstance(v, (bool, np.bool_)) for v in items):
            if all(isinstance(v, np.bool_) for v in items):
                raise TypeError("numpy boolean subtract, the `-` operator, is not supported, use the bitwise_xor, "
                                "the `^` operator, or the logical_xor function instead.")
            raise _refuse("qcut of an object column of Python and numpy bools")
    for v in items:
        if boxed and v != v:
            # (pandas bins an object Series' values past a NaN as it doesn't a float64 one's)
            raise _refuse("qcut of an object column holding NaN")
        if not isinstance(v, (bool, int, float, np.bool_, np.integer, np.floating)):
            raise _refuse("qcut of an object column holding %s" % ("None" if v is None else type(v).__name__))
        if isinstance(v, (int, np.integer)) and abs(int(v)) > 2 ** 53:
            raise _refuse("qcut of an object column holding an int past 2**53")
    return np.array([float(v) for v in items], dtype=np.float64)


def _values(x):
    """x's values as a numeric 1-D numpy array (int64 or float64), as
    pandas' Index of x holds them, and whether they were an object column
    other than a list's (pandas' edges are then an object Index)."""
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
            return np.array([], dtype=np.float64), False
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
                return _NO_STRINGS, False
            return None, False
        if col.dtype == "object":
            # (numpy's array of a list of bools and numbers is numeric: only another object column is boxed)
            # (an empty one's edges are float64, as a list's)
            boxed = not isinstance(x, (list, tuple)) and len(col) > 0
            return _object_numbers(col.tolist(), boxed), boxed
        if col.dtype not in ("int64", "float64", "bool"):
            raise _refuse("qcut of %s values" % col.dtype)
        arr = col._pd_values
    kind = arr.dtype.kind
    if kind == "U":
        return None, False
    if kind == "O":
        return _object_numbers(arr.tolist(), len(arr) > 0), len(arr) > 0
    if kind == "b":
        return arr.astype(np.int64), False
    if str(arr.dtype) not in ("int64", "float64"):
        raise _refuse("qcut of %s values" % arr.dtype)
    return arr.copy(), False


def _quantiles(q):
    if _is_integer(q):
        if q < 1:
            raise ValueError("`q` should be a positive integer.")
        q = int(q)
        qs = np.linspace(0, 1, q + 1)
        # (rounded up rather than to nearest where k/q isn't exact in binary, as pandas does)
        return np.where(q * qs != np.arange(q + 1), np.nextafter(qs, 1), qs)
    if isinstance(q, (set, frozenset, dict)):
        # (pandas compares numpy's 0-d object array of it with 0)
        raise TypeError("'>=' not supported between instances of '%s' and 'int'" % type(q).__name__)
    if not _is_list_like(q) or (isinstance(q, np.ndarray) and q.ndim == 0):
        raise ValueError("`q` should be a positive integer or list-like of quantiles.")
    from ._pd_index import Index
    from ._pd_series import Series
    if isinstance(q, (Index, Series)):
        # (an Index's or Series' quantiles are compared as its values: a str is Python's)
        vals = q.tolist()
        for v in vals:
            if not (0 <= v <= 1):
                raise ValueError("percentiles should all be in the interval [0, 1]")
        return np.array([float(v) for v in vals], dtype=np.float64)
    # (pandas checks numpy's array of the quantiles: a list's numbers and strs are numpy's)
    items = None if isinstance(q, np.ndarray) else list(q)
    if items is not None:
        # (a complex64's parts are float32s, as numpy rounds them)
        items = [np.complex128(complex(np.float32(v.real), np.float32(v.imag))) if isinstance(v, np.complex64) else v
                 for v in items]
    arr = q if items is None else np.asarray(items)
    # (numpy orders a complex array's values; an object array's are compared as Python's)
    cplx = arr.dtype.kind == "c"
    if arr.ndim == 1 and arr.size and arr.dtype.kind == "U":
        raise TypeError("'<=' not supported between instances of 'int' and 'numpy.str_'")
    # (a 2-D array's rows are compared: numpy's error for the truth value of one of other than one element)
    for v in arr:
        if isinstance(v, np.ndarray):
            if v.size == 0:
                raise ValueError("The truth value of an empty array is ambiguous. "
                                 "Use `array.size > 0` to check that an array is not empty.")
            if v.size > 1:
                raise ValueError("The truth value of an array with more than one element is ambiguous. "
                                 "Use a.any() or a.all()")
            v = v.reshape(-1)[0]
            if not cplx and arr.dtype.kind == "O":
                # (numpy compares an object row's value the other way round: v >= 0)
                if not (v >= 0 and v <= 1):
                    raise ValueError("percentiles should all be in the interval [0, 1]")
                continue
        if not (_le(0, v, cplx) and _le(v, 1, cplx)):
            raise ValueError("percentiles should all be in the interval [0, 1]")
    if arr.ndim != 1:
        raise ValueError("Index data must be 1-dimensional")
    if cplx:
        # (then each is float() of it: a numpy complex gives its real part, a Python one fails)
        if items is not None and any(isinstance(v, complex) and not isinstance(v, np.complexfloating) for v in items):
            raise TypeError("float() argument must be a string or a real number, not 'complex'")
        return np.array(arr.real, dtype=np.float64)
    return np.array([float(v) for v in arr.tolist()], dtype=np.float64)


def _le(a, b, cplx):
    """a <= b, the values of a complex array (cplx) ordered as numpy orders
    them: by real part, then imaginary part (a NaN part compares false)."""
    if cplx:
        a, b = complex(a), complex(b)
        return a.real < b.real or (a.real == b.real and a.imag <= b.imag)
    return a <= b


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
    """The default labels, and None; or when two of them are the same (edges
    rounded to inf or NaN, past float64's range), pandas' categories of the
    labels, the distinct ones present in order, and each label's code in them
    (-1 for a missing one)."""
    from ._pd_interval import IntervalIndex
    precision = _infer_precision(precision, bins)
    breaks = [_round_frac(b, precision) for b in bins]
    if breaks:
        # (right-closed bins including the lowest value: the first edge lowered)
        breaks[0] = breaks[0] - 10 ** (-precision)
    labels = IntervalIndex._pd_from_breaks(breaks, closed="right")
    # (the labels as a set holds them: a missing label once)
    keys = [None if left != left else (left, right) for left, right in labels._pd_ends()]
    if len(set(keys)) == len(keys):
        return labels, None
    first = {}
    for k, v in zip(keys, labels.tolist()):
        if k is not None:
            first.setdefault(k, v)
    present = sorted(first)
    cats = IntervalIndex._pd_new([first[k] for k in present], "right")
    where = {k: i for i, k in enumerate(present)}
    return cats, np.array([-1 if k is None else where[k] for k in keys], dtype=np.int64)


def _bins_repr(bins, boxed):
    from ._pd_index import Index
    if boxed:
        return repr(Index(Column("object", list(bins))))
    return repr(Index(np.array(bins, dtype=np.float64)))


def qcut(x, q, labels=None, retbins=False, precision=3, duplicates="raise"):
    """Quantile-based discretization: x's values into bins of (about) equal
    counts, as pandas 3.1's qcut."""
    from ._pd_index import Index
    from ._pd_series import Series
    from ._pd_category import Categorical, CategoricalDtype, CatColumn, _codes_dtype
    values, boxed = _values(x)
    qs = _quantiles(q)
    if values is _NO_STRINGS:
        # (before duplicates= and the number of quantiles, as pandas 3.1)
        # (pandas' quantiles of it are NaN, a StringArray it can't build; with no quantiles an empty float64 array, whose dtype it names)
        raise ValueError("StringArray requires a sequence of strings or pandas.NA"
                         + (". Got 'float64' dtype instead." if not len(qs) else ""))
    if not len(qs):
        # (no quantiles, of anything but a str column without strings: pandas 3.1 checks duplicates=, then reads
        # the first bin edge of none, before looking at x or the labels)
        if duplicates not in ("raise", "drop"):
            raise ValueError("invalid value for 'duplicates' parameter, valid options are: raise, drop")
        raise IndexError("index 0 is out of bounds for axis 0 with size 0")
    if values is None:
        if len(qs):
            raise TypeError("unsupported operand type(s) for -: 'str' and 'str'")
        bins = []
    else:
        missing = values != values if values.dtype.kind == "f" else np.zeros(len(values), dtype=bool)
        present = values[~missing]
        if len(present):
            edges = np.quantile(present, qs)
        else:
            edges = np.full(len(qs), np.nan)
        bins = [float(v) for v in edges.tolist()]

    if duplicates not in ("raise", "drop"):
        raise ValueError("invalid value for 'duplicates' parameter, valid options are: raise, drop")
    if not bins:
        # (no quantiles: pandas takes the first edge)
        raise IndexError("index 0 is out of bounds for axis 0 with size 0")
    unique = _unique(bins)
    if len(unique) < len(bins) and len(bins) != 2:
        if duplicates == "raise":
            raise ValueError("Bin edges must be unique: %s.\nYou can drop duplicate edges by setting the 'duplicates' kwarg"
                             % _bins_repr(bins, boxed))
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
        dtype = None
        if labels is None:
            cats, source_codes = _format_labels(bins, precision)
        else:
            if isinstance(labels, np.ndarray) and labels.ndim > 1 and len(labels):
                # (pandas puts the rows, ndarrays, in a set)
                raise TypeError("cannot use 'numpy.ndarray' as a set element (unhashable type: 'numpy.ndarray')")
            # (labels_boxed, not boxed: boxed is x's, and says how retbins returns the edges)
            labels_boxed = isinstance(labels, (np.ndarray, Index, Series, Categorical))
            items = labels.tolist() if labels_boxed else list(labels)
            # (pandas puts the labels in a set: a float array's NaNs are new float objects each, so distinct,
            # and reach the categories' null check below; a list's or object array's items are hashed as
            # they are, so [np.nan, np.nan], one object twice, is a duplicate)
            objs = isinstance(labels, np.ndarray) and labels.dtype == object
            keyed = [v for v in items if not (type(v) is float and math.isnan(v))] if labels_boxed and not objs else items
            if len(set(keyed)) != len(keyed):
                raise ValueError("labels must be unique if ordered=True; pass ordered=False for duplicate labels")
            if len(items) != len(bins) - 1:
                raise ValueError("Bin labels must be one fewer than the number of bin edges")
            if isinstance(labels, Categorical):
                # (a Categorical's values are taken: its own categories stay)
                cats = labels.categories
                source_codes = labels.codes.astype(np.int64)
                dtype = labels.dtype
            else:
                cats = labels.copy() if isinstance(labels, Index) else Index(labels.copy() if isinstance(labels, np.ndarray) and not objs else items)
                source_codes = None
                if objs:
                    # (pandas looks an object array's items up in the categories inferred from them: one
                    # the inference changed, 2**53 + 1 to a float, isn't found, and its bin is missing)
                    found = cats.tolist()
                    source_codes = np.array([i if found[i] == v else -1 for i, v in enumerate(items)], dtype=np.int64)
                    dtype = CategoricalDtype(cats, ordered=True)
        if dtype is None:
            dtype = CategoricalDtype(cats, ordered=True)
        pos = np.where(na, 0, ids - 1)
        # (no labels only when duplicates='drop' left no bins: then every value is missing, and its placeholder 0
        # has no code to take)
        if source_codes is not None and len(source_codes):
            pos = source_codes[pos]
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
    if boxed:
        return result, Index(Column("object", list(bins)))
    return result, edge_arr
