"""fontname and fontsize: the font of every text in a graphics object (lib/_matlab_plot.py draws it)."""

import math

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err
from _matlab_fn import bi

# (the units fontsize takes, and a length of 1 in points: a pixel is 1/96 inch, as the axes' FontUnits page has it)
_UNITS = {"points": 1.0, "pixels": 72 / 96, "inches": 72.0, "centimeters": 72 / 2.54}


# (annotations with text: graphics_annotation.py)
_SHAPES = ("textboxshape", "textarrowshape")


def _texts(objs):
    """the objects with text among objs and in them, each once"""
    out, seen, todo = [], set(), list(objs)[::-1]
    while todo:
        o = todo.pop()
        if o is None or id(o) in seen or not o.valid:
            continue
        seen.add(id(o))
        more = []
        if isinstance(o, _p.Axes):
            # (a heatmap's title and labels have no size of their own: 110% of the chart's, its page says)
            more = [] if o.TYPE == "heatmap" else o.own_texts() + [o.legend, o.colorbar, o.__dict__.get("bubble_legend")]
            # (the other side of axes with two y-axes, and the second axes of a Pareto chart)
            more += o.unseen() + [o.__dict__.get("right_axes")]
        elif isinstance(o, _p.TiledLayout):
            more = [o.title, o.subtitle, o.xlabel, o.ylabel]
        elif isinstance(o, _p.Figure):
            more = [o.__dict__.get("suptitle"), o.__dict__.get("annotations")]
        elif isinstance(o, _p.AxesPart):
            more = [o.get_prop("Title" if isinstance(o, _p.Legend) else "Label")]
        if isinstance(o, (_p.Axes, _p.AxesPart, _p.Text, _p.ConstantLine)) or type(o) is _p.Bar or o.TYPE in _SHAPES:
            out.append(o)
        todo += (more + o.children)[::-1]
    return out


def _split(name, args, nargout):
    """(the objects with text the call is for, its other arguments): those of the first argument, else the current
    figure's"""
    if nargout > 0:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    args = list(args)
    if not (args and isinstance(args[0], (_m.HandleObj, _m.HandleArr))):
        return None, args
    objs = _m._handles(args.pop(0))
    for o in objs:
        if not isinstance(o, _p.GObj) or isinstance(o, _p.Root):
            raise _err("%s: the first argument must be a figure, axes or other graphics object, or an array of them." % name)
        o.check_valid()
    return objs, args


def _word(v):
    """v's text in lower case, None when it isn't one text"""
    return _m._text(v).lower() if type(v) is _m.Str or type(v) is _m.Char and _m._dims(v)[0] == 1 else None


def _drop(o, low):
    for k in [k for k in o.props if k.lower() == low]:
        del o.props[k]


def _set_default(o, low):
    """the default for o's property low set on an ancestor (DefaultTextFontSize), or None"""
    p = o
    while p is not None:
        if (o.TYPE, low) in getattr(p, "defaults_set", {}):
            return _m.cp(p.defaults_set[(o.TYPE, low)][1])
        p = p.parent if p.parent is not None or p is _p._root else _p._root
    return None


@bi("fontname")
def fontname_(nargout, *args):
    """fontname(name), fontname("default"), fontname(obj, ...): the FontName of all text in obj, or the current figure"""
    objs, args = _split("fontname", args, nargout)
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    w = _word(args[0])
    if w is None or not w.strip():
        raise _err("fontname: the font name must be a character vector or a string scalar, and not empty.")
    name = _m._text(args[0]).strip()
    if w != "default" and not _p._mtex.is_font(name):
        raise _err("fontname: '%s' is not supported as a font name in Sagebrush: letters, digits, spaces, '-' and '_' only, at most 64." % name)
    for o in _texts([_p.gcf()] if objs is None else objs):
        v = _m.Char(name)
        if w == "default":
            if hasattr(o, "usual_font"):
                o.usual_font("FontName")
            else:
                _drop(o, "fontname")
            v = _set_default(o, "fontname")
        if v is not None:
            o.mset("FontName", v)
        o.touch()
    return _m.NOVAL


