"""Figure.tight_layout, as matplotlib 3.11 computes it (its _tight_layout.py): the subplot parameters that leave room
for each Axes' tick labels, axis labels and title, from the size those texts have in matplotlib's Agg renderer
(_text_metrics.py, DejaVu Sans). Imported by tight_layout only."""

import math

from matplotlib import _text_metrics as M

_INDEX = {u: i for i, u in enumerate(M.UNITS)}
# (by the size rounded: one that went through pixels and back, 11.999999999999998, is 12)
_SIZES = {round(k, 6): v for k, v in M.SIZES.items()}


def _units(s):
    """A text as the units it is measured in: its characters, with the ligatures matplotlib draws (ffi, ffl, ff, fi,
    fl) taken longest first."""
    out, i = [], 0
    while i < len(s):
        lig = next((L for L in M.LIGATURES if s.startswith(L, i)), None) if s[i] == "f" else None
        out.append(lig or s[i])
        i += len(lig) if lig else 1
    return out


_POWERS = {round(k, 6): v for k, v in M.POWERS.items()}


def text_metrics(s, size, dpi):
    """(width, ascent, descent) in pixels of one line of text, as matplotlib's Agg renderer measures it
    (get_text_width_height_descent): the sum of its characters' (and ligatures') hinted advances and the kerning
    between them, and the highest and lowest ink. At a size and dpi the table doesn't have, the 10 pt metrics scaled,
    which are within a pixel or so; a character it doesn't have is measured as a digit."""
    key = round(size * dpi / M.DPI, 6)
    table = _SIZES.get(key)
    # (a size the table has: its own, as the formula for kerning was checked at; 11.999999999999998 is 12)
    ppem = (key if table is not None else size * dpi / M.DPI) * M.DPI / 72.0
    w, a, d, prev = 0, None, None, None
    for u in _units(s):
        i = _INDEX.get(u)
        if table is not None and i is not None:
            adv, asc, des = table[0][i] * 64, table[1][i], table[2][i]
        else:
            # (a size the table lacks: the unit at 10 pt, scaled; a character it lacks: as '0', the typical digit)
            k, ten, j = ppem / (10.0 * M.DPI / 72.0), M.SIZES[10.0], _INDEX["0"] if i is None else i
            adv, asc, des = round(ten[0][j] * 64 * k), round(ten[1][j] * k), round(ten[2][j] * k)
        if prev is not None:
            kv = table[3].get((prev, u)) if table is not None else None
            w += kv if kv is not None else round(M.KERN.get(prev + u, 0) * ppem * 64 / M.UPM)
        w += adv
        a = asc if a is None else max(a, asc)
        d = des if d is None else max(d, des)
        prev = u
    return w / 64.0, (a or 0) / 64.0, (d or 0) / 64.0


def _line_extents(s, size, dpi):
    """(width, ascent, descent) of a text's box as matplotlib 3.11's Text._get_layout makes it with linespacing
    'normal': every line at least the font's typographic ascent and descent (and, with more than one line, half its
    line gap above and below each)."""
    scale = size * dpi / 72.0 / M.UPM
    min_a, min_d = M.TYPO_ASCENT * scale, -M.TYPO_DESCENT * scale
    lines = s.split("\n")
    gap = M.TYPO_LINEGAP * scale if len(lines) > 1 else 0.0
    width, total, a = 0.0, 0.0, None
    for line in lines:
        w, la, ld = _measure(line, size, dpi) if line else (0.0, 0.0, 0.0)
        la, ld = max(la, min_a) + gap / 2, max(ld, min_d) + gap / 2
        if a is None:
            a = la
        width = max(width, w)
        total += la + ld
        d = ld
    return width, a, total - a, d


