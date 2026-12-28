"""What imshow, scatter and contourf return: artists colored by their values' norm and colormap, as these are when the
figure is drawn. In a module of its own, loaded at the first of them, not with pyplot."""

import math as _math

from matplotlib.colors import ListedColormap, LogNorm, Normalize, _Mappable, to_rgba
from matplotlib._zorder import Zordered as _Zordered
from matplotlib.pyplot import (_Artist, _alpha_checked, _cmap_object, _css_own_alpha, _default_cmap, _opaque, _png_url,
                               _rgb, colormap, rcParams, to_color)


def _rgb_px(A):
    """an RGB(A) array's pixels: floats in [0, 1], truncated to bytes as matplotlib's to_rgba(bytes=True) does, or
    bytes; one with a NaN transparent"""
    import numpy as np
    px = np.zeros(A.shape[:2] + (4,), dtype=np.uint8)
    n = A.shape[2]
    if A.dtype.kind == "f":
        # (an infinite one left in, matplotlib's cast of it: 0)
        F = np.where(np.isfinite(A), A, 0.0)
        px[:, :, :n] = (F * 255).astype(np.uint8)
    elif A.dtype.kind == "b":
        px[:, :, :n] = np.where(A, 255, 0).astype(np.uint8)
    else:
        px[:, :, :n] = A.astype(np.uint8)
    if n == 3:
        px[:, :, 3] = 255
    if A.dtype.kind == "f":
        px[np.isnan(A).any(axis=2)] = 0
    return px


def _normed(A, F, finite, norm):
    """an image's values through a norm object, scaled first where it isn't yet (F the values as floats, finite those
    that are)"""
    import numpy as np
    if A.dtype.kind in "iub":
        norm.autoscale_None(A)
    elif finite.size or not F.size:
        norm.autoscale_None(finite)
    else:
        norm.autoscale_None(np.array([0.0]))
    return np.atleast_1d(np.asarray(norm(A if A.dtype.kind == "f" else F))) if F.size else np.zeros(F.shape)


def _normed_px(F, t, name):
    """an image's pixels: its values F, t of the norm, through a colormap or the name of one"""
    import numpy as np
    # (masked: a value not finite, or one the norm can't map, a LogNorm's nonpositive ones: the "bad" color, transparent
    # unless the colormap has another)
    bad = ~np.isfinite(F) | (np.isnan(t) if t.dtype.kind == "f" else False)
    from _graphics import cmap_table
    tab = cmap_table(name) if isinstance(name, str) else None
    if not isinstance(name, str) and hasattr(name, "_table"):
        # (a colormap object, matplotlib's own or a custom one: its pixels as matplotlib draws them,
        # cmap(norm(A), bytes=True), each color's alpha kept)
        if t.dtype.kind in "iu":
            # (a BoundaryNorm's indices: entries of the table, below it the first, above it the last)
            px = np.asarray(name(t, bytes=True), dtype=np.uint8)
            if bad.any():
                px[bad] = np.asarray(name(np.array([np.nan]), bytes=True), dtype=np.uint8)[0]
        else:
            px = np.asarray(name(np.where(bad, np.nan, t), bytes=True), dtype=np.uint8)
        return px
    n = len(tab) if tab is not None else 256
    lut = np.zeros((n + 1, 4), dtype=np.uint8)
    for i in range(n):
        # (matplotlib's table of N colors, each value times 255 truncated to a byte, as it renders)
        lut[i] = (tuple(int(v * 255) for v in tab[i]) if tab is not None else tuple(_rgb(colormap(i / 255, name)))) + (255,)
    # (matplotlib: index floor(N t), t clipped to [0, 1]; NaN and +-inf, which imshow masks, transparent)
    if t.dtype.kind in "iu":
        idx = np.clip(t, 0, n - 1).astype(int)
    else:
        # (+-inf, a norm's values past either end (TwoSlopeNorm's), the last or the first color)
        idx = np.clip(np.floor(np.where(np.isnan(t), 0.0, t) * n), 0, n - 1).astype(int)
    return lut[np.where(bad, n, idx)]


