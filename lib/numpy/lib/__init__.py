"""numpy.lib: the part of NumPy's that is here, numpy.lib.stride_tricks (views of an array's memory)."""
from numpy.lib import stride_tricks

__all__ = ["stride_tricks"]

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
