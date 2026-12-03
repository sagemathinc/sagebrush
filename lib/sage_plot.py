"""Sage's 2D plotting API: composable Graphics objects, rendered by _graphics.

    plot(sin(x^2), (x, 0, 2*pi), color='red') + point((1, 0), size=30)

Graphics keep their primitives and data; they display as SVG in the
notebook and save to .svg files.
"""

import math
from _graphics import _raw_float
from _graphics import (InlineFigure as _InlineFigure, Panel, Line, Points, Polygon, Rects, Text, Arrow, render_svg, render_frame,
                       render_animation, adaptive_sample, show as _show, save_svg, save_figure, TAB10, describe_svg)

__all__ = ["Graphics", "plot", "parametric_plot", "polar_plot", "list_plot", "line", "line2d",
           "point", "points", "point2d", "text", "polygon", "polygon2d", "circle", "disk",
           "arrow", "arrow2d", "bar_chart", "show", "graphics_array", "animate", "Animation"]

# Options of a whole picture (the rest belong to its primitives).
GRAPHICS_OPTIONS = {"title", "axes_labels", "xmin", "xmax", "ymin", "ymax", "aspect_ratio",
                    "gridlines", "frame", "axes", "legend_loc", "figsize", "scale", "ticks",
                    "tick_formatter", "fontsize", "show_legend", "dpi", "transparent", "fit_aspect",
                    "axes_pad", "flip_x", "flip_y", "fig_tight"}


def _split(options):
    g = {k: v for k, v in options.items() if k in GRAPHICS_OPTIONS}
    p = {k: v for k, v in options.items() if k not in GRAPHICS_OPTIONS}
    return g, p


def _aspect_figsize(r):
    """A figure size (inches) whose plot area has the shape of data r times
    as wide as high, plus room for tick labels: the picture Sage saves, its
    6.4 x 4.8 figure cropped to the plot (so never wider than 6.4: a wide
    one keeps that width and loses height; a very tall one is narrow, its
    width mostly the tick labels' room, as Sage's)."""
    h = 4.6
    w = (h - 0.5) * r + 0.75
    if w > 6.4:
        w = 6.4
        h = (w - 0.75) / r + 0.5
    return (w, h)


def _label(s):
    # (a label, title or text as given: its $...$ parts are typeset when it
    # is drawn, the rest stays as written, as Sage shows them through
    # matplotlib; '\\pi(x)' without dollars is those six characters there too)
    return str(s)


