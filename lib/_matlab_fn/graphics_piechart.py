"""piechart and donutchart (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The rules are those of the functions' pages and of their "PieChart Properties" and "DonutChart Properties" pages.  What
those say in pictures only was read off the pictures: a percentage has 3 significant digits, "Others" is the last slice,
equal values keep the data's order, and the colors go to the slices in the order shown.  Where neither says anything the
chart refuses, or the choice is named here as Sagebrush's.

A chart is an axes to the rest of lib/_matlab_plot.py (gca, title, colororder, subplot, nexttile and the drawing need no
other case), whose limits, ticks and children are its own: a program sees only the chart's properties, and _around keeps
the functions that change or read an axes' parts away from it.  Its slices and labels are made when they are drawn."""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
import _matlab_tex as _mtex
from _matlab import _err, _isnumlike, _istext, Char
from _matlab_fn import bi

_INK = (33 / 255,) * 3  # (the text and outlines in the pages' pictures; no page gives the default)
_STYLES = ("namepercent", "namedata", "name", "data", "percent", "none")
_COMPUTED = ("Proportions", "CategoryCounts", "WedgeDisplayData", "WedgeDisplayNames")
_NOT_YET = ("SourceTable", "DataVariable", "NamesVariable", "OuterPosition", "PositionConstraint", "Layout")
_REACH = 1.3  # (the limits, for a radius of 1: room for the labels; Sagebrush's choice, as the next three are)
_BESIDE = 1.0  # (more room at the right for a legend)
_GAP = 1.06  # (where the labels start)
_OUT = 0.07  # (how far an offset slice moves)


def _pos_scalar(v, k, ok, what):
    if _istext(v) or not _isnumlike(v) or _m._numel(v) != 1 or _m._arr(v).dtype.kind == "c" or not ok(_p._f(v)):
        raise _err("%s must be %s." % (k, what))
    return float(_p._f(v))


def _word(v, k, words):
    t = _m._text(v).lower() if _istext(v) else ""
    if t not in words:
        raise _err("%s must be %s." % (k, ", ".join('"%s"' % w for w in words[:-1]) + ' or "%s"' % words[-1]))
    return t


def _onoff(v, k):
    if not _istext(v) and _isnumlike(v) and _m._numel(v) == 1:
        return "on" if _p._f(v) else "off"
    return _word(v, k, ("on", "off"))


def _is_vector(v):
    d = _m._dims(v)
    return len(d) == 2 and 1 in d and 0 not in d


def _strings(v, k):
    """v's elements as Python strings, and whether it is a column: a string or cell array, a char vector (one text), or
    what string() converts"""
    if type(v) is Char:
        return [_m._text(v)], False
    if type(v) is _m.Cell and not all(_istext(e) for e in v.a):
        raise _err("%s: every element of the cell array must be text." % k)
    s = _m._B["string"].call(1, [v])
    a = [s.s] if type(s) is _m.Str else list(s.a)
    if any(t is None for t in a):
        raise _err("%s with missing values are not supported in Sagebrush." % k)
    if a and not _is_vector(s):
        raise _err("%s must be a vector." % k)
    return a, len(a) > 1 and _m._dims(s)[1] == 1


def _row(a, column):
    """numbers as a row, or a column"""
    return _m._box(np.array([float(x) for x in a]).reshape((1, len(a)) if column else (len(a), 1)))


def _strs(a, column):
    return _m._strarr(list(a), (len(a), 1) if column else (1, len(a)))


def _color(v, k, words=("none",)):
    """a color as an RGB triplet, or one of words"""
    if _istext(v) and _m._text(v).strip().lower() in words:
        return Char(_m._text(v).strip().lower())
    c = _p._color(v)
    if c == "none" or not all(0 <= x <= 1 for x in c):
        raise _err("%s must be an RGB triplet of values from 0 to 1, a hexadecimal color code or a color name." % k)
    return _p._rgb_value(c)


def _percent(p):
    return "%.3g%%" % (100 * p)


class _Props(dict):
    """a chart's properties as the rest of the graphics reads them: the names are the chart's own; an axes' other ones,
    which the drawing asks for (scales, directions, limits), are there without being listed"""

    def __init__(self, chart, axes):
        dict.__init__(self, axes)
        self.chart = chart

    def __iter__(self):
        return iter(self.chart.names())

    def keys(self):
        return self.chart.names()

    def items(self):
        return [(k, self[k]) for k in self]

    def values(self):
        return [self[k] for k in self]

    def __len__(self):
        return len(self.chart.names())

    def __contains__(self, k):
        return k in self.chart.names()

    def __getitem__(self, k):
        if k == "XLim":
            return np.array([[-_REACH], [_REACH + self.chart.beside()]])
        # (Visible is the axes' lines and ticks to the drawing: never shown)
        return self.chart.value(k) if k in self and k != "Visible" else dict.__getitem__(self, k)

    def get(self, k, default=None):
        try:
            return self[k]
        except KeyError:
            return default


