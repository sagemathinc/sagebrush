"""Sage's 3D graphics: plot3d, parametric_plot3d, implicit_plot3d, ...

    plot3d(sin(x*y), (x, -3, 3), (y, -3, 3)) + sphere((0, 0, 1), 0.5, color='red')

A Graphics3d keeps its primitives (triangle and quad meshes, polylines,
points, labels) and shows two ways at once:

- in the notebook (and Jupyter), as an interactive WebGL view: drag to
  rotate, scroll or pinch to zoom, double-click to reset;
- everywhere, as a deterministic SVG (orthographic projection, flat shading,
  depth-sorted polygons) with a text description, which is what files,
  the command line and agents get.
"""

import json as _json
from types import MethodType as _MethodType
import math
import sys

from _graphics import _esc, _fmt, shift_text as _shift_text, nice_ticks, _num, show as _show, describe_svg, to_color, colormap, CSS_COLORS as _CSS

__all__ = ["Graphics3d", "plot3d", "parametric_plot3d", "implicit_plot3d", "spherical_plot3d",
           "cylindrical_plot3d", "revolution_plot3d", "sphere", "point3d", "line3d", "text3d",
           "arrow3d", "polygon3d", "plot_vector_field3d", "tetrahedron", "cube", "octahedron",
           "dodecahedron", "icosahedron"]

SCENE_MIME = "application/vnd.sagebrush.scene3d+json"

# ------------------------------------------------------------------ colors

_DEFAULT = (0.27, 0.45, 0.9)  # "automatic": a lighter blue than pure blue, which shades too dark


# Rewritten from public sources: CSS Color Module Level 4 (W3C, 17 Dec 2026), sections 5.2 and 6.1;
# Sage 10.10's reference manual (sage/plot/colors, plot3d/texture, plot3d/shapes2) and its printed answers.
_COLOR_EXTRA = {"automatic": "#add8e6"}  # Sage's one name beyond CSS
_COLOR_LETTERS = frozenset("abcdefABCDEF")
_COLOR_SHOWN = 100  # characters of the input in an error text


def _color_cut(s):
    return s if len(s) <= _COLOR_SHOWN else s[:_COLOR_SHOWN] + "..."


def _color_repr(x, room, top=False):
    """The printed form of x, or at least its first `room` characters: a huge x is never printed whole."""
    if room <= 0:
        return ""
    if isinstance(x, str):
        return x[:room] if top else repr(x[:room])
    if isinstance(x, (bytes, bytearray)):
        return repr(x[:room])
    if isinstance(x, (list, tuple, dict)) or (isinstance(x, (set, frozenset)) and x):
        left, right = "[]" if isinstance(x, list) else "()" if isinstance(x, tuple) else "{}"
        s = left
        for item in x:
            if len(s) > 1:
                s += ", "
            s += _color_repr(item, room - len(s))
            if isinstance(x, dict) and len(s) < room:
                s += ": " + _color_repr(x[item], room - len(s))
            if len(s) >= room:
                return s
        return s + (",)" if isinstance(x, tuple) and len(x) == 1 else right)
    name = "<" + type(x).__name__ + " object>"
    try:
        for part in (getattr(x, "numerator", 0), getattr(x, "denominator", 0)):
            if isinstance(part, int) and part.bit_length() > 4 * _COLOR_SHOWN:
                return name
        if hasattr(type(x), "__len__") and len(x) > _COLOR_SHOWN:
            return name
        return str(x) if top else repr(x)
    except Exception:  # an object that cannot be printed
        return name


def _color_text(x):
    return _color_cut(_color_repr(x, _COLOR_SHOWN + 1, True))


def _color_number(x):
    """One number of a triple: a float in [0, 1]. Numbers outside are reduced mod 1, and 1 stays 1."""
    try:
        t = float(x)
    except OverflowError:
        raise ValueError("a color needs finite numbers, and '" + _color_text(x) + "' is too large") from None
    except ValueError as e:
        if isinstance(x, (str, bytes, bytearray)):
            raise ValueError("could not convert string to float: " + _color_cut(_color_repr(x, _COLOR_SHOWN + 1))) from None
        raise ValueError(_color_cut(str(e))) from None
    except TypeError as e:
        if hasattr(type(x), "__float__") and not isinstance(x, complex):
            raise TypeError(_color_cut(str(e))) from None  # a symbol, say: its own reason
        raise TypeError("float() argument must be a string or a real number, not '"
                        + _color_cut(type(x).__name__) + "'") from None
    if not math.isfinite(t):
        raise ValueError("a color needs finite numbers, not '" + _color_text(x) + "'")
    if not 0 <= t <= 1:
        t -= math.floor(t)  # exact but for one rounding
    return t + 0.0  # -0.0 becomes 0.0


def _color_hex(s):
    """"#rgb" or "#rrggbb" as three floats n/255; "#rgb" has each digit doubled (CSS Color 4, 5.2)."""
    d = s[1:]
    if len(d) not in (3, 6):
        raise ValueError("color hex string (= '" + _color_text(d) + "') must have length 3 or 6")
    if not all(c in _COLOR_LETTERS or c.isdecimal() for c in d):  # (decimal digits of any script, as Sage)
        raise ValueError("color hex string '" + s + "' may contain only the digits 0-9 and a-f")
    if len(d) == 3:
        d = d[0] * 2 + d[1] * 2 + d[2] * 2
    return (int(d[:2], 16) / 255, int(d[2:4], 16) / 255, int(d[4:], 16) / 255)


def _triple(t):
    if len(t) not in (3, 4):
        raise ValueError("color list or tuple '" + _color_text(t) + "' must have 3 entries, "
                         "one for each RGB, HSV, HLS, or HSL channel")
    return tuple([_color_number(x) for x in t])[:3]  # a fourth number is checked, then left out


def _rgb(color):
    """The three floats in [0, 1] of what the user gave as color= in a 3D plot."""
    if color is None:
        return _DEFAULT
    if isinstance(color, str):
        if color.startswith("#"):
            return _color_hex(color)
        value = _CSS.get(color) or _COLOR_EXTRA.get(color)
        if value is None:
            raise ValueError("unknown color '" + _color_text(color) + "'")
        return _color_hex(value)
    if isinstance(color, (tuple, list)):
        return _triple(color)
    if callable(getattr(type(color), "rgb", None)):  # a Color, or an object of the user's own
        t = color.rgb()  # once per call and never kept: the next answer may differ
        if isinstance(t, (tuple, list)):
            return _triple(t)
        raise TypeError("rgb() of a color must return a tuple of three numbers, not '" + _color_text(t) + "'")
    raise TypeError("'" + _color_text(color) + "' must be a Color, list, tuple, or string")


def _hex(rgb):
    return "#%02x%02x%02x" % tuple(max(0, min(255, round(v * 255))) for v in rgb)


def _cmap_rgb(t, name):
    h = colormap(t, name)
    return tuple(int(h[k:k + 2], 16) / 255 for k in (1, 3, 5))


# ------------------------------------------------------------------ numbers

def _finite3(p):
    try:
        x, y, z = (float(v) for v in p)
    except (TypeError, ValueError, OverflowError):
        return None
    if any(v != v or v in (math.inf, -math.inf) for v in (x, y, z)):
        return None
    return (x, y, z)


def _ev(f, *a):
    try:
        v = f(*a)
    except (ValueError, ZeroDivisionError, OverflowError, ArithmeticError, TypeError):
        return None
    if isinstance(v, complex):
        if abs(v.imag) > 1e-12:
            return None
        v = v.real
    try:
        v = float(v)
    except (TypeError, ValueError, OverflowError):
        return None
    return None if v != v or v in (math.inf, -math.inf) else v


def _r(v):
    # coordinates in the scene: 5 significant digits
    if v == 0:
        return 0
    return float("%.5g" % v)


try:
    # (the same values natively, for a scene's many coordinates: the builtin module _sbplot3d)
    from _sbplot3d import significant as _significant, segments as _segments
except ImportError:  # (CPython)
    def _significant(values, p, r):
        return [r(v) for v in values]

    def _segments(pts, p, r):
        return None


def _segments_py(pts, r):
    """a polyline's segments' coordinates: the native _segments's, for the points it leaves to Python (a list subclass,
    a point that isn't a tuple or a list, a tuple and a list in one segment)"""
    out = []
    for a, b in zip(pts, pts[1:]):
        if a is not None and b is not None:
            out.extend(r(v) for v in a + b)
    return out


# ------------------------------------------------------------------ primitives

class _Prim:
    def __init__(self, **options):
        self.options = options

    def points(self):
        """The points of the primitive.

        EXAMPLES::

            sage: point3d((0, 0, 0)).all()[0].points()  # sagebrush only
            [(0.0, 0.0, 0.0)]
        """
        return []

    def color(self):
        """The color, as (r, g, b) in [0, 1].

        EXAMPLES::

            sage: point3d((0, 0, 0), color='red').all()[0].color()  # sagebrush only
            (1.0, 0.0, 0.0)
        """
        return _rgb(self.options.get("color"))

    def _map(self, T):
        return self


class Mesh(_Prim):
    """Polygons (triangles or quads) on shared vertices; colors per vertex
    are optional (a colormap).

    EXAMPLES::

        sage: sphere().all()[0]  # sagebrush only
        Mesh with 648 faces
    """
    kind = "surface"

    def __init__(self, vertices, faces, colors=None, **options):
        super().__init__(**options)
        self.vertices = vertices          # [(x, y, z) or None]
        self.faces = faces                # [(i, j, k[, l])]
        self.colors = colors              # [(r, g, b)] per vertex, or None

    def points(self):
        """The vertices.

        EXAMPLES::

            sage: len(cube().all()[0].points())  # sagebrush only
            8
        """
        used = set(i for f in self.faces for i in f)
        return [self.vertices[i] for i in used]

    def _map(self, T):
        return Mesh([None if v is None else T(v) for v in self.vertices], self.faces, self.colors, **self.options)

    def __repr__(self):
        return "Mesh with %d faces" % len(self.faces)

    def describe(self):
        """A short description.

        EXAMPLES::

            sage: cube().all()[0].describe()  # sagebrush only
            'cube of 6 polygons'
        """
        return "%s of %d polygons%s" % (self.options.get("what", "surface"), len(self.faces), _label3(self))


