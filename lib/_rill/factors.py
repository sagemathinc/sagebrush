"""A3's factors (design/rill.md §4): factor, ordered, levels, nlevels, is.factor, is.ordered, droplevels,
as.vector and cut, and what a factor means to `[`, the as.* coercions and the is.* tests (access.py) and to
print (base.py).  What each returns, prints and refuses is R 4.5.3's (rill-tests/fac/); each result's whole peak
is reserved before it is built (§8.5).

A factor is an integer vector of codes (1 is the first level, NA a missing value) with two attributes: "levels",
a character vector, and "class", "factor" (or "ordered", "factor"); its names, when it has them, come first.
Levels are ordered as R orders them: numbers by value, strings by R's collation (collate.py).

Each builtin is called as f(session, call, args), args being (formal or name, value) after R's matching.
"""

import math

from . import collate, mem
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RVector, chr_, has_class, sym


def is_factor(v):
    return isinstance(v, RVector) and bool(v.attrs) and "factor" in _class(v)


def _class(v):
    c = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return c.data if c is not None else []


def levels_of(f):
    return f.attrs["levels"].data


def labels_of(f):
    """A factor's values as strings (None where NA): each code's level.  Codes that aren't integers within the
    levels (arithmetic on a factor and an ordered one makes them) are R's "malformed factor"."""
    lev = levels_of(f)
    if f.type != "integer" or any(c is not None and not 1 <= c <= len(lev) for c in f.data):
        err = RError("malformed factor", Lang(sym("as.character.factor"), [(None, sym("x"))]))
        err.frames = ["as.character", "as.character.factor"]
        raise err
    return [None if c is None else lev[c - 1] for c in f.data]


def make(codes, levels, ordered=False, names=None):
    attrs = {}
    if names is not None:
        attrs["names"] = names
    attrs["levels"] = RVector("character", levels)
    attrs["class"] = RVector("character", ["ordered", "factor"] if ordered else ["factor"])
    return RVector("integer", codes, attrs)


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _flag(v, what):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None and not v.attrs:
        return v.data[0]
    raise NotSupported("%s other than TRUE or FALSE" % what)


def _strings(v, what):
    """An atomic vector's elements as R's as.character makes them (None: NA)."""
    from .base import coerce_elt
    if is_factor(v):
        return labels_of(v)
    if not isinstance(v, RVector) or v.type == "complex" or (v.attrs and set(v.attrs) != {"names"}):
        raise NotSupported("%s of this kind of value" % what)
    return [coerce_elt(e, v.type, "character") for e in v.data]


def _sorted_unique(x, skey=collate.key):
    """x's distinct non-NA values in R's order (numbers by value, strings by R's collation, skey their key
    function: collate.Sorting's), as level strings."""
    from .base import coerce_elt
    seen = set()
    vals = []
    nan = False
    for e in x.data:
        if e is None:
            continue
        if x.type == "double" and e != e:
            # (NaN isn't NA: it is a level of its own, after every number, R 4.5.3)
            nan = True
            continue
        if e in seen:
            continue
        seen.add(e)
        vals.append(e)
    if x.type == "character":
        vals.sort(key=skey)
    else:
        vals.sort()
    return [coerce_elt(e, x.type, "character") for e in vals] + (["NaN"] if nan else [])


# ---------------------------------------------------------------- factor and ordered

