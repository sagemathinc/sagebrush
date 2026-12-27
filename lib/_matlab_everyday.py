"""MATLAB's atan2d, cart2sph, sph2cart, ipermute, shiftdim, strjust, strvcat, rms, rmse, iqr, polyarea, inpolygon,
topkrows, uniquetol, ismembertol, findgroups, splitapply, pagemtimes, pagetranspose, pagectranspose, swapbytes, rgb2hsv,
hsv2rgb, getfield, setfield, orderfields, num2cell, cell2struct, bitget, bitset, bitcmp and idivide, for lib/_matlab.py.
Loaded lazily: lib/_matlab.py registers each name as a stub that imports this module the first time one of them is called
(so it is in the lazy matlab-more chunk, web/lib-chunks.mts); importing it registers the real built-ins over the stubs.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import (_bs, _bi, _err, _box, _arr, _farr, _scalar, _istext, _text, _dims, _numel, _isnumlike,
    _isinstance_num, class_, Cell, Char, Str, StrArr, Sparse, Struct)


def _call(name, *args, nargout=1):
    return _m._B[name].call(nargout, list(args))


def _txt(s):
    return Char(s)


def _real_float(name, *vals):
    """refuse an input that isn't a real, full double or single array; the results' class"""
    single = False
    for v in vals:
        if not _isnumlike(v) or class_(v) not in ("double", "single") or type(v) is Sparse or _arr(v).dtype.kind == "c":
            raise _err("%s: the inputs must be real double or single arrays." % name)
        single = single or class_(v) == "single"
    return "single" if single else "double"


def _dim(d):
    if _istext(d) or not _isinstance_num(d) or not 1 <= _scalar(d) < _math.inf or _scalar(d) != _math.floor(_scalar(d)):
        raise _err("Dimension argument must be a positive integer scalar within indexing range.", "MATLAB:getdimarg:invalidDim")
    return int(_scalar(d))


def _first(d):
    for k, s in enumerate(d):
        if s != 1:
            return k + 1
    return 1


def _out(M, cls="double"):
    """an array in MATLAB's axis order as a value of class cls"""
    return _m._finish(_m._canon(_m._contig(np.transpose(M))), cls)


# ------------------------------------------------------------------ angles and coordinates

@_bs("atan2d")
def atan2d_(y, x):
    """atan2d(Y, X): the angle of the point (X, Y) in degrees, in [-180, 180]"""
    _real_float("atan2d", y, x)
    return _call("rad2deg", _call("atan2", y, x))


@_bi("cart2sph")
def cart2sph_(nargout, x, y, z):
    """[azimuth, elevation, r] = cart2sph(x, y, z): spherical coordinates, the angles in radians"""
    _real_float("cart2sph", x, y, z)
    h = _call("hypot", x, y)
    r = [_call("atan2", y, x), _call("atan2", z, h), _call("hypot", h, z)]
    if len(set(_dims(v) for v in r)) > 1:
        # (each of the three over the common size)
        o = _call("zeros", *[float(k) for k in _dims(r[2])])
        r = [_m.plus(v, o) for v in r]
    return r[0] if nargout <= 1 else r[:nargout]


@_bi("sph2cart")
def sph2cart_(nargout, az, el, r):
    """[x, y, z] = sph2cart(azimuth, elevation, r): Cartesian coordinates of spherical ones, the angles in radians"""
    _real_float("sph2cart", az, el, r)
    h = _m.times(r, _call("cos", el))
    o = [_m.times(h, _call("cos", az)), _m.times(h, _call("sin", az)), _m.times(r, _call("sin", el))]
    if len(set(_dims(v) for v in o)) > 1:
        full = _call("zeros", *[float(k) for k in _dims(o[0])])
        o[2] = _m.plus(o[2], full)
    return o[0] if nargout <= 1 else o[:nargout]


# ------------------------------------------------------------------ dimensions

def _row(v):
    return _box(np.array([float(x) for x in v]).reshape((-1, 1)))


@_bs("ipermute")
def ipermute_(B, order):
    """ipermute(B, dimorder): the A that permute(A, dimorder) makes B from"""
    p = [float(x) for x in _farr(order).reshape(-1).tolist()] if _isnumlike(order) and not _istext(order) else []
    if not p or sorted(p) != [float(k) for k in range(1, len(p) + 1)] or len(p) < len(_dims(B)):
        raise _err("ipermute: dimorder must hold each dimension from 1 to its length, and those of the array, once.")
    q = [0.0] * len(p)
    for k, v in enumerate(p):
        q[int(v) - 1] = k + 1.0
    return _call("permute", B, _row(q))


@_bi("shiftdim")
def shiftdim_(nargout, A, n=None):
    """shiftdim(A, n): the dimensions moved n to the left, the first ones to the end, or with n negative to the right,
    new ones of length 1 before them; [B, m] = shiftdim(A): the m leading dimensions of length 1 removed"""
    d = list(_dims(A))
    nd = len(d)
    if n is None:
        k = 0
        while k < nd and d[k] == 1:
            k += 1
        k = 0 if k == nd else k
        B = _call("reshape", A, _row((d[k:] + [1, 1])[:max(nd - k, 2)])) if k else _m.cp(A)
        return B if nargout < 2 else [B, float(k)]
    if not _isinstance_num(n) or not _math.isfinite(_scalar(n)) or _scalar(n) != _math.floor(_scalar(n)):
        raise _err("shiftdim: n must be an integer.")
    if nargout > 1:
        raise _err("shiftdim: the second output goes with shiftdim(A), without n.")
    k = int(_scalar(n))
    if k < 0:
        if nd - k > 64:
            raise _err("shiftdim: an array of more than 64 dimensions is not supported in Sagebrush.")
        return _call("reshape", A, _row([1] * -k + d))
    k %= nd
    return _call("permute", A, _row(list(range(k + 1, nd + 1)) + list(range(1, k + 1)))) if k else _m.cp(A)


# ------------------------------------------------------------------ text

_WHITE = " \t\n\v\f\r\0"


