"""MATLAB's delaunay, convhull, convhulln, voronoi, voronoin, boundary and griddata, and triplot, trisurf and trimesh, for
lib/_matlab.py, which loads this file at the first use.

Written from the MathWorks reference pages (R2026b); MATLAB itself wasn't run.  The values are checked against cases worked by hand
(test/matlab-geometry.test.ts) and against the definitions, in fractions, on random points (test/packs/polygons_matlab.py,
triangles_matlab.py).  The triangles, hulls and cells are exact for the points as given.  Their order is Sagebrush's own, where the pages promise none;
what they do promise (convhull counterclockwise and closed, voronoin's first vertex Inf) is kept."""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _B, _bi, _dims, _err, _istext, _numel, _text, _unmat
from _matlab_geometry_classes import DUPLICATES, DelaunayTriangulation, Triangulation, finite, first_of_each, indices, linear, loops, merged, \
    nearest, real, tetrahedra, together, triangles_of, values


def _too_many():
    return _err("Too many input arguments.", "MATLAB:TooManyInputs")


def _points(name, args, dims=(2, 3)):
    """the points of P, or of x and y (and z), in rows"""
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > max(dims):
        raise _too_many()
    P = real(name, args[0]) if len(args) == 1 else together(name, args)
    if P.shape[1] not in dims:
        raise _err("%s: the points must have %s coordinates." % (name, " or ".join({2: "two", 3: "three"}[d] for d in dims)))
    return finite(name, P)


def _flat(name, d):
    return _err("%s: the points lie %s, so there is nothing to compute." % (name, {2: "on one line", 3: "in one plane"}.get(d, "in one hyperplane")))


@_bi("delaunay")
def delaunay_(nargout, *args):
    """T = delaunay(P), delaunay(x, y), delaunay(x, y, z): the Delaunay triangles or tetrahedra, a row of point numbers each"""
    P = _points("delaunay", args)
    first = first_of_each(P)
    kept = np.flatnonzero(first == np.arange(len(P)))
    T = triangles_of(P[kept])
    if not len(T):
        raise _flat("delaunay", P.shape[1])
    if len(kept) < len(P):
        _m.warning_(DUPLICATES + "\n Some point numbers are not in the triangulation.")
    return _unmat(kept[T] + 1.0)


# ------------------------------------------------------------------ convex hulls

@_bi("convhull")
def convhull_(nargout, *args):
    """k = convhull(P), (x, y), (x, y, z), (..., 'Simplify', tf); [k, av]: and the area or volume"""
    args, simplify = list(args), False
    if len(args) > 2 and _istext(args[-2]):
        if _text(args[-2]).lower() != "simplify":
            raise _err("convhull: the only name is Simplify.")
        simplify = _m.cond(args[-1])
        args = args[:-2]
    P = _points("convhull", args)
    from _packs import hulls_hull_exact as side
    got = side.matlab(P, not simplify) if len(P) > P.shape[1] else None
    if got is None:
        raise _flat("convhull", P.shape[1])
    k = _unmat(got[0])
    return [k, got[1]] if nargout > 1 else k


# (Qhull's options that change nothing about an exact hull)
_SAME = {"Qt", "Qx", "Qbb", "Qc", "Qz", "Pp"}


def options(name, opts):
    """Qhull's options as MATLAB takes them: text or a cell array of it; those that would change the result are refused"""
    for o in opts:
        parts = o.a if type(o) is _m.Cell else [] if _numel(o) == 0 else [o]
        for p in parts:
            for w in _text(p).split():
                if w not in _SAME:
                    raise _err("%s: the option %s is not supported in Sagebrush." % (name, w))


@_bi("convhulln")
def convhulln_(nargout, X, *opts):
    """k = convhulln(X), convhulln(X, options): the facets of the convex hull of points in any dimension; [k, vol]: and its volume"""
    if len(opts) > 1:
        raise _too_many()
    options("convhulln", opts)
    P = finite("convhulln", real("convhulln", X))
    d = P.shape[1]
    if d < 2:
        raise _err("convhulln: the points must have two or more coordinates.")
    got = None
    if len(P) > d:
        if d <= 3:
            from _packs import hulls_hull_exact as side
            got = side.hull(P)
        else:
            from _packs import polygons_delaunay_nd as side
            got = side.hull(P)
    if got is None:
        raise _flat("convhulln", d)
    k = _unmat(got[1] + 1.0)
    return [k, float(got[4])] if nargout > 1 else k


# ------------------------------------------------------------------ Voronoi diagrams

