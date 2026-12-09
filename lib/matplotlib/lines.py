"""matplotlib.lines for sagebrush: the Line2D class, the one ax.plot() returns a list of
(defined in matplotlib.pyplot), so that `from matplotlib.lines import Line2D` and
isinstance checks work as matplotlib's.

    import matplotlib.pyplot as plt
    from matplotlib.lines import Line2D
"""

from matplotlib.pyplot import Line2D

__all__ = ["Line2D"]


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
