# The exact signs of orient2d, orient3d, incircle and insphere, and MATLAB's inpolygon by them (engine/algo-triangles-predicates).
# triangles_predicates.expected is what CPython's fractions say: python3 triangles_predicates.py --reference
import random, sys
from fractions import Fraction
import numpy as np

REFERENCE = "--reference" in sys.argv
NAMES, DIM, POINTS = ("orient2d", "orient3d", "incircle", "insphere"), (2, 3, 2, 3), (3, 4, 4, 5)
r = random.Random(1)


def determinant(m):
    if len(m) == 1:
        return m[0][0]
    return sum((-1) ** j * m[0][j] * determinant([row[:j] + row[j + 1:] for row in m[1:]]) for j in range(len(m)) if m[0][j])


def exact(which, points):
    *points, o = [[Fraction(v) for v in p] for p in points]
    m = [[a - b for a, b in zip(p, o)] for p in points]
    d = determinant([row + [sum(x * x for x in row)] for row in m] if which > 1 else m)
    return (d > 0) - (d < 0)


def around(x, y, loops):
    """0 outside, 1 inside, 2 on an edge"""
    x, y, wind = Fraction(x), Fraction(y), 0
    for loop in loops:
        for a, b in zip(loop, loop[1:] + loop[:1]):
            (ax, ay), (bx, by) = [[Fraction(v) for v in p] for p in (a, b)]
            turn = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
            if turn == 0 and min(ax, bx) <= x <= max(ax, bx) and min(ay, by) <= y <= max(ay, by):
                return 2
            wind += (ay <= y < by and turn > 0) - (by <= y < ay and turn < 0)
    return int(wind != 0)


FAMILIES = {
    "random": lambda: r.uniform(-1, 1),
    "lattice": lambda: float(r.randint(-3, 3)),
    "neighbours of 0.5": lambda: 0.5 + r.randint(-3, 3) * 2.0 ** -53,
    "far apart": lambda: r.choice([r.random(), r.random() * 2.0 ** -30, r.random() * 2.0 ** 30, r.random() * 1e-20, 0.0]),
    "every exponent": lambda: r.choice([-1, 1]) * r.random() * 2.0 ** r.randint(-1070, 1023),
    "ends of the range": lambda: r.choice([5e-324, -5e-324, 1.7976931348623157e308, -1.7976931348623157e308, 0.0, 1.0]),
    "64-bit integers": lambda: r.choice([r.randint(-2 ** 63, 2 ** 63 - 1), 2 ** 63 - 1, -2 ** 63, 2 ** 62 + r.randint(-2, 2)]),
}
if not REFERENCE:
    from _packs import triangles_predicates as pack
    import _algos, _matlab, _skltree
text = lambda signs: "".join("-0+"[int(s) + 1] for s in signs)

for which, name in enumerate(NAMES):
    for family, draw in FAMILIES.items():
        rows = [[[draw() for _ in range(DIM[which])] for _ in range(POINTS[which])] for _ in range(24)]
        rows[0][1] = rows[0][0]  # (a repeated point)
        if REFERENCE:
            signs = [exact(which, row) for row in rows]
        else:
            kind = object if family == "64-bit integers" else np.float64
            signs = getattr(pack, name)(*[np.array([row[k] for row in rows], kind) for k in range(POINTS[which])])
            assert signs.dtype == np.int8 and signs.shape == (24,)
        print(name, family, text(signs))

# one point against many; no points; one row
grid = [[[x / 4, y / 4] for y in range(5)] for x in range(5)]
if REFERENCE:
    print([text(exact(2, ([0, 0], [1, 0], [1, 1], p)) for p in row) for row in grid], (0, 2), 1)
else:
    got = pack.incircle([0, 0], [1, 0], [1, 1], np.array(grid, np.float32))
    print([text(row) for row in got], pack.orient2d(np.zeros((0, 1, 2)), np.zeros((2, 2)), [1, 1]).shape, pack.orient2d([0, 0], [1, 0], [0, 1]))


def refusal(points, words):
    if REFERENCE:
        return print("refused:", words)
    try:
        print("not refused:", pack.orient2d(*points))
    except (ValueError, TypeError) as e:
        print("refused:", str(e))


refusal(([0, 0], [1, 0], [np.nan, 1]), "orient2d: a coordinate is NaN or infinite")
refusal(([0, 0], [1, 0], [1, -np.inf]), "orient2d: a coordinate is NaN or infinite")
refusal(([0, 0, 0], [1, 0, 0], [1, 1, 1]), "orient2d: a point has 2 coordinates, in the last axis")
refusal(([2 ** 70 + 1, 0], [1, 0], [1, 1]), "orient2d: an integer coordinate needs more than 64 bits")
refusal(([2 ** 60 + 1, 0], [0.5, 0], [1, 1]), "orient2d: an integer that is no float64 and a fraction: one of them would be rounded")

# inpolygon: the loop for a few points, the kernel for many, the loop again where there is no kernel
polygons = []
for family in ["lattice"] * 4 + ["neighbours of 0.5", "far apart", "every exponent", "random"]:
    draw = FAMILIES[family]
    loops = [[(draw(), draw()) for _ in range(r.randint(1, 7))] for _ in range(r.randint(1, 3))]
    polygons.append((loops, [(draw(), draw()) for _ in range(20)] + [r.choice(r.choice(loops)) for _ in range(4)]))
answers = [[around(x, y, loops) for x, y in points] for loops, points in polygons] if REFERENCE else None


def inpolygon(loops, points, times):
    xv, yv = np.array([v for loop in loops for v in loop + [(np.nan, np.nan)]]).T.copy()
    x, y = np.tile(np.array(points), (times, 1)).T.copy()
    both = _matlab._B["inpolygon"].call(2, [x, y, xv, yv])
    inside, on = [np.asarray(v).reshape(times, -1) for v in both]
    assert (inside == inside[0]).all() and (on == on[0]).all() and inside.dtype == bool
    return (inside.astype(int) + on)[0].tolist()


for way, times in (("a few points", 1), ("many points", 1000), ("no kernel", 60)):
    if way == "no kernel" and not REFERENCE:
        sys.modules["_packs.triangles_predicates"] = None
    for i, (loops, points) in enumerate(polygons):
        print("inpolygon,", way, *(answers[i] if REFERENCE else inpolygon(loops, points, times)))
    if not REFERENCE and way == "many points":
        # (asked: the kernel's file was loaded, and its loop at this size takes the time of a few calls)
        assert "_packs.triangles_predicates" in sys.modules

# what a call needs: one that is let in is never refused halfway.  (After a large call a small one starts in new memory, so
# that the next large one has what it was let in with and some 0.6 MB, less than its result: `need` without it is seen here.)
late = 0
if not REFERENCE:
    _skltree._test_bound(400 * 2 ** 20)
    for rows in (1, 1_500_000, 70_000, 900_000, 5, 1_200_000):
        for polygon, small in ((False, True), (False, False), (True, True), (True, False)):
            n = 3 if small else rows
            arrays = [np.ones(n), np.ones(n), np.zeros(40)] if polygon else [np.ones(2 * n), np.ones(2), np.zeros(2)]
            try:
                _algos.call("triangles", "predicates-inpolygon" if polygon else "predicates", arrays, () if polygon else (0, 0, n))
            except MemoryError:
                late += 1
    _skltree._test_bound(None)
print("refused after the start:", late)
