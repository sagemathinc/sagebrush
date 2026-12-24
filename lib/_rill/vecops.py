"""Rill's vector operations (design/rill.md A3): which, which.max, which.min, range, cumsum, cumprod, cummax,
cummin, diff, unique, duplicated, any, all, %in%, match, sort and order, as R 4.5.3 gives them
(rill-tests/vec/).

What R does, observed:

- which keeps names and skips NA; which.max and which.min give the first position, ignoring NA.
- cumsum and cumprod accumulate in extended precision (summary._LD) and round each element; an NA makes the rest
  NA, an NaN (or Inf - Inf) the rest NaN until an NA; an integer cumsum that overflows is NA from there, with R's
  warning.  cummax and cummin keep the type, NaN and NA as cumsum's.  All keep names.
- diff takes its names from the later elements; an empty result keeps x's type (diff(TRUE) is logical(0)); an
  integer that overflows is NA with R's warning.  R's diff dispatches to diff.default, which its errors name.
- unique drops names; NA matches NA, and NaN matches NaN.
- match and %in% compare in the higher of the two types (match("1", 1) is 1).
- sort drops NA unless na.last = TRUE and keeps names; order puts NA last.  Both are stable, decreasing too.
- any and all coerce a double or a string to logical with R's warning (integers silently).

Memory (design section 8.5): each reserves its whole peak before building anything: the result and its names,
and the copies it holds while it works (coerced operands, positions, sort keys); no index list is built beyond it.
"""

import itertools
import math

from . import mem
from .eval import PLAIN, NotSupported, RError
from .values import NULL, PartNA, RList, RVector, has_class

ORDER = ("logical", "integer", "double", "complex", "character")
INT_MAX = 2147483647


def _arg(args, formal, default=None):
    for name, v in args:
        if name == formal:
            return v
    return default


def _vec(v, what):
    if v is NULL:
        return RVector("logical", [])
    if not isinstance(v, RVector):
        raise NotSupported("%s() of this kind of value" % what)
    return v


def _names(v):
    return v.attrs.get("names") if v.attrs else None


def _with(t, data, names):
    out = RVector(t, data)
    if names is not None:
        out.attrs = {"names": RVector("character", names)}
    return out


def _flag(v, what, call):
    """A logical scalar argument such as na.rm or decreasing."""
    if v is None:
        return False
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s = other than TRUE or FALSE" % what)


def _is_na(e):
    """is.na(): NA, NaN, or a complex number with a part NaN."""
    if isinstance(e, complex):
        return e.real != e.real or e.imag != e.imag
    return e is None or (isinstance(e, float) and e != e)


# ---------------------------------------------------------------- which

def which(sess, call, args):
    # (arr.ind and useNames change nothing for a vector: names are kept, R 4.5.3)
    arr_ind = _flag(_arg(args, "arr.ind"), "arr.ind", call)
    un = _arg(args, "useNames")
    use_names = True if un is None else _flag(un, "useNames", call)
    x = _arg(args, "x")
    dim = x.attrs.get("dim") if isinstance(x, RVector) and x.attrs else None
    if arr_ind and dim is not None and x.type == "logical":
        return _which_arr(x, dim, use_names)
    if x is NULL or not isinstance(x, RVector) or x.type != "logical":
        if x is not NULL and not isinstance(x, RVector):
            raise NotSupported("which() of this kind of value")
        raise RError("argument to 'which' is not logical", call)
    nm = _names(x)
    # (the result's length counted first: the positions are read twice, never listed)
    count = sum(1 for e in x.data if e)
    with mem.reserve(count, "integer", *([(count, "character")] if nm is not None else [])):
        return _with("integer", [k + 1 for k, e in enumerate(x.data) if e],
                     [nm.data[k] for k, e in enumerate(x.data) if e] if nm is not None else None)


