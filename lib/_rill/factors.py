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
from .values import MISSING, NULL, Lang, RVector, sym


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

_NUMERIC = ("integer", "double", "logical")


def _value_key(v):
    """A number's or logical's key for matching by value, the value itself (Python's 1, 1.0 and True are one key, and
    -0.0 is 0), but NaN, which matches NaN in R's match."""
    return "NaN" if v != v else v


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
    # (the values' text and the levels': the values' own when levels = isn't given, else the given ones in their
    # place; numbers' text is long at a large scipen, mem.text_extra)
    lv0 = _arg(args, "levels")
    lv_src = lv0 if isinstance(lv0, RVector) else x
    nlev = len(lv_src.data)
    text = mem.text_extra(x) + mem.text_extra(lv_src)
    # (given numeric levels are new strings with a key and an index entry each; under a scipen that allows long
    # text the strings' allowance no longer leaves room for the key, so each pays one more allowance)
    index = [(nlev, "character"), (nlev, "integer")] if lv_src is lv0 and mem.long_text_possible(lv_src) else []
    # (given numeric or logical levels with exclude =: the kept values' list beside the kept levels' (one pointer
    # each); matching by value keys the index with the values themselves, as the text index would the strings)
    if _arg(args, "exclude") is not MISSING and isinstance(lv0, RVector) and lv0.type in _NUMERIC and not is_factor(lv0):
        index.append((nlev, "logical"))
    with collate.Sorting(lambda extra: mem.reserve(n, "integer", (n, "character"), (nlev, "character"), *index,
                                                   extra_bytes=extra + text),
                         x.data if sorting else []) as skey:
        values = _strings(x, "factor()")
        lv = _arg(args, "levels")
        if lv is MISSING:
            if was_factor:
                used = {c for c in x.data if c is not None}
                levels = [l for k, l in enumerate(levels_of(x)) if k + 1 in used]
            else:
                # (the sorted values' text, each text once: distinct doubles whose 15-digit text coincides share a
                # level, R 4.5.3, factor(c(1/3, 1/3 + 1e-16)) has one level "0.333333333333333" and codes 1 1)
                levels = list(dict.fromkeys(_sorted_unique(x, skey)))
        else:
            levels = _strings(lv, "factor(levels =)")
            if any(l is None for l in levels):
                raise NotSupported("factor() with NA among the levels")
        # (integers and logicals meet numeric and logical levels by value, not by their text: R 4.5.3,
        # factor(100000L, levels = 100000) is code 1 though the level's text is "1e+05", factor(1L, levels =
        # c(1 + 1e-15, 2)) is NA though both read "1", and FALSE is 0; doubles, strings and mixed kinds meet by
        # their text, factor(0.1 + 0.2, levels = 0.3) is code 1 and factor(100000, levels = 100000L) is NA)
        x_whole = x.type in ("integer", "logical") and not was_factor
        lv_numeric = isinstance(lv, RVector) and lv.type in _NUMERIC and not is_factor(lv)
        values_of_levels = lv.data if lv_numeric else None
        ex = _arg(args, "exclude")
        explicit_exclude = ex is not MISSING and not (isinstance(ex, RVector) and ex.type == "logical" and (
            len(ex.data) == 1 and list(ex.data) == [None]))
        if explicit_exclude:
            excluded = _strings(ex, "factor(exclude =)")
            if lv is MISSING and None not in excluded and any(s is None for s in values):
                # (R: an exclude without NA makes NA a level of its own, sorted last, which Rill doesn't model yet;
                # refused, never a level lost)
                raise NotSupported("factor() whose exclude = keeps NA as a level")
            ex_numeric = isinstance(ex, RVector) and ex.type in _NUMERIC and not is_factor(ex)
            if ex_numeric and (lv_numeric or (lv is MISSING and x_whole)):
                # (numeric or logical levels are excluded by value, whatever the values: R 4.5.3, factor(c(0, 1, 2),
                # levels = 0:2, exclude = FALSE) and factor(0:2, exclude = FALSE) drop the level 0, factor(1:2,
                # levels = 1:2, exclude = 1 + 1e-15) drops nothing; a double's own levels keep the text,
                # factor(c(1e5, 2), exclude = 100000L) keeps 1e+05)
                drop = {_value_key(v) for v in ex.data if v is not None}
                if lv_numeric:
                    kept_levels, kept_values = [], []
                    for l, v in zip(levels, values_of_levels):
                        if _value_key(v) not in drop:
                            kept_levels.append(l)
                            kept_values.append(v)
                    levels, values_of_levels = kept_levels, kept_values
                else:
                    levels = [l for l in levels
                              if _value_key(1 if l == "TRUE" else 0 if l == "FALSE" else int(l)) not in drop]
            else:
                drop = set(s for s in excluded if s is not None)
                if lv_numeric:
                    kept_levels, kept_values = [], []
                    for l, v in zip(levels, values_of_levels):
                        if l not in drop:
                            kept_levels.append(l)
                            kept_values.append(v)
                    levels, values_of_levels = kept_levels, kept_values
                else:
                    levels = [l for l in levels if l not in drop]
        lab = _arg(args, "labels")
        if len(set(levels)) != len(levels):
            if explicit_exclude:
                # (excluding a level moves the places of the ones after it; not modelled with duplicates, refused)
                raise NotSupported("factor() with duplicated levels and exclude =")
            if lab is MISSING:
                # (without labels, R's own error from levels<-, at the first level given again, R 4.5.3:
                # factor(1:3, levels = c(1, 2, 2)) is "factor level [3] is duplicated")
                seen = set()
                for k, l in enumerate(levels):
                    if l in seen:
                        break
                    seen.add(l)
                e = RError("factor level [%d] is duplicated" % (k + 1),
                           Lang(sym("levels<-"), [(None, sym("*tmp*")),
                                                  ("value", Lang(sym("as.character"), [(None, sym("levels"))]))]))
                e.frames = ("ordered", "factor") if force_ordered else ("factor",)
                raise e
            if was_factor or not isinstance(lv, RVector) or lv.attrs:
                raise NotSupported("factor() with duplicated levels of this kind")
            if x_whole and lv_numeric and any(v != v for v in values_of_levels):
                raise NotSupported("factor() with duplicated levels and NaN among them")
        # (a value takes its level's first place; a level given again matches nothing, R 4.5.3:
        # factor(1:3, levels = c(1, 2, 2), labels = c("a", "b", "c")) has levels "a" "b" "c" and codes 1 2 NA, and
        # factor(1L, levels = c(1 + 1e-15, 1 + 1e-15, 1), labels = c("a", "b", "c")) is "c", by value; one index is
        # built, of the values or of the texts, which the reservation covers)
        where = {}
        if x_whole and lv_numeric:
            for k, v in enumerate(values_of_levels):
                where.setdefault(_value_key(v), k + 1)
            codes = [None if v is None else where.get(_value_key(v)) for v in x.data]
        else:
            for k, l in enumerate(levels):
                where.setdefault(l, k + 1)
            codes = [None if s is None else where.get(s) for s in values]
        if lab is not MISSING:
            labels = _strings(lab, "factor(labels =)")
            k = len(levels)
            if len(labels) == k:
                if any(l is None for l in labels):
                    raise NotSupported("factor() with NA labels")
                # (a label given twice merges its levels into one, at the first's place, R 4.5.3:
                # factor(1:3, labels = c("a", "b", "a")) has levels "a" "b" and codes 1 2 1)
                merged = list(dict.fromkeys(labels))
                if len(merged) != k:
                    at = {l: i + 1 for i, l in enumerate(merged)}
                    codes = [None if c is None else at[labels[c - 1]] for c in codes]
                levels = merged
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

