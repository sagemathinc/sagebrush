# scipy.spatial.Delaunay in the plane (engine/algo-triangles-cdt).  The lines down to "ours" are SciPy 1.18.1's; the order of the
# triangles is left open there, so they are shown sorted.  The rest are promises SciPy doesn't make, or that it can't be asked
# about: checked here in whole numbers.
import random, warnings, zlib
import numpy as np
from scipy.spatial import Delaunay, QhullError, tsearch

warnings.simplefilter("ignore")
R = random.Random(1)
def points(n, scale=1.0, by=1.0):
    return np.array([[R.random() * scale, R.random() * scale * by] for _ in range(n)])
def key(s):
    return tuple(sorted(int(v) for v in s))
def text(x):
    return "%.6g" % (x + 0.0)

def show(tag, p, **kw):
    d = Delaunay(p, **kw)
    s, nb = d.simplices, d.neighbors
    K = [key(t) for t in s]
    ip, ix = d.vertex_neighbor_vertices
    whole = sorted((K[i], sorted((int(s[i, k]), K[nb[i, k]] if nb[i, k] >= 0 else None) for k in range(3))) for i in range(len(s))), \
        sorted(key(e) for e in d.convex_hull), [sorted(ix[ip[i]:ip[i + 1]].tolist()) for i in range(d.npoints)]
    mid = d.points.mean(axis=0) + (d.max_bound - d.min_bound) * 0.1
    T = d.transform
    # (each triangle's barycentric coordinates of one point, by the corners' numbers)
    w = np.einsum("ijk,ik->ij", T[:, :2], mid - T[:, 2])
    w = np.concatenate([w, 1 - w.sum(axis=1, keepdims=True)], axis=1)
    q = d.min_bound + np.array([[R.random() * 1.2 - 0.1, R.random() * 1.2 - 0.1] for _ in range(40)]) * (d.max_bound - d.min_bound)
    at = [K[i] if i >= 0 else None for i in d.find_simplex(q)]
    assert at == [K[i] if i >= 0 else None for i in d.find_simplex(q, bruteforce=True)]
    assert all(v in s[t] for v, t in enumerate(d.vertex_to_simplex))
    print(tag, d.nsimplex, zlib.crc32(repr((whole, at)).encode()), *[text(x) for x in (d.paraboloid_scale, d.paraboloid_shift,
          *d.equations[K.index(min(K))], *(w * s).sum(axis=1)[[K.index(min(K)), K.index(max(K))]], d.plane_distance(mid).max(), np.abs(d.equations).sum())],
          d.simplices.dtype, d.neighbors.dtype, d.convex_hull.dtype, d.coplanar.shape, d.find_simplex(q).dtype)

for n in (3, 4, 5, 9, 30, 300):
    show("uniform %d" % n, points(n))
show("small", points(50, 1e-3) + 1)
show("large", points(50, 1e9))
show("thin", points(50, 1, 1e-4))
p = points(40)
p.flags.writeable = False
for tag, q in [("float32", p.astype(np.float32)), ("list", p.tolist()), ("every second", p[::2]), ("columns turned", p[:, ::-1]), ("Fortran", np.asfortranarray(p)),
               ("integers", (p * 1e6).astype(int))]:
    show(tag, q)
show("no Qbb", p, qhull_options="Qc Qz")
show("incremental", p, incremental=True)
for tag, q in [("no points", []), ("empty", np.zeros((0, 2))), ("one column", [[1], [2], [3]]), ("one row", [[1, 2]]), ("two rows", [[1, 2], [3, 4]]), ("1-D", [1, 2, 3]),
               ("3-D array", np.zeros((3, 2, 2))), ("a line", [[0, 0], [1, 1], [2, 2]]), ("NaN", [[0, 0], [1, 0], [0, float("nan")]]), ("infinite", [[0, 0], [1, 0], [0, float("inf")]]),
               ("text", [["a", "b"]]), ("complex", [[0, 0], [1, 0], [0, 1j]])]:
    try:
        print(tag, Delaunay(q).nsimplex)
    except (ValueError, TypeError, QhullError) as e:
        print(tag, type(e).__name__, *[] if isinstance(e, QhullError) else [e])
