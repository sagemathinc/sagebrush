# scipy.optimize.milp and LinearConstraint over the kernel of engine/algo-mip-mip-branch-bound, against SciPy 1.18.1, whose
# output is mip_mip_branch_bound.expected (but for the last part, which is about Sagebrush's memory).  Node counts are left
# out, and x where several points are optimal: there the two solvers differ.
import random
import warnings
import numpy as np
import scipy.sparse as sp
from scipy.optimize import Bounds, LinearConstraint, OptimizeResult, milp

INF = np.inf


def num(v):
    return None if v is None else round(float(v), 6) + 0.0


def show(tag, *args, x=True, **kw):
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        try:
            r = milp(*args, **kw)
        except Exception as e:
            print(tag, type(e).__name__, *([e] if isinstance(e, ValueError) else []))
            return
    print(tag, r.status, r.success, num(r.fun), num(r.mip_dual_bound), num(r.mip_gap), end=" ")
    print([num(v) for v in r.x] if x and r.x is not None else r.x is None, r.message, [w.category.__name__ for w in seen])


# the answers: an integer program, a linear one, and the types of the result
A, b = [[-1, 1], [3, 2], [2, 3]], [1, 12, 12]
show("integers", [-1e-3, -1], constraints=LinearConstraint(A, -INF, b), integrality=1)
show("numbers", [0, -1], constraints=LinearConstraint(A, -INF, b))
r = milp([-1e-3, -1], constraints=(A, -INF, b), integrality=[1, 0])
print(type(r) is OptimizeResult, sorted(r), [type(r[k]).__name__ for k in sorted(r)], r.x.dtype, r.x.shape)
# no point, no end, bounds without an integer, crossed ones, numbers that make no problem
show("parity", [0, 0], integrality=1, bounds=(-INF, INF), constraints=([[2, 2]], 3, 3))
show("no integer", [1], bounds=(0.2, 0.8), integrality=1)
show("crossed", [1], bounds=(2, 1))
show("crossed rows", [1], constraints=([[1]], 3, 2))
show("unbounded", [-1, 2])
show("unbounded integers", [-1, -1], integrality=1, constraints=([[1, -1]], -1, 1))
show("NaN bound", [1], bounds=(np.nan, 1))
show("inf entry", [1], constraints=([[INF]], 0, 2))
# 0, or within the bounds
for kind in (2, 3):
    for low in (0.0, 1.0, INF):
        show(f"semi {kind} {low}", [1, 1.7], integrality=[kind, 1], bounds=([2.5, 0], [4.5, 9]),
             constraints=([[1, 0.5]], low if low < INF else 5, INF))
