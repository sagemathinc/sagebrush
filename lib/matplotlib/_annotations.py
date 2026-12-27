"""matplotlib's annotations, imported when the first is made: annotate()'s
coordinates, a text's box (bbox=) and arrows (arrowprops=), drawn as
matplotlib 3.11.1 draws them.

An arrow is matplotlib's FancyArrowPatch: an arc3 connection (a quadratic
Bezier curve, rad its bend), clipped where it leaves the text's box and
shrunk by shrinkA and shrinkB points at its ends, then given its heads.  The
styles are "-", "->", "-|>", "<-", "<->", "<|-", "<|-|>" and "simple" (an
arrow without arrowstyle is matplotlib's YAArrow look-alike, a "simple" one
from width, headwidth, headlength and shrink).  The geometry follows
matplotlib's (patches.ArrowStyle, bezier), in display coordinates (y up)."""

import math
import re
from _graphics import Text, _anchor, _fmt, _esc, to_color, DASHES

PT = 100 / 72  # pixels per point at 100 dpi
# (a bisection's steps: past the 1075 halvings that bring two doubles in [0, 1]
# together, so never reached; it only bounds the loop)
_HALVINGS = 2200

# coordinates: (for _anchor, pixels per unit, whether an offset from xy)
_COORDS = {"data": (None, 1, False), "axes fraction": ("axes fraction", 1, False),
           "figure fraction": ("figure fraction", 1, False), "axes pixels": ("axes pixels", 1, False),
           "figure pixels": ("figure pixels", 1, False), "axes points": ("axes points", PT, False),
           "figure points": ("figure points", PT, False), "offset points": (None, PT, True),
           "offset pixels": (None, 1, True), "offset fontsize": (None, None, True)}
# (arrow styles: a head at the begin, at the end; whether they are filled)
_CURVES = {"-": (False, False, False), "->": (False, True, False), "-|>": (False, True, True), "<-": (True, False, False),
           "<->": (True, True, False), "<|-": (True, False, True), "<|-|>": (True, True, True)}
# (properties that don't change the drawing)
_IGNORED = {"zorder", "antialiased", "aa", "visible", "picker", "label", "gid", "url", "snap", "rasterized", "joinstyle",
            "capstyle", "clip_on"}


# (matplotlib's coordinate names, the "offset" units excepted)
_MPL_COORDS = {"data", "polar", "figure points", "figure pixels", "figure fraction", "subfigure points",
               "subfigure pixels", "subfigure fraction", "axes points", "axes pixels", "axes fraction"}


class _Later(Exception):
    """An error matplotlib raises only when the annotation is drawn, kept as
    its class and arguments (args): Text.svg raises a fresh one each draw."""


class _ArrowStyleLater(_Later):
    """_Later from an arrow's arrowstyle, which matplotlib calls last."""


def _coords(c, size_pt, textcoords):
    if hasattr(c, "_axes_fraction"):  # ax.transAxes
        return "axes fraction", 1, False
    if isinstance(c, str) and c.startswith("offset") and not textcoords:
        raise ValueError("xycoords cannot be an offset coordinate")
    r = _COORDS.get(c) if isinstance(c, str) else None
    if r is None and isinstance(c, str):
        if c.startswith("offset "):
            if c[7:] not in ("points", "pixels", "fontsize"):
                raise _Later(ValueError, "%r is not a recognized unit" % c[7:])
        elif c not in _MPL_COORDS:
            raise _Later(ValueError, "%r is not a valid coordinate" % c)
    if r is None:
        raise NotImplementedError("annotate: the coordinates %r are not implemented in Sagebrush" % (c,))
    return r if r[1] is not None else (None, size_pt * PT, True)


# (matplotlib's style names, and the parameters each class takes)
_CURVE_PARAMS = ("head_length", "head_width", "widthA", "widthB", "lengthA", "lengthB", "angleA", "angleB", "scaleA", "scaleB")
_STYLES = {
    "arrowstyle": ("- <- -> <-> <|- -|> <|-|> ]- -[ ]-[ |-| ]-> <-[ simple fancy wedge",
                   {"simple": ("ArrowStyle.Simple", ("head_length", "head_width", "tail_width")),
                  "fancy": ("ArrowStyle.Fancy", ("head_length", "head_width", "tail_width")),
                  "wedge": ("ArrowStyle.Wedge", ("tail_width", "shrink_factor"))}),
    "connectionstyle": ("arc3 angle3 angle arc bar", {"arc3": ("ConnectionStyle.Arc3", ("rad",))}),
    "boxstyle": ("square circle ellipse larrow rarrow darrow round round4 sawtooth roundtooth",
                 {"square": ("BoxStyle.Square", ("pad",)), "round": ("BoxStyle.Round", ("pad", "rounding_size")),
                  "circle": ("BoxStyle.Circle", ("pad",)), "ellipse": ("BoxStyle.Ellipse", ("pad",)),
                  "rarrow": ("BoxStyle.RArrow", ("pad", "head_width", "head_angle")),
                  "larrow": ("BoxStyle.RArrow", ("pad", "head_width", "head_angle")),
                  "darrow": ("BoxStyle.RArrow", ("pad", "head_width", "head_angle")),
                  "round4": ("BoxStyle.Round4", ("pad", "rounding_size")),
                  "sawtooth": ("BoxStyle.Sawtooth", ("pad", "tooth_size")),
                  "roundtooth": ("BoxStyle.Sawtooth", ("pad", "tooth_size"))}),
}


def _style(s, what, supported):
    """A style string 'name,key=value,...' as (name, {key: float}), checked
    as matplotlib checks it (an unknown name, a bad value, a parameter its
    class doesn't take); a style of matplotlib's not in `supported` is
    refused as not implemented here."""
    if not isinstance(s, str) and not callable(s):
        # (matplotlib calls a style that isn't a string, when it is drawn)
        raise _Later(TypeError, "'%s' object is not callable" % type(s).__name__)
    if not isinstance(s, str):
        raise NotImplementedError("a %s object is not implemented in Sagebrush; give the style as a string, such as %s"
                                  % (what, {"arrowstyle": "'->'", "connectionstyle": "'arc3,rad=0.2'"}.get(what, "'round,pad=0.3'")))
    name, *rest = [p.strip() for p in s.split(",")]
    name = name.lower()  # (a style's name in any case, as matplotlib's)
    names, classes = _STYLES[what]
    if name not in names.split():
        raise ValueError("Unknown style: %r" % s)
    params = {}
    try:
        for p in rest:
            k, _, v = p.partition("=")
            params[k.strip()] = float(v)
    except ValueError:
        raise ValueError("Incorrect style argument: %r" % s) from None
    if name not in supported:
        raise NotImplementedError("the %s %r is not implemented in Sagebrush" % (what, name))
    cls, allowed = classes.get(name, ("ArrowStyle._Curve", _CURVE_PARAMS))
    for k in params:
        if k not in allowed:
            raise TypeError("%s.__init__() got an unexpected keyword argument %r" % (cls, k))
    return name, params


