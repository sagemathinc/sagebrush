"""timetable: the class, its display and properties, the subscripts for its rows (timerange, withtol, labels), the
conversions, and the comparisons of ranges of row times (tables_timetable.py registers the functions).

A Timetable is a Table (tables_table.py) with a column of times instead of row names: datetimes, durations or numbers.
lib/_matlab_fn/_timetable_retime.py has retime, synchronize, lag and isregular, and _timetable_calls.py the timetable's own
versions of functions that exist for arrays and tables.

Rules: what MathWorks' pages of the functions say,
as far as extracts of them in a web search show it (the pages themselves couldn't be opened). Where they leave something open it is refused, or said to be not
confirmed where it is decided here."""

import numpy as np

import _matlab as _m
import _matlab_datetime as _dt
from _matlab import COLON, Cell, Char, Str, StrArr, ValueObj, _err
from _matlab_datetime import _MS_DAY, CalDuration, Datetime, Duration
from _matlab_fn.tables_table import (PER_VARIABLE, Properties, Table, caller_names, centered, check_dims, check_names, column, flag, height,
                                     horzcat, initial, number_text, options, rows_of, texts, vertcat)

# ------------------------------------------------------------------ row times


def raw(times):
    """row times as numbers: milliseconds (datetimes since 1970), or the numbers themselves"""
    return times.a if isinstance(times, ValueObj) else np.asarray(_m._arr(times), dtype=np.float64).reshape(-1)


def kind(times):
    """t datetime, d duration, n number, None anything else"""
    if type(times) is Datetime:
        _dt._own_clock(times, "A timetable or isregular with")
        return "t"
    if type(times) is Duration:
        return "d"
    if type(times) in (float, np.ndarray) and _m.class_(times) in ("double", "single") and _m._arr(times).dtype.kind == "f":
        return "n"
    return None


KINDS = {"t": "datetime", "d": "duration", "n": "numeric"}


def same_zone(*all):
    """refuses datetimes of which some have a time zone and others none: their numbers don't compare"""
    for t in all[1:]:
        if type(t) is type(all[0]) is Datetime:
            _dt._alike(all[0], t)


def like(times, values):
    """a column of these numbers, of the kind, class and format of times"""
    values = np.asarray(values, dtype=np.float64).reshape(-1)
    if isinstance(times, ValueObj):
        return times._like(values, (len(values), 1))
    return _m._box(values.reshape(1, -1).astype(_m._arr(times).dtype))


def column_of_times(v, what):
    """a vector of times as a column"""
    if kind(v) is None:
        raise _err("%s must be a datetime, duration, or real double or single vector, not %s." % (what, _m.class_(v)))
    d = _m._dims(v)
    if len(d) > 2 or (1 not in d and _m._numel(v)):
        raise _err("%s must be a vector." % what)
    if isinstance(v, ValueObj):
        return v._like(v.a, (len(v.a), 1))
    return _m._box(_m._arr(v).reshape(1, -1).copy())


def slack(*all):
    """how far row times can be off by rounding: four units in the last place of the largest, in the class they have"""
    out = 0.0
    for t in all:
        a = np.abs(t.a if isinstance(t, ValueObj) else _m._arr(t)).reshape(-1)
        a = a[np.isfinite(a)]
        if a.size:
            out = max(out, 4 * float(np.spacing(a.max())))
    return out


def is_regular(times):
    """the step of row times that go up or down by one step, up to the rounding of their last places; None without one"""
    x = raw(times)
    n = len(x)
    if n < 2 or not np.isfinite(x).all():
        return None
    step = float((x[-1] - x[0]) / (n - 1))
    off = slack(times)
    if abs(step) <= off or np.max(np.abs(x - (x[0] + step * np.arange(n)))) > off:
        return None
    return step


def month_step(t, clamped=False):
    """the whole number of months between datetimes at the same day of the month and time of day; None without one.
    Days at different month ends (31 January, 29 February) are neither: refused, unless clamped asks for them"""
    a = _dt._wall(t)
    if len(a) < 2 or not np.isfinite(a).all():
        return None
    y, mo, d = (np.asarray(v, dtype=np.float64) for v in _dt._fields(a)[:3])
    gaps = np.diff(12 * y + mo)
    if gaps[0] == 0 or np.any(gaps != gaps[0]) or not same_clock(t):
        return None
    if np.any(d != d[0]):
        last = np.asarray(_dt._days_in_month(y, mo), dtype=np.float64)
        if np.all(d == last):
            if clamped:
                return float(gaps[0])
            raise _err("Whether times at the last days of months of different lengths have a step in months is not known in Sagebrush: "
                       "use isregular(tt,'endofmonth').")
        return None
    return float(gaps[0])


def same_clock(t):
    """whether datetimes are all at the first one's time of day, or, where the clock skips it, at the time that stands for it"""
    a = _dt._wall(t)
    day = _dt._day_of(a)
    if t.tz is None:
        return not np.any(np.mod(a, _MS_DAY) != np.mod(a[0], _MS_DAY))
    return bool(np.all(_dt._zones.instant(day * _MS_DAY + (a[0] - day[0] * _MS_DAY), t.tz) == t.a))


def day_step(t):
    """the whole number of days between the datetimes, by the clock where they have a zone; None without one"""
    if t.tz is not None:
        if len(t.a) < 2 or not np.isfinite(t.a).all():
            return None
        gaps = np.diff(_dt._day_of(_dt._wall(t)))
        return float(gaps[0]) if gaps[0] and np.all(gaps == gaps[0]) and same_clock(t) else None
    step = is_regular(t)
    return None if step is None or np.mod(step, _MS_DAY) else step / _MS_DAY


def months(n):
    return CalDuration(np.array([[n, 0.0, 0.0]]), (1, 1))


def calendar_days(n):
    return CalDuration(np.array([[0.0, n, 0.0]]), (1, 1))


