# scatter's facecolors (and its alias facecolor), as matplotlib 3.11.1's _parse_scatter_color_args takes them: without c
# they are the points' colors (never values to map), a color given then the edges' unless edgecolors are; with c, c
# wins, with matplotlib's warning; both aliases at once refused. Read back through get_facecolor/get_edgecolor (after
# a draw, so mapped colors are matplotlib's too), with the warnings scatter gave.
# test/mpl-scatter-facecolors.test.ts compares the output with test/mpl-oracle.json.
import warnings
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def rows(a):
    return [[round(float(v), 6) for v in r] for r in np.asarray(a).tolist()]


def show(label, f, rc=None):
    with matplotlib.rc_context(rc or {}):
        show_in(label, f)


def show_in(label, f):
    fig, ax = plt.subplots()
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            pc = f(ax)
        fig.canvas.draw()
        print(label, rows(pc.get_facecolor()), rows(pc.get_edgecolor()),
              [type(x.message).__name__ + ": " + str(x.message) for x in w])
    except Exception as e:
        print(label, type(e).__name__, e)
    plt.close("all")


x, y = [1, 2, 3], [1, 2, 3]
show("facecolors name", lambda ax: ax.scatter(x, y, facecolors="red"))
show("facecolors list", lambda ax: ax.scatter(x, y, facecolors=["r", "g", "b"]))
show("facecolors rgba", lambda ax: ax.scatter(x, y, facecolors=(0.1, 0.2, 0.3, 0.5)))
show("facecolors rgb rows", lambda ax: ax.scatter(x, y, facecolors=[(1, 0, 0), (0, 1, 0), (0, 0, 1)]))
show("facecolors one row", lambda ax: ax.scatter(x, y, facecolors=[(0.2, 0.4, 0.6)]))
show("facecolors none", lambda ax: ax.scatter(x, y, facecolors="none"))
show("facecolors none, edgecolors", lambda ax: ax.scatter(x, y, facecolors="none", edgecolors="k"))
show("facecolors, edgecolors", lambda ax: ax.scatter(x, y, facecolors="red", edgecolors="blue"))
show("facecolor alias", lambda ax: ax.scatter(x, y, facecolor="red"))
show("facecolors and facecolor", lambda ax: ax.scatter(x, y, facecolors="red", facecolor="blue"))
show("facecolors, color", lambda ax: ax.scatter(x, y, facecolors="red", color="blue"))
show("facecolors, color, edgecolors", lambda ax: ax.scatter(x, y, facecolors="red", color="blue", edgecolors="g"))
show("facecolors, bad color", lambda ax: ax.scatter(x, y, facecolors="red", color="notacolor"))
show("facecolors, c name", lambda ax: ax.scatter(x, y, facecolors="red", c="blue"))
show("facecolors, c values", lambda ax: ax.scatter(x, y, facecolors="red", c=[1, 2, 3]))
show("facecolors, alpha", lambda ax: ax.scatter(x, y, facecolors="red", alpha=0.5))
show("facecolors, marker x", lambda ax: ax.scatter(x, y, facecolors="red", marker="x"))
show("facecolors, marker x, color", lambda ax: ax.scatter(x, y, facecolors="red", color="blue", marker="x"))
show("facecolors numbers", lambda ax: ax.scatter(x, y, facecolors=[0.1, 0.5, 0.9]))
show("facecolors too few", lambda ax: ax.scatter(x, y, facecolors=["r", "g"]))
show("facecolors not a color", lambda ax: ax.scatter(x, y, facecolors="notacolor"))
show("facecolors out of range", lambda ax: ax.scatter(x, y, facecolors=(2, 0, 0)))
show("pyplot facecolors", lambda ax: plt.scatter(x, y, facecolors="green"))
# (round 1 of the review: edges given by alias or rcParams, alpha over a color's own, 'none' in a list, (color, alpha)
# pairs, colors one by one from strings, c with color, an invalid color, names in data=, the check before warnings)
show("facecolors none, edgecolor", lambda ax: ax.scatter(x, y, facecolors="none", edgecolor="blue"))
show("facecolors none, ec", lambda ax: ax.scatter(x, y, facecolors="none", ec="blue"))
show("fc", lambda ax: ax.scatter(x, y, fc="red"))
show("ec, marker x", lambda ax: ax.scatter(x, y, facecolors="red", ec="blue", marker="x"))
show("rc scatter.edgecolors", lambda ax: ax.scatter(x, y, facecolors="none"), {"scatter.edgecolors": "blue"})
show("alpha over a transparent color", lambda ax: ax.scatter(x, y, facecolors="none", color=(0, 0, 1, 0), alpha=1))
show("none in a list, alpha", lambda ax: ax.scatter(x, y, facecolors=["none"], alpha=0.5))
show("facecolors (color, alpha)", lambda ax: ax.scatter(x, y, facecolors=("r", 0.5)))
show("color (color, alpha)", lambda ax: ax.scatter(x, y, facecolors="red", color=("blue", 0.5)))
show("color one-item list", lambda ax: ax.scatter(x, y, facecolors="none", color=["r"]))
show("gray strings array", lambda ax: ax.scatter(x, y, facecolors=np.array(["0.1", "0.2", "0.3"])))
show("one gray string array", lambda ax: ax.scatter(x, y, facecolors=np.array([".5"])))
show("facecolors, c and color", lambda ax: ax.scatter(x, y, facecolors="r", c="g", color="b"))
show("c and color", lambda ax: ax.scatter(x, y, c="g", color="b"))
show("invalid color sequence", lambda ax: ax.scatter(x, y, facecolors="r", color=["k", 1]))
show("facecolors from data", lambda ax: ax.scatter(x, y, facecolors="fills", data={"fills": ["r", "g", "b"]}))
show("bad facecolors before marker warning", lambda ax: ax.scatter(x, y, facecolors="bad", marker="x", edgecolors="green"))
for kw in (dict(ec="b", edgecolor="r"), dict(edgecolor="r", ec="b"), dict(fc="r", facecolor="b"),
           dict(facecolor="b", facecolors="r"), dict(fc="r", facecolors="b"), dict(edgecolors="r", ec="b"),
           dict(edgecolors="r", edgecolor="b")):
    show("aliases " + ",".join(kw), lambda ax: ax.scatter(x, y, **kw))
