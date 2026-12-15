"""matplotlib.patches for sagebrush: Rectangle, Circle, Ellipse and Polygon,
drawn by Axes.add_patch as filled polygons (an ellipse by 128 points), with
matplotlib's defaults: filled with C0 and no visible edge, unless an
edgecolor is given or fill=False (then the edge is black); and FancyArrow,
Axes.arrow's (a black edge by default, as matplotlib's).

    import matplotlib.pyplot as plt
    from matplotlib.patches import Rectangle
    fig, ax = plt.subplots()
    ax.add_patch(Rectangle((0, 0), 2, 1, facecolor='orange', edgecolor='k'))
"""

import math


def _f(v):
    return float(v)


def _check_color(c, alpha=None):
    # (a color as matplotlib's to_rgba reads it, with the patch's alpha replacing its own: one it refuses, its
    # ValueError; sagebrush's own CSS forms ('currentColor', 'rgba(...)' as drawn) and one not supported yet are left
    # to the drawing)
    if c is None or (isinstance(c, str) and (c == "currentColor" or c.startswith(("rgba(", "rgb(")))):
        return
    from matplotlib.colors import to_rgba
    try:
        to_rgba(c, alpha)
    except NotImplementedError:
        pass


def _check_alpha(alpha):
    # (as matplotlib's Artist.set_alpha)
    from numbers import Real
    if alpha is not None and not isinstance(alpha, Real):
        raise TypeError("alpha must be numeric or None, not %s" % type(alpha))
    if alpha is not None and not (0 <= alpha <= 1):
        raise ValueError("alpha (%s) is outside 0-1 range" % alpha)


class _Resolved(tuple):
    """an RGBA tuple to_rgba made of a color when it was set (a cycle color 'C0'), kept as it is"""


def _frozen(c):
    # (a color list or array as it is now: changed later, the patch keeps it, as matplotlib stores its RGBA; a
    # cycle color 'C0' read from the cycle now, as matplotlib resolves it when set)
    import re
    if isinstance(c, str) and re.fullmatch(r"C[0-9]+", c):
        from matplotlib.colors import to_rgba
        return _Resolved(to_rgba(c))
    if hasattr(c, "tolist") and hasattr(c, "copy"):
        return c.copy()  # (an array: a copy, its shape kept)
    if isinstance(c, list):
        return tuple(_frozen(v) for v in c)
    if isinstance(c, tuple):
        return tuple(_frozen(v) for v in c)  # (a (color, alpha) pair's color list too)
    return c


def _default_lw():
    from matplotlib.pyplot import _patch_lw
    return _patch_lw()


def _rc_face_default():
    """rcParams['patch.facecolor'] as a patch's default face: RGBA, or 'none' (a 'C<n>' whose cycle entry is
    'none' too), transparent under any alpha, as matplotlib's"""
    from matplotlib import rcParams
    from matplotlib.colors import to_rgba, _cycle_colors
    import re
    fd = rcParams["patch.facecolor"]
    if isinstance(fd, str) and re.fullmatch(r"C[0-9]+", fd):
        cyc = _cycle_colors()
        e = cyc[int(fd[1:]) % len(cyc)] if cyc else None
        if isinstance(e, str) and e.lower() == "none":
            return "none"
    if isinstance(fd, str) and fd.lower() == "none":
        return "none"
    try:
        return to_rgba(fd)
    except ValueError:
        if not (isinstance(fd, str) and "," in fd):
            raise
        # (an rc color written "r, g, b", as matplotlib's rc files and rcParams take it)
        return to_rgba(tuple(float(v) for v in fd.split(",")))