def _which_arr(x, dim, use_names):
    """which(m, arr.ind = TRUE) for a matrix or an array (R 4.5.3): an integer matrix of the TRUE elements' rows,
    columns, ..., in x's order, its columns named row and col (dim1, dim2, ... of an array) and its rows by the matrix's
    row names; no names with useNames = FALSE."""
    from .values import RList
    n = len(dim.data)
    if n < 2:
        raise NotSupported("which(arr.ind = TRUE) of an array with one dimension")
    count = sum(1 for e in x.data if e)
    dn = x.attrs.get("dimnames")
    heads = ["row", "col"] if n == 2 else ["dim%d" % (k + 1) for k in range(n)]
    if dn is not None and dn.attrs and "names" in dn.attrs and (n != 2 or list(dn.attrs["names"].data) != ["", ""]):
        # (the dimnames' own names head the columns: which(table(x, y) == 1, arr.ind = TRUE), R 4.5.3)
        heads = list(dn.attrs["names"].data)
        if None in heads or "" in heads:
            raise NotSupported("which(arr.ind = TRUE) of a matrix with named dimnames, one of them empty")
    rn = dn.data[0] if dn is not None and dn.data[0] is not NULL else None
    # (the result, the hits' positions, and the two columns built before they are joined)
    with mem.reserve(n * count, "integer", (count, "integer"), (n * count, "integer"),
                     *([(count + 2, "character")] if use_names else [])):
        hits = [k for k, e in enumerate(x.data) if e]
        nr, step, at = dim.data[0], 1, []
        for d in dim.data:
            at += [k // step % d + 1 for k in hits]
            step *= d
        out = RVector("integer", at, {"dim": RVector("integer", [count, n])})
        if use_names:
            # (no rows, no row names: which(matrix(FALSE, dimnames = list("a", NULL)), arr.ind = TRUE), R 4.5.3)
            rows = RVector("character", [rn.data[k % nr] for k in hits]) if rn is not None and count else NULL
            out.attrs["dimnames"] = RList([rows, RVector("character", heads)])
        return out


def _which_extreme(args, which_, call):
    x = _vec(_arg(args, "x"), which_)
    if x.type not in ("logical", "integer", "double"):
        raise NotSupported("%s() of a %s vector" % (which_, x.type))
    from .access import names_or_1d
    nm = names_or_1d(x)
    with mem.reserve(1, "integer", *([(1, "character")] if nm is not None else [])):
        best = None
        for k, e in enumerate(x.data):
            if _is_na(e):
                continue
            if best is None or (e > x.data[best] if which_ == "which.max" else e < x.data[best]):
                best = k
        if best is None:
            return RVector("integer", [])
        return _with("integer", [best + 1], [nm.data[best]] if nm is not None else None)


def which_max(sess, call, args):
    return _which_extreme(args, "which.max", call)


def which_min(sess, call, args):
    return _which_extreme(args, "which.min", call)


def _is_factor_value(v):
    from .factors import is_factor
    return is_factor(v)


# (the classes c() leaves behind; a value of another class of the program's own may have methods range() would use)
_PLAIN_CLASSES = {"AsIs", "table", "xtabs"}


def _leaves(vals):
    """range()'s arguments as c(..., recursive = TRUE) reads them after a first value without a class: a list's or a
    data frame's elements at any depth, each on its own (so TRUE beside "a" is "TRUE", in list(1, TRUE) too), a
    factor's codes, a Date's or a time difference's numbers; no names."""
    from .dates import is_time
    out, todo = [], [iter(vals)]
    while todo:
        v = next(todo[-1], None)
        if v is None:
            todo.pop()
        elif isinstance(v, RList):
            todo.append(iter(v.data))
        elif v is not NULL:
            if not isinstance(v, RVector):
                raise NotSupported("range() of this kind of value")
            if v.attrs and "class" in v.attrs and not (
                    _is_factor_value(v) or is_time(v) or _PLAIN_CLASSES.issuperset(v.attrs["class"].data)):
                raise NotSupported("range() of a value of this class")
            out.append(RVector(v.type, v.data))
    return out


def range_(sess, call, args):
    """range(..., na.rm, finite): args is a list of (name or None, value), as written.  R looks for a method by the
    first argument but na.rm, finite included (range(finite = TRUE, factor("a")) is no error of range()'s own, R 4.5.3);
    without one the arguments are joined as c(..., recursive = TRUE) joins them (?range) and min() and max() taken."""
    from .summary import frames_memory
    with frames_memory(args):
        return _range_held(sess, call, args)


def _range_held(sess, call, args):
    from . import dates, summary
    first = next((v for name, v in args if name != "na.rm"), NULL)
    f = summary.factor_summary(sess, call, args, "range")
    if f is not None:
        return f
    args, _ = summary.frame_summaries(sess, call, args, "range")
    dots = [(name, v) for name, v in args if name not in ("na.rm", "finite")]
    if any(name == "isNumeric" for name, _ in dots) and (
            not has_class(first, "difftime") or all(has_class(v, "difftime") for name, v in args if name != "na.rm")):
        # (?range: an argument of the function behind the default method, which gives it one itself; before the errors
        # below, R 4.5.3; but time differences first are an error of their own with anything else among them)
        raise RError('formal argument "isNumeric" matched by multiple actual arguments', PLAIN)
    # (recursive = NULL after the first of these is dropped; any other recursive = is given to c() a second time)
    given = [k for k, (name, v) in enumerate(dots) if name == "recursive" and (k == 0 or v is not NULL)]
    if has_class(first, "Date") or has_class(first, "difftime"):
        if not dots:
            raise NotSupported("range() of nothing but a date or time difference as finite =")
        if given and (has_class(first, "Date") or has_class(dots[given[0]][1], "difftime")):
            raise NotSupported("range() of dates or time differences with recursive =")
        if has_class(first, "difftime") and any(name == "use.names" and has_class(v, "difftime") for name, v in dots):
            # (R 4.5.3 leaves this one out: range(d, use.names = 2 * max(d)) is range(d))
            raise NotSupported("range() of time differences with use.names =")
        # (use.names = is one more value to these methods, range(as.Date(4), use.names = NA) is NA NA: untagged, so that
        # it isn't taken for c()'s control below)
        flags = [(name, v) for name, v in args if name in ("na.rm", "finite")]
        if has_class(first, "Date"):
            return dates.range_(sess, call, [(None, v) for name, v in dots if name != "recursive"] + flags)
        # (finite = is a value too, and no time difference: R's error)
        return dates.summary(sess, call, [(None, v) for _, v in dots] + flags, "range")
    # (use.names = NULL after the first of these is dropped too; use.names = twice is the error even beside
    # recursive =, in either order, R 4.5.3)
    if sum(name == "use.names" and (k == 0 or v is not NULL) for k, (name, v) in enumerate(dots)) > 1:
        raise RError("repeated formal argument 'use.names'", PLAIN)
    if given:
        raise RError("repeated formal argument 'recursive'", PLAIN)
    # (use.names = is c()'s, and the result has no names; but a Date or a time difference after finite = has c() methods
    # that take it as one more value)
    classed = bool(dots) and (_is_factor_value(dots[0][1]) or has_class(dots[0][1], "Date")
                              or has_class(dots[0][1], "difftime"))
    vals = [(None, v) for name, v in dots if name != "recursive" and (classed or name != "use.names")]
    if classed and (len(vals) < len(dots) or any(name == "use.names" for name, _ in dots[1:])):
        raise NotSupported("range() with finite = first and recursive = or use.names =")
    # (the lists' elements counted before they are walked: a list of few elements can hold the same list many times)
    from .listops import leaves_of
    n = 0 if classed else sum(leaves_of(v) for _, v in vals if isinstance(v, RList))
    with mem.reserve(0, "list", (n, "double")):
        if not classed:
            vals = [(None, v) for v in _leaves([v for _, v in vals])]
        from .base import combine
        x = combine(sess, PLAIN, vals) if classed or len(vals) != 1 else vals[0][1]
    return _range_of(sess, x, _arg(args, "na.rm"), _arg(args, "finite"))


def _range_of(sess, x, na_rm, finite):
    """range() of the joined values x (NULL for none).  Of numbers finite = and then na.rm = are read as if () reads a
    condition; of anything else, Dates and time differences included, a true finite = stands for na.rm = TRUE and
    na.rm = is read by min() (R 4.5.3: na.rm = "yes" is "argument is not interpretable as logical" for c(1, NA) and
    "NA in coercion to boolean" for c("b", NA))."""
    from . import summary
    from .eval import _condition
    true = RVector("logical", [True])
    numeric = x is not NULL and x.type in ("integer", "double") and not (x.attrs and "class" in x.attrs)
    only_finite = False
    if finite is not None and _condition(finite, PLAIN):
        na_rm, only_finite = true, numeric
    elif numeric and na_rm is not None:
        na_rm = RVector("logical", [_condition(na_rm, PLAIN)])
    flag = [("na.rm", na_rm)] if na_rm is not None else []
    if na_rm is not None and (na_rm is NULL or isinstance(na_rm, RVector) and (
            len(na_rm.data) != 1 or summary._has_names(na_rm))) and (
            _is_factor_value(x) and "ordered" in x.attrs["class"].data or has_class(x, "difftime")):
        # (min() and max() take it as a value among the others, or as none: range-finite-first-and-a-named-flag)
        if has_class(x, "difftime"):
            from . import dates
            lo, hi = (dates.summary(sess, PLAIN, [(None, x)] + flag, which) for which in ("min", "max"))
        else:
            lo, hi = (summary.factor_summary(sess, PLAIN, [(None, x)] + flag, which) for which in ("min", "max"))
        return RVector(lo.type, lo.data + hi.data, lo.attrs)
    if _is_factor_value(x):
        # (a factor after finite =: an ordered one's extremes, else the error of min(), the first of the two)
        if "ordered" not in x.attrs["class"].data:
            return summary.factor_summary(sess, PLAIN, [(None, x)], "min")
        if flag:
            if not isinstance(na_rm, RVector):
                raise NotSupported("range() of an ordered factor with this na.rm")
            # (read by min() here, not as a condition: na.rm = "yes" is "NA in coercion to boolean")
            flag = [("na.rm", RVector("logical", [summary._na_rm(flag, PLAIN)]))]
        return summary.factor_summary(sess, PLAIN, [(None, x)] + flag, "range")
    with mem.reserve(2, "character", *([(len(x.data), x.type)] if only_finite else [])):
        v = x if x is NULL else RVector(x.type, [e for e in x.data if e is not None and math.isfinite(e)]
                                        if only_finite else x.data)
        # (min()'s warning or error comes before max()'s; both name calls inside R's own code)
        lo, hi = (summary._extreme(sess, PLAIN, [(None, v)] + flag, which) for which in ("min", "max"))
        out = RVector(lo.type, lo.data + hi.data)
    if x is not NULL and x.attrs and "class" in x.attrs:
        from .dates import restore
        return restore(out, x)
    return out


# ---------------------------------------------------------------- cumulative

def _cumulative(sess, call, args, op):
    from .summary import _LD
    x = _arg(args, "x")
    if x is NULL:
        # (R 4.5.3: cumsum(NULL), cummax(NULL) and the others are numeric(0))
        return RVector("double", [])
    x = _vec(x, op)
    from .factors import is_factor
    if is_factor(x):
        # (R's cumulative functions dispatch to Math.factor: its error, in sumfactor (rill-more))
        from .sumfactor import math_error
        raise math_error(op, call)
    if has_class(x, "Date") or has_class(x, "difftime"):
        from .dates import math_error
        raise math_error(op, call, x)
    if x.attrs and "class" in x.attrs:
        raise NotSupported("%s() of a classed value" % op)
    if x.type in ("character", "complex"):
        raise NotSupported("%s() of a %s vector" % (op, x.type))
    n = len(x.data)
    nm = _names(x)
    rtype = "double" if (x.type == "double" or op == "cumprod") else "integer"
    with mem.reserve(n, rtype, *([(n, "character")] if nm is not None else [])):
        # dead: NA from here on; nan (cummax, cummin): NaN until an NA
        out, acc, dead, nan = [], None, False, False
        for e in x.data:
            if dead or e is None:
                dead = True
                out.append(None)
                continue
            if op in ("cummax", "cummin"):
                if nan or (isinstance(e, float) and e != e):
                    nan = True
                    out.append(math.nan)
                    continue
                # (a tie takes the new element: cummin(c(0, -0)) ends in -0, R 4.5.3)
                acc = e if acc is None or (e >= acc if op == "cummax" else e <= acc) else acc
                out.append(float(acc) if rtype == "double" else int(acc))
            elif rtype == "integer":
                acc = int(e) + (acc or 0)
                if not -INT_MAX <= acc <= INT_MAX:
                    sess.warn("integer overflow in 'cumsum'; use 'cumsum(as.numeric(.))'")
                    dead = True
                    out.append(None)
                    continue
                out.append(acc)
            else:
                # (NaN and the infinities go through the extended arithmetic: Inf - Inf is NaN from there)
                v = _LD.of(float(e))
                # (a sum starts from +0, so cumsum(-0) is 0 (rill-tests/vec/test_4.R#cumulative-signed-zero); a product
                # from its first factor, which is 1 times it exactly, IEEE 754)
                if acc is None:
                    acc = _LD().add(v) if op == "cumsum" else v
                else:
                    acc = acc.add(v) if op == "cumsum" else acc.mul(v)
                out.append(acc.to_double())
        return _with(rtype, out, list(nm.data) if nm is not None else None)


def cumsum(sess, call, args):
    return _cumulative(sess, call, args, "cumsum")


def cumprod(sess, call, args):
    return _cumulative(sess, call, args, "cumprod")


def cummax(sess, call, args):
    return _cumulative(sess, call, args, "cummax")


def cummin(sess, call, args):
    return _cumulative(sess, call, args, "cummin")


def _steps(sess, lag, times, call):
    """diff()'s lag and differences: single numbers, truncated where they count (1.5 is 1, TRUE is 1, Inf leaves no
    element), at least 1; and their product as it is, which decides whether any element is left.  R 4.5.3 looks at both
    lengths first, then whether either is below 1, then multiplies them (vec/test_85 diff-lag-in-order)."""
    from .eval import method_call
    values = []
    missing = False

    def wrong():
        e = RError("'lag' and 'differences' must be integers >= 1", method_call(call, "diff.default"))
        e.frames = ["diff", "diff.default"]
        return e
    given = [RVector("integer", [1]) if v is None else v for v in (lag, times)]
    if not all(v is NULL or isinstance(v, RVector) for v in given):
        raise NotSupported("diff() with this kind of lag or differences")
    if any(v is NULL or len(v.data) != 1 for v in given):
        raise wrong()
    classes = [v.attrs["class"].data[0] if v.attrs and "class" in v.attrs else None for v in given]
    if any(len(v.attrs["class"].data) != 1 if c else False for v, c in zip(given, classes)) or \
            not {None, "AsIs", "difftime", "Date", "factor"}.issuperset(classes):
        raise NotSupported("diff() with a lag or differences of this class")
    for v, c in zip(given, classes):
        e = v.data[0]
        if c == "factor":
            sess.warn("\u2018<\u2019 not meaningful for factors", PLAIN)
            e = None
        if v.type == "complex":
            raise RError("invalid comparison with complex values", PLAIN)
        if v.type == "character" and e not in (None, ""):
            # (compared with "1" as text)
            from .collate import key
            low = key(e) < key("1")
        else:
            low = None if e is None or e != e else e == "" or v.type != "character" and e < 1
        if low:
            raise wrong()
        missing = missing or low is None
        values.append(e)
    if missing:
        raise RError("missing value where TRUE/FALSE needed", PLAIN)
    if "Date" in classes:
        raise RError('* not defined for "Date" objects', PLAIN)
    if classes == ["difftime", "difftime"]:
        raise RError('both arguments of * cannot be "difftime" objects', PLAIN)
    if any(v.type in ("character", "raw") for v in given):
        raise RError("non-numeric argument to binary operator", PLAIN)
    return [math.inf if math.isinf(e) else int(e) for e in values] + [float(values[0]) * float(values[1])]


def _minus(b, a, rtype):
    """b - a as R's arithmetic gives it: the later operand's NA or NaN first (diff(c(NA, NaN)) is NaN)."""
    if rtype == "integer":
        return None if (a is None or b is None) else b - a
    if b is None or b != b:
        return b
    if a is None or a != a:
        return a
    return b - a


def diff(sess, call, args):
    x = _arg(args, "x")
    if has_class(x, "Date") or has_class(x, "difftime"):
        from . import dates
        return dates.diff(sess, call, args)
    # (NULL's lag and differences are checked too: math/test_33 diff-of-null)
    x = x if x is NULL else _vec(x, "diff")
    factor = x is not NULL and bool(x.attrs) and "class" in x.attrs and "factor" in x.attrs["class"].data
    # (other arguments go to diff's ..., which ignores them, R 4.5.3)
    lag, times, reach = _steps(sess, _arg(args, "lag"), _arg(args, "differences"), call)
    if reach > INT_MAX and all(isinstance(_arg(args, k), RVector) and _arg(args, k).type == "integer"
                               for k in ("lag", "differences")):
        raise NotSupported("diff() of a lag and differences whose product is past the integers")
    if x is NULL:
        return NULL
    dim = x.attrs.get("dim") if x.attrs else None
    nm = _names(x)
    n = len(x.data)
    # (nothing left when lag * differences, untruncated, reaches the length or the rows: x[0], of x's own type, its
    # names kept empty; R 4.5.3, diff(1:3, lag = 1.5, differences = 2) is integer(0), diff(matrix("x")) character(0))
    if reach >= (dim.data[0] if dim is not None else n):
        if factor:
            # (still a factor, of all its levels, and an ordered one stays ordered, R 4.5.3: rill-tests/fac/test_9.R)
            if x.type != "integer":
                if not x.data and "names" not in x.attrs:
                    # (vec/test_85 diff-of-an-empty-quotient)
                    return RVector(x.type, [])
                raise RError('adding class "factor" to an invalid object', PLAIN)
            if set(x.attrs) - {"names", "levels", "class"}:
                raise NotSupported("diff() of this kind of factor")
            kept = {k: x.attrs[k] for k in ("levels", "class") if k in x.attrs}
            return RVector(x.type, [], {**({"names": RVector("character", [])} if nm is not None else {}), **kept})
        return _with(x.type, [], [] if nm is not None else None)
    if x.type in ("character", "complex"):
        raise NotSupported("diff() of a %s vector" % x.type)
    if factor:
        # (R 4.5.3 gives an object it can't print: "malformed factor")
        raise NotSupported("diff() of a factor")
    if dim is not None:
        return _diff_matrix(sess, x, dim, lag, times)
    span = lag * times
    left = 0 if math.isinf(span) else max(0, n - span)
    if left == 0:
        # (nothing left: x[0], of x's own type, R 4.5.3)
        return _with(x.type, [], [] if nm is not None else None)
    rtype = "double" if x.type == "double" else "integer"
    # (the whole peak: the working copy and the next difference, alive together, and the result's names)
    with mem.reserve(n, rtype, (n, rtype), *([(left, "character")] if nm is not None else [])):
        data = [None if e is None else (float(e) if rtype == "double" else int(e)) for e in x.data]
        overflowed = 0
        for _ in range(times):
            data = [_minus(b, a, rtype) for a, b in zip(data, itertools.islice(data, lag, None))]
            if rtype == "integer" and any(e is not None and not -INT_MAX <= e <= INT_MAX for e in data):
                overflowed += 1
                for k, e in enumerate(data):
                    if e is not None and not -INT_MAX <= e <= INT_MAX:
                        data[k] = None
        if overflowed > 1:
            raise NotSupported("an integer diff() that overflows more than once")
        if overflowed:
            sess.warn("NAs produced by integer overflow", PLAIN)
        return _with(rtype, data, list(nm.data[lag * times:]) if nm is not None else None)


def _diff_matrix(sess, x, dim, lag, times):
    """diff() of a matrix: each column's differences down its rows, a matrix of the rows left, the later rows'
    names and the columns' kept (R 4.5.3: diff(matrix(1:6, 3)) is a 2x2 matrix of 1s); no rows left is x[0]."""
    if len(dim.data) != 2 or "names" in x.attrs:
        raise NotSupported("diff() of an array or of a matrix with names")
    nr, nc = dim.data
    span = lag * times
    left = 0 if math.isinf(span) else max(0, nr - span)
    if left == 0:
        return _with(x.type, [], None)
    rtype = "double" if x.type == "double" else "integer"
    dn = x.attrs.get("dimnames")
    if dn is not None and dn.attrs and "names" in dn.attrs:
        raise NotSupported("diff() of a matrix with named dimnames")
    # (the whole peak: the working copy and the next difference, alive together, and the result's row names)
    with mem.reserve(nr * nc, rtype, (nr * nc, rtype), *([(left, "character")] if dn is not None else [])):
        out = []
        # (R differences every column at once, so it warns once for each step where any overflowed)
        overflowed = set()
        for j in range(nc):
            col = [None if e is None else (float(e) if rtype == "double" else int(e)) for e in x.data[j * nr:(j + 1) * nr]]
            for k in range(times):
                col = [_minus(b, a, rtype) for a, b in zip(col, itertools.islice(col, lag, None))]
                if rtype == "integer" and any(e is not None and not -INT_MAX <= e <= INT_MAX for e in col):
                    overflowed.add(k)
                    col = [None if e is not None and not -INT_MAX <= e <= INT_MAX else e for e in col]
            out.extend(col)
        if len(overflowed) > 1:
            raise NotSupported("an integer diff() that overflows more than once")
        if overflowed:
            sess.warn("NAs produced by integer overflow", PLAIN)
        attrs = {"dim": RVector("integer", [left, nc])}
        if dn is not None:
            rows, cols = dn.data
            attrs["dimnames"] = RList([rows if rows is NULL else RVector("character", list(rows.data[nr - left:])),
                                       cols])
        return RVector(rtype, out, attrs)


# ---------------------------------------------------------------- matching

def _part(v):
    return "NaN" if v != v else (0.0 if v == 0 else v)


def _key(e, t):
    """An element as a matching key: NA and NaN each match only themselves; a complex number by its parts, an NaN
    part matching an NaN part (match(NaN+1i, NaN+1i) is 1) and -0 matching 0."""
    # (a complex with an NA part is NA, matching any NA, R 4.5.3: match(c(1i, NA_complex_), NA) is NA 1 and
    # match(complex(real = NA, imaginary = 1), NA) is 1; a NaN part is not NA, so complex(real = NaN, imaginary = 0)
    # doesn't match NA)
    if e is None or type(e) is PartNA:
        return ("NA",)
    if isinstance(e, complex):
        return ("C", _part(e.real), _part(e.imag))
    if isinstance(e, float) and e != e:
        return ("NaN",)
    if t == "double" and e == 0:
        return 0.0
    return e


def _common(x, table):
    from .base import coerce
    t = x.type if ORDER.index(x.type) >= ORDER.index(table.type) else table.type
    return t, coerce(x, t), coerce(table, t)


def _match_positions(x, table):
    """Each element's first position in table (None when absent), streamed."""
    t, xs, ts = _common(x, table)
    first = {}
    for k, e in enumerate(ts):
        first.setdefault(_key(e, t), k + 1)
    return (first.get(_key(e, t)) for e in xs)


def _match_reserve(x, table, rtype):
    """match's whole peak: the result, both operands coerced to the common type, and the table's index."""
    t = x.type if ORDER.index(x.type) >= ORDER.index(table.type) else table.type
    return mem.reserve(len(x.data), rtype, (len(x.data), t), (len(table.data), t), (len(table.data), "integer"),
                       extra_bytes=mem.text_extra(x, t) + mem.text_extra(table, t))


def _as_int1(sess, v, call):
    """as.integer(v)[1] for match's nomatch: NA for none, NaN or NA; truncated; outside the integer range NA, with
    R's warning (R 4.5.3)."""
    if not (isinstance(v, RVector) and v.type in ("logical", "integer", "double")):
        raise NotSupported("match(nomatch =) other than a number")
    if not v.data:
        return None
    e = v.data[0]
    if e is None or e != e:
        return None
    if isinstance(e, float) and (math.isinf(e) or not -2147483648.0 < e < 2147483648.0):
        sess.warn("NAs introduced by coercion to integer range", call)
        return None
    return int(e)


def _incomparables(v, what):
    """The incomparables argument: None for none (FALSE or NULL), else its vector."""
    if v is None or v is NULL or (isinstance(v, RVector) and v.type == "logical" and (len(v.data) == 1 and list(v.data) == [False])):
        return None
    if not isinstance(v, RVector):
        raise NotSupported("%s(incomparables =) of this kind" % what)
    return v


def _nmax(sess, v, what, call):
    """nmax: only a hint, taken as an integer: NA is no hint, an infinite or out-of-range double is NA with R's
    warning, and below 1 once truncated (0.5 included) is R's error (R 4.5.3)."""
    if v is None:
        return
    if not (isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1):
        raise NotSupported("%s(nmax =) of this kind" % what)
    e = v.data[0]
    if e is None or e != e:
        return
    if isinstance(e, float) and (math.isinf(e) or not -2147483648.0 < e < 2147483648.0):
        sess.warn("NAs introduced by coercion to integer range", call)
        return
    if int(e) < 1:
        raise RError("'nmax' must be positive", call)


def _incomparable_keys(inc, t):
    """incomparables' elements as matching keys, coerced to the comparison's type t (R 4.5.3:
    match(1L, 1:2, incomparables = 1.9) is NA, 1.9 being 1 as an integer).  A coercion that would need R's
    coercion warnings (a string to a number, Inf or an out-of-range double to an integer, a complex number down)
    is refused."""
    from .base import coerce
    if inc.type == t or ORDER.index(inc.type) < ORDER.index(t):
        return set(_key(e, t) for e in (inc.data if inc.type == t else coerce(inc, t)))
    if inc.type == "double" and t in ("logical", "integer"):
        keys = set()
        for e in inc.data:
            if e is None or e != e:
                keys.add(_key(None, t))
            elif math.isinf(e) or not -2147483648.0 < e < 2147483648.0:
                raise NotSupported("incomparables outside the integer range")
            else:
                # (to logical, any non-zero is TRUE, 0.5 included; to integer, truncated)
                keys.add(_key(e != 0 if t == "logical" else int(e), t))
        return keys
    raise NotSupported("incomparables of a higher type than x (%s for %s)" % (inc.type, t))


def _labels(v, dates=True):
    """Before choosing a common type, match and %in% use factor labels and Date text on either side. With an empty
    operand nothing is compared, so no Date text is made (match(as.Date(1e12), character(0)) is nomatch, R 4.5.3)."""
    from .factors import is_factor, labels_of
    if is_factor(v):
        return RVector("character", labels_of(v))
    if has_class(v, "table"):
        # (a table matches by its values' text: rill-tests/table/test_5.R tab5-match)
        from .base import coerce
        return RVector("character", coerce(RVector(v.type, v.data), "character"))
    if dates and has_class(v, "Date"):
        from .dates import text_of
        if v.type == "complex" and all(e is None or e.imag == 0 for e in v.data):
            # (as.Date(0) + 0i matches its own text, R 4.5.3: match(d, "1970-01-01") is 1)
            v = RVector("double", [None if e is None else e.real for e in v.data], v.attrs)
        return RVector("character", text_of(v))
    return v


def _both_labels(x, table):
    dates = len(x.data) > 0 and len(table.data) > 0
    return _labels(x, dates), _labels(table, dates)


def _label_reserve(*vs):
    """Keep both character vectors reserved through matching, including numeric text for out-of-range dates."""
    from .factors import is_factor
    labels = [v for v in vs if is_factor(v) or has_class(v, "Date") or has_class(v, "table")]
    return mem.reserve(0, "character", *[(len(v.data), "character") for v in labels],
                       extra_bytes=sum(mem.text_extra(v) for v in labels))


def match(sess, call, args):
    x, table = _vec(_arg(args, "x"), "match"), _vec(_arg(args, "table", NULL), "match")
    with _label_reserve(x, table):
        return _match(sess, call, args, *_both_labels(x, table))


def _match(sess, call, args, x, table):
    nomatch = _arg(args, "nomatch")
    nm = None
    if nomatch is not None:
        nm = _as_int1(sess, nomatch, call)
    inc = _incomparables(_arg(args, "incomparables"), "match")
    if inc is not None:
        # (an element of x among incomparables matches nothing: match(1, 1:2, incomparables = 1) is NA; the
        # incomparables coerced to the comparison's type, and their keys reserved with the rest)
        t = x.type if ORDER.index(x.type) >= ORDER.index(table.type) else table.type
        with mem.reserve(len(x.data), "integer", (len(x.data), t), (len(x.data), t), (len(table.data), t),
                         (len(table.data), "integer"), (len(inc.data), t),
                         extra_bytes=2 * mem.text_extra(x, t) + mem.text_extra(table, t) + mem.text_extra(inc, t)):
            bad = _incomparable_keys(inc, t)
            from .base import coerce
            xs = x.data if x.type == t else coerce(x, t)
            # (with two or more incomparables, match()'s exclusion of an x element that is one of them depends on their
            # order and on the table, R 4.5.3: match(2, c(3, 2), incomparables = c(3, 2)) is 2, and
            # match(NaN, c(NA, NaN), incomparables = c(NA, NaN)) is 2 but with c(NaN, NA) is NA; refused there only.
            # An element that isn't one of them matches as usual, and a single incomparable is exact, in a sweep of
            # 8,000 cases. duplicated() and unique() exclude every one of them, in any order, as here)
            # (an excluded element with no match in the table is nomatch whatever the order, so only one that the
            # table holds is refused: match(as.Date(0), "1970-01-03", incomparables = c("1970-01-01", "x")) is NA)
            pos = list(_match_positions(x, table))
            if len(bad) > 1 and any(_key(e, t) in bad and p is not None for e, p in zip(xs, pos)):
                raise NotSupported("match() of a value among two or more incomparables")
            return RVector("integer", [nm if _key(e, t) in bad or p is None else p
                                       for e, p in zip(xs, pos)])
    with _match_reserve(x, table, "integer"):
        return RVector("integer", [p if p is not None else nm for p in _match_positions(x, table)])


def in_(sess, call, args):
    if args[0][0] is not None or args[1][0] is not None:
        from .args import Closure, match
        plan = match(call, Closure("x", "table"), "%in%")
        args = sorted(((plan[j], v) for j, (_, v) in enumerate(args)), key=lambda a: a[0] == "table")
    x, table = _vec(args[0][1], "%in%"), _vec(args[1][1], "%in%")
    with _label_reserve(x, table):
        return _in(*_both_labels(x, table))


def _in(x, table):
    with _match_reserve(x, table, "logical"):
        return RVector("logical", [p is not None for p in _match_positions(x, table)])


def _dup_flags(sess, call, args, what):
    """(x, the duplicated() flags, in x's order): fromLast scans from the end; an incomparable value is never a
    duplicate; nmax is only a hint; anything else goes to ..., which ignores it (R 4.5.3)."""
    x = _vec(_arg(args, "x"), what)
    from_last = _flag(_arg(args, "fromLast"), "fromLast", call)
    _nmax(sess, _arg(args, "nmax"), what, call)
    inc = _incomparables(_arg(args, "incomparables"), what)
    bad = _incomparable_keys(inc, x.type) if inc is not None else ()
    n = len(x.data)
    seen = set()
    out = [False] * n
    for k in (range(n - 1, -1, -1) if from_last else range(n)):
        key = _key(x.data[k], x.type)
        if key in bad:
            continue
        out[k] = key in seen
        seen.add(key)
    return x, out


def _inc_len(args):
    inc = _arg(args, "incomparables")
    return len(inc.data) if isinstance(inc, RVector) else 0


def _refuse_dim(x, what):
    """A matrix or array of two or more dimensions: R compares its rows (MARGIN = 1, or columns with MARGIN = 2) and
    unique() keeps a matrix; refused, never its elements compared one by one.  A one-dimensional one (a table of
    one factor) is compared by elements, as R does."""
    if x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) >= 2:
        raise NotSupported("%s() of a matrix or array" % what)


