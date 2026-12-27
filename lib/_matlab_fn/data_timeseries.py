"""timeseries, tscollection and tsdata.event, with their functions (lib/_matlab_fn/__init__.py: a file for each area).

The rules are those of the functions' documentation pages (MATLAB R2026b's reference, timeseries.html, tscollection.html,
tsdata.event.html and a page for each function).  Where a page leaves something open, the function refuses in words;
the few choices made here instead are said in catalog/matlab/timeseries.json ("differs").

A series holds its samples in D, a numpy array whose first axis is time and whose other axes are a sample's, reversed as
everywhere in MATLAB mode.  Times are doubles in the series' units, from its StartDate when it has one.  Times given as
dates are kept in seconds from the first one: the pages don't say which Units and StartDate MATLAB chooses, so those,
and Time itself, are refused for such a series (`dated`), while getabstime gives the dates.
"""
import math as _math
from fractions import Fraction

import numpy as np

import _matlab as _m
from _matlab import _err
from _matlab_fn import bi, bs, overload

_UNITS = {"weeks": Fraction(604800), "days": Fraction(86400), "hours": Fraction(3600), "minutes": Fraction(60),
          "seconds": Fraction(1), "milliseconds": Fraction(1, 10**3), "microseconds": Fraction(1, 10**6),
          "nanoseconds": Fraction(1, 10**9)}
_STATS = ("iqr", "max", "mean", "median", "min", "std", "sum", "var")
_EVENT_FIELDS = ["EventData", "Name", "Time", "Units", "StartDate"]


def _no(what):
    return _err(what + " is not supported in Sagebrush.")


# ------------------------------------------------------------------ arguments

def _char(v, what):
    if not _m._istext(v) or type(v) is _m.Str and v.s is None:
        raise _err("%s must be a character vector." % what)
    return _m._text(v)


def _names(v, what):
    """a character vector, or a cell array of them, as a list"""
    return [_char(x, what) for x in v.a] if type(v) is _m.Cell else [_char(v, what)]


def _units(v):
    u = _char(v, "Units")
    if u not in _UNITS:
        raise _err("Units must be one of %s." % ", ".join("'%s'" % k for k in _UNITS))
    return u


def _array(v, what):
    """a copy of a numeric or logical array, as it is stored"""
    if type(v) is _m.Sparse or type(v) is _m.Char or not _m._isnumlike(v):
        raise _err("%s must be a full numeric or logical array." % what)
    return np.array(_m._arr(v))


def _reals(v, what):
    """a real, finite numeric vector as doubles"""
    a = _array(v, what)
    if a.dtype.kind == "c":
        raise _err("%s must be real." % what)
    if a.size and (a.ndim > 2 or min(a.shape) != 1):
        raise _err("%s must be a scalar or a vector." % what)
    a = a.reshape(-1).astype(np.float64)
    if not np.all(np.isfinite(a)):
        raise _err("%s must be finite." % what)
    return a


def _real(v, what):
    a = _reals(v, what)
    if a.size != 1:
        raise _err("%s must be a scalar." % what)
    return float(a[0])


def _count(v, what):
    x = _real(v, what)
    if x < 1 or x != _math.floor(x):
        raise _err("%s must be a positive integer." % what)
    return int(x)


def _places(v, n):
    """positive integers up to n, from 0"""
    a = _reals(v, "The index")
    if _m.class_(v) == "logical" or np.any(a < 1) or np.any(a != np.floor(a)):
        raise _err("The index must hold positive integers.")
    if np.any(a > n):
        raise _err("The index must not be more than %d." % n, "MATLAB:badsubscript")
    return a.astype(np.int64) - 1


def _pairs(args, what):
    if len(args) % 2:
        raise _err("%s: every name needs a value." % what)
    out = {}
    for k in range(0, len(args), 2):
        n = _char(args[k], "An argument name").lower()
        if n in out:
            raise _err("%s: '%s' is given twice." % (what, _m._text(args[k])))
        out[n] = args[k + 1]
    return out


def _only(d, allowed, what):
    for k in d:
        if k not in allowed:
            raise _err("%s has no argument '%s' in Sagebrush." % (what, k))


def _flag(v, what):
    if type(v) is bool or type(v) is float and v in (0.0, 1.0):
        return bool(v)
    raise _err("%s must be true or false." % what)


def _is_dates(v):
    return type(v) is _m.Cell


def _datenums(v, *fmt):
    """date text as day numbers"""
    if type(v) is _m.Cell:
        _names(v, "Each date")
        v = _m.Cell(list(v.a), (len(v.a), 1))
    r = _m._arr(_m._B["datenum"].call(1, [v] + list(fmt))).reshape(-1).astype(np.float64)
    if not np.all(np.isfinite(r)):
        raise _err("The dates must be finite.")
    return r


# ------------------------------------------------------------------ what a series and a collection share: the times

class Timed(_m.ValueObj):
    """t, units, and the date t counts from: start (its text) and sdn (its day number), or None"""
    __slots__ = ("name", "t", "units", "fmt", "start", "sdn", "tud", "dated")
    shape = (1, 1)
    nameless = True

    def times0(self, t=None):
        self.name = "unnamed"
        self.t = np.zeros(0) if t is None else t
        self.units, self.fmt, self.start, self.sdn, self.tud, self.dated = "seconds", "", "", None, _m._empty_double(), False

    def times_from(self, o):
        self.t = o.t.copy()
        self.meta_from(o)

    def meta_from(self, o):
        self.units, self.fmt, self.start, self.sdn, self.dated = o.units, o.fmt, o.start, o.sdn, o.dated
        self.tud = _m.cp(o.tud)

    def set_dates(self, dn):
        """the times are these day numbers"""
        first = float(np.min(dn))
        self.t = np.round((dn - first) * 86400000.0) / 1000.0
        self.units, self.start, self.sdn, self.dated = "seconds", "", first, True

    def known(self, what):
        if self.dated:
            raise _no("%s of times given as dates (getabstime gives the dates; which units and reference date MATLAB takes isn't documented)" % what)

    def msecs(self):
        """the times as whole milliseconds of the calendar"""
        x = self.t * float(_UNITS[self.units] * 1000)
        r = np.round(x)
        if np.any(np.abs(x - r) > 1e-6 * np.maximum(1.0, np.abs(x) * 1e-6)):
            raise _no("Looking up a date among times that aren't whole milliseconds")
        return r + round(self.sdn * 86400000.0)

    def dates(self):
        if self.sdn is None:
            raise _err("getabstime needs dates: set TimeInfo.StartDate to a date first.")
        n = len(self.t)
        if n == 0:
            return _m.Cell([], (0, 1))
        dn = self.sdn + self.t * float(_UNITS[self.units]) / 86400.0
        c = _m._B["datestr"].call(1, [_m._box(dn.reshape(1, -1)), _m.Char(self.fmt) if self.fmt else 0.0])
        return _m.Cell([_m.Char(r.rstrip() if n > 1 else r) for r in c.rows()], (n, 1))

    def new_times(self, v, n):
        """Time = v, or setabstime"""
        if _is_dates(v):
            t = _datenums(v)
        else:
            self.known("Setting numeric Time")
            t = _reals(v, "Time")
        if len(t) != n:
            raise _err("Time must have as many elements as there are samples, %d." % n)
        if np.any(np.diff(t) < 0):
            raise _no("Setting times that aren't in increasing order")
        if _is_dates(v):
            if n:
                self.set_dates(t)
        else:
            self.t = t

    def at_times(self, v, what):
        """times given for this series in its own units"""
        if _is_dates(v):
            if self.sdn is None:
                raise _err("%s: the times are numbers, not dates." % what)
            # (to the millisecond, and a date that a sample has is exactly that sample's time)
            unit = float(_UNITS[self.units] * 1000)
            ms = np.round(_datenums(v) * 86400000.0) - round(self.sdn * 86400000.0)
            have = self.t * unit
            near = np.round(have)
            r = ms / unit
            for j, x in enumerate(ms):
                k = np.nonzero((near == x) & (np.abs(have - x) <= 1e-6 * max(1.0, abs(x) * 1e-6)))[0]
                if len(k):
                    r[j] = self.t[k[0]]
            return r
        self.known("Numeric times")
        return _reals(v, "The times")

    def where(self, v, what):
        """for each time in v, the mask of the samples there"""
        if self.sdn is not None:
            if not _is_dates(v) and not _m._istext(v):
                raise _err("%s: the times are dates, so give dates." % what)
            want, have = np.round(_datenums(v) * 86400000.0), self.msecs()
        elif _is_dates(v) or _m._istext(v):
            raise _err("%s: the times are numbers, so give numbers." % what)
        else:
            want, have = _reals(v, "The times"), self.t
        return [have == x for x in want]


