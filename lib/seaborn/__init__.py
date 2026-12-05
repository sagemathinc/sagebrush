"""seaborn: the subset a course's labs call (distribution and categorical plots), drawn with Sagebrush's
matplotlib.pyplot: set/set_theme/set_style, histplot, displot, kdeplot, stripplot, swarmplot, boxplot, violinplot,
lineplot and jointplot, with seaborn 0.13.2's statistics (NumPy's "auto" bins, Scott's-rule Gaussian KDE, Tukey
boxes). Anything else raises NotImplementedError naming it; plots look like seaborn's, not pixel for pixel."""

import builtins as _builtins
import math as _math

import numpy as np
import matplotlib.pyplot as plt

__version__ = "0.13.2"

# seaborn's "deep" palette, its default color cycle
_DEEP = ["#4c72b0", "#dd8452", "#55a868", "#c44e52", "#8172b3",
         "#937860", "#da8bc3", "#8c8c8c", "#ccb974", "#64b5cd"]

_STYLES = {"darkgrid": "seaborn-v0_8-darkgrid", "whitegrid": "seaborn-v0_8-whitegrid", "dark": "seaborn-v0_8-dark",
           "white": "seaborn-v0_8-white", "ticks": "seaborn-v0_8-ticks"}


def _unsupported(name):
    return NotImplementedError("seaborn.%s is not in Sagebrush yet (what is: set, set_theme, set_style, histplot, "
                               "displot, kdeplot, stripplot, swarmplot, boxplot, violinplot, lineplot, jointplot)"
                               % name)


def __getattr__(name):
    if name.startswith("__"):
        raise AttributeError(name)
    raise _unsupported(name)


# ---------------------------------------------------------------- themes

def set_theme(context="notebook", style="darkgrid", palette="deep", font="sans-serif", font_scale=1, color_codes=True,
              rc=None):
    set_style(style)


def set(*args, **kw):
    """seaborn.set, set_theme's old name."""
    set_theme(*args, **kw)


def set_style(style=None, rc=None):
    if style is None:
        return
    if style not in _STYLES:
        raise ValueError("style must be one of %s" % ", ".join(_STYLES))
    import warnings
    with warnings.catch_warnings():
        # (Sagebrush's note about style settings it doesn't draw yet: seaborn's set prints nothing)
        warnings.filterwarnings("ignore", message="Sagebrush does not draw")
        plt.style.use(_STYLES[style])


# ---------------------------------------------------------------- data

def _layer(ax, **kw):
    # (what was drawn, for Sagebrush's tests: its Axes has no patches or lines lists to read back)
    layers = getattr(ax, "_sns_layers", None)
    if layers is None:
        layers = []
        try:
            ax._sns_layers = layers
        except AttributeError:
            return
    layers.append(kw)


def _labels(ax, xlabel=None, ylabel=None):
    # (the axis labels set, likewise recorded: Sagebrush's Axes has no get_xlabel)
    rec = getattr(ax, "_sns_labels", None) or ["", ""]
    if xlabel is not None:
        ax.set_xlabel(xlabel)
        rec[0] = xlabel
    if ylabel is not None:
        ax.set_ylabel(ylabel)
        rec[1] = ylabel
    try:
        ax._sns_labels = rec
    except AttributeError:
        pass


def _vector(data, x, name="x"):
    """The values to plot: data itself (a sequence or an array), or data's column x."""
    if x is None:
        v = data
    elif data is None:
        v = x
    elif isinstance(x, str):
        v = data[x]
    else:
        v = x
    a = np.asarray(v, dtype=float).ravel()
    return a[np.isfinite(a)]


def _label(data, x):
    if isinstance(x, str):
        return x
    return getattr(data if x is None else x, "name", None)


# ---------------------------------------------------------------- statistics

