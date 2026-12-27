"""Plots of functions: fcontour, fsurf, fmesh, fplot3, fimplicit and fimplicit3, whose objects keep the function and
draw it again when a property changes, and the older ezplot, ezplot3, ezcontour, ezcontourf, ezmesh, ezmeshc, ezsurf
and ezsurfc, which draw ordinary lines, contours and surfaces (lib/_matlab_fn/__init__.py: a file for each area).

From the functions' and their objects' documentation pages: the syntaxes, the default intervals, the mesh densities, the
objects' classes, types and properties.  Sagebrush's own, where the pages say nothing:
- a function is called with columns of points (arrays of one size, as the pages ask it to take); when what it returns
  isn't of that size, or it stops with an error, it is called again point by point, so f = @(x,y) x^2+y^2 is drawn right;
- a value that isn't real, or is infinite, leaves a gap;
- the points: fplot3's and ezplot's are added where the curve bends, and a jump is a gap; the others are on a grid;
- the curve or surface f = 0 is found on the grid's edges where f changes sign (marching squares and cubes), each point
  then moved to the zero by bisection; an edge where |f| grows on the way is a pole's, and is left out.
"""

import math
import re

import numpy as np

import _matlab as _m
import _matlab_plot as P
from _matlab import _err
from _matlab_fn import bi

_GRAY = (33 / 255, 33 / 255, 33 / 255)
_VIEW3 = (-37.5, 30.0)


# ------------------------------------------------------------------ calling the function

def _real(v):
    """a result's elements (column-major) as floats, NaN where one is infinite or not real (but for rounding)"""
    if not _m._isnumlike(v):
        raise _err("The function to plot must return numeric values, not %s." % _m.class_(v))
    a = _m._farr(v).reshape(-1)
    if a.dtype.kind == "c":
        re_, im = np.array(a.real), np.array(a.imag)
        a = np.where(np.abs(im) <= 1e-12 * np.abs(re_), re_, np.nan)
    return np.array(a, dtype=float)


def _warn(f, text):
    """a warning about f, shown once for each function"""
    _m.warning_once(text, "Sagebrush:funplots:elementwise", _m.func2str_text(f) + text)


def _values(f, *pts, infinite=False, check=False):
    """f at the points whose coordinates are the 1-D arrays pts: floats, NaN for a value that isn't real, and for an
    infinite one unless infinite is true; check: compared at a few points with f's value there alone"""
    n = pts[0].size
    if not n:
        return np.zeros(0)
    out = None
    if n > 1:
        try:
            v = _m._call(f, [_m._box(np.array(p, dtype=float).reshape((1, n))) for p in pts])
            if _m._isnumlike(v) and tuple(_m._dims(v)) == (n, 1):
                out = _real(v)
            elif not (_m._isnumlike(v) and _m._numel(v) == 1):
                _warn(f, "The function's result for array inputs isn't of their size, so it is called for each point: "
                         "use elementwise operators (.*, ./, .^).")
        except _m.MatlabError:
            # (an error for arrays only, such as x^2's: the function's own errors come again below)
            pass
        if out is not None and check and not _elementwise(f, pts, out):
            _warn(f, "The function's values for array inputs, which are plotted, differ from those for one point at a time: "
                     "a function to plot must work elementwise (an if on arrays doesn't).")
    if out is None:
        out = np.empty(n)
        for k, p in enumerate(zip(*[q.tolist() for q in pts])):
            v = _m._call(f, list(p))
            if _m._numel(v) != 1:
                raise _err("The function to plot must return one value for each point.")
            out[k] = _real(v)[0]
    return out if infinite else np.where(np.isinf(out), np.nan, out)


