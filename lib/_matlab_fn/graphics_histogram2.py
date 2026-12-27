"""histcounts2 and histogram2 with bin edges that are given (lib/_matlab_fn/__init__.py: a file for each area, loaded at
its first call).

The rules are those of the pages of histcounts2, histogram2 and the Histogram2 properties: a bin has its first edge in
each direction, and the last bin its second too; NaN is in no bin, and an infinite value only where an edge is infinite;
the normalizations' formulas, N in them the number of all points; the outer bins of infinite edges drawn twice as wide as
the bins beside them; a tile plot colored by value and unlit.  Nothing here chooses bins: calls without edges are refused.
Sagebrush's own, as the pages don't say: how much darker the sides of 'lit' bars are, bars that touch, the view of a new
plot ([-37.5 30], and from above for tiles), and that a bin is drawn when its value isn't 0.
"""

import math

import numpy as np

import _matlab as _m
import _matlab_plot as _p
from _matlab import _arr, _err, _isnumlike, _istext, _numel, _text
from _matlab_fn import bi
from _matlab_fn._graphics_props import documented

_C = _m.Char
_NORMS = ("count", "probability", "percentage", "countdensity", "cumcount", "pdf", "cdf")
# (what would let the program choose bins)
_CHOOSING = ("NumBins", "BinWidth", "BinMethod", "XBinLimits", "YBinLimits", "XBinLimitsMode", "YBinLimitsMode")


# ------------------------------------------------------------------ data, edges and counts


def _numeric(v):
    return _isnumlike(v) and not _istext(v) and _arr(v).dtype.kind in "biuf"


def _no_bins(name):
    return _err("%s: Sagebrush doesn't choose bins: give the edges in both directions, %s(X, Y, Xedges, Yedges)." % (name, name))


def _edges(v, what, name):
    """the bin edges v checked, as (their doubles, whether they are of class single)"""
    if not _numeric(v):
        raise _err("%s: %s must be a vector of real numbers." % (name, what))
    if _numel(v) < 2 or not _m._isvec(v):
        raise _err("%s: %s must be a vector of at least two bin edges; Sagebrush doesn't choose bins from their number." % (name, what))
    a = _arr(v)
    e = np.asarray(a, dtype=float).reshape(-1)
    if not (e[1:] > e[:-1]).all():
        raise _err("%s: the edges in %s must increase." % (name, what))
    return e, a.dtype.kind == "f" and a.dtype.itemsize < 8


def _find(a, edges, name):
    """the bin of each element of a, from 1; 0: in none"""
    e, single = edges
    n = len(e) - 1
    a = a.reshape(-1)

    def bins(x, e):
        k = np.asarray(np.searchsorted(e, x, side="right"), dtype=np.int64)
        k = np.where(x == e[-1], n, k)
        # (past the last edge, and NaN)
        return np.where(x <= e[-1], k, 0)
    x = np.asarray(a, dtype=float)
    k = bins(x, e)
    if a.dtype.kind == "f" and single != (a.dtype.itemsize < 8):
        # (the pages don't say which of the two classes the comparison is in)
        with np.errstate(all="ignore"):
            other = bins(x.astype(np.float32).astype(float), e.astype(np.float32).astype(float))
        if (other != k).any():
            raise _err("%s: with single and double values together, some points are in different bins by either class: convert them to one." % name)
    return k


def _counted(at, n):
    """the matrix of counts, n[0] by n[1], of the points whose bins at holds"""
    inside = (at[0] > 0) & (at[1] > 0)
    return np.bincount((at[0][inside] - 1) * n[1] + at[1][inside] - 1, minlength=n[0] * n[1]).astype(float).reshape(n)


def _norm(v, name):
    t = _text(v).lower() if _istext(v) else ""
    if t not in _NORMS:
        raise _err("%s: Normalization must be one of %s." % (name, ", ".join("'%s'" % k for k in _NORMS)))
    return t


def _normalized(c, how, ex, ey, total, name):
    """the bins' values from the counts c, with total points in all (None: not known)"""
    if how in ("probability", "percentage", "pdf", "cdf") and not total:
        raise _err("%s: the normalization '%s' divides by the number of points, and there %s." % (
            name, how, "are none" if total == 0 else "is no data, only bin counts"))
    if how in ("cumcount", "cdf"):
        c = np.cumsum(np.cumsum(c, axis=0), axis=1)
    if how in ("countdensity", "pdf"):
        with np.errstate(all="ignore"):
            area = np.outer(np.diff(ex), np.diff(ey))
            return c / (area if how == "countdensity" else total * area)
    return 100.0 * c / total if how == "percentage" else c / total if how in ("probability", "cdf") else c


