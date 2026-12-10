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
from .values import MISSING, NULL, Lang, RClosure, RList, RVector, Sym, cplx_parts, lgl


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
    """Whether R's identical(x, y) is TRUE; NotSupported for a kind of value it doesn't compare.  Iterative, a stack
    of one iterator of pairs per level: a list nested hundreds deep compares as any other, and a long list's
    elements are compared as they are reached, never collected first (the stack is as long as the nesting)."""
    stack = [iter(((x, y),))]
    while stack:
        pair = next(stack[-1], None)
        if pair is None:
            stack.pop()
            continue
        children = _same_level(pair[0], pair[1])
        if children is False:
            return False
        stack.extend(children)
    return True


def _same_level(x, y):
    """False if x and y differ at their own level; else the iterators (none, one or two) of their attributes' and
    elements' pairs to compare next."""
    if x is y:
        return ()
    if x is NULL or y is NULL:
        return False
    if isinstance(x, RVector) and isinstance(y, RVector):
        if x.type != y.type or len(x.data) != len(y.data):
            return False
        if not all(_same_element(a, b, x.type) for a, b in zip(x.data, y.data)):
            return False
        attrs = _attr_pairs(x.attrs, y.attrs)
        return attrs if attrs is False else (attrs,) if attrs is not None else ()
    if isinstance(x, RList) and isinstance(y, RList):
        if len(x.data) != len(y.data):
            return False
        attrs = _attr_pairs(x.attrs, y.attrs)
        if attrs is False:
            return False
        return (attrs, zip(x.data, y.data)) if attrs is not None else (zip(x.data, y.data),)
    if isinstance(x, (RVector, RList)) or isinstance(y, (RVector, RList)):
        return False
    if isinstance(x, RClosure) and isinstance(y, RClosure):
        # (R compares two closures' formals, bodies and environments: that isn't done here, so refuse)
        raise NotSupported("identical() of two different functions")
    if isinstance(x, RClosure) or isinstance(y, RClosure):
        return False
    raise NotSupported("identical() of this kind of value")


def _attr_pairs(a, b):
    """False if the attribute names differ; else None (none) or an iterator of their values' pairs."""
    a, b = a or {}, b or {}
    if set(a) != set(b):
        return False
    return ((a[k], b[k]) for k in a) if a else None


def _identical(sess, call, args):
    # (every argument but x and y is refused before any is evaluated; then x, then y, as R forces them)
    for name, arg in args:
        if name not in (None, "x", "y"):
            raise NotSupported("identical(%s =)" % name)
        if arg is MISSING:
            raise NotSupported("identical() with an empty argument")
    if len(args) > 2:
        raise NotSupported("identical() with more than two arguments")
    named = dict((n, a) for n, a in args if n is not None)
    pos = [a for n, a in args if n is None]
    x = named["x"] if "x" in named else (pos.pop(0) if pos else MISSING)
    y = named["y"] if "y" in named else (pos.pop(0) if pos else MISSING)
    values = []
    for formal, arg in (("x", x), ("y", y)):
        if arg is MISSING:
            raise RError('argument "%s" is missing, with no default' % formal, call)
        values.append((yield arg.expr) if isinstance(arg, LazyArg) else arg)
    return lgl([same(*values)])


def identical(sess, call, args):
    return Callback(_identical(sess, call, args))


def _all_true(v):
    # (attributes don't matter: a logical matrix or a named logical passes when every element is TRUE)
    return isinstance(v, RVector) and v.type == "logical" and all(e is True for e in v.data)


def _text(expr):
    """expr as stopifnot's message names it: its deparse's first line, " ...." after it when there are more."""
    from .fmt import deparse_lines
    if not isinstance(expr, (Lang, Sym)):
        return _constant(expr)
    lines = deparse_lines(expr)
    return lines[0] + " ...." if len(lines) > 1 else lines[0]


def _message(expr, value, text):
    if (isinstance(value, RVector) and value.type == "character" and isinstance(expr, Lang)
            and isinstance(expr.fn, Sym) and expr.fn.name == "all.equal" and len(expr.args) >= 2
            and all(tag is None for tag, _ in expr.args[:2])):
        x, y = (_text(a) for _, a in expr.args[:2])
        # (the first three differences, then "...." for more; NA is "NA")
        lines = ["NA" if e is None else e for e in value.data[:3]] + (["...."] if len(value.data) > 3 else [])
        return "%s and %s are not equal:\n  %s" % (x, y, "\n  ".join(lines))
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


def _dots_positions(call, n):
    """For each of stopifnot's n arguments, its place k in a forwarded `...` (R names it ..k), or None."""
    written = [isinstance(a, Sym) and a.name == "..." for _, a in call.args]
    if written.count(True) != 1:
        return [None] * n
    at = written.index(True)
    count = n - (len(written) - 1)
    return [j - at + 1 if at <= j < at + count else None for j in range(n)]


def _stopifnot(sess, call, args):
    for name, arg in args:
        if name in ("exprs", "exprObject", "local"):
            raise NotSupported("stopifnot(%s =)" % name)
        if arg is MISSING:
            raise NotSupported("stopifnot() with an empty argument")
    dots = _dots_positions(call, len(args))
    for (name, arg), k in zip(args, dots):
        expr = arg.expr if isinstance(arg, LazyArg) else arg
        value = (yield expr) if isinstance(arg, LazyArg) else arg
        if _all_true(value):
            continue
        if name:
            # (a named argument's name is the whole message, whatever its value)
            msg = name
        elif value is NULL or isinstance(value, (RVector, RList)):
            msg = _message(expr, value, "..%d" % k if k is not None else _text(expr))
        else:
            raise NotSupported("stopifnot() of a value of this kind")
        # (R names the caller's call, none at top level; the "Calls:" line ends in the name stopifnot was called by)
        err = RError(msg, sess.frame.call if sess.frame is not None else None)
        err.frames = [call.fn.name if isinstance(call.fn, Sym) else "<Anonymous>"]
        raise err
    sess.visible = False
    return NULL


def stopifnot(sess, call, args):
    # (its arguments run under stopifnot's own frame, as R's is a closure: a stop() in one names stopifnot's call,
    # and an error in one has stopifnot on its "Calls:" line)
    return Callback(_stopifnot(sess, call, args), preserve_visibility=True, frame_call=call)


ENTRIES = {"identical": identical, "stopifnot": stopifnot}
