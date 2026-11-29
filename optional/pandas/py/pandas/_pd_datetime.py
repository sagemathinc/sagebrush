"""Dates and times for Sagebrush's pandas (design-pandas-xlsx-timeseries r1,
PR A): the datetime64[us] dtype, NaT, Timestamp and to_datetime, as pandas
3.1 has them for naive (timezone-free) times.

Sagebrush's numpy has no datetime64 yet, so this lives here, in pandas: a
datetime column is a numpy int64 array of microseconds since 1970-01-01, NaT
being int64's minimum, and its dtype is DatetimeDtype, which prints and
compares as pandas' `datetime64[us]`.  What would hand out numpy datetime64
values (a datetime column's `.values`, `.to_numpy()`) raises
NotImplementedError rather than give another type; a numpy with datetime64
can later replace these internals without changing anything else.  The
microsecond counts are exact (Sagebrush's int64 is exact to 2**53) for the
years 1685 to 2255; outside them a time raises NotImplementedError.

pandas 3.1 makes datetime64[us] from datetime objects, ISO strings and
numbers with a unit alike (measured on the oracle), and that is the only unit
here: a nanosecond time, or any timezone, is NotImplementedError.
"""

import re
from datetime import date, datetime, timedelta

import numpy as np

__all__ = ["DatetimeDtype", "DateParseError", "DT", "NaT", "NAT_INT", "Timestamp", "to_datetime", "as_us", "to_us", "from_us", "is_time", "fmt_times", "resolution"]

NAT_INT = -(2 ** 63)
_EPOCH = datetime(1970, 1, 1)
# (the microseconds exact in Sagebrush's int64: |v| < 2**53)
_EXACT = 2 ** 53


def _subset(what):
    return NotImplementedError("pandas: %s is not in Sagebrush's pandas 0.x subset" % what)


class DatetimeDtype(object):
    """numpy's datetime64[us], as pandas shows it: str 'datetime64[us]',
    repr dtype('<M8[us]')."""

    __slots__ = ()
    name = "datetime64[us]"
    kind = "M"
    str = "<M8[us]"
    unit = "us"

    def __repr__(self):
        return "dtype('<M8[us]')"

    def __str__(self):
        return "datetime64[us]"

    def __eq__(self, other):
        return isinstance(other, DatetimeDtype) or (isinstance(other, type("")) and other in ("datetime64[us]", "M8[us]", "<M8[us]"))

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash("datetime64[us]")


DT = DatetimeDtype()


class NaTType(object):
    """pandas' NaT: a missing time."""

    __slots__ = ()

    def __repr__(self):
        return "NaT"

    __str__ = __repr__

    def __eq__(self, other):
        return False

    def __ne__(self, other):
        return True

    def __lt__(self, other):
        # (ordered against a time, False; a bare date is pandas' TypeError; anything else has no order: Python's
        # TypeError, naming both types)
        if other is self or isinstance(other, (datetime, Timestamp)):
            return False
        if isinstance(other, date):
            raise TypeError("Cannot compare NaT with datetime.date object")
        return NotImplemented

    __le__ = __gt__ = __ge__ = __lt__

    def __hash__(self):
        return hash("NaT")

    def __bool__(self):
        return True

    def isoformat(self):
        return "NaT"

    def strftime(self, fmt):
        raise ValueError("NaTType does not support strftime")


NaT = NaTType()


def as_us(v):
    """The microseconds since 1970 of a datetime (or Timestamp), checked
    exact."""
    if isinstance(v, Timestamp):
        v = v._pd_dt
    if v.tzinfo is not None:
        raise _subset("a time with a timezone")
    d = v - _EPOCH
    us = (d.days * 86400 + d.seconds) * 1000000 + d.microseconds
    if not -_EXACT < us < _EXACT:
        raise _subset("a time outside the years 1685 to 2255")
    return us


def to_us(v):
    """A column's int for a value it holds: a datetime, a Timestamp or a
    missing value (None, NaN, NaT)."""
    from ._pd_dtypes import is_missing
    if is_missing(v):
        return NAT_INT
    if is_time(v):
        return as_us(v)
    raise TypeError("<class '%s'> is not convertible to datetime" % type(v).__name__)


def from_us(us):
    """The Timestamp of a column's int, or NaT."""
    us = int(us)
    if us == NAT_INT:
        return NaT
    return Timestamp(_EPOCH + timedelta(microseconds=us))


class Timestamp(object):
    """pandas' Timestamp for naive times, to the microsecond: a datetime."""

    __slots__ = ("_pd_dt",)

    def __new__(cls, ts_input=None, *args, **kwargs):
        if args or kwargs:
            if isinstance(ts_input, int) and not isinstance(ts_input, bool) and args and not kwargs:
                ts_input = datetime(ts_input, *args)
            else:
                raise _subset("Timestamp() with these arguments")
        if isinstance(ts_input, Timestamp):
            return ts_input
        if isinstance(ts_input, str):
            v = _parse(ts_input)
            if v is NaT:
                return NaT
        elif isinstance(ts_input, datetime):
            v = ts_input
        elif isinstance(ts_input, date):
            v = datetime(ts_input.year, ts_input.month, ts_input.day)
        else:
            raise _subset("Timestamp(%s)" % type(ts_input).__name__)
        if v.tzinfo is not None:
            raise _subset("a time with a timezone")
        self = object.__new__(cls)
        self._pd_dt = v
        as_us(v)
        return self

    year = property(lambda self: self._pd_dt.year)
    month = property(lambda self: self._pd_dt.month)
    day = property(lambda self: self._pd_dt.day)
    hour = property(lambda self: self._pd_dt.hour)
    minute = property(lambda self: self._pd_dt.minute)
    second = property(lambda self: self._pd_dt.second)
    microsecond = property(lambda self: self._pd_dt.microsecond)
    nanosecond = property(lambda self: 0)
    unit = property(lambda self: "us")

    @property
    def day_of_week(self):
        return self._pd_dt.weekday()

    @property
    def dayofweek(self):
        import warnings
        from .errors import Pandas4Warning
        warnings.warn("Timestamp.dayofweek is deprecated and will be removed in a future version. Use Timestamp.day_of_week instead.",
                      Pandas4Warning, stacklevel=2)
        return self._pd_dt.weekday()

    @property
    def day_of_year(self):
        return self._pd_dt.timetuple().tm_yday

    @property
    def dayofyear(self):
        import warnings
        from .errors import Pandas4Warning
        warnings.warn("Timestamp.dayofyear is deprecated and will be removed in a future version. Use Timestamp.day_of_year instead.",
                      Pandas4Warning, stacklevel=2)
        return self._pd_dt.timetuple().tm_yday

    def weekday(self):
        return self._pd_dt.weekday()

    def isoweekday(self):
        return self._pd_dt.isoweekday()

    def to_pydatetime(self):
        return self._pd_dt

    def date(self):
        return self._pd_dt.date()

    def strftime(self, fmt):
        return self._pd_dt.strftime(fmt)

    def isoformat(self, sep="T", timespec="auto"):
        if timespec == "nanoseconds":
            # (pandas' own timespec: the microseconds and three zeros)
            return self._pd_dt.isoformat(sep, "microseconds") + "000"
        return self._pd_dt.isoformat(sep, timespec)

    def __str__(self):
        return self._pd_dt.isoformat(" ")

    def __repr__(self):
        return "Timestamp('%s')" % self._pd_dt.isoformat(" ")

    def _pd_other(self, other, order=False):
        if isinstance(other, Timestamp):
            return other._pd_dt
        if isinstance(other, datetime):
            return other
        if order and isinstance(other, date):
            raise TypeError("Cannot compare Timestamp with datetime.date. Use ts == pd.Timestamp(date) or ts.date() == date instead.")
        return None

    def __eq__(self, other):
        o = self._pd_other(other)
        return o is not None and self._pd_dt == o

    def __ne__(self, other):
        return not self == other

    def __lt__(self, other):
        o = self._pd_other(other, True)
        if o is None:
            return NotImplemented
        return self._pd_dt < o

    def __le__(self, other):
        o = self._pd_other(other, True)
        if o is None:
            return NotImplemented
        return self._pd_dt <= o

    def __gt__(self, other):
        o = self._pd_other(other, True)
        if o is None:
            return NotImplemented
        return self._pd_dt > o

    def __ge__(self, other):
        o = self._pd_other(other, True)
        if o is None:
            return NotImplemented
        return self._pd_dt >= o

    def __hash__(self):
        return hash(self._pd_dt)

    def __sub__(self, other):
        raise _subset("Timedelta (a difference of times)")

    __rsub__ = __add__ = __radd__ = __sub__