def _in_range(o, a, b, what):
    """the samples from a to b, both included"""
    if o.sdn is not None:
        def ms(v):
            return round((float(_datenums(v)[0]) if _m._istext(v) or _is_dates(v) else _real(v, "The time")) * 86400000.0)
        have, a, b = o.msecs(), ms(a), ms(b)
    else:
        if _m._istext(a) or _is_dates(a) or _m._istext(b) or _is_dates(b):
            raise _err("%s: the times are numbers, so give numbers." % what)
        have, a, b = o.t, _real(a, "The start time"), _real(b, "The end time")
    if a > b:
        raise _err("%s: the start comes after the end." % what)
    return np.nonzero((have >= a) & (have <= b))[0]


class Info(_m.ValueObj):
    """what TimeInfo, DataInfo and QualityInfo give: a copy of a few fields"""
    __slots__ = ()
    shape = (1, 1)

    def blocks(self):
        raise _no("The display of a %s (read its fields)" % self.mclass)

    def brief(self, in_cell):
        return "1×1 " + self.mclass if in_cell else "[1×1 %s]" % self.mclass

    def paren(self, args):
        raise _no("Indexing a %s" % self.mclass)

    def join(self, vals, dim):
        raise _no("Joining %s values" % self.mclass)

    def set_paren(self, args, v):
        raise _no("Indexing a %s" % self.mclass)

    def operator(self, name, a, b):
        raise _no("An operator on a %s" % self.mclass)

    def unknown(self, name):
        return _err('Unrecognized property "%s" for class "%s".' % (name, self.mclass))


class TimeInfo(Info):
    __slots__ = ("o",)
    mclass = "tsdata.timemetadata"

    def __init__(self, o):
        self.o = o

    def copy(self):
        o = Timed.__new__(Timed)
        o.name = ""
        o.times_from(self.o)
        return TimeInfo(o)

    def getprop(self, name):
        o = self.o
        t = o.t
        if name in ("Units", "Start", "End", "Increment", "StartDate"):
            o.known("TimeInfo." + name)
        if name in ("Units", "StartDate", "Format"):
            return _m.Char({"Units": o.units, "StartDate": o.start, "Format": o.fmt}[name])
        if name == "UserData":
            return _m.cp(o.tud)
        if name == "Length":
            return float(len(t))
        if name in ("Start", "End", "Increment"):
            if len(t) == 0 or name == "Increment" and len(t) == 1:
                raise _no("TimeInfo.%s of %s" % (name, "one sample" if len(t) else "no samples"))
            if name == "Increment":
                d = _uniform(t)
                return _math.nan if d is None else d
            return float(t[0] if name == "Start" else t[-1])
        raise self.unknown(name)

    def setprop(self, name, v):
        o = self.o
        if name in ("Units", "StartDate"):
            o.known("Setting TimeInfo." + name)
        if name == "Units":
            o.units = _units(v)
        elif name == "StartDate":
            s = "" if _m._isnumlike(v) and _m._numel(v) == 0 else _char(v, "StartDate")
            o.sdn = float(_datenums(_m.Char(s))[0]) if s else None
            o.start = s
        elif name == "Format":
            o.fmt = _char(v, "Format")
        elif name == "UserData":
            o.tud = v
        elif name in ("Start", "End", "Increment", "Length"):
            raise _no("Setting TimeInfo.%s (use setuniformtime)" % name)
        else:
            raise self.unknown(name)
        return self

    def equal(self, other, nan_equal):
        return type(other) is TimeInfo and _same_times(self.o, other.o) and self.o.fmt == other.o.fmt and \
            _m._isequal2(self.o.tud, other.o.tud, nan_equal)


def _same_times(a, b):
    return a.units == b.units and a.sdn == b.sdn and np.array_equal(a.t, b.t)


def _uniform(t):
    """the one spacing of the times, None where they have several (spacings that differ only by the rounding of the
    times count as one)"""
    d = np.diff(t)
    if not len(d):
        return None
    step = float(t[-1] - t[0]) / len(d)
    tol = 4 * 2.220446049250313e-16 * float(np.max(np.abs(t)))
    if step <= 0 or np.any(np.abs(d - step) > tol) or step <= 4 * tol:
        return None
    return step


class Interp(Info):
    __slots__ = ("kind",)
    mclass = "tsdata.interpolation"

    def __init__(self, kind):
        self.kind = kind

    def copy(self):
        return self

    def getprop(self, name):
        if name == "Name":
            return _m.Char(self.kind)
        if name == "Fhandle":
            raise _no("The interpolation's function handle")
        raise self.unknown(name)

    def setprop(self, name, v):
        if name != "Name":
            raise _no("Setting tsdata.interpolation's %s" % name)
        return Interp(_method(v))

    def equal(self, other, nan_equal):
        return type(other) is Interp and self.kind == other.kind


def _method(v):
    if type(v) is Interp:
        return v.kind
    if not _m._istext(v):
        raise _no("An interpolation by a function of your own")
    s = _m._text(v)
    if s not in ("linear", "zoh"):
        raise _err("The interpolation method must be 'linear' or 'zoh'.")
    return s


class Fields(Info):
    """DataInfo and QualityInfo: named values"""
    __slots__ = ("mclass", "d")

    def __init__(self, mclass, d):
        self.mclass, self.d = mclass, d

    def copy(self):
        return Fields(self.mclass, {k: _m.cp(v) for k, v in self.d.items()})

    def getprop(self, name):
        if name not in self.d:
            raise self.unknown(name)
        return _m.cp(self.d[name])

    def setprop(self, name, v):
        if name not in self.d:
            raise self.unknown(name)
        if name == "Interpolation":
            v = Interp(_method(v))
        elif name == "Units":
            _char(v, "Units")
        elif name == "Code":
            _codes(v)
        elif name == "Description":
            _names(v, "Description")
        self.d[name] = v
        return self

    def equal(self, other, nan_equal):
        return type(other) is Fields and self.mclass == other.mclass and all(
            _m._isequal2(v, other.d[k], nan_equal) for k, v in self.d.items())


def _codes(v):
    """quality codes, as they are stored"""
    a = _array(v, "Quality")
    if a.dtype.kind == "c" or not np.all((a >= -128) & (a <= 127) & (a == np.floor(a))):
        raise _err("Quality codes must be integers from -128 to 127.")
    return a


# ------------------------------------------------------------------ timeseries

