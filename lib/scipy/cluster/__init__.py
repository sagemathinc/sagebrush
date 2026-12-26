"""scipy.cluster for Sagebrush: hierarchical clustering (scipy.cluster.hierarchy)."""

__all__ = ["hierarchy"]

from . import hierarchy

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