def duplicated(sess, call, args):
    x = _vec(_arg(args, "x"), "duplicated")
    _refuse_dim(x, "duplicated")
    # (the flags, the keys seen and the incomparables' keys)
    with mem.reserve(len(x.data), "logical", (len(x.data), x.type), (_inc_len(args), x.type)):
        return RVector("logical", _dup_flags(sess, call, args, "duplicated")[1])


def unique(sess, call, args):
    x = _arg(args, "x")
    if x is NULL:
        return NULL
    x = _vec(x, "unique")
    _refuse_dim(x, "unique")
    # (the result, the keys seen, the flags and the incomparables' keys)
    from .seqrep import _factor_extra, _keep_factor
    with mem.reserve(len(x.data), x.type, (len(x.data), x.type), (len(x.data), "logical"), (_inc_len(args), x.type),
                     *_factor_extra(x)):
        _, dup = _dup_flags(sess, call, args, "unique")
        # (a factor stays one, with its levels: unique(factor(c("a", "b", "a"))) is a b with levels a b, R 4.5.3)
        out = _keep_factor(RVector(x.type, [e for e, d in zip(x.data, dup) if not d]), x, None, ("levels", "class"))
        if has_class(x, "Date") or has_class(x, "difftime"):
            # (a Date stays one, without names: unique(as.Date(c(0, 0, 1))) is two Dates, R 4.5.3)
            from .dates import restore
            return restore(out, x)
        return out


