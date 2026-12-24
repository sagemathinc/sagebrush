"""Rill's isTRUE, isFALSE and all.equal (first-hour item fh-082), as R 4.5.3 gives them (rill-tests/logic/test_2.R),
and identical().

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
- identical(x, y) is TRUE when x and y have one type and length, the same elements and the same attributes (as a
  set: their order doesn't count), lists compared element by element: 1 and 1L differ, NA and NaN differ, NaN and
  NaN, 0 and -0 don't, NULL is only NULL. A data frame's row names are their values: the automatic ones are 1..n
  (R 4.5.3: data.frame(a = 1:2) is identical to data.frame(a = 1:2, row.names = 1:2)). Two environments are
  identical when they are the same one, two calls when they have the same parts. Refused: two closures that aren't the
  same object, formulas made inside functions, complex values, and the flags
  (num.eq and the rest) other than at their defaults.
- all.equal: lists, factors, matrices and other attributes, complex values, other arguments, a NaN or NA tolerance or scale,
  finite numbers whose summed differences overflow, and a missing current are refused, not guessed.

Memory (design section 8.5): the comparisons stream over the vectors without copies; the result's few strings
are reserved before they are built.
"""

import itertools
import math

from . import fmt, mem
from .eval import NotSupported, RError
from .values import GLOBAL_ENV, MISSING, NULL, Formals, HiddenCall, Lang, Missing, RBuiltin, RClosure, REnv, RExpr, RList, RPairlist, RVector, Sym, TaggedCall

TOLERANCE = math.sqrt(2.220446049250313e-16)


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
    checked = [v for k, v in args if k == "check.attributes"]
    if checked:
        args = [(k, v) for k, v in args if k != "check.attributes"]
        if len(checked) != 1 or not (_is_flag(checked[0], True) or _is_flag(checked[0], False)):
            raise NotSupported("all.equal(check.attributes =) other than TRUE or FALSE")
        if _is_flag(checked[0], False):
            # (the elements alone, of vectors, matrices and arrays)
            if not all(isinstance(v, RVector) and not (v.attrs and set(v.attrs) - {"names", "dim", "dimnames"})
                       for v in (target, current)) or \
                    len({bool(v.attrs) and "dim" in v.attrs for v in (target, current)}) != 1:
                raise NotSupported("all.equal(check.attributes = FALSE) of this kind of value")
            target, current = RVector(target.type, target.data), RVector(current.type, current.data)
    if any(type(v) is RList or isinstance(v, RVector) and v.attrs and set(v.attrs) != {"names"} for v in (target, current)):
        from .alleq import differences
        numeric = isinstance(target, RVector) and _mode(target) == "numeric" and not _is_factor(target)
        msgs = differences(target, current, *_options(call, args, numeric))
    else:
        msgs = atomic_differences(_checked(target, "target"), _checked(current, "current"),
                                  *_options(call, args, _mode(target) == "numeric"))
    if not msgs:
        return RVector("logical", [True])
    with mem.reserve(len(msgs), "character"):
        return RVector("character", msgs)


def _is_factor(v):
    from .factors import is_factor
    return is_factor(v)


def atomic_differences(target, current, tol, scale):
    """all.equal's messages for two vectors with at most names, or NULL."""
    mt, mc = _mode(target), _mode(current)
    nt = 0 if target is NULL else len(target.data)
    nc = 0 if current is NULL else len(current.data)
    msgs = []
    if mt != mc and target is NULL:
        # (all.equal.NULL, R 4.5.3: no modes or lengths)
        msgs.append("target is NULL, current is %s" % mc)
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


# (identical()'s flags at their defaults, R 4.5.3: any other value is refused)
_FLAGS = {"num.eq": True, "single.NA": True, "attrib.as.set": True, "ignore.bytecode": True,
          "ignore.environment": False, "ignore.srcref": True, "extptr.as.ref": False}


