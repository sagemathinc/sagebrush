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


def _check_ls(ls):
    # (matplotlib's check of a linestyle: a name, or (offset, (on, off, ...)))
    if isinstance(ls, str) and ls not in ("-", "--", "-.", ":", "None", " ", "", "none", "solid", "dashed", "dashdot", "dotted"):
        raise ValueError("%r is not a valid value for ls; supported values are '-', '--', '-.', ':', 'None', "
                         "' ', '', 'solid', 'dashed', 'dashdot', 'dotted'" % (ls,))
    if not isinstance(ls, (str, tuple)) and ls is not None:
        raise ValueError("Unrecognized linestyle: %r" % (ls,))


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
                 linewidth=None, lw=None, label=None, linestyle=None, ls=None, zorder=None, hatch=None, visible=True, **kw):
        face = facecolor if facecolor is not None else fc
        edge = edgecolor if edgecolor is not None else ec
        # (color sets both, over a facecolor or edgecolor given, with matplotlib's warning; their short names fc and ec
        # are set after it, and win)
        if color is not None:
            if facecolor is not None or edgecolor is not None:
                import warnings
                warnings.warn("Setting the 'color' property will override the edgecolor or facecolor properties.",
                              UserWarning, stacklevel=3)
            face = color if fc is None else fc
            edge = color if ec is None else ec
        # (each color checked when given, as matplotlib's set_facecolor/set_edgecolor: an invalid one its ValueError)
        # (before the alpha is set, as matplotlib's __init__ sets the colors first: an RGBA past 1 refused even with one)
        _check_color(face)
        _check_color(edge)
        _check_alpha(alpha)
        self._face, self._edge, self._fill = _frozen(face), _frozen(edge), bool(fill)
        self._alpha, self._label = alpha, label
        # (no width given: rcParams["patch.linewidth"] as it is set now, as matplotlib's)
        self._lw = _default_lw() if linewidth is None and lw is None else linewidth if linewidth is not None else lw
        self._zorder, self._visible, self._clip_on = zorder, bool(visible), True
        self._face_default = None
        self._rc_face()
        self.axes = None
        # (rcParams' patch defaults as the patch is made, matplotlib's: a plain Patch's legend swatch takes them)
        from matplotlib import rcParams as _rc
        self._rc_made = (_rc["patch.facecolor"], _rc["patch.edgecolor"], _rc["patch.force_edgecolor"],
                         _rc["patch.linewidth"])
        self._edge_rc_now()
        self._lw_rc_now()
        # (the outline's linestyle: 'none' no outline, '--' dashed, as matplotlib's)
        self._take_linestyle(linestyle if linestyle is not None else ls)
        if kw:
            self._set_props(kw)

    def _take_linestyle(self, ls):
        # (its dashes rcParams' for a named style, read now, as matplotlib's set_linestyle: {"offset, dashes"} unscaled)
        self._ls, self._dash0 = ls, _dash_pattern("solid" if ls is None else ls)
        self._scale_dash()

    def _scale_dash(self):
        # (the dashes in points, times the width unless rcParams' lines.scale_dashes is off as the width or the style
        # is set, as matplotlib's)
        from matplotlib import rcParams
        off, seq = self._dash0
        k = 1.0 if seq is None or not rcParams["lines.scale_dashes"] else abs(self.get_linewidth())
        self._dash = (off * k, None if seq is None else [v * k for v in seq])

    def _dash_svg(self):
        """(dasharray, offset) in pixels at 100 an inch: (None, 0) for a solid outline"""
        return _dash_px(self._dash)

    def get_linestyle(self):
        """The outline's linestyle as given, 'solid' when none was, 'None' for no outline, as matplotlib's."""
        return "solid" if self._ls is None else "None" if isinstance(self._ls, str) and self._ls in (" ", "", "none") else self._ls

    def set_linestyle(self, ls):
        self._take_linestyle(ls)
        self._restyle()

    set_ls = set_linestyle

    def _set_props(self, props, name=None, unknown="%s.set() got an unexpected keyword argument %r", what=None):
        """the patch given properties, as matplotlib's Artist.set: by their names or aliases, an unknown one its
        AttributeError; one matplotlib draws and Sagebrush doesn't warns"""
        from matplotlib.pyplot import _not_drawn
        name = name or type(self).__name__
        for k, v in props.items():
            n = _PATCH_ALIASES.get(k, k)
            if n != k and n in props:
                pair = [q for q in props if q in (n, k)]
                raise TypeError("Got both %r and %r, which are aliases of one another" % tuple(pair))
            f = getattr(self, "set_" + n, None)
            if f is not None:
                f(v)
            elif n in _PATCH_LATER:
                if v is not None:
                    _not_drawn(what or "%s(...)" % name, k)
            elif n not in _PATCH_INERT:
                raise AttributeError(unknown % (name, k))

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
            e = _frozen_color(e)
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

    # (a label set to None is None, one never given '', as matplotlib's)
    _label_none = False

    def get_label(self):
        return "" if self._label is None and not self._label_none else self._label

    def get_alpha(self):
        return self._alpha

    _visible = True

    def get_visible(self):
        return self._visible

    def set_visible(self, b):
        self._visible = bool(b)
        self._shown()

    def get_zorder(self):
        return 1 if self._zorder is None else self._zorder

    def set_zorder(self, z):
        self._zorder = 1 if z is None else z  # (None: matplotlib's patches', 1, given: drawn by it among the others)
        self._shown()

    def get_clip_on(self):
        return self._clip_on

    def set_clip_on(self, b):
        self._clip_on = bool(b)
        self._shown()

    def _show_options(self):
        # (whether the shape drawn is shown, clipped to the Axes, and where it is stacked)
        return {"hidden": not self._visible, "clip": self._clip_on, "free": not self._clip_on, "zorder": None if self._zorder is None else float(self._zorder)}

    def _shown(self):
        pr = self._drawn()
        if pr is not None:
            pr.options.update(self._show_options())

    def set_label(self, s):
        self._label, self._label_none = None if s is None else str(s), s is None
        # (the shape drawn takes it too, for a legend made after, as matplotlib's)
        if getattr(self, "_prim", None) is not None:
            o = self._prim.options
            # (None: no label, '' in a legend of explicit handles, as matplotlib's)
            o["label_given"] = "" if s is None else str(s)
            o["label"] = None if s is None or str(s).startswith("_") else str(s)

    def _drawn(self):
        # (the shape add_patch drew, whose options the setters change too: the patch as drawn, as matplotlib's)
        return getattr(self, "_prim", None)

    def set_transform(self, t):
        """What the patch's coordinates are: its Axes' transData, transAxes, get_xaxis_transform()..., as matplotlib's;
        one not the data's keeps the patch out of the data limits when it is added, and one set later leaves them."""
        if getattr(self, "_bar", None) is not None:
            raise NotImplementedError("Rectangle.set_transform: not of a bar, in Sagebrush's matplotlib")
        pr = getattr(self, "_prim", None)
        if pr is not None and self.axes is not None:
            self.axes._moved([pr], t)
        self._given_transform = {"transform": t}

    def _restyle(self):
        # (the shape drawn restyled from the patch as it is now, as add_patch styles it: a face or edge reset to None
        # matplotlib's default again)
        pr = self._drawn()
        if pr is None:
            return
        from matplotlib.pyplot import _patch_prim
        o = _patch_prim(self, getattr(self, "_face_default", "#1f77b4")).options
        for k in ("color", "fill", "alpha", "edgecolor", "thickness", "linewidth", "linestyle", "dash", "dash_offset", "face_given", "edge_given",
                  "edge_alpha", "lw_rc", "patch_dash"):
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
        self._scale_dash()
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
        # (its numbers as given, read back so, as matplotlib's; one that isn't a number refused)
        self._x, self._y = xy
        self._width, self._height, self.angle = width, height, _f(angle)
        for v in (self._x, self._y, width, height):
            _f(v)
        self.rotation_point = rotation_point

    @property
    def rotation_point(self):
        """The point the angle turns about: 'xy' (the corner), 'center' or a point (x, y)."""
        return self._rotation_point

    @rotation_point.setter
    def rotation_point(self, value):
        from numbers import Real
        if not (isinstance(value, str) and value in ("xy", "center")
                or isinstance(value, tuple) and len(value) == 2 and all(isinstance(v, Real) for v in value)):
            raise ValueError("`rotation_point` must be one of {'xy', 'center', (number, number)}.")
        self._rotation_point = value

    def get_verts(self):
        x, y, w, h = float(self._x), float(self._y), float(self._width), float(self._height)
        c, s = math.cos(math.radians(self.angle)), math.sin(math.radians(self.angle))
        p = self._rotation_point
        px, py = (0, 0) if p == "xy" else (w / 2, h / 2) if p == "center" else (p[0] - x, p[1] - y)
        return [(x + px + c * (dx - px) - s * (dy - py), y + py + s * (dx - px) + c * (dy - py))
                for dx, dy in ((0, 0), (w, 0), (w, h), (0, h))]

    # (a bar of Axes.bar, barh or hist: the drawn bars it is one of and its place among them, so that a setter changes the
    # drawing; and which of its numbers still are the ones the call made, NumPy scalars when read, as matplotlib's)
    _bar, _np = None, ()
    _gone = False

    def _read(self, k):
        v = self.__dict__[k]
        if k in self._np:
            import numpy as np
            try:
                return np.int64(v) if isinstance(v, int) else np.float64(v)
            except OverflowError:
                return v
        return v

    def _place(self, **new):
        for v in new.values():
            _f(v)  # (one that isn't a number refused before anything changes)
        self._np = tuple(k for k in self._np if k not in new)
        self.__dict__.update(new)
        if self._bar is not None:
            from matplotlib._bars import _bar_moved
            _bar_moved(self)

    def _restyle(self):
        if self._bar is not None:
            from matplotlib._bars import _bar_restyled
            return _bar_restyled(self)
        super()._restyle()

    def __copy__(self):
        # (a copy is on no Axes yet: changing it leaves the drawing, as matplotlib's)
        new = type(self).__new__(type(self))
        new.__dict__.update(self.__dict__)
        new._bar = new._prim = None
        return new

    def remove(self):
        """Take the rectangle off its Axes; the limits stay, as matplotlib's."""
        if self._bar is not None:
            from matplotlib._bars import _bar_removed
            _bar_removed(self)
        elif getattr(self, "_prim", None) is not None:
            self._prim.options.update(hidden=True, legend_role="none")
            self._prim.__dict__.pop("_patch", None)
            self._prim = None
        else:
            # (matplotlib's errors: one never on an Axes, one taken off already)
            raise ValueError("list.remove(x): x not in list") if self._gone else NotImplementedError("cannot remove artist")
        self.axes, self._gone = None, True

    def _shown(self):
        if self._bar is not None:
            self._restyle()
        else:
            super()._shown()

    def get_x(self):
        return self._read("_x")

    def get_y(self):
        return self._read("_y")

    def get_xy(self):
        return (self._read("_x"), self._read("_y"))

    def get_width(self):
        return self._read("_width")

    def get_height(self):
        return self._read("_height")

    def get_bbox(self):
        """The box from (x, y) to (x + width, y + height), not turned (matplotlib.transforms.Bbox)."""
        from matplotlib.transforms import Bbox
        x, y = self.get_xy()
        return Bbox.from_extents(x, y, x + self.get_width(), y + self.get_height())

    def get_angle(self):
        return self.angle

    def get_corners(self):
        """The four corners, from (x, y) counterclockwise, as an array."""
        import numpy as np
        return np.array(self.get_verts(), dtype=float)

    def get_center(self):
        import numpy as np
        (x0, y0), _, (x1, y1), _ = self.get_verts()
        return np.array([x0 + (x1 - x0) / 2, y0 + (y1 - y0) / 2])

    def set_x(self, x):
        self._place(_x=x)

    def set_y(self, y):
        self._place(_y=y)

    def set_xy(self, xy):
        x, y = xy
        self._place(_x=x, _y=y)

    xy = property(get_xy, set_xy)

    def set_width(self, w):
        self._place(_width=w)

    def set_height(self, h):
        self._place(_height=h)

    def set_bounds(self, *args):
        """set_bounds(left, bottom, width, height), or one tuple of them."""
        x, y, w, h = args[0] if len(args) == 1 else args
        self._place(_x=x, _y=y, _width=w, _height=h)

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
        self._closed = bool(closed)
        self.set_xy(xy)

    def get_verts(self):
        return list(self._given_xy)  # (as given, a last vertex that repeats the first too)

    def get_xy(self):
        import numpy as np
        return np.array(self._xy + self._xy[:1] if self._closed and self._xy else self._xy)

    def set_xy(self, xy):
        # (a last vertex that repeats the first is left out: get_xy gives a closed one's back, as matplotlib's)
        pts = [(_f(p[0]), _f(p[1])) for p in (xy.tolist() if hasattr(xy, "tolist") else xy)]
        self._given_xy = pts
        self._xy = pts[:-1] if len(pts) > (1 if self._closed else 2) and pts[0] == pts[-1] else pts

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

    def set_transform(self, t):
        super().set_transform(t)
        from matplotlib.transforms import IdentityTransform
        self._transform = IdentityTransform() if t is None else t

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

