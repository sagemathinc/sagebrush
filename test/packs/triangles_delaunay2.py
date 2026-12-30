# scipy.spatial.Delaunay, Voronoi and tsearch on points in the plane (engine/algo-triangles-delaunay2) against SciPy 1.18.1, whose
# output is triangles_delaunay2.expected.  Qhull promises no order of triangles, vertices or ridges: they are sorted here.  The two lines
# at the end are Sagebrush's alone (its answer where Qhull merges what is nearly on a circle or line, and its memory).
import hashlib, sys, warnings
from fractions import Fraction
import numpy as np
from scipy.spatial import Delaunay, QhullError, Voronoi, tsearch

ours = "Sagebrush" in sys.version
rng = np.random.default_rng(5)


def digest(x):
    return hashlib.sha256(repr(x).encode()).hexdigest()[:12]


def said(f):
    try:
        return f()
    except Exception as e:
        return f"{type(e).__name__}: {str(e).splitlines()[0]}"


def rounded(a):
    return [[float(f"{x:.6g}") + 0.0 for x in row] for row in np.asarray(a).tolist()]


def triangles(d):
    """the triangulation without the order Qhull leaves open"""
    s, n = d.simplices, d.neighbors.tolist()
    key = [tuple(sorted(t)) for t in s.tolist()]
    order = sorted(range(len(key)), key=key.__getitem__)
    around = [sorted((v, key[k] if k >= 0 else ()) for v, k in zip(s[i].tolist(), n[i])) for i in order]
    return key, order, around


def show(tag, p, **options):
    d = Delaunay(p, **options)
    key, order, around = triangles(d)
    x, y = d.points[d.simplices].transpose(2, 0, 1)
    ccw = ((x[:, 1] - x[:, 0]) * (y[:, 2] - y[:, 0]) > (x[:, 2] - x[:, 0]) * (y[:, 1] - y[:, 0])).all()
    print(tag, d.npoints, d.nsimplex, bool(ccw), digest(around), digest(sorted(sorted(e) for e in d.convex_hull.tolist())), len(d.coplanar))
    starts, to = d.vertex_neighbor_vertices
    print("  vertices", digest([sorted(to[a:b].tolist()) for a, b in zip(starts, starts[1:])]),
          all(v in d.simplices[t] for v, t in enumerate(d.vertex_to_simplex) if starts[v] < starts[v + 1]))
    # (bruteforce: with it SciPy keeps to its definition of tol, without it it can miss a triangle, or never end for tol < 0)
    q = d.min_bound + (rng.random((50, 2)) * 1.4 - 0.2) * (d.max_bound - d.min_bound)
    print("  find", digest([key[t] if t >= 0 else -1 for t in d.find_simplex(q).tolist()]),
          int((d.find_simplex(q, tol=0.2, bruteforce=True) >= 0).sum()), int((d.find_simplex(q, tol=-0.05, bruteforce=True) >= 0).sum()), (d.find_simplex(p) >= 0).all())
    # the planes and the affine maps, by what they do to points
    c = np.einsum("ijk,ik->ij", d.transform[:, :2], q[0] - d.transform[:, 2])
    c = np.concatenate([c, 1 - c.sum(axis=1)[:, None]], axis=1)
    print("  maps", digest([rounded([[b for _, b in sorted(zip(d.simplices[i].tolist(), c[i].tolist()))]]) for i in order]),
          rounded(d.equations[order[:1]]), rounded([[d.paraboloid_scale, d.paraboloid_shift]]), rounded(np.sort(d.plane_distance(q[:1]))[:, :3]))


def turned(region, name):
    """a region from its least vertex, in the direction of the lesser neighbour"""
    r = [name[v] for v in region]
    return min((s[i:] + s[:i] for s in (r, r[::-1]) for i in range(len(r))), default=[])


def diagram(tag, p, **options):
    v = Voronoi(p, **options)
    order = sorted(range(len(v.vertices)), key=lambda i: rounded(v.vertices[i:i + 1]))
    name = {k: i for i, k in enumerate(order)} | {-1: -1}
    ridges = sorted((sorted(a), sorted(name[k] for k in b)) for a, b in zip(v.ridge_points.tolist(), v.ridge_vertices))
    print(tag, len(v.vertices), rounded(v.vertices[order[:2]]), digest(rounded(v.vertices[order])), len(ridges), digest(ridges),
          len(v.regions), v.regions.count([]), digest([turned(v.regions[k], name) if k >= 0 else None for k in v.point_region.tolist()]), len(v.ridge_dict))


for k in range(8):
    n = int(rng.integers(5, 120))
    p = [rng.random((n, 2)), rng.normal(size=(n, 2)) * [1, 50] - 7, rng.exponential(size=(n, 2)).astype(np.float32), rng.random((n, 4))[::-1, ::3]][k % 4]
    show(f"{k}", p)
    diagram(f"{k} Voronoi", p)
show("incremental", p, incremental=True)
show("options", p, qhull_options="Qbb Qc")
diagram("options", p, qhull_options="Qbb Qc")
for a, b in (2, 2), (3, 5), (6, 6):
    diagram(f"grid {a} {b}", [[x, y] for x in range(a) for y in range(b)])

square = [[0, 0], [1, 0], [0, 1], [1, 1.5]]
d = Delaunay(square)
for name in ("points", "simplices", "neighbors", "coplanar", "equations", "transform", "convex_hull", "vertex_to_simplex", "min_bound"):
    a = getattr(d, name)
    print(name, a.shape, a.dtype)
