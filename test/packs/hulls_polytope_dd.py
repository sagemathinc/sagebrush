# scipy.spatial's ConvexHull and HalfspaceIntersection against SciPy 1.18.1, whose output is the first part of
# hulls_polytope_dd.expected (python3 prints just that part); then what is exact here and has a value known by a formula, and
# the memory a call says it needs.
import hashlib, itertools, warnings
import numpy as np
from scipy.spatial import ConvexHull, HalfspaceIntersection, QhullError

g = np.random.default_rng(7)
few = lambda x, k=9: (np.round(x, k) + 0.0).tolist()
mark = lambda x: hashlib.sha256(repr(x).encode()).hexdigest()[:12]


def said(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__


def fits(h):
    """each neighbour is opposite the corner of the same place, and all points are inside"""
    for i, (s, n) in enumerate(zip(h.simplices.tolist(), h.neighbors.tolist())):
        for k, j in enumerate(n):
            if set(s) - {s[k]} != set(s) & set(h.simplices[j].tolist()) or i not in h.neighbors[j]:
                return False
    return bool((h.points @ h.equations[:, :-1].T + h.equations[:, -1]).max() < 1e-9)


def show(tag, h):
    facets = sorted({tuple(e) for e in few(h.equations, 7)})
    # (where facets have more corners than a simplex, how they are cut is not pinned)
    cut = mark(sorted(map(sorted, h.simplices.tolist()))) if len(facets) == h.nsimplex else "-"
    v = h.vertices.tolist()
    if h.points.shape[1] == 2:
        v = v[v.index(min(v)):] + v[:v.index(min(v))]
    print(tag, len(v), mark(v), h.nsimplex if cut != "-" else "-", cut, len(facets), mark(facets), "%.11g %.11g" % (h.volume, h.area), fits(h))


for d, n in ((2, 5), (2, 300), (3, 4), (3, 60), (3, 2000), (4, 40), (5, 25), (6, 15), (8, 12), (13, 15)):
    show(f"normal {d} {n}", ConvexHull(g.normal(size=(n, d))))
for d, n in ((2, 40), (3, 60), (4, 40)):
    X = np.unique(g.integers(0, 4, size=(n, d)), axis=0)
    show(f"grid {d} {n}", ConvexHull(X))
for d in (2, 3, 4):
    show(f"cube {d}", ConvexHull(list(itertools.product([0, 1], repeat=d))))
    show(f"cross {d}", ConvexHull(np.vstack([np.eye(d), -np.eye(d)])))
show("far", ConvexHull(g.normal(size=(30, 3)) + 1e6))

X = g.integers(-9, 9, size=(20, 2))
F = X.astype(float)
locked = F.copy()
locked.flags.writeable = False
kinds = dict(ints=X, lists=X.tolist(), tuples=tuple(map(tuple, X.tolist())), float32=X.astype(np.float32), locked=locked, small=X.astype(np.int8),
             fortran=np.asfortranarray(F), step=np.repeat(F, 2, axis=0)[::2], turned=F[::-1, ::-1][::-1, ::-1], objects=X.astype(object))
for k, x in kinds.items():
    h = ConvexHull(x)
    print(k, h.vertices.dtype, h.simplices.dtype, h.neighbors.dtype, h.equations.dtype, h.points.dtype, sorted(h.vertices.tolist()) == sorted(ConvexHull(F).vertices.tolist()), "%.12g" % h.volume)

T = [[0, 0], [1, 0], [0, 1]]
S = np.array([[0, 0], [2, 0], [2, 2], [0, 2], [1, 1], [1, 0]])
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    for tag, x in dict(empty=[], none=np.zeros((0, 2)), column=[[1.0], [2]], nan=[[0, 0], [1, 0], [np.nan, 1]], inf=[[0, 0], [1, 0], [np.inf, 1]], one=[[0, 0]],
                       two=[[0, 0], [1, 1]], line=[[0, 0], [1, 1], [2, 2], [3, 3]], same=np.zeros((9, 3)),
                       text="ab", ragged=[[1, 2], [1]]).items():
        print(tag, said(lambda: ConvexHull(x)))
print("arguments", said(lambda: ConvexHull(T, qhull_options=3)), said(lambda: ConvexHull(T, foo=1)), said(lambda: ConvexHull(T, qhull_options="QG9")), said(lambda: ConvexHull(T).add_points([[1, 1]])),
      issubclass(QhullError, RuntimeError))

h = ConvexHull(S, qhull_options="Qc")
print("coplanar", h.coplanar[:, 0].tolist(), h.good, h.min_bound.tolist(), h.max_bound.tolist(), h.ndim, h.npoints)
for o in ("QG4", "QG-4", "QG0"):
    h = ConvexHull(np.array([[3, 1], [2, 0], [2, 2], [0, 2], [0, 0.0]]), qhull_options=o)
    print(o, sorted(h.vertices.tolist()), sorted(zip(map(tuple, few(h.equations)), h.good.tolist())))

h = ConvexHull(T, incremental=True)
h.add_points([[1, 1]])
print("added", sorted(h.vertices.tolist()), few(h.volume), h.npoints, said(lambda: h.add_points([[1, 1, 1]])))
h.add_points([[0, 0], [1, 0], [0, 3.0]], restart=True)
print("again", few(h.volume), h.npoints)
h.close()
print("closed", said(lambda: h.add_points([[1, 1]])))
Y = np.array(T, float)
h = ConvexHull(Y)
Y[0] = 9
print("the same array", h.points[0].tolist())


def corners(tag, h):
    print(tag, sorted(zip(few(h.intersections, 8), map(sorted, h.dual_facets))) if len(h.intersections) < 9 else mark(sorted(few(h.intersections, 6))), len(h.intersections),
          mark(few(h.dual_points)), len(h.dual_vertices), mark(sorted(h.dual_vertices.tolist())), "%.11g %.11g" % (h.dual_volume, h.dual_area))


# (these four half-planes and the point are the example in SciPy's documentation of HalfspaceIntersection, BSD-3-Clause)
W = np.array([[-1, 0, 0], [0, -1, 0], [2, 1, -4], [-0.5, 1, -2]])
at = np.array([0.5, 0.5])
corners("half-spaces", HalfspaceIntersection(W, at))
for d, n in ((2, 30), (3, 30), (4, 14), (5, 12)):
    A = g.normal(size=(n, d))
    A = np.vstack([A / np.linalg.norm(A, axis=1)[:, None], np.eye(d), -np.eye(d)])
    corners(f"half-spaces {d} {n}", HalfspaceIntersection(np.hstack([A, -g.uniform(1, 2, size=(len(A), 1))]), np.full(d, 0.1)))
# a corner's plane goes through the dual points of its half-spaces, and the other dual points are on its inner side
A = np.vstack([np.eye(3), -np.eye(3), [[1, 1, 1]]])
h = HalfspaceIntersection(np.hstack([A, -np.array([[1, 2, 3, 1, 1, 1, 4.0]]).T]), np.array([0.1, 0.2, 0.3]))
away = h.dual_points @ h.dual_equations[:, :-1].T + h.dual_equations[:, -1]
print("planes", bool(away.max() < 1e-12), all(np.abs(away[r, i]).max() < 1e-12 for i, r in enumerate(h.dual_facets)), bool((away.min(axis=0) < -0.1).all()))
h = HalfspaceIntersection(W, at, incremental=True)
h.add_halfspaces(np.array([[1, 0, -1.0]]))
print("one more", sorted(zip(few(h.intersections, 8), map(sorted, h.dual_facets))), "%.11g %.11g" % (h.dual_volume, h.dual_area), h.halfspaces.shape)
for tag, f in dict(outside=lambda: HalfspaceIntersection(W, np.array([-5, 0.5])), on=lambda: HalfspaceIntersection(W, np.array([0, 0.5])), short=lambda: HalfspaceIntersection(W, at[:1]),
                   nothing=lambda: HalfspaceIntersection(np.zeros((0, 3)), at), few=lambda: HalfspaceIntersection(W[:2], at),
                   parallel=lambda: HalfspaceIntersection(np.array([[1, 0, -1.0], [2, 0, -2], [1, 0, -3]]), at), closed=lambda: HalfspaceIntersection(W, at).add_halfspaces(W[:1])).items():
    print(tag, said(f))

try:
    import _algos
except ImportError:
    raise SystemExit

print("--- without a tolerance")
# (counterclockwise in the plane, as SciPy's manual says)
print(HalfspaceIntersection(np.array([[-1, 0, -1.0], [1, 0, -1], [0, -1, -1], [0, 1, -1]]), np.zeros(2)).dual_vertices.tolist())
# a point outside by one rounding is a vertex, one inside by it is not, and one on the edge is on it
for y in (np.nextafter(2.0, 3), np.nextafter(2.0, 0), 2.0):
    h = ConvexHull([[0, 0], [2, 0], [2, 2], [0, 2], [1, y]], qhull_options="Qc")
    print(h.vertices.tolist(), h.coplanar[:, 0].tolist())
# (tiny and huge, but with an area that is a double)
# (on a line but for rounding: a very thin hull in the plane, where SciPy refuses; refused in more than 3 dimensions)
print(0 < ConvexHull([[0.1 * k, 0.3 * k] for k in range(9)]).volume < 1e-15, said(lambda: ConvexHull([[0.1 * k, 0.3 * k, 0.7 * k * k, k * k * k] for k in range(9)])))
print(ConvexHull(np.array(T) * 1e-150).volume, ConvexHull(np.array(T) * 1e150).volume)
# no caps: a simplex in 14 and in 16 dimensions, 1/d!
from math import factorial
print([abs(ConvexHull(np.vstack([np.zeros(d), np.eye(d)])).volume * factorial(d) - 1) < 1e-15 for d in (12, 13, 14, 16)])
print(said(lambda: ConvexHull(T, qhull_options="Qu")))

print("--- memory")
# ten shapes, each with budgets from too little to enough, in a new instance: a call that is let in must end in order
import _skltree
from _packs import hulls_polytope_dd as K
t = np.arange(-20.0, 20.0)
shapes = [np.stack([t, t * t], axis=1), np.stack([t, t ** 2, t ** 3, t ** 4], axis=1)[5:35], g.normal(size=(3000, 2)), g.normal(size=(200, 3)), g.normal(size=(20, 3)) * [1e-200, 1, 1e200],
          np.array(list(itertools.product([0.0, 1], repeat=6))), g.normal(size=(40, 6)), g.normal(size=(16, 8)), g.normal(size=(15, 10)), np.vstack([np.eye(7), -np.eye(7)[:4], np.zeros((1, 7))])]
halfway, ended, short = 0, 0, 0
_skltree._test_bound(200_000_000)
try:
    for X in shapes:
        # the half-spaces p.x <= 1 for its points p, around their mean
        X = np.column_stack([X - X.mean(axis=0), np.full(len(X), -1.0)])
        numbers = (X.shape[1] - 1.0, float(K._wide(X)))
        for budget in 3e5 * 1.5 ** np.arange(14):
            # (a call that the kernel refuses gives up its instance, so that the next one has its own)
            said(lambda: _algos.call("hulls", "polytope-dd-corners", (np.zeros(4),), (1e5, 2.0, 8.0)))
            _algos.room("hulls", "polytope-dd-corners", [X.size], (float(budget), *numbers))
            try:
                got = _algos.call("hulls", "polytope-dd-corners", (X,), (float(budget), *numbers))
            except MemoryError:
                halfway += 1
                continue
            if got[0][0] == 1:
                short += 1
            else:
                ended += 1
                break
finally:
    _skltree._test_bound(None)
print("refused after the start:", halfway)
print("too little and enough both seen:", short >= 10 and ended == 10)
