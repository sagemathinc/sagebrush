"""Geometry cases for Sagebrush's seaborn against seaborn 0.13.2, for scatterplot, barplot and heatmap (the other
plots are test/seaborn_*_cases.py's): what each plot draws (points, bars, cells, lines, their colors and sizes, the
axes' limits, ticks and labels), never pixels.  The data are made up here.
test/seaborn_oracle_gen.py runs CASES under CPython with seaborn (ORACLE_PRELUDE reads matplotlib's artists)
into test/seaborn-oracle.json; test/seaborn-geometry.test.ts runs them on Sagebrush (OURS_PRELUDE reads the
primitives each Axes draws) and compares.  Each case's code leaves its result in `out`."""

DATA = r'''
TIPS = pd.DataFrame({
    "day": ["Thu", "Fri", "Sat", "Sun", "Thu", "Fri", "Sat", "Sun", "Sat", "Sun", "Thu", "Sat"],
    "sex": ["M", "F", "M", "F", "F", "M", "M", "F", "F", "M", "M", "F"],
    "bill": [10.5, 22.25, 15.0, 30.75, 12.0, 8.5, 25.0, 19.5, 17.25, 28.0, 14.5, 21.0],
    "tip": [1.5, 3.0, 2.25, 5.0, 2.0, 1.0, 4.5, 3.5, 2.75, 4.0, 2.5, 3.25],
    "size": [2, 3, 2, 4, 2, 1, 4, 3, 2, 4, 2, 3],
})
LINE = pd.DataFrame({"x": [1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3], "y": [0.3, 1.7, 2.2, 5.0, 4.1, 3.3, 2.0, 1.1, 7.0, 6.1, 6.9]})
'''

