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
import math

import numpy as np

from ._pd_dtypes import is_missing

__all__ = ["is_list_like", "is_bool_key", "iloc_positions", "loc_positions", "getitem_slice_positions"]


def _ns():
    from ._pd_index import Index
    from ._pd_series import Series
    return Index, Series


def is_list_like(key):
    Index, Series = _ns()
    return isinstance(key, (list, np.ndarray, Index, Series, range))


def _bool_values(key):
    """The mask's values as a list of bool, or None if key isn't a mask."""
    Index, Series = _ns()
    if isinstance(key, Series):
        if key.dtype != "bool":
            return None
        return key._pd_col.tolist()
    if isinstance(key, np.ndarray):
        return key.tolist() if str(key.dtype) == "bool" else None
    if isinstance(key, Index):
        return [bool(k) for k in key.tolist()] if str(key.dtype) == "bool" else None
    if isinstance(key, list) and key and all(isinstance(k, (bool, np.bool_)) for k in key):
        return [bool(k) for k in key]
    return None


def is_bool_key(key):
    return _bool_values(key) is not None


def mask_positions(key, n, index=None, what="Item"):
    """The positions a bool mask selects; a Series mask must have index."""
    Index, Series = _ns()
    if isinstance(key, Series) and index is not None and not key.index.equals(index):
        raise NotImplementedError("pandas: a boolean Series indexer with a different index is not in Sagebrush's pandas 0.x subset")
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


def _float_positions(key, vals, n, in_tuple):
    """A list-like .iloc key with a float in it as ints, cast toward 0 as
    numpy casts it, or pandas' IndexError. In a tuple key pandas checks the
    bounds before the cast (so [-1.9] is out of bounds on one row, where alone
    it is row -1) and refuses an object array."""
    Index, Series = _ns()
    is_object = isinstance(key, (np.ndarray, Index, Series)) and str(key.dtype) == "object"
    if any(not _is_int(k) and not isinstance(k, (float, np.floating)) for k in vals) or \
            is_object and (in_tuple or not all(map(math.isfinite, vals))):
        raise IndexError(".iloc requires numeric indexers, got %r" % (vals,))
    if in_tuple and not any(k != k for k in vals) and any(k < -n or k >= n for k in vals):
        raise IndexError("positional indexers are out-of-bounds")
    if not all(-2.0 ** 63 <= k < 2.0 ** 63 for k in vals):
        import warnings
        warnings.warn("invalid value encountered in cast", RuntimeWarning, stacklevel=4)
        raise IndexError("positional indexers are out-of-bounds")
    return [int(k) for k in vals]


def iloc_positions(key, n, axis=0, in_tuple=False):
    """Positions for .iloc[key] on an axis of length n (axis 1: a frame's
    columns, whose out-of-bounds message is numpy's; in_tuple: key is part of
    a tuple key)."""
    if isinstance(key, tuple):
        from .errors import IndexingError
        raise IndexingError("Too many indexers")
    refuse_categorical_key(key)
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
        return list(range(*key.indices(n))), False
    if is_bool_key(key):
        Index, Series = _ns()
        if isinstance(key, Series):
            raise ValueError("iLocation based boolean indexing cannot use an indexable as a mask")
        return mask_positions(key, n, what="iloc"), False
    if is_list_like(key):
        Index, Series = _ns()
        vals = key.tolist() if isinstance(key, (np.ndarray, Index, Series)) else list(key)
        if not all(map(_is_int, vals)):
            vals = _float_positions(key, vals, n, in_tuple)
        out = []
        for k in vals:
            k = int(k)
            if k < -n or k >= n:
                raise IndexError("positional indexers are out-of-bounds")
            out.append(k % n if k < 0 else k)
        return out, False
    raise TypeError("Cannot index by location index with a non-integer key")


def check_iloc_set_key(key):
    """Refuse a list-like .iloc key that isn't of integers for a setting, with
    numpy's messages: it assigns by the key as it is, never cast."""
    refuse_categorical_key(key)
    if not is_list_like(key) or is_bool_key(key):
        return
    if isinstance(key, np.ndarray):
        if key.dtype.kind not in "iu":
            raise IndexError("arrays used as indices must be of integer (or boolean) type")
        return
    Index, Series = _ns()
    vals = key.tolist() if isinstance(key, (Index, Series)) else key
    if isinstance(key, (Index, Series)) and str(key.dtype) == "object" and len(vals) or \
            any(not isinstance(k, (int, np.integer, np.bool_, list, tuple, np.ndarray)) for k in vals):
        raise IndexError("only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or "
                         "boolean arrays are valid indices")


def iloc_set_positions(key, n, axis=0):
    """iloc_positions for a setting, with pandas 3.1's messages for a
    position out of bounds: a scalar past the end can't enlarge, one before
    the start and a list's are numpy's, on axis (1: a frame's columns)."""
    check_iloc_set_key(key)
    try:
        return iloc_positions(key, n, axis)
    except IndexError:
        if _is_int(key):
            k = int(key)
            if k >= n:
                raise IndexError("iloc cannot enlarge its target object") from None
            raise IndexError("index %d is out of bounds for axis %d with size %d" % (k, axis, n)) from None
        if is_list_like(key) and not is_bool_key(key) and not isinstance(key, slice):
            Index, Series = _ns()
            vals = key.tolist() if isinstance(key, (np.ndarray, Index, Series)) else list(key)
            for k in vals:
                if _is_int(k) and not -n <= int(k) < n:
                    raise IndexError("index %d is out of bounds for axis %d with size %d" % (int(k), axis, n)) from None
        raise