def _points(v, what, name):
    if not _numeric(v):
        raise _err("%s: %s must be a real numeric or logical array." % (name, what))


def _data(X, Y, name):
    _points(X, "X", name)
    _points(Y, "Y", name)
    if _m._dims(X) != _m._dims(Y):
        raise _err("%s: X and Y must have the same size." % name)


def _positional(args, name):
    """(the arguments before the first text, [(name, value)] after them)"""
    k = next((i for i, a in enumerate(args) if _istext(a)), len(args))
    pos, rest = list(args[:k]), list(args[k:])
    if len(rest) % 2 or not all(_istext(t) for t in rest[::2]):
        raise _err("%s: options are given as pairs of a name and a value." % name)
    if len(pos) > 4:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if len(pos) == 3:
        raise _no_bins(name)
    return pos, [(_text(n), v) for n, v in zip(rest[::2], rest[1::2])]


@bi("histcounts2")
def histcounts2_(nargout, *args):
    """[N, Xedges, Yedges, binX, binY] = histcounts2(X, Y, Xedges, Yedges), with Normalization: the points in each bin"""
    name = "histcounts2"
    pos, options = _positional(args, name)
    if len(pos) < 2:
        raise _m.missing_arg()
    X, Y = pos[:2]
    _data(X, Y, name)
    how = "count"
    given = dict(zip(("xbinedges", "ybinedges"), pos[2:]))
    for k, v in options:
        low = k.lower()
        if low in ("xbinedges", "ybinedges"):
            given[low] = v
        elif low == "normalization":
            how = _norm(v, name)
        elif low in [t.lower() for t in _CHOOSING]:
            raise _no_bins(name)
        else:
            raise _err("%s: there is no option '%s' here." % (name, k))
    if len(given) < 2:
        raise _no_bins(name)
    ex, ey = _edges(given["xbinedges"], "Xedges", name), _edges(given["ybinedges"], "Yedges", name)
    at = [_find(_arr(X), ex, name), _find(_arr(Y), ey, name)]
    ex, ey = ex[0], ey[0]
    N = _m._unmat(_normalized(_counted(at, (len(ex) - 1, len(ey) - 1)), how, ex, ey, _numel(X), name))
    if nargout <= 1:
        return N
    shape = _arr(X).shape
    return [N, _p._colvec(ex.tolist()), _p._colvec(ey.tolist())][:nargout] + [_m._box(k.astype(float).reshape(shape)) for k in at][:max(0, nargout - 3)]


# ------------------------------------------------------------------ the chart


def _shown_edges(e):
    """the edges e as they are drawn: an infinite outer bin twice as wide as the bin beside it"""
    e = list(e)
    n = len(e)
    inf = [math.isinf(e[0]), math.isinf(e[-1])]
    if any(inf) and n < 3 or all(inf) and n < 4:
        raise _err("histogram2: a bin with an infinite edge is drawn twice as wide as the bin beside it, and here no bin beside it has finite edges.")
    if inf[0]:
        e[0] = e[1] - 2 * (e[2] - e[1])
    if inf[1]:
        e[-1] = e[-2] + 2 * (e[-2] - e[-3])
    return e


def _width(e):
    """the width of equal bins, equal up to rounding; None: of different widths"""
    n = len(e) - 1
    if not np.isfinite(e).all():
        return None
    w = float(e[-1]) / n - float(e[0]) / n
    off = np.abs(e - (e[0] + w * np.arange(n + 1.0)))
    return w if (off <= 4 * 2.0 ** -52 * np.abs(e).max()).all() else None


def _fraction(v, k):
    if not _numeric(v) or _numel(v) != 1 or not 0 <= _p._f(v) <= 1:
        raise _err("histogram2: %s must be a number from 0 to 1." % k)
    return float(_p._f(v))


def _word(v, k, words):
    t = _text(v).lower() if _istext(v) else ""
    if t not in words:
        raise _err("histogram2: %s must be %s." % (k, " or ".join("'%s'" % w for w in words)))
    return _C(t)


