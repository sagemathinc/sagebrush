"""IPython.core.formatters: its FormatterWarning, which a display formatter's return of the wrong type is warned with
(src/runtime/index.ts returnOk), through warnings, so its filters apply as IPython's do."""

import sys
import warnings


class FormatterWarning(UserWarning):
    """Warning class for errors in formatters"""


def _safe_repr(obj):
    # (as IPython's: the exception still being handled while its repr is made)
    try:
        return repr(obj)
    except Exception as e:
        return "un-repr-able object (%r)" % e


def _check_return(format_type, r, expected, obj):
    # (as IPython's BaseFormatter._check_return: the text, the object's repr made here; what the repr printed to the
    # session's own stdout goes out before the warning, as IPython's kernel streams it; a stdout the caller replaced is
    # left alone)
    text = ("%s formatter returned invalid type %s (expected %s) for object: %s"
            % (format_type, type(r), expected, _safe_repr(obj)))
    if sys.stdout is sys.__stdout__:
        sys.stdout.flush()
    warnings.warn(text, FormatterWarning)


def _call(format_type, r, expected, obj):
    # (BaseFormatter.__call__'s frame, which calls _check_return)
    _check_return(format_type, r, expected, obj)


def _warn(format_type, r, expected, obj):
    # (DisplayFormatter.format's frame: from this module, as IPython's formatters warn, so a filter naming
    # IPython.core.formatters applies and one naming the module that called display() does not; a warning the object's
    # __repr__ gives finds IPython's frames above it, this module's to a stacklevel of 5)
    _call(format_type, r, expected, obj)
