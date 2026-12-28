"""Dates and time differences for Rill. Step names (W1, O2, ...) are those of BASIS.md."""
import bisect
import fractions
import itertools
import math
import re

from ...adapt import (NULL, NotSupported, RError, RList, RVector, _builtin, _here, chr_, dbl, force, has_class, int_,
                      invisible, is_factor, levels_of, make_call, print_value, reserve, sym, to_strings)
from ... import fmt
from ...dates import one_extent_kept
from . import dateletters, daycount

INT_TOP = 2**31 - 1
LAST_YEARS_END = daycount.day_number(INT_TOP, 12, 31)
UNIT_SECONDS = {"secs": 1, "mins": 60, "hours": 3600, "days": 86400, "weeks": 604800}
UNIT_CHOICES = ("auto",) + tuple(UNIT_SECONDS)
NUMERIC = ("logical", "integer", "double")
DEFAULT_TRY = ("%Y-%m-%d", "%Y/%m/%d")


# ------------------------------------------------------------ Rill's own functions

OWN = {"print.default": "print", "format.default": "format"}


def own(name, args):
    """Rill's own function for values without a class, under the running call."""
    return _builtin(OWN.get(name, name), args)


def nameless(name, args, call=None):
    """The same; its warnings and errors name no call, for the user wrote another one."""
    sess = _here()[0]
    before = len(sess.warnings)
    try:
        return _builtin(name, args, call)
    except RError as err:
        raise RError(err.message, None) from None
    finally:
        said = sess.warnings[before:]
        del sess.warnings[before:]
        for _, text in said:
            sess.warn(text, None)


def arith(op, a, b):
    """Rill's operator on two plain vectors."""
    return nameless(op, [(None, a), (None, b)], make_call(op, *map(sym, ("e1", "e2"))))


compare = arith


def printable(more):
    """P1, A9: before anything is written, a refusal of what Rill's print() can't do for a vector."""
    for name in ("na.print", "print.gap"):
        if name in more:
            raise NotSupported("print(%s =) of dates or time differences" % name)


def show(sess, x, more):
    """print() of texts or numbers with names or as an array; `right` and `useSource` mean nothing for a vector."""
    digits, width, most = (more[k].data[0] if k in more else None for k in ("digits", "width", "max"))
    if extent(x) == 1:
        names = x.attrs.get("dimnames")
        x = RVector(x.type, x.data, {"dim": x.attrs["dim"], "dimnames": names} if names else None)
        most = None  # P1: a one-dimensional array is written whole
        head = names_of(names) if names else None
        if head and names.data[0] is not NULL:  # the name over them, an empty line for "", as a table has
            sess.write_out(fmt.escape_string(head[0], "") + "\n")
            x = RVector(x.type, x.data, {"names": names.data[0]})
    if "quote" in more and not more["quote"].data[0] and x.type == "character":
        if most is not None and most < len(x.data):
            raise NotSupported("print(max =) with quote = FALSE")
        opts = fmt.Options(7, sess.option("scipen"), sess.width if width is None else width)
        x = RVector(x.type, ["<NA>" if t is None else t for t in x.data], x.attrs)
        fmt.print_value(x, sess.write_out, opts, quote=False)
        return
    print_value(sess, x, digits, width, None if most is None else int(min(most, INT_TOP)))


def option(sess, name):
    """A number of options(), or NULL."""
    x = sess.option(name)
    return NULL if x is None else int_([x]) if type(x) is int else dbl([x])


# ------------------------------------------------------------ arguments

def fit(args, *formals):
    """Match pairs to formals: exact names, then unique beginnings, then places. Returns (dict, rest)."""
    dots = formals.index("...") if "..." in formals else len(formals)
    got = {}
    left = []
    for name, value in args:
        if name and name != "..." and name in formals:
            if name in got:
                raise RError("the argument '" + name + "' is given twice", None)
            got[name] = value
        else:
            left.append((name, value))
    exact = set(got)
    still = []
    for name, value in left:
        near = [f for f in formals[:dots] if name and f not in exact and f.startswith(name)]
        if len(near) > 1:
            raise RError("the argument name '" + name + "' fits several arguments", None)
        if near and near[0] in got:
            raise RError("the argument '" + near[0] + "' is given twice", None)
        if near:
            got[near[0]] = value
        else:
            still.append((name, value))
    free = [f for f in formals[:dots] if f not in got]
    rest = []
    for name, value in still:
        if not name and free:
            got[free.pop(0)] = value
        else:
            rest.append((name, value))
    if rest and "..." not in formals:
        raise RError("an argument that this function doesn't have", None)
    return got, rest


def need(got, name):
    if name not in got:
        raise RError("the argument '" + name + "' is missing", None)
    return got[name]


def flag(value, name):
    if isinstance(value, RVector) and value.type in NUMERIC and len(value.data) == 1:
        x = value.data[0]
        if x is not None and x == x:
            return bool(x)
    if isinstance(value, RVector) and value.type == "complex":
        raise NotSupported("a complex number as '" + name + "'")
    raise RError("'" + name + "' must be TRUE or FALSE", None)


def one_number(value, name):
    if not isinstance(value, RVector) or value.type not in ("integer", "double") or "class" in (value.attrs or {}):
        raise RError("'" + name + "' must be a number", None)
    if len(value.data) != 1:
        raise RError("'" + name + "' has to be a single number", None)
    return value.data[0]


def truth(value, name):
    """A9, C9: one TRUE or FALSE."""
    if isinstance(value, RVector) and value.type == "logical" and len(value.data) == 1 and value.data[0] is not None:
        return bool(value.data[0])
    raise RError("'" + name + "' must be one TRUE or FALSE", None)


# A9: the further arguments of printing and formatting. Each check raises an error or lets the value pass.

def _is_number(value):
    return (isinstance(value, RVector) and value.type in ("integer", "double") and "class" not in (value.attrs or {})
            and len(value.data) == 1 and value.data[0] is not None and value.data[0] == value.data[0])


def _within(low, high, null=True):
    def check(value, name):
        if value is NULL and null:
            return
        if not (_is_number(value) and low <= value.data[0] <= high and math.isfinite(value.data[0])
                and value.data[0] == int(value.data[0])):
            raise RError("'%s' must be one whole number %s" % (name, "from %d" % low if high >= INT_TOP else "from %d to %d" % (low, high)), None)
    return check


def _up_to(value, name):
    """The number of entries that are printed: P1 takes fractions and TRUE as well."""
    if value is NULL or isinstance(value, RVector) and value.type == "logical" and value.data == [True]:
        return
    if not _is_number(value) or value.data[0] < 0:
        raise RError("'" + name + "' must be one number that isn't negative", None)


def _string(null):
    def check(value, name):
        if not (value is NULL and null or kind(value) == "text" and len(value.data) == 1 and value.data[0] is not None):
            raise RError("'" + name + "' must be one string", None)
    return check


def _side(value, name):
    choices = ("left", "right", "centre", "none")
    if kind(value) == "text" and (tuple(value.data) == choices or len(value.data) == 1 and value.data[0]
                                  and any(c.startswith(value.data[0]) for c in choices)):
        return
    raise RError("'" + name + "' must be one of " + ", ".join(choices), None)


def _power_form(value, name):
    if not (isinstance(value, RVector) and value.type == "logical" and len(value.data) == 1):
        _within(-INT_TOP, INT_TOP, False)(value, name)


def _field(value, name):
    _within(0, INT_TOP)(value, name)
    if value is not NULL and value.data[0] > 10000:
        raise NotSupported("a field of so many characters")


def _for_zeros(value, name):
    if isinstance(value, RVector) and value.type == "logical":
        raise NotSupported("TRUE or FALSE for 'zero.print'")
    _string(True)(value, name)


def _not_ours(value, name):
    raise NotSupported("the argument '" + name + "' for a summary of dates or time differences")


DIGITS = _within(1, 22)
PRINT_TABLE = {"digits": DIGITS, "quote": truth, "na.print": _string(True), "print.gap": _within(0, 1024), "right": truth,
               "max": _up_to, "width": _within(10, 10000), "useSource": truth}
FORMAT_TABLE = {"trim": truth, "digits": DIGITS, "nsmall": _within(0, 20, False), "justify": _side, "width": _field,
                "na.encode": truth, "scientific": _power_form, "big.mark": _string(False), "big.interval": _within(1, INT_TOP, False),
                "small.mark": _string(False), "small.interval": _within(1, INT_TOP, False), "decimal.mark": _string(False),
                "zero.print": _for_zeros, "drop0trailing": truth}


def further(rest, table, places=()):
    """D13, D14: the checked arguments of the table that a call gives, without those that are NULL or a missing 'scientific'.

    `places` are the formals that values without a name go to; more such values are refused."""
    got, _ = fit([(n, v) for n, v in rest if n], *table, "...")
    free = [f for f in places if f not in got]
    for value in (v for n, v in rest if not n):
        if not free:
            raise NotSupported("a further argument without a name here")
        got[free.pop(0)] = value
    for name, value in got.items():
        table[name](value, name)
    return {n: _clean(v) for n, v in got.items() if v is not NULL and v.data != [None]}


def _clean(value):
    """One checked value without attributes, a whole number as an integer."""
    x = value.data[0]
    if value.type == "double" and abs(x) <= INT_TOP and x == int(x):
        return int_([int(x)])
    return RVector(value.type, list(value.data), None)


# ------------------------------------------------------------ values

def kind(v):
    if v is NULL:
        return "null"
    if not isinstance(v, RVector):
        return "other"
    if has_class(v, "Date") or has_class(v, "difftime"):
        return "date" if has_class(v, "Date") else "span"
    if is_factor(v):
        return "factor"
    if has_class(v, "table") and v.type in NUMERIC:
        return "table"
    if "class" in (v.attrs or {}):
        return "other"
    if v.type == "character":
        return "text"
    return "number" if v.type in NUMERIC else "other"


def plain(v, only_names=False):
    """The bare numbers, with every attribute but the class and the units."""
    attrs = {k: a for k, a in (v.attrs or {}).items()
             if (k == "names" if only_names else k not in ("class", "units", "levels", "NAs"))}
    return RVector(v.type, v.data, attrs or None)


def numbers(v):
    """Like plain(), for a date or a span that has to hold numbers."""
    if v.type not in NUMERIC:
        raise NotSupported("a date or a time difference that doesn't hold numbers")
    return plain(v)


def as_double(v):
    return RVector("double", [None if x is None else float(x) for x in v.data], v.attrs)


def date(v):
    return RVector(v.type if v.type != "logical" else "double",
                   v.data if v.type != "logical" else [None if x is None else float(x) for x in v.data],
                   dict(v.attrs or {}, **{"class": chr_(["Date"])}))


def new_date(data, whole=False, names=None):
    v = RVector("integer" if whole else "double", data, {"names": chr_(names)} if names else None)
    return date(v)


