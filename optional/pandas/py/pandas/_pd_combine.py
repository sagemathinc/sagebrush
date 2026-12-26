"""concat, melt, drop and value_counts' helpers: columns and indexes joined
end to end with pandas 3.1's concat rules, the labels drop keeps, and the
counts of one column's values.

Ported code (see NOTICE.md): value_count_object from pandas 3.1.0
(pandas/_libs/hashtable_func_helper.pxi.in, BSD 3-Clause, pandas-dev/pandas
tag v3.1.0), and its hash table, klib's khash.h 0.2.6 as vendored in pandas
3.1.0 (pandas/_libs/include/pandas/vendored/klib/khash.h and khash_python.h;
khash.h is MIT, Copyright (c) 2008- Attractive Chaos)."""

import decimal

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import STR, INTS, FLOATS, checknull, is_missing, tuple_key
from ._pd_datetime import DT, NAT_INT, NaT
from . import _pd_indexing as X

__all__ = ["join_dtype", "join_columns", "join_indexes", "join_labels", "outer_join", "join_outer", "safe_sorted",
           "keep_positions", "kept_index", "count_values", "truth", "is_list_like", "validate_ascending"]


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
        out.extend(p.tolist() if isinstance(p, Column) else [np.nan] * p)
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


def common_name(indexes):
    """The name all the indexes share, else None (pandas' consensus name)."""
    return _common_name(indexes)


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
    # (an empty index adds no labels, nor its dtype, as pandas' concat_compat drops empty arrays)
    col = join_columns([ix._pd_column() for ix in [ix for ix in indexes if len(ix)] or indexes])
    if isinstance(first, RangeIndex) and col.dtype in INTS and not col.dtype.startswith("u"):
        r = _as_range(col._pd_values.tolist(), first.step)
        if r is not None:
            return RangeIndex(r[0], r[1], r[2], name=name)
    return Index(col, name=name)


def join_labels(indexes, how, sort, align=False, series=False):
    """The labels of the other axis: the union of indexes in order of first
    appearance (how='outer'; the NaNs one label, None and NaT others) or the labels every
    index has, in the first one's order (how='inner'); sorted if sort and
    they differ (safe_sorted). None when all are equal (the first is kept as
    it is). A dtype the indexes share (int8, float32) is kept; align (an
    arithmetic's alignment, pandas' Index.union) keeps an object index's
    dtype, where concat infers one (pandas' union_indexes appends: None
    labels of a str inference become NaN).

    For an unsorted concat (not align), pandas' _get_combined_index: where
    the first index equals every other by Index.equals (first on the left,
    as pandas asks it: None and a float NaN alike), the first is kept and the
    values lined up by position; an inner join of such indexes whose labels
    differ (None against NaN) with a repeated label refuses it, a ValueError
    for Series (pandas' reindex) and InvalidIndexError for frames (its
    intersection).  Indexes of the very same repeated labels still join:
    pandas refuses those unless they are one object, and Sagebrush copies an
    index into each Series or frame, so it can't tell them apart.  A sorted
    concat of equal indexes whose order the sort leaves (safe_sorted's)
    keeps them by position too; a sort that moves labels keeps the joins
    below."""
    from ._pd_index import Index, RangeIndex
    first = indexes[0]
    if not align and all(first.equals(ix) for ix in indexes[1:]):
        # (a sorted concat too, where the sort leaves the first index's order: pandas sorts it, then reindexes no piece
        # whose index equals it, so the values stay by position; a sort that moves labels keeps the joins below)
        labels = first.tolist()
        unsorted = sort and _same_order(_concat_sorted(labels, _dtype_name(first)), labels)
        if not sort or unsorted:
            if how == "inner" and not all(_same_labels(ix, first) for ix in indexes[1:]) and not first.is_unique:
                if series:
                    raise ValueError("cannot reindex on an axis with duplicate labels")
                from .errors import InvalidIndexError
                raise InvalidIndexError("Reindexing only valid with uniquely valued Index objects")
            return None
    # (the same labels by ==, not Index.equals: pandas' None-matches-NaN there would skip the joins below, and with
    # them its refusal of repeated labels in an inner or sorted concat)
    if all(_same_labels(ix, first) for ix in indexes[1:]):
        # (but a sorted concat whose sort moves the labels sorts them below: list == finds a NaN equal to itself where
        # both lists hold the one NaN object, as the runtime's tolist() can give)
        labels = first.tolist()
        if align or not sort or _same_order(_concat_sorted(labels, _dtype_name(first)), labels):
            return None
    name = _common_name(indexes)
    plain = not align and all(type(ix) in (Index, RangeIndex) for ix in indexes)
    if how == "inner":
        labels, dtype = _intersection(indexes, plain)
    elif not align and all(first.equals(ix) for ix in indexes[1:]):
        # (equal indexes: pandas' union is the first one, dtype and all, which the sort then orders)
        labels, dtype = first.tolist(), (_dtype_name(first) if plain else None)
    else:
        seen = {}
        for ix in indexes:
            for lab in ix.tolist():
                key = _missing_key(lab) if is_missing(lab) else tuple_key(lab)
                if key not in seen:
                    seen[key] = lab
        labels = list(seen.values())
        # (an object index's None labels stay objects: inferring float64 would make a None a NaN, which the piece's
        # own None then doesn't find, losing its value (pandas' union loses it there itself))
        dtype = "object" if plain and _keeps_object(indexes) else None

    def make(labels):
        if dtype is not None:
            return _labels_of(labels, dtype, name)
        # (an empty index takes the other's dtype, as pandas' union)
        if align and any(len(ix) and ix._pd_column().dtype == "object" for ix in indexes):
            return Index(Column("object", labels), name=name)
        return labels_index(labels, shared_dtype(indexes), name)
    out = make(labels)
    if not sort:
        return out
    return make(safe_sorted(labels) if align else _concat_sorted(labels, _dtype_name(out)))


