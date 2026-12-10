"""Rill's isTRUE, isFALSE and all.equal (first-hour item fh-082), as R 4.5.3 gives them (rill-tests/logic/test_2.R).

What R does, observed with the corpus oracle (R 4.5.3) as a black box:

- isTRUE(x) is TRUE for a logical of length 1 that is TRUE, whatever its attributes (a name, a class); anything
  else, NA, a longer vector, a number or a string, is FALSE.  isFALSE likewise for FALSE.
- all.equal(target, current) gives TRUE, or a character vector of the differences it found:
  - Different modes (logical, numeric, character): "Modes: numeric, character", "Lengths: 1, 0" when the
    lengths differ too, then "target is numeric, current is character".
  - Names, for vectors of one length and for numbers of any lengths: "names for target but not for current" (or
    the reverse), or "Names: 1 string mismatch" ("2 string mismatches") over the common length.  They come before
    the values' messages.
  - Numbers (integer or double): different lengths are "Numeric: lengths (2, 3) differ", after the names'.  Missing values
    (NA or NaN) in different places are "'is.NA' value mismatch: 1 in current 0 in target", counting each
    side's missing values.  Otherwise the elements that differ (exactly) are measured: with their target's mean
    absolute value above the tolerance (and finite), "Mean relative difference" is the sum of the absolute
    differences over the sum of the absolute targets; otherwise "Mean absolute difference" is the differences'
    mean.  With scale = s it is the mean of the differences over s, "absolute" for s within 1e-7 of 1 and "scaled"
    otherwise.  The sums are exact, rounded once.
    A measure above the tolerance (or NA) is reported, formatted as format() writes a number.  The tolerance
    defaults to sqrt(.Machine$double.eps).
  - Strings: different lengths are "Lengths (3, 2) differ (string compare on first 2)", missing values in
    different places "'is.NA' value mismatch: ...", and then "1 string mismatch" over the common length.
  - Logical values: "Lengths (2, 1) differ (comparison on first 1 components)", then "1 element mismatch"
    ("2 element mismatches").
  - tolerance and scale may be given by a partial name (tol = 0.01), as R's numeric method matches them: exact
    names first, and one formal matched twice (tol = 1, toler = 0) is 'formal argument "tolerance" matched by
    multiple actual arguments' in all.equal.numeric(...).
- Data frames with the same names, row names and class "data.frame": each column compared as above, its
  messages prefixed with 'Component “a”: ' in column order (all.equal(data.frame(a = 1), data.frame(a = 2)) is
  "Component “a”: Mean relative difference: 1").
- Other lists, data frames that differ in names or row names, factors, matrices and other attributes, complex values, other arguments, a NaN or NA tolerance or scale,
  finite numbers whose summed differences overflow, and a missing current are refused, not guessed.

Memory (design section 8.5): the comparisons stream over the vectors without copies; the result's few strings
are reserved before they are built.
"""

import math

from . import fmt, mem
from .eval import NotSupported, RError
from .values import NULL, RList, RVector

TOLERANCE = math.sqrt(2.220446049250313e-16)
# a data frame column's messages begin with its name, as R 4.5.3 prints them
PREFIX = "Component \u201c%s\u201d: "
# a kept string's bytes per character (UCS-4, its widest storage), as aggregate.py reserves them
STRING_CHAR_BYTES = 4


def _arg(args, formal):
    for name, v in args:
        if name == formal:
            return v
    return None


def _is_flag(x, value):
    return isinstance(x, RVector) and x.type == "logical" and len(x.data) == 1 and x.data[0] is value


def isTRUE(sess, call, args):
    return RVector("logical", [_is_flag(_arg(args, "x"), True)])


def isFALSE(sess, call, args):
    return RVector("logical", [_is_flag(_arg(args, "x"), False)])


def _mode(v):
    if v is NULL:
        return "NULL"
    if isinstance(v, RVector):
        if v.type in ("integer", "double"):
            return "numeric"
        if v.type in ("logical", "character"):
            return v.type
    return None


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


def _options(call, args, numeric, frame=False):
    """tolerance and scale from all.equal's `...`, matched as R's numeric method matches them: exact names first,
    then partial ones; a formal matched twice is R's error in all.equal.numeric(...) for a numeric target (and
    refused for another).  For data frames (frame), the options reach each column's comparison as they reach the
    numeric method: an exact name still wins over a partial one.  NaN or NA is refused."""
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
                if not (numeric or frame):
                    raise NotSupported("all.equal() with %s given twice" % hits[0])
                continue
            _matched_twice(call, hits[0], numeric)
        got[hits[0]] = v
    tol, scale = None, None
    for what, v in got.items():
        if not (isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1
                and v.data[0] is not None and v.data[0] == v.data[0] and not v.attrs):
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


def _fsum(xs):
    """The exact sum of the doubles xs rounded once; inf where finite terms overflow (fsum's OverflowError)."""
    try:
        return math.fsum(xs)
    except OverflowError:
        return math.inf