def _measure(line, size, dpi):
    """A line's (width, ascent, descent): as text_metrics, or for mathtext (an even number of unescaped $, as
    matplotlib's Text decides it) a log axis's tick label 10^k as matplotlib's mathtext lays it out, any other near
    enough, measured as its letters without the markup."""
    n = line.count("$") - line.count("\\$")
    if not (n > 0 and n % 2 == 0):
        # (not mathtext: its escaped dollars measured as dollars, as matplotlib's _preprocess_math gives them)
        return text_metrics(line.replace("\\$", "$"), size, dpi)
    import re
    m = re.match(r"^\$\\mathdefault\{10\^\{([-\u2212]?\d+)\}\}\$$", line)
    key = round(size * dpi / M.DPI, 6)
    if m and key in _POWERS and -30 <= int(m.group(1).replace("\u2212", "-")) <= 30:
        a, d, widths = _POWERS[key]
        return float(widths[int(m.group(1).replace("\u2212", "-")) + 30]), a / 64.0, d / 64.0
    return text_metrics(re.sub(r"\\mathdefault|\\mathrm|[{}^_$\\]", "", line), size, dpi)


def text_box(s, size, dpi, x, y, ha, va, rotation=0.0, mode="default"):
    """The box (x0, y0, x1, y1) in pixels, y up, of text s placed at (x, y) as matplotlib places a Text (its
    _get_layout): None for no text."""
    if not s:
        return None
    width, a, below, d = _line_extents(s, size, dpi)
    # the unrotated box: x from 0 to width, y from -(a + below) to 0; matplotlib's baseline is the last line's,
    # its distance from the top (the whole height less the last line's descent)
    h = a + below
    baseline = h - d
    corners = [(0.0, -h), (0.0, 0.0), (width, 0.0), (width, -h)]
    th = math.radians(rotation)
    c, sn = math.cos(th), math.sin(th)
    rot = lambda p: (c * p[0] - sn * p[1], sn * p[0] + c * p[1])
    rc = [rot(p) for p in corners]
    xs, ys = [p[0] for p in rc], [p[1] for p in rc]
    xmin, xmax, ymin, ymax = min(xs), max(xs), min(ys), max(ys)
    if mode != "anchor":
        ox = xmin if ha == "left" else xmax if ha == "right" else (xmin + xmax) / 2
        oy = (ymin if va == "bottom" else ymax if va == "top" else (ymin + ymax) / 2 if va == "center"
              else ymin + d if va == "baseline" else ymin + (ymax - ymin) - baseline / 2)
    else:
        ox = 0.0 if ha == "left" else width if ha == "right" else width / 2
        oy = (-h if va == "bottom" else 0.0 if va == "top" else -h / 2 if va == "center"
              else -baseline if va == "baseline" else -baseline / 2)
        ox, oy = rot((ox, oy))
    return (x + xmin - ox, y + ymin - oy, x + xmax - ox, y + ymax - oy)


def _union(boxes):
    boxes = [b for b in boxes if b is not None]
    if not boxes:
        return None
    return (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))


def _sized(b):
    return b is not None and b[2] - b[0] > 0 and b[3] - b[1] > 0


def _tick_boxes(ticks, size, dpi, place, ha, va, rot, mode="default"):
    """The boxes of tick labels [(position, text)], each placed at place(position): an empty label its point (as
    matplotlib's Text.get_window_extent, at any angle); a label turned a non-finite angle none (its box is nan)."""
    out = []
    for p, t in ticks:
        x, y = place(p)
        if t and not math.isfinite(rot):
            continue
        out.append(text_box(t, size, dpi, x, y, ha, va, rot, mode) or (x, y, x, y))
    return out