def annotation(text, xy, xytext, xycoords, textcoords, arrowprops, annotation_clip, kw, size_pt, **text_options):
    """The Text of ax.annotate(...): its anchor, an offset, its box and arrow."""
    if textcoords is None:
        textcoords = xycoords
    if xytext is None:
        xytext = xy
    # (each coordinate system is resolved as matplotlib uses it, when the
    # annotation is drawn: a bad one raises only where it is needed)
    xerr = terr = None
    try:
        xc, xk, _ = _coords(xycoords, size_pt, False)
    except _Later as e:
        xerr, xc, xk = e.args, None, 1
    try:
        tc, tk, offset = _coords(textcoords, size_pt, True)
    except _Later as e:
        terr, tc, tk, offset = e.args, None, 1, False
    x, y = float(xy[0]) * xk, float(xy[1]) * xk
    if offset:  # (the text placed from xy)
        o = dict(coords=xc, offset=(float(xytext[0]) * tk, float(xytext[1]) * tk), _tk=tk)
        tx, ty = x, y
        terr = terr or xerr
    else:
        o = dict(coords=tc, _tk=tk)
        tx, ty = float(xytext[0]) * tk, float(xytext[1]) * tk
    o["offset_pixels"] = textcoords == "offset pixels"  # (the picture's, at its dpi)
    if textcoords == "offset fontsize":
        o["_tk_size"] = True
    # (as matplotlib's annotation_clip: by default an annotation of data
    # coordinates is drawn only while its point is inside the axes; the
    # check needs xy, so bad xycoords raise there)
    if annotation_clip or (annotation_clip is None and xycoords == "data"):
        if xerr:
            o["error"] = xerr
        else:
            o["only_inside"] = (x, y, {"coords": xc})
    # (then, if drawn: the text's place, the arrow's point, its style, the box)
    # (in matplotlib's order: the connection's style, its search for the
    # text's edge, the box, the arrow's style)
    later, head = terr, None
    if arrowprops is not None and arrowprops.get("visible", True):  # (visible=False: no arrow drawn)
        later = later or xerr
        try:
            o["arrow"] = _arrow_options(arrowprops, (x, y, xc), size_pt)
        except _ArrowStyleLater as e:
            head = e.args
        except _Later as e:
            later = later or e.args
        if not all(math.isfinite(float(v)) for v in xytext):
            later = later or (StopIteration,)  # (as matplotlib, whose arrow search finds no point of such a text)
    try:
        if kw.get("bbox") is not None:
            o["box"] = text_box(kw["bbox"], size_pt)
    except _Later as e:
        later = later or e.args
    later = later or head
    if later:  # (it raises if drawn: nothing of it is drawn)
        o["later"] = later
        o.pop("arrow", None)
    o["_xy"] = (xy, xk, xc)  # (the point as given, read again when drawn, as matplotlib's Annotation.xy)
    if "visible" in kw and not kw["visible"]:  # (numpy.False_ too)
        o["hidden"] = True
    if kw.get("clip_on"):
        o["clip_axes"] = True  # (clip_on=True: the text and its box clipped to the Axes, not the arrow, as matplotlib's)
    if kw.get("zorder") is not None:
        o["zorder"] = float(kw["zorder"])
    if terr:
        tx = ty = 0.0  # (no place for the text: it raises first)
    # (an annotation has no clip box: it is drawn wherever it is)
    return Text(text, tx, ty, no_bbox=True, clip=False, **dict(text_options, **o))


def text_box(props, size_pt):
    """bbox=dict(...) as matplotlib's set_bbox reads it: a square box padded
    4 points by default, its pad otherwise a fraction of the font size (0.3
    with a boxstyle); facecolor C0, edgecolor black, linewidth 1."""
    props = dict(props)
    style, pad = props.pop("boxstyle", None), props.pop("pad", None)
    if style is None:
        style, pad = "square", (4 if pad is None else pad) / size_pt
    elif pad is None:
        pad = 0.3
    # (matplotlib writes the pad into the style, with two decimals)
    if isinstance(style, str) and "pad" not in style:
        style += ",pad=%0.2f" % pad
    name, params = _style(style, "boxstyle", _STYLES["boxstyle"][0].split())
    if params.get("head_width", 0) < 0:
        raise ValueError("'head_width' must be nonnegative")
    if "head_angle" in params and params["head_angle"] % 360 == 0:
        raise ValueError("'head_angle' must be nonzero")
    pad = params.setdefault("pad", pad)
    b = _paint(props, "bbox")
    # (a rounding of 0 is the default one, the pad, as matplotlib's)
    b.update(style=name, pad=pad * size_pt * PT, rounding=(params.get("rounding_size") or pad) * size_pt * PT)
    if name not in ("square", "round"):
        b.update(params=params, size=size_pt * PT)
    return b


def _unknown(props, what):
    # (a box's other properties: a patch's that change nothing here, one not drawn (with a warning), or none of a patch's)
    from matplotlib import patches
    for k in props:
        n = patches._PATCH_ALIASES.get(k, k)
        if n in patches._PATCH_LATER and n != "gapcolor":
            if props[k] is not None:
                from matplotlib.pyplot import _not_drawn
                _not_drawn(what, k)
        elif n in ("mutation_scale", "mutation_aspect", "transform", "bounds", "x", "y", "width", "height"):
            raise NotImplementedError("%s: not implemented in Sagebrush: %s" % (what, k))
        elif n not in patches._PATCH_INERT and k not in _IGNORED:
            raise AttributeError("FancyBboxPatch.set() got an unexpected keyword argument %r" % k)


