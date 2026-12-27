"""Geographic axes: geoaxes, geoplot, geoscatter, geolimits, geobasemap and geotickformat.

The axes and its plots are lib/_matlab_plot.py's objects, with latitudes and longitudes in place of x and y. They are drawn
in the Web Mercator projection, which MathWorks' pages name as the one of geographic axes: x is the longitude and
y = ln(tan(45 deg + lat/2)) (in degrees here, so that both have one scale at the equator).

Base maps come from a server and are not drawn: the background is plain, and a note says so once.

Not documented, and so refused: the limits the axes ends up with (they depend on the plot box's pixels), and MapCenter and
ZoomLevel (a level's scale). Sagebrush's own choices: the margin around the data with automatic limits, where the ticks go,
and that a tick label has the minutes and seconds that its ticks need.
"""

import math
from fractions import Fraction

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err, _istext, _text
from _matlab_fn import bi

BASEMAPS = ("streets-light", "streets-dark", "streets", "satellite", "topographic", "landcover", "colorterrain", "grayterrain",
            "bluegreen", "grayland", "darkwater", "none")
FORMATS = ("dd", "dm", "dms", "-dd", "-dm", "-dms")
# (where the pages say latitude limits normally end)
_POLE = 85.0
# (half a view, in degrees, around data that is a single place)
_NEAR = 0.01
_noted = [False]

_CARTESIAN = {a + k for a in "XYZ" for k in ("Lim", "LimMode", "LimitMethod", "Scale", "Tick", "TickMode", "TickLabel", "TickLabelMode",
                                            "Dir", "Label", "Axis", "Color", "Data", "AxisLocation", "MinorTick", "MinorGrid", "TickLabelRotation")}
_CARTESIAN |= {a + k for a in ("DataAspectRatio", "PlotBoxAspectRatio", "CameraViewAngle") for k in ("", "Mode")} | {"View"}
_UNKNOWN = {
    "latitudelimits": "LatitudeLimits: the limits a geographic axes ends up with are not supported in Sagebrush; they depend on its size in pixels.",
    "mapcenter": "MapCenter is not supported in Sagebrush: set the limits with geolimits.",
    "zoomlevel": "ZoomLevel is not supported in Sagebrush: set the limits with geolimits.",
    "scalebar": "Scalebar is not supported in Sagebrush: no scale bar is drawn.",
    "latitudeaxis": "LatitudeAxis and LongitudeAxis are not supported in Sagebrush: use geotickformat, LatitudeLabel and LongitudeLabel.",
    "tightinset": "TightInset of a geographic axes is not supported in Sagebrush.",
}
_UNKNOWN["longitudelimits"] = _UNKNOWN["latitudelimits"].replace("LatitudeLimits", "LongitudeLimits")
_UNKNOWN["mapcentermode"], _UNKNOWN["zoomlevelmode"] = _UNKNOWN["mapcenter"], _UNKNOWN["zoomlevel"]
_UNKNOWN["longitudeaxis"] = _UNKNOWN["latitudeaxis"]


def _cartesian(name):
    return _err("%s belongs to Cartesian axes, and these are geographic: use geolimits, geotickformat, LatitudeLabel or LongitudeLabel." % name)


class _Props(dict):
    """the properties of a geographic axes: a function for Cartesian axes that reaches for theirs gets an error in words;
    grid's XGrid, YGrid and ZGrid are the one Grid"""

    def _name(self, k):
        if k in _CARTESIAN:
            raise _cartesian(k)
        return "Grid" if k in ("XGrid", "YGrid", "ZGrid") else k

    def __getitem__(self, k):
        return dict.__getitem__(self, self._name(k))

    def __setitem__(self, k, v):
        dict.__setitem__(self, self._name(k), v)

    def get(self, k, default=None):
        return dict.get(self, self._name(k), default)


class _Children(list):
    """what a geographic axes holds: its own plots and text"""

    def append(self, c):
        if not isinstance(c, (GeoLine, GeoScatter, _p.Text)):
            raise _err("A geographic axes takes geoplot, geoscatter and text: plots of Cartesian data go into other axes (figure, subplot or nexttile).")
        list.append(self, c)


def _mercator(lat):
    """a latitude's place on the map, in degrees of longitude at the equator; NaN at the poles, which are infinitely far"""
    return math.degrees(math.asinh(math.tan(math.radians(lat)))) if abs(lat) < 90 else math.nan


def _latitude(y):
    return math.degrees(math.atan(math.sinh(math.radians(y))))


def _turn(lon, span):
    """the whole turns, in degrees, that bring a longitude into the range drawn: 0 when it is there or can't be"""
    a, b = span
    if a <= lon <= b or not math.isfinite(lon):
        return 0.0
    t = 360.0 * math.floor(((a + b) / 2 - lon) / 360 + 0.5)
    return t if a <= lon + t <= b else 0.0


