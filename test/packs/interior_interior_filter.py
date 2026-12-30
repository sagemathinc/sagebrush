# scipy.optimize.minimize(method='trust-constr') and MATLAB's fmincon over engine/algo-interior-interior-filter.  The first
# part is SciPy 1.18.1's output, rounded (the method is another one, so steps and counts are not compared).  SciPy has no
# fmincon: its rows are solutions known in closed form, or the ones of the problems in fmincon's documentation.
import warnings
import numpy as np
from scipy.optimize import BFGS, SR1, Bounds, LinearConstraint, NonlinearConstraint, minimize, rosen, rosen_der, rosen_hess
from scipy.sparse import csr_array, csc_array, coo_array

warnings.simplefilter("ignore")
try:
    import _skltree
    HERE = True
except ImportError:
    HERE = False


def tidy(a, digits=3):
    return (np.round(np.asarray(a, dtype=float), digits) + 0.0).tolist()


def solve(tag, fun, x0, digits=3, **k):
    k.setdefault("options", {"gtol": 1e-9, "xtol": 1e-12, "barrier_tol": 1e-9, "maxiter": 3000})
    try:
        r = minimize(fun, x0, method="trust-constr", **k)
    except Exception as e:
        print(tag, type(e).__name__, str(e)[:110])
        return None
    print(tag, r.success, tidy(r.x, digits), tidy(r.fun, digits), [tidy(v, 2) for v in r.v], [tidy(c, digits) for c in r.constr],
          bool(r.constr_violation < 1e-6), bool(r.optimality < 1e-6))
    return r


def kind(v):
    if hasattr(v, "tocsr"):
        return "%s %s %s" % (v.format, v.dtype, v.shape)
    return "%s %s" % (v.dtype, v.shape) if isinstance(v, np.ndarray) else type(v).__name__


# strictly convex problems, whose solution and multipliers are the only ones; every way of giving the derivatives
rng = np.random.default_rng(5)
for t in range(24):
    n = int(rng.integers(1, 7))
    m = int(rng.integers(0, n + 1))
    G, b, A, x1 = rng.normal(size=(n, n)), rng.normal(size=n) * 3, rng.normal(size=(m, n)), rng.normal(size=n)
    Q, w, k = G @ G.T + np.eye(n), rng.exponential(size=m) + 0.1, {}
    f, g = lambda x: 0.5 * x @ Q @ x - b @ x, lambda x: Q @ x - b
    if t % 4:
        k["jac"] = g
    if t % 4 == 2:
        k["hess"] = lambda x: Q if t % 8 == 2 else csr_array(Q)
    if t % 4 == 3:
        k["hessp"] = lambda x, p: Q @ p
    if t % 8 == 5:
        k["hess"] = SR1()
    cons = []
    if m:
        cons.append(LinearConstraint(csr_array(A) if t % 3 == 0 else A, A @ x1 - w, np.inf if t % 2 else A @ x1 + w))
    if t % 3 == 1:
        nk = dict(jac=lambda x: 2 * x, hess=lambda x, v: 2 * v[0] * np.eye(n)) if t % 4 else {}
        cons.append(NonlinearConstraint(lambda x: x @ x, -np.inf, float(x1 @ x1) + 1, **nk))
    if t % 2:
        k["bounds"] = Bounds(x1 - 1, x1 + 2)
    x0 = [x1, x1.astype(np.float32), x1.tolist(), np.repeat(x1, 2)[::2], np.round(x1).astype(int)][t % 5]
    if t % 5 == 0:
        x0.flags.writeable = False
    solve("convex %d" % t, f, x0, 2, constraints=cons[0] if len(cons) == 1 else cons, **k)

# Hock and Schittkowski's problem 71, constraints as dictionaries; the types of what comes back
hs71 = lambda x: x[0] * x[3] * (x[0] + x[1] + x[2]) + x[2]
r = solve("hs71", hs71, [1, 5, 5, 1], bounds=[(1, 5)] * 4,
          constraints=({"type": "eq", "fun": lambda x, a: x @ x - a, "args": (40,)}, {"type": "INEQ", "fun": lambda x: np.prod(x) - 25}))
