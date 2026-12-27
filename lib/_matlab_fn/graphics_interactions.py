"""Interaction objects, axes toolbars, data tips and the brush and data cursor modes (lib/_matlab_fn/__init__.py: a file
for each area, loaded at its first call).

Pictures here are still: everything in this file is accepted, checked and kept, so that a program goes on and reads its
own settings back, and none of it is drawn.  What only a mouse can make (brushed data, a click's data tip) never comes.
The rules are those of the functions' and objects' public documentation pages; what the pages leave open (a data tip's
text, a built-in button's tooltip, where an automatic data tip goes) is refused when a program reads it.

lib/_matlab_plot.py asks part() and set_part() for the properties Interactions, Toolbar and DataTipTemplate of its
objects.
"""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err, _isnumlike, _istext, _numel, _text
from _matlab_fn import bi, bs

_DIMS = ("xyz", "xy", "yz", "xz", "x", "y", "z")
_READ_ONLY = "MATLAB:class:SetProhibited"


# ------------------------------------------------------------------ values

def _one_text(v):
    return _istext(v) and type(v) is not _m.StrArr and len(_m._dims(v)) == 2 and (type(v) is _m.Str or _m._dims(v)[0] <= 1)


def _is_empty(v):
    return _isnumlike(v) and not _istext(v) and _numel(v) == 0


def _number(v, what):
    if not _isnumlike(v) or _istext(v) or _numel(v) != 1 or _m._arr(v).dtype.kind == "c":
        raise _err("%s must be a real scalar." % what)
    return float(_m._scalar(v))


def _checked(k, kind, v):
    """v as property k keeps it: kind is a tuple of words, or 'onoff', 'callback', 'handle', 'color', 'size', 'text' or
    'source'"""
    if type(kind) is tuple:
        t = _text(v).lower() if _one_text(v) else None
        if t not in kind:
            raise _err("%s must be one of these: '%s'." % (k, "', '".join(kind)), "MATLAB:datatypes:InvalidEnumValueFor")
        return _m.Char(t)
    if kind == "onoff":
        t = _text(v).lower() if _one_text(v) else None
        if t is None and _isnumlike(v) and not _istext(v) and _numel(v) == 1:
            t = {0.0: "off", 1.0: "on"}.get(_number(v, k))
        if t not in ("on", "off"):
            raise _err("%s must be 'on' or 'off', or a logical value." % k, "MATLAB:datatypes:onoffboolean:IncorrectValue")
        return _m.Char(t)
    if kind in ("callback", "handle"):
        fn = v.a[0] if type(v) is _m.Cell and v.a and kind == "callback" else v
        if not (_is_empty(v) or _m._iscallable(fn) or kind == "callback" and _one_text(v)):
            raise _err("%s must be a function handle%s or []." % (k, ", a cell array that starts with one, text" if kind == "callback" else ""))
        return v
    if kind == "color":
        if not _one_text(v) and not (_isnumlike(v) and not _istext(v) and _m._dims(v) == (1, 3) and _m._arr(v).dtype.kind != "c"):
            raise _err("%s must be an RGB triplet, a hexadecimal color code or a color name." % k)
        c = _p._color(v)
        if c == "none" or not all(0 <= x <= 1 for x in c):
            raise _err("%s must be a color, its RGB values from 0 to 1." % k)
        return _p._rgb_value(c)
    if kind == "size":
        x = _number(v, k)
        if not 0 < x < math.inf:
            raise _err("%s must be a positive number." % k)
        return x
    if kind == "text":
        if not _one_text(v):
            raise _err("%s must be a character vector or a string scalar." % k)
        return v
    # (a data tip row's values: a property's or a variable's name, a vector of any class, or a function handle)
    if not _one_text(v) and not _m._iscallable(v):
        d = _m._dims(v)
        if len(d) != 2 or 1 not in d or 0 in d or isinstance(v, _m.HandleObj):
            raise _err("%s must be a name, a vector or a function handle." % k)
    return v


def _pairs(name, args):
    """[(property, value)] of name-value arguments"""
    if len(args) % 2:
        raise _err("%s: a property's name must be followed by its value." % name)
    for a in args[::2]:
        if not _one_text(a):
            raise _err("%s: a property's name must be text." % name)
    return [(_text(args[i]), args[i + 1]) for i in range(0, len(args), 2)]


# ------------------------------------------------------------------ objects that aren't in the graphics tree

