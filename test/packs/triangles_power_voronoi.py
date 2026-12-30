# scipy.spatial.Voronoi and the power diagrams of lib/_packs/triangles_power_voronoi.py.  The numbering of vertices and regions is
# nobody's promise, so a diagram is printed by the places of its vertices.  The expected output is SciPy 1.18.1's, run on this
# file, except where `here` says so; that of the power diagrams is cut out of the window by half-planes, below.
import hashlib
import math
import sys
import warnings

import numpy as np
from scipy.spatial import QhullError, Voronoi

here = "sagebrush" in sys.version.lower() or not hasattr(np, "ma")
warnings.simplefilter("ignore")


def form(v, digits=7):
    at = [tuple(x) for x in (np.round(v.vertices, digits) + 0.0).tolist()]
    name = lambda c: "inf" if c < 0 else at[c]
    points = [tuple(p) for p in v.points.tolist()]
    first = {}
    for i, p in enumerate(points):
        first.setdefault(p, i)
    ridges = sorted((sorted(first[points[i]] for i in r), sorted(map(str, map(name, e))))
                    for r, e in zip(v.ridge_points.tolist(), v.ridge_vertices))
    regions = []
    for k in v.point_region.tolist():
        c = v.regions[k] if k >= 0 else []
        if len(c) > 2:  # (around the region, from its least corner on, in the direction of its lesser neighbour)
            i = min(range(len(c)), key=lambda i: str(name(c[i])))
            c = c[i:] + c[:i]
            if str(name(c[-1])) < str(name(c[1])):
                c = c[:1] + c[:0:-1]
            regions.append([str(name(x)) for x in c])
        else:
            regions.append(sorted(str(name(x)) for x in c))
    return sorted(at), ridges, regions


def show(label, points, digits=7, **k):
    try:
        v = Voronoi(points, **k)
    except (QhullError, ValueError, TypeError) as e:
        said = str(e).split("\n")[0]
        print(label, type(e).__name__, said.split(":")[0] if isinstance(e, QhullError) else said)
        return
    print(label, len(v.vertices), len(v.ridge_points), sum(e[0] < 0 for e in v.ridge_vertices), len(v.regions), v.regions.count([]),
          v.point_region.tolist().count(-1), hashlib.sha256(repr(form(v, digits)).encode()).hexdigest()[:12])
    return v


def turned(p, a, shift=0.0):
    (x, y), c, s = np.asarray(p, float).T, math.cos(a), math.sin(a)
    return np.stack([x * c - y * s + shift, x * s + y * c - shift], axis=1)


grid = lambda m, n: [[i, j] for i in range(m) for j in range(n)]
r = np.random.default_rng(1)

# (these nine points: the example in the documentation of scipy.spatial.Voronoi, SciPy 1.18.1, BSD 3-Clause, in NOTICE.md)
v = show("SciPy's example", grid(3, 3))
print(form(v))
print(v.points.dtype, v.vertices.dtype, v.ridge_points.dtype, v.point_region.dtype, type(v.regions[1][0]).__name__,
      type(v.ridge_vertices[0]).__name__, v.furthest_site, v.npoints, v.ndim, v.min_bound, v.max_bound,
      sorted(v.ridge_dict.values()) == sorted(v.ridge_vertices), all(a < b for a, b in v.ridge_vertices))
for n in (3, 4, 10, 40, 150):
    show(f"random {n}", r.random((n, 2)))
show("scaled", r.normal(size=(50, 2)) * 1e6, 0)
show("whole numbers", r.integers(0, 9, (60, 2)))
show("a grid of tenths", np.array(grid(9, 7)) * 0.1)

# what the rounding of the coordinates alone keeps apart is one
for n in (5, 12, 200):
    a = 2 * np.pi * np.arange(n) / n
    circle = np.stack([np.cos(a), np.sin(a)], axis=1)
    show(f"circle {n}", circle)
    show(f"circle {n} and its centre", np.concatenate([circle, [[0, 0]]]))
for a in (0.3, 0.7, 2.5):
    show(f"grid turned by {a}", turned(grid(10, 10), a))
x = np.linspace(0, 1, 8)
line = np.stack([x, 0.1 * x + 0.3], axis=1)
show("a slanted line", line)
show("a slanted line and a point", np.concatenate([line, [[0.5, 2.0]]]))