def _paint(props, what):
    from matplotlib.pyplot import rcParams
    color, edge = props.pop("color", None), rcParams.get("patch.edgecolor", "k")
    edge = "k" if edge == "black" else edge  # (the default, written as #000000)
    fc = props.pop("facecolor", props.pop("fc", color if color is not None else rcParams.get("patch.facecolor", "C0")))
    ec = props.pop("edgecolor", props.pop("ec", color if color is not None else edge))
    if props.pop("fill", True) is False:
        fc = "none"
    lw = props.pop("linewidth", props.pop("lw", None))
    if lw is None:  # (a patch's linewidth not given: rcParams["patch.linewidth"], as matplotlib's)
        lw = float(rcParams.get("patch.linewidth", 1.0))
    ls = props.pop("linestyle", props.pop("ls", "-"))
    dash = props.pop("_dash", None)  # (a FancyArrowPatch's own, scaled by its width: patches._patch_dashes)
    # (no line: no stroke, its width still where the head is placed, as matplotlib's)
    no_line = isinstance(ls, str) and ls.strip().lower() in ("none", "")
    alpha = props.pop("alpha", None)
    if what == "bbox":
        _unknown(props, what)
        props = {}
    extra = sorted(k for k in props if k not in _IGNORED)
    if extra:
        raise NotImplementedError("%s: not implemented in Sagebrush: %s" % (what, ", ".join(extra)))
    none = lambda c: c is None or (isinstance(c, str) and c.lower() == "none")

    def own_alpha(c):
        # (an RGBA color's own alpha, as matplotlib draws it: overridden by the patch's alpha when that is set;
        # 'none' and an alpha of 0 draw nothing)
        if isinstance(c, str) and c[:1] != "#":
            css(c)
            return 1.0
        from matplotlib.colors import to_rgba
        return 1.0 if alpha is not None else float(to_rgba(c)[3])

    def css(c):
        # (as pyplot reads a color: checked, a (color, alpha) pair or 'C10' too; its alpha apart, fa and ea)
        from matplotlib.pyplot import _opaque, to_color
        return _opaque(to_color(c.tolist() if hasattr(c, "tolist") else c))
    fa, ea = (None if none(c) else own_alpha(c) for c in (fc, ec))
    return {"fc": None if none(fc) or fa == 0 else css(fc),
            "ec": None if none(ec) or not lw or no_line or ea == 0 else css(ec),
            "fa": fa, "ea": ea,
            "lw": float(lw or 0) * PT, "dash": dash if dash is not None else DASHES.get(ls), "alpha": alpha}


def _arrow_options(props, end, size_pt):
    props = dict(props)
    own_ms = "mutation_scale" in props
    ms = float(props.pop("mutation_scale", size_pt))
    style = props.pop("arrowstyle", None)
    relpos = props.pop("relpos", (0.5, 0.5))
    rad = 0.0
    cs = props.pop("connectionstyle", "arc3")
    name, params = _style(cs, "connectionstyle", ("arc3",))
    rad = params.get("rad", 0.0)
    if style is None:  # (matplotlib's YAArrow look-alike)
        a = dict(style="simple", yaarrow=True, shrink=float(props.pop("shrink", 0.0)),
                 head_length=props.pop("headlength", 12) / ms, head_width=props.pop("headwidth", 12) / ms,
                 tail_width=props.pop("width", 4) / ms)
        props.pop("shrinkA", None), props.pop("shrinkB", None)
    else:
        try:
            name, params = _style(style, "arrowstyle", ("simple",) + tuple(_CURVES))
        except _Later as e:  # (matplotlib calls the arrow's style last, after the box's)
            raise _ArrowStyleLater(*e.args) from None
        if name == "simple":
            a = dict(style="simple", head_length=params.get("head_length", 0.5), head_width=params.get("head_width", 0.5),
                     tail_width=params.get("tail_width", 0.2))
        elif name in _CURVES:
            a = dict(style=name, head_length=params.get("head_length", 0.4), head_width=params.get("head_width", 0.2))
        else:  # (not reached: _style refused it)
            raise NotImplementedError("the arrowstyle %r is not implemented in Sagebrush" % name)
        a.update(shrinkA=float(props.pop("shrinkA", 2)) * PT, shrinkB=float(props.pop("shrinkB", 2)) * PT)
    quiet0 = props.pop("_quiet0", False)
    a.update(_paint(props, "arrowprops"), end=end, ms=ms * PT, own_ms=own_ms, rad=float(rad), relpos=tuple(relpos), quiet0=quiet0)
    return a


# ------------------------------------------------------------------ drawing