def rcParams_get(k, default):
    from matplotlib import rcParams
    return rcParams.get(k, default)


_LS_NAMES = {"-": "solid", "--": "dashed", "-.": "dashdot", ":": "dotted", "solid": "solid", "dashed": "dashed",
             "dashdot": "dashdot", "dotted": "dotted", "None": "solid", "none": "solid", " ": "solid", "": "solid"}


def _dash_pattern(ls):
    """(offset, dashes) of a linestyle in widths of its line, (0, None) for a solid one: a name's from rcParams.  Ported
    from Matplotlib 3.11.1 (lines._get_dash_pattern), Matplotlib License (PSF-based)."""
    from matplotlib import rcParams
    off, seq = 0, None
    if isinstance(ls, str):
        if ls not in _LS_NAMES:
            raise ValueError("Unrecognized linestyle: %r" % (ls,))
        if _LS_NAMES[ls] != "solid":
            seq = rcParams["lines.%s_pattern" % _LS_NAMES[ls]]
    elif isinstance(ls, tuple):
        off, seq = ls
        if off is None:
            raise ValueError("Unrecognized linestyle: %r" % (ls,))
    else:
        raise ValueError("Unrecognized linestyle: %r" % (ls,))
    if seq is None:
        return off, None
    seq = list(seq)
    whole = sum(seq)
    return (off % whole if whole else off), [float(v) for v in seq]