print("nearly singular", [bool(np.isnan(Delaunay([[0, 0], [1, 0], [.5, h], [.5, 1]]).transform).any()) for h in (1e-10, 1e-12, 1e-13, 1e-15)])
d = Delaunay([[0, 0], [1, 0], [0, 1]])
e = Delaunay([[0, 0], [1, 0], [0, 1], [1, 1.5]], incremental=True)
nan = float("nan")
for f in [lambda: d.find_simplex([.2, .2]), lambda: d.find_simplex([[[.2, .2], [3, 3]]]), lambda: d.find_simplex([1, 2, 3]), lambda: d.find_simplex(np.zeros((3, 0, 2))),
          lambda: d.find_simplex([[nan, 1], [-1e-15, .2], [-1e-13, .2], [0, 0], [.5, .5]]), lambda: d.find_simplex([-1e-3, .2], tol=.1), lambda: d.find_simplex([[.1, .1], [0, 0]], tol=-.05),
          lambda: tsearch(d, [.2, .2]), lambda: d.plane_distance(np.zeros(3)), lambda: d.plane_distance(np.zeros((2, 3, 2))).shape, lambda: d.lift_points(np.array([1., 2.])).tolist(),
          lambda: d.add_points([[1, 1]]), lambda: e.add_points([1, 1]), lambda: e.add_points([[5, 4]]), lambda: (e.npoints, sorted(key(s) for s in e.simplices), e.max_bound.tolist()),
          lambda: e.close(), lambda: e.add_points([[1, 1]]), lambda: Delaunay([[0, 0], [1, 0], [0, 1], [2, 2]], qhull_options=3), lambda: (Delaunay.__module__, QhullError.__mro__[1])]:
    try:
        print(repr(f()))
    except Exception as x:
        print(type(x).__name__, x)

print("ours")
import _algos
from _packs import triangles_cdt as T

