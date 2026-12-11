"""rlang's error format for the packages' errors (dplyr's, tidyselect's, tibble's), as R 4.5.3 shows them."""

from ..eval import RError


class RlangError(RError):
    """An error a package reports as rlang does (dplyr's): message is its conditionMessage (what try() prints after
    "Error in <call> : "), and at top level R writes "Error in `fn()`:" and the message's lines instead, the first
    marked "! " unless it is an "ℹ" line (_rill's _run reads top_level())."""

    def __init__(self, message, call, fn):
        RError.__init__(self, message, call)
        self.fn = fn

    def top_level(self):
        first = "" if self.message.startswith("ℹ") else "! "
        return "Error in `%s()`:\n%s%s" % (self.fn, first, self.message)
