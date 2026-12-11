"""concat, melt, drop and value_counts' helpers: columns and indexes joined
end to end with pandas 3.1's concat rules, the labels drop keeps, and the
counts of one column's values."""

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import INTS, FLOATS, is_missing
from ._pd_datetime import DT, NAT_INT
from . import _pd_indexing as X

__all__ = ["join_dtype", "join_columns", "join_indexes", "join_labels", "outer_join", "outer_join_repeated",
           "safe_sorted", "keep_positions", "kept_index", "count_values"]


def join_dtype(dtypes, gap):
    """The dtype of columns joined end to end, as pandas 3.1's concat gives
    it; gap: some rows have none of the column (missing values there), which
    makes an integer column float64 and a bool one object."""
    if not dtypes:
        return "float64" if gap else "object"
    d0 = dtypes[0]
    if all(d == d0 for d in dtypes):
        d = d0
    elif all(d in INTS or d in FLOATS for d in dtypes):
        # (numpy's promotion: uint8 with int8 is int16, any integer with float64 float64)
        d = str(np.result_type(*dtypes))
    else:
        d = "object"
    if gap and d in INTS:
        return "float64"
    if gap and d == "bool":
        return "object"
    return d


def join_columns(parts):
    """One column of parts end to end: each part a Column, or an int (that
    many missing values, for an object that hasn't the column)."""
    gap = any(not isinstance(p, Column) and p > 0 for p in parts)
    d = join_dtype([p.dtype for p in parts if isinstance(p, Column)], gap)
    if d in INTS or d in FLOATS or d == "bool":
        arrays = [p._pd_values.astype(d) if isinstance(p, Column) else np.full(p, np.nan, dtype=d) for p in parts if not isinstance(p, int) or p]
        return Column(d, np.concatenate(arrays) if arrays else np.array([], dtype=d))
    if d is DT:
        arrays = [p._pd_values if isinstance(p, Column) else np.full(p, NAT_INT, dtype=np.int64) for p in parts]
        return Column(DT, np.concatenate(arrays) if arrays else np.array([], dtype=np.int64))
    out = []
    for p in parts:
        out.extend(p.tolist() if isinstance(p, Column) else [float("nan")] * p)
    return Column(d, out)


def _joined_range(indexes):
    # (pandas' RangeIndex._concat: ranges that continue one another stay a
    # range; None where they don't)
    start = step = next_ = None
    nonempty = [ix for ix in indexes if len(ix)]
    for ix in nonempty:
        r = range(ix.start, ix.stop, ix.step)
        if start is None:
            start = r.start
            if step is None and len(r) > 1:
                step = r.step
        elif step is None:
            if r.start == start:
                return None
            step = r.start - start
        if (step != r.step and len(r) > 1) or (next_ is not None and r.start != next_):
            return None
        if step is not None:
            next_ = r[-1] + step
    if not nonempty:
        return (0, 0, 1)
    stop = nonempty[-1].stop if next_ is None else next_
    if len(nonempty) == 1:
        step = nonempty[0].step
    return (start, stop, step if step is not None else 1)


def _as_range(values, step):
    # (pandas' RangeIndex._shallow_copy: integer labels evenly spaced are a
    # range again; one label a range of the first index's step)
    if len(values) == 1:
        return (values[0], values[0] + step, step)
    if not values:
        return (0, 0, 1)
    d = values[1] - values[0]
    if d != 0 and all(values[i + 1] - values[i] == d for i in range(len(values) - 1)):
        return (values[0], values[-1] + d, d)
    return None


def _common_name(indexes):
    names = [ix.name for ix in indexes]
    return names[0] if all(n == names[0] for n in names[1:]) else None


def join_indexes(indexes):
    """The indexes end to end, named when all share one name: an Index of
    their labels (concat's dtype rules), but a RangeIndex as pandas' after a
    first RangeIndex: where all are ranges that continue one another, or
    where some aren't ranges and the integer labels are evenly spaced."""
    from ._pd_index import Index, RangeIndex
    name = _common_name(indexes)
    first = indexes[0]
    if isinstance(first, RangeIndex) and len(indexes) == 1:
        return first.copy(name=name)
    if isinstance(first, RangeIndex) and all(isinstance(ix, RangeIndex) for ix in indexes):
        r = _joined_range(indexes)
        if r is not None:
            return RangeIndex(r[0], r[1], r[2], name=name)
        return Index(join_columns([ix._pd_column() for ix in indexes]), name=name)
    col = join_columns([ix._pd_column() for ix in indexes])
    if isinstance(first, RangeIndex) and col.dtype in INTS and not col.dtype.startswith("u"):
        r = _as_range(col._pd_values.tolist(), first.step)
        if r is not None:
            return RangeIndex(r[0], r[1], r[2], name=name)
    return Index(col, name=name)


def join_labels(indexes, how, sort):
    """The labels of the other axis: the union of indexes in order of first
    appearance (how='outer') or the labels every index has, in the first
    one's order (how='inner'); sorted if sort and they differ. None when all
    are equal (the first is kept as it is)."""
    from ._pd_index import Index
    first = indexes[0]
    if all(ix.equals(first) for ix in indexes[1:]):
        return None
    if how == "inner":
        others = [set(_keys(ix)) for ix in indexes[1:]]
        labels = [lab for lab in first.tolist() if all(lab in o for o in others)]
    else:
        seen = {}
        for ix in indexes:
            for lab in ix.tolist():
                if lab not in seen:
                    seen[lab] = True
        labels = list(seen)
    if sort:
        try:
            labels = sorted(labels)
        except TypeError:
            pass
    return Index(labels, name=_common_name(indexes))


