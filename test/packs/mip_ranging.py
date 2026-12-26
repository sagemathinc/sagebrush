# linprog's sixth output, sensitivity (engine/algo-mip-ranging, lib/_matlab_optim.py), against the ranging of HiGHS, the
# solver inside SciPy 1.18.1: run by CPython this program asks HiGHS, and that output is mip_ranging.expected.  Lines that
# begin with "=" have their answers written here: MathWorks' example, worked out by hand, or a promise about the program.
import random
import numpy as np

try:
    import _matlab as m, _matlab_optim as optim
    HERE = True
except ImportError:
    HERE = False
INF = float("inf")
NAMES = ["ObjectiveCoefficient", "LowerBound", "UpperBound", "InequalityLHS", "InequalityRHS", "EqualityRHS"]


def matlab(f, A, b, Aeq, beq, lb, ub, nargout=6):
    n = len(f)
    box = lambda v, shape: optim._out(np.array(v, float).reshape(shape)) if len(v) else m._empty_double()
    quiet = optim.OptimOptions("linprog")
    quiet.mset("Display", m.Char("off"))
    return optim.linprog_(nargout, box(f, (n, 1)), box(A, (-1, n)), box(b, (-1, 1)), box(Aeq, (-1, n)), box(beq, (-1, 1)),
                          box(lb, (n, 1)), box(ub, (n, 1)), quiet)


def ours(*p):
    s = matlab(*p)[5]
    return {k: np.column_stack([optim._md(v).reshape(-1) for v in s.mget(k).a[0].values()]) for k in NAMES}


def highs(f, A, b, Aeq, beq, lb, ub):
    from scipy.optimize._highspy import _core as H
    n, mi, me = len(f), len(b), len(beq)
    M = np.array(list(A) + list(Aeq), float).reshape((mi + me, n))
    lo, up = np.concatenate([lb, [-INF] * mi, beq]), np.concatenate([ub, b, beq])
    h, p = H._Highs(), H.HighsLp()
    h.setOptionValue("output_flag", False)
    h.setOptionValue("presolve", "off")
    p.num_col_, p.num_row_, p.col_cost_ = n, mi + me, np.array(f, float)
    p.col_lower_, p.col_upper_, p.row_lower_, p.row_upper_ = lo[:n], up[:n], lo[n:], up[n:]
    p.a_matrix_.format_ = H.MatrixFormat.kColwise
    at = M.T != 0
    p.a_matrix_.start_ = np.concatenate([[0], np.cumsum(at.sum(axis=1))])
    p.a_matrix_.index_, p.a_matrix_.value_ = np.nonzero(at)[1], M.T[at]
    h.passModel(p)
    h.run()
    r, sol, basis = h.getRanging()[1], h.getSolution(), h.getBasis()
    z = list(sol.col_value) + list(sol.row_value)
    d = list(sol.col_dual) + list(sol.row_dual)
    basic = [s == H.HighsBasisStatus.kBasic for s in list(basis.col_status) + list(basis.row_status)]
    f0 = h.getInfo().objective_function_value
    both = lambda a, b: [list(a.value_) + list(b.value_), list(a.objective_) + list(b.objective_)]
    lows, highs_ = both(r.col_bound_dn, r.row_bound_dn), both(r.col_bound_up, r.row_bound_up)
    inf = lambda x: x if abs(x) < 1e20 else INF * (1 if x > 0 else -1)

    def line(v, e, slope):  # (the value at an end; HiGHS gives none at an infinite one)
        return f0 if slope == 0 else INF * (1 if (slope > 0) == (e > 0) else -1) if abs(e) == INF else f0 + slope * (e - v)

    def row(v, a, b, slope):
        return [a, b, line(v, a, slope), line(v, b, slope), slope]

    def side(k, lower, equal=False):
        if equal or not basic[k] and lo[k] < up[k] and (d[k] > 0) == lower:
            a, b = inf(lows[0][k]), inf(highs_[0][k])
            return row(lo[k] if lower else up[k], a, b, d[k])
        return [-INF, z[k], f0, f0, 0.0] if lower else [z[k], INF, f0, f0, 0.0]

    costs = [row(f[j], inf(r.col_cost_dn.value_[j]), inf(r.col_cost_up.value_[j]), z[j]) for j in range(n)]
    rows = [costs, [side(j, True) for j in range(n)], [side(j, False) for j in range(n)], [side(n + i, True) for i in range(mi)],
            [side(n + i, False) for i in range(mi)], [side(n + mi + i, True, True) for i in range(me)]]
    return dict(zip(NAMES, (np.array(t).reshape((-1, 5)) for t in rows)))