class _Parts(list):
    """a chart's slices and labels: its own, and nothing else can be put among them"""

    def append(self, c):
        raise _err("This chart cannot be combined with other graphics.")


class PieChart(_p.Axes):
    font_named = False
    _mclass = "matlab.graphics.chart.PieChart"
    TYPE = "piechart"
    FUNCTION = "piechart"
    ready = False

    def __init__(self):
        self.own = {}
        _p.Axes.__init__(self, None)
        self.legend_box = None
        self.ready = True

    # ---------------------------------------------------------------- properties

    def names(self):
        """the properties, those a display shows first in front"""
        out = ["Data", "Names", "Proportions", "Labels", "Title", "StartAngle", "Direction", "ExplodedWedges", "DisplayOrder",
               "NumDisplayWedges", "ShowOthers", "LabelStyle", "LabelsMode", "LabelStyleMode", "NamesMode", "DataMode",
               "CategoryCounts", "WedgeDisplayData", "WedgeDisplayNames", "LegendVisible", "LegendTitle", "Interpreter",
               "ColorOrder", "FaceColor", "FaceAlpha", "EdgeColor", "LineWidth", "FontName", "FontSize", "FontSizeMode",
               "FontColor", "Position", "InnerPosition", "Units", "ToolbarVisible", "Visible"]
        return out

    def reset_props(self):
        self.own = {
            "Data": None, "DataMode": "manual", "Names": None, "NamesMode": "auto", "Labels": None, "LabelsMode": "auto",
            "LabelStyle": None, "LabelStyleMode": "auto", "StartAngle": 0.0, "Direction": "clockwise", "ExplodedWedges": np.zeros((0, 0)),
            "DisplayOrder": "data", "NumDisplayWedges": math.inf, "ShowOthers": "on", "LegendVisible": "off", "LegendTitle": Char(""),
            "Interpreter": "tex", "ColorOrder": np.array(_p.COLOR_ORDER).T.copy(), "FaceColor": Char("flat"), "FaceAlpha": 0.6,
            "EdgeColor": _p._rgb_value(_INK), "LineWidth": 0.5, "FontName": "Helvetica", "FontSize": 10.0, "FontSizeMode": "auto",
            "FontColor": _p._rgb_value(_INK), "Units": "normalized", "ToolbarVisible": "on", "Visible": "on",
        }
        axes = _p.Axes.defaults(self)
        lim = np.array([[-_REACH], [_REACH]])
        axes.update({"HandleVisibility": Char("on"), "Tag": Char(""), "CreateFcn": Char(""), "DeleteFcn": Char(""), "XLim": lim, "YLim": lim.copy(),
                     "XLimMode": Char("manual"), "YLimMode": Char("manual"), "DataAspectRatioMode": Char("manual"), "Visible": Char("off")})
        self.props = _Props(self, axes)
        self.rulers = {"X": {}, "Y": {}, "Z": {}}
        self.made = None

    def value(self, k):
        """a property's value as MATLAB's"""
        if k == "Data":
            return _m.cp(self.own[k])
        if k == "Names":
            return _strs(self.given_names(), self.names_column())
        if k in ("Proportions", "CategoryCounts", "WedgeDisplayData", "WedgeDisplayNames"):
            return self.computed(k)
        if k == "Labels":
            if self.own["LabelsMode"] == "manual":
                return _m.cp(self.own[k])
            if not self.plain():
                raise _err("Labels can't be read in Sagebrush while DisplayOrder or NumDisplayWedges changes the slices: its documentation doesn't "
                           "say in which order they are. WedgeDisplayNames and WedgeDisplayData list the slices shown.")
            return _strs(self.label_texts(), self.names_column())
        if k == "LabelStyle":
            return Char(self.style())
        if k == "Title":
            return _m.cp(self.title.props["String"])
        if k in ("Position", "InnerPosition"):
            return _p._colvec(self.position())
        v = self.own[k]
        return Char(v) if type(v) is str else _m.cp(v)

    def known(self, name):
        low = name.lower()
        for k in self.names():
            if k.lower() == low:
                return k
        for k in _NOT_YET:
            if k.lower() == low:
                raise _err("The %s property of %s is not supported in Sagebrush." % (k, self.FUNCTION))
        raise _err("Unrecognized property '%s' for class '%s'." % (name, self._mclass), "MATLAB:class:InvalidProperty")

    def mget(self, name):
        self.check_valid()
        low = name.lower()
        if low == "type":
            return Char(self.TYPE)
        if low == "parent":
            return self.parent
        if low == "children":
            return np.zeros((0, 0))
        return self.value(self.known(name))

    def mset(self, name, value):
        self.assign([(name, value)])

    def assign(self, pairs):
        """the properties set in order and then checked together: a refused one leaves the chart as it was"""
        self.check_valid()
        keep = dict(self.own), dict(self.title.props), getattr(self, "manual_pos", None)
        try:
            for name, v in pairs:
                self.put(name, v)
            self.check()
        except BaseException:
            self.own = keep[0]
            self.title.props.clear()
            self.title.props.update(keep[1])
            self.manual_pos = keep[2]
            raise
        self.made = None
        self.touch()

    def put(self, name, v):
        if name.lower() == "parent":
            raise _err("Moving a %s to another parent is not supported in Sagebrush: give the parent as its first argument." % self.FUNCTION)
        if name.lower() in ("type", "children"):
            raise _err("The '%s' property is read-only." % name, "MATLAB:class:SetProhibited")
        k = self.known(name)
        own = self.own
        if k in _COMPUTED:
            raise _err("Unable to set the '%s' property of class '%s' because it is read-only." % (k, self._mclass.split(".")[-1]),
                       "MATLAB:class:SetProhibited")
        if k == "Data":
            own["Data"], own["DataMode"] = _m.cp(v), "manual"
        elif k == "Names":
            if self.counted() is not None:
                raise _err("Names can't be changed: they are the categories of the data. Set Labels to change the text at the slices.")
            if own["DataMode"] == "auto" and own.get("table_names"):
                raise _err("Names can't be changed: they are a variable of the table. Set Labels to change the text at the slices.")
            own["Names"], own["NamesMode"] = _strings(v, "Names"), "manual"
        elif k == "Labels":
            own["Labels"], own["LabelsMode"] = _strs(*_strings(v, "Labels")), "manual"
        elif k == "LabelStyle":
            own["LabelStyle"], own["LabelStyleMode"] = _word(v, k, _STYLES), "manual"
        elif k in ("LabelsMode", "LabelStyleMode", "NamesMode", "DataMode", "FontSizeMode"):
            t = _word(v, k, ("auto", "manual"))
            if t == own[k]:
                return
            if k == "LabelsMode" and t == "manual":
                own["Labels"] = self.value("Labels")
            elif k == "LabelStyleMode":
                own["LabelStyle"] = self.style()
            elif k == "FontSizeMode" and t == "auto":
                own["FontSize"] = 10.0
            elif k in ("NamesMode", "DataMode"):
                raise _err("Setting %s is not supported in Sagebrush: set %s." % (k, k[:-4]))
            own[k] = t
        elif k == "Direction":
            own[k] = _word(v, k, ("clockwise", "counterclockwise"))
        elif k == "DisplayOrder":
            own[k] = _word(v, k, ("data", "ascend", "descend"))
        elif k == "Interpreter":
            own[k] = _word(v, k, ("tex", "latex", "none"))
            if own[k] == "latex":
                raise _err("The 'latex' interpreter is not supported in Sagebrush: use 'tex' (MATLAB's TeX markup) or 'none'.")
            self.title.props["Interpreter"] = Char(own[k])
        elif k in ("ShowOthers", "LegendVisible", "ToolbarVisible"):
            own[k] = _onoff(v, k)
        elif k == "Visible":
            if _onoff(v, k) == "off":
                raise _err("Hiding a %s is not supported in Sagebrush: delete it, or hide its figure." % self.FUNCTION)
        elif k == "StartAngle":
            own[k] = _pos_scalar(v, k, math.isfinite, "a number of degrees")
        elif k == "NumDisplayWedges":
            own[k] = _pos_scalar(v, k, lambda x: x >= 1 and x == math.floor(x), "a positive whole number or Inf")
        elif k in ("FaceAlpha", "InnerRadius"):
            own[k] = _pos_scalar(v, k, lambda x: 0 <= x <= 1, "a number from 0 to 1")
        elif k in ("LineWidth", "FontSize", "CenterLabelFontSize"):
            own[k] = _pos_scalar(v, k, lambda x: 0 < x < math.inf, "a positive number of points")
            if k != "LineWidth":
                own[k + "Mode"] = "manual"
        elif k == "FontName":
            t = _m._text(v) if _istext(v) else ""
            if not t or len(t) > 64 or not all(ch.isalnum() or ch in " -_" for ch in t):
                raise _err("FontName must be the name of a font.")
            own[k], self.font_named = t, True
        elif k in ("FaceColor", "EdgeColor"):
            own[k] = _color(v, k, ("flat", "none"))
        elif k == "FontColor":
            own[k] = _color(v, k, ())
        elif k == "ColorOrder":
            rows = _m._mat(v).tolist() if not _istext(v) and _isnumlike(v) and len(_m._dims(v)) == 2 and _m._numel(v) else []
            if not rows or any(len(r) != 3 or not all(0 <= c <= 1 for c in r) for r in rows):
                raise _err("ColorOrder must be a matrix of 3 columns with values from 0 to 1.")
            own[k] = np.array(rows, dtype=float).T.copy()
        elif k in ("Title", "LegendTitle", "CenterLabel"):
            if not _istext(v) and type(v) not in (_m.Cell, _m.StrArr):
                v = _strs(*_strings(v, k))
            if k == "Title":
                self.title.set_prop("String", _m.cp(v))
            else:
                own[k] = _m.cp(v)
        elif k == "ExplodedWedges":
            own[k] = _m.cp(v)
        elif k == "Units":
            own[k] = _m._text(_p._units_word(v)).lower()
        elif k in ("Position", "InnerPosition"):
            if not isinstance(self.parent, _p.TiledLayout):
                _p.Axes.set_prop(self, k, v)
        else:
            raise _err("Setting %s is not supported in Sagebrush." % k)

    # ---------------------------------------------------------------- the data

    def counted(self):
        """(names, counts, undefined) of categorical data: how often each category occurs; None for numbers"""
        v = self.own["Data"]
        if v is None:
            return None
        cls = _m.class_(v)
        if cls == "logical":
            a = _m._arr(v).reshape(-1).tolist()
            return ["false", "true"], [len(a) - sum(a), sum(a)], 0
        if cls == "categorical":
            names = _strings(_m._B["categories"].call(1, [v]), "The categories")[0] if _m._numel(_m._B["categories"].call(1, [v])) else []
            s = _m._B["string"].call(1, [v])
            a = [s.s] if type(s) is _m.Str else list(s.a)
            at = {n: i for i, n in enumerate(names)}
            n = [0] * len(names)
            for t in a:
                if t in at:
                    n[at[t]] += 1
            return names, n, len(a) - sum(n)
        return None

    def numbers(self):
        """the size of each slice's value, in the data's order"""
        c = self.counted()
        return [float(x) for x in c[1]] if c is not None else _p._vec(self.own["Data"])

    def column(self):
        return _m._numel(self.own["Data"]) > 1 and _m._dims(self.own["Data"])[1] == 1

    def given_names(self):
        c = self.counted()
        if c is not None:
            return c[0]
        if self.own["Names"] is not None:
            return self.own["Names"][0]
        return ["data%d" % (i + 1) for i in range(len(self.numbers()))]

    def names_column(self):
        return self.own["Names"] is not None and self.counted() is None and self.own["Names"][1]

    def undefined(self):
        c = self.counted()
        return c[2] if c is not None and self.own["ShowOthers"] == "on" else 0

    def shares(self, values):
        """each value's part of the whole: divided by the sum, or as they are where they sum to less than 1"""
        total = float(sum(self.numbers())) + self.undefined()
        return [v / total for v in values] if total >= 1 else list(values)

    def slices(self):
        """[(value, name, index in the data)] as shown, clockwise or not from StartAngle; "Others" has index None"""
        v, names = self.numbers(), self.given_names()
        at = list(range(len(v)))
        if self.own["DisplayOrder"] != "data":
            # (equal values in the data's order, as the pages' picture of a descending chart has them)
            at.sort(key=lambda i: v[i] if self.own["DisplayOrder"] == "ascend" else -v[i])
        n = self.own["NumDisplayWedges"]
        rest = [] if n >= len(at) else at[int(n):]
        out = [(v[i], names[i], i) for i in at[:len(at) - len(rest)]]
        if rest or self.undefined():
            out.append((float(sum(v[i] for i in rest)) + self.undefined(), "Others", None))
        return out

    def plain(self):
        """whether the slices shown are the data's, in its order"""
        return [s[2] for s in self.slices()] == list(range(len(self.numbers())))

    def computed(self, k):
        if k == "Proportions":
            return _row(self.shares(self.numbers()), self.column() and self.counted() is None)
        if k == "CategoryCounts":
            c = self.counted()
            return _row(c[1], False) if c is not None else np.zeros((0, 0))
        s = self.slices()
        return _row([x[0] for x in s], False) if k == "WedgeDisplayData" else _strs([x[1] for x in s], False)

    def style(self):
        if self.own["LabelStyleMode"] == "manual":
            return self.own["LabelStyle"]
        named = self.own["Names"] is not None or self.counted() is not None
        return "namepercent" if named else "percent"

    def label_texts(self):
        s, style = self.slices(), self.style()
        if style == "none":
            return [""] * len(s)
        names = [x[1] for x in s]
        if style == "name":
            return names
        if style in ("data", "namedata"):
            if any(x[0] != math.floor(x[0]) for x in s):
                raise _err('LabelStyle "%s" is supported in Sagebrush only for whole numbers: how MATLAB writes others is not documented. '
                           "Set Labels instead." % style)
            more = ["%d" % x[0] for x in s]
        else:
            more = [_percent(p) for p in self.shares([x[0] for x in s])]
        return ["%s (%s)" % t for t in zip(names, more)] if style.startswith("name") else more

    def exploded(self):
        """the indices of the slices moved out, in the data's order"""
        v = self.own["ExplodedWedges"]
        n = len(self.numbers())
        if type(v) in (Char, _m.Str, _m.StrArr, _m.Cell):
            c = self.counted()
            if c is None:
                raise _err("ExplodedWedges can be names only for categorical data: give the numbers of the slices.")
            out = set()
            for t in _strings(v, "ExplodedWedges")[0]:
                if t not in c[0]:
                    raise _err('ExplodedWedges: "%s" is not a category of the data.' % t)
                out.add(c[0].index(t))
            return out
        if not _isnumlike(v) or _m._numel(v) and not _is_vector(v):
            raise _err("ExplodedWedges must be a vector of slice numbers or logical values, or names of categories.")
        if _m._numel(v) == 0:
            return set()
        a = _p._vec(v)
        if _m.class_(v) == "logical":
            if len(a) != n:
                raise _err("ExplodedWedges: logical values must be one for each of the %d slices." % n)
            return {i for i, x in enumerate(a) if x}
        if not all(x == math.floor(x) and 1 <= x <= n for x in a):
            raise _err("ExplodedWedges must be whole numbers from 1 to %d, the number of slices." % n)
        return {int(x) - 1 for x in a}

    def check(self):
        """the chart's properties together: everything that would stop the drawing stops here, at the call"""
        own, f = self.own, self.FUNCTION
        v = own["Data"]
        cls = _m.class_(v)
        c = self.counted()
        if c is None and (type(v) is Char or not _isnumlike(v)):
            if cls == "duration":
                raise _err("%s of a duration array is not supported in Sagebrush: give the numbers, such as minutes(d)." % f)
            raise _err("%s: the data must be a numeric, logical or categorical vector, not %s." % (f, cls))
        if _m._numel(v) == 0:
            raise _err("%s of empty data is not supported in Sagebrush." % f)
        if not _is_vector(v):
            raise _err("%s: the data must be a vector." % f)
        if c is None:
            if type(v) is _m.Sparse or _m._arr(v).dtype.kind == "c":
                raise _err("%s: the data must be real and not sparse." % f)
            if not all(math.isfinite(x) and x >= 0 for x in self.numbers()):
                raise _err("%s of negative, infinite or NaN values is not supported in Sagebrush: its documentation gives them no slice." % f)
        elif cls == "logical" and 0 in c[1]:
            raise _err("%s of logical values that are all the same is not supported in Sagebrush." % f)
        n = self.numbers()
        if not math.isfinite(sum(n)):
            raise _err("%s: the sum of the data is too large for a double." % f)
        if sum(n) + self.undefined() == 0:
            raise _err("%s of values that are all zero is not supported in Sagebrush: there is no slice to show." % f)
        if own["Names"] is not None and c is None and len(own["Names"][0]) != len(n):
            raise _err("%s: there must be as many names as values (%d, not %d)." % (f, len(n), len(own["Names"][0])))
        cut = own["NumDisplayWedges"] < len(n)
        if cut and own["ShowOthers"] == "off":
            raise _err("NumDisplayWedges with ShowOthers off is not supported in Sagebrush: the documentation doesn't say what the slices shown "
                       "are then a part of.")
        if cut and own["DisplayOrder"] == "ascend":
            raise _err('NumDisplayWedges with DisplayOrder "ascend" is not supported in Sagebrush: the documentation doesn\'t say which slices '
                       "are then shown.")
        if self.exploded() and not self.plain() and [s[2] for s in self.slices()][:len(n)] != list(range(len(n))):
            raise _err("ExplodedWedges with another DisplayOrder or NumDisplayWedges is not supported in Sagebrush: the documentation doesn't "
                       "say which slices the numbers are.")
        if own["LabelsMode"] == "manual":
            if not self.plain():
                raise _err("Labels with another DisplayOrder or an \"Others\" slice is not supported in Sagebrush: the documentation doesn't say in "
                           "which order they are.")
            if _m._numel(own["Labels"]) != len(n):
                raise _err("Labels: there must be one for each of the %d slices, not %d." % (len(n), _m._numel(own["Labels"])))
        for t in self.texts() + ([s[1] for s in self.slices()] if own["LegendVisible"] == "on" else []):
            self.markup(t)
        for k in ("Title", "LegendTitle", "CenterLabel"):
            if k in self.names():
                self.markup(_p._text_value(self.title.props["String"] if k == "Title" else own[k]))

    # ---------------------------------------------------------------- the drawing

    def texts(self):
        if self.own["LabelsMode"] == "manual":
            return _strings(self.own["Labels"], "Labels")[0]
        return self.label_texts()

    def markup(self, t, font=False):
        """t as the TeX markup it is drawn from, checked; \\newline starts a line, as in the pages' picture of one"""
        if self.own["Interpreter"] == "none":
            t = _mtex.literal(t)
        else:
            t = t.replace("\\newline", "\n")
        if font and self.font_named:
            t = "\\fontname{%s}%s" % ("monospace" if self.own["FontName"].lower() == "fixedwidth" else self.own["FontName"], t)
        _mtex.check(t)
        return t

    def beside(self):
        return _BESIDE if self.own["LegendVisible"] == "on" else 0.0

    def radii(self):
        """(inner, outer) of the slices"""
        return 0.0, 1.0

    @property
    def children(self):
        """the slices' outlines and texts, made again after a change"""
        if not self.ready or self.own["Data"] is None:
            return []
        at = self.position(), _p._fig_size(self.figure()) if self.figure() is not None else None
        if self.made is None or self.made[0] != at:
            self.made = at, _Parts(self.build())
        return self.made[1]

    @children.setter
    def children(self, value):
        pass

    def part(self, cls, **props):
        o = cls(None, **props)
        o.props["HandleVisibility"] = Char("off")
        o.parent = self
        return o

    def build(self):
        own = self.own
        slices, texts, out = self.slices(), self.texts(), []
        colors = _m._mat(own["ColorOrder"]).tolist()
        inner, outer = self.radii()
        turn = 1.0 if own["Direction"] == "clockwise" else -1.0
        out_of = self.exploded()
        words = lambda k: _m._text(own[k]) if _istext(own[k]) else ""
        point = lambda r, a: (r * math.sin(a), r * math.cos(a))  # (clockwise from 12 o'clock)
        a = math.radians(math.fmod(own["StartAngle"], 360.0))
        shown = []
        lines, labels = [], []
        for i, ((_, name, at), share, text) in enumerate(zip(slices, self.shares([s[0] for s in slices]), texts)):
            b = a + turn * 2 * math.pi * share
            steps = max(2, int(math.ceil(180 * share)))
            arc = [a + (b - a) * j / steps for j in range(steps + 1)]
            mid = (a + b) / 2
            dx, dy = point(_OUT, mid) if at in out_of else (0.0, 0.0)
            ring = [point(outer, t) for t in arc] + ([point(inner, t) for t in reversed(arc)] if inner else [(0.0, 0.0)])
            xs, ys = [x + dx for x, _ in ring], [y + dy for _, y in ring]
            color = _p._rgb_value(colors[i % len(colors)])
            if share > 0:
                if words("FaceColor") != "none":
                    out.append(self.part(_p.Patch, XData=_p._colvec(xs), YData=_p._colvec(ys), FaceColor=color if words("FaceColor") == "flat" else own["FaceColor"],
                                         EdgeColor=Char("none"), FaceAlpha=own["FaceAlpha"]))
                    shown.append((out[-1], name))
                if words("EdgeColor") != "none":
                    lines.append(self.part(_p.Line, XData=_p._colvec(xs + xs[:1]), YData=_p._colvec(ys + ys[:1]), LineWidth=own["LineWidth"],
                                           Color=color if words("EdgeColor") == "flat" else own["EdgeColor"]))
                    if words("FaceColor") == "none":
                        shown.append((lines[-1], name))
            if text:
                x, y = point(_GAP * outer, mid)
                side = lambda t, words: words[0] if t > 0.2 else words[2] if t < -0.2 else words[1]
                labels.append(self.text(text, x + dx, y + dy, own["FontSize"], side(x, ("left", "center", "right")),
                                        side(y, ("bottom", "middle", "top")) if abs(x) <= 0.8 else "middle"))
            a = b
        self.legend = self.legend_of(shown)
        return out + lines + labels + self.middle()

    def text(self, t, x, y, size, ha, va):
        return self.part(_p.Text, String=Char(self.markup(t, True)), Position=np.array([[x], [y], [0.0]]), FontSize=size, Color=self.own["FontColor"],
                         HorizontalAlignment=Char(ha), VerticalAlignment=Char(va))

    def middle(self):
        return []

    def legend_of(self, shown):
        """the legend, of the names of the slices shown; None when it is off"""
        if self.own["LegendVisible"] == "off" or not shown:
            return None
        lg = _p.Legend(None)
        lg.parent = self
        for c, name in shown:
            c.props["DisplayName"] = Char(self.markup(name))
        lg.props["AutoUpdate"] = Char("off")
        lg.items = [c for c, _ in shown]
        t = _p._text_value(self.own["LegendTitle"])
        if t:
            lg.props["Title"] = _p.Text(None, String=Char(self.markup(t)), FontWeight=Char("bold"))
            lg.props["Title"].parent = lg
        return lg

    # ---------------------------------------------------------------- its place

    def newplot(self):
        raise _InTheWay(self)

    def take_place(self, old, parent):
        """in the parent where the axes old is, which goes, or alone in it"""
        _put_in_place(self, old, parent)
        order = getattr(self.figure(), "color_order", None)
        if order is not None and not self.colored:
            # (colororder(C) before the chart: the figure's)
            self.own["ColorOrder"] = _m.cp(order)
        self.made = None
        self.touch()


