# lib/_packs/tours_tsp_local.py (engine/algo-tours-tsp-local): tours and paths through all cities.  The expected
# output is that of a second program in CPython with NumPy 2.5.1 and mpmath, which has the constructions by their literal
# rules, the shortest tours of eight cities from a list of all, and lengths with 60 digits.  Only the texts after "refused"
# are this module's own.
import numpy as np
from _packs import tours_tsp_local as tsp

state = 2026
def below(n):
    global state
    state = (state * 6364136223846793005 + 1442695040888963407) % 2**64
    return (state >> 33) % n

def costs(n, top, symmetric=True):
    a = [[0 if i == j else 1 + below(top) for j in range(n)] for i in range(n)]
    if symmetric:
        for i in range(n):
            for j in range(i):
                a[i][j] = a[j][i]
    return a

def show(tag, t):
    # (a length of reals has a relative error of a few units in the 16th digit)
    lengths = [f"{x:.14g} {type(x).__name__}" for x in (t.length, t.start_length)] if type(t.length) is float else [t.length, t.start_length]
    print(tag, t.order.tolist(), t.order.dtype, *lengths, t.optimal_for)

plane = np.array([[below(100) for _ in range(2)] for _ in range(12)])
space = np.array([[below(1000) / 8 for _ in range(3)] for _ in range(12)])
sym, asym = np.array(costs(12, 30)), np.array(costs(12, 30, False))

# every construction, closed, as a path, and with fixed ends; and the shapes of an answer
for name, f, a, options in (("plane", tsp.points, plane, {}), ("rounded", tsp.points, plane, {"rounded": True}),
                            ("space", tsp.points, space, {}), ("rounded space", tsp.points, space, {"rounded": True}),
                            ("symmetric", tsp.matrix, sym, {}), ("asymmetric", tsp.matrix, asym, {}),
                            ("reals", tsp.matrix, asym / 7, {})):
    for ends in ({}, {"path": True}, {"path": True, "first": 3}, {"path": True, "last": 0}, {"path": True, "first": 5, "last": 2}):
        for start in ("greedy", "nearest", "insertion", "savings"):
            if start == "savings" and (name == "asymmetric" or name == "reals"):
                continue
            show(f"{name} {start} {ends}", f(a, start=start, improve=None, **ends, **options))
    show(f"{name} nearest from 7", f(a, start="nearest", begin=7, improve=None, **options))
    show(f"{name} insertion from 7", f(a, start="insertion", begin=7, improve=None, **options))
show("hub 4", tsp.points(plane, start="savings", begin=4, improve=None))
order = [5, 1, 0, 2, 3, 4, 6, 7, 8, 9, 11, 10]
show("given", tsp.points(plane, start=order, improve=None))
show("given path", tsp.points(plane, start=order, improve=None, path=True))
show("given, directed", tsp.matrix(asym, start=tuple(order), improve=None))

# eight cities: with kicks the search ends in the shortest of all tours, which every move of the class is checked against
for k in range(12):
    a = costs(8, 40, k % 3 != 2)
    t = tsp.matrix(a, kicks=60, seed=k)
    print("shortest", k, t.optimal_for, t.length)

# the other forms of the same input, which stays as it was
want = tsp.points(plane / 4, kicks=5)
big = np.zeros((24, 6), np.float32)
big[::2, ::3] = plane / 4
fixed = plane / 4
fixed.flags.writeable = False
for x in ((plane / 4).tolist(), (plane / 4).astype(np.float32), np.asfortranarray(plane / 4), big[::2, ::3], fixed):
    t = tsp.points(x, kicks=5)
    print("same", t.order.tolist() == want.order.tolist(), t.length == want.length, np.array_equal(np.asarray(x), plane / 4))
show("bool", tsp.matrix(sym > 9, start=order, improve=None))
for x in ([], np.zeros((0, 3)), [[1, 2]], [[0, 0], [3, 4]], [[0, 0], [3, 4], [3, 0]]):
    show(f"{len(x)} points", tsp.points(x))
    show(f"{len(x)} points, a path", tsp.points(x, path=True, rounded=True))
show("0 cities", tsp.matrix([]))
show("2 cities, two costs", tsp.matrix([[0, 5], [7, 0]]))

# integers are added as such, also beyond 2^53
large = [[0 if i == j else 2**53 - 1 - (i + j) % 7 for j in range(30)] for i in range(30)]
show("2^53", tsp.matrix(large, start=list(range(30)), improve=None))
# no limit on the size: more than 100000 points, and chains of any length for integers
many = np.arange(120000)
t = tsp.points(np.stack([3.0 * many, many % 2 * 4.0], 1), start=many, improve=None, path=True)
print("120000 points", t.length, t.order.tolist() == many.tolist())
grid = np.stack([many[:2100] % 50, many[:2100] // 50], 1)
print("long chains", tsp.points(grid, rounded=True, start=many[:2100], max_depth=10**9).optimal_for)
# kicks: the same seed gives the same tour, and more kicks no longer one
p = [[below(1000), below(1000)] for _ in range(300)]
a, b, c = tsp.points(p), tsp.points(p, kicks=300, seed=2**64 - 1), tsp.points(p, kicks=300, seed=2**64 - 1)
print("kicks", b.length < a.length <= a.start_length, b.order.tolist() == c.order.tolist(), b.kicks,
      tsp.points(p, kicks=10, seed=1).length != tsp.points(p, kicks=10, seed=2**32 + 1).length, sorted(b.order.tolist()) == list(range(300)))
print("lists only", tsp.points(p, certify=False).optimal_for, tsp.points(p, improve="2-opt").optimal_for)

for f, a, options in ((tsp.points, [[0, float("nan")], [1, 1]], {}), (tsp.points, [[1, 2, 3, 4]], {}), (tsp.points, [1, 2], {}),
                      (tsp.points, [[1e300, 0], [0, 1e305]], {}), (tsp.points, [["a", "b"]], {}), (tsp.points, [[0, None]], {}),
                      (tsp.matrix, [[0, -1], [1, 0]], {}), (tsp.matrix, [[0, 1, 2], [1, 0, 2]], {}),
                      (tsp.matrix, asym, {"start": "savings"}), (tsp.matrix, asym, {"improve": "2-opt"}),
                      (tsp.points, plane, {"first": 1}), (tsp.points, plane, {"path": True, "first": 1, "last": 1}),
                      (tsp.points, plane, {"path": True, "last": 12}), (tsp.points, plane, {"start": order[:-1]}),
                      (tsp.points, plane, {"start": order, "path": True, "first": 1}), (tsp.points, plane, {"start": "best"}),
                      (tsp.points, plane, {"improve": "3-opt"}), (tsp.points, plane, {"neighbors": 0}),
                      (tsp.points, plane, {"max_depth": 2001}), (tsp.points, plane, {"kicks": 2.5}), (tsp.points, plane, {"seed": -1})):
    try:
        print("not refused", f(a, **options))
    except (TypeError, ValueError) as e:
        print("refused:", type(e).__name__, e)

# whole numbers of different types are whole numbers, and one that is no double isn't rounded
for a in ([[0, np.uint64(2**53 - 1)], [2, 0]], [[0, np.uint64(3)], [2, 0]], [[0, 3.0], [2, 0]], [[0, 2**63 + 1], [2, 0]], [[0, 2**53 + 1], [0.5, 0]]):
    try:
        print("types", tsp.matrix(a).length)
    except ValueError as e:
        print("types", e)