class Series(Timed):
    """D: the samples, time first; first: IsTimeFirst; row: made from a row vector; q: None, a code for each sample, or
    one for each element (D's shape); events: a list"""
    __slots__ = ("D", "first", "row", "q", "qinfo", "dinfo", "events", "ud", "nanmiss", "bare")
    mclass = "timeseries"

    def __init__(self):
        self.times0()
        self.D, self.first, self.row, self.q, self.bare = np.zeros((0, 1)), True, False, None, True
        E = _m._empty_double
        self.qinfo = Fields("tsdata.qualmetadata", {"Code": E(), "Description": E(), "UserData": E()})
        self.dinfo = Fields("tsdata.datametadata", {"Units": _m.Char(""), "Interpolation": Interp("linear"), "UserData": E()})
        self.events, self.ud, self.nanmiss = None, E(), True

    def copy(self):
        r = Series()
        r.name = self.name
        r.times_from(self)
        r.D, r.first, r.row, r.q, r.bare, r.nanmiss = self.D, self.first, self.row, self.q, self.bare, self.nanmiss
        r.qinfo, r.dinfo, r.ud = self.qinfo.copy(), self.dinfo.copy(), _m.cp(self.ud)
        r.events = None if self.events is None else [e.copy() for e in self.events]
        return r

    # (no array of D, q or t is ever changed in place: copies may share them)

    def data(self, D=None):
        D = self.D if D is None else D
        if self.bare:
            raise _no("Data and Time of a timeseries without samples")
        if self.row:
            raise _no("Reading the samples of a timeseries made from a row vector (their shape isn't documented; make it from a column)")
        return _m._box(np.array(D.T if self.first else _m._canon(D)))

    def times(self):
        self.known("Time")
        if self.bare:
            raise _no("Data and Time of a timeseries without samples")
        return _m._box(self.t.reshape(1, -1).copy())

    def set_data(self, v, n=None):
        """Data = v, for n times (None: as many as v has samples)"""
        a = _array(v, "The data")
        row = False
        if a.ndim == 2:
            M, m = a.shape
            row = m == 1 and M > 1 and n in (None, M)
            if row:
                D = a.reshape(M, 1)
            elif n in (None, m):
                D = np.array(a.T)
            else:
                raise _err("The data must have as many rows as there are times: %d, not %d." % (n, m))
        elif n in (None, a.shape[0]):
            D = a
        else:
            raise _err("The last dimension of the data must be the number of times: %d, not %d." % (n, a.shape[0]))
        self.D, self.first, self.row, self.bare = D, a.ndim == 2, row, False

    def shaped(self, v, n, what="The data"):
        """v as n more samples of this series, time first"""
        a = _array(v, what)
        s = self.D.shape[1:]
        if self.first:
            fits = a.shape == s + (n,) or s == (1,) and a.shape == (n, 1)
            r = a.reshape(n, 1) if s == (1,) else a.T
        else:
            fits = a.shape == _m._canon(np.zeros((n,) + s, dtype=bool)).shape
            r = a.reshape((n,) + s) if fits else a
        if not fits:
            raise _err("%s must have the size of %d sample%s of the series." % (what, n, "" if n == 1 else "s"))
        r = np.array(r)
        if r.dtype != self.D.dtype:
            c = r.astype(self.D.dtype)
            if r.dtype.kind == "c" or not np.all((c == r) | (r != r)) or r.dtype.kind == "f" and self.D.dtype.kind != "f" and np.any(r != r):
                raise _no("Putting %s values that the series' class can't hold into a timeseries" % _m.class_(v))
            r = c
        return r

    def codes(self, v, n):
        """quality codes for n samples: one each, or one for each element"""
        a = _codes(v)
        if a.size == 1:
            return np.full(n, a.reshape(-1)[0], dtype=a.dtype)
        if a.ndim == 2 and min(a.shape) == 1 and a.size == n:
            return a.reshape(-1)
        e = a.T if self.first else a
        if e.shape != (n,) + self.D.shape[1:]:
            raise _err("Quality must have one code for each sample or one for each element of the data.")
        return np.array(e)

    def take(self, k):
        """the samples numbered k"""
        r = self.copy()
        r.t, r.D = self.t[k], self.D[k]
        if self.q is not None:
            r.q = self.q[k]
        return r

    def getprop(self, name):
        if name == "Name":
            return _m.Char(self.name)
        if name == "Data":
            return self.data()
        if name == "Time":
            return self.times()
        if name == "TimeInfo":
            return TimeInfo(self).copy()
        if name == "DataInfo":
            return self.dinfo.copy()
        if name == "QualityInfo":
            return self.qinfo.copy()
        if name == "Quality":
            if self.q is None:
                return _m._empty_double()
            return _m._box(np.array(self.q.reshape(1, -1))) if self.q.ndim == 1 else self.data(self.q)
        if name == "Events":
            return _m._empty_double() if self.events is None else Events([e.copy() for e in self.events])
        if name == "Length":
            return float(len(self.t))
        if name == "IsTimeFirst":
            if self.row or self.bare:
                raise _no("IsTimeFirst of a timeseries made from a row vector or without samples")
            return self.first
        if name == "UserData":
            return _m.cp(self.ud)
        if name == "TreatNaNasMissing":
            return self.nanmiss
        raise _err('Unrecognized property "%s" for class "timeseries".' % name)

    def setprop(self, name, v):
        if name == "Name":
            self.name = _char(v, "Name")
        elif name == "Data":
            if self.bare:
                raise _no("Setting the Data of a timeseries without samples (make a new one)")
            old = self.D, self.first, self.row, self.bare
            self.set_data(v, len(self.t))
            if self.q is not None and self.q.ndim > 1 and self.D.shape != old[0].shape:
                self.D, self.first, self.row, self.bare = old
                raise _err("The series has quality codes for each element: data of another size doesn't fit them.")
        elif name == "Time":
            if self.bare:
                raise _no("Setting the Time of a timeseries without samples (make a new one)")
            self.new_times(v, len(self.t))
        elif name == "TimeInfo" and type(v) is TimeInfo:
            self.meta_from(v.o)
        elif name in ("DataInfo", "QualityInfo") and type(v) is Fields and v.mclass == (self.dinfo if name == "DataInfo" else self.qinfo).mclass:
            setattr(self, "dinfo" if name == "DataInfo" else "qinfo", v)
        elif name == "Quality":
            self.q = None if _m._isnumlike(v) and _m._numel(v) == 0 else self.codes(v, len(self.t))
        elif name == "Events" and (type(v) is Events or _m._isempty_double(v)):
            self.events = [e.copy() for e in v.a] if type(v) is Events else None
        elif name == "UserData":
            self.ud = v
        elif name == "TreatNaNasMissing":
            self.nanmiss = _flag(v, name)
        elif name in ("Length", "IsTimeFirst"):
            raise _err("The property %s of a timeseries is read-only." % name)
        else:
            raise _err("A timeseries' property '%s' can't be set to a value of class %s." % (name, _m.class_(v)))
        return self

    def blocks(self):
        def size(v):
            return "[%s %s]" % ("x".join("%d" % k for k in _m._dims(v)), _m.class_(v))
        rows = [("Name", "'%s'" % self.name), ("Time", "[%dx1 double]" % len(self.t)), ("TimeInfo", "[1x1 tsdata.timemetadata]"),
                ("Data", size(self.data())), ("DataInfo", "[1x1 tsdata.datametadata]")]
        return [], ["  timeseries", "  Common Properties:\n" + "\n".join("%16s: %s" % r for r in rows), "  More properties, Methods"], False

    def brief(self, in_cell):
        return "1×1 timeseries" if in_cell else "[1×1 timeseries]"

    def _refused(self, *args):
        raise _no("Indexing a timeseries with parentheses or braces, and joining them (use getsamples, getdatasamples or addsample),")

    paren = braces = set_paren = set_braces = delete = join = _refused

    def operator(self, name, a, b):
        raise _no("Arithmetic and comparison of timeseries (their pages describe none; use the Data)")

    def equal(self, o, nan_equal):
        def eq(x, y):
            return _m._isequal2(x, y, nan_equal)
        if type(o) is not Series or self.name != o.name or not _same_times(self, o) or self.fmt != o.fmt or \
                (self.first, self.row, self.nanmiss) != (o.first, o.row, o.nanmiss) or self.D.shape != o.D.shape:
            return False
        if (self.q is None) != (o.q is None) or self.q is not None and not np.array_equal(self.q, o.q):
            return False
        if not np.all((self.D == o.D) | ((self.D != self.D) & (o.D != o.D) if nan_equal else False)):
            return False
        return eq(self.tud, o.tud) and eq(self.ud, o.ud) and self.qinfo.equal(o.qinfo, nan_equal) and self.dinfo.equal(o.dinfo, nan_equal) and \
            eq(Events(self.events or []), Events(o.events or []))


