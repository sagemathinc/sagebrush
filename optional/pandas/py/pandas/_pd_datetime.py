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

__all__ = ["DatetimeDtype", "DateParseError", "DT", "NaT", "NAT_INT", "Timestamp", "to_datetime", "as_us", "to_us", "from_us", "is_time", "fmt_times"]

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
        return _other_equal(other)

    def __ne__(self, other):
        r = _other_equal(other)
        return r if r is NotImplemented else r == False

    # (NaT's arithmetic and ordering as pandas 3.1's: NaT, or nan for a ratio of durations, with what it is
    # defined for; NotImplemented otherwise, so that Python raises its own TypeError)
    def __lt__(self, other):
        if other is NaT or isinstance(other, (Timestamp, datetime, timedelta)):
            return False
        if isinstance(other, date):
            raise TypeError("Cannot compare NaT with datetime.date object")
        return NotImplemented

    __le__ = __gt__ = __ge__ = __lt__

    def __add__(self, other):
        if other is NaT or isinstance(other, (Timestamp, datetime, timedelta)) or _is_int(other):
            return NaT
        return NotImplemented

    __radd__ = __sub__ = __rsub__ = __add__

    def __mul__(self, other):
        return NaT if _is_int(other) or _is_float(other) else NotImplemented

    __rmul__ = __mul__

    def __truediv__(self, other):
        if other is NaT or isinstance(other, timedelta):
            return float("nan")
        return NaT if _is_int(other) or _is_float(other) else NotImplemented

    __floordiv__ = __truediv__

    def __rtruediv__(self, other):
        return float("nan") if isinstance(other, timedelta) else NotImplemented

    __rfloordiv__ = __rtruediv__

    def __neg__(self):
        return NaT

    __pos__ = __neg__

    def __hash__(self):
        return hash("NaT")

    def __bool__(self):
        return True

    def isoformat(self, sep="T", timespec="auto"):
        return "NaT"

    def strftime(self, fmt):
        raise ValueError("NaTType does not support strftime")


NaT = NaTType()


def _other_equal(other):
    """time == other for a value that isn't a time: False; NotImplemented for a Series, an index or a frame, which
    compare each of their values; an array of False for an array of numbers (an object one compares each value)."""
    if other is None or isinstance(other, (str, int, float, date, np.generic)):
        return False
    if isinstance(other, np.ndarray):
        return NotImplemented if other.dtype == object else np.zeros(other.shape, dtype=bool)
    from ._pd_frame import DataFrame
    from ._pd_index import Index
    from ._pd_series import Series
    return NotImplemented if isinstance(other, (Series, Index, DataFrame)) else False


def _is_int(v):
    return isinstance(v, (int, np.integer)) and not isinstance(v, (bool, np.bool_))


def _is_float(v):
    return isinstance(v, (float, np.floating))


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
    # (the datetime's fold, as pandas keeps it: 1 for the second of a repeated wall time)
    fold = property(lambda self: self._pd_dt.fold)
    unit = property(lambda self: "us")

    def dayofweek(self):
        return self._pd_dt.weekday()

    def to_pydatetime(self):
        return self._pd_dt

    def date(self):
        return self._pd_dt.date()

    def strftime(self, fmt):
        return self._pd_dt.strftime(fmt)

    def isoformat(self, sep="T", timespec="auto"):
        # (pandas' timespecs are datetime's and 'nanoseconds', the microseconds then three zeros longer)
        if timespec == "nanoseconds":
            return self._pd_dt.isoformat(sep, "microseconds") + "000"
        return self._pd_dt.isoformat(sep, timespec)

    def __str__(self):
        return self._pd_dt.isoformat(" ")

    def __repr__(self):
        return "Timestamp('%s')" % self._pd_dt.isoformat(" ")

    def _pd_other(self, other):
        if isinstance(other, Timestamp):
            return other._pd_dt
        if isinstance(other, datetime):
            return other
        return None

    def __eq__(self, other):
        o = self._pd_other(other)
        if o is None:
            return _other_equal(other)
        return self._pd_dt == o

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else r == False

    def __lt__(self, other):
        o = self._pd_other(other)
        if o is None:
            return NotImplemented
        return self._pd_dt < o

    def __le__(self, other):
        o = self._pd_other(other)
        if o is None:
            return NotImplemented
        return self._pd_dt <= o

    def __gt__(self, other):
        o = self._pd_other(other)
        if o is None:
            return NotImplemented
        return self._pd_dt > o

    def __ge__(self, other):
        o = self._pd_other(other)
        if o is None:
            return NotImplemented
        return self._pd_dt >= o

    def __hash__(self):
        return hash(self._pd_dt)

    def __sub__(self, other):
        # (with NaT, NaT, as pandas gives it)
        if other is NaT:
            return NaT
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