class _Object(_m.HandleObj):
    """a handle object with the properties of SPEC: {name: (kind, default)}, a kind of None read-only"""
    SPEC = {}

    def __init__(self, **props):
        _m.HandleObj.__init__(self)
        for k, (_, v) in self.SPEC.items():
            self.props[k] = _m.Char(v) if type(v) is str else _m.cp(v)
        self.props.update(props)

    def check_valid(self):
        if not self.valid:
            raise _err("Invalid or deleted object.", "MATLAB:class:InvalidHandle")

    def mget(self, name):
        self.check_valid()
        return _m.HandleObj.mget(self, name)

    def mset(self, name, value):
        self.check_valid()
        k = self._key(name)
        if self.SPEC[k][0] is None:
            raise _err("Unable to set the '%s' property because it is read-only." % k, _READ_ONLY)
        self.set_prop(k, _checked(k, self.SPEC[k][0], value))

    def set_prop(self, k, value):
        self.props[k] = value

    def delete(self):
        self.valid = False


class Interaction(_Object):
    pass


class DataTipInteraction(Interaction):
    _mclass = "matlab.graphics.interaction.interactions.DataTipInteraction"
    SPEC = {"SnapToDataVertex": (("on", "off"), "on")}


class EditInteraction(Interaction):
    _mclass = "matlab.graphics.interaction.interactions.EditInteraction"


class PanInteraction(Interaction):
    _mclass = "matlab.graphics.interaction.interactions.PanInteraction"
    SPEC = {"Dimensions": (_DIMS, "xyz")}


class RotateInteraction(Interaction):
    _mclass = "matlab.graphics.interaction.interactions.RotateInteraction"


class RulerPanInteraction(Interaction):
    _mclass = "matlab.graphics.interaction.interactions.RulerPanInteraction"
    SPEC = {"Dimensions": (_DIMS, "xyz")}


class ZoomInteraction(Interaction):
    _mclass = "matlab.graphics.interaction.interactions.ZoomInteraction"
    SPEC = {"Dimensions": (_DIMS, "xyz")}


def own(v):
    """the value of an Interactions property with interaction objects of its own"""
    def again(o):
        return type(o)(**{k: _m.cp(x) for k, x in o.props.items()})
    return _m.HandleArr([again(o) for o in v.a], _m._dims(v)) if type(v) is _m.HandleArr else again(v) if isinstance(v, Interaction) else _m.cp(v)


def _interaction(cls, name, args):
    o = cls()
    for k, v in _pairs(name, args):
        o.mset(k, v)
    return o


@bs("dataTipInteraction")
def datatipinteraction_(*args):
    """an interaction object for data tips; property SnapToDataVertex, 'on' or 'off'"""
    return _interaction(DataTipInteraction, "dataTipInteraction", args)


@bs("editInteraction")
def editinteraction_():
    """an interaction object for editing a text by clicking it"""
    return EditInteraction()


@bs("panInteraction")
def paninteraction_(*args):
    """an interaction object for panning; property Dimensions, 'xyz' or some of these letters"""
    return _interaction(PanInteraction, "panInteraction", args)


@bs("rotateInteraction")
def rotateinteraction_():
    """an interaction object for rotating"""
    return RotateInteraction()


@bs("rulerPanInteraction")
def rulerpaninteraction_(*args):
    """an interaction object for panning along a ruler; property Dimensions, 'xyz' or some of these letters"""
    return _interaction(RulerPanInteraction, "rulerPanInteraction", args)


@bs("zoomInteraction")
def zoominteraction_(*args):
    """an interaction object for zooming; property Dimensions, 'xyz' or some of these letters"""
    return _interaction(ZoomInteraction, "zoomInteraction", args)


def _only_axes(name, ax):
    if not isinstance(ax, _p.Axes):
        raise _err("%s: the input must be an axes object." % name)
    ax.check_valid()


@bs("disableDefaultInteractivity")
def disabledefaultinteractivity_(ax):
    """the axes' interactions off: a still picture has none, so the input is only checked"""
    _only_axes("disableDefaultInteractivity", ax)


@bs("enableDefaultInteractivity")
def enabledefaultinteractivity_(ax):
    """the axes' interactions on again: a still picture has none, so the input is only checked"""
    _only_axes("enableDefaultInteractivity", ax)


def _only_figures(name, figs):
    if not isinstance(figs, _p.Figure) and type(figs) is not _m.HandleArr or not all(isinstance(f, _p.Figure) for f in _m._handles(figs)):
        raise _err("%s: the input must be a figure or a vector of figures." % name)
    for f in _m._handles(figs):
        f.check_valid()


@bs("addToolbarExplorationButtons")
def addtoolbarexplorationbuttons_(fig):
    """buttons in the figures' toolbars: a still picture has no toolbar, so the input is only checked"""
    _only_figures("addToolbarExplorationButtons", fig)


@bs("removeToolbarExplorationButtons")
def removetoolbarexplorationbuttons_(fig):
    """no buttons in the figures' toolbars: a still picture has no toolbar, so the input is only checked"""
    _only_figures("removeToolbarExplorationButtons", fig)


# ------------------------------------------------------------------ the brush and data cursor modes