class Lines(_Prim):
    """Polylines; None breaks a line.

    EXAMPLES::

        sage: line3d([(0, 0, 0), (1, 1, 1)]).all()[0]  # sagebrush only
        Line defined by 2 points
    """
    kind = "line"

    def __init__(self, pts, **options):
        super().__init__(**options)
        self.pts = pts

    def points(self):
        """The points of the lines.

        EXAMPLES::

            sage: line3d([(0, 0, 0), (1, 1, 1)]).all()[0].points()  # sagebrush only
            [(0.0, 0.0, 0.0), (1.0, 1.0, 1.0)]
        """
        return [p for p in self.pts if p is not None]

    def _map(self, T):
        return Lines([None if v is None else T(v) for v in self.pts], **self.options)

    def __repr__(self):
        return "Line defined by %d points" % len(self.points())

    def describe(self):
        """A short description.

        EXAMPLES::

            sage: line3d([(0, 0, 0), (1, 1, 1)]).all()[0].describe()  # sagebrush only
            'curve through 2 points'
        """
        return "curve through %d points%s" % (len(self.points()), _label3(self))


class Points3(_Prim):
    """Points in space.

    EXAMPLES::

        sage: point3d([(0, 0, 0), (1, 1, 1)]).all()[0]  # sagebrush only
        Point set defined by 2 points
    """
    kind = "points"

    def __init__(self, pts, **options):
        super().__init__(**options)
        self.pts = pts

    def points(self):
        """The points.

        EXAMPLES::

            sage: point3d([(0, 0, 0), (1, 1, 1)]).all()[0].points()  # sagebrush only
            [(0.0, 0.0, 0.0), (1.0, 1.0, 1.0)]
        """
        return list(self.pts)

    def _map(self, T):
        return Points3([T(v) for v in self.pts], **self.options)

    def __repr__(self):
        return "Point set defined by %d points" % len(self.pts)

    def describe(self):
        """A short description.

        EXAMPLES::

            sage: point3d((0, 0, 0)).all()[0].describe()  # sagebrush only
            '1 point'
        """
        return "%d point%s%s" % (len(self.pts), "" if len(self.pts) == 1 else "s", _label3(self))


class Text3(_Prim):
    """A text label in space.

    EXAMPLES::

        sage: text3d("P", (1, 1, 1)).all()[0]  # sagebrush only
        Text 'P'
    """
    kind = "text"

    def __init__(self, string, pos, **options):
        super().__init__(**options)
        self.string, self.pos = str(string), pos

    def points(self):
        """Its position.

        EXAMPLES::

            sage: text3d("P", (1, 1, 1)).all()[0].points()  # sagebrush only
            [(1.0, 1.0, 1.0)]
        """
        return [self.pos]

    def _map(self, T):
        return Text3(self.string, T(self.pos), **self.options)

    def __repr__(self):
        return "Text %r" % self.string

    def describe(self):
        """A short description.

        EXAMPLES::

            sage: text3d("P", (1, 1, 1)).all()[0].describe()  # sagebrush only
            "text 'P'"
        """
        return "text %r" % self.string


def _label3(p):
    s = p.options.get("legend_label") or p.options.get("label")
    return ' "%s"' % s if s else ""


# ------------------------------------------------------------------ the scene

GRAPHICS3D_OPTIONS = {"alive", "background", "frame", "axes", "aspect_ratio", "figsize", "axes_labels", "title",
                      "azimuth", "elevation", "viewer", "zoom", "projection", "frame_aspect_ratio", "online",
                      "xmin", "xmax", "ymin", "ymax", "zmin", "zmax"}


def _ground(color):
    """What stands behind the scene and the colour of its words, both "#rrggbb", or (None, None): the page's own."""
    if color is None:
        return None, None
    if isinstance(color, str) and color == "night":
        return "#070813", "#f6f4ff"
    r, g, b = _rgb(color)
    return _hex((r, g, b)), "#1d1c24" if 0.299 * r + 0.587 * g + 0.114 * b > 0.5 else "#f6f4ff"


def _split(options):
    g = {k: v for k, v in options.items() if k in GRAPHICS3D_OPTIONS}
    p = {k: v for k, v in options.items() if k not in GRAPHICS3D_OPTIONS}
    return g, p


