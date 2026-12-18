# scatter's color= and edgecolors= as color sequences: the rows of #18009 (from #7081's test program,
# test/mpl_scatter_color_sequences.py on branch lane/fix-4050) Sagebrush read differently from Matplotlib 3.11.1:
# (color, alpha) pairs as the entries of a sequence refused, a UserList of colors, the edges of points left out.
# test/mpl-scatter-seq-rows.test.ts reads the output.
import collections
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

nan = float("nan")


def rows(a):
    return [[round(float(v), 6) for v in r] for r in np.asarray(a).tolist()]


def tried(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)


def said(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, e)


fig, ax = plt.subplots()
# from #7081 (test/mpl_scatter_color_sequences.py row 'color alpha pairs')
tried("color alpha pairs", lambda: ax.scatter([1, 2], [1, 2], color=[("r", .2), ("b", .7)]))
# from #7081 (test/mpl_scatter_color_sequences.py row 'edge alpha pairs')
tried("edge alpha pairs", lambda: ax.scatter([1, 2], [1, 2], edgecolors=[("r", .2), ("b", .7)]))
# from #7081 (test/mpl_scatter_color_sequences.py rows 'color alpha pairs' and 'edge alpha pairs'): the error's text,
# and the pairs not one per point, or under a marker of lines, which Matplotlib accepts
said("color alpha pairs, message", lambda: ax.scatter([1, 2], [1, 2], color=[("r", .2), ("b", .7)]))
said("edge alpha pairs, message", lambda: ax.scatter([1, 2], [1, 2], edgecolors=[("r", .2), ("b", .7)]))
said("edge alpha pairs, mapped", lambda: ax.scatter([1, 2], [1, 2], c=[1, 2], edgecolors=(("r", .2), ("b", .7))))
said("edge alpha pairs, three points", lambda: rows(ax.scatter([1, 2, 3], [1, 2, 3], edgecolors=[("r", .2), ("b", .7)])
                                                   .get_edgecolors()))
said("color alpha pairs, marker x", lambda: rows(ax.scatter([1, 2], [1, 2], color=[("r", .2), ("b", .7)], marker="x")
                                                .get_facecolors()))
fig, ax = plt.subplots()
# from #7081 (test/mpl_scatter_color_sequences.py row 'every point left out')
m = ax.scatter([1, 2], [1, 2], c=[nan, nan], edgecolors=["r", "b"])
fig.canvas.draw()
print("every point left out", rows(m.get_edgecolors()))
# from #7081 (test/mpl_scatter_color_sequences.py row 'every point left out'): its faces
print("every point left out, faces", rows(m.get_facecolors()))
# from #7081 (test/mpl_scatter_color_sequences.py row 'every point left out'): one point of two left out, every one
# under an alpha, and edges as RGB rows, which stay as given; three or four points, whose edges Matplotlib unmasks;
# a position left out, plotnonfinite
for label, kw in (("one of two", dict(c=[1, nan], edgecolors=["r", "b"])),
                  ("alpha", dict(c=[nan, nan], edgecolors=("r", "b"), alpha=.5)),
                  ("rgb rows", dict(c=[nan, nan], edgecolors=[(1, 0, 0), (0, 0, 1)])),
                  ("three of three", dict(c=[nan, nan, nan], edgecolors=["r", "g", "b"])),
                  ("one of four", dict(c=[1, nan, 3, 4], edgecolors=["r", "g", "b", "y"])),
                  ("one of five", dict(c=[1, nan, 3, 4, 5], edgecolors=["r", "g", "b", "y", "m"])),
                  ("position, two", dict(x=[nan, 2], c=[1, 2], edgecolors=["r", "b"])),
                  ("plotnonfinite", dict(c=[1, nan], edgecolors=["r", "b"], plotnonfinite=True)),
                  ("plotnonfinite, position", dict(x=[nan, 2], c=[1, nan], edgecolors=["r", "b"], plotnonfinite=True)),
                  ("string array", dict(c=[nan, 1], edgecolors=np.array(["r", "b"])))):
    fig, ax = plt.subplots()
    x = kw.pop("x", list(range(1, len(kw["c"]) + 1)))
    m = ax.scatter(x, list(range(1, len(x) + 1)), **kw)
    fig.canvas.draw()
    print("points left out,", label, rows(m.get_edgecolors()))
fig, ax = plt.subplots()
# from #7081 (test/mpl_scatter_color_sequences.py row 'UserList color')
print("UserList color", rows(ax.scatter([1, 2], [1, 2], color=collections.UserList(["r", "b"])).get_facecolors()))
import matplotlib.colors
import warnings

p = [("r", .2), ("b", .7)]
# Codex HOLD #18607 item 1: a scatter refused for its (name, alpha) pairs still takes the cycle's color, as Matplotlib's
# collection refuses them after it is taken; with alpha=-1 too, whose check comes after the edges'
for kw in (dict(edgecolors=p, alpha=-1), dict(edgecolors=p)):
    fig, ax = plt.subplots()
    said("pairs refused, %s" % sorted(kw), lambda: ax.scatter([0, 1], [0, 1], **kw))
    print("pairs refused, next color", matplotlib.colors.to_hex(ax.scatter([0, 1], [0, 1]).get_facecolors()[0]))
