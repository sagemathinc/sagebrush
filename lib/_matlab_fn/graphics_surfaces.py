"""surface, ellipsoid, surf2patch, isocolors, reducevolume and shrinkfaces (lib/_matlab_fn/__init__.py: a file for
each area, loaded at its first call).  The rules are those of the functions' reference pages; what a page leaves open
is refused here, or named in catalog/matlab/surfaces.json."""

import math

import numpy as np

import _matlab as _m
import _matlab_numeric as _mn
import _matlab_plot as _p
from _matlab import _dims, _err, _isnumlike, _istext, _numel
from _matlab_fn import bi


def _few():
    return _err("Not enough input arguments.", "MATLAB:minrhs")


def _many():
    return _err("Too many input arguments.", "MATLAB:TooManyInputs")


def _outputs(nargout, most):
    if nargout > most:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")


def _real(v, what, fname):
    """v, checked to be a real numeric array"""
    if _istext(v) or not _isnumlike(v):
        raise _err("%s: %s must be a numeric array, not a value of class %s." % (fname, what, _m.class_(v)))
    if _m._arr(v).dtype.kind == "c":
        raise _err("%s: %s must be real." % (fname, what))
    return v


def _grid(X, Y, Z, fname):
    """(m, n) of a surface's Z, with X and Y checked against it: matrices of its size, or vectors of n and m"""
    for v, what in ((X, "X"), (Y, "Y"), (Z, "Z")):
        if v is not None:
            _real(v, what, fname)
    d = _dims(Z)
    if len(d) != 2 or min(d) < 2:
        raise _err("%s: Z must be a matrix with at least two rows and two columns." % fname)
    for v, what, k in ((X, "X", d[1]), (Y, "Y", d[0])):
        if v is not None and _dims(v) != d and not (_m._isvec(v) and _numel(v) == k):
            raise _err("%s: %s must be a matrix the size of Z, or a vector of %d elements here." % (fname, what, k))
    return d


# ------------------------------------------------------------------ surface

@bi("surface")
def surface_(nargout, *args):
    """surface(X, Y, Z[, C]), surface(Z[, C]), surface(ax, ...), surface(..., Name=Value): a surface added to the axes
    as they are: nothing is replaced and the view stays (surf's newplot isn't called)"""
    _outputs(nargout, 1)

    def split(a):
        pos, props = _p._split_props(a, 1)
        if any(_istext(t) for t in pos[1:]):
            raise _err("surface: properties are given as pairs of a name and a value, after the data.")
        return pos, props
    # (all checked before the axes are looked for: a call that fails makes no figure)
    pos, _ = split(list(args[1:]) if args and isinstance(args[0], _p.Axes) else list(args))
    if not pos or _istext(pos[0]):
        raise _few()
    if len(pos) > 4:
        raise _many()
    X, Y = (pos[0], pos[1]) if len(pos) > 2 else (None, None)
    Z = pos[2] if len(pos) > 2 else pos[0]
    C = pos[-1] if len(pos) in (2, 4) else Z
    m, n = _grid(X, Y, Z, "surface")
    _real(C, "C", "surface")
    if _dims(C) == (m, n, 3):
        raise _err("surface: a color array of RGB triplets (m-by-n-by-3) is not supported yet: use values for the "
                   "colormap, a matrix the size of Z.")
    if _dims(C) != (m, n):
        raise _err("surface: C must be a matrix the size of Z. (An image of another size, FaceColor 'texturemap', is not "
                   "supported yet.)")
    ax, rest = _p._axes_arg(args)
    props = split(rest)[1]
    X = _p._colvec(range(1, n + 1)) if X is None else _m.cp(X)
    Y = _p._colvec(range(1, m + 1)) if Y is None else _m.cp(Y)
    s = _p.PrimitiveSurface(ax, XData=X, YData=Y, ZData=_m.cp(Z), CData=_m.cp(C))
    try:
        _p._make(s, props)
    except _m.MatlabError:
        s.delete()
        raise
    return s if nargout else _m.NOVAL


