"""Index and RangeIndex for Sagebrush's pandas (plan-pandas m1 r1 §2.4,
r7).

- RangeIndex(start, stop, step) keeps three integers and is never
  materialized, except where positions are needed (a take, a repr).
- Index holds its labels in a column (_pd_column), and a lazy dict from
  label to positions, built at the first label lookup and dropped on any
  change: a unique label maps to an int, a repeated one to a list.  (The
  read_csv budget charges it when built, r7 §E 1a.)
"""

import bisect
import re

from ._pd_errors import unsupported_name
from ._pd_column import Column, column_from
from ._pd_dtypes import is_missing, infer
from ._pd_datetime import DT, NAT_INT, as_us, is_time, Timestamp, NaT, resolution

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
            if col.dtype is DT and dtype is not None and not _is_dt_dtype(dtype):
                # (times as another dtype: object keeps their Timestamps, as pandas' Index(dti, dtype=object))
                from ._pd_column import astype_column
                col = astype_column(col, dtype)
        elif isinstance(data, Column):
            col = data.copy()
        else:
            col = column_from([] if data is None else data, dtype, strict=True)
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
            return _repeated_loc(p, len(self), self._pd_increasing())
        return p

    def _pd_increasing(self):
        # (pandas' is_monotonic_increasing, for a repeated label's get_loc: None where this subset doesn't say)
        from ._pd_dtypes import STR
        col = self._pd_column()
        if not (col.dtype is STR or col.dtype in ("int64", "float64")):
            return None
        vals = self.tolist()
        if any(is_missing(v) for v in vals):
            return False
        return all(vals[i] <= vals[i + 1] for i in range(len(vals) - 1))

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
        raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name))

    __str__ = __repr__

    def __setitem__(self, key, value):
        raise TypeError("Index does not support mutable operations")

    __hash__ = None


def _is_dt_dtype(dtype):
    return dtype is DT or (isinstance(dtype, str) and dtype in ("datetime64[us]", "M8[us]", "<M8[us]"))


_DT_DTYPE = re.compile(r"(?:datetime64|<?M8)\[(s|ms|us|ns)(, .+)?\]")


def _check_dti_dtype(dtype):
    # (DatetimeIndex(dtype=): datetime64[us] here; another unit, or a timezone, is outside the subset; anything
    # else is pandas' ValueError)
    if dtype is None or _is_dt_dtype(dtype):
        return
    if isinstance(dtype, str):
        if dtype in ("datetime64", "M8", "<M8"):
            raise ValueError("Passing in 'datetime64' dtype with no precision is not allowed. Please pass in 'datetime64[ns]' instead.")
        m = _DT_DTYPE.fullmatch(dtype)
        if m:
            if m.group(2):
                raise NotImplementedError("pandas: a DatetimeIndex with a timezone (dtype=%r) is not in Sagebrush's pandas 0.x subset" % (dtype,))
            raise NotImplementedError("pandas: a DatetimeIndex of dtype=%r (only datetime64[us]) is not in Sagebrush's pandas 0.x subset" % (dtype,))
    from ._pd_dtypes import resolve_dtype
    try:
        name = str(resolve_dtype(dtype))
    except NotImplementedError:
        if not isinstance(dtype, str):
            raise
        name = dtype
    raise ValueError("Unexpected value for 'dtype': '%s'. Must be 'datetime64[s]', 'datetime64[ms]', 'datetime64[us]', "
                     "'datetime64[ns]' or DatetimeTZDtype'." % name)