def generated(n, opts, name, plain=False):
    """(n row times from SampleRate or TimeStep, and StartTime; the step they were made with).  plain: a start left out has
    the default format, as table2timetable's page shows, not the step's"""
    if "SampleRate" in opts and "TimeStep" in opts:
        raise _err("%s: give a SampleRate or a TimeStep, not both." % name)
    start = opts.get("StartTime")
    if start is not None and (kind(start) is None or _m._numel(start) != 1):
        raise _err("%s: StartTime must be one datetime, duration or number." % name)
    k = np.arange(n, dtype=np.float64)
    if "SampleRate" in opts:
        fs = opts["SampleRate"]
        if kind(fs) != "n" or _m._numel(fs) != 1 or not 0 < _m._scalar(fs) < np.inf:
            raise _err("%s: SampleRate must be one positive number." % name)
        fs = float(_m._scalar(fs))
        if start is None:
            start = Duration([0.0], (1, 1), "s")
        if kind(start) == "n":
            return like(start, raw(start)[0] + k / fs), 1.0 / fs
        return like(start, raw(start)[0] + k * 1000.0 / fs), Duration([1000.0 / fs], (1, 1), "s")
    dt = opts["TimeStep"]
    if type(dt) is not CalDuration and kind(dt) not in ("d", "n") or _m._numel(dt) != 1:
        raise _err("%s: TimeStep must be one duration, calendarDuration or number." % name)
    if type(dt) is CalDuration:
        if start is None or kind(start) != "t":
            raise _err("%s: a TimeStep that is a calendarDuration needs a StartTime that is a datetime." % name)
        if not np.isfinite(dt.a).all() or not dt.a.any():
            raise _err("%s: TimeStep must be finite and not zero." % name)
        return like(start, _dt._add_cal(np.full(n, start.a[0]), dt.a[0][None, :] * k[:, None], 1.0, dt.method, start.tz)), dt
    step = float(raw(dt)[0])
    if not np.isfinite(step) or step == 0:
        raise _err("%s: TimeStep must be finite and not zero." % name)
    if start is None:
        start = Duration([0.0], (1, 1), None if plain else dt.fmt) if kind(dt) == "d" else 0.0
    if (kind(start) == "n") != (kind(dt) == "n"):
        raise _err("%s: StartTime and TimeStep must both be numbers, or both times." % name)
    # (the format of the row times is StartTime's, as a sum's is its first operand's: not confirmed where the two differ)
    return like(start, raw(start)[0] + k * step), dt

# ------------------------------------------------------------------ the class