def _dash_px(dash):
    """(dasharray, offset) of an SVG outline, in pixels at 100 an inch, from (offset, dashes) in points"""
    off, seq = dash
    if not seq or any(v < 0 for v in seq) or not sum(seq):
        return None, 0
    px = lambda v: ("%.2f" % (v * 100 / 72)).rstrip("0").rstrip(".")
    return ",".join(map(px, seq)), float(off) * 100 / 72


_PATCH_ALIASES = {"ec": "edgecolor", "fc": "facecolor", "lw": "linewidth", "ls": "linestyle", "aa": "antialiased"}
_PATCH_LATER = frozenset("hatch hatch_linewidth hatchcolor path_effects sketch_params clip_path clip_box agg_filter gapcolor".split())
_PATCH_INERT = frozenset("animated antialiased capstyle figure gid in_layout joinstyle mouseover picker rasterized snap url".split())


def _frozen_color(c):
    """A color sequence as matplotlib keeps it once set: copied whole, so a list it was made from (a (color, alpha)
    pair's color too) changing after doesn't change it; a one-row array (rcParams' [[r, g, b]]) as its row."""
    if hasattr(c, "tolist"):
        c = c.tolist()
    c = tuple(_frozen_color(x) if isinstance(x, (list, tuple)) or hasattr(x, "tolist") and not isinstance(x, str)
              and getattr(x, "ndim", 0) else x for x in c)
    if len(c) == 1 and isinstance(c[0], tuple) and len(c[0]) in (3, 4):
        c = c[0]
    # (a (color, alpha) pair's 'C<n>' read now, from the color cycle in force as the patch is made, as matplotlib
    # resolves it then; its alpha kept apart)
    import re
    if len(c) == 2 and isinstance(c[0], str) and re.fullmatch(r"C[0-9]+", c[0]):
        from matplotlib.colors import to_rgba
        c = (to_rgba(c[0]), c[1])
    return c


