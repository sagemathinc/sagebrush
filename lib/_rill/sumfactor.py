"""A factor in sum, prod, min, max, range, any and all, first among the arguments: R 4.5.3's errors, under the call of
the method R chooses, Summary.factor(1:2, na.rm = FALSE), its arguments' values written as R's deparse writes them, and
an ordered factor's extremes; and the error of cumsum() and its kin (summary.factor_summary, vecops._cumulative and
methcall import this at the first need, so Rill's start doesn't carry it)."""

import itertools
import math

from . import mem
from .eval import PLAIN, NotSupported, RError, _condition, is_plain
from .deparse import RunEnd, VectorCall
from .summary import _has_names, _is_factor, _na_rm
from .values import NULL, Lang, RList, RVector, sym


# the elements an error's call may write: only the first line of its deparse is shown, which ends at the first comma
# past 60 bytes (?deparse, width.cutoff), and an element is at least one byte
_CALL_CODES = 60
# the memory of one written element: its node, its one-element vector and its argument pair, and its text pieces (261
# bytes measured by tracemalloc on CPython 3.14, rounded up)
CALL_CODE_BYTES = 320
_EMPTY = {"integer": "integer", "double": "numeric", "character": "character", "logical": "logical",
          "complex": "complex"}


def _call_value(v, budget, top=False):
    """The value v as the language object an error's call shows: c(2L, 1L), 1:3, list(x = 1:2).  budget is a list of one
    number, the elements still to be written; none are written past it.  top: v is an argument itself, whose attributes
    but names are not shown (a factor is its codes, a matrix its elements, a data frame a list); inside a list they
    would be (?.deparseOpts, showAttributes), which is refused, as is every form no recorded case shows."""
    if v is NULL or budget[0] <= 0:
        return NULL
    if not isinstance(v, (RVector, RList)):
        raise NotSupported("an error that names a call with this kind of value")
    # (but a factor there is its codes too: vec/test_85 summary-factor-call-nested-factor)
    if not top and v.attrs and set(v.attrs) - {"names"} and not (
            _is_factor(v) and list(v.attrs["class"].data) in (["factor"], ["ordered", "factor"])):
        raise NotSupported("an error that names a call with attributes in a list")
    n, data = len(v.data), v.data
    names = v.attrs["names"].data if v.attrs and "names" in v.attrs else None
    budget[0] -= 1
    if isinstance(v, RList):
        if names is not None and None in names:
            raise NotSupported("an error that names a call with a list like this")
        out = []
        for k in range(n):
            if budget[0] <= 0:
                break
            out.append((names[k] or None if names is not None else None, _call_value(data[k], budget)))
        return Lang(sym("list"), out)
    if not n:
        # (integer(0) without its names, fac/test_10 summary-factor-call-named-empty)
        if v.type not in _EMPTY:
            raise NotSupported("an error that names a call with an empty vector like this")
        return Lang(sym(_EMPTY[v.type]), [(None, RVector("double", [0.0]))])
    if v.type == "integer" and n > 1 and data[0] is not None and data[1] is not None and abs(data[1] - data[0]) == 1:
        step = data[1] - data[0]
        if all(e == data[0] + k * step for k, e in enumerate(data)):
            # (5:3 and 100000:100001, whatever the names; fac/test_10 summary-factor-call-run-drops-names)
            return Lang(sym(":"), [(None, RunEnd("integer", [data[0]])), (None, RunEnd("integer", [data[-1]]))])
    # (an NA beside another value is NA, c(1L, NA); with nothing but NAs each says its type, NA_integer_)
    na = v.type if all(e is None for e in data) else "logical"
    shown = data[:budget[0] + 1]
    budget[0] -= len(shown) - 1
    elements = [RVector(na if e is None else v.type, [e]) for e in shown]
    if names is None:
        return elements[0] if n == 1 else VectorCall(sym("c"), [(None, e) for e in elements])
    if not any(names):
        raise NotSupported("an error that names a call with empty names")
    # (a missing name is written `NA`, summary-factor-call-na-name)
    return VectorCall(sym("c"), [("NA" if k is None else k or None, e) for k, e in zip(names, elements)])


def _error(message, method, call, args):
    """The error of a method R chose for a factor, under its call: the arguments' values, then na.rm, FALSE when it
    isn't given.  Without a call where Rill doesn't show the user's (min() inside range(finite = TRUE, f)) or where a
    value is of a form _call_value refuses."""
    err = RError(message, PLAIN)
    if not is_plain(call):
        na_rm = next((v for name, v in args if name == "na.rm"), RVector("logical", [False]))
        budget = [_CALL_CODES]
        try:
            with mem.reserve(0, "list", extra_bytes=_CALL_CODES * CALL_CODE_BYTES):
                err.call = Lang(sym(method), [(name, _call_value(v, budget, top=True)) for name, v in args
                                              if name != "na.rm"] + [("na.rm", _call_value(na_rm, budget, top=True))])
            err.frames = [method]
        except NotSupported:
            pass
    return err


def _well_formed(v):
    """A factor whose codes are integers among its levels' positions (or NA)."""
    levels = v.attrs.get("levels")
    k = len(levels.data) if isinstance(levels, RVector) else -1
    return v.type == "integer" and all(c is None or 1 <= c <= k for c in v.data)


