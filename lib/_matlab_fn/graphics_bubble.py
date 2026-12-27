"""bubblechart, bubblelim, bubblesize and bubblelegend (lib/_matlab_fn/__init__.py: a file for each area, loaded at its
first call).

An axes keeps two things for all its bubble charts, in its attribute `bubble`: the bubble limits (None: automatic, the
smallest and the largest size in the axes) and the range of diameters in points.  Sizes go linearly to bubble areas, the
limits to the ends of that range.  A plot with hold off resets them, as it resets the axes' other properties.

The pages don't say what a size below the lower limit gives: it is drawn as the smallest bubble, as one above the upper
limit is documented to be drawn as the largest.  A bubble of size NaN is not drawn, and bubbles that all have one size are
drawn at the largest diameter: Sagebrush's choices."""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
import _matlab_tex as _mtex
from _graphics import Primitive as _Primitive, _fmt, _esc
from _matlab import _err, _isnumlike, _istext, _numel, _text
from _matlab_fn import bi

_PT = 96 / 72  # (pixels, the figure's units, in a point)


def _real(v, what):
    """v, checked to be a real numeric array"""
    if _istext(v) or not _isnumlike(v):
        raise _err("%s must be numeric; %s values are not supported in Sagebrush." % (what, _m.class_(v)))
    if _m._farr(v).dtype.kind == "c":
        raise _err("%s must be real." % what)
    return v


def _bubble(ax):
    """the axes' bubble limits (None: automatic) and range of diameters"""
    return ax.__dict__.setdefault("bubble", {"limits": None, "range": (3.0, 50.0)})


def limits(ax):
    """the axes' bubble limits, or None when automatic with no size in the axes"""
    b = _bubble(ax)
    if b["limits"] is not None:
        return b["limits"]
    v = [s for c in ax.children if isinstance(c, BubbleChart) and c.valid for s in _p._vec(c.props["SizeData"]) if s == s]
    return (min(v), max(v)) if v else None


def diameter(ax, s, lim):
    """the diameter in points of a bubble of size s: its area linear in s, the ends of the range at the limits"""
    lo, hi = lim
    a, b = _bubble(ax)["range"]
    # (halves: the span of two large doubles may not be a double)
    t = 1.0 if not hi > lo else min(1.0, max(0.0, (s / 2 - lo / 2) / (hi / 2 - lo / 2)))
    return math.hypot(a * math.sqrt(1 - t), b * math.sqrt(t))


