"""try(), as R 4.5.3 gives it (black-box: R's documentation and the oracle's outputs only). A first-use module: Rill's
start doesn't carry it (base._lazy).
- expr is evaluated in the caller's frame, under try's own call (stop("boom") in it is "Error in try(stop(\"boom\"))"),
  with its R errors caught by the evaluator itself (no R function, no name looked up): its value and visibility are
  try's when it ends normally. A missing expr is the error caught.
- An R error in it is caught. Its text is "Error in <call> : <message>" ("Error : <message>" for an error without a
  call), the message on the next line, indented, when the call and the message are longer than the top-level error's
  header allows (__init__._error_text, the same rule). The text is made first, then silent is evaluated; unless
  silent is TRUE, the text is written to stderr at once, with no "Calls:" line, followed by the warnings pending
  ("In addition:"). The value is that text and a newline, of class "try-error", with the condition as its
  "condition" attribute, invisible.
Refused: outFile, and a silent that is not TRUE or FALSE.
Not as R yet: wide characters count as one column each in the wrapping rule."""
from .eval import Callback, Caught, LazyArg, NotSupported
from .values import MISSING, Lang, RVector, call, sym

HANDLER_CALL = call("doTryCatch", call("return", sym("expr")), sym("name"), sym("parentenv"), sym("handler"))
ERROR_HANDLER = Lang(call("[[", sym("value"), RVector("integer", [3])), [(None, sym("cond"))])


def _flag(v):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("try(silent =) other than TRUE or FALSE")


def _text(sess, cond):
    from . import _error_text
    # (an error without a call: "Error : <message>", with a space, R 4.5.3)
    if cond.call is None:
        return "Error : " + cond.message
    return _error_text(cond.message, cond.call, scipen=sess.options["scipen"])


def _steps(sess, callback, args):
    call = callback.frame_call
    expr, silent = MISSING, None
    for tag, value in args:
        if tag == "expr":
            expr = value.expr if isinstance(value, LazyArg) else value
        elif tag == "silent":
            silent = value
        else:
            raise NotSupported("try(%s =)" % tag)
    if expr is MISSING:
        # (R 4.5.3: the missing expr is the error try() catches, under its own call)
        v = Caught('argument "expr" is missing, with no default', call)
    else:
        # (caught by the evaluator itself: no R function, no name looked up, as R's own handler is)
        v = yield Callback.catching(expr)
        if not isinstance(v, Caught):
            return v
    # (the text is made before silent is forced, under the options it was raised under)
    text = _text(sess, v)
    quiet = False
    if silent is not None:
        callback.frame_call = ERROR_HANDLER
        callback.frame_names = ("try", "tryCatch", "tryCatchList", "tryCatchOne", "<Anonymous>")
        quiet = _flag((yield silent.expr) if isinstance(silent, LazyArg) else silent)
    if not quiet:
        # (warnings already pending are reported after the error, R 4.5.3: "In addition: Warning message:")
        if sess.warnings:
            from . import _warning_lines
            extra = "In addition: " + _warning_lines(sess)
            sess.warnings = []
            sess.write_err(text + "\n" + extra)
        else:
            sess.write_err(text + "\n")
    sess.visible = False
    from .eval import _ErrorCondition
    cond = _ErrorCondition(v.message, v.call)
    return RVector("character", [text + "\n"], {"class": RVector("character", ["try-error"]), "condition": cond})


def try_(sess, call, args):
    callback = Callback(None, preserve_visibility=True, frame_call=call, frame_names=("try",))
    callback.steps = _steps(sess, callback, args)
    return callback


ENTRIES = {"try": try_}