# ------------------------------------------------------------------ ellipsoid

def _sincospi(p, q):
    """(sin, cos) of pi p/q for integers: reduced to the first eighth of the circle in integers, so that the values a
    double holds (0, 1/2, 1) are exact, equal angles' values are equal, and an eighth's sine is its cosine"""
    p %= 2 * q
    s = c = 1.0
    if p > q:
        p, s = 2 * q - p, -1.0
    if 2 * p > q:
        p, c = q - p, -1.0
    swap = 4 * p > q
    if swap:
        # (pi/2 - pi p/q = pi (q - 2p)/(2q))
        p, q = q - 2 * p, 2 * q
    a = math.pi * p / q
    if 4 * p == q:
        x = y = math.sqrt(0.5)
    else:
        x, y = (0.5 if 6 * p == q else math.sin(a)), math.cos(a)
    return (s * y, c * x) if swap else (s * x, c * y)


@bi("ellipsoid")
def ellipsoid_(nargout, *args):
    """[X, Y, Z] = ellipsoid(xc, yc, zc, xr, yr, zr[, n]): (n+1)-by-(n+1) points of the ellipsoid, a row for each
    latitude from the lowest and a column for each longitude, as sphere has them; drawn when there is no output, with
    ellipsoid(ax, ...) and ellipsoid(..., Name=Value)"""
    _outputs(nargout, 3)
    args = list(args)
    axes = [args.pop(0)] if args and isinstance(args[0], _p.Axes) else []
    k = next((i for i, a in enumerate(args) if _istext(a)), len(args))
    nums, rest = args[:k], args[k:]
    if len(nums) < 6:
        raise _few()
    if len(nums) > 7:
        raise _many()
    if len(rest) % 2:
        raise _err("ellipsoid: properties are given as pairs of a name and a value, after the numbers.")
    if nargout and (rest or axes):
        raise _err("ellipsoid: axes and surface properties go with the plot, which is drawn when there is no output.")
    vals, single = [], False
    for v, what in zip(nums, ("xc", "yc", "zc", "xr", "yr", "zr")):
        if _m.class_(v) not in ("double", "single") or _numel(v) != 1:
            raise _err("ellipsoid: %s must be a scalar of class double or single." % what)
        _real(v, what, "ellipsoid")
        single = single or _m.class_(v) == "single"
        vals.append(_p._f(v))
    n = _m._int_arg(nums[6], "number of faces") if len(nums) == 7 else 20
    if n < 1:
        raise _err("ellipsoid: the number of faces must be a positive integer.")
    _m._admit_bytes(6 * 8 * (n + 1) ** 2, "An ellipsoid of %d-by-%d faces" % (n, n))
    lon = np.array([_sincospi(2 * j, n) for j in range(n + 1)])
    # (the latitude -pi/2 + pi i/n = pi (2i - n)/(2n))
    lat = np.array([_sincospi(2 * i - n, 2 * n) for i in range(n + 1)])
    unit = (lat[:, 1:] * lon[:, 1], lat[:, 1:] * lon[:, 0], np.repeat(lat[:, :1], n + 1, axis=1))
    out = []
    for c, r, U in zip(vals[:3], vals[3:], unit):
        with np.errstate(invalid="ignore", over="ignore"):
            # (0 for a pole's zero, not -0)
            M = c + (r * U + 0.0)
        out.append(_m._finish(_m._contig(M.T), "single" if single else "double"))
    if nargout:
        return out[:nargout] if nargout > 1 else out[0]
    _p._surface(axes + out + rest, False)
    return _m.NOVAL


# ------------------------------------------------------------------ surf2patch

