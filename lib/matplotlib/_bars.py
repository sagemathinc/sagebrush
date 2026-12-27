"""Bars: what bar, barh and hist draw, and matplotlib's BarContainer of them.  Loaded by lib/matplotlib/pyplot.py when one
of them is first called."""

import math

from _graphics import Rects
from matplotlib.colors import to_rgba as _to_rgba
from matplotlib.pyplot import (
    PT, _Artist, _bar_edges, _color_list, _format_ticks, _lw_each, _lw_once, _object_elements, _one_float, _opaque,
    _clip, _patch_prim, _patches_mod, _scalar_lw, builtin_range, to_color)


def _not_drawn(what, name, level=4):
    """a warning, once for each place it comes from, that a keyword matplotlib draws is not drawn here"""
    import warnings
    warnings.warn("%s: %s is not drawn by Sagebrush's matplotlib yet" % (what, name), UserWarning, stacklevel=level)


# (a patch's properties bar and barh take that change nothing drawn here, and those matplotlib draws and this doesn't)
_BAR_SILENT = {"animated", "antialiased", "capstyle", "figure", "gid", "in_layout", "joinstyle", "mouseover", "picker",
               "rasterized", "snap", "url", "transform", "clip_on"}  # (transform: read by Axes._add)

_BAR_UNDRAWN = {"agg_filter", "clip_box", "clip_path", "hatch", "hatch_linewidth", "hatchcolor",
                "path_effects", "sketch_params"}

_BAR_ALIASES = {"aa": "antialiased", "ec": "edgecolor", "fc": "facecolor", "ls": "linestyle", "lw": "linewidth"}

def _bar_numbers(v):
    """bar's x, heights, widths or bottoms as a list of numbers, integers kept when all are, as NumPy's array of them"""
    if isinstance(v, (int, float)):
        return [v]
    if hasattr(v, "tolist"):
        _object_elements(v)
        v = v.tolist()
    v = v if isinstance(v, (list, tuple)) else [v] if not hasattr(v, "__iter__") else list(v)
    v = [t.tolist() if hasattr(t, "dtype") and getattr(t, "ndim", 1) == 0 else t for t in v]  # (NumPy's numbers)
    if all(isinstance(t, int) for t in v):
        return [int(t) for t in v]
    return [_one_float(t) for t in v]


def _bar_colors(c):
    """bar's color= as a list of colors, cycled over the bars, as matplotlib's to_rgba_array reads it; none of them, no
    color"""
    if hasattr(c, "tolist") and getattr(c, "ndim", 0) >= 1 or type(c).__name__ in ("Series", "Index"):
        c = c.tolist()
    if isinstance(c, str) and c.lower() == "none":
        return []
    many = isinstance(c, (list, tuple)) and (not c or _color_list(c))
    try:
        for v in c if many else [c]:
            to_color(v)
            _to_rgba(v)
    except (ValueError, TypeError):
        raise ValueError("'facecolor' or 'color' argument must be a valid color or sequence of colors.") from None
    return list(c) if many else [c]


def _bar_sizes(d, at):
    """widths (or heights) d of bars standing at positions at, as matplotlib's _convert_dx gives them: the first
    position and each added, the position taken off again, with its rounding"""
    if not at or not d:
        return d
    x0 = next((v for v in at if math.isfinite(v)), at[0])
    return [(x0 + v) - x0 for v in d]


def _hist_boxes(edges, at, share, nx, k, bottoms, heights):
    """the (x, y, width, height) of a histogram's bars for dataset k of nx side by side, as matplotlib's hist and bar
    compute them, operation by operation: at, the part of a bin its bars stand at; share, the part of each bin they fill"""
    n = len(heights)
    bins = [edges[i + 1] - edges[i] for i in builtin_range(n)]
    widths, centres = [r * w / nx for r, w in zip(share, bins)], []
    for i, w in enumerate(bins):
        off = -0.5 * share[i] * w * (1 - 1 / nx) + at * w
        for _ in builtin_range(k):
            off += widths[i]
        centres.append(float(edges[i]) + off)
    widths = _bar_sizes(widths, centres)
    return [(c - w / 2, b, w, h) for c, w, b, h in zip(centres, widths, bottoms, _bar_sizes(heights, bottoms))]


