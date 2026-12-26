"""time: CPython 3.14's time module, as glibc's Linux build behaves, over
the host's clocks and zone (the builtin _time).

(This file is the module's implementation; the builtin module time is made
from it, as CPython's time is a builtin module: a script named time.py does
not hide it.)

The host's zone, as glibc reads it (lib/_tzrules.py; matched against
CPython 3.14 on glibc 2.39 zone by zone, no glibc source read):
- Under Node: the zone file glibc would read (TZ as a name under TZDIR or
  /usr/share/zoneinfo, as a path, or /etc/localtime where TZ is unset), or
  the TZ value read as a POSIX TZ rule where it names no file; glibc's
  readings of odd TZ values (a name with no file, an empty TZ) included.
  localtime's fields, tm_isdst, tm_zone and tm_gmtoff, mktime (with the
  offset glibc's mktime keeps from its last call, which decides a repeated
  hour asked with isdst -1), timezone, altzone, daylight and tzname (as
  CPython's init_timezone takes them), and strftime's %Z of a time tuple
  with no zone (glibc's tzname as the last local time left it) are all as
  CPython's there.
- Refused, naming the TZ value (NotImplementedError from every local time,
  and timezone, altzone, daylight and tzname then absent): a zone file that
  is malformed or has leap seconds, a TZ rule glibc reads in a way not
  matched here (malformed, out of range, or daylight saving without both
  rules), TZ unset with no readable /etc/localtime, and a zone file a
  sandbox will not let Sagebrush read.
- In a browser, which has no zone files: the zone Intl names, from the zone
  data Sagebrush pins (tzdata/, the PyPI tzdata wheel's files, as
  scripts/tzdata-import.mjs has them), its file fetched when time is first
  imported and checked against its SHA-256, then read as above; refused,
  naming the zone, where the pinned data has no such zone or its UTC offset
  now is not JavaScript Date's (the browser's own idea of the zone).
- tzset() reads the zone again, as above, from os.environ's TZ and TZDIR
  (where CPython's os.environ puts them for glibc's tzset), refused the same
  way; in a browser, a TZ set there is read as glibc reads it (TZDIR too)
  with the pinned zone data as its only zone files, in /usr/share/zoneinfo,
  and TZ unset is the zone Intl names.
- strptime() is refused, naming what it lacks, until CPython's _strptime
  (which needs calendar, enum, locale and encodings) can run here.
"""
import _time
from _time import perf_counter, perf_counter_ns, monotonic, monotonic_ns, time, time_ns, process_time, process_time_ns
import math as _math
# (_operator, not operator: the same index, without operator.py's cost on
# every first `import time`)
from _operator import index as _index

# ------------------------------------------------------------------ the zone

import _tzrules


def _read(path):
    """A zone file's bytes, or None where it cannot be read (glibc then reads
    the TZ value as a rule); refused where a sandbox will not allow it."""
    try:
        return _time._read(path, _tzrules.MAX_FILE + 1)
    except OSError as e:
        raise _tzrules.ZoneUnsupported("%s cannot be read here (%s)" % (path, e)) from None


def _read_pinned(path):
    """A zone file's bytes from the pinned zone data, as if it were in
    /usr/share/zoneinfo (a browser's, for tzset()), or None where it is not
    there (the only files a browser has)."""
    if not path.startswith("/"):
        return None  # (a path relative to a folder a browser does not have)
    # (the path walked as a file system walks it: //, . and .. in directories
    # that exist, a file's name ending it, with no / after; a directory is no
    # zone file)
    prefix = _tzrules.DEFAULT_TZDIR[1:] + "/"
    try:
        files = set(prefix + z for z in _time._pinned_zones())
    except OSError as e:
        raise _tzrules.ZoneUnsupported("the pinned zone data cannot be had here (%s)" % e) from None
    dirs = {""}
    for f in files:
        parts = f.split("/")
        for i in range(1, len(parts)):
            dirs.add("/".join(parts[:i]))
    at = []
    for w in path.split("/")[1:]:
        if "/".join(at) not in dirs:
            return None  # (a component that is not a directory)
        if w == "..":
            if at:
                at.pop()
        elif w not in ("", "."):
            at.append(w)
    name = "/".join(at)
    if name not in files:
        return None
    try:
        return _time._pinned(name[len(prefix):])
    except OSError as e:
        raise _tzrules.ZoneUnsupported("the pinned zone data cannot be had here (%s)" % e) from None