# (the formats pandas 3.1 reads a string in without being given one: a scalar
# in whichever matches, a list in the one its first string matches)
_SHAPES = [
    (re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})"), "%Y-%m-%d"),
    (re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{2})"), "%Y-%m-%d %H:%M"),
    (re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{2}):(\d{2})"), "%Y-%m-%d %H:%M:%S"),
    (re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{2}):(\d{2})\.(\d{1,6})"), "%Y-%m-%d %H:%M:%S.%f"),
    (re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{2})"), "%Y-%m-%dT%H:%M"),
    (re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{2}):(\d{2})"), "%Y-%m-%dT%H:%M:%S"),
    (re.compile(r"(\d{4})-(\d{1,2})-(\d{1,2})T(\d{1,2}):(\d{2}):(\d{2})\.(\d{1,6})"), "%Y-%m-%dT%H:%M:%S.%f"),
    (re.compile(r"(\d{1,2})/(\d{1,2})/(\d{4})"), "%m/%d/%Y"),
    (re.compile(r"(\d{4})(\d{2})(\d{2})"), "%Y%m%d"),
    (re.compile(r"(\d{4})-(\d{2})"), "%Y-%m"),
    (re.compile(r"(\d{4})"), "%Y"),
]
# (pandas' nat_strings, and the empty string: as they are, not with spaces around them)
_NAT_TEXT = ("", "NaT", "nat", "NAT", "nan", "NaN", "NAN")


def _shape_of(t):
    for rx, fmt in _SHAPES:
        if rx.fullmatch(t):
            return rx, fmt
    return None


def _checked(t, y, mo, d, h=0, mi=0, sec=0, us=0):
    # (outside the years whose microseconds are exact here: refused before anything else, as Timestamp() and as_us do)
    if not 1685 <= y <= 2255:
        raise _subset("a time outside the years 1685 to 2255")
    if not 1 <= mo <= 12:
        raise DateParseError("month must be in 1..12, not %d: %s" % (mo, t))
    last = (date(y + (mo == 12), mo % 12 + 1, 1) - timedelta(days=1)).day
    if not 1 <= d <= last:
        raise DateParseError("day %d must be in range 1..%d for month %d in year %d: %s" % (d, last, mo, y, t))
    for name, v, top in (("hour", h, 23), ("minute", mi, 59), ("second", sec, 59)):
        if v > top:
            raise DateParseError("%s must be in 0..%d, not %d: %s" % (name, top, v, t))
    return datetime(y, mo, d, h, mi, sec, us)


def _build(t, rx, fmt):
    g = rx.fullmatch(t).groups()
    if fmt == "%m/%d/%Y":
        mo, d = int(g[0]), int(g[1])
        if mo > 12 >= d > 0:
            # (a first number that is no month: the day, as pandas reads it, with its warning)
            mo, d = d, mo
            _warn("Parsing dates in %d/%m/%Y format when dayfirst=False (the default) was specified. Pass "
                  "`dayfirst=True` or specify a format to silence this warning.")
        elif mo > 12 or mo == 0:
            raise DateParseError("Invalid date specified (%d/%d)" % (mo, d))
        return _checked(t, int(g[2]), mo, d)
    if len(g) < 3:
        return _checked(t, int(g[0]), int(g[1]) if len(g) > 1 else 1, 1)
    rest = [int(x) for x in g[3:6]] + ([int(g[6].ljust(6, "0"))] if len(g) > 6 else [])
    return _checked(t, int(g[0]), int(g[1]), int(g[2]), *rest)


