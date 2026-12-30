"""numpy._core under the name that pickles of NumPy 1 have for it: what those name, and nothing else."""

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