def _host_zone(environ=None):
    """(the host's zone, None) or (None, why it is refused); with environ
    (os.environ, for tzset()), its TZ and TZDIR in place of the host's."""
    tz, tzdir, node, intl = _time._zone()
    if environ is not None:
        tz, tzdir = [v if isinstance(v, str) else None for v in (environ.get("TZ"), environ.get("TZDIR"))]
        if not node and tz is not None:
            # (in a browser, a TZ set in os.environ: read as glibc reads it,
            # TZDIR too, the pinned zone data its only zone files, in
            # /usr/share/zoneinfo; TZ unset: the zone Intl names, as at import)
            try:
                return _tzrules.resolve(tz, tzdir, _read_pinned), None
            except _tzrules.ZoneUnsupported as e:
                return None, "time: the time zone TZ=%r is not available in Sagebrush: %s" % (tz, e)
    if node:
        what = "TZ unset" if tz is None else "TZ=%r" % tz
        if tzdir is not None:
            what += ", TZDIR=%r" % tzdir
        try:
            return _tzrules.resolve(tz, tzdir, _read), None
        except _tzrules.ZoneUnsupported as e:
            return None, "time: the host's time zone (%s) is not available in Sagebrush: %s" % (what, e)
    if intl is None or intl in ("UTC", "Etc/UTC", "Etc/Unknown"):
        return _tzrules.utc_zone(), None
    what = "time: the browser's time zone %s is not available in Sagebrush: " % intl
    try:
        data = _time._pinned(intl)
    except OSError as e:
        return None, what + "the pinned zone data cannot be had here (%s)" % e
    if data is None:
        return None, what + "the pinned zone data has no such zone"
    try:
        zone = _tzrules.parse_tzif(data)
    except _tzrules.ZoneUnsupported as e:
        return None, what + str(e)
    # (the pinned data's offset now, against the browser's own: a zone the
    # browser has changed since, or calls by another name, is refused)
    now = int(time())
    date = _time._local(now)
    pinned = zone.find(now)[0]
    if date is None or date[6] != pinned:
        return None, what + ("the pinned zone data gives it UTC offset %d s now, the browser's Date %s"
                             % (pinned, "none" if date is None else "%d s" % date[6]))
    return zone, None


def _tz_key(tz):
    """The TZ value as glibc's tzset compares it with the one it last read,
    reading the zone again only where they differ (as seen): an empty TZ is
    "Universal", a leading ":" is dropped; None (TZ unset) is read always."""
    if tz is None:
        return None
    tz = tz or "Universal"
    return tz[1:] if tz.startswith(":") else tz


_zone, _bad = _host_zone()
# (the TZ glibc last read, as _tz_key has it: the host's under Node)
_tz_last = (lambda z: _tz_key(z[0]) if z[2] else None)(_time._zone())
_mk_last = 0  # (the offset glibc's mktime keeps from its last call)
_names = ["UTC", "UTC"]  # (glibc's tzname: what %Z gives a time tuple with no zone, by isdst; None: not known)


def _refuse():
    raise NotImplementedError(_bad)


# ------------------------------------------------------------------ struct_time

_FIELDS = ("tm_year", "tm_mon", "tm_mday", "tm_hour", "tm_min", "tm_sec", "tm_wday", "tm_yday", "tm_isdst")
_EXTRA = ("tm_zone", "tm_gmtoff")


class _Field:
    __slots__ = ("i",)

    def __init__(self, i):
        self.i = i

    def __get__(self, obj, cls=None):
        return self if obj is None else tuple.__getitem__(obj, self.i)

    def __set__(self, obj, value):
        raise AttributeError("readonly attribute")

    def __delete__(self, obj):
        raise AttributeError("readonly attribute")


class _Extra(_Field):
    def __get__(self, obj, cls=None):
        if obj is None:
            return self
        return obj._extra[self.i]


class struct_time(tuple):
    """The time value as returned by gmtime(), localtime(), and strptime(), and
    accepted by asctime(), mktime() and strftime().  May be considered as a
    sequence of 9 integers.

    Note that several fields' values are not the same as those defined by
    the C language standard for struct tm.  For example, the value of the
    field tm_year is the actual year, not year - 1900.  See individual
    fields' descriptions for details."""

    __slots__ = ("_extra",)
    # (CPython's C struct sequence keeps its extra fields beside the tuple; a Python tuple subclass may not have slots,
    # so the runtime is told this one emulates the C layout)
    __sagebrush_native_slots__ = True
    n_sequence_fields = 9
    n_fields = 11
    n_unnamed_fields = 0
    __match_args__ = _FIELDS

    def __new__(cls, sequence, dict=None):
        try:
            seq = list(sequence)
        except TypeError:
            raise TypeError("constructor requires a sequence") from None
        if dict is not None and type(dict) is not type({}) and not isinstance(dict, type({})):
            raise TypeError("time.struct_time() takes a dict as second arg, if any")
        n = len(seq)
        if n < 9:
            raise TypeError("time.struct_time() takes an at least 9-sequence (%d-sequence given)" % n)
        if n > 11:
            raise TypeError("time.struct_time() takes an at most 11-sequence (%d-sequence given)" % n)
        extra = list(seq[9:]) + [None] * (11 - n)
        if dict is not None:
            # (a dict, or a subclass of dict, by its stored entries: its own
            # __len__, __iter__, __contains__ and __getitem__ are not called,
            # as CPython's C struct sequence reads it)
            d = type({})
            names = _EXTRA[n - 9:]
            if d.__len__(dict) and any(k not in names for k in d.__iter__(dict)):
                raise TypeError("time.struct_time() got duplicate or unexpected field name(s)")
            for i, name in enumerate(_EXTRA):
                if d.__contains__(dict, name):
                    extra[i] = d.__getitem__(dict, name)
        return cls._make(seq[:9], extra[0], extra[1])

    @classmethod
    def _make(cls, fields, zone, gmtoff):
        self = tuple.__new__(cls, fields)
        object.__setattr__(self, "_extra", (zone, gmtoff))
        return self

    def __init_subclass__(cls, **kwargs):
        raise TypeError("type 'time.struct_time' is not an acceptable base type")

    def __setattr__(self, name, value):
        if name in _FIELDS or name in _EXTRA:
            raise AttributeError("readonly attribute")
        raise AttributeError("'time.struct_time' object has no attribute '%s'" % name)

    def __repr__(self):
        return "time.struct_time(%s)" % ", ".join("%s=%r" % (k, v) for k, v in zip(_FIELDS, self))

    def __reduce__(self):
        zone, gmtoff = self._extra
        return (struct_time, (tuple(self), {"tm_zone": zone, "tm_gmtoff": gmtoff}))

    def __replace__(self, /, **kwargs):
        values = dict(zip(_FIELDS, self))
        zone, gmtoff = self._extra
        values["tm_zone"], values["tm_gmtoff"] = zone, gmtoff
        for k, v in kwargs.items():
            if k not in values:
                raise TypeError("time.struct_time.__replace__() got an unexpected keyword argument '%s'" % k)
            values[k] = v
        return struct_time._make([values[k] for k in _FIELDS], values["tm_zone"], values["tm_gmtoff"])


