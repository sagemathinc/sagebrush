# Which of two artists is on top where both lie, whatever the order they are added in: for each mode and each first artist
# (red) the second ones (blue) it is over and the ones it is under, by the pixels where each alone has its color.
# Matplotlib 3.11.1's output is mpl_draw_order_cases.out.
import io
import warnings
import matplotlib
matplotlib.use("Agg")
warnings.simplefilter("ignore")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.collections import LineCollection
from matplotlib.colors import ListedColormap
from matplotlib.patches import Rectangle

COLORS = {"red": (1, 0, 0), "blue": (0, 0, 1)}
G = np.arange(0, 11.)
Z = np.ones((11, 11))
RAMP = np.add.outer(G, G) / 20


def cm(c):
    return ListedColormap([c, c])


def one(r):
    return r[0] if isinstance(r, (list, tuple)) else r


def legend(a, c, zorder=None):
    line, = plt.figure().add_subplot().plot([], [], color=c, lw=40)
    r = a.legend([line], ["M"], loc="center", fontsize=40)
    if zorder is not None:
        r.set_zorder(zorder)
    return r


ARTISTS = {
    "plot": lambda a, c, **k: one(a.plot([1, 9], [5, 5], color=c, lw=60, **k)),
    "markers": lambda a, c, **k: one(a.plot([5], [5], "s", ms=90, color=c, **k)),
    "scatter": lambda a, c, **k: a.scatter([5], [5], s=9000, color=c, **k),
    "imshow": lambda a, c, **k: a.imshow(Z, cmap=cm(c), extent=(1, 9, 2, 8), aspect="auto", **k),
    "contourf": lambda a, c, **k: a.contourf(G, G, RAMP, levels=[-1, 2], colors=[c], **k),
    "fill_between": lambda a, c, **k: a.fill_between([1, 9], [2, 2], [8, 8], color=c, **k),
    "fill": lambda a, c, **k: one(a.fill([1, 9, 9, 1], [2, 2, 8, 8], color=c, **k)),
    "bar": lambda a, c, **k: a.bar([5], [9], width=6, color=c, **k),
    "hist": lambda a, c, **k: a.hist([5] * 9, bins=[2, 8], color=c, **k)[2],
    "add_patch": lambda a, c, **k: a.add_patch(Rectangle((2, 2), 6, 6, color=c, **k)),
    "axvline": lambda a, c, **k: a.axvline(5, color=c, lw=60, **k),
    "hlines": lambda a, c, **k: a.hlines([5], 1, 9, color=c, lw=60, **k),
    "text": lambda a, c, **k: a.text(5, 5, "HHH", color=c, fontsize=60, weight="bold", ha="center", va="center", **k),
    "annotate": lambda a, c, **k: a.annotate("HHH", (5, 5), color=c, fontsize=60, weight="bold", ha="center", va="center", **k),
    "arrow": lambda a, c, **k: a.annotate("", (9, 5), xytext=(1, 5), arrowprops=dict(width=50, headwidth=60, color=c), **k),
    "errorbar": lambda a, c, **k: a.errorbar([5], [5], xerr=[4], color=c, lw=60, elinewidth=60, **k),
    "quiver": lambda a, c, **k: a.quiver([1], [5], [8], [0], color=c, angles="xy", scale_units="xy", scale=1, width=.12, **k),
    "barh": lambda a, c, **k: a.barh([5], [9], height=6, color=c, **k),
    "step": lambda a, c, **k: one(a.step([1, 9], [5, 5], color=c, lw=60, **k)),
    "vlines": lambda a, c, **k: a.vlines([5], 1, 9, color=c, lw=60, **k),
    "LineCollection": lambda a, c, **k: a.add_collection(LineCollection([[(1, 5), (9, 5)]], colors=c, linewidths=60, **k)),
    "pie": lambda a, c, **k: one(a.pie([1], colors=[c], center=(5, 5), radius=4, frame=True)[0]),
    "table": lambda a, c, **k: a.table(cellText=[[""]], cellColours=[[c]], bbox=[.2, .2, .6, .6], **k),
    "legend": legend,
    "grid": lambda a, c, **k: a.grid(True, color=c, lw=30, alpha=1, **k),
}
# (one of each kind: the seconds, and the firsts of the modes beside the plain one)
KINDS = ["plot", "scatter", "imshow", "contourf", "bar", "text", "grid"]
NO_ZORDER = ("table", "quiver", "pie", "legend")  # (not taken by Sagebrush's, or not by Matplotlib's)
MODES = {
    # (the first's keywords, the second's, what is done after)
    "zorder 10 first": (dict(zorder=10), {}, None),
    "zorder 1.5 first": (dict(zorder=1.5), {}, None),
    "zorder 0.7 second": ({}, dict(zorder=.7), None),
    "set_zorder 10 first": ({}, {}, lambda a, b, r, s: r.set_zorder(10)),
    "set_zorder 0.7 second": ({}, {}, lambda a, b, r, s: s.set_zorder(.7)),
    "axisbelow True": ({}, {}, lambda a, b, r, s: a.set_axisbelow(True)),
    "axisbelow line": ({}, {}, lambda a, b, r, s: a.set_axisbelow("line")),
    "axisbelow False": ({}, {}, lambda a, b, r, s: a.set_axisbelow(False)),
    "clip_on False first": (dict(clip_on=False), {}, None),
    "clip_on False second": ({}, dict(clip_on=False), None),
    "twin": ({}, {}, None),
    "twin, zorder 10 first": (dict(zorder=10), {}, None),
    "twin below": ({}, {}, lambda a, b, r, s: (b.set_zorder(-1), a.set_facecolor("none"))),
}
SET = ("imshow", "contourf", "scatter", "fill_between", "text")  # (those with a set_zorder in Sagebrush)


