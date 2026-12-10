# seaborn's options and edge cases against seaborn 0.13.2 (the final-round review of #3812): under CPython the facts
# are read from what seaborn drew (its artists), under Sagebrush from what its seaborn recorded
import sys, warnings
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import seaborn as sns

SB = sys.implementation.name != "cpython"


def r(v):
    return np.round(np.asarray(v, dtype=float), 9).tolist()


def bars(ax, horizontal=False):
    if SB:
        L = [L for L in ax._sns_layers if L["kind"] == "bars"][0]
        return r(L["h"])
    return r([p.get_width() if horizontal else p.get_height() for p in ax.patches])


def points(ax):
    # (every strip point as (category position, value), sorted)
    if SB:
        pts = [(L["pos"] + o, v) for L in ax._sns_layers if L["kind"] == "points" for o, v in zip(L["offsets"], L["values"])]
    else:
        pts = [tuple(p) for c in ax.collections for p in np.asarray(c.get_offsets()).tolist()]
    return sorted((round(float(a), 9), round(float(b), 9)) for a, b in pts)


def xlabels(ax):
    if SB:
        return list(ax._sns_labels) if hasattr(ax, "_sns_labels") else ["", ""]
    return [ax.get_xlabel(), ax.get_ylabel()]


def ticks(ax):
    return [t.get_text() for t in ax.get_xticklabels()]


def fresh():
    plt.close("all")
    fig, ax = plt.subplots()
    return ax


# histogram normalization: by the values the bins count
for stat in ("density", "probability", "proportion", "percent"):
    ax = fresh()
    sns.histplot([0, 1, 2, 9], bins=2, binrange=(0, 2), stat=stat, ax=ax)
    print("norm", stat, bars(ax))
ax = fresh()
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    sns.histplot([0, 1, 2], bins=2, binrange=(20, 30), stat="density", ax=ax)
print("norm none counted", bars(ax))
# singular densities: no line; kdeplot warns
for d in ([3.0], [3.0, 3, 3]):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        ax = fresh()
        sns.kdeplot(d, ax=ax)
    n = len([L for L in getattr(ax, "_sns_layers", []) if L["kind"] in ("line", "fill")]) if SB else len(ax.lines) + len(ax.collections)
    print("kde singular", d, n, [str(x.message) for x in w if issubclass(x.category, UserWarning)])
    ax = fresh()
    sns.histplot(d, kde=True, ax=ax)
    n = len([L for L in ax._sns_layers if L["kind"] == "line"]) if SB else len(ax.lines)
    print("hist kde singular", d, n, bars(ax))
# a filled KDE: one shape, its alpha
ax = fresh()
sns.kdeplot([0, 1, 2], fill=True, alpha=.8, ax=ax)
if SB:
    print("kde fill", [(L["kind"], L.get("alpha")) for L in ax._sns_layers])
else:
    print("kde fill", [("fill", round(float(c.get_facecolor()[0][3]), 9)) for c in ax.collections] + [("line", None) for _ in ax.lines])
# category order, axis labels, numeric categories, missing categories, lone points
d = {"group": ["B", "A", "B", "A"], "value": [2, 1, 4, 3]}
ax = fresh()
sns.stripplot(x=d["group"], y=d["value"], order=["A", "B"], jitter=False, ax=ax)
print("order", points(ax), ticks(ax))
ax = fresh()
sns.boxplot(d, x="group", y="value", ax=ax)
print("box labels", xlabels(ax), ticks(ax))
ax = fresh()
sns.stripplot(x=[20, 10, 20, 10], y=[1, 2, 3, 4], jitter=False, ax=ax)
print("numeric categories", points(ax), ticks(ax))
ax = fresh()
sns.stripplot(x=["A", None, "B"], y=[1, 2, 3], jitter=False, ax=ax)
print("missing category", points(ax), ticks(ax))
ax = fresh()
sns.stripplot(x=["A", "B"], y=[1, 2], ax=ax)
print("lone points", points(ax))
ax = fresh()
sns.stripplot(np.array([[1, 10], [2, 20]]), order=[1, 0], jitter=False, ax=ax)
print("wide order", points(ax), ticks(ax))
ax = fresh()
sns.stripplot({1: [1, 2], "1": [10, 20]}, jitter=False, ax=ax)
print("wide same name", points(ax), ticks(ax))
# boxplot without fliers
ax = fresh()
sns.boxplot([1, 1, 2, 2, 20], showfliers=False, ax=ax)
if SB:
    print("fliers", [len(L["fliers"]) for L in ax._sns_layers if L["kind"] == "box"])
else:
    print("fliers", [sum(len(l.get_xdata()) for l in ax.lines if l.get_marker() not in ("None", None, "", " "))])
