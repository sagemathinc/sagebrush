"""yyaxis: axes with two y-axes (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The axes stay one object, whose class becomes TwoAxes.  It holds the active side's state (its objects, its Y...
properties, its label and its color and line style orders) where an axes always has them, so that every plotting
function works on the active side without knowing of the other, whose state waits in `sides`.

From MathWorks' pages of yyaxis, of charts with two y-axes and of the axes' properties: which properties a side has, the
sides' colors, hold for both sides, cla for one and cla reset for both, YAxis, YAxisLocation and Children."""

import copy
from contextlib import contextmanager

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err
from _matlab_fn import bi

_NAMES = ("left", "right")
# (Y... properties the axes have once; the grid is the left side's, yyaxis' page)
_SHARED = ("YAxis", "YAxisLocation", "YGrid", "YMinorGrid")
_OWN = ("ylabel", "color_index", "series_index", "index_set", "children", "palette", "own_styles")
# The line styles a side's lines go through: from output printed in MATLAB Answers 601309 and 421583; MathWorks' page
# doesn't say it.  They are the first six of seven; the seventh isn't known here, so a seventh line is refused.
_STYLES = ("-", "--", ":", "-.", "o-", "^-")


def _is_side(k):
    return k in ("ColorOrder", "LineStyleOrder") or k[:1] == "Y" and k[1:2].isupper() and k not in _SHARED


def _order(rows):
    return np.array([[float(c) for c in r] for r in rows]).T.copy()


