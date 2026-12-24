"""rlang's error format for the packages' errors (dplyr's, tidyselect's, tibble's), as R 4.5.3 shows them."""

from ..eval import RError


# (R 4.5.3 breaks its line elsewhere at top level than in conditionMessage)
OUTSIDE = "Must only be used inside data-masking verbs like `mutate()`, `filter()`,\nand `group_by()`."
OUTSIDE_SHOWN = "Must only be used inside data-masking verbs like `mutate()`,\n  `filter()`, and `group_by()`."


class RlangError(RError):
    """An error a package reports as rlang does (dplyr's): message is its conditionMessage (what try() prints after
    "Error in <call> : "), and at top level R writes "Error in `fn()`:" and the message's lines instead, the first
    marked "! " unless it is an "ℹ" line (_rill's _run reads top_level())."""

    def __init__(self, message, call, fn):
        RError.__init__(self, message, call)
        self.fn = fn

    def top_level(self):
        if self.message == OUTSIDE:
            return "Error in `%s()`:\n! %s" % (self.fn, OUTSIDE_SHOWN)
        first = "" if self.message.startswith("ℹ") else "! "
        return "Error in `%s()`:\n%s%s" % (self.fn, first, self.message)
