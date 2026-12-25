"""Deprecated compatibility names for the CODATA database."""
from . import _deprecated
from ._data import _codata_k

__all__ = ["physical_constants", "value", "unit", "precision", "find", "ConstantWarning", "k", "c"]


def __dir__():
    return __all__


def __getattr__(name):
    obj = _deprecated(__name__, __all__, name)
    # SciPy 1.18.1 exposes a CODATA key under this deprecated spelling of k.
    return _codata_k if name == "k" else obj
