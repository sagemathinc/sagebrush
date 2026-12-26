# lib/_packs/knapsack_knapsack.py (engine/algo-knapsack-knapsack).  Under CPython this program is its own reference: a full table over
# all capacities in Python's ints, and SciPy 1.18.1's milp; their output is knapsack_knapsack.expected.
import random
from fractions import Fraction
import numpy as np

try:
    from _packs.knapsack_knapsack import solve
except ImportError:
    solve = None


def table(p, w, C, b):
    """[value, least weight, lexicographically largest x]"""
    best = [(0, 0, ())] * (C + 1)
    for pj, wj, bj in reversed(list(zip(p, w, b))):
        def most(c):
            if pj <= 0 or wj > C:
                return range(1)
            return (bj,) if wj == 0 else range(min(c // wj, C if bj is None else bj) + 1)
        best = [max((best[c - k * wj][0] + k * pj, best[c - k * wj][1] - k * wj, (k,) + best[c - k * wj][2]) for k in most(c)) for c in range(C + 1)]
    return [best[C][0], -best[C][1], list(best[C][2])]


def canonical(p, w, C, b, scale=1):
    """the canonical solution; `scale`: the weights' and the capacity's common factor"""
    if solve is None:
        got = table([int(v) for v in p], [int(v) for v in w], C, b if isinstance(b, list) else [b] * len(p))
        return [got[0], got[1] * scale, got[2]]
    k = solve(p, [int(v) * scale for v in w] if scale > 1 else w, C * scale + scale - 1, b, canonical=True)
    assert k.canonical and k.status == "optimal" and k.upper_bound == k.value and type(k.value) is int
    return [k.value, k.weight, k.x.tolist()]


r = random.Random(1)
for i in range(60):
    n, C, R = r.choice([0, 1, 2, 5, 9]), r.choice([0, 1, 10, 50]), r.choice([3, 20])
    p, w = [r.randrange(-1, R) for _ in range(n)], [r.randrange(1, R) for _ in range(n)]
    b = r.choice([1, 3, None, [r.choice([None, 0, 1, 5]) for _ in range(n)]])
    if i % 4 == 1:
        p, w = np.array(p, np.int8), np.array(w[::-1], np.uint16)[::-1]
    if i % 4 == 2:  # past 2^53 and past 64 bits in the value
        print(i, canonical([v * 2**58 for v in p], w, C, b, 2**57))
    else:
        print(i, canonical(p, w, C, b))
print("zero weight", canonical([3, 0, 2], [0, 0, 4], 9, [7, 5, None]))

# larger ones: the values, which HiGHS proves
g = np.random.RandomState(2)
for n, R, add, b in [(100, 1000, 0, 1), (300, 1000, 100, 1), (300, 10000, 1000, 3), (100, 1000, 100, None)]:
    w = g.randint(1, R, n)
    p, C = w + add if add else g.randint(1, R, n), int(w.sum()) // 3
    if solve is None:
        from scipy.optimize import milp, LinearConstraint, Bounds
        s = milp(-p, constraints=LinearConstraint([w], -np.inf, C), integrality=np.ones(n), bounds=Bounds(0, np.inf if b is None else b), options={"mip_rel_gap": 0})
        assert s.status == 0
        x = np.rint(s.x).astype(int)
    else:
        k = solve(p, w, C, b)
        x = k.x
        assert k.status == "optimal" and k.value == (x * p).sum() and k.weight == (x * w).sum() <= C
        for eps in (0.5, 0.01, Fraction(1, 10**25)):
            e = solve(p, w, C, b, eps=eps)
            assert (1 - Fraction(eps)) * k.value <= e.value <= k.value <= e.upper_bound and (e.x * p).sum() == e.value, eps
    print(n, R, add, b, int((x * p).sum()))

# what only the program itself promises
if solve is not None:
    import _algos, _skltree

    def raises(cls, *a, **k):
        try:
            solve(*a, **k)
        except cls as e:
            return str(e)
        raise AssertionError(f"no {cls.__name__}: {a} {k}")

    assert "scale them" in raises(TypeError, [1.0], [1], 1) and "scale them" in raises(TypeError, np.array([0.5]), [1], 1)
    assert "one-dimensional" in raises(ValueError, [[1]], [1], 1) and "length" in raises(ValueError, [1], [1, 2], 1)
    assert "item 1 has weight 0" in raises(ValueError, [0, 1], [0, 0], 1, None)
    for a, k in [(([1], [-1], 1), {}), (([1], [1], -1), {}), (([1], [1], 2**64), {}), (([2**64], [1], 1), {}), (([1], [1], 1, -1), {}), (([1], [1], 1), {"eps": 1}),
                 (([1], [1], 1), {"eps": float("nan")}), (([1], [1], 1), {"eps": 0.5, "canonical": True})]:
        raises(ValueError, *a, **k)
    raises(OverflowError, [2**64 - 1] * 3, [0] * 3, 1, 2**64 - 1)
    # a read-only and a non-contiguous array, and what comes back
    a = np.array([[60, 9], [100, 9], [120, 9]])
    a.flags.writeable = False
    k = solve(a[:, 0], (10, 20, 30), np.int64(50), np.array([1, 1, 1], np.uint8))
    assert k.x.tolist() == [0, 1, 1] and k.x.dtype == np.int64 and k.value == 220
    # counts above 2^32, and those NumPy's int64 can't hold here
    for C in (2**40 + 5, 2**63 + 1):
        k = solve([3, 1], [2, 1], C, None)
        assert k.x.tolist() == [C // 2, 1] and k.value == C // 2 * 3 + 1 and k.weight == C, k
    # a limit on work gives a solution and a bound, never "optimal"
    w = g.randint(1, 10**7, 2000)
    p, C = w + 10**6, int(w.sum()) // 3
    k = solve(p, w, C, work_limit=10**6)
    assert k.status == "limit" and k.value < k.upper_bound and (k.x * p).sum() == k.value and k.weight <= C and k.work <= 10**6
    # lists that outgrow the first try's memory get more, as far as there is room, and a refusal says so
    sizes, call = [], _algos.call
    _algos.call = lambda *a: (sizes.append(a[3][4]), call(*a))[1]
    _skltree._test_bound(200 * 2**20)
    try:
        raises(MemoryError, p, w, C)
    finally:
        _skltree._test_bound(None)
        _algos.call = call
    assert sizes[0] == 2**25 and 2**25 < sizes[-1] < 2**27, sizes
    # many items without a bound: the memory asked for is what they take, not what the worst of them might
    _skltree._test_bound(300 * 2**20)
    try:
        assert solve(np.arange(1, 200001), np.arange(200001, 1, -1), 10**9, None).status == "optimal"
    finally:
        _skltree._test_bound(None)
print("all of it")