def _bar_drawn(boxes):
    """(x, y, width, height) of each bar as it is drawn, a negative width or height turned round"""
    out = []
    for x, y, w, h in boxes:
        if not h >= 0:  # (a NaN: its corner NaN too)
            y, h = y + h, -h
        if not w >= 0:
            x, w = x + w, -w
        out.append((x, y, w, h))
    return out


def _from_data(data, v):
    """an argument as matplotlib's data= replaces it: a string that names an entry, that entry; else as it is"""
    if isinstance(v, str):
        try:
            return data[v]
        except Exception:
            pass
    return v


def _bar_check(kw, name, what="Rectangle", level=4):
    """the patch properties given to bars checked before anything is drawn: one matplotlib draws and this doesn't warns,
    an unknown one is matplotlib's AttributeError"""
    for k, v in kw.items():
        if k in _BAR_UNDRAWN:
            if v is not None:
                _not_drawn(name, k, level)
        elif k == "linestyle":
            _patches_mod()._check_ls(v)
        elif k not in _BAR_SILENT and k not in ("fill", "visible", "zorder"):
            raise AttributeError("%s.set() got an unexpected keyword argument %r" % (what, k))


def _bar_container(ax, prim, boxes, flat, face, edge, width, alpha, labels, values, label, props=None, angle=0.0):
    """The matplotlib.container.BarContainer of the bars prim draws, each a matplotlib.patches.Rectangle tied to its bar
    (matplotlib's Axes.bar, ported from Matplotlib 3.11.1, matplotlib License; NOTICE.md).  boxes: (x, y, width, height) of
    each as given, a negative height negative; face, edge, width: a list cycled over the bars (an empty list of colors
    'none', None the default); labels: the bars'; label: the container's."""
    from matplotlib.container import BarContainer, _Values
    from matplotlib.patches import Rectangle as _PRect
    props = props or {}
    made, bars = {}, []
    for i, box in enumerate(boxes):
        # (bars of one style made once, then copied: a histogram of thousands of bins)
        k = tuple(i % len(v) if v else 0 for v in (face, edge, width))
        proto = made.get(k)
        if proto is None:
            f, e, w = (v[j] if v else None for v, j in zip((face, edge, width), k))
            proto = made[k] = _PRect((0, 0), 1, 1, facecolor="none" if f is None else _rgba_or_none(f),
                                     edgecolor=None if edge is None else "none" if e is None else _rgba_or_none(e),
                                     linewidth=w, alpha=alpha, fill=props.get("fill", True),
                                     linestyle=props.get("linestyle"), angle=angle)
            proto.axes, proto._visible, proto._zorder = ax, props.get("visible", True), props.get("zorder")
            proto._clip_on = bool(props.get("clip_on", True))
            proto._np = ("_x", "_y", "_width", "_height")
        r = _PRect.__new__(_PRect)
        r.__dict__.update(proto.__dict__)
        r._x, r._y, r._width, r._height = box
        r._bar, r._label = (prim, i), labels[i] if labels else "_nolegend_"
        r._label_none = r._label is None
        bars.append(r)
    prim._bar_artists = list(bars)
    c = BarContainer(bars, datavalues=_Values(list(values)), orientation="horizontal" if flat else "vertical",
                     label=label)
    if not props.get("fill", True) or props.get("linestyle") is not None or not props.get("visible", True) or angle or \
            edge is None and any(p._edge_rc is not None for p in made.values()):
        prim.options["bar_styles"] = [_bar_style(r) for r in bars]
    if angle:
        # (turned bars count for the limits by their corners, as matplotlib's)
        prim._plotted_rects = [_box_of(r.get_verts()) if all(math.isfinite(float(v)) for v in box) else (math.nan,) * 4
                               for r, box in zip(bars, boxes)]
    return c


def _box_of(vs):
    """(x, y, width, height) of the box around some points"""
    xs, ys = [v[0] for v in vs], [v[1] for v in vs]
    return min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)


def _rgba_or_none(c):
    # (a color as a row of matplotlib's to_rgba_array: floats)
    if isinstance(c, str) and c.lower() == "none":
        return "none"
    return tuple(float(v) for v in _to_rgba(tuple(c) if isinstance(c, list) else c))


