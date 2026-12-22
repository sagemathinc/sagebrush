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
# sizes from a 64-bit integer buffer
fig, ax = plt.subplots()
show("s array.array q", ax.scatter([1, 2], [3, 4], s=array.array("q", [5, 7])))
show("s array.array Q", ax.scatter([1, 2], [3, 4], s=array.array("Q", [5, 7])))
# colors given are read when the points are made: a list changed after, a cycle color under a context left
cl = ["red", "blue"]
mut = ax.scatter([1, 2], [3, 4], c=cl)
cl[0] = "green"
show("c list changed after", mut)
with matplotlib.rc_context({"axes.prop_cycle": matplotlib.cycler(color=["g", "r"])}):
    c0 = ax.scatter([1], [2], c="C0", edgecolors="C1")
show("C0 after context", c0)
# an explicit transparent color keeps the alpha given
show("transparent black alpha", ax.scatter([1, 2], [3, 4], c=[(0, 0, 0, 0), (1, 0, 0, 1)], alpha=0.5))
show("transparent name alpha", ax.scatter([1], [2], color=(0, 0, 0, 0), alpha=[0.3]))
# mapped: a point left out (position or size not finite) is transparent; a colormap's transparent color takes alpha
from matplotlib.colors import ListedColormap
fig, ax = plt.subplots()
d1 = ax.scatter([1, float("nan"), 3], [1, 2, 3], c=[0, 1, 2], cmap="gray", alpha=0.5)
d2 = ax.scatter([1, 2, 3], [1, 2, 3], s=[10, float("nan"), 30], c=[0, 1, 2], cmap="gray")
d3 = ax.scatter([1, 2], [1, 2], c=[0, 1], cmap=ListedColormap([(0, 0, 0, 0), (1, 0, 0, 1)]), alpha=[0.4, 0.7])
fig.canvas.draw()
print("mapped nan x", rows(d1.get_facecolors()))
print("mapped nan size", rows(d2.get_facecolors()))
print("listed transparent alpha", rows(d3.get_facecolors()))
# a marker of lines only: its edge the face color, edgecolors aside
import warnings
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    show("marker x edgecolors", ax.scatter([1], [2], color="red", marker="x", edgecolors="blue"))
    show("marker + edgecolors none", ax.scatter([1], [2], color="red", marker="+", edgecolors="none"))
show("marker o edgecolors", ax.scatter([1], [2], color="red", marker="o", edgecolors="blue"))
# a colormap that reads alpha in its __call__: the mapped colors are cmap(values, alpha=alpha), not alpha set after
import numpy as np