def _turns(lons, line, span):
    """the whole turns at which a line's points are drawn: those that bring a point into the range, and those of a
    segment that crosses it with both ends outside.  lons: NaN for a point that isn't drawn"""
    a, b = span
    out = {t for x, t in ((x, _turn(x, span)) for x in lons) if a <= x + t <= b}
    for p, q in zip(lons, lons[1:]) if line else ():
        if not (math.isfinite(p) and math.isfinite(q)):
            continue
        lo, hi = min(p, q), max(p, q)
        if any(lo + t <= b and hi + t >= a for t in out):
            continue
        k, last = math.ceil((a - hi) / 360), math.floor((b - lo) / 360)
        if k <= last:
            # (one longer than a turn crosses the range at each of them: once is enough)
            out.update(360.0 * i for i in (range(k, last + 1) if hi - lo <= 360 else (max(k, min(0, last)),)))
    return sorted(out, key=abs) or [0.0]


class _Geo:
    """a line or a set of markers at latitudes and longitudes"""

    def PARENTS(self):
        return (GeoAxes,)

    def geo_defaults(self, d):
        for k in ("XData", "YData", "ZData"):
            del d[k]
        d["LatitudeData"] = d["LongitudeData"] = np.zeros((1, 0))
        return d

    def mset(self, name, value):
        if name.lower() in ("xdata", "ydata", "zdata"):
            raise _err("A plot in geographic axes has LatitudeData and LongitudeData, not %s." % name)
        super().mset(name, value)

    def geo_set(self, k, value):
        if k in ("LatitudeData", "LongitudeData"):
            v = _degrees(value, k, k == "LatitudeData")
            if v.size and 1 not in v.shape:
                raise _err("%s must be a vector." % k)
            value = _p._colvec([float(t) for t in v.reshape(-1)])
        return value

    def points(self):
        """[(lat, lon)] as given; none while the two have different lengths, as between setting one and the other"""
        a, b = _p._vec(self.props["LatitudeData"]), _p._vec(self.props["LongitudeData"])
        return list(zip(a, b)) if len(a) == len(b) else []

    def extent(self, axis):
        return None


class GeoLine(_Geo, _p.Line):
    def defaults(self):
        return self.geo_defaults(_p.Line.defaults(self))

    def set_prop(self, k, value):
        _p.Line.set_prop(self, k, self.geo_set(k, value))


class GeoScatter(_Geo, _p.Scatter):
    def defaults(self):
        return self.geo_defaults(_p.Scatter.defaults(self))

    def set_prop(self, k, value):
        if k == "CData":
            self.fixed_color = True
        _p.Scatter.set_prop(self, k, self.geo_set(k, value))

    def indices(self):
        """CData as places in the colormap, or None where it is colors"""
        c = self.props["CData"]
        d = _m._dims(c)
        return None if tuple(d) == (1, 3) or len(d) == 2 and d[1] == 3 and d[0] > 1 else _p._vec(c)

    def crange(self):
        v = [t for t in self.indices() or [] if math.isfinite(t)]
        return (min(v), max(v)) if v else None