def _bar_style(r):
    """how a bar's Rectangle is drawn now"""
    o = _patch_prim(r, r._face_default).options
    turned = None
    if r.angle and all(math.isfinite(float(v)) for v in (r._x, r._y, r._width, r._height)):
        turned = _patch_prim(r, r._face_default)  # (drawn as the polygon it is)
        turned.options["thickness"] = abs(r.get_linewidth()) * PT
    return {"fill": o["color"] if o["fill"] else "none", "edge": o.get("edgecolor"), "width": r.get_linewidth() * PT,
            "alpha": r._alpha, "hidden": not r._visible, "dash": o.get("dash"), "dash_offset": o.get("dash_offset"),
            "zorder": r.get_zorder(), "turned": turned, "clip": r._clip_on}


def _bar_restyled(r):
    """a bar's Rectangle changed its style: the bars drawn each with their own from now on"""
    prim, i = r._bar
    styles = prim.options.get("bar_styles")
    if styles is None:
        # (a bar removed: any style, it is drawn no more)
        prim.options["bar_styles"] = [_bar_style(q if q is not None else r) for q in prim._bar_artists]
    else:
        styles[i] = _bar_style(r)
    # (cut at the Axes' edges as one if they all are; else each that is by itself)
    _clip([prim], all(s["clip"] for s, q in zip(prim.options["bar_styles"], prim._bar_artists) if q is not None))


def _bar_moved(r):
    """a bar's Rectangle changed its place or size: drawn there, the limits those of the bars as plotted"""
    prim, i = r._bar
    prim.__dict__.setdefault("_plotted_rects", list(prim.rects))
    prim.rects[i] = tuple(float(v) for v in _bar_drawn([[float(v) for v in (r._x, r._y, r._width, r._height)]])[0])
    if r.angle:
        _bar_restyled(r)


def _bar_removed(r):
    prim, i = r._bar
    prim.__dict__.setdefault("_plotted_rects", list(prim.rects))
    prim.rects[i] = (math.nan,) * 4  # (drawn as nothing)
    prim._bar_artists[i] = r._bar = None
    of = prim.__dict__.get("_sticky_of")
    if of is not None and r.axes is not None:
        # (its base no longer an edge the margins stop at, from the next autoscaling on, as matplotlib's; one again
        # when it is added back)
        r._sticky = of[0], of[1][i]
        r.axes.__dict__.setdefault("_unstuck", []).append(r._sticky)


def _unstick(ax, a):
    """the bases of the bars removed no longer edges where the a axis' margins stop"""
    left = []
    for name, v in ax._unstuck:
        held = ax._opts.get(name, [])
        if name[1] != a:
            left.append((name, v))
        elif v in held:
            held.remove(v)
    ax._unstuck = left


def _bar_swatch(r):
    """the legend's swatch of a bar: a rectangle of its style, as matplotlib's HandlerPatch"""
    p = _patch_prim(r, r._face_default)
    p.options.update(thickness=r.get_linewidth() * PT, linewidth=r.get_linewidth(), hidden=not r._visible)
    return p


def _bars_swatch(c):
    """the legend's swatch of a BarContainer: its first bar's, a default patch's without bars"""
    return _bar_swatch(c.patches[0] if len(c.patches) else _patches_mod().Rectangle((0, 0), 1, 1))


def has_text(v):
    """whether v (a value, a list, an array, rows of them) holds a string"""
    if isinstance(v, str):
        return True
    kind = getattr(getattr(v, "dtype", None), "kind", None)
    if kind is not None and kind not in "OUSTb":
        return False
    if kind is not None:
        v = v.tolist()
        if isinstance(v, str):
            return True
    return isinstance(v, (list, tuple)) and any(isinstance(t, str) or (isinstance(t, (list, tuple)) or hasattr(t, "dtype"))
                                                and has_text(t) for t in v)


def texts(v):
    """v, strings with numbers among them, as numpy's array of it holds them: the numbers as strings too"""
    if isinstance(v, str):
        return [v]
    if isinstance(v, (list, tuple)):
        import numpy as np
        try:
            t = np.asarray(v)
        except ValueError:
            return v
        if t.dtype.kind == "U":
            return t.tolist()
    return v