class DonutChart(PieChart):
    _mclass = "matlab.graphics.chart.DonutChart"
    TYPE = "donutchart"
    FUNCTION = "donutchart"

    def names(self):
        out = PieChart.names(self)
        return out[:5] + ["CenterLabel", "InnerRadius"] + out[5:] + ["CenterLabelFontSize", "CenterLabelFontSizeMode"]

    def reset_props(self):
        PieChart.reset_props(self)
        self.own.update({"InnerRadius": 0.6, "CenterLabel": _m.Str(""), "CenterLabelFontSize": 10.0, "CenterLabelFontSizeMode": "auto"})

    def put(self, name, v):
        if name.lower() == "centerlabelfontsizemode":
            self.own["CenterLabelFontSize"] = self.value("CenterLabelFontSize")
            self.own["CenterLabelFontSizeMode"] = _word(v, "CenterLabelFontSizeMode", ("auto", "manual"))
            return
        PieChart.put(self, name, v)

    def value(self, k):
        if k == "CenterLabelFontSize" and self.own["CenterLabelFontSizeMode"] == "auto":
            return self.fitted()
        return PieChart.value(self, k)

    def radii(self):
        return self.own["InnerRadius"], 1.0

    def fitted(self):
        """the size in points at which the center label fills most of the hole (Sagebrush's rule; the page says only that
        the inner radius decides)"""
        lines = _mtex.plain(self.markup(_p._text_value(self.own["CenterLabel"]))).split("\n")
        w, h = _p._fig_size(self.figure()) if self.figure() is not None else (560.0, 420.0)
        units, self.own["Units"] = self.own["Units"], "normalized"
        try:
            _, _, pw, ph = self.position()
        finally:
            self.own["Units"] = units
        # (its diameter in pixels: the limits fill the axes' place one way or the other)
        hole = self.own["InnerRadius"] * 2 * min(pw * w / (2 * _REACH + self.beside()), ph * h / (2 * _REACH))
        # (a line of n characters about 0.55 n wide and 1.2 high, for a size of 1)
        need = math.hypot(0.55 * max([len(t) for t in lines] + [1]), 1.2 * len(lines))
        return max(1.0, 0.95 * hole / need / _mtex.PT)

    def middle(self):
        t = _p._text_value(self.own["CenterLabel"])
        return [self.text(t, 0.0, 0.0, self.value("CenterLabelFontSize"), "center", "middle")] if t else []