def annotation_svg(t, P, p):
    """A text with its box and arrow: the arrow under the box under the text."""
    o = t.options
    x0, y0, x1, y1 = _measured_extent(t, p)
    out, rect = [], None
    b = o.get("box")
    rot = float(o.get("rotation", 0) or 0)
    if b:
        pad = b["pad"]
        # (the box drawn about the upright text, turned with it by the transform below, about the turned text's
        # center: matplotlib turns the text, then aligns the turned box by ha and va)
        rect, centre = _box_rect(t, p, (x0, y0, x1, y1), pad, rot)
        turn = ' transform="rotate(%s %s %s)"' % (_fmt(-rot), _fmt(centre[0]), _fmt(centre[1])) if rot else ""
        if b["style"] in ("square", "round"):
            out.append('<rect x="%s" y="%s" width="%s" height="%s"%s%s%s/>' % (
                _fmt(rect[0]), _fmt(rect[1]), _fmt(rect[2] - rect[0]), _fmt(rect[3] - rect[1]),
                ' rx="%s"' % _fmt(b["rounding"]) if b["style"] == "round" else "", _paint_svg(b, True), turn))
        else:
            from matplotlib._boxstyles import outline
            out.append('<path d="%s"%s%s/>' % (
                outline(b["style"], b["params"], rect[0] + pad, rect[1] + pad, rect[2] - rect[0] - 2 * pad,
                        rect[3] - rect[1] - 2 * pad, b["size"]), _paint_svg(b, True), turn))
    if rot % 360 and o.get("rotation_mode") != "anchor":
        # (rotation_mode="anchor": aligned, then turned about the anchor, drawn as before)
        # (a turned label drawn with its own alignment (each line placed by ha, as matplotlib's multialignment), the
        # whole block moved so that its center is the turned text's center, where its box is: matplotlib turns the
        # text, then aligns the turned box by ha and va. Drawn at q and turned about q, the block's center is q plus
        # the upright center's offset from the anchor, turned; so q is the anchor moved by the difference)
        # (vertically the block is drawn centered: a single line's bottom would be drawn at its baseline)
        keep = o.get("vertical_alignment")
        o["vertical_alignment"] = "center"
        try:
            u0, v0, u1, v1 = _measured_extent(t, p, upright=True)
            ox, oy = (u0 + u1) / 2 - p[0], (v0 + v1) / 2 - p[1]
            th = math.radians(-rot)
            c, sn = math.cos(th), math.sin(th)
            drawn = (p[0] + c * ox - sn * oy, p[1] + sn * ox + c * oy)
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            out.append(t._svg_at(P, (p[0] + cx - drawn[0], p[1] + cy - drawn[1])))
        finally:
            if keep is None:
                o.pop("vertical_alignment", None)
            else:
                o["vertical_alignment"] = keep
    else:
        out.append(t._svg_at(P, p))
    if o.get("clip_axes"):
        from _graphics import _next_id
        cid = "sbclip%d" % _next_id()
        out = ['<clipPath id="%s"><rect x="%s" y="%s" width="%s" height="%s"/></clipPath><g clip-path="url(#%s)">' % (
            cid, _fmt(P.left), _fmt(P.top), _fmt(P.w), _fmt(P.h), cid)] + out + ["</g>"]
    a = o.get("arrow")
    if a:
        # (the arrow clipped by the box as drawn: its outline, turned with it, as matplotlib clips it by the bbox patch)
        arrow = _arrow_svg(a, P, (x0, y0, x1, y1), _box_clip(rect, rot, centre, b) if b else None, t.string)
        if arrow:
            out.insert(0, arrow)
        # (what a tight export measures of it, as matplotlib's Annotation.get_tightbbox: its text's box (the point,
        # for no text) and its arrow's path, within the Axes for clip_on=True; none if that has no width or no
        # height (an empty text's straight arrow), the drawing's ink not measured)
        # (an empty text: none at all, its arrow too, as matplotlib's null tight box for it)
        # (a FancyArrowPatch: its path's box)
        box = (x0, y0, x1, y1) if t.string else (math.nan,) * 4
        ext = arrow_extents(arrow) if arrow and (t.string or o.get("patch")) else None
        if ext and not t.string:
            box = ext
        if ext:
            box = (min(box[0], ext[0]), min(box[1], ext[1]), max(box[2], ext[2]), max(box[3], ext[3]))
        if o.get("clip_axes") or o.get("patch") and o.get("clip") is not False:
            box = (max(box[0], P.left), max(box[1], P.top), min(box[2], P.left + P.w), min(box[3], P.top + P.h))
            # (nothing of it inside)
            if box[2] < box[0] or box[3] < box[1]:
                box = (math.nan,) * 4
        # (a patch's box counts with a width or a height, as matplotlib's Axes.get_tightbbox has it: a line across, or up)
        thin = o.get("patch") and (box[2] > box[0] or box[3] > box[1])
        ok = all(math.isfinite(v) for v in box) and (thin or box[2] > box[0] and box[3] > box[1])
        out = ['<g data-tight="%s">' % (" ".join(_fmt(v) for v in box) if ok else "none")] + out + ["<!--/tight--></g>"]
    return "".join(out)


def _box_rect(t, p, turned, pad, rot):
    """the box of the annotation t (pixels, y down) as drawn before its turn, and the point it turns about: the
    upright text's size padded, centered on the turned text's center (the turned text and its box share it, whatever
    ha and va placed it), as matplotlib draws the bbox patch about the text it turned and then aligned"""
    if not rot % 360:
        x0, y0, x1, y1 = turned
        return (x0 - pad, y0 - pad, x1 + pad, y1 + pad), p
    u0, v0, u1, v1 = _measured_extent(t, p, upright=True)
    cx, cy = (turned[0] + turned[2]) / 2, (turned[1] + turned[3]) / 2
    hw, hh = (u1 - u0) / 2 + pad, (v1 - v0) / 2 + pad
    return (cx - hw, cy - hh, cx + hw, cy + hh), (cx, cy)


def _box_clip(rect, rot, p, box):
    """what an arrow is clipped by for the box `box` about rect (pixels, y down) drawn upright and turned rot degrees
    about p: whether the point (x, y) (display coordinates, y up) is inside.  Matplotlib's test: inside the patch's
    outline, moved out by half the line width when the edge is drawn (in points, taken as pixels; an outline that runs
    the other way, larrow's, is moved in)"""
    wide = box["lw"] / PT / 2 if box["ec"] is not None and box["alpha"] != 0 else 0.0
    u0, v0, u1, v1 = rect
    if box["style"] == "square":
        def within(x, y):
            return u0 - wide <= x <= u1 + wide and v0 - wide <= y <= v1 + wide
    else:
        from matplotlib import _boxstyles
        pad = box["pad"]
        if box["style"] == "round":
            points = _boxstyles.round_points(u0, v0, u1, v1, box["rounding"])
        else:
            points = _boxstyles.outline_points(_boxstyles.outline(
                box["style"], box["params"], u0 + pad, v0 + pad, u1 - u0 - 2 * pad, v1 - v0 - 2 * pad, box["size"]))
        within = _boxstyles.within(points, wide)
    th = math.radians(rot)
    c, sn = (math.cos(th), math.sin(th)) if rot % 360 else (1.0, 0.0)
    px, py = p

    def inside(x, y):
        if not rot % 360:
            return within(x, -y)
        dx, dy = x - px, y + py
        return within(px + c * dx + sn * dy, py + sn * dx - c * dy)
    return inside


def line_widths(t):
    """each line's width in pixels, as matplotlib's SVG output measures it (DejaVu Sans's unhinted advances and
    kerning; mathtext as _math_units measures it): where multialignment places each line within the block"""
    from matplotlib._svg_advances import UPM
    bold = t.options.get("weight") == "bold"
    return [_line_units(line, bold) * t._px() / UPM for line in t.string.split("\n")]


def _line_units(line, bold=False):
    """a line's width in font units, its $...$ parts as _math_units measures them"""
    n = line.count("$") - line.count("\\$")
    if n > 0 and n % 2 == 0:
        parts = re.split(r"(?<!\\)\$", line)
        return sum(_math_units(seg) if i % 2 else _plain_units(seg.replace("\\$", "$"), bold) for i, seg in enumerate(parts))
    return _plain_units(line.replace("\\$", "$"), bold)