class BubbleChart(_p.Scatter):
    _mclass = "matlab.graphics.chart.primitive.BubbleChart"
    TYPE = "bubblechart"

    def defaults(self):
        return {"XData": np.zeros((0, 0)), "YData": np.zeros((0, 0)), "ZData": np.zeros((0, 0)), "SizeData": np.zeros((0, 0)),
                "CData": _p._rgb_value(_p.COLOR_ORDER[0]), "MarkerFaceColor": _m.Char("flat"), "MarkerEdgeColor": _m.Char("flat"),
                "MarkerFaceAlpha": 0.6, "MarkerEdgeAlpha": 1.0, "LineWidth": 0.5, "DisplayName": _m.Char("")}

    def set_prop(self, k, value):
        if k == "SizeData":
            value = _sizes(value)
        elif k in ("XData", "YData"):
            _real(value, k)
        elif k in ("MarkerFaceAlpha", "MarkerEdgeAlpha"):
            if _istext(value):
                raise _err("%s: only a number from 0 to 1 is supported in Sagebrush." % k)
            if _numel(value) != 1 or not 0 <= _p._f(value) <= 1:
                raise _err("%s must be a number from 0 to 1." % k)
        elif k == "LineWidth" and (not _isnumlike(value) or _numel(value) != 1 or not 0 < _p._f(value) < math.inf):
            raise _err("LineWidth must be a positive number.")
        elif k == "CData":
            self.fixed_color = True
        _p.Scatter.set_prop(self, k, value)

    def draw_bubbles(self, mx, label, cmap, clim, xy=None):
        """(called by _matlab_plot._draw_scatter)"""
        xs, ys = xy if xy is not None else (_p._vec(self.props["XData"]), [_p._fy(y) for y in _p._vec(self.props["YData"])])
        n = len(xs)
        ax, sz = self.parent, _p._vec(self.props["SizeData"])
        if len(ys) != n or len(sz) not in (1, n):
            raise _err("bubblechart: XData, YData and SizeData must have the same length.")
        lim = limits(ax)
        cols = _colors(self.props["CData"], n, _p._palette(cmap), clim)

        def paint(k):
            # (the color a bubble has where the property is 'flat', the axes' own where the face is 'auto')
            v = self.props[k]
            t = _text(v).lower() if _istext(v) else None
            if t == "flat":
                return cols
            if t == "auto":
                return ["#ffffff"] * n
            return [None if t == "none" else _p._hex(_p._rgbof(v))] * n
        face, edge = paint("MarkerFaceColor"), paint("MarkerEdgeColor")
        items = []
        for i in range(n):
            s = sz[i] if len(sz) > 1 else sz[0]
            if s == s and math.isfinite(xs[i]) and math.isfinite(ys[i]) and cols[i] is not None:
                items.append((xs[i], ys[i], diameter(ax, s, lim) * _PT / 2, face[i], edge[i]))
        first = next(((f, e) for _, _, _, f, e in items), (None, None))
        mx._add(_Bubbles(items, _p._f(self.props["MarkerFaceAlpha"]), _p._f(self.props["MarkerEdgeAlpha"]),
                         _p._f(self.props["LineWidth"]) * _PT, color=first[0] or first[1] or "#000000", marker="o",
                         **({"label": label} if label else {})))


def _colors(cd, n, pal, clim):
    """each bubble's color: one for all, a row for each, or an index into the colormap (None where it is NaN)"""
    d = _m._dims(cd)
    if _numel(cd) == 3 and (d[1] == 3 or n != 3):
        return [_p._hex(_p._rgbof(cd))] * n
    if _m._isvec(cd) and _numel(cd) == n:
        return [None if k is None else pal[k] for k in (_p._cindex(v, clim[0], clim[1], len(pal)) for v in _p._vec(cd))]
    if len(d) == 2 and d == (n, 3):
        return [_p._hex(tuple(r)) for r in _m._mat(cd).tolist()]
    raise _err("bubblechart: the colors must be one color, a vector with a value for each bubble, or a matrix with an RGB row for each.")


def _sizes(v):
    _real(v, "Bubble sizes")
    if any(math.isinf(s) for s in _p._vec(v)):
        raise _err("Infinite bubble sizes are not supported in Sagebrush.")
    return v


class _Bubbles(_Primitive):
    """circles at data coordinates, of radii in the figure's units: (x, y, radius, face, edge); whole at the edge of the
    axes, and left out where the centre is beyond it"""
    kind = "points"

    def __init__(self, items, face_alpha, edge_alpha, width, **options):
        _Primitive.__init__(self, clip=False, **options)
        self.items, self.face_alpha, self.edge_alpha, self.width = items, face_alpha, edge_alpha, width

    def bbox(self):
        xs, ys = [t[0] for t in self.items], [t[1] for t in self.items]
        return (min(xs), max(xs), min(ys), max(ys)) if xs else None

    def svg(self, P):
        out = []
        for x, y, r, face, edge in self.items:
            q = P.map(x, y)
            if q is not None and abs(q[0] - P.left - P.w / 2) <= P.w / 2 + 0.01 and abs(q[1] - P.top - P.h / 2) <= P.h / 2 + 0.01:
                out.append('<circle cx="%s" cy="%s" r="%s" fill="%s"%s/>' % (
                    _fmt(q[0]), _fmt(q[1]), _fmt(r), _esc(face or "none"), ' stroke="%s"' % _esc(edge) if edge else ""))
        return '<g class="sb-bubbles" fill-opacity="%s" stroke-opacity="%s" stroke-width="%s">%s</g>' % (
            _fmt(self.face_alpha), _fmt(self.edge_alpha), _fmt(self.width), "".join(out)) if out else ""

    def describe(self):
        n = len(self.items)
        return "%d bubble%s%s" % (n, "" if n == 1 else "s", ' "%s"' % self.options["label"] if self.options.get("label") else "")


