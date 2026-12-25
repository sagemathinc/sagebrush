"""matplotlib.transforms: Bbox, the box Axes.get_position() returns (in
figure coordinates, the origin at the bottom left)."""


class Bbox:
    """A box from (x0, y0) to (x1, y1), as matplotlib's.

    EXAMPLES::

        sage: from matplotlib.transforms import Bbox
        sage: b = Bbox.from_bounds(0.125, 0.11, 0.775, 0.77); b
        Bbox([[0.125, 0.11], [0.9, 0.88]])
        sage: b.width, b.y1
        (0.775, 0.88)
    """

    def __init__(self, points):
        (x0, y0), (x1, y1) = [[float(v) for v in p] for p in points]
        self._p = [[x0, y0], [x1, y1]]

    @classmethod
    def from_extents(cls, x0, y0, x1, y1):
        return cls([[x0, y0], [x1, y1]])

    @classmethod
    def from_bounds(cls, x0, y0, width, height):
        return cls.from_extents(x0, y0, x0 + width, y0 + height)

    @staticmethod
    def _np(v):
        import numpy as np
        return np.asarray(v, dtype=float) if isinstance(v, list) else np.float64(v)

    x0 = property(lambda self: self._p[0][0])
    y0 = property(lambda self: self._p[0][1])
    x1 = property(lambda self: self._p[1][0])
    y1 = property(lambda self: self._p[1][1])
    xmin = property(lambda self: min(self.x0, self.x1))
    xmax = property(lambda self: max(self.x0, self.x1))
    ymin = property(lambda self: min(self.y0, self.y1))
    ymax = property(lambda self: max(self.y0, self.y1))
    width = property(lambda self: self.x1 - self.x0)
    height = property(lambda self: self.y1 - self.y0)

    @property
    def bounds(self):
        """(x0, y0, width, height), as numpy floats (matplotlib's)."""
        f = self._np
        return (f(self.x0), f(self.y0), f(self.width), f(self.height))

    @property
    def extents(self):
        return self._np([self.x0, self.y0, self.x1, self.y1])

    @property
    def size(self):
        return self._np([self.width, self.height])

    @property
    def p0(self):
        return self._np(self._p[0])

    @property
    def p1(self):
        return self._np(self._p[1])

    def get_points(self):
        return self._np([list(self._p[0]), list(self._p[1])])

    def frozen(self):
        return Bbox(self._p)

    def __repr__(self):
        return "Bbox([[%r, %r], [%r, %r]])" % (self.x0, self.y0, self.x1, self.y1)

    def __str__(self):
        return "Bbox(x0=%r, y0=%r, x1=%r, y1=%r)" % (self.x0, self.y0, self.x1, self.y1)


class IdentityTransform:
    """The transform that changes nothing: transform(values) is the values, as an array."""

    def transform(self, values):
        import numpy as np
        return np.asarray(values)

    def __repr__(self):
        return "IdentityTransform()"


class _Placing:
    """A transform by what it reads x and y as (_place): "data" (the data coordinates of the Axes _ax), "axes" (fractions
    of its box) or "figure" (fractions of the figure _fig)."""

    _ax = _fig = None

    def __init__(self, place, ax=None, fig=None):
        self._place, self._ax, self._fig = place, ax, fig


class _FigureFraction(_Placing):
    """Figure.transFigure: fractions of the figure, from its lower left corner."""


class _Blended(_Placing):
    """x by one transform and y by another: what Axes.get_xaxis_transform, Axes.get_yaxis_transform and
    blended_transform_factory return; _direct: those of x (0) and y (1) that are an Axes' transData itself, not a blend of
    it, which alone count in the data limits, as matplotlib's."""

    def __init__(self, place, ax=None, fig=None, direct=()):
        super().__init__(place, ax, fig)
        self._direct = direct


# (matplotlib's class names; its constructors, which take other arguments, are not here)
_FigureFraction.__name__ = _FigureFraction.__qualname__ = "BboxTransformTo"
_Blended.__name__ = _Blended.__qualname__ = "BlendedGenericTransform"


def _parts(t):
    # (what t reads x and y as (_Placing's names, or "pixels"), and the Axes and the figure it is of; None: a transform
    # with no such name here)
    if t is None or isinstance(t, IdentityTransform):
        return ("pixels", "pixels"), None, None
    if isinstance(t, _Placing):
        return t._place, t._ax, t._fig
    if getattr(t, "_axes_fraction", False):
        return ("axes", "axes"), getattr(t, "_ax", None), None
    if isinstance(t, CompositeGenericTransform) and not t._inverse and t._frozen is None and t._ax is not None:
        return ("data", "data"), t._ax, None
    return None


