"""The light around the points and curves of a 2D plot on a dark ground.

A curve is infinitely thin; what is drawn of it is a thin bright line, exact, and around it a soft light. The light is made
of a few wide, nearly clear strokes under all the curves, each further in than the last: no filter, so that a page, a
PNG and a PDF show the same picture. It is always under what it belongs to, so it hides neither a curve nor a word.
"""

import math
import re

NIGHT, INK, DARK_INK = "#070813", "#f6f4ff", "#1d1c24"

# How much light there is beside a line, by the distance in pixels: a line of light 9 wide, blurred, falling off softly to
# nothing at 30, and a little more close to the line.
def _beside(d):
    return (.255 * math.exp(-(d / 17.0) ** 2.6) + .13 * math.exp(-(d / 5.0) ** 2)) * _smooth((30 - d) / 8)


def _smooth(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def _around(r):
    """The light around a point, by the distance in the point's own radii."""
    return .62 * max(0.0, 1 - r / 3.4) ** 1.7


def _steps(light, far, near, most):
    """[(distance, opacity)] of shapes laid one over the other, each further in, that make up `light`: every one adds the
    same small amount, so that no edge of one is seen."""
    top, out, cover, d = light(near), [], 0.0, far
    for i in range(most):
        want = top * (i + .5) / most
        lo, hi = near, far
        for _ in range(30):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if light(mid) > want else (lo, mid)
        level = top * (i + 1) / most
        out.append((lo, 1 - (1 - level) / (1 - cover)))
        cover = level
    return out


# the most the curves of one picture may weigh with their light, in letters of SVG; above it the light has fewer strokes
_MOST = 400000


def _coarse(d, near=.35):
    """A path's points, without those that lie within about `near` pixels of the line through their neighbours kept: a soft
    light needs no more. One pass, however many there are: from the last point kept, the directions that pass within `near`
    of each point since; the line goes on while the next point is in one of them, and doesn't turn back."""
    hypot, atan2, asin = math.hypot, math.atan2, math.asin
    out = []
    for piece in d.split("M")[1:]:
        q = [tuple(map(float, p.split())) for p in piece.split("L")]
        keep = [q[0]]
        (x, y), far, lo, hi, last = q[0], 0.0, None, None, q[0]
        for p in q[1:]:
            a, b = p[0] - x, p[1] - y
            n = hypot(a, b)
            if lo is not None:
                t = atan2(b * c - a * s, a * c + b * s)  # (the angle from the first direction, (c, s))
                if n < far - near or not lo <= t <= hi:
                    keep.append(last)
                    x, y = last
                    a, b, far, lo = p[0] - x, p[1] - y, 0.0, None
                    n = hypot(a, b)
            if n > near:
                w = asin(near / n)
                if lo is None:
                    c, s, lo, hi = a / n, b / n, -w, w
                else:
                    lo, hi = max(lo, t - w), min(hi, t + w)
                far = max(far, n)
            last = p
        if len(q) > 1:
            keep.append(last)
        out.append("M" + "L".join("%.4g %.4g" % p for p in keep))
    return "".join(out)


def ground(color):
    """The colour behind a picture and that of its words, both "#rrggbb"; (None, None) for the page's own."""
    if color is None:
        return None, None
    if color == "night":
        return NIGHT, INK
    from _graphics import CSS_COLORS, to_color
    c = to_color(color)
    c = CSS_COLORS.get(str(c).lower(), c)
    m = re.fullmatch("#([0-9a-fA-F]{6})", str(c))
    if m is None:
        raise ValueError("Invalid color: %r" % (color,))
    r, g, b = (int(m[1][i:i + 2], 16) / 255 for i in (0, 2, 4))
    return c.lower(), DARK_INK if 0.299 * r + 0.587 * g + 0.114 * b > 0.5 else INK


_SPOT = r'<circle cx="([^"]*)" cy="([^"]*)" r="([^"]*)" fill="(?!none)([^"]*)"'


def _strength(p, dark):
    g = p.options.get("glow")
    if g is None:
        return 1.0 if dark else 0.0
    g = float(g)
    if not 0 <= g <= 2:
        raise ValueError("glow must be between 0 and 2, not %r" % (p.options["glow"],))
    return g


def _alpha(p):
    """How opaque a primitive is: its light is no more so, and there is none around an invisible one."""
    a = p.options.get("alpha")
    return 1.0 if a is None else min(1.0, max(0.0, float(a)))


class Light:
    """What is drawn first in a panel: the light of the lines and points `prims` (each with its strength)."""
    kind = "light"
    _z_line = -1e9  # (under the rest when they are ordered by zorder)

    def __init__(self, prims):
        self.lit, self.options = prims, {"zorder": None}

    bbox = legend = lambda self: None

    def svg(self, P):
        from _graphics import _fmt
        curves, out = [], []
        spots = []
        for p, k in self.lit:
            svg, k = p.svg(P.of(p)), k * _alpha(p)
            if k <= 0:
                continue
            if p.kind == "line":
                m = re.match(r'<path d="([^"]*)" fill="none" stroke="([^"]*)" stroke-width="([^"]*)"', svg)
                if m and float(m[3]) > 0:
                    curves.append((_coarse(m[1]), m[2], float(m[3]), k))
            spots += [(m[1], m[2], float(m[3]), m[4], k) for m in re.finditer(_SPOT, svg) if float(m[3]) > 0]
        # (a line's markers are points too)
        rings = _steps(_around, 3.4, .9, 14 if len(spots) <= 200 else 5 if len(spots) <= 2000 else 0)
        for x, y, r, c, k in spots:
            out += ['<circle cx="%s" cy="%s" r="%s" fill="%s" fill-opacity="%.3g"/>' % (x, y, _fmt(r * f), c, min(1, a * k)) for f, a in rings]
        size = sum(len(c[0]) + 120 for c in curves)
        n = max(3, min(24, _MOST // max(1, size)))
        if size * n > 2 * _MOST:
            n = 0
        lines = []
        for d, a in _steps(_beside, 30.0, 0.0, n):
            lines += ['<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="round" stroke-linecap="round" '
                      'stroke-opacity="%.3g"/>' % (q, c, _fmt(2 * d + s), min(1, a * k)) for q, c, s, k in curves]
        return "".join(lines + out)


def _pale(color):
    """How much white the core of a curve needs to stand out from a dark ground: the darker its colour, the more."""
    m = re.fullmatch("#([0-9a-fA-F]{6})", color)
    if m is None:
        from _graphics import CSS_COLORS
        m = re.fullmatch("#([0-9a-fA-F]{6})", str(CSS_COLORS.get(color.lower(), "")))
        if m is None:
            return .3
    r, g, b = (int(m[1][i:i + 2], 16) / 255 for i in (0, 2, 4))
    return .15 + .45 * max(0.0, 1 - (0.299 * r + 0.587 * g + 0.114 * b) / .6)


class Core:
    """What lies over a curve or a point that glows on a dark ground: a little white on the curve, so that it is brighter
    than its light, and on a point the gleam and the fine edge of a pearl."""
    kind = "light"

    def __init__(self, prim):
        from _graphics import _z_of
        self.of, self.options, self._z_line = prim, {"zorder": prim.options.get("zorder")}, _z_of(prim)

    bbox = legend = lambda self: None

    def svg(self, P):
        from _graphics import _fmt
        svg, a = self.of.svg(P.of(self.of)), _alpha(self.of)
        if a <= 0:
            return ""
        out = []
        m = re.match(r'<path d="[^"]*" fill="none" stroke="([^"]*)" stroke-width="([^"]*)"[^>]*/>', svg) if self.of.kind == "line" else None
        if m and float(m[2]) > 0:
            path = re.sub(' stroke-opacity="[^"]*"', "", m[0])
            out.append(re.sub(' stroke="[^"]*"', ' stroke="#ffffff" stroke-opacity="%.3g"' % (_pale(m[1]) * a), path, count=1))
        spots = re.findall(_SPOT, svg)
        for x, y, r, _ in spots if len(spots) <= 2000 else ():
            r = float(r)
            if r < 2.5:
                continue
            for f, o in ((.62, .25), (.4, .4), (.2, .75)):
                out.append('<circle cx="%s" cy="%s" r="%s" fill="#ffffff" fill-opacity="%.3g"/>' % (
                    _fmt(float(x) - .3 * r), _fmt(float(y) - .34 * r), _fmt(f * r), o * a))
            out.append('<circle cx="%s" cy="%s" r="%s" fill="none" stroke="#ffffff" stroke-width="0.8" stroke-opacity="%.3g"/>' % (x, y, _fmt(r), .67 * a))
        return "".join(out)


def lit(prims, dark):
    """The primitives with their light under them (the same list when none has any)."""
    some = {id(p): (p, _strength(p, dark)) for p in prims if p.kind in ("line", "points")}
    some = {i: v for i, v in some.items() if v[1] > 0}
    if not some:
        return prims
    out = [Light(list(some.values()))]
    for p in prims:
        out.append(p)
        if dark and id(p) in some:
            out.append(Core(p))
    return out


def light_up(panel, color):
    """A panel whose curves and points have the light they have on this ground."""
    ink = ground(color)[1]
    panel.primitives = lit(panel.primitives, ink not in (None, DARK_INK))
    return panel


def _inked(svg, back, ink):
    # (written out, where a plot on the page's own ground says currentColor: a PDF's writer knows black alone by that name)
    return svg.replace('="currentColor"', '="%s"' % ink).replace('style="fill: var(--sb-legend-bg, #fff)"', 'fill="%s"' % back)


def part_on_ground(body, color, box):
    """A part of a picture on a ground of its own: box is its place (x, y, width, height) in pixels."""
    back, ink = ground(color)
    if back is None:
        return body
    from _graphics import _fmt
    x, y, w, h = map(_fmt, box)
    return '<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/><g color="%s" fill="%s">%s</g>' % (x, y, w, h, back, ink, ink, _inked(body, back, ink))


def on_ground(svg, color):
    """The picture on its ground, its words and axes in the ink that can be read there."""
    if color is None:
        return svg
    i = svg.index("</title>") + 8
    w, h = re.search(' width="([^"]*)" height="([^"]*)"', svg).groups()
    x, y = re.search(' viewBox="([^" ]*) ([^" ]*)', svg).groups()
    return svg[:i] + part_on_ground(svg[i:-6], color, map(float, (x, y, w, h))) + "</svg>"


def cell_on_ground(parts, color, box):
    """The panels of one cell of a grid (a picture and its colorbars) on a ground of the cell's own."""
    for k, (panel, _) in enumerate(parts):
        def svg(x, y, w, h, draw=panel.svg, first=not k):
            body, words = draw(x, y, w, h)
            back, ink = ground(color)
            return part_on_ground(body, color, box) if first else '<g color="%s" fill="%s">%s</g>' % (ink, ink, _inked(body, back, ink)), words
        panel.svg = svg