def _image_array(X):
    """an image's array, a copy: values, or RGB(A) colors within their range, whole numbers as bytes, as matplotlib's
    _normalize_image_array makes it"""
    import numpy as np
    A = np.array(X)
    if A.dtype.kind not in "fiub":
        raise TypeError("Image data of dtype %s cannot be converted to float" % A.dtype)
    if A.ndim == 3 and A.shape[2] == 1:
        A = A[:, :, 0]  # (one channel: values)
    if A.ndim not in (2, 3) or (A.ndim == 3 and A.shape[2] not in (3, 4)):
        raise TypeError("Invalid shape %s for image data" % (tuple(A.shape),))
    if A.ndim == 3:
        if A.size == 0:
            # (matplotlib's reduction over no values, refused)
            raise ValueError("zero-size array to reduction operation minimum which has no identity")
        if A.dtype.kind == "f":
            # (clipped, its infinite ones too, only where a finite one is out of range)
            F = A[np.isfinite(A)]
            if F.size and (F.min() < 0 or F.max() > 1):
                A = np.clip(A, 0, 1)
        elif A.dtype.kind != "b":
            A = np.maximum(A, 0)
            A = (A if A.dtype.itemsize == 1 else np.minimum(A, 255)).astype(np.uint8)
    return A


def _image_alpha(alpha):
    """an image's alpha as matplotlib's set_alpha checks it: a number, a 2-D array of one for each cell, or None"""
    import numpy as np
    if np.ndim(alpha) not in (0, 2):
        raise TypeError("alpha must be a float, two-dimensional array, or None")
    return _alpha_checked(np.array(alpha) if np.ndim(alpha) else alpha)


def _with_alpha(px, alpha):
    """pixels px with an image's alpha, each one's times it, the byte truncated as matplotlib's"""
    import numpy as np
    if alpha is not None:
        if np.ndim(alpha) and np.shape(alpha) != px.shape[:2]:
            raise NotImplementedError("an image's alpha array of another shape %s than its %s is not drawn by Sagebrush's "
                                      "matplotlib yet" % (np.shape(alpha), px.shape[:2]))
        px[:, :, 3] = (px[:, :, 3].astype(float) * (np.asarray(alpha, dtype=float))).astype(np.uint8)
    return px


class _PathCollection(_Artist, _Mappable):
    """What scatter returns: its points colored again, when they are drawn, after its values, norm, colormap or offsets
    changed"""

    def __init__(self, prim, values, norm, cmap):
        import numpy as np
        _Artist.__init__(self, prim, "collections.PathCollection")
        self._A = None if values is None else np.array(values, dtype=float).ravel()
        self.norm, self.cmap = norm, cmap
        # (its values changed since it was drawn, or given out, where they may change at any time; the values masked with
        # the points left out, until new ones are set; whether it was colored by values)
        self._stale = self._shared = False
        self._dropped, self._mapped = None, values is not None

    def changed(self):
        self._stale = True
        _Mappable.changed(self)

    def set_offsets(self, xy):
        _Artist.set_offsets(self, xy)
        self._stale = True

    def _masked(self):
        """which values are masked with their points, or None"""
        d = self._dropped
        return d if d is not None and self._A is not None and d.shape == self._A.shape and d.any() else None

    def _scaling(self):
        import numpy as np
        masked = self._masked()
        if masked is None:
            return _Mappable._scaling(self)
        left = self._A[~masked]
        left = left[np.isfinite(left)]
        return left if left.size else np.zeros(1)

    def get_array(self):
        self._shared = True
        return self._A

    def set_array(self, A):
        """The values the points are colored by, from now on"""
        import numpy as np
        if A is not None:
            A = np.array(A)
            if A.dtype.kind not in "fiub":
                raise TypeError("Image data of dtype %s cannot be converted to float" % A.dtype)
        self._A, self._stale, self._shared, self._dropped = A, True, False, None
        if A is not None:
            self._mapped = True
            if self.norm.vmin is None or self.norm.vmax is None:
                self.autoscale_None()

    def _faces(self):
        """each point's color as it is drawn now, RGBA rows, or None where nothing about them changed"""
        if not (self._stale or self._shared) or not self._mapped:
            return None
        A = self._A
        if A is not None:
            if A.ndim > 1:
                raise ValueError("Collections can only map rank 1 arrays")
            if self.norm.vmin is None or self.norm.vmax is None:
                self.autoscale_None()
            alpha = None if self._alpha_now is None else self._alpha_now()
            if alpha is not None and alpha.size != A.size:
                raise ValueError("Data array shape, %s is incompatible with alpha array shape, %s. This can occur with the "
                                 "deprecated behavior of the \"flat\" shading option, in which a row and/or column of the "
                                 "data array is dropped." % (A.shape, alpha.shape))
        rows = self.get_facecolors()
        # (an alpha array may be written at any time)
        self._stale = self._alpha_now is not None and self._read_again
        return rows


