"""Summary.factor's and Summary.ordered's errors from sum, prod, min, max and range, their calls written as R 4.5.3
writes them (summary.factor_summaries imports this at the first factor, so Rill's start doesn't carry it)."""

from . import mem
from .eval import NotSupported, RError
from .summary import CALL_CODE_BYTES
from .values import NULL, RVector

def _shown(n):
    """How many of a vector's elements its deparse can show on an error's one line: R prints only the call's first
    line, and each element takes at least three characters ("1, "), so the rest are never built."""
    from .fmt import DEPARSE_CUTOFF
    return min(n, DEPARSE_CUTOFF // 3 + 2)


def _int_header(data, names=None):
    """Integer data as R deparses it in a call: 1L, 2:1, c(1L, NA), integer(0), c(n = 1L)."""
    from .values import Lang, sym
    n = len(data)
    if names is not None:
        if any(e is None for e in data):
            raise NotSupported("this factor in an error's call")
        return Lang(sym("c"), [(names[i], RVector("integer", [data[i]])) for i in range(_shown(n))])
    if n == 0:
        return Lang(sym("integer"), [(None, RVector("double", [0.0]))])
    if n == 1:
        return RVector("integer", [data[0]])
    if None not in data and abs(data[1] - data[0]) == 1 and all(data[i + 1] - data[i] == data[1] - data[0] for i in range(n - 1)):
        return Lang(sym(":"), [(None, RVector("double", [float(data[0])])), (None, RVector("double", [float(data[-1])]))])
    every_na = all(e is None for e in data)
    return Lang(sym("c"), [(None, RVector("integer", [e]) if (e is not None or every_na) else RVector("logical", [None]))
                           for e in (data[i] for i in range(_shown(n)))])


_EMPTY_CALL = {"logical": "logical", "double": "numeric", "character": "character"}


def _header_value(v):
    """An argument's value as R deparses it in Summary.factor's call, or a refusal where Rill can't write it."""
    from .values import Lang, sym
    from .factors import is_factor
    if v is NULL:
        return v
    if not isinstance(v, RVector) or is_factor(v) or (v.attrs and set(v.attrs) != {"names"}):
        raise NotSupported("this value in an error's call")
    names = list(v.attrs["names"].data) if v.attrs else None
    if v.type == "integer":
        return _int_header(v.data, names)
    if names is not None or v.type == "complex":
        raise NotSupported("this value in an error's call")
    if len(v.data) == 1:
        return v
    if not v.data:
        return Lang(sym(_EMPTY_CALL[v.type]), [(None, RVector("double", [0.0]))])
    every_na = all(e is None for e in v.data)
    return Lang(sym("c"), [(None, RVector(v.type if (e is not None or every_na) else "logical", [e]))
                           for e in (v.data[i] for i in range(_shown(len(v.data))))])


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
