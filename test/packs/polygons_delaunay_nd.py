# scipy.spatial's Delaunay, Voronoi and ConvexHull and scipy.interpolate's LinearNDInterpolator in three and more dimensions
# (engine/algo-polygons-delaunay-nd) against SciPy 1.18.1, whose output is the first part of polygons_delaunay_nd.expected
# (python3 prints just that part); then what is exact here and has a value known by a formula, and the memory a call says it needs.
# SciPy promises no order of simplices, vertices or ridges: they are sorted here.
import collections, hashlib, itertools, math, warnings
import numpy as np
from scipy.interpolate import LinearNDInterpolator, griddata
from scipy.spatial import ConvexHull, Delaunay, HalfspaceIntersection, QhullError, Voronoi, tsearch

g = np.random.default_rng(11)
few = lambda x, k=7: (np.round(x, k) + 0.0).tolist()
mark = lambda x: hashlib.sha256(repr(x).encode()).hexdigest()[:12]


def said(f):
    try:
        return f()
    except Exception as e:
        return f"{type(e).__name__}: {str(e).splitlines()[0]}"


def kind(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__


def volume(t):
    p = t.points[t.simplices]
    return float(np.abs(np.linalg.det(p[:, 1:] - p[:, :1])).sum()) / math.factorial(t.points.shape[1])


def fits(t):
    """each neighbour is opposite the corner of the same place, -1 on the hull"""
    s = [set(c) for c in t.simplices.tolist()]
    for i, (c, n) in enumerate(zip(t.simplices.tolist(), t.neighbors.tolist())):
        for k, j in enumerate(n):
            if j >= 0 and (s[i] - {c[k]} != s[i] & s[j] or i not in t.neighbors[j]):
                return False
    return True


print("--- Delaunay")
for d, n in ((3, 4), (3, 5), (3, 100), (3, 2000), (4, 60), (5, 40), (6, 25), (8, 12), (12, 15)):
    X = g.random((n, d))
    t = Delaunay(X)
    ip, ix = t.vertex_neighbor_vertices
    near = [sorted(ix[a:b].tolist()) for a, b in zip(ip, ip[1:])]
    e = {tuple(sorted(c)): few(p, 6) for c, p in zip(t.simplices.tolist(), t.equations)}
    print(d, n, t.nsimplex, mark(sorted(map(sorted, t.simplices.tolist()))), fits(t), "%.9g" % volume(t), len(t.convex_hull), mark(sorted(map(sorted, t.convex_hull.tolist()))),
          mark(near), t.coplanar.shape, all(v in t.simplices[s] for v, s in enumerate(t.vertex_to_simplex)), t.simplices.dtype, t.neighbors.dtype)
    print("  planes", mark(sorted(e.items())), "%.9g %.9g" % (t.paraboloid_scale, t.paraboloid_shift), t.equations.shape, t.min_bound.shape, t.ndim, t.npoints)
    q = g.random((50, d)) * 1.2 - 0.1
    at = t.find_simplex(q)
    print("  found", [sorted(t.simplices[s].tolist()) if s >= 0 else -1 for s in at[:4]], mark([sorted(t.simplices[s].tolist()) if s >= 0 else -1 for s in at]), at.dtype,
          t.find_simplex(q[:0]).shape, t.find_simplex(q[0]).shape, t.find_simplex(q.reshape(5, 10, d)).shape, np.array_equal(t.find_simplex(X) >= 0, np.ones(n, bool)))
    s, k = t.transform.shape, at >= 0
    T = t.transform[at[k]]
    b = np.einsum("ijk,ik->ij", T[:, :d], q[k] - T[:, d])
    b = np.c_[b, 1 - b.sum(axis=1)]
    print("  weights", s, few(np.einsum("ij,ijk->ik", b, X[t.simplices[at[k]]]) - q[k], 9) == [[0.0] * d] * int(k.sum()), bool((b > -1e-9).all()))
    r = t.plane_distance(q)
    print("  lifted", r.shape, "%.6g" % np.sort(r.ravel())[-1], t.lift_points(q).shape, "%.7g" % t.lift_points(q)[3, -1])

X = g.random((20, 3))
again = np.concatenate([X, X[[3, 3, 7]]])
t = Delaunay(again)
print("again", sorted(t.coplanar[:, [0, 2]].tolist()), Delaunay(again, qhull_options="Qbb Qz").coplanar.shape,
      Delaunay(again, qhull_options="Qbb Qz").vertex_to_simplex[20:].tolist())
t = Delaunay(X, incremental=True)
t.add_points(g.random((15, 3)))
print("added", t.npoints, t.nsimplex, kind(lambda: t.add_points([[1, 2]])))
t.close()
print("closed", kind(lambda: t.add_points([[1, 2, 3]])))
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    print("tsearch", np.array_equal(tsearch(t, X), t.find_simplex(X)))
for tag, f in dict(few=lambda: Delaunay(X[:3]), nan=lambda: Delaunay(np.r_[X, [[0, 0, np.nan]]]), inf=lambda: Delaunay(np.r_[X, [[0, 0, np.inf]]]), flat=lambda: Delaunay(np.c_[X, X[:, 0]]),
                   same=lambda: Delaunay(np.ones((9, 4))), wrong=lambda: t.find_simplex(X[:, :2]), distance=lambda: t.plane_distance(X[:, :2])).items():
    print(tag, kind(f))

print("--- Voronoi")


def cells(tag, X, **o):
    v = Voronoi(X, **o)
    d = X.shape[1]
    order = np.lexsort(np.round(v.vertices, 6).T[::-1])
    to = np.empty(len(order) + 1, int)
    to[order], to[-1] = np.arange(len(order)), -1
    # (Qhull lists an unbounded ridge only if it has enough finite vertices: d - 1)
    ridges = sorted((tuple(sorted(p)), sorted(to[r].tolist())) for p, r in zip(v.ridge_points.tolist(), v.ridge_vertices) if len(r) >= d)
    regions = [sorted(to[v.regions[i]].tolist()) if i >= 0 else i for i in v.point_region.tolist()]
    print(tag, v.vertices.shape, mark(few(v.vertices[order], 5)), len(ridges), mark(ridges), mark(regions), sum(not r for r in v.regions), len(v.regions), len(v.ridge_dict) >= len(ridges),
          v.ridge_points.dtype, v.point_region.dtype, v.ndim, v.npoints)
    return v


for d, n in ((3, 4), (3, 5), (3, 100), (3, 1000), (4, 50), (5, 30), (6, 20), (8, 11)):
    cells(f"random {d} {n}", g.random((n, d)))
cells("again", again)
v = Voronoi(X, incremental=True)
v.add_points(g.random((5, 3)))
print("added", v.npoints, v.vertices.shape, len(v.regions))
G = np.array(list(itertools.product(range(4), repeat=3)), float)
cells("grid", G)
cells("grid with a step", G * 0.1)
for tag, f in dict(few=lambda: Voronoi(X[:3]), nan=lambda: Voronoi(np.r_[X, [[0, 0, np.nan]]]), flat=lambda: Voronoi(np.c_[X, X[:, 0]])).items():
    print(tag, kind(f))

print("--- hulls")
for d, n in ((4, 5), (4, 500), (5, 200), (7, 40), (10, 16)):
    X = g.normal(size=(n, d))
    h = ConvexHull(X)
    print(d, n, h.nsimplex, mark(h.vertices.tolist()), mark(sorted(map(sorted, h.simplices.tolist()))), "%.10g %.10g" % (h.volume, h.area), mark(sorted(few(h.equations, 6))), h.coplanar.shape)
    f = ConvexHull(np.r_[[X[0] * 9], X], qhull_options="QG0")
    print("  seen from outside", mark(sorted(map(sorted, f.simplices.tolist()))), int(f.good.sum()))
# points in the facets: with "Qc" each has the vertex nearest to it
S = np.vstack([[[.5, .5, .5, 0]], np.eye(4) * 4, [[3, .25, .25, 0], [0, .25, .5, 3], [.25, 3, 0, .5]], np.zeros((1, 4))])
print("in facets", sorted(ConvexHull(S, qhull_options="Qc").coplanar[:, [0, 2]].tolist()))

print("--- interpolation")
for d, n in ((4, 40), (5, 30), (7, 14)):
    P, Q = g.random((n, d)), g.random((60, d)) * 0.8 + 0.1
    f = np.sin(P @ np.arange(1.0, d + 1))
    z = LinearNDInterpolator(P, f)(Q)
    print(d, n, int(np.isnan(z).sum()), mark(few(z, 8)), mark(few(LinearNDInterpolator(Delaunay(P), np.c_[f, f * f])(Q), 8)), mark(few(griddata(P, f, Q, rescale=True, fill_value=-9), 8)),
          mark(few(LinearNDInterpolator(P, f * (1 + 2j), fill_value=1j)(Q).imag, 8)), LinearNDInterpolator(P, f)(*Q.T).shape, np.allclose(LinearNDInterpolator(P, f)(P), f, atol=1e-12, equal_nan=True))
L = LinearNDInterpolator(P, f)
print("errors", kind(lambda: L(Q[:, :3])), kind(lambda: L(Q, simplex_tolerance=0)), kind(lambda: LinearNDInterpolator(P, f[:3])), kind(lambda: LinearNDInterpolator(P[:4], f[:4])), few(L(np.full(7, np.nan))), few(L(np.full(7, 9.0))))

try:
    import _algos
except ImportError:
    raise SystemExit

print("--- without a tolerance")
# grids: all cells have a volume, and together that of the cube; the vertices of the diagram are the middles of the cells
for d, m in ((3, 5), (4, 3), (5, 2), (6, 2)):
    G = np.array(list(itertools.product(range(m), repeat=d)), float)
    t, v, h = Delaunay(G * 0.1), Voronoi(G * 0.1), ConvexHull(G * 0.1)
    p = G[t.simplices]
    sizes = np.abs(np.round(np.linalg.det(p[:, 1:] - p[:, :1]), 9))
    print(d, m, fits(t), bool((sizes >= 1).all()), sizes.sum() == math.factorial(d) * (m - 1) ** d, len(v.vertices) == (m - 1) ** d, len(v.ridge_points) == d * (m - 1) * m ** (d - 1), len(h.vertices) == 2 ** d,
          "%.12g" % h.volume, "%.12g" % h.area)
    # exactly the points on the cube's surface that are no corners
    on = ConvexHull(G, qhull_options="Qc").coplanar
    print("  on the surface", len(on) == m ** d - max(m - 2, 0) ** d - 2 ** d if m > 1 else None, all(G[i, :].min() == 0 or G[i, :].max() == m - 1 for i in on[:, 0]))
    # a corner of several cells is in the first of them
    print("  corners in the first cell", t.find_simplex(G * 0.1).tolist() == [int(np.flatnonzero((t.simplices == i).any(axis=1))[0]) for i in range(len(G))])
# in four dimensions: 8 sides between middle points with 8 vertices, 48 with 4 and infinity, 96 with 2, 64 with 1, all between neighbours.  (SciPy
# has 104: the first two kinds and 48 pairs of diagonal neighbours, whose cells have a square in common and no side.)
G = np.array(list(itertools.product(range(3), repeat=4)), float)
v = Voronoi(G)
print("sides", sorted(collections.Counter((len(r), r.count(-1), int(np.abs(G[a] - G[b]).sum())) for (a, b), r in v.ridge_dict.items()).items()))
# in space the vertices of a ridge go round it: each two next to each other have a cell's face in common, which in a grid is an edge of length 1
G = np.array(list(itertools.product(range(4), repeat=3)), float)
v = Voronoi(G)
print("around", all(np.abs(np.diff(v.vertices[r + r[:1]], axis=0)).sum(axis=1).tolist() == [1, 1, 1, 1] for r in v.ridge_vertices if r[0] >= 0 and len(r) == 4), sum(len(r) == 4 and r[0] >= 0 for r in v.ridge_vertices))
# the seam of a surface, equal but for some last digits, takes no side away: each place is beside the next, and rows that share a region are at one place
u, w = np.meshgrid(np.linspace(0, 2 * np.pi, 7), np.linspace(0, 2 * np.pi, 7))
S = np.stack([(3 + np.cos(w)) * np.cos(u), (3 + np.cos(w)) * np.sin(u), np.sin(w)], axis=-1).reshape(-1, 3)
v = Voronoi(S)
place = np.array([[i % 6 * 6 + j % 6 for j in range(7)] for i in range(7)])
have, r = {tuple(sorted(p)) for p in place.ravel()[v.ridge_points].tolist()}, v.point_region
print("torus", len(set(r.tolist())) >= 36, all(len(set(place.ravel()[r == k].tolist())) == 1 for k in set(r.tolist())), all(tuple(sorted((int(place[i, j]), int(q)))) in have for i in range(6) for j in range(6) for q in (place[i, j + 1], place[i + 1, j])))
# lattices turned, moved, and with their mean taken off again: near the origin the coordinates have the rounding of the large ones they came from
for d, m in ((3, 5), (4, 4)):
    G4 = np.array(list(itertools.product(range(m), repeat=d)), float)
    for seed in range(3):
        o = np.random.default_rng(seed)
        S = G4 @ np.linalg.qr(o.normal(size=(d, d)))[0] + o.uniform(-9, 9, d)
        v = Voronoi(S - S.mean(axis=0))
        print("centred", d, len(v.vertices) == (m - 1) ** d, all(np.abs(G4[a] - G4[b]).sum() == 1 for a, b in v.ridge_points), len(v.ridge_points) == d * (m - 1) * m ** (d - 1))
# one far point takes no side from the others
S = np.random.default_rng(4).random((100, 3))
have = [sum(p.max() < 100 for p in Voronoi(np.r_[S, [[far] * 3]]).ridge_points) for far in (1e6, 1e13, 1e20, 1e99)]
print("a far point", len(set(have)))
# milliseconds since 1970 beside lengths: the sides are those of the same table in whole numbers, and no row shares the region of another
T = 1767000000000
v = Voronoi([[T + 2000, .78, .04], [T, 0, .11], [T + 2000, .57, .8], [T + 1000, .08, .04], [T + 1000, .08, 1]])
print("five rows", len(v.ridge_points), len(v.vertices), len(set(v.point_region.tolist())))
v = Voronoi([[T + 2000, 4.9, 3.6], [T + 2000, 3.2, 1.4], [T + 3000, 4.8, 7.9], [T + 2000, 5, 2.6], [T + 1000, 5.9, .6], [T + 2000, 7.4, 6.5]])
print("six rows", len(v.ridge_points), len(v.vertices), (0, 3) in v.ridge_dict)
o = np.random.default_rng(9)
for wide in (1, 100):
    I = np.c_[1000 * o.integers(0, 20, 1000), o.integers(0, 100 * wide + 1, (1000, 2))]
    v, w = Voronoi(np.c_[T + I[:, 0], I[:, 1:] / 100]), Voronoi(np.c_[100 * I[:, 0], I[:, 1:]].astype(float))
    print("1000 rows", np.array_equal(v.ridge_points, w.ridge_points), len(v.vertices) == len(w.vertices), np.array_equal(v.point_region, w.point_region))
# clocks of 256 to 1024 ticks a second, sizes in bytes over 2^30, places as Garmin's files have them (whole numbers times 180/2^31): long numbers, and none has lost anything
v = Voronoi([[1767000000.6523438, 6.8, 3.2], [1767000000.7265625, 4.5, .3], [1785144001.3320312, 4.5, .2], [1785144001.890625, 4.6, 6.9], [1767000000.453125, 6.8, 3.2]])
print("256 ticks", len(v.ridge_points), len(v.vertices), v.point_region.tolist())
v = Voronoi([[10.000006385147572, 1, 3], [5.0000015292316675, 2, 1], [10.000002637505531, 1, 3], [10.000005373731256, 3, 1], [20.00000413507223, 3, 3]])
print("bytes", len(v.ridge_points), len(v.vertices), v.point_region.tolist())
I = np.concatenate([o.integers(0, 3000, (60, 3)) + p for p in ([566000000, 103000000, 0], [627000000, 159000000, 0], [570000000, 240000000, 0])]).astype(float)
print("places", np.array_equal(Voronoi(I * (180 / 2 ** 31)).ridge_points, Voronoi(I).ridge_points))
for rate in (100, 256, 512, 1000, 1024):
    I = np.c_[(np.sort(o.integers(0, 365, 10))[:, None] * 86400 * rate + np.arange(100)).ravel(), o.integers(-200, 201, (1000, 2))]
    v, w = Voronoi(np.c_[1767000000 + I[:, 0] / rate, I[:, 1:] / 100]), Voronoi(np.c_[100 * I[:, 0], rate * I[:, 1:]].astype(float))
    print(rate, "ticks", len(set(v.point_region.tolist())), len(set(map(tuple, w.ridge_points.tolist())) - set(map(tuple, v.ridge_points.tolist()))) < 8)
# rows are one if they are equal or some last digits of their own column apart, and then have the same number in point_region
v = Voronoi([[0.1 + 0.2, 1, 7], [0.3, 1, 7], [.5, 2, 1], [.7, .1, 3], [.2, 4, 4], [.9, 3, 2]])
print("0.1 + 0.2", v.point_region.tolist())
v = Voronoi([[1767000000 + t, *p] for t, p in ((0, (1, 2)), (1e-6, (1, 2)), (3e-6, (1, 2)), (.002, (1.5, 3)), (.0021, (1.5, 1)), (.5, (2, 1)))])
print("a millionth of a second", v.point_region.tolist(), (0, 1) in v.ridge_dict, (1, 2) in v.ridge_dict)
v = Voronoi([[1000000.1, 1.00000012, 5.5], [1000000.1, 1.00000016, 5.5], [1000000.7, 1.3, 5.1], [1000001.3, .2, 5.7], [999999.2, .7, 6.2], [1000000.4, 2.1, 4.9]])
print("a small column", v.point_region.tolist())
# helper points far around the others
I = o.integers(-50, 51, (6, 3))
box = np.array(list(itertools.product((-1, 1), repeat=3)), float)
print("helpers", [np.array_equal(Voronoi(np.r_[I / 10, box * far]).ridge_points, Voronoi(np.r_[I, box * 10 * far]).ridge_points) for far in (1e3, 1e8, 1e10)])
# a point off a hyperplane by one rounding makes a cell; flat to the last digit none; numbers of every size
X = np.c_[np.eye(4)[:, :3], np.zeros(4)]
print(Delaunay(np.r_[X, [[1, 1, 1, 5e-324]]]).nsimplex, said(lambda: Delaunay(np.r_[X, [[1, 1, 1, 0]]])), said(lambda: ConvexHull(np.r_[X, [[1, 1, 1, 0]]])), said(lambda: Voronoi(np.r_[X, [[1, 1, 1, 0]]])))
X = g.random((30, 4))
print([np.array_equal(Delaunay(X * s).simplices, Delaunay(X).simplices) for s in (2.0 ** -1000, 2.0 ** 1000)], [np.array_equal(ConvexHull(X * s).simplices, ConvexHull(X).simplices) for s in (2.0 ** -200, 2.0 ** 200)])
# nothing but the points decides: the same cells whatever their order
o = g.permutation(30)
print(sorted(map(sorted, o[Delaunay(X[o]).simplices].tolist())) == sorted(map(sorted, Delaunay(X).simplices.tolist())))
# the simplex with the corners 0, e_1, ..., e_d, in many dimensions
for d in (12, 20):
    S = np.vstack([np.zeros(d), np.eye(d)])
    t, h = Delaunay(S), ConvexHull(S)
    print(d, t.nsimplex, abs(h.volume * math.factorial(d) - 1) < 1e-14, abs(h.area * math.factorial(d - 1) / (d + math.sqrt(d)) - 1) < 1e-14)
print("the 5-cube's dual", *(round(x, 12) for x in (lambda h: (h.dual_volume * 120 / 32, h.dual_area))(HalfspaceIntersection(np.c_[np.r_[np.eye(5), -np.eye(5)], -np.ones(10)], np.zeros(5)))))
for f in (lambda: Delaunay(X, furthest_site=True), lambda: Voronoi(X, furthest_site=True), lambda: Delaunay(X, qhull_options="Qu"), lambda: LinearNDInterpolator(type("T", (), dict(points=X, simplices=Delaunay(X).simplices)), X[:, 0]),
          lambda: Delaunay(X[:3])):
    print(said(f))

print("--- memory")
# calls with room for more and more cells, each in a new instance: one that is let in must end in order
import _skltree
_skltree._test_bound(200_000_000)
halfway, ended, short = 0, 0, 0
try:
    for X in (g.random((3000, 3)), G * 0.1, g.random((300, 4)), g.random((60, 6)), np.array(list(itertools.product(range(2), repeat=6)), float), g.random((14, 11)), g.random((5000, 2)),
              np.stack([np.arange(60.0) ** k for k in (1, 2, 3)], axis=1), np.concatenate([X[:1500] + 1, (X[:1500] + 1) * (1 + 2.0 ** -51)])):
        n, d = X.shape
        for kernel, more in (("delaunay-nd", ()), ("delaunay-nd-voronoi", (0.0,)), ("delaunay-nd-voronoi", (1.0,)), ("delaunay-nd-hull", (1.0,))):
            for room in (np.array([2, 40, 200, 1000, 4000, 16000, 50000, 120000, 250000]) + d).tolist():
                said(lambda: _algos.call("polygons", "delaunay-nd", (np.zeros(8),), (2.0, 4.0, 9.0)))
                try:
                    _algos.room("polygons", kernel, [X.size], (float(n), float(d), float(room), *more))
                except MemoryError:
                    break
                try:
                    got = _algos.call("polygons", kernel, (X,), (float(n), float(d), float(room), *more))
                except MemoryError:
                    halfway += 1
                    continue
                if type(got) is int:
                    short += got == -12
                else:
                    ended += 1
                    if kernel == "delaunay-nd":
                        q = np.ascontiguousarray(np.resize(X, (20000, d)))
                        _algos.room("polygons", "delaunay-nd-locate", [X.size, got[0].size, got[1].size, q.size], (float(d), 0.0, 1.0))
                        try:
                            _algos.call("polygons", "delaunay-nd-locate", (X, got[0], got[1], q), (float(d), 0.0, 1.0))
                        except MemoryError:
                            halfway += 1
                    break
    # a result that is too large is refused in words, and the next call works
    _skltree._test_bound(40_000_000)
    X = g.random((400, 7))
    for f in (Delaunay, Voronoi, ConvexHull):
        try:
            print(f.__name__, len(f(X).points))
        except MemoryError as e:
            print(f.__name__, "refused:", str(e).split(": ", 1)[-1].startswith("400 points in 7 dimensions have more than "), str(e).endswith(" cells, and there is no room for more"), len(f(X[:20, :3]).points))
finally:
    _skltree._test_bound(None)
print("refused after the start:", halfway)
print("too little and enough both seen:", short >= 30 and ended >= 28)
