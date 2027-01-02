"""Sage's 2D plotting API: composable Graphics objects, rendered by _graphics.

    plot(sin(x^2), (x, 0, 2*pi), color='red') + point((1, 0), size=30)

Graphics keep their primitives and data; they display as SVG in the
notebook and save to .svg, .png and .pdf files.
"""

import math
from _graphics import _raw_float
from _graphics import (InlineFigure as _InlineFigure, Panel, Line, Points, Polygon, Rects, Text, Arrow, render_svg, render_frame,
                       render_animation, adaptive_sample, show as _show, save_svg, save_figure, TAB10, describe_svg)

__all__ = ["Graphics", "plot", "parametric_plot", "polar_plot", "list_plot", "line", "line2d",
           "point", "points", "point2d", "text", "polygon", "polygon2d", "circle", "disk",
           "ellipse", "arc", "histogram", "scatter_plot", "plot_step_function",
           "list_plot_loglog", "list_plot_semilogx", "list_plot_semilogy", "plot_loglog", "plot_semilogx", "plot_semilogy",
           "arrow", "arrow2d", "bar_chart", "show", "graphics_array", "multi_graphics", "animate", "Animation"]

# Options of a whole picture (the rest belong to its primitives).
GRAPHICS_OPTIONS = {"title", "axes_labels", "xmin", "xmax", "ymin", "ymax", "aspect_ratio",
                    "gridlines", "frame", "axes", "legend_loc", "figsize", "scale", "base", "ticks",
                    "tick_formatter", "fontsize", "show_legend", "dpi", "transparent", "fit_aspect", "background"}

# rewritten from public sources: Sage 10.10's printed answers (which options a curve, show() and save() take).
_SHOW_OPTIONS = GRAPHICS_OPTIONS | {"axes_labels_size", "axes_pad", "fig_tight", "flip_x", "flip_y", "gridlinesstyle",
                                    "hgridlinesstyle", "legend_options", "ticks_integer", "title_pos", "typeset",
                                    "vgridlinesstyle"}
_CURVE_OPTIONS = {"adaptive_recursion", "adaptive_tolerance", "alpha", "color", "detect_poles", "exclude", "fill",
                  "fillalpha", "fillcolor", "glow", "hue", "imaginary_tolerance", "label", "legend_color", "legend_label",
                  "linestyle", "linewidth", "marker", "markeredgecolor", "markeredgewidth", "markerfacecolor",
                  "markersize", "plot_points", "randomize", "rgbcolor", "thickness", "zorder"}


def _check_show_options(options):
    """Refuse a misspelt option of show() and save() in Sage's words."""
    for name in options:
        if name not in _SHOW_OPTIONS and name != "stylesheet" and not name.startswith("legend_"):
            raise TypeError("Graphics.matplotlib() got an unexpected keyword argument %r" % (name,))


def _split(options):
    g = {k: v for k, v in options.items() if k in GRAPHICS_OPTIONS}
    p = {k: v for k, v in options.items() if k not in GRAPHICS_OPTIONS}
    return g, p


def _scale(options):
    scale = options.get("scale")
    base = options.get("base", 10)
    if isinstance(scale, (list, tuple)) and scale:
        base = scale[1] if len(scale) == 2 else scale[1:]
        scale = scale[0]
    return scale, base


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


def _save_name(filename):
    """The file a picture is saved to, a path or a file object, and its
    format's extension: one reading of the name for its size and format."""
    if hasattr(filename, "write"):
        return filename, "svg"
    from _graphics import save_name
    return save_name(filename)


def _svg_for(ext, svg):
    """svg(), a picture's SVG, drawn for the PDF writer if ext is pdf."""
    if ext != "pdf":
        return svg()
    from _graphics import for_pdf
    old = for_pdf(True)
    try:
        return svg()
    finally:
        for_pdf(old)


def _pdf_figsize(size):
    # A PDF uses the whole figure (as with fig_tight=False), in inches.
    if size is None:
        return 6.4, 4.8
    if isinstance(size, (tuple, list)):
        if len(size) != 2:
            raise ValueError("figsize should be a positive number or a list of two positive numbers, not %s" % (size,))
        w, h = map(float, size)
        if w <= 0 or h <= 0:
            raise ValueError("figsize should be positive numbers, not %s and %s" % (w, h))
    else:
        w = float(size)
        if w <= 0:
            raise ValueError("figsize should be positive, not %s" % w)
        h = w * 0.75
    if not math.isfinite(w * 100) or not math.isfinite(h * 100):
        raise ValueError("figure size must be positive finite not %s" % ((w, h),))
    return w, h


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

    @property
    def _extra_kwds(self):
        return self._options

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
        if any(hasattr(q, "_minmax") for q in self._primitives):
            # (a line's extent is Sage's, its infinities and NaNs included;
            # the primitives' extents are combined in their order, as Sage's
            # min and max are)
            boxes = [b for b in (getattr(q, "_minmax", q.bbox)() for q in self._primitives) if b]
            if boxes:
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
        o = dict(self._options)
        o.update(self.__dict__.get("_axes_range", {}))
        o.update(extra)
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
        if o.get("flip_x"):
            p["xinvert"] = True
        if o.get("ticks_integer") and not o.get("ticks"):
            from sage_plot_fields import _int_ticks
            bb = Panel(self._primitives).data_bbox()
            if bb is not None and None not in bb:
                lims = [float(o[k]) if o.get(k) is not None else float(v) for k, v in zip(("xmin", "xmax", "ymin", "ymax"), bb)]
                p["xticks"], p["yticks"] = _int_ticks(lims[0], lims[1]), _int_ticks(lims[2], lims[3])
        if o.get("show_legend") is False:
            p["legend"] = False
        if isinstance(o.get("scale"), (list, tuple)) and len(o["scale"]) not in (2, 3):
            raise ValueError("If the input is a tuple, it must be of the form (scale, base) or (scale, basex, basey)")
        sc, base = _scale(o)
        if sc in ("loglog", "semilogx"):
            p["xscale"] = "log"
        if sc in ("loglog", "semilogy"):
            p["yscale"] = "log"
        if "xscale" in p or "yscale" in p:
            p["xbase"], p["ybase"] = base if isinstance(base, (list, tuple)) else (base, base)
            if any(not math.isfinite(float(b)) or float(b) <= 1 for b in (p["xbase"], p["ybase"])):
                raise ValueError("The base of the logarithm must be greater than 1")
        # A histogram's log option sets the scale of the bars. Its
        # reported limits still have the linear plot's 2% padding.
        hist_log = any(isinstance(q, _Histogram) and q.options.get("log") for q in self._primitives)
        bars = hist_log or any(isinstance(q, _BarChart) for q in self._primitives)
        if bars or "xscale" in p or "yscale" in p:
            bounds = self.get_minmax_data()
            for axis in ("x", "y"):
                if not bars and axis + "scale" not in p:
                    continue
                a, b = axis + "min", axis + "max"
                lo, hi = float(p.get(a, bounds[a])), float(p.get(b, bounds[b]))
                if bars or min(lo, hi) <= 0:
                    pad = (hi - lo) * 0.02
                    lo, hi = lo - pad, hi + pad
                p[a], p[b] = lo, hi
            if hist_log:
                p["hist_log"] = True
                # Positive bar bases stop the log autoscale margin.
                for q in self._primitives:
                    if isinstance(q, _Histogram) and q.options.get("log"):
                        i = 0 if q.options.get("orientation") == "horizontal" else 1
                        p.setdefault("xy"[i] + "sticky", []).extend(r[i] for r in q.rects)
        t = o.get("ticks")
        if t:
            xt, yt = (list(t) + [None, None])[:2]
            if xt is not None:
                p["xticks"] = _ticks(xt, o.get("xmin"), o.get("xmax"), self, 0)
            if yt is not None:
                p["yticks"] = _ticks(yt, o.get("ymin"), o.get("ymax"), self, 1)
        ar = o.get("aspect_ratio")
        if ar not in (None, "automatic") and not o.get("fit_aspect") and o.get("scale") is None:
            # (a numeric aspect ratio keeps the data's ranges and gives the
            # plot area their shape, matplotlib's adjustable='box', as Sage
            # draws it, cropped to the drawing: the ranges were widened to
            # the 640 x 480 canvas instead, a Riemann sum's 0..2 drawn from
            # -1.5 to 3.5)
            bb = Panel(self._primitives).data_bbox()
            if bb is not None and None not in bb:
                xa, xb, ya, yb = (float(o[k]) if o.get(k) is not None else float(v)
                                  for k, v in zip(("xmin", "xmax", "ymin", "ymax"), bb))
                if xb > xa and yb > ya:
                    p.update(xmin=xa, xmax=xb, ymin=ya, ymax=yb, fit_aspect=True)
                    if o.get("figsize") is None:
                        o["figsize"] = _aspect_figsize((xb - xa) / ((yb - ya) * float(ar)))
        if o.get("fontsize") is not None:
            size = float(o["fontsize"]) / 10
            p.update(tick_size=10.5 * size, label_size=12 * size)
        fs = o.get("figsize")
        if fs is None:
            fs = (6.4, 4.8)
        elif isinstance(fs, (int, float)):
            fs = (fs, fs * 0.75)
        return Panel(self._primitives, **p), (float(fs[0]) * 100, float(fs[1]) * 100)

    def _panels(self, room=None, **options):
        """The axes and the colorbars, [(panel, (x, y, w, h)), ...] in
        fractions of the figure, and the figure's size in pixels.  With room,
        a size in pixels, they are laid out inside a cell of that size."""
        panel, size = self._panel(**options)
        size = room or size
        places = [(0, 0, 1, 1)]
        bars = [bar for q in self._primitives if hasattr(q, "colorbar") for bar in q.colorbar()]
        if bars:
            from sage_plot_fields import _bar_layout
            sized = options["figsize"] if "figsize" in options else self._options.get("figsize")
            for bar in bars:
                bar.options.update((k, panel.options[k]) for k in ("tick_size", "label_size") if k in panel.options)
            places, size = _bar_layout(bars, size, room is None and sized is None)
        if panel.options.get("yinvert") and panel.options.get("frame"):
            # (a matrix picture's column numbers stand above it)
            from sage_plot_fields import _MatrixPanel
            panel = _MatrixPanel(panel.primitives, **dict(panel.options, xaxis_side="top"))
            _, _, w, h = places[0]
            panel.options["margins_at_least"] = panel.margins(0, 0, w * size[0], h * size[1])
        return list(zip([panel] + bars, places)), size

    def _svg(self, **options):
        panels, (w, h) = self._panels(**options)
        background = options.get("background", self._options.get("background"))
        if background is None and not any(q.options.get("glow") for q in self._primitives):
            return render_svg(panels, w, h)
        from _sage_light import light_up, on_ground
        light_up(panels[0][0], background)
        return on_ground(render_svg(panels, w, h), background)

    def _sagebrush_svg_(self):
        return self._svg()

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

        A numeric ticks= step: Sage's errors for a step of 0 or fewer than two
        multiples, and its count admitted against the memory::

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
        _check_show_options(options)
        g = self
        if options:
            g = self + Graphics()
            g._set(options)
        _show(g, "plot")

    def save(self, filename, **options):
        """Save the graphics to a file: SVG for a .svg name, PNG for .png
        (figsize inches at dpi pixels per inch: 640 x 480 by default; Sage
        crops its PNG to the drawing, so its sizes are a little smaller).
        A .pdf uses the full figure size at 72 points per inch.
        transparent=True leaves a PNG or PDF background transparent. A name
        without an extension is refused, and that file left as it is (Sage
        writes the plot to NAME.sobj).

        EXAMPLES::

            sage: import os, tempfile; d = tempfile.mkdtemp()
            sage: G = plot(sin(x), (x, 0, 1), axes_labels=['$x$', r'$\\sin(x)$'])
            sage: G.save(os.path.join(d, 'sin.png')); open(os.path.join(d, 'sin.png'), 'rb').read(4)
            b'\\x89PNG'
            sage: G.save(os.path.join(d, 'sin.jpg'))
            Traceback (most recent call last):
            ...
            ValueError: allowed file extensions for images are '.eps', '.pdf', '.pgf', '.png', '.ps', '.sobj', '.svg'!
            sage: G.save('report')  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: saving a picture as 'report.sobj' (Sage's .sobj files) is not available in Sagebrush: give the file name an extension, such as .svg
        """
        _check_show_options(options)
        dpi = options.pop("dpi", self._options.get("dpi"))
        transparent = options.pop("transparent", self._options.get("transparent", False))
        filename, ext = _save_name(filename)
        if ext == "pdf":
            options["figsize"] = _pdf_figsize(options.get("figsize", self._options.get("figsize")))
        elif ext == "png":
            # (the size and dpi checked before the picture is drawn at them)
            import _png
            fs = options.get("figsize", self._options.get("figsize"))
            if fs is None:
                fs = (6.4, 4.8)
            elif isinstance(fs, (int, float)):
                fs = (fs, fs * 0.75)
            _png.check_size(fs[0], fs[1], 100 if dpi is None else dpi)
        save_figure(_svg_for(ext, lambda: self._svg(**options)), filename, dpi, transparent)

    def plot(self):
        """The graphics itself (so that plot(G) works).

        EXAMPLES::

            sage: G = point((1, 1)); G.plot() is G
            True
        """
        return self

    def inset(self, graphics, pos=None, fontsize=None):
        """This picture with a smaller one drawn over it at pos = (left,
        bottom, width, height), fractions of the canvas ((0.7, 0.7, 0.2, 0.2)
        by default), its tick labels fontsize points high (6 by default, or
        the size the small picture was made with).

        EXAMPLES::

            sage: G = plot(sin(x^2), (x, 0, 4)); zoom = plot(sin(x^2), (x, 0, 1), frame=True)
            sage: H = G.inset(zoom, pos=(0.2, 0.15, 0.25, 0.2)); H
            Multigraphics with 2 elements
            sage: H[1] is zoom, H.position(1)
            (True, (0.2, 0.15, 0.25, 0.2))
        """
        return multi_graphics([(self, (0.05, 0.05, 0.9, 0.9))]).inset(graphics, pos, fontsize)


