"""An Axes' titles and axis labels drawn with the properties their Texts have beyond the string, size and weight: their
place (loc, x, y, pad, labelpad), color, alpha, rotation, style and box, as matplotlib places and draws them. Loaded with
an Axes' first title or label."""

import math

from _graphics import _ASCENT, _DESCENT, Text as _GText, to_color
from matplotlib.text import _PT, _is_bold


def _own(t):
    """whether a title's or label's Text has a property the panel's own drawing of it doesn't take"""
    return not t._page_color or t._alpha is not None or t._bbox is not None or t._slant != "normal"


def _usual(ax, t):
    """whether a title in a theme's text color is as the panel draws it, that color its own: one no larger than the
    default (the panel puts a larger one farther off)"""
    return t._alpha is None and t._bbox is None and t._slant == "normal" and t._size <= 12 \
        and t._drawn_color() == ax._style.get("title_color")


def titles(ax, o):
    """the Axes' titles drawn here, None when its one title is as the panel draws it; o["title"] '' for none visible"""
    opts = ax._opts
    texts, strings = opts.get("_title_texts") or {}, opts.get("_titles") or {}
    shown = [(loc, texts[loc]) for loc in ("center", "left", "right") if loc in texts and strings.get(loc) and drawn(texts[loc])]
    if not texts:
        return None
    if not shown:
        o["title"] = ""
        return None
    o["title_z"] = [t.zorder for _, t in shown]
    # (their y, None where they are placed above the tick labels over the plot, whatever y they have: the last set_title
    # was given none, as matplotlib's _autotitlepos)
    pad = opts.get("_title_pad")
    y = {k: None if opts.get("_title_auto", True) else t._y for k, t in shown}
    loc, t = shown[0]
    if len(shown) == 1 and loc == "center" and "\n" not in strings[loc] and (not _own(t) or _usual(ax, t)) \
            and pad is None and y[loc] is None and t._x == 0.5 and (t._ha, t._va) == ("center", "baseline") \
            and not t._rotation and t._size * _PT == o.get("title_size"):
        # (its own weight: the title set last can be another, not shown)
        o["title"], o["title_weight"] = strings[loc], "bold" if t._bold() else "normal"
        return None
    # (the panel's room and description by the title set last, or one that shows)
    if opts.get("_title_drawn") not in [k for k, _ in shown]:
        o["title"] = strings[loc]
    o["title_size"] = max(t._size for _, t in shown) * _PT
    out = [_Drawn("title", t, strings[k], pad, y[k]) for k, t in shown]
    for d in out:
        d.all = out
    return out


def drawn(t):
    """whether anything of a title's or label's Text is drawn: a transparent one still has its box"""
    return t._visible and (t._alpha != 0 or t._bbox is not None)


def label(ax, a, o):
    """axis a's label drawn here, None when it is as the panel draws it"""
    t = (ax.__dict__.get("_texts") or {}).get(a)
    if t is None:
        return None
    # (a horizontal label's own x and va, a vertical one's y and va: what sets it off from the panel's)
    at, turn = (t._x, 0) if a == "x" else (t._y, 90)
    if "\n" not in o[a + "label"] and not _own(t) and not t._va_given and at == 0.5 and t._ha == "center" \
            and t._rotation == turn and t._size * _PT == o.get(a + "label_size", o.get("label_size")):
        return None
    return _Drawn(a, t, o[a + "label"])


def add_room(own, o, height):
    """o["text_far"]: how far each reaches out of the room the panel leaves for a usual one; height, about the plot's"""
    far = {}
    for a in ("x", "y", "title"):
        texts = (own[a] or []) if a == "title" else [own[a]] if own.get(a) else []
        far[a] = max([d.beyond(o, height) for d in texts], default=0)
    o["text_far"] = far


