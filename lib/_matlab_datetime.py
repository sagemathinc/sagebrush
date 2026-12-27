"""MATLAB's datetime, duration and calendarDuration (design/matlab-datetime.md), from MathWorks' documentation and
black-box behaviour: construction from numbers and text, display, arithmetic and comparisons, date numbers, and time zones
(lib/_matlab_fn/_zones.py).

Each class is a value object (_m.ValueObj): its whole array is one object, as in MATLAB, holding `a`, a float64 array
of its elements in column-major order, and `shape`. A datetime's element is milliseconds since 1970-01-01 00:00:00 on
the proleptic Gregorian calendar (no leap seconds; NaN is NaT), of its clock time, or in UTC when it has a time zone
(tz, a zone's name, or a time standard, whose own clock it then is); a duration's, milliseconds; a calendarDuration's, a row
of months, days and milliseconds."""

import math as _math
import time as _time

import numpy as np

import _matlab as _m
import _matlab_fn._zones as _zones
from _matlab import _err, Char, Str, StrArr, Cell, _bi

_MS_DAY = 86400000.0
_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
           "November", "December"]
_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
# (the full names that MMMM and eeee read in the locales datetime's page lists, beside English: each language's ordinary
# words, compared with Unicode's CLDR 48 as a program prints them; Sunday first. Chinese months are written in two ways,
# and the page doesn't say which is read: None)
_LOCALES = {
    "de_DE": ("Januar Februar März April Mai Juni Juli August September Oktober November Dezember",
              "Sonntag Montag Dienstag Mittwoch Donnerstag Freitag Samstag"),
    "es_ES": ("enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre",
              "domingo lunes martes miércoles jueves viernes sábado"),
    "fr_FR": ("janvier février mars avril mai juin juillet août septembre octobre novembre décembre",
              "dimanche lundi mardi mercredi jeudi vendredi samedi"),
    "it_IT": ("gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre",
              "domenica lunedì martedì mercoledì giovedì venerdì sabato"),
    "ja_JP": ("1月 2月 3月 4月 5月 6月 7月 8月 9月 10月 11月 12月", "日曜日 月曜日 火曜日 水曜日 木曜日 金曜日 土曜日"),
    "ko_KR": ("1월 2월 3월 4월 5월 6월 7월 8월 9월 10월 11월 12월", "일요일 월요일 화요일 수요일 목요일 금요일 토요일"),
    "nl_NL": ("januari februari maart april mei juni juli augustus september oktober november december",
              "zondag maandag dinsdag woensdag donderdag vrijdag zaterdag"),
    "zh_CN": (None, "星期日 星期一 星期二 星期三 星期四 星期五 星期六"),
}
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


def _day_of(ms):
    """the whole days before finite milliseconds: a time just before midnight stays in its day, though its quotient by a
    day may round up"""
    d = np.floor(ms / _MS_DAY)
    return d - (ms - d * _MS_DAY < 0)


def _wall(t):
    """a datetime array's clock times, in its own zone, as milliseconds: its elements where it has no zone"""
    return _zones.wall(t.a, t.tz)


def _alike(a, b):
    """refuses two datetime arrays in different time standards, or of which one has a time zone and the other has none"""
    if a.tz is not b.tz and (_zones.standard(a.tz) or _zones.standard(b.tz)):
        # (their pages don't say what they give together)
        raise _err("Comparing or combining datetimes with different time standards (%s) is not supported in Sagebrush%s." % (
            ", ".join(sorted((a.std, b.std))), ": set their TimeStandard to the same one first"
            if _zones.standard(a.tz) and _zones.standard(b.tz) else ""))
    if (a.tz is None) != (b.tz is None):
        raise _err("Cannot combine or compare a datetime array that has a time zone with one that has none: set the "
                   "TimeZone of one of them.", "MATLAB:datetime:IncompatibleTZ")


def _own_clock(t, what):
    """refuses datetimes in TAI or TT where only UTC, or clock times without a standard, will do"""
    if _zones.standard(t.tz):
        raise _err("%s datetimes in the time standard %s is not supported in Sagebrush." % (what, t.std))


def _fields(ms):
    """(year, month, day, hour, minute, seconds with fraction, day of week 1-7 Sunday first, day of year) of finite
    milliseconds (arrays)"""
    days = _day_of(ms)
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


def _render(fmt, y, mo, d, h, mi, s, dow, doy, zone=None, std="none"):
    """one datetime's text in format fmt (its fields, Python numbers, and its time standard)"""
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
            # (the Gregorian year: negative before the common era and never 0, where u counts 1 BCE as year 0)
            g = y - 1 if y <= 0 else y
            if n == 2:
                out.append("%02d" % (abs(g) % 100))
            else:
                out.append(("-" if g < 0 else "") + str(abs(g)).zfill(n))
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
        elif c == "B":
            out.append(std)
        elif c in "zZxXOVvG":
            # (an unzoned datetime has no time zone or offset: the zone letters show nothing)
            if c == "G":
                out.append("CE" if y > 0 else "BCE")
            elif zone is not None:
                out.append(_zones.render(c, n, *zone))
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
        f = _fields(_wall(t)[ok])
        cols = [x.tolist() for x in f]
        if t.tz is not None and any(c is not None and c in "zZxXOVv" for c, _ in _tokens(fmt)):
            cols.append(_zones.letters(a[ok], t.tz))
    k = 0
    for good, x in zip(ok.tolist(), a.tolist()):
        if good:
            out.append(_render(fmt, *(c[k] for c in cols), std=t.std))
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


def _parse(fmt, text, tz=None):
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
            # (written with its sign: y before the common era, u before year 0; past four digits all are read where
            # no other field follows)
            pat.append("(-?\\d{4%s})" % ("," if idx + 1 == len(toks) or toks[idx + 1][0] is None else ""))
            groups.append(("y", -n if c == "y" else n))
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
        today = _wall(_now(0.0, None, True, tz))[0]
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
                y = v + 1 if n < 0 and v < 0 else v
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


# (the formats text is read in when none is given: unambiguous ones, a fraction of seconds allowed after ss; datetime's page
# lists none, and 03/04/2020 could be two dates)
_AUTO_FORMATS = ("uuuu-MM-dd HH:mm:ss", "uuuu-MM-dd HH:mm", "uuuu-MM-dd", "uuuu-MM-dd'T'HH:mm:ss", "uuuu-MM-dd'T'HH:mm",
                 "dd-MMM-uuuu HH:mm:ss", "dd-MMM-uuuu HH:mm", "dd-MMM-uuuu", "uuuu/MM/dd HH:mm:ss", "uuuu/MM/dd HH:mm",
                 "uuuu/MM/dd")


def _slash_formats(texts):
    """the formats of dates such as 12/25/2024, if their numbers show the order: one past 12 is a day, and all the texts
    are in one order; () when the month and the day could be exchanged"""
    import re as _re
    m = [_re.fullmatch(r"(\d{1,2})/(\d{1,2})/\d{4}(\s.*)?", t.strip()) for t in texts]
    if not m or None in m:
        return ()
    first, second = (any(int(x.group(k)) > 12 for x in m) for k in (1, 2))
    if first == second:
        return ()
    day = "dd/MM/uuuu" if first else "MM/dd/uuuu"
    return tuple(day + t for t in ("", " HH:mm:ss", " HH:mm", " hh:mm:ss a", " hh:mm a"))


def _input_pattern(fmt, fraction, tz=None, locale=None):
    """the regular expression that reads text in an input format, and the field of each of its groups; an offset in it is
    read when the result has a zone; locale: one of _LOCALES, None for English"""
    import re as _re
    toks, pat, groups = _tokens(fmt), [], []
    for k, (c, n) in enumerate(toks):
        end = k + 1 == len(toks) or toks[k + 1][0] is None
        if c is None:
            pat.append("".join("\\s+" if x.isspace() else _re.escape(x) for x in n))
            continue
        if locale and (c in "MeE" and n >= 3 or c == "a"):
            # (the page lists no locale's abbreviations or words for AM and PM, and CLDR's have changed over the years)
            names = _LOCALES[locale][c != "M"] if n == 4 and c != "a" else None
            if names is None:
                raise _err("Reading text with '%s' in the locale '%s' is not supported in Sagebrush: only full names of "
                           "months (MMMM, not in Chinese) and days (eeee) are." % (c * n, locale))
            f, r = "Mname" if c == "M" else "", names.replace(" ", "|")
        elif c in "yu":
            f, r = ("yy", "\\d{2}") if c == "y" and n == 2 else \
                ("y1" if c == "y" and n == 1 else "y", "-?" + ("\\d{%d,}" if end else "\\d{%d}") % n)
        elif c in "MdHhms" and n <= 2:
            # (one digit is enough where something else than a field follows)
            f, r = c, "\\d{1,2}" if end else "\\d{2}"
        elif c == "M" and n in (3, 4):
            f, r = "Mname", "|".join(x if n == 4 else x[:3] for x in _MONTHS)
        elif c in "eE" and n in (3, 4):
            f, r = "", "|".join(x if n == 4 else x[:3] for x in _DAYS)
        elif c == "D" and n <= 3:
            f, r = "D", "\\d{1,3}" if end else "\\d{%d}" % n
        elif c == "S":
            f, r = "S", "\\d{%d}" % n
        elif c == "a":
            f, r = "a", "AM|PM"
        elif c in "zZxXVvO":
            f, r = "offset", _zones.pattern(c, n)
            if r is None:
                raise _err("Reading a time zone with '%s' in the input format '%s' is not supported in Sagebrush: use Z, ZZZZZ, "
                           "or one to five x or X." % (c * n, fmt))
            if tz is None:
                raise _err("The input format '%s' has a time zone offset: give the 'TimeZone' of the datetimes too." % fmt)
        else:
            raise _err("Reading text with '%s' in the input format '%s' is not supported in Sagebrush." % (c * n, fmt))
        if f and f in groups:
            raise _err("The input format '%s' has a field more than once." % fmt)
        groups.append(f)
        pat.append("(%s)" % r)
        if fraction and c == "s":
            groups.append("S")
            pat.append("(?:\\.(\\d{1,9}))?")
    if any(c in ("e", "E") for c, _ in toks) and not {"y", "yy", "y1", "M", "Mname", "d", "D"} & set(groups):
        # (a weekday names no date: read, 'Monday' would be today)
        raise _err("The input format '%s' has a day of the week but no date." % fmt)
    if "offset" in groups and not {"H", "h"} & set(groups):
        raise _err("The input format '%s' has a time zone offset but no hour." % fmt)
    if "D" in groups and {"M", "Mname", "d"} & set(groups):
        raise _err("The input format '%s' has a day of the year (D) with a month or a day." % fmt)
    if "h" in groups and "a" not in groups and "H" not in groups:
        # (hh without AM or PM: MATLAB reads it as an hour before noon, and its page does not say so)
        raise _err("The input format '%s' has 12-hour hours without AM or PM (a); use HH for 24-hour ones." % fmt)
    return _re.compile("".join(pat), _re.IGNORECASE), groups


def _year_read(g, gregorian):
    """a year's text as the ISO year: y's -1 is 1 BCE, year 0"""
    return int(g) + (gregorian and int(g) < 0)


def _read_input(pattern, groups, text, pivot, today, gregorian=False, tz=None, locale=None):
    """the milliseconds (instants, with a zone) of text in an input format, or None when it is not in it or names no date"""
    from decimal import Decimal as _Decimal
    m = pattern.fullmatch(text.strip())
    if m is None:
        return None
    got = {f: g for f, g in zip(groups, m.groups()) if f and g is not None}
    if "y1" in got:
        # (y alone: two digits without a sign are a year in the hundred years from the pivot, as with yy)
        got["yy" if len(got["y1"]) == 2 and got["y1"].isdigit() else "y"] = got["y1"]
    if not {"y", "yy", "M", "Mname", "d", "D"} & set(got):
        y, mo, d = today
    else:
        y = _year_read(got["y"], gregorian) if "y" in got else pivot + (int(got["yy"]) - pivot) % 100 if "yy" in got else today[0]
        mo = int(got["M"]) if "M" in got else 1
        if "Mname" in got:
            # (whole names in another language: juin and juillet begin alike)
            mo = _LOCALES[locale][0].lower().split(" ").index(got["Mname"].lower()) + 1 if locale else \
                [x[:3].lower() for x in _MONTHS].index(got["Mname"][:3].lower()) + 1
        d = int(got.get("d", 1))
        if "D" in got:
            if abs(y) > 10 ** 9:
                return None
            first = int(_days_from_civil(np.array([y]), np.array([1]), np.array([1]))[0])
            y2, mo, d = (int(x[0]) for x in _civil_from_days(np.array([first + int(got["D"]) - 1])))
            if y2 != y:
                return None
    h, mi, sec = int(got.get("H", 0)), int(got.get("m", 0)), int(got.get("s", 0))
    if "h" in got:
        h = int(got["h"])
        if not 1 <= h <= 12:
            return None
        h = h % 12 + (12 if got["a"].lower() == "pm" else 0)
    if not (abs(y) <= 10 ** 9 and 1 <= mo <= 12 and 1 <= d <= int(_days_in_month_one(y, mo)) and h <= 23 and mi <= 59 and sec <= 59):
        return None
    # (the fraction read exactly, in milliseconds)
    frac = float(_Decimal("0." + got["S"]) * 1000) if "S" in got else 0.0
    ms = _ms_of(np.array([y]), np.array([mo]), np.array([d]), h, mi, sec, frac)
    if "offset" in got:
        off = _zones.read(got["offset"])
        return None if off is None else float(ms[0] - off)
    return float(_zones.instant(ms, tz)[0])