_PathCollection.__name__ = _PathCollection.__qualname__ = "PathCollection"


def _css_rows(rows, opaque=False):
    """RGBA rows as the CSS colors points are filled with: 'none' for transparent black, as an unfilled path"""
    out = []
    for row in rows.tolist():
        c = "none" if not any(row) else _css_own_alpha(tuple(row))
        out.append(_opaque(c) if opaque and c != "none" else c)
    return out


def _recolors(art, p, alpha, face_edges, own_edges=False):
    """scatter's points p drawn in the colors its collection art has when they are: alpha one number for them all, or None;
    face_edges, the edges in the faces' colors; own_edges, in the color= the points were made with"""
    inner = p._refresh

    def recolored():
        inner()
        rows = art._faces()
        if rows is None:
            return
        # (no values, no color: every point unfilled)
        out = _css_rows(rows, alpha is not None) or ["none"]
        p.options.update(colors=out, late=None)
        if own_edges:
            p.options["edgecolor"] = _css_rows(art.get_edgecolors(), alpha is not None)
        elif face_edges:
            p.options["edgecolor"] = list(out)
        elif art._alpha_now is not None and p.options.get("edgecolor") is not None:
            # (an alpha for each point: its edge's too)
            p.options["edgecolor"] = [None if c == "none" else c for c in _css_rows(art.get_edgecolors())]
    p._refresh = recolored
    # (at a drawing of the figure's canvas too, which makes no picture but scales a norm, and refuses what it can't map)
    before = getattr(p, "_on_draw", None)

    def on_draw():
        if before is not None:
            before()
        if not p.options.get("hidden"):
            recolored()
    p._on_draw = on_draw


class _AxesImage(_Artist, _Mappable):
    """What imshow returns: its pixels made again, when it is drawn, after its data, norm, colormap or alpha changed"""

    def __init__(self, prim, A, norm, cmap, alpha, extent):
        _Artist.__init__(self, prim, "image.AxesImage")
        self._A, self._extent, self._alpha = A, extent, alpha
        self._visible, self._shared = True, False
        if hasattr(norm, "autoscale_None"):
            self.norm = norm
        else:
            self._the_norm = norm  # (an object of vmin and vmax only)
        self.cmap = cmap
        prim._refresh = prim._on_draw = self._redraw
        self._stale = False

    def changed(self):
        self._stale = True
        _Mappable.changed(self)

    def set_visible(self, b):
        self._visible = bool(b)
        self._shown()

    def get_visible(self):
        return self._visible

    def _shown(self):
        # (an image with no cells, or over no height or width, isn't drawn)
        p = self._prim
        self._prim.options["hidden"] = not (self._visible and self._A.size and p.x0 != p.x1 and p.y0 != p.y1)

    def get_alpha(self):
        return self._alpha

    def set_alpha(self, alpha):
        self._alpha, self._stale = _image_alpha(alpha), True

    def get_extent(self):
        # (as given, its integers exact (2**54 + 1), as matplotlib's; the default one, of the first array, as floats)
        return list(self._extent)

    def get_array(self):
        self._shared = True  # (its elements may be written from now on)
        return self._A

    def set_data(self, A):
        """The image's values, or colors, from now on, over the extent it has; the norm's limits stay as they are"""
        self._A = _image_array(A)
        self._stale, self._shared = True, False
        self._shown()

    set_array = set_data

    def _redraw(self):
        # (an alpha for each cell may be written at any time too)
        if not (self._stale or self._shared or getattr(self._alpha, "ndim", 0)) or self._prim.options.get("hidden"):
            return
        import numpy as np
        p, A = self._prim, self._A
        if A.ndim == 3:
            px = _rgb_px(A)
        else:
            F = A.astype(float)
            finite, norm = F[np.isfinite(F)], self.norm
            if getattr(norm, "vmin", 0) is None or getattr(norm, "vmax", 0) is None:
                # (a norm scaled by the drawing: from the values as floats, as matplotlib resamples them)
                norm.autoscale_None(finite if finite.size else np.zeros(1))
            px = _normed_px(F, _normed(A, F, finite, norm), self.cmap)
        p._px = _with_alpha(px, self._alpha)
        p.href = _png_url(px)
        p.options["what"] = "image %d by %d" % A.shape[:2]
        self._stale = False


_AxesImage.__name__ = _AxesImage.__qualname__ = "AxesImage"


class NoNorm(Normalize):
    """The norm of a contour set whose colors were given: its values, the numbers of the colors, as they are"""

    def __call__(self, value, clip=None):
        return value

    inverse = __call__