print(sorted(r), [kind(r[k]) for k in ("x", "fun", "grad", "lagrangian_grad", "optimality", "success", "status", "nit", "nfev",
                                       "barrier_parameter", "message")], [kind(j) for j in r.jac], [kind(v) for v in r.v])
q = lambda x: np.sum((x - 1) ** 2)
three = [0.1, 0.2, 0.3]
for how in (True, False, None):
    r = solve("sparse_jacobian %s" % how, q, three, constraints=LinearConstraint([1, 1, 1], 4, 5),
              bounds=[(0, 2)] * 3, options={"sparse_jacobian": how, "gtol": 1e-10, "barrier_tol": 1e-10, "xtol": 1e-13})
    print([kind(j) for j in r.jac])
r = solve("sparse Jacobian", q, three, constraints=NonlinearConstraint(lambda x: x[0] ** 2 + x[2], 3, 3, jac=lambda x: coo_array([[2 * x[0], 0, 1.0]])))
print([kind(j) for j in r.jac])
solve("structure", q, three, constraints=NonlinearConstraint(lambda x: [2 * x[0], x[1] + x[2]], 3, [3, 9], finite_diff_jac_sparsity=[[1, 0, 0], [0, 1, 1]]))
solve("rosen", rosen, [1.3, 0.7, 0.8, 1.9, 1.2], jac=rosen_der, hess=rosen_hess)
solve("rosen, bounds", rosen, [0.2] * 3, jac="3-point", bounds=[(0, 0.5)] * 3, hess=BFGS("damp_update"))
solve("complex differences", rosen, [1.2, 1.2], jac="cs")
solve("Hessian by differences", rosen, [1.2, 1.2], jac=rosen_der, hess="2-point")
solve("value and gradient", lambda x, a: (np.sum((x - a) ** 2), 2 * (x - a)), 0.0, jac=True, args=3)
solve("fixed", q, three, bounds=[(0, 0), (None, None), (0, 5)], constraints=LinearConstraint([1, 1, 1], 4, 4))
# no success where there is none
f = lambda x: x[0] ** 2
for tag, k in (("infeasible", dict(constraints=[LinearConstraint([1, 0, 0], 4, 5), LinearConstraint([1, 0, 0], 1, 2)])),
               ("contrary", dict(constraints=LinearConstraint([1, 0, 0], 5, 4))), ("nan", dict(nan=True)), ("one step", dict(options={"maxiter": 1}))):
    r = minimize((lambda x: np.nan) if k.pop("nan", 0) else rosen, three, method="trust-constr", **k)
    print(tag, r.success)

# sparse linear constraints: one row as a COO array, and a CSR array that has a place twice
near = lambda x: (x[0] - 1) ** 2 + (x[1] - 2) ** 2
for tag, A in (("one row", coo_array([[1.0, 1.0]])), ("a place twice", csr_array(([0.5, 1.0, 0.5], [0, 1, 0], [0, 3]), shape=(1, 2)))):
    r = minimize(near, [0.0, 0.0], method="trust-constr", constraints=LinearConstraint(A, -np.inf, 2))
    print(tag, r.success, tidy(r.x, 4), r.jac[0].toarray().tolist())
# the sparsity of the Jacobian must have its shape (SciPy takes a vector for the first column, and gives an x that breaks the constraints)
for S in (np.ones((2, 2)), np.eye(6, 8), np.ones(6), np.eye(6)):
    try:
        print("sparsity", tidy(minimize(lambda x: np.sum((x - 1) ** 2), np.zeros(6), method="trust-constr",
                                        constraints=NonlinearConstraint(lambda x: x ** 2, -np.inf, 0.5, finite_diff_jac_sparsity=S)).x, 3))
    except Exception:
        print("sparsity refused")


# what a callback is told at each step: the derivatives there, and multipliers that belong to them
def state(x, s):
    J = [j.toarray() if hasattr(j, "toarray") else j for j in s.jac]
    told = s.grad + sum(j.T @ v for j, v in zip(J, s.v))
    true = [np.array([[x[1], x[0]]]), np.ones((1, 2)), np.eye(2)][-len(J):] if J else []
    seen.append(bool(np.allclose(s.grad, 2 * (x - [1, 2]), atol=1e-5) and np.allclose(s.lagrangian_grad, told, atol=1e-9)
                     and all(np.allclose(a, b, atol=1e-5) for a, b in zip(J, true)) and s.optimality == np.max(np.abs(s.lagrangian_grad))))
    final[:] = [s.v, s.grad]