# ---------------------------------------------------------------- any and all

def _any_all(sess, call, args, which_):
    from .summary import factor_summary, time_class
    if time_class(args):
        from .dates import summary
        return summary(sess, call, args, which_)
    factor_summary(sess, call, args, which_)
    with mem.reserve(1, "logical"):
        return _any_all_(sess, call, args, which_)


def _any_all_(sess, call, args, which_):
    na_rm = _flag(_arg(args, "na.rm"), "na.rm", call)
    found_na = False
    for name, v in args:
        if name == "na.rm" or v is NULL:
            continue
        if not isinstance(v, RVector) or v.type == "complex":
            raise NotSupported("%s() of this kind of value" % which_)
        if v.type in ("double", "character") and v.data:
            sess.warn("coercing argument of type '%s' to logical" % v.type, call)
        for e in v.data:
            if v.type == "character":
                b = {"TRUE": True, "true": True, "T": True, "True": True, "FALSE": False, "false": False,
                     "F": False, "False": False}.get(e)
            elif _is_na(e):
                b = None
            else:
                b = e != 0
            if b is None:
                found_na = True
            elif b is (which_ == "any"):
                return RVector("logical", [b])
    if found_na and not na_rm:
        return RVector("logical", [None])
    return RVector("logical", [which_ == "all"])


