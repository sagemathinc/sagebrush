"""A factor in sum, prod, min, max, range, any and all, first among the arguments: R 4.5.3's errors, whose headers name
a call inside R's own code and are shown here without one, and an ordered factor's extremes; and the error of cumsum()
and its kin (summary.factor_summary and vecops._cumulative import this at the first factor, so Rill's start doesn't
carry it)."""

from . import mem
from .eval import PLAIN, NotSupported, RError, _condition
from .summary import _is_factor, _na_rm
from .values import RVector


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
        raise RError("\u2018%s\u2019 not meaningful for factors" % name, PLAIN)
    if name not in ("max", "min", "range"):
        raise RError("'%s' not defined for ordered factors" % name, PLAIN)
    for _, v in vals:
        if _is_factor(v) and not _well_formed(v):
            # (codes that aren't the levels' positions, as arithmetic on a factor leaves them: R computes on whatever
            # they hold; refused, never a level picked from them)
            raise NotSupported("%s() of a factor whose codes aren't its levels' positions" % name)
    levels = x.attrs["levels"].data
    for _, v in vals[1:]:
        if not (_is_factor(v) and "ordered" in v.attrs["class"].data
                and list(v.attrs["levels"].data) == list(levels)):
            raise RError("'%s' is only meaningful for ordered factors if all arguments have the same level sets"
                         % name, PLAIN)
    given = next((v for n, v in args if n == "na.rm"), None)
    if given is not None and not (isinstance(given, RVector) and len(given.data) == 1):
        # (max(o, na.rm = NULL) and na.rm = c(TRUE, FALSE) give a value in R, max(3, na.rm = NULL) an error)
        raise NotSupported("%s() of an ordered factor with this na.rm" % name)
    # (range() reads it as if () reads a condition: range(o, na.rm = "yes") is "argument is not interpretable as
    # logical", max()'s "NA in coercion to boolean", R 4.5.3)
    na_rm = given is not None and _condition(given, PLAIN) if name == "range" else _na_rm(args, PLAIN)
    # (the extremes, streamed over the codes)
    lo = hi = None
    missing = False
    for _, v in vals:
        for c in v.data:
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
