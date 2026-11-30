"""IPython.core.formatters: its FormatterWarning, which a display formatter's return of the wrong type is warned with
(src/runtime/index.ts returnOk), through warnings, so its filters apply as IPython's do."""

import warnings


class FormatterWarning(UserWarning):
    """Warning class for errors in formatters"""


def _warn(message):
    warnings.warn(message, FormatterWarning, stacklevel=2)
