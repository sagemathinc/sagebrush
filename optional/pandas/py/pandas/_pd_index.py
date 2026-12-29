"""Index and RangeIndex for Sagebrush's pandas (plan-pandas m1 r1 §2.4,
r7).

- RangeIndex(start, stop, step) keeps three integers and is never
  materialized, except where positions are needed (a take, a repr).
- Index holds its labels in a column (_pd_column), and a lazy dict from
  label to positions, built at the first label lookup and dropped on any
  change: a unique label maps to an int, a repeated one to a list.  (The
  read_csv budget charges it when built, r7 §E 1a.)
"""

import datetime as _dt
from datetime import date, datetime
import math
import operator

import numpy as np

from ._pd_errors import unsupported_name, NotInSagebrushYet, context, hint
from ._pd_column import Column, column_from
from ._pd_dtypes import is_missing, infer, resolve_dtype, STR, INTS, FLOATS, unzero, tuple_key
from ._pd_datetime import DT, NAT_INT, as_us, is_time, Timestamp, NaT

__all__ = ["Index", "RangeIndex", "DatetimeIndex", "default_index", "ensure_index"]


_NOT_AN_INDEX = ("only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays "
                 "are valid indices")


class Index(object):
    """An immutable sequence of labels, with an optional name."""

    __slots__ = ("_pd_col", "_pd_name", "_pd_map", "_pd_budget")

    def __new__(cls, data=None, dtype=None, copy=False, name=None):
        # (an index of times is a DatetimeIndex, as pandas makes it)
        if cls is Index and _is_times(data, dtype):
            return object.__new__(DatetimeIndex)
        return object.__new__(cls)

    def __init__(self, data=None, dtype=None, copy=False, name=None):
        if isinstance(data, Index):
            col = data._pd_column().copy()
            if name is None:
                name = data.name
        elif isinstance(data, Column):
            col = data.copy()
        else:
            col = column_from([] if data is None else data, dtype)
        from ._pd_category import CatColumn, refuse
        if isinstance(col, CatColumn):
            raise refuse("an Index of category dtype (CategoricalIndex)")
        self._pd_col = col
        self._pd_name = name
        self._pd_map = None
        self._pd_budget = None

    # (the labels as a column; a RangeIndex makes one)
    def _pd_column(self):
        return self._pd_col

    @property
    def name(self):
        return self._pd_name

    @name.setter
    def name(self, v):
        self._pd_name = v

    @property
    def dtype(self):
        d = self._pd_column().dtype
        if isinstance(d, str):
            import numpy as np
            return np.dtype(d) if d != "object" else d
        return d

    def __len__(self):
        return len(self._pd_column())

    @property
    def size(self):
        return len(self)

    @property
    def shape(self):
        return (len(self),)

    @property
    def empty(self):
        return len(self) == 0

    def tolist(self):
        return self._pd_column().tolist()

    def _pd_as_series(self):
        from ._pd_series import Series
        return Series._pd_new(self._pd_column(), default_index(len(self)), self.name)

    def to_numpy(self, dtype=None, copy=False, na_value=None, **kwargs):
        """The labels as a numpy array, as Series.to_numpy gives a column's
        (a str Index gives a '<U' array: Sagebrush's numpy has no object
        dtype yet)."""
        if kwargs:
            raise NotImplementedError("pandas.Index.to_numpy(**kwargs) is not in Sagebrush's pandas 0.x subset")
        s = self._pd_as_series()
        return s.to_numpy(dtype=dtype, copy=copy) if na_value is None else s.to_numpy(dtype=dtype, copy=copy, na_value=na_value)

    def __array__(self, dtype=None, copy=None):
        from ._pd_series import _export
        from ._pd_dtypes import STR
        if dtype is not None:
            raise NotImplementedError("pandas.numpy.asarray(Index, dtype=) is not in Sagebrush's pandas 0.x subset")
        col = self._pd_column()
        if col.dtype is STR:
            # (Sagebrush's numpy can't take a string array from __array__ yet; to_numpy() gives one)
            raise NotImplementedError("pandas.numpy.asarray(Index) of str labels (Index.to_numpy() gives its '<U' array) is not in Sagebrush's pandas 0.x subset")
        return _export(col, "numpy.asarray(Index)")

    def astype(self, dtype, copy=True):
        """The labels converted to dtype, as Series.astype converts a column."""
        from ._pd_column import astype_column
        return Index(astype_column(self._pd_column(), dtype), name=self.name)

    def to_list(self):
        return self.tolist()

    def isna(self):
        """A bool numpy array: which labels are missing."""
        return self._pd_column().isna().copy()

    def notna(self):
        return ~self.isna()

    isnull = isna
    notnull = notna

    def __iter__(self):
        return iter(self.tolist())

    def __getitem__(self, i):
        i = unzero(i)
        if isinstance(i, slice) and isinstance(self, RangeIndex):
            r = range(self._pd_start, self._pd_stop, self._pd_step)[i]
            return RangeIndex(r.start, r.stop, r.step, name=self._pd_name)
        if isinstance(i, slice):
            # (the positions the slice selects, as range() gives them from
            # indices: then a plain slice from the first to just past the
            # last, whose bounds are never negative, so Python slicing can't
            # read a -1 from indices ("before position 0") as the last
            # position; astra's PD626-1)
            r = range(*i.indices(len(self)))
            if len(r) == 0:
                start, stop, step = 0, 0, 1
            else:
                start, step = r[0], r.step
                stop = r[-1] + step
                if stop < 0:
                    stop = None
            return Index(self._pd_column().slice(start, stop, step), name=self._pd_name)
        if isinstance(i, np.ndarray) and i.ndim == 0:
            i = i[()]
        if i is Ellipsis:
            return self.copy()
        if i is None or isinstance(i, (bool, np.bool_)):
            # (numpy adds an axis, which pandas refuses; a RangeIndex takes neither)
            if isinstance(self, RangeIndex):
                raise IndexError(_NOT_AN_INDEX)
            raise ValueError("Multi-dimensional indexing (e.g. `obj[:, None]`) is no longer supported. Convert to a "
                             "numpy array before indexing instead.")
        if isinstance(i, (float, np.floating)) and not isinstance(self, RangeIndex):
            raise IndexError("Indexing with a float is no longer supported. Manually convert to an integer key instead.")
        if isinstance(i, (float, complex, str, bytes, np.floating)):
            raise IndexError(_NOT_AN_INDEX)
        if isinstance(i, (int, np.integer)) and not isinstance(i, (bool, np.bool_)):
            i, n = int(i), len(self)
            if i < -n or i >= n:
                raise IndexError("index %d is out of bounds for axis 0 with size %d" % (i, n))
            v = self._pd_column().value(i % n if i < 0 else i)
            return int(v) if isinstance(self, RangeIndex) else v
        from ._pd_series import Series
        if isinstance(i, (list, range, np.ndarray, Index, Series)):
            return self._pd_take(_key_positions(i, self))
        raise NotImplementedError("pandas: Index[%s] is not in Sagebrush's pandas 0.x subset" % type(i).__name__)

    def _pd_scalar_positions(self, label):
        """The positions of one label looked up alone, as pandas' get_loc:
        True isn't a number index's 1, nor 1 a bool index's True."""
        d = self._pd_column().dtype
        if d == "bool" if not isinstance(label, (bool, np.bool_)) else d in INTS or d in FLOATS:
            raise KeyError(label)
        return self._pd_positions(label)

    def _pd_positions(self, label):
        """The positions of label: an int (unique), a list, or KeyError."""
        if self._pd_map is None:
            # (from read_csv under a finite budget: each growth preflighted,
            # 100 B a label and 8 B a position in a duplicate's list)
            b = self._pd_budget
            m = {}
            charged = 0
            # (the labels read one at a time from the column's own storage:
            # no full copy of them before the first charge; astra's PD626-3)
            col = self._pd_column()
            vals = col._pd_values
            is_list = isinstance(vals, list)
            times = col.dtype is DT
            typed = col.dtype == "object"
            try:
                for i in range(len(vals)):
                    v = vals[i] if is_list else (from_key(vals[i].item()) if times else vals[i].item())
                    key = _key(v, typed)
                    old = m.get(key)
                    if old is None:
                        if b is not None:
                            b.charge(100, "the index's lookup map")
                            charged += 100
                        m[key] = i
                    elif isinstance(old, list):
                        if b is not None:
                            b.charge(8, "the index's lookup map")
                            charged += 8
                        old.append(i)
                    else:
                        if b is not None:
                            b.charge(16, "the index's lookup map")
                            charged += 16
                        m[key] = [old, i]
            except BaseException:
                # (a refusal leaves no partial map, and returns what the
                # map had charged)
                if b is not None:
                    b.release(charged)
                raise
            self._pd_map = m
        hit = self._pd_map.get(_key(label, self._pd_column().dtype == "object"))
        if hit is None:
            raise KeyError(label)
        return hit

    def get_loc(self, key):
        p = self._pd_scalar_positions(key)
        if isinstance(p, list):
            raise NotImplementedError("pandas: Index.get_loc of a repeated label is not in Sagebrush's pandas 0.x subset")
        return p

    def __contains__(self, key):
        key = unzero(key)
        try:
            self._pd_scalar_positions(key)
            return True
        except (KeyError, TypeError):
            return False

    @property
    def is_unique(self):
        typed = self._pd_column().dtype == "object"
        return len(set(_key(v, typed) for v in self.tolist())) == len(self)

    def _pd_take(self, positions):
        return Index(self._pd_column().take(positions), name=self._pd_name)

    def copy(self, name=None):
        return Index(self._pd_column().copy(), name=self._pd_name if name is None else name)

    def equals(self, other):
        if isinstance(other, DatetimeIndex) and not isinstance(self, DatetimeIndex):
            # (pandas 3.1's: an object index compares as the DatetimeIndex sees it; an empty float one equals an
            # empty DatetimeIndex, its arrays both empty; any other dtype never does)
            d = self._pd_column().dtype
            if d == "object":
                return other.equals(self)
            return d in ("float64", "float32") and len(self) == 0 and len(other) == 0
        if not isinstance(other, Index):
            return False
        # (pandas' array_equivalent: label by label, None and a float NaN of any width matching each other, NaT
        # only NaT; a list's == missed them, a NaN never equal to a NaN, so equal indexes were joined apart)
        xs, ys = self.tolist(), other.tolist()
        return len(xs) == len(ys) and all(_same_label(x, y) for x, y in zip(xs, ys))

    def _pd_indexer(self, target):
        """For each label of target (an Index), its positions here (an int,
        or a list for a repeated label) or None: a reindex's lookup.  By a
        DatetimeIndex, an object index of dates (pandas' inferred_type
        'date': no None or NaN among them) is looked up as a DatetimeIndex,
        as pandas 3.1 does; another one by its labels as they are, a NaT
        only matching a NaT (not None or NaN)."""
        if isinstance(target, DatetimeIndex):
            times = as_join_times(self, dates_only=True)
            if times is not None:
                return times._pd_indexer(target)
        out = []
        nat = None
        for lab in target.tolist():
            if lab is NaT and isinstance(target, DatetimeIndex):
                if nat is None:
                    nat = [i for i, v in enumerate(self.tolist()) if v is NaT]
                out.append(None if not nat else nat[0] if len(nat) == 1 else nat)
                continue
            try:
                out.append(self._pd_positions(lab))
            except KeyError:
                out.append(None)
        return out

    def __repr__(self):
        from ._pd_repr import index_repr
        return index_repr(self)

    def __getattr__(self, name):
        from ._pd_names import INDEX
        if not name.startswith("_") and name in INDEX:
            raise unsupported_name("%s.%s" % (type(self).__name__, name))
        # (a private name, or a user's subclass, told by identity, reading nothing of the user's (no metaclass's
        # __hash__ or __eq__ either): the plain AttributeError, with the class's own name, name and obj, as pandas')
        t = type(self)
        if name.startswith("_") or not (t is Index or t is DatetimeIndex or t is RangeIndex):
            raise context(AttributeError("'%s' object has no attribute '%s'" % (t.__name__, name)), name, self)
        # (missing()'s error, made here: a hasattr() probe pays no call for it)
        e = context(NotInSagebrushYet("'%s' object has no attribute '%s'" % (_OWN_CLASSES[t], name)), name, self)
        e._pd_missing_hint = _OWN_HINTS[t]
        raise e

    __str__ = __repr__

    def __setitem__(self, key, value):
        raise TypeError("Index does not support mutable operations")

    # (label by label, a bool array, as a Series of the labels compares)
    def __eq__(self, other):
        return _compare(self, other, "eq")

    def __ne__(self, other):
        return _compare(self, other, "ne")

    def __lt__(self, other):
        return _compare(self, other, "lt")

    def __le__(self, other):
        return _compare(self, other, "le")

    def __gt__(self, other):
        return _compare(self, other, "gt")

    def __ge__(self, other):
        return _compare(self, other, "ge")

    def __array_ufunc__(self, ufunc, method, *inputs, **kwargs):
        """NumPy's override (NEP 13), as pandas 3.1's Index: a Series' override comes first; a comparison is the
        operator's, and so is a frame's operator; any other ufunc is that of the labels' array, an Index of the result."""
        from ._pd_frame import DataFrame
        from ._pd_series import Series
        out = kwargs.get("out", ())
        if any(isinstance(x, Series) for x in inputs + tuple(out)):
            return NotImplemented
        if any(isinstance(x, Index) for x in out):
            raise TypeError("Index does not support mutable operations")
        name = ufunc.__name__
        if method == "__call__" and not kwargs and len(inputs) == 2:
            a, b = inputs
            if isinstance(a, DataFrame) or isinstance(b, DataFrame):
                f = _FRAME_OPS.get(name)
                if f is not None:
                    return f(a, b)
            elif name in _MIRROR:
                op, mirror = _MIRROR[name]
                return _compare(a, b, op) if isinstance(a, Index) else _compare(b, a, mirror)
            elif name in _BITWISE and (np.ndim(b if a is self else a) == 0 or len(a) == len(b)):
                return self._bitwise(_BITWISE[name], a, b)
        if method == "__call__" and not kwargs and isinstance(self, RangeIndex) and name in _RANGE_OPS:
            r = _range_ufunc(self, ufunc, inputs)
            if r is not None:
                return r
        run = {"__call__": ufunc, "reduce": ufunc.reduce, "accumulate": ufunc.accumulate, "outer": ufunc.outer,
               "at": ufunc.at}.get(method)
        if run is None:
            return NotImplemented
        r = run(*[np.asarray(x) if isinstance(x, Index) else x for x in inputs], **kwargs)
        if out or method not in ("__call__", "accumulate") or any(isinstance(x, DataFrame) for x in inputs):
            return r
        names = [x._pd_name for x in inputs if isinstance(x, Index)]
        if name in _OPERATOR_UFUNCS:
            label = names[0] if all(x == names[0] for x in names) else None
        else:
            # (pandas' operators drop two names that differ; its other ufuncs keep the first)
            label = next((x for x in names if x is not None), None)

        def wrap(v):
            if not isinstance(v, np.ndarray):
                return v
            if v.ndim != 1:
                raise ValueError("Index data must be 1-dimensional")
            return Index(v.astype(np.float32) if v.dtype == np.float16 else v, name=label)
        return tuple(wrap(v) for v in r) if isinstance(r, tuple) else wrap(r)

    def _bitwise(self, op, a, b):
        """a op b for &, | and ^, self one of the two: a Series' operator on the labels, by place."""
        from ._pd_frame import DataFrame
        from ._pd_series import Series
        other = b if a is self else a
        if isinstance(other, (Series, DataFrame)):
            return NotImplemented
        label = self._pd_name
        if isinstance(other, Index):
            label = label if other._pd_name == label else None
        a, b = (Series(x, name=None) if x is self else np.asarray(x) if isinstance(x, Index) else x for x in (a, b))
        r = op(a, b)
        return r if r is NotImplemented else Index(np.asarray(r), name=label)

    def __and__(self, o):
        return self._bitwise(operator.and_, self, o)

    def __rand__(self, o):
        return self._bitwise(operator.and_, o, self)

    def __or__(self, o):
        return self._bitwise(operator.or_, self, o)

    def __ror__(self, o):
        return self._bitwise(operator.or_, o, self)

    def __xor__(self, o):
        return self._bitwise(operator.xor, self, o)

    def __rxor__(self, o):
        return self._bitwise(operator.xor, o, self)

    __hash__ = None