def _plain_color(c):
    """A patch's stored color as annotate's arrowprops take it: a string, or an RGB(A) tuple of floats; None as is."""
    if c is None or isinstance(c, str):
        return c
    if hasattr(c, "tolist"):
        c = c.tolist()
    return tuple(float(v) for v in c)


class _Style:
    """A style by name, as matplotlib's ArrowStyle(...) and ConnectionStyle(...) make it from a string
    'name,key=value,...' (the name in any case): kept as that string, which an arrow reads
    (matplotlib._annotations); its parameters as attributes, matplotlib's defaults for the rest."""

    _what, _name, _defaults = "style", None, {}

    def __init__(self, stylename=None, **kw):
        from matplotlib._annotations import _style, _STYLES
        if stylename is None:
            stylename = self._name
        if not isinstance(stylename, str):
            raise TypeError("%s: a style name (a str) is expected" % type(self).__name__)
        name, *rest = [p.strip() for p in stylename.replace(" ", "").split(",")]
        spec = ",".join([name.lower()] + rest) + "".join(",%s=%s" % (k, float(v)) for k, v in kw.items())
        names = _STYLES[self._what][0].split()
        if name.lower() not in names:
            raise ValueError("Unknown style: %r" % stylename)
        params = _style(spec, self._what, tuple(names))[1]  # (its parameters checked as matplotlib's)
        self._base, self._given = name.lower(), tuple(params)
        for k, v in dict(self._defaults, **params).items():
            setattr(self, k, v)

    @property
    def _spec(self):
        """The style as the string an arrow reads, its parameters as they are now: one set after it was made
        (cs.rad = 0.3) is drawn, as matplotlib's style objects are called with their attributes when drawn."""
        from matplotlib._annotations import _STYLES
        keys = list(self._given)
        for k in _STYLES[self._what][1].get(self._base, (None, ()))[1]:
            if k not in keys and k in self.__dict__ and self.__dict__[k] != self._defaults.get(k):
                keys.append(k)
        return self._base + "".join(",%s=%s" % (k, float(getattr(self, k))) for k in keys)

    def __repr__(self):
        return "<%s %r>" % (type(self).__name__, self._spec)


class ConnectionStyle(_Style):
    """matplotlib.patches.ConnectionStyle: ConnectionStyle('arc3'), ConnectionStyle('arc3,rad=0.2') (an instance of
    ConnectionStyle.Arc3), or ConnectionStyle.Arc3(rad=0.2); an arrow takes it as its connectionstyle. An Arc3 called
    with two points in display coordinates is its path there, shrunk by shrinkA and shrinkB, as matplotlib's (its
    control point rad times the distance off the middle); the other styles are not drawn here."""

    _what, _name = "connectionstyle", None

    def __new__(cls, stylename=None, **kw):
        if cls is ConnectionStyle:
            name = stylename.replace(" ", "").split(",")[0].lower() if isinstance(stylename, str) else None
            sub = _CONNECTIONS.get(name)
            if sub is None:
                if not isinstance(stylename, str):
                    raise TypeError("ConnectionStyle: a style name (a str) is expected")
                raise ValueError("Unknown style: %r" % stylename)
            return object.__new__(sub)
        return object.__new__(cls)

    def __init__(self, stylename=None, **kw):
        super().__init__(stylename, **kw)

    def __call__(self, posA, posB, shrinkA=2.0, shrinkB=2.0, patchA=None, patchB=None):
        raise NotImplementedError("ConnectionStyle.%s is not drawn by Sagebrush's matplotlib" % type(self).__name__)


