"""Label lookup and alignment as pandas 3.1.0's Index does them, in one
place (B115):

- get_indexer: the positions of a list of labels, pandas' Index.get_indexer.
  A bool target never matches a numeric index's labels, nor a numeric target
  a boolean index's (pandas' _should_compare: an object index of bools counts
  as boolean); otherwise labels match when equal (0.0 is 0, a bool in an
  object index is 0 or 1), NaN matching NaN.
- check_scalar: a single label's type, as pandas' index engines check it
  (a numeric index takes numbers only, never a bool; a bool index only bools).
- join_outer: the labels Series and DataFrame arithmetic align on, pandas'
  Index.join(how="outer"): increasing labels merged, others united and sorted
  by pandas' safe_sort (numbers before strings before missing values when
  they don't compare), or left unsorted where they can't be.
- union_indexes: the row labels of DataFrame(dict of Series), pandas'
  union_indexes.
"""

import warnings

import numpy as np

from ._pd_dtypes import STR, INTS, FLOATS, is_missing
from ._pd_datetime import DT, NaT

__all__ = ["check_scalar", "get_indexer", "join_outer", "union_indexes", "reindex_positions", "same_labels", "intersection",
           "safe_sort_index", "combined_axis"]


def _ns():
    from ._pd_index import Index, RangeIndex, DatetimeIndex
    return Index, RangeIndex, DatetimeIndex


def _dtype(index):
    return index._pd_column().dtype


def _is_bool_value(v):
    return isinstance(v, (bool, np.bool_))


def _real_numeric(d):
    return d in INTS or d in FLOATS


def _inferred_boolean(index):
    d = _dtype(index)
    if d == "bool":
        return True
    if d == "object" and len(index):
        return all(_is_bool_value(v) for v in index.tolist())
    return False


def comparable(index, target):
    """pandas' Index._should_compare: whether index's labels can equal any of
    target's."""
    if _inferred_boolean(target) and _real_numeric(_dtype(index)):
        return False
    if _inferred_boolean(index) and _real_numeric(_dtype(target)):
        return False
    return True


def check_scalar(index, key):
    """KeyError for a label of a type the index's engine refuses: pandas'
    numeric indexes take ints and floats (never a bool), a bool index only
    bools; other indexes look any label up."""
    d = _dtype(index)
    if _real_numeric(d):
        if _is_bool_value(key) or not isinstance(key, (int, float, np.integer, np.floating)):
            raise KeyError(key)
    elif d == "bool":
        if not _is_bool_value(key):
            raise KeyError(key)


def as_target(labels):
    """labels as an Index (pandas' ensure_index: a list stays flat)."""
    Index, _, _ = _ns()
    if isinstance(labels, Index):
        return labels
    return Index(list(labels), tupleize_cols=False)


def _lookup(index):
    _, _, DatetimeIndex = _ns()
    # (a DatetimeIndex parses each label as a time, as its own lookup does)
    return index._pd_positions if isinstance(index, DatetimeIndex) else index._pd_lookup


_NO_TIME = object()


def _is_time(v):
    from ._pd_datetime import Timestamp
    import datetime
    return v is NaT or isinstance(v, (Timestamp, datetime.datetime))


def _all_times(labs):
    # (pd.array's inference of object labels: times and NaT, with missing values, at least one time or NaT)
    present = [v for v in labs if v is NaT or not is_missing(v)]
    return bool(present) and all(_is_time(v) for v in present)


def _datetime_target(labs):
    """An object target's labels as a DatetimeIndex looks them up: pandas'
    _maybe_cast_listlike_indexer, which infers the target as pd.array does.
    Times and NaT with missing values (at least one time or NaT) are times,
    the missing values NaT; strings with missing values (at least one string)
    are parsed, all of them or none; else the labels compare as objects (only
    a time or NaT can match: _NO_TIME for the others)."""
    from ._pd_datetime import Timestamp
    miss = lambda v: v is not NaT and is_missing(v)  # noqa: E731
    if _all_times(labs):
        return [NaT if miss(v) else v for v in labs]
    present = [v for v in labs if not miss(v)]
    if present and all(isinstance(v, str) for v in present):
        try:
            return [NaT if miss(v) else Timestamp(v) for v in labs]
        except (ValueError, TypeError):
            pass
    return [v if _is_time(v) else _NO_TIME for v in labs]