def factor(sess, call, args, force_ordered=False):
    """factor(x = character(), levels, labels = levels, exclude = NA, ordered = is.ordered(x)); ordered() is
    factor() with ordered TRUE, whatever x is (R 4.5.3: ordered(factor("x")) is ordered)."""
    x = _arg(args, "x")
    if x is MISSING or x is NULL:
        x = RVector("character", [])
    if not isinstance(x, RVector) or x.type == "complex":
        raise NotSupported("factor() of this kind of value")
    was_factor = is_factor(x)
    if x.attrs and not was_factor and set(x.attrs) != {"names"}:
        raise NotSupported("factor() of a vector with attributes other than names")
    n = len(x.data)
    names = x.attrs.get("names") if x.attrs else None
    o = _arg(args, "ordered")
    if force_ordered:
        ordered = True
    else:
        ordered = "ordered" in _class(x) if o is MISSING else _flag(o, "ordered =")
    if _arg(args, "nmax") is not MISSING:
        raise NotSupported("factor(nmax =)")
    # (the codes, the values as strings, the levels, and when they are sorted the levels' collation keys, at most
    # one a value)
    sorting = x.type == "character" and _arg(args, "levels") is MISSING and not was_factor
    with collate.Sorting(lambda extra: mem.reserve(n, "integer", (n, "character"), (n, "character"), extra_bytes=extra),
                         x.data if sorting else []) as skey:
        values = _strings(x, "factor()")
        lv = _arg(args, "levels")
        if lv is MISSING:
            if was_factor:
                used = {c for c in x.data if c is not None}
                levels = [l for k, l in enumerate(levels_of(x)) if k + 1 in used]
            else:
                levels = _sorted_unique(x, skey)
        else:
            levels = _strings(lv, "factor(levels =)")
            if any(l is None for l in levels):
                raise NotSupported("factor() with NA among the levels")
        ex = _arg(args, "exclude")
        if ex is not MISSING and not (isinstance(ex, RVector) and ex.type == "logical" and ex.data == [None]):
            excluded = _strings(ex, "factor(exclude =)")
            if lv is MISSING and None not in excluded and any(s is None for s in values):
                # (R: an exclude without NA makes NA a level of its own, sorted last, which Rill doesn't model yet;
                # refused, never a level lost)
                raise NotSupported("factor() whose exclude = keeps NA as a level")
            drop = set(s for s in excluded if s is not None)
            levels = [l for l in levels if l not in drop]
        if len(set(levels)) != len(levels):
            raise NotSupported("factor() with duplicated levels")
        where = {l: k + 1 for k, l in enumerate(levels)}
        codes = [None if s is None else where.get(s) for s in values]
        lab = _arg(args, "labels")
        if lab is not MISSING:
            labels = _strings(lab, "factor(labels =)")
            k = len(levels)
            if len(labels) == k:
                if len(set(labels)) != k or any(l is None for l in labels):
                    raise NotSupported("factor() with duplicated or NA labels")
                levels = labels
            elif len(labels) == 1 and k == 0:
                # (one label and no levels: that label is the factor's one level, R 4.5.3)
                if labels[0] is None:
                    raise NotSupported("factor() with an NA label")
                levels = labels
            elif len(labels) == 1:
                # (one prefix, pasted to each level's position: an NA prefix is "NA", R 4.5.3)
                prefix = "NA" if labels[0] is None else labels[0]
                levels = ["%s%d" % (prefix, i + 1) for i in range(k)]
            else:
                raise RError("invalid 'labels'; length %d should be 1 or %d" % (len(labels), k), call)
        return make(codes, levels, ordered, RVector("character", list(names.data)) if names is not None else None)


def ordered(sess, call, args):
    return factor(sess, call, args, force_ordered=True)


# ---------------------------------------------------------------- levels, nlevels, is.factor, is.ordered

def levels(sess, call, args):
    x = args[0][1]
    lev = x.attrs.get("levels") if isinstance(x, RVector) and x.attrs else None
    if lev is None:
        return NULL
    return RVector("character", list(lev.data))


def nlevels(sess, call, args):
    x = args[0][1]
    lev = x.attrs.get("levels") if isinstance(x, RVector) and x.attrs else None
    return RVector("integer", [0 if lev is None else len(lev.data)])


def is_factor_(sess, call, args):
    return RVector("logical", [is_factor(args[0][1])])


def is_ordered(sess, call, args):
    return RVector("logical", ["ordered" in _class(args[0][1])])


def droplevels(sess, call, args):
    """droplevels(x): a factor without the levels no element has, the rest in their order."""
    x = _arg(args, "x")
    if not is_factor(x):
        raise NotSupported("droplevels() of this kind of value")
    if len(args) > 1:
        raise NotSupported("droplevels() with more arguments")
    n = len(x.data)
    with mem.reserve(n, "integer", (len(levels_of(x)), "character")):
        used = sorted({c for c in x.data if c is not None})
        new = {c: k + 1 for k, c in enumerate(used)}
        lev = levels_of(x)
        names = x.attrs.get("names")
        return make([None if c is None else new[c] for c in x.data], [lev[c - 1] for c in used], "ordered" in _class(x),
                    names)


# ---------------------------------------------------------------- as.vector