def _datetime_text(v, infmt, opts, fmt, keep, tz=None):
    """datetime(DateStrings): text read in the input format, or in the first of the automatic ones that reads every element;
    text without characters, 'NaT' and a missing string are NaT, as is an element not in the input format when others
    are; the display is the default one, or with keep the input's"""
    if type(v) is Char:
        texts = v.rows() if _m._numel(v) else [""]
        shape = (len(texts), 1)
    else:
        if type(v) is Cell and not all(type(e) is Char for e in v.a):
            raise _err("Input data must be a numeric or a date/time character vector or string array.")
        texts = [_m._text(e) for e in v.a] if type(v) is Cell else _m._strings_of(v)
        shape = tuple(_m._dims(v))
    today = [int(x[0]) for x in _fields(_wall(_now(0.0, None, True, tz)))[:3]]
    pivot = today[0] - 50
    if "PivotYear" in opts:
        pivot = _m._real_scalar(opts["PivotYear"], "PivotYear")
        if pivot != _math.floor(pivot) or abs(pivot) > 1e9:
            raise _err("The pivot year must be an integer.")
        pivot = int(pivot)
    locale = None
    if "Locale" in opts:
        loc = _m._text(opts["Locale"]) if _m._istext(opts["Locale"]) else ""
        if loc != "system" and not loc.startswith("en"):
            if loc not in _LOCALES:
                raise _err("Locale '%s' is not supported in Sagebrush: only 'system', English locales ('en_US') and %s." % (
                    loc, ", ".join(sorted(_LOCALES))))
            locale = loc
    known = [k for k, t in enumerate(texts) if t is not None and t.strip() and t.strip().lower() != "nat"]
    out = np.full(len(texts), np.nan)
    used, reads = infmt, []
    formats = (infmt,) if infmt is not None else _AUTO_FORMATS
    if infmt is None:
        formats += _slash_formats([texts[k] for k in known])
    if infmt is None and locale:
        # (the automatic formats with a month's name or AM and PM are English)
        formats = tuple(f for f in formats if "MMM" not in f and "a" not in f)
    if infmt is None and fmt is not None:
        # (a display format is tried first, datetime's page; one that cannot be read is for display only)
        try:
            _input_pattern(fmt, False, tz, locale)
            formats = (fmt,) + formats
        except _m.MatlabError:
            pass
    for k, f in enumerate(formats):
        # (the format asked for is read as it is written; the automatic ones allow a fraction, also the one equal to it)
        pattern, groups = _input_pattern(f, infmt is None and (k > 0 or f != fmt), tz, locale)
        got = [_read_input(pattern, groups, texts[j], pivot, today, any(c == "y" for c, _ in _tokens(f)), tz, locale)
               for j in known]
        used = f
        reads.append(got)
        if None not in got or infmt is not None:
            break
    if known:
        if infmt is not None and all(x is None for x in got):
            raise _err("Unable to convert '%s' to datetime using the format '%s'." % (texts[known[0]], infmt),
                       "MATLAB:datetime:ParseErr")
        if infmt is None and None in got:
            import re as _re
            # (the text to name: the first one that the format reading the most of them doesn't read)
            bad = texts[known[min(reads, key=lambda x: x.count(None)).index(None)]]
            if _re.fullmatch(r"\s*\d{1,2}/\d{1,2}/(\d{2}|\d{4})(\D.*)?", bad):
                raise _err("Could not tell the month from the day in '%s': give the format, as in 'InputFormat','MM/dd/uuuu'."
                           % bad, "MATLAB:datetime:UnrecognizedDateStringSuggestLocale")
            raise _err("Could not recognize the date/time format of '%s': give it, as in 'InputFormat','dd.MM.uuuu HH:mm'." % bad,
                       "MATLAB:datetime:UnrecognizedDateStringSuggestLocale")
        out[known] = [np.nan if x is None else x for x in got]
        if infmt is None and f != fmt and "ss" in f:
            # (the format read has as many digits of a second as the text with the most; AM or PM may follow them)
            most = max(len(texts[j].partition(".")[2].rstrip(" \tAPMapm")) for j in known)
            used = f.replace("ss", "ss" + "." * (most > 0) + "S" * most)
    timed = any(c is not None and c in "HhmsS" for c, _ in _tokens(used))
    return Datetime(out, shape, used if keep and known else fmt, not timed, tz)


def _relative_day(v, fmt, tz=None):
    """the datetime of 'now', 'today', 'tomorrow' or 'yesterday'; None for anything else"""
    word = _m._text(v).lower() if _m._istext(v) and _m._text(v) is not None else None
    if word == "now":
        return _now(0.0, fmt, False, tz)
    if word in ("today", "tomorrow", "yesterday"):
        day = _day_of(_wall(_now(0.0, fmt, True, tz))) + {"today": 0, "tomorrow": 1, "yesterday": -1}[word]
        return Datetime(_zones.instant(day * _MS_DAY, tz), (1, 1), fmt, True, tz)
    return None


def _days_in_month_one(y, m):
    ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
    return _days_from_civil(np.array([ny]), np.array([nm]), np.array([1]))[0] - _days_from_civil(
        np.array([y]), np.array([m]), np.array([1]))[0]


_TEXT_DEFAULTS = ("uuuu-MM-dd", "uuuu-MM-dd HH:mm:ss", "uuuu-MM-dd HH:mm:ss.SSS", "dd-MMM-uuuu",
                  "dd-MMM-uuuu HH:mm:ss", "dd-MMM-uuuu HH:mm:ss.SSS")


_TT_TAI = 32184.0  # (milliseconds: TT is 32.184 s ahead of TAI)


def _standard(v):
    """a TimeStandard value; UTC's own clock needs leap seconds"""
    std = _m._text(v) if _m._istext(v) else None
    if std == "UTC":
        raise _err("The time standard 'UTC' is not supported in Sagebrush yet: only 'none', 'TAI' and 'TT', and 'simplifiedUTC' "
                   "for datetimes with a time zone.")
    if std not in ("none", "simplifiedUTC", "TAI", "TT"):
        raise _err("The TimeStandard must be 'none', 'simplifiedUTC', 'UTC', 'TAI' or 'TT'.")
    return std


def _no_standard(t):
    if _zones.standard(t.tz):
        raise _err("Text compared or combined with a datetime in the time standard %s is not supported in Sagebrush: make "
                   "a datetime of it with that TimeStandard first." % t.std)


def _from_text(t, v):
    """text compared with datetime t: a datetime. All of v's texts are read in one format, t's own or the first of the
    default formats that reads every one exactly; text that no format reads raises (never a guessed true or false)"""
    _no_standard(t)
    if type(v) is Char and _m._dims(v)[0] > 1:
        raise _err("Text compared with a datetime must be a character vector, a string array or a cell array of character "
                   "vectors.")
    if type(v) is Cell:
        texts = [_m._text(x) for x in v.a]
        shape = v.shape
    elif type(v) is StrArr:
        texts = list(v.a)
        shape = v.shape
    else:
        texts = [_m._text(v)]
        shape = (1, 1)
    fmt = t.format_()
    vals = [_parse(fmt, x, t.tz) if x is not None else None for x in texts]
    if None in vals and None not in texts:
        # (not all in the value's own format, a format read exactly: MATLAB also reads the default text formats, ISO
        # 'yyyy-MM-dd' among them ('2014-05-10' in a comparison). An own format with the day before the month in the
        # ISO layout would make that a guess, so there the ISO formats don't stand in for it)
        swapped = "yyyy-dd-MM" in fmt.replace("uuuu", "yyyy")
        for f in _TEXT_DEFAULTS:
            if not (swapped and f.startswith("uuuu")):
                got = [_parse(f, x) for x in texts]
                if None not in got:
                    vals = got
                    break
    if None in vals:
        raise _err("Unable to read the text '%s' as a datetime in the format '%s'." % (texts[vals.index(None)], fmt),
                   "MATLAB:datetime:ParseErr")
    # (the text's clock times are in t's zone)
    return Datetime(_zones.instant(np.array(vals), t.tz), shape, t.fmt, t.dateonly, t.tz)


def _dur_from_text(d, v, reading=False):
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
            vals.append(_dur_from_text(d, Char(x), reading).a[0])
        return Duration(np.array(vals), v.shape)
    if not _m._istext(v):
        return None
    text = _m._text(v).strip()
    fmt = d.format_()
    if fmt in _UNITS:
        n = text.split(".")[0].count(":") + 1
        layout = {3: ["hh", "mm", "ss"], 4: ["dd", "hh", "mm", "ss"]}.get(n)
        if layout is None:
            if reading:
                raise _err("The text '%s' is not read as a duration: give it as hh:mm:ss or dd:hh:mm:ss, or give its "
                           "'InputFormat'." % text, "MATLAB:duration:ParseErr")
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

def _trimmed(shape):
    """a size without ones past the second dimension at its end (one page of a 3-D array is a matrix)"""
    shape = tuple(shape)
    while len(shape) > 2 and shape[-1] == 1:
        shape = shape[:-1]
    return shape


class Datetime(_m.ValueObj):
    """a datetime array: a holds clock times, or, with a time zone tz (its name; None: no zone), instants in UTC,
    or, with tz a _zones.Standard, that standard's own clock"""
    __slots__ = ("a", "shape", "fmt", "dateonly", "tz")
    mclass = "datetime"
    fill = float("nan")

    def __init__(self, a, shape, fmt=None, dateonly=False, tz=None):
        self.a = np.asarray(a, dtype=np.float64).reshape(-1)
        self.shape = _trimmed(shape)
        self.fmt = fmt
        self.dateonly = dateonly
        self.tz = tz

    @property
    def std(self):
        """the TimeStandard: with a time zone it is simplifiedUTC, datetime's page"""
        return "none" if self.tz is None else self.tz.name if _zones.standard(self.tz) else "simplifiedUTC"

    def _like(self, items, shape):
        return Datetime(np.array(items, dtype=np.float64).reshape(-1) if len(items) else np.zeros(0), shape,
                        self.fmt, self.dateonly, self.tz)

    def copy(self):
        return Datetime(self.a.copy(), self.shape, self.fmt, self.dateonly, self.tz)

    def format_(self):
        if self.fmt is not None:
            return self.fmt
        # (the default format: a date only when every value has no time of day, else the date and time)
        if self.dateonly:
            fin = _wall(self)[np.isfinite(self.a)]
            if not np.any(np.mod(fin, _MS_DAY)):
                return DEFAULT_DATE
        return DEFAULT_FORMAT

    def convert(self, v):
        if type(v) is Datetime:
            _alike(self, v)
            return v
        if type(v) in (Char, Str, StrArr):
            _no_standard(self)
            # (date text among datetimes is read as datetime reads it: horzcat's page)
            t = _relative_day(v, self.fmt, self.tz)
            return t if t is not None else _datetime_text(v, None, {}, self.fmt, False, self.tz)
        raise _err("All inputs must be datetimes or date/time character vectors or date/time strings.",
                   "MATLAB:datetime:InvalidComparison")

    def equal(self, v, nan_equal):
        """isequal and isequaln: the same instants; text is read in the format first"""
        if type(v) in (Cell, StrArr) or _m._istext(v):
            v = _from_text(self, v)
        if type(v) is not Datetime:
            return False
        _alike(self, v)
        same = (self.a == v.a) | (np.isnan(self.a) & np.isnan(v.a)) if self.shape == v.shape and nan_equal else \
            self.shape == v.shape and self.a == v.a
        return bool(np.all(same))

    def _in_zone(self, tz):
        """these datetimes in another zone: the same instants, or the same clock times to or from no zone"""
        if _zones.standard(self.tz):
            raise _err("A datetime with the time standard %s has the TimeZone 'none'; another is not supported in "
                       "Sagebrush." % self.std)
        a = self.a if self.tz is not None and tz is not None else _zones.instant(_wall(self), tz)
        return Datetime(a.copy(), self.shape, self.fmt, self.dateonly, tz)

    def blocks(self):
        return _blocks_of(self, _texts(self))

    def elem_text(self):
        return _texts(self)[0]

    def texts(self, fmt=None):
        """the elements as text (string, char, cellstr), in fmt or the array's format; fmt is checked as the Format
        property is, and the named formats ('default', 'defaultdate', 'preserveinput') are the array's"""
        if fmt is not None:
            low = fmt.lower()
            if low == "defaultdate":
                fmt = DEFAULT_DATE
            elif low == "default":
                fmt = Datetime(self.a, self.shape, None, self.dateonly, self.tz).format_()
            elif low == "preserveinput":
                fmt = self.format_()
            else:
                _check_format(fmt)
        return _texts(self, fmt)

    def missing(self):
        return np.isnan(self.a)

    def getprop(self, name):
        if name == "Format":
            return Char(self.format_())
        if name == "TimeZone":
            return Char("none" if _zones.standard(self.tz) else self.tz or "")
        if name == "TimeStandard":
            return Char(self.std)
        k = _COMPONENTS.get(name)
        if k is None:
            raise _err("Unrecognized property '%s' for class 'datetime'." % name, "MATLAB:datetime:UnrecognizedProperty")
        out = np.full(len(self.a), np.nan)
        ok = np.isfinite(self.a)
        if ok.any():
            out[ok] = _fields(_wall(self)[ok])[k]
        return _m._box(out.reshape(_m._stored(self.shape)))

    def setprop(self, name, v):
        if name == "Format":
            return Datetime(self.a, self.shape, _format_opt({"Format": v}), self.dateonly, self.tz)
        if name == "TimeZone":
            if _zones.standard(self.tz) and _m._istext(v) and _m._text(v) == "none":
                return self
            return self._in_zone(_zones.named(v))
        if name == "TimeStandard":
            std = _standard(v)
            if std == self.std:
                return self
            if std == "simplifiedUTC":
                raise _err("Setting the TimeStandard 'simplifiedUTC' is not supported in Sagebrush for datetimes without a time "
                           "zone: set the TimeZone instead.")
            if not _zones.standard(self.tz) or std == "none":
                raise _err("Changing a datetime's TimeStandard from '%s' to '%s' is not supported in Sagebrush: %s." % (
                    self.std, std, "it needs leap seconds" if self.std == "simplifiedUTC" and std != "none" else
                    "the documentation does not say what time results"))
            # (the same instants on the other clock: TT is 32.184 s ahead of TAI, datetime's page)
            return Datetime(self.a + (_TT_TAI if std == "TT" else -_TT_TAI), self.shape, self.fmt, self.dateonly, _zones.STANDARDS[std])
        k = _COMPONENTS.get(name)
        if k is None:
            raise _err("Unrecognized property '%s' for class 'datetime'." % name, "MATLAB:datetime:UnrecognizedProperty")
        n = len(self.a)
        new = np.broadcast_to(_m._arr(v).astype(np.float64).reshape(-1), (n,)) if _m._numel(v) in (1, n) else None
        if new is None:
            raise _err("Unable to perform assignment because the left and right sides have a different number of elements.")
        old = _wall(self)
        out = old.copy()
        ok = np.isfinite(out)
        if ok.any():
            f = [np.asarray(x, dtype=np.float64) for x in _fields(out[ok])[:6]]
            f[k] = new[ok]
            out[ok] = _ms_of(*f)
        if self.tz is not None:
            # (a time left as it was keeps its instant)
            new = _zones.instant(out, self.tz)
            if k > 3 and np.any((_zones.instant(old, self.tz) != self.a)[ok & (new - self.a != out - old)]):
                raise _err("Setting the minute or second of a time in the first of two equal hours (daylight saving ends) is not "
                           "supported in Sagebrush: add a duration instead.")
            out = np.where(out == old, self.a, new)
        # (setting a time component makes the default format show the time)
        return Datetime(out, self.shape, self.fmt, self.dateonly and k < 3, self.tz)


