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
_BOLD = []


def _tables(bold):
    """(SIZES by the size rounded, SIZES, KERN, POWERS by the size rounded) of DejaVu Sans, or of DejaVu Sans Bold
    (_text_metrics_bold.py, loaded when a bold text is measured)"""
    if not bold:
        return _SIZES, M.SIZES, M.KERN, _POWERS
    if not _BOLD:
        from matplotlib import _text_metrics_bold as B
        _BOLD.append(({round(k, 6): v for k, v in B.SIZES.items()}, B.SIZES, B.KERN,
                      {round(k, 6): v for k, v in B.POWERS.items()}, B.WIDTHS))
    return _BOLD[0][:4]


def text_metrics(s, size, dpi, bold=False):
    """(width, ascent, descent) in pixels of one line of text, as matplotlib's Agg renderer measures it
    (get_text_width_height_descent): the sum of its characters' (and ligatures') hinted advances and the kerning
    between them, and the highest and lowest ink. At a size and dpi the table doesn't have, the 10 pt metrics scaled,
    which are within a pixel or so (a bold text's width at a whole number of points up to 20 is Agg's: WIDTHS); a character it doesn't have is measured as a digit. A no-break space is a space
    (DejaVu Sans gives them one advance; the SVG writes kept spaces as no-break ones, #13693). bold: in DejaVu Sans
    Bold."""
    by_size, sizes, kern, _ = _tables(bold)
    s = s.replace("\u00a0", " ")
    key = round(size * dpi / M.DPI, 6)
    table = by_size.get(key)
    # (a size the table has: its own, as the formula for kerning was checked at; 11.999999999999998 is 12)
    ppem = (key if table is not None else size * dpi / M.DPI) * M.DPI / 72.0
    widths = _BOLD[0][4].get(key) if bold and table is None else None
    w, a, d, prev = 0, None, None, None
    for u in _units(s):
        i = _INDEX.get(u)
        if table is not None and i is not None:
            adv, asc, des = table[0][i] * 64, table[1][i], table[2][i]
        else:
            # (a size the table lacks: the unit at 10 pt, scaled; a character it lacks: as '0', the typical digit)
            k, ten, j = ppem / (10.0 * M.DPI / 72.0), sizes[10.0], _INDEX["0"] if i is None else i
            adv, asc, des = round(ten[0][j] * 64 * k), round(ten[1][j] * k), round(ten[2][j] * k)
            if widths is not None and i is not None:
                adv = widths[0][i] * 64
        if prev is not None:
            kv = (table[3].get((prev, u)) if table is not None else widths[1].get((prev, u)) if widths is not None
                  else None)
            w += kv if kv is not None else round(kern.get(prev + u, 0) * ppem * 64 / M.UPM)
        w += adv
        a = asc if a is None else max(a, asc)
        d = des if d is None else max(d, des)
        prev = u
    return w / 64.0, (a or 0) / 64.0, (d or 0) / 64.0


def text_width(s, size, dpi, bold=False):
    """The width in pixels of a text's widest line, as matplotlib's Agg renderer measures it."""
    return max(_measure(line, size, dpi, bold)[0] if line else 0.0 for line in s.split("\n"))


def _line_extents(s, size, dpi, bold=False):
    """(width, ascent, descent) of a text's box as matplotlib 3.11's Text._get_layout makes it with linespacing
    'normal': every line at least the font's typographic ascent and descent (and, with more than one line, half its
    line gap above and below each)."""
    scale = size * dpi / 72.0 / M.UPM
    min_a, min_d = M.TYPO_ASCENT * scale, -M.TYPO_DESCENT * scale
    lines = s.split("\n")
    gap = M.TYPO_LINEGAP * scale if len(lines) > 1 else 0.0
    width, total, a = 0.0, 0.0, None
    for line in lines:
        w, la, ld = _measure(line, size, dpi, bold) if line else (0.0, 0.0, 0.0)
        la, ld = max(la, min_a) + gap / 2, max(ld, min_d) + gap / 2
        if a is None:
            a = la
        width = max(width, w)
        total += la + ld
        d = ld
    return width, a, total - a, d


_FUNCTIONS = frozenset("""arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd hom inf ker lg lim liminf limsup ln
    log max min sec sin sinh sup tan tanh""".split())