def get_indexer(index, labels, rule=True):
    """Each label's position in index (a list for a repeated label), -1 where
    it has none; with rule, pandas' _should_compare first (a bool target and a
    numeric index never match)."""
    tgt = as_target(labels)
    labs = tgt.tolist()
    if rule and not comparable(index, tgt):
        return [-1] * len(labs)
    look = _lookup(index)
    obj = _dtype(index) == "object"
    _, _, DatetimeIndex = _ns()
    if isinstance(index, DatetimeIndex) and (_dtype(tgt) == "object" or _dtype(tgt) is STR):
        # (a str target too: pandas parses its strings all at once, so one that isn't a time leaves all unmatched)
        labs = _datetime_target(labs)
    out = []
    for lab in labs:
        if lab is _NO_TIME:
            out.append(-1)
            continue
        if lab is None and not obj:
            # (pandas' get_indexer: None is no label of a float, str or other typed index, though get_loc finds NaN)
            out.append(-1)
            continue
        try:
            out.append(look(lab))
        except (KeyError, TypeError):
            out.append(-1)
    return out


def same_labels(a, b):
    """pandas' Index.equals: the same length and equal labels, missing
    values matching (array_equivalent: None and NaN each other, NaT only
    NaT; a bool equals 0 or 1)."""
    if len(a) != len(b):
        return False
    av, bv = a.tolist(), b.tolist()
    if av == bv:
        return True
    for x, y in zip(av, bv):
        if is_missing(x) and is_missing(y):
            # (array_equivalent: NaT matches only NaT; None and NaN match each other)
            if (x is NaT) != (y is NaT):
                return False
            continue
        try:
            if not (x == y):
                return False
        except Exception:
            return False
    return True


def index_equals(a, b):
    """pandas' Index.equals as concat's other axis uses it: same_labels, and
    also a DatetimeIndex and an object Index whose labels pandas infers as
    times (times and NaT with missing values) where they are equal as times,
    each missing value NaT ([t, None] equals DatetimeIndex([t, NaT])). Only
    with a time among them: pandas' maybe_convert_objects leaves labels all
    NaT or missing as objects, so [NaT, None] equals no DatetimeIndex."""
    _, _, DatetimeIndex = _ns()
    if isinstance(a, DatetimeIndex) == isinstance(b, DatetimeIndex) or len(a) != len(b):
        return same_labels(a, b)
    d, o = (a, b) if isinstance(a, DatetimeIndex) else (b, a)
    labs = o.tolist()
    if _dtype(o) == "object" and all(is_missing(v) for v in labs):
        return not labs
    if same_labels(a, b):
        return True
    if _dtype(o) != "object" or not _all_times(labs):
        return False
    return same_labels(d, DatetimeIndex([NaT if is_missing(v) else v for v in labs]))


def reindex_positions(source, target):
    """The positions of target's labels in source, as pandas' Index.reindex
    gives them: None when the two are equal (the values kept as they are),
    ValueError for repeated labels otherwise, else get_indexer's (-1 where
    missing)."""
    if same_labels(source, target):
        return None
    if not source.is_unique:
        raise ValueError("cannot reindex on an axis with duplicate labels")
    return get_indexer(source, target)


# --- sorting, as pandas' safe_sort and Index.sort_values -----------------------

def _np_sorted(values):
    """values sorted as numpy's argsort sorts an object array: for up to 16
    values its insertion sort (so the first pair that doesn't compare raises
    the same TypeError), beyond that Python's sort. NaT compares only with
    times (pandas' NaT gives NotImplemented otherwise)."""
    from ._pd_datetime import is_time
    if any(v is NaT for v in values) and any(v is not NaT and not is_time(v) for v in values):
        raise TypeError("'<' not supported between instances of 'NaTType' and another type")
    if len(values) > 16:
        return sorted(values)
    out = list(values)
    for i in range(1, len(out)):
        v = out[i]
        j = i
        while j > 0 and v < out[j - 1]:
            out[j] = out[j - 1]
            j -= 1
        out[j] = v
    return out


