"""Transparency: alpha, alim, alphamap.  How alpha data become opacities is lib/_matlab_plot.py's _alphas."""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab_fn import bi


def _error(text, *id):
    return _m._err(text, *id)


@bi("alim")
def alim_(nargout, *args):
    """the axes' alpha limits: read, set to [amin amax], or their mode"""
    ax, args = (args[0], args[1:]) if args and isinstance(args[0], _p.Axes) else (_p.gca(), args)
    ax.check_valid()
    if len(args) > 1:
        raise _error("Too many input arguments.", "MATLAB:maxrhs")
    if not args:
        return _m.cp(ax.mget("ALim"))
    word = _m._text(args[0]).lower() if _m._istext(args[0]) else None
    if word == "mode":
        return ax.mget("ALimMode")
    if word is not None and word not in ("auto", "manual"):
        raise _error("alim: the word is 'mode', 'auto' or 'manual'.")
    if nargout:
        raise _error("alim returns nothing when it sets the limits.", "MATLAB:maxlhs")
    ax.mset("ALim" if word is None else "ALimMode", args[0])
    return _m.NOVAL


def _row(v):
    return _p._colvec([min(1.0, max(0.0, t)) for t in v])


@bi("alphamap")
def alphamap_(nargout, *args):
    """the alphamap of the figure or axes: read, set to a vector, or made or changed by a word"""
    args = list(args)
    at = args.pop(0) if args and isinstance(args[0], (_p.Figure, _p.Axes)) else _p.gcf()
    at.check_valid()
    now = at.mget("Alphamap")
    if not args:
        return _m.cp(now)
    if len(args) > 2:
        raise _error("Too many input arguments.", "MATLAB:maxrhs")
    if not _m._istext(args[0]):
        if len(args) > 1:
            raise _error("alphamap: a second argument goes with a word only.")
        if nargout:
            raise _error("alphamap returns nothing when it sets the alphamap.", "MATLAB:maxlhs")
        new = args[0]
    else:
        word = _m._text(args[0]).lower()
        v = _p._vec(now)
        x = None
        if len(args) > 1:
            x = args[1]
            if _m._istext(x):
                # (command syntax: alphamap vup 16)
                try:
                    x = float(_m._text(x))
                except ValueError:
                    x = math.nan
            else:
                x = float(_m._farr(x).reshape(-1)[0]) if _m._isnumlike(x) and _m._numel(x) == 1 and _m._farr(x).dtype.kind != "c" else math.nan
        if word in ("rampup", "rampdown", "vup", "vdown"):
            n = len(v) if x is None else x
            if not (math.isfinite(n) and n >= 1 and n == int(n)):
                raise _error("alphamap: the length must be a positive whole number.")
            n = int(n)
            # (linear from end to end; vup is 1 at the middle, both middle elements of an even number)
            top = max(1, (n - 1) // 2 if word.startswith("v") else n - 1)
            k = np.arange(n, dtype=float)
            r = (np.minimum(k, n - 1 - k) if word.startswith("v") else k) / top
            if n <= 2 and word.startswith("v") or n == 1:
                r = np.ones(n)
            new = _row((1 - r if word in ("rampdown", "vdown") else r).tolist())
        elif word in ("increase", "decrease"):
            if x is not None and not math.isfinite(x):
                raise _error("alphamap: the change must be a finite number.")
            d = 0.1 if x is None else x
            new = _row([t + d if word == "increase" else t - d for t in v])
        elif word == "default":
            if x is not None:
                raise _error("alphamap: 'default' takes no number.")
            new = _p._colvec([k / 63 for k in range(64)])
        elif word == "spin":
            raise _error("alphamap: 'spin' is not supported in Sagebrush: which way it turns is not documented.")
        else:
            raise _error("alphamap: unknown word '%s'." % _m._text(args[0]))
        if nargout:
            # (the new one, nothing set)
            return new
    at.mset("Alphamap", new)
    if isinstance(at, _p.Figure):
        # (its axes use it, those with one of their own too)
        for ax in at.axes():
            ax.props["Alphamap"] = None
    return _m.NOVAL


# the properties with an object's face opacity (none: an image, whose AlphaData is it)
_FACES = ((_p.Scatter, ("MarkerFaceAlpha", "MarkerEdgeAlpha")), ((_p.Area, _p.Bar, _p.Surface, _p.Patch), ("FaceAlpha",)), (_p.Image, ()))


def _names(c):
    """the properties with c's face opacity, None for an object alpha has no effect on"""
    if c.TYPE in ("binscatter", "histogram2"):
        return ("FaceAlpha",)
    return next((n for k, n in _FACES if isinstance(c, k)), None)


def _points(c):
    """a coordinate of a scatter plot's points, on whatever kind of axes"""
    return next(c.props[k] for k in ("XData", "LatitudeData", "RData") if k in c.props)


def _shaped(c, A):
    """alpha data A given for c, checked: of the size of its color data, points, faces or vertices"""
    if isinstance(c, _p.Scatter):
        ok = _m._isvec(A) and _m._numel(A) == _m._numel(_points(c))
    elif isinstance(c, _p.Patch):
        ok = _m._isvec(A) and _m._numel(A) in (_m._dims(c.props["Faces"])[0], _m._dims(c.props["Vertices"])[0])
    else:
        ok = list(_m._dims(A)) == list(_m._dims(c.props["ZData" if isinstance(c, _p.Surface) else "CData"])[:2])
    if not ok:
        raise _error("alpha: the alpha data must have the size of the object's color data.")
    return _m.cp(A)


def _data(c, word):
    """the alpha data that word ('x', 'y', 'z', 'color', 'rand') means for c; None: no effect"""
    if isinstance(c, _p.Image):
        if word in "xyz":
            return None
        size = _m._dims(c.props["CData"])[:2]
        v = c.props["CData"]
    elif isinstance(c, _p.Surface):
        size = _m._dims(c.props["ZData"])
        if word in ("x", "y"):
            grid = _p._grid_xy(c.props["XData"], c.props["YData"], *size)
            return _m._unmat(np.array(grid["xy".index(word)], dtype=float).reshape(size))
        v = c.props["ZData" if word == "z" else "CData"]
        if word == "color" and not _m._numel(v):
            v = c.props["ZData"]
    elif isinstance(c, _p.Patch):
        V = np.asarray(_m._mat(c.props["Vertices"]), dtype=float)
        size = (V.shape[0], 1)
        if word in ("x", "y", "z"):
            k = "xyz".index(word)
            if V.ndim != 2 or V.shape[1] <= k:
                raise _error("alpha: the patch has no %s data." % word)
            return _m._unmat(V[:, k:k + 1].copy())
        v = c.props["FaceVertexCData"]
    elif word in ("x", "y", "z") and "XData" not in c.props:
        raise _error("alpha: '%s' is for plots with XData, YData and ZData, which a %s isn't." % (word, c.TYPE))
    else:
        size = _m._dims(_points(c))
        v = c.props[{"x": "XData", "y": "YData", "z": "ZData"}.get(word, "CData")]
    if word == "rand":
        return _m._B["rand"].call(1, [float(t) for t in size])
    return _shaped(c, v)


@bi("alpha")
def alpha_(nargout, *args):
    """alpha value, alpha data, alpha facealpha, alpha mapping, for the objects of an axes or those given"""
    args = list(args)
    if nargout:
        raise _error("alpha returns nothing.", "MATLAB:maxlhs")
    given = bool(args) and isinstance(args[0], (_p.GObj, _m.HandleArr)) and not isinstance(args[0], _p.Axes)
    chart = args[0] if args and isinstance(args[0], _p.Axes) else None if given else _p.gca()
    if chart is not None and chart.TYPE in ("piechart", "donutchart", "bubblecloud"):
        raise _error("alpha does not work with a %s: it is a chart of its own, without an axes. Set its FaceAlpha." % chart.TYPE)
    if given:
        objs = _m._handles(args.pop(0))
    elif args and isinstance(args[0], _p.Axes):
        args[0].check_valid()
        objs = list(args.pop(0).kids("c"))
    else:
        objs = list(_p.gca().kids("c"))
    for o in objs:
        if not isinstance(o, _p.GObj):
            raise _error("alpha: the objects must be graphics objects.")
        o.check_valid()
    if len(args) != 1:
        raise _error("Not enough input arguments." if not args else "Too many input arguments.", "MATLAB:minrhs" if not args else "MATLAB:maxrhs")
    v = args[0]
    word = value = None
    if _m._istext(v):
        word = _m._text(v).lower()
        value = {"clear": 0.0, "opaque": 1.0}.get(word)
        if value is None:
            try:
                value = float(word)
            except ValueError:
                pass
    elif not _m._isnumlike(v) or _m._farr(v).dtype.kind == "c" or not _m._numel(v):
        raise _error("alpha: the transparency must be a word or real numbers.")
    elif _m._numel(v) == 1:
        value = float(_m._farr(v).reshape(-1)[0])
    if value is not None and not 0 <= value <= 1:
        raise _error("alpha: the transparency must be from 0 to 1.")
    faces = {"flat": "flat", "interp": "interp", "texture": "texturemap"}
    if value is None and word is not None and word not in faces and word not in ("x", "y", "z", "color", "rand", "scaled", "direct", "none"):
        raise _error("alpha: unknown word '%s'." % _m._text(v))
    # (every change is worked out before the first is made: a refused call changes nothing)
    changes = []
    # (a binned scatter plot's tiles follow the plot's own FaceAlpha)
    tiles = [c.tiles for c in objs if c.TYPE == "binscatter"]
    for c in objs:
        names = _names(c)
        if names is None or any(c is t for t in tiles):
            continue
        if value is None and hasattr(c, "draw_bubbles"):
            raise _error("alpha of a bubble chart is supported in Sagebrush only with one number: MATLAB's documentation of alpha doesn't name bubble "
                         "charts. Set the chart's AlphaData, and its MarkerFaceAlpha and MarkerEdgeAlpha to 'flat'.")
        if value is None and c.TYPE == "polygon":
            raise _error("alpha of a polyshape's plot is supported in Sagebrush only with one number: its FaceAlpha is one for all of it.")
        if value is None and c.TYPE == "binscatter":
            if word == "flat":
                raise _error("alpha flat is not supported for a binned scatter plot in Sagebrush yet; use a number from 0 to 1.")
            if word == "rand":
                # (one for all its tiles; the other words, and data, have no effect: alpha's page)
                changes.append((c, {"FaceAlpha": _m._B["rand"].call(1, [])}))
            continue
        by_data = isinstance(c, (_p.Scatter, _p.Surface, _p.Patch, _p.Image))
        if value is not None:
            new = {n: value for n in names or ("AlphaData",)}
            if not names:
                # (one opacity for the whole image)
                new["AlphaDataMapping"] = _m.Char("none")
        elif not by_data:
            continue
        elif word in ("scaled", "direct", "none"):
            new = {"AlphaDataMapping": _m.Char(word)}
        elif word in faces:
            if not names or isinstance(c, _p.Scatter) and word != "flat" or isinstance(c, _p.Patch) and word == "texture":
                continue
            new = {n: _m.Char(faces[word]) for n in names}
        else:
            D = _data(c, word) if word is not None else _shaped(c, v)
            if D is None:
                continue
            new = {n: _m.Char("flat") for n in names}
            new[_p._alpha_name(c)] = D
        changes.append((c, new))
    for c, new in changes:
        if c.TYPE == "binscatter":
            c.mset("FaceAlpha", new["FaceAlpha"])
            continue
        c.props.update(new)
        c.touch()
    return _m.NOVAL