def _plain_units(s, bold=False):
    """a run of plain text's width in font units: its advances and kerning, in DejaVu Sans or (bold) DejaVu Sans Bold"""
    if bold:
        from matplotlib._text_metrics_bold import ADVANCES, KERN
    else:
        from matplotlib._svg_advances import ADVANCES
        from matplotlib._text_metrics import KERN
    return sum(ADVANCES.get(c, ADVANCES["0"]) for c in s) + sum(KERN.get(a + b, 0) for a, b in zip(s, s[1:]))


_MATH_BIN = "+-*\u00b1\u2213\u00d7\u00f7\u22c5\u2218\u222a\u2229\u2212"
_MATH_REL = "=<>\u2264\u2265\u2260\u2248\u223c\u2261\u2192\u2190\u221d\u2208"
_MATH_FORMAT = ("mathdefault", "mathrm", "mathit", "mathbf", "mathsf", "mathtt", "mathcal", "rm", "it", "bf")


def _math_units(seg):
    """a mathtext run's width in font units, near enough as matplotlib's mathtext lays it out: each \\name its symbol,
    formatting commands, braces and spaces taking no room; a script (after ^ or _) at 0.7 of its base's size; a minus
    the minus sign (U+2212); a medium space (4/18 em) each side of a binary operator and a thick one (5/18 em) each
    side of a relation, unless it opens its group or follows another operator (a sign)"""
    from matplotlib._svg_advances import ADVANCES, UPM
    from _graphics import _TEX_SYMBOLS

    def group(i, scale):
        total, prev = 0.0, None  # (prev: "atom", "op" or None at the group's start)
        while i < len(seg):
            ch = seg[i]
            if ch == "}":
                return total, i + 1
            if ch.isspace():
                i += 1
                continue
            if ch == "{":
                w, i = group(i + 1, scale)
                total, prev = total + w, "atom"
                continue
            if ch in "^_":
                i += 1
                while i < len(seg) and seg[i].isspace():
                    i += 1
                if i < len(seg) and seg[i] == "{":
                    w, i = group(i + 1, scale * 0.7)
                else:
                    w, i = atom(i, scale * 0.7)
                total += w
                continue
            if ch == "\\":
                m = re.match(r"\\([A-Za-z]+)", seg[i:])
                if m and m.group(1) in _MATH_FORMAT:
                    i += len(m.group(0))
                    continue
            c, j = symbol(i)
            if c in _MATH_BIN or c in _MATH_REL:
                space = (5 if c in _MATH_REL else 4) / 18 * UPM * scale
                binary = prev == "atom"
                total += ADVANCES.get(c, ADVANCES["0"]) * scale + (2 * space if binary else 0)
                prev = "op"
            else:
                total += ADVANCES.get(c, ADVANCES["0"]) * scale
                prev = "atom"
            i = j
        return total, i

    def symbol(i):
        if seg[i] == "\\":
            m = re.match(r"\\([A-Za-z]+)", seg[i:])
            if m:
                return _TEX_SYMBOLS.get(m.group(1), "0"), i + len(m.group(0))
            return (seg[i + 1] if i + 1 < len(seg) else ""), i + 2
        c = seg[i]
        return ("\u2212" if c == "-" else c), i + 1

    def atom(i, scale):
        if i >= len(seg):
            return 0.0, i
        c, j = symbol(i)
        return ADVANCES.get(c, ADVANCES["0"]) * scale, j

    return group(0, 1.0)[0]


def _measured_extent(t, p, upright=False):
    """The text's box at the anchor p, its width as matplotlib's SVG output measures it (DejaVu Sans's unhinted
    advances and kerning), not the 0.6 em a character estimate: where the arrow leaves the text, and its box."""
    x0, y0, x1, y1 = t._extent(p)
    if t.string:
        w = max(line_widths(t))
        o = t.options
        rot = float(o.get("rotation", 0) or 0)
        if rot % 360 and not upright and o.get("rotation_mode") != "anchor":
            return _turned_box(t, p, w, rot)
        x0 = {"left": p[0], "right": p[0] - w}.get(o.get("horizontal_alignment", "center"), p[0] - w / 2)
        x1 = x0 + w
        if rot % 360 and not upright:
            # (rotation_mode="anchor": the upright text, aligned at the anchor, turned about it: its corners' box)
            th = math.radians(-rot)
            c, sn = math.cos(th), math.sin(th)
            xs, ys = [], []
            for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):
                dx, dy = x - p[0], y - p[1]
                xs.append(p[0] + c * dx - sn * dy)
                ys.append(p[1] + sn * dx + c * dy)
            return min(xs), min(ys), max(xs), max(ys)
    return x0, y0, x1, y1


def _turned_box(t, p, w, rot):
    """the box (x0, y0, x1, y1), pixels, y down, of text w pixels wide turned rot degrees at the anchor p, as
    matplotlib's Text._get_layout lays it out (its default rotation_mode: the turned box aligned by ha and va), its
    line heights matplotlib's (matplotlib._tight_layout's metrics)"""
    from matplotlib._tight_layout import _line_extents
    k = 100 / 72  # (pixels a point: the canvas is 100 a inch)
    size = t._px() / k
    _, a, below, d = _line_extents(t.string, size, 72)
    o = t.options
    ha, va = o.get("horizontal_alignment", "center"), o.get("vertical_alignment", "center")
    width, h = w / k, a + below
    baseline = h - d
    th = math.radians(rot)
    c, sn = math.cos(th), math.sin(th)
    corners = [(c * x - sn * y, sn * x + c * y) for x, y in ((0.0, -h), (0.0, 0.0), (width, 0.0), (width, -h))]
    xs, ys = [q[0] for q in corners], [q[1] for q in corners]
    xmin, xmax, ymin, ymax = min(xs), max(xs), min(ys), max(ys)
    ox = xmin if ha == "left" else xmax if ha == "right" else (xmin + xmax) / 2
    oy = (ymin if va == "bottom" else ymax if va == "top" else (ymin + ymax) / 2 if va == "center"
          else ymin + d if va == "baseline" else ymin + (ymax - ymin) - baseline / 2)
    X, Y = p[0] / k, -p[1] / k
    bx0, by0, bx1, by1 = X + xmin - ox, Y + ymin - oy, X + xmax - ox, Y + ymax - oy
    return bx0 * k, -by1 * k, bx1 * k, -by0 * k


