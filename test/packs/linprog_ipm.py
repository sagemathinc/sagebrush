# scipy.optimize.linprog(method='highs-ipm') over the kernels of engine/algo-linprog-ipm and engine/algo-linprog-crossover, and with
# integrality, against SciPy 1.18.1, whose output is linprog_ipm.expected.  Programs with one solution: where there are several, SciPy's may be another.
import contextlib, io, random, warnings
import numpy as np
import scipy.sparse as sp
from scipy.optimize import linprog


def f(v):
    if v is None or isinstance(v, (bool, int, str)):
        return v
    if isinstance(v, float):
        return "%.6g" % (v + 0.0)
    return type(v).__name__, v.dtype.name, v.shape, " ".join("%.6g" % (t + 0.0 if abs(t) > 1e-9 else 0) for t in v.tolist())


def show(tag, *a, full=False, **k):
    k.setdefault("method", "highs-ipm")
    with warnings.catch_warnings(record=True) as said:
        warnings.simplefilter("always")
        try:
            r = linprog(*a, **k)
        except Exception as e:
            print(tag, type(e).__name__, str(e)[:150])
            return
    print(tag, f(r.x), f(r.fun), r.status, r.success, r.message.split("; primal_status")[0], *{w.category.__name__ for w in said})
    if full:
        print("  ", sorted(r.keys()), [type(r[k]).__name__ for k in sorted(r.keys())])
        for k in ("slack", "con"):
            print("  ", k, f(r[k]))
        for k in ("ineqlin", "eqlin", "lower", "upper"):
            print("  ", k, f(r[k].marginals), f(r[k].residual))


c, G, h = [-2.0, -3.0], np.array([[1, 0], [1, 2], [3, 1.0]]), np.array([6, 10, 15.0])
# (the example of SciPy's documentation of linprog, BSD-3-Clause)
show("SciPy's example", [-1, 4], [[-3, 1], [1, 2]], [6, 4], bounds=[(None, None), (-3, None)], full=True)
for method in ("highs", "highs-ds", "highs-ipm"):
    show(method, c, G, h, method=method, full=True)
locked = np.asfortranarray(G)
locked.flags.writeable = False
for tag, A in (("list", G.tolist()), ("int", G.astype(int)), ("float32", G.astype(np.float32)), ("locked", locked),
               ("strided", np.repeat(G, 2, 1)[:, ::2]), ("csr", sp.csr_array(G)), ("csc", sp.csc_matrix(G))):
    show(tag, c, A, h)
show("twice in one place", c, sp.coo_array(([1.0, 1, 1, 1, 3, 2], ([0, 0, 1, 1, 2, 2], [0, 0, 1, 1, 0, 1])), shape=(3, 2)), h)
show("equations, one of them twice", [1, 3, 0], [[1, -1, 0]], [2], [[1, 1, 1], [2, 2, 2], [0, 1, -1]], [6, 12, 1])
show("fixed, free and both bounds", [1, -2, 3, 1], [[1, 1, 1, 0]], [10], [[0, 0, 1, 1]], [-4], bounds=[(2, 2), (0, 3), (-1, None), (None, None)], full=True)
show("no rows", [1, -1], bounds=(0, 3), full=True)
show("infeasible", [1, 1], [[1, 1], [-1, -1]], [1, -3], full=True)
show("unbounded", [-1, -1], [[1, -1]], [1])
show("unbounded, but infeasible", [-1, -1, 0], [[1, -1, 0], [0, 0, 1], [0, 0, -1]], [1, 1, -3])
show("the same, the direction found first", [-4, -4, -2], [[-1, 1, 2], [2, -2, -2], [-3, 1, -2]], [-3, -4, -1])
show("reversed bounds", [1, 1], bounds=(3, 2))
show("a bound of infinity", [1, 1], bounds=(np.inf, None))
# infeasible by 4, which is little beside the first row's right side
show("beside a large number", [1, 1, 1], [[0, 1, 1], [0, -1, -1]], [1, -5], [[1, 0, 0]], [1e9])
# a multiplier that is small beside another, but not in its own column
A = [[-0.003644862824620915, 0.0004018971713229898, -0.0007293046398121206], [0, 0, -25.42462864848045],
     [140.42120774606792, -221.35782035446164, 0], [-2158.014081688407, 8.11163483694595, 0]]