ORACLE_PRELUDE = r'''
import numpy as np, pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import seaborn as sns
plt.close("all")
matplotlib.rcdefaults()

def rgba(cs):
    return [[float(v) for v in c] for c in np.asarray(cs, dtype=float).reshape(-1, 4)]
def coll(c):
    return {"offsets": np.asarray(c.get_offsets(), dtype=float).tolist(), "face": rgba(c.get_facecolors()),
            "edge": rgba(c.get_edgecolors()), "sizes": [float(s) for s in c.get_sizes()],
            "lw": [float(w) for w in c.get_linewidths()]}
def rect(p):
    return [float(p.get_x()), float(p.get_y()), float(p.get_width()), float(p.get_height())]
def lines(ax):
    return [{"x": np.asarray(l.get_xdata(), dtype=float).tolist(), "y": np.asarray(l.get_ydata(), dtype=float).tolist(),
             "color": [float(v) for v in matplotlib.colors.to_rgba(l.get_color())], "lw": float(l.get_linewidth())}
            for l in ax.lines]
def frame(ax):
    return {"xlim": [float(v) for v in ax.get_xlim()], "ylim": [float(v) for v in ax.get_ylim()],
            "xlabel": ax.get_xlabel(), "ylabel": ax.get_ylabel(),
            "xticks": [float(v) for v in ax.get_xticks()], "yticks": [float(v) for v in ax.get_yticks()],
            "xticklabels": [t.get_text() for t in ax.get_xticklabels()],
            "yticklabels": [t.get_text() for t in ax.get_yticklabels()]}
def legend(ax):
    lg = ax.get_legend()
    if lg is None:
        return None
    return {"title": lg.get_title().get_text(), "texts": [t.get_text() for t in lg.get_texts()]}
def scat(ax):
    return {"coll": [coll(c) for c in ax.collections], "frame": frame(ax), "legend": legend(ax)}
def legface(ax):
    # (each legend marker's face color, its alpha the marker's own if it has one, as drawn)
    out = []
    for h in ax.get_legend().legend_handles:
        c = [float(v) for v in matplotlib.colors.to_rgba(h.get_markerfacecolor())]
        if h.get_alpha() is not None:
            c[3] = float(h.get_alpha())
        out.append(c)
    return out
def linegeom(ax):
    return {"lines": [{"x": np.asarray(l.get_xdata(), dtype=float).tolist(), "y": np.asarray(l.get_ydata(), dtype=float).tolist(),
                       "color": [float(v) for v in matplotlib.colors.to_rgba(l.get_color())], "lw": float(l.get_linewidth()),
                       "marker": str(l.get_marker()), "ms": float(l.get_markersize()), "label": "" if l.get_label().startswith("_") else l.get_label()} for l in ax.lines],
            "frame": frame(ax), "legend": legend(ax)}
def histgeom(ax):
    return {"rects": [rect(p) for p in ax.patches], "face": [[float(v) for v in p.get_facecolor()] for p in ax.patches],
            "edge": [[float(v) for v in p.get_edgecolor()] for p in ax.patches], "frame": frame(ax)}
def stripgeom(ax):
    return {"coll": [{"y": np.asarray(c.get_offsets(), dtype=float)[:, 1].tolist(),
                      "x": np.asarray(c.get_offsets(), dtype=float)[:, 0].tolist(),
                      "face": rgba(c.get_facecolors()), "sizes": [float(v) for v in c.get_sizes()]} for c in ax.collections],
            "frame": frame(ax)}
def heat(ax):
    q = ax.collections[0]
    arr = np.ma.asarray(q.get_array()).ravel()
    keep = ~np.ma.getmaskarray(arr)
    face = rgba(q.cmap(q.norm(arr)))
    # (each drawn cell's rectangle, row by row: a masked cell isn't drawn, so it isn't listed)
    co = np.asarray(q.get_coordinates(), dtype=float)
    nr, nc = co.shape[0] - 1, co.shape[1] - 1
    cells = [[float(co[i, j, 0]), float(co[i, j, 1]), float(co[i + 1, j + 1, 0] - co[i, j, 0]),
              float(co[i + 1, j + 1, 1] - co[i, j, 1])] for i in range(nr) for j in range(nc)]
    return {"values": [float(v) for v, k in zip(arr.filled(np.nan), keep) if k], "clim": [float(v) for v in q.get_clim()],
            "cells": [c for c, k in zip(cells, keep) if k],
            "face": [f for f, k in zip(face, keep) if k], "frame": frame(ax), "naxes": len(ax.figure.axes),
            "texts": [[t.get_text(), float(t.get_position()[0]), float(t.get_position()[1]),
                       [float(v) for v in matplotlib.colors.to_rgba(t.get_color())]] for t in ax.texts],
            "edge": rgba(q.get_edgecolors()) if float(np.max(q.get_linewidths())) > 0 else []}
def band(ax):
    out = []
    for c in ax.collections:
        v = np.asarray(c.get_paths()[0].vertices, dtype=float)
        d = {}
        for x, y in v.tolist():
            d.setdefault(x, []).append(y)
        out.append(sorted([x, min(ys), max(ys)] for x, ys in d.items()))
    return {"band": out, "line": [[float(v) for v in l.get_ydata()] for l in ax.lines]}
def bars(ax):
    ps = [p for p in ax.patches if rect(p) != [0.0, 0.0, 0.0, 0.0]]  # (not the legend's empty handles)
    return {"rects": [rect(p) for p in ps], "face": [[float(v) for v in p.get_facecolor()] for p in ps],
            "lines": lines(ax), "frame": frame(ax), "legend": legend(ax)}
def pair(g):
    cells = []
    for row in g.axes:
        r = []
        for a in row:
            if a is None:
                r.append(None)
                continue
            r.append({"coll": [{k: v for k, v in coll(c).items() if k in ("offsets", "face", "sizes")} for c in a.collections
                               if type(c).__name__ == "PathCollection" and len(c.get_offsets())],
                      "lim": [float(v) for v in a.get_xlim() + a.get_ylim()],
                      # (whether the cell shows x and y tick labels: their values follow the layout, seaborn's tight one)
                      # (an axis hidden whole, as a corner plot's diagonal y axes, shows neither)
                      "ticklabels": [a.xaxis.get_visible() and any(t.get_visible() and t.get_text() for t in a.get_xticklabels()),
                                     a.yaxis.get_visible() and any(t.get_visible() and t.get_text() for t in a.get_yticklabels())],
                      # (whether each axis has tick positions, shown or not: a corner plot's hidden diagonal y axis keeps them)
                      "positions": [len(a.get_xticks()) > 0, len(a.get_yticks()) > 0],
                      "xlabel": a.get_xlabel() if a.xaxis.get_visible() and a.xaxis.label.get_visible() else "",
                      "ylabel": a.get_ylabel() if a.yaxis.get_visible() and a.yaxis.label.get_visible() else ""})
        cells.append(r)
    diag = []
    for a in (g.diag_axes if g.diag_axes is not None else []):
        ps = [p for p in a.patches if rect(p) != [0.0, 0.0, 0.0, 0.0]]
        # (each density whole: its 200 x and y values, the curve along the fill's top edge)
        fills = [c for c in a.collections if type(c).__name__ == "FillBetweenPolyCollection"]
        diag.append({"rects": [rect(p) for p in ps], "axis": bool(a.axison),
                     "lim": [float(v) for v in a.get_xlim() + a.get_ylim()],
                     "curves": [np.asarray(c.get_paths()[0].vertices, dtype=float)[202:402][::-1].T.tolist() for c in fills],
                     # (each density's fill as drawn: its face's alpha)
                     "fills": [float(c.get_facecolor()[0][3]) for c in fills]})
    leg = getattr(g, "_legend", None)
    return {"shape": list(g.axes.shape), "cells": cells, "diag": diag,
            "legend": [t.get_text() for t in leg.get_texts()] if leg else None,
            "legend_title": leg.get_title().get_text() if leg else None}
def wide(ax):
    # (a wide-form lineplot: its lines, each with its dash pattern (None for a solid line), as unscaled)
    g = linegeom(ax)
    for d, l in zip(g["lines"], ax.lines):
        pat = l._unscaled_dash_pattern[1]
        d["dashes"] = None if pat is None or l.get_linestyle() == "-" else [float(v) for v in pat]
    return g
'''

