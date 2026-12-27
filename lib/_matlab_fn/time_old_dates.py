"""Calendar differences and numbers of datetimes (between, caldiff, convertTo, yyyymmdd), and the older functions of date
numbers (eomdate, lweekdate, m2xdate, months, nweekdate, today, weeknum, x2mdate), from their MathWorks pages.

What a page leaves open is refused: each such place says so.

Days, months and years are whole numbers in double arrays here, exact far beyond any date, and several times faster than
Sagebrush's int64 arrays."""

import numpy as np

import _matlab as _m
import _matlab_datetime as _d
from _matlab import _err, Char, Str, StrArr, Cell
from _matlab_fn import _zones, bs

_DAY = _d._MS_DAY
_EPOCH = _d._EPOCH_DATENUM          # the date number of 1970-01-01
_X1900, _X1904 = 693960.0, 695422.0  # a date number less Excel's, in its two date systems (m2xdate's page)


# ------------------------------------------------------------------ arguments

def _double(v, name, what, flag=False):
    """v, a real double array (or, for a flag, a logical one)"""
    if type(v) is float or type(v) is np.ndarray and v.dtype == np.float64 or flag and _m.class_(v) == "logical":
        return v
    raise _err("%s: %s must be real numbers of class double%s." % (name, what, " or logical" if flag else ""))


def _together(name, args):
    """numeric arguments as columns of one length, and their shape: each a scalar or of one size"""
    shape = _d._common(args)
    n = _m._prod(shape)
    return [_d._flat(a, n) for a in args], shape


def _integers(name, what, a, lo, hi):
    if not np.all((a >= lo) & (a <= hi) & (a == np.floor(a))):
        raise _err("%s: %s must be integers from %d to %d." % (name, what, lo, hi))
    return a


def _as_datetime(name, v):
    """whether an output type asks for a datetime"""
    t = _m._text(v).lower() if _m._istext(v) else None
    if t not in ("datenum", "datetime"):
        raise _err("%s: the output type must be 'datenum' or 'datetime'." % name)
    return t == "datetime"


def _output(n, shape, dt):
    """date numbers (whole days) as they are, or as datetimes"""
    if dt:
        return _d.Datetime((n - _EPOCH) * _DAY, shape, None, True)
    return _m._box(np.asarray(n, dtype=np.float64).reshape(_m._stored(shape)))


def _text_numbers(v, name):
    """the date numbers of date text: as datenum reads it, or a month's name, day and year (may 31 2000; Jan 1, 1900)"""
    if type(v) is Char:
        texts = v.rows() if _m._numel(v) else [""]
    else:
        texts = [e if e is None or type(e) is str else _m._text(e) for e in (v.a if type(v) is not Str else [v.s])]
    for f in ("mmm dd yyyy", "mmm dd, yyyy"):
        rows = [None if t is None else _d._dn_read(f, t, 0, False) for t in texts]
        if rows and None not in rows and all(1 <= r[2] <= 31 for r in rows):
            return _d._dn_of([[r[k] or 0.0 for r in rows] for k in range(6)])
    return _d._dn_of(list(_d._dn_vectors(v, name).T))


def _numbers(v, name, finite=True):
    """dates given as date numbers or text: (date numbers, shape), a column for text"""
    if _d._is_date_text(v):
        n = _text_numbers(v, name)
        return n, (n.size, 1)
    if isinstance(v, _m.ValueObj):
        raise _err("%s: %s dates are not supported in Sagebrush: its page takes date numbers and text." % (name, v.mclass))
    n = _d._colmajor(_double(v, name, "the date numbers"))
    if finite and not np.all(np.isfinite(n)):
        raise _err("%s: the date numbers must be finite." % name)
    if np.any(np.isfinite(n) & (np.abs(n) > 1e12)):
        raise _err("%s: a date number must be between -1e12 and 1e12 in Sagebrush." % name)
    return n, _m._dims(v)


def _ymd(n):
    """year, month and day of date numbers"""
    return _d._civil_from_days(np.floor(n) - _EPOCH)


