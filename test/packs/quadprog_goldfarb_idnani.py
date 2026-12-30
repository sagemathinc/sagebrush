# Strictly convex quadratic programs (engine/algo-quadprog-goldfarb-idnani) as MATLAB's quadprog hands them over.  The first values are
# worked out by hand; every other answer is checked here with fractions against the conditions that only the solution
# satisfies: H x + f + A'y + Aeq'z - lower + upper = 0, the constraints, the signs, and y (A x - b) = 0.
import random
from fractions import Fraction as F
import numpy as np
import _algos, _skltree
from _packs import quadprog_goldfarb_idnani as side, quadprog_quick as quick

quick.FEW = 0


def quadprog(H, f, A=None, b=None, Aeq=None, beq=None, lb=None, ub=None, tol=1e-8):
    n = len(H)
    H, f, A, Aeq = (np.array(v, float).reshape(size) for v, size in ((H, (n, n)), (f, n), (A or [], (-1, n)), (Aeq or [], (-1, n))))
    b, beq = np.array(b or [], float), np.array(beq or [], float)
    lb, ub = np.full(n, -inf) if lb is None else np.array(lb, float), np.full(n, inf) if ub is None else np.array(ub, float)
    a = quick.quick(H, f, np.vstack([A, Aeq]), np.concatenate([np.full(b.size, -inf), beq]), np.concatenate([b, beq]), lb, ub, None, tol)
    if a is None:
        return [], None, None, {}
    lam = {"ineqlin": 0.0 - a.y[:b.size], "eqlin": 0.0 - a.y[b.size:], "lower": np.maximum(a.z, 0.0), "upper": np.maximum(-a.z, 0.0)}
    return a.x.tolist(), a.fun, 1, {k: v.tolist() for k, v in lam.items()}


def show(name, got):
    print(name + ":", got[2] and ([round(v, 4) for v in got[0]], round(got[1], 4), {k: [round(v, 4) for v in v] for k, v in got[3].items() if any(v)}))


inf, nan = float("inf"), float("nan")
# f is made from the solution and the multipliers: x = (1, 2), with 2 and 1 on the first two rows
H, f = [[4, 1], [1, 3]], [-10, -8]
show("inequalities", quadprog(H, f, [[1, 1], [2, -1], [1, 3]], [3, 0, 9]))
# x = (0, 1, 0.5), -1 on the equation, 2 on the first lower bound, 1 on the second upper one
show("bounds", quadprog([[2, 0, 1], [0, 3, 1], [1, 1, 2]], [2.5, -2.5, 0], None, None, [[1, 2, 2]], [3], [0] * 3, [1] * 3))
show("no f", quadprog(H, [0, 0], [[1, 1]], [-1]))
show("equal bounds", quadprog(H, f, None, None, None, None, [-inf, 1], [inf, 1]))
show("Inf in b", quadprog(H, f, [[1, 1], [1, 0]], [inf, 1]))
show("an equation twice", quadprog(H, f, None, None, [[1, 1], [1, 1]], [1, 1]))
show("no point", quadprog(H, f, [[1, 0], [-1, 0]], [1, -2]))
show("entries that vanish", quadprog([[1, 1e-150], [1e-150, 1]], [-1, -1], None, None, [[1, -1]], [0]))
show("sum 1, an exposure of 0", quadprog(np.eye(3), [0] * 3, None, None, [[1, 1, 1], [.19, .57, -.04]], [1, 0]))
show("the same in per cent too", quadprog(np.eye(3), [0] * 3, None, None, [[1, 1, 1], [.19, .57, -.04], [19, 56.99999999999999, -4]], [1, 0, 0]))
show("another", quadprog(np.eye(3), [0] * 3, None, None, [[1, 1, 1], [-.78, -.04, -.73], [-78, -4, -73]], [1, 0, 0]))
show("semidefinite", quadprog([[1, 0], [0, 0]], f, [[1, 1]], [1]))
show("indefinite", quadprog([[1, 2], [2, 1]], f, [[1, 1]], [1]))
show("NaN", quadprog([[nan, 0], [0, 1]], f, [[1, 1]], [1]))
# x = y = R by their bounds, so that R x - R y + k z >= 1 says k z >= 1; but the row's terms are 1e16, whose rounding hides a miss of 1
for k in (1, 0):
    R = 1e8
    show(f"a row whose terms cancel, {k}", quadprog(np.eye(3), [-R / 2, -R / 2, 0], [[-R, R, -k]], [-1], None, None, [R, R, -inf], [R, R, inf]))
    R = 2.0 ** 26  # (1 is 6e-11 of the right side: a miss for one who asks for 1e-12)
    show(f"the same beside a large side, {k}", quadprog(np.eye(3), [-R / 2, -R / 2, 0], [[-R - 256, R, -k]], [-256 * R - 1], None, None, [R, R, -inf], [R, R, inf], 1e-12))

# the method goes round in circles on these: the default limit ends it
G = [[3.2236685331469257, -1.3338198816610112, .3878925598818528], [-1.3338198816610112, 5.724954770601305, -2.1783714027264076], [.3878925598818528, -2.1783714027264076, 1.3541685744632919]]
C = [[.42350779275342865, 1.1168876508158325, -1.1808788180105136], [.16454019541342155, -1.0615749271313346, .4186487322897707], [.09534071084633908, .3864639570492112, 1.5588703238481763], [-.08227009770670457, .5307874635656705, -.20932436614488498]]
s = side.solve(G, [-12.07509655564683, 4.136674949204025, -13.43567385173112], C, [-.3287147158701808, -.5486008302087202, -2.522508927091192, .2743004151043601], 2)
print("circles:", s["status"] == side.LIMIT, s["added"] + s["dropped"] < 1200)