OURS_PRELUDE = r'''
import json, math
import numpy as np, pandas as pd
import matplotlib
import matplotlib.pyplot as plt
import seaborn as sns
plt.close("all")
matplotlib.rcdefaults()
PT = 100 / 72
def _rgba(c):
    # (a color as drawn: a CSS "rgba(r, g, b, a)" one too, a point's color with its own alpha)
    if isinstance(c, str) and c.startswith("rgba("):
        r, g, b, a = (float(v) for v in c[5:-1].split(","))
        return [r / 255, g / 255, b / 255, a]
    return [float(v) for v in matplotlib.colors.to_rgba(c)]
def _kind(ax, k):
    return [p for p in ax._prims if type(p).__name__ == k]
def coll(p):
    o = p.options
    cols = o.get("colors") or [o.get("color")]
    sizes = [(2 * r / PT) ** 2 for r in o["sizes"]] if o.get("sizes") else [(2 * o.get("size", 3.5) / PT) ** 2]
    ew = o.get("linewidth")  # (the markers' edge width in points, as scatter's linewidths)
    # (alpha= replaces each color's alpha, the edges' too, as matplotlib's collection; a marker of lines with no edge
    # color given is drawn in its face colors, matplotlib's edgecolors "face")
    a = o.get("alpha")
    with_alpha = lambda c: _rgba(c)[:3] + [float(a)] if a is not None else _rgba(c)
    face = [with_alpha(c) for c in cols]
    from matplotlib.pyplot import _unfilled
    edge = [with_alpha(o["edgecolor"])] if o.get("edgecolor") else face if _unfilled(o.get("marker", "o")) else []
    return {"offsets": [[x, y] for x, y in zip(p.xs, p.ys)], "face": face, "edge": edge, "sizes": sizes,
            "lw": [ew] if ew is not None else []}
def frame(ax):
    return {"xlim": [float(v) for v in ax.get_xlim()], "ylim": [float(v) for v in ax.get_ylim()],
            "xlabel": ax.get_xlabel(), "ylabel": ax.get_ylabel(),
            "xticks": [float(v) for v in ax.get_xticks()], "yticks": [float(v) for v in ax.get_yticks()],
            "xticklabels": [t.get_text() for t in ax.get_xticklabels()],
            "yticklabels": [t.get_text() for t in ax.get_yticklabels()]}
def legend(ax):
    lg = ax.get_legend()
    if lg is None:
        return None
    return {"title": lg.get_title().get_text(), "texts": [t.get_text() for t in lg.get_texts()]}
def _line(p):
    o = p.options
    return {"x": list(p.xs), "y": list(p.ys), "color": _rgba(o.get("color")), "lw": o.get("thickness", 1.5 * PT) / PT,
            "marker": str(o.get("marker", "None")), "ms": 2 * o.get("markersize", 3) / PT if o.get("marker") else 6.0,
            "label": "" if str(o.get("label_given") or "").startswith("_") else o.get("label_given") or o.get("label") or ""}
def linegeom(ax):
    return {"lines": [_line(p) for p in _kind(ax, "Line")], "frame": frame(ax), "legend": legend(ax)}
def histgeom(ax):
    rs = [r for p in _kind(ax, "Rects") for r in p.rects]
    cols = [c for p in _kind(ax, "Rects") for c in (p.options.get("colors") or [p.options.get("color")] * len(p.rects))]
    edges = [c for p in _kind(ax, "Rects") for c in [p.options.get("edgecolor")] * len(p.rects)]
    alphas = [p.options.get("alpha") for p in _kind(ax, "Rects") for _ in p.rects]
    face = [_rgba(c)[:3] + [1.0 if a is None else float(a)] for c, a in zip(cols, alphas)]
    return {"rects": [list(r) for r in rs], "face": face, "edge": [_rgba(c) if c else [0, 0, 0, 0] for c in edges],
            "frame": frame(ax)}
def stripgeom(ax):
    out = []
    for p in _kind(ax, "Points"):
        c = coll(p)
        out.append({"y": [v[1] for v in c["offsets"]], "x": [v[0] for v in c["offsets"]], "face": c["face"], "sizes": c["sizes"]})
    return {"coll": out, "frame": frame(ax)}
def heat(ax):
    r = _kind(ax, "Rects")[0]
    cells = sorted(zip(r.rects, r.options["colors"]), key=lambda t: (t[0][1], t[0][0]))
    vals = None
    texts = [[t.string, t.x, t.y, _rgba(t.options.get("color"))] for t in _kind(ax, "Text")]
    return {"cells": [list(r) for r, _ in cells], "face": [_rgba(c) for _, c in cells], "frame": frame(ax),
            "naxes": len(ax.figure.axes), "texts": texts, "edge": [_rgba(r.options["edgecolor"])] if r.options.get("edgecolor") else []}
def bars(ax):
    h = histgeom(ax)
    return {"rects": h["rects"], "face": h["face"], "lines": [{k: l[k] for k in ("x", "y", "color", "lw")} for l in linegeom(ax)["lines"]],
            "frame": frame(ax), "legend": legend(ax)}
def band(ax):
    out = []
    for p in _kind(ax, "Polygon"):
        d = {}
        for x, y in zip(p.xs, p.ys):
            d.setdefault(float(x), []).append(float(y))
        out.append(sorted([x, min(ys), max(ys)] for x, ys in d.items()))
    return {"band": out, "line": [[float(v) for v in p.ys] for p in _kind(ax, "Line")]}
def pair(g):
    cells = []
    for row in g.axes:
        r = []
        for a in row:
            if a is None:
                r.append(None)
                continue
            r.append({"coll": [{k: v for k, v in coll(p).items() if k in ("offsets", "face", "sizes")} for p in _kind(a, "Points") if p.xs],
                      "lim": [float(v) for v in tuple(a.get_xlim()) + tuple(a.get_ylim())],
                      "ticklabels": [any(t.get_text() for t in a.get_xticklabels()),
                                     any(t.get_text() for t in a.get_yticklabels())],
                      "positions": [len(a.get_xticks()) > 0, len(a.get_yticks()) > 0],
                      "xlabel": a.get_xlabel(), "ylabel": a.get_ylabel()})
        cells.append(r)
    diag = []
    for a in g.diag_axes:
        rs = [list(r) for p in _kind(a, "Rects") for r in p.rects]
        diag.append({"rects": rs, "axis": a._opts.get("axes", True) is not False,
                     "lim": [float(v) for v in tuple(a.get_xlim()) + tuple(a.get_ylim())],
                     # (each density as its fill's top edge, as the oracle reads seaborn's: a line drawn there after is no density)
                     "curves": [_fill_curve(p) for p in _kind(a, "Polygon")],
                     "fills": [float(p.options["alpha"]) if p.options.get("alpha") is not None else _rgba(p.options.get("color"))[3]
                               for p in _kind(a, "Polygon")]})
    leg = g._legend
    return {"shape": list(g.axes.shape), "cells": cells, "diag": diag,
            "legend": [t.get_text() for t in leg.get_texts()] if leg is not None else None,
            "legend_title": leg.get_title().get_text() if leg is not None else None}
def _fill_curve(p):
    # (a density drawn as its fill alone, as kdeplot's with fill=True: the curve is the polygon's half off the zero line,
    #  in increasing x)
    n = len(p.xs) // 2
    halves = [(p.xs[:n], p.ys[:n]), (p.xs[n:], p.ys[n:])]
    xs, ys = max(halves, key=lambda h: sum(abs(v) for v in h[1]))
    pts = sorted(zip(xs, ys))
    return [[float(x) for x, _ in pts], [float(y) for _, y in pts]]
def scat(ax):
    return {"coll": [coll(p) for p in _kind(ax, "Points")], "frame": frame(ax), "legend": legend(ax)}
def legface(ax):
    return [_rgba(h._prim.options["color"]) for h in ax.get_legend().legend_handles]
def wide(ax):
    g = linegeom(ax)
    for d, p in zip(g["lines"], _kind(ax, "Line")):
        ls = p.options.get("linestyle", "-")
        d["dashes"] = [float(v) for v in ls[1]] if isinstance(ls, tuple) else None
    return g
'''

