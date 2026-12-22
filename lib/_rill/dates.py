"""Date and difftime vectors, fitted to the R 4.5.3 date corpus.

Dates store days since 1970-01-01, including fractions. Calendar operations use
whole days rounded down and the proleptic Gregorian calendar. Names, classes
and units are Rill attributes. Calendar text uses the pinned C.UTF-8 locale
and UTC, independent of the browser or CLI host's clock, locale and zone.
"""

import datetime
import math
import re

from . import fmt, mem, seqrep, strings
from .eval import NotSupported, RError, Shortened, plain_error
from .values import NULL, Lang, RList, RVector, chr_, dbl, has_class, sym, written_args

EPOCH = datetime.date(1970, 1, 1)
CYCLE = 146097  # days in 400 Gregorian years
# POSIXlt's year offset is signed with the minimum integer reserved for NA.
MIN_YEAR = 1901 - 2 ** 31
MAX_YEAR = 2 ** 31 - 1
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
MONTHS = strings.MONTH_NAME.data
DEFAULT_FORMAT = "%Y-%m-%d"
TRY_FORMATS = (DEFAULT_FORMAT, "%Y/%m/%d")
NUMERIC = ("integer", "double")
UNIT_SECONDS = {"secs": 1, "mins": 60, "hours": 3600, "days": 86400, "weeks": 604800}


def _attrs(x, cl, **attrs):
    out = dict(x.attrs or {})
    out.update(attrs)
    out["class"] = chr_([cl])
    return RVector(x.type, x.data, out)


def _date(x):
    return _attrs(x, "Date")


def _duration(x, units="days"):
    return _attrs(x, "difftime", units=chr_([units]))


def bare(x):
    if not (has_class(x, "Date") or has_class(x, "difftime")):
        return x
    return _without_attrs(x)


def one_extent_names(x):
    """x's names, or for an array of one extent without them its dimnames, as R's names() reads them (R 4.5.3:
    names(as.Date(0) + table(c("a", "b"))) is "a" "b")."""
    from .access import names_or_1d
    return names_or_1d(x)


def one_extent_kept(out, x):
    """out, taken from x by `[` or rev(), as an array of one extent again when x was one and out has two elements or
    more, its names as its dimnames (R 4.5.3: d[2:1] of a Date made from a table has dim 2, d[2] is named)."""
    if not (x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) == 1) or len(out.data) < 2:
        return out
    attrs = {k: v for k, v in (out.attrs or {}).items() if k != "names"}
    attrs["dim"] = RVector("integer", [len(out.data)])
    names = fmt.names_of(out)
    if names is not None:
        # (the dimnames keep the names of x's, such as a table's: d2[2:1] prints under g)
        dimnames = x.attrs.get("dimnames")
        keep = dimnames.attrs if isinstance(dimnames, RList) and dimnames.attrs and "names" in dimnames.attrs else None
        attrs["dimnames"] = RList([names], {"names": keep["names"]} if keep else None)
    return RVector(out.type, out.data, attrs)


def _without_attrs(x):
    names = one_extent_names(x)
    return RVector(x.type, x.data, {"names": names} if names is not None else None)


def _unclassed(x):
    """x as unclass() leaves a Date or difftime for an operator: its names, dim and dimnames kept (R 4.5.3:
    dim(as.Date(0:3) + matrix(1:4, 2) + 1) is 2 2)."""
    if not (has_class(x, "Date") or has_class(x, "difftime")):
        return x
    return RVector(x.type, x.data, {k: v for k, v in x.attrs.items() if k not in ("class", "units")} or None)


def _named_array(v):
    return isinstance(v, RVector) and v.attrs is not None and "dim" in v.attrs and "names" in v.attrs


def restore(out, x):
    attrs = dict(out.attrs or {})
    attrs.update((k, v) for k, v in x.attrs.items() if k in ("class", "units"))
    return RVector(out.type, out.data, attrs)


def _arg(args, name, default=None):
    return strings._arg(args, name, default)


def _is_date(x):
    return has_class(x, "Date")


def _method(call, name, message, *frames):
    err = RError(message, Lang(sym(name), call.args))
    err.frames = list(frames) or [name]
    return err


def _parts(days):
    cycles, offset = divmod(math.floor(days), CYCLE)
    d = EPOCH + datetime.timedelta(days=offset)
    return d, d.year + 400 * cycles


def _days(year, month, day, overflow=False):
    cycles, year = divmod(year - 1970, 400)
    d = datetime.date(year + 1970, month, 1 if overflow else day)
    return (d - EPOCH).days + cycles * CYCLE + (day - 1 if overflow else 0)


# Explicit patterns for the fitted strptime fields. Parsing accepts an
# unconsumed suffix, but the first non-NA input selects the default format.
_PARSE_FIELDS = {
    "Y": ("year", "[0-9]{1,4}"),
    "y": ("shortyear", "[0-9]{1,2}"),
    "m": ("month", "[0-9]{1,2}"),
    "d": ("day", "[0-9]{1,2}"),
    "e": ("day", "[0-9]{1,2}"),
    "j": ("yearday", "[0-9]{1,3}"),
    "H": ("hour", "[0-9]{1,2}"),
    "M": ("minute", "[0-9]{1,2}"),
    "S": ("second", "[0-9]{1,2}"),
    "z": ("offset", "[+-][0-9]{4}"),
    "a": ("weekday", "|".join((*WEEKDAYS, *(s[:3] for s in WEEKDAYS)))),
    "A": ("weekday", "|".join((*WEEKDAYS, *(s[:3] for s in WEEKDAYS)))),
    "b": ("monthname", "|".join((*MONTHS, *(s[:3] for s in MONTHS)))),
    "B": ("monthname", "|".join((*MONTHS, *(s[:3] for s in MONTHS)))),
    "h": ("monthname", "|".join((*MONTHS, *(s[:3] for s in MONTHS)))),
}
_PARSE_TOKEN = re.compile(r"%[\s\S]|%|[ \t\r\n\v\f]+|[^% \t\r\n\v\f]+")