# (what leaves the labels of a RangeIndex evenly spaced, with an integer as the other operand)
# (the two-operand ufuncs pandas gives to its operators, by NumPy's names)
_OPERATOR_UFUNCS = frozenset(("add", "subtract", "multiply", "divide", "true_divide", "floor_divide", "remainder", "power",
                              "bitwise_and", "bitwise_or", "bitwise_xor"))
_BITWISE = {"bitwise_and": operator.and_, "bitwise_or": operator.or_, "bitwise_xor": operator.xor}
_RANGE_OPS = ("add", "subtract", "multiply", "negative", "positive", "absolute")


def _range_ufunc(index, ufunc, inputs):
    """The RangeIndex of one of _RANGE_OPS, as pandas'; None where the labels are not evenly spaced any more."""
    if any(x is not index and not isinstance(x, (int, np.integer, np.bool_)) for x in inputs):
        return None

    def f(v):
        return int(ufunc(*[v if x is index else int(x) for x in inputs]))
    first, stop, step = index._pd_start, index._pd_stop, index._pd_step
    last = first + (len(index) - 1) * step
    if len(inputs) == 2 and inputs[0] is inputs[1]:
        return None
    if ufunc.__name__ == "absolute":
        if not len(index) or min(first, last) >= 0:
            return RangeIndex(first, stop, step, name=index._pd_name)
        if max(first, last) > 0:
            return None
        return RangeIndex(-first, -stop, -step, name=index._pd_name)
    new = f(first + step) - f(first)
    return RangeIndex(f(first), f(stop), new, name=index._pd_name) if new else None