class _Arc3(ConnectionStyle):
    _name = "arc3"
    rad = 0.0

    def __call__(self, posA, posB, shrinkA=2.0, shrinkB=2.0, patchA=None, patchB=None):
        from matplotlib._annotations import _clip
        from matplotlib.path import Path
        if patchA is not None or patchB is not None:
            raise NotImplementedError("ConnectionStyle.Arc3 with patchA or patchB is not supported by Sagebrush's matplotlib")
        (x1, y1), (x2, y2) = (float(posA[0]), float(posA[1])), (float(posB[0]), float(posB[1]))
        f = float(self.rad)
        bez = [(x1, y1), ((x1 + x2) / 2 + f * (y2 - y1), (y1 + y2) / 2 - f * (x2 - x1)), (x2, y2)]
        if shrinkA:
            c, r = bez[0], float(shrinkA)
            bez = _clip(bez, lambda x, y: (x - c[0]) * (x - c[0]) + (y - c[1]) * (y - c[1]) < r * r, True)
        if shrinkB:
            c, r = bez[2], float(shrinkB)
            bez = _clip(bez, lambda x, y: (x - c[0]) * (x - c[0]) + (y - c[1]) * (y - c[1]) < r * r, False)
        return Path(bez, [Path.MOVETO, Path.CURVE3, Path.CURVE3])


_Arc3.__name__ = _Arc3.__qualname__ = "Arc3"
_CONNECTIONS = {"arc3": _Arc3}
ConnectionStyle.Arc3 = _Arc3
for _n, _c in (("angle3", "Angle3"), ("angle", "Angle"), ("arc", "Arc"), ("bar", "Bar")):
    _CONNECTIONS[_n] = type(_c, (ConnectionStyle,), {"_name": _n, "__qualname__": "ConnectionStyle." + _c})
    setattr(ConnectionStyle, _c, _CONNECTIONS[_n])
_Arc3.__qualname__ = "ConnectionStyle.Arc3"


class ArrowStyle(_Style):
    """matplotlib.patches.ArrowStyle: ArrowStyle('-|>'), ArrowStyle('->', head_length=0.4) (an instance of the
    style's class, ArrowStyle.CurveB here), its parameters as attributes; an arrow takes it as its arrowstyle."""

    _what = "arrowstyle"

    def __new__(cls, stylename=None, **kw):
        if cls is ArrowStyle:
            name = stylename.replace(" ", "").split(",")[0].lower() if isinstance(stylename, str) else None
            sub = _ARROWS.get(name)
            if sub is None:
                if not isinstance(stylename, str):
                    raise TypeError("ArrowStyle: a style name (a str) is expected")
                raise ValueError("Unknown style: %r" % stylename)
            return object.__new__(sub)
        return object.__new__(cls)


_CURVE = {"head_length": 0.4, "head_width": 0.2}
_ARROWS = {}
for _n, _c, _d in (("-", "Curve", _CURVE), ("<-", "CurveA", _CURVE), ("->", "CurveB", _CURVE), ("<->", "CurveAB", _CURVE),
                   ("<|-", "CurveFilledA", _CURVE), ("-|>", "CurveFilledB", _CURVE), ("<|-|>", "CurveFilledAB", _CURVE),
                   ("]-", "BracketA", {}), ("-[", "BracketB", {}), ("]-[", "BracketAB", {}), ("|-|", "BarAB", {}),
                   ("]->", "BracketCurve", {}), ("<-[", "CurveBracket", {}),
                   ("simple", "Simple", {"head_length": 0.5, "head_width": 0.5, "tail_width": 0.2}),
                   ("fancy", "Fancy", {"head_length": 0.4, "head_width": 0.4, "tail_width": 0.4}),
                   ("wedge", "Wedge", {"tail_width": 0.3, "shrink_factor": 0.5})):
    _ARROWS[_n] = type(_c, (ArrowStyle,), {"_name": _n, "_defaults": _d, "__qualname__": "ArrowStyle." + _c})
    setattr(ArrowStyle, _c, _ARROWS[_n])



# (Patch properties a FancyArrowPatch takes that change nothing drawn here)
_FAP_INERT = {"agg_filter", "animated", "antialiased", "aa", "capstyle", "joinstyle", "gid", "in_layout", "mouseover",
              "path_effects", "picker", "rasterized", "sketch_params", "snap", "url"}
_FAP_KW = {"color", "facecolor", "fc", "edgecolor", "ec", "fill", "alpha", "linewidth", "lw", "label", "hatch", "transform"}