def _auto_edges(x, lo, hi):
    # (NumPy 2's histogram_bin_edges(x, "auto", range): over [lo, hi], widened by 0.5 each way when lo == hi, the
    # values in range give the width min(max(FD, sqrt/2), Sturges), where FD = 2 IQR n^(-1/3), sqrt = ptp/sqrt(n),
    # Sturges = ptp/(log2(n) + 1), ptp the values' own; a zero width, or no values, is one bin)
    if lo == hi:
        lo, hi = lo - 0.5, hi + 0.5
    x = x[(x >= lo) & (x <= hi)]
    n = x.size
    nbins = 1
    if n:
        ptp = float(x.max() - x.min())
        sturges = ptp / (np.log2(n) + 1.0)
        q75, q25 = np.percentile(x, [75, 25])
        fd = 2.0 * (q75 - q25) * n ** (-1.0 / 3.0)
        width = min(max(fd, ptp / np.sqrt(n) / 2.0), sturges)
        if width:
            nbins = int(np.ceil((hi - lo) / width))
    if nbins > 10 ** 7:
        # (NumPy would allocate the edges and fail with MemoryError, as seaborn does; refused before the work)
        raise MemoryError("histplot: the automatic bins would be %d bins" % nbins)
    return np.linspace(lo, hi, nbins + 1)


def _edges(x, bins, binwidth, binrange, discrete):
    """seaborn 0.13's histogram bins (its Hist statistic): discrete values' unit bins; a binwidth as the nearest
    number of bins over the range; NumPy's edges for a number of bins or "auto"; edges as given."""
    lo, hi = (float(x.min()), float(x.max())) if binrange is None else (float(binrange[0]), float(binrange[1]))
    if discrete:
        return np.arange(lo - 0.5, hi + 1.5)
    if binwidth is not None:
        bins = max(int(round((hi - lo) / binwidth)), 1)
    if isinstance(bins, str):
        if bins != "auto":
            raise _unsupported("histplot(bins=%r)" % bins)
        return _auto_edges(x, lo, hi)
    if np.ndim(bins) == 0:
        if lo == hi:
            lo, hi = lo - 0.5, hi + 0.5
        return np.linspace(lo, hi, int(bins) + 1)
    return np.asarray(bins, dtype=float)


def _hist(x, edges, stat):
    counts = np.histogram(x, bins=edges)[0].astype(float)
    widths = np.diff(edges)
    n = x.size
    if stat == "count":
        h = counts
    elif stat == "frequency":
        h = counts / widths
    elif stat in ("probability", "proportion"):
        h = counts / n
    elif stat == "percent":
        h = counts / n * 100
    elif stat == "density":
        h = counts / n / widths
    else:
        raise ValueError("stat must be one of count, frequency, probability, proportion, percent, density")
    return h, widths


def _kde(x, gridsize=200, cut=3, bw_adjust=1.0, clip=None):
    """seaborn's KDE: scipy.stats.gaussian_kde with Scott's factor n ** (-1/5) times bw_adjust, on gridsize points
    reaching cut bandwidths past the data: (support, density)."""
    n = x.size
    factor = n ** (-1.0 / 5.0) * bw_adjust
    bw = float(np.std(x, ddof=1)) * factor
    lo, hi = float(x.min()) - bw * cut, float(x.max()) + bw * cut
    if clip is not None:
        lo, hi = max(lo, clip[0] if clip[0] is not None else -np.inf), min(hi, clip[1] if clip[1] is not None else np.inf)
    support = np.linspace(lo, hi, gridsize)
    if bw == 0:
        return support, np.zeros(gridsize)
    z = (support[:, None] - x[None, :]) / bw
    density = np.exp(-0.5 * z * z).sum(axis=1) / (n * bw * _math.sqrt(2 * _math.pi))
    return support, density


# ---------------------------------------------------------------- distributions