# (round 2: the configured edges only without color=, color= the edges' color first; one edge color however given)
show("rc edges, color", lambda ax: ax.scatter(x, y, color="red"), {"scatter.edgecolors": "black"})
show("rc edges, color none", lambda ax: ax.scatter(x, y, color="none"), {"scatter.edgecolors": "black"})
show("rc edges, c", lambda ax: ax.scatter(x, y, c="red"), {"scatter.edgecolors": "black"})
show("rc edges, facecolors", lambda ax: ax.scatter(x, y, facecolors="red"), {"scatter.edgecolors": "black"})
show("rc edges, facecolors and color", lambda ax: ax.scatter(x, y, facecolors="red", color="g"), {"scatter.edgecolors": "black"})
show("rc edges, default", lambda ax: ax.scatter(x, y), {"scatter.edgecolors": "black"})
show("color RGB list as edges", lambda ax: ax.scatter(x, y, facecolors="none", color=[0, 0, 1]))
show("color one-item tuple as edges", lambda ax: ax.scatter(x, y, facecolors="none", color=("red",)))
show("color string array as edges", lambda ax: ax.scatter(x, y, facecolors="none", color=np.array(["red"])))
show("color repeated as edges", lambda ax: ax.scatter(x, y, facecolors="none", color=["red"] * 3))
show("edgecolors one-item list", lambda ax: ax.scatter(x, y, facecolors="none", edgecolors=["red"]))
# (TESTS review at 1bd984d9: a one-item ['none'] edge stays no edge, which an alpha leaves transparent; ['none'] * 3 and
# '#00000000' take the alpha, as matplotlib's)
for a in (None, 1, 0.5):
    show("edges ['none'], alpha %s" % a, lambda ax: ax.scatter(x, y, facecolors="red", edgecolors=["none"], alpha=a))
    show("edges ['none'] * 3, alpha %s" % a, lambda ax: ax.scatter(x, y, facecolors="red", edgecolors=["none"] * 3, alpha=a))
    show("edges ['#00000000'], alpha %s" % a, lambda ax: ax.scatter(x, y, facecolors="red", edgecolors=["#00000000"], alpha=a))
    show("color ['none'] as edges, alpha %s" % a, lambda ax: ax.scatter(x, y, facecolors="red", color=["none"], alpha=a))