b = [0.9927847640535921, -25.11048971986607, -161.80913927090438, -4299.804893702922]
E, e, k = [[0.004232261957800647, 0, 579.9821730115267], [0, 0, -0.31789930139372047]], [579.9906375354423, -0.31789930139372047], [5.9315468271103, 0.0005949409435159747, 1813.3818593197227]
r = linprog(k, A, b, E, e, method="highs-ipm")
left = k - np.array(A).T @ r.ineqlin.marginals - np.array(E).T @ r.eqlin.marginals - r.lower.marginals - r.upper.marginals
print("multipliers in different units", f(r.fun), bool(np.max(np.abs(left)) < 1e-6), bool(np.max(r.ineqlin.marginals) <= 1e-9))
for tag, a in (("empty", ([],)), ("nan", ([np.nan, 1],)), ("nan in A", (c, [[np.nan, 1]], [1])), ("shape of A", (c, [[1, 2, 3]], [1])),
               ("shape of b", (c, G, [1, 2])), ("infinite b", (c, [[1, 1]], [np.inf])), ("text", (["a", "b"],)), ("A alone", (c, G))):
    show(tag, *a)
for tag, a in (("three bounds", [(0, 1)] * 3), ("2 x n", [[0, 0, 0], [1, 1, 1]]), ("text", [("a", 1), (0, 1)]), ("None", None), ("a list", [1, 3])):
    show("bounds: " + tag, c + [1] if tag == "2 x n" else c, *((None, None) if tag == "2 x n" else (G, h)), bounds=a)
show("method", c, G, h, method="best")
show("callback", c, G, h, callback=print)
show("x0", c, G, h, x0=[0, 0])
show("integrality left out", c, G, h, method="highs-ds", integrality=1)
for options in (dict(foo=1), dict(presolve=False), dict(time_limit=1000), dict(presolve="x"), dict(ipm_optimality_tolerance=1e-14)):
    show(f"options {options}", c, G, h, options=options)

# an assignment: with these costs many permutations are optimal, and the solution must be one of them
n = 12
g = random.Random(1)
cost = np.array([[g.randrange(4) for _ in range(n)] for _ in range(n)])
rows = np.concatenate((np.repeat(np.arange(n), n), n + np.tile(np.arange(n), n)))
r = linprog(cost.ravel(), A_eq=sp.csr_array((np.ones(2 * n * n), (rows, np.tile(np.arange(n * n), 2))), shape=(2 * n, n * n)), b_eq=np.ones(2 * n), method="highs-ipm")
print("assignment", f(r.fun), sorted(np.unique(np.round(r.x, 12) + 0.0).tolist()), int(np.sum(r.x > 0.5)))
# many random ones: status, value, and the value again from the multipliers
line = []
for t in range(60):
    m, n = g.randrange(1, 7), g.randrange(1, 8)
    A = np.array([[g.randrange(-3, 5) for _ in range(n)] for _ in range(m)], float)
    b = A @ [g.randrange(4) for _ in range(n)] + [g.randrange(2) for _ in range(m)] if t % 5 else np.array([g.randrange(-9, 9) for _ in range(m)], float)
    r = linprog([g.randrange(-1, 5) for _ in range(n)], A, b, bounds=(0, 9) if t % 3 else (0, None), method="highs-ipm")
    dual = None if r.x is None else round(float(b @ r.ineqlin.marginals + (9 * np.sum(r.upper.marginals) if t % 3 else 0)), 6) + 0.0
    line.append((r.status, r.fun if r.x is None else round(r.fun, 6) + 0.0, dual))
print(line)

# with integers: the marginals are 0 there
c, G, h = [-4.0, -3.0], [[5, 3], [1, 2]], [22, 7.5]
for tag, k in (("whole", dict(integrality=1)), ("one of them", dict(integrality=[1, 0])), ("semi-continuous", dict(integrality=2, bounds=[(1, 3), (0, 4)])),
               ("not needed", dict(integrality=[0, 0])), ("infeasible", dict(integrality=1, A_eq=[[2, 2]], b_eq=[3])), ("two", dict(integrality=[1, 1, 1]))):
    try:
        r = linprog(c, G, h, **k)
        print("integers:", tag, f(r.x), f(r.fun), r.status, r.message.split(";")[0], f(r.slack), f(r.upper.marginals), r.get("mip_gap"))
    except ValueError:
        print("integers:", tag, "ValueError")

# many more, against the other method: feasible and infeasible, degenerate, with free variables, equations alone, rows in other units
wrong, seen = 0, set()
g = np.random.default_rng(8)
for t in range(300):
    m, n = int(g.integers(1, 25)), int(g.integers(1, 30))
    A = g.integers(-3, 4, (m, n)) * (g.random((m, n)) < 0.5) * 1.0
    b = A @ g.integers(0, 3, n) + g.integers(0, 2, m) if t % 4 else g.integers(-5, 9, m) * 1.0
    unit = 10.0 ** g.integers(-3, 4, m) if t % 7 == 0 else np.ones(m)
    A, b, k = A * unit[:, None], b * unit, int(g.integers(0, m + 1)) if t % 5 else 0
    q = dict(c=g.integers(-1 if t % 3 else 0, 5, n) * 1.0, A_ub=A[:k], b_ub=b[:k], A_eq=A[k:], b_eq=b[k:], bounds=((0, None), (0, 9), (None, None))[t % 3])
    r, s = (linprog(method=method, **q) for method in ("highs-ipm", "highs-ds"))
    seen.add(s.status)
    if r.status != s.status and {r.status, s.status} != {2, 4} or s.status == 0 and abs(r.fun - s.fun) > 1e-8 * (1 + abs(s.fun)):
        wrong += 1
    if r.status == 0:
        y = np.concatenate([r.ineqlin.marginals, r.eqlin.marginals])
        z = r.lower.marginals + r.upper.marginals
        wrong += bool(np.max(np.abs(q["c"] - A.T @ y - z)) > 1e-8 * (1 + np.max(np.abs(A).T @ np.abs(y))) or np.max(r.ineqlin.marginals, initial=0) > 1e-9
                      or np.max(np.abs(r.eqlin.residual), initial=0) > 1e-7 or np.min(r.ineqlin.residual, initial=0) < -1e-7)
