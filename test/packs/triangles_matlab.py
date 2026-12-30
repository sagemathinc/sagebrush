# MATLAB's triangulation, delaunayTriangulation, convhull, voronoin, boundary, griddata and scatteredInterpolant
# (lib/_matlab_geometry.py, _matlab_geometry_classes.py) checked from their definitions, on points of many kinds: random, on a
# grid (many on one circle or sphere), far from the origin, badly scaled.  What decides is worked out here in fractions.
# (Cases by hand, and the errors: test/matlab-geometry.test.ts.)
from fractions import Fraction as Q
from itertools import combinations

import numpy as np
import _matlab
import _matlab_geometry_classes as K

g = np.random.default_rng(5)


def call(name, *args, n=1):
    return _matlab._B[name].call(n, [m(a) if isinstance(a, np.ndarray) else a for a in args])


def m(a):  # a matrix as MATLAB mode stores it
    return _matlab._unmat(np.asarray(a, dtype=complex if np.iscomplexobj(a) else float))


def back(v):
    return np.array(_matlab._mat(v))


def det(M):
    if len(M) == 1:
        return M[0][0]
    return sum((-1) ** j * M[0][j] * det([r[:j] + r[j + 1:] for r in M[1:]]) for j in range(len(M)) if M[0][j])


def size(c):
    """twice the area, six times the volume, signed: corners as lists of fractions"""
    return det([[x - y for x, y in zip(p, c[0])] for p in c[1:]])


def exact(P):
    return [[Q(float(v)) for v in p] for p in P]


kinds = {
    "random": lambda n, d: g.random((n, d)),
    "grid": lambda n, d: g.integers(0, 4, (n, d)).astype(float),
    "far": lambda n, d: g.integers(0, 5, (n, d)) * 1e-3 + 1e5,
    "scaled": lambda n, d: g.random((n, d)) * [1e-150, 1e120, 1.0][:d],
}


def delaunay_ok(E, T):
    """no point inside the circle or sphere of a simplex, each positive"""
    d = len(E[0])
    for t in T:
        c = [E[i] for i in t]
        assert size(c) > 0
        for p in E:
            rows = [[x - y for x, y in zip(q, p)] for q in c]
            s = det([r + [sum(x * x for x in r)] for r in rows])
            # (its sign alternates with the dimension)
            assert (s if d == 2 else -s) <= 0
    return True


def hull_size(E, d):
    """the area or volume of the hull (times 2 or 6), by its facets"""
    total = 0
    if d == 2:
        P = sorted(set(map(tuple, E)))
        hull = []
        for S in (P, P[::-1]):
            half = []
            for p in S:
                while len(half) > 1 and size([half[-2], half[-1], p]) <= 0:
                    half.pop()
                half.append(p)
            hull += half[:-1]
        return sum(size([hull[0], a, b]) for a, b in zip(hull[1:], hull[2:]))
    return None