class Graphics(_InlineFigure):
    """A 2D picture: primitives plus options.  Add them with +.

    EXAMPLES::

        sage: G = plot(sin(x), (x, 0, pi)) + point((pi/2, 1)); G
        Graphics object consisting of 2 graphics primitives
        sage: len(G)
        2
    """

    def __init__(self, primitives=None, **options):
        self._primitives = list(primitives or [])
        self._options = {}
        # (what the setters axes() and axes_labels() set: their getters read
        # only this, as Sage's; a constructor's axes=, axes_labels= and
        # xmin= are options for show())
        self._getters = {}
        self._extra = {}
        self._set(options)

    def _set(self, options):
        for k, v in options.items():
            self._options[k] = v

    def __add__(self, other):
        if isinstance(other, (int, float)) and other == 0:
            return self
        if not isinstance(other, Graphics):
            return NotImplemented
        g = Graphics(self._primitives + other._primitives)
        g._options = dict(self._options)
        g._options.update(other._options)
        # (what the setters set isn't carried into a sum, as Sage's)
        # (as Sage: the larger of the aspect ratios given, a float)
        # (an aspect ratio of 0 counts as none given, as Sage's sum)
        ars = [float(a) for a in (self.aspect_ratio(), other.aspect_ratio()) if a not in (None, "automatic") and a]
        if ars:
            g._options["aspect_ratio"] = max(ars)
        else:
            g._options.pop("aspect_ratio", None)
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
        n = len(self._primitives)
        return "Graphics object consisting of %d graphics primitive%s" % (n, "" if n == 1 else "s")

    # --- options
    def set_aspect_ratio(self, ratio):
        """Set the aspect ratio ('automatic' or a number).

        EXAMPLES::

            sage: G = circle((0, 0), 1); G.set_aspect_ratio(1); G.aspect_ratio()
            1.0
        """
        self._options["aspect_ratio"] = ratio if isinstance(ratio, str) else float(ratio)

    def aspect_ratio(self):
        """The aspect ratio.

        EXAMPLES::

            sage: plot(x^2, (x, 0, 1)).aspect_ratio()
            'automatic'
        """
        return self._options.get("aspect_ratio", "automatic")

    def axes_labels(self, l=None):
        """Set the axes labels (a pair of strings), or get them.

        EXAMPLES::

            sage: G = plot(x, (x, 0, 1)); G.axes_labels(['x', 'y']); G.axes_labels()
            ('x', 'y')
        """
        if l is None:
            return self._getters.get("axes_labels")
        # (as Sage: a list or tuple of two)
        if not isinstance(l, (list, tuple)):
            raise TypeError("l must be a list or tuple")
        if len(l) != 2:
            raise ValueError("l must have length 2")
        self._options["axes_labels"] = self._getters["axes_labels"] = tuple(l)

    def axes(self, show=None):
        """Show the axes (or not), or say whether they are shown.

        EXAMPLES::

            sage: G = plot(x, (x, 0, 1)); G.axes(False); G.axes()
            False
        """
        if show is None:
            return self._getters.get("axes", True)
        self._options["axes"] = self._getters["axes"] = bool(show)

    def set_axes_range(self, xmin=None, xmax=None, ymin=None, ymax=None):
        """Set the ranges of the axes.

        EXAMPLES::

            sage: G = plot(x, (x, 0, 1)); G.set_axes_range(xmin=-1, ymax=2); G.get_axes_range()
            {'xmax': 1.0, 'xmin': -1.0, 'ymax': 2.0, 'ymin': 0.0}
        """
        # (kept apart from the plot's options: a sum of graphics does not
        # carry it, as Sage)
        r = self.__dict__.setdefault("_axes_range", {})
        for k, v in (("xmin", xmin), ("xmax", xmax), ("ymin", ymin), ("ymax", ymax)):
            if v is not None:
                r[k] = float(v)

    def axes_range(self, xmin=None, xmax=None, ymin=None, ymax=None):
        """Set the ranges of the axes (as set_axes_range; get_axes_range()
        reads them).

        EXAMPLES::

            sage: G = plot(x, (x, 0, 1)); G.axes_range(xmin=0, xmax=2); G.get_axes_range()
            {'xmax': 2.0, 'xmin': 0.0, 'ymax': 1.0, 'ymin': 0.0}
        """
        self.set_axes_range(xmin, xmax, ymin, ymax)

    def get_axes_range(self):
        """The ranges of the axes that were set.

        EXAMPLES::

            sage: G = plot(x, (x, 0, 1)); G.set_axes_range(xmin=-1, ymax=2); G.get_axes_range()
            {'xmax': 1.0, 'xmin': -1.0, 'ymax': 2.0, 'ymin': 0.0}
        """
        r = {k: float(v) for k, v in self.get_minmax_data().items()}
        ar = self.__dict__.get("_axes_range", {})
        for k in r:
            if k in ar:
                r[k] = ar[k]
        return r

    def _bound(self, k, v):
        # (Sage's xmin()/xmax()/ymin()/ymax(): the range set for the axes,
        # else the extent of the primitives; with a value, set it)
        if v is None:
            ar = self.__dict__.get("_axes_range", {})
            return ar[k] if k in ar else self.get_minmax_data()[k]
        self.set_axes_range(**{k: v})

    def xmin(self, xmin=None):
        """The left end of the x-axis, or set it.

        EXAMPLES::

            sage: G = line([(1, 2), (3, -4)]); G.xmin(), G.xmax(), G.ymin(), G.ymax()
            (1.0, 3.0, -4.0, 2.0)
            sage: G.xmin(-1); G.xmin(), G.get_minmax_data()['xmin']
            (-1.0, 1.0)
        """
        return self._bound("xmin", xmin)

    def xmax(self, xmax=None):
        """The right end of the x-axis, or set it (as xmin)."""
        return self._bound("xmax", xmax)

    def ymin(self, ymin=None):
        """The bottom of the y-axis, or set it (as xmin)."""
        return self._bound("ymin", ymin)

    def ymax(self, ymax=None):
        """The top of the y-axis, or set it (as xmin)."""
        return self._bound("ymax", ymax)

    def get_minmax_data(self):
        """The extent of the primitives: {'xmin': ..., 'xmax': ..., 'ymin': ..., 'ymax': ...}.

        EXAMPLES::

            sage: line([(0, 0), (2, 3)]).get_minmax_data()
            {'xmax': 2.0, 'xmin': 0.0, 'ymax': 3.0, 'ymin': 0.0}
        """
        bb = Panel(self._primitives).data_bbox()
        lines = [q._minmax() for q in self._primitives if isinstance(q, Line)]
        if any(lines):
            # (a line's extent is Sage's, its infinities and NaNs included;
            # the primitives' extents are combined in their order, as Sage's
            # min and max are)
            boxes = [b for b in ((q._minmax() if isinstance(q, Line) else q.bbox()) for q in self._primitives) if b]
            bb = tuple(f(v for v in (b[i] for b in boxes) if v is not None) for i, f in enumerate((min, max, min, max)))
        if not bb:
            # (as Sage: an empty Graphics is -1..1, integers)
            return {"xmin": -1, "xmax": 1, "ymin": -1, "ymax": 1}
        x0, x1, y0, y1 = bb
        # (as Sage: an extent of one value widens by 1 each way, a point's;
        # a NaN bound is the empty extent's -1..1)
        if x0 != x0 or x1 != x1:
            x0, x1 = -1, 1
        elif x0 == x1:
            x0, x1 = x0 - 1.0, x1 + 1.0
        if y0 != y0 or y1 != y1:
            y0, y1 = -1, 1
        elif y0 == y1:
            y0, y1 = y0 - 1.0, y1 + 1.0
        return {"xmin": x0, "xmax": x1, "ymin": y0, "ymax": y1}

    def options(self):
        """The options (title, axes labels, gridlines, ...).

        EXAMPLES::

            sage: plot(x, (x, 0, 1), title='t').options()['title']  # sagebrush only
            't'
        """
        return dict(self._options)

    # --- rendering
    def _panel(self, **extra):
        for q in self._primitives:
            if getattr(q, "_sage_ignored", None):
                _ignoring(q)
        # (a non-None range option overrides the saved bound)
        saved = self.__dict__.get("_axes_range", {})
        o = dict(saved)
        o.update(self._options)
        o.update(extra)
        for k, v in saved.items():
            if o[k] is None:
                o[k] = v
        p = {}
        if o.get("axes_labels"):
            al = list(o["axes_labels"]) + [None, None]
            p["xlabel"] = _label(al[0]) if al[0] else None
            p["ylabel"] = _label(al[1]) if al[1] else None
        for k in ("title", "xmin", "xmax", "ymin", "ymax", "aspect_ratio", "frame", "axes", "legend_loc", "fit_aspect"):
            # (axes=False under a frame: the frame keeps its ticks and labels, as
            # Sage draws it; only the axes through the origin go)
            if k == "axes" and o.get(k) is False and o.get("frame"):
                continue
            if o.get(k) is not None:
                p[k] = _label(o[k]) if k == "title" else o[k]
        if o.get("gridlines"):
            p["grid"] = True
        # (matrix_plot's: the first row at the top, and integer ticks)
        if o.get("flip_y"):
            p["yinvert"] = True
        if o.get("ticks_integer") and not o.get("ticks"):
            from sage_plot_fields import _int_ticks
            bb = Panel(self._primitives).data_bbox()
            if bb is not None and None not in bb:
                lims = [float(o[k]) if o.get(k) is not None else float(v) for k, v in zip(("xmin", "xmax", "ymin", "ymax"), bb)]
                p["xticks"], p["yticks"] = _int_ticks(lims[0], lims[1]), _int_ticks(lims[2], lims[3])
        if o.get("show_legend") is False:
            p["legend"] = False
        sc = o.get("scale")
        # (a scale is its name, or (name, base) or (name, xbase, ybase), as Sage's)
        bases = ()
        if isinstance(sc, (tuple, list)):
            if not 2 <= len(sc) <= 3:
                raise ValueError("If the input is a tuple, it must be of the form (scale, base) or (scale, basex, basey)")
            sc, bases = sc[0], tuple(sc[1:])
        if (sc is not None or bases) and sc not in ("linear", "loglog", "semilogx", "semilogy"):
            raise ValueError("The scale must be one of 'linear', 'loglog', 'semilogx' or 'semilogy' -- got '%s'" % (sc,))
        if any(float(v) <= 1 for v in bases):
            raise ValueError("The base of the logarithm must be greater than 1")
        if sc in ("loglog", "semilogx", "semilogy"):
            p["log_power_limits"] = True
        if sc in ("loglog", "semilogx"):
            p["xscale"] = "log"
            if bases:
                p["xbase"] = float(bases[0])
        if sc in ("loglog", "semilogy"):
            p["yscale"] = "log"
            if bases:
                p["ybase"] = float(bases[-1] if sc == "semilogy" or len(bases) > 1 else bases[0])
        # (Sage's axes_pad, 0.02 by default: each linear axis's range, given
        # or the data's, widened by that fraction of it each way)
        pad = o.get("axes_pad")
        pad = 0.02 if pad is None else float(pad)
        mm = self.get_minmax_data()
        for a in ("x", "y"):
            lower, upper = a + "min", a + "max"
            if p.get(a + "scale") == "log":
                lo, hi = p.get(lower), p.get(upper)
            else:
                lo, hi = o.get(lower), o.get(upper)
                lo = mm[lower] if lo is None else lo
                hi = mm[upper] if hi is None else hi
                if lo is not None and hi is not None:
                    lo, hi = float(lo), float(hi)
                    d = (hi - lo) * pad
                    lo, hi = lo - d, hi + d
                    p[lower], p[upper] = lo, hi
            if any(v is not None and not math.isfinite(float(v)) for v in (lo, hi)):
                raise ValueError("Axis limits cannot be NaN or Inf")
        if o.get("flip_x"):
            p["xinvert"] = True
        if o.get("flip_y"):
            p["yinvert"] = True
        ar = o.get("aspect_ratio")
        if ar not in (None, "automatic") and not o.get("fit_aspect") and o.get("scale") is None:
            # (a numeric aspect ratio keeps the data's ranges and gives the
            # plot area their shape, matplotlib's adjustable='box', as Sage
            # draws it, cropped to the drawing: the ranges were widened to
            # the 640 x 480 canvas instead, a Riemann sum's 0..2 drawn from
            # -1.5 to 3.5)
            # (the padded ranges above)
            bb = tuple(p.get(k) for k in ("xmin", "xmax", "ymin", "ymax"))
            if None not in bb:
                xa, xb, ya, yb = bb
                if xb > xa and yb > ya:
                    p.update(xmin=xa, xmax=xb, ymin=ya, ymax=yb, fit_aspect=True)
                    if o.get("figsize") is None:
                        o["figsize"] = _aspect_figsize((xb - xa) / ((yb - ya) * float(ar)))
        fs = o.get("figsize", (6.4, 4.8))
        if isinstance(fs, (int, float)):
            fs = (fs, fs * 0.75)
        size = (float(fs[0]) * 100, float(fs[1]) * 100)
        panel = Panel(self._primitives, **p)
        t = o.get("ticks")
        if t:
            ranges = None
            for i, spec in enumerate((list(t) + [None, None])[:2]):
                if spec is None:
                    continue
                axis = "xy"[i]
                lo, hi = p.get(axis + "min"), p.get(axis + "max")
                # Numeric log ticks cover the expanded range in draw order.
                if p.get(axis + "scale") == "log" and not isinstance(spec, (list, tuple)):
                    if ranges is None:
                        ranges = panel.ranges(*size)
                    bounds = ranges[2 * i:2 * i + 2]
                    spec = float(spec)
                    # Keep rejecting negative steps on descending axes.
                    lo, hi = bounds if spec > 0 else sorted(bounds)
                panel.options[axis + "ticks"] = _ticks(spec, lo, hi, self, i)
        return panel, size

    def _svg(self, **options):
        panel, (w, h) = self._panel(**options)
        cb = next((q._colorbar for q in self._primitives if getattr(q, "_colorbar", None)), None)
        if cb is not None:
            # (matrix_plot's colorbar=True: the colormap from vmin to vmax in
            # its own axes at the right, as pyplot's colorbar places it)
            import numpy as np
            from _graphics import Image, image_rgba, png_url
            cmap, lo, hi = cb
            if not hi > lo:
                lo, hi = lo - 0.5, hi + 0.5
            px = image_rgba(np.linspace(hi, lo, 256).reshape(256, 1), cmap, lo, hi)
            bar = Panel([Image(png_url(px), 0.0, 1.0, lo, hi, first_row_y=hi, what="colorbar")],
                        xmin=0.0, xmax=1.0, ymin=lo, ymax=hi, margins=0, xticks=[], yaxis_side="right", frame=True)
            return render_svg([(panel, (0, 0, 0.82, 1)), (bar, (0.85, 0.05, 0.04, 0.9))], w, h)
        return render_svg([(panel, (0, 0, 1, 1))], w, h)

    def _sagebrush_svg_(self):
        return self._svg()

    def _sagebrush_png_(self, scale):
        # (shown as a PNG: at the dpi and transparency given, as Sage's; drawn
        # at scale times its pixels, for a sharp screen, shown at figsize*dpi)
        import _graphics
        svg = self._sagebrush_svg_()
        w, h = _graphics.svg_size(svg)
        dpi = float(self._options.get("dpi") or 100)
        png = _graphics.svg_png(svg, dpi * scale, bool(self._options.get("transparent")))
        return png, (float(w) * dpi / 100, float(h) * dpi / 100)

    def description(self):
        """What the picture shows, in words (also its SVG's accessible name).

        EXAMPLES::

            sage: print(plot(sin(x), (x, 0, 2*pi)).description())  # random
        """
        return describe_svg(self._svg())

    def show(self, **options):
        """Show the graphics (an SVG in the notebook).

        EXAMPLES::

            sage: plot(sin(x), (x, 0, 1)).show()  # random

        Its axes are Sage's: each linear range widened by axes_pad (0.02 by
        default) of it each way, a saved or given range too; flip_x and
        flip_y invert them; scale=('semilogx', 2) is a base-2 log axis::

            sage: G = line([(0, 0), (1, 1)])
            sage: 'data-xr="-0.02 1.02" data-yr="-0.02 1.02"' in G._svg()  # sagebrush only
            True
            sage: G.set_axes_range(xmin=-4)
            sage: 'data-xr="-4.1 1.1" data-yr="-0.02 1.02"' in G._with_options({'title': 'MARK'})._svg()  # sagebrush only
            True
            sage: 'data-xr="1.0 -4.0" data-yr="0.0 1.0"' in G._with_options({'flip_x': True, 'axes_pad': 0})._svg()  # sagebrush only
            True
            sage: 'data-xr="-4.5 1.5" data-yr="-0.1 1.1"' in G._with_options({'axes_pad': .1})._svg()  # sagebrush only
            True
            sage: svg = line([(1, 1), (8, 2)])._with_options({'scale': ('semilogx', 2)})._svg()
            sage: 'data-xlog="1"' in svg, '>2<tspan' in svg, '>10<tspan' in svg  # sagebrush only
            (True, True, False)
            sage: 'data-xr="-0.04 2.04" data-yr="-0.04 2.04"' in point((1, 1))._svg()  # sagebrush only
            True

        A range given to show() wins over the saved one; numeric ticks cover
        the padded axes; a scale is Sage's names and forms, and a log base is
        labeled at full precision::

            sage: H = line([(0, 0), (1, 1)]); H.set_axes_range(xmin=-4)
            sage: 'data-xr="-2.06 1.06"' in H._with_options({'xmin': -2})._svg()  # sagebrush only
            True
            sage: svg = line([(0, 0), (1, 1)])._with_options({'axes_pad': .5, 'ticks': (.25, .25)})._svg()
            sage: '>-0.5<' in svg, '>1.5<' in svg  # sagebrush only
            (True, True)
            sage: line([(1, 1), (2, 2)])._with_options({'scale': ('invalid', 2)})._svg()
            Traceback (most recent call last):
            ...
            ValueError: The scale must be one of 'linear', 'loglog', 'semilogx' or 'semilogy' -- got 'invalid'
            sage: line([(1, 1), (2, 2)])._with_options({'scale': ('semilogx', 2, 3, 4)})._svg()
            Traceback (most recent call last):
            ...
            ValueError: If the input is a tuple, it must be of the form (scale, base) or (scale, basex, basey)
            sage: '>1.000000001<tspan' in line([(1, 1), (10, 2)])._with_options({'axes_pad': 0, 'scale': ('semilogx', 1 + 1e-9)})._svg()  # sagebrush only
            True

        A base must be greater than 1, as Sage's; one near 1 has its ticks
        thinned to about a dozen, as matplotlib's::

            sage: line([(1, 1), (10, 2)])._with_options({'scale': ('semilogx', 1)})._svg()
            Traceback (most recent call last):
            ...
            ValueError: The base of the logarithm must be greater than 1
            sage: svg = line([(1, 1), (10, 2)])._with_options({'scale': ('semilogx', 1 + 1e-9)})._svg()
            sage: 0 < svg.count('font-size="70%"') <= 13  # sagebrush only
            True

        Shown as a PNG, it has the dpi and transparency given, as Sage's (drawn
        at twice its pixels for a sharp screen, shown at figsize*dpi)::

            sage: G = line([(0, 0), (1, 1)])._with_options(dict(figsize=(2, 1), dpi=50, transparent=True, axes=False))
            sage: png, size = G._sagebrush_png_(1); size, int.from_bytes(png[16:20], 'big'), int.from_bytes(png[20:24], 'big')  # sagebrush only
            ((100.0, 50.0), 100, 50)
            sage: import zlib; i = png.index(b'IDAT'); n = int.from_bytes(png[i - 4:i], 'big')
            sage: png[25], zlib.decompressobj().decompress(png[i + 4:i + 4 + n])[4]  # RGBA; the corner's alpha  # sagebrush only
            (6, 0)

        A numeric ticks= step needs room for two full intervals. Its count
        is admitted against the memory::

            sage: G = line([(0, 0), (1, 1)])
            sage: from sage_plot import _ticks  # sagebrush only
            sage: _ticks(0.25, 0, 1, G, 0)  # sagebrush only
            [0.0, 0.25, 0.5, 0.75, 1.0]
            sage: _ticks(0, 0, 1, G, 0)  # sagebrush only
            Traceback (most recent call last):
            ...
            ZeroDivisionError: division by zero
            sage: _ticks(-1, 0, 1, G, 0)  # sagebrush only
            Traceback (most recent call last):
            ...
            ValueError: Expand the range of the independent variable to allow two multiples of your tick locator (option `ticks`).
            sage: len(_ticks(1.5469044133444833e-48, -1.025982731756525e-28, -1.0259827317565247e-28, G, 0))  # sagebrush only
            8193
            sage: try:  # sagebrush only
            ....:     _ticks(1e-300, 0, 1, G, 0)
            ....: except MemoryError as e:
            ....:     print(type(e).__name__)
            SagebrushMemoryError
        """
        _show(self._with_options(options), "plot")

    def _with_options(self, options):
        """The graphics show(**options) draws: self with the options added,
        keeping the range set_axes_range saved (which a sum doesn't carry).

        """
        g = self
        if options:
            g = self + Graphics()
            g._set(options)
            if "_axes_range" in self.__dict__:
                g._axes_range = dict(self._axes_range)
        return g

    def save(self, filename, **options):
        """Save the graphics to a file: SVG for a .svg name, PNG for .png
        (figsize inches at dpi pixels per inch: 640 x 480 by default; Sage
        crops its PNG to the drawing, so its sizes are a little smaller).
        transparent=True leaves a PNG's background transparent.

        EXAMPLES::

            sage: import os, tempfile; d = tempfile.mkdtemp()
            sage: G = plot(sin(x), (x, 0, 1), axes_labels=['$x$', '$\\sin(x)$'])
            sage: G.save(os.path.join(d, 'sin.png')); open(os.path.join(d, 'sin.png'), 'rb').read(4)
            b'\\x89PNG'
            sage: G.save(os.path.join(d, 'sin.jpg'))
            Traceback (most recent call last):
            ...
            ValueError: allowed file extensions for images are '.eps', '.pdf', '.pgf', '.png', '.ps', '.sobj', '.svg'!
        """
        dpi = options.pop("dpi", self._options.get("dpi"))
        transparent = options.pop("transparent", self._options.get("transparent", False))
        if str(filename).lower().endswith(".png"):
            # (the size and dpi checked before the picture is drawn at them)
            import _png
            fs = options.get("figsize", self._options.get("figsize", (6.4, 4.8)))
            if isinstance(fs, (int, float)):
                fs = (fs, fs * 0.75)
            _png.check_size(fs[0], fs[1], 100 if dpi is None else dpi)
        save_figure(self._svg(**options), filename, dpi, transparent)

    def plot(self):
        """The graphics itself (so that plot(G) works).

        EXAMPLES::

            sage: G = point((1, 1)); G.plot() is G
            True
        """
        return self