class Graphics3d:
    """A 3D picture: primitives plus options.  Add them with +.

    EXAMPLES::

        sage: G = sphere() + point3d((1, 1, 1)); G
        Graphics3d Object
        sage: len(G.all())  # sagebrush only
        2
    """

    def __init__(self, primitives=None, **options):
        self._primitives = list(primitives or [])
        self._options = dict(options)

    def __add__(self, other):
        if isinstance(other, (int, float)) and other == 0:
            return self
        if not isinstance(other, Graphics3d):
            return NotImplemented
        g = Graphics3d(self._primitives + other._primitives, **self._options)
        for k, v in other._options.items():
            g._options.setdefault(k, v)
        return g

    def __radd__(self, other):
        if isinstance(other, (int, float)) and other == 0:
            return self
        return NotImplemented

    def __len__(self):
        return len(self._primitives)

    def __getitem__(self, i):
        return self._primitives[i]

    def __iter__(self):
        return iter(self._primitives)

    def __repr__(self):
        return "Graphics3d Object"

    def all(self):
        """The primitives.

        EXAMPLES::

            sage: (sphere() + cube()).all()  # sagebrush only
            [Mesh with 648 faces, Mesh with 6 faces]
        """
        return list(self._primitives)

    def bounding_box(self):
        """((xmin, ymin, zmin), (xmax, ymax, zmax)).

        EXAMPLES::

            sage: cube().bounding_box()
            ((-0.5, -0.5, -0.5), (0.5, 0.5, 0.5))
        """
        pts = [p for q in self._primitives for p in q.points() if p is not None]
        if not pts:
            return ((-1.0, -1.0, -1.0), (1.0, 1.0, 1.0))
        lo = tuple(min(p[i] for p in pts) for i in range(3))
        hi = tuple(max(p[i] for p in pts) for i in range(3))
        o = self._options
        lo = tuple(float(o[k]) if o.get(k) is not None else v for k, v in zip(("xmin", "ymin", "zmin"), lo))
        hi = tuple(float(o[k]) if o.get(k) is not None else v for k, v in zip(("xmax", "ymax", "zmax"), hi))
        return lo, hi

    def aspect_ratio(self, v=None):
        """The aspect ratio; aspect_ratio(v) sets it, as in Sage.

        EXAMPLES::

            sage: G = cube(); G.aspect_ratio([1, 1, 2]); G.aspect_ratio()  # sagebrush only
            [1, 1, 2]
        """
        if v is not None:
            self.set_aspect_ratio(v)
            return None
        return self._options.get("aspect_ratio", "automatic")

    def set_aspect_ratio(self, v):
        """Set the aspect ratio ([1, 1, 1]: equal scales).

        EXAMPLES::

            sage: G = cube(); G.set_aspect_ratio([1, 1, 2])  # sagebrush only
        """
        self._options["aspect_ratio"] = v

    def options(self):
        """The options.

        EXAMPLES::

            sage: cube(color='red').options()  # sagebrush only
            {}
        """
        return dict(self._options)

    # --- rigid motions and scaling (new objects; the original is unchanged)
    def _map(self, T):
        return Graphics3d([p._map(T) for p in self._primitives], **self._options)

    def translate(self, *x):
        """g.translate((1, 0, 2)) or g.translate(1, 0, 2)

        EXAMPLES::

            sage: cube().translate(1, 2, 3).bounding_box()
            ((0.5, 1.5, 2.5), (1.5, 2.5, 3.5))
        """
        dx, dy, dz = (float(v) for v in _vec3(x))
        return self._map(lambda p: (p[0] + dx, p[1] + dy, p[2] + dz))

    def scale(self, *x):
        """g.scale(2) or g.scale(1, 1, 3) (about the origin)

        EXAMPLES::

            sage: cube().scale(2).bounding_box()
            ((-1.0, -1.0, -1.0), (1.0, 1.0, 1.0))
        """
        x = _vec3(x) if len(x) != 1 or isinstance(x[0], (list, tuple)) else (x[0],) * 3
        sx, sy, sz = (float(v) for v in x)
        return self._map(lambda p: (p[0] * sx, p[1] * sy, p[2] * sz))

    def rotate(self, v, theta):
        """Rotate by the angle theta (radians) about the axis v through the origin.

        EXAMPLES::

            sage: cube().rotate((0, 0, 1), pi/4)  # sagebrush only
            Graphics3d Object
        """
        a = _norm(tuple(float(t) for t in v))
        c, s = math.cos(float(theta)), math.sin(float(theta))

        def T(p):
            d = _dot(a, p)
            w = _cross(a, p)
            return tuple(p[i] * c + w[i] * s + a[i] * d * (1 - c) for i in range(3))
        return self._map(T)

    def rotateX(self, theta):
        """The graphics rotated about the x-axis.

        EXAMPLES::

            sage: cube().rotateX(pi/2)  # sagebrush only
            Graphics3d Object
        """
        return self.rotate((1, 0, 0), theta)

    def rotateY(self, theta):
        """The graphics rotated about the y-axis.

        EXAMPLES::

            sage: cube().rotateY(pi/2)  # sagebrush only
            Graphics3d Object
        """
        return self.rotate((0, 1, 0), theta)

    def rotateZ(self, theta):
        """The graphics rotated about the z-axis.

        EXAMPLES::

            sage: cube().rotateZ(pi/2)  # sagebrush only
            Graphics3d Object
        """
        return self.rotate((0, 0, 1), theta)

    def _with(self, options):
        if not options:
            return self
        g = Graphics3d(self._primitives, **self._options)
        g._options.update(options)
        return g

    # --- geometry shared by the SVG and the viewer
    def _layout(self):
        """(lo, hi, scale): data -> display coordinates d = (p - mid) * scale,
        fitting in [-1, 1]^3."""
        lo, hi = self.bounding_box()
        r = [hi[i] - lo[i] for i in range(3)]
        big = max(r) or 1.0
        r = [v if v > 1e-12 * big else big for v in r]  # a flat box gets depth
        ar = self._options.get("aspect_ratio", "automatic")
        if ar in (None, "automatic"):
            # true proportions, except that no axis is drawn shorter than a
            # third of the longest (z = 100*x*y is still a surface)
            disp = [max(v, max(r) / 3) for v in r]
        else:
            a = [float(v) for v in (ar if isinstance(ar, (list, tuple)) else (ar, ar, ar))]
            disp = [r[i] * a[i] for i in range(3)]
        m = max(disp)
        scale = [disp[i] / m * 2 / r[i] for i in range(3)]
        return lo, hi, scale

    def _scene(self):
        """The scene for the WebGL viewer (JSON-ready)."""
        lo, hi, scale = self._layout()
        objs = []
        ground, ink = _ground(self._options.get("background"))
        # (on a dark ground points and lines glow: glow=0 to 2 says how much)
        light = {"glow": 1} if ink == "#f6f4ff" else {}
        glow = lambda p: light if p.options.get("glow") is None else {"glow": float(p.options["glow"])}
        for p in self._primitives:
            if isinstance(p, Mesh):
                idx, pos, col, remap = [], [], [], {}
                for f in p.faces:
                    ids = []
                    for i in f:
                        if i not in remap:
                            remap[i] = len(pos) // 3
                            pos.extend(p.vertices[i])
                            if p.colors is not None:
                                col.extend(round(v * 255) for v in p.colors[i])
                        ids.append(remap[i])
                    for k in range(1, len(ids) - 1):  # a fan
                        idx.extend((ids[0], ids[k], ids[k + 1]))
                o = {"type": "mesh", "pos": _significant(pos, 5, _r), "idx": idx, "color": _hex(p.color()),
                     "opacity": float(p.options.get("opacity", 1))}
                if p.options.get("flat"):
                    o["flat"] = True
                if p.options.get("lit") is False:
                    o["lit"] = False
                if p.options.get("offset"):
                    o["offset"] = True
                if col:
                    o["colors"] = col
                objs.append(o)
            elif isinstance(p, Lines):
                pos = _segments(p.pts, 5, _r)
                if pos is None:
                    pos = _segments_py(p.pts, _r)
                o = {"type": "lines", "pos": pos, "color": _hex(p.color()),
                     "width": float(p.options.get("thickness", 1.5)), **glow(p)}
                if float(p.options.get("opacity", 1)) != 1:
                    o["opacity"] = float(p.options.get("opacity", 1))
                objs.append(o)
            elif isinstance(p, Points3):
                o = {"type": "points", "pos": _significant([v for q in p.pts for v in q], 5, _r),
                     "color": _hex(p.color()), "size": float(p.options.get("size", 6)), **glow(p)}
                if float(p.options.get("opacity", 1)) != 1:
                    o["opacity"] = float(p.options.get("opacity", 1))
                objs.append(o)
            elif isinstance(p, Text3):
                objs.append({"type": "text", "pos": [_r(v) for v in p.pos], "text": p.string,
                             "color": _hex(p.color()) if p.options.get("color") else None})
            elif hasattr(p, "_object"):  # (sagebrush.world: a solid or a sheet from a formula)
                objs.append(p._object())
        # (sagebrush.world's handles of the @interact that shows this)
        hands, values = getattr(sys.modules.get("_interact"), "_hands", ()), {}
        if hands:
            used = {t[1:] for p in objs if "f" in p for t in p["f"] if isinstance(t, str) and t[0] == "$"}
            for name, c in hands:
                objs.append(c._object(name, used))
                values.update(zip(objs[-1].get("names", ()), c._where()))
        o = self._options
        labels = o.get("axes_labels") or ["x", "y", "z"]
        d = {"version": 1, "lo": list(lo), "hi": list(hi), "scale": scale, "objects": objs,
             **({"values": values} if values else {}), **({"background": ground, "ink": ink} if ground else {}), **({} if o.get("alive", True) else {"alive": False}),
             "frame": bool(o.get("frame", True)), "axes": bool(o.get("axes", False)),
             "labels": [str(s) for s in labels], "title": o.get("title"),
             "azimuth": float(o.get("azimuth", -60)), "elevation": float(o.get("elevation", 25)),
             "description": self.description()}
        if float(o.get("zoom", 1)) != 1:
            d["zoom"] = float(o.get("zoom", 1))
        if o.get("projection", "perspective") != "perspective":
            d["projection"] = o.get("projection", "perspective")
        return d

    def description(self):
        """A text description of the scene (for screen readers and AI agents).

        EXAMPLES::

            sage: print(sphere().description())  # random  # sagebrush only
        """
        lo, hi = self.bounding_box()
        parts = [p.describe() for p in self._primitives]
        t = self._options.get("title")
        rng = "; ".join("%s from %s to %s" % (n, _short(a), _short(b)) for n, a, b in zip("xyz", lo, hi))
        return "3D plot%s: %s; %s" % (' "%s"' % t if t else "", ", ".join(parts) or "empty", rng)

    # --- the static picture
    def _svg(self, **options):
        return _render_svg(self._with(options))

    def _repr_svg_(self):
        return self._svg()

    def _html(self, standalone=False):
        scene = _json.dumps(self._scene(), separators=(",", ":"))
        return viewer_html(scene, self._svg(), self.description(), standalone)

    def _repr_mimebundle_(self, include=None, exclude=None):
        # (the scene, its JSON, its description and the SVG each made once: the HTML is _html()'s)
        s = self._scene()
        scene, title = _json.dumps(s, separators=(",", ":")), s["description"]
        if _in_jupyter():
            # (the SVG only when the bundle or the page has it: a big scene's page, once written, needs none)
            svg = []

            # (each mesh's edge color read once, for both the page's key and its picture: a color object's rgb()
            # may give another color each time it is read)
            edges = _svg_edges(self._primitives)

            def picture():
                if not svg:
                    svg.append(_render_svg(self, edges) if edges else self._svg())
                return svg[0]

            def page():
                # (the scene with "fill": true, the last key, as json.dumps writes it added)
                return viewer_html(scene[:-1] + ',"fill":true}', picture(), title, standalone=True, full=True)
            # (the page's picture follows the figure's options (figsize, aspect_ratio, ...): they key its page too,
            # with the options only the picture reads (a mesh's edge_color, a line's svg=False), which the scene lacks)
            key = _page_key(self._options)
            svg_only = _svg_only_key(self._primitives, edges)
            if svg_only:
                key += ";svg_only:" + svg_only
            out = jupyter_bundle(scene, picture, title, page, key)
            out["text/plain"] = repr(self)
            return out
        svg = self._svg()
        # (any other _html (a subclass's method, an instance attribute, a descriptor's) is the HTML, as before: read
        # once from the instance, as self._html() reads it)
        h = self._html
        html = (viewer_html(scene, svg, title) if type(h) is _MethodType and h.__func__ is Graphics3d._html
                and h.__self__ is self else h())
        return {SCENE_MIME: scene, "image/svg+xml": svg, "text/html": html, "text/plain": repr(self)}

    def show(self, **options):
        """Show the scene (an interactive WebGL view in the notebook, SVG otherwise).

        EXAMPLES::

            sage: sphere().show()  # random
        """
        _show(self._with(options), "plot3d")

    def save(self, filename, **options):
        """Save the scene (SVG, or an HTML page with the viewer).

        EXAMPLES::

            sage: sphere().save('/tmp/s.svg')  # not tested
        """
        from _graphics import save_name
        name, ext = save_name(filename)
        g = self._with(options)
        if ext == "html":
            text = g._html(standalone=True)
        elif ext == "svg":
            text = g._svg()
        else:
            raise ValueError("3D graphics save as .svg (a picture) or .html (interactive); got .%s" % ext)
        with open(name, "w") as f:
            f.write(text)

    def plot(self):
        """The graphics itself.

        EXAMPLES::

            sage: G = cube(); G.plot() is G
            True
        """
        return self


_uid = 0


def viewer_html(scene_json, svg, title, standalone=False, full=False):
    """HTML showing a scene in the 3D viewer (embedded), over its SVG
    (shown when scripts or WebGL are unavailable).  full: fill the window
    (a standalone page like k3d's snapshots).  A standalone page states its
    page policy: the viewer's script, by its hash, inline styles, and the
    viewer's pictures of the scene (blob:).  Its scene is a block of data,
    so that the script is the same in every page.

    EXAMPLES::

        sage: from sage_plot3d import viewer_html  # sagebrush only
        sage: viewer_html('{}', '<svg/>', 'scene').startswith('<')  # sagebrush only
        True
        sage: 'Content-Security-Policy' in viewer_html('{}', '<svg/>', 'scene', standalone=True)  # sagebrush only
        True
    """
    from _viewer3d import VIEWER_JS, PAGE_JS, PAGE_HASH
    global _uid
    _uid += 1
    uid = "sb3d-%d-%d" % (_uid, abs(hash(title)) % 100000)
    style = "width:100%" if full else "max-width:640px"
    if standalone:
        return ('<!DOCTYPE html><html><head><meta charset="utf-8">'
                "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src '%s'; "
                "style-src 'unsafe-inline'; img-src blob:; base-uri 'none'; form-action 'none'\">"
                '<meta name="viewport" content="width=device-width">'
                '<title>%s</title></head><body style="font-family:system-ui,sans-serif;margin:0;padding:8px">'
                '<div id="%s" class="sb3d" style="%s">%s</div>'
                '<script type="application/json" class="sb3d-scene">%s</script><script>%s%s</script></body></html>') % (
                    PAGE_HASH, _esc(title[:80]), uid, style, svg, scene_json.replace("<", "\\u003c"), VIEWER_JS, PAGE_JS)
    return ('<div id="%s" class="sb3d" style="%s">%s</div>'
            '<script>(function(){if(!window.SagebrushViewer3d){%s}'
            'window.SagebrushViewer3d.mount(document.getElementById("%s"),%s);})();</script>') % (
                uid, style, svg, VIEWER_JS, uid, scene_json.replace("</", "<\\/"))


# Jupyter front ends cap a cell's output (CoCalc at 1 MB), so a bigger scene
# is shown from a standalone page written next to the notebook.
JUPYTER_INLINE = 600000


def _in_jupyter():
    import builtins
    return bool(getattr(builtins, "__sagebrush_jupyter__", False))


def _urlq(s):
    safe = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.~/"
    return "".join(c if c in safe else "".join("%%%02X" % b for b in c.encode("utf-8")) for c in s)


