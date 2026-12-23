"""stopifnot(), as R 4.5.3 gives it (black-box: R's documentation and the oracle's outputs only). A first-use
module: Rill's start doesn't carry it (base._lazy).
- Each argument is evaluated in order, in the caller's frame, under stopifnot's own call (an error or a warning in
  it names that call); the first whose value is not a logical vector of TRUEs, without NA, stops the rest.
- Its error is the caller's: "Error: <expr> is not TRUE" at top level, "Error in f(x) : ..." in f, on Rscript's
  "Calls:" line under the name stopifnot was called by. One value gives "is not TRUE", any other length (NULL too)
  "are not all TRUE"; a named argument's name is the whole message. An expression deparsed on more than one line
  is its first line and " ....". The value is NULL, invisible.
Refused: exprs, exprObject and local; a failing argument that wasn't written in the call itself (passed on through
`...`, by lapply() or do.call(): R names it as ..1 or X[[i]]); a failing all.equal() (R quotes its differences);
and values other than NULL, vectors and lists."""
from .eval import Callback, LazyArg, NotSupported, RError
from .values import MISSING, NULL, Lang, RList, RVector, Sym

REFUSED = ("exprs", "exprObject", "local")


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
    if expr is not NULL and not isinstance(expr, (Lang, Sym, RVector)):
        # (a promise passed on through `...`, or a value lapply() or do.call() passed: R names it by where it came
        # from, ..1 or X[[i]])
        raise NotSupported("stopifnot() of a failing argument not written in its call")
    if isinstance(expr, Lang) and isinstance(expr.fn, Sym) and expr.fn.name == "all.equal":
        raise NotSupported("stopifnot() of a failing all.equal()")
    from .deparse import deparse_lines
    lines = deparse_lines(expr, scipen=sess.options["scipen"])
    # (an expression deparsed on more lines: its first, then " ...." (R 4.5.3))
    shown = lines[0] if len(lines) == 1 else lines[0] + " ...."
    return "%s %s" % (shown, "is not TRUE" if _length(v) == 1 else "are not all TRUE")


def _steps(sess, call, args, name):
    checks = []
    for tag, value in args:
        if tag in REFUSED:
            raise NotSupported("stopifnot(%s =)" % tag)
        checks.append((tag or None, value))
    for tag, arg in checks:
        expr = arg.expr if isinstance(arg, LazyArg) else arg
        if expr is MISSING:
            raise NotSupported("stopifnot() with an empty argument")
        v = (yield expr) if isinstance(arg, LazyArg) else arg
        if _fails(v):
            # (the caller's error: no call at top level, the caller's own inside a function (errors.call_context))
            err = RError(_message(sess, expr if isinstance(arg, LazyArg) else None, tag, v), None)
            err.kind = ("simpleError", "error", "condition")
            if sess.masked():
                # (in a dplyr verb's argument, dplyr 1.2.1: "Caused by error in `stopifnot()`")
                err.call = call
            elif sess.frame is None:
                err.no_call = not sess.scopes
            elif not sess.frame.left:
                err.call = sess.frame.call
            err.frames = (name,)
            raise err
    sess.visible = False
    return NULL


def stopifnot(sess, call, args):
    # (its frame on the "Calls:" line is named as it was called: s <- stopifnot; s(FALSE) is "s", R 4.5.3)
    name = getattr(call, "alias", None) or (call.fn.name if isinstance(call.fn, Sym) else "stopifnot")
    return Callback(_steps(sess, call, args, name), preserve_visibility=True, frame_call=call, frame_names=(name,))


ENTRIES = {"stopifnot": stopifnot}