def histplot(data=None, *, x=None, y=None, hue=None, weights=None, stat="count", bins="auto", binwidth=None,
             binrange=None, discrete=None, cumulative=False, common_bins=True, common_norm=True, multiple="layer",
             element="bars", fill=True, shrink=1, kde=False, kde_kws=None, line_kws=None, thresh=0, pthresh=None,
             pmax=None, cbar=False, cbar_ax=None, cbar_kws=None, palette=None, hue_order=None, hue_norm=None,
             color=None, log_scale=None, legend=True, ax=None, **kwargs):
    for name, value in (("y", y), ("hue", hue), ("weights", weights), ("log_scale", log_scale)):
        if value is not None:
            raise _unsupported("histplot(%s=...)" % name)
    if cumulative or element != "bars" or not fill or multiple != "layer":
        raise _unsupported("histplot's cumulative, element, fill and multiple options")
    v = _vector(data, x)
    if ax is None:
        ax = plt.gca()
    color = _DEEP[0] if color is None else color
    edges = _edges(v, bins, binwidth, binrange, bool(discrete))
    h, widths = _hist(v, edges, stat)
    left = edges[:-1] + (1 - shrink) / 2 * widths
    bar_kw = {"alpha": kwargs.pop("alpha", 0.75), "edgecolor": kwargs.pop("edgecolor", "white")}
    if "linewidth" in kwargs:
        bar_kw["linewidth"] = kwargs.pop("linewidth")
    bar_kw.update(kwargs)
    w = widths * shrink
    if w.size and np.allclose(w, w[0], rtol=1e-9, atol=0):  # (linspace's widths, equal but for rounding)
        ax.bar(left.tolist(), h.tolist(), width=float(w[0]), align="edge", color=color, **bar_kw)
    else:
        # (uneven bins: a bar at a time, Sagebrush's bar taking one width)
        for xi, hi, wi in zip(left.tolist(), h.tolist(), w.tolist()):
            ax.bar([xi], [hi], width=wi, align="edge", color=color, **bar_kw)
    _layer(ax, kind="bars", x=left.tolist(), w=(widths * shrink).tolist(), h=h.tolist())
    if kde:
        kw = dict(kde_kws or {})
        kw.setdefault("cut", 0)
        s, d = _kde(v, gridsize=kw.get("gridsize", 200), cut=kw["cut"], bw_adjust=kw.get("bw_adjust", 1.0),
                    clip=kw.get("clip"))
        d = d * float((h * widths).sum())
        ax.plot(s, d, color=color, **dict(line_kws or {}))
        _layer(ax, kind="line", x=s.tolist(), y=d.tolist())
    _labels(ax, _label(data, x), {"count": "Count", "frequency": "Frequency", "probability": "Probability",
                                  "proportion": "Proportion", "percent": "Percent", "density": "Density"}[stat])
    return ax


def kdeplot(data=None, *, x=None, y=None, hue=None, weights=None, palette=None, hue_order=None, hue_norm=None,
            color=None, fill=None, multiple="layer", common_norm=True, common_grid=False, cumulative=False,
            bw_method="scott", bw_adjust=1, warn_singular=True, log_scale=None, levels=10, thresh=0.05,
            gridsize=200, cut=3, clip=None, legend=True, cbar=False, cbar_ax=None, cbar_kws=None, ax=None, **kwargs):
    for name, value in (("y", y), ("hue", hue), ("weights", weights), ("log_scale", log_scale)):
        if value is not None:
            raise _unsupported("kdeplot(%s=...)" % name)
    if cumulative or bw_method != "scott":
        raise _unsupported("kdeplot's cumulative and bw_method options")
    v = _vector(data, x)
    if ax is None:
        ax = plt.gca()
    color = _DEEP[0] if color is None else color
    s, d = _kde(v, gridsize=gridsize, cut=cut, bw_adjust=bw_adjust, clip=clip)
    ax.plot(s, d, color=color, **kwargs)
    if fill:
        ax.fill_between(s, 0, d, color=color, alpha=0.25)
    _layer(ax, kind="line", x=s.tolist(), y=d.tolist())
    _labels(ax, _label(data, x), "Density")
    return ax


class FacetGrid:
    """What displot returns: one Axes (row, col and hue facets are not in Sagebrush), its figure, and set()."""

    def __init__(self, fig, ax):
        self.figure = self.fig = fig
        self.ax = ax
        self.axes = np.array([[ax]], dtype=object)

    def set(self, **kw):
        for k, v in kw.items():
            getattr(self.ax, "set_" + k)(v)
        return self

    def set_axis_labels(self, x_var=None, y_var=None, **kw):
        _labels(self.ax, x_var, y_var)
        return self

    def set_titles(self, template=None, **kw):
        return self

    def savefig(self, *args, **kw):
        self.figure.savefig(*args, **kw)