def _parse_pattern(pattern, composite=False):
    if pattern is None:
        return None
    parts, fields = [], set()
    for token in _PARSE_TOKEN.findall(pattern):
        code = token[1:] if token.startswith("%") else None
        if code in _PARSE_FIELDS:
            key, rx = _PARSE_FIELDS[code]
            if key in fields:
                raise NotSupported("as.Date() with repeated format fields")
            fields.add(key)
            parts.append((key, re.compile(r"\s*(" + rx + ")", re.ASCII | re.IGNORECASE)))
        elif code in ("F", "R", "T"):
            extra = _parse_pattern(_COMPOSITES[code], composite=True)
            if any(key in fields for key, _ in extra):
                raise NotSupported("as.Date() with repeated format fields")
            fields.update(key for key, _ in extra if key is not None)
            parts.extend(extra)
        elif code in ("n", "t") or token.isspace() and token.isascii():
            parts.append((None, _SPACE))
        elif code == "%":
            parts.append((None, "%"))
        elif code is None:
            parts.append((None, token))
        else:
            raise NotSupported("as.Date() format directive " + token)
    if not composite and (not fields.intersection(("year", "shortyear")) or
                          not ("yearday" in fields or "day" in fields and fields.intersection(("month", "monthname")))):
        raise NotSupported("as.Date() with a format that depends on the current date")
    return parts


_SPACE = re.compile(r"\s*", re.ASCII)


def _read_date(s, pattern, invalid_yeardays):
    if s is None or pattern is None:
        return None
    fields = {}
    pos = 0
    for key, part in pattern:
        if isinstance(part, str):
            if not s.startswith(part, pos):
                return None
            pos += len(part)
        else:
            match = part.match(s, pos)
            if match is None:
                return None
            pos = match.end()
            if key is not None:
                fields[key] = match[1]
    if "year" in fields:
        year = int(fields["year"])
    elif "shortyear" in fields:
        y = int(fields["shortyear"])
        year = (2000 if y <= 68 else 1900) + y
    else:
        return None
    try:
        if "yearday" in fields:
            yd = int(fields["yearday"])
            start = _days(year, 1, 1)
            if yd > _days(year + 1, 1, 1) - start:
                invalid_yeardays.append((yd, year))
                return None
            if yd == 0:
                return None
            day = start + yd - 1
        else:
            if "day" not in fields:
                return None
            if "month" in fields:
                month = int(fields["month"])
            elif "monthname" in fields:
                month = strings.MONTH_ABB.data.index(fields["monthname"][:3].title()) + 1
            else:
                return None
            day = _days(year, month, int(fields["day"]))
    except ValueError:
        return None
    hour, minute, second = (int(fields.get(k, "0")) for k in ("hour", "minute", "second"))
    if hour > 24 or minute > 59 or second > 60 or hour == 24 and (minute or second):
        return None
    # A leap second stays on its civil date. An explicit UTC offset can move
    # midnight into the preceding or following UTC day.
    offset = fields.get("offset", "+0000")
    oh, om = int(offset[1:3]), int(offset[3:])
    if oh > 14 or om > 59 or oh == 14 and om > 0:
        raise NotSupported("as.Date() with this UTC offset")
    minutes = 60 * hour + minute + (1 if offset[0] == "-" else -1) * (60 * oh + om)
    return day + minutes // 1440


def _patterns(v, what, allow_na=False):
    if not isinstance(v, RVector) or v.type != "character" or not v.data or not allow_na and any(s is None for s in v.data):
        raise NotSupported(what + " with a missing or non-character format")
    return v.data


def _bad_date(origin=False):
    frames = (Shortened("as.Date ... as.Date.numeric"),) if origin else ()
    err = RError("character string is not in a standard unambiguous format", Lang(sym("charToDate"), [(None, sym("x"))]))
    err.frames = (*frames, "as.Date", "as.Date.character", "charToDate")
    return err


def _character_dates(sess, x, patterns, tries, optional, origin=False):
    from . import vecops
    formats = tries if patterns is None else patterns
    with mem.reserve(len(formats), "list", extra_bytes=128 * sum(len(s) for s in formats if s is not None)):
        invalid_yeardays = []

        def read(s, pattern):
            day = _read_date(s, pattern, invalid_yeardays)
            if len(invalid_yeardays) > 1:
                raise NotSupported("as.Date() producing several invalid day-of-year warnings")
            return None if day is None else float(day)

        if patterns is None:
            first = next((s for s in x.data if s is not None), None)
            with mem.reserve(len(x.data), "double"):
                if first is None:
                    return _date(dbl([None] * len(x.data), x.attrs))
                for pattern in tries:
                    parsed = _parse_pattern(pattern)
                    good = read(first, parsed)
                    if invalid_yeardays:
                        raise NotSupported("as.Date(tryFormats =) with an invalid day of year")
                    if good is not None:
                        return _date(dbl([read(s, parsed) for s in x.data], x.attrs))
                if optional:
                    return _date(dbl([None] * len(x.data), x.attrs))
                raise _bad_date(origin)
        if not x.data:
            return _date(dbl([], x.attrs))
        parsed = [_parse_pattern(pattern) for pattern in patterns]
        n = max(len(x.data), len(parsed))
        names = fmt.names_of(x)
        with mem.reserve(n, "double", *([(n, "character")] if names is not None else [])):
            out = [read(x.data[i % len(x.data)], parsed[i % len(parsed)]) for i in range(n)]
            if invalid_yeardays:
                yd, year = invalid_yeardays[0]
                where = Lang(sym("strptime"), [(None, sym("x")), (None, sym("format")), ("tz", chr_(["GMT"]))])
                sess.warn("day-of-year %d in year %d is invalid" % (yd, year), where)
            return _date(vecops._with("double", out, [names.data[i % len(x.data)] for i in range(n)] if names else None))


def as_date(sess, call, args):
    from . import vecops
    x = _arg(args, "x")
    if _is_date(x):
        return x
    if x is NULL:
        return _date(dbl([]))
    if not isinstance(x, RVector) or set(x.attrs or {}) - {"names"}:
        raise NotSupported("as.Date() of this kind of value")
    origin, pattern = _arg(args, "origin"), _arg(args, "format")
    tries, optional = _arg(args, "tryFormats"), _arg(args, "optional")
    if any(name not in ("x", "origin", "format", "tryFormats", "optional") for name, _ in args):
        raise NotSupported("as.Date() with additional arguments")
    if x.type == "character":
        patterns = None if pattern is None else _patterns(pattern, "as.Date()", allow_na=True)
        try_formats = TRY_FORMATS if tries is None else _patterns(tries, "as.Date(tryFormats =)")
        return _character_dates(sess, x, patterns, try_formats, vecops._flag(optional, "optional", call))
    if x.type == "logical" and all(e is None for e in x.data):
        with mem.reserve(len(x.data), "double"):
            return _date(dbl(list(x.data), x.attrs))
    if x.type in NUMERIC and pattern is not None and origin is None and not any(name == "format" for name, _ in call.args):
        origin, pattern = pattern, None
    if x.type not in NUMERIC or pattern is not None or tries is not None or optional is not None:
        raise NotSupported("as.Date() for this type or these arguments")
    if origin is None:
        return _date(x)
    if isinstance(origin, RVector) and origin.type == "character":
        origin = _character_dates(sess, origin, None, TRY_FORMATS, False, origin=True)
    if not _is_date(origin) and not (isinstance(origin, RVector) and origin.type in NUMERIC and not origin.attrs):
        raise NotSupported("as.Date() with this origin")
    from .base import arith
    return _date(arith(sess, _op_call("+"), [(None, bare(origin)), (None, x)]))


