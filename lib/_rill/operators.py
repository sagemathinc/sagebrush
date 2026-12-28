"""How a call of an operator, xor(), any(), all(), abs() or sign() reaches the part that computes it (parts/arithmetic/,
parts/rounding/).  Nothing here computes a number.  base.py imports this module at the first operator called.

- Two numbers or texts, or two short vectors, without attributes go straight to their operation.  Dates and factors go to Rill's own functions
  for them; `/`, `^`, `%%` and `%/%` of complex numbers, data frames, time differences and series to rounding.  All others
  go to arithmetic's vector_ops.py.
- The storage beside the result (vector_ops.py and edges.py reserve the result itself) is reserved before anything is
  built, and a packed operand's result is packed (elementwise.py).
"""
import math

from .adapt import _RUNNING, has_class, view
from .elementwise import NO_NUMBER, census, each, holds_nan, whole
from .eval import NotSupported, RError
from .mem import reserve
from .parts.arithmetic import vector_ops
from .values import NULL, Lang, RList, RVector, Sym, sym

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


def refuse_own(sess, group, name, values):
    """A method that the program itself defines for the class of one of these values, `Ops.AsIs` or `+.AsIs`, isn't called
    by these functions yet: refused, not passed over.  A generic function looks for `name.class`, then `group.class`
    (help page groupGeneric)."""
    for v in values:
        kinds = (getattr(v, "attrs", None) or {}).get("class")
        for kind in () if kinds is None or kinds is NULL else kinds.data:
            for method in (name + "." + kind, *([group + "." + kind] if group else ())):
                own = sess._binding(method, sess.frame)[0]
                if own is not None and not isinstance(own, (RVector, RList)) and own is not NULL:
                    raise NotSupported("%s of a value with a method of your own, %s()," % (name, method))


# up to this many elements two plain vectors take the shorter way
SHORT = 256


def _between_time_differences(args, classed):
    """Two operands, and every one with a class a time difference: what dates.py answers or refuses."""
    return len(args) == 2 and all(has_class(v, "difftime") for v in classed)


def short_pair(op):                                             # row 77 of arithmetic's BASIS.md
    """x op y for two short vectors without attributes, as long as each other or one of them a single element, if
    nothing but the operation is left to do; None if there is more to look at"""
    loops, plain, largest = vector_ops.BY_ELEMENTS[op], vector_ops.PLAIN, vector_ops.LARGEST
    logical = op in "&|"

    def fits(x, kind):
        if type(x) is not list or not x or census(x, plain[kind])[0] != len(x):
            return False                                        # (packed, empty, a gap, ...)
        return kind != "integer" or max(x) <= largest and min(x) >= -largest

    def operate(a, b):
        x, y, one, two = a.data, b.data, a.type, b.type
        n = max(len(x), len(y))
        if n > SHORT or not (len(x) == len(y) or len(x) == 1 or len(y) == 1) or not (fits(x, one) and fits(y, two)):
            return None
        if logical or op in vector_ops.COMPARISON:
            if one == "double" and holds_nan(x) or two == "double" and holds_nan(y):
                return None
            with reserve(n, "logical"):
                return RVector("logical", each(loops, x, y, n))
        if op in "/^" or one == "double" or two == "double":
            if op in "/^":
                x, y = list(map(float, x)), list(map(float, y))
            with reserve(n, "double"):
                return RVector("double", each(loops, x, y, n))
        with reserve(n, "integer"):
            data = each(loops, x, y, n)
        return RVector("integer", data) if max(data) <= largest and min(data) >= -largest else None
    return operate