def _label_list(index, labels):
    from ._pd_index import DatetimeIndex, bools_apart
    out = []
    missing = []
    if bools_apart(index, labels) or bools_apart(index, [v for v in labels if not isinstance(v, (bool, np.bool_))]):
        raise KeyError("%r not in index" % (labels,))
    # (a DatetimeIndex converts a list of labels as pandas 3.1 does: all strings, or all times and dates, else
    # each label as it is)
    hits = index._pd_indexer(labels) if isinstance(index, DatetimeIndex) else None
    for k, lab in enumerate(labels):
        try:
            p = index._pd_positions(lab) if hits is None else hits[k]
            if p is None:
                raise KeyError(lab)
        except KeyError:
            missing.append(lab)
            continue
        if isinstance(p, list):
            out.extend(p)
        else:
            out.append(p)
    if missing:
        raise KeyError("%r not in index" % (missing,))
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
    if (str(index.dtype) in ("object", "str") and not isinstance(label, (bool, np.bool_))
            and isinstance(label, (int, float, np.integer, np.floating))):
        # (a number absent from an object or str index, NaN too: pandas' slice bound refuses it, monotonic or not)
        raise TypeError("cannot do slice indexing on %s with these indexers [%s] of type %s"
                        % (type(index).__name__, label, type(label).__name__))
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
        if isinstance(label, (float, np.floating)) and label != label:
            # (a NaN bound absent from the index: pandas' searchsorted puts NaN after every number, so it is the
            # end of an increasing index and the start of a decreasing one; a str label compared with it raises)
            for v in vals:
                v < label
            return len(vals) if increasing else 0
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
    from ._pd_index import DatetimeIndex
    if isinstance(index, DatetimeIndex):
        # (a DatetimeIndex: its own bounds, strings by their periods, and value-based slicing)
        return index._pd_slice_positions(key.start, key.stop)
    start = 0 if key.start is None else _slice_bound(index, key.start, "left")
    stop = len(index) if key.stop is None else _slice_bound(index, key.stop, "right")
    return list(range(start, max(start, stop)))


def label_position(index, key):
    """The positions of one label, a DatetimeIndex's by the time itself."""
    from ._pd_index import DatetimeIndex
    return index._pd_positions(key) if isinstance(index, DatetimeIndex) else index._pd_scalar_positions(key)


def refuse_bool_setter(index, key):
    # (a bool or object index may hold it, or a 1 equal to it)
    if isinstance(key, bool) and (index.dtype not in ("bool", "object") or key not in index):
        raise KeyError("cannot use a single bool to index into setitem")


def loc_positions(index, key, loc=False):
    """Positions for .loc[key] on an axis with this index; loc: for .loc
    itself, which takes no bool for a label but a bool index's."""
    Index, Series = _ns()
    refuse_categorical_key(key)
    if isinstance(key, slice):
        if isinstance(key.start, bool) or isinstance(key.stop, bool):
            raise TypeError("%s: boolean values can not be used in a slice" % (key,))
        return label_slice_positions(index, key), False
    if is_bool_key(key):
        return mask_positions(key, len(index), index, what="loc"), False
    if is_list_like(key):
        vals = key.tolist() if isinstance(key, (np.ndarray, Index, Series)) else list(key)
        return _label_list(index, vals), False
    if isinstance(key, tuple):
        raise NotImplementedError("pandas: a tuple label is not in Sagebrush's pandas 0.x subset")
    # (one label alone, as pandas' get_loc: a DatetimeIndex reads a None or NaN as NaT here only)
    if loc and isinstance(key, bool) and index.dtype != "bool":
        raise KeyError("%s: boolean label can not be used without a boolean index" % key)
    p = index._pd_scalar_positions(key)
    if isinstance(p, list):
        return p, False
    return [p], True


def getitem_slice_positions(index, key):
    """Series[a:b] and DataFrame[a:b]: positional for ints (and None), a
    float64 index too (pandas 3); by label otherwise."""
    parts = [x for x in (key.start, key.stop, key.step) if x is not None]
    if all(_is_int(x) for x in parts):
        return list(range(*key.indices(len(index))))
    if str(index.dtype) in ("int64", "int32", "int16", "int8", "uint8", "uint16", "uint32"):
        # (an integer index slices by position: any other bound, a float or NaN too, is pandas' TypeError)
        for x in parts:
            if not _is_int(x):
                raise TypeError("cannot do slice indexing on %s with these indexers [%s] of type %s"
                                % (type(index).__name__, x, type(x).__name__))
    return label_slice_positions(index, key)


def is_scalar_key(key):
    Index, Series = _ns()
    from ._pd_category import Categorical
    # (a Categorical is an array of values, as a list is)
    return not isinstance(key, (slice, list, tuple, np.ndarray, Index, Series, range, dict, set, Categorical))


def missing(v):
    return is_missing(v)