def _color(v, k, words):
    if _istext(v):
        t = _text(v).strip().lower()
        return _C(t) if t in words else _p._rgb_value(_p._color(v))
    c = _p._vec(v) if _numeric(v) else []
    if len(c) != 3 or not all(0 <= t <= 1 for t in c):
        raise _err("histogram2: %s must be a color, or one of %s." % (k, ", ".join("'%s'" % w for w in words)))
    return _p._rgb_value(tuple(c))


def _changed(p, k, v):
    """what giving property k the value v changes in the properties p: {name: value}; an error changes nothing"""
    if k in _CHOOSING:
        raise _err("histogram2: Sagebrush doesn't choose bins, so %s can't be set: set XBinEdges and YBinEdges." % k)
    if k == "Values":
        raise _err("The 'Values' property is read-only.", "MATLAB:class:SetProhibited")
    tiles = _text(p["DisplayStyle"]) == "tile"
    if k in ("XBinEdges", "YBinEdges"):
        e = _edges(v, k, "histogram2")
        _shown_edges(e[0])
        v = _p._colvec(e[0].tolist())
        return {k: v if not e[1] else _m._B["single"].call(1, [v])}
    if k == "Data":
        _points(v, k, "histogram2")
        if len(_m._dims(v)) != 2 or _m._dims(v)[1] != 2:
            raise _err("histogram2: Data must be a matrix of two columns, X and Y.")
        return {k: _m.cp(v), "BinCountsMode": _C("auto")}
    if k == "BinCounts":
        c = np.asarray(_m._mat(v), dtype=float) if _numeric(v) and len(_m._dims(v)) == 2 else np.array([math.nan])
        if not (np.isfinite(c) & (c >= 0)).all():
            raise _err("histogram2: BinCounts must be a matrix of finite numbers that aren't negative.")
        return {k: _m._unmat(c), "BinCountsMode": _C("manual")}
    if k == "BinCountsMode":
        t = _word(v, k, ("auto", "manual"))
        if _text(t) == "auto" and _m._dims(p["Data"])[1] != 2:
            raise _err("histogram2: there is no data to count: set Data.")
        return {k: t}
    if k == "Normalization":
        return {k: _C(_norm(v, "histogram2"))}
    if k == "DisplayStyle":
        t = _word(v, k, ("bar3", "tile"))
        if _text(t) == "tile":
            return {k: t, "FaceColor": _C("flat"), "FaceLighting": _C("none")}
        return {k: t, **({"FaceLighting": _C("lit")} if tiles else {})}
    if k == "FaceColor":
        c = _color(v, k, ("auto", "flat", "none"))
        if tiles and not (_istext(c) and _text(c) == "flat"):
            raise _err("histogram2: tiles are colored by their values: FaceColor can only be 'flat' with DisplayStyle 'tile'.")
        return {k: c}
    if k == "EdgeColor":
        return {k: _color(v, k, ("auto", "none"))}
    if k == "FaceLighting":
        t = _word(v, k, ("lit", "flat", "none"))
        if tiles and _text(t) != "none":
            raise _err("histogram2: FaceLighting can only be 'none' with DisplayStyle 'tile'.")
        return {k: t}
    if k in ("FaceAlpha", "EdgeAlpha"):
        return {k: _fraction(v, k)}
    if k == "LineStyle":
        return {k: _word(v, k, ("-", "--", ":", "-.", "none"))}
    if k == "LineWidth":
        if not _numeric(v) or _numel(v) != 1 or not 0 < _p._f(v) < math.inf:
            raise _err("histogram2: LineWidth must be a positive number.")
        return {k: float(_p._f(v))}
    if k == "SeriesIndex":
        if _istext(v):
            raise _err("histogram2: SeriesIndex 'none' is not supported: set FaceColor.")
        if not _numeric(v) or _numel(v) != 1 or not 1 <= _p._f(v) < math.inf or _p._f(v) % 1:
            raise _err("histogram2: SeriesIndex must be a positive whole number.")
        return {k: float(_p._f(v))}
    return {k: v}