class GeoAxes(_p.Axes):
    _mclass = "matlab.graphics.axis.GeographicAxes"
    TYPE = "geoaxes"
    # (the limits asked for, ((latmin, latmax), (lonmin, lonmax)), or None: those of the data)
    asked = None
    # (OuterPosition as it was set, normalized)
    outer = None

    def __init__(self, parent, grid=None):
        _p.Axes.__init__(self, parent, grid)
        self.name_axes()

    @property
    def props(self):
        return self.__dict__["_props"]

    @props.setter
    def props(self, d):
        self.__dict__["_props"] = _Props(d)

    @property
    def children(self):
        return self.__dict__["_children"]

    @children.setter
    def children(self, v):
        self.__dict__["_children"] = _Children(v)

    def saved(self):
        d = {k: v for k, v in self.__dict__.items() if k not in ("_props", "_children")}
        return {**d, "props": dict(dict.items(self.props)), "children": list(self.children)}

    def name_axes(self):
        self.xlabel.props["String"], self.ylabel.props["String"] = _m.Char("Longitude"), _m.Char("Latitude")

    def defaults(self):
        d = {"Basemap": _m.Char("streets-light"), "MapLayout": _m.Char("normal"), "TickLabelFormat": _m.Char("dms"), "Grid": _m.Char("on")}
        have = _p.Axes.defaults(self)
        for k in ("Position", "Units", "NextPlot", "FontSize", "Box", "LineWidth", "TickDir", "ColorOrder", "ColorOrderIndex", "LineStyleOrder",
                  "LineStyleCyclingMethod", "Colormap", "CLim", "CLimMode", "TickLabelInterpreter", "InnerPosition", "Title", "Subtitle", "Legend",
                  "ALim", "ALimMode", "Alphamap"):
            d[k] = have[k]
        d.update(Color=_p._rgb_value((1, 1, 1)), Visible=_m.Char("on"), LatitudeLabel=None, LongitudeLabel=None, OuterPosition=None)
        return d

    def mget(self, name):
        if name.lower() in _UNKNOWN:
            self.check_valid()
            raise _err(_UNKNOWN[name.lower()])
        return _p.Axes.mget(self, name)

    def mset(self, name, value):
        low = name.lower()
        if low in ("latitudelimits", "longitudelimits"):
            raise _err("%s is read-only: set the limits with geolimits." % name, "MATLAB:class:SetProhibited")
        if low in _UNKNOWN:
            raise _err(_UNKNOWN[low])
        _p.Axes.mset(self, next((k for k in _CARTESIAN if k.lower() == low), name), value)

    def get_prop(self, k):
        if k in _CARTESIAN:
            raise _cartesian(k)
        if k in ("LatitudeLabel", "LongitudeLabel"):
            return self.ylabel if k == "LatitudeLabel" else self.xlabel
        units = _text(self.props["Units"]).lower()
        if k == "OuterPosition":
            if self.outer is None and (getattr(self, "manual_pos", None) or self.grid is not None):
                raise _err("OuterPosition is not supported in Sagebrush for a geographic axes placed by Position, subplot or a layout.")
            return _p._colvec(_p._in_units(self.outer or [0.0, 0.0, 1.0, 1.0], units, self.figure()))
        if k in ("Position", "InnerPosition"):
            if self.maximized():
                return _p._colvec(_p._in_units(self.filled(), units, self.figure()))
            if self.outer is not None:
                raise _err("Position is not supported in Sagebrush for a geographic axes placed by OuterPosition.")
        return _p.Axes.get_prop(self, k)

    def set_prop(self, k, value):
        if k in _CARTESIAN:
            raise _cartesian(k)
        if k in ("LatitudeLabel", "LongitudeLabel"):
            target = self.get_prop(k)
            if not isinstance(value, _p.Text):
                target.props["String"] = value
            elif value is not target:
                target.props.update(value.props)
            return
        for name, words in (("Basemap", BASEMAPS), ("TickLabelFormat", FORMATS), ("MapLayout", ("normal", "maximized"))):
            if k == name:
                value = _m.Char(_word(value, words, k))
        if k == "OuterPosition":
            _p.Axes.set_prop(self, "Position", value)
            self.outer = o = self.manual_pos
            # (the default Position within the default OuterPosition, [0 0 1 1])
            self.manual_pos = [o[0] + 0.13 * o[2], o[1] + 0.11 * o[3], 0.775 * o[2], 0.815 * o[3]]
            return
        _p.Axes.set_prop(self, k, value)
        if k in ("Position", "InnerPosition"):
            self.outer = None

    def is3d(self):
        return False

    def maximized(self):
        return _text(self.props["MapLayout"]) == "maximized"

    def filled(self):
        """the room a maximized map fills, normalized"""
        return list(self.outer or getattr(self, "manual_pos", None) or (_p._grid_box(self.grid) if self.grid is not None else [0.0, 0.0, 1.0, 1.0]))

    def newplot(self):
        raise _err("The current axes is geographic, and this plot needs Cartesian axes: make them first, with figure, subplot, axes or nexttile.")

    def geo_newplot(self):
        """before geoplot and geoscatter: with hold off, start over but for Position, Units and Basemap"""
        basemap = self.props["Basemap"]
        _p.Axes.newplot(self)
        if _text(self.props["NextPlot"]).lower() == "replace":
            self.props["Basemap"] = basemap

    def reset(self, keep=None):
        _p.Axes.reset(self, keep)
        self.asked = None
        self.name_axes()

    def data_range(self, axis):
        return None

    def view(self):
        """the limits asked for, or else the data's with a margin, or the world: (latmin, latmax), (lonmin, lonmax)"""
        if self.asked is not None:
            return self.asked
        pts = [q for c in self.children if isinstance(c, _Geo) for q in c.points() if abs(q[0]) < 90 and math.isfinite(q[1])]
        if not pts:
            return (-_POLE, _POLE), (-180.0, 180.0)
        ys = [_mercator(max(-_POLE, min(_POLE, a))) for a, _ in pts]
        xs = [b for _, b in pts]
        far = max(max(ys) - min(ys), max(xs) - min(xs))
        # (a twentieth of the larger range on every side)
        m = 0.05 * far or _NEAR
        return (max(-_POLE, _latitude(min(ys) - m)), min(_POLE, _latitude(max(ys) + m))), (min(xs) - m, max(xs) + m)

    def spans(self, w, h):
        """the x and y ranges drawn in a box of w by h pixels: the view, one of them widened about its middle so that both
        have the scale the projection asks for"""
        (a, b), (x0, x1) = self.view()
        y0, y1 = _mercator(a), _mercator(b)
        s = max((x1 - x0) / w, (y1 - y0) / h)
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2
        # (within the latitudes the map has, when it is high enough)
        room = _mercator(_POLE) - s * h / 2
        my = max(-room, min(room, my)) if room > 0 else 0.0
        return (mx - s * w / 2, mx + s * w / 2), (my - s * h / 2, my + s * h / 2)

    def draw(self, mx, mfig):
        full = self.maximized()
        if full:
            mx.set_position(self.filled())
        bar = self.colorbar
        if bar is not None and _text(bar.props.get("Visible", _m.Char("on"))) != "on":
            bar = None
        if bar is not None and not _p._bar_inside(bar):
            # (room for the bar's tick labels, as beside other axes)
            fx, fy, fw, fh = mx._rect
            mx._rect = (fx, fy, fw * 0.92, fh)
        fig = _p._fig_size(self.figure())
        w, h = max(1.0, mx._rect[2] * fig[0]), max(1.0, mx._rect[3] * fig[1])
        xl, yl = self.spans(w, h)
        cmap, clim = _p._MCmap(self.get_prop("Colormap")), _p._vec(self.get_prop("CLim"))
        back = _p._hex(_p._rgbof(self.props["Color"])) or "#ffffff"
        labels = _p._legend_labels(self)
        for c in self.children:
            if not c.valid or _text(c.props["Visible"] if "Visible" in c.props else _m.Char("on")) == "off":
                continue
            if isinstance(c, GeoLine):
                _draw_line(c, mx, labels.get(id(c)), back, xl)
            elif isinstance(c, GeoScatter):
                _draw_scatter(c, mx, labels.get(id(c)), back, cmap, clim, xl)
            else:
                lat, lon = _p._vec(c.props["Position"])[:2]
                y = _mercator(lat)
                if math.isfinite(y) and math.isfinite(lon):
                    mx.text(lon + _turn(lon, xl), y, _p._tex(c, _p._text_value(c.props["String"])), fontsize=_p._text_points(c),
                            color=_p._hex(_p._rgbof(c.props["Color"])), ha=_text(c.props["HorizontalAlignment"]),
                            va=_p._VA.get(_text(c.props["VerticalAlignment"]).lower(), "center"), rotation=_p._f(c.props["Rotation"]))
        mx.set_xlim(*xl)
        mx.set_ylim(*yl)
        # (the box is drawn smaller where long tick labels need the room: the ranges widen to its shape then)
        mx.set_aspect("equal")
        mx._opts["_adjustable"] = "_widen"
        fmt = _text(self.props["TickLabelFormat"])
        xt, yt = _ticks(xl, w, 60, fmt, False), _ticks(yl, h, 40, fmt, True)
        mx.set_xticks([] if full else [p for p, _ in xt], [] if full else [t for _, t in xt])
        mx.set_yticks([] if full else [p for p, _ in yt], [] if full else [t for _, t in yt])
        # (its own ranges are the projection's, not latitudes: left out of the picture's description)
        mx._opts["plot_ranges"] = False
        if not full:
            _p._set_title(self, mx)
            for t, put in ((self.xlabel, mx.set_xlabel), (self.ylabel, mx.set_ylabel)):
                if _p._text_value(t.props["String"]):
                    put(_p._tex(t, _p._text_value(t.props["String"])), **_p._sized(t, 10.0))
            if _p._sized(self, 10.0):
                mx.tick_params(labelsize=_p._points(self, 10.0))
            if _text(self.props["Grid"]) == "on":
                mx.set_axisbelow(True)
                mx.grid(True)
        if _text(self.props["Basemap"]) == "none":
            if back != "#ffffff":
                mx.set_facecolor(back)
        elif not _noted[0]:
            _noted[0] = True
            _m.warning_("Sagebrush does not draw base maps, which come from a server: the map's background is plain.", note=True)
        if _text(self.props["Visible"]) == "off":
            mx.axis("off")
        if self.legend is not None and _text(self.legend.props["Visible"]) == "on" and self.legend.shown():
            _p._draw_legend(self.legend, mx)
        if bar is not None:
            _p._draw_colorbar(bar, cmap, clim, mx, mfig)


