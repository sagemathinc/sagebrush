"""heatmap and its HeatmapChart (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The rules are those of the public pages of heatmap and of HeatmapChart's properties.  What they leave open is
Sagebrush's choice, said where it is made and in the catalog's entry.  The chart stands where an axes would (gca returns
it, title and nexttile work), so it is an Axes to lib/_matlab_plot.py, with properties and a drawing of its own.
"""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _mp
from _matlab import _err, _istext, _text
from _matlab_fn import bi

_SCALINGS = ("scaled", "scaledrows", "scaledcolumns", "log")
_MAPS = ("viridis", "jet", "hot", "gray", "cool", "spring", "summer", "autumn", "winter", "bone", "copper", "pink", "hsv", "turbo", "lines",
         "sky", "abyss", "nebula")
# (properties of the page that need tables, or a layout this chart doesn't have yet)
_TABLE_PROPS = ("sourcetable", "xvariable", "yvariable", "colorvariable")
_LATER_PROPS = ("outerposition", "positionconstraint", "layout")
_TEXTS = ("Title", "XLabel", "YLabel")
_COMPUTED = _TEXTS + ("ColorData", "ColorLimits", "Colormap", "ColorDisplayData") + tuple(
    a + k for a in "XY" for k in ("Data", "DisplayData", "DisplayLabels", "Limits"))
# the default colormap where there is no sky: the page names it but no page prints its colors, so these are Sagebrush's own
_LIGHT, _DARK = (0.90, 0.95, 1.0), (0.0, 0.4470, 0.7410)


def _ramp(m=256):
    t = np.linspace(0.0, 1.0, m).reshape((m, 1))
    return _m._unmat(np.array([_LIGHT]) * (1 - t) + np.array([_DARK]) * t)


def _named_map(name):
    name = name.lower()
    if name == "parula":
        _m._B[name].call(1, [])  # (refused, in its own words)
    b = _m._B.get(name) if name in _MAPS else None
    if b is None:
        raise _err("heatmap: the colormap '%s' is not supported in Sagebrush." % name)
    return b.call(1, [256.0])


def _number_label(x):
    t = "%.5g" % x
    if not math.isfinite(x) or float(t) != x:
        if math.isfinite(x) and x == math.floor(x) and abs(x) < 2 ** 53:
            return "%d" % x
        raise _err("heatmap: numbers as labels are supported in Sagebrush when finite with at most 5 significant digits; give text instead.")
    return "%d" % x if x == math.floor(x) and abs(x) < 2 ** 53 else t


def _label_values(v, what):
    """(the labels as Python strings, whether they were a string array)"""
    t = type(v)
    if t is _m.Cell:
        if not all(_istext(e) for e in v.a):
            raise _err("%s must be a cell array of character vectors, or a string array." % what)
        out, strings = [_text(e) for e in v.a], False
    elif t is _m.StrArr or t is _m.Str:
        out, strings = (list(v.a) if t is _m.StrArr else [v.s]), True
        if any(e is None for e in out):
            raise _err("%s: missing strings are not supported in Sagebrush." % what)
    elif isinstance(v, _m.ValueObj):
        raise _err("%s: values of class %s are not supported in Sagebrush: give text, such as string(x)." % (what, _m.class_(v)))
    elif _m._isnumlike(v) and not _istext(v) and _m._arr(v).dtype.kind in "fiu":
        out, strings = [_number_label(x) for x in _mp._vec(v)], False
    else:
        raise _err("%s must be a cell array of character vectors, a string array or numbers." % what)
    d = _m._dims(v)
    if len(d) > 2 or len(out) and 1 not in d:
        raise _err("%s must be a vector." % what)
    return out, strings


