"""Rill's all.equal (first-hour item fh-082), as R 4.5.3 gives them (rill-tests/logic/test_2.R).

What R does, observed with the corpus oracle (R 4.5.3) as a black box:

- all.equal(target, current) gives TRUE, or a character vector of the differences it found:
  - Different modes (logical, numeric, character): "Modes: numeric, character", "Lengths: 1, 0" when the
    lengths differ too, then "target is numeric, current is character".
  - Names, for vectors of one length and for numbers of any lengths: "names for target but not for current" (or
    the reverse), or "Names: 1 string mismatch" ("2 string mismatches") over the common length, or missing names in
    different places as for numbers ("Names: 'is.NA' value mismatch: 1 in current 0 in target").  They come before
    the values' messages.
  - Numbers (integer or double): different lengths are "Numeric: lengths (2, 3) differ", after the names'.  Missing values
    (NA or NaN) in different places are "'is.NA' value mismatch: 1 in current 0 in target", counting each
    side's missing values.  Otherwise the elements that differ (exactly) are measured: with their target's mean
    absolute value above the tolerance (and finite), "Mean relative difference" is the sum of the absolute
    differences over the sum of the absolute targets; otherwise "Mean absolute difference" is the differences'
    mean.  With scale = s it is the mean of the differences over s, "absolute" for s = 1 and "scaled" otherwise.
    A measure above the tolerance (or NA) is reported, formatted as format() writes a number.  The tolerance
    defaults to sqrt(.Machine$double.eps).
  - Strings: different lengths are "Lengths (3, 2) differ (string compare on first 2)", missing values in
    different places "'is.NA' value mismatch: ...", and then "1 string mismatch" over the common length.
  - Logical values: "Lengths (2, 1) differ (comparison on first 1 components)", then "1 element mismatch"
    ("2 element mismatches").
  - tolerance and scale may be given by a partial name (tol = 0.01), as R's numeric method matches them: exact
    names first, and one formal matched twice (tol = 1, toler = 0) is 'formal argument "tolerance" matched by
    multiple actual arguments' in all.equal.numeric(...).
- Lists, factors, matrices and other attributes, complex values, other arguments, a NaN or NA tolerance or scale,
  finite numbers whose summed differences overflow, and a missing current are refused, not guessed.

Memory (design section 8.5): the comparisons stream over the vectors without copies; the result's few strings
are reserved before they are built.
"""

import math

from . import fmt, mem
from .eval import NotSupported, RError
from .values import NULL, RList, RVector, plain, taken

TOLERANCE = math.sqrt(2.220446049250313e-16)


def _arg(args, formal):
    for name, v in args:
        if name == formal:
            return v
    return None


def _mode(v):
    if v is NULL:
        return "NULL"
    if isinstance(v, RVector):
        if v.type in ("integer", "double"):
            return "numeric"
        if v.type in ("logical", "character"):
            return v.type
    return None


def _class_messages(target, current):
    """What all.equal() says before the numbers where one of the two is a Date or a time difference, and whether it goes
    on to compare them (R 4.5.3, some 330 pairs measured; None: neither is one)."""
    pair = [target, current]
    if all(taken(v) is v for v in pair):
        return None
    if any(set(taken(v).attrs or ()) - {"names"} if isinstance(v, RVector) else True for v in pair):
        return None
    what = [_mode(v) if taken(v) is v else v.attrs["class"].data[0] for v in pair]
    names = [_names(taken(v)) for v in pair]
    if not all(w in ("numeric", "Date", "difftime") for w in what) or [] in names and names[0] != names[1] and (
            what[0] == what[1] and None in names or ("numeric", []) in zip(what, names) or (what[1], names[1]) == ("numeric", None)):
        raise NotSupported("all.equal() of a date or time difference with this value")
    nt, nc = len(target.data), len(current.data)
    if what[0] == what[1]:
        msgs = _name_messages(*names)
        if what[0] == "difftime" and list(target.attrs["units"].data) != list(current.attrs["units"].data):
            msgs.append("Attributes: < Component “units”: 1 string mismatch >")
        return msgs, True
    msgs = [] if nt == nc else ["Lengths: %d, %d" % (nt, nc)]
    if nt != nc and all(names):
        msgs.append("Names: Lengths (%d, %d) differ (string compare on first %d)" % (nt, nc, min(nt, nc)))
    msgs += _name_messages(*names)
    if "numeric" not in what:
        msgs += ["Attributes: < Length mismatch: comparison on first 1 components >", "Attributes: < Component “class”: 1 string mismatch >"]
    elif names[what.index("numeric")] is not None:
        # (the number's names are the only attribute it has, and they were compared: the class stands alone)
        msgs += ["Attributes: < names for %s >" % ("current but not for target" if what[0] == "numeric" else "target but not for current"),
                 "Attributes: < Length mismatch: comparison on first 0 components >"]
    elif what[0] == "numeric":
        msgs.append("Attributes: < target is NULL, current is list >")
    else:
        msgs += ["Attributes: < Modes: list, NULL >", "Attributes: < Lengths: %d, 0 >" % (1 if what[0] == "Date" else 2),
                 "Attributes: < names for target but not for current >", "Attributes: < current is not list-like >"]
    return msgs + ["target is %s, current is %s" % tuple(what)], False


