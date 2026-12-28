# The zorder an artist has and is drawn by: none given, None given, set_zorder (level= by name, None), the attribute zorder
# assigned; and what an Axes has beside its artists (titles, legend, axis labels, ticks, tick labels, grid, frame) in the same
# order. Each picture row says which of the things named is seen where all of them lie, from each one's own picture alone.
# Matplotlib 3.11.1's output is mpl_zorder_set_cases.out.
import io
import warnings
import matplotlib
matplotlib.use("Agg")
warnings.simplefilter("ignore")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.collections import LineCollection
from matplotlib.colors import ListedColormap
from matplotlib.lines import Line2D
from matplotlib.patches import Circle, FancyArrowPatch, Rectangle
from matplotlib.text import Text

COLORS = {"red": (1, 0, 0), "blue": (0, 0, 1), "lime": (0, 1, 0), "magenta": (1, 0, 1)}
G = np.arange(0, 11.)
RAMP = np.add.outer(G, G) / 20


def one(r):
    return r[0] if isinstance(r, (list, tuple)) else r


def legend(a, c, on=None, **k):
    line, = plt.figure().add_subplot().plot([], [], color=c, lw=40)
    return (on or a).legend([line], ["M"], loc="center", fontsize=40, **k)


BIG = dict(fontsize=60, weight="bold", ha="center", va="center")
ARTISTS = {
    "plot": lambda a, c, **k: one(a.plot([1, 9], [5, 5], color=c, lw=60, **k)),
    "markers": lambda a, c, **k: one(a.plot([5], [5], "s", ms=90, color=c, **k)),
    "step": lambda a, c, **k: one(a.step([1, 9], [5, 5], color=c, lw=60, **k)),
    "axhline": lambda a, c, **k: a.axhline(5, color=c, lw=60, **k),
    "axvline": lambda a, c, **k: a.axvline(5, color=c, lw=60, **k),
    "errorbar line": lambda a, c, **k: a.errorbar([1, 9], [5, 5], color=c, lw=60, **k)[0],
    "errorbar bars": lambda a, c, **k: a.errorbar([5], [5], xerr=4, color=c, lw=60, **k)[2][0],
    "scatter": lambda a, c, **k: a.scatter([5], [5], s=9000, color=c, **k),
    "imshow": lambda a, c, **k: a.imshow(np.ones((3, 3)), cmap=ListedColormap([c, c]), extent=(1, 9, 2, 8), aspect="auto", **k),
    "contourf": lambda a, c, **k: a.contourf(G, G, RAMP, levels=[-1, 2], colors=[c], **k),
    "fill_between": lambda a, c, **k: a.fill_between([1, 9], [2, 2], [8, 8], color=c, **k),
    "hlines": lambda a, c, **k: a.hlines([5], 1, 9, color=c, lw=60, **k),
    "vlines": lambda a, c, **k: a.vlines([5], 1, 9, color=c, lw=60, **k),
    "LineCollection": lambda a, c, **k: a.add_collection(LineCollection([[(1, 5), (9, 5)]], colors=c, linewidths=60, **k)),
    "fill": lambda a, c, **k: one(a.fill([1, 9, 9, 1], [2, 2, 8, 8], color=c, **k)),
    "bar's Rectangle": lambda a, c, **k: a.bar([5], [9], width=6, color=c, **k)[0],
    "hist's Rectangle": lambda a, c, **k: a.hist([5] * 9, bins=[2, 8], color=c, **k)[2][0],
    "Rectangle": lambda a, c, **k: a.add_patch(Rectangle((2, 2), 6, 6, color=c, **k)),
    "Circle": lambda a, c, **k: a.add_patch(Circle((5, 5), 3, color=c, **k)),
    "FancyArrowPatch": lambda a, c, **k: a.add_patch(FancyArrowPatch((1, 5), (9, 5), arrowstyle="simple,head_width=60,tail_width=50", color=c, **k)),
    "text": lambda a, c, **k: a.text(5, 5, "HHH", color=c, **BIG, **k),
    "annotate": lambda a, c, **k: a.annotate("HHH", (5, 5), color=c, **BIG, **k),
    "Text": lambda a, c, **k: a.add_artist(Text(5, 5, "HHH", color=c, **BIG, **k)),
}
NO_KEYWORD = {
    "quiver": lambda a, c: a.quiver([1], [5], [8], [0], color=c, angles="xy", scale_units="xy", scale=1, width=.12),
    "pie's Wedge": lambda a, c: a.pie([1], colors=[c], center=(5, 5), radius=4, frame=True)[0][0],
    "table": lambda a, c: a.table(cellText=[[""]], cellColours=[[c]], bbox=[.2, .2, .6, .6]),
    "legend": legend,
}
PARTS = {
    "title": lambda a, c, **k: a.set_title("HHHH", y=.4, pad=0, color=c, fontsize=50, fontweight="bold", **k),
    "title left": lambda a, c, **k: a.set_title("HHH", loc="left", y=.4, pad=0, color=c, fontsize=50, fontweight="bold", **k),
    "suptitle": lambda a, c, **k: a.figure.suptitle("HHHH", y=.62, color=c, fontsize=50, fontweight="bold", **k),
    "figure legend": lambda a, c: legend(a, c, a.figure),
    "legend title": lambda a, c: legend(a, c, title="T"),
    "x label": lambda a, c, **k: a.set_xlabel("HHHH", labelpad=-140, color=c, fontsize=50, fontweight="bold", **k),
    "ticks": lambda a, c: a.tick_params(axis="x", length=240, width=60, direction="inout", color=c),
    "tick labels": lambda a, c: a.tick_params(axis="x", labelsize=60, labelcolor=c, pad=-130),
    "grid": lambda a, c: a.grid(True, color=c, lw=40, alpha=1),
    "frame": lambda a, c: None,  # (rcParams', as the Axes is made)
}
ALL = {**ARTISTS, **NO_KEYWORD, **PARTS}