def _plane(name, P):
    if P.shape[1] < 2:
        raise _err("%s: the points must have two or more coordinates." % name)
    if P.shape[1] > 2:
        from _packs import polygons_delaunay_nd as side
        got = side.diagram(P) if len(P) > P.shape[1] else None
        if got is None:
            raise _err("%s: the points lie %s, or within rounding of one." % (name, "in one plane" if P.shape[1] == 3 else "in one hyperplane"))
        return got
    from _packs import triangles_power_voronoi as side
    got = side.plane(P)
    if got is side.FLAT:
        raise _err("%s: the points lie on one line, or within rounding of one." % name)
    return got


def cells(name, P, nargout):
    """[V, C]: the Voronoi vertices, the first one Inf, and for each point the numbers of those around its cell"""
    vertices, _, _, starts, corners, owner = _plane(name, P)
    V = _unmat(np.concatenate([np.full((1, P.shape[1]), _math.inf), vertices]))
    if nargout < 2:
        return V
    corners, starts = corners + 2.0, starts.tolist()
    return [V, _m.Cell([_m._box(corners[starts[i]:starts[i + 1]].reshape(-1, 1)) for i in owner.tolist()], (len(P), 1))]


@_bi("voronoin")
def voronoin_(nargout, X, *opts):
    """[V, C] = voronoin(X), voronoin(X, options)"""
    if len(opts) > 1:
        raise _too_many()
    options("voronoin", opts)
    return cells("voronoin", finite("voronoin", real("voronoin", X)), nargout)


def _sides(P, T):
    """the edges between Voronoi vertices (e, 2, 2), and those that go on without end: (start, direction)"""
    if T is None:
        vertices, ridges, ends, _, _, _ = _plane("voronoi", P)
        whole = (ends >= 0).all(axis=1)
        open_ = ~whole & (ends >= 0).any(axis=1)
        start = vertices[ends[open_].max(axis=1)]
        a, b = P[ridges[open_, 0]], P[ridges[open_, 1]]
        way = np.stack([a[:, 1] - b[:, 1], b[:, 0] - a[:, 0]], axis=1)
        # (away from the other points)
        c = _hull_side(P, a, b)
        return vertices[ends[whole]], start, way * c[:, None]
    tr = Triangulation(P, T)
    if not len(T):
        return np.zeros((0, 2, 2)), np.zeros((0, 2)), np.zeros((0, 2))
    C = np.asarray(_m._mat(tr.method("circumcenter", 1, ())))
    t, k = np.nonzero(tr.across() >= 0)
    o = tr.across()[t, k]
    once = t < o
    t, k = np.nonzero(tr.across() == -1)
    a, b = P[T[t, (k + 1) % 3]], P[T[t, (k + 2) % 3]]
    way = np.stack([b[:, 1] - a[:, 1], a[:, 0] - b[:, 0]], axis=1)
    inner = P[T[t, k]] - a
    way[(way * inner).sum(axis=1) > 0] *= -1
    s, u = np.nonzero(tr.across() >= 0)
    return np.stack([C[s[once]], C[o[once]]], axis=1), C[t], way