_FORMAT_TOKEN = re.compile(r"%(?:OS[0-9]?|[EO][A-Za-z]|[_0^#-]?[0-9]*[A-Za-z%])|%|[^%]+")
_COMPOSITES = {"c": "%a %b %e %T %Y", "D": "%m/%d/%y", "F": "%Y-%m-%d",
               "r": "%I:%M:%S %p", "R": "%H:%M", "T": "%H:%M:%S", "x": "%D", "X": "%T"}
_TIME = {"H": "00", "I": "12", "k": " 0", "l": "12", "M": "00", "S": "00", "p": "AM",
         "P": "am", "z": "+0000", "n": "\n", "t": "\t", "%": "%"}
# the fields that are text, not numbers
_TEXT_CODES = frozenset("aAbBhpPZnt%")
_PAD = {"d": 2, "e": 2, "g": 2, "j": 3, "m": 2, "U": 2, "V": 2, "W": 2, "y": 2}
_DIRECTIVE = re.compile(r"%([_0^#-]?)([0-9]*)([A-Za-z%])")


def _fields(d, year, day, zone):
    first = datetime.date(d.year, 1, 1)
    yd = (d - first).days
    iy, iw, wd = d.isocalendar()
    weekday, month = WEEKDAYS[wd - 1], MONTHS[d.month - 1]
    return {**_TIME, "A": weekday, "a": weekday[:3], "B": month, "b": month[:3], "h": month[:3],
            "C": year // 100, "d": d.day, "e": d.day, "G": iy + year - d.year, "g": iy % 100,
            "j": yd + 1, "m": d.month, "s": day * 86400, "u": wd, "w": wd % 7,
            "U": (yd + 7 - wd % 7) // 7, "V": iw, "W": (yd + 8 - wd) // 7,
            "y": year % 100, "Y": year, "Z": zone}


def _format_pieces(pattern, fields):
    pieces = []
    for token in _FORMAT_TOKEN.finditer(pattern):
        a, b = token.span()
        if pattern[a] != "%":
            pieces.append((pattern, a, b))
            continue
        directive = token.group()
        if directive.startswith("%OS"):
            places = min(6, int(directive[3:])) if directive[3:] else 0
            pieces.append("00" + ("." + "0" * places if places else ""))
            continue
        if len(directive) == 3 and directive[1] in "EO":
            if directive[2] not in ("cCxXyY" if directive[1] == "E" else "deHImMSuUVwWy"):
                raise NotSupported("Date format directive " + directive)
            directive = "%" + directive[2]
        match = _DIRECTIVE.fullmatch(directive)
        if match is None:
            pieces.append(directive)
            continue
        flag, width, code = match.groups()
        if code in _COMPOSITES:
            if flag or width:
                raise NotSupported("Date format flags or width on " + code)
            pieces.extend(_format_pieces(_COMPOSITES[code], fields))
        elif code not in fields:
            if flag or width:
                raise NotSupported("Date format directive " + directive)
            pieces.append(directive)
        else:
            s = str(fields[code])
            if flag == "^":
                s = s.upper()
            elif flag == "#":
                s = s.lower() if code in ("p", "Z") else s.upper()
            if code == "z" and width:
                raise NotSupported("Date format width on %z")
            # (a text field pads with spaces, under "-" too, unless the flag is "0": R 4.5.3, "%-4%" is "   %")
            text = code in _TEXT_CODES
            fill = ("0" if flag == "0" else " ") if text else " " if flag == "_" or (not flag and code == "e") else "0"
            w = _PAD.get(code, 0) if not width else _field_width(width)
            if (flag != "-" or text) and w > len(s):
                if fill == "0" and s.startswith("-"):
                    pieces.append("-")
                    s = s[1:]
                    w -= 1
                pieces.append((w - len(s), fill))
            pieces.append(s)
    return pieces


def _field_width(width):
    # A field larger than the whole budget is rejected by the reservation.
    width = width.lstrip("0")
    if len(width) <= len(str(mem.SMALL_BYTES)):
        return int(width or "0")
    available, unmeasured = mem._allowance()
    cap = (mem.UNMEASURED_OPERATION_BYTES if unmeasured is not None else available) + 1
    return cap if len(width) > len(str(cap)) else int(width)


def _formatted(x, patterns, zone="UTC", names=True, printer=None, na_text=None):
    if x.type == "complex":
        # (a complex Date, from arithmetic with a complex value: R formats its real parts with a warning,
        # as.Date(0) + 1i prints "1970-01-01"; refused before any output, never a host error.  Only NAs are NA)
        if any(e is not None for e in x.data):
            raise NotSupported("formatting a complex Date")
        # (the same NAs, read as doubles: no copy)
        x = RVector("double", x.data, x.attrs)
    nm = one_extent_names(x) if names else None
    if not x.data:
        return chr_([], {"names": nm} if nm is not None else None)
    n = max(len(x.data), len(patterns))

    def pieces(i):
        day = x.data[i % len(x.data)]
        if day is None:
            return None if na_text is None else [na_text]
        if not math.isfinite(day):
            return [fmt._special(day)]
        d, year = _parts(day)
        if not MIN_YEAR <= year <= MAX_YEAR:
            return None if na_text is None else [na_text]
        return _format_pieces(patterns[i % len(patterns)] or DEFAULT_FORMAT,
                              _fields(d, year, math.floor(day), zone))

    with mem.reserve(0, "character", *([(n, "character")] if nm is not None and n != len(x.data) else []),
                     extra_bytes=128 * max(map(len, patterns))):
        held, build = strings._built(n, pieces)
        with held:
            attrs = None
            if nm is not None:
                attrs = {"names": nm if n == len(x.data) else chr_([nm.data[i % len(x.data)] for i in range(n)])}
            out = chr_(build(), attrs)
            if printer is not None:
                printer(out)
            return out