# (about the bytes one tick takes, its position and label: what a numeric
# tick step's ticks are admitted at)
_TICK_BYTES = 200


def _ticks(spec, lo, hi, g, axis):
    """The ticks of a ticks= entry: its positions, or every multiple of a
    numeric step in the axis's range. The range must fit two full intervals
    between multiples. The count is admitted before the ticks are made.
    """
    if isinstance(spec, (list, tuple)):
        return [float(v) for v in spec]
    step = float(spec)
    bb = g.get_minmax_data()
    a = float(lo) if lo is not None else (bb["xmin"] if axis == 0 else bb["ymin"])
    b = float(hi) if hi is not None else (bb["xmax"] if axis == 0 else bb["ymax"])
    # (a step of 0: the division's ZeroDivisionError, as Sage's)
    first, last = a / step, b / step
    if math.floor(last) - math.ceil(first) < 2:
        raise ValueError("Expand the range of the independent variable to allow two multiples of your tick locator (option `ticks`).")
    k = math.ceil(first - 1e-9)
    count = math.floor(last + 1e-9) - k + 1
    import _capacity
    need, allowance = count * _TICK_BYTES, _capacity.heap_figure() // 4
    if need > allowance:
        import _memguard
        raise _memguard.memory_guard("%d ticks" % count, need, allowance, "one list")
    # (exactly the admitted count of multiples: far from 0, consecutive k can
    # round to one product, so a test of k * step against b would run past it;
    # the loop polls Stop at its back edge, as every Python loop does)
    out = []
    for i in range(count):
        out.append((k + i) * step)
    return out


def _g(prim, gopts, **defaults):
    for k, v in defaults.items():
        gopts.setdefault(k, v)
    return Graphics([prim], **gopts)


def _color(p, default="blue"):
    return p.pop("color", p.pop("rgbcolor", default))


def _line_options(p, default_color="blue"):
    o = {"color": _color(p, default_color), "thickness": p.pop("thickness", p.pop("linewidth", 1.0)) * 1.5,
         "linestyle": p.pop("linestyle", "-"), "alpha": p.pop("alpha", None),
         "legend_label": p.pop("legend_label", None)}
    m = p.pop("marker", None)
    if m and m != "None":
        o["marker"] = m
        o["markersize"] = math.sqrt(p.pop("markersize", 20)) * 0.9
    return o


# ------------------------------------------------------------------ functions