def _arithmetic(op):
    rounding = op in ROUNDING
    f = None if rounding else vector_ops.arithmetic(op)
    pair = None if rounding else vector_ops.one_pair(op)
    short = None if rounding else short_pair(op)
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
                else:
                    result = short(a, b)
                if result is not None:
                    return result
                return whole(f, kind, sess, call, args)
        classed = _classed(args)
        if classed:
            refuse_own(sess, "Ops", op, classed)
            if any(has_class(v, "Date") for v in classed):
                from .dates import arithmetic
                return arithmetic(sess, call, args)
            if op in "+-" and _between_time_differences(args, classed):
                from .dates import with_time_difference
                return with_time_difference(sess, call, args)
            if any(has_class(v, "factor") for v in classed):
                if any(has_class(v, "data.frame") for v in classed):                # M106 of rounding's BASIS.md
                    raise RError(NO_NUMBER, call)
                if (any(has_class(v, name) for v in classed for name in ("difftime", "ts"))
                        or not all(v is NULL or isinstance(v, (RVector, RList)) for _, v in args)):
                    raise NotSupported("the operator %s for a factor and this kind of value" % op)
                from .base import _factor_ops
                return _factor_ops(sess, call, op, [RVector("integer", []) if v is NULL else v for _, v in args])     # M79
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
    short = short_pair(op)

    def run(sess, call, args):
        if len(args) == 2:
            a, b = args[0][1], args[1][1]
            if (type(a) is RVector and type(b) is RVector and not a.attrs and not b.attrs
                    and (a.type in REAL and b.type in REAL or a.type == "character" == b.type)):
                if len(a.data) == 1 == len(b.data):
                    x, y = a.data[0], b.data[0]
                    if x is not None and y is not None and x == x and y == y:       # [34]
                        if ordered and a.type == "character":                       # [35]
                            from .collate import compare
                            return RVector("logical", [same(compare(x, y), 0)])
                        return RVector("logical", [same(x, y)])
                elif not ordered or a.type != "character":
                    result = short(a, b)
                    if result is not None:
                        return result
        if not ordered and any(type(v) is Sym for _, v in args):    # (a name is compared as its text, R 4.5.3)
            args = [(name, RVector("character", [v.name]) if type(v) is Sym else v) for name, v in args]
        classed = _classed(args)
        if classed:
            refuse_own(sess, "Ops", op, classed)
        if classed and any(has_class(v, "Date") for v in classed):
            from .dates import comparison
            return comparison(sess, call, args)
        if classed and _between_time_differences(args, classed):
            from .dates import with_time_difference
            return with_time_difference(sess, call, args)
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
        # (the group is for the class of the first argument)
        refuse_own(sess, "Summary", name, [v for key, v in args if key != "na.rm"][:1])
        if any(has_class(v, "factor") for _, v in args):
            from .summary import factor_summaries
            result = factor_summaries(sess, call, args, name)
            if result is not None:
                return result
        return whole(f, kind, sess, call, args)
    return run


def under(f, kind=_logical, group=None, name=None):
    def run(sess, call, args):
        if group:
            refuse_own(sess, group, name, _classed(args))
        return whole(f, kind, sess, call, args)
    return run


def _logic(op):
    f, short = under(vector_ops.elementwise_logic(op), group="Ops", name=op), short_pair(op)

    def run(sess, call, args):
        if len(args) == 2:
            a, b = args[0][1], args[1][1]
            if type(a) is RVector and type(b) is RVector and not a.attrs and not b.attrs and a.type == "logical" == b.type:
                result = short(a, b)
                if result is not None:
                    return result
        return f(sess, call, args)
    return run


def exclusive(sess, call, args):
    """xor(), which gives a table's result as a matrix; print() has no lines for the names of its variables yet"""
    for op in "|&!":
        refuse_own(sess, "Ops", op, _classed(args))
    for _, v in args:
        extents, labels = (vector_ops.attribute(v, name) for name in ("dim", "dimnames"))
        if extents is not None and len(extents.data) > 1 and vector_ops.attribute(labels, "names") is not None:
            raise NotSupported("xor() of a table")
    return whole(vector_ops.r_xor, _logical, sess, call, args)


def absolute(sess, call, args):
    """abs() of a time difference is that of its numbers, with its class and unit as for any other attribute [50]"""
    x = args[0][1] if len(args) == 1 else None
    if type(x) is RVector and not x.attrs and x.type in ("double", "integer") and len(x.data) == 1 and x.data[0] is not None:
        return RVector(x.type, [abs(x.data[0])])
    refuse_own(sess, "Math", "abs", [x])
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
    "&": _logic("&"), "|": _logic("|"),
    "!": under(vector_ops.negate, group="Ops", name="!"),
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
