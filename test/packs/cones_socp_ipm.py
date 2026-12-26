# MATLAB's coneprog (lib/_packs/cones_socp_ipm.py over engine/algo-cones-socp-ipm).  Where SciPy is and Sagebrush isn't, the
# same program solves the same problems with SciPy (HiGHS for linear programs, SLSQP for cones): that output, of SciPy
# 1.18.1 and NumPy 2.5.1, is cones_socp_ipm.expected.  Rows about words, forms and memory have no reference: there it prints what must hold.
import numpy as np

try:
    import _matlab as m
except ImportError:
    m = None
inf = float("inf")


def reference(f, cones=(), A=(), b=(), Aeq=(), beq=(), lb=(), ub=()):
    """flag, x, value, multipliers of the cones"""
    from scipy.optimize import linprog, minimize
    f, n = np.array(f, float), len(f)
    lo, hi = np.full(n, -inf), np.full(n, inf)
    lo[:len(lb)], hi[:len(ub)] = lb, ub
    if not cones:
        kept = np.array(b, float) < inf  # (HiGHS takes no right side of inf: no constraint)
        A, b = np.array(A, float)[kept], np.array(b, float)[kept]
        go = lambda c: linprog(c, *(np.array(v, float) if len(v) else None for v in (A, b, Aeq, beq)), np.c_[lo, hi], method="highs")
        r = go(f)
        if r.status == 0:
            return 1, r.x, r.fun, []
        return -3 if go(0 * f).status == 0 else -2, None, None, []
    side = [{"type": "ineq", "fun": lambda x, c=c: np.dot(c[2], x) - c[3] - np.sqrt(np.sum((np.dot(c[0], x) - c[1]) ** 2) + 1e-22)} for c in cones]
    if len(A):
        side.append({"type": "ineq", "fun": lambda x: np.array(b, float) - np.dot(A, x)})
    r = minimize(lambda x: f @ x, np.full(n, 0.5), jac=lambda x: f, method="SLSQP", bounds=np.c_[lo, hi], constraints=side, options={"ftol": 1e-15, "maxiter": 1000})
    # the multipliers: f + sum of l_i times the gradients of the constraints that hold with equality is 0
    grads = [np.array(c[0]).T @ (np.dot(c[0], r.x) - c[1]) / np.linalg.norm(np.dot(c[0], r.x) - c[1]) - c[2] for c in cones] + [np.array(a, float) for a in A]
    grads += [s * np.eye(n)[j] for j in range(n) for s, e in ((-1.0, lo), (1.0, hi)) if abs(r.x[j] - e[j]) < 1e-6]
    return 1, r.x, r.fun, np.linalg.lstsq(np.array(grads).T, -f, rcond=None)[0][:len(cones)]


if m:
    import _matlab_sparse
    B = m._B
    none = m._empty_double()

    def value(a):
        """a list, or a list of rows, as MATLAB's column or matrix"""
        a = np.array(a, float)
        return none if a.size == 0 else m._finish(np.ascontiguousarray(a.reshape((1, -1)) if a.ndim == 1 else a.T), "double")

    quiet = lambda *more: B["optimoptions"].call(1, [m.Char("coneprog"), m.Char("Display"), m.Char("off"), *more])
    cone = lambda A, b, d, gamma: B["secondordercone"].call(1, [value(A), value(b), value(d), gamma])
    column = lambda v: m._farr(v).reshape(-1)

    def call(f, cones=(), A=(), b=(), Aeq=(), beq=(), lb=(), ub=(), form=value, options=None):
        k = [B["secondordercone"].call(1, [form(c[0]), form(c[1]), form(c[2]), c[3]]) for c in cones]
        return B["coneprog"].call(5, [form(f), B["horzcat"].call(1, k) if k else none, *map(form, (A, b, Aeq, beq)), value(lb), value(ub), options or quiet()])

    def solve(*args, **more):
        x, fval, flag, out, lam = call(*args, **more)
        return int(flag), column(x) if flag == 1 else None, fval if flag == 1 else None, column(lam.a[0]["soc"]) if flag == 1 else []
else:
    solve = reference

show = lambda v, k=3: "[" + " ".join("%.*f" % (k, t + 0.0 if abs(t) > 0.5 * 10.0 ** -k else 0.0) for t in v) + "]"