# degenerate violins: a line across the full width at the value
for d in ([3.0], [3.0, 3, 3]):
    ax = fresh()
    sns.violinplot(d, ax=ax)
    if SB:
        print("violin singular", [(r(L["support"]), r(L["half"])) for L in ax._sns_layers if L["kind"] == "violin"])
    else:
        print("violin singular", [(r([l.get_ydata()[0]]), r([(l.get_xdata()[1] - l.get_xdata()[0]) / 2])) for l in ax.lines])
# lineplot: rows with a missing value dropped; orient="y" sorts by y
ax = fresh()
sns.lineplot(x=[1, 2, 3], y=[1, np.nan, 3], ax=ax)
if SB:
    L = ax._sns_layers[0]
    print("line nan", r(L["x"]), r(L["y"]))
else:
    print("line nan", r(ax.lines[0].get_xdata()), r(ax.lines[0].get_ydata()))
ax = fresh()
sns.lineplot(x=[1, 2, 3], y=[3, 1, 2], orient="y", ax=ax)
if SB:
    L = ax._sns_layers[0]
    print("line orient y", r(L["x"]), r(L["y"]))
else:
    print("line orient y", r(ax.lines[0].get_xdata()), r(ax.lines[0].get_ydata()))
# jointplot: each margin counts its own variable's values; shared and given limits; marginal bins
g = sns.jointplot(x=[1, 2, np.nan], y=[np.nan, 20, 30])
print("joint margins", sum(bars(g.ax_marg_x)), sum(bars(g.ax_marg_y, True)))
g = sns.jointplot(x=[1, 2, 3], y=[4, 5, 6])
g.ax_joint.set_xlim(0, 10)
g.ax_joint.set_ylim(0, 20)
print("joint shared", r(g.ax_marg_x.get_xlim()), r(g.ax_marg_y.get_ylim()))
g = sns.jointplot(x=[1, 2, 3], y=[4, 5, 6], xlim=(0, 10), ylim=(0, 20))
print("joint limits", r(g.ax_joint.get_xlim()), r(g.ax_marg_x.get_xlim()), r(g.ax_marg_y.get_ylim()))
g = sns.jointplot(x=[1, 2, 3, 4], y=[4, 5, 6, 7], marginal_kws={"bins": 1})
print("joint bins", len(bars(g.ax_marg_x)), len(bars(g.ax_marg_y, True)))
plt.close("all")
# theme overrides
sns.set_theme(style="whitegrid", rc={"axes.facecolor": "pink", "axes.labelsize": 30})
print("theme rc", plt.rcParams["axes.facecolor"], float(plt.rcParams["axes.labelsize"]))
sns.set_style("whitegrid", rc={"axes.facecolor": "pink"})
print("style rc", plt.rcParams["axes.facecolor"])
sns.set_theme(style="white")
sns.set_theme(style=None, rc={"axes.facecolor": "pink", "axes.labelsize": 30})
print("theme rc no style", plt.rcParams["axes.facecolor"], float(plt.rcParams["axes.labelsize"]))
sns.set_theme(style="white")
_before = plt.rcParams["axes.labelsize"]
sns.set_style("whitegrid", rc={"axes.facecolor": "pink", "axes.labelsize": 40})
print("style rc filtered", plt.rcParams["axes.facecolor"], plt.rcParams["axes.labelsize"] == _before)
sns.set_theme(style="white")
sns.set_style(style=None, rc={"axes.facecolor": "pink"})
print("style rc no style", plt.rcParams["axes.facecolor"])
# set_theme's font: the style's font.family (a later rc wins)
sns.set_theme(font="monospace")
print("theme font", plt.rcParams["font.family"])
sns.set_theme(style="white", font="serif")
print("theme font white", plt.rcParams["font.family"])
sns.set_theme(style=None, font="cursive")
print("theme font no style", plt.rcParams["font.family"])
sns.set_theme(font="monospace", rc={"font.family": "fantasy"})
print("theme font rc", plt.rcParams["font.family"])
sns.set(font=["DejaVu Sans Mono", "monospace"])
print("set font list", plt.rcParams["font.family"])
sns.set_style("ticks", rc={"font.family": "serif"})
print("style font rc", plt.rcParams["font.family"])
sns.set_theme()
print("theme font default", plt.rcParams["font.family"])
# a font rcParams refuses: the error, and the style as it was
for _f in (lambda: sns.set_theme(context=None, palette=None, font=5),
           lambda: sns.set_style("darkgrid", rc={"font.family": 5})):
    plt.rcParams.update({"font.family": ["previous"], "axes.facecolor": "orange", "axes.grid": False})
    try:
        _f()
        print("bad font accepted")
    except ValueError as e:
        print("bad font", e)
    print("bad font kept", plt.rcParams["font.family"], plt.rcParams["axes.facecolor"], plt.rcParams["axes.grid"])
sns.set_theme()
