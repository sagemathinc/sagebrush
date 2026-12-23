"""The geometry of pyplot's Axes, as matplotlib 3.11.1 computes it: the
position (a Bbox), the aspect applied ('box' and 'datalim'), the view set
ticks widen, and the tick labels.  Imported by those methods only, so a
plot that uses none of them doesn't load it."""

import math

from matplotlib import rcParams
from matplotlib.transforms import Bbox


def subplot_params(fig):
    """A figure's subplot parameters (left, right, bottom, top, wspace, hspace): those subplots_adjust or
    tight_layout set, else rcParams' as they were when it was made, as matplotlib's SubplotParams."""
    sp = (getattr(fig, "_subplotpars", None) or getattr(fig, "_subplotpars0", None)) if fig is not None else None
    if sp is None:
        sp = {k: float(rcParams["figure.subplot." + k]) for k in ("left", "right", "bottom", "top", "wspace", "hspace")}
    return sp


def grid_bbox(nrows, ncols, row, col, pars=None):
    """The Bbox of cell (row, col) of an nrows x ncols grid of subplots, by
    matplotlib's GridSpec arithmetic (the figure's subplot parameters, pars:
    those subplots_adjust set, or rcParams' when it was made; else
    rcParams'; the same sums in the same order, so the same floats)."""
    sp = lambda k: float(pars[k]) if pars else float(rcParams["figure.subplot." + k])
    left, right, bottom, top = sp("left"), sp("right"), sp("bottom"), sp("top")
    wspace, hspace = sp("wspace"), sp("hspace")

    def cells(total, n, space):
        cell = total / (n + space * (n - 1))
        sep = space * cell
        norm = cell * n / n
        acc, out = 0.0, []
        for i, step in enumerate([0.0, norm] + [sep, norm] * (n - 1)):
            acc = acc + step if i else step
            out.append(acc)
        return out[0::2], out[1::2]
    t0, t1 = cells(top - bottom, nrows, hspace)
    l0, l1 = cells(right - left, ncols, wspace)
    return Bbox([[left + l0[col], top - t1[row]], [left + l1[col], top - t0[row]]])


def _uses_grid(ax, bounds=True):
    """whether an Axes is placed by its grid (the subplot parameters); bounds=False: whether it was before
    set_position gave it a box (its grid cell kept)"""
    if not bounds and getattr(ax, "_bounds", None) is not None:
        kept = getattr(ax, "_grid_cell", None)
        return getattr(ax, "_grid", None) is not None and kept is not None and (not kept[1] or "_ss" in ax.__dict__)
    # (one on a GridSpec's cells, _ss its SubplotSpec, is drawn in its exact box, which those cells give it)
    return getattr(ax, "_grid", None) is not None and ("_ss" in ax.__dict__ or not ax._opts.get("exact")) \
        and getattr(ax, "_bounds", None) is None


def _unaspected(ax):
    """An Axes given a box: that box is its own until its aspect is applied to it (drawn, or its position read)."""
    ax.__dict__.pop("_active", None)
    if ax.__dict__.get("_square") is not None:
        ax._square = None  # (a 3-D one's)


def back_to_cell(ax):
    """An Axes on a grid put back where its cell is now, a position set on it before gone. A colorbar made with
    use_gridspec=False stays where it was made, its parent in the whole cell, as matplotlib's."""
    if "_ss" in ax.__dict__:
        ax._ss._place(ax)  # (first: spacing that leaves no room raises here, the Axes as it was)
    for g in getattr(ax, "_cbs", None) or ():
        if g.get("frozen") is not None:
            g["released"] = True
        g["cell"] = ax.__dict__.get("_ss_box")
    for c in ax.figure.axes if getattr(ax, "_cbs", None) else ():
        # (a colorbar placed again with it: its whole box until its own aspect is applied)
        owner = getattr(c, "_cb_of", None)
        if owner is not None and owner[0] is ax and ax._cbs[owner[1]].get("frozen") is None:
            c._cb_drawn = False
    _unaspected(ax)
    cell = getattr(ax, "_grid_cell", None)
    if cell is not None:
        ax._bounds = ax._grid_cell = None
        if "_ss" not in ax.__dict__ or getattr(ax, "_cbs", None):
            ax._rect = cell[0]
        if cell[1]:
            ax._opts["exact"] = cell[1]
        else:
            ax._opts.pop("exact", None)


def _cell(ax, bounds=True):
    """The box an Axes was given, before any colorbar's room was taken from
    it: the bounds given (unless bounds=False: the box its grid or rect
    gives it), its grid cell (the subplot parameters), or the rect (one made
    outside a grid)."""
    if bounds and getattr(ax, "_bounds", None) is not None:
        return Bbox.from_bounds(*ax._bounds)
    rect = getattr(ax, "_cb_rect", None) or ax._rect
    grid = _uses_grid(ax, bounds)
    if not bounds and getattr(ax, "_bounds", None) is not None:
        # (the box before set_position: its grid cell, kept, or the rect it had)
        kept = getattr(ax, "_grid_cell", None)
        rect = getattr(ax, "_cb_rect", None) or (kept[0] if kept else rect)
    if not grid:
        l, t, w, h = rect
        return Bbox.from_bounds(l, 1 - t - h, w, h)
    if "_ss" in ax.__dict__:
        return ax._ss_box
    nrows, ncols = ax._grid
    x, y = rect[0], rect[1]
    fig = ax.figure
    return grid_bbox(nrows, ncols, min(nrows - 1, int(round(y * nrows))), min(ncols - 1, int(round(x * ncols))),
                     getattr(fig, "_subplotpars", None) or getattr(fig, "_subplotpars0", None))


