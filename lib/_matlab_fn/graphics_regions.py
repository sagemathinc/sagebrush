"""xregion, yregion, constantplane and rectangle (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first
call).

The objects draw themselves.  lib/_matlab_plot.py calls, for an object that has them,
- draw(ax, mx, layer, label): in a 2-D axes, at "bottom" (before the plots), "children" (in its place among them) and
  "top" (after them);
- flat3d(ax, proj): in a 3-D axes, its flat transparent piece, which paint3d puts among the surfaces' faces;
- over3d(ax, mx, proj, label): what is drawn after the faces, and its legend entry.
"""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _graphics import Line as _GLine, Polygon as _GPolygon
from _matlab import _err
from _matlab_fn import bi

_NUMERIC = ("double", "single", "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64")
_LINE_STYLES = ("-", "--", ":", "-.", "none")
_PX = 100 / 72  # (the drawing's units in a point, as for the plots' lines)


def _need_numeric(who, v, what):
    c = _m.class_(v)
    if c in ("datetime", "duration", "categorical"):
        raise _err("%s: %s values are not supported in Sagebrush yet: use numbers." % (who, c))
    if c not in _NUMERIC or _m._numel(v) and _m._arr(v).dtype.kind == "c":
        raise _err("%s: %s must be real numbers." % (who, what))


def _isvector(v):
    d = _m._dims(v)
    return len(d) == 2 and 1 in d


def _pairs(who, args):
    """{name: value} of the arguments after the positional ones"""
    if len(args) % 2 or not all(_m._istext(a) for a in args[::2]):
        raise _err("%s: properties are given as pairs of a name and a value." % who)
    return {_m._text(args[i]): args[i + 1] for i in range(0, len(args), 2)}


def _made(nargout, ax, cls, each, props):
    """an object of cls for each of the starting properties, then the given ones (a refused property leaves none); the
    call's result, nothing when no output is asked for"""
    out = []
    try:
        for start in each:
            o = cls(ax)
            out.append(o)
            for k, v in start.items():
                o.set_prop(k, v)
            _p._make(o, props)
    except BaseException:
        for o in out:
            if o.valid:
                o.delete()
        raise
    return _p._harr(out) if nargout else _m.NOVAL


def _fit(ax, mx):
    """the drawing's limits, the axes' own: also where only regions or planes, which have no data limits, are in it"""
    for k, put in (("X", mx.set_xlim), ("Y", mx.set_ylim)):
        lo, hi = _p._vec(ax.get_prop(k + "Lim"))
        if not (_m._text(ax.props[k + "Scale"]) == "log" and lo <= 0) and not (k == "Y" and _p._FLIP):
            put(lo, hi)