class Patch:
    """A shape on an Axes (the common options of matplotlib's patches)."""

    def __init__(self, *, color=None, facecolor=None, fc=None, edgecolor=None, ec=None, fill=True, alpha=None,
                 linewidth=None, lw=None, label=None, linestyle=None, ls=None, zorder=None, hatch=None, **kw):
        face = facecolor if facecolor is not None else fc
        edge = edgecolor if edgecolor is not None else ec
        # (color sets both, as matplotlib's; a facecolor or edgecolor given overrides it)
        if color is not None:
            face = color if face is None else face
            edge = color if edge is None else edge
        # (each color checked when given, as matplotlib's set_facecolor/set_edgecolor: an invalid one its ValueError)
        # (before the alpha is set, as matplotlib's __init__ sets the colors first: an RGBA past 1 refused even with one)
        _check_color(face)
        _check_color(edge)
        _check_alpha(alpha)
        self._face, self._edge, self._fill = _frozen(face), _frozen(edge), bool(fill)
        self._alpha, self._label = alpha, label
        # (no width given: rcParams["patch.linewidth"] as it is set now, as matplotlib's)
        self._lw = _default_lw() if linewidth is None and lw is None else linewidth if linewidth is not None else lw
        # (the outline's linestyle, as drawn: 'none' no outline, '--' dashed, as matplotlib's)
        self._ls = linestyle if linestyle is not None else ls
        self._face_default = None
        self._rc_face()
        self.axes = None
        # (rcParams' patch defaults as the patch is made, matplotlib's: a plain Patch's legend swatch takes them)
        from matplotlib import rcParams as _rc
        self._rc_made = (_rc["patch.facecolor"], _rc["patch.edgecolor"], _rc["patch.force_edgecolor"],
                         _rc["patch.linewidth"])
        self._edge_rc_now()
        self._lw_rc_now()

    # (a FancyArrow takes rcParams' patch.edgecolor whether filled or not, as matplotlib's _edge_default)
    _edge_default = False

    def _edge_rc_now(self):
        # (the edge used when none is given: rcParams["patch.edgecolor"] when patch.force_edgecolor is set or the
        # patch isn't filled, else none; read when the edge, fill or alpha is set, as matplotlib's _set_edgecolor,
        # and kept as it was then: a name as given, a 'C0' as its RGBA then (from the color cycle of the time), a
        # sequence copied as a tuple (a ('none', alpha) pair still none under the patch's alpha))
        import re
        from matplotlib import rcParams
        from matplotlib.colors import to_rgba
        force = rcParams["patch.force_edgecolor"] or self._edge_default or not self._fill
        e = rcParams["patch.edgecolor"] if force else None
        if isinstance(e, str) and re.fullmatch(r"C[0-9]+", e):
            e = to_rgba(e)
        elif e is not None and not isinstance(e, str):
            e = tuple(e.tolist() if hasattr(e, "tolist") else e)
        self._edge_rc = e

    def _lw_rc_now(self):
        # (the width used when none is given: rcParams["patch.linewidth"] when the patch is made or its width set
        # to None, as matplotlib's set_linewidth)
        from matplotlib import rcParams
        self._lw_rc = float(rcParams["patch.linewidth"])

    def _rc_face(self):
        # (matplotlib's patch.facecolor, read as RGBA when the patch is made without a face, and again when its face
        # is reset to None or its alpha or fill set, as matplotlib's: its default 'C0' from the color cycle then;
        # 'none' kept, transparent under any alpha; a face given reads none of it)
        # (one Sagebrush can't read (an xkcd name) refused when the patch is made; read again later, the default it
        # had kept, as before patch.facecolor was read)
        if self._face is not None:
            return
        try:
            self._face_default = _rc_face_default()
        except NotImplementedError:
            if self._face_default is None:
                raise

    def __repr__(self):
        # (matplotlib's: str() is the readable form, repr() the object's)
        return "<matplotlib.patches.%s object at 0x%x>" % (type(self).__name__, id(self) & 0xffffffffffff)

    def get_verts(self):
        """The vertices, in data coordinates (a closed path's last is not repeated)."""
        raise NotImplementedError

    def get_label(self):
        return "" if self._label is None else self._label

    def get_alpha(self):
        return self._alpha

    def get_visible(self):
        return True

    def get_zorder(self):
        return 1  # (matplotlib's patches')

    def set_label(self, s):
        self._label = s
        # (the shape drawn takes it too, for a legend made after, as matplotlib's)
        if getattr(self, "_prim", None) is not None:
            o = self._prim.options
            # (None: no label, '' in a legend of explicit handles, as matplotlib's)
            o["label_given"] = "" if s is None else str(s)
            o["label"] = None if s is None or str(s).startswith("_") else str(s)

    def _drawn(self):
        # (the shape add_patch drew, whose options the setters change too: the patch as drawn, as matplotlib's)
        return getattr(self, "_prim", None)

    def _restyle(self):
        # (the shape drawn restyled from the patch as it is now, as add_patch styles it: a face or edge reset to None
        # matplotlib's default again)
        pr = self._drawn()
        if pr is None:
            return
        from matplotlib.pyplot import _patch_prim
        o = _patch_prim(self, getattr(self, "_face_default", "#1f77b4")).options
        for k in ("color", "fill", "alpha", "edgecolor", "thickness", "linewidth", "face_given", "edge_given",
                  "edge_alpha", "lw_rc"):
            pr.options.pop(k, None)
            if k in o:
                pr.options[k] = o[k]

    def set_facecolor(self, c):
        _check_color(c, self._alpha)
        if c is None and self._face_default is None:
            self._face_default = _rc_face_default()  # (refused before anything changes)
        self._face = _frozen(c)
        self._rc_face()
        self._restyle()

    def set_edgecolor(self, c):
        _check_color(c, self._alpha)
        self._edge = _frozen(c)
        self._edge_rc_now()
        self._restyle()

    def set_color(self, c):
        self.set_facecolor(c)
        self.set_edgecolor(c)

    def set_alpha(self, a):
        # (the colors checked under the new alpha first: one valid only under the old (past 1) refused, nothing
        # changed, as matplotlib's)
        _check_alpha(a)
        _check_color(self._face, a)
        _check_color(self._edge, a)
        self._alpha = a
        self._edge_rc_now()
        self._rc_face()
        self._restyle()

    def set_fill(self, b):
        self._fill = bool(b)
        self._edge_rc_now()
        self._rc_face()
        self._restyle()

    def get_fill(self):
        return self._fill

    def set_linewidth(self, w):
        # (None: rcParams["patch.linewidth"] as it is set now, as matplotlib's)
        self._lw = _default_lw() if w is None else float(w)
        self._lw_rc_now()
        self._restyle()

    def get_linewidth(self):
        return getattr(self, "_lw_rc", 1.0) if self._lw is None else float(self._lw)

    def get_facecolor(self):
        """The face as RGBA, as matplotlib's: transparent when not filled, alpha (if set) replacing the color's."""
        from matplotlib.colors import to_rgba
        f = self._face if self._face is not None else getattr(self, "_face_default", "#1f77b4")
        # (an RGBA tuple as stored, as matplotlib keeps the one it made when the color was set)
        c = f if isinstance(f, tuple) and len(f) == 4 and self._alpha is None else to_rgba(f, self._alpha)
        return c[:3] + (0,) if not self._fill else c  # (an int 0, as matplotlib's)

    def get_edgecolor(self):
        """The edge as RGBA, as matplotlib's: none ((0, 0, 0, 0)) unless given, patch.force_edgecolor is set or the
        patch isn't filled (then rcParams["patch.edgecolor"], black by default)."""
        from matplotlib.colors import to_rgba
        if self._edge is None:
            rc = getattr(self, "_edge_rc", None if self._fill else "black")
            if rc is None:
                return (0.0, 0.0, 0.0, 0.0)
            # (an RGBA kept as read when the patch was made ('C0' with its int 1), as matplotlib keeps it)
            return rc if isinstance(rc, tuple) and len(rc) == 4 and self._alpha is None else to_rgba(rc, self._alpha)
        e = self._edge
        return e if isinstance(e, tuple) and len(e) == 4 and self._alpha is None else to_rgba(e, self._alpha)


