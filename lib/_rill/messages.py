"""message(), as R 4.5.3 gives it (black-box: R's documentation and the oracle's outputs only). A first-use module:
Rill's start doesn't carry it (base._lazy).
- Its arguments are all evaluated in order before as.character() makes them text (a factor's labels,
  NA as "NA", numbers to 15 significant digits, under the resulting options); every element of every one is
  joined with nothing between: message("a", 1:3) is "a123". Then appendLF is evaluated, and the text is written to
  stderr with a final newline unless it is FALSE. No argument, or NULL, is an empty line.
- A condition alone is signalled itself, and its message written as it is.
- The value is NULL, invisible.
- The elements' strings and the joined text are reserved (mem) before they are made.
Refused: domain (R formats the text otherwise with one), lists and other values as.character() isn't written for
here, and an appendLF that is not TRUE or FALSE. suppressMessages() isn't Rill's yet."""
import contextlib

from . import mem
from .conditions import (MESSAGE, as_vector, ask, ask_message, classes_of, handled, is_condition, make, message_steps,
                         message_text, own_method, written)
from .eval import PLAIN, Callback, LazyArg, NotSupported
from .strings import CHAR_BYTES, _as_chars
from .values import NULL, RVector


def _steps(sess, callback, args):
    if any(name == "domain" for name, _ in args):
        raise NotSupported("message(domain =)")
    lf = None
    values = []
    pieces = []
    own_call = callback.frame_call
    if sum(name != "appendLF" for name, _ in args) > 1:
        callback.frame_call = PLAIN
        callback.frame_names = ("message", ".makeMessage", "lapply")
    with contextlib.ExitStack() as held:
        for name, a in args:
            if name == "appendLF":
                lf = a
                continue
            v = (yield a.expr) if isinstance(a, LazyArg) else a
            if isinstance(v, RVector):
                # (its strings, held until the text is written)
                held.enter_context(mem.reserve(0, "character", (len(v.data), "character"),
                                               extra_bytes=mem.text_extra(v)))
            values.append(v)
        callback.frame_call, callback.frame_names = own_call, ("message",)
        if len(values) == 1 and is_condition(values[0]):
            return (yield from _raised(sess, values[0], lf))
        for v in values:
            v = as_vector(v, "message()")
            pieces.extend("NA" if s is None else s for s in _as_chars(v, "message()"))
        flag = True
        if lf is not None:
            v = (yield lf.expr) if isinstance(lf, LazyArg) else lf
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("message(appendLF =) other than TRUE or FALSE")
            flag = v.data[0]
        with mem.reserve(1, "character", extra_bytes=CHAR_BYTES * (sum(len(s) for s in pieces) + 1)):
            text = "".join(pieces) + ("\n" if flag else "")
            if handled(sess, MESSAGE) or any(own_method(sess, name, ANY) is not None for name in GENERICS):
                return (yield from _raised(sess, make(text, written(sess, own_call, True), MESSAGE), None))
            sess.write_err(text)
    sess.visible = False
    return NULL


# (any message()'s condition, to look for a method of the user's for)
ANY = make("", NULL, MESSAGE)
GENERICS = ("conditionMessage", "conditionCall")


def _raised(sess, condition, lf):
    """message(cond): the condition signalled with its own classes, then its message written as it is."""
    if lf is not None:
        raise NotSupported("message() of a condition with appendLF =")
    yield from ask(sess, condition)
    if not (handled(sess, classes_of(condition)) and (yield from message_steps(sess, condition))):
        sess.write_err(message_text((yield from ask_message(sess, condition))))
    sess.visible = False
    return NULL


def message(sess, call, args):
    callback = Callback(None, preserve_visibility=True, frame_call=call, frame_names=("message",))
    callback.steps = _steps(sess, callback, args)
    return callback


ENTRIES = {"message": message}