class FancyArrowPatch(Patch):
    """An arrow from posA to posB, in data coordinates, as matplotlib's FancyArrowPatch draws it once added to an
    Axes (add_patch): its arc3 connection shrunk by shrinkA and shrinkB points at its ends, its arrowstyle's heads
    mutation_scale points across (matplotlib._annotations, annotate's arrows); its styles, colors, width, linestyle,
    visibility and clipping as matplotlib's, changes after it is added drawn. zorder 1 unless given."""

    _edge_default = True  # (no edge given: rcParams' patch.edgecolor, black by default, filled or not, as matplotlib's)

    def __init__(self, posA=None, posB=None, *, path=None, arrowstyle="simple", connectionstyle="arc3", patchA=None,
                 patchB=None, shrinkA=2.0, shrinkB=2.0, mutation_scale=1.0, mutation_aspect=1.0, zorder=None, **kw):
        if path is not None or posA is None or posB is None:
            raise NotImplementedError("FancyArrowPatch(path=...): Sagebrush's matplotlib draws an arrow from posA to posB")
        if patchA is not None or patchB is not None or mutation_aspect != 1:
            raise NotImplementedError("FancyArrowPatch: patchA, patchB and mutation_aspect are not supported by Sagebrush's matplotlib")
        # (its styles made now, as matplotlib's: an unknown one its ValueError)
        self._arrowstyle = arrowstyle if isinstance(arrowstyle, ArrowStyle) else ArrowStyle(arrowstyle)
        self._cs = connectionstyle if isinstance(connectionstyle, ConnectionStyle) or callable(connectionstyle) and \
            not isinstance(connectionstyle, str) else ConnectionStyle(connectionstyle)
        ls = kw.pop("linestyle", kw.pop("ls", None))
        _dash_pattern("solid" if ls is None else ls)
        visible, clip_on = kw.pop("visible", True), kw.pop("clip_on", True)
        for k in list(kw):
            if k in _FAP_INERT:
                kw.pop(k)
            elif k not in _FAP_KW:
                raise AttributeError("FancyArrowPatch.set() got an unexpected keyword argument %r" % k)
        # (color sets both, over a facecolor or edgecolor given, with matplotlib's warning)
        if kw.get("color") is not None and any(kw.get(k) is not None for k in ("facecolor", "fc", "edgecolor", "ec")):
            import warnings
            warnings.warn("Setting the 'color' property will override the edgecolor or facecolor properties.", UserWarning, stacklevel=2)
            for k in ("facecolor", "fc", "edgecolor", "ec"):
                kw.pop(k, None)
        color = kw.pop("color", None)
        super().__init__(**kw)
        if color is not None:
            self._face = self._edge = _rgba_now(color)
        if self._face is None:
            self._face = rcParams_get("patch.facecolor", "C0")  # (rcParams', 'C0' read now from the cycle)
        self._face, self._edge = _rgba_now(self._face), _rgba_now(self._edge)
        self._posA, self._posB = (float(posA[0]), float(posA[1])), (float(posB[0]), float(posB[1]))
        self._shrink = (float(shrinkA), float(shrinkB))
        # (as matplotlib's: its ends, its patches (none here), its shrinks, and the points-to-pixels factor, 1 until
        # it is drawn (the figure's dpi / 72 then, Figure._predraw))
        self._posA_posB = [self._posA, self._posB]
        self.patchA = self.patchB = None
        self.shrinkA, self.shrinkB = shrinkA, shrinkB
        self._dpi_cor = 1.0
        self._ms = mutation_scale
        self._take_linestyle(ls)
        self._zorder = 1 if zorder is None else zorder
        self._visible, self._clip_on = bool(visible), bool(clip_on)
        self._prim = None

    def get_zorder(self):
        return self._zorder

    def set_zorder(self, z):
        self._zorder = 1 if z is None else z  # (None: the patches' class default, 1)
        if self._prim is not None:
            self._prim.options["zorder"] = self._zorder

    def get_visible(self):
        return self._visible

    def set_visible(self, b):
        self._visible = bool(b)
        self._restyle()

    def get_clip_on(self):
        return self._clip_on

    def set_clip_on(self, b):
        self._clip_on = bool(b)
        self._restyle()

    def set_color(self, c):
        self._face = self._edge = _rgba_now(c)
        self._edge_rc_now()  # (set_color(None): the default edge as rcParams has it now, as matplotlib's)
        self._restyle()

    def get_mutation_scale(self):
        return self._ms

    def get_arrowstyle(self):
        return self._arrowstyle

    def get_connectionstyle(self):
        return self._cs

    def _convert_xy_units(self, xy):
        return xy

    def set_positions(self, posA, posB):
        if self._prim is not None:
            raise NotImplementedError("FancyArrowPatch.set_positions after it is added: not supported by Sagebrush's matplotlib")
        if posA is not None:
            self._posA = (float(posA[0]), float(posA[1]))
        if posB is not None:
            self._posB = (float(posB[0]), float(posB[1]))
        self._posA_posB = [self._posA, self._posB]

    def _arrowprops(self):
        props = {"arrowstyle": self._arrowstyle._spec, "connectionstyle": self._cs._spec, "shrinkA": self._shrink[0],
                 "shrinkB": self._shrink[1], "mutation_scale": float(self._ms)}
        face = _plain_color(self._face)
        if self._edge is not None:
            edge = _plain_color(self._edge)
        elif self._lw == 0:
            edge = "none"  # (no stroke drawn: the default is never read, as matplotlib draws none)
        else:
            # (no edge given: what get_edgecolor reads, rcParams' patch.edgecolor as it was when the edge, fill or
            # alpha was last set, the patch's alpha over it; a transparent one ('none') drawn as none, #17541)
            rgba = self.get_edgecolor()
            edge = "none" if rgba[3] == 0 else _plain_color(rgba)
        if face is not None:
            props["facecolor"] = face
        if edge is not None:
            props["edgecolor"] = edge
        if self._lw is not None:
            props["linewidth"] = self._lw
        if self._ls is not None:
            props["linestyle"] = self._ls if isinstance(self._ls, str) else "-"
            # (its dashes in points times its width, as matplotlib's patches scale them: rcParams' patterns for the
            # named styles, or the (offset, (on, off, ...)) given)
            props["_dash"] = self._dash_svg()[0]
        if self._alpha is not None:
            props["alpha"] = self._alpha
        if not self._fill:
            props["fill"] = False
        props["_quiet0"] = True
        return props

    def _text(self):
        from matplotlib._annotations import annotation
        return annotation("", self._posB, self._posA, "data", "data", self._arrowprops(), False, {}, 10.0)

    def _restyle(self):
        # (the arrow drawn as it is now: its colors, width, style, visibility and clipping)
        if getattr(self, "_prim", None) is None:
            return
        t = self._text()
        o = self._prim.options
        o["arrow"] = t.options.get("arrow")
        o["hidden"] = not self._visible
        o["clip"] = self._clip_on
        self._legend_options(o)

    def _legend_options(self, o):
        # (a label not starting with '_' a legend entry, its swatch the patch's face, edge and width, as matplotlib's
        # legend draws a patch)
        from _graphics import to_color
        lab = self.get_label()
        for k in ("patch_label", "color", "legend_edge", "thickness"):
            o.pop(k, None)
        if lab and not str(lab).startswith("_"):
            o["patch_label"] = str(lab)
            face, edge = self.get_facecolor(), self.get_edgecolor()
            o["color"] = to_color(face)
            o["legend_edge"] = to_color(edge) if edge[3] > 0 else None
            o["thickness"] = self.get_linewidth() * 100 / 72

    def set_label(self, s):
        self._label = s
        if getattr(self, "_prim", None) is not None:
            self._legend_options(self._prim.options)

    def _added(self, ax):
        """Drawn in ax: an annotation without text from posA to posB (annotate's arrow), at its zorder."""
        if not isinstance(self._cs, ConnectionStyle):
            raise NotImplementedError("FancyArrowPatch: a connectionstyle function (such as networkx's self-loops) is not supported by Sagebrush's matplotlib")
        from matplotlib.pyplot import _claim
        _claim(self, ax)
        if self._prim is not None and self._prim in ax._prims:
            return self  # (added again to the same Axes: drawn once, as matplotlib's)
        if float(self._ms) == 0 and self._arrowstyle._spec.split(",")[0] not in ("-", "simple", "fancy", "wedge"):
            # (a head of no size: matplotlib's NumPy warnings for its 0/0, given as it takes the patch's limits)
            import warnings
            for _ in range(2):
                warnings.warn("invalid value encountered in scalar divide", RuntimeWarning, stacklevel=2)
        t = self._text()
        t.options["zorder"] = self._zorder
        t.options["clip"] = self._clip_on  # (clipped to the Axes unless clip_on=False, as a patch is)
        t.options["hidden"] = not self._visible
        self._legend_options(t.options)
        self._prim = ax._add(t, kw=self.__dict__.get("_given_transform", {}))
        self._prim._patch = self  # (in Axes.patches, as matplotlib's)
        return self

    def __getattr__(self, name):
        if name == "get_path":
            raise NotImplementedError("FancyArrowPatch.get_path is not supported by Sagebrush's matplotlib yet")
        raise AttributeError("'FancyArrowPatch' object has no attribute %r" % name)


