"""concat, melt, drop and value_counts' helpers: columns and indexes joined
end to end with pandas 3.1's concat rules, the labels drop keeps, and the
counts of one column's values."""

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import STR, INTS, FLOATS, is_missing
from ._pd_datetime import DT, NAT_INT
from . import _pd_indexing as X

__all__ = ["join_dtype", "join_columns", "join_indexes", "join_labels", "outer_join", "join_outer", "safe_sorted",
           "keep_positions", "kept_index", "count_values"]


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
    """The labels arithmetic aligns two indexes on (pandas 3.1's
    Index.join(how='outer')): None when they are equal (a is kept); else
    join_outer's index."""
    if a.equals(b):
        return None
    return join_outer(a, b)[0]


def _monotonic(labels):
    # (pandas' is_monotonic_increasing: a lone NaN or NaT isn't, a lone None is; a NaN or NaT among others breaks
    # it, as do labels that don't compare)
    if len(labels) == 1:
        return not (is_missing(labels[0]) and labels[0] is not None)
    return _increasing(labels)


def _unique(labels):
    return len(set(("NaN",) if is_missing(v) else v for v in labels)) == len(labels)


def _argsort(labels, dtype):
    """The positions that sort labels as numpy's argsort does (missing labels
    last; an object array by < alone, as its insertion sort compares them);
    None when they are already increasing; TypeError where they don't
    compare."""
    if _monotonic(labels):
        return None
    n = len(labels)
    if dtype == "object":
        if n > 16:
            return sorted(range(n), key=lambda p: labels[p])
        idx = list(range(n))
        for i in range(1, n):
            j = i
            while j > 0 and labels[idx[j]] < labels[idx[j - 1]]:
                idx[j], idx[j - 1] = idx[j - 1], idx[j]
                j -= 1
        return idx
    return sorted(range(n), key=lambda p: (True, 0) if is_missing(labels[p]) else (False, labels[p]))


def _merge_outer(left, right):
    """pandas' libjoin.outer_join_indexer of two increasing label lists:
    (labels, lidx, ridx), a match taking left's label. TypeError where they
    don't compare."""
    nl, nr = len(left), len(right)
    i = j = 0
    out, li, ri = [], [], []
    while i < nl and j < nr:
        lv, rv = left[i], right[j]
        if lv == rv:
            out.append(lv)
            li.append(i)
            ri.append(j)
            if i < nl - 1:
                if j < nr - 1 and right[j + 1] == rv:
                    j += 1
                else:
                    i += 1
                    if left[i] != lv:
                        j += 1
            elif j < nr - 1:
                j += 1
                if lv != right[j]:
                    i += 1
            else:
                i, j = nl, nr
        elif lv < rv:
            out.append(lv)
            li.append(i)
            ri.append(-1)
            i += 1
        else:
            out.append(rv)
            li.append(-1)
            ri.append(j)
            j += 1
    for k in range(i, nl):
        out.append(left[k])
        li.append(k)
        ri.append(-1)
    for k in range(j, nr):
        out.append(right[k])
        li.append(-1)
        ri.append(k)
    return out, li, ri


def _non_unique_outer(left, right):
    """pandas' _join_non_unique(how='outer', sort=True): (lidx, ridx). The
    labels are factorized together (equal ones, 0 and False too, sharing a
    code; the missing ones one group, last), the codes in safe_sort's order;
    each label's rows are the product of both sides' (left's first), or one
    side's rows with -1 for the other."""
    codes = {}
    firsts = []
    lc, rc = [], []
    for side, labels in ((lc, left), (rc, right)):
        for v in labels:
            if is_missing(v):
                side.append(None)
                continue
            k = codes.get(v)
            if k is None:
                k = codes[v] = len(firsts)
                firsts.append(v)
            side.append(k)
    try:
        order = sorted(firsts)
    except TypeError:
        order = sorted(v for v in firsts if not isinstance(v, str)) + sorted(v for v in firsts if isinstance(v, str))
    na = len(order)
    rank = dict((codes[v], r) for r, v in enumerate(order))
    lpos = [[] for _ in range(na + 1)]
    rpos = [[] for _ in range(na + 1)]
    for p, c in enumerate(lc):
        lpos[na if c is None else rank[c]].append(p)
    for p, c in enumerate(rc):
        rpos[na if c is None else rank[c]].append(p)
    li, ri = [], []
    for g in range(na + 1):
        a, b = lpos[g], rpos[g]
        if not b:
            li.extend(a)
            ri.extend([-1] * len(a))
        elif not a:
            li.extend([-1] * len(b))
            ri.extend(b)
        else:
            for p in a:
                for q in b:
                    li.append(p)
                    ri.append(q)
    return li, ri