def writable(day):
    """Whether a day (or NA) has a date's text: NA, an infinity, or a day in the years R writes."""
    if day is None:
        return True
    if isinstance(day, complex):
        raise NotSupported("formatting a complex Date")
    if not math.isfinite(day):
        return True
    year = _parts(day)[1]
    if MAX_YEAR < year <= MAX_YEAR + 1900:
        # (R 4.5.3 errors here, as.character(as.Date(784351576777)) is "invalid format '%d'"; later days keep the
        # number's text)
        raise NotSupported("the text of a Date just past the last year R writes")
    return MIN_YEAR <= year <= MAX_YEAR


def year_before_first(day):
    """A day in the year just before the first one R writes has the text "NA-%m-%d" there (R 4.5.3,
    as.character(as.Date(-784352321872)) is "NA-01-01"); None for any other day."""
    if day is None or not math.isfinite(day):
        return None
    d, year = _parts(day)
    return "NA-%02d-%02d" % (d.month, d.day) if year == MIN_YEAR - 1 else None


def as_character(x):
    return _formatted(x, ("",), names=False)


def text_of(v):
    """A Date's text as as.character() gives it, R 4.5.3: paste(as.Date(0)) is "1970-01-01"; a day outside the years
    a date can be written in keeps the number's text (as.Date(1e12) is "1e+12"), one in the year just before the
    first is "NA-%m-%d", and one just past the last is refused (R errors)."""
    from .base import coerce
    if all(writable(e) for e in v.data):
        return as_character(v).data
    plain = coerce(RVector(v.type, v.data), "character")
    dated = as_character(RVector(v.type, [e if writable(e) else None for e in v.data], {"class": v.attrs["class"]})).data
    return [d if writable(e) else year_before_first(e) or p for e, d, p in zip(v.data, dated, plain)]


def format_date(sess, call, args):
    x = _arg(args, "x")
    fmt_arg = _arg(args, "format")
    tz_arg = _arg(args, "tz")
    if call.fn.name == "format":
        # format's default method matches its second positional argument to trim.
        if fmt_arg is None:
            fmt_arg = next((v for ((original, _), (name, v)) in zip(call.args, args)
                            if original is None and name == "trim"), None)
    allowed = ("x", "format", "tz") if call.fn.name == "strftime" else ("x", "format", "trim")
    if not _is_date(x) or any(name not in allowed for name, _ in args):
        raise NotSupported(call.fn.name + "() of this value or with these arguments")
    zone = "UTC" if tz_arg is None else strings._string1(tz_arg, "strftime(tz =)", call) or "UTC"
    if zone not in ("UTC", "GMT"):
        raise NotSupported("strftime() with a time zone other than UTC or GMT")
    patterns = ("",) if fmt_arg is None else _patterns(fmt_arg, call.fn.name + "()")
    return _formatted(x, patterns, zone)


def calendar_name(sess, call, args):
    from . import vecops
    x = _arg(args, "x")
    if not _is_date(x):
        raise NotSupported(call.fn.name + "() of a non-Date value")
    short = vecops._flag(_arg(args, "abbreviate"), "abbreviate", call)
    code = ("%b" if short else "%B") if call.fn.name == "months" else ("%a" if short else "%A")
    return _formatted(x, (code,))


def print_value(x, write, opts, quote=True):
    from .base import _print_reservation
    if _is_date(x):
        if not x.data:
            write("Date of length 0\n")
            return
        def print_dates(out):
            with _print_reservation(out):
                fmt.print_value(out, write, opts, quote=quote)

        # (a one-dimensional array's dimnames are its names, as names() reads them: as.Date(0) + table(c("a", "b"))
        # prints a and b over its dates, R 4.5.3)
        from .access import names_or_1d
        nm = names_or_1d(x) if x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) == 1 else None
        shown = RVector(x.type, x.data, {"names": nm}) if isinstance(nm, RVector) and nm.type == "character" else x
        _formatted(shown, ("",), printer=print_dates, na_text=None if quote else "<NA>")
    elif has_class(x, "difftime"):
        unit = x.attrs["units"].data[0]
        if not x.data:
            write("difftime of length 0\n")
            return
        # (with its dim: a matrix of differences prints as a matrix, R 4.5.3)
        with _print_reservation(_unclassed(x)):
            # (a one-cell matrix prints as a matrix, R 4.5.3)
            if len(x.data) == 1 and "dim" not in x.attrs:
                write("Time difference of %s %s\n" % (fmt.format_real(x.data, opts.digits, opts.scipen)[0], unit))
            else:
                shown, heading = _unclassed(x), None
                dim, dimnames = x.attrs.get("dim"), x.attrs.get("dimnames")
                if dim is not None and len(dim.data) == 1 and isinstance(dimnames, RList) and dimnames.attrs \
                        and "names" in dimnames.attrs and dimnames.data[0] is not NULL:
                    # (one extent with named dimnames, such as d - d of Dates made from a table: the dimnames' name
                    # on its own line, blank for "", then the labelled differences, R 4.5.3)
                    heading = dimnames.attrs["names"].data[0] or ""
                    shown = RVector(shown.type, shown.data, {"names": dimnames.data[0]})
                if not _printable(shown):
                    raise NotSupported("printing these time differences")
                write("Time differences in " + unit + "\n")
                if heading is not None:
                    write(heading + "\n")
                fmt.print_value(shown, write, opts)
    else:
        # (Julian days: the numbers, as a matrix when they have a dim, then their origin, R 4.5.3)
        out = RVector(x.type, x.data, {k: a for k, a in x.attrs.items() if k != "origin"} or None)
        with _print_reservation(out):
            if fmt.print_value(out, write, opts) is None:
                raise NotSupported("printing these Julian days")
        write('attr(,"origin")\n')
        origin = x.attrs["origin"]
        if _is_date(origin):
            print_value(origin, write, opts)
        else:
            with _print_reservation(origin):
                fmt.print_value(origin, write, opts)