def any_(sess, call, args):
    return _any_all(sess, call, args, "any")


def all_(sess, call, args):
    return _any_all(sess, call, args, "all")


# ---------------------------------------------------------------- sort and order

def _sort_key(t, skey):
    """A key function for sorting elements of type t, strings by skey (Sorting's)."""
    if t == "character":
        return skey
    if t == "complex":
        return lambda z: (z.real, z.imag)
    return lambda e: e


def _sorting(make, strings):
    """collate.Sorting (imported when a sort runs)."""
    from .collate import Sorting
    return Sorting(make, strings)


def _strings(*vs):
    """The strings among vs's elements, whose collation keys a sort may hold (none for other types), one at a time:
    nothing is built before the sort's reservation."""
    return (e for v in vs if v.type == "character" for e in v.data)


def _shell_gaps(n):
    """Sedgewick's (1986) increments below n, largest first: 1, 8, 23, 77, 281, ... (4^k + 3 * 2^(k - 1) + 1)."""
    gaps, k = [1], 1
    while 4 ** k + 3 * 2 ** (k - 1) + 1 < n:
        gaps.append(4 ** k + 3 * 2 ** (k - 1) + 1)
        k += 1
    return gaps[::-1]


def _shell_order(x, decreasing):
    """sort()'s order for complex numbers, by R's documented Shellsort (Sedgewick's increments): not stable, so
    equal values that differ in a zero's sign end where R puts them (R 4.5.3: sort(c(1i, rep(0i, 7),
    complex(real = -0))) starts with -0)."""
    good = [k for k, e in enumerate(x.data) if not _is_na(e)]
    bad = [k for k, e in enumerate(x.data) if _is_na(e)]
    key = lambda k: (x.data[k].real, x.data[k].imag)
    n = len(good)
    for h in _shell_gaps(n):
        for i in range(h, n):
            v, j = good[i], i
            while j >= h and ((key(good[j - h]) < key(v)) if decreasing else (key(good[j - h]) > key(v))):
                good[j] = good[j - h]
                j -= h
            good[j] = v
    return good, bad