def _is_table(v):
    return getattr(v, "mclass", None) in ("table", "timetable")


@bi("bubblechart")
def bubblechart_(nargout, *args):
    """bubblechart(x, y, sz, c) with name-value properties: circles whose areas show the sizes sz"""
    ax, args = _p._axes_arg(args)
    if args and _is_table(args[0]):
        raise _err("bubblechart: a table of data is not supported in Sagebrush yet: give the variables, as in bubblechart(t.x, t.y, t.sz).")
    if len(args) < 3:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    xyz, rest = args[:3], args[3:]
    for v, what in zip(xyz, ("x", "y", "sz")):
        _real(v, "bubblechart: " + what)
        if len(_m._dims(v)) > 2:
            raise _err("bubblechart: x, y and sz must be vectors or matrices.")
    _sizes(xyz[2])
    c = rest.pop(0) if len(rest) % 2 else None
    names = rest[::2]
    if any(not _istext(k) for k in names):
        raise _err("bubblechart: properties are given as pairs of a name and a value.")
    vectors = all(_m._isvec(v) or _numel(v) <= 1 for v in xyz)
    one = _numel(xyz[2]) == 1
    # (a scalar size is that of every bubble, as the page of SizeData says)
    sets = _p._columns3(xyz[:2] + [xyz[1] if one else xyz[2]])
    if not any(_numel(v) for v in xyz):
        sets = [([], [], [])]
    if one:
        sets = [(x, y, _p._vec(xyz[2])) for x, y, _ in sets]
    colors = [None] * len(sets)
    if c is not None:
        if _istext(c):
            colors = [_p._rgb_value(_p._color(c))] * len(sets)
        else:
            _real(c, "bubblechart: the color")
            d = _m._dims(c)
            if vectors:
                _colors(c, len(sets[0][0]), ["#000000"], (0.0, 1.0))
                colors = [_m.cp(c)]
            elif d == (1, 3):
                colors = [_p._rgb_value(_p._color(c))] * len(sets)
            elif d == (len(sets), 3):
                colors = [_p._rgb_value(r) for r in _m._mat(c).tolist()]
            else:
                raise _err("bubblechart: with matrices, the color is one color or a matrix with an RGB row for each set of bubbles.")
            if _numel(c) and d[1:] == (3,) and not all(0 <= t <= 1 for t in _p._vec(c)) and (d[0] > 1 or not vectors or len(sets[0][0]) != 3):
                raise _err("bubblechart: an RGB color's values are from 0 to 1.")
    if ax.holding() and ax.is3d():
        raise _err("bubblechart into a 3-D axes is not supported in Sagebrush.")
    ax.newplot()
    out = []
    for (x, y, s), col in zip(sets, colors):
        b = BubbleChart(ax, XData=_p._colvec(x), YData=_p._colvec(y), SizeData=_p._colvec(s))
        if vectors:
            # (vectors: the data in the orientation given)
            b.props.update(XData=_m.cp(xyz[0]), YData=_m.cp(xyz[1]), SizeData=_m.cp(xyz[2]))
        if col is None:
            b.props["CData"] = _p._rgb_value(ax.next_color())
            b.color_at = ax.color_index - 1
        else:
            b.props["CData"] = col
            b.fixed_color = True
        _p._make(b, {_text(k): v for k, v in zip(names, rest[1::2])})
        out.append(b)
    ax.touch()
    return _p._harr(out) if nargout else _m.NOVAL


def _own_axes(fname, args):
    """(axes, the other arguments) of bubblelim, bubblesize and bubblelegend"""
    ax, args = _p._axes_arg(args)
    if ax.TYPE != "axes":
        raise _err("%s: the current chart is a %s, which has no bubble limits or sizes to set: use a figure of its own." % (fname, ax.TYPE))
    return ax, args


