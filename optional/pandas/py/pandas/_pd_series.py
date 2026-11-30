"""Series (plan-pandas-m1-r1 §0, §2; r7 §C).

A Series is one column (_pd_column), an Index and a name.  Everything
derived from a Series is an eager copy (Copy-on-Write, r7 §C3).
"""

import warnings

import numpy as np

from ._pd_errors import unsupported_name
from ._pd_column import Column, column_from, set_values, astype_column
from ._pd_dtypes import STR, INTS, FLOATS, infer, is_missing, resolve_dtype
from ._pd_datetime import DT, NaT, FIELDS
from .errors import _INPLACE, inplace_given
from ._pd_index import Index, RangeIndex, default_index, ensure_index
from . import _pd_indexing as X
from . import _pd_reduce as R
from . import _pd_repr
from . import _pd_sort as S
from . import _pd_reshape as RS
from . import _pd_combine as CB
from . import _pd_info as INF
from . import _pd_stats as ST

__all__ = ["Series"]


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _length_error(nvals, nindex):
    return ValueError("Length of values (%d) does not match length of index (%d)" % (nvals, nindex))


def _is_scalar(v):
    return X.is_scalar_key(v) and not isinstance(v, (Index, Series))


def _array_op_values(col, values, n):
    """A range's or a tuple's values against a column, as the column's array
    compares with them: numpy's broadcasting for numbers and bools (one value
    broadcasts; a Series of one value against more is pandas' length error),
    else equal lengths, with the str and datetime arrays' own messages."""
    m = len(values)
    if col.dtype is STR:
        if m != n:
            raise ValueError("Lengths of operands do not match: %d != %d" % (n, m))
    elif col.dtype is DT:
        if m != n:
            raise ValueError("Lengths must match")
    elif m != n:
        if m == 1:
            values = values * n
        elif n == 1:
            raise ValueError("Length of values (%d) does not match length of index (1)" % m)
        else:
            raise ValueError("operands could not be broadcast together with shapes (%d,) (%d,) " % (n, m))
    return column_from(values) if values else Column("object", [])


def _compare_values(values, n, broadcast):
    # (a list-like compared by an operator: its length must be the Series', with pandas' message, or numpy's
    # broadcast message for a range)
    m = len(values)
    if m != n:
        if broadcast:
            raise ValueError("operands could not be broadcast together with shapes (%d,) (%d,) " % (n, m))
        raise ValueError("Lengths must match to compare", (n,), (m,))
    if isinstance(values, Index):
        values = values.tolist()
    return column_from(values.copy() if isinstance(values, np.ndarray) else list(values))


