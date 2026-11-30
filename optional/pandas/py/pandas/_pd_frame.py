"""DataFrame (plan-pandas-m1-r1 §0, §2; r7 §C).

A DataFrame is a list of columns (_pd_column), the Index of their labels
and the row Index, every column of the row Index's length.  Everything
derived from a frame is an eager copy (Copy-on-Write, r7 §C3).
"""

import numpy as np

from ._pd_errors import unsupported_name
from ._pd_column import Column, column_from, set_values, view_root, mark_views
from ._pd_dtypes import STR, INTS, FLOATS, infer, is_missing, resolve_dtype
from ._pd_index import Index, RangeIndex, default_index, ensure_index
from ._pd_series import Series, _materialised, _astype, _broadcast, _unbox_0d, _align_rhs, _shown, _value_dtype, _grown_index, _is_2d_bool, _mask_2d_positions, _head_positions, _tail_positions, _sample_positions, dtype_object, diff_column, \
    with_na_value, export_as, is_int_target, take_positions
from ._pd_datetime import DT, to_us
from .errors import _INPLACE, inplace_given
from . import _pd_indexing as X
from . import _pd_reduce as R
from . import _pd_repr
from . import _pd_sort as S
from . import _pd_reshape as RS
from . import _pd_combine as CB
from . import _pd_info as INF
from . import _pd_stats as ST

__all__ = ["DataFrame"]


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _is_scalar(v):
    return X.is_scalar_key(v) and not isinstance(v, (Index, Series, DataFrame))


def _common_dtype(cols):
    """The dtype of a row (or a transposed column) across columns."""
    ds = [c.dtype for c in cols]
    if not ds:
        return "object"
    if all(d == ds[0] for d in ds):
        return ds[0]
    if all(d in INTS or d in FLOATS for d in ds):
        # (numpy's promotion: uint8 with int64 is int64, any integer with float64 float64, float32 with int16
        # float32 but with int32 float64)
        return str(np.result_type(*ds))
    return "object"


def _category_row(cols, i):
    """A row through category columns, as pandas' common dtype gives it: a
    category where every column has one equal CategoricalDtype, else the
    values in the common dtype of the categories' dtypes and the other
    columns'."""
    from . import _pd_category as CT
    first = cols[0]
    if all(isinstance(c, CT.CatColumn) and c.dtype == first.dtype for c in cols):
        cats = first.dtype.categories.tolist()
        codes = []
        for c in cols:
            k = int(c._pd_codes[i])
            codes.append(-1 if k < 0 else cats.index(c.dtype.categories.tolist()[k]))
        return CT.CatColumn(first.dtype, np.array(codes, dtype=first._pd_codes.dtype))
    plain = [c.decoded() if isinstance(c, CT.CatColumn) else c for c in cols]
    ds = [c.dtype.categories._pd_column().dtype if isinstance(c, CT.CatColumn) else c.dtype for c in cols]
    d = ds[0] if all(x == ds[0] for x in ds) else (str(np.result_type(*ds)) if all(x in INTS or x in FLOATS for x in ds)
                                                  else "object")
    return _column_of(_row_values(plain, i, d), d)


def _row_values(cols, i, dtype):
    if dtype in FLOATS:
        return [float(c._pd_values[i]) for c in cols]
    return [c.value(i) for c in cols]


def _column_of(values, dtype):
    if dtype in INTS or dtype in FLOATS or dtype == "bool":
        return Column(dtype, np.array(values, dtype=dtype))
    if dtype is DT:
        return Column(DT, np.array([to_us(v) for v in values], dtype=np.int64))
    return Column(dtype, list(values))


def _mark_view(s, col):
    # (pandas' df[label] is a view of the frame's column: groupby by it leaves the column out, until either is set;
    # see _pd_groupby._in_frame)
    import weakref
    s._pd_origin = (weakref.ref(view_root(col)), weakref.ref(s._pd_col))


def _in_order(rows, n):
    # (all n rows in order: a selection pandas makes a view of, see view_root)
    return len(rows) == n and all(p == i for i, p in enumerate(rows))


def _label_list(key):
    # (a list of labels (not a mask) for .loc or []: pandas reindexes, never a view)
    return X.is_list_like(key) and not X.is_bool_key(key)


def _missing_column(n, want):
    """A constructor's column without data on n rows: all missing, of the
    dtype given (float64 for an integer one that can't hold NaN, as pandas
    falls back), else object."""
    if not want:
        return Column("object", [float("nan")] * n)
    if n and want in INTS:
        return column_from([float("nan")] * n, "float64")
    return column_from([float("nan")] * n, want)