def _series(v, what):
    if type(v) is not Series:
        raise _err("%s: the first input must be a timeseries." % what)
    return v


def _timed(v, what):
    if not isinstance(v, Timed):
        raise _err("%s: the first input must be a timeseries or a tscollection." % what)
    return v


@bs("timeseries")
def timeseries_(*args):
    """timeseries(data, times, quality, 'Name', name): samples with their times, 0, 1, 2, ... seconds by default"""
    r = Series()
    args = list(args)
    if len(args) >= 3 and _m._istext(args[-2]):
        if _m._text(args[-2]).lower() != "name":
            raise _err("timeseries has no argument '%s' in Sagebrush." % _m._text(args[-2]))
        r.name = _char(args[-1], "Name")
        args = args[:-2]
    if not args:
        return r
    if len(args) == 1 and _m._istext(args[0]):
        r.name = _char(args[0], "Name")
        return r
    if len(args) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(args) == 1:
        if _m._isnumlike(args[0]) and _m._dims(args[0]) == (0, 0):
            return r
        r.set_data(args[0])
        r.t = np.arange(len(r.D), dtype=np.float64)
        return r
    dates = _is_dates(args[1])
    t = _datenums(args[1]) if dates else _reals(args[1], "The times")
    r.set_data(args[0], len(t))
    if len(args) == 3 and not (_m._isnumlike(args[2]) and _m._numel(args[2]) == 0):
        r.q = r.codes(args[2], len(t))
    if np.any(np.diff(t) < 0):
        k = np.argsort(t, kind="stable")
        t, r.D = t[k], r.D[k]
        if r.q is not None:
            r.q = r.q[k]
    if dates and len(t):
        r.set_dates(t)
    else:
        r.t = t
    return r


@bs("tsdata.interpolation")
def tsdata_interpolation_(name):
    """tsdata.interpolation('linear') or ('zoh'): the method DataInfo.Interpolation holds"""
    return Interp(_method(name))


# ------------------------------------------------------------------ events

class Event:
    """one event's fields"""
    __slots__ = ("data", "name", "time", "units", "start")

    def __init__(self, name, time, units="seconds", start="", data=None):
        self.name, self.time, self.units, self.start = name, time, units, start
        self.data = _m._empty_double() if data is None else data

    def copy(self):
        return Event(self.name, self.time, self.units, self.start, _m.cp(self.data))

    def fields(self):
        return dict(zip(_EVENT_FIELDS, (self.data, _m.Char(self.name), self.time, _m.Char(self.units), _m.Char(self.start))))


class Events(_m.ValueObj):
    """a row of tsdata.event objects (a: a list)"""
    __slots__ = ("a", "shape")
    mclass = "tsdata.event"
    nameless = True
    methods = ("findEvent", "getTimeStr")

    def __init__(self, a, shape=None):
        self.a, self.shape = a, (1, len(a)) if shape is None else shape

    def copy(self):
        return Events([e.copy() for e in self.a], self.shape)

    def blocks(self):
        if len(self.a) == 1:
            return [], [_m._struct_fields_text(self.a[0].fields(), _EVENT_FIELDS)], True
        return [], ["  %s event array with properties:" % _m._dimstr(self.shape), "\n".join("    " + f for f in _EVENT_FIELDS)], True

    def brief(self, in_cell):
        return ("%s tsdata.event" if in_cell else "[%s tsdata.event]") % _m._dimstr(self.shape)

    def paren(self, args):
        pos, out = _m._positions(self.shape, args)
        return Events([self.a[int(k)].copy() for k in pos.reshape(-1)], out)

    def set_paren(self, args, v):
        n = len(self.a)
        if type(v) is not Events or len(v.a) != 1 or len(args) != 1 or args[0] is _m.COLON or self.shape[0] != 1 and n:
            raise _no("This assignment into an array of events")
        k = _count(args[0], "The index")
        if k > n + 1:
            raise _no("Leaving a gap in an array of events")
        self.a[k - 1:k] = [v.a[0].copy()]
        self.shape = (1, len(self.a))
        return self

    def delete(self, args):
        if len(args) != 1 or self.shape[0] != 1:
            raise _no("This deletion from an array of events")
        pos, _ = _m._positions(self.shape, args)
        gone = set(int(k) for k in pos.reshape(-1))
        return Events([e for k, e in enumerate(self.a) if k not in gone])

    def empty(self):
        return Events([])

    def join(self, vals, dim):
        vals = [v for v in vals if not _m._isempty_double(v)]
        if any(type(v) is not Events for v in vals):
            raise _err("Only events join with events.")
        vals = [v for v in vals if v.a] or vals[:1]
        side = 2 - dim if dim in (1, 2) else None
        if side is None or any(v.shape[side] != 1 for v in vals) and len(vals) > 1:
            raise _err("The events' arrays don't fit together.")
        a = [e.copy() for v in vals for e in v.a]
        if len(vals) == 1:
            return Events(a, vals[0].shape)
        return Events(a, (1, len(a)) if dim == 2 else (len(a), 1))

    def operator(self, name, a, b):
        raise _no("An operator on events")

    def equal(self, o, nan_equal):
        return type(o) is Events and self.shape == o.shape and all(
            _m._isequal2(x, y, nan_equal) for e, f in zip(self.a, o.a) for x, y in zip(e.fields().values(), f.fields().values()))

    def one(self):
        if len(self.a) != 1:
            raise _no("A property of several events at once (index one)")
        return self.a[0]

    def getprop(self, name):
        d = self.one().fields()
        if name not in d:
            raise _err('Unrecognized property "%s" for class "tsdata.event".' % name)
        return _m.cp(d[name])

    def setprop(self, name, v):
        e = self.one()
        if name == "EventData":
            e.data = v
        elif name == "Name":
            e.name = _char(v, "Name")
        elif name == "Time":
            e.time = _real(v, "An event's time")
        elif name == "Units":
            e.units = _units(v)
        elif name == "StartDate":
            s = _char(v, "StartDate")
            if s:
                _datenums(v)
            e.start = s
        else:
            raise _err('Unrecognized property "%s" for class "tsdata.event".' % name)
        return self


@bs("tsdata.event")
def tsdata_event_(name, time, *datenum):
    """tsdata.event(name, time): an event at a time in seconds"""
    if datenum:
        raise _no("tsdata.event(..., 'Datenum') (set the event's StartDate and Time)")
    return Events([Event(_char(name, "The event's name"), _real(time, "An event's time"))])


def _find(events, name, n):
    """the place of the nth event of a name (None: the first)"""
    at = [k for k, e in enumerate(events or []) if e.name == name]
    n = 1 if n is None else _count(n, "The number of the event")
    if n > len(at):
        raise _err("There is no event '%s'%s." % (name, " number %d" % n if at else ""))
    return at[n - 1]


@bi("findEvent")
def findevent_(nargout, tse, name, n=None):
    """[event, k] = findEvent(tse, name, n): the nth event of a name (the first by default) and its place"""
    if type(tse) is not Events:
        raise _err("findEvent: the first input must be a tsdata.event array.")
    k = _find(tse.a, _char(name, "The event's name"), n)
    e = Events([tse.a[k].copy()])
    return [e, float(k + 1)] if nargout > 1 else e


@bs("getTimeStr")
def gettimestr_(tse, units):
    """getTimeStr(tse, units): the events' times in these units, as text with three decimals"""
    if type(tse) is not Events:
        raise _err("getTimeStr: the first input must be a tsdata.event array.")
    u = _units(units)
    if any(e.start for e in tse.a):
        raise _no("getTimeStr of events with a StartDate")
    return _m.Cell([_m.Char("%.3f" % _convert(e.time, e.units, u)) for e in tse.a], tse.shape)


def _convert(t, a, b):
    """a time in units a in units b, correctly rounded"""
    return t if a == b else float(Fraction(t) * _UNITS[a] / _UNITS[b])