def _pair(fname, v):
    v = _p._vec(_real(v, fname + ": the range"))
    if len(v) != 2 or not v[0] < v[1]:
        raise _err("%s: the range must be two increasing numbers." % fname)
    if math.isinf(v[0]) or math.isinf(v[1]):
        raise _err("%s: infinite values are not supported in Sagebrush." % fname)
    return tuple(v)


def _known(ax):
    lim = limits(ax)
    if lim is None:
        raise _err("bubblelim: the axes has no bubbles, and MATLAB's documentation doesn't say what the limits are then: set them first.")
    if not lim[0] < lim[1]:
        raise _err("bubblelim: the bubbles all have one size, and MATLAB's documentation doesn't say what the limits are then: set them first.")
    return lim


@bi("bubblelim")
def bubblelim_(nargout, *args):
    """bubblelim([smallest largest]) sets the sizes drawn as the smallest and the largest bubble; bubblelim gives them;
    bubblelim('auto'), ('manual') and ('mode')"""
    ax, args = _own_axes("bubblelim", args)
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    b = _bubble(ax)
    if not args:
        lo, hi = _known(ax)
        return np.array([[lo], [hi]])
    t = _text(args[0]).lower() if _istext(args[0]) else None
    if t == "mode":
        return _m.Char("auto" if b["limits"] is None else "manual")
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if t is None:
        b["limits"] = _pair("bubblelim", args[0])
    elif t == "auto":
        b["limits"] = None
    elif t == "manual":
        b["limits"] = _known(ax)
    else:
        raise _err("bubblelim: the option must be 'auto', 'manual' or 'mode'.")
    ax.touch()
    return _m.NOVAL


@bi("bubblesize")
def bubblesize_(nargout, *args):
    """bubblesize([smallest largest]) sets the diameters, in points, of the axes' bubbles; bubblesize gives them"""
    ax, args = _own_axes("bubblesize", args)
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    b = _bubble(ax)
    if not args:
        return np.array([[b["range"][0]], [b["range"][1]]])
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    v = _pair("bubblesize", args[0])
    if not v[0] > 0:
        raise _err("bubblesize: the diameters must be positive.")
    b["range"] = v
    ax.touch()
    return _m.NOVAL


# ------------------------------------------------------------------ the bubble legend

_COMPASS = ("north", "south", "east", "west", "northeast", "northwest", "southeast", "southwest")
_CHOICES = {"Style": ("vertical", "horizontal", "telescopic"), "BubbleSizeOrder": ("descending", "ascending"),
            "Location": _COMPASS + tuple(k + "outside" for k in _COMPASS) + ("none",)}
_TEXT = 11 * 100 / 90  # (a legend's text size in the figure's units: as _graphics draws a legend's 10 points)
# (what the pages give no default for: drawn in Sagebrush's way, and not answered as if it were MATLAB's)
class Unstated:
    """an object whose properties UNSTATED ({name in lower case: name}) are not there until they are set"""

    def mget(self, name):
        k = self.UNSTATED.get(name.lower())
        if k is not None and self.valid and k not in self.props:
            raise _err("%s: %s has not been set, and MATLAB's documentation doesn't give its default." % (self.TYPE, k))
        return super().mget(name)

    def mset(self, name, value):
        k = self.UNSTATED.get(name.lower())
        if k is None or k in self.props:
            return super().mset(name, value)
        dict.__setitem__(self.props, k, None)
        try:
            super().mset(k, value)
        finally:
            if self.props[k] is None:
                del self.props[k]