# (the fields .dt and an index give, by name)
FIELDS = {
    "year": lambda t: t.year, "month": lambda t: t.month, "day": lambda t: t.day,
    "hour": lambda t: t.hour, "minute": lambda t: t.minute, "second": lambda t: t.second,
}


def is_time(v):
    """A value a datetime column holds: a datetime (not a bare date) or a
    Timestamp."""
    return isinstance(v, (datetime, Timestamp))


class DateParseError(ValueError):
    """pandas' DateParseError (pandas._libs.tslibs.parsing): a string that
    isn't a time, or names a month or day that doesn't exist."""


_TRY = (". You might want to try:\n"
        "    - passing `format` if your strings have a consistent format;\n"
        "    - passing `format='ISO8601'` if your strings are all ISO8601 but not necessarily in exactly the same format;\n"
        "    - passing `format='mixed'`, and the format will be inferred for each element individually. You might want to use `dayfirst` alongside this.")


class OutOfBoundsDatetime(ValueError):
    """pandas' OutOfBoundsDatetime (pandas.errors): a number past
    datetime64's range."""


class OutOfBoundsTimedelta(ValueError):
    """pandas' OutOfBoundsTimedelta (pandas.errors): a number past
    timedelta64's range."""


# (the strings pandas 3.1 reads as NaT as they stand, unstripped: tslibs' nat_strings, and '')
_NAT_STRINGS = ("NaT", "nat", "NAT", "nan", "NaN", "NAN")
_DIGITS = "0123456789"
# (C's isspace, which pandas' ISO 8601 reader uses)
_C_SPACE = " \t\n\v\f\r"
_I64 = 2 ** 63


def _nat_text(s):
    return s == "" or s in _NAT_STRINGS


def _no_now(s):
    if s in ("now", "today"):
        raise _subset("to_datetime of %r (the current time)" % s)


def _days_in(y, mo):
    if mo == 2:
        return 29 if y % 4 == 0 and (y % 100 != 0 or y % 400 == 0) else 28
    return 30 if mo in (4, 6, 9, 11) else 31


def _checked(t, y, mo, d, h=0, mi=0, sec=0, us=0):
    # (the fields of a string read without a format, checked as pandas' dateutil fallback does; the year's
    # range is as_us's, checked once the time is made)
    if y < 1:
        raise _subset("a time outside the years 1685 to 2255")
    if not 1 <= mo <= 12:
        raise DateParseError("month must be in 1..12, not %d: %s" % (mo, t))
    last = _days_in(y, mo)
    if not 1 <= d <= last:
        raise DateParseError("day %d must be in range 1..%d for month %d in year %d: %s" % (d, last, mo, y, t))
    for name, v, top in (("hour", h, 23), ("minute", mi, 59), ("second", sec, 59)):
        if v > top:
            raise DateParseError("%s must be in 0..%d, not %d: %s" % (name, top, v, t))
    return datetime(y, mo, d, h, mi, sec, us)


# (what pandas 3.1 reads a string alone in, without a format: its ISO 8601 reader takes a month or day of
# one digit; then M/D/YYYY and YYYYMMDD)
_ISO_ALONE = re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{2})|[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?")
_YMD_ALONE = re.compile(r"(\d{4})(\d{2})(\d{2})")
_MDY_ALONE = re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})")
# (words dateutil reads as part of a time: a string with one isn't refused as having no digit)
_TIME_WORDS = re.compile(r"(?i)\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|am|pm|noon|midnight|yesterday|tomorrow)")


def _unparsed(s):
    t = s.strip()
    # (no digit at all: pandas' DateParseError; else a form this subset doesn't read)
    if not re.search(r"\d", t) and not _TIME_WORDS.search(t):
        return DateParseError("Unknown datetime string format, unable to parse: %s" % s)
    return _subset("reading the time %r (only ISO dates and times, M/D/YYYY and YYYYMMDD are read)" % s[:60])


def _delimited(t):
    """M/D/YYYY as pandas' _parse_delimited_date reads it (dayfirst=False):
    the day and month swapped when the month is past 12; None if not that
    form."""
    m = _MDY_ALONE.fullmatch(t)
    if not m:
        return None
    month, day, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if year < 1000:
        raise _subset("reading the time %r (a year before 1000)" % t)
    if 1 <= month <= 31 and 1 <= day <= 31 and (month <= 12 or day <= 12):
        if month > 12:
            day, month = month, day
        last = _days_in(year, month)
        if day > last:
            # (CPython's datetime error, as pandas lets it through)
            raise ValueError("day %d must be in range 1..%d for month %d in year %d" % (day, last, month, year))
        return datetime(year, month, day)
    raise DateParseError("Invalid date specified (%d/%d)" % (month, day))