def _color_data(v):
    """cdata as a matrix of doubles, in MATLAB's orientation"""
    if isinstance(v, _m.ValueObj) and _m.class_(v) in ("table", "timetable"):
        raise _err("heatmap of a table is not supported in Sagebrush yet: give the matrix of the cells' values.")
    if _istext(v) or not _m._isnumlike(v) or _m._arr(v).dtype.kind not in "fiu":
        raise _err("heatmap: the color data must be a matrix of real numbers.")
    d = _m._dims(v)
    if len(d) > 2:
        raise _err("heatmap: the color data must be a matrix, not an array of %d dimensions." % len(d))
    if 0 in d:
        raise _err("heatmap: empty color data is not supported in Sagebrush.")
    return _m._mat(v)


def _part(v, lo, hi):
    """(v - lo)/(hi - lo), the constant's 0.5: its middle color"""
    if not hi > lo:
        return np.where(np.isnan(v), np.nan, 0.5)
    if math.isinf(hi - lo):
        v, lo, hi = v / 2, lo / 2, hi / 2
    return (v - lo) / (hi - lo)


def _finite_range(v):
    v = v[np.isfinite(v)]
    return (float(v.min()), float(v.max())) if v.size else None


class _Side:
    """the values along x or y: those of the data, those shown and in which order, their labels and the limits"""

    def __init__(self, values, strings):
        if len(set(values)) != len(values):
            raise _err("heatmap: the values along an axis must be different from each other.")
        self.values, self.strings = list(values), strings
        self.shown, self.shown_strings = list(values), strings
        self.labels, self.label_strings = {}, strings
        self.limits = None

    def show(self, values, strings):
        if not values:
            raise _err("heatmap: the values to display must not be empty.")
        if len(set(values)) != len(values):
            raise _err("heatmap: the values to display must be different from each other.")
        self.shown, self.shown_strings = list(values), strings
        # (limits set before stay where both ends are still there, in order)
        if self.limits is not None and not (set(self.limits) <= set(values) and values.index(self.limits[0]) <= values.index(self.limits[1])):
            self.limits = None

    def texts(self):
        return [self.labels.get(v, v) for v in self.shown]

    def span(self):
        """the first and last position within the limits"""
        a, b = self.limits or (self.shown[0], self.shown[-1])
        return self.shown.index(a), self.shown.index(b)


def _column(a, strings, shape=None):
    shape = shape or (len(a), 1)
    return _m._strarr(list(a), shape) if strings else _m.Cell([_m.Char(e) for e in a], shape)


class HeatmapCells(_mp.GObj):
    """the chart's one child, hidden: a figure with it has something to draw"""
    TYPE = "heatmapcells"