def _cumsum(ratios, space, total):
    """GridSpec.get_grid_positions' cumulative sums, for one direction."""
    n = len(ratios)
    cell = total / (n + space * (n - 1))
    sep = space * cell
    norm = cell * n / sum(ratios)
    acc, out = 0.0, []
    for i, step in enumerate([v for k, r in enumerate(ratios) for v in (0.0 if k == 0 else sep, r * norm)]):
        acc = acc + step if i else step
        out.append(acc)
    return out[0::2], out[1::2]


def _subgrid(pb, hr, wr, hspace, wspace, rows, cols):
    """The Bbox of rows x cols of a GridSpecFromSubplotSpec in the box pb."""
    t0, t1 = _cumsum(hr, hspace, pb.y1 - pb.y0)
    l0, l1 = _cumsum(wr, wspace, pb.x1 - pb.x0)
    return Bbox.from_extents(min(pb.x0 + l0[c] for c in cols), min(pb.y1 - t1[r] for r in rows),
                             max(pb.x0 + l1[c] for c in cols), max(pb.y1 - t0[r] for r in rows))


def _split(pb, xy, fr):
    """Bbox.splitx / splity: the boxes between the fractions fr."""
    x0, y0, x1, y1 = pb.x0, pb.y0, pb.x1, pb.y1
    f = [0, *fr, 1]
    if xy == "x":
        w = x1 - x0
        return [Bbox([[x0 + a * w, y0], [x0 + b * w, y1]]) for a, b in zip(f[:-1], f[1:])]
    h = y1 - y0
    return [Bbox([[x0, y0 + a * h], [x1, y0 + b * h]]) for a, b in zip(f[:-1], f[1:])]


def _anchored(b, c, container):
    """Bbox.anchored(c, container), c a (cx, cy) fraction."""
    l, bt, w, h = container.x0, container.y0, container.width, container.height
    L, B, W, H = b.x0, b.y0, b.width, b.height
    dx, dy = (l + c[0] * (w - W)) - L, (bt + c[1] * (h - H)) - B
    return Bbox([[b.x0 + dx, b.y0 + dy], [b.x1 + dx, b.y1 + dy]])


def _shrunk_to_aspect(pb, box_aspect, fig_aspect):
    w, h = pb.width, pb.height
    H = w * box_aspect / fig_aspect
    if H <= h:
        W = w
    else:
        W = h * fig_aspect / box_aspect
        H = h
    return Bbox([[pb.x0, pb.y0], [pb.x0 + W, pb.y0 + H]])


def _colorbar_split(pb, g, grid):
    """(the parent's box, the colorbar's box) for a colorbar taking its room
    from pb: matplotlib's make_axes_gridspec for a parent in a grid, its
    make_axes otherwise (one parent)."""
    loc, f, s, pad, a = g["location"], g["fraction"], g["shrink"], g["pad"], g["anchor"]
    if grid:
        wh = 2 * pad / (1 - pad)
        if loc in ("left", "right"):
            hr = [(1 - a[1]) * (1 - s), s, a[1] * (1 - s)]
            wr = [f, 1 - f - pad] if loc == "left" else [1 - f - pad, f]
            m, c = (1, 0) if loc == "left" else (0, 1)
            return _subgrid(pb, hr, wr, 0, wh, [0, 1, 2], [m]), _subgrid(pb, hr, wr, 0, wh, [1], [c])
        wr = [a[0] * (1 - s), s, (1 - a[0]) * (1 - s)]
        hr = [f, 1 - f - pad] if loc == "top" else [1 - f - pad, f]
        m, c = (1, 0) if loc == "top" else (0, 1)
        return _subgrid(pb, hr, wr, wh, 0, [m], [0, 1, 2]), _subgrid(pb, hr, wr, wh, 0, [c], [1])
    if loc in ("left", "right"):
        pbcb, _, pb1 = _split(pb, "x", (f, f + pad)) if loc == "left" else _split(pb, "x", (1 - f - pad, 1 - f))[::-1]
        pbcb = _anchored(Bbox([[pbcb.x0, pbcb.y0], [pbcb.x0 + pbcb.width, pbcb.y0 + s * pbcb.height]]), a, pbcb)
    else:
        pbcb, _, pb1 = _split(pb, "y", (f, f + pad)) if loc == "bottom" else _split(pb, "y", (1 - f - pad, 1 - f))[::-1]
        pbcb = _anchored(Bbox([[pbcb.x0, pbcb.y0], [pbcb.x0 + s * pbcb.width, pbcb.y0 + pbcb.height]]), a, pbcb)
    # (the parent moved by BboxTransform(pb, pb1), as matplotlib moves it)
    xs, ys = pb1.width / pb.width, pb1.height / pb.height
    tx, ty = -pb.x0 * xs + pb1.x0, -pb.y0 * ys + pb1.y0
    return Bbox([[pb.x0 * xs + tx, pb.y0 * ys + ty], [pb.x1 * xs + tx, pb.y1 * ys + ty]]), pbcb


