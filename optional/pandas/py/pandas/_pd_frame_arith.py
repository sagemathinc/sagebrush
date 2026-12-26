"""DataFrame arithmetic (+ - * / // % ** and their reflections, divmod,
unary -, +, abs, and the named methods with axis and fill_value), as pandas
3.1 computes it: column by column with Series arithmetic, so the dtypes,
weak scalars and division by zero are the Series' (_pd_arith). Unlike a
Series' named methods, a frame's keep pandas' zero-division masks, except
where they fill: fill_value with a list-like, a 2-D array, a Series or a
frame calls numpy's op on the filled arrays (pandas' _combine_frame).

- a number (or a 0-d array) is a weak scalar for every column; a named
  method leaves a 0-d array a numpy scalar of its own dtype (strong);
- a list, tuple, range, Index or 1-D array is a row of values for the
  columns (axis='columns') or a column for the rows (axis='index'), as a
  Series of its inferred dtype (an Index's own): an array, not a weak
  scalar (int8 + [3] is int64, float32 + [2.5] float64); a range or a
  tuple warns as pandas does;
- a 2-D array of the frame's shape, or (rows, 1), is broadcast to it; a
  (1, columns) one is a row, or with axis='index' a column for the rows;
- a Series lines up with the columns (axis='columns', the default; the
  same labels in another order put both in sorted order) or, with
  axis='index', with the rows, aligned as Series arithmetic aligns;
- another frame lines up on both axes: rows on the outer join of their
  labels when they differ, each column with the other's column of that
  label (a zero-column frame's rows: pandas' outer join, repeated labels
  included).

pandas computes a frame pair whose column sets differ on their shared columns
and then reindexes, giving the added all-missing columns a dtype that depends
on its internal blocks; such pairs (and a Series whose labels aren't the
frame's columns) are refused, as are repeated column labels where columns
are matched by label.
"""

import numpy as np

from ._pd_column import Column, column_from
from ._pd_dtypes import INTS, FLOATS, is_missing
from ._pd_index import Index
from . import _pd_combine as CB


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _axis(axis):
    if axis is None:
        # (pandas' default: the columns)
        return 1
    try:
        hash(axis)
    except TypeError:
        # (pandas looks the axis up in a dict)
        t = type(axis).__name__
        raise TypeError("cannot use '%s' as a dict key (unhashable type: '%s')" % (t, t))
    if axis in (0, "index", "rows"):
        return 0
    if axis in (1, "columns"):
        return 1
    raise ValueError("No axis named %s for object type DataFrame" % (axis,))


def _frame(cols, columns, index):
    from ._pd_frame import DataFrame
    return DataFrame._pd_new(cols, columns, index)


def _series_of(f, j):
    return f._pd_column_series(j)


def _apply(f, op, reflected, fill_value, rights):
    """Each column's Series op its right operand (a scalar, an array of the
    frame's length, or a Series): the result frame, columns kept.

    With fill_value and an operand that isn't a scalar, pandas lines the
    operand up as a frame and applies the bare numpy operator to each pair
    of filled columns (pandas' _combine_frame), so // and % by 0 are
    numpy's (an integer 0), not the masks; with a scalar it fills the frame
    first, a missing scalar included, and keeps the masks."""
    from ._pd_series import Series
    from . import _pd_reshape as RS
    from . import _pd_arith as A
    track = _Blocks()
    cols = []
    index = f._pd_index.copy()
    for j, right in enumerate(rights):
        left = _series_of(f, j)
        if isinstance(right, np.ndarray):
            # (an array for the rows is a Series on them, so fill_value fills either side as pandas' does)
            right = Series._pd_new(A.operand_column(right), f._pd_index.copy(), None)
        elif not isinstance(right, Series) and fill_value is not None:
            left = Series._pd_new(RS.fill_column(left._pd_col, fill_value), left._pd_index, left._pd_name)
        if not isinstance(right, Series):
            s = track.run(lambda: left._pd_arith(right, op, reflected))
            cols.append(s._pd_col)
            continue
        s = track.run(lambda: left._pd_arith(right, op, reflected, fill_value, method=fill_value is not None))
        cols.append(s._pd_col)
        index = s._pd_index
    track.check(op, reflected)
    return _frame(cols, f._pd_columns.copy(), index)