# the examples of coneprog's page
half, z3 = 0.5, [0, 0, 0]
one = (np.diag([1, half, 0]), z3, [0, 0, 1], 0)
three = [(np.diag([0, half, half]), z3, [1, 0, 0], -1), (np.diag([3, 0, 1]), z3, [0, 1, 0], -1), (np.diag([1, 2, 0]), z3, [0, 0, 1], -1)]
examples = [dict(f=[-1, -2, 0], cones=[one], lb=[-inf, -inf, 0], ub=[inf, inf, 2]), dict(f=[-1, -2, -4], cones=three),
            dict(f=[-4, -9, -2], cones=[(np.diag([1, 4, 0]), z3, [0, 0, 1], 0)], A=[[1 / 4, 1 / 9, 1]], b=[5])]
for i, p in enumerate(examples):
    flag, x, fval, lam = solve(**p)
    print("example", i + 1, flag, show(x), "%.5f" % fval, "multipliers", show(lam, 3))

# linear programs, with every kind of constraint, and what has no solution
r = np.random.RandomState(5)
for i in range(24):
    n = 1 + i % 6
    A, b, f = r.randint(-9, 10, (i % 5, n)), r.randint(-3, 12, i % 5).astype(float), r.randint(-5, 6, n)
    if i % 5 == 4:
        b[0] = inf
    E = r.randint(-3, 4, (int(i % 7 == 6), n))
    lb, ub = np.where(r.rand(n) < 0.8, -1.0 * r.randint(0, 5, n), -inf), np.where(r.rand(n) < 0.8, 1.0 * r.randint(0, 5, n), inf)
    if i % 6 == 5:
        ub[0] = lb[0] = 1
    flag, x, fval, _ = solve(f, (), A, b, E, [1.0] * len(E), lb, ub)
    print("lp", i, flag, *(() if fval is None else ("%.5f" % (fval + 0.0 if abs(fval) > 1e-6 else 0.0),)))