def extend_ends(ax, extend, vertical):
    """(lower, upper): whether a colorbar's extension is at its axes' start (bottom or left) and end, as matplotlib's
    _extend_lower/_extend_upper: an inverted long axis has its 'max' extension at the start"""
    # (its view's direction from the limits set (a colorbar's always are; inverting swaps them), or the invert flag:
    # not its panel, which asks this box for its tick space)
    first, last = ("max", "min") if extend_inverted(ax, vertical) else ("min", "max")
    return extend in ("both", first), extend in ("both", last)


def extend_inverted(ax, vertical):
    """whether a colorbar's long axis is inverted (its limits set high to low, or the invert flag)"""
    a = "y" if vertical else "x"
    lo, hi = ax._opts.get(a + "min"), ax._opts.get(a + "max")
    return lo > hi if lo is not None and hi is not None else bool(ax._opts.get(a + "invert"))


def extend_box(ax, pb, extend, vertical, frac=(0.05, 0.05)):
    """(box, n): a colorbar's box shortened along its length by n = 1 + 0.05 for each extension, the start one's room
    before it, as matplotlib's _ColorbarAxesLocator (none: the box as it is, its view not read)"""
    if extend in (None, "neither"):
        return pb, 1
    lower, upper = extend_ends(ax, extend, vertical)
    # (extendfrac's first length at the start end (bottom, left), its second at the far end, whichever way the axis
    # runs, as matplotlib's _ColorbarAxesLocator)
    lo_f, hi_f = frac
    n = 1 + lo_f * lower + hi_f * upper
    if n == 1:
        return pb, n
    off = lo_f * lower / n
    if vertical:
        y0 = pb.y0 + off * pb.height
        return Bbox([[pb.x0, y0], [pb.x1, y0 + pb.height / n]]), n
    x0 = pb.x0 + off * pb.width
    return Bbox([[x0, pb.y0], [x0 + pb.width / n, pb.y1]]), n


def root(ax):
    # (a twin's (twinx) place its host's, as matplotlib's twinned Axes)
    while "_twin_host" in ax.__dict__:
        ax = ax._twin_host
    return ax


def position(ax, original=False):
    """Axes.get_position: from the bounds given, the subplot parameters, or
    the rect (one made outside a grid), less the room colorbars took from
    it (a colorbar's own: its share of that room); then, as matplotlib's
    apply_aspect, shrunk to a colorbar's box aspect, or with an aspect and
    adjustable 'box' to the data's shape, and placed by its anchor."""
    ax = root(ax)
    owner = getattr(ax, "_cb_of", None)
    parent, k = owner if owner else (ax, None)
    cbs = getattr(parent, "_cbs", [])
    # (a box set with set_position after colorbars took their room: that box, theirs taken already, as matplotlib's;
    # a colorbar's own box from the parent's cell as it was)
    before = getattr(parent, "_bounds_cbs", 0) if getattr(parent, "_bounds", None) is not None else 0
    pb = _cell(parent, bounds=k is None or k >= before)
    if k is not None and cbs[k].get("cell") is not None and _uses_grid(parent, k >= before):
        pb = cbs[k]["cell"]  # (the GridSpec's cell as it was when this colorbar was placed)
    for i, g in enumerate(cbs if k is None else cbs[:k + 1]):
        if k is None and i < before:
            continue
        frozen = g.get("frozen")
        if frozen is not None and g.get("released"):
            # (use_gridspec=False: the colorbar placed once, in the box it was made in, as matplotlib's make_axes;
            # the parent back in its own box when subplots_adjust moves it)
            if i == k:
                cb = _colorbar_split(frozen, g, False)[1]
            continue
        pb, cb = _colorbar_split(pb, g, _uses_grid(parent, k is None or k >= before) and g.get("use_gridspec", True))
    if k is not None:
        pb = cb
        if getattr(ax, "_bounds", None) is not None:
            # (a colorbar's axes moved with set_position: that box, its aspect still applied)
            pb = Bbox.from_bounds(*ax._bounds)
    if original:
        return pb
    ax._check_twins()
    fig_aspect = ax.figure._size[1] / ax.figure._size[0]
    if k is not None:  # (a colorbar's axes: its box aspect, at its anchor, once drawn)
        g = cbs[k]
        if not getattr(ax, "_cb_drawn", False):
            return pb
        box_aspect = g["aspect"] if g["location"] in ("left", "right") else 1 / g["aspect"]
        # (its extensions, extend=: the box shorter along its length by 1 + 0.05 for each, the lower one's room
        # below or left of it, and its box aspect with it, as matplotlib's _ColorbarAxesLocator)
        vertical = g["location"] in ("left", "right")
        pb, n = extend_box(ax, pb, g.get("extend"), vertical, g.get("extendfrac", (0.05, 0.05)))
        box_aspect = box_aspect / n if vertical else box_aspect * n
        return _anchored(_shrunk_to_aspect(pb, box_aspect, fig_aspect), g["anchor"], pb)
    if getattr(ax, "_cb_extend", None):
        # (an explicit cax's extensions: its box shortened alike, its aspect its own)
        extend, vertical, frac = ax._cb_extend
        return extend_box(ax, pb, extend, vertical, frac)[0]
    # (the last colorbar's panchor; panchor=False keeps the one before it, as matplotlib leaves the anchor alone; else
    # set_anchor's)
    anchor = next((g["panchor"] for g in reversed(cbs) if g["panchor"] is not False), ax._anchor_xy() or (0.5, 0.5))
    ar = ax._opts.get("aspect_ratio")
    if ar is None or ax.get_adjustable() != "box":
        if ax.__dict__.get("_box_aspect") is not None:
            return _anchored(_shrunk_to_aspect(pb, ax._box_aspect, fig_aspect), anchor, pb)
        return pb
    (x0, x1), (y0, y1) = ax._xlim(), ax._ylim()
    tx = math.log10 if ax.get_xscale() == "log" else (lambda v: v)
    ty = math.log10 if ax.get_yscale() == "log" else (lambda v: v)
    xsize, ysize = abs(tx(x1) - tx(x0)), abs(ty(y1) - ty(y0))
    if not (xsize > 0 and ysize > 0):
        return pb
    box_aspect = float(ar) * (ysize / xsize)
    return _anchored(_shrunk_to_aspect(pb, box_aspect, fig_aspect), anchor, pb)