def axes_tight_bbox(ax, dpi):
    """An Axes' tight box for layout (matplotlib's _get_tightbbox_for_layout_only), in pixels, y up, from `ax`: a
    dict of its box, its drawn ticks and their labels, its axis labels and titles, and their sizes in points (see
    _tight_input in tight_layout()). Axis labels and titles count by their height only (one pixel wide), as
    matplotlib's layout counts them."""
    x0, y0, x1, y1 = ax["box"]
    pt = dpi / 72.0
    out = [(x0, y0, x1, y1)]
    if ax["axison"]:
        # spines with ticks reach out by the ticks' length (Spine.get_window_extent); a spine without is a line
        sp = {}
        # (and with minor ticks drawn, by theirs too: matplotlib's spine counts one drawn tick of each kind; ticks
        # turned off (left=False) reach out by nothing, ticks inward (direction 'in') by nothing, 'inout' by half)
        reach = lambda a: max([ax[a + k + "_len"] * ax.get(a + k + "_out", 1.0) * pt for k in ("tick", "minor")
                               if ax.get(a + k + "s") and ax[a + k + "_len"] > 0 and ax.get(a + k + "_marks", True)] or [0.0])
        # (a tick label's distance from the axes: its pad and the part of its tick outside, matplotlib's
        # Tick.get_tick_padding)
        dist = lambda a, k: (ax[a + k + "_len"] * ax.get(a + k + "_out", 1.0) + ax[a + k + "_pad"]) * pt
        tx, ty = reach("x"), reach("y")
        sp["bottom"] = (x0, y0 - tx, x1, y0)
        # (the y axis on the right (a twin's, yright): its ticks, tick labels and label right of the axes, the label
        # read upwards, its top towards the axes, as matplotlib's label position 'right')
        right = ax.get("yright", False)
        side = "right" if right else "left"
        sp[side] = (x1, y0, x1 + ty, y1) if right else (x0 - ty, y0, x0, y1)
        for name in ("bottom", side):
            if ax["spines"].get(name, True) and _sized(sp[name]):
                out.append(sp[name])
        # x: the tick labels under the axes, centered on their ticks; the label under them (and the bottom spine)
        # (an empty label is its point, as matplotlib's Text.get_window_extent: it moves the axis label, and is
        # no extent of its own)
        size, ya = ax["xtick_size"], y0 - dist("x", "tick")
        xl = _tick_boxes(ax["xticks"], size, dpi, lambda p: (p, ya), "center", "top", ax["xrot"]) if ax["xtick_labels"] else []
        # (the minor ticks' labels too, at their own distance, size, alignment and angle: matplotlib's layout counts
        # every drawn tick's label, major and minor)
        if ax.get("xminors") and ax.get("xminor_labels"):
            ya = y0 - dist("x", "minor")
            xl += _tick_boxes(ax["xminors"], ax.get("xminor_size", size), dpi, lambda p: (p, ya), ax.get("xminor_ha") or "center",
                              "top", ax["xminor_rot"], ax.get("xminor_mode", "default"))
        boxes = [b for b in xl if _sized(b)]
        if ax["xlabel"]:
            below = _union(xl + [sp["bottom"]])[1]
            b = text_box(ax["xlabel"], ax["xlabel_size"], dpi, (x0 + x1) / 2, below - ax["xlabelpad"] * pt, "center", "top")
            if _sized(b):
                cx = (b[0] + b[2]) / 2 - 0.5
                boxes.append((cx, b[1], cx + 1.0, b[3]))
        # y: the tick labels left of the axes; the label left of them (and the left spine), turned a quarter (or all
        # right of the axes, yright)
        size = ax["ytick_size"]
        xa = x1 + dist("y", "tick") if right else x0 - dist("y", "tick")
        yl = _tick_boxes(ax["yticks"], size, dpi, lambda p: (xa, p), "left" if right else "right", "center_baseline",
                         ax["yrot"]) if ax["ytick_labels"] else []
        if ax.get("yminors") and ax.get("yminor_labels"):
            xm = x1 + dist("y", "minor") if right else x0 - dist("y", "minor")
            yl += _tick_boxes(ax["yminors"], ax.get("yminor_size", size), dpi, lambda p: (xm, p),
                              ax.get("yminor_ha") or ("left" if right else "right"), "center_baseline", ax["yminor_rot"],
                              ax.get("yminor_mode", "default"))
        ybox = [b for b in yl if _sized(b)]
        if ax["ylabel"] and right:
            edge = _union(yl + [sp["right"]])[2]
            b = text_box(ax["ylabel"], ax["ylabel_size"], dpi, edge + ax["ylabelpad"] * pt, (y0 + y1) / 2, "center", "top", 90.0, "anchor")
            if _sized(b):
                cy = (b[1] + b[3]) / 2 - 0.5
                ybox.append((b[0], cy, b[2], cy + 1.0))
        elif ax["ylabel"]:
            left = _union(yl + [sp["left"]])[0]
            b = text_box(ax["ylabel"], ax["ylabel_size"], dpi, left - ax["ylabelpad"] * pt, (y0 + y1) / 2, "center", "bottom", 90.0, "anchor")
            if _sized(b):
                cy = (b[1] + b[3]) / 2 - 0.5
                ybox.append((b[0], cy, b[2], cy + 1.0))
        out.extend(b for b in (_union(boxes), _union(ybox)) if b is not None)
    for text, loc, size in ax["titles"]:
        x = {"left": x0, "right": x1}.get(loc, (x0 + x1) / 2)
        b = text_box(text, size, dpi, x, y1 + ax["titlepad"] * pt, {"left": "left", "right": "right"}.get(loc, "center"), "baseline")
        if b is not None and b[2] - b[0] > 0:
            cx = (b[0] + b[2]) / 2 - 0.5
            out.append((cx, b[1], cx + 1.0, b[3]))
    return _union(b for b in out if b[2] - b[0] != 0 or b[3] - b[1] != 0)