# (about the bytes one tick takes, its position and label: what a numeric
# tick step's ticks are admitted at)
_TICK_BYTES = 200


def _ticks(spec, lo, hi, g, axis):
    """The ticks of a ticks= entry: its positions, or every multiple of a
    numeric step in the axis's range.  As Sage's: a step of 0 is its
    ZeroDivisionError, fewer than two multiples its ValueError; the count is
    admitted against the memory before the ticks are made (a tiny step over
    an ordinary range is a SagebrushMemoryError, not an exhausted heap).
    """
    if isinstance(spec, (list, tuple)):
        return [float(v) for v in spec]
    step = float(spec)
    bb = g.get_minmax_data()
    a = float(lo) if lo is not None else (bb["xmin"] if axis == 0 else bb["ymin"])
    b = float(hi) if hi is not None else (bb["xmax"] if axis == 0 else bb["ymax"])
    # (a step of 0: the division's ZeroDivisionError, as Sage's)
    k = math.ceil(a / step - 1e-9)
    count = math.floor(b / step + 1e-9) - k + 1
    if count < 2:
        raise ValueError("Expand the range of the independent variable to allow two multiples of your tick locator (option `ticks`).")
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
    if "hue" in p:
        from sage_all import hue
        return hue(p.pop("hue"))
    return p.pop("color", p.pop("rgbcolor", default))


def _line_options(p, default_color="blue"):
    color = _color(p, default_color)
    thickness = p.pop("thickness", p.pop("linewidth", 1.0))
    o = {"color": color, "rgbcolor": color, "thickness": thickness,
         "linestyle": p.pop("linestyle", "-"), "alpha": p.pop("alpha", None),
         "legend_label": p.pop("legend_label", None)}
    if p.get("glow") is not None:
        o["glow"] = p.pop("glow")
    # Keep Sage's thickness on each primitive. Only drawing requires a number.
    if not isinstance(thickness, (list, tuple)):
        o["stroke_width"] = thickness * 1.5
    m = p.pop("marker", None)
    if m and m != "None":
        o["marker"] = m
        o["markersize"] = math.sqrt(p.pop("markersize", 20)) * 0.9
    return o


# ------------------------------------------------------------------ functions

def _samples(f):
    """Whether plot() samples f itself (a symbolic expression: its plot()
    method calls plot()), rather than leaving the picture to f's plot()."""
    from _parents import _is_expression
    return _is_expression(f)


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


def _number(y):
    """y as a float where plot() counts it as a real number: a string or a
    boolean does, a sequence or Python's complex type doesn't."""
    if type(y) is complex or getattr(y, "shape", ()) != ():
        raise TypeError("unable to convert %r to float" % (y,))
    if isinstance(y, complex):
        # (NumPy's float() of a complex scalar is its real part; an element
        # of CC or CDF is a real number only without an imaginary part)
        if y.imag and not hasattr(y, "dtype"):
            raise TypeError("unable to convert %r to float" % (y,))
        y = y.real
    return float(y)


def _plot_raw(f, t):
    """f(t) as a float; a complex value fails (TypeError), as Sage's
    plot of a function with complex values draws nothing."""
    return _number(f(t))


def _plot_value(f, t):
    """f(t) as a finite float, or None where there is nothing to draw."""
    try:
        y = _number(f(t))
    except _PLOT_ERRORS:
        return None
    return y if math.isfinite(y) else None


def _plane_value(f, t):
    """The point f(t) of a plane curve, or None where there is none."""
    try:
        x, y = map(_number, f(t))
    except _PLOT_ERRORS:
        return None
    return (x, y) if math.isfinite(x) and math.isfinite(y) else None


def _plot_jitter():
    import sage_all
    return sage_all.random() - 0.5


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


def _chord_error(a, b, v, fraction):
    if v is None:
        return math.inf if a is not None or b is not None else 0.0
    if a is None or b is None:
        return math.inf
    if isinstance(v, tuple):
        return math.hypot(*(_chord_error(x, y, z, fraction) for x, y, z in zip(a, b, v)))
    return abs(v - ((1 - fraction) * a + fraction * b))


def _sample(f, a, b, plot_points, tolerance, recursion, randomize, extra=()):
    # rewritten from public sources: de Figueiredo, Graphics Gems V, IV.1,
    # and Sage plotting reference, generate_plot_points and plot.
    count = max(2, int(plot_points))
    _admit_samples(count + len(extra))
    delta = (b - a) / (count - 1)
    threshold = float(tolerance) * delta
    depth = int(recursion)
    mesh = [a]
    for i in range(1, count - 1):
        mesh.append(a + (i + (_plot_jitter() if randomize else 0)) * delta)
    mesh.append(b)
    if extra:
        mesh = sorted(set(mesh).union(extra))
    result = [(a, f(a))]
    total = len(mesh)
    for index in range(1, len(mesh)):
        end = mesh[index]
        stack = [(end, f(end), depth)]
        while stack:
            left, u = result[-1]
            right, v, remaining = stack.pop()
            mid = left + (right - left) * 0.5
            if remaining > 0 and left < mid < right:
                w = f(mid)
                split = _chord_error(u, v, w, 0.5) > threshold
                # A midpoint can lie on a chord through an inflection or miss
                # a thin peak. Test more sites before accepting a coarse chord.
                if not split and remaining >= depth - 1:
                    probes = (0.25, 0.75)
                    if remaining == depth:
                        probes += (0.125, 0.375, 0.625, 0.875)
                    for s in probes:
                        q = f(left + (right - left) * s)
                        if _chord_error(u, v, q, s) > threshold:
                            split = True
                            break
                if split:
                    total += 1
                    _admit_samples(total)
                    stack.append((right, v, remaining - 1))
                    stack.append((mid, w, remaining - 1))
                    continue
            result.append((right, v))
    return _without_climbs(f, result, set(mesh))


def _without_climbs(f, samples, mesh):
    """(samples, hits): the samples without those that refinement added next to a place where f
    has no value, if f grows there without bound: the closer such samples are,
    the higher the picture, and 1/x on (0, 2) would be an L.  Where f stays
    bounded, as sqrt(x - 1) at 1, they are kept: the curve is drawn up to its
    end.  A sample that hit a pole but for rounding, as x = 5e-17 for 1/x or
    x = pi for cot(x), counts as one without a value: hits."""
    hits = {t for i, (t, v) in enumerate(samples) if v is not None and _hits_pole(f, samples, i, mesh)}
    samples = [(t, None if t in hits else v) for t, v in samples]
    if all(v is not None for _, v in samples):
        return samples, hits
    away = set()
    for way in (1, -1):
        row = samples[::way]
        for i in range(1, len(row)):
            if row[i][1] is not None or row[i - 1][1] is None or row[i - 1][0] in mesh:
                continue
            j = i - 1
            while row[j][1] is not None and row[j][0] not in mesh:
                j -= 1
            if row[j][1] is not None and (row[i][0] in hits or _climbs(f, row[j], row[i - 1], row[i][0])):
                away.update(t for t, _ in row[j + 1:i])
    return [(t, v) for t, v in samples if t not in away], hits


def _hits_pole(f, samples, i, mesh):
    """Whether the value of sample i is that of a pole missed by rounding
    only.  It is more than twice as large as those at the next places of the
    mesh, and at each halving of the way there |f| grows by at least half of
    its largest step before: 1/x, 1/x^2 and log|x| do, down to the rounding of
    the samples; near a bounded peak, however high, the steps die out."""
    t, v = samples[i]
    sides = []
    for step in (-1, 1):
        j = i + step
        while 0 <= j < len(samples) and samples[j][0] not in mesh:
            j += step
        if 0 <= j < len(samples) and samples[j][1] is not None:
            sides.append(samples[j])
    if not sides:
        return False
    nearest = 32 * math.ulp(max(abs(samples[0][0]), abs(samples[-1][0])))
    for k in range(len(v)) if isinstance(v, tuple) else (None,):
        g = f if k is None else _coordinate(f, k)
        peak, ends = (v, [u for _, u in sides]) if k is None else (v[k], [u[k] for _, u in sides])
        if abs(peak) > 2 * max(map(abs, ends)) and all(_grows(g, t, a, nearest) for a, _ in sides):
            return True
    return False