def _is_int_value(v):
    return isinstance(v, (int, np.integer)) and not _is_bool_value(v)


def _is_float_value(v):
    return isinstance(v, (float, np.floating))


def _mixed_integer(values):
    """pandas' infer_dtype(values, skipna=False) == 'mixed-integer'."""
    if not values:
        return False
    if _is_int_value(values[0]):
        if all(_is_int_value(v) for v in values):
            return False
        if all(_is_int_value(v) or _is_float_value(v) for v in values):
            return False
        return True
    if _is_float_value(values[0]) and all(_is_int_value(v) or _is_float_value(v) for v in values):
        return False
    if isinstance(values[0], str) and all(isinstance(v, str) for v in values):
        return False
    if _is_bool_value(values[0]) and all(_is_bool_value(v) for v in values):
        return False
    return any(_is_int_value(v) for v in values)


def _sort_mixed(values):
    # (pandas' _sort_mixed: numbers, then strings, then missing values)
    strs = [v for v in values if isinstance(v, str)]
    nulls = [v for v in values if not isinstance(v, str) and is_missing(v)]
    nums = [v for v in values if not isinstance(v, str) and not is_missing(v)]
    return _np_sorted(nums) + _np_sorted(strs) + nulls


def _na_last(values):
    present = [v for v in values if not is_missing(v)]
    return sorted(present) + [v for v in values if is_missing(v)]


def safe_sort(values, dtype):
    """pandas' safe_sort of a union's labels; TypeError where they can't be
    sorted."""
    if dtype != "object":
        return _na_last(values)
    if _mixed_integer(values):
        return _sort_mixed(values)
    try:
        return _np_sorted(values)
    except TypeError:
        if values and isinstance(values[0], tuple):
            raise NotImplementedError("pandas: sorting labels that mix tuples with other values (pandas' lexsort of "
                                      "tuples) is not in Sagebrush's pandas 0.x subset") from None
        return _sort_mixed(values)


def sort_values(values, dtype):
    """pandas' Index.sort_values: missing values last, the rest sorted
    (TypeError where they don't compare)."""
    if dtype != "object":
        return _na_last(values)
    return _np_sorted([v for v in values if not is_missing(v)]) + [v for v in values if is_missing(v)]


def _maybe_try_sort(values, dtype, sort):
    if sort is False:
        return values
    try:
        return safe_sort(values, dtype)
    except TypeError as err:
        if sort is True:
            raise
        warnings.warn("%s, sort order is undefined for incomparable objects." % (err,), RuntimeWarning, stacklevel=4)
    return values


# --- unions and joins ---------------------------------------------------------

def common_dtype(da, db):
    """pandas' common dtype of two indexes' labels."""
    if da == db:
        return da
    if _real_numeric(da) and _real_numeric(db):
        return str(np.result_type(da, db))
    return "object"


def _union_dtype(a, b):
    # (pandas' _find_common_type_compat: an empty RangeIndex or object index takes the other's dtype)
    _, RangeIndex, _ = _ns()
    da, db = _dtype(a), _dtype(b)
    if not len(a) and (isinstance(a, RangeIndex) or da == "object"):
        return db
    if not len(b) and (isinstance(b, RangeIndex) or db == "object"):
        return da
    return common_dtype(da, db)


def _cast(index, dtype):
    """index's labels in dtype (an Index; a RangeIndex stays one in int64)."""
    Index, RangeIndex, _ = _ns()
    if _dtype(index) == dtype:
        return index
    labels = index.tolist()
    if dtype in FLOATS:
        labels = [float(v) for v in labels]
    return _make(labels, dtype, index.name)