def labels_index(labels, dtype, name):
    """An Index of labels, of dtype when it isn't None (a numeric one the
    joined indexes share), else inferred."""
    from ._pd_index import Index
    if dtype is None:
        return Index(labels, name=name)
    return Index(Column(dtype, np.array(labels, dtype=dtype)), name=name)


def _missing_key(lab):
    # (pandas' object hashtable: every float NaN one label, but None, NaN and NaT distinct ones)
    return (_MISSING, float if isinstance(lab, float) else type(lab))


_MISSING = object()


def _intersection(indexes, plain):
    # (pandas' intersection of each index in turn: an index equal to the result (Index.equals, None against a float
    # NaN too) leaves it as it is, dtype and all; otherwise the result's labels the index has too, by pandas' hash
    # table (_hash_key), of their common dtype (for plain indexes; None to infer it))
    from ._pd_index import Index
    cur = indexes[0]
    labels = cur.tolist()
    dtype = _dtype_name(cur) if plain else None
    for ix in indexes[1:]:
        if cur.equals(ix):
            continue
        keys = set(_hash_key(lab) for lab in ix.tolist())
        labels = [lab for lab in labels if _hash_key(lab) in keys]
        dtype = _common_dtype(dtype, _dtype_name(ix)) if plain else None
        cur = _labels_of(labels, dtype, None) if dtype is not None else Index(labels)
    return labels, dtype


def _hash_key(lab):
    # (pandas' hash tables: every Python float NaN one label (a float64 index's NaNs are those); any other NaN object
    # (np.float32, np.float64, Decimal, complex) only itself; None only None, never a NaN)
    return _NAN if type(lab) is float and lab != lab else tuple_key(lab)


_NAN = object()


def _dtype_name(index):
    d = index._pd_column().dtype
    if d == STR:
        return "str"
    return d if isinstance(d, str) else None


def _labels_of(labels, dtype, name):
    from ._pd_index import Index
    if dtype == "object":
        return Index(Column("object", labels), name=name)
    if dtype == "str":
        return Index(labels, dtype="str", name=name)
    if dtype in INTS + FLOATS or dtype == "bool":
        return Index(Column(dtype, np.array(labels, dtype=dtype)), name=name)
    return Index(labels, name=name)


def _concat_sorted(labels, dtype):
    # (concat's sort of the joined labels, pandas' safe_sort: an object index by numpy's argsort (_object_argsort),
    # where a NaN compares false both ways; labels that don't compare (None among numbers), safe_sorted's order; any
    # other dtype safe_sorted)
    if dtype != "object":
        return safe_sorted(labels)
    try:
        return [labels[i] for i in _object_argsort(labels)]
    except TypeError:
        return safe_sorted(labels)