def _samples(f):
    """Whether plot() samples f itself (a symbolic expression: its plot()
    method calls plot()), rather than leaving the picture to f's plot()."""
    from _sage_expr import Expression
    return isinstance(f, Expression)


def _callable(f):
    fast = getattr(f, "_fast_callable", None)
    if fast is not None:
        return fast()
    if callable(f):
        return f
    try:
        c = float(f)
    except TypeError:
        # (a complex constant: its real part if it is real, else every
        # point fails, as Sage plots it)
        z = complex(f)
        if z.imag:
            def c_fails(t):
                raise TypeError("unable to convert %r to float" % (z,))
            return c_fails
        c = z.real
    return lambda t: c


# (the errors a sampled function may raise and have its point left out, as
# in Sage; any other error propagates)
_PLOT_ERRORS = (ArithmeticError, TypeError, ValueError)


def _plot_raw(f, t):
    """f(t) as a float; a complex value fails (TypeError), as Sage's
    plot of a function with complex values draws nothing."""
    y = f(t)
    # (Python's complex only: NumPy's complex scalars convert by their real
    # part, as Sage's plot takes them)
    if type(y) is complex:
        raise TypeError("unable to convert %r to float" % (y,))
    if isinstance(y, complex):
        y = y.real  # (NumPy's float() of a complex scalar: its real part)
    return float(y)


def _plot_value(f, t):
    """f(t) as a float, None where it is not finite; f's errors propagate."""
    y = _plot_raw(f, t)
    return y if math.isfinite(y) else None


def _plot_jitter():
    """The randomize option's random number in [0, 1): Sagebrush's random()
    (Python's, seeded by set_random_seed), the one place to change it."""
    import random as _random
    return _random.random()


# (about the bytes one sample takes, [t, y] in its list: what a plot's samples
# are admitted at)
_SAMPLE_BYTES = 100


def _admit_samples(count):
    """Admit count samples against a quarter of the heap figure (the memory
    guards' allowance for one list): plot_points and adaptive_recursion are
    the user's, and refinement can double the samples at each level."""
    import _capacity
    need, limit = count * _SAMPLE_BYTES, _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard("%d plot samples" % count, need, limit, "one list")


def _sample(f, a, b, plot_points, tolerance, recursion, randomize, extra=()):
    """Sage's samples of f over [a, b]: a list of [t, y] (y None where f
    fails or is not finite).

    The points are a + i*delta, delta = (b - a)/(plot_points - 1), the
    interior ones each moved by (random() - 1/2)*delta when randomize is
    true (random() is Sagebrush's, seeded by set_random_seed, whose stream
    differs from Sage's), with the points extra.  Where f raises at an end point, it is tried again
    delta/100, 2*delta/100, ..., 98*delta/100 inside it.  Each interval whose
    ends are both finite gets its midpoint where the midpoint's value differs
    from the mean of the ends' by more than tolerance*delta, recursively, to
    recursion levels; a midpoint where f fails is kept (and splits the curve).
    Fewer than 2 points are the two ends, as in Sage.  The samples are
    admitted as they grow (_admit_samples), every 2^16 midpoints.
    """
    n = max(2, int(plot_points))
    _admit_samples(n + len(extra))
    delta = (b - a) / (n - 1)
    ts = [[a + i * delta, 0] for i in range(n)]
    ts[0][1], ts[-1][1] = -1, 1
    if randomize:
        for i in range(1, n - 1):
            ts[i][0] += (_plot_jitter() - 0.5) * delta
    ts += [[e, 0] for e in extra]
    ts.sort(key=lambda q: q[0])

    def ev(t):
        try:
            return _plot_value(f, t)
        except _PLOT_ERRORS:
            return False

    data = []
    for t, end in ts:
        y = ev(t)
        if y is False and end:
            # (an end point where f raises: tried again just inside it; the
            # value found is kept even if it is not finite, as Sage keeps it)
            for j in range(1, 99):
                tj = t - end * delta * j / 100
                try:
                    y = _plot_raw(f, tj)
                except _PLOT_ERRORS:
                    continue
                t = tj
                break
        data.append([t, None if y is False else y])

    count = [n + len(extra)]

    def refine(p, q, level):
        if level >= recursion:
            return []
        count[0] += 1
        if not count[0] & 0xFFFF:
            _admit_samples(count[0])
        m = [(p[0] + q[0]) / 2, None]
        y = ev(m[0])
        if y is False or y is None:
            return [m]
        m[1] = y
        if abs((p[1] + q[1]) / 2 - y) > tolerance * delta:
            return refine(p, m, level + 1) + [m] + refine(m, q, level + 1)
        return []

    out = data[:1]
    for p, q in zip(data, data[1:]):
        if p[1] is not None and q[1] is not None and math.isfinite(p[1]) and math.isfinite(q[1]):
            out += refine(p, q, 0)
        out.append(q)
    return out


def _pieces(data, exclude, poles=False):
    """Sage's curve over the samples data, [(t, x, y), ...] with the points
    where the function failed left out and their t in exclude: a list of
    pieces, each a list of points or a pole's (x0, x1, y0, y1).

    One pass over the intervals with the excluded values in order: an
    interval t0 < e <= t1 for the next excluded e drops both its points and
    splits the curve there (an e no interval contains holds up the ones after
    it, as in Sage).  With poles, so does an interval where y changes sign
    and the segment is within 1e-4 radians of vertical; poles == 'show' adds
    the pole's dashed segment.
    """
    exclude = sorted(exclude)
    j = 0
    out, cur = [], list(data[:1])
    for p, q in zip(data, data[1:]):
        cut = pole = False
        if j < len(exclude) and p[0] < exclude[j] <= q[0]:
            j += 1
            cut = True
        elif poles and ((p[2] > 0 and q[2] < 0) or (p[2] < 0 and q[2] > 0)) and \
                abs(math.atan2(abs(q[2] - p[2]), q[1] - p[1]) - math.pi / 2) < 1e-4:
            cut = pole = True
        if not cut:
            cur.append(q)
            continue
        if cur and cur[-1] is p:
            cur.pop()
        out.append(cur)
        if pole and poles == "show":
            out.append((p[1], q[1], p[2], q[2]))
        cur = []
    out.append(cur)
    return [c for c in out if c]


def _equation_roots(eq):
    """An exclude= equation's real solutions, as floats."""
    import sage_all
    vs = eq.variables() if hasattr(eq, "variables") else ()
    if not vs:
        return [float(eq.rhs())]
    out = []
    for sol in sage_all.solve(eq, vs[0]):
        try:
            out.append(float(sol.rhs()))
        except (TypeError, ValueError):
            continue  # (a complex solution: no cut)
    return out


def _sampled(f, a, b, p, log=False, y_of=None):
    """plot()'s samples of f over [a, b] with the options p (popped): the
    points where f is finite, [(t, x, y)], and the t to split the curve at
    (the excluded ones and those where f failed).  log: sampled in log t (the
    'semilogx' and 'loglog' scales); y_of: the parametric plot's second
    function, at each such t (its errors propagate, as in Sage)."""
    n = p.pop("plot_points", 200)
    tolerance = p.pop("adaptive_tolerance", 0.01)
    recursion = p.pop("adaptive_recursion", 5)
    randomize = p.pop("randomize", True)
    exclude = p.pop("exclude", None)
    if exclude is None:
        exclude = []
    elif hasattr(exclude, "rhs") and hasattr(exclude, "lhs"):
        # (an equation: its real solutions in its variable, as Sage's
        # exclude=2*x == 1 cuts at 1/2)
        exclude = _equation_roots(exclude)
    elif isinstance(exclude, (list, tuple)):
        exclude = [float(e) for e in exclude]
    else:
        raise ValueError("exclude needs to be a list of numbers or an equation")
    # (each excluded e is sampled at e - eps and e + eps, eps = (b - a)/1000)
    eps = 0.001 * (b - a)
    extra = [v for e in exclude for v in (e - eps, e + eps)]
    g = f
    if log:
        # (sampled in log x, the excluded points too, as Sage, which then
        # splits the curve at none of them)
        g = lambda t: f(math.exp(t))
        a, b = math.log(a), math.log(b)
        extra = [math.log(v) for v in extra if v > 0]
        # (and the excluded values compared with log t, as Sage's: exclude=[2]
        # on (1, 100) cuts between log t = 0.74 and 2.3)
    data = _sample(g, a, b, n, tolerance, recursion, randomize, extra)
    bad = [t for t, y in data if y is None]
    good = [(t, math.exp(t) if log else t, y) for t, y in data if y is not None]
    if y_of is not None:
        good = [(t, x, float(y_of(t))) for t, _, x in good]
    return good, bad + exclude, set(extra)


def _range(args, kw):
    """Sage's ways to give a range: (a, b), (x, a, b), a, b, or xmin=/xmax=."""
    if len(args) == 1 and isinstance(args[0], (tuple, list)):
        r = args[0]
        if len(r) == 3:
            return float(r[1]), float(r[2])
        if len(r) == 2:
            return float(r[0]), float(r[1])
    if len(args) == 2:
        return float(args[0]), float(args[1])
    if len(args) == 3:  # plot(f, x, a, b)
        return float(args[1]), float(args[2])
    if len(args) == 1:  # plot(f, x): the default range
        pass
    return float(kw.pop("xmin", -1)), float(kw.pop("xmax", 1))


