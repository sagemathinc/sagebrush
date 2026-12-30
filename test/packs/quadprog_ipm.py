# quadprog (lib/_packs/quadprog_ipm.py, over engine/algo-quadprog-ipm).  The optima of the random problems in
# quadprog_ipm.expected are exact ones, from every choice of active constraints in rational arithmetic; the other rows are
# worked out by hand.
import random, sys

sys.modules["_packs"] = None
import numpy as np
import _matlab as m, _matlab_optim, _matlab_sparse
B, off = m._B, m._struct1({"Display": m.Char("off")})
from _matlab_data import _md, _out
matrix = lambda a: m._empty_double() if a is None or np.size(a) == 0 else _out(np.array(a, dtype=float))


def call(nargout, *args):
    # (the interior point method itself: _matlab_optim takes it for large and sparse problems only)
    from _packs import quadprog_ipm
    return quadprog_ipm.quadprog(nargout, *args, *[None] * (10 - len(args)))


def quadprog(H, f, A=None, b=None, Aeq=None, beq=None, lb=None, ub=None, x0=None, options=off, wrap=lambda a: a):
    column = lambda v: None if v is None else np.array(v, dtype=float).reshape(-1, 1)
    given = [wrap(matrix(H)), matrix(column(f)), wrap(matrix(A)), matrix(column(b)), wrap(matrix(Aeq)), matrix(column(beq))]
    x, fval, flag, out, lam = call(5, *given, *(matrix(column(v)) for v in (lb, ub, x0)), options)
    return np.ravel(_md(x)), np.ravel(_md(fval)), int(flag), out, lam.a[0]


def show(tag, got):
    x, fval, flag = got[:3]
    print(tag, flag, *("%.5f" % (v + 0.0) if abs(v) >= 5e-6 else "0.00000" for v in [*fval, *x]))


# without the kernels the rest of the module works, and quadprog says what is missing
print("linprog alone", np.ravel(_md(B["linprog"].f(1, matrix([[1.0], [1.0]]), matrix([[-1.0, -2.0]]), matrix([[-2.0]]), None, None, matrix([[0.0], [0.0]]), None, off))).tolist())
try:
    B["quadprog"].f(1, matrix([[1]]), matrix([[1]]))
except ImportError:
    print("ImportError")
del sys.modules["_packs"]


# ---- random problems, H positive definite
def problems():
    r = random.Random(5)
    for k in range(60):
        n = r.randint(1, 3)
        G = [[r.randint(-2, 2) for _ in range(n)] for _ in range(n)]
        H = [[sum(G[t][i] * G[t][j] for t in range(n)) + (i == j) for j in range(n)] for i in range(n)]
        rows = lambda m: [[r.randint(-3, 3) for _ in range(n)] for _ in range(m)]
        A, Aeq = rows(r.randint(0, 3)), rows(r.choice([0, 0, 1, 2]))
        yield (H, [r.randint(-9, 9) for _ in range(n)], A, [r.randint(-4, 6) for _ in A], Aeq, [r.randint(-3, 3) for _ in Aeq],
               [r.choice([-1, 0, -float("inf")]) for _ in range(n)], [r.choice([1, 2, float("inf")]) for _ in range(n)])


for k, p in enumerate(problems()):
    show("random %d" % k, quadprog(*p, wrap=(lambda a: _matlab_sparse.from_full(a) if m._numel(a) else a) if k % 3 == 0 else lambda a: a))

# ---- the multipliers and their signs: f is made from the solution and the multipliers.  x = (1, 2), 2 and 1 on the first two rows
H, f, A, b = [[4, 1], [1, 3]], [-10, -8], [[1, 1], [2, -1], [1, 3]], [3, 0, 9]
*got, out, lam = quadprog(H, f, A, b)
show("inequalities", got)
print({k: np.round(np.ravel(_md(v)), 5).tolist() for k, v in lam.items()}, list(out.a[0]))
# x = (0, 1, 0.5), -1 on the equation, 2 on the first lower bound, 1 on the second upper one
K, e = [[2, 0, 1], [0, 3, 1], [1, 1, 2]], [2.5, -2.5, 0]
*got, out, lam = quadprog(K, e, Aeq=[[1, 2, 2]], beq=[3], lb=[0, 0, 0], ub=[1, 1, 1])
g = np.array(K) @ got[0] + e + np.ravel(_md(lam["eqlin"]))[0] * np.array([1, 2, 2]) - np.ravel(_md(lam["lower"])) + np.ravel(_md(lam["upper"]))
show("bounds", got)
print({k: np.round(np.ravel(_md(v)), 5).tolist() for k, v in lam.items()})
print("H*x + f + ... = 0", bool(np.max(np.abs(g)) < 1e-6))