def _is_times(data, dtype):
    if dtype is not None and not _is_dt_dtype(dtype):
        # (another dtype asked for: not an index of times, whatever the data)
        return False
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
        _check_dti_dtype(dtype)
        if data is None:
            raise TypeError("DatetimeIndex(...) must be called with a collection of some kind, None was passed")
        from ._pd_series import Series
        if isinstance(data, Series) or (isinstance(data, Index) and data._pd_column().dtype is not DT):
            # (a Series, or an Index of other values: converted as a list's, its name kept)
            if name is None:
                name = data.name
            data = data._pd_col.copy() if isinstance(data, Series) and data._pd_col.dtype is DT else data.tolist()
        if not isinstance(data, (Index, Column)):
            # (each string read alone, as pandas' DatetimeIndex does: no format inferred from the first)
            from ._pd_datetime import index_column
            data = index_column(list(data), dtype is not None)
        Index.__init__(self, data, None, copy, name)
        if self._pd_col.dtype is not DT:
            raise TypeError("DatetimeIndex needs times, got %s" % (self._pd_col.dtype,))

    def _pd_positions(self, label):
        # (an exact label: a time, a string read as one, or a missing value (None, NaN, NaT), which finds NaT)
        try:
            us = NAT_INT if is_missing(label) else _label_us(label)
            return Index._pd_positions(self, from_key(us))
        except (TypeError, ValueError, KeyError):
            # (the label as given, as pandas' KeyError has it)
            raise KeyError(label) from None

    def _pd_loc(self, label, raw=False):
        """The positions of one label for [], .loc and `in`, as pandas'
        get_loc: a string coarser than the index's resolution (a year, a month,
        a day of an index with times of day...) is every label in that period,
        a list even when it holds one or none (raw: a range on a monotonic
        index, as pandas' slice); anything else is exact."""
        if isinstance(label, str):
            try:
                got = _label_period(label)
            except ValueError:
                raise KeyError(label) from None
            if got is not None and got[0] is not NaT:
                t1, t2 = _period_bounds(got[0], got[1])
                if _RESO_RANK[got[1]] > _RESO_RANK[resolution(self._pd_col._pd_values.tolist())]:
                    got = self._pd_partial(label, t1, t2)
                    return got if raw else list(got)
                # (else exactly the time it names)
                try:
                    return Index._pd_positions(self, from_key(t1))
                except (TypeError, ValueError, KeyError, NotImplementedError):
                    raise KeyError(label) from None
        return self._pd_positions(label)

    def _pd_partial(self, label, t1, t2):
        # (pandas' _partial_date_slice: on a monotonic index the labels between the bounds, a KeyError when the
        # whole period lies before or after all of them; otherwise every label within the bounds)
        vals = self._pd_col._pd_values.tolist()
        inc, dec = _monotonic(vals)
        n = len(vals)
        if inc:
            if n and ((t1 < vals[0] and t2 < vals[0]) or (t1 > vals[-1] and t2 > vals[-1])):
                raise KeyError(label)
            return range(bisect.bisect_left(vals, t1), bisect.bisect_right(vals, t2))
        if dec:
            if n and ((t1 > vals[0] and t2 > vals[0]) or (t1 < vals[-1] and t2 < vals[-1])):
                raise KeyError(label)
            up = vals[::-1]
            return range(n - bisect.bisect_right(up, t2), n - bisect.bisect_left(up, t1))
        return [i for i, v in enumerate(vals) if v != NAT_INT and t1 <= v <= t2]

    def _pd_slice_positions(self, key):
        """The positions of a label slice, as pandas' DatetimeIndex.slice_indexer:
        a string end is its period's start (the slice's start) or its end (the
        slice's stop).  With only strings and None on an index that isn't
        monotonic increasing, the labels between those bounds, each given bound
        having to be a label; otherwise each end found as a label or, missing,
        by sorted position on a monotonic index."""
        start, stop = key.start, key.stop
        vals = self._pd_col._pd_values.tolist()
        inc, dec = _monotonic(vals)
        if (start is None or isinstance(start, str)) and (stop is None or isinstance(stop, str)) and not inc:
            mask = [True] * len(vals)
            in_index = True
            if start is not None:
                lo = self._pd_cast_bound(start, "left")
                mask = [m and v != NAT_INT and lo <= v for m, v in zip(mask, vals)]
                in_index = in_index and lo in vals
            if stop is not None:
                hi = self._pd_cast_bound(stop, "right")
                mask = [m and v != NAT_INT and v <= hi for m, v in zip(mask, vals)]
                in_index = in_index and hi in vals
            if not in_index:
                raise KeyError("Value based partial slicing on non-monotonic DatetimeIndexes with non-existing keys is not allowed.")
            return [i for i, m in enumerate(mask) if m]
        a = 0 if start is None else self._pd_slice_bound(start, "left", vals, inc, dec)
        b = len(vals) if stop is None else self._pd_slice_bound(stop, "right", vals, inc, dec)
        return list(range(a, max(a, b)))

    def _pd_slice_bound(self, label, side, vals, inc, dec):
        # (pandas' get_slice_bound: a time as any index's label; a string as its period's bound, found among the
        # labels (repeated ones must be adjacent) or, missing, by sorted position on a monotonic index)
        from . import _pd_indexing as X
        if not isinstance(label, str):
            return X.slice_bound(self, label, side)
        us = self._pd_cast_bound(label, side)
        hits = [i for i, v in enumerate(vals) if v == us]
        if hits:
            if hits != list(range(hits[0], hits[-1] + 1)):
                raise KeyError("Cannot get %s slice bound for non-unique label: %r" % (side, label))
            return hits[0] if side == "left" else hits[-1] + 1
        if inc:
            return bisect.bisect_left(vals, us) if side == "left" else bisect.bisect_right(vals, us)
        if dec:
            up = vals[::-1]
            return len(vals) - (bisect.bisect_right(up, us) if side == "left" else bisect.bisect_left(up, us))
        raise KeyError("Cannot get %s slice bound for non-monotonic index with a missing label %r. "
                       "Either sort the index or specify an existing label." % (side, label))

    def _pd_cast_bound(self, label, side):
        # (a string slice end: its period's first microsecond (left) or last (right), as an int)
        try:
            got = _label_period(label)
            if got is None:
                return _label_us(label)
        except ValueError:
            raise TypeError("cannot do slice indexing on DatetimeIndex with these indexers [%s] of type str" % (label,)) from None
        if got[0] is NaT:
            return NAT_INT
        t1, t2 = _period_bounds(*got)
        return t1 if side == "left" else t2

    def get_loc(self, key):
        import numpy as np
        p = self._pd_loc(key, raw=True)
        if isinstance(p, range):
            # (a partial label on a monotonic index: pandas' slice; otherwise the positions, as its array)
            return slice(np.int64(p.start), np.int64(p.stop), None)
        if isinstance(p, list) and isinstance(key, str) and self._pd_partial_label(key):
            return np.array(p, dtype=np.int64)
        if isinstance(p, list):
            return _repeated_loc(p, len(self), self._pd_increasing())
        return p

    def _pd_increasing(self):
        return _monotonic(self._pd_col._pd_values.tolist())[0]

    def _pd_partial_label(self, label):
        # (whether a string label is coarser than the index's resolution: a period, not one time)
        try:
            got = _label_period(label)
        except ValueError:
            return False
        return got is not None and got[0] is not NaT and _RESO_RANK[got[1]] > _RESO_RANK[resolution(self._pd_col._pd_values.tolist())]

    def __contains__(self, key):
        try:
            self._pd_loc(key)
            return True
        except (KeyError, TypeError, ValueError):
            return False

    def _pd_field(self, f):
        import numpy as np
        from ._pd_datetime import FIELDS
        ts = self.tolist()
        if any(t is NaT for t in ts):
            # (with NaT, pandas' float64 index: NaN for a missing time)
            return Index(Column("float64", np.array([float("nan") if t is NaT else float(FIELDS[f](t)) for t in ts], dtype=np.float64)), name=self._pd_name)
        vals = [FIELDS[f](t) for t in ts]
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