for kind, make in kinds.items():
    for d, n in ((2, 14), (3, 9)):
        P = np.unique(make(n, d), axis=0)
        g.shuffle(P)
        E = exact(P)
        DT = call("delaunayTriangulation", P)
        T = DT.T
        assert np.array_equal(back(DT.getprop("Points")), P) and np.array_equal(back(DT.getprop("ConnectivityList")), T + 1)
        assert delaunay_ok(E, T.tolist())
        whole = sum(size([E[i] for i in t]) for t in T.tolist())
        assert d == 3 or whole == hull_size(E, d)
        # the hull by itself has the same size, and the facets of one simplex only bound it
        k, v = call("convhull", P, n=2)
        assert abs(v - float(whole) / (2 if d == 2 else 6)) <= 1e-12 * v
        k, v = call("convexHull", DT, n=2)
        assert abs(v - float(whole) / (2 if d == 2 else 6)) <= 1e-12 * v
        facets = {}
        for i, t in enumerate(T.tolist()):
            for f in combinations(sorted(t), d):
                facets.setdefault(f, []).append(i)
        F = (back(call("freeBoundary", DT)) - 1).astype(int).tolist()
        assert sorted(tuple(sorted(f)) for f in F) == sorted(f for f, who in facets.items() if len(who) == 1)
        if d == 3:
            # (from outside counterclockwise: the volume by the boundary)
            assert sum(det([E[i] for i in f]) for f in F) == whole
        # neighbours: opposite to each corner
        N = back(call("neighbors", DT))
        for i, t in enumerate(T.tolist()):
            for j, c in enumerate(t):
                who = [x for x in facets[tuple(sorted(set(t) - {c}))] if x != i]
                assert (N[i, j] != N[i, j] and not who) or who == [N[i, j] - 1]
        edges = sorted({e for t in T.tolist() for e in combinations(sorted(t), 2)})
        assert (back(call("edges", DT)) - 1).astype(int).tolist() == list(map(list, edges))
        A = call("edgeAttachments", DT, np.array(edges) + 1.0)
        assert [set(back(a).reshape(-1) - 1) for a in A.a] == [{i for i, t in enumerate(T.tolist()) if set(e) <= set(t)} for e in edges]
        V = call("vertexAttachments", DT)
        assert [set(back(a).reshape(-1) - 1) for a in V.a] == [{i for i, t in enumerate(T.tolist()) if p in t} for p in range(len(P))]
        # points: inside, on sides, corners, outside; the last simplex that holds each, and its coordinates there
        lo, hi = P.min(axis=0), P.max(axis=0)
        X = np.concatenate([lo + (hi - lo) * g.uniform(-0.1, 1.1, (12, d)), P[:4], (P[T[:3, 0]] + P[T[:3, 1]]) / 2])
        ID, B = [back(a) for a in call("pointLocation", DT, X, n=2)]
        for x, i, b in zip(exact(X), ID[:, 0], B):
            hold = [j for j, t in enumerate(T.tolist()) if all(size([E[q] if q != c else x for q in t]) >= 0 for c in t)]
            assert (i == max(hold) + 1) if hold else (i != i and (b != b).all())
            if hold:
                t = T[max(hold)].tolist()
                w = [size([E[q] if q != c else x for q in t]) / size([E[q] for q in t]) for c in t]
                assert all(abs(float(u) - y) <= 1e-9 and (u == 0) == (y == 0) for u, y in zip(w, b))
        there = np.flatnonzero(ID[:, 0] == ID[:, 0])
        X2 = back(call("barycentricToCartesian", DT, ID[there], B[there]))
        assert (np.abs(X2 - X[there]) <= 1e-9 * (np.abs(P).max(axis=0))).all()
        B2 = back(call("cartesianToBarycentric", DT, ID[there], X[there]))
        assert (np.abs(B2 - B[there]) <= 1e-9).all()
        # the circle's and the inscribed circle's centre
        C, r = [back(a) for a in call("circumcenter", DT, n=2)]
        if kind != "scaled":
            for i, t in enumerate(T.tolist()):
                far = np.sqrt(((P[t] - C[i]) ** 2).sum(axis=1))
                assert np.abs(far - r[i]).max() <= 1e-9 * r[i] + 1e-9 * np.abs(P[t]).max() * 1e-6 + 4e-16 * np.abs(P).max() * 8
            C, r = [back(a) for a in call("incenter", DT, n=2)]
            for i, t in enumerate(T.tolist()):
                w = back(call("cartesianToBarycentric", DT, float(i + 1), C[i:i + 1]))
                assert (w > 0).all()
                full = float(size([E[q] for q in t]))
                for c in range(d + 1):
                    p = P[[q for j, q in enumerate(t) if j != c]]
                    side = np.linalg.norm(p[1] - p[0]) if d == 2 else np.linalg.norm(np.cross(p[1] - p[0], p[2] - p[0]))
                    assert abs(w[0, c] * full / side - r[i, 0]) <= 1e-6 * r[i, 0]
        # a linear function comes out of interpolation as it went in, complex too; nearest by all distances
        a = g.uniform(-1, 1, d) / np.maximum(hi - lo, 1e-300)
        f = ((P - lo) * a).sum(axis=1)
        inside = X[there]
        want = ((inside - lo) * a).sum(axis=1)
        F = call("scatteredInterpolant", P, f + 2j * f)
        out = back(F.called([m(inside)]))
        assert (np.abs(out[:, 0] - want * (1 + 2j)) < 1e-9).all()
        out = back(call("griddata", *P.T, f, *inside.T))
        assert (np.abs(out[:, 0] - want) < 1e-9).all()
        i, far = [back(x) for x in call("nearestNeighbor", DT, X, n=2)]
        if kind != "scaled":
            D = np.sqrt(((X[:, None] - P[None]) ** 2).sum(axis=2))
            assert (np.abs(far[:, 0] - D.min(axis=1)) <= 1e-12 * np.abs(P).max()).all()
        if d == 2 and kind != "scaled":
            # Voronoi: each vertex is as far from the points whose cells have it, and no point is nearer
            v, c = call("voronoin", P, n=2)
            v = back(v)
            for i, cell in enumerate(c.a):
                for j in back(cell).reshape(-1).astype(int).tolist():
                    if j > 1:
                        D = np.linalg.norm(P - v[j - 1], axis=1)
                        assert abs(D[i] - D.min()) <= 1e-9 * (1 + D[i])
        print(kind, d, len(P), len(T), len(F.memo["T"]) == len(T))