# ---- what the flags say
eye = [[1, 0], [0, 1]]
show("unbounded", quadprog([[1, 0], [0, 0]], [0, -1]))
show("not convex", quadprog([[1, 2], [2, 1]], [0, 0], lb=[0, 0], ub=[1, 1]))
show("no point", quadprog(eye, [0, 0], [[1, 1], [-1, -1]], [1, -2]))
show("crossed bounds give x0", quadprog(eye, [0, 0], lb=[1, 0], ub=[0, 1], x0=[7, 8]))
print("no iterations", quadprog(H, f, A, b, options=m._struct1({"Display": m.Char("off"), "MaxIterations": 0.0}))[2])

# ---- variables that an equality, or a row that is only just met, holds at their bounds: no interior
show("pinned", quadprog([[27, 16, -1, 0], [16, 17, 0, 0], [-1, 0, 2, 0], [0, 0, 0, 1]], [9, 3, -12, 3], [[0, -4, -3, -4]], [8],
                        [[1, 0, 0, 0], [0, 0, 0, 0]], [2, 0], [-np.inf, -np.inf, -np.inf, -2], [2, 1, np.inf, 1]))
show("pinned", quadprog([[1.6e-5, 0], [0, 0]], [0, 1.2e-5], Aeq=[[0, -4]], beq=[-16], lb=[-np.inf, 0], ub=[1, 4]))

# ---- a slow fall toward bounds that are far away (the optimum is -40), and a variable so small that a row looks met at 0
x, fval, flag = quadprog([[4, -4], [-4, 4]], [3e-8, 1e-8], lb=[-1e9, -1e9], ub=[1e9, 1e9])[:3]
print("far bounds", flag == 2 or abs(fval[0] + 40) < 1e-4)
x, fval, flag = quadprog([[1e34]], [4e17], [[2e17], [-2e17]], [2, -1], lb=[0], ub=[2e-17])[:3]
print("tiny variable", flag, "%.5f %.5e" % (fval[0], x[0]))

# ---- 3000 variables, 1500 rows, made from its solution and multipliers
r = np.random.default_rng(1)
n, k = 3000, 1500
x = np.round(r.normal(size=n), 3)
main, side = 4.0 + r.integers(0, 3, n), r.integers(-1, 2, n - 1).astype(float)
col = np.concatenate([np.arange(n), np.arange(1, n)])
row = np.concatenate([np.arange(n), np.arange(n - 1)])
order = np.lexsort((row, col))
P = (np.concatenate([main, side])[order], np.concatenate([[0], np.cumsum(np.bincount(col, minlength=n))]), row[order])
at = np.stack([np.arange(n) % k, (np.arange(n) * 7 + 1) % k])
A = (np.where(at[0] == at[1], 0.0, 1.0 + np.arange(2 * n).reshape(2, n) % 3).T.reshape(-1)[(at[0] != at[1]).repeat(2)],
     np.concatenate([[0], np.cumsum(2 * (at[0] != at[1]))]), np.sort(at, axis=0).T.reshape(-1)[(at[0] != at[1]).repeat(2)])
from _packs import quadprog_ipm as q
ax = q._product(A, x, k)[0]
y = np.where(np.arange(k) % 2, 1.0 + np.arange(k) % 5, 0.0)
lower = np.where(np.arange(n) % 4 == 0, x, -np.inf)
z = np.where(np.arange(n) % 4 == 0, 2.0, 0.0)
c = q._transposed(A, y, n) + z - q._symmetric(P, x)
got = q.solve(P, c, A, ax - np.where(y > 0, 0, 1), np.full(k, np.inf), lower, np.full(n, np.inf))
print("large", got.status, bool(np.max(np.abs(got.x - x)) < 1e-5), bool(np.max(np.abs(got.y - y)) < 1e-4), bool(np.max(np.abs(got.z - z)) < 1e-4))

