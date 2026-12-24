"""A3's factors (design/rill.md §4; factor() and ordered() are mkfactor.py's): levels, nlevels, is.factor, is.ordered, droplevels,
as.vector and cut, and what a factor means to `[`, the as.* coercions and the is.* tests (access.py) and to
print (base.py).  What each returns, prints and refuses is R 4.5.3's (rill-tests/fac/); each result's whole peak
is reserved before it is built (§8.5).

A factor is an integer vector of codes (1 is the first level, NA a missing value) with two attributes: "levels",
a character vector, and "class", "factor" (or "ordered", "factor"); its names, when it has them, come first.
Levels are ordered as R orders them: numbers by value, strings by R's collation (collate.py).

Each builtin is called as f(session, call, args), args being (formal or name, value) after R's matching.
"""

import bisect
import math

from . import collate, mem
from .eval import PLAIN, NotSupported, RError, plain_error
from .values import MISSING, NULL, RVector, has_class, int_, unmatched


INT_MAX = 2147483647  # R's .Machine$integer.max, 2^31 - 1


def is_factor(v):
    return isinstance(v, RVector) and bool(v.attrs) and "factor" in _class(v)


def _class(v):
    c = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return c.data if c is not None else []


def levels_of(f):
    return f.attrs["levels"].data


def _malformed(f):
    """Whether a code of f isn't an integer within its levels."""
    k = len(levels_of(f))
    return f.type != "integer" or any(c is not None and not 1 <= c <= k for c in f.data)


def labels_of(f):
    """A factor's values as strings (None where NA): each code's level.  Codes that aren't integers within the
    levels (arithmetic on a factor and an ordered one makes them) are R's "malformed factor"."""
    lev = levels_of(f)
    if _malformed(f):
        err = RError("malformed factor", PLAIN)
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


def one_element(sess, f, i, call, exact):
    """f[[i]]: the code of that one element, as `[[` takes it from the integer vector the codes are, as a factor of all
    the levels, ordered as f is, without its name (af-element, af-element-errors).  An error is shown without a call,
    being of the method's (design/rill.md)."""
    from .lengths import _method
    from .lists import double_bracket
    if _method(sess, "[[", f):
        raise NotSupported("[[ of a factor with a method of the program's own for it")
    if f.type != "integer" or not set(f.attrs) <= {"names", "levels", "class"} or list(_class(f)) not in (
            ["factor"], ["ordered", "factor"]):
        raise NotSupported("[[ of a factor with other attributes, or whose codes aren't integers")
    names = f.attrs.get("names")
    try:
        if i is MISSING:
            raise RError("missing subscript", call)
        out = double_bracket(sess, call, [(None, RVector(f.type, f.data, None if names is None else {"names": names})),
                                          (None, i), ("exact", RVector("logical", [exact]))])
    except RError as err:
        raise plain_error(err.message)
    if out.data[0] is not None and not 1 <= out.data[0] <= len(levels_of(f)):
        raise NotSupported("[[ of a factor with a code outside its levels")
    return RVector("integer", out.data, {"levels": f.attrs["levels"], "class": f.attrs["class"]})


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


def used_levels(codes, levels):
    """The codes whose levels a factor keeps when the unused ones go, in their new order, and the code of the level NA
    (None without one). A missing code is the level NA when there is one: at its own place when an element has that
    level, else last (R 4.5.3: f <- factor(c("a", "q"), levels = c(NA, "a"), exclude = NULL); droplevels(f) has levels
    "a" NA and codes 1 2, but factor(c("a", "q", NA), levels = c(NA, "a"), exclude = NULL) keeps NA first)."""
    na = levels.index(None) + 1 if None in levels else None
    seen = set(codes)
    used = sorted(seen - {None})
    if na is not None and None in seen and na not in seen:
        used.append(na)
    return used, na