def _grows(f, t, a, nearest):
    offset = (a - t) * 2.0 ** -10
    last = f(t + offset)
    most = count = 0
    while last is not None and abs(offset) >= 2 * nearest:
        offset *= 0.5
        v = f(t + offset)
        if v is None or abs(v) - abs(last) <= 0.5 * most or abs(v) <= abs(last):
            return False
        most = max(most, abs(v) - abs(last))
        last = v
        count += 1
    return count >= 7


def _climbs(f, far, near, c):
    """Whether |f|, or a coordinate of it, grows without bound from the sample
    far over the sample near to the end of f's domain before c, where f has no
    value."""
    (a, u), (b, v) = far, near
    if isinstance(v, tuple):
        return any(_climbs(_coordinate(f, k), (a, u[k]), (b, v[k]), c) for k in range(len(v)))
    if abs(v) <= abs(u):
        return False
    if abs(v) > 1e100:
        return True
    tiny = abs(a - c) * 2.0 ** -60
    while abs(b) > tiny or abs(c) > tiny:
        mid = b + (c - b) * 0.5
        if mid == b or mid == c:
            break
        if f(mid) is None:
            c = mid
        else:
            b = mid
    else:
        c = 0.0
    return _runs_off(f, c, a)


class _Asymptote(float):
    """A parameter at which a curve goes off to infinity.  line = (0, x) or
    (1, y) is the vertical or horizontal line the curve nears there; None
    when it has neither."""
    line = None


def _runs_off(f, c, end):
    """Whether |f| grows without bound as t goes from end to c.

    A bounded function's steps die out as the distance to c is halved, those
    of a pole of any order (or of a logarithm) don't.  Close to c rounding may
    end the growth early: 1/(cos(t) - 1) has no value below 1e-8.  So the
    steps up to that place decide, if the values there are jagged."""
    nearest = 1024 * math.ulp(c)
    steps = []
    last = None
    offset = end - c
    ended = False
    for _ in range(60):
        t = c + offset
        if t == c or abs(offset) < nearest:
            break
        v = f(t)
        if last is not None:
            if v is None and abs(last) > 1e100 and len(steps) > 2 and min(steps[-3:]) > 0:
                return True  # (past the largest float)
            if v is None or (v > 0) != (last > 0) or abs(v) <= abs(last):
                if len(steps) >= 12:
                    ended = True
                    break
                steps = []
            else:
                steps.append(abs(v) - abs(last))
        last = v
        offset *= 0.5
    if ended:
        if not _jagged(f, c, offset):
            return False
        del steps[-3:]
    if len(steps) < 9:
        return False
    late = steps[-9:]
    return min(late) > 0 and late[-1] >= 0.5 * late[0]


def _jagged(f, c, offset):
    """Whether rounding shows in f at distances from c around offset: its
    values go up and down or stand still again and again, or are missing in
    places, where a smooth function has one top or one level."""
    changes = 0
    way = None
    last = f(c + offset * 8)
    for k in range(1, 65):
        v = f(c + offset * 8 * 0.5 ** (k / 8))
        now = None if v is None or last is None else (v > last) - (v < last)
        if k > 1 and now != way:
            changes += 1
        way, last = now, v
    return changes > 2


def _limit(f, c, left, right):
    """The value a function nears at c from both sides, or None."""
    sides = []
    for end in (left, right):
        near = max(abs(end - c) * 2.0 ** -40, 1024 * math.ulp(c))
        sides.append(f(c + math.copysign(near, end - c)))
    u, v, a, b = sides + [f(left), f(right)]
    if None in (u, v, a, b) or abs(u - v) > 1e-6 * (abs(u) + abs(a - b)):
        return None
    return u + (v - u) * 0.5


def _asymptote(f, c, left, right, place):
    """The _Asymptote at parameter c of a function or a plane curve sampled
    at left < c < right, or None if it doesn't run off to infinity on both
    sides: at a hole or a jump it doesn't.  place maps c to x."""
    if not left < c < right:
        return None
    first = f(left)
    if first is None or f(right) is None:
        return None
    if not isinstance(first, tuple):
        if not (_runs_off(f, c, left) and _runs_off(f, c, right)):
            return None
        pole = _Asymptote(place(c))
        pole.line = 0, float(pole)
        return pole
    parts = [_coordinate(f, k) for k in (0, 1)]
    off = [_runs_off(q, c, left) and _runs_off(q, c, right) for q in parts]
    if not any(off):
        return None
    pole = _Asymptote(place(c))
    if not all(off):
        k = off.index(False)
        at = _limit(parts[k], c, left, right)
        if at is not None:
            pole.line = k, at
    return pole


def _coordinate(f, k):
    def part(t):
        v = f(t)
        return None if v is None else v[k]
    return part


def _pole_between(f, left, right, u, v):
    """Where a function that changes sign from left to right may have a pole
    of odd order: a parameter, or None if it passes through 0."""
    if not (u < 0 < v or v < 0 < u):
        return None
    peak = max(abs(u), abs(v))
    while True:
        mid = left + (right - left) * 0.5
        if not left < mid < right:
            return left if abs(u) > abs(v) else right
        w = f(mid)
        if w is None:
            return mid
        if w == 0:
            return None
        if (u < 0) == (w < 0):
            left, u = mid, w
        else:
            right, v = mid, w
        if max(abs(u), abs(v)) < peak:
            return None


def _peak_pole(f, a, b, c):
    """Where |f| may have a pole of even order, given three samples (t, f(t))
    of one sign with the largest in the middle: a parameter, or None."""
    left, u = a
    center, v = b
    right, w = c
    if (None in (u, v, w) or not (u > 0 and v > 0 and w > 0 or u < 0 and v < 0 and w < 0)
            or not (abs(u) < abs(v) >= abs(w))):
        return None
    early = 0.0
    for count in range(1100):
        l = left + (center - left) * 0.5
        r = center + (right - center) * 0.5
        if not left < l < center < r < right:
            break
        y, z = f(l), f(r)
        if y is None or z is None:
            return l if y is None else r
        if count == 8:
            early = abs(v)
        elif count == 12 and abs(v) - early < 1e-3 * early and min(abs(y), abs(z)) > 0.9 * abs(v):
            return None  # (a smooth maximum is flat by now, a pole still grows)
        if abs(y) > abs(v):
            right, center, v = center, l, y
        elif abs(z) > abs(v):
            left, center, v = center, r, z
        else:
            left, right = l, r
    return center


def _asymptote_beside(f, c, samples, i, j, place):
    """The _Asymptote at c between samples i and j.  Where those are so close
    to c that rounding hides whether the curve runs off, the samples up to
    64, 4096 and 262144 times as far away are asked too."""
    seen = None
    least = 2.0 ** 24 * math.ulp(c)
    gaps = max(c - samples[i][0], least), max(samples[j][0] - c, least)
    for far in (1, 64, 4096, 262144):
        while i > 0 and c - samples[i][0] < far * gaps[0] and samples[i - 1][1] is not None:
            i -= 1
        while j + 1 < len(samples) and samples[j][0] - c < far * gaps[1] and samples[j + 1][1] is not None:
            j += 1
        if (i, j) != seen:
            pole = _asymptote(f, c, samples[i][0], samples[j][0], place)
            if pole is not None:
                return pole
        seen = i, j
    return None


def _pole_near(f, samples, i, place):
    """The _Asymptote between samples i - 1 and i, or around sample i."""
    (left, u), (right, v) = samples[i - 1], samples[i]
    last = samples[i + 1] if i + 1 < len(samples) else (None, None)
    for k in range(len(v)) if isinstance(v, tuple) else (None,):
        g, a, b, c = f, u, v, last[1]
        if k is not None:
            g, a, b, c = _coordinate(f, k), u[k], v[k], None if c is None else c[k]
        where = _pole_between(g, left, right, a, b)
        if where is not None:
            pole = _asymptote_beside(f, where, samples, i - 1, i, place)
            if pole is not None:
                return pole
        where = _peak_pole(g, (left, a), (right, b), (last[0], c))
        if where is not None:
            pole = _asymptote_beside(f, where, samples, i - 1, i + 1, place)
            if pole is not None:
                return pole
    return None


def _pieces(data, exclude, poles=False):
    pieces = []
    part = []
    cuts = iter(sorted(exclude))
    cut = next(cuts, None)
    for t, *point in data:
        marker = None
        cutting = False
        while cut is not None and cut <= t:
            cutting = True
            marker = marker or getattr(cut, "line", None)
            cut = next(cuts, None)
        if cutting and part:
            pieces.append(part)
            if poles == 'show' and marker is not None:
                axis, at = marker
                lo, hi = sorted((part[-1][1 - axis], point[1 - axis]))
                if lo * hi > 0:
                    lo, hi = min(lo, 0), max(hi, 0)
                pieces.append(_PoleLine([(at, lo), (at, hi)] if axis == 0 else [(lo, at), (hi, at)]))
            part = []
        part.append(tuple(point))
    if part:
        pieces.append(part)
    return pieces


class _PoleLine(list):
    pass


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


def _balance(f, part, tolerance):
    """Move samples of a piece that ends at a cut to where its chords miss the
    function most, as beside a pole: the values grow there without bound.
    The rest of the piece stays fine: a chord may miss by four times the
    tolerance, by a thousandth of the value or by as much as before there.
    It ends when no chord misses by 1/10000 of the height of the piece, less
    than a picture shows, and calls f at most six times for each sample, or
    1500 times where the samples are few."""
    # On a quadratic arc the midpoint deviation scales as width squared.
    # Equal shares of its square root give approximately equal errors.
    if len(part) < 3:
        return part
    from bisect import bisect_right

    def deviation(a, u, b, v):
        return _chord_error(u, v, f(a + (b - a) * 0.5), 0.5)

    starts = [a for a, _, _ in part]
    errors = before = [deviation(a, u, b, v) for (a, _, u), (b, _, v) in zip(part, part[1:])]
    worst = max(errors)
    heights = [v for _, _, v in part]
    enough = max(tolerance, 1e-4 * (max(heights) - min(heights)))
    calls = max(5 * len(part), 1500)

    # (a move is refused, if at all, by a chord far from the pole: those are looked at first)
    pole_first = errors.index(worst) < len(errors) // 2

    def moved(weights):
        """The piece with its samples at equal shares of the weights and what
        its chords miss by, or None at the first that misses by too much."""
        nonlocal calls
        step = sum(weights) / len(weights)
        start = j = 0
        places = [part[0][0]]
        for i in range(1, len(weights)):
            target = i * step
            while j + 1 < len(weights) and start + weights[j] < target:
                start += weights[j]
                j += 1
            t = part[j][0] + (part[j + 1][0] - part[j][0]) * ((target - start) / weights[j])
            if not places[-1] < t < part[-1][0]:
                return None
            places.append(t)
        places.append(part[-1][0])
        values = [part[0][2]] + [None] * (len(places) - 2) + [part[-1][2]]
        missed = [0.0] * len(weights)
        for i in reversed(range(len(weights))) if pole_first else range(len(weights)):
            if calls < 2:
                return None
            n = i if pole_first else i + 1
            if values[n] is None:
                calls -= 1
                values[n] = f(places[n])
                if values[n] is None:
                    return None
            a, b, u, v = places[i], places[i + 1], values[i], values[i + 1]
            calls -= 1
            error = deviation(a, u, b, v)
            k = bisect_right(starts, a) - 1
            allowed = max(4 * tolerance, 1e-3 * min(abs(u), abs(v)), before[k])
            while error > allowed and starts[k + 1] < b:
                k += 1
                allowed = max(allowed, before[k])
            if error > allowed or error >= worst:
                return None
            missed[i] = error
        return list(zip(places, places, values)), missed

    floors = [0.25, 0.5, 1, 2, 4]
    while floors and math.isfinite(worst) and worst > enough:
        roots = [math.sqrt(e) for e in errors]
        unit = sum(roots) / len(roots)
        found = moved([max(e, unit * floors[0]) if floors[0] < 1 else e + unit * floors[0] for e in roots])
        if found is None:
            floors.pop(0)
        else:
            part, errors = found
            worst = max(errors)
    return part