def _measure(line, size, dpi, bold=False):
    """A line's (width, ascent, descent): as text_metrics, or for mathtext (an even number of unescaped $, as
    matplotlib's Text decides it) a log axis's tick label 10^k as matplotlib's mathtext lays it out, any other near
    enough, measured as its letters without the markup."""
    n = line.count("$") - line.count("\\$")
    if not (n > 0 and n % 2 == 0):
        # (not mathtext: its escaped dollars measured as dollars, as matplotlib's _preprocess_math gives them)
        return text_metrics(line.replace("\\$", "$"), size, dpi, bold)
    import re
    m = re.match(r"^\$\\mathdefault\{10\^\{([-\u2212]?\d+)\}\}\$$", line)
    key = round(size * dpi / M.DPI, 6)
    powers = _tables(bold)[3]
    if m and key in powers and -30 <= int(m.group(1).replace("\u2212", "-")) <= 30:
        a, d, widths = powers[key]
        return float(widths[int(m.group(1).replace("\u2212", "-")) + 30]), a / 64.0, d / 64.0
    # (a fraction as wide as the wider of its two parts, at 0.7 of the size; a symbol as one letter)
    fracs = re.findall(r"\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}", line)
    if fracs:
        rest = re.sub(r"\\d?frac\s*\{[^{}]*\}\s*\{[^{}]*\}", "", line)
        w, a, d = _measure(rest, size, dpi, bold) if rest.replace("$", "").strip() else (0.0, 0.0, 0.0)
        parts = [[_measure("$%s$" % t, 0.7 * size, dpi, bold) if t else (0.0, 0.0, 0.0) for t in f] for f in fracs]
        px = size * dpi / 72.0
        return (w + sum(max(n[0], m[0]) + 0.1 * px for n, m in parts), max([a] + [0.77 * px + n[1] for n, _ in parts]),
                max([d] + [m[1] - 0.12 * px for _, m in parts]))
    symbol = lambda m: m.group(0) if m.group(1) in _FUNCTIONS else "a"
    plain = lambda t: re.sub(r"[{}^_$\\]", "", re.sub(r"\\([A-Za-z]+)", symbol, re.sub(r"\\(mathdefault|math\w+|text\w*)", "", t)))
    if bold and "\\mathdefault" not in line:
        # (a bold text's $...$ parts in the regular weight, as matplotlib's mathtext; their widths added)
        ms = [text_metrics(plain(t), size, dpi, i % 2 == 0) for i, t in enumerate(re.split(r"(?<!\\)\$", line)) if plain(t)]
        return (sum(m[0] for m in ms), max((m[1] for m in ms), default=0.0), max((m[2] for m in ms), default=0.0))
    return text_metrics(plain(line), size, dpi, bold)


def text_box(s, size, dpi, x, y, ha, va, rotation=0.0, mode="default", bold=False):
    """The box (x0, y0, x1, y1) in pixels, y up, of text s placed at (x, y) as matplotlib places a Text (its
    _get_layout): None for no text."""
    if not s:
        return None
    width, a, below, d = _line_extents(s, size, dpi, bold)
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