r = random.Random(3)
number = lambda: round(r.gauss(0, 1), r.choice([0, 1, 9]))
dot = lambda a, b: sum((F(x) * F(y) for x, y in zip(a, b)), F(0))
size = lambda a, b: float(sum((abs(F(x) * F(y)) for x, y in zip(a, b)), F(0))) or 1.0
flags, worst = {}, 0.0
for k in range(60):
    n, rows, eqs = r.randrange(1, 8), r.randrange(0, 9), 0 if k % 3 else r.randrange(0, 3)
    B = [[number() for _ in range(n)] for _ in range(n)]
    H = [[float(sum(B[i][t] * B[j][t] for t in range(n)) + (i == j)) for j in range(n)] for i in range(n)]
    H = [[H[max(i, j)][min(i, j)] for j in range(n)] for i in range(n)]
    f = [3 * number() for _ in range(n)]
    A, E = ([[number() for _ in range(n)] for _ in range(t)] for t in (rows, min(eqs, n)))
    b, e = ([number() + .5 for _ in t] for t in (A, E))
    lb = [r.choice([-inf, -1.0, 0.0]) for _ in range(n)]
    ub = [r.choice([inf, 1.0, 2.5]) for _ in range(n)]
    if not A + E:
        A, b = [[1.0] * n], [99.0]
    x, value, flag, y = quadprog(H, f, A, b, E, e, lb, ub)
    flag = flag or -2
    flags[flag] = flags.get(flag, 0) + 1
    if flag != 1:
        assert flag == -2 and x == []
        # a sum of the constraints that no x satisfies: C'w = 0 up to rounding, b'w > 0
        C = E + [[-v for v in a] for a in A] + [[float(i == j) for j in range(n)] for i in range(n) if lb[i] > -inf] + [[-float(i == j) for j in range(n)] for i in range(n) if ub[i] < inf]
        c = e + [-v for v in b] + [v for v in lb if v > -inf] + [-v for v in ub if v < inf]
        w = side.solve(H, [-v for v in f], C, c, len(E))["w"].tolist()
        assert min(w[len(E):]) >= 0 and dot(c, w) > 1e6 * sum(abs(dot(a, w)) for a in zip(*C))
        continue
    I, Z = y["ineqlin"], y["eqlin"]
    for i in range(n):
        row = H[i] + [1.0] + [a[i] for a in A] + [a[i] for a in E] + [-1.0, 1.0]
        with_ = x + [f[i]] + I + Z + [y["lower"][i], y["upper"][i]]
        worst = max(worst, abs(float(dot(row, with_))) / size(row, with_))
    for a, s0, mult in zip(A, b, I):
        s = float(dot(a + [-1.0], x + [s0])) / size(a + [-1.0], x + [s0])
        worst = max(worst, s, abs(s) if mult else 0)
    for a, s0 in zip(E, e):
        worst = max(worst, abs(float(dot(a + [-1.0], x + [s0]))) / size(a + [-1.0], x + [s0]))
    assert all(l <= v <= u for l, v, u in zip(lb, x, ub)) and min(I + y["lower"] + y["upper"]) >= 0
    assert all(v == l for v, l, t in zip(x, lb, y["lower"]) if t) and all(v == u for v, u, t in zip(x, ub, y["upper"]) if t)
print("random problems, by exitflag:", sorted(flags.items()), "solved to rounding:", worst < 1e-15)

# the memory a call is admitted for is enough for it: under the least bound that admits it none is refused after its start
call, late = _algos.call, 0
class Bounded:
    def call(area, kernel, arrays, numbers):
        global late
        lengths, lo, hi = [0 if a is None else a.size for a in arrays], 1 << 20, 1 << 26
        while hi - lo > 1 << 14:
            _skltree._test_bound((lo + hi) // 2)
            try:
                _algos.room(area, kernel, lengths, numbers)
                hi = (lo + hi) // 2
            except MemoryError:
                lo = (lo + hi) // 2
        _skltree._test_bound(hi)
        try:
            return call(area, kernel, arrays, numbers)
        except MemoryError:
            late += 1
            return -99
        finally:
            _skltree._test_bound(None)
side._algos = Bounded
g = np.random.default_rng(4)
for n, count, kind in [(260, 0, 0), (340, 1, 0), (150, 300, 0), (200, 200, 0), (3, 30000, 0), (3, 30000, 1), (1, 60000, 2), (40, 5000, 1), (120, 0, 0), (60, 400, 2), (260, 0, 0)]:
    B, C, x = g.normal(size=(n, 6)), g.normal(size=(count, n)), g.normal(size=n)
    C = C if kind == 0 else np.outer(g.random(count), C[0]) if kind == 1 else np.sign(C) * (np.arange(n) == np.arange(count)[:, None] % n)
    try:
        side.solve(B @ B.T + np.eye(n), g.normal(size=n), C, C @ x - (kind == 0) * .1, 0, 200)
    except ValueError:
        pass
print("refused after the start:", late)