def _printable(v):
    """Whether fmt.print_value prints v rather than giving None: a vector with no attribute but names, a matrix,
    or an array without named dimnames, of one extent or a short one of three and more."""
    from .arrays import MAX_PRINT
    attrs = v.attrs or {}
    if "dim" not in attrs:
        return set(attrs) <= {"names"}
    dims = attrs["dim"].data
    if not set(attrs) <= {"dim", "dimnames"}:
        return False
    if len(dims) == 2:
        return True
    dimnames = attrs.get("dimnames")
    if dimnames is not None and dimnames.attrs and "names" in dimnames.attrs:
        return False
    return len(dims) == 1 or not (any(d == 0 for d in dims[2:]) or len(v.data) > MAX_PRINT)


def _op_call(op, left="e1", right="e2"):
    return Lang(sym(op), [(None, Lang(sym("unclass"), [(None, sym(left))])),
                          (None, Lang(sym("unclass"), [(None, sym(right))]))])


# the calls R 4.5.3 names in a Date operator's errors and warnings: +.Date's unclass(e1) + unclass(e2), -.Date's
# unclass(as.Date(e1)) - e2 for a number, and difftime's unclass(time1) - unclass(time2)
_MINUS_NUMBER = Lang(sym("-"), [(None, Lang(sym("unclass"), [(None, Lang(sym("as.Date"), [(None, sym("e1"))]))])),
                                (None, sym("e2"))])


def _framed(err, *frames):
    """An error from inside a Date method, under its frames on Rscript's "Calls:" line."""
    err.frames = list(frames) + list(err.frames or [])
    return err


def arithmetic(sess, call, args):
    from .base import arith
    op = call.fn.name
    name = op + ".Date"
    x = args[0][1]
    if op not in ("+", "-"):
        # (Ops.Date's error, R 4.5.3: as.Date(0) * 2 is "* not defined for "Date" objects")
        raise _method(call, "Ops.Date", '%s%s not defined for "Date" objects' % ("unary " if len(args) == 1 else "", op))
    if len(args) == 1:
        if op == "+":
            # (+.Date gives a unary + its operand, R 4.5.3)
            return x
        raise _method(call, name, 'unary %s is not defined for "Date" objects' % op)
    y = args[1][1]
    if has_class(x, "difftime") or has_class(y, "difftime"):
        raise NotSupported("arithmetic mixing Date and difftime values")
    if op == "+" and _is_date(x) and _is_date(y):
        raise _method(call, name, 'binary %s is not defined for "Date" objects' % op)
    if op == "-" and not _is_date(x):
        raise _method(call, name, 'can only subtract from "Date" objects')
    if any(has_class(v, "factor") for v in (x, y)):
        # (R 4.5.3 finds both -.Date and Ops.factor, warns of incompatible methods and does the internal arithmetic,
        # keeping both operands' attributes: as.Date(0) - factor("a") is "1969-12-31"; refused until that is fitted)
        raise NotSupported("Date arithmetic with a factor")
    if op == "-" and not _is_date(y) and isinstance(y, RVector) and y.attrs and "class" in y.attrs:
        # (-.Date subtracts only plain numbers: a table or I(1) is its error, R 4.5.3)
        raise _method(call, name, 'can only subtract numbers from "Date" objects')
    if op == "-" and _is_date(y):
        within = Lang(sym("difftime"), [(None, sym("e1")), (None, sym("e2")), ("units", chr_(["days"]))])
        return _in_unit(_seconds_between(sess, x, y, within, name, "difftime"), "days")
    if any(_named_array(v) for v in (x, y)):
        # (R 4.5.3 keeps a Date array's element names through + but not through -; not fitted yet)
        raise NotSupported("Date arithmetic on an array with element names")
    # (R 4.5.3: the operation runs inside .Date(), under name -> .Date; an error the operation reports without a call
    # is .Date's)
    inner = _MINUS_NUMBER if op == "-" else _op_call(op)
    try:
        out = arith(sess, inner, [(None, _unclassed(x)), (None, _unclassed(y))])
    except RError as err:
        if err.call is None:
            err.call = Lang(sym(".Date"), [(None, inner)])
        raise _framed(err, name, ".Date")
    return _date(_recycled_names(out, x, y))


def _recycled_names(out, x, y):
    """out without names when a one-cell array was recycled over a longer vector: R 4.5.3 keeps none on a Date
    result, c(a = 1L, b = 2L) + (d + matrix(1L)) included, though plain integers would keep them; unless complex
    arithmetic coerced the vector, whose copy keeps its names (as.Date(c(a = 0L, b = 1L)) + matrix(1i) is named)."""
    def cell(v):
        return isinstance(v, RVector) and v.attrs is not None and "dim" in v.attrs and len(v.data) == 1
    vector = y if cell(x) and len(y.data) > 1 else x if cell(y) and len(x.data) > 1 else None
    if vector is None or not (out.attrs and "names" in out.attrs):
        return out
    if out.type == "complex" and vector.type != "complex":
        return out
    return RVector(out.type, out.data, {k: v for k, v in out.attrs.items() if k != "names"} or None)


def comparison(sess, call, args):
    from .base import compare
    vals = [v for _, v in args]
    if any(has_class(v, "difftime") for v in vals):
        raise NotSupported("comparison mixing Date and difftime values")
    for i, v in enumerate(vals):
        if isinstance(v, RVector) and v.type == "character":
            vals[i] = as_date(sess, call, [("x", v)])
    # (R 4.5.3: Ops.Date's NextMethod runs the default method, named with the arguments as written in warnings and
    # errors, `<.default`(d, m); an error R reports without a call is NextMethod's, under Ops.Date -> NextMethod)
    default = Lang(sym(call.fn.name + ".default"), call.args)
    try:
        return compare(sess, default, [(None, _unclassed(v)) for v in vals], op=call.fn.name)
    except RError as err:
        if err.call is None:
            err.call = Lang(sym("NextMethod"), [(None, sym(".Generic"))])
        raise _framed(err, "Ops.Date", "NextMethod")


def difftime(sess, call, args):
    from . import vecops
    from .base import arith
    x, y = _arg(args, "time1"), _arg(args, "time2")
    tz = _arg(args, "tz")
    if not _is_date(x) or not _is_date(y) or tz is not None and strings._string1(tz, "difftime(tz =)", call) not in ("", "UTC"):
        raise NotSupported("difftime() outside UTC Date operands")
    u = _arg(args, "units")
    unit = "auto" if u is None else strings._string1(u, "difftime(units =)", call)
    out = _seconds_between(sess, x, y, call, "difftime")
    least = min((abs(e) for e in out.data if not vecops._is_na(e)), default=0)
    matches = [name for name in ("auto", *UNIT_SECONDS) if name.startswith(unit)] if unit else []
    if len(matches) != 1:
        raise NotSupported("difftime() with these units")
    unit = matches[0]
    if unit == "auto":
        unit = next(name for name in ("days", "hours", "mins", "secs") if least >= UNIT_SECONDS[name] or name == "secs")
    return _in_unit(out, unit)