def _paint_svg(a, fill):
    s = ' fill="%s"' % _esc(a["fc"]) if fill and a["fc"] else ' fill="none"'
    if fill and a["fc"] and a.get("fa") is not None and a["fa"] < 1:
        s += ' fill-opacity="%s"' % _fmt(a["fa"])  # (an RGBA face color's own alpha)
    if a["ec"]:
        s += ' stroke="%s" stroke-width="%s"' % (_esc(a["ec"]), _fmt(a["lw"]))
        if a.get("ea") is not None and a["ea"] < 1:
            s += ' stroke-opacity="%s"' % _fmt(a["ea"])  # (an RGBA edge color's own alpha)
        if a["dash"]:
            s += ' stroke-dasharray="%s"' % a["dash"]
    if a["alpha"] is not None:
        s += ' opacity="%s"' % _fmt(float(a["alpha"]))
    return s


def _arrow_svg(a, P, ext, clip, string):
    s = _arrow_paths(a, P, ext, clip, string)
    # (a point that overflowed on the way, from a finite curve near the double
    # limit: no arrow either, as matplotlib draws nothing of it, "simple" too)
    if any(not math.isfinite(float(v)) for d in re.findall(r' d="([^"]*)"', s) for v in re.findall(r'[-+]?(?:[0-9.]+(?:e[-+]?[0-9]+)?|nan|inf)', d)):
        return ""
    return s


def _no_arrow(a):
    """An arrow with a non-finite point: matplotlib draws nothing of a curve
    arrow, and refuses a "simple" one."""
    if a["style"] == "simple":
        raise ValueError("'path' is not a valid quadratic Bezier curve")
    return ""


def _arrow_paths(a, P, ext, clip, string):
    end = _anchor(P, a["end"][0], a["end"][1], {"coords": a["end"][2]})
    if end is None:
        return ""
    x0, y0, x1, y1 = ext
    # in display coordinates (y up) from here on
    X1, Y1 = end[0], -end[1]
    if a.get("yaarrow"):
        # (from the corner, or the middle of a side, of the text nearest the point)
        bx, rx = min(((x0, 0), ((x0 + x1) / 2, 0.5), (x1, 1)), key=lambda v: abs(v[0] - X1))
        by, ry = min(((-y1, 0), (-(y0 + y1) / 2, 0.5), (-y0, 1)), key=lambda v: abs(v[0] - Y1))
        shrinkA = shrinkB = a["shrink"] * math.hypot(by - Y1, bx - X1)
        relpos = (rx, ry)
    else:
        shrinkA, shrinkB, relpos = a["shrinkA"], a["shrinkB"], a["relpos"]
    X0, Y0 = x0 + (x1 - x0) * relpos[0], -y1 + (y1 - y0) * relpos[1]
    # the arc3 connection: the control point off the middle by rad times the length
    bez = [(X0, Y0), ((X0 + X1) / 2 + a["rad"] * (Y1 - Y0), (Y0 + Y1) / 2 - a["rad"] * (X1 - X0)), (X1, Y1)]
    if not all(math.isfinite(v) for q in bez for v in q):
        return _no_arrow(a)  # (an infinite or NaN point)
    if (X0, Y0) == (X1, Y1):
        # coincident ends: matplotlib's path is one zero-length curve, no head (a "simple" arrow's, every vertex
        # at the point, nothing to see)
        line = "M%s %sQ%s %s %s %s" % ((_fmt(X0), _fmt(-Y0)) * 3)
        if a["style"] == "simple":
            return '<path d="%sZ"%s stroke-linejoin="round"/>' % (line, _paint_svg(a, True))
        return '<path d="%s"%s stroke-linejoin="round" stroke-linecap="round"/>' % (line, _paint_svg(a, False))
    # clipped at the text's box (the bbox, or the text padded 2 points), then shrunk
    inside = clip
    if clip is None and string:
        q = 2 * PT

        def inside(x, y):
            return x0 - q <= x <= x1 + q and -y1 - q <= y <= -y0 + q
    if inside is not None:
        bez = _clip(bez, inside, True)
    if shrinkA:
        c = bez[0]
        bez = _clip(bez, lambda x, y: (x - c[0]) * (x - c[0]) + (y - c[1]) * (y - c[1]) < shrinkA * shrinkA, True)
    if shrinkB:
        c = bez[2]
        bez = _clip(bez, lambda x, y: (x - c[0]) * (x - c[0]) + (y - c[1]) * (y - c[1]) < shrinkB * shrinkB, False)
    ms, lw = a["ms"], a["lw"]
    if a["style"] == "simple":
        d = _simple(bez, a["head_length"] * ms, a["head_width"] * ms, a["tail_width"] * ms)
        return '<path d="%s"%s stroke-linejoin="round"/>' % (d, _paint_svg(a, True))
    begin, endh, filled = _CURVES[a["style"]]
    paths = []
    (ax0, ay0), (cx, cy), (ax3, ay3) = bez
    dA = dB = (0.0, 0.0)
    if begin or endh:
        hl, hw = a["head_length"] * ms, a["head_width"] * ms
        hd = math.hypot(hl, hw)
        if hd == 0:
            # (a head of no size (mutation_scale 0): matplotlib's NumPy warnings for its 0/0, and no head drawn)
            if not a.get("quiet0"):  # (a FancyArrowPatch's were given when it was added)
                import warnings
                for _ in range(2):
                    warnings.warn("invalid value encountered in scalar divide", RuntimeWarning, stacklevel=2)
            begin = endh = False
            cos_t = sin_t = 0.0
        else:
            cos_t, sin_t = hl / hd, hw / hd
        if begin and (ax0, ay0) != (cx, cy):
            v, dA = _wedge(cx, cy, ax0, ay0, hd, cos_t, sin_t, lw)
            paths.append(v)
        if endh and (cx, cy) != (ax3, ay3):
            v, dB = _wedge(cx, cy, ax3, ay3, hd, cos_t, sin_t, lw)
            paths.append(v)
    line = "M%s %sQ%s %s %s %s" % (_fmt(ax0 + dA[0]), _fmt(-(ay0 + dA[1])), _fmt(cx), _fmt(-cy),
                                    _fmt(ax3 + dB[0]), _fmt(-(ay3 + dB[1])))
    out = ['<path d="%s"%s stroke-linejoin="round" stroke-linecap="round"/>' % (line, _paint_svg(a, False))]
    for v in paths:
        d = "M" + "L".join("%s %s" % (_fmt(x), _fmt(-y)) for x, y in v) + ("Z" if filled else "")
        out.append('<path d="%s"%s stroke-linejoin="round" stroke-linecap="round"/>' % (d, _paint_svg(a, filled)))
    return "".join(out)


