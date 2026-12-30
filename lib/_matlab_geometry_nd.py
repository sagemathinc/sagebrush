"""MATLAB's delaunayn, tsearchn, dsearchn and griddatan: triangulations of points in any dimension, for lib/_matlab.py, which loads
this file at the first use.

Written from the MathWorks reference pages (R2026b); MATLAB itself wasn't run.  The values are checked against cases worked by hand
(test/matlab-geometry.test.ts) and against the definitions, in fractions, on random points (test/packs/polygons_matlab.py).  In the
plane and in space the functions are those of delaunay and pointLocation (lib/_matlab_geometry_classes.py), in more dimensions
lib/_packs/polygons_delaunay_nd.py.  Which simplex a point is in is exact for the points as given.  The order of simplices is
Sagebrush's own; of equally near points dsearchn gives the least number, compared without rounding; outside the hull griddatan gives NaN for 'linear', and for
'nearest' the value of the nearest point, as griddata does."""

import math as _math
import numpy as np

import _matlab as _m
from _matlab import _bi, _err, _istext, _numel, _text, _unmat
from _matlab_geometry import _flat, _too_many, options
from _matlab_geometry_classes import DUPLICATES, _exact, _solve, _weights, finite, first_of_each, indices, linear, locate, merged, real, \
    triangles_of, values
from _matlab_geometry_classes import nearest as _near


def _space():
    from _packs import polygons_delaunay_nd
    return polygons_delaunay_nd


def _few():
    return _err("Not enough input arguments.", "MATLAB:minrhs")


def _points(name, X):
    P = finite(name, real(name, X))
    if P.shape[1] < 2:
        raise _err("%s: the points must have two or more coordinates." % name)
    return P


@_bi("delaunayn")
def delaunayn_(nargout, *args):
    """T = delaunayn(X), delaunayn(X, options): the simplices of the Delaunay triangulation of the points in the rows of X"""
    if not args:
        raise _few()
    if len(args) > 2:
        raise _too_many()
    options("delaunayn", args[1:])
    P = _points("delaunayn", args[0])
    first = first_of_each(P)
    kept = np.flatnonzero(first == np.arange(len(P)))
    if P.shape[1] <= 3:
        T = triangles_of(P[kept])
    else:
        mesh = _space().triangulate(P[kept])
        T = np.zeros((0, 1), np.int64) if mesh is None else mesh.simplices
    if not len(T):
        raise _flat("delaunayn", P.shape[1])
    if len(kept) < len(P):
        _m.warning_(DUPLICATES + "\n Some point numbers are not in the triangulation.")
    return _unmat(kept[T] + 1.0)


# ------------------------------------------------------------------ the simplex of a point

def _rows(T):
    """the rows of T, each sorted, as one sortable thing each"""
    S = np.ascontiguousarray(np.sort(T, axis=1), dtype=np.int64)
    return [r.tobytes() for r in S]


def _delaunay(P, T, Q):
    """`_search` where all the simplices of T are cells of the Delaunay triangulation of P; else None"""
    mesh = _space().triangulate(P) if P.shape[1] > 1 else None
    if mesh is None:
        return None
    number = {r: i for i, r in enumerate(_rows(T))}
    of = np.array([number.pop(r, -1) for r in _rows(mesh.simplices)])
    if number:
        return None
    cells, W = mesh.locate(Q, 0.0, True)
    at = np.where(cells < 0, -1, of[cells])
    # (on a common side of cells: the last one in T with all the corners of that side)
    side = np.flatnonzero((cells >= 0) & (W == 0).any(axis=1))
    if len(side):
        flat = T.ravel()
        order = np.argsort(flat, kind="stable")
        starts = np.searchsorted(flat[order], np.arange(len(P) + 1))
        for i in side.tolist():
            some = mesh.simplices[cells[i]][W[i] > 0]
            v = min(some.tolist(), key=lambda v: starts[v + 1] - starts[v])
            around = order[starts[v]:starts[v + 1]] // T.shape[1]
            around = around[(T[around][:, :, None] == some).any(axis=1).all(axis=1)]
            at[i] = around.max(initial=-1)
    # the weights, in the order of T's corners
    there = np.flatnonzero(at >= 0)
    from_, to = mesh.simplices[cells[there]], T[at[there]]
    out = np.full(W.shape, np.nan)
    out[there] = (W[there][:, None, :] * (to[:, :, None] == from_[:, None, :])).sum(axis=2)
    return at, out