CASES = [
    ('scatter-xy', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip")
out = scat(ax)
'''),
    ('scatter-hue-cat', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="day")
out = scat(ax)
'''),
    ('scatter-vectors-s-color', r'''
ax = sns.scatterplot(x=[1.0, 2.0, 3.0, 4.0], y=[4.0, 1.0, 3.0, 2.0], s=80, color="red")
out = scat(ax)
'''),
    ('scatter-hue-num', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="size")
out = scat(ax)
'''),
    ('scatter-palette-nan', r'''
d = TIPS.copy(); d.loc[3, "tip"] = np.nan
ax = sns.scatterplot(data=d, x="bill", y="tip", hue="sex", palette="muted")
out = scat(ax)
'''),
    ('scatter-hue-order-subset', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="day", hue_order=["Sun", "Thu"])
out = scat(ax)
'''),
    ('scatter-hue-order-subset-alpha', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="day", hue_order=["Sun", "Thu", "Mon"], alpha=0.5, legend=False)
out = scat(ax)
'''),
    ('scatter-x-marker-alpha', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", marker="x", alpha=0.5, color="green")
out = scat(ax)
'''),
    ('scatter-plus-marker-hue', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="sex", marker="+")
out = scat(ax)
'''),
    ('scatter-hue-set2', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="day", palette="Set2")
out = scat(ax)
'''),
    ('scatter-num-brief-viridis', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="tip", palette="viridis")
out = scat(ax)
'''),
    ('scatter-num-full', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="bill", legend="full")
out = scat(ax)
'''),
    ('scatter-num-brief-int', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="size", legend="brief")
out = scat(ax)
'''),
    ('scatter-num-brief-negative-norm', r'''
d = pd.DataFrame({"x": np.arange(9.0), "y": np.arange(9.0) ** 2, "v": [-3, -2, -1, 0, 1, 2, 3, 4, 5]})
ax = sns.scatterplot(data=d, x="x", y="y", hue="v", hue_norm=(-5, 5))
out = scat(ax)
'''),
    ('palettes', r'''
out = {}
for a in [("Set2", 3), ("Set2",), ("Paired", 2), ("Set3", 14), ("tab20c", 4), ("Set2_r", 3), ("viridis", 5),
          ("Blues_r",), ("viridis_d", 4), ("Set2_d", 3), ("rocket", 3), ("rocket_r", 5), ("icefire", 4),
          ("icefire_r",), ("hls",), ("hls", 4), ("hls", 3, 0.5), ("ch:s=.25,rot=-.25", 3), ("ch:.25,-.25_r", 4),
          ("ch:",), ("blend:red,blue", 3), ("blend:#7AB,#EDA,0.2", 6), ("deep6",), ("colorblind6", 8),
          ("nope",), ("jet",), ("foo_d",)]:
    try:
        out[repr(a)] = [[float(v) for v in c] for c in sns.color_palette(*a)]
    except ValueError as e:
        out[repr(a)] = "ValueError: %s" % e
'''),
    ('bar-hue-order-subset', r'''
ax = sns.barplot(data=TIPS, x="sex", y="tip", hue="day", hue_order=["Sun", "Thu"], errorbar=None)
out = bars(ax)
'''),
    ('bar-hue-palette-set2', r'''
ax = sns.barplot(data=TIPS, x="day", y="tip", hue="sex", palette="Set2", order=["Sun", "Fri"], errorbar=None)
out = bars(ax)
'''),
    ('bar-mean-ci-seed', r'''
ax = sns.barplot(data=TIPS, x="day", y="tip", seed=0)
out = bars(ax)
'''),
    ('bar-sd', r'''
ax = sns.barplot(data=TIPS, x="day", y="bill", errorbar="sd")
out = bars(ax)
'''),
    ('bar-none-order', r'''
ax = sns.barplot(data=TIPS, x="day", y="tip", errorbar=None, order=["Sun", "Sat", "Fri", "Thu"])
out = bars(ax)
'''),
    ('bar-horizontal', r'''
ax = sns.barplot(data=TIPS, y="day", x="tip", errorbar=None)
out = bars(ax)
'''),
    ('bar-hue', r'''
ax = sns.barplot(data=TIPS, x="day", y="tip", hue="sex", errorbar=None)
out = bars(ax)
'''),
    ('bar-wide', r'''
ax = sns.barplot(data=TIPS[["bill", "tip"]], errorbar=None)
out = bars(ax)
'''),
    ('bar-capsize-seed', r'''
ax = sns.barplot(data=TIPS, x="sex", y="tip", seed=7, n_boot=200, capsize=0.2)
out = bars(ax)
'''),
    ('bar-numeric-x', r'''
ax = sns.barplot(data=TIPS, x="size", y="tip", errorbar=None)
out = bars(ax)
'''),
    ('heat-basic-viridis', r'''
ax = sns.heatmap(np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 6.5], [0.5, -1.0, 2.0]]), cmap="viridis")
out = heat(ax)
'''),
    ('heat-frame-annot', r'''