def axes():
    f = plt.figure(figsize=(4, 4), dpi=50)
    return f.add_axes([.1, .1, .8, .8])


def value(f):
    # (a whole number as one: 7, 7.0)
    try:
        v = f()
        v = float(v)
        return "%g" % v
    except Exception as e:
        return type(e).__name__
    finally:
        plt.close("all")


def after(r, do):
    do(r)
    return r.get_zorder()


def assigned(r, z=1.5):
    r.zorder = z
    return r.zorder if r.get_zorder() == z else "not read"


for n, f in {**ARTISTS, **NO_KEYWORD, **{k: PARTS[k] for k in ("title", "suptitle", "figure legend", "x label")}}.items():
    given = n not in NO_KEYWORD and n != "figure legend"
    print(n, "|", *["%s: %s" % (k, value(v)) for k, v in {
        "none given": lambda: f(axes(), "red").get_zorder(), "attribute": lambda: f(axes(), "red").zorder,
        **({"None": lambda: f(axes(), "red", zorder=None).get_zorder(), "7": lambda: f(axes(), "red", zorder=7).get_zorder()} if given else {}),
        "set None": lambda: after(f(axes(), "red"), lambda r: r.set_zorder(None)),
        "level=4": lambda: after(f(axes(), "red"), lambda r: r.set_zorder(level=4)),
        "assigned 1.5": lambda: assigned(f(axes(), "red"))}.items()])


def picture(things, only=None, below="line", beside=None):
    """the things, or one of them alone, at the zorder of its class where none is given"""
    if "frame" in [t[0] for t in things] and only in (None, "frame"):
        plt.rcParams["axes.linewidth"], plt.rcParams["axes.edgecolor"] = 40, "magenta"
    a = axes()
    matplotlib.rcdefaults()
    matplotlib.use("Agg")
    a.set_axisbelow(below)
    a.set(xlim=(0, 10), ylim=(0, 10), yticks=[5])
    a.set_xticks([5], ["HHH"])
    a.tick_params(length=0, labelsize=1)
    if beside is not None:
        a.plot([0, .5], [.2, .2], color="gray", zorder=beside)
    for (n, how, z), c in zip(things, COLORS):
        if only not in (None, n):
            continue
        k = {"given": {"zorder": z}, "unclipped": {"clip_on": False}, "unclipped, given": {"clip_on": False, "zorder": z}}.get(how, {})
        r = ALL[n](a, c, **k)
        if only is None and how == "assigned":
            r.zorder = z
        elif only is None and how == "set":
            r.set_zorder(z)
    a.set(xlim=(0, 10), ylim=(0, 10), yticks=[5])
    a.set_xticks([5], ["HHH"])
    out = io.BytesIO()
    a.figure.savefig(out, format="png")
    out.seek(0)
    plt.close("all")
    return np.asarray(plt.imread(out))[:, :, :3]


ALONE = {}  # (where each thing is seen alone)