def _units(ax, a, names, line=False):
    """the categories of ax's a axis with those of names not there yet put after them: one list, for every Axes sharing the
    axis when it was made, as matplotlib's UnitData. An Axes that joined since, or was cleared, has none: a new list then,
    the lines of the others placed anew after its own; but bars, points or bins among the others stay where they are, and
    so does the list (matplotlib, which doesn't move them, labels them with the new categories). line: names are a line's"""
    k = "_" + a + "cats"
    cats = ax._opts.get(k)
    if cats is None:
        group = ax._group(a)
        cats = next((g._opts[k] for g in group if k in g._opts and k + "_fixed" in g._opts), None)
        if cats is None:
            cats = list(dict.fromkeys(names))
            for g in group:
                _place_lines(g, a, cats)
        for g in group:
            g._opts[k] = cats
    if not line:
        ax._opts[k + "_fixed"] = True
    _more(cats, names)
    return cats


def _more(cats, names):
    there = set(cats)
    cats.extend(v for v in dict.fromkeys(names) if v not in there)


def _place_lines(ax, a, cats):
    """ax's lines of strings at their places in cats, those not there put after them"""
    from matplotlib.pyplot import Line2D
    import numpy as np
    for p in ax._prims:
        given = p.__dict__.get("_%stext" % a)
        if given is None:
            continue
        names = np.asarray(texts(given)).ravel().tolist()
        _more(cats, names)
        at = {v: float(i) for i, v in enumerate(cats)}
        xs = [at[v] for v in names]
        if xs != np.asarray(p.__dict__.get(a + "s", ())).ravel().tolist():
            # (moved: automatic limits are made again, those set by hand stay)
            ax._request(a)
        for k in a + "s", "_%sdata" % a, "_%sgiven" % a:
            if k in p.__dict__:
                setattr(p, k, list(xs))
        for k in "bbox", "_plotted_xs", "_plotted_ys":
            p.__dict__.pop(k, None)
        p._proc = None
        Line2D(p)._restep()
        # (the data limits are of the lines where they are now)
        ax.__dict__.pop("_data_sum", None)


def join_categories(ax, a, other):
    """ax joins other's a axis, both having categories: other's for both, ax's own after them, if only lines are placed by
    one of the two lists (bars and points of both stay where they are, as in matplotlib)"""
    k = "_" + a + "cats"
    mine, cats = ax._opts.get(k), other._opts.get(k)
    if mine is None or cats is None or mine is cats:
        return
    group = ax._group(a)
    if any(k + "_fixed" in g._opts and g._opts.get(k) is mine for g in group):
        if any(k + "_fixed" in g._opts and g._opts.get(k) is cats for g in group):
            return
        mine, cats = cats, mine
    for g in group:
        if g._opts.get(k) is mine:
            g._opts[k] = cats
            _place_lines(g, a, cats)
    label_categories(other, a, cats)


def categories(ax, a, *values, line=False):
    """strings as positions on the a axis, as matplotlib's category units: 0, 1, ... in the order first seen on any Axes
    sharing it, its ticks theirs; a value that is no string among them its TypeError. values: each a string, a list, an array
    or rows of them; returns them so with the positions in place of the strings. line: a line's"""
    def plain(v):
        v = v.tolist() if hasattr(v, "tolist") else v
        return [plain(t) for t in v] if isinstance(v, (list, tuple)) else v
    values = [plain(v) for v in values]
    names = {}

    def seen(v):
        if isinstance(v, (list, tuple)):
            for t in v:
                seen(t)
        elif not isinstance(v, str):
            raise TypeError("'value' must be an instance of str or bytes, not a %s" % type(v).__name__)
        else:
            names[str(v)] = None
    for v in values:
        seen(v)
    cats = _units(ax, a, names, line)
    at = {v: float(i) for i, v in enumerate(cats)}

    def placed(v):
        return [placed(t) for t in v] if isinstance(v, (list, tuple)) else at[str(v)]
    label_categories(ax, a, cats)
    out = [placed(v) for v in values]
    return out[0] if len(out) == 1 else out