def _numeric(t, c, tol, scale):
    na = _na_mismatch(t, c)
    if na is not None:
        return [na]
    # (the sums are exact, then rounded once, as R's extended-precision sums give them: summed in doubles, in
    # order, 1e16 then ten 1s would lose the 1s, and the result would depend on the elements' order)
    s = 1.0 if scale is None else scale
    n = sum(1 for a, b in zip(t, c) if not (_missing(a) or a == b))
    sum_d = _fsum(abs(float(a) - float(b)) / s for a, b in zip(t, c) if not (_missing(a) or a == b))
    sum_t = _fsum(abs(float(a)) for a, b in zip(t, c) if not (_missing(a) or a == b))
    if n == 0:
        return []
    if not (math.isfinite(sum_d) and math.isfinite(sum_t)) and all(
            math.isfinite(float(a)) and math.isfinite(float(b)) for a, b in zip(t, c) if not _missing(a)):
        # (finite numbers whose sums overflow: R's answers there, all.equal(c(1e308, 1e308), c(1e307, 1e307))
        # TRUE, aren't fitted)
        raise NotSupported("all.equal() of numbers whose differences overflow")
    if scale is not None:
        # (R 4.5.3 calls a scale within 1e-7 of 1 absolute: scale = 1 + 9.9e-8 is "Mean absolute difference",
        # 1 + 1.01e-7 "Mean scaled difference")
        what, xy = ("absolute" if abs(scale - 1) < 1e-7 else "scaled"), sum_d / n
    else:
        xn = sum_t / n
        if math.isfinite(xn) and xn > tol:
            what, xy = "relative", sum_d / sum_t
        else:
            what, xy = "absolute", sum_d / n
    if xy != xy or xy > tol:
        return ["Mean %s difference: %s" % (what, fmt.format_real([xy])[0])]
    return []


def _is_frame(v):
    return (isinstance(v, RList) and v.attrs is not None and set(v.attrs) == {"names", "class", "row.names"}
            and v.attrs["class"].data == ["data.frame"])


def _same(a, b):
    return a.type == b.type and a.data == b.data


def _frames(target, current, tol, scale):
    """Two data frames with the same names, row names and class: each column compared as all.equal compares
    vectors, its messages prefixed with 'Component “a”: '.  Frames that differ in those are refused."""
    if not (_is_frame(target) and _is_frame(current)):
        raise NotSupported("all.equal() of this kind of value")
    if not all(_same(target.attrs[a], current.attrs[a]) for a in ("names", "row.names")):
        raise NotSupported("all.equal() of data frames with different names or row names")
    found = []
    for name, t, c in zip(target.attrs["names"].data, target.data, current.data):
        if name is None:
            raise NotSupported("all.equal() of a data frame with an NA name")
        found += [(name, m) for m in _vectors(_checked(t, "target"), _checked(c, "current"), tol, scale)]
    return found


def all_equal(sess, call, args):
    target = _arg(args, "target")
    current = _arg(args, "current")
    if target is None or current is None:
        raise NotSupported("all.equal() without both a target and a current")
    if isinstance(target, RList) or isinstance(current, RList):
        tol, scale = _options(call, args, False, frame=True)
        found = _frames(target, current, tol, scale)
    else:
        target, current = _checked(target, "target"), _checked(current, "current")
        tol, scale = _options(call, args, _mode(target) == "numeric")
        found = [(None, m) for m in _vectors(target, current, tol, scale)]
    if not found:
        return RVector("logical", [True])
    # (a message is a short string, but a column's prefix holds the column's name, of any length: the prefixes'
    # characters are reserved too, before the prefixed strings are built)
    chars = sum(len(PREFIX) - 2 + len(name) for name, _ in found if name is not None)
    with mem.reserve(len(found), "character", extra_bytes=STRING_CHAR_BYTES * chars):
        return RVector("character", [m if name is None else PREFIX % name + m for name, m in found])


def _vectors(target, current, tol, scale):
    """all.equal's messages for two vectors (or NULL) that _checked accepts."""
    mt, mc = _mode(target), _mode(current)
    nt = 0 if target is NULL else len(target.data)
    nc = 0 if current is NULL else len(current.data)
    msgs = []
    if mt != mc:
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
        if nt == nc or mt == "numeric":
            # (numbers of different lengths: the names too, over the common length, then the lengths)
            if tn is not None and cn is None:
                msgs.append("names for target but not for current")
            elif cn is not None and tn is None:
                msgs.append("names for current but not for target")
            elif tn is not None:
                k = _string_mismatches(tn, cn)
                if k:
                    msgs.append("Names: " + _plural(k, "string mismatch", "string mismatches"))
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
    return msgs


ENTRIES = {"isTRUE": isTRUE, "isFALSE": isFALSE, "all.equal": all_equal}