def _make(labels, dtype, name):
    Index, _, _ = _ns()
    from ._pd_column import column_from
    from ._pd_column import Column
    if dtype == "object":
        return Index(Column("object", list(labels)), name=name)
    if dtype in INTS and dtype != "int64":
        return Index(Column(dtype, np.array(list(labels), dtype=dtype)), name=name)
    return Index(column_from(list(labels), dtype), name=name)


def _monotonic(index):
    vals = index.tolist()
    if any(is_missing(v) for v in vals):
        return False
    try:
        return all(vals[i] <= vals[i + 1] for i in range(len(vals) - 1))
    except TypeError:
        return False


def _libjoin(index):
    # (pandas' _can_use_libjoin: increasing labels, and not a RangeIndex)
    _, RangeIndex, _ = _ns()
    return not isinstance(index, RangeIndex) and _monotonic(index)


def _merge(lv, rv):
    """pandas' outer_join_indexer of two increasing lists: equal labels once
    (the left one); TypeError where two labels don't compare."""
    out = []
    i = j = 0
    while i < len(lv) and j < len(rv):
        a, b = lv[i], rv[j]
        if a == b:
            out.append(a)
            i += 1
            j += 1
        elif a < b:
            out.append(a)
            i += 1
        else:
            out.append(b)
            j += 1
    return out + lv[i:] + rv[j:]


def _infer_numeric(labels):
    """pandas' Index._with_infer of an object join's labels (no missing ones
    here): ints int64, ints and floats float64, bools bool, else object."""
    if not labels:
        return "object"
    if all(_is_bool_value(v) for v in labels):
        return "bool"
    if all(_is_int_value(v) and -2**63 <= v < 2**63 for v in labels):
        return "int64"
    if all(_is_int_value(v) and -2**63 <= v < 2**63 or _is_float_value(v) for v in labels):
        return "float64"
    return "object"


def _shallow(this, labels, dtype, name):
    """The union's labels as an index of this' kind: after a RangeIndex, a
    RangeIndex where integer labels are evenly spaced (one label: this' step)."""
    _, RangeIndex, _ = _ns()
    if isinstance(this, RangeIndex) and dtype == "int64" and labels:
        if len(labels) == 1:
            return RangeIndex(labels[0], labels[0] + this.step, this.step, name=name)
        d = labels[1] - labels[0]
        if d != 0 and all(labels[k + 1] - labels[k] == d for k in range(len(labels) - 1)):
            return RangeIndex(labels[0], labels[-1] + d, d, name=name)
    return _make(labels, dtype, name)


def _name(a, b):
    return a.name if a.name == b.name else None


def _union_with_duplicates(lv, rv):
    from ._pd_index import NAN_KEY as _NAN_KEY
    # (each label as many times as the side with more of it has it, in order of first appearance)
    def counts(vals):
        c = {}
        for v in vals:
            k = _NAN_KEY if is_missing(v) else v
            c[k] = c.get(k, 0) + 1
        return c
    lc, rc = counts(lv), counts(rv)
    out, seen = [], set()
    for v in lv + rv:
        k = _NAN_KEY if is_missing(v) else v
        if k in seen:
            continue
        seen.add(k)
        out.extend([v] * max(lc.get(k, 0), rc.get(k, 0)))
    return out


def _union_labels(this, that, sort):
    """pandas' Index._union of two indexes of one dtype: their labels."""
    lv, rv = this.tolist(), that.tolist()
    dtype = _dtype(this)
    if sort in (None, True) and (this.is_unique or that.is_unique) and _libjoin(this) and _libjoin(that):
        try:
            return _merge(lv, rv)
        except TypeError:
            known = set(lv)
            return lv + [x for x in rv if x not in known]
    if not that.is_unique:
        return _maybe_try_sort(_union_with_duplicates(lv, rv), dtype, sort)
    missing = [p for p, k in enumerate(get_indexer(this, that)) if k == -1]
    return _maybe_try_sort(lv + [rv[p] for p in missing], dtype, sort)


