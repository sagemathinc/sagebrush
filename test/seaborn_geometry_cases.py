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
    "time": ["Lunch", "Lunch", "Dinner", "Dinner", "Lunch", "Dinner", "Dinner", "Dinner", "Lunch", "Dinner", "Lunch",
             "Dinner"],
    "smoker": ["Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "No", "Yes"],
    "bill": [10.5, 22.25, 15.0, 30.75, 12.0, 8.5, 25.0, 19.5, 17.25, 28.0, 14.5, 21.0],
    "tip": [1.5, 3.0, 2.25, 5.0, 2.0, 1.0, 4.5, 3.5, 2.75, 4.0, 2.5, 3.25],
    "size": [2, 3, 2, 4, 2, 1, 4, 3, 2, 4, 2, 3],
})
LINE = pd.DataFrame({"x": [1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3], "y": [0.3, 1.7, 2.2, 5.0, 4.1, 3.3, 2.0, 1.1, 7.0, 6.1, 6.9]})
LINE["g"] = list("abababababa")
DOTS = pd.DataFrame({
    "time": [0, 0, 0, 0, 20, 20, 20, 20, 40, 40, 40, 40] * 2,
    "rate": [30.5, 32.0, 28.25, 35.0, 40.0, 38.5, 44.0, 41.25, 39.0, 36.5, 47.0, 45.5,
             25.0, 27.5, 31.0, 22.5, 33.0, 30.25, 36.0, 34.5, 29.0, 31.5, 38.0, 35.25],
    "choice": ["T1", "T2"] * 12,
    "coherence": [0.0, 0.0, 3.2, 3.2, 0.0, 0.0, 3.2, 3.2, 0.0, 0.0, 3.2, 3.2,
                  6.4, 6.4, 12.8, 12.8, 6.4, 6.4, 12.8, 12.8, 6.4, 6.4, 12.8, 12.8],
    "align": ["dots"] * 12 + ["sacc"] * 12,
    "unit": [0, 1, 2, 3] * 6,
})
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
def _mname(path):
    # (which of seaborn's style markers a point's path is: its outline as MarkerStyle makes it)
    for m in ["o", "X", (4, 0, 45), "P", (4, 0, 0), (4, 1, 0), "^", (4, 1, 45), "v"]:
        ms = matplotlib.markers.MarkerStyle(m)
        q = ms.get_path().transformed(ms.get_transform())
        if q.vertices.shape == path.vertices.shape and np.allclose(q.vertices, path.vertices):
            return str(m)
    return "?"
def styled(ax):
    # (a scatter plot with size and style: its points, each one's marker, and its legend's entries: a variable's row
    # of its name (no marker), else the entry's marker, size and color, its alpha the marker's own if it has one)
    c = ax.collections[0]
    paths, n = c.get_paths(), len(c.get_offsets())
    marks = [_mname(q) for q in paths] if len(paths) > 1 else [_mname(paths[0])] * n
    lg = ax.get_legend()
    hs = None if lg is None else [{"title": True} if h.get_markersize() == 0 else
                                  {"marker": str(h.get_marker()), "ms": float(h.get_markersize()),
                                   "color": [float(v) for v in matplotlib.colors.to_rgba(h.get_markerfacecolor())][:3]
                                   + [float(h.get_alpha()) if h.get_alpha() is not None else
                                      float(matplotlib.colors.to_rgba(h.get_markerfacecolor())[3])]}
                                  for h in lg.legend_handles]
    return {"coll": coll(c), "marks": marks, "frame": frame(ax), "legend": legend(ax), "handles": hs}
def relgeom(g):
    # (a relplot's grid: each facet's points, markers, axes and title, and the figure's legend: its title, texts and
    # entries)
    lg = g.legend
    hs = None if lg is None else [{"title": True} if h.get_markersize() == 0 else
                                  {"marker": str(h.get_marker()), "ms": float(h.get_markersize()),
                                   "color": [float(v) for v in matplotlib.colors.to_rgba(h.get_markerfacecolor())][:3]
                                   + [float(h.get_alpha()) if h.get_alpha() is not None else
                                      float(matplotlib.colors.to_rgba(h.get_markerfacecolor())[3])]}
                                  for h in lg.legend_handles]
    facets = []
    for ax in g.axes.flat:
        f = {"frame": frame(ax), "title": ax.get_title()}
        if ax.collections:
            c = ax.collections[0]
            paths, n = c.get_paths(), len(c.get_offsets())
            f["coll"] = coll(c)
            f["marks"] = [_mname(q) for q in paths] if len(paths) > 1 else [_mname(paths[0])] * n
        facets.append(f)
    return {"shape": list(g.axes.shape), "facets": facets,
            "legend": None if lg is None else {"title": lg.get_title().get_text(), "texts": [t.get_text() for t in lg.get_texts()],
                                               "handles": hs}}