def _object_argsort(v):
    # (numpy 2.5's argsort of an object array, its generic quicksort: median-of-three partitions while a part has
    # more than 16 items, an insertion sort below, each comparison a <; checked against numpy on random arrays with
    # NaN of 2 to 200 items. numpy's heapsort fallback past a recursion depth of twice log2 n isn't taken here: the
    # labels concat sorts don't reach it)
    order = list(range(len(v)))
    if len(order) < 2:
        return order
    stack = []
    pl, pr = 0, len(v) - 1
    while True:
        while pr - pl > 15:
            pm = pl + ((pr - pl) >> 1)
            if v[order[pm]] < v[order[pl]]:
                order[pm], order[pl] = order[pl], order[pm]
            if v[order[pr]] < v[order[pm]]:
                order[pr], order[pm] = order[pm], order[pr]
            if v[order[pm]] < v[order[pl]]:
                order[pm], order[pl] = order[pl], order[pm]
            vp = v[order[pm]]
            pi, pj = pl, pr - 1
            order[pm], order[pj] = order[pj], order[pm]
            while True:
                pi += 1
                while v[order[pi]] < vp:
                    pi += 1
                pj -= 1
                while vp < v[order[pj]]:
                    pj -= 1
                if pi >= pj:
                    break
                order[pi], order[pj] = order[pj], order[pi]
            order[pi], order[pr - 1] = order[pr - 1], order[pi]
            if pi - pl < pr - pi:
                stack.append((pi + 1, pr))
                pr = pi - 1
            else:
                stack.append((pl, pi - 1))
                pl = pi + 1
        for i in range(pl + 1, pr + 1):
            vi = order[i]
            j = i
            while j > pl and v[vi] < v[order[j - 1]]:
                order[j] = order[j - 1]
                j -= 1
            order[j] = vi
        if not stack:
            return order
        pl, pr = stack.pop()


def _keeps_object(indexes):
    # (plain indexes, one of them object with a None label, which inferring float64 would make a NaN)
    return any(ix._pd_column().dtype == "object" and any(v is None for v in ix.tolist()) for ix in indexes)


def label_position(index, lab):
    """The position (or positions) of a concat's joined label in a piece's
    index, as pandas' get_indexer finds it: a NaT in a DatetimeIndex its one
    NaT; a None never in an index of numbers (whose lookup would take it
    for a NaN); else the index's own lookup. KeyError where it hasn't it."""
    from ._pd_index import DatetimeIndex
    if lab is NaT and isinstance(index, DatetimeIndex):
        p = [i for i, v in enumerate(index.tolist()) if v is NaT]
        if len(p) == 1:
            return p[0]
    elif lab is None and _dtype_name(index) in INTS + FLOATS:
        raise KeyError(lab)
    return index._pd_positions(lab)


def join_name(left, right):
    """The name of an outer join of two indexes, as pandas' align gives it:
    the left one's, or the right one's when only the left one is empty."""
    return right.name if len(left) == 0 and len(right) else left.name


def shared_dtype(indexes):
    """The numeric dtype every index has, other than the int64 and float64
    inference makes (None otherwise)."""
    ds = [ix._pd_column().dtype for ix in indexes]
    d = ds[0]
    if isinstance(d, str) and d in INTS + FLOATS and d not in ("int64", "float64") and all(x == d for x in ds):
        return d
    return None


def _same_order(xs, ys):
    # (the same labels at each position, each the same object: a sort that moved none of them; both lists from one
    # tolist(), whose numbers are new objects at each call)
    return len(xs) == len(ys) and all(x is y for x, y in zip(xs, ys))


def _same_labels(a, b):
    # (two indexes with the same labels in order by ==: plain and range indexes compare their label lists, any other
    # kind (DatetimeIndex, IntervalIndex) by its own equals)
    from ._pd_index import Index, RangeIndex
    if type(a) in (Index, RangeIndex) and type(b) in (Index, RangeIndex):
        return a.tolist() == b.tolist()
    return a.equals(b)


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
    # (pandas' hashtable: every float NaN one label, None and NaT others)
    return len(set(join_key(v) for v in labels)) == len(labels)


