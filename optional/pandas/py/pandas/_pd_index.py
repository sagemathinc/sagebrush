"""Index and RangeIndex for Sagebrush's pandas (plan-pandas m1 r1 §2.4,
r7).

- RangeIndex(start, stop, step) keeps three integers and is never
  materialized, except where positions are needed (a take, a repr).
- Index holds its labels in a column (_pd_column), and a lazy dict from
  label to positions, built at the first label lookup and dropped on any
  change: a unique label maps to an int, a repeated one to a list.  (The
  read_csv budget charges it when built, r7 §E 1a.)
"""

import math

import numpy as np

from ._pd_errors import unsupported_name, NotInSagebrushYet, context, hint
from ._pd_column import Column, column_from
from ._pd_dtypes import is_missing, infer
from ._pd_datetime import DT, NAT_INT, as_us, is_time, Timestamp, NaT

__all__ = ["Index", "RangeIndex", "DatetimeIndex", "default_index", "ensure_index"]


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
        if isinstance(i, int):
            n = len(self)
            if i < -n or i >= n:
                raise IndexError("index %d is out of bounds for axis 0 with size %d" % (i, n))
            return self._pd_column().value(i % n if i < 0 else i)
        raise NotImplementedError("pandas: Index[%s] is not in Sagebrush's pandas 0.x subset" % type(i).__name__)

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
            try:
                for i in range(len(vals)):
                    v = vals[i] if is_list else (from_key(vals[i].item()) if times else vals[i].item())
                    key = _key(v)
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
        hit = self._pd_map.get(_key(label))
        if hit is None:
            raise KeyError(label)
        return hit

    def get_loc(self, key):
        p = self._pd_positions(key)
        if isinstance(p, list):
            raise NotImplementedError("pandas: Index.get_loc of a repeated label is not in Sagebrush's pandas 0.x subset")
        return p

    def __contains__(self, key):
        try:
            self._pd_positions(key)
            return True
        except (KeyError, TypeError):
            return False

    @property
    def is_unique(self):
        return len(set(_key(v) for v in self.tolist())) == len(self)

    def _pd_take(self, positions):
        return Index(self._pd_column().take(positions), name=self._pd_name)

    def copy(self, name=None):
        return Index(self._pd_column().copy(), name=self._pd_name if name is None else name)

    def equals(self, other):
        return isinstance(other, Index) and self.tolist() == other.tolist()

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

    __hash__ = None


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
        return Index(Column(STR, [float("nan") if t is NaT else t.strftime(date_format) for t in self.tolist()]), name=self._pd_name)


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


def _key(v):
    # (NaN labels compare equal to each other in lookups, as pandas')
    if is_missing(v):
        return ("NaN",)
    return v


def _miss_kind(v, equals=False, obj=False):
    # (a missing label's kind, as pandas' indexer tells them apart: None, a float NaN, NaT, a complex NaN; any
    # other NaN (a Decimal or a float32 one, or, in an object index (obj), a numpy float64 one) only itself, or, as
    # pandas' equals compares them, one of its type. A float or str index's NaNs are all float NaNs)
    if v is None:
        return "None"
    if v is NaT:
        return "NaT"
    if type(v) is float or isinstance(v, np.float64) and (equals or not obj):
        return "nan"
    if isinstance(v, (complex, np.complexfloating)):
        return "complex"
    return type(v) if equals else (type(v), id(v))


def _times(labels):
    # (an object index pandas reads as times: its labels, missing ones apart, all times, and at least one)
    return any(not is_missing(v) for v in labels) and \
        all(is_missing(v) or (is_time(v) and not isinstance(v, str)) for v in labels)


def _alike(have, want, src, labels):
    """Whether src (the value's index, its labels have) and labels (want)
    are equal as pandas' Index.equals compares them before a reindex: the
    same labels in order, None alike with a float or complex NaN, NaT alike with any
    missing label of an object index of times, and a float index's NaNs
    alike with a DatetimeIndex's NaTs."""
    if len(have) != len(want):
        return False
    sd, ld = src._pd_column().dtype, labels._pd_column().dtype
    if sd == ld and have == want:
        return True
    times = False
    if sd is DT or ld is DT:
        if sd in ("float64", "float32") and ld is DT:
            # (pandas' float index equals a DatetimeIndex of NaTs alone)
            return all(is_missing(v) for v in have) and all(v is NaT for v in want)
        other = labels if sd is DT else src
        od = other._pd_column().dtype
        times = od is DT or (od == "object" and _times(other.tolist()))
    for h, w in zip(have, want):
        mh, mw = is_missing(h), is_missing(w)
        if mh != mw:
            return False
        if mh:
            kh, kw = _miss_kind(h, True), _miss_kind(w, True)
            # (None alike with a float or complex NaN, never a float NaN with a complex one)
            if not (kh == kw or times or "None" in (kh, kw) and (kh in ("nan", "complex") or kw in ("nan", "complex"))):
                return False
        elif isinstance(h, str) != isinstance(w, str) or not h == w:
            # (a str never equal to a time; True equal to 1, as pandas' equals)
            return False
    return True


def same_labels(src, labels):
    """Whether src and labels (two indexes) are equal as pandas' equals
    has them before a reindex (_alike)."""
    return _alike(src.tolist(), labels.tolist(), src, labels)


def indexer(src, labels):
    """The positions in src of each of labels (an Index), as pandas'
    reindex finds them (its get_indexer): an int, a list where src repeats
    the label, -1 where src lacks it.  A missing label matches only one of
    its own kind (None, a float NaN, NaT; a float or str index's missing
    labels are NaN, a DatetimeIndex's NaT), except where the two indexes are
    equal as pandas' equals has it (positions in order), and where labels is
    an object index of times looked up in a DatetimeIndex (its missing
    labels NaT there); a str label never finds a time in a DatetimeIndex."""
    have = src.tolist()
    want = labels.tolist()
    if _alike(have, want, src, labels):
        return list(range(len(want)))
    sdt = src._pd_column().dtype is DT
    as_times = sdt and labels._pd_column().dtype == "object" and _times(want)
    sobj = src._pd_column().dtype == "object"
    lobj = labels._pd_column().dtype == "object"
    missing = None
    out = []
    for lab in want:
        if is_missing(lab):
            if missing is None:
                missing = {}
                for i, v in enumerate(have):
                    if is_missing(v):
                        missing.setdefault(_miss_kind(v, obj=sobj), []).append(i)
            ps = missing.get("NaT" if as_times else _miss_kind(lab, obj=lobj), ())
            out.append(-1 if not ps else ps[0] if len(ps) == 1 else list(ps))
            continue
        if sdt and isinstance(lab, str):
            out.append(-1)
            continue
        try:
            p = src._pd_positions(lab)
        except KeyError:
            p = -1
        out.append(p)
    return out


def unique_labels(index):
    """Whether the index's labels are unique as pandas' reindex reads them
    (missing labels of different kinds apart)."""
    seen = set()
    obj = index._pd_column().dtype == "object"
    for v in index.tolist():
        k = ("NaN", _miss_kind(v, obj=obj)) if is_missing(v) else v
        if k in seen:
            return False
        seen.add(k)
    return True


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
            return RangeIndex(labels[0], labels[0] + 1, name=self._pd_name)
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