class BubbleLegend(Unstated, _p.Legend):
    _mclass = "matlab.graphics.illustration.BubbleLegend"
    TYPE = "bubblelegend"
    UNSTATED = {"location": "Location", "limitlabels": "LimitLabels", "edgecolor": "EdgeColor", "fontsize": "FontSize",
                "position": "Position"}

    def defaults(self):
        return {"Title": None, "Style": _m.Char("vertical"), "NumBubbles": 3.0, "BubbleSizeOrder": _m.Char("descending"),
                "Visible": _m.Char("on"), "Box": _m.Char("on"),
                "Color": _p._rgb_value((1, 1, 1)), "TextColor": _p._rgb_value((0, 0, 0)), "LineWidth": 0.5,
                "Interpreter": _m.Char("tex"), "Units": _m.Char("normalized")}

    def shown(self):
        return []

    def get_prop(self, k):
        return _p.Legend.get_prop(self, k)

    def set_prop(self, k, value):
        if k in _CHOICES:
            t = _text(value).lower() if _istext(value) else ""
            if k == "Location" and t in ("layout", "best", "bestoutside"):
                raise _err("bubblelegend: the location '%s' is not supported in Sagebrush." % t)
            if t not in _CHOICES[k]:
                raise _err("%s must be one of: %s." % (k, ", ".join(_CHOICES[k])))
            if t == "none" and self.props.get("Position") is None:
                raise _err("bubblelegend: set the Position; the Location is then 'none'.")
            value = _m.Char(t)
        elif k == "NumBubbles":
            if not _isnumlike(value) or _numel(value) != 1 or _p._f(value) not in (2, 3):
                raise _err("NumBubbles must be 2 or 3.")
            value = _p._f(value)
        elif k == "LimitLabels":
            if type(value) not in (_m.Cell, _m.StrArr) or _numel(value) not in (2, 3):
                raise _err("LimitLabels must be a cell array or string array of 2 or 3 labels.")
            for t in _p._label_list(value):
                _p._tex_checked(self, t)
            value = _m.cp(value)
        elif k == "Title" and not isinstance(value, _p.Text):
            _p._tex_checked(self, _p._text_value(value))
        elif k == "Interpreter":
            _p._tex(_Interp(value), "")
        elif k == "FontSize":
            if not _isnumlike(value) or _numel(value) != 1 or not 0 < _p._f(value) < math.inf:
                raise _err("FontSize must be a positive number.")
        elif k == "Units":
            if not _istext(value) or _text(value).lower() != "normalized":
                raise _err("bubblelegend: only normalized Units are supported in Sagebrush.")
        elif k == "Position":
            v = _p._vec(_real(value, k))
            if len(v) != 4 or not all(math.isfinite(t) for t in v) or v[2] <= 0 or v[3] <= 0:
                raise _err("Position must be [left bottom width height], finite, with a positive width and height.")
            value = _p._colvec(v)
            self.props["Location"] = _m.Char("none")
        if k == "Location" and _text(value) != "none":
            self.props.pop("Position", None)
        _p.Legend.set_prop(self, k, value)

    def delete(self):
        ax = self.parent
        _p._invalidate(self)
        if ax.__dict__.get("bubble_legend") is self:
            ax.bubble_legend = None
        self.touch()

    def draw(self, mx):
        """the legend put on the drawn axes mx, which gives up the room one outside needs"""
        ax = self.parent
        lim = limits(ax)
        if _text(self.props["Visible"]) == "off" or lim is None:
            return
        box = _Box(self, ax, lim)
        where = _text(self.props["Location"]) if "Location" in self.props else "northeast"
        if where.endswith("outside") and ax.colorbar is not None and not _p._bar_inside(ax.colorbar):
            # (a colorbar beside the axes has the room there: inside, at the same side)
            where = where[:-7]
        box.where = where
        if where.endswith("outside"):
            fw, fh = _p._vec(ax.figure().props["Position"])[2:]
            x, y, w, h = mx._rect
            if "east" in where or "west" in where:
                room = min((box.w + 16) / fw, 0.7 * w)
                if "east" in where:
                    mx._rect = (x, y, w - room, h)
                else:
                    mx._rect = (x + room, y, w - room, h)
            else:
                room = min((box.h + 16) / fh, 0.7 * h)
                mx._rect = (x, y + room if where.startswith("north") else y, w, h - room)
        mx._add(box)


