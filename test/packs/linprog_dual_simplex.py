# scipy.optimize.linprog on the kernel engine/algos-linprog/src/dual_simplex.rs, against SciPy 1.18.1, whose output is
# linprog_dual_simplex.expected.  Problems with one optimum only, and no iteration counts: these are the solver's own.
import warnings
import numpy as np
import scipy.sparse as sps
from scipy.optimize import linprog


def plain(v):
    if isinstance(v, np.ndarray):
        return str(v.dtype), [round(float(t), 6) + 0.0 for t in v]
    if isinstance(v, dict):
        return {k: plain(t) for k, t in v.items()}
    return type(v).__name__, round(v, 6) if isinstance(v, float) else v


def show(tag, *a, **k):
    with warnings.catch_warnings(record=True) as said:
        warnings.simplefilter("always")
        try:
            r = linprog(*a, **k)
            print(tag, *("\n  %s %s" % (q, plain(v)) for q, v in r.items() if q != "nit"), sep="")
        except Exception as e:
            print(tag, type(e).__name__, e)
    for w in said:
        print("  warning:", w.category.__name__, str(w.message).rstrip())


P = [-1, -2, -3.5], [[1, 2, 3], [3, 1, 1], [1, 1, 7]], [4, 5, 6]
show("free and bounded", [-1, 4], [[-3, 1], [1, 2]], [6, 4], bounds=[(None, None), (-3, None)])
show("inequalities", *P)
show("equations", [1, 2, 3], None, None, [[1, 1, 1], [1, -1, 0]], [3, 1])
show("sparse", [1, 2, 4], sps.csr_array([[1.0, 0, 1]]), [1], sps.coo_array([[1.0, 1, 1]]), [3])
show("duplicates in sparse", [-1], sps.coo_array(([1.0, 1.0], ([0, 0], [0, 0])), shape=(1, 1)), [6])
show("fixed variables", [1, -1], [[1, 1]], [5], bounds=[(2, 2), (2, 2)])
show("no constraints", [1, 1], bounds=(3, 7))
show("infeasible", [1, 1], [[1, 1]], [-1])
show("crossed bounds", [1, 1], bounds=(3, 1))
show("no such bound", [1, 1], bounds=(np.inf, np.inf))
show("unbounded", [-1, -1], [[1, -1]], [1])
show("ds", *P, method="highs-ds", x0=[0, 0, 0])
show("iterations", *P, options={"maxiter": 0, "presolve": False})
for o in ({"foo": 1}, {"maxiter": -1}, {"presolve": 1}, {"time_limit": 100}):
    show(o, [-1, -2.5], [[1, 2]], [4], options=o)
for a, k in ((([],), {}), (([1, np.nan],), {}), ((["a"],), {}), (([1, 2], [1, 2], [1]), {}), (([1, 2], [[1, 2]], [1, 2]), {}),
             (([1, 2], [[1, np.inf]], [1]), {}), (([1, 2], None, None, [[1, 2]], [np.nan]), {}), (([1, 2],), {"bounds": [1, 2, 3]}),
             (([1, 2],), {"bounds": [(1, "a"), (1, 2)]}), (([1, 2],), {"method": "abc"}), (([1, 2],), {"x0": [1]}), (([1, 2],), {"callback": print})):
    show("wrong", *a, **k)

g = np.random.default_rng(5)
for t in range(40):
    m, n = (60, 100) if t % 10 == 0 else (int(g.integers(1, 9)), int(g.integers(1, 12)))
    A = np.asfortranarray(g.normal(size=(m, 2 * n)))[:, ::2] * (g.random((m, n)) < 0.6)
    c, b = g.normal(size=n), A @ g.random(n) + g.random(m) - (0.8 if t % 4 == 3 else 0)
    B = np.column_stack((np.full(n, -1.0), np.where(g.random(n) < 0.2, np.inf, 2.0)))
    given = c.copy(), A.copy(), b.copy(), B.copy()
    for v in (c, A, b, B):
        v.setflags(write=False)
    r = linprog(c, A[1:], b[1:], A[:1], b[:1], B)
    assert all(np.array_equal(p, q) for p, q in zip(given, (c, A, b, B)))
    print(t, r.status, plain(r.fun), *(() if r.x is None else (plain(r.x[:3]), plain(r.ineqlin.marginals[:3]), plain(r.eqlin.marginals),
          plain((r.lower.marginals + r.upper.marginals)[:3]), plain(r.slack[:3]))))