# ---- arrays of every kind give the same bits; the wrong ones a message
# (x = (1.25, 0.75), on the first row with the multiplier 1)
small = (([2.0, 4.0], [0, 1, 2], [0, 1]), [-3.5, -4.0], ([1.0, 2.0, -1.0, 1.0, -1.0, 3.0], [0, 3, 6], [0, 1, 2, 0, 1, 2]),
         [-np.inf] * 3, [2.0, 3.0, 2.0], [0.0, 0.0], [np.inf, np.inf])
def frozen(v):
    v = np.repeat(np.array(v, dtype=np.float32), 3)[::3]
    v.flags.writeable = False
    return v
one, two = q.solve(*small), q.solve(*(tuple(map(frozen, v)) if type(v) is tuple else frozen(v) for v in small))
print("lists, float32", np.round(one.x, 6).tolist(), one.x.tobytes() == two.x.tobytes())
print("empty", q.solve(([], [0], []), [], ([], [0], []), [], [], [], []).status)
nan = float("nan")
for args in ((matrix([[1.0]]),), (matrix(eye), matrix([[nan], [0]])), (matrix([[np.inf]]), matrix([[1]])), (matrix([[1, 2]]), matrix([[1]])),
             (matrix(eye), matrix([[1]])), (matrix(eye), matrix([[1], [1]]), matrix([[1]]), matrix([[1]])),
             (matrix(eye), matrix([[1], [1]]), matrix([[1, 1]]), matrix([[1], [2]])), (m.Char("a"), matrix([[1]])),
             (B["single"].f(1, matrix([[1]])), matrix([[1]])), (matrix([[1e200]]), matrix([[1]]))):
    try:
        call(1, *args)
    except Exception as e:
        print(type(e).__name__, e)

# ---- quadprog takes it for a sparse problem of 100 variables, with any number of arguments and as a structure
S = B["speye"].f(1, 100.0)
minus = matrix(-np.arange(100.0).reshape(-1, 1))
row, five = matrix(np.ones((1, 100))), matrix([[4940.0]])
for args in ((S, minus, *[None] * 7, off), (S, minus, row, five, None, None, None, None, None, off), (S, minus, None, None, row, five, None, None, None, off),
             (m._struct1({"solver": m.Char("quadprog"), "H": S, "f": minus, "Aineq": row, "bineq": five, "options": off}),)):
    x, _, flag, out = B["quadprog"].f(4, *args)
    print("sparse", int(flag), np.round(np.ravel(_md(x))[[0, 1, 99]], 5).tolist(), m._text(out.a[0]["linearsolver"]))

# ---- a call that has started is never refused: each under the least bound at which it may start
import _algos, _skltree
late = calls = 0
for n, k, each in ((1, 0, 0), (30, 0, 0), (40, 60, 40), (200, 100, 3), (150, 150, 150), (2000, 10, 3), (10, 2000, 10), (3000, 3000, 2), (500, 1, 500), (900, 400, 9)):
    M = [np.unique(r.integers(0, k, each)) if each < k else np.arange(k) for _ in range(n)] if k else [np.zeros(0, int)] * n
    A = (r.normal(size=sum(map(len, M))), np.concatenate([[0], np.cumsum([len(c) for c in M])]).astype(np.uint32), np.concatenate(M).astype(np.uint32))
    ax = q._product(A, np.ones(n), k)[0]
    arrays = [np.ones(n), np.arange(n + 1, dtype=np.uint32), np.arange(n, dtype=np.uint32), *A, r.normal(size=n), ax - 1, ax + 1, np.full(n, -9.0), np.full(n, 9.0)]
    lengths = [len(a) for a in arrays]
    count = _algos.call("quadprog", "ipm-needs", arrays, (1e-8,))[0].tolist()
    for kernel, numbers in (("ipm-needs", (1e-8,)), ("ipm", (1e-8, 200, count[2], count[3]))):
        low, high = 0, 1 << 30
        while high - low > 65536:
            mid = (low + high) // 2
            _skltree._test_bound(mid)
            try:
                _algos.room("quadprog", kernel, lengths, numbers)
                high = mid
            except MemoryError:
                low = mid
        _skltree._test_bound(high)
        _algos.room("quadprog", kernel, lengths, numbers)
        calls += 1
        try:
            _algos.call("quadprog", kernel, arrays, numbers)
        except MemoryError:
            late += 1
        _skltree._test_bound(None)
print("refused after the start", late, "of", calls)