for _i, _k in enumerate(_FIELDS):
    setattr(struct_time, _k, _Field(_i))
for _i, _k in enumerate(_EXTRA):
    setattr(struct_time, _k, _Extra(_i))
struct_time.__module__ = "time"
del _i, _k

# ------------------------------------------------------------------ calendar arithmetic

_INT_MAX, _INT_MIN = 2**31 - 1, -2**31
_TIME_T_MAX, _TIME_T_MIN = 2**63 - 1, -2**63


# (CPython's C functions read a builtin's own value: a float, int, str or
# tuple subclass's methods are not called on these)
def _int_value(v):
    """v as C's integer conversions read it: an int's own value, or what
    __index__ gives for anything else."""
    n = v if issubclass(type(v), int) else _index(v)
    # (int.__pos__: an exact int of a subclass's value)
    return n if type(n) is int else int.__pos__(n)


def _cwrap(n):
    """n in a C int, as C (CPython builds with -fwrapv) wraps it."""
    return ((n - _INT_MIN) % 2**32) + _INT_MIN


def _days(y, m, d):
    """Days since 1970-01-01 of a proleptic Gregorian date (any integers)."""
    y -= m <= 2
    era = y // 400
    yoe = y - era * 400
    doy = (153 * (m + (-3 if m > 2 else 9)) + 2) // 5 + d - 1
    return era * 146097 + yoe * 365 + yoe // 4 - yoe // 100 + doy - 719468


def _from_days(z):
    z += 719468
    era = z // 146097
    doe = z - era * 146097
    yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
    mp = (5 * doy + 2) // 153
    d = doy - (153 * mp + 2) // 5 + 1
    m = mp + 3 if mp < 10 else mp - 9
    return yoe + era * 400 + (m <= 2), m, d


def _time_t(secs):
    """A timestamp as _PyTime_ObjectToTime_t takes it, rounding down."""
    if issubclass(type(secs), float):
        secs = float.__float__(secs)
        if secs != secs:
            raise ValueError("Invalid value NaN (not a number)")
        if not (-9.223372036854775808e18 <= secs < 9.223372036854775808e18):
            raise OverflowError("timestamp out of range for platform time_t")
        return int(_math.floor(secs))
    n = _int_value(secs)
    if not _TIME_T_MIN <= n <= _TIME_T_MAX:
        raise OverflowError("timestamp out of range for platform time_t")
    return n


def _overflow():
    raise OSError(75, "Value too large for defined data type")


def _year_out(tm_year):
    # (tm_year + 1900 as CPython computes it, in a C int: past INT_MAX it wraps)
    return _cwrap(tm_year + 1900)


def _broken(n, offset):
    """(tm_year, mon 1-12, mday, hour, min, sec, wday Monday=0, yday 1-366)
    of UTC second n shifted by offset, glibc's tm_year range enforced."""
    days, rem = divmod(n + offset, 86400)
    y, m, d = _from_days(days)
    if not _INT_MIN <= y - 1900 <= _INT_MAX:
        _overflow()
    hh, rem = divmod(rem, 3600)
    mi, ss = divmod(rem, 60)
    return y - 1900, m, d, hh, mi, ss, (days + 3) % 7, days - _days(y, 1, 1) + 1


def _struct(b, isdst, zone, gmtoff):
    tm_year, m, d, hh, mi, ss, wday, yday = b
    return struct_time._make((_year_out(tm_year), m, d, hh, mi, ss, wday, yday, isdst), zone, gmtoff)