class _Interp:
    """an interpreter's name, as _matlab_plot._tex asks an object for it"""

    def __init__(self, v):
        self.props = {"Interpreter": v if _istext(v) else _m.Char("")}


def text_width(s, size):
    """an estimate of the width of TeX markup s: an SVG can't measure its text where it is made"""
    return 0.6 * size * len(_mtex.plain(s))


class _Box(_Primitive):
    """a bubble legend, drawn beside or over the axes: its bubbles, the limits' labels and its title"""
    kind = "points"

    def __init__(self, lg, ax, lim):
        _Primitive.__init__(self, clip=False)
        p = lg.props
        self.lg = lg
        self.size = _p._f(p["FontSize"]) * _PT if "FontSize" in p else _TEXT
        self.style = _text(p["Style"])
        lo, hi = lim
        vals = [hi, lo / 2 + hi / 2, lo] if p["NumBubbles"] == 3 else [hi, lo]
        if not hi > lo:
            vals = [hi]
        if "LimitLabels" in p:
            # (the first is the smallest bubble's, the last the largest's)
            t = _p._label_list(p["LimitLabels"])[::-1]
            t = [t[0], t[1] if len(t) == 3 else "", t[-1]] if len(vals) == 3 else [t[0], t[-1]][:len(vals)]
        else:
            t = [_text(_m.num2str_(v)) for v in vals]
        if self.style == "horizontal" and len(t) == 3:
            t[1] = ""
        self.bubbles = [(diameter(ax, v, lim) * _PT / 2, _p._tex(lg, s)) for v, s in zip(vals, t)]
        if _text(p["BubbleSizeOrder"]) == "ascending" and self.style != "telescopic":
            self.bubbles.reverse()
        h = p["Title"]
        self.title = _p._tex(h, _p._text_value(h.props["String"])).split("\n") if h is not None else []
        if self.title == [""]:
            self.title = []
        self.top = 6.0 + 1.3 * self.size * len(self.title)
        r = max(b[0] for b in self.bubbles)
        wide = max(text_width(b[1], self.size) for b in self.bubbles)
        line = 1.3 * self.size
        # (places from the box's corner: circles (x, y, r), and labels (x, y, text, anchor))
        self.circles, self.labels = [], []
        if self.style == "horizontal":
            x = 8.0
            for q, s in self.bubbles:
                half = max(q, text_width(s, self.size) / 2)
                self.circles.append((x + half, self.top + r, q))
                self.labels.append((x + half, self.top + 2 * r + 0.8 * line, s, "middle"))
                x += 2 * half + 8
            w, bottom = x, self.top + 2 * r + 1.4 * line
        elif self.style == "telescopic":
            last = -math.inf
            for q, s in self.bubbles:
                self.circles.append((8 + r, self.top + 2 * r - q, q))
                # (each label at its circle's top, below the one before)
                last = max(self.top + 2 * r - 2 * q + 0.3 * line, last + line)
                self.labels.append((16 + 2 * r, last, s, "start"))
            w, bottom = 24 + 2 * r + wide, max(self.top + 2 * r, last + line / 2) + 8
        else:
            y = self.top
            for q, s in self.bubbles:
                half = max(q, line / 2)
                self.circles.append((8 + r, y + half, q))
                self.labels.append((16 + 2 * r, y + half, s, "start"))
                y += 2 * half + 4
            w, bottom = 24 + 2 * r + wide, y + 4
        full = max([w] + [text_width(s, self.size) + 16 for s in self.title])
        self.shift = (full - w) / 2
        self.w, self.h = full, bottom

    def corner(self, P):
        """the upper left corner of the box, in the figure's units"""
        fw, fh = P.fig
        if "Position" in self.lg.props:
            l, b, w, h = _p._vec(self.lg.props["Position"])
            return l * fw + (w * fw - self.w) / 2, (1 - b - h) * fh + (h * fh - self.h) / 2
        side = self.where.replace("outside", "")
        x = P.left + (P.w - self.w) / 2
        y = P.top + (P.h - self.h) / 2
        if side.startswith("north"):
            y = P.top + 8
        elif side.startswith("south"):
            y = P.top + P.h - self.h - 8
        if side.endswith("east"):
            x = P.left + P.w - self.w - 8
        elif side.endswith("west"):
            x = P.left + 8
        if self.where != side:
            if side.endswith("east"):
                x = P.left + P.w + 12
            elif side.endswith("west"):
                # (left of the tick labels)
                x = max(8.0, P.left - self.w - 50)
            elif side == "north":
                # (above a title, below the x axis' labels)
                y = max(8.0, P.top - self.h - 34)
            else:
                y = min(fh - self.h - 8, P.top + P.h + 45)
        return x, y

    def svg(self, P):
        p = self.lg.props
        x, y = self.corner(P)
        ink = _esc(_p._hex(_p._rgbof(p["TextColor"])) or "none")
        out = ['<g class="sb-bubblelegend">']
        if _text(p["Box"]) == "on":
            edge = _p._hex(_p._rgbof(p["EdgeColor"])) if "EdgeColor" in p else "#262626"
            out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="%s" stroke="%s" stroke-width="%s"/>' % (
                _fmt(x), _fmt(y), _fmt(self.w), _fmt(self.h), _esc(_p._hex(_p._rgbof(p["Color"])) or "none"), _esc(edge or "none"),
                _fmt(_p._f(p["LineWidth"]) * _PT)))
        for i, s in enumerate(self.title):
            out.append(self.text(x + self.w / 2, y + 6 + 1.3 * self.size * (i + 0.5), s, "middle", ink, ' font-weight="bold"'))
        x += self.shift
        for cx, cy, r in self.circles:
            out.append('<circle cx="%s" cy="%s" r="%s" fill="none" stroke="#262626" stroke-width="0.8"/>' % (_fmt(x + cx), _fmt(y + cy), _fmt(r)))
        for lx, ly, s, anchor in self.labels:
            if s:
                out.append(self.text(x + lx, y + ly, s, anchor, ink))
        return "".join(out) + "</g>"

    def text(self, x, y, s, anchor, ink, more=""):
        return '<text x="%s" y="%s" text-anchor="%s" dominant-baseline="middle" font-size="%s" fill="%s"%s>%s</text>' % (
            _fmt(x), _fmt(y), anchor, _fmt(self.size), ink, more, _mtex.MARKUP.svg(s, self.size))

    def describe(self):
        return "bubble legend"