def _first(y, m):
    """the date number of a month's first day"""
    return _d._days_from_civil(y, m, np.ones_like(m)) + _EPOCH


def _last(y, m):
    return _first(y, m) + _d._days_in_month(y, m) - 1


# ------------------------------------------------------------------ calendar differences

_UNITS = ("years", "quarters", "months", "weeks", "days", "time")


def _components(name, v):
    """the components asked for, as a set of positions in _UNITS; '' is the default"""
    if type(v) is Cell:
        if not all(_m._istext(u) for u in v.a):
            raise _err("%s: the components must be text." % name)
        names = [_m._text(u) for u in v.a]
    elif type(v) is StrArr:
        names = list(v.a)
    elif _m._istext(v):
        names = [_m._text(v)]
    else:
        raise _err("%s: the components must be text: 'years', 'quarters', 'months', 'weeks', 'days' or 'time'." % name)
    if names == [""]:
        return {0, 2, 4, 5}
    bad = [n for n in names if n is None or n.lower() not in _UNITS]
    if bad or not names:
        raise _err("%s: the components are 'years', 'quarters', 'months', 'weeks', 'days' and 'time'%s."
                   % (name, ", not '%s'" % bad[0] if bad and bad[0] is not None else ""))
    return {_UNITS.index(n.lower()) for n in names}


def _options(name, args):
    """the arguments without the ArithmeticMethod pair, of which only "default" is known here"""
    args = list(args)
    if len(args) >= 2 and _m._istext(args[-2]) and _m._text(args[-2]).lower() == "arithmeticmethod":
        v = args.pop()
        args.pop()
        if not _m._istext(v) or _m._text(v).lower() != "default":
            raise _err("%s: only the ArithmeticMethod \"default\" is supported in Sagebrush." % name)
    return args


def _between(name, a, b, ks, tz=None):
    """the rows (months, days, milliseconds) that lead from the datetimes a to b (milliseconds, one length): the largest
    component first, as many of it as fit between them, then the next from the date reached.  In a time zone the months and
    days are those of its clock, as plus adds them, and the time is what then elapses: a plus the row is b"""
    if np.any(np.isinf(a) | np.isinf(b)):
        raise _err("%s of an infinite datetime is not supported in Sagebrush." % name)
    out = np.full((a.size, 3), np.nan)
    ok = np.isfinite(a) & np.isfinite(b)
    if not ok.any():
        return out
    a, b = a[ok], b[ok]
    wa, wb = _zones.wall(a, tz), _zones.wall(b, tz)
    rows = np.zeros((a.size, 3))
    sign = np.where(b >= a, 1.0, -1.0)

    def fit(col, k, unit):
        # (k counts by the clock's dates; where the clock changes, or by the day of the month and time of day, one of them more
        # or less leads as far as b and not past it)
        def past(k):
            rows[:, col] = k
            return (_d._add_cal(a, rows, 1.0, "default", tz) - b) * sign > 0
        k = np.where(past(k) & (k != 0), k - sign * unit, k)
        if tz is not None:
            k = np.where(past(k) & (k != 0), k - sign * unit, k)
            k = np.where(past(k + sign * unit), k, k + sign * unit)
        rows[:, col] = k
    # (years, quarters and months are multiples of each other, and so are weeks and days: the counts of the larger ones
    # follow from that of the smallest one asked for)
    unit = 1 if 2 in ks else 3 if 1 in ks else 12 if 0 in ks else 0
    if unit:
        day_b = _d._day_of(wb)
        ya, ma, da = _d._civil_from_days(_d._day_of(wa))
        yb, mb, _ = _d._civil_from_days(day_b)
        span = np.maximum(((yb - ya) * 12 + (mb - ma)) * sign, 0.0)
        fit(0, sign * np.floor(span / unit) * unit, unit)
        to = _d._day_of(_d._add_cal(wa, rows))
        # (31 January to 28 February: a month, by 31 January plus a month, or 28 days, by the days of the month?  The
        # page doesn't say)
        if np.any((_d._civil_from_days(to)[2] < da) & (sign > 0) & (to == day_b)):
            raise _err("%s: whether whole months lead from a day such as January 31 to the last day of a shorter month is not "
                       "settled in Sagebrush. Ask for the 'days' alone, or subtract the datetimes." % name)
    step = 1 if 4 in ks else 7 if 3 in ks else 0
    if step:
        # (whole days by the calendar: the time of day decides about the last one)
        left = np.maximum((wb - _d._add_cal(wa, rows)) * sign, 0.0)
        fit(1, sign * np.floor(left / (step * _DAY)) * step, step)
    if 5 in ks:
        rows[:, 2] = b - _d._add_cal(a, rows, 1.0, "default", tz)
    out[ok] = rows + 0.0
    return out