def gmtime(seconds=None, /):
    """gmtime([seconds]) -> (tm_year, tm_mon, tm_mday, tm_hour, tm_min,
                           tm_sec, tm_wday, tm_yday, tm_isdst)

Convert seconds since the Epoch to a time tuple expressing UTC (a.k.a.
GMT).  When 'seconds' is not passed in, convert the current time instead.

If the platform supports the tm_gmtoff and tm_zone, they are available as
attributes only."""
    n = _time_t(time() if seconds is None else seconds)
    return _struct(_broken(n, 0), 0, "GMT", 0)


def _local(n):
    """(the broken-down fields, isdst, zone, gmtoff) of UTC second n in the
    host's zone; glibc's tzname follows, as glibc's localtime sets it."""
    global _names
    if _bad is not None:
        _refuse()
    _broken(n, 0)  # (glibc's range first)
    try:
        off, isdst, abbr = _zone.find(n)
    except _tzrules.ZoneUnsupported as e:
        raise NotImplementedError("time: %s" % e) from None
    b = _broken(n, off)
    _names = _zone.names_after(n, _names)
    return b, isdst, abbr, off


def localtime(seconds=None, /):
    """localtime([seconds]) -> (tm_year,tm_mon,tm_mday,tm_hour,tm_min,
                          tm_sec,tm_wday,tm_yday,tm_isdst)

Convert seconds since the Epoch to a time tuple expressing local time.
When 'seconds' is not passed in, convert the current time instead."""
    b, isdst, abbr, off = _local(_time_t(time() if seconds is None else seconds))
    return _struct(b, isdst, abbr, off)


# ------------------------------------------------------------------ tuples in

def _cint(v):
    """A field as PyArg_ParseTuple's 'i' takes it."""
    n = _int_value(v)
    if n > _INT_MAX:
        raise OverflowError("signed integer is greater than maximum")
    if n < _INT_MIN:
        raise OverflowError("signed integer is less than minimum")
    return n


def _cmod7(v):
    q = abs(v) % 7
    return q if v >= 0 else -q


def _tmarg(t, fn):
    """CPython's gettmarg: a struct tm (C's fields: tm_year - 1900, tm_mon
    0-11, tm_wday Sunday=0, tm_yday 0-365) from a 9-tuple or struct_time,
    its stored items read (a tuple subclass's methods unused), then a
    struct_time's tm_zone (a str) and tm_gmtoff (a C long)."""
    if not issubclass(type(t), tuple):
        raise TypeError("Tuple or struct_time argument required")
    if tuple.__len__(t) != 9:
        raise TypeError("%s(): illegal time tuple argument" % fn)
    v = []
    for i in range(9):
        x = tuple.__getitem__(t, i)
        v.append(_cint(x))
    if v[0] < _INT_MIN + 1900:
        raise OverflowError("year out of range")
    # (tm_mon and tm_yday are mon - 1 and yday - 1 in a C int, wrapping as
    # CPython's does: month -2**31 is month 2**31 - 1 to mktime)
    tm = {"year": v[0] - 1900, "mon": _cwrap(v[1] - 1), "mday": v[2], "hour": v[3], "min": v[4], "sec": v[5],
          "wday": _cmod7(_cwrap(v[6] + 1)), "yday": _cwrap(v[7] - 1), "isdst": v[8], "zone": None, "gmtoff": 0}
    if type(t) is struct_time:
        zone, gmtoff = t._extra
        if zone is not None:
            # (PyUnicode_AsUTF8: a str, without lone surrogates)
            if not issubclass(type(zone), str):
                raise TypeError("bad argument type for built-in operation")
            zone = str.__str__(zone)
            for i, c in enumerate(zone):
                if "\ud800" <= c <= "\udfff":
                    raise UnicodeEncodeError("utf-8", zone, i, i + 1, "surrogates not allowed")
        tm["zone"] = zone
        if gmtoff is not None:
            # (PyLong_AsLong)
            g = _int_value(gmtoff)
            if not _TIME_T_MIN <= g <= _TIME_T_MAX:
                raise OverflowError("Python int too large to convert to C long")
            tm["gmtoff"] = g
    return tm


def _checktm(tm):
    """CPython's checks before strftime and asctime index their tables."""
    if tm["mon"] == -1:
        tm["mon"] = 0
    elif not 0 <= tm["mon"] <= 11:
        raise ValueError("month out of range")
    if tm["mday"] == 0:
        tm["mday"] = 1
    elif not 0 <= tm["mday"] <= 31:
        raise ValueError("day of month out of range")
    if not 0 <= tm["hour"] <= 23:
        raise ValueError("hour out of range")
    if not 0 <= tm["min"] <= 59:
        raise ValueError("minute out of range")
    if not 0 <= tm["sec"] <= 61:
        raise ValueError("seconds out of range")
    if tm["wday"] < 0:
        raise ValueError("day of week out of range")
    if tm["yday"] == -1:
        tm["yday"] = 0
    elif not 0 <= tm["yday"] <= 365:
        raise ValueError("day of year out of range")


