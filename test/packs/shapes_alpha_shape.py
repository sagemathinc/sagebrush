# MATLAB's alphaShape and its functions (lib/_packs/shapes_alpha_shape.py).  The output was pinned from the definitions in exact
# fractions (sets of at most 20 points: every triangle whose circle is empty, by brute force), from SciPy 1.18.1's
# Delaunay with exact radii (larger random sets), and by hand for the squares and cubes.
# How many sets, and from which on: the arguments (with them, two radii of each set instead of one).
import hashlib, sys
import numpy as np
import _matlab
from _matlab import Char

COUNT = int(sys.argv[1]) if len(sys.argv) > 1 else 16
FIRST = int(sys.argv[2]) if len(sys.argv) > 2 else 0
ALPHAS = 1 if len(sys.argv) < 2 else 2


def call(name, *args, n=1):
    return _matlab._B[name].call(n, list(args))


def m(a):  # a matrix as MATLAB mode stores it
    return np.ascontiguousarray(np.asarray(a, dtype=float).T)


def rows(a):
    return np.asarray(a).T.astype(int).tolist()


def turned(row):  # a simplex or facet with its orientation, whichever vertex comes first
    odd = sum(a > b for i, a in enumerate(row) for b in row[i + 1:]) % 2
    return (*sorted(row), odd)


def said(x):
    return hashlib.sha256(repr(x).encode()).hexdigest()[:10]


def g(x):
    return "%.9g" % float(np.asarray(x).reshape(-1)[0])


def points(rng, k, d):
    n = int(rng.integers(1, 15 if d == 2 else 11))
    if k % 8 == 0:  # (for SciPy: in general position)
        return rng.random((60 if d == 2 else 40, d))
    if k % 8 == 1:
        return rng.random((n, d))
    if k % 8 == 2:  # many on one circle, repeated ones
        return rng.integers(0, 4, (n, d)).astype(float)
    if k % 8 == 3:
        return rng.integers(-2, 3, (n, d)) * 0.1
    if k % 8 == 4:  # far apart
        return np.concatenate([rng.integers(0, 3, (n, d)).astype(float), [[1e300] * d]])
    if k % 8 == 5:
        return rng.integers(0, 3, (n, d)) * 2.0 ** -1000
    if k % 8 == 6:  # on a line or in a plane
        p = rng.integers(-3, 4, (n, d)).astype(float)
        p[:, -1] = p[:, 0]
        return p
    return 0.5 ** rng.integers(0, 60, (n, 1)) * rng.random((n, d))


def show(tag, s, d, q, rest=()):
    area, edge = ("area", "perimeter") if d == 2 else ("volume", "surfaceArea")
    k = int(call("numRegions", s))
    sizes = [float(call(area, s, float(i + 1))) for i in range(k)]
    print(tag, k, g(s.getprop("Alpha")), g(call(area, s)), g(call(edge, s)), sizes == sorted(sizes, reverse=True), end=" ")
    # (regions of one size may come in either order)
    by_region = [(-sizes[i], sorted(turned(r) for r in rows(call("alphaTriangulation", s, float(i + 1)))),
                  sorted(turned(r) for r in rows(call("boundaryFacets", s, float(i + 1)))), g(call(edge, s, float(i + 1)))) for i in range(k)]
    print(said(sorted(by_region)), len(rows(call("alphaTriangulation", s))), len(rows(call("boundaryFacets", s))), end=" ")
    tf, ids = call("inShape", s, m(q), n=2)
    ids = np.asarray(ids).reshape(-1)
    print(int(np.sum(tf)), said([None if i != i else sizes[int(i) - 1] for i in ids.tolist()]), end=" ")
    near, far = call("nearestNeighbor", s, m(q), n=2)
    print(said(np.nan_to_num(near, nan=-1.0).reshape(-1).astype(int).tolist()), said([g(x) for x in np.asarray(far).reshape(-1)]))


for k in range(FIRST, FIRST + COUNT):
    rng = np.random.default_rng(k)
    d = 2 + k // 8 % 2
    P = points(rng, k, d)
    q = P[rng.integers(0, len(P), 24)] * rng.choice([0.0, 0.5, 1.0, 1.5], (24, 1)) + P[rng.integers(0, len(P), 24)] * rng.choice([0.0, 0.5], (24, 1))
    q = np.concatenate([q, P[:3], [[np.nan] * d]])
    s = call("alphaShape", m(P))
    show(f"{k} {P.shape}", s, d, q)
    spectrum = np.asarray(call("alphaSpectrum", s)).reshape(-1).tolist()
    print(" ", len(spectrum), said([float(x).hex() for x in spectrum]), end="")
    if not spectrum:
        print()
        continue
    print("", *[float(call("criticalAlpha", s, Char(t))).hex() for t in ("all-points", "one-region")])
    for t in rng.integers(0, len(spectrum), ALPHAS).tolist():
        s = s.setprop("Alpha", spectrum[t])
        show("  alpha", s, d, q)
        n = int(call("numRegions", s))
        if n > 1:  # (exactly the size of the smallest region: left out)
            cut = float(call("area" if d == 2 else "volume", s, float(n)))
            show("  region", s.setprop("RegionThreshold", cut), d, q)
        show("  hole", s.setprop("HoleThreshold", float(rng.choice([0.5, 1.0, 4.0]))), d, q)