class _Mode(_Object):
    """a figure's mode object: one for each figure, so that every variable and the command share its state"""

    def __init__(self, fig):
        self.fig = fig
        _Object.__init__(self, **{self.FIGURE: fig})

    @property
    def valid(self):
        return self.alive and self.fig.valid

    @valid.setter
    def valid(self, v):
        self.alive = v

    def set_prop(self, k, value):
        if k == "UseLegacyExplorationModes" and _text(value) == "off" and _text(self.props[k]) == "on":
            raise _err("UseLegacyExplorationModes can't be set back to 'off'.")
        self.props[k] = value
        if k != "UpdateFcn":
            # (setting a property of a mode object turns the figure's legacy modes on, for good)
            self.fig.legacy_modes = True
            b = self.fig.__dict__.get("mode_Brush")
            if b is not None:
                b.props["UseLegacyExplorationModes"] = _m.Char("on")

    def switch(self, on):
        """the command's on (True), off (False) or toggle (None)"""
        self.props["Enable"] = _m.Char("on" if (_text(self.props["Enable"]) != "on" if on is None else on) else "off")


class Brush(_Mode):
    _mclass = "brush"
    FIGURE = "FigureHandle"
    SPEC = {"Enable": ("onoff", "off"), "Color": ("color", _p._rgb_value((1, 0, 0))), "ButtonDownFilter": ("callback", np.zeros((0, 0))),
            "ActionPreCallback": ("callback", np.zeros((0, 0))), "ActionPostCallback": ("callback", np.zeros((0, 0))),
            "FigureHandle": (None, np.zeros((0, 0))), "UseLegacyExplorationModes": ("onoff", "off")}

    def __init__(self, fig):
        _Mode.__init__(self, fig)
        if fig.__dict__.get("legacy_modes"):
            self.props["UseLegacyExplorationModes"] = _m.Char("on")


class DataCursorManager(_Mode):
    _mclass = "DataCursorManager"
    FIGURE = "Figure"
    SPEC = {"Enable": ("onoff", "off"), "SnapToDataVertex": (("on", "off"), "on"), "DisplayStyle": (("datatip", "window"), "datatip"),
            "Interpreter": (("tex", "latex", "none"), "tex"), "UpdateFcn": ("handle", np.zeros((0, 0))), "Figure": (None, np.zeros((0, 0)))}


def _mode_call(cls, name, nargout, args):
    """the mode object a call is for, or None when it is for one axes only, and the arguments left"""
    args = list(args)
    target = args.pop(0) if args and (isinstance(args[0], _m.HandleObj) or type(args[0]) is _m.HandleArr) else None
    if target is not None and not isinstance(target, (_p.Figure, _p.Axes)):
        raise _err("%s: the target must be a figure or an axes." % name)
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:maxrhs")
    if nargout > 1 or nargout and (args or isinstance(target, _p.Axes)):
        raise _err("%s returns its object only without arguments or with a figure alone." % name, "MATLAB:maxlhs")
    if target is not None:
        target.check_valid()
    if isinstance(target, _p.Axes):
        return None, args
    fig = target if target is not None else _p.gcf()
    key = "mode_" + cls.__name__
    o = fig.__dict__.get(key)
    if o is None or not o.valid:
        o = fig.__dict__[key] = cls(fig)
    return o, args


@bi("brush")
def brush_(nargout, *args):
    """brush on, off, toggled, or in a color, for a figure or an axes; b = brush: the figure's brush object.  Nothing is
    ever brushed: that takes a mouse"""
    o, rest = _mode_call(Brush, "brush", nargout, args)
    if nargout:
        return o
    word = _text(rest[0]).lower() if rest and _one_text(rest[0]) else None
    if rest and word not in ("on", "off"):
        c = _checked("brush: the color", "color", rest[0])
        if o is not None:
            o.props["Color"] = c
    elif o is not None:
        o.switch({"on": True, "off": False}.get(word))
    return _m.NOVAL


@bi("datacursormode")
def datacursormode_(nargout, *args):
    """data cursor mode on, off or toggled, for a figure or an axes; dcm = datacursormode: the figure's data cursor
    manager.  No data tip comes of it: that takes a mouse"""
    o, rest = _mode_call(DataCursorManager, "datacursormode", nargout, args)
    if nargout:
        return o
    word = _text(_checked("datacursormode: the option", ("on", "off", "toggle"), rest[0])) if rest else "toggle"
    if o is not None:
        o.switch({"on": True, "off": False}.get(word))
    return _m.NOVAL


# ------------------------------------------------------------------ axes toolbars

# (the buttons in the order of the page's table, and the kind of each: a toggle keeps a state, restoreview is pushed,
# export opens a menu)
_BUTTONS = {"export": "Dropdown", "brush": "StateButton", "datacursor": "StateButton", "rotate": "StateButton", "pan": "StateButton",
            "zoom": "StateButton", "restoreview": "PushButton", "zoomin": "StateButton", "zoomout": "StateButton"}