def _local_tm(seconds):
    t = localtime(seconds)
    tm = _tmarg(t, "")
    return tm


_WDAY = ("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")
_MON = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_WEEKDAY = ("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
_MONTH = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December")


def _asctime(tm):
    return "%s %s%3d %.2d:%.2d:%.2d %d" % (_WDAY[tm["wday"]], _MON[tm["mon"]], tm["mday"], tm["hour"], tm["min"],
                                           tm["sec"], 1900 + tm["year"])


def asctime(time_tuple=None, /):
    """asctime([tuple]) -> string

Convert a time tuple to a string, e.g. 'Sat Jun 06 16:26:11 1998'.
When the time tuple is not present, current time as returned by localtime()
is used."""
    if time_tuple is None:
        tm = _local_tm(None)
    else:
        tm = _tmarg(time_tuple, "asctime")
        _checktm(tm)
    return _asctime(tm)


def ctime(seconds=None, /):
    """ctime(seconds) -> string

Convert a time in seconds since the Epoch to a string in local time.
This is equivalent to asctime(localtime(seconds)). When the time tuple is
not present, current time as returned by localtime() is used."""
    return _asctime(_local_tm(seconds))


# ------------------------------------------------------------------ mktime

def _wall(tm):
    """The seconds of tm's wall clock, as if UTC, normalized as glibc's
    mktime does (month past 11, day past the month's end, and so on)."""
    year = tm["year"] + 1900 + tm["mon"] // 12
    mon = tm["mon"] % 12
    if not _INT_MIN <= year - 1900 <= _INT_MAX:
        raise OverflowError("mktime argument out of range")
    s = (_days(year, mon + 1, 1) + tm["mday"] - 1) * 86400 + tm["hour"] * 3600 + tm["min"] * 60 + tm["sec"]
    days = s // 86400
    if not _INT_MIN <= _from_days(days)[0] - 1900 <= _INT_MAX:
        raise OverflowError("mktime argument out of range")
    return s


def _mktime(tm):
    """glibc's mktime of tm (as lib/_tzrules.py has it), which keeps its
    offset for the next call and, as glibc's localtime of the result does,
    leaves glibc's tzname."""
    global _mk_last, _names
    w = _wall(tm)
    if _bad is not None:
        _refuse()
    try:
        t, last = _tzrules.mktime(_zone, w, tm["isdst"], _mk_last)
    except OverflowError:
        # (a skipped hour between times of the same isdst, asked for that
        # isdst: glibc's mktime fails, leaving its tzname as one of the
        # times it looked at, which is not matched here)
        _names = None
        raise OverflowError("mktime argument out of range") from None
    except _tzrules.ZoneUnsupported as e:
        raise NotImplementedError("time.mktime(): %s" % e) from None
    if not _TIME_T_MIN <= t <= _TIME_T_MAX:
        raise OverflowError("mktime argument out of range")
    _mk_last = last
    _names = _zone.names_after(t, _names)
    return t


def mktime(time_tuple, /):
    """mktime(tuple) -> floating-point number

Convert a time tuple in local time to seconds since the Epoch.
Note that mktime(gmtime(0)) will not generally return zero for most
time zones; instead the returned value will either be equal to that
of the timezone or altzone attributes on the time module."""
    return float(_mktime(_tmarg(time_tuple, "mktime")))


# ------------------------------------------------------------------ strftime

def _iso(tm):
    """(ISO year, ISO week) of tm, as glibc's %G and %V compute them."""
    year = tm["year"] + 1900
    yday, wday = tm["yday"], tm["wday"]

    def week_days(yday, wday):
        # (the yday of the Monday of the ISO week holding yday 0's year's day 4)
        big = 366
        return yday - (yday - wday + 4 + big * 7) % 7 + 3

    days = week_days(yday, wday)
    if days < 0:
        year -= 1
        days = week_days(yday + (366 if _leap(year) else 365), wday)
    else:
        d = week_days(yday - (366 if _leap(year) else 365), wday)
        if d >= 0:
            # (in a C int: the ISO year after 2**31 - 1 is -2**31)
            year = _cwrap(year + 1)
            days = d
    return year, days // 7 + 1


def _leap(y):
    return y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)


# (which conversions take the E and O modifiers, as glibc 2.39 does in the
# C locale, where they change nothing; any other is copied as written)
_E_OK = set("CcPpRrsTtuXxYyZzn%")
_O_OK = set("BCGHIMPRSTUVWZbdeghjklmnprstuwyz%")
_SPACE_NUMBERS = set("ekls")  # (padded with spaces unless a flag says otherwise)


