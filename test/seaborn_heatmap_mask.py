# seaborn.heatmap's mask and range.  test/seaborn_heatmap_mask.out is the output with seaborn 0.13.2.
import matplotlib
matplotlib.use("agg")
import matplotlib.pyplot as plt
import numpy as np
def show(name, f, *a, **k):
    try:
        print(name, f(*a, **k))
    except Exception as e:
        print(name, type(e).__name__, e)
    plt.close("all")
import pandas as pd, seaborn as sns
d = pd.DataFrame([[1., 2.], [3., 4.]], index=["A", "B"], columns=["x", "y"])
def cells(data, **k):
    # (the values written, each where it is)
    fig, ax = plt.subplots()
    drawn, text = [], ax.text
    def record(x, y, s, **kw):
        drawn.append((str(s), float(x), float(y)))
        return text(x, y, s, **kw)
    ax.text = record
    sns.heatmap(data, **{"annot": True, "cbar": False, "fmt": "g", "ax": ax, **k})
    return sorted(drawn)
T, F = True, False
show("mask", cells, d, mask=pd.DataFrame([[T, F], [F, F]], index=["A", "B"], columns=["x", "y"]))
show("mask rows", cells, d, mask=pd.DataFrame([[T, F], [F, F]], index=["B", "A"], columns=["x", "y"]))
show("mask cols", cells, d, mask=pd.DataFrame([[T, F], [F, F]], index=["A", "B"], columns=["y", "x"]))
show("mask array", cells, d, mask=np.array([[T, F], [F, F]]))
show("mask shape", cells, d, mask=np.array([[T, F]]))
show("nan", cells, pd.DataFrame([[1., 2.], [float("nan"), 4.]], index=["A", "B"], columns=["x", "y"]),
     mask=pd.DataFrame([[F, F], [F, T]], index=["A", "B"], columns=["x", "y"]))
show("mask other", cells, d, mask=pd.DataFrame([[T, F], [F, F]], index=["A", "B"], columns=["x", "z"]))
show("range", cells, d, vmin=3, vmax=1)
show("range ok", cells, d, vmin=1, vmax=1)
# the mask's labels: sorted, found twice, an array's from 0
def frames(c, m, i=("A", "B"), j=("A", "B"), v=((1., 2.), (3., 4.)), **k):
    return cells(pd.DataFrame([list(r) for r in v], index=list(i), columns=list(c)),
                 mask=pd.DataFrame([[T] + [F] * (len(m) - 1), [F] * len(m)], index=list(j), columns=list(m)), **k)
show("reordered", frames, "ba", "ab")
show("twice", frames, "xx", "xx")
show("rows twice", frames, "xy", "xy", "AA", "AA")
show("twice in the mask", frames, "xy", "xx")
show("twice in the data", frames, "xx", "xy")
show("twice, one in the mask", frames, "xx", "x")
show("nan reordered", frames, "ba", "ab", v=((float("nan"), 2.), (3., 4.)))
# a missing value under a mask in another order, columns or rows the mask doesn't have, labels that can't be sorted
nan, D = float("nan"), pd.DataFrame
def fr(name, data, columns, mask, index=(0, 1), **k):
    show(name, cells, D(data, index=list(index), columns=columns), mask=mask, **k)
W = [[1., 2.], [3., 4.]]
moved = D([[F, T], [F, F]], columns=["a", "b"])
fr("nan moved", [[nan, 2.], [3., 4.]], ["b", "a"], moved)
fr("nan moved, annot", [[nan, 2.], [3., 4.]], ["b", "a"], moved, annot=np.array([[10, 20], [30, 40]]))
fr("columns not in the mask", W, ["a", "b"], D({"b": [F, T]}))
fr("columns not in the mask, nan", [[1., 2.], [nan, 4.]], ["a", "b"], D({"b": [F, F]}))
fr("rows not in the mask", W, ["a", "b"], D({"b": [F], "a": [T]}))
fr("rows and columns not in the mask", W + [[5., 6.]], ["a", "b"], D({"b": [F, T]}), index=(0, 1, 2))
fr("mixed labels", W, ["b", 1], D({1: [T, F], "b": [F, F]}))
fr("mixed labels, one in the mask", W, ["b", 1], D({1: [T, F]}))
fr("mixed labels, twice", [[1., 2., 3.], [4., 5., 6.]], ["b", 1, 1], D([[T, F], [F, F]], columns=[1, "b"]))
fr("mixed rows", W, ["x", "y"], D([[T, F], [F, F]], index=[1, "b"], columns=["y", "x"]), index=["b", 1])
A = np.array([[1., 2.], [3., 4.]])
for i, c in (([0, 1], [0, 1]), ([1, 0], [0, 1]), ([0, 1], [1, 0]), ([0, 1], ["x", "y"])):
    show("array %r %r" % (i, c), cells, A, mask=pd.DataFrame([[T, F], [F, F]], index=i, columns=c))
hid = np.ones((2, 2), bool)
show("range, all masked", cells, A, mask=hid, vmin=3, vmax=1)
show("all masked", cells, A, mask=hid)
show("range, center", cells, A, vmin=3, vmax=1, center=2)
def bar(**k):
    # the colorbar's range, and the cells' text colors, which go by their fill
    fig, ax = plt.subplots()
    colors, text = [], ax.text
    def record(x, y, s, **kw):
        colors.append(kw["color"])
        return text(x, y, s, **kw)
    ax.text = record
    sns.heatmap(A, annot=True, ax=ax, **k)
    return [round(float(v), 4) for v in fig.axes[1].get_ylim()], colors
show("range with a colorbar", bar, vmin=3, vmax=1)
show("range with a colorbar, all masked", bar, vmin=3, vmax=1, mask=hid)
show("colorbar", bar)
for lo, hi in ((0, -1), (2, 2), (0, 0), (-1, -3)):
    show("colorbar %d %d" % (lo, hi), bar, vmin=lo, vmax=hi)