def _parse(s):
    """A string as pandas 3.1 reads it alone, without a format (its
    objects_to_datetime64: the ISO 8601 reader, then the M/D/YYYY reader and
    dateutil): '', 'NaT' and 'nan' are NaT."""
    if _nat_text(s):
        return NaT
    _no_now(s)
    t = s.strip()
    if t == "":
        raise DateParseError("Unable to parse datetime string: %s" % s)
    if t in _NAT_STRINGS:
        raise _subset("reading %r (NaT text with spaces around it)" % s)
    m = re.fullmatch(r"(\d{4})(?:-(\d{1,2}))?", t)
    if m:
        # (a year, or a year and month: pandas' ISO 8601 reader, the first of the period)
        y, mo = int(m.group(1)), int(m.group(2) or 1)
        if y < 1:
            raise _subset("a time outside the years 1685 to 2255")
        return _checked(t, y, mo, 1)
    m = _ISO_ALONE.fullmatch(t)
    if m:
        g = m.groups()
        if g[3] is not None:
            # (an hour alone, after T or a space)
            return _checked(t, int(g[0]), int(g[1]), int(g[2]), int(g[3]))
        rest = [int(x) for x in g[4:7] if x is not None] + ([int(g[7].ljust(6, "0"))] if g[7] else [])
        return _checked(t, int(g[0]), int(g[1]), int(g[2]), *rest)
    m = _YMD_ALONE.fullmatch(t)
    if m:
        return _checked(t, *[int(x) for x in m.groups()])
    d = _delimited(t)
    if d is not None:
        return d
    raise _unparsed(s)


# (the forms pandas 3.1's guess_datetime_format finds a format for, among those read here)
_GUESS_ISO = re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})(?:(T|t| +)(\d{1,2}):(\d{1,2})(?::(\d{1,2})(\.\d*)?)?)?")


def _guess(s):
    """The format pandas 3.1 infers from a list's first string (its
    guess_datetime_format, dayfirst=False): spaces around the time kept as
    they are, None when dateutil can't read it (a day past its month, an
    hour of 24, no digit), refused for a form this subset doesn't read."""
    lead, core, trail = re.fullmatch(r"(\s*)(.*?)(\s*)", s, re.S).groups()
    if not re.search(r"\d", core):
        if _TIME_WORDS.search(core):
            raise _unparsed(s)
        return None
    g = _GUESS_ISO.fullmatch(core)
    gh = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})([T ])(\d{2})", core)
    if gh:
        # (an hour alone, after T or one space)
        y, mo, d, h = int(gh.group(1)), int(gh.group(2)), int(gh.group(3)), int(gh.group(5))
        if y < 1 or not 1 <= mo <= 12 or not 1 <= d <= _days_in(y, mo) or h > 23:
            return None
        fmt = "%Y-%m-%d" + gh.group(4) + "%H"
    elif g:
        y, mo, d = int(g.group(1)), int(g.group(2)), int(g.group(3))
        if y < 1 or not 1 <= mo <= 12 or not 1 <= d <= _days_in(y, mo):
            return None
        fmt = "%Y-%m-%d"
        if g.group(4) is not None:
            if int(g.group(5)) > 23 or int(g.group(6)) > 59:
                return None
            fmt += g.group(4) + "%H:%M"
            if g.group(7) is not None:
                if int(g.group(7)) > 59:
                    return None
                fmt += ":%S"
                if g.group(8) is not None:
                    fmt += ".%f" if len(g.group(8)) > 1 else "."
    elif _MDY_ALONE.fullmatch(core):
        a, b, y = [int(x) for x in _MDY_ALONE.fullmatch(core).groups()]
        if y < 1:
            return None
        if 1 <= a <= 12 and 1 <= b <= _days_in(y, a):
            fmt = "%m/%d/%Y"
        elif 13 <= a <= 31 and 1 <= b <= 12 and a <= _days_in(y, b):
            fmt = "%d/%m/%Y"
        else:
            return None
    elif re.fullmatch(r"\d{4}", core):
        if int(core) < 1:
            return None
        fmt = "%Y"
    elif re.fullmatch(r"\d{4}-\d{1,2}", core):
        y, mo = [int(x) for x in core.split("-")]
        if y < 1 or not 1 <= mo <= 12:
            return None
        fmt = "%Y-%m"
    elif _YMD_ALONE.fullmatch(core):
        y, mo, d = [int(x) for x in _YMD_ALONE.fullmatch(core).groups()]
        if y < 1 or not 1 <= mo <= 12 or not 1 <= d <= _days_in(y, mo):
            return None
        fmt = "%Y%m%d"
    else:
        raise _unparsed(s)
    fmt = lead + fmt + trail
    if fmt.find("%d") < fmt.find("%m") and fmt.find("%d") != -1:
        import warnings
        warnings.warn("Parsing dates in %s format when dayfirst=False (the default) was specified. "
                      "Pass `dayfirst=True` or specify a format to silence this warning." % fmt, UserWarning, stacklevel=4)
    return fmt


# (CPython's _strptime patterns, which pandas 3.1's array_strptime uses: a month of 13 or a day-of-year of 367
# doesn't match; pandas' %f takes up to nine digits)
_FMT = {"%Y": r"(?P<Y>\d\d\d\d)", "%m": r"(?P<m>1[0-2]|0[1-9]|[1-9])", "%d": r"(?P<d>3[0-1]|[1-2]\d|0[1-9]|[1-9]| [1-9])",
        "%H": r"(?P<H>2[0-3]|[0-1]\d|\d| \d)", "%M": r"(?P<M>[0-5]\d|\d)", "%S": r"(?P<S>6[0-1]|[0-5]\d|\d)", "%y": r"(?P<y>\d\d)",
        "%f": r"(?P<f>[0-9]{1,9})", "%j": r"(?P<j>36[0-6]|3[0-5]\d|[1-2]\d\d|0[1-9]\d|00[1-9]|[1-9]\d|0[1-9]|[1-9])", "%%": "%"}
# (pandas' format_is_iso: the formats its ISO 8601 reader takes first)
_ISO_FORMAT = re.compile(r"%Y(?:([-/ \\.]?)%m(?:\1%d(?:[ T]%H(?::%M(?::%S(?:%z|\.%f(?:%z)?)?)?)?)?)?)?$")


def _compile(fmt):
    """A format as pandas 3.1's strptime matches it: CPython's patterns, a
    run of spaces matching any run of whitespace, letters in any case; and
    whether pandas' ISO 8601 reader tries it first."""
    pat = []
    i = 0
    while i < len(fmt):
        c = fmt[i]
        if c == "%":
            d = fmt[i:i + 2]
            if d not in _FMT:
                c = d[1:]
                # (no directive of CPython's _strptime: pandas' ValueError, even for no values)
                if c in ("", "!") or c in "ghinoqstvCDEFJKLQ" or (c == "O" and not fmt[i + 2:i + 3].isalpha()):
                    raise ValueError("'%s' is a bad directive in format '%s'" % (c, fmt))
                raise _subset("to_datetime's format directive %r" % d)
            pat.append(_FMT[d])
            i += 2
        elif c.isspace():
            while i < len(fmt) and fmt[i].isspace():
                i += 1
            pat.append(r"\s+")
        else:
            pat.append(re.escape(c))
            i += 1
    return re.compile("".join(pat), re.IGNORECASE), bool(_ISO_FORMAT.match(fmt)) and fmt != "%Y%m"


