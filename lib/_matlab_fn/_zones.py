"""Time zones of MATLAB's datetime (lib/_matlab_datetime.py): the IANA zones, from the host's zone files or, in a browser,
the pinned tzdata, read by lib/_tzrules.py; and fixed offsets.

A zoned datetime holds the instant (milliseconds since 1970 in UTC), and its clock time is computed. A clock time is turned
into an instant by the two rules of datetime's page: one that daylight saving skips moves on by the hour skipped, and of one
that occurs twice the second is meant. Both are the later of the instants that the offsets before and after the change
give, so one table of clock times, each change's instant plus its new offset, finds them (derived here)."""

import re as _re

import numpy as np

import _matlab as _m
from _matlab import _err

_LEAP400 = 146097 * 86400  # seconds in 400 Gregorian years: a zone's yearly rule repeats after them
_FOLDERS = ("/usr/share/zoneinfo", "/usr/lib/zoneinfo", "/usr/share/lib/zoneinfo", "/etc/zoneinfo")
_SHORT = {"EST": -18000, "EDT": -14400, "CST": -21600, "CDT": -18000, "MST": -25200, "MDT": -21600, "PST": -28800,
          "PDT": -25200, "AKST": -32400, "AKDT": -28800, "HST": -36000}


class Zone:
    """a zone's changes: from[k] (seconds; the first -inf) on, offset[k], isdst[k], abbr[k]"""

    def __init__(self, name, spans, rule=None):
        self.name, self.spans, self.rule = name, spans, rule
        self.until = None  # (the year up to which the rule's changes are in spans)
        self.first = None
        if rule is not None and rule.dst is not None:
            import _tzrules
            self.first = self.until = _tzrules._year_of(int(spans[-1][0]) // 86400) if len(spans) > 1 else 1970
        self._table()

    def _table(self):
        self.at = np.array([s[0] for s in self.spans], dtype=np.float64)
        self.off = np.array([s[1] for s in self.spans], dtype=np.float64)
        self.wall_at = np.maximum.accumulate(self.at + self.off)

    def _fold(self, sec):
        """seconds as this zone's table has them: the yearly rule extended to the last one, or, more than 400 years on,
        the same time of a year with the same calendar"""
        if self.rule is None or self.rule.dst is None or not sec.size:
            return sec
        import _tzrules
        top = (_tzrules._days(self.first + 402, 1, 1)) * 86400
        # (a day more than the values: a clock time is looked up by other seconds than its instant)
        sec = np.where(sec >= top, sec - np.ceil((sec - top + 1) / _LEAP400) * _LEAP400, sec)
        need = _tzrules._year_of(int(sec.max()) // 86400 + 2)
        if need >= self.until:
            last = self.spans[-1][0]
            new = []
            for y in range(self.until, need + 1):
                s, e = self.rule.changes(y)
                new += [(s, self.rule.dst_off, 1, self.rule.dst), (e, self.rule.std_off, 0, self.rule.std)]
            self.spans += sorted(x for x in new if x[0] > last)
            self.until = need + 1
            self._table()
        return sec

    def span(self, ms):
        """the index of each finite instant's span"""
        sec = self._fold(ms / 1000.0)
        return np.maximum(np.searchsorted(self.at, sec, side="right") - 1, 0)

    def offset(self, ms):
        """seconds east of UTC at finite instants"""
        k = self.span(ms)  # (first: it may extend the table)
        return self.off[k]

    def wall_span(self, wall):
        """(the span whose offset turns each finite clock time into its instant, whether the time occurs twice)"""
        sec = self._fold(wall / 1000.0)
        k = np.maximum(np.searchsorted(self.wall_at, sec, side="right") - 1, 0)
        prev = np.maximum(k - 1, 0)
        with np.errstate(invalid="ignore"):
            twice = (k > 0) & (sec < self.at[k] + self.off[prev])
        return k, twice

    def saving(self, k):
        """span k's daylight saving in seconds; refused where the zone data and MATLAB may differ on it"""
        def standard(step):
            j = k + step
            while 0 <= j < len(self.spans) and self.spans[j][2]:
                j += step
            return self.spans[j][1] if 0 <= j < len(self.spans) else None
        _, off, dst, _ = self.spans[k]
        if not dst:
            for j in (k - 1, k + 1):
                if 0 <= j < len(self.spans) and self.spans[j][2] and self.spans[j][1] < off:
                    raise self._unsure()
            return 0
        # (the offset less standard time's, before and after; where that changed meanwhile, the usual hour if it is one)
        found = {off - s for s in (standard(-1), standard(1)) if s is not None}
        if len(found) > 1 and 3600 in found:
            found = {3600}
        if len(found) != 1 or min(found) <= 0:
            raise self._unsure()
        return found.pop()

    def _unsure(self):
        return _err("Sagebrush can't tell the daylight saving time of the time zone '%s' at one of these times: the time zone "
                    "database describes it as time taken off in winter, or not at all." % self.name)


_ZONES = {}


class Standard:
    """a time standard without leap seconds in a datetime's place for its zone: the elements are its own clock's times"""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


STANDARDS = {name: Standard(name) for name in ("TAI", "TT")}


def standard(tz):
    """whether a datetime's tz is a time standard, not a zone's name or None"""
    return type(tz) is Standard


def _node():
    import _time
    return _time._zone()[2]


def _file(name):
    """a zone file's bytes, or None"""
    import _time
    import _tzrules
    try:
        return _time._pinned(name)
    except OSError as e:
        if not _node():
            raise _err("The time zone '%s' can't be read here: %s." % (name, e))
    seen = False
    for d in _FOLDERS:
        try:
            data = _time._tzfile(d + "/" + name, _tzrules.MAX_FILE + 1)
        except (FileNotFoundError, NotADirectoryError, IsADirectoryError):
            continue
        except (OSError, NotImplementedError) as e:
            raise _err("The time zone '%s' can't be read here: %s." % (name, e))
        if bytes(data[:4]) == b"TZif":
            return data
        seen = True
    if not seen and not _any_folder():
        raise _err("The time zone '%s' can't be read: this computer has no zone files in %s." % (name, _FOLDERS[0]))
    return None


def _any_folder():
    import os
    return any(os.path.isdir(d) for d in _FOLDERS)


def zone(name):
    """the Zone of a TimeZone property"""
    z = _ZONES.get(name)
    if z is not None:
        return z
    inf = float("-inf")
    m = _re.fullmatch(r"([+-])(\d\d):(\d\d)", name)
    if m:
        off = (int(m.group(2)) * 60 + int(m.group(3))) * 60
        if int(m.group(2)) > 23 or int(m.group(3)) > 59:
            raise _err("The time zone offset '%s' is out of range: give it as +HH:mm or -HH:mm, less than a day." % name)
        z = Zone(name, [(inf, -off if m.group(1) == "-" else off, 0, None)])
    elif name == "UTC":
        z = Zone(name, [(inf, 0, 0, "UTC")])
    elif name == "UTCLeapSeconds":
        raise _err("The time zone 'UTCLeapSeconds' is not supported in Sagebrush yet: use 'UTC', without leap seconds.")
    else:
        data = None
        if _re.fullmatch(r"[A-Za-z0-9_+-]+(/[A-Za-z0-9_+-]+)*", name) and name.split("/")[0] not in (
                "posix", "right", "posixrules", "localtime", "Factory"):
            data = _file(name)
        if data is None:
            raise _err("Unknown time zone '%s': give 'UTC', 'local', an offset such as '+05:30', or a region of the IANA "
                       "database such as 'Europe/Paris'." % name)
        import _tzrules
        try:
            t = _tzrules.parse_tzif(data)
        except _tzrules.ZoneUnsupported as e:
            raise _err("The time zone '%s' can't be read: %s." % (name, e))
        spans = [(inf,) + tuple(t._before_first())] + [(at,) + tuple(t.types[i]) for at, i in zip(t.times, t.index)]
        z = Zone(name, spans, t.rule)
    _ZONES[name] = z
    return z


def _local():
    """the name of this computer's zone"""
    import _time
    tz, _, node, intl = _time._zone()
    if not node:
        return intl or "UTC"
    if tz is not None:
        tz = tz[1:] if tz.startswith(":") else tz
        return tz or "UTC"
    try:
        # (its name, if it is the zone that this computer's clock is in)
        name = bytes(_time._tzfile("/etc/timezone", 256)).decode("ascii").strip()
        import _tzrules
        if name and _file(name) == _time._tzfile("/etc/localtime", _tzrules.MAX_FILE + 1):
            return name
    except (OSError, NotImplementedError, UnicodeDecodeError, _m.MatlabError):
        pass
    raise _err("The name of this computer's time zone can't be found: give it instead of 'local'.")


def named(v):
    """a 'TimeZone' argument as the property holds it: None for no zone; the zone is read, so an unknown one is refused"""
    if getattr(v, "mclass", None) == "duration":
        ms = float(v.a[0]) if len(v.a) == 1 else float("nan")
        if not abs(ms) < 86400000 or ms % 60000:
            raise _err("A time zone given as a duration must be one whole number of minutes, less than a day.")
        mins = int(abs(ms) // 60000)
        name = "%s%02d:%02d" % ("-" if ms < 0 else "+", mins // 60, mins % 60)
    elif not _m._istext(v) or _m._text(v) is None:
        raise _err("The time zone must be a character vector or a string scalar.")
    else:
        name = _m._text(v)
    if name == "":
        return None
    if name == "local":
        name = _local()
    zone(name)
    return name


def _finite(a, f, out):
    ok = np.isfinite(a)
    if ok.any():
        out[ok] = f(a[ok])
    return out


def wall(a, tz):
    """the clock times, as milliseconds, of instants a in a zone (tz None or a time standard: a itself)"""
    if tz is None or standard(tz):
        return a
    z = zone(tz)
    return _finite(a, lambda x: x + z.offset(x) * 1000.0, a.copy())


def instant(w, tz, once=False):
    """the instants of clock times w in a zone (tz None or a time standard: w itself); with once, a time that occurs twice is refused"""
    if tz is None or standard(tz):
        return w
    z = zone(tz)

    def f(x):
        k, twice = z.wall_span(x)
        if once and twice.any():
            raise _err("Midnight occurs twice on one of these days in the time zone '%s': where such a day starts is not "
                       "documented, and Sagebrush does not guess it." % tz)
        return x - z.off[k] * 1000.0
    return _finite(w, f, w.copy())


def offsets(a, tz):
    """seconds east of UTC at instants a; NaN where one isn't finite"""
    if standard(tz):
        return np.where(np.isfinite(a), 0.0, np.nan)
    z = zone(tz)
    return _finite(a, lambda x: z.offset(x), np.full(len(a), np.nan))


def savings(a, tz):
    """seconds of daylight saving at instants a; NaN where one isn't finite"""
    z = zone(tz)

    def f(x):
        k = z.span(x)
        each = {int(j): z.saving(int(j)) for j in np.unique(k)}
        return np.array([each[j] for j in k.tolist()], dtype=np.float64)
    return _finite(a, f, np.full(len(a), np.nan))


def letters(a, tz):
    """for the display of finite instants a: (seconds east of UTC, abbreviation) of each"""
    if standard(tz):
        raise _err("The format letters for a time zone are not supported in Sagebrush for datetimes in the time standard %s: B shows "
                   "the standard." % tz.name)
    z = zone(tz)
    ks = z.span(a).tolist()
    return [(int(z.spans[k][1]), z.spans[k][3], tz) for k in ks]


def _basic(off, colon, seconds):
    s = abs(off)
    parts = ["%02d" % (s // 3600), "%02d" % (s // 60 % 60)] + (["%02d" % (s % 60)] if seconds and s % 60 else [])
    return ("-" if off < 0 else "+") + (":" if colon else "").join(parts)


def render(c, n, off, abbr, tz):
    """a zone's letters (c, n times) in a display format, as the table of offset identifiers on datetime's page has them"""
    if c in "xX" and n <= 5 or c == "Z" and n in (1, 5):
        if off == 0 and (c == "X" or n == 5 and c == "Z"):
            return "Z"
        if c == "Z":
            return _basic(off, n == 5, True)
        if n == 1:
            t = _basic(off, False, False)
            return t[:3] if t[3:] == "00" else t
        return _basic(off, n in (3, 5), n > 3)
    if c == "Z" and n == 4 and off % 60 == 0 and off:
        return "UTC" + _basic(off, True, False)
    if c == "z" and n == 1:
        if abbr is None and off % 3600 == 0:
            # (a fixed offset has no name: the short form)
            return "UTC%+d" % (off // 3600) if off else "UTC"
        if tz == "UTC":
            return "UTC"
        # (the names are those of the locale, US English: the zones of the United States and their neighbours. The database's
        # other abbreviations, JST or CET, are not names in it)
        if _SHORT.get(abbr) == off and (tz.startswith(("America/", "US/", "Canada/")) and tz != "America/Havana"
                                        or tz == "Pacific/Honolulu"):
            return abbr
        raise _err("The abbreviated name of the time zone '%s' (the format letter z) is not known in Sagebrush: show its "
                   "offset, with Z or xxx." % tz)
    raise _err("The format letters '%s' for the time zone '%s' are not supported in Sagebrush: use z, Z, ZZZZZ, or one to five "
               "x or X." % (c * n, tz))


def pattern(c, n):
    """the regular expression that reads an offset written with these letters, or None"""
    if c == "Z" and n == 1 or c in "xX" and n in (2, 4):
        r = r"[+-]\d{4}"
    elif c == "Z" and n == 5 or c in "xX" and n in (3, 5):
        r = r"[+-]\d\d:\d\d"
    elif c in "xX" and n == 1:
        r = r"[+-]\d\d(?:\d\d)?"
    else:
        return None
    return r + "|Z" if c == "X" or n == 5 and c == "Z" else r


def read(text):
    """an offset's milliseconds, or None when it is out of range"""
    if text in ("Z", "z"):
        return 0.0
    d = text[1:].replace(":", "")
    h, mi = int(d[:2]), int(d[2:] or 0)
    if h > 23 or mi > 59:
        return None
    return (-1.0 if text[0] == "-" else 1.0) * (h * 60 + mi) * 60000.0
