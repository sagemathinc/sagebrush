"""pd.isna and pd.notna (plan-pandas-m1-r1 §0)."""

import numpy as np

from ._pd_dtypes import is_missing

__all__ = ["isna", "notna", "isnull", "notnull", "concat", "melt"]


def isna(obj):
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    from ._pd_index import Index
    if isinstance(obj, (Series, DataFrame)):
        return obj.isna()
    if isinstance(obj, Index):
        return obj._pd_column().isna()
    if isinstance(obj, np.ndarray):
        if str(obj.dtype) in ("float64", "float32"):
            return obj != obj
        return np.zeros(obj.shape, dtype=bool)
    if isinstance(obj, (list, tuple)):
        return np.array([is_missing(v) for v in obj], dtype=bool)
    return is_missing(obj)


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
    dti = False
    if sort is _NO_DEFAULT:
        sort = False
        if not all(isinstance(o, Series) for o in objs) or ax == 1:
            dti = _sorts_by_default(objs, ax, join == "inner")
    else:
        sort = bool(sort)
    if join == "outer" and all(isinstance(o, DataFrame) for o in objs):
        # (pandas' _get_sample_object: frames with no rows and no columns are left out, unless all are)
        kept = [o for o in objs if len(o) or len(o.columns)]
        if kept:
            objs = kept
    if ax == 0:
        out = _concat_rows(objs, join, ignore_index, "dti" if dti else sort)
        if verify_integrity:
            _verify(out.index)
    else:
        out = _concat_columns(objs, join, ignore_index, "dti" if dti else sort)
        if verify_integrity:
            _verify(out.columns)
    if dti:
        from ._pd_align import union_indexes
        if not union_indexes(_other_axes(objs, ax), sort=False).equals(out.index if ax == 1 else out.columns):
            import warnings
            from .errors import Pandas4Warning
            warnings.warn("Sorting by default when concatenating all DatetimeIndex is deprecated.  In the future, pandas "
                          "will respect the default of `sort=False`. Specify `sort=True` or `sort=False` to silence this "
                          "message. If you see this warnings when not directly calling concat, report a bug to pandas.",
                          Pandas4Warning, stacklevel=2)
    return out


def _other_axes(objs, ax):
    from ._pd_frame import DataFrame
    from ._pd_index import Index
    if ax == 1:
        return [o.index for o in objs]
    return [o.columns if isinstance(o, DataFrame) else Index([o.name], tupleize_cols=False) for o in objs]


def _sorts_by_default(objs, ax, intersect):
    # (pandas 3.1's concat without sort=: the union of other axes that are all DatetimeIndex is sorted, with a
    # deprecation warning, unless sorting can't change it)
    from ._pd_index import DatetimeIndex
    from ._pd_align import _monotonic
    axes = _other_axes(objs, ax)
    if intersect or any(not isinstance(ix, DatetimeIndex) for ix in axes):
        return False
    pairs = list(zip(axes, axes[1:]))
    if all(a is b for a, b in pairs):
        return False
    if all(a.tolist()[-1] <= b.tolist()[0] and _monotonic(a) for a, b in pairs if len(a) and len(b)) and _monotonic(axes[-1]):
        return False
    return True


def _verify(index):
    from ._pd_index import Index
    seen, dups = {}, {}
    for lab in index.tolist():
        if lab in seen:
            dups[lab] = True
        seen[lab] = True
    if dups:
        raise ValueError("Indexes have overlapping values: %r" % (Index(list(dups), tupleize_cols=False),))


