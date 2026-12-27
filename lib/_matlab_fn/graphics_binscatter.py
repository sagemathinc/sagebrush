"""binscatter (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The rules are those of the pages of binscatter and of the Binscatter properties: Nx-by-Ny equal bins between the data
limits; a bin has its first edge in each direction, and the last bin its second too; only the points within the limits,
both ends included, are shown and counted; Values(i, j) counts x bin i and y bin j.  What the pages leave open is
refused: the rounding of the automatic number of bins, the bins after a zoom, FaceAlpha 'flat', data that is NaN or
infinite under automatic limits, and several data sets in a matrix.
"""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _arr, _err, _isnumlike, _istext, _numel, _text
from _matlab_fn import bi

_MOST = 250  # (bins in each direction: the page's maximum)


def _numeric(v):
    return _isnumlike(v) and not _istext(v) and _arr(v).dtype.kind != "c"


def _data(v, name):
    """x or y checked: a real vector whose values are doubles"""
    if not _numeric(v):
        raise _err("binscatter: %s must be a real numeric or logical vector (dates, durations and tables are not supported yet)." % name)
    if _numel(v) == 0:
        raise _err("binscatter: %s is empty, and there is nothing to bin." % name)
    if not _m._isvec(v):
        raise _err("binscatter: a matrix of several data sets is not supported yet; plot a vector, such as %s(:)." % name)
    a = _arr(v)
    if a.dtype.kind == "f" and a.dtype.itemsize < 8:
        raise _err("binscatter: single data is not supported yet; use double(%s)." % name)
    if a.dtype.kind in "iu" and a.dtype.itemsize == 8 and (int(a.max()) > 2 ** 53 or int(a.min()) < -2 ** 53):
        raise _err("binscatter: %s has integers that a double can't hold." % name)
    return _m.cp(v)


def _floats(v):
    return np.asarray(_m._farr(v), dtype=float).reshape(-1)


def _bins(v):
    """[Nx Ny] of a number of bins given"""
    n = _p._vec(v) if _numeric(v) else []
    if len(n) not in (1, 2) or not all(math.isfinite(t) and t >= 1 and t == math.floor(t) for t in n):
        raise _err("binscatter: the number of bins must be a positive integer, or two of them, [Nx Ny].")
    if max(n) > _MOST:
        raise _err("binscatter: at most %d bins in each direction are possible." % _MOST)
    return _p._colvec(n if len(n) == 2 else n * 2)


def _limits(v, name):
    e = _p._vec(v) if _numeric(v) else []
    if len(e) != 2 or not (math.isfinite(e[0]) and math.isfinite(e[1]) and e[0] < e[1]):
        raise _err("binscatter: %s must be two finite, increasing numbers." % name)
    return _p._colvec(e)


def _auto_limits(v, name, inside):
    """the data's smallest and largest value; inside: which points the other direction's limits leave, or None"""
    if not np.isfinite(v).all():
        raise _err("binscatter: %sData has values that are NaN or infinite: set %sLimits." % (name, name))
    lo, hi = float(v.min()), float(v.max())
    if inside is not None:
        w = v[inside]
        # (the pages don't say whether the points outside count here)
        if w.size == 0 or float(w.min()) != lo or float(w.max()) != hi:
            raise _err("binscatter: the other limits leave out points at the ends of %sData: set %sLimits too." % (name, name))
    if lo == hi:
        raise _err("binscatter: all values of %sData are equal: set %sLimits." % (name, name))
    return _p._colvec([lo, hi])


def _mode(v, name):
    t = _text(v).lower() if _istext(v) else ""
    if t not in ("auto", "manual"):
        raise _err("binscatter: %s must be 'auto' or 'manual'." % name)
    return t


class _Props(dict):
    """a Binscatter's properties.  A zoom (axes limits that were set) makes MATLAB bin again, into a number of bins its
    pages only call approximate: the bins can't be read then"""

    def __init__(self, owner, d):
        dict.__init__(self, d)
        self.owner = owner

    def __getitem__(self, k):
        if k in ("Values", "XBinEdges", "YBinEdges"):
            ax = self.owner.parent
            if ax is not None and any(_text(ax.props[m]) != "auto" for m in ("XLimMode", "YLimMode")):
                raise _err("binscatter: %s is not supported while the axes' limits are set: MATLAB then chooses other bins." % k)
        return dict.__getitem__(self, k)