def _seconds(x):
    """A Date's days as seconds, doubles (R's as.POSIXct of a Date)."""
    with mem.reserve(len(x.data), "double"):
        return dbl([None if e is None else e * 86400. for e in x.data], _unclassed(x).attrs)


def _seconds_between(sess, x, y, within=None, *frames):
    """time1 - time2 in seconds: each Date converted to seconds first, then subtracted, in doubles (R 4.5.3:
    difftime(x + 1/1440, x) is exactly 1 mins, and integer Dates' differences don't overflow); its errors under
    frames, those the subtraction reports without a call in within (difftime's call)."""
    from .base import arith
    try:
        out = arith(sess, _op_call("-", "time1", "time2"), [(None, _seconds(x)), (None, _seconds(y))])
    except RError as err:
        if err.call is None:
            err.call = within
        raise _framed(err, *frames)
    # (as for arithmetic: no names after a one-cell array is recycled, R 4.5.3)
    return _recycled_names(out, x, y)


def _in_unit(secs, unit):
    """A difference in seconds as a difftime in unit, divided by the unit's seconds."""
    with mem.reserve(len(secs.data), "double"):
        k = float(UNIT_SECONDS[unit])
        data = [None if e is None else e / k for e in secs.data]
        return _duration(dbl(data, secs.attrs), unit)


def units(sess, call, args):
    x = _arg(args, "x")
    if not has_class(x, "difftime"):
        raise NotSupported("units() of a non-difftime value")
    return x.attrs["units"]


def julian(sess, call, args):
    from .base import arith
    x = _arg(args, "x")
    origin = _arg(args, "origin")
    if origin is None:
        origin = _date(dbl([0.]))
    if not _is_date(x) or not isinstance(origin, RVector) or origin.type not in NUMERIC:
        raise NotSupported("julian() with this value or origin")
    if len(origin.data) != 1:
        raise _method(call, "julian.Date", "'origin' must be of length 1", "julian", "julian.Date")
    if _named_array(x):
        # (R 4.5.3 keeps both the dim and the element names; not fitted yet)
        raise NotSupported("julian() of a Date array with element names")
    # (with x's names, dim and dimnames: julian() of a Date matrix is a matrix, R 4.5.3)
    out = arith(sess, _op_call("-"), [(None, _unclassed(x)), (None, bare(origin))])
    return RVector(out.type, out.data, {**(out.attrs or {}), "origin": origin})


def diff(sess, call, args):
    from . import vecops
    x = _arg(args, "x")
    if _is_date(x):
        # (in seconds, as difftime: doubles, so integer Dates don't overflow, R 4.5.3)
        out = vecops.diff(sess, call, [(name, _seconds(v) if name == "x" else v) for name, v in args])
        return _in_unit(out, "days")
    out = vecops.diff(sess, call, [(name, bare(v) if name == "x" else v) for name, v in args])
    return restore(out, x)


def _date_operands(sess, call, args, is_data):
    for name, v in args:
        if is_data(name) and v is not NULL and not _is_date(v):
            v = as_date(sess, call, [("x", v)])
        yield name, bare(v)


def combine_dates(sess, call, args):
    from .base import combine
    if _is_date(args[0][1]):
        if any(name == "use.names" for name, _ in args):
            # (c.Date has no use.names formal, so R takes it as one more date: as.numeric(c(as.Date(0),
            # use.names = 1)) is 0 1, R 4.5.3; refused rather than read as base c()'s control)
            raise NotSupported("c() of Dates with use.names =")
        return _date(combine(sess, call, list(_date_operands(sess, call, args, lambda _: True))))
    return combine(sess, call, [(name, bare(v)) for name, v in args])


def extreme(sess, call, args, which):
    """max() or min() whose first value is a Date: the plain extreme of the values with the Date's class, as
    Summary.Date gives it, R 4.5.3 (max(as.Date(0:2)) is "1970-01-03", max(as.Date(0), matrix(1:4, 2)) the Date 4,
    max(as.Date(0L:1L), NA) an integer Date); of no values at all max.default's -Inf and its warning.  A string or a
    complex value among them is refused (max(as.Date(0), "1970-01-05") is NA in R; complex is max.default's error)."""
    from .summary import _extreme

    def is_data(name):
        return name != "na.rm"

    if any(is_data(name) and v is not NULL and not isinstance(v, RVector) for name, v in args):
        # (a function or a formula among the values: max.default's own error, as on track/r)
        return _extreme(sess, call, args, which)
    data = [(name, bare(v) if isinstance(v, RVector) else v) for name, v in args]
    for name, v in data:
        if is_data(name) and isinstance(v, RVector) and v.type in ("character", "complex"):
            raise NotSupported("%s() of a Date and a %s value" % (which, v.type))
    where = call
    if not any(isinstance(v, RVector) and v.data for name, v in data if is_data(name)):
        # (the warning is max.default's, under the values as NextMethod passes them: max.default(numeric(0),
        # NULL, na.rm = FALSE))
        na_rm = next((v for name, v in data if not is_data(name)), RVector("logical", [False]))
        empty = {"double": "numeric", "integer": "integer", "logical": "logical"}

        def written(v):
            # (an empty vector as R writes it, numeric(0); NULL as itself)
            return v if v is NULL or v.type not in empty else Lang(sym(empty[v.type]), [(None, dbl([0]))])
        where = Lang(sym(which + ".default"),
                     [(name, written(v)) for name, v in data if is_data(name)] + [("na.rm", na_rm)])
    out = _extreme(sess, where, data, which)
    return restore(out, next(v for name, v in args if is_data(name)))


def first_is_date(args, controls=("na.rm",)):
    """Whether the first value among args (not a control such as na.rm) is a Date: Summary dispatches on it."""
    return _is_date(next((v for name, v in args if name not in controls), NULL))