def _name_messages(tn, cn):
    """The line on the names of two values, over their common length
    (no names of no values are none)."""
    tn, cn = tn or None, cn or None
    if tn is None or cn is None:
        return [] if tn is cn else ["names for %s" % ("current but not for target" if tn is None else "target but not for current")]
    na = _na_mismatch(tn, cn)
    if na is not None:
        if len(tn) != len(cn) and None in tn[len(cn):] + cn[len(tn):]:
            raise NotSupported("all.equal() of vectors of different lengths with missing names")
        return ["Names: " + na]
    k = _string_mismatches(tn, cn)
    return ["Names: " + _plural(k, "string mismatch", "string mismatches")] if k else []


def _checked(v, what):
    """v, if all.equal compares it here: a logical, numeric or character vector with at most names, or NULL."""
    if v is NULL:
        return v
    if isinstance(v, RList) or not isinstance(v, RVector) or _mode(v) is None:
        raise NotSupported("all.equal() of this kind of value")
    if v.attrs and set(v.attrs) != {"names"}:
        raise NotSupported("all.equal() of a value with attributes other than names")
    return v


def _names(v):
    if v is NULL or not v.attrs:
        return None
    return v.attrs.get("names").data


def _plural(n, one, many):
    return "%d %s" % (n, one if n == 1 else many)


def _string_mismatches(a, b):
    """How many of the common elements differ (NA equal to NA), for strings or names."""
    return sum(1 for x, y in zip(a, b) if x != y)


# (all.equal.numeric's formals, from ?all.equal: a partial name that could begin another of them is refused)
NUMERIC_FORMALS = ("target", "current", "tolerance", "scale", "countEQ", "formatFUN", "check.attributes",
                   "check.class", "giveErr")


def _options(call, args, numeric):
    """tolerance and scale from all.equal's `...`, matched as R's numeric method matches them: exact names first,
    then partial ones; a formal matched twice is R's error in all.equal.numeric(...) for a numeric target (and
    refused for another).  NaN or NA is refused."""
    got = {}
    rest = []
    for name, v in args:
        if name in ("target", "current"):
            continue
        if name is None:
            raise NotSupported("all.equal() with an unnamed third argument")
        if name in ("tolerance", "scale"):
            if name in got:
                _matched_twice(call, name, numeric)
            got[name] = v
        else:
            rest.append((name, v))
    for name, v in rest:
        hits = [f for f in NUMERIC_FORMALS if f.startswith(name)]
        if len(hits) != 1 or hits[0] not in ("tolerance", "scale"):
            raise NotSupported("all.equal() with the argument %s" % name)
        if hits[0] in got:
            if any(n == hits[0] for n, _ in args):
                # (an exact match took the formal: the partial name goes to the method's `...`, which the
                # numeric comparison doesn't read; all.equal(1, 2, tolerance = 0, tol = 1) compares with 0)
                if not numeric:
                    raise NotSupported("all.equal() with %s given twice" % hits[0])
                continue
            _matched_twice(call, hits[0], numeric)
        got[hits[0]] = v
    tol, scale = None, None
    for what, v in got.items():
        if not (isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1
                and v.data[0] is not None and v.data[0] == v.data[0] and plain(v)):
            raise NotSupported("all.equal() with this %s" % what)
        if what == "tolerance":
            tol = float(v.data[0])
        else:
            scale = float(v.data[0])
            if not scale > 0:
                raise NotSupported("all.equal() with a scale that isn't positive")
    return (TOLERANCE if tol is None else tol), scale


def _matched_twice(call, formal, numeric):
    from .values import Lang, sym
    if not numeric:
        raise NotSupported("all.equal() with %s given twice" % formal)
    err = RError('formal argument "%s" matched by multiple actual arguments' % formal,
                 Lang(sym("all.equal.numeric"), call.args))
    err.frames = ("all.equal",)
    raise err