class Series(object):
    """A one-dimensional labelled array."""

    # (_pd_origin: weak references to the frame column df[label] gave this Series, and its own; see _pd_groupby._in_frame)
    __slots__ = ("_pd_col", "_pd_index", "_pd_name", "_pd_origin")

    def __init__(self, data=None, index=None, dtype=None, name=None, copy=None):
        from ._pd_frame import DataFrame
        from . import _pd_category as CT
        if isinstance(data, np.ndarray) and copy is False:
            raise _unsupported("Series(..., copy=False) with an ndarray")
        if isinstance(data, DataFrame):
            raise _unsupported("Series(DataFrame)")
        view_of = None
        if isinstance(data, Series):
            # (pandas' reindex: positional where the labels are equal; the Index shared, as pandas shares it)
            if index is not None:
                idx = index if isinstance(index, Index) else ensure_index(index)
                col = data._pd_reindex(idx)._pd_col
            else:
                col, idx = data._pd_col.copy(), data._pd_index
            if dtype is not None:
                col = _astype(col, dtype)
            if name is None:
                name = data._pd_name
            from ._pd_align import same_labels
            if copy is not True and col.dtype == data._pd_col.dtype and (index is None or same_labels(idx, data._pd_index)):
                # (no copy in pandas: a view of a frame's column stays one, see _pd_groupby._in_frame)
                view_of = data
        elif isinstance(data, dict):
            keys = list(data.keys())
            if index is None:
                refuse_nat_labels(keys)
                idx = Index(keys) if keys else default_index(0)
                col = column_from(list(data.values()), dtype)
            else:
                idx = ensure_index(index)
                vals = [data[k] if k in data else float("nan") for k in idx.tolist()]
                col = column_from(vals, dtype)
        elif isinstance(data, CT.Categorical):
            col = column_from(data, dtype)
            idx = default_index(len(col)) if index is None else ensure_index(index)
            if len(idx) != len(col):
                raise ValueError("Length of values (%d) does not match length of index (%d)" % (len(col), len(idx)))
        elif data is None or _is_scalar(data):
            if data is None and index is None:
                col, idx = column_from([], dtype), default_index(0)
            else:
                idx = ensure_index(index) if index is not None else default_index(1)
                col = column_from([data if data is not None else float("nan")] * len(idx), dtype)
        else:
            if isinstance(data, Index):
                data = data._pd_column()
            col = data.copy() if isinstance(data, Column) else column_from(data, dtype)
            if isinstance(data, Column) and dtype is not None:
                col = _astype(col, dtype)
            if index is None:
                idx = default_index(len(col))
            else:
                idx = ensure_index(index)
                if len(idx) != len(col):
                    raise _length_error(len(col), len(idx))
        self._pd_col = col
        self._pd_index = idx
        self._pd_name = name
        if view_of is not None:
            view_of._pd_view_to(self)

    @classmethod
    def _pd_new(cls, col, index, name=None):
        s = cls.__new__(cls)
        s._pd_col = col
        s._pd_index = index
        s._pd_name = name
        return s

    # --- attributes --------------------------------------------------------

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
    def name(self):
        return self._pd_name

    @name.setter
    def name(self, value):
        self._pd_name = value

    @property
    def dtype(self):
        d = self._pd_col.dtype
        return dtype_object(d)

    dtypes = dtype

    @property
    def shape(self):
        return (len(self),)

    @property
    def size(self):
        return len(self)

    @property
    def ndim(self):
        return 1

    @property
    def empty(self):
        return len(self) == 0

    @property
    def values(self):
        return _export(self._pd_col, "Series.values")

    def to_numpy(self, dtype=None, copy=False, na_value=RS.NO_VALUE, **kwargs):
        """The values as a numpy array: missing values as na_value if given,
        converted to dtype if given (a new, writable array when that changes
        the dtype); see _export."""
        if kwargs:
            raise _unsupported("Series.to_numpy(**kwargs)")
        col = self._pd_col if na_value is RS.NO_VALUE else with_na_value(self._pd_col, na_value)
        if dtype is not None:
            a = export_as([col], dtype, "Series.to_numpy(dtype=)")[:, 0]
            # (read-only where the values already have that dtype: pandas' view of them)
            if not copy and not col.is_list and str(a.dtype) == str(col._pd_values.dtype):
                a.flags.writeable = False
            return a
        if copy:
            if col.dtype is DT or col.dtype is STR:
                return _export(col, "Series.to_numpy()")
            if col.is_list:
                raise _unsupported("Series.to_numpy() of a%s %s column" % ("n" if col.dtype == "object" else "", col.dtype))
            return col._pd_values.copy()
        return _export(col, "Series.to_numpy()")

    @property
    def array(self):
        raise _unsupported("Series.array")

    def __array__(self, dtype=None, copy=None):
        if dtype is not None:
            raise _unsupported("numpy.asarray(Series, dtype=)")
        if self._pd_col.dtype is STR:
            # (Sagebrush's numpy can't take a string array from __array__ yet; to_numpy() gives one)
            raise _unsupported("numpy.asarray(Series) of a str column (Series.to_numpy() gives its '<U' array)")
        return _export(self._pd_col, "numpy.asarray(Series)")

    def __len__(self):
        return len(self._pd_col)

    def __iter__(self):
        return iter(self.tolist())

    def tolist(self):
        return self._pd_col.tolist()

    to_list = tolist

    def keys(self):
        return self._pd_index

    def items(self):
        return zip(self._pd_index.tolist(), self.tolist())

    def __contains__(self, key):
        return key in self._pd_index

    def __bool__(self):
        raise ValueError("The truth value of a Series is ambiguous. Use a.empty, a.item(), a.any() or a.all().")

    def copy(self, deep=True):
        out = Series._pd_new(self._pd_col.copy(), self._pd_index.copy(), self._pd_name)
        return out if deep else self._pd_view_to(out)

    def head(self, n=5):
        return self._pd_take(_head_positions(len(self), n))

    def tail(self, n=5):
        return self._pd_take(_tail_positions(len(self), n))

    def sample(self, n=None, frac=None, replace=False, weights=None, random_state=None, axis=None, ignore_index=False):
        return self._pd_take(_sample_positions(len(self), n, frac, replace, weights, random_state, axis, ignore_index, "Series"))

    def isna(self):
        return Series._pd_new(Column("bool", self._pd_col.isna()), self._pd_index.copy(), self._pd_name)

    isnull = isna

    def notna(self):
        return Series._pd_new(Column("bool", ~self._pd_col.isna()), self._pd_index.copy(), self._pd_name)

    notnull = notna

    # --- reductions --------------------------------------------------------

    def sum(self, axis=None, skipna=True, numeric_only=False, min_count=0, **kwargs):
        R.check_args("Series.sum", axis, kwargs, min_count)
        return R.reduce_column(self._pd_col, "sum", skipna)

    def mean(self, axis=None, skipna=True, numeric_only=False, **kwargs):
        R.check_args("Series.mean", axis, kwargs)
        return R.reduce_column(self._pd_col, "mean", skipna)

    def min(self, axis=None, skipna=True, numeric_only=False, **kwargs):
        R.check_args("Series.min", axis, kwargs)
        return R.reduce_column(self._pd_col, "min", skipna)

    def max(self, axis=None, skipna=True, numeric_only=False, **kwargs):
        R.check_args("Series.max", axis, kwargs)
        return R.reduce_column(self._pd_col, "max", skipna)

    def count(self):
        return R.reduce_column(self._pd_col, "count", True)

    def any(self, *, axis=0, bool_only=False, skipna=True, **kwargs):
        """Whether any value is true (see _pd_reduce.truth_column)."""
        if kwargs or axis not in (0, "index", None) or bool_only:
            raise _unsupported("Series.any(axis=, bool_only=, **kwargs)")
        return R.truth_column(self._pd_col, "any", skipna)

    def all(self, *, axis=0, bool_only=False, skipna=True, **kwargs):
        """Whether every value is true (see _pd_reduce.truth_column)."""
        if kwargs or axis not in (0, "index", None) or bool_only:
            raise _unsupported("Series.all(axis=, bool_only=, **kwargs)")
        return R.truth_column(self._pd_col, "all", skipna)

    def take(self, indices, axis=0, **kwargs):
        """The rows at positions indices (negative from the end), labels
        kept."""
        if kwargs:
            raise _unsupported("Series.take(**kwargs)")
        if axis not in (0, "index", "rows"):
            raise ValueError("No axis named %s for object type Series" % (axis,))
        positions = take_positions(indices, len(self))
        return self._pd_select(positions, False, view=not X.has_negative(indices))

    # --- comparisons ---------------------------------------------------------

    def _pd_compare(self, other, op, warned=False):
        """An operator: another Series needs the same labels, a list-like the
        same length; a frame's comparison is the frame's."""
        from . import _pd_arith as A
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame):
            return NotImplemented
        if not warned:
            other = A.operand(A.zerodim(other), "Series.%s" % op, False)
        if isinstance(other, Series):
            if not self._pd_index.equals(other._pd_index):
                raise ValueError("Can only compare identically-labeled Series objects")
            right = other._pd_col
        elif isinstance(other, (range, tuple)):
            # (pandas passes a range or a tuple to the array's own comparison, without its length check)
            right = _array_op_values(self._pd_col, list(other), len(self))
            return Series._pd_new(R.compare(self._pd_col, right, op, type(other).__name__), self._pd_index.copy(),
                                  self._pd_name)
        elif isinstance(other, Index):
            # (an Index compares as its own array: an empty object or str one, element by element, has no order
            # error with times; an empty numeric one does, as an empty list does)
            _compare_values(other.tolist(), len(self), False)
            right = other._pd_column().copy()
            name = "ndarray" if right.dtype in INTS or right.dtype in FLOATS or right.dtype == "bool" else None
            return Series._pd_new(R.compare(self._pd_col, right, op, name), self._pd_index.copy(), self._pd_name)
        elif isinstance(other, (list, np.ndarray)):
            right = _compare_values(other, len(self), False)
        elif _is_scalar(other):
            right = other
        else:
            raise _unsupported("Series comparison with a %s" % type(other).__name__)
        return Series._pd_new(R.compare(self._pd_col, right, op), self._pd_index.copy(), self._pd_name)

    def _pd_flex_compare(self, other, op, level, fill_value, axis):
        """A named comparison: another Series aligned on the sorted union of
        the labels (a label one side lacks compares False, True for ne); a
        list, tuple or array of the same length; fill_value where one side
        is missing and the other isn't, as the named arithmetic fills."""
        from . import _pd_arith as A
        from ._pd_frame import DataFrame
        owner = "Series.%s" % op
        if level is not None:
            raise _unsupported("%s(level=) (a MultiIndex)" % owner)
        if axis not in (0, "index", "rows"):
            raise ValueError("No axis named %s for object type Series" % (axis,))
        if isinstance(other, DataFrame):
            raise TypeError("%s does not support a DataFrame `other`. Use df.%s(ser) instead." % (owner, op))
        other = A.operand(A.zerodim(other), owner, True)
        if isinstance(other, (range, Index)) or not isinstance(other, (Series, list, tuple, np.ndarray)):
            # (a range, an Index or a scalar takes the operator's path, after filling this Series)
            left = self
            if fill_value is not None and not isinstance(other, (range, Index)) and is_missing(other):
                # (pandas: a missing scalar is replaced by fill_value, and this Series' own missing values stay)
                other = fill_value
            elif fill_value is not None:
                left = Series._pd_new(RS.fill_column(self._pd_col, fill_value), self._pd_index.copy(), self._pd_name)
            return left._pd_compare(other, op, True)
        left, right, index, name = self._pd_operand(other, owner)
        if not isinstance(other, Series):
            if len(right) != len(left):
                raise ValueError("Lengths must be equal")
            right = column_from(right.copy() if isinstance(right, np.ndarray) else list(right))
        if fill_value is not None:
            lm, rm = left.isna().tolist(), right.isna().tolist()
            left = RS.fill_positions(left, dict((p, fill_value) for p, (a, b) in enumerate(zip(lm, rm)) if a and not b))
            right = RS.fill_positions(right, dict((p, fill_value) for p, (a, b) in enumerate(zip(lm, rm)) if b and not a))
        return Series._pd_new(R.compare(left, right, op, None), index, name)

    def __eq__(self, other):
        return self._pd_compare(other, "eq")

    def __ne__(self, other):
        return self._pd_compare(other, "ne")

    def __lt__(self, other):
        return self._pd_compare(other, "lt")

    def __le__(self, other):
        return self._pd_compare(other, "le")

    def __gt__(self, other):
        return self._pd_compare(other, "gt")

    def __ge__(self, other):
        return self._pd_compare(other, "ge")

    def eq(self, other, level=None, fill_value=None, axis=0):
        """Named eq: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "eq", level, fill_value, axis)

    def ne(self, other, level=None, fill_value=None, axis=0):
        """Named ne: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "ne", level, fill_value, axis)

    def lt(self, other, level=None, fill_value=None, axis=0):
        """Named lt: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "lt", level, fill_value, axis)

    def le(self, other, level=None, fill_value=None, axis=0):
        """Named le: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "le", level, fill_value, axis)

    def gt(self, other, level=None, fill_value=None, axis=0):
        """Named gt: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "gt", level, fill_value, axis)

    def ge(self, other, level=None, fill_value=None, axis=0):
        """Named ge: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "ge", level, fill_value, axis)

    __hash__ = None

    def _pd_logical(self, other, op):
        if isinstance(other, Series):
            if not self._pd_index.equals(other._pd_index):
                raise _unsupported("Series logical operators on differently-labeled Series")
            right = other._pd_col
        elif isinstance(other, (bool, np.bool_)):
            right = other
        else:
            raise _unsupported("Series logical operators with a %s" % type(other).__name__)
        return Series._pd_new(R.logical(self._pd_col, right, op), self._pd_index.copy(), self._pd_name)

    def __and__(self, other):
        return self._pd_logical(other, "and")

    def __or__(self, other):
        return self._pd_logical(other, "or")

    def __xor__(self, other):
        return self._pd_logical(other, "xor")

    def __invert__(self):
        if self._pd_col.dtype != "bool":
            raise _unsupported("~ on a %s Series" % self._pd_col.dtype)
        return Series._pd_new(Column("bool", ~self._pd_col._pd_values), self._pd_index.copy(), self._pd_name)

    # --- arithmetic (see _pd_arith) ---------------------------------------

    def _pd_operand(self, other, owner):
        """(this Series' column, the other operand, the result's index and
        name): another Series aligned on the sorted union of the labels."""
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame):
            raise _unsupported("%s with a DataFrame (a frame result)" % owner)
        if isinstance(other, Index):
            other = other.tolist()
        if not isinstance(other, Series):
            return self._pd_col, other, self._pd_index.copy(), self._pd_name
        name = self._pd_name if self._pd_name == other._pd_name else None
        if self._pd_index.equals(other._pd_index):
            return self._pd_col, other._pd_col, self._pd_index.copy(), name
        if not self._pd_index.is_unique or not other._pd_index.is_unique:
            raise _unsupported("%s of Series with other, repeated labels" % owner)
        from ._pd_align import join_outer
        labels = join_outer(self._pd_index, other._pd_index)
        left = self._pd_col if labels is self._pd_index else self._pd_aligned(labels)
        return left, other._pd_aligned(labels), labels.copy(), name

    def _pd_aligned(self, labels):
        """The column at labels (pandas' reindex for arithmetic): a float
        column keeps its dtype (float32 too) with NaN at labels it hasn't;
        others as _pd_reindex gives them."""
        from ._pd_align import get_indexer
        # (the labels as pandas' join matches them: equal values, after both indexes take a common dtype)
        found = get_indexer(self._pd_index, labels, rule=False)
        if self._pd_col.dtype not in FLOATS:
            return _filled_take(self._pd_col, found)
        positions = [None if p == -1 else p for p in found]
        v = self._pd_col._pd_values
        out = np.full(len(positions), np.nan, dtype=self._pd_col.dtype)
        for k, p in enumerate(positions):
            if p is not None:
                out[k] = v[p]
        return Column(self._pd_col.dtype, out)

    def _pd_arith(self, other, op, reflected=False, fill_value=None, method=False):
        from . import _pd_arith as A
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame) and not method:
            # (an operator with a frame is the frame's: Python then calls its reflected operator)
            return NotImplemented
        from . import _pd_category as CT
        self_cat = isinstance(self._pd_col, CT.CatColumn)
        other_cat = isinstance(other, Series) and isinstance(other._pd_col, CT.CatColumn)
        if self_cat or other_cat:
            raise CT.arith_error(op, reflected, other, self_cat, other_cat)
        owner = "Series.%s" % (("r" if reflected else "") + op)
        other = A.operand(other, owner, method)
        # (pandas' flex methods take a Series, list, tuple or array argument through their own path: its length
        # checked first, and numpy's op without the zero division masks; a range, an Index, a scalar (a 0-d array
        # too) and the operators keep the operator's path, numpy's broadcast message and the masks)
        flex = method and isinstance(other, (Series, list, tuple, np.ndarray))
        left, right, index, name = self._pd_operand(other, owner)
        if flex and not isinstance(other, Series) and len(right) != len(left):
            raise ValueError("Lengths must be equal")
        if fill_value is not None and flex and not isinstance(right, Column):
            # (pandas' flex path makes a list, tuple or array a Series first, so fill_value fills either side)
            right = column_from(right.copy() if isinstance(right, np.ndarray) else list(right))
        if fill_value is not None and isinstance(right, Column):
            # (fill_value where one side is missing and the other isn't, each column keeping its dtype)
            lm, rm = left.isna().tolist(), right.isna().tolist()
            left = RS.fill_positions(left, dict((p, fill_value) for p, (a, b) in enumerate(zip(lm, rm)) if a and not b))
            right = RS.fill_positions(right, dict((p, fill_value) for p, (a, b) in enumerate(zip(lm, rm)) if b and not a))
        elif fill_value is not None:
            if not isinstance(right, (list, tuple, range, np.ndarray)) and is_missing(right):
                # (pandas: a missing scalar is replaced by fill_value, and this Series' own missing values stay)
                right = fill_value
            else:
                left = RS.fill_column(left, fill_value)
        mask_zero = not flex
        return Series._pd_new(A.binary(left, right, op, reflected, owner, mask_zero), index, name)

    def __add__(self, other):
        return self._pd_arith(other, "add")

    def __radd__(self, other):
        return self._pd_arith(other, "add", True)

    def __sub__(self, other):
        return self._pd_arith(other, "sub")

    def __rsub__(self, other):
        return self._pd_arith(other, "sub", True)

    def __mul__(self, other):
        return self._pd_arith(other, "mul")

    def __rmul__(self, other):
        return self._pd_arith(other, "mul", True)

    def __truediv__(self, other):
        return self._pd_arith(other, "truediv")

    def __rtruediv__(self, other):
        return self._pd_arith(other, "truediv", True)

    def __floordiv__(self, other):
        return self._pd_arith(other, "floordiv")

    def __rfloordiv__(self, other):
        return self._pd_arith(other, "floordiv", True)

    def __mod__(self, other):
        return self._pd_arith(other, "mod")

    def __rmod__(self, other):
        return self._pd_arith(other, "mod", True)

    def __pow__(self, other):
        return self._pd_arith(other, "pow")

    def __rpow__(self, other):
        return self._pd_arith(other, "pow", True)

    def __divmod__(self, other):
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame):
            return NotImplemented
        return self._pd_arith(other, "floordiv"), self._pd_arith(other, "mod")

    def __rdivmod__(self, other):
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame):
            return NotImplemented
        return self._pd_arith(other, "floordiv", True), self._pd_arith(other, "mod", True)

    def __matmul__(self, other):
        raise _unsupported("Series.__matmul__ (a dot product)")

    def __rmatmul__(self, other):
        raise _unsupported("Series.__rmatmul__ (a dot product)")

    def __neg__(self):
        from . import _pd_arith as A
        return Series._pd_new(A.unary(self._pd_col, "neg"), self._pd_index.copy(), self._pd_name)

    def __pos__(self):
        from . import _pd_arith as A
        return Series._pd_new(A.unary(self._pd_col, "pos"), self._pd_index.copy(), self._pd_name)

    def __abs__(self):
        from . import _pd_arith as A
        return Series._pd_new(A.unary(self._pd_col, "abs"), self._pd_index.copy(), self._pd_name)

    def abs(self):
        return self.__abs__()

    def add(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.add(level=, axis=)")
        return self._pd_arith(other, "add", False, fill_value, method=True)

    def sub(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.sub(level=, axis=)")
        return self._pd_arith(other, "sub", False, fill_value, method=True)

    def subtract(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.subtract(level=, axis=)")
        return self._pd_arith(other, "sub", False, fill_value, method=True)

    def mul(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.mul(level=, axis=)")
        return self._pd_arith(other, "mul", False, fill_value, method=True)

    def multiply(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.multiply(level=, axis=)")
        return self._pd_arith(other, "mul", False, fill_value, method=True)

    def truediv(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.truediv(level=, axis=)")
        return self._pd_arith(other, "truediv", False, fill_value, method=True)

    def div(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.div(level=, axis=)")
        return self._pd_arith(other, "truediv", False, fill_value, method=True)

    def divide(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.divide(level=, axis=)")
        return self._pd_arith(other, "truediv", False, fill_value, method=True)

    def floordiv(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.floordiv(level=, axis=)")
        return self._pd_arith(other, "floordiv", False, fill_value, method=True)

    def mod(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.mod(level=, axis=)")
        return self._pd_arith(other, "mod", False, fill_value, method=True)

    def pow(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.pow(level=, axis=)")
        return self._pd_arith(other, "pow", False, fill_value, method=True)

    def radd(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.radd(level=, axis=)")
        return self._pd_arith(other, "add", True, fill_value, method=True)

    def rsub(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.rsub(level=, axis=)")
        return self._pd_arith(other, "sub", True, fill_value, method=True)

    def rmul(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.rmul(level=, axis=)")
        return self._pd_arith(other, "mul", True, fill_value, method=True)

    def rtruediv(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.rtruediv(level=, axis=)")
        return self._pd_arith(other, "truediv", True, fill_value, method=True)

    def rdiv(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.rdiv(level=, axis=)")
        return self._pd_arith(other, "truediv", True, fill_value, method=True)

    def rfloordiv(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.rfloordiv(level=, axis=)")
        return self._pd_arith(other, "floordiv", True, fill_value, method=True)

    def rmod(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.rmod(level=, axis=)")
        return self._pd_arith(other, "mod", True, fill_value, method=True)

    def rpow(self, other, level=None, fill_value=None, axis=0):
        if level is not None or axis not in (0, "index", "rows"):
            raise _unsupported("Series.rpow(level=, axis=)")
        return self._pd_arith(other, "pow", True, fill_value, method=True)

    def __getattr__(self, name):
        if name == "dt":
            raise AttributeError("Can only use .dt accessor with datetimelike values")
        from ._pd_names import SERIES
        if name in SERIES:
            raise unsupported_name("Series.%s" % name)
        raise AttributeError("'Series' object has no attribute '%s'" % name)

    # --- selection ---------------------------------------------------------

    def _pd_take(self, positions):
        return Series._pd_new(self._pd_col.take(positions), self._pd_index._pd_take(positions), self._pd_name)

    def _pd_take_rows(self, positions):
        return self._pd_take(positions)

    def _pd_reindex(self, index):
        """This Series on other labels, as pandas' reindex: the values as they
        are where the labels are equal (ValueError for repeated labels
        otherwise), else each label's value (pandas' get_indexer: a bool label
        never matches a numeric index), missing where it has none."""
        from ._pd_align import reindex_positions
        positions = reindex_positions(self._pd_index, index)
        if positions is None:
            return Series._pd_new(self._pd_col.copy(), index, self._pd_name)
        return Series._pd_new(_filled_take(self._pd_col, positions), index, self._pd_name)

    def _pd_select(self, positions, scalar, view=True):
        # (view: False for a list of labels, which pandas reindexes by)
        if scalar:
            return self._pd_col.value(positions[0])
        out = self._pd_take(positions)
        if view and len(positions) == len(self) and all(p == i for i, p in enumerate(positions)):
            # (a slice of all the rows, a mask of all True, or a take of them in order, is a view in pandas)
            self._pd_view_to(out)
        return out

    def _pd_view_to(self, out):
        # (out shares this Series' values in pandas (a shallow copy, a selection of all its rows in order): a view of a
        # frame's column stays one, see _pd_groupby._in_frame)
        try:
            origin = self._pd_origin
        except AttributeError:
            origin = None
        if origin is not None and origin[1]() is self._pd_col:
            import weakref
            out._pd_origin = (origin[0], weakref.ref(out._pd_col))
        return out

    def _pd_getitem_positions(self, key):
        if isinstance(key, slice):
            return X.getitem_slice_positions(self._pd_index, key), False
        if X.is_bool_key(key):
            return X.mask_positions(key, len(self), self._pd_index, what="Series"), False
        if X.is_list_like(key):
            return X.loc_positions(self._pd_index, key)
        if isinstance(key, tuple):
            raise _unsupported("Series[tuple]")
        # (reading a label of a bool index takes bools only, never 0 or 1, as pandas' engine)
        return X.loc_positions(self._pd_index, key, read=self._pd_index._pd_column().dtype == "bool")

    def __getitem__(self, key):
        key = X.apply_if_callable(key, self)
        positions, scalar = self._pd_getitem_positions(key)
        return self._pd_select(positions, scalar, view=not (X.is_list_like(key) and not X.is_bool_key(key)))

    def __setitem__(self, key, value):
        self._pd_setitem(key, value)
        # (a view of a frame's column is one no longer once set, pandas' copy on write; a failed setting copies nothing)
        self._pd_origin = None

    def _pd_setitem(self, key, value):
        if _is_2d_bool(key):
            raise ValueError("Array conditional must be same shape as self")
        if X.is_scalar_key(key):
            self._pd_set_labels(key, value)
            return
        positions, scalar = self._pd_getitem_positions(key)
        shown = listed = None
        if isinstance(value, Series) and X.is_bool_key(key):
            # (s[mask] = a Series: pandas' where, the Series aligned on all of this one's labels)
            value = _align_where(value, self._pd_index)._pd_take(positions)
            value = _materialised(value, [self._pd_col], where=True)
        elif X.is_bool_key(key) and isinstance(value, (list, tuple, range, np.ndarray)) and \
                (not isinstance(value, np.ndarray) or value.ndim == 1) and len(value) == len(self):
            # (a mask's list-like value as long as the Series goes through pandas' where: as an array, of which the
            # masked values are set; a shorter one is set as a list, as by .loc)
            if not positions:
                return
            value, shown, listed = _where_values(value, positions, self._pd_col.dtype)
            if value is None:
                # (numpy's putmask of no values: nothing set)
                return
        self._pd_set_positions(positions, value, shown=shown, listed=listed, scalar=scalar)

    def _pd_set_labels(self, key, value):
        try:
            positions, scalar = X.loc_positions(self._pd_index, key)
        except KeyError:
            self._pd_enlarge(key, value)
            return
        self._pd_set_positions(positions, value, scalar=scalar)

    def _pd_enlarge(self, label, value):
        from . import _pd_category as CT
        from ._pd_column import enlarge_column
        X.refuse_bool_label(label)
        if isinstance(value, CT.Categorical):
            raise CT.refuse("setting values from a Categorical")
        if isinstance(value, np.ndarray) and value.ndim == 0:
            raise _unsupported("Series.loc[new label] = a 0-d array (pandas stores the array itself, in an object column)")
        if not _is_scalar(value):
            raise ValueError("setting an array element with a sequence.")
        # (a new label: appended, the dtype kept where the value fits; the new index and column made before either
        # is committed, so a refusal leaves the Series as it was)
        index = _grown_index(self._pd_index, label)
        col, msg = enlarge_column(self._pd_col, value)
        self._pd_col, self._pd_index = col, index
        if msg is not None:
            from .errors import Pandas4Warning
            warnings.warn(msg, Pandas4Warning, stacklevel=4)

    def _pd_set_positions(self, positions, value, upcast_missing=False, shown=None, listed=None, scalar=False):
        """Set value at positions: a scalar for each, or a list-like with one
        value per position. upcast_missing (.loc and .iloc): a missing scalar
        makes an integer column float64 even when no position is selected;
        shown, listed: as prepare_set takes them (by default from value);
        scalar: a scalar key, at which an Index is one value."""
        value = _unbox_0d(value)
        if isinstance(value, Series):
            from . import _pd_category as CT
            if scalar and isinstance(value._pd_col, CT.CatColumn) and not isinstance(self._pd_col, CT.CatColumn):
                # (a category Series at one label: pandas' ValueError for its array)
                raise ValueError("setting an array element with a sequence.")
            value = _materialised(value, [self._pd_col], len(value) == len(positions))
        one = scalar and isinstance(value, Index)
        # (an Index at one label is one value, which an object Series holds)
        values = [value] * len(positions) if one else _broadcast(value, len(positions))
        if shown is None and not _is_scalar(value) and not one:
            shown = _shown(value)
        d = self._pd_col.dtype
        if isinstance(value, Index) and not one and value._pd_column().dtype == "object" and \
                (d in INTS or d in FLOATS or d == "bool" and not all(isinstance(v, (bool, np.bool_)) for v in values)):
            # (an object Index is numpy's object array, which no numeric column holds, a bool column only its bools)
            raise TypeError("Invalid value '%s' for dtype '%s'" % (_object_array_shown(values), d))
        upcast = upcast_missing and _is_scalar(value) and is_missing(value)
        if upcast and value is NaT and self._pd_col.dtype in INTS:
            # (NaT goes into no integer column, even at no position)
            raise TypeError("Invalid value 'NaT' for dtype '%s'" % (self._pd_col.dtype,))
        if listed is None:
            listed = isinstance(value, (list, tuple))
        vdtype = None if one else _value_dtype(value)
        self._pd_col = set_values(self._pd_col, positions, values, shown, upcast, listed, vdtype)

    def _pd_set_loc(self, key, value):
        """s.loc[key] = value (pandas' rules for the key and for a Series or
        dict value, aligned on the labels it is set to)."""
        if _is_2d_bool(key):
            positions, scalar = _mask_2d_positions(key, len(self)), False
        elif X.is_scalar_key(key):
            try:
                positions, scalar = X.loc_positions(self._pd_index, key)
            except KeyError:
                self._pd_enlarge(key, value)
                return
        else:
            positions, scalar = X.loc_positions(self._pd_index, key)
        if isinstance(value, (Series, dict)):
            if scalar and self._pd_col.dtype == "object":
                # (one label of an object Series takes the Series itself as its value, as pandas' _align_series)
                self._pd_col = set_values(self._pd_col, positions, [value if isinstance(value, Series) else Series(value)])
                return
            value = self._pd_aligned_value(positions, scalar, value)
        self._pd_set_positions(positions, value, True, scalar=scalar)

    def _pd_aligned_value(self, positions, scalar, value):
        # (pandas' _align_series: the value's labels matched to the ones set; nothing set when no label is)
        if not positions:
            return []
        if scalar:
            if isinstance(value, Series) and len(self) != 1 and value.index.equals(self._pd_index):
                # (labels equal to this Series': pandas takes the value's array as it is, which one label doesn't
                # hold, after refusing an array the column doesn't hold, its TypeError: tried on a copy)
                trial = Series._pd_new(self._pd_col.copy(), self._pd_index, self._pd_name)
                trial._pd_set_positions(list(range(len(self))), value)
                raise ValueError("setting an array element with a sequence.")
            ser = _align_rhs(value, self._pd_index)
            return ser._pd_col.value(positions[0])
        return _align_rhs(value, self._pd_index._pd_take(positions))

    @property
    def loc(self):
        return _SeriesLoc(self)

    @property
    def iloc(self):
        return _SeriesILoc(self)

    # --- time series (design-pandas-xlsx-timeseries PR A) --------------------

    @property
    def cat(self):
        from . import _pd_category as CT
        if not isinstance(self._pd_col, CT.CatColumn):
            raise AttributeError("Can only use .cat accessor with a 'category' dtype")
        return CT.CategoricalAccessor(self)

    @property
    def dt(self):
        if self._pd_col.dtype is not DT:
            raise AttributeError("Can only use .dt accessor with datetimelike values")
        return _DatetimeProperties(self)

    def diff(self, periods=1):
        """The difference from the value `periods` before (after, if
        negative), as float64; NaN where there is none."""
        return Series._pd_new(diff_column(self._pd_col, periods), self._pd_index.copy(), self._pd_name)

    def dropna(self, *, axis=0, inplace=_INPLACE, how=None, ignore_index=False):
        inplace = inplace_given(inplace, "Series.dropna")
        if axis not in (0, "index", "rows") or ignore_index:
            raise _unsupported("Series.dropna(axis=, ignore_index=)")
        keep = [i for i, na in enumerate(self._pd_col.isna().tolist()) if not na]
        out = self._pd_take(keep)
        if inplace:
            self._pd_col, self._pd_index = out._pd_col, out._pd_index
            return None
        return out

    # --- sorting and reshaping -----------------------------------------------

    def fillna(self, value=RS.NO_VALUE, *, axis=None, inplace=_INPLACE, limit=None):
        """The missing values replaced by value (a scalar, or a dict of
        label -> value); see _pd_reshape.fill_column for the dtype."""
        if value is RS.NO_VALUE:
            raise TypeError("NDFrame.fillna() missing 1 required positional argument: 'value'")
        inplace = inplace_given(inplace, "Series.fillna")
        if axis not in (None, 0, "index", "rows") or limit is not None:
            raise _unsupported("Series.fillna(axis=, limit=)")
        if isinstance(value, dict):
            col = RS.fill_mapped(self._pd_col, self._pd_index.tolist(), value)
        elif value is not None and not _is_scalar(value):
            raise _unsupported("Series.fillna(a %s)" % type(value).__name__)
        else:
            col = RS.fill_column(self._pd_col, value)
        if inplace:
            self._pd_col = col
            return None
        return Series._pd_new(col, self._pd_index.copy(), self._pd_name)

    def rename(self, index=None, *, axis=None, copy=None, inplace=_INPLACE, level=None, errors="ignore"):
        """A scalar (or None) as the new name; a dict or a function maps the
        index's labels."""
        inplace = inplace_given(inplace, "Series.rename")
        if level is not None:
            raise _unsupported("Series.rename(level=)")
        if isinstance(index, dict) or callable(index):
            out = Series._pd_new(self._pd_col.copy(), RS.relabel(self._pd_index, index, errors, "Series.rename"), self._pd_name)
        elif index is None or _is_scalar(index) or isinstance(index, tuple):
            out = Series._pd_new(self._pd_col.copy(), self._pd_index.copy(), index)
        else:
            raise _unsupported("Series.rename(a %s)" % type(index).__name__)
        if inplace:
            self._pd_index, self._pd_name = out._pd_index, out._pd_name
            return None
        return self._pd_view_to(out)

    def reset_index(self, level=None, *, drop=False, name=RS.NO_VALUE, inplace=_INPLACE, allow_duplicates=False):
        """drop=True: the values with a new RangeIndex; else a DataFrame of
        the index (a column named after it, or 'index') and the values (a
        column named `name`, the Series' name or 0)."""
        inplace = inplace_given(inplace, "Series.reset_index")
        if level is not None or allow_duplicates:
            raise _unsupported("Series.reset_index(level=, allow_duplicates=)")
        if drop:
            out = Series._pd_new(self._pd_col.copy(), default_index(len(self)), self._pd_name)
            if inplace:
                self._pd_index = out._pd_index
                return None
            return out
        if inplace:
            raise TypeError("Cannot reset_index inplace on a Series to create a DataFrame")
        from ._pd_frame import DataFrame
        vname = name if name is not RS.NO_VALUE else (0 if self._pd_name is None else self._pd_name)
        iname = self._pd_index.name if self._pd_index.name is not None else ("index" if vname != "index" else "level_0")
        cols = [self._pd_index._pd_column().copy(), self._pd_col.copy()]
        return DataFrame._pd_new(cols, Index([iname, vname], tupleize_cols=False), default_index(len(self)))

    def apply(self, func, convert_dtype=None, args=(), *, by_row="compat", **kwargs):
        """func of each value, as a new Series (the dtype inferred from the
        results, as pandas does; an empty Series keeps its dtype)."""
        if convert_dtype is not None or by_row != "compat" or not callable(func):
            raise _unsupported("Series.apply(convert_dtype=, by_row=, a func name)")
        if not len(self):
            return Series._pd_new(self._pd_col.copy(), self._pd_index.copy(), self._pd_name)
        results = [func(v, *args, **kwargs) for v in self._pd_col.tolist()]
        if any(isinstance(r, Series) for r in results):
            raise _unsupported("Series.apply with a func returning a Series")
        return Series._pd_new(column_from(results), self._pd_index.copy(), self._pd_name)

    def unique(self):
        """The distinct values in order of first appearance (NaN once, -0.0
        as 0.0): an array of the Series' dtype; a str Series gives a '<U'
        array (pandas: a StringArray; Sagebrush's numpy has no object dtype
        yet)."""
        from . import _pd_category as CT
        if isinstance(self._pd_col, CT.CatColumn):
            # (a Categorical of the values in order of first appearance, missing once, all the categories kept)
            seen, keep = set(), []
            for i, k in enumerate(self._pd_col._pd_codes.tolist()):
                if k not in seen:
                    seen.add(k)
                    keep.append(i)
            return CT.Categorical._pd_from_column(self._pd_col.take(keep))
        col = self._pd_col
        seen = {}
        keep = []
        nan_seen = False
        for i, v in enumerate(col.tolist()):
            if is_missing(v):
                if not nan_seen:
                    nan_seen = True
                    keep.append(i)
                continue
            if v not in seen:
                seen[v] = True
                keep.append(i)
        return _export(col.take(keep), "Series.unique()", False)

    def astype(self, dtype, copy=None, errors="raise"):
        """A copy as dtype (see _pd_column.astype_column)."""
        if errors != "raise" or isinstance(dtype, dict):
            raise _unsupported("Series.astype(errors=, a dict)")
        out = Series._pd_new(astype_column(self._pd_col, dtype), self._pd_index.copy(), self._pd_name)
        # (to its own dtype: a shallow copy in pandas, copy= or not)
        return self._pd_view_to(out) if out._pd_col.dtype == self._pd_col.dtype else out

    def sort_values(self, *, axis=0, ascending=True, inplace=_INPLACE, kind="quicksort", na_position="last",
                    ignore_index=False, key=None):
        """The values in order (stable; see _pd_sort), missing values last
        or first."""
        inplace = inplace_given(inplace, "Series.sort_values")
        if axis not in (0, "index", "rows") or key is not None:
            raise _unsupported("Series.sort_values(axis=, key=)")
        flags = S.check_ascending(ascending)
        if len(flags) != 1:
            raise ValueError("Length of ascending (%d) must be 1 for Series" % len(flags))
        S.check_na_position(na_position)
        S.check_kind(kind)
        out = self._pd_take(S.sort_positions([self._pd_col], flags, na_position))
        if ignore_index:
            out._pd_index = default_index(len(out))
        if inplace:
            self._pd_col, self._pd_index = out._pd_col, out._pd_index
            return None
        return out

    def value_counts(self, normalize=False, sort=True, ascending=False, bins=None, dropna=True):
        """Each distinct value's count (or share of all, normalize=True),
        most frequent first, ties in order of first appearance (pandas'
        stable sort); the values become the index, named after the Series."""
        if bins is not None:
            raise _unsupported("Series.value_counts(bins=) (an IntervalIndex)")
        first, counts = CB.count_values(self._pd_col, dropna)
        order = list(range(len(counts)))
        if sort:
            order.sort(key=lambda k: counts[k] if ascending else -counts[k])
        index = Index(self._pd_col.take([first[k] for k in order]), name=self._pd_name)
        n = np.array([counts[k] for k in order], dtype=np.int64)
        if normalize:
            return Series._pd_new(Column("float64", n / n.sum() if len(n) else np.array([], dtype=np.float64)), index, "proportion")
        return Series._pd_new(Column("int64", n), index, "count")

    def drop(self, labels=None, *, axis=0, index=None, columns=None, level=None, inplace=_INPLACE, errors="raise"):
        """Without the rows of labels (or index=; columns= is a frame's and
        ignored here), every row of a repeated label."""
        inplace = inplace_given(inplace, "Series.drop")
        if level is not None:
            raise _unsupported("Series.drop(level=)")
        if axis not in (0, "index", "rows"):
            raise ValueError("No axis named %s for object type Series" % (axis,))
        if labels is not None:
            if index is not None or columns is not None:
                raise ValueError("Cannot specify both 'labels' and 'index'/'columns'")
        elif index is None and columns is None:
            raise ValueError("Need to specify at least one of 'labels', 'index' or 'columns'")
        else:
            labels = index
        if labels is None:
            out = self.copy()
        else:
            keep = CB.keep_positions(self._pd_index, labels, errors)
            out = Series._pd_new(self._pd_col.take(keep), CB.kept_index(self._pd_index, keep), self._pd_name)
        if inplace:
            self._pd_col, self._pd_index = out._pd_col, out._pd_index
            return None
        return out

    def describe(self, percentiles=None, include=None, exclude=None):
        """count, mean, std, min, the percentiles and max of a numeric
        Series (float64); count, unique, top and freq of any other (see
        _pd_stats)."""
        qs = ST.refine_percentiles(percentiles)
        if include is not None or exclude is not None:
            import warnings
            from .errors import Pandas4Warning
            warnings.warn("The 'include' and 'exclude' arguments are deprecated for Series.describe and will be removed "
                          "in a future version. These arguments have no effect on Series and will be removed.",
                          Pandas4Warning, stacklevel=2)
        names, values, forced = ST.describe_column(self._pd_col, qs, ST.format_percentiles(qs), "Series.describe")
        return Series._pd_new(ST.describe_values(values, forced, ST.is_numeric(self._pd_col.dtype)), Index(names), self._pd_name)

    def corr(self, other, method="pearson", min_periods=None):
        """Pearson's correlation with other over the labels both have and the
        rows where both are present (see _pd_stats.series_corr); NaN with
        fewer than min_periods of them."""
        if not isinstance(other, Series):
            raise _unsupported("Series.corr of a %s" % type(other).__name__)
        a, b = self._pd_col, other._pd_col
        if not self._pd_index.equals(other._pd_index):
            if not self._pd_index.is_unique or not other._pd_index.is_unique:
                raise _unsupported("Series.corr of Series with repeated labels")
            labels = [lab for lab in self._pd_index.tolist() if lab in other._pd_index]
            a = a.take([self._pd_index._pd_positions(lab) for lab in labels])
            b = b.take([other._pd_index._pd_positions(lab) for lab in labels])
        if not len(a):
            return float("nan")
        x, y = ST.float_columns([a, b], "Series.corr")
        ST.check_method(method, "Series.corr")
        return ST.series_corr(x, y, method, min_periods)

    def groupby(self, by=None, level=None, *, as_index=True, sort=True, group_keys=True, observed=True, dropna=True):
        """The Series grouped by one key (a Series of the same labels, a list
        of keys, or the index with level=0); see _pd_groupby."""
        from ._pd_groupby import group_series
        return group_series(self, by, level, as_index, sort, group_keys, observed, dropna)

    def memory_usage(self, index=True, deep=False):
        """The bytes pandas counts for the values (and the index); see
        _pd_info."""
        if deep:
            INF.check_deep("Series.memory_usage(deep=True)", [self._pd_col], self._pd_index if index else None)
        return INF.column_nbytes(self._pd_col) + (INF.index_nbytes(self._pd_index) if index else 0)

    def info(self, verbose=None, buf=None, max_cols=None, memory_usage=None, show_counts=True):
        return INF.series_info(self, verbose, buf, max_cols, memory_usage, show_counts)

    # --- reprs -------------------------------------------------------------

    def __repr__(self):
        return _pd_repr.series_repr(self)

    __str__ = __repr__

    def to_string(self, *args, **kwargs):
        if args or kwargs:
            raise _unsupported("Series.to_string arguments")
        return _pd_repr.series_repr(self)


class _ObjectDtypeType(object):
    """numpy's dtype('O'), which Sagebrush's numpy lacks: prints as
    object, compares equal to object, 'O' and 'object'."""

    __slots__ = ()
    name = "object"
    kind = "O"

    def __repr__(self):
        return "dtype('O')"

    def __str__(self):
        return "object"

    def __eq__(self, other):
        return other is object or other is self or (isinstance(other, str) and other in ("O", "object"))

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash("object")


_ObjectDtype = _ObjectDtypeType()


def dtype_object(d):
    """The dtype object pandas shows for a column dtype."""
    if d in INTS or d in FLOATS or d == "bool":
        return np.dtype(d)
    from ._pd_category import CategoricalDtype
    return d if d is STR or d is DT or isinstance(d, CategoricalDtype) else _ObjectDtype


def _astype(col, dtype):
    return astype_column(col, dtype)


def _export(col, what, readonly=True):
    """to_numpy()/.values of one column: a read-only copy of a numeric
    column (r7 §C3's table). A str column without missing values gives a
    '<U' array of its strings, where pandas gives an object array
    (Sagebrush's numpy has no object dtype yet); object
    columns and str with missing values are rejected, and so is a datetime
    column: pandas gives a numpy datetime64 array, which Sagebrush's numpy
    doesn't have yet (never the microsecond ints in its place)."""
    if col.dtype is DT:
        raise _unsupported("%s of a datetime64[us] column (Sagebrush's numpy has no datetime64 yet)" % what)
    if col.dtype is STR:
        if any(is_missing(v) for v in col._pd_values):
            raise _unsupported("%s of a str column with missing values (pandas gives an object array; Sagebrush's numpy has no object dtype yet)" % what)
        return np.array(list(col._pd_values), dtype=str) if len(col) else np.array([], dtype="<U1")
    if col.is_list:
        raise _unsupported("%s of a%s %s column" % (what, "n" if col.dtype == "object" else "", col.dtype))
    a = col._pd_values.copy()
    if readonly:
        a.flags.writeable = False
    return a


def take_positions(indices, n):
    """take's positions: numbers as integers (a float truncated), negative
    ones from the end, each within n (pandas' IndexError otherwise)."""
    from ._pd_index import Index
    if isinstance(indices, (Series, Index)):
        indices = indices.tolist()
    if isinstance(indices, np.ndarray):
        vals = indices.tolist()
    elif isinstance(indices, (list, tuple, range)):
        vals = list(indices)
    else:
        # (a scalar: pandas casts it with numpy, whose 0-d result has no length)
        _intp(indices)
        raise TypeError("len() of unsized object")
    out = []
    for i in vals:
        i = _intp(i)
        if i < -n or i >= n:
            raise IndexError("indices are out-of-bounds")
        out.append(i + n if i < 0 else i)
    return out


def _intp(v):
    # (one position as numpy's cast to intp: a float truncates, NaN and None are int()'s errors)
    if v is None:
        raise TypeError("int() argument must be a string, a bytes-like object or a real number, not 'NoneType'")
    if isinstance(v, (float, np.floating)) and v != v:
        raise ValueError("cannot convert float NaN to integer")
    if isinstance(v, (str, bool, int, float, np.integer, np.floating, np.bool_)):
        return int(v)
    raise TypeError("int() argument must be a string, a bytes-like object or a real number, not '%s'" % type(v).__name__)


def with_na_value(col, na_value):
    """col with its missing values replaced by na_value (to_numpy's), the
    dtype kept where it holds the value (a float column filled with an int
    stays float64), else inferred."""
    missing = col.isna().tolist()
    if not any(missing):
        return col
    vals = [na_value if m else v for v, m in zip(col.tolist(), missing)]
    d = infer(vals)
    if d in ("int64", "float64") and col.dtype in FLOATS:
        d = col.dtype
    return column_from(vals, d)


def export_as(cols, dtype, what):
    """to_numpy(dtype=) of columns, as a new 2-D array: numeric and bool
    columns converted one by one with numpy's casts, str columns as their
    '<U' array for dtype=str. Other conversions go through pandas' object
    arrays, which Sagebrush's numpy doesn't have yet."""
    if dtype is object or (isinstance(dtype, str) and dtype in ("O", "object")):
        raise _unsupported("%s with dtype=object (Sagebrush's numpy has no object dtype yet)" % what)
    n, m = (len(cols[0]) if cols else 0), len(cols)
    if dtype is str or (isinstance(dtype, str) and dtype in ("str", "U", "<U")):
        if cols and all(c.dtype is STR for c in cols):
            parts = [_export(c, what, False) for c in cols]
            return np.array([[p[i] for p in parts] for i in range(n)], dtype=str) if n else np.empty((0, m), dtype="<U1")
        if any(c.is_list or c.dtype is DT for c in cols):
            raise _unsupported("%s of str mixed with other columns, or of object or datetime columns" % what)
        return _stacked(cols, np.result_type(*[c._pd_values.dtype for c in cols])).astype(str)
    target = np.dtype(dtype)
    if target.kind not in "biuf":
        raise _unsupported("%s with dtype=%s" % (what, target))
    if any(c.is_list or c.dtype is DT for c in cols):
        raise _unsupported("%s of str, object or datetime columns to a numeric dtype (pandas converts an object array)" % what)
    if target.kind in "iu" and any(c.isna().any() for c in cols):
        raise _unsupported("%s of missing values to an integer dtype (numpy's cast of NaN; give na_value=)" % what)
    return _stacked(cols, target)


def is_int_target(dtype):
    """Whether to_numpy's dtype is a numpy integer one."""
    if dtype is object or dtype is str or (isinstance(dtype, str) and dtype in ("O", "object", "str", "U", "<U")):
        return False
    return np.dtype(dtype).kind in "iu"


def _stacked(cols, dtype):
    a = np.empty((len(cols[0]) if cols else 0, len(cols)), dtype=dtype)
    for j, c in enumerate(cols):
        a[:, j] = c._pd_values.astype(dtype)
    return a


def refuse_nat_labels(labels):
    # (labels all missing, one of them NaT: pandas infers a datetime64[s] index of NaT, a unit Sagebrush hasn't)
    if labels and any(v is NaT for v in labels) and all(is_missing(v) for v in labels):
        raise _unsupported("an index inferred from missing labels with NaT (pandas makes it datetime64[s])")


def _grown_index(index, label):
    # (index with label appended, as pandas' insert: an object index stays one)
    obj = index._pd_column().dtype == "object"
    return Index(index.tolist() + [label], dtype="object" if obj else None, name=index.name, tupleize_cols=False)


def _unbox_0d(value):
    # (a 0-d array is the scalar it holds, as pandas sets it)
    if isinstance(value, np.ndarray) and value.ndim == 0:
        return value[()]
    return value


def _is_2d_bool(key):
    return isinstance(key, np.ndarray) and key.ndim == 2 and str(key.dtype) == "bool"


def _mask_2d_positions(key, n):
    """.loc[2-D bool array] = value: the row of each True coordinate (a row
    as many times as it has one), as pandas sets them (its length that of
    the first axis)."""
    rows = key.tolist()
    if len(rows) != n:
        raise IndexError("Boolean index has wrong length: %d instead of %d" % (len(rows), n))
    return [i for i, r in enumerate(rows) for b in r if b]


def _align_rhs(value, target):
    """A Series (or a dict, as a Series) value for the labels target, as
    pandas' _align_series: the value itself when its labels are target's
    (or target is empty), else reindexed on them (missing where absent)."""
    ser = value if isinstance(value, Series) else Series(value)
    if not len(target) or ser.index.equals(target):
        return ser
    return ser._pd_reindex(target)


def _align_where(value, target):
    """A Series value for s[mask] = value, as pandas' where aligns it: on
    target's labels by equality alone (a bool label matches 0 or 1, unlike
    reindex), missing where absent."""
    from ._pd_align import get_indexer
    if not len(target) or value.index.equals(target):
        return value
    if not value.index.is_unique:
        raise ValueError("cannot reindex on an axis with duplicate labels")
    positions = get_indexer(value.index, target, rule=False)
    return Series._pd_new(_filled_take(value._pd_col, positions), target, value._pd_name)


def _materialised(value, target_cols, check=True, where=False, cast=True):
    """A category Series set into columns none of which is a category, as
    pandas takes it: its values, the categories taken at the codes (numpy's
    array of them: missing values, where a code is -1, make integers
    floats), checked against each target column's dtype first. An integer
    column takes no missing value, and integers (or bools) that fit it (cast: as they
    are, else as int64 values); a str column only string categories; a bool
    column none (pandas fails with an AssertionError, a TypeError here).
    where (s[mask] = value): an object column takes the values as objects,
    integers kept. check=False (a value of another length than the
    positions, which pandas' length check refuses first): no dtype checks.
    Other values are returned as they were."""
    from . import _pd_category as CT
    if not (isinstance(value, Series) and isinstance(value._pd_col, CT.CatColumn)) or \
            any(isinstance(c, CT.CatColumn) for c in target_cols):
        return value
    col = value._pd_col
    vals = col.tolist()
    cats = col.dtype.categories.tolist()
    missing = bool((col._pd_codes < 0).any())
    shown = "[%s]" % ", ".join("NaN" if is_missing(v) else repr(v) for v in vals)
    dts = [c.dtype for c in target_cols]
    for d in dts if check else ():
        if d == "bool" or d in INTS and missing:
            raise TypeError("Invalid value '%s' for dtype '%s'" % (shown, d))
        if d is STR and not (cats and all(isinstance(c, str) for c in cats)):
            raise TypeError("Invalid value for dtype 'str'. Value should be a string or missing value (or array of "
                            "those).")
    if where and any(d == "object" for d in dts):
        plain = column_from(vals, "object")
    elif not cats:
        plain = column_from(vals, "float64")
    else:
        plain = col.decoded()
        ints = [d for d in dts if d in INTS]
        if cast and ints and plain.dtype == "bool":
            # (bools are integers to an integer column)
            plain = _astype(plain, "int64")
        if check and cast and ints and plain.dtype in INTS and len(set(ints)) == 1 and ints[0] != plain.dtype:
            # (an integer column takes integer categories that fit it, as pandas' np_can_hold_element)
            info = np.iinfo(ints[0])
            if all(info.min <= v <= info.max for v in vals):
                plain = _astype(plain, ints[0])
            else:
                raise TypeError("Invalid value '%s' for dtype '%s'" % (shown, ints[0]))
    return Series._pd_new(plain, value._pd_index, value._pd_name)


def _where_values(value, positions, dtype):
    """s[mask] = a list-like as long as s, as pandas' where takes it: the
    value as numpy's array (a list of numbers int64 or float64, of strings
    pandas' str array, of lists numpy's object array of them (tuples where
    they make a 2-D array), else an object array), its values at positions;
    returns them (None where nothing is set) with pandas' message form and
    whether they are a list."""
    numeric = dtype in INTS or dtype in FLOATS
    if isinstance(value, np.ndarray):
        sel = value[np.asarray(positions, dtype=np.int64)]
        if value.dtype.kind == "O" and (numeric or dtype == "bool"):
            # (an object array: no numeric column holds it, a bool column only its bools)
            vals = sel.tolist()
            if numeric or not all(isinstance(v, (bool, np.bool_)) for v in vals):
                if all(isinstance(v, str) for v in value.tolist()):
                    shown = _str_array_shown(vals)
                else:
                    shown = _object_array_shown(vals)
                raise TypeError("Invalid value '%s' for dtype '%s'" % (shown, dtype))
        return sel, None, False
    vals = list(value)
    if any(isinstance(v, (list, tuple, range, np.ndarray)) for v in vals):
        # (lists in the list: numpy's object array of them, as pandas' asarray_tuplesafe makes it, each a tuple where
        # they make a 2-D array; where they make more dimensions numpy's array, which pandas' where takes flattened)
        try:
            arr = np.asarray(vals)
            nd = arr.ndim
        except (ValueError, TypeError):
            nd = 1
        if nd >= 3:
            if dtype is STR and arr.dtype.kind == "U":
                # (pandas' str array takes the strings through numpy's masked setting, which refuses them)
                raise TypeError("NumPy boolean array indexing assignment requires a 0 or 1-dimensional input, input "
                                "has %d dimensions" % nd)
            flat_at = positions
            if isinstance(value, tuple) and dtype == "object":
                # (pandas' putmask_without_repeat takes a tuple by its shape, having no ndim: numpy's place (the values
                # in order) where the masked count is its last length, numpy's putmask where that is 1 or the
                # Series' length, else its ValueError)
                last = arr.shape[-1]
                if len(positions) == last:
                    flat_at = list(range(last))
                elif last != 1 and last != len(vals):
                    raise ValueError("cannot assign mismatch length to masked array")
            if arr.size == 0:
                # (numpy's putmask of no values sets nothing; a bool or str column refuses the (float) array first)
                if dtype is STR:
                    raise TypeError("Invalid value for dtype 'str'. Value should be a string or missing value (or "
                                    "array of those).")
                if dtype == "bool":
                    raise TypeError("Invalid value '%s' for dtype '%s'" % (arr[np.asarray(positions, dtype=np.int64)],
                                                                          dtype))
                return None, None, False
            sel, shown, listed = _where_values(arr.ravel(), flat_at, dtype)
            # (pandas' message shows the masked rows of numpy's array as they are)
            return sel, str(arr[np.asarray(positions, dtype=np.int64)]), listed
        sel = [tuple(vals[p]) if nd == 2 else vals[p] for p in positions]
        shown = _object_array_shown(sel)
        if numeric or dtype == "bool":
            raise TypeError("Invalid value '%s' for dtype '%s'" % (shown, dtype))
        return sel, shown, False
    if all(isinstance(v, (bool, np.bool_, int, float, np.integer, np.floating)) for v in vals) and \
            all(-2**63 <= v < 2**63 for v in vals if isinstance(v, int)):
        return np.array(vals)[np.asarray(positions, dtype=np.int64)], None, False
    sel = [vals[p] for p in positions]
    if all(isinstance(v, str) for v in vals):
        return sel, _str_array_shown(sel), False
    shown = _object_array_shown(sel)
    if numeric or dtype == "bool":
        # (numpy's object array, which pandas sets into no numeric or bool column)
        raise TypeError("Invalid value '%s' for dtype '%s'" % (shown, dtype))
    return sel, shown, False


def _str_array_shown(vals):
    # (pandas' str array, as its message shows it)
    return "<StringArray>\n[%s]\nLength: %d, dtype: str" % (", ".join(repr(v) for v in vals), len(vals))


def _object_array_shown(vals):
    # (numpy's object array of vals, as str shows it)
    return "[%s]" % " ".join(repr(v) if isinstance(v, str) else "list(%r)" % (v,) if isinstance(v, list) else str(v)
                             for v in vals)


def _value_dtype(value):
    """The dtype of an array or Series value (None for others), which
    decides whether a smaller integer column takes it as it is."""
    if isinstance(value, np.ndarray):
        return str(value.dtype)
    if isinstance(value, Series) and isinstance(value._pd_col.dtype, str):
        return value._pd_col.dtype
    if isinstance(value, Index) and isinstance(value._pd_column().dtype, str):
        return value._pd_column().dtype
    return None


def _shown(value):
    """A list-like value as pandas' message about it shows it: a list, tuple
    or range as Python prints it, an array (or a numeric Series' values) as
    numpy prints it; None when another form would be needed."""
    if isinstance(value, (list, tuple, range, np.ndarray)):
        return str(value)
    if isinstance(value, Series) and isinstance(value._pd_col._pd_values, np.ndarray) and value._pd_col.dtype is not DT:
        return str(value._pd_col._pd_values)
    if isinstance(value, Index):
        col = value._pd_column()
        if col.dtype is STR:
            vals = col.tolist()
            return "<StringArray>\n[%s]\nLength: %d, dtype: str" % (", ".join(repr(v) for v in vals), len(vals))
        if isinstance(col._pd_values, np.ndarray) and col.dtype is not DT:
            return str(col._pd_values)
    return None


def _broadcast(value, n):
    from ._pd_frame import DataFrame
    from . import _pd_category as CT
    if isinstance(value, DataFrame):
        raise _unsupported("setting a Series from a DataFrame")
    if isinstance(value, Series):
        vals = value.tolist()
    elif isinstance(value, CT.Categorical):
        raise CT.refuse("setting values from a Categorical")
    elif isinstance(value, (np.ndarray, Index)):
        # (an Index is a list-like value, as its array)
        vals = value.tolist()
    elif isinstance(value, (list, tuple, range)):
        vals = list(value)
    else:
        return [value] * n
    if len(vals) != n:
        raise ValueError("cannot set using a list-like indexer with a different length than the value")
    return vals


def _head_positions(n, k):
    k = int(k)
    return list(range(min(k, n))) if k >= 0 else list(range(max(n + k, 0)))


def _tail_positions(n, k):
    k = int(k)
    if k == 0:
        return []
    return list(range(max(n - k, 0), n)) if k > 0 else list(range(min(-k, n), n))


def _sample_positions(n, k, frac, replace, weights, random_state, axis, ignore_index, owner):
    if frac is not None or replace or weights is not None or ignore_index or axis not in (None, 0, "index", "rows"):
        raise _unsupported("%s.sample(frac=, replace=, weights=, axis=, ignore_index=)" % owner)
    if k is None:
        k = 1
    if not isinstance(k, int) or k < 0:
        raise ValueError("Only integers accepted as `n` values")
    if k > n:
        raise ValueError("Cannot take a larger sample than population when 'replace=False'")
    if random_state is not None and not isinstance(random_state, int):
        raise _unsupported("%s.sample(random_state=) other than an int or None" % owner)
    rs = np.random.RandomState(random_state)
    return [int(i) for i in rs.permutation(n)[:k]]


def _filled_take(col, positions):
    """col at positions (-1: a missing value), as pandas' take with fill: the
    dtype kept where nothing is missing (int8 stays int8); else a float or
    str column keeps its dtype, an object one stays object, a datetime one
    takes NaT, others infer (an int column becomes float64, a bool one
    object)."""
    from . import _pd_category as CT
    from ._pd_datetime import NAT_INT
    if not len(positions):
        return col.take([])
    if all(p >= 0 for p in positions):
        return col.take(positions)
    if isinstance(col, CT.CatColumn):
        # (a category stays one: its codes taken, -1 for a missing label)
        pos = np.asarray(positions, dtype=np.int64)
        codes = np.full(len(pos), -1, dtype=col._pd_codes.dtype)
        codes[pos >= 0] = col._pd_codes[pos[pos >= 0]]
        return CT.CatColumn(col.dtype, codes)
    if col.dtype is DT:
        v = col._pd_values
        return Column(DT, np.array([NAT_INT if p < 0 else int(v[p]) for p in positions], dtype=np.int64))
    if col.dtype is STR or col.dtype == "object":
        vals = [float("nan") if p < 0 else col.value(p) for p in positions]
    else:
        # (an int or bool column's values as Python's: an object column of True, not numpy's True_)
        raw = col._pd_values
        vals = [float("nan") if p < 0 else raw[p].item() for p in positions]
    if col.dtype is STR or col.dtype == "object":
        return Column(col.dtype, vals)
    if col.dtype == "bool":
        # (a bool column with a missing value is object, its values Python bools, even when all are missing)
        return Column("object", [float("nan") if p < 0 else bool(col._pd_values[p]) for p in positions])
    # (a float column keeps its dtype, NaN being one of its values: float32 stays float32, as pandas's)
    return column_from(vals, col.dtype if col.dtype in FLOATS else None)


class _SeriesILoc(object):
    __slots__ = ("_pd_obj",)

    def __init__(self, obj):
        self._pd_obj = obj

    def __getitem__(self, key):
        s = self._pd_obj
        k = X.apply_if_callable(key, s)
        if k is not key and isinstance(k, tuple):
            raise ValueError("Returning a tuple from a callable with iloc is not allowed.")
        positions, scalar = X.iloc_positions(k, len(s), labels=s._pd_index)
        return s._pd_select(positions, scalar, view=not X.has_negative(k))

    def __setitem__(self, key, value):
        self._pd_set(key, value)
        self._pd_obj._pd_origin = None

    def _pd_set(self, key, value):
        s = self._pd_obj
        value = _unbox_0d(value)
        if isinstance(key, np.ndarray) and key.ndim > 1:
            raise ValueError("Cannot set values with ndim > 1")
        positions, scalar = X.iloc_positions(key, len(s), setting=True)
        if isinstance(value, dict):
            # (a dict is aligned on the labels even by .iloc, as pandas does; a Series isn't)
            value = s._pd_aligned_value(positions, scalar, value)
        s._pd_set_positions(positions, value, True, scalar=scalar)


class _SeriesLoc(object):
    __slots__ = ("_pd_obj",)

    def __init__(self, obj):
        self._pd_obj = obj

    def __getitem__(self, key):
        s = self._pd_obj
        key = X.apply_if_callable(key, s)
        positions, scalar = X.loc_positions(s._pd_index, key, read=True)
        return s._pd_select(positions, scalar, view=not (X.is_list_like(key) and not X.is_bool_key(key)))

    def __setitem__(self, key, value):
        self._pd_obj._pd_set_loc(key, value)
        self._pd_obj._pd_origin = None


def diff_column(col, periods):
    """Column.diff: float64 (float32 for a float32 column, computed in it),
    NaN where the value `periods` away is missing or past either end, as pandas
    3.1: an int8 or int16 column's differences exact, in float32; an int32,
    int64 or unsigned one's subtracted in its own dtype, wrapping (a uint8
    0 after 1 is 255), then float64."""
    if isinstance(periods, bool) or not isinstance(periods, (int, np.integer)):
        raise ValueError("periods must be an integer")
    periods = int(periods)
    if col.dtype is DT:
        raise _unsupported("diff of a datetime64[us] column (a Timedelta column)")
    if col.dtype not in INTS and col.dtype not in FLOATS:
        raise _unsupported("diff of a %s column" % (col.dtype,))
    # (periods past a C ssize_t: pandas' OverflowError for a signed int or a float column; an unsigned one's
    # differences are all missing, as pandas')
    if not -(1 << 63) <= periods < 1 << 63 and not col.dtype.startswith("uint"):
        raise OverflowError("Python int too large to convert to C ssize_t")
    small = col.dtype in ("int8", "int16")
    d = "float32" if col.dtype == "float32" or small else "float64"
    if col.dtype == "int64":
        # (each difference exact, a Python int, then rounded once to float64: one past 2**53, as -(2**53) to 1, is
        # pandas' float64 nearest it, never a wide-int refusal; elements past 2**53, whose difference could wrap,
        # Sagebrush refuses before this)
        x = col._pd_values.tolist()
        n = len(x)
        out = [float("nan")] * n
        if periods >= 0 and periods < n:
            for i in range(periods, n):
                out[i] = float(x[i] - x[i - periods])
        elif periods < 0 and -periods < n:
            for i in range(n + periods):
                out[i] = float(x[i] - x[i - periods])
        return Column(d, np.array(out, dtype=d))
    # (the subtraction's dtype: a float's own result dtype, int64 for a small int, else the int's own, wrapping)
    v = col._pd_values.astype(d if col.dtype in FLOATS else "int64" if small else col.dtype)
    n = len(v)
    out = np.full(n, np.nan, dtype=d)
    with np.errstate(over="ignore"):
        if periods >= 0 and periods < n:
            out[periods:] = (v[periods:] - v[:n - periods]).astype(d)
        elif periods < 0 and -periods < n:
            out[:n + periods] = (v[:n + periods] - v[-periods:]).astype(d)
    return Column(d, out)


class _DatetimeProperties(object):
    """Series.dt for a datetime64[us] Series: year, month and day (int32,
    or float64 with NaN when there's a NaT, as pandas), and strftime."""

    __slots__ = ("_pd_s",)

    def __init__(self, s):
        self._pd_s = s

    def _pd_field(self, f):
        s = self._pd_s
        ts = s._pd_col.tolist()
        if any(t is NaT for t in ts):
            col = Column("float64", np.array([np.nan if t is NaT else float(FIELDS[f](t)) for t in ts], dtype=np.float64))
        else:
            col = Column("int32", np.array([FIELDS[f](t) for t in ts], dtype=np.int32))
        return Series._pd_new(col, s._pd_index.copy(), s._pd_name)

    year = property(lambda self: self._pd_field("year"))
    month = property(lambda self: self._pd_field("month"))
    day = property(lambda self: self._pd_field("day"))
    hour = property(lambda self: self._pd_field("hour"))
    minute = property(lambda self: self._pd_field("minute"))
    second = property(lambda self: self._pd_field("second"))

    def strftime(self, date_format):
        s = self._pd_s
        return Series._pd_new(Column(STR, [float("nan") if t is NaT else t.strftime(date_format) for t in s._pd_col.tolist()]), s._pd_index.copy(), s._pd_name)

    def __getattr__(self, name):
        raise unsupported_name("Series.dt.%s" % name)
