"""pd.isna and pd.notna (plan-pandas-m1-r1 §0)."""

import numpy as np

from ._pd_dtypes import is_missing, unzero, tuple_key

__all__ = ["isna", "notna", "isnull", "notnull", "concat", "melt"]


def isna(obj):
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    from ._pd_index import Index
    if isinstance(obj, (Series, DataFrame)):
        return obj.isna()
    if isinstance(obj, Index):
        return obj._pd_column().isna()
    if isinstance(obj, np.ndarray) and obj.ndim:
        if str(obj.dtype) in ("float64", "float32"):
            return obj != obj
        return np.zeros(obj.shape, dtype=bool)
    if isinstance(obj, (list, tuple)):
        return np.array([is_missing(v) for v in obj], dtype=bool)
    return is_missing(unzero(obj))


def notna(obj):
    r = isna(obj)
    if isinstance(r, bool):
        return not r
    return ~r


isnull = isna
notnull = notna


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


# (concat's sort and copy when not given)
_NO_DEFAULT = object()


def _axis_number(axis):
    if axis in (0, "index", "rows"):
        return 0
    if axis in (1, "columns"):
        return 1
    raise ValueError("No axis named %s for object type DataFrame" % (axis,))


def concat(objs, *, axis=0, join="outer", ignore_index=False, keys=None, levels=None, names=None,
           verify_integrity=False, sort=_NO_DEFAULT, copy=_NO_DEFAULT, union_categories=False):
    """Series and DataFrames end to end (axis=0: their rows, the union of
    their columns, or the shared ones with join='inner') or side by side
    (axis=1: their columns, aligned on the union or the intersection of
    their row labels), with pandas 3.1's dtype rules (see _pd_combine)."""
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    if isinstance(objs, dict) or keys is not None or levels is not None or names is not None:
        raise _unsupported("concat(a dict, keys=, levels=, names=) (a MultiIndex)")
    if union_categories:
        raise _unsupported("concat(union_categories=)")
    if copy is not _NO_DEFAULT:
        import warnings
        from .errors import Pandas4Warning
        warnings.warn("The copy keyword is deprecated and will be removed in a future version. Copy-on-Write is active in "
                      "pandas since 3.0 which utilizes a lazy copy mechanism that defers copies until necessary. Use "
                      ".copy() to make an eager copy if necessary.", Pandas4Warning, stacklevel=2)
    if isinstance(objs, (Series, DataFrame, str)):
        raise TypeError('first argument must be an iterable of pandas objects, you passed an object of type "%s"' % type(objs).__name__)
    objs = list(objs)
    if not objs:
        raise ValueError("No objects to concatenate")
    objs = [o for o in objs if o is not None]
    if not objs:
        raise ValueError("All objects passed were None")
    for o in objs:
        if not isinstance(o, (Series, DataFrame)):
            raise TypeError("cannot concatenate object of type '%s'; only Series and DataFrame objs are valid" % (type(o),))
    ax = _axis_number(axis)
    if join not in ("inner", "outer"):
        raise ValueError("Only can inner (intersect) or outer (union) join the other axis")
    # (a union of times on the other axis: pandas 3 sorts it unless sort=False is given, and sorts even equal indexes
    # when sort=True is; None when sort isn't given)
    time_sort = None if sort is _NO_DEFAULT else bool(sort)
    sort = False if sort is _NO_DEFAULT else bool(sort)
    if ax == 0:
        out = _concat_rows(objs, join, ignore_index, sort)
        if verify_integrity:
            _verify(out.index)
        return out
    if verify_integrity and not ignore_index:
        # (pandas checks the columns for overlaps before it joins the rows)
        _verify(_side_labels(objs))
    out = _concat_columns(objs, join, ignore_index, sort, time_sort)
    if isinstance(out, DataFrame) and len(objs) > 1:
        # (pandas puts the pieces side by side without consolidating them: each piece's blocks kept, a Series a
        # block of its own)
        groups, base = [], 0
        for o in objs:
            g = o._pd_groups() if isinstance(o, DataFrame) else (0,)
            groups.extend(base + k for k in g)
            base += max(g) + 1 if g else 0
        out._pd_set_groups(groups)
    if verify_integrity:
        _verify(out.columns)
    return out


def _side_labels(objs):
    # (the columns a side-by-side concat makes: a frame's own, a Series' name, or 0, 1, ... for unnamed ones)
    from ._pd_frame import DataFrame
    from ._pd_index import Index
    labels, unnamed = [], 0
    for o in objs:
        if isinstance(o, DataFrame):
            labels.extend(o.columns.tolist())
        elif o.name is None:
            labels.append(unnamed)
            unnamed += 1
        else:
            labels.append(o.name)
    return Index(labels)


def _verify(index):
    from ._pd_index import Index
    seen, dups = {}, {}
    for lab in index.tolist():
        k = tuple_key(lab)
        if k in seen:
            dups.setdefault(k, lab)
        seen[k] = True
    if dups:
        raise ValueError("Indexes have overlapping values: %r" % (Index(list(dups.values())),))