def orient(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
def beyond(a, b, c, d):
    # (positive: d is strictly inside the circle through a, b, c)
    (ax, ay), (bx, by), (cx, cy) = [(x - d[0], y - d[1]) for x, y in (a, b, c)]
    return (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay)

# grids and circles: every distinct point used, the hull filled, no circle with a point in it; and points on sides are found
ring = [(x, y) for x in range(-65, 66) for y in range(-65, 66) if x * x + y * y == 65 * 65]
wrong = looked = 0
for P in [[(i % 7, i // 7) for i in range(49)], ring, ring + ring[::-1] + [(0, 0)], [(3 * i * i, i) for i in range(-9, 9)] * 2, [(R.randrange(9), R.randrange(9)) for _ in range(60)]]:
    d = Delaunay(P)
    s, nb = d.simplices.tolist(), d.neighbors.tolist()
    wrong += {v for t in s for v in t} != {P.index(p) for p in P}
    area = sum(orient(*[P[v] for v in t]) for t in s)
    ends = dict((P[t[(k + 1) % 3]], P[t[(k + 2) % 3]]) for t, n in zip(s, nb) for k in range(3) if n[k] < 0)
    wrong += area != sum(a[0] * b[1] - a[1] * b[0] for a, b in ends.items())
    for t, n in zip(s, nb):
        abc = [P[v] for v in t]
        wrong += orient(*abc) <= 0 or t[0] != min(t) or any(beyond(*abc, P[v]) > 0 for j in n if j >= 0 for v in s[j])
    q = [(P[t[k]][0] + P[t[k - 1]][0], P[t[k]][1] + P[t[k - 1]][1]) for t in s for k in range(3)] + [(2 * x, 2 * y) for x, y in P]
    for p, i in zip(q, d.find_simplex(np.array(q) / 2).tolist()):
        a, b, c = [(2 * P[v][0], 2 * P[v][1]) for v in s[i]]
        wrong += i < 0 or min(orient(a, b, p), orient(b, c, p), orient(c, a, p)) < 0
        looked += 1
print("degenerate", looked, "wrong", wrong)

# SciPy leaves out points this near to another; and it gives a vertex's number for a repeated point's triangle
p = np.array([[0, 0], [1, 0], [0, 1], [1, 1], [.5, .25], [.5, .25 + 2.0 ** -50], [1, 1], [0, 0]])
d = Delaunay(p)
print("near", sorted(set(d.simplices.ravel().tolist())), d.coplanar[:, [0, 2]].tolist(), all(v in d.simplices[t] for _, t, v in d.coplanar),
      d.vertex_to_simplex[6:].tolist() == d.coplanar[:, 1].tolist(), Delaunay(p, qhull_options="Qbb Qz").vertex_to_simplex[6:].tolist())
p = points(60)
d = Delaunay(np.concatenate([p, p[::-1]]))
print("repeated", len(d.coplanar), all(v in d.simplices[d.vertex_to_simplex[i]] for i, _, v in d.coplanar))
# the same triangles far from 1
p = points(60)
s = Delaunay(p).simplices
print("scale", [(Delaunay(p * f).simplices == s).all() and (Delaunay(p * f).find_simplex(p[s].mean(axis=1) * f) == range(len(s))).all() for f in (2.0 ** -900, 2.0 ** 900)])
# many points looked up, in a triangulation of many
p, q = points(3000), points(2000)
d = Delaunay(p)
i = d.find_simplex(q)
w = np.einsum("ijk,ik->ij", d.transform[i][:, :2], q - d.transform[i][:, 2])
print("found", (i >= 0).sum() > 1900, (w[i >= 0] > -1e-9).all() and (w[i >= 0].sum(axis=1) < 1 + 1e-9).all())

# constraints: a square with a square hole, an open chain, a constraint through a vertex, one twice, a crossing
P = [[0, 0], [6, 0], [6, 6], [0, 6], [2, 2], [4, 2], [4, 4], [2, 4], [3, 1]]
box, hole = [[0, 1], [1, 2], [2, 3], [3, 0]], [[4, 5], [5, 6], [6, 7], [7, 4]]
def constrained(C):
    t = T.triangulate(P, C)
    a = np.array([orient(*[P[v] for v in s]) for s in t.triangles])
    sides = {tuple(sorted((int(s[(k + 1) % 3]), int(s[(k + 2) % 3])))) for s, c in zip(t.triangles, t.constrained) for k in range(3) if c[k]}
    return t.closed, int(a.sum()), int(a[t.inside].sum()), sorted(sides)
for C in [None, box, box + hole, [[4, 2]], [[4, 6], [6, 4], [0, 2], [5, 5]], hole[:3]]:
    print("constraints", constrained(C))
for C in [[[4, 6], [5, 7]], [[0, 9]], [[0, -1]]]:
    try:
        print(constrained(C))
    except T.Refused as x:
        print(x)
t, n = T.polygon([P[:4], P[4:8] + P[4:5]])
print("polygon", sum(orient(*[(P[:8] + P[4:5])[v] for v in s]) for s in t), len(t), (n < 0).sum())
for rings in ([P[:4], [[7, 7], [8, 7], [8, 8]]], [P[4:8], P[:4]], [P[:4], P[4:8], [[3, 3], [3.5, 3], [3, 3.5]]], [P[:4], [[0, 0], [1, 2], [2, 1]]], [P[:2]], [[[0, 0], [1, 1], [1, 0], [0, 1]]]):
    try:
        print(len(T.polygon(rings)[0]))
    except T.Refused as x:
        print(x)

# what the kernels say they need is enough: no call is refused after its start.  (Each runs in a new instance, whose memory may
# grow by just that: a call that fails gives up the one before.)
def refused(f):
    try:
        _algos.call("triangles", "cdt-locate", (), (0, 0))
    except SystemError:
        pass
    try:
        f()
    except T.Refused:
        pass
    except MemoryError:
        return 1
    return 0
u = np.random.default_rng(0).random((5000, 2))
n, g = len(u), np.stack(np.meshgrid(np.arange(70), np.arange(70)), -1).reshape(-1, 2)
circle = np.stack([np.cos(u[:, 0] * 6.28), np.sin(u[:, 0] * 6.28)], axis=1)
across = np.argsort(u[:, 0])
d = Delaunay(u)
print("refused after the start", sum(map(refused, [
    lambda: T.triangulate(np.concatenate([u + i for i in range(8)])), lambda: T.triangulate(g), lambda: T.triangulate(circle), lambda: T.triangulate(g * [1, 0]), lambda: T.triangulate(u, [[across[0], across[-1]]]),
    lambda: T.triangulate(u, np.stack([across[:-1], across[1:]], axis=1)), lambda: T.triangulate(u, np.stack([across[1:], across[1:] * 0 + across[0]], axis=1)),
    lambda: T.triangulate(g, np.repeat(np.stack([np.arange(70 * 69), np.arange(70, 70 * 70)], axis=1), 5, axis=0)), lambda: T.triangulate(u, (u[:2500] * n).astype(int)),
    lambda: T.polygon([np.stack([np.arange(5000.), np.arange(5000.) ** 2], axis=1)]), lambda: d.find_simplex(np.concatenate([u] * 40))])))