def axes_tight_bbox(ax, dpi):
    """An Axes' tight box for layout (matplotlib's _get_tightbbox_for_layout_only), in pixels, y up, from `ax`: a
    dict of its box, its drawn ticks and their labels, its axis labels and titles, and their sizes in points (see
    _tight_input in tight_layout()). Axis labels and titles count by their height only (one pixel wide), as
    matplotlib's layout counts them."""
    x0, y0, x1, y1 = ax["box"]
    pt = dpi / 72.0
    out = [(x0, y0, x1, y1)]
    top = y1  # (what a title is over: the Axes, or labels above it)
    if ax["axison"]:
        # spines with ticks reach out by the ticks' length (Spine.get_window_extent); a spine without is a line
        sp = {}
        tx = ax["xtick_len"] * pt if ax["xticks"] and ax["xtick_len"] > 0 and ax["xtick_marks"] else 0.0
        ty = ax["ytick_len"] * pt if ax["yticks"] and ax["ytick_len"] > 0 and ax["ytick_marks"] else 0.0
        # (minor ticks reach out too, by their own length)
        if ax.get("xminor") and ax.get("xminor_marks", True):
            tx = max(tx, ax["xminor_len"] * pt)
        if ax.get("yminor") and ax.get("yminor_marks", True):
            ty = max(ty, ax["yminor_len"] * pt)
        sp["bottom"] = (x0, y0 - tx, x1, y0)
        # (the y axis on the right (a twin's, yright): its ticks, tick labels and label right of the axes, the label
        # read upwards, its top towards the axes, as matplotlib's label position 'right')
        right = ax.get("yright", False)
        side = "right" if right else "left"
        sp[side] = (x1, y0, x1 + ty, y1) if right else (x0 - ty, y0, x0, y1)
        # (ticks on the other side too: above, right of the axes, left of a twin's)
        far = "left" if right else "right"
        fx, fy = (max([0.0] + [ax[a + k + "_len"] * pt for k in ("tick", "minor") if ax["far_" + a + k] and ax.get(a + k + "s" * (k == "tick"))])
                  for a in "xy")
        sp["top"] = (x0, y1, x1, y1 + fx)
        sp[far] = (x0 - fy, y0, x0, y1) if right else (x1, y0, x1 + fy, y1)
        for name in ("bottom", side, "top", far):
            if ax["spines"].get(name, True) and _sized(sp[name]):
                out.append(sp[name])
        # x: the tick labels under the axes, centered on their ticks; the label under them (and the bottom spine)
        # (an empty label is its point, as matplotlib's Text.get_window_extent: it moves the axis label, and is
        # no extent of its own)
        size, ya = ax["xtick_size"], y0 - (ax["xtick_len"] + ax["xtick_pad"]) * pt
        ha, va, mode = ax["xtick_place"]
        xl = [text_box(t, size, dpi, px, ya, ha, va or "top", ax["xrot"], mode, ax.get("xtick_bold", False)) or (px, ya, px, ya)
              for px, t in ax["xticks"]] if ax["xtick_labels"] else []
        mha, mva, mmode = ax["xminor_place"]
        if ax.get("xminor") and ax["xminor_labels"]:
            # (the minor labels under their shorter ticks, turned their own angle)
            ym = y0 - (ax["xminor_len"] + ax["xminor_pad"]) * pt
            xl += [b for b in (text_box(t, ax["xminor_size"], dpi, px, ym, mha, mva or "top", ax["xminor_rot"], mmode,
                                        ax.get("xminor_bold", False)) for px, t in ax["xminor"] if t)
                   if b is not None]
        boxes = [b for b in xl if _sized(b)]
        # (labels above the Axes, labeltop: matplotlib's label2)
        above = []
        if ax["xtick_top"]:
            yt = y1 + (ax["xtick_len"] + ax["xtick_pad"]) * pt
            above += [text_box(t, size, dpi, px, yt, ha, va or "bottom", ax["xrot"], mode, ax.get("xtick_bold", False))
                      for px, t in ax["xticks"]]
        if ax["xminor_top"]:
            yt = y1 + (ax["xminor_len"] + ax["xminor_pad"]) * pt
            above += [text_box(t, ax["xminor_size"], dpi, px, yt, mha, mva or "bottom", ax["xminor_rot"], mmode,
                               ax.get("xminor_bold", False)) for px, t in ax["xminor"]]
        above = [b for b in above if _sized(b)]
        boxes += above
        top = max([b[3] for b in above] + [y1])
        if ax["xlabel"]:
            below = _union(xl + [sp["bottom"]])[1]
            at, ha, va, turn, mode = ax.get("xlabel_at") or (0.5, "center", "top", 0.0, None)
            b = text_box(ax["xlabel"], ax["xlabel_size"], dpi, x0 + at * (x1 - x0), below - ax["xlabelpad"] * pt, ha, va, turn,
                         mode or "default", ax.get("xlabel_bold", False))
            if _sized(b):
                cx = (b[0] + b[2]) / 2 - 0.5
                boxes.append((cx, b[1], cx + 1.0, b[3]))
        # y: the tick labels left of the axes; the label left of them (and the left spine), turned a quarter (or all
        # right of the axes, yright)
        size = ax["ytick_size"]
        xa = x1 + (ax["ytick_len"] + ax["ytick_pad"]) * pt if right else x0 - (ax["ytick_len"] + ax["ytick_pad"]) * pt
        yl = [text_box(t, size, dpi, xa, py, "left" if right else "right", "center_baseline", ax["yrot"],
                       bold=ax.get("ytick_bold", False)) or (xa, py, xa, py)
              for py, t in ax["yticks"]] if ax["ytick_labels"] else []
        if ax.get("yminor") and ax["yminor_labels"]:
            xm = x1 + (ax["yminor_len"] + ax["yminor_pad"]) * pt if right else x0 - (ax["yminor_len"] + ax["yminor_pad"]) * pt
            yl += [b for b in (text_box(t, ax["yminor_size"], dpi, xm, py, "left" if right else "right", "center_baseline", ax["yminor_rot"],
                                        bold=ax.get("yminor_bold", False))
                               for py, t in ax["yminor"] if t) if b is not None]
        ybox = [b for b in yl if _sized(b)]
        # (their labels there)
        for k, turn in (("tick", ax["yrot"]), ("minor", ax["yminor_rot"])):
            if ax["far_y%s_labels" % k]:
                out_ = (ax["y%s_len" % k] + ax["y%s_pad" % k]) * pt
                ybox += [b for b in (text_box(t, ax["y%s_size" % k], dpi, x0 - out_ if right else x1 + out_, py, "right" if right else "left",
                                              "center_baseline", turn, bold=ax.get("y%s_bold" % k, False))
                                     for py, t in ax["yticks" if k == "tick" else "yminor"] if t) if _sized(b)]
        if ax["ylabel"] and right:
            edge = _union(yl + [sp["right"]])[2]
            at, ha, va, turn, mode = ax.get("ylabel_at") or (0.5, "center", "top", 90.0, None)
            b = text_box(ax["ylabel"], ax["ylabel_size"], dpi, edge + ax["ylabelpad"] * pt, y0 + at * (y1 - y0), ha, va, turn,
                         mode or "anchor", ax.get("ylabel_bold", False))
            if _sized(b):
                cy = (b[1] + b[3]) / 2 - 0.5
                ybox.append((b[0], cy, b[2], cy + 1.0))
        elif ax["ylabel"]:
            left = _union(yl + [sp["left"]])[0]
            at, ha, va, turn, mode = ax.get("ylabel_at") or (0.5, "center", "bottom", 90.0, None)
            b = text_box(ax["ylabel"], ax["ylabel_size"], dpi, left - ax["ylabelpad"] * pt, y0 + at * (y1 - y0), ha, va, turn,
                         mode or "anchor", ax.get("ylabel_bold", False))
            if _sized(b):
                cy = (b[1] + b[3]) / 2 - 0.5
                ybox.append((b[0], cy, b[2], cy + 1.0))
        out.extend(b for b in (_union(boxes), _union(ybox)) if b is not None)
    for text, size, bold, (tx, ty, ha, va, turn, mode) in ax["titles"]:
        # (ty None: over the axes, never into it, as matplotlib's _update_title_position)
        b = text_box(text, size, dpi, x0 + tx * (x1 - x0), (top if ty is None else y0 + ty * (y1 - y0)) + ax["titlepad"] * pt, ha, va,
                     turn, mode or "default", bold)
        if b is not None and b[2] - b[0] > 0:
            up = max(0.0, y1 - b[1]) if ty is None else 0.0
            cx = (b[0] + b[2]) / 2 - 0.5
            out.append((cx, b[1] + up, cx + 1.0, b[3] + up))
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
    """The ticks matplotlib draws on axis a (those in the view, its _update_ticks), as (pixel position, label); minor,
    the minor ones (none where a major one is)."""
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
    if minor:
        ticks = list(zip(*ax._minor_ticks(a)))
    else:
        ticks = [(t._v, t.get_text()) for t in ticklabels(ax, a)]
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
    xtick, ytick = (_pt(o.get(a + "tick_size", sizes.get(a + "tick_size", sizes["tick_size"]))) for a in ("x", "y"))
    xlabel, ylabel = (_pt(o.get(a + "label_size", sizes["label_size"])) for a in ("x", "y"))
    title = o.get("title")
    # (the titles and labels as their Texts place them; one not visible takes no room)
    texts, strings = o.get("_title_texts") or {}, o.get("_titles") or {}
    if texts:
        titles = [(strings[k], t._size, t._bold(), (t._x, None if o.get("_title_auto", True) else t._y, t._ha, t._va, t._rotation, t._mode))
                  for k, t in texts.items() if strings.get(k) and t._visible]
    else:
        titles = [(title, _pt(o.get("title_size", sizes["title_size"])), ax._title_bold(), (0.5, None, "center", "baseline", 0.0, None))] \
            if title else []
    labels = ax.__dict__.get("_texts") or {}
    # (a label's own size, as its Text has it now)
    xlabel, ylabel = (labels[a]._size if a in labels else size for a, size in (("x", xlabel), ("y", ylabel)))

    def label(a):
        t = labels.get(a)
        return "" if t is not None and not t._visible else o.get(a + "label") or ""

    def label_at(a):
        t = labels.get(a)
        return None if t is None else (t._x if a == "x" else t._y, t._ha, t._va if t._va_given else ax._label_va(a), t._rotation, t._mode)

    def reach(a, kind):
        size, _, way, _ = ax._tick_geometry(a, kind)
        return size * {"in": 0.0, "inout": 0.5, "out": 1.0}[way]
    # (a twin (twinx): its x axis not shown, its y axis on the right, as matplotlib's)
    twin = ax.__dict__.get("_twin_host") is not None
    # (tick labels turned a non-finite angle (nan, inf: nan mod 360) are left out, as matplotlib's layout leaves them,
    # and the axis label it places from their (nan) boxes with them)
    xrot, yrot = (float(o.get(a + "tick_rotation") or 0) % 360 for a in ("x", "y"))
    xticks, yticks = [] if twin else _drawn_ticks(ax, "x", box), _drawn_ticks(ax, "y", box)
    # (the minor ticks drawn, with their labels, as matplotlib's layout counts them too)
    xminor, yminor = [] if twin else _drawn_ticks(ax, "x", box, True), _drawn_ticks(ax, "y", box, True)
    minor_size = lambda a: _pt(o.get(a + "minor_size", sizes.get(a + "tick_size", sizes["tick_size"])))
    usual = ("center", None, "default")
    lost = lambda a, rot, ticks: o.get(a + "tick_labels", True) is not False and not math.isfinite(rot) and any(t for _, t in ticks)
    return dict(
        box=box, axison=o.get("axes", True) is not False or ax._pie_ticks(), yright=twin,
        xticks=xticks, yticks=yticks,
        xtick_labels=o.get("xtick_labels", True) is not False and math.isfinite(xrot),
        ytick_labels=o.get("ytick_labels", True) is not False and math.isfinite(yrot),
        **{"far_%s%s" % (a, k): bool(o.get("%s%s_%s" % (a, k, "top" if a == "x" else "left" if twin else "right"))) for a in "xy" for k in ("tick", "minor")},
        far_ytick_labels=bool(o.get("ytick_labels_left" if twin else "ytick_labels_right")) and math.isfinite(yrot),
        far_yminor_labels=bool(o.get("yminor_labels_left" if twin else "yminor_labels_right")),
        xtick_marks=o.get("xtick_marks", True) is not False, ytick_marks=o.get("ytick_marks", True) is not False,
        xminor=xminor, yminor=yminor,
        # (minor tick marks turned off (tick_params(which='minor', bottom=False)) reach out by nothing)
        xminor_marks=o.get("xminor_marks", True) is not False, yminor_marks=o.get("yminor_marks", True) is not False,
        xminor_labels=o.get("xminor_labels", True) is not False, yminor_labels=o.get("yminor_labels", True) is not False,
        xminor_rot=float(o.get("_xminor_rotation") or 0) % 360, yminor_rot=float(o.get("_yminor_rotation") or 0) % 360,
        # (their lengths as far as they reach out of the Axes)
        xminor_len=reach("x", "minor"), yminor_len=reach("y", "minor"),
        xminor_pad=ax._tick_geometry("x", "minor")[3], yminor_pad=ax._tick_geometry("y", "minor")[3],
        xtick_len=reach("x", "major"), ytick_len=reach("y", "major"),
        xtick_pad=ax._tick_geometry("x")[3], ytick_pad=ax._tick_geometry("y")[3],
        xtick_size=xtick, ytick_size=ytick,
        xminor_size=minor_size("x"), yminor_size=minor_size("y"),
        xtick_place=o.get("xtick_place") or usual, xminor_place=o.get("xminor_place") or usual,
        xtick_top=bool(o.get("_xtick_labels_other")) and math.isfinite(xrot), xminor_top=bool(o.get("_xminor_labels_other")),
        xtick_bold=ax._tick_weight("x") == "bold", ytick_bold=ax._tick_weight("y") == "bold",
        xminor_bold=ax._tick_weight("x", "minor") == "bold", yminor_bold=ax._tick_weight("y", "minor") == "bold",
        xlabel_bold=ax._label_bold("x"), ylabel_bold=ax._label_bold("y"),
        xrot=xrot, yrot=yrot,
        xlabel="" if twin or lost("x", xrot, xticks) else label("x"), ylabel="" if lost("y", yrot, yticks) else label("y"),
        xlabel_size=xlabel, ylabel_size=ylabel, xlabel_at=label_at("x"), ylabel_at=label_at("y"),
        xlabelpad=float(o.get("_xlabelpad", rcParams["axes.labelpad"])),
        ylabelpad=float(o.get("_ylabelpad", rcParams["axes.labelpad"])),
        titles=titles,
        titlepad=float(o["_title_pad"]) if o.get("_title_pad") is not None else float(rcParams["axes.titlepad"]), spines={})