def droplevels(sess, call, args):
    """droplevels(x, exclude =): a factor without the levels no element has, the rest in their order; an element whose
    level is one of the strings exclude is missing (?droplevels; rill-tests/fac/test_17.R)."""
    x = _arg(args, "x")
    if not is_factor(x):
        raise NotSupported("droplevels() of this kind of value")
    exclude = next((v for k, v in args[1:] if k == "exclude"), None)
    if len(args) > (1 if exclude is None else 2) or exclude is not None and not (
            isinstance(exclude, RVector) and exclude.type == "character" and not exclude.attrs and None not in exclude.data):
        raise NotSupported("droplevels() with these arguments")
    n = len(x.data)
    if _malformed(x):
        raise plain_error("malformed factor")   # (fr2-codes-without-level)
    with mem.reserve(n, "integer", (len(levels_of(x)), "character")):
        lev = levels_of(x)
        used, na = used_levels(x.data, lev)
        if exclude is not None:
            used = [c for c in used if lev[c - 1] not in exclude.data]
            if na is None and None in x.data:
                # (NA isn't among the strings exclude, so a missing element brings the level NA, R 4.5.3)
                lev, na = lev + [None], len(lev) + 1
                used.append(na)
        new = {c: k + 1 for k, c in enumerate(used)}
        names = x.attrs.get("names")
        return make([new.get(na if c is None else c) for c in x.data], [lev[c - 1] for c in used], "ordered" in _class(x),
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
    x = unmatched(_arg(args, "x"))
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
            err = RError("invalid 'mode' argument", PLAIN)
            err.frames = ["as.vector", "as.vector", "as.vector.factor", "as.vector"]
            raise err
        if m in OTHER_MODES:
            raise NotSupported("as.vector() with mode \"%s\"" % m)
        to = ATOMIC_MODES.get(m, "any")
    if x is NULL:
        return NULL if to == "any" else RVector(to, [])
    if not isinstance(x, RVector):
        raise NotSupported("as.vector() of this kind of value")
    if x.attrs and "class" in x.attrs and not is_factor(x):
        from .dates import numbers
        x = numbers(x)
    if x.attrs and set(x.attrs) == {"dim", "dimnames", "class"} and list(x.attrs["class"].data) == ["table"]:
        # (a table's counts alone, R 4.5.3)
        x = RVector(x.type, x.data)
    n = len(x.data)
    if is_factor(x) and to in ("any", "character"):
        with mem.reserve(n, "character"):
            if x.type != "integer":
                # (a factor divided by an ordered one: as.vector() is "a" where as.character() is an error)
                raise NotSupported("as.vector() of a factor whose codes aren't integers")
            if _malformed(x):
                # (a code above the levels is NA, 0 is left out: fr2-codes-without-level; the codes 0 -1 -2 of a b c give "c")
                lev = levels_of(x)
                if any(c is not None and c < 0 for c in x.data):
                    raise NotSupported("as.vector() of a factor with a negative code")
                return RVector("character", [None if c is None or c > len(lev) else lev[c - 1]
                                             for c in x.data if c != 0])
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



# (the classes with an S3 method of cut besides cut.default)
CUT_METHOD_CLASSES = {"Date", "POSIXt", "POSIXct", "POSIXlt"}


def cut(sess, call, args):
    """cut(x, breaks, labels = NULL, include.lowest = FALSE, right = TRUE, dig.lab = 3, ordered_result = FALSE):
    each number's interval among the breaks, as a factor of labels "(a,b]" (or "[a,b)" with right = FALSE)."""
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
    if isinstance(br, RVector) and br.type == "logical" and len(br.data) == 1:
        # (NA, and TRUE and FALSE, which are 1 and 0; cut-logical-breaks)
        raise RError("invalid number of intervals", call)
    if not (isinstance(br, RVector) and br.type in ("integer", "double") and br.data):
        raise NotSupported("cut() with these breaks")
    right = True if _arg(args, "right") is MISSING else _flag(_arg(args, "right"), "cut(right =)")
    lowest = False if _arg(args, "include.lowest") is MISSING else _flag(_arg(args, "include.lowest"), "cut(include.lowest =)")
    ordered = False if _arg(args, "ordered_result") is MISSING else _flag(_arg(args, "ordered_result"), "cut(ordered_result =)")
    dl = _arg(args, "dig.lab")
    if dl is MISSING:
        dl = int_([3])  # (the page's usage: dig.lab = 3)
    elif dl is not NULL and not (isinstance(dl, RVector) and (
            not dl.data or dl.type in ("logical", "integer", "double") and len(dl.data) == 1)):
        raise NotSupported("cut(dig.lab =) other than a number")
    n = len(x.data)
    if len(br.data) == 1:
        k = _interval_count(sess, x, br.data[0], call)
    else:
        k = len(br.data) - 1
    # (the whole peak, before any of it is built: the numbers as doubles, the breaks, the codes and the labels,
    # whose ends are strings of their own)
    with mem.reserve(n, "integer", (n, "double"), (k + 1, "double"), (3 * k, "character")):
        xs = [None if e is None or (x.type == "double" and e != e) else float(e) for e in x.data]
        if len(br.data) == 1:
            breaks = _equal_breaks(sess, [e for e in xs if e is not None], k, x.type == "integer")
        else:
            breaks = sorted(float(e) for e in br.data if e is not None)
            if len(breaks) != len(br.data) or any(b != b for b in breaks):
                raise NotSupported("cut() with NA breaks")
        if len(set(breaks)) != len(breaks):
            raise RError("'breaks' are not unique", call)
        lab = _arg(args, "labels")
        if lab is MISSING or lab is NULL:
            if dl is NULL or not dl.data:
                raise RError("argument of length 0", PLAIN)
            levels = _interval_labels(breaks, dl.data[0], right, lowest, call)
        elif isinstance(lab, RVector) and lab.type == "logical" and (len(lab.data) == 1 and list(lab.data) == [False]):
            levels = None
        elif isinstance(lab, RVector) and lab.type == "logical":
            raise NotSupported("cut() with these labels")
        else:
            levels = _strings(lab, "cut(labels =)")
            if len(levels) != k:
                raise RError("number of intervals and length of 'labels' differ", call)
            if any(l is None for l in levels):
                raise NotSupported("cut() with these labels")
        codes = [None if e is None else _interval(e, breaks, right, lowest) for e in xs]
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


def _interval_count(sess, x, nb, call):
    """The number of intervals breaks = nb asks for, a fraction dropped (cut(x, 2.5) makes 2); fewer than 2 is an
    error."""
    if nb is None or nb != nb or nb < 2:
        raise RError("invalid number of intervals", call)
    if nb >= INT_MAX:
        # (the number of breaks, one more, is past the integers: sep-count-limit)
        low = high = None
        for e in x.data:
            if e is not None and e == e:
                low = e if low is None or e < low else low
                high = e if high is None or e > high else high
        if low is None:
            raise NotSupported("cut() of no numbers into this many intervals")
        sess.warn("NAs introduced by coercion to integer range", call)
        # (the range is looked at first, as with a smaller count: cut-count-infinite)
        _range_checked(sess, low, high, x.type == "integer")
        raise RError("'length.out' must be a finite number", PLAIN)
    return int(nb)


def _equal_breaks(sess, xs, k, whole):
    """The ends of k intervals of equal length over the numbers xs: "the range of the data is divided into breaks pieces
    of equal length, and then the outer limits are moved away by 0.1% of the range" (cut's page).  whole:
    xs were integers."""
    if not xs:
        raise NotSupported("cut() of no numbers into a number of intervals")
    low, high = min(xs), max(xs)
    _range_checked(sess, low, high, whole)
    if low == high:
        # ("if x is a constant vector, equal-length intervals are created": they span 0.1% of the value on either
        # side, or of 1 for zeros: cut(rep(1, 5), 4) goes from 0.999 to 1.001, cut(rep(-3, 5), 2) from -3.003 to
        # -2.997, cut(rep(0, 5), 4) from -0.001 to 0.001, R 4.5.3)
        margin = abs(low or 1.0) / 1000
        low, high, margin = low - margin, high + margin, 0.0
    else:
        margin = (high - low) / 1000
    # (the widened ends of a constant are looked at too: sep-constant-largest)
    for end, name in ((low, "from"), (high, "to")):
        if math.isinf(end):
            raise RError("'%s' must be a finite number" % name, PLAIN)
    if math.isinf(high - low):
        raise NotSupported("cut() of numbers this far apart")
    step = (high - low) / k
    return [low - margin, *(low + i * step for i in range(1, k)), high + margin]


def _range_checked(sess, low, high, whole):
    """R's error for a range no intervals can be made over.  whole: the numbers were integers."""
    # (sep-integer-range: the range of integers is an integer, NA past them; sep-one-infinity: Inf - Inf is NaN)
    if whole and high - low > INT_MAX:
        sess.warn("NAs produced by integer overflow", PLAIN)
        raise RError("missing value where TRUE/FALSE needed", PLAIN)
    if low == high and math.isinf(low):
        raise RError("missing value where TRUE/FALSE needed", PLAIN)


def _interval(e, breaks, right, lowest):
    """The 1-based interval holding e, or None (outside, or on an excluded end): (a, b] or [a, b) as ?cut defines
    them, compared exactly, so 0.1 * 3 lies above a break of 0.3 (R 4.5.3, rill-tests/fac/test_15.R#cut-near-breaks)."""
    # (the breaks below e, with e's own when the intervals are closed on the left)
    i = bisect.bisect_left(breaks, e) if right else bisect.bisect_right(breaks, e)
    if lowest and e == breaks[0 if right else -1]:
        return 1 if right else len(breaks) - 1
    return i if 0 < i < len(breaks) else None


def _interval_labels(breaks, dig, right, lowest, call):
    """The labels "(a,b]" of the intervals between breaks (doubles, increasing), "[a,b)" with right = FALSE: written
    with dig significant digits or, "if needed to distinguish between any pair of endpoints", more, up to 12; failing
    that, Range_1, Range_2, ... (rill-tests/fac/, cut-labels-range).  lowest closes the end interval on both sides."""
    if dig is None or dig != dig:
        raise RError("NA/NaN argument", PLAIN)
    if dig == math.inf:
        raise RError("negative length vectors are not allowed", call)
    # (50 is the most digits R writes: at 51 it warns and takes 50; cut-dig-lab-fifty)
    if dig == -math.inf:
        raise RError("result would be too long a vector", PLAIN)
    if dig > 50 or dig < 0 and dig != int(dig):
        raise NotSupported("cut() with this dig.lab")
    if dig < 0:
        # (a negative number is as six digits, whichever it is: then 0, 1, ... are tried)
        tries = [-1, *range(13)]
    else:
        # (a fraction is dropped for the digits, but counts towards the 12: 2.7, 3.7, ..., 11.7)
        tries = [int(dig) + i for i in range(max(int(12 - dig), 0) + 1)]
    for d in tries:
        text = [_g(b, d) for b in breaks]
        if all(a != b for a, b in zip(text, text[1:])):
            break
    else:
        return ["Range_%d" % (i + 1) for i in range(len(breaks) - 1)]
    if breaks[0] == -math.inf and breaks[-1] == math.inf:
        # (written as wide as -Inf: "(60, Inf]" with both among the breaks, "(60,Inf]" with one, R 4.5.3)
        text[-1] = " Inf"
    left, end = "(]" if right else "[)"
    labels = [left + a + "," + b + end for a, b in zip(text, text[1:])]
    if lowest and right:
        labels[0] = "[" + labels[0][1:]
    elif lowest:
        labels[-1] = labels[-1][:-1] + "]"
    return labels


def _g(x, d):
    """x written with d significant digits, as C's %g does (formatC's default)."""
    if math.isinf(x):
        return "Inf" if x > 0 else "-Inf"
    # (a negative number of digits is as six: rill-tests/fac/test_5.R, cut-dig-lab-negative)
    s = "%.*g" % (d if d >= 0 else 6, x + 0.0)  # (0 + breaks, as R writes them: a negative zero is "0")
    if "e" in s:
        mant, ex = s.split("e")
        s = "%se%s%02d" % (mant, ex[0], abs(int(ex)))
    return s