class Timetable(Table):
    """times: a column of row times; step: what TimeStep or SampleRate made them with, None when they were given. The times
    can have changed since (T.Time(2) = ... works on the column itself), so step is read only through made_step"""
    __slots__ = ("times", "step")
    mclass = "timetable"

    def __init__(self, vars, names, n, times, dims=("Time", "Variables"), meta=None, step=None):
        Table.__init__(self, vars, names, n, None, dims, meta)
        self.times, self.step = times, step

    def like(self, t, times, step=None):
        """the timetable of a table's variables and metadata, with these row times"""
        return Timetable(t.vars, t.names, t.n, times, self.dims, t.meta, step)

    def body(self, numbered=False):
        """the table of the variables; numbered: with the rows' numbers as names, which a selection of rows keeps"""
        return Table(self.vars, list(self.names), self.n, ["%d" % i for i in range(self.n)] if numbered else None, self.dims, self.meta)

    def copy(self):
        return self.like(Table.copy(self), _m.cp(self.times), self.step)

    def with_vars(self, vars, names=None, n=None, rows=None):
        t = Table.with_vars(self, vars, names, n, None)
        if t.n != self.n:
            raise _err("This operation on a timetable is not supported in Sagebrush yet.")
        return self.like(t, _m.cp(self.times), self.step)

    def brief(self, in_cell):
        return ("%s %s" if in_cell else "[%s %s]") % (_m._dimstr(self.shape), self.mclass)

    # -------------------------------------------------------------- rows

    def row_places(self, sub, new=False):
        if type(sub) in (TimeRange, WithTol):
            k, names = sub.rows(self.times), []
        elif sub is not COLON and not (type(sub) is Char and sub.text() == ":") and (
                type(sub) in (Datetime, Duration, Labels, Char, Str, StrArr, Cell)):
            k, names = self.matching(sub, new)
        else:
            k, names = Table.row_places(self, sub, True)[0] if new else Table.row_places(self, sub), []
        return (k, names) if new else k

    def matching(self, sub, new):
        """the rows whose times are those of sub, in sub's order: no row where there is none. For an assignment, new rows
        for the times that no row has"""
        want = same_kind(sub, self.times)
        at = {}
        for i, x in enumerate(raw(self.times).tolist()):
            at.setdefault(x, []).append(i)
        out, fresh = [], []
        for x in raw(want).tolist():
            if x != x:
                raise _err("A missing time can't be used as a timetable's row subscript in Sagebrush: use ismissing of the row times.")
            if x not in at and new:
                at[x] = [self.n + len(fresh)]
                fresh.append(x)
            out += at.get(x, [])
        return out, fresh

    def select(self, k, c):
        return self.like(Table.select(self.body(), k, c), rows_of(self.times, k), self.step if k is None else None)

    def delete(self, args):
        r, c = self.two(args)
        k = self.row_places(r)
        n = self.n
        Table.delete(self, [COLON if k is None else numbers(k), c])
        if self.n != n:
            gone = set(k)
            self.times, self.step = rows_of(self.times, [i for i in range(n) if i not in gone]), None
        return self

    def empty(self):
        raise _err("A new timetable can't be made by an assignment to some of its rows in Sagebrush: use timetable.")

    def targets(self, args, ncols):
        r, c = self.two(args)
        k, fresh = self.row_places(r, True)
        if k is not None and any(i >= self.n + len(fresh) for i in k):
            raise _err("Adding a row to a timetable by its number is not supported in Sagebrush, as its time isn't known: use the new row's time "
                       "as the subscript.")
        k, c, _, names = Table.targets(self, [COLON if k is None else numbers(k), c], ncols)
        return k, c, fresh, names

    def put(self, k, c, new_rows, names, parts):
        Table.put(self, k, c, [], names, parts)
        if new_rows:
            self.times, self.step = like(self.times, np.concatenate([raw(self.times), np.array(new_rows)])), None
        return self

    def set_paren(self, args, v):
        return Table.set_paren(self, args, v.body() if isinstance(v, Timetable) else v)

    # -------------------------------------------------------------- dots

    def getprop(self, name):
        if self.var_index(name) is None:
            if name == "Properties":
                return TimetableProperties(self)
            if name == self.dims[0]:
                return self.times
        return Table.getprop(self, name)

    def setprop(self, name, v):
        if name == "Properties":
            if type(v) is not TimetableProperties or v.t is not self:
                raise _err("Assigning all of a timetable's Properties at once is not supported in Sagebrush yet: assign them one by one.")
            return self
        if self.var_index(name) is None and name == self.dims[0]:
            return self.set_times(v)
        if type(v) is not _m._NullAssign and not self.n and height(v):
            raise _err("To assign to or create a variable in a timetable, the number of rows must match the height of the timetable.",
                       "MATLAB:table:RowDimensionMismatch")
        return Table.setprop(self, name, v)

    def set_times(self, v, step=None):
        if type(v) is _m._NullAssign:
            raise _err("A timetable's row times can't be removed: use timetable2table(tt,ConvertRowTimes=false).")
        times = column_of_times(v, "A timetable's row times")
        if height(times) != self.n:
            raise _err("The number of row times (%d) must equal the number of rows of the timetable (%d)." % (height(times), self.n))
        self.step = step if step is not None or not np.array_equal(raw(times), raw(self.times)) or kind(times) != kind(self.times) else self.step
        self.times = times
        return self

    # -------------------------------------------------------------- joining, comparing, operators

    def join(self, vals, dim):
        vals = [v for v in vals if not _m._isempty_double(v)]
        if any(type(v) is not type(self) for v in vals):
            raise _err("Concatenating a %s with a %s is not supported in Sagebrush yet."
                       % (self.mclass, next(_m.class_(v) for v in vals if type(v) is not type(self))))
        first = vals[0]
        if any(kind(v.times) != kind(first.times) for v in vals):
            raise _err("Timetables being concatenated must all have row times of the same type.")
        same_zone(*(v.times for v in vals))
        if dim == 1:
            times = like(first.times, np.concatenate([raw(v.times) for v in vals]))
            t = first.like(vertcat([v.body() for v in vals]), times)
        elif dim == 2:
            if any(not np.array_equal(raw(v.times), raw(first.times), equal_nan=True) for v in vals):
                raise _err("Timetables being horizontally concatenated must have the same row times in the same order: use synchronize.")
            t = first.like(horzcat([v.body() for v in vals]), _m.cp(first.times), first.step)
        else:
            raise _err("Timetables can be concatenated only along dimension 1 or 2.")
        check_names(t.names, len(t.names), t.dims)
        return t

    def equal(self, other, nan_equal):
        if type(other) is not type(self) or not _m._isequal2(self.times, other.times, nan_equal):
            return False
        return self.body().equal(other.body(), nan_equal)

    def operator(self, name, a, b):
        from _matlab_fn import _table_calls
        both = [x for x in (a, b) if isinstance(x, Timetable)]
        if name == "colon":
            raise _err("A range can't be made of timetables.")
        if len(both) == 2:
            same_zone(a.times, b.times)
        if len(both) == 2 and (kind(a.times) != kind(b.times) or not np.array_equal(raw(a.times), raw(b.times))):
            raise _err("Calculations with timetables whose row times differ, or are in another order, are not supported in Sagebrush: use synchronize.")
        if type(a) is Table or type(b) is Table:
            raise _err("Calculations with a table and a timetable are not supported in Sagebrush yet.")
        t = _table_calls.operator(name, *(x.body() if isinstance(x, Timetable) else x for x in (a, b)))
        return both[0].like(t, _m.cp(both[0].times), both[0].step)

    # -------------------------------------------------------------- display

    def blocks(self):
        head, body, named = Table.blocks(self)
        i = head[0].rindex("table")
        return ["\n".join([head[0][:i] + self.mclass] + self.notes())], body or ["\n".join(self.lines())], named

    def notes(self):
        return []

    def lines(self):
        """the row times, to the left under their name, and then each variable's block as a table's"""
        cut = _m._doc_layout() and self.n > 16
        t = self.select(list(range(16)), list(range(len(self.vars)))) if cut else self
        side = time_texts(t.times)
        w = max([len(s) for s in side] + [len(self.dims[0])])
        cols = [column(v, name) for v, name in zip(t.vars, t.names)]
        if any(c.inner for c in cols):
            raise _err("Display of a timetable with a table as a variable is not supported in Sagebrush yet.")
        out = ["    " + centered(self.dims[0], w) + "".join("    " + c.name for c in cols), "    " + "_" * w + "".join("    " + "_" * c.w for c in cols)]
        if t.n and _m._format["spacing"] == "loose":
            out.append("")
        out += ["    " + side[i].ljust(w) + "".join("    " + c.rows[i] for c in cols) for i in range(t.n)]
        return out + ["      \u22ee"] if cut else out


def numbers(k):
    """places from 0 as a subscript"""
    return np.array([i + 1.0 for i in k], dtype=np.float64).reshape(1, -1)


def time_texts(times):
    if isinstance(times, ValueObj):
        return times.texts()
    a = _m._arr(times)
    return [number_text(float(x), a.dtype.itemsize == 4) for x in a.reshape(-1)]


def same_kind(sub, times):
    """a subscript's times as those of the timetable: text read as its type, in their zone, numbers only from labels"""
    k = kind(times)
    if type(sub) is Labels:
        sub = sub.v
    elif type(sub) in (Char, Str, StrArr, Cell):
        s = _m._strarr(texts(sub, "a row time subscript"), (_m._numel(sub) if type(sub) in (StrArr, Cell) else 1, 1))
        if k == "t":
            sub = Datetime([0.0], (1, 1), times.fmt, times.dateonly, times.tz).convert(s)
        elif k == "d":
            sub = _dt._dur_from_text(times, s, True)
    if kind(sub) != k:
        raise _err("The row times of this timetable are %s values: a subscript of type %s doesn't select them." % (KINDS[k], _m.class_(sub)))
    same_zone(times, sub)
    return sub