_COMPONENTS = {"Year": 0, "Month": 1, "Day": 2, "Hour": 3, "Minute": 4, "Second": 5}


class Duration(_m.ValueObj):
    """a duration array: fmt None is hh:mm:ss; a unit format ('s', 'm', 'h', 'd', 'y') shows a number of units"""
    __slots__ = ("a", "shape", "fmt")
    mclass = "duration"
    fill = float("nan")

    def __init__(self, a, shape, fmt=None):
        self.a = np.asarray(a, dtype=np.float64).reshape(-1)
        self.shape = _trimmed(shape)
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

    def texts(self, fmt=None):
        if fmt is not None:
            _check_dur_format(fmt)
        f = fmt or self.format_()
        return [_dur_text(x, f) for x in self.a.tolist()]

    def missing(self):
        return np.isnan(self.a)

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
    if ms != ms or ms in (float("inf"), float("-inf")):
        # (a unit format names its unit after these too: seconds(NaN) is NaN sec)
        return ("NaN" if ms != ms else "-Inf" if ms < 0 else "Inf") + (" " + _UNITS[fmt][2] if fmt in _UNITS else "")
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
    """a calendarDuration array: each element a row (months, days, milliseconds); method is its ArithmeticMethod
    ("default", "endofmonth" or "endofquarter")"""
    __slots__ = ("a", "shape", "fmt", "method")
    mclass = "calendarDuration"
    fill = np.array([np.nan, np.nan, np.nan])

    def __init__(self, a, shape, fmt=None, method="default"):
        self.a = np.asarray(a, dtype=np.float64).reshape(-1, 3)
        self.shape = _trimmed(shape)
        self.fmt = fmt
        self.method = method

    def _like(self, items, shape):
        return CalDuration(np.array(items, dtype=np.float64).reshape(-1, 3) if len(items) else np.zeros((0, 3)), shape,
                           self.fmt, self.method)

    def copy(self):
        return CalDuration(self.a.copy(), self.shape, self.fmt, self.method)

    def format_(self):
        return self.fmt or "ymdt"

    def convert(self, v):
        if type(v) is CalDuration:
            _same_method(self, v)
            return v
        raise _err("Unable to concatenate a calendarDuration array with a %s array." % _m.class_(v))

    def blocks(self):
        # (a zero shows the unit the array's other values use: 0mo among months alone, else 0d)
        a = self.a
        fin = np.isfinite(a).all(axis=1)
        months_only = bool(np.any(a[fin, 0] != 0)) and not np.any(a[fin, 1:] != 0)
        zero = "0mo" if months_only else "0d"
        if self.method != "default":
            zero = self._zero()
        head, body, named = _blocks_of(self, [_cal_text(r, self.format_(), zero) for r in a.tolist()], right=True)
        if self.method != "default" and len(a):
            # (the header names the method in the place of the size, as calendarDuration's page shows for one and for more)
            head = ['  calendarDuration (ArithmeticMethod="%s")' % self.method]
        return head, body, named

    def elem_text(self):
        r = self.a[0].tolist()
        if self.method != "default":
            return _cal_text(r, self.format_(), self._zero())
        return _cal_text(r, self.format_(), "0mo" if r[0] and not r[1] and not r[2] else "0d")

    def texts(self, fmt=None):
        if fmt is not None:
            order = "yqmwdt"
            ks = [order.find(c) for c in fmt]
            if fmt and -1 not in ks and ks == sorted(set(ks)) and not all(c in fmt for c in "mdt"):
                # (the conversion pages show 'ym'; the Format property requires m, d and t: a format that leaves
                # units out, whose values would be dropped from the text, is refused until MATLAB's rule is known)
                raise _err("A calendarDuration format without m, d and t ('%s') is not supported in Sagebrush yet."
                           % fmt)
            _check_cal_format(fmt)
        f = fmt or self.format_()
        # (a zero shows the unit the array's other values use, as the display does: 0mo among months alone)
        zero = self._zero()
        return [_cal_text(r, f, zero) for r in self.a.tolist()]

    def _zero(self):
        if self.method != "default":
            # (whole months or quarters: a zero is of that unit)
            return "0q" if self.method == "endofquarter" and "q" in self.format_() else "0mo"
        a = self.a
        fin = np.isfinite(a).all(axis=1)
        return "0mo" if bool(np.any(a[fin, 0] != 0)) and not np.any(a[fin, 1:] != 0) else "0d"

    def missing(self):
        return np.isnan(self.a).any(axis=1)

    def getprop(self, name):
        if name == "Format":
            return Char(self.format_())
        if name == "ArithmeticMethod":
            return Char(self.method)
        raise _err("Unrecognized property '%s' for class 'calendarDuration'." % name)

    def setprop(self, name, v):
        if name == "Format":
            f = _format_arg(v)
            _check_cal_format(f)
            return CalDuration(self.a, self.shape, f, self.method)
        if name == "ArithmeticMethod":
            raise _err("The ArithmeticMethod property of a calendarDuration is read-only: give it when creating the array.")
        raise _err("Unrecognized property '%s' for class 'calendarDuration'." % name)


def _same_method(a, b):
    """an error unless the calendar durations a and b have one ArithmeticMethod: the pages don't say which one an array
    or a sum of two would have"""
    if a.method != b.method:
        raise _err("Combining calendar durations with different ArithmeticMethod values ('%s' and '%s') is not supported "
                   "in Sagebrush." % (a.method, b.method))


_METHOD_FORMAT = {"endofmonth": "mdt", "endofquarter": "qmdt"}


def _method_opt(opts, *known):
    """the 'ArithmeticMethod' option's value, one of known"""
    if "ArithmeticMethod" not in opts:
        return "default"
    v = opts["ArithmeticMethod"]
    m = _m._text(v).lower() if _m._istext(v) else None
    if m not in known:
        raise _err("ArithmeticMethod must be %s." % " or ".join("'%s'" % k for k in known))
    return m


def _with_method(c, method):
    """the calendar durations c with an ArithmeticMethod, which needs whole months or whole quarters and no days or time,
    and sets the format, as calendarDuration's page says"""
    if method == "default":
        return c
    a = c.a[np.isfinite(c.a).all(axis=1)]
    if np.any(a[:, 1:] != 0):
        raise _err("With the ArithmeticMethod '%s', the days and the time of a calendar duration must be zero." % method)
    if method == "endofquarter" and np.any(np.mod(a[:, 0], 3) != 0):
        raise _err("With the ArithmeticMethod 'endofquarter', a calendar duration must be a whole number of quarters.")
    return CalDuration(c.a, c.shape, _METHOD_FORMAT[method], method)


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


def _zone_opt(opts):
    """a constructor's 'TimeZone' and 'TimeStandard' options as Datetime holds them"""
    std = _standard(opts["TimeStandard"]) if "TimeStandard" in opts else None
    if std in _zones.STANDARDS:
        if "TimeZone" in opts and not (_m._istext(opts["TimeZone"]) and _m._text(opts["TimeZone"]) == "none"):
            raise _err("The time standard %s goes with the TimeZone 'none' only." % std)
        return _zones.STANDARDS[std]
    tz = _zones.named(opts["TimeZone"]) if "TimeZone" in opts else None
    if std == "simplifiedUTC" and tz is None:
        raise _err("The time standard 'simplifiedUTC' is not supported in Sagebrush without a 'TimeZone': give one, such as 'UTC'.")
    if std == "none" and tz is not None:
        raise _err("The time standard 'none' goes with no time zone, and here the 'TimeZone' is '%s'." % tz)
    return tz


def _format_arg(v):
    if not _m._istext(v):
        raise _err("The format must be a character vector or string scalar.")
    return _m._text(v)


def _check_format(f):
    for c, n in _tokens(f):
        if c == "B" and n > 1:
            raise _err("The time standard in a datetime format is one B: '%s' is not supported in Sagebrush." % f)
        if c is not None and c not in "ByuQMLdDeEcahHkKmsSzZxXOVvGW":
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
    tz = _zone_opt(opts)
    std = _zones.standard(tz)
    text = len(pos) == 1 and type(pos[0]) in (Char, Str, StrArr, Cell)
    if not text and any(k in opts for k in ("InputFormat", "Locale", "PivotYear")):
        raise _err("datetime's 'InputFormat', 'Locale' and 'PivotYear' options go with text.")
    if std and ("ConvertFrom" in opts or not pos or text and _relative_day(pos[0], fmt) is not None):
        raise _err("datetime's 'TimeStandard' with 'ConvertFrom' or the current time is not supported in Sagebrush.")
    if "ConvertFrom" in opts:
        if len(pos) != 1:
            raise _err("datetime(X,'ConvertFrom',type) takes one array X.")
        return _convert_from(pos[0], opts, fmt, tz)
    if not pos:
        return _now(0.0, fmt, False, tz)
    if text and _m._istext(pos[0]) and "InputFormat" not in opts and _m._text(pos[0]) is not None:
        t = _relative_day(pos[0], fmt, tz)
        if t is not None:
            return t
    if len(pos) == 1 and type(pos[0]) is Datetime:
        t = pos[0]
        if "TimeZone" in opts and not std:
            t = t._in_zone(tz)
        elif "TimeStandard" in opts:
            _alike(t, Datetime([], (0, 0), tz=tz))
        return Datetime(t.a.copy(), t.shape, fmt if fmt is not None else t.fmt, t.dateonly, t.tz)
    if text:
        infmt = _format_arg(opts["InputFormat"]) if "InputFormat" in opts else None
        keep = "Format" in opts and _format_arg(opts["Format"]).lower() == "preserveinput"
        t = _datetime_text(pos[0], infmt, opts, fmt, keep, None if std else tz)
        t.tz = tz
        return t
    if len(pos) == 1:
        # (date vectors: rows of [Y M D] or [Y M D H MI S], one datetime per row)
        # (Sagebrush stores a matrix transposed, its reshape(-1) column-major: .T is MATLAB's rows and columns)
        X = _numeric(pos[0], "DateVectors").T
        if X.ndim != 2 or X.shape[1] not in (3, 6):
            raise _err("Numeric input to datetime must be a matrix of date vectors with 3 or 6 columns, or "
                       "give the year, month and day as separate arguments.", "MATLAB:datetime:InvalidNumericData")
        cols = [X[:, k] for k in range(X.shape[1])]
        return Datetime(_zones.instant(_ms_of(*cols), tz), (X.shape[0], 1), fmt, X.shape[1] == 3, tz)
    if len(pos) not in (3, 6, 7):
        raise _err("datetime takes the year, month and day (and the hour, minute and second, and millisecond) as "
                   "numbers.", "MATLAB:datetime:InvalidNumericData")
    arrays = [_numeric(x, "Each date and time component") if type(x) is not float else x for x in pos]
    shape = _common(pos)
    n = _m._prod(shape)
    cols = [_flat(x, n) for x in arrays]
    _whole(cols[:2], "The year and month")
    return Datetime(_zones.instant(_ms_of(*cols), tz), shape, fmt, len(pos) == 3, tz)


def _now(offset, fmt, dateonly, tz=None):
    t = _time.time()
    if tz is not None:
        return Datetime(np.array([t * 1000.0 + offset]), (1, 1), fmt, dateonly, tz)
    lt = _time.localtime(t)
    # (an unzoned datetime: the local wall clock)
    ms = (t + lt.tm_gmtoff) * 1000.0 + offset
    return Datetime(np.array([ms]), (1, 1), fmt, dateonly)


_EPOCH_DATENUM = 719529.0  # datenum of 1970-01-01


def _convert_from(X, opts, fmt, tz=None):
    kind = _m._text(opts["ConvertFrom"]).lower() if _m._istext(opts["ConvertFrom"]) else ""
    a = _numeric(X, "The input")
    shape = _m._dims(X)
    flat = _colmajor(X)
    if kind in ("posixtime", "juliandate", "modifiedjuliandate") and tz is not None and tz != "UTC":
        # (datetime's page: numbers that represent local times go with their zone. It doesn't say whether they are then
        # counted in that zone's clock time or in UTC)
        raise _err("datetime's 'ConvertFrom','%s' with a 'TimeZone' other than 'UTC' is not supported in Sagebrush: convert with "
                   "'TimeZone','UTC', then set the TimeZone property." % kind)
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
        return Datetime(flat * 1000.0, shape, fmt, True, tz)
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
    return Datetime(_zones.instant(ms, tz), shape, fmt, True, tz)


@_bi("NaT")
def nat_(nargout, *args):
    """NaT, NaT(n), NaT(m,n,...): not-a-time"""
    pos, opts = _split_nv(args, ("Format", "TimeZone"))
    fmt = _format_opt(opts)
    tz = _zone_opt(opts)
    shape, cls = _m._dimsarg(pos, "NaT")
    if cls is not None:
        raise _err("NaT: the size inputs must be numeric.")
    # (made inside the size and memory admission, as NaN's array is: MATLAB:pmaxsize and MATLAB:nomem before any
    # allocation)
    with _m._made(shape, 8):
        a = np.full(_m._prod(shape), np.nan)
    return Datetime(a, shape, fmt, False, tz)