def _settled(p):
    """what follows from the edges, the data or the counts, and the normalization of the properties p"""
    name = "histogram2"
    ex, ey = (_edges(p[k], k, name) for k in ("XBinEdges", "YBinEdges"))
    n = (len(ex[0]) - 1, len(ey[0]) - 1)
    out = {}
    total = None
    if _text(p["BinCountsMode"]) == "auto":
        D = _arr(p["Data"])
        # (stored with its axes reversed: a column of the matrix is a row)
        c = _counted([_find(D[0], ex, name), _find(D[1], ey, name)], n)
        total = D.shape[1]
        out["BinCounts"] = _m._unmat(c)
    else:
        c = np.asarray(_m._mat(p["BinCounts"]), dtype=float)
        if c.shape != n:
            raise _err("histogram2: BinCounts must have a row for each of the %d bins of X and a column for each of the %d bins of Y." % n)
    out["Values"] = _m._unmat(_normalized(c, _text(p["Normalization"]), ex[0], ey[0], total, name))
    out["NumBins"] = _p._colvec([float(t) for t in n])
    w = [_width(ex[0]), _width(ey[0])]
    out["BinWidth"] = _C("nonuniform") if None in w else _p._colvec(w)
    for k, e in (("XBinLimits", ex), ("YBinLimits", ey)):
        out[k] = _p._colvec([float(e[0][0]), float(e[0][-1])])
    return out


_SETTLES = ("XBinEdges", "YBinEdges", "Data", "BinCounts", "BinCountsMode", "Normalization")
# (the documented default of the edges' color, and the shares of a face's color on the sides of 'lit' bars that face
# along x and y)
_EDGE = (0.1294, 0.1294, 0.1294)
_LIT = (0.7, 0.85, 1.0)