def label_categories(ax, a, cats=None):
    """ticks at 0, 1, ... labelled with the categories, on every Axes sharing the axis; ticks or labels set by hand stay,
    ticks without labels labelled with the category there, as matplotlib's category units (cats None: those there are)"""
    for g in ax._group(a):
        o, was = g._opts, g._opts.get("_" + a + "cats_made", (None, None))
        cs = cats if cats is not None else next(x._opts["_" + a + "cats"] for x in [g] + ax._group(a) if "_" + a + "cats" in x._opts)
        ticks, names = o.get(a + "ticks"), o.get(a + "ticklabels")
        made = [None, None]
        if ticks is None or ticks is was[0]:
            ticks = o[a + "ticks"] = made[0] = list(builtin_range(len(cs)))
        if o.get("_" + a + "fmt") is not None:
            # (labels set by hand: by position or by value, none at the other ticks, as matplotlib's formatters)
            o[a + "ticklabels"] = _format_ticks(o["_" + a + "fmt"], ticks)
            o.pop(a + "ticklabels_pos", None)
        elif names is None or names is was[1]:
            # (a tick's category, that of its position rounded)
            o[a + "ticklabels"] = made[1] = [cs[round(t)] if 0 <= round(t) < len(cs) else "" for t in ticks]
        elif len(names) < len(ticks):
            # (labels set by hand for fewer ticks: none at the new ones, as matplotlib's FixedFormatter)
            o[a + "ticklabels"] = list(names) + [""] * (len(ticks) - len(names))
        o["_" + a + "cats_made"] = tuple(made)


def bin_count(rule, sets, range, weights):
    """how many bins a rule by name ('auto', 'fd', 'sturges'...) makes of the datasets together, as numpy's
    histogram_bin_edges does under matplotlib's hist (the published rules, by the bin width each asks for)"""
    import numpy as np
    if rule not in ("stone", "auto", "doane", "fd", "rice", "scott", "sqrt", "sturges"):
        raise ValueError("%r is not a valid estimator for `bins`" % (rule,))
    if weights is not None:
        raise TypeError("Automated estimation of the number of bins is not supported for weighted data")
    if rule == "stone":
        raise NotImplementedError("bins='stone' is not supported by Sagebrush's matplotlib")
    x = np.concatenate([np.asarray(s).ravel() for s in sets])
    if range is not None:
        lo, hi = range
        if lo > hi:
            raise ValueError("max must be larger than min in range parameter.")
        x = x[(x >= lo) & (x <= hi)]
    elif x.dtype.kind == "f":
        x = x[~np.isnan(x)]
    n = int(x.size)
    if not n:
        return 1
    if x.dtype.kind == "b":
        if x.min() == x.max():
            return 1
        raise TypeError("numpy boolean subtract, the `-` operator, is not supported, use the bitwise_xor, the `^` operator, "
                        "or the logical_xor function instead.")
    least, most = float(x.min()), float(x.max())
    if range is None:
        lo, hi = least, most
    if not (math.isfinite(lo) and math.isfinite(hi)):
        raise ValueError("supplied range of [%s, %s] is not finite" % (lo, hi))
    if lo == hi:
        lo, hi = lo - 0.5, hi + 0.5
    whole = most - least

    def width(rule):
        if rule == "sqrt":
            return whole / math.sqrt(n)
        if rule == "sturges":
            return whole / (math.log2(n) + 1.0)
        if rule == "rice":
            return whole / (2.0 * n ** (1.0 / 3))
        if rule == "scott":
            return (24.0 * math.pi ** 0.5 / n) ** (1.0 / 3.0) * float(np.std(x))
        if rule == "fd":
            q = np.percentile(x, [75, 25])
            return 2.0 * float(q[0] - q[1]) * n ** (-1.0 / 3.0)
        if rule == "auto":
            return min(max(width("fd"), width("sqrt") / 2), width("sturges"))
        sigma = float(np.std(x)) if n > 2 else 0.0
        if not sigma > 0.0:
            return 0.0
        skew = float(np.mean(((x - np.mean(x)) / sigma) ** 3))
        return whole / (1.0 + math.log2(n) + math.log2(1.0 + abs(skew) / math.sqrt(6.0 * (n - 2) / ((n + 1.0) * (n + 3)))))
    w = width(rule)
    if x.dtype.kind in "iu" and 0 < w < 1:
        w = 1  # (whole numbers: no bin narrower than one)
    return int(math.ceil((hi - lo) / w)) if w else 1


def _hist_artist(p):
    """what hist returns for one dataset: its BarContainer, or its step's artist"""
    c = p.__dict__.get("_container")
    return _Artist(p, "container.BarContainer") if c is None else c


class _BarContainers(list):
    """hist's bars of several datasets: matplotlib's silent_list"""

    def __repr__(self):
        return "<a list of %d BarContainer objects>" % len(self) if self else "<an empty list>"