def _iso_parse(s, fmt):
    """pandas' ISO 8601 reader (parse_iso_8601_datetime) with an exact
    format: (year, month, day, hour, minute, second, microsecond, fraction
    digits), or None where it fails (pandas then tries the format's
    pattern)."""
    rest = [fmt]

    def take(lit):
        if not rest[0].startswith(lit):
            return False
        rest[0] = rest[0][len(lit):]
        return True

    n = len(s)
    i = 0
    y = h = mi = sec = us = nfrac = 0
    mo = d = 1

    def done():
        return None if rest[0] else (y, mo, d, h, mi, sec, us, nfrac)

    def tz(i):
        while i < n and s[i] in _C_SPACE:
            i += 1
            if not take(" "):
                return None
        # (a 'Z' or an offset needs a %z, which no format here has)
        return done() if i == n else None

    while i < n and s[i] in _C_SPACE:
        i += 1
        if not take(" "):
            return None
    if i < n and s[i] == "-":
        i += 1
    if i == n or not take("%Y"):
        return None
    if n - i >= 4 and all(c in _DIGITS for c in s[i:i + 4]):
        y = int(s[i:i + 4])
        i += 4
    if s[:1] == "-":
        y = -y
    if i == n:
        return done()
    sep = None
    if s[i] not in _DIGITS:
        if s[i] not in "-./\\ ":
            return None
        sep = s[i]
        i += 1
        if not take(sep) or i == n or s[i] not in _DIGITS:
            return None
    if not take("%m"):
        return None
    mo = int(s[i])
    i += 1
    if i < n and s[i] in _DIGITS:
        mo = mo * 10 + int(s[i])
        i += 1
    elif sep is None:
        return None
    if not 1 <= mo <= 12:
        return None
    if i == n:
        return None if sep is None else done()
    if sep is not None:
        if s[i] != sep or n - i == 1:
            return None
        i += 1
        if not take(sep):
            return None
    if not take("%d") or i == n or s[i] not in _DIGITS:
        return None
    d = int(s[i])
    i += 1
    if i < n and s[i] in _DIGITS:
        d = d * 10 + int(s[i])
        i += 1
    elif sep is None:
        return None
    if not 1 <= d <= _days_in(y, mo):
        return None
    if i == n:
        return done()
    if s[i] not in "T " or n - i == 1 or not take(s[i]):
        return None
    i += 1
    if not take("%H") or s[i] not in _DIGITS:
        return None
    h = int(s[i])
    i += 1
    two = False
    if i < n and s[i] in _DIGITS:
        two = True
        h = h * 10 + int(s[i])
        i += 1
        if h >= 24:
            return None
    if i == n:
        return done() if two else None
    hms = False
    if s[i] == ":":
        hms = True
        i += 1
        if i == n or s[i] not in _DIGITS or not take(":"):
            return None
    elif s[i] not in _DIGITS:
        return tz(i) if two else None
    if not take("%M"):
        return None
    mi = int(s[i])
    i += 1
    if i < n and s[i] in _DIGITS:
        mi = mi * 10 + int(s[i])
        i += 1
        if mi >= 60:
            return None
    elif not hms:
        return None
    if i == n:
        return done()
    if hms and s[i] == ":":
        if not take(":"):
            return None
        i += 1
        if i == n or s[i] not in _DIGITS:
            return None
    elif not (not hms and s[i] in _DIGITS):
        return tz(i)
    if not take("%S"):
        return None
    sec = int(s[i])
    i += 1
    if i < n and s[i] in _DIGITS:
        sec = sec * 10 + int(s[i])
        i += 1
        if sec >= 60:
            return None
    elif not hms:
        return None
    if i < n and s[i] == ".":
        i += 1
        if not take("."):
            return None
    else:
        return tz(i)
    if not take("%f"):
        return None
    # (up to six digits each of micro-, pico- and attoseconds)
    j = i
    while j < n and j - i < 18 and s[j] in _DIGITS:
        j += 1
    nfrac = j - i
    us = int(s[i:j][:6].ljust(6, "0"))
    return tz(j)


def _strptime(s, fmt, rx, iso):
    """A string in a format, as pandas 3.1's array_strptime reads it: its
    ISO 8601 reader first for an ISO format, else (or failing that) the
    format's pattern, matched from the start, with nothing left over."""
    if _nat_text(s):
        return NaT
    _no_now(s)
    if iso:
        r = _iso_parse(s, fmt)
        if r is not None:
            y, mo, d, h, mi, sec, us, nfrac = r
            if nfrac > 6:
                raise _subset("a time with more than six digits of seconds' fraction (a datetime64[ns] result)")
            if y < 1:
                raise _subset("a time outside the years 1685 to 2255")
            return datetime(y, mo, d, h, mi, sec, us)
    m = rx.match(s)
    if m is None:
        raise ValueError("time data \"%s\" doesn't match format \"%s\"" % (s, fmt) + _TRY)
    if m.end() != len(s):
        raise ValueError("unconverted data remains when parsing with format \"%s\": \"%s\"" % (fmt, s[m.end():]) + _TRY)
    g = m.groupdict()
    f = g.get("f") or "0"
    if len(f) > 6:
        raise _subset("a time with more than six digits of seconds' fraction (a datetime64[ns] result)")
    us = int(f.ljust(6, "0"))
    # (the fields in the format's order: the last of %Y and %y sets the year)
    y = 1900
    for k, x in g.items():
        if x is not None and k == "Y":
            y = int(x)
        elif x is not None and k == "y":
            y = 2000 + int(x) if int(x) < 69 else 1900 + int(x)
    hms = (int(g.get("H") or 0), int(g.get("M") or 0), int(g.get("S") or 0), us)
    if g.get("j"):
        # (a day of the year: counted from 1 January, into the next year past its end, as pandas' strptime)
        if int(g["j"]) < 1:
            raise ValueError("time data \"%s\" doesn't match format \"%s\"" % (s, fmt) + _TRY)
        return _checked_fmt(y, 1, 1, *hms) + timedelta(days=int(g["j"]) - 1)
    return _checked_fmt(y, int(g.get("m") or 1), int(g.get("d") or 1), *hms)


def _checked_fmt(y, mo, d, h, mi, sec, us):
    # (a format's fields, as pandas 3.1's strptime takes them: a day past its month is a ValueError, and the
    # seconds 60 and 61 run on into the next minute; the year's range is as_us's)
    if y < 1:
        raise _subset("a time outside the years 1685 to 2255")
    last = _days_in(y, mo)
    if d > last:
        raise ValueError("day %d must be in range 1..%d for month %d in year %d" % (d, last, mo, y) + _TRY)
    return datetime(y, mo, d, h, mi, min(sec, 59), us) + timedelta(seconds=max(0, sec - 59))