def as_vector(sess, call, args):
    """as.vector(x) (mode "any"): a factor's labels as strings; an atomic vector without its attributes."""
    x = _arg(args, "x")
    mode = _arg(args, "mode")
    if mode is not MISSING and not (isinstance(mode, RVector) and mode.type == "character" and mode.data == ["any"]):
        raise NotSupported("as.vector() with a mode other than \"any\"")
    if x is NULL:
        return NULL
    if not isinstance(x, RVector):
        raise NotSupported("as.vector() of this kind of value")
    n = len(x.data)
    if is_factor(x):
        with mem.reserve(n, "character"):
            return RVector("character", labels_of(x))
    if x.attrs and not set(x.attrs) <= {"names", "dim", "dimnames"}:
        # (a matrix's or array's dim and dimnames go with its names, R 4.5.3: as.vector(array(1:8, c(2, 2, 2))) is
        # 1:8; a classed value keeps its refusal)
        raise NotSupported("as.vector() of a vector with these attributes")
    with mem.reserve(n, x.type):
        return RVector(x.type, list(x.data))


# ---------------------------------------------------------------- cut

# the most significant digits cut's labels are written with (R reduces dig.lab past this, with a warning), and the
# most intervals a number of breaks may ask for (R's integer range less one: its breaks are one more)
MAX_DIG = 50
MAX_INTERVALS = 2 ** 31 - 2


# (the classes with an S3 method of cut besides cut.default)
CUT_METHOD_CLASSES = {"Date", "POSIXt", "POSIXct", "POSIXlt"}


def cut(sess, call, args):
    """cut(x, breaks, labels = NULL, include.lowest = FALSE, right = TRUE, dig.lab = 3, ordered_result = FALSE):
    each number's interval among the breaks, as a factor of labels "(a,b]" (or "[a,b)" with right = FALSE).  A
    single number of breaks divides the range into that many equal intervals, its outer limits moved out by 0.1%
    of the range (?cut).  A Date goes to cut.Date (_cut_date)."""
    x = _arg(args, "x")
    if has_class(x, "Date"):
        return _cut_date(call, args, x)
    cls = (getattr(x, "attrs", None) or {}).get("class")
    if cls is not None and set(cls.data) & CUT_METHOD_CLASSES:
        raise NotSupported("cut() of a date-time")
    # (R 4.5.3 checks x in the S3 method before it uses breaks: cut(NA) is "'x' must be numeric", and
    # cut(1:3) "argument "breaks" is missing", both in cut.default(...) with "Calls: cut -> cut.default"; is.numeric
    # is FALSE for a difftime, so cut(as.Date(0:2) - as.Date(0)) is "'x' must be numeric" too, #3628)
    if not (isinstance(x, RVector) and x.type in ("integer", "double")) or is_factor(x) or has_class(x, "difftime"):
        raise RError("'x' must be numeric", call)
    br = _arg(args, "breaks")
    if br is MISSING:
        raise RError('argument "breaks" is missing, with no default', call)
    if x.attrs and set(x.attrs) != {"names"}:
        raise NotSupported("cut() of this kind of value")
    if not (isinstance(br, RVector) and br.type in ("integer", "double") and br.data):
        raise NotSupported("cut() with these breaks")
    codes, levels, k, ordered = _cut(call, x, br, args, True)
    if levels is None:
        return RVector("integer", codes)
    return _merged(codes, levels, ordered)


def _merged(codes, levels, ordered):
    """The factor of codes and levels, levels written alike made one (R's levels<-: cut(c(1, 5, 9), 2, labels =
    c("a", "a")) has the one level "a", and cut(as.Date(c(0.1, 0.3)), 2) the one level "1970-01-01")."""
    first = {}
    to = [first.setdefault(l, len(first) + 1) for l in levels]
    if len(first) == len(levels):
        return make(codes, levels, ordered)
    return make([None if c is None else to[c - 1] for c in codes], list(first), ordered)