@bi("bubblelegend")
def bubblelegend_(nargout, *args):
    """bubblelegend(title) with name-value properties: a legend of the axes' smallest and largest bubbles"""
    ax, args = _own_axes("bubblelegend", args)
    title = args.pop(0) if len(args) % 2 else None
    if title is not None and not _istext(title) and type(title) not in (_m.Cell, _m.StrArr):
        raise _err("bubblelegend: the title must be text.")
    if any(not _istext(k) for k in args[::2]):
        raise _err("bubblelegend: properties are given as pairs of a name and a value.")
    # (one legend for an axes, as legend's: called again, it keeps its properties.  The page doesn't say)
    old = ax.__dict__.get("bubble_legend")
    lg = BubbleLegend(None)
    lg.parent = ax
    lg.inherit()
    if old is not None:
        lg.props.update({k: v for k, v in old.props.items() if k != "Title"})
        if old.props["Title"] is not None:
            lg.get_prop("Title").props.update(old.props["Title"].props)
    if title is not None:
        lg.mset("Title", title)
    _p._make(lg, {_text(k): v for k, v in zip(args[::2], args[1::2])})
    if old is not None:
        # (the arguments were good: the legend there takes them)
        t = lg.props.pop("Title")
        old.props.update(lg.props)
        if t is not None:
            old.get_prop("Title").props.update(t.props)
        lg = old
    ax.bubble_legend = lg
    ax.touch()
    return lg if nargout else _m.NOVAL