def _rgba_now(c):
    """A color as matplotlib's patch keeps it once set: its RGBA (a (color, alpha) pair's too; 'C<n>' read now);
    None stays None."""
    if c is None:
        return None
    from matplotlib.colors import to_rgba
    if hasattr(c, "tolist"):
        c = c.tolist()
    return to_rgba(c)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass


class Wedge(Patch):
    """Wedge(center, r, theta1, theta2, width=None): the sector of the circle of radius r from theta1 to theta2
    (degrees); with a width, the ring's part between r - width and r.  Its arcs as matplotlib 3.11's Path.arc draws
    them."""

    def __init__(self, center, r, theta1, theta2, *, width=None, **kw):
        super().__init__(**kw)
        self.center, self.r, self.width, self.theta1, self.theta2 = center, r, width, theta1, theta2
        self._prim = None

    def _whole(self):
        return abs((self.theta2 - self.theta1) - 360) <= 1e-12

    def _arc(self):
        # (from theta1 to theta2 less its whole turns (a whole number of them, to 1e-12, one turn), a whole turn the
        # full circle; the angles in radians as they are, so a huge angle's arc collapses to a point, as matplotlib's)
        import numpy as np
        from matplotlib.pyplot import _arc_points
        t1, t2 = (0.0, 360.0) if self._whole() else (self.theta1, self.theta2)
        n_turns = (t2 - t1) / 360
        nearest = float(np.rint(n_turns))
        e2 = t1 + 360 if (nearest != 0 and abs(n_turns - nearest) <= 1e-12) else t2 - 360 * math.floor(n_turns)
        r1, r2 = (float(v) for v in np.deg2rad([t1, e2]))
        return _arc_points(r1, r2)

    def get_verts(self):
        (cx, cy), r, arc = self.center, self.r, self._arc()
        outer = [(cx + r * u, cy + r * v) for u, v in arc]
        if self.width is None and self._whole():
            return outer  # (a disc: no radius drawn, as matplotlib's)
        if self.width is None:
            return [(cx, cy)] + outer
        q = r - self.width
        return outer + [(cx + q * u, cy + q * v) for u, v in reversed(arc)]

    def _box(self):
        # (its extent (x0, x1, y0, y1): the corners and, where the arcs pass them, the circles' extreme points)
        vs = self.get_verts()
        lo, hi = (0.0, 360.0) if self._whole() else (self.theta1, self.theta2)
        if math.isfinite(lo) and math.isfinite(hi) and abs(lo) < 1e6 and abs(hi) < 1e6:
            (cx, cy), radii = self.center, (self.r,) if self.width is None else (self.r, self.r - self.width)
            for k in range(math.ceil(lo / 90), min(math.floor(hi / 90), math.ceil(lo / 90) + 3) + 1):
                u, v = ((1, 0), (0, 1), (-1, 0), (0, -1))[k % 4]
                vs += [(cx + q * u, cy + q * v) for q in radii]
        xs, ys = [float(v[0]) for v in vs], [float(v[1]) for v in vs]
        return min(xs), max(xs), min(ys), max(ys)

    def _subpaths(self):
        # (a whole ring's two circles, not joined by a line, as matplotlib's; else one outline)
        return None if self.width is None or not self._whole() else [0, len(self._arc())]

    def _reshape(self):
        if self._prim is not None:
            vs = self.get_verts()
            for k in (0, 1):
                setattr(self._prim, ("_xdata", "_ydata")[k], [float(v[k]) for v in vs])
                setattr(self._prim, ("xs", "ys")[k], [float(v[k]) for v in vs])
            self._prim.options["subpaths"], self._prim.options["data_bbox"] = self._subpaths(), self._box()

    def set_center(self, center):
        self.center = center
        self._reshape()

    def set_radius(self, radius):
        self.r = radius
        self._reshape()

    def set_theta1(self, theta1):
        self.theta1 = theta1
        self._reshape()

    def set_theta2(self, theta2):
        self.theta2 = theta2
        self._reshape()

    def set_width(self, width):
        self.width = width
        self._reshape()

    def __str__(self):
        return "Wedge(center=(%g, %g), r=%g, theta1=%g, theta2=%g, width=%s)" % (
            self.center[0], self.center[1], self.r, self.theta1, self.theta2, self.width)


