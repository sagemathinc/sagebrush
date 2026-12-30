# scipy.interpolate on a given triangulation: LinearNDInterpolator and CloughTocher2DInterpolator
# (engine/algo-contour-tri-interp), against SciPy 1.18.1, whose output is contour_tri_interp.expected.
import warnings
from types import SimpleNamespace
import numpy as np
from scipy.interpolate import CloughTocher2DInterpolator, LinearNDInterpolator
from scipy.spatial import Delaunay

try:
    import _algos, _skltree
except ImportError:
    _algos = None  # (SciPy, for the expected output; what it can't show has its right value written here)

P = np.array([[0.086, 0.237], [0.801, 0.582], [0.094, 0.433], [0.479, 0.16], [0.735, 0.114], [0.391, 0.517], [0.431, 0.587], [0.738, 0.956], [0.284, 0.649], [0.696, 0.293], [0.001, 0.973], [0.298, 0.314], [0.892, 0.585], [0.471, 0.773]])
S = np.array([[0, 2, 10], [9, 4, 12], [7, 1, 12], [1, 9, 12], [9, 1, 6], [2, 8, 10], [5, 9, 6], [8, 5, 6], [5, 8, 2], [1, 13, 6], [13, 1, 7], [13, 8, 6], [13, 7, 10], [8, 13, 10], [5, 3, 9], [9, 3, 4], [3, 11, 0], [11, 3, 5], [11, 2, 0], [11, 5, 2]])
P3 = np.array([[0.943, 0.511, 0.976], [0.081, 0.607, 0.376], [0.802, 0.175, 0.872], [0.544, 0.902, 0.477], [0.43, 0.789, 0.984], [0.37, 0.969, 0.929], [0.178, 0.609, 0.705], [0.943, 0.666, 0.133], [0.498, 0.494, 0.5]])
S3 = np.array([[8, 2, 7, 1], [8, 2, 7, 0], [3, 7, 5, 0], [3, 8, 7, 0], [3, 8, 7, 1], [4, 8, 2, 0], [4, 3, 5, 0], [4, 3, 8, 0], [6, 8, 2, 1], [6, 4, 8, 2], [6, 3, 8, 1], [6, 4, 3, 8], [6, 3, 5, 1], [6, 4, 3, 5]])


def mesh(points, simplices):
    """SciPy's Delaunay, which must have these simplices; here an object that has them"""
    if _algos is not None:
        return SimpleNamespace(points=points, simplices=simplices)
    T = Delaunay(points)
    assert sorted(map(sorted, T.simplices.tolist())) == sorted(map(sorted, np.asarray(simplices).tolist()))
    return T


def show(tag, r, digits=9):
    r = np.asarray(r)
    print(tag, r.dtype, r.shape, (np.round(r, digits) + 0.0).tolist())


def error(tag, f):
    try:
        print(tag, f())
    except Exception as e:
        print(tag, type(e).__name__, e)


T, T3 = mesh(P, S), mesh(P3, S3)
rng = np.random.default_rng(1)
v = np.round(rng.normal(size=14), 3)
Q = np.concatenate([rng.random((9, 2)), P[:3], [[5, 5], [np.nan, 0.5], [0.5, np.inf]]])
# (the gradients to the last digits, as Sagebrush always has them)
cubic = lambda T, v, *a: CloughTocher2DInterpolator(T, v, *a, tol=1e-15, maxiter=20000)
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    for name, make in (("linear", LinearNDInterpolator), ("cubic", cubic)):
        show(name, make(T, v)(Q))
        show(name + " fill", make(T, v, -7)(Q))
        show(name + " int", make(T, np.arange(14))(Q[:3].tolist()))
        show(name + " bool", make(T, v > 0)(0.5, 0.5))
        show(name + " float32", make(T, v.astype("f4"))(Q[:3].astype("f4")), 6)
        show(name + " complex", make(T, v + 1j * v[::-1], 1 + 2j)(Q[7:14]))
        show(name + " columns", make(T, np.stack([v, v * v, -v, v + 1], 1).reshape(14, 2, 2))(Q[:2]))
        show(name + " no columns", make(T, np.zeros((14, 0)))(Q[:2]))
        show(name + " broadcast", make(T, v)([[0.4], [0.6]], [0.3, 0.5, 0.7]))
        show(name + " empty", make(T, v)(np.zeros((0, 2))))
        far = np.asfortranarray(np.repeat(Q[:4], 2, axis=0))[::2]
        far.flags.writeable = False
        show(name + " read-only", make(T, np.repeat(v, 2)[::2])(far))
    show("gradients", cubic(T, v).grad)
    show("complex gradients", cubic(T, v[:, None] * (1 + 2j)).grad[:2])
show("linear 3-D", LinearNDInterpolator(T3, np.arange(9.0) ** 2, -1)(np.concatenate([P3.mean(0) + (P3 - P3.mean(0)) * 0.4, P3[:2], [[9, 9, 9]]])))

# points on the hull, whose rounded coordinates are a little inside or outside: none is lost
hull, t = mesh(np.array([[0.0, 0.0], [0.3, 0.1], [0.1, 0.7]]), [[0, 1, 2]]), np.arange(1, 40) / 40
for a, b in ((0, 1), (1, 2), (2, 0)):
    q = hull.points[a] * (1 - t)[:, None] + hull.points[b] * t[:, None]
    f = np.array([1.0, 2.0, 4.0])
    for make in (LinearNDInterpolator, cubic):
        got = make(hull, f)(q)
        print("hull", int(np.isnan(got).sum()) if _algos else 0, bool(np.nanmax(abs(got - f[a] * (1 - t) - f[b] * t)) < 1e-12))