class DataFrame(object):
    """A two-dimensional table of labelled columns."""

    __slots__ = ("_pd_cols", "_pd_columns", "_pd_index")

    def __init__(self, data=None, index=None, columns=None, dtype=None, copy=None):
        if isinstance(data, np.ndarray) and copy is False:
            raise _unsupported("DataFrame(..., copy=False) with an ndarray")
        if isinstance(data, dict) and copy is False and any(isinstance(v, np.ndarray) for v in data.values()):
            raise _unsupported("DataFrame(..., copy=False) with an ndarray")
        want = resolve_dtype(dtype)
        if data is None:
            # (an Index given as index= or columns= is the frame's own, as pandas keeps it; the columns are all
            # missing, object unless a dtype is given)
            labels = [] if columns is None else list(ensure_index(columns).tolist())
            idx = default_index(0) if index is None else index if isinstance(index, Index) else ensure_index(index)
            n = len(idx)
            cols = [column_from([float("nan")] * n if n else [], want) if want else Column("object", [float("nan")] * n)
                    for _ in labels]
            self._pd_init(cols, columns if isinstance(columns, Index) else Index(labels, tupleize_cols=False)
                          if columns is not None else _empty_columns(), idx)
            return
        if isinstance(data, DataFrame):
            if index is not None or columns is not None:
                raise _unsupported("DataFrame(DataFrame, index=, columns=)")
            cols = [_astype(c, want) if want else c.copy() for c in data._pd_cols]
            self._pd_init(cols, data._pd_columns.copy(), data._pd_index.copy())
            return
        if isinstance(data, Series):
            label = 0 if data.name is None else data.name
            # (the Series' Index, or the one given, shared as pandas shares it)
            s = data if index is None else data._pd_reindex(index if isinstance(index, Index) else ensure_index(index))
            col = _astype(s._pd_col, want) if want else s._pd_col.copy()
            self._pd_init([col], Index([label], tupleize_cols=False), s._pd_index)
            if columns is not None:
                raise _unsupported("DataFrame(Series, columns=)")
            return
        if isinstance(data, dict):
            self._pd_from_dict(data, index, columns, want)
            return
        if isinstance(data, np.ndarray):
            if data.ndim == 1:
                data = data.reshape((len(data), 1))
            if data.ndim != 2:
                raise ValueError("Must pass 2-d input. shape=%r" % (tuple(data.shape),))
            if str(data.dtype) not in ("int64", "float64", "float32", "bool"):
                raise _unsupported("DataFrame of an array of dtype %s" % data.dtype)
            n, m = data.shape
            cols = [column_from(data[:, j].copy(), want) for j in range(m)]
            self._pd_init_checked(cols, columns, index, n)
            return
        if isinstance(data, (list, tuple, range)):
            self._pd_from_list(list(data), index, columns, want)
            return
        raise _unsupported("DataFrame(%s)" % type(data).__name__)

    def _pd_init(self, cols, columns, index):
        self._pd_cols = cols
        self._pd_columns = columns
        self._pd_index = index

    def _pd_init_checked(self, cols, columns, index, n):
        m = len(cols)
        if columns is not None:
            labels = columns if isinstance(columns, Index) else ensure_index(columns)
            if len(labels) != m:
                raise ValueError("Shape of passed values is %r, indices imply %r" % ((n, m), (n, len(labels))))
        else:
            labels = default_index(m)
        if index is not None:
            idx = index if isinstance(index, Index) else ensure_index(index)
            if len(idx) != n:
                raise ValueError("Shape of passed values is %r, indices imply %r" % ((n, m), (len(idx), m)))
        else:
            idx = default_index(n)
        self._pd_init(cols, labels, idx)

    def _pd_from_dict(self, data, index, columns, want):
        keys = list(data.keys())
        if columns is not None:
            # (pandas' Series(data, index=columns): the dict's keys matched to the columns by its lookup rules, a bool
            # key never a number column)
            # (pandas' dict_to_mgr: each column looked up among the dict's keys as an Index, by get_loc: a number
            # index's engine takes no bool label, a bool index's no number)
            from ._pd_align import check_scalar
            cidx = columns if isinstance(columns, Index) else ensure_index(columns)
            keys = cidx.tolist()
            raw = list(data.values())
            dkeys = Index(list(data.keys()), tupleize_cols=False) if data else Index([], dtype="object")
            vals = {}
            for j, lab in enumerate(keys):
                try:
                    check_scalar(dkeys, lab)
                    p = dkeys.get_loc(lab)
                except (KeyError, TypeError):
                    continue
                vals[j] = raw[p]
        else:
            vals = dict((j, v) for j, v in enumerate(data.values()))
        slots = list(range(len(keys)))
        # (vals: the value of each column, by its position among keys; absent where the dict has none)
        series = [vals[j] for j in slots if j in vals and isinstance(vals[j], Series)]
        dicts = [vals[j] for j in slots if j in vals and isinstance(vals[j], dict)]
        only_dicts = bool(dicts) and not series
        if dicts:
            series = series + [Series(v) for v in dicts]
            vals = dict((j, Series(v) if isinstance(v, dict) else v) for j, v in vals.items())
        if index is not None:
            idx = index if isinstance(index, Index) else ensure_index(index)
        elif only_dicts:
            # (pandas' union_indexes of the dicts' keys: in order of first appearance, unsorted, distinct as Python's
            # dicts tell them (None and NaN two keys); then an Index of them, which may make both NaN)
            from ._pd_series import refuse_nat_labels
            keys_seen = {}
            for dct in dicts:
                for lab in dct:
                    keys_seen[lab] = True
            labels = list(keys_seen)
            refuse_nat_labels(labels)
            idx = Index(labels, tupleize_cols=False)
        elif series:
            # (pandas' union_indexes, sorted; the first Series' Index itself where all are equal)
            from ._pd_align import union_indexes
            idx = union_indexes([s.index for s in series])
        else:
            lengths = [len(v) for j, v in vals.items() if not _is_scalar(v)]
            if not lengths:
                if vals:
                    raise ValueError("If using all scalar values, you must pass an index")
                lengths = [0]
            if any(n != lengths[0] for n in lengths):
                raise ValueError("All arrays must be of the same length")
            idx = default_index(lengths[0])
        n = len(idx)
        cols = []
        for j in slots:
            if j not in vals:
                cols.append(_missing_column(n, want))
                continue
            v = vals[j]
            if isinstance(v, Series):
                s = v if v.index.equals(idx) else v._pd_reindex(idx)
                col = s._pd_col.copy()
                cols.append(_astype(col, want) if want else col)
            elif _is_scalar(v):
                cols.append(column_from([v] * n, want))
            else:
                # (an empty list is float64 here, numpy's empty array; a Series of one is object)
                col = column_from(v, want if want or not isinstance(v, (list, tuple)) or len(v) else "float64")
                if len(col) != n:
                    raise ValueError("Length of values (%d) does not match length of index (%d)" % (len(col), n))
                cols.append(col)
        # (dict keys that are all tuples: pandas makes a MultiIndex of them, refused; columns= stays flat)
        # (an Index given as columns= is the frame's columns itself, its name kept, as pandas keeps it)
        labels = columns if isinstance(columns, Index) else Index(keys, tupleize_cols=columns is None) if keys else _empty_columns()
        self._pd_init(cols, labels, idx)

    def _pd_from_list(self, rows, index, columns, want):
        if not rows:
            self._pd_init([], _empty_columns() if columns is None else columns if isinstance(columns, Index) else ensure_index(columns),
                          default_index(0) if index is None else index if isinstance(index, Index) else ensure_index(index))
            if columns is not None:
                # (each column all missing on the rows given: object unless a dtype is)
                n = len(self._pd_index)
                self._pd_cols = [_missing_column(n, want) for _ in range(len(self._pd_columns))]
            return
        if all(isinstance(r, dict) for r in rows):
            keys = {}
            for r in rows:
                for k in r:
                    keys[k] = True
            labels = list(keys) if columns is None else ensure_index(columns).tolist()
            cols = [column_from([r.get(k, float("nan")) for r in rows], want) for k in labels]
            # (an Index given as columns= is the frame's own, as pandas keeps it)
            self._pd_init_checked(cols, columns if isinstance(columns, Index) else labels, index, len(rows))
            return
        if all(isinstance(r, (list, tuple)) for r in rows):
            m = len(rows[0])
            if any(len(r) != m for r in rows):
                raise _unsupported("DataFrame of rows of different lengths (deprecated in pandas 3)")
            if columns is not None and len(ensure_index(columns)) != m:
                raise ValueError("%d columns passed, passed data had %d columns" % (len(ensure_index(columns)), m))
            cols = [column_from([r[j] for r in rows], want) for j in range(m)]
            self._pd_init_checked(cols, columns, index, len(rows))
            return
        if any(isinstance(r, (list, tuple, dict, Series, np.ndarray)) for r in rows):
            raise _unsupported("DataFrame of a list mixing rows and values")
        self._pd_init_checked([column_from(rows, want)], columns, index, len(rows))

    @classmethod
    def _pd_new(cls, cols, columns, index):
        f = cls.__new__(cls)
        f._pd_init(cols, columns, index)
        return f

    # --- attributes --------------------------------------------------------

    @property
    def columns(self):
        return self._pd_columns

    @columns.setter
    def columns(self, value):
        idx = ensure_index(value)
        if len(idx) != len(self._pd_cols):
            raise ValueError("Length mismatch: Expected axis has %d elements, new values have %d elements" % (len(self._pd_cols), len(idx)))
        self._pd_columns = idx

    @property
    def index(self):
        return self._pd_index

    @index.setter
    def index(self, value):
        idx = ensure_index(value)
        if len(idx) != len(self):
            raise ValueError("Length mismatch: Expected axis has %d elements, new values have %d elements" % (len(self), len(idx)))
        self._pd_index = idx

    @property
    def dtypes(self):
        return Series._pd_new(Column("object", [dtype_object(c.dtype) for c in self._pd_cols]), self._pd_columns.copy())

    @property
    def shape(self):
        return (len(self), len(self._pd_cols))

    @property
    def size(self):
        return len(self) * len(self._pd_cols)

    @property
    def ndim(self):
        return 2

    @property
    def empty(self):
        return len(self) == 0 or len(self._pd_cols) == 0

    @property
    def values(self):
        return self._pd_export("DataFrame.values", False)

    def to_numpy(self, dtype=None, copy=False, na_value=RS.NO_VALUE):
        """The values as a 2-D numpy array (see _pd_export), converted to
        dtype if given (see _pd_series.export_as), then the missing values
        as na_value if given. Read-only when the columns share one dtype and
        neither copy nor na_value is given, as pandas' (a view of its one
        block)."""
        filling = na_value is not RS.NO_VALUE and not (isinstance(na_value, float) and na_value != na_value)
        if dtype is None and not filling:
            return self._pd_export("DataFrame.to_numpy()", copy)
        cols = self._pd_cols
        if dtype is not None:
            # (pandas casts before it fills: a float NaN cast to an integer is numpy's, whatever na_value is)
            if is_int_target(dtype) and any(c.dtype in FLOATS and c.isna().any() for c in cols):
                raise _unsupported("DataFrame.to_numpy(dtype=) of missing values to an integer dtype (pandas casts NaN "
                                   "with numpy before na_value applies)")
        if filling:
            cols = [with_na_value(c, na_value) for c in cols]
        if dtype is None:
            return DataFrame._pd_new(cols, self._pd_columns, self._pd_index)._pd_export("DataFrame.to_numpy()", True)
        a = export_as(cols, dtype, "DataFrame.to_numpy(dtype=)")
        if not copy and not filling and cols and all(c.dtype == cols[0].dtype for c in cols):
            a.flags.writeable = False
        return a

    def __array__(self, dtype=None, copy=None):
        if dtype is not None:
            raise _unsupported("numpy.asarray(DataFrame, dtype=)")
        if any(c.dtype is STR for c in self._pd_cols):
            # (Sagebrush's numpy can't take a string array from __array__ yet; to_numpy() gives one)
            raise _unsupported("numpy.asarray(DataFrame) of str columns (DataFrame.to_numpy() gives a '<U' array of a frame of only str columns)")
        return self._pd_export("numpy.asarray(DataFrame)", False)

    def _pd_export(self, what, copy):
        # (r7 §C3: homogeneous numeric -> a read-only copy; int64 with
        # float64 -> a writable float64 copy; any str/object -> rejected)
        if any(c.dtype is DT for c in self._pd_cols):
            raise _unsupported("%s of a frame with datetime64[us] columns (Sagebrush's numpy has no datetime64 yet)" % what)
        if self._pd_cols and all(c.dtype is STR for c in self._pd_cols):
            # (only str columns: a '<U' array where pandas gives an object one: Sagebrush's numpy has no object
            # dtype yet)
            if any(is_missing(v) for c in self._pd_cols for v in c._pd_values):
                raise _unsupported("%s of str columns with missing values (pandas gives an object array; Sagebrush's numpy has no object dtype yet)" % what)
            rows = [[c._pd_values[i] for c in self._pd_cols] for i in range(len(self))]
            return np.array(rows, dtype=str) if rows else np.empty((0, len(self._pd_cols)), dtype="<U1")
        if any(c.dtype is STR for c in self._pd_cols) and not all(c.is_list for c in self._pd_cols):
            raise _unsupported("%s of a frame mixing str and other columns (pandas gives an object array; Sagebrush's numpy has no object dtype yet)" % what)
        d = _common_dtype(self._pd_cols)
        if (d not in INTS and d not in FLOATS and d != "bool") or any(c.is_list for c in self._pd_cols):
            raise _unsupported("%s of a frame with %s columns" % (what, "str/object" if any(c.is_list for c in self._pd_cols) else "mixed bool"))
        n, m = self.shape
        a = np.empty((n, m), dtype=d)
        for j, c in enumerate(self._pd_cols):
            a[:, j] = c._pd_values
        homogeneous = all(c.dtype == d for c in self._pd_cols)
        if homogeneous and not copy:
            a.flags.writeable = False
        return a

    def __len__(self):
        return len(self._pd_index)

    def __iter__(self):
        return iter(self._pd_columns.tolist())

    def keys(self):
        return self._pd_columns

    def items(self):
        for j, lab in enumerate(self._pd_columns.tolist()):
            yield lab, self._pd_column_series(j)

    def __contains__(self, key):
        return key in self._pd_columns

    def __bool__(self):
        raise ValueError("The truth value of a DataFrame is ambiguous. Use a.empty, a.item(), a.any() or a.all().")

    def copy(self, deep=True):
        out = DataFrame._pd_new([c.copy() for c in self._pd_cols], self._pd_columns.copy(), self._pd_index.copy())
        if not deep:
            mark_views(out._pd_cols, self._pd_cols)
        return out

    def head(self, n=5):
        return self._pd_take_rows(_head_positions(len(self), n))

    def tail(self, n=5):
        return self._pd_take_rows(_tail_positions(len(self), n))

    def sample(self, n=None, frac=None, replace=False, weights=None, random_state=None, axis=None, ignore_index=False):
        return self._pd_take_rows(_sample_positions(len(self), n, frac, replace, weights, random_state, axis, ignore_index, "DataFrame"))

    def isna(self):
        return DataFrame._pd_new([Column("bool", c.isna()) for c in self._pd_cols], self._pd_columns.copy(), self._pd_index.copy())

    isnull = isna

    def notna(self):
        return DataFrame._pd_new([Column("bool", ~c.isna()) for c in self._pd_cols], self._pd_columns.copy(), self._pd_index.copy())

    notnull = notna

    @property
    def T(self):
        return self.transpose()

    def transpose(self, *args, copy=False):
        if args:
            raise _unsupported("DataFrame.transpose(*args)")
        d = _common_dtype(self._pd_cols)
        cols = [_column_of(_row_values(self._pd_cols, i, d), d) for i in range(len(self))]
        return DataFrame._pd_new(cols, self._pd_index.copy(), self._pd_columns.copy())

    # --- reductions --------------------------------------------------------

    def _pd_reduce(self, op, axis, skipna, numeric_only, kwargs, min_count=0):
        R.check_args("DataFrame.%s" % op, axis, kwargs, min_count)
        keep = [j for j, c in enumerate(self._pd_cols)
                if not numeric_only or c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool"]
        vals = [R.reduce_column(self._pd_cols[j], op, skipna) for j in keep]
        labels = self._pd_columns._pd_take(keep)
        if op == "count":
            col = Column("int64", np.array([int(v) for v in vals], dtype=np.int64))
        elif numeric_only and any(self._pd_cols[j].dtype == "float64" for j in keep) and op in ("sum", "mean"):
            col = Column("float64", np.array([float(v) for v in vals], dtype=np.float64))
        elif vals and all(isinstance(v, np.float32) for v in vals):
            # (float32 results alone stay float32, as pandas' frame of float32 sums)
            col = Column("float32", np.array([float(v) for v in vals], dtype=np.float32))
        else:
            col = column_from(vals) if vals else Column("float64" if op != "count" else "int64", np.array([], dtype=np.float64))
        return Series._pd_new(col, labels)

    def sum(self, axis=None, skipna=True, numeric_only=False, min_count=0, **kwargs):
        return self._pd_reduce("sum", axis, skipna, numeric_only, kwargs, min_count)

    def mean(self, axis=None, skipna=True, numeric_only=False, **kwargs):
        return self._pd_reduce("mean", axis, skipna, numeric_only, kwargs)

    def min(self, axis=None, skipna=True, numeric_only=False, **kwargs):
        return self._pd_reduce("min", axis, skipna, numeric_only, kwargs)

    def max(self, axis=None, skipna=True, numeric_only=False, **kwargs):
        return self._pd_reduce("max", axis, skipna, numeric_only, kwargs)

    def count(self, axis=None, numeric_only=False):
        return self._pd_reduce("count", axis, True, numeric_only, {})

    def _pd_truth(self, op, axis, bool_only, skipna, kwargs):
        if kwargs or axis not in (0, "index"):
            raise _unsupported("DataFrame.%s(axis=, **kwargs)" % op)
        js = [j for j, c in enumerate(self._pd_cols) if not bool_only or c.dtype == "bool"]
        vals = [bool(R.truth_column(self._pd_cols[j], op, skipna)) for j in js]
        return Series._pd_new(Column("bool", np.array(vals, dtype=bool)), self._pd_columns._pd_take(js))

    def any(self, *, axis=0, bool_only=False, skipna=True, **kwargs):
        """Whether any value of each column is true: a bool Series."""
        return self._pd_truth("any", axis, bool_only, skipna, kwargs)

    def all(self, *, axis=0, bool_only=False, skipna=True, **kwargs):
        """Whether every value of each column is true: a bool Series."""
        return self._pd_truth("all", axis, bool_only, skipna, kwargs)

    def take(self, indices, axis=0, **kwargs):
        """The rows (axis=0) or columns (axis=1) at positions indices
        (negative from the end), labels kept."""
        if kwargs:
            raise _unsupported("DataFrame.take(**kwargs)")
        if axis in (0, "index", "rows"):
            rows = take_positions(indices, len(self))
            return self._pd_view_rows(self._pd_take_rows(rows), rows, view=not X.has_negative(indices))
        if axis in (1, "columns"):
            return self._pd_take_cols(take_positions(indices, len(self._pd_cols)))
        raise ValueError("No axis named %s for object type DataFrame" % (axis,))

    # --- selection ---------------------------------------------------------

    def _pd_column_series(self, j):
        return Series._pd_new(self._pd_cols[j].copy(), self._pd_index.copy(), self._pd_columns[j] if not isinstance(self._pd_columns, RangeIndex) else int(self._pd_columns[j]))

    def _pd_take_rows(self, positions):
        return DataFrame._pd_new([c.take(positions) for c in self._pd_cols], self._pd_columns.copy(), self._pd_index._pd_take(positions))

    def _pd_take_cols(self, positions):
        # (columns with all the rows: views of these in pandas, see view_root)
        out = DataFrame._pd_new([self._pd_cols[j].copy() for j in positions], self._pd_columns._pd_take(positions), self._pd_index.copy())
        mark_views(out._pd_cols, [self._pd_cols[j] for j in positions])
        return out

    def _pd_view_rows(self, out, rows, cols=None, view=True):
        # (out, of this frame's rows at rows (and its columns at cols): views of its columns where they are all the
        # rows in order and the key wasn't a list of labels, as pandas)
        if view and _in_order(rows, len(self)):
            mark_views(out._pd_cols, [self._pd_cols[j] for j in (range(len(self._pd_cols)) if cols is None else cols)])
        return out

    def _pd_row_series(self, i, cols=None):
        js = list(range(len(self._pd_cols))) if cols is None else cols
        sel = [self._pd_cols[j] for j in js]
        from . import _pd_category as CT
        if sel and any(isinstance(c, CT.CatColumn) for c in sel):
            return Series._pd_new(_category_row(sel, i), self._pd_columns._pd_take(js), self._pd_index[i])
        d = _common_dtype(sel)
        return Series._pd_new(_column_of(_row_values(sel, i, d), d), self._pd_columns._pd_take(js), self._pd_index[i])

    def _pd_select(self, rows, rscalar, cols, cscalar, view=True):
        # (view: False for a list of row labels, which pandas reindexes by)
        if rscalar and cscalar:
            return self._pd_cols[cols[0]].value(rows[0])
        if cscalar:
            s = self._pd_column_series(cols[0])
            out = s._pd_take(rows)
            if view and _in_order(rows, len(self)):
                # (.loc[:, label], .loc[mask of all True, label] and .iloc[[0, 1, ...], j]: all the rows in order, a
                # view of the column, as df[label])
                _mark_view(out, self._pd_cols[cols[0]])
            return out
        if rscalar:
            return self._pd_row_series(rows[0], cols)
        out = DataFrame._pd_new([self._pd_cols[j].take(rows) for j in cols], self._pd_columns._pd_take(cols), self._pd_index._pd_take(rows))
        return self._pd_view_rows(out, rows, cols, view)

    def _pd_col_positions(self, key):
        """Columns for df[key] with a label or a list of labels."""
        X.refuse_categorical_key(key)
        if X.is_list_like(key):
            return X.loc_positions(self._pd_columns, key, "columns")
        if isinstance(key, tuple):
            raise _unsupported("DataFrame[tuple]")
        p = self._pd_columns._pd_positions(key)
        return ([p], True) if not isinstance(p, list) else (p, False)

    def __getitem__(self, key):
        key = X.apply_if_callable(key, self)
        if isinstance(key, DataFrame):
            raise _unsupported("DataFrame[DataFrame] (where)")
        if isinstance(key, slice):
            rows = X.getitem_slice_positions(self._pd_index, key)
            return self._pd_view_rows(self._pd_take_rows(rows), rows)
        if _is_2d_bool(key):
            # (the row of each True coordinate, as pandas reads df[2-D mask])
            return self._pd_take_rows(_mask_2d_positions(key, len(self)))
        if X.is_bool_key(key):
            rows = X.mask_positions(key, len(self), self._pd_index, frame_key=True)
            return self._pd_view_rows(self._pd_take_rows(rows), rows)
        cols, scalar = self._pd_col_positions(key)
        if scalar:
            s = self._pd_column_series(cols[0])
            _mark_view(s, self._pd_cols[cols[0]])
            return s
        return self._pd_take_cols(cols)

    # --- time series (design-pandas-xlsx-timeseries PR A) --------------------

    def dropna(self, *, axis=0, how=None, thresh=None, subset=None, inplace=_INPLACE, ignore_index=False):
        """The rows without a missing value (how='any'), with at least one
        value (how='all'), or with at least `thresh` values, counting the
        `subset` columns only if given."""
        inplace = inplace_given(inplace, "DataFrame.dropna")
        if axis not in (0, "index", "rows") or ignore_index:
            raise _unsupported("DataFrame.dropna(axis=, ignore_index=)")
        if how is not None and thresh is not None:
            raise TypeError("You cannot set both the how and thresh arguments at the same time.")
        if how is None:
            how = "any"
        if how not in ("any", "all"):
            raise ValueError("invalid how option: %s" % (how,))
        if subset is None:
            js = list(range(len(self._pd_cols)))
        else:
            labels = [subset] if not X.is_list_like(subset) else list(subset)
            js = []
            missing = []
            for lab in labels:
                try:
                    p = self._pd_columns._pd_positions(lab)
                except KeyError:
                    missing.append(lab)
                    continue
                js.extend(p if isinstance(p, list) else [p])
            if missing:
                raise KeyError(missing)
        present = np.zeros(len(self), dtype=np.int64)
        for j in js:
            present = present + (~self._pd_cols[j].isna()).astype(np.int64)
        need = len(js) if thresh is None and how == "any" else 1 if thresh is None else int(thresh)
        keep = [i for i, k in enumerate(present.tolist()) if k >= need]
        out = self._pd_take_rows(keep)
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def diff(self, periods=1, axis=0):
        if axis not in (0, "index", "rows"):
            raise _unsupported("DataFrame.diff(axis=1)")
        return DataFrame._pd_new([diff_column(c, periods) for c in self._pd_cols], self._pd_columns.copy(), self._pd_index.copy())

    def set_index(self, keys, *, drop=True, append=False, inplace=_INPLACE, verify_integrity=False):
        """A column as the index (one column label; drop it from the
        columns unless drop=False)."""
        inplace = inplace_given(inplace, "DataFrame.set_index")
        if append or verify_integrity or X.is_list_like(keys):
            raise _unsupported("DataFrame.set_index(a list, append=, verify_integrity=)")
        p = self._pd_columns._pd_positions(keys)
        if isinstance(p, list):
            raise _unsupported("DataFrame.set_index of a repeated column label")
        from . import _pd_category as CT
        if isinstance(self._pd_cols[p], CT.CatColumn):
            # (pandas makes a CategoricalIndex of it)
            raise CT.refuse("set_index of a category column")
        index = Index(self._pd_cols[p].copy(), name=keys)
        js = [j for j in range(len(self._pd_cols)) if j != p or not drop]
        out = DataFrame._pd_new([self._pd_cols[j].copy() for j in js], self._pd_columns._pd_take(js), index)
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    # --- sorting and reshaping -----------------------------------------------

    def apply(self, func, axis=0, raw=False, result_type=None, args=(), by_row="compat", engine=None, engine_kwargs=None, **kwargs):
        """func of each column (axis=0) or each row (axis=1), as Series: a
        Series of the results when they are scalars; with axis=0, a frame of
        them when they are Series."""
        if raw or result_type is not None or by_row != "compat" or engine is not None or engine_kwargs is not None or not callable(func):
            raise _unsupported("DataFrame.apply(raw=, result_type=, by_row=, engine=, a func name)")
        if axis not in (0, "index", "rows", 1, "columns"):
            raise ValueError("No axis named %s for object type DataFrame" % (axis,))
        if len(self) == 0 or not self._pd_cols:
            # (pandas' empty result: func of an empty float64 Series, whatever the columns' dtypes; a value is
            # broadcast over the other axis's labels (nan where there are none), a Series result gives a copy)
            agg = self._pd_columns if axis in (0, "index", "rows") else self._pd_index
            reduce = False
            try:
                r = func(Series([], dtype="float64"), *args, **kwargs)
                reduce = not isinstance(r, Series)
            except Exception:
                pass
            if not reduce:
                return self.copy()
            if not len(agg):
                return Series([], index=agg.copy(), dtype="float64")
            return Series(r, index=agg.copy())
        if axis in (0, "index", "rows"):
            labels = self._pd_columns.tolist()
            results = [func(self._pd_column_series(j), *args, **kwargs) for j in range(len(self._pd_cols))]
            index = self._pd_columns
        elif axis in (1, "columns"):
            results = [func(self._pd_row_series(i), *args, **kwargs) for i in range(len(self))]
            index = self._pd_index
        else:
            raise ValueError("No axis named %s for object type DataFrame" % (axis,))
        if results and all(isinstance(r, Series) for r in results):
            if axis not in (0, "index", "rows"):
                raise _unsupported("DataFrame.apply(axis=1) with a func returning a Series")
            return DataFrame(dict(zip(labels, results)))
        if any(isinstance(r, (Series, DataFrame)) for r in results):
            raise _unsupported("DataFrame.apply with a func returning a mix of Series and values")
        return Series._pd_new(column_from(results), index.copy())

    def fillna(self, value=RS.NO_VALUE, *, axis=None, inplace=_INPLACE, limit=None):
        """The missing values replaced by value: a scalar for every column,
        or a dict of column -> value (columns it doesn't name, and names that
        aren't columns, left alone)."""
        if value is RS.NO_VALUE:
            raise TypeError("NDFrame.fillna() missing 1 required positional argument: 'value'")
        inplace = inplace_given(inplace, "DataFrame.fillna")
        if axis not in (None, 0, "index", "rows") or limit is not None:
            raise _unsupported("DataFrame.fillna(axis=, limit=)")
        labels = self._pd_columns.tolist()
        if isinstance(value, dict):
            cols = [RS.fill_column(c, value[lab]) if RS.hashable(lab) and lab in value else c.copy()
                    for c, lab in zip(self._pd_cols, labels)]
        elif value is not None and not _is_scalar(value):
            raise _unsupported("DataFrame.fillna(a %s)" % type(value).__name__)
        else:
            cols = [RS.fill_column(c, value) for c in self._pd_cols]
        if inplace:
            self._pd_cols = cols
            return None
        return DataFrame._pd_new(cols, self._pd_columns.copy(), self._pd_index.copy())

    def rename(self, mapper=None, *, index=None, columns=None, axis=None, copy=None, inplace=_INPLACE, level=None,
               errors="ignore"):
        """The index's and/or the columns' labels mapped (a dict or a
        function each); `mapper` with axis (the index by default) is the
        other spelling."""
        inplace = inplace_given(inplace, "DataFrame.rename")
        if level is not None:
            raise _unsupported("DataFrame.rename(level=)")
        if mapper is not None:
            if index is not None or columns is not None:
                raise TypeError("Cannot specify both 'mapper' and any of 'index' or 'columns'")
            if axis in (1, "columns"):
                columns = mapper
            elif axis in (None, 0, "index", "rows"):
                index = mapper
            else:
                raise ValueError("No axis named %s for object type DataFrame" % (axis,))
        if index is None and columns is None:
            raise TypeError("must pass an index to rename")
        new_index = RS.relabel(self._pd_index, index, errors, "DataFrame.rename") if index is not None else self._pd_index.copy()
        new_columns = RS.relabel(self._pd_columns, columns, errors, "DataFrame.rename") if columns is not None else self._pd_columns.copy()
        out = DataFrame._pd_new([c.copy() for c in self._pd_cols], new_columns, new_index)
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def reset_index(self, level=None, *, drop=False, inplace=_INPLACE, col_level=0, col_fill="",
                    allow_duplicates=False, names=None):
        """A new RangeIndex; the old index becomes the first column (named
        after it, or 'index', or 'level_0' when 'index' is taken) unless
        drop=True."""
        inplace = inplace_given(inplace, "DataFrame.reset_index")
        if level is not None or col_level != 0 or col_fill != "" or allow_duplicates or names is not None:
            raise _unsupported("DataFrame.reset_index(level=, col_level=, col_fill=, allow_duplicates=, names=)")
        cols = [c.copy() for c in self._pd_cols]
        labels = self._pd_columns.tolist()
        if not drop:
            name = self._pd_index.name
            if name is None:
                name = "index" if "index" not in labels else "level_0"
            if name in labels:
                raise ValueError("cannot insert %s, already exists" % (name,))
            cols = [self._pd_index._pd_column().copy()] + cols
            # (pandas inserts the label: the columns keep their name)
            columns = Index([name] + labels, tupleize_cols=False, name=self._pd_columns.name)
        else:
            columns = self._pd_columns.copy()
        out = DataFrame._pd_new(cols, columns, default_index(len(self)))
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def astype(self, dtype, copy=None, errors="raise"):
        """A copy with every column as dtype, or with the columns a dict
        names as its dtypes (the others copied)."""
        if errors != "raise":
            raise _unsupported("DataFrame.astype(errors=)")
        labels = self._pd_columns.tolist()
        if isinstance(dtype, dict):
            for k in dtype:
                if k not in labels:
                    raise KeyError("Only a column name can be used for the key in a dtype mappings argument. '%s' not found in columns." % (k,))
            cols = [_astype(c, dtype[lab]) if lab in dtype else c.copy() for c, lab in zip(self._pd_cols, labels)]
        else:
            cols = [_astype(c, dtype) for c in self._pd_cols]
        return DataFrame._pd_new(cols, self._pd_columns.copy(), self._pd_index.copy())

    def sort_values(self, by, *, axis=0, ascending=True, inplace=_INPLACE, kind="quicksort", na_position="last",
                    ignore_index=False, key=None):
        """The rows in the order of the columns `by` (a label or a list of
        labels, the first one first), each ascending or not."""
        inplace = inplace_given(inplace, "DataFrame.sort_values")
        if axis not in (0, "index", "rows") or key is not None:
            raise _unsupported("DataFrame.sort_values(axis=, key=)")
        labels = list(by) if X.is_list_like(by) else [by]
        flags = S.check_ascending(ascending)
        cols = []
        for lab in labels:
            p = self._pd_columns._pd_positions(lab)
            if isinstance(p, list):
                raise ValueError("The column label '%s' is not unique." % (lab,))
            cols.append(self._pd_cols[p])
        # (one flag applies to every key; a list has one flag per key)
        if not isinstance(ascending, (list, tuple)):
            flags = flags * len(labels)
        elif len(flags) != len(labels):
            raise ValueError("Length of ascending (%d) != length of by (%d)" % (len(flags), len(labels)))
        S.check_na_position(na_position)
        S.check_kind(kind)
        out = self._pd_take_rows(S.sort_positions(cols, flags, na_position) if labels else list(range(len(self))))
        if ignore_index:
            out._pd_index = default_index(len(out))
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def drop(self, labels=None, *, axis=0, index=None, columns=None, level=None, inplace=_INPLACE, errors="raise"):
        """Without the rows (axis=0, or index=) or the columns (axis=1, or
        columns=) of labels, every one of a repeated label."""
        inplace = inplace_given(inplace, "DataFrame.drop")
        if level is not None:
            raise _unsupported("DataFrame.drop(level=)")
        if labels is not None:
            if index is not None or columns is not None:
                raise ValueError("Cannot specify both 'labels' and 'index'/'columns'")
            if axis in (0, "index", "rows"):
                index = labels
            elif axis in (1, "columns"):
                columns = labels
            else:
                raise ValueError("No axis named %s for object type DataFrame" % (axis,))
        elif index is None and columns is None:
            raise ValueError("Need to specify at least one of 'labels', 'index' or 'columns'")
        out = self
        if columns is not None:
            keep = CB.keep_positions(out._pd_columns, columns, errors)
            out = DataFrame._pd_new([out._pd_cols[j].copy() for j in keep], CB.kept_index(out._pd_columns, keep), out._pd_index.copy())
        if index is not None:
            keep = CB.keep_positions(out._pd_index, index, errors)
            out = DataFrame._pd_new([c.take(keep) for c in out._pd_cols], out._pd_columns.copy(), CB.kept_index(out._pd_index, keep))
        if out is self:
            out = self.copy()
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def melt(self, id_vars=None, value_vars=None, var_name=None, value_name="value", col_level=None, ignore_index=True):
        """Wide to long, as pandas 3.1's melt: the id_vars columns repeated
        once for each value column, a column of the value columns' labels
        (var_name, the columns' name or 'variable') and one of their values
        end to end (value_name; concat's dtype rules)."""
        if col_level is not None:
            raise _unsupported("DataFrame.melt(col_level=) (a MultiIndex)")
        labels = self._pd_columns.tolist()
        if RS.hashable(value_name) and value_name in self._pd_columns:
            raise ValueError("value_name (%s) cannot match an element in the DataFrame columns." % (value_name,))
        ids = [] if id_vars is None else (list(id_vars) if X.is_list_like(id_vars) else [id_vars])
        values = None if value_vars is None else (list(value_vars) if X.is_list_like(value_vars) else [value_vars])
        js = list(range(len(labels)))
        if ids or values:
            wanted = ids + (values or [])
            missing = [lab for lab in wanted if lab not in self._pd_columns]
            if missing:
                raise KeyError("The following id_vars or value_vars are not present in the DataFrame: %r" % (missing,))
            if values is not None:
                js = []
                for lab in wanted:
                    p = self._pd_columns._pd_positions(lab)
                    for q in (p if isinstance(p, list) else [p]):
                        if q not in js:
                            js.append(q)
        if var_name is None:
            var_name = self._pd_columns.name if self._pd_columns.name is not None else "variable"
        elif X.is_list_like(var_name) or isinstance(var_name, tuple):
            raise ValueError("var_name=%r must be a scalar." % (var_name,))
        names = ids + [var_name, value_name]
        dups = [x for x in names if names.count(x) > 1]
        if dups:
            raise ValueError("melt output columns cannot contain duplicate names: %r" % (list(dict.fromkeys(dups)),))
        id_js = []
        for lab in ids:
            p = self._pd_columns._pd_positions(lab)
            if isinstance(p, list):
                raise _unsupported("DataFrame.melt with a repeated id column label")
            id_js.append(p)
        value_js = [j for j in js if j not in id_js]
        n, k = len(self), len(value_js)
        cols = [CB.join_columns([self._pd_cols[j]] * k) if k else self._pd_cols[j].take([]) for j in id_js]
        var_labels = self._pd_columns._pd_column().take([j for j in value_js for _ in range(n)])
        cols.append(var_labels)
        cols.append(CB.join_columns([self._pd_cols[j] for j in value_js]) if k else Column("float64", np.array([], dtype=np.float64)))
        index = default_index(n * k) if ignore_index else self._pd_index._pd_take(list(range(n)) * k)
        return DataFrame._pd_new(cols, Index(names), index)

    def describe(self, percentiles=None, include=None, exclude=None):
        """Series.describe of each numeric column (or of every column when
        none is numeric, or include='all', or those include/exclude select),
        side by side: the rows of the shortest first (count, unique, top,
        freq before mean, std, ...), NaN where a column has no such row."""
        qs = ST.refine_percentiles(percentiles)
        if not self._pd_cols:
            raise ValueError("Cannot describe a DataFrame without columns")
        dtypes = [c.dtype for c in self._pd_cols]
        every = list(range(len(dtypes)))
        if include is None and exclude is None:
            keep = [j for j, d in enumerate(dtypes) if ST.is_numeric(d) or d is DT] or every
        elif isinstance(include, str) and include == "all":
            if exclude is not None:
                raise ValueError("exclude must be None when include is 'all'")
            keep = every
        else:
            keep = ST.select_columns(dtypes, include, exclude)
            if not keep:
                raise ValueError("No columns match the specified include or exclude data types")
        labels = ST.format_percentiles(qs)
        descs = [ST.describe_column(self._pd_cols[j], qs, labels, "DataFrame.describe") for j in keep]
        names = []
        for d in sorted(descs, key=lambda d: len(d[0])):
            for x in d[0]:
                if x not in names:
                    names.append(x)
        cols = []
        for (nm, values, forced), j in zip(descs, keep):
            got = dict(zip(nm, values))
            row = [got[x] if x in got else float("nan") for x in names]
            cols.append(ST.describe_values(row, forced, ST.is_numeric(dtypes[j])))
        return DataFrame._pd_new(cols, self._pd_columns._pd_take(keep), Index(names))

    def corr(self, method="pearson", min_periods=1, numeric_only=False):
        """Pearson's correlation of each pair of columns over the rows where
        both are finite (pandas' nancorr, see _pd_stats): NaN for a constant
        column or fewer than min_periods rows. Columns convert as
        to_numpy(dtype=float) does; numeric_only keeps the numbers and bools."""
        ST.check_method(method, "DataFrame.corr")
        js = [j for j, c in enumerate(self._pd_cols) if not numeric_only or c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool"]
        mat = ST.float_columns([self._pd_cols[j] for j in js], "DataFrame.corr")
        minp = 1 if min_periods is None else int(min_periods)
        out = ST.callable_corr(mat, method, minp) if callable(method) else ST.nancorr(mat, minp)
        labels = self._pd_columns._pd_take(js)
        cols = [Column("float64", np.array([out[i][j] for i in range(len(js))], dtype=np.float64)) for j in range(len(js))]
        return DataFrame._pd_new(cols, labels, labels.copy())

    def groupby(self, by=None, level=None, *, as_index=True, sort=True, group_keys=True, observed=True, dropna=True):
        """The frame grouped by one key (a column label, a Series of the same
        labels, a list of keys, or the index); see _pd_groupby."""
        from ._pd_groupby import group_frame
        return group_frame(self, by, level, as_index, sort, group_keys, observed, dropna)

    def memory_usage(self, index=True, deep=False):
        """The bytes pandas counts for each column (and the index, first,
        labelled 'Index'): a Series of int64; see _pd_info."""
        if deep:
            INF.check_deep("DataFrame.memory_usage(deep=True)", self._pd_cols, self._pd_index if index else None)
        sizes = [INF.column_nbytes(c) for c in self._pd_cols]
        labels = self._pd_columns.tolist()
        if index:
            sizes = [INF.index_nbytes(self._pd_index)] + sizes
            labels = ["Index"] + labels
        return Series._pd_new(Column("int64", np.array(sizes, dtype=np.int64)), Index(labels, tupleize_cols=False) if index else self._pd_columns.copy())

    def info(self, verbose=None, buf=None, max_cols=None, memory_usage=None, show_counts=None):
        return INF.frame_info(self, verbose, buf, max_cols, memory_usage, show_counts)

    def __getattr__(self, name):
        if not name.startswith("_pd_") and not name.startswith("__"):
            if name in self._pd_columns:
                return self[name]
            from ._pd_names import DATAFRAME
            if name in DATAFRAME:
                raise unsupported_name("DataFrame.%s" % name)
        raise AttributeError("'DataFrame' object has no attribute '%s'" % name)

    # --- arithmetic (_pd_frame_arith) ---------------------------------------

    def __add__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "add")

    def __radd__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "add", True)

    def __sub__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub")

    def __rsub__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub", True)

    def __mul__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul")

    def __rmul__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul", True)

    def __truediv__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv")

    def __rtruediv__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", True)

    def __floordiv__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv")

    def __rfloordiv__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv", True)

    def __mod__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mod")

    def __rmod__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mod", True)

    def __pow__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "pow")

    def __rpow__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "pow", True)

    def __matmul__(self, other):
        raise _unsupported("DataFrame.__matmul__ (a matrix product)")

    def __rmatmul__(self, other):
        raise _unsupported("DataFrame.__rmatmul__ (a matrix product)")

    def __divmod__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv"), FA.binary(self, other, "mod")

    def __rdivmod__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv", True), FA.binary(self, other, "mod", True)

    def __neg__(self):
        from . import _pd_frame_arith as FA
        return FA.unary(self, "neg")

    def __pos__(self):
        from . import _pd_frame_arith as FA
        return FA.unary(self, "pos")

    def __abs__(self):
        from . import _pd_frame_arith as FA
        return FA.unary(self, "abs")

    def abs(self):
        """Each value's absolute value."""
        return self.__abs__()

    def add(self, other, axis="columns", level=None, fill_value=None):
        """Named add: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "add", False, fill_value, axis, level, True)

    def sub(self, other, axis="columns", level=None, fill_value=None):
        """Named sub: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub", False, fill_value, axis, level, True)

    def subtract(self, other, axis="columns", level=None, fill_value=None):
        """Named sub: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub", False, fill_value, axis, level, True)

    def mul(self, other, axis="columns", level=None, fill_value=None):
        """Named mul: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul", False, fill_value, axis, level, True)

    def multiply(self, other, axis="columns", level=None, fill_value=None):
        """Named mul: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul", False, fill_value, axis, level, True)

    def truediv(self, other, axis="columns", level=None, fill_value=None):
        """Named truediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", False, fill_value, axis, level, True)

    def div(self, other, axis="columns", level=None, fill_value=None):
        """Named truediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", False, fill_value, axis, level, True)

    def divide(self, other, axis="columns", level=None, fill_value=None):
        """Named truediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", False, fill_value, axis, level, True)

    def floordiv(self, other, axis="columns", level=None, fill_value=None):
        """Named floordiv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv", False, fill_value, axis, level, True)

    def mod(self, other, axis="columns", level=None, fill_value=None):
        """Named mod: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mod", False, fill_value, axis, level, True)

    def pow(self, other, axis="columns", level=None, fill_value=None):
        """Named pow: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "pow", False, fill_value, axis, level, True)

    def radd(self, other, axis="columns", level=None, fill_value=None):
        """Named radd: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "add", True, fill_value, axis, level, True)

    def rsub(self, other, axis="columns", level=None, fill_value=None):
        """Named rsub: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub", True, fill_value, axis, level, True)

    def rmul(self, other, axis="columns", level=None, fill_value=None):
        """Named rmul: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul", True, fill_value, axis, level, True)

    def rtruediv(self, other, axis="columns", level=None, fill_value=None):
        """Named rtruediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", True, fill_value, axis, level, True)

    def rdiv(self, other, axis="columns", level=None, fill_value=None):
        """Named rtruediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", True, fill_value, axis, level, True)

    def rfloordiv(self, other, axis="columns", level=None, fill_value=None):
        """Named rfloordiv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv", True, fill_value, axis, level, True)

    def rmod(self, other, axis="columns", level=None, fill_value=None):
        """Named rmod: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mod", True, fill_value, axis, level, True)

    def rpow(self, other, axis="columns", level=None, fill_value=None):
        """Named rpow: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "pow", True, fill_value, axis, level, True)

    # --- comparisons (_pd_frame_arith.compare) ------------------------------

    def __eq__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "eq")

    def __ne__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "ne")

    def __lt__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "lt")

    def __le__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "le")

    def __gt__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "gt")

    def __ge__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "ge")

    def eq(self, other, axis="columns", level=None):
        """Named eq: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "eq", axis, level, True)

    def ne(self, other, axis="columns", level=None):
        """Named ne: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "ne", axis, level, True)

    def lt(self, other, axis="columns", level=None):
        """Named lt: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "lt", axis, level, True)

    def le(self, other, axis="columns", level=None):
        """Named le: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "le", axis, level, True)

    def gt(self, other, axis="columns", level=None):
        """Named gt: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "gt", axis, level, True)

    def ge(self, other, axis="columns", level=None):
        """Named ge: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "ge", axis, level, True)


    def __setitem__(self, key, value):
        if isinstance(key, DataFrame):
            raise _unsupported("DataFrame[DataFrame] = value (where)")
        X.refuse_categorical_key(key)
        value = _unbox_0d(value)
        if _is_2d_bool(key):
            self._pd_set_where(key, value, "[]")
            return
        if isinstance(key, slice) or X.is_bool_key(key):
            rows = X.getitem_slice_positions(self._pd_index, key) if isinstance(key, slice) \
                else X.mask_positions(key, len(self), self._pd_index)
            self._pd_set(rows, list(range(len(self._pd_cols))), value,
                         full=isinstance(key, slice) and _all_rows(rows, len(self)))
            return
        if X.is_list_like(key):
            raise _unsupported("DataFrame[list of labels] = value")
        self._pd_set_column(key, value)

    def _pd_set_column(self, label, value):
        """df[label] = value: replace (or add) the whole column. Everything
        is computed before anything is committed, so a refusal (or an error)
        leaves the frame as it was."""
        n = len(self)
        index, others = self._pd_index, None
        if isinstance(value, DataFrame):
            raise _unsupported("DataFrame[label] = DataFrame")
        if isinstance(value, dict):
            # (a dict is a Series of its keys, aligned on the rows as one)
            value = Series(value)
        if not n and not _is_scalar(value) and len(value):
            # (a frame without rows takes the value's labels (a list's a RangeIndex), its own name kept if it has
            # one; its columns become all missing, as pandas' _ensure_valid_index)
            name = self._pd_index.name
            if isinstance(value, Series):
                index = value.index.copy() if name is None else value.index.copy(name=name)
            else:
                index = default_index(len(value))
                index.name = name
            n = len(index)
            others = [_all_missing(c, n) for c in self._pd_cols]
        if isinstance(value, Series):
            s = value if value.index.equals(index) else value._pd_reindex(index)
            col = s._pd_col.copy()
        elif _is_scalar(value):
            col = column_from([value] * n)
        else:
            col = column_from(value)
            if len(col) != n:
                raise ValueError("Length of values (%d) does not match length of index (%d)" % (len(col), n))
        try:
            p = self._pd_columns._pd_positions(label)
        except KeyError:
            p = None
        if isinstance(p, list):
            raise _unsupported("setting a duplicated column label")
        columns = None
        if p is None:
            columns = Index(self._pd_columns.tolist() + [label], tupleize_cols=False) if len(self._pd_columns) or not isinstance(self._pd_columns, RangeIndex) else Index([label], tupleize_cols=False)
        # (committed)
        self._pd_index = index
        if others is not None:
            self._pd_cols = others
        if p is None:
            self._pd_cols.append(col)
            self._pd_columns = columns
        else:
            self._pd_cols[p] = col

    def _pd_set_where(self, key, value, via):
        """df[mask] = value for a 2-D bool array of the frame's shape: each
        cell where the mask is True, a scalar value as pandas' where sets it
        (a missing one makes an integer column float64). df.iloc[mask] =
        value: numpy's IndexError, or a refusal where pandas' result depends
        on its blocks."""
        from ._pd_column import prepare_set, commit_set
        shape = (len(self), len(self._pd_cols))
        rows = key.tolist()
        if via == "[]":
            if tuple(key.shape) != shape:
                raise ValueError("Array conditional must be same shape as self")
        else:
            for axis in (0, 1):
                if key.shape[axis] != shape[axis]:
                    raise IndexError("boolean index did not match indexed array along axis %d; size of axis is %d but "
                                     "size of corresponding boolean axis is %d" % (axis, shape[axis], key.shape[axis]))
        if not _is_scalar(value):
            # (pandas fills the True cells of one block in order, and refuses a list for several blocks)
            raise _unsupported("DataFrame%s[2-D bool array] = a list-like (pandas' result depends on its internal "
                               "blocks)" % ("" if via == "[]" else ".iloc"))
        if via != "[]" and len(self._pd_cols) == 1:
            # (one column is always one block: its True cells set (pandas' TypeError for a value it can't hold);
            # numpy's IndexError for None or NaN into a numeric column that can't hold it (the block pandas makes for
            # it is 1-D), and for any value a str or category column (a 1-D array) can hold)
            from ._pd_category import CatColumn
            from ._pd_datetime import NaT
            c = self._pd_cols[0]
            d = c.dtype
            nan_like = is_missing(value) and value is not NaT
            if (d in INTS or d in FLOATS) and nan_like and not (d in FLOATS and isinstance(value, float)) or \
                    d is STR and (isinstance(value, str) or is_missing(value)) or \
                    isinstance(c, CatColumn) and is_missing(value):
                raise IndexError("too many indices for array: array is 1-dimensional, but 2 were indexed")
        elif via != "[]":
            # (pandas sets through numpy into the True cells of a frame it holds as one block that can hold the value,
            # and raises numpy's IndexError otherwise: always for columns of several dtypes, and for a value the
            # dtype can't hold; for columns of one dtype that can, the result depends on how pandas holds them, so it
            # is refused)
            from ._pd_column import _holdable
            dts = set(str(c.dtype) for c in self._pd_cols)
            holds = False
            if len(dts) == 1:
                d = self._pd_cols[0].dtype
                if is_missing(value):
                    holds = d in FLOATS and isinstance(value, float)
                else:
                    try:
                        _holdable(d, value)
                        holds = True
                    except (TypeError, ValueError, NotImplementedError):
                        holds = False
            if holds:
                raise _unsupported("DataFrame.iloc[2-D bool array] = a value on columns of one dtype (pandas' result "
                                   "depends on its internal blocks)")
            raise IndexError("too many indices for array: array is 1-dimensional, but 2 were indexed")
        done = []
        try:
            for j in range(len(self._pd_cols)):
                pos = [i for i, r in enumerate(rows) if r[j]]
                done.append((j, prepare_set(self._pd_cols[j], pos, [value] * len(pos))))
        except NotImplementedError:
            raise
        except Exception:
            for j, prepared in done:
                self._pd_cols[j] = commit_set(prepared)
            raise
        for j, prepared in done:
            self._pd_cols[j] = commit_set(prepared)

    def _pd_align_value(self, rows, rs, cols, cs, value):
        """A Series (or dict) value aligned as pandas' _align_series: on the
        rows' labels when rows are a list, mask or slice (and repeated for
        each column when columns are too), on the columns' labels for one
        row; a Series is never aligned for one cell. Returns the aligned
        Series and whether it is repeated per column."""
        ser = value if isinstance(value, Series) else Series(value)
        if rs and cs:
            raise ValueError("Incompatible indexer with Series")
        if not rs:
            return _align_rhs(ser, self._pd_index._pd_take(rows)), not cs
        return _align_rhs(ser, self._pd_columns._pd_take(cols)), False

    def _pd_refuse_block_upcast(self, value, aligned):
        # (pandas sets a dict or Series value into a frame of one integer or bool block as a whole when the value's
        # own values fit the block, so a missing value from the alignment changes every column's dtype; Sagebrush
        # doesn't track pandas' blocks, so that case is refused rather than given per column)
        from ._pd_column import _holdable
        ds = set(str(c.dtype) for c in self._pd_cols)
        if len(self._pd_cols) < 2 or len(ds) != 1:
            return
        d = self._pd_cols[0].dtype
        if d not in INTS and d != "bool":
            return
        if not bool(aligned._pd_col.isna().any()):
            return
        raw = list(value.values()) if isinstance(value, dict) else value.tolist()
        try:
            if any(is_missing(v) for v in raw):
                return
            for v in raw:
                _holdable(d, v)
        except (TypeError, ValueError, NotImplementedError):
            return
        raise _unsupported("setting a dict or Series value with labels missing from it into a frame whose columns "
                           "are all %s (pandas' result depends on its internal blocks)" % (d,))

    def _pd_one_block(self, what, guess=None):
        """Whether pandas holds this frame as one block, where its setting
        differs from setting column by column: True for one column, False for
        columns of several dtypes; columns of one dtype may be either (pandas
        joins them only when it consolidates), so what is refused, or guess
        given (the answer Sagebrush gave before it told the cases apart). A
        str or category column is a block of its own, set column by column."""
        from ._pd_category import CatColumn
        if any(c.dtype is STR or isinstance(c, CatColumn) for c in self._pd_cols):
            return False
        if len(self._pd_cols) == 1:
            return True
        if len(set(str(c.dtype) for c in self._pd_cols)) > 1:
            return False
        if guess is not None:
            return guess
        raise _unsupported("%s of a frame whose columns are all %s (pandas' result depends on its internal blocks)"
                           % (what, self._pd_cols[0].dtype))

    def _pd_holds(self, j, row, vals, value):
        """Whether column j holds the values vals (of the list-like value) as
        they are, pandas' can_hold_element: no missing value in an integer
        column, no object array in a numeric one (a bool one: of bools), else as
        prepare_set takes them."""
        from ._pd_column import prepare_set
        col = self._pd_cols[j]
        if col.dtype in INTS and any(is_missing(v) for v in vals):
            return False
        if _value_dtype(value) == "object" and (col.dtype in INTS or col.dtype in FLOATS or
                                                col.dtype == "bool" and not all(isinstance(v, (bool, np.bool_)) for v in vals)):
            # (an object array goes into no numeric block, into a bool one only of bools)
            return False
        if _is_category_series(value):
            # (a str array holds a category of strings; another block takes a category's values as an array of its
            # categories' dtype)
            if col.dtype is STR:
                return _str_categories(value)
            value = Series._pd_new(value._pd_col.decoded(), value._pd_index)
        try:
            prepare_set(col, [row] * len(vals), vals, _shown(value), False, False, False, _value_dtype(value))
        except (TypeError, ValueError):
            return False
        return True

    def _pd_holds_whole(self, value):
        """Whether this frame's one block (column 0's dtype) holds value, a
        scalar or the values of a list-like, of which it has at least one."""
        vals = [value] if _is_scalar(value) else _own_values(value)
        return bool(vals) and self._pd_holds(0, 0, vals, value)

    def _pd_array_block_holds(self, value, vals):
        """Whether this frame is one str or category column whose array holds
        the list-like value (vals its values), pandas' can_hold_element: a
        category any value, a str array strings and missing values, not as
        numbers (a Series or array of NaN is a float one)."""
        from ._pd_category import CatColumn
        if len(self._pd_cols) != 1 or isinstance(value, dict):
            return False
        col = self._pd_cols[0]
        if isinstance(col, CatColumn):
            return True
        if col.dtype is not STR:
            return False
        if _is_category_series(value):
            return _str_categories(value)
        vd = _value_dtype(value)
        if isinstance(value, Series) and value._pd_col.dtype is STR or \
                isinstance(value, Index) and value._pd_column().dtype is STR or vd is not None and vd.startswith("<U"):
            return True
        if vd is not None and vd != "object":
            return False
        return all(isinstance(v, str) or is_missing(v) for v in vals) and \
            (vd == "object" or isinstance(value, (list, tuple)))

    def _pd_refuse_2d_column(self, j, value, full, nr):
        # (a 2-D array of one column set at one column label: pandas sets it through numpy into a frame held as one
        # numpy block, which raises (its TypeError for all the rows, numpy's ValueError otherwise), and column by
        # column into a frame of several blocks, which takes it; columns of several dtypes are several blocks,
        # columns of one dtype may be either, so that case is refused)
        from ._pd_category import CatColumn
        d = self._pd_cols[j].dtype
        if d is STR or isinstance(self._pd_cols[j], CatColumn):
            return
        n = value.shape[0]
        if not full and nr and n != 1 and n != nr:
            # (rows other than the selected ones (nor one to broadcast): numpy's ValueError in either kind of frame)
            raise ValueError("setting an array element with a sequence.")
        if not self._pd_one_block("setting a 2-D array at one column label"):
            return
        if full:
            raise TypeError("Invalid value '%s' for dtype '%s'" % (value, d))
        raise ValueError("setting an array element with a sequence.")

    def _pd_set(self, rows, cols, value, rs=False, cs=False, via=None, full=False, null=False, sliced=False):
        """Set the cells rows x cols (rs, cs: a scalar key on that axis; sliced:
        rows given by a slice, for pandas' messages) with
        pandas 3.1's rules: value a scalar, a list per row (one column), a
        value per column (repeated down the rows), or a list of rows; a dict,
        or by .loc a Series, aligned on the labels first. Each column's
        values are checked before any is written: a refusal leaves the frame
        as it was, and pandas' own error (raised column by column) leaves
        the columns before it set, as pandas does. null: no row selected by
        an array or an empty slice (see _pd_null_setter)."""
        from ._pd_column import prepare_set, commit_set
        nr, nc = len(rows), len(cols)
        if isinstance(value, DataFrame):
            raise _unsupported("setting cells from a DataFrame")
        tiled = False
        if isinstance(value, dict) and via in ("loc", "iloc") or isinstance(value, Series) and via == "loc":
            aligned, tiled = self._pd_align_value(rows, rs, cols, cs, value)
            if tiled and not nc:
                # (lists or slices on both axes, no column: pandas reshapes the value's no values to its rows, numpy's
                # ValueError)
                raise ValueError("cannot reshape array of size 0 into shape (0,newaxis)")
            if tiled and not nr:
                # (lists or slices on both axes, no row: the value reindexed on no labels, nothing set)
                return
            if rs and not nc:
                # (one row, no column: the value as it is for no cells; numpy broadcasts one value (or none) to them in
                # a frame of one block, column by column pandas' length check takes none; columns of one dtype taken as
                # several blocks, as before)
                n = len(value)
                if self._pd_one_block("DataFrame.loc[row, no columns] = a Series or dict", False) and \
                        self._pd_holds(0, 0, _own_values(value), value):
                    # (a block that holds the value's values; else column by column)
                    if n > 1:
                        raise ValueError("setting an array element with a sequence.")
                elif n:
                    raise ValueError("Must have equal len keys and value when setting with an iterable")
                return
            # (otherwise with nothing selected on the axis it is aligned on, the value as it is: pandas' length checks
            # below decide)
            if not cs:
                # (pandas sets one column by itself, never through its block)
                self._pd_refuse_block_upcast(value, aligned)
            value = aligned
        if cs and isinstance(value, np.ndarray) and value.ndim == 2 and value.shape[1] == 1 and \
                (rs or value.shape[0] != 1):
            # (numpy broadcasts a (1, 1) array to a list of rows)
            self._pd_refuse_2d_column(cols[0], value, full, nr)
        plan = []  # (column position, values, shown, listed): prepare_set's arguments
        if _is_scalar(value):
            plan = [(j, [value] * nr, None, False) for j in cols]
        else:
            vals = value.tolist() if isinstance(value, (Series, np.ndarray, Index)) else list(value)
            if via in ("loc", "iloc") and (tiled or nc == 1 and nr == len(vals) and not rs) and not \
                    (isinstance(value, (list, tuple)) and vals and all(isinstance(v, (list, tuple)) for v in vals)):
                # (a category Series set as an array: its values, checked against the columns' dtypes)
                tc = [self._pd_cols[j] for j in cols]
                if _is_category_series(value) and via == "iloc" and cs and full and \
                        any(c.dtype in INTS for c in tc):
                    # (an integer column replaced whole by .iloc: pandas' TypeError for a category's array)
                    raise TypeError("Invalid value '%s' for dtype '%s'" % (value.tolist(), tc[0].dtype))
                value = _materialised(value, tc, cast=not (via == "loc" and not full))
                vals = value.tolist() if isinstance(value, (Series, np.ndarray, Index)) else list(value)
            if tiled:
                plan = [(j, vals, _shown(value), False) for j in cols]
            elif vals and all(isinstance(v, (list, tuple)) for v in vals):
                if len(vals) == nr and all(len(v) == nc for v in vals):
                    plan = [(j, [r[k] for r in vals], str(value[:, k]) if isinstance(value, np.ndarray) else str([r[k] for r in vals]),
                             not isinstance(value, np.ndarray)) for k, j in enumerate(cols)]
                else:
                    raise ValueError("Must have equal len keys and value when setting with an iterable")
            elif nc == 1 and nr != len(vals) and not rs and self._pd_array_block_holds(value, vals):
                # (a frame of one str or category column is one block of pandas' own array, which checks the length of
                # a value it holds)
                raise ValueError("cannot set using a %s indexer with a different length than the value"
                                 % ("slice" if sliced else "list-like"))
            elif nc == 1 and nr == len(vals) and not rs:
                plan = [(cols[0], vals, _shown(value), isinstance(value, (list, tuple)))]
            elif nc == 1 and nr != 0 and nr != len(vals):
                if len(vals) == 1 and not cs:
                    if isinstance(value, Series) and not (self._pd_one_block(
                            "DataFrame.iloc[rows, [column]] = a one-value Series", True) and
                            self._pd_holds(cols[0], rows[0], vals, value)):
                        # (column by column, pandas takes a one-value Series' value at the label 0, its KeyError where
                        # it has none; numpy broadcasts it in a frame of one block that holds it; columns of one dtype
                        # taken as one block)
                        try:
                            p = value.index.get_loc(0)
                        except (KeyError, TypeError):
                            raise KeyError(0) from None
                        vals = [value._pd_col.value(p)]
                    plan = [(cols[0], vals * nr, None, False)]
                else:
                    raise ValueError("Must have equal len keys and value when setting with an iterable")
            elif nr == 0 and len(vals) == len(self):
                plan = []
            elif nc == len(vals):
                plan = [(j, [v] * nr, None, False) for j, v in zip(cols, vals)]
            else:
                raise ValueError("Must have equal len keys and value when setting with an iterable")
        done = []
        try:
            vdt = _value_dtype(value) if not _is_scalar(value) else None
            for j, vs, shown, listed in plan:
                done.append((j, prepare_set(self._pd_cols[j], rows, vs, shown, False, listed, full,
                                            vdt if shown is not None and not listed else None)))
        except NotImplementedError:
            raise
        except Exception:
            for j, prepared in done:
                self._pd_cols[j] = commit_set(prepared)
            raise
        if null and self._pd_null_setter(value):
            return
        for j, prepared in done:
            self._pd_cols[j] = commit_set(prepared)

    def _pd_null_setter(self, value):
        """Whether pandas sets no row column by column, where its null setter
        (_setitem_single_column) sets nothing and copies nothing (so a
        groupby key that is a view of a column stays one): in a frame of
        several blocks, or of one block that can't hold the value (pandas'
        can_hold_element); one block that holds it is set through it (a copy,
        on write). Columns of one dtype taken as one block."""
        from ._pd_category import CatColumn
        if not len(self) or not self._pd_cols or len(self._pd_cols) == 1 and (self._pd_cols[0].dtype is STR or
                                                                              isinstance(self._pd_cols[0], CatColumn)):
            # (an extension array holds any value; no column, nothing to set)
            return False
        if not self._pd_one_block("setting no row", True):
            return True
        if _is_scalar(value):
            vals = [value]
        elif isinstance(value, (Series, np.ndarray, Index)):
            vals = value.tolist()
        else:
            vals = list(value)
        try:
            return not self._pd_holds(0, 0, vals, value)
        except NotImplementedError:
            return False

    def _pd_enlarge_row(self, label, value):
        """df.loc[new_label] = value: append a row (a dict or Series aligned
        on the columns, missing where it has no value), with pandas' dtype
        rules and Pandas4Warning per column; nothing committed before every
        column is made."""
        from ._pd_column import enlarge_column
        nc = len(self._pd_cols)
        index = _grown_index(self._pd_index, label)
        if not nc:
            self._pd_index = index
            return
        value = _unbox_0d(value)
        dtype = None
        if isinstance(value, (Series, dict)):
            ser = _align_rhs(value, self._pd_columns) if isinstance(value, Series) else None
            if ser is None:
                # (pandas' Series(dict, index=columns): the dict's keys as an Index, matched to the columns by its
                # lookup rules (a bool key never matches a number column), each value as given)
                from ._pd_align import reindex_positions
                raw = list(value.values())
                keys = Index(list(value.keys()), tupleize_cols=False) if value else Index([], dtype="object")
                pos = reindex_positions(keys, self._pd_columns)
                vals = raw if pos is None else [float("nan") if p < 0 else raw[p] for p in pos]
            else:
                vals = ser._pd_col.tolist()
                dtype = ser._pd_col.dtype
        elif _is_scalar(value):
            vals = [value] * nc
        else:
            vals = value.tolist() if isinstance(value, (np.ndarray, Index)) else list(value)
            if len(vals) != nc:
                raise ValueError("cannot set a row with mismatched columns")
        cols, msgs = [], []
        if not len(self):
            # (a frame without rows takes the row's own dtypes, inferred per value, or a Series' dtype)
            cols = [column_from([v], dtype) for v in vals]
        else:
            for c, v in zip(self._pd_cols, vals):
                col, msg = enlarge_column(c, v)
                cols.append(col)
                if msg is not None:
                    msgs.append(msg)
        self._pd_cols = cols
        self._pd_index = index
        if msgs:
            import warnings
            from .errors import Pandas4Warning
            for msg in msgs:
                warnings.warn(msg, Pandas4Warning, stacklevel=4)

    @property
    def loc(self):
        return _FrameLoc(self)

    @property
    def iloc(self):
        return _FrameILoc(self)

    # --- reprs -------------------------------------------------------------

    def __repr__(self):
        return _pd_repr.frame_repr(self)

    __str__ = __repr__

    def _repr_html_(self):
        return _pd_repr.frame_repr_html(self)

    def to_string(self, *args, **kwargs):
        if args or kwargs:
            raise _unsupported("DataFrame.to_string arguments")
        return _pd_repr.frame_repr(self)

    __hash__ = None


def _all_missing(col, n):
    """An empty column made n missing values, as pandas reindexes it: an
    integer one float64, a bool one object, a float, str, object, datetime
    or category one its own dtype."""
    d = col.dtype
    if d in INTS or d == "float64":
        return Column("float64", np.full(n, np.nan, dtype=np.float64))
    if d == "float32":
        return Column("float32", np.full(n, np.nan, dtype=np.float32))
    if d is STR:
        return Column(STR, [float("nan")] * n)
    if d == "bool" or d == "object":
        return Column("object", [float("nan")] * n)
    if d is DT:
        from ._pd_datetime import NAT_INT
        return Column(DT, np.full(n, NAT_INT, dtype=np.int64))
    from ._pd_category import CatColumn
    if isinstance(col, CatColumn):
        return CatColumn(d, np.full(n, -1, dtype=col._pd_codes.dtype))
    raise _unsupported("giving rows to an empty frame with a %s column" % (d,))


def _all_rows(rows, n):
    # (a slice's positions that are every row, in order: pandas' full setter)
    return list(rows) == list(range(n))


def _refuse_2d_in_tuple(key):
    # (a 2-D bool array with another key: numpy's IndexError, as pandas gives it)
    if isinstance(key, tuple) and len(key) == 2 and any(_is_2d_bool(k) for k in key):
        raise IndexError("too many indices for array: array is 2-dimensional, but 3 were indexed")


def _empty_columns():
    return RangeIndex(0, 0)


def _is_all(k):
    return isinstance(k, slice) and k.start is None and k.stop is None and k.step is None


def _split(key):
    if isinstance(key, tuple):
        if len(key) != 2:
            from .errors import IndexingError
            raise IndexingError("Too many indexers")
        return key[0], key[1]
    return key, slice(None)


class _FrameILoc(object):
    __slots__ = ("_pd_obj",)

    def __init__(self, obj):
        self._pd_obj = obj

    def __getitem__(self, key):
        f = self._pd_obj
        if isinstance(key, tuple):
            key = tuple(X.apply_if_callable(k, f) for k in key)
        else:
            k = X.apply_if_callable(key, f)
            if k is not key and isinstance(k, tuple):
                raise ValueError("Returning a tuple from a callable with iloc is not allowed.")
            key = k
        rk, ck = _split(key)
        rows, rs = X.iloc_positions(rk, len(f), labels=f._pd_index)
        # (a column out of bounds says numpy's message only after a scalar row, as pandas: df.iloc[0, 5];
        # after a slice or a list it is pandas' own: df.iloc[:, 5])
        cols, cs = X.iloc_positions(ck, len(f._pd_cols), axis=1 if rs else 0, labels=f._pd_columns)
        return f._pd_select(rows, rs, cols, cs, view=not X.has_negative(rk))

    def __setitem__(self, key, value):
        f = self._pd_obj
        if _is_2d_bool(key):
            f._pd_set_where(key, _unbox_0d(value), "iloc")
            return
        _refuse_2d_in_tuple(key)
        rk, ck = _split(key)
        if any(_empty_float(k) for k in (rk, ck)) and len(f._pd_cols) and not (
                f._pd_one_block("DataFrame.iloc[empty float array] = value", False) and
                not (isinstance(value, dict) and _empty_float(ck)) and f._pd_holds_whole(_unbox_0d(value))):
            # (an empty float array selects nothing in a frame of several blocks, column by column, as an empty integer
            # array: the other key and the value are still checked; numpy's IndexError (below) for one block that holds
            # the value (not one with no values, nor a dict for no columns, which pandas reshapes first); columns of one
            # dtype taken as several blocks)
            rk, ck = [np.array([], dtype=np.int64) if _empty_float(k) else k for k in (rk, ck)]
        rows, rs = X.iloc_positions(rk, len(f), setting=True)
        cols, cs = X.iloc_positions(ck, len(f._pd_cols), axis=1, setting=True)
        if not isinstance(key, tuple) and not rows and not rs and isinstance(value, dict) and len(value) and \
                len(f._pd_cols) and f._pd_one_block("DataFrame.iloc[rows] = a dict, no row selected,", True) and \
                f._pd_holds(0, 0, _own_values(value), value):
            # (as by .loc: one block that holds the dict's values takes it reindexed on no labels as numpy does)
            raise ValueError("setting an array element with a sequence.")
        # (pandas' null setter: no row from an array (a list stays one) or a slice whose bounds are equal)
        null = not rs and not rows and (isinstance(rk, slice) and rk.start is not None and rk.start == rk.stop or
                                        isinstance(rk, (np.ndarray, Index, Series)) and not X.is_bool_key(rk))
        f._pd_set(rows, cols, _unbox_0d(value), rs, cs, "iloc", full=isinstance(rk, slice) and _all_rows(rows, len(f)),
                  null=null, sliced=isinstance(rk, slice))


def _empty_float(key):
    return isinstance(key, np.ndarray) and key.dtype.kind == "f" and key.shape == (0,)


def _own_values(value):
    # (a dict's values, or a list-like's)
    if isinstance(value, dict):
        return list(value.values())
    return value.tolist() if isinstance(value, (Series, np.ndarray, Index)) else list(value)


def _is_category_series(value):
    from ._pd_category import CatColumn
    return isinstance(value, Series) and isinstance(value._pd_col, CatColumn)


def _str_categories(value):
    # (a category Series of string categories, which pandas' str array holds)
    cats = value._pd_col.dtype.categories
    cats = [] if cats is None else list(cats)
    return bool(cats) and all(isinstance(c, str) for c in cats)


class _FrameLoc(object):
    __slots__ = ("_pd_obj",)

    def __init__(self, obj):
        self._pd_obj = obj

    def __getitem__(self, key):
        f = self._pd_obj
        key = tuple(X.apply_if_callable(k, f) for k in key) if isinstance(key, tuple) else X.apply_if_callable(key, f)
        rk, ck = _split(key)
        rows, rs = X.loc_positions(f._pd_index, rk, read=True)
        cols, cs = X.loc_positions(f._pd_columns, ck, "columns", read=True)
        return f._pd_select(rows, rs, cols, cs, view=not _label_list(rk))

    def __setitem__(self, key, value):
        f = self._pd_obj
        if _is_2d_bool(key):
            # (the rows of the mask's True coordinates, every column, as pandas sets them)
            f._pd_set(_mask_2d_positions(key, len(f)), list(range(len(f._pd_cols))), _unbox_0d(value), False, False, "loc")
            return
        _refuse_2d_in_tuple(key)
        rk, ck = _split(key)
        # (a new column label with all rows: added, as df[label] = value)
        if X.is_scalar_key(rk) and rk not in f._pd_index:
            X.refuse_bool_label(rk)
        if X.is_scalar_key(ck) and ck not in f._pd_columns:
            X.refuse_bool_label(ck)
            if _is_all(rk):
                f._pd_set_column(ck, _unbox_0d(value))
                return
            raise _unsupported("DataFrame.loc[rows, new_label] = value")
        if X.is_scalar_key(rk) and rk not in f._pd_index:
            if _is_all(ck):
                f._pd_enlarge_row(rk, value)
                return
            raise _unsupported("DataFrame.loc[new_label, columns] = value")
        rows, rs = X.loc_positions(f._pd_index, rk)
        cols, cs = X.loc_positions(f._pd_columns, ck)
        if not isinstance(key, tuple) and not rows and isinstance(value, (Series, dict)) and len(value) and \
                len(f._pd_cols) and f._pd_one_block("DataFrame.loc[rows] = a Series or dict, no row selected,", True) and \
                f._pd_holds(0, 0, list(value.values()) if isinstance(value, dict) else value.tolist(), value):
            # (no row selected: one block that holds the value's values takes it reindexed on no labels as numpy does,
            # raising its ValueError; several blocks (or one that doesn't hold them) set nothing; columns of one dtype
            # taken as one block)
            raise ValueError("setting an array element with a sequence.")
        # (pandas' null setter: no row from labels (an array to pandas) or a label slice whose positions are equal)
        null = not rs and not rows and (rows._pd_range.start == rows._pd_range.stop if isinstance(rows, X.Run) else
                                        not isinstance(rk, slice) and not X.is_bool_key(rk))
        f._pd_set(rows, cols, _unbox_0d(value), rs, cs, "loc", full=isinstance(rk, slice) and _all_rows(rows, len(f)),
                  null=null, sliced=isinstance(rk, slice))