def _join_blocks(parts):
    """CB.join_columns of frames' columns, as pandas joins their blocks: ints
    and bools after a number or a bool are numpy's concatenate (int64 with
    bool is int64), and a frame without the column (its number of rows
    instead) has missing values' dtype even with no rows."""
    from ._pd_column import Column
    from ._pd_dtypes import INTS, FLOATS
    from . import _pd_combine as CB
    cols = [p for p in parts if isinstance(p, Column)]
    ds = [c.dtype for c in cols]
    d = None
    if len(cols) < len(parts):
        if cols and not any(p for p in parts if not isinstance(p, Column)):
            parts, d = cols, CB.join_dtype(ds, True)
    elif "bool" in ds and any(x != "bool" for x in ds) and (ds[0] == "bool" or ds[0] in INTS or ds[0] in FLOATS) \
            and all(x == "bool" or x in INTS for x in ds[1:]):
        d = str(np.result_type(*ds))
    if d in INTS or d in FLOATS:
        parts = [Column(d, c._pd_values.astype(d)) for c in parts]
    elif d == "object":
        parts = [Column(d, c.tolist()) for c in parts]
    return CB.join_columns(parts)


def _concat_rows(objs, join, ignore_index, sort):
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    from ._pd_index import Index, default_index
    from . import _pd_combine as CB
    if all(isinstance(o, Series) for o in objs):
        col = CB.join_columns([o._pd_col for o in objs])
        index = default_index(len(col)) if ignore_index else CB.join_indexes([o.index for o in objs])
        names = [o.name for o in objs]
        return Series._pd_new(col, index, names[0] if all(n == names[0] for n in names[1:]) else None)
    # (a Series among frames is one column, named after it or 0)
    frames = [o if isinstance(o, DataFrame) else
              DataFrame._pd_new([o._pd_col.copy()], Index([0 if o.name is None else o.name]), o.index.copy()) for o in objs]
    labels = CB.join_labels([f.columns for f in frames], join, sort)
    if labels is None:
        columns = frames[0].columns.copy()
        columns._pd_name = CB.common_name([f.columns for f in frames])
        cols = [_join_blocks([f._pd_cols[j] for f in frames]) for j in range(len(frames[0]._pd_cols))]
    else:
        columns = labels
        cols = []
        # (a frame whose columns equal the joined ones (Index.equals, None against a float NaN too) keeps them by
        # position, as pandas reindexes no piece whose axis equals the result)
        same = [f.columns.equals(labels) for f in frames]
        for j, lab in enumerate(labels.tolist()):
            parts = []
            for f, kept in zip(frames, same):
                if kept:
                    parts.append(f._pd_cols[j])
                    continue
                try:
                    p = CB.label_position(f.columns, lab)
                except KeyError:
                    # (a frame with neither rows nor columns is left out, as pandas filters it)
                    if len(f) or f._pd_cols:
                        parts.append(len(f))
                    continue
                if isinstance(p, list):
                    raise _unsupported("concat of frames with a repeated column label")
                parts.append(f._pd_cols[p])
            cols.append(_join_blocks(parts))
    n = sum(len(f) for f in frames)
    index = default_index(n) if ignore_index else CB.join_indexes([f.index for f in frames])
    return DataFrame._pd_new(cols, columns if isinstance(columns, Index) else Index(columns), index)


def _concat_columns(objs, join, ignore_index, sort, time_sort=None):
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    from ._pd_index import Index, DatetimeIndex, default_index
    from . import _pd_combine as CB
    series = all(isinstance(o, Series) for o in objs)
    times = None
    if all(isinstance(o.index, DatetimeIndex) for o in objs):
        times = _time_rows([o.index for o in objs], join, time_sort, series)
    if times is not None:
        rows = index = times
    else:
        rows = CB.join_labels([o.index for o in objs], join, sort, series=series)
        # (equal indexes: the first one's labels, named as all of them, pandas' common name)
        index = objs[0].index.copy() if rows is None else rows
        if rows is None:
            index._pd_name = CB.common_name([o.index for o in objs])
    if times is not None:
        # (a piece to reindex with a repeated label is refused before any column, a frame without columns too)
        for o in objs:
            if not o.index.equals(index) and not o.index.is_unique:
                _refuse_repeats(series)
    cols, labels = [], []
    unnamed = 0
    for o in objs:
        if isinstance(o, DataFrame):
            pieces = [(lab, c) for lab, c in zip(o.columns.tolist(), o._pd_cols)]
        else:
            if o.name is None:
                lab, unnamed = unnamed, unnamed + 1
            else:
                lab = o.name
            pieces = [(lab, o._pd_col)]
        for lab, c in pieces:
            labels.append(lab)
            # (a piece whose index equals the joined one (Index.equals, None against a float NaN too) keeps its rows by
            # position, as pandas reindexes no piece whose axis equals the result)
            cols.append(c.copy() if rows is None or o.index.equals(index) else _aligned(c, o.index, index))
    columns = default_index(len(cols)) if ignore_index else Index(labels)
    return DataFrame._pd_new(cols, columns, index)


