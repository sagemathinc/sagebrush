# The crossover to a basis (engine/algo-linprog-crossover) against the optima, points and marginals of SciPy 1.18.1's linprog:
# run under CPython this program asks linprog, and that output is linprog_crossover.expected.
import numpy as np
from scipy import sparse

try:
    from _packs import linprog_ipm as side
except ImportError:
    side = None
    from scipy.optimize import linprog
rng = np.random.default_rng(5)
inf = np.inf


class Corner:
    """the kernel's results by name"""


def corner(c, A, rl, ru, l, u, x, y, most=None):
    m, n = A.shape
    M = sparse.csc_array(A)
    ends = [np.zeros(k) + v for k, v in ((m, rl), (m, ru), (n, l), (n, u))]
    got = side.corner(side._arrays((M.indptr, M.indices, M.data), c, *ends) + [np.ascontiguousarray(v, dtype=float) for v in (x, y)], 1e-7, most)
    assert type(got) is not int, got
    r = Corner()
    r.col_status, r.row_status, r.x, r.activity, r.y, r.z, (r.status, r.fun, _, r.off, r.wrong, _, *r.counts) = got
    r.status = int(r.status)
    return r


def solve(c, A, rl, ru, l, u, x, y):
    """status (0 optimal, 1 infeasible, 2 unbounded), optimum, point, duals, reduced costs"""
    m, n = A.shape
    if side:
        r = corner(c, A, rl, ru, l, u, x, y)
        if r.status == 0:
            proof(r, c, A, rl, ru, l, u)
        return r.status, r.fun, r.x, r.y, r.z
    B = np.vstack([A, -A]) if type(A) is np.ndarray else sparse.vstack([A, -A])
    b = np.concatenate([np.broadcast_to(ru, m), -np.broadcast_to(rl, m)])
    given = np.isfinite(b)
    r = linprog(c, B[given] if type(A) is np.ndarray else B.tocsr()[given], b[given], bounds=np.stack(np.broadcast_arrays(np.zeros(n) + l, u), 1), method="highs-ds")
    if r.status:
        return {2: 1, 3: 2}[r.status], None, None, None, None
    y = np.zeros(2 * m)
    y[given] = r.ineqlin.marginals
    return 0, r.fun, r.x, y[:m] - y[m:], r.lower.marginals + r.upper.marginals


def proof(r, c, A, rl, ru, l, u, tol=2e-7):
    """the basis is one, and its point and dual prove each other optimal"""
    s = np.concatenate([r.col_status, r.row_status])
    v = np.concatenate([r.x, A @ r.x])
    d = np.concatenate([c - A.T @ r.y, r.y])
    lo, up = np.concatenate([np.zeros(len(r.x)) + l, np.broadcast_to(rl, len(r.y))]), np.concatenate([np.zeros(len(r.x)) + u, np.broadcast_to(ru, len(r.y))])
    assert (s == 1).sum() == len(r.y)
    assert (v >= lo - tol).all() and (v <= up + tol).all()
    assert abs(v - lo)[s == 0].max(initial=0) <= tol and abs(v - up)[s == 2].max(initial=0) <= tol
    assert abs(d[(s == 1) | (s == 3)]).max(initial=0) <= tol
    assert (d[(s == 0) & (lo < up)] >= -tol).all() and (d[(s == 2) & (lo < up)] <= tol).all()
    assert np.allclose(r.activity, A @ r.x) and np.allclose(r.z, c - A.T @ r.y)


def show(tag, r, *more):
    print(tag, r[0], None if r[0] else f"{r[1] + 0.0:.7g}", *more)


def known(m, n, share=0.5, density=0.6):
    """a program with an optimal pair: a point inside the optimal face, and a dual"""
    A = rng.integers(-5, 6, (m, n)) * (rng.random((m, n)) < density) * 1.0
    x = np.where(rng.random(n) < share, rng.integers(1, 9, n) / 2, 0.0)
    y = rng.integers(-2, 3, m) * 1.0
    w = A @ x
    z = np.where(x > 0, 0, rng.integers(0, 3, n))
    return A.T @ y + z, A, np.where(y >= 0, w, w - 3), np.where(y <= 0, w, w + 2), 0.0, inf, x, y


# from inside the optimal face; near it; and from nowhere near
for k in range(12):
    p = known(int(rng.integers(1, 25)), int(rng.integers(1, 40)))
    x, y = p[6:]
    near = x + 1e-6 * rng.normal(size=len(x)), y + 1e-6 * rng.normal(size=len(y))
    show(f"face {p[1].shape}", solve(*p), solve(*p[:6], *near)[0], solve(*p[:6], 0 * x, 0 * y)[0])
    assert np.isclose(solve(*p[:6], *near)[1], solve(*p[:6], 0 * x, 0 * y)[1])
