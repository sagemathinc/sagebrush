"""try(), as R 4.5.3 gives it (black-box: R's documentation and the oracle's outputs only). A first-use module: Rill's
start doesn't carry it (base._lazy).
- expr is evaluated in the caller's frame, under try's own call (stop("boom") in it is "Error in try(stop(\"boom\"))"),
  with its R errors caught by the evaluator itself (no R function, no name looked up): its value and visibility are
  try's when it ends normally. A missing expr is the error caught.
- An R error in it is caught. Its text is "Error in <call> : <message>" ("Error : <message>" for an error without a
  call), the message on the next line, indented, when the call and the message are longer than the top-level error's
  header allows (errors._error_text, the same rule). The text is made first, then silent is evaluated; unless
  silent is TRUE, the text is written to stderr at once, with no "Calls:" line, followed by the warnings pending
  ("In addition:"). The value is that text and a newline, of class "try-error", with the condition as its
  "condition" attribute, invisible.
Refused: outFile, and a silent that is not TRUE or FALSE."""
from . import mem
from .conditions import ONE, Handler, as_error, ask_call, ask_message, error_condition, established, own_method
from .eval import PLAIN, Callback, Catching, Caught, LazyArg, NotSupported, RError, is_plain
from .values import ANONYMOUS, INNER, MISSING, NULL, HiddenCall, RVector



class HiddenText:
    """The data of a try-error string that would show such a call: one element, whose reading is refused."""
    __slots__ = ()

    def __len__(self):
        return 1

    def _refuse(self, *_):
        raise NotSupported("the text of an error that R reports under a call of its own code")

    __iter__ = __getitem__ = __contains__ = __add__ = __radd__ = __mul__ = __rmul__ = __eq__ = __ne__ = _refuse
    __hash__ = None


def _flag(v):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("try(silent =) other than TRUE or FALSE")


def _text(sess, err):
    from .errors import _error_text
    if err.refusal is not None:
        raise err.refusal
    # (an error without a call: "Error : <message>", with a space, R 4.5.3)
    if err.call is None or is_plain(err.call):
        return "Error : " + err.message
    return _error_text(err.message, err.call, scipen=sess.options["scipen"])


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
        err = RError('argument "expr" is missing, with no default', call)
        condition = error_condition(sess, err)
    else:
        # (caught by the evaluator itself: no R function, no name looked up, as R's own handler is)
        token = object()
        v = yield from established(sess, [Handler("error", None, token)], Catching(expr, token, PLAIN))
        if not isinstance(v, Caught):
            return v
        # (no error of its own: a condition signalCondition(), message() or warning() signalled)
        condition, err = v.condition, v.error
    names = own_method(sess, "conditionCall", condition) is not None
    words = own_method(sess, "conditionMessage", condition) is not None
    if err is None or names or words:
        # (the call is asked first, and the message again where there is a call: R 4.5.3)
        callback.frame_call = PLAIN
        named = yield from ask_call(sess, condition)
        message = yield from ask_message(sess, condition)
        if words and named is not NULL:
            message = yield from ask_message(sess, condition)
        new = as_error(condition, message, named)
        if err is not None and not names:
            new.call = err.call
        err = new
    # (the text is made before silent is forced, under the options it was raised under)
    # (a call Rill doesn't show: refused where it would be read, below or from the value)
    hidden = err.refusal is not None or isinstance(getattr(err.call, "shown", None) or err.call, HiddenCall) or \
        is_plain(err.call) and any(a is ANONYMOUS for _, a in err.call.args)
    # (the text, with its newline, and what measures its first line: four copies of the message)
    with mem.hold(4 * mem.text_bytes(err.message)):
        text = None if hidden else _text(sess, err) + "\n"
    sess.error_message = text
    quiet = False
    if silent is not None:
        callback.frame_call = PLAIN
        callback.frame_names = ("try",) + (INNER,) * 3 + ("<Anonymous>",)
        quiet = _flag((yield silent.expr) if isinstance(silent, LazyArg) else silent)
    if not quiet:
        if hidden:
            text = _text(sess, err) + "\n"
        # (warnings already pending are reported after the error, R 4.5.3: "In addition: Warning message:")
        if sess.warnings:
            from .errors import _warning_lines
            extra = "In addition: " + _warning_lines(sess)
            sess.warnings = []
            sess.write_err(text)
            sess.write_err(extra)
        else:
            sess.write_err(text)
    sess.visible = False
    return RVector("character", HiddenText() if hidden else [text],
                   {"class": RVector("character", ["try-error"]), "condition": condition})


def try_(sess, call, args):
    # (depth: its own frames and its handler's, sysframes.py)
    callback = Callback(None, preserve_visibility=True, frame_call=call, frame_names=("try", INNER) + ONE, depth=5)
    callback.steps = _steps(sess, callback, args)
    return callback


ENTRIES = {"try": try_}