class Shadow(Patch):
    """Shadow(patch, ox, oy, shade=0.7): the patch moved by (ox, oy) data units times the drawing's dpi / 72, in its
    color darkened by shade, half transparent and just behind it.  Its style is the patch's as it was made, its outline
    the patch's as it is drawn.  Ported from Matplotlib 3.11.1 (patches.Shadow), Matplotlib License (PSF-based)."""

    def __init__(self, patch, ox, oy, *, shade=0.7, **kw):
        super().__init__(facecolor="none")
        self.patch, self._ox, self._oy, self._factor, self._prim = patch, ox, oy, 0.0, None
        for k in ("_lw", "_lw_rc", "_ls", "_dash0", "_fill", "_visible", "_clip_on", "_label"):
            setattr(self, k, getattr(patch, k))
        self._scale_dash()
        if not 0 <= shade <= 1:
            raise ValueError("shade must be between 0 and 1.")
        color = tuple((1 - shade) * float(v) for v in patch.get_facecolor()[:3])
        self._set_props({"facecolor": color, "edgecolor": color, "alpha": 0.5, "zorder": math.nextafter(patch.get_zorder(), -math.inf),
                         **kw}, unknown="'%s' object has no property %r")

    @property
    def _dpi_cor(self):
        # (the drawing's dpi / 72, Figure._predraw: how far the shadow lies from its patch)
        return self._factor

    @_dpi_cor.setter
    def _dpi_cor(self, k):
        self._factor = k
        if self._prim is not None:
            vs = self.get_verts()
            for i in (0, 1):
                setattr(self._prim, ("_xdata", "_ydata")[i], [float(v[i]) for v in vs])
                setattr(self._prim, ("xs", "ys")[i], [float(v[i]) for v in vs])
            self._prim.options["subpaths"] = self._subpaths()

    def get_verts(self):
        dx, dy = self._ox * self._factor, self._oy * self._factor
        return [(x + dx, y + dy) for x, y in self.patch.get_verts()]

    def _box(self):
        # (it counts for the limits as its patch, unmoved, as matplotlib's)
        if hasattr(self.patch, "_box"):
            return self.patch._box()
        vs = self.patch.get_verts()
        return min(v[0] for v in vs), max(v[0] for v in vs), min(v[1] for v in vs), max(v[1] for v in vs)

    def _subpaths(self):
        return self.patch._subpaths() if hasattr(self.patch, "_subpaths") else None

    def __str__(self):
        return "Shadow(%s)" % (self.patch,)