def _sampled(f, a, b, p, log=False):
    """Sample f, a function of the parameter whose values are finite floats,
    pairs of them, or None: the samples (t, x, y), the cuts between them and
    the extra parameters beside excluded points."""
    excluded = p.pop("exclude", None)
    if excluded is None:
        excluded = ()
    elif hasattr(excluded, "rhs"):
        excluded = _equation_roots(excluded)
    elif not isinstance(excluded, (list, tuple)):
        raise ValueError("exclude needs to be a list of numbers or an equation")
    _admit_samples(len(excluded) * 3)
    cuts = {float(x) for x in excluded if a <= float(x) <= b}
    left, right = (math.log(a), math.log(b)) if log else (a, b)

    def parameter(t):
        if not log:
            return t
        return a if t == left else b if t == right else math.exp(t)

    sites = {math.log(x) if log else x for x in cuts}
    offset = (right - left) / 1000
    extra = {x + d for x in sites for d in (-offset, offset) if left < x + d < right}

    def value(t):
        return None if t in sites else f(parameter(t))

    depth = int(p.pop("adaptive_recursion", 5))
    count = max(2, int(p.pop("plot_points", 200)))
    tolerance = float(p.pop("adaptive_tolerance", 0.01))
    samples, hits = _sample(value, left, right, count, tolerance, depth,
                            p.pop("randomize", False), extra | sites)
    good = []
    scalar = True
    poles = p.get("detect_poles")
    for i, (t, v) in enumerate(samples):
        x = parameter(t)
        inside = 0 < i < len(samples) - 1
        if v is None:
            pole = None
            if poles and inside and t not in sites:
                if t in hits:
                    around = samples[:i] + [(t, value(t))] + samples[i + 1:]
                    if None not in (samples[i - 1][1], samples[i + 1][1]):
                        pole = _pole_near(value, around, i, parameter)
                        if pole is None:
                            pole = _pole_near(value, around, i + 1, parameter)
                else:
                    pole = _asymptote_beside(value, t, samples, i - 1, i + 1, parameter)
            cuts.add(x if pole is None else pole)
            continue
        if poles and i and samples[i - 1][1] is not None:
            pole = _pole_near(value, samples, i, parameter)
            if pole is not None:
                cuts.add(pole)
        if isinstance(v, tuple):
            scalar = False
            good.append((x, *v))
        else:
            good.append((x, x, v))
    asymptotes = sorted(c for c in cuts if isinstance(c, _Asymptote))
    for one, two in zip(asymptotes, asymptotes[1:]):
        # (two so close look like one, and mostly are: the values between are rounding, as those of 1/(cos(x) - 1) near 0)
        if two - one < 2.0 ** -20 * (abs(one) if log else b - a):
            good = [point for point in good if not one <= point[0] <= two]
    for pole in asymptotes:
        # (tan(x) at the double next to pi/2 is 1.6e16: which side of the pole such a sample is on, and so its sign, is a
        # matter of rounding, and on the wrong side the curve would cross the pole)
        near = 2.0 ** -30 * (abs(pole) if log else b - a)
        good = [point for point in good if abs(point[0] - pole) > near]
    if cuts and good and scalar and depth > 0 and not log and not sites:
        from bisect import bisect_left
        starts = [t for t, _, _ in good]
        first = 0
        limit = tolerance * (b - a) / (count - 1)
        for end in sorted({bisect_left(starts, c) for c in cuts} | {len(good)}):
            good[first:end] = _balance(f, good[first:end], limit)
            first = end
    return good, cuts, {parameter(t) for t in extra}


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


def _curve_option(value, i, default=None):
    if isinstance(value, dict):
        return value.get(i, default)
    if isinstance(value, (list, tuple)):
        return value[i] if i < len(value) else default
    if isinstance(value, str) and value == "automatic":
        return default
    return value


def _plot_many(draw, functions, args, options):
    """Distribute indexed options and share scalar options across curves."""
    g = Graphics()
    colors = _color(options, None)
    # A numeric RGB(A) sequence is itself one color.
    rgb = (isinstance(colors, (list, tuple)) and len(colors) in (3, 4)
           and all(not isinstance(c, (str, tuple, list)) for c in colors))
    shared = rgb or not (colors is None or isinstance(colors, (list, tuple, dict)))
    styles = ("-", "--", "-.", ":")
    for i, fi in enumerate(functions):
        o = dict(options)
        color = colors if rgb else _curve_option(colors, i)
        # Sage spaces successive hues by the golden ratio, starting at blue,
        # and fills with a lighter shade of the same hue.
        turn = 0.66666666666666 + i * 0.61803398875
        if color is None:
            from _sage_interact import Color
            from sage_all import hue
            color = Color(hue(turn, 1, 0.8))
        o["color"] = color
        if "legend_label" in o:
            o["legend_label"] = _curve_option(o["legend_label"], i, str(fi))
        if "linestyle" in o:
            o["linestyle"] = _curve_option(o["linestyle"], i, styles[i % len(styles)])
        fill = _curve_option(o.get("fill"), i)
        if isinstance(fill, (list, tuple)):
            # A single index denotes the curve to fill against.
            index = fill[0]
            fill = functions[index] if -len(functions) <= index < len(functions) else None
        o["fill"] = fill
        paint = _curve_option(o.get("fillcolor", "automatic"), i, "automatic")
        if paint == "automatic":
            import colorsys
            paint = "gray" if shared else colorsys.hls_to_rgb(turn % 1, 0.85, 1)
        o["fillcolor"] = "gray" if paint is None else paint
        g = g + draw(fi, *args, **o)
    return g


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
        sage: len(plot(lambda z: z, (1, 0), **K))
        0
        sage: list(plot(lambda z: z, (1, 100), scale='semilogx', **K)[0].xdata)
        [1.0, 10.000000000000002, 100.0]

    Every sample is drawn, also those beside an excluded point and a single
    one between two gaps (Sage leaves some of them out: its exclude= example
    here starts with [0.0] alone, and it draws no 1/z from three samples)::

        sage: [list(p.xdata) for p in plot(lambda z: z, (0, 1), exclude=[.5], **K)]  # sagebrush only
        [[0.0, 0.499], [0.501, 1.0]]
        sage: [list(p.xdata) for p in plot(lambda z: 1/z, (-1, 1), **K)]  # sagebrush only
        [[-1.0], [1.0]]

    A value that is no real number (None, a tuple, a complex number, NaN, an
    infinity) or a ZeroDivisionError, ValueError or TypeError leaves a gap.
    detect_poles='show' marks a gap or a jump by a dashed line only where the
    function runs off to infinity on both sides::

        sage: hole = lambda t: t if t else float('nan')
        sage: [len(plot(f, (-1, 1), detect_poles='show', plot_points=5)) for f in (hole, lambda t: 1/t, floor)]  # sagebrush only
        [2, 3, 1]

    The samples are evenly spaced, so that the same call gives the same
    picture (Sage moves them at random by default).  With randomize=True each
    interior sample moves by (random() - 1/2)*delta, as in Sage, but with
    Sagebrush's random(), whose stream differs from Sage's (Sage:
    0.31979364098031554 here)::

        sage: set_random_seed(107); plot(lambda z: z, (0, 1), plot_points=3, adaptive_recursion=0, randomize=True)[0].xdata[1]  # sagebrush only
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
        return _plot_many(plot, f, args, options)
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
    good, cuts, extra = _sampled(lambda t: _plot_value(fn, t), a, b, p, log=gopts.get("scale") in ("semilogx", "loglog"))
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
            base = 0.0 if fill is True or fill == "axis" else min(ys) if fill == "min" else max(ys) if fill == "max" else float(fill)
            poly = [(pts[0][0], base)] + pts + [(pts[-1][0], base)]
        prims.append(Polygon([q[0] for q in poly], [q[1] for q in poly],
                             color=lo["color"] if fillcolor in (None, "automatic") else fillcolor, alpha=fillalpha))
    prims += _piece_lines(pieces, lo, options)
    return Graphics(prims, **gopts)


def _piece_lines(pieces, lo, options):
    for name in options if pieces else ():
        if name not in _CURVE_OPTIONS and name not in _SHOW_OPTIONS:
            raise RuntimeError("error in line(): option %r not valid" % (name,))
    lines = []
    for part in pieces:
        style = dict(lo)
        if isinstance(part, _PoleLine):
            style.update(linestyle="--", legend_label=None)
        elif lines:
            style["legend_label"] = None
        xs, ys = zip(*part)
        lines.append(Line(xs, ys, **style))
    return lines


def _plane_curve(f, args, options, radius=None):
    a, b = _range(args, options)
    if a == b:
        raise ValueError("plot start point and end point must be different")
    gopts, p = _split(options)
    # (equal units only where both axes have the same scale)
    scale = gopts.get("scale")
    name = scale[0] if isinstance(scale, (list, tuple)) and scale else scale
    if radius is None and name in ("semilogx", "semilogy"):
        gopts["aspect_ratio"] = "automatic"
    gopts.setdefault("aspect_ratio", 1.0)
    if a > b:
        return Graphics([], **gopts)
    good, cuts, extra = _sampled(lambda t: _plane_value(f, t), a, b, p)
    pieces = _pieces(good, cuts, p.get("detect_poles"))
    lo = _line_options(p)
    prims = []
    fill = p.get("fill")
    if fill is not None and fill is not False and good:
        pts = [(x, y) for t, x, y in good]
        if radius is not None:
            if fill is True or fill == "axis":
                fill = 0
            elif fill in ("min", "max"):
                fill = (min if fill == "min" else max)(radius(t) for t, _, _ in good)
            base = _callable(fill)
            back = [_polar_point(base, t) for t, _, _ in reversed(good) if t not in extra]
            pts = back + pts
        color = p.get("fillcolor")
        if color is None or color == "automatic":
            color = (0.5, 0.5, 0.5)
        prims.append(Polygon(*zip(*pts), color=color, alpha=p.get("fillalpha", 0.5), thickness=0))
    return Graphics(prims + _piece_lines(pieces, lo, options), **gopts)