class ScaleNorm(Normalize):
    """A norm through an axis scale of the default parameters, as matplotlib makes one of the names 'symlog' (linear
    within 2 of 0, then by decades) and 'asinh'"""

    def __init__(self, name):
        super().__init__()
        self._name = name

    def _scaled(self, v):
        import numpy as np
        if self._name == "asinh":
            return np.arcsinh(v)
        far = np.abs(v)
        with np.errstate(divide="ignore", invalid="ignore"):
            out = np.sign(v) * 2 * (1 / 0.9 + np.log10(far / 2))
        return np.where(far <= 2, v / 0.9, out)

    def __call__(self, value, clip=None):
        import numpy as np
        result, is_scalar = self.process_value(value)
        if self.vmin is None or self.vmax is None:
            self.autoscale_None(result)
        if self.vmin > self.vmax:
            raise ValueError("vmin must be less or equal to vmax")
        if self.vmin == self.vmax:
            out = np.zeros(np.shape(result))
        else:
            if self.clip if clip is None else clip:
                result = np.clip(result, self.vmin, self.vmax)
            lo, hi = self._scaled(np.array([float(self.vmin), float(self.vmax)]))
            out = (self._scaled(np.asarray(result, dtype=float)) - lo) / (hi - lo)
        return np.atleast_1d(out)[0] if is_scalar else out

    def inverse(self, value):
        raise NotImplementedError("the inverse of a norm of the scale %r is not supported by Sagebrush's matplotlib" % self._name)


def scale_norm(name):
    """the norm of a scale's name other than 'linear' and 'log'; one not supported refused"""
    if name not in ("symlog", "asinh"):
        from matplotlib.pyplot import _SCALES
        if name not in _SCALES:
            raise ValueError("Invalid norm str name; the following values are supported: %s" % ", ".join(map(repr, _SCALES)))
        raise NotImplementedError("norm=%r: only 'linear', 'log', 'symlog' and 'asinh' are supported by Sagebrush's "
                                  "contourf" % (name,))
    return ScaleNorm(name)


def contour_grid(X, Y, shape, origin, extent):
    """X and Y of a contour plot of Z (its shape given): those given, checked; or as origin= and extent= place Z's
    values: at the points of a grid of the extent, or with an origin at the middles of an image's pixels, 'upper' its
    first row at the top; (None, None) the indices. Ported from Matplotlib 3.11.1's QuadContourSet (matplotlib
    License; NOTICE.md)."""
    import numpy as np
    if origin not in (None, "lower", "upper", "image"):
        raise ValueError("%r is not a valid value for origin. Supported values are None, 'lower', 'upper', 'image'"
                         % (origin,))
    if extent is not None and len(extent) != 4:
        raise ValueError("If given, 'extent' must be None or (x0, x1, y0, y1)")
    if len(shape) != 2:
        raise TypeError("Input z must be 2D, not %dD" % len(shape))
    ny, nx = shape
    if ny < 2 or nx < 2:
        raise TypeError("Input z must be at least a (2, 2) shaped array, but has shape %r" % (tuple(shape),))
    if X is not None:
        X, Y = np.array(X, dtype=float), np.array(Y, dtype=float)  # (copies: read again when drawn)
        if X.ndim != Y.ndim:
            raise TypeError("Number of dimensions of x (%d) and y (%d) do not match" % (X.ndim, Y.ndim))
        if X.ndim == 1:
            for name, v, n, what in (("x", X, nx, "columns"), ("y", Y, ny, "rows")):
                if len(v) != n:
                    raise TypeError("Length of %s (%d) must match number of %s in z (%d)" % (name, len(v), what, n))
        elif X.ndim != 2:
            raise TypeError("Inputs x and y must be 1D or 2D, not %dD" % X.ndim)
        for name, v in (("x", X), ("y", Y)):
            if v.ndim == 2 and v.shape != tuple(shape):
                raise TypeError("Shapes of %s %r and z %r do not match" % (name, v.shape, tuple(shape)))
        return X, Y
    if origin == "image":
        origin = rcParams["image.origin"]
    if origin is None:
        if extent is None:
            return None, None
        return np.linspace(extent[0], extent[1], nx), np.linspace(extent[2], extent[3], ny)
    x0, x1, y0, y1 = (0, nx, 0, ny) if extent is None else extent
    X = x0 + (np.arange(nx) + 0.5) * ((x1 - x0) / nx)
    Y = y0 + (np.arange(ny) + 0.5) * ((y1 - y0) / ny)
    return X, Y[::-1] if origin == "upper" else Y