def union(this, that, sort=None):
    """pandas' Index.union(that, sort)."""
    if _dtype(this) != _dtype(that):
        dtype = _union_dtype(this, that)
        return union(_cast(this, dtype), _cast(that, dtype), sort)
    dtype = _dtype(this)
    name = _name(this, that)
    if not len(that) or same_labels(this, that):
        if sort is True:
            return _make(sort_values(this.tolist(), dtype), dtype, name)
        return _renamed(this, name)
    if not len(this):
        if sort is True:
            return _make(sort_values(that.tolist(), dtype), dtype, name)
        return _renamed(that, name)
    return _shallow(this, _union_labels(this, that, sort), dtype, name)


def _taken_sorted(index):
    """index with its labels in increasing order (TypeError where they don't
    compare), as pandas' join of an empty index takes it."""
    if _monotonic(index):
        return index
    vals = index.tolist()
    if _dtype(index) == "object":
        return _make(sort_values(vals, "object"), "object", index.name)
    present = [p for p in range(len(vals)) if not is_missing(vals[p])]
    order = sorted(present, key=lambda p: vals[p]) + [p for p in range(len(vals)) if is_missing(vals[p])]
    return index._pd_take(order)


def join_outer(left, right):
    """The labels two Series (or frames) align on, pandas' Index.join(how=
    "outer") with both indexes unique and unequal: left itself where its
    labels are the result, in order (pandas keeps the left operand's index
    then), else the joined Index."""
    _, RangeIndex, _ = _ns()
    if not len(left) or not len(right):
        try:
            if isinstance(left, RangeIndex) and not isinstance(right, RangeIndex) and _dtype(right) in INTS:
                right = _shallow(left, right.tolist(), "int64", right.name)
            if len(right):
                if isinstance(right, RangeIndex) and not isinstance(left, RangeIndex) and _dtype(left) in INTS:
                    left = _shallow(right, left.tolist(), "int64", left.name)
                return _taken_sorted(right)
            return _taken_sorted(left)
        except TypeError:
            pass
    this, that = left, right
    if _dtype(left) != _dtype(right):
        dtype = _union_dtype(left, right)
        this, that = _cast(left, dtype), _cast(right, dtype)
    dtype = _dtype(this)
    if _monotonic(this) and _monotonic(that):
        if _libjoin(this) and _libjoin(that):
            try:
                merged = _merge(this.tolist(), that.tolist())
            except TypeError:
                merged = None
            if merged is not None:
                if _same_order(merged, this.tolist()):
                    return left
                if _same_order(merged, that.tolist()):
                    return _renamed(that, left.name)
                return _make(merged, _infer_numeric(merged) if dtype == "object" else dtype, left.name)
        elif isinstance(this, RangeIndex) and (isinstance(that, RangeIndex) or dtype == "int64"):
            return _renamed(union(this, that, None), left.name)
    if same_labels(this, that) and _monotonic(this):
        return left
    try:
        out = union(this, that, True)
    except TypeError:
        out = union(this, that, None)
        try:
            out = _make(safe_sort(out.tolist(), dtype), dtype, out.name)
        except TypeError:
            pass
    return _renamed(out, left.name)


def _renamed(index, name):
    if index.name == name:
        return index
    out = index.copy()
    out.name = name
    return out


def _same_order(a, b):
    return len(a) == len(b) and all(x is y or x == y for x, y in zip(a, b))


def _empty_of(index, name):
    # (index[:0]: a RangeIndex keeps its start and step)
    _, RangeIndex, _ = _ns()
    if isinstance(index, RangeIndex):
        r = range(index.start, index.stop, index.step)[:0]
        return RangeIndex(r.start, r.stop, r.step, name=name)
    return _renamed(index._pd_take([]), name)