def _same_elements(t, a, b):
    """The elements, read one by one (a packed vector's storage isn't compared as such)."""
    if isinstance(a, list) and isinstance(b, list) and t != "double":
        return a == b
    for x, y in zip(a, b):
        if t == "double":
            if x is None or y is None:
                if x is not y:
                    return False
            elif x != y and not (x != x and y != y):
                # (NaN equals NaN; 0 and -0 compare equal as numbers)
                return False
        elif x != y:
            return False
    return True


def _same_row_names(x, y):
    """Row names by value, streamed: the automatic ones are 1..n (none of them built)."""
    from .frames import _is_auto_rows
    ax, ay = _is_auto_rows(x), _is_auto_rows(y)
    if len(x.data) != len(y.data):
        return False
    if ax and ay:
        return True
    if ax or ay:
        other = y if ax else x
        return other.type == "integer" and all(v == i for i, v in enumerate(other.data, 1))
    return x.type == y.type and _same_elements(x.type, x.data, y.data)


_KINDS = (RVector, RList, Lang, Sym, Missing, RBuiltin, RClosure)
_CALLS = (Lang, TaggedCall)
_BLOCK = 64
_LANGUAGE = (Lang, Sym, Formals, RExpr, type(MISSING))


def _identical(x, y):
    """identical() of two values, walked with a stack of its own (no host recursion), a shared part compared once.  The
    pairs of a value of more than _BLOCK elements are made a block at a time (later: what was left to do before it, and
    its pairs from the last), so comparing makes no list as long as the values."""
    todo, later = [(x, y)], []
    while True:
        if not todo:
            if not later:
                return True
            todo.extend(itertools.islice(later[-1][1], _BLOCK))
            if todo:
                todo.reverse()
            else:
                todo = later.pop()[0]
            continue
        x, y = todo.pop()
        if isinstance(x, HiddenCall) or isinstance(y, HiddenCall):
            # (a condition's call that R's own code made: conditions.py)
            raise NotSupported("identical() of this kind of value")
        if x is y and not isinstance(x, REnv):
            continue
        if isinstance(x, RClosure) and isinstance(y, RBuiltin) or isinstance(x, RBuiltin) and isinstance(y, RClosure):
            from .base import BASE_CODE, FORCE
            f, b = (x, y) if isinstance(x, RClosure) else (y, x)
            if b.name == "identity" and f.enclosing is BASE_CODE and f.definition is FORCE.definition:
                # (R 4.5.3: identical(force, identity) is TRUE)
                continue
        if x is NULL or y is NULL:
            return False
        if isinstance(x, REnv) or isinstance(y, REnv):
            if not (isinstance(x, REnv) and isinstance(y, REnv)):
                return False
            if x.frame is y.frame is None and (x is not GLOBAL_ENV or y is not GLOBAL_ENV):
                if x is GLOBAL_ENV or y is GLOBAL_ENV:
                    return False
                # (formula.LEXICAL_ENV stands for the environment of any function, with()'s for one of its own)
                raise NotSupported("identical() of formulas made in a function or in with()")
            if x.frame is not y.frame:
                return False
            continue
        vx, vy = isinstance(x, RVector), isinstance(y, RVector)
        if (vx and x.type == "complex") or (vy and y.type == "complex"):
            raise NotSupported("identical() of complex values")
        if vx and vy:
            if x.type != y.type or len(x.data) != len(y.data) or not _same_elements(x.type, x.data, y.data):
                return False
        elif isinstance(x, RList) and isinstance(y, RList):
            # (a pairlist isn't a list: R 4.5.3, identical(x, as.list(x)) is FALSE for formals)
            if len(x.data) != len(y.data) or isinstance(x, RPairlist) != isinstance(y, RPairlist):
                return False
            if len(x.data) <= _BLOCK:
                todo.extend(zip(x.data, y.data))
            else:
                later.append((todo, zip(reversed(x.data), reversed(y.data))))
                todo = []
        elif type(x) in _CALLS and type(y) in _CALLS:
            # (calls, formulas and terms: the same function and arguments, each under the same name, R 4.5.3)
            if len(x.args) != len(y.args) or any(a[0] != b[0] for a, b in zip(x.args, y.args)) or \
                    getattr(x, "fn_tag", None) != getattr(y, "fn_tag", None):
                return False
            todo.append((x.fn, y.fn))
            if len(x.args) <= _BLOCK:
                todo.extend([(a[1], b[1]) for a, b in zip(x.args, y.args)])
            else:
                later.append((todo, ((a[1], b[1]) for a, b in zip(reversed(x.args), reversed(y.args)))))
                todo = []
        elif isinstance(x, Sym) and isinstance(y, Sym) or isinstance(x, RBuiltin) and isinstance(y, RBuiltin) and x.name == y.name:
            if x.name != y.name:
                return False
            continue
        elif isinstance(x, Formals) and type(x) is type(y):
            if len(x.items) != len(y.items) or any(a[0] != b[0] for a, b in zip(x.items, y.items)):
                return False
            later.append((todo, ((a[1], b[1]) for a, b in zip(reversed(x.items), reversed(y.items)))))
            todo = []
            continue
        elif isinstance(x, Formals) and isinstance(y, Formals) or \
                isinstance(x, _KINDS) and isinstance(y, _KINDS) and type(x) is not type(y):
            return False
        elif isinstance(x, _LANGUAGE) or isinstance(y, _LANGUAGE):
            if x is MISSING or y is MISSING or isinstance(x, Sym) or isinstance(y, Sym) or \
                    isinstance(x, Lang) != isinstance(y, Lang) or isinstance(x, RExpr) != isinstance(y, RExpr):
                return False
            if isinstance(x, RExpr):
                if len(x.data) != len(y.data):
                    return False
                later.append((todo, zip(reversed(x.data), reversed(y.data))))
                todo = []
            else:
                p, q = (x.items, y.items) if isinstance(x, Formals) else (x.args, y.args)
                if len(p) != len(q) or any(a[0] != b[0] for a, b in zip(p, q)):
                    return False
                if not isinstance(x, Formals):
                    todo.append((x.fn, y.fn))
                later.append((todo, ((a[1], b[1]) for a, b in zip(reversed(p), reversed(q)))))
                todo = []
                if isinstance(x, Formals):
                    continue
        else:
            raise NotSupported("identical() of this kind of value")
        a, b = x.attrs or {}, y.attrs or {}
        if set(a) != set(b):
            return False
        for k, u in a.items():
            w = b[k]
            if k == "row.names" and isinstance(u, RVector) and isinstance(w, RVector):
                if not _same_row_names(u, w):
                    return False
            else:
                todo.append((u, w))