# (as.vector(x, mode)'s atomic modes, each made as as.<mode>() makes it once the attributes are gone, R 4.5.3:
# as.vector(array(1:2, 2L), mode = "double") is c(1, 2))
ATOMIC_MODES = {"logical": "logical", "integer": "integer", "numeric": "double", "double": "double",
                "complex": "complex", "character": "character"}
# (the other modes R 4.5.3 takes, refused: raw vectors, lists, expressions, symbols, pairlists and functions; any
# other string, NA or a non-string is R's "invalid 'mode' argument")
OTHER_MODES = {"raw", "list", "expression", "symbol", "name", "pairlist", "function", "closure"}


def as_vector(sess, call, args):
    """as.vector(x, mode = "any"): a factor's labels as strings; an atomic vector without its attributes, coerced
    to an atomic mode when one is given."""
    x = _arg(args, "x")
    mode = _arg(args, "mode")
    to = "any"
    if mode is not MISSING:
        m = mode.data[0] if isinstance(mode, RVector) and mode.type == "character" and len(mode.data) == 1 else None
        if m != "any" and m not in ATOMIC_MODES and m not in OTHER_MODES:
            # (a factor's error is from its S3 method's call, R 4.5.3)
            if not is_factor(x):
                raise RError("invalid 'mode' argument", call)
            one = mode.data[0] if isinstance(mode, RVector) and len(mode.data) == 1 else None
            if one is None or (isinstance(one, float) and one != one):
                # (R 4.5.3's factor method tests the mode before as.vector does: NA, NULL, none or several of them
                # are its own condition's errors, which Rill doesn't model)
                raise NotSupported("as.vector() of a factor with this mode")
            err = RError("invalid 'mode' argument", Lang(sym("as.vector"), [
                (None, Lang(sym("unclass"), [(None, sym("x"))])), (None, sym("mode"))]))
            err.frames = ["as.vector", "as.vector", "as.vector.factor", "as.vector"]
            raise err
        if m in OTHER_MODES:
            raise NotSupported("as.vector() with mode \"%s\"" % m)
        to = ATOMIC_MODES.get(m, "any")
    if x is NULL:
        return NULL if to == "any" else RVector(to, [])
    if not isinstance(x, RVector):
        raise NotSupported("as.vector() of this kind of value")
    n = len(x.data)
    if is_factor(x) and to in ("any", "character"):
        with mem.reserve(n, "character"):
            return RVector("character", labels_of(x))
    # (as.vector is a closure: a coercion's warning names its call, inside with() too, R 4.5.3's
    # "In as.vector(c("1", "x"), "numeric") : NAs introduced by coercion")
    from .access import _to
    if is_factor(x):
        # (logical from the labels, numbers from the codes, as as.logical() and as.integer() make them, R 4.5.3)
        if to == "complex":
            raise NotSupported("as.vector() of a factor with mode \"complex\"")
        if to == "logical":
            # (the labels are a temporary the result's reservation covers)
            with mem.reserve(n, "logical", (n, "character")):
                try:
                    labels = labels_of(x)
                except RError:
                    raise NotSupported("as.vector() of a malformed factor with mode \"logical\"")
                return RVector("logical", _to(RVector("character", labels), "logical", call, sess, call))
        with mem.reserve(n, to):
            return RVector(to, list(x.data) if x.type == to else _to(RVector(x.type, x.data), to, call, sess, call))
    if x.attrs and not set(x.attrs) <= {"names", "dim", "dimnames"}:
        # (a matrix's or array's dim and dimnames go with its names, R 4.5.3: as.vector(array(1:8, c(2, 2, 2))) is
        # 1:8; a classed value keeps its refusal: as.vector(<Date>, "character") is its number, not as.character's
        # date)
        raise NotSupported("as.vector() of a vector with these attributes")
    if to == "character" and x.type in ("double", "complex") and sess.options["scipen"] != 0:
        # (R 4.5.3 writes a number in fixed or scientific notation by scipen, "100000000" for 1e8 at scipen = 99;
        # Rill's character coercion doesn't read scipen yet)
        raise NotSupported("as.vector() of a number to character with options(scipen =) set")
    if to != "any":
        with mem.reserve(n, to):
            return RVector(to, list(x.data) if x.type == to else _to(x, to, call, sess, call))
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
    of the range (?cut)."""
    x = _arg(args, "x")
    cls = (getattr(x, "attrs", None) or {}).get("class")
    if cls is not None and set(cls.data) & CUT_METHOD_CLASSES:
        raise NotSupported("cut() of a date or time")
    # (R 4.5.3 checks x in the S3 method before it uses breaks: cut(NA) is "'x' must be numeric", and
    # cut(1:3) "argument "breaks" is missing", both in cut.default(...) with "Calls: cut -> cut.default")
    if not (isinstance(x, RVector) and x.type in ("integer", "double")) or is_factor(x):
        raise RError("'x' must be numeric", call)
    br = _arg(args, "breaks")
    if br is MISSING:
        raise RError('argument "breaks" is missing, with no default', call)
    if x.attrs and set(x.attrs) != {"names"}:
        raise NotSupported("cut() of this kind of value")
    if not (isinstance(br, RVector) and br.type in ("integer", "double") and br.data):
        raise NotSupported("cut() with these breaks")
    right = True if _arg(args, "right") is MISSING else _flag(_arg(args, "right"), "cut(right =)")
    lowest = False if _arg(args, "include.lowest") is MISSING else _flag(_arg(args, "include.lowest"), "cut(include.lowest =)")
    ordered = False if _arg(args, "ordered_result") is MISSING else _flag(_arg(args, "ordered_result"), "cut(ordered_result =)")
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
                raise NotSupported("cut() of values that are all equal")
            step = dx / k
            breaks = [lo + j * step for j in range(k + 1)]
            breaks[0], breaks[-1] = lo - dx / 1000, hi + dx / 1000
        else:
            breaks = sorted(float(e) for e in br.data if e is not None)
            if len(breaks) != len(br.data) or any(math.isinf(b) or b != b for b in breaks):
                raise NotSupported("cut() with NA or infinite breaks")
            if len(set(breaks)) != len(breaks):
                raise RError("'breaks' are not unique", call)
        lab = _arg(args, "labels")
        if lab is MISSING or lab is NULL:
            levels = _interval_labels(breaks, dig, right, lowest)
        elif isinstance(lab, RVector) and lab.type == "logical" and (len(lab.data) == 1 and list(lab.data) == [False]):
            levels = None
        else:
            levels = _strings(lab, "cut(labels =)")
            if len(levels) != k or any(l is None for l in levels):
                raise NotSupported("cut() with these labels")
        codes = []
        for e in xs:
            codes.append(None if e is None else _interval(e, breaks, right, lowest))
        if levels is None:
            return RVector("integer", codes)
        merged = list(dict.fromkeys(levels))
        if len(merged) != len(levels) and lab.type != "character":
            # (R reads repeated non-string labels otherwise: cut(1:2, 0:2, labels = c(TRUE, TRUE)) is an error)
            raise NotSupported("cut() with repeated labels that aren't strings")
        if len(merged) != len(levels):
            # (a label given twice merges its intervals into one level, at the first's place, R 4.5.3:
            # cut(1:3, breaks = 0:3, labels = c("a", "b", "a")) has levels "a" "b" and codes 1 2 1)
            at = {l: i + 1 for i, l in enumerate(merged)}
            codes = [None if c is None else at[levels[c - 1]] for c in codes]
            levels = merged
        return make(codes, levels, ordered)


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