def _dashes(l):
    d = l._dash_pattern[1]
    return None if d is None else [float(v) for v in d]
def _bands(ax):
    # (each error band as (x, low, high) at each x it covers: its outline's least and greatest y there)
    out = []
    for c in ax.collections:
        if type(c).__name__ not in ("FillBetweenPolyCollection", "PolyCollection"):
            continue
        v = np.asarray(c.get_paths()[0].vertices, dtype=float) if c.get_paths() else np.zeros((0, 2))
        xs = sorted(set(v[:, 0].tolist()))
        out.append([[x, float(v[v[:, 0] == x, 1].min()), float(v[v[:, 0] == x, 1].max())] for x in xs])
    return out
def _lines_of(ax):
    return [{"x": np.asarray(l.get_xdata(), dtype=float).tolist(), "y": np.asarray(l.get_ydata(), dtype=float).tolist(),
             "color": [float(v) for v in matplotlib.colors.to_rgba(l.get_color())], "lw": float(l.get_linewidth()),
             "dash": _dashes(l), "marker": str(l.get_marker())}
            for l in ax.lines if len(l.get_xdata())]
def _lhandles(lg):
    # (a variable's row: seaborn's invisible handle, copied by the legend as a line of no width and no marker)
    return None if lg is None else [{"title": True} if h.get_linewidth() == 0 and str(h.get_marker()) in ("", "None") else
                                    {"lw": float(h.get_linewidth()), "dash": _dashes(h), "marker": str(h.get_marker()),
                                     "color": [float(v) for v in matplotlib.colors.to_rgba(h.get_color())]}
                                    for h in lg.legend_handles]
def lines2(ax):
    # (a line plot: its lines (dashes in points, as drawn), error bands, axes and legend)
    lg = ax.get_legend()
    return {"lines": _lines_of(ax), "bands": _bands(ax), "frame": frame(ax), "legend": legend(ax), "handles": _lhandles(lg)}
def rellines(g):
    lg = g.legend
    return {"facets": [{"lines": _lines_of(ax), "bands": _bands(ax), "frame": frame(ax), "title": ax.get_title()}
                       for ax in g.axes.flat],
            "legend": None if lg is None else {"title": lg.get_title().get_text(),
                                               "texts": [t.get_text() for t in lg.get_texts()], "handles": _lhandles(lg)}}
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
    # (the plot's own primitives, not seaborn's legend entries, which matplotlib keeps out of ax.collections)
    return [p for p in ax._prims if type(p).__name__ == k and not p.__dict__.get("_legend_artist")]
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
            "label": o.get("label_given") or o.get("label") or ""}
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
def scat(ax):
    return {"coll": [coll(p) for p in _kind(ax, "Points")], "frame": frame(ax), "legend": legend(ax)}
def styled(ax):
    p = _kind(ax, "Points")[0]
    o = p.options
    marks = [str(m) for m in o["markers"]] if o.get("markers") else [str(o.get("marker", "o"))] * len(p.xs)
    lg = ax.get_legend()
    hs = None if lg is None else [{"title": True} if not h._prim.options.get("legend_r") else
                                  {"marker": str(h._prim.options.get("marker", "o")), "ms": 2 * h._prim.options["legend_r"] / PT,
                                   "color": _rgba(h._prim.options["color"])} for h in lg.legend_handles]
    return {"coll": coll(p), "marks": marks, "frame": frame(ax), "legend": legend(ax), "handles": hs}
def relgeom(g):
    lg = g.legend
    hs = None if lg is None else [{"title": True} if not h._prim.options.get("legend_r") else
                                  {"marker": str(h._prim.options.get("marker", "o")), "ms": 2 * h._prim.options["legend_r"] / PT,
                                   "color": _rgba(h._prim.options["color"])} for h in lg.legend_handles]
    facets = []
    for ax in g.axes.flat:
        f = {"frame": frame(ax), "title": ax.get_title()}
        pts = _kind(ax, "Points")
        if pts:
            p = pts[0]
            o = p.options
            f["coll"] = coll(p)
            f["marks"] = [str(m) for m in o["markers"]] if o.get("markers") else [str(o.get("marker", "o"))] * len(p.xs)
        facets.append(f)
    return {"shape": list(g.axes.shape), "facets": facets,
            "legend": None if lg is None else {"title": lg.get_title().get_text(), "texts": [t.get_text() for t in lg.get_texts()],
                                               "handles": hs}}
