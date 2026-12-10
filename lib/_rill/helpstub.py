"""help(), ?, example(), demo(), help.start() and help.search() as soft refusals (the best-80% plan, X1-R and the R
plan's C8): R shows its documentation and runs its examples, GPL text Sagebrush doesn't include and won't reproduce. So
each writes a note to stderr, in the form refusals take, and returns invisible NULL, and the session goes on; before, a
missing function stopped it.  The topic is never evaluated (R reads it as a name: help(mean), ?mean, example(mean)).
A first-use module, so it adds nothing to Rill's start."""
from .values import NULL


def _soft(sess, call, args):
    from .fmt import deparse_call_line
    sess.write_err("Note: %s: R's help pages, examples and demos are not implemented in Sagebrush; the session "
                   "continues\n" % deparse_call_line(call))
    sess.visible = False
    return NULL


NAMES = ("help", "?", "??", "example", "demo", "help.start", "help.search")
ENTRIES = {name: _soft for name in NAMES}