class _Control(_p.GObj):
    SPEC = {}

    def set_prop(self, k, value):
        self.props[k] = _checked(k, self.SPEC[k], value) if k in self.SPEC else value


class AxesToolbar(_Control):
    """a toolbar: owner is the axes or layout whose Toolbar it is; its Parent is the figure, which doesn't list it"""
    _mclass = "matlab.graphics.controls.AxesToolbar"
    TYPE = "axestoolbar"
    SPEC = {"SelectionChangedFcn": "callback"}
    owner = None

    @property
    def valid(self):
        return self.alive and (self.owner is None or self.owner.valid)

    @valid.setter
    def valid(self, v):
        self.alive = v

    def defaults(self):
        return {"Expanded": _m.Char("off"), "Visible": _m.Char("on"), "SelectionChangedFcn": _m.Char("")}

    def figure(self):
        return self.owner.figure() if self.owner is not None else None

    def mget(self, name):
        self.check_valid()
        low = name.lower()
        if low == "parent":
            return self.figure() or np.zeros((0, 0))
        if low == "children":
            # (in the toolbar's order, as axtoolbar's second output has them)
            return _p._harr([b for b in self.children if b.shown_handle()])
        return _p.GObj.mget(self, name)

    def PARENTS(self):
        return ()

    def set_parent(self, new):
        raise _err("Parent: a toolbar's parent is read-only; set the Toolbar property of an axes or a layout.", _READ_ONLY)

    def delete(self):
        o = self.owner
        _p.GObj.delete(self)
        if o is not None and o.props.get("Toolbar") is self:
            o.props["Toolbar"] = np.zeros((0, 0))


class _Button(_Control):
    SPEC = {"Tooltip": "text", "ValueChangedFcn": "callback", "ButtonPushedFcn": "callback"}

    def PARENTS(self):
        return (AxesToolbar,)

    def figure(self):
        # (a toolbar is a part of its axes, and its buttons are the toolbar's: neither is among an axes' children)
        return self.parent.figure() if self.parent is not None else None

    def mget(self, name):
        if name.lower() in ("icon", "tooltip", "valuechangedfcn", "buttonpushedfcn"):
            self.check_valid()
            if name.lower() not in [k.lower() for k in self.props]:
                raise _err("%s of a built-in toolbar button is not available in Sagebrush until the program sets it." % name)
        return _p.GObj.mget(self, name)


class ToolbarStateButton(_Button):
    _mclass = "matlab.ui.controls.ToolbarStateButton"
    TYPE = "toolbarstatebutton"

    def defaults(self):
        return {"Value": _m.Char("off")}


class ToolbarPushButton(_Button):
    _mclass = "matlab.ui.controls.ToolbarPushButton"
    TYPE = "toolbarpushbutton"


class ToolbarDropdown(_Button):
    _mclass = "matlab.ui.controls.ToolbarDropdown"
    TYPE = "toolbardropdown"


_KINDS = {"StateButton": ToolbarStateButton, "PushButton": ToolbarPushButton, "Dropdown": ToolbarDropdown}


def _button_names(v, target, more):
    """the buttons asked for, each once, in the toolbar's order; None when v is a property's name, with more after it"""
    if type(v) is _m.Cell:
        if not all(_one_text(e) for e in v.a):
            raise _err("axtoolbar: the buttons must be given by their names.")
        words = [_text(e).lower() for e in v.a]
    elif type(v) is _m.StrArr:
        words = [str(e).lower() for e in v.a]
    elif _one_text(v):
        words = [_text(v).lower()]
        if words[0] not in _BUTTONS and words[0] != "default" and more:
            return None
    else:
        raise _err("axtoolbar: the buttons must be a string array or a cell array of their names.")
    if words == ["default"]:
        if not isinstance(target, _p.Axes):
            raise _err("axtoolbar: 'default' is for an axes; name the buttons of a layout's toolbar.")
        return [b for b in _BUTTONS if b not in ("zoomin", "zoomout") and (b != "rotate" or target.is3d())]
    for w in words:
        if w not in _BUTTONS:
            raise _err("axtoolbar: there is no button '%s'; the buttons are %s." % (w, ", ".join(_BUTTONS)))
    return [b for b in _BUTTONS if b in words]


@bi("axtoolbar")
def axtoolbar_(nargout, *args):
    """[tb, btns] = axtoolbar(target, buttons, Name=Value): a new toolbar for an axes or a tiled layout, not shown in the
    still picture"""
    args = list(args)
    target = None
    if args and (isinstance(args[0], _m.HandleObj) or type(args[0]) is _m.HandleArr):
        target = args.pop(0)
        if not isinstance(target, (_p.Axes, _p.TiledLayout)):
            raise _err("axtoolbar: the target must be an axes or a tiled layout.")
        target.check_valid()
    given = target if target is not None else _p.gca()
    names = _button_names(args[0], given, len(args) > 1) if args else []
    if names is None:
        names = []
    elif args:
        args.pop(0)
    props = _pairs("axtoolbar", args)
    tb = AxesToolbar(None)
    btns = [_KINDS[_BUTTONS[b]](tb) for b in names]
    for k, v in props:
        tb.mset(k, v)
    _attach(given, tb)
    _p._callback(tb, "CreateFcn")
    return [tb, _p._harr(btns)] if nargout > 1 else tb