print("against the dual simplex method:", wrong, sorted(seen))

# (Sagebrush only: under any bound on the memory a call is refused before it starts, or not at all; and which problems go this way)
late, ways, more = 0, "[False, True, False, False]", "True True True 3"
try:
    import _algos, _skltree
    from _packs import linprog_ipm as side
    _algos._state()
except ImportError:
    side = None
if side is not None:
    for m, n, per in ((1, 1, 1), (3, 60, 2), (60, 5, 3), (40, 40, 40), (90, 150, 3), (150, 90, 9), (2, 1500, 2), (200, 20, 60), (500, 300, 3), (501, 300, 4)):
        g = np.random.default_rng(m)
        cols = np.repeat(np.arange(n), min(m, per))
        rows = np.concatenate([g.permutation(m)[:per] for _ in range(n)])
        val = g.random(cols.size) - 0.3
        lo = np.bincount(rows, val, m)
        starts = np.concatenate(([0], np.cumsum(np.bincount(cols, minlength=n))))
        p = side._arrays((starts, rows, val), g.random(n), lo, lo + (g.random(m) < 0.5), np.zeros(n), np.full(n, np.inf))
        size = side.cost((starts, rows, val), *p[3:])[0]
        # (after one iteration there is no answer, so the auxiliary programs are run too)
        calls = [("ipm-cost", (m, n))] + [("ipm", (m, n, 1e-8, most, size if m > 500 else 0, False)) for most in (1, 200)]
        for name, numbers in calls:
            bound, done = 1.2e6, False
            while not done:
                _skltree._test_bound(int(bound))
                before = _algos._state()[1]
                try:
                    _algos.call("linprog", name, p, numbers)
                    done = True
                except MemoryError:
                    # (an instance given up in the middle of a call stays charged)
                    done = _algos._state()[1] > before
                    late += done
                    bound *= 1.4
            _skltree._test_bound(None)

    def program(A):
        m, n = A.shape
        return (A.indptr, A.indices, A.data), np.ones(n), np.ones(m), np.ones(m), np.zeros(n), np.full(n, np.inf)

    def band(m):
        i = np.repeat(np.arange(m), 10)
        return program(sp.csc_array((np.ones(i.size), (i, i + np.tile(np.arange(10), m))), shape=(m, m + 9)))

    # (few rows; a band, whose factor has no fill; a random matrix, whose factor is full; crossed sides, which no factor is made for)
    A, c, lo, hi, *ends = band(5000)
    ways = str([side.quicker(*q) for q in (band(4999), band(5000), program(sp.random_array((6000, 12000), density=5e-4, rng=1, format="csc")),
                                           (A, c, lo + 1, hi, *ends))])

    # (0.1 and 0.3 aren't those numbers in binary, so the multipliers (3, -1) prove it only for points that aren't too far away)
    q = dict(c=[1, 1], A_eq=[[0.1, 0.3], [0.3, 0.9]], b_eq=[1, 4], bounds=(None, None), method="highs-ipm")
    said = [linprog(**q).message, linprog(**dict(q, A_eq=[[1, 3], [3, 9]])).message]
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        linprog([-4, -3], G, h, method="highs-ipm", options={"disp": True})
    # (a basis whose factors need more room than there was at first, twice)
    kernel, rooms = side._algos, []

    class Full:
        @staticmethod
        def call(area, name, arrays, numbers, functions=()):
            rooms.append(numbers[5])
            return side._MORE if len(rooms) < 3 else kernel.call(area, name, arrays, numbers, functions)

    side._algos = Full
    m = 1000
    got = side.corner([*side._arrays(*band(m)), np.zeros(m + 9), np.zeros(m)])
    side._algos = kernel
    more = f"{'No feasible point has' in said[0] and 'No feasible point' not in said[1]} {out.getvalue().startswith('Interior point')} {type(got) is not int} {len(set(rooms))}"
print("refused after the start:", late)
print(ways)
print("a proof up to a distance, the method that ran, more room for the factors:", more)