def _point(bez, t):
    (x0, y0), (x1, y1), (x2, y2) = bez
    u = 1 - t
    return u * u * x0 + 2 * u * t * x1 + t * t * x2, u * u * y0 + 2 * u * t * y1 + t * t * y2


def _split(bez, t):
    """The two halves of a quadratic Bezier curve at t (de Casteljau)."""
    (x0, y0), (x1, y1), (x2, y2) = bez
    # (as matplotlib's (1 - t) p + t q: no difference of two points, which
    # overflows for points near the double limit on either side)
    u = 1 - t
    a = (x0 * u + x1 * t, y0 * u + y1 * t)
    b = (x1 * u + x2 * t, y1 * u + y2 * t)
    m = (a[0] * u + b[0] * t, a[1] * u + b[1] * t)
    return [(x0, y0), a, m], [m, b, (x2, y2)]


def _clip(bez, inside, at_start):
    """The curve from where it leaves the region `inside` (at_start), or up to
    where it enters it; unchanged if both ends are on the same side."""
    if inside(*bez[0]) == inside(*bez[2]):
        return bez
    left, right = _clip_parts(bez, inside)
    return right if at_start else left


def _wedge(x0, y0, x1, y1, head_dist, cos_t, sin_t, lw):
    """A head at (x1, y1) for a line coming from (x0, y0), moved back so that
    its stroke ends at the point (matplotlib's _get_arrow_wedge)."""
    dx, dy = x0 - x1, y0 - y1
    d = math.hypot(dx, dy) or 1
    pad = 0.5 * lw / sin_t
    ddx, ddy = pad * dx / d, pad * dy / d
    dx, dy = dx / d * head_dist, dy / d * head_dist
    dx1, dy1 = cos_t * dx + sin_t * dy, -sin_t * dx + cos_t * dy
    dx2, dy2 = cos_t * dx - sin_t * dy, sin_t * dx + cos_t * dy
    return [(x1 + ddx + dx1, y1 + ddy + dy1), (x1 + ddx, y1 + ddy), (x1 + ddx + dx2, y1 + ddy + dy2)], (ddx, ddy)


def _cos_sin(x0, y0, x1, y1):
    d = math.hypot(x1 - x0, y1 - y0)
    return (0.0, 0.0) if d == 0 else ((x1 - x0) / d, (y1 - y0) / d)


def _normals(cx, cy, cos_t, sin_t, length):
    return (cx + length * sin_t, cy - length * cos_t), (cx - length * sin_t, cy + length * cos_t)


