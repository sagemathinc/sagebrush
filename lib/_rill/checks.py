"""stopifnot() and identical() (design/rill.md, the R-80 plan's #11): R's own examples use them as tests.

- identical(x, y): the same type, the same elements (NaN is identical to NaN, NA to NA, NaN never to NA, 0 to -0),
  the same attributes in any order, recursively through lists; a function is identical to itself (two different
  functions are refused).  Its other arguments are refused.
- stopifnot(...): each argument evaluated in turn; the first that isn't all TRUE (a logical without NA or FALSE; an
  empty one passes) is R's error: "<expr> is not TRUE" for one element, "<expr> are not all TRUE" otherwise, a named
  argument's name as the whole message, and all.equal(x, y)'s differences under "x and y are not equal:".  The
  error's call is the caller's (none at top level), stopifnot on its "Calls:" line.
"""
import math

from .eval import Callback, LazyArg, NotSupported, RError
from .values import NULL, Lang, RClosure, RList, RVector, Sym, cplx_parts, lgl


def _same_element(a, b, rtype):
    if a is None or b is None:
        return a is None and b is None
    if rtype == "double":
        if math.isnan(a) or math.isnan(b):
            return math.isnan(a) and math.isnan(b)
        return a == b
    if rtype == "complex":
        # (by parts: a part R holds as NA is NA, never NaN, so NA+1i and NaN+1i differ)
        return all(_same_element(p, q, "double") for p, q in zip(cplx_parts(a), cplx_parts(b)))
    return a == b and type(a) is type(b)


def same(x, y):
    """Whether R's identical(x, y) is TRUE; NotSupported for a kind of value it doesn't compare."""
    if x is y:
        return True
    if x is NULL or y is NULL:
        return x is y
    if isinstance(x, RVector) and isinstance(y, RVector):
        if x.type != y.type or len(x.data) != len(y.data):
            return False
        if not all(_same_element(a, b, x.type) for a, b in zip(x.data, y.data)):
            return False
        return _same_attrs(x.attrs, y.attrs)
    if isinstance(x, RList) and isinstance(y, RList):
        if len(x.data) != len(y.data) or not all(same(a, b) for a, b in zip(x.data, y.data)):
            return False
        return _same_attrs(x.attrs, y.attrs)
    if isinstance(x, (RVector, RList)) or isinstance(y, (RVector, RList)):
        return False
    if isinstance(x, RClosure) and isinstance(y, RClosure):
        # (R compares two closures' formals, bodies and environments: that isn't done here, so refuse)
        raise NotSupported("identical() of two different functions")
    if isinstance(x, RClosure) or isinstance(y, RClosure):
        return False
    raise NotSupported("identical() of this kind of value")


def _same_attrs(a, b):
    a, b = a or {}, b or {}
    return set(a) == set(b) and all(same(a[k], b[k]) for k in a)


def identical(sess, call, args):
    for name, _ in args[2:]:
        raise NotSupported("identical() with more than two arguments")
    for name, _ in args:
        if name not in (None, "x", "y"):
            raise NotSupported("identical(%s =)" % name)
    if len(args) < 2:
        raise RError('argument "%s" is missing, with no default' % ("x" if not args else "y"), call)
    named = dict(args)
    pos = [v for n, v in args if n is None]
    x = named["x"] if "x" in named else pos.pop(0)
    y = named["y"] if "y" in named else pos.pop(0)
    return lgl([same(x, y)])


def _all_true(v):
    # (attributes don't matter: a logical matrix or a named logical passes when every element is TRUE)
    return isinstance(v, RVector) and v.type == "logical" and all(e is True for e in v.data)


def _message(expr, value, sess):
    from .fmt import deparse_call_line
    text = deparse_call_line(expr) if isinstance(expr, (Lang, Sym)) else _constant(expr)
    if (isinstance(value, RVector) and value.type == "character" and isinstance(expr, Lang)
            and isinstance(expr.fn, Sym) and expr.fn.name == "all.equal" and len(expr.args) >= 2):
        x, y = (deparse_call_line(a) if isinstance(a, (Lang, Sym)) else _constant(a) for _, a in expr.args[:2])
        return "%s and %s are not equal:\n  %s" % (x, y, "\n  ".join(e for e in value.data if e is not None))
    one = isinstance(value, (RVector, RList)) and len(value.data) == 1
    return "%s %s" % (text, "is not TRUE" if one else "are not all TRUE")


def _constant(v):
    from .fmt import deparse_constant
    if v is NULL:
        return "NULL"
    text = deparse_constant(v) if isinstance(v, RVector) else None
    if text is None:
        raise NotSupported("stopifnot() of an argument of this kind")
    return text


def _stopifnot(sess, call, args):
    for name, arg in args:
        if name in ("exprs", "exprObject", "local"):
            raise NotSupported("stopifnot(%s =)" % name)
    for name, arg in args:
        expr = arg.expr if isinstance(arg, LazyArg) else arg
        value = (yield expr) if isinstance(arg, LazyArg) else arg
        if _all_true(value):
            continue
        if value is NULL or isinstance(value, (RVector, RList)):
            msg = name if name else _message(expr, value, sess)
        else:
            raise NotSupported("stopifnot() of a value of this kind")
        # (R names the caller's call, none at top level, with stopifnot on the "Calls:" line)
        err = RError(msg, sess.frame.call if sess.frame is not None else None)
        err.frames = ["stopifnot"]
        raise err
    sess.visible = False
    return NULL


def stopifnot(sess, call, args):
    return Callback(_stopifnot(sess, call, args), preserve_visibility=True)


ENTRIES = {"identical": identical, "stopifnot": stopifnot}
