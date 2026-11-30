"""Resolving keys to positions for [], .loc and .iloc (plan-pandas-m1-r1
§0), with pandas 3.1.0's rules as measured on the oracle:

- [] on a Series: a scalar is a label (never a position, pandas 3); a slice
  of ints is positional, unless the index is float64; a bool list, array or
  Series is a mask; a list is labels.
- .loc: labels, label slices including both ends, masks.
- .iloc: positions, slices, masks, with IndexError out of bounds.

Each resolver returns (positions, scalar): a list of ints, and whether the
key selected one item (so the result drops that axis).
"""

import bisect
import warnings

import numpy as np

from ._pd_dtypes import is_missing

__all__ = ["is_list_like", "is_bool_key", "iloc_positions", "loc_positions", "getitem_slice_positions"]


class Run(list):
    """A slice's positions: a list, which also keeps the range they came
    from (a RangeIndex slices itself by it, as pandas' _getitem_slice)."""

    __slots__ = ("_pd_range",)

    def __init__(self, r):
        list.__init__(self, r)
        self._pd_range = r


def apply_if_callable(key, obj):
    """pandas' com.apply_if_callable: a callable key is called with the
    object first."""
    return key(obj) if callable(key) else key


def _ns():
    from ._pd_index import Index
    from ._pd_series import Series
    return Index, Series


def is_list_like(key):
    Index, Series = _ns()
    return isinstance(key, (list, np.ndarray, Index, Series, range))


_NA_MASK = "Cannot mask with non-boolean array containing NA / NaN values"


def is_na_mask(vals):
    """Whether values (an object key's, or a list's) are bools and missing
    values with at least one missing: pandas' is_bool_indexer refuses such
    a mask (lib.is_bool_array with skipna)."""
    return bool(vals) and all(isinstance(k, (bool, np.bool_)) or is_missing(k) for k in vals) and \
        any(is_missing(k) for k in vals)


def refuse_bool_label(label):
    """A Python bool that isn't a label of the axis it sets: pandas'
    KeyError rather than a new label (a numpy bool is one)."""
    if type(label) is bool:
        raise KeyError("cannot use a single bool to index into setitem")


def _na_mask_key(key):
    # (a list, or an object Series, Index or 1-D array, of bools and missing values with one missing at least; a list
    # with a bool or None, which numpy makes an object array)
    Index, Series = _ns()
    if isinstance(key, list):
        return is_na_mask(key) and any(k is None or isinstance(k, (bool, np.bool_)) for k in key)
    if isinstance(key, Series):
        return key._pd_col.dtype == "object" and is_na_mask(key._pd_col.tolist())
    if isinstance(key, Index):
        return key._pd_column().dtype == "object" and is_na_mask(key.tolist())
    if isinstance(key, np.ndarray):
        return str(key.dtype) == "object" and key.ndim == 1 and is_na_mask(key.tolist())
    return False


def _object_mask(vals):
    # (an object key of bools only is a mask, pandas' is_bool_indexer; of bools and missing values its ValueError)
    if all(isinstance(k, (bool, np.bool_)) for k in vals):
        return [bool(k) for k in vals]
    if is_na_mask(vals):
        raise ValueError(_NA_MASK)
    return None


def _bool_values(key):
    """The mask's values as a list of bool, or None if key isn't a mask."""
    Index, Series = _ns()
    if isinstance(key, Series):
        d = key._pd_col.dtype
        if d == "bool":
            return key._pd_col.tolist()
        if d == "object" and len(key):
            return _object_mask(key._pd_col.tolist())
        return None
    if isinstance(key, np.ndarray):
        if str(key.dtype) == "bool":
            return key.tolist()
        if str(key.dtype) == "object" and key.ndim == 1 and len(key):
            return _object_mask(key.tolist())
        return None
    if isinstance(key, Index):
        # (a bool Index is a mask, as pandas takes it, even against bool labels; so is an object one of bools only)
        d = key._pd_column().dtype
        if d == "bool":
            return key.tolist()
        if d == "object" and len(key):
            return _object_mask(key.tolist())
        return None
    if isinstance(key, list) and key and all(isinstance(k, (bool, np.bool_)) for k in key):
        return [bool(k) for k in key]
    return None