class TwoAxes(_p.Axes):
    """axes with a left and a right y-axis"""

    # ---- the two sides

    def _state(self):
        return {"props": {k: v for k, v in self.props.items() if _is_side(k)}, "ruler": self.rulers["Y"], **{k: getattr(self, k) for k in _OWN}}

    def _load(self, st):
        for k in [k for k in self.props if _is_side(k)]:
            del self.props[k]
        self.props.update(st["props"])
        # (each y-axis has a tick format and a secondary label: ytickformat sets those of the ruler, its page says)
        self.rulers = {**self.rulers, "Y": st.get("ruler", {})}
        for k in _OWN:
            setattr(self, k, st[k])

    def activate(self, i):
        if i != self.side:
            self.sides[self.side] = self._state()
            self.side = i
            self._load(self.sides[i])

    @contextmanager
    def on(self, i):
        """the side i active for a while"""
        was = self.side
        self.activate(i)
        try:
            yield self
        finally:
            self.activate(was)

    def _on_side(self, i):
        """the side's objects"""
        cs = self.children if i == self.side else self.sides[i]["children"]
        return [c for c in cs if c.valid]

    def _fresh(self, palette):
        """the state of a side with nothing on it"""
        a = _p.Axes(None)
        a.parent = self.parent
        a.reset_props()
        props = {k: v for k, v in a.props.items() if _is_side(k)}
        props.update(ColorOrder=palette, YColor=None)
        own = _m._text(props["LineStyleOrder"]) != "-" if _m._istext(props["LineStyleOrder"]) else True
        if not own:
            props["LineStyleOrder"] = _m.Cell([_m.Char(t) for t in _STYLES], (len(_STYLES), 1))
        label = _p.Text(None)
        label.parent = self
        label.inherit()
        return {"props": props, "ruler": {}, "ylabel": label, "color_index": 0, "series_index": 0, "index_set": False, "children": [],
                "palette": palette, "own_styles": own}

    # ---- what the axes do for both sides

    def unseen(self):
        return self._on_side(1 - self.side) + [self.sides[1 - self.side]["ylabel"]] + list(self.y_rulers)

    def let_go(self, o):
        for cs in (self.children, self.sides[1 - self.side]["children"]):
            if o in cs:
                cs.remove(o)

    def own_texts(self):
        return _p.Axes.own_texts(self) + [self.sides[1 - self.side]["ylabel"]]

    def kids(self, axis):
        return self._on_side(self.side) if axis.lower() == "y" else self._on_side(0) + self._on_side(1)

    def is3d(self):
        if _p.Axes.is3d(self):
            raise _err("Axes with two y-axes (yyaxis) have a 2-D view only.")
        return False

    # ---- clearing

    def newplot(self):
        # (NextPlot 'replace' is for the active side, 'replaceall' for both: the axes' properties page)
        if _m._text(self.props["NextPlot"]).lower() != "replace":
            _p.Axes.newplot(self)
            return
        self.clear_children(True)
        self.ylabel.reset_props()
        st = self._fresh(self.palette)
        st["ylabel"] = self.ylabel
        self._load(st)
        if not self._bubbles_there():
            self.__dict__.pop("bubble", None)  # (what bubblelim and bubblesize set: Axes.reset)
        self.touch()

    def _bubbles_there(self):
        """whether the other side has bubble charts, which the axes' bubble sizes, limits and legend are for too"""
        return any(hasattr(c, "draw_bubbles") for c in self._on_side(1 - self.side))

    def clear_children(self, hidden=False, keep=None):
        lg, bl = self.legend, self.__dict__.get("bubble_legend")
        if self._on_side(1 - self.side):
            # (the other side's entries stay in the legend)
            self.legend = None
            if self._bubbles_there():
                self.bubble_legend = None
        _p.Axes.clear_children(self, hidden, keep)
        if lg is not None and lg.valid:
            self.legend = lg
        if bl is not None and bl.valid:
            self.bubble_legend = bl

    def reset(self, keep=None):
        """cla reset: both sides cleared, and the right y-axis gone"""
        self.activate(1)
        _p.Axes.clear_children(self, True, keep)
        _p._invalidate(self.ylabel)
        self.activate(0)
        for r in self.y_rulers:
            r.valid = False
        for k in ("sides", "side", "y_rulers", "palette", "own_styles"):
            del self.__dict__[k]
        self.__class__ = _p.Axes
        self.reset(keep)

    # ---- properties

    def get_prop(self, k):
        if k == "YAxis":
            return _p._harr(list(self.y_rulers))
        if k == "YAxisLocation":
            return _m.Char(_NAMES[self.side])
        if k == "YColor" and self.props[k] is None:
            return _p._rgb_value(self.color_rows()[0])
        if k == "LineStyleOrder" and not self.own_styles:
            raise _err("LineStyleOrder: MATLAB's line styles for axes with two y-axes are not documented, and Sagebrush has no "
                       "complete list of them: set LineStyleOrder to read it.")
        return _p.Axes.get_prop(self, k)

    def set_prop(self, k, value):
        if k in ("YAxis", "YAxisLocation"):
            raise _err("Unable to set the '%s' property of axes with two y-axes because it is read-only." % k, "MATLAB:class:SetProhibited")
        if k == "View":
            v = _p._vec(value)
            if not (len(v) == 2 and v[1] == 90 and v[0] % 360 == 0):
                raise _err("Axes with two y-axes (yyaxis) have a 2-D view only.")
        # (what can't be done is refused before anything changes)
        lines = [c for c in self.children if isinstance(c, _p.Line)]
        if k == "LineStyleOrder":
            _p._line_styles(value)
            self.own_styles = True
        elif k == "ColorOrder" and _m._numel(value):
            self._styled(lines, _m._dims(value)[0], _m._text(self.props["LineStyleCyclingMethod"]))
        elif k == "LineStyleCyclingMethod" and _m._istext(value):
            self._styled(lines, len(self.color_rows()), _m._text(value).lower())
        _p.Axes.set_prop(self, k, value)
        if k == "ColorOrder":
            if value is getattr(self.figure(), "color_order", None):
                # (colororder for the figure: the active side's colors, kept when it is plotted on again)
                self.palette = self.props[k]
            for ln in lines:
                self.restyle(ln)

    def _styled(self, lines, colors, how):
        """refuses lines that need a style past those known"""
        if self.own_styles:
            return
        for ln in lines:
            n = ln.series // colors if how == "aftercolor" else ln.series
            if (ln.auto_style or ln.auto_marker) and n >= len(_STYLES):
                raise _err("Sagebrush has no line style for line %d on one side of axes with two y-axes: give the line's style, or set "
                           "the axes' LineStyleOrder with hold on." % (ln.series + 1))

    def restyle(self, ln):
        try:
            self._styled([ln], len(self.color_rows()), _m._text(self.props["LineStyleCyclingMethod"]))
        except _m.MatlabError:
            # (a new line: set_prop has checked those that were there)
            ln.delete()
            raise
        _p.Axes.restyle(self, ln)

    # ---- drawing

    def _view(self, i):
        """the axes as they are with side i active, for drawing"""
        v = copy.copy(self)
        v.props = dict(self.props)
        v.sides = list(self.sides)
        lims = {"XLim": self.get_prop("XLim")}
        if i == self.side:
            lims["YLim"] = self.get_prop("YLim")
        else:
            v.activate(i)
            lims["YLim"] = v.get_prop("YLim")
        for k, l in lims.items():
            if _p._linked(self, k) or v.data_range(k[0]) is None:
                v.props[k], v.props[k + "Mode"] = l, _m.Char("manual")
        return v

    def put_legend(self, mx):
        """(the legend of both sides, once the right one is drawn)"""
        host = self.__dict__.get("host")
        if host is not None:
            own = mx._legend_handles
            mx._legend_handles = lambda: host._legend_handles() + own()
            _p._draw_legend(self.legend, mx)

    def draw2d(self, mx, mfig):
        self.is3d()
        if _p._ratio_set(self, "DataAspectRatio"):
            raise _err("Equal data units (axis equal, daspect) with two y-axes are not supported in Sagebrush.")
        cb = self.colorbar
        if cb is not None and _m._text(cb.props.get("Visible", _m.Char("on"))) == "on":
            raise _err("A colorbar with two y-axes is not supported in Sagebrush: it would cover the right y-axis.")
        left, right = self._view(0), self._view(1)
        _p._draw_axes(left, mx, mfig)
        twin = mx.twinx()
        twin._opts["markup"], twin._opts["log_autoscale"] = mx._opts["markup"], mx._opts["log_autoscale"]
        # (what the left side has drawn for both)
        right.host, right.y_at_right = mx, True
        right.title = right.subtitle = right.xlabel = _p.Text(None)
        for k in ("XGrid", "YGrid"):
            right.props[k] = _m.Char("off")
        right.props["PlotBoxAspectRatioMode"] = _m.Char("auto")
        _p._draw_axes(right, twin, mfig)
        for v, m in ((left, mx), (right, twin)):
            c = _p._hex(_p._rgbof(v.get_prop("YColor")))
            if c is None:
                # (YColor 'none': no axis)
                m.set_yticks([])
                m.set_ylabel("")
                continue
            m.tick_params(axis="y", colors=c)
            t = _p._text_value(v.ylabel.props["String"])
            if t:
                m.set_ylabel(_p._tex(v.ylabel, t), color=c)