class _Blocks(object):
    """Which columns of a frame op ran object arithmetic, and which of them
    took pandas' masked retry after a TypeError. pandas computes a frame op
    block by block (with a scalar, a list, a row or column Series, an array
    or another frame), and a retry runs again over every value of the 2-D
    block that isn't missing, so with two or more object columns the values,
    and how often each value's operator runs, depend on which columns share
    a block: pandas' internal layout. Each column is computed once; check
    refuses those cases before any result is returned."""

    __slots__ = ("objects", "retried")

    def __init__(self):
        self.objects = 0
        self.retried = 0

    def run(self, fn):
        from . import _pd_arith as A
        ops, retries = A._pd_object_ops[0], A._pd_retries[0]
        out = fn()
        self.objects += A._pd_object_ops[0] != ops
        self.retried += A._pd_retries[0] != retries
        return out

    def check(self, op, reflected):
        if self.retried and self.objects > 1:
            raise _unsupported("DataFrame.%s of object columns where the op fails (pandas retries the whole object "
                               "block, which its internal layout decides)" % (("r" if reflected else "") + op))


def _series_row(f, s, owner):
    # (a row for the columns, as pandas takes a Series or list-like on axis='columns': each column gets an array of
    # its value in the row's dtype, not a weak scalar)
    from ._pd_series import Series
    d = s._pd_col.dtype
    n = len(f)
    if d == "object":
        # (an object row: each column gets an object Series of its value, so the results are object too)
        vals = s._pd_col.tolist()
        return [Series._pd_new(Column("object", [vals[j]] * n), f._pd_index.copy(), None) for j in range(len(vals))]
    if not isinstance(d, str):
        raise _unsupported("%s with a row of %s values" % (owner, d))
    vals = s._pd_col._pd_values
    return [np.full(n, vals[j], dtype=d) for j in range(len(f._pd_cols))]


def _column_values(f, values):
    n = len(f)
    if len(values) != n:
        raise ValueError("Unable to coerce to Series, length must be %d: given %d" % (n, len(values)))
    if isinstance(values, Column):
        from ._pd_series import Series
        return Series._pd_new(values, f._pd_index.copy(), None)
    return _operand_series(values, f._pd_index.copy())


def _operand_series(values, index=None):
    # (a list or array operand as a Series, as Series(values, index=) makes it (a uint64 operand kept uint64, as arithmetic takes it) but without its refusal of complex
    # values pandas makes complex128: the operand's values only meet the frame's, and a comparison gives bools)
    from ._pd_series import Series
    from ._pd_index import default_index
    from . import _pd_arith as A
    col = A.operand_column(values)
    return Series._pd_new(col, default_index(len(col)) if index is None else index)


def _unique_columns(f, owner):
    if not f._pd_columns.is_unique:
        raise _unsupported("%s of a frame with repeated column labels" % owner)


def binary(f, other, op, reflected=False, fill_value=None, axis="columns", level=None, method=False):
    """f op other as pandas 3.1 computes it, block by block: the result keeps f's blocks (and, with another
    frame, its too), so it is split where they are."""
    from ._pd_frame import DataFrame
    out = _binary(f, other, op, reflected, fill_value, axis, level, method)
    if isinstance(out, DataFrame) and out is not f:
        # (each result column in the block of the column it came from, where the columns are f's in f's order, or
        # the other frame's in its; otherwise taken as consolidated)
        src = f if f._pd_held_split() else other if isinstance(other, DataFrame) and other._pd_held_split() else None
        if src is not None and len(out._pd_cols) == len(src._pd_cols) and out._pd_columns.equals(src._pd_columns):
            src._pd_keep_split(out)
        else:
            out._pd_split = False
    return out