def auto_adjust_subplotpars(fig_w, fig_h, dpi, shape, cells, pad=1.08, h_pad=None, w_pad=None, rect=None,
                            font_size=10.0, suptitle_height=None):
    """matplotlib's _auto_adjust_subplotpars: the subplot parameters (a dict, or None with the reason why not) from
    the grid shape (rows, cols) and its cells [(rowspan, colspan, cell box in figure fractions (x0, y0, x1, y1),
    tight box in pixels or None)], spans as (start, stop). fig_w, fig_h in inches."""
    rows, cols = shape
    pad_inch = pad * font_size / 72.0
    vpad_inch = h_pad * font_size / 72.0 if h_pad is not None else pad_inch
    hpad_inch = w_pad * font_size / 72.0 if w_pad is not None else pad_inch
    if rect is None:
        margin_left = margin_bottom = margin_right = margin_top = None
    else:
        margin_left, margin_bottom, _right, _top = rect
        margin_right = 1 - _right if _right else None
        margin_top = 1 - _top if _top else None
    vspaces = [[0.0] * cols for _ in range(rows + 1)]
    hspaces = [[0.0] * (cols + 1) for _ in range(rows)]
    W, H = fig_w * dpi, fig_h * dpi
    for (rs, cs, ab, tb) in cells:
        if tb is None:
            continue
        tight = (tb[0] / W, tb[1] / H, tb[2] / W, tb[3] / H)
        for r in range(rs[0], rs[1]):
            hspaces[r][cs[0]] += ab[0] - tight[0]
            hspaces[r][cs[1]] += tight[2] - ab[2]
        for c in range(cs[0], cs[1]):
            vspaces[rs[0]][c] += tight[3] - ab[3]
            vspaces[rs[1]][c] += ab[1] - tight[1]
    if not margin_left:
        margin_left = max(max(r[0] for r in hspaces), 0) + pad_inch / fig_w
    if not margin_right:
        margin_right = max(max(r[-1] for r in hspaces), 0) + pad_inch / fig_w
    if not margin_top:
        margin_top = max(max(vspaces[0]), 0) + pad_inch / fig_h
        if suptitle_height is not None:
            margin_top += suptitle_height + pad_inch / fig_h
    if not margin_bottom:
        margin_bottom = max(max(vspaces[-1]), 0) + pad_inch / fig_h
    if margin_left + margin_right >= 1:
        return None, ("Tight layout not applied. The left and right margins cannot be made large enough to "
                      "accommodate all Axes decorations.")
    if margin_bottom + margin_top >= 1:
        return None, ("Tight layout not applied. The bottom and top margins cannot be made large enough to "
                      "accommodate all Axes decorations.")
    kwargs = dict(left=margin_left, right=1 - margin_right, bottom=margin_bottom, top=1 - margin_top)
    if cols > 1:
        hspace = max(v for r in hspaces for v in r[1:-1]) + hpad_inch / fig_w
        h_axes = (1 - margin_right - margin_left - hspace * (cols - 1)) / cols
        if h_axes < 0:
            return None, "Tight layout not applied. tight_layout cannot make Axes width small enough to accommodate all Axes decorations"
        kwargs["wspace"] = hspace / h_axes
    if rows > 1:
        vspace = max(v for r in vspaces[1:-1] for v in r) + vpad_inch / fig_h
        v_axes = (1 - margin_top - margin_bottom - vspace * (rows - 1)) / rows
        if v_axes < 0:
            return None, "Tight layout not applied. tight_layout cannot make Axes height small enough to accommodate all Axes decorations."
        kwargs["hspace"] = vspace / v_axes
    return kwargs, None