def displot(data=None, *, x=None, y=None, hue=None, row=None, col=None, weights=None, kind="hist", rug=False,
            rug_kws=None, log_scale=None, legend=True, palette=None, hue_order=None, hue_norm=None, color=None,
            col_wrap=None, row_order=None, col_order=None, height=5, aspect=1, facet_kws=None, **kwargs):
    for name, value in (("row", row), ("col", col), ("hue", hue)):
        if value is not None:
            raise _unsupported("displot(%s=...)" % name)
    fig = plt.figure(figsize=(height * aspect, height))
    ax = fig.add_subplot(1, 1, 1)
    if kind == "hist":
        histplot(data, x=x, y=y, weights=weights, color=color, log_scale=log_scale, ax=ax, **kwargs)
    elif kind == "kde":
        kdeplot(data, x=x, y=y, weights=weights, color=color, log_scale=log_scale, ax=ax, **kwargs)
    else:
        raise _unsupported("displot(kind=%r)" % kind)
    return FacetGrid(fig, ax)


# ---------------------------------------------------------------- categorical

def _groups(data, x, y, orient):
    """The categorical plots' groups: (labels, list of value arrays, value axis "y" or "x"). A list or an array is one
    unlabelled group; a DataFrame or a dict without x and y, one group per column (seaborn's wide form); x and y
    naming data's columns, one group per category of the categorical one, in order of first appearance."""
    vert = orient not in ("h", "x", "horizontal")
    if x is None and y is None:
        if data is None:
            raise TypeError("No data was given")
        cols = None
        if isinstance(data, dict):
            cols = list(data.keys())
        elif hasattr(data, "columns") and hasattr(data, "__getitem__"):
            cols = list(data.columns)
        if cols is not None:
            groups = []
            names = []
            for c in cols:
                v = np.asarray(data[c], dtype=float).ravel()
                groups.append(v[np.isfinite(v)])
                names.append(str(c))
            return names, groups, ("y" if vert else "x")
        a = np.asarray(data, dtype=float)
        if a.ndim == 2:
            groups = [c[np.isfinite(c)] for c in a.T]
            return [str(i) for i in range(len(groups))], groups, ("y" if vert else "x")
        a = a.ravel()
        return [None], [a[np.isfinite(a)]], ("y" if vert else "x")
    if x is not None and y is not None:
        xs, ys = (data[x], data[y]) if isinstance(x, str) else (x, y)
        xa, ya = list(xs), list(ys)
        # (the categories are x's values, vertically; y's, horizontally)
        cats_v, vals_v, axis = (xa, ya, "y") if vert else (ya, xa, "x")
        order = list(dict.fromkeys(cats_v))
        groups = []
        for c in order:
            v = np.asarray([vv for cc, vv in zip(cats_v, vals_v) if cc == c], dtype=float)
            groups.append(v[np.isfinite(v)])
        return [str(c) for c in order], groups, axis
    v = data[x if x is not None else y] if data is not None and isinstance(x if x is not None else y, str) else (x if x is not None else y)
    a = np.asarray(v, dtype=float).ravel()
    return [None], [a[np.isfinite(a)]], ("x" if x is not None else "y")


def _box_stats(v, whis=1.5):
    """matplotlib's boxplot_stats, as seaborn's boxplot draws them: quartiles by linear interpolation, whiskers at the
    farthest data within whis IQRs of the box, the rest fliers."""
    q1, med, q3 = np.percentile(v, [25, 50, 75])
    iqr = q3 - q1
    lo_lim, hi_lim = q1 - whis * iqr, q3 + whis * iqr
    inside = v[(v >= lo_lim) & (v <= hi_lim)]
    wlo = float(inside.min()) if inside.size else float(q1)
    whi = float(inside.max()) if inside.size else float(q3)
    wlo, whi = min(wlo, q1), max(whi, q3)
    fliers = v[(v < wlo) | (v > whi)]
    return {"q1": float(q1), "med": float(med), "q3": float(q3), "whislo": wlo, "whishi": whi,
            "fliers": np.sort(fliers).tolist()}