def summary(sess, call, args, name, vals):
    """A summary, the first of vals (the arguments but na.rm, NULL among them) a factor: an error ("'sum' not meaningful
    for factors"), but for an ordered one's max, min and range, which give the level at the extreme code as an ordered
    factor, NA where a code is NA and na.rm isn't TRUE, every argument an ordered factor of the same levels.  The
    errors come before na.rm is read (sum(factor("a"), na.rm = "yes"), R 4.5.3)."""
    x = vals[0][1]
    if "ordered" not in x.attrs["class"].data:
        raise _error("\u2018%s\u2019 not meaningful for factors" % name, "Summary.factor", call, args)
    if name not in ("max", "min", "range"):
        raise _error("'%s' not defined for ordered factors" % name, "Summary.ordered", call, args)
    for _, v in vals:
        if _is_factor(v) and not _well_formed(v):
            # (codes that aren't the levels' positions, as arithmetic on a factor leaves them: R computes on whatever
            # they hold; refused, never a level picked from them)
            raise NotSupported("%s() of a factor whose codes aren't its levels' positions" % name)
    levels = x.attrs["levels"].data
    for _, v in vals[1:]:
        if not (_is_factor(v) and "ordered" in v.attrs["class"].data
                and list(v.attrs["levels"].data) == list(levels)):
            raise _error("'%s' is only meaningful for ordered factors if all arguments have the same level sets"
                         % name, "Summary.ordered", call, args)
    if name == "range" and any(n in ("finite", "use.names", "recursive", "isNumeric") for n, _ in vals):
        # (an ordered factor of the same levels under one of these names passes the check above and is then range()'s
        # own argument, R 4.5.3: range(o[2], finite = o[1]) is o[2] twice; max() counts it as a value)
        raise NotSupported("range() of an ordered factor with an ordered factor as finite = or a like argument")
    given = next((v for n, v in args if n == "na.rm"), None)
    more = ()
    if given is not None and not (isinstance(given, RVector) and len(given.data) == 1 and not _has_names(given)):
        # (na.rm = NULL, one with names or of another length is a value to the method, or none, among the codes:
        # ordered-na-rm-with-names, ordered-na-rm-among-the-codes)
        if given is not NULL and not (isinstance(given, RVector) and given.type in ("logical", "integer", "double")
                                      and not (given.attrs and "class" in given.attrs)):
            raise NotSupported("%s() of an ordered factor with this na.rm" % name)
        more = () if given is NULL else given.data
        if any(c is not None and (c != c or abs(c) != math.inf and (c < 0 or c != int(c))) for c in more):
            raise NotSupported("%s() of an ordered factor with this na.rm" % name)
        args = [(n, v) for n, v in args if n != "na.rm"]
        given = None
    # (range() reads it as if () reads a condition: range(o, na.rm = "yes") is "argument is not interpretable as
    # logical", max()'s "NA in coercion to boolean", R 4.5.3)
    na_rm = given is not None and _condition(given, PLAIN) if name == "range" else _na_rm(args, PLAIN)
    # (the extremes, streamed over the codes)
    lo = hi = None
    missing = False
    for _, v in vals:
        for c in itertools.chain(v.data, more):
            if c is None:
                missing = True
            elif lo is None:
                lo = hi = c
            elif c < lo:
                lo = c
            elif c > hi:
                hi = c
    if missing and not na_rm:
        lo = hi = None
    elif lo is None:
        raise NotSupported("%s() of an ordered factor with no values" % name)
    out = {"min": [lo], "max": [hi], "range": [lo, hi]}[name]
    if more:
        # (a code past the levels has none, and 0 is no element)
        out = [None if c is None or not 0 <= c <= len(levels) else int(c) for c in out if c != 0]
    if None in levels:
        # (the result's levels are remade without NA, and an extreme that is the level NA is NA, R 4.5.3)
        na = levels.index(None) + 1
        with mem.reserve(2, "integer", (len(levels), "character")):
            return RVector("integer", [None if c is None or c == na else c - (c > na) for c in out],
                           {"levels": RVector("character", [l for l in levels if l is not None]),
                            "class": x.attrs["class"]})
    # (the result shares x's levels and class)
    with mem.reserve(2, "integer"):
        return RVector("integer", out, {"levels": x.attrs["levels"], "class": x.attrs["class"]})


def math_error(op, call):
    """R's Math.factor: an error whose call is the argument as written ("'cumsum' not meaningful for factors"),
    raised from Math.factor's frame, R 4.5.3."""
    from .values import Lang, Sym, sym
    if any(not isinstance(v, (Lang, Sym)) and not (isinstance(v, RVector) and not v.attrs and len(v.data) == 1)
           for _, v in call.args):
        # (an argument passed on through ..., which R writes as the caller wrote it, Math.factor(...): refused
        # rather than written as a value; #16668)
        raise NotSupported("Math.factor's error for an argument passed through ...")
    err = RError("\u2018%s\u2019 not meaningful for factors" % op, Lang(sym("Math.factor"), call.args))
    err.frames = ["Math.factor"]
    return err