class Clock:
    """a datetime given as text: a clock time in the zone of the row times that it is compared with"""
    __slots__ = ("t", "now")

    def __init__(self, t, now):
        self.t, self.now = t, now

    def at(self, times):
        if times.tz is None:
            return self.t
        if self.now:
            raise _err("'now', 'today', 'tomorrow' and 'yesterday' for row times with a time zone are not supported in Sagebrush here: "
                       "give datetime('now','TimeZone',...).")
        return self.t._in_zone(times.tz)


def clock(v):
    """text for datetimes, as a Clock"""
    s = [v] if type(v) in (Char, Str) else v.a
    return Clock(Datetime([0.0], (1, 1)).convert(v), any(_dt._relative_day(Str(x) if type(x) is str else x, None) is not None for x in s if x is not None))


class TimetableProperties(Properties):
    """TT.Properties: a view of its timetable"""
    __slots__ = ()
    mclass = "matlab.tabular.TimetableProperties"

    def copy(self):
        return TimetableProperties(self.t.copy())

    def getprop(self, name):
        t = self.t
        if name == "RowTimes":
            return t.times
        if name == "StartTime":
            if not t.n:
                raise _err("StartTime of a timetable without rows is not supported in Sagebrush yet.")
            return rows_of(t.times, [0])
        if name == "TimeStep":
            return time_step(t)
        if name == "SampleRate":
            dt = time_step(t)
            if type(dt) is CalDuration:
                return float("nan")
            return (1000.0 if kind(dt) == "d" else 1.0) / float(raw(dt)[0])
        if name == "Events":
            return _m._empty_double()
        if name == "RowNames":
            raise self.unknown(name)
        return Properties.getprop(self, name)

    def setprop(self, name, v):
        t = self.t
        if name == "RowTimes":
            t.set_times(v)
        elif name in ("StartTime", "SampleRate", "TimeStep"):
            opts, step = {name: v}, made_step(t) if t.n else t.step
            if name == "StartTime" and step is None:
                times = moved(t, v)
            else:
                if name == "StartTime":
                    opts["TimeStep"] = step
                elif t.n:
                    # (numbers are made as doubles, and take v's class below: made in a single start's class they would be off)
                    opts["StartTime"] = float(raw(t.times)[0]) if kind(t.times) == "n" else rows_of(t.times, [0])
                times, step = generated(t.n, opts, "timetable")
            if kind(times) == "n" and kind(v) == "n":
                # (timetable's page: numeric row times take the class of the value assigned)
                times = _m._B[_m.class_(v)].call(1, [times])
            t.set_times(times, step)
        elif name in ("Events", "RowNames"):
            raise _err("Setting a timetable's %s is not supported in Sagebrush yet." % name)
        else:
            Properties.setprop(self, name, v)
        return self

    def blocks(self):
        body = Properties(self.t.body()).blocks()[1][0].split("\n")
        rows = []
        for p in ("RowTimes", "StartTime", "SampleRate", "TimeStep"):
            v = self.getprop(p) if p != "StartTime" or self.t.n else _m._empty_double()
            s = v.elem_text() if isinstance(v, ValueObj) and p != "RowTimes" else _m._brief(v, False)
            rows.append("%s: %s" % (p.rjust(24), s))
        rows.append("%s: []" % "Events".rjust(24))
        at = next(i for i, s in enumerate(body) if s.lstrip().startswith("RowNames: "))
        return ["  TimetableProperties with properties:"], ["\n".join(body[:at] + rows + body[at + 1:])], True


def made_step(t):
    """t.step, where the row times still go by it from the first one on; else None"""
    dt, times = t.step, t.times
    if dt is None or not t.n:
        return None
    x = raw(times)
    if type(dt) is CalDuration:
        if kind(times) != "t":
            return None
        want, one = raw(generated(t.n, {"TimeStep": dt, "StartTime": rows_of(times, [0])}, "timetable")[0]), np.inf
    else:
        if (kind(dt) == "n") != (kind(times) == "n"):
            return None
        one = abs(float(raw(dt)[0]))
        want = x[0] + np.arange(t.n) * float(raw(dt)[0])
    # (False also for a missing time)
    return dt if np.max(np.abs(x - want)) <= min(slack(times), one / 4) else None


def moved(t, start):
    """t's row times, all moved by what the first one is moved by to become start (timetable's page, StartTime)"""
    times = t.times
    if kind(start) is None or _m._numel(start) != 1 or not np.isfinite(raw(start)[0]):
        raise _err("timetable: StartTime must be one datetime, duration or number, and not missing.")
    if not t.n or not np.isfinite(raw(times)[0]):
        raise _err("Setting the StartTime of a timetable without rows, or whose first row time is missing, is not supported in Sagebrush: set RowTimes.")
    if kind(start) != kind(times):
        raise _err("Setting a StartTime of another type than the row times, which are %s values, is not supported in Sagebrush: set RowTimes."
                   % KINDS[kind(times)])
    same_zone(times, start)
    x, s = raw(times), float(raw(start)[0])
    out = s + (x - x[0])
    if kind(times) == "t":
        w, others, n = _dt._wall(times), [], month_step(times)
        if times.tz is not None:
            others.append(_dt._zones.instant(_dt._zones.wall(start.a, times.tz) + (w - w[0]), times.tz))
        if n:
            others.append(raw(generated(t.n, {"TimeStep": months(n), "StartTime": like(times, start.a)}, "timetable")[0]))
        if any(np.any(np.abs(a - out) > slack(times, start)) for a in others):
            raise _err("Moving these row times to another StartTime is not supported in Sagebrush: by the calendar or the clock, and by the time "
                       "elapsed, they would be different. Set RowTimes.")
    if kind(times) != "n":
        return like(times, out)
    # (not rounded: setprop gives them start's class)
    out = _m._box(out.reshape(1, -1))
    if _m.class_(start) == "double" and is_regular(times) is not None and is_regular(out) is None:
        raise _err("Setting a double StartTime for these single row times is not supported in Sagebrush: they have one step only up to the "
                   "rounding of single, so in double they would have none. Set RowTimes.")
    return out