def _cat_axes(ax, labels, axis):
    n = len(labels)
    lim = (-0.5, n - 0.5)
    if axis == "y":
        ax.set_xlim(*lim)
        if labels != [None]:
            ax.set_xticks(list(range(n)))
            ax.set_xticklabels(labels)
        else:
            ax.set_xticks([])
    else:
        ax.set_ylim(*lim)
        if labels != [None]:
            ax.set_yticks(list(range(n)))
            ax.set_yticklabels(labels)
        else:
            ax.set_yticks([])


def _seg(ax, axis, pos, lo, hi, **kw):
    # (a segment along the value axis at a category position)
    if axis == "y":
        ax.plot([pos, pos], [lo, hi], **kw)
    else:
        ax.plot([lo, hi], [pos, pos], **kw)


def _cross(ax, axis, a, b, val, **kw):
    # (a segment across the category axis, from a to b, at a value)
    if axis == "y":
        ax.plot([a, b], [val, val], **kw)
    else:
        ax.plot([val, val], [a, b], **kw)


def boxplot(data=None, *, x=None, y=None, hue=None, order=None, hue_order=None, orient=None, color=None,
            palette=None, saturation=0.75, fill=True, dodge="auto", width=0.8, gap=0, whis=1.5, linecolor="auto",
            linewidth=None, fliersize=None, hue_norm=None, native_scale=False, log_scale=None, formatter=None,
            legend="auto", ax=None, **kwargs):
    if hue is not None or log_scale is not None:
        raise _unsupported("boxplot's hue and log_scale")
    labels, groups, axis = _groups(data, x, y, orient)
    if ax is None:
        ax = plt.gca()
    face = _DEEP[0] if color is None else color
    edge = "#3f3f3f" if linecolor == "auto" else linecolor
    lw = 1.25 if linewidth is None else linewidth
    for i, v in enumerate(groups):
        if v.size == 0:
            continue
        st = _box_stats(v, whis)
        a, b = i - width / 2, i + width / 2
        if axis == "y":
            ax.fill_between([a, b], [st["q1"], st["q1"]], [st["q3"], st["q3"]], color=face if fill else "none",
                            alpha=1.0 if fill else None)
            ax.plot([a, b, b, a, a], [st["q1"], st["q1"], st["q3"], st["q3"], st["q1"]], color=edge, linewidth=lw)
        else:
            ax.fill_between([st["q1"], st["q3"]], [a, a], [b, b], color=face if fill else "none")
            ax.plot([st["q1"], st["q3"], st["q3"], st["q1"], st["q1"]], [a, a, b, b, a], color=edge, linewidth=lw)
        _cross(ax, axis, a, b, st["med"], color=edge, linewidth=lw)
        _seg(ax, axis, i, st["whislo"], st["q1"], color=edge, linewidth=lw)
        _seg(ax, axis, i, st["q3"], st["whishi"], color=edge, linewidth=lw)
        cw = width / 4
        _cross(ax, axis, i - cw, i + cw, st["whislo"], color=edge, linewidth=lw)
        _cross(ax, axis, i - cw, i + cw, st["whishi"], color=edge, linewidth=lw)
        if st["fliers"]:
            pts = [i] * len(st["fliers"])
            xs, ys = (pts, st["fliers"]) if axis == "y" else (st["fliers"], pts)
            ax.plot(xs, ys, linestyle="none", marker="d", markersize=fliersize or 5, color=edge)
        _layer(ax, kind="box", pos=i, **st)
    _cat_axes(ax, labels, axis)
    return ax