def _key_positions(key, index):
    """The positions index[key] takes, for a list, range, array, Series or Index of positions, or of one bool a label.
    pandas gives a str or datetime index's key to its extension arrays, which read a missing bool in a list as False and
    take no mix of bools and integers; any other's to numpy, for which a bool among integers is 0 or 1."""
    col, n = index._pd_column(), len(index)
    ranged, times = isinstance(index, RangeIndex), col.dtype is DT
    extension = times or col.dtype is STR
    listed = isinstance(key, (list, range))
    a = None if listed else key if isinstance(key, np.ndarray) else _key_array(key)
    if a is not None and a.ndim != 1 or listed and any(isinstance(x, (list, tuple, np.ndarray)) for x in key):
        raise NotImplementedError("pandas: Index[%s] of more than one dimension is not in Sagebrush's pandas 0.x subset"
                                  % type(key).__name__)
    if a is not None and a.dtype.kind in "biu":
        return _mask_positions(a, n, ranged, extension, times) if a.dtype.kind == "b" else np.arange(n)[a].tolist()
    values = list(key) if listed else a.tolist()
    if listed and not values:
        return []
    flags = [isinstance(x, (bool, np.bool_)) for x in values]
    whole = [isinstance(x, (int, np.integer)) and not b for x, b in zip(values, flags)]
    missing = [x is None or isinstance(x, (float, np.floating)) and x != x for x in values]
    if (listed or a.dtype.kind == "O") and values:
        if all(flags):
            if times and not listed:
                raise IndexError("arrays used as indices must be of integer or boolean type")
            return _mask_positions(np.array(values, dtype=bool), n, ranged, extension, times)
        if not listed and all(b or m for b, m in zip(flags, missing)):
            raise ValueError("Cannot mask with non-boolean array containing NA / NaN values")
    if extension:
        if listed and all(whole):
            return np.arange(n)[np.array(values)].tolist()
        if listed and any(flags) and all(b or m for b, m in zip(flags, missing)):
            return _mask_positions(np.array([b and bool(x) for x, b in zip(values, flags)], dtype=bool), n, ranged, True, times)
        if listed and any(whole) and all(w or m for w, m in zip(whole, missing)):
            raise ValueError("Cannot index with an integer indexer containing NA values")
        raise IndexError("arrays used as indices must be of integer or boolean type")
    if (listed or ranged) and all(w or b for w, b in zip(whole, flags)):
        return np.arange(n)[np.array(values, dtype=np.int64)].tolist()
    if not values and not isinstance(key, np.ndarray):
        return []
    if ranged and all(isinstance(x, (int, float, complex, np.number)) and not m for x, m in zip(values, missing)):
        raise NotImplementedError("pandas: RangeIndex[%s of %s] is not in Sagebrush's pandas 0.x subset"
                                  % (type(key).__name__, "float" if listed else a.dtype))
    raise IndexError("arrays used as indices must be of integer (or boolean) type" if isinstance(key, np.ndarray) else _NOT_AN_INDEX)


def _key_array(key):
    # (a Series' or an index's values as the array pandas' indexers see: str and datetime ones as objects)
    col = key._pd_column() if isinstance(key, Index) else key._pd_col
    if not col.is_list and col.dtype is not DT:
        return col._pd_values
    a = np.empty(len(col), dtype=object)
    for i, x in enumerate(col.tolist()):
        a[i] = x
    return a