def time_step(t):
    """TimeStep: what the row times were made with; else the calendar's step where the datetimes have one, or their
    difference; NaN for irregular ones"""
    step = made_step(t)
    if step is not None:
        return step
    times, k = t.times, kind(t.times)
    if k == "t":
        m, d = month_step(times), day_step(times)
        if m and d:
            raise _err("The TimeStep of row times that are both a number of months and a number of days apart is not known in Sagebrush: "
                       "use isregular with 'months' or 'days'.")
        if m or d:
            return months(m) if m else calendar_days(d)
    step = is_regular(times)
    step = np.nan if step is None else step
    return float(step) if k == "n" else Duration([step], (1, 1), times.fmt if k == "d" else None)

# ------------------------------------------------------------------ timerange, withtol, labels


class Subscript(ValueObj):
    """a value that only selects a timetable's rows"""
    __slots__ = ()
    shape = (1, 1)

    @property
    def a(self):
        raise _err("A %s is only a subscript for the rows of a timetable." % self.mclass)

    def getprop(self, name):
        raise _err("Properties of a %s are not supported in Sagebrush yet." % self.mclass)

    def setprop(self, name, v):
        raise _err("Properties of a %s are not supported in Sagebrush yet." % self.mclass)

    def brief(self, in_cell):
        return "1×1 %s" % self.mclass if in_cell else "[1×1 %s]" % self.mclass

    def blocks(self):
        raise _err("Display of a %s is not supported in Sagebrush yet: end the line with a semicolon." % self.mclass)


# interval type: (whether the start is in it, whether the end is)
INTERVALS = {"openright": (True, False), "closedleft": (True, False), "openleft": (False, True), "closedright": (False, True),
             "open": (False, False), "closed": (True, True)}


class TimeRange(Subscript):
    """lo and hi: a datetime or duration each, or an infinite number; said: for each its Clock when it was text, before it was
    moved to the beginning or end of a unit of time, else None"""
    __slots__ = ("lo", "hi", "ends", "said", "unit")
    mclass = "timerange"

    def __init__(self, lo, hi, ends, said=(None, None), unit=None):
        self.lo, self.hi, self.ends, self.said, self.unit = lo, hi, ends, said, unit

    def copy(self):
        return TimeRange(self.lo, self.hi, self.ends, self.said, self.unit)

    def equal(self, other, nan_equal):
        if type(other) is TimeRange:
            same_zone(self.lo, other.lo)
            same_zone(self.hi, other.hi)
        return (type(other) is TimeRange and self.ends == other.ends and self.kind() == other.kind()
                and [float(raw(x)[0]) for x in (self.lo, self.hi)] == [float(raw(x)[0]) for x in (other.lo, other.hi)])

    def kind(self):
        return next((kind(x) for x in (self.lo, self.hi) if kind(x) != "n"), None)

    def bounds(self, times):
        """(start, end) as numbers like the row times"""
        k = self.kind()
        if kind(times) == "n" or k is not None and k != kind(times):
            raise _err("A range of %s values doesn't select rows of a timetable whose row times are %s values." % (KINDS.get(k, "infinite"), KINDS[kind(times)]))
        ends = [self.lo, self.hi]
        if k == "t":
            for i, c in enumerate(self.said):
                if c is not None and times.tz is not None:
                    ends[i] = to_unit(c.at(times), self.unit, i)
            same_zone(times, *ends)
        return float(raw(ends[0])[0]), float(raw(ends[1])[0])

    def inside(self, times):
        x, (lo, hi) = raw(times), self.bounds(times)
        return ((x >= lo) if self.ends[0] else (x > lo)) & ((x <= hi) if self.ends[1] else (x < hi))

    def rows(self, times):
        return np.nonzero(self.inside(times))[0].tolist()

    def blocks(self):
        a, b = self.ends
        how = "closed" if a and b else "half-open" if a or b else "open"
        lead = ["%s at, %s:" % (w, "including" if e else "but excluding") for w, e in (("Starting", a), ("Ending", b))]
        w = max(len(s) for s in lead)

        def text(x):
            if type(x) is Datetime:
                return x.texts(x.fmt or _dt.DEFAULT_FORMAT)[0]
            return x.elem_text() if type(x) is Duration else "Inf" if x > 0 else "-Inf"
        gap = [""] if _m._format["spacing"] == "loose" else []
        body = ["\t\tSelect timetable rows with times in the %s interval:" % how]
        body += ["\t\t  %s %s" % (s.ljust(w), text(x)) for s, x in zip(lead, (self.lo, self.hi))]
        return ["\ttimetable timerange subscript:"], ["\n".join(body + gap + ["\tSee Select Times in Timetable."])], True


PERIODS = ("years", "quarters", "months", "weeks", "days", "hours", "minutes", "seconds")


def period_of(v):
    """'days' or 'day' as day, None for another text"""
    s = _m._text(v).lower() if _m._istext(v) and _m._text(v) is not None else ""
    return next((p[:-1] for p in PERIODS if s in (p, p[:-1])), None)


def range_end(v, unit):
    """an end of a time range: a Clock from text, a datetime, a duration, or an infinite number"""
    if _m._istext(v):
        s = (_m._text(v) or "").strip()
        if s.lower() in ("inf", "+inf", "-inf"):
            return float(s)
        if unit == "year" and len(s) == 4 and s.isdigit():
            return Clock(Datetime(_dt._ms_of(np.array([float(s)]), np.ones(1), np.ones(1)), (1, 1)), False)
        c = clock(v)
        if len(c.t.a) == 1 and c.t.a[0] == c.t.a[0]:
            return c
        v = c.t
    if kind(v) == "n" and _m._numel(v) == 1 and np.isinf(_m._scalar(v)):
        return float(_m._scalar(v))
    if kind(v) not in ("t", "d"):
        raise _err("timerange: the start and the end must be datetimes, durations, text for a datetime, or infinite, in Sagebrush.")
    if _m._numel(v) != 1:
        raise _err("timerange: the start and the end must be scalars.")
    if raw(v)[0] != raw(v)[0]:
        raise _err("timerange: a missing time as the start or the end is not supported in Sagebrush.")
    return _m.cp(v)


