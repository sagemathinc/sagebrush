"""python3 tests/fixed.py > tests/fixed.txt: inputs with the right value of every output field, for tests/fixed.rs.

The values come from the definitions in SPEC.md in exact arithmetic (Fractions), for few points: a facet is the plane
of a triple with all points on one side, an edge the line of a pair, a vertex the only point common to its facets;
volume and centroid from cones over the origin of the coordinates; roots from integer square roots of 200 bits more.
It shares no code with src/."""
import random
from decimal import Decimal
from fractions import Fraction as F
from itertools import combinations, permutations
from math import gcd, isqrt, inf, lcm


def sub(a, b): return [x - y for x, y in zip(a, b)]
def dot(a, b): return sum(x * y for x, y in zip(a, b))
def cross(u, v): return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]


def primitive(a):
    m = lcm(*(F(x).denominator for x in a))
    a = [int(x * m) for x in a]
    return [x // gcd(*a) for x in a]


def rounded(q):
    try:
        return q.numerator / q.denominator  # Python rounds this to nearest, ties to even
    except OverflowError:
        return inf


def root(q):
    """The root of q to nearest: from floor(sqrt(q) 2^k), with a last bit 1 if that is not exact."""
    if not q:
        return 0.0
    k = max(0, 200 + q.denominator.bit_length() - q.numerator.bit_length())
    n = q.numerator << 2 * k
    r = isqrt(n // q.denominator)
    return rounded(F(2 * r + (r * r * q.denominator != n), 2 << k))


def ring(pts, up):
    """The strictly convex cycle of points in a plane, counterclockwise from the side of `up`; and the points on each edge."""
    after = {}
    for a, b in permutations(pts, 2):
        s = [dot(up, cross(sub(b, a), sub(p, a))) for p in pts]
        if min(s) < 0:
            continue
        d = sub(b, a)
        on = [p for p, x in zip(pts, s) if x == 0]
        if all(0 <= dot(d, sub(p, a)) <= dot(d, d) for p in on):
            after[a] = b, on
    c, on = [min(after)], []
    while True:
        b, o = after[c[-1]]
        on.append(o)
        if b == c[0]:
            return c, on
        c.append(b)


def reduced(rows):
    out, rows = [], [[F(x) for x in r] for r in rows]
    for c in range(len(rows[0])):
        p = next((r for r in rows if r[c]), None)
        if p is None:
            continue
        rows.remove(p)
        p = [x / p[c] for x in p]
        elim = lambda r: [x - r[c] * y for x, y in zip(r, p)]
        rows, out = [elim(r) for r in rows], [elim(r) for r in out] + [p]
    return out


def solve(points, dim):
    ps = [tuple(F(x) for x in p) + (F(0),) * (3 - dim) for p in points]
    pts = sorted(set(ps))
    o = dict(dim=dim, rank=-1, vertices=[], cycle=[], normal=None, facets=[], edges=[], f_vector=[1], levels=[[[]]], covers=[],
             equations=[[F(0)] * dim + [F(1)]], volume=F(0), measure_squared=F(0), centroid=[], boundary=[])
    faces, verts = [], pts[:1]
    d1 = next((p for p in pts if p != pts[0]), None) if pts else None
    normals = [n for p in pts for n in [cross(sub(d1, pts[0]), sub(p, pts[0]))] if any(n)] if d1 else []
    up = primitive(normals[0]) if normals else None
    if pts:
        o['rank'] = 0 if d1 is None else 1 if not normals else 2 if all(dot(up, sub(p, pts[0])) == 0 for p in pts) else 3
    r = o['rank']
    if r == 0:
        o['equations'] = [[F(i == j) for j in range(dim)] + [pts[0][i]] for i in range(dim)]
        o['measure_squared'], o['centroid'] = F(1), list(pts[0][:dim])
    if r == 1:
        verts = [pts[0], pts[-1]]
        d = sub(verts[1], verts[0])
        rows = [cross(d, [int(i == j) for j in range(3)]) for i in range(3)]
        if dim == 2:
            rows = rows[2:]
        o['equations'] = reduced([n[:dim] + [dot(n, pts[0])] for n in rows])
        o['measure_squared'] = dot(d, d)
        o['centroid'] = [(x + y) / 2 for x, y in zip(*verts)][:dim]
    if r == 2:
        if next(x for x in up if x) < 0:
            up = [-x for x in up]
        cyc, on = ring(pts, up)
        verts = sorted(cyc)
        o['cycle'] = [verts.index(p) for p in cyc]
        faces = [(set(s), sorted(verts.index(p) for p in s if p in cyc)) for s in on]
        if dim == 3:
            o['normal'] = up
            o['equations'] = reduced([up + [dot(up, pts[0])]])
        else:
            o['equations'] = []
            for u, v in zip(cyc, cyc[1:] + cyc[:1]):
                a = primitive([v[1] - u[1], u[0] - v[0]])
                o['facets'].append(([verts.index(u), verts.index(v)], a, dot(a, u), dot(sub(v, u), sub(v, u))))
        n = [F(0)] * 3
        mom = [F(0)] * 3
        for a, b in zip(cyc, cyc[1:] + cyc[:1]):
            n = [x + y for x, y in zip(n, cross(a, b))]
        # the centroid from the triangles at an outside point, weighted by their signed areas
        z = [F(5), F(-7), F(11)] if dim == 3 else [F(5), F(-7), F(0)]
        z = [x - y * dot(up, sub(z, pts[0])) / dot(up, up) for x, y in zip(z, up)]
        tot = F(0)
        for a, b in zip(cyc, cyc[1:] + cyc[:1]):
            w = dot(up, cross(sub(a, z), sub(b, z)))
            tot += w
            mom = [m + w * (x + y + t) / 3 for m, x, y, t in zip(mom, a, b, z)]
        o['centroid'] = [m / tot for m in mom][:dim]
        o['measure_squared'] = dot(n, n) / 4
        if dim == 2:
            o['volume'] = n[2] / 2
    if r == 3:
        o['equations'] = []
        planes = {}
        for a, b, c in combinations(pts, 3):
            n = cross(sub(b, a), sub(c, a))
            if any(n):
                s = [dot(n, sub(p, a)) for p in pts]
                if min(s) >= 0 or max(s) <= 0:
                    n = primitive([-x for x in n] if max(s) > 0 else n)
                    planes[tuple(n)] = [p for p, x in zip(pts, s) if x == 0]
        verts = [p for p in pts if any(p in s for s in planes.values())
                 and set.intersection(*[set(s) for s in planes.values() if p in s]) == {p}]
        fs, tot, mom = [], F(0), [F(0)] * 3
        for n, s in planes.items():
            cyc, _ = ring(s, n)
            k = [F(0)] * 3
            for a, b in zip(cyc, cyc[1:] + cyc[:1]):
                k = [x + y for x, y in zip(k, cross(a, b))]
            for a, b in zip(cyc[1:], cyc[2:]):
                w = dot(cyc[0], cross(a, b))
                tot += w
                mom = [m + w * (x + y + t) / 4 for m, x, y, t in zip(mom, cyc[0], a, b)]
            fs.append(([verts.index(p) for p in cyc], list(n), dot(n, s[0]), dot(k, k) / 4))
            faces.append((set(s), sorted(verts.index(p) for p in cyc)))
        o['facets'] = sorted(fs)
        o['volume'], o['centroid'] = tot / 6, [m / tot for m in mom]
        o['measure_squared'] = o['volume'] ** 2
    nv = len(verts)
    if r >= 0:
        lev = [[[]], [[i] for i in range(nv)]]
        if r == 1:
            lev.append([[0, 1]])
            o['edges'] = [([0, 1], None)]
        if r == 2:
            lev += [sorted(f[1] for f in faces), [list(range(nv))]]
            o['edges'] = [(e, None) for e in lev[2]]
        if r == 3:
            half = {(u, v): i for i, f in enumerate(o['facets']) for u, v in zip(f[0], f[0][1:] + f[0][:1])}
            o['edges'] = [([u, v], [half[u, v], half[v, u]]) for u, v in sorted(half) if u < v]
            lev += [[e[0] for e in o['edges']], [sorted(f[0]) for f in o['facets']], [list(range(nv))]]
        o['levels'], o['f_vector'] = lev, [len(x) for x in lev]
        o['covers'] = [[[i, j] for i, a in enumerate(x) for j, b in enumerate(y) if set(a) <= set(b)] for x, y in zip(lev, lev[1:])]
        o['vertices'] = [ps.index(v) for v in verts]
        for i, p in enumerate(ps):
            if i in o['vertices']:
                continue
            f = [verts.index(p)] if p in verts else None
            at = [set(k) for s, k in faces if p in s]
            if f is None and at:
                f = sorted(set.intersection(*at))
            if f:
                d = next(d for d, x in enumerate(lev) if f in x)
                o['boundary'].append([i, d - 1, lev[d].index(f)])
    return o


def fl(x):
    """As Rust's {:e}."""
    if x == inf:
        return 'inf'
    s, d, e = Decimal(repr(x)).normalize().as_tuple()
    d = ''.join(map(str, d))
    e = e + len(d) - 1 if x else 0
    return '-' * s + d[0] + ('.' + d[1:] if d[1:] else '') + 'e%d' % e


def show(name, kind, dim, points, seed=1):
    o = solve(points, dim)
    li = lambda v: '[' + ','.join(li(x) if isinstance(x, (list, tuple)) else str(x) for x in v) + ']'
    print('case', name)
    print('input', kind, dim, *(repr(x) if kind == 'f64' else str(x) for p in points for x in p))
    for k in ('dim', 'rank', 'vertices', 'cycle', 'normal'):
        print(k, li(o[k]) if isinstance(o[k], list) else 'none' if o[k] is None else o[k])
    for c, a, b, q in o['facets']:
        print('facet', li(c), li(a), b, q, fl(root(q)))
    for v, f in o['edges']:
        print('edge', li(v), li(f) if f else 'none')
    for k in ('f_vector', 'levels', 'covers', 'equations', 'volume'):
        print(k, li(o[k]) if isinstance(o[k], list) else o[k])
    print('volume_f64', fl(rounded(o['volume'])))
    print('measure_squared', o['measure_squared'])
    print('measure_f64', fl(rounded(o['volume']) if o['rank'] == dim else root(o['measure_squared'])))
    print('centroid', li(o['centroid']))
    print('centroid_f64', li([fl(rounded(x)) for x in o['centroid']]))
    print('boundary', li(o['boundary']))


rnd = random.Random(20261226)
# a polygon with points in its edges, inside it, and copies; no two axes alike
A = [[0, 0], [7, 1], [9, 5], [4, 8], [-2, 3], [8, 3], [-1, 4], [3, 3], [7, 1], [8, 3], [3, 3], [4, 2]]
# a house: box 4 x 3 x 2 with a roof; a corner cut off; points in edges and facets, inside, and copies
B = [[0, 0, 0], [4, 0, 0], [4, 3, 0], [0, 3, 0], [0, 0, 2], [4, 0, 2], [4, 3, 1], [0, 3, 2], [2, 0, 4], [2, 3, 4], [3, 3, 2],
     [2, 0, 0], [1, 1, 0], [0, 1, 1], [1, 1, 1], [4, 0, 0], [2, 0, 0], [1, 1, 0], [1, 1, 1], [1, 2, 3], [1, 0, 3], [2, 1, 4], [4, 1, 1]]


def move(pts, s, t):
    return [[x * a + b for x, a, b in zip(p, s, t)] for p in pts]


show('empty plane', 'i64', 2, [])
show('empty space', 'rat', 3, [])
show('point plane', 'rat', 2, [[F(4, 3), F(-1, 7)]] * 2)
show('point space', 'f64', 3, [[0.1, -2.5, 1e300]] * 3)
show('segment plane', 'i64', 2, [[1, 2], [4, 1], [-5, 4], [-2, 3], [4, 1], [1, 2]])
show('segment plane upright', 'i64', 2, [[3, 2], [3, -5], [3, 0]])
show('segment space', 'rat', 3, [[F(1, 2), 1, F(2, 3)], [F(5, 2), 0, F(5, 3)], [F(3, 2), F(1, 2), F(7, 6)]])
show('segment space upright', 'f64', 3, [[1.5, 2.0, 0.1], [1.5, 2.0, 0.2]])
show('segment space second axis', 'i64', 3, [[1, 2, 0], [1, 5, 1], [1, 8, 2]])
show('polygon', 'i64', 2, A)
show('polygon f64', 'f64', 2, move(A, [0.125, 3.0], [-0.5, 1024.0]))
show('polygon f64 far exponents', 'f64', 2, [[float(x) * 2.0**-600, float(y) * 2.0**400] for x, y in A] + [[0.0, 2.0**350]])
show('polygon 45 bits', 'i64', 2, move(A, [2**40 + 1, 3**25], [-5, 2**60]))
show('polygon 63 bits', 'i64', 2, move(A, [2**59 + 1, 3**37], [-2**61, -2**61]))
show('polygon rat grid', 'rat', 2, move(A, [F(1, 6), F(5, 4)], [F(1, 7), F(-2, 3)]))
show('polygon rat', 'rat', 2, move(A, [F(1, 10**20 + 39), F(3**50, 7)], [F(1, 3), F(-1, 10**25 + 13)]))
show('house', 'i64', 3, B)
show('house f64', 'f64', 3, move(B, [0.5, -3.0, 0.375], [0.25, 7.0, -1.0]))
show('house f64 far exponents', 'f64', 3, move(B, [2.0**-300, 2.0**200, 2.0**-100], [0.0, 0.0, 0.0]))
show('house f64 largest', 'f64', 3, move(B, [2.0**1020, 2.0**1020, 2.0**1020], [0.0, 0.0, 0.0]))
show('house f64 smallest', 'f64', 3, move(B, [5e-324, 1.5e-323, 5e-324], [0.0, 0.0, 0.0]))
show('house 25 bits', 'i64', 3, move(B, [2**22 + 1, 3**13, 5**9], [-7, 2**50, 11]))
show('house 45 bits', 'i64', 3, move(B, [2**40 + 1, 3**25, 5**17], [-7, 2**60, 11]))
show('house 63 bits', 'i64', 3, move(B, [2**60 + 1, 3**38, 5**26], [-2**61, -2**61, 0]))
show('house rat grid', 'rat', 3, move(B, [F(1, 6), F(5, 4), F(2, 9)], [F(1, 7), F(-2, 3), 0]))
show('house rat', 'rat', 3, move(B, [F(1, 10**20 + 39), F(3**50, 7), F(1, 2)], [F(1, 3), F(-1, 10**25 + 13), F(1, 9)]))
flats = {'x': lambda x, y: [(3 * x + 2 * y), x, y], 'y': lambda x, y: [x, 5 * x, y], 'z': lambda x, y: [x, y, 4], 'yz': lambda x, y: [x, 3 * y, -2 * y]}
for k, f in flats.items():
    P = [f(x, y) for x, y in A]
    show('flat ' + k, 'i64', 3, P)
    show('flat %s 45 bits' % k, 'i64', 3, move(P, [2**40, 2**40, 2**40], [1, 2, 3]))
    show('flat %s 63 bits' % k, 'f64', 3, move(P, [2.0**90, 2.0**-30, 1.0], [0.0, 0.0, 0.0]))
    show('flat %s rat' % k, 'rat', 3, move(P, [F(1, 10**20 + 39), F(3, 7), F(1, 2)], [F(1, 3), 0, F(1, 9)]))
# more than 200 points, so that some are dropped at the start: few different ones, many copies
P = [[rnd.randint(-9, 9), rnd.randint(-9, 9)] for _ in range(45)]
show('220 in the plane', 'i64', 2, [rnd.choice(P) for _ in range(220)])
P = [[rnd.randint(-5, 5) for _ in range(3)] for _ in range(40)]
show('220 in space', 'i64', 3, [rnd.choice(P) for _ in range(220)])
P = [[rnd.gauss(0, 1) for _ in range(3)] for _ in range(28)]
show('doubles in space', 'f64', 3, P)
# one unit in the last place off a plane or a line
P = [[x := rnd.random(), y := rnd.random(), (x + y) / 3 + rnd.choice([0, 2**-54, -2**-54])] for _ in range(24)]
show('nearly flat', 'f64', 3, P)
P = [[x := rnd.random(), x / 3 + rnd.choice([0, 2**-55])] for _ in range(24)]
show('nearly on a line', 'f64', 2, P)
P = [[x := rnd.randint(-2**58, 2**58), y := rnd.randint(-2**58, 2**58), -x - y + rnd.randint(0, 1)] for _ in range(24)]
show('nearly flat, integers', 'i64', 3, P)
f = lambda: F(rnd.randint(0, 10**9), rnd.randint(10**9, 2 * 10**9))
P = [[x := f(), y := f(), (x + y) / 3 + rnd.choice([0, F(1, 10**17), F(-1, 10**17)])] for _ in range(16)]
show('nearly flat, rationals', 'rat', 3, P)
P = [[x := f(), x / 3 + rnd.choice([0, F(1, 10**17)])] for _ in range(16)]
show('nearly on a line, rationals', 'rat', 2, P)
# two facets of area 2^53 + 1, half way between two doubles
show('ties', 'i64', 3, [[x, y, z] for x in (0, 3) for y in (0, (2**53 + 1) // 3) for z in (0, 1)])
