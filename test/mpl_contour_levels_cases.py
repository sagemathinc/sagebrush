# contourf's automatic levels, as Matplotlib 3.11.1 chooses them (expected output: test/mpl-contour-levels.test.ts).
import warnings
import numpy as np
import matplotlib
matplotlib.use("svg")
import matplotlib.pyplot as plt
from matplotlib.colors import LogNorm

Z = [[0, 1], [2, 3]]


class L:
    def tick_values(self, lo, hi):
        return [0.0, 1.0, 3.0]


class Sym:
    _symmetric = True

    def tick_values(self, lo, hi):
        return [-5.0, 0.0, 5.0]


def show(name, f):
    fig, ax = plt.subplots()
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            cs = f(ax)
        print(name, type(cs.levels).__name__, [float(v) for v in cs.levels], [str(x.message) for x in w])
    except Exception as e:
        print(name, "!!", type(e).__name__, e)
    plt.close(fig)
    return


show("default", lambda ax: ax.contourf(Z))
show("levels=1", lambda ax: ax.contourf([[1, 8], [1, 8]], levels=1))
show("levels=0", lambda ax: ax.contourf(Z, levels=0))
show("levels=3", lambda ax: ax.contourf(Z, levels=3))
show("levels=20", lambda ax: ax.contourf(Z, levels=20))
show("lognorm", lambda ax: ax.contourf([[1, 10], [10, 100]], norm=LogNorm()))
show("lognorm levels=2", lambda ax: ax.contourf([[1, 10], [10, 1e6]], levels=2, norm=LogNorm()))
show("lognorm zero masked", lambda ax: ax.contourf([[0, 10], [10, 100]], norm=LogNorm()))
show("extend both", lambda ax: ax.contourf([[.22, .91], [.22, .91]], levels=2, extend="both"))
show("extend min", lambda ax: ax.contourf(Z, extend="min"))
show("extend max", lambda ax: ax.contourf(Z, extend="max"))
show("constant zero", lambda ax: ax.contourf([[0, 0], [0, 0]]))
show("constant 5", lambda ax: ax.contourf([[5, 5], [5, 5]]))
show("locator", lambda ax: ax.contourf(Z, locator=L()))
show("symmetric locator", lambda ax: ax.contourf(Z, locator=Sym()))
show("inf sample", lambda ax: ax.contourf([[float("inf"), 1], [2, 3]]))
show("nan sample", lambda ax: ax.contourf([[float("nan"), 1], [2, 3]]))
show("big offset", lambda ax: ax.contourf([[1e6, 1e6 + 1], [1e6 + 2, 1e6 + 3]]))
show("tiny range", lambda ax: ax.contourf([[0, 1e-9], [2e-9, 3e-9]]))
show("negative", lambda ax: ax.contourf([[-7, -1], [2, 13]]))
show("bool", lambda ax: ax.contourf(np.array([[True, False], [False, True]])))
show("explicit", lambda ax: ax.contourf(Z, levels=[0, 1, 3]))
show("positional", lambda ax: ax.contourf(Z, [0, 2, 3]))
show("decreasing", lambda ax: ax.contourf(Z, levels=[2, 1]))
show("one level", lambda ax: ax.contourf(Z, levels=[1]))
fig, ax = plt.subplots()
cs = ax.contourf(Z, levels=[0, 1, 3])
r = cs.levels * 2
print("levels * 2", type(r).__name__, [float(v) for v in r], cs.levels.dtype, cs.levels.shape)
fig, ax = plt.subplots()
cs = ax.contourf([[1, 10], [10, 100]], norm=LogNorm())
print("lognorm limits", float(cs.norm.vmin), float(cs.norm.vmax))