# far from the origin SciPy loses vertices: the reference is the same diagram, moved without rounding
near = r.integers(0, 2 ** 20, (300, 2)) / 2 ** 20
for shift in (2.0 ** 14, 2.0 ** 20, 2.0 ** 30):
    v = Voronoi(near + shift if here else near)
    # (the vertices are rounded at the shifted place, so the pairs of neighbours and the counts are compared)
    pairs = sorted(sorted(p) for p in v.ridge_points.tolist())
    print("moved", len(v.vertices), len(v.regions), hashlib.sha256(repr(pairs).encode()).hexdigest()[:12])

# milliseconds since 1970 beside a length: the diagram is that of the same table in whole numbers (SciPy's isn't)
same = [True, True]
if here:
    o, T = np.random.default_rng(12), 1767000000000
    for k, wide in enumerate((1, 100)):
        I = np.c_[1000 * o.integers(0, 20, 1000), o.integers(0, 100 * wide + 1, 1000)]
        v, w = Voronoi(np.c_[T + I[:, 0], I[:, 1] / 100]), Voronoi(np.c_[100 * I[:, 0], I[:, 1]].astype(float))
        same[k] = bool(np.array_equal(v.ridge_points, w.ridge_points) and len(v.vertices) == len(w.vertices))
print("times", same)
# and a clock of 512 ticks a second on ten days of a year
few = True
if here:
    I = np.c_[(np.sort(o.integers(0, 365, 10))[:, None] * 86400 * 512 + np.arange(100)).ravel(), o.integers(-200, 201, 1000)]
    v, w = Voronoi(np.c_[T / 1000 + I[:, 0] / 512, I[:, 1] / 100]), Voronoi(np.c_[100 * I[:, 0], 512 * I[:, 1]].astype(float))
    few = len(set(map(tuple, w.ridge_points.tolist())) ^ set(map(tuple, v.ridge_points.tolist()))) < 5
print("512 ticks", few)

# points at one place share a region; options; kinds of arguments
u = r.random((20, 2))
twice = np.concatenate([u, u[:5], u[:2]])
v = show("equal points", twice)
print([int(v.point_region[i] == v.point_region[20 + i]) for i in range(5)])
for o in ("Qbb Qc Qz", "Qbb Qc"):
    show(o, twice, qhull_options=o)
v = Voronoi(twice, qhull_options="Qbb Qz")  # (without Qc only one of them has it, SciPy's choice which)
print("Qbb Qz", len(v.regions), v.point_region.tolist().count(-1))
v = show("incremental", u, incremental=True)
v.add_points([[0.5, 2.0], [3.0, 0.1]])
v.add_points(np.zeros((0, 2)))
print(len(v.vertices), v.npoints, len(v.regions), hashlib.sha256(repr(form(v)).encode()).hexdigest()[:12])
v.close()
for f in (lambda: v.add_points([[1, 2]]), lambda: Voronoi(u, incremental=True).add_points([1, 2])):
    try:
        f()
    except (RuntimeError, ValueError) as e:
        print(type(e).__name__, e)
fixed = u.copy()
fixed.flags.writeable = False
wide = np.full((40, 4), np.nan)
wide[::2, ::2] = u
for label, p in (("list", u.tolist()), ("float32", u.astype(np.float32)), ("read-only", fixed), ("strided", wide[::2, ::2]),
                 ("Fortran", np.asfortranarray(u)), ("backwards", u[::-1]), ("booleans", np.array(grid(2, 2), bool))):
    show(label, p)
for label, p in (("nothing", []), ("no rows", np.zeros((0, 2))), ("one column", [[1.0], [2.0], [3.0]]), ("three axes", np.zeros((2, 2, 2))),
                 ("NaN", [[0, 0], [1, 0], [0, np.nan], [1, 1]]), ("text", [["a", "b"]]), ("two points", [[0, 0], [1, 1]]),
                 ("on a line", [[0, 0], [1, 1], [2, 2], [5, 5]])):
    show(label, p)


