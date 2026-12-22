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
from .eval import NotSupported, RError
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
    """which(m, arr.ind = TRUE) for a matrix (R 4.5.3): a two-column integer matrix of the TRUE elements' rows and
    columns, in x's order, its columns named row and col and its rows by the matrix's row names; no names with
    useNames = FALSE."""
    from .values import RList
    if len(dim.data) != 2:
        raise NotSupported("which(arr.ind = TRUE) of an array with %d dimensions" % len(dim.data))
    nr = dim.data[0]
    count = sum(1 for e in x.data if e)
    dn = x.attrs.get("dimnames")
    if dn is not None and dn.attrs and "names" in dn.attrs:
        raise NotSupported("which(arr.ind = TRUE) of a matrix with named dimnames")
    rn = dn.data[0] if dn is not None and dn.data[0] is not NULL else None
    # (the result, the hits' positions, and the two columns built before they are joined)
    with mem.reserve(2 * count, "integer", (count, "integer"), (2 * count, "integer"),
                     *([(count + 2, "character")] if use_names else [])):
        hits = [k for k, e in enumerate(x.data) if e]
        out = RVector("integer", [k % nr + 1 for k in hits] + [k // nr + 1 for k in hits],
                      {"dim": RVector("integer", [count, 2])})
        if use_names:
            # (no rows, no row names: which(matrix(FALSE, dimnames = list("a", NULL)), arr.ind = TRUE), R 4.5.3)
            rows = RVector("character", [rn.data[k % nr] for k in hits]) if rn is not None and count else NULL
            out.attrs["dimnames"] = RList([rows, RVector("character", ["row", "col"])])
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


def _range_recursive(call, args):
    """range()'s recursive = (#16688, #18758; R 4.5.3, black box). range.default hands its values to
    c(..., recursive = TRUE), so a caller's recursive = repeats that formal: "repeated formal argument
    'recursive'" in .rangeNum, whatever its value. A recursive = NULL is dropped first unless it is the first of
    the arguments other than na.rm and finite (use.names counts): range(3:4, recursive = NULL) is 3 4,
    range(na.rm = TRUE, recursive = NULL, 3:4) the error. The method is that first argument's, recursive's own
    value included: a factor first keeps Summary.factor's or Summary.ordered's error (factor_summaries); a Date, a
    difftime, a data frame or any other classed value first is refused (R's text or frames differ). The arguments, NULL recursive = dropped."""
    from .factors import is_factor
    if not any(name == "recursive" for name, _ in args):
        return args
    head = [v for name, v in args if name not in ("na.rm", "finite")]
    rec = [v for name, v in args if name == "recursive"]
    if head and has_class(head[0], "ordered") and any(is_factor(v) for v in rec):
        # (an ordered factor's recursive = another factor: Summary.ordered passes the check and range.default
        # meets the repeated argument, with Summary.ordered -> do.call frames Rill doesn't write: refused)
        raise NotSupported("range() of an ordered factor with a factor as recursive =")
    if head and is_factor(head[0]):
        # (a factor first is Summary.factor's or Summary.ordered's, recursive = included as given, NULL too:
        # Summary.factor(1L, recursive = NULL, na.rm = FALSE); an ordered factor's is the "same level sets"
        # error; factor_summaries writes both)
        return args
    out, k = [], 0
    for name, v in args:
        if name in ("na.rm", "finite"):
            out.append((name, v))
            continue
        if name == "recursive" and v is NULL and k > 0:
            continue
        out.append((name, v))
        k += 1
    if not any(name == "recursive" for name, _ in out):
        return out
    firsts = [v for name, v in out if name not in ("na.rm", "finite")]
    first = firsts[0]
    if isinstance(first, (RVector, RList)) and first.attrs and "class" in first.attrs:
        raise NotSupported("range() with recursive = and a classed value first")
    from .parse import parse
    err = RError("repeated formal argument 'recursive'", parse("c(..., recursive = TRUE)")[0])
    err.frames = ["range", ".rangeNum"]
    raise err


def range_(sess, call, args):
    """range(..., na.rm, finite): the arguments combined as c() combines them (range(9, 10, "5") is "10" "9"),
    then min and max of that; finite = TRUE drops NA, NaN and the infinities from numbers, and is na.rm for
    strings (R 4.5.3)."""
    from .base import combine
    from .summary import factor_summaries, max_, min_
    from .factors import is_factor
    from .summary import frame_summaries
    # (a data frame first: Summary.data.frame's values, then range.default as for any vector; #3149)
    args = frame_summaries(call, args, "range", ("na.rm", "finite"))
    # (after the frame: R 4.5.3's range(df, recursive = NULL) is an error, and refused there)
    args = _range_recursive(call, args)

    def classed(v):
        return has_class(v, "Date") or has_class(v, "difftime") or is_factor(v)
    data = [v for name, v in args if name not in ("na.rm", "finite")]
    values = [v for name, v in args if name not in ("na.rm", "finite", "use.names")]
    if not any(is_factor(v) for _, v in args):
        if any(name == "use.names" for name, _ in args) and not values and not (data and classed(data[0])):
            # (use.names alone is no value: R 4.5.3 ranges nothing, with two warnings)
            raise NotSupported("range() with nothing to compare")
        if any(name == "use.names" for name, _ in args) and values and not (classed(data[0]) or classed(values[0])):
            # (range.default, a plain value first, hands its values to c(), whose use.names is no value: R 4.5.3,
            # range(1, 5, use.names = FALSE) is 1 5. Where taking it out would put a Date first, which changes the
            # method, or a Date's method sees it, it stays a value)
            if sum(name == "use.names" for name, _ in args) > 1:
                raise NotSupported("range() with use.names = given twice")
            args = [(name, v) for name, v in args if name != "use.names"]
            data = values
        elif any(name == "use.names" for name, _ in args) and data and (has_class(data[0], "Date") or
                                                                        has_class(data[0], "difftime")):
            # (range.Date's values, use.names among them, R 4.5.3: range(as.Date(4), use.names = NA) is NA NA)
            args = [(None if name == "use.names" else name, v) for name, v in args]
        if data and has_class(data[0], "difftime") and any(has_class(v, "Date") for v in data):
            # (Summary.difftime rejects Dates among the differences, R 4.5.3; refused rather than ranged as days)
            raise NotSupported("range() of time differences and Dates together")
    if any(_is_factor_value(v) for _, v in args):
        f = factor_summaries(sess, call, args, "range", ("finite", "na.rm"))
        if f is not None:
            return f
    if any(has_class(v, "Date") for name, v in args if name not in ("na.rm", "finite")):
        from . import dates
        if [name for name, _ in args if name != "na.rm"][:1] == ["finite"]:
            # (finite = written before the Dates: their NAs are dropped when finite or na.rm is TRUE and infinite
            # days kept, R 4.5.3: range(finite = TRUE, as.Date(c(0, NA, Inf))) is 0 and Inf)
            fin, nr = _arg(args, "finite"), _arg(args, "na.rm")

            def flag(v):
                return isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None
            rest = [(name, v) for name, v in args if name not in ("na.rm", "finite")]
            if has_class(rest[0][1], "Date") and flag(fin) and (nr is None or flag(nr)) and any(
                    e is not None and e == e for _, v in rest if isinstance(v, RVector) for e in v.data):
                drop = fin.data[0] or (nr is not None and nr.data[0])
                return dates.range_(sess, call, rest + [("na.rm", RVector("logical", [bool(drop)]))])
        return dates.range_(sess, call, args)
    finite = _flag(_arg(args, "finite"), "finite", call)
    na_arg = _arg(args, "na.rm")
    plain = na_arg is None or isinstance(na_arg, RVector) and na_arg.type == "logical" and len(na_arg.data) == 1 \
        and na_arg.data[0] is not None
    na_rm = _flag(na_arg, "na.rm", call) if plain else None
    vals = [(None, v) for name, v in args if name not in ("na.rm", "finite")]
    x = combine(sess, call, vals) if vals else NULL
    if x is NULL:
        x = RVector("logical", [])
    if not isinstance(x, RVector):
        raise NotSupported("range() of this kind of value")
    if na_rm is None:
        # (any other na.rm: numbers go to .rangeNum's if (na.rm), whose condition is if's, R 4.5.3: list() and
        # logical(0) are "argument is of length zero", list(TRUE, FALSE) "the condition has length > 1", list(TRUE)
        # not interpretable, 1 and "T" are TRUE; #3149. Logicals and strings go elsewhere: still refused)
        if finite or x.type not in ("integer", "double") or x.attrs and set(x.attrs) - {"names"}:
            raise NotSupported("na.rm = other than TRUE or FALSE")
        from .eval import _condition
        from .parse import parse
        try:
            na_rm = _condition(na_arg, parse("if (na.rm) x <- x[!is.na(x)]")[0])
        except RError as err:
            err.frames = ["range", ".rangeNum"]
            raise
    n = len(x.data)
    # (the combined vector, and the finite copy, held while min and max run)
    with mem.reserve(n, x.type, *([(n, x.type)] if finite else [])):
        if finite and x.type in ("logical", "integer", "double"):
            x = RVector(x.type, [e for e in x.data if not _is_na(e) and not (isinstance(e, float) and math.isinf(e))])
        elif finite:
            na_rm = True
        rest = [("na.rm", RVector("logical", [na_rm]))]
        before = len(sess.warnings)
        lo = min_(sess, call, [(None, x)] + rest)
        hi = max_(sess, call, [(None, x)] + rest)
        if len(sess.warnings) > before:
            # (R warns twice, from min and max: several warnings in one statement are refused for now)
            del sess.warnings[before:]
            raise NotSupported("range() with nothing to compare")
        t = lo.type if ORDER.index(lo.type) >= ORDER.index(hi.type) else hi.type
        with mem.reserve(2, t):
            return RVector(t, [lo.data[0], hi.data[0]])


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
        # (Math.Date's and Math.difftime's errors, the argument as written, whatever its name: R 4.5.3,
        # cumsum(z = as.Date(0)) is 'cumsum not defined for "Date" objects' in Math.Date(z = as.Date(0)); #16668)
        from .values import Lang, sym
        if has_class(x, "Date"):
            err = RError('%s not defined for "Date" objects' % op, Lang(sym("Math.Date"), call.args))
            err.frames = ["Math.Date"]
        else:
            err = RError("'%s' not defined for \"difftime\" objects" % op, Lang(sym("Math.difftime"), call.args))
            err.frames = ["Math.difftime"]
        raise err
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
                # (a sum starts from +0, so cumsum(-0) is 0; a product from its first factor)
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


def _int_arg(v, what, call):
    """diff's lag or differences: one number, truncated (1.5 is 1, TRUE is 1, Inf is no element left), at least
    1 (R 4.5.3)."""
    if isinstance(v, RVector) and v.type == "character":
        raise NotSupported("diff() with a character %s" % what)
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1:
        e = v.data[0]
        if e is None or e != e:
            raise NotSupported("diff() with an NA %s" % what)
        if e >= 1:
            return math.inf if math.isinf(e) else int(e)
    from .values import Lang, sym, written_args
    e = RError("'lag' and 'differences' must be integers >= 1", Lang(sym("diff.default"), written_args(call)))
    e.frames = ["diff", "diff.default"]
    raise e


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
    if x is NULL:
        return NULL
    x = _vec(x, "diff")
    factor = bool(x.attrs) and "class" in x.attrs and "factor" in x.attrs["class"].data
    # (other arguments go to diff's ..., which ignores them, R 4.5.3)
    lag_v, times_v = _arg(args, "lag"), _arg(args, "differences")
    lag = 1 if lag_v is None else _int_arg(lag_v, "lag", call)
    times = 1 if times_v is None else _int_arg(times_v, "differences", call)
    dim = x.attrs.get("dim") if x.attrs else None
    nm = _names(x)
    n = len(x.data)
    # (nothing left when lag * differences, untruncated, reaches the length or the rows: x[0], of x's own type, its
    # names kept empty; R 4.5.3, diff(1:3, lag = 1.5, differences = 2) is integer(0), diff(matrix("x")) character(0))
    reach = (1.0 if lag_v is None else float(lag_v.data[0])) * (1.0 if times_v is None else float(times_v.data[0]))
    if reach >= (dim.data[0] if dim is not None else n):
        if factor and x.type != "integer" and n:
            # (R's x[0] of a factor stored as doubles, as arithmetic like / leaves it: an error, R 4.5.3; an empty
            # one is R's plain empty vector, its diff of length 0)
            from .values import Lang, sym
            err = RError('adding class "factor" to an invalid object', Lang(sym("<-"), [
                (None, Lang(sym("class"), [(None, sym("y"))])),
                (None, Lang(sym("oldClass"), [(None, sym("x"))]))]))
            err.frames = ["diff", "diff.default", "[", "[.factor"]
            raise err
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
            sess.warn("NAs produced by integer overflow", _DIFF_CALL())
        return _with(rtype, data, list(nm.data[lag * times:]) if nm is not None else None)


def _DIFF_CALL(matrix=False):
    """The call R's overflow warning names, as R 4.5.3 prints it for diff (a matrix's rows by the second)."""
    from .parse import parse
    if matrix:
        return parse("r[i1, , drop = FALSE] - r[-nrow(r):-(nrow(r) - lag + 1L), , drop = FALSE]")[0]
    return parse("r[i1] - r[-length(r):-(length(r) - lag + 1L)]")[0]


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
            sess.warn("NAs produced by integer overflow", _DIFF_CALL(matrix=True))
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
    labels = [v for v in vs if is_factor(v) or has_class(v, "Date")]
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
    from .summary import factor_summary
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
        if v.type in ("double", "character"):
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


# (a sort of this many numbers runs on the runtime's argsort, kernels.py, which reserves its own scratch)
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
        # (complex numbers without names by R's Shellsort; with names R sorts by order(), which is stable)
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
    from .values import Lang, sym
    # (only the bare choices vector: with names, even empty ones, or a dim it isn't, and R 4.5.3 rejects it for its
    # length)
    if v is None or v is NULL or (isinstance(v, RVector) and v.type == "character" and tuple(v.data) == choices
                                  and not v.attrs):
        return choices[0]
    where = Lang(sym("match.arg"), [(None, sym(formal))])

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
    from .parse import parse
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
        e = RError("invalid 'y' type in 'x || y'", parse("NAkeep || na.last")[0])
        e.frames = ["rank"]
        raise e
    return "last" if v.data[0] != 0 else "first"


def rank(sess, call, args):
    """rank(x, na.last, ties.method) as R 4.5.3 gives it: ties shared as ties.method says ("average" a double
    result, the others integer), NA and NaN ranked after (or before) the rest in their order, or dropped, or
    kept as NA; strings in R's collation; names kept."""
    from .factors import is_factor
    from .values import Lang, sym
    x = _arg(args, "x")
    na_last = _arg(args, "na.last")
    _rank_na_last_length(na_last, call)
    method = _match_arg(sess, _arg(args, "ties.method"), _TIES, "ties.method", "rank")
    rtype = "double" if method == "average" else "integer"
    if x is NULL:
        if method == "random":
            # (R breaks ties with order(x, runif(...)), which meets NULL first: no random numbers drawn, R 4.5.3)
            from .parse import parse
            e = RError("argument 1 is not a vector", parse("order(x, stats::runif(sum(!nas)))")[0])
            e.frames = ["rank", "sort.list", "order"]
            raise e
        if method in ("first", "last"):
            # (R sorts NULL with sort.list for these two: its error, decreasing for "last", R 4.5.3)
            where = [(None, sym("x"))] + ([("decreasing", RVector("logical", [True]))] if method == "last" else [])
            e = RError("'x' must be atomic for 'sort.list', method \"shell\" and \"quick\"\n"
                       "Have you called 'sort' on a list?", Lang(sym("sort.list"), where))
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