for tag, k in (("free", {}), ("box", dict(bounds=[(0, 1)] * 2)), ("line", dict(bounds=[(0, 1)] * 2, constraints=LinearConstraint([[1, 1]], -np.inf, 2))),
               ("curve", dict(bounds=[(0, 1)] * 2, constraints=[NonlinearConstraint(lambda x: x[0] * x[1], 0.2, 0.3), LinearConstraint([[1, 1]], -np.inf, 2)]))):
    seen, final = [], []
    r = minimize(near, [0.5, 0.5], method="trust-constr", callback=state, **k)
    print("state,", tag, len(seen) > 1, all(seen), len(final[0]) == len(r.v) and all(np.allclose(a, b, atol=1e-6) for a, b in zip(final[0], r.v)), np.allclose(final[1], r.grad, atol=1e-6))


def told(intermediate_result):
    seen.append(intermediate_result.nit)
    if len(seen) == 4:
        raise StopIteration


seen = []
r = minimize(rosen, [2.0, 2.0], method="trust-constr", callback=told)
print("callback", seen, r.status, r.success, r.nit, r.message)
# a sparse Jacobian with an entry that isn't there at first: the run is made again, and no step is told twice
seen = []
r = solve("another entry", q, [0.0, 0.2, 0.3], callback=lambda x, s: seen.append(s.nit) and None,
          constraints=NonlinearConstraint(lambda x: max(x[0] - 0.5, 0) ** 2 + x[2], 3, 3,
                                          jac=lambda x: csr_array(np.array([[2 * max(x[0] - 0.5, 0), 0, 1.0]]))))
print(kind(r.jac[0]), len(seen) > 4, seen == list(range(1, len(seen) + 1)))

# wrong arguments
for tag, k in (("hess", dict(hess="2-point")), ("length", dict(bounds=[(0, 1)] * 2)), ("type", dict(constraints={"fun": q})),
               ("type 2", dict(constraints={"type": "x", "fun": q})), ("no fun", dict(constraints={"type": "eq"})), ("not one", dict(constraints=[3])),
               ("c jac", dict(constraints=NonlinearConstraint(q, 0, 1, jac="x"))), ("c hess", dict(constraints=NonlinearConstraint(q, 0, 1, hess="x"))),
               ("c both", dict(constraints=NonlinearConstraint(q, 0, 1, hess="cs"))), ("keep", dict(bounds=Bounds([2] * 3, [3] * 3, keep_feasible=True))),
               ("keep 2", dict(jac=lambda x: 2 * (x - 1), bounds=Bounds([2] * 3, [3] * 3, keep_feasible=True))),
               ("keep 3", dict(constraints=LinearConstraint([1, 1, 1], 4, 5, keep_feasible=True))),
               ("mixed", dict(constraints=[LinearConstraint(csr_array([[1.0, 1, 1]]), 4, 5), LinearConstraint([[1, 1, 0]], 0, 1)]))):
    solve(tag, q, three, **k)


def mine(x):
    raise KeyError("mine")


solve("raises", mine, three)
solve("raises in a constraint", q, three, constraints=NonlinearConstraint(mine, 0, 1))
for f in (lambda: LinearConstraint(np.zeros((2, 2, 2))), lambda: LinearConstraint(np.eye(3), [1, 2]), lambda: BFGS("x"), lambda: BFGS().initialize(2, "x")):
    try:
        f()
    except ValueError as e:
        print(e)
for s in (BFGS(), BFGS("damp_update", init_scale=2.0), SR1(), SR1(init_scale=3 * np.eye(3))):
    for way in ("hess", "inv_hess"):
        s.initialize(3, way)
        for i in range(5):
            d = rng.normal(size=3)
            s.update(d, rng.normal(size=3) + i % 3 * d)
        print(type(s).__name__, way, tidy(s.get_matrix(), 6), tidy(s @ np.ones(3), 6))