# (microseconds and nanoseconds per unit, and pandas' rounding digits: log10 of the nanoseconds)
_UNITS = {"D": 86400 * 10 ** 6, "s": 10 ** 6, "ms": 10 ** 3, "us": 1}
_PREC = {"D": 13, "s": 9, "ms": 6, "us": 3}


def _float_ns(x, unit, vectorized):
    """The nanoseconds pandas 3.1 makes of a float in a unit (its
    cast_from_unit: the whole part times the unit, plus the fraction rounded
    to the unit's digits, then truncated), or None past int64.  An array or a
    scalar takes cast_from_unit_vectorized (numpy's round: rint(x * 10**p) /
    10**p); a list's values one by one, Python's round."""
    if not -_I64 <= x < _I64:
        return None
    m = _UNITS[unit] * 1000
    p = _PREC[unit]
    base = int(x)
    frac = x - base
    if vectorized:
        f = 10.0 ** p
        frac = round(frac * f) / f
    else:
        frac = round(frac, p)
    ns = base * m + int(frac * m)
    return ns if -_I64 < ns < _I64 else None


def _in_range(us):
    if not -_EXACT < us < _EXACT:
        raise _subset("a time outside the years 1685 to 2255")
    return us


def _is_number(v):
    return isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, (bool, np.bool_))


def _number_us(v, unit, kind, errors):
    """A number's microseconds in a unit, as pandas 3.1 converts it: `kind`
    'scalar', 'array' (a numeric array or Series) or 'list' (a list's values,
    pandas' object path)."""
    if unit is None:
        raise _subset("to_datetime of a number without a unit (pandas reads it as nanoseconds)")
    if isinstance(v, (float, np.floating)):
        x = float(v)
        if x != x:
            return NAT_INT
        if -_I64 <= x < _I64 and x == int(x):
            # (whole numbers go as integers, to the requested unit, then microseconds; int64's minimum is NaT)
            if x == -_I64:
                return NAT_INT
            us = int(x) * _UNITS[unit]
        elif kind == "scalar":
            ns = _float_ns(x, unit, True)
            if ns is None:
                raise OutOfBoundsDatetime("cannot convert input with unit '%s'" % unit)
            # (a fraction of a microsecond is a nanosecond Timestamp in pandas: not here)
            if ns % 1000:
                raise _subset("to_datetime of a number below a microsecond (a nanosecond result)")
            us = ns // 1000
        elif not -_I64 <= x < _I64:
            if errors == "coerce":
                raise _subset("to_datetime of numbers past datetime64's range with errors='coerce' (a datetime64[ns] result)")
            if kind == "list":
                raise OutOfBoundsDatetime("cannot convert input %s with the unit '%s'" % (v, unit))
            raise OutOfBoundsDatetime("cannot convert input with unit '%s'" % unit)
        else:
            # (pandas 3.1 makes a list with a fractional number datetime64[ns]: not here)
            raise _subset("to_datetime of a list with a fractional number (a datetime64[ns] result)")
    else:
        if int(v) == -_I64:
            return NAT_INT
        us = int(v) * _UNITS[unit]
    if not -_I64 <= us < _I64:
        # (past datetime64[us]: pandas' OutOfBoundsDatetime, NaT under coerce)
        if errors == "coerce":
            return NAT_INT
        if kind == "list" and not isinstance(v, (float, np.floating)):
            raise OutOfBoundsDatetime("cannot convert input %d with the unit '%s'" % (int(v), unit))
    return _in_range(us)


def _num_text(v, kind):
    # (a number with a format: pandas 3.1 parses its text (deprecated); a numeric array's floats as integers)
    if kind == "list":
        return str(v)
    if isinstance(v, (float, np.floating)):
        x = float(v)
        if x != x:
            return None
        if not -_I64 <= x < _I64:
            raise _subset("to_datetime of a number past int64 with a format")
        return str(int(x))
    return str(int(v))


def _null(v):
    # (pandas' first_non_null skips these)
    from ._pd_dtypes import is_missing
    return v is None or v is NaT or is_missing(v) or (isinstance(v, str) and (_nat_text(v) or v in ("now", "today")))


def _convert(vals, kind, fmt, unit, errors):
    """The microseconds (NAT_INT for NaT) of a list of values, as pandas
    3.1's to_datetime converts them: in `fmt`, else in the format inferred
    from the first value when that is a string, else one by one."""
    import warnings
    from ._pd_dtypes import is_missing
    explicit = fmt is not None
    rx = iso = None
    if explicit:
        rx, iso = _compile(fmt)
        if any(_is_number(v) and not is_missing(v) for v in vals):
            from .errors import Pandas4Warning
            warnings.warn("Parsing integer or float values with a format in to_datetime is deprecated. In a future version these "
                          "will be interpreted as epochs via the 'unit' keyword instead. Cast them to strings first to retain the "
                          "current behavior.", Pandas4Warning, stacklevel=3)
    elif unit is None:
        first = next((i for i, v in enumerate(vals) if not _null(v)), None)
        if first is not None and type(vals[first]) is str:
            fmt = _guess(vals[first])
            if fmt is not None:
                rx, iso = _compile(fmt)
                if any(_is_number(v) and not is_missing(v) for v in vals):
                    # (numbers among them are parsed as text in that format, as with a format given)
                    from .errors import Pandas4Warning
                    warnings.warn("Parsing integer or float values with a format in to_datetime is deprecated. In a future version these "
                                  "will be interpreted as epochs via the 'unit' keyword instead. Cast them to strings first to retain the "
                                  "current behavior.", Pandas4Warning, stacklevel=3)
            elif any(not _null(v) for v in vals[first + 1:]):
                warnings.warn("Could not infer format, so each element will be parsed individually, falling back to `dateutil`. "
                              "To ensure parsing is consistent and as-expected, please specify a format.", UserWarning, stacklevel=3)
    # (pandas' resolution: microseconds once a time, a parsed string or a number gives one, else seconds)
    us_reso = kind == "array" and unit is not None
    out = []
    for v in vals:
        try:
            if v is None or v is NaT or is_missing(v):
                out.append(NAT_INT)
                continue
            if isinstance(v, (Timestamp, datetime)):
                out.append(as_us(v))
                us_reso = True
                continue
            if isinstance(v, date):
                out.append(as_us(datetime(v.year, v.month, v.day)))
                continue
            if isinstance(v, str) and fmt is not None:
                d = _strptime(v, fmt, rx, iso)
            elif _is_number(v) and fmt is not None:
                t = _num_text(v, kind)
                d = NaT if t is None else _strptime(t, fmt, rx, iso)
            elif isinstance(v, str):
                d = _parse(v)
            elif _is_number(v):
                us = _number_us(v, unit, kind, errors)
                if us != NAT_INT:
                    us_reso = True
                out.append(us)
                continue
            else:
                raise TypeError("<class '%s'> is not convertible to datetime" % type(v).__name__)
            if d is NaT:
                out.append(NAT_INT)
            else:
                out.append(as_us(d))
                us_reso = True
        except (ValueError, TypeError):
            if errors == "coerce":
                out.append(NAT_INT)
                continue
            raise
    if kind != "scalar" and not us_reso:
        raise _subset("to_datetime with no time to the microsecond (pandas makes datetime64[s] of only NaT or dates)")
    return np.array(out, dtype=np.int64)