def _dur_from(args, size, fmt):
    if len(args) != 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    X = args[0]
    if type(X) is Duration:
        # (a duration's length in these units: hours(hours(1.5)) is 1.5)
        return _m._box((X.a / size).reshape(_m._stored(X.shape)))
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
    text = len(pos) == 1 and (_m._istext(pos[0]) or type(pos[0]) in (Cell, StrArr))
    if "InputFormat" in opts and not text:
        raise _err("duration's 'InputFormat' option goes with text.")
    if len(pos) == 1:
        if text:
            # (hh:mm:ss or dd:hh:mm:ss, or the input format's fields, each of any size: 78:34 as mm:ss is 01:18:34)
            infmt = _format_arg(opts["InputFormat"]) if "InputFormat" in opts else "s"
            if infmt != "s":
                _check_dur_format(infmt)
                if infmt in _UNITS:
                    raise _err("duration's input format must be 'dd:hh:mm:ss', 'hh:mm:ss', 'mm:ss' or 'hh:mm'.")
            r = _dur_from_text(Duration(np.zeros(1), (1, 1), infmt), pos[0], True)
            return Duration(r.a, r.shape, fmt)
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


def _cal_from(args, months, days, ms, fmt=None, methods=()):
    method = "default"
    if methods:
        args, opts = _split_nv(args, ("ArithmeticMethod",))
        method = _method_opt(opts, *methods)
        if opts and args and type(args[0]) is CalDuration:
            raise _err("With 'ArithmeticMethod', the input must be numeric.")
    if len(args) != 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    X = args[0]
    if type(X) is CalDuration:
        # (a calendar duration's whole number of these units: calmonths of 1y 3mo is 15, calyears of it 1)
        if months:
            r = np.trunc(X.a[:, 0] / months)
        elif days:
            r = np.trunc(X.a[:, 1] / days)
        else:
            raise _err("Input must be numeric.")
        return _m._box(r.reshape(_m._stored(X.shape)))
    a = _numeric(X, "The input")
    flat = _colmajor(X)
    if months or days:
        if np.any(np.isfinite(flat) & (flat != np.floor(flat))):
            raise _err("Input must be integer-valued.")
    rows = np.stack([flat * months, flat * days, flat * ms], axis=1)
    return _with_method(CalDuration(rows, _m._dims(X), fmt), method)


@_bi("calyears")
def calyears_(nargout, *args):
    return _cal_from(args, 12, 0, 0)


@_bi("calquarters")
def calquarters_(nargout, *args):
    # (shown in quarters: calquarters(16) is 16q, its page shows)
    return _cal_from(args, 3, 0, 0, "qmdt", ("default", "endofquarter"))


@_bi("calmonths")
def calmonths_(nargout, *args):
    return _cal_from(args, 1, 0, 0, None, ("default", "endofmonth"))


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
    method = _method_opt(opts, "default", "endofmonth", "endofquarter")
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
        if method != "default":
            raise _err("calendarDuration's 'Format' together with an 'ArithmeticMethod' other than 'default', which sets the "
                       "format, is not supported in Sagebrush: set the Format property of the result.")
    return _with_method(CalDuration(rows, shape, fmt), method)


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


# ------------------------------------------------------------------ arithmetic and comparisons (part 2)

def _kind(v):
    t = type(v)
    if t is Datetime:
        return "t"
    if t is Duration:
        return "d"
    if t is CalDuration:
        return "c"
    if t is float or t is bool or t is int or (t is np.ndarray and v.dtype.kind in "fiub"):
        return "n"
    if _m._istext(v) or t is Cell or t is StrArr:
        return "s"
    return "?"


def _pair(sa, sb):
    """the element positions of two arrays of MATLAB sizes sa and sb under implicit expansion, and the result's size"""
    ia = np.arange(_m._prod(sa)).reshape(_m._stored(sa))
    ib = np.arange(_m._prod(sb)).reshape(_m._stored(sb))
    try:
        out = np.broadcast_shapes(ia.shape, ib.shape)
    except ValueError:
        raise _err("Arrays have incompatible sizes for this operation.", "MATLAB:sizeDimensionsMustMatch")
    # (the result and its index temporaries admitted before they are made: implicit expansion can be large)
    with _m._made(tuple(reversed(out)) if len(out) >= 2 else tuple(reversed(out)) + (1,), 24):
        A, B = np.broadcast_arrays(ia, ib)
    dims = tuple(reversed(A.shape))
    if len(dims) < 2:
        dims = dims + (1,) * (2 - len(dims))
    return A.reshape(-1), B.reshape(-1), dims


def _vals(v):
    """an operand's elements (column-major) and size; numbers as milliseconds of days, as datetime and duration
    arithmetic counts them"""
    k = _kind(v)
    if k == "n":
        return _colmajor(v) * _MS_DAY, _m._dims(v)
    return v.a, v.shape


def _add_cal(ms, cal, sign=1.0, method="default", tz=None):
    """datetimes ms plus (or minus) calendar durations cal (rows months, days, ms): months first, the day kept or
    moved back to the month's last day (31-Jan plus a month is 28-Feb), then days, then the time.  With method
    "endofmonth" the last day of a month, and with "endofquarter" the last day of a quarter, goes to the last day of the
    resulting month (28-Feb plus a month is 31-Mar).  In a time zone the months and days keep the clock time (a calendar
    day is not always 24 hours), and the time is added to the instant"""
    # (an infinite datetime stays infinite under calendar arithmetic, as under a duration's; NaN steps give NaT)
    out = np.where(np.isinf(ms) & np.isfinite(cal).all(axis=1), ms, np.nan)
    ok = np.isfinite(ms) & np.isfinite(cal).all(axis=1)
    if not ok.any():
        return out
    a = ms[ok]
    m = _zones.wall(a, tz)
    c = cal[ok] * sign
    days = _day_of(m)
    tod = m - days * _MS_DAY
    y, mo, d = _civil_from_days(days.astype(np.int64))
    tot = y * 12 + (mo - 1) + c[:, 0].astype(np.int64)
    ny = np.floor_divide(tot, 12)
    nm = tot - ny * 12 + 1
    last = _days_in_month(ny, nm)
    nd = np.minimum(d, last)
    if method != "default":
        ends = d == _days_in_month(y, mo)
        nd = np.where(ends if method == "endofmonth" else ends & (mo % 3 == 0), last, nd)
    newdays = _days_from_civil(ny, nm, nd) + c[:, 1].astype(np.int64)
    new = newdays * _MS_DAY + tod
    out[ok] = (new if tz is None else np.where(new == m, a, _zones.instant(new, tz))) + c[:, 2]
    return out


def _days_in_month(y, m):
    nxt_y = np.where(m == 12, y + 1, y)
    nxt_m = np.where(m == 12, 1, m + 1)
    return _days_from_civil(nxt_y, nxt_m, np.ones_like(nxt_m)) - _days_from_civil(y, m, np.ones_like(m))


def _bad(name, a, b):
    sym = {"plus": "+", "minus": "-", "times": ".*", "mtimes": "*", "rdivide": "./", "mrdivide": "/"}.get(name, name)
    ca = _m.class_(a)
    cb = _m.class_(b) if b is not None else ""
    if "s" in (_kind(a), _kind(b) if b is not None else ""):
        return _err("Comparing and combining %s values with text is not supported in Sagebrush yet." % (
            ca if _kind(a) != "s" else cb))
    return _err("Operator '%s' is not supported for operands of type '%s' and '%s'." % (sym, ca, cb),
                "MATLAB:UndefinedFunction")


_CMP = {"eq": np.equal, "ne": np.not_equal, "lt": np.less, "le": np.less_equal, "gt": np.greater,
        "ge": np.greater_equal}


def binop(name, a, b):
    """an operator with a datetime, duration or calendarDuration operand (lib/_matlab.py _vo_op)"""
    if name == "colon":
        return _colon(*a)
    if name == "uminus":
        if type(a) is Duration:
            return Duration(-a.a, a.shape, a.fmt)
        if type(a) is CalDuration:
            return CalDuration(-a.a, a.shape, a.fmt, a.method)
        raise _bad(name, a, None)
    ka, kb = _kind(a), _kind(b)
    if name in ("mtimes", "mrdivide"):
        if _m._numel(a) != 1 and _m._numel(b) != 1 and name == "mtimes":
            if {ka, kb} == {"d", "n"}:
                # (a duration matrix times a numeric one: the matrix product of the milliseconds, mtimes's page; both
                # 2-D, and the numbers not integers, as matrix products with integers need a scalar)
                d, n = (a, b) if ka == "d" else (b, a)
                if len(d.shape) > 2 or len(_m._dims(n)) > 2:
                    raise _err("Arguments must be 2-D, or at least one argument must be scalar. Use TIMES (.*) for "
                               "elementwise multiplication.", "MATLAB:mtimes:inputsMustBe2D")
                if type(n) is np.ndarray and n.dtype.kind in "iu":
                    raise _err("Integers can only be combined with integers of the same class, or scalar doubles.",
                               "MATLAB:mixedClasses")
                D = d.a.reshape(_m._stored(d.shape)).T
                N = _m._arr(n).astype(np.float64).T
                if ka == "d":
                    if D.shape[1] != N.shape[0]:
                        raise _err("Incorrect dimensions for matrix multiplication.", "MATLAB:innerdim")
                    r = D @ N
                else:
                    if N.shape[1] != D.shape[0]:
                        raise _err("Incorrect dimensions for matrix multiplication.", "MATLAB:innerdim")
                    r = N @ D
                return Duration(r.T.reshape(-1), (r.shape[0], r.shape[1]), d.fmt)
            raise _err("Matrix multiplication is not defined for %s values: use .* for elementwise." % _m.class_(
                a if ka in "tdc" else b))
        if name == "mrdivide" and _m._numel(b) != 1:
            raise _err("Matrix division is not defined for %s values: use ./ for elementwise." % _m.class_(a))
        name = {"mtimes": "times", "mrdivide": "rdivide"}[name]
    if name in _CMP:
        return _compare(name, a, b, ka, kb)
    if name == "plus":
        if ka == "c" or kb == "c":
            return _cal_plus(a, b, ka, kb, 1.0)
        if ka == "t" and kb in "dn" or kb == "t" and ka in "dn":
            t = a if ka == "t" else b
            A, sa = _vals(a)
            B, sb = _vals(b)
            ia, ib, dims = _pair(sa, sb)
            return Datetime(A[ia] + B[ib], dims, t.fmt, t.dateonly, t.tz)
        if ka in "dn" and kb in "dn":
            d = a if ka == "d" else b
            A, sa = _vals(a)
            B, sb = _vals(b)
            ia, ib, dims = _pair(sa, sb)
            return Duration(A[ia] + B[ib], dims, d.fmt)
        if ka == "t" and kb == "t":
            raise _err("Addition is not defined between datetime arrays: subtract them for a duration, or add a "
                       "duration.", "MATLAB:datetime:DatetimeAddition")
        raise _bad(name, a, b)
    if name == "minus":
        if ka == "c" or kb == "c":
            if kb == "c" and ka == "t":
                return _cal_plus(a, b, ka, kb, -1.0)
            if ka == "c" and kb in "cdn":
                # (subtracted, never negated first: -uint8(1) would saturate to 0)
                return _cal_plus(a, b, ka, kb, -1.0)
            raise _bad(name, a, b)
        if ka == "t" and kb == "t":
            _alike(a, b)
            ia, ib, dims = _pair(a.shape, b.shape)
            return Duration(a.a[ia] - b.a[ib], dims)
        if ka == "t" and kb in "dn":
            B, sb = _vals(b)
            ia, ib, dims = _pair(a.shape, sb)
            return Datetime(a.a[ia] - B[ib], dims, a.fmt, a.dateonly, a.tz)
        if ka in "dn" and kb in "dn":
            d = a if ka == "d" else b
            A, sa = _vals(a)
            B, sb = _vals(b)
            ia, ib, dims = _pair(sa, sb)
            return Duration(A[ia] - B[ib], dims, d.fmt)
        raise _bad(name, a, b)
    if name == "times":
        if ka == "d" and kb == "n" or ka == "n" and kb == "d":
            d, n = (a, b) if ka == "d" else (b, a)
            N = _colmajor(n)
            ia, ib, dims = _pair(d.shape, _m._dims(n))
            return Duration(d.a[ia] * N[ib], dims, d.fmt)
        if ka == "c" and kb == "n" or ka == "n" and kb == "c":
            c, n = (a, b) if ka == "c" else (b, a)
            N = _colmajor(n)
            if np.any(np.isfinite(N) & (N != np.floor(N))):
                raise _err("Multiplying a calendarDuration by a fraction is not supported: the multiplier must be "
                           "an integer.")
            ia, ib, dims = _pair(c.shape, _m._dims(n))
            return CalDuration(c.a[ia] * N[ib][:, None], dims, c.fmt, c.method)
        raise _bad(name, a, b)
    if name == "rdivide":
        if ka == "d" and kb == "n":
            N = _colmajor(b)
            ia, ib, dims = _pair(a.shape, _m._dims(b))
            return Duration(a.a[ia] / N[ib], dims, a.fmt)
        if ka == "d" and kb == "d":
            ia, ib, dims = _pair(a.shape, b.shape)
            return _m._box((a.a[ia] / b.a[ib]).reshape(_m._stored(dims)))
        raise _bad(name, a, b)
    raise _bad(name, a, b)


def uminus_of(v):
    k = _kind(v)
    if k == "n":
        return _m.uminus(v)
    return binop("uminus", v, None)


