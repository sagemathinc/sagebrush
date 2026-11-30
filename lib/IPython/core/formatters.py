"""IPython.core.formatters: its FormatterWarning, which a display formatter's return of the wrong type is warned with
(src/runtime/index.ts returnOk), through warnings, so its filters apply as IPython's do."""

import warnings


class FormatterWarning(UserWarning):
    """Warning class for errors in formatters"""


def _warn(message):
    # (from this module, as IPython's formatters warn: a filter naming IPython.core.formatters applies, and one naming
    # the module that called display() does not)
    warnings.warn(message, FormatterWarning)