def _strftime(fmt, tm):
    """glibc's strftime in the C locale: flags _ - 0 ^ #, a width, the E
    and O modifiers, and its conversions, each padded and cased as glibc
    pads and cases it (checked against CPython 3.14 on glibc 2.39, every
    flag, width and modifier with every letter); a directive it does not
    know is copied, padded to its width (glibc 2.39 has no + flag: "%+8Y"
    is copied as "%+8Y")."""
    out = []
    i, n = 0, len(fmt)
    while i < n:
        c = fmt[i]
        if c != "%":
            out.append(c)
            i += 1
            continue
        start = i
        i += 1
        pad, upcase, swapcase = None, False, False
        while i < n and fmt[i] in "_-0^#":
            f = fmt[i]
            if f == "^":
                upcase = True
            elif f == "#":
                swapcase = True
            else:
                pad = f
            i += 1
        width = 0
        while i < n and "0" <= fmt[i] <= "9":
            width = min(width * 10 + ord(fmt[i]) - 48, 2**31)
            i += 1
        mod = None
        if i < n and fmt[i] in "EO":
            mod = fmt[i]
            i += 1
        if i >= n:
            out.append(_copied(fmt[start:i], width, pad, upcase))
            break
        conv = fmt[i]
        if ord(conv) >= 128:
            # (a non-ASCII character there: the directive so far copied, and
            # the character left to be written as itself)
            out.append(_copied(fmt[start:i], width, pad, upcase))
            continue
        i += 1
        r = None
        if mod is None or conv in (_E_OK if mod == "E" else _O_OK):
            r = _conversion(conv, tm, pad, width, upcase, swapcase)
        if r is None:
            # (glibc cases %b and %h for # before it refuses the modifier)
            r = _copied(fmt[start:i], width, pad, upcase or (swapcase and conv in "bh"))
        out.append(r)
    return "".join(out)


def _fill(s, width, ch):
    return ch * (width - len(s)) + s if width > len(s) else s


def _copied(s, width, pad, upcase):
    # (a directive copied, as glibc's bad_format: upper-cased by ^, padded
    # to its width with zeros for 0, else spaces, "-" too)
    return _fill(s.upper() if upcase else s, width, "0" if pad == "0" else " ")


def _number(value, digits, pad, width, space=False):
    """A number as glibc writes one: zero-padded to digits (and to the
    width, after the sign); with "_", or by default for %e %k %l %s, padded
    with spaces, before the sign; with "-", no digit padding, but still
    spaces to the width."""
    neg = value < 0
    body = str(-value if neg else value)
    sign = "-" if neg else ""
    style = pad if pad in ("_", "-", "0") else ("_" if space else "0")
    if style == "0" and space:
        # (a 0 flag on %e %k %l %s: zeros before the sign, as glibc: "0-1")
        return _fill(sign + body, max(digits, width), "0")
    if style == "0":
        return sign + body.zfill(max(digits, width) - len(sign))
    if style == "-":
        return _fill(sign + body, width, " ")
    return _fill(sign + body, max(digits, width), " ")


def _text(s, width, pad, upcase=False, swapcase=False, swap=None, zone=False):
    """Text as glibc writes it: ^ upper-cases, # does what swap says (upper
    for the names, lower for %p, nothing for the rest), padded to the width
    with zeros for 0, spaces otherwise ("-" too), but %Z not at all for "-"."""
    if swapcase and swap is not None:
        s = s.upper() if swap == "upper" else s.lower()
    elif upcase:
        s = s.upper()
    if pad == "-" and zone:
        return s
    return _fill(s, width, "0" if pad == "0" else " ")


