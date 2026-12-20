"""MATLAB's datetime, duration and calendarDuration (design/matlab-datetime.md), from MathWorks' documentation and
black-box behaviour: construction and display (the first part; arithmetic, comparisons, text input and time zones
come next).

Each class is a value object (_m.ValueObj): its whole array is one object, as in MATLAB, holding `a`, a float64 array
of its elements in column-major order, and `shape`. A datetime's element is milliseconds since 1970-01-01 00:00:00 on
the proleptic Gregorian calendar (no leap seconds; NaN is NaT); a duration's, milliseconds; a calendarDuration's, a row
of months, days and milliseconds."""

import math as _math
import time as _time

import numpy as np

import _matlab as _m
from _matlab import _err, Char, Str, StrArr, Cell, _bi

_MS_DAY = 86400000.0
_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
           "November", "December"]
_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
DEFAULT_FORMAT = "dd-MMM-uuuu HH:mm:ss"
DEFAULT_DATE = "dd-MMM-uuuu"


# ------------------------------------------------------------------ the calendar

def _days_from_civil(y, m, d):
    """days since 1970-01-01 of the proleptic Gregorian dates (y, m, d), month and day already normalized
    (H. Hinnant's days_from_civil, vectorized)"""
    y = y - (m <= 2)
    era = np.floor_divide(y, 400)
    yoe = y - era * 400
    mp = (m + 9) % 12
    doy = (153 * mp + 2) // 5 + d - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468


def _civil_from_days(z):
    """(y, m, d) of days since 1970-01-01 (int64 arrays)"""
    z = z + 719468
    era = np.floor_divide(z, 146097)
    doe = z - era * 146097
    yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
    y = yoe + era * 400
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
    mp = (5 * doy + 2) // 153
    d = doy - (153 * mp + 2) // 5 + 1
    m = np.where(mp < 10, mp + 3, mp - 9)
    return y + (m <= 2), m, d


def _ms_of(Y, M, D, H=0.0, MI=0.0, S=0.0, MS=0.0):
    """milliseconds since the epoch of components (arrays of one shape): months beyond 12 and days beyond a month
    carry over, and fractional days, hours, minutes and seconds count, as datetime's page describes"""
    Y = np.asarray(Y, dtype=np.float64)
    M = np.asarray(M, dtype=np.float64)
    D = np.asarray(D, dtype=np.float64)
    bad = ~(np.isfinite(Y) & np.isfinite(M) & np.isfinite(D))
    # (an infinite year, month or day is an infinite datetime, Inf or -Inf, not NaT: its page's Inf rule)
    infs = np.where(np.isinf(Y), Y, np.where(np.isinf(M), M, np.where(np.isinf(D), D, 0.0))) if bad.any() else None
    Yi = np.where(bad, 1970, Y)
    Mi = np.where(bad, 1, M)
    Di = np.where(bad, 1, D)
    # (whole months and years carried over first; the day, with its fraction, counted from the month's first day)
    mf = np.floor(Mi)
    yy = np.floor(Yi) + np.floor_divide(mf - 1, 12)
    mm = np.mod(mf - 1, 12) + 1
    days = _days_from_civil(yy.astype(np.int64), mm.astype(np.int64), np.ones_like(mm, dtype=np.int64)).astype(np.float64)
    # (a fractional year or month is refused by datetime: its page takes whole numbers there)
    ms = (days + (Di - 1)) * _MS_DAY + ((np.asarray(H, dtype=np.float64) * 60 + np.asarray(MI, dtype=np.float64)) * 60
                                        + np.asarray(S, dtype=np.float64)) * 1000.0 + np.asarray(MS, dtype=np.float64)
    out = np.where(bad, np.nan, ms)
    if infs is not None:
        nan_in = np.isnan(Y) | np.isnan(M) | np.isnan(D)
        out = np.where(bad & ~nan_in & (infs != 0), infs, out)
    return out


def _fields(ms):
    """(year, month, day, hour, minute, seconds with fraction, day of week 1-7 Sunday first, day of year) of finite
    milliseconds (arrays)"""
    days = np.floor(ms / _MS_DAY)
    rem = ms - days * _MS_DAY
    y, mo, d = _civil_from_days(days.astype(np.int64))
    h = np.floor(rem / 3600000.0)
    rem = rem - h * 3600000.0
    mi = np.floor(rem / 60000.0)
    s = (rem - mi * 60000.0) / 1000.0
    dow = (days.astype(np.int64) + 4) % 7 + 1
    doy = days.astype(np.int64) - _days_from_civil(y, np.ones_like(y), np.ones_like(y)) + 1
    return y, mo, d, h, mi, s, dow, doy


# ------------------------------------------------------------------ display formats

def _tokens(fmt):
    """a format's parts: (letter run) or literal text; 'quoted' text is literal, '' a quote"""
    out = []
    i = 0
    n = len(fmt)
    while i < n:
        c = fmt[i]
        if c == "'":
            j = i + 1
            lit = []
            while j < n:
                if fmt[j] == "'":
                    if j + 1 < n and fmt[j + 1] == "'":
                        lit.append("'")
                        j += 2
                        continue
                    break
                lit.append(fmt[j])
                j += 1
            out.append((None, "'" if j == i + 1 else "".join(lit)))
            i = j + 1
        elif c.isascii() and c.isalpha():
            j = i
            while j < n and fmt[j] == c:
                j += 1
            out.append((c, j - i))
            i = j
        else:
            out.append((None, c))
            i += 1
    return out


