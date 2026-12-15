# scatter's color= and edgecolors= as sequences of colors, one per point (#4050): color= colors the points as c= does
# (whose rows test/mpl_scatter_getters_cases.py checks against Matplotlib's), faces and edges; edgecolors= gives each
# point its own edge, the face the cycle's color. test/mpl-scatter-color-sequences.test.ts reads the output.
import io
import re
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def rows(a):
    return [[round(float(v), 6) for v in r] for r in np.asarray(a).tolist()]


fig, ax = plt.subplots()
ref = ax.scatter([1, 2], [3, 4], c=["r", "g"])
for label, kw in (("color names", {"color": ["r", "g"]}), ("color tuple", {"color": ("r", "g")}),
                  ("color rgb array", {"color": np.array([[1.0, 0, 0], [0, 0.5, 0]])})):
    s = ax.scatter([1, 2], [3, 4], **kw)
    print(label, rows(s.get_facecolors()) == rows(ref.get_facecolors()),
          rows(s.get_edgecolors()) == rows(ref.get_facecolors()))
fig, ax = plt.subplots()
cyc = ax.scatter([1, 2], [3, 4])
e = ax.scatter([1, 2], [3, 4], edgecolors=["r", "g"])
print("edgecolors names", rows(e.get_facecolors()) != rows(cyc.get_facecolors()), rows(e.get_edgecolors()) == rows(ref.get_facecolors()))
ea = ax.scatter([1, 2], [3, 4], color="b", edgecolors=np.array([[1.0, 0, 0], [0, 0.5, 0]]))
print("edgecolors rgb array", rows(ea.get_facecolors()), rows(ea.get_edgecolors()) == rows(ref.get_facecolors()))
# one color stays one color: an RGB tuple (and, drawn below, a (color, alpha) pair)
print("one rgb", rows(ax.scatter([1, 2], [3, 4], color=(0, 0, 1)).get_facecolors()))

# drawn: each point its own fill and edge; a point left out (a NaN value mapped) drops its edge color with it
fig, ax = plt.subplots()
ax.scatter([1, 2], [3, 4], color="b", edgecolors=["r", "g"])
ax.scatter([1, 2], [5, 6], color=["y", "m"])
ax.scatter([1, 2, 3], [1, 2, 3], c=[1.0, float("nan"), 2.0], cmap="gray", edgecolors=["r", "k", "g"])
ax.scatter([1], [7], color=("b", 0.5), edgecolors=("r", 0.5))
b = io.StringIO()
fig.savefig(b, format="svg")
print("drawn", [(f, s) for f, s in re.findall(r'<circle [^>]*fill="([^"]*)"(?: stroke="([^"]*)")?', b.getvalue())])

# review round 1 (the Matplotlib 3.11.1 results the review of #4050's fix reports): refusals, one RGBA row, edges
# cycled over the points as given, alpha replacing edges' own, per-point alpha drawn, grayscale strings, cycle names,
# empty colors, every point left out, other sequences
import collections
nan = float("nan")


def tried(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)


def strokes(**kw):
    fig, ax = plt.subplots()
    xs = [1, 2, 3, 4][:kw.pop("n", 2)]
    ax.scatter(xs, xs, **kw)
    b = io.StringIO()
    fig.savefig(b, format="svg")
    plt.close(fig)
    t = b.getvalue()
    return re.findall(r'<circle [^>]*fill="([^"]*)"(?: stroke="([^"]*)" stroke-width="([^"]*)")?', t), \
        re.findall(r'<g fill-opacity="([^"]*)"', t)