class _Shape(_p.GObj):
    """what the three classes share: checked properties, and a color that follows SeriesIndex until it is set"""
    AUTO = "FaceColor"  # (the property SeriesIndex colors)
    NEUTRAL = (0.15, 0.15, 0.15)
    SHOWN = ()

    def shown_keys(self):
        """the properties of the short display, the automatic color as it is now"""
        self.get_prop(self.AUTO)
        return list(self.SHOWN)

    def auto_color(self):
        s = self.props["SeriesIndex"]
        if _m._istext(s):
            return self.NEUTRAL
        k = int(_p._f(s))
        rows = self.parent.color_rows()
        return rows[(k - 1) % len(rows)] if k > 0 else None

    def get_prop(self, k):
        if k == self.AUTO and _m._text(self.props[k + "Mode"]) == "auto" and isinstance(self.parent, _p.Axes):
            c = self.auto_color()
            if c is not None:
                self.props[k] = _p._rgb_value(c)
        return self.props[k]

    def set_prop(self, k, value):
        who = type(self).__name__
        if k in ("FaceColor", "EdgeColor"):
            if _m._istext(value):
                if _m._text(value) != "none":
                    raise _err("%s: %s must be a color or 'none'." % (who, k))
            else:
                v = _p._vec(value) if _m._isnumlike(value) else []
                if len(v) != 3 or not all(0 <= t <= 1 for t in v):
                    raise _err("%s: %s must be a color name, a hexadecimal code, or three numbers from 0 to 1." % (who, k))
                value = _p._rgb_value(v)
            if k == self.AUTO:
                self.props[k + "Mode"] = _m.Char("manual")
        elif k == self.AUTO + "Mode":
            value = self._word(k, value, ("auto", "manual"))
            self.get_prop(self.AUTO)
        elif k in ("FaceAlpha", "EdgeAlpha"):
            value = self._number(k, value, lambda t: 0 <= t <= 1, "a number from 0 to 1")
        elif k == "LineWidth":
            value = self._number(k, value, lambda t: 0 < t < math.inf, "a positive number")
        elif k == "LineStyle":
            value = self._word(k, value, _LINE_STYLES)
        elif k == "SeriesIndex":
            if _m._istext(value):
                value = self._word(k, value, ("none",))
            else:
                value = self._number(k, value, lambda t: 0 <= t < math.inf and t == math.floor(t), "a whole number or 'none'")
        elif k == "DisplayName":
            if not _m._istext(value):
                raise _err("%s: DisplayName must be text." % who)
        self.props[k] = value

    def _number(self, k, value, ok, what):
        if not _m._istext(value) and _m._isnumlike(value) and _m._numel(value) == 1 and _m._arr(value).dtype.kind != "c":
            t = float(_p._f(value))
            if ok(t):
                return t
        raise _err("%s: %s must be %s." % (type(self).__name__, k, what))

    def _word(self, k, value, words):
        t = _m._text(value).lower() if _m._istext(value) else None
        if t not in words:
            raise _err("%s: %s must be %s." % (type(self).__name__, k, " or ".join("'%s'" % w for w in words)))
        return _m.Char(t)

    def color(self, k):
        """FaceColor or EdgeColor as drawn, None for none"""
        return _p._hex(_p._rgbof(self.get_prop(k)))

    def edge(self):
        """(color, line style, width) of its boundary, or None"""
        ls = _m._text(self.props["LineStyle"])
        c = self.color("EdgeColor")
        return None if c is None or ls == "none" else (c, ls, _p._lw(self.props["LineWidth"]) * _PX)

    def swatch(self, mx, label):
        if label:
            e = self.edge() if "EdgeColor" in self.props else None
            s = _p._LegendSwatch(label, self.color("FaceColor"), e[0] if e else None)
            s.options["alpha"] = _p._f(self.props["FaceAlpha"])
            mx._add(s)

    def extent(self, axis):
        return None


# ------------------------------------------------------------------ xregion, yregion

class _Region(_GPolygon):
    text = ""

    def describe(self):
        return self.text


class ConstantRegion(_Shape):
    _mclass = "matlab.graphics.chart.decoration.ConstantRegion"
    TYPE = "constantregion"
    IN_LEGEND = True
    SHOWN = ("Value", "InterceptAxis", "FaceColor", "EdgeColor", "FaceAlpha", "EdgeAlpha", "LineStyle", "LineWidth", "Layer",
             "DisplayName")

    def defaults(self):
        return {"Value": _p._colvec([0.0, 1.0]), "InterceptAxis": _m.Char("x"), "FaceColor": _p._rgb_value(self.NEUTRAL),
                "FaceColorMode": _m.Char("auto"), "EdgeColor": _m.Char("none"), "FaceAlpha": 0.3, "EdgeAlpha": 1.0,
                "LineStyle": _m.Char("-"), "LineWidth": 0.5, "Layer": _m.Char("bottom"), "SeriesIndex": _m.Char("none"),
                "DisplayName": _m.Char("")}

    def set_prop(self, k, value):
        if k == "Value":
            _need_numeric("ConstantRegion", value, "Value")
            if _m._numel(value) != 2:
                raise _err("ConstantRegion: Value must be the region's two ends.")
            value = _p._colvec(_p._vec(value))
        elif k == "InterceptAxis":
            value = self._word(k, value, ("x", "y"))
        elif k == "Layer":
            value = self._word(k, value, ("bottom", "top"))
        _Shape.set_prop(self, k, value)

    def draw(self, ax, mx, layer, label=None):
        if layer == "children":
            self.swatch(mx, label)
            return
        if layer != _m._text(self.props["Layer"]):
            return
        a, b = _p._vec(self.props["Value"])
        if a != a or b != b:
            return
        a, b = min(a, b), max(a, b)
        x = _m._text(self.props["InterceptAxis"]) == "x"
        lim = [_p._vec(ax.get_prop(k + "Lim")) for k in "XY"]
        along, across = lim if x else lim[::-1]
        point = (lambda s, t: (s, _p._fy(t))) if x else (lambda s, t: (t, _p._fy(s)))
        _fit(ax, mx)
        lo, hi = max(a, along[0]), min(b, along[1])
        fill = self.color("FaceColor")
        if lo < hi and fill is not None:
            pts = [point(lo, across[0]), point(hi, across[0]), point(hi, across[1]), point(lo, across[1])]
            r = _Region([p[0] for p in pts], [p[1] for p in pts], color=fill, alpha=_p._f(self.props["FaceAlpha"]))
            r.text = "filled region %s from %s to %s" % ("x" if x else "y", *(_m._text(_m.num2str_(t)) for t in (a, b)))
            mx._add(r)
        e = self.edge()
        if e is not None:
            # (its two boundary lines; none at an infinite end)
            for t in sorted({a, b}):
                if along[0] <= t <= along[1]:
                    p, q = point(t, across[0]), point(t, across[1])
                    mx._add(_GLine([p[0], q[0]], [p[1], q[1]], color=e[0], linestyle=e[1], thickness=e[2],
                                   alpha=_p._f(self.props["EdgeAlpha"])))

    def over3d(self, ax, mx, proj, label):
        raise _err(_REGION_3D)