def index_column(vals, dtype_given=False):
    """The column DatetimeIndex(values) holds: each string read alone, as
    pandas' DatetimeIndex does (no format inferred from the first); with
    dtype='datetime64[us]', integers are microseconds.  Without a dtype,
    values with no time to the microsecond (none, only missing values or
    dates) are pandas' datetime64[s]: refused."""
    from ._pd_column import Column
    from ._pd_dtypes import is_missing
    out = []
    us_reso = dtype_given
    for v in vals:
        if v is None or v is NaT or is_missing(v):
            out.append(NAT_INT)
            continue
        if isinstance(v, (Timestamp, datetime)):
            out.append(as_us(v))
        elif isinstance(v, date):
            out.append(as_us(datetime(v.year, v.month, v.day)))
            continue
        elif isinstance(v, str):
            d = _parse(v)
            out.append(NAT_INT if d is NaT else as_us(d))
            if d is NaT:
                continue
        elif isinstance(v, (int, np.integer)) and not isinstance(v, (bool, np.bool_)) and dtype_given:
            out.append(NAT_INT if int(v) == -_I64 else _in_range(int(v)))
        elif isinstance(v, (float, np.floating)) and dtype_given:
            # (whole floats as integers of the dtype's unit)
            if not (float(v) - float(v) == 0 and float(v) == int(float(v))):
                raise _subset("DatetimeIndex of a fractional or infinite number with dtype=")
            out.append(NAT_INT if float(v) == -_I64 else _in_range(int(float(v))))
        elif _is_number(v):
            out.append(_number_us(v, None, "list", "raise"))
        else:
            raise TypeError("<class '%s'> is not convertible to datetime" % type(v).__name__)
        us_reso = True
    if not us_reso:
        raise _subset("a DatetimeIndex with no time to the microsecond (pandas makes datetime64[s] of none, only NaT or dates)")
    return Column(DT, np.array(out, dtype=np.int64))


# (pandas' to_datetime of a frame or dict: its columns' names for the fields)
_UNIT_MAP = {"year": "year", "years": "year", "month": "month", "months": "month", "day": "day", "days": "day",
             "hour": "h", "hours": "h", "minute": "m", "minutes": "m", "second": "s", "seconds": "s",
             "ms": "ms", "millisecond": "ms", "milliseconds": "ms", "us": "us", "microsecond": "us", "microseconds": "us",
             "ns": "ns", "nanosecond": "ns", "nanoseconds": "ns"}


def _civil_days(y, m, d):
    # (days since 1970-01-01 of a proleptic Gregorian date, any year)
    y -= m <= 2
    era = y // 400
    yoe = y - era * 400
    doy = (153 * (m + (-3 if m > 2 else 9)) + 2) // 5 + d - 1
    doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
    return era * 146097 + doe - 719468


def _assemble(arg, errors):
    """pandas 3.1's _assemble_from_unit_mappings: a Series of datetime64[us]
    from a frame (or dict) of year, month, day and optionally hour, minute,
    second, ms and us columns."""
    from ._pd_frame import DataFrame
    from ._pd_series import Series
    from ._pd_column import Column
    df = arg if isinstance(arg, DataFrame) else DataFrame(arg)
    keys = list(df.columns)
    if len(set(keys)) != len(keys):
        raise ValueError("cannot assemble with duplicate keys")

    def f(k):
        if not isinstance(k, str):
            raise _subset("to_datetime of a frame with a column name that isn't a string")
        return _UNIT_MAP.get(k, _UNIT_MAP.get(k.lower(), k))

    unit = {k: f(k) for k in keys}
    rev = {v: k for k, v in unit.items()}
    req = sorted({"year", "month", "day"} - set(rev))
    if req:
        raise ValueError("to assemble mappings requires at least that [year, month, day] be specified: [%s] is missing" % ",".join(req))
    excess = sorted(set(rev) - set(_UNIT_MAP.values()))
    if excess:
        raise ValueError("extra keys have been passed to the datetime assemblage: [%s]" % ",".join(excess))
    if "ns" in rev:
        raise _subset("to_datetime of a frame with nanoseconds (a datetime64[ns] result)")
    n = len(df)
    bad = [False] * n

    def column(k):
        s = df[k]
        dt = str(s.dtype)
        vals = s.tolist()
        if dt.startswith("int") or dt.startswith("uint"):
            return "i", [int(v) for v in vals]
        if dt.startswith("float"):
            return "f", [float(v) for v in vals]
        if dt == "bool":
            return "b", vals
        raise _subset("to_datetime of a frame with a %s column (pandas' to_numeric)" % dt)

    fields = []
    # (columns pandas adds as timedeltas once the dates are made: (name, microseconds or None per row) or (name, "bool"))
    late = []
    for field, default in (("year", 2000), ("month", 1), ("day", 1), ("h", 0), ("m", 0), ("s", 0)):
        name = rev.get(field)
        if name is None:
            fields.append([0] * n)
            continue
        kind, vals = column(name)
        if field in ("h", "m", "s"):
            scale = {"h": 3600, "m": 60, "s": 1}[field] * 10 ** 6
            if kind == "f" and all(v - v == 0 and v == int(v) for v in vals):
                vals = [int(v) for v in vals]
            elif kind == "f" and all(v != v or (v - v == 0 and v == int(v)) for v in vals):
                # (with NaN: pandas adds the column as a timedelta after the date, NaT where missing)
                late.append((name, [None if v != v else int(v) * scale for v in vals]))
                fields.append([0] * n)
                continue
            elif kind == "b":
                late.append((name, "bool"))
                fields.append([0] * n)
                continue
            elif kind != "i":
                raise _subset("to_datetime of a frame with a fractional %s (a timedelta)" % name)
            if any(not -2 ** 31 <= v < 2 ** 31 for v in vals):
                raise _subset("to_datetime of a frame with a %s past int32 (a timedelta)" % name)
            fields.append(vals)
            continue
        if kind == "b":
            if errors == "raise":
                raise ValueError("cannot assemble the datetimes: column %r has dtype bool" % name)
            bad = [True] * n
            fields.append([default] * n)
            continue
        if kind == "f":
            nan = [v != v for v in vals]
            frac = [not nan[i] and vals[i] - vals[i] == 0 and vals[i] != int(vals[i]) for i in range(n)]
            if any(frac) and errors == "raise":
                raise ValueError("cannot assemble the datetimes: column %r contains fractional values" % name)
            oob = [not nan[i] and not -_I64 <= vals[i] < _I64 for i in range(n)]
            if any(oob) and errors == "raise":
                raise ValueError("cannot assemble the datetimes: column %r contains out-of-bounds values" % name)
            out = []
            for i in range(n):
                if nan[i] or frac[i] or oob[i]:
                    bad[i] = True
                    out.append(default)
                else:
                    out.append(int(vals[i]))
            vals = out
        fields.append(vals)
    for u, scale in (("ms", 1000), ("us", 1)):
        name = rev.get(u)
        if name is not None:
            kind, vals = column(name)
            if kind == "b":
                late.append((name, "bool"))
            elif kind == "i" or all(v != v or (v - v == 0 and v == int(v)) for v in vals):
                late.append((name, [None if v != v else int(v) * scale for v in vals]))
            else:
                raise _subset("to_datetime of a frame with a fractional %s (a datetime64[ns] result)" % name)
    out = []
    for i in range(n):
        if bad[i]:
            out.append(NAT_INT)
            continue
        y, mo, d, h, mi, sec = [fl[i] for fl in fields]
        if not 1 <= mo <= 12 or not 1 <= d <= _days_in(y, mo):
            if errors == "raise":
                txt = "%d-%02d-%02d" % (y, mo, d)
                if h or mi or sec:
                    txt += " %02d:%02d:%02d" % (h, mi, sec)
                raise ValueError("cannot assemble the datetimes: invalid or out-of-bounds date \"%s\"" % txt)
            out.append(NAT_INT)
            continue
        out.append((_civil_days(y, mo, d) * 86400 + h * 3600 + mi * 60 + sec) * 10 ** 6)
    for name, add in late:
        if add == "bool":
            raise ValueError("cannot assemble the datetimes [%s]: dtype bool cannot be converted to timedelta64[ns]" % name)
        out = [NAT_INT if u == NAT_INT or a is None else u + a for u, a in zip(out, add)]
    out = [u if u == NAT_INT else _in_range(u) for u in out]
    return Series._pd_new(Column(DT, np.array(out, dtype=np.int64)), df.index.copy(), None)