fig, ax = plt.subplots()
tried("numbers as color", lambda: ax.scatter([1, 2], [1, 2], color=[.2, .8]))
tried("2 rows for 6 points", lambda: ax.scatter(range(6), range(6), color=[[1, 0, 0], [0, 1, 0]]))
tried("color alpha pairs", lambda: ax.scatter([1, 2], [1, 2], color=[("r", .2), ("b", .7)]))
tried("edge alpha pairs", lambda: ax.scatter([1, 2], [1, 2], edgecolors=[("r", .2), ("b", .7)]))
tried("edge out of range", lambda: ax.scatter([1, 2], [1, 2], edgecolors=(2, 0, 0)))
print("one rgba row nan alpha", strokes(color=np.array([[1, 0, 0, nan]]), alpha=.5, edgecolors="none"))
print("edges cycled past a left out point", strokes(n=4, c=[0, nan, 2, 3], cmap="gray", edgecolors=["r", "g"]))
print("edges dropped with a left out point", strokes(n=3, c=[0, nan, 2], cmap="gray", edgecolors=["r", "g", "b", "y"]))
print("color list linewidths", strokes(color=["r", "b"], linewidths=4))
print("edge own alpha replaced", strokes(color="w", edgecolors=[(1, 0, 0, .2), (0, 0, 1, .7)], alpha=.5))
print("edge none under alpha", strokes(color="w", edgecolors=["none", "r"], alpha=.5))
print("alpha per point colors", strokes(color=["r", "b"], alpha=[.25, .75]))
print("alpha per point edges", strokes(color="w", edgecolors=["r", "b"], alpha=[.25, .75]))
print("alpha per point mapped edges", strokes(c=[0, 1], edgecolors=["r", "b"], alpha=[.25, .75]))
g3 = np.array(["0.25", "0.5", "0.75"])
fig, ax = plt.subplots()
print("gray strings color", rows(ax.scatter([1, 2, 3], [1, 2, 3], color=g3).get_edgecolors()))
print("gray strings edges", rows(ax.scatter([1, 2, 3], [1, 2, 3], edgecolors=g3).get_edgecolors()))
print("two gray strings edges", rows(ax.scatter([1, 2], [1, 2], edgecolors=g3[:2]).get_edgecolors()))
with matplotlib.rc_context({"axes.prop_cycle": matplotlib.cycler(color=["r", "g"])}):
    print("cycle names as edges", strokes(color="w", edgecolors=["C0", "C1"]))
print("empty color array edges", strokes(color=[], edgecolors=np.array(["r", "b"])))
fig, ax = plt.subplots()
print("empty color no points", ax.scatter([], [], color=[]).get_array())
m = ax.scatter([1, 2], [1, 2], c=[nan, nan], edgecolors=["r", "b"])
fig.canvas.draw()
print("every point left out", rows(m.get_edgecolors()))
print("UserList color", rows(ax.scatter([1, 2], [1, 2], color=collections.UserList(["r", "b"])).get_facecolors()))
print("UserList edges", strokes(color="w", edgecolors=collections.UserList(["r", "b"])))

# review round 2 (the Matplotlib 3.11.1 results its review reports): one RGB(A) list as the edges, a single edge
# color kept when every point is left out, rcParams["scatter.edgecolors"] 'none' with a width, 'none' entries under
# an alpha per point black at it
print("edge rgb list", strokes(color="w", edgecolors=[1, 0, 0]))
print("edge rgba list", strokes(color="w", edgecolors=[1, 0, 0, .4]))
for e in ("r", "none"):
    fig, ax = plt.subplots()
    m = ax.scatter([1, 2], [1, 2], c=[nan, nan], edgecolors=e)
    fig.canvas.draw()
    print("every point left out, edge", e, rows(m.get_edgecolors()))
with matplotlib.rc_context({"scatter.edgecolors": "none"}):
    print("rc edges none with a width", strokes(c="r", linewidths=4))
print("alpha per point none edge", strokes(c=[0, 1], cmap="gray", edgecolors=["none", "r"], alpha=[.25, .75]))
print("alpha per point none face", strokes(color=["none", "r"], edgecolors=["g", "b"], alpha=[.25, .75]))
# an alpha per point given as a buffer (array.array, memoryview) drawn as the same alphas in a list: master's buffer
# alpha (#6836) meets the per-point colors here
import array
for name, wrap in (("array", lambda b: b), ("memoryview", memoryview)):
    print("alpha per point buffer", name,
          strokes(color=["r", "b"], alpha=wrap(array.array("d", [.25, .75])))
          == strokes(color=["r", "b"], alpha=[.25, .75]),
          strokes(color="w", edgecolors=["r", "b"], alpha=wrap(array.array("d", [.25, .75])))
          == strokes(color="w", edgecolors=["r", "b"], alpha=[.25, .75]))