def _union_sorted(la, lb, dtype):
    # (pandas' union(sort=True) of unique labels: both sides' labels, a's first where equal, merged in order
    # where both are increasing (as they came where they don't compare), else in safe_sort's order: of object
    # labels numpy's argsort by < (a NaN where it falls) unless integers come with labels that aren't numbers)
    seen = {}
    for lab in la + lb:
        if lab not in seen:
            seen[lab] = True
    labels = list(seen)
    if _increasing(la) and _increasing(lb):
        try:
            return sorted(labels)
        except TypeError:
            return labels
    if dtype == "object":
        ints = any(isinstance(v, (int, np.integer)) and not isinstance(v, (bool, np.bool_)) for v in labels)
        if not (ints and any(not isinstance(v, (int, float, np.integer, np.floating)) for v in labels)):
            try:
                return [labels[p] for p in (_argsort(labels, "object") or range(len(labels)))]
            except TypeError:
                pass
    return safe_sorted(labels)


def _common_dtype(da, db):
    # (pandas' _find_common_type_compat for the labels' dtypes: numbers promoted as numpy promotes them (bool
    # isn't one), anything else object; None where a datetime is involved (the labels then inferred)
    if da == db:
        return da
    if da is DT or db is DT:
        return None
    nums = INTS + FLOATS
    if da in nums and db in nums:
        return str(np.result_type(da, db))
    return "object"


def _inferred(labels):
    # (lib.maybe_convert_objects' numeric dtypes: bools alone bool, integers alone int64, with floats float64; else
    # object)
    if all(isinstance(v, (bool, np.bool_)) for v in labels):
        return "bool"
    if any(isinstance(v, (bool, np.bool_)) for v in labels):
        return "object"
    if all(isinstance(v, (int, np.integer)) for v in labels):
        return "int64" if all(-2 ** 63 <= v < 2 ** 63 for v in labels) else "object"
    if all(isinstance(v, (int, float, np.integer, np.floating)) for v in labels):
        return "float64"
    return "object"


def _cast(labels, d):
    if d in FLOATS:
        return [float(v) for v in labels]
    return labels


