# scipy.spatial.ConvexHull over the kernel of exact hulls (engine/algo-hulls-hull-exact), against SciPy 1.18.1 with NumPy 2.5.1,
# whose output is hulls_hull_exact.expected.  What SciPy leaves open (the order of the simplices, which corner is first) is
# put in one form here.  The last rows are Sagebrush's own: what is exact there and isn't in Qhull, and the kernel's memory.
import hashlib
import numpy as np
from scipy.spatial import ConvexHull, QhullError

try:
    import _skltree
except ImportError:
    _skltree = None


def form(h):
    """the hull by its points' coordinates: vertices, facets' planes, volume, area"""
    d, P = h.ndim, h.points
    v = [tuple(p) for p in P[h.vertices].tolist()]
    if d == 2:
        i = v.index(min(v))
        v = v[i:] + v[:i]
    else:
        assert h.vertices.tolist() == sorted(h.vertices.tolist())
        v.sort()
    assert h.nsimplex == len(h.simplices) == len(h.neighbors) == len(h.equations)
    S = [set(s) for s in h.simplices.tolist()]
    for s, n in zip(h.simplices.tolist(), h.neighbors.tolist()):
        for k in range(d):  # the neighbour opposite corner k has the others
            assert S[n[k]] & set(s) == set(s) - {s[k]} and n[k] != -1
    # each simplex is in its plane, and the points (some of many) are on its inner side
    corners = P[h.simplices]
    size = 1e-13 * np.abs(P).max()
    assert np.abs((corners * h.equations[:, None, :-1]).sum(axis=2) + h.equations[:, -1:]).max() <= size
    if h.good is None:
        some = P[::len(P) // 40 + 1]
        assert (some @ h.equations[:, :-1].T + h.equations[:, -1]).max() <= size
    planes = sorted({tuple(e) for e in (np.round(h.equations, 5) + 0.0).tolist()})
    text = repr((v, planes))
    return f"{len(v)} {h.nsimplex} {len(planes)} {hashlib.sha256(text.encode()).hexdigest()[:12]} {h.volume:.9g} {h.area:.9g}"


def show(name, *args, **kw):
    try:
        h = ConvexHull(*args, **kw)
        print(name, form(h))
        return h
    except Exception as e:
        print(name, type(e).__name__, str(e).split("(")[0][:60].strip())


r = np.random.default_rng(5)
for d in (2, 3):
    for n in (d + 1, 7, 40, 199, 200):
        x = r.standard_normal((n, d))
        round_ = x / np.sqrt((x ** 2).sum(axis=1))[:, None]
        show(f"normal {d} {n}", x)
        show(f"round {d} {n}", round_)
        show(f"integers {d} {n}", r.integers(-50, 50, (n, d)))
        show(f"far {d} {n}", np.rint(round_ * 1000) + 1e6)
show("many", r.standard_normal((20000, 3)))
show("grid", np.stack(np.meshgrid(*[np.arange(12.0)] * 3), -1).reshape(-1, 3))

# kinds of input; the points are the array itself where it can be
x = r.standard_normal((50, 3))
show("float32", x.astype(np.float32))
show("Fortran", np.asfortranarray(x))
show("strided", np.repeat(np.repeat(x, 2, axis=0), 2, axis=1)[::-2, ::2])
show("list", x.round(1).tolist())
show("bool", [[True, False], [False, False], [True, True]])
x.flags.writeable = False
h = show("read-only", x)
print(h.points is x, h.min_bound.tolist() == x.min(axis=0).tolist(), h.max_bound.tolist() == x.max(axis=0).tolist())
print([type(v).__name__ for v in (h.volume, h.area, h.nsimplex, h.npoints, h.ndim)], h.good, h.coplanar.shape,
      [str(a.dtype) for a in (h.vertices, h.simplices, h.neighbors, h.equations, h.coplanar)])

# errors
box = [[0, 0], [4, 0], [4, 4], [0, 4], [2, 2]]
for name, bad in [("no rows", np.zeros((0, 2))), ("one row", [[1, 2]]), ("two rows", [[1, 2], [3, 4]]), ("one point", [1, 2]),
                  ("one column", np.ones((5, 1))), ("NaN", box + [[np.nan, 0]]), ("line", [[0, 0], [1, 1], [2, 2], [3, 3]]),
                  ("plane", [[0, 0, 1], [1, 1, 2], [2, 0, 1], [3, 5, 6], [1, 2, 3]]), ("same x", [[1.5, 0], [1.5, 2], [1.5, 5]]),
                  ("text", [["a", "b"]] * 4)]:
    show(name, bad)
show("options", box, qhull_options=5)
print(issubclass(QhullError, RuntimeError), QhullError.__module__)

# points on the boundary, and facets seen from a point
h = ConvexHull(box + [[1, 0], [4, 4], [0, 0], [3, 0], [0, 1]], qhull_options="Qt Qc")
edge = [sorted(s) for s in h.simplices.tolist()]
print(sorted([p, edge[f], v] for p, f, v in h.coplanar.tolist() if p != 6 and p != 7), sorted((p, v) for p, _, v in h.coplanar.tolist())[2:4])
cube = np.array([[i >> 2 & 1, i >> 1 & 1, i & 1] for i in range(8)], float)
for options in ("QG8", "QG-8", "QG3"):
    h = ConvexHull(np.vstack([cube, [[2, 0.5, 3]]]), qhull_options=options)
    print(options, form(h), h.good.dtype, sorted({tuple((e + 0.0).round(6).tolist()) for e in h.equations[h.good]}))
# in four dimensions, from points in the plane of one facet or of several: those aren't seen
cube = np.array([[i >> k & 1 for k in range(4)] for i in range(16)], float)
for p in ([1, 0.5, 0.5, 0.5], [2, 1, 0.5, 0.5], [2, 1, 0, 3]):
    for o in ("QG16", "QG-16"):
        h = ConvexHull(np.vstack([cube, [p]]), qhull_options=o)
        print(o, p, sorted({tuple((e + 0.0).round(6).tolist()) for e in h.equations[h.good]}))

# points added later
h = ConvexHull(box, incremental=True)
print(h.add_points([[6, 2]]), form(h), h.npoints)
h.add_points([[2, 9], [1, 1]], restart=True)
print(form(h), h.points[-3:].tolist())
for more in ([[1, 2, 3]], []):
    try:
        h.add_points(more)
    except ValueError as e:
        print(e)
h.close()
for closed in (h, ConvexHull(box)):
    try:
        closed.add_points([[9, 9]])
    except RuntimeError as e:
        print(e)

# Sagebrush's own (python3 prints what is right)
if _skltree is None:
    print("exact: [0, 1, 2, 3, 4] True True")
    print("huge: [0, 1, 2] 5e+299")
    print("seen from a point one rounding outside, on the edge, one inside: [[1, 2]] [] []")
    print("memory: 0 of 20 calls refused after the start")
else:
    h = ConvexHull([[0, 0], [0.5, -1e-17], [1, 0], [1, 1], [0, 1]])
    x = np.random.default_rng(1).standard_normal((400, 3))
    x = np.vstack([x, x[:50] / 2 + x[50:100] / 2])
    s = ConvexHull(x)
    a, b, c = x[s.simplices[:, 0]], x[s.simplices[:, 1]], x[s.simplices[:, 2]]
    volume = (a * np.cross(b, c)).sum() / 6
    print("exact:", h.vertices.tolist(), h.volume == 1.0, abs(volume - s.volume) < 1e-12 * volume)
    h = ConvexHull([[0, 0], [1e300, 0], [0, 1e-0]])
    print("huge:", h.vertices.tolist(), h.volume)
    seen = []
    for x in (np.nextafter(1.0, 2), 1.0, np.nextafter(1.0, 0)):
        h = ConvexHull([[0, 0], [1, 0], [1, 1], [0, 1], [x, 0.5]], qhull_options="QG4")
        seen.append(sorted(map(sorted, h.simplices[h.good].tolist())))
    print("seen from a point one rounding outside, on the edge, one inside:", *seen)
    # The kernel's need: with the memory bounded to little more than a call says it needs, it is never refused halfway.
    import _algos
    halfway = calls = 0
    for k in range(10):
        d = 2 + k % 2
        n = [90000, 500, 500, 500, 500, 500, 1000, 3000, 100, 100][k]
        x = r.standard_normal((n, d))
        if k > 1:
            x /= np.sqrt((x ** 2).sum(axis=1))[:, None]
        if k in (4, 5):
            x = np.repeat(np.rint(x * 2.0 ** (20 * k - 60)), 3, axis=0)
        if k in (6, 7):
            x *= 1e-200
        if k > 7:
            x *= 2.0 ** r.integers(-400, 400, (n, 1)).astype(float)
        keep, (low, high) = _algos.call("hulls", "hull-exact-keep", (x,), x.shape)
        for kernel, p, more in (("hull-exact-keep", x, ()), ("hull-exact", x[keep.astype(int)], (low, high, True))):
            numbers, bound = (*p.shape, *more), 2 ** 20
            while True:
                _skltree._test_bound(int(bound))
                try:
                    _algos.room("hulls", kernel, (p.size,), numbers)
                    break
                except MemoryError:
                    bound *= 1.05
            calls += 1
            try:
                _algos.call("hulls", kernel, (p,), numbers)
            except MemoryError:
                halfway += 1
            _skltree._test_bound(None)
    print(f"memory: {halfway} of {calls} calls refused after the start")