def parametric_plot(funcs, *args, **options):
    """The curve (x(t), y(t)) for t in a range (t, a, b) or (a, b), with equal
    units on both axes unless aspect_ratio= says otherwise; with three
    functions, a curve or a surface in space.  Takes the options of plot().

    EXAMPLES::

        sage: t = var('t')
        sage: parametric_plot((cos(t), sin(t)), (t, 0, 2*pi))
        Graphics object consisting of 1 graphics primitive
        sage: parametric_plot((cos(t), sin(t)^3), (t, 0, 2*pi), fill=True, color='green')
        Graphics object consisting of 2 graphics primitives
        sage: g = parametric_plot([lambda t: t, lambda t: t^2], (0, 2), plot_points=3, adaptive_recursion=0, randomize=False)
        sage: list(zip(g[0].xdata, g[0].ydata)), g.aspect_ratio()
        ([(0.0, 0.0), (1.0, 1.0), (2.0, 4.0)], 1.0)
        sage: parametric_plot((t, t^2), (t, 1, 10), scale='semilogy').aspect_ratio()
        'automatic'
    """
    coords = tuple(funcs)
    if len(coords) == 3 and len(args) in (1, 2):
        from sage_plot3d import parametric_plot3d
        return parametric_plot3d(coords, *args, **options)
    if len(coords) != 2 or len(args) != 1 or not isinstance(args[0], (list, tuple)):
        raise ValueError("the number of functions and the number of variable ranges is not a supported combination for a 2d or 3d parametric plots")
    x, y = map(_callable, coords)
    return _plane_curve(lambda t: (x(t), y(t)), args, options)


def _polar_point(radius, t):
    r = _number(radius(t))
    return r * math.cos(t), r * math.sin(t)


def polar_plot(r, *args, **options):
    """The curve with radius r(t) at the angle t, for t in a range (t, a, b)
    or (a, b); a list of functions gives a curve for each.  fill=True fills
    from the origin, fill=g from the curve g(t).  Takes the options of plot().

    EXAMPLES::

        sage: t = var('t')
        sage: polar_plot(sin(5*t)^2, (t, 0, 2*pi), color='blue')
        Graphics object consisting of 1 graphics primitive
        sage: polar_plot([1 + cos(t), 2], (t, 0, 2*pi), fill={0: 2, 1: False}, fillcolor='orange')
        Graphics object consisting of 3 graphics primitives
        sage: g = polar_plot(lambda t: 2, (0, pi), plot_points=3, adaptive_recursion=0, randomize=False)
        sage: [(round(x, 6), round(y, 6)) for x, y in zip(g[0].xdata, g[0].ydata)]
        [(2.0, 0.0), (0.0, 2.0), (-2.0, 0.0)]
    """
    if isinstance(r, (tuple, list)):
        return _plot_many(polar_plot, r, args, options)
    radius = _callable(r)
    return _plane_curve(lambda t: _polar_point(radius, t), args, options, radius)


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
    if not pts:
        return Graphics()
    if plotjoined:
        return line(pts, **options)
    return point(pts, **options)


def _log_plot(fn, scale, args, kwds):
    if "scale" in kwds:
        raise TypeError("sage.plot.plot.%s() got multiple values for keyword argument 'scale'" % fn.__name__)
    kwds.setdefault("base", 10)
    return fn(*args, scale=scale, **kwds)


def list_plot_loglog(data, plotjoined=False, **kwds):
    """Like list_plot, with both axes on a logarithmic scale."""
    return _log_plot(list_plot, "loglog", (data, plotjoined), kwds)


def list_plot_semilogx(data, plotjoined=False, **kwds):
    """Like list_plot, with the x axis on a logarithmic scale."""
    return _log_plot(list_plot, "semilogx", (data, plotjoined), kwds)


def list_plot_semilogy(data, plotjoined=False, **kwds):
    """Like list_plot, with the y axis on a logarithmic scale."""
    return _log_plot(list_plot, "semilogy", (data, plotjoined), kwds)


def plot_loglog(funcs, *args, **kwds):
    """Like plot, with both axes on a logarithmic scale."""
    return _log_plot(plot, "loglog", (funcs, *args), kwds)


def plot_semilogx(funcs, *args, **kwds):
    """Like plot, with the x axis on a logarithmic scale."""
    return _log_plot(plot, "semilogx", (funcs, *args), kwds)


def plot_semilogy(funcs, *args, **kwds):
    """Like plot, with the y axis on a logarithmic scale."""
    return _log_plot(plot, "semilogy", (funcs, *args), kwds)


def plot_step_function(v, vertical_lines=True, **kwds):
    """Draw sorted (x, y) samples, holding each value until the next x."""
    pts = sorted(v)
    if len(pts) < 2:
        return Graphics()
    if vertical_lines:
        path = [pts[0]]
        for x, y in pts[1:]:
            path.extend([(x, path[-1][1]), (x, y)])
        return line2d(path, **kwds)
    gopts, p = _split(kwds)
    style = _line_options(p)
    return Graphics([Line([float(x), float(u)], [float(y), float(y)], **style)
                     for (x, y), (u, _) in zip(pts, pts[1:])], **gopts)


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


class _PointSet(Points):
    def __repr__(self):
        return "Point set defined by %d point(s)" % len(self.xs)


def _rectangular(data):
    # Scatter and histogram first form a rectangular array of samples.
    width = len(data[0]) if data and _seq(data[0]) else None
    if any((len(q) if _seq(q) else None) != width for q in data):
        raise ValueError("setting an array element with a sequence. The requested array has an inhomogeneous shape "
                         "after 1 dimensions. The detected shape was (%d,) + inhomogeneous part." % len(data))


class _SageBounds:
    def get_minmax_data(self):
        """The primitive's extent before Graphics widens a constant axis."""
        return dict(zip(("xmin", "xmax", "ymin", "ymax"), self.bbox()))


def _plot_colors(value, alpha=None):
    """Read one RGB(A) value or a sequence of paints at draw time."""
    import re
    from _graphics import CSS_COLORS, to_color
    if not _seq(value) or (len(value) and not isinstance(value[0], str) and not _seq(value[0])):
        value = [value]
    colors = []
    for c in value:
        if _seq(c):
            if len(c) not in (3, 4) or not all(0 <= float(v) <= 1 for v in c):
                raise ValueError("Invalid RGBA argument: %r" % (c,))
            c = tuple(c)
        paint = to_color(c)
        if not paint or (paint.lower() not in CSS_COLORS and paint.lower() != "none" and
                         not re.fullmatch("#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})", paint)):
            raise ValueError("Invalid color: %r" % (c,))
        if isinstance(c, tuple) and len(c) == 4 and alpha is None and float(c[3]) < 1:
            rgb = tuple(round(float(v) * 255) for v in c[:3])
            paint = "rgba(%d, %d, %d, %g)" % (rgb + (float(c[3]),))
        colors.append(paint)
    return colors


class _ScatterPlot(_SageBounds, Points):
    def svg(self, P):
        o = self.options
        sizes = o.get("sizes")
        marker = o["marker"]
        if marker in ("", " ", "none", "None"):
            return ""
        if marker is not None and marker not in tuple(".,ov^<>spP*hH+xXDd|_8"):
            if not isinstance(marker, str) or marker in ("1", "2", "3", "4") or marker.startswith("$"):
                raise NotImplementedError("scatter_plot does not support marker %r" % (marker,))
            raise ValueError("Unrecognized marker style %r" % (marker,))
        alpha = o.get("alpha", 1)
        colors = _plot_colors(o["facecolor"], alpha) if o["facecolor"] is not None else [TAB10[0]]
        edge = o["edgecolor"]
        if isinstance(edge, str) and edge.lower() == "face":
            edges = colors
        else:
            edges = _plot_colors(edge, alpha) if edge is not None else None
        if sizes is not None and len(sizes) != len(self.xs):
            raise ValueError("s must be a scalar, or float array-like with the same size as x and y")
        if len(colors) not in (1, len(self.xs)):
            raise ValueError("'c' argument has %d elements, which is inconsistent with 'x' and 'y' with size %d."
                             % (len(colors), len(self.xs)))
        from _graphics import _markers
        return _markers(P, self.xs, self.ys, marker, o.get("size"), colors, o.get("alpha"),
                        sizes, edges, o.get("linewidth"))

    def __repr__(self):
        return "Scatter plot graphics primitive on %d data points" % len(self.xs)


def scatter_plot(datalist, **options):
    """Plot the first two columns as markers with separate face and edge colors."""
    pts = _listed(datalist)
    _rectangular(pts)
    gopts, p = _split(options)
    if not pts:
        return Graphics([], **gopts)
    if not _seq(pts[0]):
        raise IndexError("too many indices for array: array is 1-dimensional, but 2 were indexed")
    p.setdefault("facecolor", "#fec7b8")
    p.setdefault("edgecolor", "black")
    p.setdefault("marker", "o")
    p.setdefault("markersize", 50)
    p.setdefault("zorder", 5)
    size = p["markersize"]
    if _seq(size) and len(size) != 1:
        p["sizes"] = [math.sqrt(float(v)) * 50 / 72 for v in size]
    else:
        p["size"] = math.sqrt(float(size[0] if _seq(size) else size)) * 50 / 72
    return _g(_ScatterPlot([q[0] for q in pts], [q[1] for q in pts], **p), gopts)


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
    o["faceted"] = p.get("faceted", False)
    o["markeredgecolor"] = p.get("markeredgecolor")
    o["edgecolor"] = o["markeredgecolor"] or (o["color"] if o["faceted"] else None)
    o["zorder"] = p.get("zorder")
    if p.get("glow") is not None:
        o["glow"] = p["glow"]
    return _g(_PointSet([q[0] for q in pts], [q[1] for q in pts], **o), gopts)


points = point2d = point