def bar_draw(self, flat, at, size, thick, base, align, color, label, edgecolor, tick_label, alpha, kw):
    # (matplotlib's Axes.bar, ported from Matplotlib 3.11.1, matplotlib License (NOTICE.md), whose barh is it turned:
    # at, the bars' positions; size, their lengths from base; thick, their thickness)
    from matplotlib.patches import _check_alpha
    data = kw.pop("data", None)
    if data is not None:
        # (data=: each argument that names one of its entries, that entry, as matplotlib's)
        at, size, thick, base, align, color, label, edgecolor, tick_label, alpha = (
            _from_data(data, v) for v in (at, size, thick, base, align, color, label, edgecolor, tick_label, alpha))
        kw = {k: _from_data(data, v) for k, v in kw.items()}
    for short, name in _BAR_ALIASES.items():
        if short in kw and (name in kw or name == "edgecolor" and edgecolor is not None):
            raise TypeError("Got both %r and %r, which are aliases of one another"
                            % ((short, name) if name in kw and list(kw).index(short) < list(kw).index(name)
                               else (name, short) if name in kw else (short, name)))
    kw, lw_iter = _lw_once(kw)
    kw = {_BAR_ALIASES.get(k, k): v for k, v in kw.items()}
    if edgecolor is None:
        edgecolor = kw.pop("edgecolor", None)
    kw.pop("edgecolor", None)
    face = kw.pop("facecolor", color)
    faces = _bar_colors(face if face is not None else self._color(None, True))
    lwv = kw.pop("linewidth", None)
    xerr, yerr, error_kw = kw.pop("xerr", None), kw.pop("yerr", None), dict(kw.pop("error_kw", None) or {})
    ecolor, capsize, log = kw.pop("ecolor", "k"), kw.pop("capsize", None), kw.pop("log", False)
    # (x, heights, widths and bottoms broadcast together, as numpy broadcasts them in matplotlib's bar: one of them for
    # several of another, a bar for each; none of one, no bars; other lengths its shape-mismatch error)
    # (categories are the positions as given, each a number, 0, 1, ..., in the order first seen, even with no
    # bars: matplotlib's category axis takes them)
    ats = [at] if isinstance(at, (int, float, str)) else list(at)
    a = "y" if flat else "x"
    # (those of the bars drawn before on this axis keep their places, new ones after them, as matplotlib's)
    named = any(isinstance(v, str) for v in ats)
    for v in ats if named else ():
        if not isinstance(v, str):
            raise TypeError("'value' must be an instance of str or bytes, not a %s" % type(v).__name__)
    cats = _units(self, a, ats) if named else None
    # (heights that are strings: categories of their own axis, as matplotlib's)
    if has_text(size):
        size = categories(self, "x" if flat else "y", size)
    ats = [float(cats.index(v)) for v in ats] if cats is not None else _bar_numbers(at if hasattr(at, "tolist") else ats)
    bases = _bar_numbers(0 if base is None else base)
    sizes = _bar_sizes(_bar_numbers(size), bases)
    thicks = _bar_numbers(thick)
    if cats is None:
        thicks = _bar_sizes(thicks, ats)
    args = [("x", bases), ("height", thicks), ("width", sizes), ("y", ats)] if flat else \
        [("x", ats), ("height", sizes), ("width", thicks), ("y", bases)]
    # (a list of edge widths is broadcast with them, as matplotlib's: one for every bar, or one each)
    lws = _lw_each(lwv)
    if lws is not None and not lw_iter:
        args.append(("linewidth", lws))
    sized = [(k, v) for k, v in args if len(v) != 1]
    # (each against the first that gave the shape, as numpy names the pair)
    for (k1, v1), (k2, v2) in ((sized[0], o) for o in sized[1:]):
        if len(v1) != len(v2):
            raise ValueError("shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between "
                             "'%s' with shape (%d,) and '%s' with shape (%d,)." % (k1, len(v1), k2, len(v2)))
    n = len(sized[0][1]) if sized else 1
    ats, sizes, thicks, bases = ([float(t) for t in v] if any(isinstance(t, float) for t in v) else v
                                 for v in (v * n if len(v) == 1 else v for v in (ats, sizes, thicks, bases)))
    several = not isinstance(label, str) and hasattr(label, "__iter__")
    labels = [str(v) if v is not None else None for v in label] if several else None
    if several and len(labels) != n:
        raise ValueError("number of labels (%d) does not match number of bars (%d)." % (len(labels), n))
    if align not in ("center", "edge"):
        raise ValueError("%r is not a valid value for align. Supported values are 'center', 'edge'" % (align,))
    # (everything refused before anything is drawn: a call that fails leaves no bar, label or limits; without bars
    # their properties are never read, as matplotlib's)
    angle = float(kw.pop("angle", 0.0))
    if n:
        _check_alpha(alpha)
        _bar_check(kw, "barh()" if flat else "bar()", level=5)
    if isinstance(edgecolor, str):
        try:
            to_color(edgecolor)
        except ValueError:
            raise ValueError("%r is not a valid color value." % edgecolor) from None
    edge = _bar_edges(edgecolor, {"linewidth": lwv} if lwv is not None else {}, alpha)
    spec = edgecolor
    if hasattr(spec, "tolist") and getattr(spec, "ndim", 0) >= 1:
        spec = spec.tolist()
    spec = None if spec is None else list(spec) if _color_list(spec) else [] if isinstance(spec, list) and not spec \
        else [spec]
    if tick_label is not None:
        # (matplotlib's bar: set_ticks with the labels, which replace any formatter there was)
        tick = [str(t) for t in ([tick_label] if isinstance(tick_label, str) else tick_label)]
        if len(tick) == 1:  # (one label for every bar, as matplotlib broadcasts it)
            tick = tick * n
        elif len(tick) != n:
            # (refused before the ticks, their labels or the view change: numpy's broadcast error, as matplotlib's)
            raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: "
                             "(%d,)  and requested shape (%d,)" % (len(tick), n))
    boxes = []
    for p, s, t, b in zip(ats, sizes, thicks, bases):
        p = p - t / 2 if align == "center" else p
        boxes.append((b, p, s, t) if flat else (p, b, t, s))
    cols = [to_color(c) for c in faces]
    if alpha is not None:
        cols = [_opaque(c) for c in cols]
    if log:
        self.set_xscale("log") if flat else self.set_yscale("log")
    prim = Rects(_bar_drawn(boxes), color=cols[0] if cols else "none", colors=cols if len(cols) > 1 else None,
                 label=None if several or label is None or str(label).startswith("_") else str(label), alpha=alpha,
                 legend_role="container", **edge)
    prim._mpl_bars = True
    if kw.get("zorder") is not None:
        prim.options["zorder"] = kw["zorder"]
    if cats is not None:
        label_categories(self, a, cats)
    self._opts.setdefault("_barsh" if flat else "_bars", True)
    # (each bar's base a sticky value, as matplotlib's bar sets sticky_edges)
    self._opts.setdefault("_xsticky" if flat else "_ysticky", []).extend(float(b) for b in bases)
    prim._sticky_of = "_xsticky" if flat else "_ysticky", [float(b) for b in bases]
    if "clip_on" in kw:
        _clip([prim], kw["clip_on"])
    self._add(prim, kw=kw)
    c = _bar_container(self, prim, boxes, flat, faces, spec, lws if lws else [_scalar_lw(lwv)], alpha, labels, sizes,
                       "_nolegend_" if several else label, kw, angle)
    if xerr is not None or yerr is not None:
        # (error bars at the bars' ends, as matplotlib's: drawn after them, over them)
        ends = [(x + w, y + 0.5 * h) if flat else (x + 0.5 * w, y + h) for x, y, w, h in boxes]
        error_kw = dict(error_kw)
        error_kw.setdefault("label", "_nolegend_")
        error_kw.setdefault("ecolor", ecolor)
        if capsize is not None:
            error_kw.setdefault("capsize", capsize)
        z = error_kw.pop("zorder", None)
        if z is None and kw.get("zorder") is not None:
            z = kw["zorder"] + 0.01
        if z is not None:
            error_kw["zorder"] = z
        # (error bars refused: the bars stay, without their container, as matplotlib's)
        c.errorbar = self.errorbar([e[0] for e in ends], [e[1] for e in ends], yerr=yerr, xerr=xerr, fmt="none",
                                   **error_kw)
    self._hold_container(c, prim)
    if tick_label is not None:
        self._set_ticks(a, ats, tick, {})
    return c