@_bs("strjust")
def strjust_(s, side=None):
    """strjust(str), strjust(str, side): each text's white space moved to the left ('right', the default), to the
    right ('left') or divided between both ('center')"""
    way = "right" if side is None else _text(side).lower() if _istext(side) else ""
    if way not in ("right", "left", "center"):
        raise _err("strjust: the side must be 'right', 'left' or 'center'.")

    def one(t):
        if t is None:
            return None
        if way == "right":
            u = t.rstrip(_WHITE)
            return t[len(u):] + u
        u = t.lstrip(_WHITE)
        if way == "left":
            return u + t[:len(t) - len(u)]
        u = u.rstrip(_WHITE)
        w = len(t) - len(u)
        if w % 2:
            raise _err("strjust: an odd number of spaces to center is not supported in Sagebrush: its page doesn't say "
                       "which side gets one more.")
        # (the white space in its order, half on each side)
        e = t.index(u) if u else 0
        b = t[:e] + t[e + len(u):]
        return b[:w // 2] + u + b[w // 2:]
    t = type(s)
    if t is Char:
        return _m._rows_char([one(r) for r in s.rows()]) if _numel(s) else _m.cp(s)
    if t is Str:
        return Str(one(s.s))
    if t is StrArr:
        return s._like([one(v) for v in s.a], s.shape)
    if t is Cell and all(type(e) is Char for e in s.a):
        return Cell([strjust_(e, Char(way)) for e in s.a], s.shape)
    raise _err("strjust: the text must be a character array, a cell array of character vectors or a string array.")


@_bs("strvcat")
def strvcat_(*args):
    """strvcat(str1, ..., strN): the texts as the rows of a character array, empty ones left out"""
    rows = []
    for a in args:
        if type(a) is Cell and all(type(e) is Char for e in a.a):
            for e in a.a:
                rows += e.rows() if _numel(e) else []
        elif type(a) is Char:
            rows += a.rows() if _numel(a) else []
        elif type(a) in (Str, StrArr) and None not in _m._strings_of(a):
            rows += [t for t in _m._strings_of(a) if t]
        else:
            raise _err("strvcat: the inputs must be text.")
    if not rows:
        return Char(np.zeros((0, 0)))
    w = max(len(r) for r in rows)
    return _m._rows_char([r.ljust(w) for r in rows])


# ------------------------------------------------------------------ rms, rmse, iqr

for _n in ("rms", "rmse", "iqr"):
    _m._REDUCE_FLAGS[_n] = _m._NANFLAG


def _root_mean(E, args, name, W=None):
    """sqrt(sum(W abs(E)^2)/sum(W)) over the dimensions args name, W ones by default, each vector's largest value brought
    near 1 by a power of 2 first, so that no square overflows or underflows"""
    from _matlab_numeric_more import _weighted_spread
    dim, flags = _m._dim_arg(args, _dims(E), name)
    omit = "omitnan" in flags
    d = _dims(E)
    if W is not None:
        if not _isnumlike(W) or class_(W) not in ("double", "single") or type(W) is Sparse or _arr(W).dtype.kind == "c":
            raise _err("%s: the weights must be a real double or single array." % name)
        if dim == "all" or type(dim) is list:
            raise _err("%s: Weights goes with one dimension." % name)
        w = _farr(W).astype(np.float64)
        if np.any((w < 0) | np.isinf(w)):
            raise _err("%s: the weights must be nonnegative and finite." % name)
        if _dims(W) != d and not (_m._isvec(W) and _numel(W) == (d[dim - 1] if dim <= len(d) else 1)):
            raise _err("%s: Weights must have the size of F - A, or be a vector as long as the dimension." % name)

    def f(A, ax):
        if A.shape[ax] == 0:
            return _m._nanfull(A, ax)
        U = np.ones(A.shape) if W is None else w.reshape(A.shape) if _dims(W) == d else \
            w.reshape([-1 if k == ax else 1 for k in range(A.ndim)]) * np.ones(A.shape)
        if omit:
            bad = np.isnan(A) | np.isnan(U)
            A, U = np.where(bad, 0, A), np.where(bad, 0.0, U)
        return _weighted_spread(A, U, ax, "rms")
    cls = "single" if "single" in (class_(E), "" if W is None else class_(W)) else "double"
    return _m._reduce(E, args, f, name, empty_value=_math.nan, out_cls=cls)


@_bs("rms")
def rms_(x, *args):
    """rms(x), rms(x, dim), rms(x, vecdim), rms(x, 'all'), with a missing-value flag: the root of the mean of abs(x)^2"""
    if not _isnumlike(x) or class_(x) not in ("double", "single", "logical", "char") or type(x) is Sparse:
        raise _err("rms: the input must be a full double, single, logical or char array.")
    return _root_mean(_m.uplus(x) if class_(x) in ("logical", "char") else x, args, "rms")


@_bs("rmse")
def rmse_(F, A, *args):
    """rmse(F, A), with a dimension, vecdim, 'all', a missing-value flag and Weights=W: the root of the (weighted) mean of
    abs(F - A)^2"""
    for v in (F, A):
        if not _isnumlike(v) or class_(v) not in ("double", "single") or type(v) is Sparse:
            raise _err("rmse: the inputs must be full double or single arrays.")
    W = None
    if len(args) > 1 and _istext(args[-2]) and _text(args[-2]).lower() == "weights":
        args, W = args[:-2], args[-1]
    return _root_mean(_m.minus(F, A), args, "rmse", W)


@_bi("iqr")
def iqr_(nargout, A, dim=None):
    """[r, q] = iqr(A), iqr(A, dim), iqr(A, vecdim), iqr(A, 'all'): the 75th percentile less the 25th, and the two
    quartiles, along the first of the dimensions"""
    from _matlab_data import _quantiles
    dates = getattr(A, "mclass", None)
    if dates in ("datetime", "duration"):
        cls, M = "double", np.transpose(A.a.reshape(tuple(reversed(A.shape))))
    else:
        cls, M = _real_float("iqr", A), np.transpose(_farr(A)).astype(np.float64)
    if dim is not None and _istext(dim) and _text(dim).lower() != "all":
        raise _err("iqr: the dimension must be positive integers or 'all'.")
    if np.any(np.isnan(M)):
        raise _err("iqr of data with %s is not supported in Sagebrush: its page doesn't say whether they are left out." % (
            "NaT" if dates == "datetime" else "NaN"))
    k, _ = _m._dim_arg(() if dim is None else (dim,), _dims(A), "iqr")
    ax = list(range(M.ndim)) if k == "all" else [t - 1 for t in (k if type(k) is list else [k])]
    if ax[-1] >= 64:
        raise _err("iqr: an array of more than 64 dimensions is not supported in Sagebrush.")
    M = M.reshape(M.shape + (1,) * (ax[-1] + 1 - M.ndim))
    rest = [t for t in range(M.ndim) if t not in ax]
    left = [M.shape[t] for t in rest]
    F = np.transpose(M, ax + rest).reshape((_m._prod([M.shape[t] for t in ax]), _m._prod(left)))
    Q = np.zeros((2, F.shape[1]))
    for c in range(F.shape[1]):
        Q[:, c] = _quantiles(np.sort(F[:, c]), np.array([0.25, 0.75]))
    shape = [1 if t in ax else n for t, n in enumerate(M.shape)]
    with np.errstate(over="ignore", invalid="ignore"):
        r = (Q[1] - Q[0]).reshape(shape)
    q = np.moveaxis(Q.reshape([2] + shape[:ax[0]] + shape[ax[0] + 1:]), 0, ax[0])

    def back(V, like):
        if like is None:
            return _out(V, cls)
        S = _m._contig(np.transpose(V))
        return like._like(S.reshape(-1), _m._canon_dims(V.shape))
    if dates == "datetime":
        from _matlab_datetime import Duration
        res = [back(r, Duration(np.zeros(0), (0, 0))), back(q, A)]
    else:
        res = [back(r, A if dates else None), back(q, A if dates else None)]
    return res[0] if nargout < 2 else res


# ------------------------------------------------------------------ polygons

@_bs("polyarea")
def polyarea_(x, y, dim=None):
    """polyarea(x, y), polyarea(x, y, dim): the area of the polygon with the vertices (x, y), one for each vector
    along dim"""
    cls = _real_float("polyarea", x, y)
    if dim is None and _m._isvec(x) and _m._isvec(y) and _numel(x) == _numel(y):
        # (two vectors, whichever way each lies)
        x, y = [_call("reshape", v, _row([_numel(v), 1])) for v in (x, y)]
    if _dims(x) != _dims(y):
        raise _err("polyarea: x and y must have the same size, or be vectors of the same length.")
    ax = (_first(_dims(x)) if dim is None else _dim(dim)) - 1
    X, Y = np.transpose(_farr(x)).astype(np.float64), np.transpose(_farr(y)).astype(np.float64)
    if ax >= X.ndim or X.shape[ax] < 1:
        return _out(np.zeros([1 if k == ax else s for k, s in enumerate(X.shape)]), cls)
    # (from the first vertex, so that a small polygon far from the origin keeps its digits)
    at = [slice(None)] * X.ndim
    at[ax] = slice(0, 1)
    X, Y = X - X[tuple(at)], Y - Y[tuple(at)]
    a = np.sum(X * np.roll(Y, -1, axis=ax) - np.roll(X, -1, axis=ax) * Y, axis=ax, keepdims=True)
    return _out(np.abs(a) / 2, cls)


def _turn(ax, ay, bx, by, px, py):
    """the sign of the area of the triangle (a, b, p), exactly"""
    d = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
    if abs(d) > 4e-15 * (abs((bx - ax) * (py - ay)) + abs((by - ay) * (px - ax))) + 1e-300:
        return 1 if d > 0 else -1
    from fractions import Fraction as Q
    ax, ay, bx, by, px, py = [Q(v) for v in (ax, ay, bx, by, px, py)]
    d = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
    return (d > 0) - (d < 0)


@_bi("inpolygon")
def inpolygon_(nargout, xq, yq, xv, yv):
    """[in, on] = inpolygon(xq, yq, xv, yv): which query points are inside the polygon or on its edge, and which are on
    it; NaN vertices divide its loops. A point is inside when the loops go around it, whatever their crossings."""
    _real_float("inpolygon", xq, yq, xv, yv)
    if _dims(xq) != _dims(yq):
        raise _err("inpolygon: xq and yq must have the same size.")
    if _numel(xv) != _numel(yv):
        raise _err("inpolygon: xv and yv must have the same length.")
    X, Y = [float(v) for v in _farr(xv).reshape(-1).tolist()], [float(v) for v in _farr(yv).reshape(-1).tolist()]
    qx, qy = [float(v) for v in _farr(xq).reshape(-1).tolist()], [float(v) for v in _farr(yq).reshape(-1).tolist()]
    if len(X) * len(qx) > 20_000_000:
        raise _err("inpolygon of %d points and %d vertices is not supported in Sagebrush: too much work." % (len(qx), len(X)))
    loops, cur = [], []
    for a, b in list(zip(X, Y)) + [(_math.nan, _math.nan)]:
        if a != a or b != b:
            loops += [cur] if cur else []
            cur = []
        elif _math.isinf(a) or _math.isinf(b):
            raise _err("inpolygon: the vertices must be finite.")
        else:
            cur.append((a, b))
    edges = [(p[0], p[1], q[0], q[1]) for lp in loops for p, q in zip(lp, lp[1:] + lp[:1])]
    inside, on = [], []
    for x, y in zip(qx, qy):
        if not (_math.isfinite(x) and _math.isfinite(y)):
            # (no such point is in the polygon)
            inside.append(False)
            on.append(False)
            continue
        wind, edge = 0, False
        for ax, ay, bx, by in edges:
            if min(ay, by) <= y <= max(ay, by):
                t = _turn(ax, ay, bx, by, x, y)
                if t == 0 and min(ax, bx) <= x <= max(ax, bx):
                    edge = True
                    break
                # (the loops' winding number: an edge up past the point's height on its right, or down)
                if ay <= y < by and t > 0:
                    wind += 1
                elif by <= y < ay and t < 0:
                    wind -= 1
        inside.append(edge or wind != 0)
        on.append(edge)
    sh = _arr(xq).shape
    r = [_box(np.array(v, dtype=bool).reshape(sh)) for v in (inside, on)]
    return r[0] if nargout <= 1 else r


# ------------------------------------------------------------------ rows and tolerances

def _ranks(vals):
    """each value's rank among the distinct ones, None last"""
    at = {v: float(i) for i, v in enumerate(sorted(set(v for v in vals if v is not None)))}
    return np.array([_math.nan if v is None else at[v] for v in vals], dtype=np.float64)


def _row_keys(X, method):
    """a function giving column j of X as sort keys, first to last, NaN where it is missing"""
    t = type(X)
    m = _dims(X)[0]
    if t in (Str, StrArr) or getattr(X, "mclass", None) in ("datetime", "duration"):
        if method is not None:
            raise _err("topkrows: 'ComparisonMethod' goes with numeric data.")
        if isinstance(X, _m.ValueObj):
            return lambda j: [X.a[j * m:(j + 1) * m]]
        S = _m._strings_of(X)
        return lambda j: [_ranks([None if v is None else _m._utf16_key(v) for v in S[j * m:(j + 1) * m]])]
    if not _isnumlike(X) or t is Sparse:
        raise _err("topkrows: X must be a numeric, logical, char, string, datetime or duration matrix in Sagebrush.")
    A = _arr(X)
    A = A.reshape((-1, m)) if m else A
    if method is None or method == "auto":
        method = "abs" if A.dtype.kind == "c" else "real"
    if A.dtype.kind not in "fc":
        # (whole numbers exactly, by their ranks)
        def ints(j):
            v = [int(x) for x in A[j].tolist()]
            return [_ranks(v)] if method == "real" else [_ranks([abs(x) for x in v]), _ranks([x < 0 for x in v])]
        return ints

    def floats(j):
        v = A[j].astype(np.complex128 if A.dtype.kind == "c" else np.float64)
        bad = np.isnan(v)
        if method == "real":
            keys = [v.real, v.imag] if A.dtype.kind == "c" else [v]
        else:
            keys = [np.abs(v), np.arctan2(v.imag, v.real)] if A.dtype.kind == "c" else [np.abs(v), (v < 0).astype(np.float64)]
        return [np.where(bad, _math.nan, k) for k in keys]
    return floats


@_bi("topkrows")
def topkrows_(nargout, X, k, *args):
    """[B, I] = topkrows(X, k), topkrows(X, k, col), with directions and 'ComparisonMethod': the first k rows of X in
    descending order, equal rows in their own order and missing values last"""
    if not _isinstance_num(k) or not 0 <= _scalar(k) < _math.inf or _scalar(k) != _math.floor(_scalar(k)):
        raise _err("topkrows: k must be a nonnegative integer.")
    if len(_dims(X)) != 2:
        raise _err("topkrows: X must be a matrix.")
    args = list(args)
    m, ncol = _dims(X)
    if args and not _istext(args[0]) and type(args[0]) not in (Cell, StrArr):
        col = args.pop(0)
        c = _farr(col).reshape(-1).tolist() if _isnumlike(col) else [0]
        if not c or not all(v == _math.floor(v) and 1 <= v <= ncol for v in c):
            raise _err("topkrows: col must hold column numbers of X.")
    else:
        c = list(range(1, ncol + 1))
    way = ["descend"] * len(c)
    if args and (type(args[0]) in (Cell, StrArr) or _text(args[0]).lower() in ("ascend", "descend")):
        w = args.pop(0)
        w = [_text(e).lower() for e in w.a] if type(w) is Cell else [(t or "").lower() for t in _m._strings_of(w)]
        way = w * len(c) if len(w) == 1 else w
        if len(way) != len(c) or not set(way) <= {"ascend", "descend"}:
            raise _err("topkrows: give 'ascend' or 'descend' once, or for each column sorted.")
    method = None
    if args:
        if len(args) != 2 or not all(_istext(a) for a in args) or _text(args[0]).lower() != "comparisonmethod" or \
                _text(args[1]).lower() not in ("auto", "real", "abs"):
            raise _err("topkrows: after the directions comes 'ComparisonMethod', 'auto', 'real' or 'abs'.")
        method = _text(args[1]).lower()
    keys, idx = _row_keys(X, method), np.arange(m, dtype=np.int64)
    # (stable sorts, the last key first)
    for v, w in reversed(list(zip(c, way)) if m else []):
        for key in reversed(keys(int(v) - 1)):
            u = key[idx]
            idx = idx[np.argsort(u if w == "ascend" else -u, kind="stable")]
    n = min(int(_scalar(k)), m)
    I = _row([float(i) + 1 for i in idx[:n].tolist()]) if n else np.zeros((0, 0))
    I = _call("reshape", I, _row([n, 1]))
    B = _m.index(X, [I, _m.COLON])
    return B if nargout < 2 else [B, I]


def _tol_args(args, single, name, words=()):
    """(tol, DataScale or None, ByRows, OutputAllIndices, the words given)"""
    args, tol, got = list(args), 1e-6 if single else 1e-12, []
    if args and not _istext(args[0]):
        t = args.pop(0)
        if not _isinstance_num(t) or not 0 <= _scalar(t) < _math.inf:
            raise _err("%s: the tolerance must be a nonnegative real scalar." % name)
        tol = float(_scalar(t))
    scale, rows, every = None, False, False
    while args:
        key = _text(args.pop(0)).lower() if _istext(args[0]) else ""
        if key in words:
            got.append(key)
            continue
        if key not in ("byrows", "datascale", "outputallindices") + (("preserverange",) if words else ()) or not args:
            raise _err("%s: the options are 'DataScale', 'ByRows'%s 'OutputAllIndices'." % (
                name, ", 'PreserveRange' and" if words else " and"))
        v = args.pop(0)
        if key == "byrows":
            rows = _m._flag_arg(v, "ByRows")
        elif key == "outputallindices":
            every = _m._flag_arg(v, "OutputAllIndices")
        elif key == "preserverange":
            got += ["preserverange"] if _m._flag_arg(v, "PreserveRange") else []
        else:
            scale = [float(x) for x in _farr(v).reshape(-1).tolist()] if _isnumlike(v) and not _istext(v) else []
            if not scale or not all(x > 0 for x in scale):
                raise _err("%s: DataScale must be positive." % name)
    if scale is not None and len(scale) > 1 and not rows:
        raise _err("%s: DataScale must be a scalar without 'ByRows'." % name)
    return tol, scale, rows, every, got


def _tol_rows(v, rows, name):
    if rows and len(_dims(v)) != 2:
        raise _err("%s: with 'ByRows', the inputs must be matrices." % name)
    M = _farr(v).astype(np.float64)
    return np.transpose(M) if rows else M.reshape((-1, 1))


def _tol_steps(tol, scale, ncol, Ms, name):
    """the greatest difference allowed in each column"""
    if scale is None:
        big = np.zeros(ncol)
        for M in Ms:
            if M.size:
                if np.any(np.isinf(M)):
                    raise _err("%s of infinite values needs 'DataScale' in Sagebrush." % name)
                big = np.maximum(big, np.max(np.where(np.isnan(M), 0.0, np.abs(M)), axis=0))
        return tol * big
    if len(scale) not in (1, ncol):
        raise _err("%s: DataScale must be a scalar or have a value for each column." % name)
    s = np.array(scale * (ncol if len(scale) == 1 else 1))
    return np.where(np.isinf(s), _math.inf, tol * s)


def _near(M, u, step):
    """which rows of M are within the steps of u in each column, equal infinities among them"""
    with np.errstate(invalid="ignore"):
        d = np.abs(M - u)
    return np.all((d <= step) | (M == u) | np.isinf(step), axis=1)


_TOL_WORK = 50_000_000


def _colvec(vals):
    """a column of numbers; 0-by-1 if there are none"""
    return _box(np.array([float(v) for v in vals]).reshape((1, len(vals)))) if vals else np.zeros((1, 0))


@_bi("uniquetol")
def uniquetol_(nargout, A, *args):
    """[C, IA, IC] = uniquetol(A, tol), with 'highest', 'ByRows', 'DataScale', 'OutputAllIndices' and 'PreserveRange':
    A's elements, or rows, no two within tol*max(abs(A(:))) of each other, taken from the lowest up"""
    cls = _real_float("uniquetol", A)
    tol, scale, rows, every, got = _tol_args(args, cls == "single", "uniquetol", ("lowest", "highest"))
    M = _tol_rows(A, rows, "uniquetol")
    n, m = M.shape
    keep = "preserverange" in got
    if rows and keep:
        raise _err("uniquetol: 'PreserveRange' with 'ByRows' is not supported in Sagebrush.")
    step = _tol_steps(tol, scale, m, [M], "uniquetol")
    if np.any(np.isnan(M)):
        raise _err("uniquetol of data with NaN is not supported in Sagebrush.")
    order = sorted(range(n), key=lambda i: tuple(M[i].tolist()), reverse="highest" in got)
    ic, groups, pick = [-1] * n, [], []
    if not rows:
        v = M[:, 0].tolist()
        s = float(step[0]) if m else 0.0
        for i in order:
            if pick and (abs(v[i] - v[pick[-1]]) <= s or v[i] == v[pick[-1]]):
                groups[-1].append(i)
            else:
                pick.append(i)
                groups.append([i])
        if keep and pick and v[pick[-1]] != v[order[-1]]:
            # (the other end of the range in place of the last one taken, whose elements are all within s of it too;
            # beside it when that is the only one)
            last = [i for i in order if v[i] == v[order[-1]]]
            if len(pick) > 1:
                pick[-1] = last[0]
            else:
                pick.append(last[0])
                groups[0] = [i for i in groups[0] if i not in set(last)]
                groups.append(last)
    else:
        left = np.ones(n, dtype=bool)
        for i in order:
            if left[i]:
                if n * m * (len(pick) + 1) > _TOL_WORK:
                    raise _err("uniquetol of %d rows is not supported in Sagebrush: too much work." % n)
                g = [int(j) for j in np.nonzero(left & _near(M, M[i], step))[0]]
                left[g] = False
                pick.append(i)
                groups.append(g)
    if "highest" in got:
        pick, groups = pick[::-1], groups[::-1]
    for k, g in enumerate(groups):
        for i in g:
            ic[i] = k
    # (C's elements are the ones each group began with; IA is where it is first)
    first = [min(j for j in g if (M[j] == M[p]).all()) for p, g in zip(pick, groups)]
    if every and nargout > 1:
        # (every element within the tolerance of C's, though it is another's too)
        if n * m * len(pick) > _TOL_WORK:
            raise _err("uniquetol: 'OutputAllIndices' for %d values is not supported in Sagebrush: too much work." % n)
        groups = [np.nonzero(_near(M, M[p], step))[0].tolist() for p in pick]
    C = M[np.array(pick, dtype=np.int64), :] if pick else np.zeros((0, m))
    d = _dims(A)
    if not rows:
        C = C.reshape((1, -1)) if len(d) == 2 and d[0] == 1 and d[1] != 1 else C.reshape((-1, 1))
    res = [_out(C, cls)]
    if nargout > 1:
        res.append(Cell([_colvec([j + 1 for j in sorted(g)]) for g in groups], (len(groups), 1)) if every else
                   _colvec([j + 1 for j in first]))
    if nargout > 2:
        res.append(_colvec([k + 1 for k in ic]))
    return res[0] if nargout <= 1 else res


@_bi("ismembertol")
def ismembertol_(nargout, A, B, *args):
    """[LIA, LocB] = ismembertol(A, B, tol), with 'ByRows', 'DataScale' and 'OutputAllIndices': which elements, or rows,
    of A are within tol*max(abs([A(:); B(:)])) of one of B, and the first such one's index"""
    cls = _real_float("ismembertol", A, B)
    tol, scale, rows, every, _ = _tol_args(args, cls == "single", "ismembertol")
    M, N = _tol_rows(A, rows, "ismembertol"), _tol_rows(B, rows, "ismembertol")
    if M.shape[1] != N.shape[1]:
        raise _err("ismembertol: with 'ByRows', the inputs must have the same number of columns.")
    step = _tol_steps(tol, scale, M.shape[1], [M, N], "ismembertol")
    n = M.shape[0]
    if M.size * N.shape[0] > _TOL_WORK * 4:
        raise _err("ismembertol of %d and %d elements is not supported in Sagebrush: too much work." % (n, N.shape[0]))
    hits = [np.nonzero(_near(N, M[i], step))[0] + 1 if N.shape[0] else np.zeros(0, dtype=np.int64) for i in range(n)]
    sh = (1, n) if rows else _arr(A).shape
    tf = _box(np.array([h.size > 0 for h in hits], dtype=bool).reshape(sh))
    if nargout < 2:
        return tf
    if every:
        return [tf, Cell([_colvec([int(j) for j in h]) if h.size else 0.0 for h in hits], (n, 1) if rows else _dims(A))]
    return [tf, _box(np.array([float(h[0]) if h.size else 0.0 for h in hits]).reshape(sh))]


# ------------------------------------------------------------------ groups

def _group_keys(v):
    """a grouping variable's elements as keys, None for a missing one"""
    t = type(v)
    if t in (Str, StrArr):
        return list(_m._strings_of(v))
    if t is Cell and all(type(e) is Char for e in v.a):
        return [e.text() or None for e in v.a]
    if getattr(v, "mclass", None) in ("datetime", "duration"):
        return [None if float(x) != float(x) else float(x) for x in np.asarray(v.a).reshape(-1)]
    if not _isnumlike(v) or t is Sparse or _arr(v).dtype.kind == "c":
        raise _err("findgroups: a grouping variable must be a real numeric, logical, char, string, datetime or duration "
                   "vector, or a cell array of character vectors.")
    return [None if x != x else x for x in _farr(v).reshape(-1).tolist()]


@_bi("findgroups")
def findgroups_(nargout, *args):
    """[G, ID1, ...] = findgroups(A1, ...): each element's group number, the groups being the sorted distinct values (or
    combinations of values) of the vectors, NaN where one is missing; and each group's values"""
    if not args:
        raise _err("Not enough input arguments.")
    for a in args:
        if len(_dims(a)) > 2 or min(_dims(a)) > 1:
            raise _err("findgroups: the grouping variables must be vectors.")
    if len(set(_numel(a) for a in args)) > 1:
        raise _err("findgroups: the grouping variables must have the same length.")
    if nargout > len(args) + 1:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    keys = list(zip(*[_group_keys(a) for a in args]))
    order = lambda k: tuple(_m._utf16_key(x) if type(x) is str else x for x in k)
    seen = {}
    for i, k in enumerate(keys):
        if None not in k:
            seen.setdefault(k, i)
    ids = sorted(seen, key=order)
    num = {k: float(j + 1) for j, k in enumerate(ids)}
    d = _dims(args[0])
    G = _box(np.array([num.get(k, _math.nan) for k in keys], dtype=np.float64).reshape(tuple(reversed(d))))
    if nargout < 2:
        return G
    at = _row([seen[k] + 1 for k in ids]) if ids else np.zeros((0, 0))
    out = [G]
    for a in args[:nargout - 1]:
        v = _m.index(a, [at])
        out.append(_call("reshape", v, _row([1, len(ids)] if _dims(a)[0] == 1 and _numel(a) != 1 else [len(ids), 1])))
    return out


@_bi("splitapply")
def splitapply_(nargout, func, *args):
    """[Y1, ...] = splitapply(func, X1, ..., XN, G): func of each group's data, in the order of the group numbers G
    (NaN: in no group), its results one below the other, or side by side when G is a row. A matrix gives func the
    group's rows (columns when G is a row) as one matrix: func takes N arguments"""
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    if not _m._iscallable(func):
        raise _err("splitapply: func must be a function handle.")
    X, G = args[:-1], args[-1]
    if not _isnumlike(G) or _istext(G) or type(G) is Sparse or len(_dims(G)) > 2 or min(_dims(G)) != 1:
        raise _err("splitapply: G must be a vector of group numbers.")
    g = _farr(G).reshape(-1).tolist()
    ok = [x for x in g if x == x]
    n = int(max(ok)) if ok else 0
    if not ok or not all(x >= 1 and x == _math.floor(x) for x in ok) or len(set(ok)) != n:
        raise _err("splitapply: the group numbers must be positive integers, each from 1 to the greatest occurring.")
    row = _dims(G)[0] == 1 and len(g) > 1
    for x in X:
        d = _dims(x)
        if len(d) > 2:
            raise _err("splitapply: the data must be vectors or matrices.")
        if (_numel(x) if min(d) == 1 else d[1] if row else d[0]) != len(g):
            raise _err("splitapply: the data variables must have as many elements, rows or columns as G has elements.")
    outs = [[] for _ in range(max(nargout, 1))]
    for k in range(1, n + 1):
        at = _row([i + 1 for i, v in enumerate(g) if v == k])
        part = []
        for x in X:
            if min(_dims(x)) == 1:
                part.append(_m.index(x, [at]))
            else:
                part.append(_m.index(x, [_m.COLON, at] if row else [at, _m.COLON]))
        r = _m._fn_arg(func).call(nargout, part)
        r = r if nargout > 1 else [r]
        for o, v in zip(outs, r):
            if _dims(v)[1 if row else 0] != 1 or len(_dims(v)) > 2:
                raise _err("splitapply: func must return a scalar or a %s vector for each group." % ("column" if row else "row"))
            if o and class_(v) != class_(o[0]):
                raise _err("splitapply: func's output must have the same class for every group.")
            o.append(v)
    res = [_call("horzcat" if row else "vertcat", *o) for o in outs]
    return res[0] if nargout <= 1 else res


# ------------------------------------------------------------------ pages

@_bs("pagetranspose")
def pagetranspose_(X):
    """pagetranspose(X): each page's transpose"""
    n = max(len(_dims(X)), 2)
    return _call("permute", X, _row([2, 1] + list(range(3, n + 1))))


@_bs("pagectranspose")
def pagectranspose_(X):
    """pagectranspose(X): each page's complex conjugate transpose"""
    Y = pagetranspose_(X)
    return _call("conj", Y) if _isnumlike(Y) and _arr(Y).dtype.kind == "c" else Y


@_bs("pagemtimes")
def pagemtimes_(X, *args):
    """pagemtimes(X, Y), pagemtimes(X, transpX, Y, transpY): the matrix product of each pair of pages, a page of either
    used for all of the other's; the options are 'none', 'transpose' and 'ctranspose'"""
    if len(args) == 1:
        Y = args[0]
    elif len(args) == 3 and _istext(args[0]) and _istext(args[2]):
        Y, o = args[1], []
        for v, t in ((X, _text(args[0]).lower()), (Y, _text(args[2]).lower())):
            if t not in ("none", "transpose", "ctranspose"):
                raise _err("pagemtimes: the transpose options are 'none', 'transpose' and 'ctranspose'.")
            o.append(v if t == "none" else pagetranspose_(v) if t == "transpose" else pagectranspose_(v))
        X, Y = o
    else:
        raise _err("pagemtimes: give X and Y, or X, transpX, Y and transpY.")
    for v in (X, Y):
        if not _isnumlike(v) or class_(v) not in ("double", "single") or type(v) is Sparse:
            raise _err("pagemtimes: the arrays must be full double or single arrays.")
    dx, dy = list(_dims(X)), list(_dims(Y))
    if len(dx) == 2 and len(dy) == 2:
        return _m.mtimes(X, Y)
    n = max(len(dx), len(dy))
    px, py = (dx + [1] * n)[2:n], (dy + [1] * n)[2:n]
    if any(a != b and a != 1 and b != 1 for a, b in zip(px, py)):
        raise _err("pagemtimes: the sizes past the second dimension are not compatible.")
    pages = [b if a == 1 else a for a, b in zip(px, py)]
    sx, sy = dx[:2] == [1, 1], dy[:2] == [1, 1]
    if not sx and not sy and dx[1] != dy[0]:
        raise _err("pagemtimes: X's pages must have as many columns as Y's have rows.")
    if sx or sy:
        return _m.times(X, Y)
    cls = "single" if "single" in (class_(X), class_(Y)) else "double"
    A = np.transpose(_farr(X)).reshape(dx[:2] + px)
    B = np.transpose(_farr(Y)).reshape(dy[:2] + py)
    cplx = np.iscomplexobj(A) or np.iscomplexobj(B)
    _m._admit_bytes(_m._prod([dx[0], dy[1]] + pages) * 32, "pagemtimes")
    out = np.zeros([dx[0], dy[1]] + pages, dtype=np.complex128 if cplx else np.float64)
    if not out.size or not dx[1]:
        # (no element, or each an empty sum)
        return _out(out, cls)
    for at in np.ndindex(*pages):
        i = tuple(0 if a == 1 else k for a, k in zip(px, at))
        j = tuple(0 if b == 1 else k for b, k in zip(py, at))
        a = _m._finish(_m._contig(np.transpose(A[(slice(None), slice(None)) + i])), cls)
        b = _m._finish(_m._contig(np.transpose(B[(slice(None), slice(None)) + j])), cls)
        out[(slice(None), slice(None)) + at] = np.transpose(_farr(_m.mtimes(a, b)))
    return _out(out, cls)


# ------------------------------------------------------------------ bytes and colours

@_bs("swapbytes")
def swapbytes_(X):
    """swapbytes(X): each element's bytes in the opposite order"""
    if not _isnumlike(X) or type(X) in (Sparse, Char) or class_(X) == "logical" or _arr(X).dtype.kind == "c":
        raise _err("swapbytes: the input must be a full, real numeric array.")
    A = _m._contig(_arr(X))
    w = A.dtype.itemsize
    b = np.frombuffer(A.tobytes(), dtype=np.uint8).reshape((-1, w))[:, ::-1]
    cls = class_(X)
    if cls in ("int64", "uint64"):
        for r in b:
            v = int.from_bytes(r.tobytes(), "little", signed=cls == "int64")
            if int(float(v)) != v:
                raise _err("swapbytes: the result needs all of an %s's digits, which Sagebrush doesn't keep." % cls)
    r = np.frombuffer(_m._contig(b).tobytes(), dtype=A.dtype).copy().reshape(A.shape)
    return _box(r) if cls == "double" else r


def _colours(name, c, ints, bools=False):
    """a colormap (c-by-3) or image (m-by-n-by-3) as rows of three, and how to give the result its shape"""
    cls = class_(c) if _isnumlike(c) else ""
    if bools and cls == "logical":
        c, cls = _m.uplus(c), "double"
    if cls not in ("double", "single") + (("uint8", "uint16") if ints else ()) or type(c) is Sparse or _arr(c).dtype.kind == "c":
        raise _err("%s: the colours must be a real double or single array%s." % (name, ", or uint8 or uint16" if ints else ""))
    d = _dims(c)
    if not (len(d) == 2 and d[1] == 3 or len(d) == 3 and d[2] == 3):
        raise _err("%s: the colours must be a matrix of 3 columns or an m-by-n-by-3 image." % name)
    M = np.transpose(_farr(c)).astype(np.float64)
    if cls in ("uint8", "uint16"):
        M = M / (255.0 if cls == "uint8" else 65535.0)
    elif M.size and not np.all((M >= 0) & (M <= 1)):
        raise _err("%s: the values must be between 0 and 1." % name)
    sh = M.shape
    return M.reshape((-1, 3)), lambda R: _out(R.reshape(sh), "single" if cls == "single" else "double")


@_bs("rgb2hsv")
def rgb2hsv_(c):
    """rgb2hsv(RGB): hue, saturation and value, each from 0 to 1, of an image's or colormap's colours"""
    M, back = _colours("rgb2hsv", c, True)
    r, g, b = M[:, 0], M[:, 1], M[:, 2]
    v = np.max(M, axis=1)
    d = v - np.min(M, axis=1)
    q = np.where(d == 0, 1.0, d)
    h = np.where(v == r, (g - b) / q, np.where(v == g, 2 + (b - r) / q, 4 + (r - g) / q)) / 6
    h = np.where(d == 0, 0.0, np.where(h < 0, h + 1, h))
    s = np.where(v == 0, 0.0, d / np.where(v == 0, 1.0, v))
    return back(np.stack([h, s, v], axis=1))


@_bs("hsv2rgb")
def hsv2rgb_(c):
    """hsv2rgb(HSV): the red, green and blue of hue, saturation and value"""
    M, back = _colours("hsv2rgb", c, False, True)
    h, s, v = M[:, 0] * 6, M[:, 1], M[:, 2]
    i = np.floor(h)
    f = h - i
    i = i % 6
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    out = []
    for row in ((v, q, p, p, t, v), (t, v, v, q, p, p), (p, p, t, v, v, q)):
        x = row[5]
        for k in range(5):
            x = np.where(i == k, row[k], x)
        out.append(x)
    return back(np.stack(out, axis=1))


@_bs("getfield")
def getfield_n(s, *path):
    cur = s
    for p in path:
        if type(p) is Cell:
            # (a map's key, which ':' can be)
            cur = _m.paren(cur, list(p.a)) if type(cur) is _m.MapObj else _m.index(cur, list(p.a))
        else:
            cur = _m.field(cur, _text(p))
    return _m.cp(cur)


@_bs("setfield")
def setfield_n(s, *args):
    *path, v = args
    steps = [("p", list(p.a)) if type(p) is Cell else ("f", _text(p)) for p in path]
    return _m.assign(_m.cp(s), steps, _m.cp(v))


@_bi("orderfields")
def orderfields_n(nargout, s, order=None):
    r = _orderfields(s, order)
    if nargout < 2:
        return r
    # ([S, P] = orderfields(...): P, a column, gives each new field's position in S, orderfields's page)
    P = [float(s.fields.index(f) + 1) for f in r.fields]
    return [r, _box(np.array(P).reshape((1, len(P))))]


def _orderfields(s, order):
    r = _m.cp(s)
    if order is None:
        r.fields = sorted(r.fields)
        return r
    # (another structure's field order, every name once, or a permutation of the
    # positions: anything else would drop or repeat fields, so it is refused)
    if type(order) is Struct:
        new = list(order.fields)
        if sorted(new) != sorted(s.fields):
            raise _err("orderfields: S1 and S2 do not have the same fields.")
    elif type(order) in (Cell, StrArr):
        new = [_text(e) for e in order.a] if type(order) is Cell else [str(e) for e in order.a]
        if sorted(new) != sorted(s.fields):
            raise _err("orderfields: the cell array must list each _m.field of S1 exactly once.")
    else:
        v = _farr(order).reshape(-1)
        n = len(s.fields)
        if len(v) != n or not all(k == _math.floor(k) and 1 <= k <= n for k in v) or len(set(int(k) for k in v)) != n:
            raise _err("orderfields: the permutation vector must be a permutation of 1:%d." % n)
        new = [s.fields[int(k) - 1] for k in v]
    r.fields = new
    return r


def _each_cell(x):
    """num2cell(x): each element in a cell"""
    t = type(x)
    if t is _m.Obj:
        return Cell([_m.cp(x)], (1, 1))
    if t is _m.ObjArr:
        # (each cell holds its own copy: objects are values)
        return Cell([_m.cp(o) for o in x.a], x.shape)
    if t is Cell:
        return Cell([Cell([_m.cp(e)], (1, 1)) for e in x.a], x.shape)
    if t is Struct:
        return Cell([Struct([{k: _m.cp(v) for k, v in d.items()}], (1, 1), list(x.fields)) for d in x.a], x.shape)
    a = _arr(x)
    return Cell([(_m._box1(v, a) if t is not Char else Char(chr(int(v)))) for v in a.reshape(-1)], _dims(x))


@_bs("cell2struct")
def cell2struct_(c, fields, dim=None):
    # (field names: a cell array of them, a string array, a char matrix's rows, or one name)
    names = ([_text(e) for e in fields.a] if type(fields) is Cell else [e for e in fields.a] if type(fields) is StrArr
             else [r.rstrip() for r in fields.rows()] if type(fields) is Char and _dims(fields)[0] > 1 else [_text(fields)])
    if type(c) is not Cell:
        raise _err("cell2struct: CELLARRAY must be a cell array.")
    dm = _m._int_arg(dim, "dimension") if dim is not None else 1
    d = list(c.shape)
    # (a dimension past the cell array's: refused rather than guessed)
    if dm < 1 or dm > len(d):
        raise _err("cell2struct: DIM must be a valid dimension of the cell array.")
    if d[dm - 1] != len(names):
        raise _err("cell2struct: number of FIELDS does not match dimension")
    if len(set(names)) != len(names):
        raise _err("cell2struct: the field names must be different.")
    # the cells along dimension dm are one structure's fields; the structure array has
    # the cell array's other dimensions (a single one as a column)
    # (column-major strides: structure j's other subscripts, then field i along dm)
    strides = [_m._prod(d[:k]) for k in range(len(d))]
    other = [k for k in range(len(d)) if k != dm - 1]
    rest = [d[k] for k in other]
    items = []
    for j in range(_m._prod(rest)):
        base, q = 0, j
        for k in other:
            base += (q % d[k]) * strides[k]
            q //= d[k]
        items.append({names[i]: _m.cp(c.a[base + i * strides[dm - 1]]) for i in range(len(names))})
    shape = rest + [1] if len(rest) == 1 else rest
    while len(shape) > 2 and shape[-1] == 1:
        shape.pop()
    return Struct(items, tuple(shape), names)


@_bs("num2cell")
def num2cell_n(x, dims=None):
    if type(x) is _m.Obj or type(x) is _m.ObjArr:
        _m._cd().guard(x.cls, "subsref")  # (here, not in _matlab_classdef's _PICKING: this module is loaded late)
    if dims is None:
        return _each_cell(x)
    # the dimensions listed go into each cell
    order = [_m._int_arg(float(k), "dimension") for k in _farr(dims).reshape(-1)]
    ds = sorted(order)
    if not ds or ds[0] < 1 or len(set(ds)) != len(ds):
        raise _err("num2cell: the dimensions must be different positive integers.")
    if order != ds and ds[-1] != len(ds):
        raise _err("num2cell: Sagebrush reorders the dimensions of each cell only when they are the first ones, as in num2cell(A, [2 1]).")
    d = list(_dims(x))
    nd = max(len(d), max(ds))
    d = d + [1] * (nd - len(d))
    outer = [1 if (k + 1) in ds else d[k] for k in range(nd)]
    cells = []
    for lin in range(_m._prod(outer)):
        sub = []
        rem = lin
        for k in range(nd):
            sub.append(rem % outer[k])
            rem //= outer[k]
        args = [_m.COLON if (k + 1) in ds else float(sub[k] + 1) for k in range(nd)]
        cells.append(_m.index(x, args))
    if order != ds:
        # (each cell's array has its dimensions in the order listed)
        perm = _box(np.array([order], dtype=np.float64).reshape((len(order), 1)))
        cells = [_m._B["permute"].call(1, [e, perm]) for e in cells]
    return Cell(cells, outer)


# ------------------------------------------------------------------ bitget, bitset, bitcmp

def _bit_patterns(fname, A, cls, from_double):
    """A's values' stored bits in cls, as non-negative Python integers (two's complement for a signed class), in
    MATLAB's element order, and A's dimensions"""
    nb, signed = _m._BIT_TYPES[cls]
    lo, hi = (-(1 << (nb - 1)), (1 << (nb - 1)) - 1) if signed else (0, (1 << nb) - 1)
    if from_double:
        D = _farr(A)
        if D.dtype.kind == "c":
            raise _err("%s: the input must be real." % fname)
        vals = []
        for x in D.reshape(-1).tolist():
            if not (_math.isfinite(x) and x == _math.floor(x)) or not lo <= int(x) <= hi:
                raise _err("%s: double input must hold integer values in the range of '%s', %d to %d." % (fname, cls, lo, hi))
            vals.append(int(x))
    else:
        vals = [int(x) for x in _arr(A).reshape(-1).tolist()]
    return [v & ((1 << nb) - 1) for v in vals], tuple(_dims(A))


def _bit_value(u, cls):
    """stored bits back to the class's value"""
    nb, signed = _m._BIT_TYPES[cls]
    return u - (1 << nb) if signed and u >> (nb - 1) else u


def _bit_out(vals, dims, cls, from_double):
    """the values, in MATLAB's element order, as an array of dims in A's class: a double (exact up to 2^53, the
    nearest double beyond) for double input"""
    r = np.array([float(v) for v in vals], dtype=np.float64).reshape(_m._stored(list(dims)))
    return _box(r) if from_double else _m._finish(r, cls)


def _bit_operands(fname, *xs):
    """the result's dimensions and each operand's values in MATLAB's element order, repeated if scalar: all operands
    the same size, or scalars"""
    sizes = {d for d, v in xs if len(v) != 1}
    if len(sizes) > 1:
        raise _err("%s: the inputs must be the same size, or scalars." % fname)
    dims = sizes.pop() if sizes else xs[0][0]
    n = _m._prod(list(dims))
    return dims, [v * n if len(v) == 1 else v for d, v in xs]


def _bit_positions(fname, bit, nb):
    """bit positions, 1 to the class's width, in MATLAB's element order, and their dimensions"""
    if _istext(bit) or not _isnumlike(bit):
        raise _err("%s: the bit position must be numeric." % fname)
    B = _farr(bit)
    out = []
    for b in B.reshape(-1).tolist() if B.dtype.kind != "c" else [_math.nan]:
        if not (_math.isfinite(b) and b == _math.floor(b) and 1 <= b <= nb):
            raise _err("%s: the bit position must be an integer from 1 to %d." % (fname, nb))
        out.append(int(b))
    return out, tuple(_dims(bit))


@_bi("bitget")
def bitget_(nargout, A, bit, assumedtype=None):
    """b = bitget(A, bit, assumedtype): A's bit at position bit (1 the least significant), 0 or 1 in A's class; a
    double A read as 'uint64' unless assumedtype names another integer class (its values integers in its range, a
    signed class in two's complement), as MATLAB's bitget page says"""
    cls, from_double = _m._bit_type("bitget", A, assumedtype)
    _m._admit_bytes((_numel(A) + _numel(bit)) * _m._BIT_ELEMENT, "bitget of %d elements" % max(_numel(A), _numel(bit)))
    nb = _m._BIT_TYPES[cls][0]
    U, ad = _bit_patterns("bitget", A, cls, from_double)
    B, bd = _bit_positions("bitget", bit, nb)
    dims, (U, B) = _bit_operands("bitget", (ad, U), (bd, B))
    return _bit_out([(u >> (b - 1)) & 1 for u, b in zip(U, B)], dims, cls, from_double)


@_bi("bitset")
def bitset_(nargout, A, bit, *args):
    """C = bitset(A, bit, V, assumedtype): A with the bit at position bit set to 1, or to V (0 if V is 0, else 1),
    in A's class; a double A read as 'uint64' unless assumedtype names another integer class, as MATLAB's bitset
    page says"""
    args = list(args)
    assumed = args.pop() if args and _istext(args[-1]) else None
    if len(args) > 1:
        raise _err("Too many input arguments.")
    V = args[0] if args else None
    cls, from_double = _m._bit_type("bitset", A, assumed)
    _m._admit_bytes((_numel(A) + _numel(bit) + (_numel(V) if V is not None else 0)) * _m._BIT_ELEMENT,
                 "bitset of %d elements" % max(_numel(A), _numel(bit)))
    nb = _m._BIT_TYPES[cls][0]
    U, ad = _bit_patterns("bitset", A, cls, from_double)
    B, bd = _bit_positions("bitset", bit, nb)
    if V is None:
        Vs, vd = [True], (1, 1)
    else:
        if _istext(V) or not _isnumlike(V):
            raise _err("bitset: the value must be numeric or logical.")
        Vs, vd = [x != 0 for x in _farr(V).reshape(-1).tolist()], tuple(_dims(V))
    dims, (U, B, Vs) = _bit_operands("bitset", (ad, U), (bd, B), (vd, Vs))
    R = [u | (1 << (b - 1)) if v else u & ~(1 << (b - 1)) for u, b, v in zip(U, B, Vs)]
    return _bit_out([_bit_value(r, cls) for r in R], dims, cls, from_double)


@_bi("bitcmp")
def bitcmp_(nargout, A, assumedtype=None):
    """cmp = bitcmp(A, assumedtype): the bitwise complement of A's bits in its integer class (an unsigned value's
    complement is the class's largest value less it; a signed one's, in two's complement, -A - 1); a double A read as
    'uint64' unless assumedtype names another integer class, as MATLAB's bitcmp page says"""
    cls, from_double = _m._bit_type("bitcmp", A, assumedtype)
    _m._admit_bytes(_numel(A) * _m._BIT_ELEMENT, "bitcmp of %d elements" % _numel(A))
    nb = _m._BIT_TYPES[cls][0]
    U, ad = _bit_patterns("bitcmp", A, cls, from_double)
    return _bit_out([_bit_value(~u & ((1 << nb) - 1), cls) for u in U], ad, cls, from_double)


# ------------------------------------------------------------------ idivide

@_bs("idivide")
def idivide_(a, b, opt=None):
    o = _text(opt) if opt is not None and _istext(opt) else "fix" if opt is None else None
    if o not in ("fix", "floor", "ceil", "round"):
        raise _err("idivide: the rounding option must be 'fix', 'floor', 'ceil' or 'round'.")
    cls = _m._arith_class(a, b, "idivide")
    if cls not in _m._INTS:
        raise _err("At least one argument must belong to an integer class.", "MATLAB:idivide:InvalidDataTypes")
    if cls in ("int64", "uint64") and class_(a) != class_(b):
        raise _err("idivide: a double can't be combined with %s; convert it to %s." % (cls, cls), "MATLAB:idivide:InvalidDataTypes")
    A, B = _m._broadcast(lambda x, y: np.broadcast_arrays(x, y), _farr(a), _farr(b))
    with np.errstate(divide="ignore", invalid="ignore"):
        q = A / B
        # (classes other than the 64-bit ones compute in double, as MATLAB's page on integer arithmetic says. In those,
        # two whole numbers below 2^52: a quotient that is not a whole or a half stays off it in double, being at
        # least 1/(2 B) away. Others from the exact fraction, as the double quotient may land on it)
        safe = cls not in ("int64", "uint64") or \
            (A == np.floor(A)) & (B == np.floor(B)) & (np.abs(A) < 2.0 ** 52) | ~np.isfinite(q) | ~np.isfinite(B)
    r = {"fix": np.trunc, "floor": np.floor, "ceil": np.ceil, "round": _m._round_half_away}[o](q)
    if not np.all(safe):
        idx = np.flatnonzero(~safe)
        _m._admit_bytes(idx.size * 512, "idivide of %d elements" % idx.size)
        r = np.array(r)
        r.flat[idx] = [_m._round_frac(_m._Fraction(x) / _m._Fraction(y), o)
                       for x, y in zip(A.reshape(-1)[idx].tolist(), B.reshape(-1)[idx].tolist())]
    return _m._finish(r, cls)


_m._lazy_loaded(__name__)