def _cut(call, x, br, args, right_default, dated=False):
    """The codes, the levels (None for labels = FALSE) and the number of intervals of cut.default(x, br, ...): x a
    numeric vector, br numeric breaks (one, a number of intervals).  dated: the default levels are left to the
    caller (cut.Date's), None here; and ordered_result."""
    right = right_default if _arg(args, "right") is MISSING else _flag(_arg(args, "right"), "cut(right =)")
    lowest = False if _arg(args, "include.lowest") is MISSING else _flag(_arg(args, "include.lowest"), "cut(include.lowest =)")
    o = _arg(args, "ordered_result")
    ordered = False if o is MISSING else _flag(o, "cut(ordered_result =)")
    dl = _arg(args, "dig.lab")
    dig = 3
    if dl is not MISSING:
        if not (isinstance(dl, RVector) and dl.type in ("integer", "double") and len(dl.data) == 1 and dl.data[0] is not None):
            raise NotSupported("cut(dig.lab =) other than a number")
        d = dl.data[0]
        # (R: NA, NaN and Inf are errors; a fraction steps from itself, 2.5 to 11.5, to labels Rill doesn't model;
        # past 50 digits R warns and uses 50)
        if not math.isfinite(d) or d != int(d):
            raise NotSupported("cut(dig.lab =) other than a whole number")
        if d > MAX_DIG:
            raise NotSupported("cut(dig.lab =) past %d" % MAX_DIG)
        dig = int(d)
    n = len(x.data)
    if len(br.data) == 1:
        nb = br.data[0]
        # (R: fewer than 2, NA or -Inf is "invalid number of intervals" from the S3 method; Inf, or more than an
        # integer holds, an error from seq.int; a fraction is truncated; all refused, A1.3)
        if nb is None or not math.isfinite(nb) or nb != int(nb) or not 2 <= nb <= MAX_INTERVALS:
            raise NotSupported("cut() with this number of breaks")
        k = int(nb)
    else:
        k = len(br.data) - 1
    # (the whole peak, before any of it is built: the numbers as doubles, the breaks, the codes and the labels)
    with mem.reserve(n, "integer", (n, "double"), (k + 1, "double"), (k, "character")):
        xs = [None if e is None or (x.type == "double" and e != e) else float(e) for e in x.data]
        if len(br.data) == 1:
            lo = hi = None
            for e in xs:
                if e is None:
                    continue
                if math.isinf(e):
                    # (R stops: the range's end isn't finite, its message naming seq.int, A1.3)
                    raise NotSupported("cut() into intervals of a range with an infinite end")
                lo = e if lo is None or e < lo else lo
                hi = e if hi is None or e > hi else hi
            if lo is None:
                raise NotSupported("cut() of no finite values")
            dx = hi - lo
            if dx == 0:
                # (R: values all equal to v are cut over v -/+ |v| / 1000, or -/+ 1/1000 for 0: cut(c(4, 4), 2) has
                # levels "(3.996,4]" "(4,4.004]")
                dx = abs(lo) or 1.0
                lo, hi = lo - dx / 1000, hi + dx / 1000
                step = (hi - lo) / k
                breaks = [lo + j * step for j in range(k)] + [hi]
            else:
                step = dx / k
                breaks = [lo + j * step for j in range(k + 1)]
                breaks[0], breaks[-1] = lo - dx / 1000, hi + dx / 1000
        else:
            breaks = sorted(float(e) for e in br.data if e is not None)
            if len(breaks) != len(br.data) or any(b != b or math.isinf(b) and not dated for b in breaks):
                raise NotSupported("cut() with NA or infinite breaks")
            if len(set(breaks)) != len(breaks):
                raise RError("'breaks' are not unique", call)
        lab = _arg(args, "labels")
        if lab is MISSING or lab is NULL:
            levels = None if dated else _interval_labels(breaks, dig, right, lowest)
        elif isinstance(lab, RVector) and lab.type == "logical" and lab.data == [False]:
            levels = None
        else:
            levels = _strings(lab, "cut(labels =)")
            if len(levels) != k:
                raise RError("number of intervals and length of 'labels' differ", call)
            if any(l is None for l in levels):
                # (R keeps an NA level, which Rill's factors don't model)
                raise NotSupported("cut() with NA labels")
        codes = []
        for e in xs:
            codes.append(None if e is None else _interval(e, breaks, right, lowest))
        return codes, levels, k, ordered


# cut.Date's interval units (?cut.Date: "day", "week", "month", "quarter" or "year", optionally preceded by an
# integer and a space, or followed by "s"), each step as (days, months)
_DATE_UNITS = {"day": (1, 0), "week": (7, 0), "month": (0, 1), "quarter": (0, 3), "year": (0, 12)}
_DATE_ARGS = ("x", "breaks", "labels", "include.lowest", "right", "ordered_result", "start.on.monday")