def row(*things, below="line", beside=None):
    """things: (name, how its zorder is given, zorder), red, blue, lime in turn (a frame magenta)"""
    things = [(t, "", None) if isinstance(t, str) else t for t in things]
    colors = {t[0]: COLORS["magenta" if t[0] == "frame" else c] for t, c in zip(things, COLORS)}

    def has(p, c):
        return np.abs(p - np.array(c)).sum(axis=2) < .3
    where = True
    for t, c in zip(things, COLORS):
        k = t, c, below, beside
        if k not in ALONE:
            ALONE[k] = has(picture(things, t[0], below, beside), colors[t[0]])
        where = ALONE[k] & where
    assert where.sum() >= 12, (things, where.sum())
    try:
        p = picture(things, None, below, beside)
        seen = [n for n, c in colors.items() if has(p, c)[where].mean() > .8]
    except Exception as e:
        seen = [type(e).__name__]
    print(" ".join(str(v) for t in things for v in (*t[:2], "" if t[2] is None and t[1] != "given" else t[2], "+")).replace("  ", " ").replace("  ", " ").strip(" +"),
          *(["axisbelow=%s" % below] if below != "line" else []), *(["and a line at %s elsewhere" % beside] if beside is not None else []), "->", *seen or ["neither"])


print("None given")
for n in ("contourf", "scatter", "fill_between", "LineCollection", "hlines", "vlines", "plot", "fill", "bar's Rectangle", "text"):
    row((n, "given", None), "imshow")
print("assigned")
for n in [*ARTISTS, *NO_KEYWORD]:
    if n != "imshow":
        row((n, "assigned", -1), "imshow")
    row((n, "assigned", 7), "legend" if n != "legend" else "text")
print("titles and legends")
for n in ("plot", "imshow", "contourf", "bar's Rectangle", "text"):
    for z in (3, 4, 6):
        row("title", (n, "given", z))
    row((n, "given", 6), "legend", "title")
row("title", "legend")
row(("plot", "given", 6), "title", "legend")
row(("title", "set", 6), "legend")
row(("title", "assigned", 1.5), "plot")
row(("title", "given", 6), "legend")
row("title left", "title", ("plot", "given", 2.5))
row(("title left", "assigned", 4), "title")
row(("legend", "assigned", 1.5), "plot")
row(("legend", "set", 1.5), "plot", "title")
row(("legend", "set", 2.5), "plot", "title")
row("suptitle", ("plot", "given", 9))
row("suptitle", "legend")
row("suptitle", "figure legend")
row(("suptitle", "set", 6), "figure legend")
# (a line somewhere else with a zorder of its own: nothing of the rest changes)
for things in (("title", "legend"), ("title", "legend title"), ("text", "title"), ("table", "tick labels"), ("x label", "text"), ("text", "legend"),
               ("title", "figure legend"), ("grid", "scatter"), ("bar's Rectangle", "ticks")):
    for z in (6, -1):
        row(*things, beside=z)
print("axis labels, ticks, grid, frame")
for n in ("x label", "ticks", "tick labels", "grid"):
    for m in ("imshow", "scatter", "plot", "text", "table", "legend", "title"):
        row(n, m)
    row(n, ("plot", "given", 1.2))
    row(n, "scatter", below=False)
    row(n, "plot", below=False)
    row(n, "scatter", below=True)
row("x label", ("scatter", "unclipped", None))
row("x label", ("plot", "unclipped", None))
row("ticks", ("Rectangle", "unclipped", None))
row("ticks", ("Rectangle", "unclipped, given", 6), "title")
row("tick labels", "table", ("plot", "given", 6))
row("axhline", "frame")
row("grid", "frame")
row("grid", "frame", below=False)
row(("axhline", "given", 4), "frame")
row(("axhline", "assigned", 2.5), "frame", "grid")
print("3-D: none given, attribute, set None, level=4, assigned 1.5, drawn by the place computed, by its own")
X, Y = np.meshgrid([0., 1, 2], [0., 1, 2])
SOLID = {"plot": lambda a, **k: a.plot([0, 1], [0, 1], [0, 1], **k)[0], "scatter": lambda a, **k: a.scatter([1], [1], [1], **k),
         "plot_surface": lambda a: a.plot_surface(X, Y, X + Y), "plot_wireframe": lambda a: a.plot_wireframe(X, Y, X + Y)}


def solid(**k):
    return plt.figure(figsize=(2, 2), dpi=50).add_subplot(projection="3d", **k)