def _mask_positions(mask, n, ranged, extension, times):
    """The positions where a bool array of one value a label is true, with pandas' or numpy's error for another length."""
    m = len(mask)
    if m == n:
        return np.arange(n)[mask].tolist()
    if not m and (times or not ranged and not extension):
        raise ValueError("The length of the boolean indexer cannot be 0 when the Index has length greater than 0.")
    if ranged or extension:
        raise IndexError("Boolean index has wrong length: %d instead of %d" % (m, n))
    raise IndexError("boolean index did not match indexed array along axis 0; size of axis is %d but size of corresponding "
                     "boolean axis is %d" % (n, m))


# (a comparison ufunc's operator, and the one with its operands swapped)
_MIRROR = {"equal": ("eq", "eq"), "not_equal": ("ne", "ne"), "less": ("lt", "gt"), "less_equal": ("le", "ge"),
           "greater": ("gt", "lt"), "greater_equal": ("ge", "le")}
# (the operators a frame answers for)
_FRAME_OPS = {"equal": operator.eq, "not_equal": operator.ne, "less": operator.lt, "less_equal": operator.le,
              "greater": operator.gt, "greater_equal": operator.ge, "add": operator.add, "subtract": operator.sub,
              "multiply": operator.mul, "divide": operator.truediv, "true_divide": operator.truediv,
              "floor_divide": operator.floordiv, "remainder": operator.mod, "power": operator.pow}


def _compare(index, other, op):
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    if isinstance(other, (Series, DataFrame)):
        return NotImplemented
    n = len(index)
    col = index._pd_column()
    if col.dtype is STR and isinstance(other, DatetimeIndex):
        return _compare(other, index, {"lt": "gt", "le": "ge", "gt": "lt", "ge": "le"}.get(op, op))
    if isinstance(other, (np.ndarray, Index)) and (isinstance(other, Index) or other.ndim) and len(other) != n:
        raise ValueError("Lengths must match to compare")
    from . import _pd_reduce as R
    if isinstance(other, np.ndarray) and other.ndim:
        return R.compare_array(col, other, op)
    if isinstance(other, (tuple, range)) and (col.dtype in INTS or col.dtype in FLOATS or col.dtype == "bool"):
        # (numpy's own operator, which broadcasts an index of one label)
        return R.compare_numbers(col, np.array(list(other)), op)
    r = Series._pd_new(col, default_index(n), None)._pd_compare(other, op)
    return r._pd_col._pd_values


def _same_label(x, y):
    # (two labels at the same position of equal indexes, as array_equivalent compares them: the same object always
    # (a Decimal or complex NaN, an array); missing ones as _na_equal pairs them (None and a float NaN of any width,
    # None to the left of a complex NaN, NaT only NaT, a Decimal NaN another); others by ==, one that can't compare
    # (an array, a signaling NaN) unequal)
    if x is y:
        return True
    if is_missing(x) or is_missing(y):
        return is_missing(x) and is_missing(y) and _na_equal(x, y)
    try:
        return bool(x == y)
    except (TypeError, ValueError, ArithmeticError):
        return False


def _is_times(data, dtype):
    if isinstance(data, Index):
        return data._pd_column().dtype is DT
    if isinstance(data, Column):
        return data.dtype is DT
    if dtype is not None:
        return dtype is DT or (isinstance(dtype, str) and dtype in ("datetime64[us]", "M8[us]", "<M8[us]"))
    if isinstance(data, (list, tuple)):
        return any(is_time(v) for v in data) and infer(list(data)) is DT
    return False