# a NaN among the values: only the triangles that touch it (SciPy's cubic is NaN everywhere)
w = v.copy()
w[S[0][0]] = np.nan
inside = P[S].mean(1)
bad = np.isnan(cubic(T, w)(inside)).tolist() if _algos else [bool(S[0][0] in s) for s in S]
print("NaN", bad, np.isnan(LinearNDInterpolator(T, w)(inside)).tolist())

# triangles of one's own: clockwise ones, a sliver turned over by rounding, an overlap, a wrong index
if _algos:
    own = lambda p, s: LinearNDInterpolator(SimpleNamespace(points=np.array(p, float), simplices=np.array(s)), np.arange(len(p)) ** 2)
    print("clockwise", own([[0, 0], [1, 0], [0, 1], [1, 1]], [[0, 2, 1], [3, 1, 2]])([0.25, 0.75], [0.25, 0.75]).tolist())
    print("sliver", float(own([[0, 0], [1, 0], [0.5, 1], [0.5, 1e-17]], [[0, 1, 2], [0, 3, 1]])(0.5, 0.5)))
    for turn in [0, 1, 3], [0, 3, 1]:
        error("overlap", lambda: own([[0, 0], [1, 0], [0.5, 1], [0.5, 0.5]], [[0, 1, 2], turn])(0.5, 0.2))
    error("index", lambda: own([[0, 0], [1, 0], [0.5, 1]], [[0, 1, 3]]))
else:
    print("clockwise [1.25, 5.75]\nsliver 2.25")
    print("overlap ValueError the simplices overlap: two of them lie on the same side of a common edge or face\n" * 2, end="")
    print("index ValueError `simplices` has an index that is not a point's")

for make in (LinearNDInterpolator, CloughTocher2DInterpolator):
    error("values", lambda: make(T, v[:4]))
    error("rescale", lambda: make(T, v, rescale=True))
    error("fill", lambda: make(T, v, fill_value=1j))
    error("nan point", lambda: make(np.array([[0, 0], [1, 0], [np.nan, 1]]), [1, 2, 3]))
    error("1-D", lambda: make([1, 2, 3], [1, 2, 3]))
    error("none", lambda: make(np.zeros((0, 2)), []))
    error("three", lambda: make(T, v)(1, 2, 3))
    error("tolerance", lambda: make(T, v)(0.5, 0.5, simplex_tolerance=0))
    error("text", lambda: make(T, v)([["a", "b"]]))
error("cubic 3-D", lambda: CloughTocher2DInterpolator(T3, np.arange(9.0)))

# Sagebrush's own triangulation, given whole, and the points alone: one surface
D = Delaunay(P)
at = rng.random((200, 2))
same = [bool(np.allclose(make(D, v)(at), make(P, v)(at), rtol=1e-6, atol=1e-6, equal_nan=True)) for make in (LinearNDInterpolator, CloughTocher2DInterpolator)]
print("Delaunay", same)


def halfway():
    """how many calls a kernel had to give up after they were admitted, each with the least bound that admits it"""
    lost, small = 0, (P, S.astype(np.uint32), np.ones((14, 1)))
    for k, g, holes in ((1, 110, 0), (3, 110, 1), (1, 60, 2)):
        x, y = np.meshgrid(np.arange(g + 1.0), np.arange(g + 1.0))
        p, i = np.stack([x.ravel() + holes * 0.3 * y.ravel(), y.ravel()], 1), (np.arange(g)[:, None] * (g + 1) + np.arange(g)).ravel()
        s = np.concatenate([np.stack([i, i + 1, i + g + 2], 1), np.stack([i, i + g + 2, i + g + 1], 1)])
        if holes:  # (not convex: the tree)
            s = s[np.arange(len(s)) % 5 > 0]
        if holes == 2:  # (no two triangles have a point in common: the most edges)
            p, s = (p[s] + 9.0 * np.arange(len(s))[:, None, None]).reshape(-1, 2), np.arange(3 * len(s)).reshape(-1, 3)
        s, f, q = s.astype(np.uint32), np.ones((len(p), k)), p[::4] + 1e6
        f[0, -1] = np.nan
        calls = [("tri_interp", (p, s, f, None, q), (k, 1e-13)), ("tri_interp", (p, s, f, np.zeros((len(p), k, 2)), q), (k, 1e-13)),
                 ("tri_gradients", (p, s, f), (k,))]
        if holes == 2:
            p3 = np.random.default_rng(g).random((len(s) * 4, 3)) + np.repeat(np.arange(len(s)) * 2.0, 4)[:, None]
            calls.append(("tet_interp", (p3, np.arange(len(p3), dtype=np.uint32).reshape(-1, 4), np.ones((len(p3), k)), p3[::4] + 1e6), (k, 1e-13)))
        for name, arrays, numbers in calls:
            # (a small call gives up the large instance that the last one left, whose free memory would hide a mistake)
            _skltree._test_bound(None)
            _algos.call("contour", "tri_gradients", small, (1,))
            lo, hi = 1 << 20, 1 << 28
            while hi - lo > 1 << 14:
                bound = (lo + hi) // 2
                _skltree._test_bound(bound)
                try:
                    _algos.room("contour", name, [0 if a is None else a.size for a in arrays], numbers)
                    hi = bound
                except MemoryError:
                    lo = bound
            # (`room` counts 8 bytes for each number, outside and inside the module, and a corner has 4; pages are rounded up)
            _skltree._test_bound(hi - 8 * arrays[1].size + 3 * 65536)
            try:
                _algos.call("contour", name, arrays, numbers)
            except MemoryError:
                lost += 1
    _skltree._test_bound(None)
    return lost


print("refused after the start", halfway() if _algos else 0)