def _pt(px):
    from matplotlib.pyplot import PT
    return px / PT


def _drawn_ticks(ax, a, box, minor=False):
    """The ticks matplotlib draws on axis a (those in the view, its _update_ticks), as (pixel position, label): the
    major ones, or minor=True the minor ones (those not at a major tick, as get_minorticklocs)."""
    from matplotlib._axes_geometry import ticklabels
    lo, hi = ax.get_xlim() if a == "x" else ax.get_ylim()
    log = (ax.get_xscale() if a == "x" else ax.get_yscale()) == "log"
    f = math.log10 if log else (lambda v: v)
    try:
        tlo, thi = f(lo), f(hi)
    except ValueError:
        return []
    p0, p1 = (box[0], box[2]) if a == "x" else (box[1], box[3])
    vmin, vmax = min(tlo, thi), max(tlo, thi)
    tol = (vmax - vmin) * 1e-10
    out = []
    ticks = zip(*ax._minor_ticks(a)) if minor else ((t._v, t.get_text()) for t in ticklabels(ax, a))
    for tv, text in ticks:
        try:
            v = f(tv)
        except ValueError:
            continue
        if vmin - tol <= v <= vmax + tol and thi != tlo:
            out.append((p0 + (v - tlo) / (thi - tlo) * (p1 - p0), text))
    return out