@bs("addevent")
def addevent_(ts, event, time=None):
    """addevent(ts, event) or addevent(ts, name, time): the timeseries with more events"""
    r = _series(ts, "addevent").copy()
    if type(event) is Events:
        if time is not None:
            raise _err("addevent: an event object has its own time.")
        new = [e.copy() for e in event.a]
    else:
        if time is None:
            raise _err("addevent: give an event, or a name and a time.")
        names = _names(event, "The event's name")
        times = list(time.a) if type(time) is _m.Cell else [time]
        if len(names) != len(times):
            raise _err("addevent: give one time for each name.")
        if r.units != "seconds" or r.dated:
            raise _no("addevent by name for times that aren't in seconds (make the event with tsdata.event and set its Units)")
        new = [Event(n, _real(t, "An event's time")) for n, t in zip(names, times)]
    r.events = (r.events or []) + new
    return r


@bs("delevent")
def delevent_(ts, name, n=None):
    """delevent(ts, name, n): the timeseries without that event (its nth of that name)"""
    r = _series(ts, "delevent").copy()
    names = _names(name, "The event's name")
    if n is not None and len(names) > 1:
        raise _no("delevent of the nth event for several names")
    for s in names:
        k = _find(r.events, s, n)
        if n is None and sum(e.name == s for e in r.events) > 1:
            raise _no("delevent of a name that several events have without the number of one (which are removed isn't documented)")
        del r.events[k]
    return r


def _event_time(ts, event, n, what):
    """an event's time in the series' units"""
    if type(event) is Events:
        if n is not None:
            raise _no("%s with an event object and a number" % what)
        e = event.one()
    else:
        e = ts.events[_find(ts.events, _char(event, "The event"), n)] if ts.events else _find([], _char(event, "The event"), n)
    if ts.sdn is not None and e.start:
        s = Fraction(round(float(_datenums(_m.Char(e.start))[0]) * 86400000.0) - round(ts.sdn * 86400000.0), 1000)
        return float((s + Fraction(e.time) * _UNITS[e.units]) / _UNITS[ts.units])
    return _convert(e.time, e.units, ts.units)


def _cut(ts, keep):
    return ts.take(np.nonzero(keep)[0])


@bs("gettsatevent")
def gettsatevent_(ts, event, n=None):
    """gettsatevent(ts, event, n): the samples at the event's time"""
    k = _series(ts, "gettsatevent").t == _event_time(ts, event, n, "gettsatevent")
    if not np.any(k):
        raise _no("gettsatevent for an event at whose time there is no sample (what MATLAB returns isn't documented)")
    return _cut(ts, k)


@bs("gettsafterevent")
def gettsafterevent_(ts, event, n=None):
    """gettsafterevent(ts, event, n): the samples after the event"""
    return _cut(ts, _series(ts, "gettsafterevent").t > _event_time(ts, event, n, "gettsafterevent"))


@bs("gettsafteratevent")
def gettsafteratevent_(ts, event, n=None):
    """gettsafteratevent(ts, event, n): the samples at and after the event"""
    return _cut(ts, _series(ts, "gettsafteratevent").t >= _event_time(ts, event, n, "gettsafteratevent"))


@bs("gettsbeforeevent")
def gettsbeforeevent_(ts, event, n=None):
    """gettsbeforeevent(ts, event, n): the samples before the event"""
    return _cut(ts, _series(ts, "gettsbeforeevent").t < _event_time(ts, event, n, "gettsbeforeevent"))


@bs("gettsbeforeatevent")
def gettsbeforeatevent_(ts, event, n=None):
    """gettsbeforeatevent(ts, event, n): the samples before and at the event"""
    return _cut(ts, _series(ts, "gettsbeforeatevent").t <= _event_time(ts, event, n, "gettsbeforeatevent"))


@bs("gettsbetweenevents")
def gettsbetweenevents_(ts, e1, e2, n1=None, n2=None):
    """gettsbetweenevents(ts, event1, event2, n1, n2): the samples from one event to the other, both included"""
    a = _event_time(_series(ts, "gettsbetweenevents"), e1, n1, "gettsbetweenevents")
    b = _event_time(ts, e2, n2, "gettsbetweenevents")
    if a > b:
        raise _err("gettsbetweenevents: the first event comes after the second.")
    return _cut(ts, (ts.t >= a) & (ts.t <= b))


# ------------------------------------------------------------------ samples

def _inserted(ts, D, t, q, overwrite=False):
    """the series with more samples, in the order of time, new ones after old ones of the same time"""
    r = ts.copy()
    old = np.ones(len(ts.t), dtype=bool)
    if overwrite:
        if len(np.unique(t)) != len(t):
            raise _err("addsample: two of the new samples have the same time.")
        for x in t:
            at = ts.t == x
            if np.sum(at) > 1:
                raise _no("Overwriting a time that several samples have")
            old &= ~at
    r.t = np.concatenate([ts.t[old], t])
    k = np.argsort(r.t, kind="stable")
    r.t, r.D = r.t[k], np.concatenate([ts.D[old], D])[k]
    if ts.q is not None:
        # (the codes keep the class they had, unless it can't hold a new one: every code fits in int8)
        kind = ts.q.dtype if np.array_equal(q.astype(ts.q.dtype), q) else np.int8
        r.q = np.concatenate([ts.q[old].astype(kind), q.astype(kind)])[k]
    return r


@bs("addsample")
def addsample_(ts, *args):
    """addsample(ts, 'Data', d, 'Time', t, 'Quality', q, 'OverwriteFlag', tf), or a structure with these fields"""
    _series(ts, "addsample")
    if len(args) == 1 and type(args[0]) is _m.Struct:
        if len(args[0].a) != 1:
            raise _err("addsample: the structure must be a scalar.")
        o = {k.lower(): v for k, v in args[0].a[0].items()}
    else:
        o = _pairs(args, "addsample")
    _only(o, ("data", "time", "quality", "overwriteflag"), "addsample")
    if "data" not in o or "time" not in o:
        raise _err("addsample needs the 'Data' and the 'Time' of the new samples.")
    if ts.bare:
        raise _no("addsample to a timeseries without samples (make it with timeseries(data, times))")
    t = ts.at_times(o["time"], "addsample")
    q = o.get("quality")
    q = None if q is None or _m._isnumlike(q) and _m._numel(q) == 0 else ts.codes(q, len(t))
    if (q is None) != (ts.q is None):
        raise _no("addsample %s quality codes to a timeseries %s them" % (("without", "with") if q is None else ("with", "without")))
    if q is not None and q.ndim != ts.q.ndim:
        raise _err("addsample: the new quality codes must be for samples or for elements, as the series' are.")
    return _inserted(ts, ts.shaped(o["data"], len(t)), t, q, _flag(o.get("overwriteflag", False), "OverwriteFlag"))


def _kept(o, args, what):
    """the samples that 'Index', k or 'Value', times leaves"""
    if len(args) != 2:
        raise _err("%s needs 'Index' or 'Value', and which samples." % what)
    how = _char(args[0], "The second input").lower()
    keep = np.ones(len(o.t), dtype=bool)
    if how == "index":
        keep[_places(args[1], len(o.t))] = False
    elif how == "value":
        for at in o.where(args[1], what):
            if not np.any(at):
                raise _err("%s: there is no sample at one of the times." % what)
            keep &= ~at
    else:
        raise _err("%s takes 'Index' or 'Value', not '%s'." % (what, _m._text(args[0])))
    return np.nonzero(keep)[0]


@bs("delsample")
def delsample_(ts, *args):
    """delsample(ts, 'Index', k) or delsample(ts, 'Value', times): the timeseries without these samples"""
    return ts.take(_kept(_series(ts, "delsample"), args, "delsample"))


@bs("getdatasamples")
def getdatasamples_(ts, k):
    """getdatasamples(ts, k): the data of the samples numbered k"""
    return _series(ts, "getdatasamples").data(ts.D[_places(k, len(ts.t))])


