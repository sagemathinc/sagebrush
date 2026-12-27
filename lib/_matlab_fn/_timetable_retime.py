"""retime, synchronize, lag and isregular (tables_retime.py registers them).

Rules: MathWorks' pages of the four functions,
as far as extracts of them in a web search show it (the pages themselves couldn't be opened). What those leave open is refused, or said to be not confirmed where it is
decided here."""

import math

import numpy as np

import _matlab as _m
import _matlab_datetime as _dt
from _matlab import Cell, Char, Str, StrArr, ValueObj, _err
from _matlab_datetime import _MS_DAY, CalDuration, Datetime, Duration
from _matlab_fn._table_data import missing_mask
from _matlab_fn.tables_table import PER_VARIABLE, Table, caller_names, check_names, col_of, first_meta, height, rows_of, width
from _matlab_fn._timetable import (KINDS, EventTable, Labels, Timetable, a_timetable, calendar_days, column_of_times, day_step, is_regular, kind,
                                         like, made_step, month_step, months, raw, same_zone, slack)

# ------------------------------------------------------------------ rows of a variable, some of them missing


def is_cellstr(v):
    return type(v) is Cell and all(type(x) is Char and len(_m._dims(x)) == 2 and _m._dims(x)[0] <= 1 for x in v.a)


def missing_row(v, name):
    """one row of a variable's missing value"""
    d = (1,) + tuple(_m._dims(v)[1:])
    n = _m._prod(d)
    if type(v) in (Str, StrArr):
        return _m._strarr([None] * n, d)
    if is_cellstr(v):
        return Cell([Char("") for _ in range(n)], d)
    if isinstance(v, ValueObj) and hasattr(v, "missing") and type(v) is not Table:
        return v._like([v.fill] * n, d)
    if _m.class_(v) in ("double", "single") and type(v) is not _m.Sparse:
        return _m._box(np.full(_m._stored(d), np.nan, dtype=_m._arr(v).dtype))
    raise _err("The variable '%s' of type %s has no missing value for the rows without data: that is not supported in Sagebrush yet."
               % (name, _m.class_(v)))


def constant_row(v, c, name, what):
    """one row of a variable with every element c"""
    d = (1,) + tuple(_m._dims(v)[1:])
    if _m._isnumlike(v) and type(v) is not Char and _m._isnumlike(c) and type(c) is not Char:
        a = _m._arr(_m._B[_m.class_(v)].call(1, [c]))
        return _m._box(np.full(_m._stored(d), a.reshape(-1)[0], dtype=a.dtype))
    raise _err("%s for the variable '%s' of type %s is not supported in Sagebrush: only numbers are." % (what, name, _m.class_(v)))


def take(v, at, other):
    """the rows of v at these places, and where the place is None the row other() gives"""
    if None not in at:
        return rows_of(v, at)
    n = height(v)
    return rows_of(_m.vcat([v, other()]), [n if i is None else i for i in at])

# ------------------------------------------------------------------ the new row times

UNITS = {"yearly": "year", "quarterly": "quarter", "monthly": "month", "weekly": "week", "daily": "day", "hourly": "hour", "minutely": "minute",
         "secondly": "second"}
SIZES = {"day": _MS_DAY, "hour": 3600000.0, "minute": 60000.0, "second": 1000.0}


def rounding(*times):
    """how far a row time and the multiple of a step that it stands for can be apart: .3 and 3 times .1. (Half as much for
    datetimes, whose last place is a quarter of a microsecond)"""
    return slack(*times) / (2 if kind(times[0]) == "t" else 1)


def settled(x, y, off):
    """the times x, those that are one of the increasing times y but for the rounding as this one exactly"""
    if len(y) > 1:
        off = min(off, float(np.min(np.diff(y))) / 4)
    if not off or not len(y) or not len(x):
        return x
    # (the last one that isn't after x + off is the one, if any: they are further apart than that)
    near = y[np.maximum(np.searchsorted(y, x + off, side="right") - 1, 0)]
    return np.where(np.abs(near - x) <= off, near, x)


def multiples(size, lo, hi, up_lo, up_hi, off):
    """size times the whole numbers from lo/size to hi/size, each rounded down, or up.  size: a function of an array; off:
    how far a multiple can be off by rounding"""
    unit = float(size(np.ones(1))[0])

    def whole(x, up):
        q = x / unit
        near = np.floor(q + 0.5)
        if abs(x - float(size(np.array([near]))[0])) <= min(off, unit / 4):
            return near
        return np.ceil(q) if up else np.floor(q)
    a, b = whole(lo, up_lo), whole(hi, up_hi)
    with _m._made((1, int(b - a) + 1), 8):
        return size(np.arange(a, b + 1.0))