def to_unit(x, unit, i):
    """an end of a range as the beginning of its unit of time (i 0), or of the next one (i 1)"""
    if unit is None or kind(x) == "n" or not np.isfinite(x.a[0]):
        return x
    return _dt.dateshift_(1, x, Char("start"), Char(unit), float(i))


def timerange_(start, *args):
    """timerange(start, end, intervalType) or (start, end, unitOfTime) or (period, unitOfTime): a subscript for the rows
    whose times are in the range"""
    if len(args) == 1 and period_of(args[0]):
        args = (start, args[0])
    if not 1 <= len(args) <= 2:
        raise _err("timerange: give a start, an end, and an interval type or a unit of time.")
    unit = period_of(args[1]) if len(args) == 2 else None
    ends = INTERVALS["openright"]
    if len(args) == 2 and unit is None:
        how = _m._text(args[1]).lower() if _m._istext(args[1]) else ""
        if how not in INTERVALS:
            raise _err("timerange: the third input must be one of %s, or a unit of time (%s)." % (", ".join(INTERVALS), ", ".join(PERIODS)))
        ends = INTERVALS[how]
    both = [range_end(start, unit), range_end(args[0], unit)]
    said = tuple(x if type(x) is Clock else None for x in both)
    lo, hi = (x.t if type(x) is Clock else x for x in both)
    if {kind(lo), kind(hi)} == {"t", "d"}:
        raise _err("timerange: the start and the end must both be datetimes, or both durations.")
    if unit:
        if "d" in (kind(lo), kind(hi)):
            raise _err("timerange: a unit of time goes with datetimes, not durations.")
        lo, hi = to_unit(lo, unit, 0), to_unit(hi, unit, 1)
    if said == (None, None):
        same_zone(lo, hi)
    return TimeRange(lo, hi, ends, said, unit)


class WithTol(Subscript):
    """v: times; said: their Clock when they were text, else None"""
    __slots__ = ("v", "tol", "said")
    mclass = "withtol"

    def __init__(self, v, tol, said=None):
        self.v, self.tol, self.said = v, tol, said

    def copy(self):
        return WithTol(self.v, self.tol, self.said)

    def rows(self, times):
        if kind(self.v) != kind(times):
            raise _err("withtol: %s values don't select rows of a timetable whose row times are %s values." % (KINDS[kind(self.v)], KINDS[kind(times)]))
        v = self.said.at(times) if self.said else self.v
        same_zone(times, v)
        x = raw(times)
        out = []
        for t in v.a.tolist():
            far = np.abs(x - t)
            if self.tol and np.any(far == self.tol):
                raise _err("withtol: a row time is exactly the tolerance away from one of the times, and whether it is then selected is not known in "
                           "Sagebrush: use a slightly different tolerance.")
            out += np.nonzero(far <= self.tol)[0].tolist()
        if len(set(out)) != len(out):
            raise _err("withtol: a row is within the tolerance of two of the times, which is not supported in Sagebrush: use a smaller tolerance.")
        return out


def withtol_(times, tol):
    """withtol(rowTimes, tol): a subscript for the rows whose times are within the duration tol of one of rowTimes"""
    said = None
    if type(times) in (Char, Str, StrArr, Cell):
        said = clock(_m._strarr(texts(times, "a row time subscript"), (_m._numel(times) if type(times) in (StrArr, Cell) else 1, 1)))
        times = said.t
    if type(times) not in (Datetime, Duration) or not np.isfinite(times.a).all():
        raise _err("withtol: the row times must be datetimes or durations, without missing or infinite ones.")
    if type(tol) is not Duration or len(tol.a) != 1 or not 0 <= tol.a[0] < np.inf:
        raise _err("withtol: the tolerance must be one duration that isn't negative.")
    return WithTol(_m.cp(times), float(tol.a[0]), said)


class Labels(Subscript):
    __slots__ = ("v",)
    mclass = "labels"

    def __init__(self, v):
        self.v = v

    def copy(self):
        return Labels(self.v)


def labels_(v):
    """labels(rowTimes): a subscript for the rows of a timetable with these numbers as row times, not at these positions"""
    if kind(v) != "n":
        raise _err("labels of a %s value is not supported in Sagebrush: give the numbers of row times." % _m.class_(v))
    return Labels(column_of_times(v, "labels: the row times"))

# ------------------------------------------------------------------ the functions that make timetables

TIMING = ("RowTimes", "SampleRate", "TimeStep", "StartTime")


def check_timing(opts, name):
    given = [k for k in TIMING[:3] if k in opts]
    if len(given) > 1:
        raise _err("%s: give only one of RowTimes, SampleRate and TimeStep." % name)
    if "StartTime" in opts and (not given or given == ["RowTimes"]):
        raise _err("%s: StartTime goes with SampleRate or TimeStep." % name)
    return bool(given)