def _refuse_repeats(series):
    # (pandas' refusal to reindex a repeated label: Series through reindex, frames through their indexer)
    if series:
        raise ValueError("cannot reindex on an axis with duplicate labels")
    from .errors import InvalidIndexError
    raise InvalidIndexError("Reindexing only valid with uniquely valued Index objects")


def _time_rows(indexes, how, time_sort, series):
    """concat's row labels when every piece has a DatetimeIndex, as pandas
    3's union of times (issue #19254), or None for the general joins.
    time_sort is None when sort isn't given, else the sort asked.
    - inner: indexes all equal (Index.equals), none empty: the first;
      else a repeated label anywhere is refused (ValueError for Series,
      InvalidIndexError for frames), and otherwise the general joins;
    - outer: pandas' union of each index in turn (_union_times; an empty
      one adds nothing);
    - sort=True: the union sorted, NaT last; sort=False: unsorted;
    - sort not given: unsorted where sorting can't change it (_presorted),
      else each union in turn sorted, as Index.union(sort=None), but for
      an equal or empty operand."""
    from ._pd_index import DatetimeIndex
    from . import _pd_combine as CB
    full = [ix for ix in indexes if len(ix)]
    if not full:
        return None
    first = full[0]
    equal = all(first.equals(ix) for ix in full[1:])
    if how == "inner":
        if not (equal and len(full) == len(indexes)):
            if any(not ix.is_unique for ix in indexes):
                _refuse_repeats(series)
            return None
    each = time_sort is None and not _presorted(indexes)
    labels = list(first.tolist())
    for ix in full[1:]:
        right = ix.tolist()
        if _time_keys(right) == _time_keys(labels):
            # (equal: the left one as it is, Index.union's first check)
            continue
        labels = _union_times(labels, right)
        if each:
            labels = _time_sorted(labels)
    if time_sort:
        labels = _time_sorted(labels)
    return DatetimeIndex(labels, name=CB.common_name(indexes))


def _time_sorted(labels):
    from ._pd_datetime import NaT
    return sorted(v for v in labels if v is not NaT) + [v for v in labels if v is NaT]


def _presorted(indexes):
    # (pandas 3.1's concat, sort not given: sorting can't change the union when each non-empty index next to a
    # non-empty one is increasing and ends at or before the next one's start, and the last index is increasing;
    # NaT is in no order)
    from ._pd_datetime import NaT

    def increasing(vals):
        return all(v is not NaT for v in vals) and all(x <= y for x, y in zip(vals, vals[1:]))
    vals = [ix.tolist() for ix in indexes]
    for prev, cur in zip(vals, vals[1:]):
        if prev and cur and not (increasing(prev) and prev[-1] is not NaT and cur[0] is not NaT and prev[-1] <= cur[0]):
            return False
    return increasing(vals[-1])


def _time_keys(labels):
    from ._pd_datetime import NaT
    return [_NAT_KEY if v is NaT else v for v in labels]


def _union_times(left, right):
    # (pandas' Index._union of two indexes' labels, unsorted: where the right one repeats a label, union_with_duplicates
    # (each label in order of first appearance, left then right, as often as the side that has it most, together);
    # else the left's labels, then the right's it lacks)
    from ._pd_datetime import NaT
    key = lambda v: _NAT_KEY if v is NaT else v
    rkeys = _time_keys(right)
    if len(set(rkeys)) < len(rkeys):
        order, first, most = [], {}, {}
        for side in (left, right):
            count = {}
            for v in side:
                k = key(v)
                count[k] = count.get(k, 0) + 1
                if k not in first:
                    first[k] = v
                    order.append(k)
            for k, n in count.items():
                most[k] = max(most.get(k, 0), n)
        return [first[k] for k in order for _ in range(most[k])]
    have = set(key(v) for v in left)
    return list(left) + [v for v in right if key(v) not in have]


_NAT_KEY = object()


def _aligned(col, old, new):
    # (col, labelled by old, at the labels of new: missing values where old hasn't one; a repeated NaT is looked up as
    # any label, missing)
    from ._pd_column import column_from
    from . import _pd_combine as CB
    positions = []
    for lab in new.tolist():
        try:
            p = CB.label_position(old, lab)
        except KeyError:
            positions.append(None)
            continue
        if isinstance(p, list):
            from .errors import InvalidIndexError
            raise InvalidIndexError("Reindexing only valid with uniquely valued Index objects")
        positions.append(p)
    if all(p is not None for p in positions):
        return col.take(positions)
    # (a float column keeps its dtype, NaN being one of its values: float32 stays float32, as pandas's)
    from ._pd_dtypes import FLOATS
    return column_from(col.reindexed(positions), col.dtype if col.dtype in FLOATS else None)


def melt(frame, id_vars=None, value_vars=None, var_name=None, value_name="value", col_level=None, ignore_index=True):
    """pd.melt: DataFrame.melt of frame."""
    from ._pd_frame import DataFrame
    if not isinstance(frame, DataFrame):
        raise _unsupported("melt of a %s" % type(frame).__name__)
    return frame.melt(id_vars=id_vars, value_vars=value_vars, var_name=var_name, value_name=value_name,
                      col_level=col_level, ignore_index=ignore_index)