@bi("surf2patch")
def surf2patch_(nargout, *args):
    """fvc = surf2patch(h), surf2patch(Z, C), surf2patch(X, Y, Z, C): a surface's faces, vertices and facevertexcdata,
    for patch; [f, v, c] = surf2patch(...); without C (surf2patch(Z), surf2patch(X, Y, Z)), [f, v] only"""
    _outputs(nargout, 3)
    args = list(args)
    if args and _istext(args[-1]):
        t = _m._text(args[-1]).lower()
        if t == "triangles":
            raise _err("surf2patch: 'triangles' is not supported in Sagebrush: which diagonal cuts each face isn't documented.")
        raise _err("surf2patch: unknown option '%s'." % t)
    if not args:
        raise _few()
    if len(args) > 4:
        raise _many()
    X = Y = C = None
    if isinstance(args[0], _m.HandleObj):
        h = args[0]
        if len(args) > 1:
            raise _many()
        if not isinstance(h, _p.Surface):
            raise _err("surf2patch: the object must be a surface.")
        h.check_valid()
        X, Y, Z, C = (h.props[k] for k in ("XData", "YData", "ZData", "CData"))
    elif len(args) < 3:
        Z, C = args[0], (args[1] if len(args) == 2 else None)
    else:
        X, Y, Z = args[:3]
        C = args[3] if len(args) == 4 else None
    m, n = _grid(X, Y, Z, "surf2patch")
    if C is not None:
        _real(C, "C", "surf2patch")
        if _dims(C) not in ((m, n), (m, n, 3)):
            raise _err("surf2patch: C must be a matrix the size of Z, or an m-by-n-by-3 array of RGB triplets.")
    elif nargout != 2:
        raise _err("surf2patch: without C, only [f, v] = surf2patch(...) is supported in Sagebrush: what the color data is "
                   "then isn't documented. Give the colors too, for example surf2patch(X, Y, Z, Z).")
    _m._admit_bytes(m * n * 8 * 20, "The patch of a surface of %d-by-%d points" % (m, n))
    # (values lie in memory column by column: a value's rows of the vertices are its elements in memory order)
    x = np.repeat(np.arange(1.0, n + 1), m) if X is None else _spread(X, m, n, True)
    y = np.tile(np.arange(1.0, m + 1), n) if Y is None else _spread(Y, m, n, False)
    V = np.column_stack([x, y, _flat(Z)])
    # (the first corner is the one whose color a flat face has: the grid's first, as a surface's face)
    a = (np.arange(1.0, m)[None, :] + m * np.arange(n - 1.0)[:, None]).reshape(-1)
    F = np.column_stack([a, a + m, a + m + 1, a + 1])
    out = [_m._unmat(F), _m._unmat(V)]
    if C is not None:
        out.append(_m._unmat(_flat(C).reshape(-1, m * n).T))
    if nargout > 1:
        return out[:nargout]
    return _m._struct1(dict(zip(("faces", "vertices", "facevertexcdata"), out)))


def _flat(v):
    """v's elements in MATLAB's order, as doubles"""
    return np.asarray(_m._farr(v), dtype=float).reshape(-1)


def _spread(v, m, n, across):
    """a surface's x (across) or y at each point of its m-by-n grid, in MATLAB's order, from a matrix or a vector"""
    f = _flat(v)
    if _dims(v) == (m, n):
        return f
    return np.repeat(f, m) if across else np.tile(f, n)


# ------------------------------------------------------------------ isocolors