def _keyed(x):
    """How many of x's elements a sort keys: all but NA (the keys are built for those alone), counted in a scalar."""
    return sum(1 for e in x.data if not _is_na(e))


def _keys_peak(n, keyed, t, margin, per_keyed=False):
    """The sort keys' temporaries for n elements of type t, keyed of them: a key each, and for each NA an integer's
    worth, which covers its positions' integers where they take more than the integers charged for them (measured
    with tracemalloc, CPython 3.14: order() of 883,000 strings, all NA but one, holds 72 bytes an element in its
    positions and result, a 28-byte integer and its slot twice, against the 64 charged for them); but never more
    than a key of t, as every element was charged before.  A type whose key is smaller than an integer (a logical)
    leaves that difference uncovered: margin logicals more an element (per_keyed: a keyed element), the caller's
    measured need, at the worst of 40 sizes from 1,024 to 349,525 (CPython 3.14): sort 1, sort(rep(c(TRUE, FALSE),
    131072)) at 52.8 bytes an element against 48 before; order 2, at 81.6 against 72; rank 5 for each keyed element,
    whose keys a dict holds, rank(c(rep(FALSE, 174763), NA), na.last = NA, ties.method = "last") at 164.4 against
    136 (an NA has no key: rank(rep(NA, n)) holds 80 at most)."""
    na = "integer" if mem.ELEMENT_BYTES["integer"] <= mem.ELEMENT_BYTES[t] else t
    if mem.ELEMENT_BYTES[t] < mem.ELEMENT_BYTES["integer"]:
        return [(keyed, t), (n - keyed, na), (margin * (keyed if per_keyed else n), t)]
    return [(keyed, t), (n - keyed, na)]


def _order_of(x, decreasing, skey):
    """Positions of x's non-NA elements in order (stable, decreasing too), then its NA positions."""
    key = _sort_key(x.type, skey)
    good = [k for k, e in enumerate(x.data) if not _is_na(e)]
    bad = [k for k, e in enumerate(x.data) if _is_na(e)]
    if len(good) >= KERNEL_MIN and x.type in ("double", "integer", "logical") and _kernels_on():
        # (numbers, many: the runtime's stable argsort, the same order, kernels.py)
        from .kernels import stable_order
        if not bad:
            order = stable_order(x.data, decreasing)
            if order is not None:
                return order, bad
        else:
            order = stable_order([x.data[k] for k in good], decreasing)
            if order is not None:
                return [good[k] for k in order], bad
    good.sort(key=lambda k: key(x.data[k]), reverse=decreasing)
    return good, bad


# (a sort of this many numbers runs on the runtime's argsort, kernels.py, which reserves its own scratch.  Speed only:
# a stable order of given keys is unique, so both ways give the same one; below this the call costs more than it saves)
KERNEL_MIN = 256


def _kernels_on():
    from .kernels import ON
    return ON