def plot(f, *args, **options):
    """Plot a function (a Python callable or an expression in x) over a range.

    plot(sin(x), (x, 0, 2*pi)), plot(lambda t: t^2, -1, 1),
    plot([sin(x), cos(x)], (x, 0, 2*pi)), plot(f, 0, 1, fill='axis')

    EXAMPLES::

        sage: plot(sin(x), (x, 0, 2*pi))
        Graphics object consisting of 1 graphics primitive
        sage: plot(x^2, -1, 1, color='red', thickness=2)
        Graphics object consisting of 1 graphics primitive
        sage: plot([sin(x), cos(x)], (x, 0, pi))
        Graphics object consisting of 2 graphics primitives

    An object with a plot of its own (a graph, a polyhedron, a picture) is
    drawn by it, with the same arguments, as in Sage::

        sage: plot(graphs.CycleGraph(4))
        Graphics object consisting of 9 graphics primitives
        sage: str(plot(graphs.HouseGraph())) == str(graphs.HouseGraph().plot())
        True
        sage: C = graphs.CycleGraph(5)
        sage: str(plot(C, layout='circular', vertex_labels=False)) == str(C.plot(layout='circular', vertex_labels=False))
        True
        sage: plot(Polyhedron(vertices=[[0, 0], [1, 0], [0, 1]]))
        Graphics object consisting of 5 graphics primitives
        sage: G = point((1, 1)); plot(G) is G
        True

    Anything with a plot() of its own is drawn by it, even a callable,
    which is then never sampled; plain functions, lists of them and
    symbolic expressions and functions are sampled as before::

        sage: class Shape:
        ....:     def __call__(self, t):
        ....:         raise ValueError("a shape is not sampled")
        ....:     def plot(self, *args, **options):
        ....:         return args, sorted(options)
        sage: plot(Shape(), 1, 2, color='red')
        ((1, 2), ['color'])
        sage: plot([lambda t: t, lambda t: t^2], -1, 1)
        Graphics object consisting of 2 graphics primitives
        sage: plot((lambda t: t, lambda t: 1 - t), 0, 1)
        Graphics object consisting of 2 graphics primitives
        sage: f(x) = x^2
        sage: plot(f, (x, 0, 1)), plot(sin(x), (x, 0, 1))
        (Graphics object consisting of 1 graphics primitive, Graphics object consisting of 1 graphics primitive)

    The samples are Sage's: xmin + i*delta, refined where the curve bends by
    more than adaptive_tolerance*delta; the curve splits where the function
    fails or at an excluded point::

        sage: K = dict(plot_points=3, adaptive_recursion=0, randomize=False)
        sage: list(plot(lambda z: z, xmax=2, **K)[0].xdata)
        [-1.0, 0.5, 2.0]
        sage: list(plot(lambda z: z*z, (0, 2), plot_points=3, adaptive_recursion=1, adaptive_tolerance=.1, randomize=False)[0].xdata)
        [0.0, 0.5, 1.0, 1.5, 2.0]
        sage: [list(p.xdata) for p in plot(lambda z: z, (0, 1), exclude=[.5], **K)]
        [[0.0], [0.501, 1.0]]
        sage: len(plot(lambda z: 1/z, (-1, 1), **K)), len(plot(lambda z: z, (1, 0), **K))
        (0, 0)
        sage: list(plot(lambda z: z, (1, 100), scale='semilogx', **K)[0].xdata)
        [1.0, 10.000000000000002, 100.00000000000004]

    With randomize=True (the default) each interior sample moves by
    (random() - 1/2)*delta, as in Sage, but with Sagebrush's random(), whose
    stream differs from Sage's (Sage: 0.31979364098031554 here)::

        sage: set_random_seed(107); plot(lambda z: z, (0, 1), plot_points=3, adaptive_recursion=0)[0].xdata[1]  # sagebrush only
        0.3732409798346791

    Fewer than two points are the two ends, as in Sage; the samples are
    admitted against the memory as refinement adds them::

        sage: list(plot(lambda z: z, (0, 1), plot_points=1, adaptive_recursion=0)[0].xdata)
        [0.0, 1.0]
        sage: def refused(**kw):
        ....:     try:
        ....:         plot(sin, (0, 1000), **kw)
        ....:     except MemoryError as e:
        ....:         return type(e).__name__
        sage: refused(plot_points=10^12)  # sagebrush only
        'SagebrushMemoryError'
        sage: import _capacity; h = _capacity.heap_figure
        sage: _capacity.heap_figure = lambda: 4 * 100 * 70000
        sage: refused(adaptive_recursion=30, adaptive_tolerance=0)  # sagebrush only
        'SagebrushMemoryError'
        sage: _capacity.heap_figure = h
    """
    # (a symbolic expression's own plot() is this function, so it is
    # sampled here, not dispatched back)
    own = getattr(f, "plot", None)
    if own is not None and callable(own) and not _samples(f):
        return own(*args, **options)
    if isinstance(f, (list, tuple)):
        g = Graphics()
        colors = options.pop("color", None)
        labels = options.pop("legend_label", None)
        for i, fi in enumerate(f):
            o = dict(options)
            o["color"] = colors[i] if isinstance(colors, (list, tuple)) else (colors or TAB10[i % 10])
            if isinstance(labels, (list, tuple)):
                o["legend_label"] = labels[i]
            g = g + plot(fi, *args, **o)
        return g
    gopts, p = _split(options)
    if ("xmin" in options or "xmax" in options) and not args:
        a, b = float(gopts.pop("xmin", -1)), float(gopts.pop("xmax", 1))
    else:
        a, b = _range(args, p)
    if a == b:
        raise ValueError("plot start point and end point must be different")
    if a > b:
        # (Sage samples nothing over a reversed range)
        return Graphics([], **gopts)
    fn = _callable(f)
    good, cuts, extra = _sampled(fn, a, b, p, log=gopts.get("scale") in ("semilogx", "loglog"))
    pieces = _pieces(good, cuts, p.pop("detect_poles", False))
    fill = p.pop("fill", None)
    fillcolor = p.pop("fillcolor", None)
    fillalpha = p.pop("fillalpha", 0.5)
    lo = _line_options(p)
    prims = []
    if fill is not None and fill is not False and good:
        # (Sage's fill: the samples, from the base at the first x to the base
        # at the last; with a function, its values back along the samples but
        # an excluded point's two neighbours; fill=0 is the zero line)
        pts = [(x, y) for _, x, y in good]
        if callable(fill) or hasattr(fill, "_fast_callable"):
            fb = _callable(fill)
            poly = [(x, float(fb(x))) for t, x, _ in good if t not in extra][::-1] + pts
        else:
            ys = [y for _, y in pts]
            base = 0.0 if fill in (True, "axis") else min(ys) if fill == "min" else max(ys) if fill == "max" else float(fill)
            poly = [(pts[0][0], base)] + pts + [(pts[-1][0], base)]
        prims.append(Polygon([q[0] for q in poly], [q[1] for q in poly],
                             color=fillcolor or lo["color"], alpha=fillalpha))
    prims += _piece_lines(pieces, lo)
    return Graphics(prims, **gopts)


def _piece_lines(pieces, lo):
    """The curve's lines (and its poles' dashed segments, Sage's light gray);
    the legend label on the last line only, as Sage."""
    out = []
    plain = dict(lo, legend_label=None)
    last = max([i for i, c in enumerate(pieces) if not isinstance(c, tuple)], default=-1)
    for i, c in enumerate(pieces):
        if isinstance(c, tuple):
            out.append(Line(c[:2], c[2:], color="#ccc", thickness=1.5, linestyle="--"))
        else:
            out.append(Line([q[1] for q in c], [q[2] for q in c], **(lo if i == last else plain)))
    return out


def parametric_plot(funcs, *args, **options):
    """parametric_plot((cos(t), sin(2*t)), (t, 0, 2*pi))

    EXAMPLES::

        sage: var('t')
        t
        sage: parametric_plot((cos(t), sin(t)), (t, 0, 2*pi))
        Graphics object consisting of 1 graphics primitive
    """
    if len(funcs) == 3:
        # (a curve in space, as Sage)
        from sage_plot3d import parametric_plot3d
        return parametric_plot3d(funcs, *args, **options)
    gopts, p = _split(options)
    a, b = _range(args, p)
    if a == b:
        raise ValueError("plot start point and end point must be different")
    if a > b:
        # (Sage samples nothing over a reversed range)
        return Graphics([], **gopts)
    fx, fy = (_callable(f) for f in funcs)
    # (sampled as Sage does: the first function refined, the second taken at
    # its samples)
    good, cuts, _ = _sampled(fx, a, b, p, y_of=fy)
    p.pop("detect_poles", None)
    fill = p.pop("fill", None)
    fillcolor = p.pop("fillcolor", None)
    fillalpha = p.pop("fillalpha", 0.5)
    lo = _line_options(p)
    prims = []
    if fill is not None and fill is not False and good:
        # (the region the curve encloses)
        prims.append(Polygon([q[1] for q in good], [q[2] for q in good], color=fillcolor or lo["color"], alpha=fillalpha))
    prims += _piece_lines(_pieces(good, cuts), lo)
    # (Sage's parametric plots have aspect ratio 1.0, W42; with one log axis
    # it is 'automatic', as Sage's)
    if gopts.get("scale") not in ("semilogx", "semilogy"):
        gopts.setdefault("aspect_ratio", 1.0)
    return Graphics(prims, **gopts)


