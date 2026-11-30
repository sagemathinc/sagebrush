"""IPython.core.formatters: its FormatterWarning, which a display formatter's return of the wrong type is warned with
(src/runtime/index.ts returnOk), through warnings, so its filters apply as IPython's do."""

import warnings


class FormatterWarning(UserWarning):
    """Warning class for errors in formatters"""


def _safe_repr(obj):
    # (as IPython's: the exception still being handled while its repr is made)
    try:
        return repr(obj)
    except Exception as e:
        return "un-repr-able object (%r)" % e


def _warn(format_type, r, expected, obj):
    # (from this module, as IPython's formatters warn: a filter naming IPython.core.formatters applies, and one naming
    # the module that called display() does not; the object's repr is made here too, so a warning its __repr__ gives
    # is this module's as well)
    warnings.warn("%s formatter returned invalid type %s (expected %s) for object: %s"
                  % (format_type, type(r), expected, _safe_repr(obj)), FormatterWarning)