def _hull_side(P, a, b):
    """1 where all points lie on the left of a to b, and -1 where on the right: a and b are neighbours on the hull"""
    mid = P.mean(axis=0)
    left = (b[:, 0] - a[:, 0]) * (mid[1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (mid[0] - a[:, 0])
    return np.where(left > 0, -1.0, 1.0)


@_bi("voronoi")
def voronoi_(nargout, *args):
    """voronoi(x, y), voronoi(x, y, T), voronoi(DT), voronoi(ax, ...), voronoi(..., LineSpec) draw the Voronoi diagram; h: the
    points' line and the edges'; [vx, vy]: the ends of the edges between two vertices, a column each"""
    args = list(args)
    ax = [args.pop(0)] if args and isinstance(args[0], _m.HandleObj) else []
    spec = [args.pop()] if args and _istext(args[-1]) else []
    T = None
    if len(args) == 1 and isinstance(args[0], Triangulation):
        P, T = args[0].P, args[0].T
        if P.shape[1] != 2:
            raise _err("voronoi is for points in the plane.")
        if type(args[0]) is DelaunayTriangulation and not len(args[0].C):
            T = None
    else:
        if len(args) not in (2, 3):
            raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.",
                       "MATLAB:minrhs" if len(args) < 2 else "MATLAB:TooManyInputs")
        P = finite("voronoi", together("voronoi", args[:2], "x and y"))
        if len(args) == 3:
            T = indices("voronoi", args[2], len(P), "the vertices in T")
            if T.shape[1] != 3:
                raise _err("voronoi: T must have three columns.")
    E, start, way = _sides(P, T)
    if nargout > 1:
        return [_unmat(E[:, :, 0].T), _unmat(E[:, :, 1].T)]
    # (the edges without an end: until they have left the box around the points)
    low, high = P.min(axis=0), P.max(axis=0)
    wide = float((high - low).max())
    with np.errstate(all="ignore"):
        long = 2 * wide + np.abs(start - (low + high) / 2).max(axis=1, initial=0.0)
        way = way / np.sqrt((way * way).sum(axis=1))[:, None] * long[:, None]
    E = np.concatenate([E, np.stack([start, start + way], axis=1)])
    line = np.concatenate([E, np.full((len(E), 1, 2), np.nan)], axis=1).reshape(-1, 2)
    h = _B["plot"].call(1, ax + [_unmat(P[:, 0]), _unmat(P[:, 1]), _m.Char("."), _unmat(line[:, 0]), _unmat(line[:, 1]), spec[0] if spec else _m.Char("-")])
    if wide > 0:
        room = 0.1 * (high - low)
        for f, i in (("xlim", 0), ("ylim", 1)):
            if room[i] > 0:
                _B[f].call(0, ax + [_unmat(np.array([[low[i] - room[i], high[i] + room[i]]]))])
    return h if nargout else _m.NOVAL


# ------------------------------------------------------------------ the boundary around points

@_bi("boundary")
def boundary_(nargout, *args):
    """k = boundary(x, y), boundary(x, y, z), boundary(P), boundary(..., s); [k, v]: and the area or volume inside"""
    args, s = list(args), 0.5
    # (s: one number after points; two numbers are no x and y with an area)
    if len(args) > 1 and _numel(args[-1]) == 1 and _numel(args[0]) != 1:
        shrink = real("boundary", args.pop(), "the shrink factor")
        s = float(shrink[0, 0])
        if not 0 <= s <= 1:
            raise _err("boundary: the shrink factor must be from 0 to 1.")
    P = _points("boundary", args)
    from _packs.shapes_alpha_shape import AlphaShape
    first = first_of_each(P)
    kept = np.flatnonzero(first == np.arange(len(P)))
    Q = np.ascontiguousarray(P[kept])
    d = P.shape[1]
    radii = np.unique(AlphaShape(Q, _math.inf).run("alpha-spectrum")[0]) if len(Q) > d else np.zeros(0)
    if not len(radii):
        raise _flat("boundary", d)
    shape = AlphaShape(Q, _math.inf)
    tight = float(shape.made()["numbers"][2])
    radii = radii[radii >= tight]
    # (the radii at which the shape changes, from the tightest shape of one region to the convex hull: s goes along them)
    alpha = _math.inf if s == 0 else float(radii[min(int((1 - s) * len(radii)), len(radii) - 1)])
    shape = AlphaShape(Q, alpha, _math.inf, 0.0)
    made = shape.made()
    if d == 3:
        k = made["facets"].astype(np.int64)
    else:
        T = made["simplices"].astype(np.int64)
        T = T[made["simplex_region"] == 0]
        F = loops(T, Triangulation(Q, T).across())
        k = np.r_[F[:, 0], F[:1, 0]][:, None]
    k = _unmat(kept[k] + 1.0)
    return [k, float(made["numbers"][3])] if nargout > 1 else k


# ------------------------------------------------------------------ griddata

def _v4(P, V, Q):
    """the biharmonic spline (Sandwell 1987): sums of r^2 (ln r - 1) about the points, with the values there"""
    def green(X):
        r2 = ((X[:, None, :] - P[None, :, :]) ** 2).sum(axis=2)
        out = np.zeros_like(r2)
        there = r2 > 0
        out[there] = r2[there] * (np.log(r2[there]) / 2 - 1)
        return out
    try:
        w = np.linalg.solve(green(P), V)
    except np.linalg.LinAlgError:
        raise _err("griddata: these points don't determine a 'v4' surface.")
    out = np.empty((len(Q), V.shape[1]), V.dtype)
    step = max(1, 2 ** 20 // len(P))
    for i in range(0, len(Q), step):
        out[i:i + step] = green(Q[i:i + step]) @ w
    return out


@_bi("griddata")
def griddata_(nargout, *args):
    """vq = griddata(x, y, v, xq, yq), griddata(x, y, z, v, xq, yq, zq), griddata(..., method); [Xq, Yq, vq] in the plane"""
    args, method = list(args), "linear"
    if args and _istext(args[-1]):
        method = _text(args.pop()).lower()
        if method not in ("linear", "nearest", "natural", "cubic", "v4"):
            raise _err("griddata: the method must be 'linear', 'nearest', 'natural', 'cubic' or 'v4'.")
    if len(args) not in (5, 7):
        raise _err("Not enough input arguments." if len(args) != 6 and len(args) < 7 else "griddata: the arguments are x, y, v, xq, yq, or x, y, z, v, xq, yq, zq.")
    d = 2 if len(args) == 5 else 3
    if d == 3 and method in ("cubic", "v4"):
        raise _err("griddata: '%s' is for points in the plane." % method)
    if method in ("natural", "cubic"):
        raise _err("griddata: the method '%s' is not supported in Sagebrush: use 'linear', 'nearest'%s." % (method, " or 'v4'" if d == 2 else ""))
    P = finite("griddata", together("griddata", args[:d], "the coordinates of the points"))
    V = values("griddata", args[d], len(P), args[:d])
    if not len(P):
        raise _err("griddata: there are no points to interpolate between.")
    P, V = merged("griddata", P, V)
    if V.shape[1] != 1:
        raise _err("griddata: there must be one value for each point.")
    q = [real("griddata", a, "the query points") for a in args[d + 1:]]
    if d == 2 and q[0].shape != q[1].shape and q[0].shape[0] == 1 and q[1].shape[1] == 1:
        q = [np.array(a) for a in np.meshgrid(q[0].reshape(-1), q[1].reshape(-1))]
    if len({a.shape for a in q}) > 1:
        raise _err("griddata: the query points must be arrays of the same size, or a row and a column.")
    Q = np.stack([a.ravel(order="F") for a in q], axis=1)
    known = np.isfinite(Q).all(axis=1)
    out = np.full((len(Q), 1), np.nan, V.dtype)
    if method == "nearest":
        out[known] = V[nearest(P, Q[known])[0]]
    elif method == "v4":
        out[known] = _v4(P, V, Q[known])
    else:
        T = triangles_of(P)
        if not len(T):
            raise _flat("griddata", d)
        out, _ = linear(P, T, V, Q)
    vq = _unmat(out.reshape(q[0].shape, order="F"))
    return vq if nargout < 2 else [_unmat(q[0]), _unmat(q[1]), vq][:max(nargout, 1)]


# ------------------------------------------------------------------ pictures of triangulations

def _mesh_of(name, args, solid):
    """T and the points from (T, x, y[, z]) or an object, and the arguments left; solid: z is needed"""
    args = list(args)
    ax = [args.pop(0)] if args and isinstance(args[0], _m.HandleObj) else []
    if args and isinstance(args[0], Triangulation):
        tr = args.pop(0)
        T, P = tr.triangles(name), tr.P
        if solid and P.shape[1] == 2:
            P = np.concatenate([P, np.zeros((len(P), 1))], axis=1)
        return ax, T, P, args
    k = 4 if solid else 3
    if len(args) < k or any(_istext(a) for a in args[:k]):
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    P = together(name, args[1:k])
    T = indices(name, args[0], len(P), "the vertices in T")
    if T.shape[1] != 3:
        raise _err("%s: T must have three columns." % name)
    return ax, T, P, args[k:]


@_bi("triplot")
def triplot_(nargout, *args):
    """triplot(T, x, y), triplot(TR), triplot(..., LineSpec), names and values of line properties: the edges; h: their line"""
    ax, T, P, rest = _mesh_of("triplot", args, False)
    if P.shape[1] != 2:
        raise _err("triplot is for points in the plane; use trimesh.")
    E = P[Triangulation(P, T).edges()[1]]
    line = np.concatenate([E, np.full((len(E), 1, 2), np.nan)], axis=1).reshape(-1, 2)
    h = _B["plot"].call(1, ax + [_unmat(line[:, 0]), _unmat(line[:, 1])] + (rest or [_m.Char("-")]))
    return h if nargout else _m.NOVAL


def _surface(name, face, edge):
    def g(nargout, *args):
        import _matlab_plot
        ax, T, P, rest = _mesh_of(name, args, True)
        C = P[:, 2:]
        if rest and not _istext(rest[0]):
            C = real(name, rest.pop(0), "the colors")
            C = C if C.shape == (len(P), 3) else C.reshape(-1, 1, order="F")
            if len(C) not in (len(P), len(T)):
                raise _err("%s: there must be a color for each point or each triangle." % name)
        a, _ = _matlab_plot._axes_arg(ax)
        fresh = not a.holding()
        a.newplot()
        if fresh:
            a.props["View"] = np.array([[-37.5], [30.0]])
        h = _B["patch"].call(1, [_m.Char("Parent"), a, _m.Char("Faces"), _unmat(T + 1.0), _m.Char("Vertices"), _unmat(P.copy()),
                                 _m.Char("FaceVertexCData"), _unmat(C + 0.0), _m.Char("FaceColor"), face(), _m.Char("EdgeColor"), edge(), *rest])
        return h if nargout else _m.NOVAL
    return g


_bi("trisurf")(_surface("trisurf", lambda: _m.Char("flat"), lambda: _unmat(np.zeros((1, 3)))))
_bi("trimesh")(_surface("trimesh", lambda: _unmat(np.ones((1, 3))), lambda: _m.Char("flat")))

_m._lazy_loaded(__name__)