def picture(draw, twin):
    f = plt.figure(figsize=(3, 3), dpi=50)
    a = f.add_axes([.05, .05, .9, .9])
    b = a.twinx() if twin else a
    draw(a, b)
    for x in (a, b):
        x.set(xlim=(0, 10), ylim=(0, 10), xticks=[5], yticks=[5])
        x.tick_params(length=0, labelsize=1)
    out = io.BytesIO()
    f.savefig(out, format="png")
    out.seek(0)
    plt.close("all")
    return np.asarray(plt.imread(out))[:, :, :3]


def has(p, c):
    return np.abs(p - np.array(COLORS[c])).sum(axis=2) < .3


ALONE = {}


def alone(n, c, twin):
    k = n, c, twin
    if k not in ALONE:
        ALONE[k] = has(picture(lambda a, b: ARTISTS[n](b if c == "blue" else a, c), twin), c)
    return ALONE[k]


def row(mode, first, seconds, before={}, after={}, then=None):
    twin = mode.startswith("twin")
    out = {"over": [], "under": [], "mixed": []}
    for second in seconds:
        if first == second and first in ("grid", "legend"):
            continue

        def draw(a, b):
            r = ARTISTS[first](a, "red", **before)
            s = ARTISTS[second](b, "blue", **after)
            if then:
                then(a, b, r, s)
        both = alone(first, "red", twin) & alone(second, "blue", twin)
        assert both.sum() >= 20, (first, second)
        p = picture(draw, twin)
        red, blue = has(p, "red")[both].mean(), has(p, "blue")[both].mean()
        out["over" if red > .8 else "under" if blue > .8 else "mixed"].append(second)
    print("%s | %s | %s" % (mode, first, " | ".join("%s: %s" % (k, " ".join(v) or "none") for k, v in out.items() if v or k != "mixed")))


for n in ARTISTS:
    row("plain", n, KINDS + ["fill_between", "errorbar", "quiver", "table", "legend"])
for mode, (before, after, then) in MODES.items():
    firsts = SET if mode.startswith("set_") and "first" in mode else KINDS
    seconds = SET if mode.startswith("set_") and "second" in mode else KINDS
    for n in firsts:
        if not (before and n in NO_ZORDER) and not (before and n == "grid"):
            row(mode, n, [m for m in seconds if not (after and m in NO_ZORDER + ("grid",))], before, after, then)
# (the legend is at 5: over what is at 5 too, under what is higher)
for z in (4, 5, 5.5):
    for n in ("plot", "imshow", "bar", "text", "errorbar"):
        row("zorder %s first" % z, n, ["legend"], dict(zorder=z))
for n in SET:
    row("set_zorder 10 first", n, ["legend"], then=lambda a, b, r, s: r.set_zorder(10))
c = plt.figure().add_subplot().contourf(RAMP)
print("contourf's zorder |", c.get_zorder(), end=" ")
c.set_zorder(3)
print(c.get_zorder(), plt.figure().add_subplot().contourf(RAMP, zorder=5).get_zorder())
# (errorbar's data line, at 2.1, over a line plotted later, its bars under it; barsabove: both under)
for kw in ({}, dict(zorder=5), dict(barsabove=True)):
    f = plt.figure(figsize=(3, 3), dpi=50)
    a = f.add_axes([0, 0, 1, 1])
    a.errorbar([2, 5, 8], [5, 5, 5], yerr=2, color="red", ecolor="blue", lw=20, elinewidth=20, **kw)
    a.plot([5, 5], [0, 10], color="lime", lw=8)
    a.set(xlim=(0, 10), ylim=(0, 10))
    out = io.BytesIO()
    f.savefig(out, format="png")
    out.seek(0)
    p = np.asarray(plt.imread(out))
    print("errorbar, then plot", kw, *("".join(str(int(round(float(v)))) for v in p[y, x, :3]) for y, x in ((75, 75), (75, 82), (60, 75))))
