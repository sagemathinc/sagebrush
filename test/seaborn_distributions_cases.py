# seaborn's distribution plots against seaborn 0.13.2: the bars' left edges, widths and heights and the KDE
# lines' points, read from the Axes' artists under CPython and from what Sagebrush's seaborn records
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import seaborn as sns


def layers(ax):
    if hasattr(ax, "_sns_layers"):
        return ax._sns_layers
    out = []
    if ax.patches:
        out.append({"kind": "bars", "x": [p.get_x() for p in ax.patches], "w": [p.get_width() for p in ax.patches],
                    "h": [p.get_height() for p in ax.patches]})
    for ln in ax.lines:
        out.append({"kind": "line", "x": list(ln.get_xdata()), "y": list(ln.get_ydata())})
    return out


def show(label, ax):
    for L in layers(ax):
        if L["kind"] == "bars":
            print(label, "bars", len(L["h"]), np.round(L["x"], 9).tolist(), np.round(L["w"], 9).tolist(),
                  np.round(np.asarray(L["h"], dtype=float), 9).tolist())
        else:
            x, y = np.asarray(L["x"]), np.asarray(L["y"])
            print(label, "line", len(x), np.round(x[[0, 1, len(x) // 2, -1]], 9).tolist(),
                  np.round(y[[0, 1, len(y) // 2, -1]], 9).tolist(), round(float(y.max()), 9))
    xl, yl = ax._sns_labels if hasattr(ax, "_sns_labels") else (ax.get_xlabel(), ax.get_ylabel())
    print(label, "labels", repr(xl), repr(yl))


rng = np.random.default_rng(7)
data = {"normal200": rng.normal(5, 2, 200), "small": np.array([1.0, 2, 2, 3, 3, 3, 4, 7.5]),
        "counts": rng.integers(0, 12, 60).astype(float), "skew": rng.exponential(3, 150)}
for name, d in data.items():
    for kw in ({}, {"kde": True}, {"kde": True, "stat": "density", "linewidth": 0, "color": "skyblue"},
               {"stat": "probability"}, {"stat": "percent", "bins": 8}, {"binwidth": 1.5}, {"discrete": True}):
        fig, ax = plt.subplots()
        sns.histplot(d, ax=ax, **kw)
        show("%s histplot %s" % (name, sorted(kw.items())), ax)
        plt.close(fig)
    fig, ax = plt.subplots()
    sns.kdeplot(d, ax=ax)
    show("%s kdeplot" % name, ax)
    plt.close(fig)
    g = sns.displot(d)
    show("%s displot" % name, g.ax)
    g = sns.displot(data=list(d), kde=True)
    show("%s displot kde list" % name, g.ax)
    plt.close("all")
sns.set(style="whitegrid")
sns.set_theme(style="ticks")
try:
    sns.set(style="nope")
except ValueError as e:
    print("ValueError", str(e)[:20])
# the default bins are NumPy 2's "auto", FD floored at half the sqrt rule's width (TESTS review of a78435f9): small
# integer, skewed, constant, one-value and two-value data, and a binrange without bins
rng = np.random.default_rng(23)
for name, d in (("ints", np.array([1.0, 2, 2, 3, 3, 3, 10])), ("neg", -rng.exponential(2, 40)),
                ("const", np.full(10, 4.0)), ("one", np.array([2.5])), ("two", np.array([1.0, 2.0])),
                ("n50", rng.normal(size=50))):
    for kw in ({}, {"kde": True}, {"stat": "density"}, {"binrange": (-1, 4)}):
        if kw.get("kde") and name in ("const", "one"):
            continue
        fig, ax = plt.subplots()
        sns.histplot(d, ax=ax, **kw)
        show("%s auto %s" % (name, sorted(kw.items())), ax)
        plt.close(fig)