# (round 4: the one-item 'none' edge keeps its transparency only when the points are not one, so the list isn't one per
# point; exactly 'none', not 'None', as matplotlib 3.11.1's)
for a in (None, 1, 0.5):
    show("one point, edges ['none'], alpha %s" % a, lambda ax: ax.scatter([1], [1], facecolors="red", edgecolors=["none"], alpha=a))
    show("two points, edges ['none'], alpha %s" % a, lambda ax: ax.scatter([1, 2], [1, 2], facecolors="red", edgecolors=["none"], alpha=a))
    show("edges ['None'], alpha %s" % a, lambda ax: ax.scatter(x, y, facecolors="red", edgecolors=["None"], alpha=a))
# (#16389: an edge color per point, an alpha per point with given colors, colors in color= as a sequence, and the
# ignored-colormap warning, as matplotlib 3.11.1's)
show("edges per point", lambda ax: ax.scatter(x, y, facecolors="none", edgecolors=["r", "g", "b"]))
show("color list as edges", lambda ax: ax.scatter(x, y, facecolors="none", color=["r", "g", "b"]))
show("edges per point with none", lambda ax: ax.scatter(x, y, facecolors="r", edgecolors=["r", "none", "b"]))
for kw in (dict(c="r"), dict(color="r"), dict(c=["r", "g", "b"]), dict(facecolors="r"), dict(),
           dict(facecolors="r", edgecolors="k"), dict(facecolors="r", marker="x")):
    show("alpha per point " + ",".join("%s=%s" % i for i in kw.items()), lambda ax: ax.scatter(x, y, alpha=[0.2, 0.3, 0.4], **kw))
show("alpha per point, short", lambda ax: ax.scatter(x, y, facecolors="r", alpha=[0.2, 0.3]))
show("alpha per point, array", lambda ax: ax.scatter(x, y, facecolors="r", alpha=np.array([0.2, 0.3, 0.4])))
show("alpha per point, out of range", lambda ax: ax.scatter(x, y, facecolors="r", alpha=[-1.0, 0.3, 0.4]))
show("alpha per point, above 1", lambda ax: ax.scatter(x, y, facecolors="r", alpha=[0.2, 1.5, 0.4]))
show("alpha per point, nan", lambda ax: ax.scatter(x, y, facecolors="r", alpha=[0.2, float("nan"), 0.4]))
show("alpha per point, hollow with edges", lambda ax: ax.scatter(x, y, facecolors="none", edgecolors="k", alpha=[0.2, 0.3, 0.4]))
for kw in (dict(color=["none"]), dict(color=["none"], alpha=0.5), dict(color=["r"]), dict(color=["r"], alpha=0.5),
           dict(color=["r", "g", "b"]), dict(color=["none"] * 3, alpha=0.5), dict(color=np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1]]))):
    show("color sequence " + repr(kw), lambda ax: ax.scatter(x, y, **kw))
show("cmap ignored", lambda ax: ax.scatter([1], [1], facecolors="r", cmap="viridis"))
show("cmap ignored with color", lambda ax: ax.scatter([1], [1], color="r", cmap="viridis"))
show("cmap, norm and limits ignored", lambda ax: ax.scatter([1], [1], c="r", norm="log", vmin=1, vmax=2, cmap="gray"))
show("cmap used with values", lambda ax: ax.scatter([1, 2], [1, 2], c=[1, 2], cmap="gray"))
# (Codex round 1 on #17118: edges stay with their points when mapped points are left out, take a per-point alpha with
# mapped faces, 'none' among them painted by an alpha; matplotlib's count checks for faces and edges)
rgb, a3 = ["r", "g", "b"], [0.2, 0.4, 0.6]
show("mapped, a point left out, edges per point", lambda ax: ax.scatter(x, y, c=[1, np.nan, 3], edgecolors=rgb))
show("mapped, edges per point, alpha per point", lambda ax: ax.scatter(x, y, c=[1, 2, 3], edgecolors=rgb, alpha=a3))
show("mapped, edge k, alpha per point", lambda ax: ax.scatter(x, y, c=[1, 2, 3], edgecolors="k", alpha=a3))
show("edges with none, alpha 0.5", lambda ax: ax.scatter(x, y, facecolors="none", edgecolors=["r", "none", "b"], alpha=0.5))
show("edges with none, alpha per point", lambda ax: ax.scatter(x, y, facecolors="r", edgecolors=["r", "none", "b"], alpha=a3))
for label, kw in (("color list", dict(color=rgb, alpha=[0.2, 0.4])), ("c list", dict(c=rgb, alpha=[0.2, 0.4])),
                  ("facecolors list", dict(facecolors=rgb, alpha=[0.2, 0.4])), ("color one-item list", dict(color=["r"], alpha=a3)),
                  ("c one-item list", dict(c=["r"], alpha=a3)), ("facecolors one-item list", dict(facecolors=["r"], alpha=a3)),
                  ("edges list, two alphas", dict(facecolors="r", edgecolors=rgb, alpha=[0.2, 0.4])),
                  ("edges [none], alphas", dict(facecolors="r", edgecolors=["none"], alpha=a3)),
                  ("edges [none] * 3, alphas", dict(facecolors="r", edgecolors=["none"] * 3, alpha=a3)),
                  ("edges RGB tuple, alphas", dict(facecolors="r", edgecolors=(0, 0, 1), alpha=a3)),
                  ("edges [RGB tuple], alphas", dict(facecolors="r", edgecolors=[(0, 0, 1)], alpha=a3)),
                  ("edges array of one row, alphas", dict(facecolors="r", edgecolors=np.array([[0, 0, 1.0]]), alpha=a3)),
                  ("faces list, one alpha", dict(facecolors=rgb, alpha=[0.5])),
                  ("edges list, one alpha", dict(facecolors="r", edgecolors=rgb, alpha=[0.5])),
                  ("hollow, alphas", dict(facecolors="none", alpha=a3)), ("c none, alphas", dict(c="none", alpha=a3))):
    show("counts: " + label, lambda ax: ax.scatter(x, y, **kw))