def timetable_(*args):
    """timetable(rowTimes, var1, ..., varN, Name=Value), or the variables with RowTimes, SampleRate or TimeStep: a table
    whose rows have times"""
    said = caller_names()
    known = TIMING + ("VariableNames", "DimensionNames", "Size", "VariableTypes")
    low = {k.lower() for k in known}
    at = next((i for i, v in enumerate(args) if _m._istext(v) and (len(args) - i) % 2 == 0 and (_m._text(v) or "").lower() in low), len(args))
    opts = options("timetable", args[at:], known)
    said = [(said[j] if j < len(said) else "") for j in range(at)]
    vars = list(args[:at])
    timed = check_timing(opts, "timetable")
    dims = ["Time", "Variables"]
    if not args:
        return Timetable([], [], 0, Datetime([], (0, 1)))
    if not timed:
        if not vars or kind(vars[0]) not in ("t", "d"):
            raise _err("timetable: the first input must be a datetime or duration vector of row times, or give RowTimes, SampleRate or TimeStep.")
        opts["RowTimes"] = vars.pop(0)
        dims[0] = said.pop(0) or "Time"
    if ("Size" in opts) != ("VariableTypes" in opts) or "Size" in opts and vars:
        raise _err("timetable: Size and VariableTypes are given together, and without input variables.")
    n = None
    if "Size" in opts:
        sz = [float(x) for x in _m._farr(opts["Size"]).reshape(-1)]
        kinds = texts(opts["VariableTypes"], "VariableTypes")
        if len(sz) != 2 or any(x < 0 or x != int(x) for x in sz) or len(kinds) != sz[1]:
            raise _err("timetable: Size must be [rows variables], with a type for each variable in VariableTypes.")
        n = int(sz[0])
        # (zeros of type duration in the default format, as timetable's page shows them)
        vars = [Duration(np.zeros(n), (n, 1)) if k == "duration" else initial(k, n) for k in kinds]
        said = [""] * len(vars)
    vars = [_m.cp(v) for v in vars]
    if vars:
        n = height(vars[0])
        if any(height(v) != n for v in vars):
            raise _err("All timetable variables must have the same number of rows.", "MATLAB:table:UnequalVarLengths")
    step = None
    if "RowTimes" in opts:
        times = column_of_times(opts["RowTimes"], "timetable: the row times")
        n = height(times) if n is None else n
        if height(times) != n:
            raise _err("timetable: the number of row times (%d) must equal the number of rows of the variables (%d)." % (height(times), n))
    elif n is None:
        raise _err("timetable: SampleRate and TimeStep need variables, or Size.")
    else:
        times, step = generated(n, opts, "timetable")
    if "DimensionNames" in opts:
        dims = check_dims(opts["DimensionNames"], [])
    names = texts(opts["VariableNames"], "VariableNames") if "VariableNames" in opts else [s or "Var%d" % (j + 1) for j, s in enumerate(said)]
    check_names(names, len(vars), dims)
    return Timetable(vars, list(names), n, times, dims, step=step)


def table2timetable_(t, *args):
    """table2timetable(T, Name=Value): the first datetime or duration variable becomes the row times, or those that
    RowTimes, RowTimesVariable, RowTimesValues, SampleRate or TimeStep say"""
    if type(t) is not Table:
        raise _err("table2timetable: the input must be a table, not %s." % _m.class_(t))
    opts = options("table2timetable", args, TIMING + ("RowTimesVariable", "RowTimesValues", "DimensionNames"))
    if t.rows is not None:
        raise _err("table2timetable of a table with row names is not supported in Sagebrush yet: clear the row names first.")
    if len([k for k in ("RowTimes", "RowTimesVariable", "RowTimesValues") if k in opts]) > 1:
        raise _err("table2timetable: give the row times once.")
    j = step = None
    if "RowTimes" in opts:
        v = opts["RowTimes"]
        if kind(v) in ("t", "d"):
            opts["RowTimesValues"] = v
        elif _m._istext(v):
            opts["RowTimesVariable"] = v
        else:
            raise _err("table2timetable: RowTimes of type %s is not supported in Sagebrush: use RowTimesValues or RowTimesVariable." % _m.class_(v))
    if "RowTimesValues" in opts or "RowTimesVariable" in opts:
        opts["RowTimes"] = None
    timed = check_timing(opts, "table2timetable")
    if "RowTimesVariable" in opts:
        c = t.var_places(opts["RowTimesVariable"])
        if len(c) != 1:
            raise _err("table2timetable: RowTimesVariable must name one variable.")
        j = c[0]
    elif not timed:
        j = next((i for i, v in enumerate(t.vars) if kind(v) in ("t", "d")), None)
        if j is None:
            raise _err("table2timetable: the table has no datetime or duration variable for the row times: give RowTimes, SampleRate or TimeStep.")
    if j is not None:
        times, name = column_of_times(t.vars[j], "table2timetable: the row times"), t.names[j]
        if height(times) != t.n:
            raise _err("table2timetable: the row times must have one column.")
        t = t.select(None, [i for i in range(len(t.vars)) if i != j])
    else:
        name = "Time"
        if "RowTimesValues" in opts:
            times = column_of_times(opts["RowTimesValues"], "table2timetable: the row times")
            if height(times) != t.n:
                raise _err("table2timetable: the number of row times (%d) must equal the number of rows (%d)." % (height(times), t.n))
        else:
            times, step = generated(t.n, opts, "table2timetable", True)
        t = t.select(None, list(range(len(t.vars))))
    dims = check_dims(opts["DimensionNames"], []) if "DimensionNames" in opts else [name, "Variables"]
    check_names(t.names, len(t.names), dims)
    return Timetable(t.vars, t.names, t.n, times, dims, t.meta, step)


def time_first(tt):
    """the table with the row times as its first variable"""
    b = tt.body()
    meta = {k: [""] + v if k in PER_VARIABLE and v else v for k, v in b.meta.items()}
    dims = ["Row", tt.dims[1]]
    check_names([tt.dims[0]] + b.names, len(b.names) + 1, dims)
    return Table([tt.times] + b.vars, [tt.dims[0]] + b.names, tt.n, None, dims, meta)


def timetable2table_(tt, *args):
    """timetable2table(TT, ConvertRowTimes=tf): a table whose first variable is the row times, or without them"""
    a_timetable("timetable2table", tt)
    opts = options("timetable2table", args, ("ConvertRowTimes",))
    if "ConvertRowTimes" in opts and not flag(opts["ConvertRowTimes"], "timetable2table: ConvertRowTimes"):
        t = tt.body()
        t.dims = ["Row", tt.dims[1]]
        return t.copy()
    return time_first(tt).copy()


def istimetable_(x):
    """istimetable(A): whether A is a timetable"""
    return isinstance(x, Timetable)


def a_timetable(name, tt):
    if not isinstance(tt, Timetable):
        raise _err("%s: the input must be a timetable, not %s." % (name, _m.class_(tt)))
    return tt

# ------------------------------------------------------------------ eventtable