def _concat_rows(objs, join, ignore_index, sort):
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    from ._pd_index import Index, default_index
    from . import _pd_combine as CB
    from ._pd_align import combined_axis
    if all(isinstance(o, Series) for o in objs):
        col = CB.join_columns([o._pd_col for o in objs])
        index = default_index(len(col)) if ignore_index else CB.join_indexes([o.index for o in objs])
        names = [o.name for o in objs]
        return Series._pd_new(col, index, names[0] if all(n == names[0] for n in names[1:]) else None)
    # (a Series among frames is one column, named after it or 0)
    frames = [o if isinstance(o, DataFrame) else
              DataFrame._pd_new([o._pd_col.copy()], Index([0 if o.name is None else o.name], tupleize_cols=False), o.index.copy()) for o in objs]
    # (pandas' get_objs_combined_axis: the columns' union or intersection, each frame's columns then taken by
    # get_indexer where they differ)
    columns, all_equal = combined_axis([f.columns for f in frames], join == "inner", sort)
    takes = [None if all_equal else _indexer(f.columns, columns) for f in frames]
    cols = []
    for j in range(len(columns)):
        parts = []
        for f, t in zip(frames, takes):
            p = j if t is None else t[j]
            parts.append(len(f) if p < 0 else f._pd_cols[p])
        cols.append(CB.join_columns(parts, frames=True))
    n = sum(len(f) for f in frames)
    index = default_index(n) if ignore_index else CB.join_indexes([f.index for f in frames])
    return DataFrame._pd_new(cols, columns.copy(), index)


def _indexer(old, new):
    # (pandas' concat: old's positions of new's labels, None where the two are equal; InvalidIndexError for repeated
    # labels otherwise)
    from ._pd_align import get_indexer, index_equals
    if index_equals(new, old):
        return None
    if not old.is_unique:
        from .errors import InvalidIndexError
        raise InvalidIndexError("Reindexing only valid with uniquely valued Index objects")
    return get_indexer(old, new)


def _reindexer(old, new):
    # (pandas' Series.reindex where old doesn't equal new (index_equals: a DatetimeIndex never equals object labels all
    # NaT or missing): ValueError for repeated labels, else get_indexer's positions)
    from ._pd_align import get_indexer
    if not old.is_unique:
        raise ValueError("cannot reindex on an axis with duplicate labels")
    return get_indexer(old, new)


def _concat_columns(objs, join, ignore_index, sort):
    from ._pd_frame import DataFrame
    from ._pd_series import _filled_take
    from ._pd_index import Index, default_index
    from ._pd_align import combined_axis, index_equals
    index, all_equal = combined_axis([o.index for o in objs], join == "inner", sort)
    mixed = any(isinstance(o, DataFrame) for o in objs)
    cols, labels = [], []
    unnamed = 0
    for o in objs:
        if isinstance(o, DataFrame):
            # (pandas' concatenate_managers: get_indexer where the labels differ)
            t = None if all_equal else _indexer(o.index, index)
            pieces = [(lab, c) for lab, c in zip(o.columns.tolist(), o._pd_cols)]
        else:
            # (pandas' DataFrame(dict of Series, index=): each Series reindexed, ValueError for repeated labels; among
            # frames a Series is a frame of one column, taken by get_indexer)
            if mixed:
                t = None if all_equal else _indexer(o.index, index)
            else:
                t = None if o.index is index or index_equals(o.index, index) else _reindexer(o.index, index)
            if o.name is None:
                lab, unnamed = unnamed, unnamed + 1
            else:
                lab = o.name
            pieces = [(lab, o._pd_col)]
        for lab, c in pieces:
            labels.append(lab)
            cols.append(c.copy() if t is None else _filled_take(c, t))
    columns = default_index(len(cols)) if ignore_index else Index(labels, tupleize_cols=False)
    return DataFrame._pd_new(cols, columns, index.copy())


def melt(frame, id_vars=None, value_vars=None, var_name=None, value_name="value", col_level=None, ignore_index=True):
    """pd.melt: DataFrame.melt of frame."""
    from ._pd_frame import DataFrame
    if not isinstance(frame, DataFrame):
        raise _unsupported("melt of a %s" % type(frame).__name__)
    return frame.melt(id_vars=id_vars, value_vars=value_vars, var_name=var_name, value_name=value_name,
                      col_level=col_level, ignore_index=ignore_index)