def join_outer(a, b):
    """pandas 3.1's Index.join(other, how='outer', return_indexers=True) for
    two unequal indexes: (index, lidx, ridx), lidx and ridx lists of
    positions (-1 where that side has no row) or None where the index is
    that side's own rows.

    - an empty side: the other's labels, sorted (with their name) unless
      they don't compare; refused where repeated labels would come in
      numpy's argsort order (numbers, more than 16 object or str labels);
    - labels of different dtypes are joined as their common dtype (object
      for bools with numbers, strings with others);
    - both increasing and one side unique: libjoin's merge, a matched label
      left's; the result is a side's own index where it takes each of its
      rows once in order (an int index joined with a bool one stays int);
    - repeated labels otherwise: pandas' _join_non_unique (each label's rows
      the product of both sides', in safe_sort's order, missing labels last;
      a str label from the right side makes its missing ones NaN, as pandas'
      putmask infers them);
    - unique labels otherwise: the sorted union.
    The index has a's name except where it is b's own (an empty a)."""
    from ._pd_index import Index
    la, lb = a.tolist(), b.tolist()
    da, db = a._pd_column().dtype, b._pd_column().dtype
    if not la or not lb:
        src = lb if lb else la
        try:
            order = _argsort(src, (db if lb else da))
        except TypeError:
            pass
        else:
            sd = db if lb else da
            if order is not None and not _unique(src) and not ((sd is STR or sd == "object") and len(src) <= 16):
                # (their rows come in argsort's order: numpy's SIMD sort for numbers, not stable and machine-dependent;
                # for object and str labels numpy's introsort, whose insertion sort of up to 16 labels is stable)
                raise NotImplementedError("pandas: aligning with an empty index labels that repeat out of order "
                                          "(numpy's unstable argsort orders their rows) is not in Sagebrush's pandas "
                                          "0.x subset")
            side = b if lb else a
            index = side.copy() if order is None else side._pd_take(order)
            none = [-1] * len(src)
            return (index, none, order) if lb else (index, order, none)
    d = _common_dtype(da, db)
    if d is not None and d != da:
        la = _cast(la, d)
    if d is not None and d != db:
        lb = _cast(lb, d)
    keep = d if d in ("object", "bool") + INTS + FLOATS else None

    def made(labels):
        return Index(labels, dtype=keep, name=a.name)

    ua, ub = _unique(la), _unique(lb)
    if _monotonic(la) and _monotonic(lb) and (ua or ub):
        try:
            out, li, ri = _merge_outer(la, lb)
        except TypeError:
            pass
        else:
            if li == list(range(len(la))):
                return (a.copy() if d == da else made(la)), None, ri
            if ri == list(range(len(lb))):
                if d != db:
                    return made(lb), li, None
                index = b.copy()
                index.name = a.name
                return index, li, None
            if keep == "object":
                # (pandas' _with_infer of the merged labels: numbers or bools alone get their numpy dtype)
                return Index(out, dtype=_inferred(out), name=a.name), li, ri
            return made(out), li, ri
    if ua and ub:
        labels = _union_sorted(la, lb, d)
        lpos = dict((("NaN",) if is_missing(v) else v, p) for p, v in enumerate(la))
        rpos = dict((("NaN",) if is_missing(v) else v, p) for p, v in enumerate(lb))
        keys = [("NaN",) if is_missing(v) else v for v in labels]
        return made(labels), [lpos.get(k, -1) for k in keys], [rpos.get(k, -1) for k in keys]
    li, ri = _non_unique_outer(la, lb)
    if not la and -1 in li:
        # (pandas takes a's labels at li first: nothing to take from)
        raise IndexError("cannot do a non-empty take from an empty axes.")
    labels = [la[p] if p >= 0 else None for p in li]
    if -1 in li:
        # (pandas' putmask of b's labels at ri, b's last label where ri is -1: inferred as str when all of those
        # that aren't missing are strings, its missing ones then NaN)
        taken = [lb[q] for q in ri]
        strs = any(isinstance(v, str) for v in taken) and all(isinstance(v, str) or is_missing(v) for v in taken)
        for k, (p, q) in enumerate(zip(li, ri)):
            if p < 0:
                labels[k] = float("nan") if strs and is_missing(lb[q]) else lb[q]
    return made(labels), li, ri


def keep_positions(index, labels, errors):
    """The positions drop keeps: all but those of labels (a label or a list
    of them; every position of a repeated one). A label the index hasn't
    raises pandas' KeyError unless errors='ignore'."""
    from ._pd_index import DatetimeIndex
    from ._pd_datetime import NaT
    labs = list(labels) if X.is_list_like(labels) else [labels]
    # (a repeated DatetimeIndex drops by pandas' isin, which never matches a string to a time, while
    # its missing-label check parses the string: such a label is found, yet drops no row. Strings
    # with None or a float NaN stay strings there: those are found when the index has a NaT, and
    # drop nothing either. Strings mixed with any other label are compared as objects, so they are
    # missing, and only pd.NaT itself matches the NaT labels)
    by_isin = isinstance(index, DatetimeIndex) and not index.is_unique
    stringy = lambda lab: isinstance(lab, str) or lab is None or (isinstance(lab, float) and lab != lab)
    has_str = by_isin and any(isinstance(lab, str) for lab in labs)
    mixed = has_str and not all(stringy(lab) for lab in labs)
    gone = set()
    missing = []
    for lab in labs:
        if mixed and isinstance(lab, str):
            missing.append(lab)
            continue
        if mixed and lab is NaT:
            nat = [int(i) for i in np.flatnonzero(index.isna())]
            if nat:
                gone.update(nat)
            else:
                missing.append(lab)
            continue
        if has_str and not mixed and not isinstance(lab, str):
            if not index.isna().any():
                missing.append(lab)
            continue
        try:
            p = index._pd_positions(lab)
        except KeyError:
            missing.append(lab)
            continue
        if by_isin and isinstance(lab, str):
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