def _dashes(p):
    d = p.options.get("dash")
    return None if not d else [float(v) / PT for v in str(d).split(",")]
def _bands(ax):
    out = []
    for p in _kind(ax, "Polygon"):
        pts = [(x, y) for x, y in zip(p.xs, p.ys) if x is not None and y is not None and math.isfinite(x) and math.isfinite(y)]
        xs = sorted(set(x for x, _ in pts))
        out.append([[x, min(y for a, y in pts if a == x), max(y for a, y in pts if a == x)] for x in xs])
    return out
def _lines_of(ax):
    return [{"x": [float(v) for v in p.xs], "y": [float(v) for v in p.ys], "color": _rgba(p.options.get("color")),
             "lw": p.options.get("thickness", 1.5 * PT) / PT, "dash": _dashes(p), "marker": str(p.options.get("marker") or "None")}
            for p in _kind(ax, "Line") if len(p.xs)]
def _lhandles(lg):
    if lg is None:
        return None
    out = []
    for h in lg.legend_handles:
        o = h._prim.options
        if type(h._prim).__name__ == "Points":
            out.append({"title": True})
        else:
            out.append({"lw": o.get("thickness", 1.5 * PT) / PT, "dash": _dashes(h._prim), "marker": str(o.get("marker") or "None"),
                        "color": _rgba(o.get("color"))})
    return out
def lines2(ax):
    lg = ax.get_legend()
    return {"lines": _lines_of(ax), "bands": _bands(ax), "frame": frame(ax), "legend": legend(ax), "handles": _lhandles(lg)}
def rellines(g):
    lg = g.legend
    return {"facets": [{"lines": _lines_of(ax), "bands": _bands(ax), "frame": frame(ax), "title": ax.get_title()}
                       for ax in g.axes.flat],
            "legend": None if lg is None else {"title": lg.get_title().get_text(),
                                               "texts": [t.get_text() for t in lg.get_texts()], "handles": _lhandles(lg)}}
def legface(ax):
    return [_rgba(h._prim.options["color"]) for h in ax.get_legend().legend_handles]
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
    ('scatter-size-num', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", size="size")
out = styled(ax)
'''),
    ('scatter-size-cont-brief', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", size="bill", sizes=(10, 200))
out = styled(ax)
'''),
    ('scatter-size-cat', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", size="day", size_order=["Sun", "Sat", "Fri", "Thu"])
out = styled(ax)
'''),
    ('scatter-size-list-dict', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", size="sex", sizes={"M": 100, "F": 20})
out = styled(ax)
'''),
    ('scatter-size-norm', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", size="size", size_norm=(2, 3))
out = styled(ax)
'''),
    ('scatter-style', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", style="day")
out = styled(ax)
'''),
    ('scatter-hue-style-same', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="sex", style="sex")
