"""Lines drawn as steps by drawstyle= (plot's, and Line2D.set_drawstyle), as matplotlib's step draws them. Imported when
a draw style is given."""
_STYLES = ("default", "steps-mid", "steps-pre", "steps-post", "steps")


def _checked(style):
    if style is None:
        style = "default"
    if not isinstance(style, str) or style not in _STYLES:
        raise ValueError("%r is not a valid value for drawstyle. Supported values are %s"
                         % (style, ", ".join(map(repr, _STYLES))))
    return style


def drawstyle(kw):
    """the draw style taken out of plot's keywords, checked when the lines are made; None for matplotlib's default"""
    if "drawstyle" in kw and "ds" in kw:
        raise TypeError("Got both 'drawstyle' and 'ds', which are aliases of one another")
    style = _checked(kw.pop("ds") if "ds" in kw else kw.pop("drawstyle"))
    return None if style == "default" else style


def _where(style):
    return style[6:] or "pre"


def plot(ax, groups, style, kw):
    """plot's groups of (x, y, format), checked, each drawn as steps"""
    from matplotlib.pyplot import _plot_shape
    out = []
    for x, y, fmt in groups:
        if x is None:
            x = list(range((_plot_shape(y) or (1,))[0]))
        out += ax.step(x, y, *([] if fmt is None else [fmt]), where=_where(style), **kw)
    for line in out:
        line._spec()["drawstyle"] = style
    # (no line made: the axes autoscale from nothing, as plot's)
    return out or ax.plot(scalex=kw.get("scalex", True), scaley=kw.get("scaley", True))


def set_drawstyle(line, style):
    from matplotlib.pyplot import _PLACED, _flat, _markevery_pick, _step_vertex
    style, p = _checked(style), line._prim
    x, y = line.get_xdata(_PLACED), line.get_ydata(_PLACED)
    # (the limits stay those of the data, as matplotlib's)
    line._hold_limits()
    p._xgiven, p._ygiven = x, y
    p._step_where = None if style == "default" else _where(style)
    line._spec()["drawstyle"] = style
    if p._step_where is not None:
        line._restep()
        return
    p.xs, p.ys = ([_step_vertex(v) for v in _flat(d)] for d in (x, y))
    # (its markers at its points again; those a markevery keeps, picked)
    p.marker_xs = p.marker_ys = None
    if getattr(p, "_markevery", None) is not None:
        p.marker_xs, p.marker_ys = _markevery_pick(p, p.xs, p.ys)