# (matplotlib's _normalize_location_orientation)
_CB_LOCATIONS = {"left": ((1.0, 0.5), (0.0, 0.5), 0.10), "right": ((0.0, 0.5), (1.0, 0.5), 0.05),
                 "top": ((0.5, 0.0), (0.5, 1.0), 0.05), "bottom": ((0.5, 1.0), (0.5, 0.0), 0.15)}


def checked_location(location, orientation=None, places=(None, "left", "right", "top", "bottom")):
    """a colorbar's location= and orientation= checked, as matplotlib's _api.getitem_checked"""
    for name, v, known in (("orientation", orientation, (None, "vertical", "horizontal")), ("location", location, places)):
        if v not in known:
            raise ValueError("%r is not a valid value for %s. Supported values are %s"
                             % (v, name, ", ".join(repr(k) for k in known)))


def colorbar_geometry(kw):
    """The make_axes arguments of fig.colorbar(...), as matplotlib reads them."""
    location, orientation = kw.get("location"), kw.get("orientation")
    if location is None:
        location = {None: "right", "vertical": "right", "horizontal": "bottom"}.get(orientation, orientation)
    checked_location(location, orientation, ("left", "right", "top", "bottom"))
    anchor, panchor, pad = _CB_LOCATIONS[location]
    if orientation is not None and orientation != ("vertical" if location in ("left", "right") else "horizontal"):
        raise TypeError("location and orientation are mutually exclusive")
    return dict(location=location, fraction=float(kw.get("fraction", 0.15)), shrink=float(kw.get("shrink", 1.0)),
                aspect=float(kw.get("aspect", 20)), pad=float(kw.get("pad", pad)),
                anchor=tuple(kw.get("anchor", anchor)), panchor=kw.get("panchor", panchor), extend="neither",
                extendfrac=_extendfrac(kw.get("extendfrac")), use_gridspec=bool(kw.get("use_gridspec", True)))


def _extendfrac(f):
    """(lower, upper): a colorbar's extendfrac, as fractions of its interior's length; 0.05 each by default (and for
    'auto', which matplotlib sizes from the boundaries: a continuous bar's default)"""
    if f is None:
        return (0.05, 0.05)
    if isinstance(f, str):
        # ('auto': one boundary interval, as matplotlib's for a continuous bar, its colormap's N boundaries: 1/256 of
        # its interior; set by the colorbar from its mappable)
        return "auto"
    try:
        lo, hi = f
    except TypeError:
        lo = hi = f
    return (float(lo), float(hi))


def _scale(ax, a):
    """(forward, inverse) of an axis' scale, as its transform: log10 for 'log'"""
    if (ax.get_xscale() if a == "x" else ax.get_yscale()) == "log":
        return math.log10, (lambda v: 10.0 ** v)
    return (lambda v: v), (lambda v: v)