def _elementwise(f, pts, out):
    """whether f at each of nine of the points alone gives the values out it gave for all of them"""
    try:
        for k in range(0, out.size, max(out.size // 8, 1)):
            v = _real(_m._call(f, [float(p[k]) for p in pts]))
            w = float(out[k])
            if v.size != 1 or not (v[0] == w or v[0] != v[0] and w != w or abs(v[0] - w) <= 1e-6 * max(abs(v[0]), abs(w), 1e-9)):
                return False
    except _m.MatlabError:
        return False
    return True


def _admit(n, dims, what):
    _m._admit_bytes(n ** dims * 8 * (dims + 4), "%s of %s points" % (what, "x".join([str(n)] * dims)))


def _grid(fs, a, b, c, d, n, what):
    """(U, V, [f(U, V) for f in fs]): n-by-n matrices, U across the columns and V down the rows"""
    _admit(n, 2, what)
    U, V = np.meshgrid(np.linspace(a, b, n), np.linspace(c, d, n))
    u, v = np.array(U).reshape(-1), np.array(V).reshape(-1)
    return U, V, [_values(f, u, v, check=True).reshape((n, n)) for f in fs]


# ------------------------------------------------------------------ curves

def _scaled(Y):
    """the coordinates (rows of Y), each divided by its range over the curve"""
    out = np.empty(Y.shape)
    for k in range(Y.shape[0]):
        g = Y[k][np.isfinite(Y[k])]
        s = float(g.max() - g.min()) if g.size else 0.0
        out[k] = Y[k] / s if s > 0 else np.where(np.isfinite(Y[k]), 0.0, np.nan)
    return out


def _curve(fs, a, b, n):
    """the curve (f1(t), f2(t), ...) for t from a to b, a row for each function: n points, seven more between each two,
    then more where it bends or its values end, and a NaN where it jumps"""
    ev = lambda t, check=False: np.array([_values(f, t, check=check) for f in fs])
    t = np.linspace(a, b, 8 * (n - 1) + 1)
    Y = ev(t, True)

    def insert(t, Y, seg, tm, Ym):
        order = np.argsort(np.concatenate([np.arange(t.size) * 2, seg * 2 + 1]), kind="stable")
        return np.concatenate([t, tm])[order], np.concatenate([Y, Ym], axis=1)[:, order]
    for _ in range(6):
        S = _scaled(Y)
        ok = np.isfinite(S).all(axis=0)
        flag = ok[1:] != ok[:-1]
        if t.size > 2:
            w = (t[1:-1] - t[:-2]) / (t[2:] - t[:-2])
            off = np.abs(S[:, 1:-1] - (S[:, :-2] * (1 - w) + S[:, 2:] * w)).max(axis=0)
            bent = np.where(np.isnan(off), 0.0, off) > 5e-4
            flag[:-1] |= bent
            flag[1:] |= bent
        seg = np.flatnonzero(flag)
        tm = (t[seg] + t[seg + 1]) / 2
        fine = (tm != t[seg]) & (tm != t[seg + 1])
        seg, tm = seg[fine], tm[fine]
        if not seg.size:
            break
        t, Y = insert(t, Y, seg, tm, ev(tm))
    # (a jump: halving a continuous curve's piece about halves its chord, but one half of a jump keeps it all)
    S = _scaled(Y)
    chord = np.abs(S[:, 1:] - S[:, :-1]).max(axis=0)
    seg = np.flatnonzero(np.where(np.isnan(chord), 0.0, chord) > 0.01)
    if seg.size:
        tm = (t[seg] + t[seg + 1]) / 2
        M = _scaled(np.concatenate([Y, ev(tm)], axis=1))[:, t.size:]
        half = np.maximum(np.abs(M - S[:, seg]).max(axis=0), np.abs(M - S[:, seg + 1]).max(axis=0))
        jump = ~(half <= 0.9 * chord[seg])
        seg, tm = seg[jump], tm[jump]
        if seg.size:
            t, Y = insert(t, Y, seg, tm, np.full((len(fs), seg.size), np.nan))
    return Y


# ------------------------------------------------------------------ f = 0

def _signs(V):
    """V with its signs (0 as below zero) and sizes from 0.5 to 1, so that every crossing is inside its grid edge"""
    A = np.abs(V)
    some = A[np.isfinite(A) & (A > 0)]
    r = A / (float(np.median(some)) if some.size else 1.0)
    with np.errstate(invalid="ignore"):
        r = np.where(np.isinf(r), 1.0, 0.5 + 0.5 * r / (1 + r))
    return np.where(np.isnan(V), np.nan, np.where(V > 0, r, -r))


def _to_zero(f, pts, grids, V):
    """the points (rows of pts), each inside a grid edge at whose ends f (V, indexed as the grids are) has different
    signs, moved along the edge to the zero; NaN where f isn't real there or has a pole"""
    n, dims = pts.shape
    at = [np.minimum(np.searchsorted(g, pts[:, k]), g.size - 1) for k, g in enumerate(grids)]
    # (the edge's direction: the one coordinate that is not the grid's)
    along = np.argmax(np.array([g[at[k]] != pts[:, k] for k, g in enumerate(grids)]).astype(np.int64), axis=0)
    one = [at[k] - (along == k) for k in range(dims)]
    v1, v2 = V[tuple(one)], V[tuple(at)]
    c1, c2 = np.empty(n), np.empty(n)
    for k, g in enumerate(grids):
        w = along == k
        c1[w], c2[w] = g[one[k][w]], g[at[k][w]]
    up = v1 > 0
    lo, hi = np.where(up, c2, c1), np.where(up, c1, c2)
    vlo, vhi = np.where(up, v2, v1), np.where(up, v1, v2)
    size = np.maximum(np.where(np.isfinite(vlo), np.abs(vlo), 0.0), np.where(np.isfinite(vhi), np.abs(vhi), 0.0))

    def ev(c):
        q = [np.where(along == k, c, pts[:, k]) for k in range(dims)]
        return _values(f, *q, infinite=True)
    for _ in range(12):
        mid = (lo + hi) / 2
        v = ev(mid)
        pos = v > 0
        lo, vlo = np.where(pos, lo, mid), np.where(pos, vlo, v)
        hi, vhi = np.where(pos, mid, hi), np.where(pos, v, vhi)
    with np.errstate(invalid="ignore", divide="ignore"):
        s = -vlo / (vhi - vlo)
    c = lo + np.where(np.isfinite(s), s, 0.5) * (hi - lo)
    pole = (np.minimum(np.abs(vlo), np.abs(vhi)) > size) & (size > 0)
    c = np.where(pole | np.isnan(vlo), np.nan, c)
    out = np.array(pts)
    for k in range(dims):
        w = along == k
        out[w, k] = c[w]
    return out


def _zero_lines(f, a, b, c, d, n):
    """the curve f(x, y) = 0 in [a, b] x [c, d]: its lines' points (rows x and y), a NaN after each line"""
    _admit(n, 2, "fimplicit's grid")
    gx, gy = np.linspace(a, b, n), np.linspace(c, d, n)
    X, Y = np.meshgrid(gx, gy)
    V = _values(f, np.array(X).reshape(-1), np.array(Y).reshape(-1), infinite=True, check=True).reshape((n, n))
    lines = P.contour_lines(P._colvec(gx.tolist()), P._colvec(gy.tolist()), _m._unmat(_signs(V)), [0.0])
    if not lines:
        return np.zeros((2, 0))
    sizes = [len(xs) for _, xs, _ in lines]
    pts = np.array([[x for _, xs, _ in lines for x in xs], [y for _, _, ys in lines for y in ys]]).T
    pts = _to_zero(f, np.array(pts), [gx, gy], V.T)
    out, k = [], 0
    gap = np.full((1, 2), np.nan)
    for m in sizes:
        q = pts[k:k + m]
        q = np.where(np.isnan(q).any(axis=1).reshape((-1, 1)), np.nan, q)
        out += [q, gap]
        k += m
    return np.concatenate(out).T


def _zero_surface(f, box, n):
    """(faces, vertices) of the surface f(x, y, z) = 0 in the box: triangles, 1-based"""
    from _matlab_numeric import isosurface_mesh
    _admit(n, 3, "fimplicit3's grid")
    gx, gy, gz = [np.linspace(a, b, n) for a, b in box]
    # (V[i, j, k] is f(x(j), y(i), z(k)), as isosurface takes it)
    i, j, k = [np.array(t).reshape(-1) for t in np.meshgrid(np.arange(n), np.arange(n), np.arange(n), indexing="ij")]
    V = _values(f, gx[j], gy[i], gz[k], infinite=True, check=True).reshape((n, n, n))
    F, Q, _ = isosurface_mesh(gx, gy, gz, _signs(V), 0.0)
    if not F.size:
        return np.zeros((0, 3)), np.zeros((0, 3))
    Q = _to_zero(f, np.array(Q), [gx, gy, gz], V.transpose(1, 0, 2))
    ok = ~np.isnan(Q).any(axis=1)
    F = F[ok[F.astype(np.int64) - 1].all(axis=1)]
    return (F, np.where(np.isnan(Q), 0.0, Q)) if F.size else (np.zeros((0, 3)), np.zeros((0, 3)))


# ------------------------------------------------------------------ what the objects are made from

def _function(v, what="The function to plot"):
    if not _m._iscallable(v):
        raise _err("%s must be a function handle, such as @(x,y) x.*y; %s is not supported in Sagebrush here."
                   % (what, "text" if _m._istext(v) else "a " + _m.class_(v)))
    return v


def _interval(v, pairs):
    """[min max] for each of the pairs variables, from [min max] for all of them or a pair for each"""
    if _m._istext(v) or not _m._isnumlike(v) or _m._numel(v) not in (2, 2 * pairs) or _m._farr(v).dtype.kind == "c":
        raise _err("The interval must be a real vector [min max]%s." % (
            "" if pairs == 1 else " or a vector of %d elements, a minimum and a maximum for each variable" % (2 * pairs)))
    t = P._vec(v)
    t = t * pairs if len(t) == 2 else t
    out = [(t[2 * k], t[2 * k + 1]) for k in range(pairs)]
    if any(not (math.isfinite(a) and math.isfinite(b) and a < b and math.isfinite(b - a)) for a, b in out):
        raise _err("The interval's ends must be finite, each minimum less than its maximum.")
    return out


def _count(v, name):
    if _m._istext(v) or not _m._isnumlike(v) or _m._numel(v) != 1 or _m._farr(v).dtype.kind == "c" \
            or not math.isfinite(P._f(v)) or P._f(v) != math.floor(P._f(v)) or P._f(v) < 2:
        raise _err("%s must be a whole number, 2 or more." % name)
    return int(P._f(v))


def _pair(r):
    return P._colvec([r[0], r[1]])


class _FunPlot:
    """what the function objects share: the properties the data come from (FUNS, RANGES and MeshDensity), and the data
    computed again when one of them is set; data(p) gives the data's properties from those in p"""
    FUNS = ("Function",)
    RANGES = ("XRange", "YRange")
    DENSITY = 71
    READONLY = ("XData", "YData", "ZData")
    SHOWN = ()

    def fun_defaults(self):
        d = {k: np.zeros((0, 0)) for k in self.FUNS}
        for k in self.RANGES:
            d[k], d[k + "Mode"] = _pair((-5.0, 5.0)), _m.Char("auto")
        d["MeshDensity"] = float(self.DENSITY)
        return d

    @classmethod
    def source(cls, k, v):
        """{property: value} for a source property k set to v, checked; None when k is another property"""
        if k in cls.FUNS:
            return {k: _function(v, k)}
        if k in cls.RANGES:
            return {k: _pair(_interval(v, 1)[0]), k + "Mode": _m.Char("manual")}
        if k == "MeshDensity":
            return {k: float(_count(v, k))}
        if k.endswith("Mode") and k[:-4] in cls.RANGES:
            t = _m._text(v).lower() if _m._istext(v) else ""
            if t not in ("auto", "manual"):
                raise _err("%s must be 'auto' or 'manual'." % k)
            return {k: _m.Char(t), k[:-4]: _pair((-5.0, 5.0))} if t == "auto" else {k: _m.Char(t)}
        return None

    @classmethod
    def ranges(cls, p):
        return [tuple(P._vec(p[k])) for k in cls.RANGES]

    def set_prop(self, k, value):
        if k in self.READONLY:
            raise _err("The '%s' property is read-only." % k, "MATLAB:class:SetProhibited")
        new = self.source(k, value)
        if new is None:
            super().set_prop(k, value)
            return
        # (everything computed before anything changes: a refused value, or the function's error, leaves the object)
        p = dict(self.props)
        p.update(new)
        p.update(self.data(p))
        self.props.update(p)
        self.renew()

    def renew(self):
        pass

    def blocks(self):
        """the short display: the properties the object's page shows"""
        w = max(len(k) for k in self.SHOWN)
        rows = []
        for k in self.SHOWN:
            v = self.get_prop(k)
            rows.append("    %s: %s" % (k.rjust(w), _m._text(v) if k == "Fill" else _m._brief(v, False)))
        return ["  %s with properties:" % self._mclass.split(".")[-1]], ["\n".join(rows) + "\n\n  Show all properties"]


class ParameterizedFunctionLine(_FunPlot, P.Line):
    """fplot3's line: (XFunction(t), YFunction(t), ZFunction(t)) for t in TRange"""
    _mclass = "matlab.graphics.function.ParameterizedFunctionLine"
    TYPE = "parameterizedfunctionline"
    FUNS = ("XFunction", "YFunction", "ZFunction")
    RANGES = ("TRange",)
    DENSITY = 23
    SHOWN = FUNS + ("Color", "LineStyle", "LineWidth")

    def defaults(self):
        return dict(P.Line.defaults(self), **self.fun_defaults())

    @classmethod
    def data(cls, p):
        (a, b), = cls.ranges(p)
        Y = _curve([p[k] for k in cls.FUNS], a, b, int(P._f(p["MeshDensity"])))
        return {k: P._colvec(y.tolist()) for k, y in zip(("XData", "YData", "ZData"), Y)}


class ImplicitFunctionLine(_FunPlot, P.Line):
    """fimplicit's line: Function(x, y) = 0 for x in XRange and y in YRange, which the axes shows whole"""
    _mclass = "matlab.graphics.function.ImplicitFunctionLine"
    TYPE = "implicitfunctionline"
    DENSITY = 151
    SHOWN = ("Function", "Color", "LineStyle", "LineWidth")

    def defaults(self):
        return dict(P.Line.defaults(self), **self.fun_defaults())

    @classmethod
    def data(cls, p):
        (a, b), (c, d) = cls.ranges(p)
        Q = _zero_lines(p["Function"], a, b, c, d, int(P._f(p["MeshDensity"])))
        return {"XData": P._colvec(Q[0].tolist()), "YData": P._colvec(Q[1].tolist()), "ZData": P._colvec([0.0] * Q.shape[1])}

    def extent(self, axis):
        return tuple(P._vec(self.props[axis.upper() + "Range"])) if axis in "xy" else P.Line.extent(self, axis)


class FunctionContour(_FunPlot, P.Contour):
    """fcontour's contour lines, or filled contours, of Function(x, y)"""
    _mclass = "matlab.graphics.function.FunctionContour"
    TYPE = "functioncontour"
    READONLY = ("XData", "YData", "ZData", "ContourMatrix")
    SHOWN = ("Function", "LineColor", "LineStyle", "LineWidth", "Fill", "LevelList")

    def defaults(self):
        return dict(P.Contour.defaults(self), LevelListMode=_m.Char("auto"), LevelStep=0.0, LevelStepMode=_m.Char("auto"),
                    **self.fun_defaults())

    @classmethod
    def data(cls, p):
        (a, b), (c, d) = cls.ranges(p)
        X, Y, (Z,) = _grid([p["Function"]], a, b, c, d, int(P._f(p["MeshDensity"])), "fcontour's grid")
        return {"XData": _m._unmat(X), "YData": _m._unmat(Y), "ZData": _m._unmat(Z)}

    def renew(self):
        if _m._text(self.props["LevelListMode"]) != "auto":
            return
        step = P._f(self.props["LevelStep"])
        z = [t for t in P._vec(self.props["ZData"]) if t == t]
        if _m._text(self.props["LevelStepMode"]) == "auto" or not z:
            L = P._levels(self.props["ZData"], None)
        else:
            k0, k1 = math.ceil(min(z) / step), math.floor(max(z) / step)
            _m._admit_bytes(max(k1 - k0 + 1, 0) * 32, "A contour's levels")
            L = [k * step for k in range(k0, k1 + 1)]
        self.props["LevelList"] = P._colvec(L)

    def set_prop(self, k, value):
        if k == "LevelList":
            if _m._istext(value) or not _m._isnumlike(value) or _m._farr(value).dtype.kind == "c" \
                    or not all(math.isfinite(t) for t in P._vec(value)):
                raise _err("LevelList must be a vector of finite real values.")
            self.props[k], self.props["LevelListMode"] = P._colvec(P._vec(value)), _m.Char("manual")
        elif k == "LevelStep":
            if _m._istext(value) or not _m._isnumlike(value) or _m._numel(value) != 1 or not 0 < P._f(value) < math.inf:
                raise _err("LevelStep must be a positive number.")
            self.props.update({k: float(P._f(value)), "LevelStepMode": _m.Char("manual"), "LevelListMode": _m.Char("auto")})
            self.renew()
        elif k in ("LevelListMode", "LevelStepMode"):
            t = _m._text(value).lower() if _m._istext(value) else ""
            if t not in ("auto", "manual") or k == "LevelStepMode" and t == "manual" and not P._f(self.props["LevelStep"]):
                raise _err("%s must be 'auto' or 'manual'%s." % (k, " (set LevelStep for 'manual')" if k == "LevelStepMode" else ""))
            self.props[k] = _m.Char(t)
            if k == "LevelStepMode" and t == "auto":
                self.props["LevelStep"] = 0.0
            self.renew()
        else:
            _FunPlot.set_prop(self, k, value)

    def get_prop(self, k):
        return P.contour_matrix(self.lines()) if k == "ContourMatrix" else P.Contour.get_prop(self, k)


class _Edges:
    """a surface's LineStyle 'none': no edges are drawn, while EdgeColor keeps its value; no markers"""
    edge = None

    def set_prop(self, k, value):
        if k == "Marker" and not (_m._istext(value) and _m._text(value).lower() == "none"):
            raise _err("Markers on a surface are not supported in Sagebrush.")
        if k == "EdgeColor" and self.edge is not None:
            self.edge = value
            return
        if k == "LineStyle":
            none = _m._istext(value) and _m._text(value).lower() == "none"
            if none and self.edge is None:
                self.edge, self.props["EdgeColor"] = self.props["EdgeColor"], _m.Char("none")
            elif not none and self.edge is not None:
                self.props["EdgeColor"], self.edge = self.edge, None
        super().set_prop(k, value)

    def get_prop(self, k):
        return self.edge if k == "EdgeColor" and self.edge is not None else super().get_prop(k)


class FloorContour(P.Patch):
    """the contour lines of a surface, on the floor of its axes (the lower end of ZLim, wherever that is)"""
    _mclass = "matlab.graphics.chart.primitive.Contour"
    TYPE = "contour"

    def defaults(self):
        return dict(P.Patch.defaults(self), FaceColor=_m.Char("none"), EdgeColor=_m.Char("flat"), LineColor=_m.Char("flat"),
                    LevelList=np.zeros((0, 1)), Marker=_m.Char("none"))

    def put(self, X, Y, Z, levels=None):
        """the lines of Z (contour's own levels unless given), as faces that a NaN corner keeps open"""
        L = P._levels(Z, None) if levels is None else levels
        lines = P.contour_lines(X, Y, Z, L)
        self.props.update({"XData": X, "YData": Y, "ZData": Z, "LevelList": P._colvec(L), "Faces": np.zeros((0, 0)),
                           "Vertices": np.zeros((0, 0)), "FaceVertexCData": np.zeros((0, 0))})
        if lines:
            total, width = sum(len(xs) for _, xs, _ in lines), max(len(xs) for _, xs, _ in lines) + 1
            F = np.full((len(lines), width), np.nan)
            k = 1
            for i, (_, xs, _) in enumerate(lines):
                F[i, :len(xs)] = np.arange(k, k + len(xs))
                F[i, len(xs)] = total + 1
                k += len(xs)
            V = [(x, y, 0.0) for _, xs, ys in lines for x, y in zip(xs, ys)] + [(math.nan, math.nan, math.nan)]
            C = [[level] for level, xs, _ in lines for _ in xs] + [[math.nan]]
            self.props.update({"Faces": _m._unmat(F), "Vertices": _m._unmat(np.array(V)), "FaceVertexCData": _m._unmat(np.array(C))})
        self.touch()

    def set_prop(self, k, value):
        if k in ("XData", "YData", "ZData", "Faces", "Vertices"):
            raise _err("The '%s' property of contour lines below a surface can't be set in Sagebrush." % k)
        if k == "LevelList":
            self.put(self.props["XData"], self.props["YData"], self.props["ZData"], P._vec(value))
            return
        if k == "LineColor":
            self.props["EdgeColor"] = value
        P.GObj.set_prop(self, k, value)

    def used(self, corners_allowed=None):
        u = P.Patch.used(self, corners_allowed)
        if u:
            V = np.array(u[1])
            V[:, 2] = np.where(np.isnan(V[:, 2]), np.nan, P._vec(self.parent.get_prop("ZLim"))[0])
            u = (u[0], V, u[2])
        return u

    def extent(self, axis):
        return None

    def crange(self):
        return None


class FunctionSurface(_Edges, _FunPlot, P.Surface):
    """fsurf's and fmesh's surface z = Function(x, y); with ShowContours, its contour lines below it, an object of the
    axes with a hidden handle"""
    _mclass = "matlab.graphics.function.FunctionSurface"
    TYPE = "functionsurface"
    DENSITY = 35
    READONLY = ("XData", "YData", "ZData", "CData")
    SHOWN = ("Function", "EdgeColor", "LineStyle", "FaceColor")
    floor = None

    def defaults(self):
        return dict(P.Surface.defaults(self), FaceColor=_m.Char("interp"), EdgeColor=P._rgb_value(_GRAY), Marker=_m.Char("none"),
                    ShowContours=_m.Char("off"), **self.fun_defaults())

    @classmethod
    def data(cls, p):
        (a, b), (c, d) = cls.ranges(p)
        U, V, W = _grid([p[k] for k in cls.FUNS], a, b, c, d, int(P._f(p["MeshDensity"])), "A surface's grid")
        X, Y, Z = [U, V] + W if len(W) == 1 else W
        z = _m._unmat(Z)
        return {"XData": _m._unmat(X), "YData": _m._unmat(Y), "ZData": z, "CData": z}

    def renew(self):
        on = _m._text(self.props["ShowContours"]) == "on" and self.valid
        if self.floor is not None and self.floor.valid and not on:
            self.floor.delete()
            self.floor = None
        if on:
            if self.floor is None or not self.floor.valid:
                self.floor = FloorContour(self.parent, HandleVisibility=_m.Char("off"))
            self.floor.props["Visible"] = self.props["Visible"]
            self.floor.put(self.props["XData"], self.props["YData"], self.props["ZData"])

    def set_prop(self, k, value):
        super().set_prop(k, value)
        if k == "ShowContours":
            self.renew()
        elif k == "Visible" and self.floor is not None:
            self.floor.props[k] = value

    def set_parent(self, new):
        super().set_parent(new)
        if self.floor is not None and self.floor.valid:
            self.floor.set_parent(new)

    def delete(self):
        if self.floor is not None and self.floor.valid:
            self.floor.delete()
        super().delete()


class ParameterizedFunctionSurface(FunctionSurface):
    """fsurf's and fmesh's surface (XFunction(u, v), YFunction(u, v), ZFunction(u, v))"""
    _mclass = "matlab.graphics.function.ParameterizedFunctionSurface"
    TYPE = "parameterizedfunctionsurface"
    FUNS = ("XFunction", "YFunction", "ZFunction")
    RANGES = ("URange", "VRange")
    SHOWN = FUNS + ("EdgeColor", "LineStyle", "FaceColor")


class ImplicitFunctionSurface(_Edges, _FunPlot, P.Patch):
    """fimplicit3's surface Function(x, y, z) = 0, as triangles colored by z, in ranges which the axes shows whole"""
    _mclass = "matlab.graphics.function.ImplicitFunctionSurface"
    TYPE = "implicitfunctionsurface"
    RANGES = ("XRange", "YRange", "ZRange")
    DENSITY = 35
    READONLY = ("XData", "YData", "ZData", "CData", "Faces", "Vertices", "FaceVertexCData")
    SHOWN = ("Function", "EdgeColor", "LineStyle", "FaceColor")

    def defaults(self):
        return dict(P.Patch.defaults(self), FaceColor=_m.Char("interp"), EdgeColor=P._rgb_value(_GRAY), Marker=_m.Char("none"),
                    **self.fun_defaults())

    @classmethod
    def data(cls, p):
        F, Q = _zero_surface(p["Function"], cls.ranges(p), int(P._f(p["MeshDensity"])))
        return {"Faces": _m._unmat(F), "Vertices": _m._unmat(Q), "FaceVertexCData": _m._unmat(Q[:, 2:3])}

    def extent(self, axis):
        return tuple(P._vec(self.props[axis.upper() + "Range"]))


# ------------------------------------------------------------------ the f functions

def _arguments(name, args, classes):
    """(axes or None, class, source properties, LineSpec or None, other properties) from the arguments of name, all
    checked; classes: {number of functions: class}"""
    args = list(args)
    ax = None
    if args and isinstance(args[0], P.Axes):
        ax = args.pop(0)
        ax.check_valid()
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    n = 0
    while n < len(args) and _m._iscallable(args[n]):
        n += 1
    if n not in classes:
        if n < max(classes):
            _function(args[n] if n < len(args) else _err_missing(name, classes))
        raise _err("%s takes %s." % (name, " or ".join("%d function%s" % (k, "" if k == 1 else "s") for k in sorted(classes))))
    cls = classes[n]
    p = {k: v for k, v in cls.fun_defaults(cls).items()}
    p.update(zip(cls.FUNS, args[:n]))
    rest = args[n:]
    if rest and not _m._istext(rest[0]):
        for k, r in zip(cls.RANGES, _interval(rest.pop(0), len(cls.RANGES))):
            p[k], p[k + "Mode"] = _pair(r), _m.Char("manual")
    spec = None
    if rest and P._islinespec(rest[0]):
        spec = _m._text(rest.pop(0))
    if len(rest) % 2 or not all(_m._istext(t) for t in rest[::2]):
        raise _err("%s: after the function, the interval and the line specification come names and values, in pairs." % name)
    props = {}
    names = {k.lower(): k for k in p}
    for k, v in zip(rest[::2], rest[1::2]):
        k = _m._text(k)
        if k.lower() == "parent" and isinstance(v, P.Axes):
            v.check_valid()
            ax = v
        elif k.lower() in names:
            p.update(cls.source(names[k.lower()], v))
        else:
            props[k] = v
    return ax, cls, p, spec, props


def _err_missing(name, classes):
    raise _err("Not enough input arguments: %s needs %s." % (name, " or ".join("%d function%s" % (k, "" if k == 1 else "s")
                                                                                for k in sorted(classes))), "MATLAB:minrhs")


def _one_output(name, nargout, v):
    if nargout > 1:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    return v if nargout else _m.NOVAL


def _start(ax, three):
    """the axes ready for a new plot, in the 3-D view when three and hold is off"""
    ax = ax if ax is not None else P.gca().plain()
    view3 = three and not ax.holding()
    ax.newplot()
    if view3:
        ax.props["View"] = P._colvec(_VIEW3)
    return ax


def _line(name, nargout, args, cls, n, three):
    if nargout > 1:
        _one_output(name, nargout, None)
    ax, cls, p, spec, props = _arguments(name, args, {n: cls})
    p.update(cls.data(p))
    return _one_output(name, nargout, P._new_line(_start(ax, three), cls, spec, props, **p))


def _surface(name, nargout, args, classes, **look):
    if nargout > 1:
        _one_output(name, nargout, None)
    ax, cls, p, spec, props = _arguments(name, args, classes)
    color, ls, marker = P._linespec(spec) if spec else (None, None, None)
    if marker:
        raise _err("%s: markers on %s are not supported in Sagebrush." % (name, "contour lines" if cls is FunctionContour else "a surface"))
    p.update(cls.data(p))
    s = cls(_start(ax, cls is not FunctionContour), **dict(look, **p))
    if ls:
        s.props["LineStyle"] = _m.Char(ls)
    if color is not None:
        s.props["LineColor" if cls is FunctionContour else "EdgeColor"] = P._rgb_value(color)
    s.renew()
    P._make(s, props)
    return _one_output(name, nargout, s)


@bi("fcontour")
def fcontour_(nargout, *args):
    """fcontour(f), fcontour(f, [min max] or [xmin xmax ymin ymax]), then a LineSpec and properties: contour lines of
    f(x, y)"""
    return _surface("fcontour", nargout, args, {1: FunctionContour})


@bi("fsurf")
def fsurf_(nargout, *args):
    """fsurf(f), fsurf(funx, funy, funz), then an interval, a LineSpec and properties: the surface z = f(x, y), or
    (funx(u, v), funy(u, v), funz(u, v))"""
    return _surface("fsurf", nargout, args, {1: FunctionSurface, 3: ParameterizedFunctionSurface})


@bi("fmesh")
def fmesh_(nargout, *args):
    """fmesh(f), fmesh(funx, funy, funz), ...: fsurf's surface as a mesh, white faces and edges colored by height"""
    return _surface("fmesh", nargout, args, {1: FunctionSurface, 3: ParameterizedFunctionSurface},
                    FaceColor=P._rgb_value((1, 1, 1)), EdgeColor=_m.Char("interp"))


@bi("fimplicit3")
def fimplicit3_(nargout, *args):
    """fimplicit3(f), fimplicit3(f, [min max] or [xmin xmax ymin ymax zmin zmax]), then a LineSpec and properties: the
    surface f(x, y, z) = 0"""
    return _surface("fimplicit3", nargout, args, {1: ImplicitFunctionSurface})


@bi("fimplicit")
def fimplicit_(nargout, *args):
    """fimplicit(f), fimplicit(f, [min max] or [xmin xmax ymin ymax]), then a LineSpec and properties: the curve
    f(x, y) = 0"""
    return _line("fimplicit", nargout, args, ImplicitFunctionLine, 1, False)


@bi("fplot3")
def fplot3_(nargout, *args):
    """fplot3(funx, funy, funz), fplot3(funx, funy, funz, [tmin tmax]), then a LineSpec and properties: the curve
    (funx(t), funy(t), funz(t))"""
    return _line("fplot3", nargout, args, ParameterizedFunctionLine, 3, True)


# ------------------------------------------------------------------ the ez functions

_WORD = re.compile(r"(?<![\w.])(?:\d+\.?\d*|\.\d+)(?:[eEdD][-+]?\d+)?[ij]?(?!\w)|[A-Za-z]\w*")
_CONSTANTS = {"i", "j", "pi", "Inf", "inf", "NaN", "nan", "eps"}


def _variables(text):
    """the names in an expression that are neither constants nor called as functions"""
    out = set()
    for m in _WORD.finditer(text):
        w = m.group()
        if not w[0].isalpha() or w in _CONSTANTS or text[m.end():].lstrip().startswith("("):
            continue
        if len(w) > 1 and w in _m._B:
            raise _err("In '%s', %s is a function: give a function handle instead of text." % (text, w))
        out.add(w)
    return out


def _from_text(names, expression, typed):
    """the function of the variables names whose value is the expression, translated by the host as a file's is"""
    import builtins
    host = getattr(builtins, "__pyjs_host__", None)
    if host is None:
        raise _err("A function given as text is not supported in Sagebrush here: use a function handle.")
    py = host("matlab_path_file", "function r = ezfun(%s)\nr = %s;\nend\n" % (", ".join(names), expression), "ezfun", "ezfun.m", "")
    ns = {"__name__": "_matlab_file_ezfun", "_mpath": ""}
    try:
        exec(py.partition("\n")[2], ns)
    except _m.MatlabError:
        # (what the host makes of a syntax error)
        raise _err("'%s' is not an expression that can be plotted." % typed)
    return next(v for v in ns.values() if type(v) is _m.Function)


class _Ez:
    """a function given to an ez function: a handle, or text to be made one (fn, once its variables are known)"""

    def __init__(self, v):
        self.fn = self.text = None
        self.names = set()
        if _m._iscallable(v):
            self.fn = v
            t = _m.func2str_text(v)
            m = re.match(r"@\(([^()]*)\)\s*(.*)$", t, re.S)
            self.given = [w.strip() for w in m.group(1).split(",") if w.strip()] if m else None
            self.shown = m.group(2) if m else None
            return
        self.text = self.shown = _m._text(v).strip()
        if not self.text or re.search(r"['\";=%\n]|\.\.\.", self.text):
            raise _err("The text of a function to plot must be an expression in its variables, such as 'x^2 - y'.")
        if re.fullmatch(r"[A-Za-z]\w+", self.text) and self.text in _m._B and self.text not in _CONSTANTS:
            # (the name of a function: the function)
            self.fn, self.text, self.given, self.shown = _m._B["str2func"].call(1, [v]), None, None, None
            return
        self.names = _variables(self.text)

    def arity(self):
        """how many variables a handle takes, as far as it can be told (1 otherwise)"""
        if self.given is not None:
            return len(self.given)
        f = self.fn
        if type(f) is _m.Handle:
            f = f.target if f.target is not None else _m._handle_target(f.name, f.file)
        return f.nin if type(f) is _m.Function else getattr(f, "lo", 1)

    def bind(self, names):
        if self.text is not None:
            # (in text, * / and ^ are elementwise, as the pages say)
            self.fn = _from_text(names, re.sub(r"(?<!\.)([*/^])", r".\1", self.text), self.text)
        elif self.shown is None:
            self.shown = "%s(%s)" % (_m.func2str_text(self.fn).lstrip("@"), ",".join(names))


def _names(fs, want, default):
    """the variables' names, want of them: the texts' in alphabetical order, a handle's own, or the default ones"""
    names = sorted(set().union(*[f.names for f in fs]))
    if len(names) > want:
        raise _err("The functions to plot have more than %d variable%s: %s." % (want, "" if want == 1 else "s", ", ".join(names)))
    if len(names) == want:
        return names
    if all(f.text is None for f in fs):
        given = [f.given for f in fs if f.given is not None and len(f.given) == want]
        return given[0] if given else list(default)
    if want == 1:
        return list(default)
    for pair in (default, ("x", "y"), ("u", "v"), ("s", "t")):
        if set(names) <= set(pair):
            return list(pair)
    raise _err("The function has the one variable %s: name two, or use a function handle, so that it is known which is which."
               % names[0])


def _ez(name, args, counts, options=(), figure=False):
    """(axes or None, functions, the numeric arguments) of an ez function"""
    args = list(args)
    ax = None
    if args and isinstance(args[0], P.Axes):
        ax = args.pop(0)
        ax.check_valid()
    if figure and ax is None and len(args) > 1 and isinstance(args[-1], P.Figure):
        fig = args.pop()
        fig.check_valid()
        ax = fig
    fs, nums = [], []
    for v in args:
        t = _m._text(v).strip().lower() if _m._istext(v) else None
        if fs and t in options:
            raise _err("%s: the option '%s' is not supported in Sagebrush." % (name, t))
        if (t is not None or _m._iscallable(v)) and not nums:
            fs.append(v)
        elif t is None and _m._isnumlike(v):
            nums.append(v)
        else:
            raise _err("%s: unexpected argument of class %s." % (name, _m.class_(v)))
    if not fs:
        raise _err("Not enough input arguments: %s needs a function." % name, "MATLAB:minrhs")
    if len(fs) not in counts:
        raise _err("%s takes %s." % (name, " or ".join("%d function%s" % (k, "" if k == 1 else "s") for k in counts)))
    return ax, [_Ez(f) for f in fs], nums


def _titled(ax, text, **labels):
    """the title and the axis labels, as plain text"""
    if len(text) > 70:
        text = text[:67] + "..."
    for t, s in [(ax.title, text)] + [(getattr(ax, k), v) for k, v in labels.items()]:
        t.props["String"], t.props["Interpreter"] = _m.Char(s), _m.Char("none")
    ax.touch()


def _axes_of(ax):
    """the axes to plot in: those given, or the given figure's, which becomes the current one"""
    if isinstance(ax, P.Figure):
        P._select(ax)
        ax = None
    return ax if ax is not None else P.gca().plain()


def _parametric(fs):
    return ", ".join("%s = %s" % (k, f.shown) for k, f in zip("xyz", fs))


class ZeroContour(P.Contour):
    """ezplot's f(x, y) = 0: a contour object whose line at level 0 is fimplicit's"""
    zero = None

    def lines(self):
        if self.zero is None or P._vec(self.props["LevelList"]) != [0.0]:
            return P.Contour.lines(self)
        out, run = [], []
        for x, y in zip(*self.zero.tolist()):
            if x == x and y == y:
                run.append((x, y))
                continue
            if len(run) > 1:
                out.append((0.0, [q[0] for q in run], [q[1] for q in run]))
            run = []
        return out

    def set_prop(self, k, value):
        if k in ("XData", "YData", "ZData"):
            self.zero = None
        P.Contour.set_prop(self, k, value)

    def get_prop(self, k):
        return P.contour_matrix(self.lines()) if k == "ContourMatrix" else P.Contour.get_prop(self, k)


@bi("ezplot")
def ezplot_(nargout, *args):
    """ezplot(f): y = f(x), or f(x, y) = 0; ezplot(funx, funy): a parametric curve; then an interval and a figure, or
    the axes first"""
    if nargout > 1:
        _one_output("ezplot", nargout, None)
    ax, fs, nums = _ez("ezplot", args, (1, 2), figure=True)
    if len(nums) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    tau = 2 * math.pi
    two = len(fs) == 1 and (len(fs[0].names) if fs[0].text is not None else fs[0].arity()) >= 2
    if two:
        (a, b), (c, d) = _interval(nums[0], 2) if nums else [(-tau, tau)] * 2
        names = _names(fs, 2, ("x", "y"))
        f = fs[0]
        f.bind(names)
        n = ImplicitFunctionLine.DENSITY
        zero = _zero_lines(f.fn, a, b, c, d, n)
        X, Y, (Z,) = _grid([f.fn], a, b, c, d, n, "ezplot's grid")
        ax = _start(_axes_of(ax), False)
        h = ZeroContour(ax, XData=_m._unmat(X), YData=_m._unmat(Y), ZData=_m._unmat(Z), LevelList=P._colvec([0.0]))
        h.zero = zero
        _titled(ax, f.shown + " = 0", xlabel=names[0], ylabel=names[1])
        return _one_output("ezplot", nargout, h)
    param = len(fs) == 2
    (a, b), = _interval(nums[0], 1) if nums else [(0.0, tau) if param else (-tau, tau)]
    names = _names(fs, 1, ("t" if param else "x",))
    for f in fs:
        f.bind(names)
    # (as many points as fplot's 23, and those _curve adds)
    if param:
        D = _curve([f.fn for f in fs], a, b, 23)
    else:
        same = _m.Builtin(lambda nargout, t: t, "t")
        D = _curve([same, fs[0].fn], a, b, 23)
    ax = _axes_of(ax)
    holding = ax.holding()
    h = P._line_args(ax, [P._colvec(D[0].tolist()), P._colvec(D[1].tolist())])[0]
    if param:
        _titled(ax, _parametric(fs), xlabel="x", ylabel="y")
    else:
        if not holding:
            ax.props["XLimitMethod"] = _m.Char("tight")
            y = np.interp(np.linspace(a, b, 401), D[0], D[1]) if not np.isnan(D).any() else _values(fs[0].fn, np.linspace(a, b, 401))
            y = np.sort(y[np.isfinite(y)])
            if np.isnan(D).any() and y.size > 50:
                # (poles: the axes shows the range of all but the 2% of values at each end, when the rest is much larger)
                lo, hi = float(y[y.size // 50]), float(y[-1 - y.size // 50])
                all_ = D[1][np.isfinite(D[1])]
                if hi > lo and float(all_.max() - all_.min()) > 8 * (hi - lo):
                    ax.mset("YLim", P._colvec(P._nice_limits(lo, hi)))
        _titled(ax, fs[0].shown, xlabel=names[0], ylabel="y" if names[0] != "y" else "x")
    return _one_output("ezplot", nargout, h)


@bi("ezplot3")
def ezplot3_(nargout, *args):
    """ezplot3(funx, funy, funz), ezplot3(funx, funy, funz, [tmin tmax]): the curve (funx(t), funy(t), funz(t))"""
    if nargout > 1:
        _one_output("ezplot3", nargout, None)
    ax, fs, nums = _ez("ezplot3", args, (3,), ("animate",))
    if len(nums) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    (a, b), = _interval(nums[0], 1) if nums else [(0.0, 2 * math.pi)]
    names = _names(fs, 1, ("t",))
    for f in fs:
        f.bind(names)
    D = _curve([f.fn for f in fs], a, b, 23)
    ax = _axes_of(ax)
    h = P.plot3_(1, [ax] + [P._colvec(r.tolist()) for r in D])
    _titled(ax, _parametric(fs), xlabel="x", ylabel="y", zlabel="z")
    return _one_output("ezplot3", nargout, h)


def _ez_grid(name, args, counts, options=()):
    """(axes, X, Y, Z, title, labels) of an ez function of two variables: an interval and a number n of points, by their
    sizes"""
    ax, fs, nums = _ez(name, args, counts, options)
    box, n = None, None
    for v in nums:
        if _m._numel(v) == 1 and n is None:
            n = _count(v, "%s: the number of points n" % name)
        elif _m._numel(v) != 1 and box is None and n is None:
            box = _interval(v, 2)
        else:
            raise _err("%s: after the functions come the interval, a vector, and the number of points, a scalar." % name)
    (a, b), (c, d) = box or [(-2 * math.pi, 2 * math.pi)] * 2
    param = len(fs) == 3
    names = _names(fs, 2, ("u", "v") if param else ("x", "y"))
    for f in fs:
        f.bind(names)
    U, V, W = _grid([f.fn for f in fs], a, b, c, d, n or 60, "%s's grid" % name)
    X, Y, Z = [_m._unmat(M) for M in (W if param else [U, V] + W)]
    if param:
        return _axes_of(ax), X, Y, Z, _parametric(fs), {"xlabel": "x", "ylabel": "y", "zlabel": "z"}
    return _axes_of(ax), X, Y, Z, fs[0].shown, {"xlabel": names[0], "ylabel": names[1]}


def _ez_contour(name, nargout, args, filled):
    if nargout > 1:
        _one_output(name, nargout, None)
    ax, X, Y, Z, title, labels = _ez_grid(name, args, (1,))
    h = P._contour([ax, X, Y, Z], filled, 0)
    _titled(ax, title, **labels)
    return _one_output(name, nargout, h)


def _ez_surface(name, nargout, args, mesh, below):
    if nargout > 1:
        _one_output(name, nargout, None)
    ax, X, Y, Z, title, labels = _ez_grid(name, args, (1, 3), ("circ",))
    h = P._surface([ax, X, Y, Z], mesh)
    if below:
        c = FloorContour(ax)
        c.put(X, Y, Z)
        h = _m.HandleArr([h, c], (2, 1))
    _titled(ax, title, **labels)
    return _one_output(name, nargout, h)


@bi("ezcontour")
def ezcontour_(nargout, *args):
    """ezcontour(f), ezcontour(f, interval, n): contour's lines of f(x, y) on an n-by-n grid (60 unless given)"""
    return _ez_contour("ezcontour", nargout, args, False)


@bi("ezcontourf")
def ezcontourf_(nargout, *args):
    """ezcontourf(f), ezcontourf(f, interval, n): contourf's filled contours of f(x, y)"""
    return _ez_contour("ezcontourf", nargout, args, True)


@bi("ezmesh")
def ezmesh_(nargout, *args):
    """ezmesh(f), ezmesh(funx, funy, funz), then an interval and n: mesh's surface of f(x, y), or a parametric one"""
    return _ez_surface("ezmesh", nargout, args, True, False)


@bi("ezmeshc")
def ezmeshc_(nargout, *args):
    """ezmeshc(f), ezmeshc(funx, funy, funz), ...: ezmesh's surface with its contour lines below"""
    return _ez_surface("ezmeshc", nargout, args, True, True)


@bi("ezsurf")
def ezsurf_(nargout, *args):
    """ezsurf(f), ezsurf(funx, funy, funz), then an interval and n: surf's surface of f(x, y), or a parametric one"""
    return _ez_surface("ezsurf", nargout, args, False, False)


@bi("ezsurfc")
def ezsurfc_(nargout, *args):
    """ezsurfc(f), ezsurfc(funx, funy, funz), ...: ezsurf's surface with its contour lines below"""
    return _ez_surface("ezsurfc", nargout, args, False, True)