class AlphaZero(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        if alpha is not None:
            X = np.zeros_like(np.asarray(X, dtype=float))
        return super().__call__(X, alpha=alpha, bytes=bytes)


fig, ax = plt.subplots()
az = ax.scatter([1, 2], [3, 4], c=[0, 1], cmap=AlphaZero(["red", "blue"]), alpha=0.4)
fig.canvas.draw()
print("alpha-aware colormap", rows(az.get_facecolors()), rows(az.get_edgecolors()))
# sizes read when the points are made: a list changed after, a buffer released after; a 64-bit buffer's type kept
fig, ax = plt.subplots()
sl = [5, 7]
ms = ax.scatter([1, 2], [3, 4], s=sl)
sl[0] = 99
mv = memoryview(array.array("d", [5.0, 7.0]))
mr = ax.scatter([1, 2], [3, 4], s=mv)
mv.release()
mq = ax.scatter([1, 2], [3, 4], s=memoryview(array.array("Q", [5, 7])))
print("sizes kept", ms.get_sizes().tolist(), mr.get_sizes().tolist(), str(mq.get_sizes().dtype), mq.get_sizes().tolist())
# a 'none' among colors given as a list: transparent black, the alpha given on it too
show("c none in list alpha", ax.scatter([1, 2], [3, 4], c=["none", "#00000000"], alpha=0.5))
# line-only markers: an asterisk tuple, the rc marker, edge colors per point
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    show("marker asterisk tuple", ax.scatter([1], [2], color="red", marker=(5, 2, 0), edgecolors="none"))
    with matplotlib.rc_context({"scatter.marker": "x"}):
        show("rc scatter.marker x", ax.scatter([1], [2], color="red", edgecolors="none"))
    show("marker x edgecolors list", ax.scatter([1], [2], color="red", marker="x", edgecolors=["blue", "green"]))
show("marker star tuple", ax.scatter([1], [2], color="red", marker=(5, 1, 0), edgecolors="blue"))
with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always")
    ax.scatter([1], [2], color="red", marker="+", edgecolors="blue")
print("unfilled warning", [str(w.message) for w in caught])
# plotnonfinite: a point at a non-finite position kept, its color mapped; a colormap's own call on a left-out value


class Green(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        return np.tile([0.0, 1.0, 0.0, 1.0], (np.size(X), 1))


fig, ax = plt.subplots()
pn = ax.scatter([1, float("nan"), 3], [1, 2, 3], c=[0, 1, 2], cmap="gray", plotnonfinite=True)
gr = ax.scatter([1, float("nan"), 3], [1, 2, 3], c=[0, 1, 2], cmap=Green(["g"]))
fig.canvas.draw()
print("plotnonfinite", rows(pn.get_facecolors()))
print("colormap own call on left out", rows(gr.get_facecolors()))
# alpha per point given as a list subclass that can't be copied, or a memoryview


class NoCopy(list):
    def __copy__(self):
        raise TypeError("no copy")


fig, ax = plt.subplots()
show("alpha list subclass", ax.scatter([1, 2], [3, 4], color="red", alpha=NoCopy([0.25, 0.75])))
show("alpha memoryview", ax.scatter([1, 2], [3, 4], color="red", alpha=memoryview(array.array("d", [0.25, 0.75]))))
# plotnonfinite: the value of a point at a non-finite position in the norm's scaling
fig, ax = plt.subplots()
pn2 = ax.scatter([1, float("nan"), 3], [1, 2, 3], c=[0, 2, 1], cmap="gray", plotnonfinite=True)
# a colormap's own call on a left-out point: its value as data, not NaN


class NanRed(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        a = np.asarray(X, dtype=float).ravel()
        return np.array([[1.0, 0.0, 0.0, 1.0] if np.isnan(v) else [0.0, 0.0, 1.0, 1.0] for v in a])


nr = ax.scatter([1, float("nan"), 3], [1, 2, 3], c=[0, 1, 2], cmap=NanRed(["k"]))
# alpha per point: a memoryview with mapped colors; a numpy array changed before the drawing
mva = ax.scatter([1, 2], [3, 4], c=[0, 1], cmap="gray", alpha=memoryview(array.array("d", [0.25, 0.75])))
al1 = np.array([0.25, 0.75])
la1 = ax.scatter([1, 2], [3, 4], c=[0, 1], cmap="gray", alpha=al1)
al1[0] = 0.5
al2 = np.array([0.25, 0.75])
la2 = ax.scatter([1, 2], [3, 4], color="red", alpha=al2)
al2[0] = 0.5
# and an array.array or a memoryview whose buffer changes before the drawing
al3 = array.array("d", [0.25, 0.75])
la3 = ax.scatter([1, 2], [3, 4], color="red", alpha=al3)
al3[0] = 0.5
al4 = array.array("d", [0.25, 0.75])
la4 = ax.scatter([1, 2], [3, 4], c=[0, 1], cmap="gray", alpha=memoryview(al4))
al4[0] = 0.5
fig.canvas.draw()
print("plotnonfinite scaling", rows(pn2.get_facecolors()), rows(pn2.get_edgecolors()))
print("colormap own call data", rows(nr.get_facecolors()), rows(nr.get_edgecolors()))
print("mapped alpha memoryview", rows(mva.get_facecolors()), rows(mva.get_edgecolors()))
print("alpha array changed", rows(la1.get_facecolors()), rows(la1.get_edgecolors()), rows(la2.get_facecolors()),
      rows(la2.get_edgecolors()))
print("alpha buffer changed", rows(la3.get_facecolors()), rows(la3.get_edgecolors()), rows(la4.get_facecolors()),
      rows(la4.get_edgecolors()))
# alpha per point as a column array or a nested list; a memoryview whose buffer changes before the drawing


class FlatAlpha(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        return super().__call__(X, alpha=None if alpha is None else np.ravel(alpha), bytes=bytes)


fig, ax = plt.subplots()
ca = ax.scatter([1, 2], [1, 2], c=[0, 1], cmap="gray", alpha=np.array([[0.25], [0.75]]))
na = ax.scatter([1, 2], [1, 2], c=[0, 1], cmap=FlatAlpha(["black", "white"]), alpha=[[0.25, 0.75]])


class F32Lime(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        out = np.array(super().__call__(X, alpha=alpha, bytes=bytes), dtype=float)
        if isinstance(alpha, np.ndarray) and alpha.dtype == np.float32:
            out[0, :3] = (0.0, 1.0, 0.0)
        return out


fa = ax.scatter([1, 2], [1, 2], c=[0, 1], cmap=F32Lime(["red", "white"]), alpha=np.array([0.25, 0.75], dtype=np.float32))
# plotnonfinite with every position non-finite: the values still scale the norm
pa = ax.scatter([float("nan"), float("nan")], [1, 2], c=[1, 2], cmap="gray", plotnonfinite=True)
fig.canvas.draw()
print("alpha column array", rows(ca.get_facecolors()), rows(ca.get_edgecolors()))
print("alpha nested list", rows(na.get_facecolors()), rows(na.get_edgecolors()))
print("alpha float32 to the colormap", rows(fa.get_facecolors()), rows(fa.get_edgecolors()))
print("plotnonfinite all positions", rows(pa.get_facecolors()), rows(pa.get_edgecolors()))
# x, y and s of any shape: flattened, as matplotlib's scatter ravels them
g1 = ax.scatter([[1, 2]], [[3, 4]])
g2 = ax.scatter(np.array([[1, 2]]), np.array([[3, 4]]), s=np.array([[10, 20]]))
print("2-D x y", rows(g1.get_offsets()), rows(g2.get_offsets()), np.asarray(g2.get_sizes()).tolist())
# sizes of any shape (a column, one for all, a row with a NaN under mapped colors, a list of arrays), x as a list of
# array rows; ragged, unequal and string inputs refused, as matplotlib's scatter
fig, ax = plt.subplots()
k1 = ax.scatter([1, 2], [3, 4], s=[[10], [20]], c=[0, 1], cmap="gray")
k2 = ax.scatter([1, 2], [3, 4], s=[[10]])
k3 = ax.scatter([1, 2, 3], [4, 5, 6], s=[[10, float("nan"), 30]], c=[0, 1, 2], cmap="gray")
k4 = ax.scatter([np.array([1, 2]), np.array([3, 4])], [[5, 6], [7, 8]], s=[np.array([5, 6, 7, 8])])
import io
svg = io.BytesIO()
fig.savefig(svg, format="svg")
print("shaped sizes", np.asarray(k1.get_sizes()).tolist(), np.asarray(k2.get_sizes()).tolist(),
      rows(k3.get_facecolors())[1], rows(k4.get_offsets()), np.asarray(k4.get_sizes()).tolist())
for label, args, kw in [("ragged x", ([[1, 2], [3]], [[4, 5, 6]]), {}), ("ragged s", ([1, 2, 3], [4, 5, 6]), {"s": [[5, 6], [7]]}),
                        ("unequal x y", ([[1, 2], [3, 4]], [[5, 6]]), {}), ("s too long", ([[1, 2]], [[3, 4]]), {"s": [[5, 6, 7]]}),
                        ("s empty", ([[1, 2]], [[3, 4]]), {"s": [[]]}), ("s strings", ([1, 2], [3, 4]), {"s": [["10", "20"]]})]:
    try:
        ax.scatter(*args, **kw)
        print(label, "accepted")
    except ValueError:
        print(label, "ValueError")
try:
    ax.scatter([1, 2], [3, 4], s=iter([10, 20]))
    print("s iterator", "accepted")
except ValueError:
    print("s iterator", "ValueError")
# exported to SVG: one size given before set_offsets adds a point, and one size that isn't finite (a marker of no
# size): the export succeeds and writes no number that isn't finite (Matplotlib's markers are <use> of a path, a
# degenerate one for those sizes, so the check reads the SVG's numbers, not any one element's attribute)
import re
fig, ax = plt.subplots()
e1 = ax.scatter([], [], s=[10])
e1.set_offsets([[1, 3]])
ax.scatter([1, 2], [3, 4], s=[[float("nan")]], c=[0, 1], cmap="gray")
ax.scatter([1, 2], [3, 4], s=[[float("inf")]], c=[0, 1], cmap="gray")
svg = io.BytesIO()
fig.savefig(svg, format="svg")
print("one size exported", re.findall(r'(?i)\b(?:nan|inf|infinity)\b', svg.getvalue().decode()))
# a colormap's own call on a value the norm masks (LogNorm's non-positive one): finite data (1.0), not NaN
from matplotlib.colors import LogNorm


class ValueGray(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        a = np.asarray(X, dtype=float).ravel()
        return np.array([[1.0, 0.0, 0.0, 1.0] if np.isnan(v) else [v, v, v, 1.0] for v in a])


fig, ax = plt.subplots()
ln1 = ax.scatter([1, float("nan"), 3], [1, 2, 3], c=[1, -1, 10], norm=LogNorm(), cmap=NanRed(["k"]))
ln2 = ax.scatter([1, 2, 3, 4], [1, 2, 3, 4], c=[1, 0, 10, -2], norm=LogNorm(vmin=1, vmax=100),
                 cmap=ValueGray(["k"]))
fig.canvas.draw()
print("colormap own call log masked", rows(ln1.get_facecolors()), rows(ln2.get_facecolors()))
# a colormap forwarding to ListedColormap's call: LogNorm's masked values the "bad" color (transparent); a NaN another
# norm returns stays NaN for a colormap's own call (red here), at 1e308 too
from matplotlib.colors import Normalize


class Forward(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        return super().__call__(X, alpha=alpha, bytes=bytes)


class NegNan(Normalize):
    def __call__(self, value, clip=None):
        return np.where(np.asarray(value) < 0, np.nan, value)


fig, ax = plt.subplots()
fw = ax.scatter(range(5), range(5), c=[1, 0, -2, 10, 100], norm=LogNorm(1, 100), cmap=Forward(["black", "white"]))
nn = ax.scatter([1, 2], [1, 2], c=[-1, 0.25], norm=NegNan(0, 1), cmap=ValueGray(["k"]))
big = ax.scatter([1, 2], [1, 2], c=[-1e308, 1e308], norm=Normalize(-1e308, 1e308), cmap=ValueGray(["k"]))
fig.canvas.draw()
print("colormap own call masked kept", rows(fw.get_facecolors()[1:3]), rows(fw.get_edgecolors()[1:3]),
      rows(nn.get_facecolors()[:1]), rows(nn.get_edgecolors()[:1]), rows(big.get_facecolors()[1:]),
      rows(big.get_edgecolors()[1:]))
# a colormap forwarding a slice or a copy (the mask kept in matplotlib): the "bad" color; a LogNorm subclass's own call
# returning NaN for a finite value: NaN, unmasked (red here)


class ForwardSlice(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        return super().__call__(X[:], alpha=alpha, bytes=bytes)


class ForwardCopy(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        return super().__call__(X.copy(), alpha=alpha, bytes=bytes)


class LogNanBelow2(LogNorm):
    def __call__(self, X, clip=None):
        return np.where(np.asarray(X) < 2, np.nan, super().__call__(X, clip=clip))


fig, ax = plt.subplots()
fs = ax.scatter(range(5), range(5), c=[1, 0, -2, 10, 100], norm=LogNorm(1, 100), cmap=ForwardSlice(["black", "white"]))
fc = ax.scatter(range(5), range(5), c=[1, 0, -2, 10, 100], norm=LogNorm(1, 100), cmap=ForwardCopy(["black", "white"]))
ls = ax.scatter(range(3), range(3), c=[1, 10, 100], norm=LogNanBelow2(1, 100), cmap=ValueGray(["k"]))
fig.canvas.draw()
print("colormap own call masked forwarded", rows(fs.get_facecolors()[1:3]), rows(fs.get_edgecolors()[1:3]),
      rows(fc.get_facecolors()[1:3]), rows(fc.get_edgecolors()[1:3]), rows(ls.get_facecolors()[:1]),
      rows(ls.get_edgecolors()[:1]))
# get_offsets and get_sizes return the collection's own arrays, not copies: a write through either is kept (#4048)
wt = plt.scatter([1, 2], [3, 4], s=[7, 8])
wt.get_offsets()[0, 0] = 9
wt.get_sizes()[0] = 9
print("getters write through", wt.get_offsets()[0, 0], wt.get_sizes()[0])
# what .tolist() hides: the sizes' dtype and shape (a float32 buffer stays float32), the colors' shape and dtype
# ('none' is (0, 4), not (0,)), edges given apart from the faces, before and after the drawing; mapped colors after it


def meta(a):
    # the getter's own result, not np.asarray of it: a list would have no dtype or shape to print
    try:
        return (type(a).__name__, a.dtype.name, a.shape)
    except AttributeError as e:
        return (type(a).__name__, "AttributeError: %s" % e)


def kinds(s):
    return meta(s.get_sizes()) + meta(s.get_facecolors()) + meta(s.get_edgecolors())


fig, ax = plt.subplots()
kc = [("default", ax.scatter([1, 2], [3, 4])),
      ("s scalar", ax.scatter([1, 2], [3, 4], s=20)),
      ("s list", ax.scatter([1, 2], [3, 4], s=[10, 20])),
      ("s float32 array", ax.scatter([1, 2], [3, 4], s=np.array([4.5, 9.0], dtype=np.float32))),
      ("s array.array f", ax.scatter([1, 2], [3, 4], s=array.array("f", [5.25, 7.5]))),
      ("s memoryview f", ax.scatter([1, 2], [3, 4], s=memoryview(array.array("f", [5.25, 7.5])))),
      ("s array.array d", ax.scatter([1, 2], [3, 4], s=array.array("d", [5.25, 7.5]))),
      ("s array.array q", ax.scatter([1, 2], [3, 4], s=array.array("q", [5, 7]))),
      ("s memoryview Q", ax.scatter([1, 2], [3, 4], s=memoryview(array.array("Q", [5, 7])))),
      ("color none alpha", ax.scatter([1, 2], [3, 4], color="none", alpha=0.4)),
      ("c none", ax.scatter([1, 2], [3, 4], c="none")),
      ("c none no points", ax.scatter([], [], c="none")),
      ("c none in list", ax.scatter([1, 2], [3, 4], c=["none", "red"])),
      ("c red no points", ax.scatter([], [], c="red")),
      ("empty", ax.scatter([], [])),
      ("edge none", ax.scatter([1, 2], [3, 4], color="red", edgecolors="none")),
      ("edge black", ax.scatter([1, 2], [3, 4], color="red", edgecolors="k")),
      ("face none edge red", ax.scatter([1, 2], [3, 4], c="none", edgecolors="red")),
      ("edge none no points", ax.scatter([], [], color="red", edgecolors="none"))]
for label, s in kc:
    print("kinds", label, kinds(s))
kc.append(("mapped", ax.scatter([1, 2, 3], [1, 2, 3], c=[1, 2, 3])))
fig.canvas.draw()
for label, s in kc:
    print("kinds drawn", label, kinds(s))
# alpha per point with listed colors: as many as the colors, or one color for them all (#4079)
for kw in (dict(c=["red", "blue"], alpha=[0.4]), dict(c=["red", "blue"], alpha=[0.4, 0.5, 0.6]),
           dict(c=[(1, 0, 0), (0, 0, 1)], alpha=np.array([0.4])), dict(c=np.array(["red", "blue"]), alpha=[0.4]),
           dict(c=np.array(["red", "blue"]), alpha=[0.25, 0.75]), dict(c=["red"], alpha=[0.25, 0.75]),
           dict(c="red", alpha=[0.25, 0.5, 0.75])):
    try:
        print("alpha count", rows(ax.scatter([1, 2], [3, 4], **kw).get_facecolors()))
    except ValueError as e:
        print("alpha count", type(e).__name__, e)
# the alpha itself checked before its count (a Fraction is a number; an iterator, an empty list, one out of range, a
# string or a 0-d array refused as set_alpha refuses them); 'none' is no color; a string array's gray levels one by one
from fractions import Fraction
for x, kw in (([0], dict(c=["red"], alpha=Fraction(1, 2))), ([0, 1], dict(c=np.array(["0.25", "0.75"]), alpha=[0.2, 0.8])),
              ([0, 1, 2], dict(c=np.array(["0.25", "0.5", "0.75"]), alpha=[0.25])),
              ([0, 1], dict(c=["red", "blue"], alpha=iter([0.25, 0.75]))), ([0, 1], dict(c="none", alpha=[0.25, 0.75])),
              ([0, 1], dict(c=["red", "blue"], alpha=[])), ([0, 1], dict(c=["red", "blue"], alpha=[1.5])),
              ([0, 1], dict(c=["red", "blue"], alpha="0.5")), ([0, 1], dict(c=["red", "blue"], alpha=np.array(0.4)))):
    try:
        print("alpha checked", rows(ax.scatter(x, x, **kw).get_facecolors()))
    except (TypeError, ValueError) as e:
        # (an iterator's refusal by its type alone)
        print("alpha checked", type(e).__name__, "" if type(kw["alpha"]) is type(iter([])) else str(e)[:24])
# a buffer's alphas (array('d'), bytearray) read as numbers; a 0-d string array of a number is the point's value, mapped
from array import array
for a in (array("d", [0.25, 0.75]), bytearray([0, 1])):
    print("alpha buffer", rows(ax.scatter([0, 1], [0, 1], c=["red", "blue"], alpha=a).get_facecolors()))
for kw in (dict(alpha=[0.25]), dict()):
    zs = ax.scatter([0], [0], c=np.array("0.25"), **kw)
    fig.canvas.draw()
    print("c 0-d number string", zs.get_array().tolist(), rows(zs.get_facecolors()))
# a numpy string scalar (np.str_, as iterating a string array gives) is one color spec, a gray level, never mapped
for shade in np.array(["0.25", "0.75"]):
    gs = ax.scatter([0], [0], c=shade)
    fig.canvas.draw()
    print("c np.str_ gray", gs.get_array(), rows(gs.get_facecolors()))
print("c np.str_ name, 2 points", rows(ax.scatter([0, 1], [0, 1], c=np.str_("red")).get_facecolors()))
# a negative size: the points made, their sizes as given, the negative one not drawn (drawing warns, sqrt's)
fig, ax = plt.subplots()
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    neg = ax.scatter([1, 2], [3, 4], s=[1, -1], color="r")
    fig.canvas.draw()
show("s negative", neg)
show("s negative scalar", ax.scatter([1, 2], [3, 4], s=-1, color="b"))
# a NumPy array of gray-level strings: colors one by one, not numbers
fig, ax = plt.subplots()
ga = ax.scatter([0, 1], [0, 1], c=np.array(["0.2", "0.8"]))
fig.canvas.draw()
print("gray strings array", rows(ga.get_facecolors()), rows(ga.get_edgecolors()))
# an RGB tuple subclass with a dtype attribute is still one color (not a string array), as color and as edgecolors
rgb = type("RGB", (tuple,), {"dtype": "float64"})((.2, .4, .6))
fig, ax = plt.subplots()
show("rgb tuple with dtype", ax.scatter([0, 1], [0, 1], color=rgb))
show("rgb tuple with dtype edge", ax.scatter([0, 1], [0, 1], color="red", edgecolors=rgb))
# a 0-d string array is no sequence: its number is the one point's mapped value; "none" an error
fig, ax = plt.subplots()
g0 = ax.scatter([0], [0], c=np.array("0.3"), cmap="gray")
fig.canvas.draw()
show("0-d gray string, drawn", g0)
try:
    ax.scatter([0], [0], c=np.array("none"))
    print("0-d none: no error")
except ValueError:
    print("0-d none: ValueError")
# an array-like (not an ndarray) with a string dtype is colors too, never values for the colormap
class Palette:
    data = np.array([".2", ".8"])
    dtype, ndim = data.dtype, data.ndim

    def __len__(self):
        return len(self.data)

    def __iter__(self):
        return iter(self.data)

    def __array__(self, dtype=None, copy=None):
        return np.asarray(self.data, dtype=dtype)

    def tolist(self):
        return self.data.tolist()


fig, ax = plt.subplots()
pl = ax.scatter([0, 1], [0, 1], c=Palette(), cmap="viridis")
fig.canvas.draw()
show("gray strings array-like, drawn", pl)
