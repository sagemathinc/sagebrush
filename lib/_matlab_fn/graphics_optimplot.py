"""optimplotx and optimplotfval, the plot functions the PlotFcns option of fminbnd, fminsearch and fzero names
(lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

What they draw, with which titles and labels, is what MathWorks' pages on plot functions say and what the
descriptions of their figures state: bars of the current point; the function value at each iteration as a scatter
plot, the latest value in the title (filled markers are our own choice).  They draw in the current axes, which the solver chooses (lib/_matlab_funfun.py).
"""

import numpy as np

import _matlab as _m
from _matlab import _err
from _matlab_fn import bs


def _numbers(v, what):
    """v's elements as floats, column-major; v must be real numbers"""
    if _m._istext(v) or not _m._isnumlike(v) or type(v) is _m.Sparse:
        raise _err("%s must be numeric." % what)
    a = _m._arr(v)
    if np.iscomplexobj(a) and np.any(a.imag != 0):
        raise _err("%s must be real." % what)
    return [float(x) for x in a.real.reshape(-1)]


def _field(name, values, field):
    if type(values) is not _m.Struct or _m._numel(values) != 1:
        raise _err("%s: optimValues must be a scalar structure." % name)
    v = _numbers(values.a[0].get(field, _m.Char("")), "%s: optimValues.%s" % (name, field))
    if len(v) != 1:
        raise _err("%s: optimValues.%s must be a scalar." % (name, field))
    return v[0]


def _drawing(name, state):
    """whether a call with this state draws: 'iter' does.  'init' comes before the first iteration, 'interrupt' within
    one, and 'done' repeats the last point"""
    s = _m._text(state).lower() if _m._istext(state) else ""
    if s not in ("init", "iter", "interrupt", "done"):
        raise _err("%s: the state must be 'init', 'iter', 'interrupt' or 'done'." % name)
    return s == "iter"


def _earlier(p, cls, tag):
    """the object that this function drew in the current axes at an earlier iteration, or None"""
    return next((c for c in p.gca().children if type(c) is cls and c.valid and _m._text(c.props["Tag"]) == tag), None)


def _labels(p, title, x, y):
    for f, t in (("title", title), ("xlabel", x), ("ylabel", y)):
        p.call(f, 0, [_m.Char(t)])


def _g(v):
    return "%g" % v if np.isfinite(v) else _m._special(v)


@bs("optimplotx")
def optimplotx_(x, optimValues, state):
    """stop = optimplotx(x, optimValues, state): a bar for each element of the current point x; stop is false"""
    if _drawing("optimplotx", state):
        p = _m._plot_module()
        v = p._colvec(_numbers(x, "optimplotx: x"))
        b = _earlier(p, p.Bar, "optimplotx")
        if b is not None and _m._numel(b.props["YData"]) == _m._numel(v):
            b.mset("YData", v)
        else:
            p.call("bar", 1, [v, _m.Char("Tag"), _m.Char("optimplotx")])
            _labels(p, "Current Point", "Variable number", "Current point")
    return False


@bs("optimplotfval")
def optimplotfval_(x, optimValues, state):
    """stop = optimplotfval(x, optimValues, state): the function value at each iteration, a point added at each call
    (iteration 0 starts a new plot), the latest one in the title; stop is false"""
    if _drawing("optimplotfval", state):
        it = _field("optimplotfval", optimValues, "iteration")
        fval = _field("optimplotfval", optimValues, "fval")
        p = _m._plot_module()
        s = _earlier(p, p.Scatter, "optimplotfval") if it > 0 else None
        title = "Current Function Value: " + _g(fval)
        if s is not None:
            for k, v in (("XData", it), ("YData", fval)):
                s.mset(k, np.append(s.props[k], [[v]], axis=0))
            p.call("title", 0, [_m.Char(title)])
        else:
            p.call("scatter", 1, [it, fval, _m.Char("filled"), _m.Char("Tag"), _m.Char("optimplotfval")])
            _labels(p, title, "Iteration", "Function value")
    return False