class _SageText(Text):
    def __repr__(self):
        return "Text '%s' at the point (%s,%s)" % (self.string, self.x, self.y)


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
    o["axis_coords"] = p.get("axis_coords", False)
    if o["axis_coords"]:
        o["coords"] = "axes fraction"
    T = _SageText(_label(string), xy[0], xy[1], **o)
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
    Sage draws it (the ranges are not widened to the canvas)::

        sage: 'data-xr="0.0 4.0" data-yr="0.0 1.0"' in polygon([(0, 0), (4, 0), (0, 1)])._svg()  # sagebrush only
        True

    The figure takes the plot's shape, as Sage's cropped picture does (a
    square plot a square picture; given ranges kept; a wide one at most
    Sage's 6.4 inches wide)::

        sage: 'width="485" height="460"' in plot(x, (x, 0, 4), aspect_ratio=1)._svg()  # sagebrush only
        True
        sage: 'data-xr="-1.0 4.0" data-yr="0.0 4.0"' in plot(x, (x, 0, 4), xmin=-1, aspect_ratio=1)._svg()  # sagebrush only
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
    o = {"color": _color(p), "alpha": p.get("alpha"), "edge_alpha": p.pop("alpha", None), "fill": p.pop("fill", True),
         "edgecolor": p.pop("edgecolor", None), "thickness": p.pop("thickness", 1),
         "legend_label": p.pop("legend_label", None)}
    if "linestyle" in p:
        o["linestyle"] = p.pop("linestyle")
    o["zorder"] = p.get("zorder")
    if not o["fill"]:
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
    if a == b:
        n = 1
    return [(cx + r * math.cos(a + (b - a) * i / n), cy + r * math.sin(a + (b - a) * i / n)) for i in range(n + 1)]


class _Ellipse(_SageBounds, Polygon):
    def __repr__(self):
        return "Ellipse centered at %s with radii %s and angle %s" % (self.center, self.radii, self.angle)


class _Arc(_SageBounds, Line):
    def _minmax(self):
        # The view uses parameter angles, the path uses the actual rays.
        a, b = self.sector
        if a == b or b - a >= 2 * math.pi:
            a, b = 0, 2 * math.pi
        xs, ys = _ellipse_points(self.center, self.radii, self.angle, a, b)
        return min(xs), max(xs), min(ys), max(ys)

    bbox = _minmax

    def __repr__(self):
        return ("Arc with center (%s,%s) radii (%s,%s) angle %s inside the sector (%s,%s)"
                % (self.center + self.radii + (self.angle,) + self.sector))


def _ellipse_points(center, radii, angle, start, end):
    # Include the stationary points of both rotated coordinates so the
    # bounding box does not depend on the angular sampling step.
    x, y = center
    a, b = radii
    c, s = math.cos(angle), math.sin(angle)
    ts = [start, end] if start == end else [start + (end - start) * i / 120 for i in range(121)]
    for t in (math.atan2(-b*s, a*c), math.atan2(b*c, a*s)):
        for u in (t, t + math.pi):
            v = start + (u - start) % (2 * math.pi)
            if start < v < end:
                ts.append(v)
    xs, ys = [], []
    for t in sorted(ts):
        u, v = a * math.cos(t), b * math.sin(t)
        xs.append(x + u*c - v*s)
        ys.append(y + u*s + v*c)
    return xs, ys


def _round_shape(prim, gopts):
    if _scale(gopts)[0] not in ("semilogx", "semilogy"):
        gopts.setdefault("aspect_ratio", 1.0)
    return _g(prim, gopts)


def ellipse(center, r1, r2, angle=0, **options):
    """An ellipse with semiaxes r1, r2, rotated counterclockwise in radians."""
    if len(center) == 3:
        raise NotImplementedError("plotting ellipse in 3D is not implemented")
    center, radii = tuple(map(float, center)), (float(r1), float(r2))
    if min(radii) <= 0:
        raise ValueError("both radii must be positive")
    angle = float(angle) % (2 * math.pi)
    xs, ys = _ellipse_points(center, radii, angle, 0, 2 * math.pi)
    gopts, p = _split(options)
    color = _color(p, None)
    prim = _Ellipse(xs, ys, fill=p.get("fill", False), color=color or p.get("facecolor", "blue"),
                    edgecolor=color or p.get("edgecolor", "blue"), thickness=p.get("thickness", 1),
                    stroke_width=float(p.get("thickness", 1)) * 1.5,
                    alpha=p.get("alpha"), edge_alpha=p.get("alpha"), linestyle=p.get("linestyle", "-"),
                    zorder=p.get("zorder", 5), legend_label=p.get("legend_label"))
    if color is not None:
        prim.options["rgbcolor"] = color
    prim.center, prim.radii, prim.angle = center, radii, angle
    return _round_shape(prim, gopts)


def arc(center, r1, r2=None, angle=0.0, sector=(0.0, 2 * math.pi), **options):
    """The open arc of a circle or rotated ellipse between two angles in radians."""
    if len(center) == 3:
        raise NotImplementedError
    center = tuple(map(float, center))
    a, b = float(r1), float(r1 if r2 is None else r2)
    if min(a, b) <= 0:
        raise ValueError("the radii must be positive real numbers")
    if len(sector) != 2:
        raise ValueError("the sector must consist of two angles")
    start, end = sorted(map(float, sector))
    angle = float(angle)
    # The sector specifies rays in the ellipse's local frame. Convert
    # their angles to the parameter of (a cos(t), b sin(t)).
    u, v = (math.atan2(a * math.sin(t), b * math.cos(t)) for t in (start, end))
    if start == end:
        v = u
    elif (end - start) % (2 * math.pi):
        v = u + (v - u) % (2 * math.pi)
    else:
        v = u + 2 * math.pi
    xs, ys = _ellipse_points(center, (a, b), angle, u, v)
    gopts, p = _split(options)
    prim = _Arc(xs, ys, zorder=p.get("zorder", 5), **_line_options(p))
    prim.center, prim.radii, prim.angle, prim.sector = center, (a, b), angle, (start, end)
    return _round_shape(prim, gopts)


class _Disk(_SageBounds, Polygon):
    def __repr__(self):
        return "Disk defined by (%s,%s) with r=%s spanning %s radians" % (self.center + (self.radius, self.angle))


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
         "thickness": p.pop("thickness", 1) * 1.5, "alpha": p.get("alpha"), "edge_alpha": p.pop("alpha", None),
         "legend_label": p.pop("legend_label", None), "linestyle": p.pop("linestyle", "-")}
    return Graphics([Polygon([q[0] for q in pts], [q[1] for q in pts], **o)], **gopts)


def disk(center, radius, angle=(0, 2 * math.pi), **options):
    """A filled sector: disk((0, 0), 1, (0, pi/2), color='orange')

    EXAMPLES::

        sage: disk((0, 0), 1, (0, pi/2))
        Graphics object consisting of 1 graphics primitive
    """
    gopts, p = _split(options)
    x, y = map(float, center)
    a, b = map(float, angle)
    r = float(radius)
    span = (b - a) % (2 * math.pi) or (0 if a == b else 2 * math.pi)
    pts = _arc((x, y), r, a, a + span)
    if span < 2 * math.pi:
        pts.insert(0, (x, y))
    color = _color(p)
    prim = _Disk([q[0] for q in pts], [q[1] for q in pts], color=color, edgecolor=color,
                 fill=p.get("fill", True), thickness=p.get("thickness", 0),
                 stroke_width=float(p.get("thickness", 0)) * 1.5,
                 alpha=p.get("alpha"), edge_alpha=p.get("alpha"), legend_label=p.get("legend_label"),
                 data_bbox=(x-abs(r), x+abs(r), y-abs(r), y+abs(r)))
    prim.center, prim.radius, prim.angle = (x, y), r, (a, b)
    return _round_shape(prim, gopts)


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


class _Histogram(_SageBounds, Rects):
    def bbox(self):
        # The view uses the original counts even when the bars accumulate.
        if not self.count:
            raise IndexError("index 0 is out of bounds for axis 0 with size 0")
        if self.extent is None:
            raise ValueError("weights should have the same shape as a.")
        return self.extent

    def svg(self, P):
        if self.datasets and self.datasets > 1 and self.options.get("weights") is not None:
            raise ValueError("weights should have the same shape as x")
        n = self.datasets or 1
        palette = self.options.get("color")
        alpha = self.options.get("alpha")
        colors = _plot_colors(palette, alpha) if palette is not None else [TAB10[i % len(TAB10)] for i in range(n)]
        if len(colors) != n:
            raise ValueError("The 'color' keyword argument must have one color per dataset, but %d datasets and "
                             "%d colors were provided" % (n, len(colors)))
        # Bars are stored dataset by dataset. Edge colors cycle by
        # dataset, independently of the number of bins.
        bins = len(self.rects) // n
        fills = [c for c in colors for _ in range(bins)] if self.options.get("fill", True) else ["none"]
        edge = self.options.get("edgecolor")
        edges = _plot_colors(edge, alpha) if edge is not None else ["none"]
        return self._svg_bars(P, fills, [c for c in edges[:n] for _ in range(bins)])

    def __repr__(self):
        if self.datasets:
            return "Histogram defined by %d data lists" % self.datasets
        return "Histogram defined by a data list of size %d" % self.count


def histogram(datalist, **options):
    """A histogram of one or more samples, with a bin count or explicit bin edges."""
    import numpy as np
    gopts, p = _split(options)
    data = _listed(datalist)
    _rectangular(data)
    nested = bool(data) and _seq(data[0])
    groups = data if nested else [data]
    groups = [list(map(float, group)) for group in groups]
    n = len(groups)
    bins = p.setdefault("bins", 10)
    for key, value in p.items():
        if key in ("align", "weights", "range", "density", "cumulative", "rwidth", "orientation", "bottom", "log",
                   "color", "edgecolor", "alpha", "linewidth", "fill", "zorder", "legend_label"):
            continue
        if (key == "bins" and not isinstance(value, str) or
                key == "histtype" and value == "bar" or key == "stacked" and not value):
            continue
        raise NotImplementedError("histogram does not support %s=%r" % (key, value))
    orientation = p.get("orientation", "vertical")
    if orientation not in ("vertical", "horizontal"):
        raise ValueError("orientation must be 'horizontal' or 'vertical'")
    horizontal = orientation == "horizontal"
    if p.get("log"):
        gopts["scale"] = "semilogx" if horizontal else "semilogy"
    fraction = p.get("rwidth")
    if fraction is None:
        fraction = 1 if n == 1 else 0.8
    fraction = max(0.0, min(1.0, float(fraction)))
    bottom = p.get("bottom")
    if bottom is None:
        bottom = 0
    interval = None
    if _seq(bins):
        edges = list(map(float, bins))
        if len(edges) < 2 or any(b < a for a, b in zip(edges, edges[1:])):
            raise ValueError("`bins` must increase monotonically, when an array")
        _admit_samples((len(edges) - 1) * n)
    else:
        import operator
        count = operator.index(bins)
        if count < 1:
            raise ValueError("`bins` must be positive, when an integer")
        _admit_samples(count * n)
        interval = p.get("range")
        if interval is not None:
            interval = tuple(map(float, interval))
            if interval[0] > interval[1]:
                raise ValueError("max must be larger than min in range parameter.")
        if n > 1:
            _, edges = np.histogram([v for group in groups for v in group], bins=count, range=interval)
            edges = edges.tolist()
        else:
            edges = count
    shifts = {"mid": 0, "left": -0.5, "right": 0.5}
    if p.setdefault("align", "mid") not in shifts:
        raise ValueError("align must be 'left', 'mid' or 'right'")
    shift = shifts[p["align"]]
    weights = p.get("weights")
    rects = []
    left_edge = right_edge = low = peak = 0
    # Sage measures each group against the same weights. A matrix of
    # weights therefore fails when the bounds are requested.
    bad_weights = weights is not None and (len(weights) != len(groups[0]) or any(_seq(w) for w in weights))
    for i, group in enumerate(groups):
        if bad_weights:
            break
        heights, boundaries = np.histogram(group, bins=edges, weights=weights, density=p.get("density", False),
                                           range=interval if isinstance(edges, int) else None)
        edges, heights = boundaries.tolist(), heights.tolist()
        # The reported height is the peak before accumulation. For a
        # list of datasets Sage measures each sample in its own range,
        # while the picture uses shared edges and side-by-side bars.
        if n > 1 and interval is None and not _seq(bins):
            counts, boundaries = np.histogram(group, bins=count, weights=weights, density=p.get("density", False))
            group_peak = max(counts.tolist())
        else:
            group_peak = max(heights)
        left_edge = min(left_edge, float(boundaries[0])) if nested else edges[0]
        right_edge = max(right_edge, float(boundaries[-1])) if nested else edges[-1]
        peak = max(peak, group_peak)
        low = min(low, group_peak if nested else min(heights))
        cumulative = p.get("cumulative")
        if cumulative:
            if p.get("density"):
                heights = [h * (b - a) for h, a, b in zip(heights, edges, edges[1:])]
            total = 0
            order = range(len(heights))
            for j in (reversed(order) if cumulative < 0 else order):
                total += heights[j]
                heights[j] = total
        if _seq(bottom) and len(bottom) not in (1, len(heights)):
            raise ValueError("bottom must have one value per bin")
        for j, (a, b, h) in enumerate(zip(edges, edges[1:], heights)):
            width = (b - a) * fraction / n
            left = a + (0.5 + shift) * (b - a) + (i - n / 2) * width
            base = bottom[j % len(bottom)] if _seq(bottom) else bottom
            rects.append((base, left, h, width) if horizontal else (left, base, width, h))
    p.setdefault("edgecolor", "black")
    prim = _Histogram(rects, **p)
    prim.datasets, prim.count = n if nested else None, len(data)
    prim.extent = None if bad_weights else (left_edge, right_edge, low, peak)
    return _g(prim, gopts)