def is_bool_key(key):
    return _bool_values(key) is not None


def has_negative(key):
    """Whether key is a list-like of integer positions with a negative one:
    pandas' take is a view only for positions 0, 1, ..., n - 1 as given
    (is_range_indexer), so [-3, -2, -1] is a copy, as a tuple (take's), and
    as positions take casts to integers first ((-3., -2., -1.), ("-3", ...))."""
    if not (is_list_like(key) or isinstance(key, tuple)) or is_bool_key(key) or isinstance(key, (dict, set)):
        return False
    try:
        vals = list(key)
    except TypeError:
        return False
    return any(not isinstance(v, (bool, np.bool_)) and _cast_negative(v) for v in vals)


def _cast_negative(v):
    # (whether v is negative as numpy casts it to an integer position: a float truncated, a string of an integer read)
    if isinstance(v, (int, np.integer)):
        return v < 0
    if isinstance(v, (float, np.floating, str)):
        try:
            return int(v) < 0
        except (ValueError, OverflowError):
            return False
    return False


def mask_positions(key, n, index=None, what="Item", frame_key=False):
    """The positions a bool mask selects; a Series mask with other labels is
    aligned on index first (pandas' check_bool_indexer: IndexingError where
    one of index's labels isn't among the mask's; df[mask] warns)."""
    Index, Series = _ns()
    if isinstance(key, Series) and index is not None and not key.index.equals(index):
        if not key.index.is_unique:
            raise NotImplementedError("pandas: a boolean Series indexer with a different, repeated index is not in "
                                      "Sagebrush's pandas 0.x subset")
        if frame_key:
            warnings.warn("Boolean Series key will be reindexed to match DataFrame index.", UserWarning, stacklevel=3)
        from ._pd_align import get_indexer
        hits = get_indexer(key.index, index)
        if any(h == -1 for h in hits):
            from .errors import IndexingError
            raise IndexingError("Unalignable boolean Series provided as indexer (index of the boolean Series and of "
                                "the indexed object do not match).")
        vals = key._pd_col.tolist()
        return [i for i, h in enumerate(hits) if vals[h]]
    vals = _bool_values(key)
    if len(vals) != n:
        if isinstance(key, Series) or what == "Item":
            raise ValueError("Item wrong length %d instead of %d." % (len(vals), n))
        raise IndexError("Boolean index has wrong length: %d instead of %d" % (len(vals), n))
    return [i for i, b in enumerate(vals) if b]


def refuse_categorical_key(key):
    # (pandas labels the result with a CategoricalIndex)
    from ._pd_category import Categorical, refuse
    if isinstance(key, Categorical):
        raise refuse("indexing with a Categorical")


def _is_int(k):
    return isinstance(k, (int, np.integer)) and not isinstance(k, (bool, np.bool_))


def _integer_labels(index):
    # (pandas' inferred_type "integer": int labels, none of them bool)
    d = index._pd_column().dtype
    if d in ("int64", "int8", "int16", "int32", "uint8", "uint16", "uint32"):
        return True
    vals = index.tolist()
    return d == "object" and bool(vals) and all(_is_int(v) for v in vals)


def _float_positions_error(key):
    # (setting goes through numpy, which takes only integer positions: pandas' IndexError for floats, strings and
    # object-dtype keys, where reading converts them)
    Index, Series = _ns()
    if isinstance(key, np.ndarray) and key.dtype.kind == "f":
        raise IndexError("arrays used as indices must be of integer (or boolean) type")
    vals = key.tolist() if isinstance(key, (np.ndarray, Index, Series)) else list(key)
    if not vals:
        # (an empty Index or Series is an integer array to pandas' setting)
        return
    obj = (isinstance(key, Index) and key._pd_column().dtype == "object") or \
        (isinstance(key, Series) and key._pd_col.dtype == "object")
    if obj or any(not _is_int(k) and not isinstance(k, (bool, np.bool_)) for k in vals):
        raise IndexError("only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or "
                         "boolean arrays are valid indices")


