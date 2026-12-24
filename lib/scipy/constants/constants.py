"""Deprecated compatibility names for constants and conversions."""
from . import _data, _deprecated

__all__ = sorted([name for name in dir(_data) if not name.startswith("_") and
                  name not in ("physical_constants", "quecto", "quetta", "ronna", "ronto")] +
                 ["convert_temperature", "lambda2nu", "nu2lambda"])


def __dir__():
    return __all__


def __getattr__(name):
    return _deprecated(__name__, __all__, name)