def polar_plot(r, *args, **options):
    """polar_plot(sin(5*x), (x, 0, 2*pi))

    EXAMPLES::

        sage: polar_plot(1 + cos(x), (x, 0, 2*pi))
        Graphics object consisting of 1 graphics primitive
    """
    gopts, p = _split(options)
    a, b = _range(args, p)
    if a == b:
        raise ValueError("plot start point and end point must be different")
    if a > b:
        # (Sage samples nothing over a reversed range)
        return Graphics([], **gopts)
    fr = _callable(r)
    # (the angle sampled in log t on the 'semilogx' and 'loglog' scales, as
    # Sage's polar plots: a parametric plot's stays linear)
    good, cuts, _ = _sampled(fr, a, b, p, log=gopts.get("scale") in ("semilogx", "loglog"))
    p.pop("detect_poles", None)
    good = [(t, rv * math.cos(th), rv * math.sin(th)) for t, th, rv in good]
    fill = p.pop("fill", None)
    fillcolor = p.pop("fillcolor", None)
    fillalpha = p.pop("fillalpha", 0.5)
    lo = _line_options(p)
    prims = []
    if fill is not None and fill is not False and good:
        # (as Sage's polar fill: the origin, r = 0 at each sample, then the
        # curve)
        poly = [(0.0, 0.0)] * len(good) + [(q[1], q[2]) for q in good]
        prims.append(Polygon([q[0] for q in poly], [q[1] for q in poly], color=fillcolor or lo["color"], alpha=fillalpha))
    prims += _piece_lines(_pieces(good, cuts), lo)
    gopts.setdefault("aspect_ratio", 1.0)
    return Graphics(prims, **gopts)


def _pairs(data, joined=False):
    """list_plot's points, as Sage reads its data: a dict's items (sorted
    when joined), a NumPy array's rows, a list of reals against 0, 1, 2,
    ...; otherwise each entry a point, a number z the point (re z, im z)."""
    if isinstance(data, dict):
        data = sorted(data.items()) if joined else list(data.items())
    if type(data).__module__ == "numpy":
        data = data.tolist()
    data = list(data)
    if data and not _seq(data[0]):
        try:
            return [(i, _real(y)) for i, y in enumerate(data)]
        except (TypeError, ValueError):
            pass
    out = []
    for q in data:
        if _seq(q):
            out.append(tuple(q))
        else:
            z = complex(q)
            out.append((z.real, z.imag))
    return out


def _real(y):
    """y as a float, a complex number with no imaginary part too (Sage's
    list_plot([5+0j, 6+0j]) is against 0, 1)."""
    try:
        return float(y)
    except TypeError:
        z = complex(y)
        if z.imag:
            raise
        return z.real


def _point2(q):
    """A point (x, y) of a 2D line: a pair (a longer one is Python's
    unpacking ValueError, as Sage's), or a number z as (re z, im z)."""
    if _seq(q):
        if len(q) != 2:
            raise ValueError("too many values to unpack (expected 2, got %d)" % len(q)) if len(q) > 2 else \
                ValueError("not enough values to unpack (expected 2, got %d)" % len(q))
        return _raw_float(q[0]), _raw_float(q[1])
    z = complex(q)
    return z.real, z.imag


def _listed(points):
    """points as a list: an iterator read once, a NumPy array's rows as lists."""
    if type(points).__module__ == "numpy":
        return points.tolist()
    return list(points)


def _seq(q):
    """Whether q is a coordinate sequence (a tuple, list or NumPy row)."""
    return hasattr(q, "__len__") and hasattr(q, "__getitem__") and not isinstance(q, (str, bytes, dict))


def _is3d(pts):
    return bool(pts) and _seq(pts[0]) and len(pts[0]) == 3


def list_plot(data, plotjoined=False, **options):
    """list_plot([1, 4, 9]) or list_plot([(x1, y1), ...], plotjoined=True)

    EXAMPLES::

        sage: list_plot([1, 4, 9, 16])
        Graphics object consisting of 1 graphics primitive
        sage: list_plot([(0, 0), (1, 1), (2, 4)], plotjoined=True)
        Graphics object consisting of 1 graphics primitive

    Complex numbers are points (re z, im z), as soon as one entry is not
    real; a NumPy array's rows are points::

        sage: P = list_plot([1+2*I, 3], plotjoined=True); list(P[0].xdata), list(P[0].ydata)
        ([1.0, 3.0], [2.0, 0.0])
        sage: import numpy as np
        sage: P = list_plot(np.array([[1, 2]])); list(P[0].xdata), list(P[0].ydata)
        ([1.0], [2.0])
        sage: P = list_plot([(1, 2), 3]); list(P[0].xdata), list(P[0].ydata)
        ([1.0, 3.0], [2.0, 0.0])
    """
    pts = _pairs(data, plotjoined)
    if plotjoined:
        return line(pts, **options)
    return point(pts, **options)


def line2d(points, **options):
    """A line through the points in the plane (their coordinates floats).

    EXAMPLES::

        sage: line2d([(0, 'bad')])
        Traceback (most recent call last):
        ...
        ValueError: could not convert string to float: 'bad'
        sage: P = line2d([(0, 1), (2, oo)]); list(P[0].ydata)
        [1.0, inf]
    """
    gopts, p = _split(options)
    pts = [_point2(q) for q in _listed(points)]
    if not pts:
        # (Sage: no points, no primitive)
        return Graphics([], **gopts)
    return Graphics([Line([q[0] for q in pts], [q[1] for q in pts], **_line_options(p))], **gopts)


def line(points, **options):
    """A line through the points; in space for points (x, y, z).

    EXAMPLES::

        sage: line([(0, 0), (1, 2), (2, 0)], color='green')
        Graphics object consisting of 1 graphics primitive
        sage: line([])
        Graphics object consisting of 0 graphics primitives
        sage: line([(1, 2, 3), (4, 5, 6)])
        Graphics3d Object

    Its extent is Sage's: a NaN after the first value is passed over, an
    infinity counts::

        sage: line([(0, 1), (2, float('nan'))]).get_minmax_data()
        {'xmax': 2.0, 'xmin': 0.0, 'ymax': 2.0, 'ymin': 0.0}
        sage: line([(0, float('nan')), (2, 1)]).get_minmax_data()
        {'xmax': 2.0, 'xmin': 0.0, 'ymax': 1, 'ymin': -1}
        sage: line([(0, float('inf')), (2, float('-inf'))]).get_minmax_data()
        {'xmax': 2.0, 'xmin': 0.0, 'ymax': inf, 'ymin': -inf}
    """
    pts = _listed(points)
    if _is3d(pts):
        from sage_plot3d import line3d
        return line3d(pts, **options)
    return line2d(pts, **options)


def point(points, **options):
    """point((1, 2)) or point([(0, 0), (1, 1)], size=30, color='red')

    EXAMPLES::

        sage: point((1, 2)), point([(0, 0), (1, 1)], size=30)
        (Graphics object consisting of 1 graphics primitive, Graphics object consisting of 1 graphics primitive)

    A coordinate past the doubles' range is an infinity of its sign, as in
    Sage's data (and isn't drawn)::

        sage: list(point([(10^400, 1), (2, 3)])[0].xdata), list(polygon([(-10^400, 0), (1, 1), (0, 1)])[0].xdata)
        ([inf, 2.0], [-inf, 1.0, 0.0])
    """
    if not isinstance(points, (tuple, list)):
        # (an iterator read once: zip(xs, ys))
        points = _listed(points)
    if len(points) == 3 and not isinstance(points[0], (tuple, list)) or _is3d(points):
        # (a point in space, as Sage)
        from sage_plot3d import point3d
        return point3d(points, **options)
    gopts, p = _split(options)
    if len(points) == 2 and not isinstance(points[0], (tuple, list)):
        points = [points]
    pts = list(points)
    if not pts:
        # (Sage: no points, no primitive)
        return Graphics([], **gopts)
    size = p.pop("size", p.pop("pointsize", 10))
    o = {"color": _color(p), "size": math.sqrt(float(size)) * 0.9, "marker": p.pop("marker", "o"),
         "alpha": p.pop("alpha", None), "legend_label": p.pop("legend_label", None)}
    return Graphics([Points([q[0] for q in pts], [q[1] for q in pts], **o)], **gopts)


points = point2d = point


def text(string, xy, **options):
    """A text label at a point.

    EXAMPLES::

        sage: text("hello", (1, 1))
        Graphics object consisting of 1 graphics primitive
        sage: P = text("LARGE", (0, 0), fontsize=40); P[0].options()['fontsize'], text("d", (0, 0))[0].options()['fontsize']
        (40, 10)

    The size is in points, drawn at 100 dpi as Sage draws its figures (40
    points, 55.56 pixels on the 640 x 480 canvas)::

        sage: 'font-size="55.56"' in P._svg()  # sagebrush only
        True
    """
    # (fontsize is the text's own, not the figure's tick label size, as in
    # Sage: it was taken for the figure's, and every text drew at 11; Sage's
    # default is 10)
    options = dict(options)
    fontsize = options.pop("fontsize", 10)
    gopts, p = _split(options)
    # (Sage's default color is blue, (0.0, 0.0, 1.0))
    o = {"fontsize": fontsize, "color": p.pop("color", p.pop("rgbcolor", (0.0, 0.0, 1.0))),
         "horizontal_alignment": p.pop("horizontal_alignment", "center"),
         "vertical_alignment": p.pop("vertical_alignment", "center"), "rotation": p.pop("rotation", 0),
         "background_color": p.pop("background_color", None)}
    T = Text(_label(string), xy[0], xy[1], **o)
    # (its fontsize is in points, drawn at 100 dpi as Sage's figures are:
    # 40 was drawn 40 px high on the 640 px canvas, 72% of Sage's)
    T._px_per_size = 100 / 72
    return Graphics([T], **gopts)