def _binary(f, other, op, reflected=False, fill_value=None, axis="columns", level=None, method=False):
    from . import _pd_arith as A
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    owner = "DataFrame.%s" % (("r" if reflected else "") + op)
    if level is not None:
        raise _unsupported("%s(level=) (a MultiIndex)" % owner)
    ax = _axis(axis)
    if method and isinstance(other, np.ndarray) and other.ndim == 0 and other.dtype.kind in "biuf":
        # (a named method leaves a 0-d array to the array op, a numpy scalar of its own dtype there: strong, where
        # an operator's (and a numpy number's) is its Python value; a complex one, which no column holds, is its
        # Python value as with the operators)
        other = A.Strong(other[()])
    # (a range or a tuple warns with the operators' wording, the named methods' too; a 0-d array is its value)
    other = A.operand(other, owner, False)
    k = len(f._pd_cols)
    if isinstance(other, DataFrame):
        return _with_frame(f, other, op, reflected, fill_value, owner)
    if isinstance(other, Series):
        if ax == 0:
            rows = f._pd_index.copy()
            if not f._pd_index.equals(other._pd_index):
                # (pandas reindexes the frame to the rows' join by its indexer: refused where its rows repeat, unless
                # the join is the frame's own rows, each once in order)
                # (labels_only for repeated rows: pandas then refuses any reindexing, so only the join's labels count)
                joined, lidx, _ = CB.join_outer(f._pd_index, other._pd_index, labels_only=not f._pd_index.is_unique)
                if lidx is not None and not f._pd_index.is_unique:
                    raise ValueError("cannot reindex on an axis with duplicate labels")
                if lidx is not None:
                    # (where the join takes the frame's rows whole, pandas leaves the frame, its own index too)
                    rows = joined
            if not k:
                # (no columns to carry the alignment: the rows are still the rows' outer join, as in pandas)
                return _frame([], f._pd_columns.copy(), rows)
            return _apply(f, op, reflected, fill_value, [other] * k)
        _unique_columns(f, owner)
        if not other._pd_index.equals(f._pd_columns):
            if not other._pd_index.is_unique or _positions(other._pd_index).keys() != _positions(f._pd_columns).keys():
                raise _unsupported("%s with a Series whose labels aren't the frame's columns (pandas' added "
                                   "all-missing columns)" % owner)
            # (both on the columns' outer join, as pandas aligns them: sorted where the orders differ)
            f = _columns_at(f, CB.outer_join(f._pd_columns, other._pd_index))
            other = other._pd_reindex(f._pd_columns)
        return _apply(f, op, reflected, fill_value, _series_row(f, other, owner))
    if isinstance(other, Index):
        # (an Index is a row or column of its own dtype, as pandas makes it a Series: a float32 one stays float32)
        col = other._pd_column()
        if col.dtype == "object":
            # (an object Index: an object Series, so the results are object, as pandas')
            if ax == 0:
                return _apply(f, op, reflected, fill_value, [_column_values(f, col.copy())] * k)
            if len(col) != k:
                raise ValueError("Unable to coerce to Series, length must be %d: given %d" % (k, len(col)))
            row = Series._pd_new(col.copy(), Index(range(k)), None)
            return _apply(f, op, reflected, fill_value, _series_row(f, row, owner))
        other = _index_values(other)
    if isinstance(other, range):
        other = list(other)
    if isinstance(other, np.ndarray) and other.ndim == 2:
        return _apply(f, op, reflected, fill_value, _block_values(f, other, ax))
    if isinstance(other, np.ndarray) and other.ndim > 2:
        raise _unsupported("%s with a %d-dimensional array" % (owner, other.ndim))
    if isinstance(other, (list, tuple, np.ndarray)):
        values = other.copy() if isinstance(other, np.ndarray) else list(other)
        if ax == 0:
            return _apply(f, op, reflected, fill_value, [_column_values(f, values)] * k)
        if len(values) != k:
            raise ValueError("Unable to coerce to Series, length must be %d: given %d" % (k, len(values)))
        return _apply(f, op, reflected, fill_value, _series_row(f, _operand_series(values), owner))
    return _apply(f, op, reflected, fill_value, [other] * k)