def span(v, units):
    return RVector(v.type, v.data, dict(v.attrs or {}, **{"class": chr_(["difftime"]), "units": chr_([units])}))


def new_span(data, units):
    return span(dbl(data), units)


def units_of(v):
    u = (v.attrs or {}).get("units")
    if isinstance(u, RVector) and u.type == "character" and len(u.data) == 1 and u.data[0] in UNIT_SECONDS:
        return u.data[0]
    raise NotSupported("a time difference without one of the known units")


def names_of(v):
    """Names, or for one dimension its dimnames."""
    attrs = v.attrs or {}
    if isinstance(attrs.get("names"), RVector):
        return attrs["names"].data
    dim, dn = attrs.get("dim"), attrs.get("dimnames")
    if dim is not None and len(dim.data) == 1 and isinstance(dn, RList) and isinstance(dn.data[0], RVector):
        return dn.data[0].data
    return None


def named(data, names):
    return RVector("character", data, {"names": chr_(list(names))} if names else None)


def like(old, v):
    """The bare values v with the class and the units of old."""
    keep = {k: a for k, a in old.attrs.items() if k in ("class", "units")}
    return RVector(v.type, v.data, dict(v.attrs or {}, **keep))


def need_date(v, what):
    if kind(v) != "date":
        raise RError(what + " needs a date here", None)
    return numbers(v)


def need_span(v, what):
    if kind(v) != "span":
        raise RError(what + " needs a time difference here", None)
    return numbers(v)


def need_class(v, what):
    """Z2: for methods called by their full name."""
    if kind(v) not in ("date", "span"):
        raise NotSupported(what + " as a method for dates or time differences, called with another kind of value")
    return v


def finite(x):
    return x is not None and math.isfinite(x)


def odd_text(x):
    return "NaN" if x != x else "Inf" if x > 0 else "-Inf"


# ------------------------------------------------------------ text from dates

def format_days(data, writers):
    """W14, W15, W17: one text per place of the longer of data and writers."""
    n = max(len(data), len(writers)) if data else 0
    out = []
    many = len(writers)
    size = len(data)
    only = writers[0] if many == 1 and n else None
    with reserve(n, "character", extra_bytes=writers.beyond(n) if isinstance(writers, dateletters.Each) else 0):
        for i in range(n):
            x = data[i % size]
            pieces = only or writers[i % many]
            if x is None or pieces is None:
                out.append(None)
            elif not math.isfinite(x):
                out.append(odd_text(x))
            else:
                day = math.floor(x)
                if day < daycount.FIRST_DAY or day > LAST_YEARS_END:
                    out.append(None)
                    continue
                if day < daycount.FIRST_DAY + 366:
                    if daycount.year_of(day)[0] == daycount.LOW_YEAR:
                        raise NotSupported("the format of a date in the lowest year")
                out.append(dateletters.iso_text(day) if pieces is ISO else dateletters.write_day(day, pieces))
    return out


ISO = object()


def writers_for(fmt, data, zone="UTC", usetz=False):
    if not isinstance(fmt, RVector) or fmt.type != "character" or "class" in (fmt.attrs or {}):
        raise RError("'format' must be a character vector", None)
    if not fmt.data or None in fmt.data:
        raise RError("'format' must hold at least one string and no missing one", None)

    def make(f):
        if usetz:
            return dateletters.compile_writer("%F" if f == "" else f, zone) + [" " + zone]
        return ISO if f in ("", "%Y-%m-%d", "%F") else dateletters.compile_writer(f, zone)
    return dateletters.Each(fmt.data, make, zone)


def written(x, writers):
    """Texts with recycled names."""
    text = format_days(x.data, writers)
    names = names_of(x)
    if names:
        names = [names[i % len(names)] for i in range(len(text))]
    return named(text, names)


TRUE_WORDS = {"T": True, "TRUE": True, "true": True, "True": True, "F": False, "FALSE": False, "false": False, "False": False}


def yes(value, name):
    """Like flag(), and the words for TRUE and FALSE count too."""
    if kind(value) == "text" and len(value.data) == 1 and value.data[0] in TRUE_WORDS:
        return TRUE_WORDS[value.data[0]]
    return flag(value, name)


def format_date(sess, call, args):
    """W20: a third value without a name is usetz; every other further argument has no effect."""
    got, rest = fit(args, "x", "format", "...")
    if has_class(need(got, "x"), "AsIs"):
        raise NotSupported("format() of an AsIs value")
    x = need_date(got["x"], "format()")
    if sum(not n for n, _ in rest) > 1:
        raise NotSupported("format() of a date with so many arguments without names")
    zone, _ = fit(rest, "usetz", "...")
    usetz = "usetz" in zone and yes(zone["usetz"], "usetz")
    fmt = got.get("format")
    if fmt is None and not usetz:
        return written(x, [ISO])
    return written(x, writers_for(chr_(["%F"]) if fmt is None else fmt, x.data, "UTC", usetz))


_ZONE = re.compile(r"[A-Z][A-Za-z_]+/[A-Z][A-Za-z_]+\Z")
TIME_TRY = tuple(a + b for b in (" %H:%M:%OS", " %H:%M", "") for a in ("%Y-%m-%d", "%Y/%m/%d"))


def seconds_from_text(texts):
    """T1: seconds since 1970 of texts, by the first of TIME_TRY that fits every one that isn't missing."""
    for f in TIME_TRY:
        steps = dateletters.compile_reader(f)
        out = []
        for t in texts:
            found = None if t is None else dateletters.scan(t, steps)
            secs = None if found is None else dateletters.moment(found)
            if t is not None and secs is None:
                break
            out.append(secs)
        else:
            return out
    raise RError("this text can't be read as a date or a time", None)