class EventTable(Timetable):
    """a timetable of events: its variable EventLabels, and EventLengths unless the events are instantaneous"""
    __slots__ = ()
    mclass = "eventtable"

    def like(self, t, times, step=None):
        if "EventLabels" not in t.names:
            raise _err("An eventtable without its labels is not supported in Sagebrush yet.")
        return EventTable(t.vars, t.names, t.n, times, self.dims, t.meta, step)

    def getprop(self, name):
        if name == "Properties":
            raise _err("Properties of an eventtable are not supported in Sagebrush yet.")
        return Timetable.getprop(self, name)

    def setprop(self, name, v):
        j = self.var_index(name)
        if j is not None and j < len(self.vars) and self.names[j] == "EventLengths" and type(v) is not _m._NullAssign:
            check_lengths(self.times, v)
        return Timetable.setprop(self, name, v)

    def set_times(self, v, step=None):
        if "EventLengths" in self.names and kind(v) is not None:
            check_lengths(v, self.vars[self.names.index("EventLengths")])
        return Timetable.set_times(self, v, step)

    def notes(self):
        return ["  Event Labels Variable: EventLabels",
                "  Event Lengths Variable: %s" % ("EventLengths" if "EventLengths" in self.names else "<instantaneous>")]


def check_lengths(times, x):
    """refuses events' lengths of a type that doesn't go with the event times (eventtable's page)"""
    if type(x) is Duration or type(x) is CalDuration and kind(times) == "t":
        return
    if type(x) is CalDuration:
        raise _err("eventtable: the EventLengths of events at duration times must be durations, not calendarDurations.")
    raise _err("eventtable: EventLengths must be durations, or calendarDurations for datetimes, in Sagebrush.")


def eventtable_(times, *args):
    """eventtable(eventTimes, EventLabels=labels, EventLengths=lengths): a table of labeled events"""
    if kind(times) not in ("t", "d"):
        raise _err("eventtable of a %s value is not supported in Sagebrush yet: give a datetime or duration vector." % _m.class_(times))
    if any(_m._istext(a) and _m._text(a).lower() in ("eventends", "eventlabelsvariable", "eventlengthsvariable", "eventendsvariable") for a in args[::2]):
        raise _err("eventtable: only EventLabels and EventLengths are supported in Sagebrush yet.")
    opts = options("eventtable", args, ("EventLabels", "EventLengths"))
    times = column_of_times(times, "eventtable: the event times")
    n = height(times)
    if "EventLabels" in opts:
        s = opts["EventLabels"]
        if type(s) not in (Char, Str, StrArr, Cell):
            raise _err("eventtable: labels of type %s are not supported in Sagebrush yet." % _m.class_(s))
        s = [_m._text(s)] if type(s) is Char else texts(s, "EventLabels")
        if len(s) not in (1, n):
            raise _err("eventtable: give one label, or one for each event.")
        s = s * n if len(s) == 1 else s
    else:
        s = ["Event %d" % (i + 1) for i in range(n)]
    vars, names = [_m._strarr(s, (n, 1))], ["EventLabels"]
    if "EventLengths" in opts:
        x = opts["EventLengths"]
        check_lengths(times, x)
        if _m._numel(x) not in (1, n):
            raise _err("eventtable: give one of the EventLengths, or one for each event.")
        vars.append(x._like(x.a if _m._numel(x) == n else np.concatenate([x.a] * n), (n, 1)))
        names.append("EventLengths")
    # (the row times are named Time whatever the argument is called: not confirmed)
    return EventTable(vars, names, n, times)

# ------------------------------------------------------------------ ranges of row times


def span(tt, name):
    x = raw(tt.times)
    if not len(x) or np.isnan(x).any():
        raise _err("%s of a timetable without rows, or with missing row times, is not supported in Sagebrush yet." % name)
    return float(x.min()), float(x.max())


def compared(name):
    def f(nargout, tt, what):
        a_timetable(name, tt)
        if type(tt) is EventTable or type(what) is EventTable:
            raise _err("%s of an eventtable is not supported in Sagebrush yet." % name)
        lo, hi = span(tt, name)
        x = raw(tt.times)
        if type(what) is TimeRange:
            a, b = what.bounds(tt.times)
            ends, inside = what.ends, what.inside(tt.times)
        elif type(what) is Timetable:
            if kind(what.times) != kind(tt.times):
                raise _err("%s: the two timetables must have row times of the same type." % name)
            same_zone(tt.times, what.times)
            (a, b), ends = span(what, name), (True, True)
            inside = (x >= a) & (x <= b)
        elif type(what) in (WithTol, Cell) or type(what) is not Labels and not _m._istext(what) and kind(what) not in ("t", "d") or (
                type(what) is not Labels and _m._numel(what) != 1 and type(what) is not Char):
            raise _err("%s: the second input must be a timerange, a timetable, or one time." % name)
        else:
            a = b = float(raw(same_kind(what, tt.times))[0])
            if a != a:
                raise _err("%s: a missing time is not supported in Sagebrush." % name)
            ends, inside = (True, True), x == a
        within = (a <= lo if ends[0] else a < lo) and (hi <= b if ends[1] else hi < b)
        if name == "withinrange":
            tf = within
        elif a > b or a == b and ends != (True, True):
            raise _err("%s: a time range without any time in it is not supported in Sagebrush." % name)
        elif name == "containsrange":
            # (the ends of the range itself, also of one that leaves them out)
            tf = lo <= a and b <= hi
        else:
            tf = (a <= hi if ends[0] else a < hi) and (lo <= b if ends[1] else lo < b)
        out = [bool(tf), _m._box(np.array(inside, dtype=bool).reshape(1, -1))]
        return out[:nargout] if nargout > 1 else out[0]
    return f


def containsrange_(nargout, tt, what):
    """[tf, rows] = containsrange(TT, range): whether the range of the row times contains the range, timetable or time; and which rows are in it"""
    return compared("containsrange")(nargout, tt, what)


def overlapsrange_(nargout, tt, what):
    """[tf, rows] = overlapsrange(TT, range): whether the range of the row times and the other have a time in common; and which rows are in it"""
    return compared("overlapsrange")(nargout, tt, what)


def withinrange_(nargout, tt, what):
    """[tf, rows] = withinrange(TT, range): whether all row times are in the range, or equal to the time; and which rows are"""
    return compared("withinrange")(nargout, tt, what)


import _matlab_fn._timetable_calls  # noqa: E402,F401  (the timetable's versions of functions for arrays and tables)