df = pd.DataFrame([[1, 20, 3], [4, 5, 60]], index=["r1", "r2"], columns=["a", "b", "c"])
ax = sns.heatmap(df, annot=True, fmt="d", cmap="viridis", cbar=False, linewidths=0.5)
out = heat(ax)
'''),
    ('heat-center-vmin', r'''
ax = sns.heatmap(np.array([[-2.0, 0.5], [1.0, 3.0]]), center=0, vmin=-3, vmax=3, annot=True, cmap="coolwarm")
out = heat(ax)
'''),
    ('heat-pivot-fmt', r'''
m = pd.DataFrame({"Fri": [2.0, 3.0], "Sat": [3.375, 3.0], "Sun": [4.0, 4.25]}, index=["F", "M"])
ax = sns.heatmap(m, annot=True, fmt=".1f", cmap="Blues")
out = heat(ax)
'''),
    ('heat-robust-mask', r'''
v = np.arange(30, dtype=float).reshape(5, 6); v[2, 3] = 500.0
mk = np.zeros((5, 6), dtype=bool); mk[0, 0] = True
ax = sns.heatmap(v, robust=True, mask=mk, cmap="magma", annot=True)
out = heat(ax)
'''),
    ('heat-many-rows-auto', r'''
ax = sns.heatmap(np.arange(120, dtype=float).reshape(40, 3), cmap="viridis")
out = heat(ax)
'''),
    ('heat-default-rocket', r'''
ax = sns.heatmap(np.array([[1.0, 2.0], [3.0, 4.0]]))
out = heat(ax)
'''),
    ('palettes-husl-light-dark', r'''
out = {}
for a in [("husl", 2), ("husl",), ("husl", 3, 0.5), ("husl", 12), ("husl_d", 3), ("light:b", 3), ("light:#5A9_r", 4),
          ("dark:salmon",), ("dark:red_r", 3), ("light:seagreen", 2)]:
    out[repr(a)] = [[float(v) for v in c] for c in sns.color_palette(*a)]
'''),
    ('theme-husl-line', r'''
sns.set_theme(style="whitegrid", palette="husl")
ax = sns.lineplot(x=[0, 1], y=[0, 1])
out = {"color": linegeom(ax)["lines"][0]["color"],
       "cycle": [matplotlib.colors.to_hex(c) for c in plt.rcParams["axes.prop_cycle"].by_key()["color"]]}
'''),
    ('scatter-hue-many-husl', r'''