# ------------------------------------------------------------------ ticks


def _steps(fmt):
    """the distances between ticks, in degrees, from small to large: round in the units the labels show"""
    unit = {"dd": 1, "dm": 60, "dms": 3600}[fmt.lstrip("-")]
    out = [Fraction(d, 10 ** k * unit) for k in range(9, 0, -1) for d in (1, 2, 5)]
    if unit == 3600:
        out += [Fraction(d, 3600) for d in (1, 2, 5, 10, 15, 30)]
    if unit >= 60:
        out += [Fraction(d, 60) for d in (1, 2, 5, 10, 15, 30)]
    return out + [Fraction(d) for d in (1, 2, 5, 10, 15, 30, 45, 60, 90, 180, 360)]


def _ticks(span, size, apart, fmt, lat):
    """[(place, label)] of the ticks in span, drawn over size pixels, at least apart pixels from one another, and
    longitudes, whose labels stand side by side, as far as their labels need"""
    ends = [_latitude(v) for v in span] if lat else span
    if not ends[1] > ends[0]:
        return []
    out = []
    for step in _steps(fmt):
        if (ends[1] - ends[0]) / float(step) > size / 8:
            continue
        ks = range(math.ceil(Fraction(ends[0]) / step), math.floor(Fraction(ends[1]) / step) + 1)
        at = [k * step for k in ks if not lat or abs(k * step) < 90]
        out = [(_mercator(float(v)) if lat else float(v), _label(v, step, fmt, lat)) for v in at]
        apart = apart if lat else max([apart] + [10 * len(t) + 16 for _, t in out])
        if all((q[0] - p[0]) * size / (span[1] - span[0]) >= apart for p, q in zip(out, out[1:])):
            break
    return out