class Rectangle(Patch):
    """Rectangle(xy, width, height, angle=0): its lower left corner at xy,
    turned by angle degrees about it."""

    def __init__(self, xy, width, height, *, angle=0.0, rotation_point="xy", **kw):
        super().__init__(**kw)
        self._x, self._y = _f(xy[0]), _f(xy[1])
        self._width, self._height, self.angle = _f(width), _f(height), _f(angle)

    def get_verts(self):
        x, y, w, h = self._x, self._y, self._width, self._height
        c, s = math.cos(math.radians(self.angle)), math.sin(math.radians(self.angle))
        return [(x + c * dx - s * dy, y + s * dx + c * dy) for dx, dy in ((0, 0), (w, 0), (w, h), (0, h))]

    def get_x(self):
        return self._x

    def get_y(self):
        return self._y

    def get_xy(self):
        return (self._x, self._y)

    def get_width(self):
        return self._width

    def get_height(self):
        return self._height

    def set_xy(self, xy):
        self._x, self._y = _f(xy[0]), _f(xy[1])

    def set_width(self, w):
        self._width = _f(w)

    def set_height(self, h):
        self._height = _f(h)

    def __str__(self):
        return "Rectangle(xy=(%g, %g), width=%g, height=%g, angle=%g)" % (self._x, self._y, self._width, self._height, self.angle)