# (the words dateutil's parser knows)
_DATE_WORDS = frozenset((
    "at on and ad m t of st nd rd th mon monday tue tuesday wed wednesday thu thursday fri friday sat saturday sun sunday "
    "jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov "
    "november dec december h hour hours minute minutes s second seconds am a pm p utc gmt z").split())


_MONTH_WORDS = frozenset("jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november "
                         "dec december".split())
# (the words the parser passes over)
_SKIPPED = frozenset("at on and ad m t of st nd rd th".split())
# (the quarters pandas reads: 2024q1, 24-q1, 1q2024, ...)
_QUARTER = re.compile(r"(?:\d\d|\d{4})-?q[1-4]|(?:\d|\d{3}) q[1-4]|[1-4]q(?:-\d|-?\d\d|-?\d{4}| \d| \d{3})", re.I)


def _unparsed(s):
    # (no digit and not one month's name alone, or a word that is no part of a date, a time zone's name in capitals aside: pandas'
    # DateParseError; else a form this subset doesn't read; "now" and "today" are read as they are here only, not "Today")
    words = re.findall(r"[^\W\d_]+", s)
    if not _QUARTER.fullmatch(s) and s not in ("now", "today") and (
            any(w.lower() not in _DATE_WORDS and w != w.upper() for w in words)
            or not re.search(r"\d", s) and (sum(w.lower() in _MONTH_WORDS for w in words) != 1
                                            or any(w.lower() not in _MONTH_WORDS and w.lower() not in _SKIPPED for w in words))):
        return DateParseError("Unknown datetime string format, unable to parse: %s" % s)
    return _subset("reading the time %r (only ISO dates and times, M/D/YYYY and YYYYMMDD are read)" % s[:60])


# (the characters a time is written with; dateutil's parser takes no other)
_TIME_CHARS = re.compile(r"[\w\s.,;:/'+-]*")
_OFFSET = re.compile(r":\d\d(?:\.\d+)?\s*[+-]\d\d(?::?\d\d)?")


def _no_naive_time(s):
    """Whether pandas certainly reads no time without a zone in the string s, which _parse refuses: a word or a
    character that is no part of a time (the name of a zone pandas doesn't know too), a time with a zone (Z, UTC,
    +00:00), a number below 1000, digits too many for a year, or a label such as A1."""
    if s in ("now", "today") or re.search(r"\d\s*-?q", s, re.I) and not re.fullmatch(r"\d{4}[ /]q\d", s, re.I):
        # (a quarter: 2024Q1, 1Q2024)
        return False
    words = [w.lower() for w in re.findall(r"[^\W\d_]+", s)]
    return (any(w not in _DATE_WORDS or w in ("utc", "gmt", "z") for w in words) or not _TIME_CHARS.fullmatch(s)
            or re.fullmatch(r"[ahps][ -]?\d{1,4}", s, re.I) is not None  # (these follow a number: 5 h, 5 am)
            or _OFFSET.search(s) is not None and _OFFSET.search(s).end() == len(s)
            or re.fullmatch(r"\+?[1-9]\d{0,2}(?:\.\d*)?|[1-9](?:\d{4}|\d{6}|\d{8,10})", s) is not None)


def _no_time_here(s):
    """True for a string that pandas reads as a time outside the years 1685 to 2255; None for one it reads as such a
    time or not at all (M1, 05, 1/2, 5PM: a time of day or a day of the year 1); else False."""
    sh = _shape_of(s.strip())
    if sh is not None and sh[1] != "%m/%d/%Y":
        g = [int(x) for x in sh[0].fullmatch(s.strip()).groups()[:6]]
        if g[0] < 100 and (len(g) < 3 or s != s.strip()):
            # (0099 can be 1999)
            return False
        try:
            datetime(*(g + [1, 1])[:max(3, len(g))])
        except ValueError:
            return None
        return True
    words = [w.lower() for w in re.findall(r"[^\W\d_]+", s)]
    runs = re.findall(r"\d+", s)
    if (":" not in s and re.fullmatch(r"[\x00-\x7f]*", s) and not any(w in _MONTH_WORDS for w in words) and all(len(r) < 3 and int(r) < 32 for r in runs)
            and (len(runs) == 1 or len(runs) == 2 and not words)):
        return None
    return False