def _iloc_bool_series(key, n, labels, setting):
    """.iloc with a bool Series, as pandas 3.1: setting takes its values by
    position (numpy's length check); selecting needs integer labels on the
    mask, which is then aligned on the axis' labels (pandas'
    check_bool_indexer), else pandas' ValueError."""
    vals = [bool(v) for v in key._pd_col.tolist()]
    if setting:
        if key._pd_col.dtype == "object":
            raise IndexError("only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or "
                             "boolean arrays are valid indices")
        if len(vals) != n:
            raise IndexError("boolean index did not match indexed array along axis 0; size of axis is %d but size of "
                             "corresponding boolean axis is %d" % (n, len(vals)))
        return [i for i, b in enumerate(vals) if b]
    if labels is None or not _integer_labels(key.index):
        raise ValueError("iLocation based boolean indexing cannot use an indexable as a mask")
    if not key.index.equals(labels):
        from .errors import IndexingError
        aligned = []
        for lab in labels.tolist():
            try:
                p = key.index._pd_positions(lab)
            except (KeyError, TypeError):
                p = None
            if p is None:
                raise IndexingError("Unalignable boolean Series provided as indexer (index of the boolean Series and "
                                    "of the indexed object do not match).")
            if isinstance(p, list):
                raise NotImplementedError("pandas: .iloc with a boolean Series of repeated labels is not in "
                                          "Sagebrush's pandas 0.x subset")
            aligned.append(vals[p])
        vals = aligned
    if len(vals) != n:
        raise IndexError("Boolean index has wrong length: %d instead of %d" % (len(vals), n))
    return [i for i, b in enumerate(vals) if b]


def _mask_2d(key, n):
    """A 2-D bool array as .loc and .iloc read it (and .loc sets): the row of
    each True coordinate, a row once per True, its length that of the first
    axis; None for any other key."""
    if not (isinstance(key, np.ndarray) and key.ndim == 2 and str(key.dtype) == "bool"):
        return None
    rows = key.tolist()
    if len(rows) != n:
        raise IndexError("Boolean index has wrong length: %d instead of %d" % (len(rows), n))
    return [i for i, r in enumerate(rows) for b in r if b]


def iloc_positions(key, n, axis=0, labels=None, setting=False):
    """Positions for .iloc[key] on an axis of length n (axis 1: a frame's
    columns, whose out-of-bounds message is numpy's); labels: the axis'
    labels, which a bool Series mask is aligned on when selecting; setting:
    the key is for setting values."""
    m2 = _mask_2d(key, n)
    if m2 is not None:
        return m2, False
    if isinstance(key, tuple):
        from .errors import IndexingError
        raise IndexingError("Too many indexers")
    refuse_categorical_key(key)
    if _na_mask_key(key):
        if not setting:
            # (bools and missing values, numpy's object array: pandas' .iloc takes it as a mask, and refuses it)
            raise ValueError(_NA_MASK)
        # (pandas sets through numpy, which takes an object array as no index)
        if isinstance(key, np.ndarray):
            raise IndexError("arrays used as indices must be of integer (or boolean) type")
        raise IndexError("only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or "
                         "boolean arrays are valid indices")
    if _is_int(key):
        k = int(key)
        if k < -n or k >= n:
            if axis == 1:
                raise IndexError("index %d is out of bounds for axis 0 with size %d" % (k, n))
            raise IndexError("single positional indexer is out-of-bounds")
        return [k % n if k < 0 else k], True
    if isinstance(key, slice):
        for part in (key.start, key.stop, key.step):
            if part is not None and not _is_int(part):
                raise TypeError("cannot do positional indexing on RangeIndex with these indexers [%s] of type %s"
                                % (part, type(part).__name__))
        return Run(range(*key.indices(n))), False
    if is_bool_key(key):
        Index, Series = _ns()
        if isinstance(key, Series):
            return _iloc_bool_series(key, n, labels, setting), False
        if setting and isinstance(key, Index) and key._pd_column().dtype == "object":
            # (pandas sets through numpy, which takes an object array of bools as no valid index)
            raise IndexError("only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or "
                             "boolean arrays are valid indices")
        if setting and isinstance(key, np.ndarray) and str(key.dtype) == "object":
            raise IndexError("arrays used as indices must be of integer (or boolean) type")
        return mask_positions(key, n, what="iloc"), False
    if is_list_like(key):
        Index, Series = _ns()
        if setting:
            _float_positions_error(key)
        vals = key.tolist() if isinstance(key, (np.ndarray, Index, Series)) else list(key)
        ints = _positions_of(vals)
        out = []
        for k in ints:
            if k is None or k < -n or k >= n:
                raise IndexError("positional indexers are out-of-bounds")
            out.append(k % n if k < 0 else k)
        return out, False
    raise TypeError("Cannot index by location index with a non-integer key")