def _cal_plus(a, b, ka, kb, sign):
    if ka == "t" or kb == "t":
        t, c = (a, b) if ka == "t" else (b, a)
        if _kind(c) != "c":
            raise _bad("plus", a, b)
        ia, ib, dims = _pair(t.shape, c.shape)
        return Datetime(_add_cal(t.a[ia], c.a[ib], sign, c.method, t.tz), dims, t.fmt, t.dateonly, t.tz)
    # (calendarDuration with calendarDuration, duration (its time part) or a number (days))
    def rows(v):
        k = _kind(v)
        if k == "c":
            return v.a, v.shape
        if k == "d":
            return np.stack([np.zeros(len(v.a)), np.zeros(len(v.a)), v.a], axis=1), v.shape
        if k == "n":
            # (a number is a count of 24-hour days, as plus's and minus's pages say: its time part, never whole
            # calendar days, so caldays(1) + 0.5 is a day and twelve hours)
            n = _colmajor(v)
            return np.stack([np.zeros(n.size), np.zeros(n.size), n * _MS_DAY], axis=1), _m._dims(v)
        raise _bad("plus", a, b)
    A, sa = rows(a)
    B, sb = rows(b)
    c = a if ka == "c" else b
    if ka == kb:
        _same_method(a, b)
    elif c.method != "default":
        raise _err("A calendar duration with the ArithmeticMethod '%s' has no days or time: a duration or a number of days "
                   "can't be added to it or subtracted." % c.method)
    ia, ib, dims = _pair(sa, sb)
    return CalDuration(A[ia] + sign * B[ib], dims, c.fmt, c.method)


def _compare(name, a, b, ka, kb):
    if "c" in (ka, kb):
        # (calendarDuration has no relational operators, the comparison page says: isequal compares them)
        raise _err("Comparison is not defined for calendarDuration values: use isequal.",
                   "MATLAB:calendarDuration:ComparisonNotDefined")
    if ka == "t" and kb == "s" or ka == "s" and kb == "t":
        # (text compared with datetimes is read in their format, as the comparison page shows)
        t = a if ka == "t" else b
        conv = _from_text(t, b if ka == "t" else a)
        if conv is None:
            raise _err("Unable to convert the text to datetime using the format '%s'." % t.format_())
        a, b = (t, conv) if ka == "t" else (conv, t)
        ka = kb = "t"
    if ka == "t" and kb == "t":
        _alike(a, b)
        A, B = a.a, b.a
        sa, sb = a.shape, b.shape
    elif ka in "dn" and kb in "dn" and "d" in (ka, kb):
        # (durations with numbers: the numbers are 24-hour days)
        A, sa = _vals(a)
        B, sb = _vals(b)
    else:
        raise _bad(name, a, b)
    ia, ib, dims = _pair(sa, sb)
    with np.errstate(invalid="ignore"):
        r = _CMP[name](A[ia], B[ib])
    return _m._box(r.reshape(_m._stored(dims)))


def _colon(start, step, stop):
    """start:step:stop of datetimes or durations: a row; a number step counts days"""
    ks, kt, ke = _kind(start), _kind(step), _kind(stop)
    if _m._numel(start) != 1 or _m._numel(stop) != 1 or _m._numel(step) != 1:
        raise _err("Colon operands must be scalars.")
    if ks == "t" and ke == "t":
        _alike(start, stop)
        a, b = float(start.a[0]), float(stop.a[0])
        if kt == "c":
            row = step.a[0]
            if not (np.isfinite(a) and np.isfinite(b)):
                return Datetime(np.zeros(0), (1, 0), start.fmt, start.dateonly, start.tz)
            if not np.isfinite(row).all():
                raise _err("The step of a datetime range must not be NaN.")
            # (each part of the step in one direction; a step whose months and days point opposite ways has no
            # fixed length and is refused, as are zero steps)
            signs = {int(np.sign(x)) for x in row if x != 0}
            if not signs or len(signs) > 1:
                raise _err("The calendar step of a datetime range must be nonzero, its parts all of one sign.")
            up = signs.pop() > 0
            if (b < a) if up else (b > a):
                return Datetime(np.zeros(0), (1, 0), start.fmt, start.dateonly, start.tz)
            # (an upper bound on the count, from the shortest month and day the step can mean, admitted first)
            least = abs(row[0]) * 28 * _MS_DAY + abs(row[1]) * 23 * 3600000.0 + abs(row[2])
            bound = int(abs(b - a) / least) + 2
            with _m._made((1, bound), 8):
                ks = np.arange(bound, dtype=np.float64)
                vals = _add_cal(np.full(bound, a), row[None, :] * ks[:, None], 1.0, step.method, start.tz)
            keep = vals <= b if up else vals >= b
            vals = vals[keep]
            return Datetime(vals, (1, len(vals)), start.fmt, start.dateonly, start.tz)
        st = float(_vals(step)[0][0]) if kt in "dn" else None
        if st is None:
            raise _bad("colon", start, step)
        v = _range(a, st, b, True)
        if kt == "n" and start.tz is not None and len(v) and st % _MS_DAY == 0 and np.ptp(_zones.offsets(np.append(v, b), start.tz)):
            # (the colon page gives the step 1 for t1:t2, not whether a day is 24 hours or a calendar day)
            raise _err("A range of datetimes across a daylight saving change needs its step in words in Sagebrush: caldays(1) or "
                       "hours(24), as in t1:caldays(1):t2.")
        return Datetime(v, (1, len(v)), start.fmt, start.dateonly, start.tz)
    if ks in "dn" and ke in "dn" and kt in "dn" and "d" in (ks, ke, kt):
        d = next(x for x in (start, step, stop) if _kind(x) == "d")
        a = float(_vals(start)[0][0])
        b = float(_vals(stop)[0][0])
        st = float(_vals(step)[0][0])
        v = _range(a, st, b)
        return Duration(v, (1, len(v)), d.fmt)
    raise _err("Colon operands of these types are not supported: %s, %s, %s." % (
        _m.class_(start), _m.class_(step), _m.class_(stop)))