class _Drawn:
    """one of them: svg(P, x, y, o) where (x, y) is the panel's own place for it"""

    def __init__(self, kind, text, string, pad=None, y=None):
        self.kind, self.text, self.string, self.pad, self.y = kind, text, string, pad, y

    def extent(self, va):
        """the box of its lines about its place, (x0, y0, x1, y1)"""
        from matplotlib._annotations import _measured_extent
        t = self.text
        return _measured_extent(_text(t, self.string, None, va, t._mode or ("anchor" if self.kind == "y" else None)), (0, 0))

    def beyond(self, o, height):
        """how far it reaches out of the panel's room for a usual title or label, and 2 pixels, if it does"""
        t, kind = self.text, self.kind
        if not drawn(t):
            return 0
        right, over = o.get("yaxis_side") == "right", o.get("xaxis_side") == "top"
        va = t._va if kind == "title" or t._va_given else ("baseline" if over else "top") if kind == "x" else "top" if right else "bottom"
        x0, y0, x1, y1 = self.extent(va)
        if kind == "title":
            size = float(o.get("title_size", 14))
            off = 14 if self.pad is None and self.y is None else (6 if self.pad is None else self.pad) * _PT
            off = max(off, y1) if self.y is None else off + (self.y - 1) * height
            return max(0, off - y0 + 2 - (size + 18))
        size = float(o.get(kind + "label_size", o.get("label_size", 12)))
        if kind == "x":
            return 0 if over else max(0, (1 - _ASCENT) * size + y1 + 2 - (size * 1.3 + 4))
        return max(0, (x1 if right else -x0) + 2 - (size + 6))

    def svg(self, P, x, y, o):
        t, kind, va, mode, above = self.text, self.kind, self.text._va, self.text._mode, None
        if kind == "title":
            size = float(o.get("title_size", 14))
            px = P.left + t._x * P.w
            if self.y is not None:
                py = P.top + (1 - self.y) * P.h - (6 if self.pad is None else self.pad) * _PT
            else:
                # (above what the panel's title clears, the tick labels over the plot, and never into it)
                above = y + max(8, size * 0.6 + 4)
                # (a title larger than usual no farther off than the usual one)
                py = max(y, above - 14) if self.pad is None else above - self.pad * _PT
                if self.pad is None:
                    # (all of the Axes' titles as much nearer, to matplotlib's 6 points, as the highest needs to be in the
                    # figure: an Axes placed exactly has no room of its own for one)
                    high = max(-d.extent(d.text._va)[1] for d in self.all if d.y is None)
                    py += min(max(0, high + 1 - py), max(0, above - 6 * _PT - py))
            usual = o.get("title_color")
        else:
            size, usual = float(o.get(kind + "label_size", o.get("label_size", 12))), o.get("label_color")
            if kind == "x":
                # (y, the panel's baseline: the label's, over the plot, else its top edge is what is placed)
                over = o.get("xaxis_side") == "top"
                px, py = P.left + t._x * P.w, y if over else y - _ASCENT * size
                va = va if t._va_given else "baseline" if over else "top"
            else:
                # (x, the middle of the panel's: its edge towards the plot)
                right = o.get("yaxis_side") == "right"
                half = (_ASCENT + _DESCENT) * size / 2
                px, py = x - half if right else x + half, P.top + (1 - t._y) * P.h
                va = va if t._va_given else "top" if right else "bottom"
                mode = "anchor" if mode is None else mode
        return _text_svg(t, self.string, px, py, usual, va, mode, P, above)


def _text(t, string, usual, va, mode):
    """the Text t as _graphics' own"""
    return _GText(string, 0, 0, fontsize=t._size * _PT, color=usual if t._page_color else t._drawn_color(), horizontal_alignment=t._ha,
                  vertical_alignment=va, rotation=t._rotation, rotation_mode=mode or "default",
                  weight="bold" if _is_bold(t._weight) else None, alpha=t._alpha, slant=t._slant)


def _text_svg(t, string, px, py, usual, va, mode, P=None, above=None):
    """the Text t drawn at the pixel (px, py) as matplotlib draws it there: its color, or usual where none is given;
    above, the pixel its lowest one stays over"""
    if not t._visible:
        return ""
    g = _text(t, string, usual, va, mode)
    from matplotlib._annotations import annotation_svg, text_box, _measured_extent
    if above is not None:
        py = min(py, py + above - _measured_extent(g, (px, py))[3])
    if t._bbox is not None:
        g.options["box"] = text_box(t._bbox, t._size)
    p, turn = (px, py), t._rotation % 360
    if va != "baseline" and (not turn or mode == "anchor"):
        # (placed by its baseline, along its own direction, where an SVG's text has its place)
        down, th = g._box(p)[0][-1] - py, math.radians(-turn)
        p = (px - math.sin(th) * down, py + math.cos(th) * down)
        g.options["vertical_alignment"] = "baseline"
    return annotation_svg(g, P, p)


class figure_title:
    """a figure's title (suptitle) with a place, color, turn or box of its own: svg(width, height, base), base the
    baseline of one as usual"""

    def __init__(self, text, string):
        self.text, self.string = text, string

    def svg(self, width, height, base):
        t = self.text
        usual = (t._y, t._va, t._rotation) == (0.98, "top", 0) and "\n" not in self.string
        return _text_svg(t, self.string, t._x * width, base if usual else (1 - t._y) * height, None,
                         "baseline" if usual else t._va, t._mode)


def more(art, kw):
    """an Axes' text or annotation given the properties in kw that Axes.text and Axes.annotate don't read themselves"""
    from matplotlib.text import Text, _FONT_KEYS, _PROPS, _set_props
    t, o = Text(), art._prim.options
    given = {k: v for k, v in kw.items() if k in ("alpha", "visible", "style", "fontstyle", "backgroundcolor") or k in _FONT_KEYS
             or k not in _PROPS and k not in _READ}
    if kw.get("bbox") is not None:
        given.pop("backgroundcolor", None)  # (the box given after it, as matplotlib's Text.update)
    _set_props(t, given, "'%s' object has no property %%r" % ("Annotation" if hasattr(art, "xy") else "Text"), new=True)
    if t._alpha is not None:
        art.set_alpha(t._alpha)
    if not t._visible:
        o["hidden"] = True
    if t._slant != "normal":
        o["slant"] = t._slant
    if t._bbox is not None:
        art.set_bbox(t._bbox)


# (what Axes.text and Axes.annotate read, and an Annotation's own arguments)
_READ = frozenset("""fontsize size color c ha va horizontalalignment verticalalignment rotation rotation_mode transform bbox
    zorder clip_on in_layout ma multialignment weight fontweight x y position annotation_clip""".split())