def _block_values(f, arr, ax):
    # (pandas' _align_for_op of a 2-D array: the frame's shape, or (rows, 1) broadcast across the columns, or
    # (1, columns), its one row made a Series on the axis: a row for the columns, or with axis='index' a column for
    # the rows, which needs as many rows as columns)
    n, k = len(f), len(f._pd_cols)
    r, c = arr.shape
    if (r, c) == (n, k):
        return [arr[:, j].copy() for j in range(k)]
    if (r, c) == (n, 1):
        return [arr[:, 0].copy() for j in range(k)]
    if (r, c) == (1, k):
        if ax == 0:
            if n != k:
                raise ValueError("Unable to coerce to Series, length must be %d: given %d" % (n, k))
            return [arr[0, :].copy() for j in range(k)]
        return [np.full(n, arr[0, j], dtype=arr.dtype) for j in range(k)]
    raise ValueError("Unable to coerce to DataFrame, shape must be (%d, %d): given (%d, %d)" % (n, k, r, c))


def _index_values(ix):
    # (an Index operand as pandas' to_series takes it: its array, of its own dtype for numbers and bools)
    c = ix._pd_column()
    if c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool":
        return c._pd_values.copy()
    return ix.tolist()


def _positions(index):
    # (each label's key, a missing one by its kind and not its identity, as pandas' hash table finds them, and its
    # position)
    return dict((CB.join_key(lab), j) for j, lab in enumerate(index.tolist()))


def _columns_at(f, labels):
    # (the frame with its columns in the order of labels, a permutation of them)
    if labels is None:
        return f
    pos = _positions(f._pd_columns)
    return _frame([f._pd_cols[pos[lab]] for lab in map(CB.join_key, labels.tolist())], labels, f._pd_index)


def _rows_join(a, b, owner):
    # (the rows' outer join where no column carries them: a kept when equal, else pandas' join)
    if a.equals(b):
        return a.copy()
    return CB.join_outer(a, b, labels_only=True)[0]


def _with_frame(f, g, op, reflected, fill_value, owner):
    # (a frame with a frame: matching columns by label, each pair aligned on the rows as Series arithmetic aligns
    # them; the result's columns are the sorted union, which for equal sets is the frame's own order when they're
    # equal and sorted when they differ)
    _unique_columns(f, owner)
    _unique_columns(g, owner)
    lc, rc = f._pd_columns, g._pd_columns
    if _positions(lc).keys() != _positions(rc).keys():
        raise _unsupported("%s of frames with different columns (pandas' added all-missing columns take a dtype "
                           "from its internal blocks)" % owner)
    labels = CB.outer_join(lc, rc)
    if labels is None:
        labels = lc.copy()
    from ._pd_series import Series, align_rows
    from ._pd_index import DatetimeIndex
    # (pandas' _align_frame: the rows' join (never the left one's own index in its place), each side's columns
    # taken on it by the same alignment, a DatetimeIndex's with dates or times converted as a Series' are)
    if f._pd_index.equals(g._pd_index):
        index, lidx, ridx = f._pd_index.copy(), None, None
    elif not len(labels) and isinstance(f._pd_index, DatetimeIndex) == isinstance(g._pd_index, DatetimeIndex):
        # (no columns to take: the join's labels alone, repeated rows in any order)
        index, lidx, ridx = _rows_join(f._pd_index, g._pd_index, owner), None, None
    else:
        index, lidx, ridx, _ = align_rows(f._pd_index, g._pd_index, owner, "frames")
    cols = []
    lpos = _positions(lc)
    rpos = _positions(rc)
    track = _Blocks()
    for lab in map(CB.join_key, labels.tolist()):
        left = _series_of(f, lpos[lab])
        right = _series_of(g, rpos[lab])
        left = Series._pd_new(left._pd_taken(lidx), index, left._pd_name)
        right = Series._pd_new(right._pd_taken(ridx), index, right._pd_name)
        # (with fill_value, pandas' _combine_frame fills and calls the op on the arrays: numpy's // and % by zero)
        s = track.run(lambda: left._pd_arith(right, op, reflected, fill_value, method=fill_value is not None))
        cols.append(s._pd_col)
    track.check(op, reflected)
    return _frame(cols, labels, index)


