"""Axis scales, tick formats and angles, secondary labels, datetick and tightPosition (lib/_matlab_fn/__init__.py: a file
for each area, loaded at its first call).

An axes keeps what has no property of its own in ax.rulers (lib/_matlab_plot.py): for X, Y and Z, "format" (the tick
format as text; labeller gives the labels), "second" (the secondary label), "hidden" (whether it is
hidden), "dates" and "limits" (the ticks and limits datetick chose)."""

import math
import re

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err
from _matlab_fn import bi


def _target(name, args):
    """(axes, the other arguments): one axes object first, or the current axes"""
    args = list(args)
    if args and isinstance(args[0], _m.HandleObj) or args and type(args[0]) is _m.HandleArr:
        ax = args.pop(0)
        if type(ax) is _m.HandleArr and len(ax.a) == 1:
            ax = ax.a[0]
        if not isinstance(ax, _p.Axes):
            raise _err("%s: the target must be one axes object." % name)
        ax.check_valid()
        return ax, args
    return _p.gca(), args


def _word(v):
    return _m._text(v) if _m._istext(v) and (type(v) is not _m.Char or _m._dims(v)[0] <= 1) else None


def _one(name, args, nargout):
    """(axes, the one argument or None) of a function that sets with an argument and answers without"""
    ax, rest = _target(name, args)
    if len(rest) > 1:
        raise _err("%s: too many input arguments." % name, "MATLAB:maxrhs")
    if nargout > (0 if rest else 1):
        raise _err("%s: too many output arguments." % name, "MATLAB:maxlhs")
    return ax, rest[0] if rest else None


# ------------------------------------------------------------------ scales


def _scale(k, nargout, args):
    name = k.lower() + "scale"
    ax, v = _one(name, args, nargout)
    p = k + "Scale"
    if v is None:
        return ax.get_prop(p)
    w = (_word(v) or "").lower()
    if w not in ("linear", "log"):
        raise _err("%s: the scale must be \"linear\" or \"log\"." % name)
    old = ax.props[p]
    ax.props[p] = _m.Char(w)
    try:
        ax.get_prop(k + "TickLabel")
    except _m.MatlabError:
        ax.props[p] = old
        raise
    ax.touch()
    return _m.NOVAL


@bi("xscale")
def xscale_(nargout, *args):
    """xscale(scale), xscale(ax, scale), xs = xscale(ax): the x-axis linear or logarithmic"""
    return _scale("X", nargout, args)


@bi("yscale")
def yscale_(nargout, *args):
    """yscale(scale), yscale(ax, scale), ys = yscale(ax): the y-axis linear or logarithmic"""
    return _scale("Y", nargout, args)


@bi("zscale")
def zscale_(nargout, *args):
    """zscale(scale), zscale(ax, scale), zs = zscale(ax): the z-axis linear or logarithmic"""
    return _scale("Z", nargout, args)


# ------------------------------------------------------------------ angles


def _angle(k, nargout, args):
    ax, v = _one(k.lower() + "tickangle", args, nargout)
    if v is None:
        return ax.get_prop(k + "TickLabelRotation")
    ax.mset(k + "TickLabelRotation", v)
    return _m.NOVAL


@bi("xtickangle")
def xtickangle_(nargout, *args):
    """xtickangle(angle), xtickangle(ax, angle), ang = xtickangle(ax): the x tick labels' angle, degrees counterclockwise"""
    return _angle("X", nargout, args)


@bi("ytickangle")
def ytickangle_(nargout, *args):
    """ytickangle(angle), ytickangle(ax, angle), ang = ytickangle(ax): the y tick labels' angle, degrees counterclockwise"""
    return _angle("Y", nargout, args)


@bi("ztickangle")
def ztickangle_(nargout, *args):
    """ztickangle(angle), ztickangle(ax, angle), ang = ztickangle(ax): the z tick labels' angle, degrees counterclockwise"""
    return _angle("Z", nargout, args)