@bi("isocolors")
def isocolors_(nargout, *args):
    """nc = isocolors([X, Y, Z,] C, vertices), isocolors([X, Y, Z,] R, G, B, vertices): the color data at the vertices, a
    column for each of C or R, G and B, interpolated linearly in the volume; a patch may stand for its vertices, and with
    no output gets the colors as its FaceVertexCData"""
    _outputs(nargout, 1)
    if len(args) < 2:
        raise _few()
    if len(args) not in (2, 4, 5, 7):
        raise _err("isocolors: the arguments are C or R, G, B, after X, Y, Z or alone, and then the vertices or a patch.")
    args, target = list(args[:-1]), args[-1]
    grid, colors = (args[:3], args[3:]) if len(args) in (4, 6) else ([], args)
    for v, what in list(zip(grid, "XYZ")) + [(c, "the color data") for c in colors]:
        _real(v, what, "isocolors")
    if any(len(_dims(c)) != 3 for c in colors):
        raise _err("isocolors: the color data must be 3-D arrays.")
    if len({_dims(c) for c in colors}) != 1:
        raise _err("isocolors: R, G and B must have the same size.")
    if isinstance(target, _p.Patch):
        target.check_valid()
    elif isinstance(target, _m.HandleObj):
        raise _err("isocolors: the object must be a patch.")
    src = target.props["Vertices"] if isinstance(target, _p.Patch) else _real(target, "the vertices", "isocolors")
    d = _dims(src)
    if not _numel(src):
        N = np.zeros((0, len(colors)))
    elif len(d) != 2 or d[1] != 3:
        raise _err("isocolors: the vertices must be an N-by-3 array.")
    else:
        P = _m._mat(src)
        cols = []
        for c in colors:
            _p._iso_admit(grid + [c], None, 24, "isocolors of a volume of %s points" % "x".join(str(k) for k in _dims(c)),
                          d[0] * 8 * 24)
            x, y, z, W = _p._iso_volume(grid + [c], "isocolors")
            for g, what in ((x, "X"), (y, "Y"), (z, "Z")):
                s = np.diff(g)
                if not (np.all(s > 0) or np.all(s < 0)):
                    raise _err("isocolors: %s must be monotonic." % what)
            cols.append(_mn.interp_volume(x, y, z, W, P[:, 0], P[:, 1], P[:, 2]))
        N = np.column_stack(cols)
    if nargout == 0 and isinstance(target, _p.Patch):
        target.mset("FaceVertexCData", _m._unmat(N))
        return _m.NOVAL
    return _m._finish(_m._contig(N.T), "single" if any(_m.class_(c) == "single" for c in colors) else "double")


# ------------------------------------------------------------------ reducevolume

@bi("reducevolume")
def reducevolume_(nargout, *args):
    """[nx, ny, nz, nv] = reducevolume([X, Y, Z,] V, [Rx Ry Rz]), nv = reducevolume(...): every Rx-th, Ry-th and Rz-th
    element along x (the columns), y (the rows) and z (the pages), from the first; one R stands for all three"""
    _outputs(nargout, 4)
    if len(args) < 2:
        raise _few()
    if len(args) not in (2, 5):
        raise _err("reducevolume: the arguments are V or X, Y, Z, V, and then the reduction, R or [Rx Ry Rz].")
    if nargout in (2, 3):
        raise _err("reducevolume: use one output, the volume, or all four, [nx, ny, nz, nv].")
    V, R = args[-2], args[-1]
    if _istext(V) or not _isnumlike(V) or len(_dims(V)) != 3:
        raise _err("reducevolume: V must be a 3-D numeric array.")
    _real(R, "the reduction", "reducevolume")
    r = _p._vec(R)
    if len(r) == 1:
        r = r * 3
    if len(r) != 3 or not all(math.isfinite(t) and t == math.floor(t) and t >= 1 for t in r):
        raise _err("reducevolume: the reduction must be a positive integer or three of them, [Rx Ry Rz].")
    m, n, p = d = _dims(V)
    # (a step beyond the array keeps the first element alone)
    rx, ry, rz = (int(min(t, k)) for t, k in zip(r, (max(n, 1), max(m, 1), max(p, 1))))

    def every(a):
        # (stored with the axes reversed: pages, columns, rows)
        return _m._box(_m._canon(_m._contig(a[::rz, ::rx, ::ry])))
    full = True
    for G, what, k in zip(args[:-2], "XYZ", (n, m, p)):
        _real(G, what, "reducevolume")
        if _dims(G) != d:
            full = False
            if not (_numel(G) == k and max(_dims(G)) == k):
                raise _err("reducevolume: %s must have the size of V." % what)
    nv = every(_m._arr(V))
    if nargout < 4:
        return nv
    if not full:
        raise _err("reducevolume: with vectors X, Y and Z, only nv = reducevolume(...) is supported in Sagebrush: the form "
                   "of nx, ny and nz isn't documented then. Use [X, Y, Z] = meshgrid(x, y, z).")
    if len(args) == 5:
        return [every(_m._arr(G)) for G in args[:3]] + [nv]
    z, x, y = np.meshgrid(np.arange(1.0, p + 1, rz), np.arange(1.0, n + 1, rx), np.arange(1.0, m + 1, ry), indexing="ij")
    return [_m._box(_m._canon(_m._contig(g))) for g in (x, y, z)] + [nv]


