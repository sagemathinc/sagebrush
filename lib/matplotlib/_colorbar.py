"""Figure.colorbar: a colorbar in its own axes, which follows its mappable's norm, limits and colormap. In a module of
its own, loaded at the first colorbar, not with pyplot."""

import math

from _graphics import Primitive as _Primitive, _fmt as _svg_num
from matplotlib.colors import BoundaryNorm, LogNorm, Normalize, TwoSlopeNorm, _Mappable
from matplotlib._live import ScaleNorm
from matplotlib.pyplot import (Axes, Image, PT, Rects, _Cell, _LineCollection, _cmap_object, _default_cmap, _png_url, _rgb,
                               _short, colormap, to_color)


_CB_XLABEL_SHIFT = 2  # (px: a colorbar below its Axes, its label moved away from the strip to matplotlib's place)


class _ExtendTips(_Primitive):
    """A colorbar's extension triangles, placed at draw time by its axes' ends (wherever its view and its direction put
    them, as matplotlib's patches in axes coordinates): each 5% of the axes' length beyond it, unclipped, filled with
    the color below the range at the 'min' end and above it at the 'max' end."""
    kind = "colorbar_extends"

    def __init__(self, axis, extend, under, over, alpha=None, frac=(0.05, 0.05)):
        super().__init__(clip=False, legend_role="none")
        self.axis, self.extend, self.under, self.over, self.alpha = axis, extend, under, over, alpha
        self.frac = frac  # (the 'min' and 'max' extensions' lengths, fractions of the axes' length: extendfrac)

    def bbox(self):
        return None

    def svg(self, P):
        along = "_y" if self.axis == "y" else "_x"
        rising = getattr(P, along + "0") <= getattr(P, along + "1")
        out = []
        for end, rgba in (("min", self.under), ("max", self.over)):
            if self.extend not in ("both", end):
                continue
            start = (end == "min") == rising
            # (extendfrac's first length the start end's (bottom, left), its second the far end's, as matplotlib's
            # locator reads them, whichever way the axis runs)
            f = self.frac[0] if start else self.frac[1]
            base, tip = (0.0, -f) if start else (1.0, 1.0 + f)
            pts = [(0.0, base), (0.5, tip), (1.0, base)]
            if self.axis == "y":
                xy = [(P.left + a * P.w, P.top + P.h - f * P.h) for a, f in pts]
            else:
                xy = [(P.left + f * P.w, P.top + P.h - a * P.h) for a, f in pts]
            a = rgba[3] if len(rgba) > 3 else 1.0
            if self.alpha is not None:
                a *= float(self.alpha)
            d = "M" + "L".join(_svg_num(x) + " " + _svg_num(y) for x, y in xy) + "Z"
            fill = "#%02x%02x%02x" % tuple(int(round(float(c) * 255)) for c in rgba[:3])
            # (the opacity at full precision, as matplotlib's SVG writes it: 0.004 is not 0)
            out.append('<path d="%s" fill="%s"%s/>' % (d, fill, ' fill-opacity="%s"' % ("%.6g" % a) if a < 1 else ""))
        return "".join(out)

    def describe(self):
        return "colorbar extensions"


def _is_contours(mappable):
    """a contour set, whose bands and levels are the bar's"""
    return hasattr(mappable, "levels") and hasattr(mappable, "_band")


def _cmap_of(mappable):
    """the mappable's colormap, an object"""
    cmap = mappable.get_cmap() if hasattr(mappable, "get_cmap") else getattr(mappable, "cmap", None)
    return _cmap_object(cmap or _default_cmap())


def _alpha_of(mappable):
    """the mappable's alpha as its colorbar takes it: a number (an array for each cell or point is None), or None"""
    alpha = getattr(mappable, "_alpha", None)
    if alpha is None and hasattr(mappable, "get_alpha"):
        try:
            alpha = mappable.get_alpha()
        except Exception:
            alpha = None
    return float(alpha) if isinstance(alpha, (int, float)) else None