class HeatmapChart(_mp.Axes):
    font_named = False
    _mclass = "matlab.graphics.chart.HeatmapChart"
    TYPE = "heatmap"

    def __init__(self, parent, C, x, y):
        self.C, self.given = _m._mat(C), _m.cp(C)
        self.side = {"X": x, "Y": y}
        self.cmap = self.limits = None
        _mp.Axes.__init__(self, None)
        # (its place in the parent's list comes when every argument has been accepted)
        self.parent = parent
        HeatmapCells(self, HandleVisibility=_m.Char("off"))
        self.ready = True
        self.touch()

    def touch(self):
        """after a change; the properties that are computed are put into props too, where a display and findobj read them"""
        _mp.Axes.touch(self)
        if self.valid and self.__dict__.get("ready"):
            for k in _COMPUTED:
                self.props[k] = self.mget(k)

    def defaults(self):
        on = lambda: _m.Char("on")
        return {"Title": None, "XLabel": None, "YLabel": None, "XData": None, "YData": None, "ColorData": None, "ColorMethod": _m.Char("none"),
                "ColorScaling": _m.Char("scaled"), "ColorLimits": None, "Colormap": None, "ColorbarVisible": on(), "GridVisible": on(),
                "CellLabelColor": _m.Char("auto"), "CellLabelFormat": _m.Char("%0.4g"), "ColorDisplayData": None,
                "FontColor": _mp._rgb_value(_mp._color(_m.Char(_mp._INK))), "FontName": _m.Char("Helvetica"), "FontSize": 10.0,
                "InnerPosition": None, "Interpreter": _m.Char("tex"),
                # (the page doesn't say the default color: Sagebrush's choice)
                "MissingDataColor": _mp._rgb_value((0.15, 0.15, 0.15)), "MissingDataLabel": _m.Char("NaN"), "Position": None,
                "ToolbarVisible": on(), "Units": _m.Char("normalized"), "XDisplayData": None, "XDisplayLabels": None, "XLimits": None,
                "YDisplayData": None, "YDisplayLabels": None, "YLimits": None}

    def reset_props(self):
        _mp.GObj.reset_props(self)

    def is3d(self):
        return False

    def holding(self):
        return False

    def newplot(self):
        raise _err("Plotting into a heatmap chart is not supported in Sagebrush: use figure or clf first.")

    # ---- the values

    def displayed(self):
        """ColorDisplayData: the cells in the order shown, NaN for a value the data doesn't have"""
        at = []
        for k in "YX":
            s = self.side[k]
            where = {v: i for i, v in enumerate(s.values)}
            at.append(np.array([where.get(v, -1) for v in s.shown], dtype=np.int64))
        D = self.C[at[0]][:, at[1]]
        D[at[0] < 0, :] = np.nan
        D[:, at[1] < 0] = np.nan
        return D

    def scaled(self):
        """the displayed values after ColorScaling, and their automatic limits"""
        D = self.displayed()
        how = _text(self.props["ColorScaling"])
        if how in ("scaledrows", "scaledcolumns"):
            S = D if how == "scaledcolumns" else D.T
            S = np.array(S)
            for j in range(S.shape[1]):
                r = _finite_range(S[:, j]) or (0.0, 0.0)
                inf = np.isinf(S[:, j])
                ends = np.where(S[:, j] > 0, 1.0, 0.0)
                S[:, j] = np.where(inf, ends, _part(np.where(inf, 0.0, S[:, j]), *r))
            return (S if how == "scaledcolumns" else S.T), (0.0, 1.0)
        if how == "log":
            some = D[~np.isnan(D)]
            with np.errstate(all="ignore"):
                D = -np.log(-D) if some.size and bool((some < 0).all()) else np.log(np.where(D < 0, np.nan, D))
        r = _finite_range(D + 0.0) or (0.0, 1.0)
        # (one value only: one below and one above it, as this file's axes do; the page doesn't say)
        return D, r if r[0] < r[1] else (r[0] - 1, r[1] + 1)

    def color_limits(self):
        return self.limits or self.scaled()[1]

    # ---- the properties

    def mget(self, name):
        self.check_valid()
        if name.lower() in ("title", "xlabel", "ylabel"):
            return _m.cp(self.get_prop(self._key(name)).props["String"])
        return _mp.GObj.mget(self, name)

    def get_prop(self, k):
        if k in _TEXTS or k == "Subtitle":
            return getattr(self, k.lower())
        if k == "Colormap":
            if self.cmap is not None:
                return self.cmap
            return _named_map("sky") if "sky" in _m._B else _ramp()
        if k == "ColorData":
            return _m.cp(self.given)
        if k == "ColorDisplayData":
            return _m._unmat(self.displayed())
        if k == "ColorLimits":
            return _m._unmat(np.array([self.color_limits()]))
        if k in ("Position", "InnerPosition"):
            return _mp._colvec(self.position())
        if k[0] in "XY" and k[1:] in ("Data", "DisplayData", "DisplayLabels", "Limits"):
            s = self.side[k[0]]
            if k[1:] == "Data":
                return _column(s.values, s.strings)
            if k[1:] == "DisplayData":
                return _column(s.shown, s.shown_strings)
            if k[1:] == "DisplayLabels":
                return _column(s.texts(), s.label_strings)
            return _column(s.limits or (s.shown[0], s.shown[-1]), s.shown_strings, (1, 2))
        return self.props[k]

    def mset(self, name, value):
        self.check_valid()
        low = name.lower()
        if low in _TABLE_PROPS:
            raise _err("heatmap: %s is for charts of a table, which are not supported in Sagebrush yet." % name)
        if low in _LATER_PROPS:
            raise _err("heatmap: setting %s is not supported in Sagebrush." % name)
        if low not in ("parent", "children", "type"):
            # (an unknown name is an error)
            self._key(name)
        _mp.GObj.mset(self, name, value)

    def words(self, v, k, allowed):
        t = _text(v).lower() if _istext(v) else ""
        if t not in allowed:
            raise _err("%s must be one of: %s." % (k, ", ".join("'%s'" % w for w in allowed)))
        return _m.Char(t)

    def set_prop(self, k, value):
        if k in _TEXTS:
            h = self.get_prop(k)
            if type(value) not in (_m.Cell, _m.StrArr) and not _istext(value):
                raise _err("%s must be text, or a cell array or string array of lines." % k)
            _mp._tex_checked(h, _mp._text_value(value))
            h.props["String"] = _m.cp(value)
            return
        if k == "ColorDisplayData":
            raise _err("Unable to set the 'ColorDisplayData' property of class 'HeatmapChart' because it is read-only.", "MATLAB:class:SetProhibited")
        if k == "ColorData":
            C = _color_data(value)
            if C.shape != self.C.shape:
                raise _err("ColorData: a matrix of another size is not supported in Sagebrush: make a new heatmap.")
            self.C, self.given = C, _m.cp(value)
            return
        if k == "ColorMethod":
            self.words(value, k, ("none", "count", "mean", "median", "sum", "max", "min"))
            if _text(value).lower() != "none":
                raise _err("ColorMethod '%s' is for charts of a table, which are not supported in Sagebrush yet." % _text(value))
            value = _m.Char("none")
        elif k == "ColorScaling":
            value = self.words(value, k, _SCALINGS)
        elif k == "ColorLimits":
            v = _mp._vec(value) if _m._isnumlike(value) and not _istext(value) else []
            if len(v) != 2 or not all(math.isfinite(t) for t in v) or not v[0] < v[1]:
                raise _err("ColorLimits must be [min max], two finite increasing numbers.")
            self.limits = (v[0], v[1])
            return
        elif k == "Colormap":
            if _istext(value):
                self.cmap = _named_map(_text(value))
                return
            d = _m._dims(value)
            if not _m._isnumlike(value) or len(d) != 2 or d[1] != 3 or d[0] < 1 or _m._arr(value).dtype.kind != "f" or not all(0 <= t <= 1 for t in _mp._vec(value)):
                raise _err("Colormap must be a colormap's name, or a matrix of 3 columns with values from 0 to 1.")
            self.cmap = _m.cp(value)
            return
        elif k in ("CellLabelColor", "MissingDataColor", "FontColor"):
            if _istext(value):
                if k != "CellLabelColor" or _text(value) not in ("auto", "none"):
                    raise _err("%s: '%s' is not a color." % (k, _text(value)))
            else:
                c = _mp._color(value)
                if not all(0 <= t <= 1 for t in c):
                    raise _err("%s: an RGB triplet's values are from 0 to 1." % k)
                value = _mp._rgb_value(c)
        elif k in ("CellLabelFormat", "MissingDataLabel"):
            if not _istext(value):
                raise _err("%s must be text." % k)
            value = _m.Char(_text(value))
            _mp._tex_checked(self, _m._sprintf(_text(value), [1.0]) if k == "CellLabelFormat" else _text(value))
        elif k == "Interpreter":
            value = self.words(value, k, ("tex", "none", "latex"))
            self.check_texts(value)
            for h in (self.title, self.xlabel, self.ylabel):
                h.props["Interpreter"] = value
        elif k == "FontSize":
            v = _mp._vec(value) if _m._isnumlike(value) and not _istext(value) else []
            if len(v) != 1 or not 0 < v[0] < math.inf:
                raise _err("FontSize must be a positive number.")
            value = v[0]
        elif k == "FontName":
            if not _istext(value):
                raise _err("FontName must be text.")
            self.font_named = True
        elif k in ("Position", "InnerPosition", "Units"):
            # (no effect in a tiled layout, the page says)
            if k == "Units" or not self.in_tiles():
                _mp.Axes.set_prop(self, k, value)
            return
        elif k[0] in "XY" and k[1:] in ("Data", "DisplayData", "DisplayLabels", "Limits"):
            self.set_side(k, value)
            return
        self.props[k] = value

    def set_side(self, k, value):
        s = self.side[k[0]]
        v, strings = _label_values(value, k)
        if k[1:] == "Data":
            if len(v) != len(s.values):
                raise _err("%s must have %d values, one for each %s of the color data." % (k, len(s.values), "column" if k[0] == "X" else "row"))
            new = _Side(v, strings)
            self.check_labels(v)
            self.side[k[0]] = new
        elif k[1:] == "DisplayData":
            self.check_labels(v)
            s.show(v, strings)
        elif k[1:] == "DisplayLabels":
            if len(v) != len(s.shown):
                raise _err("%s must have %d labels, one for each value of %sDisplayData." % (k, len(s.shown), k[0]))
            self.check_labels(v)
            s.labels.update(zip(s.shown, v))
            s.label_strings = strings
        else:
            if len(v) != 2 or not set(v) <= set(s.shown) or s.shown.index(v[0]) > s.shown.index(v[1]):
                raise _err("%s must be two of the values of %sDisplayData, in their order." % (k, k[0]))
            s.limits = (v[0], v[1])

    def check_labels(self, texts):
        for t in texts:
            _mp._tex_checked(self, t)

    def check_texts(self, interpreter=None):
        """every text's markup, as interpreter (the chart's, if None) reads it: an error now, not when it is drawn"""
        it = interpreter or self.props["Interpreter"]
        h = _mp.Text(None, Interpreter=it)
        for t in [_mp._text_value(o.props["String"]) for o in (self.title, self.xlabel, self.ylabel)] + self.side["X"].texts() + self.side["Y"].texts():
            _mp._tex_checked(h, t)

    # ---- the drawing

    def draw(self, mx, mfig):
        """the cells as an image, a line between them, each value as text, the labels and the colorbar"""
        from _graphics import Image as GImage
        from matplotlib.pyplot import _png_url
        S = self.scaled()[0]
        lo, hi = self.color_limits()
        D = self.displayed()
        (x0, x1), (y0, y1) = self.side["X"].span(), self.side["Y"].span()
        S, D = S[y0:y1 + 1, x0:x1 + 1], D[y0:y1 + 1, x0:x1 + 1]
        nr, nc = D.shape
        cmap = _mp._MCmap(self.get_prop("Colormap"))
        m = cmap.M.shape[0]
        gone = np.isnan(S)
        # (at or beyond a limit: the first or the last color)
        k = np.clip(np.floor(np.clip(_part(np.where(gone, lo, S), lo, hi), 0, 1) * m), 0, m - 1).astype(np.int64)
        rgb = np.array(cmap.M, dtype=np.float64)[k]
        missing = _mp._vec(self.props["MissingDataColor"])
        rgb[gone] = missing
        px = np.full((nr, nc, 4), 255, dtype=np.uint8)
        px[:, :, :3] = np.clip(np.round(rgb * 255), 0, 255).astype(np.uint8)
        mx._add(GImage(_png_url(px), 0.5, nc + 0.5, -nr - 0.5, -0.5, what="heatmap %d by %d" % (nr, nc), pixelated=True,
                       first_col_x=0.5, first_row_y=-0.5))
        mx.set_xlim(0.5, nc + 0.5)
        mx.set_ylim(-nr - 0.5, -0.5)
        bar = _text(self.props["ColorbarVisible"]) == "on"
        if bar:
            fx, fy, fw, fh = mx._rect
            mx._rect = (fx, fy, fw * 0.92, fh)
        w, h = _mp._fig_size(self.figure())
        _, _, bw, bh = mx.get_position().bounds
        cw, ch = bw * w * (0.82 if bar else 1.0) / nc, bh * h / nr
        if _text(self.props["GridVisible"]) == "on" and min(cw, ch) >= 4:
            for i in range(1, nc):
                mx.axvline(i + 0.5, color=_mp._INK, linewidth=0.5)
            for i in range(1, nr):
                mx.axhline(-i - 0.5, color=_mp._INK, linewidth=0.5)
        size, ink = self.props["FontSize"], _mp._hex(_mp._rgbof(self.props["FontColor"]))
        self.draw_labels(mx, D, rgb, gone, cw, ch, size)
        self.draw_ticks(mx, cw, ch, (x0, x1), (y0, y1), size, ink)
        # (the title and the axis labels are a tenth larger, the page says)
        big = {"fontsize": size * 1.1, "color": ink}
        for o, put, more in ((self.title, mx.set_title, {"fontweight": "bold" if _text(self.title.props["FontWeight"]).lower() == "bold" else "normal"}),
                             (self.xlabel, mx.set_xlabel, {}), (self.ylabel, mx.set_ylabel, {})):
            t = _mp._text_value(o.props["String"])
            if t:
                put(_mp._tex(o, t), **big, **more)
        if bar:
            self.draw_bar(mx, mfig, cmap, (lo, hi), bool(gone.any()), missing, size, ink)

    def draw_labels(self, mx, D, rgb, gone, cw, ch, size):
        """each cell's value: smaller where the cells are, and none at all where they would be under 4 points; none in a cell
        without data (Sagebrush's choices)"""
        color = self.props["CellLabelColor"]
        if _istext(color) and _text(color) == "none":
            return
        # (no label of a character fits: nothing to format)
        px = 100 / 72
        if ch < 4 * px * 1.2 or cw < 4 * px * 0.6:
            return
        fmt = _text(self.props["CellLabelFormat"])
        nr, nc = D.shape
        texts = [[None if gone[i, j] and D[i, j] != D[i, j] else _m._sprintf(fmt, [float(D[i, j])]) for j in range(nc)] for i in range(nr)]
        longest = max((len(t) for row in texts for t in row if t), default=0)
        if not longest:
            return
        size = min(size, ch / px / 1.2, cw / px / (0.6 * longest))
        if size < 4:
            return
        given = None if _istext(color) else _mp._hex(_mp._rgbof(color))
        light = rgb[:, :, 0] * 0.299 + rgb[:, :, 1] * 0.587 + rgb[:, :, 2] * 0.114
        for i in range(nr):
            for j in range(nc):
                if texts[i][j]:
                    # ('auto': black on a light cell, white on a dark one)
                    mx.text(j + 1, -i - 1, _mp._tex(self, texts[i][j]), fontsize=size, ha="center", va="center",
                            color=given or ("#000000" if light[i, j] > 0.5 else "#ffffff"))

    def draw_ticks(self, mx, cw, ch, xs, ys, size, ink):
        """the labels along the axes, every second, third, ... one where they would run into each other"""
        px = size * 100 / 72
        X, Y = self.side["X"].texts()[xs[0]:xs[1] + 1], self.side["Y"].texts()[ys[0]:ys[1] + 1]
        need = 0.6 * px * (max(len(t) for t in X) + 1)
        step = max(1, math.ceil(need / cw)) if cw > 0 else len(X)
        mx.set_xticks([i + 1 for i in range(0, len(X), step)], [_mp._tex(self, t) for t in X[::step]])
        step = max(1, math.ceil(px / ch)) if ch > 0 else len(Y)
        mx.set_yticks([-i - 1 for i in range(0, len(Y), step)], [_mp._tex(self, t) for t in Y[::step]])
        mx.tick_params(labelsize=size, labelcolor=ink, length=0)

    def draw_bar(self, mx, mfig, cmap, clim, gone, missing, size, ink):
        cb = _mp.Colorbar(None)
        if _text(self.props["ColorScaling"]) == "log":
            # (the scale is of logarithms: each tick is labeled with the data's value there, Sagebrush's choice)
            at = _mp._tick_values(*clim)
            D = self.displayed()
            some = D[~np.isnan(D)]
            back = (lambda t: -math.exp(-t)) if some.size and bool((some < 0).all()) else math.exp
            cb.set_prop("Ticks", _mp._colvec(at))
            cb.set_prop("TickLabels", _m.Cell([_m.Char("%.3g" % back(t)) if abs(t) < 709 else _m.Char("") for t in at], (len(at), 1)))
        else:
            cb.set_prop("Ticks", _mp._colvec(_mp._tick_values(*clim)))
            cb.set_prop("TickLabels", _m.Cell([_m.Char("%.5g" % t) for t in _mp._vec(cb.props["Ticks"])], (len(_mp._vec(cb.props["Ticks"])), 1)))
        _mp._draw_colorbar(cb, cmap, clim, mx, mfig)
        t = _text(self.props["MissingDataLabel"])
        if gone and t:
            mx.text(1.03, -0.07, "\u25a0", fontsize=size * 1.4, color=_mp._hex(tuple(missing)), ha="left", va="center", transform=mx.transAxes)
            mx.text(1.07, -0.07, _mp._tex(self, t), fontsize=size, color=ink, ha="left", va="center", transform=mx.transAxes)