@bs("getdatasamplesize")
def getdatasamplesize_(ts):
    """getdatasamplesize(ts): the size of one sample"""
    if _series(ts, "getdatasamplesize").row or ts.bare:
        raise _no("getdatasamplesize of a timeseries made from a row vector or without samples")
    s = list(reversed(ts.D.shape[1:]))
    return _m._box(np.array([[float(x)] for x in ([1] + s if ts.first else s)]))


@bs("getsamples")
def getsamples_(ts, k):
    """getsamples(ts, k): a timeseries of the samples numbered k"""
    k = _places(k, len(_series(ts, "getsamples").t))
    if np.any(np.diff(k) < 0):
        raise _no("getsamples with indices that aren't in increasing order")
    return ts.take(k)


@bs("getsampleusingtime")
def getsampleusingtime_(ts, t, *args):
    """getsampleusingtime(ts, t), (ts, t, 'AllowDuplicateTimes', true) or (ts, from, to): the samples at these times"""
    what = "getsampleusingtime"
    _timed(ts, what)
    if len(args) == 1:
        return ts.take(_in_range(ts, t, args[0], what))
    o = _pairs(args, what)
    _only(o, ("allowduplicatetimes",), what)
    if ts.sdn is None:
        if _m._istext(t) or _is_dates(t):
            raise _err("%s: the times are numbers, so give a number." % what)
        _real(t, "The time")
    k = _in_range(ts, t, t, what)
    if not len(k):
        raise _no("getsampleusingtime for a time without a sample (what MATLAB returns isn't documented)")
    if len(k) > 1 and not _flag(o.get("allowduplicatetimes", False), "AllowDuplicateTimes"):
        raise _err("%s: several samples have this time. With 'AllowDuplicateTimes', true all of them are returned." % what)
    return ts.take(k)


@bs("getqualitydesc")
def getqualitydesc_(ts):
    """getqualitydesc(ts): what the quality codes of the samples stand for (QualityInfo.Code and .Description)"""
    q = _series(ts, "getqualitydesc").q
    if q is None:
        raise _err("getqualitydesc: the timeseries has no quality codes.")
    if q.ndim > 1:
        raise _no("getqualitydesc of quality codes for each element")
    code, text = ts.qinfo.d["Code"], ts.qinfo.d["Description"]
    code = _codes(code).reshape(-1).tolist()
    text = [] if _m._isempty_double(text) else _names(text, "Description")
    if len(code) != len(text) or len(set(code)) != len(code):
        raise _err("getqualitydesc: QualityInfo needs one Description for each Code.")
    d = dict(zip(code, text))
    out = []
    for c in q.tolist():
        if c not in d:
            raise _err("getqualitydesc: QualityInfo has no description of the code %d." % c)
        out.append(_m.Char(d[c]))
    return _m.Cell(out, (len(out), 1))


# ------------------------------------------------------------------ times

@bs("getabstime")
def getabstime_(ts):
    """getabstime(ts): the times as dates, a cell array of text"""
    return _timed(ts, "getabstime").dates()


@bs("setabstime")
def setabstime_(ts, dates, fmt=None):
    """setabstime(ts, dates, format): the times are these dates"""
    r = _timed(ts, "setabstime").copy()
    if not _is_dates(dates):
        raise _err("setabstime: the dates must be a cell array of character vectors.")
    if fmt is not None:
        _char(fmt, "The date format")
    dn = _datenums(dates, *([] if fmt is None else [fmt]))
    if len(dn) != len(r.t):
        raise _err("setabstime: give one date for each of the %d samples." % len(r.t))
    if np.any(np.diff(dn) < 0):
        raise _no("setabstime with dates that aren't in increasing order")
    if len(dn):
        r.set_dates(dn)
    return r.retimed() if type(r) is Collection else r


@bs("setuniformtime")
def setuniformtime_(ts, *args):
    """setuniformtime(ts, 'StartTime', a, 'Interval', h, 'EndTime', b), one or two of them: equally spaced times"""
    r = _series(ts, "setuniformtime").copy()
    o = _pairs(args, "setuniformtime")
    _only(o, ("starttime", "interval", "endtime"), "setuniformtime")
    if not 1 <= len(o) <= 2:
        raise _err("setuniformtime takes one or two of 'StartTime', 'Interval' and 'EndTime'.")
    r.known("setuniformtime")
    a, h, b = [None if o.get(k) is None else _real(o[k], k) for k in ("starttime", "interval", "endtime")]
    n = len(r.t)
    if n == 0:
        raise _err("setuniformtime: the timeseries has no samples.")
    k = np.arange(n, dtype=np.float64)
    if b is not None and h is None:
        a = 0.0 if a is None else a
        if n == 1:
            raise _err("setuniformtime: one sample has no interval, so 'EndTime' needs 'Interval'.")
        # (k (b - a) before the division: exact wherever the time is a double and the product is)
        t = a + k * (b - a) / (n - 1)
        t[-1] = b
        ok = b > a
    else:
        h = 1.0 if h is None else h
        t = b - (n - 1 - k) * h if b is not None else (0.0 if a is None else a) + k * h
        ok = h > 0
    if not ok or not np.all(np.isfinite(t)):
        raise _err("setuniformtime: the interval must be positive and the times finite.")
    r.t = t
    return r


def _interpolated(ts, x, kind):
    """the samples at the times x, all inside the series' range"""
    t, D = ts.t, ts.D
    if not len(t):
        raise _err("resample: the timeseries has no samples.")
    if np.any(np.diff(t) <= 0):
        raise _no("Interpolating a timeseries with repeated times")
    if len(x) and (np.min(x) < t[0] or np.max(x) > t[-1]):
        raise _no("Interpolating outside the times of the series, %.5g to %.5g, (what MATLAB gives there isn't documented)" % (t[0], t[-1]))
    if D.dtype.kind in "fc" and np.any(D != D):
        raise _no("Interpolating data with NaN")
    k = np.searchsorted(t, x, side="right") - 1
    if kind == "zoh":
        return D[k]
    if D.dtype.kind != "f":
        raise _no("Linear interpolation of data that isn't real double or single")
    j = np.minimum(k + 1, len(t) - 1)
    side = (len(x),) + (1,) * (D.ndim - 1)
    lo, hi = D[k].astype(np.float64), D[j].astype(np.float64)
    gap = np.where(j > k, t[j] - t[k], 1.0)
    f = ((x - t[k]) / gap).reshape(side)
    with np.errstate(all="ignore"):
        step = hi - lo
        y = np.where(np.isfinite(step), lo + step * f, lo * (1.0 - f) + hi * f)
    # (at a sample its own value, and between two equal ones that value, infinite ones too)
    return np.where((f == 0) | (lo == hi), lo, y).astype(D.dtype)


@bs("resample")
def resample_(ts, times, method=None, code=None):
    """resample(ts, times, method, code): a timeseries or tscollection at other times, by linear interpolation or 'zoh'"""
    if not isinstance(ts, Timed):
        raise _no("resample of anything but a timeseries or a tscollection")
    if _is_dates(times) or _m._istext(times):
        raise _err("resample: the new times must be a numeric vector.")
    ts.known("resample")
    x = _reals(times, "The new times")
    if np.any(np.diff(x) < 0):
        raise _no("resample at times that aren't in increasing order")
    kind = None if method is None or _m._isempty_double(method) else _method(method)
    if type(ts) is Collection:
        if code is not None:
            raise _no("resample of a tscollection with a quality code")
        r = ts.copy()
        r.t = x
        for n, m in ts.members.items():
            r.members[n] = _resampled(m, x, kind, None)
        return r
    return _resampled(ts, x, kind, code)


def _resampled(ts, x, kind, code):
    r = ts.copy()
    r.D = _interpolated(ts, x, kind or ts.dinfo.d["Interpolation"].kind)
    r.t = x
    if code is not None and not (_m._isnumlike(code) and _m._numel(code) == 0):
        r.q = r.codes(code, len(x))
    elif ts.q is not None:
        raise _no("resample of a timeseries with quality codes without a new code")
    return r


# ------------------------------------------------------------------ statistics