show("semi, negative", [1], integrality=2, bounds=(-1, 3))
show("semi, one point", [1], integrality=3, bounds=(1.2, 1.8))
# options and arguments
rng = random.Random(4)
w = [[rng.randint(5, 60) for _ in range(25)] for _ in range(2)]
sack = dict(c=[-rng.randint(5, 60) - rng.random() / 8 for _ in range(25)], integrality=1, bounds=(0, 1),
            constraints=(w, -INF, [sum(v) // 3 for v in w]))
for o in (None, {}, {"mip_rel_gap": 0}, {"mip_rel_gap": -1}, {"time_limit": -1.0}, {"time_limit": 0}, {"node_limit": 0},
          {"time_limit": 1000}, {"node_limit": 2.5}, {"time_limit": "a"}, {"presolve": False}, {"presolve": "no"}, {"colour": 1}, 3):
    show(f"options {o}", options=o, x=False, **sack)
for name, kw in {"c": dict(c=[]), "c 2-D": dict(c=[[1]]), "c NaN": dict(c=[np.nan]), "c text": dict(c="a"), "kind 4": dict(integrality=4),
                 "kinds": dict(integrality=[1, 1, 1]), "bounds": dict(bounds=3), "bounds'": dict(bounds=([0, 0, 0], 1)),
                 "constraints": dict(constraints=5), "constraints'": dict(constraints=[1, 2]), "shape": dict(constraints=([[1]], 0, 1)),
                 "sparse c": dict(c=sp.csr_array([[1.0, 2.0]]))}.items():
    show("wrong " + name, **{"c": [1, 2], **kw})
show("empty", [1, -2], constraints=[], bounds=Bounds([0, 0], [1, 3]))
show("two", [1, 2], constraints=[([[1, 1]], 1.5, 2), LinearConstraint([[1, 0]], 0.5, 1)], integrality=[0, 1])

# forms of the same matrix
M, c = np.array([[3.0, 2, 0, 5], [0, 4, 1, 2]]), np.array([-5.0, -4, -3, -7.5])
fixed = M.copy()
fixed.flags.writeable = False
twice = sp.coo_array((np.r_[M[M != 0] / 2, M[M != 0] / 2], tuple(np.r_[v, v] for v in np.nonzero(M))), shape=M.shape)
for tag, m in {"list": M.tolist(), "float32": M.astype(np.float32), "int8": M.astype(np.int8), "read-only": fixed, "Fortran": np.asfortranarray(M),
               "strided": np.repeat(M, 2, axis=1)[:, ::2], "csr": sp.csr_array(M), "coo, places twice": twice}.items():
    show(tag, np.repeat(c, 2)[::2], integrality=np.array([1, 1, 0, 1], np.int8), constraints=LinearConstraint(m, ub=[11, 7]))

# random problems
total = []
for k in range(60):
    n, m = rng.randint(1, 9), rng.randint(1, 5)
    a = [[rng.randint(-9, 9) for _ in range(n)] for _ in range(m)]
    at = [rng.randint(0, 3) for _ in range(n)]
    up = [sum(p * q for p, q in zip(row, at)) + rng.randint(-1, 3) for row in a]
    r = milp([rng.randint(-9, 9) / 4 for _ in range(n)], integrality=[rng.choice([0, 1, 1, 3]) for _ in range(n)],
             bounds=([rng.randint(0, 2) for _ in range(n)], [rng.randint(3, 9) for _ in range(n)]),
             constraints=(a, [u - 4 for u in up] if k % 3 == 0 else -INF, up), options={"mip_rel_gap": 0})
    total.append((r.status, num(r.fun)))
print(total)
c = LinearConstraint([[1, 2], [3, 4]], 1, [5, 6])
print(c.A, c.lb, c.ub, c.keep_feasible, c.residual(np.array([1.0, 1.0])))
for args in (([[[1]]],), ([[1, 2]], [1, 2]), ([[1]], sp.csr_array([[1.0]]))):
    try:
        LinearConstraint(*args)
    except ValueError as e:
        print(e)

# Costs of very different sizes: SciPy finds 2972000000; the kernel's quick mode says that 3000000000 is optimal.  Either the right
# value or no success.
r = milp([3e9, 8.2e9, -2.8e-5], integrality=[1, 1, 0], bounds=([0, 0, 0], [2, 2, INF]),
         constraints=([[1, 1, 0], [0, 0, 620000], [0, 0, 0.001]], [1, 3100000, -INF], [INF, INF, 1e9]))
print("sizes", not r.success or abs(r.fun - 2972000000) < 1)
# What a call may need is known before it starts: with exactly that much memory allowed, none is refused on its way.
refused = 0
try:
    import _algos
    import _skltree
    from _packs import mip_mip_branch_bound as side
except ImportError:
    side = None  # (SciPy)
if side is not None:
    def allowed(bytes, sizes, numbers):
        _skltree._test_bound(bytes)
        try:
            _algos.room("mip", "mip_branch_bound", sizes, numbers)
            return True
        except MemoryError:
            return False

    # (a call that is given too little and dies on its way: its instance is given up, so that the next starts small)
    n = 40000
    big = side._Model(-np.ones(n), (np.repeat(np.arange(n), 2), np.tile([0, 1], n), np.full(2 * n, 1.5)), [-INF] * 2, [50.0] * 2,
                      np.zeros(n), np.ones(n), np.ones(n))

    def call(p, numbers):
        return _algos.call("mip", "mip_branch_bound", (p.ptr, p.rows, p.vals, p.c, p.bl, p.bu, p.lb, p.ub, p.whole, None), numbers)

    g = np.random.default_rng(3)
    for m, n, tree, nodes in ((1, 1, 1e3, -1), (2, 31, 1e5, -1), (2, 31, 7e5, -1), (22, 31, 1e5, -1), (5, 61, 3e4, -1), (3, 9, 5e3, -1),
                              (120, 150, 1e5, 2), (150, 90, 1e5, 1), (500, 400, 1e5, 2), (2, 9000, 1e5, 1), (5000, 2, 1e5, 1)):
        # (2 (x_1 + ...) + z = n with 0 <= z <= 1: the tree grows until its memory ends)
        a = g.integers(-4, 5, (m, n + 1)) * (g.random((m, n + 1)) < (1 if n < 200 else 0.02)) + 0.0
        low, high = np.full(m, -INF), np.maximum(a.sum(1), 1.0)
        if n % 2 and n > 1:
            a[0], low[0], high[0] = 2, n, n
            a[0, n] = 1
        p = side._Model(np.r_[np.zeros(n), 1.0] if n % 2 else -g.random(n + 1), side._entries(a), low, high, np.zeros(n + 1),
                        np.ones(n + 1), np.r_[np.ones(n), 0])
        z, numbers = p.vals.size, (0, 0, 0, nodes, tree, INF, 0)
        sizes = (n + 2, z, z, n + 1, m, m, n + 1, n + 1, n + 1, 0)
        _skltree._test_bound(None)
        try:
            call(big, (0, 0, 0, 1, 1e6, 1000.0, 0))
        except MemoryError:
            pass
        least, most = 1 << 20, 1 << 30
        while most - least > 65536:
            half = (least + most) // 2
            least, most = (least, half) if allowed(half, sizes, numbers) else (half, most)
        if not allowed(most, sizes, numbers):
            print("refused before the start", m, n)
        try:
            call(p, numbers)
        except MemoryError:
            refused += 1
    _skltree._test_bound(None)
print("refused after the start:", refused)
# A dense program too large for the bound is refused before the long search for its entries.
A, looked, search, said = np.ones((1100, 1000)), [], np.nonzero, True


def nonzero(a):
    looked.append(1)
    return search(a)


def solved():
    return milp(np.ones(1000), constraints=LinearConstraint(A, 1, INF), integrality=np.ones(1000))


if side is not None:
    np.nonzero = nonzero
    _skltree._test_bound(_algos._state()[0] + 8 * 2 ** 20)
    try:
        solved()
        said = "not refused"
    except MemoryError:
        said = not looked
    finally:
        _skltree._test_bound(None)
        np.nonzero = search
print("too large, refused before its entries are looked for:", said, round(solved().fun, 9))
# 0 or at least 2, without an upper bound, and more than 1e5 needed (SciPy calls this infeasible)
print("far", side is None or milp([1], integrality=2, bounds=(2, INF), constraints=([[1]], 3e6, INF)).x[0] == 3e6)

# Equations between integer variables that no integers solve: branching alone would never end on them
def end(name, *args, **kw):
    s = milp(*args, options={"time_limit": 20}, **kw)
    print("no whole solution,", name, s.status, s.success, s.x is None)


free = (-INF, INF)
for name, a, b, bounds in (("halves", [.5, -.5], .25, None), ("free", [.5, -.5], .25, free), ("tenths", [.1, -.1], .05, None), ("tenths of two", [.3, -.6], .1, None),
                           ("thirds", [1 / 3, -1 / 3], 1 / 6, None), ("sevenths", [1 / 7, -3 / 7], 1 / 14, None), ("whole", [6, -9], 5, None)):
    end(name, [1, 1], integrality=1, bounds=bounds, constraints=([a], b, b))
end("a range", [0, 0], integrality=1, constraints=([[.3, -.3]], .1, .2))
end("two together", [0, 0, 0], integrality=1, bounds=free, constraints=([[1, 1, 1], [1, -2, 4]], [0, 1], [0, 1]))
end("beside an unbounded variable", [-1, -1, 0], integrality=1, constraints=([[.5, -.5, 0], [0, 0, 1]], [.25, 0], [.25, 1]))
end("0 or 1 .. 2", [0, -1], integrality=[2, 0], bounds=([1, 0], [2, INF]), constraints=([[1, 0]], .5, .5))
for a, b in (([.5, -.5], .5), ([.3, -.6], .9), ([1 / 7, -3 / 7], 2 / 7)):
    s = milp([1, 2], integrality=1, constraints=([a], b, b))
    print("whole solution", s.status, num(s.fun), s.x.round(6).tolist())
# variables that their bounds or an equation fix, and others that aren't integers, hide such an equation
inf = np.inf
end("one fixed by its bounds", [0, 0, 0], integrality=1, bounds=(0, [inf, inf, 0]), constraints=([[.5, -.5, .25]], .25, .25))
end("one fixed by an equation", [0, 0, 0], integrality=[1, 1, 0], constraints=([[.5, -.5, 1], [0, 0, 1]], [.25, 0], [.25, 0]))
end("fixed one by one", [0] * 4, integrality=[1, 1, 0, 0], constraints=([[.5, -.5, 1, 0], [0, 0, 1, -2], [0, 0, 0, 3]], [1.25, 0, 1.5], [1.25, 0, 1.5]))
end("an integer at a half", [0, 0], integrality=[1, 0], constraints=([[2, 0], [1, 1]], [1, -inf], [1, 9]))
end("the same number twice", [0, 0, 0], integrality=[1, 1, 0], constraints=([[1, -1, 1], [2, 4, 1]], [.5, 0], [.5, 0]))
end("a whole number between", [0, 0, 1], integrality=[1, 1, 0], bounds=(0, [inf, inf, .5]), constraints=([[2, -2, 1], [0, 0, 1]], [1.5, .5], [1.5, .5]))
for name, a, b, whole in (("one fixed", [[.5, -.5, 1], [0, 0, 1]], [.75, .25], [1, 1, 0]), ("the same number twice", [[1, -1, 1], [2, 4, 1]], [.5, 6.5], [1, 1, 0])):
    s = milp([1, 2, 1], integrality=whole, constraints=(a, b, b))
    print("whole solution,", name, s.status, num(s.fun), s.x.round(6).tolist())
# 800 fractions whose common denominator has 300 digits
s = milp(np.ones(800), integrality=1, bounds=(0, 1), constraints=([[1 / i for i in range(1, 801)]], 1., 1.))
print("harmonic", s.status, num(s.fun))
# two inequalities that are one row with two sides, or an equation
for name, a, b, whole in (("a row and its negative", [[.5, -.5], [-.5, .5]], [.4, -.1], 1), ("a row and a multiple", [[.3, -.6], [-1, 2]], [.2, -1 / 3], 1),
                          ("an equation as two", [[1, -2, 2], [-.5, 1, -1]], [.5, -.25], 1), ("in tenths", [[.3, -.9], [-.1, .3]], [.2, -.05], 1),
                          ("three of them", [[.5, -.5], [.5, -.5], [-1, 1]], [7, .4, -.2], 1),
                          ("one value each", [[1.5, -1.5, .5], [.5, .5, -.5], [-1.5, 1.5, -.5], [-1, -1, 1]], [-.5, .05, .6, .5], 1),
                          ("beside a fixed variable", [[.5, -.5, 1], [-.5, .5, 0], [0, 0, 1], [0, 0, -1]], [.9, -.1, .5, -.5], [1, 1, 0]),
                          ("two equations as four", [[1, -1, 1], [-1, 1, -1], [2, 4, 1], [-2, -4, -1]], [.5, -.5, 0, 0], [1, 1, 0])):
    end(name, [1] * len(a[0]), integrality=whole, constraints=(a, -INF, b))
for a, b in (([[.3, -.6], [-.1, .2]], [.9, -.3]), ([[.5, -.5], [-.5, .5]], [.6, -.1]), ([[.5, -.5], [-1, 1]], [1.2, -.8])):
    s = milp([1, 2], integrality=1, constraints=(a, -INF, b))
    print("whole solution of two", s.status, num(s.fun), s.x.round(6).tolist())
# (as two rows these kept the search from finding a point)
for a, b in (([[-4, 8, 12, 8], [2, -4, -6, -4]], [56, -25]), ([[2, -4, -6, -4], [-2, 4, 6, 4]], [-25, 28])):
    s = milp([0] * 4, integrality=[1, 1, 1, 0], constraints=(a, -INF, b), options={"time_limit": 20})
    print("a point of two rows", s.status, s.success, bool(np.all(np.dot(a, s.x) <= np.add(b, 1e-6))) if s.success else None)
s = milp([0] * 4, integrality=[1, 1, 1, 0], constraints=([[-4, 8, 12, 8], [2, -4, -6, -4]], [50, -INF], [56, INF]), options={"time_limit": 20})
print("beside a row without sides", s.status, s.success)
# Without costs a point near 0 is looked for first; what that search doesn't find it says nothing about
for name, a, low, high, kw in (("one equation", [[-25, 75, -150]], 125, 125, {}), ("two rows", [[-1, 3, -6], [100, -300, 600]], -INF, [5.11, -481], {"bounds": free}),
                               ("far away", [[1, 0, 0], [0, 1, -1]], [0, 5000], [1, 5000], {}), ("far below", [[1, 1, 0]], -90000, -80000, {"bounds": ([0, -INF, 0], INF)})):
    s = milp([0] * 3, integrality=[0, 1, 1], constraints=(a, low, high), options={"time_limit": 20}, **kw)
    v = np.dot(a, s.x) if s.success else np.nan
    print("no costs,", name, s.status, s.success, bool(np.all((v >= np.subtract(low, 1e-6)) & (v <= np.add(high, 1e-6)))), s.success and s.x[1:].tolist() == s.x[1:].round().tolist(), s.fun)
end("no costs, none at all", [0] * 3, integrality=[0, 1, 1], constraints=([[1, 1, 1], [1, 1, 1]], [2, -INF], [INF, 1]))
end("no costs, none in integers", [0] * 3, integrality=[0, 1, 1], constraints=([[0, 2, 3], [0, 1, 1], [1, 0, 0]], [1, -INF, 0], [1, INF, 1]))
# (the limit of nodes is one for both searches)
hard = dict(integrality=[0, 1, 1], constraints=([[-25, 75, -150]], 125, 125))
for nodes in (0, 1):
    s = milp([0] * 3, options={"node_limit": nodes}, **hard)
    print("no costs, node_limit", nodes, s.success or s.status in (1, 4), s.x is None or bool(abs(np.dot([-25, 75, -150], s.x) - 125) < 1e-6))