def _attach(o, tb):
    """tb the Toolbar of an axes or a layout: taken from the one that had it"""
    old = tb.owner
    if old is not None and old is not o and old.props.get("Toolbar") is tb:
        old.props["Toolbar"] = np.zeros((0, 0))
    tb.owner = o
    o.props["Toolbar"] = tb
    o.touch()


# ------------------------------------------------------------------ data tips

class DataTipTextRow(_Object):
    _mclass = "matlab.graphics.datatip.DataTipTextRow"
    gaps = True
    SPEC = {"Label": ("text", ""), "Value": ("source", ""), "Format": ("text", "auto")}


@bs("dataTipTextRow")
def datatiptextrow_(label, value, format=None):
    """a row for a chart's DataTipTemplate.DataTipRows: its label, the source of its values and their format"""
    r = DataTipTextRow()
    r.mset("Label", label)
    r.mset("Value", value)
    if format is not None:
        r.mset("Format", format)
    return r


_FONT = {"FontSize": "size", "FontAngle": ("normal", "italic"), "Interpreter": ("tex", "latex", "none")}


class DataTipTemplate(_Object):
    _mclass = "matlab.graphics.datatip.DataTipTemplate"
    SPEC = {"FontSize": ("size", 10.0), "FontAngle": (_FONT["FontAngle"], "normal"), "Interpreter": (_FONT["Interpreter"], "tex")}

    # (gone with its chart)
    @property
    def valid(self):
        return self.alive and self.chart.valid

    @valid.setter
    def valid(self, v):
        self.alive = v

    def __init__(self, chart):
        self.chart = chart
        _Object.__init__(self)
        rows = _default_rows(chart)
        if rows is not None:
            self.props = {"DataTipRows": _p._harr(rows), **self.props}

    def _key(self, name):
        if name.lower() == "datatiprows" and "DataTipRows" not in self.props:
            raise _err("DataTipRows: the default rows of this kind of chart are not available in Sagebrush.")
        return _Object._key(self, name)

    def mset(self, name, value):
        if self._key(name) != "DataTipRows":
            return _Object.mset(self, name, value)
        if not _is_empty(value) and not (isinstance(value, _m.HandleObj) or type(value) is _m.HandleArr) or \
                not all(isinstance(r, DataTipTextRow) for r in _m._handles(value)):
            raise _err("DataTipRows must be an array of rows made by dataTipTextRow.")
        self.props["DataTipRows"] = value


def _default_rows(c):
    """a line's coordinates, and a scatter plot's unless its points were given sizes or colors, which have rows too"""
    if type(c) is _p.Scatter:
        if _numel(c.props["SizeData"]) != 1 or _numel(c.props["CData"]) != 3 or c.crange() is not None:
            return None
    elif type(c) is not _p.Line:
        return None
    out = []
    for a in "XYZ" if _numel(c.props["ZData"]) else "XY":
        r = DataTipTextRow()
        r.props.update(Label=_m.Char(a), Value=_m.Char(a + "Data"))
        out.append(r)
    return out


# (charts whose nth data point is the nth element of XData and YData)
_CHARTS = (_p.Line, _p.Scatter, _p.Bar, _p.Stem, _p.Stair, _p.ErrorBar, _p.Area)


def _has_tips(o):
    # (fplot's lines are sampled here at points of our own: their data points aren't MATLAB's)
    return type(o) in _CHARTS and not getattr(o, "sampled", False) and not (type(o) is _p.Bar and _text(o.props["Horizontal"]) == "on")


def _data(c):
    """[x, y] or [x, y, z] of a chart's data points, float arrays of one length"""
    v = [np.array(_p._vec(c.props.get(k, np.zeros((0, 0)))), dtype=float) for k in ("XData", "YData", "ZData")]
    v = v if v[2].size else v[:2]
    if len(set(a.size for a in v)) != 1:
        raise _err("datatip: the chart's coordinates have different lengths.")
    return v


def _plotted(data):
    ok = np.isfinite(data[0])
    for a in data[1:]:
        ok = ok & np.isfinite(a)
    return ok


def _axes_of(c):
    while c is not None and not isinstance(c, _p.Axes):
        c = c.parent
    return c