def _layout_input(ax, dpi):
    """What axes_tight_bbox needs of a pyplot Axes, in matplotlib's terms (sizes in points)."""
    from matplotlib import rcParams
    from matplotlib._axes_geometry import position
    W, H = ax.figure._size
    p = position(ax)
    box = (p.x0 * W * dpi, p.y0 * H * dpi, p.x1 * W * dpi, p.y1 * H * dpi)
    o, sizes = ax._opts, ax._style["_sizes"]
    # (each axis's own sizes, as set_xlabel, set_ylabel and tick_params(axis=) give them; else the defaults)
    xtick, ytick = (_pt(o.get("_%stick_size" % a, sizes["tick_size"])) for a in ("x", "y"))
    xlabel, ylabel = (_pt(o.get("_%slabel_size" % a, sizes["label_size"])) for a in ("x", "y"))
    title = o.get("title")
    # (a twin (twinx): its x axis not shown, its y axis on the right, as matplotlib's)
    twin = ax.__dict__.get("_twin_host") is not None
    # (tick labels turned a non-finite angle (nan, inf: nan mod 360) are left out, as matplotlib's layout leaves them,
    # and the axis label it places from their (nan) boxes with them)
    xrot, yrot = (float(o.get(a + "tick_rotation") or 0) % 360 for a in ("x", "y"))
    xticks, yticks = [] if twin else _drawn_ticks(ax, "x", box), _drawn_ticks(ax, "y", box)
    # (the minor ticks drawn, their labels shown (labelleft=False, which='minor' hides them) and turned their own way)
    xmrot, ymrot = (float(o.get("_" + a + "minor_rotation") or 0) % 360 for a in ("x", "y"))
    xminors, yminors = [] if twin else _drawn_ticks(ax, "x", box, True), _drawn_ticks(ax, "y", box, True)
    # (the minor labels shown: as labelleft/labelbottom set them, else as rc had them when the Axes was made (a
    # twin's on the right always), unless set_[xy]ticks(minor=True, visible=False) hid their text)
    xmt, ymt = (o.get("_%sminor_text" % a) or {} for a in ("x", "y"))
    shown = lambda a, text: text.get("visible", True) and (
        o[a + "minor_labels"] if o.get(a + "minor_labels") is not None else (twin and a == "y") or _tick_params(ax, a, "minor", twin)[4])
    lost = lambda a, rot, ticks, k="tick_labels": o.get(a + k, True) is not False and not math.isfinite(rot) and any(t for _, t in ticks)
    lost_either = lambda a, rot, ticks, mrot, minors: lost(a, rot, ticks) or (shown(a, xmt if a == "x" else ymt)
                                                                               and lost(a, mrot, minors, "minor_labels"))
    out = dict(
        box=box, axison=o.get("axes", True) is not False, yright=twin,
        xticks=xticks, yticks=yticks,
        xtick_labels=o.get("xtick_labels", True) is not False,
        ytick_labels=o.get("ytick_labels", True) is not False,
        xtick_size=xtick, ytick_size=ytick,
        xrot=xrot, yrot=yrot,
        xminors=xminors, yminors=yminors,
        xminor_labels=shown("x", xmt), yminor_labels=shown("y", ymt),
        xminor_rot=xmrot, yminor_rot=ymrot,
        xlabel="" if twin or lost_either("x", xrot, xticks, xmrot, xminors) else o.get("xlabel") or "",
        ylabel="" if lost_either("y", yrot, yticks, ymrot, yminors) else o.get("ylabel") or "", xlabel_size=xlabel, ylabel_size=ylabel,
        xlabelpad=float(rcParams["axes.labelpad"]),
        ylabelpad=_pt(o["ylabel_pad"]) if o.get("ylabel_pad") is not None else float(rcParams["axes.labelpad"]),
        titles=[(title, "center", _pt(o.get("title_size", sizes["title_size"])))] if title else [],
        titlepad=float(o["_title_pad"]) if o.get("_title_pad") is not None else float(rcParams["axes.titlepad"]), spines={})
    # (each kind's tick length, pad, the part outside (direction) and whether drawn on the labels' side)
    for a in ("x", "y"):
        for kind, k in (("major", "tick"), ("minor", "minor")):
            out[a + k + "_len"], out[a + k + "_pad"], out[a + k + "_out"], out[a + k + "_marks"], _ = _tick_params(ax, a, kind, twin)
    # (the minor labels' own text properties, set_[xy]ticks(minor=True, fontsize=, ha=, rotation_mode=) or
    # tick_params(which='minor', labelsize=))
    # (their size their own: tick_params(which='major', labelsize=) leaves it at the Axes' default)
    for a, text in (("x", xmt), ("y", ymt)):
        out[a + "minor_size"] = _pt(text["size"] if text.get("size") is not None else sizes["tick_size"])
        if text.get("ha") is not None:
            out[a + "minor_ha"] = text["ha"]
        if text.get("mode") is not None:
            out[a + "minor_mode"] = "anchor" if text["mode"] == "anchor" else "default"
    return out


def _tick_params(ax, a, kind, twin):
    """(length, pad, the part of the length outside the axes, whether drawn on the side of the labels, whether its labels
    are shown by default) of axis a's ticks of a kind: as tick_params set them, else as rc had them when the Axes was
    made (Axes._style). A twin's y ticks are on the right, drawn there."""
    from matplotlib import rcParams
    side = "right" if twin and a == "y" else "bottom" if a == "x" else "left"
    st = (ax._style.get("_ticks") or {}).get(a, {}).get(kind) or {
        "length": float(rcParams["%stick.%s.size" % (a, kind)]), "pad": float(rcParams["%stick.%s.pad" % (a, kind)]),
        "direction": rcParams["%stick.direction" % a], side: True, "label": True}
    tp = ax._opts.get("_%s%s_tp" % (a, kind)) or {}
    out = {"in": 0.0, "inout": 0.5}.get(tp.get("direction", st["direction"]), 1.0)
    marks = tp.get(side, True if side == "right" else st[side])
    return tp.get("length", st["length"]), tp.get("pad", st["pad"]), out, marks, st["label"]