_REGION_3D = "xregion and yregion are not supported in 3-D axes in Sagebrush yet."


def _region(axis):
    who = axis + "region"

    def g(nargout, *args):
        ax, args = _p._axes_arg(args)
        k = next((i for i, a in enumerate(args) if _m._istext(a)), len(args))
        pos, props = args[:k], _pairs(who, args[k:])
        if not pos:
            raise _err("Not enough input arguments.", "MATLAB:minrhs")
        if len(pos) > 2:
            raise _err("%s: the regions are given by one matrix, or by their two ends." % who)
        for v in pos:
            _need_numeric(who, v, "the regions' ends")
        if len(pos) == 2:
            if not all(_isvector(v) or _m._numel(v) == 0 for v in pos) or _m._numel(pos[0]) != _m._numel(pos[1]):
                raise _err("%s: the two ends must be scalars, or vectors of equal length." % who)
            ends = list(zip(_p._vec(pos[0]), _p._vec(pos[1])))
        else:
            d = _m._dims(pos[0])
            if len(d) != 2 or 2 not in d:
                raise _err("%s: the matrix of the regions' ends must be 2-by-n or n-by-2." % who)
            v = _p._vec(pos[0])
            # (2-by-n: a region each column, a 2-by-2 matrix too)
            ends = list(zip(v[::2], v[1::2])) if d[0] == 2 else list(zip(v[:d[0]], v[d[0]:]))
        if ax.is3d():
            raise _err(_REGION_3D)
        return _made(nargout, ax, ConstantRegion, [{"InterceptAxis": _m.Char(axis), "Value": _p._colvec(e)} for e in ends], props)
    return g


@bi("xregion")
def xregion_(nargout, *args):
    """xregion(x1, x2), xregion(X): regions between two x values, over the whole height of the axes"""
    return _region("x")(nargout, *args)


@bi("yregion")
def yregion_(nargout, *args):
    """yregion(y1, y2), yregion(Y): regions between two y values, over the whole width of the axes"""
    return _region("y")(nargout, *args)


# ------------------------------------------------------------------ constantplane

def _box_section(normal, offset, lim):
    """the polygon in which the plane normal . p = offset cuts the box of the limits: its corners in order, or [].
    In the box's own coordinates u from 0 to 1 the plane is sum(n_i u_i) = d; its corners are the box's corners on it
    and the points where it crosses an edge, ordered by angle about their mean (derived here)"""
    span = [l[1] - l[0] for l in lim]
    big = max(abs(t) for t in normal)
    a = [t / big for t in normal]
    n = [a[i] * span[i] for i in range(3)]
    d = offset / big - sum(a[i] * lim[i][0] for i in range(3))
    size = math.sqrt(sum(t * t for t in n))
    if not size > 0 or not math.isfinite(d):
        return []
    tiny = 1e-12 * (abs(offset / big) + sum(abs(a[i]) * max(abs(t) for t in lim[i]) for i in range(3)))
    corners = [(i, j, k) for i in (0.0, 1.0) for j in (0.0, 1.0) for k in (0.0, 1.0)]
    s = {c: sum(n[i] * c[i] for i in range(3)) - d for c in corners}
    s = {c: 0.0 if abs(t) <= tiny else t for c, t in s.items()}
    pts = [c for c in corners if s[c] == 0]
    for c in corners:
        for i in range(3):
            if c[i] == 0.0:
                e = tuple(1.0 if j == i else c[j] for j in range(3))
                if s[c] * s[e] < 0:
                    f = s[c] / (s[c] - s[e])
                    pts.append(tuple(f if j == i else c[j] for j in range(3)))
    if len(pts) < 3:
        return []
    m = [sum(p[i] for p in pts) / len(pts) for i in range(3)]
    n = [t / size for t in n]
    # (two directions in the plane: the axis least along the normal, made perpendicular to it, and their cross product)
    j = min(range(3), key=lambda i: abs(n[i]))
    u = [(1.0 if i == j else 0.0) - n[j] * n[i] for i in range(3)]
    w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
    dot = lambda p, q: sum((p[i] - m[i]) * q[i] for i in range(3))
    pts.sort(key=lambda p: math.atan2(dot(p, w), dot(p, u)))
    return [tuple(lim[i][0] + p[i] * span[i] for i in range(3)) for p in pts]


