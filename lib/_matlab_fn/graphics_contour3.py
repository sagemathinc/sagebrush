"""contour3 (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The arguments' rules are those of MathWorks' pages on contour3 and on a contour plot's properties. What neither says in
words, the figures published there show: the view of surf, the axes as tight as the data (z: as Z), and the colors
scaled to the range of the levels, not of Z. The lines and the levels chosen are contour's, lib/_matlab_plot.py."""

import math

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err, _isnumlike, _istext, _text, np
from _matlab_fn import bi

# (properties of a contour plot that would change the picture and aren't modeled: refused, not ignored)
_REFUSED = {"fill", "facecolor", "facealpha", "edgealpha", "levelstep", "textstep", "labelcolor", "labelformat"}
# (the names LineColor has had since R2022b)
_ALIAS = {"edgecolor": "LineColor", "edgecolormode": "LineColorMode"}


def _numbers(v, what):
    """v, checked to be real numbers of a numeric class"""
    if _istext(v) or not _isnumlike(v) or _m.class_(v) in ("logical", "char"):
        raise _err("contour3: %s must be numeric, not %s." % (what, _m.class_(v)))
    if _m._farr(v).dtype.kind == "c":
        raise _err("contour3: %s must be real." % what)
    return v


def _check_z(Z):
    _numbers(Z, "Z")
    d = _m._dims(Z)
    if len(d) != 2 or d[0] < 2 or d[1] < 2:
        raise _err("contour3: Z must be a matrix with at least 2 rows and 2 columns.")
    z = _m._farr(Z).reshape(-1)
    if z.dtype.kind == "f":
        if np.isinf(z).any():
            raise _err("contour3: infinite values in Z are not supported in Sagebrush.")
        z = z[~np.isnan(z)]
    if not z.size or z.min() == z.max():
        raise _err("contour3: Z must have at least two different values.")


def _check_xy(v, name, n, dims):
    """X (or Y): a matrix of Z's size, or a strictly monotonic vector of length n"""
    _numbers(v, name)
    d = _m._dims(v)
    if not (d == dims or _m._isvec(v) and _m._numel(v) == n):
        raise _err("contour3: %s must be a vector of length %d or a matrix of the size of Z." % (name, n))
    a = _m._farr(v).reshape(-1)
    if a.dtype.kind == "f" and not np.isfinite(a).all():
        raise _err("contour3: %s must be finite." % name)
    if d != dims:
        t = a.tolist()
        if not (all(p < q for p, q in zip(t, t[1:])) or all(p > q for p, q in zip(t, t[1:]))):
            raise _err("contour3: a vector %s must be strictly increasing or strictly decreasing." % name)


def _check_levels(v):
    """a whole number of levels, increasing levels, or [k k]"""
    _numbers(v, "levels")
    t = _p._vec(v)
    if not t or not _m._isvec(v) or not all(math.isfinite(x) for x in t):
        raise _err("contour3: levels must be a whole number or a vector of finite levels.")
    if len(t) == 1:
        if t[0] < 1 or t[0] != math.floor(t[0]):
            raise _err("contour3: the number of levels must be a positive whole number; for lines at one level k, give [k k].")
    elif not (len(t) == 2 and t[0] == t[1]) and any(p >= q for p, q in zip(t, t[1:])):
        raise _err("contour3: the levels must be increasing.")


def _spec(text):
    """(color, line style) of a LineSpec, each None when absent: contour3 has no markers, one given is ignored"""
    s, color = text, None
    for w in ("magenta", "yellow", "green", "black", "white", "blue", "cyan", "red"):
        if w in s:
            s, color = s.replace(w, "", 1), _p._NAMED[w]
            break
    c, ls, _ = _p._linespec(s)
    return color or c, ls


