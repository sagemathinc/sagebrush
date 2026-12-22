"""R's warning messages, dynamic suppression and last reported batch (R 4.5.3)."""

from . import fmt, mem
from .eval import Callback, NotSupported, _ErrorCondition
from .strings import CHAR_BYTES, _as_chars
from .values import NULL, RList, RVector, chr_, has_class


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
        if isinstance(v, _ErrorCondition) or has_class(v, "condition") or (
                isinstance(v, RList) and v.attrs and "class" in v.attrs and "condition" in v.attrs["class"].data):
            raise NotSupported("warning() with a condition object")
        if v is not NULL:
            if not isinstance(v, RVector):
                raise NotSupported("warning() with non-vector arguments")
            parts.append(v)

    # Concatenate each argument's elements in turn, without recycling shorter vectors.
    with mem.reserve(sum(len(v) for v in parts), "character", extra_bytes=sum(mem.text_extra(v) for v in parts)):
        text = ["NA" if s is None else s for v in parts for s in _as_chars(v, "warning()")]
        with mem.reserve(1, "character", extra_bytes=CHAR_BYTES * sum(len(s) for s in text)):
            message = "".join(text)
            sess.warn(message, parent if show_call else None, caller=show_call)
            sess.visible = False
            return chr_([message])


def _suppress(sess, args):
    if "classes" in args:
        # R only forces classes at the first warning. Do not move effects ahead
        # of expr by evaluating a computed filter here.
        classes = args["classes"].expr
        if not (isinstance(classes, RVector) and classes.type == "character" and len(classes) == 1
                and classes.data[0] == "warning"):
            raise NotSupported('suppressWarnings(classes =) other than "warning"')
    sess.suppress_warnings += 1
    try:
        return (yield args["expr"].expr)
    finally:
        # The evaluator also closes the callback on an error, early return or loop jump.
        sess.suppress_warnings -= 1


# A direct stop() names the handler call's first line, but neither handler frame
# appears on the Calls line. Only the deparse up to its first break is used.
_HANDLER = []


def suppress_warnings(sess, call, args):
    if not _HANDLER:
        from .parse import parse
        _HANDLER.append(parse("withCallingHandlers(expr, warning = function(w) if (inherits(w, classes)) NULL)")[0])
    return Callback(_suppress(sess, dict(args)), preserve_visibility=True, frame_call=_HANDLER[0], frame_names=(),
                    depth=2)


def warnings(sess, call, args):
    if args:
        raise NotSupported("warnings() with arguments")
    batch = sess.last_warnings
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