class _BarChart(_SageBounds, Rects):
    def _minmax(self):
        return (0, len(self.rects), min(self.values), max(self.values)) if self.rects else None

    bbox = _minmax

    def __repr__(self):
        return "BarChart defined by a %d datalist" % len(self.rects)


def bar_chart(datalist, width=0.5, **options):
    """A bar chart of a list of values.

    EXAMPLES::

        sage: bar_chart([1, 3, 2])
        Graphics object consisting of 1 graphics primitive
    """
    gopts, p = _split(options)
    # Addition concatenates lists, broadcasts for arrays and rejects tuples.
    if not hasattr(datalist, "__len__"):
        datalist = list(datalist)
    if len(datalist) == 3:
        datalist = datalist + [0]
    datalist = list(datalist)
    rects = [(i - width / 2, 0, width, float(v)) if v >= 0 else (i - width / 2, float(v), width, -float(v))
             for i, v in enumerate(datalist)]
    o = {"color": _color(p), "legend_label": p.pop("legend_label", None)}
    prim = _BarChart(rects, width=width, rgbcolor=o["color"], **o)
    prim.values = datalist
    return _g(prim, gopts)


# rewritten from public sources: Sage's reference manual, "Graphics arrays and
# insets" and graphics_array, and Sage 10.10's printed answers.

def _array_space(rows, cols):
    """Ask for a grid's memory before its lists are made."""
    import _capacity
    need, limit = rows * max(cols, 1) * 256, _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard("graphics array", need, limit, "one list")


def _canvas_place(pos):
    if not isinstance(pos, (list, tuple)) or len(pos) != 4:
        raise TypeError("pos must be a 4-tuple, not %s" % (pos,))
    return tuple(map(float, pos))


def _is_picture(graphics):
    if not isinstance(graphics, Graphics):
        raise TypeError("a Graphics object is expected, not %s" % (graphics,))
    return graphics


class _Place:
    """Where a picture stands on the canvas: (left, bottom, width, height) in
    fractions of it.  In a cell, the picture and its labels stay inside the
    place; otherwise the place is that of the axes, as in Sage."""

    def __init__(self, box, cell=False, fontsize=None):
        self.box, self.cell, self.fontsize = box, cell, fontsize


class MultiGraphics(_InlineFigure):
    """Several pictures on one canvas, each with its place.

    EXAMPLES::

        sage: G = multi_graphics([plot(sin, (0, 6)), (circle((0, 0), 1), (0.2, 0.5, 0.3, 0.3))]); G
        Multigraphics with 2 elements
        sage: len(G), G.position(0)
        (2, (0.125, 0.11, 0.775, 0.77))
        sage: [len(g) for g in G]
        [1, 1]
    """

    def __init__(self, graphics_list):
        self._cells, self._places, self._options = [], [], {}
        for item in graphics_list:
            pos = None
            if not isinstance(item, Graphics):
                if not isinstance(item, (list, tuple)) or len(item) != 2:
                    raise TypeError("a pair (Graphics, position) is expected, not %s" % (item,))
                item, pos = item
            MultiGraphics.append(self, item, pos)

    def __repr__(self):
        return "Multigraphics with %d element%s" % (len(self), "s" if len(self) > 1 else "")

    def __len__(self):
        return len(self._cells)

    def __getitem__(self, index):
        """The picture at an index, or a list of them for a slice.

        EXAMPLES::

            sage: g = circle((0, 0), 1); G = graphics_array([[g, plot(x)], [plot(x^2), g]])
            sage: G[0] is g, G[3] is g, len(G[1:])
            (True, True, 3)
        """
        return self._cells[index]

    def __setitem__(self, index, picture):
        """Put another picture in a place, or a list of them in a slice.

        EXAMPLES::

            sage: g = circle((0, 0), 1); G = graphics_array([plot(x), plot(x^2), plot(x^3)])
            sage: G[0] = g; G[1:] = [g, g]; G
            Graphics Array of size 1 x 3
            sage: all(h is g for h in G)
            True
        """
        several = isinstance(index, slice) and hasattr(picture, "__iter__")
        if several:
            picture = list(picture)
        if several or not isinstance(index, slice):
            for g in picture if several else [picture]:
                if not isinstance(g, Graphics):
                    raise TypeError("every element of array must be a Graphics object")
        self._cells[index] = picture

    def append(self, graphics, pos=None):
        """Add a picture at pos = (left, bottom, width, height), in fractions
        of the canvas; without pos it fills the canvas but for a margin.

        EXAMPLES::

            sage: G = multi_graphics([(plot(x^2, (x, 0, 1)), (0.1, 0.1, 0.8, 0.6))])
            sage: G.append(text("A parabola", (0, 0), axes=False), pos=(0.3, 0.8, 0.4, 0.1)); G
            Multigraphics with 2 elements
            sage: G.position(1)
            (0.3, 0.8, 0.4, 0.1)
        """
        _is_picture(graphics)
        place = _Place((0.125, 0.11, 0.775, 0.77) if pos is None else _canvas_place(pos))
        del self._places[len(self._cells):]
        self._cells.append(graphics)
        self._places.append(place)

    def inset(self, graphics, pos=None, fontsize=None):
        """These pictures with one more drawn over them, by default at (0.7,
        0.7, 0.2, 0.2) and with tick labels 6 points high unless the picture
        was made with a fontsize of its own.  This object stays as it is.

        EXAMPLES::

            sage: G = graphics_array([plot(sin, (0, 6)), plot(cos, (0, 6))])
            sage: H = G.inset(circle((0, 0), 1), pos=(0.4, 0.7, 0.2, 0.2)); H, len(G)
            (Multigraphics with 3 elements, 2)
            sage: H.position(2)
            (0.4, 0.7, 0.2, 0.2)
        """
        _is_picture(graphics)
        place = _Place((0.7, 0.7, 0.2, 0.2) if pos is None else _canvas_place(pos))
        if fontsize is not None or graphics.options().get("fontsize") is None:
            place.fontsize = 6 if fontsize is None else fontsize
        result = MultiGraphics([])
        result._cells = self._cells + [graphics]
        result._places = [self._place(i) for i in range(len(self))] + [place]
        return result

    def _place(self, index):
        return self._places[index]

    def position(self, index):
        """The place (left, bottom, width, height) of a picture, in fractions
        of the canvas.

        EXAMPLES::

            sage: G = multi_graphics([plot(x), (plot(x^2), (0.15, 0.5, 0.25, 0.25))])
            sage: G.position(1)
            (0.15, 0.5, 0.25, 0.25)
            sage: graphics_array([plot(x), plot(x^2)]).position(1)  # sagebrush only
            (0.5, 0.0, 0.5, 1.0)
        """
        place = self._place(index)
        return [p.box for p in place] if isinstance(place, list) else place.box

    def plot(self):
        """The object itself.

        EXAMPLES::

            sage: G = multi_graphics([plot(x)]); G.plot() is G
            True
        """
        return self

    def _with(self, **options):
        from copy import copy
        result = copy(self)
        result._options = dict(self._options, **options)
        return result

    def _size(self):
        return _pdf_figsize(self._options.get("figsize"))

    def _svg(self):
        w, h = self._size()
        from _sage_light import cell_on_ground, ground, light_up, on_ground
        shared = {k: v for k, v in self._options.items() if k != "figsize"}
        panels = []
        # (the canvas's ground: what is asked for; else each cell of a grid has its own picture's, and the canvas that of
        # the first picture placed freely)
        whole = shared.pop("background", None)
        if whole is None and self._cells and not self._place(0).cell:
            whole = self._cells[0].options().get("background")
        for i, picture in enumerate(self._cells):
            place = self._place(i)
            if place.cell and not picture and not picture.options():
                continue
            x, bottom, width, height = place.box
            options = dict(shared)
            if place.fontsize is not None:
                options.setdefault("fontsize", place.fontsize)
            parts, _ = picture._panels((100 * w * width, 100 * h * height), **options)
            top = 1 - bottom - height
            own = picture.options().get("background") if whole is None or not place.cell else None
            light_up(parts[0][0], whole if own is None else own)
            if own is not None and place.cell:
                cell_on_ground(parts, own, (100 * w * x, 100 * h * top, 100 * w * width, 100 * h * height))
            for k, (panel, (u, v, du, dv)) in enumerate(parts):
                if not place.cell:
                    panel.options["exact"] = True
                    clear = shared.get("transparent", picture.options().get("transparent"))
                    if i and not k and not clear:
                        # (what an inset covers doesn't show through it)
                        panel.options["facecolor"] = ground(whole if own is None else own)[0] or "white"
                panels.append((panel, (x + u * width, top + v * height, du * width, dv * height)))
        return on_ground(render_svg(panels, 100 * w, 100 * h), whole)

    def _sagebrush_svg_(self):
        return self._svg()

    def show(self, **kwds):
        """Show the pictures together. Options such as axes=, frame=,
        gridlines= and fontsize= hold for each of them; figsize= is the size
        of the whole in inches, a width or (width, height).

        EXAMPLES::

            sage: G = graphics_array([[plot(sin), plot(cos)], [plot(tan), plot(sec)]])
            sage: G.show(axes=False, frame=True, figsize=4)  # random
        """
        _check_show_options(kwds)
        _show(self._with(**kwds), "plot")

    def save(self, filename, dpi=None, transparent=False, figsize=None, **kwds):
        """Save the pictures to one .svg, .png or .pdf file, with the options
        of show(), dpi= and transparent=. (Sage's second positional parameter
        is figsize: a pair given there is taken as that.)

        EXAMPLES::

            sage: import os, tempfile; name = os.path.join(tempfile.mkdtemp(), 'two.png')
            sage: G = graphics_array([plot(sin, (0, 6)), plot(cos, (0, 6))])
            sage: G.save(name, figsize=(8, 3), axes=False); open(name, 'rb').read(4)
            b'\\x89PNG'
            sage: G.save(name, (8, 3)); open(name, 'rb').read(24)[16:]  # 800 x 300
            b'\\x00\\x00\\x03 \\x00\\x00\\x01,'
        """
        if isinstance(dpi, (tuple, list)) and figsize is None:
            dpi, figsize = None, dpi
        _check_show_options(kwds)
        filename, ext = _save_name(filename)
        if figsize is not None:
            kwds["figsize"] = figsize
        picture = self._with(**dict(kwds, transparent=True) if transparent else kwds)
        if ext == "png":
            import _png
            _png.check_size(*picture._size(), 100 if dpi is None else dpi)
        save_figure(_svg_for(ext, picture._svg), filename, dpi, transparent)

    def save_image(self, filename=None, *args, **kwds):
        """Save the pictures to a file, as save() does.

        EXAMPLES::

            sage: import os, tempfile; name = os.path.join(tempfile.mkdtemp(), 'one.svg')
            sage: multi_graphics([plot(x)]).save_image(name); os.path.exists(name)
            True
        """
        self.save(filename, *args, **kwds)


