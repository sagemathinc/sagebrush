# What scatter returns read back through matplotlib's PathCollection getters: get_offsets (the points as given, float,
# n x 2), get_sizes (as given, 36.0 by default), get_array (the mapped values, None when colors are given),
# get_facecolors/get_edgecolors (RGBA rows, one for a single color), and set_offsets read back.
# test/mpl-scatter-getters.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def rows(a):
    return [[round(float(v), 6) for v in r] for r in np.asarray(a).tolist()]


def show(label, s):
    try:
        arr = s.get_array()
        out = (np.asarray(s.get_offsets()).dtype.name, rows(s.get_offsets()), np.asarray(s.get_sizes()).tolist(),
               None if arr is None else np.asarray(arr).tolist(), rows(s.get_facecolors()), rows(s.get_edgecolors()))
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out)


fig, ax = plt.subplots()
show("default", ax.scatter([1, 2], [3, 4]))
show("s scalar", ax.scatter([1, 2], [3, 4], s=20))
show("s list", ax.scatter([1, 2], [3, 4], s=[10, 20]))
show("s floats", ax.scatter([1, 2], [3, 4], s=np.array([4.5, 9.0])))
show("color name", ax.scatter([1, 2], [3, 4], color="red"))
show("color hex", ax.scatter([1], [3], color="#00ff0080"))
show("c colors", ax.scatter([1, 2], [3, 4], c=["r", "b"]))
show("c rgb rows", ax.scatter([1, 2], [3, 4], c=[(1, 0, 0), (0, 0, 1)]))
show("alpha", ax.scatter([1], [1], color="red", alpha=0.5))
show("edge", ax.scatter([1], [1], color="red", edgecolors="k"))
show("edge alpha", ax.scatter([1], [1], color="red", edgecolors="k", alpha=0.25))
show("int arrays", ax.scatter(np.array([1, 2]), np.array([3, 4])))
show("empty", ax.scatter([], []))
fig.canvas.draw()
fig, ax = plt.subplots()
m = ax.scatter([1, 2, 3], [1, 2, 3], c=[1, 2, 3])
m2 = ax.scatter([1, 2], [1, 2], c=[0.0, 10.0], cmap="gray", alpha=0.5)
fig.canvas.draw()
show("mapped, drawn", m)
show("mapped gray alpha, drawn", m2)
fig, ax = plt.subplots()
s = ax.scatter([1, 2], [3, 4])
s.set_offsets([[5, 6], [7, 8]])
show("set_offsets", s)
plt.figure()
show("pyplot", plt.scatter([0.5], [1.5], s=50, color="g"))

# set_offsets with three columns: each point's first two read back, the drawing unchanged
fig, ax = plt.subplots()
s = ax.scatter([1, 2], [3, 4])
s.set_offsets([[5, 6, 9], [7, 8, 10]])
show("set_offsets 3 columns", s)
# a single color as c: one row whatever the number of points, also with no points
fig, ax = plt.subplots()
show("c single name", ax.scatter([1, 2], [3, 4], c="g"))
show("c one-item list", ax.scatter([1, 2], [3, 4], c=["g"]))
show("c one rgb row", ax.scatter([1, 2], [3, 4], c=[(0.2, 0.3, 0.4)]))
show("c red no points", ax.scatter([], [], c="red"))
# 'none': no rows
show("color none alpha", ax.scatter([1, 2], [3, 4], color="none", alpha=0.4))
show("c none", ax.scatter([1, 2], [3, 4], c="none"))
# an alpha per point
show("alpha per point colors", ax.scatter([1, 2], [3, 4], c=["red", "blue"], alpha=[0.2, 0.7]))
# sizes from a buffer
import array
show("s array.array", ax.scatter([1, 2], [3, 4], s=array.array("f", [5.25, 7.5])))
show("s memoryview", ax.scatter([1, 2], [3, 4], s=memoryview(array.array("f", [5.25, 7.5]))))
fig.canvas.draw()
# mapped: a masked value is the transparent bad color, alpha not on it; an edge color under per-point alpha; the
# colors as the norm is now
fig, ax = plt.subplots()
m1 = ax.scatter([1, 2], [3, 4], c=[0, float("inf")])
m2 = ax.scatter([1, 2], [3, 4], c=[0, 2], norm="log", vmin=1, vmax=2, alpha=0.4)
m3 = ax.scatter([1, 2], [3, 4], c=[0, 1], edgecolors="red", alpha=[0.2, 0.7])
from matplotlib.colors import Normalize
nrm = Normalize(0, 1)
m4 = ax.scatter([1, 2], [3, 4], c=[0, 1], cmap="gray", norm=nrm)
fig.canvas.draw()
print("masked rows", rows(m1.get_facecolors()), rows(m1.get_edgecolors()))
print("log masked alpha", rows(m2.get_facecolors()), rows(m2.get_edgecolors()))
print("mapped edge alpha", rows(m3.get_edgecolors()))
nrm.vmax = 2
fig.canvas.draw()
print("norm changed", rows(m4.get_facecolors()), m4.get_clim())
# a color cycle set by name: its colors as given
with matplotlib.rc_context({"axes.prop_cycle": matplotlib.cycler(color=["g", "r"])}):
    fig, ax = plt.subplots()
    show("cycle by name", ax.scatter([1], [2]))