def polygon(points, **options):
    """A filled polygon.

    EXAMPLES::

        sage: polygon([(0, 0), (1, 0), (0, 1)], color='orange')
        Graphics object consisting of 1 graphics primitive
        sage: polygon([(0, 0), (1, 0), (1, 1)]).aspect_ratio()
        1.0

    Its aspect ratio keeps the data's ranges and shapes the plot area, as
    Sage draws it (the ranges are not widened to the canvas, only by Sage's
    axes_pad)::

        sage: 'data-xr="-0.08 4.08" data-yr="-0.02 1.02"' in polygon([(0, 0), (4, 0), (0, 1)])._svg()  # sagebrush only
        True

    The figure takes the plot's shape, as Sage's cropped picture does (a
    square plot a square picture; given ranges kept; a wide one at most
    Sage's 6.4 inches wide)::

        sage: 'width="485" height="460"' in plot(x, (x, 0, 4), aspect_ratio=1)._svg()  # sagebrush only
        True
        sage: 'data-xr="-1.1 4.1" data-yr="-0.08 4.08"' in plot(x, (x, 0, 4), xmin=-1, aspect_ratio=1)._svg()  # sagebrush only
        True
        sage: 'width="640" height="55.65"' in line([(0, 0), (100, 1)], aspect_ratio=1)._svg()  # sagebrush only
        True

    A numeric aspect ratio other than 1 shapes it too: 2 makes square data's
    plot twice as tall as wide, 1/2 twice as wide (Sage's pictures: 271 x 468
    and 626 x 331 pixels); data 20 times as tall as wide makes a narrow one
    (Sage's: 79 x 468)::

        sage: 'width="280" height="460"' in line([(0, 0), (1, 1)], aspect_ratio=2)._svg()  # sagebrush only
        True
        sage: 'width="640" height="332.5"' in line([(0, 0), (1, 1)], aspect_ratio=1/2)._svg()  # sagebrush only
        True
        sage: 'width="95.5" height="460"' in line([(0, 0), (1, 20)], aspect_ratio=1)._svg()  # sagebrush only
        True
    """
    pts = _listed(points)
    if _is3d(pts):
        from sage_plot3d import polygon3d
        return polygon3d(pts, **options)
    gopts, p = _split(options)
    o = {"color": _color(p), "alpha": p.pop("alpha", None), "fill": p.pop("fill", True),
         "edgecolor": p.pop("edgecolor", None), "thickness": p.pop("thickness", 1),
         "legend_label": p.pop("legend_label", None)}
    if "linestyle" in p:
        o["linestyle"] = p.pop("linestyle")
    if not o["fill"] and o["edgecolor"] is None:
        # (an unfilled polygon is its outline, in its color, as in Sage: it
        # was drawn with no stroke at all, W11)
        o["edgecolor"] = o["color"]
    P = Polygon([q[0] for q in pts], [q[1] for q in pts], **o)
    bad = {k: v for k, v in p.items() if k not in _POLYGON_OPTIONS}
    if bad:
        P._sage_ignored = (bad, _POLYGON_OPTIONS)
    # (Sage's polygons have aspect ratio 1.0, W42)
    gopts.setdefault("aspect_ratio", 1.0)
    return Graphics([P], **gopts)


# (Sage's Polygon._allowed_options, which its warning lists)
_POLYGON_OPTIONS = {
    "alpha": "How transparent the figure is.",
    "edgecolor": "The color for the border of filled polygons.",
    "fill": "Whether or not to fill the polygon.",
    "hue": "The color given as a hue.",
    "legend_color": "The color of the legend text.",
    "legend_label": "The label for this item in the legend.",
    "linestyle": "The style of the enclosing line.",
    "rgbcolor": "The color as an RGB tuple.",
    "thickness": "How thick the border line is.",
    "zorder": "The layer level in which to draw",
}


def _ignoring(prim):
    # (an option the primitive doesn't take is ignored, with Sage's warning
    # (GraphicPrimitive.options), when it is drawn: three times, as Sage's
    # options() runs three times as a primitive is drawn)
    bad, allowed = prim._sage_ignored
    for _ in range(3):
        for k in bad:
            print("verbose 0 (162: primitive.py, options) WARNING: Ignoring option '%s'=%s" % (k, bad[k]))
        print("verbose 0 (162: primitive.py, options) ")
        print("The allowed options for %r are:" % (prim,))
        for name in sorted(allowed):
            print("    %-15s%-60s" % (name, allowed[name]))
        print()


polygon2d = polygon


def _arc(center, r, a, b, n=120):
    cx, cy = float(center[0]), float(center[1])
    return [(cx + r * math.cos(a + (b - a) * i / n), cy + r * math.sin(a + (b - a) * i / n)) for i in range(n + 1)]


def circle(center, radius, **options):
    """circle((0, 0), 1, color='red', fill=False)

    EXAMPLES::

        sage: circle((0, 0), 1)
        Graphics object consisting of 1 graphics primitive
    """
    gopts, p = _split(options)
    gopts.setdefault("aspect_ratio", 1.0)
    pts = _arc(center, float(radius), 0, 2 * math.pi)
    color = _color(p)
    fill = p.pop("fill", False)
    o = {"fill": fill, "color": p.pop("facecolor", color), "edgecolor": p.pop("edgecolor", color),
         "thickness": p.pop("thickness", 1) * 1.5, "alpha": p.pop("alpha", None),
         "legend_label": p.pop("legend_label", None), "linestyle": p.pop("linestyle", "-")}
    return Graphics([Polygon([q[0] for q in pts], [q[1] for q in pts], **o)], **gopts)


def disk(center, radius, angle=(0, 2 * math.pi), **options):
    """A filled sector: disk((0, 0), 1, (0, pi/2), color='orange')

    EXAMPLES::

        sage: disk((0, 0), 1, (0, pi/2))
        Graphics object consisting of 1 graphics primitive
    """
    gopts, p = _split(options)
    gopts.setdefault("aspect_ratio", 1.0)
    a, b = float(angle[0]), float(angle[1])
    pts = _arc(center, float(radius), a, b)
    if (b - a) < 2 * math.pi - 1e-9:
        pts = [(float(center[0]), float(center[1]))] + pts
    o = {"color": _color(p), "alpha": p.pop("alpha", None), "legend_label": p.pop("legend_label", None)}
    return Graphics([Polygon([q[0] for q in pts], [q[1] for q in pts], **o)], **gopts)


def arrow(tailpoint, headpoint, **options):
    """An arrow from tailpoint to headpoint.

    EXAMPLES::

        sage: arrow((0, 0), (1, 1))
        Graphics object consisting of 1 graphics primitive
    """
    gopts, p = _split(options)
    # (arrowshorten: Sage's, in points, half taken off each end; the head
    # clearance Graph.plot leaves for a vertex's marker is its own, in pixels)
    o = {"color": _color(p), "thickness": p.pop("thickness", p.pop("width", 2)) * 0.9,
         "shorten": float(p.pop("arrowshorten", 0)) * 100 / 72, "head_shorten": float(p.pop("_head_clearance", 0)),
         "linestyle": p.pop("linestyle", "-")}
    return Graphics([Arrow(tailpoint, headpoint, **o)], **gopts)


arrow2d = arrow


def bar_chart(datalist, width=0.5, **options):
    """A bar chart of a list of values.

    EXAMPLES::

        sage: bar_chart([1, 3, 2])
        Graphics object consisting of 1 graphics primitive
    """
    gopts, p = _split(options)
    rects = [(i - width / 2, 0, width, float(v)) if v >= 0 else (i - width / 2, float(v), width, -float(v))
             for i, v in enumerate(datalist)]
    o = {"color": _color(p), "legend_label": p.pop("legend_label", None)}
    return Graphics([Rects(rects, **o)], **gopts)