def never_equal(s):
    """Whether no time here is equal to the string s, one that _parse doesn't read."""
    try:
        _parse(s)
    except NotImplementedError:
        return _no_naive_time(s) or _no_time_here(s) is not False
    except ValueError:
        return True
    return False


def times_equal(us, strings):
    """us == strings, where all the strings are read as pandas reads them, or none is (ValueError): the bool array.
    A string that this reader doesn't know is refused only where the answer depends on it."""
    out, refused, unsure = np.zeros(len(us), dtype=bool), None, None
    for i, (a, s) in enumerate(zip(us.tolist(), strings)):
        if not isinstance(s, str):
            continue
        try:
            b = _parse(s)
        except NotImplementedError as e:
            if _no_naive_time(s):
                raise DateParseError("Unknown datetime string format, unable to parse: %s" % s) from None
            here = _no_time_here(s)
            if here is None:
                unsure = unsure or e
            elif not here:
                refused = refused or e
            continue
        out[i] = b is not NaT and a != NAT_INT and as_us(b) == a
    if refused is None and unsure is not None and out.any():
        refused = unsure
    if refused is not None:
        raise refused
    return out


def _warn(message):
    import warnings
    warnings.warn(message, UserWarning, stacklevel=5)


def _parse(s):
    """A string as pandas 3.1 reads it alone (a scalar): 'NaT', 'nan' and
    '' are NaT."""
    if s in _NAT_TEXT:
        return NaT
    t = s.strip()
    if not t:
        raise DateParseError("Unable to parse datetime string: %s" % s)
    sh = _shape_of(t)
    if sh is None:
        raise _unparsed(s)
    return _build(t, *sh)


def string_bounds(s):
    """A string slice bound on a DatetimeIndex, as pandas 3.1 reads it: the
    first and last microsecond of the period it names, by its resolution (a
    year '2024', a month '2024-01', a day, a minute, a second, a millisecond
    for 1 to 3 digits of fraction, else a microsecond); None for 'NaT'.
    A string that isn't a time ('' and blanks, a month 0 too) is
    DateParseError (a ValueError)."""
    t = s.strip()
    if not t:
        raise DateParseError("Unknown datetime string format, unable to parse: %s" % s)
    if t in _NAT_TEXT:
        return None
    m = re.fullmatch(r"(\d{4})(?:-(\d{2}))?", t)
    if m:
        y = int(m.group(1))
        mo = int(m.group(2)) if m.group(2) else None
        lo = _checked(t, y, 1 if mo is None else mo, 1)
        hi = datetime(y + 1, 1, 1) if mo is None else datetime(y + (mo == 12), mo % 12 + 1, 1)
        span = (hi - lo).days * 86400 * 10 ** 6
    else:
        sh = _shape_of(t)
        if sh is None:
            raise _unparsed(s)
        lo = _build(t, *sh)
        rx, fmt = sh
        if fmt.endswith("%f"):
            span = 1000 if len(rx.fullmatch(t).group(7)) <= 3 else 1
        elif fmt.endswith("%S"):
            span = 10 ** 6
        elif fmt.endswith("%M"):
            span = 60 * 10 ** 6
        else:
            span = 86400 * 10 ** 6
    lo_us = as_us(lo)
    return lo_us, lo_us + span - 1