class DatetimeIndex(Index):
    """An index of times (datetime64[us]): its labels are Timestamps (or
    NaT); a label is looked up as a Timestamp, a datetime or a string."""

    __slots__ = ()

    def __init__(self, data=None, dtype=None, copy=False, name=None, freq=None):
        if freq is not None:
            raise NotImplementedError("pandas: DatetimeIndex(freq=) is not in Sagebrush's pandas 0.x subset")
        if dtype is not None and resolve_dtype(dtype) is not DT:
            raise NotImplementedError("pandas: DatetimeIndex(dtype=%r) is not in Sagebrush's pandas 0.x subset" % (dtype,))
        if not isinstance(data, (Index, Column)):
            from ._pd_datetime import to_datetime
            data = to_datetime([] if data is None else list(data))
        Index.__init__(self, data, None, copy, name)
        if self._pd_col.dtype is not DT:
            raise TypeError("DatetimeIndex needs times, got %s" % (self._pd_col.dtype,))

    def _pd_positions(self, label):
        try:
            us = _label_us(label)
            return Index._pd_positions(self, from_key(us))
        except (TypeError, ValueError, KeyError):
            # (the label as given, as pandas' KeyError has it)
            raise KeyError(label) from None

    def _pd_scalar_positions(self, label):
        """The positions of one label looked up alone, as pandas' get_loc:
        a string that names a longer period than the index's own times (a
        day, on an index of hours) every time in it (_pd_period); a NaT, None or NaN finds the NaTs (one its row, several their rows),
        else _pd_positions. Only scalar lookups (.loc[x], s[x], x in index,
        get_loc) read a missing label as NaT; lists, alignment, drop and the
        other label checks keep _pd_positions' miss, as pandas does."""
        if label is None or label is NaT or (isinstance(label, (float, np.floating)) and label != label):
            try:
                return Index._pd_positions(self, NaT)
            except KeyError:
                raise KeyError(label) from None
        if isinstance(label, str):
            hits = self._pd_period(label)
            if hits is not None:
                return hits
        return self._pd_positions(label)

    def _pd_period(self, label):
        """pandas' _partial_date_slice: the positions of the times in the
        period the string names, None where that isn't longer than the
        index's resolution (the longest of a day, an hour, ... that divides
        all its times); KeyError where it lies outside a sorted index's
        times."""
        from ._pd_datetime import string_bounds
        if not label:
            return None
        try:
            bounds = string_bounds(label)
        except ValueError:
            raise KeyError(label) from None
        if bounds is None:
            return None
        lo, hi = bounds
        v = self._pd_col._pd_values
        t = v[v != NAT_INT]
        unit = next(u for u in (86400 * 10 ** 6, 3600 * 10 ** 6, 60 * 10 ** 6, 10 ** 6, 1000, 1) if not (t % u).any())
        if hi - lo + 1 <= unit:
            return None
        if len(v) and len(t) == len(v) and (hi < min(v[0], v[-1]) or lo > max(v[0], v[-1])) and (
                (v[1:] >= v[:-1]).all() or (v[1:] <= v[:-1]).all()):
            raise KeyError(label)
        return ((v >= lo) & (v <= hi)).nonzero()[0].tolist()

    def get_loc(self, key):
        p = self._pd_scalar_positions(key)
        if isinstance(p, list):
            raise NotImplementedError("pandas: Index.get_loc of a repeated label is not in Sagebrush's pandas 0.x subset")
        return p

    def __contains__(self, key):
        try:
            self._pd_scalar_positions(key)
            return True
        except (KeyError, TypeError):
            return False

    def equals(self, other):
        """pandas 3.1's DatetimeIndex.equals: the same times (NaT equal to
        NaT); an object index is converted first when its labels are all
        times or dates (pandas' inferred_type 'datetime' or 'date': None
        only beside times, not dates); an index of another dtype (an empty
        one too) never equals."""
        if not isinstance(other, Index):
            return False
        if not isinstance(other, DatetimeIndex):
            if other._pd_column().dtype != "object" or not inferred_times(other.tolist()):
                return False
            other = DatetimeIndex(other.tolist())
        return _times(self) == _times(other)

    def _pd_indexer(self, target):
        """Index._pd_indexer, the labels taken as pandas 3.1's reindex takes
        them: a DatetimeIndex's times; all strings parsed as times (none
        matching when one isn't a time); all times or dates as times;
        otherwise (a mix) each label as it is, only a time matching."""
        out = []
        for us in _target_us(target):
            if us is None:
                out.append(None)
                continue
            try:
                out.append(Index._pd_positions(self, from_key(us)))
            except KeyError:
                out.append(None)
        return out

    def _pd_slice_positions(self, start, stop):
        """The positions of .loc[start:stop], as pandas 3.1's
        DatetimeIndex.slice_indexer gives them.  Bounds that are strings (or
        None) on an index that isn't increasing select by value: the times
        from start's period's first microsecond to stop's period's last, a
        KeyError unless the index has those very times.  Otherwise each
        bound is the position of its time (a string's period's first time
        for start, its last for stop), found by a sorted search where the
        index lacks it (NaT sorting after every time), on an increasing or
        decreasing index; a missing bound on another index is a KeyError."""
        n = len(self)
        if start is None and stop is None:
            return list(range(n))
        vals = _times(self)
        has_nat = NAT_INT in vals
        inc = not has_nat and all(vals[i] <= vals[i + 1] for i in range(n - 1))
        if (start is None or isinstance(start, str)) and (stop is None or isinstance(stop, str)) and not inc:
            lo = None if start is None else _bound_us(start, "left")
            hi = None if stop is None else _bound_us(stop, "right")
            present = set(vals)
            if (lo is not None and lo not in present) or (hi is not None and hi not in present):
                raise KeyError("Value based partial slicing on non-monotonic DatetimeIndexes with non-existing keys is not allowed.")
            return [i for i, v in enumerate(vals)
                    if v != NAT_INT and (lo is None or lo <= v) and (hi is None or v <= hi)]
        dec = not has_nat and not inc and all(vals[i] >= vals[i + 1] for i in range(n - 1))
        lo = 0 if start is None else self._pd_slice_bound(start, "left", vals, inc, dec)
        hi = n if stop is None else self._pd_slice_bound(stop, "right", vals, inc, dec)
        return list(range(lo, max(lo, hi)))

    def _pd_slice_bound(self, label, side, vals, inc, dec):
        import bisect
        us = _bound_us(label, side)
        try:
            p = Index._pd_positions(self, from_key(us))
        except KeyError:
            p = None
        if isinstance(p, list):
            if p != list(range(p[0], p[-1] + 1)):
                raise KeyError("Cannot get %s slice bound for non-unique label: %r" % (side, label))
            return p[0] if side == "left" else p[-1] + 1
        if p is not None:
            return p if side == "left" else p + 1
        # (NaT, missing from the index, sorts after every time, as numpy's datetime64 does)
        key = float("inf") if us == NAT_INT else us
        if inc:
            return bisect.bisect_left(vals, key) if side == "left" else bisect.bisect_right(vals, key)
        if dec:
            up = vals[::-1]
            return len(vals) - (bisect.bisect_right(up, key) if side == "left" else bisect.bisect_left(up, key))
        raise KeyError("Cannot get %s slice bound for non-monotonic index with a missing label %r. "
                       "Either sort the index or specify an existing label." % (side, label))

    def _pd_field(self, f):
        import numpy as np
        from ._pd_datetime import FIELDS
        vals = [FIELDS[f](t) for t in self.tolist() if t is not NaT]
        if len(vals) < len(self):
            raise NotImplementedError("pandas: DatetimeIndex.%s with NaT (a float64 index) is not in Sagebrush's pandas 0.x subset" % f)
        return Index(Column("int32", np.array(vals, dtype=np.int32)), name=self._pd_name)

    year = property(lambda self: self._pd_field("year"))
    month = property(lambda self: self._pd_field("month"))
    day = property(lambda self: self._pd_field("day"))

    @property
    def freq(self):
        return None

    def strftime(self, date_format):
        from ._pd_dtypes import STR
        return Index(Column(STR, [np.nan if t is NaT else t.strftime(date_format) for t in self.tolist()]), name=self._pd_name)


def from_key(us):
    # (the lookup map's key for a time: its Timestamp, as the map's labels are)
    from ._pd_datetime import from_us
    return from_us(us)


def _label_us(label):
    from ._pd_datetime import Timestamp as _T
    if isinstance(label, str):
        t = _T(label)
        if t is NaT:
            return NAT_INT
        return as_us(t)
    if is_time(label):
        return as_us(label)
    raise TypeError(label)


def _times(index):
    # (a DatetimeIndex's microseconds, NAT_INT for NaT)
    return [int(v) for v in index._pd_column()._pd_values]


def inferred_times(labels):
    """Whether pandas 3.1 infers labels (an object index's) as times, its
    inferred_type (skipna=False) 'datetime' or 'date': each a time, a date
    or NaT, or None (or NaN) beside times and NaT but never beside a date;
    not all None."""
    some = has_date = has_none = False
    for v in labels:
        if v is NaT or is_time(v):
            some = True
        elif isinstance(v, date):
            some = has_date = True
        elif is_missing(v):
            has_none = True
        else:
            return False
    return some and not (has_date and has_none)


def as_join_times(index, dates_only=False):
    """index as pandas 3.1 aligns it with a DatetimeIndex (a join, or a
    reindex by one): itself if a DatetimeIndex; for an object index pandas
    infers as times (inferred_times; with dates_only, one with a date among
    them, pandas' 'date'), a DatetimeIndex of its labels, unless that
    repeats a time where the labels were unique; else None (its labels are
    then kept as they are)."""
    if isinstance(index, DatetimeIndex):
        return index
    if index._pd_column().dtype != "object":
        return None
    labels = index.tolist()
    if not inferred_times(labels):
        return None
    if dates_only and not any(isinstance(v, date) and not is_time(v) for v in labels):
        return None
    times = DatetimeIndex(labels, name=index.name)
    if index.is_unique and not times.is_unique:
        return None
    return times


_NAT_KEY, _NONE_KEY, _NAN_KEY = object(), object(), object()


def _exact(v):
    # (a label as an object index of pandas' keeps it: NaT, None and NaN three different labels, each a key no
    # label can equal, so a tuple label such as ("NaT",) stays its own)
    if v is NaT:
        return _NAT_KEY
    if v is None:
        return _NONE_KEY
    return _NAN_KEY if is_missing(v) else tuple_key(v)


def exact_unique(index):
    """pandas 3.1's is_unique of index's labels: None, NaN and NaT each a
    different label (two NaN, two None or two NaT repeat)."""
    return len(set(_exact(v) for v in index.tolist())) == len(index)


def _increasing(labels):
    # (pandas' is_monotonic_increasing of object labels: never with a NaN or NaT, nor labels that don't compare)
    if any(is_missing(v) and v is not None for v in labels):
        return False
    try:
        return all(not labels[i + 1] < labels[i] for i in range(len(labels) - 1))
    except TypeError:
        return False