def _number(v, what):
    """v as a float: a positive finite real number of a numeric class"""
    ok = _m._isnumlike(v) and not _m._istext(v) and _m._numel(v) == 1 and _m.class_(v) != "logical" and _m._arr(v).dtype.kind != "c"
    x = float(_m._scalar(v)) if ok else math.nan
    if not (math.isfinite(x) and x > 0):
        raise _err("fontsize: %s must be a positive, finite numeric scalar." % what)
    return x


def _now(o):
    """o's font size, in its units: its FontSize; for one that follows its axes (Axes page), 110% of the axes' for a title or
    label and 90% for a legend or colorbar"""
    ax = _p._font_from(o)
    size = lambda h: _p._f(h.props.get("FontSize", getattr(h, "USUAL_SIZE", 10.0)))
    if ax is None:
        return size(o)
    if isinstance(o, _p.AxesPart):
        # (in points, whatever the axes' units)
        return size(ax) * 9 / 10 if ax.font[0] == "usual" else _p._points(o, 9.0)
    return size(ax) * 11 / 10


def _has_units(o):
    return isinstance(o, (_p.Axes, _p.Text)) and getattr(o, "FONT_UNITS", True) or o.TYPE in _SHAPES


def _scale(texts, s):
    # (every size read before the first is set: a title's can come from its axes')
    new = []
    for o in texts:
        v = _now(o) * s
        if not (math.isfinite(v) and v > 0):
            raise _err("fontsize: the scaled font size is out of range.")
        ax = _p._font_from(o)
        new.append((o, v, _p._font_of(o), ax.props.get("FontUnits") if ax is not None and _has_units(o) else None))
    for o, v, (kind, f), units in new:
        if units is not None:
            o.mset("FontUnits", _m.cp(units))
        o.mset("FontSize", v)
        # (drawn s times as large as before)
        o.font = (kind, f * s)


def _reset(o):
    if hasattr(o, "usual_font"):
        o.usual_font("FontSize")
        o.font = _p.GObj.font
        v = _set_default(o, "fontsize")
        if v is not None:
            o.mset("FontSize", v)
        return
    _drop(o, "fontunits")
    _drop(o, "fontsize")
    usual, v = o.defaults().get("FontSize"), _set_default(o, "fontsize")
    if usual is not None:
        o.props["FontSize"] = usual
    if v is not None:
        o.mset("FontSize", v)
    if v is None or isinstance(o, _p.Text):
        o.font = _p.GObj.font
    o.touch()


@bi("fontsize")
def fontsize_(nargout, *args):
    """fontsize(size, units), fontsize("increase"), ("decrease"), ("default"), fontsize(scale=s), fontsize(obj, ...): the
    FontSize, and the FontUnits where there are any, of all text in obj, or the current figure"""
    objs, args = _split("fontsize", args, nargout)
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    texts = lambda: _texts([_p.gcf()] if objs is None else objs)
    w = _word(args[0])
    if w is not None:
        if w == "scale" and len(args) == 2:
            _scale(texts(), _number(args[1], "the scale factor"))
        elif w in ("increase", "decrease") and len(args) == 1:
            _scale(texts(), 1.1 if w == "increase" else 0.9)
        elif w == "default" and len(args) == 1:
            for o in texts():
                _reset(o)
        else:
            raise _err("fontsize: give a size and its units, \"increase\", \"decrease\", \"default\" or scale=factor.")
        return _m.NOVAL
    size = _number(args[0], "the font size")
    if len(args) < 2:
        raise _err("fontsize: a size needs its units: \"points\", \"pixels\", \"inches\" or \"centimeters\".", "MATLAB:minrhs")
    units = _word(args[1])
    if units not in _UNITS:
        raise _err("fontsize: the units must be \"points\", \"pixels\", \"inches\" or \"centimeters\".")
    for o in texts():
        if _has_units(o):
            o.mset("FontUnits", _m.Char(units))
            o.mset("FontSize", size)
        else:
            # (these have no FontUnits: their FontSize is in points)
            o.mset("FontSize", size * _UNITS[units])
            o.font = ("points", size * _p._FONT_UNITS[units])
    return _m.NOVAL