def drawn(a, r, z):
    r.zorder = z
    a.figure.savefig(io.BytesIO(), format="png")
    return r.zorder


for n, f in SOLID.items():
    tried = [lambda: f(solid()).get_zorder(), lambda: f(solid()).zorder, lambda: after(f(solid()), lambda r: r.set_zorder(None)),
             lambda: after(f(solid()), lambda r: r.set_zorder(level=4)), lambda: assigned(f(solid())),
             lambda: (lambda a: drawn(a, f(a), 9))(solid()), lambda: (lambda a: drawn(a, f(a), 9))(solid(computed_zorder=False))]
    if n in ("plot", "scatter"):
        tried += [lambda: f(solid(), zorder=None).get_zorder(), lambda: f(solid(), zorder=7).get_zorder()]
    print(n, "|", *map(value, tried))
print("x tick labels placed inside the plot area (va=, rotation_mode=, a pad below 0; major, minor, on the far side) and an artist")
INSIDE = {
    "va=bottom": lambda a, **k: a.set_xticks([3, 6], ["HH", "HH"], va="bottom", **k),
    "va=center": lambda a, **k: a.set_xticks([3, 6], ["HH", "HH"], va="center", **k),
    "va=baseline": lambda a, **k: a.set_xticks([3, 6], ["HH", "HH"], va="baseline", **k),
    "minor, va=bottom": lambda a, **k: a.set_xticks([3.5, 6.5], ["HH", "HH"], minor=True, va="bottom", **k),
    "anchor, turned 90": lambda a, **k: a.set_xticks([3, 6], ["HHH", "HHH"], rotation=90, rotation_mode="anchor", ha="left", **k),
    "set_xticklabels, va=bottom": lambda a, **k: (a.set_xticks([3, 6]), a.set_xticklabels(["HH", "HH"], va="bottom", **k)),
    "labeltop, pad=-40": lambda a, fontsize, fontweight, color: (a.set_xticks([3, 6]), a.tick_params(
        axis="x", labeltop=True, labelbottom=False, pad=-40, labelsize=fontsize, labelcolor=color)),
    "labelright, pad=-40": lambda a, fontsize, fontweight, color: (a.set_yticks([3, 6]), a.tick_params(
        axis="y", labelright=True, labelleft=False, pad=-40, labelsize=fontsize, labelcolor=color)),
    "va=top": lambda a, **k: a.set_xticks([3, 6], ["HH", "HH"], va="top", **k),
}
UNDER = {
    "nothing": lambda a: None,
    "imshow": lambda a: a.imshow([[0, 0]], cmap=ListedColormap(["blue", "blue"]), extent=(1, 9, 1, 9), aspect="auto"),
    "fill": lambda a: a.fill([1, 9, 9, 1], [1, 1, 9, 9], color="blue"),
    "bar": lambda a: a.bar([5], [20], width=30, color="blue"),
    "contourf": lambda a: a.contourf([1, 9], [1, 9], [[0, 0], [0, 0]], levels=[-1, 1], colors=["blue"]),
    "scatter": lambda a: a.scatter([5], [5], s=200000, color="blue"),
    "plot": lambda a: a.plot([1, 9], [5, 5], color="blue", lw=400),
    "fill, zorder 1.5": lambda a: a.fill([1, 9, 9, 1], [1, 1, 9, 9], color="blue", zorder=1.5),
    "fill, zorder 1.6": lambda a: a.fill([1, 9, 9, 1], [1, 1, 9, 9], color="blue", zorder=1.6),
}
for n, labels in INSIDE.items():
    said = {}
    for m, art in UNDER.items():
        for below in ("line", True, False):
            f = plt.figure(figsize=(4, 4), dpi=80)
            a = f.add_axes([.15, .15, .7, .7])
            a.set_axisbelow(below)
            labels(a, fontsize=22, fontweight="bold", color="red")
            art(a)
            a.set(xlim=(1, 9), ylim=(1, 9))
            o = io.BytesIO()
            f.savefig(o, format="png")
            o.seek(0)
            p = plt.imread(o)[52:268, 52:268, :3]  # (the plot area, without its edges)
            said.setdefault("seen" if (np.abs(p - np.array(COLORS["red"])).sum(axis=2) < .1).sum() > 60 else "not", []).append("%s %s" % (m, below))
            plt.close("all")
    print(n, *("| %s: %s" % (k, ", ".join(v)) for k, v in sorted(said.items())))