def _scales(c, n):
    """for each axis of the chart's axes: (its length on the picture, lower limit, upper limit, whether it is logarithmic)"""
    ax = _axes_of(c)
    box = [1.0, 1.0, 1.0]
    if n == 2:
        w, h = _p._fig_size(ax.figure())
        pos = _p._normalized(ax.position(), _text(ax.props["Units"]).lower(), ax.figure())
        box = [pos[2] * w, pos[3] * h]
    out = []
    for k, size in zip("XYZ", box):
        lo, hi = _p._vec(ax.mget(k + "Lim"))
        out.append((size or 1.0, lo, hi, _text(ax.props[k + "Scale"]) == "log"))
    return out


def _distance(data, at, ok):
    """each data point's distance from at; Inf for one that isn't plotted"""
    d = np.zeros(data[0].size)
    for a, t in zip(data, at):
        d = np.hypot(d, np.where(ok, a, 0.0) - t)
    return np.where(ok, d, math.inf)


def _nearest(c, at):
    """the index (from 0) of the data point nearest to at.  The page measures the distance between the coordinates; where
    the distance on the picture names another point, or two points are equally near, there is no telling which is meant"""
    data = _data(c)
    ok = _plotted(data)
    if not ok.any():
        raise _err("datatip: the chart has no data points.")
    d = _distance(data, at, ok)
    i = int(np.argmin(d))
    if d[i] == 0:
        return i
    if type(c) not in (_p.Line, _p.Scatter):
        raise _err("datatip: approximate coordinates are not supported in Sagebrush for this kind of chart: give a data point's own, or DataIndex.")
    here = [a[i] for a in data]
    rivals = [int(j) for j in np.flatnonzero(d == d[i])]
    seen, there = [], []
    for a, t, (size, lo, hi, log) in zip(data, at, _scales(c, len(data))):
        if log and lo > 0 and t > 0:
            a = np.log10(np.where(ok & (a > 0), a, math.nan))
            t, lo, hi = math.log10(t), math.log10(lo), math.log10(hi)
        f = size / (hi - lo)
        seen.append(a * f)
        there.append(t * f)
    ok = ok & _plotted(seen)
    if ok.any():
        rivals.append(int(np.argmin(_distance(seen, there, ok))))
    if any([a[j] for a in data] != here for j in rivals):
        raise _err("datatip: it is not clear which data point is nearest to these coordinates, and Sagebrush does not guess: give the point's own coordinates, or DataIndex.")
    return i


def _between(c, at):
    """(index from 0, offset from 0 to below 1) of the place at on a line"""
    data = _data(c)
    ok = _plotted(data)
    d = _distance(data, at, ok)
    if d.size and d.min() == 0:
        return int(np.argmin(d)), 0.0
    if type(c) is not _p.Line:
        raise _err("datatip: SnapToDataVertex 'off' is supported in Sagebrush only on a line, or at a data point's own coordinates.")
    _straight(c)
    if data[0].size > 1:
        # (the place in each segment, measured in the axes' own lengths, and how far from the segment it is)
        seg = ok[:-1] & ok[1:]
        P, V, T = [], [], []
        for a, t, (_, lo, hi, _) in zip(data, at, _scales(c, len(data))):
            a = np.where(ok, a, 0.0)
            P.append(a[:-1] / (hi - lo))
            V.append((a[1:] - a[:-1]) / (hi - lo))
            T.append(t / (hi - lo))
        n = sum(v * v for v in V)
        s = np.clip(sum((t - p) * v for t, p, v in zip(T, P, V)) / np.where(n > 0, n, 1.0), 0.0, 1.0)
        off = np.sqrt(sum((p + s * v - t) ** 2 for t, p, v in zip(T, P, V)))
        hits = set()
        for j in np.flatnonzero(seg & (off <= 1e-9)):
            f = float(s[j])
            f = 0.0 if f < 1e-9 else 1.0 if f > 1 - 1e-9 else f
            hits.add((int(j) + 1, 0.0) if f == 1.0 else (int(j), f))
        if len(hits) == 1:
            return hits.pop()
        if hits:
            raise _err("datatip: the line passes through these coordinates more than once, and Sagebrush does not guess: give DataIndex and InterpolationFactor.")
    raise _err("datatip: with SnapToDataVertex 'off', coordinates that are not on the line are not supported in Sagebrush: give DataIndex and InterpolationFactor.")


def _straight(c):
    if any(log for _, _, _, log in _scales(c, len(_data(c)))):
        raise _err("datatip: a place between the data points of a logarithmic plot is not supported in Sagebrush.")


