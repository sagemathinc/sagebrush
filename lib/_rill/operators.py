"""How a call of an operator, xor(), any(), all(), abs() or sign() reaches the part that computes it (parts/arithmetic/,
parts/rounding/).  Nothing here computes a number.  base.py imports this module at the first operator called.

- Two numbers or texts without attributes go straight to their operation.  Dates and factors go to Rill's own functions
  for them; `/`, `^`, `%%` and `%/%` of complex numbers, data frames, time differences and series to rounding.  All others
  go to arithmetic's vector_ops.py.
- The storage beside the result (vector_ops.py and edges.py reserve the result itself) is reserved before anything is
  built, and a packed operand's result is packed (elementwise.py).
"""
from .adapt import _RUNNING, has_class, view
from .elementwise import whole
from .eval import NotSupported, RError
from .parts.arithmetic import vector_ops
from .values import NULL, Lang, RList, RVector, sym

REAL = {"logical", "integer", "double"}
ROUNDING = {"%%", "%/%"}


def number_kind(op):
    def kind(values):
        types = {getattr(v, "type", None) for v in values}
        return "complex" if "complex" in types else "double" if "double" in types or op in "/^" else "integer"
    return kind


def _logical(values):
    return "logical"


def _classed(args):
    return [v for _, v in args if v is not NULL and (getattr(v, "attrs", None) or {}).get("class") is not None]


def _arithmetic(op):
    rounding = op in ROUNDING
    f = None if rounding else vector_ops.arithmetic(op)
    pair = None if rounding else vector_ops.one_pair(op)
    kind = number_kind(op)

    def by_rounding(sess, call, args):
        from .parts.rounding.joined import OPERATORS
        return OPERATORS[op](sess, call, args)

    def run(sess, call, args):
        if len(args) == 2:
            a, b = args[0][1], args[1][1]
            if type(a) is RVector and type(b) is RVector and not a.attrs and not b.attrs and a.type in REAL and b.type in REAL:
                if rounding:
                    return by_rounding(sess, call, args)
                if len(a.data) == 1 == len(b.data):
                    result = pair(a, b)
                    if result is not None:
                        return result
                return whole(f, kind, sess, call, args)
        classed = _classed(args)
        if classed:
            if any(has_class(v, "Date") for v in classed):
                from .dates import arithmetic
                return arithmetic(sess, call, args)
            if any(has_class(v, "factor") for v in classed):
                if not all(isinstance(v, (RVector, RList)) for _, v in args):
                    raise NotSupported("the operator %s for a factor and this kind of value" % op)
                from .base import _factor_ops
                return _factor_ops(sess, call, op, [v for _, v in args])
        if rounding or op in "/^" and len(args) == 2 and (
                any(getattr(v, "type", None) == "complex" for _, v in args)
                or any(has_class(v, name) for v in classed for name in ("data.frame", "difftime", "ts"))):
            return by_rounding(sess, call, args)
        return whole(f, kind, sess, call, args)
    return run


def _comparison(op):
    f = vector_ops.comparison(op)
    same = vector_ops.COMPARISON[op]
    ordered = op not in ("==", "!=")

    def run(sess, call, args):
        if len(args) == 2:
            a, b = args[0][1], args[1][1]
            if (type(a) is RVector and type(b) is RVector and not a.attrs and not b.attrs and len(a.data) == 1 == len(b.data)
                    and (a.type in REAL and b.type in REAL or a.type == "character" == b.type)):
                x, y = a.data[0], b.data[0]
                if x is not None and y is not None and x == x and y == y:           # [34]
                    if ordered and a.type == "character":                           # [35]
                        from .collate import compare
                        return RVector("logical", [same(compare(x, y), 0)])
                    return RVector("logical", [same(x, y)])
        classed = _classed(args)
        if classed and any(has_class(v, "Date") for v in classed):
            from .dates import comparison
            return comparison(sess, call, args)
        # (numbers beside texts are compared as as.character() writes them, which adapt.py asks of the running call)
        _RUNNING.append((view(sess), call))
        try:
            return whole(f, _logical, sess, call, args, ordered)
        finally:
            _RUNNING.pop()
    return run


def quantifier(name, kind=_logical):
    """any() or all(), with the error Rill's functions on factors raise for one"""
    f = vector_ops.quantifier(name, name == "any")

    def run(sess, call, args):
        if any(has_class(v, "factor") for _, v in args):
            from .summary import factor_summaries
            result = factor_summaries(sess, call, args, name)
            if result is not None:
                return result
        return whole(f, kind, sess, call, args)
    return run


def under(f, kind=_logical):
    def run(sess, call, args):
        return whole(f, kind, sess, call, args)
    return run


def absolute(sess, call, args):
    """abs() of a time difference is that of its numbers, with its class and unit as for any other attribute [50]"""
    x = args[0][1] if len(args) == 1 else None
    if type(x) is RVector and not x.attrs and x.type in ("double", "integer") and len(x.data) == 1 and x.data[0] is not None:
        return RVector(x.type, [abs(x.data[0])])
    if has_class(x, "factor"):
        raise RError("\u2018abs\u2019 not meaningful for factors", Lang(sym("Math.factor"), call.args))
    held = (getattr(x, "attrs", None) or {}).get("class")
    if isinstance(x, RVector) and held is not None and held is not NULL and list(held.data) == ["difftime"]:
        bare = RVector(x.type, x.data, {k: v for k, v in x.attrs.items() if k != "class"})
        out = whole(vector_ops.r_abs, number_kind("abs"), sess, call, [(args[0][0], bare)])
        return RVector(out.type, out.data, x.attrs)
    return whole(vector_ops.r_abs, number_kind("abs"), sess, call, args)


OPERATORS = {
    "+": _arithmetic("+"), "-": _arithmetic("-"), "*": _arithmetic("*"), "/": _arithmetic("/"), "^": _arithmetic("^"),
    "%%": _arithmetic("%%"), "%/%": _arithmetic("%/%"),
    "==": _comparison("=="), "!=": _comparison("!="), "<": _comparison("<"), ">": _comparison(">"),
    "<=": _comparison("<="), ">=": _comparison(">="),
    "&": under(vector_ops.elementwise_logic("&")), "|": under(vector_ops.elementwise_logic("|")),
    "!": under(vector_ops.negate),
}


def arith(sess, call, args):
    """The arithmetic operator that call names, for Rill's own functions on dates and factors."""
    return OPERATORS[call.fn.name](sess, call, args)


def compare(sess, call, args, op=None):
    """The comparison op, or the one that call names."""
    return OPERATORS[op or call.fn.name](sess, call, args)


def dated(sess, call, args):
    """arith() of the numbers of dates.  Beside an array of one element a longer vector's names are left out first: R
    4.5.3 gives a Date and a time difference none there (rill-tests/dates/test_1.R, date-recycled-cell-no-names), but
    with a complex number."""
    if len(args) == 2:
        a, b = args[0][1], args[1][1]
        if isinstance(a, RVector) and isinstance(b, RVector) and "complex" not in (a.type, b.type):
            for v, one, at in ((a, b, 0), (b, a, 1)):
                if len(v.data) > 1 == len(one.data) and "dim" in (one.attrs or {}) and "names" in (v.attrs or {}):
                    v = RVector(v.type, v.data, {k: x for k, x in v.attrs.items() if k != "names"} or None)
                    args = [(None, v), args[1]] if at == 0 else [args[0], (None, v)]
    return arith(sess, call, args)