# a longer run, and the time limit within it
m, n = 400, 900
A = np.zeros((m, n))
A[g.integers(0, m, 6 * n), np.repeat(np.arange(n), 6)] = g.integers(1, 9, 6 * n)
c, b = g.random(n) + 1, A @ g.integers(0, 3, n)
r = linprog(c, A_eq=A, b_eq=b)
print(r.status, plain(r.fun), abs(r.con).max() < 1e-7, abs(b @ r.eqlin.marginals - r.fun) < 1e-6)
r = linprog(c, A_eq=A, b_eq=b, options={"time_limit": 0.0, "presolve": False})
print(r.status, r.success, r.x, r.message[:19])

# what only Sagebrush has: MATLAB's signs of the multipliers, and what a call may take, set to just that (0 refused after the start)
try:
    import _algos, _skltree
except ImportError:
    print("True\n0\nToo large, refused before its entries are looked for: True True 1.0")
else:
    from _packs import linprog_dual_simplex as side
    s, x, yi, ye, (lo, up), _ = side.matlab(np.array([-1.0, -3, 1]), np.array([[1.0, 1, 0]]), np.array([4.0]), np.array([[1.0, 0, 1]]), np.array([2.0]),
                                            np.zeros(3), np.array([9.0, 3, 9]), None, [])
    print(s == 0 and x.tolist() == [1, 3, 1] and yi.tolist() == [2] and ye.tolist() == [-1] and lo.tolist() == [0, 0, 0] and up.tolist() == [0, 1, 0]
          or (s, x, yi, ye, lo, up))
    refused, call = 0, _algos.call
    MB = 1 << 20
    for m, n, per in ((1, 1, 1), (2, 60000, 1), (30, 60, 5), (700, 20, 9), (100, 100, 60), (300, 900, 4), (200, 400, 30), (1000, 1500, 3), (20, 20000, 20), (400, 800, 8)):
        rows = np.sort(np.argsort(g.random((n, m)), axis=1)[:, :min(m, per)], axis=1)
        per = rows.shape[1]
        v = g.integers(1, 9, n * per) * 1.0
        b = np.bincount(rows.ravel(), weights=v * np.repeat(g.integers(0, 3, n), per), minlength=m)
        p = [np.arange(0, n * per + 1, per).astype(np.uint32), rows.ravel().astype(np.uint32), v, g.random(n) - (n > 9000) / 2, b, b, np.zeros(n), np.full(n, 5.0 if n > 9000 else np.inf)]
        numbers = -1, 1e-7, 1e-7, 65536 + 600 * m * min(m + 8, 200), 0
        low, high = 1, 2048
        while low < high:
            _skltree._test_bound((low + high) // 2 * MB // 4)
            try:
                _algos.room("linprog", "dual-simplex", [a.size for a in p], numbers)
                high = (low + high) // 2
            except MemoryError:
                low = (low + high) // 2 + 1
        _skltree._test_bound(low * MB // 4)
        try:
            _algos.call("linprog", "dual-simplex", p, numbers)
        except MemoryError:
            refused += 1
        _skltree._test_bound(None)
    print(refused)

    # a dense program too large for the bound is refused before the long search for its entries
    A, looked, search = np.ones((1100, 1000)), [], np.nonzero

    def nonzero(a):
        looked.append(1)
        return search(a)

    def solved():
        return linprog(np.ones(1000), A_ub=-A, b_ub=-np.ones(1100))

    np.nonzero = nonzero
    _skltree._test_bound(_algos._state()[0] + 8 * MB)
    try:
        solved()
        said = "not refused"
    except MemoryError:
        said = not looked
    finally:
        _skltree._test_bound(None)
    r = solved()
    np.nonzero = search
    print("Too large, refused before its entries are looked for:", said, len(looked) > 0, round(r.fun, 9))