# the ways to give points and queries
x, y = np.array([[0.0, 3.0, 0.0, 9.0]]), np.array([[0.0, 0.0, 4.0, 9.0]])
s = call("alphaShape", x, y, 2.5)
print(g(call("area", s)), g(call("perimeter", s)), np.asarray(call("inShape", s, x, y)).tolist(), call("inShape", s, 1.0, 1.0).__class__.__name__ in ("bool", "bool_", "ndarray"))
P = np.array([[0, 0], [3, 0], [0, 4], [9, 9]])
frozen = np.asfortranarray(P.astype(float))
frozen.flags.writeable = False
for given in (P.T, P.T.astype(np.int8), P.T.astype(np.float32), frozen.T, np.repeat(P, 2, axis=1)[:, ::2].astype(float).T):
    s = call("alphaShape", given, 2.5)
    print(g(call("area", s)), rows(s.getprop("Points")))
s = call("alphaShape", m(P), float("inf"), Char("RegionThreshold"), 100.0)
print(int(call("numRegions", s)), g(call("area", s.setprop("RegionThreshold", 0.0))))

# points on a curve in space, which have many more tetrahedra than usual: the kernel is asked again with more room
u = np.arange(1.0, 71.0)
s = call("alphaShape", m(np.stack([u, u ** 2, u ** 3], axis=1)), float("inf"))
print(len(rows(call("alphaTriangulation", s))), len(rows(call("boundaryFacets", s))), g(call("volume", s)), len(np.asarray(call("alphaSpectrum", s)).reshape(-1)))

# by hand: two squares of side 2, eight apart; then two cubes.  Each square's triangles have the circle through its corners, radius
# sqrt(2), and the gap's triangles that of a 2 by 8 rectangle, sqrt(17); for the cubes the spheres have sqrt(3) and sqrt(18)
square = np.array([[0.0, 0], [2, 0], [2, 2], [0, 2]])
s = call("alphaShape", m(np.concatenate([square, square + [10.0, 0.0]])))
print("%.4f" % s.getprop("Alpha"), ["%.4f" % a for a in np.asarray(call("alphaSpectrum", s)).reshape(-1)])
for alpha in (1.0, 1.5, 4.0, 4.2):
    s = s.setprop("Alpha", alpha)
    print(alpha, g(call("area", s)), g(call("perimeter", s)), int(call("numRegions", s)))
cube = np.array([[a, b, c] for a in (0.0, 2.0) for b in (0.0, 2.0) for c in (0.0, 2.0)])
s = call("alphaShape", m(np.concatenate([cube, cube + [10.0, 0.0, 0.0]])))
print("%.4f" % s.getprop("Alpha"), ["%.4f" % a for a in np.asarray(call("alphaSpectrum", s)).reshape(-1)])
for alpha in (1.7, 1.8, 4.2, 4.3):
    s = s.setprop("Alpha", alpha)
    print(alpha, g(call("volume", s)), g(call("surfaceArea", s)), int(call("numRegions", s)))

# what a call may take is known before it starts: near the least bound that lets it start, it isn't refused later
halfway = 0
try:
    import _algos
    import _skltree
except ImportError:
    _algos = None
if _algos is not None:
    kernel = _algos.call

    def watched(area, name, arrays, numbers):
        global halfway
        # (a small call first: the memory that a large one has left behind is given up, and can't help this one)
        kernel(area, "nearest-points", (np.zeros((1, 2)), np.zeros((1, 2))), (2,))
        sizes, low, high = [a.size for a in arrays], 2 ** 20, 2 ** 30
        while high - low > 2 ** 16:
            middle = (low + high) // 2
            _skltree._test_bound(middle)
            try:
                _algos.room(area, name, sizes, numbers)
                high = middle
            except MemoryError:
                low = middle
        # (two pages more: `room` counts the call's own arrays a little differently)
        _skltree._test_bound(high + 2 ** 17)
        try:
            return kernel(area, name, arrays, numbers)
        except MemoryError:
            halfway += 1
            _skltree._test_bound(None)
            return kernel(area, name, arrays, numbers)
        finally:
            _skltree._test_bound(None)

    _algos.call = watched
    rng = np.random.default_rng(5)
    for k, n in enumerate([12000, 500, 400, 400]):  # (the second: fractions that take more than usual)
        d = 2 + k % 2
        P = [rng.random((n, d)), np.floor(rng.random((n, d)) * 12) + 1e-12 * rng.random((n, d)), np.arange(n * d).reshape(n, d) ** 2 % 101 * 0.1,
             np.stack([np.arange(n) % 60 * (np.arange(n) // 60 == j) for j in range(d)], axis=1) + 0.25 * rng.random((n, 1))][k % 4]
        s = call("alphaShape", m(np.unique(P, axis=0)), Char("HoleThreshold"), 0.01)
        call("alphaSpectrum", s), call("inShape", s, m(P[::2])), call("nearestNeighbor", s, m(P[::2]))
    _algos.call = kernel
print("refused after the start:", halfway)