class _PlaneFace(_p._Faces):
    def __init__(self, pts, fill, alpha, text):
        _p._Faces.__init__(self, [([(p[0], p[1]) for p in pts], fill, None)], alpha=alpha)
        self.text = text

    def describe(self):
        return self.text


class ConstantPlane(_Shape):
    _mclass = "matlab.graphics.chart.decoration.ConstantPlane"
    TYPE = "constantplane"
    IN_LEGEND = True
    SHOWN = ("NormalVector", "Offset", "FaceColor", "FaceAlpha", "DisplayName")

    def defaults(self):
        return {"NormalVector": _p._colvec([0.0, 0.0, 1.0]), "Offset": 0.0, "FaceColor": _p._rgb_value(self.NEUTRAL),
                "FaceColorMode": _m.Char("auto"), "FaceAlpha": 0.3, "SeriesIndex": _m.Char("none"), "DisplayName": _m.Char("")}

    def set_prop(self, k, value):
        if k == "NormalVector":
            _need_numeric("ConstantPlane", value, "NormalVector")
            if _m._numel(value) != 3:
                raise _err("ConstantPlane: NormalVector must have three elements.")
            value = _p._colvec(_p._vec(value))
        elif k == "Offset":
            _need_numeric("ConstantPlane", value, "Offset")
            if _m._numel(value) != 1:
                raise _err("ConstantPlane: Offset must be a scalar.")
            value = float(_p._f(value))
        _Shape.set_prop(self, k, value)

    def section(self, ax):
        n, d = _p._vec(self.props["NormalVector"]), _p._f(self.props["Offset"])
        if not all(math.isfinite(t) for t in n + [d]) or not any(n):
            return []
        return _box_section(n, d, [_p._vec(ax.get_prop(k + "Lim")) for k in "XYZ"])

    def text(self):
        return "plane [%s] . (x, y, z) = %s" % (" ".join(_m._text(_m.num2str_(t)) for t in _p._vec(self.props["NormalVector"])),
                                                _m._text(_m.num2str_(self.props["Offset"])))

    def draw(self, ax, mx, layer, label=None):
        # (a 2-D axes: seen from above)
        if layer != "children":
            return
        self.swatch(mx, label)
        pts = [(x, _p._fy(y)) for x, y, _ in self.section(ax)]
        fill = self.color("FaceColor")
        if pts and fill is not None:
            _fit(ax, mx)
            mx._add(_PlaneFace(pts, fill, _p._f(self.props["FaceAlpha"]), self.text()))

    def flat3d(self, ax, proj):
        return [proj(*q) for q in self.section(ax)], self.color("FaceColor"), _p._f(self.props["FaceAlpha"]), self.text()

    def over3d(self, ax, mx, proj, label):
        self.swatch(mx, label)


def _side(ring):
    """a function of (x, y, depth), positive nearer the viewer than the ring's plane; None for a plane seen edge-on"""
    n = [0.0, 0.0, 0.0]
    o = ring[0]
    q = [[p[i] - o[i] for i in range(3)] for p in ring]
    for a, b in zip(q, q[1:] + q[:1]):
        n[0] += a[1] * b[2] - a[2] * b[1]
        n[1] += a[2] * b[0] - a[0] * b[2]
        n[2] += a[0] * b[1] - a[1] * b[0]
    r = math.sqrt(sum(t * t for t in n))
    if not abs(n[2]) > 1e-9 * r:
        return None
    n = [t / (r if n[2] > 0 else -r) for t in n]
    return lambda p: sum(n[i] * (p[i] - o[i]) for i in range(3))