def _cal_format(ks):
    """the format showing the components asked for; a calendarDuration's always has m, d and t"""
    f = "".join(c for k, c in enumerate("yqmwdt") if k in ks or c in "mdt")
    return None if f == "ymdt" or not ks & {0, 1, 2, 3} else f


def _in_zone_of(t, v):
    """date text as datetime reads it, in the time zone of the datetimes t if they have one"""
    return _d.datetime_(1, v, *([Char("TimeZone"), Char(t.tz)] if type(t.tz) is str else []))


@bs("between")
def between_(t1, t2, *rest):
    """dt = between(t1, t2, components): the calendar difference from t1 to t2, a calendarDuration"""
    rest = _options("between", rest)
    if len(rest) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    ks = _components("between", rest[0]) if rest else {0, 2, 4, 5}
    if _d.Datetime not in (type(t1), type(t2)):
        raise _err("between: at least one of the two inputs must be a datetime array.")

    def read(v, other):
        if type(v) is _d.Datetime:
            return v
        if type(v) is Cell:
            return _in_zone_of(other, v)
        if type(v) in (Char, Str, StrArr):
            return other.convert(v)
        raise _err("between: the inputs must be datetimes or date text, not %s." % _m.class_(v))
    a, b = read(t1, t2), read(t2, t1)
    _d._alike(a, b)
    na, nb = len(a.a), len(b.a)
    if na != 1 and nb != 1 and a.shape != b.shape:
        raise _err("between: the two inputs must be the same size, or one of them a scalar.")
    n, shape = (na, a.shape) if nb == 1 else (nb, b.shape)
    return _d.CalDuration(_between("between", np.broadcast_to(a.a, (n,)), np.broadcast_to(b.a, (n,)), ks, a.tz), shape, _cal_format(ks))


@bs("caldiff")
def caldiff_(t, *rest):
    """dt = caldiff(t, components, dim): the calendar differences between neighbours in t along a dimension"""
    rest = _options("caldiff", rest)
    if len(rest) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    _d._need(t, _d.Datetime, "caldiff")
    ks = _components("caldiff", rest[0]) if rest else {0, 2, 4, 5}
    shape = list(t.shape)
    if len(rest) > 1:
        dim = _m._real_scalar(rest[1], "dimension")
        if dim < 1 or dim != np.floor(dim):
            raise _err("caldiff: the dimension must be a positive integer.")
        dim = int(dim)
    else:
        dim = next((k + 1 for k, n in enumerate(shape) if n != 1), None)
        if dim is None:
            raise _err("caldiff of one datetime needs the dimension in Sagebrush: its page gives no size for the result.")
    if dim > len(shape):
        # (one element along a dimension past the last: no differences)
        return _d.CalDuration(np.zeros((0, 3)), shape + [1] * (dim - 1 - len(shape)) + [0], _cal_format(ks))
    A = np.moveaxis(t.a.reshape(tuple(reversed(shape))), len(shape) - dim, 0)
    if A.shape[0] < 2:
        shape[dim - 1] = 0
        return _d.CalDuration(np.zeros((0, 3)), shape, _cal_format(ks))
    rows = _between("caldiff", A[:-1].reshape(-1), A[1:].reshape(-1), ks, t.tz).reshape((A.shape[0] - 1,) + A.shape[1:] + (3,))
    shape[dim - 1] -= 1
    return _d.CalDuration(np.moveaxis(rows, 0, len(shape) - dim).reshape((-1, 3)), shape, _cal_format(ks))