_RULER = {"Color": "YColor", "Direction": "YDir", "Label": "YLabel", "Limits": "YLim", "LimitsMode": "YLimMode", "Scale": "YScale",
          "TickLabels": "YTickLabel", "TickLabelsMode": "YTickLabelMode", "TickValues": "YTick", "TickValuesMode": "YTickMode"}


class Ruler(_p.GObj):
    """one of the y-axes, in the axes' YAxis: its properties are its side's"""
    _mclass = "matlab.graphics.axis.decorator.NumericRuler"
    TYPE = "numericruler"

    def __init__(self, ax, i):
        _p.GObj.__init__(self, None)
        self.parent, self.at = ax, i

    def defaults(self):
        return dict.fromkeys(_RULER)

    def get_prop(self, k):
        if k not in _RULER:
            return self.props[k]
        with self.parent.on(self.at) as ax:
            return ax.get_prop(_RULER[k])

    def mset(self, name, value):
        self.check_valid()
        k = {n.lower(): n for n in _RULER}.get(name.lower())
        if k is None:
            raise _err("The property '%s' of an axes' YAxis is not supported in Sagebrush; %s are." % (name, ", ".join(_RULER)))
        with self.parent.on(self.at) as ax:
            ax.mset(_RULER[k], value)


def _two(ax):
    """ax given its second y-axis, the left side active"""
    if ax.is3d():
        raise _err("yyaxis: axes with a 3-D view can't have a second y-axis.")
    rows = ax.color_rows()
    used = bool(ax.children)
    # (with charts there, the right side takes the color that would come next; without any, the second)
    right = _order([rows[ax.slots(ax.color_index)[0] if used else 1 % len(rows)]])
    left = _order(rows[:1])
    styles, ycolor = ax.props["LineStyleOrder"], ax.props.get("YColor")
    own = not (_m._istext(styles) and _m._text(styles) == "-")
    ax.__class__ = TwoAxes
    ax.side, ax.palette, ax.own_styles = 0, left, True
    ax.y_rulers = (Ruler(ax, 0), Ruler(ax, 1))
    ax.props["YAxis"] = ax.props["YAxisLocation"] = None
    ax.sides = [None, ax._fresh(right)]
    if own:
        ax.sides[1]["props"]["LineStyleOrder"], ax.sides[1]["own_styles"] = styles, True
    if used:
        # (the charts there and the left y-axis keep their colors)
        ax.props["YColor"] = ycolor if ycolor is not None else _p._rgb_value(_p._color(_m.Char("#262626")))
        return
    ax.props["YColor"], ax.props["ColorOrder"] = ycolor, left
    if not own:
        ax.props["LineStyleOrder"], ax.own_styles = _m.Cell([_m.Char(t) for t in _STYLES], (len(_STYLES), 1)), False


@bi("yyaxis")
def yyaxis_(nargout, *args):
    """yyaxis left, yyaxis right, yyaxis(ax, side): the side of the axes that plots go to, a second y-axis made if there is none"""
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if not args or len(args) == 1 and not _m._istext(args[0]):
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(args) == 2 and not isinstance(args[0], _p.Axes):
        raise _err("yyaxis: the first of two arguments must be axes.")
    side = _m._text(args[-1]).lower() if _m._istext(args[-1]) else ""
    if side not in _NAMES:
        raise _err("yyaxis: the side must be 'left' or 'right'.")
    if len(args) == 2:
        ax = args[0]
        ax.check_valid()
    else:
        ax = _p.gca()
    if not isinstance(ax, TwoAxes):
        _two(ax)
    ax.activate(_NAMES.index(side))
    ax.touch()
    return _m.NOVAL