if m:
    rows = []
    # no feasible point claimed where there is one far away, and the claim made where 1 in 1e9 decides
    n = 28
    chain = 2.0 * np.eye(n, k=-1) - np.eye(n)
    for f in (np.eye(n)[0], np.eye(n)[-1]):
        rows.append(solve(f, (), chain, [-1.0] + [0.0] * (n - 1))[0] in (1, -7, -10))
    rows.append(solve([1], (), [[1], [-1]], [1e9, -1e9 - 1])[0] == -2)
    far = np.zeros((2, 2))
    far[0, 0] = 1  # norm((x1, 3)) <= x1 + x2, x1 + x2 <= 2, and -x3 unbounded besides
    far = np.c_[far, [0, 0]]
    rows.append(solve([0, 0, -1], [(far, [0, 3], [1, 1, 0], 0)], [[1, 1, 0]], [2])[0] == -2)
    print("claims", rows)

    # the other forms of the same problem: sparse, single, rows, a cell array, a problem structure
    same = call(**examples[1])
    x0 = column(same[0])
    sparse = lambda a: B["sparse"].call(1, [value(a)])
    single = lambda a: B["single"].call(1, [value(a)])
    row = lambda a: B["transpose"].call(1, [value(a)]) if np.array(a, float).ndim == 1 else value(a)
    print("forms", [bool(np.array_equal(column(call(**examples[1], form=g)[0]), x0)) for g in (sparse, single, row)], end=" ")
    k = [cone(*c) for c in three]
    cell = lambda v: m.Cell(v, (1, len(v)))
    f = value(examples[1]["f"])
    problem = m._struct1({"f": f, "socConstraints": cell(k), "solver": m.Char("coneprog"), "options": quiet()})
    print([bool(np.array_equal(column(v), x0)) for v in (B["coneprog"].call(1, [f, cell(k), none, none, none, none, none, none, quiet()]), B["coneprog"].call(1, [problem]))])
    print("output", list(same[3].a[0]), list(same[4].a[0]))
    out = same[3].a[0]
    print("within", out["primalfeasibility"] < 1e-8, out["dualfeasibility"] < 1e-8, out["dualitygap"] < 1e-8)

    # f + A'*ineqlin + Aeq'*eqlin - lower + upper = 0, all but eqlin >= 0; x1 has equal bounds
    A, E, f = np.array([[1.0, 1, 1], [-1, 2, 0]]), np.array([[0.0, 1, -1]]), np.array([-2.0, -3, 1])
    x, _, flag, _, lam = call(f, (), A, [4, 5], E, [1], [1, -inf, 0], [1, 9, inf])
    l = {q: column(v) for q, v in lam.a[0].items()}
    print("signs", flag, show(column(x)), float(np.abs(f + A.T @ l["ineqlin"] + E.T @ l["eqlin"] - l["lower"] + l["upper"]).max()) < 1e-7,
          all((l[q] >= 0).all() for q in ("lower", "upper", "ineqlin")), [len(l[q]) for q in l])
    stopped = call(**examples[1], options=quiet(m.Char("MaxIterations"), 1.0))
    print("limit", stopped[2], stopped[3].a[0]["iterations"], column(stopped[0]).size)

    def says(f):
        try:
            f()
        except Exception as e:
            return m._message(e)

    for f in (lambda: call([1, 2], (), [[1, 2, 3]], [1]), lambda: call([1, 2], (), [[1, 2]], [1, 2]), lambda: call([1, float("nan")]),
              lambda: call([1, 2, 3], [([[1]], [0], [1], 0)]), lambda: cone([[1, 2]], [1, 2], [1, 2], 0), lambda: B["coneprog"].call(1, [none] * 10),
              lambda: call([1], options=quiet(m.Char("MaxTime"), 5.0))):
        print("says", says(f))

    # memory: at the least bound that admits it, a call runs to its end.  Each try has a new instance, as an idle one keeps the memory of
    # the call before: a call without arrays fails, its instance is given up, and what that held counts until the program ends
    import _algos, _skltree
    from _packs import cones_socp_ipm as side
    taken = []

    class Watched:
        call = staticmethod(lambda *a: (taken.append(a), _algos.call(*a))[1])

    def attempt(a, room):
        """0 refused, 1 run to its end, 2 refused after its start (its instance is given up)"""
        try:
            try:
                _algos.call("cones", "socp_plan", (), ())
            except SystemError:
                pass
            held, given_up = _algos._state()
            _skltree._test_bound(held + room)
            _algos.call(*a)
            return 1
        except MemoryError:
            return 2 * (_algos._state()[1] > given_up)
        finally:
            _skltree._test_bound(None)

    r, late, calls = np.random.RandomState(1), 0, 0
    for n, half, dims, per in ((1, 9000, [], 1), (300, 1, [2] * 1500, 2), (150, 160, [], 150), (20, 9, [6000], 2), (3000, 3000, [], 1), (300, 0, [500], 100),
                               (500, 400, [3] * 100, 2), (1500, 1800, [1] * 1500, 1), (1200, 2000, [], 4), (60, 7000, [], 3)):
        rows = half + sum(dims)
        i = np.repeat(np.arange(rows), per)
        j = (np.repeat(r.randint(0, n, rows), per) + np.tile(np.arange(per), rows)) % n
        if per == 4:  # (in no order: the factor fills in)
            i = np.unique(i * n + r.randint(0, n, i.size))
            i, j = i // n, i % n
        side._algos = Watched
        side.solve(r.rand(n), (i, j, r.rand(i.size)), r.rand(rows), dims, (np.zeros(0, int),) * 2 + (np.zeros(0),), np.zeros(0), 1, 1e-8, 1e-6)
        side._algos = _algos
        for a in taken:
            lo, hi = 1 << 20, 1 << 21
            while not attempt(a, hi):
                lo, hi = hi, 2 * hi
            while hi - lo > hi // 16:
                mid = (lo + hi) // 2
                lo, hi = (lo, mid) if attempt(a, mid) else (mid, hi)
            late += attempt(a, hi) == 2
            calls += 1
        taken.clear()
    print("memory:", calls, "calls, refused after the start:", late)
else:
    print("claims", [True] * 4)
    print("forms", [True] * 3, [True] * 2)
    print("output", ["iterations", "primalfeasibility", "dualfeasibility", "dualitygap", "algorithm", "linearsolver", "message"], ["lower", "upper", "ineqlin", "eqlin", "soc"])
    print("within True True True")
    _, x, _, _ = reference([-2, -3, 1], (), [[1, 1, 1], [-1, 2, 0]], [4, 5], [[0, 1, -1]], [1], [1, -inf, 0], [1, 9, inf])
    print("signs 1.0", show(x), True, True, [3, 3, 2, 1, 0])
    print("limit 0.0 1.0 3")
    for text in ("The number of columns in A must be the same as the number of elements of f.",
                 "The number of rows in A must be the same as the number of elements of b.",
                 "coneprog: f must not contain NaN.",
                 "coneprog: A and d of a second-order cone constraint must have as many columns and elements as f has elements (3); constraint 1 does not.",
                 "secondordercone: the number of elements of b must be the number of rows of A (1).",
                 "Too many input arguments.",
                 "coneprog: a finite MaxTime is not supported in Sagebrush (MaxIterations is)."):
        print("says", text)
    print("memory: 20 calls, refused after the start: 0")
