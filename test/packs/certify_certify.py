# Exact linear programming (engine/algo-certify-certify), by itself and under Sage's MixedIntegerLinearProgram.  The optimal
# values were compared with HiGHS (SciPy 1.18.1), every verdict with a check of its own in Fractions.
import random, sys
from fractions import Fraction as F
import _algos, _skltree
import numpy as np
from _packs import certify_certify as K
import _sage_milp as M


def show(tag, r):
    said = {k: [str(t) for t in v] if isinstance(v, list) else vars(v) if hasattr(v, "__dict__") else str(v) for k, v in vars(r).items()}
    print(tag, str(said).replace("'", "").replace("Fraction", ""))


# a program with one optimum, from no basis, from a wrong one and from its own
p = K.Program([1, 1], [[1, 2], [3, 1]], [4, 6], None, [0, 0])
r = K.solve(p)
show("solve", r)
show("from a singular basis", K.solve(K.Program([1, 1], [[1, 1], [2, 2]], [4, 8], None, [0, 0]), [0, 0], [1, 1]))
show("optimal basis", K.check_basis(p, r.columns, r.rows))
show("not optimal", K.check_basis(p, [1, 1], [0, 0]))
show("wrong multiplier", K.check_basis(p, [1, 0], [0, 1]))
show("singular", K.check_basis(K.Program([1, 1], [[1, 1], [2, 2]], [1, 2]), [0, 0], [1, 1]))
show("point", K.basic_solution(p, [0, 1], [1, 0]))
show("stopped", K.solve(p, max_steps=1))
# vectors that prove, and some that just don't
show("pair", K.check_pair(p, r.x, r.y))
show("pair", K.check_pair(p, [r.x[0] - F(1, 10**30), r.x[1]], r.y))
show("pair", K.check_pair(p, [r.x[0] + F(1, 10**30), r.x[1]], r.y))
show("pair", K.check_pair(p, r.x, [r.y[0], -1]))
print("bounds", K.exact_bound(p, [F(1, 3), F(1, 5)]), K.exact_bound(p, [-1, 0]), vars(K.safe_bound(p, [0.4, 0.2])), vars(K.safe_bound(p, [0.4, -0.2])))
q = K.Program([-1, 0], [[1, -1]], None, [1], [0, 0])
u = K.solve(q)
show("unbounded", u)
show("ray", K.check_ray(q, u.x, u.ray))
show("ray", K.check_ray(q, u.x, [1, 0]))
# the doubles are what they are: 0.1 + 0.2 isn't 0.3, by 2^-54, and HiGHS doesn't see it
z = K.Program([1], [[1], [1]], [0.1 + 0.2, None], [None, 0.3])
z = K.solve(z)
show("infeasible", z)
show("farkas", K.check_farkas(K.Program([1], [[1], [1]], [0.1 + 0.2, None], [None, 0.3]), z.y))
show("crossed", K.solve(K.Program([1], [], xl=[F(1, 3)], xu=[1 / 3])))
show("empty", K.solve(K.Program([], [])))

# many small programs, their verdicts and the numbers of their proofs
r = random.Random(5)
seen, total = {}, F(0)
for _ in range(60):
    n, m, d = r.randint(1, 6), r.randint(1, 6), r.choice([1, 7])
    num = lambda: F(r.randint(-9, 9), r.randint(1, d))
    lo = [num() for _ in range(m)]
    p = K.Program([num() for _ in range(n)], [[num() for _ in range(n)] for _ in range(m)], lo, [l + abs(num()) if r.random() < 0.5 else None for l in lo],
                  [r.choice([0, None]) for _ in range(n)], [r.choice([None, 5]) for _ in range(n)])
    s = K.solve(p)
    seen[s.status] = seen.get(s.status, 0) + 1
    if s.status == "optimal":
        assert K.check_basis(p, s.columns, s.rows).objective == K.check_pair(p, s.x, s.y).objective == s.objective
        total += s.objective
    elif s.status == "infeasible":
        assert K.check_farkas(p, s.y).status == "infeasible"
    else:
        assert K.check_ray(p, s.x, s.ray).status == "unbounded"
print("small programs", seen, float(total))

for f in [lambda: K.Program([1], [[1, 2]]), lambda: K.Program([float("inf")], [[1]]), lambda: K.Program(["1"], [[1]]),
          lambda: K.solve(p, [0] * p.columns, [0] * p.rows), lambda: K.solve(p, max_steps=1.5)]:
    try:
        f()
    except Exception as e:
        print(type(e).__name__, e)


# memory: in a new instance, which may grow by what the kernel says it needs and no more, and with budgets from far too small
# to enough, no call is refused halfway
def shape(n, m, b, each, q=0):
    num = lambda: F(r.getrandbits(b) + 1, r.getrandbits(q) + 1)
    A = {(i, j): num() for i in range(m) for j in r.sample(range(n), min(n, each))}
    return K.Program([num() * r.choice([-1, 1]) for _ in range(n)], A, None, [num() * 50 for _ in range(m)], [0] * n, [num() * 9 for _ in range(n)])


def new_instance():
    # (a refused call of another area's: the idle instances are given up)
    other = "cluster", "seeds", [1, 0, 0, 0, 1], [1, 1, 1, 1]
    _algos.room(*other)
    _skltree._test_bound(1)
    try:
        _algos.room(*other)
    except MemoryError:
        pass
    _skltree._test_bound(None)


late = asked = 0
for question, *a in [(0, 1, 1, 150000, 1), (0, 4, 4, 4000, 4), (0, 60, 60, 20, 60), (0, 300, 300, 60, 3), (7, 25, 25, 60, 25), (7, 12, 12, 300, 12), (7, 1000, 1000, 1, 1),
                     (0, 20, 1500, 200, 2), (0, 1500, 20, 200, 2), (7, 100, 100, 1, 3)]:
    p = shape(*a)
    n, m = p.columns, p.rows
    k = min(n, m)
    limbs, sizes = (np.array(v, dtype=np.uint32) for v in (p._limbs, p._sizes))
    basis = np.array([0] * k + [1] * (n - k) + [2] * k + [0] * (m - k), dtype=np.uint8)  # (the largest kernel there is)
    for e in range(13, 32, 2):
        new_instance()
        asked += 1
        try:
            if _algos.call("certify", "certify", (limbs, sizes, p._i, p._j, basis, None), (question, n, m, 2 ** e, 2, 20)) != -10:
                break
        except MemoryError as x:
            late += 1
print("refused after the start:", late, "of", asked)


# Sage's programs: the kernel takes over in the middle, and gives the answer of the tableau
def matching(n, seed):
    r = random.Random(seed)
    g = [(i, j) for j in range(n) for i in range(j) if r.random() < 0.4]
    p = M.MixedIntegerLinearProgram(solver="GLPK")
    x = p.new_variable(binary=True)
    for v in range(n):
        p.add_constraint(p.sum(x[e] for e in g if v in e) <= 1)
    p.set_objective(p.sum((1 + (e[0] * e[1]) % 5) * x[e] for e in g))
    return p.solve()


calls, maximize = [0], K.maximize
def counted(*a):
    calls[0] += 1
    return maximize(*a)
K.maximize = counted
M._PATIENCE = 10**15
want = matching(8, 1)
none = calls[0]
M._PATIENCE = 2000
print("integer program", want, matching(8, 1) == want, none, calls[0] > 0)
sys.modules["_packs"] = None  # (a page without a connection)
del sys.modules["_packs.certify_certify"]
print("without the kernel's files", matching(8, 1) == want)