def _safe_sorted(labels):
    # (pandas' safe_sort of object labels: all sorted when they compare; else the others sorted, then the strings
    # sorted, then the missing ones as they came; as they came when those don't sort)
    try:
        return sorted(labels)
    except TypeError:
        pass
    try:
        return (sorted(v for v in labels if not isinstance(v, str) and not is_missing(v))
                + sorted(v for v in labels if isinstance(v, str)) + [v for v in labels if is_missing(v)])
    except TypeError:
        return labels


def empty_join(a, b):
    """pandas 3.1's outer join of two indexes when one is empty
    (Index._join_empty): no labels of the empty one take part, so the other
    index is the result, its type and name kept, sorted (NaT last) where it
    isn't increasing; both empty, a.  Returns (labels, positions in a,
    positions in b), or None when neither is empty or the labels don't sort
    (pandas then joins them as objects)."""
    if len(a) and len(b):
        return None
    if not len(a) and len(b):
        r = empty_join(b, a)
        return None if r is None else (r[0], r[2], r[1])
    labels = a.tolist()
    try:
        order = sorted(range(len(labels)), key=lambda i: (labels[i] is NaT, 0 if labels[i] is NaT else labels[i]))
    except TypeError:
        return None
    index = a.copy() if order == list(range(len(labels))) else a._pd_take(order)
    return index, order, [None] * len(order)


def exact_join(a, b):
    """pandas 3.1's outer join of two unique indexes as objects (a
    DatetimeIndex with an index it doesn't convert): the labels of both, a
    NaT, None and NaN each its own, ordered as pandas' union orders them
    (merged when both are increasing, else safe_sort's order); with a's and
    b's positions of each (None where one lacks it).  Returns (labels as an
    object Index, positions in a, positions in b)."""
    from ._pd_combine import _common_name
    la, lb = a.tolist(), b.tolist()
    ka = {_exact(v): i for i, v in enumerate(la)}
    kb = {_exact(v): i for i, v in enumerate(lb)}
    seen = {}
    for v in la + lb:
        seen.setdefault(_exact(v), v)
    labels = list(seen.values())
    if _increasing(la) and _increasing(lb):
        # (both increasing: merged, or as they came where they don't compare)
        try:
            labels = sorted(labels)
        except TypeError:
            pass
    else:
        labels = _safe_sorted(labels)
    keys = [_exact(v) for v in labels]
    return (Index(labels, dtype="object", name=_common_name([a, b])),
            [ka.get(k) for k in keys], [kb.get(k) for k in keys])


def _date_us(v):
    return as_us(v) if is_time(v) else as_us(datetime(v.year, v.month, v.day))


def _target_us(target):
    """The times a DatetimeIndex looks target's labels (an Index or a list)
    up by (None for a label that can't match), as pandas 3.1's get_indexer
    converts them."""
    if isinstance(target, DatetimeIndex):
        return _times(target)
    labels = target if isinstance(target, list) else target.tolist()
    real = [v for v in labels if not is_missing(v)]
    # (times and dates, or only missing labels with a NaT among them: times)
    if (real and all(is_time(v) or isinstance(v, date) for v in real)) or (not real and NaT in labels):
        return [NAT_INT if is_missing(v) else _date_us(v) for v in labels]
    if real and all(isinstance(v, str) for v in real):
        from ._pd_datetime import to_us, _parse
        try:
            return [to_us(None if is_missing(v) else _parse(v)) for v in labels]
        except ValueError:
            # (a string that isn't a time: then none is converted, and no string matches a time)
            pass
    # (a mix: a time matches its time and NaT a NaT, nothing else (not None or NaN) matches)
    return [NAT_INT if v is NaT else as_us(v) if is_time(v) else None for v in labels]


def _bound_us(label, side):
    """A slice bound's time on a DatetimeIndex: a string's period's first
    (side 'left') or last microsecond, a time's, a date's midnight, NaT's
    NAT_INT; another label is pandas' TypeError."""
    from ._pd_datetime import string_bounds
    if isinstance(label, str):
        try:
            b = string_bounds(label)
        except ValueError:
            b = False
        if b is None:
            # (pandas 3.1 reads 'NaT' as a period and fails so)
            raise AttributeError("'NaTType' object has no attribute 'start_time'")
        if b is not False:
            return b[0] if side == "left" else b[1]
    elif label is NaT:
        return NAT_INT
    elif is_time(label) or isinstance(label, date):
        return _date_us(label)
    raise TypeError("cannot do slice indexing on DatetimeIndex with these indexers [%s] of type %s"
                    % (label, type(label).__name__))


def _key(v, typed=False):
    # (NaN labels compare equal to each other in lookups, as pandas'; in an object index (typed), None, NaN and NaT
    # are distinct labels, as in pandas' object hashtable)
    if is_missing(v):
        return ("NaN", float if isinstance(v, float) else type(v)) if typed else ("NaN",)
    return tuple_key(v)


class _Key(object):
    # (a lookup key of Sagebrush's own: no label equals it, so no label (a tuple ("NaN",) either) collides with it)
    __slots__ = ("_pd_name",)

    def __init__(self, name):
        self._pd_name = name

    def __repr__(self):
        return "<%s>" % self._pd_name


_NONE, _NAN, _NAT, _CNAN, _ID, _NA = (_Key(k) for k in ("None", "NaN", "NaT", "complex NaN", "itself", "missing"))


def label_key(v):
    """The key pandas' object hash table finds the label v by: None only
    None, a Python float NaN any Python float NaN, NaT only NaT, a complex
    NaN one with the same parts (NaN alike); any other NaN (numpy's
    float64, float32, a Decimal NaN) only itself; other labels by == (1,
    1.0 and True alike).  A numeric index's labels are Python floats."""
    if v is None:
        return _NONE
    if v is NaT:
        return _NAT
    if isinstance(v, (float, np.floating)):
        if v == v:
            return v
        return _NAN if type(v) is float else (_ID, id(v))
    if isinstance(v, (complex, np.complexfloating)):
        if v == v:
            return v
        re, im = float(v.real), float(v.imag)
        return (_CNAN, _NAN if re != re else re, _NAN if im != im else im)
    if is_missing(v):
        return (_ID, id(v))
    try:
        hash(v)
    except TypeError:
        return (_ID, id(v))
    return tuple_key(v)


def unique_labels(index):
    """pandas' is_unique: no two labels with one key (label_key)."""
    seen = set()
    for v in index.tolist():
        k = label_key(v)
        if k in seen:
            return False
        seen.add(k)
    return True


def _float_nan(v):
    return isinstance(v, (float, np.floating)) and v != v


def _complex_nan(v):
    return isinstance(v, (complex, np.complexfloating)) and v != v


def _na_equal(x, y):
    # (two missing labels of object indexes, equal as pandas' x.equals(y) has them: None, a float NaN of any width and
    # (None to the left alone) a complex NaN alike; a complex NaN any complex NaN; NaT, a Decimal NaN only one of their
    # own)
    if x is None:
        return y is None or _float_nan(y) or _complex_nan(y)
    if _float_nan(x):
        return y is None or _float_nan(y)
    if _complex_nan(x):
        return _complex_nan(y)
    if x is NaT:
        return y is NaT
    return type(x) is type(y)


