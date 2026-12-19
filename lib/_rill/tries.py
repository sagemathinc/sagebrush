"""try(), as R 4.5.3 gives it (black-box: R's documentation and the oracle's outputs only). A first-use module: Rill's
start doesn't carry it (base._lazy).
- expr is evaluated in the caller's frame, under try's own call (stop("boom") in it is "Error in try(stop(\"boom\"))"),
  inside tryCatch(): its value and visibility are try's when it ends normally.
- An R error in it is caught: its text, "Error in <call> : <message>" ("Error : <message>" for an error without a
  call), the message on the next line, indented, when the call and the message are longer than the top-level error's
  header allows (__init__._error_text, the same rule), is written to stderr at once unless silent is TRUE (silent is
  evaluated only then), with no "Calls:" line. The value is that text and a newline, of class "try-error", with the
  condition as its "condition" attribute, invisible.
Refused: outFile, and a silent that is not TRUE or FALSE."""
from .eval import Callback, LazyArg, NotSupported, RError, _ErrorCondition
from .values import MISSING, Lang, RVector, sym


def _flag(v):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("try(silent =) other than TRUE or FALSE")


def _text(sess, cond):
    from . import _error_text
    text = _error_text(cond.message, cond.call, scipen=sess.options["scipen"])
    # (an error without a call: "Error : <message>", with a space, R 4.5.3)
    return "Error : " + cond.message if cond.call is None else text


def _steps(sess, call, args):
    expr, silent = MISSING, None
    for tag, value in args:
        if tag == "expr":
            expr = value.expr if isinstance(value, LazyArg) else value
        elif tag == "silent":
            silent = value
        else:
            raise NotSupported("try(%s =)" % tag)
    if expr is MISSING:
        raise NotSupported("try() without an expression")
    from .parse import parse
    handler = sess.evaluate(parse("function(e) e")[0])
    v = yield Lang(sym("tryCatch"), [(None, expr), ("error", handler)])
    if not isinstance(v, _ErrorCondition):
        return v
    quiet = False
    if silent is not None:
        quiet = _flag((yield silent.expr) if isinstance(silent, LazyArg) else silent)
    text = _text(sess, v)
    if not quiet:
        sess.write_err(text + "\n")
    sess.visible = False
    return RVector("character", [text + "\n"], {"class": RVector("character", ["try-error"]), "condition": v})


def try_(sess, call, args):
    return Callback(_steps(sess, call, args), preserve_visibility=True, frame_call=call, frame_names=("try",))


ENTRIES = {"try": try_}