def sort(sess, call, args):
    d = _arg(args, "decreasing")
    if d is not None and not (isinstance(d, RVector) and d.type == "logical" and len(d.data) == 1):
        # (checked first, before a NULL x or other arguments, R 4.5.3: sort(NULL, decreasing = 1, method = "shell"))
        raise RError("'decreasing' must be a length-1 logical vector.\nDid you intend to set 'partial'?", call)
    for name, _ in args:
        if name not in ("x", "decreasing", "na.last"):
            # (R passes the rest to sort.int: method, partial, or R's "unused argument" error)
            raise NotSupported("sort() with %s" % ("%s =" % name if name else "more arguments"))
    x = _arg(args, "x")
    if x is NULL:
        return NULL
    x = _vec(x, "sort")
    decreasing = _flag(_arg(args, "decreasing"), "decreasing", call)
    na_last = _arg(args, "na.last")
    keep_na = na_first = False
    date = has_class(x, "Date")
    if na_last is not None:
        if not (isinstance(na_last, RVector) and na_last.type == "logical" and len(na_last.data) == 1):
            raise NotSupported("sort(na.last =) of this kind")
        keep_na = na_last.data[0] is not None
        na_first = na_last.data[0] is False
    from .seqrep import _factor_extra, _keep_factor
    nm = _names(x)
    if (date or has_class(x, "difftime")) and nm is None:
        # (a Date of one extent sorts with its dimnames' labels, R 4.5.3)
        from .dates import one_extent_names
        nm = one_extent_names(x)
    n = len(x.data)
    # (the whole peak: the result and its names, the positions, the sort keys (one per element but NA, counted
    # without building anything), and a factor's levels and class.  The result's names are x's own strings in a new
    # order, a slot each: sort(rep(c(v = NA), 1400000)) holds 40 bytes an element, measured with tracemalloc)
    keyed = _keyed(x)
    with _sorting(lambda extra: mem.reserve(n, x.type, (n, "integer"), *_keys_peak(n, keyed, x.type, 1),
                                            *([(n, "list")] if nm is not None else []), *_factor_extra(x),
                                            extra_bytes=extra), _strings(x)) as skey:
        # (complex numbers without names by _shell_order; with names in a stable order, as order() gives it: R 4.5.3,
        # rill-tests/vec/test_9.R#sort-complex-named-stable)
        if x.type == "complex" and nm is None:
            good, bad = _shell_order(x, decreasing)
        else:
            good, bad = _order_of(x, decreasing, skey)
        if not keep_na:
            bad = []
        # (na.last = FALSE puts the NAs first: sort(factor(c(NA, "a")), na.last = FALSE) is <NA> a, R 4.5.3)
        seq_ = (bad, good) if na_first else (good, bad)
        out = _with(x.type, [x.data[k] for k in itertools.chain(*seq_)],
                    [nm.data[k] for k in itertools.chain(*seq_)] if nm is not None else None)
        if date or has_class(x, "difftime"):
            from .dates import one_extent_kept, restore
            return restore(one_extent_kept(out, x), x)
        # (a factor sorts by its codes and stays a factor: sort(factor("a")) is a with level a, R 4.5.3)
        return _keep_factor(out, x, out.attrs["names"] if out.attrs else None, ("levels", "class"))


def _match_arg(sess, v, choices, formal, fn):
    """An argument checked as R's match.arg checks it against its default's choices (errors under Calls:
    fn -> match.arg): none, NULL or the whole choices vector is the first; else one string, a prefix of one."""
    # (only the bare choices vector: with names, even empty ones, or a dim it isn't, and R 4.5.3 rejects it for its
    # length)
    if v is None or v is NULL or (isinstance(v, RVector) and v.type == "character" and tuple(v.data) == choices
                                  and not v.attrs):
        return choices[0]
    where = PLAIN

    def fail(message):
        e = RError(message, where)
        e.frames = [fn, "match.arg"]
        return e
    if not (isinstance(v, RVector) and v.type == "character"):
        raise fail("'arg' must be NULL or a character vector")
    if len(v.data) != 1:
        raise fail("'arg' must be of length 1")
    s = v.data[0]
    hits = [c for c in choices if c == s] or ([c for c in choices if c.startswith(s)] if s else [])
    if len(hits) != 1:
        # (with options(useFancyQuotes = FALSE), straight quotes: R 4.5.3)
        left, right = ("\u201c", "\u201d") if sess.options["useFancyQuotes"] else ('"', '"')
        raise fail("'arg' should be one of " + ", ".join(left + c + right for c in choices))
    return hits[0]


def _order_method(sess, v, call):
    """order's method, checked as R's match.arg checks it (errors under Calls: order -> match.arg)."""
    return _match_arg(sess, v, ("auto", "shell", "radix"), "method", "order")


def _order_error(message, call):
    """An error of order()'s own, its frame on the "Calls:" line (R 4.5.3: f <- function(x) order(x, 1:3); f(1) is
    under "Calls: f -> order")."""
    e = RError(message, call)
    e.frames = ["order"]
    return e


def order(sess, call, args):
    keys = [v for name, v in args if name is None]
    decreasing = _flag(_arg(args, "decreasing"), "decreasing", call)
    na_last = _arg(args, "na.last")
    if na_last is None:
        na_where = "last"
    elif isinstance(na_last, RVector) and na_last.type == "logical" and len(na_last.data) == 1:
        na_where = {True: "last", False: "first", None: "drop"}[na_last.data[0]]
    else:
        raise NotSupported("order(na.last =) of this kind")
    method = _order_method(sess, _arg(args, "method"), call)
    if method == "radix" and any(isinstance(v, RVector) and v.type == "character" for v in keys):
        # (R's radix method sorts strings in the C locale's order)
        raise NotSupported("order(method = \"radix\") of strings")
    for name, _ in args:
        if name not in (None, "decreasing", "na.last", "method"):
            raise NotSupported("order() with %s =" % name)
    if not keys:
        # (no keys: NULL, R 4.5.3)
        return NULL
    for k, v in enumerate(keys):
        # (NULL or no vector at all, a function, symbol or environment, R 4.5.3: order(rank) with no rank column)
        if v is NULL or not isinstance(v, (RVector, RList)):
            raise _order_error("argument %d is not a vector" % (k + 1), call)
    # (R 4.5.3's radix sort takes no unclassed list or complex first key, checked after a NULL key and before or
    # after the lengths: order(list(1), method = "radix"), order(1i, method = "radix"); a classed one, I(1i) or a
    # data frame, goes by its class)
    k0 = keys[0]
    radix_bad = method == "radix" and isinstance(k0, (RList, RVector)) and not (k0.attrs or {}).get("class") and (
        isinstance(k0, RList) or k0.type == "complex")
    if radix_bad and isinstance(keys[0], RList):
        raise _order_error("First arg is type 'list', not yet supported", call)
    vs = [_vec(v, "order") for v in keys]
    n = len(vs[0].data)
    if any(len(v.data) != n for v in vs):
        raise _order_error("argument lengths differ", call)
    if radix_bad:
        raise _order_error("First arg is type 'complex', not yet supported", call)
    if method == "radix":
        from .vecchecks import radix_checked
        radix_checked(vs, na_where == "drop", call)
    if len(vs) == 1:
        # (the result, the positions and the sort keys, one per element but NA; NA last, first or dropped)
        keyed = _keyed(vs[0])
        # (the result is the positions kept: the keyed ones alone when NA is dropped, measured: order(rep(NA, n),
        # na.last = NA) holds 40 bytes an element)
        kept = keyed if na_where == "drop" else n
        with _sorting(lambda extra: mem.reserve(kept, "integer", (n, "integer"), *_keys_peak(n, keyed, vs[0].type, 2),
                                                       extra_bytes=extra), _strings(vs[0])) as skey:
            good, bad = _order_of(vs[0], decreasing, skey)
            parts = {"last": (good, bad), "first": (bad, good), "drop": (good,)}[na_where]
            return RVector("integer", [k + 1 for k in itertools.chain(*parts)])
    if any(_is_na(e) for v in vs for e in v.data):
        raise NotSupported("order() of several keys with NA")
    # (the result, the sorted positions and one key per key vector for each element)
    with _sorting(lambda extra: mem.reserve(n, "integer", (n, "integer"), *[(n, v.type) for v in vs],
                                                   extra_bytes=extra), _strings(*vs)) as skey:
        fs = [_sort_key(v.type, skey) for v in vs]
        idx = sorted(range(n), key=lambda k: tuple(f(v.data[k]) for f, v in zip(fs, vs)), reverse=decreasing)
        return RVector("integer", [k + 1 for k in idx])