# ------------------------------------------------------------------ datetimes as numbers

@bs("yyyymmdd")
def yyyymmdd_(t):
    """d = yyyymmdd(t): 10000*year + 100*month + day"""
    _d._need(t, _d.Datetime, "yyyymmdd")
    return _d._num_out(t, 10000 * _d._field_array(t, 0) + 100 * _d._field_array(t, 1) + _d._field_array(t, 2))


# type: (class, clock ticks each second, the epoch in milliseconds from 1970)
_TICKS = {".net": (10 ** 7, -62135596800000), "ntfs": (10 ** 7, -11644473600000), "ntp": (2 ** 32, -2208988800000)}


def _ticks(t, kind, cls, rate, epoch):
    """the clock ticks from epoch to the datetimes t, whole numbers in exact arithmetic"""
    if not np.all(np.isfinite(t.a)):
        raise _err("convertTo: NaT and infinite datetimes have no %s value." % cls)
    lo, hi = _m._INTS[cls][1:]
    # (rate and epoch as fractions with a power of two below: every double is one)
    rn, rd = rate if type(rate) is tuple else (rate, 1)
    en, ed = float(epoch).as_integer_ratio()
    out = []
    for x in t.a.tolist():
        n, d = x.as_integer_ratio()
        q, r = divmod((n * ed - en * d) * rn, d * ed * 1000 * rd)
        if r:
            raise _err("convertTo: a datetime between two clock ticks of '%s' is not supported in Sagebrush: how the page's "
                       "rule rounds is not known. Shift the datetimes to a whole tick first." % kind)
        if not lo <= q <= hi:
            raise _err("convertTo: a datetime is outside the range of '%s'." % kind)
        if int(float(q)) != q:
            raise _err("convertTo: %d is not supported as %s: Sagebrush's 64-bit integers hold 53 bits." % (q, cls))
        out.append(float(q))
    return _m._canon(np.array(out, dtype=np.float64).astype(_m._INTS[cls][0]).reshape(_m._stored(t.shape)))


