"""plot of polyshapes: the Polygon object and its drawing (geometry_polyshape.py)."""
import numpy as np

import _matlab as _m
import _matlab_plot as mp

_DASHES = {"--": "6,3", ":": "1,2", "-.": "6,2,1,2"}


class Polygon(mp.Patch):
    """a polyshape's picture: its regions filled, its boundaries drawn"""
    _mclass = "matlab.graphics.primitive.Polygon"
    TYPE = "polygon"

    def defaults(self):
        return {"FaceColor": mp._rgb_value(mp.COLOR_ORDER[0]), "FaceAlpha": 0.35, "EdgeColor": mp._rgb_value((0, 0, 0)), "LineWidth": 0.5,
                "LineStyle": _m.Char("-"), "Shape": np.zeros((0, 0)), "EdgeAlpha": 1.0, "DisplayName": _m.Char("")}

    def set_prop(self, k, value):
        if k == "Shape" and (getattr(value, "mclass", "") != "polyshape" or len(value.a) != 1):
            raise _m._err("Shape must be a scalar polyshape.")
        if k in ("FaceAlpha", "EdgeAlpha") and not (_m._isnumlike(value) and _m._numel(value) == 1 and 0 <= mp._f(value) <= 1):
            raise _m._err("%s must be a number from 0 to 1." % k)
        if k == "LineStyle" and mp._m._text(value) not in ("-", "--", ":", "-.", "none"):
            raise _m._err("LineStyle must be \"-\", \"--\", \":\", \"-.\" or \"none\".")
        mp.GObj.set_prop(self, k, value)

    def rings(self):
        s = self.props["Shape"]
        return s.a[0].rings if getattr(s, "mclass", "") == "polyshape" else []

    def extent(self, axis):
        if axis not in "xy":
            return None
        v = [p["xy".index(axis)] for r in self.rings() for p in r]
        return (min(v), max(v)) if v else None

    def crange(self):
        return None

    def used(self, corners_allowed=None):
        raise _m._err("A polyshape in axes seen in 3-D is not supported in Sagebrush.")

    def draw_polygon(self, mx, label, fy):
        """in 2-D axes (lib/_matlab_plot.py, _draw_axes)"""
        def color(k):
            v = self.props[k]
            return None if _m._istext(v) and _m._text(v) == "none" else mp._hex(mp._rgbof(v))
        style = _m._text(self.props["LineStyle"])
        edge = color("EdgeColor") if style != "none" else None
        if self.rings():
            mx._add(_Fill([[(x, fy(y)) for x, y in r] for r in self.rings()], color("FaceColor"), mp._f(self.props["FaceAlpha"]), edge,
                          mp._f(self.props["EdgeAlpha"]), mp._lw(self.props["LineWidth"]), _DASHES.get(style), label))


class _Fill(mp._Primitive):
    """closed rings, filled where an odd number of them goes around"""
    kind = "polygon"

    def __init__(self, rings, fill, alpha, edge, edge_alpha, width, dash, label):
        mp._Primitive.__init__(self, color=fill or "none", legend_edge=edge, **({"label": label} if label else {}))
        self.rings, self.fill, self.alpha, self.edge, self.edge_alpha, self.width, self.dash = rings, fill, alpha, edge, edge_alpha, width, dash

    def bbox(self):
        xs, ys = [p[0] for r in self.rings for p in r], [p[1] for r in self.rings for p in r]
        return min(xs), max(xs), min(ys), max(ys)

    def svg(self, P):
        num = mp._gfmt
        d = ""
        for r in self.rings:
            q = [P.map(x, y) for x, y in r]
            if any(t is None for t in q):
                return ""
            d += "M" + "L".join(num(x) + " " + num(y) for x, y in q) + "Z"
        a = ' fill="%s" fill-rule="evenodd"' % mp._gesc(self.fill or "none")
        if self.fill and self.alpha < 1:
            a += ' fill-opacity="%s"' % num(self.alpha)
        if self.edge:
            a += ' stroke="%s" stroke-width="%s" stroke-linejoin="round"' % (mp._gesc(self.edge), num(self.width))
            if self.edge_alpha < 1:
                a += ' stroke-opacity="%s"' % num(self.edge_alpha)
            if self.dash:
                a += ' stroke-dasharray="%s"' % self.dash
        return '<path d="%s"%s/>' % (d, a)

    def describe(self):
        return "polyshape of %d boundaries" % len(self.rings)


def plot(nargout, args, cls):
    """plot(p, Name, Value, ...), plot(ax, p, ...): a Polygon for each element, in the axes' next colors"""
    ax, args = mp._axes_arg(args)
    if not args or type(args[0]) is not cls:
        raise _m._err("plot: the polyshape must be the first input after the axes.")
    p, rest = args[0], args[1:]
    if len(rest) % 2 or not all(_m._istext(n) for n in rest[::2]):
        raise _m._err("plot: after a polyshape come names and values.")
    props = {_m._text(rest[i]): rest[i + 1] for i in range(0, len(rest), 2)}
    ax.newplot()
    out = []
    for k in range(len(p.a)):
        g = Polygon(ax, Shape=cls([p.a[k]]), FaceColor=mp._rgb_value(ax.next_color()))
        mp._make(g, props)
        out.append(g)
    if nargout == 0:
        return _m.NOVAL
    return out[0] if len(out) == 1 else _m.HandleArr(out, p.shape)