def violinplot(data=None, *, x=None, y=None, hue=None, order=None, hue_order=None, orient=None, color=None,
               palette=None, saturation=0.75, fill=True, inner="box", split=False, width=0.8, dodge="auto", gap=0,
               linewidth=None, linecolor="auto", cut=2, gridsize=100, bw_method="scott", bw_adjust=1,
               density_norm="area", common_norm=False, hue_norm=None, formatter=None, log_scale=None,
               native_scale=False, legend="auto", inner_kws=None, ax=None, **kwargs):
    if hue is not None or split or bw_method != "scott" or log_scale is not None:
        raise _unsupported("violinplot's hue, split, bw_method and log_scale")
    if density_norm not in ("area", "width"):
        raise _unsupported("violinplot(density_norm=%r)" % density_norm)
    labels, groups, axis = _groups(data, x, y, orient)
    if ax is None:
        ax = plt.gca()
    face = _DEEP[0] if color is None else color
    edge = "#3f3f3f" if linecolor == "auto" else linecolor
    curves = []
    for v in groups:
        if v.size < 2:
            curves.append(None)
            continue
        curves.append(_kde(v, gridsize=gridsize, cut=cut, bw_adjust=bw_adjust))
    peak = max((d.max() for c in curves if c is not None for d in [c[1]]), default=1.0)
    for i, (v, c) in enumerate(zip(groups, curves)):
        if c is None:
            continue
        s, d = c
        # (seaborn's density_norm: "area", every violin on one scale, the widest density at half the width; "width",
        # each its own)
        half = d / (peak if density_norm == "area" else d.max()) * (width / 2)
        _fill_violin(ax, axis, i, s, half, face)
        if axis == "y":
            ax.plot((i - half).tolist() + (i + half)[::-1].tolist(), s.tolist() + s[::-1].tolist(), color=edge)
        else:
            ax.plot(s.tolist() + s[::-1].tolist(), (i - half).tolist() + (i + half)[::-1].tolist(), color=edge)
        st = _box_stats(v)
        if inner == "box":
            _seg(ax, axis, i, st["whislo"], st["whishi"], color=edge, linewidth=1.5)
            _seg(ax, axis, i, st["q1"], st["q3"], color=edge, linewidth=4.5)
            pt = ([i], [st["med"]]) if axis == "y" else ([st["med"]], [i])
            ax.plot(*pt, linestyle="none", marker="o", markersize=3, color="white")
        elif inner in ("quart", "quartile"):
            for q in (st["q1"], st["med"], st["q3"]):
                w = float(np.interp(q, s, half))
                _cross(ax, axis, i - w, i + w, q, color=edge, linestyle="--" if q != st["med"] else "-")
        elif inner in ("stick", "point"):
            for val in v:
                w = float(np.interp(val, s, half))
                _cross(ax, axis, i - w, i + w, val, color=edge, linewidth=0.5)
        elif inner is not None:
            raise _unsupported("violinplot(inner=%r)" % inner)
        _layer(ax, kind="violin", pos=i, support=s.tolist(), half=half.tolist(), **st)
    _cat_axes(ax, labels, axis)
    return ax


def _fill_violin(ax, axis, i, s, half, face):
    # (the violin's body: the band between the two mirrored density curves)
    if axis == "y":
        ax.fill_betweenx(s.tolist(), (i - half).tolist(), (i + half).tolist(), color=face) \
            if hasattr(ax, "fill_betweenx") else _fill_vertical(ax, i, s, half, face)
    else:
        ax.fill_between(s.tolist(), (i - half).tolist(), (i + half).tolist(), color=face)


def _fill_vertical(ax, i, s, half, face):
    # (no fill_betweenx: thin horizontal bands, one per grid step)
    for k in range(len(s) - 1):
        w = float(max(half[k], half[k + 1]))
        ax.fill_between([i - w, i + w], [float(s[k])] * 2, [float(s[k + 1])] * 2, color=face, linewidth=0)


def stripplot(data=None, *, x=None, y=None, hue=None, order=None, hue_order=None, jitter=True, dodge=False,
              orient=None, color=None, palette=None, size=5, edgecolor="face", linewidth=0, hue_norm=None,
              log_scale=None, native_scale=False, formatter=None, legend="auto", ax=None, **kwargs):
    if hue is not None or log_scale is not None:
        raise _unsupported("stripplot's hue and log_scale")
    labels, groups, axis = _groups(data, x, y, orient)
    if ax is None:
        ax = plt.gca()
    face = _DEEP[0] if color is None else color
    # (seaborn's jitter: 0.1 of the categories' spacing, or the amount given, uniform on either side)
    jlim = 0.1 if jitter is True else float(jitter or 0)
    for i, v in enumerate(groups):
        off = np.random.uniform(-jlim, jlim, v.size) if jlim else np.zeros(v.size)
        pos = i + off
        xs, ys = (pos, v) if axis == "y" else (v, pos)
        ax.scatter(xs.tolist(), ys.tolist(), s=size ** 2, color=face, **kwargs)
        _layer(ax, kind="points", pos=i, values=v.tolist(), offsets=off.tolist())
    _cat_axes(ax, labels, axis)
    return ax