def _range_intersection(a, b, name):
    # (pandas' RangeIndex._intersection: the common labels of two ranges, a range)
    _, RangeIndex, _ = _ns()
    ra, rb = range(a.start, a.stop, a.step), range(b.start, b.stop, b.step)
    first = ra[::-1] if ra.step < 0 else ra
    second = rb[::-1] if rb.step < 0 else rb
    low, high = max(first.start, second.start), min(first.stop, second.stop)
    out = range(0, 0)
    if high > low:
        # (pandas' linear Diophantine solution: the common labels' step, and the first one at or above low)
        g, s, _ = _extended_gcd(first.step, second.step)
        if (first.start - second.start) % g == 0:
            tmp_start = first.start + (second.start - first.start) * first.step // g * s
            step = first.step * second.step // g
            # (pandas' min_fitting_element)
            no_steps = -(-(low - tmp_start) // abs(step))
            out = range(tmp_start + abs(step) * no_steps, high, step)
            if (ra.step < 0 and rb.step < 0) is not (out.step < 0):
                out = out[::-1]
    return RangeIndex(out.start, out.stop, out.step, name=name)


def _extended_gcd(a, b):
    # (pandas' RangeIndex._extended_gcd: gcd, and s, t with a*s + b*t == gcd)
    s, old_s = 0, 1
    t, old_t = 1, 0
    r, old_r = b, a
    while r:
        quotient = old_r // r
        old_r, r = r, old_r - quotient * r
        old_s, s = s, old_s - quotient * s
        old_t, t = t, old_t - quotient * t
    return old_r, old_s, old_t


def intersection(this, that, sort=False):
    """pandas' Index.intersection(that, sort)."""
    name = _name(this, that)
    _, RangeIndex, _ = _ns()
    if index_equals(this, that):
        out = this if this.is_unique else _make(_unique(this.tolist(), _dtype(this) == "object"), _dtype(this), None)
        out = _renamed(out, name)
        if sort is True:
            out = _make(sort_values(out.tolist(), _dtype(out)), _dtype(out), name)
        return out
    if not len(this) or not len(that):
        dtype = _union_dtype(this, that)
        if _dtype(this) == dtype:
            return _empty_of(this if not len(this) else that, name)
        return _make([], dtype, name)
    if not comparable(this, that):
        return _make([], "object", name)
    if _dtype(this) != _dtype(that):
        dtype = _union_dtype(this, that)
        return intersection(_cast(this, dtype), _cast(that, dtype), sort)
    if isinstance(this, RangeIndex) and isinstance(that, RangeIndex):
        return _range_intersection(this, that, name)
    dtype = _dtype(this)
    if _libjoin(this) and _libjoin(that):
        # (pandas' inner_indexer of two increasing indexes: the common labels, once each; where two labels don't
        # compare, pandas falls back to get_indexer)
        lv, rv = this.tolist(), that.tolist()
        out, i, j = [], 0, 0
        try:
            while i < len(lv) and j < len(rv):
                if lv[i] == rv[j]:
                    if not out or not (out[-1] == lv[i]):
                        out.append(lv[i])
                    i += 1
                elif lv[i] < rv[j]:
                    i += 1
                else:
                    j += 1
        except TypeError:
            out = None
        if out is not None:
            return _make(out, dtype, name)
    obj = dtype == "object"
    left = _unique(this.tolist(), obj)
    hits = get_indexer(_make(left, dtype, None), _make(_unique(that.tolist(), obj), dtype, None))
    taken = [k for k in hits if k != -1]
    if sort is not True:
        taken.sort()
    labels = [left[k] for k in taken]
    if sort is not False:
        labels = _maybe_try_sort(labels, dtype, sort)
    return _shallow(this, labels, dtype, name)


def safe_sort_index(index):
    """pandas' safe_sort_index: index sorted by safe_sort (its dtype and name
    kept), as it is where increasing or where its labels don't sort."""
    if _monotonic(index):
        return index
    dtype = _dtype(index)
    try:
        labels = safe_sort(index.tolist(), dtype)
    except (TypeError, NotImplementedError):
        return index
    if dtype in FLOATS or dtype in INTS:
        _, RangeIndex, _ = _ns()
        if isinstance(index, RangeIndex):
            return _shallow(index, labels, dtype, index.name)
    return _make(labels, dtype, index.name)


def combined_axis(indexes, intersect, sort):
    """pandas' get_objs_combined_axis, the other axis of concat: the distinct
    index objects' intersection (intersect) or union (pandas' union_indexes
    with sort=False), then sorted by safe_sort_index where sort; and whether
    all the indexes are equal (then the objects aren't reindexed)."""
    distinct, ids = [], set()
    for ix in indexes:
        if id(ix) not in ids:
            ids.add(id(ix))
            distinct.append(ix)
    if len(distinct) == 1:
        out, all_equal = distinct[0], True
    elif intersect:
        out = distinct[0]
        for ix in distinct[1:]:
            out = intersection(out, ix)
        all_equal = False
    else:
        # (sort="dti": all DatetimeIndex, concat's default, united with sort=None as pandas 3.1 does)
        out, all_equal = union_indexes(distinct, sort=sort == "dti", report=True)
    if sort is True:
        out = safe_sort_index(out)
        all_equal = False
    return out, all_equal


def union_indexes(indexes, sort=True, report=False):
    """The row labels of DataFrame(dict of Series) (pandas' union_indexes with
    sort=True): all equal, the first; all plain Index objects, the first's
    distinct labels then the others' new ones, sorted (TypeError where they
    don't compare); otherwise one Index.union after another. With report,
    also whether all are equal."""
    Index, _, _ = _ns()
    first = indexes[0]
    if len(indexes) == 1:
        return (first, True) if report else first
    if all(type(ix) is Index for ix in indexes):
        equal = all(same_labels(ix, first) for ix in indexes[1:])
        if equal:
            out = first
        else:
            dtype = _dtype(first)
            for ix in indexes[1:]:
                dtype = common_dtype(dtype, _dtype(ix))
            inds = [_cast(ix, dtype) for ix in indexes]
            obj = dtype == "object"
            seen = _unique(inds[0].tolist(), obj)
            known = _make(seen, dtype, None)
            # (pandas appends the others into an Index that infers its dtype again: object ints are int64 there, which
            # an object index of bools then never matches)
            other = [v for ix in inds[1:] for v in ix.tolist()]
            tgt = as_target(other)
            if obj and any(is_missing(v) for v in other) and not all(
                    isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, (bool, np.bool_)) or
                    v is None for v in other) and _dtype(tgt) is not STR:
                # (pandas' Index._with_infer makes only numbers (None and NaN among them) numeric again, and strings
                # with missing values a str index (NaN all of them): otherwise None, NaN and NaT among them stay three
                # labels, as given)
                from ._pd_column import Column
                tgt = Index(Column("object", list(other)))
            hits = get_indexer(known, tgt)
            # (the new labels as that Index holds them: [1, None] are 1.0 and NaN there)
            diff = _unique([v for v, k in zip(tgt.tolist(), hits) if k == -1], obj)
            labels = seen + diff
            if obj and diff and _all_times(labels):
                # (pandas appends the new labels to the first's into an Index that infers its labels again: times and
                # NaT with missing values are a DatetimeIndex, each missing value NaT; with no new labels the first's
                # distinct labels stay as they are)
                labels = sort_values(labels, dtype) if sort else labels
                _, _, DatetimeIndex = _ns()
                out = DatetimeIndex([NaT if is_missing(v) else v for v in labels])
            else:
                if obj and diff:
                    # (pandas appends them to the first's labels into an Index that infers its dtype again)
                    dtype = _dtype(as_target(labels))
                labels = sort_values(labels, dtype) if sort else labels
                out = _make(labels, dtype, None)
        names = [ix.name for ix in indexes]
        name = names[0] if all(n == names[0] for n in names[1:]) else None
        out = _renamed(out, name)
        return (out, equal) if report else out
    out = first
    for ix in indexes[1:]:
        out = union(out, ix, None if sort else False)
    return (out, False) if report else out


def _unique(vals, obj=False):
    # (obj: labels of an object index, whose None, NaN and NaT are three labels)
    from ._pd_index import _key
    out, seen, nan = [], set(), set()
    for v in vals:
        if is_missing(v):
            k = _key(v, obj)
            if k not in nan:
                nan.add(k)
                out.append(v)
            continue
        if v in seen:
            continue
        seen.add(v)
        out.append(v)
    return out
