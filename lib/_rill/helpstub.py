"""help(), ?, example(), demo(), help.start() and help.search() as soft refusals (the best-80% plan, X1-R and the R
plan's C8): R shows its documentation and runs its examples, GPL text Sagebrush doesn't include and won't reproduce. So
each writes a note to stderr, in the form refusals take, and returns invisible NULL, and the session goes on; before, a
missing function stopped it.  Rill refuses without evaluating the topic: R evaluates a computed one
(help({cat("x"); "mean"}) prints x), which Rill doesn't do, so a topic's effects never happen here.
A package Rill provides may have texts of its own, Sagebrush's words (packages.py, HELP): ?set_units prints one while the
package is attached.
A first-use module, so it adds nothing to Rill's start."""
from .values import NULL, RVector, Sym


def _own(sess, call):
    """The help text an attached package has for this call's one topic, a name or a string, or None."""
    if len(call.args) != 1 or not isinstance(call.fn, Sym) or call.fn.name not in ("help", "?"):
        return None
    tag, topic = call.args[0]
    name = topic.name if isinstance(topic, Sym) else topic.data[0] if isinstance(topic, RVector) and topic.type == "character" and \
        len(topic.data) == 1 else None
    if name is None or tag not in (None, "topic", "package"):
        return None
    for package in sess.attached if tag != "package" else [name] if name in sess.attached else []:
        text = sess.namespaces[package].help and sess.namespaces[package].help(name + "-package" if tag == "package" else name)
        if text:
            return text
    return None


def _soft(sess, call, args):
    text = _own(sess, call)
    if text is not None:
        sess.write_out(text)
        sess.visible = False
        return NULL
    from .fmt import deparse_call_line
    # (one line, always: a newline or carriage return in the call's text, help(`mean\nsecond`), is written escaped)
    text = deparse_call_line(call).replace("\r", "\\r").replace("\n", "\\n")
    sess.write_err("Note: %s: R's help pages, examples and demos are not implemented in Sagebrush; the session "
                   "continues\n" % text)
    sess.visible = False
    return NULL


NAMES = ("help", "?", "example", "demo", "help.start", "help.search")
ENTRIES = {name: _soft for name in NAMES}