def range_(sess, call, args):
    from . import vecops
    def is_data(name):
        return name not in ("na.rm", "finite")

    first = next(v for name, v in args if is_data(name))
    if _is_date(first):
        return _date(vecops.range_(sess, call, list(_date_operands(sess, call, args, is_data))))
    return vecops.range_(sess, call, [(name, bare(v)) for name, v in args])



_SEQ_UNITS = ("days", "weeks", "months", "quarters", "years")


def _seq_by_string(sess, by, call, error):
    """seq.Date's by as a string: a unit, or a count, one space and a unit; the unit may be any beginning only it has
    ("mon", "w").  Returns the count and the unit's name (R 4.5.3)."""
    from .rare import first_number
    s = by.data[0]
    parts = None if s is None else s.split(" ")
    if parts and len(parts) > 1 and not parts[-1]:
        parts.pop()
    if parts is not None and (not s or len(parts) > 2):
        raise error("invalid 'by' string")
    unit = None if parts is None or not parts[-1] else [u for u in _SEQ_UNITS if u.startswith(parts[-1])]
    if not unit:
        raise error("invalid string for 'by'")
    unit = unit[0][:-1]
    if len(parts) == 1:
        return 1, unit
    where = Lang(sym("seq.Date"), written_args(call))
    if unit not in ("day", "week"):
        # (by months or years R's warning and error name a call inside its own code)
        where, error = None, plain_error
    count = first_number(sess, RVector("character", [parts[0]]), where)
    if count is not None and abs(count) >= 2147483648:
        sess.warn("NAs introduced by coercion to integer range", where)
        count = None
    if count is None:
        raise error("'by' is NA")
    # (a fractional count is truncated: "1.5 days" steps by 1 and "2.7 weeks" by 14, R 4.5.3)
    count = math.trunc(count)
    if unit == "week" and abs(count * 7) > 2147483647:
        # (weeks are days times 7 in integers: R 4.5.3, by = "306783379 weeks" overflows to NA)
        from .parse import parse
        sess.warn("NAs produced by integer overflow", parse("by * as.integer(by2[1L])")[0])
        raise error("'by' is NA")
    return count, unit


def seq(sess, call, args):
    """seq.Date (R 4.5.3): by's length is checked, then how many of from, to and a length are given, by's value, the
    length and the ends."""
    from . import seqs

    def error(message):
        return _method(call, "seq.Date", message, "seq", "seq.Date")

    a, b, by = (_arg(args, name) for name in ("from", "to", "by"))
    length, along = _arg(args, "length.out"), _arg(args, "along.with")
    n = None
    if along is not None:
        n = seqrep._len_of(along)
        if n is None:
            raise NotSupported("seq(along.with =) of this kind of value")
    elif length is not None and length is not NULL:
        if not isinstance(length, RVector) or length.type not in seqs.ORDER:
            raise NotSupported("seq.Date(length.out =) of this kind of value")
        if len(length.data) != 1:
            raise error("'length.out' must be of length 1")
        n = length.data[0]
        n = math.nan if n is None else n
    ends = [(v, what) for v, what in ((a, "from"), (b, "to")) if v is not None]
    if by is None and not ends:
        raise error("without 'by', at least one of 'to' and 'from' must be specified")
    if by is None and len(ends) == 1 and n is None:
        raise error("without 'by', when one of 'to', 'from' is missing, 'length.out' / 'along.with' must be specified")
    months = unit = None
    if by is not None:
        size = seqrep._len_of(by)
        if size is None:
            raise NotSupported("seq.Date(by =) of this kind of value")
        if size != 1:
            raise error("'by' must be of length 1")
        if len(ends) + (n is not None) != 2:
            raise error("given 'by', exactly two of 'to', 'from' and 'length.out' / 'along.with' must be specified")
        if isinstance(by, RVector) and by.type == "character" and not (by.attrs and "class" in by.attrs):
            count, unit = _seq_by_string(sess, by, call, error)
            if unit in ("day", "week"):
                by = RVector("integer", [count * (7 if unit == "week" else 1)])
            else:
                # (a quarter is 3 months, R 4.5.3: from 2020-01-31 by "quarter" is 2020-05-01 next, as by "3 months")
                months = count * {"month": 1, "quarter": 3, "year": 12}[unit]
        else:
            timed = has_class(by, "difftime")
            if not isinstance(by, RVector) or by.type not in ("integer", "double") or not timed and by.attrs and \
                    "class" in by.attrs:
                raise error("invalid mode for 'by'")
            if timed and list(by.attrs["units"].data) != ["days"]:
                raise NotSupported("seq.Date(by =) of a difftime not in days")
            if by.data[0] is None or by.data[0] != by.data[0]:
                raise error("'by' is NA")
            by = RVector(by.type, list(by.data))
    for v, what in ends:
        # (a number is its day: R 4.5.3, seq(as.Date(1), 5) is five dates)
        if v is not NULL and not (_is_date(v) or isinstance(v, RVector) and not (v.attrs and "class" in v.attrs)
                                  and (v.type in ("integer", "double") or v.type == "logical" and v.data == [None])):
            raise NotSupported("seq.Date() with a %s of this kind" % what)
        if v is NULL or len(v.data) != 1:
            if n is not None:
                raise NotSupported("seq.Date(length.out =) with a %s of other than one date" % what)
            raise plain_error("'%s' must be of length 1" % what)
        if months is not None and not _is_date(v):
            raise NotSupported("seq.Date() in months to a number")
    if n is not None:
        # (the length is checked before the ends' values, and none needs no checks)
        if not math.isfinite(n):
            raise plain_error("'length.out' must be a finite number")
        if along is None:
            seqs.unrounded(length)
        n = math.ceil(n)
        if n < 0:
            raise plain_error("'length.out' must be a non-negative number")
        if n == 0:
            if months is not None:
                raise plain_error("zero-length component [[%d]] in non-empty \"POSIXlt\" structure"
                                  % (6 if unit == "year" else 5))
            return _date(RVector("integer", []))
    for v, what in ends:
        if v.data[0] is None or not math.isfinite(v.data[0]):
            if by is None and v.data[0] is not None and v.data[0] == v.data[0]:
                raise NotSupported("seq.Date() with an infinite end and no by")
            # (with neither by nor from, R 4.5.3 names from, which it works out from to)
            raise plain_error("'%s' must be a finite number" % ("from" if by is None and a is None else what))
    if n is not None and n > seqs.LONGEST:
        raise plain_error("result would be too long a vector")
    if months is not None:
        return _calendar_seq(a, b, months, n, unit)
    if by is None:
        # (whole days, truncated toward zero, as integers)
        a, b = (None if v is None else RVector("integer", [int(v.data[0])]) for v in (a, b))
        if any(v is not None and abs(v.data[0]) > 2147483647 for v in (a, b)):
            raise NotSupported("seq.Date() with an end past the integer range")
        if n is None:
            a, b = a.data[0], b.data[0]
            with mem.reserve(abs(b - a) + 1, "integer"):
                return _date(RVector("integer", list(range(a, b + 1) if b >= a else range(a, b - 1, -1))))
        out = seqs._seq_length(a, b, None, None, n, call)
        return _date(out)
    s = by.data[0]
    if n is not None:
        if math.isinf(s):
            raise plain_error("'by' must be a finite number")
        end = a if a is not None else b
        x = end.data[0]
        far = x + (n - 1) * s if b is None else x - (n - 1) * s
        out = seqs._seq_length(None if a is None else bare(a), None if b is None else bare(b), by, None, n, call)
        out.attrs = None
        # (integers when every one is a whole number that fits, the lowest of which is NA: R 4.5.3)
        if _is_whole(x) and _is_whole(s) and abs(s) <= 2147483647 and all(
                -2147483648 <= e <= 2147483647 for e in (x, far)):
            out = _stored_whole(out)
        return _date(out)
    x, y = a.data[0], b.data[0]
    try:
        out = seqs._seq_by(_named_day(a), _named_day(b), by, call)
    except RError as exc:
        where = Lang(sym("seq.int"), [("from", Lang(sym("unclass"), [(None, sym("from"))])),
                                      ("to", Lang(sym("unclass"), [(None, sym("to"))])), ("by", sym("by"))])
        err = RError(exc.message, where)
        err.frames = ["seq", "seq.Date"]
        raise err
    if x != y and not (abs(y - x) < seqrep.TINY_SPAN * max(abs(x), abs(y)) and abs(s) != 1):
        # (only an end returned as it is keeps its name: seq(d, d, by = "day"), R 4.5.3)
        out.attrs = None
        if abs(s) == 1:
            # (day by day it is from:to, whose last day may be that much past to, R 4.5.3)
            out = None
            from .base import colon
            out = colon(sess, call, [(None, bare(a)), (None, bare(b))])
    return _date(out)