# -------------------------------------------------------------------- the chart among other graphics

class _InTheWay(Exception):
    """a plotting function found a chart where it wants an axes"""

    def __init__(self, chart):
        Exception.__init__(self)
        self.chart = chart


# (what asks for or changes the parts of an axes that a chart doesn't have)
_AXES_ONLY = frozenset(("hold box axis grid xlim ylim zlim xticks yticks zticks xticklabels yticklabels zticklabels xlabel ylabel zlabel "
                        "subtitle legend colorbar caxis clim view daspect pbaspect text line patch fill xline yline clabel camlight "
                        "lighting material light shading zoom pan rotate3d linkaxes cla").split())


def _chart_for(args):
    """(the chart a graphics function called with args works on, whether an argument says so)"""
    for i, a in enumerate(args):
        if isinstance(a, PieChart) and (i == 0 or _istext(args[i - 1]) and _m._text(args[i - 1]).lower() == "parent"):
            return a, True
        if type(a) is _m.HandleArr and i == 0:
            return next(((c, True) for c in a.a if isinstance(c, PieChart)), (None, False))
        if isinstance(a, _p.GObj):
            return None, False
    f = _p._current_figure()
    ax = _p._current_axes(f) if f is not None else None
    return (ax, False) if isinstance(ax, PieChart) else (None, False)


