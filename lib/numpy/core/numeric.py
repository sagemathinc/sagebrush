"""numpy._core.numeric under the name that pickles of NumPy 1 have for it."""

from numpy._core.numeric import _frombuffer

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