def _render(fmt, y, mo, d, h, mi, s, dow, doy):
    """one datetime's text in format fmt (its fields, Python numbers)"""
    out = []
    # (the seconds and their fraction, rounded to the nearest microsecond, the precision a float64 number of
    # milliseconds keeps for these dates: the float's last bits never show, so 6.12345 s is 06.12345, not 06.12344)
    tot = int(round(s * 1e6))
    whole, us = divmod(tot, 1000000)
    if whole >= 60:
        whole, us = 59, 999999
    ns = us * 1000
    for c, n in _tokens(fmt):
        if c is None:
            out.append(n)
        elif c == "y":
            if n == 2:
                out.append("%02d" % (abs(y) % 100))
            else:
                out.append(("-" if y < 0 else "") + str(abs(y)).zfill(n))
        elif c == "u":
            # (the ISO year: never cut to two digits, uu included)
            out.append(("-" if y < 0 else "") + str(abs(y)).zfill(n))
        elif c == "Q":
            q = (mo - 1) // 3 + 1
            out.append(str(q).zfill(n) if n <= 2 else ("Q%d" % q if n == 3 else ["1st", "2nd", "3rd", "4th"][q - 1] + " quarter"))
        elif c == "W":
            # (the week of the month, weeks starting on Sunday: the 1st's weekday sets the first week)
            first = (dow - 1 - (d - 1)) % 7
            out.append(str((d - 1 + first) // 7 + 1).zfill(n))
        elif c == "M" or c == "L":
            out.append(str(mo).zfill(n) if n <= 2 else (_MONTHS[mo - 1][:3] if n == 3 else
                                                        (_MONTHS[mo - 1] if n == 4 else _MONTHS[mo - 1][0])))
        elif c == "d":
            out.append(str(d).zfill(n))
        elif c == "D":
            out.append(str(doy).zfill(n))
        elif c in "eEc":
            name = _DAYS[dow - 1]
            if c in "ec" and n <= 2:
                out.append(str(dow).zfill(n))
            else:
                out.append(name[:3] if n <= 3 else (name if n == 4 else name[0]))
        elif c == "a":
            out.append("AM" if h < 12 else "PM")
        elif c == "h":
            out.append(str(int(h) % 12 or 12).zfill(n))
        elif c == "H":
            out.append(str(int(h)).zfill(n))
        elif c == "k":
            out.append(str(int(h) or 24).zfill(n))
        elif c == "K":
            out.append(str(int(h) % 12).zfill(n))
        elif c == "m":
            out.append(str(int(mi)).zfill(n))
        elif c == "s":
            out.append(str(int(whole)).zfill(n))
        elif c == "S":
            # (fractional seconds, truncated to n digits, as the format's page shows: from the nanoseconds nearest the
            # stored value, so 6.12345 s shows 06.12345 and 1.000001 s 01.000001, not a float's 06.12344)
            out.append(str(ns).zfill(9)[:n])
        elif c in "zZxXOVvG":
            # (an unzoned datetime has no time zone or offset: the zone letters show nothing; time zones come later)
            if c == "G":
                out.append("CE" if y > 0 else "BCE")
        else:
            raise _err("Unrecognized format character '%s'." % c)
    return "".join(out)


def _texts(t, fmt=None):
    """a datetime array's elements as text, in its format (or fmt)"""
    fmt = fmt or t.format_()
    out = []
    a = t.a
    ok = np.isfinite(a)
    if ok.any():
        f = _fields(a[ok])
        cols = [x.tolist() for x in f]
    k = 0
    for good, x in zip(ok.tolist(), a.tolist()):
        if good:
            out.append(_render(fmt, *(c[k] for c in cols)))
            k += 1
        else:
            out.append("NaT" if x != x else ("Inf" if x > 0 else "-Inf"))
    return out


def _grid(texts, shape, right):
    """display rows of an array's element texts: three spaces before each column, the column's elements padded to
    its width (left-aligned, or right-aligned for durations), as MATLAB's display"""
    rows = shape[0]
    cols = _m._prod(shape[1:]) if len(shape) > 1 else 1
    # (every column as wide as the array's widest element)
    w = [max([len(x) for x in texts] or [0])] * cols
    lines = []
    for i in range(rows):
        parts = []
        for j in range(cols):
            x = texts[j * rows + i]
            parts.append("   " + (x.rjust(w[j]) if right else x.ljust(w[j])))
        lines.append("".join(parts))
    return lines


def _blocks_of(v, texts, right=False):
    d = v.shape
    name = v.mclass
    if len(v.a) == 0:
        return [], ["  %s empty %s array" % (_m._dimstr(d), name)], True
    if len(d) > 2:
        raise _err("Display of an N-D %s array is not supported in Sagebrush yet." % name)
    if len(v.a) == 1:
        return ["  %s" % name], [_grid(texts, (1, 1), right)[0]], True
    # (the documentation's layout, the Live Editor's, says "3×1 datetime"; the Command Window "3×1 datetime array")
    return ["  %s %s%s" % (_m._dimstr(d), name, "" if _m._doc_layout() else " array")], ["\n".join(_grid(texts, d, right))], True


# ------------------------------------------------------------------ text in a format (for comparisons)

# (the format letters text equality reads, each at its exact width: anything else is refused, never guessed)
_TEXT_TOKENS = "yyyy, uuuu, uu (a four-digit year), MM, MMM, MMMM, dd, HH, mm, ss, and S to SSSSSSSSS after a '.'"


def _text_refused(what, fmt):
    return _err("Comparison of a %s with text in the format '%s' is not supported in Sagebrush yet: text is read in the "
                "letters %s." % (what, fmt, _TEXT_TOKENS))


def _parse(fmt, text):
    """the milliseconds of text read in format fmt exactly (the letters in _TEXT_TOKENS, each at its documented width,
    and literal text), or None when the text doesn't match; a format with other letters raises, as does a date that
    is only partly given (a time-only format reads today's date)"""
    import re as _re
    from decimal import Decimal as _Decimal
    pat = []
    groups = []
    toks = _tokens(fmt)
    for idx, (c, n) in enumerate(toks):
        if c is None:
            pat.append(_re.escape(n))
        elif (c == "y" and n == 4) or (c == "u" and n in (2, 4)):
            pat.append("(\\d{4})")
            groups.append(("y", n))
        elif c == "M" and n == 2 or c in "dHms" and n == 2:
            pat.append("(\\d{2})")
            groups.append((c, n))
        elif c == "M" and n in (3, 4):
            pat.append("([A-Za-z]+)")
            groups.append(("Mname", n))
        elif c == "S" and n <= 9 and idx > 0 and toks[idx - 1] == (None, "."):
            pat.append("(\\d{%d})" % n)
            groups.append(("S", n))
        else:
            raise _text_refused("datetime", fmt)
    have = {g[0] for g in groups}
    date = {"y", "M", "Mname", "d"} & have
    if date and not ({"y", "d"} <= have and ({"M", "Mname"} & have)):
        raise _text_refused("datetime", fmt)
    m = _re.fullmatch("".join(pat), text)
    if not m:
        return None
    if date:
        y, mo, d = 1970, 1, 1
    else:
        # (a time-only format: today's date, as MATLAB reads such text)
        today = _now(0.0, None, True).a[0]
        y, mo, d = (int(x[0]) for x in _civil_from_days(np.array([int(_math.floor(today / _MS_DAY))])))
    h, mi, s, frac = 0, 0, 0, 0.0
    for (c, n), g in zip(groups, m.groups()):
        if c == "Mname":
            names = [x.lower() for x in _MONTHS] if n == 4 else [x[:3].lower() for x in _MONTHS]
            if g.lower() not in names:
                return None
            mo = names.index(g.lower()) + 1
        elif c == "S":
            # (the fraction read exactly, in milliseconds: '.001' is 1 ms, never 0.9999...)
            frac = float(_Decimal("0." + g) * 1000)
        else:
            v = int(g)
            if c == "y":
                y = v
            elif c == "M":
                mo = v
            elif c == "d":
                d = v
            elif c == "H":
                h = v
            elif c == "m":
                mi = v
            elif c == "s":
                s = v
    # (a field out of its range doesn't name a date: 13 for a month, 32 for a day)
    if not (1 <= mo <= 12 and 1 <= d <= int(_days_in_month_one(y, mo)) and h <= 23 and mi <= 59 and s <= 59):
        return None
    return float(_ms_of(np.array([y]), np.array([mo]), np.array([d]), h, mi, s, frac)[0])


def _days_in_month_one(y, m):
    ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
    return _days_from_civil(np.array([ny]), np.array([nm]), np.array([1]))[0] - _days_from_civil(
        np.array([y]), np.array([m]), np.array([1]))[0]


def _from_text(t, v):
    """text compared with datetime t, read in t's format exactly: a datetime; text that isn't a date in that format
    raises (never a guessed true or false)"""
    if type(v) is Cell:
        texts = [_m._text(x) for x in v.a]
        shape = v.shape
    elif type(v) is StrArr:
        texts = list(v.a)
        shape = v.shape
    else:
        texts = [_m._text(v)]
        shape = (1, 1)
    vals = []
    fmt = t.format_()
    for x in texts:
        ms = _parse(fmt, x) if x is not None else None
        if ms is None:
            raise _err("Unable to read the text '%s' as a datetime in the format '%s'." % (x, fmt),
                       "MATLAB:datetime:ParseErr")
        vals.append(ms)
    return Datetime(np.array(vals), shape, t.fmt, t.dateonly)


def _dur_from_text(d, v):
    """text compared with duration d, read exactly in d's digital format (dd:hh:mm:ss, hh:mm:ss, mm:ss or hh:mm, with an
    optional fraction of seconds); for a unit format (hours(1): '1 hr'), only hh:mm:ss or dd:hh:mm:ss text, the
    unambiguous layouts; anything else raises"""
    import re as _re
    from decimal import Decimal
    if type(v) is StrArr or type(v) is Cell:
        # (an array of text: each element read by the same exact rules, the result of its size)
        texts = list(v.a) if type(v) is StrArr else [_m._text(x) if _m._istext(x) else None for x in v.a]
        vals = []
        for x in texts:
            if x is None:
                raise _err("Unable to read a missing or non-text element as a duration.", "MATLAB:duration:ParseErr")
            vals.append(_dur_from_text(d, Char(x)).a[0])
        return Duration(np.array(vals), v.shape)
    if not _m._istext(v):
        return None
    text = _m._text(v).strip()
    fmt = d.format_()
    if fmt in _UNITS:
        n = text.split(".")[0].count(":") + 1
        layout = {3: ["hh", "mm", "ss"], 4: ["dd", "hh", "mm", "ss"]}.get(n)
        if layout is None:
            raise _err("Comparison of a duration in the format '%s' with the text '%s' is not supported in Sagebrush "
                       "yet: give the text as hh:mm:ss or dd:hh:mm:ss." % (fmt, text))
    else:
        layout = fmt.partition(".")[0].split(":")
    m = _re.fullmatch(r"(-?)(\d+(?::\d+){%d})(\.\d+)?" % (len(layout) - 1), text)
    if not m or (m.group(3) and layout[-1] != "ss"):
        raise _err("Unable to read the text '%s' as a duration in the format '%s'." % (text, fmt),
                   "MATLAB:duration:ParseErr")
    unit = {"dd": 86400, "hh": 3600, "mm": 60, "ss": 1}
    parts = [int(x) for x in m.group(2).split(":")]
    # (in milliseconds, exactly: '00:00:01.001' is 1001 ms, as duration(0,0,1,1) is)
    ms = Decimal(sum(p * unit[u] for p, u in zip(parts, layout)) * 1000) + (Decimal(m.group(3)) * 1000 if m.group(3)
                                                                             else 0)
    return Duration(np.array([float(-ms if m.group(1) else ms)]), (1, 1))


def equal_text(a, b):
    """isequal of a datetime or duration with text, read exactly in the value's format (refused, never guessed, where
    that can't be done); None when neither side is such a pair"""
    for x, y in ((a, b), (b, a)):
        if type(x) is Datetime and (_m._istext(y) or type(y) in (Cell, StrArr)):
            return _from_text(x, y)
        if type(x) is Duration and (_m._istext(y) or type(y) in (Cell, StrArr)):
            return _dur_from_text(x, y)
    return None


# ------------------------------------------------------------------ the classes

class Datetime(_m.ValueObj):
    """a datetime array"""
    __slots__ = ("a", "shape", "fmt", "dateonly")
    mclass = "datetime"
    fill = float("nan")

    def __init__(self, a, shape, fmt=None, dateonly=False):
        self.a = np.asarray(a, dtype=np.float64).reshape(-1)
        self.shape = tuple(shape)
        self.fmt = fmt
        self.dateonly = dateonly

    def _like(self, items, shape):
        return Datetime(np.array(items, dtype=np.float64).reshape(-1) if len(items) else np.zeros(0), shape,
                        self.fmt, self.dateonly)

    def copy(self):
        return Datetime(self.a.copy(), self.shape, self.fmt, self.dateonly)

    def format_(self):
        if self.fmt is not None:
            return self.fmt
        # (the default format: a date only when every value has no time of day, else the date and time)
        if self.dateonly:
            fin = self.a[np.isfinite(self.a)]
            if not np.any(np.mod(fin, _MS_DAY)):
                return DEFAULT_DATE
        return DEFAULT_FORMAT

    def convert(self, v):
        if type(v) is Datetime:
            return v
        raise _err("All inputs must be datetimes or date/time character vectors or date/time strings.",
                   "MATLAB:datetime:InvalidComparison")

    def blocks(self):
        return _blocks_of(self, _texts(self))

    def elem_text(self):
        return _texts(self)[0]

    def getprop(self, name):
        if name == "Format":
            return Char(self.format_())
        if name == "TimeZone":
            return Char("")
        k = _COMPONENTS.get(name)
        if k is None:
            raise _err("Unrecognized property '%s' for class 'datetime'." % name, "MATLAB:datetime:UnrecognizedProperty")
        out = np.full(len(self.a), np.nan)
        ok = np.isfinite(self.a)
        if ok.any():
            out[ok] = _fields(self.a[ok])[k]
        return _m._box(out.reshape(_m._stored(self.shape)))

    def setprop(self, name, v):
        if name == "Format":
            return Datetime(self.a, self.shape, _format_opt({"Format": v}), self.dateonly)
        if name == "TimeZone":
            if _m._istext(v) and _m._text(v) == "":
                return self
            raise _err("Time zones are not supported in Sagebrush yet: a datetime here has no time zone.")
        k = _COMPONENTS.get(name)
        if k is None:
            raise _err("Unrecognized property '%s' for class 'datetime'." % name, "MATLAB:datetime:UnrecognizedProperty")
        n = len(self.a)
        new = np.broadcast_to(_m._arr(v).astype(np.float64).reshape(-1), (n,)) if _m._numel(v) in (1, n) else None
        if new is None:
            raise _err("Unable to perform assignment because the left and right sides have a different number of elements.")
        out = self.a.copy()
        ok = np.isfinite(out)
        if ok.any():
            f = [np.asarray(x, dtype=np.float64) for x in _fields(out[ok])[:6]]
            f[k] = new[ok]
            out[ok] = _ms_of(*f)
        # (setting a time component makes the default format show the time)
        return Datetime(out, self.shape, self.fmt, self.dateonly and k < 3)


_COMPONENTS = {"Year": 0, "Month": 1, "Day": 2, "Hour": 3, "Minute": 4, "Second": 5}


class Duration(_m.ValueObj):
    """a duration array: fmt None is hh:mm:ss; a unit format ('s', 'm', 'h', 'd', 'y') shows a number of units"""
    __slots__ = ("a", "shape", "fmt")
    mclass = "duration"
    fill = float("nan")

    def __init__(self, a, shape, fmt=None):
        self.a = np.asarray(a, dtype=np.float64).reshape(-1)
        self.shape = tuple(shape)
        self.fmt = fmt

    def _like(self, items, shape):
        return Duration(np.array(items, dtype=np.float64).reshape(-1) if len(items) else np.zeros(0), shape, self.fmt)

    def copy(self):
        return Duration(self.a.copy(), self.shape, self.fmt)

    def format_(self):
        return self.fmt or "hh:mm:ss"

    def convert(self, v):
        if type(v) is Duration:
            return v
        if type(v) is float or type(v) is bool or type(v) is np.ndarray and v.dtype.kind in "fiub":
            # (numbers among durations are days, as duration's page says: [seconds(1:3) NaN] ends in NaN)
            return Duration(_colmajor(v) * _MS_DAY, _m._dims(v), self.fmt)
        raise _err("Unable to concatenate a duration array with a %s array." % _m.class_(v))

    def blocks(self):
        return _blocks_of(self, [_dur_text(x, self.format_()) for x in self.a.tolist()], right=True)

    def elem_text(self):
        return _dur_text(float(self.a[0]), self.format_())

    def getprop(self, name):
        if name == "Format":
            return Char(self.format_())
        raise _err("Unrecognized property '%s' for class 'duration'." % name)

    def setprop(self, name, v):
        if name == "Format":
            f = _format_arg(v)
            _check_dur_format(f)
            return Duration(self.a, self.shape, f)
        raise _err("Unrecognized property '%s' for class 'duration'." % name)


_UNITS = {"s": (1000.0, "sec", "sec"), "m": (60000.0, "min", "min"), "h": (3600000.0, "hr", "hr"),
          "d": (_MS_DAY, "day", "days"), "y": (365.2425 * _MS_DAY, "yr", "yrs")}


def _g5(x):
    """a number as duration's unit formats show it: up to 5 significant digits"""
    t = "%.5g" % x
    if "e" in t:
        return t
    return t


def _dur_text(ms, fmt):
    if ms != ms:
        return "NaN"
    if ms in (float("inf"), float("-inf")):
        return ("-" if ms < 0 else "") + "Inf"
    if fmt in _UNITS:
        size, one, many = _UNITS[fmt]
        x = ms / size
        return "%s %s" % (_g5(x), one if x == 1 else many)
    # (a digital format: dd:hh:mm:ss, hh:mm:ss, mm:ss, hh:mm, with .S… for fractional seconds; counted in whole
    # nanoseconds from the nearest microsecond, so 0.999999999 s with nine S is 00:00:00.999999999's neighbour, never
    # a malformed carry)
    neg = ms < 0
    base, _, frac = fmt.partition(".")
    parts = base.split(":")
    nf = len(frac)
    ns = int(round(abs(ms) * 1e6))
    # (the fraction shown is cut to nf digits: the rest of the nanoseconds drop, as the format's page shows)
    cut = 10 ** (9 - nf)
    ns -= ns % cut
    units = {"dd": 86400, "hh": 3600, "mm": 60, "ss": 1}
    secs, fns = divmod(ns, 1000000000)
    out = []
    rem = secs
    for k, p in enumerate(parts):
        u = units[p]
        whole, rem = divmod(rem, u) if k < len(parts) - 1 else (rem // u, 0)
        out.append("%02d" % whole)
    text = ":".join(out)
    if nf and parts[-1] == "ss":
        text += "." + str(fns).zfill(9)[:nf]
    return ("-" if neg and (secs or fns) else "") + text


class CalDuration(_m.ValueObj):
    """a calendarDuration array: each element a row (months, days, milliseconds)"""
    __slots__ = ("a", "shape", "fmt")
    mclass = "calendarDuration"
    fill = np.array([np.nan, np.nan, np.nan])

    def __init__(self, a, shape, fmt=None):
        self.a = np.asarray(a, dtype=np.float64).reshape(-1, 3)
        self.shape = tuple(shape)
        self.fmt = fmt

    def _like(self, items, shape):
        return CalDuration(np.array(items, dtype=np.float64).reshape(-1, 3) if len(items) else np.zeros((0, 3)), shape,
                           self.fmt)

    def copy(self):
        return CalDuration(self.a.copy(), self.shape, self.fmt)

    def format_(self):
        return self.fmt or "ymdt"

    def convert(self, v):
        if type(v) is CalDuration:
            return v
        raise _err("Unable to concatenate a calendarDuration array with a %s array." % _m.class_(v))

    def blocks(self):
        # (a zero shows the unit the array's other values use: 0mo among months alone, else 0d)
        a = self.a
        fin = np.isfinite(a).all(axis=1)
        months_only = bool(np.any(a[fin, 0] != 0)) and not np.any(a[fin, 1:] != 0)
        zero = "0mo" if months_only else "0d"
        return _blocks_of(self, [_cal_text(r, self.format_(), zero) for r in a.tolist()], right=True)

    def elem_text(self):
        r = self.a[0].tolist()
        return _cal_text(r, self.format_(), "0mo" if r[0] and not r[1] and not r[2] else "0d")

    def getprop(self, name):
        if name == "Format":
            return Char(self.format_())
        raise _err("Unrecognized property '%s' for class 'calendarDuration'." % name)

    def setprop(self, name, v):
        if name == "Format":
            f = _format_arg(v)
            _check_cal_format(f)
            return CalDuration(self.a, self.shape, f)
        raise _err("Unrecognized property '%s' for class 'calendarDuration'." % name)


def _check_cal_format(f):
    """a calendarDuration format: letters of y q m w d t, in that order, each once, with m, d and t, as its page
    requires"""
    order = "yqmwdt"
    ks = [order.find(c) for c in f]
    if not f or -1 in ks or ks != sorted(set(ks)) or not all(c in f for c in "mdt"):
        raise _err("Invalid calendarDuration format '%s': use the letters y, q, m, w, d and t in that order, with m, d "
                   "and t." % f)


def _num(x):
    return "%d" % x if x == int(x) else _g5(x)


def _cal_text(r, fmt, zero="0d"):
    mo, d, ms = r
    if mo != mo or d != d or ms != ms:
        return "NaN"
    out = []
    mo = int(mo)
    sign = "-" if mo < 0 else ""
    am = abs(mo)
    if "y" in fmt:
        y, am = divmod(am, 12)
        if y:
            out.append("%s%dy" % (sign, y))
    if "q" in fmt:
        q, am = divmod(am, 3)
        if q:
            out.append("%s%dq" % (sign, q))
    if am:
        out.append("%s%dmo" % (sign, am))
    d = int(d)
    if "w" in fmt:
        w, rd = divmod(abs(d), 7)
        if w:
            out.append("%s%dw" % ("-" if d < 0 else "", w))
        d = rd if d >= 0 else -rd
    if d:
        out.append("%dd" % d)
    if ms and "t" in fmt:
        neg = ms < 0
        s = abs(ms) / 1000.0
        h = int(s // 3600)
        s -= h * 3600
        mi = int(s // 60)
        s -= mi * 60
        sg = "-" if neg else ""
        out.append("%s%dh %s%dm %s%ss" % (sg, h, sg, mi, sg, _num(round(s, 4))))
    if not out:
        return zero
    return " ".join(out)


# ------------------------------------------------------------------ arguments

def _format_opt(opts):
    """a datetime constructor's 'Format' option: None for the default"""
    if "Format" not in opts:
        return None
    f = _format_arg(opts["Format"])
    if f.lower() in ("default", "defaultdate", "preserveinput"):
        return None if f.lower() != "defaultdate" else DEFAULT_DATE
    _check_format(f)
    return f


def _no_zone(opts):
    if "TimeZone" in opts and not (_m._istext(opts["TimeZone"]) and _m._text(opts["TimeZone"]) == ""):
        raise _err("Time zones are not supported in Sagebrush yet: datetime's 'TimeZone' must be ''.")


def _format_arg(v):
    if not _m._istext(v):
        raise _err("The format must be a character vector or string scalar.")
    return _m._text(v)


def _check_format(f):
    for c, n in _tokens(f):
        if c == "B":
            raise _err("Time standards (the format character 'B') are not supported in Sagebrush yet.")
        if c is not None and c not in "yuQMLdDeEcahHkKmsSzZxXOVvGW":
            raise _err("Unrecognized format character '%s' in the datetime format '%s'." % (c, f))
        if c == "S" and n > 9:
            raise _err("The datetime format '%s' has more than nine digits of fractional seconds (S)." % f)


def _check_dur_format(f):
    if f in _UNITS:
        return
    base, _, frac = f.partition(".")
    if base not in ("dd:hh:mm:ss", "hh:mm:ss", "mm:ss", "hh:mm") or (frac and (set(frac) != {"S"} or len(frac) > 9 or
                                                                                not base.endswith("ss"))):
        raise _err("Invalid duration format '%s'." % f)


def _split_nv(args, names):
    """(positional arguments, {name: value}) of a call whose trailing arguments are name-value pairs among names
    (case-insensitive, as the documentation's Name=Value syntax passes them)"""
    pos = list(args)
    opts = {}
    low = {n.lower(): n for n in names}
    while len(pos) >= 2 and _m._istext(pos[-2]) and _m._text(pos[-2]).lower() in low:
        opts[low[_m._text(pos[-2]).lower()]] = pos[-1]
        pos = pos[:-2]
    # (a name earlier in the list, between other pairs, is found too)
    k = 0
    while k < len(pos) - 1:
        if _m._istext(pos[k]) and _m._text(pos[k]).lower() in low and k > 0:
            opts.setdefault(low[_m._text(pos[k]).lower()], pos[k + 1])
            del pos[k:k + 2]
            continue
        k += 1
    return pos, opts


def _whole(cols, what):
    for c in cols:
        if np.any(np.isfinite(c) & (c != np.floor(c))):
            raise _err("%s must be integer values." % what)


def _numeric(v, what):
    t = type(v)
    if t is float or t is bool or t is np.ndarray and v.dtype.kind in "fiub":
        return _m._arr(v).astype(np.float64)
    raise _err("%s must be numeric." % what)


def _common(arrays):
    """the shape the arrays share (each scalar or of one size), as datetime's and duration's pages require"""
    shape = None
    for a in arrays:
        if _m._numel(a) != 1:
            d = _m._dims(a)
            if shape is None:
                shape = d
            elif d != shape:
                raise _err("Input arrays must be the same size or scalars.", "MATLAB:datetime:InputSizeMismatch")
    return shape or (1, 1)


def _flat(v, n):
    """a numeric argument's elements in column-major order (Sagebrush's arrays are stored so that reshape(-1) is
    that order), a scalar repeated n times"""
    a = np.asarray(_m._arr(v), dtype=np.float64).reshape(-1)
    return np.broadcast_to(a, (n,)) if a.size == 1 else a


def _colmajor(v):
    """a numeric value's elements in MATLAB's column-major order"""
    a = _m._arr(v).astype(np.float64)
    return a.reshape(-1)


# ------------------------------------------------------------------ constructors

@_bi("datetime")
def datetime_(nargout, *args):
    """t = datetime(Y,M,D), datetime(Y,M,D,H,MI,S[,MS]), datetime(DateVectors), datetime('now'|'today'|...),
    datetime(X,'ConvertFrom',type), with 'Format'"""
    pos, opts = _split_nv(args, ("Format", "ConvertFrom", "TimeZone", "InputFormat", "Locale", "PivotYear",
                                 "Epoch", "TicksPerSecond", "TimeStandard"))
    fmt = _format_opt(opts)
    _no_zone(opts)
    for k in ("InputFormat", "Locale", "PivotYear", "TimeStandard"):
        if k in opts:
            raise _err("datetime's '%s' option is not supported in Sagebrush yet." % k)
    if "ConvertFrom" in opts:
        if len(pos) != 1:
            raise _err("datetime(X,'ConvertFrom',type) takes one array X.")
        return _convert_from(pos[0], opts, fmt)
    if not pos:
        return _now(0.0, fmt, False)
    if len(pos) == 1 and _m._istext(pos[0]):
        word = _m._text(pos[0]).lower()
        if word == "now":
            return _now(0.0, fmt, False)
        if word in ("today", "tomorrow", "yesterday"):
            t = _now(0.0, fmt, True)
            day = np.floor(t.a / _MS_DAY) + {"today": 0, "tomorrow": 1, "yesterday": -1}[word]
            return Datetime(day * _MS_DAY, (1, 1), fmt, True)
        raise _err("Text input to datetime is not supported in Sagebrush yet: give the year, month and day as numbers "
                   "(datetime(Y,M,D)), or 'now', 'today', 'tomorrow' or 'yesterday'.")
    if len(pos) == 1 and type(pos[0]) is Datetime:
        t = pos[0]
        return Datetime(t.a.copy(), t.shape, fmt if fmt is not None else t.fmt, t.dateonly)
    if len(pos) == 1 and (type(pos[0]) is Cell or type(pos[0]) is StrArr or type(pos[0]) is Str):
        raise _err("Text input to datetime is not supported in Sagebrush yet: give the year, month and day as numbers.")
    if len(pos) == 1:
        # (date vectors: rows of [Y M D] or [Y M D H MI S], one datetime per row)
        # (Sagebrush stores a matrix transposed, its reshape(-1) column-major: .T is MATLAB's rows and columns)
        X = _numeric(pos[0], "DateVectors").T
        if X.ndim != 2 or X.shape[1] not in (3, 6):
            raise _err("Numeric input to datetime must be a matrix of date vectors with 3 or 6 columns, or "
                       "give the year, month and day as separate arguments.", "MATLAB:datetime:InvalidNumericData")
        cols = [X[:, k] for k in range(X.shape[1])]
        return Datetime(_ms_of(*cols), (X.shape[0], 1), fmt, X.shape[1] == 3)
    if len(pos) not in (3, 6, 7):
        raise _err("datetime takes the year, month and day (and the hour, minute and second, and millisecond) as "
                   "numbers.", "MATLAB:datetime:InvalidNumericData")
    arrays = [_numeric(x, "Each date and time component") if type(x) is not float else x for x in pos]
    shape = _common(pos)
    n = _m._prod(shape)
    cols = [_flat(x, n) for x in arrays]
    _whole(cols[:2], "The year and month")
    return Datetime(_ms_of(*cols), shape, fmt, len(pos) == 3)


def _now(offset, fmt, dateonly):
    t = _time.time()
    lt = _time.localtime(t)
    # (an unzoned datetime: the local wall clock)
    ms = (t + lt.tm_gmtoff) * 1000.0 + offset
    return Datetime(np.array([ms]), (1, 1), fmt, dateonly)


_EPOCH_DATENUM = 719529.0  # datenum of 1970-01-01


def _convert_from(X, opts, fmt):
    kind = _m._text(opts["ConvertFrom"]).lower() if _m._istext(opts["ConvertFrom"]) else ""
    a = _numeric(X, "The input")
    shape = _m._dims(X)
    flat = _colmajor(X)
    if kind == "datenum":
        ms = (flat - _EPOCH_DATENUM) * _MS_DAY
    elif kind in ("excel", "excel1900"):
        # (Excel's 1900 system, counting its fictitious 29-Feb-1900: day 60 and after are one day later)
        # (Excel's 1900 system counts a fictitious 29-Feb-1900, day 60: days before it are one day later than the
        # count)
        ms = (flat - 25569.0 + (flat < 61)) * _MS_DAY
    elif kind == "excel1904":
        ms = (flat - 24107.0) * _MS_DAY
    elif kind == "posixtime":
        # (seconds since the epoch keep their own precision: 1/128 s stays 0.0078125, no microsecond rounding)
        return Datetime(flat * 1000.0, shape, fmt, True)
    elif kind == "juliandate":
        ms = (flat - 2440587.5) * _MS_DAY
    elif kind == "modifiedjuliandate":
        ms = (flat - 40587.0) * _MS_DAY
    elif kind == "yyyymmdd":
        y = np.floor(flat / 10000)
        m = np.floor(np.mod(flat, 10000) / 100)
        d = np.mod(flat, 100)
        ms = _ms_of(y, m, d)
    elif kind == "epochtime":
        raise _err("datetime's 'ConvertFrom','epochtime' is not supported in Sagebrush yet.")
    else:
        raise _err("Unrecognized ConvertFrom type. 'ConvertFrom' must be 'datenum', 'excel', 'excel1904', 'posixtime', "
                   "'juliandate', 'modifiedjuliandate' or 'yyyymmdd'.")
    del a
    # (day counts converted to the nearest microsecond, as the conversions' page says: 25569 + 1/86400 is 01.000000)
    ms = np.round(ms * 1000.0) / 1000.0
    return Datetime(ms, shape, fmt, True)


@_bi("NaT")
def nat_(nargout, *args):
    """NaT, NaT(n), NaT(m,n,...): not-a-time"""
    pos, opts = _split_nv(args, ("Format", "TimeZone"))
    fmt = _format_opt(opts)
    _no_zone(opts)
    shape, cls = _m._dimsarg(pos, "NaT")
    if cls is not None:
        raise _err("NaT: the size inputs must be numeric.")
    # (made inside the size and memory admission, as NaN's array is: MATLAB:pmaxsize and MATLAB:nomem before any
    # allocation)
    with _m._made(shape, 8):
        a = np.full(_m._prod(shape), np.nan)
    return Datetime(a, shape, fmt)


def _dur_from(args, size, fmt):
    if len(args) != 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    X = args[0]
    if type(X) is Duration:
        raise _err("Input must be numeric. To convert a duration to a number of units, use the function of the units "
                   "on a duration in Sagebrush's next release.")
    a = _numeric(X, "The input")
    return Duration(_colmajor(X) * size, _m._dims(X), fmt)


@_bi("milliseconds")
def milliseconds_(nargout, *args):
    return _dur_from(args, 1.0, "s")


@_bi("seconds")
def seconds_(nargout, *args):
    return _dur_from(args, 1000.0, "s")


@_bi("minutes")
def minutes_(nargout, *args):
    return _dur_from(args, 60000.0, "m")


@_bi("hours")
def hours_(nargout, *args):
    return _dur_from(args, 3600000.0, "h")


@_bi("days")
def days_(nargout, *args):
    return _dur_from(args, _MS_DAY, "d")


@_bi("years")
def years_(nargout, *args):
    return _dur_from(args, 365.2425 * _MS_DAY, "y")


@_bi("duration")
def duration_(nargout, *args):
    """d = duration(H,MI,S), duration(H,MI,S,MS), duration(X) (rows [H MI S]), with 'Format'"""
    pos, opts = _split_nv(args, ("Format", "InputFormat"))
    fmt = None
    if "Format" in opts:
        fmt = _format_arg(opts["Format"])
        _check_dur_format(fmt)
    if "InputFormat" in opts:
        raise _err("duration's 'InputFormat' option is not supported in Sagebrush yet.")
    if len(pos) == 1:
        if _m._istext(pos[0]) or type(pos[0]) in (Cell, StrArr):
            raise _err("Text input to duration is not supported in Sagebrush yet: give the hours, minutes and seconds "
                       "as numbers.")
        X = _numeric(pos[0], "The input").T
        if X.ndim != 2 or X.shape[1] != 3:
            raise _err("Numeric input to duration must be a matrix with three columns (hours, minutes and seconds).")
        ms = ((X[:, 0] * 60 + X[:, 1]) * 60 + X[:, 2]) * 1000.0
        return Duration(ms, (X.shape[0], 1), fmt)
    if len(pos) not in (3, 4):
        raise _err("duration takes the hours, minutes and seconds (and milliseconds) as numbers.")
    for x in pos:
        _numeric(x, "Each duration component")
    shape = _common(pos)
    n = _m._prod(shape)
    c = [_flat(x, n) for x in pos] + [np.zeros(n)] * (4 - len(pos))
    ms = ((c[0] * 60 + c[1]) * 60 + c[2]) * 1000.0 + c[3]
    return Duration(ms, shape, fmt)


def _cal_from(args, months, days, ms, fmt=None):
    pos, opts = _split_nv(args, ("ArithmeticMethod",))
    if opts:
        raise _err("The 'ArithmeticMethod' option of calendar durations is not supported in Sagebrush yet.")
    args = pos
    if len(args) != 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    X = args[0]
    a = _numeric(X, "The input")
    flat = _colmajor(X)
    if months or days:
        if np.any(np.isfinite(flat) & (flat != np.floor(flat))):
            raise _err("Input must be integer-valued.")
    rows = np.stack([flat * months, flat * days, flat * ms], axis=1)
    return CalDuration(rows, _m._dims(X), fmt)


@_bi("calyears")
def calyears_(nargout, *args):
    return _cal_from(args, 12, 0, 0)


@_bi("calquarters")
def calquarters_(nargout, *args):
    # (shown in quarters: calquarters(16) is 16q, its page shows)
    return _cal_from(args, 3, 0, 0, "qmdt")


@_bi("calmonths")
def calmonths_(nargout, *args):
    return _cal_from(args, 1, 0, 0)


@_bi("calweeks")
def calweeks_(nargout, *args):
    # (shown in weeks: calweeks(16) is 16w)
    return _cal_from(args, 0, 7, 0, "ymwdt")


@_bi("caldays")
def caldays_(nargout, *args):
    return _cal_from(args, 0, 1, 0)


@_bi("calendarDuration")
def calendarduration_(nargout, *args):
    """L = calendarDuration(Y,M,D), calendarDuration(Y,M,D,H,MI,S), calendarDuration(Y,M,D,T) (T a duration)"""
    pos, opts = _split_nv(args, ("Format", "ArithmeticMethod"))
    if "ArithmeticMethod" in opts:
        raise _err("calendarDuration's 'ArithmeticMethod' option is not supported in Sagebrush yet.")
    fmt = None
    if "Format" in opts:
        fmt = _format_arg(opts["Format"])
    if len(pos) == 4 and type(pos[3]) is Duration:
        T = pos[3]
        nums = pos[:3]
        for x in nums:
            _numeric(x, "Each calendarDuration component")
        shape = _common(nums + [T])
        n = _m._prod(shape)
        c = [_flat(x, n) for x in nums]
        tms = np.broadcast_to(T.a, (n,)) if len(T.a) == 1 else T.a
    elif len(pos) in (3, 6):
        for x in pos:
            _numeric(x, "Each calendarDuration component")
        shape = _common(pos)
        n = _m._prod(shape)
        c = [_flat(x, n) for x in pos]
        if len(pos) == 6:
            _whole(c[3:5], "The hours and minutes of a calendarDuration")
        tms = ((c[3] * 60 + c[4]) * 60 + c[5]) * 1000.0 if len(pos) == 6 else np.zeros(n)
        c = c[:3]
    else:
        raise _err("calendarDuration takes the years, months and days (and the hours, minutes and seconds) as numbers.")
    for x in c:
        if np.any(np.isfinite(x) & (x != np.floor(x))):
            raise _err("The years, months and days of a calendarDuration must be integers.")
    rows = np.stack([c[0] * 12 + c[1], c[2], tms], axis=1)
    if fmt is not None:
        _check_cal_format(fmt)
    return CalDuration(rows, shape, fmt)


# ------------------------------------------------------------------ tests of class

@_bi("isdatetime")
def isdatetime_(nargout, x):
    return type(x) is Datetime


@_bi("isduration")
def isduration_(nargout, x):
    return type(x) is Duration


@_bi("iscalendarduration")
def iscalendarduration_(nargout, x):
    return type(x) is CalDuration


@_bi("isnat")
def isnat_(nargout, x):
    if type(x) is not Datetime:
        raise _err("Input must be a datetime array.")
    return _m._box(np.isnan(x.a).reshape(_m._stored(x.shape)))


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