def _numeric_kind(dtype):
    t = str(dtype)
    return t.startswith("int") or t.startswith("uint") or t.startswith("float")


# (pandas' bounds for a julian day: Timestamp.max and min, less the epoch's julian day)
_J0 = 2440587.5
_JMAX = 106751.99116730085


def _julian(arg):
    """arg less the epoch's julian day, as pandas' _adjust_to_origin makes it
    (an array, or a Series, of floats; a float)."""
    from ._pd_series import Series
    from ._pd_index import Index
    original = arg
    bad = ValueError("incompatible 'arg' type for given 'origin'='julian'")
    if isinstance(arg, (bool, np.bool_)):
        raise _subset("to_datetime of a bool with origin='julian'")
    if _is_number(arg):
        out = float(arg) - _J0
        vals = [out]
    elif isinstance(arg, str):
        raise bad
    elif isinstance(arg, Series):
        if not _numeric_kind(arg.dtype):
            raise bad
        vals = [float(v) - _J0 for v in arg.tolist()]
        out = Series(vals, index=arg.index, name=arg.name)
    elif isinstance(arg, (list, tuple, np.ndarray, Index)):
        raw = arg.tolist() if isinstance(arg, (np.ndarray, Index)) else list(arg)
        if any(isinstance(v, (bool, np.bool_)) for v in raw):
            raise _subset("to_datetime of bools with origin='julian'")
        if not all(_is_number(v) for v in raw):
            raise bad
        vals = [float(v) - _J0 for v in raw]
        out = np.array(vals, dtype=np.float64)
    else:
        raise _subset("to_datetime of a %s with origin='julian'" % type(arg).__name__)
    if any(v > _JMAX or v < -_JMAX for v in vals):
        raise OutOfBoundsDatetime("%s is Out of Bounds for origin='julian'" % (original,))
    return out