# (pandas' Resolution order, finest first: a partial label is one coarser than the index's resolution)
_RESO_RANK = {"us": 1, "ms": 2, "second": 3, "minute": 4, "hour": 5, "day": 6, "month": 7, "year": 9}

# (the label forms pandas reads with their resolution, as parse_datetime_string_with_reso gives it: ISO dates
# and times cut at any field, YYYY/MM[/DD], M/D/YYYY and YYYYMMDD)
_ISO = re.compile(r"(\d{4})(?:[-/](\d{1,2})(?:[-/](\d{1,2})(?:[Tt ](?:(\d{2})|(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,9}))?)?))?)?)?")
_MDY = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})(?: (\d{1,2}):(\d{2})(?::(\d{2}))?)?")
_COMPACT = re.compile(r"(\d{4})(\d{2})(\d{2})")


def _label_period(label):
    """A label string's time and resolution, (datetime, reso), as pandas
    reads it; (NaT, None) for NaT; None for a form read only as an exact time
    (then Timestamp() reads it); ValueError for a string that isn't a time."""
    t = label.strip()
    if t in ("NaT", "nat", "NAT"):
        return (NaT, None)
    if not t:
        raise ValueError(label)
    m = _ISO.fullmatch(t)
    if m:
        y, mo, d, h1, h, mi, sec, frac = m.groups()
        if "/" in t and (h1 or h):
            return None
        if mo is None:
            parts, reso = (int(y), 1, 1), "year"
        elif d is None:
            parts, reso = (int(y), int(mo), 1), "month"
        else:
            parts, reso = (int(y), int(mo), int(d)), "day"
        hms = [0, 0, 0, 0]
        if h1 is not None:
            hms[0], reso = int(h1), "hour"
        elif h is not None:
            hms[0], hms[1], reso = int(h), int(mi), "minute"
            if sec is not None:
                hms[2], reso = int(sec), "second"
            if frac is not None:
                if len(frac) > 6:
                    raise NotImplementedError("pandas: a nanosecond label (%r) is not in Sagebrush's pandas 0.x subset" % label[:60])
                hms[3], reso = int(frac.ljust(6, "0")), "ms" if len(frac) <= 3 else "us"
        return (_valid(label, parts, hms), reso)
    # (M/D/YYYY and YYYYMMDD naming no such date: left to Timestamp(), which reads other orders)
    m = _MDY.fullmatch(t)
    if m:
        mo, d, y, h, mi, sec = m.groups()
        reso = "day" if h is None else "minute" if sec is None else "second"
        if int(mo) > 12 and int(d) <= 12:
            # (D/M/YYYY when the first number can't be a month, as pandas' delimited-date reader)
            mo, d = d, mo
        try:
            return (_valid(label, (int(y), int(mo), int(d)), [int(h or 0), int(mi or 0), int(sec or 0), 0]), reso)
        except ValueError:
            return None
    m = _COMPACT.fullmatch(t)
    if m:
        try:
            return (_valid(label, tuple(int(x) for x in m.groups()), [0, 0, 0, 0]), "day")
        except ValueError:
            return None
    return None