# the power diagram: each cell cut out of the window by all other sites' half-planes
def cut(q, a, b, c):
    out = []
    for (x, y), (u, v) in zip(q, q[1:] + q[:1]):
        d, e = a * x + b * y - c, a * u + b * v - c
        if d <= 0:
            out.append((x, y))
        if d < 0 < e or e < 0 < d:
            out.append((x + d / (d - e) * (u - x), y + d / (d - e) * (v - y)))
    return out


def by_cutting(s, w, window):
    rows = []
    for i, (px, py) in enumerate(s):
        q = window
        for j, (x, y) in enumerate(s):
            if j != i and (x, y) == (px, py):
                q = [] if (-w[j], j) < (-w[i], i) else q
            elif j != i:
                q = cut(q, 2 * (x - px), 2 * (y - py), x * x + y * y - px * px - py * py - w[j] + w[i])
        t = [(a, b, c, d, a * d - c * b) for (a, b), (c, d) in zip(q, q[1:] + q[:1])]
        area = sum(k[4] for k in t) / 2
        rows.append((area, sum((a + c) * k for a, b, c, d, k in t) / 6 / area, sum((b + d) * k for a, b, c, d, k in t) / 6 / area)
                    if area > 1e-12 else (0.0, 0.0, 0.0))
    return rows


sites = [tuple(p) for p in (r.integers(0, 40, (30, 2)) / 32).tolist()]
sites += sites[:3]
weights = (r.integers(0, 64, 33) / 1024).tolist()
box, five = (0, 0, 1, 1), [(0.1, 0.0), (1.0, 0.2), (1.1, 0.9), (0.4, 1.2), (0.0, 0.6)]
for label, w, window in (("box", weights, box), ("polygon", weights, five), ("the other way round", weights, five[::-1]), ("no weights", None, box)):
    if here:
        from _packs import triangles_power_voronoi as side
        d = side.power_diagram(sites, w, window)
        rows = [(a, x, y) if k == 0 else (0.0, 0.0, 0.0) for k, a, (x, y) in zip(d.status, d.area, d.centroid)]
    else:
        corners = [(0, 0), (1, 0), (1, 1), (0, 1)] if window == box else five
        rows = by_cutting(sites, w or [0.0] * 33, corners)
    # (times a factor, since numbers of few digits may lie halfway between two of nine)
    rows = [tuple(round(float(x) * 0.987654321, 9) + 0.0 for x in t) for t in rows]
    print(label, sum(t[0] > 0 for t in rows), round(sum(t[0] for t in rows), 7), hashlib.sha256(repr(rows).encode()).hexdigest()[:12], rows[:2])

# a call that starts has the memory it needs: under the least bound that lets it start, none is refused later
late = 0
if here:
    import _algos
    import _skltree
    from _packs import triangles_power_voronoi as side
    a = 2 * np.pi * np.arange(1000) / 1000
    circle = np.stack([np.cos(a), np.sin(a)], axis=1)
    centre, spread = np.concatenate([circle, [[0.0, 0.0]]]), r.random((1000, 2)) * 10.0 ** r.integers(-90, 90, (1000, 1))
    square = np.array([[-2.0, -2.0], [2.0, -2.0], [2.0, 2.0], [-2.0, 2.0]])
    shapes = [("power_voronoi_plane", (p,), (len(p), 1, side._bits(p))) for p in (circle, centre, spread, r.random((9000, 2)), r.random((40, 2)))]
    shapes += [("power_voronoi", (p, w, c), (len(p), len(c), side._bits(np.concatenate([p.ravel(), c.ravel()]), w)))
               for p, w, c in ((centre, None, square), (centre, np.zeros(1001), circle * 1.5), (r.random((2000, 2)), r.random(2000) * 1e-3, square),
                               (spread[:300], None, square), (r.random((9, 2)), None, circle))]
    for name, arrays, numbers in shapes:
        lengths = tuple(0 if x is None else x.size for x in arrays)
        low, high = 2 ** 20, 2 ** 32
        while high - low > 30000:
            bound = (low + high) // 2
            _skltree._test_bound(bound)
            try:
                _algos.room("triangles", name, lengths, numbers)
                high = bound
            except MemoryError:
                low = bound
        _skltree._test_bound(high + 65536)
        try:
            _algos.call("triangles", name, arrays, numbers)
        except MemoryError:
            late += 1
        _skltree._test_bound(None)
print("refused after the start:", late)