out = styled(ax)
'''),
    ('scatter-hue-size-style', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="sex", size="size", style="day")
out = styled(ax)
'''),
    ('scatter-style-markers-order', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", style="sex", markers=["v", "^"], style_order=["F", "M"], color="g")
out = styled(ax)
'''),
    ('scatter-hue-style-size-alpha', r'''
ax = sns.scatterplot(data=TIPS, x="bill", y="tip", hue="day", style="sex", size="tip", alpha=0.5, legend="full")
out = styled(ax)
'''),
    ('relplot-front-page', r'''
g = sns.relplot(data=TIPS, x="bill", y="tip", col="time", hue="smoker", style="smoker", size="size")
out = relgeom(g)
'''),
    ('relplot-row-col', r'''
g = sns.relplot(data=TIPS, x="bill", y="tip", row="sex", col="time", hue="day", height=3, aspect=1.2)
out = relgeom(g)
'''),
    ('relplot-col-wrap', r'''
g = sns.relplot(data=TIPS, x="bill", y="tip", col="day", col_wrap=3, size="size", col_order=["Sun", "Sat", "Fri", "Thu"])
out = relgeom(g)
'''),
    ('relplot-hue-num-legend-false', r'''
g = sns.relplot(data=TIPS, x="bill", y="tip", col="smoker", hue="size", legend=False)
out = relgeom(g)
'''),
    ('relplot-one-facet-hue-num-brief', r'''
g = sns.relplot(data=TIPS, x="bill", y="tip", hue="tip")
out = relgeom(g)
out["ax_title"] = g.ax.get_title()
'''),
    ('relplot-style-color-alpha', r'''
g = sns.relplot(data=TIPS, x="bill", y="tip", col="sex", style="day", color="g", alpha=0.5, s=60)
out = relgeom(g)
'''),
    ('relplot-unshared', r'''
g = sns.relplot(data=TIPS, x="bill", y="tip", col="time", facet_kws={"sharex": False, "sharey": False})
out = relgeom(g)
'''),
    ('line-agg-hue-style', r'''
ax = sns.lineplot(data=LINE, x="x", y="y", hue="g", style="g", seed=0)
out = lines2(ax)
'''),
    ('line-agg-ci-default', r'''
ax = sns.lineplot(data=DOTS, x="time", y="rate", seed=3)
out = lines2(ax)
'''),
    ('line-sd-markers', r'''
ax = sns.lineplot(data=DOTS, x="time", y="rate", hue="choice", style="align", markers=True, dashes=False, errorbar="sd")
out = lines2(ax)
'''),
    ('line-size-num-style', r'''
ax = sns.lineplot(data=DOTS, x="time", y="rate", size="coherence", style="choice", errorbar=None)
out = lines2(ax)
'''),
    ('line-units', r'''
ax = sns.lineplot(data=DOTS, x="time", y="rate", units="unit", estimator=None, hue="align")
out = lines2(ax)
'''),
    ('line-estimator-none-pi', r'''
ax = sns.lineplot(data=LINE, x="x", y="y", estimator=None, color="r", linewidth=2.5)
ax2 = plt.figure().add_subplot()
sns.lineplot(data=LINE, x="x", y="y", errorbar=("pi", 50), estimator="median", ax=ax2)
out = {"a": lines2(ax), "b": lines2(ax2)}
'''),
    ('line-hue-num-brief', r'''
ax = sns.lineplot(data=DOTS, x="time", y="rate", hue="coherence", errorbar=None, legend="brief")
out = lines2(ax)
'''),
    ('relplot-line-front-page', r'''
g = sns.relplot(data=DOTS, kind="line", x="time", y="rate", col="align", hue="choice", size="coherence", style="choice",
                facet_kws=dict(sharex=False), errorbar=None)
out = rellines(g)
'''),
    ('scatter-size-binary-bool', r'''
ax = sns.scatterplot(x=[0.0, 1.0, 2.0], y=[0.0, 1.0, 2.0], size=[True, False, True], style=[True, False, False])
out = styled(ax)
'''),
    ('scatter-size-zero-one', r'''
ax = sns.scatterplot(x=[0.0, 1.0, 2.0], y=[0.0, 1.0, 2.0], size=[1, 0, 1])
out = styled(ax)
'''),
    ('scatter-size-categorical-dtype', r'''
d = pd.DataFrame({"x": [0.0, 1.0, 2.0], "y": [0.0, 1.0, 2.0],
                  "k": pd.Categorical([3, 1, 2], categories=[3, 2, 1, 4], ordered=True),
                  "t": pd.Categorical(["a", "b", "a"], categories=["c", "b", "a"])})
ax = sns.scatterplot(data=d, x="x", y="y", size="k", style="t")
out = styled(ax)
'''),
    ('scatter-size-lognorm', r'''
ax = sns.scatterplot(x=list(range(7)), y=list(range(7)), size=[1, 2, 10, 50, 100, 200, 1000],
                     size_norm=matplotlib.colors.LogNorm())
out = styled(ax)
'''),
    ('scatter-size-missing-float', r'''
ax = sns.scatterplot(x=[0.0, 1.0, 2.0], y=[0.0, 1.0, 2.0], size=[1, None, 3])
out = styled(ax)
'''),
    ('scatter-style-masked-c', r'''
ax = sns.scatterplot(x=[0.0, 1.0, 2.0], y=[0.0, 1.0, 2.0], style=["a", "b", "c"], c=[float("nan"), 1.0, 2.0], legend=False)
out = {"marks": styled(ax)["marks"][1:] if len(styled(ax)["marks"]) == 3 else styled(ax)["marks"]}
'''),
]
