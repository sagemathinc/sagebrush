"""An Axes' titles and axis labels drawn with the properties their Texts have beyond the string, size and weight: their
place (loc, x, y, pad, labelpad), color, alpha, rotation, style and box, as matplotlib places and draws them. Loaded when
an Axes has such a Text."""

import math

from _graphics import _ASCENT, _DESCENT, Text as _GText, to_color
from matplotlib.text import _PT, _is_bold


def _own(t):
    """whether a title's or label's Text has a property the panel's own drawing of it doesn't take"""
    return not t._page_color or t._alpha is not None or t._bbox is not None or t._slant != "normal"


def titles(ax, o):
    """the Axes' titles drawn here, None when its one title is as the panel draws it; o["title"] '' for none visible"""
    opts = ax._opts
    texts, strings = opts.get("_title_texts") or {}, opts.get("_titles") or {}
    shown = [(loc, texts[loc]) for loc in ("center", "left", "right")
             if loc in texts and strings.get(loc) and texts[loc]._visible and texts[loc]._alpha != 0]
    if not texts:
        return None
    if not shown:
        o["title"] = ""
        return None
    # (their y, None where the panel places them: above the tick labels over the plot)
    pad = opts.get("_title_pad")
    y = {k: None if t._y == 1.0 and opts["_title_y"].get(k) is None else t._y for k, t in shown}
    loc, t = shown[0]
    if len(shown) == 1 and loc == "center" and not _own(t) and pad is None and y[loc] is None and t._x == 0.5 \
            and (t._ha, t._va) == ("center", "baseline") and not t._rotation and t._size * _PT == o.get("title_size"):
        o["title"] = strings[loc]
        return None
    # (the panel's room and description by the title set last, or one that shows)
    if opts.get("_title_drawn") not in [k for k, _ in shown]:
        o["title"] = strings[loc]
    o["title_size"] = max(t._size for _, t in shown) * _PT
    return [_Drawn("title", t, strings[k], pad, y[k]) for k, t in shown]


def label(ax, a, o):
    """axis a's label drawn here, None when it is as the panel draws it"""
    t = (ax.__dict__.get("_texts") or {}).get(a)
    if t is None:
        return None
    # (a horizontal label's own x and va, a vertical one's y and va: what sets it off from the panel's)
    at, usual = (t._x, (0, "top")) if a == "x" else (t._y, (90, "bottom"))
    if not _own(t) and at == 0.5 and t._ha == "center" and (t._rotation, t._va) == usual \
            and t._size * _PT == o.get("label_size"):
        return None
    return _Drawn(a, t, o[a + "label"])


class _Drawn:
    """one of them: svg(P, x, y, o) where (x, y) is the panel's own place for it"""

    def __init__(self, kind, text, string, pad=None, y=None):
        self.kind, self.text, self.string, self.pad, self.y = kind, text, string, pad, y

    def svg(self, P, x, y, o):
        t, kind, va, mode = self.text, self.kind, self.text._va, self.text._mode
        if kind == "title":
            size = float(o.get("title_size", 14))
            px = P.left + t._x * P.w
            if self.y is not None:
                py = P.top + (1 - self.y) * P.h - (6 if self.pad is None else self.pad) * _PT
            elif self.pad is not None:
                # (above what the panel's title clears: the tick labels over the plot)
                py = y + max(8, size * 0.6 + 4) - self.pad * _PT
            else:
                py = y
            usual = o.get("title_color")
        else:
            size, usual = float(o.get("label_size", 12)), o.get("label_color")
            if kind == "x":
                # (y, the panel's baseline: the label's top edge, or its bottom one above the plot)
                above = o.get("xaxis_side") == "top"
                px, py = P.left + t._x * P.w, y + _DESCENT * size if above else y - _ASCENT * size
                va = "bottom" if above and va == "top" else va
            else:
                # (x, the middle of the panel's: its edge towards the plot)
                right = o.get("yaxis_side") == "right"
                half = (_ASCENT + _DESCENT) * size / 2
                px, py = x - half if right else x + half, P.top + (1 - t._y) * P.h
                va = "top" if right and va == "bottom" else va
                mode = "anchor" if mode is None else mode
        color = usual if t._page_color else t._drawn_color()
        g = _GText(self.string, 0, 0, fontsize=t._size * _PT, color=color, horizontal_alignment=t._ha, vertical_alignment=va,
                   rotation=t._rotation, rotation_mode=mode or "default", weight="bold" if _is_bold(t._weight) else None,
                   alpha=t._alpha, slant=t._slant)
        from matplotlib._annotations import annotation_svg, text_box
        if t._bbox is not None:
            g.options["box"] = text_box(t._bbox, t._size)
        p, turn = (px, py), t._rotation % 360
        if va != "baseline" and (not turn or mode == "anchor"):
            # (placed by its baseline, along its own direction, where an SVG's text has its place)
            down, th = g._box(p)[0][-1] - py, math.radians(-turn)
            p = (px - math.sin(th) * down, py + math.cos(th) * down)
            g.options["vertical_alignment"] = "baseline"
        return annotation_svg(g, P, p)