def _guess(s):
    """The format of a list's first string, as pandas' guess_datetime_format
    gives it: the spaces around it kept, %d/%m/%Y (with pandas' warning)
    where the first number is no month; None where it names no real time (the
    strings are then read one by one, as pandas does with its warning)."""
    t = s.strip()
    sh = _shape_of(t)
    if sh is None:
        return None
    try:
        _build(t, *sh)
    except DateParseError:
        return None
    fmt = sh[1]
    if fmt == "%m/%d/%Y" and int(t.split("/")[0]) > 12:
        fmt = "%d/%m/%Y"
    if t != s and fmt in ("%Y", "%Y-%m"):
        # (pandas guesses no format for a year, or a year and month, among spaces)
        return None
    at = s.index(t)
    return s[:at] + fmt + s[at + len(t):]


# (CPython's _strptime patterns, which pandas 3.1's array_strptime uses: a month of 13 or a day-of-year of 367 doesn't match)
_FMT = {"%Y": r"(?P<Y>\d\d\d\d)", "%m": r"(?P<m>1[0-2]|0[1-9]|[1-9])", "%d": r"(?P<d>3[0-1]|[1-2]\d|0[1-9]|[1-9]| [1-9])",
        "%H": r"(?P<H>2[0-3]|[0-1]\d|\d| \d)", "%M": r"(?P<M>[0-5]\d|\d)", "%S": r"(?P<S>6[0-1]|[0-5]\d|\d)", "%y": r"(?P<y>\d\d)",
        "%f": r"(?P<f>[0-9]{1,9})", "%j": r"(?P<j>36[0-6]|3[0-5]\d|[1-2]\d\d|0[1-9]\d|00[1-9]|[1-9]\d|0[1-9]|[1-9])", "%%": "%"}


# (the pattern of the last format used, by the format)
_COMPILED = {}


def _format_pattern(fmt):
    # (a format of %Y %m %d %H %M %S %y %f and literal text: the directives the corpus uses)
    pat = []
    i = 0
    while i < len(fmt):
        if fmt[i] == "%":
            d = fmt[i:i + 2]
            if d not in _FMT:
                raise _subset("to_datetime's format directive %r" % d)
            pat.append(_FMT[d])
            i += 2
        elif fmt[i].isspace():
            # (a run of whitespace matches any run, as strptime's)
            while i < len(fmt) and fmt[i].isspace():
                i += 1
            pat.append(r"\s+")
        else:
            pat.append(re.escape(fmt[i]))
            i += 1
    _COMPILED.clear()
    rx = _COMPILED[fmt] = re.compile("".join(pat), re.IGNORECASE)
    return rx


def _parse_format(s, fmt):
    rx = _COMPILED.get(fmt) or _format_pattern(fmt)
    # (the string as it is, not stripped, letters in either case, as strptime matches)
    t = s
    if t in _NAT_TEXT:
        return NaT
    m = rx.fullmatch(t)
    if not m and t in ("now", "today"):
        raise _subset("reading the time %r" % t)
    if not m:
        pm = rx.match(t)
        if pm:
            raise ValueError("unconverted data remains when parsing with format \"%s\": \"%s\"" % (fmt, t[pm.end():]) + _TRY)
        raise ValueError("time data \"%s\" doesn't match format \"%s\"" % (s, fmt) + _TRY)
    g = m.groupdict()
    if g.get("f") and len(g["f"]) > 6:
        if g["f"][6:].strip("0"):
            raise _subset("a time with nanoseconds")
        g["f"] = g["f"][:6]
    y = int(g["Y"]) if g.get("Y") else (2000 + int(g["y"]) if int(g["y"]) < 69 else 1900 + int(g["y"])) if g.get("y") else 1900
    if g.get("j"):
        # (a day of the year: counted from 1 January, into the next year past its end, as pandas' strptime)
        if int(g["j"]) < 1:
            raise ValueError("time data \"%s\" doesn't match format \"%s\"" % (s, fmt) + _TRY)
        d0 = _checked_fmt(t, y, 1, 1, int(g.get("H") or 0), int(g.get("M") or 0), int(g.get("S") or 0), int((g.get("f") or "0").ljust(6, "0")))
        return d0 + timedelta(days=int(g["j"]) - 1)
    return _checked_fmt(t, y, int(g.get("m") or 1), int(g.get("d") or 1), int(g.get("H") or 0), int(g.get("M") or 0), int(g.get("S") or 0), int((g.get("f") or "0").ljust(6, "0")))