def _range(a, st, b, exact=False):
    if not (np.isfinite(a) and np.isfinite(b) and np.isfinite(st)) or st == 0 or (b - a) / st < 0:
        return np.zeros(0)
    q = (b - a) / st
    if not np.isfinite(q):
        raise _err("Maximum variable size allowed on the device is exceeded.", "MATLAB:pmaxsize")
    # (m = fix((k-j)/i), as the colon page gives, exactly, with a slack of the rounding in the values only. A step's
    # counts once for each step taken, and a datetime's end that is a sum was rounded once, by half a unit in its last
    # place: t:d:t+2*d keeps its end, and t:hours(1):z with z a microsecond before midnight stops at 23:00. Durations
    # are hours or days times their length in milliseconds, both ends rounded, twice)
    from fractions import Fraction
    slack = Fraction(np.spacing(abs(b)).item()) / 2 if exact else 2 * Fraction(np.spacing(max(abs(a), abs(b))).item())
    if exact:
        # (a start that is itself a sum, x(2) of a range x, was rounded too. Not one at a whole second; nor with a step
        # that is a whole number of its last places, whose sums are exact, unless the end is stored more finely)
        ua, ub = np.spacing(abs(a)).item(), np.spacing(abs(b)).item()
        if a % 1000 and (_math.fmod(st, ua) or ua > ub):
            slack += Fraction(ua) / 2
    slack += Fraction(np.spacing(abs(st)).item()) * (int(q) + 1) / 2
    n = int(((Fraction(b) - Fraction(a)) / Fraction(st) + slack / abs(Fraction(st))) // 1) + 1
    with _m._made((1, n), 8):
        out = a + st * np.arange(n)
    # (the last element is the end point itself when the range reaches it within that rounding)
    if n > 1 and abs(Fraction(a) + Fraction(st) * (n - 1) - Fraction(b)) <= slack:
        out[-1] = b
    return out


# ------------------------------------------------------------------ components (part 2)

def _need(x, cls, fname):
    if type(x) is not cls:
        raise _err("%s requires a %s input." % (fname, cls.mclass))


def _field_array(t, k):
    out = np.full(len(t.a), np.nan)
    ok = np.isfinite(t.a)
    if ok.any():
        out[ok] = _fields(_wall(t)[ok])[k]
    return out


def _num_out(t, vals):
    return _m._box(np.asarray(vals, dtype=np.float64).reshape(_m._stored(t.shape)))


def _names_out(t, names):
    return Cell([Char(x) for x in names], t.shape)


@_bi("year")
def year_(nargout, t, *kind):
    if len(kind) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    _need(t, Datetime, "year")
    y = _field_array(t, 0)
    k = _m._text(kind[0]).lower() if kind else "iso"
    if k == "gregorian":
        # (Gregorian years have no year zero: 0 is 1 BCE, -1 is 2 BCE, counted as the year's page shows)
        return _num_out(t, np.where(y <= 0, 1 - y, y))
    if k != "iso":
        raise _err("year: the kind must be 'iso' or 'gregorian'.")
    return _num_out(t, y)


@_bi("quarter")
def quarter_(nargout, t):
    _need(t, Datetime, "quarter")
    m = _field_array(t, 1)
    return _num_out(t, np.floor((m - 1) / 3) + 1)


@_bi("month")
def month_(nargout, t, *kind):
    if len(kind) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    _need(t, Datetime, "month")
    m = _field_array(t, 1)
    k = _m._text(kind[0]).lower() if kind else "monthofyear"
    if k in ("name", "shortname"):
        return _names_out(t, ["" if x != x else (_MONTHS[int(x) - 1] if k == "name" else _MONTHS[int(x) - 1][:3])
                              for x in m.tolist()])
    if k != "monthofyear":
        raise _err("month: the kind must be 'monthofyear', 'name' or 'shortname'.")
    return _num_out(t, m)


@_bi("day")
def day_(nargout, t, *kind):
    if len(kind) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    _need(t, Datetime, "day")
    k = _m._text(kind[0]).lower() if kind else "dayofmonth"
    if k == "dayofmonth":
        return _num_out(t, _field_array(t, 2))
    if k == "dayofweek":
        return _num_out(t, _field_array(t, 6))
    if k == "iso-dayofweek":
        # (ISO: Monday is 1, Sunday 7)
        return _num_out(t, np.mod(_field_array(t, 6) - 2, 7) + 1)
    if k == "dayofyear":
        return _num_out(t, _field_array(t, 7))
    if k in ("name", "shortname"):
        w = _field_array(t, 6)
        return _names_out(t, ["" if x != x else (_DAYS[int(x) - 1] if k == "name" else _DAYS[int(x) - 1][:3])
                              for x in w.tolist()])
    raise _err("day: the kind must be 'dayofmonth', 'dayofweek', 'dayofyear', 'name' or 'shortname'.")


@_bi("week")
def week_(nargout, t, *kind):
    if len(kind) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    """week of the year (weeks start on Sunday; the week holding 1 January is week 1) or of the month"""
    _need(t, Datetime, "week")
    k = _m._text(kind[0]).lower() if kind else "weekofyear"
    d = _field_array(t, 2)
    w = _field_array(t, 6)
    doy = _field_array(t, 7)
    if k == "weekofyear":
        first = np.mod((w - 1) - (doy - 1), 7)
        return _num_out(t, np.floor((doy - 1 + first) / 7) + 1)
    if k == "weekofmonth":
        first = np.mod((w - 1) - (d - 1), 7)
        return _num_out(t, np.floor((d - 1 + first) / 7) + 1)
    if k == "iso-weekofyear":
        # (ISO 8601: weeks start on Monday, week 1 holds the year's first Thursday)
        iso_dow = np.mod(w - 2, 7) + 1
        thursday = doy - iso_dow + 4
        y = _field_array(t, 0)
        days_in = lambda yy: np.where((np.mod(yy, 4) == 0) & ((np.mod(yy, 100) != 0) | (np.mod(yy, 400) == 0)), 366, 365)
        prev = days_in(y - 1)
        cur = days_in(y)
        thursday = np.where(thursday < 1, thursday + prev, np.where(thursday > cur, thursday - cur, thursday))
        return _num_out(t, np.floor((thursday - 1) / 7) + 1)
    if k == "iso-weekofmonth":
        # (ISO weeks of a month: Monday to Sunday, a week belonging to the month of its Thursday, so the first week
        # has at least four days of the month: 30-Sep-2024, a Monday, is in October's week 1)
        out = np.full(len(t.a), np.nan)
        ok = np.isfinite(t.a)
        if ok.any():
            days = _day_of(_wall(t)[ok])
            iso_dow = np.mod(days + 3, 7) + 1
            thursday = days - iso_dow + 4
            _, _, td = _civil_from_days(thursday.astype(np.int64))
            out[ok] = np.floor((td - 1) / 7) + 1
        return _num_out(t, out)
    raise _err("week: the kind must be 'weekofyear', 'weekofmonth', 'iso-weekofyear' or 'iso-weekofmonth'.")


@_bi("hour")
def hour_(nargout, t):
    if type(t) is Duration:
        raise _err("hour of a duration is not defined: use hours(d) for the number of hours.")
    _need(t, Datetime, "hour")
    return _num_out(t, _field_array(t, 3))


@_bi("minute")
def minute_(nargout, t):
    _need(t, Datetime, "minute")
    return _num_out(t, _field_array(t, 4))


@_bi("second")
def second_(nargout, t, *kind):
    if len(kind) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    _need(t, Datetime, "second")
    k = _m._text(kind[0]).lower() if kind else "secondofminute"
    if k == "secondofday":
        w = _wall(t)
        tod = w - _day_of(w) * _MS_DAY
        if t.tz is not None and np.any((tod != _since_midnight(t)) & np.isfinite(tod)):
            raise _err("second(t,'secondofday') after a daylight saving change on the same day is not supported in Sagebrush: use "
                       "seconds(timeofday(t)) for the time elapsed.")
        return _num_out(t, tod / 1000.0)
    if k != "secondofminute":
        raise _err("second: the kind must be 'secondofminute' or 'secondofday'.")
    return _num_out(t, _field_array(t, 5))


@_bi("ymd")
def ymd_(nargout, t):
    _need(t, Datetime, "ymd")
    out = [_num_out(t, _field_array(t, k)) for k in range(3)]
    return out[0] if nargout <= 1 else out[:max(nargout, 1)]


@_bi("hms")
def hms_(nargout, t):
    if type(t) is Duration:
        a = t.a
        h = np.trunc(a / 3600000.0)
        rem = a - h * 3600000.0
        mi = np.trunc(rem / 60000.0)
        s = (rem - mi * 60000.0) / 1000.0
        out = [_num_out(t, x) for x in (h, mi, s)]
    else:
        _need(t, Datetime, "hms")
        out = [_num_out(t, _field_array(t, k)) for k in (3, 4, 5)]
    return out[0] if nargout <= 1 else out[:max(nargout, 1)]


def _since_midnight(t):
    """the milliseconds elapsed since midnight in t's zone: on a day whose clock changes, not what the clock shows"""
    w = _wall(t)
    return t.a - _zones.instant(_day_of(w) * _MS_DAY, t.tz, True)


@_bi("timeofday")
def timeofday_(nargout, t):
    _need(t, Datetime, "timeofday")
    return Duration(_since_midnight(t), t.shape)


@_bi("isweekend")
def isweekend_(nargout, t):
    _need(t, Datetime, "isweekend")
    w = _field_array(t, 6)
    return _m._box(((w == 1) | (w == 7)).reshape(_m._stored(t.shape)))


def _between_vals(x, like):
    """an isbetween argument as comparable values and its size: datetimes (text read in like's format), durations,
    or numbers"""
    k = _kind(x)
    if k == "t" or k == "d":
        if k == "t" and type(like) is Datetime:
            _alike(like, x)
        return x.a, x.shape
    if k == "s" and type(like) is Datetime:
        c = _from_text(like, x)
        if c is None:
            raise _err("isbetween: unable to read the text as a datetime.")
        return c.a, c.shape
    if k == "n":
        if type(like) is Datetime:
            raise _err("isbetween: a datetime can't be compared with numbers: give the bounds as datetimes or text.")
        if type(like) is Duration:
            return _colmajor(x) * _MS_DAY, _m._dims(x)
        return _colmajor(x), _m._dims(x)
    raise _err("isbetween: the inputs must be datetimes, durations or numbers.")


@_bi("isbetween")
def isbetween_(nargout, t, lo, hi, *interval):
    like = next((x for x in (t, lo, hi) if type(x) in (Datetime, Duration)), None)
    kinds = {type(x) for x in (t, lo, hi) if type(x) in (Datetime, Duration)}
    if len(kinds) > 1:
        raise _err("isbetween: the inputs must be all datetimes or all durations.")
    T, st = _between_vals(t, like)
    L, sl = _between_vals(lo, like)
    H, sh = _between_vals(hi, like)
    kind = _m._text(interval[0]).lower() if interval else "closed"
    ops = {"closed": (np.greater_equal, np.less_equal), "open": (np.greater, np.less),
           "openleft": (np.greater, np.less_equal), "openright": (np.greater_equal, np.less),
           "closedleft": (np.greater_equal, np.less), "closedright": (np.greater, np.less_equal)}
    if kind not in ops:
        raise _err("isbetween: the interval type must be 'closed', 'open', 'openleft' or 'openright'.")
    f, g = ops[kind]
    ia, ib, dims = _pair(st, sl)
    a = T[ia]
    l = L[ib]
    ja, jb, dims2 = _pair(dims, sh)
    with np.errstate(invalid="ignore"):
        r = f(a[ja], l[ja]) & g(a[ja], H[jb])
    return _m._box(r.reshape(_m._stored(dims2)))


def _shift_dow(t, which, rule):
    """dateshift(t, 'dayofweek', dow[, rule]): the k-th day of that weekday (a name, a number 1-7 Sunday first,
    'weekend' or 'weekday') on or after t (rule 'next' or k, k = 1 the first), or on or before it ('previous', or -k);
    the time of day kept, as dateshift's page shows"""
    if _m._istext(which):
        name = _m._text(which).lower()
        if name == "weekend":
            days = {1, 7}
        elif name == "weekday":
            days = {2, 3, 4, 5, 6}
        else:
            match = [k + 1 for k, n in enumerate(_DAYS) if n.lower() == name or n[:3].lower() == name]
            if not match:
                raise _err("dateshift: unrecognized day of the week '%s'." % _m._text(which))
            days = set(match)
    else:
        if _m._numel(which) != 1:
            raise _err("dateshift: the day of the week must be a scalar: one name or one number from 1 to 7.")
        v = _m._scalar(which)
        if not (v == v and v == _math.floor(v) and 1 <= v <= 7):
            raise _err("dateshift: the day of the week must be an integer between 1 and 7, or its name.")
        days = {int(v)}
    ks = ["next"]
    if rule:
        r = rule[0]
        if _m._istext(r):
            name = _m._text(r).lower()
            if name not in ("next", "previous", "current", "nearest"):
                raise _err("dateshift: the rule must be 'next', 'previous', 'nearest', 'current' or an integer.")
            ks = [name]
        else:
            ks = _colmajor(r).tolist()
            if any(k != k or k != _math.floor(k) for k in ks):
                raise _err("dateshift: the rule must be an integer.")
    rshape = _m._dims(rule[0]) if rule and not _m._istext(rule[0]) else (1, 1)
    if len(ks) != 1 and len(t.a) != 1 and tuple(t.shape) != tuple(rshape):
        raise _err("dateshift: the datetimes and the rule must be the same size, or one of them a scalar.")
    order = sorted(days)

    def is_day(z):
        return int((z + 4) % 7) + 1 in days

    def nth(day, k):
        # (the k-th such day after (k > 0) or before (k < 0) the given day's: on or after for the first, as the
        # page's examples show; 0, 'current', the one within the current week, Sunday to Saturday)
        if k == 0:
            start = day - int((day + 4) % 7)
            return next(start + j for j in range(7) if is_day(start + j))
        # (the k-th directly: the matching days within a week of the start, then whole weeks; never a day-by-day walk)
        step = 1 if k > 0 else -1
        offs = [j for j in range(7) if is_day(day + step * j)]
        q, r = divmod(abs(int(k)) - 1, len(offs))
        return day + step * (7 * q + offs[r])

    out = []
    if len(ks) != 1 and len(t.a) != 1:
        pairs = list(zip(_wall(t).tolist(), ks))
    else:
        pairs = [(x, k) for x in _wall(t).tolist() for k in ks]
    for x, k in pairs:
        if True:
            if x != x:
                out.append(float("nan"))
                continue
            day = _math.floor(x / _MS_DAY)
            tod = x - day * _MS_DAY
            if k == "nearest":
                after = nth(day, 1)
                before = nth(day, -1)
                got = before if day - before <= after - day else after
            elif k == "next":
                got = nth(day, 1)
            elif k == "previous":
                got = nth(day, -1)
            elif k == "current":
                got = nth(day, 0)
            else:
                got = nth(day, int(k))
            out.append(got * _MS_DAY + tod)
    del order
    out = np.array(out, dtype=np.float64)
    if t.tz is not None:
        old = np.array([x for x, _ in pairs], dtype=np.float64)
        out = np.where(out == old, t.a if len(t.a) == len(out) else t.a[:1], _zones.instant(out, t.tz))
    shape = t.shape if len(ks) == 1 else (t.shape if len(t.a) != 1 else rshape)
    return Datetime(out, shape, t.fmt, t.dateonly, t.tz)


_SHIFT_UNITS = ("year", "quarter", "month", "week", "day", "hour", "minute", "second")


@_bi("dateshift")
def dateshift_(nargout, t, where, unit, *rule):
    """dateshift(t, 'start'|'end', unit[, rule]) and dateshift(t, 'dayofweek', dow[, rule])"""
    if len(rule) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    _need(t, Datetime, "dateshift")
    w = _m._text(where).lower()
    if w == "dayofweek":
        return _shift_dow(t, unit, rule)
    u = _m._text(unit).lower()
    if w not in ("start", "end"):
        raise _err("dateshift's '%s' is not supported in Sagebrush yet: use 'start' or 'end'." % w)
    if u not in _SHIFT_UNITS:
        raise _err("dateshift: the unit must be 'year', 'quarter', 'month', 'week', 'day', 'hour', 'minute' or "
                   "'second'.")
    n = 0.0
    if rule and not _m._istext(rule[0]) and _m._numel(rule[0]) != 1:
        # (an array of rules: elementwise with t, either one scalar, dateshift(t,'end','month',0:4))
        ks = _colmajor(rule[0])
        if np.any(~np.isfinite(ks) | (ks != np.floor(ks))):
            raise _err("dateshift: the rule must be integers.")
        if len(t.a) != 1 and tuple(t.shape) != tuple(_m._dims(rule[0])):
            raise _err("dateshift: the datetimes and the rule must be the same size, or one of them a scalar.")
        ia, ib, dims = _pair(t.shape, _m._dims(rule[0]))
        parts = [dateshift_(1, Datetime(t.a[i:i + 1], (1, 1), t.fmt, t.dateonly, t.tz), where, unit, float(ks[j])).a[0]
                 for i, j in zip(ia.tolist(), ib.tolist())]
        return Datetime(np.array(parts), dims, t.fmt, t.dateonly, t.tz)
    if rule:
        r = rule[0]
        if _m._istext(r):
            n = {"current": 0.0, "next": 1.0, "previous": -1.0, "nearest": "nearest"}.get(_m._text(r).lower())
            if n is None:
                raise _err("dateshift: the rule must be 'current', 'next', 'previous', 'nearest' or an integer.")
        else:
            n = float(_m._scalar(r))
            if n != n or n != _math.floor(n):
                raise _err("dateshift: the rule must be an integer.")
    if n == "nearest":
        # (the nearest start (or end) of the unit: the current one or the next, whichever is closer; a tie goes to
        # the next, as rounding does)
        cur = dateshift_(1, t, where, unit, 0.0).a
        nxt = dateshift_(1, t, where, unit, 1.0).a
        prev = dateshift_(1, t, where, unit, -1.0).a
        cand = np.stack([prev, cur, nxt])
        dist = np.abs(cand - t.a[None, :])
        pick = np.argmin(dist[::-1], axis=0)
        return Datetime(cand[::-1][pick, np.arange(len(t.a))], t.shape, t.fmt, t.dateonly, t.tz)
    out = np.full(len(t.a), np.nan)
    ok = np.isfinite(t.a)
    if ok.any():
        base = _wall(t)[ok]
        y, mo, d, h, mi, s, dow, doy = [np.asarray(x, dtype=np.float64) for x in _fields(base)]
        one = np.ones_like(y)
        zero = np.zeros_like(y)
        if u == "year":
            st = _ms_of(y + n, one, one)
            en = _ms_of(y + n + 1, one, one)
        elif u == "quarter":
            qm = np.floor((mo - 1) / 3) * 3 + 1 + 3 * n
            st = _ms_of(y, qm, one)
            en = _ms_of(y, qm + 3, one)
        elif u == "month":
            st = _ms_of(y, mo + n, one)
            en = _ms_of(y, mo + n + 1, one)
        elif u == "week":
            st = _ms_of(y, mo, d - (dow - 1) + 7 * n)
            en = st + 7 * _MS_DAY
        elif u == "day":
            st = _ms_of(y, mo, d + n)
            en = st + _MS_DAY
        else:
            size = {"hour": 3600000.0, "minute": 60000.0, "second": 1000.0}[u]
            st = np.floor(base / size) * size + n * size
            en = st + size
        # (the end of a unit is the start of the last day of it for days and longer: dateshift's page; for times,
        # its last instant at the unit's own resolution)
        if w == "start":
            out[ok] = st
        elif u in ("year", "quarter", "month", "week"):
            # (the end of a year, quarter, month or week is its last day, as dateshift's page shows)
            out[ok] = en - _MS_DAY
        else:
            # (the end of a day, hour, minute or second is the beginning of the next one, dateshift's page)
            out[ok] = en
        if t.tz is not None and not _zones.standard(t.tz) and u in ("hour", "minute", "second"):
            # (by the time elapsed: an hour that occurs twice is shifted within its own)
            out[ok] = t.a[ok] + (out[ok] - base)
            if np.any(np.mod(_zones.wall(out, t.tz)[ok], size)):
                raise _err("dateshift across a clock change that is not a whole %s is not supported in Sagebrush." % u)
        elif t.tz is not None:
            out = _zones.instant(out, t.tz, True)
    return Datetime(out, t.shape, t.fmt, t.dateonly, t.tz)


_CAL_UNITS = ("years", "quarters", "months", "weeks", "days", "time")


def split_(nargout, t, units=None, *rest):
    """[X1, X2, ...] = split(t, units): a calendarDuration array's parts, one output per unit of 'years', 'quarters',
    'months', 'weeks', 'days' and 'time', given largest first; months carry into the larger units asked for (15 months
    is 1 year 3 months with 'years', 15 months without), days into weeks, and 'time' is a duration (MathWorks'
    calendarDuration split page)"""
    if type(t) is not CalDuration:
        raise _err("split of a %s array is not supported: split takes a calendarDuration array, or text." % t.mclass)
    if units is None:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if rest:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if type(units) is Char and _m._dims(units)[0] > 1:
        raise _err("The units must be a character vector, a cell array of character vectors or a string array.")
    if type(units) is Cell:
        names = [_m._text(u) for u in units.a]
    elif type(units) is StrArr:
        names = list(units.a)
    elif _m._istext(units):
        names = [_m._text(units)]
    else:
        raise _err("The units must be a character vector, a cell array of character vectors or a string array.")
    ks = []
    for n in names:
        if n is None or n.lower() not in _CAL_UNITS:
            raise _err("Invalid date or time unit '%s': use 'years', 'quarters', 'months', 'weeks', 'days' or 'time'."
                       % n)
        ks.append(_CAL_UNITS.index(n.lower()))
    if ks != sorted(set(ks)):
        raise _err("Specify the date and time units from largest to smallest, each once.")
    if max(nargout, 1) > len(ks):
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    a = t.a
    bad = np.isnan(a).any(axis=1)
    mo, d, ms = a[:, 0].copy(), a[:, 1].copy(), a[:, 2].copy()
    out = {}
    # (the month parts: each asked-for unit takes the whole ones of the months left, truncated toward zero)
    for k, size in ((0, 12.0), (1, 3.0), (2, 1.0)):
        if k in ks:
            q = np.trunc(mo / size)
            out[k] = q
            mo = mo - q * size
    for k, size in ((3, 7.0), (4, 1.0)):
        if k in ks:
            q = np.trunc(d / size)
            out[k] = q
            d = d - q * size
    for left, asked, what in ((mo, {0, 1}, "months"), (d, {3}, "days")):
        if asked & set(ks) and np.any((left != 0) & ~bad):
            # (the page doesn't say what becomes of the rest: 15 months as 'years' alone)
            raise _err("split: the calendar durations have %s left over that the units asked for don't hold; Sagebrush does "
                       "not drop them. Ask for '%s' too." % (what, what))
    res = []
    for k in ks:
        if k == 5:
            v = np.where(bad, np.nan, ms)
            res.append(Duration(v, t.shape))
        else:
            v = np.where(bad, np.nan, out[k])
            res.append(_num_out(t, v))
    return res[0] if nargout <= 1 else res[:nargout]


# ------------------------------------------------------------------ date numbers, date vectors and their text

# (datenum, datevec, datestr and the functions around them: a date number counts days, with the time of day as their
# fraction, 1 on 1 January of year 0; their formats are not datetime's: mm is the month and MM the minute)

_DN_FORMATS = ("dd-mmm-yyyy HH:MM:SS", "dd-mmm-yyyy", "mm/dd/yy", "mmm", "m", "mm", "mm/dd", "dd", "ddd", "d", "yyyy", "yy",
               "mmmyy", "HH:MM:SS", "HH:MM:SS PM", "HH:MM", "HH:MM PM", "QQ-YY", "QQ", "dd/mm", "dd/mm/yy",
               "mmm.dd,yyyy HH:MM:SS", "mmm.dd,yyyy", "mm/dd/yyyy", "dd/mm/yyyy", "yy/mm/dd", "yyyy/mm/dd", "QQ-YYYY",
               "mmmyyyy", "yyyy-mm-dd", "yyyymmddTHHMMSS", "yyyy-mm-dd HH:MM:SS")
# (the formats read without being named, as datenum's page lists them)
_DN_READ = ("dd-mmm-yyyy HH:MM:SS", "dd-mmm-yyyy", "mm/dd/yyyy", "mm/dd/yy", "mm/dd", "mmm.dd,yyyy HH:MM:SS", "mmm.dd,yyyy",
            "yyyy-mm-dd HH:MM:SS", "yyyy-mm-dd", "yyyy/mm/dd", "HH:MM:SS", "HH:MM:SS PM", "HH:MM", "HH:MM PM")
_DN_KEYS = ("yyyy", "YYYY", "yy", "YY", "QQ", "mmmm", "mmm", "mm", "m", "dddd", "ddd", "dd", "d", "HH", "MM", "SS", "FFF",
            "AM", "PM")
_DN_FIELD = {"yyyy": "year", "YYYY": "year", "yy": "year", "YY": "year", "QQ": "quarter", "mmmm": "month", "mmm": "month",
             "mm": "month", "m": "month", "dddd": "weekday", "ddd": "weekday", "d": "weekday", "dd": "day", "HH": "hour",
             "MM": "minute", "SS": "second", "FFF": "millisecond", "AM": "half", "PM": "half"}


def _dn_tokens(fmt):
    """a date format's parts: (identifier, None) or (None, literal text), checked as its page says"""
    out, i, seen = [], 0, set()
    while i < len(fmt):
        k = next((k for k in _DN_KEYS if fmt.startswith(k, i)), None)
        if k is None:
            out.append((None, fmt[i]))
            i += 1
            continue
        f = _DN_FIELD[k]
        if f in seen:
            raise _err("The date format '%s' has its %s more than once." % (fmt, f))
        seen.add(f)
        out.append((k, None))
        i += len(k)
    if "half" in seen and "hour" not in seen:
        raise _err("The date format '%s' has AM or PM without HH." % fmt)
    if "quarter" in seen and seen - {"quarter", "year"}:
        raise _err("The date format '%s' has QQ with more than a year." % fmt)
    return out


def _pivot_year(v):
    if v is None:
        return int(_fields(_now(0.0, None, True).a)[0][0]) - 50
    x = _m._real_scalar(v, "PivotYear")
    if x != _math.floor(x) or not _math.isfinite(x):
        raise _err("The pivot year must be an integer.")
    return int(x)


def _dn_read(fmt, text, pivot, given):
    """(year, month, day, hour, minute, second) of text in a date format, None for a field it does not have, or None when
    the text is not in that format"""
    import re as _re
    toks = _dn_tokens(fmt)
    pat = []
    for k, (key, lit) in enumerate(toks):
        # (one digit is enough for a field followed by something else than a field)
        few = "\\d{1,2}" if k + 1 == len(toks) or toks[k + 1][0] is None else "\\d{2}"
        if key is None:
            pat.append("\\s*" if lit == " " else _re.escape(lit))
        elif key in ("yyyy", "YYYY"):
            pat.append("(\\d{4})")
        elif key in ("yy", "YY"):
            pat.append("(\\d{2})")
        elif key in ("mm", "dd", "HH", "MM", "SS"):
            pat.append("(%s)" % few)
        elif key == "FFF":
            pat.append("(\\d{1,3})")
        elif key in ("mmm", "mmmm"):
            pat.append("(%s)" % "|".join("%s|%s" % (x, x[:3]) if key == "mmmm" else x[:3] for x in _MONTHS))
        elif key in ("dddd", "ddd"):
            pat.append("(%s)" % "|".join(x if key == "dddd" else x[:3] for x in _DAYS))
        elif key in ("AM", "PM"):
            pat.append("([AaPp][Mm])")
        elif key == "QQ":
            pat.append("Q([1-4])")
        else:
            raise _err("Text cannot be read with '%s' in the date format." % key)
    m = _re.fullmatch("".join(pat), text.strip(), _re.IGNORECASE)
    if m is None:
        return None
    got = dict(zip([_DN_FIELD[k] for k, _ in toks if k is not None], zip([k for k, _ in toks if k is not None], m.groups())))
    out = []
    for f in ("year", "month", "day", "hour", "minute", "second"):
        if f == "month" and "quarter" in got:
            # (a quarter is its first day, Sagebrush's own choice: datenum's page does not say)
            out.append(3.0 * int(got["quarter"][1]) - 2)
            continue
        if f not in got:
            out.append(None)
            continue
        key, g = got[f]
        if f == "month" and key in ("mmm", "mmmm"):
            out.append(float([x[:3].lower() for x in _MONTHS].index(g[:3].lower()) + 1))
        elif f == "year" and (len(key) == 2 or given):
            # (a two-digit year in the hundred years from the pivot; with a pivot, a four-digit year's first two digits
            # only, as datenum's page says)
            y = pivot - pivot % 100 + int(g[:2])
            out.append(float(y if y >= pivot else y + 100))
        else:
            out.append(float(g))
    if "millisecond" in got:
        # (.5 is half a second, not 5 milliseconds; the whole read at once, exactly)
        out[5] = float("%s.%s" % (got["second"][1] if "second" in got else "0", got["millisecond"][1]))
    if "half" in got:
        if not 1 <= out[3] <= 12:
            return None
        out[3] = out[3] % 12 + (12.0 if got["half"][1].lower() == "pm" else 0.0)
    return out


def _dn_vectors(v, name, rest=()):
    """text as date vectors, an m-by-6 array: with a format, or in the first of the formats known without one that reads
    every text; the pivot year among rest, in either order"""
    fmt = pivot = None
    for r in rest:
        if _m._istext(r) and fmt is None:
            fmt = _m._text(r)
        elif not _m._istext(r) and _m._isnumlike(r) and pivot is None:
            pivot = r
        else:
            raise _err("%s: after the text come its format and a pivot year." % name)
    given, pivot = pivot is not None, _pivot_year(pivot)
    if type(v) is Char:
        texts = v.rows() if _m._numel(v) else [""]
    else:
        texts = [None if e is None else e if type(e) is str else _m._text(e) for e in (v.a if type(v) is not Str else [v.s])]
    if not texts:
        return np.zeros((0, 6))
    if None in texts:
        raise _err("%s of a missing string is not supported in Sagebrush." % name)
    got = None
    for f in (fmt,) if fmt is not None else _DN_READ:
        got = [_dn_read(f, t, pivot, given) for t in texts]
        if fmt is None:
            if f == "mm/dd/yy" and any(r is not None and r[1] > 12 and r[2] <= 12 for r in got):
                # (yy/mm/dd, as datenum's page says, and all of them, as they must have the same format)
                got = [_dn_read("yy/mm/dd", t, pivot, given) for t in texts]
            for r in got:
                if r is None:
                    continue
                if r[1] is not None and not 1 <= r[1] <= 12 or r[2] is not None and r[2] > 31 or r[3] is not None and r[3] > 24 \
                        or (r[4] or 0) > 59 or (r[5] or 0) >= 60:
                    got = [None]
                    break
        if None not in got:
            break
    if None in got:
        known = (fmt,) if fmt is not None else _DN_READ
        bad = next((t for t in texts if all(_dn_read(f, t, pivot, given) is None for f in known)), None)
        if bad is None and len(texts) > 1:
            raise _err("%s: the texts are not all in one date format; give each its format." % name,
                       "MATLAB:%s:ConvertDateString" % name)
        raise _err("%s: the text '%s' is not in %s." % (name, texts[0] if bad is None else bad, "the format '%s'" % fmt if fmt is not None else
                                                       "a date format known without one; give its format"),
                   "MATLAB:%s:ConvertDateString" % name)
    year = float(_fields(_now(0.0, None, True).a)[0][0])
    # (the current year, January, the first and midnight for the fields that are not given)
    return np.array([[d if x is None else x for x, d in zip(r, (year, 1.0, 1.0, 0.0, 0.0, 0.0))] for r in got]).reshape((-1, 6))


def _dn_of(cols):
    """date numbers of years, months, days, hours, minutes and seconds (arrays of one length): a month below 1 is January,
    everything else past its range carries over"""
    Y, M, D, H, MI, S = [np.asarray(c, dtype=np.float64) for c in cols]
    if np.any(np.isfinite(Y) & (Y != np.floor(Y))) or np.any(np.isfinite(M) & (M != np.floor(M))):
        raise _err("The year and month of a date must be integers.")
    if np.any(np.isfinite(Y) & (np.abs(Y) > 1e9)) or np.any(np.isfinite(M) & (np.abs(M) > 1e9)):
        raise _err("The year of a date must be between -1e9 and 1e9 in Sagebrush.")
    total = Y + M + D + H + MI + S
    ok = np.isfinite(total)
    out = np.where(np.isfinite(total), 0.0, total)
    if ok.any():
        mo = np.maximum(M[ok], 1.0)
        y = Y[ok] + np.floor((mo - 1) / 12)
        first = _days_from_civil(y.astype(np.int64), (np.mod(mo - 1, 12) + 1).astype(np.int64),
                                 np.ones(mo.shape, dtype=np.int64)).astype(np.float64)
        out[ok] = first + D[ok] - 1 + _EPOCH_DATENUM + (H[ok] * 3600 + MI[ok] * 60 + S[ok]) / 86400
    return out


def _dn_fields(n):
    """(year, month, day, hour, minute, second) of finite date numbers, the second to the nearest millisecond (a date
    number holds about a hundredth of one), but never to the next day"""
    day = np.floor(n)
    ms = np.minimum(np.round((n - day) * _MS_DAY), _MS_DAY - 1)
    if np.any(np.abs(day) > 1e12):
        raise _err("A date number must be between -1e12 and 1e12 in Sagebrush.")
    y, mo, d = _civil_from_days((day - _EPOCH_DATENUM).astype(np.int64))
    h = np.floor(ms / 3600000.0)
    mi = np.floor((ms - h * 3600000.0) / 60000.0)
    s = (ms - h * 3600000.0 - mi * 60000.0) / 1000.0
    # (day 0: a time alone, year, month and day 0, as datevec's page says)
    z = day == 0
    return [np.where(z, 0.0, y), np.where(z, 0.0, mo), np.where(z, 0.0, d), h, mi, s]


def _dn_datetime(t):
    # (the clock time: datenum's page says that it takes no account of the zone)
    return _wall(t) / _MS_DAY + _EPOCH_DATENUM


def _is_date_text(v):
    return type(v) in (Char, Str, StrArr, Cell)


def _dn_matrix(v, name):
    """a numeric matrix's rows (Sagebrush stores a matrix transposed)"""
    X = _numeric(v, "The input to " + name).T
    if X.ndim != 2:
        raise _err("%s: a matrix of date vectors has 3 or 6 columns." % name)
    return X


def _dn_rows(X):
    return [X[:, k] for k in range(X.shape[1])] + [np.zeros(X.shape[0])] * (6 - X.shape[1])


def _column(vals):
    return _m._box(np.asarray(vals, dtype=np.float64).reshape((1, -1)))


@_bi("datenum")
def datenum_(nargout, *args):
    """n = datenum(t), datenum(DateString, formatIn, PivotYear), datenum(DateVector), datenum(Y,M,D), datenum(Y,M,D,H,MN,S):
    dates as day numbers, the time of day their fraction"""
    if not args:
        raise _err("Not enough input arguments.")
    v = args[0]
    if _is_date_text(v):
        return _column(_dn_of(list(_dn_vectors(v, "datenum", args[1:]).T)))
    if len(args) == 1:
        if type(v) is Datetime:
            return _num_out(v, _dn_datetime(v))
        if type(v) is Duration:
            return _num_out(v, v.a / _MS_DAY)
        X = _dn_matrix(v, "datenum")
        if X.shape[1] not in (3, 6):
            raise _err("datenum: a matrix of date vectors has 3 or 6 columns.")
        return _column(_dn_of(_dn_rows(X)))
    if len(args) not in (3, 6):
        raise _err("datenum takes the year, month and day, or these and the hour, minute and second.")
    arrays = [_numeric(x, "Each date and time component") for x in args]
    shape = _common(args)
    cols = [_flat(x, _m._prod(shape)) for x in arrays]
    n = _dn_of(cols + [np.zeros(_m._prod(shape))] * (6 - len(cols)))
    return _m._box(n.reshape(_m._stored(shape)))


def _vectors_of(v, name, rest=()):
    """dates given as text, datetimes, durations or date numbers as columns of year, month, day, hour, minute, second"""
    if _is_date_text(v):
        X = _dn_vectors(v, name, rest)
        # (a field past its range carries over; the seconds stay as they were read)
        n = _dn_of([X[:, 0], X[:, 1], X[:, 2], X[:, 3], X[:, 4], np.zeros(len(X))])
        F = _dn_fields(n)
        F[5] = F[5] + X[:, 5]
        return F
    if rest:
        raise _err("%s: a format and a pivot year go with text only." % name)
    if type(v) is Datetime:
        out = [np.full(len(v.a), np.nan) for _ in range(6)]
        ok = np.isfinite(v.a)
        if ok.any():
            for o, f in zip(out, _fields(_wall(v)[ok])[:6]):
                o[ok] = f
        return out
    if type(v) is Duration:
        # (years of 365.2425 days, no months, days, hours, minutes and seconds, datevec's page)
        a, sign = np.abs(v.a), np.sign(v.a)
        y = np.floor(a / (365.2425 * _MS_DAY))
        a = a - y * 365.2425 * _MS_DAY
        d = _day_of(a)
        a = a - d * _MS_DAY
        h = np.floor(a / 3600000.0)
        a = a - h * 3600000.0
        mi = np.floor(a / 60000.0)
        return [sign * x for x in (y, 0.0 * y, d, h, mi, (a - mi * 60000.0) / 1000.0)]
    n = _numeric(v, "The input to " + name).reshape(-1)
    out = [np.full(n.size, np.nan) for _ in range(6)]
    ok = np.isfinite(n)
    if ok.any():
        for o, f in zip(out, _dn_fields(n[ok])):
            o[ok] = f
    return out


@_bi("datevec")
def datevec_(nargout, *args):
    """V = datevec(t), datevec(DateString, formatIn, PivotYear), [Y,M,D,H,MN,S] = datevec(...): dates as rows of year,
    month, day, hour, minute and second"""
    if not args:
        raise _err("Not enough input arguments.")
    if nargout > 6:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    F = _vectors_of(args[0], "datevec", args[1:])
    if nargout <= 1:
        return _m._box(np.array(F, dtype=np.float64).reshape((6, -1)))
    if isinstance(args[0], _m.ValueObj):
        # (in the shape of t, as t.Year and the others are)
        return [_num_out(args[0], f) for f in F[:nargout]]
    return [_column(f) for f in F[:nargout]]


def _dn_render(toks, f, half):
    y, mo, d, h, mi, s, dow = f
    out = []
    ms = int(round(s * 1000))
    for key, lit in toks:
        if key is None:
            out.append(lit)
        elif key in ("yyyy", "YYYY"):
            out.append("%04d" % y)
        elif key in ("yy", "YY"):
            out.append("%02d" % (y % 100))
        elif key == "QQ":
            out.append("Q%d" % ((mo - 1) // 3 + 1))
        elif key in ("mmmm", "mmm", "m"):
            out.append(_MONTHS[mo - 1][:{"mmmm": 99, "mmm": 3, "m": 1}[key]])
        elif key in ("dddd", "ddd", "d"):
            out.append(_DAYS[dow][:{"dddd": 99, "ddd": 3, "d": 1}[key]])
        elif key == "HH":
            # (with AM or PM, 12 hours, a space for the leading zero)
            out.append("%2d" % ((h + 11) % 12 + 1) if half else "%02d" % h)
        elif key in ("AM", "PM"):
            out.append("PM" if h >= 12 else "AM")
        else:
            out.append("%02d" % {"mm": mo, "dd": d, "MM": mi, "SS": ms // 1000}[key] if key != "FFF" else "%03d" % (ms % 1000))
    return "".join(out)


def _looks_like_vectors(X):
    """whether a numeric matrix with six columns holds date vectors, not date numbers: MathWorks' rule (Converting Date
    Vector Returns Unexpected Output) is five columns of integers, and each row's sum from 1500 to 2500 in magnitude"""
    if X.ndim != 2 or X.shape[1] != 6 or X.shape[0] == 0:
        return False
    total = np.abs(np.sum(X, axis=1))
    return bool(np.all(X[:, :5] == np.floor(X[:, :5])) and np.all((total >= 1500) & (total <= 2500)))


@_bi("datestr")
def datestr_(nargout, *args):
    """datestr(t), datestr(t, formatOut), datestr(DateString, formatOut, PivotYear), with 'local': dates as the rows of a
    character array, in one of the numbered formats or in symbols"""
    args = list(args)
    if len(args) > 1 and _m._istext(args[-1]) and _m._text(args[-1]).lower() == "local":
        # (US English is the only language here)
        args.pop()
    if not 1 <= len(args) <= 3:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    v, code = args[0], -1
    fmt = None
    if len(args) > 1 and _m._numel(args[1]):
        if _m._istext(args[1]):
            fmt = _m._text(args[1])
        else:
            code = _m._real_scalar(args[1], "The date format")
            if code not in range(-1, 32):
                raise _err("datestr: a numbered date format is one from -1 to 31.")
    if type(v) is Duration or type(v) is CalDuration:
        raise _err("datestr: durations have no date.")
    X = _dn_matrix(v, "datestr") if type(v) is np.ndarray and len(_m._dims(v)) == 2 else None
    if X is not None and _looks_like_vectors(X):
        n = _dn_of(_dn_rows(X))
    elif _is_date_text(v):
        n = _dn_of(list(_dn_vectors(v, "datestr", args[2:]).T))
    elif type(v) is Datetime:
        n = _dn_datetime(v)
    else:
        n = _numeric(v, "The input to datestr").reshape(-1)
    if not np.all(np.isfinite(n)):
        raise _err("datestr: every date must be finite, neither NaN nor NaT.")
    F = _dn_fields(n)
    if type(v) is Datetime and n.size:
        # (a datetime's own time, finer than a date number's)
        F = [np.asarray(f, dtype=np.float64) for f in _fields(np.floor(_wall(v)))[:6]]
    if fmt is None:
        if code == -1:
            code = 0 if any(np.any(f != 0) for f in F[3:]) else 1
        fmt = _DN_FORMATS[int(code)]
    toks = _dn_tokens(fmt)
    half = any(k in ("AM", "PM") for k, _ in toks)
    Y, MO, D, H, MI = [f.astype(np.int64).tolist() for f in F[:5]]
    S = F[5].tolist()
    # (day 0 shows as 00-Jan-0000)
    dow = np.mod((_day_of(_wall(v)) + _EPOCH_DATENUM if type(v) is Datetime else np.floor(n)) - 2, 7).astype(np.int64).tolist()
    return _m._pad_rows([_dn_render(toks, (y, max(mo, 1), d, h, mi, s, w), half)
                         for y, mo, d, h, mi, s, w in zip(Y, MO, D, H, MI, S, dow)])


@_bi("weekday")
def weekday_(nargout, *args):
    """[N, S] = weekday(D, 'short'|'long', 'en_US'|'local'): days of the week, 1 on Sunday, and their names"""
    if not 1 <= len(args) <= 3:
        raise _err("Not enough input arguments." if not args else "Too many input arguments.")
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    D, form = args[0], "short"
    for a in args[1:]:
        t = _m._text(a).lower() if _m._istext(a) else None
        if t not in ("short", "long", "en_us", "local"):
            raise _err("weekday: the options are 'short', 'long', 'en_US' and 'local'.")
        form = t if t in ("short", "long") else form
    if _is_date_text(D):
        n = _dn_of(list(_dn_vectors(D, "weekday").T))
        shape = (n.size, 1)
    elif type(D) is Datetime:
        # (its own day: the date number of a time just before midnight may round up to the next)
        if not np.all(np.isfinite(D.a)):
            raise _err("weekday: every date must be finite.")
        n, shape = _day_of(_wall(D)) + _EPOCH_DATENUM, D.shape
    else:
        n, shape = _numeric(D, "The input to weekday").reshape(-1), _m._dims(D)
    if not np.all(np.isfinite(n)):
        raise _err("weekday: every date must be finite.")
    w = np.mod(np.floor(n) - 2, 7)
    N = _m._box((w + 1).reshape(_m._stored(shape)))
    if nargout <= 1:
        return N
    return [N, _m._pad_rows([_DAYS[int(k)] if form == "long" else _DAYS[int(k)][:3] for k in w])]


@_bi("eomday")
def eomday_(nargout, *args):
    """E = eomday(Y, M): the last day of month M of year Y"""
    if len(args) != 2:
        raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.")
    shape = _common(args)
    Y, M = [_flat(_numeric(x, "The year and month"), _m._prod(shape)) for x in args]
    if np.any(Y != np.floor(Y)) or np.any(np.abs(Y) > 1e9) or np.any(M != np.floor(M)) or np.any((M < 1) | (M > 12)):
        raise _err("eomday: the year must be an integer, and the month one from 1 to 12.")
    ones = np.ones(M.shape, dtype=np.int64)
    y, m = Y.astype(np.int64), M.astype(np.int64)
    E = _days_from_civil(y + (m == 12), np.where(m == 12, 1, m + 1), ones) - _days_from_civil(y, m, ones)
    return _m._box(E.astype(np.float64).reshape(_m._stored(shape)))


@_bi("addtodate")
def addtodate_(nargout, *args):
    """addtodate(d, t, unit): the date number d and t years, months, days, hours, minutes, seconds or milliseconds"""
    if len(args) != 3:
        raise _err("Not enough input arguments." if len(args) < 3 else "Too many input arguments.")
    n = _numeric(args[0], "The date number")
    t = _m._real_scalar(args[1], "The amount")
    if t != _math.floor(t) or abs(t) > 1e16:
        raise _err("addtodate: the amount must be an integer from -1e16 to 1e16.")
    unit = _m._text(args[2]).lower() if _m._istext(args[2]) else ""
    per = {"day": 1.0, "hour": 24.0, "minute": 1440.0, "second": 86400.0, "millisecond": 86400000.0}
    unit = unit[:-1] if unit.endswith("s") else unit
    if unit in per:
        return _m._box(n + t / per[unit])
    if unit not in ("year", "month"):
        raise _err("addtodate: the unit must be 'year', 'month', 'day', 'hour', 'minute', 'second' or 'millisecond'.")
    if not np.all(np.isfinite(n)):
        raise _err("addtodate: the date number must be finite.")
    # (the same day and time of another month; its last day when it has no such day, as calmonths does)
    if abs(t) > 1e9:
        raise _err("addtodate: more than 1e9 years or months are not supported in Sagebrush.")
    day = np.floor(n)
    y, mo, d = _civil_from_days((day - _EPOCH_DATENUM).astype(np.int64))
    k = y * 12 + (mo - 1) + int(t) * (12 if unit == "year" else 1)
    y2, m2 = np.floor_divide(k, 12), np.mod(k, 12) + 1
    one = np.ones(m2.shape, dtype=np.int64)
    first = _days_from_civil(y2, m2, one)
    last = _days_from_civil(y2 + (m2 == 12), np.where(m2 == 12, 1, m2 + 1), one) - first
    return _m._box((first + np.minimum(d, last) - 1).astype(np.float64) + _EPOCH_DATENUM + (n - day))


@_bi("calendar")
def calendar_(nargout, *args):
    """calendar, calendar(y, m), calendar(d): a month's days in six weeks from Sunday, shown, or as a matrix"""
    if len(args) == 2:
        y, m = [_m._real_scalar(a, "The year and month") for a in args]
        if y != _math.floor(y) or not 0 <= y <= 1e9 or m not in range(1, 13):
            raise _err("calendar: the year must be a nonnegative integer, and the month one from 1 to 12.")
    elif len(args) > 2:
        raise _err("Too many input arguments.")
    else:
        F = _vectors_of(args[0] if args else _now(0.0, None, False), "calendar")
        if len(F[0]) != 1 or not np.isfinite(F[0][0]):
            raise _err("calendar: the date must be one finite date.")
        y, m = float(F[0][0]), float(max(F[1][0], 1))
    y, m = int(y), int(m)
    first = int(_days_from_civil(np.array([y]), np.array([m]), np.array([1]))[0])
    days = int(_days_in_month_one(y, m))
    C = np.zeros(42)
    lead = (first + 4) % 7
    C[lead:lead + days] = np.arange(1.0, days + 1)
    C = C.reshape((6, 7))
    if nargout >= 1:
        return _m._box(C.T.copy())
    _m._write("%s%s %d\n" % (" " * 19, _MONTHS[m - 1][:3], y))
    _m._write("".join("%6s" % x for x in ("S", "M", "Tu", "W", "Th", "F", "S")) + "\n")
    for row in C.tolist():
        _m._write("".join("%6d" % int(x) for x in row) + "\n")
    return _m.NOVAL


@_bi("now")
def now_(nargout, *args):
    """now: the local date and time as a date number"""
    if args:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    return float(_dn_datetime(_now(0.0, None, False))[0])


@_bi("etime")
def etime_(nargout, *args):
    """etime(t2, t1): the seconds from date vector t1 to t2, or between the rows of two matrices of them"""
    if len(args) != 2:
        raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.")
    A, B = [_dn_matrix(a, "etime") for a in args]
    if A.shape[1] != 6 or B.shape != A.shape:
        raise _err("etime: the times must be date vectors of six elements, or two matrices of them of one size.")
    # (the days and the times apart: a date number would round them to a hundredth of a millisecond)
    z = np.zeros(A.shape[0])
    day = _dn_of([A[:, 0], A[:, 1], A[:, 2], z, z, z]) - _dn_of([B[:, 0], B[:, 1], B[:, 2], z, z, z])
    return _column(86400 * day + 3600 * (A[:, 3] - B[:, 3]) + 60 * (A[:, 4] - B[:, 4]) + (A[:, 5] - B[:, 5]))


import _matlab_dates_num  # noqa: E402,F401  (sort, min, round, mean, ... of datetimes and durations)

# (loaded lazily, and last here, after every built-in above: wrapped for sparse arguments as the start's built-ins are,
# if sparse matrices are already active)
_m._lazy_loaded(__name__)