def _cut(ring, side):
    """a convex ring's (part farther than a plane, part nearer)"""
    s = [side(p) for p in ring]
    s = [0.0 if abs(t) < 1e-9 else t for t in s]
    if max(s) <= 0:
        return ring, None
    if min(s) >= 0:
        return None, ring
    far, near = [], []
    for i, p in enumerate(ring):
        q, a, b = ring[(i + 1) % len(ring)], s[i], s[(i + 1) % len(ring)]
        if a <= 0:
            far.append(p)
        if a >= 0:
            near.append(p)
        if a * b < 0:
            m = tuple(p[j] + a / (a - b) * (q[j] - p[j]) for j in range(3))
            far.append(m)
            near.append(m)
    return far, near


def paint3d(ax, mx, proj, objs, faces):
    """the surfaces' faces (sorted far to near) and the objects' flat pieces, far to near.  Each flat piece's plane
    parts the rest: what is behind it is drawn before it, what is in front of it after it, and other flat pieces
    are cut along it (a binary partition of space by the planes; derived here from the geometry).  A
    surface's face that a plane crosses is drawn whole, on the side its middle is on"""
    flats = []
    for c in objs:
        ring, fill, alpha, text = c.flat3d(ax, proj)
        if len(ring) >= 3 and fill is not None and _side(ring) is not None:
            flats.append((ring, fill, alpha, text))
    todo = [(faces, flats)]
    while todo:
        behind, rest = todo.pop()
        if rest is None:
            mx._add(behind)
            continue
        if not rest:
            if behind:
                mx._add(_p._Faces([f[1:] for f in behind]))
            continue
        ring, fill, alpha, text = rest[0]
        side = _side(ring)
        parts = ([], []), ([], [])
        for f in behind:
            q = f[1]
            k = len(q)
            parts[side((sum(p[0] for p in q) / k, sum(p[1] for p in q) / k, f[0])) > 0][0].append(f)
        for r, *how in rest[1:]:
            for piece, part in zip(_cut(r, side), parts):
                if piece and _side(piece) is not None:
                    part[1].append((piece, *how))
        # (taken from the end: the far part, the plane, the near part)
        todo += [parts[1], (_PlaneFace(ring, fill, alpha, text), None), parts[0]]


@bi("constantplane")
def constantplane_(nargout, *args):
    """constantplane(normal, offset): the plane normal(1)*x + normal(2)*y + normal(3)*z = offset, across the axes"""
    who = "constantplane"
    ax, args = _p._axes_arg(args)
    if len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    normal, offset = args[:2]
    props = _pairs(who, args[2:])
    if _m._istext(normal) or type(normal) is _m.StrArr:
        words = list(normal.a) if type(normal) is _m.StrArr else [_m._text(normal)]
        if not all(w in ("x", "y", "z") for w in words):
            raise _err('constantplane: a normal given as text must be "x", "y" or "z".')
        normals = [[float(w == t) for t in "xyz"] for w in words]
    else:
        _need_numeric(who, normal, "the normal")
        d, v = _m._dims(normal), _p._vec(normal)
        if len(d) != 2 or 3 not in d:
            raise _err("constantplane: the normals must be three-element vectors, or the rows of an n-by-3 or the columns of a 3-by-n matrix.")
        # (a 3-by-3 matrix: its columns)
        normals = [v[i:i + 3] for i in range(0, len(v), 3)] if d[0] == 3 else [v[i::d[0]] for i in range(d[0])]
    _need_numeric(who, offset, "the offset")
    if _m._numel(offset) and not _isvector(offset):
        raise _err("constantplane: the offset must be a scalar or a vector.")
    offsets = _p._vec(offset)
    if len(normals) == 1:
        normals = normals * len(offsets)
    if len(normals) != len(offsets):
        raise _err("constantplane: %d normals need as many offsets; there are %d." % (len(normals), len(offsets)))
    # (in axes that hold nothing: seen in 3-D)
    fresh = not ax.children and not ax.is3d()
    out = _made(nargout, ax, ConstantPlane, [{"NormalVector": _p._colvec(n), "Offset": d} for n, d in zip(normals, offsets)], props)
    if fresh and offsets:
        ax.props["View"] = _p._colvec([-37.5, 30.0])
    return out


# ------------------------------------------------------------------ rectangle

class _Outline(_GPolygon):
    text = "rectangle"

    def describe(self):
        return self.text


