"""stopifnot(), as R 4.5.3 gives it (black-box: R's documentation and the oracle's outputs only). A first-use
module: Rill's start doesn't carry it (base._lazy).
- Each argument is evaluated in order, in the caller's frame, under stopifnot's own call (an error or a warning in
  it names that call); the first whose value is not a logical vector of TRUEs, without NA, stops the rest.
- Its error is the caller's: "Error: <expr> is not TRUE" at top level, "Error in f(x) : ..." in f, on Rscript's
  "Calls:" line under stopifnot. One value gives "is not TRUE", any other length (NULL too) "are not all TRUE";
  a named argument's name is the whole message. An expression deparsed on more than one line is its first line
  and " ....".
- exprs = gives the expressions instead, one or a { } block of them. The value is NULL, invisible.
Refused: exprObject and local, exprs with other arguments, a failing all.equal() (R quotes its differences), and values other than NULL, vectors and lists."""
from .eval import Callback, LazyArg, NotSupported, RError
from .values import MISSING, NULL, Lang, RList, RVector, Sym

REFUSED = ("exprObject", "local")


def _fails(v):
    """Whether v isn't all TRUE: R's test is is.logical(r) && !anyNA(r) && all(r)."""
    if isinstance(v, RVector) and v.type == "logical":
        return not all(x is True for x in v.data)
    return True


def _length(v):
    if v is NULL:
        return 0
    if isinstance(v, (RVector, RList)):
        return len(v)
    raise NotSupported("stopifnot() of this kind of value")


def _message(sess, expr, name, v):
    if name:
        return name
    if isinstance(expr, Lang) and isinstance(expr.fn, Sym) and expr.fn.name == "all.equal":
        raise NotSupported("stopifnot() of a failing all.equal()")
    from .fmt import deparse_lines
    lines = deparse_lines(expr, scipen=sess.options["scipen"])
    # (an expression deparsed on more lines: its first, then " ...." (R 4.5.3))
    shown = lines[0] if len(lines) == 1 else lines[0] + " ...."
    return "%s %s" % (shown, "is not TRUE" if _length(v) == 1 else "are not all TRUE")


def _steps(sess, call, args):
    checks = []
    exprs = None
    for tag, value in args:
        if tag in REFUSED:
            raise NotSupported("stopifnot(%s =)" % tag)
        if tag == "exprs":
            exprs = value
            continue
        checks.append((tag or None, value))
    if exprs is not None:
        if checks:
            raise NotSupported("stopifnot() with exprs and other arguments")
        e = exprs.expr if isinstance(exprs, LazyArg) else exprs
        block = isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "{"
        checks = [(None, LazyArg(x)) for _, x in e.args] if block else [(None, LazyArg(e))]
    for name, arg in checks:
        expr = arg.expr if isinstance(arg, LazyArg) else arg
        if expr is MISSING:
            raise NotSupported("stopifnot() with an empty argument")
        v = (yield expr) if isinstance(arg, LazyArg) else arg
        if _fails(v):
            # (the caller's error: no call at top level, the caller's own inside a function (eval._call_context))
            err = RError(_message(sess, expr, name, v), None)
            err.frames = ("stopifnot",)
            raise err
    sess.visible = False
    return NULL


def stopifnot(sess, call, args):
    return Callback(_steps(sess, call, args), preserve_visibility=True, frame_call=call, frame_names=("stopifnot",))


ENTRIES = {"stopifnot": stopifnot}