def _statistic(name):
    def f(nargout, *args):
        ts = args[0]
        if type(ts) is not Series or nargout > 1:
            raise _no("%s of a timeseries with a second output or among other inputs" % name)
        o = _pairs(args[1:], name)
        _only(o, ("quality", "missingdata") + (("weighting",) if name in ("mean", "median", "std", "sum", "var") else ()), name)
        how = _char(o.get("missingdata", _m.Char("remove")), "MissingData").lower()
        weight = _char(o.get("weighting", _m.Char("none")), "Weighting").lower()
        if how not in ("remove", "interpolate"):
            raise _err("%s: MissingData must be 'remove' or 'interpolate'." % name)
        if weight not in ("none", "time"):
            raise _err("%s: Weighting must be 'none' or 'time'." % name)
        n = len(ts.t)
        if n == 0:
            raise _err("%s: the timeseries has no samples." % name)
        D = ts.D.reshape(n, -1)
        if D.dtype.kind == "c":
            raise _no("%s of a complex timeseries" % name)
        nan = np.any(D != D, axis=0) if D.dtype.kind == "f" else np.zeros(D.shape[1], dtype=bool)
        bad = None
        if "quality" in o:
            if ts.q is None:
                raise _err("%s: the timeseries has no quality codes." % name)
            bad = np.zeros(ts.q.shape, dtype=bool)
            for c in _codes(o["quality"]).reshape(-1).tolist():
                bad |= ts.q == c
            bad = (bad if bad.ndim > 1 else np.repeat(bad.reshape(n, 1), D.shape[1], axis=1)).reshape(n, -1)
            if not np.any(bad):
                bad = None
        if np.any(nan) and (ts.nanmiss or bad is not None):
            raise _no("%s of a timeseries with NaN while TreatNaNasMissing is true (its page doesn't settle it: set it to false for NaN, or remove the samples)" % name)
        w = None
        if weight == "time":
            if bad is not None:
                raise _no("%s with both missing data and time weights" % name)
            w = _weights(ts.t, name)
        if w is not None:
            if name in ("median", "std", "var") or D.dtype.kind != "f":
                raise _no("%s of this timeseries with unequal time weights" % name)
            D = (D * w.reshape(n, 1)).astype(D.dtype)
        if bad is not None and how == "interpolate":
            D = np.array(D)
            for j in range(D.shape[1]):
                b = bad[:, j]
                if np.any(b):
                    one = Series()
                    one.t, one.D = ts.t[~b], D[~b][:, j:j + 1]
                    D[b, j] = _interpolated(one, ts.t[b], ts.dinfo.d["Interpolation"].kind)[:, 0]
            bad = None
        if bad is None or np.all(bad == bad[:, :1]):
            if bad is not None:
                D = D[~bad[:, 0]]
            R = _along(name, D)
        else:
            R = np.concatenate([_along(name, D[~bad[:, j]][:, j:j + 1]) for j in range(D.shape[1])])
        if np.any(nan):
            R = np.where(nan, np.array(_math.nan, dtype=R.dtype), R)
        s = ts.D.shape[1:]
        return _m._box(_m._canon(R.reshape(s + (1,) if ts.first else s)))
    return f


def _along(name, D):
    """the built-in down the columns of D"""
    if not len(D):
        raise _err("%s: every sample is missing." % name)
    x = _m._box(np.array(D.T))
    args = {"max": [_m._empty_double(), 1.0], "min": [_m._empty_double(), 1.0], "std": [0.0, 1.0], "var": [0.0, 1.0]}.get(name, [1.0])
    return _m._arr(_m._B[name].call(1, [x] + args)).reshape(-1)


def _weights(t, name):
    """the time weights of the pages, divided by their mean: half the distance between a sample's neighbours, at the ends
    the distance to the only one; None when all are 1"""
    if len(t) < 2:
        raise _err("%s: time weights need two samples." % name)
    if _uniform(t) is not None:
        return None
    d = np.diff(t)
    w = np.concatenate([d[:1], (d[1:] + d[:-1]) / 2, d[-1:]])
    if not np.sum(w) > 0:
        raise _err("%s: time weights need different times." % name)
    return w * (len(w) / np.sum(w))


@overload(Series, "detrend")
def _detrend(nargout, ts, method=None, k=None):
    if type(ts) is not Series or method is None:
        raise _err("detrend of a timeseries needs the method, 'constant' or 'linear'.")
    kind = _char(method, "The method").lower()
    if kind not in ("constant", "linear"):
        raise _err("detrend: the method must be 'constant' or 'linear'.")
    D = ts.D
    if not ts.first or ts.row:
        raise _no("detrend of a timeseries whose data isn't a matrix with a row for each time")
    if D.dtype.kind != "f" or not np.all(np.isfinite(D)):
        raise _no("detrend of a timeseries with NaN, Inf or data that isn't real double or single")
    if not len(D):
        raise _err("detrend: the timeseries has no samples.")
    if kind == "linear" and len(D) > 1 and _uniform(ts.t) is None:
        raise _no("Linear detrend of a timeseries whose times aren't equally spaced (whether MATLAB's line is in the time or the index isn't documented)")
    cols = np.arange(D.shape[1]) if k is None else np.unique(_places(k, D.shape[1]))
    E = np.array(D)
    if kind == "constant":
        E[:, cols] = D[:, cols] - np.mean(D[:, cols].astype(np.float64), axis=0)
    else:
        for j in cols.tolist():
            E[:, j] = _m._arr(_m._B["detrend"].call(1, [_m._box(np.array(D[:, j:j + 1].T)), 1.0])).reshape(-1)
    r = ts.copy()
    r.D = E
    return r


# ------------------------------------------------------------------ tscollection

class Collection(Timed):
    """members: name -> Series, all with the collection's times"""
    __slots__ = ("members",)
    mclass = "tscollection"

    def __init__(self):
        self.times0()
        self.members = {}

    def copy(self):
        r = Collection()
        r.name = self.name
        r.times_from(self)
        r.members = {k: v.copy() for k, v in self.members.items()}
        return r

    def retimed(self):
        """the members with the collection's times"""
        for v in self.members.values():
            v.times_from(self)
        return self

    def take(self, k):
        r = self.copy()
        r.t = self.t[k]
        r.members = {n: v.take(k) for n, v in self.members.items()}
        return r

    def check(self, name, there=False):
        """a member's name"""
        if name == "unnamed":
            raise _no("A timeseries without a name in a tscollection (what MATLAB calls it isn't documented: give it a Name)")
        if not name.isidentifier() or not name.isascii() or name.startswith("_") or name in ("Name", "Time", "TimeInfo") or name in self.methods:
            raise _no("The name '%s' for a member of a tscollection" % name)
        if name in _m._MKW:
            raise _err("'%s' is a keyword of MATLAB, not a name for a member of a tscollection." % name)
        if name in self.members and not there:
            raise _err("The tscollection already has a member '%s'." % name)
        return name

    def put(self, name, ts, there=False):
        if ts.bare:
            raise _no("A timeseries without samples in a tscollection")
        same = _same_times(self, ts) if (self.sdn is None) == (ts.sdn is None) else \
            self.units == ts.units and not self.dated and not ts.dated and np.array_equal(self.t, ts.t)
        if not same:
            raise _err("The timeseries '%s' must have the times and the time units of the tscollection." % name)
        m = ts.copy()
        m.name = self.check(name, there)
        m.meta_from(self)
        self.members[name] = m

    def member(self, name):
        if name not in self.members:
            raise _err("The tscollection has no member '%s'." % name)
        return self.members[name]

    def getprop(self, name):
        if name in self.members:
            return self.members[name].copy()
        if name == "Name":
            return _m.Char(self.name)
        if name == "Time":
            self.known("Time")
            return _m._box(self.t.reshape(1, -1).copy())
        if name == "TimeInfo":
            return TimeInfo(self).copy()
        raise _err('Unrecognized property or member "%s" of the tscollection.' % name)

    def setprop(self, name, v):
        if name == "Name":
            self.name = _char(v, "Name")
        elif name == "Time":
            self.new_times(v, len(self.t))
            self.retimed()
        elif name == "TimeInfo" and type(v) is TimeInfo:
            self.meta_from(v.o)
            self.retimed()
        elif name in self.members and type(v) is Series:
            self.put(name, v, True)
        else:
            raise _err("A tscollection's '%s' can't be set to a value of class %s (addts adds a member)." % (name, _m.class_(v)))
        return self

    def blocks(self):
        if self.sdn is not None or not len(self.t):
            raise _no("The display of a tscollection with dates or without times")

        def num(x):
            return "%d" % x if x == _math.floor(x) else "%e" % x
        return [], [
            "Time Series Collection Object: " + self.name,
            "Time vector characteristics",
            "      Start time            %s %s\n      End time              %s %s" % (num(self.t[0]), self.units, num(self.t[-1]), self.units),
            "Member Time Series Objects:"] + (["\n".join("      " + n for n in self.members)] if self.members else []), False

    def brief(self, in_cell):
        return "1×1 tscollection" if in_cell else "[1×1 tscollection]"

    def _refused(self, *args):
        raise _no("Indexing a tscollection with parentheses or braces, and joining them,")

    paren = braces = set_paren = set_braces = delete = join = _refused

    def operator(self, name, a, b):
        raise _no("An operator on a tscollection")

    def equal(self, o, nan_equal):
        return type(o) is Collection and self.name == o.name and _same_times(self, o) and self.fmt == o.fmt and \
            _m._isequal2(self.tud, o.tud, nan_equal) and list(self.members) == list(o.members) and all(v.equal(o.members[k], nan_equal) for k, v in self.members.items())