@bs("convertTo")
def convertto_(D, kind, *rest):
    """X = convertTo(D, dateType), convertTo(D, 'epochtime', 'Epoch', e, 'TicksPerSecond', n): datetimes as numbers"""
    _d._need(D, _d.Datetime, "convertTo")
    k = _m._text(kind).lower() if _m._istext(kind) else ""
    if k not in ("yyyymmdd", "datenum", "excel", "excel1904"):
        _d._own_clock(D, "convertTo of")
    if k == "epochtime":
        if len(rest) % 2:
            raise _err("convertTo: 'Epoch' and 'TicksPerSecond' each need a value.")
        epoch, rate = 0.0, 1.0
        for name, v in zip(rest[::2], rest[1::2]):
            name = _m._text(name).lower() if _m._istext(name) else ""
            if name == "epoch":
                # (text is a clock time in D's zone, as the page's example with Asia/Tokyo has it)
                e = v if type(v) is _d.Datetime else _in_zone_of(D, v) if type(v) in (Char, Str) else None
                if e is None or len(e.a) != 1 or not np.isfinite(e.a[0]):
                    raise _err("convertTo: the epoch must be one finite datetime, or its text.")
                _d._own_clock(e, "convertTo with")
                if e.tz is None and D.tz is not None:
                    raise _err("convertTo: an epoch without a time zone for datetimes with one is not supported in Sagebrush: set its TimeZone.")
                epoch = float(e.a[0])
            elif name == "tickspersecond":
                rate = _m._real_scalar(v, "TicksPerSecond")
                if rate <= 0:
                    raise _err("convertTo: TicksPerSecond must be positive.")
            else:
                raise _err("convertTo: the options of 'epochtime' are 'Epoch' and 'TicksPerSecond'.")
        return _ticks(D, k, "int64", float(rate).as_integer_ratio(), epoch)
    if rest:
        raise _err("convertTo: options go with 'epochtime' only.")
    if k in _TICKS:
        return _ticks(D, k, "uint64", *_TICKS[k])
    if k == "yyyymmdd":
        return yyyymmdd_(D)
    if k == "posixtime":
        return _d._num_out(D, D.a / 1000.0)
    # (day numbers of Excel and of datenum are the clock's: exceltime's page says that it takes no account of the zone, and
    # convertTo's names UTC for the other types only)
    w = _d._wall(D)
    if k in ("excel", "excel1904"):
        us = np.round(w * 1000.0) / 1000.0  # (to the nearest microsecond)
        if k == "excel1904":
            return _d._num_out(D, (us + 24107 * _DAY) / _DAY)
        # (Excel's 29 February 1900 is day 60: the days before it are counted one less than from 30 December 1899)
        n = us + 25569 * _DAY
        return _d._num_out(D, (n - _DAY * (n < 61 * _DAY)) / _DAY)
    days = {"datenum": _EPOCH, "juliandate": 2440587.5, "modifiedjuliandate": 40587.0}.get(k)
    if days is not None:
        return _d._num_out(D, ((w if k == "datenum" else D.a) + days * _DAY) / _DAY)
    if k == "tt2000":
        raise _err("convertTo: 'tt2000' needs the time zone UTCLeapSeconds, and time zones are not supported in Sagebrush yet.")
    raise _err("convertTo: the type must be 'excel', 'excel1904', 'juliandate', 'modifiedjuliandate', 'posixtime', 'yyyymmdd', "
               "'datenum', 'ntp', '.net', 'ntfs' or 'epochtime'.")


def _convention(name, v):
    c = _double(v, name, "the date system", True)
    if not np.all((_d._colmajor(c) == 0) | (_d._colmajor(c) == 1)):
        raise _err("%s: the date system must be 0 (Excel's 1900 system) or 1 (its 1904 system)." % name)
    return c


@bs("m2xdate")
def m2xdate_(d, convention=0.0):
    """x = m2xdate(d, convention): date numbers, date text or datetimes as Excel's date numbers"""
    c = _convention("m2xdate", convention)
    if type(d) is _d.Datetime:
        n, shape = _d._wall(d), d.shape
    else:
        n, shape = _numbers(d, "m2xdate", False)
    # (the convention a scalar, or one for each date)
    if _m._numel(c) != 1 and n.size != 1 and _m._dims(c) != tuple(shape):
        raise _err("m2xdate: the dates and the date systems must be the same size, or one of them a scalar.")
    if _m._numel(c) != 1:
        shape = _m._dims(c)
    less = np.where(_d._colmajor(c) == 1, _X1904, _X1900)
    r = (n + (_EPOCH - less) * _DAY) / _DAY if type(d) is _d.Datetime else n - less
    return _m._box(r.reshape(_m._stored(shape)))


@bs("x2mdate")
def x2mdate_(x, *rest):
    """d = x2mdate(x, convention, outputType): Excel's date numbers as date numbers or datetimes"""
    rest = list(rest)
    dt = _as_datetime("x2mdate", rest.pop()) if rest and _m._istext(rest[-1]) else False
    if len(rest) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    c = _convention("x2mdate", rest[0] if rest else 0.0)
    _double(x, "x2mdate", "Excel's date numbers")
    if _m._numel(c) != 1 and _m._dims(c) != _m._dims(x):
        raise _err("x2mdate: the date system must be a scalar, or the size of the date numbers.")
    n = _d._colmajor(x) + np.where(_d._colmajor(c) == 1, _X1904, _X1900)
    if dt:
        return _d._convert_from(_m._box(n.reshape(_m._stored(_m._dims(x)))), {"ConvertFrom": Char("datenum")}, None)
    return _output(n, _m._dims(x), False)


# ------------------------------------------------------------------ days of a month