class DataTip(_p.GObj):
    """a data tip: a child of its chart, at the data point DataIndex, or InterpolationFactor of the way to the next"""
    _mclass = "matlab.graphics.datatip.DataTip"
    TYPE = "datatip"
    SPEC = {**_FONT, "SnapToDataVertex": ("on", "off"), "Location": ("northeast", "northwest", "southeast", "southwest"),
            "ButtonDownFcn": "callback"}
    READ_ONLY = ("x", "y", "z", "content", "contextmenu", "children")

    def __init__(self, chart, index, factor, snap):
        _p.GObj.__init__(self, chart, DataIndex=float(index + 1), InterpolationFactor=factor, SnapToDataVertex=_m.Char(snap))

    def defaults(self):
        d = {"DataIndex": 1.0, "InterpolationFactor": 0.0, "SnapToDataVertex": _m.Char("on"), "LocationMode": _m.Char("auto"),
             "ButtonDownFcn": _m.Char(""), "Selected": _m.Char("off"), "SelectionHighlight": _m.Char("on")}
        d.update({k + "Mode": _m.Char("auto") for k in _FONT})
        return d

    # (props with the coordinates as the chart's data are now, for the display and get)
    @property
    def props(self):
        at = self.place() if self.parent is not None and "DataIndex" in self._props else None
        for k, v in zip("XYZ", at or ()):
            self._props[k] = v
        if at and len(at) < 3:
            # (a line that had heights and has none now)
            self._props.pop("Z", None)
        return self._props

    @props.setter
    def props(self, d):
        self._props = d

    def saved(self):
        return {**{k: v for k, v in self.__dict__.items() if k != "_props"}, "props": self._props}

    def place(self):
        """its coordinates, or None when the chart has no such data point any more"""
        data = _data(self.parent)
        i, f = int(self._props["DataIndex"]) - 1, self._props["InterpolationFactor"]
        if i + (f > 0) >= data[0].size:
            for k in "XYZ":
                self._props.pop(k, None)
            return None
        return [float(a[i] + f * (a[i + 1] - a[i])) if f else float(a[i]) for a in data]

    def PARENTS(self):
        return tuple(_CHARTS)

    def set_parent(self, new):
        self.check_place(new)
        _p.GObj.set_parent(self, new)

    def check_place(self, new):
        """whether the chart new has the data point the tip is on"""
        if isinstance(new, _p.GObj) and not _has_tips(new):
            raise _err("Parent: data tips on this kind of object are not supported in Sagebrush.")
        if isinstance(new, _p.GObj) and new.valid:
            _index(new, self._props["DataIndex"])
            _offset(new, self._props["DataIndex"], self._props["InterpolationFactor"], _text(self._props["SnapToDataVertex"]))

    def mget(self, name):
        self.check_valid()
        low = name.lower()
        if low == "content":
            raise _err("Content: a data tip's text is not available in Sagebrush.")
        if low == "location" and _text(self._props["LocationMode"]) == "auto":
            raise _err("Location: where an automatic data tip goes is not available in Sagebrush; it is known once the program sets it.")
        if low in ("x", "y", "z") and low.upper() not in self.props:
            raise _err("%s: the data tip's chart has no such coordinate." % name)
        for k in _FONT:
            if low == k.lower() and _text(self._props[k + "Mode"]) == "auto":
                return template(self.parent).mget(k)
        return _p.GObj.mget(self, name)

    def mset(self, name, value):
        self.check_valid()
        if name.lower() in self.READ_ONLY:
            raise _err("%s of a data tip can't be set in Sagebrush: set DataIndex." % name, _READ_ONLY)
        for k in list(_FONT) + ["Location"]:
            # (properties that aren't there until they are set, by their own names)
            if name.lower() == k.lower():
                name = k
        _p.GObj.mset(self, name, value)

    def set_prop(self, k, value):
        p = self._props
        try:
            if k in self.SPEC:
                value = _checked(k, self.SPEC[k], value)
            elif k.endswith("Mode") and k[:-4] in list(_FONT) + ["Location"]:
                value = _checked(k, ("auto", "manual"), value)
                if _text(value) == "manual" and _text(p[k]) == "auto":
                    p[k[:-4]] = self.mget(k[:-4])
        except _m.MatlabError:
            if p.get(k, 0) is None:
                # (mset's empty entry for a property that isn't there yet)
                del p[k]
            raise
        if k == "DataIndex":
            value = float(_index(self.parent, value) + 1)
            _offset(self.parent, value, p["InterpolationFactor"], _text(p["SnapToDataVertex"]))
        elif k == "InterpolationFactor":
            value = _offset(self.parent, p["DataIndex"], value, _text(p["SnapToDataVertex"]))
        elif k == "SnapToDataVertex":
            _offset(self.parent, p["DataIndex"], p["InterpolationFactor"], _text(value))
        elif k in _FONT or k == "Location":
            p[k + "Mode"] = _m.Char("manual")
        p[k] = value


def _index(c, v):
    """the index from 0 of the data point DataIndex v"""
    x = _number(v, "DataIndex")
    ok = _plotted(_data(c))
    if not (x >= 1 and x == math.floor(x)) or x > ok.size:
        raise _err("DataIndex must be a whole number from 1 to the number of data points, %d." % ok.size)
    if not ok[int(x) - 1]:
        raise _err("datatip: the data point %d is not plotted: a coordinate is NaN or infinite." % int(x))
    return int(x) - 1