def _collection(v, what):
    if type(v) is not Collection:
        raise _err("%s: the first input must be a tscollection." % what)
    return v


def _all_series(v, what):
    vals = list(v.a) if type(v) is _m.Cell else [v]
    if not vals or any(type(x) is not Series for x in vals):
        raise _err("%s: give a timeseries or a cell array of them." % what)
    return vals


@bs("tscollection")
def tscollection_(x, *args):
    """tscollection(ts), tscollection({ts1, ts2}) or tscollection(times), with 'Name', name: series with the same times"""
    o = _pairs(args, "tscollection")
    if "isdatenum" in o:
        raise _no("tscollection's 'isDatenum'")
    _only(o, ("name",), "tscollection")
    r = Collection()
    if type(x) is Series or type(x) is _m.Cell and any(type(v) is Series for v in x.a):
        vals = _all_series(x, "tscollection")
        r.times_from(vals[0])
        for v in vals:
            r.put(v.name, v)
    elif _is_dates(x):
        dn = np.sort(_datenums(x))
        if len(dn):
            r.set_dates(dn)
    else:
        r.t = np.sort(_reals(x, "The times"))
    if "name" in o:
        r.name = _char(o["name"], "Name")
    return r


@bs("addts")
def addts_(tsc, x, name=None):
    """addts(tsc, ts), addts(tsc, ts, name) or addts(tsc, data, name): the collection with more members"""
    r = _collection(tsc, "addts").copy()
    names = None if name is None else _names(name, "The name")
    if type(x) is Series or type(x) is _m.Cell:
        vals = _all_series(x, "addts")
    else:
        if names is None:
            raise _err("addts: data needs a name.")
        v = Series()
        v.set_data(x, len(r.t))
        v.times_from(r)
        vals = [v]
    if names is None:
        names = [v.name for v in vals]
    if len(names) != len(vals):
        raise _err("addts: give one name for each timeseries.")
    for n, v in zip(names, vals):
        r.put(n, v)
    return r


@bs("removets")
def removets_(tsc, name):
    """removets(tsc, name): the collection without these members"""
    r = _collection(tsc, "removets").copy()
    for n in _names(name, "The name"):
        r.member(n)
        del r.members[n]
    return r


@bs("gettimeseriesnames")
def gettimeseriesnames_(tsc):
    """gettimeseriesnames(tsc): the members' names, a row of a cell array"""
    m = _collection(tsc, "gettimeseriesnames").members
    return _m.Cell([_m.Char(n) for n in m], (1, len(m)))


@bs("settimeseriesnames")
def settimeseriesnames_(tsc, old, new):
    """settimeseriesnames(tsc, old, new): the collection with a member renamed"""
    r = _collection(tsc, "settimeseriesnames").copy()
    old, new = _char(old, "The old name"), _char(new, "The new name")
    r.member(old)
    if new != old:
        r.check(new)
    r.members = {(new if k == old else k): v for k, v in r.members.items()}
    r.members[new].name = new
    return r


@bs("addsampletocollection")
def addsampletocollection_(tsc, *args):
    """addsampletocollection(tsc, 'Time', t, name, data, ...): samples for members at new times; NaN or false in the others"""
    what = "addsampletocollection"
    _collection(tsc, what)
    if len(args) < 2 or len(args) % 2 or not _m._istext(args[0]) or _m._text(args[0]).lower() != "time":
        raise _err("%s needs 'Time', the times, and names each with its data." % what)
    t = tsc.at_times(args[1], what)
    if len(np.unique(t)) != len(t) or len(np.intersect1d(t, tsc.t)):
        raise _no("%s at a time that is there already" % what)
    given = {}
    for k in range(2, len(args), 2):
        n = _char(args[k], "A member's name")
        tsc.member(n)
        if n in given:
            raise _err("%s: '%s' is given twice." % (what, n))
        given[n] = args[k + 1]
    r = tsc.copy()
    for n, m in tsc.members.items():
        v, q = given.get(n), None
        if type(v) is _m.Cell:
            if len(v.a) != 2 or m.q is None:
                raise _err("%s: a cell array holds the data and the quality codes of a member that has them." % what)
            v, q = v.a[0], m.codes(v.a[1], len(t))
            if q.ndim != m.q.ndim:
                raise _err("%s: the new quality codes must be for samples or for elements, as the member's are." % what)
        elif m.q is not None:
            q = np.zeros((len(t),) + m.q.shape[1:])
        if v is not None:
            D = m.shaped(v, len(t))
        elif m.D.dtype.kind in "fb":
            D = np.full((len(t),) + m.D.shape[1:], _math.nan if m.D.dtype.kind == "f" else False, dtype=m.D.dtype)
        else:
            raise _err("%s: '%s' has no missing value for its class, so give its data." % (what, n))
        r.members[n] = _inserted(m, D, t, q)
    r.t = np.sort(np.concatenate([tsc.t, t]))
    return r


@bs("delsamplefromcollection")
def delsamplefromcollection_(tsc, *args):
    """delsamplefromcollection(tsc, 'Index', k) or (tsc, 'Value', times): the collection without these samples"""
    return tsc.take(_kept(_collection(tsc, "delsamplefromcollection"), args, "delsamplefromcollection"))


# ------------------------------------------------------------------ methods, and other built-ins

Series.methods = ("addevent", "addsample", "delevent", "delsample", "detrend", "getabstime", "getdatasamples", "getdatasamplesize",
                  "getqualitydesc", "getsamples", "getsampleusingtime", "gettsafteratevent", "gettsafterevent", "gettsatevent",
                  "gettsbeforeatevent", "gettsbeforeevent", "gettsbetweenevents", "resample", "setabstime", "setuniformtime") + _STATS
Collection.methods = ("addsampletocollection", "addts", "delsamplefromcollection", "removets", "gettimeseriesnames",
                      "settimeseriesnames", "getabstime", "getsampleusingtime", "resample", "setabstime")


def _undocumented(name):
    def f(nargout, *args):
        raise _no("%s of a timeseries or tscollection (use its Length, or its Data)" % name)
    return f


for _n in _STATS:
    overload(Series, _n)(_statistic(_n))
for _n in ("length", "size", "numel", "ndims", "isempty", "append", "filter", "plot"):
    overload(Series, _n)(_undocumented(_n))
    overload(Collection, _n)(_undocumented(_n))