def stepped(times, xs, off, step, opts, name, bins):
    """row times at a unit of time, or at a TimeStep or SampleRate, that cover the times xs, known up to off: from the last
    one not after them to the first not before them; for bins only the left edges of those with a time in them, or the
    right ones"""
    lo, hi = float(xs.min()), float(xs.max())
    up_lo, up_hi = bins == "right", bins != "left"
    k = kind(times)
    if step == "regular":
        if ("TimeStep" in opts) == ("SampleRate" in opts):
            raise _err("%s: 'regular' needs a TimeStep or a SampleRate." % name)
        if "SampleRate" in opts:
            fs = opts["SampleRate"]
            if kind(fs) != "n" or _m._numel(fs) != 1 or not 0 < _m._scalar(fs) < np.inf:
                raise _err("%s: SampleRate must be one positive number." % name)
            fs = float(_m._scalar(fs))
            whole = 1.0 if k == "n" else 1000.0
            size = lambda i: i * whole / fs  # noqa: E731
        else:
            dt = opts["TimeStep"]
            if type(dt) is CalDuration and _m._numel(dt) == 1:
                unit = {(12.0, 0.0, 0.0): "yearly", (3.0, 0.0, 0.0): "quarterly", (1.0, 0.0, 0.0): "monthly", (0.0, 1.0, 0.0): "daily"}.get(tuple(dt.a[0].tolist()))
                if unit is None or k != "t":
                    raise _err("%s: this calendarDuration as TimeStep is not supported in Sagebrush: give the new row times." % name)
                return stepped(times, xs, off, unit, {}, name, bins)
            if _m._numel(dt) != 1 or kind(dt) != ("n" if k == "n" else "d") or not 0 < raw(dt)[0] < np.inf:
                raise _err("%s: TimeStep must be one positive %s." % (name, "number" if k == "n" else "duration"))
            one = float(raw(dt)[0])
            size = lambda i: i * one  # noqa: E731
        base = 0.0
        if k == "t":
            # (the times start at midnight: known for steps that divide the day)
            q = _MS_DAY / float(size(np.ones(1))[0])
            if abs(q - np.floor(q + 0.5)) > 1e-9 * q or q < 0.5:
                raise _err("%s: a time step that doesn't divide a day is not supported in Sagebrush for datetimes: give the new row times." % name)
            if times.tz is not None:
                return by_the_clock(times, size, xs, off, up_lo, up_hi, name, bins)
            base = float(np.floor(lo / _MS_DAY)) * _MS_DAY
        return like(times, base + multiples(size, lo - base, hi - base, up_lo, up_hi, off))
    unit = UNITS[step]
    if opts.get("TimeStep") is not None or opts.get("SampleRate") is not None:
        raise _err("%s: TimeStep and SampleRate go with 'regular', not '%s'." % (name, step))
    if k == "n" or k == "d" and unit not in SIZES:
        raise _err("%s: the time step '%s' is not supported in Sagebrush for %s row times." % (name, step, KINDS[k]))
    if k == "t" and times.tz is not None and unit in ("hour", "minute", "second"):
        return by_the_clock(times, lambda i: i * SIZES[unit], xs, off, up_lo, up_hi, name, bins)
    if unit in SIZES and (k != "t" or times.tz is None):
        return like(times, multiples(lambda i: i * SIZES[unit], lo, hi, up_lo, up_hi, off))

    # (the clock's midnights, and then the instants they are in the row times' zone)
    def instants(w):
        return _dt._zones.instant(w, times.tz, True)

    def edge(x, up):
        # (a time that is the next beginning but for its rounding is that one)
        x = float(settled(np.array([x]), instants(_dt.dateshift_(1, Datetime(_dt._zones.wall(np.array([x + off]), times.tz), (1, 1)),
                                                                 Char("start"), Char(unit)).a), off)[0])
        t = Datetime(_dt._zones.wall(np.array([x]), times.tz), (1, 1))
        down = _dt.dateshift_(1, t, Char("start"), Char(unit)).a
        return float((down if not up or instants(down)[0] == x else _dt.dateshift_(1, t, Char("start"), Char(unit), 1.0).a)[0])
    a, b = edge(lo, up_lo), edge(hi, up_hi)
    if unit in ("day", "week"):
        size = (7 if unit == "week" else 1) * _MS_DAY
        n = round((b - a) / size) + 1
        with _m._made((1, n), 8):
            # (a day that a zone left out has the next one's midnight)
            return like(times, np.unique(instants(a + size * np.arange(float(n)))))
    y, mo = (np.asarray(v, dtype=np.float64) for v in _dt._fields(np.array([a, b]))[:2])
    size = {"year": 12, "quarter": 3, "month": 1}[unit]
    n = int((12 * (y[1] - y[0]) + mo[1] - mo[0]) // size) + 1
    return like(times, instants(_dt._ms_of(np.full(n, y[0]), mo[0] + size * np.arange(n, dtype=np.float64), np.ones(n))))


def by_the_clock(times, size, xs, off, up_lo, up_hi, name, bins):
    """multiples for datetimes with a zone: of the time elapsed, counted from the midnight of the clock's day of the first
    of the times xs.  Refused where a change of the clock would make them, or the bin of one of xs, others by the clock"""
    zones, first = _dt._zones, np.array([xs.min()])
    midnight = float(_dt._day_of(zones.wall(first, times.tz))[0]) * _MS_DAY
    base = float(zones.instant(np.array([midnight]), times.tz, True)[0])
    out = base + multiples(size, float(xs.min()) - base, float(xs.max()) - base, up_lo, up_hi, off)
    one = float(size(np.ones(1))[0])

    def moved(t):
        """the steps that the clock is moved by at the instants t; and which of them aren't whole"""
        q = (zones.offsets(t, times.tz) * 1000.0 - (midnight - base)) / one
        return q, np.abs(q - np.floor(q + 0.5)) > 1e-9 * np.maximum(1.0, np.abs(q))
    bad = bool(np.any(moved(out)[1]))
    if bins and not bad:
        q, part = moved(xs)
        i, off = (xs[part] - base) / one, off / one
        near = np.floor(i + 0.5)
        i = np.where(np.abs(i - near) <= off, near, i)
        whole = np.floor if bins == "left" else np.ceil
        bad = bool(np.any(whole(i) != whole(i + q[part])))
    if bad:
        raise _err("%s: a time step across a change of the clock that isn't a whole number of steps is not supported in Sagebrush: give "
                   "the new row times, or a step of calendar days." % name)
    return like(times, out)

# ------------------------------------------------------------------ the methods

INTERPOLATE = ("linear", "spline", "pchip", "makima")
COPY = ("previous", "next", "nearest")
FILL = ("default", "fillwithmissing", "fillwithconstant")
GROUP = ("sum", "mean", "median", "mode", "prod", "min", "max", "count", "firstvalue", "lastvalue")


def method_of(v, name):
    """a method's name, or the function itself"""
    if _m.class_(v) == "function_handle":
        return v
    s = _m._text(v).lower() if _m._istext(v) else ""
    if s not in INTERPOLATE + COPY + FILL + GROUP:
        raise _err("%s: the method must be one of %s, or a function handle." % (name, ", ".join(FILL + COPY + INTERPOLATE + GROUP)))
    return s


def split_args(name, args):
    """(the arguments before the options, {option: value})"""
    known = {k.lower(): k for k in ("TimeStep", "SampleRate", "Constant", "EndValues", "IncludedEdge")}
    at = next((i for i, a in enumerate(args) if _m._istext(a) and (_m._text(a) or "").lower() in known), len(args))
    rest = args[at:]
    if len(rest) % 2 or any(not _m._istext(a) or (_m._text(a) or "").lower() not in known for a in rest[::2]):
        raise _err("%s: the options are %s, each with its value." % (name, ", ".join(known.values())))
    return list(args[:at]), {known[_m._text(a).lower()]: b for a, b in zip(rest[::2], rest[1::2])}


class Plan:
    """how the rows of one or more timetables become those of the new row times"""

    def __init__(self, name, method, opts):
        self.name, self.method, self.opts = name, method, opts
        self.off = 0.0  # (how far an old row time can be from the new one that it is, by rounding: 0 for new times that are given)
        self.groups = type(method) is not str or method in GROUP
        edge = _m._text(opts["IncludedEdge"]).lower() if "IncludedEdge" in opts and _m._istext(opts["IncludedEdge"]) else "left"
        if edge not in ("left", "right") or "IncludedEdge" in opts and not _m._istext(opts["IncludedEdge"]):
            raise _err("%s: IncludedEdge must be 'left' or 'right'." % name)
        self.edge = edge if self.groups else None
        if "IncludedEdge" in opts and not self.groups:
            raise _err("%s: IncludedEdge goes with a method for the rows in a bin of time." % name)
        if "Constant" in opts and method != "fillwithconstant":
            raise _err("%s: Constant goes with the method 'fillwithconstant'." % name)
        self.constant = self.scalar("Constant", 0.0)
        end = opts.get("EndValues")
        self.end = None if end is None or _m._istext(end) and _m._text(end).lower() == "extrap" else self.scalar("EndValues", None)
        if end is not None and method not in INTERPOLATE + COPY:
            raise _err("%s: EndValues goes with a method that copies or interpolates." % name)

    def scalar(self, key, other):
        v = self.opts.get(key, other)
        if v is not other and (not _m._isnumlike(v) or _m._numel(v) != 1):
            raise _err("%s: %s must be one number in Sagebrush." % (self.name, key))
        return v

    def check(self, x):
        if not np.isfinite(x).all():
            raise _err("%s of a timetable with missing or infinite row times is not supported in Sagebrush: remove those rows with rmmissing." % self.name)

    def variables(self, tt, y):
        """tt's variables at the new row times y"""
        own = raw(tt.times)
        self.check(own)
        x = settled(own, y, self.off)
        if self.groups:
            return self.binned(tt, x, y)
        if type(self.method) is str and self.method in INTERPOLATE:
            return [self.ends(self.interpolated(v, n, own, y), v, n, x, y) for v, n in zip(tt.vars, tt.names)]
        if self.method in COPY and np.any(np.diff(own) < 0) and np.any(np.diff(own) > 0):
            raise _err("%s: '%s' needs a timetable that is sorted by its row times: use sortrows first." % (self.name, self.method))
        order = np.argsort(x, kind="stable")
        s = x[order]
        n = len(s)
        before = np.searchsorted(s, y, side="right") - 1
        after = np.searchsorted(s, y, side="left")
        m = self.method
        if m == "previous":
            at = [int(i) if i >= 0 else None for i in before]
        elif m == "next":
            at = [int(i) if i < n else None for i in after]
        elif m == "nearest":
            if not n:
                raise _err("%s: 'nearest' needs a row." % self.name)
            at = [self.nearer(s, float(t), int(p), int(q)) for t, p, q in zip(y, before, after)]
        else:
            at = [int(i) if i < n and s[i] == t else None for i, t in zip(after, y)]
        at = [None if i is None else int(order[i]) for i in at]
        out = []
        for v, name in zip(tt.vars, tt.names):
            other = (lambda: constant_row(v, self.constant, name, "Constant")) if m == "fillwithconstant" else lambda: missing_row(v, name)
            new = take(v, at, other)
            if m == "fillwithconstant":
                new = self.no_gaps(new, name)
            out.append(self.ends(new, v, name, x, y))
        return out

    def no_gaps(self, v, name):
        """v, whose own missing values become the constant too (retime's and synchronize's pages, since R2021a)"""
        gone = _m._arr(missing_mask(v, name, None))
        if not gone.any():
            return v
        c = _m._arr(constant_row(v, self.constant, name, "Constant")).reshape(-1)[0]
        a = np.array(_m._arr(v), dtype=np.result_type(_m._arr(v), c))
        a[gone.reshape(a.shape)] = c
        return _m._box(a)

    def nearer(self, s, t, p, q):
        if p < 0:
            return q
        if q >= len(s):
            return p
        a, b = t - s[p], s[q] - t
        if p != q and a == b:
            raise _err("%s: a new row time is as near to one row as to another, and which of them 'nearest' takes is not known in Sagebrush." % self.name)
        return p if a <= b else q

    def ends(self, new, v, name, x, y):
        """new with EndValues in the rows outside the range of the old times"""
        if self.end is None or not len(x):
            return new
        n = height(new)
        return take(new, [None if t < x.min() or t > x.max() else i for i, t in enumerate(y[:n])], lambda: constant_row(v, self.end, name, "EndValues"))

    def interpolated(self, v, name, x, y):
        if len(x) < 2 or np.any(np.diff(x) <= 0):
            raise _err("%s: '%s' needs at least two rows, with row times that increase and are all different." % (self.name, self.method))
        if _m.class_(v) not in ("double", "single") or type(v) is _m.Sparse:
            raise _err("%s: '%s' of the variable '%s' of type %s is not supported in Sagebrush." % (self.name, self.method, name, _m.class_(v)))
        if not np.isfinite(_m._arr(v)).all():
            raise _err("%s: '%s' of the variable '%s' with NaN or Inf in it is not supported in Sagebrush: use fillmissing first."
                       % (self.name, self.method, name))
        if len(_m._dims(v)) > 2:
            raise _err("%s: interpolation of a variable with more than two dimensions is not supported in Sagebrush." % self.name)
        if not len(y):
            return rows_of(v, [])
        # (from the first time on: the differences are exact, and the numbers small)
        at, to = (_m._box((t - x[0]).reshape(1, -1)) for t in (x, y))
        cols = [_m._B["interp1"].call(1, [at, col_of(v, j), to, Char(self.method), Char("extrap")]) for j in range(width(v))]
        return _m.hcat(cols) if len(cols) > 1 else cols[0]

    # -------------------------------------------------------------- bins

    def binned(self, tt, x, y):
        if len(y) and np.any(np.diff(y) <= 0):
            raise _err("%s: the new row times must increase for a method that takes the rows in a bin of time." % self.name)
        order = np.argsort(x, kind="stable")
        s = x[order]
        if self.edge == "left":
            b = np.searchsorted(y, s, side="right") - 1
        else:
            b = np.searchsorted(y, s, side="left")
        rows = [[] for _ in y]
        for i, j in zip(order.tolist(), b.tolist()):
            if 0 <= j < len(y):
                rows[j].append(i)
        return [self.by_function(v, n, rows) if type(self.method) is not str else self.by_name(v, n, rows) for v, n in zip(tt.vars, tt.names)]

    def by_function(self, v, name, rows):
        out = []
        for k in rows:
            if not k:
                raise _err("%s: a function for a bin of time without rows is not supported in Sagebrush." % self.name)
            r = _m.paren(self.method, [rows_of(v, k)], 1)
            if height(r) != 1:
                raise _err("%s: the function must return one row for each bin of time." % self.name)
            out.append(r)
        return _m.vcat(out) if len(out) != 1 else out[0]

    def by_name(self, v, name, rows):
        if len(_m._dims(v)) > 2:
            raise _err("%s: '%s' of a variable with more than two dimensions is not supported in Sagebrush." % (self.name, self.method))
        cols = [self.one_column(col_of(v, j) if width(v) > 1 else v, name, rows) for j in range(width(v))]
        return _m.hcat(cols) if len(cols) > 1 else cols[0]

    def one_column(self, v, name, rows):
        """each bin's value, of the elements that aren't missing"""
        m = self.method
        if type(v) in (Str, StrArr):
            xs = _m._strings_of(v)
            gone = [s is None for s in xs]
        elif is_cellstr(v):
            xs = [_m._text(s) for s in v.a]
            gone = [s == "" for s in xs]
        elif isinstance(v, ValueObj) and hasattr(v, "missing") and v.a.ndim == 1:
            xs, gone = v.a.tolist(), v.missing().tolist()
        elif _m._isnumlike(v) and type(v) not in (Char, _m.Sparse) and _m._arr(v).dtype.kind != "c":
            xs = _m._arr(v).reshape(-1).tolist()
            gone = [s != s for s in xs]
        else:
            raise _err("%s: '%s' of the variable '%s' of type %s is not supported in Sagebrush." % (self.name, m, name, _m.class_(v)))
        rows = [[i for i in k if not gone[i]] for k in rows]
        if m == "count":
            return column([float(len(k)) for k in rows])
        if m in ("firstvalue", "lastvalue"):
            return take(v, [(k[0] if m == "firstvalue" else k[-1]) if k else None for k in rows], lambda: missing_row(v, name))
        if m in ("min", "max", "mode"):
            if type(v) in (Str, StrArr, Cell):
                raise _err("%s: '%s' of the variable '%s' of type %s is not supported in Sagebrush." % (self.name, m, name, _m.class_(v)))
            pick = {"min": lambda k: min(k, key=lambda i: xs[i]), "max": lambda k: max(k, key=lambda i: xs[i]), "mode": lambda k: most(xs, k)}[m]
            return take(v, [pick(k) if k else None for k in rows], lambda: missing_row(v, name))
        if _m.class_(v) not in ("double", "single"):
            raise _err("%s: '%s' of the variable '%s' of type %s is not supported in Sagebrush." % (self.name, m, name, _m.class_(v)))
        f = {"sum": total, "prod": lambda s: math.prod(s, start=1.0), "mean": lambda s: total(s) / len(s) if s else np.nan,
             "median": lambda s: middle(sorted(s)) if s else np.nan}[m]
        return column([f([xs[i] for i in k]) for k in rows], _m._arr(v).dtype)


def column(xs, dtype=np.float64):
    return _m._box(np.array(xs, dtype=dtype).reshape(1, -1))


def total(s):
    """the sum, rounded once"""
    try:
        return math.fsum(s)
    except (OverflowError, ValueError):
        return float(sum(s))


def middle(s):
    n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def most(xs, k):
    """the place of the most frequent value, the smallest of those that are equally frequent"""
    at = {}
    for i in k:
        at.setdefault(xs[i], []).append(i)
    return min(at.items(), key=lambda e: (-len(e[1]), e[0]))[1][0]


def same_precision(name, times, new):
    """refuses numeric row times, one single and the other double, of which some are the same only once rounded to single"""
    if _m.class_(times) == _m.class_(new):
        return
    x, y = (raw(times), raw(new)) if _m.class_(times) == "single" else (raw(new), raw(times))
    with np.errstate(over="ignore"):
        r = y.astype(np.float32).astype(np.float64)
    if np.any(np.isin(r[r != y], x)):
        raise _err("%s: row times that are single for the one and double for the other, and the same only when rounded to single, are not "
                   "supported in Sagebrush: convert them to one class first." % name)


def new_times(plan, tts, spec, name):
    """the row times that a step, or a vector of times, says"""
    first = tts[0].times
    if _m._istext(spec):
        s = (_m._text(spec) or "").lower()
        if s != "regular" and s not in UNITS:
            raise _err("%s: the new row times must be a vector of times, 'regular', or one of %s." % (name, ", ".join(UNITS)))
        xs = np.concatenate([raw(t.times) for t in tts])
        plan.check(xs)
        if not len(xs):
            raise _err("%s of a timetable without rows is not supported in Sagebrush for a time step." % name)
        plan.off = rounding(*(t.times for t in tts))
        times = stepped(first, xs, plan.off, s, plan.opts, name, plan.edge)
        if np.any(np.diff(raw(times)) <= 0):
            raise _err("%s: the time step is too small for row times of this size: the new ones would not all be different." % name)
        # (a row that is taken over keeps its time: .3, not 3 times .1)
        if kind(first) != "t":
            old = xs if np.all(np.diff(xs) > 0) else np.unique(xs)
            times = like(times, settled(raw(times), old, plan.off))
        return times
    if "TimeStep" in plan.opts or "SampleRate" in plan.opts:
        raise _err("%s: TimeStep and SampleRate go with 'regular'." % name)
    times = column_of_times(spec, name + ": the new row times")
    if kind(times) != kind(first):
        raise _err("%s: the new row times must be %s values, as the timetable's are." % (name, KINDS[kind(first)]))
    same_zone(times, *(t.times for t in tts))
    if kind(times) == "n":
        for t in tts:
            same_precision(name, t.times, times)
    y = raw(times)
    if not np.isfinite(y).all() or np.any(np.diff(y) <= 0):
        raise _err("%s: the new row times must be finite, all different and in ascending order." % name)
    if plan.groups:
        for t in tts:
            x = raw(t.times)
            if len(x) and len(y) and (x.max() > y[-1] if plan.edge == "left" else x.min() < y[0]):
                raise _err("%s: rows %s row time are in no bin that its page describes, which is not supported in Sagebrush: add a new row time."
                           % (name, "after the last new" if plan.edge == "left" else "before the first new"))
    return times


def plain(name, tt):
    a_timetable(name, tt)
    if type(tt) is EventTable:
        raise _err("%s of an eventtable is not supported in Sagebrush yet." % name)
    return tt


def retime_(tt, *args):
    """retime(TT, newTimeStep or newTimes, method, Name=Value): the data at new row times, filled, interpolated or taken
    together in bins of time"""
    plain("retime", tt)
    lead, opts = split_args("retime", args)
    if not 1 <= len(lead) <= 2:
        raise _err("retime: give the new time step or the new row times, and then a method.")
    plan = Plan("retime", method_of(lead[1], "retime") if len(lead) == 2 else "default", opts)
    times = new_times(plan, [tt], lead[0], "retime")
    vars = plan.variables(tt, raw(times))
    return Timetable(vars, list(tt.names), height(times), times, tt.dims, tt.copy().meta)

# ------------------------------------------------------------------ synchronize


def basis(tts, how):
    """the row times of a basis's name"""
    xs = [raw(t.times) for t in tts]
    if how in ("first", "last"):
        t = tts[0 if how == "first" else -1].times
        if np.any(np.diff(raw(t)) <= 0):
            raise _err("synchronize: the row times of the %s timetable must be all different and in ascending order to be the new ones." % how)
        return _m.cp(t) if how == "first" else like(tts[0].times, raw(t))
    if how == "intersection":
        out = sorted(set(xs[0].tolist()).intersection(*(x.tolist() for x in xs[1:])))
    else:
        out = sorted(set(np.concatenate(xs).tolist()))
        if how == "commonrange":
            if any(not len(x) for x in xs):
                out = []
            else:
                lo, hi = max(x.min() for x in xs), min(x.max() for x in xs)
                out = [x for x in out if lo <= x <= hi]
    return like(tts[0].times, out)


def synchronize_(*args):
    """synchronize(TT1, ..., TTN, newTimeBasis, newTimeStep or newTimes, method, Name=Value): all their variables, at the
    same row times"""
    said = caller_names()
    n = next((i for i, a in enumerate(args) if not isinstance(a, Timetable)), len(args))
    tts = [plain("synchronize", t) for t in args[:n]]
    if n < 2:
        raise _err("synchronize: the first inputs must be two or more timetables.")
    if len({kind(t.times) for t in tts}) > 1:
        raise _err("synchronize: the timetables must all have row times of the same type.")
    same_zone(*(t.times for t in tts))
    lead, opts = split_args("synchronize", args[n:])
    if len(lead) > 2:
        raise _err("synchronize: after the timetables come the new row times and then a method.")
    plan = Plan("synchronize", method_of(lead[1], "synchronize") if len(lead) == 2 else "default", opts)
    for t in tts:
        plan.check(raw(t.times))
    how = (_m._text(lead[0]) or "").lower() if lead and _m._istext(lead[0]) else "union" if not lead else ""
    if how and kind(tts[0].times) == "n" and len({_m.class_(t.times) for t in tts}) > 1:
        raise _err("synchronize: which class the new row times have when some timetables' are single and others' double is not known in "
                   "Sagebrush: convert them to one class first, or give the new row times.")
    if how in ("union", "intersection", "commonrange", "first", "last"):
        if "TimeStep" in opts or "SampleRate" in opts:
            raise _err("synchronize: TimeStep and SampleRate go with 'regular'.")
        times = basis(tts, how)
        if plan.groups:
            # (the same question of rows outside the bins as for a vector of times)
            new_times(plan, tts, times, "synchronize")
    else:
        times = new_times(plan, tts, lead[0], "synchronize")
    y = raw(times)
    count = {}
    for t in tts:
        for x in t.names:
            count[x] = count.get(x, 0) + 1
    vars, names = [], []
    meta = {p: [] for p in PER_VARIABLE if any(t.meta.get(p) for t in tts)}
    for i, t in enumerate(tts):
        own = said[i] if i < len(said) else ""
        if not own and any(count[x] > 1 for x in t.names):
            raise _err("synchronize: timetables with a variable name in common must be given as variables, whose names are then added to it, in Sagebrush.")
        vars += plan.variables(t, y)
        names += ["%s_%s" % (x, own) if count[x] > 1 else x for x in t.names]
        for p in meta:
            meta[p] += t.meta.get(p) or [""] * len(t.names)
    out = first_meta(tts, Table(vars, names, height(times), None, tts[0].dims, meta))
    check_names(names, len(names), tts[0].dims)
    return Timetable(vars, names, height(times), times, tts[0].dims, out.meta)

# ------------------------------------------------------------------ isregular, lag

CALENDAR = ("years", "quarters", "months", "weeks", "days")


def calendar_step(t, unit):
    """datetimes' step in a calendar unit, a whole number of them, as a calendarDuration; None without one"""
    if unit in ("endofmonth", "endofquarter"):
        n = month_step(t, True)
        y, mo, d = (np.asarray(v, dtype=np.float64) for v in _dt._fields(_dt._wall(t))[:3]) if n else (np.zeros(0),) * 3
        if not n or np.any(d != np.asarray(_dt._days_in_month(y, mo))) or unit == "endofquarter" and (n % 3 or np.any(mo % 3)):
            return None
        return months(n)
    if unit in ("weeks", "days"):
        n = day_step(t)
        return None if n is None or unit == "weeks" and n % 7 else calendar_days(n)
    n = month_step(t)
    return None if n is None or n % {"years": 12, "quarters": 3, "months": 1}[unit] else months(n)


def isregular_(nargout, a, unit=None):
    """[tf, dt] = isregular(TT or times, unit): whether the times go by one step, of time or of a calendar unit"""
    if isinstance(a, Timetable):
        times, step = a.times, made_step(a)
    elif type(a) in (Datetime, Duration):
        times, step = column_of_times(a, "isregular: the times"), None
    else:
        raise _err("isregular: the input must be a timetable, or a datetime or duration vector, not %s." % _m.class_(a))
    how = "time" if unit is None else _m._text(unit).lower() if _m._istext(unit) else ""
    if how not in CALENDAR + ("time", "endofmonth", "endofquarter"):
        raise _err("isregular: the unit must be 'time', %s, 'endofmonth' or 'endofquarter'." % ", ".join("'%s'" % u for u in CALENDAR))
    x = raw(times)
    if len(x) < 2:
        raise _err("isregular of fewer than two times is not supported in Sagebrush: its page doesn't say what they are.")
    if how == "time":
        dt = is_regular(times)
        tf = dt is not None
        if tf and step is not None and kind(step) == kind(times).replace("t", "d"):
            dt = _m.cp(step)
        elif kind(times) == "n":
            dt = float("nan") if dt is None else dt
        else:
            dt = Duration([np.nan if dt is None else dt], (1, 1), times.fmt if type(times) is Duration else None)
    else:
        if type(times) is not Datetime:
            raise _err("isregular: a calendar unit goes with datetimes.")
        dt = calendar_step(times, how) if np.isfinite(x).all() else None
        tf = dt is not None
        dt = dt or CalDuration(np.full((1, 3), np.nan), (1, 1))
    return [tf, dt] if nargout > 1 else tf


def lag_(tt, by=1.0):
    """lag(TT, n or dt): the data moved n rows, or the time dt, down over the same row times, which must be regular"""
    plain("lag", tt)
    x = raw(tt.times)
    step = is_regular(tt.times)
    t = tt.times
    if type(by) is Labels:
        by = by.v
        if kind(t) != "n" or _m._numel(by) != 1:
            raise _err("lag: labels holds one number, for a timetable whose row times are numbers.")
        n = whole(raw(by)[0], step)
    elif type(by) is Duration and len(by.a) == 1:
        if kind(t) == "n":
            raise _err("lag: a duration doesn't move row times that are numbers.")
        n = whole(by.a[0], step)
    elif type(by) is CalDuration and _m._numel(by) == 1:
        m, d, ms = by.a[0].tolist()
        if kind(t) != "t" or ms or m and d:
            raise _err("lag: a calendarDuration of months or of days moves datetimes; another one is not supported in Sagebrush.")
        s = month_step(t) if m else day_step(t)
        n = whole(m or d, s)
        step = s
    elif _m._isnumlike(by) and _m._numel(by) == 1 and type(by) is not Char:
        n = float(_m._scalar(by))
        if n != np.floor(n) or np.isinf(n):
            raise _err("lag: the number of rows must be a whole number.")
        if step is None and kind(t) == "t":
            step = month_step(t) or day_step(t)
        if step is None:
            irregular()
    else:
        raise _err("lag: the second input must be a number of rows, a duration or a calendarDuration.")
    if step < 0:
        raise _err("lag of a timetable whose row times decrease is not supported in Sagebrush: sort it first.")
    at = [int(i - n) if 0 <= i - n < tt.n else None for i in range(tt.n)]
    vars = [take(v, at, lambda: missing_row(v, name)) for v, name in zip(tt.vars, tt.names)]
    return tt.copy().with_vars(vars)


def irregular():
    raise _err("lag: the row times must be regular, going by one time step: use retime first, or give a calendarDuration for calendar steps.")


def whole(by, step):
    """how many steps by is"""
    if step is None:
        irregular()
    q = by / step
    if not np.isfinite(q) or abs(q - np.floor(q + 0.5)) > 1e-9 * max(1.0, abs(q)):
        raise _err("lag: the time to move by must be a multiple of the timetable's time step.")
    return float(np.floor(q + 0.5))