def tight_layout(fig, pad=1.08, h_pad=None, w_pad=None, rect=None):
    """matplotlib's Figure.tight_layout (get_tight_layout_figure, then subplots_adjust): for the Axes on the
    figure's grid of subplots. Axes added at a position of their own (add_axes) aren't laid out, with matplotlib's
    warning. A figure whose Axes come from a GridSpec, or with colorbars, keeps its subplot parameters (tight_layout
    isn't computed for those here)."""
    import warnings
    from matplotlib import rcParams
    from matplotlib._axes_geometry import _uses_grid, _cell
    axes = [ax for ax in fig.axes if getattr(ax, "_cb_of", None) is None]
    if any(getattr(ax, "_cbs", None) or getattr(ax, "_cb_of", None) is not None for ax in fig.axes):
        return
    grid = [ax for ax in axes if _uses_grid(ax)]
    others = [ax for ax in axes if not _uses_grid(ax)]
    if any(getattr(ax, "_bounds", None) is None for ax in others):
        return  # (a GridSpec's Axes)
    if others:
        warnings.warn("This figure includes Axes that are not compatible with tight_layout, so results might be incorrect.",
                      UserWarning, stacklevel=3)
    if not grid:
        return
    for ax in fig.axes:
        ax._apply_aspect()
    dpi = fig.dpi
    shapes = {ax._grid for ax in grid}
    rows = max(r for r, _ in shapes)
    cols = max(c for _, c in shapes)
    cells = {}
    for ax in grid:
        nr, nc = ax._grid
        if rows % nr or cols % nc:
            warnings.warn("tight_layout not applied: number of %s in subplot specifications must be multiples of one "
                          "another." % ("rows" if rows % nr else "columns"), UserWarning, stacklevel=3)
            return
        x, y, w, h = ax._rect
        r0, c0 = min(nr - 1, int(round(y * nr))), min(nc - 1, int(round(x * nc)))
        key = (nr, nc, r0, c0)
        dr, dc = rows // nr, cols // nc
        if key not in cells:
            cb = _cell(ax)
            cells[key] = [(r0 * dr, (r0 + 1) * dr), (c0 * dc, (c0 + 1) * dc), (cb.x0, cb.y0, cb.x1, cb.y1), []]
        cells[key][3].append(axes_tight_bbox(_layout_input(ax, dpi), dpi))
    cells = [(rs, cs, ab, _union(tbs)) for rs, cs, ab, tbs in cells.values()]
    W, H = fig._size
    sup = None
    if fig._suptitle:
        from matplotlib.pyplot import _rc_size, _size_px
        given = getattr(fig, "_suptitle_size", None)
        size = _pt(_size_px(given, 12) if given is not None else _rc_size("figure.titlesize", "large"))
        b = text_box(fig._suptitle, size, dpi, 0.0, 0.0, "center", "top")
        sup = (b[3] - b[1]) / (H * dpi) if b else None
    font = float(rcParams["font.size"])
    kw, why = auto_adjust_subplotpars(W, H, dpi, (rows, cols), cells, pad, h_pad, w_pad, None, font, sup)
    if kw is not None and rect is not None:
        left, bottom, right, top = rect
        if left is not None:
            left += kw["left"]
        if bottom is not None:
            bottom += kw["bottom"]
        if right is not None:
            right -= 1 - kw["right"]
        if top is not None:
            top -= 1 - kw["top"]
        kw, why = auto_adjust_subplotpars(W, H, dpi, (rows, cols), cells, pad, h_pad, w_pad, (left, bottom, right, top), font, sup)
    if kw is None:
        warnings.warn(why, UserWarning, stacklevel=3)
        return
    fig.subplots_adjust(**kw)