def _nat_like(v):
    # (a missing label pandas reads as NaT where it reads an object index as times: None, a float or complex NaN,
    # NaT; never a Decimal NaN)
    return v is None or v is NaT or _float_nan(v) or _complex_nan(v)


def _object_times(labels):
    """An object index's labels as times, as pandas' equals reads them
    against a DatetimeIndex (times, not dates nor strings, missing ones
    as _nat_like, at least one time), or None."""
    if not any(is_time(v) for v in labels):
        return None
    if not all(is_time(v) or _nat_like(v) for v in labels):
        return None
    return [NaT if _nat_like(v) else Timestamp(v) for v in labels]


# (the strings pandas reads as NaT: tslibs' nat_strings, and the empty string)
NAT_STRINGS = frozenset(['', 'NaT', 'nat', 'NAT', 'nan', 'NaN', 'NAN'])


def inferred_index(labels):
    """Index(labels) of a list as pandas 3.1 infers it, also where
    Sagebrush's Index doesn't yet: labels all None, float NaN or NaT, a
    NaT among them, a DatetimeIndex of NaTs (a Decimal or complex NaN
    among them leaves it of objects)."""
    if labels and all(v is None or v is NaT or _float_nan(v) for v in labels) and any(v is NaT for v in labels):
        return DatetimeIndex(Column(DT, np.full(len(labels), NAT_INT, dtype=np.int64)))
    return Index(labels)


def as_times(labels):
    """An object (or str) index's labels as pandas' DatetimeIndex.get_indexer
    converts them, or None where it compares them as objects: every label
    not missing (None, a float or complex NaN) a string that parses (all
    of them), or every one a time or a date (NaT one), and at least one;
    the missing labels NaT."""
    rest = [v for v in labels if not (v is None or _float_nan(v) or _complex_nan(v))]
    if not rest:
        return None
    if all(isinstance(v, str) for v in rest):
        out = []
        for v in labels:
            if isinstance(v, str):
                if v in NAT_STRINGS:
                    out.append(NaT)
                    continue
                try:
                    t = Timestamp(v)
                except Exception:
                    return None
                if t is NaT:
                    # (a string Sagebrush reads as NaT that pandas doesn't parse, ' ' or ' NaT ': none converted)
                    return None
                out.append(t)
            else:
                out.append(NaT)
        return out
    if all(v is NaT or isinstance(v, (Timestamp, _dt.date)) for v in rest):
        try:
            return [Timestamp(v) if isinstance(v, (Timestamp, _dt.date)) else NaT for v in labels]
        except Exception:
            return None
    return None


def same_labels(a, b):
    """Whether index a equals index b as pandas' a.equals(b) has them:
    the labels pairwise equal, missing ones as _na_equal (where one is a
    DatetimeIndex and the other an object index of times, every missing
    label NaT; a float index equals a DatetimeIndex of NaTs alone, not
    the other way)."""
    if len(a) != len(b):
        return False
    da, db = a._pd_column().dtype, b._pd_column().dtype
    have, want = a.tolist(), b.tolist()
    if da is DT or db is DT:
        if da is DT and db is DT:
            return all(x is y if x is NaT or y is NaT else x == y for x, y in zip(have, want))
        if da in ("float64", "float32") and db is DT:
            return all(_float_nan(x) for x in have) and all(y is NaT for y in want)
        if (db if da is DT else da) != "object":
            return False
        other = _object_times(want if da is DT else have)
        if other is None:
            return False
        times = have if da is DT else want
        return all(x is y if x is NaT or y is NaT else x == y for x, y in zip(times, other))
    for x, y in zip(have, want):
        mx, my = is_missing(x), is_missing(y)
        if mx != my:
            return False
        if mx:
            if not _na_equal(x, y):
                return False
        elif isinstance(x, str) != isinstance(y, str) or not x == y:
            return False
    return True


def _boolish(index, labels):
    # (an index pandas reads as bools: of dtype bool, or of objects all bools)
    d = index._pd_column().dtype
    return d == "bool" or d == "object" and len(labels) > 0 and all(isinstance(v, (bool, np.bool_)) for v in labels)


def bools_apart(index, labels, objects=True):
    """Whether a list of labels is all bools on a numeric index, or all
    numbers on one of bools: pandas finds none of them then (1 and True are
    one label only where objects are compared). objects: an object index
    whose labels are all bools is one of bools."""
    if not len(labels):
        return False
    if all(isinstance(v, (bool, np.bool_)) for v in labels):
        d = index._pd_column().dtype
        return d in INTS or d in FLOATS
    if not all(isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, bool) for v in labels):
        return False
    return index._pd_column().dtype == "bool" or objects and _boolish(index, index.tolist())


def _bools_apart(src, labels, out):
    # (get_indexer's positions out, a bool label finding only a bool and another label only another where one index
    # is of a numeric dtype and the other read as bools (_boolish); elsewhere True finds 1, as == has it)
    have, want = src.tolist(), labels.tolist()
    ds, dl = src._pd_column().dtype, labels._pd_column().dtype
    if (ds in INTS or ds in FLOATS) and _boolish(labels, want) or (dl in INTS or dl in FLOATS) and _boolish(src, have):
        for i, p in enumerate(out):
            if p >= 0 and isinstance(have[p], (bool, np.bool_)) != isinstance(want[i], (bool, np.bool_)):
                out[i] = -1
    return out


def get_indexer(src, labels):
    """The position in src (an index with unique labels) of each of
    labels, -1 where it lacks one, as pandas' src.get_indexer(labels)
    (positions_of), bools and numbers apart as _bools_apart has them."""
    return _bools_apart(src, labels, positions_of(src, labels))


def reindexer(src, labels):
    """The positions in src of labels as pandas' reindex takes them (for
    .loc's and the constructors' alignment): None where src equals labels
    (same_labels: the values as they are), else get_indexer's; its
    ValueError where src repeats a label (unique_labels)."""
    if same_labels(src, labels):
        return None
    if not unique_labels(src):
        raise ValueError("cannot reindex on an axis with duplicate labels")
    return get_indexer(src, labels)


def join_positions(labels, src):
    """For each of labels (the Series' index), the positions in src (the
    value's) it finds as pandas' left join of the two finds them (the
    alignment of s[mask] = Series): with both unique, by label_key alone
    (a DatetimeIndex's times compared as objects, a string never one);
    else every missing label alike, and a label repeated in src finds
    each."""
    have, want = src.tolist(), labels.tolist()
    merged = not (unique_labels(labels) and unique_labels(src))
    m = {}
    for i, v in enumerate(have):
        k = _NA if merged and is_missing(v) else label_key(v)
        m.setdefault(k, []).append(i)
    return [m.get(_NA if merged and is_missing(w) else label_key(w), []) for w in want]


def all_tuples(index):
    """Whether the index's labels are all tuples (pandas joins such an
    index as a MultiIndex)."""
    labels = index.tolist()
    return len(labels) > 0 and all(isinstance(v, tuple) for v in labels)