def _offset(c, index, v, snap):
    """InterpolationFactor v, checked: from 0 to 1, and only between two data points of a line"""
    f = _number(v, "InterpolationFactor")
    if not 0 <= f <= 1:
        raise _err("InterpolationFactor must be a number from 0 to 1.")
    if f:
        if type(c) is not _p.Line:
            raise _err("InterpolationFactor is supported in Sagebrush only on a line.")
        if snap != "off":
            raise _err("InterpolationFactor needs SnapToDataVertex 'off'.")
        _straight(c)
        ok = _plotted(_data(c))
        if int(index) >= ok.size or not ok[int(index)]:
            raise _err("InterpolationFactor: there is no data point after this one to go toward.")
    return f


@bi("datatip")
def datatip_(nargout, target, *args):
    """a data tip on a chart's data point: the first, the one nearest to coordinates, or the one of DataIndex; not drawn
    in the still picture"""
    if not isinstance(target, _p.GObj):
        raise _err("datatip: the target must be one chart, such as a line.")
    target.check_valid()
    if not _has_tips(target):
        raise _err("datatip: data tips on this kind of object are not supported in Sagebrush.")
    n = 0
    while n < len(args) and not _istext(args[n]):
        n += 1
    at = [_number(a, "datatip: a coordinate") for a in args[:n]]
    if not all(math.isfinite(t) for t in at):
        raise _err("datatip: the coordinates must be finite.")
    props = _pairs("datatip", args[n:])
    given = {k.lower(): v for k, v in props}
    data = _data(target)
    if at and len(at) != len(data):
        raise _err("datatip: this chart's data points have %d coordinates." % len(data))
    if at and "dataindex" in given:
        raise _err("datatip: give either coordinates or DataIndex.")
    snap = _text(_checked("SnapToDataVertex", ("on", "off"), given.get("snaptodatavertex", _m.Char("on"))))
    factor = 0.0
    if "dataindex" in given:
        i = _index(target, given["dataindex"])
    elif at:
        i, factor = (_nearest(target, at), 0.0) if snap == "on" else _between(target, at)
    else:
        ok = _plotted(data)
        if not ok.any():
            raise _err("datatip: the chart has no data points.")
        i = int(np.argmax(ok))
    if "interpolationfactor" in given:
        if at:
            raise _err("datatip: give either coordinates or InterpolationFactor.")
        factor = _offset(target, i + 1, given["interpolationfactor"], snap)
    dt = DataTip(target, i, factor, snap)
    try:
        for k, v in props:
            if k.lower() not in ("dataindex", "snaptodatavertex", "interpolationfactor"):
                dt.mset(k, v)
    except _m.MatlabError:
        # (a wrong property: no data tip)
        dt.delete()
        raise
    _p._callback(dt, "CreateFcn")
    return dt if nargout else _m.NOVAL


# ------------------------------------------------------------------ the properties lib/_matlab_plot.py asks for

def template(c):
    t = c.__dict__.get("tip_template")
    if t is None:
        t = c.tip_template = DataTipTemplate(c)
    return t


def part(o, low):
    """the property Interactions, Toolbar or DataTipTemplate (low, in lower case) of a graphics object; None when Sagebrush
    has none for it"""
    if low == "datatiptemplate":
        return template(o) if _has_tips(o) else None
    if low == "toolbar" and isinstance(o, _p.Axes) and "Toolbar" not in o.props:
        # (the default toolbar: its Children are empty, as its page says)
        _attach(o, AxesToolbar(None))
    if low == "interactions" and isinstance(o, (_p.Axes, _p.Text)) and "Interactions" not in o.props:
        raise _err("Interactions: the default set can't be read; it is known once the program sets it.")
    k = low.capitalize()
    return o.props[k] if isinstance(o, (_p.Axes, _p.Text, _p.TiledLayout)) and k in o.props else None


def set_part(o, low, value):
    """sets that property; False when Sagebrush has none for the object"""
    if low == "datatiptemplate":
        if not _has_tips(o):
            return False
        raise _err("DataTipTemplate can't be replaced in Sagebrush: set its properties.", _READ_ONLY)
    if low == "toolbar" and isinstance(o, (_p.Axes, _p.TiledLayout)):
        if isinstance(value, AxesToolbar) and value.valid:
            _attach(o, value)
        elif _is_empty(value):
            o.props["Toolbar"] = np.zeros((0, 0))
        else:
            raise _err("Toolbar must be a toolbar made by axtoolbar, or [].")
        return True
    if low == "interactions" and isinstance(o, (_p.Axes, _p.Text)):
        if not _is_empty(value) and not (isinstance(value, Interaction) or type(value) is _m.HandleArr and all(isinstance(v, Interaction) for v in value.a)):
            raise _err("Interactions must be an array of interaction objects, such as panInteraction, or [].")
        o.props["Interactions"] = value
        return True
    return False
