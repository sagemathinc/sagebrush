# The limits, scales and autoscaling of a colorbar's Axes after calls on it, before and after a drawing: the output is
# Matplotlib 3.11.1's (test/mpl_colorbar_limits_cases.out).
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.colors import BoundaryNorm, LogNorm

A = np.arange(12.0).reshape(3, 4)
NORMS = {
    "bands": lambda: {"norm": BoundaryNorm([0, 1, 4, 9, 11], 256)},
    "bands both": lambda: {"norm": BoundaryNorm([1, 2, 5], 256, extend="both")},
    "linear": lambda: {},
    "log": lambda: {"norm": LogNorm(1, 11)},
}
KWARGS = {"plain": {}, "horizontal": {"orientation": "horizontal"}, "ticks": {"ticks": [0, 4, 20]}, "boundaries": {"boundaries": [0, 2, 3, 9]}}
ACTIONS = {
    "nothing": lambda cb: None,
    "autoscale": lambda cb: cb.ax.autoscale(),
    "autoscale_view": lambda cb: cb.ax.autoscale_view(),
    "linear": lambda cb: (cb.ax.set_yscale("linear"), cb.ax.set_xscale("linear")),
    "set_ylim": lambda cb: cb.ax.set_ylim(1, 8),
    "set_ticks": lambda cb: cb.set_ticks([-3, 2, 30]),
    "set_yticks": lambda cb: cb.ax.set_yticks([-3, 2, 30]),
    "plot": lambda cb: cb.ax.plot([0, 1], [3, 40]),
    "axhline": lambda cb: cb.ax.axhline(20),
    "invert": lambda cb: cb.ax.invert_yaxis(),
}


def r(x):
    return tuple(round(float(v), 6) for v in x)


def state(cb):
    ax = cb.ax
    return (r(ax.get_xlim()), r(ax.get_ylim()), ax.get_xscale(), ax.get_yscale(), ax.get_autoscalex_on(), ax.get_autoscaley_on())


for n, norm in NORMS.items():
    for k, kw in KWARGS.items():
        for a, action in ACTIONS.items():
            fig, ax = plt.subplots()
            cb = fig.colorbar(ax.imshow(A, **norm()), ax=ax, **kw)
            action(cb)
            before = state(cb)
            fig.canvas.draw()
            print(n, k, a, before, "same drawn" if state(cb) == before else state(cb), r(cb.get_ticks()))
            plt.close(fig)