def _positions_of(vals):
    """A list of positions as pandas' take casts it to intp: floats
    truncated toward 0 (NaN, infinities and floats past int64 with numpy's
    cast warning, then out of bounds: None), bools as 0 and 1, strings parsed
    as ints (all values then strings, numpy's str array)."""
    if any(isinstance(k, str) for k in vals):
        out = []
        for k in vals:
            t = k if isinstance(k, str) else str(k)
            try:
                out.append(int(t))
            except ValueError:
                raise ValueError("invalid literal for int() with base 10: np.str_(%r)" % (t,)) from None
        return out
    out = []
    bad = False
    for k in vals:
        if isinstance(k, (bool, np.bool_)) or _is_int(k):
            out.append(int(k))
        elif isinstance(k, (float, np.floating)):
            f = float(k)
            if f != f or f in (float("inf"), float("-inf")) or not -2.0 ** 63 <= f < 2.0 ** 63:
                bad = True
                out.append(None)
            else:
                out.append(int(f))
        else:
            raise IndexError(".iloc requires numeric indexers, got %r" % (vals,))
    if bad:
        warnings.warn("invalid value encountered in cast", RuntimeWarning, stacklevel=4)
    return out


def _key_index(key, labels):
    # (the key as pandas' message shows it: an Index as given, a Series' values with its name, else an Index of them)
    Index, Series = _ns()
    if isinstance(key, Index):
        return key
    if isinstance(key, Series):
        return Index(key._pd_col, name=key.name)
    return Index(list(labels), tupleize_cols=False)


def _label_list(index, labels, key=None, axis_name="index"):
    """The positions of a list of labels (pandas' get_indexer rules: no bool
    label matches a numeric index); KeyError for missing ones, with pandas'
    messages."""
    from ._pd_align import get_indexer
    Index, Series = _ns()
    if isinstance(key, Series) and key._pd_col.dtype == "object":
        # (an object Series key's labels stay object: its ints may match a bool index, an int64 Series' never)
        key = Index(key._pd_col)
    hits = get_indexer(index, key if isinstance(key, Index) else labels)
    out = []
    missing = []
    for k, p in enumerate(hits):
        if isinstance(p, list):
            out.extend(p)
        elif p == -1:
            missing.append(k)
        else:
            out.append(p)
    if missing:
        shown = _key_index(labels if key is None else key, labels)
        if len(missing) == len(hits):
            raise KeyError("None of [%r] are in the [%s]" % (shown, axis_name))
        conv = shown.tolist()
        not_found = []
        for k in missing:
            v = conv[k]
            if not any(v is w or v == w or (missing_value(v) and missing_value(w)) for w in not_found):
                not_found.append(v)
        raise KeyError("%r not in index" % (not_found,))
    return out