def _increasing(index):
    labels = index.tolist()
    try:
        return all(a <= b for a, b in zip(labels, labels[1:]))
    except TypeError:
        return False


def outer_rows(a, b):
    """The outer join of two row indexes, as pandas' align makes it: a when
    they're equal; else the sorted union of their labels (safe_sorted: the
    missing ones last), a label both have repeated as many times as the
    product of its counts (merge's outer join: [0, 0] with [0] is [0, 0],
    [0, 0, 1] with [0, 0, 2] has four 0s); a dtype both have kept; the left
    one's name, the right one's when only the left one is empty."""
    from . import _pd_combine as CB
    name = CB.join_name(a, b)
    if a.equals(b) or (a.is_unique and b.is_unique):
        rows = CB.join_labels([a, b], "outer", True, align=True)
        if rows is None:
            return a.copy()
        rows._pd_name = name
        return rows
    counts = [{}, {}]
    first = {}
    for c, ix in zip(counts, (a, b)):
        for lab in ix.tolist():
            key = _MISSING if is_missing(lab) else lab
            first.setdefault(key, lab)
            c[key] = c.get(key, 0) + 1
    labels = []
    for lab in CB.safe_sorted(list(first.values())):
        key = _MISSING if is_missing(lab) else lab
        n0, n1 = counts[0].get(key, 0), counts[1].get(key, 0)
        labels.extend([lab] * (n0 * n1 if n0 and n1 else n0 or n1))
    return CB.labels_index(labels, CB.shared_dtype([a, b]), name)


_MISSING = object()


def unary(f, op):
    from . import _pd_arith as A
    return f._pd_keep_split(_frame([A.unary(c, op) for c in f._pd_cols], f._pd_columns.copy(), f._pd_index.copy()))


# --- comparisons ---------------------------------------------------------------
# (as pandas 3.1: an operator needs another frame with the same rows and columns, or a Series with exactly the
# columns' labels; a named comparison aligns, a label one side lacks comparing False, True for ne; the result is
# always bool, so there are no added all-missing columns of a block-dependent dtype here)


def _missing_series(index):
    from ._pd_series import Series
    return Series._pd_new(Column("float64", np.full(len(index), np.nan)), index.copy(), None)


def _row_compare_columns(f, s):
    # (a row for the columns: each column against an array of its value in the row's dtype)
    from ._pd_column import column_from
    n = len(f)
    d = s._pd_col.dtype
    vals = s._pd_col.tolist()
    if isinstance(d, str) and d != "object":
        return [Column(d, np.full(n, s._pd_col._pd_values[j], dtype=d)) for j in range(len(vals))]
    # (values of several kinds stay objects: a date's string is not equal to a Timestamp, as a column of times would read it)
    return [column_from([vals[j]] * n, d) for j in range(len(vals))]


def _row_compare(f, s, op):
    # (each column compared with the row's value there; a frame of times alone is one array in pandas, which infers the
    # row as a whole: beside a row of several kinds it is compared value by value, and a string in the row is not parsed)
    from . import _pd_reduce as R
    from ._pd_datetime import DT
    from ._pd_index import inferred_times
    mixed = False
    if s._pd_col.dtype == "object" and all(c.dtype is DT for c in f._pd_cols):
        vals = [v for v in s._pd_col.tolist() if not is_missing(v) or type(v).__name__ == "NaTType"]
        mixed = not all(isinstance(v, str) for v in vals) and not inferred_times([v for v in vals if not is_missing(v)])
    return [R.compare(column_from(c.tolist(), "object") if mixed else c, r, op)
            for c, r in zip(f._pd_cols, _row_compare_columns(f, s))]