def _any(P, T, Q):
    """`_search` for any simplices: all of them, from the last one on"""
    n, k = T.shape
    d = k - 1
    at, W = np.full(len(Q), -1), np.full((len(Q), k), np.nan)
    left = np.arange(len(Q))
    end = n
    while end and len(left):
        start = max(0, end - max(1, 2 ** 20 // (len(left) * k)))
        C = P[T[start:end]]
        A = C[:, :-1] - C[:, -1:]
        size = np.abs(A).max(axis=(1, 2), initial=0.0)
        size[size == 0] = 1.0
        A = A / size[:, None, None]
        good = np.flatnonzero(np.linalg.slogdet(A)[0])
        if len(good):
            inverse = np.linalg.inv(A[good])
            x = (Q[left][None] - C[good, -1:]) / size[good, None, None]
            w = x @ inverse
            w = np.concatenate([w, 1 - w.sum(axis=2, keepdims=True)], axis=2)
            # (what rounding may have done)
            wrong = 64 * k * k * 2.0 ** -53 * np.abs(inverse).max(axis=(1, 2))[:, None] * (np.abs(x).max(axis=2) + 1) * \
                (1 + np.abs(C[good]).max(axis=(1, 2)) / size[good])[:, None]
            low = w.min(axis=2)
            holds = low > wrong
            for s, q in zip(*(a.tolist() for a in np.nonzero(~holds & ~(low < -wrong)))):
                c = _exact(C[good[s]].tolist())
                e = _solve([v + [1] for v in c], _exact([Q[left[q]].tolist()])[0] + [1])
                holds[s, q] = e is not None and min(e) >= 0
                if e is not None:
                    w[s, q] = [float(v) for v in e]
            found = np.flatnonzero(holds.any(axis=0))
            s = len(good) - 1 - np.argmax(holds[::-1, found], axis=0)
            at[left[found]], W[left[found]] = start + good[s], w[s, found]
            left = np.delete(left, found)
        end = start
    return at, W


def _search(name, P, T, Q):
    """for each row of Q the last of the simplices T of the points P that holds it, -1 for none, and its barycentric coordinates there"""
    at, W = np.full(len(Q), -1), np.full((len(Q), T.shape[1]), np.nan)
    known = np.flatnonzero(np.isfinite(Q).all(axis=1))
    if not len(known) or not len(T):
        return at, W
    Q = Q[known]
    if P.shape[1] in (2, 3):
        try:
            a = locate(P, T, Q)
        except ValueError as e:
            raise _err("%s: %s." % (name, e))
        there = np.flatnonzero(a >= 0)
        at[known] = a
        W[known[there]] = _weights(P[T[a[there]]], Q[there], True)
    else:
        at[known], W[known] = _delaunay(P, T, Q) or _any(P, T, Q)
    return at, W


def _simplices(name, T, P):
    T = indices(name, T, len(P), "the vertices in T")
    if T.shape[1] != P.shape[1] + 1:
        raise _err("%s: T must have a column more than the points have." % name)
    return T


def _asked(name, X, d):
    Q = real(name, X, "the query points")
    if Q.shape[1] != d:
        raise _err("%s: the query points must have as many columns as the points, %d." % (name, d))
    return Q


@_bi("tsearchn")
def tsearchn_(nargout, *args):
    """t = tsearchn(X, T, XI): for each row of XI the simplex of T that holds it, NaN for none; [t, P]: and its barycentric coordinates"""
    if len(args) < 3:
        raise _few()
    if len(args) > 3:
        raise _too_many()
    P = finite("tsearchn", real("tsearchn", args[0]))
    T = _simplices("tsearchn", args[1], P)
    at, W = _search("tsearchn", P, T, _asked("tsearchn", args[2], P.shape[1]))
    t = _unmat(np.where(at < 0, np.nan, at + 1.0))
    return [t, _unmat(W)] if nargout > 1 else t


# ------------------------------------------------------------------ the nearest point

def _squares(X, Y):
    """the squared distances of the rows of X and Y as whole numbers over one common number, without rounding"""
    out = []
    for x, y in zip(X.tolist(), Y.tolist()):
        out.append([v.as_integer_ratio() for v in x + y])
    d = X.shape[1]
    over = max(q for row in out for _, q in row)  # (all are powers of 2)
    out = [[p * (over // q) for p, q in row] for row in out]
    return [sum((row[j] - row[d + j]) ** 2 for j in range(d)) for row in out]


def _nearest_of(P, Q, r, c):
    """r ascending, c candidates in P for the rows r of Q: for each r the least c of the nearest ones, and the distance"""
    with np.errstate(all="ignore"):
        v = np.abs(Q[r] - P[c])
        top = v.max(axis=1)
        w = top * np.sqrt(((v / np.where(top > 0, top, 1.0)[:, None]) ** 2).sum(axis=1))
    size = np.where(np.isfinite(w), w, np.inf)
    new = np.r_[True, r[1:] != r[:-1]]
    run = np.cumsum(new) - 1
    order = np.lexsort((c, size, r))
    best = order[np.flatnonzero(new)]
    with np.errstate(all="ignore"):
        bound = size[best] * (1 + 2.0 ** -52 * (P.shape[1] + 8)) + 2.0 ** -1070
    close = np.flatnonzero(~(size > bound[run]))
    close = close[np.bincount(run[close], minlength=len(best))[run[close]] > 1]
    if len(close):
        # rounding could decide between these: the squared distances without it, of short numbers all at once
        X, Y, group, d = Q[r[close]], P[c[close]], run[close], P.shape[1]
        largest = max(float(np.abs(X).max()), float(np.abs(Y).max()))
        unit = 2.0 ** max(_math.frexp(largest)[1] - 26, -1000)
        with np.errstate(all="ignore"):
            A, B = X / unit, Y / unit
        long = np.any((A != np.rint(A)) | (B != np.rint(B)) | ((A == 0) & (X != 0)) | ((B == 0) & (Y != 0)), axis=1) | (d > 64)
        slow = np.bincount(group[long], minlength=len(best))[group] > 0
        i = np.flatnonzero(~slow)
        if len(i):
            far = ((A[i].astype(np.int64) - B[i].astype(np.int64)) ** 2).sum(axis=1)
            order = i[np.lexsort((c[close[i]], far, group[i]))]
            first = order[np.r_[True, group[order][1:] != group[order][:-1]]]
            best[group[first]] = close[first]
        i = np.flatnonzero(slow)
        ends = np.flatnonzero(np.r_[True, group[i][1:] != group[i][:-1], True]) if len(i) else i
        for a, b in zip(ends[:-1].tolist(), ends[1:].tolist()):
            far = _squares(X[i[a:b]], Y[i[a:b]])
            best[group[i[a]]] = close[i[a + far.index(min(far))]]
    return c[best], w[best]


def nearest(P, Q):
    """for each row of Q the nearest row of P, the least of equally near ones: numbers from 0, -1 where Q isn't finite, and distances"""
    if P.shape[1] in (2, 3):
        return _near(P, Q)
    at, far = np.full(len(Q), -1), np.full(len(Q), np.nan)
    known = np.flatnonzero(np.isfinite(Q).all(axis=1))
    middle = P.min(axis=0) / 2 + P.max(axis=0) / 2
    size = max(np.abs(P / 2 - middle / 2).max() * 2, 2.0 ** -1000)
    A = (P - middle) / size
    a = (A * A).sum(axis=1)
    step = max(1, 2 ** 21 // len(P))
    for i in range(0, len(known), step):
        rows = known[i:i + step]
        with np.errstate(all="ignore"):
            B = (Q[rows] - middle) / size
            b = np.abs(B).max(axis=1)
            # (a point far away is brought near for the choice of candidates: all by the same factor)
            D = a - 2 * (B @ A.T) + 0.0
            wrong = 2.0 ** -46 * P.shape[1] * (1 + b)
            some = ~(D > (D.min(axis=1) + wrong)[:, None])
        r, c = np.nonzero(some)
        at[rows], far[rows] = _nearest_of(P, Q[rows], r, c)
    return at, far


@_bi("dsearchn")
def dsearchn_(nargout, *args):
    """k = dsearchn(P, PQ), dsearchn(P, T, PQ), dsearchn(P, T, PQ, outind): for each row of PQ the nearest point of P, or outind outside
    the simplices T; [k, dist]: and its distance"""
    if len(args) < 2:
        raise _few()
    if len(args) > 4:
        raise _too_many()
    P = finite("dsearchn", real("dsearchn", args[0]))
    if not P.size:
        raise _err("dsearchn: there are no points to look among.")
    Q = _asked("dsearchn", args[1] if len(args) == 2 else args[2], P.shape[1])
    T = _simplices("dsearchn", args[1], P) if len(args) > 2 and _numel(args[1]) else None
    at, far = nearest(P, Q)
    k = np.where(at < 0, np.nan, at + 1.0)
    if len(args) == 4 and _numel(args[3]):
        out = real("dsearchn", args[3], "outind")
        if out.size != 1:
            raise _err("dsearchn: outind must be one number.")
        if T is None:
            raise _err("dsearchn: outind needs the triangulation T, which says what is outside.")
        outside = _search("dsearchn", P, T, Q)[0] < 0
        k[outside], far[outside] = out[0, 0], out[0, 0]
    k = _unmat(k)
    return [k, _unmat(far)] if nargout > 1 else k


# ------------------------------------------------------------------ interpolation

@_bi("griddatan")
def griddatan_(nargout, *args):
    """vq = griddatan(x, v, xq), griddatan(x, v, xq, method), griddatan(x, v, xq, method, options): the values v at the points in the rows
    of x interpolated at those of xq, 'linear' on the Delaunay simplices or 'nearest'"""
    if len(args) < 3:
        raise _few()
    if len(args) > 5:
        raise _too_many()
    method = "linear"
    if len(args) > 3 and _numel(args[3]):
        method = _text(args[3]).lower() if _istext(args[3]) else ""
        if method not in ("linear", "nearest"):
            raise _err("griddatan: the method must be 'linear' or 'nearest'.")
    options("griddatan", args[4:])
    P = _points("griddatan", args[0])
    V = values("griddatan", args[1], len(P))
    if V.shape[1] != 1:
        raise _err("griddatan: there must be one value for each point.")
    Q = _asked("griddatan", args[2], P.shape[1])
    if not len(P):
        raise _err("griddatan: there are no points to interpolate between.")
    P, V = merged("griddatan", P, V)
    d = P.shape[1]
    if method == "nearest":
        at, _ = nearest(P, Q)
        out = np.where(at < 0, np.nan, V[at, 0])[:, None]
    elif d <= 3:
        T = triangles_of(P)
        if not len(T):
            raise _flat("griddatan", d)
        out, _ = linear(P, T, V, Q)
    else:
        mesh = _space().triangulate(P)
        if mesh is None:
            raise _flat("griddatan", d)
        out, outside = _space().interpolate(mesh, V, Q)
        out[outside] = np.nan
    return _unmat(out)


_m._lazy_loaded(__name__)