# constraints that cross: every piece is an edge, each constraint is covered from end to end by pieces near it
cuts = 0
for k in range(12):
    P = np.unique(g.integers(0, 40, (12, 2)).astype(float) if k % 2 else g.random((12, 2)), axis=0)
    C = np.array([g.choice(len(P), 2, replace=False) for _ in range(7)])
    DT = call("delaunayTriangulation", P, C + 1.0)
    new = DT.P
    assert np.array_equal(new[:len(P)], P)
    have = {tuple(e) for e in (back(call("edges", DT)) - 1).astype(int).tolist()}
    left = [tuple(sorted(c)) for c in DT.C.tolist()]
    for u, v in left:
        # (it passes through points on it: in pieces)
        on = sorted((i for i in range(len(new)) if size(exact(new[[u, v, i]])) == 0 and (new[i] >= new[[u, v]].min(axis=0)).all() and (new[i] <= new[[u, v]].max(axis=0)).all()),
                    key=lambda i: tuple(new[i]))
        assert all(tuple(sorted(e)) in have for e in zip(on, on[1:]))
    T = DT.T.tolist()
    assert all(size([exact(new)[i] for i in t]) > 0 for t in T) and sum(size([exact(new)[i] for i in t]) for t in T) == hull_size(exact(new), 2)
    cuts += len(new) - len(P)
print("crossings", cuts > 10)

# the inside of a star, by the parity of its curve: area by the triangles inside
star = np.array([[0.0, 3], [1, 1], [3, 1], [1.5, -0.5], [2, -3], [0, -1.5], [-2, -3], [-1.5, -0.5], [-3, 1], [-1, 1]])
ring = np.stack([np.arange(10), np.roll(np.arange(10), -1)], axis=1) + 1.0
DT = call("delaunayTriangulation", star, ring)
tf = back(call("isInterior", DT)).astype(bool)[:, 0]
c = DT.P[DT.T[tf]]
print("star", float(np.abs(K._size(c)).sum() / 2), float(call("polyarea", star[:, 0], star[:, 1])))

# boundary: from the hull to the tightest shape of one piece the area falls; all points stay inside
P = g.random((60, 2)) * [2, 1]
last = np.inf
for s in (0.0, 0.25, 0.5, 0.75, 1.0):
    k, v = call("boundary", P, s, n=2)
    k = back(k)[:, 0].astype(int) - 1
    assert k[0] == k[-1] and v <= last
    c = P[k]
    assert abs((c[:-1, 0] * c[1:, 1] - c[1:, 0] * c[:-1, 1]).sum() / 2 - v) < 1e-12
    assert back(call("inpolygon", P[:, 0], P[:, 1], c[:, 0], c[:, 1])).all()
    last = v
# the points on the edges of a square that isn't at the origin, given in no order: once around, counterclockwise
S = np.array([[4.0, 7], [1, 5], [5, 5], [3, 3], [2, 7], [1, 3], [5, 4], [5, 7], [1, 7], [4, 3], [1, 4], [5, 3], [2, 3], [3, 7], [5, 6], [1, 6], [3, 5]])
k = back(call("convhull", S)).ravel().astype(int) - 1
walk = np.diff(S[k], axis=0)
assert len(k) == 17 and k[0] == k[-1] and (np.abs(walk).sum(axis=1) == 1).all() and (S[k][:-1, 0] * walk[:, 1] - S[k][:-1, 1] * walk[:, 0]).sum() == 32
hull = call("convhull", P, n=2)
assert np.array_equal(back(hull[0]), back(call("boundary", P, 0.0))) or abs(hull[1] - call("boundary", P, 0.0, n=2)[1]) < 1e-15
print("boundary ok")

# v4: through the values, and Sandwell's function for two points, by hand
P = np.array([[0.0, 0], [2, 0]])
green = lambda r: r * r * (np.log(r) - 1) if r else 0.0
w = 1 / green(2.0)
got = call("griddata", P[:, 0], P[:, 1], np.array([1.0, 0]), 0.5, 0.0, _matlab.Char("v4"))
print("v4", abs(got - w * green(1.5)) < 1e-15)

# many points: a second is enough
for n, d in ((20000, 2), (4000, 3)):
    P = g.random((n, d))
    DT = call("delaunayTriangulation", P)
    ID = back(call("pointLocation", DT, g.uniform(0.3, 0.7, (5000, d))))
    k, v = call("convhull", P, n=2)
    print(n, d, len(DT.T) > n, bool((ID > 0).all()), abs(call("convexHull", DT, n=2)[1] - v) < 1e-12)
