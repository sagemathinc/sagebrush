"""matplotlib.figure for sagebrush: the Figure class, the one plt.figure() and plt.subplots() return
(defined in matplotlib.pyplot), so that `from matplotlib.figure import Figure` and
isinstance checks work as matplotlib's.

    import matplotlib.pyplot as plt
    from matplotlib.figure import Figure
"""

from matplotlib.pyplot import Figure

__all__ = ["Figure"]


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