def join_key(v):
    return _missing_key(v) if is_missing(v) else tuple_key(v)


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
        seen.setdefault(join_key(lab), lab)
    labels = list(seen.values())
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


def join_outer(a, b, labels_only=False):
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
    - unique labels otherwise: the sorted union (None, NaN and NaT
      different labels, as in pandas' object hashtable).
    The index has a's name except where it is b's own (an empty a), and a
    narrow numeric dtype both share (int8, float32) is kept. labels_only:
    the caller takes the index alone (a zero-column frame's rows, or a
    frame whose repeated rows refuse any reindexing), so the order of the
    rows of a repeated label doesn't matter and isn't refused."""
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
            if order is not None and not labels_only and not _unique(src) and not (
                    (sd is STR or sd == "object") and len(src) <= 16):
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
        if keep in INTS + FLOATS and keep not in ("int64", "float64"):
            # (a narrow numeric dtype both sides share: int8 stays int8)
            return labels_index(labels, keep, a.name)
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
        lpos = dict((join_key(v), p) for p, v in enumerate(la))
        rpos = dict((join_key(v), p) for p, v in enumerate(lb))
        keys = [join_key(v) for v in labels]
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
                labels[k] = np.nan if strs and is_missing(lb[q]) else lb[q]
    return made(labels), li, ri


def keep_positions(index, labels, errors):
    """The positions drop keeps: all but those of labels (a label or a list
    of them; every position of a repeated one). A label the index hasn't
    raises pandas' KeyError unless errors='ignore'."""
    from ._pd_index import DatetimeIndex, bools_apart
    from ._pd_datetime import NaT, Timestamp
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
    # (a list without strings holding pd.NaT or a time converts as pandas' datetime array of it: pd.NaT, None and a
    # float NaN all its NaT. Lists with strings keep the lookups below)
    as_times = (isinstance(index, DatetimeIndex) and not any(isinstance(lab, str) for lab in labs)
                and any(lab is NaT or isinstance(lab, Timestamp) for lab in labs)
                and all(lab is NaT or lab is None or isinstance(lab, Timestamp) or (isinstance(lab, float) and lab != lab)
                        for lab in labs))
    gone = set()
    apart = bools_apart(index, labs, False) or bools_apart(index, [v for v in labs if not isinstance(v, (bool, np.bool_))], False)
    missing = list(labs) if apart and (index.is_unique or index.dtype != "bool" and errors != "ignore") else []
    for lab in [] if missing else labs:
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
        if as_times and not isinstance(lab, Timestamp):
            # (pd.NaT, or a None or float NaN beside a NaT or a time, drops every NaT label, as pandas' drop finds it;
            # a None or NaN alone, or beside strings, is looked up below as before)
            nat = [int(i) for i in np.flatnonzero(index.isna())]
            if nat:
                gone.update(nat)
            else:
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


def truth(v):
    """v's truth as pandas' `if v:` (or a Cython bint argument) reads it: an
    Index's is ambiguous (pandas' Index.__bool__), a Series' and an array's
    of more than one value raise their own errors."""
    from ._pd_index import Index
    if isinstance(v, Index):
        raise ValueError("The truth value of a %s is ambiguous. Use a.empty, a.item(), a.any() or a.all()."
                         % type(v).__name__)
    return bool(v)


def is_list_like(v):
    """pandas' is_list_like: iterable, not a str, bytes or class, not a 0-d
    array."""
    if isinstance(v, np.ndarray):
        return v.ndim != 0
    if isinstance(v, list):
        return True
    if isinstance(v, (str, bytes, type)):
        return False
    try:
        iter(v)
    except TypeError:
        return False
    return True


def _bool_kwarg(v, name):
    # (pandas' validate_bool_kwarg(v, name, none_allowed=False, int_allowed=True): a bool or a Python int)
    if isinstance(v, (bool, np.bool_)) or (isinstance(v, int) and not isinstance(v, np.generic)):
        return v
    raise ValueError('For argument "%s" expected type bool, received type %s.' % (name, type(v).__name__))


def validate_ascending(ascending):
    """pandas' validate_ascending: a flag, or each item of a Sequence (a
    list, tuple, range or str: their list)."""
    from collections.abc import Sequence
    if not isinstance(ascending, Sequence):
        return _bool_kwarg(ascending, "ascending")
    return [_bool_kwarg(a, "ascending") for a in ascending]


def count_values(col, dropna, then=None):
    """Each distinct value's first position and count, in order of first
    appearance; the missing values counted as one (where dropna is False).
    An object column counts as pandas' hashtable does (_khash_buckets)
    where it holds values whose equality doesn't follow their hashes (a
    float32 equal to a float under NumPy 2's rules, say), or, with dropna
    False, missing values (each kind its own key: None, NaN, a Decimal
    NaN...); its missing values are pandas' checknull ones. then: called
    once the values are counted, before pandas' error where its table's
    keys and counts differ in length."""
    raw = col._pd_values if col.is_list else col._pd_values.tolist()
    if col.dtype == "object":
        # (with dropna False pandas never calls checknull: the missing values only choose the table, so a signaling
        # Decimal NaN is found without the comparison that signals)
        missing = [checknull(v, quiet=not dropna) for v in raw]
        if (not dropna and any(missing)) or not all(m or type(v) in _HASH_EQ_TYPES for v, m in zip(raw, missing)):
            return _khash_buckets(raw, missing, dropna, then)
    else:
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
        v = tuple_key(v)
        k = slot.get(v)
        if k is None:
            k = slot[v] = len(first)
            first.append(i)
            counts.append(0)
        counts[k] += 1
    if then is not None:
        then()
    return first, counts


# (types whose equal values, among themselves, always have equal hashes: a dict counts them as pandas' hashtable
# does)
_HASH_EQ_TYPES = (str, int, bool, float)
_M32 = 0xFFFFFFFF


def _murmur2_32to32(k):
    # (pandas' khash.h murmur2_32to32: the probe step's hash)
    m = 0x5BD1E995
    h = 0xC70F6907 ^ 4
    k = (k * m) & _M32
    k ^= k >> 24
    k = (k * m) & _M32
    h = (h * m) & _M32
    h ^= k
    h ^= h >> 13
    h = (h * m) & _M32
    h ^= h >> 15
    return h


def _py_hash(v):
    """pandas' kh_python_hash_func before its fold: a float's hash with NaN
    0, a complex one's from those, a tuple's from its items' folded hashes,
    else hash() (-1 where it raises, but for TypeError, an unhashable
    value, which propagates: see _khash_buckets)."""
    t = type(v)
    if v is None:
        # (CPython 3.14's constant hash of None; pandas' NaT hashes as NPY_NAT)
        return 0xFCA86420
    if t is float:
        return 0 if v != v else hash(v)
    if t is complex:
        r = (0 if v.real != v.real else hash(v.real)) & 0xFFFFFFFFFFFFFFFF
        i = (0 if v.imag != v.imag else hash(v.imag)) & 0xFFFFFFFFFFFFFFFF
        c = (r + 1000003 * i) & 0xFFFFFFFFFFFFFFFF
        if c == 0xFFFFFFFFFFFFFFFF:
            return -2
        return c
    if isinstance(v, tuple):
        # (CPython's xxHash-based tuple hash over the items' folded hashes, 64-bit; the items read by position at C
        # level, _items)
        items = _items(v)
        acc = 2870177450012600261
        for x in items:
            lane = _kh_hash(x)
            acc = (acc + lane * 14029467366897019727) & 0xFFFFFFFFFFFFFFFF
            acc = ((acc << 31) | (acc >> 33)) & 0xFFFFFFFFFFFFFFFF
            acc = (acc * 11400714785074694791) & 0xFFFFFFFFFFFFFFFF
        acc = (acc + (len(items) ^ (2870177450012600261 ^ 3527539))) & 0xFFFFFFFFFFFFFFFF
        return 1546275796 if acc == 0xFFFFFFFFFFFFFFFF else acc
    if v is NaT:
        return -(1 << 63)
    try:
        return hash(v)
    except TypeError:
        if isinstance(v, decimal.Decimal):
            # (a signaling NaN: pandas clears the error, as for any hash that raises)
            return -1
        # (an unhashable value: _khash_buckets raises the TypeError a dict key gives, for the whole value)
        raise
    except BaseException as e:
        if not _swallowed(e):
            raise
        return -1


def _kh_hash(v):
    h = _py_hash(v)
    if h == -1:
        return 0
    u = h & 0xFFFFFFFFFFFFFFFF
    return ((u >> 32) ^ u) & _M32


def _kh_equal(a, b, Decimal=decimal.Decimal):
    """pandas' pyobject_cmp(a, b), a the key in the table: the same object;
    two floats or two complex numbers equal or NaN alike; two tuples of one
    type and length whose items match so, item by item (read by position,
    _items); otherwise a == b, a comparison that raises (its truth test
    included) counting as unequal. CPython's decimal raises TypeError when
    Decimal.__eq__ compares a Decimal with a NumPy integer (which isn't an
    int there; in Sagebrush's numpy it is, and the comparison succeeds), so
    that pair is unequal too: pd.Series([Decimal(1), np.int32(1)],
    dtype=object) has two values, and the reverse order (NumPy's == passes
    a Python int to the Decimal) one. A subclass's own __eq__ is called as
    it is (_decimal_eq)."""
    if a is b:
        return True
    if type(a) is type(b):
        if type(a) is float:
            return (a != a and b != b) or a == b
        if type(a) is complex:
            an, bn = a.real != a.real, b.real != b.real
            ai, bi = a.imag != a.imag, b.imag != b.imag
            return ((an and bn and ai and bi) or (an and bn and a.imag == b.imag)
                    or (a.real == b.real and ai and bi) or (a.real == b.real and a.imag == b.imag))
        if isinstance(a, tuple):
            a, b = _items(a), _items(b)
            return len(a) == len(b) and all(_kh_equal(x, y) for x, y in zip(a, b))
    if isinstance(b, np.integer) and isinstance(a, Decimal) and _decimal_eq(type(a), Decimal):
        return False
    try:
        return bool(a == b)
    except BaseException as e:
        if not _swallowed(e):
            raise
        return False


def _kh_resize(t, want):
    """pandas' kh_resize: the table t ([keys, hashes, counts, used,
    n_buckets]) rebuilt with want buckets (rounded up to a power of two, at
    least 4), its keys moved in pandas' kick-out order."""
    keys, hashes, vals, used, n = t
    want = 4 if want < 4 else 1 << (want - 1).bit_length()
    keys = keys + [None] * (want - n)
    hashes = hashes + [0] * (want - n)
    vals = vals + [0] * (want - n)
    old = used + [False] * (want - n)
    new = [False] * want
    mask = want - 1
    for j in range(n):
        if not old[j]:
            continue
        key, h, c = keys[j], hashes[j], vals[j]
        old[j] = False
        while True:
            i = h & mask
            inc = (_murmur2_32to32(h) | 1) & mask
            while new[i]:
                i = (i + inc) & mask
            new[i] = True
            if i < n and old[i]:
                # (kick out the element not yet moved, and move it next)
                key, keys[i] = keys[i], key
                h, hashes[i] = hashes[i], h
                c, vals[i] = vals[i], c
                old[i] = False
            else:
                keys[i], hashes[i], vals[i] = key, h, c
                break
    t[:] = [keys, hashes, vals, new, want]


def _kh_probe(t, v, h):
    """The bucket of v (hash h) in t by pandas' probe: the first one empty
    or holding a value pyobject_cmp calls equal; None when the probe comes
    back to its start."""
    keys, used, mask = t[0], t[3], t[4] - 1
    i = h & mask
    inc = (_murmur2_32to32(h) | 1) & mask
    last = i
    while used[i] and not _kh_equal(keys[i], v):
        i = (i + inc) & mask
        if i == last:
            return None
    return i


def _khash_buckets(raw, missing, dropna, then=None):
    """count_values as pandas' value_count_object counts, step by step: its
    khash table (klib's khash.h 0.2.6, MIT, as vendored in pandas 3.1.0 at
    pandas/_libs/include/pandas/vendored/klib/khash.h) of n // 10 buckets, doubled when 77% full, probed by
    double hashing from a value's hash folded to 32 bits; a value counts in
    the first bucket on its probe that holds one pyobject_cmp calls equal.
    So equal values with different hashes (0.01 and np.float32(0.01))
    share a bucket only where one's probe passes the other, and each value
    first seen reports the count of the bucket a last lookup finds, as
    pandas reports them. With dropna=False the missing values are keys of
    the table like the others (None, the float NaNs, a Decimal NaN apart),
    so they also take part in its growth. (A str's hash is Sagebrush's, not
    CPython's randomized one: where pandas' answer turns on it, it differs
    from run to run.) pandas' own failure where a value's probe finds an
    equal one only after the table grows is pandas' ValueError too, raised
    after then()."""
    first, keys = [], []
    t = [[], [], [], [], 0]
    _kh_resize(t, len(raw) // 10)
    size = 0
    for p, (v, m) in enumerate(zip(raw, missing)):
        if m and dropna:
            continue
        try:
            h = _kh_hash(v)
        except TypeError:
            # (an unhashable value, or one inside a tuple: the TypeError a dict key gives for the whole value. pandas
            # counts them by Python's == of lists, dicts and sets, which in Sagebrush can differ from CPython's (a
            # Decimal against a NumPy integer, a NaN against another), so they are refused rather than counted wrong)
            {}.get(v)
            raise
        k = _kh_probe(t, v, h)
        if k is not None and t[3][k]:
            t[2][k] += 1
            continue
        # (kh_put: grown first when 77% full, then the probe again from the start)
        if size >= int(t[4] * 0.77 + 0.5):
            _kh_resize(t, t[4] + 1)
        k = _kh_probe(t, v, h)
        if not t[3][k]:
            t[0][k], t[1][k], t[3][k] = v, h, True
            size += 1
        t[2][k] = 1
        first.append(p)
        keys.append(v)
    if then is not None:
        then()
    if size != len(first):
        # (a probe after a growth found an equal value kh_get had missed: pandas resets that bucket's count, keeps
        # the value as a new key, and then builds its result from more keys than counts)
        raise ValueError("Length of values (%d) does not match length of index (%d)" % (size, len(first)))
    counts = []
    for v in keys:
        k = _kh_probe(t, v, _kh_hash(v))
        counts.append(t[2][k] if k is not None and t[3][k] else 0)
    return first, counts


def _swallowed(e):
    # (pandas' hash table clears whatever error a hash or a comparison raises, SystemExit and GeneratorExit too.
    # Two still propagate here: KeyboardInterrupt, as which a user's Stop (Ctrl-C) can surface inside the == or
    # the hash, and which must never be dropped silently (pandas drops it; known.json's value_divergences); and
    # Sagebrush's memory guards' refusals (MemoryError), which pandas also clears (known.json too))
    return not isinstance(e, (KeyboardInterrupt, MemoryError))


def _items(v):
    # (a tuple's items as pandas reads them, by position at C level: a subclass's own __iter__, __len__ or
    # __getitem__ not called)
    return [tuple.__getitem__(v, i) for i in range(tuple.__len__(v))]


def _decimal_eq(cls, Decimal):
    """Whether cls compares with Decimal's own __eq__ (inherited, or set to
    it), looked up statically: a custom descriptor standing for __eq__ is
    not invoked here, only by the comparison itself."""
    from inspect import getattr_static
    return getattr_static(cls, "__eq__", None) is getattr_static(Decimal, "__eq__")


def object_order(labels):
    """The positions that sort distinct object labels, one of them maybe a
    NaN, as pandas' factorize(sort=True) does: numpy's argsort, but where an
    int is among labels that aren't all numbers (True is none), or where
    they don't compare, the others sorted, then the strings, then the NaN;
    a TypeError when even those don't compare."""
    real = lambda v: isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, bool)
    some = any(isinstance(v, (int, np.integer)) and not isinstance(v, bool) for v in labels)
    if not some or all(map(real, labels)):
        try:
            return _object_argsort(labels)
        except TypeError:
            pass
    parts = [], [], []
    for i, v in enumerate(labels):
        parts[1 if isinstance(v, str) else 2 if is_missing(v) else 0].append(i)
    return [p[k] for p in parts[:2] for k in _object_argsort([labels[i] for i in p])] + parts[2]
