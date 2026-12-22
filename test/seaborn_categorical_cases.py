# seaborn's categorical, line and joint plots against seaborn 0.13.2's statistics: under CPython the reference is
# what seaborn draws from (matplotlib's boxplot_stats, seaborn's KDE with violinplot's settings, jointplot's and
# lineplot's artists), under Sagebrush what its seaborn records
import sys
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import seaborn as sns

SB = sys.implementation.name != "cpython"
rng = np.random.default_rng(11)
sets = {"one": [rng.normal(10, 3, 40)], "two": [rng.normal(0, 1, 30), np.concatenate([rng.normal(5, 2, 25), [20.0, -9.0]])],
        "small": [np.array([1.0, 2, 2, 3, 9])]}


def r(v):
    return np.round(np.asarray(v, dtype=float), 9).tolist()


for name, groups in sets.items():
    data = groups[0].tolist() if len(groups) == 1 else {"g%d" % i: g for i, g in enumerate(groups)}
    if len(groups) > 1:
        try:
            import pandas as pd
            data = pd.DataFrame({k: pd.Series(v) for k, v in data.items()})
        except ImportError:
            pass
    # box
    if SB:
        fig, ax = plt.subplots()
        sns.boxplot(data=data, ax=ax)
        stats = [L for L in ax._sns_layers if L["kind"] == "box"]
    else:
        from matplotlib.cbook import boxplot_stats
        stats = []
        for g in groups:
            b = boxplot_stats(g, whis=1.5)[0]
            stats.append({"q1": b["q1"], "med": b["med"], "q3": b["q3"], "whislo": b["whislo"], "whishi": b["whishi"],
                          "fliers": sorted(b["fliers"])})
    for i, st in enumerate(stats):
        print(name, "box", i, r([st["q1"], st["med"], st["q3"], st["whislo"], st["whishi"]]), r(st["fliers"]))
    # violin
    if SB:
        fig, ax = plt.subplots()
        sns.violinplot(data=data, ax=ax)
        curves = [(L["support"], L["half"]) for L in ax._sns_layers if L["kind"] == "violin"]
    else:
        from seaborn._statistics import KDE
        dens = []
        for g in groups:
            k = KDE(cut=2, gridsize=100)
            d, s = k(g)
            dens.append((s, d))
        # (wide-form data: seaborn scales each column's violin on its own, its widest density at half the width)
        curves = [(s, d / d.max() * 0.4) for s, d in dens]
    for i, (s, h) in enumerate(curves):
        s, h = np.asarray(s), np.asarray(h)
        print(name, "violin", i, len(s), r(s[[0, 1, 50, -1]]), r(h[[0, 1, 50, -1]]), round(float(h.max()), 9))
    plt.close("all")
    # strip and swarm: the values, the jitter's bound, and no overlap in the swarm
    fig, ax = plt.subplots()
    np.random.seed(0)
    sns.stripplot(data=data, ax=ax)
    fig2, ax2 = plt.subplots()
    sns.swarmplot(data=data, ax=ax2)
    if SB:
        for L in ax._sns_layers:
            print(name, "strip", L["pos"], len(L["values"]), max(abs(o) for o in L["offsets"]) <= 0.1)
        for L in ax2._sns_layers:
            print(name, "swarm", L["pos"], len(L["values"]), max(abs(o) for o in L["offsets"]) < 0.5)
    else:
        for i, g in enumerate(groups):
            off = ax.collections[i].get_offsets()
            print(name, "strip", i, len(g), bool(np.all(np.abs(np.asarray(off)[:, 0] - i) <= 0.1 + 1e-12)))
        for i, g in enumerate(groups):
            off = np.asarray(ax2.collections[i].get_offsets())
            print(name, "swarm", i, len(g), bool(np.all(np.abs(off[:, 0] - i) < 0.5)))
    plt.close("all")

# lineplot: a sequence against its index, and x/y columns
fig, ax = plt.subplots()
sns.lineplot([0.5, 0.6, 0.72, 0.81, 0.9], ax=ax)
if SB:
    L = ax._sns_layers[0]; print("lineplot", r(L["x"]), r(L["y"]))
else:
    print("lineplot", r(ax.lines[0].get_xdata()), r(ax.lines[0].get_ydata()))
# jointplot: the scatter's points and each margin's histogram
xs, ys = rng.normal(0, 1, 50), rng.normal(3, 2, 50)
g = sns.jointplot(data={"ants": xs, "beetles": ys}, x="ants", y="beetles")
if SB:
    J = g.ax_joint._sns_layers[0]; MX = g.ax_marg_x._sns_layers[0]; MY = g.ax_marg_y._sns_layers[0]
    print("joint", len(J["x"]), r(J["x"][:3]), r(J["y"][:3]))
    print("margx", r(MX["x"]), r(MX["h"]))
    print("margy", r(MY["x"]), r(MY["h"]))
    print("labels", g.ax_joint._sns_labels)
else:
    off = np.asarray(g.ax_joint.collections[0].get_offsets())
    print("joint", len(off), r(off[:3, 0]), r(off[:3, 1]))
    print("margx", r([p.get_x() for p in g.ax_marg_x.patches]), r([p.get_height() for p in g.ax_marg_x.patches]))
    print("margy", r([p.get_y() for p in g.ax_marg_y.patches]), r([p.get_width() for p in g.ax_marg_y.patches]))
    print("labels", [g.ax_joint.get_xlabel(), g.ax_joint.get_ylabel()])
# (a list of lists: one box per inner list, seaborn's wide form, ragged too; both orientations)
for data in ([[0, 1, 2, 3, 9], [0, 0, 1, 2, 2]], [[1.0, 2.0, 3.0], [4.0, 5.0]], [range(1, 4), range(6, 10)]):
    for orient in ("v", "h"):
        if SB:
            fig, ax = plt.subplots()
            sns.boxplot(data=data, orient=orient, ax=ax)
            stats = [L for L in ax._sns_layers if L["kind"] == "box"]
            plt.close(fig)
        else:
            from matplotlib.cbook import boxplot_stats
            stats = [dict(boxplot_stats(np.asarray(g, dtype=float), whis=1.5)[0]) for g in data]
        for i, st in enumerate(stats):
            print("lists", orient, "box", i, r([st["q1"], st["med"], st["q3"], st["whislo"], st["whishi"]]),
                  r(sorted(st["fliers"])))
# (a list holding 0-d arrays: seaborn's TypeError, as it takes len() of each)
try:
    sns.boxplot(data=[np.array(1), np.array(4), np.array(8)])
    print("0-d list -> drawn")
except TypeError as e:
    print("0-d list -> TypeError", e)
plt.close("all")
# (each wide-form vector 1-D; a bare 0-d array; a scalar dict entry draws no group)
for label, data in [("range+2-D", [range(1, 4), np.array([[6, 7, 8], [9, 10, 11]])]), ("bare 0-d", np.array(1)),
                    ("dict with 0-d", {"a": range(1, 4), "b": np.array(6)}), ("dict with a number", {"a": [1, 2, 3], "b": 5}),
                    ("dict with 2-D", {"a": [1, 2, 3], "b": np.array([[1, 2], [3, 4]])})]:
    fig, ax = plt.subplots()
    try:
        sns.boxplot(data=data, ax=ax)
        if SB:
            n = len([L for L in ax._sns_layers if L["kind"] == "box"])
        else:
            n = len([t for t in ax.get_xticklabels() if t.get_text()])
        print(label, "->", n, "boxes")
    except (TypeError, ValueError) as e:
        print(label, "->", type(e).__name__)
    plt.close(fig)
