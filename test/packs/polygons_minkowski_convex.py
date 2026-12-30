# sagebrush.geometry.minkowski_sum (engine/algo-polygons-minkowski-convex).  Each sum is checked here from its definition, in
# exact numbers: in the plane against the hull of all p + q (a monotone chain in fractions); in space all p + q lie behind
# every facet, every vertex is a p + q and a corner of three facets, and the facets close up.
import itertools, random
from fractions import Fraction as Q

import numpy as np
from sagebrush.geometry import minkowski_sum
from _packs import polygons_minkowski_convex as pack

r = random.Random(3)


def chain(P):
    """the vertices of the hull of points in the plane, counterclockwise from the least"""
    P = sorted(set(map(tuple, P)))
    if len(P) < 3:
        return P
    out = []
    for S in (P, P[::-1]):
        half = []
        for p in S:
            while len(half) > 1 and (half[-1][0] - half[-2][0]) * (p[1] - half[-2][1]) <= (half[-1][1] - half[-2][1]) * (p[0] - half[-2][0]):
                half.pop()
            half.append(p)
        out += half[:-1]
    return out


def check(A, B):
    """the sum of lists of points: numbers of its vertices and facets, or an AssertionError"""
    pairs, facets = pack.minkowski_sum(A, B)
    V = [tuple(x + y for x, y in zip(A[i], B[j])) for i, j in pairs]
    assert len(set(V)) == len(V)
    if facets is None:
        hull = chain([(a + c, b + d) for a, b in A for c, d in B])
        k = V.index(hull[0])
        assert V[k:] + V[:k] == hull
        return len(V), None
    sums = {tuple(x + y for x, y in zip(p, q)) for p in A for q in B}
    if len(facets) < 2:
        return len(V), len(facets)
    sides, seen = {}, [0] * len(V)
    for f in facets:
        (a, b, c), (d, e, g), (h, k, l) = [V[i] for i in f[:3]]
        u, v = (d - a, e - b, g - c), (h - a, k - b, l - c)
        n = u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]
        top = sum(x * y for x, y in zip(n, V[f[0]]))
        heights = [sum(x * y for x, y in zip(n, p)) for p in sums]
        assert any(n) and max(heights) == top and all(sum(x * y for x, y in zip(n, V[i])) == top for i in f)
        for i, j in zip(f, f[1:] + f[:1]):
            assert (i, j) not in sides
            sides[i, j] = 1
            seen[i] += 1
    assert all((j, i) in sides for i, j in sides) and min(seen) >= 3 and len(V) - len(sides) // 2 + len(facets) == 2
    return len(V), len(facets)


def points(n, k, number):
    return [[number() for _ in range(n)] for _ in range(k)]


kinds = {
    "small": lambda: r.randint(-2, 2),
    "int": lambda: r.randint(-999, 999),
    "word": lambda: r.choice([-1, 1]) * r.randint(2**54, 2**64),
    "long": lambda: r.randint(-10**60, 10**60),
    "rational": lambda: Q(r.randint(-9, 9), r.randint(1, 7)),
    "long rational": lambda: Q(r.randint(-10**25, 10**25), r.randint(1, 10**25)),
    "float": lambda: Q(r.gauss(0, 1)),
    "tiny and large": lambda: Q(r.gauss(0, 1) * 2.0 ** r.randint(-300, 300)),
}
for kind, number in kinds.items():
    print(kind, [check(points(n, k, number), points(n, m, number)) for n, k, m in [(2, 9, 8), (2, 3, 1), (2, 40, 30), (3, 7, 7), (3, 1, 6), (3, 20, 15)]])

cube = [list(p) for p in itertools.product([-1, 1], repeat=3)]
octahedron = [[s * (i == k) for i in range(3)] for k in range(3) for s in (1, -1)]
square = [[x, y, x + 2 * y] for x in (0, 3) for y in (0, 3)]
print("cube + octahedron", check(cube, octahedron), "cube + cube", check(cube, cube))
print("flat", check(square, [[0, 0, 0], [1, 1, 3], [2, 0, 2]]), "two flat ones", check(square, [[0, 0, 0], [1, 0, 0], [0, 0, 1]]))
print("segments", check([[0, 0, 0], [1, 2, 3]], [[1, 1, 1], [3, 5, 7]]), "points", check([[1, 2, 3]], [[4, 5, 6]]))
# two arches across each other: every sum of two vertices is one, more than the kernel is first allowed
arch = lambda n, i: [[x if i == 0 else 0, x if i == 1 else 0, x * x] for x in range(-n, n)]
print("arches", check(arch(12, 0), arch(12, 1)))

# as people call it
s = minkowski_sum([[0, 0], [4, 0], [4, 2], [0, 2], [1, 1]], [[0.5, 0], [0, 0.5], [0, 0]])
print(s.vertices.tolist(), s.pairs.tolist(), s.facets)
s = minkowski_sum(np.array(cube), np.array([[0, 0, 0], [0, 0, 5]]))
print(s.vertices.dtype.kind, sorted(s.vertices.tolist()), sorted(map(len, s.facets)))
# (the sums are the exact ones, whatever small type the points have)
s = minkowski_sum(np.array([[0, 0], [100, 0], [0, 100]], np.uint8), np.array([[0, 0], [200, 0], [200, 200], [0, 200]], np.uint8))
print(s.vertices.dtype, s.vertices.tolist())
s = minkowski_sum(np.array([[2 ** 53, 0], [0, 0]]), np.array([[3, 0], [0, 0]]))
print(s.vertices.dtype, s.vertices.tolist())
for a, b in [([[0, 0]], [[0, 0, 0]]), ([[0, 0]], []), ([[0, float("nan")]], [[0, 0]]), ([0, 0], [[0, 0]]), ([[1j, 0]], [[0, 0]]), ([[0, 0, 0, 0]], [[0, 0, 0, 0]])]:
    try:
        minkowski_sum(a, b)
    except (TypeError, ValueError) as e:
        print(type(e).__name__, e)

# what a call says it needs is enough: each of these gets that much and no more, and none is refused after its start
import _skltree
_skltree._test_bound(1000 * 2**20)
refused = 0
for A, B in [([[1, 2, 3]], [[1, 2, 3]]), (arch(9, 0), arch(9, 1)), (arch(20, 0), [[0, 0, 0], [1, 2, 3]]), (points(3, 300, kinds["int"]), points(3, 300, kinds["int"])),
             (points(3, 30, kinds["long"]), points(3, 40, kinds["long"])), (points(3, 40, kinds["long rational"]), points(3, 30, kinds["rational"])),
             (points(2, 900, kinds["word"]), points(2, 900, kinds["long rational"])), (arch(80, 0), arch(80, 1)), (points(3, 4000, kinds["int"]), [[0, 0, 0]]),
             ([[x, x * x, z] for x in range(1000) for z in (0, 1)], arch(20, 1))]:
    try:
        pack.minkowski_sum(A, B)
    except MemoryError:
        refused += 1
_skltree._test_bound(None)
print("refused after the start:", refused)