def positions_of(src, labels):
    """The positions in src of each of labels as pandas' get_indexer finds
    them: by label_key, except that a DatetimeIndex reads an object or str
    index of labels as times where pandas converts them (as_times); -1
    where src lacks the label, a list where it repeats it (no ValueError:
    for the callers that check that themselves)."""
    if isinstance(labels, DatetimeIndex) and not isinstance(src, DatetimeIndex):
        # (an object index of dates looked up by a DatetimeIndex is read as times, as pandas 3.1's reindex reads it:
        # Index._pd_indexer's rule)
        times = as_join_times(src, dates_only=True)
        if times is not None:
            src = times
    have, want = src.tolist(), labels.tolist()
    if src._pd_column().dtype is DT and (labels._pd_column().dtype == "object" or labels._pd_column().dtype is STR):
        want = as_times(want) or want
    m = {}
    for i, v in enumerate(have):
        m.setdefault(label_key(v), []).append(i)
    out = []
    for w in want:
        ps = m.get(label_key(w))
        out.append(-1 if ps is None else ps[0] if len(ps) == 1 else ps)
    return out


class RangeIndex(Index):
    """range(start, stop, step) as an index, never materialized."""

    __slots__ = ("_pd_start", "_pd_stop", "_pd_step")

    def __init__(self, start=None, stop=None, step=None, dtype=None, copy=False, name=None):
        if stop is None:
            start, stop = 0, (0 if start is None else start)
        if start is None:
            start = 0
        if step is None:
            step = 1
        if step == 0:
            raise ValueError("Step must not be zero")
        self._pd_start, self._pd_stop, self._pd_step = int(start), int(stop), int(step)
        self._pd_col = None
        self._pd_name = name
        self._pd_map = None
        self._pd_budget = None

    @property
    def start(self):
        return self._pd_start

    @property
    def stop(self):
        return self._pd_stop

    @property
    def step(self):
        return self._pd_step

    def __len__(self):
        return len(range(self._pd_start, self._pd_stop, self._pd_step))

    def _pd_column(self):
        if self._pd_col is None:
            self._pd_col = column_from(list(range(self._pd_start, self._pd_stop, self._pd_step)), "int64")
        return self._pd_col

    def _pd_positions(self, label):
        r = range(self._pd_start, self._pd_stop, self._pd_step)
        # (an integer, a numpy one too, or an integral float finds its
        # label, as pandas' RangeIndex.get_loc: never a bool; looked up as
        # a Python int)
        if isinstance(label, (bool, np.bool_)):
            raise KeyError(label)
        if isinstance(label, (int, np.integer)):
            key = int(label)
        elif isinstance(label, (float, np.floating)) and math.isfinite(label) and float(label).is_integer():
            key = int(label)
        else:
            raise KeyError(label)
        try:
            return r.index(key)
        except ValueError:
            raise KeyError(label) from None

    _pd_scalar_positions = _pd_positions

    def __getitem__(self, i):
        # (a label of the range is Python's int)
        if isinstance(i, int) and not isinstance(i, (bool, np.bool_)) and -len(self) <= i < len(self):
            return range(self._pd_start, self._pd_stop, self._pd_step)[i]
        return Index.__getitem__(self, i)

    @property
    def is_unique(self):
        return True

    def _pd_take(self, positions):
        # (a RangeIndex stays one where the labels taken are evenly spaced,
        # as pandas 3's)
        r = range(self._pd_start, self._pd_stop, self._pd_step)
        labels = [r[p] for p in positions]
        if not labels:
            return RangeIndex(0, 0, name=self._pd_name)
        if len(labels) == 1:
            return RangeIndex(labels[0], labels[0] + self._pd_step, self._pd_step, name=self._pd_name)
        step = labels[1] - labels[0]
        if step != 0 and all(labels[i + 1] - labels[i] == step for i in range(len(labels) - 1)):
            return RangeIndex(labels[0], labels[-1] + step, step, name=self._pd_name)
        return Index(column_from(labels, "int64"), name=self._pd_name)

    def copy(self, name=None):
        return RangeIndex(self._pd_start, self._pd_stop, self._pd_step, name=self._pd_name if name is None else name)

    def tolist(self):
        return list(range(self._pd_start, self._pd_stop, self._pd_step))


# (the classes defined here, by identity, and their names: a miss on one of them says it is not in Sagebrush yet)
_OWN_CLASSES = {Index: "Index", DatetimeIndex: "DatetimeIndex", RangeIndex: "RangeIndex"}
_OWN_HINTS = {t: hint("pandas." + n) for t, n in _OWN_CLASSES.items()}


def default_index(n):
    return RangeIndex(0, n)


def _is_number(label):
    return isinstance(label, (int, float, np.integer, np.floating)) and not isinstance(label, (bool, np.bool_))


def appended(index, label, how):
    """index with label appended, as pandas 3.1 enlarges an axis (the name
    kept). how "insert" is its Index.insert (a Series' new label, a frame's
    new column, a frame's new row by .loc[label, columns] or with no
    columns): a RangeIndex stays one when label is its next value (an
    integral float too: its stop grows by the step), or when it is empty and
    label an int; an integer index casts an integral float label to int; a
    non-empty object index stays object. "concat" is a frame's new row,
    concatenated as pandas appends one: the values' dtype inferred (an
    object index of ints becomes int64), and a RangeIndex's result a
    RangeIndex wherever its ints are equally spaced. "new" is a frame of no
    rows: Index([label])."""
    name = index.name
    if how == "new":
        return Index([label], name=name)
    vals = index.tolist()
    if how == "insert" and isinstance(index, DatetimeIndex) and isinstance(label, str) and (label == "" or label.strip()):
        # (a date string on a DatetimeIndex is a Timestamp label, the index still datetime64; "concat" keeps the string)
        try:
            t = Timestamp(label)
            return Index(column_from(vals + [t], DT), name=name)
        except (TypeError, ValueError):
            pass
    if how == "insert":
        if isinstance(index, RangeIndex) and _is_number(label):
            n, step = len(index), index._pd_step
            if not n and isinstance(label, (int, np.integer)):
                return RangeIndex(int(label), int(label) + step, step, name=name)
            if n and label == index._pd_start + n * step:
                return RangeIndex(index._pd_start, index._pd_stop + step, step, name=name)
        d = "int64" if isinstance(index, RangeIndex) else index._pd_column().dtype if len(index) else None
        if isinstance(d, str) and d.startswith(("int", "uint")) and isinstance(label, (float, np.floating)) and \
                math.isfinite(label) and float(label).is_integer():
            label = int(label)
        return Index(vals + [label], dtype="object" if d == "object" else None, name=name)
    res = Index(vals + [label], name=name)
    if isinstance(index, RangeIndex) and res._pd_column().dtype == "int64":
        v = res.tolist()
        if len(v) == 1:
            return RangeIndex(v[0], v[0] + index._pd_step, index._pd_step, name=name)
        diff = v[1] - v[0]
        if diff and all(v[i + 1] - v[i] == diff for i in range(len(v) - 1)):
            return RangeIndex(v[0], v[-1] + diff, diff, name=name)
    return res


def ensure_index(data, n=None):
    if data is None:
        return default_index(n or 0)
    if isinstance(data, Index):
        return data.copy()
    return Index(data)