def _decimal(v, places, width=0):
    """the fraction v, a multiple of 10^-places, in decimals, its whole part of at least width digits"""
    n = int(v * 10 ** places)
    whole, part = divmod(n, 10 ** places)
    return str(whole).zfill(width) + ("." + str(part).zfill(places) if places else "")


def _places(step):
    """how many decimals the multiples of step need"""
    p = 0
    while (step * 10 ** p).denominator != 1:
        p += 1
    return p


def _label(v, step, fmt, lat):
    """the label of the tick at v degrees, exactly, with the minutes and seconds that multiples of step need"""
    if not lat:
        # (the same meridian between -180 and 180)
        v = (v + 180) % 360 - 180 if not -180 <= v <= 180 else v
    a, kind = abs(v), fmt.lstrip("-")
    if kind == "dd" or step.denominator == 1:
        s = _decimal(a, _places(step)) + "\u00b0"
    else:
        whole, minutes = int(a), (a - int(a)) * 60
        s = "%d\u00b0" % whole
        if kind == "dm" or (step * 60).denominator == 1:
            s += _decimal(minutes, _places(step * 60), 2) + "'"
        else:
            s += "%02d'" % int(minutes) + _decimal((minutes - int(minutes)) * 60, _places(step * 3600), 2) + '"'
    if fmt[0] == "-":
        return ("-" if v < 0 else "") + s
    # (the equator, Greenwich and the meridian opposite are on neither side)
    return s + ("" if v == 0 or not lat and a == 180 else ("N" if v > 0 else "S") if lat else ("E" if v > 0 else "W"))


# ------------------------------------------------------------------ drawing


_NO_FACE = ("+", "*", "x", "_", "|")


def _paint(v, own, back):
    """a marker's face or edge as matplotlib takes it: 'auto' and 'flat' as given by own, 'none', or its color"""
    t = _text(v).lower() if _istext(v) else ""
    return "none" if t == "none" else own if t == "flat" else back if t == "auto" else _p._hex(_p._rgbof(v))


def _draw_line(c, mx, label, back, span):
    pts = c.points()
    ls, mk = _text(c.props["LineStyle"]), _p._mpl_marker(_text(c.props["Marker"]))
    col = _p._hex(_p._rgbof(c.props["Color"]))
    edge = _paint(c.props["MarkerEdgeColor"], col, col) or "none"
    face = _paint(c.props["MarkerFaceColor"], col, back) or "none"
    if not pts or (ls == "none" or col is None) and mk is None:
        return
    kw = {"color": col or "none", "linestyle": ls if col is not None else "none", "linewidth": _p._lw(c.props["LineWidth"])}
    if mk is not None:
        # (a point is its edge's color all through)
        kw.update(marker=mk, markersize=_p._f(c.props["MarkerSize"]), markeredgecolor=edge, markerfacecolor=edge if mk == "." else face,
                  markeredgewidth=_p._lw(c.props["LineWidth"]))
    if label:
        kw["label"] = label
    # (once for each number of turns that brings some of it into the picture)
    for t in _turns([b if math.isfinite(_mercator(a)) else math.nan for a, b in pts], ls != "none" and col is not None, span):
        mx.plot([b + t for _, b in pts], [_mercator(a) for a, _ in pts], **kw)
        kw.pop("label", None)


def _draw_scatter(c, mx, label, back, cmap, clim, span):
    pts = c.points()
    n = len(pts)
    mk = _p._mpl_marker(_text(c.props["Marker"]))
    size, v = _p._vec(c.props["SizeData"]), c.indices()
    size = size * n if len(size) == 1 else size
    if v is not None:
        lo, hi = clim
        cols = [cmap._color((t - lo) / (hi - lo)) if math.isfinite(t) else None for t in v]
    else:
        cols = [_p._hex(tuple(r)) for r in _m._mat(c.props["CData"]).tolist()]
    cols = cols * n if len(cols) == 1 else cols
    if mk is None or not n:
        return
    if len(size) != n or len(cols) != n:
        raise _err("geoscatter: SizeData and CData must be for one marker, or have one value or color for each of the %d points." % n)
    keep = [i for i, (a, b) in enumerate(pts) if math.isfinite(_mercator(a)) and math.isfinite(b) and size[i] > 0 and cols[i]]
    face, edge = ([_paint(c.props[k], cols[i], back) for i in keep] for k in ("MarkerFaceColor", "MarkerEdgeColor"))
    if mk == ".":
        face = [e if e != "none" else f for e, f in zip(edge, face)]
    if not keep or mk in _NO_FACE and edge[0] == "none" or face[0] == edge[0] == "none":
        return
    kw = {"label": label} if label else {}

    def seen(cols, k):
        """the colors with their markers' opacity, property k"""
        if cols[0] == "none":
            return cols
        a = _p._marker_alphas(c, k, n)
        return [f if a[i] >= 1 else f + "%02x" % int(round(255 * max(0.0, a[i]))) for i, f in zip(keep, cols)]
    # (a point is its edge's color all through)
    face = seen(face, "MarkerEdgeAlpha" if mk == "." and edge[0] != "none" else "MarkerFaceAlpha")
    edge = seen(edge, "MarkerEdgeAlpha")
    mx.scatter([pts[i][1] + _turn(pts[i][1], span) for i in keep], [_mercator(pts[i][0]) for i in keep], s=[size[i] for i in keep], marker=mk,
               facecolors=edge if mk in _NO_FACE else face, edgecolors=edge, linewidths=_p._lw(c.props["LineWidth"]), **kw)