# ------------------------------------------------------------------ formats

# (the predefined formats and what the pages say each is equivalent to)
_FORMATS = {"usd": "$%,.2f", "eur": "\\x20AC%,.2f", "gbp": "\\x00A3%,.2f", "jpy": "\\x00A5%,d", "degrees": "%g\\x00B0",
            "percentage": "%g%%", "auto": "%g"}
_FORMAT = re.compile(r"((?:[^%]|%%)*)%([-+,]*)([1-9]\d*|)(\.\d+)?([difeg])((?:[^%]|%%)*)", re.DOTALL)


def _literal(name, s):
    if re.search(r"\\x[0-9A-Fa-f]{5}", s):
        raise _err("%s: where the \\x code in '%s' ends isn't clear (more than 4 hexadecimal digits): use the character itself." % (name, s))
    bad = []
    t = _m._escapes(s, bad=bad)
    if bad:
        raise _err("%s: invalid escape in '%s'." % (name, s))
    return t.replace("%%", "%")


_labellers = {}


def labeller(fmt):
    """_labeller of a format that is in use"""
    if fmt not in _labellers:
        _labellers[fmt] = _labeller("tickformat", fmt)
    return _labellers[fmt]


def _labeller(name, fmt):
    """the function from a tick's value to its label in a numeric format"""
    m = _FORMAT.fullmatch(fmt)
    if m is None:
        raise _err("%s: '%s' is not a numeric tick format that Sagebrush supports: one %% with the flags - + , a width, a precision "
                   "and d, i, f, e or g, with text before and after it (date and duration formats need such an axis)." % (name, fmt))
    before, flags, width, prec, conv, after = m.groups()
    before, after = _literal(name, before), _literal(name, after)
    op = "%" + ("+" if "+" in flags else "") + (prec or "") + conv
    width = int(width or 0)

    def label(v):
        s = _m._sprintf(op, [v])
        if "," in flags and "e" not in s:
            d = re.match(r"([-+]?)(\d+)(.*)", s, re.DOTALL)
            if d:
                s = d.group(1) + "{:,}".format(int(d.group(2))) + d.group(3)
        return before + (s.ljust(width) if "-" in flags else s.rjust(width)) + after
    return label


def _tickformat(k, nargout, args):
    name = k.lower() + "tickformat"
    ax, v = _one(name, args, nargout)
    r = ax.rulers[k]
    if v is None:
        return _m.Char(r.get("format", "%g"))
    fmt = _word(v)
    if fmt is None:
        raise _err("%s: the format must be a character vector or a string scalar." % name)
    fmt = _FORMATS.get(fmt, fmt)
    _labeller(name, fmt)  # (an error now for a format that isn't one)
    old = dict(r)
    if fmt == "%g":
        # ('auto', which the page says is this: the axes' own labels)
        r.pop("format", None)
    else:
        r["format"] = fmt
    try:
        for s in _p._ticklabels(ax.get_prop(k + "TickLabel")):
            _p._tex_checked(ax, s, "TickLabelInterpreter")
    except _m.MatlabError:
        ax.rulers[k] = old
        raise
    ax.touch()
    return _m.NOVAL


@bi("xtickformat")
def xtickformat_(nargout, *args):
    """xtickformat(fmt), xtickformat(ax, fmt), fmt = xtickformat(ax): the format of a numeric x-axis' tick labels"""
    return _tickformat("X", nargout, args)


@bi("ytickformat")
def ytickformat_(nargout, *args):
    """ytickformat(fmt), ytickformat(ax, fmt), fmt = ytickformat(ax): the format of a numeric y-axis' tick labels"""
    return _tickformat("Y", nargout, args)


@bi("ztickformat")
def ztickformat_(nargout, *args):
    """ztickformat(fmt), ztickformat(ax, fmt), fmt = ztickformat(ax): the format of a numeric z-axis' tick labels"""
    return _tickformat("Z", nargout, args)