def tight_layout(fig, pad=1.08, h_pad=None, w_pad=None, rect=None):
    """matplotlib's Figure.tight_layout (get_tight_layout_figure, then subplots_adjust): for the Axes on the
    figure's grid of subplots. Axes added at a position of their own (add_axes) aren't laid out, with matplotlib's
    warning. A figure with colorbars keeps its subplot parameters (tight_layout isn't computed for those here)."""
    import warnings
    from matplotlib import rcParams
    from matplotlib._axes_geometry import _uses_grid, _cell
    axes = [ax for ax in fig.axes if getattr(ax, "_cb_of", None) is None]
    if any(getattr(ax, "_cbs", None) or getattr(ax, "_cb_of", None) is not None for ax in fig.axes):
        return
    # (a subplot given a position is still one: the room it and its labels take past its cell is
    # measured, as matplotlib's, and then it is put back in the cell)
    grid = [ax for ax in axes if _uses_grid(ax, bounds=False)]
    others = [ax for ax in axes if not _uses_grid(ax, bounds=False)]
    # (a grid with subplot parameters of its own isn't moved by the figure's, as matplotlib's)
    own = [ax for ax in grid if getattr(ax, "_spec", None) is not None
           and ax._spec.get_topmost_subplotspec().get_gridspec().locally_modified_subplot_params()]
    grid = [ax for ax in grid if ax not in own]
    if others or own:
        warnings.warn("This figure includes Axes that are not compatible with tight_layout, so results might be incorrect.",
                      UserWarning, stacklevel=3)
    if not grid:
        return
    for ax in fig.axes:
        ax._apply_aspect()
    dpi = fig.dpi
    specs = {ax: ax._spec.get_topmost_subplotspec() for ax in grid if getattr(ax, "_spec", None) is not None}
    shapes = {specs[ax].get_gridspec().get_geometry() if ax in specs else ax._grid for ax in grid}
    rows = max(r for r, _ in shapes)
    cols = max(c for _, c in shapes)
    cells = {}
    for ax in grid:
        spec = specs.get(ax)
        nr, nc = ax._grid if spec is None else spec.get_gridspec().get_geometry()
        if rows % nr or cols % nc:
            warnings.warn("tight_layout not applied: number of %s in subplot specifications must be multiples of one "
                          "another." % ("rows" if rows % nr else "columns"), UserWarning, stacklevel=3)
            return
        if spec is None:
            x, y, w, h = ax._rect if getattr(ax, "_bounds", None) is None else ax._grid_cell[0]
            r0, c0 = min(nr - 1, int(round(y * nr))), min(nc - 1, int(round(x * nc)))
            r1, c1, key = r0 + 1, c0 + 1, (nr, nc, r0, c0)
        else:
            r0, r1, c0, c1, key = spec.rowspan[0], spec.rowspan[-1] + 1, spec.colspan[0], spec.colspan[-1] + 1, spec
        dr, dc = rows // nr, cols // nc
        if key not in cells:
            cb = _cell(ax, bounds=False) if spec is None else spec.get_position(fig)
            cells[key] = [(r0 * dr, r1 * dr), (c0 * dc, c1 * dc), (cb.x0, cb.y0, cb.x1, cb.y1), []]
        if ax.get_visible():  # (an Axes not visible takes no room, as matplotlib's)
            cells[key][3].append(axes_tight_bbox(_layout_input(ax, dpi), dpi))
    cells = [(rs, cs, ab, _union(tbs)) for rs, cs, ab, tbs in cells.values() if tbs]
    W, H = fig._size
    sup = None
    if fig._suptitle:
        t = fig._suptitle_text
        b = text_box(fig._suptitle, t._size, dpi, 0.0, 0.0, "center", "top", bold=t._bold())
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