# ------------------------------------------------------------------ arguments


def _word(v, words, what):
    t = _text(v) if _istext(v) else None
    if t not in words:
        raise _err("%s must be one of %s." % (what, ", ".join("'%s'" % w for w in words))
                   + (" Custom base maps are not supported in Sagebrush." if what == "Basemap" and t else ""))
    return t


def _degrees(v, what, lat):
    """latitudes or longitudes as a matrix in MATLAB's orientation"""
    if _istext(v) or not _m._isnumlike(v) or _m.class_(v) not in ("double", "single") or _m._arr(v).dtype.kind == "c":
        raise _err("%s must be real numbers of class double or single, in degrees (tables are not supported in Sagebrush)." % what)
    a = _m._mat(v)
    if np.isinf(a).any():
        raise _err("%s must be finite, or NaN for a gap." % what)
    if lat and (np.abs(a[~np.isnan(a)]) > 90).any():
        raise _err("%s must be from -90 to 90." % what)
    return a


def _sets(lat, lon, fname):
    """[(latitudes, longitudes)]: a line or set of markers for each column, the documented pairing of vectors and matrices"""
    A, B = _degrees(lat, fname + ": the latitude", True), _degrees(lon, fname + ": the longitude", False)
    if not A.size or not B.size:
        raise _err("%s: empty coordinates are not supported in Sagebrush." % fname)
    if 1 in A.shape and 1 in B.shape:
        if A.size != B.size:
            raise _err("%s: the vectors of latitudes and longitudes must have the same length." % fname)
        return [(A.reshape(-1).tolist(), B.reshape(-1).tolist())]
    if 1 not in A.shape and 1 not in B.shape:
        if A.shape != B.shape:
            raise _err("%s: the matrices of latitudes and longitudes must have the same size." % fname)
        return [(A[:, j].tolist(), B[:, j].tolist()) for j in range(A.shape[1])]
    v, M = (A, B) if 1 in A.shape else (B, A)
    if v.size not in M.shape:
        raise _err("%s: the vector's length must be the matrix's number of rows or of columns." % fname)
    M = M if v.size == M.shape[0] else M.T
    out = [(v.reshape(-1).tolist(), M[:, j].tolist()) for j in range(M.shape[1])]
    return out if v is A else [(b, a) for a, b in out]


def _pairs(args, fname):
    """({name: value}, the Parent given or None)"""
    if len(args) % 2 or not all(_istext(a) for a in args[::2]):
        raise _err("%s: properties are given as pairs of a name and a value." % fname)
    props = [(_text(args[i]), args[i + 1]) for i in range(0, len(args), 2)]
    parent = [v for k, v in props if k.lower() == "parent"]
    return {k: v for k, v in props if k.lower() != "parent"}, parent[-1] if parent else None


def _first_axes(args, fname):
    """(the geographic axes a first argument names, or None; the other arguments)"""
    args = list(args)
    if args and isinstance(args[0], _p.GObj):
        return _geographic(args[0], fname), args[1:]
    return None, args


def _geographic(ax, fname):
    if not isinstance(ax, GeoAxes):
        raise _err("%s: the axes given must be geographic (geoaxes)." % fname)
    ax.check_valid()
    return ax


def _current():
    f = _p._current_figure()
    a = _p._current_axes(f) if f is not None else None
    return a if isinstance(a, GeoAxes) else None


def _here(fname, plots):
    """the current geographic axes, or a new one: in the place of current Cartesian axes that are empty, or that the plot
    replaces with hold off"""
    f = _p.gcf()
    old = _p._current_axes(f)
    if isinstance(old, GeoAxes):
        return old
    if old is None:
        new = GeoAxes(f)
    else:
        if old.holding():
            raise _err("%s: hold is on for Cartesian axes, which can't take a map: call geoaxes first, then hold on." % fname)
        if not plots and (old.children or _p._text_value(old.title.props["String"])):
            raise _err("%s: the current axes has a Cartesian plot: make a map first, with geoaxes, geoplot or geoscatter." % fname)
        home = old.parent
        at = home.children.index(old)
        new = GeoAxes(home, old.grid)
        home.children.remove(new)
        home.children.insert(at, new)
        new.props["Units"] = old.props["Units"]
        for k in ("tile", "manual_pos"):
            if getattr(old, k, None) is not None:
                setattr(new, k, getattr(old, k))
        old.delete()
    f.current_axes = new
    _p._callback(new, "CreateFcn")
    return new


def _done(nargout, v):
    return v if nargout else _m.NOVAL


# ------------------------------------------------------------------ the functions