@bs("today")
def today_(output=Char("datenum")):
    """d = today, today(outputType): the local date as a date number or a datetime"""
    dt = _as_datetime("today", output)
    return _output(_d._day_of(_d._now(0.0, None, True).a) + _EPOCH, (1, 1), dt)


@bs("eomdate")
def eomdate_(d, month=None, output=Char("datenum")):
    """e = eomdate(date), eomdate(year, month, outputType): the date of the month's last day"""
    if month is None:
        if type(d) is _d.Datetime:
            return _d.dateshift_(1, d, Char("end"), Char("month"))
        n, shape = _numbers(d, "eomdate")
        y, m, _ = _ymd(n)
        return _output(_last(y, m), shape, False)
    dt = _as_datetime("eomdate", output)
    (y, m), shape = _together("eomdate", [_double(d, "eomdate", "the years"), _double(month, "eomdate", "the months")])
    return _output(_last(_integers("eomdate", "the years", y, 0, 9999), _integers("eomdate", "the months", m, 1, 12)), shape, dt)


def _qualifying(wd, y, m, nxt, start):
    """the first and the last date number in a month of a weekday (1 on Sunday) whose week, beginning on the weekday
    start, has the weekday nxt (0: any) in that month too"""
    first, last = _first(y, m), _last(y, m)
    a = first + np.mod(wd - 1 - (first - 1 + 6), 7)       # (date number 1 is a Saturday)
    b = last - np.mod((last - 1 + 6) - (wd - 1), 7)
    off = np.where(nxt == 0, 0, np.mod(nxt - start, 7) - np.mod(wd - start, 7))
    return np.where(a + off < first, a + 7, a), np.where(b + off > last, b - 7, b)


def _weekday_dates(name, args, pick):
    """pick(first, last) for the weekday, year, month and next day in args; refused where a week from Sunday and one from
    Monday give different dates, as the pages don't say which day a week begins on"""
    wd = _integers(name, "the weekdays", args[0], 1, 7)
    y = _integers(name, "the years", args[1], 0, 9999)
    m = _integers(name, "the months", args[2], 1, 12)
    nxt = _integers(name, "the next weekdays", args[3], 0, 7)
    sunday, monday = [pick(*_qualifying(wd, y, m, nxt, start)) for start in (1, 2)]
    if np.any(sunday != monday):
        raise _err("%s: this date depends on whether a week begins on Sunday or Monday, which is not settled in Sagebrush." % name)
    return sunday


@bs("lweekdate")
def lweekdate_(weekday, year, month, nextday=0.0, output=Char("datenum")):
    """d = lweekdate(weekday, year, month, nextDay, outputType): the last such weekday of the month"""
    dt = _as_datetime("lweekdate", output)
    args, shape = _together("lweekdate", [_double(a, "lweekdate", "the weekday, year, month and next day")
                                          for a in (weekday, year, month, nextday)])
    return _output(_weekday_dates("lweekdate", args, lambda first, last: last), shape, dt)


@bs("nweekdate")
def nweekdate_(n, weekday, year, month, nextday=0.0, output=Char("datenum")):
    """d = nweekdate(n, weekday, year, month, nextDay, outputType): the n-th such weekday of the month, 0 without one"""
    dt = _as_datetime("nweekdate", output)
    args, shape = _together("nweekdate", [_double(a, "nweekdate", "n, the weekday, year, month and next day")
                                          for a in (n, weekday, year, month, nextday)])
    k = _integers("nweekdate", "the occurrences", args[0], 1, 5)

    def pick(first, last):
        d = first + 7 * (k - 1)
        return np.where(d > last, 0.0, d)
    d = _weekday_dates("nweekdate", args[1:], pick)
    if dt and np.any(d == 0):
        # (the page's datetime for this, 31 December of 1 BCE, is not that of its date number 0)
        raise _err("nweekdate: the month has no such weekday that many times; Sagebrush gives no datetime for it. "
                   "The output type 'datenum' gives 0.")
    return _output(d, shape, dt)


