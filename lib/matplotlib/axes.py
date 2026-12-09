"""matplotlib.axes for sagebrush: the Axes class, the one plt.subplots() and fig.add_subplot() return
(defined in matplotlib.pyplot), so that `from matplotlib.axes import Axes` and
isinstance checks work as matplotlib's.

    import matplotlib.pyplot as plt
    from matplotlib.axes import Axes
"""

from matplotlib.pyplot import Axes

__all__ = ["Axes"]


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