def _page_key(options):
    """A figure's options as one string, by their values: a number by its exact
    value (a NumPy array's, a 0-d array's or a memoryview's elements too, so a
    size that changed, or two sizes printed alike, never share a key), a dict's
    items in an order of their own, a cycle marked, an iterator never read (by
    its identity); anything else by its type and repr. Never raises: any
    options a figure takes give a key.

    EXAMPLES::

        sage: from sage_plot3d import _page_key  # sagebrush only
        sage: _page_key({"figsize": (7, 5)}) == _page_key({"figsize": [7.0, 5.0]})  # sagebrush only
        True
        sage: _page_key({"figsize": (7, 5)}) == _page_key({"figsize": (7, 5.0000000001)})  # sagebrush only
        False
        sage: a = []; a.append(a); bool(_page_key({"axes_labels": [{0: "X", "k": "V"}, a]}))  # sagebrush only
        True
    """
    def canon(v, seen, depth):
        if v is None or isinstance(v, bool):
            return repr(v)
        if isinstance(v, int):
            # (as the float it is when it is one exactly: 7 and 7.0 the same size)
            return float(v).hex() if abs(v) <= 2**53 else "%d" % v
        if isinstance(v, float):
            return v.hex()
        if isinstance(v, str):
            return repr(v)
        if depth > 32 or id(v) in seen:
            return "<cycle>"
        seen = seen | {id(v)}
        try:
            if isinstance(v, dict):
                items = sorted((canon(k, seen, depth + 1), canon(x, seen, depth + 1)) for k, x in v.items())
                return "{" + ",".join("%s:%s" % kv for kv in items) + "}"
            # (a number: also a NumPy scalar, and a 0-d array, which has __len__ but no length)
            scalar = getattr(v, "ndim", None) == 0 or not hasattr(v, "__len__")
            if scalar and hasattr(v, "__index__"):
                try:
                    return canon(int(v.__index__()), seen, depth)
                except Exception:  # (a float array's __index__ refuses: its float, below)
                    pass
            if scalar and hasattr(v, "__float__"):
                return float(v).hex()
            # (a container by its items; never an iterator (it is its own iter()), which reading would use up: the
            # display leaves it as it was)
            if hasattr(v, "__iter__") and iter(v) is not v:
                return "[" + ",".join(canon(x, seen, depth + 1) for x in list(v)[:4096]) + "]"
            if hasattr(v, "__iter__"):
                return "%s@%x" % (type(v).__name__, id(v))
        except Exception:
            pass
        try:
            return "%s:%r" % (type(v).__name__, v)
        except Exception:
            return type(v).__name__
    return canon(options, frozenset(), 0)


def _svg_edges(primitives):
    """{index: the edge color's hex} of the primitives' edged meshes, as
    _render_svg resolves them."""
    out = {}
    for i, p in enumerate(primitives):
        if isinstance(p, Mesh):
            edge = p.options.get("edge_color")
            if edge:
                out[i] = _hex3(_rgb(edge))
    return out


def _svg_only_key(primitives, edges=None):
    """What the SVG picture reads of the primitives and the scene lacks, as
    _render_svg resolves it now: each edged mesh's edge color (its hex, so a
    color object whose rgb() changed gives another key) and each line left
    out of the picture, by the primitive's index, every one of them; "" when
    there is none. edges: _svg_edges(primitives), when already read.

    EXAMPLES::

        sage: from sage_plot3d import _svg_only_key, Mesh  # sagebrush only
        sage: _svg_only_key([Mesh([(0, 0, 0), (1, 0, 0), (0, 1, 0)], [(0, 1, 2)], edge_color=(0, 0, 1))])  # sagebrush only
        '0:#00f'
    """
    if edges is None:
        edges = _svg_edges(primitives)
    out = []
    for i, p in enumerate(primitives):
        if i in edges:
            out.append("%d:%s" % (i, edges[i]))
        elif isinstance(p, Lines) and p.options.get("svg") is False:
            out.append("%d:hidden" % i)
    return ",".join(out)


def jupyter_bundle(scene_json, svg, title, page, key=""):
    """The Jupyter mime bundle of a 3D scene: the viewer embedded in HTML, or
    for a big scene an iframe on the page page() (a standalone viewer),
    saved as .sagebrush/plot3d-<checksum>.html in the working directory.
    svg: the SVG, or a function giving it, called only if it is needed.
    key: what else the page depends on (a figure's size), as a string: its
    checksum is in the page's name beside the scene's, so a page written for
    another size is never shown for this one.

    EXAMPLES::

        sage: from sage_plot3d import jupyter_bundle  # sagebrush only
        sage: sorted(jupyter_bundle('{}', '<svg/>', 'scene', False))  # sagebrush only
        ['image/svg+xml', 'text/html', 'text/plain']
    """
    import os
    import zlib
    if len(scene_json) <= JUPYTER_INLINE:
        if callable(svg):
            svg = svg()
        if len(scene_json) + len(svg) <= JUPYTER_INLINE:
            return {"text/html": viewer_html(scene_json, svg, title), "image/svg+xml": svg, "text/plain": title}
    # (v2: written whole, then renamed, so the name only ever holds a whole
    # page; v1's pages, possibly cut short by a Ctrl-C, are never shown again)
    path = os.path.join(".sagebrush", "plot3d-v2-%08x-%x.html" % (zlib.crc32(scene_json.encode()), len(scene_json)))
    if key:
        # (the page's other inputs, its figure's options, in its name too: sha256's first 64 bits, so two keys never
        # share a name in practice)
        import hashlib
        path = path[:-len(".html")] + "-%s.html" % hashlib.sha256(key.encode("utf-8", "surrogatepass")).hexdigest()[:16]
    if not os.path.exists(path):
        os.makedirs(".sagebrush", exist_ok=True)
        _write_page(path, page())
    size = "%.1f MB" % (os.path.getsize(path) / 1e6)
    full = os.path.abspath(path)
    project, home = os.environ.get("COCALC_PROJECT_ID"), os.environ.get("HOME", "").rstrip("/")
    if project:
        # CoCalc serves project files at /<project_id>/files/<path from home>
        rel = _urlq(full[len(home) + 1:]) if home and full.startswith(home + "/") else "%2F" + _urlq(full[1:])
        url = "/%s/files/%s" % (project, rel)
        html = ('<iframe src="%s" title="%s" style="width:100%%;height:560px;border:0"></iframe>'
                '<div style="font-size:12px;opacity:.7">%s &middot; <a href="%s" target="_blank">open full size</a> (%s)</div>') % (
                    url, _esc(title[:200]), _esc(path), url, size)
    else:
        html = ('<div style="font-size:13px">The interactive 3D view is in <a href="%s" target="_blank">%s</a> '
                '(%s; open it in a browser).</div>') % (_urlq(path), _esc(path), size)
    return {"text/html": html, "text/plain": "%s\n(interactive view: %s)" % (title, path)}


# ------------------------------------------------------------------ pages on disk
# A page is written to a temporary of its own, closed, then renamed over its
# name.  Each write makes its temporary exclusively (mode "x"), named by host,
# process, thread and 64 random bits (.sagebrush/.plot3d-tmp/<host>/<pid>-<tid>-<hex>):
# Sagebrush's Node workers share one pid and one thread id, so the random part
# keeps two writers' temporaries apart, and the exclusive open makes sure of it
# (a name drawn twice is drawn again).  A write touches only the temporary it
# made and its page's name; a failure removes that temporary only.  The
# temporaries of writers that died are _gc_temps()'s, once per session start.

def _host():
    import os
    import re
    # (the host's name: socket's under CPython; Sagebrush has no socket module, and its os.uname's nodename is the
    # same name; CPython on Windows has no os.uname)
    try:
        import socket
        name = socket.gethostname()
    except ImportError:
        try:
            name = os.uname().nodename
        except AttributeError:
            name = ""
    return re.sub(r"[^A-Za-z0-9_.-]", "_", name) or "host"


def _temp_for(root):
    """A new name for a temporary under root, one per call (made exclusively by _write_page)."""
    import os
    # (_thread, not threading: Sagebrush has no threading module; _thread.get_ident is the function threading
    # re-exports.  The pid and thread id are not unique in Sagebrush: the random part is what is)
    import _thread
    return os.path.join(root, ".plot3d-tmp", _host(), "%d-%d-%s" % (os.getpid(), _thread.get_ident(), os.urandom(8).hex()))


def _write_page(path, text):
    """text to path, atomically: its writer's temporary written whole and
    closed, then renamed over path (same directory tree, so one filesystem).
    A failure removes that temporary (by name) and raises."""
    import io
    import os
    root = os.path.dirname(path) or "."
    # (a file object, not a bare fd: if an interrupt skips the close, the
    # object's finalizer still closes it as the frame unwinds.  Made
    # exclusively: a name another writer holds is drawn again, and a directory
    # another writer removed, empty, in between is made again; a few times)
    for attempt in range(8):
        tmp = _temp_for(root)
        os.makedirs(os.path.dirname(tmp), exist_ok=True)
        try:
            f = open(tmp, "x", encoding="utf-8", opener=lambda p, fl: os.open(p, fl | getattr(os, "O_NOFOLLOW", 0), 0o666))
            break
        except (FileExistsError, FileNotFoundError):
            if attempt == 7:
                raise
    # (from here tmp is this write's own: the only temporary it removes)
    try:
        f.write(text)
        f.flush()
        # (to disk before the rename, where the file has a descriptor: Sagebrush's file objects have none)
        try:
            fd = f.fileno()
        except io.UnsupportedOperation:
            fd = None
        if fd is not None:
            os.fsync(fd)
        f.close()
        os.replace(tmp, path)
    except BaseException:
        f.close()
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    # (published: tmp's name is free, and another writer may have it already, so
    # nothing from here removes it (the correctness review's PLOT694-OWNERSHIP-2).  The
    # temporary's directories, if empty: .sagebrush holds only the pages; an
    # rmdir of a directory another writer uses fails)
    for d in (os.path.dirname(tmp), os.path.dirname(os.path.dirname(tmp))):
        try:
            os.rmdir(d)
        except OSError:
            break


_GC_BUDGET_S = 0.05      # (a pass's work, at most; the next pass goes on from its cursor)
_GC_LOG_BYTES = 64 * 1024  # (the log rotates past this, to one backup, .1)


def _pid_alive(pid):
    import os
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except OSError:
        return True  # (EPERM: a live process of another user)
    return True