def show(tag, tables):
    for k in NAMES:
        for i, t in enumerate(tables[k].tolist()):
            print(tag, k, i + 1, " ".join("%.5g" % (0.0 if abs(x) < 1e-11 else x) for x in t))


def by_hand(tag, got, want):
    if HERE:
        got = got()
        got = got if type(got) is str else {k: np.round(got[k], 9).tolist() for k in want}
        if got != want:
            print(tag, got)
    print("=", tag, "as it should be")


answers = ours if HERE else highs
rng = random.Random(3)
for case in range(24):
    n, mi, me = rng.randint(1, 5), rng.randint(1, 5), rng.choice([0, 0, 1, 2])
    me = min(me, n - 1)
    x = [rng.uniform(-3, 3) for _ in range(n)]
    draw = lambda: [rng.gauss(0, 2) if rng.random() < 0.8 else 0.0 for _ in range(n)]
    A, Aeq = [draw() for _ in range(mi)], [[rng.gauss(0, 2) for _ in range(n)] for _ in range(me)]
    dot = lambda a: sum(p * q for p, q in zip(a, x))
    b = [dot(a) + rng.uniform(0.1, 3) if rng.random() < 0.9 else INF for a in A]
    lb = [v - rng.uniform(0.1, 4) for v in x]
    ub = [v + rng.uniform(0.1, 4) if rng.random() < 0.8 else INF for v in x]
    f = [rng.uniform(0.1, 3) * (1 if u == INF else rng.choice([-1, 1])) for u in ub]
    # (a variable with only an upper bound)
    if rng.random() < 0.3 and ub[0] < INF:
        lb[0], f[0] = -INF, -abs(f[0])
    p = (f, A, b, Aeq, [dot(a) for a in Aeq], lb, ub)
    show(case, answers(*p))

E0 = [[-INF, 1, -INF, -3, 7], [-INF, 1, -INF, -4, 10]]
by_hand("MathWorks' example", lambda: ours([-2, -1], [[-1, -1], [1, -0.5], [-1, 1]], [INF, 2, 3], [], [], [0, 0], []), {
    "ObjectiveCoefficient": E0, "LowerBound": [[-INF, 7, -24, -24, 0], [-INF, 10, -24, -24, 0]],
    "InequalityLHS": [[-INF, -17, -24, -24, 0], [-INF, 2, -24, -24, 0], [-INF, 3, -24, -24, 0]],
    "InequalityRHS": [[-17, INF, -24, -24, 0], [-1.5, INF, -3, -INF, -6], [-2, INF, -4, -INF, -4]]})
# min x1 + 2 x2, x1 + x2 = 1 twice (once doubled), x >= 0: neither right side can move alone
by_hand("an equation that says nothing new", lambda: ours([1, 2], [], [], [[1, 1], [2, 2]], [1, 2], [0, 0], []), {
    "ObjectiveCoefficient": [[-INF, 2, -INF, 2, 1], [1, INF, 1, 1, 0]], "EqualityRHS": [[1, 1, 1, 1, 1], [2, 2, 1, 1, 0]]})
# min x2, x2 >= 1, x1 in no constraint: any change of its cost leaves no optimum
by_hand("a free variable at 0", lambda: ours([0, 1], [], [], [], [], [-INF, 1], []), {
    "ObjectiveCoefficient": [[0, 0, 1, 1, 0], [0, INF, 0, INF, 1]], "LowerBound": [[-INF, 0, 1, 1, 0], [-INF, INF, -INF, INF, 1]]})
# min x1 + x2, x2 = 3 by its bounds: a bound can't pass the other one
by_hand("equal bounds", lambda: ours([1, 1], [], [], [], [], [0, 3], [5, 3]), {
    "LowerBound": [[-INF, 5, -INF, 8, 1], [-INF, 3, -INF, 3, 1]], "UpperBound": [[0, INF, 3, 3, 0], [3, INF, 3, 3, 0]]})
