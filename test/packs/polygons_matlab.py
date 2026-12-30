# MATLAB's delaunayn, tsearchn, dsearchn, griddatan, convhulln, voronoin and voronoiDiagram in one to five dimensions
# (lib/_matlab_geometry_nd.py, _matlab_geometry.py) checked from their definitions, worked out here in fractions, on points at random,
# on grids, badly scaled and far from the origin.  (Cases by hand, and the errors: test/matlab-geometry.test.ts.)
from fractions import Fraction as Q
from itertools import product

import numpy as np
import _matlab

g = np.random.default_rng(8)


def m(a):  # a matrix as MATLAB mode stores it
    return _matlab._unmat(np.asarray(a, dtype=complex if np.iscomplexobj(a) else float))


def call(name, *args, n=1):
    r = _matlab._B[name].call(n, [m(a) if isinstance(a, np.ndarray) else a for a in args])
    return [np.array(_matlab._mat(v)) for v in r] if type(r) is list else np.array(_matlab._mat(r))


def weights(c, x):
    """the barycentric coordinates of x in the simplex c, in fractions; None if it is flat"""
    n = len(c)
    A = [[Q(p[i]) for p in c] + [Q(x[i])] for i in range(n - 1)] + [[Q(1)] * (n + 1)]
    for k in range(n):
        p = next((i for i in range(k, n) if A[i][k]), None)
        if p is None:
            return None
        A[k], A[p] = A[p], A[k]
        A[k] = [v / A[k][k] for v in A[k]]
        for i in range(n):
            if i != k and A[i][k]:
                A[i] = [u - A[i][k] * v for u, v in zip(A[i], A[k])]
    return [r[-1] for r in A]


def last(P, T, x, cache={}):
    """the last simplex that holds x, and the coordinates there"""
    if cache.get("T") is not T:
        A = P[T][:, 1:] - P[T][:, :1]
        with np.errstate(all="ignore"):
            size = np.abs(A).max(axis=1, keepdims=True)
            size[size == 0] = 1.0
            flat = np.abs(np.linalg.det(A / size)) < 1e-9
        A[flat] = np.eye(A.shape[1])
        size[flat] = 1.0
        cache.update(T=T, flat=flat, inverse=np.linalg.inv(A / size), size=size)
    # (in fractions where a coordinate computed roughly could be 0 or more)
    w = ((np.array(x) - P[T[:, 0]])[:, None] / cache["size"] @ cache["inverse"])[:, 0]
    wrong = 1e-4 * (1 + np.abs(w).max(axis=1))
    for i in np.flatnonzero((np.minimum(w.min(axis=1), 1 - w.sum(axis=1)) > -wrong) | cache["flat"])[::-1].tolist():
        w = weights(P[T[i]].tolist(), x)
        if w is not None and min(w) >= 0:
            return i, w
    return None, None


def points(d):
    G = np.array(list(product(range(3 if d < 4 else 2), repeat=d)), float)
    yield "random", g.random((d + 9, d))
    yield "grid", G
    yield "grid with a step", G * 0.1
    yield "integers", np.unique(g.integers(0, 4, (d + 9, d)), axis=0).astype(float)
    yield "badly scaled", g.random((d + 8, d)) * 10.0 ** g.integers(-9, 9, d)
    yield "far", g.random((d + 8, d)) + 1e8