def apply_aspect(ax):
    """matplotlib's apply_aspect for adjustable 'datalim', as the figure is
    drawn: one pair of limits moved so that the data's aspect fills the
    Axes box (the y pair or the x pair, by matplotlib's margins rule), in
    the axes' scales (a log axis in decades), and kept, as its set_ybound
    keeps it; fixed limits move with its warning."""
    from _graphics import Panel
    # (the data limits: an image's extent too when it has no pixels (hidden for that), as matplotlib's dataLim)
    bb = Panel([p for p in ax._prims if not p.options.get("hidden") or p.kind == "image"]).data_bbox()
    (fx, ix), (fy, iy) = _scale(ax, "x"), _scale(ax, "y")
    try:
        (x0, x1), (y0, y1) = [fx(v) for v in ax._xlim()], [fy(v) for v in ax._ylim()]
    except ValueError:  # (limits at or below 0 on a log axis)
        return
    pos = position(ax, original=ax.__dict__.get("_box_aspect") is None)  # (the box a box aspect leaves)
    fig_aspect = ax.figure._size[1] / ax.figure._size[0]
    data_ratio = fig_aspect * (pos.height / pos.width) / float(ax._opts["aspect_ratio"])
    xmin, xmax, ymin, ymax = min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1)
    xsize, ysize = max(abs(xmax - xmin), 1e-30), max(abs(ymax - ymin), 1e-30)
    y_expander = data_ratio * xsize / ysize - 1
    if abs(y_expander) < 0.005:
        return
    # (both axes shared: matplotlib's error once a limit would have to move, with data or without)
    if len(ax._group("x")) > 1 and len(ax._group("y")) > 1:
        raise RuntimeError("set_aspect(..., adjustable='datalim') or axis('equal') are not allowed when both axes are "
                           "shared.  Try set_aspect(..., adjustable='box').")
    if bb is None or None in bb:
        return
    # (the data, as matplotlib's log transform takes it: at or below 0 is
    # clipped to -1000)
    clip = lambda f, v: -1000.0 if f is math.log10 and v <= 0 else f(v)
    dx0, dx1, dy0, dy1 = clip(fx, bb[0]), clip(fx, bb[1]), clip(fy, bb[2]), clip(fy, bb[3])
    xr, yr = 1.05 * (dx1 - dx0), 1.05 * (dy1 - dy0)
    xmarg, ymarg = xsize - xr, ysize - yr
    Ysize, Xsize = data_ratio * xsize, ysize / data_ratio
    Xmarg, Ymarg = Xsize - xr, Ysize - yr
    # (a shared axis is not the one moved: both shared refused, as matplotlib's)
    shared_x, shared_y = len(ax._group("x")) > 1, len(ax._group("y")) > 1
    if shared_x and shared_y:
        raise RuntimeError("set_aspect(..., adjustable='datalim') or axis('equal') are not allowed when both axes are "
                           "shared.  Try set_aspect(..., adjustable='box').")
    if shared_y:
        adjust_y = False
    else:
        if xmarg > 0 and ymarg > 0:
            adjy = (Ymarg > 0 and y_expander < 0) or (Xmarg < 0 and y_expander > 0)
        else:
            adjy = y_expander > 0
        adjust_y = shared_x or adjy
    a, c, half, inv, back = ("y", 0.5 * (ymin + ymax), Ysize / 2.0, y1 < y0, iy) if adjust_y else ("x", 0.5 * (xmin + xmax), Xsize / 2.0, x1 < x0, ix)
    try:
        new = (back(c + half), back(c - half)) if inv else (back(c - half), back(c + half))
    except OverflowError:  # (a decade past the largest float)
        raise ValueError("Axis limits cannot be NaN or Inf") from None
    if not all(math.isfinite(v) for v in new):
        raise ValueError("Axis limits cannot be NaN or Inf")
    if ax._opts.get(a + "min") is not None or ax._opts.get(a + "max") is not None:
        import sys
        sys.stderr.write("Ignoring fixed %s limits to fulfill fixed data aspect with adjustable data limits.\n" % a)
        ax._opts[a + "min"], ax._opts[a + "max"] = new
    else:
        ax._opts["_" + a + "view"] = new
    ax._sync(a)


def ticks_view(ax, a, ticks):
    """matplotlib's set_ticks: the view widened, now, to take in the ticks
    (never narrowed; its direction kept).  Limits that were set are
    widened; an autoscaled view is widened until new data, a set_xlim or
    autoscale() scales it again."""
    if not ticks:
        return
    lo, hi = ax._xlim() if a == "x" else ax._ylim()
    inv = hi < lo
    vlo, vhi = (hi, lo) if inv else (lo, hi)
    nlo, nhi = min(vlo, min(ticks)), max(vhi, max(ticks))
    if (nlo, nhi) == (vlo, vhi):
        return
    new = (nhi, nlo) if inv else (nlo, nhi)
    if ax._opts.get(a + "min") is not None or ax._opts.get(a + "max") is not None:
        ax._opts[a + "min"], ax._opts[a + "max"] = new
        ax._opts.pop(a + "invert", None)
    else:
        ax._opts["_" + a + "view"] = new