def blended_transform_factory(x_transform, y_transform):
    """The transform that places x by x_transform and y by y_transform, each an Axes' transData or transAxes, a
    figure's transFigure, one of these blended, or the IdentityTransform (pixels).

    EXAMPLES::

        sage: import matplotlib.pyplot as plt
        sage: from matplotlib.transforms import blended_transform_factory
        sage: fig, ax = plt.subplots()
        sage: t = blended_transform_factory(ax.transData, ax.transAxes)
        sage: line, = ax.plot([3, 4], [0, 1], transform=t)
        sage: [round(float(v), 2) for v in ax.get_xlim()]
        [2.95, 4.05]
    """
    parts = []
    for i, t in enumerate((x_transform, y_transform)):
        p = _parts(t) if t is not None else None
        if p is None:
            raise NotImplementedError("blended_transform_factory: a transform other than transData, transAxes, transFigure "
                                      "and IdentityTransform is not in Sagebrush yet")
        parts.append((p[0][i],) + p[1:])
    (px, ax, fx), (py, ay, fy) = parts
    # (the Axes read for data or for its box; one of two different ones is not placed here)
    ax, ay = ax if px in ("data", "axes") else None, ay if py in ("data", "axes") else None
    fx, fy = fx if px == "figure" else None, fy if py == "figure" else None
    if ax is not None and ay is not None and ax is not ay or fx is not None and fy is not None and fx is not fy:
        raise NotImplementedError("blended_transform_factory: two different Axes (or figures) are not in Sagebrush yet")
    return _Blended((px, py), ax if ax is not None else ay, fx if fx is not None else fy,
                    tuple(i for i, t in enumerate((x_transform, y_transform)) if isinstance(t, CompositeGenericTransform)))


class CompositeGenericTransform:
    """An Axes' transData, data coordinates to the display's (pixels from the figure's lower left corner at the
    figure's dpi), as matplotlib's for linear axes: the Axes' box and its limits as they are now;
    transData - transData is the IdentityTransform."""

    def __init__(self, ax=None, inverse=False, frozen=None):
        # (frozen: the affine (sx, tx, sy, ty), and the values its steps are between, fixed when it was made, an
        # inverted transData's)
        self._ax, self._inverse, self._frozen = ax, inverse, frozen

    def __sub__(self, other):
        if other is self:
            return IdentityTransform()
        raise NotImplementedError("subtracting another transform from transData is not in Sagebrush yet")

    def _affine(self):
        """((sx, tx, sy, ty), warp): display = s * data + t on each axis, but the data's place among the values of warp
        (the axis, the values: a boundary colorbar's scale) on its axis"""
        ax = self._ax
        if ax is None:
            raise NotImplementedError("transData.transform (display coordinates) is not in Sagebrush yet")
        warp = next(((k, ax._opts[a + "warp"]) for k, a in enumerate("xy") if ax._opts.get(a + "warp")), None)
        if any(name != "linear" and (warp is None or warp[0] != k) for k, name in enumerate((ax.get_xscale(), ax.get_yscale()))):
            raise NotImplementedError("transData.transform on a %s axis is not in Sagebrush yet"
                                      % ("log" if "log" in (ax.get_xscale(), ax.get_yscale()) else "nonlinear"))
        fig = ax.figure
        w, h = fig.get_size_inches()
        w, h = w * fig.dpi, h * fig.dpi
        # (not a read of the limits, as matplotlib's: an autoscale pending stays pending)
        ends = [ax._shown("x"), ax._shown("y")]
        if warp is not None:
            from _graphics import _even_steps
            ends[warp[0]] = [_even_steps(warp[1], v) for v in ends[warp[0]]]
        (x0, x1), (y0, y1) = ends
        drawn = ax.__dict__.get("_drawn_box")
        if drawn is not None:
            # (while the figure is drawn: the box Sagebrush drew the Axes in (SVG units, 100 an inch, y down), so a
            # text placed in display coordinates lands where the Axes' data is drawn)
            k = fig.dpi / 100.0
            bx0, by1 = drawn[0] * k, h - drawn[1] * k
            bw, bh = drawn[2] * k, drawn[3] * k
        else:
            b = ax._active_position()
            bx0, bw, bh = b.x0 * w, (b.x1 - b.x0) * w, (b.y1 - b.y0) * h
            by1 = b.y1 * h
        sx, sy = bw / (x1 - x0), bh / (y1 - y0)
        return (sx, bx0 - sx * x0, sy, (by1 - bh) - sy * y0), warp

    def transform(self, values):
        import numpy as np
        a = np.asarray(values, dtype=float)
        pts = a.reshape(-1, 2)
        (sx, tx, sy, ty), warp = self._frozen if self._frozen is not None else self._affine()
        if self._inverse:
            out = np.column_stack(((pts[:, 0] - tx) / sx, (pts[:, 1] - ty) / sy))
            if warp is not None:
                out[:, warp[0]] = np.interp(out[:, warp[0]], np.arange(len(warp[1])), warp[1])
        else:
            if warp is not None:
                from _graphics import _even_steps
                pts = pts.copy()
                pts[:, warp[0]] = [_even_steps(warp[1], v) for v in pts[:, warp[0]].tolist()]
            out = np.column_stack((sx * pts[:, 0] + tx, sy * pts[:, 1] + ty))
        return out.reshape(a.shape)

    def transform_point(self, point):
        return self.transform(point)

    def transform_path(self, path):
        from matplotlib.path import Path
        return Path(self.transform(path.vertices), path.codes)

    def inverted(self):
        """Display coordinates back to data coordinates, with the Axes' limits and box as they are now: matplotlib's
        inverse of an affine transform is a copy made when it is asked for, so limits set later don't move it."""
        return CompositeGenericTransform(self._ax, not self._inverse,
                                         self._frozen if self._frozen is not None else self._affine())


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