class Binscatter(_p.GObj):
    """the chart object.  Its tiles are drawn by a patch beside it in the axes, with a hidden handle"""
    _mclass = "matlab.graphics.chart.primitive.Binscatter"
    TYPE = "binscatter"
    tiles = None

    def __init__(self, ax, props):
        _p.GObj.__init__(self, ax)
        self.props = _Props(self, self.props)
        self.props.update(props)
        self.tiles = _p.Patch(ax, HandleVisibility=_m.Char("off"), EdgeColor=_m.Char("none"), FaceColor=_m.Char("flat"))
        self.paint()

    def saved(self):
        return {**self.__dict__, "props": dict(dict.items(self.props))}

    def copied(self):
        self.props = _Props(self, dict(dict.items(self.props)))

    def defaults(self):
        none = np.zeros((0, 0))
        return {"NumBins": none, "XBinEdges": none, "YBinEdges": none, "Values": none, "XLimits": none, "YLimits": none,
                "FaceAlpha": 1.0, "NumBinsMode": _m.Char("auto"), "XLimitsMode": _m.Char("auto"), "YLimitsMode": _m.Char("auto"),
                "ShowEmptyBins": _m.Char("off"), "FaceColor": _m.Char("flat"), "FaceColorMode": _m.Char("auto"),
                "XData": none, "YData": none, "DisplayName": _m.Char("")}

    def set_prop(self, k, value):
        new = _changed(dict(self.props), k, value)
        self.props.update(new)
        self.paint()

    def paint(self):
        """the patch: a face for each bin shown"""
        get = lambda k: dict.__getitem__(self.props, k)
        ex, ey = np.array(_p._vec(get("XBinEdges"))), np.array(_p._vec(get("YBinEdges")))
        V = _m._mat(get("Values"))
        ny = len(ey)
        i, j = np.nonzero(np.ones(V.shape) if _text(get("ShowEmptyBins")) == "on" else V)
        at = i * ny + j + 1.0
        t = self.tiles.props
        some = len(i) > 0
        none = np.zeros((0, 0))
        t["Vertices"] = _m._unmat(np.column_stack([np.repeat(ex, ny), np.tile(ey, len(ex))])) if some else none
        t["Faces"] = _m._unmat(np.column_stack([at, at + ny, at + ny + 1, at + 1])) if some else none
        t["FaceVertexCData"] = _m._unmat(V[i, j].reshape((-1, 1))) if some else none
        for k in ("XData", "YData", "ZData"):
            t[k] = none
        self.tiles._sync_xyz()
        for k in ("FaceColor", "FaceAlpha", "Visible"):
            t[k] = get(k)
        self.touch()

    def extent(self, axis):
        # (the limits, so that the axes have room for the empty bins as well)
        return tuple(_p._vec(self.props[axis.upper() + "Limits"])) if axis in ("x", "y") else None

    def set_parent(self, new):
        _p.GObj.set_parent(self, new)
        self.tiles.set_parent(new)

    def delete(self):
        self.tiles.delete()
        _p.GObj.delete(self)


def _changed(p, k, value):
    """what setting property k to value changes, of the properties p: {name: value}; an error changes nothing"""
    if k in ("Values", "XBinEdges", "YBinEdges"):
        raise _err("The '%s' property is read-only." % k, "MATLAB:class:SetProhibited")
    if k == "FaceAlpha":
        if _istext(value) and _text(value).lower() == "flat":
            raise _err("binscatter: FaceAlpha 'flat' is not supported yet; use a number from 0 to 1.")
        if not _numeric(value) or _numel(value) != 1 or not 0 <= _p._f(value) <= 1:
            raise _err("binscatter: FaceAlpha must be a number from 0 to 1.")
        return {k: float(_p._f(value))}
    if k == "FaceColor":
        if _istext(value):
            if _text(value).lower() not in ("flat", "none"):
                value = _p._rgb_value(_p._color(value))
        else:
            c = _p._vec(value) if _numeric(value) else []
            if len(c) != 3 or not all(0 <= t <= 1 for t in c):
                raise _err("binscatter: FaceColor must be a color, 'flat' or 'none'.")
        return {k: value, "FaceColorMode": _m.Char("manual")}
    if k == "FaceColorMode":
        t = _mode(value, k)
        return {k: _m.Char(t), **({"FaceColor": _m.Char("flat")} if t == "auto" else {})}
    new = {k: value}
    if k == "NumBins":
        new = {k: _bins(value), "NumBinsMode": _m.Char("manual")}
    elif k == "NumBinsMode":
        new = {k: _m.Char(_mode(value, k))}
    elif k in ("XLimits", "YLimits"):
        new = {k: _limits(value, k), k + "Mode": _m.Char("manual")}
    elif k in ("XLimitsMode", "YLimitsMode"):
        new = {k: _m.Char(_mode(value, k))}
    elif k in ("XData", "YData"):
        new = {k: _data(value, k)}
    else:
        return new
    return {**new, **_binned({**p, **new})}


