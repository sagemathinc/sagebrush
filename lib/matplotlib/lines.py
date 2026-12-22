"""matplotlib.lines for sagebrush: Line2D, the class of what plot returns, and one made directly as a legend handle.

    import matplotlib.pyplot as plt
    from matplotlib.lines import Line2D
    fig, ax = plt.subplots()
    ax.plot([0, 1], [0, 1], color="C0")
    ax.legend(handles=[Line2D([0], [0], color="C0", label="model"),
                       Line2D([0], [0], marker="o", color="w", markerfacecolor="g", markersize=10, label="data")])
"""

from matplotlib.pyplot import Line2D

__all__ = ["Line2D"]

try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