def _origin_us(origin, unit):
    """The microseconds of a non-julian origin, as pandas' Timestamp(origin)
    (a number: Timestamp(origin, unit=unit)) makes them."""
    if isinstance(origin, (bool, np.bool_)):
        raise _subset("to_datetime's origin=%r" % (origin,))
    if _is_number(origin):
        if isinstance(origin, (float, np.floating)):
            x = float(origin)
            if x != x:
                raise _subset("to_datetime's origin=nan")
            a, b = _float_ns(x, unit, False), _float_ns(x, unit, True)
            if a is None or b is None:
                raise OutOfBoundsDatetime("origin %s is Out of Bounds" % (origin,))
            if a != b or a % 1000:
                raise _subset("to_datetime's origin=%r (below a microsecond)" % (origin,))
            return _in_range(a // 1000)
        return _in_range(int(origin) * _UNITS[unit])
    if isinstance(origin, (Timestamp, datetime)):
        return as_us(origin)
    if isinstance(origin, date):
        return as_us(datetime(origin.year, origin.month, origin.day))
    if isinstance(origin, str):
        try:
            t = Timestamp(origin)
        except ValueError:
            raise ValueError("origin %s cannot be converted to a Timestamp" % origin) from None
        if t is NaT:
            raise _subset("to_datetime's origin=%r" % origin)
        return as_us(t)
    raise _subset("to_datetime's origin of type %s" % type(origin).__name__)


def _td_us(v, unit, scalar, errors):
    # (a number as pandas' to_timedelta(v, unit) makes it, in microseconds)
    from ._pd_dtypes import is_missing
    if is_missing(v):
        return None
    if isinstance(v, (float, np.floating)):
        x = float(v)
        if x == -_I64:
            # (int64's minimum: NaT)
            return None
        if -_I64 <= x < _I64 and x == int(x):
            return int(x) * _UNITS[unit]
        if not -_I64 <= x < _I64:
            if errors == "coerce" and scalar:
                return None
            if errors == "coerce":
                # (a list's or array's infinite or overflowing float: NaT in pandas' datetime64[ns])
                raise _subset("to_datetime of numbers past datetime64's range with errors='coerce' (a datetime64[ns] result)")
            raise _subset("to_datetime of a number past datetime64's range with an origin")
        if not scalar:
            raise _subset("to_datetime of a list with a fractional number (a datetime64[ns] result)")
        a, b = _float_ns(x, unit, False), _float_ns(x, unit, True)
        if a is None or b is None:
            # (to_timedelta's cast to nanoseconds overflows: NaT under coerce)
            if errors == "coerce":
                return None
            raise OutOfBoundsTimedelta("Cannot cast %s from %s to 'ns' without overflow." % (v, unit))
        if a != b or a % 1000:
            raise _subset("to_datetime of a number below a microsecond (a nanosecond result)")
        return a // 1000
    if int(v) == -_I64:
        # (int64's minimum: NaT)
        return None
    us = int(v) * _UNITS[unit]
    if not -_I64 <= us < _I64 and errors == "coerce":
        return None
    return us


def _with_origin(arg, origin, unit, errors):
    """pandas 3.1's to_datetime with a non-julian origin: the origin (a
    Timestamp) plus to_timedelta(arg, unit)."""
    from ._pd_series import Series
    from ._pd_index import Index
    from ._pd_column import Column
    if isinstance(arg, (list, tuple)):
        vals = list(arg)
        numeric = bool(vals) and all(_is_number(v) for v in vals)
        if any(isinstance(v, (bool, np.bool_)) for v in vals):
            raise _subset("to_datetime of bools with an origin")
        if not vals:
            raise _subset("to_datetime of an empty list with an origin")
    elif isinstance(arg, (np.ndarray, Series, Index)):
        vals = arg.tolist()
        numeric = _numeric_kind(arg.dtype)
        if str(arg.dtype) == "bool":
            raise _subset("to_datetime of bools with an origin")
        if not vals:
            raise _subset("to_datetime of an empty array with an origin")
    else:
        if isinstance(arg, (bool, np.bool_)):
            raise _subset("to_datetime of a bool with an origin")
        vals = [arg]
        numeric = _is_number(arg)
    if not numeric:
        raise ValueError("'%s' is not compatible with origin='%s'; it must be numeric with a unit specified" % (arg, origin))
    offset = _origin_us(origin, unit if unit is not None else "us")
    if unit is None:
        # (pandas then reads numbers as nanoseconds after the origin: not here)
        raise _subset("to_datetime's origin= without a unit (nanoseconds)")
    scalar = len(vals) == 1 and not isinstance(arg, (list, tuple, np.ndarray, Series, Index))
    out = []
    for v in vals:
        td = _td_us(v, unit, scalar, errors)
        out.append(NAT_INT if td is None else _in_range(offset + td))
    if scalar:
        return from_us(out[0])
    col = Column(DT, np.array(out, dtype=np.int64))
    if isinstance(arg, Series):
        return Series._pd_new(col, arg.index.copy(), arg.name)
    return Index(col, name=(arg.name if isinstance(arg, Index) else None))


def to_datetime(arg, errors="raise", dayfirst=False, yearfirst=False, utc=False, format=None, exact=True, unit=None, origin="unix", cache=True):
    """pandas' to_datetime for naive times: a string, datetime or number
    gives a Timestamp (or NaT), a list, tuple, array or Index a
    DatetimeIndex, a Series a Series of datetime64[us], a frame or dict of
    year, month and day columns a Series."""
    if errors not in ("raise", "coerce"):
        raise ValueError("errors must be one of 'raise', or 'coerce'.")
    if dayfirst or yearfirst or utc:
        raise _subset("to_datetime's dayfirst, yearfirst and utc")
    if unit is not None and unit not in _UNITS:
        raise _subset("to_datetime's unit=%r" % (unit,))
    if format is not None and (not isinstance(format, str) or format in ("ISO8601", "mixed")):
        raise _subset("to_datetime's format=%r" % (format,))
    if exact is not True and format is not None:
        # (without a format exact changes nothing in pandas 3.1; with one, a match anywhere in the string, and datetime64[ns])
        raise _subset("to_datetime's exact=False with a format")
    if arg is None:
        return NaT
    if not (isinstance(origin, str) and origin == "unix"):
        if isinstance(origin, str) and origin == "julian":
            if unit != "D":
                raise ValueError("unit must be 'D' for origin='julian'")
            arg = _julian(arg)
        else:
            return _with_origin(arg, origin, unit, errors)
    from ._pd_series import Series
    from ._pd_index import Index
    from ._pd_frame import DataFrame
    from ._pd_column import Column
    if isinstance(arg, Timestamp):
        return arg
    if isinstance(arg, (DataFrame, dict)):
        return _assemble(arg, errors)
    if isinstance(arg, Series) and arg._pd_col.dtype is DT:
        return Series._pd_new(arg._pd_col.copy(), arg.index.copy(), arg.name)
    if isinstance(arg, Index) and arg._pd_column().dtype is DT:
        return Index(arg._pd_column().copy(), name=arg.name)
    if unit is not None and format is not None:
        raise ValueError("cannot specify both format and unit")
    if isinstance(arg, Series):
        kind = "array" if _numeric_kind(arg.dtype) else "list"
        return Series._pd_new(Column(DT, _convert(arg._pd_col.tolist(), kind, format, unit, errors)), arg.index.copy(), arg.name)
    if isinstance(arg, (np.ndarray, Index)):
        kind = "array" if _numeric_kind(arg.dtype) else "list"
        return Index(Column(DT, _convert(arg.tolist(), kind, format, unit, errors)), name=(arg.name if isinstance(arg, Index) else None))
    if isinstance(arg, (list, tuple)):
        return Index(Column(DT, _convert(list(arg), "list", format, unit, errors)))
    if isinstance(arg, (bool, np.bool_)) and format is not None:
        raise TypeError("dtype bool cannot be converted to datetime64[ns]")
    return from_us(_convert([arg], "scalar", format, unit, errors)[0])


def resolution(values):
    """pandas' resolution of a datetime column's ints (NaT skipped): the
    finest a value needs, "us", "ms", "second", "minute", "hour" or "day"
    (no values: "day"), as pandas' get_resolution finds it."""
    order = ("us", "ms", "second", "minute", "hour", "day")
    best = 5
    for v in values:
        v = int(v)
        if v == NAT_INT:
            continue
        us = v % 1000000
        s = (v // 1000000) % 86400
        r = (0 if us % 1000 else 1) if us else 2 if s % 60 else 3 if s % 3600 else 4 if s else 5
        if r < best:
            best = r
            if not best:
                break
    return order[best]


def fmt_times(values):
    """The texts pandas shows a datetime column's values (ints) with: dates
    alone when every time is midnight, else 'YYYY-MM-DD HH:MM:SS', with the
    milliseconds or microseconds when a value needs them; 'NaT' for a missing
    one."""
    reso = resolution(values)
    ts = [from_us(v) for v in values]
    if reso == "day":
        return ["NaT" if t is NaT else t.strftime("%Y-%m-%d") for t in ts]
    if reso == "us":
        return ["NaT" if t is NaT else t.strftime("%Y-%m-%d %H:%M:%S.%f") for t in ts]
    if reso == "ms":
        return ["NaT" if t is NaT else t.strftime("%Y-%m-%d %H:%M:%S.") + "%03d" % (t.microsecond // 1000) for t in ts]
    return ["NaT" if t is NaT else t.strftime("%Y-%m-%d %H:%M:%S") for t in ts]
