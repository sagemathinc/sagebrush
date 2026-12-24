"""R's warning messages, dynamic suppression and last reported batch (R 4.5.3)."""

from . import fmt, mem
from .conditions import (WARNING, as_vector, classes_of, clipped, asked, handled, is_condition, make, text, warning_steps,
                         written)
from .eval import PLAIN, Callback, NotSupported
from .strings import CHAR_BYTES, _as_chars
from .values import ANONYMOUS, NULL, HiddenCall, Lang, RList, RVector, chr_


def warning(sess, call, args, *, parent=None):
    show_call, parts = True, []
    for name, v in args:
        if name in ("call.", "immediate.", "noBreaks."):
            if not (isinstance(v, RVector) and v.type == "logical" and len(v) == 1 and v.data[0] is not None):
                raise NotSupported("warning(%s =) other than TRUE or FALSE" % name)
            if name == "call.":
                show_call = v.data[0]
            elif v.data[0]:
                raise NotSupported("warning(%s = TRUE)" % name)
            continue
        parts.append(v)
    if len(parts) == 1 and is_condition(parts[0]):
        if parent is not None:
            raise NotSupported("warning() with a condition object from this function")
        return _raised(sess, parts[0], len(args) > 1)
    parts = [as_vector(v, "warning()") for v in parts]

    # Concatenate each argument's elements in turn, without recycling shorter vectors.
    with mem.reserve(sum(len(v) for v in parts), "character", extra_bytes=sum(mem.text_extra(v) for v in parts)):
        pieces = ["NA" if s is None else s for v in parts for s in _as_chars(v, "warning()")]
        with mem.reserve(1, "character", extra_bytes=CHAR_BYTES * sum(len(s) for s in pieces)):
            message = "".join(pieces)
            if parent is None and handled(sess, WARNING):
                return _signalled(sess, message, show_call)
            sess.warn(message, parent if show_call else None, caller=show_call)
            sess.visible = False
            return chr_([message])


def _raised(sess, condition, ignored):
    """warning(cond): the condition signalled with its own classes, and its message the warning's."""
    if ignored:
        sess.write_message("additional arguments ignored in warning()\n")
    message, call = asked(sess, condition)
    message = text(message)
    if len(message) > 1000 or len(message.encode("utf-8")) > 1000:
        raise NotSupported("a warning's condition with a message this long")
    if not (call is NULL or isinstance(call, (Lang, HiddenCall))):
        raise NotSupported("a warning whose condition's call isn't a call")
    call = None if call is NULL else call
    if handled(sess, classes_of(condition)):
        return Callback(warning_steps(sess, message, call, condition, 3), preserve_visibility=True,
                        frame_call=ANONYMOUS, frame_names=(), depth=1)
    sess.queue_warning(message, call)
    sess.visible = False
    return chr_([message])


def _signalled(sess, message, show_call):
    """warning() where a handler takes its condition: the handler runs under this Callback (conditions.py)."""
    from .errors import context_call
    call = context_call(sess, explicit=True) if show_call else None
    if show_call and call is None:
        call = ANONYMOUS
    condition = make(clipped(message), NULL if call is None else call if call is ANONYMOUS else written(sess, call, False), WARNING)
    return Callback(warning_steps(sess, message, call, condition, 4), preserve_visibility=True, frame_call=ANONYMOUS,
                    frame_names=(), depth=1)


def _suppress(sess, args):
    if "classes" in args:
        # R only forces classes at the first warning. Do not move effects ahead
        # of expr by evaluating a computed filter here.
        classes = args["classes"].expr
        if not (isinstance(classes, RVector) and classes.type == "character" and len(classes) == 1
                and classes.data[0] == "warning"):
            raise NotSupported('suppressWarnings(classes =) other than "warning"')
    # (the evaluator also closes the callback, and with it the handler, on an error, early return or loop jump)
    from .conditions import SUPPRESS, established
    return (yield from established(sess, [SUPPRESS], args["expr"].expr))


def suppress_warnings(sess, call, args):
    # (a direct stop() is under a call of R's own code: no call shown)
    return Callback(_suppress(sess, dict(args)), preserve_visibility=True, frame_call=PLAIN, frame_names=(), depth=2)


def warnings(sess, call, args):
    if args:
        raise NotSupported("warnings() with arguments")
    batch = sess.last_warnings
    for _, message in batch:
        if getattr(message, "refusal", None) is not None:
            raise message.refusal
    with mem.reserve(len(batch), "list", (len(batch), "character")):
        attrs = {}
        if batch:
            attrs["names"] = chr_([message for _, message in batch])
        attrs["dots"] = RList([])
        attrs["class"] = chr_(["warnings"])
        return RList([NULL if c is None else c for c, _ in batch], attrs)


def print_warnings(sess, value):
    # Unlike the automatic stderr report, print.warnings expands the entire
    # batch, omits trailing padding and wraps after column 81 (R 4.5.3).
    if not value.data:
        return
    names = value.attrs.get("names")
    if names is None and any(c is not NULL for c in value.data):
        raise NotSupported("printing warnings with calls and no names")
    single = len(value.data) == 1
    sess.write_out("Warning message:\n" if single else "Warning messages:\n")
    for i, c in enumerate(value.data, 1):
        message = names.data[i - 1] if names is not None else ""
        if message is None:
            message = "NA"
        prefix = "" if single else "%d: " % i
        if c is not NULL:
            lines = fmt.deparse_lines(c, scipen=sess.options["scipen"])
            prefix += "In %s : " % (lines[0] + (" ..." if len(lines) > 1 else ""))
            if fmt.width(prefix) + fmt.width(message.split("\n", 1)[0]) > 81:
                prefix = prefix.rstrip() + "\n  "
        sess.write_out(prefix + message + "\n")


ENTRIES = {"warning": warning, "suppressWarnings": suppress_warnings, "warnings": warnings}