def _conversion(c, tm, pad, width, upcase, swapcase):
    year = tm["year"] + 1900
    hour12 = tm["hour"] % 12 or 12
    if c == "%":
        return _fill("%", width, "0" if pad == "0" else " ")
    if c == "a":
        return _text(_WDAY[tm["wday"]], width, pad, upcase, swapcase, "upper")
    if c == "A":
        return _text(_WEEKDAY[tm["wday"]], width, pad, upcase, swapcase, "upper")
    if c in "bh":
        return _text(_MON[tm["mon"]], width, pad, upcase, swapcase, "upper")
    if c == "B":
        return _text(_MONTH[tm["mon"]], width, pad, upcase, swapcase, "upper")
    if c == "p":
        return _text("AM" if tm["hour"] < 12 else "PM", width, pad, upcase, swapcase, "lower")
    if c == "P":
        return _text("am" if tm["hour"] < 12 else "pm", width, pad)
    if c in "cDFrRTxX":
        sub = {"c": "%a %b %e %H:%M:%S %Y", "D": "%m/%d/%y", "F": "%Y-%m-%d", "r": "%I:%M:%S %p", "R": "%H:%M",
               "T": "%H:%M:%S", "x": "%m/%d/%y", "X": "%H:%M:%S"}[c]
        return _text(_strftime(sub, tm), width, pad, upcase)
    if c == "n":
        return _text("\n", width, pad)
    if c == "t":
        return _text("\t", width, pad)
    if c == "Z":
        zone = tm["zone"]
        if zone is None:
            # (a tuple with no zone: glibc's tzname, as the last local time
            # left it)
            isdst = tm["isdst"]
            if isdst >= 0 and _bad is not None:
                _refuse()
            if isdst >= 0 and _names is None:
                raise NotImplementedError("time.strftime(): %Z of a time tuple with no zone gives glibc's tzname as "
                                          "the last local time left it, and a failed mktime() left it as it is not "
                                          "known here; a localtime() or a successful mktime() sets it again")
            zone = "" if isdst < 0 else _names[isdst]
        return _text(zone, width, pad, upcase, zone=True)
    if c == "z":
        if tm["isdst"] < 0:
            return ""  # (nothing at all, whatever the width)
        # (glibc reads tm_gmtoff into a C int here: 2**32 is +0000)
        diff = _cwrap(tm["gmtoff"])
        sign = "-" if diff < 0 else "+"
        diff = abs(diff) // 60
        hhmm = str(diff // 60 * 100 + diff % 60)
        # (glibc 2.39's: hhmm padded to the larger of 4 and the width, the
        # sign before it, then width - 1 more of the fill before that)
        if pad == "_":
            hhmm = _fill(hhmm, max(4, width), " ")
        elif pad == "-":
            hhmm = _fill(hhmm, width, " ")
        elif pad != "-":
            hhmm = hhmm.zfill(max(4, width))
        return ("0" if pad == "0" else " ") * max(0, width - 1) + sign + hhmm
    numbers = {
        "C": lambda: (year // 100, 1), "d": lambda: (tm["mday"], 2), "e": lambda: (tm["mday"], 2),
        "H": lambda: (tm["hour"], 2), "I": lambda: (hour12, 2), "k": lambda: (tm["hour"], 2), "l": lambda: (hour12, 2),
        "j": lambda: (tm["yday"] + 1, 3), "M": lambda: (tm["min"], 2), "m": lambda: (tm["mon"] + 1, 2),
        "S": lambda: (tm["sec"], 2), "s": lambda: (_mktime(dict(tm)), 1), "u": lambda: ((tm["wday"] - 1) % 7 + 1, 1),
        "U": lambda: ((tm["yday"] - tm["wday"] + 7) // 7, 2), "W": lambda: ((tm["yday"] - (tm["wday"] - 1 + 7) % 7 + 7) // 7, 2),
        "w": lambda: (tm["wday"], 1), "y": lambda: (year % 100, 2), "Y": lambda: (year, 1),
        "G": lambda: (_iso(tm)[0], 1), "g": lambda: (_iso(tm)[0] % 100, 2), "V": lambda: (_iso(tm)[1], 2),
    }
    f = numbers.get(c)
    if f is None:
        return None
    value, digits = f()
    return _number(value, digits, pad, width, space=c in _SPACE_NUMBERS)


def strftime(format, time_tuple=None, /):
    """strftime(format[, tuple]) -> string

Convert a time tuple to a string according to a format specification.
See the library reference manual for formatting codes. When the time tuple
is not present, current time as returned by localtime() is used.

Commonly used format codes:

%Y  Year with century as a decimal number.
%m  Month as a decimal number [01,12].
%d  Day of the month as a decimal number [01,31].
%H  Hour (24-hour clock) as a decimal number [00,23].
%M  Minute as a decimal number [00,59].
%S  Second as a decimal number [00,61].
%z  Time zone offset from UTC.
%a  Locale's abbreviated weekday name.
%A  Locale's full weekday name.
%b  Locale's abbreviated month name.
%B  Locale's full month name.
%c  Locale's appropriate date and time representation.
%I  Hour (12-hour clock) as a decimal number [01,12].
%p  Locale's equivalent of either AM or PM.

Other codes may be available on your platform.  See documentation for
the C library strftime function.
"""
    if not issubclass(type(format), str):
        raise TypeError("strftime() argument 1 must be str, not %s" % ("None" if format is None else type(format).__name__))
    format = str.__str__(format)
    if time_tuple is None:
        tm = _local_tm(None)
    else:
        tm = _tmarg(time_tuple, "strftime")
        _checktm(tm)
    tm["isdst"] = max(-1, min(1, tm["isdst"]))
    return _strftime(format, tm)


# ------------------------------------------------------------------ the rest

def sleep(seconds, /):
    """sleep(seconds)

Delay execution for a given number of seconds.  The argument may be
a floating-point number for subsecond precision."""
    # (as CPython 3.14.8's _PyTime_FromSecondsObject: the seconds as int64
    # nanoseconds, checked before anything waits, then the sign: the hardening review's
    # HARD-DCB-1, a huge request never reaches the host's wait)
    if issubclass(type(seconds), float):
        seconds = float.__float__(seconds)
        if seconds != seconds:
            raise ValueError("Invalid value NaN (not a number)")
        if not (-9.223372036854775808e18 <= seconds * 1e9 <= 9.223372036854775807e18):
            raise OverflowError("timestamp out of range for C PyTime_t")
    else:
        try:
            seconds = _int_value(seconds)
        except TypeError:
            t = type(seconds)
            name = t.__qualname__ if t.__module__ == "builtins" else "%s.%s" % (t.__module__, t.__qualname__)
            raise TypeError("'%s' object cannot be interpreted as an integer or float" % name) from None
        if not -2**63 <= seconds * 10**9 <= 2**63 - 1:
            raise OverflowError("timestamp out of range for C PyTime_t")
    if seconds < 0:
        raise ValueError("sleep length must be non-negative")
    if seconds > 0:
        # (what was printed before it shows while it waits, as in a Jupyter notebook)
        import sys
        for stream in (sys.stdout, sys.stderr):
            try:
                stream.flush()
            except Exception:
                pass
    _time.sleep(seconds)


def tzset():
    """tzset()

Initialize, or reinitialize, the local timezone to the value stored in
os.environ['TZ']. The TZ environment variable should be specified in
standard Unix timezone format as documented in the tzset man page
(eg. 'US/Eastern', 'Europe/Amsterdam'). Unknown timezones will silently
fall back to UTC. If the TZ environment variable is not set, the local
timezone is set to the systems best guess of wallclock time.
Changing the TZ environment variable without calling tzset *may* change
the local timezone used by methods such as localtime, but this behaviour
should not be relied on."""
    # (the zone read again, as at import, from os.environ's TZ and TZDIR (the
    # environment glibc's tzset reads, as CPython's os.environ sets it), where
    # TZ is not the one last read; a zone refused at import is refused the
    # same way. Then timezone, altzone, daylight and tzname again, as
    # CPython's tzset does, in time's dict too)
    global _zone, _bad, _names, _tz_last
    import os
    import sys
    tz = os.environ.get("TZ")
    key = _tz_key(tz if isinstance(tz, str) else None)
    if key is None or key != _tz_last:
        _zone, _bad = _host_zone(os.environ)
        _tz_last = key
    _names = ["UTC", "UTC"]
    _set_timezone()
    t = sys.modules.get("time")
    if t is not None:
        g = globals()
        for k in _ZONE_NAMES:
            if k in g:
                setattr(t, k, g[k])
            else:
                try:
                    delattr(t, k)
                except AttributeError:
                    pass


def strptime(string, format="%a %b %d %H:%M:%S %Y", /):
    """strptime(string, format) -> struct_time

Parse a string to a time tuple according to a format specification.
See the library reference manual for formatting codes (same as
strftime()).

Commonly used format codes:

%Y  Year with century as a decimal number.
%m  Month as a decimal number [01,12].
%d  Day of the month as a decimal number [01,31].
%H  Hour (24-hour clock) as a decimal number [00,23].
%M  Minute as a decimal number [00,59].
%S  Second as a decimal number [00,61].
%z  Time zone offset from UTC.
%a  Locale's abbreviated weekday name.
%A  Locale's full weekday name.
%b  Locale's abbreviated month name.
%B  Locale's full month name.
%c  Locale's appropriate date and time representation.
%I  Hour (12-hour clock) as a decimal number [01,12].
%p  Locale's equivalent of either AM or PM.

Other codes may be available on your platform.  See documentation for
the C library strftime function.
"""
    import _strptime
    return _strptime._strptime_time(string, format)


# (timezone, altzone, daylight and tzname as CPython's init_timezone computes
# them: localtime() of about now rounded down to a 365.25-day "year", and of
# half a year later, their offsets swapped for the southern hemisphere, the
# names cut to 9 characters)
def _init_timezone(now):
    YEAR = (365 * 24 + 6) * 3600
    t = (now // YEAR) * YEAR
    _, _, janname, janoff = _local(t)
    _, _, julname, juloff = _local(t + YEAR // 2)
    jan, jul = -janoff, -juloff
    janname, julname = janname[:9], julname[:9]
    if jan < jul:
        return jul, jan, int(jan != jul), (julname, janname)
    return jan, jul, int(jan != jul), (janname, julname)


_ZONE_NAMES = ("timezone", "altzone", "daylight", "tzname")


def _set_timezone():
    # (a zone whose local time now is refused (a TZ rule not matched here
    # past its reading) is refused whole, as one refused when read)
    global _bad
    g = globals()
    if _bad is None:
        try:
            values = _init_timezone(int(time()))
        except NotImplementedError as e:
            _bad = str(e)
    if _bad is None:
        for k, v in zip(_ZONE_NAMES, values):
            g[k] = v
    else:
        for k in _ZONE_NAMES:
            g.pop(k, None)


_set_timezone()


def __getattr__(name):
    # (where the host's zone is refused: timezone, altzone, daylight and
    # tzname are not in the module's dict, and refuse, naming it)
    if _bad is not None and name in _ZONE_NAMES:
        _refuse()
    raise AttributeError("module 'time' has no attribute '%s'" % name)


# (the builtin module time is made from this one's public names: they say
# they are time's, as CPython's do)
for _v in list(globals().values()):
    if (callable(_v) or isinstance(_v, type)) and getattr(_v, "__module__", None) == __name__:
        try:
            _v.__module__ = "time"
        except (AttributeError, TypeError):
            pass
del _v