ax = sns.scatterplot(x=list(range(12)), y=list(range(12)), hue=list("abcdefghijkl"))
out = scat(ax)
'''),
    ('scatter-num-light', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="size", palette="light:#5A9")
out = scat(ax)
'''),
    ('bar-std', r'''
ax = sns.barplot(x=["a", "a", "b", "b", "b"], y=[2, 4, 1, 4, 10], estimator="std", errorbar=None)
out = bars(ax)
'''),
    ('bar-count', r'''
ax = sns.barplot(x=["a", "a", "b"], y=[2, 4, 1], estimator="count", errorbar=None)
out = bars(ax)
'''),
    ('bar-auto-dodge-one-level-each', r'''
ax = sns.barplot(x=["a", "b"], y=[2, 4], hue=["u", "v"], errorbar=None)
out = bars(ax)
'''),
    ('bar-hue-same-as-x', r'''
ax = sns.barplot(x=["a", "b"], y=[2, 4], hue=["a", "b"], errorbar=None)
out = bars(ax)
'''),
    ('bar-color-with-hue', r'''
ax = sns.barplot(x=["a", "a", "b"], y=[2, 4, 5], hue=["u", "v", "u"], color="red", errorbar=None)
out = bars(ax)
'''),
    ('bar-series-index', r'''
ax = sns.barplot(x=pd.Series(["a", "b"], index=[0, 1]), y=pd.Series([20, 10], index=[1, 0]), errorbar=None)
out = bars(ax)
'''),
    ('heat-center-flat', r'''
ax = sns.heatmap([[0, 0], [0, 0]], center=0, cbar=False)
out = heat(ax)
'''),
    ('heat-int-format', r'''
ax = sns.heatmap([[1, 2]], annot=True, fmt="03d")
out = heat(ax)
'''),
    ('heat-short-ticklabels', r'''
ax = sns.heatmap([[1, 2, 3]], xticklabels=["a", "b"])
out = heat(ax)
'''),
    ('scatter-categorical-x', r'''
ax = sns.scatterplot(x=["B", "A", "B"], y=[1, 2, 3])
out = scat(ax)
'''),
    ('scatter-size-list', r'''
ax = sns.scatterplot(x=[1, 2, 3], y=[1, 2, 3], s=[9, 16, 25])
out = scat(ax)
'''),
    ('scatter-color-list', r'''
ax = sns.scatterplot(x=[1, 2, 3], y=[1, 2, 3], c=["red", "green", "blue"])
out = scat(ax)
'''),
    ('scatter-rc-marker', r'''
matplotlib.rcParams["scatter.marker"] = "x"
ax = sns.scatterplot(x=[1, 2, 3], y=[1, 2, 3])
out = scat(ax)
'''),
    ('scatter-hue-order-repeated', r'''
ax = sns.scatterplot(x=[1, 2, 3], y=[1, 2, 3], hue=["a", "b", "c"], hue_order=["a", "c", "a"])
out = scat(ax)
'''),
    ('scatter-hue-order-empty', r'''
ax = sns.scatterplot(x=[1, 2, 3], y=[1, 2, 3], hue=["a", "b", "c"], hue_order=[])
out = scat(ax)
'''),
    ('scatter-num-hue-missing-x', r'''
ax = sns.scatterplot(x=[1, 2, np.nan], y=[4, 5, 6], hue=[0, 1, 10], palette="viridis")
out = scat(ax)
'''),
    ('scatter-cat-hue-missing-x', r'''
ax = sns.scatterplot(x=[np.nan, 2, 3], y=[4, 5, 6], hue=["a", "b", "c"])
out = scat(ax)
'''),
    ('scatter-num-hue-order', r'''
ax = sns.scatterplot(x=[1, 2, 3], y=[1, 2, 3], hue=[1, 10, 100], hue_order=[100, 10, 1])
out = scat(ax)
'''),
    ('scatter-lognorm', r'''
ax = sns.scatterplot(x=[1, 2, 3], y=[1, 2, 3], hue=[1, 10, 100], hue_norm=matplotlib.colors.LogNorm(1, 100),
                     palette="viridis")
out = scat(ax)
'''),
    ('scatter-series-index', r'''
ax = sns.scatterplot(x=pd.Series([1, 2], index=[0, 1]), y=pd.Series([20, 10], index=[1, 0]))
out = scat(ax)
'''),
    ('scatter-series-index-outer', r'''
ax = sns.scatterplot(x=pd.Series([1, 2], index=[0, 1]), y=pd.Series([20, 10, 5], index=[1, 0, 2]))
out = scat(ax)
'''),
    ('scatter-legend-alpha', r'''
ax = sns.scatterplot(x=range(8), y=range(8), hue=range(8), palette="viridis", marker="x", alpha=0.25, legend="brief")
out = scat(ax)
out["leg"] = {"face": legface(ax)}
'''),
    ('scatter-dict-rgba', r'''
ax = sns.scatterplot(x=[1, 2], y=[1, 2], hue=["a", "b"], palette={"a": (1, 0, 0, 0.5), "b": (0, 0, 1, 1)})
out = scat(ax)
out["leg"] = {"face": legface(ax)}
'''),
    ('scatter-label-later-legend', r'''
ax = sns.scatterplot(x=[1, 2], y=[1, 2], hue=["a", "b"], label="data", legend=False)
ax.legend()
out = legend(ax)
'''),
    ('pair-basic', r'''
g = sns.pairplot(TIPS[["bill", "tip", "size"]])
out = pair(g)
'''),
    ('pair-hue', r'''
g = sns.pairplot(TIPS[["bill", "tip", "sex"]], hue="sex")
out = pair(g)
'''),
    ('pair-vars-corner', r'''
g = sns.pairplot(TIPS, vars=["bill", "tip"], corner=True, diag_kind="hist", height=2)
out = pair(g)
'''),
    # (the hue colors one mapping for the whole grid: the first "A" has no y, so the y-x cell's first level is B)
    ('pair-hue-missing', r'''
P = pd.DataFrame({"x": [1.0, 2.0, 3.5, 4.0, 5.5, 6.0], "y": [np.nan, 2.5, 1.0, 4.5, 3.0, 5.0],
                  "z": [0.5, 1.5, 2.0, 3.5, 2.5, 4.0], "g": ["A", "B", "A", "B", "A", "B"]})
g = sns.pairplot(P, hue="g")
out = pair(g)
'''),
    ('pair-int-columns', r'''
g = sns.pairplot(pd.DataFrame(np.array([[1.0, 4.0], [2.0, 3.5], [3.0, 5.0], [4.5, 1.0], [5.0, 2.5]])))
out = pair(g)
'''),
    # (a column of only NaN is numeric, as seaborn's variable_type: kept, its cells empty, its histogram one empty bin)
    ('pair-all-nan', r'''
g = sns.pairplot(pd.DataFrame({"x": [1.0, 2.0, 3.0, 4.0], "y": [np.nan] * 4}))
out = pair(g)
'''),
    # (the densities' common_norm counts every row with a hue, the levels hue_order leaves out too: A's is 3/8 of it)
    ('pair-hue-order-part', r'''
H = pd.DataFrame({"x": [0, 1, 2, 8, 9, 10, 11, 12], "h": ["A"] * 3 + ["B"] * 5})
g = sns.pairplot(H, hue="h", hue_order=["A"])
out = pair(g)
'''),
    ('pair-diag-common-norm', r'''
H = pd.DataFrame({"x": [0, 1, 2, 8, 9, 10, 11, 12], "h": ["A"] * 3 + ["B"] * 5})
g = sns.pairplot(H, hue="h", diag_kws={"common_norm": False})
out = pair(g)
'''),
    ('pair-diag-bw-method', r'''
H = pd.DataFrame({"x": [0, 1, 2, 8, 9, 10, 11, 12], "h": ["A"] * 3 + ["B"] * 5})
g = sns.pairplot(H, hue="h", diag_kws={"bw_method": "silverman"})
out = pair(g)
'''),
    ('pair-diag-common-grid', r'''
H = pd.DataFrame({"x": [0, 1, 2, 8, 9, 10, 11, 12], "h": ["A"] * 3 + ["B"] * 5})
g = sns.pairplot(H, hue="h", diag_kws={"common_grid": True})
out = pair(g)
'''),
    # (a single variable named by an integer, as by a string)
    ('pair-x-vars-int', r'''
g = sns.pairplot(pd.DataFrame({0: [1.0, 3.0, 2.0, 4.0], 1: [5.0, 6.0, 8.0, 10.0]}), x_vars=0)
out = pair(g)
'''),
    # (a corner plot hides its diagonal cells' own y axes: no 0-to-1 scale, no second label)
    ('pair-corner-small', r'''
g = sns.pairplot(pd.DataFrame({"horizontal": [10, 20, 30, 40], "vertical": [100, 110, 120, 130]}), corner=True)
out = pair(g)
'''),
    ('pair-diag-legend-kw', r'''
g = sns.pairplot(pd.DataFrame({"x": [1.0, 2.0, 3.0], "y": [4.0, 5.0, 6.0]}), diag_kws={"legend": False})
out = pair(g)
'''),
    # (a row of one value: matplotlib's nonsingular widening, then the margins)
    ('pair-constant-row', r'''
g = sns.pairplot(pd.DataFrame({"x": [5.0] * 4, "y": [1.0, 2.0, 3.0, 4.0]}))
out = pair(g)
'''),
    ('pair-int-hue', r'''
g = sns.pairplot(pd.DataFrame({0: [1.0, 3.0, 2.0, 4.0], 1: [5.0, 6.0, 8.0, 10.0], 2: [1, 1, 2, 2]}), hue=2)
out = pair(g)
'''),
    ('pair-kde-no-hue', r'''
g = sns.pairplot(TIPS[["bill", "tip"]], diag_kind="kde")
out = pair(g)
'''),
    # (a constant column of a huge value, of a tiny one, and nearly constant: matplotlib's nonsingular, twice)
    ('pair-constant-extremes', r'''
out = [pair(sns.pairplot(pd.DataFrame({"x": [v] * 4}), diag_kind=None)) for v in (1.708e308, 1e-300, 0.0, -3.0)]
out.append(pair(sns.pairplot(pd.DataFrame({"x": [5, 5, 5, 5.000000000000001]}), diag_kind=None)))
'''),
    ('pair-corner-one', r'''
g = sns.pairplot(pd.DataFrame({"x": [10.0, 20.0, 30.0, 40.0]}), corner=True)
out = pair(g)
'''),
    # (a density skipped (a constant column), then a line drawn on its diagonal: the limits the line alone gives)
    ('pair-kde-skipped-overlay', r'''
g = sns.pairplot(pd.DataFrame({"x": [5.0] * 4}), diag_kind="kde")
g.diag_axes[0].plot([5, 6], [0, 20])
out = pair(g)
'''),
    ('pair-x-vars-only', r'''
g = sns.pairplot(TIPS[["bill", "tip", "size"]], x_vars="bill")
out = pair(g)
'''),
    ('pair-y-vars-only', r'''
g = sns.pairplot(TIPS[["bill", "tip", "size"]], y_vars="tip")
out = pair(g)
'''),
    ('pair-rect-overlap', r'''
g = sns.pairplot(TIPS, x_vars=["bill", "tip"], y_vars=["tip", "size"])
out = pair(g)
'''),
    ('pair-reordered', r'''
g = sns.pairplot(TIPS, x_vars=["bill", "tip"], y_vars=["tip", "bill"])
out = pair(g)
'''),
    ('pair-diag-none-one', r'''
g = sns.pairplot(TIPS[["bill"]], diag_kind=None)
out = pair(g)
'''),
    ('pair-diag-none', r'''
g = sns.pairplot(TIPS[["bill", "tip"]], diag_kind=None)
out = pair(g)
'''),
    ('line-wide-frame', r'''
# (#4102: one line per numeric column against the index, NaN rows left out per column, sorted along x; a color and a
# dash style per column; a legend of the columns, titled with their name; the index name the x label)
df = pd.DataFrame({"a": [1.0, np.nan, 3.0, 4.0], "s": ["p", "q", "r", "t"], "b": [4.0, 5.0, np.nan, 2.0],
                   "c": [0, 1, 2, 3], "d": [True, False, True, True]}, index=[10, 30, 20, 40])
df.index.name = "t"
df.columns.name = "k"
ax = sns.lineplot(data=df)
out = wide(ax)
'''),
    ('line-wide-one-column', r'''
ax = sns.lineplot(data=pd.DataFrame({"a": [3.0, 1.0, 2.0]}))
out = wide(ax)
'''),
    ('line-wide-series', r'''
s = pd.Series([3.0, np.nan, 1.0, 2.0], index=[5, 6, 8, 7], name="v")
s.index.name = "ix"
ax = sns.lineplot(data=s)
ax = sns.lineplot(data=pd.Series([1.0, 2.0]))
out = wide(ax)
'''),
    ('line-wide-vectors', r'''
fig, axs = plt.subplots(1, 4)
sns.lineplot(data=np.array([[1.0, 2.0], [3.0, np.nan], [5.0, 6.0]]), ax=axs[0])
sns.lineplot(data={"p": [1, 2, 3], "q": pd.Series([3.0, 2.0], index=[4, 2])}, ax=axs[1])
sns.lineplot(data=[[1, 2, 3], [4, 5]], ax=axs[2])
sns.lineplot(data=[3.0, 1.0, 2.0], ax=axs[3])
out = [wide(a) for a in axs]
'''),
    ('line-wide-empty-nan', r'''
fig, axs = plt.subplots(1, 3)
sns.lineplot(data=pd.DataFrame({"a": [np.nan, np.nan], "b": [1.0, 2.0]}), ax=axs[0])
sns.lineplot(data=pd.DataFrame({"a": [], "b": []}), ax=axs[1])
sns.lineplot(data=pd.DataFrame({"s": ["x", "y"]}), ax=axs[2])
out = [wide(a) for a in axs]
'''),
    ('line-wide-many', r'''
ax = sns.lineplot(data=pd.DataFrame({"c%02d" % i: [float(i), i + 1.0] for i in range(14)}))
out = wide(ax)
'''),
    ('line-wide-options', r'''
df = pd.DataFrame({"a": [3.0, 1.0, 2.0], "b": [1.0, 2.0, 3.0]}, index=[2, 0, 1])
fig, axs = plt.subplots(1, 7)
sns.lineplot(data=df, palette="deep", ax=axs[0])
sns.lineplot(data=df, palette={"a": "red", "b": "blue"}, dashes=False, ax=axs[1])
sns.lineplot(data=df, dashes=[(2, 2), ""], linewidth=3, ax=axs[2])
sns.lineplot(data=df, legend=False, color="red", ax=axs[3])
sns.lineplot(data=df, orient="y", ax=axs[4])
sns.lineplot(data=df, sort=False, ax=axs[5])
axs[6].plot([0, 1], [0, 1])
sns.lineplot(data=df, ax=axs[6])
out = [wide(a) for a in axs]
'''),
    ('line-wide-overlay-labels', r'''
# (review of #8521: the next line drawn takes the next color; labels already set are kept; an empty or private name
# isn't in the legend, the Axes' earlier labelled artists are)
df = pd.DataFrame({"a": [1, 2], "b": [3, 4]})
fig, axs = plt.subplots(1, 6)
sns.lineplot(data=df[["a"]], legend=False, ax=axs[0])
axs[0].plot([0, 1], [9, 10])
s = pd.Series([1.0, 2.0], name="value")
s.index.name = "time"
d2 = df.copy()
d2.index.name = "time"
for a, d in ((axs[1], s), (axs[2], d2)):
    a.set_xlabel("prior x")
    a.set_ylabel("prior y")
    sns.lineplot(data=d, ax=a)
axs[3].plot([0, 1], [5, 6], label="existing")
sns.lineplot(data=df, ax=axs[3])
sns.lineplot(data=pd.DataFrame({"_a": [1, 2], "b": [3, 4]}), ax=axs[4])
sns.lineplot(data=pd.DataFrame({"": [1, 2], "b": [3, 4]}), ax=axs[5])
out = [wide(a) for a in axs]
'''),
    ('line-wide-dashes-palette', r'''
import io
df = pd.DataFrame({"a": [1, 2], "b": [3, 4]})
fig, axs = plt.subplots(1, 6)
sns.lineplot(data=df[["a"]], dashes=False, linestyle=(0, (5, 1)), ax=axs[0])
sns.lineplot(data=df, dashes=[(2, 2)], ax=axs[1])
sns.lineplot(data=df, palette={"a": "none", "b": "blue"}, ax=axs[2])
sns.lineplot(data=df, palette=[(1, 0, 0, 0.5), "blue"], ax=axs[3])
sns.lineplot(data=df, palette=[], ax=axs[4])
sns.lineplot(data=df, palette=["red"], dashes=[], ax=axs[5])
out = [wide(a) for a in axs]
errors = []
for kw in ({"dashes": {"a": (2, 2)}}, {"dashes": {}}, {"dashes": [(3, -1), (2, 2)]}, {"dashes": [(0, 0), (2, 2)]}):
    try:
        # (a dash pattern is checked when drawn, at the latest)
        sns.lineplot(data=df, ax=plt.subplots()[1], **kw).figure.savefig(io.BytesIO(), format="svg")
        errors.append(None)
    except ValueError as e:
        errors.append(str(e).split(":")[0])
out.append(errors)
'''),
    ('line-wide-levels', r'''
# (numeric names sorted; a category column left out; names as pandas keys them: the last of a name, None left out)
fig, axs = plt.subplots(1, 6)
sns.lineplot(data=pd.DataFrame({20: [1, 2], 3: [3, 4], 8: [5, 6]}), ax=axs[0])
sns.lineplot(data=pd.DataFrame({"a": pd.Series([1, 3], dtype="category"), "b": [4, 5]}), ax=axs[1])
sns.lineplot(data=[pd.Series([1.0, 2.0], name=2), pd.Series([3.0, 4.0], name=1)], palette={1: "red", 2: "blue"}, ax=axs[2])
sns.lineplot(data=[pd.Series([1.0, 2.0], name="a"), pd.Series([3.0, 4.0], name="a")], ax=axs[3])
sns.lineplot(data=[pd.Series([1.0, 2.0]), pd.Series([3.0, 4.0])], ax=axs[4])
sns.lineplot(data={None: [1.0, 2.0], "b": [3.0, 4.0]}, ax=axs[5])
out = [wide(a) for a in axs]
'''),
    ('line-wide-ragged', r'''
# (vectors aligned on their indexes' union, sorted unless they share one; the index name they share the x label)
def ts(v, ix, nm, ixn):
    s = pd.Series(v, index=ix, name=nm)
    s.index.name = ixn
    return s
fig, axs = plt.subplots(1, 8)
sns.lineplot(data={"a": [], "b": [2, 3]}, ax=axs[0])
sns.lineplot(data=[[], [2, 3]], ax=axs[1])
sns.lineplot(data={"a": 4, "b": [2, 3, 4]}, ax=axs[2])
sns.lineplot(data={"a": None, "b": [2, 3, 4]}, ax=axs[3])
sns.lineplot(data={"a": pd.Series([10, 11, 12], index=[5, 1, 7]), "b": pd.Series([20, 21, 22], index=[1, 7, 5])}, sort=False, ax=axs[4])
sns.lineplot(data={"a": [1, 2, 3], "b": pd.Series([20, 21], index=[7, 5])}, sort=False, ax=axs[5])
sns.lineplot(data={"a": ts([1.0, 2.0], [0, 1], "a", "time"), "b": ts([3.0], [1], "b", "time")}, ax=axs[6])
sns.lineplot(data=[ts([1.0, 2.0], [0, 1], "a", "time"), ts([3.0, 4.0], [0, 1], "b", "other")], ax=axs[7])
out = [wide(a) for a in axs]
'''),
    ('line-wide-no-rows', r'''
# (no rows: the Axes untouched, a bad legend= not looked at; an all-NaN column: limits kept, its legend entry drawn)
d = pd.DataFrame({"a": [], "b": []})
d.index.name = "ix"
fig, axs = plt.subplots(1, 4)
sns.lineplot(data=d, ax=axs[0])
sns.lineplot(data=d, legend="bad", ax=axs[1])
sns.lineplot(data=pd.DataFrame({"a": [np.nan, np.nan]}), ax=axs[2])
sns.lineplot(data=pd.DataFrame({"s": ["x"]}), ax=axs[3])
axs[3].plot([0, 1], [9, 10])
out = [wide(a) for a in axs]
'''),
]