class TickText:
    """A tick label, as matplotlib's Text: get_text(), get_position(),
    get_rotation()."""

    def __init__(self, v, text, rotation, axis, far=False):
        # (far: the label on the far side, labeltop or labelright alone: at 1 across the axis, as matplotlib's label2)
        self._v, self._text, self._rot, self._axis, self._far = float(v), str(text), float(rotation), axis, far

    def get_text(self):
        return self._text

    def get_position(self):
        return (self._v, 1 if self._far else 0) if self._axis == "x" else (1 if self._far else 0, self._v)

    def get_rotation(self):
        return self._rot

    def __repr__(self):
        x, y = self.get_position()
        return "Text(%r, %r, %r)" % (x, y, self._text)


def _log_decades(vmin, vmax, n_request):
    """The decades matplotlib's LogLocator (base 10) ticks between vmin and
    vmax, n_request of them at most (its tick_values: a stride over the
    decades, and one just outside each end)."""
    efmin, efmax = math.log10(vmin), math.log10(vmax)
    emin, emax = math.ceil(efmin), math.floor(efmax)
    n_avail = emax - emin + 1
    stride = n_avail // (n_request + 1) + 1
    n_request = min(n_request, math.ceil(n_avail / stride))
    if n_request == 0:  # (no tick inside: two just outside)
        return [emin - 1, emax + 1]
    if n_request == 1:  # (one near the middle)
        mid = round((efmin + efmax) / 2)
        stride = max(mid - (emin - 1), (emax + 1) - mid)
        return [mid - stride, mid, mid + stride]
    stride = (n_avail - 1) // (n_request - 1)
    if stride < n_avail / n_request:
        stride = n_avail // n_request
    olo = max(n_avail - stride * n_request, 0)
    ohi = min(n_avail - stride * (n_request - 1), stride)
    offset = (-emin) % stride
    if not olo <= offset < ohi:
        offset = olo
    return list(range(emin + offset - stride, emax + stride + 1, stride))


def _tick_space(ax, a):
    """matplotlib's Axis.get_tick_space: how many tick labels fit along the
    axis (its length in points over 3 label sizes for x, 2 for y), 2 to 9."""
    from matplotlib.pyplot import _size_px, PT
    p = position(ax)
    w, h = ax.figure._size
    length = (p.width * w if a == "x" else p.height * h) * 72
    # (the axis's own label size, tick_params(labelsize=)'s, else rcParams')
    size = (ax._opts.get("_%stick_size" % a) or _size_px(rcParams.get(a + "tick.labelsize", "medium"), 10)) / PT
    return max(2, min(9, int(math.floor(length / (size * (3 if a == "x" else 2))))))


def ticklabels(ax, a):
    """The tick labels as matplotlib lists them: its locator's ticks (those
    just outside the view too), or the ticks set, with their texts (its
    formatter's, or the labels set) and rotation."""
    import re
    from _graphics import mpl_ticks, _mpl_labels
    p = ax._panel()
    xlo, xhi, ylo, yhi, xlog, ylog = p.ranges(500, 400)
    lo, hi, log = (xlo, xhi, xlog) if a == "x" else (ylo, yhi, ylog)
    pos, labs = ax._opts.get(a + "ticks"), ax._opts.get(a + "ticklabels")
    bins = (p.options.get("tick_bins") or {}).get(a)
    seq = None
    if pos is None and bins and not log:
        pos = mpl_ticks(min(lo, hi), max(lo, hi), bins)
        # (labels set without ticks: by position among the locator's, as matplotlib's FixedFormatter)
        seq = ax._opts.get(a + "ticklabels_pos")
        if seq is not None:
            labs = [seq[i] if i < len(seq) else "" for i in range(len(pos))]
    if pos is None and log and min(lo, hi) > 0:
        # (matplotlib's LogLocator and LogFormatterSciNotation: decades, as 10^k)
        ks = _log_decades(min(lo, hi), max(lo, hi), _tick_space(ax, a))
        pos, texts = [10.0 ** k for k in ks], ["$\\mathdefault{10^{%d}}$" % k for k in ks]
        # (labels set without ticks: by position among the locator's, as matplotlib's FixedFormatter)
        seq = ax._opts.get(a + "ticklabels_pos")
        if seq is not None:
            texts = [seq[i] if i < len(seq) else "" for i in range(len(pos))]
    elif pos is None:
        pairs = p.ticks(lo, hi, log, None, None, 5, a)
        pos, texts = [v for v, _ in pairs], [re.sub(r"<[^>]*>", "", str(t)) for _, t in pairs]
    elif labs is not None:
        texts = list(labs)
    elif log:
        # (matplotlib's LogFormatterSciNotation for the ticks set)
        from _graphics import _mpl_log_format
        texts = _mpl_log_format(pos, lo, hi)
    else:
        texts = _mpl_labels(pos, lo, hi)
    strfmt = ax._opts.get(a + "tick_strfmt")
    if strfmt is not None and labs is None and seq is None:
        # (a colorbar's format=: its formatter's labels for the ticks, set or the locator's)
        from _graphics import _strfmt_labels
        texts = _strfmt_labels(strfmt, pos)
    rot = float(ax._opts.get(a + "tick_rotation") or 0)
    # (labeltop alone: the labels matplotlib lists are those above, at y=1)
    far = a == "x" and ax._opts.get("xtick_labels") is False and bool(ax._opts.get("_xtick_labels_other"))
    return [TickText(v, t, rot, a, far) for v, t in zip(pos, texts)]