# ------------------------------------------------------------------ secondary labels


def _on(name, v):
    t = _word(v)
    if t is not None:
        t = t.lower()
        if t in ("on", "off"):
            return t == "on"
    elif _m._isnumlike(v) and _m._numel(v) == 1 and _p._f(v) in (0.0, 1.0):
        return _p._f(v) == 1.0
    raise _err("%s: Visible must be \"on\" or \"off\", or true or false." % name)


def _second(k, nargout, args):
    name = k.lower() + "secondarylabel"
    if nargout:
        raise _err("%s: too many output arguments." % name, "MATLAB:maxlhs")
    args = list(args)
    if args and type(args[0]) is _m.HandleArr:
        axes = list(args.pop(0).a)
        for a in axes:
            _target(name, [a])
    else:
        ax, args = _target(name, args)
        axes = [ax]
    if len(args) == 1:
        v = args[0]
        if type(v) is _m.Cell and not all(_word(e) is not None for e in v.a) or type(v) not in (_m.Cell, _m.StrArr) and _word(v) is None:
            raise _err("%s: the label must be a character vector, a string array or a cell array of character vectors." % name)
        if _word(v) == "auto":
            # (automatic: no label here, as Sagebrush writes tick labels in full, without a common exponent)
            new = {"second": "", "hidden": False}
        else:
            new = {"second": _p._text_value(v), "hidden": False}
            _p._tex_checked(None, new["second"])
    elif len(args) == 2 and (_word(args[0]) or "").lower() == "visible":
        new = {"hidden": not _on(name, args[1])}
    else:
        raise _err("%s takes a label, \"auto\", or Visible with its value." % name)
    for ax in axes:
        ax.rulers[k].update(new)
        ax.touch()
    return _m.NOVAL


@bi("xsecondarylabel")
def xsecondarylabel_(nargout, *args):
    """xsecondarylabel(label), ("auto"), (Visible=tf), (ax, ...): the small label at the end of the x-axis"""
    return _second("X", nargout, args)


@bi("ysecondarylabel")
def ysecondarylabel_(nargout, *args):
    """ysecondarylabel(label), ("auto"), (Visible=tf), (ax, ...): the small label at the end of the y-axis"""
    return _second("Y", nargout, args)


@bi("zsecondarylabel")
def zsecondarylabel_(nargout, *args):
    """zsecondarylabel(label), ("auto"), (Visible=tf), (ax, ...): the small label at the end of the z-axis"""
    return _second("Z", nargout, args)


# ------------------------------------------------------------------ dates

_DAY, _MONTH = 86400.0, 28 * 86400.0
# (steps between ticks: (seconds, 0), or (about its seconds, months))
_STEPS = ([(s, 0) for s in (0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30)]
          + [(60.0 * s, 0) for s in (1, 2, 5, 10, 15, 30)] + [(3600.0 * s, 0) for s in (1, 2, 3, 6, 12)] + [(_DAY * s, 0) for s in (1, 2, 7, 14)]
          + [(_MONTH * s, s) for s in (1, 2, 3, 6)] + [(_MONTH * 12 * s, 12 * s) for s in (1, 2, 5, 10, 20, 50, 100, 200, 500, 1000)])
_FINEST = {"millisecond": 0.001, "second": 1.0, "minute": 60.0, "hour": 3600.0, "half": 3600.0, "day": _DAY, "weekday": _DAY, "month": _MONTH,
           "quarter": 3 * _MONTH, "year": 12 * _MONTH}