def _around(f, name, nargout, args):
    """_matlab_plot.call's function f, with the charts in mind: a new plot takes a chart's place as it does that of an
    axes with hold off, and what a chart can't do is refused"""
    if name in _AXES_ONLY:
        c, _ = _chart_for(args)
        off = name == "hold" and args and _istext(args[-1]) and _m._text(args[-1]).lower() == "off"
        if c is not None and not off:
            raise _err("%s does not work with a %s: it is a chart of its own, without an axes to change or add to." % (name, c.FUNCTION))
    try:
        return f(nargout, args)
    except _InTheWay as e:
        chart = e.chart
    if _chart_for(args)[1]:
        raise _err("%s can't draw in a %s: it cannot be combined with other graphics." % (name, chart.FUNCTION))
    _put_in_place(_p.Axes(None), chart, chart.parent)
    return f(nargout, args)


_p.around = _around


def _put_in_place(new, old, parent):
    f = parent.figure()
    at = len(parent.children)
    if old is not None:
        at = parent.children.index(old)
        new.grid, new.manual_pos = old.grid, getattr(old, "manual_pos", None)
        if getattr(old, "tile", None):
            new.tile = old.tile
        old.delete()
    elif isinstance(parent, _p.TiledLayout):
        new.tile, new.grid = (1, 1, 1), _p._tile_grid(parent, 1, 1, 1)
    parent.children.insert(min(at, len(parent.children)), new)
    new.parent = parent
    f.current_axes = new
    new.touch()