@bi("geoaxes")
def geoaxes_(nargout, *args):
    """geoaxes, geoaxes(Name, Value), geoaxes(parent, ...): new geographic axes; geoaxes(gx): gx the current axes"""
    args = list(args)
    if len(args) == 1 and isinstance(args[0], _p.Axes):
        return _done(nargout, _p._FUNCS["axes"](1, [_geographic(args[0], "geoaxes")]))
    home = args.pop(0) if args and isinstance(args[0], _p.GObj) else None
    props, parent = _pairs(args, "geoaxes")
    home = home or parent
    if home is not None:
        if not isinstance(home, (_p.Figure, _p.TiledLayout)):
            raise _err("geoaxes: the parent must be a figure or a tiled layout.")
        home.check_valid()
        _p._select(home.figure())
    home = home or _p.gcf()
    f, tiled = home.figure(), isinstance(home, _p.TiledLayout)
    before = f.current_axes
    ax = GeoAxes(home, _p._tile_grid(home, 1, 1, 1) if tiled else None)
    if tiled:
        ax.tile = (1, 1, 1)
    f.current_axes = ax
    try:
        _p._make(ax, props)
    except BaseException:
        ax.delete()
        f.current_axes = before
        raise
    return _done(nargout, ax)


@bi("geoplot")
def geoplot_(nargout, *args):
    """lines through latitudes and longitudes: geoplot(lat, lon, LineSpec, lat2, lon2, ..., Name, Value), geoplot(gx, ...)"""
    ax, args = _first_axes(args, "geoplot")
    groups = []
    while args and not _istext(args[0]):
        if len(args) < 2 or _istext(args[1]):
            raise _err("geoplot: latitudes and longitudes come in pairs.")
        sets = _sets(args[0], args[1], "geoplot")
        args = args[2:]
        spec = None
        # (text that is a LineSpec is one, unless it could only be the name of the last property)
        if args and _p._islinespec(args[0]):
            spec = _text(args.pop(0))
        groups.append((sets, spec))
    if not groups:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    props, parent = _pairs(args, "geoplot")
    ax = ax or (_geographic(parent, "geoplot") if parent is not None else _here("geoplot", True))
    ax.geo_newplot()
    return _done(nargout, _p._harr(_made([lambda s=s, a=a, b=b: _p._new_line(ax, GeoLine, s, props, LatitudeData=_p._colvec(a), LongitudeData=_p._colvec(b))
                                         for sets, s in groups for a, b in sets], ax)))


def _made(makers, ax):
    """the objects made in turn, or none of them: one refused takes those before it along"""
    n = len(ax.children)
    try:
        return [f() for f in makers]
    except BaseException:
        for c in list(ax.children)[n:]:
            c.delete()
        raise


def _sizes(A, sets, matrix, fname="geoscatter"):
    """SizeData for each set of points"""
    if _istext(A) or not _m._isnumlike(A) or _m._arr(A).dtype.kind not in "fiu":
        raise _err("%s: the marker sizes must be real numbers." % fname)
    if not _m._numel(A):
        return [36.0] * len(sets)
    M = _m._mat(A).astype(np.float64)
    if (M <= 0).any() or np.isinf(M).any():
        raise _err("%s: the marker sizes must be positive." % fname)
    n = len(sets[0][0])
    if M.size == 1:
        return [float(M[0, 0])] * len(sets)
    if 1 in M.shape and M.size == n:
        return [_p._colvec(M.reshape(-1).tolist())] * len(sets)
    if matrix is not None and M.shape == matrix.shape:
        M = M if M.shape == (n, len(sets)) else M.T
        return [_p._colvec(M[:, j].tolist()) for j in range(len(sets))]
    raise _err("%s: the marker sizes must be one number, one for each point, or a matrix of the coordinates' size." % fname)


def _marker_colors(C, sets, single):
    """CData for each set of points"""
    if _istext(C):
        c = _p._color(C)
        if c == "none":
            raise _err("geoscatter: 'none' is not a color for the markers: use MarkerFaceColor or MarkerEdgeColor.")
        return [_p._rgb_value(c)] * len(sets)
    if not _m._isnumlike(C) or _m._arr(C).dtype.kind not in "fiu" or not _m._numel(C):
        raise _err("geoscatter: the colors must be a color's name, RGB rows, or a vector of real numbers.")
    M = _m._mat(C).astype(np.float64)
    n = len(sets[0][0])
    if M.shape[1] == 3 and (M.shape[0] == 1 or M.shape[0] == (n if single else len(sets))):
        if not ((M >= 0) & (M <= 1)).all():
            raise _err("geoscatter: RGB values must be from 0 to 1.")
        if M.shape[0] == 1 or not single:
            return [_p._rgb_value(M[j if M.shape[0] > 1 else 0].tolist()) for j in range(len(sets))]
        return [_m.cp(C)]
    if single and 1 in M.shape and M.size == n:
        return [_m._unmat(M.reshape((-1, 1)))]
    raise _err("geoscatter: the colors must be one color, one for each point%s." % (", or a vector with a number for each" if single else "'s set"))