# ------------------------------------------------------------------ months and weeks

@bs("months")
def months_(start, end, flag=1.0):
    """n = months(start, end, endMonthFlag): the whole months from one date to another, negative backwards"""
    (a, sa), (b, sb) = _numbers(start, "months"), _numbers(end, "months")
    f = _double(flag, "months", "the end-of-month flag", True)
    for v, s in ((start, sa), (end, sb), (flag, _m._dims(f))):
        if not _d._is_date_text(v) and _m._prod(s) != 1 and (len(s) != 2 or s[1] != 1):
            raise _err("months: give several date numbers or flags as a column: the page doesn't say what shape a row gives.")
    sizes = {n for n in (a.size, b.size, _m._numel(f)) if n != 1} or {1}
    if len(sizes) > 1:
        raise _err("months: the inputs must have the same number of dates, or one.")
    n = sizes.pop()
    a, b, f = [np.broadcast_to(x, (n,)) for x in (a, b, _d._colmajor(f))]
    if not np.all((f == 0) | (f == 1)):
        raise _err("months: the end-of-month flag must be 0 or 1.")
    (ya, ma, da), (yb, mb, db) = _ymd(a), _ymd(b)
    ends = (da == _d._days_in_month(ya, ma)) & (db == _d._days_in_month(yb, mb)) & (f == 1)
    span = (yb - ya) * 12 + (mb - ma)
    back = span < 0
    if np.any(back & ends & (db > da)):
        raise _err("months: how the end-of-month rule counts backwards to a longer month is not settled in Sagebrush. "
                   "Use the flag 0, or exchange the dates.")
    whole = np.where(back, db <= da, (db >= da) | ends)
    # (one day of the month, and the time of day decides: the page has dates alone)
    ta, tb = a - np.floor(a), b - np.floor(b)
    if np.any((span != 0) & ((db == da) | ends) & np.where(back, tb > ta, tb < ta)):
        raise _err("months: dates whose time of day decides about a whole month are not supported in Sagebrush.")
    return _d._column(np.where(whole | (span == 0), span, span - np.where(back, -1, 1)))


@bs("weeknum")
def weeknum_(d, w=1.0, e=0.0):
    """n = weeknum(d, w, e): the week of the year, weeks beginning on weekday w; with e = 1, week 1 is the first longer
    than three days"""
    if type(d) is _d.Datetime:
        if np.any(np.isinf(d.a)):
            raise _err("weeknum: the dates must be finite.")
        n, shape = _d._day_of(_d._wall(d)) + _EPOCH, d.shape
    else:
        n, shape = _numbers(d, "weeknum")
        n = np.floor(n)
    D = _m._box(n.reshape(_m._stored(shape)))
    (n, w, e), shape = _together("weeknum", [D, _double(w, "weeknum", "the first weekdays"),
                                             _double(e, "weeknum", "the European flag", True)])
    w, e = _integers("weeknum", "the first weekdays", w, 1, 7), _integers("weeknum", "the European flag", e, 0, 1)
    out = np.full(n.size, np.nan)
    ok = np.isfinite(n)
    if ok.any():
        n, w, e = n[ok], w[ok], e[ok]
        y = _ymd(n)[0]
        one = _first(y, np.ones_like(y))
        # (the days of 1 January's week before it; date number 1 is a Saturday)
        lead = np.mod((one - 1 + 6) - (w - 1), 7)
        k = np.floor((n - one + lead) / 7) + 1
        european = np.where(lead > 3, np.maximum(k - 1, 1), k)
        new = _first(y + 1, np.ones_like(y))
        lead = np.mod((new - 1 + 6) - (w - 1), 7)
        if np.any((e == 1) & (n >= new - lead) & (lead <= 3)):
            raise _err("weeknum: the European number of a day in December whose week is the next year's first is not settled in "
                       "Sagebrush: its last week, or week 1. week(t, 'iso-weekofyear') gives the ISO week.")
        out[ok] = np.where(e == 1, european, k)
    return _m._box(out.reshape(_m._stored(shape)))