class ContourSet(_Mappable, _Zordered):
    """What contourf returns: the levels and the bands' colors (a mappable for colorbar)."""

    _ready = False

    def get_clip_on(self):
        return self._prim.options.get("clip") is not False

    def set_clip_on(self, b):
        """Whether the bands are cut at the Axes' edges, as matplotlib's."""
        from matplotlib.pyplot import _clip
        _clip([self._prim], b)

    def __init__(self, levels, cmap, colors, extend, alpha, norm=None, log=None):
        import numpy as np
        # (levels: an ndarray, as matplotlib's; _L the same floats, for drawing)
        self._L = L = [float(v) for v in levels]
        self.levels = np.asarray(L, dtype=np.float64)
        log = isinstance(norm, LogNorm) if log is None else log
        self.extend = "neither" if extend is None else extend
        lower, upper = self.extend in ("min", "both"), self.extend in ("max", "both")
        n = len(L) - 1
        if colors is not None:
            # (colors given: a colormap of them, the band's number its color, those past the ends the first and the last
            # when there is one more for each extension, else the bands' first and last, as matplotlib's)
            try:
                to_rgba(colors)
                colors = [colors]
            except (TypeError, ValueError):
                colors = list(colors)
            whole = (lower or upper) and len(colors) == n + lower + upper
            base = colors[1 if whole and lower else 0:]
            cmap = ListedColormap([to_rgba(base[i % len(base)]) for i in range(n)], "unnamed",
                                  under=colors[0] if whole and lower else None, over=colors[-1] if whole and upper else None)
            values, norm = range(-lower, n + upper), NoNorm()
        else:
            # (each band at the middle of its levels, in log space under a log norm; an extension's other level +-1e250,
            # or 1e-250 and 1e250)
            ends = [1e-250 if log else -1e250] * lower + L + [1e250] * upper
            if log:
                rt = [_math.sqrt(v) if v >= 0 else _math.nan for v in ends]
                values = [p * q for p, q in zip(rt, rt[1:])]
            else:
                values = [(p + q) / 2 for p, q in zip(ends, ends[1:])]
        self._A, self._alpha, self._log, self._stale = np.array(values), alpha, log, False
        self._pads = (0 if lower else 1, 0 if upper else 1)
        if norm is None:
            norm = Normalize()
        if hasattr(norm, "autoscale_None"):
            if (lower or upper) and getattr(norm, "clip", False):
                norm.clip = False  # (extensions need the values past the ends, as matplotlib's)
            self.norm = norm
        else:
            self._the_norm = norm  # (an object of vmin and vmax only)
        self.cmap = cmap
        self._ready = True
        self.changed()
        self._stale = False

    def changed(self):
        """The bands colored again for the norm and colormap as they are now, then the colorbar told"""
        if not self._ready:
            return
        if hasattr(self.norm, "autoscale_None"):
            # (a log norm scaled to the levels it can take, positive and finite, as matplotlib's)
            import numpy as np
            self.norm.autoscale_None(np.array([v for v in self._L if 0 < v < _math.inf] or self._L)
                                     if self._log else np.asarray(self._L))
        self._rgba = rows = [self._color(v) for v in self._A.tolist()]
        lower, upper = self._pads
        self._band = ["none" if not any(c) else to_color(c) for c in rows[1 - lower:len(rows) - 1 + upper]]
        # (digitize: 0 below the first level, 1..n the bands, n+1 above)
        clear = [(0, 0, 0, 0)]
        self._lut = clear * lower + [tuple(int(round(v * 255)) for v in c) for c in rows] + clear * upper
        self._stale = True
        _Mappable.changed(self)

    def get_facecolor(self):
        """the bands' colors, the extensions' at the ends, RGBA rows"""
        import numpy as np
        return np.array(self._rgba)

    get_facecolors = get_facecolor

    def _color(self, v):
        """the color of a value: its norm's, through the colormap; none where a log norm has no value for it"""
        if isinstance(self.norm, LogNorm) and not v > 0:
            return (0.0, 0.0, 0.0, 0.0)
        t = self.norm(v)
        t = t.item() if hasattr(t, "item") else t
        if t is None or type(t).__name__ == "MaskedConstant":
            t = _math.nan
        return tuple(float(c) for c in self.cmap(t, alpha=self._alpha))


ContourSet.__module__ = "matplotlib.pyplot"