def strftime(sess, call, args):
    got, rest = fit(args, "x", "format", "tz", "usetz", "...")
    x = need(got, "x")
    k = kind(x)
    if k in ("text", "factor"):
        v = factor_text(x) if k == "factor" else x
        secs = seconds_from_text(v.data)
        if any(t is not None and t % 86400 for t in secs):
            raise NotSupported("strftime() of a text with a time of day")
        names = names_of(v)
        x = new_date([None if t is None else t // 86400 for t in secs], names=names)
    elif k == "number" and all_missing(x):
        x = new_date([None] * len(x.data))
    elif k != "date":
        raise NotSupported("strftime() of something that isn't a date or a text")
    usetz = "usetz" in got and yes(got["usetz"], "usetz")
    zone = "UTC"
    if "tz" in got:
        tz = got["tz"]
        if not isinstance(tz, RVector) or tz.type != "character" or len(tz.data) != 1 or tz.data[0] is None:
            raise RError("'tz' must be one string", None)
        if tz.data[0] not in ("", "UTC"):
            zone = tz.data[0]
            if not _ZONE.match(zone) and zone != "GMT":
                raise NotSupported("the time zone " + repr(zone))
            if k != "date" and zone != "GMT":
                raise NotSupported("strftime() of a text in another time zone than UTC")
    return written(numbers(x), writers_for(got.get("format", chr_([""])), x.data, zone, usetz))


def plain_texts(v, spell=to_strings):
    """W16: text of each date as as.character() gives it."""
    out = []
    for i, x in enumerate(v.data):
        if x is None:
            out.append(None)
        elif not math.isfinite(x):
            out.append(odd_text(x))
        else:
            day = math.floor(x)
            if daycount.FIRST_DAY <= day <= daycount.LAST_DAY:
                y, m, d, _ = daycount.civil(day)
                out.append("%s-%02d-%02d" % ("NA" if y == daycount.LOW_YEAR else y, m, d))
            else:
                out.append(spell(RVector(v.type, [x], None))[0])
    return out


def as_character_date(sess, call, args):
    got, rest = fit(args, "x", "...")
    x = need_date(need(got, "x"), "as.character()")
    if any(not name for name, _ in rest):
        raise NotSupported("as.character() of a date with a further value without a name; format() takes a format")
    given = [name for name, _ in rest]
    for formal in ("digits", "OutDec"):  # J3: matched as any argument is, though neither has an effect
        near = [n for n in given if formal.startswith(n)]
        if len(near) > 1 and near.count(formal) != 1:
            raise RError("as.character() is given an argument twice", None)
    if any(name == "format" for name, _ in rest):
        sess.warn("as.character() of a date doesn't use 'format'; format() does", None)
    return chr_(plain_texts(x))


def print_date(sess, call, args):
    """P1, A9."""
    got, rest = fit(args, "x", "max", "...")
    whole = need(got, "x")
    x = need_date(whole, "print()")
    n = len(x.data)
    top = got.get("max", NULL)
    _up_to(top, "max")
    more = further(rest, {k: c for k, c in PRINT_TABLE.items() if k != "max"})
    printable(more)
    if top is NULL:
        top = option(sess, "max.print")
    if n == 0:
        own("cat", [(None, chr_(["Date of length 0\n"]))])
        return invisible(whole)
    top = n if top is NULL else top.data[0]
    shown = n if top >= n else int(top)
    names = names_of(x)
    text = named(format_days(x.data[:shown], [ISO]), names and names[:shown])
    show(sess, text, {k: v for k, v in more.items() if k != "digits"})
    if shown < n:
        left_out = to_strings(dbl([float("%.7g" % (n - float(top)))]))[0]
        own("cat", [(None, chr_(
            [" [ reached 'max' / getOption(\"max.print\") -- omitted " + left_out + " entries ]\n"]))])
    return invisible(whole)


def _calendar_words(what, short, long):
    pair = [dateletters.compile_writer(long), dateletters.compile_writer(short)]

    def f(sess, call, args):
        got, _ = fit(args, "x", "abbreviate")
        x = need_date(need(got, "x"), what)
        brief = got.get("abbreviate", RVector("logical", [False], None))
        if kind(brief) != "number" or not brief.data or any(b is None or b != b for b in brief.data):
            raise RError("'abbreviate' must be TRUE or FALSE", None)
        return written(x, [pair[bool(b)] for b in brief.data])
    return f


def in_calendar(x):
    """Whether a day has a year, a month and a day."""
    return finite(x) and daycount.FIRST_DAY + 366 <= x < daycount.LAST_DAY + 1


def quarters(sess, call, args):
    """N2."""
    got, _ = fit(args, "x", "abbreviate")
    x = need_date(need(got, "x"), "quarters()")
    return chr_(["Q%d" % ((daycount.civil(math.floor(v))[1] + 2) // 3) if in_calendar(v) else None for v in x.data])


def filled_names(v):
    """The attributes of v, without a set of names that names nothing."""
    return {k: a for k, a in (v.attrs or {}).items() if k != "names" or len(a.data)}


def julian(sess, call, args):
    """N3."""
    got, rest = fit(args, "x", "origin", "...")
    x = need_date(need(got, "x"), "julian()")
    origin = got.get("origin", new_date([0.0]))
    if kind(origin) in ("factor", "span") and len(origin.data) == 1:
        raise NotSupported("julian() with a factor or a time difference as 'origin'; it has to be a date")
    if kind(origin) not in ("date", "number"):
        raise RError("'origin' must be a date", None)
    if len(origin.data) != 1:
        raise RError("'origin' has to be a single date", None)
    out = arith("-", x, RVector(origin.type, origin.data, None))
    attrs = filled_names(x)
    attrs["origin"] = RVector(origin.type, origin.data, {"class": origin.attrs["class"]} if kind(origin) == "date" else None)
    return RVector(out.type, out.data, attrs)


# ------------------------------------------------------------ dates from other things

NO_SUCH_DAY = "day 366 of a year of 365 days; the date is missing"


def read_days(texts, formats, notes=None):
    """Days (float) or None; formats are recycled along the texts. Texts for warnings are added to the list `notes`."""
    readers = dateletters.Each(formats, dateletters.compile_reader)
    # (the formats came as a promise, so _holding() hasn't counted them)
    with reserve(0, "logical", extra_bytes=readers.held + (328 * len(formats) if len(formats) > 1 else 0)):
        return _read_days(texts, formats, readers, notes)


def _read_days(texts, formats, readers, notes):
    known = {}
    out = []
    for i in range(max(len(texts), len(formats))):
        k = i % len(formats)
        text = texts[i % len(texts)]
        reader = readers[k]
        if text is None or reader is None:
            out.append(None)
            continue
        key = (formats[k], text)
        if key not in known:
            said = []
            found = dateletters.scan(text, reader, said)
            day = None if found is None else dateletters.find_day(found)
            if day is None and found and found.get("j") == 366 and "Y" in found and not daycount.is_leap(found["Y"]):  # R17
                if notes is not None and NO_SUCH_DAY not in notes:
                    notes.append(NO_SUCH_DAY)
            known[key] = None if day is None else float(day), said or ()
        day, said = known[key]
        if notes is not None:
            notes.extend(said)
        out.append(day)
    return out


def date_from_text(v, fmt=None, tries=DEFAULT_TRY, optional=None, notes=None):
    """R13, R14. `optional` is a function: it is asked only when no format fits."""
    texts = v.data
    names = names_of(v)
    if fmt is not None:
        if not texts:
            return new_date([])
        if not isinstance(fmt, RVector) or fmt.type != "character" or not fmt.data:
            raise RError("'format' must be a character vector", None)
        days = read_days(texts, fmt.data, notes)
        return new_date(days, names=names and [names[i % len(names)] for i in range(len(days))])
    first = next((t for t in texts if t), None)
    if first is None:
        return new_date([None] * len(texts), names=names)
    for f in tries:
        if f is not None and read_days([first], [f], notes)[0] is not None:
            return new_date(read_days(texts, [f], notes), names=names)
    if optional and optional():
        return new_date([None] * len(texts), names=names)
    raise RError("this text can't be read as a date with any of the usual formats", None)


def factor_text(v):
    levels = levels_of(v)
    return chr_([None if c is None else levels[c - 1] for c in v.data])


def as_date(sess, call, args):
    """Z3: further arguments that the kind of value doesn't use have no effect."""
    got, rest = fit(args, "x", "...")
    x = need(got, "x")
    k = kind(x)
    if k == "factor":
        x, k = factor_text(x), "text"
    if k == "date":
        return x
    if k == "null":
        return new_date([])
    if k == "text":
        opts, _ = fit(rest, "format", "tryFormats", "optional", "...")
        tries = DEFAULT_TRY
        if "tryFormats" in opts and "format" not in opts and any(x.data):
            t = force(opts["tryFormats"])
            if not isinstance(t, RVector) or t.type != "character":
                raise RError("'tryFormats' must be a character vector", None)
            tries = t.data
        notes = []
        try:
            return date_from_text(x, force(opts["format"]) if "format" in opts else None, tries,
                                  lambda: "optional" in opts and yes(force(opts["optional"]), "optional"), notes)
        finally:
            for note in notes:
                sess.warn(note, None)
    if k == "number" and x.type == "logical":
        if any(v is not None for v in x.data):
            raise RError("TRUE and FALSE can't be turned into dates", None)
        return new_date([None] * len(x.data))
    if k == "number":
        opts, more = fit(rest, "origin", "...")
        if "origin" in opts:
            start = as_date(sess, call, [(None, force(opts["origin"]))] + more)
            x = arith("+", numbers(start), x)
        return date(x)
    if has_class(x, "POSIXct") or has_class(x, "POSIXlt"):
        raise NotSupported("as.Date() of a time of day")
    raise RError("this value can't be turned into a date", None)


# ------------------------------------------------------------ operators

COMPARISONS = ("==", "!=", "<", "<=", ">", ">=")
OPERATORS = ("+", "-", "*", "/", "^", "%%", "%/%", "&", "|", "!") + COMPARISONS


def method_name(op, k):
    """O5: the name that stands in the warning for a kind of value."""
    if k == "factor":
        return "Ops.factor"
    if k == "date":
        return (op if op in ("+", "-") else "Ops") + ".Date"
    return (op if op in ("*", "/") else "Ops") + ".difftime"


def clashing(op, ka, kb):
    """O5: whether the two values come with methods that don't go together."""
    pair = {ka, kb}
    if pair == {"date", "span"}:
        return not (op == "+" or op == "-" and ka == "date")
    return "factor" in pair and bool(pair & {"date", "span"})


def clash(sess, op, a, b):
    if op in ("&", "|"):
        raise NotSupported("'" + op + "' for these two values")
    sess.warn('Incompatible methods ("%s", "%s") for "%s"' % (method_name(op, kind(a)), method_name(op, kind(b)), op),
              None)
    left, right = plain(a), plain(b)
    if op in COMPARISONS:
        return compare(op, left, right)
    out = arith(op, left, right)
    if not a.data or not b.data:  # O5: nothing is kept beside an empty side
        return RVector(out.type, out.data, None)
    givers = [a, b] if len(a.data) == len(b.data) else [a] if len(a.data) > len(b.data) else [b]
    attrs = dict(out.attrs or {})
    for v in givers:
        for name in ("class", "units", "levels"):
            if name in (v.attrs or {}):
                attrs.setdefault(name, v.attrs[name])
    return RVector(out.type, out.data, attrs)


def shift_days(v):
    """O2: a span as whole days, half to even."""
    size = UNIT_SECONDS[units_of(v)]
    out = []
    for x in numbers(v).data:
        if finite(x):
            days = x * (size // 86400) if size >= 86400 else x / (86400 // size)
            x = float(round(days)) if math.isfinite(days) else days
        out.append(x)
    return dbl(out)


def days_between(a, b):
    """O3: by way of seconds; whole days stay exact up to 2^53 seconds."""
    out = arith("-", clock(a), clock(b))
    return RVector("double", [None if x is None else x / 86400 for x in out.data], out.attrs)


def clock(days):
    """Days as seconds since 1970."""
    return RVector("double", [None if x is None else float(x) * 86400 for x in days.data], days.attrs)


def all_missing(v):
    return v.type == "logical" and all(x is None for x in v.data)


def operator(op):
    def f(sess, call, args):
        if len(args) == 1:
            return unary(op, args[0][1])
        if len(args) != 2 or op == "!":
            raise RError("this number of values doesn't fit the operator", None)
        a, b = args[0][1], args[1][1]
        ka, kb = kind(a), kind(b)
        if clashing(op, ka, kb):
            for v in (a, b):
                if v.type not in NUMERIC:
                    raise NotSupported("a date or a time difference that doesn't hold numbers")
            return clash(sess, op, a, b)
        if "date" in (ka, kb):
            return with_date(op, a, b, ka, kb)
        if "span" in (ka, kb):
            return with_span(op, a, b, ka, kb)
        raise NotSupported("this operator for these values")
    return f


def unary(op, a):
    k = kind(a)
    if k == "date" and op == "+":
        return date(numbers(a))
    if k == "span" and op in "+-":
        v = as_double(numbers(a))
        if op == "-":
            v = RVector("double", [None if x is None else -x for x in v.data], v.attrs)
        return span(v, units_of(a))
    raise RError("'" + op + "' with one value isn't defined for a date or a time difference", None)


def odd_operand(v):
    """Operands that R takes, but that a date or a time difference has no use for."""
    if callable(v) or not isinstance(v, (RVector, RList)):
        return False
    return isinstance(v, RList) or v.type not in NUMERIC and v.type != "character" or "class" in (v.attrs or {})


def with_date(op, a, b, ka, kb):
    if op in COMPARISONS:
        sides = []
        for v, k in ((a, ka), (b, kb)):
            if k == "text":
                v = date_from_text(v)
            elif k == "null":
                v = dbl([])
            elif k not in ("date", "number", "table"):
                if odd_operand(v):
                    raise NotSupported("the comparison of a date with this kind of value")
                raise RError("a date can't be compared with this value", None)
            sides.append(numbers(v))
        return compare(op, *sides)
    if op == "+" and ka == kb == "date":
        raise RError("two dates can't be added", None)
    if op in ("+", "-") and {ka, kb} <= {"date", "number", "table", "span", "null"}:
        if op == "-" and kb == "date":
            if ka == "date":
                return span(days_between(numbers(a), numbers(b)), "days")
            raise RError("a date can only be subtracted from a date", None)
        if op == "-" and kb == "table":
            raise RError("a table can't be subtracted from a date", None)
        sides = [shift_days(v) if k == "span" else dbl([]) if k == "null" else numbers(v)
                 for v, k in ((a, ka), (b, kb))]
        return date(arith(op, *sides))
    if op in ("+", "-") and any(isinstance(v, RVector) and v.type == "complex" for v in (a, b)):
        raise NotSupported("complex numbers with a date")
    raise RError("'" + op + "' isn't defined for a date and this value", None)


def scaled(v, target):
    """D1: the numbers of a span in the target unit."""
    have, want = UNIT_SECONDS[units_of(v)], UNIT_SECONDS[target]
    v = as_double(numbers(v))
    if have >= want:  # one unit is always a whole multiple of the other, so there is one step and one rounding
        change = lambda x: x * (have // want)
    else:
        change = lambda x: x / (want // have)
    return RVector("double", [None if x is None else change(x) for x in v.data], v.attrs)


def with_span(op, a, b, ka, kb):
    """O7-O10."""
    pair = {ka, kb}
    if op in COMPARISONS:
        if ka == kb and units_of(a) != units_of(b):
            return compare(op, scaled(a, "secs"), scaled(b, "secs"))
        if not pair <= {"span", "number", "null", "table", "text"}:
            if any(odd_operand(v) for v, k in ((a, ka), (b, kb)) if k not in ("span", "number", "null")):
                raise NotSupported("the comparison of a time difference with this kind of value")
            raise RError("a time difference can't be compared with this value", None)
        return compare(op, *(dbl([]) if k == "null" else v if k == "text" else numbers(v)
                             for v, k in ((a, ka), (b, kb))))
    both = ka == kb
    if not (op in ("+", "-") or op == "*" and not both or op == "/" and ka == "span" and not both):
        raise RError("'" + op + "' isn't defined for these values and a time difference", None)
    if any(isinstance(v, RVector) and v.type == "complex" for v in (a, b)):
        raise NotSupported("complex numbers with a time difference")
    if not pair <= {"span", "number", "null", "table"}:
        raise RError("'" + op + "' isn't defined for a time difference and this kind of value", None)
    if both and units_of(a) != units_of(b):
        return span(arith(op, scaled(a, "secs"), scaled(b, "secs")), "secs")
    sides = [dbl([]) if k == "null" else as_double(numbers(v)) for v, k in ((a, ka), (b, kb))]
    return span(arith(op, *sides), units_of(a if ka == "span" else b))


# ------------------------------------------------------------ time differences

def unit_named(value):
    """D3."""
    if value is NULL:
        return "auto"
    if not isinstance(value, RVector) or value.type != "character":
        raise RError("'units' must be a string or NULL", None)
    if list(value.data) == list(UNIT_CHOICES):
        return "auto"
    if len(value.data) != 1:
        raise RError("'units' has to be a single string", None)
    text = value.data[0]
    near = [u for u in UNIT_CHOICES if text and u.startswith(text)]
    if len(near) != 1:
        raise RError("'units' must name one of " + ", ".join(UNIT_CHOICES), None)
    return near[0]


def suitable_unit(seconds):
    """D2."""
    sizes = [abs(x) for x in seconds if finite(x)]
    least = min(sizes) if sizes else 0
    return next((u for u in ("days", "hours", "mins") if least >= UNIT_SECONDS[u]), "secs")


def difference(a, b, units):
    """O12: difference of two plain vectors of days as a span."""
    if units == "days":
        return span(days_between(a, b), units)
    return in_units(arith("-", clock(a), clock(b)), units)


def in_units(secs, units):
    """Plain seconds as a span in the units asked for."""
    if units == "auto":
        units = suitable_unit(secs.data)
    if units == "secs":
        return span(secs, units)
    size = UNIT_SECONDS[units]
    return span(RVector("double", [None if x is None else x / size for x in secs.data], secs.attrs), units)


def instants(v, utc):
    """T2: seconds since 1970 of what difftime() takes: dates, text, numbers of seconds, nothing."""
    k = kind(v)
    if k == "null":
        return dbl([])
    if k == "date":
        return clock(numbers(v))
    if isinstance(v, RVector) and v.type == "complex":
        raise RError("difftime() needs dates", None)
    if k == "number" and (v.type != "logical" or all_missing(v)):
        return as_double(v) if v.type == "logical" else v
    if k in ("text", "factor"):
        text = factor_text(v) if k == "factor" else v
        if not utc:
            raise NotSupported("difftime() of a text in another time zone than UTC; use as.Date() first")
        names = names_of(text)
        secs = [None if t is None else float(t) for t in seconds_from_text(text.data)]
        return RVector("double", secs, {"names": chr_(names)} if names else None)
    if has_class(v, "POSIXct") or has_class(v, "POSIXlt"):
        raise NotSupported("difftime() of times of day; use as.Date() first")
    raise RError("difftime() needs dates", None)


def difftime(sess, call, args):
    got, _ = fit(args, "time1", "time2", "tz", "units")
    ends = [need(got, "time1"), need(got, "time2")]
    tz = got.get("tz", chr_(["UTC"]))
    utc = isinstance(tz, RVector) and tz.type == "character" and len(tz.data) == 1 and tz.data[0] in ("", "UTC", "GMT")
    both_dates = all(kind(v) == "date" for v in ends)
    ends = [numbers(v) if both_dates else instants(v, utc) for v in ends]
    units = unit_named(got.get("units", NULL))
    if both_dates:
        return difference(ends[0], ends[1], units)
    return in_units(arith("-", *ends), units)


def as_difftime(sess, call, args):
    """D4."""
    got, _ = fit(args, "tim", "format", "units", "tz")
    tim = need(got, "tim")
    k = kind(tim)
    if k == "span":
        return tim
    given = got.get("units", chr_(["auto"]))
    names = names_of(tim) if isinstance(tim, RVector) else None
    if isinstance(tim, RVector) and tim.type in ("integer", "double") and k not in ("date", "factor"):
        if isinstance(given, RVector) and given.type == "character" and len(given.data) == 1:
            unit = given.data[0]
            if unit == "auto":
                raise RError("need explicit units for numeric conversion", call)
            if unit in UNIT_SECONDS:
                return span(as_double(RVector(tim.type, tim.data, {"names": chr_(names)} if names else None)), unit)
        raise RError("'units' must be one of secs, mins, hours, days, weeks, written in full", None)
    if k != "text":
        raise RError("as.difftime() needs text or numbers", None)
    units = unit_named(given)
    form = got.get("format", chr_(["%X"]))
    if not isinstance(form, RVector) or form.type != "character" or not form.data:
        raise RError("'format' must be a character vector", None)
    steps = dateletters.Each(form.data, dateletters.compile_reader)
    secs = []
    notes = []
    for i in range(max(len(tim.data), len(steps)) if tim.data else 0):
        text, way = tim.data[i % len(tim.data)], steps[i % len(steps)]
        found = None if text is None or way is None else dateletters.scan(text, way, notes)
        at = None if found is None else dateletters.since_midnight(found)
        secs.append(None if at is None else float(at))
    for note in notes:
        sess.warn(note, None)
    out = in_units(dbl(secs), units)
    if names:
        out.attrs["names"] = chr_([names[i % len(names)] for i in range(len(secs))])
    return out


def units_get(sess, call, args):
    got, _ = fit(args, "x")
    x = need(got, "x")
    need_span(x, "units()")
    return chr_([units_of(x)])


def units_set(sess, call, args):
    got, _ = fit(args, "x", "value")
    x, value = need(got, "x"), need(got, "value")
    need_span(x, "units()")
    if (not isinstance(value, RVector) or value.type != "character" or len(value.data) != 1
            or value.data[0] not in UNIT_SECONDS):
        raise RError("the new units must be one of secs, mins, hours, days, weeks, written in full", None)
    return span(scaled(x, value.data[0]), value.data[0])


def span_as_double(sess, call, args):
    got, rest = fit(args, "x", "units", "...")
    x = need(got, "x")
    need_span(x, "as.double()")
    unit = got.get("units", chr_(["auto"]))
    if not isinstance(unit, RVector) or unit.type != "character" or len(unit.data) != 1:
        raise RError("'units' must be one string", None)
    unit = unit.data[0]
    if unit == "auto":
        unit = units_of(x)
    if unit not in UNIT_SECONDS:
        raise RError("'units' must be one of auto, secs, mins, hours, days, weeks", None)
    return dbl(scaled(x, unit).data)


def format_span(sess, call, args):
    """D7: names stay, dimensions don't."""
    got, rest = fit(args, "x", "...", "with.units")
    x = need(got, "x")
    if kind(x) != "span":
        raise RError("format() needs a time difference here", None)
    more = further([(n, RVector("logical", [flag(v, "trim")])) if not i and not n and isinstance(v, RVector) and v.type in ("integer", "double") else (n, v)
                    for i, (n, v) in enumerate(rest)], FORMAT_TABLE, ("trim", "digits"))
    names = names_of(x)
    texts = own("format.default", [("x", RVector(x.type, x.data, None))] + list(more.items())).data
    if x.data and ("with.units" not in got or yes(got["with.units"], "with.units")):
        texts = [t + " " + units_of(x) for t in texts]
    return named(texts, names)


def print_span(sess, call, args):
    got, rest = fit(args, "x", "...")
    x = need(got, "x")
    if kind(x) != "span":
        raise RError("print() needs a time difference here", None)
    n = len(x.data)
    single = n == 1 and "dim" not in x.attrs
    more = further(rest, PRINT_TABLE, ("digits",))
    printable(more)
    write = lambda text: own("cat", [(None, chr_([text]))])
    if n == 0:
        write("difftime of length 0\n")
    elif single:
        digits = [("digits", more["digits"])] if "digits" in more else []
        body = own("format.default", [("x", RVector(x.type, x.data, None))] + digits).data[0]
        write("Time difference of " + body + " " + units_of(x) + "\n")
    else:
        write("Time differences in " + units_of(x) + "\n")
        show(sess, plain(x), more)
    return invisible(x)


def round_digits(value, least=None):
    """D9, C5: whole numbers; several of them are recycled along the values. signif() takes 1 to 22."""
    good = kind(value) == "number" and value.type != "logical" and value.data and all(
        finite(d) and d == int(d) and (least is None or least <= d <= 22) for d in value.data)
    if not good:
        raise RError("'digits' must be a whole number" + ("" if least is None else " from 1 to 22"), None)


def no_units(name, x, rest):
    """D9, C5: `units`, or a beginning of it, isn't passed over without a word."""
    if any(n and "units".startswith(n) for n, _ in rest):
        raise NotSupported(name + "() with 'units': " + (
            "dates are rounded to days here; for the start of a month or year use trunc()" if kind(x) == "date"
            else "a time difference is rounded in the units it has; change them with units<- first"))


def digits_only(name, args, least=None):
    """D9, C5: the value and, when given, the pair of digits. Other names that fit no formal have no effect."""
    got, rest = fit(args, "x", "digits", "...")
    x = need(got, "x")
    no_units(name, x, rest)
    if any(not n for n, _ in rest):
        raise NotSupported("a further argument of " + name + "() without a name")
    if "digits" not in got:
        return x, []
    if kind(got["digits"]) == "text" and kind(x) == "date":
        raise RError("'digits' must be a number; for the start of a month use trunc()", None)
    round_digits(got["digits"], least)
    return x, [("digits", got["digits"])]


def rounding(name):
    """D9: Rill's own function on the bare numbers."""
    def f(sess, call, args):
        if not args:
            raise RError("the argument 'x' is missing", None)
        if name in ("round", "signif"):
            x, more = digits_only(name, args, 1 if name == "signif" else None)
            return rounded(sess, call, name, x, more)
        at = next((i for i, (n, _) in enumerate(args) if n == "x"), 0)
        x = args[at][1]
        rest = args[:at] + args[at + 1:]
        if rest and name in ("floor", "ceiling", "abs", "sign"):
            raise RError(name + "() takes one argument", None)
        return rounded(sess, call, name, x, [])  # D9: what else is given to trunc() has no effect
    return f


def rounded(sess, call, name, x, more):
    """D9: `more` is nothing or the pair of digits."""
    bare = as_double(need_span(x, name + "()"))
    out = own(name, [("x", bare)] + more)
    names = names_of(more[0][1]) if more else None
    longer = {"names": chr_(names)} if names else None
    return span(RVector(out.type, out.data, bare.attrs if len(out.data) == len(bare.data) else longer), units_of(x))


# ------------------------------------------------------------ summaries

def total(data):
    """Exactly rounded sum of floats, with infinities."""
    if any(x != x for x in data):
        return math.nan
    odd = {x for x in data if math.isinf(x)}
    if odd:
        return odd.pop() if len(odd) == 1 else math.nan
    try:
        return math.fsum(data)
    except OverflowError:
        return as_float(sum(map(fractions.Fraction, data)))


def as_float(q):
    """S2: a number beyond what a double can hold is infinite."""
    try:
        return float(q)
    except OverflowError:
        return math.inf if q > 0 else -math.inf


def average(data):
    """D11: the exact sum over the count, rounded once."""
    if not all(map(math.isfinite, data)):
        return total(data)
    try:
        # Each pass gives what the parts found so far leave over; the last one leaves nothing.
        parts = [math.fsum(data)]
        while parts[-1]:
            parts.append(math.fsum(itertools.chain(data, (-p for p in parts))))
    except OverflowError:
        parts = data
    return as_float(sum(map(fractions.Fraction, parts)) / len(data))


def middle_mean(sess, call, args):
    """M3. Returns a one-value vector without a class."""
    got, rest = fit(args, "x", "trim", "na.rm", "...")
    x = need(got, "x")
    x = numbers(x)
    data = x.data
    trim = one_number(got["trim"], "trim") if "trim" in got else 0
    if trim is None or trim != trim:
        raise RError("'trim' must not be missing", None)
    if "na.rm" in got and flag(got["na.rm"], "na.rm"):
        data = [v for v in data if v is not None and v == v]
    if None in data:
        return dbl([None])
    if not data or any(v != v for v in data):
        return dbl([math.nan])
    n = len(data)
    if trim >= 0.5:
        data = sorted(data)
        if n % 2:
            return RVector(x.type, [data[n // 2]], None)
        data = data[n // 2 - 1:n // 2 + 1]
    elif trim > 0:
        cut = math.floor(n * trim)
        data = sorted(data)[cut:n - cut]
    return dbl([average([float(v) for v in data])])


def mean_date(sess, call, args):
    need_date(need(fit(args, "x", "...")[0], "x"), "mean()")
    return date(middle_mean(sess, call, args))


def mean_span(sess, call, args):
    x = need(fit(args, "x", "...")[0], "x")
    need_span(x, "mean()")
    return span(as_double(middle_mean(sess, call, args)), units_of(x))


def present(data):
    return [v for v in data if v is not None and v == v]


def extremes(data, sides):
    """Least and greatest as asked; a missing value beats NaN, NaN beats numbers."""
    if None in data:
        return [None] * len(sides)
    if any(v != v for v in data):
        return [math.nan] * len(sides)
    return [side(data) for side in sides]


def nothing_left(sess, name):
    """M2, D10: max() or min() of an empty set, with its warning."""
    top = "-Inf" if name == "max" else "Inf"
    sess.warn("no non-missing arguments to " + name + "; returning " + top, None)
    return dbl([float(top)])


def empty_range(sess):
    """M1, D10: least and greatest of no values."""
    return dbl([nothing_left(sess, "min").data[0], nothing_left(sess, "max").data[0]])


def bare_numbers(parts, name):
    """M2: max() and min() of dates take the numbers of everything after the first date as they are."""
    parts = [v for v in parts if v is not NULL]
    if any(kind(v) == "text" for v in parts):
        raise NotSupported(name + "() of dates together with text; use as.Date() on the text first")
    for v in parts:
        if not isinstance(v, RVector) or v.type not in NUMERIC:
            raise RError(name + "() of dates can't take this value", None)
    double = any(v.type == "double" for v in parts)
    data = [x if x is None else float(x) if double else int(x) for v in parts for x in v.data]
    return RVector("double" if double else "integer", data, None)


def not_in_range(args, *names):
    """M1, D10: in range() a value under one of these names would be lost without a word."""
    for n, v in args:
        if n in names and v is not NULL:
            raise RError("range() can't take an argument named '" + n + "'", None)


def summary_of_dates(name, sides):
    def f(sess, call, args):
        drop = False
        only_finite = False
        parts = []
        for n, v in args:
            if n == "na.rm":
                drop = flag(v, n) or drop
            elif n == "finite" and name == "range":
                # Case 166 against 57: written before the first date it only drops missing values.
                if parts:
                    only_finite = flag(v, n)
                else:
                    drop = flag(v, n) or drop
            else:
                parts.append((n, v))
        if name == "range":
            not_in_range(parts, "recursive")
        joined = join_dates(sess, call, parts) if name == "range" else bare_numbers([v for _, v in parts], name)
        data = joined.data
        if drop or only_finite:
            data = present(data)
        if only_finite:
            data = [v for v in data if math.isfinite(v)]
        if not data:
            return date(empty_range(sess) if name == "range" else nothing_left(sess, name))
        return date(RVector(joined.type, extremes(data, sides), None))
    return f


def summary_of_spans(name, sides):
    def f(sess, call, args):
        if name == "range":
            not_in_range(args, "recursive", "use.names")
        parts = []
        drop = False
        for n, v in args:
            if n == "finite" and (name != "range" or parts):
                raise RError(name + "() of time differences doesn't take 'finite'" +
                             (" after them; write it first" if name == "range" else ""), None)
            if n in ("na.rm", "finite"):
                # D10: before the first difference finite only drops missing values, as before a date
                drop = flag(v, n) or drop
            else:
                parts.append(v)
        if any(kind(v) != "span" for v in parts):
            raise RError("comparison of these types is not implemented", None)
        found = {units_of(v) for v in parts}
        units = found.pop() if len(found) == 1 else "secs"
        data = [x for v in parts for x in scaled(v, units).data]
        if drop:
            data = present(data)
        if name == "sum":
            return new_span([None if None in data else total(data)], units)
        if not data:
            return span(empty_range(sess) if name == "range" else nothing_left(sess, name), units)
        return new_span(extremes(data, sides), units)
    return f


def undefined(name):
    """O6: functions that have no meaning for the values of a class."""
    def f(sess, call, args):
        raise RError(name + "() isn't defined for these values", None)
    return f


# ------------------------------------------------------------ summary()

PARTS = ("Min.", "1st Qu.", "Median", "Mean", "3rd Qu.", "Max.")


# Z9: for each quantile.type the constant m at the share q/4, in forty-eighths: (fixed part, part for each quarter).
SHIFTS = {1: (0, 0), 2: (0, 0), 3: (-24, 0), 4: (0, 0), 5: (24, 0), 6: (0, 12), 7: (48, -12), 8: (16, 4), 9: (18, 3)}


def quartile(data, q, way):
    """Z9: the value at q quarters of the sorted data."""
    n = len(data)
    fixed, each = SHIFTS[way]
    j, over = divmod(12 * n * q + fixed + each * q, 48)
    if way == 2:
        over = 48 if over else 24
    elif way == 1 or way == 3:
        over = 48 if over or way == 3 and j % 2 else 0
    low, high = (data[min(max(k, 1), n) - 1] for k in (j, j + 1))
    if over == 0 or low == high:
        return low
    if over == 48:
        return high
    if math.isinf(low) or math.isinf(high):
        return low + high  # the infinite one; NaN between -Inf and Inf
    return as_float((fractions.Fraction(low) * (48 - over) + fractions.Fraction(high) * over) / 48)


def to_digits(x, digits):
    """Z8: Rill's own signif()."""
    if x is None or not finite(x) or x == 0:
        return x
    return own("signif", [("x", dbl([x])), ("digits", int_([max(1, digits)]))]).data[0]


def option_digits(sess, call):
    """Z5, Z7: the digits of the options."""
    set_to = option(sess, "digits")
    n = 7 if set_to is NULL else one_number(set_to, "digits")
    return int(n) if finite(n) else 7


def summarize(sess, call, args):
    got, rest = fit(args, "object", "digits", "...", "quantile.type")
    x = need_class(need(got, "object"), "summary()")
    if extent(x) == 2:
        raise NotSupported("summary() of a matrix of dates or time differences")
    if any(not n for n, _ in rest):
        raise NotSupported("a further argument of summary() without a name")
    way = one_number(got["quantile.type"], "quantile.type") if "quantile.type" in got else 7
    if way not in SHIFTS:
        raise RError("'quantile.type' must be a whole number from 1 to 9", None)
    way = int(way)
    DIGITS(got.get("digits", NULL), "digits")
    digits = None if got.get("digits", NULL) is NULL else got["digits"].data[0]
    data = sorted(float(v) for v in present(numbers(x).data))
    if data:
        five = [quartile(data, q, way) for q in range(5)]
        out = five[:3] + [average(data)] + five[3:]
    else:
        out = [None, None, None, math.nan, None, None]
    if digits is None:
        digits = option_digits(sess, call) if kind(x) == "span" else 12
    out = [to_digits(v, int(digits)) for v in out]
    attrs = {"names": chr_(PARTS), "class": chr_(["summaryDefault", "Date" if kind(x) == "date" else "difftime"])}
    if kind(x) == "span":
        attrs["units"] = chr_([units_of(x)])
    if len(data) < len(x.data):
        attrs["NAs"] = int_([len(x.data) - len(data)])
    return RVector("double", out, attrs)


def summary_texts(sess, call, x, units, more):
    """Z7: the texts of a summary, with the number of missing values at the end. `more` are arguments of format()."""
    names = list(names_of(x) or [])
    data = numbers(x).data
    if kind(x) == "date":
        texts = format_days(data, [ISO])
    else:
        more = dict({"digits": int_([max(3, option_digits(sess, call) - 3)])}, **more)
        texts = own("format.default", [("x", RVector(x.type, data, None))] + list(more.items())).data
        if units:
            texts = [t + " " + units_of(x) for t in texts]
    if "NAs" in x.attrs:
        texts, names = texts + to_strings(x.attrs["NAs"]), names + ["NA's"]
    return named(texts, names)


def or_summary(of_summary, other):
    """Z7: print() and format() of a summary, or of plain dates and time differences."""
    def f(sess, call, args):
        at = next((i for i, (n, _) in enumerate(args) if n == "x"), 0)
        if args and has_class(args[at][1], "summaryDefault"):
            return of_summary(sess, call, args[at][1], args[:at] + args[at + 1:])
        return other(sess, call, args)
    return f


def format_summary(sess, call, x, rest):
    return summary_texts(sess, call, x, True, further(rest, dict(FORMAT_TABLE, zdigits=_not_ours), ("digits",)))


def print_summary(sess, call, x, rest):
    more = further(rest, dict(PRINT_TABLE, zdigits=_not_ours), ("digits",))
    printable(more)
    digits = {"digits": more.pop("digits")} if "digits" in more else {}
    text = summary_texts(sess, call, x, False, digits)
    if kind(x) == "span":
        own("cat", [(None, chr_(["Time differences in " + units_of(x) + "\n"]))])
        more.setdefault("quote", RVector("logical", [False], None))
    show(sess, text, more)
    return invisible(x)


def take(v, places):
    """The elements at Python places, with their names, class and units. One dimension stays while there are several elements."""
    places = list(places)
    names = names_of(v)
    attrs = {k: a for k, a in v.attrs.items() if k in ("class", "units")}
    if extent(v) == 1 and len(places) > 1:
        attrs["dim"] = int_([len(places)])
        if "dimnames" in v.attrs:
            attrs["dimnames"] = RList([chr_([names[i] for i in places]) if names else NULL], v.attrs["dimnames"].attrs)
    elif names and places:
        attrs = dict({"names": chr_([names[i] for i in places])}, **attrs)
    return RVector(v.type, [v.data[i] for i in places], attrs)


def extent(v):
    """The number of dimensions, 0 for a plain vector."""
    dim = (v.attrs or {}).get("dim")
    return 0 if dim is None else len(dim.data)


def sides(v):
    """The lengths of the dimensions as whole numbers, however they are stored."""
    return [int(k) for k in v.attrs["dim"].data]


def sort_values(sess, call, args):
    got, _ = fit(args, "x", "decreasing", "na.last", "...")
    x = need_class(need(got, "x"), "sort()")
    numbers(x)
    down = "decreasing" in got and got["decreasing"]
    if down is not False:
        if not isinstance(down, RVector) or down.type != "logical":
            raise RError("'decreasing' must be TRUE or FALSE", None)
        down = flag(down, "decreasing")
    last = got.get("na.last", RVector("logical", [None], None))
    last = RVector("logical", [flag(last, "na.last")]) if isinstance(last, RVector) and last.type in ("integer", "double") and last.data != [None] else last
    if not isinstance(last, RVector) or last.type != "logical" or len(last.data) != 1:
        raise RError("'na.last' must be TRUE, FALSE or NA", None)
    data = x.data
    good = [i for i, v in enumerate(data) if v is not None and v == v]
    gaps = [i for i, v in enumerate(data) if v is None or v != v]
    good.sort(key=data.__getitem__, reverse=down)
    last = last.data[0]
    return take(x, good if last is None else good + gaps if last else gaps + good)


def whole_count(v, name):
    """M5."""
    if not _is_number(v) or not math.isfinite(v.data[0]) or v.data[0] < 1 or v.data[0] != int(v.data[0]):
        raise RError("'" + name + "' must be one whole number from 1", None)
    return int(v.data[0])


def lagged(sess, call, args):
    """M5, M9."""
    got, rest = fit(args, "x", "lag", "differences", "...")
    x = need_class(need(got, "x"), "diff()")
    if kind(x) == "span" and any(n and "units".startswith(n) for n, _ in rest):
        raise NotSupported("'units' in diff() of a time difference; use units() on the result")
    v = numbers(x)
    lag = whole_count(got["lag"], "lag") if "lag" in got else 1
    times = whole_count(got["differences"], "differences") if "differences" in got else 1
    units = units_of(x) if kind(x) == "span" else unit_of_steps(rest)
    rows = sides(v)[0] if extent(v) == 2 else len(v.data)
    if lag * times >= rows:
        return new_span([], units)
    v = take(RVector(v.type, v.data, dict(v.attrs or {})), range(len(v.data))) if extent(v) > 2 else v
    minus = days_between if kind(x) == "date" else lambda late, early: arith("-", as_double(late), as_double(early))
    for _ in range(times):
        late, early = (RVector(v.type, [v.data[i] for i in at], None) for at in steps_apart(v, lag))
        v, minus = RVector("double", minus(late, early).data, without_first(v, lag)), lambda a, b: arith("-", a, b)
    return span(scaled(span(v, "days"), units), units) if kind(x) == "date" else span(v, units)


def unit_of_steps(rest):
    """M9: what diff() of dates hands on is the units (and the time zone) of difftime(); without units, or with "auto", days.
    Any other name is passed over, a shortened one too (R 4.5.3: diff(d, na.rm = TRUE) and diff(d, unit = "weeks") are diff(d))."""
    if any(not n for n, _ in rest):
        raise NotSupported("a further argument of diff() without a name")
    unit = unit_named(fit([(n, v) for n, v in rest if n in ("tz", "units")], "tz", "units")[0].get("units", NULL))
    return "days" if unit == "auto" else unit


def steps_apart(v, lag):
    """M5: the places of the later and of the earlier values; in a matrix they lie in one column."""
    if extent(v) != 2:
        return range(lag, len(v.data)), range(len(v.data) - lag)
    rows, columns = sides(v)
    late = [c * rows + r for c in range(columns) for r in range(lag, rows)]
    return late, [i - lag for i in late]


def without_first(v, lag):
    """M5: names, dim and dimnames when the first places (rows) are gone."""
    if extent(v) != 2:
        rest = take(RVector(v.type, v.data, v.attrs or {}), range(lag, len(v.data)))
        return {k: a for k, a in rest.attrs.items() if k in ("names", "dim", "dimnames")}
    rows, columns = sides(v)
    shape = {"dim": int_([rows - lag, columns])}
    if "dimnames" in v.attrs:
        side, top = v.attrs["dimnames"].data
        shape["dimnames"] = RList([side if side is NULL else chr_(side.data[lag:]), top], v.attrs["dimnames"].attrs)
    return shape


# ------------------------------------------------------------ parts

def subset(name):
    """X1: a single difference taken with [[ ]] is a bare number."""
    def f(sess, call, args):
        if not args:
            raise RError("nothing to take a part of", None)
        x = need_class(args[0][1], name)
        bare = plain(x)
        if extent(x) == 1:
            names = names_of(x)
            bare = RVector(x.type, x.data, {"names": chr_(names)} if names else None)
        out = own(name, [(None, bare)] + args[1:])
        if name == "[" and extent(x) == 1:
            out = one_extent_kept(out, x)
        return out if name == "[[" and kind(x) == "span" else like(x, out)
    return f


def incoming(x, value, double):
    """X2-X5: the plain values that go into x."""
    into, k = kind(x), kind(value)
    if k == "text" and into == "span":
        return chr_(value.data)
    if k in ("text", "factor") and into == "date" and not (double and k == "factor"):
        if double and len(value.data) != 1:
            raise RError("one value is needed for [[ ]]", None)
        if double:
            raise NotSupported("a text assigned into a date with [[ ]]")
        return dbl(date_from_text(factor_text(value) if k == "factor" else value).data)
    if k == "span" and into == "span" and not double:
        return dbl(scaled(value, units_of(x)).data)
    if (value is NULL or isinstance(value, RList) and not value.data) and into == "date" and not double:
        return dbl([])
    if k == "span" and into == "date" and not double:
        raise RError("a time difference can't be put into a date", None)
    if into == "date" and double and k == "number" and value.type == "logical" and not all_missing(value):
        raise NotSupported("TRUE or FALSE assigned into a date with [[ ]]")
    if into == "date" and not double and k == "number" and value.type == "logical" and not all_missing(value):
        raise RError("TRUE and FALSE can't be put into a date", None)
    if value is not NULL and k in ("date", "span"):
        numbers(value)
    if into == "date" and not double and k == "number" and value.type == "logical":
        return as_double(value)  # X2: a missing value goes in as a missing date, which is a double
    if k in ("number", "date", "factor", "span"):
        return RVector(value.type, value.data, None)
    raise RError("this value can't be put into a date or a time difference", None)


def replace(name):
    def f(sess, call, args):
        if len(args) < 2:
            raise RError("the new value is missing", None)
        x = args[0][1]
        numbers(need_class(x, name))
        value = incoming(x, args[-1][1], name == "[[<-")
        if name == "[<-" and kind(x) == "date" and not value.data:
            return x  # X4: nothing to put in changes nothing
        for _, at in args[1:-1]:
            if isinstance(at, RVector) and at.type == "double" and any(v is not None and 2.0**52 < v < math.inf for v in at.data):
                raise RError("a place beyond 2^52 can't be assigned", None)
        out = nameless(name, [(None, plain(x))] + args[1:-1] + [("value", value)])
        if not isinstance(out, RVector):
            raise NotSupported("this assignment into a date or a time difference")
        return date(out) if kind(x) == "date" else span(out, units_of(x))
    return f


def bind(sess, call, parts):
    """Rill's own c() of bare vectors, whatever the names of the arguments mean to it."""
    out = []
    for name, v in parts:
        inner = names_of(v)
        if name in ("use.names", "recursive"):
            inner = [name + "." + (i or "") for i in inner] if inner else (
                [name] if len(v.data) == 1 else [name + str(i + 1) for i in range(len(v.data))])
            name = None
        out.append((name, RVector(v.type, v.data, {"names": chr_(inner)} if inner else None)))
    return own("c", out)


def values_only(args):
    """X6, D12: what c() joins, with its name, and whether `recursive` was given. NULL counts nowhere."""
    there = [(name, v) for name, v in args if v is not NULL]
    parts = [(name, v) for name, v in there if name != "recursive"]
    if len(there) - len(parts) > 1:
        raise RError("the argument 'recursive' is given twice", None)
    return parts, len(there) > len(parts)


def join_dates(sess, call, args):
    """X6: every argument but recursive= is data, whatever its name."""
    parts = []
    given, recursive = values_only(args)
    for name, v in given:
        k = kind(v)
        if k in ("text", "factor"):
            v = date_from_text(factor_text(v) if k == "factor" else v)
        elif not (k == "date" or k == "number" and (v.type != "logical" or all_missing(v))):
            raise RError("this value can't be joined to dates", None)
        parts.append((name, as_double(numbers(v)) if v.type == "logical" else numbers(v)))  # X6: NA makes the dates doubles
    if not parts:
        if recursive:  # X6
            raise RError("c() has no value to join beside 'recursive'", None)
        return new_date([])
    return date(bind(sess, call, parts))


def join_spans(sess, call, args):
    """D12: differences in different units go to seconds; a number counts in the units of the result."""
    if not args or kind(args[0][1]) != "span":
        raise NotSupported("c() whose first value isn't the time difference")
    args, _ = values_only(args)
    if not args:
        return new_span([], "secs")
    found = {units_of(v) for _, v in args if kind(v) == "span"}
    if not found:
        raise RError("c() has no time difference to join beside 'recursive'", None)
    units = found.pop() if len(found) == 1 else "secs"
    parts = []
    for name, v in args:
        k = kind(v)
        if k == "span":
            v = scaled(v, units)
        elif k == "text":
            v = numbers(as_difftime(sess, call, [("tim", v), ("units", chr_([units]))]))
        elif k == "table" or k == "number" and v.type != "logical":
            v = as_double(numbers(v))
        else:
            raise RError("this value can't be joined to a time difference", None)
        parts.append((name, v))
    return span(bind(sess, call, parts), units)


def as_list(sess, call, args):
    got, _ = fit(args, "x", "...")
    x = need_class(need(got, "x"), "as.list()")
    keep = {k: a for k, a in x.attrs.items() if k in ("class", "units")}
    names = names_of(x)
    return RList([RVector(x.type, [v], dict(keep)) for v in x.data], {"names": chr_(names)} if names else None)


def never(sess, call, args):
    return RVector("logical", [False], None)


# ------------------------------------------------------------ sequences

WORDS = ("day", "week", "month", "quarter", "year")
_NUMBER = re.compile(r"[+-]?(?:0[xX][0-9a-fA-F]+|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)\Z")


def unit_word(word, short=True):
    if word.endswith("s") and word[:-1] in WORDS:
        word = word[:-1]
    near = [w for w in WORDS if word and w.startswith(word)] if short else [w for w in WORDS if w == word]
    if len(near) != 1:
        raise RError("the text for the step must name day, week, month, quarter or year", None)
    return near[0]


def step_from_text(sess, text, short=True):
    """S4: ("days" | "months" | "years", whole number)."""
    if text is None:
        raise RError("the text for the step is missing (NA)", None)
    pieces = text.split(" ")
    if pieces[-1] == "":
        pieces.pop()
    if not 1 <= len(pieces) <= 2:
        raise RError("the text for the step must be a unit, or a number, one blank and a unit", None)
    word = unit_word(pieces[-1], short)
    count = 1
    if len(pieces) == 2:
        size = None
        if _NUMBER.match(pieces[0]):
            sign = -1 if pieces[0][0] == "-" else 1
            digits = pieces[0].lstrip("+-")
            hexed = digits[:2] in ("0x", "0X")
            size = sign * (float(digits) if not hexed else float(int(digits, 16)) if len(digits) < 200 else math.inf)
        if size is None or not abs(size) <= INT_TOP:
            raise RError("'by' is NA", None)
        count = int(size)
        if word == "week" and abs(7 * count) > INT_TOP:
            raise RError("'by' is NA", None)
    return {"day": ("days", count), "week": ("days", 7 * count), "month": ("months", count),
            "quarter": ("months", 3 * count), "year": ("years", count)}[word]


def step_of(sess, by):
    k = kind(by)
    if k not in ("text", "span") and not (k == "number" and by.type != "logical"):
        raise RError("'by' must be a number, a time difference or a text", None)
    if len(by.data) != 1:
        raise RError("the step 'by' has to be a single value", None)
    if k == "text":
        return step_from_text(sess, by.data[0])
    days = by.data[0] if k == "number" else scaled(by, "days").data[0]
    if days is None or days != days:
        raise RError("the step 'by' is missing (NA)", None)
    return "days", days


def end_of(v, name):
    """S10: the number of the day an end stands for."""
    k = kind(v)
    if not (k == "date" or name == "to" and k == "number" and v.type != "logical") or len(v.data) != 1:
        raise RError("'to' must be of length 1" if name == "to" else "the start 'from' has to be a single date", None)
    x = numbers(v).data[0]
    if not finite(x):
        raise RError("'" + name + "' must be a finite number", None)
    return x


def plain_length(long):
    if kind(long) == "span":
        long = numbers(plain(long))  # S1: the number alone counts
    if kind(long) == "number" and long.type == "logical":
        long = int_([x if x is None else int(x) for x in long.data])
    return one_number(long, "length.out")


def wanted_length(got):
    """S1: along.with counts before length.out, also when it is NULL."""
    if "along.with" in got:
        along = got["along.with"]
        if along is not NULL and not isinstance(along, (RVector, RList)):
            raise NotSupported("'along.with' of this kind")
        return 0 if along is NULL else len(along.data)
    long = got.get("length.out", NULL)
    if long is NULL:
        return None
    n = plain_length(long)
    if not finite(n) or n <= -1:
        raise RError("'length.out' must be a number that isn't negative", None)
    return math.ceil(n)


def tidy(data, whole):
    """S11: integers when asked, provided that all values are whole and fit."""
    if whole and all(abs(v) <= INT_TOP and float(v).is_integer() for v in data):
        return new_date([int(v) for v in data], whole=True)
    return new_date([as_float(v) for v in data])


def seq_date(sess, call, args):
    got, _ = fit(args, "from", "to", "by", "length.out", "along.with", "...")
    by = got.get("by")
    if by is NULL:
        raise RError("the step 'by' has to be a single value", None)
    long = "along.with" in got or got.get("length.out", NULL) is not NULL
    given = ("from" in got) + ("to" in got) + long
    if long and "along.with" not in got:
        plain_length(got["length.out"])
    if by is None and given < 2 or given != 2 and by is not None:
        raise RError("seq() needs three of the start, the end, the step and the length, or two without a step", None)
    unit, size = step_of(sess, by) if by is not None else ("days", None)
    start = end_of(got["from"], "from") if "from" in got else None
    stop = end_of(got["to"], "to") if "to" in got else None
    n = wanted_length(got)
    if n == 0:  # S15
        if unit != "days":
            raise NotSupported("a sequence by month, quarter or year without any date")
        return new_date([], whole=True)
    if by is None:  # S13: without a step the ends count as whole days, cut towards 1970
        start, stop = (v if v is None else math.trunc(v) for v in (start, stop))
        far = [v for v in (start, stop) if v is not None and abs(v) > INT_TOP]
        if far:
            raise RError("a sequence without 'by' needs ends within 2147483647 days of 1970", None)
        if n is not None and start is not None and stop is not None:
            return equal_parts(start, stop, n)
        size = 1 if n is not None or stop >= start else -1
    else:
        if n is None and start == stop:  # S8
            return got["from"]
        if not math.isfinite(size):  # S12
            raise RError("'by' must be a finite number", None)
        if n is None and size == 0:  # S14
            raise RError("invalid '(to - from)/by'", None)
        if n is None and unit == "days" and (stop > start) != (size > 0):
            raise RError("wrong sign in 'by' argument", None)
    if unit == "days":
        return by_days(size, start, stop, n, by)
    if stop is not None:
        stop = math.floor(stop)
    out = by_calendar(unit, size, start, stop, n)
    if start is not None and stop is not None and len(out.data) == 1:  # S9
        label = names_of(got["from"])
        return new_date([float(math.floor(start))], names=label and label[:1])
    label = names_of(got["from"] if start is not None else got["to"])
    if label and label[0] and unit == "months":
        out.attrs["names"] = chr_(label[:1] + [None] * (len(out.data) - 1))
    return out


def equal_parts(a, b, n):
    """S3: both ends are whole; each value is one exact fraction, rounded once."""
    if n == 1:
        return tidy([a], True)
    with reserve(n, "double"):
        parts = n - 1
        if (b - a) % parts == 0:
            return tidy([a + k * ((b - a) // parts) for k in range(n)], True)
        return new_date([(a * parts + k * (b - a)) / parts for k in range(parts)] + [float(b)])


def whole(x):
    return int(x) if float(x).is_integer() else x


NEAR = fractions.Fraction(1, 10**10)  # S2: this share of the distance may lie between the end and a value that still counts


def steps_between(a, b, size):
    """S2: (steps that don't pass the end, further steps that pass it by no more than the margin), exactly."""
    away, step = abs(fractions.Fraction(b) - fractions.Fraction(a)), abs(fractions.Fraction(size))
    inside = away // step
    return inside, away * (1 + NEAR) // step - inside


def by_days(size, start, stop, n, by):
    """S2, S11."""
    size = whole(size)
    anchor = whole(stop if start is None else start)
    whole_type = type(size) is int and abs(size) <= INT_TOP
    past = 0
    if n is None:
        inside, past = steps_between(start, stop, size)
        if inside + past >= 2**53:
            raise RError("the sequence would be too long", None)
        n = inside + 1
        stored = type(start) is int and type(stop) is int and (kind(by) == "text" or kind(by) == "number" and by.type == "integer")
        whole_type = size in (1, -1) or stored
    if type(anchor) is not type(size):
        size = float(size)  # S2: so a value beyond the doubles is infinite
    with reserve(n + past, "double"):
        if start is None:
            data = [anchor - k * size for k in range(n - 1, -1, -1)]
        else:
            data = [anchor + k * size for k in range(n)]
        if stop is not None and start is not None:
            if (data[-1] - stop) * size > 0:
                data[-1] = stop  # the last digit of a value inside may still be rounded past the end
            data += [whole(stop)] * past
        return tidy(data, whole_type)


def by_calendar(unit, size, start, stop, n):
    """S5-S7: units counted from one end; the day of the month is kept and runs over when it doesn't exist."""
    anchor = math.floor(start if start is not None else stop)
    limit = stop if start is not None else None
    past = NotSupported("seq.Date() with a calendar step past the integer range")  # J8
    for day in (anchor, limit):
        if day is not None and not daycount.FIRST_DAY + 366 <= day <= LAST_YEARS_END:
            raise past
    y, m, d, _ = daycount.civil(anchor)
    if n is None:
        ly, lm, _, _ = daycount.civil(math.floor(limit))
        away = ly - y if unit == "years" else (ly - y) * 12 + lm - m
        if away * size < 0:
            raise RError("wrong sign in 'by' argument", None)
        n = away // size + 1
    counts = range(n) if start is not None else range(1 - n, 1)
    base = m - 1 if unit == "months" else y - 1900
    out = []
    with reserve(n, "double"):
        for k in counts:
            at = base + k * size
            if abs(at) > INT_TOP:
                raise past
            if unit == "months":
                day = daycount.day_number(y + at // 12, at % 12 + 1, d)
            else:
                day = daycount.day_number(1900 + at, m, d)
            if day > LAST_YEARS_END:
                raise past
            if limit is not None and (day > limit if size > 0 else day < limit):
                continue
            out.append(float(day))
    return new_date(out)


# ------------------------------------------------------------ cutting

def unit_starts(low, high, step, monday):
    """C1: first days of the intervals from the unit that holds low until high is covered."""
    unit, word, count = step
    if daycount.civil(high)[0] == INT_TOP and unit != "days":  # J8
        raise NotSupported("cut() by month or year in the year 2147483647")
    if unit == "days":
        if word == "week":
            low -= (daycount.weekday(low) - (1 if monday else 0)) % 7
        n = (high - low) // count + 1
        make = lambda k: low + k * count
    else:
        count *= 12 if unit == "years" else 1
        y, m, _, _ = daycount.civil(low)
        m = 0 if unit == "years" else (m - 1) // 3 * 3 if word == "quarter" else m - 1
        ey, em, _, _ = daycount.civil(high)
        n = ((ey - y) * 12 + em - 1 - m) // count + 1
        make = lambda k: daycount.day_number(y + (m + k * count) // 12, (m + k * count) % 12 + 1, 1)
    with reserve(n, "character", (n, "double")):
        return [make(k) for k in range(n)]


def factor_of(codes, labels, ordered):
    levels = []
    place = {}
    turn = [None]
    for t in labels:
        if t not in place:
            levels.append(t)
            place[t] = len(levels)
        turn.append(place.get(t))
    return RVector("integer", [None if c is None else turn[c] for c in codes],
                   {"levels": chr_(levels), "class": chr_(["ordered", "factor"] if ordered else ["factor"])})


def label_texts(labels, many):
    """C7."""
    k = kind(labels)
    if k == "text":
        texts = labels.data
    elif k == "factor":
        texts = factor_text(labels).data
    elif k == "date":
        texts = plain_texts(numbers(labels))
    elif k == "number" and labels.type != "logical":
        texts = to_strings(plain(labels))
    else:
        raise RError("'labels' must be FALSE or a text for each interval", None)
    if None in texts:
        raise RError("'labels' must not hold a missing value", None)
    if len(texts) != many:
        raise RError("the number of labels isn't the number of intervals", None)
    return texts


def left_ends(starts):
    """C3: the labels when none are given."""
    texts = plain_texts(RVector("double", starts, None))
    if len(set(texts)) < len(texts):
        raise NotSupported("cut() with two intervals that would have the same label; give 'labels'")
    return texts


def cut_date(sess, call, args):
    got, rest = fit(args, "x", "breaks", "labels", "start.on.monday", "right", "...")
    x = need_date(need(got, "x"), "cut()")
    breaks = need(got, "breaks")
    if any(not name for name, _ in rest):  # C11
        raise NotSupported("a further argument of cut() without a name")
    right = "right" in got and truth(got["right"], "right")
    monday = "start.on.monday" not in got or truth(got["start.on.monday"], "start.on.monday")
    more, _ = fit(rest, "include.lowest", "dig.lab", "ordered_result", "...")
    lowest = "include.lowest" in more and truth(more["include.lowest"], "include.lowest")
    ordered = "ordered_result" in more and truth(more["ordered_result"], "ordered_result")
    k = kind(breaks)
    known = present(x.data)
    starts = None
    if k == "text":
        if len(breaks.data) != 1:
            raise RError("'breaks' as text has to be a single string", None)
        step = step_from_text(sess, breaks.data[0])
        if step[1] < 1:
            raise RError("the number in 'breaks' must be at least 1", None)
        if not known:
            raise RError("cut() needs a date that isn't missing", None)
        if not all(map(in_calendar, known)):
            raise RError("cut() by a unit needs dates of the calendar", None)
        word = unit_word(breaks.data[0].split(" ")[breaks.data[0].count(" ", 0, -1)].strip())
        starts = unit_starts(math.floor(min(known)), math.floor(max(known)), step[:1] + (word,) + step[1:], monday)
        many = len(starts)
        codes = [None if v is None or v != v else bisect.bisect_left(starts, v) if right else bisect.bisect_right(starts, v)
                 for v in x.data]
        codes = [(1 if lowest and v == starts[0] else None) if c == 0 else c for c, v in zip(codes, x.data)]
    elif k == "date":
        ends = sorted(present(numbers(breaks).data))
        if len(ends) < 2:
            raise RError("'breaks' must hold at least two dates", None)
        if any(a == b for a, b in zip(ends, itertools.islice(ends, 1, None))):
            raise RError("'breaks' must not hold a date twice", None)
        starts = ends[:-1]
        many = len(starts)
        codes = [None if v is None or v != v else interval(ends, v, right, lowest) for v in x.data]
    elif k == "number" and breaks.type != "logical":
        if len(breaks.data) != 1:
            raise RError("'breaks' has to be dates, one number or one text", None)
        if not known:
            raise RError("cut() needs a date that isn't missing", None)
        many, codes = equal_intervals(x.data, breaks, right)
    else:
        raise RError("'breaks' must be dates, a number or a text like \"month\"", None)
    labels = got.get("labels", NULL)
    if isinstance(labels, RVector) and labels.type == "logical" and labels.data == [False]:
        return int_(codes)
    if labels is not NULL:
        texts = label_texts(labels, many)
    else:
        texts = left_ends(starts if starts is not None else agreed_starts(x.data, codes, equal_starts(known, many)))
    return factor_of(codes, texts, ordered)


def equal_intervals(data, breaks, right):
    """C6: (n, codes) for n intervals of equal length from the least to the greatest date, in exact arithmetic."""
    n = one_number(breaks, "breaks")
    if not finite(n) or n < 2:
        raise RError("'breaks' must be the number of intervals, at least 2", None)
    n = int(n)
    if n > INT_TOP:
        raise NotSupported("cut() into so many intervals")
    known = present(data)
    if not all(map(math.isfinite, known)):
        raise RError("cut() into intervals needs finite dates", None)
    exact = int if all(float(v).is_integer() for v in known) else fractions.Fraction
    low = exact(min(known))
    size = exact(max(known)) - low
    codes = []
    for v in data:
        if v is None or v != v:
            codes.append(None)
        elif size == 0:
            codes.append((n + 1) // 2 if right else n // 2 + 1)  # C8: one date stands in the middle
        else:
            away = (exact(v) - low) * n
            codes.append(max(1, math.ceil(fractions.Fraction(away, size))) if right else min(n, away // size + 1))
    return n, codes


def agreed_starts(data, codes, starts):
    """J4: the left ends, when the first date of x in each interval is one of its first day, and these stand in their order."""
    first = {}
    for v, code in zip(data, codes):
        if code is not None:
            first.setdefault(code, v)
    if [(k, math.floor(v)) for k, v in first.items()] != list(enumerate(starts, 1)):
        raise NotSupported("cut() of dates into a number of intervals when one doesn't begin with a date of x; give 'labels'")
    return starts


def equal_starts(known, n):
    """C3: the days that hold the left ends of n equal intervals."""
    exact = int if all(float(v).is_integer() for v in known) else fractions.Fraction
    low = exact(min(known))
    size = exact(max(known)) - low
    if n > size + 1:  # more intervals than days
        raise NotSupported("cut() with two intervals that would have the same label; give 'labels'")
    with reserve(n, "double"):
        return [as_float((low * n + k * size) // n) for k in range(n)]


def interval(ends, v, right, lowest):
    """C2: number of the interval, or None outside."""
    at = bisect.bisect_left(ends, v) if right else bisect.bisect_right(ends, v)
    if lowest and at == (0 if right else len(ends)) and v == ends[0 if right else -1]:
        at = 1 if right else len(ends) - 1
    return at if 0 < at < len(ends) else None


ROUND_UNITS = ("secs", "mins", "hours", "days", "months", "years")


def trunc_date(sess, call, args):
    """C4."""
    got, _ = fit(args, "x", "units", "...")
    x = need_date(need(got, "x"), "trunc()")
    word = "secs"
    u = got.get("units", NULL)
    if u is not NULL and not (isinstance(u, RVector) and tuple(u.data) == ROUND_UNITS):
        if not isinstance(u, RVector) or u.type != "character" or len(u.data) != 1:
            raise RError("'units' must be one string", None)
        near = [w for w in ROUND_UNITS if u.data[0] and w.startswith(u.data[0])]
        if len(near) != 1:
            raise RError("'units' must be one of " + ", ".join(ROUND_UNITS), None)
        word = near[0]
    out = []
    attrs = filled_names(x)
    if word in ("months", "years"):
        for v in x.data:
            if not in_calendar(v):
                out.append(None)
                continue
            _, _, d, k = daycount.civil(math.floor(v))
            out.append(float(math.floor(v) - (d - 1 if word == "months" else k)))
    else:
        out = [float(math.floor(v)) if finite(v) else v for v in x.data]
    return date(RVector("double", out, attrs))


def round_date(sess, call, args):
    """C5: the number of the day is rounded; digits as in round() of numbers."""
    x, more = digits_only("round", args)
    return date(own("round", [("x", as_double(need_date(x, "round()")))] + more))


def signif_date(sess, call, args):
    """C5, O6: never a value; with units= the refusal says why."""
    got, rest = fit(args, "x", "...")
    if "x" in got:
        no_units("signif", got["x"], rest)
    raise RError("signif() isn't defined for these values", None)


# ------------------------------------------------------------ registration

NO_MATH = ("sqrt", "exp", "expm1", "log", "log1p", "log2", "log10", "cos", "sin", "tan", "acos", "asin", "atan", "cosh",
           "sinh", "tanh", "gamma", "lgamma", "cumsum", "cumprod", "cummax", "cummin")
SIDES = {"range": (min, max), "max": (max,), "min": (min,)}
FUNCTIONS = {
    "as.Date": as_date, "strftime": strftime, "format.Date": or_summary(format_summary, format_date),
    "as.character.Date": as_character_date, "print.Date": or_summary(print_summary, print_date),
    "weekdays": _calendar_words("weekdays()", "%a", "%A"), "months": _calendar_words("months()", "%b", "%B"),
    "quarters": quarters, "julian": julian, "difftime": difftime, "as.difftime": as_difftime,
    "units": units_get, "units<-": units_set, "as.double.difftime": span_as_double, "as.numeric.difftime": span_as_double,
    "format.difftime": or_summary(format_summary, format_span), "print.difftime": or_summary(print_summary, print_span),
    "mean.Date": mean_date, "mean.difftime": mean_span, "c.Date": join_dates, "c.difftime": join_spans,
    "seq.Date": seq_date, "cut.Date": cut_date, "trunc.Date": trunc_date, "round.Date": round_date, "signif.Date": signif_date,
    "sum.difftime": summary_of_spans("sum", ()),
    **{name + ".difftime": rounding(name) for name in ("round", "signif", "floor", "ceiling", "trunc", "abs", "sign")},
    **{name + ".Date": summary_of_dates(name, pair) for name, pair in SIDES.items()},
    **{name + ".difftime": summary_of_spans(name, pair) for name, pair in SIDES.items()},
    **{name: undefined(name.split(".")[0]) for name in ("sum.Date", "prod.Date", "prod.difftime")},
}
for _class in ("Date", "difftime"):
    FUNCTIONS.update({name + "." + _class: f for name, f in {
        "summary": summarize, "sort": sort_values, "diff": lagged, "as.list": as_list, "is.numeric": never,
        **{name: undefined(name) for name in ("any", "all") + NO_MATH + (("abs", "sign", "floor", "ceiling") if _class == "Date" else ())},
        **{name: subset(name) for name in ("[", "[[")}, **{name + "<-": replace(name + "<-") for name in ("[", "[[")},
        **{op: operator(op) for op in OPERATORS},
    }.items()})


def _holding(name, f):
    """J5: f with the bytes reserved that it holds beside each value of its arguments, the result with them (measured).
    J11: an error inside with() names the call; Rill's with() asks for it."""
    each = 400 if name.startswith("as.list") else 80

    def run(sess, call, args):
        held = many = 0
        for _, v in args:
            if isinstance(v, (RVector, RList)):
                n = len(v.data)
                many += n
                held += n * (328 if v.type == "character" or is_factor(v) else each)
        try:
            if held < 1 << 18:
                return f(sess, call, args)
            with reserve(many, "logical", extra_bytes=held - 8 * many):
                return f(sess, call, args)
        except RError as err:
            if err.call is None and sess.scopes:
                err.call = call
            raise
    return run


FUNCTIONS = {_name: _holding(_name, f) for _name, f in FUNCTIONS.items()}