class Ellipse(Patch):
    """Ellipse(xy, width, height, angle=0): centered at xy, axes width and
    height, turned by angle degrees."""

    _N = 128

    def __init__(self, xy, width, height, *, angle=0, **kw):
        super().__init__(**kw)
        self._center = (_f(xy[0]), _f(xy[1]))
        self.width, self.height, self.angle = _f(width), _f(height), _f(angle)

    def get_verts(self):
        cx, cy = self._center
        a, b = self.width / 2, self.height / 2
        c, s = math.cos(math.radians(self.angle)), math.sin(math.radians(self.angle))
        out = []
        for i in range(self._N):
            t = 2 * math.pi * i / self._N
            u, v = a * math.cos(t), b * math.sin(t)
            out.append((cx + c * u - s * v, cy + s * u + c * v))
        return out

    def get_center(self):
        return self._center

    def set_center(self, xy):
        self._center = (_f(xy[0]), _f(xy[1]))

    def __str__(self):
        return "Ellipse(xy=(%s, %s), width=%s, height=%s, angle=%s)" % (self._center[0], self._center[1], self.width, self.height, self.angle)



class Circle(Ellipse):
    """Circle(xy, radius=5)."""

    def __init__(self, xy, radius=5, **kw):
        super().__init__(xy, 2 * radius, 2 * radius, **kw)
        self.radius = _f(radius)

    def get_radius(self):
        return self.radius

    def set_radius(self, r):
        self.radius = _f(r)
        self.width = self.height = 2 * self.radius

    def __str__(self):
        return "Circle(xy=(%g, %g), radius=%g)" % (self._center[0], self._center[1], self.radius)



class Polygon(Patch):
    """Polygon(xy, closed=True): the vertices xy, an N x 2 sequence."""

    def __init__(self, xy, *, closed=True, **kw):
        super().__init__(**kw)
        pts = xy.tolist() if hasattr(xy, "tolist") else xy
        self._xy = [(_f(p[0]), _f(p[1])) for p in pts]
        self._closed = bool(closed)

    def get_verts(self):
        return list(self._xy)

    def get_xy(self):
        import numpy as np
        return np.array(self._xy + self._xy[:1] if self._closed and self._xy else self._xy)

    def set_xy(self, xy):
        pts = xy.tolist() if hasattr(xy, "tolist") else xy
        self._xy = [(_f(p[0]), _f(p[1])) for p in pts]

    def get_closed(self):
        return self._closed

    def __str__(self):
        n = len(self._xy) + (1 if self._closed and self._xy else 0)
        return "Polygon%d((%g, %g) ...)" % ((n,) + self._xy[0]) if self._xy else "Polygon0()"


def _hypot(a, b):
    # (np.hypot's value to the last bit: the square root corrected by its error, as the C library computes it)
    a, b = abs(a), abs(b)
    if math.isinf(a) or math.isinf(b):
        return math.inf
    if math.isnan(a) or math.isnan(b):
        return math.nan
    if a < b:
        a, b = b, a
    if b == 0 or b <= a * 2.0 ** -54:
        return a + b
    k = 1.0
    if a > 2.0 ** 500:
        a, b, k = a * 2.0 ** -600, b * 2.0 ** -600, 2.0 ** 600
    elif b < 2.0 ** -500:
        a, b, k = a * 2.0 ** 600, b * 2.0 ** 600, 2.0 ** -600
    h = math.sqrt(a * a + b * b)
    if h <= 2.0 * b:
        d = h - b
        t1, t2 = a * (2.0 * d - a), (d - 2.0 * (a - b)) * d
    else:
        d = h - a
        t1, t2 = 2.0 * d * (a - 2.0 * b), (4.0 * d - b) * b + d * d
    return (h - (t1 + t2) / (2.0 * h)) * k


