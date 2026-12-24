"""help(), ?, example(), demo(), help.start() and help.search() as soft refusals (the best-80% plan, X1-R and the R
plan's C8): R shows its documentation and runs its examples, GPL text Sagebrush doesn't include and won't reproduce. So
each writes a note to stderr, in the form refusals take, and returns invisible NULL, and the session goes on; before, a
missing function stopped it.  Rill refuses without evaluating the topic: R evaluates a computed one
(help({cat("x"); "mean"}) prints x), which Rill doesn't do, so a topic's effects never happen here.
A first-use module, so it adds nothing to Rill's start."""
from .values import NULL


def _soft(sess, call, args):
    from .deparse import deparse_call_line
    # (one line, always: a newline or carriage return in the call's text, help(`mean\nsecond`), is written escaped)
    text = deparse_call_line(call).replace("\r", "\\r").replace("\n", "\\n")
    sess.write_err("Note: %s: R's help pages, examples and demos are not implemented in Sagebrush; the session "
                   "continues\n" % text)
    sess.visible = False
    return NULL


NAMES = ("help", "?", "example", "demo", "help.start", "help.search")
ENTRIES = {name: _soft for name in NAMES}
