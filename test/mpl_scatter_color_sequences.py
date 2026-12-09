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