def compare(f, other, op, axis="columns", level=None, method=False):
    from . import _pd_arith as A
    from . import _pd_combine as CB
    from . import _pd_reduce as R
    from ._pd_column import column_from
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    owner = "DataFrame.%s" % op
    if level is not None:
        raise _unsupported("%s(level=) (a MultiIndex)" % owner)
    ax = _axis(axis)
    other = A.operand(A.zerodim(other), owner, False)
    k, n = len(f._pd_cols), len(f)
    if isinstance(other, DataFrame):
        same = f._pd_index.equals(other._pd_index) and f._pd_columns.equals(other._pd_columns)
        if not method or same:
            if not same:
                raise ValueError("Can only compare identically-labeled (both index and columns) DataFrame objects")
            return _frame([R.compare(a, b, op, R.array_name_of(b)) for a, b in zip(f._pd_cols, other._pd_cols)], f._pd_columns.copy(),
                          f._pd_index.copy())
        _unique_columns(f, owner)
        _unique_columns(other, owner)
        labels = CB.outer_join(f._pd_columns, other._pd_columns)
        labels = f._pd_columns.copy() if labels is None else labels
        index = _rows_join(f._pd_index, other._pd_index, owner)
        lpos = _positions(f._pd_columns)
        rpos = _positions(other._pd_columns)
        cols = []
        for lab in map(CB.join_key, labels.tolist()):
            left = _series_of(f, lpos[lab]) if lab in lpos else _missing_series(f._pd_index)
            right = _series_of(other, rpos[lab]) if lab in rpos else _missing_series(other._pd_index)
            s = left._pd_flex_compare(right, op, None, None, 0)
            cols.append(s._pd_col)
            index = s._pd_index
        return _frame(cols, labels, index)
    if isinstance(other, Series):
        if ax == 0:
            if not k:
                return _frame([], f._pd_columns.copy(), _rows_join(f._pd_index, other._pd_index, owner))
            cols = []
            index = f._pd_index.copy()
            for j in range(k):
                s = _series_of(f, j)._pd_flex_compare(other, op, None, None, 0)
                cols.append(s._pd_col)
                index = s._pd_index
            return _frame(cols, f._pd_columns.copy(), index)
        if not method:
            if not other._pd_index.equals(f._pd_columns):
                raise ValueError("Operands are not aligned. Do `left, right = left.align(right, axis=1)` before "
                                 "operating.")
            return _frame(_row_compare(f, other, op),
                          f._pd_columns.copy(), f._pd_index.copy())
        _unique_columns(f, owner)
        if not other._pd_index.is_unique:
            raise _unsupported("%s with a Series of repeated labels" % owner)
        labels = CB.outer_join(f._pd_columns, other._pd_index)
        labels = f._pd_columns.copy() if labels is None else labels
        lpos = _positions(f._pd_columns)
        rvals = _row_compare_columns(f, other)
        rpos = _positions(other._pd_index)
        cols = []
        for lab in map(CB.join_key, labels.tolist()):
            if lab in lpos and lab in rpos:
                cols.append(R.compare(f._pd_cols[lpos[lab]], rvals[rpos[lab]], op))
            else:
                cols.append(Column("bool", np.full(n, op == "ne", dtype=bool)))
        return _frame(cols, labels, f._pd_index.copy())
    if isinstance(other, Index):
        other = other.tolist()
    if isinstance(other, range):
        other = list(other)
    if isinstance(other, np.ndarray) and other.ndim == 2:
        return _frame([R.compare(c, column_from(a), op) for c, a in zip(f._pd_cols, _block_values(f, other, ax))],
                      f._pd_columns.copy(), f._pd_index.copy())
    if isinstance(other, np.ndarray) and other.ndim > 2:
        raise _unsupported("%s with a %d-dimensional array" % (owner, other.ndim))
    if isinstance(other, (list, tuple, np.ndarray)):
        values = other.copy() if isinstance(other, np.ndarray) else list(other)
        if ax == 0:
            s = _column_values(f, values)
            return _frame([R.compare(c, s._pd_col, op) for c in f._pd_cols], f._pd_columns.copy(), f._pd_index.copy())
        if len(values) != k:
            raise ValueError("Unable to coerce to Series, length must be %d: given %d" % (k, len(values)))
        return _frame(_row_compare(f, _operand_series(values), op), f._pd_columns.copy(), f._pd_index.copy())
    return _frame([R.compare(c, other, op) for c in f._pd_cols], f._pd_columns.copy(), f._pd_index.copy())