class Contour3(_p.Contour):
    """contour3's object: a contour plot whose lines stand at their levels"""

    # (what chose the levels, None or their number; "list" once they are given)
    levels_from = "list"
    _kept = None

    def mget(self, name):
        return _p.Contour.mget(self, _ALIAS.get(name.lower(), name))

    def mset(self, name, value):
        if name.lower() in _REFUSED:
            raise _err("contour3: the property %s is not supported in Sagebrush." % name)
        _p.Contour.mset(self, _ALIAS.get(name.lower(), name), value)

    def get_prop(self, k):
        if k == "ContourMatrix":
            return _p.contour_matrix(self.lines())
        return _p.Contour.get_prop(self, k)

    def set_prop(self, k, value):
        if k == "LineWidth" and _m._real_scalar(value, "LineWidth") <= 0:
            raise _err("LineWidth must be positive.")
        if k == "ZData":
            _check_z(value)
        _p.Contour.set_prop(self, k, value)
        if k == "LevelList":
            self.levels_from = "list"
        elif k == "ZData" and self.levels_from != "list":
            self.props["LevelList"] = _p._colvec(_p._levels(value, self.levels_from))

    def lines(self):
        # (asked for by M, the drawing and the interactive view: found once for the same data)
        key = [self.props[k] for k in ("XData", "YData", "ZData", "LevelList")]
        if self._kept is None or any(a is not b for a, b in zip(self._kept[0], key)):
            self._kept = (key, _p.Contour.lines(self))
        return self._kept[1]

    def extent(self, axis):
        return _p.Line.extent(self, axis)

    def crange(self):
        v = [x for x in _p._vec(self.props["LevelList"]) if math.isfinite(x)]
        return (min(v), max(v)) if v else None

    def _drawn(self, cmap, clim):
        """[(level, xs, ys, color, label)], a label None where the line has none; [] when no line is drawn"""
        lc, ls = self.props["LineColor"], _text(self.props["LineStyle"])
        if ls == "none" or _istext(lc) and _text(lc).lower() == "none":
            return []
        fixed = _p._rgbof(lc)
        lo, hi = clim if len(clim) == 2 else (0.0, 1.0)
        show, only = _text(self.props["ShowText"]) == "on", _p._vec(self.props["TextList"])
        out = []
        for L, xs, ys in self.lines():
            color = _p._hex(fixed) if fixed is not None else cmap._color((L - lo) / (hi - lo) if hi > lo else 0.5)
            labelled = show and (not only or any(abs(L - t) <= 1e-9 * max(1.0, abs(t)) for t in only))
            out.append((L, xs, ys, color, _text(_m.num2str_(float(L))) if labelled else None))
        return out

    def draw3d(self, mx, proj, cmap, clim, label):
        """the lines in a 3-D axes' SVG (_matlab_plot._draw_axes3d)"""
        if label:
            rgb = _p._rgbof(self.props["LineColor"])
            mx._add(_p._LegendSwatch(label, None, _p._hex(rgb) if rgb is not None else cmap._color(0.5)))
        for L, xs, ys, color, text in self._drawn(cmap, clim):
            pts = [proj(x, y, L) for x, y in zip(xs, ys)]
            mx.plot([q[0] for q in pts], [q[1] for q in pts], color=color, linestyle=_text(self.props["LineStyle"]),
                    linewidth=_p._lw(self.props["LineWidth"]))
            if text is not None:
                q = pts[len(pts) // 2]
                mx.text(q[0], q[1], text, fontsize=8, color="#000000", ha="center")

    def scene3d(self, ax, cmap, clim, objs, budget):
        """the lines in the interactive view (_matlab_plot.figure_scene); False when it can't show them: its lines are
        solid"""
        drawn = self._drawn(cmap, clim)
        if drawn and _text(self.props["LineStyle"]) != "-":
            return False
        groups = {}
        for L, xs, ys, color, text in drawn:
            pts = [[_p._r5(x), _p._r5(y), _p._r5(L)] for x, y in zip(xs, ys)]
            pos = groups.setdefault(color, [])
            for a, b in zip(pts, pts[1:]):
                pos.extend(a + b)
            if text is not None:
                objs.append({"type": "text", "pos": pts[len(pts) // 2], "text": text, "color": "#000000"})
        for color, pos in groups.items():
            objs.append({"type": "lines", "pos": pos, "color": color, "width": float(_p._f(self.props["LineWidth"]))})
        return True


@bi("contour3")
def contour3_(nargout, *args):
    """contour3(Z), (X, Y, Z), (___, levels), (___, LineSpec), (___, Name, Value), (ax, ___); [M, c] = contour3(___):
    contour lines of Z, each at the height of its level"""
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    ax, args = _p._axes_arg(args)
    n = next((k for k, a in enumerate(args) if _istext(a)), len(args))
    pos, rest = args[:n], args[n:]
    if not pos:
        raise _err("Not enough input arguments.", "MATLAB:narginchk:notEnoughInputs")
    if len(pos) > 4:
        raise _err("Too many input arguments.", "MATLAB:narginchk:tooManyInputs")
    # (name-value pairs are an even number of arguments: one more is the LineSpec before them)
    color, style = _spec(_text(rest.pop(0))) if len(rest) % 2 else (None, None)
    if not all(_istext(a) for a in rest[::2]):
        raise _err("contour3: each property's name must be text, with its value after it.")
    levels = pos[-1] if len(pos) in (2, 4) else None
    Z = pos[2] if len(pos) > 2 else pos[0]
    _check_z(Z)
    if levels is not None:
        _check_levels(levels)
    dims = _m._dims(Z)
    if len(pos) > 2:
        X, Y = pos[0], pos[1]
        _check_xy(X, "X", dims[1], dims)
        _check_xy(Y, "Y", dims[0], dims)
    else:
        X, Y = (_p._colvec(range(1, k + 1)) for k in (dims[1], dims[0]))
    view3 = not ax.holding()
    ax.newplot()
    c = Contour3(ax, XData=_m.cp(X), YData=_m.cp(Y), ZData=_m.cp(Z), LevelList=_p._colvec(_p._levels(Z, levels)))
    if levels is None or _m._numel(levels) == 1:
        c.levels_from = levels
    if color is not None:
        c.props["LineColor"] = _p._rgb_value(color)
    if style is not None:
        c.props["LineStyle"] = _m.Char(style)
    try:
        _p._make(c, {_text(k): v for k, v in zip(rest[::2], rest[1::2])})
    except _m.MatlabError:
        c.delete()
        raise
    if view3:
        ax.props["View"] = np.array([[-37.5], [30.0]])
    if not nargout:
        return _m.NOVAL
    M = c.get_prop("ContourMatrix")
    return [M, c] if nargout == 2 else M