def swarmplot(data=None, *, x=None, y=None, hue=None, order=None, hue_order=None, dodge=False, orient=None,
              color=None, palette=None, size=5, edgecolor=None, linewidth=0, hue_norm=None, log_scale=None,
              native_scale=False, formatter=None, legend="auto", warn_thresh=0.05, ax=None, **kwargs):
    """Points that don't overlap, as seaborn's swarm places them: each value, from the smallest, at the free position
    closest to its category's center. The point's size in data units comes from the default figure's (Sagebrush's
    Axes has no transforms), so the swarm's width can differ from seaborn's by a little."""
    if hue is not None or log_scale is not None:
        raise _unsupported("swarmplot's hue and log_scale")
    labels, groups, axis = _groups(data, x, y, orient)
    if ax is None:
        ax = plt.gca()
    face = _DEEP[0] if color is None else color
    allv = np.concatenate([g for g in groups if g.size]) if any(g.size for g in groups) else np.zeros(1)
    span = float(allv.max() - allv.min()) or 1.0
    # (a point's diameter, in points, over the Axes' size in points: 6.4 x 4.8 inches, 77.5% x 77% of it)
    val_pts, cat_pts = (0.77 * 4.8 * 72, 0.775 * 6.4 * 72) if axis == "y" else (0.775 * 6.4 * 72, 0.77 * 4.8 * 72)
    d_val = size / val_pts * span * 1.1
    d_cat = size / cat_pts * len(groups)
    for i, v in enumerate(groups):
        off = _beeswarm(np.asarray(v), d_val, d_cat)
        pos = i + off
        xs, ys = (pos, v) if axis == "y" else (v, pos)
        ax.scatter(xs.tolist(), ys.tolist(), s=size ** 2, color=face, **kwargs)
        _layer(ax, kind="points", pos=i, values=v.tolist(), offsets=off.tolist())
    _cat_axes(ax, labels, axis)
    return ax


def _beeswarm(v, d_val, d_cat):
    # (seaborn's Beeswarm in data units scaled to circles: values in sorted order; each takes, among 0 and the
    # positions tangent to already-placed neighbours within one diameter, the one nearest the center that overlaps
    # none of them)
    order = np.argsort(v, kind="mergesort")
    placed = []
    offs = np.zeros(v.size)
    for idx in order:
        y = float(v[idx]) / d_val
        near = [(px, py) for px, py in placed if abs(py - y) < 1.0]
        cands = [0.0]
        for px, py in near:
            dx = _math.sqrt(max(1.0 - (py - y) ** 2, 0.0))
            cands += [px - dx, px + dx]
        cands.sort(key=lambda c: (abs(c), c))
        for c in cands:
            if all((c - px) ** 2 + (y - py) ** 2 >= 1.0 - 1e-9 for px, py in near):
                break
        placed.append((c, y))
        offs[idx] = c * d_cat
    return offs


# ---------------------------------------------------------------- relational and joint

def lineplot(data=None, *, x=None, y=None, hue=None, size=None, style=None, units=None, weights=None, palette=None,
             hue_order=None, hue_norm=None, sizes=None, size_order=None, size_norm=None, dashes=True, markers=None,
             style_order=None, estimator="mean", errorbar=("ci", 95), n_boot=1000, seed=None, orient="x", sort=True,
             err_style="band", err_kws=None, legend="auto", ci="deprecated", ax=None, **kwargs):
    """A line through y against x, or a sequence's values against their index: one value per x (repeated x values,
    which seaborn averages with a confidence band, are not in Sagebrush)."""
    if hue is not None or size is not None or style is not None or units is not None:
        raise _unsupported("lineplot's hue, size, style and units")
    if ax is None:
        ax = plt.gca()
    if x is None and y is None:
        ys = np.asarray(data, dtype=float).ravel()
        idx = getattr(data, "index", None)
        # (a Series' index; a list's index is a method)
        xs = np.asarray(list(idx), dtype=float) if idx is not None and not callable(idx) else np.arange(ys.size, dtype=float)
        xl = yl = None
    else:
        xs = np.asarray(data[x] if isinstance(x, str) else x, dtype=float).ravel()
        ys = np.asarray(data[y] if isinstance(y, str) else y, dtype=float).ravel()
        xl, yl = _label(data, x), _label(data, y)
    if len(_builtins.set(xs.tolist())) != xs.size:  # (the builtin: this module defines seaborn.set)
        raise _unsupported("lineplot with repeated x values (its mean and confidence band)")
    if sort:
        o = np.argsort(xs, kind="mergesort")
        xs, ys = xs[o], ys[o]
    ax.plot(xs.tolist(), ys.tolist(), color=kwargs.pop("color", _DEEP[0]), **kwargs)
    _layer(ax, kind="line", x=xs.tolist(), y=ys.tolist())
    _labels(ax, xl, yl)
    return ax