def _valid(label, ymd, hms):
    import datetime as _dt
    try:
        return _dt.datetime(ymd[0], ymd[1], ymd[2], *hms)
    except ValueError:
        raise ValueError(label) from None


def _period_bounds(t, reso):
    """The first and last microsecond (ints since 1970) of the period of
    resolution reso that starts at the datetime t."""
    import datetime as _dt
    epoch = _dt.datetime(1970, 1, 1)

    def us_of(v):
        d = v - epoch
        return (d.days * 86400 + d.seconds) * 1000000 + d.microseconds
    start = us_of(t)
    if reso == "year":
        end = us_of(_dt.datetime(t.year + 1, 1, 1))
    elif reso == "month":
        end = us_of(_dt.datetime(t.year + (t.month == 12), t.month % 12 + 1, 1))
    else:
        end = start + {"day": 86400 * 10 ** 6, "hour": 3600 * 10 ** 6, "minute": 60 * 10 ** 6, "second": 10 ** 6, "ms": 1000, "us": 1}[reso]
    return start, end - 1


def _monotonic(vals):
    # (pandas' is_monotonic_increasing and _decreasing of a datetime index: never with NaT; one label or none is both)
    if NAT_INT in vals:
        return False, False
    inc = all(vals[i] <= vals[i + 1] for i in range(len(vals) - 1))
    dec = all(vals[i] >= vals[i + 1] for i in range(len(vals) - 1))
    return inc, dec


def _repeated_loc(positions, n, increasing):
    """get_loc of a label found at several positions, as pandas' index
    engine: on a monotonic increasing index the slice of them, else a bool
    mask."""
    import numpy as np
    if increasing is None:
        raise NotImplementedError("pandas: Index.get_loc of a repeated label is not in Sagebrush's pandas 0.x subset")
    if increasing:
        return slice(positions[0], positions[-1] + 1, None)
    mask = np.zeros(n, dtype=bool)
    for i in positions:
        mask[i] = True
    return mask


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
        if isinstance(label, bool) or not isinstance(label, int):
            raise KeyError(label)
        try:
            return r.index(label)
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


def default_index(n):
    return RangeIndex(0, n)


def ensure_index(data, n=None):
    if data is None:
        return default_index(n or 0)
    if isinstance(data, Index):
        return data.copy()
    return Index(data)