# Codex HOLD #18607 item 2: the pairs refused after c is checked against the points, and after the pixel marker's warning
fig, ax = plt.subplots()
said("pairs refused, c of 3", lambda: ax.scatter([0, 1], [0, 1], c=["r", "b", "g"], edgecolors=p))
with warnings.catch_warnings():
    warnings.simplefilter("error", UserWarning)
    said("pairs refused, marker ','", lambda: ax.scatter([0, 1], [0, 1], marker=",", edgecolors=p))
# Codex HOLD #18607 item 3: pairs refused in any sequence container
for name, kind in (("UserList", collections.UserList), ("deque", collections.deque)):
    fig, ax = plt.subplots()
    said("pairs refused, %s" % name, lambda: rows(ax.scatter([0, 1], [0, 1], edgecolors=kind(p)).get_edgecolors()))
# Codex HOLD #18607 item 4: the edges of points left out masked when the names are in a UserList or a deque
for name, kind in (("UserList", collections.UserList), ("deque", collections.deque)):
    fig, ax = plt.subplots()
    m = ax.scatter([0, 1], [0, 1], c=[nan, 1], edgecolors=kind(["r", "b"]))
    print("points left out, %s" % name, rows(m.get_edgecolors()))
    fig.canvas.draw()
    print("points left out, %s, drawn" % name, rows(m.get_edgecolors()))
# Codex HOLD #18607 item 5: a width not finite masks the named edge of its point, under plotnonfinite too
for label, kw in (("widths", dict(c=[1, 2], linewidths=[nan, 1], edgecolors=["r", "b"])),
                  ("widths, plotnonfinite", dict(c=[1, 2], linewidths=[nan, 1], edgecolors=["r", "b"],
                                                 plotnonfinite=True))):
    fig, ax = plt.subplots()
    said("points left out, %s" % label, lambda: rows(ax.scatter([0, 1], [0, 1], **kw).get_edgecolors()))
# Codex HOLD #18607 item 6: the edge entries of points left out are never read, so '' or None there is accepted
for label, e in (("''", ["", "b"]), ("None", [None, "b"])):
    fig, ax = plt.subplots()
    said("points left out, %s edge" % label, lambda: rows(ax.scatter([0, 1], [0, 1], c=[nan, 1], edgecolors=e)
                                                          .get_edgecolors()))
# Codex HOLD #18607 r2: a width not finite leaves its whole point out of a mapped scatter, as Matplotlib's
# _combine_masks masks it: out of the norm (its limits), its face transparent once drawn, out of the data limits; its
# edge entry (None, NaN) never read. Under plotnonfinite the value stays in the norm and the face is drawn
for label, kw in (("width and None edge", dict(edgecolors=[None, "b", "b", "b", "b"])),
                  ("width and NaN edge", dict(edgecolors=[nan, "b", "b", "b", "b"])),
                  ("width and None edge, plotnonfinite", dict(edgecolors=[None, "b", "b", "b", "b"], plotnonfinite=True)),
                  ("width only", dict()),
                  ("width last", dict(linewidths=[1, 1, 1, 1, nan]))):
    def r2(kw=kw):
        fig, ax = plt.subplots()
        x = [0, 1, 2, 3, 4]
        m = ax.scatter(x, x, c=x, **dict(dict(linewidths=[nan, 1, 1, 1, 1]), **kw))
        clim = tuple(float(v) for v in m.get_clim())
        fig.canvas.draw()
        return clim, rows(m.get_facecolors()[:2]), rows(m.get_edgecolors()[:2]), [round(float(v), 6) for v in ax.get_xlim()]
    said("r2 %s" % label, r2)
# Codex HOLD #18607 r2: backlog rows of the same code: one point's width sequence, every edge entry None and every point
# left out, a None edge entry read (refused), the pairs refused before an alpha per point is checked
fig, ax = plt.subplots()
said("r2 one point's width", lambda: rows(ax.scatter([0], [0], c=[2], linewidths=[nan], edgecolors=["r"]).get_edgecolors()))
said("r2 None edges, all left out", lambda: rows(ax.scatter([0, 1], [0, 1], c=[nan, nan], edgecolors=[None, None])
                                                 .get_edgecolors()))
said("r2 None edge read", lambda: ax.scatter([0, 1], [0, 1], c=[nan, 1], edgecolors=["b", None]))
said("r2 pairs before alpha", lambda: ax.scatter([0, 1], [0, 1], c=["r", "b"], edgecolors=p, alpha=[-1, 1]))
# TESTS HOLD #18607: a (name, number) pair as the edges of 2 points of a mapped scatter, a point left out: Matplotlib
# reads it as one entry per point (the number a gray level), the left-out point's edge transparent; the first point
# or the second, by a size or a width, under an alpha
for label, kw in (("size, first", dict(s=[nan, 4], edgecolors=("red", .4))),
                  ("width, first", dict(linewidths=[nan, 1], edgecolors=("red", .4))),
                  ("size, first, k", dict(s=[nan, 4], edgecolors=("k", .5))),
                  ("size, second", dict(s=[4, nan], edgecolors=("red", .4))),
                  ("size, first, alpha", dict(s=[nan, 4], edgecolors=("red", .4), alpha=.5))):
    def pair2(kw=kw):
        fig, ax = plt.subplots()
        m = ax.scatter([1, 2], [1, 2], c=[1, 5], **kw)
        fig.canvas.draw()
        return rows(m.get_edgecolors()), rows(m.get_facecolors())
    said("pair edges of 2 points, %s" % label, pair2)