class Histogram2(_p.GObj):
    """the chart object"""
    _mclass = "matlab.graphics.chart.primitive.Histogram2"
    TYPE = "histogram2"
    SUMMARY = ("Data", "Values", "NumBins", "XBinEdges", "YBinEdges", "BinWidth", "Normalization", "FaceColor", "EdgeColor")
    IN_LEGEND = True

    def defaults(self):
        none = np.zeros((0, 0))
        return {"Data": none, "Values": none, "NumBins": none, "XBinEdges": none, "YBinEdges": none, "BinWidth": none,
                "Normalization": _C("count"), "FaceColor": _C("auto"), "EdgeColor": _p._rgb_value(_EDGE), "BinCounts": none,
                "BinCountsMode": _C("auto"), "BinMethod": _C("manual"), "XBinLimits": none, "XBinLimitsMode": _C("manual"),
                "YBinLimits": none, "YBinLimitsMode": _C("manual"), "ShowEmptyBins": _C("off"), "DisplayStyle": _C("bar3"),
                "FaceAlpha": 1.0, "EdgeAlpha": 1.0, "FaceLighting": _C("lit"), "LineStyle": _C("-"), "LineWidth": 0.5,
                "SeriesIndex": 1.0, "DisplayName": _C("")}

    def mset(self, name, value):
        low = name.lower()
        if not low.startswith("default") and all(low != k.lower() for k in documented(type(self))):
            raise _err("Unrecognized property '%s' for class '%s'." % (name, self._mclass), "MATLAB:class:InvalidProperty")
        _p.GObj.mset(self, name, value)

    def set_prop(self, k, value):
        new = _changed(self.props, k, value)
        if k in _SETTLES and _numel(self.props["XBinEdges"]):
            new.update(_settled({**self.props, **new}))
        self.props.update(new)

    # -------------------------------------------------------------- drawing

    def bins(self):
        """[(x0, x1, y0, y1, value)] of the bins drawn: those whose value isn't 0, or every one"""
        ex, ey = (_shown_edges(_p._vec(self.props[k])) for k in ("XBinEdges", "YBinEdges"))
        V = _m._mat(self.props["Values"])
        i, j = np.nonzero(np.ones(V.shape) if _text(self.props["ShowEmptyBins"]) == "on" else V)
        return [(ex[a], ex[a + 1], ey[b], ey[b + 1], v) for a, b, v in zip(i.tolist(), j.tolist(), V[i, j].tolist())]

    def tiles(self):
        return _text(self.props["DisplayStyle"]) == "tile"

    def mapped(self):
        c = self.props["FaceColor"]
        return _istext(c) and _text(c) == "flat"

    def extent(self, axis):
        if axis in ("x", "y"):
            e = _shown_edges(_p._vec(self.props[axis.upper() + "BinEdges"]))
            return (e[0], e[-1])
        if axis == "z" and not self.tiles():
            return (0.0, max([b[4] for b in self.bins()] + [0.0]))
        return None

    def crange(self):
        v = [b[4] for b in self.bins()] if self.mapped() else []
        return (min(v), max(v)) if v else None

    def coloring(self, ax, cmap, clim):
        """a function: a value's color, None where the bars aren't filled"""
        c = self.props["FaceColor"]
        if self.mapped():
            lo, hi = (clim[0], clim[1]) if len(clim) == 2 else (0.0, 1.0)
            M = [tuple(r) for r in cmap.M]
            return lambda v: M[_p._cindex(v, lo, hi, len(M))]
        if _istext(c):
            fixed = None if _text(c) == "none" else tuple(ax.color_rows()[ax.slots(int(self.props["SeriesIndex"]) - 1)[0]])
        else:
            fixed = _p._rgbof(c)
        return lambda v: fixed

    def edge(self):
        c = self.props["EdgeColor"]
        if _text(self.props["LineStyle"]) == "none" or self.props["EdgeAlpha"] == 0 or _istext(c) and _text(c) == "none":
            return None
        return _p._hex(_EDGE if _istext(c) else _p._rgbof(c))

    def face_look(self):
        """how its faces are drawn, as _Faces' options"""
        a = self.props["EdgeAlpha"]
        return _p._patch_look(self) + ((("edge_alpha", a),) if a < 1 else ())

    def faces3d(self, ax, proj, cmap, clim, shade):
        """the bars far to near, by the depth of their feet's centers: of two bars side by side the one whose center is
        nearer can't be hidden by the other.  Of a bar the faces away from the viewer come first; those of a solid one
        aren't seen, and left out"""
        color, edge = self.coloring(ax, cmap, clim), self.edge()
        flat = self.tiles()
        lit = _text(self.props["FaceLighting"]) == "lit"
        through = self.props["FaceAlpha"] < 1 or color(clim[0] if len(clim) == 2 else 0.0) is None
        floor = proj.lim[2][0] if proj.log[2] else 0.0
        eye = proj.eye()
        out = []
        for x0, x1, y0, y1, v in self.bins():
            lo, hi = (x0, y0, floor), (x1, y1, floor if flat else v)
            key = proj((x0 + x1) / 2, (y0 + y1) / 2, floor)[2]
            if key != key:
                continue
            fill = color(v)
            faces = []
            for i, side in ((2, 0), (0, 0), (0, 1), (1, 0), (1, 1), (2, 1)):
                if hi[2] == floor and (i, side) != (2, 1):
                    # (a bar without height is its top alone)
                    continue
                a, b = [t for t in range(3) if t != i]
                at = [0.0, 0.0, 0.0]
                at[i] = (lo, hi)[side][i]
                pts = []
                for s, t in ((lo, lo), (hi, lo), (hi, hi), (lo, hi)):
                    at[a], at[b] = s[a], t[b]
                    pts.append(proj(*at))
                if not all(math.isfinite(q[0]) and math.isfinite(q[1]) for q in pts):
                    continue
                out_ = (1.0 if side else -1.0) * proj.sign[i]
                front = out_ * (eye[i] - proj.box(at)[i] if proj.deep else proj.T[2][i]) > 0
                if not (front or through or hi[2] == floor):
                    continue
                c = fill
                if c is not None and not flat:
                    if lit:
                        c = tuple(_LIT[i] * t for t in c)
                    elif shade is not None:
                        c = shade(c, proj.turned([(out_ * proj.sign[i] if t == i else 0.0) for t in range(3)]))
                if c is not None or edge is not None:
                    faces.append((front, (key, [q[:2] for q in pts], _p._hex(c) if c is not None else None, edge)))
            faces.sort(key=lambda f: f[0])
            out += [f for _, f in faces]
        return out

    def swatch(self, ax, mx, cmap, clim, label):
        if label:
            c = self.coloring(ax, cmap, clim)(sum(clim) / 2 if len(clim) == 2 else 0.5)
            mx._add(_p._LegendSwatch(label, _p._hex(c) if c is not None else None, self.edge()))

    def draw3d(self, mx, proj, cmap, clim, label):
        self.swatch(self.axes(), mx, cmap, clim, label)

    def axes(self):
        o = self.parent
        while not isinstance(o, _p.Axes):
            o = o.parent
        return o

    def draw(self, ax, mx, layer, label=None):
        """in an axes seen from above: the bars' tops, or the tiles"""
        if layer != "children":
            return
        cmap, clim = _p._MCmap(ax.get_prop("Colormap")), _p._vec(ax.get_prop("CLim"))
        color, edge = self.coloring(ax, cmap, clim), self.edge()
        faces = []
        for x0, x1, y0, y1, v in self.bins():
            c = color(v)
            if c is not None or edge is not None:
                a, b = _p._fy(y0), _p._fy(y1)
                faces.append(([(x0, a), (x1, a), (x1, b), (x0, b)], _p._hex(c) if c is not None else None, edge))
        if faces:
            mx._add(_p._Faces(faces, **{"thickness": 0.5, **dict(self.face_look())}))
        self.swatch(ax, mx, cmap, clim, label)