# one optimum and one dual: SciPy's
for k in range(4):
    A = rng.normal(size=(6, 10))
    x, y = np.r_[rng.random(4) + 1, np.zeros(6)], np.r_[rng.random(4) + 1, 0, 0]
    b = A @ x - np.r_[np.zeros(4), 1, 1]
    r = solve(A.T @ y + np.r_[np.zeros(4), rng.random(6) + 1], A, b, inf, 0, inf, x + 1e-4, y - 1e-4)
    show("vertex", r, np.round(r[2], 6).tolist(), (np.round(r[3], 6) + 0.0).tolist(), (np.round(r[4], 6) + 0.0).tolist())
# assignment, all costs 1, from the centre of the face: the result is a permutation
for k in (1, 2, 9, 30):
    i = np.arange(k * k)
    A = sparse.csc_array((np.ones(2 * k * k), (np.r_[i // k, k + i % k], np.r_[i, i])), shape=(2 * k, k * k))
    r = solve(np.ones(k * k), A, 1, 1, 0, inf, np.full(k * k, 1 / k), np.r_[np.ones(k), np.zeros(k)])
    show(f"assignment {k}", r, sorted(set((np.round(r[2], 9) + 0.0).tolist())))
# badly scaled, a large sparse one, no rows, a free variable, equal bounds, bounds on both sides
c, A, rl, ru, l, u, x, y = known(8, 14)
f = 10.0 ** rng.integers(-3, 4, 8)
show("scaled", solve(c, A * f[:, None], rl * f, ru * f, l, u, x, y / f))
n = 6000
A = sparse.csc_array((rng.integers(1, 9, 2 * n) * 1.0, (rng.integers(0, 2000, 2 * n), np.repeat(np.arange(n), 2))), shape=(2000, n))
x, y = np.where(rng.random(n) < 0.4, rng.random(n), 0.0), rng.normal(size=2000)
show("large", solve(A.T @ y + np.where(x > 0, 0, rng.random(n)), A, A @ x, A @ x, 0, inf, x, y))
show("no rows", solve(np.array([1.0, -2, 0]), np.zeros((0, 3)), 0, 0, np.array([-1.0, 0, 3]), 4, np.zeros(3), np.zeros(0)))
show("free", solve(np.array([1.0, 2, 0]), np.array([[1.0, 1, 1], [1, -1, 0]]), np.array([3.0, -2]), np.array([inf, 2]), np.array([-inf, -inf, 2]), np.array([inf, inf, 2]), np.zeros(3), np.zeros(2)))
# no optimum
show("infeasible", solve(np.ones(2), np.array([[1.0, 1], [1, 1]]), np.array([3.0, -inf]), np.array([inf, 2]), 0, inf, np.zeros(2), np.zeros(2)))
show("unbounded", solve(np.array([-1.0, 0]), np.array([[1.0, -1]]), -inf, 1, 0, inf, np.zeros(2), np.zeros(1)))


def own():
    """what SciPy has no counterpart for: few pivots allowed, and the best basis so far"""
    q = known(20, 40)
    r = corner(*q[:6], 0 * q[6], 0 * q[7], most=2)
    print(r.status, int(r.counts[-1]), int((np.r_[r.col_status, r.row_status] == 1).sum()))
    memory()


def memory():
    """each call with little room for its factors, and under the least bound that lets it start"""
    import _algos, _skltree
    halfway = started = 0
    seen = []

    class Tight:
        @staticmethod
        def call(area, name, arrays, numbers, functions):
            nonlocal halfway, started
            *rest, entries, timed = numbers
            entries, bound = min(entries, (len(arrays[1]) + rest[0]) // 2 + 1), 1.2e6
            while True:
                _skltree._test_bound(int(bound))
                before = _algos._state()
                try:
                    r = _algos.call(area, name, arrays, (*rest, entries, timed))
                except MemoryError:
                    if _algos._state() != before:
                        halfway += 1
                        return -11
                    bound *= 1.06
                    continue
                started += 1
                if r != -10:
                    seen.append(bound)
                    return r
                entries = 2 * entries

    side._algos = Tight
    try:
        for m, n in ((1, 1), (3, 200), (200, 3), (60, 90), (100, 150), (170, 170), (60, 1000)):
            for density in (0.03, 1.0):
                p = known(m, n, density=density)
                try:
                    corner(*p[:6], *((p[6], p[7]) if m % 2 or m > 100 else (0 * p[6], 0 * p[7])))
                except AssertionError:
                    pass
    finally:
        side._algos = _algos
        _skltree._test_bound(None)
    print("refused after the start:", halfway)
    assert started >= 14 and len(set(seen)) >= 4


OWN = """3 2 20
refused after the start: 0"""
own() if side else print(OWN)