def _is_whole(x):
    return x == int(x)


def _stored_whole(v):
    if v.type == "integer":
        return v
    with mem.reserve(len(v.data), "integer"):
        return RVector("integer", [None if e == -2147483648 else int(e) for e in v.data])


def _named_day(v):
    """A Date's day with its name."""
    nm = seqrep._names(v)
    return RVector(v.type, v.data, {"names": nm} if nm is not None else None)


def _calendar_seq(a, b, months, n, unit="month"):
    anchor = a if a is not None else b
    d, y = _parts(anchor.data[0])
    start = 12 * y + d.month - 1
    field, step = (y - 1900, months // 12) if unit == "year" else (d.month - 1, months)

    def check(n, backward=False):
        # (R steps a POSIXlt field held as an integer, the month's (0-11) or, by years, the year's since 1900: an
        # element whose field passes the integer range is NA with a coercion warning in R 4.5.3, from 2020-01-31 by
        # "715827883 quarters" the second, with length.out or with a to that makes two. Refused here, never an
        # overflowed date)
        if not n:
            return
        ends = (1 - n, 0) if backward else (0, n - 1)
        if max(abs(field + i * step) for i in ends) > 2147483647:
            raise NotSupported("seq.Date() with a calendar step past the integer range")
        # (nor past the integer year: R holds the year as an integer too, so a date whose year passes it is NA,
        # R 4.5.3: from as.Date(784352270706) by "quarter" the second and third are NA)
        if any(not -2147481747 <= (start + i * months) // 12 <= 2147483647 for i in ends):
            raise NotSupported("seq.Date() with a calendar step past the integer year range")

    check(n, a is None)

    def at(i):
        year, month = divmod(start + i * months, 12)
        return _days(year, month + 1, d.day, overflow=True)

    nm = seqrep._names(anchor)

    def named(xs, keep):
        # (from's or to's name is the first date's, and the others' NA; by years only one date keeps it: R 4.5.3)
        out = dbl(xs)
        if nm is not None and keep:
            out.attrs = {"names": chr_(([nm.data[0]] + [None] * len(xs))[:len(xs)])}
        return _date(out)

    if n is None:
        # (a fractional to is its day, floored, as R 4.5.3 reads it: from 2020-02-29 to as.Date(17956.25) by "-1 year"
        # keeps 2019-03-01 (17956), and to as.Date(-830.5) keeps -831)
        stop = float(math.floor(b.data[0]))
        end, end_y = _parts(stop)
        gap = end_y - y if unit == "year" else 12 * end_y + end.month - 1 - start
        if gap and not months:
            raise plain_error("invalid '(to - from)/by'")
        if gap * months < 0:
            raise plain_error("wrong sign in 'by' argument")
        # (a date per month from from's month to to's, then those past to dropped: month overflow never adds one,
        # R 4.5.3: from 2024-03-31 to 2024-03-01 by -1 month is 2024-03-31 alone)
        if unit == "year":
            # (by years R counts from the years alone, then drops the dates past to: R 4.5.3, from 2020-02-29 to
            # 2014-03-01 by "-3 years" is 2020-02-29, 2017-03-01 and 2014-03-01, though by "-36 months" stops at
            # 2017; from 2020-02-29 to 2019-03-01 by "-1 year" has two dates, by "-12 months" one)
            n = gap // (months // 12) + 1 if gap else 1
        else:
            n = gap // months + 1 if gap else 1
        check(n)
        with mem.reserve(n, "double"):
            return named([float(d) for d in (at(i) for i in range(n)) if (d <= stop if months > 0 else d >= stop)],
                         unit != "year" or n == 1)
    with mem.reserve(n, "double"):
        indices = range(n) if a is not None else range(1 - n, 1)
        return named([float(at(i)) for i in indices], unit != "year")


def clock(sess, call, args):
    # gate: current date and time refused
    raise NotSupported(call.fn.name + "() (the current clock is nondeterministic)")


ENTRIES = {"as.Date": as_date, "format.Date": format_date, "strftime": format_date,
           "weekdays": calendar_name, "months": calendar_name, "julian": julian, "difftime": difftime, "units": units,
           "Sys.Date": clock, "Sys.time": clock}