def _gc_temps(root=".sagebrush", budget_s=_GC_BUDGET_S, clock=None, alive=None):
    """One time-bounded pass over this host's temporaries: a dead writer's is
    removed; a live writer's (or a reused pid's) is kept; other hosts' are in
    other directories, never read.  One deadline, from the pass's start, is
    checked as each entry is fetched (the resume's seek included) and right
    after each examination: a pass examines at least one entry and then stops
    without fetching another, so it takes at most the budget and one entry.  A
    pass that stops leaves a cursor (the last entry it kept), and the next
    pass resumes after it.  Not guaranteed: eventual collection while merely
    reading the kept entries before the dead ones exhausts each pass's budget
    (a directory has no random access); a pass whose budget runs out in its
    seek examines the entry it reached, which may re-examine a kept one rather
    than move its cursor forward (if that entry is the cursor itself, the next
    pass starts over, to examine the entries before it).  Each such pass still
    logs that it stopped.  Each pass appends one
    line to .plot3d-gc.log (rotated to one backup): what it removed and kept,
    and whether it stopped with entries left.  Returns that line's record."""
    import json
    import os
    import re
    import time
    clock = clock or time.monotonic
    alive = alive or _pid_alive
    d = os.path.join(root, ".plot3d-tmp", _host())
    cursor_path = os.path.join(root, ".plot3d-gc.cursor")
    try:
        cursor = open(cursor_path, encoding="utf-8").read().strip()
    except OSError:
        cursor = ""
    t0 = clock()
    rec = {"at": time.time(), "removed": 0, "kept": 0, "stopped": False, "resumed_after": cursor or None}
    try:
        it = os.scandir(d)
    except OSError:
        return None  # (no temporaries on this host)
    me = os.getpid()
    seeking = bool(cursor)
    resume = cursor   # (where the next pass resumes if this one stops: after an entry it kept)
    with it:
        for e in it:
            # (one deadline, from the pass's start: checked as each entry is
            # fetched, the seek's included, and again right after each
            # examination, so that once the budget is spent the pass stops
            # without fetching another entry.  An entry fetched past the deadline
            # is the pass's one examined entry (even if it is the cursor itself,
            # or before it: a re-examination, which keeps a kept one), so a pass
            # takes at most the budget and one entry)
            over = clock() - t0 > budget_s
            if seeking and not over:
                if e.name == cursor:
                    seeking = False
                continue
            # (the seek ran out of budget exactly at the cursor: this pass can't
            # move it forward, so the next one starts over, examining the entries
            # before it instead of only reading them)
            restart = seeking and e.name == cursor
            seeking = False
            # (<pid>-<tid>-<hex>, and the <pid>-<tid> of writers before the random part)
            m = re.fullmatch(r"(\d+)-(\d+)(?:-[0-9a-f]{16})?", e.name)
            removed = False
            if m and int(m.group(1)) != me and not alive(int(m.group(1))):
                try:
                    os.unlink(e.path)
                    rec["removed"] += 1
                    removed = True
                except OSError:
                    pass
            if not removed:
                rec["kept"] += 1
                resume = "" if restart else e.name  # (the cursor is a kept entry: one removed couldn't be found again)
            if over or clock() - t0 > budget_s:
                rec["stopped"] = True  # (conservatively, even after the last entry)
                break
    if seeking:
        rec["cursor_lost"] = True  # (its entry is gone, its writer done, and the pass read to the end in time: the next one starts over)
    nxt = resume if rec["stopped"] else ""
    try:
        with open(cursor_path, "w", encoding="utf-8") as f:
            f.write(nxt)
        log = os.path.join(root, ".plot3d-gc.log")
        if os.path.exists(log) and os.path.getsize(log) > _GC_LOG_BYTES:
            os.replace(log, log + ".1")
        with open(log, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec) + "\n")
    except OSError:
        pass
    return rec


def _short(v):
    s = "%.4g" % v
    return "0" if s == "-0" else s


# ------------------------------------------------------------------ SVG

def _view(azimuth, elevation):
    t, f = math.radians(azimuth), math.radians(elevation)
    e = (math.cos(f) * math.cos(t), math.cos(f) * math.sin(t), math.sin(f))  # toward the viewer
    u = (-math.sin(t), math.cos(t), 0.0)                                       # screen right
    w = (-math.sin(f) * math.cos(t), -math.sin(f) * math.sin(t), math.cos(f))  # screen up
    return e, u, w


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _norm(a):
    n = math.sqrt(_dot(a, a))
    return (a[0] / n, a[1] / n, a[2] / n) if n > 0 else (0.0, 0.0, 0.0)


def _render_svg(g, edges=None):
    # (edges: _svg_edges(g._primitives), when already read)
    o = g._options
    fs = o.get("figsize", (5.6, 4.6))
    if isinstance(fs, (int, float)):
        fs = (fs, fs * 0.82)
    W, H = float(fs[0]) * 100, float(fs[1]) * 100
    lo, hi, scale = g._layout()
    mid = [(lo[i] + hi[i]) / 2 for i in range(3)]
    e, u, w = _view(float(o.get("azimuth", -60)), float(o.get("elevation", 25)))
    light = _norm((e[0] + 0.5 * w[0] - 0.4 * u[0], e[1] + 0.5 * w[1] - 0.4 * u[1], e[2] + 0.5 * w[2] - 0.4 * u[2]))

    def disp(p):
        return ((p[0] - mid[0]) * scale[0], (p[1] - mid[1]) * scale[1], (p[2] - mid[2]) * scale[2])

    # fit the box's corners (and some room for labels) in the picture
    corners = [disp((a, b, c)) for a in (lo[0], hi[0]) for b in (lo[1], hi[1]) for c in (lo[2], hi[2])]
    xs = [_dot(c, u) for c in corners]
    ys = [_dot(c, w) for c in corners]
    title = o.get("title")
    top = 28 if title else 0
    m = 46
    k = min((W - 2 * m) / ((max(xs) - min(xs)) or 1), (H - top - 2 * m) / ((max(ys) - min(ys)) or 1))
    k *= float(o.get("zoom", 1))
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2

    def proj(d):
        return (W / 2 + (_dot(d, u) - cx) * k, top + (H - top) / 2 - (_dot(d, w) - cy) * k, _dot(d, e))

    items = []  # (depth, svg)
    # (a solid from a formula as a mesh, after the rest, so that edges' numbers stay)
    prims = [p for p in g._primitives]
    for p in g._primitives:
        if hasattr(p, "_picture"):
            prims.extend(p._picture())
    for i_, p in enumerate(prims):
        if isinstance(p, Mesh):
            base = p.color()
            op = float(p.options.get("opacity", 1))
            dv = [disp(v) if v is not None else None for v in p.vertices]
            faces, colors = p.faces, p.colors
            if len(faces) > _SVG_FACES:
                dv, faces, colors = _decimate(dv, faces, colors)
            pv = [proj(d) if d is not None else None for d in dv]
            # (each vertex's "x y" made once, for the polygons around it)
            xy = [_f1(q[0]) + " " + _f1(q[1]) if q is not None else None for q in pv]
            if edges is not None:
                edge = edges.get(i_)
            else:
                edge = p.options.get("edge_color")
                edge = _hex3(_rgb(edge)) if edge else None
            for f in faces:
                a, b, c = dv[f[0]], dv[f[1]], dv[f[2]]
                n = _norm(_cross((b[0] - a[0], b[1] - a[1], b[2] - a[2]), (c[0] - a[0], c[1] - a[1], c[2] - a[2])))
                if len(f) == 4 and n == (0.0, 0.0, 0.0):
                    d4 = dv[f[3]]
                    n = _norm(_cross((c[0] - a[0], c[1] - a[1], c[2] - a[2]), (d4[0] - b[0], d4[1] - b[1], d4[2] - b[2])))
                if n == (0.0, 0.0, 0.0):
                    continue  # a polygon of no area
                shade = 0.32 + 0.68 * abs(_dot(n, light))
                if colors is not None:
                    cs = [colors[i] for i in f]
                    col = tuple(sum(c_[j] for c_ in cs) / len(cs) for j in range(3))
                else:
                    col = base
                fill = _hex3(tuple(min(1.0, v * shade + 0.08 * (1 - v)) for v in col))
                pts = [pv[i] for i in f]
                depth = sum(q[2] for q in pts) / len(pts)
                d = "M" + "L".join([xy[i] for i in f]) + "Z"
                if op < 1:
                    items.append((depth, '<path d="%s" fill="%s" fill-opacity="%s"%s/>' % (
                        d, fill, _fmt(op), ' stroke="%s" stroke-width="0.4"' % edge if edge else "")))
                else:
                    items.append((depth, '<path d="%s" fill="%s" stroke="%s"%s/>' % (
                        d, fill, edge or fill, ' stroke-width="0.4"' if edge else "")))
        elif isinstance(p, Lines):
            if p.options.get("svg") is False:
                continue
            col = _hex(p.color())
            th = _fmt(float(p.options.get("thickness", 1.5)) * 1.2)
            op = float(p.options.get("opacity", 1))
            # (each point projected and written once, when a segment first needs it: its depth and "x y")
            end = '" stroke="%s" stroke-width="%s" stroke-linecap="round"%s/>' % (
                col, th, ' stroke-opacity="%s"' % _fmt(op) if op < 1 else "")
            if type(p.pts) not in (list, tuple):
                # (a sequence of its own kind: its iteration and slicing, as the segments of the scene take them)
                for a_, b_ in zip(p.pts, p.pts[1:]):
                    if a_ is None or b_ is None:
                        continue
                    pa, pb = proj(disp(a_)), proj(disp(b_))
                    items.append(((pa[2] + pb[2]) / 2 + 1e-6, '<path d="M%s %sL%s %s' % (
                        _f1(pa[0]), _f1(pa[1]), _f1(pb[0]), _f1(pb[1])) + end))
                continue
            prev, pa = None, None
            for b_ in p.pts:
                pb = None
                if b_ is not None and prev is not None:
                    if pa is None:
                        q = proj(disp(prev))
                        pa = (q[2], _f1(q[0]) + " " + _f1(q[1]))
                    q = proj(disp(b_))
                    pb = (q[2], _f1(q[0]) + " " + _f1(q[1]))
                    items.append(((pa[0] + pb[0]) / 2 + 1e-6, '<path d="M' + pa[1] + "L" + pb[1] + end))
                prev, pa = b_, pb
        elif isinstance(p, Points3):
            col = _hex(p.color())
            r = _fmt(math.sqrt(float(p.options.get("size", 6))) * 1.2)
            op = float(p.options.get("opacity", 1))
            for q in p.pts:
                pq = proj(disp(q))
                items.append((pq[2] + 1e-5, '<circle cx="%s" cy="%s" r="%s" fill="%s"%s/>' % (
                    _f1(pq[0]), _f1(pq[1]), r, col, ' fill-opacity="%s"' % _fmt(op) if op < 1 else "")))
        elif isinstance(p, Text3):
            pq = proj(disp(p.pos))
            fill = ' fill="%s"' % _hex(p.color()) if p.options.get("color") else ""
            items.append((pq[2] + 1e-4, '<text x="%s" y="%s" text-anchor="middle" dominant-baseline="middle"%s>%s</text>' % (
                _f1(pq[0]), _f1(pq[1]), fill, _esc(p.string))))
    labels = []
    if o.get("frame", True):
        _frame(items, labels, lo, hi, disp, proj, o.get("axes_labels") or ["x", "y", "z"], W, H, o.get("_tick_labels"))
    items.sort(key=lambda t: t[0])
    desc = g.description()
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %s %s" width="%s" height="%s" role="img" aria-label="%s" '
           'font-family="system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif" font-size="11" fill="currentColor" '
           'class="sb-plot sb-plot3d"><title>%s</title>' % (_fmt(W), _fmt(H), _fmt(W), _fmt(H), _esc(desc), _esc(desc))]
    if title:
        out.append('<text x="%s" y="20" text-anchor="middle" font-size="15" font-weight="600">%s</text>' % (_fmt(W / 2), _esc(title)))
    ground, ink = _ground(o.get("background"))
    if ground:
        out[0] = out[0].replace('fill="currentColor"', 'fill="%s"' % ink, 1)
        out.insert(1, '<rect width="%s" height="%s" fill="%s"/>' % (_fmt(W), _fmt(H), ground))
    out.append('<g fill="none" stroke-width="0.6" stroke-linejoin="round">')
    out.extend(s for _, s in items)
    out.append("</g>")
    out.extend(labels)
    out.append("</svg>")
    return _shift_text("".join(out))