def _checked_fmt(t, y, mo, d, h, mi, sec, us):
    # (a format's fields, as pandas 3.1's strptime takes them: a day past its month is a ValueError, and the
    # seconds 60 and 61 run on into the next minute)
    if not 1685 <= y <= 2255:
        raise _subset("a time outside the years 1685 to 2255")
    if d > 28:
        last = (date(y + (mo == 12), mo % 12 + 1, 1) - timedelta(days=1)).day
        if d > last:
            raise ValueError("day %d must be in range 1..%d for month %d in year %d" % (d, last, mo, y))
    if sec < 60:
        return datetime(y, mo, d, h, mi, sec, us)
    return datetime(y, mo, d, h, mi, 59, us) + timedelta(seconds=sec - 59)


_UNITS = {"D": 86400 * 10 ** 6, "s": 10 ** 6, "ms": 10 ** 3, "us": 1}


def _number_us(v, unit, origin_us, scalar):
    if unit is None:
        raise _subset("to_datetime of a number without a unit (pandas reads it as nanoseconds)")
    if isinstance(v, (float, np.floating)):
        # (pandas 3.1 makes a list with a fractional number datetime64[ns]: not here; a scalar is a Timestamp)
        if not scalar and not float(v).is_integer():
            raise _subset("to_datetime of a list with a fractional number (a datetime64[ns] result)")
        v = float(v)
        if v in (float("inf"), float("-inf")):
            raise ValueError("cannot convert input with unit '%s'" % unit)
        # (pandas' cast_from_unit: the fraction rounded to the digits of the unit's nanoseconds, then truncated to
        # them; a fraction of a microsecond is a nanosecond Timestamp in pandas: not here)
        ns = _UNITS[unit] * 1000
        whole = int(v)
        ns = whole * ns + int(round(v - whole, len(str(ns)) - 1) * ns)
        if ns % 1000:
            raise _subset("to_datetime of a number below a microsecond (a nanosecond result)")
        us = origin_us + ns // 1000
    else:
        us = origin_us + int(v) * _UNITS[unit]
    if not -_EXACT < us < _EXACT:
        raise _subset("a time outside the years 1685 to 2255")
    return us


def _one(v, fmt, like, unit, origin_us, scalar, errors):
    """The microseconds of one value (NAT_INT for a missing one); `like`, a
    list's guessed format for its strings."""
    from ._pd_dtypes import is_missing
    try:
        if v is None or v is NaT or is_missing(v):
            return NAT_INT
        if isinstance(v, (Timestamp, datetime)):
            return as_us(v)
        if isinstance(v, date):
            return as_us(datetime(v.year, v.month, v.day))
        if isinstance(v, str):
            if fmt is not None:
                d = _parse_format(v, fmt)
            elif like is not None:
                d = _parse_format(v, like)
            else:
                d = _parse(v)
            return NAT_INT if d is NaT else as_us(d)
        if isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, (bool, np.bool_)):
            return _number_us(v, unit, origin_us, scalar)
        raise TypeError("<class '%s'> is not convertible to datetime" % type(v).__name__)
    except (ValueError, TypeError):
        if errors == "coerce":
            return NAT_INT
        raise


def _many(vals, fmt, unit, origin_us, errors):
    import numpy as np
    like = None
    if fmt is None:
        from ._pd_dtypes import is_missing
        # (the first value present: where it isn't a string, each string is read by itself)
        first = next((v for v in vals if not is_missing(v) and not (isinstance(v, str) and v in _NAT_TEXT)), None)
        if isinstance(first, str):
            like = _guess(first)
            if like is None:
                _warn("Could not infer format, so each element will be parsed individually, falling back to `dateutil`. "
                      "To ensure parsing is consistent and as-expected, please specify a format.")
        elif first is not None:
            pass
        elif vals and all(isinstance(v, str) and v.lower() != "nan" for v in vals):
            raise _subset("to_datetime of strings that are all NaT (pandas makes datetime64[s] of them)")
    return np.array([_one(v, fmt, like, unit, origin_us, False, errors) for v in vals], dtype=np.int64)