def _cut_date(call, args, x):
    """cut.Date(x, breaks, labels = NULL, start.on.monday = TRUE, right = FALSE, ...), as R runs it (?cut.Date, and
    R 4.3.3 run as a black box, #3628): breaks a number of intervals, Dates, or an interval of days, weeks, months,
    quarters or years; then cut.default of the day numbers, right = FALSE by default.  Its default levels are Dates:
    the left end of each interval, or for a number of intervals the first element of x in each, in x's order."""
    from . import dates

    def method_error(message):
        err = RError(message, Lang(sym("cut.Date"), call.args))
        err.frames = ["cut", "cut.Date"]
        return err

    if set(x.attrs) - {"names", "class"} or x.attrs["class"].data != ["Date"] or x.type not in ("integer", "double"):
        raise NotSupported("cut() of this kind of Date")
    # (cut.Date's fourth formal is start.on.monday and its fifth right, not cut.default's: those after labels are
    # taken only by name; start.on.monday by any prefix, R: cut(d, "week", start = FALSE))
    named = [name for name, _ in call.args if name]
    monday = MISSING
    for name, v in args:
        if name and name not in _DATE_ARGS and "start.on.monday".startswith(name):
            monday = v
        elif name not in _DATE_ARGS or name not in ("x", "breaks", "labels", "start.on.monday") \
                and not any(name.startswith(n) for n in named):
            raise NotSupported("cut() of a Date with these arguments")
    br = _arg(args, "breaks")
    if br is MISSING:
        raise method_error('argument "breaks" is missing, with no default')
    monday = _arg(args, "start.on.monday", monday)
    n = len(x.data)
    count = None
    week = False
    # (the day numbers and their finite copy, reserved before they are built)
    with mem.reserve(n, "double", (n, "double")):
        days = [None if e is None or e != e else float(e) for e in x.data]
        plain = RVector("double", days)
        if has_class(br, "Date"):
            if set(br.attrs) - {"names", "class"} or br.attrs["class"].data != ["Date"] or br.type not in ("integer", "double"):
                raise NotSupported("cut() of a Date with these breaks")
            # (sorted, which drops NA, R: cut(d, as.Date(c(0, NA, 10))) has the one interval [0, 10); one break left
            # is a number of intervals, cut(as.Date(0:4), as.Date(c(3, NA)), labels = FALSE) is 1 1 2 3 3)
            breaks = sorted(float(e) for e in br.data if e is not None and e == e)
            if len(breaks) == 1:
                count = RVector("double", breaks)
            elif len(breaks) < 2:
                raise NotSupported("cut() with this number of breaks")
        elif isinstance(br, RVector) and br.attrs and set(br.attrs) != {"names"}:
            raise NotSupported("cut() of a Date with these breaks")
        elif isinstance(br, RVector) and br.type in ("integer", "double") and len(br.data) == 1:
            count = RVector(br.type, br.data)
        elif isinstance(br, RVector) and br.type == "character" and len(br.data) == 1 and br.data[0]:
            spec = br.data[0].split(" ")
            # (R takes any prefix of a unit, "d" or "mon"; anything else is its error)
            units = [u for u in ("days", "weeks", "months", "quarters", "years") if spec[-1] and u.startswith(spec[-1])]
            if len(spec) > 2 or not units:
                raise method_error("invalid specification of 'breaks'")
            # (R reads the count as as.integer does, "1.5" as 1 and "1e1" as 10, an integer's range or its error:
            # only digits here)
            if len(spec) == 2 and not (spec[0].isdigit() and spec[0].isascii()):
                raise NotSupported("cut() of a Date by this interval")
            step = int(spec[0]) if len(spec) == 2 else 1
            if not 1 <= step <= 2 ** 31 - 1:
                raise NotSupported("cut() of a Date by this interval")
            finite = [e for e in days if e is not None]
            if not finite or not all(math.isfinite(e) and dates.writable(e) for e in finite):
                # (R warns and stops for no dates, and stops for an infinite one or one past the years it writes:
                # "'from' must be a finite number")
                raise NotSupported("cut() of a Date by an interval without finite dates in R's years")
            lo, hi = math.floor(min(finite)), max(finite)
            each_day, each_month = _DATE_UNITS[units[0][:-1]]
            week = each_day == 7
            if each_day:
                if week:
                    monday = True if monday is MISSING else _flag(monday, "cut(start.on.monday =)")
                    # (back to the Monday, or the Sunday, on or before the first date: 1970-01-01 was a Thursday)
                    lo -= (lo + (3 if monday else 4)) % 7
                step *= each_day
                k = int((hi - lo) // step) + 1
            else:
                d, year = dates._parts(lo)
                first = year * 12 + d.month - 1
                first -= first % each_month
                step *= each_month
                d, year = dates._parts(hi)
                k = (year * 12 + d.month - 1 - first) // step + 1
            # (the breaks run from the interval's start through the first break past the last date)
            if k > MAX_INTERVALS:
                raise NotSupported("cut() with this number of breaks")
            with mem.reserve(k + 1, "double"):
                if each_day:
                    breaks = [lo + j * step for j in range(k + 1)]
                else:
                    breaks = []
                    for j in range(k + 1):
                        year, month = divmod(first + j * step, 12)
                        breaks.append(float(dates._days(year, month + 1, 1)))
        elif isinstance(br, RVector) and br.type in ("logical", "integer", "double", "character"):
            # (R: cut(d, c(2, 3)), cut(d, TRUE), cut(d, NA) and cut(d, c("month", "year")))
            raise method_error("invalid specification of 'breaks'")
        else:
            raise NotSupported("cut() of a Date with these breaks")
        try:
            codes, levels, k, ordered = _cut(call, plain, count or RVector("double", breaks), args, False, dated=True)
        except RError as err:
            if err.call is call:
                err.call = Lang(sym("cut.default"), [(None, Lang(sym("unclass"), [(None, sym("x"))])),
                                                     (None, Lang(sym("unclass"), [(None, sym("breaks"))])),
                                                     ("labels", sym("labels")), ("right", sym("right")), (None, sym("..."))])
                err.frames = ["cut", "cut.Date", "cut", "cut.default"]
            raise
    lab = _arg(args, "labels")
    if lab is MISSING or lab is NULL:
        if count is not None:
            # (R: each interval's level is the first element of x in it, in x's order, not the intervals':
            # cut(as.Date(c(9, 0, 5)), 2) has levels "1970-01-10" "1970-01-01"; NA among x, an interval no element
            # is in, or one Date break, gives R's odd levels or its error "number of levels differs")
            if None in days or has_class(br, "Date"):
                raise NotSupported("cut() of a Date into a number of intervals with these values and labels")
            seen = {}
            for c, e in zip(codes, days):
                seen.setdefault(c, e)
            if len(seen) != k:
                raise NotSupported("cut() of a Date into a number of intervals, some of them empty")
            left = list(seen.values())
        else:
            left = breaks[:-1]
        with mem.reserve(k, "character"):
            levels = dates.text_of(RVector("double", left, {"class": chr_(["Date"])}))
    if levels is None:
        return RVector("integer", codes)
    return _merged(codes, levels, ordered)


def _interval(e, breaks, right, lowest):
    """The 1-based interval holding e, or None (outside, or on an excluded end)."""
    k = len(breaks) - 1
    for i in range(k):
        a, b = breaks[i], breaks[i + 1]
        if right:
            if a < e <= b or (lowest and i == 0 and e == a):
                return i + 1
        else:
            if a <= e < b or (lowest and i == k - 1 and e == b):
                return i + 1
    return None


def _interval_labels(breaks, dig, right, lowest):
    """"(a,b]" labels, each break written with `dig` significant digits, more until neighbours differ (?cut's
    dig.lab), up to 12.  Where neighbours are still equal at 12, every interval is "Range_k" instead (R 4.5.3)."""
    k = len(breaks) - 1
    # (a negative dig.lab writes every break as formatC's default, 6 significant digits, so the negative steps are
    # one try; then 0 up to 12, R 4.5.3)
    for d in ([6] if dig < 0 else []) + list(range(max(dig, 0), max(12, dig) + 1)):
        s = [_g(b, d) for b in breaks]
        if all(s[i] != s[i + 1] for i in range(k)):
            break
    else:
        return ["Range_%d" % (i + 1) for i in range(k)]
    out = []
    for i in range(k):
        lo_b = "(" if right and not (lowest and i == 0) else "["
        hi_b = "]" if right or (lowest and i == k - 1) else ")"
        out.append("%s%s,%s%s" % (lo_b, s[i], s[i + 1], hi_b))
    return out


def _g(x, d):
    """x written with d significant digits, as C's %g does (formatC's default)."""
    s = "%.*g" % (d, x + 0.0)  # (0 + breaks, as R writes them: a negative zero is "0")
    if "e" in s:
        mant, ex = s.split("e")
        s = "%se%s%02d" % (mant, ex[0], abs(int(ex)))
    return s