def _is_color(a):
    try:
        return _p._color(a) != "none"
    except _m.MatlabError:
        return False


@bi("geoscatter")
def geoscatter_(nargout, *args):
    """markers at latitudes and longitudes: geoscatter(lat, lon, A, C, marker, 'filled', Name, Value), geoscatter(gx, ...)"""
    ax, args = _first_axes(args, "geoscatter")
    if len(args) < 2:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    lat, lon, args = args[0], args[1], args[2:]
    sets = _sets(lat, lon, "geoscatter")
    matrix = next((M for M in (_m._mat(lon), _m._mat(lat)) if 1 not in M.shape), None)
    A = C = marker = None
    filled = False
    if args and not _istext(args[0]):
        A = args.pop(0)
        if args and not _istext(args[0]):
            C = args.pop(0)
    while args and _istext(args[0]):
        t = _text(args[0])
        if t.lower() == "filled":
            filled = True
        elif t in _p._MARKERS and marker is None:
            marker = _p._linespec(t)[2] if t != "none" else t
        elif C is None and _is_color(args[0]):
            C = args[0]
        else:
            break
        args.pop(0)
    props, parent = _pairs(args, "geoscatter")
    sizes = _sizes(A, sets, matrix) if A is not None else [36.0] * len(sets)
    # (as the page has it, colors for each point need vectors, sizes too)
    single = matrix is None and (A is None or not _m._numel(A) or 1 in _m._mat(A).shape)
    colors = _marker_colors(C, sets, single) if C is not None else None
    ax = ax or (_geographic(parent, "geoscatter") if parent is not None else _here("geoscatter", True))
    ax.geo_newplot()

    def make(j):
        own = _p._rgb_value(ax.next_color())
        s = GeoScatter(ax, LatitudeData=_p._colvec(sets[j][0]), LongitudeData=_p._colvec(sets[j][1]), SizeData=_m.cp(sizes[j]),
                       CData=own if colors is None else _m.cp(colors[j]), Marker=_m.Char(marker or "o"))
        if colors is None:
            s.color_at = ax.color_index - 1
        else:
            s.fixed_color = True
        if filled or colors is not None:
            s.props["MarkerFaceColor"] = _m.Char("flat")
        if filled:
            s.props["MarkerEdgeColor"] = _m.Char("none")
        _p._make(s, props)
        return s
    return _done(nargout, _p._harr(_made([lambda j=j: make(j) for j in range(len(sets))], ax)))


@bi("geolimits")
def geolimits_(nargout, *args):
    """geolimits(latlim, lonlim), geolimits('auto'), geolimits('manual'), geolimits(gx, ...)"""
    ax, args = _first_axes(args, "geolimits")
    if nargout or not args:
        raise _err("geolimits: returning the limits is not supported in Sagebrush: the map widens the ones asked for to its size in pixels.")
    if len(args) == 1 and _istext(args[0]):
        mode = _word(args[0], ("auto", "manual"), "geolimits: the mode")
        ax = ax or _current()
        if ax is None:
            raise _err("geolimits: there are no current geographic axes.")
        ax.asked = ax.view() if mode == "manual" else None
        ax.touch()
        return _m.NOVAL
    if len(args) != 2:
        raise _err("geolimits: give the latitude limits and the longitude limits, or 'auto' or 'manual'.")
    lims = []
    for v, what in zip(args, ("latitude", "longitude")):
        a = _degrees(v, "geolimits: the %s limits" % what, what == "latitude").reshape(-1).tolist()
        if len(a) != 2 or not a[0] < a[1]:
            raise _err("geolimits: the %s limits must be two numbers, the smaller first." % what)
        lims.append((a[0], a[1]))
    south, north = max(-_POLE, lims[0][0]), min(_POLE, lims[0][1])
    if not south < north:
        raise _err("geolimits: latitudes beyond 85 degrees are not supported in Sagebrush.")
    ax = ax or _here("geolimits", False)
    ax.asked = (south, north), lims[1]
    ax.touch()
    return _m.NOVAL


def _setting(nargout, args, fname, prop):
    """geobasemap and geotickformat: a property of the geographic axes set, or read"""
    ax, args = _first_axes(args, fname)
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    if args:
        if nargout:
            raise _err("Too many output arguments.", "MATLAB:maxlhs")
        _word(args[0], BASEMAPS if prop == "Basemap" else FORMATS, prop)
        (ax or _here(fname, False)).mset(prop, args[0])
        return _m.NOVAL
    ax = ax or _current()
    if ax is None:
        raise _err("%s: there are no current geographic axes." % fname)
    return ax.mget(prop)


@bi("geobasemap")
def geobasemap_(nargout, *args):
    """geobasemap(name), geobasemap(gx, name): the base map's name, kept but not drawn; geobasemap: the one set"""
    return _setting(nargout, args, "geobasemap", "Basemap")


@bi("geotickformat")
def geotickformat_(nargout, *args):
    """geotickformat(fmt), geotickformat(gx, fmt): how tick labels show degrees; geotickformat: the format set"""
    return _setting(nargout, args, "geotickformat", "TickLabelFormat")