def _fma(a, b, c):
    """a * b + c rounded once, as a fused multiply-add"""
    if not (math.isfinite(a) and math.isfinite(b) and math.isfinite(c)):
        return a * b + c
    from fractions import Fraction
    r = Fraction(a) * Fraction(b) + Fraction(c)
    return float(r) if r else a * b + c


def _plain(*vs):
    # (Python numbers, NumPy integers and float64: other NumPy floats (matplotlib computes in their precision) and
    # arrays refused)
    for v in vs:
        dt = getattr(v, "dtype", None)
        if dt is not None and (getattr(v, "ndim", 0) != 0 or (dt.kind == "f" and dt.itemsize != 8)
                               or dt.kind not in "biuf"):
            raise NotImplementedError("FancyArrow of %s values is not in Sagebrush yet" % dt)


class FancyArrow(Polygon):
    """FancyArrow(x, y, dx, dy, width=0.001, ...): an arrow polygon from (x, y)
    by (dx, dy), as Axes.arrow makes it: its head head_width wide and
    head_length long (3 * width and 1.5 * head_width by default), after the
    length unless length_includes_head; shape 'full', 'left' or 'right';
    overhang the fraction its head's back is swept; head_starts_at_zero."""

    _KW = {"color", "facecolor", "fc", "edgecolor", "ec", "fill", "alpha", "linewidth", "lw", "label"}
    _edge_default = True  # (no edge given: rcParams' patch.edgecolor, black by default, filled or not)

    def __init__(self, x, y, dx, dy, *, width=0.001, length_includes_head=False, head_width=None,
                 head_length=None, shape="full", overhang=0, head_starts_at_zero=False, **kw):
        for k in kw:
            if k not in self._KW:
                raise NotImplementedError("FancyArrow's %s= is not in Sagebrush yet" % k)
        _plain(x, y, dx, dy, width, head_width, head_length, overhang)
        # (Patch's own color, facecolor, edgecolor and linewidth first, color over the other two; then the aliases
        # fc, ec and lw over them, as matplotlib's Patch.__init__ applies its **kwargs after)
        color, face, edge = kw.pop("color", None), kw.pop("facecolor", None), kw.pop("edgecolor", None)
        if color is not None:
            if face is not None or edge is not None:
                import warnings
                warnings.warn("Setting the 'color' property will override the edgecolor or facecolor properties.",
                              UserWarning, stacklevel=3)
            face = edge = color
        lw = kw.pop("linewidth", None)
        # (an alias given, even None, set after: ec=None the default edge, fc=None the default face, over
        # color, as matplotlib's **kwargs update; facecolor=None and edgecolor=None are the parameters' defaults)
        for a, v in (("fc", face), ("ec", edge), ("lw", lw)):
            if a not in kw:
                kw[a] = v
        Patch.__init__(self, **kw)
        self._closed = True
        self._x, self._y, self._dx, self._dy = x, y, dx, dy
        self._width, self._lih, self._shape = width, length_includes_head, shape
        self._head_width, self._head_length = head_width, head_length
        self._overhang, self._hsaz = overhang, head_starts_at_zero
        self._make()

    def _make(self):
        width = self._width
        hw = 3 * width if self._head_width is None else self._head_width
        hl = 1.5 * hw if self._head_length is None else self._head_length
        if self._shape not in ("full", "left", "right"):
            raise ValueError("Got unknown shape: %r" % (self._shape,))
        d = _hypot(self._dx, self._dy)
        length = d if self._lih else d + hl
        # (along the arrow, from its end (x + dx, y + dy): the tip, the head's back, its sweep, the tail)
        xs = []
        for r in (0.0, -hl, -(1 - self._overhang) * hl, -length):
            e = r if self._lih else hl + r
            if self._hsaz:
                e = e + hl / 2
            xs.append(e)
        tip, back, sweep, tail = xs
        half = [(tip, 0.0), (back, -hw / 2), (sweep, -width / 2), (tail, -width / 2)]
        if self._shape == "full":
            pts = half + [(tail, width / 2), (sweep, width / 2), (back, hw / 2), (tip, 0.0)]
        else:
            pts = (half if self._shape == "left" else [(u, -v) for u, v in half]) + [(tail, 0.0)]
        c, s = (self._dx / d, self._dy / d) if d else (0.0, 1.0)
        ex, ey = self._x + self._dx, self._y + self._dy
        # (rotated as numpy's matrix product sums: from +0, each term fused)
        v = [(_fma(b, -s, a * c + 0.0) + ex, _fma(b, c, a * s + 0.0) + ey) for a, b in pts]
        if v[-1][0] != v[0][0] or v[-1][1] != v[0][1]:
            v.append(v[0])  # (closed, as a Polygon: a NaN never equal to itself)
        self._xy = v
        from matplotlib.path import Path
        self._path = Path(v, [1] + [2] * (len(v) - 2) + [79])

    def get_verts(self):
        # (from the path's array, as it is now: get_xy()'s, edited in place, too, as matplotlib's)
        return [(float(x), float(y)) for x, y in self._path.vertices.tolist()]

    def get_xy(self):
        return self._path.vertices  # (the path's own array, as matplotlib's)

    def _live(self):
        # (add_patch's: the shape drawn read again from the vertices each time it is drawn, so an edit of get_xy()'s
        # array in place is drawn, as matplotlib draws the path it holds; its data limits stay the arrow's when it
        # was added, as matplotlib's dataLim)
        if self.__dict__.get("_transform") is None:
            # (the Axes' transData set as the artist's transform when first added, kept once the arrow leaves it, as
            # matplotlib's _set_artist_props)
            self._transform = self.axes.transData
        pr = self._drawn()
        b = pr.bbox()
        pr.bbox = lambda: b
        draw = pr.svg

        def svg(P):
            # (a CLOSEPOLY's own vertex not drawn: the shape closed back to its subpath's start, as matplotlib's
            # path drawing)
            vs, start = [], None
            codes = self._path.codes
            for i, (x, y) in enumerate(self._path.vertices.tolist()):
                code = 2 if codes is None else int(codes[i])
                if code == 79:
                    if start is not None:
                        vs.append(start)
                    continue
                if code == 1 or start is None:
                    start = (float(x), float(y))
                vs.append((float(x), float(y)))
            from _graphics import Polygon as _P
            q = _P([v[0] for v in vs], [v[1] for v in vs])
            for k in ("xs", "ys", "_xdata", "_ydata"):
                setattr(pr, k, getattr(q, k))
            return draw(P)
        pr.svg = svg

    def get_path(self):
        return self._path

    def get_transform(self):
        # (matplotlib's: the patch's own transform (a Polygon's, the identity) then the artist's: the transData of the
        # Axes it was added to, kept after it is detached; never added, one IdentityTransform, the same each time)
        t = self.__dict__.get("_transform")
        if t is not None:
            return t
        if self.axes is not None:
            return self.axes.transData
        t = self.__dict__.get("_identity")
        if t is None:
            from matplotlib.transforms import IdentityTransform
            t = self._identity = IdentityTransform()
        return t

    def set_data(self, *, x=None, y=None, dx=None, dy=None, width=None, head_width=None, head_length=None):
        """Change x, y, dx, dy, width, head_width or head_length (None: kept)."""
        # (checked before any is set: a refused call leaves the arrow as it was)
        _plain(x, y, dx, dy, width, head_width, head_length)
        for k, v in (("_x", x), ("_y", y), ("_dx", dx), ("_dy", dy), ("_width", width),
                     ("_head_width", head_width), ("_head_length", head_length)):
            if v is not None:
                setattr(self, k, v)
        self._make()
        pr = self._drawn()
        if pr is not None:
            from matplotlib.pyplot import _patch_prim
            q = _patch_prim(self, self._face_default)
            for k in ("xs", "ys", "_xdata", "_ydata"):
                setattr(pr, k, getattr(q, k))

    def __str__(self):
        return "FancyArrow()"


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass


class Wedge:
    """matplotlib.patches.Wedge: what Axes.pie draws, each with its center, r, theta1 and theta2 (degrees) and its
    label. Axes.pie makes them; made directly, not supported by Sagebrush's matplotlib yet."""

    def __init__(self, center, r, theta1, theta2, *, width=None, **kwargs):
        raise NotImplementedError("matplotlib.patches.Wedge(...) is not implemented in Sagebrush yet (Axes.pie makes "
                                  "its wedges)")