def _identical_steps(sess, call, args):
    """x, then y, forced in that order whatever the call's order (R 4.5.3: a missing y is found after x is forced),
    then the flags."""
    from .eval import LazyArg
    vals = dict(args)
    forced = {}
    for name in ("x", "y"):
        a = vals.get(name)
        if a is None or (isinstance(a, LazyArg) and a.expr is MISSING):
            err = RError('argument "%s" is missing, with no default' % name, call)
            err.frames = ("identical",)
            raise err
        forced[name] = (yield a.expr) if isinstance(a, LazyArg) else a
    # _FLAGS is in formal order, independent of the order used at the call site.
    for name in _FLAGS:
        if name not in vals:
            continue
        a = vals[name]
        v = (yield a.expr) if isinstance(a, LazyArg) else a
        if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and not v.attrs
                and v.data[0] is _FLAGS[name]):
            raise NotSupported("identical(%s =) other than %s" % (name, "TRUE" if _FLAGS[name] else "FALSE"))
    return RVector("logical", [_identical(forced["x"], forced["y"])])


def identical(sess, call, args):
    from .eval import Callback
    return Callback(_identical_steps(sess, call, args), frame_call=call, frame_names=("identical",))


ENTRIES = {"isTRUE": isTRUE, "isFALSE": isFALSE, "all.equal": all_equal, "identical": identical}