print([type(x).__name__ for x in (d.npoints, d.nsimplex, d.ndim, d.paraboloid_scale, d.furthest_site)], [a.dtype for a in d.vertex_neighbor_vertices])
q = [[.2, .2], [0, 0], [-.01, .2], [-1e-15, .5], [-.3, .5], [5, 5], [np.nan, 0], [np.inf, 0]]
for tol in (None, 0, -.1, .5, 10, np.inf, np.nan):
    print("tol", tol, (d.find_simplex(q, tol=tol) >= 0).tolist())
one = d.find_simplex([.2, .2])
print(type(one).__name__, one.shape, one.dtype, d.find_simplex(np.zeros((2, 3, 2))).shape, d.find_simplex(np.zeros((0, 2))).shape, d.plane_distance(np.zeros((2, 3, 2))).shape)
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    print(tsearch(d, q[:1]) >= 0, w[0].category.__name__, w[0].message)

# points given twice, points that come later, and refusals
again = Delaunay(square + [[0, 0], [1, 1.5]])
print(sorted((i, j) for i, _, j in again.coplanar.tolist() if i > 3 or j > 3) != [], len(again.coplanar), (again.vertex_to_simplex >= 0).all(), again.paraboloid_scale)
print((Delaunay(square + [[0, 0]], qhull_options="Qbb").vertex_to_simplex < 0).sum(), (Voronoi(square + [[0, 0]], qhull_options="Qbb").point_region < 0).sum())
late = Delaunay(square, incremental=True)
late.add_points([[2, 2], [.5, .4]])
late.add_points(np.zeros((0, 2)))
print(late.npoints, sorted(triangles(late)[0]), late.max_bound)
print([said(lambda: late.add_points(x)) for x in ([], [1, 2], [[1, 2, 3]])])
late.close()
print(said(lambda: late.add_points([[3, 3]])), "|", said(lambda: Voronoi(square).add_points([[3, 3]])))
for x in ([], [[]], np.zeros((0, 2)), [1, 2, 3], [[1], [2]], [[1, 2]], [[1, 2], [3, 4]], [[0, 0], [1, 1], [2, 2], [3, 3]], [[0, 0], [1, 0], [0, np.nan]], [["a", "b"]] * 3):
    print(said(lambda: Delaunay(x)), "|", said(lambda: Voronoi(x)) == said(lambda: Delaunay(x)))
print(said(lambda: d.find_simplex([[1, 2, 3]])), "|", said(lambda: d.find_simplex([])), "|", said(lambda: d.plane_distance(np.zeros((1, 3)))), issubclass(QhullError, RuntimeError))


def exact(p):
    """whether the triangles are Delaunay's for the points as they are: all points used, no point in a circle, the hull filled"""
    d = Delaunay(p)
    P = [[Fraction(c) for c in x] for x in np.asarray(p, dtype=float).tolist()]
    def turn(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    total = 0
    for t in d.simplices.tolist():
        a, b, c = (P[i] for i in t)
        total += turn(a, b, c)
        for q in P:
            (ax, ay), (bx, by), (cx, cy) = ((v[0] - q[0], v[1] - q[1]) for v in (a, b, c))
            if (ax * ax + ay * ay) * (bx * cy - by * cx) - (bx * bx + by * by) * (ax * cy - ay * cx) + (cx * cx + cy * cy) * (ax * by - ay * bx) > 0:
                return False
    around = sum(P[a][0] * P[b][1] - P[a][1] * P[b][0] for t, n in zip(d.simplices.tolist(), d.neighbors.tolist())
                 for j in range(3) if n[j] < 0 for a, b in [(t[(j + 1) % 3], t[(j + 2) % 3])])
    return len(set(d.simplices.reshape(-1).tolist())) == len(set(map(tuple, P))) and total == around


grid = np.array([[x, y] for x in range(5) for y in range(5)])
sets = [grid * 0.1, grid * [0.1, 0.3] + 1 / 3, grid @ np.array([[.8, .6], [-.6, .8]]) * 0.7, [[0, 0], [1, 0], [2, 1e-17], [3, 0], [1.5, 1e-300]], grid * 1e200, grid * 1e-200]
print("exact", all(exact(p) for p in sets) if ours else True)


def refused():
    """the calls that memory stopped after they had started: each in a new instance, which may grow by what the kernel said it needs"""
    import _skltree
    from scipy.cluster import hierarchy
    late = 0

    def fresh():
        # (a call of another area that is refused gives back the idle instances)
        _skltree._test_bound(4 << 20)
        try:
            hierarchy.linkage(np.zeros((4000, 1)), "ward")
        except MemoryError:
            _skltree._test_bound(None)

    for k in range(10):
        n = [9384, 25907, 7780, 12183, 4223, 1500, 9000, 3293, 6000, 700][k]
        i, s = np.arange(n) * 1.0, int(n ** .5)
        p = [np.stack([i % s, i // s], 1), rng.random((n, 2)), np.stack([np.cos(i), np.sin(i)], 1), np.stack([i, i * i], 1), rng.integers(0, 40, (n, 2)) * 1.0][k % 5]
        d = Delaunay(p)
        for call in (lambda: Delaunay(p), lambda: Voronoi(p), lambda: d.find_simplex(p[:n >> k % 4] * 1.01)):
            fresh()
            try:
                call()
            except MemoryError:
                late += 1
    return late


print("refused after the start:", refused() if ours else 0)