class JointGrid:
    """What jointplot returns: the joint Axes, the two marginal Axes and the figure."""

    def __init__(self, fig, ax_joint, ax_marg_x, ax_marg_y):
        self.figure = self.fig = fig
        self.ax_joint, self.ax_marg_x, self.ax_marg_y = ax_joint, ax_marg_x, ax_marg_y

    def set_axis_labels(self, xlabel="", ylabel="", **kw):
        _labels(self.ax_joint, xlabel, ylabel)
        return self

    def savefig(self, *args, **kw):
        self.figure.savefig(*args, **kw)


def jointplot(data=None, *, x=None, y=None, hue=None, kind="scatter", height=6, ratio=5, space=0.2, dropna=False,
              xlim=None, ylim=None, color=None, palette=None, hue_order=None, hue_norm=None, marginal_ticks=False,
              joint_kws=None, marginal_kws=None, **kwargs):
    """A scatterplot of y against x with each one's histogram on its margin."""
    if hue is not None or kind != "scatter":
        raise _unsupported("jointplot's hue and kinds other than scatter")
    xs = np.asarray(data[x] if isinstance(x, str) else x, dtype=float).ravel()
    ys = np.asarray(data[y] if isinstance(y, str) else y, dtype=float).ravel()
    keep = np.isfinite(xs) & np.isfinite(ys)
    xs, ys = xs[keep], ys[keep]
    color = _DEEP[0] if color is None else color
    fig = plt.figure(figsize=(height, height))
    total = ratio + 1
    gs = fig.add_gridspec(total, total)
    ax_joint = fig.add_subplot(gs[1:, :-1])
    ax_marg_x = fig.add_subplot(gs[0, :-1])
    ax_marg_y = fig.add_subplot(gs[1:, -1])
    ax_joint.scatter(xs.tolist(), ys.tolist(), color=color, **dict(joint_kws or {}), **kwargs)
    _layer(ax_joint, kind="scatter", x=xs.tolist(), y=ys.tolist())
    hx, wx = _hist(xs, _edges(xs, "auto", None, None, False), "count")
    ex = _edges(xs, "auto", None, None, False)
    ax_marg_x.bar(ex[:-1].tolist(), hx.tolist(), width=float(wx[0]), align="edge", color=color, alpha=0.75,
                  edgecolor="white")
    _layer(ax_marg_x, kind="bars", x=ex[:-1].tolist(), w=wx.tolist(), h=hx.tolist())
    ey = _edges(ys, "auto", None, None, False)
    hy, wy = _hist(ys, ey, "count")
    ax_marg_y.barh(ey[:-1].tolist(), hy.tolist(), height=float(wy[0]), align="edge", color=color, alpha=0.75,
                   edgecolor="white") if _barh_takes_align() else \
        ax_marg_y.barh([float(e + w / 2) for e, w in zip(ey[:-1], wy)], hy.tolist(), height=float(wy[0]),
                       color=color, alpha=0.75, edgecolor="white")
    _layer(ax_marg_y, kind="bars", x=ey[:-1].tolist(), w=wy.tolist(), h=hy.tolist())
    _labels(ax_joint, _label(data, x), _label(data, y))
    return JointGrid(fig, ax_joint, ax_marg_x, ax_marg_y)


def _barh_takes_align():
    import inspect
    try:
        return "align" in inspect.signature(plt.Axes.barh).parameters
    except (TypeError, ValueError, AttributeError):
        return False
