"""numpy._core.multiarray under the name that pickles of NumPy 1 have for it."""

from numpy._core.multiarray import _reconstruct, scalar

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