def _month_start(i):
    """the date number of month i's first day, i counting months from the start of the year 0"""
    import datetime
    if not 12 <= i < 120000:
        raise _err("datetick: the axis must be within the years 1 to 9999; its values are date numbers, as datenum gives them.")
    return float(datetime.date(i // 12, i % 12 + 1, 1).toordinal() + 366)


def _date_ticks(lo, hi, finest):
    """date numbers around [lo, hi], from the last at or before lo to the first at or after hi.  The step is Sagebrush's
    own choice, as its numeric ticks' is: the shortest of _STEPS, no finer than the format shows, with at most 8 of them in
    the range"""
    import datetime
    if not 367 <= lo <= hi < 3652426:
        raise _err("datetick: the axis must be within the years 1 to 9999; its values are date numbers, as datenum gives them.")
    s, months = next((t for t in _STEPS if t[0] >= finest and (hi - lo) * _DAY <= 8.0 * t[0]), _STEPS[-1])
    if months:
        d = datetime.date.fromordinal(int(math.floor(lo)) - 366)
        i, at = (d.year * 12 + d.month - 1) // months, lambda j: _month_start(j * months)
    elif s >= _DAY:
        n = s / _DAY
        i, at = int(math.floor(lo / n)), lambda j: j * n
    else:
        # (counted from lo's day, so that a tick is the double nearest its time)
        day = math.floor(lo)
        i, at = int(math.floor((lo - day) * _DAY / s + 1e-6)), lambda j: day + j * s / _DAY
    out = [at(i)]
    while out[-1] < hi or len(out) < 2:
        i += 1
        out.append(at(i))
    return out


@bi("datetick")
def datetick_(nargout, *args):
    """datetick(tickaxis, dateFormat), with 'keepticks', 'keeplimits' and an axes first: date labels for an axis of date numbers"""
    if nargout:
        raise _err("datetick: too many output arguments.", "MATLAB:maxlhs")
    ax, args = _target("datetick", args)
    keep = set()
    while args and (_word(args[-1]) or "").lower() in ("keeplimits", "keepticks"):
        keep.add(_word(args.pop()).lower())
    k = (_word(args[0]) or "").upper() if args else "X"
    if k not in ("X", "Y", "Z"):
        raise _err("datetick: the axis must be 'x', 'y' or 'z'.")
    if len(args) > 2:
        raise _err("datetick: too many input arguments.", "MATLAB:maxrhs")
    if len(args) < 2 or not _m._numel(args[1]):
        raise _err("datetick without a date format is not supported in Sagebrush (its page doesn't say which it chooses): "
                   "give one, such as datetick('x', 'mmm-yy').")
    if _m._text(ax.props[k + "Scale"]) == "log":
        raise _err("datetick: the %s axis is logarithmic." % k.lower())
    import _matlab_datetime as dt
    fmt = args[1]
    if _m._istext(fmt):
        text = _m._text(fmt)
    else:
        code = _m._real_scalar(fmt, "The date format")
        if code not in range(-1, 32):
            raise _err("datetick: a numbered date format is one from -1 to 31.")
        text = dt._DN_FORMATS[int(code)] if code >= 0 else dt._DN_FORMATS[1]
    fields = [dt._DN_FIELD[key] for key, _ in dt._dn_tokens(text) if key is not None]
    if not fields:
        raise _err("datetick: the format '%s' shows no part of a date." % text)
    r = ax.rulers[k]
    now = _p._vec(ax.get_prop(k + "Tick"))
    lim = _p._vec(ax.get_prop(k + "Lim"))
    new = None
    if "keepticks" in keep:
        at = now
    else:
        if _m._text(ax.props[k + "TickMode"]) == "manual" and r.get("dates") != now:
            raise _err("datetick: the %s axis' ticks were set, and whether they are kept isn't clear without 'keepticks': add it, or "
                       "make them automatic first (%sticks('auto'))." % (k.lower(), k.lower()))
        finest = min(_FINEST[f] for f in fields)
        if "keeplimits" in keep:
            at = [t for t in _date_ticks(lim[0], lim[1], finest) if lim[0] <= t <= lim[1]]
            if not at:
                # (no whole year, month, ... within the limits: a finer step)
                at = [t for t in _date_ticks(lim[0], lim[1], 0.001) if lim[0] <= t <= lim[1]]
        else:
            # (automatic limits, or those datetick set before: from the data, so that a second call doesn't widen them)
            rng = ax.data_range(k) if _m._text(ax.props[k + "LimMode"]) == "auto" or r.get("limits") == lim else None
            at = _date_ticks(*(rng or lim), finest)
            new = [at[0], at[-1]]
    labels = _m.Cell([], (0, 1))
    if at:
        # (a column: a row of three would be a date vector)
        rows = _m._B["datestr"].call(1, [np.array([at]), fmt]).rows()
        labels = _m.Cell([_m.Char(s.rstrip()) for s in rows], (len(rows), 1))
    if new:
        ax.set_prop(k + "Lim", _p._colvec(new))
        r["limits"] = new
    ax.set_prop(k + "Tick", _p._colvec(at) if at else np.zeros((0, 0)))
    ax.set_prop(k + "TickLabel", labels)
    r["dates"] = _p._vec(ax.get_prop(k + "Tick"))
    ax.touch()
    return _m.NOVAL


# ------------------------------------------------------------------ the plotting area


@bi("tightPosition")
def tightposition_(nargout, *args):
    """pos = tightPosition(ax), tightPosition(ax, IncludeLabels=false): the plotting area, [left bottom width height] in the
    axes' Units"""
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if not isinstance(args[0], _m.HandleObj) and type(args[0]) is not _m.HandleArr:
        raise _err("tightPosition: the first argument must be an axes object.")
    ax, rest = _target("tightPosition", args)
    if rest:
        if len(rest) != 2 or (_word(rest[0]) or "").lower() != "includelabels":
            raise _err("tightPosition takes an axes object and IncludeLabels with its value.")
        v = rest[1]
        if _word(v) is not None or not _m._isnumlike(v) or _m._numel(v) != 1 or _p._f(v) not in (0.0, 1.0):
            raise _err("tightPosition: IncludeLabels must be true or false.")
        if _p._f(v):
            raise _err("tightPosition with IncludeLabels=true is not supported in Sagebrush: it needs the size of the drawn text.")
    if ax.is3d():
        raise _err("tightPosition of an axes in a 3-D view is not supported in Sagebrush.")
    shape = None
    if _p._ratio_set(ax, "DataAspectRatio"):
        if not all(_m._text(ax.props[k + "LimMode"]) == "manual" or ax.tight_method(k) for k in "XY"):
            raise _err("tightPosition of an axes with a data aspect ratio (axis equal) and automatic limits is not supported in Sagebrush.")
        if any(_m._text(ax.props[k + "Scale"]) == "log" for k in "XY"):
            raise _err("tightPosition of an axes with a data aspect ratio and a logarithmic axis is not supported in Sagebrush.")
        d = _p._vec(ax.props["DataAspectRatio"])
        x, y = _p._vec(ax.get_prop("XLim")), _p._vec(ax.get_prop("YLim"))
        shape = (x[1] - x[0]) / d[0], (y[1] - y[0]) / d[1]
    elif _p._ratio_set(ax, "PlotBoxAspectRatio"):
        shape = _p._vec(ax.props["PlotBoxAspectRatio"])[:2]
    units, f = _m._text(ax.props["Units"]).lower(), ax.figure()
    if shape is None:
        return _p._colvec(ax.position())
    # (the largest box of that shape on the screen, centred in the axes' position, as the axes is drawn)
    w, h = _p._fig_size(f)
    p = _p._normalized(ax.position(), units, f)
    q = min(p[2] * w / shape[0], p[3] * h / shape[1])
    a, b = q * shape[0] / w, q * shape[1] / h
    return _p._colvec(_p._in_units([p[0] + (p[2] - a) / 2, p[1] + (p[3] - b) / 2, a, b], units, f))
