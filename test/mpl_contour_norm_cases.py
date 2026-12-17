# contourf with a norm (a LogNorm, a name, a BoundaryNorm, vmin and vmax), extensions, invalid data and levels, as Matplotlib 3.11.1 draws them (expected output: test/mpl-contour-levels.test.ts).
import warnings, math, io
import numpy as np
import matplotlib
try:
    matplotlib.use("agg")
except Exception:
    pass
import matplotlib.pyplot as plt
from matplotlib.colors import LogNorm, BoundaryNorm, ListedColormap, to_rgb
nan = float("nan")
def fc(cs):
    if hasattr(cs, "get_facecolor"):
        return [tuple(round(v * 255) for v in c[:3]) + (round(c[3] * 255),) for c in cs.get_facecolor()]
    lut = [tuple(c) for c in cs._lut]
    return lut[:1] * (cs.extend in ("min", "both")) + lut[1:-1] + lut[-1:] * (cs.extend in ("max", "both"))
def show(name, f, colors=True):
    fig, ax = plt.subplots()
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            cs = f(ax)
        print(name, [float(v) for v in cs.levels], [float(v) for v in cs.get_clim()], fc(cs) if colors else "", sorted(set(str(x.message)[:44] for x in w if "encountered" not in str(x.message))))
    except Exception as e:
        print(name, "!!", type(e).__name__, str(e)[:60])
    plt.close(fig)
matplotlib.rcParams["axes.autolimit_mode"] = "round_numbers"
show("round", lambda ax: ax.contourf([[1, 4], [1, 4]], levels=1, extend="both"), False)
matplotlib.rcParams["axes.autolimit_mode"] = "data"
show("norm linear", lambda ax: ax.contourf([[0, 1], [2, 3]], levels=[0, 1, 3], norm="linear"))
show("norm log", lambda ax: ax.contourf([[1, 10], [10, 100]], levels=[1, 10, 100], norm="log"))
show("boundary", lambda ax: ax.contourf([[0, 3], [0, 3]], levels=[0, 1, 2, 3], norm=BoundaryNorm([0, 1, 2, 3], 3), cmap=ListedColormap(["red", "lime", "blue"])))
show("log neg levels", lambda ax: ax.contourf([[1, 10], [10, 100]], norm=LogNorm(), levels=[-1, 1, 100]))
show("log zero level", lambda ax: ax.contourf([[1, 10], [10, 100]], norm=LogNorm(), levels=[0, 1, 100]))
show("log masked", lambda ax: ax.contourf([[-1, 100], [100, 100]], norm=LogNorm()))
show("log masked levels", lambda ax: ax.contourf([[-1, 100], [100, 100]], norm=LogNorm(), levels=[1, 10, 100]))
show("log vmin obj", lambda ax: ax.contourf([[1, 10], [10, 100]], norm=LogNorm(1, 100)))
show("log vmin kw", lambda ax: ax.contourf([[1, 10], [10, 100]], norm=LogNorm(), vmin=1, vmax=100))
show("log huge", lambda ax: ax.contourf([[1e304, 1e306], [1e307, 1e308]], norm=LogNorm()), False)
show("log extend", lambda ax: ax.contourf([[0.1, 1000], [0.1, 1000]], norm=LogNorm(), levels=[1, 10, 100], extend="both"))
show("lin extend", lambda ax: ax.contourf([[.22, .91], [.22, .91]], levels=2, extend="both"))
show("all nan", lambda ax: ax.contourf([[nan, nan], [nan, nan]]), False)
show("nan level", lambda ax: ax.contourf([[0, 1], [2, 3]], levels=[0, 1, nan, 3]), False)
fig, ax = plt.subplots(); n = LogNorm(1, 100, clip=True); ax.contourf([[0.1, 1000], [0.1, 1000]], norm=n, levels=[1, 10, 100], extend="both"); print("clip", n.clip)
fig, ax = plt.subplots(); cs = ax.contourf([[1, 10], [10, 100]], levels=[1, 10, 100], colors=["#ff0000", "#0000ff"], norm=LogNorm()); cb = fig.colorbar(cs); print("colors+log colorbar", cb.ax.get_yscale() == "log")
cs = ax.contourf([[0, 384], [0, 384]], levels=300); print("levels=300", len(cs.levels))