# ---- the other graphics functions, where the current axes, or the one given, is a heatmap

# (plots that start over with hold off: they take the chart's place)
_REPLACE = set("plot plot3 semilogx semilogy loglog scatter scatter3 bar barh histogram stairs stem stem3 area errorbar fill pie imagesc "
               "image imshow contour contourf surf mesh slice contourslice pcolor spy fplot quiver".split())
# (and these when they have no output)
_REPLACE_BARE = {"hist", "sphere", "cylinder", "isosurface", "isocaps", "peaks"}
_REFUSE = set("hold cla line patch text xline yline light camlight lighting material shading clabel colorbar legend grid box axis xlim ylim "
              "zlim xticks yticks zticks xticklabels yticklabels zticklabels view daspect pbaspect zlabel subtitle zoom linkaxes caxis clim "
              "colororder".split())
_INSTEAD = {"colorbar": "ColorbarVisible", "grid": "GridVisible", "caxis": "ColorLimits", "clim": "ColorLimits", "colormap": "Colormap",
            "xlim": "XLimits", "ylim": "YLimits", "xticklabels": "XDisplayLabels", "yticklabels": "YDisplayLabels"}


def _guard(name, nargout, args):
    replace = name in _REPLACE or name in _REPLACE_BARE and nargout == 0
    if not (replace or name in _REFUSE or name in ("colormap", "title")):
        return
    given = [a for a in args if isinstance(a, HeatmapChart)] + [o for a in args if type(a) is _m.HandleArr for o in a.a if isinstance(o, HeatmapChart)]
    if not given:
        if any(isinstance(a, (_mp.Axes, _m.HandleArr, _mp.TiledLayout, _mp.Legend, _mp.Colorbar)) for a in args):
            return
        f = args[0] if args and isinstance(args[0], _mp.Figure) else _mp._current_figure()
        ax = _mp._current_axes(f) if f is not None else None
        if not isinstance(ax, HeatmapChart):
            return
    if name == "title":
        rest = [a for a in args if not isinstance(a, HeatmapChart)]
        if len(rest) >= 2 and len(rest) % 2 == 0:
            raise _err("A heatmap chart's subtitle is not supported in Sagebrush.")
        return
    if name == "colormap" and all(isinstance(a, _mp.GObj) for a in args):
        return
    if replace and not given:
        new = _mp.Axes(ax.parent, ax.grid)
        for k in ("tile", "manual_pos"):
            if k in ax.__dict__:
                setattr(new, k, getattr(ax, k))
        ax.delete()
        f.current_axes = new
        return
    if name in _INSTEAD:
        raise _err("%s of a heatmap chart is not supported in Sagebrush: set the chart's %s property." % (name, _INSTEAD[name]))
    raise _err("%s: a heatmap chart can't be combined with other graphics." % name if name != "hold" else "hold is not supported by a heatmap chart.")


