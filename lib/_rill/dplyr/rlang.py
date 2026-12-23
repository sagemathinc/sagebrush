"""rlang's error format for the packages' errors (dplyr's, tidyselect's, tibble's), as R 4.5.3 shows them."""

from ..eval import RError
from ..fmt import deparse
from ..values import Lang, Sym


# (R 4.5.3 breaks its line elsewhere at top level than in conditionMessage)
OUTSIDE = "Must only be used inside data-masking verbs like `mutate()`, `filter()`,\nand `group_by()`."
OUTSIDE_SHOWN = "Must only be used inside data-masking verbs like `mutate()`,\n  `filter()`, and `group_by()`."


def qualified_by(f, packages):
    """Whether f is pkg::name for one of these packages."""
    return (isinstance(f, Lang) and isinstance(f.fn, Sym) and f.fn.name in ("::", ":::") and len(f.args) == 2
            and all(isinstance(a, Sym) for _, a in f.args) and f.args[0][1].name in packages)


def called_as(call, fn):
    """The name the program called dplyr's function fn by: m <- mutate; m(d) is `m()`, dplyr::mutate(d)
    `dplyr::mutate()` (dplyr 1.2.1)."""
    shown = getattr(call, "shown", None)
    if shown is None or not isinstance(call.fn, Sym) or call.fn.name.split("::")[-1] != fn:
        return fn
    if isinstance(shown.fn, Sym):
        return fn if "::" in shown.fn.name else shown.fn.name
    return deparse(shown.fn)


class RlangError(RError):
    """An error a package reports as rlang does (dplyr's): message is its conditionMessage (what try() prints after
    "Error in <call> : "), and at top level R writes "Error in `fn()`:" and the message's lines instead, the first
    marked "! " unless it is an "ℹ" line (_rill's _run reads top_level())."""

    def __init__(self, message, call, fn):
        RError.__init__(self, message, call)
        self.fn = called_as(call, fn)

    def top_level(self):
        if self.message == OUTSIDE:
            return "Error in `%s()`:\n! %s" % (self.fn, OUTSIDE_SHOWN)
        first = "" if self.message.startswith("ℹ") else "! "
        return "Error in `%s()`:\n%s%s" % (self.fn, first, self.message)