# ------------------------------------------------------------------ shrinkfaces

@bi("shrinkfaces")
def shrinkfaces_(nargout, *args):
    """nfv = shrinkfaces(p|fv[, sf]), shrinkfaces(f, v, sf), [nf, nv] = shrinkfaces(...): each face with corners of its
    own, drawn in toward the mean of its corners until its area is sf (0.3) of what it was: lengths by sqrt(sf);
    shrinkfaces(p[, sf]) without output changes the patch"""
    _outputs(nargout, 2)
    if not args:
        raise _few()
    src = args[0]
    if isinstance(src, (_p.Patch, _m.Struct)):
        if len(args) > 2:
            raise _many()
        if type(src) is _m.Struct:
            if _numel(src) != 1 or "faces" not in src.fields or "vertices" not in src.fields:
                raise _err("shrinkfaces: the structure must have the fields faces and vertices.")
            f, v = src.a[0]["faces"], src.a[0]["vertices"]
        else:
            src.check_valid()
            f, v = src.props["Faces"], src.props["Vertices"]
        sf = args[1] if len(args) == 2 else 0.3
    elif isinstance(src, _m.HandleObj):
        raise _err("shrinkfaces: the object must be a patch.")
    else:
        if len(args) < 3:
            raise _few()
        if len(args) > 3:
            raise _many()
        f, v, sf = args
    sf = _m._real_scalar(sf, "shrink factor")
    if sf < 0:
        raise _err("shrinkfaces: the shrink factor must not be negative.")
    F, V = (np.asarray(_m._mat(_real(t, what, "shrinkfaces")), dtype=float) for t, what in ((f, "the faces"), (v, "the vertices")))
    if F.size and V.shape[1] not in (2, 3):
        raise _err("shrinkfaces: the vertices must be an N-by-2 or N-by-3 array.")
    ok = F == F
    G = np.where(ok, F, 1.0)
    if F.size and (np.any(G != np.floor(G)) or G.min() < 1 or G.max() > V.shape[0]):
        raise _err("shrinkfaces: the faces must be row numbers of the vertices.")
    if isinstance(src, _p.Patch) and nargout == 0:
        for k, what in (("FaceVertexCData", "colors"), ("VertexNormals", "normals")):
            t = src.props[k]
            if _numel(t) and _dims(t)[0] not in (1, F.shape[0]):
                raise _err("shrinkfaces: changing a patch with %s for each vertex is not supported in Sagebrush: what becomes "
                           "of them isn't documented. Use [f, v] = shrinkfaces(p, sf)." % what)
    P = V[G.astype(np.int64) - 1] if F.size else np.zeros((0, 0, V.shape[1]))
    if F.size and sf != 1:
        w = ok[:, :, None].astype(float)
        with np.errstate(invalid="ignore", divide="ignore", over="ignore"):
            c = (np.where(ok[:, :, None], P, 0.0)).sum(axis=1, keepdims=True) / w.sum(axis=1, keepdims=True)
            P = c + math.sqrt(sf) * (P - c)
    # (the corners face after face; a face padded with NaN keeps its NaNs)
    NF = np.full(F.shape, np.nan)
    NF[ok] = np.arange(1.0, int(ok.sum()) + 1)
    NV = P[ok] if F.size else np.zeros((0, V.shape[1]))
    out = [_m._unmat(NF), _m._unmat(NV)]
    if nargout == 2:
        return out
    if nargout == 0 and isinstance(src, _p.Patch):
        src.mset("Vertices", out[1])
        src.mset("Faces", out[0])
        return _m.NOVAL
    return _m._struct1({"faces": out[0], "vertices": out[1]})