import array
b = array.array("d", a3)
fig, ax = plt.subplots()
pc = ax.scatter(x, y, color="red", alpha=b)
b[0] = 0.75
fig.canvas.draw()
print("buffer changed before drawing", rows(pc.get_facecolor()))
plt.close("all")
# (Codex final round on #17118: edges matching the faces with a width; a list alpha copied when the points are made,
# an array or buffer read at the first drawing and kept; mapped colors read then too)
show("face edges, color list, width 6", lambda ax: ax.scatter(x, y, color=rgb, edgecolors="face", linewidths=6))
show("face edges, alpha per point, width 6", lambda ax: ax.scatter(x, y, facecolors="r", edgecolors="face", alpha=a3, linewidths=6))
show("default edges, width 6", lambda ax: ax.scatter(x, y, color="r", linewidths=6))
def changed(label, make, change, saves=1):
    fig, ax = plt.subplots()
    pc = make(ax)
    for i in range(saves):
        if i == change[1]:
            change[0]()
        fig.canvas.draw()
    print(label, rows(pc.get_facecolor()), rows(pc.get_edgecolor()))
    plt.close("all")
al = [0.2, 0.4, 0.6]
changed("list alpha changed after", lambda ax: ax.scatter(x, y, color="red", edgecolors="k", alpha=al), (lambda: al.__setitem__(0, 0.75), 0))
an = np.array([0.2, 0.4, 0.6])
changed("array alpha changed after the first drawing", lambda ax: ax.scatter(x, y, color="red", alpha=an), (lambda: an.__setitem__(0, 0.75), 1), 2)
am = np.array([0.2, 0.4, 0.6])
changed("mapped, array alpha changed before drawing", lambda ax: ax.scatter(x, y, c=x, edgecolors=rgb, alpha=am), (lambda: am.__setitem__(0, 0.75), 0))
bm = np.array([0.2, 0.4, 0.6])
changed("mapped, array alpha changed after the first drawing", lambda ax: ax.scatter(x, y, c=x, alpha=bm), (lambda: bm.__setitem__(0, 0.75), 1), 2)
# (TESTS review at 555e9faf: an edge on mapped faces reads the alphas at every drawing, as the faces; on given colors,
# at the first drawing only)
import io
for label, make in (("mapped", lambda ax, b: ax.scatter(x, y, c=x, edgecolors=rgb, alpha=b)),
                    ("given", lambda ax, b: ax.scatter(x, y, color="red", edgecolors=rgb, alpha=b))):
    b = np.array([0.2, 0.4, 0.6])
    fig, ax = plt.subplots()
    pc = make(ax, b)
    seen = []
    for v in (0.2, 0.75, 0.5):
        b[0] = v
        fig.savefig(io.StringIO(), format="svg")
        seen.append((round(float(pc.get_edgecolors()[0, 3]), 6), round(float(pc.get_facecolors()[0, 3]), 6)))
    print("edge and face alpha over saves,", label, seen)
    plt.close("all")