class Rectangle(_Shape):
    _mclass = "matlab.graphics.primitive.Rectangle"
    TYPE = "rectangle"
    AUTO = "EdgeColor"
    NEUTRAL = (0.0, 0.0, 0.0)
    SHOWN = ("FaceColor", "EdgeColor", "LineWidth", "LineStyle", "Curvature", "Position")

    def defaults(self):
        return {"FaceColor": _m.Char("none"), "EdgeColor": _p._rgb_value(self.NEUTRAL), "EdgeColorMode": _m.Char("auto"),
                "FaceAlpha": 1.0, "LineWidth": 0.5, "LineStyle": _m.Char("-"), "SeriesIndex": _m.Char("none"),
                "Curvature": _p._colvec([0.0, 0.0]), "Position": _p._colvec([0.0, 0.0, 1.0, 1.0]),
                "AlignVertexCenters": _m.Char("off")}

    def set_prop(self, k, value):
        if k == "Position":
            _need_numeric("rectangle", value, "Position")
            v = _p._vec(value)
            if len(v) != 4 or not all(math.isfinite(t) for t in v):
                raise _err("rectangle: Position must be four finite numbers, [x y width height].")
            if v[2] < 0 or v[3] < 0:
                raise _err("rectangle: a negative width or height is not supported in Sagebrush.")
            value = _p._colvec(v)
        elif k == "Curvature":
            _need_numeric("rectangle", value, "Curvature")
            v = _p._vec(value)
            if len(v) not in (1, 2) or not all(0 <= t <= 1 for t in v):
                raise _err("rectangle: Curvature must be one or two numbers from 0 to 1.")
            value = _p._colvec(v) if len(v) == 2 else v[0]
        _Shape.set_prop(self, k, value)

    def extent(self, axis):
        if axis not in ("x", "y"):
            return None
        x, y, w, h = _p._vec(self.props["Position"])
        return (x, x + w) if axis == "x" else (y, y + h)

    def ring(self):
        """its outline: a quarter of an ellipse at each corner, whose half-axes are the curved fraction of half the
        width and half the height; one number is that fraction of the shorter side, for both"""
        x, y, w, h = _p._vec(self.props["Position"])
        c = _p._vec(self.props["Curvature"])
        a, b = (c[0] * w / 2, c[1] * h / 2) if len(c) == 2 else [c[0] * min(w, h) / 2] * 2
        if not (a > 0 and b > 0):
            return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
        out = []
        for q, (cx, cy) in enumerate(((x + w - a, y + h - b), (x + a, y + h - b), (x + a, y + b), (x + w - a, y + b))):
            for i in range(25):
                t = math.pi / 2 * (q + i / 24)
                out.append((cx + a * math.cos(t), cy + b * math.sin(t)))
        return out

    def draw(self, ax, mx, layer, label=None):
        if layer != "children":
            return
        self.swatch(mx, label)
        fill, e = self.color("FaceColor"), self.edge()
        if fill is None and e is None:
            return
        pts = self.ring()
        how = {"color": fill, "alpha": _p._f(self.props["FaceAlpha"])} if fill is not None else {"fill": False}
        if e is not None:
            how.update(edgecolor=e[0], linestyle=e[1], thickness=e[2])
        r = _Outline([p[0] for p in pts], [_p._fy(p[1]) for p in pts], **how)
        r.text = "rectangle [%s]" % " ".join(_m._text(_m.num2str_(t)) for t in _p._vec(self.props["Position"]))
        mx._add(r)

    def flat3d(self, ax, proj):
        return [proj(x, y, 0.0) for x, y in self.ring()], self.color("FaceColor"), _p._f(self.props["FaceAlpha"]), "rectangle"

    def over3d(self, ax, mx, proj, label):
        self.swatch(mx, label)
        e = self.edge()
        if e is not None:
            pts = [proj(x, y, 0.0) for x, y in self.ring()]
            pts.append(pts[0])
            mx._add(_GLine([p[0] for p in pts], [p[1] for p in pts], color=e[0], linestyle=e[1], thickness=e[2]))


@bi("rectangle")
def rectangle_(nargout, *args):
    """rectangle('Position', [x y w h]), rectangle(..., 'Curvature', c): a rectangle, with rounded corners, or an ellipse"""
    ax, args = _p._axes_arg(args)
    return _made(nargout, ax, Rectangle, [{}], _pairs("rectangle", args))