_SVG_FACES = 4000  # more polygons than this are simplified in the SVG


def _hex3(rgb):
    return "#%x%x%x" % tuple(max(0, min(15, round(v * 15))) for v in rgb)


def _decimate(dv, faces, colors):
    """Fewer polygons for the SVG: vertices are merged on a grid (vertex
    clustering), and polygons that collapse are dropped."""
    R = 48
    while True:
        h = 2.0 / R
        cell, sums = {}, {}
        ids = [None] * len(dv)
        for i, d in enumerate(dv):
            if d is None:
                continue
            key = (int((d[0] + 1) / h), int((d[1] + 1) / h), int((d[2] + 1) / h))
            c = cell.get(key)
            if c is None:
                c = cell[key] = len(cell)
                sums[c] = [0.0, 0.0, 0.0, 0, [0.0, 0.0, 0.0]]
            ids[i] = c
            s = sums[c]
            s[0] += d[0]; s[1] += d[1]; s[2] += d[2]; s[3] += 1
            if colors is not None:
                for j in range(3):
                    s[4][j] += colors[i][j]
        out, seen = [], set()
        for f in faces:
            g = []
            for i in f:
                c = ids[i]
                if c is not None and c not in g:
                    g.append(c)
            if len(g) < 3:
                continue
            key = tuple(sorted(g))
            if key in seen:
                continue
            seen.add(key)
            out.append(tuple(g))
        if len(out) <= _SVG_FACES or R <= 12:
            break
        R = int(R * 0.8)
    verts = [None] * len(cell)
    cols = [None] * len(cell) if colors is not None else None
    for c, s in sums.items():
        verts[c] = (s[0] / s[3], s[1] / s[3], s[2] / s[3])
        if cols is not None:
            cols[c] = tuple(v / s[3] for v in s[4])
    return verts, out, cols


def _f1(v):
    s = "%.1f" % v
    if s.endswith(".0"):
        s = s[:-2]
    return "0" if s == "-0" else s


try:
    from _sbplot3d import fixed1 as _f1  # (the same text, natively)
except ImportError:  # (CPython)
    pass


