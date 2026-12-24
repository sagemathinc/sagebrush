"""rlang's error format for the packages' errors (dplyr's, tidyselect's, tibble's), as R 4.5.3 shows them."""

from ..eval import NotSupported, RError
from ..values import RVector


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
        return "Error%s:\n%s%s" % ("" if self.fn is None else " in `%s()`" % self.fn, first, self.message)


def outside_selection(sess, name, call):
    """The error of a selection helper called outside a selection (tidyselect as dplyr 1.2.1 has it, rill-tests/dplyr/test_18.R).
    Its text is known for arguments that are constants: another's own error would come first."""
    err = RlangError("`%s()` must be used within a *selecting* function.\n\u2139 See "
                     "<https://tidyselect.r-lib.org/reference/faq-selection-context.html> for\n  details." % name, None, None)
    err.callless = err.no_call = True
    err.kind = ("rlang_error", "error", "condition")
    plain = all(isinstance(a, RVector) for _, a in call.args) and (call.args or name in ("everything", "last_col"))
    if not plain or sess.options["width"] != 80:
        err.refusal = NotSupported("%s() outside a selection" % name)
    return err