def _keys(index):
    return index.tolist()


def _increasing(labels):
    # (pandas' is_monotonic_increasing: never with a NaN or NaT, nor with labels that don't compare)
    if any(is_missing(v) and v is not None for v in labels):
        return False
    try:
        return all(not labels[i + 1] < labels[i] for i in range(len(labels) - 1))
    except TypeError:
        return False


def safe_sorted(labels):
    """pandas' safe_sort of labels: sorted with the missing ones last; where
    they don't compare, the numbers (and other non-strings) sorted, then the
    strings sorted, then the missing ones as they came; as they came when
    even those don't sort."""
    miss = [v for v in labels if is_missing(v)]
    rest = [v for v in labels if not is_missing(v)]
    try:
        return sorted(rest) + miss
    except TypeError:
        pass
    try:
        return sorted(v for v in rest if not isinstance(v, str)) + sorted(v for v in rest if isinstance(v, str)) + miss
    except TypeError:
        return labels


def outer_join(a, b):
    """The labels arithmetic aligns two indexes of unique labels on (pandas
    3.1's Index.join(how='outer')): None when they are equal (a is kept);
    else both indexes' labels, merged in order where both are increasing (as
    they came, a's then b's new ones, where their labels don't compare),
    otherwise in safe_sort's order (numbers, then strings, then missing
    labels). The result has a's name, as pandas'."""
    from ._pd_index import Index
    if a.equals(b):
        return None
    la, lb = a.tolist(), b.tolist()
    seen = {}
    for lab in la + lb:
        if lab not in seen:
            seen[lab] = True
    labels = list(seen)
    if _increasing(la) and _increasing(lb):
        try:
            labels = sorted(labels)
        except TypeError:
            pass
    else:
        labels = safe_sorted(labels)
    return Index(labels, name=a.name)


def outer_join_repeated(a, b, what):
    """pandas 3.1's outer join of two unequal indexes where one has repeated
    labels (the rows of frames with no columns): each label as many times as
    the product of its counts where both have it, else its count in the one
    that has it, sorted; a's name. Missing labels, and labels that don't
    sort, are refused."""
    from ._pd_index import Index
    la, lb = a.tolist(), b.tolist()
    if any(is_missing(v) for v in la + lb):
        raise NotImplementedError("pandas.%s with repeated and missing labels is not in Sagebrush's pandas 0.x "
                                  "subset" % what)
    ca, cb = {}, {}
    for lab in la:
        ca[lab] = ca.get(lab, 0) + 1
    for lab in lb:
        cb[lab] = cb.get(lab, 0) + 1
    try:
        keys = sorted(set(ca) | set(cb))
    except TypeError:
        raise NotImplementedError("pandas.%s with repeated labels that don't sort is not in Sagebrush's pandas 0.x "
                                  "subset" % what)
    labels = []
    for k in keys:
        labels.extend([k] * (ca[k] * cb[k] if k in ca and k in cb else ca.get(k, 0) + cb.get(k, 0)))
    return Index(labels, name=a.name)


def keep_positions(index, labels, errors):
    """The positions drop keeps: all but those of labels (a label or a list
    of them; every position of a repeated one). A label the index hasn't
    raises pandas' KeyError unless errors='ignore'."""
    labs = list(labels) if X.is_list_like(labels) else [labels]
    gone = set()
    missing = []
    for lab in labs:
        try:
            p = index._pd_positions(lab)
        except KeyError:
            missing.append(lab)
            continue
        gone.update(p if isinstance(p, list) else [p])
    if missing and errors != "ignore":
        raise KeyError("%r not found in axis" % (missing,))
    return [i for i in range(len(index)) if i not in gone]


def kept_index(index, positions):
    """The index at positions (increasing) after a drop: a RangeIndex keeps
    the rows it keeps as a slice of its range where they are one (pandas'
    delete, Python's range slicing: range(6) without 1, 3 and 5 is range(0, 6, 2)),
    else as a take."""
    from ._pd_index import RangeIndex
    if isinstance(index, RangeIndex):
        r = range(index.start, index.stop, index.step)
        s = None
        if not positions:
            s = r[0:0]
        elif len(positions) == 1:
            s = r[positions[0]:positions[0] + 1]
        else:
            d = positions[1] - positions[0]
            if all(positions[i + 1] - positions[i] == d for i in range(len(positions) - 1)):
                # (pandas' maybe_indices_to_slice: the slice runs one step past the last row kept)
                s = r[positions[0]:positions[-1] + d:d]
        if s is not None:
            return RangeIndex(s.start, s.stop, s.step, name=index.name)
    return index._pd_take(positions)


def count_values(col, dropna):
    """Each distinct value's first position and count, in order of first
    appearance; the missing values counted as one (where dropna is False)."""
    raw = col._pd_values if col.is_list else col._pd_values.tolist()
    missing = col.isna().tolist()
    first, counts, slot = [], [], {}
    na_slot = None
    for i, (v, m) in enumerate(zip(raw, missing)):
        if m:
            if dropna:
                continue
            if na_slot is None:
                na_slot = len(first)
                first.append(i)
                counts.append(0)
            counts[na_slot] += 1
            continue
        k = slot.get(v)
        if k is None:
            k = slot[v] = len(first)
            first.append(i)
            counts.append(0)
        counts[k] += 1
    return first, counts