class GraphicsArray(MultiGraphics):
    """Pictures in rows and columns; see graphics_array().

    EXAMPLES::

        sage: g = plot(x^2, (x, 0, 1)); G = graphics_array([[g, g, g], [g, g, g]]); G
        Graphics Array of size 2 x 3
        sage: len(G)
        6
    """

    def __init__(self, array, figsize=None):
        if not isinstance(array, (list, tuple)):
            raise TypeError("array must be a list of lists of Graphics objects, not %s" % (array,))
        rows = [array] if array and not isinstance(array[0], (list, tuple)) else array
        self._rows = len(rows)
        self._cols = len(rows[0]) if rows else 0
        self._options = {"figsize": figsize}
        _array_space(self._rows, self._cols)
        self._cells = []
        for row in rows:
            if not isinstance(row, (list, tuple)) or len(row) != self._cols:
                raise TypeError("array must be a list of equal-size lists of Graphics objects, not %s" % (array,))
            for picture in row:
                if not isinstance(picture, Graphics):
                    raise TypeError("every element of array must be a Graphics object")
            self._cells.extend(row)

    def __repr__(self):
        return "Graphics Array of size %d x %d" % (self._rows, self._cols)

    def nrows(self):
        """The number of rows.

        EXAMPLES::

            sage: graphics_array([plot(x^n, (x, 0, 1)) for n in range(6)], ncols=4).nrows()
            2
        """
        return self._rows

    def ncols(self):
        """The number of columns.

        EXAMPLES::

            sage: graphics_array([plot(x^n, (x, 0, 1)) for n in range(6)], nrows=2).ncols()
            3
        """
        return self._cols

    def append(self, g):
        """Not implemented, as in Sage: the array's size is fixed.

        EXAMPLES::

            sage: graphics_array([plot(x)]).append(plot(x^2))
            Traceback (most recent call last):
            ...
            NotImplementedError: Appending to a graphics array is not yet implemented
        """
        raise NotImplementedError("Appending to a graphics array is not yet implemented")

    def _place(self, index):
        i = range(len(self._cells))[index] if not isinstance(index, slice) else None
        if i is None:
            return [self._place(k) for k in range(len(self._cells))[index]]
        count = self._rows * self._cols
        if i >= count:
            raise ValueError("num must be an integer with 1 <= num <= %d, not %d" % (count, i + 1))
        row, col = divmod(i, self._cols)
        return _Place((col / self._cols, (self._rows - row - 1) / self._rows, 1 / self._cols, 1 / self._rows), cell=True)


def multi_graphics(graphics_list):
    """Several pictures on one canvas.  Each entry is a picture, or a pair
    (picture, (left, bottom, width, height)) with the place of its axes in
    fractions of the canvas; a picture without a place fills the canvas but
    for a margin.  Later ones are drawn over earlier ones, on white unless
    made with transparent=True.

    EXAMPLES::

        sage: g = plot(sin(x^3), (x, -pi, pi)); c = circle((0, 0), 1, color='red')
        sage: G = multi_graphics([g, (c, (0.2, 0.55, 0.3, 0.3))]); G
        Multigraphics with 2 elements
        sage: G[1] is c, G.position(1)
        (True, (0.2, 0.55, 0.3, 0.3))
        sage: multi_graphics([(c, (0, 1))])
        Traceback (most recent call last):
        ...
        TypeError: pos must be a 4-tuple, not (0, 1)
    """
    return MultiGraphics(graphics_list)


def graphics_array(array, nrows=None, ncols=None, figsize=None):
    """Pictures in rows and columns, from a list of rows, or from a list of
    pictures: one row of them, or a grid of nrows rows or ncols columns,
    filled row by row and with empty places at the end.

    EXAMPLES::

        sage: graphics_array([[plot(x, (x, 0, 1)), plot(x^2, (x, 0, 1))]])
        Graphics Array of size 1 x 2
        sage: L = [plot(x^n, (x, 0, 1)) for n in range(5)]
        sage: graphics_array(L), graphics_array(L, ncols=2), graphics_array(L, 2, 3)
        (Graphics Array of size 1 x 5, Graphics Array of size 3 x 2, Graphics Array of size 2 x 3)
        sage: graphics_array(L, 2, 3).show(figsize=(8, 4))  # random
    """
    if nrows is None and ncols is None:
        return GraphicsArray(array, figsize)
    cells = array
    if len(cells) and isinstance(cells[0], (list, tuple)):
        cells = [g for row in cells for g in row]
    count = len(cells)
    if nrows is None or ncols is None:
        given = int(ncols if nrows is None else nrows)
        other = max(1, -(-count // given))
        nrows, ncols = (other, given) if nrows is None else (given, other)
    nrows, ncols = int(nrows), int(ncols)
    if nrows < 1 or ncols < 1:
        raise ValueError("array sizes must be positive")
    _array_space(nrows, ncols)
    cells = list(cells[:nrows * ncols])
    cells += [Graphics() for _ in range(nrows * ncols - len(cells))]
    return GraphicsArray([cells[i * ncols:(i + 1) * ncols] for i in range(nrows)], figsize)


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

    def _plots(self):
        # Keep the original frames for indexing. The animation's x limits
        # are also the domain on which to sample each expression.
        return [f if isinstance(f, Graphics) else plot(f, **self._kwds) for f in self._frames]

    def __add__(self, other):
        """Add corresponding frames before rendering expressions as plots."""
        if isinstance(other, Graphics):
            return Animation([f + other for f in self._plots()], **self._kwds)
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

    def _common(self, plots):
        # Sage animates on axes that fit every frame, so nothing jumps
        boxes = [b for b in (Panel(f._primitives).data_bbox() for f in plots) if b is not None]
        out = {}
        if boxes:
            out = {"xmin": min(b[0] for b in boxes), "xmax": max(b[1] for b in boxes),
                   "ymin": min(b[2] for b in boxes), "ymax": max(b[3] for b in boxes)}
        out.update(self._kwds)
        return out

    def _svg(self, delay=None, iterations=None):
        plots = self._plots()
        opts = self._common(plots)
        delay = opts.pop("delay", 20) if delay is None else delay
        iterations = opts.pop("iterations", 0) if iterations is None else iterations
        from _sage_light import light_up, part_on_ground
        frames, size = [], (640, 480)
        for f in plots:
            panel, size = f._panel(**opts)
            background = opts.get("background", f._options.get("background"))
            body, words = render_frame([(light_up(panel, background), (0, 0, 1, 1))], size[0], size[1])
            frames.append((part_on_ground(body, background, (0, 0) + size), words))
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
        # A text display shows the frame count. Rich displays render the SVG.
        import builtins
        from _graphics import host_display
        if hasattr(builtins, "__pyjs_display__") or getattr(builtins, "__sagebrush_catalog__", None) is not None:
            _show(a, "animation")
        elif not host_display(a):
            print(a)

    def save(self, filename, delay=None, iterations=None, **kwds):
        """Save as an animated .svg (plays in web browsers).

        EXAMPLES::

            sage: animate([point((k, k)) for k in range(3)]).save('/tmp/a.svg')  # not tested
        """
        name = str(filename)
        if name.lower().endswith(".gif"):
            raise OSError("Cannot generate GIF animation in Sagebrush. Save as .svg for an animated SVG.")
        if not name.lower().endswith(".svg"):
            raise ValueError("animations save as .svg (an animated SVG that plays in any web browser); GIF and video are not available")
        save_svg(Animation(self._frames, **dict(self._kwds, **kwds))._svg(delay, iterations), filename)

    def graphics_array(self, ncols=3):
        """The frames as a grid of graphics.

        EXAMPLES::

            sage: animate([point((k, k)) for k in range(3)]).graphics_array()
            Graphics Array of size 1 x 3
        """
        if any(not isinstance(f, Graphics) for f in self._frames):
            raise TypeError("every element of array must be a Graphics object")
        return graphics_array(self._frames, ncols=ncols)


def animate(frames, **kwds):
    """An Animation of graphics, expressions or lists of expressions.
    Options (xmin, ymax, figsize, ...) apply to every frame.

    EXAMPLES::

        sage: animate([plot(sin(x + k), (x, 0, 2*pi)) for k in range(4)])
        Animation with 4 frames
    """
    return Animation(frames, **kwds)


def show(obj, *more, **options):
    """Show a picture or display the positional values together.

    EXAMPLES::

        sage: show(plot(x, (x, 0, 1)))  # random
        sage: show(1, 2)
        1 2
    """
    if more:
        from sage_all import show as sage_show
        return sage_show(obj, *more, **options)
    if isinstance(obj, Animation):
        return obj.show(**options)
    if isinstance(obj, (Graphics, MultiGraphics)):
        return obj.show(**options)
    import builtins
    d = getattr(builtins, "__pyjs_display__", None)
    if d is not None:
        d(obj)  # (it prints the text form itself when the host cannot show it)
        return None
    from _graphics import host_display
    if not host_display(obj):
        print(obj)