def ticks_now(ax, a):
    """(locs, labels), as plt.xticks() returns them: the ticks as given (their
    numpy type), or the locator's."""
    import numpy as np
    labels = ticklabels(ax, a)
    given = ax._opts.get("_" + a + "ticks_given")
    return np.asarray(given if given is not None else [t._v for t in labels]), labels


class FigureCanvas:
    """A figure's canvas: draw() lays it out as saving it does (the aspects
    applied, the tables' cells placed), get_width_height() its size in pixels."""

    def __init__(self, figure):
        self.figure = figure

    def draw(self):
        for ax in self.figure.axes:
            # (drawn: a pending autoscale taken and the limits read, as matplotlib's draw does: a later join has nothing
            # of theirs pending)
            ax._xlim()
            ax._ylim()
            ax._apply_aspect()
            for p in ax._prims:
                if p.kind == "table" and p.table.get_visible():
                    p.table._update_positions()  # (its cells laid out, as matplotlib's draw lays them out)
            # (a 3-D collection's colors projected again, as matplotlib's draw projects them)
            for art in getattr(ax, "_art3d", ()):
                if hasattr(art, "_project"):
                    art._project()
            # (and the collections' zorder, far to near, as matplotlib's computed_zorder sets it when drawing)
            if hasattr(ax, "_draw_order"):
                ax._draw_order()
        # (each line's processed data made again, as matplotlib's draw does)
        recache = getattr(self.figure, "_recache_lines", None)
        if recache is not None:
            recache()

    def draw_idle(self):
        self.draw()

    def flush_events(self):
        pass

    def get_width_height(self, physical=False):
        w, h = self.figure._size
        return (int(round(w * self.figure.dpi)), int(round(h * self.figure.dpi)))


def set_aspect(ax, aspect, adjustable=None):
    """Axes.set_aspect: 'auto', 'equal' (1.0) or a number, y units per x unit
    on screen; adjustable 'box' (matplotlib's default: the limits stay, the
    Axes box takes their shape) or 'datalim' (a pair of limits moves as the
    figure is drawn)."""
    if adjustable is not None:
        set_adjustable(ax, adjustable)
    if isinstance(aspect, str) and aspect == "auto":
        ax._opts.pop("aspect_ratio", None)
        return
    a = 1.0 if isinstance(aspect, str) and aspect == "equal" else float(aspect)
    if not (a > 0 and math.isfinite(a)):
        raise ValueError("aspect must be finite and positive ")
    ax._opts["aspect_ratio"] = a


def set_adjustable(ax, adjustable):
    if adjustable not in ("box", "datalim"):
        raise ValueError("%r is not a valid value for adjustable. Supported values are 'box', 'datalim'" % (adjustable,))
    ax._opts["_adjustable"] = adjustable