# bounds beyond 1e6 are rows of the solver's program: active there, and not
by_hand("bounds far out", lambda: ours([-1, 1], [], [], [], [], [-3e6, -2e6], [4e6, 5e6]), {
    "LowerBound": [[-INF, 4e6, -6e6, -6e6, 0], [-INF, 5e6, -INF, 1e6, 1]], "UpperBound": [[-3e6, INF, 1e6, -INF, -1], [-2e6, INF, -6e6, -6e6, 0]]})


def said(f):
    try:
        f()
    except Exception as e:
        return str(e)


# (the solver was not seen to end so: x1 = z1 - z2 at 0, with bounds that are rows, both slacks basic)
by_hand("a point that is no vertex is refused", lambda: said(lambda: optim._sensitivity(
    np.zeros(1), np.zeros((0, 1)), np.zeros(0), np.zeros((0, 1)), np.zeros(0), np.array([-1e7]), np.array([1e7]),
    [[(0, 1.0), (0, -1.0)], np.zeros(1), [(0, 1.0), (0, -1.0)], [2, 3]])),
        "linprog: no sensitivity for this problem: the point found is not a vertex: variable 1 is at none of its bounds.")
by_hand("a property can't be set", lambda: said(lambda: matlab([1], [], [], [], [], [0], [])[5].mset("lowerbound", 1.0)),
        "Unable to set the 'LowerBound' property of class 'SensitivityAnalysis' because it is read-only.")
by_hand("no solution, no sensitivity", lambda: repr([(r[2], m._numel(r[5])) for r in (
    matlab([1], [[1]], [-1], [], [], [0], []), matlab([-1], [], [], [], [], [0], []))]), "[(-2.0, 0), (-3.0, 0)]")


def notes():
    # (1/3, 0.1: the vertex of three lines is one only up to rounding)
    heard, real = [], m.warning_
    m.warning_ = lambda msg, *a, **k: heard.append(msg)
    try:
        ours([-1, -1], [[0.1, 0.2], [0.3, 0.1], [0.4, 0.3]], [0.3, 0.4, 0.7], [], [], [0, 0], [])
        ours([-1, -1], [[1, 2], [3, 1], [4, 3]], [3, 4, 7], [], [], [0, 0], [])
    finally:
        m.warning_ = real
    return repr(heard)


by_hand("where rounding may have decided it says so, else not", notes,
        repr(["linprog: rounding may have decided some of the limits in the sensitivity output."]))


def memory():
    import _algos, _skltree
    from _packs import mip_ranging as pack
    r, refused, answered = np.random.default_rng(0), 0, 0
    # (room for all ten to start: the memory of an instance given up stays charged)
    _skltree._test_bound(192 * 1024 * 1024)
    try:
        for n, k, rows in ((1, 1, 1), (300, 0, 0), (40, 40, 40), (120, 120, 120), (260, 260, 260), (30, 30, 3000), (2000, 10, 10), (150, 75, 150),
                           (260, 260, 261), (2, 2, 2)):
            A = r.normal(size=(rows, n))
            if rows == 261:  # (few entries, and the factors fill up)
                A *= r.random((rows, n)) < 0.03
                A[np.arange(n), np.arange(n)] = 1.0
            status = np.array([0] * k + [1] * (n - k) + [1] * k + [0] * (rows - k), np.uint8)
            z = r.normal(size=n)
            z = np.concatenate([z, A @ z])
            y = np.where(status[n:] == 0, 0.0, 1.0)
            c = (y @ A if rows else np.zeros(n)) + (status[:n] != 0)
            try:  # (a call that fails gives up its instance: the next one starts with nothing free)
                _algos.call("mip", "ranging", (), ())
            except SystemError:
                pass
            try:
                pack.ranges(c, A, np.where(status == 0, z - 1, z), z + 1, status, [0, 1, 2], [0, n - 1, n + rows - 1])
                answered += 1
            except MemoryError:
                refused += 1
    finally:
        _skltree._test_bound(None)
    return "%d answered, %d refused after the start" % (answered, refused)


by_hand("memory", memory, "10 answered, 0 refused after the start")