def _where(parent, f):
    """(the axes to replace, the parent) for a new chart; nothing is changed but that a missing figure is opened"""
    if parent is None:
        fig = _p.gcf()
        old = _p._current_axes(fig)
        if old is not None and old.holding():
            raise _err("%s can't be added to an axes with hold on: it cannot be combined with other graphics." % f)
        return old, old.parent if old is not None else fig
    parent.check_valid()
    if any(isinstance(c, (_p.Axes, _p.TiledLayout)) for c in parent.children):
        raise _err("%s in a figure or layout that already has axes is not supported in Sagebrush: make its place current first, "
                   "with nexttile, subplot or clf." % f)
    return None, parent


def _table_variable(tbl, v, f):
    if not _istext(v):
        raise _err("%s: a table's variable is supported in Sagebrush only by its name." % f)
    return tbl.getprop(_m._text(v))


def _chart(cls, nargout, args):
    f = cls.FUNCTION
    args = list(args)
    parent = None
    if args and isinstance(args[0], _p.GObj):
        parent = args.pop(0)
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    c = cls()
    data = args.pop(0)
    pairs = []
    if _m.class_(data) in ("table", "timetable"):
        tbl = data
        if not args:
            raise _err("%s: name the table's variable that has the data." % f)
        data = _table_variable(tbl, args.pop(0), f)
        if len(args) % 2:
            c.own["Names"] = _strings(_table_variable(tbl, args.pop(0), f), "Names")
            c.own["table_names"] = True
        c.own["DataMode"] = "auto"
    c.own["Data"] = _m.cp(data)
    if len(args) % 2:
        names = args.pop(0)
        if c.counted() is not None:
            raise _err("%s: names can't be given with categorical or logical data: they are its categories." % f)
        pairs.append(("Names", names))
    for i in range(0, len(args), 2):
        if not _istext(args[i]):
            raise _err("%s: properties are given as pairs of a name and a value, after the data and the names." % f)
        name = _m._text(args[i])
        if name.lower() == "parent" and parent is None:
            parent = args[i + 1]
        else:
            pairs.append((name, args[i + 1]))
    if parent is not None and not isinstance(parent, (_p.Figure, _p.TiledLayout)):
        raise _err("%s: the parent must be a figure or a tiled chart layout." % f)
    later = [p for p in pairs if p[0].lower() in ("units", "position", "innerposition")]
    c.colored = any(k.lower() == "colororder" for k, _ in pairs)
    c.assign([p for p in pairs if p not in later])
    # (everything is checked before the axes there is replaced; a position in units needs the figure)
    old, parent = _where(parent, f)
    c.take_place(old, parent)
    try:
        c.assign(later)
    except _m.MatlabError:
        c.delete()
        raise
    return c if nargout else _m.NOVAL


@bi("piechart")
def piechart_(nargout, *args):
    """piechart(data), piechart(data, names), of categorical data or a table's variables too: a pie chart with a labeled slice for each value"""
    return _chart(PieChart, nargout, args)


@bi("donutchart")
def donutchart_(nargout, *args):
    """donutchart(data), donutchart(data, names), ...: piechart's chart as a ring, with room for a CenterLabel"""
    return _chart(DonutChart, nargout, args)