class GraphicsArray(_InlineFigure):
    """graphics_array([[g1, g2], [g3, g4]]): several plots side by side.

    EXAMPLES::

        sage: graphics_array([plot(sin(x), (x, 0, 1)), plot(cos(x), (x, 0, 1))])
        Graphics Array of size 1 x 2
    """

    def __init__(self, rows, figsize=None):
        rows = list(rows)
        if rows and isinstance(rows[0], Graphics):
            rows = [rows]
        self._rows = [list(r) for r in rows]
        self._figsize = figsize

    def __repr__(self):
        return "Graphics Array of size %d x %d" % (len(self._rows), max(len(r) for r in self._rows))

    _kw = {}

    def _with(self, figsize=None, **options):
        # (as Sage's MultiGraphics.matplotlib: figsize is the whole figure's;
        # every other option is each graphics', but dpi, fig_tight and
        # transparent, which are the file's)
        for k in ("dpi", "fig_tight", "transparent"):
            options.pop(k, None)
        G = GraphicsArray(self._rows, self._figsize if figsize is None else figsize)
        G._kw = dict(self._kw, **options)
        return G

    def _size(self):
        nr = len(self._rows)
        nc = max(len(r) for r in self._rows)
        fs = self._figsize or (min(3.4 * nc, 9.2), 2.8 * nr)
        if isinstance(fs, (int, float)):
            fs = (fs, fs * 0.75)
        return float(fs[0]), float(fs[1])

    def _svg(self):
        nr = len(self._rows)
        nc = max(len(r) for r in self._rows)
        w, h = self._size()
        panels = []
        for i, row in enumerate(self._rows):
            for j, g in enumerate(row):
                panels.append((g._panel(**self._kw)[0], (j / nc, i / nr, 1 / nc, 1 / nr)))
        return render_svg(panels, w * 100, h * 100)

    def _sagebrush_svg_(self):
        return self._svg()

    def show(self, **kwds):
        """Show the grid. figsize is the whole grid's; the other options
        (title, axes_labels, xmin, ...) apply to each graphics, as Sage's.

        EXAMPLES::

            sage: graphics_array([point((0, 0))]).show()  # random
            sage: graphics_array([plot(sin(x), (x, 0, 1)), plot(cos(x), (x, 0, 1))]).show(figsize=[8, 3])  # random
        """
        _show(self._with(**kwds) if kwds else self, "plots")

    def save(self, filename, dpi=None, transparent=False, figsize=None, **kwds):
        """Save the grid: SVG for a .svg name, PNG for .png (see
        Graphics.save). figsize is the whole grid's; the other options apply
        to each graphics, as Sage's. (Sage's second positional parameter is
        figsize; here it stays dpi, as before: give figsize by name.)

        EXAMPLES::

            sage: import os, tempfile; d = tempfile.mkdtemp()
            sage: G = graphics_array([plot(sin(x), (x, 0, 1)), plot(cos(x), (x, 0, 1))])
            sage: G.save(os.path.join(d, 'a.png'), figsize=[8, 3]); open(os.path.join(d, 'a.png'), 'rb').read(4)
            b'\\x89PNG'
        """
        G = self._with(figsize, **kwds)
        if str(filename).lower().endswith(".png"):
            # (the size and dpi checked before the picture is drawn at them)
            import _png
            w, h = G._size()
            _png.check_size(w, h, 100 if dpi is None else dpi)
        save_figure(G._svg(), filename, dpi, transparent)


def graphics_array(array, nrows=None, ncols=None, figsize=None):
    """A grid of graphics objects: a list, or a list of rows.

    EXAMPLES::

        sage: graphics_array([[plot(x, (x, 0, 1)), plot(x^2, (x, 0, 1))]])
        Graphics Array of size 1 x 2
    """
    arr = list(array)
    if ncols and arr and isinstance(arr[0], Graphics):
        arr = [arr[i:i + ncols] for i in range(0, len(arr), ncols)]
    return GraphicsArray(arr, figsize)


class Animation:
    """animate(frames): Graphics shown one after another, on common axes.

        a = animate([plot(sin(x + k), (x, 0, 2*pi)) for k in srange(0, 2*pi, 0.2)])
        a.show(delay=10)    # hundredths of a second per frame, as in Sage
        a.save('wave.svg')  # an animated SVG: it plays in any web browser

    EXAMPLES::

        sage: a = animate([plot(sin(k*x), (x, 0, pi)) for k in [1, 2, 3]]); a
        Animation with 3 frames
    """

    def __init__(self, v=None, **kwds):
        self._frames = list(v or [])
        for f in self._frames:
            if not isinstance(f, Graphics):
                raise TypeError("animate() needs Graphics objects, got %s" % type(f).__name__)
        self._kwds = kwds

    def __repr__(self):
        return "Animation with %d frames" % len(self._frames)

    def __len__(self):
        return len(self._frames)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return Animation(self._frames[i], **self._kwds)
        return self._frames[i]

    def __iter__(self):
        return iter(self._frames)

    def __add__(self, other):
        """Frame by frame: a + b draws b's frames over a's."""
        if isinstance(other, Graphics):
            return Animation([f + other for f in self._frames], **self._kwds)
        if not isinstance(other, Animation):
            return NotImplemented
        kw = dict(self._kwds)
        kw.update(other._kwds)
        return Animation([f + g for f, g in zip(self._frames, other._frames)], **kw)

    def __mul__(self, other):
        """One after the other."""
        if not isinstance(other, Animation):
            return NotImplemented
        kw = dict(self._kwds)
        kw.update(other._kwds)
        return Animation(self._frames + other._frames, **kw)

    def _common(self):
        # Sage animates on axes that fit every frame, so nothing jumps
        boxes = [b for b in (Panel(f._primitives).data_bbox() for f in self._frames) if b is not None]
        out = {}
        if boxes:
            out = {"xmin": min(b[0] for b in boxes), "xmax": max(b[1] for b in boxes),
                   "ymin": min(b[2] for b in boxes), "ymax": max(b[3] for b in boxes)}
        out.update(self._kwds)
        return out

    def _svg(self, delay=None, iterations=None):
        opts = self._common()
        delay = opts.pop("delay", 20) if delay is None else delay
        iterations = opts.pop("iterations", 0) if iterations is None else iterations
        frames, size = [], (640, 480)
        for f in self._frames:
            panel, size = f._panel(**opts)
            frames.append(render_frame([(panel, (0, 0, 1, 1))], size[0], size[1]))
        return render_animation(frames, size[0], size[1], float(delay) * 10, iterations)

    def _repr_svg_(self):
        return self._svg()

    def description(self):
        """A text description of the animation's frames.

        EXAMPLES::

            sage: print(animate([point((k, k)) for k in range(3)]).description())  # random  # sagebrush only
        """
        return describe_svg(self._svg())

    def show(self, delay=None, iterations=None, **kwds):
        """Show the animation (SVG frames in the notebook).

        EXAMPLES::

            sage: animate([point((k, k)) for k in range(3)]).show()  # random
        """
        a = Animation(self._frames, **dict(self._kwds, **kwds))
        if delay is not None:
            a._kwds["delay"] = delay
        if iterations is not None:
            a._kwds["iterations"] = iterations
        _show(a, "animation")

    def save(self, filename, delay=None, iterations=None, **kwds):
        """Save as an animated .svg (plays in web browsers).

        EXAMPLES::

            sage: animate([point((k, k)) for k in range(3)]).save('/tmp/a.svg')  # not tested
        """
        name = str(filename)
        if not name.lower().endswith(".svg"):
            raise ValueError("animations save as .svg (an animated SVG that plays in any web browser); GIF and video are not available")
        save_svg(Animation(self._frames, **dict(self._kwds, **kwds))._svg(delay, iterations), filename)

    def graphics_array(self, ncols=3):
        """The frames as a grid of graphics.

        EXAMPLES::

            sage: animate([point((k, k)) for k in range(3)]).graphics_array()
            Graphics Array of size 1 x 3
        """
        return graphics_array(self._frames, ncols=ncols)


def animate(frames, **kwds):
    """An Animation of a list of Graphics; options (xmin, ymax, figsize, ...)
    apply to every frame.

    EXAMPLES::

        sage: animate([plot(sin(x + k), (x, 0, 2*pi)) for k in range(4)])
        Animation with 4 frames
    """
    return Animation(frames, **kwds)


def show(obj, *args, **options):
    """Show a picture (or print anything else). Several graphics are drawn
    on separate panels in one figure.

    EXAMPLES::

        sage: show(plot(x, (x, 0, 1)))  # random

    A grid takes the options, as its show() does; two graphics are drawn in
    one figure::

        sage: def shown(*a, **k):
        ....:     import builtins, _graphics
        ....:     seen, flag, hd = [], builtins.__sagebrush_doctest__, _graphics.host_display
        ....:     builtins.__sagebrush_doctest__ = False
        ....:     _graphics.host_display = lambda o: seen.append(o._sagebrush_svg_()) or True
        ....:     try:
        ....:         show(*a, **k)
        ....:     finally:
        ....:         builtins.__sagebrush_doctest__, _graphics.host_display = flag, hd
        ....:     return seen
        sage: G = line([(0, 0), (1, 1)])
        sage: s = shown(graphics_array([G]), title='MARK', figsize=(2, 1)); len(s), 'MARK' in s[0], 'width="200" height="100"' in s[0]  # sagebrush only
        (1, True, True)
        sage: s = shown(G, line([(0, 0), (2, 3)])); len(s), 'data-xr="-0.02 1.02"' in s[0], 'data-xr="-0.04 2.04"' in s[0]  # sagebrush only
        (1, True, True)
    """
    if isinstance(obj, Animation):
        return obj.show(**options)
    if isinstance(obj, Graphics) and args:
        plots = [obj] + [a for a in args if isinstance(a, Graphics)]
        if len(plots) > 1:
            # Sage lays out multiple plots in rows of four slots.
            ncols = 4
            plots.extend([Graphics()] * (-len(plots) % ncols))
            obj = graphics_array(plots, ncols=ncols, figsize=(6.4, 4.8))
    if isinstance(obj, (Graphics, GraphicsArray)):
        # (a grid takes the options too: title and figsize, as its show())
        return obj.show(**options)
    import builtins
    d = getattr(builtins, "__pyjs_display__", None)
    if d is not None:
        d(obj)  # (it prints the text form itself when the host cannot show it)
        return None
    from _graphics import host_display
    if not host_display(obj):
        print(obj)