def _binned(p):
    """the limits, edges and counts that the properties p give"""
    if _text(p["NumBinsMode"]) == "auto":
        raise _err("binscatter: the automatic number of bins is not supported yet; give it, as in binscatter(x, y, [30 30]).")
    data = [_floats(p[c + "Data"]) for c in "XY"]
    if data[0].size != data[1].size:
        raise _err("binscatter: x and y must have the same length.")
    held = [_p._vec(p[c + "Limits"]) if _text(p[c + "LimitsMode"]) == "manual" else None for c in "XY"]
    inside = [None if l is None else (v >= l[0]) & (v <= l[1]) for v, l in zip(data, held)]
    out = {}
    edges = []
    keep = np.ones(data[0].size, dtype=bool)
    for i, c in enumerate("XY"):
        lim = held[i]
        if lim is None:
            out[c + "Limits"] = _auto_limits(data[i], c, inside[1 - i])
            lim = _p._vec(out[c + "Limits"])
        else:
            keep = keep & inside[i]
        e = _p._hist_edges(None, int(_p._vec(p["NumBins"])[i]), limits=lim, name="binscatter")
        edges.append(np.array(e))
        out[c + "BinEdges"] = _p._colvec(e)
    n = [len(e) - 1 for e in edges]
    # (the last edge at most v; the upper limit itself is in the last bin)
    at = [np.minimum(np.searchsorted(e, v[keep], side="right") - 1, k - 1) for e, v, k in zip(edges, data, n)]
    out["Values"] = _m._unmat(np.bincount(at[0] * n[1] + at[1], minlength=n[0] * n[1]).astype(float).reshape((n[0], n[1])))
    return out


@bi("binscatter")
def binscatter_(nargout, *args):
    """binscatter(x, y, N), with an axes first and Name, Value pairs last: the points counted in a grid of colored tiles"""
    args = list(args)
    ax = None
    if args and isinstance(args[0], _p.Axes):
        args[0].check_valid()
        ax = args.pop(0)
    if len(args) < 2:
        raise _m.missing_arg()
    x, y = _data(args[0], "x"), _data(args[1], "y")
    if _numel(x) != _numel(y):
        raise _err("binscatter: x and y must have the same length.")
    rest = args[2:]
    p = Binscatter.defaults(None)
    p.update(XData=x, YData=y)
    if rest and not _istext(rest[0]):
        p.update(NumBins=_bins(rest.pop(0)), NumBinsMode=_m.Char("manual"))
    if len(rest) % 2 or not all(_istext(t) for t in rest[::2]):
        raise _err("binscatter: properties are given as pairs of a name and a value.")
    own = {k.lower(): k for k in p}
    later = {}
    for name, v in zip(rest[::2], rest[1::2]):
        k = own.get(_text(name).lower())
        if _text(name).lower() == "parent":
            if not isinstance(v, _p.Axes):
                raise _err("binscatter: Parent must be an axes.")
            v.check_valid()
            ax = v
        elif k is None:
            if _text(name).lower() not in ("tag", "userdata", "visible", "handlevisibility", "createfcn", "deletefcn"):
                raise _err("binscatter: there is no property '%s' here." % _text(name))
            later[_text(name)] = v
        elif k in ("XData", "YData") or k.endswith("Mode"):
            raise _err("binscatter: %s can't be given here." % k)
        elif k == "NumBins":
            p.update(NumBins=_bins(v), NumBinsMode=_m.Char("manual"))
        elif k in ("XLimits", "YLimits"):
            p.update({k: _limits(v, k), k + "Mode": _m.Char("manual")})
        elif k == "ShowEmptyBins":
            p[k] = _p._converted(_Defaults, k, v)
        else:
            p.update(_changed(p, k, v))
    p.update(_binned(p))
    if ax is None:
        ax = _p.gca()
    ax.newplot()
    h = Binscatter(ax, p)
    _p._make(h, later)
    if ax.colorbar is None:
        _p.call("colorbar", 0, [ax])
    return h if nargout else _m.NOVAL


class _Defaults:
    """(what _converted asks an object: its defaults)"""
    @staticmethod
    def defaults():
        return Binscatter.defaults(None)
