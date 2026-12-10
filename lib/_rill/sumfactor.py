"""Summary.factor's and Summary.ordered's errors from sum, prod, min, max and range, their calls written as R 4.5.3
writes them, Summary.ordered's extremes, Math.factor's error, and Summary.Date's and Summary.difftime's errors
(summary.factor_summaries, summary.factor_summary, summary.class_summaries and vecops._cumulative import this at
the first factor, Date or difftime, so Rill's start doesn't carry it)."""

from . import mem
from .eval import NotSupported, RError
from .summary import _is_factor, _na_rm
from .values import NULL, RVector

def _shown(n):
    """How many of a vector's elements its deparse can show on an error's one line: R prints only the call's first
    line, and each element takes at least three characters ("1, "), so the rest are never built."""
    from .fmt import DEPARSE_CUTOFF
    return min(n, DEPARSE_CUTOFF // 3 + 2)


def _tags(names, n):
    """The first n elements' tags in c(...) or list(...): each one's name, none where it is empty (R 4.5.3:
    c(a = 1L, 4L))."""
    if names is None:
        return [None] * n
    if any(e is None for e in names[:n]):
        raise NotSupported("an NA name in an error's call")
    return [e or None for e in names[:n]]


def _int_header(data, names=None):
    """Integer data as R deparses it in a call: 1L, 2:1, c(1L, NA), integer(0), c(n = 1L), c(a = 1L, 4L); a run
    of consecutive integers is a range even with names (R 4.5.3: c(a = 1L, b = 2L, c = 3L) is 1:3)."""
    from .values import Lang, sym
    n = len(data)
    if n == 0:
        return Lang(sym("integer"), [(None, RVector("double", [0.0]))])
    if n > 1 and None not in data and abs(data[1] - data[0]) == 1 and all(data[i + 1] - data[i] == data[1] - data[0] for i in range(n - 1)):
        return Lang(sym(":"), [(None, RVector("double", [float(data[0])])), (None, RVector("double", [float(data[-1])]))])
    if n == 1 and names is None:
        return RVector("integer", [data[0]])
    every_na = all(e is None for e in data)
    tags = _tags(names, _shown(n))
    return Lang(sym("c"), [(tags[i], RVector("integer", [e]) if (e is not None or every_na) else RVector("logical", [None]))
                           for i, e in enumerate(data[i] for i in range(_shown(n)))])


_EMPTY_CALL = {"logical": "logical", "double": "numeric", "character": "character", "complex": "complex"}


def _header_value(v):
    """An argument's value as R deparses it in Summary.factor's call, or a refusal where Rill can't write it: names
    as tags, a list as list(...) (R, run as a black box: c(a = 0, 5), c(0+1i, NA), list(a = 1, 2:3))."""
    from .values import Lang, RList, sym
    from .factors import is_factor
    if v is NULL:
        return v
    if isinstance(v, RList) and (not v.attrs or set(v.attrs) == {"names"}):
        n = _shown(len(v.data))
        tags = _tags(list(v.attrs["names"].data) if v.attrs else None, n)
        return Lang(sym("list"), [(tags[i], _header_value(v.data[i])) for i in range(n)])
    if not isinstance(v, RVector) or is_factor(v) or (v.attrs and set(v.attrs) != {"names"}):
        raise NotSupported("this value in an error's call")
    names = list(v.attrs["names"].data) if v.attrs else None
    if v.type == "integer":
        return _int_header(v.data, names)
    if not v.data:
        return Lang(sym(_EMPTY_CALL[v.type]), [(None, RVector("double", [0.0]))])
    if len(v.data) == 1 and names is None:
        return v
    every_na = all(e is None for e in v.data)
    n = _shown(len(v.data))
    tags = _tags(names, n)
    return Lang(sym("c"), [(tags[i], RVector(v.type if (e is not None or every_na) else "logical", [e]))
                           for i, e in enumerate(v.data[i] for i in range(n))])


def _codes_header(f, names):
    """A factor's codes as R deparses them in the method's call: integers, or the doubles arithmetic left in a
    malformed factor (R 4.5.3: Summary.factor(c(1, 0.5), na.rm = FALSE))."""
    if f.type == "integer":
        return _int_header(f.data, list(names.data) if names is not None else None)
    attrs = {"names": names} if names is not None else None
    return _header_value(RVector(f.type, f.data, attrs))


def factor_dispatch(call, args, fn, others=("na.rm",)):
    """R's summaries dispatch on their first argument's class: a factor's sum, prod, min, max or range is
    Summary.factor's error (an ordered factor's sum or prod Summary.ordered's), its call the arguments' values
    with the factor as its codes, then na.rm (R 4.5.3: Summary.factor(c(1L, 3L), na.rm = FALSE))."""
    from .factors import is_factor
    dots = [(name, v) for name, v in args if name not in others]
    if not dots or not is_factor(dots[0][1]):
        return
    f = dots[0][1]
    # (the error's call, each argument's shown start of its values, reserved before it is built, as
    # factor_summary's: R 4.5.3 writes the whole vector, of which the one line shows the start)
    with mem.reserve(0, "list", extra_bytes=len(args) * _shown(max(len(v.data) if isinstance(v, RVector) else 1
                                                                   for _, v in args)) * CALL_CODE_BYTES):
        _factor_error(args, fn, others, dots, f)


def _factor_error(args, fn, others, dots, f):
    from .values import Lang, sym
    first = [name for name, _ in args if name != "na.rm"]
    if fn == "range" and first and first[0] == "finite":
        # (range dispatches on the first argument of its `...`, finite = included: written first, range.default's
        # .rangeNum takes min() of the factor, na.rm TRUE when finite is, R 4.5.3: range(finite = TRUE,
        # factor("a")) is 'min' in Summary.factor(1L, na.rm = TRUE))
        if len(dots) != 1 or "ordered" in f.attrs["class"].data:
            raise NotSupported("range() of a factor after its other arguments")
        given = dict((name, v) for name, v in args if name in others)
        fin = given["finite"]
        if not (isinstance(fin, RVector) and fin.type == "logical" and len(fin.data) == 1 and fin.data[0] is not None):
            raise NotSupported("range() of a factor after this finite =")
        names = f.attrs.get("names")
        na_rm = RVector("logical", [True]) if fin.data[0] else (
            _header_value(given["na.rm"]) if "na.rm" in given else RVector("logical", [False]))
        head = [(None, _codes_header(f, names)), ("na.rm", na_rm)]
        err = RError("\u2018min\u2019 not meaningful for factors", Lang(sym("Summary.factor"), head))
        err.frames = ["range", ".rangeNum", "Summary.factor"]
        raise err
    ordered = "ordered" in f.attrs["class"].data
    if ordered and fn not in ("sum", "prod"):
        raise NotSupported("%s() of an ordered factor" % fn)
    names = f.attrs.get("names")
    head = [(dots[0][0], _codes_header(f, names))]
    head += [(name, _header_value(v)) for name, v in dots[1:]]
    given = dict((name, v) for name, v in args if name in others)
    for name in others:
        if name == "na.rm":
            head.append(("na.rm", _header_value(given["na.rm"]) if "na.rm" in given else RVector("logical", [False])))
        elif name in given:
            head.append((name, _header_value(given[name])))
    method = "Summary.ordered" if ordered else "Summary.factor"
    msg = ("'%s' not defined for ordered factors" if ordered else "\u2018%s\u2019 not meaningful for factors") % fn
    err = RError(msg, Lang(sym(method), head))
    err.frames = [method]
    raise err


# the Summary group functions Summary.Date and Summary.difftime don't define, and each one's error (R, run as a black
# box: sum of a Date is 'sum not defined for "Date" objects', prod of a difftime
# "'prod' not defined for \"difftime\" objects")
_UNDEFINED = {"Date": (("sum", "prod", "any", "all"), '%s not defined for "Date" objects'),
              "difftime": (("prod", "any", "all"), '\'%s\' not defined for "difftime" objects')}


def class_dispatch(call, args, fn):
    """Summary.Date's or Summary.difftime's error when the first of the arguments (not na.rm) is a Date or a
    difftime and its method doesn't define fn; its call the arguments' values as R writes them, without their
    attributes but names (a factor as its codes), then na.rm (R, run as a black box: Summary.Date(0, 1:2, na.rm =
    FALSE) from sum(as.Date(0), array(1:2, 2L)))."""
    from .factors import is_factor
    from .values import Lang, has_class, sym
    dots = [(name, v) for name, v in args if name != "na.rm"]
    given = [v for name, v in args if name == "na.rm"]
    # (with no other argument, na.rm is the one dispatched on: R 4.5.3's sum(na.rm = as.Date(1)) is this error, in
    # Summary.Date(na.rm = 1))
    cls = "Date" if has_class(dots[0][1] if dots else given[-1], "Date") else "difftime"
    fns, message = _UNDEFINED[cls]
    if fn not in fns:
        return

    def header(v):
        if not isinstance(v, RVector) or not v.attrs:
            return _header_value(v)
        names = v.attrs.get("names")
        if is_factor(v):
            return _codes_header(v, names)
        return _header_value(RVector(v.type, v.data, {"names": names} if names is not None else None))

    # (reserved before the call is built, as factor_dispatch's)
    with mem.reserve(0, "list", extra_bytes=len(args) * _shown(max(len(v.data) if isinstance(v, RVector) else 1
                                                                   for _, v in args)) * CALL_CODE_BYTES):
        head = [(name, header(v)) for name, v in dots]
        head.append(("na.rm", header(given[-1]) if given else RVector("logical", [False])))
        err = RError(message % fn, Lang(sym("Summary." + cls), head))
        err.frames = ["Summary." + cls]
        raise err


# a factor's codes in an error's call: R writes the whole vector, of which the error's one line shows the start, so
# a long one is built only this far (at least a character a code, more than the line holds)
_CALL_CODES = 100
# (each code in the call: its vector of one, an object, a list and an integer, and its slot in the call's arguments;
# measured under CPython's tracemalloc at about 130 bytes, pinned in test/rill.test.ts)
CALL_CODE_BYTES = 256


def _well_formed(v):
    """A factor whose codes are integers among its levels' positions (or NA)."""
    levels = v.attrs.get("levels")
    k = len(levels.data) if isinstance(levels, RVector) else -1
    return v.type == "integer" and all(c is None or 1 <= c <= k for c in v.data)


def _codes_dput(codes):
    """A factor's codes as dput writes them in R's error call: 5L, 1:3, c(2L, NA) or integer(0) (only the start
    of a long one: see _CALL_CODES)."""
    from .values import Lang, sym
    n = len(codes)
    if not n:
        return Lang(sym("integer"), [(None, RVector("double", [0.0]))])
    if n == 1:
        return RVector("integer", [codes[0]])
    step = codes[1] - codes[0] if codes[0] is not None and codes[1] is not None else 0
    if step in (1, -1) and all(codes[i] is not None and codes[i + 1] is not None and codes[i + 1] - codes[i] == step
                               for i in range(n - 1)):
        return Lang(sym(":"), [(None, RVector("double", [float(codes[0])])),
                               (None, RVector("double", [float(codes[-1])]))])
    return Lang(sym("c"), [(None, RVector("integer", [e]) if e is not None else RVector("logical", [None]))
                           for e in codes[:_CALL_CODES]])


def _summary_call(method, vals, na_rm):
    """Summary.factor(...)'s call as R writes it: each argument as its tag and value, a factor as its codes, then
    na.rm (a few hundred bytes: a long factor's codes only as far as the error's line shows)."""
    from .values import Lang, sym
    args = []
    with mem.reserve(0, "list", extra_bytes=len(vals) * _CALL_CODES * CALL_CODE_BYTES):
        for n, v in vals:
            if v is NULL:
                args.append((n, NULL))
            elif _is_factor(v):
                args.append((n, _codes_dput(v.data)))
            elif isinstance(v, RVector) and (not v.attrs or set(v.attrs) == {"names"}) and len(v.data) <= _CALL_CODES:
                args.append((n, RVector(v.type, v.data)))
            else:
                raise NotSupported("Summary.factor's error with an argument of this kind")
        return Lang(sym(method), args + [("na.rm", RVector("logical", [na_rm]))])


def summary(sess, call, args, name, vals):
    """R's Summary.factor and Summary.ordered, the first of vals (the arguments but na.rm, NULL among them) a factor,
    as R dispatches: an error for a factor ("'sum' not meaningful for factors"), and for an ordered one but from
    max, min and range, which give the level at the extreme code as an ordered factor, NA where a code is NA and
    na.rm isn't TRUE, every argument an ordered factor of the same levels."""
    for _, v in vals:
        if _is_factor(v) and not _well_formed(v):
            # (codes that aren't the levels' positions, as arithmetic on a factor leaves them: R's methods compute
            # on whatever they hold; refused, never a level picked from them)
            raise NotSupported("%s() of a factor whose codes aren't its levels' positions" % name)
    na_rm = _na_rm(args, call)
    x = vals[0][1]
    ordered = "ordered" in x.attrs["class"].data
    method = "Summary.ordered" if ordered else "Summary.factor"
    if not ordered:
        raise RError("\u2018%s\u2019 not meaningful for factors" % name, _summary_call(method, vals, na_rm))
    if name not in ("max", "min", "range"):
        raise RError("'%s' not defined for ordered factors" % name, _summary_call(method, vals, na_rm))
    levels = x.attrs["levels"].data
    for _, v in vals[1:]:
        if not (_is_factor(v) and "ordered" in v.attrs["class"].data and v.attrs["levels"].data == levels):
            raise RError("'%s' is only meaningful for ordered factors if all arguments have the same level sets"
                         % name, _summary_call(method, vals, na_rm))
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
    # (the result shares x's levels and class)
    with mem.reserve(2, "integer"):
        out = {"min": [lo], "max": [hi], "range": [lo, hi]}[name]
        return RVector("integer", out, {"levels": x.attrs["levels"], "class": x.attrs["class"]})


def math_error(op, call):
    """R's Math.factor: an error whose call is the argument as written ("'cumsum' not meaningful for factors"),
    raised from Math.factor's frame, R 4.5.3."""
    from .values import Lang, sym
    err = RError("\u2018%s\u2019 not meaningful for factors" % op, Lang(sym("Math.factor"), call.args))
    err.frames = ["Math.factor"]
    return err
