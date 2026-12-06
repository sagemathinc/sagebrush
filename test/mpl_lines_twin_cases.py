# matplotlib's hlines and vlines, and twinx: the segments, colors, widths and label of the LineCollection, the limits
# the lines autoscale to, and a twin's shared x axis, own y axis and color cycle, its place and its host's.
# CPython with matplotlib prints what test/mpl_oracle_gen.py records in test/mpl-oracle.json;
# Sagebrush must print the same (test/mpl-lines-twin.test.ts).
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import to_hex
import numpy as np


def lim(t):
    return tuple(round(float(v), 10) for v in t)


def segs(lc):
    return [[[float(v) for v in pt] for pt in np.asarray(s).tolist()] for s in lc.get_segments()]


def colors(lc):
    return [[round(float(v), 6) for v in c] for c in np.asarray(lc.get_colors()).tolist()]


def widths(lc):
    return [float(w) for w in np.ravel(lc.get_linewidth())]


def box(ax):
    return tuple(round(float(v), 6) for v in ax.get_position().bounds)


def case(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, e)
    plt.close("all")


# ---- hlines and vlines
def hlines_basic():
    plt.figure()
    lc = plt.hlines([0.5, 1.0], 0, 2, colors="r", linestyles="dashed")
    ax = plt.gca()
    return type(lc).__name__, segs(lc), colors(lc), lc.get_label(), lim(ax.get_xlim()), lim(ax.get_ylim())
case("hlines", hlines_basic)


def vlines_colors():
    plt.figure()
    lc = plt.vlines([3, 4], [0, 1], [2, 4], colors=["g", "b"], label="v")
    ax = plt.gca()
    return segs(lc), colors(lc), lc.get_label(), lim(ax.get_xlim()), lim(ax.get_ylim())
case("vlines colors", vlines_colors)


def hlines_broadcast():
    fig, ax = plt.subplots()
    lc = ax.hlines(y=np.array([1, 2, 3]), xmin=[0, 1, 2], xmax=5, label="h")
    ax.plot([0, 1], [0, 1], label="p")
    ax.legend()
    return (segs(lc), colors(lc), widths(lc), lim(ax.get_xlim()), lim(ax.get_ylim()),
            [t.get_text() for t in ax.get_legend().get_texts()])
case("hlines broadcast", hlines_broadcast)


def vlines_scalar():
    fig, ax = plt.subplots()
    lc = ax.vlines(2.5, -1, 1, linewidth=3)
    return segs(lc), widths(lc), lim(ax.get_xlim()), lim(ax.get_ylim())
case("vlines scalar", vlines_scalar)


def default_color():
    # (rcParams lines.color, not the color cycle; no label: '_child<n>', n the artists before it)
    fig, ax = plt.subplots()
    ax.plot([0, 1])
    lc = ax.hlines(1, 0, 1)
    line, = ax.plot([1, 2])
    return colors(lc), lc.get_label(), line.get_label(), to_hex(line.get_color())
case("default color", default_color)


def keywords():
    fig, ax = plt.subplots()
    a = ax.hlines(1, 0, 1, color="r")
    b = ax.vlines([1, 2, 3], 0, 1, colors=["r", "g"], alpha=0.5, lw=[1, 2])
    return colors(a), colors(b), widths(b), len(b.get_segments())
case("keywords", keywords)


def two_d():
    fig, ax = plt.subplots()
    return segs(ax.hlines([[1, 2], [3, 4]], 0, 1)), lim(ax.get_ylim())
case("2-D positions", two_d)


def nonfinite():
    fig, ax = plt.subplots()
    ax.vlines([1, np.nan], 0, 1)
    return lim(ax.get_xlim()), lim(ax.get_ylim())
case("a NaN position", nonfinite)


case("vlines mismatch", lambda: plt.subplots()[1].vlines(3, [0, 1], [2, 4, 5]))
case("hlines bad style", lambda: plt.subplots()[1].hlines(1, 0, 1, linestyles="foo"))
case("hlines bad keyword", lambda: plt.subplots()[1].hlines(1, 0, 1, foo=1))
case("hlines repr", lambda: repr(plt.subplots()[1].hlines(1, 0, 1)).split(" object at ")[0])


def legend_entry():
    fig, ax = plt.subplots()
    ax.hlines([1, 2], 0, 1, label="levels")
    ax.vlines([0.5], 0, 3, label="_hidden")
    leg = ax.legend()
    return [t.get_text() for t in leg.get_texts()]
case("legend entry", legend_entry)


# ---- twinx
def twinx_limits():
    fig, ax = plt.subplots()
    ax.plot([1, 2, 3], [1, 4, 9])
    ax2 = ax.twinx()
    l2, = ax2.plot([1, 2, 3], [100, 50, 10])
    l3, = ax2.plot([1, 2, 3], [1, 5, 10])
    return (len(fig.axes), plt.gca() is ax2, to_hex(l2.get_color()), to_hex(l3.get_color()), lim(ax.get_xlim()),
            lim(ax2.get_xlim()), lim(ax.get_ylim()), lim(ax2.get_ylim()), [float(v) for v in ax2.get_xticks()],
            [float(v) for v in ax2.get_yticks()])
case("twinx limits", twinx_limits)


def twinx_shared():
    fig, ax = plt.subplots()
    ax.plot([1, 2, 3], [1, 4, 9])
    ax2 = ax.twinx()
    ax2.plot([0, 10], [5, 5])
    out = [lim(ax.get_xlim()), lim(ax2.get_xlim())]
    ax.set_xlim(0, 4)
    out.append(lim(ax2.get_xlim()))
    ax2.set_xlim(-1, 2)
    out.append(lim(ax.get_xlim()))
    ax2.set_xscale("log")
    out.append(ax.get_xscale())
    return out
case("twinx shared x", twinx_shared)


def twinx_ticks():
    # (the twin's x axis is not shown: ticks set on either are both's)
    fig, ax = plt.subplots()
    ax.plot([1, 2, 3], [1, 2, 3])
    ax2 = ax.twinx()
    ax2.set_xticks([1.5, 2.5])
    out = [[float(v) for v in ax.get_xticks()]]
    ax.set_xticks([1, 2], ["a", "b"])
    out.append(([float(v) for v in ax2.get_xticks()], [t.get_text() for t in ax2.get_xticklabels()]))
    return out
case("twinx x ticks", twinx_ticks)


def twinx_place():
    fig, axs = plt.subplots(1, 2)
    t = axs[0].twinx()
    out = [box(t) == box(axs[0]), axs[0].get_adjustable(), t.get_adjustable()]
    fig.subplots_adjust(left=0.2, wspace=0.5)
    out += [box(t) == box(axs[0]), box(t)]
    return out
case("twinx place", twinx_place)


def pyplot_twinx():
    plt.figure()
    plt.plot([1, 2])
    t = plt.twinx()
    return t is plt.gca(), len(plt.gcf().axes), repr(t)
case("pyplot.twinx", pyplot_twinx)


def twinx_subplot():
    # (pyplot.subplot of the host's place is the host, not its twin)
    plt.figure()
    ax = plt.subplot(1, 2, 1)
    ax.twinx()
    return plt.subplot(1, 2, 1) is ax
case("twinx subplot", twinx_subplot)


def twinx_legends():
    fig, ax = plt.subplots()
    ax.plot([0, 1], label="left")
    ax2 = ax.twinx()
    ax2.plot([1, 0], label="right")
    return [t.get_text() for t in ax.legend().get_texts()], [t.get_text() for t in ax2.legend().get_texts()]
case("twinx legends", twinx_legends)