def _frame(items, labels, lo, hi, disp, proj, names, W, H, tick_labels=None):
    """The bounding box's 12 edges (depth-sorted with the rest) and tick
    labels on three of its outer edges (tick_labels: an axis's own
    (position, text) ticks by its index, for plotly's category and date axes)."""
    P = {}
    for i, a in enumerate((lo[0], hi[0])):
        for j, b in enumerate((lo[1], hi[1])):
            for kk, c in enumerate((lo[2], hi[2])):
                P[(i, j, kk)] = proj(disp((a, b, c)))
    edges = []
    for a in (0, 1):
        for b in (0, 1):
            edges.append(((0, a, b), (1, a, b), 0))
            edges.append(((a, 0, b), (a, 1, b), 1))
            edges.append(((a, b, 0), (a, b, 1), 2))
    for s, t, _ in edges:
        pa, pb = P[s], P[t]
        items.append(((pa[2] + pb[2]) / 2 - 1e-6, '<path d="M%s %sL%s %s" stroke="currentColor" stroke-opacity="0.45" stroke-width="0.8"/>' % (
            _f1(pa[0]), _f1(pa[1]), _f1(pb[0]), _f1(pb[1]))))
    cx = sum(p[0] for p in P.values()) / 8
    cy = sum(p[1] for p in P.values()) / 8

    def outer(axis):
        # of the 4 edges along axis, the one farthest out on the screen,
        # preferring the bottom for x and y and the left for z
        best, score = None, None
        for s, t, ax in edges:
            if ax != axis:
                continue
            m = ((P[s][0] + P[t][0]) / 2, (P[s][1] + P[t][1]) / 2)
            sc = (m[1] - cy) if axis != 2 else (cx - m[0])
            sc += 0.15 * ((P[s][2] + P[t][2]) / 2)  # nearer edges win ties
            if score is None or sc > score:
                best, score = (s, t), sc
        return best

    for axis in range(3):
        s, t = outer(axis)
        a, b = lo[axis], hi[axis]
        ticks, step = nice_ticks(a, b, 4)
        own = dict((tick_labels or {}).get(axis) or ())
        if axis in (tick_labels or {}):
            ticks = list(own)
        pa, pb = P[s], P[t]
        mx, my = (pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2
        dx, dy = mx - cx, my - cy
        n = math.hypot(dx, dy) or 1
        ox, oy = dx / n, dy / n
        for v in ticks:
            if not (a - 1e-9 * abs(b - a) <= v <= b + 1e-9 * abs(b - a)):
                continue
            f = (v - a) / (b - a) if b > a else 0.5
            x, y = pa[0] + (pb[0] - pa[0]) * f, pa[1] + (pb[1] - pa[1]) * f
            labels.append('<path d="M%s %sL%s %s" stroke="currentColor" stroke-width="0.8"/>' % (
                _f1(x), _f1(y), _f1(x + 4 * ox), _f1(y + 4 * oy)))
            anchor = "middle" if abs(ox) < 0.5 else ("start" if ox > 0 else "end")
            labels.append('<text x="%s" y="%s" text-anchor="%s" dominant-baseline="middle" font-size="10">%s</text>' % (
                _f1(x + 13 * ox), _f1(y + 11 * oy), anchor, _esc(own[v] if v in own else _num(v, step))))
        name = names[axis] if axis < len(names) else ""
        if name:
            labels.append('<text x="%s" y="%s" text-anchor="middle" dominant-baseline="middle" font-style="italic" font-size="12">%s</text>' % (
                _f1(mx + 32 * ox), _f1(my + 28 * oy), _esc(_tex(name))))


def _tex(s):
    s = str(s)
    return s[1:-1] if len(s) > 1 and s[0] == "$" and s[-1] == "$" else s


# ------------------------------------------------------------------ helpers

def _fn(f, names):
    """A float function of the given variables from an expression, a
    callable, or a constant."""
    fast = getattr(f, "_fast_callable", None)
    if fast is not None:
        free = set(f._names()) if hasattr(f, "_names") else set()
        missing = free - set(names)
        if missing:
            raise ValueError("the expression %s has variables %s besides %s" % (f, ", ".join(sorted(missing)), ", ".join(names)))
        return fast(list(names))
    if callable(f):
        return f
    c = float(f)
    return lambda *a: c


def _rng(r, default_name):
    """(name, a, b) from (x, a, b) or (a, b)."""
    r = tuple(r)
    if len(r) == 3:
        v = r[0]
        name = str(v)
        return name, float(r[1]), float(r[2])
    if len(r) == 2:
        return default_name, float(r[0]), float(r[1])
    raise ValueError("a range is (variable, start, end) or (start, end)")


def _grid(F, nu, nv, ua, ub, va, vb):
    """Vertices F(u, v) on an (nu+1) x (nv+1) grid and its quads."""
    verts = []
    for i in range(nu + 1):
        u = ua + (ub - ua) * i / nu
        for j in range(nv + 1):
            v = va + (vb - va) * j / nv
            verts.append(F(u, v))
    faces = []
    W = nv + 1
    for i in range(nu):
        for j in range(nv):
            q = (i * W + j, (i + 1) * W + j, (i + 1) * W + j + 1, i * W + j + 1)
            if all(verts[t] is not None for t in q):
                faces.append(q)
    return verts, faces


def _pp(p, default):
    n = p.pop("plot_points", default)
    if n == "automatic":
        n = default
    if isinstance(n, (list, tuple)):
        return max(2, int(n[0])), max(2, int(n[1]))
    return max(2, int(n)), max(2, int(n))


def _surface(verts, faces, p, gopts, what="surface", zcolor=None):
    cmap = p.pop("cmap", p.pop("colormap", None))
    color = p.pop("color", p.pop("rgbcolor", None))
    if isinstance(color, str) and color in ("viridis", "rainbow", "hot", "coolwarm", "jet"):  # ('gray' is a color)
        cmap, color = color, None
    colors = None
    if cmap:
        vals = zcolor if zcolor is not None else [v[2] if v is not None else None for v in verts]
        fin = [z for z in vals if z is not None]
        a, b = (min(fin), max(fin)) if fin else (0, 1)
        name = cmap if isinstance(cmap, str) else "viridis"
        colors = [_cmap_rgb((z - a) / (b - a) if (z is not None and b > a) else 0.5, name) for z in vals]
    o = {"color": color, "opacity": p.pop("opacity", p.pop("alpha", 1)), "what": what,
         "legend_label": p.pop("legend_label", None)}
    if p.pop("lit", True) is False:
        o["lit"] = False
    if p.pop("offset", False):
        o["offset"] = True
    mesh = p.pop("mesh", False)
    mesh_color = p.pop("mesh_color", "black")
    if mesh:
        o["edge_color"] = mesh_color
    prims = [Mesh(verts, faces, colors, **o)]
    if mesh:
        prims.append(_mesh_lines(verts, faces, mesh_color))
    for k in ("adaptive", "max_depth", "initial_depth", "smooth", "texture", "boundary_style", "dots"):
        p.pop(k, None)
    return Graphics3d(prims, **gopts)


def _mesh_lines(verts, faces, color):
    pts = []
    seen = set()
    for f in faces:
        for a, b in zip(f, f[1:] + f[:1]):
            key = (min(a, b), max(a, b))
            if key in seen:
                continue
            seen.add(key)
            pts.extend((verts[a], verts[b], None))
    return Lines(pts, color=color, thickness=0.6, svg=False)  # the SVG outlines the polygons instead


# ------------------------------------------------------------------ builders

def plot3d(f, urange, vrange, adaptive=False, transformation=None, **options):
    """The graph z = f(x, y): plot3d(sin(x*y), (x, -3, 3), (y, -3, 3)).
    Options: color, opacity, plot_points (default 40), mesh=True,
    cmap='viridis' (color by height), frame, aspect_ratio.

    EXAMPLES::

        sage: var('y')
        y
        sage: plot3d(x^2 - y^2, (x, -1, 1), (y, -1, 1))
        Graphics3d Object
    """
    gopts, p = _split(options)
    xn, xa, xb = _rng(urange, "x")
    yn, ya, yb = _rng(vrange, "y")
    if isinstance(f, (list, tuple)):
        return parametric_plot3d(f, urange, vrange, **options)
    F = _fn(f, [xn, yn])
    nu, nv = _pp(p, 40)

    def pt(u, v):
        z = _ev(F, u, v)
        return None if z is None else (u, v, z)
    verts, faces = _grid(pt, nu, nv, xa, xb, ya, yb)
    gopts.setdefault("axes_labels", [xn, yn, "z"])
    return _surface(verts, faces, p, gopts, "surface z = %s" % (f,) if hasattr(f, "_names") else "surface")


def parametric_plot3d(f, urange, vrange=None, **options):
    """A curve parametric_plot3d((cos(t), sin(t), t/4), (t, 0, 6*pi)) or a
    surface parametric_plot3d((u*cos(v), u*sin(v), u), (u, 0, 1), (v, 0, 2*pi)).

    EXAMPLES::

        sage: var('t')
        t
        sage: parametric_plot3d((cos(t), sin(t), t), (t, 0, 4*pi))
        Graphics3d Object
    """
    gopts, p = _split(options)
    un, ua, ub = _rng(urange, "u")
    if vrange is None:
        # (as Sage's curve: equal ends and a reversed range are refused)
        if ua == ub:
            raise ValueError("plot start point and end point must be different")
        if ua > ub:
            raise ValueError("there must be at least 2 points")
        Fs = [_fn(c, [un]) for c in f]
        # (as Sage's curve: plot_points points, 75 by default, ua + i*delta)
        n = int(p.pop("plot_points", 75) if p.get("plot_points") != "automatic" else 75)
        p.pop("plot_points", None)
        n = max(2, n)
        delta = (ub - ua) / (n - 1)
        pts = []
        for i in range(n):
            t = ua + i * delta
            q = [_ev(F, t) for F in Fs]
            pts.append(None if None in q else tuple(q))
        o = {"color": p.pop("color", p.pop("rgbcolor", None)), "thickness": p.pop("thickness", 2),
             "legend_label": p.pop("legend_label", None)}
        return Graphics3d([Lines(pts, **o)], **gopts)
    vn, va, vb = _rng(vrange, "v")
    Fs = [_fn(c, [un, vn]) for c in f]
    nu, nv = _pp(p, 40)

    def pt(u, v):
        q = [_ev(F, u, v) for F in Fs]
        return None if None in q else tuple(q)
    verts, faces = _grid(pt, nu, nv, ua, ub, va, vb)
    return _surface(verts, faces, p, gopts, "parametric surface")


def spherical_plot3d(f, urange, vrange, **options):
    """r = f(theta, phi): theta the azimuth, phi the angle from the z-axis.

    EXAMPLES::

        sage: var('theta phi')
        (theta, phi)
        sage: spherical_plot3d(1 + 0*theta, (theta, 0, 2*pi), (phi, 0, pi))
        Graphics3d Object
    """
    gopts, p = _split(options)
    un, ua, ub = _rng(urange, "theta")
    vn, va, vb = _rng(vrange, "phi")
    F = _fn(f, [un, vn])
    nu, nv = _pp(p, 40)

    def pt(t, ph):
        r = _ev(F, t, ph)
        return None if r is None else (r * math.cos(t) * math.sin(ph), r * math.sin(t) * math.sin(ph), r * math.cos(ph))
    verts, faces = _grid(pt, nu, nv, ua, ub, va, vb)
    return _surface(verts, faces, p, gopts, "spherical surface")


def cylindrical_plot3d(f, urange, vrange, **options):
    """r = f(theta, z).

    EXAMPLES::

        sage: var('theta z')
        (theta, z)
        sage: cylindrical_plot3d(1 + 0*z, (theta, 0, 2*pi), (z, 0, 1))
        Graphics3d Object
    """
    gopts, p = _split(options)
    un, ua, ub = _rng(urange, "theta")
    vn, va, vb = _rng(vrange, "z")
    F = _fn(f, [un, vn])
    nu, nv = _pp(p, 40)

    def pt(t, z):
        r = _ev(F, t, z)
        return None if r is None else (r * math.cos(t), r * math.sin(t), z)
    verts, faces = _grid(pt, nu, nv, ua, ub, va, vb)
    return _surface(verts, faces, p, gopts, "cylindrical surface")


def revolution_plot3d(curve, trange, phirange=None, parallel_axis="z", **options):
    """The surface swept by the curve (x(t), z(t)) (or a function z = f(x))
    turning around the z-axis.

    EXAMPLES::

        sage: revolution_plot3d(x^2, (x, 0, 1))
        Graphics3d Object
    """
    gopts, p = _split(options)
    tn, ta, tb = _rng(trange, "t")
    if isinstance(curve, (list, tuple)):
        FX, FZ = _fn(curve[0], [tn]), _fn(curve[-1], [tn])
    else:
        FX, FZ = (lambda t: t), _fn(curve, [tn])
    pa, pb = (0.0, 2 * math.pi) if phirange is None else _rng(phirange, "phi")[1:]
    nu, nv = _pp(p, 40)

    def pt(t, ph):
        r, z = _ev(FX, t), _ev(FZ, t)
        if r is None or z is None:
            return None
        if parallel_axis == "x":
            return (z, r * math.cos(ph), r * math.sin(ph))
        if parallel_axis == "y":
            return (r * math.cos(ph), z, r * math.sin(ph))
        return (r * math.cos(ph), r * math.sin(ph), z)
    verts, faces = _grid(pt, nu, nv, ta, tb, pa, pb)
    return _surface(verts, faces, p, gopts, "surface of revolution")


# marching tetrahedra: a cube's corners and its six tetrahedra around the
# main diagonal 0-6
_CUBE = [(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0), (0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)]
_TETS = [(0, 5, 1, 6), (0, 1, 2, 6), (0, 2, 3, 6), (0, 3, 7, 6), (0, 7, 4, 6), (0, 4, 5, 6)]


def implicit_plot3d(f, xrange, yrange, zrange, contour=0, plot_points=40, **options):
    """The surface f(x, y, z) = contour: implicit_plot3d(x^2 + y^2 + z^2 == 4,
    (x, -2, 2), (y, -2, 2), (z, -2, 2)).

    EXAMPLES::

        sage: var('y z')
        (y, z)
        sage: implicit_plot3d(x^2 + y^2 + z^2 - 1, (x, -1, 1), (y, -1, 1), (z, -1, 1))
        Graphics3d Object
    """
    gopts, p = _split(options)
    if hasattr(f, "is_relational") and f.is_relational():
        f = f.lhs() - f.rhs()
    xn, xa, xb = _rng(xrange, "x")
    yn, ya, yb = _rng(yrange, "y")
    zn, za, zb = _rng(zrange, "z")
    F = _fn(f, [xn, yn, zn])
    n = max(3, int(plot_points if not isinstance(plot_points, (list, tuple)) else plot_points[0]))
    c0 = float(contour if not isinstance(contour, (list, tuple)) else contour[0])
    X = [xa + (xb - xa) * i / n for i in range(n + 1)]
    Y = [ya + (yb - ya) * i / n for i in range(n + 1)]
    Z = [za + (zb - za) * i / n for i in range(n + 1)]
    N1 = n + 1
    val = [None] * (N1 * N1 * N1)
    for i in range(N1):
        for j in range(N1):
            base = (i * N1 + j) * N1
            for k in range(N1):
                v = _ev(F, X[i], Y[j], Z[k])
                val[base + k] = None if v is None else v - c0
    verts, faces, at = [], [], {}

    def gid(i, j, k):
        return (i * N1 + j) * N1 + k

    def point(a, b):
        key = (a, b) if a < b else (b, a)
        r = at.get(key)
        if r is None:
            va, vb = val[a], val[b]
            t = va / (va - vb) if va != vb else 0.5
            ka, kb = _coord(a), _coord(b)
            verts.append(tuple(ka[q] + (kb[q] - ka[q]) * t for q in range(3)))
            r = at[key] = len(verts) - 1
        return r

    def _coord(g_):
        k = g_ % N1
        j = (g_ // N1) % N1
        i = g_ // (N1 * N1)
        return (X[i], Y[j], Z[k])

    for i in range(n):
        for j in range(n):
            for k in range(n):
                ids = [gid(i + a, j + b, k + c) for a, b, c in _CUBE]
                vs = [val[t] for t in ids]
                if None in vs:
                    continue
                if all(v < 0 for v in vs) or all(v >= 0 for v in vs):
                    continue
                for tet in _TETS:
                    g = [ids[t] for t in tet]
                    inside = [t for t in g if val[t] < 0]
                    outside = [t for t in g if val[t] >= 0]
                    if not inside or not outside:
                        continue
                    if len(inside) == 1:
                        a = inside[0]
                        tri = [point(a, b) for b in outside]
                        _orient_add(faces, verts, tri, _coord(a), [_coord(b) for b in outside])
                    elif len(inside) == 3:
                        a = outside[0]
                        tri = [point(a, b) for b in inside]
                        _orient_add(faces, verts, tri, None, None, out_pt=_coord(a), in_pts=[_coord(b) for b in inside])
                    else:
                        a, b = inside
                        c, d = outside
                        quad = [point(a, c), point(a, d), point(b, d), point(b, c)]
                        _orient_add(faces, verts, quad, _coord(a), [_coord(c), _coord(d)])
    return _surface(verts, faces, p, gopts, "implicit surface")


def _orient_add(faces, verts, poly, in_pt, out_pts, out_pt=None, in_pts=None):
    # orient the polygon's normal from the inside (f < c) to the outside
    a, b, c = (verts[t] for t in poly[:3])
    n = _cross((b[0] - a[0], b[1] - a[1], b[2] - a[2]), (c[0] - a[0], c[1] - a[1], c[2] - a[2]))
    if in_pt is not None:
        o = [sum(q[t] for q in out_pts) / len(out_pts) - in_pt[t] for t in range(3)]
    else:
        o = [out_pt[t] - sum(q[t] for q in in_pts) / len(in_pts) for t in range(3)]
    faces.append(tuple(poly) if _dot(n, o) >= 0 else tuple(reversed(poly)))


def sphere(center=(0, 0, 0), size=1, **options):
    """sphere((0, 0, 0), 1, color='red', opacity=0.5)

    EXAMPLES::

        sage: sphere((0, 0, 0), size=2)
        Graphics3d Object
    """
    gopts, p = _split(options)
    cx, cy, cz = (float(v) for v in center)
    r = float(size)
    nu, nv = 36, 18

    def pt(t, ph):
        return (cx + r * math.cos(t) * math.sin(ph), cy + r * math.sin(t) * math.sin(ph), cz + r * math.cos(ph))
    verts, faces = _grid(pt, nu, nv, 0.0, 2 * math.pi, 0.0, math.pi)
    p.setdefault("color", p.pop("rgbcolor", "blue"))
    return _surface(verts, faces, p, gopts, "sphere")


def point3d(v, size=5, **options):
    """point3d((1, 2, 3)) or point3d([(0, 0, 0), (1, 1, 1)], size=10, color='red')

    EXAMPLES::

        sage: point3d((1, 2, 3)), point3d([(0, 0, 0), (1, 1, 1)])
        (Graphics3d Object, Graphics3d Object)
    """
    gopts, p = _split(options)
    pts = list(v)
    if pts and not isinstance(pts[0], (list, tuple)):
        pts = [pts]
    pts = [q for q in (_finite3(q) for q in pts) if q is not None]
    o = {"color": p.pop("color", p.pop("rgbcolor", "blue")), "size": float(size) * 1.5,
         "opacity": float(p.pop("opacity", p.pop("alpha", 1))), "glow": p.pop("glow", None)}
    return Graphics3d([Points3(pts, **o)], **gopts)


def line3d(points, thickness=1, **options):
    """line3d([(0, 0, 0), (1, 1, 1), (2, 0, 1)], color='red')

    EXAMPLES::

        sage: line3d([(0, 0, 0), (1, 1, 1), (2, 0, 1)])
        Graphics3d Object
    """
    gopts, p = _split(options)
    pts = [_finite3(q) for q in points]
    o = {"color": p.pop("color", p.pop("rgbcolor", "blue")), "thickness": float(thickness) * 1.5,
         "opacity": float(p.pop("opacity", p.pop("alpha", 1))), "glow": p.pop("glow", None)}
    return Graphics3d([Lines(pts, **o)], **gopts)


def arrow3d(start, end, width=1, **options):
    """An arrow from start to end.

    EXAMPLES::

        sage: arrow3d((0, 0, 0), (1, 1, 1))
        Graphics3d Object
    """
    gopts, p = _split(options)
    a, b = _finite3(start), _finite3(end)
    color = p.pop("color", p.pop("rgbcolor", "blue"))
    d = [b[i] - a[i] for i in range(3)]
    L = math.sqrt(_dot(d, d)) or 1.0
    head = 0.15 * L
    # a cone for the head: a small fan of triangles
    t = _norm(d)
    q = _norm(_cross(t, (0, 0, 1) if abs(t[2]) < 0.9 else (1, 0, 0)))
    s = _cross(t, q)
    base = tuple(b[i] - t[i] * head for i in range(3))
    rr = head * 0.35
    ring = [tuple(base[i] + rr * (math.cos(2 * math.pi * k / 12) * q[i] + math.sin(2 * math.pi * k / 12) * s[i]) for i in range(3)) for k in range(12)]
    verts = ring + [b]
    faces = [(k, (k + 1) % 12, 12) for k in range(12)]
    return Graphics3d([Lines([a, base], color=color, thickness=float(width) * 2),
                       Mesh(verts, faces, None, color=color, what="arrow head")], **gopts)


def text3d(txt, pos, **options):
    """A text label in space.

    EXAMPLES::

        sage: text3d("origin", (0, 0, 0))
        Graphics3d Object
    """
    gopts, p = _split(options)
    color = p.pop("color", p.pop("rgbcolor", None))
    _rgb(color)  # (a wrong color is an error here, '' and () too)
    return Graphics3d([Text3(txt, _finite3(pos), color=color)], **gopts)


def polygon3d(points, **options):
    """A polygon in space.

    EXAMPLES::

        sage: polygon3d([(0, 0, 0), (1, 0, 0), (0, 1, 1)])
        Graphics3d Object
    """
    gopts, p = _split(options)
    pts = [_finite3(q) for q in points]
    return _surface(pts, [tuple(range(len(pts)))] if len(pts) <= 4 else [(0, i, i + 1) for i in range(1, len(pts) - 1)],
                    p, gopts, "polygon")


def plot_vector_field3d(functions, xrange, yrange, zrange, plot_points=5, colors="jet", **options):
    """Arrows of the field (f, g, h) on a grid.

    EXAMPLES::

        sage: var('y z')
        (y, z)
        sage: plot_vector_field3d((y, -x, z), (x, -1, 1), (y, -1, 1), (z, -1, 1), plot_points=3)
        Graphics3d Object
    """
    gopts, p = _split(options)
    xn, xa, xb = _rng(xrange, "x")
    yn, ya, yb = _rng(yrange, "y")
    zn, za, zb = _rng(zrange, "z")
    Fs = [_fn(c, [xn, yn, zn]) for c in functions]
    n = int(plot_points if not isinstance(plot_points, (list, tuple)) else plot_points[0])
    pts, vecs = [], []
    for i in range(n):
        for j in range(n):
            for k in range(n):
                q = (xa + (xb - xa) * i / max(1, n - 1), ya + (yb - ya) * j / max(1, n - 1), za + (zb - za) * k / max(1, n - 1))
                v = [_ev(F, *q) for F in Fs]
                if None not in v:
                    pts.append(q)
                    vecs.append(v)
    if not vecs:
        return Graphics3d([], **gopts)
    big = max(math.sqrt(_dot(v, v)) for v in vecs) or 1.0
    cell = min((xb - xa), (yb - ya), (zb - za)) / max(1, n - 1)
    g = Graphics3d([], **gopts)
    for q, v in zip(pts, vecs):
        L = math.sqrt(_dot(v, v))
        if L == 0:
            continue
        s = cell * 0.9 / big
        c = _cmap_rgb(L / big, "viridis") if colors in ("jet", "viridis") else p.get("color", "blue")
        g = g + arrow3d(q, tuple(q[i] + v[i] * s for i in range(3)), color=c)
    return g


# ------------------------------------------------------------------ platonic solids

def _vec3(x):
    if len(x) == 1:
        x = tuple(x[0])
    if len(x) != 3:
        raise ValueError("expected three coordinates, got %r" % (x,))
    return x


def _hull_faces(V):
    """The faces of the convex polyhedron with vertices V (all extreme), each
    ordered counterclockwise seen from outside."""
    n, faces, seen = len(V), [], set()
    c0 = tuple(sum(v[i] for v in V) / n for i in range(3))
    for i in range(n):
        for j in range(i + 1, n):
            for k in range(j + 1, n):
                a, b, c = V[i], V[j], V[k]
                nrm = _cross(tuple(b[t] - a[t] for t in range(3)), tuple(c[t] - a[t] for t in range(3)))
                if _dot(nrm, nrm) < 1e-18:
                    continue
                d = [_dot(nrm, tuple(V[m][t] - a[t] for t in range(3))) for m in range(n)]
                if max(d) > 1e-9 and min(d) < -1e-9:
                    continue
                face = tuple(m for m in range(n) if abs(d[m]) <= 1e-9)
                if face in seen:
                    continue
                seen.add(face)
                out = nrm if max(d) <= 1e-9 else tuple(-t for t in nrm)
                fc = tuple(sum(V[m][t] for m in face) / len(face) for t in range(3))
                u = _norm(tuple(V[face[0]][t] - fc[t] for t in range(3)))
                w = _cross(_norm(out), u)
                ang = lambda m: math.atan2(_dot(w, tuple(V[m][t] - fc[t] for t in range(3))),
                                           _dot(u, tuple(V[m][t] - fc[t] for t in range(3))))
                faces.append(tuple(sorted(face, key=ang)))
    return faces


def _solid(V, radius, center, options, what):
    gopts, p = _split(options)
    r = max(math.sqrt(_dot(v, v)) for v in V)
    cx, cy, cz = (float(t) for t in center)
    s = float(radius) / r
    verts = [(cx + v[0] * s, cy + v[1] * s, cz + v[2] * s) for v in V]
    color = p.pop("color", p.pop("rgbcolor", "blue"))
    o = {"color": color, "opacity": float(p.pop("opacity", p.pop("alpha", 1))), "what": what, "flat": True,
         "legend_label": p.pop("legend_label", None)}
    if p.pop("lit", True) is False:
        o["lit"] = False
    if p.pop("offset", False):
        o["offset"] = True
    return Graphics3d([Mesh(verts, _hull_faces(V), None, **o)], **gopts)


_PHI = (1 + math.sqrt(5)) / 2


def tetrahedron(center=(0, 0, 0), size=1, **options):
    """A regular tetrahedron inscribed in the sphere of radius size about center.

        tetrahedron(color='red', opacity=0.5)

    EXAMPLES::

        sage: tetrahedron()
        Graphics3d Object
    """
    V = [(0, 0, 1), (math.sqrt(8 / 9), 0, -1 / 3), (-math.sqrt(2 / 9), math.sqrt(2 / 3), -1 / 3),
         (-math.sqrt(2 / 9), -math.sqrt(2 / 3), -1 / 3)]
    return _solid(V, size, center, options, "tetrahedron")


def cube(center=(0, 0, 0), size=1, **options):
    """A cube with edges of length size, parallel to the axes.

    EXAMPLES::

        sage: cube(), cube(size=2).bounding_box()
        (Graphics3d Object, ((-1.0, -1.0, -1.0), (1.0, 1.0, 1.0)))
    """
    V = [(a, b, c) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
    return _solid(V, float(size) * math.sqrt(3) / 2, center, options, "cube")


def octahedron(center=(0, 0, 0), size=1, **options):
    """A regular octahedron with vertices at distance size from center, on the axes.

    EXAMPLES::

        sage: octahedron()
        Graphics3d Object
    """
    V = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
    return _solid(V, size, center, options, "octahedron")


def dodecahedron(center=(0, 0, 0), size=1, **options):
    """A regular dodecahedron inscribed in the sphere of radius size about center.

    EXAMPLES::

        sage: dodecahedron()
        Graphics3d Object
    """
    g, h = _PHI, 1 / _PHI
    V = [(a, b, c) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
    for a in (-h, h):
        for b in (-g, g):
            V += [(0, a, b), (a, b, 0), (b, 0, a)]
    return _solid(V, size, center, options, "dodecahedron")


def icosahedron(center=(0, 0, 0), size=1, **options):
    """A regular icosahedron inscribed in the sphere of radius size about center.

        icosahedron(color='orange', opacity=0.5).translate((0, 0, 1)) + tetrahedron()

    EXAMPLES::

        sage: icosahedron()
        Graphics3d Object
    """
    V = []
    for a in (-1, 1):
        for b in (-_PHI, _PHI):
            V += [(0, a, b), (a, b, 0), (b, 0, a)]
    return _solid(V, size, center, options, "icosahedron")