def autoscale(ax, enable, axis, tight=None):
    """Axes.autoscale: on (the limits from the data again, in the axis's
    current direction) or off (the current limits kept); None leaves it on or
    off as it is (and both axes, as matplotlib's, whatever axis says);
    tight=True: that axis's margins 0 first, as matplotlib's.
    An axis shared with other Axes changes for all of them; one without data
    keeps its view, as matplotlib's autoscale_view."""
    # (autoscaling again gives matplotlib's once-per-autoscale warnings again, of the axes autoscaled)
    from matplotlib.pyplot import _unwarn
    if enable is not None and not enable:
        # (the flags alone, the view the last one read, as matplotlib's; tight not read)
        for a in ("x", "y"):
            if axis in ("both", a):
                ax._set_autoscale(a, False)
        return
    for a in ("x", "y"):
        if axis in ("both", a) or enable is None:
            ax._keep_view(a)
    _unwarn(ax, "xy" if axis == "both" or enable is None else axis)
    # (the views as they are before tight changes the margins: a view autoscaled with them is still the view; which
    # of them only autoscaling made and nothing has read, before reading them)
    # (tight is set before the views are read: a view still pending is computed lazily in matplotlib, so with the
    # _tight given here (no rounding to the ticks or decades))
    if tight is not None:
        ax._opts["_tight"] = bool(tight)
    auto_made = {a: ax._opts.get("_" + a + "view_auto") for a in ("x", "y")}
    # (the views without a read, which matplotlib's autoscale doesn't make: an autoscale pending on either axis stays
    # pending, for its next reader to make by its own margins and flag)
    views = {a: ax._view_now(a) for a in ("x", "y") if axis in ("both", a) or enable is None}
    for a in ("x", "y"):
        # (enable None: both axes, whatever axis says, as matplotlib's)
        if axis not in ("both", a) and enable is not None:
            continue
        group = ax._group(a)
        if tight:
            # (this Axes' margin, as matplotlib's; a shared axis autoscales with the margins of the Axes that asked)
            ax._opts[a + "margin"] = 0.0
        if tight is not None:
            ax._opts["_tight"] = bool(tight)  # (matplotlib's _tight: no rounding of the view to its ticks)
        ax._request(a)
        for g in group:
            g.__dict__["_mfrom_" + a] = ax
        if enable is None and ax._opts.get("_" + a + "fixed"):
            continue
        if (enable or enable is None) and any(g._opts.get("_" + a + "fixed") for g in group if g is not ax):
            # (another Axes sharing the axis keeps its limits: this one autoscales again, and the view is autoscaled
            # when first read, by the Axes read, as matplotlib's lazy autoscale_view)
            for k in ("_" + a + "fixed", "_" + a + "off", "_" + a + "auto_kept"):
                ax._opts.pop(k, None)
            # (the view it shows now held, not limits set, as matplotlib's viewLim with autoscaling on: autoscaled
            # again by the first Axes to read it after new data if that one autoscales, else kept)
            lo, hi = ax._opts.pop(a + "min", None), ax._opts.pop(a + "max", None)
            if lo is not None or hi is not None or ax._opts.get("_" + a + "view") is None:
                lo, hi = ax.__dict__.get("_viewat_" + a, views[a])
                ax._opts[a + "invert"] = bool(hi < lo)
                ax._opts["_" + a + "view"] = (min(lo, hi), max(lo, hi))
                ax._opts.pop("_" + a + "view_auto", None)
            for g in group:
                g._opts["_" + a + "stale"] = True
            continue
        if enable or enable is None:
            # (no Axes sharing the axis keeps its limits now: an autoscale put off for one that did is this one)
            for g in group:
                g._opts.pop("_" + a + "stale", None)
            # (an inverted axis stays inverted, as matplotlib's autoscale_view keeps the direction)
            lo, hi = views[a]
            # (a view only autoscaling made, never set: matplotlib computes it once, lazily, so with tight's margins;
            # a log axis's was made when its scale was set, as matplotlib's set_xscale autoscales it then)
            unset = auto_made[a] or (
                ax._opts.get("_" + a + "view") is None and ax._opts.get(a + "min") is None
                and ax._opts.get(a + "max") is None and ax._opts.get(a + "scale") != "log"
                and not ax._opts.get(a + "invert"))
            for k in (a + "min", a + "max", "_" + a + "view", "_" + a + "fixed", "_" + a + "view_auto", "_" + a + "off",
                      "_" + a + "auto_kept"):
                ax._opts.pop(k, None)
            ax._opts[a + "invert"] = bool(hi < lo)
            if not ax._has_data(a):
                # (no data: a view set before kept, as matplotlib's mutated viewLim; the initial 0 to 1, or a view
                # only this autoscaling made, autoscaled from nothing finite: -0.05 to 0.05 and the margins, a view
                # that stays one autoscaling made, as matplotlib computes it once, lazily)
                if (lo, hi) == (0.0, 1.0) or unset:
                    from _graphics import _mpl_autoscale
                    m = ax._opts.get(a + "margin")
                    lo, hi = _mpl_autoscale(None, None, ax._opts.get("margins", 0.05) if m is None else m, (), True)
                    ax._opts[a + "invert"] = False
                    ax._opts["_" + a + "view_auto"] = True
                ax._opts["_" + a + "view"] = (min(lo, hi), max(lo, hi))
        ax._sync(a)


def set_position(ax, pos):
    """Axes.set_position: [left, bottom, width, height] or a Bbox, in figure
    coordinates (kept as given: no float lost)."""
    if hasattr(pos, "bounds") and hasattr(pos, "x0"):
        l, b, w, h = (float(v) for v in pos.bounds)
    else:
        l, b, w, h = (float(v) for v in pos)
    ax = root(ax)
    # (a grid subplot's cell kept, so subplots_adjust can put it back there, as matplotlib's does)
    if getattr(ax, "_grid", None) is not None and getattr(ax, "_grid_cell", None) is None:
        ax._grid_cell = (ax._rect, ax._opts.get("exact"))
    ax._rect = (l, 1 - b - h, w, h)
    ax._bounds = (l, b, w, h)
    # (the colorbars made before: their room taken from the box this replaces)
    ax._bounds_cbs = len(getattr(ax, "_cbs", []))
    ax._opts["exact"] = True
    _unaspected(ax)


def _autoscale_now(ax, a):
    """the a axis autoscaled again from its data, in its current direction, for the whole group sharing it (the
    view a stale autoscale request leaves to its first reader)"""
    lo, hi = ax._opts.get(a + "min"), ax._opts.get(a + "max")
    inverted = lo is not None and hi is not None and hi < lo
    for g in ax._group(a):
        for k in (a + "min", a + "max", "_" + a + "view", "_" + a + "view_auto"):
            g._opts.pop(k, None)
        if inverted:
            g._opts[a + "invert"] = True
    ax._sync(a)