def _slice_bound(index, label, side):
    """The position of a label slice's start (side 'left') or its end + 1
    (side 'right')."""
    try:
        p = index._pd_positions(label)
    except KeyError:
        p = None
    if isinstance(p, list):
        if p != list(range(p[0], p[-1] + 1)):
            raise KeyError("Cannot get %s slice bound for non-unique label: %r" % (side, label))
        return p[0] if side == "left" else p[-1] + 1
    if p is not None:
        return p if side == "left" else p + 1
    # (a missing label: by sorted position on a monotonic index, increasing
    # or decreasing, else KeyError)
    vals = index.tolist()
    try:
        increasing = all(vals[i] <= vals[i + 1] for i in range(len(vals) - 1))
        decreasing = not increasing and all(vals[i] >= vals[i + 1] for i in range(len(vals) - 1))
    except TypeError:
        increasing = decreasing = False
    if not increasing and not decreasing:
        raise KeyError("Cannot get %s slice bound for non-monotonic index with a missing label %r. "
                       "Either sort the index or specify an existing label." % (side, label))
    try:
        if increasing:
            return bisect.bisect_left(vals, label) if side == "left" else bisect.bisect_right(vals, label)
        # (decreasing: the start is the first label below `label`, the end
        # is after the last label above it, as pandas' searchsorted on the
        # reversed index gives)
        up = vals[::-1]
        return len(vals) - (bisect.bisect_right(up, label) if side == "left" else bisect.bisect_left(up, label))
    except TypeError:
        raise TypeError("cannot do slice indexing on %s with these indexers [%s] of type %s"
                        % (type(index).__name__, label, type(label).__name__)) from None


def label_slice_positions(index, key):
    if key.step is not None and (not _is_int(key.step) or key.step != 1):
        raise NotImplementedError("pandas: a label slice with a step is not in Sagebrush's pandas 0.x subset")
    start = 0 if key.start is None else _slice_bound(index, key.start, "left")
    stop = len(index) if key.stop is None else _slice_bound(index, key.stop, "right")
    return Run(range(start, stop))


def loc_positions(index, key, axis_name="index", read=False):
    """Positions for .loc[key] on an axis with this index (axis_name for
    pandas' KeyError of labels none of which it has; read: a .loc read,
    which refuses a Python bool label on a non-bool index as pandas does)."""
    Index, Series = _ns()
    refuse_categorical_key(key)
    m2 = _mask_2d(key, len(index))
    if m2 is not None:
        return m2, False
    if isinstance(key, slice):
        if read and any(isinstance(b, bool) for b in (key.start, key.stop, key.step)):
            # (pandas' .loc reads take no Python bool as a slice bound, whatever the index; setting does)
            raise TypeError("%s: boolean values can not be used in a slice" % (key,))
        return label_slice_positions(index, key), False
    if is_bool_key(key):
        return mask_positions(key, len(index), index, what="loc"), False
    if is_list_like(key):
        vals = key.tolist() if isinstance(key, (np.ndarray, Index, Series)) else list(key)
        return _label_list(index, vals, key, axis_name), False
    if isinstance(key, tuple):
        raise NotImplementedError("pandas: a tuple label is not in Sagebrush's pandas 0.x subset")
    if read and isinstance(key, bool) and index._pd_column().dtype != "bool":
        raise KeyError("%s: boolean label can not be used without a boolean index" % (key,))
    # (setting through a bool index matches a number equal to 0 or 1, as pandas' setitem does; reads don't)
    p = index._pd_lookup(key) if not read and index._pd_column().dtype == "bool" else index._pd_positions(key)
    if isinstance(p, list):
        return p, False
    return [p], True


def getitem_slice_positions(index, key):
    """Series[a:b] and DataFrame[a:b]: positional for ints (and None), a
    float64 index too (pandas 3); by label otherwise."""
    parts = [x for x in (key.start, key.stop, key.step) if x is not None]
    if all(_is_int(x) for x in parts):
        return Run(range(*key.indices(len(index))))
    return label_slice_positions(index, key)


def is_scalar_key(key):
    Index, Series = _ns()
    from ._pd_category import Categorical
    # (a Categorical is an array of values, as a list is)
    return not isinstance(key, (slice, list, tuple, np.ndarray, Index, Series, range, dict, set, Categorical))


def missing(v):
    return is_missing(v)


missing_value = missing