class Colorbar:
    """A colorbar in its own axes (cax), ticks and a label on the right: a contour
    set's bands, or a continuous mappable's colormap from vmin to vmax (an image,
    a scatter colored by values, a ScalarMappable).  Its drawing, its limits, its extensions and its default ticks follow
    the mappable as Matplotlib 3.11.1's Colorbar._draw_all and _process_values make them (matplotlib License; NOTICE.md)"""

    def __init__(self, mappable, cax, orientation="vertical", boundaries=None, values=None, spacing="uniform",
                 extend="neither", extendfrac=(0.05, 0.05), geometry=None):
        self.mappable, self.ax, self.orientation = mappable, cax, orientation
        self.extend, self.spacing, self.extendfrac = extend, spacing, extendfrac
        # (boundaries= and values= as numbers, an iterator read once; make_axes's arguments, when the axes were made for it)
        self._given = tuple(None if v is None else [float(t) for t in v] for v in (boundaries, values))
        self._geometry, self._own, self._busy = geometry, [], False
        cax._prims = []
        self._draw_all(True, True)
        if isinstance(mappable, _LineCollection):
            self._strip = cax._prims[0]
            mappable._colorbars.append(self)

    def update_normal(self, mappable=None):
        """The bar drawn again for its mappable's norm, limits and colormap as they are now; its ticks kept, unless the
        norm is another one, as matplotlib's"""
        if self._busy or not any(p is q for p in self.ax._prims for q in self._own):
            return  # (its own change of the limits, or its axes cleared since)
        if mappable is not None:
            self.mappable = mappable
        other = getattr(self.mappable, "norm", None) is not self.norm
        self._draw_all(other, False)
        if other:
            self._reset_ticks()
            self._default_ticks(False)

    def _limits(self):
        """the norm's limits as matplotlib's colorbar takes them, the norm's own changed with them: scaled from the
        mappable's values where they aren't set, 0 to 1 without any, then in order and apart (_colorbar_range)"""
        m, norm = self.mappable, self.norm
        busy, self._busy = self._busy, True
        try:
            if isinstance(m, _LineCollection):
                # (it has no norm: it keeps its limits, and its colorbars', itself)
                m._set_clim(tuple(m.get_clim()), colorbar=True)
                return tuple(float(v) for v in m.get_clim())
            if isinstance(norm, TwoSlopeNorm) and None not in m.get_clim():
                # (limits on one side of its center moved to have it between them, as its call does)
                norm.autoscale_None(None)
            lo, hi = m.get_clim()
            if None in (lo, hi) and norm is not None and getattr(m, "_A", None) is not None and hasattr(m, "autoscale_None"):
                m.autoscale_None()
                lo, hi = m.get_clim()
            lo, hi = (0.0, 1.0) if None in (lo, hi) else (float(lo), float(hi))
            if isinstance(norm, LogNorm) and not (0 < lo < math.inf and 0 < hi < math.inf):
                # (bounds a log scale can't take, as an autoscaled LogNorm of no positive value leaves them, or one of no
                # values: matplotlib's error)
                raise ValueError("Invalid vmin or vmax")
            lo, hi = _colorbar_range(lo, hi)
            if norm is not None and (norm.vmin != lo or norm.vmax != hi):
                if hasattr(m, "set_clim"):
                    m.set_clim(lo, hi)
                else:
                    norm.vmin, norm.vmax = lo, hi
            return lo, hi
        finally:
            self._busy = busy

    def _draw_all(self, scale, first):
        m, cax, a = self.mappable, self.ax, self._long()
        if isinstance(getattr(m, "norm", None), ScaleNorm) and not _is_contours(m):
            raise NotImplementedError("a colorbar on a %s scale is not supported by Sagebrush's matplotlib" % m.norm._name)
        across = a == "x"  # (the values along x, low at the left, as matplotlib's)
        # (an axis turned round stays so, as matplotlib's)
        turned = not first and getattr(cax, a + "axis_inverted")()
        norm = getattr(m, "norm", None)
        self.norm, self.cmap, self._tips = norm, _cmap_of(m), None
        contours, (boundaries, values) = _is_contours(m), self._given
        # (a log norm's colorbar, unless boundaries are given (their own scale): its long axis log, as matplotlib's)
        log = isinstance(norm, LogNorm) and (contours or boundaries is None)
        steps = False  # (whether the axis goes by equal steps between the boundaries)
        if contours:
            self._bounds, colors = [float(v) for v in getattr(m, "_L", m.levels)], list(m._band)
            if getattr(m, "_linear", False):
                pass  # (MATLAB mode's bar, bands of a colormap over its range: a linear scale with its own ticks)
            else:
                self._tips = m._rgba[0], m._rgba[-1]
                steps = not log
        else:
            self._bounds, colors = self._boundary_bands(boundaries, values)
            steps = self._bounds is not None and (values is None or boundaries is not None or isinstance(norm, BoundaryNorm))
        # (how the lengths of its bands are measured for extendfrac='auto': in equal steps between boundaries, a log
        # contour set's too, else on a scale of those values, or of values= alone by the norm)
        self._measure = (None if self._bounds is None else "norm" if not (steps or contours) else
                         "steps" if self.spacing != "proportional" else "values")
        if self._bounds is not None:
            L = self._bounds
            lo, hi = L[0], L[-1]
            # (boundaries that decrease: no band drawn, as matplotlib's, whose scale can't take them)
            rects = [(p, 0.0, q - p, 1.0) if across else (0.0, p, 1.0, q - p) for p, q in zip(L, L[1:])] if lo <= hi else []
            bar = Rects(rects, colors=colors)
        else:
            lo, hi = self._limits()
            px = self._strip_px(across)
            what = "colorbar from %s to %s" % (_short(lo), _short(hi))
            bar = (Image(_png_url(px), lo, hi, 0.0, 1.0, first_col_x=lo, what=what) if across else
                   Image(_png_url(px), 0.0, 1.0, lo, hi, first_row_y=hi, what=what))
        self.vmin, self.vmax = lo, hi
        ends = (hi, lo) if turned else (lo, hi)
        # (its ticks and their labels shown on its own side, whatever tick_params hid before, as matplotlib's)
        cax._ticks_shown(a)
        if first:
            for v in "xy":
                cax._opts.pop(v + "warp", None)
            if across:
                # (its label where matplotlib's is: below the strip 2 px further than an Axes' x label is drawn here,
                # above it where an x label above is drawn, #4881)
                self._label_shift = 0 if cax._opts.get("xaxis_side") == "top" else _CB_XLABEL_SHIFT
                cax._hold(x=(lo, hi), y=(0.0, 1.0))
                cax._opts.update({"margins": 0, "yticks": [], "_colorbar": True,
                                  "xlabel_pad": self._label_shift + (float(cax._opts.get("_xlabelpad", 4)) - 4) * PT})
            else:
                cax._hold(x=(0.0, 1.0), y=(lo, hi))
                cax._opts.update({"margins": 0, "xticks": [], "yaxis_side": "right", "_colorbar": True})
        else:
            s = "y" if across else "x"
            cax._hold(**{a: ends, s: (0.0, 1.0)})
        if scale:
            # (the long axis's scale: log for a log norm; a colorbar axes reused, its earlier bar's log scale not kept)
            cax._opts.pop(a + "warp", None)
            get_scale, set_scale = getattr(cax, "get_%sscale" % a), getattr(cax, "set_%sscale" % a)
            if log:
                set_scale("log")
            elif get_scale() != "linear":
                set_scale("linear")
            if steps and self.spacing != "proportional" and len(self._bounds) > 1:
                cax._opts[a + "warp"] = self._bounds if lo <= hi else []
            elif self._bounds is None and isinstance(norm, TwoSlopeNorm) and lo < norm.vcenter < hi:
                # (each side of the center half of the bar, as matplotlib's scale of the norm)
                cax._opts[a + "warp"] = [lo, float(norm.vcenter), hi]
        elif self._bounds is None and isinstance(norm, TwoSlopeNorm) and a + "warp" in cax._opts:
            cax._opts[a + "warp"] = [lo, float(norm.vcenter), hi]  # (the limits changed, the center where it was)
        if ends[0] > ends[1]:
            getattr(cax, "set_%slim" % a)(*ends)
        # (the bar's own drawing in place of its last, before what was drawn in its axes since)
        own = [bar] + self._extensions()
        cax._prims = own + [p for p in cax._prims if not any(p is q for q in self._own)]
        self._own = own

    def _strip_px(self, across):
        """a continuous bar's pixels, one cell for each entry of the colormap (256 at least): the highest value at the
        top; across, the lowest at the left"""
        import numpy as np
        cobj, alpha = self.cmap, _alpha_of(self.mappable)
        size = int(getattr(cobj, "N", 256) or 256)
        n = max(256, size)
        px = np.zeros((1, n, 4) if across else (n, 1, 4), dtype=np.uint8)
        for i in range(n):
            k = i if across else n - 1 - i
            if n == 256:
                rgb, a = tuple(_rgb(colormap(k / 255, cobj))), cobj(k / 255)[3]
            else:
                r, g, b, a = cobj(k * size // n)
                rgb = (int(round(r * 255)), int(round(g * 255)), int(round(b * 255)))
            # (each color's alpha, the colormap's (a ListedColormap's '#ff00ff40'), or the mappable's alpha in its place)
            c = rgb + (int(round((float(a) if alpha is None else alpha) * 255)),)
            if across:
                px[0, i] = c
            else:
                px[i, 0] = c
        return px

    def _reset_ticks(self):
        # (the long axis's ticks and labels its own, an explicit cax's earlier ones dropped, as matplotlib's colorbar
        # sets its locator and formatter)
        cax, a = self.ax, self._long()
        for k in (a + "ticks", a + "ticklabels", a + "ticklabels_pos", "_" + a + "ticks_given", "_" + a + "fmt",
                  "_" + a + "minor", "_" + a + "minorfmt"):
            cax._opts.pop(k, None)
        for shared in cax._group(a):
            shared._opts.pop(a + "tick_strfmt", None)

    def _default_ticks(self, first, ticks=None):
        """the long axis's ticks: those given, else its boundaries (a contour set's levels, at first), every k-th so that
        there are at most ten, those with the value nearest 0, as matplotlib's FixedLocator(boundaries, nbins=10); a
        minor one at each boundary of a BoundaryNorm. Its limits stay the bar's: ticks outside them aren't drawn"""
        norm, contours, (boundaries, values) = self.norm, _is_contours(self.mappable), self._given
        listed = isinstance(norm, BoundaryNorm)
        if ticks is None and self._bounds is not None and not getattr(self.mappable, "_linear", False) and (
                values is None or boundaries is not None or listed or contours):
            L = list(self.mappable.levels if contours and (first or not listed) else
                     norm.boundaries.tolist() if listed else self._bounds)
            step = max(1, -(-len(L) // 10))
            ticks = L[::step]
            for i in range(1, step):
                if min(abs(v) for v in L[i::step]) < min(abs(v) for v in ticks):
                    ticks = L[i::step]
        a, opts = self._long(), self.ax._opts
        keep = self.ax._shown(a)
        if ticks is not None:
            # (boundaries that decrease have places on no scale: their ticks not drawn)
            self.set_ticks(ticks, [""] * len(ticks) if self._bounds and self._bounds[0] > self._bounds[-1] else None)
        if listed:
            self.set_ticks(norm.boundaries.tolist(), minor=True)
        opts["_" + a + "view"] = keep

    def _boundary_bands(self, boundaries, values):
        """the boundaries of the bar's bands inside its extensions, a color for each, from boundaries=, values= or a
        BoundaryNorm's; (None, None) with none of them.  Ported from Matplotlib 3.11.1's Colorbar._process_values
        (matplotlib License; NOTICE.md)"""
        m, norm = self.mappable, getattr(self.mappable, "norm", None)
        lower, upper = self.extend in ("both", "min"), self.extend in ("both", "max")
        if values is not None:
            at = values
            L = boundaries
            if L is None:
                L = [(p + q) / 2 for p, q in zip(at, at[1:])]
                L = [2 * L[0] - L[1]] + L + [2 * L[-1] - L[-2]]
            if norm is not None and (norm.vmin is None or norm.vmax is None):
                # (limits the norm has none of: matplotlib calls it first with the boundaries values= has, or with
                # boundaries= too with the color of an extension's end, else with the values)
                busy, self._busy = self._busy, True
                try:
                    norm.autoscale_None(L if boundaries is None else at[:1] if lower else at[-1:] if upper else at)
                finally:
                    self._busy = busy
            L = L[lower:len(L) - upper]
        elif isinstance(norm, BoundaryNorm) or boundaries is not None:
            L = [float(v) for v in norm.boundaries] if isinstance(norm, BoundaryNorm) else boundaries
            at = [L[0] - 0.5] * lower + [(p + q) / 2 for p, q in zip(L, L[1:])] + [L[-1] + 0.5] * upper
        else:
            return None, None
        if norm is None:
            norm = Normalize(*self._limits())
        elif values is None and not isinstance(norm, BoundaryNorm):
            self._limits()
        elif norm.vmin is None or norm.vmax is None:
            norm.vmin, norm.vmax = 0.0, 1.0  # (an unscaled one, as a ScalarMappable's without values)
        cmap, alpha = self.cmap, _alpha_of(m)

        def color(v):
            t = norm(v)
            return tuple(cmap(t.item() if hasattr(t, "item") else t))

        self._tips = (color(at[0]), color(at[-1]))
        return L, [to_color(c[:3] + (c[3] if alpha is None else alpha,)) for c in map(color, at[lower:len(at) - upper])]

    def _band_ends(self):
        """the lengths of the first and the last band of the bar, in its length (extendfrac='auto')"""
        L = self._bounds
        if self._measure == "steps" and L[0] <= L[-1]:
            from _graphics import _even_steps
            L = [_even_steps(L, v) for v in L]
        elif self._measure == "norm" and getattr(self.mappable, "norm", None) is not None:
            L = [float(self.mappable.norm(v)) for v in L]
        whole = L[-1] - L[0]
        return ((L[1] - L[0]) / whole, (L[-1] - L[-2]) / whole) if len(L) > 1 and whole else (1.0, 1.0)

    def get_ticks(self, minor=False):
        """The ticks of the long axis, as matplotlib's."""
        return getattr(self.ax, "get_%sticks" % self._long())(minor=minor)

    def _update_limits(self, lo, hi):
        # Linear scaling changes the strip's extent, not its pixels.
        self.vmin, self.vmax = lo, hi
        if self._strip not in self.ax._prims:
            return
        a = self._long()
        # (the bar's limits set, as matplotlib's _draw_all sets them: an inverted axis stays so)
        was = self.ax._shown(a)
        self.ax._set_lim(a, *((hi, lo) if was[0] > was[1] else (lo, hi)))
        self.ax._set_lim("y" if a == "x" else "x", 0, 1)
        strip = self._strip
        strip.options["what"] = "colorbar from %s to %s" % (_short(lo), _short(hi))
        if a == "x":
            strip.x0, strip.x1, strip.options["first_col_x"] = lo, hi, lo
        else:
            strip.y0, strip.y1, strip.options["first_row_y"] = lo, hi, hi

    def _long(self):
        # (the axis the values run along: y, x for a horizontal colorbar)
        return "x" if self.orientation == "horizontal" else "y"

    def _extensions(self):
        """extend='s triangles, beyond each end extended, as long as extendfrac= says (5% of the bar's length by default),
        drawn outside its axes wherever its view puts its ends, in the colors its norm and colormap give the values there,
        with their alpha or the mappable's; its axes shortened for them, as matplotlib's locator does"""
        frac = self.extendfrac
        if frac == "auto":
            # (one boundary interval of the bar's interior: its first and last band, else its colormap's N entries)
            n = int(getattr(self.cmap, "N", 256) or 256)
            frac = self._band_ends() if self._bounds is not None else (1.0 / n, 1.0 / n)
        self._extendfrac = frac
        if self._geometry is not None:
            self._geometry.update(extend=self.extend, extendfrac=frac)
        else:
            self.ax._cb_extend = None if self.extend == "neither" else (self.extend, self._long() == "y", frac)
        if self.extend == "neither":
            return []
        if self._tips is not None:
            under, over = self._tips
        else:
            # (below and above the norm's range, unless it clips)
            clip = getattr(self.norm, "clip", False)
            under, over = tuple(self.cmap(0.0 if clip else -1.0)), tuple(self.cmap(1.0 if clip else 2.0))
        alpha = _alpha_of(self.mappable)
        if alpha is not None:
            # (an artist's alpha replaces the colors' own, as matplotlib's to_rgba(..., alpha))
            under, over = tuple(under[:3]) + (1.0,), tuple(over[:3]) + (1.0,)
        return [_ExtendTips(self._long(), self.extend, under, over, alpha, frac)]

    def set_label(self, label, *, loc=None, labelpad=None, **kw):
        # (the label required, loc one along the long axis, checked before the label changes, as matplotlib's)
        places = ("left", "center", "right") if self._long() == "x" else ("bottom", "center", "top")
        if loc is not None and loc not in places:
            raise ValueError("%r is not a valid value for loc. Supported values are %s"
                             % (loc, ", ".join("'%s'" % v for v in places)))
        # (the label of its Axes, as matplotlib's; its loc, pad and Text properties too)
        a = self._long()
        getattr(self.ax, "set_%slabel" % a)(label, loc=loc, labelpad=labelpad, **kw)
        if labelpad is not None and a == "x":
            self.ax._opts["xlabel_pad"] += self._label_shift

    def set_ticks(self, ticks, labels=None, **kw):
        # (on the long axis, minor=True its minor ticks, the major ones kept, as matplotlib's; the view widened to take
        # them in, as Axis.set_ticks does)
        import numpy as np
        if np.ndim(ticks) > 1:
            raise ValueError("'locs' must be 1D with shape (N,), but your input has shape %s" % (np.shape(ticks),))
        a, kw = self._long(), dict(kw)
        minor = bool(kw.pop("minor", False))
        strfmt = self.ax._opts.get(a + "tick_strfmt")
        if labels is not None and not minor:
            # (labels given: they replace format='s formatter, as matplotlib's FixedFormatter; ticks moved later keep
            # them, by value)
            for shared in self.ax._group(a):
                shared._opts.pop(a + "tick_strfmt", None)
        elif labels is None and strfmt is not None and not minor and not kw:
            # (format=: its formatter's labels of the values as given, their types kept ('{x:d}' of ints))
            from _graphics import _strfmt_labels
            labels = _strfmt_labels(strfmt, list(ticks))
        getattr(self.ax, "set_%sticks" % a)(ticks, labels, minor=minor, **kw)

    def set_ticklabels(self, labels, **kw):
        getattr(self.ax, "set_%sticklabels" % self._long())(labels, **{**kw, "minor": bool(kw.get("minor", False))})


_NO_MAPPABLE = ("No mappable was found to use for colorbar creation. First define a mappable such as an image "
                "(with imshow) or a contour set (with contourf).")


def _colorbar_range(lo, hi):
    """a norm's limits as matplotlib's colorbar leaves them: in order, and apart, by a tenth of each when they are the
    same (-0.1 to 0.1 for 0, and for limits that aren't finite).  It sets the low one first, so limits given the other
    way round are for a moment the same, and the low one stays a tenth lower"""
    def apart(lo, hi):
        big = max(abs(lo), abs(hi))
        if not (math.isfinite(lo) and math.isfinite(hi)) or big < 1e21 * 2.0 ** -1022:
            return -0.1, 0.1
        return (lo - 0.1 * abs(lo), hi + 0.1 * abs(hi)) if hi - lo <= big * 1e-15 else (lo, hi)
    if hi < lo:
        return apart(hi, hi)[0], apart(hi, lo)[1]
    return apart(lo, hi)


Colorbar.__module__ = "matplotlib.pyplot"  # (where it is read, plt.Colorbar)


def colorbar(fig, mappable, cax, ax, **kw):
    from matplotlib._axes_geometry import _extendfrac, checked_location
    if mappable is None:
        mappable = fig._gci()
        if mappable is None:
            raise RuntimeError(_NO_MAPPABLE)
    if not _is_contours(mappable) and not hasattr(mappable, "get_clim"):
        raise TypeError("colorbar() needs a mappable (an image, a contour set, a scatter colored by values, "
                        "a ScalarMappable), not %s" % type(mappable).__name__)
    # (extend=, a contour set's own over it, as matplotlib's Colorbar takes it: its triangular extensions, checked
    # first, as its _api.check_in_list)
    if _is_contours(mappable):
        # (a contour set's own, the keyword not read)
        extend = getattr(mappable, "extend", None) or "neither"
    else:
        extend = kw.get("extend")
        if extend is None:
            # (the colormap's, else a BoundaryNorm's own, as matplotlib's)
            cm = mappable.get_cmap() if hasattr(mappable, "get_cmap") else None
            extend = getattr(cm, "colorbar_extend", False)
            if extend is False:
                extend = getattr(getattr(mappable, "norm", None), "extend", "neither")
        if extend not in {"neither": 0, "both": 0, "min": 0, "max": 0}:
            raise ValueError("%r is not a valid value for extend. Supported values are 'neither', 'both', 'min', "
                             "'max'" % (extend,))
    g = None
    # (the current Axes kept current, as matplotlib's Figure.colorbar restores it with sca)
    current = fig.gca() if fig.axes else None
    if cax is None and ax is None and getattr(mappable, "_ax", None) is not None:
        ax = mappable._ax
    if cax is None:
        # room taken from the axes' right side, as matplotlib does
        # (a twin's (twinx) room its host's: both shrink, as matplotlib's twinned Axes)
        from matplotlib._axes_geometry import colorbar_geometry, root
        if ax is None and type(mappable).__name__ == "ScalarMappable":
            raise ValueError("Unable to determine Axes to steal space for Colorbar. Either provide the *cax* argument to "
                             "use as the Axes for the Colorbar, provide the *ax* argument to steal space from it, or add "
                             "*mappable* to an Axes.")
        parent = root(ax if ax is not None else fig.gca())
        # (on the figure its Axes is on, whichever was asked, as matplotlib's)
        fig = parent.figure
        current = fig.gca()
        # (get_position reports matplotlib's make_axes geometry: the
        # arguments kept, and the parent's box before any colorbar)
        g = colorbar_geometry(kw)
        from matplotlib._axes_geometry import _uses_grid as _grid_now
        kept = getattr(parent, "_grid_cell", None)
        if g["use_gridspec"] and getattr(parent, "_bounds", None) is not None and _grid_now(parent, False):
            # (a grid parent moved with set_position: a gridspec colorbar puts it back in its grid, as matplotlib's
            # make_axes_gridspec gives it a new subplot spec)
            parent._rect, parent._bounds, parent._grid_cell = kept[0], None, None
            parent.__dict__.pop("_bounds_cbs", None)
            if kept[1]:
                parent._opts["exact"] = kept[1]
            else:
                parent._opts.pop("exact", None)
        if not g["use_gridspec"]:
            # (use_gridspec=False: placed once, in the parent's box as it is now, as matplotlib's make_axes)
            from matplotlib._axes_geometry import position as _position
            g["frozen"] = _position(parent, original=True)
        elif _grid_now(parent, False):
            # (its box taken from its cell as the grid is now, whatever one made with use_gridspec=False took of it, as
            # matplotlib's set_subplotspec)
            for o in getattr(parent, "_cbs", None) or ():
                if o.get("frozen") is not None:
                    o["released"] = True
            if getattr(parent, "_spec", None) is not None:
                from matplotlib.gridspec import _put
                _put(parent, parent._spec.get_position(fig))
                g["cell"] = parent._spec_box
        fx, fy, fw, fh = parent._rect
        if getattr(parent, "_cb_rect", None) is None:
            parent._cb_rect = parent._rect
        if g["location"] in ("bottom", "top"):
            # (below or above the Axes, as matplotlib's make_axes: the Axes' height less the colorbar's fraction and
            # pad, the colorbar placed by its geometry)
            room = fh * (g["fraction"] + g["pad"])
            parent._rect = (fx, fy if g["location"] == "bottom" else fy + room, fw, fh - room)
            cax = Axes(fig, _Cell((fx, fy + fh - fh * g["fraction"] if g["location"] == "bottom" else fy, fw, fh * g["fraction"])))
            # (the colorbar drawn where matplotlib's geometry puts it; above, its ticks and label above it)
            cax._cb_exact = True
            if g["location"] == "top":
                cax._opts["xaxis_side"] = "top"
        elif g["location"] == "left":
            # (left of the Axes, as matplotlib's make_axes: the Axes' width less the colorbar's fraction and pad, the
            # colorbar drawn where its geometry puts it, its ticks and label on its left)
            room = fw * (g["fraction"] + g["pad"])
            parent._rect = (fx + room, fy, fw - room, fh)
            cax = Axes(fig, _Cell((fx, fy, fw * g["fraction"], fh)))
            cax._cb_exact = cax._cb_left = True
        else:
            # (right of the Axes, as matplotlib's make_axes: the Axes' width less the colorbar's fraction and pad, the
            # colorbar drawn where its geometry puts it)
            room = fw * (g["fraction"] + g["pad"])
            parent._rect = (fx, fy, fw - room, fh)
            cax = Axes(fig, _Cell((fx + fw - fw * g["fraction"], fy, fw * g["fraction"], fh)))
            cax._cb_exact = True
        # (a horizontal one's panel exactly its box, as a 3-D Axes' colorbar's)
        cax._opts["exact"] = parent._opts.get("exact", False) or getattr(cax, "_cb_exact", False)
        if getattr(parent, "name", None) == "3d":
            # (a 3-D Axes is placed as matplotlib places it: its colorbar too)
            cax._opts["exact"] = cax._cb_exact = True
        parent._cbs = getattr(parent, "_cbs", []) + [g]
        cax._cb_of = (parent, len(parent._cbs) - 1)
        if g["panchor"] is not False and getattr(parent, "name", None) != "3d":
            parent.set_anchor(g["panchor"])
        if getattr(parent, "name", None) != "3d":
            # (a 2-D Axes drawn in the box matplotlib's geometry leaves it: _placed; a 3-D one keeps its own square,
            # its _draw_rect)
            parent._cb_box = True
        fig.axes.append(cax)
    if kw.get("spacing", "uniform") not in ("uniform", "proportional"):
        raise ValueError("%r is not a valid value for spacing. Supported values are 'uniform', 'proportional'"
                         % (kw["spacing"],))
    # (an Axes made for it has its ticks and label at its location, whatever ticklocation says; an Axes given at
    # ticklocation, else location, as matplotlib's)
    location, orientation, side = kw.get("location"), kw.get("orientation"), kw.get("ticklocation", "auto")
    if g is None:
        checked_location(location, orientation)
        if side not in ("auto", "left", "right", "top", "bottom"):
            raise ValueError("%r is not a valid value for ticklocation. Supported values are 'auto', 'left', 'right', "
                             "'top', 'bottom'" % (side,))
        along = None if location is None else "horizontal" if location in ("bottom", "top") else "vertical"
        if along is not None and orientation is not None and along != orientation:
            raise TypeError("location and orientation are mutually exclusive")
        orientation = orientation or along or "vertical"
        if side == "auto":
            side = location or ("bottom" if orientation == "horizontal" else "right")
        sides = ("top", "bottom") if orientation == "horizontal" else ("left", "right")
        if side not in sides:
            raise ValueError("%r is not a valid value for position. Supported values are %r, %r" % ((side,) + sides))
    else:
        side = g["location"]
        orientation = "horizontal" if side in ("bottom", "top") else "vertical"
    cax._opts.pop("xaxis_side", None)
    if side == "top":
        cax._opts["xaxis_side"] = "top"
    # (its mappable's changes followed from now on, as matplotlib's; an explicit cax's earlier bar follows no more)
    old = cax.__dict__.get("_colorbar_of")
    if old is not None:
        old[0].callbacks.disconnect(old[1])
        cax._colorbar_of = None
    cb = Colorbar(mappable, cax, orientation, kw.get("boundaries"), kw.get("values"), kw.get("spacing", "uniform"), extend,
                  _extendfrac(kw.get("extendfrac")), g)
    if isinstance(mappable, _Mappable):
        mappable.colorbar = cb
        cax._colorbar_of = (mappable, mappable.callbacks.connect("changed", cb.update_normal))
    cb.ticklocation = side
    if side == "left":
        cax._opts["yaxis_side"] = "left"
    # (its label always set, "" unless given (None, False, 0 too), an explicit cax's earlier one replaced, as
    # matplotlib's)
    cb.set_label(kw.get("label", ""))
    cb._reset_ticks()
    # (format=, a string: its labels for the long axis's ticks, the locator's or those set, as matplotlib's
    # FormatStrFormatter or StrMethodFormatter; none, an explicit cax's earlier one dropped; on every Axes sharing the
    # axis, as matplotlib's shared formatter)
    if kw.get("format") is not None and not isinstance(kw["format"], str):
        raise NotImplementedError("colorbar(format=%r): only a format string is supported by Sagebrush's matplotlib"
                                  % (kw["format"],))
    if kw.get("format") is not None:
        for shared in cax._group(cb._long()):
            shared._opts[cb._long() + "tick_strfmt"] = kw["format"]
    cb._default_ticks(True, kw.get("ticks"))
    if current is not None:
        fig._ca = (current, len(fig.axes))
    return cb