def _columns(X, Y):
    """[X(:) Y(:)], when that keeps every value"""
    a, b = _arr(X).reshape(1, -1), _arr(Y).reshape(1, -1)
    D = _m._B["horzcat"].call(1, [_m._box(a), _m._box(b)])
    if a.dtype != b.dtype:
        for new, old in zip(_arr(D), (a, b)):
            x, y = new.reshape(-1).tolist(), old.reshape(-1).tolist()
            if any(s != t and (s == s or t == t) for s, t in zip(x, y)):
                raise _err("histogram2: X is %s and Y is %s, and one of these classes can't hold the values of both: convert them." % (_m.class_(X), _m.class_(Y)))
    return D


@bi("histogram2")
def histogram2_(nargout, *args):
    """histogram2(X, Y, Xedges, Yedges), or with XBinEdges, YBinEdges and BinCounts: the points in each bin as 3-D bars"""
    name = "histogram2"
    args = list(args)
    first = []
    if args and isinstance(args[0], _p.Axes):
        args[0].check_valid()
        first = [args.pop(0)]
    pos, options = _positional(args, name)
    if len(pos) == 1 or not pos and not options:
        raise _m.missing_arg()
    names = {k.lower(): k for k in documented(Histogram2)}
    given = list(zip(("XBinEdges", "YBinEdges"), pos[2:]))
    later = {}
    for k, v in options:
        full = names.get(k.lower())
        if full is None or full in ("Type", "Children", "BeingDeleted"):
            raise _err("histogram2: there is no option '%s' here." % k)
        if full == "Parent":
            first = first or [_C("Parent"), v]
        elif full in _CHOOSING:
            raise _no_bins(name)
        elif full in ("Data", "Values", "BinCountsMode") or full == "BinCounts" and pos:
            raise _err("histogram2: %s can't be given here: give X and Y, or BinCounts alone, with the edges." % full)
        elif full in _OWN:
            given.append((full, v))
        else:
            later[full] = v
    # (the style decides which colors and lighting are possible, whatever the order)
    given.sort(key=lambda g: g[0] != "DisplayStyle")
    kept = {}
    p = Histogram2.defaults(None)
    if pos:
        _data(pos[0], pos[1], name)
        kept["Data"] = _columns(pos[0], pos[1])
        p.update(kept)
    for k, v in given:
        new = _changed(p, k, _p._converted(_Defaults, k, v) if k == "ShowEmptyBins" else v)
        kept.update(new)
        p.update(new)
    if not all(_numel(p[k]) for k in ("XBinEdges", "YBinEdges")):
        raise _no_bins(name)
    if not pos and "BinCounts" not in kept:
        raise _err("histogram2: give X and Y, or BinCounts, with the edges.")
    _settled(p)
    if len(first) == 2 and not isinstance(first[1], (_p.Axes, _p.Group)):
        raise _err("histogram2: Parent must be an axes or a group.")
    ax, left = _p._axes_arg(first)
    held = ax.holding()
    ax.newplot()
    ax.next_color()
    h = Histogram2(ax)
    h.props["SeriesIndex"] = float(ax.color_index)
    h.props.update(kept)
    h.props.update(_settled(h.props))
    if not held and not h.tiles():
        ax.props["View"] = _p._colvec([-37.5, 30.0])
    if left:
        later["Parent"] = left[1]
    _p._make(h, later)
    return h if nargout else _m.NOVAL


class _Defaults:
    """(what _converted asks an object: its defaults)"""
    @staticmethod
    def defaults():
        return Histogram2.defaults(None)


_OWN = frozenset(_Defaults.defaults()) - {"DisplayName"}