def _missing(e):
    return e is None or (isinstance(e, float) and e != e)


def _na_mismatch(t, c):
    """R's message when t and c have missing values in different places, else None."""
    for a, b in zip(t, c):
        if _missing(a) != _missing(b):
            return "'is.NA' value mismatch: %d in current %d in target" % (
                sum(1 for e in c if _missing(e)), sum(1 for e in t if _missing(e)))
    return None


def _numeric(t, c, tol, scale):
    na = _na_mismatch(t, c)
    if na is not None:
        return [na]
    n = 0
    sum_d = sum_t = 0.0
    for a, b in zip(t, c):
        if _missing(a) or a == b:
            continue
        n += 1
        sum_d += abs(float(a) - float(b)) / (1.0 if scale is None else scale)
        sum_t += abs(float(a))
    if n == 0:
        return []
    if not (math.isfinite(sum_d) and math.isfinite(sum_t)) and all(
            math.isfinite(float(a)) and math.isfinite(float(b)) for a, b in zip(t, c) if not _missing(a)):
        # (finite numbers whose sums overflow: R's answers there, all.equal(c(1e308, 1e308), c(1e307, 1e307))
        # TRUE, aren't fitted)
        raise NotSupported("all.equal() of numbers whose differences overflow")
    if scale is not None:
        what, xy = ("absolute" if scale == 1 else "scaled"), sum_d / n
    else:
        xn = sum_t / n
        if math.isfinite(xn) and xn > tol:
            what, xy = "relative", sum_d / sum_t
        else:
            what, xy = "absolute", sum_d / n
    if xy != xy or xy > tol:
        return ["Mean %s difference: %s" % (what, fmt.format_real([xy])[0])]
    return []


def all_equal(sess, call, args):
    target = _arg(args, "target")
    current = _arg(args, "current")
    if target is None or current is None:
        raise NotSupported("all.equal() without both a target and a current")
    classes = _class_messages(target, current)
    if classes is not None:
        target, current = taken(target), taken(current)
    target, current = _checked(target, "target"), _checked(current, "current")
    tol, scale = _options(call, args, _mode(target) == "numeric")
    mt, mc = _mode(target), _mode(current)
    nt = 0 if target is NULL else len(target.data)
    nc = 0 if current is NULL else len(current.data)
    msgs, compared = classes or ([], True)
    if not compared:
        pass
    elif mt != mc:
        if _names(target) is not None or _names(current) is not None:
            raise NotSupported("all.equal() of values of different modes with names")
        msgs.append("Modes: %s, %s" % (mt, mc))
        if nt != nc:
            msgs.append("Lengths: %d, %d" % (nt, nc))
        msgs.append("target is %s, current is %s" % (mt, mc))
    elif mt == "NULL":
        pass
    else:
        tn, cn = _names(target), _names(current)
        if classes is not None:
            pass  # (they are in _class_messages())
        elif nt == nc or mt == "numeric":
            # (numbers of different lengths: the names too, over the common length, then the lengths)
            if tn is not None and cn is None:
                msgs.append("names for target but not for current")
            elif cn is not None and tn is None:
                msgs.append("names for current but not for target")
            elif tn is not None:
                msgs += _name_messages(tn, cn)
        elif tn is not None or cn is not None:
            raise NotSupported("all.equal() of named vectors of different lengths")
        t, c = target.data, current.data
        if mt == "numeric":
            if nt != nc:
                msgs.append("Numeric: lengths (%d, %d) differ" % (nt, nc))
            else:
                msgs += _numeric(t, c, tol, scale)
        else:
            m = min(nt, nc)
            if nt != nc:
                if mt == "character":
                    msgs.append("Lengths (%d, %d) differ (string compare on first %d)" % (nt, nc, m))
                else:
                    msgs.append("Lengths (%d, %d) differ (comparison on first %d components)" % (nt, nc, m))
            na = _na_mismatch(t, c)
            if na is not None:
                if nt != nc:
                    raise NotSupported("all.equal() of vectors of different lengths with missing values")
                msgs.append(na)
            else:
                k = _string_mismatches(t, c)
                if k:
                    msgs.append(_plural(k, "string mismatch", "string mismatches") if mt == "character"
                                else _plural(k, "element mismatch", "element mismatches"))
    if not msgs:
        return RVector("logical", [True])
    with mem.reserve(len(msgs), "character"):
        return RVector("character", msgs)


ENTRIES = {"all.equal": all_equal}