def _parallels(bez, width):
    """Two quadratic curves `width` either side of bez (matplotlib's get_parallels)."""
    (c1x, c1y), (cmx, cmy), (c2x, c2y) = bez
    t1 = _cos_sin(c1x, c1y, cmx, cmy)
    t2 = _cos_sin(cmx, cmy, c2x, c2y)
    a1 = math.atan2(c1x - cmx, c1y - cmy)
    a2 = math.atan2(cmx - c2x, cmy - c2y)
    if abs(abs(a1 - a2) - math.pi) < 1e-5:  # (folded back on itself: a straight line)
        t1 = t2 = _cos_sin(c1x, c1y, c2x, c2y)
    l1, r1 = _normals(c1x, c1y, t1[0], t1[1], width)
    l2, r2 = _normals(c2x, c2y, t2[0], t2[1], width)
    sides = []
    for p1, p2 in ((l1, l2), (r1, r2)):
        m = _intersection(p1, t1, p2, t2)
        sides.append([p1, m if m else ((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2), p2])
    return sides


def _intersection(p1, t1, p2, t2):
    a, b, c, d = t1[1], -t1[0], t2[1], -t2[0]
    det = a * d - b * c
    if abs(det) < 1e-12:
        return None
    r1, r2 = t1[1] * p1[0] - t1[0] * p1[1], t2[1] * p2[0] - t2[0] * p2[1]
    return (d * r1 - b * r2) / det, (-c * r1 + a * r2) / det


def _wedged(bez, width, w1=1.0, wm=0.5, w2=0.0):
    """Two quadratic curves narrowing from width*w1 to width*w2 either side
    of bez (matplotlib's make_wedged_bezier2)."""
    (c1x, c1y), (cmx, cmy), (c3x, c3y) = bez
    t1 = _cos_sin(c1x, c1y, cmx, cmy)
    t2 = _cos_sin(cmx, cmy, c3x, c3y)
    l1, r1 = _normals(c1x, c1y, t1[0], t1[1], width * w1)
    l3, r3 = _normals(c3x, c3y, t2[0], t2[1], width * w2)
    c12, c23 = ((c1x + cmx) / 2, (c1y + cmy) / 2), ((cmx + c3x) / 2, (cmy + c3y) / 2)
    c123 = ((c12[0] + c23[0]) / 2, (c12[1] + c23[1]) / 2)
    t123 = _cos_sin(c12[0], c12[1], c23[0], c23[1])
    l2, r2 = _normals(c123[0], c123[1], t123[0], t123[1], width * wm)
    # (the control point of the curve through the three points at t = 0, 1/2, 1)
    ctl = lambda p, m, q: [p, (0.5 * (4 * m[0] - (p[0] + q[0])), 0.5 * (4 * m[1] - (p[1] + q[1]))), q]
    return ctl(l1, l2, l3), ctl(r1, r2, r3)


def _simple(bez, head_length, head_width, tail_width):
    """The "simple" arrow's outline (matplotlib's ArrowStyle.Simple)."""
    x2, y2 = bez[2]
    tail = None
    inside = lambda x, y: (x - x2) * (x - x2) + (y - y2) * (y - y2) < head_length * head_length
    if inside(*bez[0]) != inside(*bez[2]):
        tail, head = _clip_parts(bez, inside)
    else:  # (shorter than its head: a straight head, head_length long)
        (x1, y1) = bez[1]
        d = math.hypot(x1 - x2, y1 - y2) or 1
        x0, y0 = x2 + (x1 - x2) / d * head_length, y2 + (y1 - y2) / d * head_length
        head = [(x0, y0), ((x0 + x2) / 2, (y0 + y2) / 2), (x2, y2)]
    hl, hr = _wedged(head, head_width / 2)
    q = lambda p: "%s %s" % (_fmt(p[0]), _fmt(-p[1]))
    if tail is not None:
        tl, tr = _parallels(tail, tail_width / 2)
        return "M%sQ%s %sL%sQ%s %sQ%s %sL%sQ%s %sZ" % (q(tr[0]), q(tr[1]), q(tr[2]), q(hr[0]), q(hr[1]), q(hr[2]),
                                                      q(hl[1]), q(hl[0]), q(tl[2]), q(tl[1]), q(tl[0]))
    return "M%sQ%s %sQ%s %sZ" % (q(hr[0]), q(hr[1]), q(hr[2]), q(hl[1]), q(hl[0]))


def _clip_parts(bez, inside):
    """bez split where it crosses the region's edge, found by bisection to
    0.01 pixels, as matplotlib's split_bezier_intersecting_with_closedpath:
    it also stops when the middle point is an end's (huge coordinates, where
    halving no longer moves the point), so that the interval always shrinks;
    and after _HALVINGS steps at most, more than a double's parameter can be
    halved."""
    t0, t1 = 0.0, 1.0
    s, e = _point(bez, t0), _point(bez, t1)
    s_in = inside(*s)
    for _ in range(_HALVINGS):
        if math.hypot(s[0] - e[0], s[1] - e[1]) < 0.01:
            break
        tm = (t0 + t1) / 2
        m = _point(bez, tm)
        m_in = inside(*m)
        if s_in != m_in:
            t1 = tm
            if e == m:
                break
            e = m
        else:
            t0 = tm
            if s == m:
                break
            s, s_in = m, m_in
    return _split(bez, (t0 + t1) / 2)


def set_xy(t, xy):
    """Annotation.xy = xy: the point annotated (the object given, read when drawn)"""
    _, xk, xc = t.options["_xy"]
    t.options["_xy"] = (xy, xk, xc)
    refresh_xy(t)


def refresh_xy(t):
    """the annotated point read now, as matplotlib reads Annotation.xy when it draws (a list changed since, too):
    where the text is placed from (offset text coordinates), the arrow's end and the annotation_clip check; a NaN
    point draws nothing of the annotation (an infinite one goes on, to matplotlib's errors)"""
    o = t.options
    xy, xk, xc = o["_xy"]
    try:
        x, y = float(xy[0]) * xk, float(xy[1]) * xk
    except (TypeError, ValueError, IndexError):
        return  # (a value that isn't a number (a date): as placed when made)
    # (a NaN point: text placed from it not drawn; text placed on its own drawn, its arrow not (an infinity goes on,
    # to matplotlib's errors))
    o["_xy_bad"] = math.isnan(x) or math.isnan(y)
    if "offset" in o and not o["_xy_bad"]:
        t.x, t.y = x, y
    if o.get("only_inside") is not None:
        o["only_inside"] = (x, y, {"coords": xc})
    if o.get("arrow"):
        o["arrow"]["end"] = (x, y, xc)


def arrow_extents(paths):
    """(x0, y0, x1, y1) of an annotation arrow's paths (M, L and Q commands): their points', each quadratic curve's
    extremes included; None if none is finite."""
    xs, ys = [], []
    for d in re.findall(r' d="([^"]*)"', paths):
        cur = None
        for cmd, args in re.findall(r'([MLQ])([^MLQZ]*)', d):
            v = [float(t) for t in re.findall(r'[-+]?(?:[0-9]*\.?[0-9]+(?:e[-+]?[0-9]+)?|nan|inf)', args)]
            pts = list(zip(v[0::2], v[1::2]))
            if cmd == "Q" and cur is not None and len(pts) == 2:
                (cx, cy), (ex, ey) = pts
                for a, c, e, out in ((cur[0], cx, ex, xs), (cur[1], cy, ey, ys)):
                    den = a - 2 * c + e
                    if den:
                        t = (a - c) / den
                        if 0 < t < 1:
                            out.append((1 - t) ** 2 * a + 2 * t * (1 - t) * c + t * t * e)
                pts = pts[1:]
            for px, py in pts:
                xs.append(px)
                ys.append(py)
            if pts:
                cur = pts[-1]
    xs = [v for v in xs if math.isfinite(v)]
    ys = [v for v in ys if math.isfinite(v)]
    return (min(xs), min(ys), max(xs), max(ys)) if xs and ys else None


def arrow_box(t, P, p):
    """The box (x0, y0, x1, y1) in pixels of the arrow of the annotation t at the anchor p, as drawn; None for none"""
    a = t.options.get("arrow")
    if not a:
        return None
    x0, y0, x1, y1 = _measured_extent(t, p)
    b = t.options.get("box")
    clip = None
    if b:
        rot = float(t.options.get("rotation", 0) or 0)
        rect, centre = _box_rect(t, p, (x0, y0, x1, y1), b["pad"], rot)
        clip = _box_clip(rect, rot, centre, b)
    try:
        return arrow_extents(_arrow_svg(a, P, (x0, y0, x1, y1), clip, t.string))
    except (ValueError, ArithmeticError):
        return None


def set_size(t, size_pt):
    """the font size of a text or annotation changed: its arrow's heads (without a mutation_scale of their own) and an
    offset in font sizes with it, as matplotlib reads them when it draws; a YAArrow look-alike's are in points"""
    o = t.options
    old, o["fontsize"] = o["fontsize"], size_pt * PT
    a = o.get("arrow")
    if a and not a["own_ms"]:
        new = o["fontsize"]
        if a.get("yaarrow"):
            for k in ("head_length", "head_width", "tail_width"):
                a[k] = a[k] * a["ms"] / new
        a["ms"] = new
    if o.get("_tk_size"):
        o["_tk"] = o["fontsize"]
        if o.get("offset") and old:
            o["offset"] = tuple(v / old * o["fontsize"] for v in o["offset"])


def set_text_position(t, xy):
    """Annotation.set_position: the text's place, the offset from the point for offset coordinates (matplotlib's
    xyann), else the place itself; in textcoords' units, as matplotlib's (points scaled to pixels, #13518)"""
    o = t.options
    k = o.get("_tk", 1)
    if "offset" in o:
        o["offset"] = (float(xy[0]) * k, float(xy[1]) * k)
    else:
        t.x, t.y = float(xy[0]) * k, float(xy[1]) * k