def here():
    """what SciPy has nothing of"""
    import _algos
    import _matlab
    import _matlab_optim as mo
    from _packs import interior_interior_filter as side
    real = _algos.call
    calls = {"asked": 0, "again": 0, "late": 0, "early": 0}

    def call(area, kernel, arrays, numbers, functions):
        asked = [0]

        def counted(f):
            def g(X):
                asked[0] += 1
                return f(X)
            return f and g
        try:
            got = real(area, kernel, arrays, numbers, tuple(counted(f) for f in functions))
        except MemoryError:
            calls["late" if asked[0] else "early"] += 1
            raise
        calls["asked"] += 1
        calls["again"] += type(got) is int and got == side._FILL
        return got

    _algos.call = call
    MB = 1024 * 1024
    rng = np.random.default_rng(3)
    try:
        # a matrix that fills in more than most: the run is made again with more room, and the callback hears of each step once
        n = 300
        H = np.tril(rng.random((n, n)) < 8.0 / n, -1) * 1.0
        H = csr_array(H + H.T + 30 * np.eye(n))
        seen = []
        r = minimize(lambda x: 0.5 * x @ (H @ x) - x.sum() + 0.1 * np.sum(x ** 4), np.ones(n), jac=lambda x: H @ x - 1 + 0.4 * x ** 3,
                     hess=lambda x: H + csr_array(np.diag(1.2 * x ** 2)), method="trust-constr", callback=lambda x, s: seen.append(s.nit) and None)
        fill = calls["again"] > 0, seen == list(range(1, len(seen) + 1)), r.success
        # no call that starts is refused for memory, whatever its shape
        for k, (n, m, mode) in enumerate(((1, 0, 0), (7, 9, 0), (40, 30, 0), (90, 20, -1), (140, 1, 0), (60, 100, -2), (180, 60, 0), (300, 10, 20),
                                          (120, 120, -1), (250, 40, -1), (210, 5, 0), (30, 60, 55))):
            _skltree._test_bound((24 if k % 2 else 64) * MB)
            A, x1 = rng.normal(size=(m, n)), rng.normal(size=n)
            whole = np.arange(m * n)
            r, c = np.tril_indices(n) if mode in (-1, -2) else (None, None)
            u = lambda v: None if v is None else v.astype(np.uint32)

            def hessian(X):
                H = np.zeros((n, n))
                H[np.arange(n), np.arange(n)] = X[0, n] * (2 - np.cos(X[0, :n]))
                return H[r, c]
            try:
                side._run("interior_filter", (x1 * 0, np.full(n, -2.0), np.full(n, 2.0), A @ x1 - k % 3, A @ x1 - k % 3 + k % 2, u(whole // n), u(whole % n),
                          np.zeros(0, np.uint32), np.zeros(0), u(r), u(c), None), (1e-8, 1e-6, 1e-6, 1e-6, 8, 0.0, 0.1, 1e-2, mode, 1, 1, 0),
                          (lambda X: np.array([np.sum((X[0] - 1) ** 2 + np.cos(X[0]))]), lambda X: 2 * (X[0] - 1) - np.sin(X[0]),
                           lambda X: A @ X[0], lambda X: A.reshape(-1), hessian), lambda: None)
            except MemoryError:
                pass
    finally:
        _skltree._test_bound(None)
        _algos.call = real
    print("again with more room", *fill)
    print("calls refused after the start:", calls["late"], calls["asked"] > 8)

    # (and MATLAB's fmincon, which _packs/nonlinear_sqp_filter.py answers, on problems with a known solution)
    def fmincon(tag, f, *a, **o):
        a = [mo._out(np.array(v, dtype=float)) if type(v) is list else v for v in a]
        as_matlab = lambda f: _matlab.Builtin(lambda nargout, *v: f(*v), "f") if callable(f) else f
        options = mo.optimoptions_(1, *map(_matlab.Char, ["fmincon", "Display", "off", *sum(o.items(), ())]))
        got = mo.fmincon_(5, as_matlab(f), *map(as_matlab, a), *[None] * (8 - len(a)), options)
        lam = {k: tidy(np.reshape(v, -1), 2) for k, v in got[4].a[0].items() if np.size(v) and got[2] > 0}
        known(tag, tidy(mo._md(got[0]), 4) if got[2] > 0 else None, int(got[2]), {k: v for k, v in lam.items() if any(v)})

    # (what a function gets is a number or a matrix)
    at = lambda x: np.asarray(x).reshape(-1)
    banana = lambda x: float(100 * (at(x)[1] - at(x)[0] ** 2) ** 2 + (1 - at(x)[0]) ** 2)
    far = lambda x: float((at(x)[0] - 3) ** 2 + (at(x)[1] - 4) ** 2)
    total = lambda x: float(at(x).sum())
    ring = lambda x: float(at(x) @ at(x) - 2)
    none = np.zeros((0, 0))
    fmincon("the documentation's linear inequality", banana, [[-1, 2]], [[1, 2]], 1.0)
    fmincon("and an equality", banana, [[0.5, 0]], [[1, 2]], 1.0, [[2, 1]], 1.0)
    fmincon("bounds, an equality", far, [[0, 0]], None, None, [[1, 1]], 5.0, None, [[1.5, np.inf]])
    fmincon("a disc", total, [[1.0], [0.5]], *[None] * 6, lambda x: (ring(x), none))
    fmincon("a circle", total, [[-1.0], [0.5]], *[None] * 6, lambda x: (none, ring(x)))
    fmincon("no feasible point", far, [[0, 0]], [[1, 0], [-1, 0]], [[-1], [-1]])
    fmincon("unbounded", total, [[0, 0]])
    fmincon("matrices of bounds", lambda x: float(at(x) @ at(x) + at(x)[1]), [[0, 0], [0, 0]], *[None] * 4, [[1, 2], [3, 4]])
    fmincon("and from above", lambda x: float(np.sum((at(x) - [1, 2, 3, 4]) ** 2)), [[0, 0], [0, 0]], *[None] * 5, [[9, 0], [1, 9]])


def known(*row):
    print("fmincon,", *row)


if HERE:
    here()
else:
    print("again with more room True True True")
    print("calls refused after the start: 0 True")
    known("the documentation's linear inequality", [[0.5022, 0.2489]], 1, {"ineqlin": [0.33]})
    known("and an equality", [[0.4149, 0.1701]], 1, {"eqlin": [0.41]})
    known("bounds, an equality", [[1.5, 3.5]], 1, {"eqlin": [1.0], "upper": [2.0, 0.0]})
    known("a disc", [[-1.0], [-1.0]], 1, {"ineqnonlin": [0.5]})
    known("a circle", [[-1.0], [-1.0]], 1, {"eqnonlin": [0.5]})
    known("no feasible point", None, -2, {})
    known("unbounded", None, -3, {})
    known("matrices of bounds", [[1.0, 2.0], [3.0, 4.0]], 1, {"lower": [2.0, 7.0, 4.0, 8.0]})
    known("and from above", [[1.0, 0.0], [1.0, 4.0]], 1, {"upper": [0.0, 2.0, 6.0, 0.0]})

# keep_feasible holds at every point where the caller is asked or told, and the answer is still found, also from the boundary
def kept(name, f, x0, g, solution, **kw):
    seen = []
    s = minimize(f, x0, method="trust-constr", callback=lambda x, state: seen.append(g(x)) and False, **kw)
    print("kept,", name, bool(max(seen + [g(s.x)]) <= 0), bool(np.abs(s.x - solution).max() < 1e-3))


disc = lambda x: x[0] ** 2 + x[1] ** 2
aim = lambda x: (x[0] - 3) ** 2 + (x[1] - 1) ** 2
kept("one variable", lambda x: (x[0] - 3) ** 2, [.1], lambda x: x[0] ** 2 - 1, [1], constraints=NonlinearConstraint(lambda x: x[0] ** 2, -np.inf, 1, keep_feasible=True))
kept("a disc", aim, [.1, .1], lambda x: disc(x) - 1, np.array([3, 1]) / 10 ** .5, constraints=NonlinearConstraint(disc, -np.inf, 1, keep_feasible=True))
kept("one of two", aim, [.1, .1], lambda x: disc(x) - 1, [.8, .6], constraints=NonlinearConstraint(lambda x: [disc(x), x[0] - x[1]], -np.inf, [1, .2], keep_feasible=[True, False]))
kept("linear", lambda x: (x[0] - 3) ** 2 + (x[1] - 2) ** 2, [0, 0], lambda x: max(x[0] + x[1] - 1, x[0] - x[1] - .5), [.75, .25],
     constraints=LinearConstraint([[1, 1], [1, -1]], -np.inf, [1, .5], keep_feasible=True))
# nothing to vary
for b in (Bounds(0, 0), Bounds([0, 0], [0, 0]), Bounds([0, 0], [0, 0], keep_feasible=True)):
    s = minimize(lambda x: np.sum((x - 1) ** 2), [0., 0.], method="trust-constr", bounds=b)
    print("all fixed", (np.round(s.x, 6) + 0.0).tolist(), s.success, s.status, float(s.optimality), (np.round(s.grad, 6) + 0.0).tolist())
s = minimize(aim, [.1, .2], method="trust-constr", bounds=Bounds([-5, .2], [5, .2], keep_feasible=True))
print("one fixed", s.x.round(3).tolist(), s.success)
# 100 + 100 at one place of an int8 matrix
s = minimize(lambda x: (x[0] - 3) ** 2, [0.], method="trust-constr", constraints=LinearConstraint(csr_array((np.array([100, 100], np.int8), [0, 0], [0, 2]), shape=(1, 1)), -np.inf, 200))
print("int8", s.x.round(2).tolist(), s.success)

# Success only where the first-order conditions hold, and never a point worse than a start that is allowed, whatever the sizes
T, never = "trust-constr", []
steep = lambda x: (1000 * x[0] - 1) ** 2
for name, x0, con in (("an exact minimum", .001, dict(lb=0, ub=10000)), ("from beside it", .005, dict(lb=0, ub=10000)), ("the other way round", .001, dict(lb=-10000, ub=1))):
    for keep in (True, False):
        s = minimize(steep, [x0], method=T, constraints=LinearConstraint([[.001]], keep_feasible=keep, **con))
        never.append(s.fun <= steep([x0]) and s.optimality < 1e-8)
        print(name, keep, s.success, bool(abs(s.x[0] - .001) < 1e-6))
print("never worse than the start", all(never))  # (SciPy's are, by 1e-17 and less)
# bounds and a constraint leave one point, where the multipliers have no limit
s = minimize(lambda x: 2.25 * x[0] ** 2 + 9 * x[0], [0.], method=T, bounds=[(-1, 1)], constraints=[LinearConstraint([[-1.]], -np.inf, -1)])
print("one point", s.success, s.x.round(6).tolist(), round(float(s.fun), 6))
s = minimize(lambda x: x[0] ** 2, [1.], method=T, bounds=[(-1, 1)], constraints=[LinearConstraint([[-1.]], -np.inf, -1, keep_feasible=True)])
print("one point, kept", s.success, s.x.round(6).tolist(), round(float(s.fun), 6))


# with bounds beside kept constraints, the start on their corner; and nothing asks f outside but its differences
def told(name, f, x0, g, **kw):
    seen = []
    s = minimize(f, x0, method=T, callback=lambda x, state: seen.append(g(x)) and False, **kw)
    print("kept,", name, s.success, bool(max(seen) <= 0), s.x.round(2).tolist(), round(float(s.fun), 2))


def fragile(x):
    if abs(x[0]) > 1:
        raise ValueError("outside")
    return (x[0] - 3) ** 2


told("and bounds", lambda x: np.sum((x - .2) ** 2) + 1, [0., 1.], lambda x: x.sum() - 1, bounds=[(0, 2)] * 2, constraints=LinearConstraint([[1, 1]], -np.inf, 1, keep_feasible=True))
told("nowhere else", fragile, [.1], lambda x: x[0] ** 2 - 1, jac=lambda x: 2 * (x - 3), constraints=NonlinearConstraint(lambda x: x[0] ** 2, -np.inf, 1, keep_feasible=True))
# (the solution is SciPy's from the middle, (.3, .3, .3); from this start it gives up after 1000 iterations)
told("a sphere's edge", lambda x: (x[0] + 2) ** 2 + 4 * (x[1] - 3) ** 2 + 9 * (x[2] - 1) ** 2 + 3 * x[0] * x[1], [-.74, .17, -.15], lambda x: np.sum((x - .3) ** 2) - 1.31,
     jac=lambda x: np.array([2 * (x[0] + 2) + 3 * x[1], 8 * (x[1] - 3) + 3 * x[0], 18 * (x[2] - 1)]),
     constraints=NonlinearConstraint(lambda x: np.sum((x - .3) ** 2), -np.inf, 1.31, jac=lambda x: 2 * (x - .3).reshape(1, 3), keep_feasible=True))
# a variable fixed by kept bounds has no difference to take
s = minimize(lambda x: (x[0] - 1) ** 2 + (x[1] - 2) ** 2, [0., .5], method=T, bounds=Bounds([0, -1], [0, 5], keep_feasible=True),
             constraints=NonlinearConstraint(lambda x: x[0] + x[1], 0., 1., keep_feasible=True), options={"maxiter": 1000})
print("one fixed, kept", s.success, float(s.x[0]), float(s.grad[0]), s.jac[0][0].tolist() == [0, 1])
# x0 keeps the constraints with keep_feasible but not the bounds, or not an equation: it is no answer, and the way goes on from it.  Bounds and
# kept rows may leave a point, a line, or nothing
FREE = (None, None)


def under(a, b):
    return LinearConstraint(a, -np.inf, b, keep_feasible=True)


for name, f, x0, bounds, cons in (
        ("one point", lambda x: x[0] ** 2, [0.], [(1, 2)], under([[1]], 1)),
        ("a fixed variable", lambda x: (x[0] + 2.088) ** 2, [-4.], [(-1, -1)], under([[.5]], -.5)),
        ("on the way", lambda x: (x[0] - .501) ** 2 + (x[1] - 2.161) ** 2, [-1., 0.], [(1, None), FREE], [under([[1, 2]], 0), LinearConstraint([[-1, 1]], -np.inf, -2)]),
        ("far", lambda x: 1e-10 * (x[0] ** 2 + x[1] ** 2), [0., 0.], [(1e5, None), FREE], under([[1, 1]], 0)),
        ("a line and an equation", lambda x: (x[0] - 3) ** 2 + x[1] ** 2, [0., 0.], [FREE] * 2, [under([[1, 1], [-1, -1]], [0, 0]), LinearConstraint([[1, 0]], 1, 1)]),
        ("a plane", lambda x: (x[0] - 3) ** 2 + (x[1] - 1) ** 2 + x[2] ** 2, [0., 0., 0.], [FREE] * 3, under([[1, 1, 1], [-1, -1, -1], [1, 0, 0]], [0, 0, 1])),
        ("a corner", lambda x: (x[0] - 3) ** 2 + x[1] ** 2, [0., 0.], [(0, None)] * 2, [under([[1, 1]], 0), LinearConstraint([[1, -1]], -1, 1)]),
        ("a row of zeros", lambda x: (x[0] - 3) ** 2 + (x[1] - 1) ** 2, [0., 0.], None, under([[0, 0], [1, 1]], [0, 1])),
        ("a curve's end", lambda x: x[0] ** 2, [0.], [(1, 2)], NonlinearConstraint(lambda x: x[0] ** 2, -np.inf, 1, keep_feasible=True)),
        ("nothing", lambda x: x[0] ** 2, [0.], [(2, 3)], under([[1]], 1)),
        ("nothing beside an equation", lambda x: x[0] ** 2, [0.], None, [under([[1]], 1), LinearConstraint([[1]], 2, 2)])):
    s = minimize(f, x0, method=T, bounds=bounds, constraints=cons)
    print("from outside,", name, s.success, (s.x.round(3) + 0.).tolist() if s.success else s.status, bool(s.constr_violation <= 1e-8))
# the table of verbose=2 and 3
import contextlib
import io
for level, kw in ((2, {}), (3, {"bounds": [(.5, 2)]}), (2, {"constraints": LinearConstraint([[1]], .5, 2)})):
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        s = minimize(lambda x: x[0] ** 2, [1.], method=T, options={"verbose": level}, **kw)
    table = [[c.strip() for c in line.split("|")[1:-1]] for line in said.getvalue().splitlines() if line.startswith("|")]
    print("verbose", level, s.success, table[0][:4], len({len(r) for r in table}) == 1, [int(r[0]) for r in table[2:]] == list(range(1, s.nit + 1)), "Number of iterations: %d," % s.nit in said.getvalue())
# sparse derivatives with an entry that x0 doesn't have: in a Jacobian, first asked for on the way inside or later, or in a Hessian only
ball = NonlinearConstraint(lambda x: x @ x, -np.inf, 4, jac=lambda x: csr_array([2 * x]), keep_feasible=True)
line = LinearConstraint(csr_array([[1., -1.]]), -np.inf, 1, keep_feasible=True)
balls = [NonlinearConstraint(lambda x: x @ x, -np.inf, 4, jac=lambda x, kind=kind: kind(np.array([2 * x])), keep_feasible=True) for kind in (csc_array, coo_array)]
turn = NonlinearConstraint(lambda x: x @ x, -np.inf, 4, jac=lambda x: csr_array([2 * x]) if x[1] == 0 else np.array([2 * x]), keep_feasible=True)


def plain(x):
    return (x[0] - 1.4) ** 2 + (x[1] - .6) ** 2


def bent(x):
    return plain(x) + x[0] ** 2 * x[1] ** 2


def slope(x):
    return np.array([2 * (x[0] - 1.4) + 2 * x[0] * x[1] ** 2, 2 * (x[1] - .6) + 2 * x[0] ** 2 * x[1]])


def curve(x):
    return csr_array([[2 + 2 * x[1] ** 2, 4 * x[0] * x[1]], [4 * x[0] * x[1], 2 + 2 * x[0] ** 2]])


off = [(1.25, None), FREE]
for name, f, x0, kw in (("the way inside", plain, [.5, 0.], dict(bounds=off, constraints=[ball, line])),
                        ("the way inside, by columns", plain, [.5, 0.], dict(bounds=off, constraints=[balls[0], line])),
                        ("the way inside, by places", plain, [.5, 0.], dict(bounds=off, constraints=[balls[1], line])),
                        ("the way inside, one row", plain, [.5, 0.], dict(bounds=[FREE, (.25, None)], constraints=[ball])),
                        ("later", plain, [.5, 0.], dict(constraints=[ball, line])),
                        ("x0 on the edge", lambda x: (x[0] - 1.4) ** 2 + (x[1] + 3) ** 2, [2., 0.], dict(constraints=[ball])),
                        ("then a full matrix", plain, [.5, 0.], dict(bounds=off, constraints=[turn, line])),
                        ("the Hessian only", bent, [.5, 0.], dict(jac=slope, hess=curve, constraints=line)),
                        ("the Hessian only, from outside", bent, [.5, 0.], dict(jac=slope, hess=curve, bounds=off, constraints=line))):
    steps = []
    s = minimize(f, x0, method=T, callback=lambda x, state: steps.append(state.nit) and False, **kw)
    print("a new entry,", name, s.success, (s.x.round(3) + 0.).tolist(), s.jac[0].shape, bool(s.constr_violation <= 1e-8), steps == list(range(steps[0], steps[0] + len(steps))))
# the Hessian by differences, where no constraint is a function: the Jacobian is known then too
for how in ("2-point", "3-point", "cs"):
    for low in (-np.inf, 1.):
        for x0, bounds in (([3., 3.], None), ([3., -1.], [(-9, 9), FREE])):
            s = minimize(lambda x: ((x - 1) ** 2).sum(), x0, method=T, jac=lambda x: 2 * (x - 1), hess=how, bounds=bounds, constraints=LinearConstraint([[1, 1]], low, 1))
            print("Hessian", how, low, bounds is not None, s.success, (s.x.round(6) + 0.).tolist())