looked = 0
for d in range(1, 6):
    for kind, P in points(d):
        if d == 1:
            P = np.sort(P, axis=0)
            T = np.stack([np.arange(len(P) - 1), np.arange(1, len(P))], axis=1)
        else:
            T = call("delaunayn", P).astype(int) - 1
        # in the simplices, on their sides and corners, and outside
        at = T[g.integers(0, len(T), 12)]
        w = g.random(at.shape) * (g.random(at.shape) < 0.6)
        w[:, 0] += w.sum(axis=1) == 0
        x = np.concatenate([np.einsum("ij,ijk->ik", w / w.sum(axis=1)[:, None], P[at]), P[g.integers(0, len(P), 5)], P.min(axis=0)[None] - 1, (P[at[:3, 0]] + P[at[:3, -1]]) / 2])
        # all of them; some in another order; and a list with a simplex that is no Delaunay cell
        lists = [("all", T), ("some", T[g.permutation(len(T))[:max(1, len(T) * 2 // 3)]][:, g.permutation(d + 1)])]
        if d > 3 or d == 1:
            extra = g.permutation(len(P))[:d + 1]
            if weights(P[extra].tolist(), P[0].tolist()) is not None:
                lists.append(("any", np.concatenate([T[: len(T) // 2], extra[None], T[len(T) // 2:]])))
        for what, S in lists:
            t, W = call("tsearchn", P, S + 1.0, x, n=2)
            for i, q in enumerate(x.tolist()):
                j, e = last(P, S, q)
                looked += 1
                if j is None:
                    assert np.isnan(t[i, 0]) and np.isnan(W[i]).all(), (d, kind, what, i, t[i])
                else:
                    # (to 1e-6 where cells are as thin as those of data scaled apart by 1e18)
                    assert t[i, 0] == j + 1 and max(abs(float(a) - b) for a, b in zip(e, W[i])) < 1e-6 and all(b == 0 for a, b in zip(e, W[i]) if a == 0), (d, kind, what, i, t[i], j + 1, W[i], [float(v) for v in e])
        # the nearest point, the first of equally near ones
        k, far = call("dsearchn", P, x, n=2)
        for i, q in enumerate(x.tolist()):
            s = [sum((Q(a) - Q(b)) ** 2 for a, b in zip(p, q)) for p in P.tolist()]
            j = int(k[i, 0]) - 1
            near = [j for j, v in enumerate(s) if v <= min(s) * (1 + Q(1, 10 ** 14))]
            assert j in near and (j == near[0] or s[near[0]] != s[j] or min(s) > 0 and kind != "grid"), (d, kind, i)
            assert abs(far[i, 0] - float(s[j]) ** 0.5) <= 1e-14 * far[i, 0]
        out = call("dsearchn", P, T + 1.0, x, m([[0.0]]))
        assert all((v == 0) == (last(P, T, q)[0] is None) for v, q in zip(out[:, 0], x.tolist()))
        if d == 1:
            continue
        # a linear function comes back, and the nearest value
        c = np.arange(1.0, d + 1) / np.abs(P).max(axis=0)
        v = P @ c + 1
        z = call("griddatan", P, v[:, None], x)[:, 0]
        inside = np.array([last(P, T, q)[0] is not None for q in x.tolist()])
        assert not np.isnan(z[inside]).any() and np.abs(z - x @ c - 1)[inside].max() < 1e-9 and np.isnan(z[len(x) - 4])
        z = call("griddatan", P, (v * 1j)[:, None], x, _matlab.Char("nearest"))[:, 0]
        assert np.array_equal(z, 1j * v[k[:, 0].astype(int) - 1])
        # the hull: its volume is that of the cells
        K, size = call("convhulln", P, n=2)
        cells = sum(abs(np.linalg.det(P[s[1:]] - P[s[0]])) for s in T)
        assert K.shape[1] == d and abs(float(size[0, 0]) * np.prod(np.arange(1.0, d + 1)) / cells - 1) < 1e-9 * (1e4 if kind == "far" else 1), (d, kind)
        # the diagram: no point is nearer to a vertex of a cell than the cell's own
        wide = np.ptp(P, axis=0)
        if wide.min() < 1e-13 * wide.max():
            continue  # (flat but for the rounding of the larger coordinates: refused, as by SciPy)
        V, C = _matlab._B["voronoin"].call(2, [m(P)])
        V = np.array(_matlab._mat(V))
        assert np.isinf(V[0]).all() and np.isfinite(V[1:]).all()
        if kind in ("random", "integers", "grid"):
            for i, r in enumerate(C.a):
                r = np.array(_matlab._mat(r)).ravel().astype(int) - 1
                assert len(r) and (d == 2 or (np.diff(r) > 0).all())
                D = np.sqrt(((V[r[r > 0]][:, None] - P[None]) ** 2).sum(axis=2))
                assert (D[:, i] <= D.min(axis=1) * (1 + 1e-9)).all(), (d, kind, i)
print("looked up", looked, "all right")

P = g.random((12, 3))
DT = _matlab._B["delaunayTriangulation"].call(1, [m(P)])
V, r = _matlab._B["voronoiDiagram"].call(2, [DT])
W, s = _matlab._B["voronoin"].call(2, [m(P)])
print("voronoiDiagram is voronoin", np.array_equal(_matlab._mat(V), _matlab._mat(W)), all(np.array_equal(_matlab._mat(a), _matlab._mat(b)) for a, b in zip(r.a, s.a)))
# milliseconds since 1970 beside lengths: every row has a cell of its own
T = 1767000000000
A = [[T + 2000, .78, .04], [T, 0, .11], [T + 2000, .57, .8], [T + 1000, .08, .04], [T + 1000, .08, 1]]
B = [[T + 2000, 4.9, 3.6], [T + 2000, 3.2, 1.4], [T + 3000, 4.8, 7.9], [T + 2000, 5, 2.6], [T + 1000, 5.9, .6], [T + 2000, 7.4, 6.5]]
# a clock of 256 ticks a second, and sizes in bytes over 2^30
E = [[1767000000.6523438, 6.8, 3.2], [1767000000.7265625, 4.5, .3], [1785144001.3320312, 4.5, .2], [1785144001.890625, 4.6, 6.9], [1767000000.453125, 6.8, 3.2]]
F = [[10.000006385147572, 1, 3], [5.0000015292316675, 2, 1], [10.000002637505531, 1, 3], [10.000005373731256, 3, 1], [20.00000413507223, 3, 3]]
for P in (A, B, E, F):
    V, C = _matlab._B["voronoin"].call(2, [m(np.array(P, float))])
    print("rows with a time", _matlab._mat(V).shape, sum(_matlab._mat(c).size > 0 for c in C.a))
# many queries, in several blocks, and points far away
P, x = g.random((3000, 5)), g.random((3000, 5))
k, far = call("dsearchn", P, x, n=2)
D = np.sqrt(((x[:200, None] - P[None]) ** 2).sum(axis=2))
print("dsearchn", np.array_equal(D.argmin(axis=1) + 1.0, k[:200, 0]), np.abs(D.min(axis=1) - far[:200, 0]).max() < 1e-15)
# (the second query is nearest to the second point by 1e-200, which its distance doesn't show)
k, far = call("dsearchn", np.eye(4), np.array([[1e200, 0, 0, 1e200], [0, 1e-200, 0, 0], [np.nan, 0, 0, 0]]), n=2)
print(k.ravel().tolist(), far.ravel().tolist())