def to_datetime(arg, errors="raise", dayfirst=False, yearfirst=False, utc=False, format=None, exact=True, unit=None, origin="unix", cache=True):
    """pandas' to_datetime for naive times: a string, datetime or number
    gives a Timestamp (or NaT), a list, tuple or array a DatetimeIndex, a
    Series a Series of datetime64[us]."""
    from ._pd_dtypes import unzero
    arg = unzero(arg)
    if errors not in ("raise", "coerce"):
        raise ValueError("errors must be one of 'raise', or 'coerce'.")
    if dayfirst or yearfirst or utc:
        raise _subset("to_datetime's dayfirst, yearfirst and utc")
    if unit is not None and unit not in _UNITS:
        raise _subset("to_datetime's unit=%r" % (unit,))
    if format is not None and unit is not None:
        raise ValueError("cannot specify both format and unit")
    if format is not None and (not isinstance(format, str) or format in ("ISO8601", "mixed")):
        raise _subset("to_datetime's format=%r" % (format,))
    if exact is not True and format is not None:
        # (without a format exact changes nothing in pandas 3.1; with one, a match anywhere in the string, and datetime64[ns])
        raise _subset("to_datetime's exact=False with a format")
    has_origin = origin != "unix"
    if not has_origin:
        origin_us = 0
    elif unit is not None:
        origin_us = as_us(Timestamp(origin))
    else:
        # (pandas then reads numbers as nanoseconds after the origin: not here)
        raise _subset("to_datetime's origin= without a unit (nanoseconds)")
    from ._pd_series import Series
    from ._pd_index import Index
    from ._pd_column import Column
    if has_origin and not _numeric_arg(arg):
        raise ValueError("'%s' is not compatible with origin='%s'; it must be numeric with a unit specified" % (arg, origin))
    from ._pd_frame import DataFrame
    if isinstance(arg, (dict, DataFrame)):
        raise _subset("to_datetime of a dict or a DataFrame of date parts")
    if isinstance(arg, Series):
        col = Column(DT, _many(arg._pd_col.tolist(), format, unit, origin_us, errors))
        return Series._pd_new(col, arg.index.copy(), arg.name)
    if isinstance(arg, (list, tuple, np.ndarray, Index)):
        vals = arg.tolist() if isinstance(arg, (np.ndarray, Index)) else list(arg)
        return Index(Column(DT, _many(vals, format, unit, origin_us, errors)), name=arg.name if isinstance(arg, Index) else None)
    if arg is None:
        return NaT
    return from_us(_one(arg, format, None, unit, origin_us, True, errors))


def _numeric_arg(arg):
    # (pandas' check of what an origin moves: a number, or an array of numbers)
    if _is_int(arg) or _is_float(arg):
        return True
    if isinstance(arg, (list, tuple)):
        arg = list(arg)
        return all(_is_int(v) or _is_float(v) for v in arg)
    from ._pd_dtypes import INTS, FLOATS
    from ._pd_series import Series
    from ._pd_index import Index
    return isinstance(arg, (np.ndarray, Series, Index)) and str(arg.dtype) in INTS + FLOATS


def fmt_times(values):
    """The texts pandas shows a datetime column's values (ints) with: dates
    alone when every time is midnight, else 'YYYY-MM-DD HH:MM:SS', with the
    microseconds when any has them; 'NaT' for a missing one."""
    ts = [from_us(v) for v in values]
    real = [t for t in ts if t is not NaT]
    if all(t.hour == 0 and t.minute == 0 and t.second == 0 and t.microsecond == 0 for t in real):
        return ["NaT" if t is NaT else t.strftime("%Y-%m-%d") for t in ts]
    frac = any(t.microsecond for t in real)
    return ["NaT" if t is NaT else t.strftime("%Y-%m-%d %H:%M:%S.%f" if frac else "%Y-%m-%d %H:%M:%S") for t in ts]