_mp.CHART_GUARDS.append(_guard)


def _is_property(v):
    return _istext(v) and _text(v).lower() in _NAMES


_NAMES = {k.lower() for k in HeatmapChart.defaults(None)} | set(_TABLE_PROPS + _LATER_PROPS) | {"parent", "visible", "handlevisibility", "tag", "userdata"}


@bi("heatmap")
def heatmap_(nargout, *args):
    """heatmap(cdata), heatmap(xvalues, yvalues, cdata) and heatmap(parent, ...), with properties: a chart of colored cells"""
    args = list(args)
    parent = None
    if args and isinstance(args[0], _mp.GObj):
        parent = args.pop(0)
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if isinstance(args[0], _m.ValueObj) and _m.class_(args[0]) in ("table", "timetable"):
        _color_data(args[0])
    if len(args) == 1 or _is_property(args[1]):
        C, rest, x, y = args[0], args[1:], None, None
    elif len(args) < 3:
        raise _err("heatmap: give the color data alone, or the x values, the y values and the color data.")
    else:
        (x, y, C), rest = args[:3], args[3:]
    if len(rest) % 2 or not all(_istext(n) for n in rest[::2]):
        raise _err("heatmap: properties are given as pairs of a name and a value.")
    pairs = []
    for n, v in zip(rest[::2], rest[1::2]):
        if _text(n).lower() == "parent":
            parent = v
        else:
            pairs.append((_text(n), v))
    if parent is not None:
        if not isinstance(parent, (_mp.Figure, _mp.TiledLayout)):
            raise _err("heatmap: the parent must be a figure or a tiled layout.")
        parent.check_valid()
    M = _color_data(C)
    sides = []
    for v, n, what in ((x, M.shape[1], "x values, one for each column"), (y, M.shape[0], "y values, one for each row")):
        labels, strings = _label_values(v, "heatmap: the axis values") if v is not None else (["%d" % (i + 1) for i in range(n)], False)
        if len(labels) != n:
            raise _err("heatmap: there must be %d %s of the color data." % (n, what))
        sides.append(_Side(labels, strings))
    fig = parent.figure() if parent is not None else _mp.gcf()
    # (the chart takes the place of the current axes, as a plot does; in a layout given, of its first tile's, as axes(t))
    if isinstance(parent, _mp.TiledLayout):
        old = [a for a in parent.children if isinstance(a, _mp.Axes) and 1 in getattr(a, "grid", (0, 0, ()))[2]]
        place = parent, _mp._tile_grid(parent, 1, 1, 1), (1, 1, 1), None
    else:
        old = _mp._current_axes(fig)
        if old is not None and old.holding():
            raise _err("heatmap: the current axes has hold on, and a heatmap chart can't be combined with other graphics.")
        place = (old.parent, old.grid, getattr(old, "tile", None), getattr(old, "manual_pos", None)) if old is not None else (fig, None, None, None)
        old = [old] if old is not None else []
    h = HeatmapChart(place[0], C, *sides)
    h.grid, h.manual_pos = place[1], place[3]
    if place[2] is not None:
        h.tile = place[2]
    # (each property is checked before the axes there goes)
    for n, v in pairs:
        h.mset(n, v)
    h.check_texts()
    for a in old:
        a.delete()
    h.parent.children.append(h)
    if parent is not None:
        _mp._select(fig)
    fig.current_axes = h
    h.touch()
    _mp._callback(h, "CreateFcn")
    return h if nargout else _m.NOVAL