# ---------------------------------------------------------------- rank

_TIES = ("average", "first", "last", "random", "max", "min")


def _rank_na_last_length(v, call):
    """rank's first check (R 4.5.3, before ties.method's): na.last is one value, else stopifnot's error."""
    if v is not None and v is not NULL and not isinstance(v, (RVector, RList)):
        # (a symbol or call: R's is.na() warns about it, then rank goes on)
        raise NotSupported("rank(na.last =) of a language object")
    if v is not None and (not isinstance(v, (RVector, RList)) or len(v.data) != 1):
        e = RError("length(na.last) == 1L is not TRUE", call)
        e.frames = ["rank", "stopifnot"]
        raise e


def _rank_na_last(v, has_na):
    """Where rank puts NAs (R 4.5.3), once there are some: is.na(na.last) drops them, na.last == "keep" keeps them
    as NA (a factor by its label, a list by its element), a number or logical is TRUE (last) unless 0 (first),
    and anything else is ||'s error."""
    from .factors import is_factor, labels_of
    if v is None or not has_na:
        return "last"

    def na(e):
        if not (isinstance(e, RVector) and len(e.data) == 1):
            return False
        x = e.data[0]
        if x is None:
            return True
        if e.type == "double":
            return x != x
        return e.type == "complex" and (x.real != x.real or x.imag != x.imag)
    inner = v.data[0] if isinstance(v, RList) else v
    if na(inner):
        return "drop"
    # (na.last == "keep": a factor by its label, a list by a string element; a factor in a list isn't "keep")
    if isinstance(inner, RVector) and len(inner.data) == 1 and (
            (labels_of(inner)[0] if is_factor(inner) and inner is v else None) == "keep"
            or (inner.type == "character" and not is_factor(inner) and inner.data[0] == "keep")):
        return "keep"
    if isinstance(v, RList) or is_factor(v) or v.type == "character":
        e = RError("invalid 'y' type in 'x || y'", PLAIN)
        e.frames = ["rank"]
        raise e
    return "last" if v.data[0] != 0 else "first"


def rank(sess, call, args):
    """rank(x, na.last, ties.method) as R 4.5.3 gives it: ties shared as ties.method says ("average" a double
    result, the others integer), NA and NaN ranked after (or before) the rest in their order, or dropped, or
    kept as NA; strings in R's collation; names kept."""
    from .factors import is_factor
    x = _arg(args, "x")
    na_last = _arg(args, "na.last")
    _rank_na_last_length(na_last, call)
    method = _match_arg(sess, _arg(args, "ties.method"), _TIES, "ties.method", "rank")
    rtype = "double" if method == "average" else "integer"
    if x is NULL:
        if method == "random":
            # (R's error comes before any random number is drawn, R 4.5.3)
            e = RError("argument 1 is not a vector", PLAIN)
            e.frames = ["rank", "sort.list", "order"]
            raise e
        if method in ("first", "last"):
            # (sort.list's error for these two, R 4.5.3)
            e = RError("'x' must be atomic for 'sort.list', method \"shell\" and \"quick\"\n"
                       "Have you called 'sort' on a list?", PLAIN)
            e.frames = ["rank", "sort.list"] + (["rev.default"] if method == "last" else []) + ["sort.list"]
            raise e
        return RVector(rtype, [])
    if not isinstance(x, RVector):
        raise NotSupported("rank() of this kind of value")
    extra = set(x.attrs or ()) - {"names", "dim", "dimnames"}
    if extra and not is_factor(x):
        raise NotSupported("rank() of a value with a class")
    if method == "random":
        raise NotSupported("rank(ties.method = \"random\") (it needs R's random numbers)")
    nm = _names(x)
    n = len(x.data)
    data = x.data
    if x.type == "complex":
        def missing(k):
            e = data[k]
            return e is None or e.real != e.real or e.imag != e.imag
    else:
        def missing(k):
            return _is_na(data[k])
    # (the whole peak, before any element is read: the ranks as built and as returned, the positions (good and
    # bad, then those kept), the sort keys (one per element but NA), and the names as read and as returned; the
    # strings' collation keys as Sorting admits them)
    names_peak = [(n, "character"), (n, "character")] if nm is not None else []
    keyed = n - sum(1 for k in range(n) if missing(k))
    with _sorting(lambda extra: mem.reserve(n, rtype, (n, rtype), (n, "integer"), (n, "integer"),
                                            *_keys_peak(n, keyed, x.type, 5, per_keyed=True), *names_peak, extra_bytes=extra),
                  _strings(x)) as skey:
        key = _sort_key(x.type, skey)
        where = _rank_na_last(na_last, any(missing(k) for k in range(n)))
        good = [k for k in range(n) if not missing(k)]
        bad = [k for k in range(n) if missing(k)]
        keys = {k: key(data[k]) for k in good}
        good.sort(key=lambda k: keys[k])
        offset = len(bad) if where == "first" else 0
        out = [None] * n
        i = 0
        while i < len(good):
            j = i
            while j + 1 < len(good) and keys[good[j + 1]] == keys[good[i]]:
                j += 1
            lo, hi = offset + i + 1, offset + j + 1
            group = good[i:j + 1]
            for t, k in enumerate(group):
                if method == "average":
                    out[k] = (lo + hi) / 2.0
                elif method == "first":
                    out[k] = lo + t
                elif method == "last":
                    out[k] = hi - t
                elif method == "max":
                    out[k] = hi
                else:
                    out[k] = lo
            i = j + 1
        if where in ("first", "last"):
            start = 0 if where == "first" else len(good)
            for t, k in enumerate(bad):
                out[k] = float(start + t + 1) if rtype == "double" else start + t + 1
        if where == "drop":
            keep = sorted(keys)
            return _with(rtype, [out[k] for k in keep], [nm.data[k] for k in keep] if nm is not None else None)
        return _with(rtype, out, list(nm.data) if nm is not None else None)


ENTRIES = {"which": which, "which.max": which_max, "which.min": which_min, "range": range_, "cumsum": cumsum,
           "cumprod": cumprod, "cummax": cummax, "cummin": cummin, "diff": diff, "unique": unique,
           "duplicated": duplicated, "any": any_, "all": all_, "%in%": in_, "match": match,
           "sort": sort, "order": order, "rank": rank}
