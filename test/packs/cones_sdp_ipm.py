# SemidefiniteProgram (engine/algo-cones-sdp-ipm).  Under CPython this program prints what NumPy, SciPy and closed forms say of the
# same problems: python3 test/packs/cones_sdp_ipm.py > test/packs/cones_sdp_ipm.expected
import math
import warnings
import numpy as np

try:
    import _algos
    from sage_all import QQ, RDF, RR, ZZ, identity_matrix, matrix
    from _sage_sdp import SDPSolverException, SemidefiniteProgram
except ImportError:
    _algos = None
    from scipy.linalg import eigh
    from scipy.optimize import linprog


def show(tag, *values):
    print(tag, *("%.6f" % (0.0 if abs(v) < 5e-7 else v) if isinstance(v, (float, np.floating)) else v for v in values))


def attempt(p):
    """the value, and "warned" if the solver could not confirm it; or the reason why there is none"""
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            return p.solve(), "warned" if w else "confirmed"
        except SDPSolverException as e:
            return (str(e),)


def symmetric(a):
    return a + a.T


rng = np.random.RandomState(4)

# the largest y with y A <= K: the least generalized eigenvalue; over several rings, and what the dual variable and the slack must meet
for k in range(12):
    n = 1 + k % 6
    K, g = symmetric(rng.randint(-5, 6, (n, n))), rng.randint(-2, 3, (n, n))
    A = g @ g.T + np.eye(n, dtype=int)
    if _algos is None:
        show(f"eigenvalue {k}", float(eigh(K, A, eigvals_only=True)[0]), "confirmed", True)
        continue
    ring = [ZZ, QQ, RR, RDF][k % 4]
    a, c = matrix(ring, A.tolist()), matrix(ring, K.tolist())
    p = SemidefiniteProgram()
    p.add_constraint(a * p[0] <= c if k % 3 else c >= p[0] * a)
    p.set_objective(p[0])
    v, how = attempt(p)
    X, S = p.dual_variable(0).numpy(), p.slack(0).numpy()
    good = abs((X * A).sum() - 1) < 1e-6 and abs((X * K).sum() - v) < 1e-5 and abs(K - v * A - S).max() < 1e-6 and min(np.linalg.eigvalsh(X)[0], np.linalg.eigvalsh(S)[0]) > -1e-9
    show(f"eigenvalue {k}", v, how, good)

# linear programs, with equations: values and the constraints' prices; one without a solution, one without a bound
for k in range(10):
    m, r = 2 + k % 3, 3 + k % 4
    A, x0, c = rng.randint(-4, 5, (r, m)), rng.randint(-3, 4, m), rng.randint(-4, 5, m)
    b, E = A @ x0 + rng.randint(0, 5, r), rng.randint(1, 4, m)
    if k == 8:
        b, A = np.append(b, -1), np.vstack([A, 0 * E])
    if k != 9:
        A, b = np.vstack([A, np.eye(m, dtype=int), -np.eye(m, dtype=int)]), np.concatenate([b, np.full(2 * m, 9)])
    else:
        A, b, c = -np.eye(m, dtype=int), np.full(m, 4), np.abs(c) + np.arange(1, m + 1) * E[::-1] * 9
    if _algos is None:
        q = linprog(-c, A_ub=A, b_ub=b, A_eq=E[None], b_eq=[E @ x0], bounds=(None, None)) if k % 2 == 0 else linprog(-c, A_ub=A, b_ub=b, bounds=(None, None))
        show(f"linear program {k}", *((-q.fun, True) if q.status == 0 else ({2: "no solution", 3: "unbounded"}[q.status],)))
        continue
    p = SemidefiniteProgram()
    f = lambda row: p.sum(int(t) * p[i] for i, t in enumerate(row))
    for row, h in zip(A, b):
        p.add_constraint(f(row) <= int(h))
    if k % 2 == 0:
        p.add_constraint(f(E) == int(E @ x0))
    p.set_objective(f(c))
    got = attempt(p)
    if len(got) == 1:
        show(f"linear program {k}", "unbounded" if got[0].startswith("the objective is unbounded") else "no solution" if got[0].startswith("the constraints have no") else got[0])
        continue
    price = np.array([p.dual_variable(i)[0, 0] for i in range(p.number_of_constraints())], dtype=float)
    rows, right = np.vstack([A, E, -E][:3 if k % 2 == 0 else 1]), np.append(b, [E @ x0, -E @ x0] if k % 2 == 0 else [])
    show(f"linear program {k}", got[0], bool(price.min() > -1e-9 and abs(price @ rows - c).max() < 1e-5 and abs(price @ right - got[0]) < 1e-5))


def program(tag, make, *want):
    """want: the value and how it ends, or the reason"""
    show(tag, *(want if _algos is None else attempt(make())))


def norm():
    p = SemidefiniteProgram(maximization=False)
    n, m = B.shape
    p.add_constraint(matrix(RDF, np.block([[np.zeros((n, n)), B], [B.T, np.zeros((m, m))]]).tolist()) <= identity_matrix(n + m) * p[0])
    p.set_objective(p[0])
    return p


B = rng.randint(-5, 6, (3, 5))
program("largest singular value", norm, float(np.linalg.svd(B)[1][0]), "confirmed")


def theta():
    p = SemidefiniteProgram(maximization=False)
    a = lambda i, j: matrix(ZZ, [[int({i, j} == {r, s}) for s in range(n)] for r in range(n)])
    p.add_constraint(identity_matrix(n) * p[-1] + p.sum(a(i, (i + 1) % n) * p[i] for i in range(n)) >= matrix(ZZ, [[1] * n] * n))
    p.set_objective(p[-1])
    return p


n = 7
program("Lovasz theta of the 7-gon", theta, n * math.cos(math.pi / n) / (1 + math.cos(math.pi / n)), "confirmed")


def manual(third):
    # (the examples of Sage's manual, and the values printed there)
    p = SemidefiniteProgram()
    p.set_objective(p[1] - p[0])
    p.add_constraint(matrix([[1, 2], [2, 3]]) * p[0] + matrix([[3, 4], [4, 5]]) * p[1] <= matrix([[5, 6], [6, 7]]))
    p.add_constraint(matrix([[1, 1], [1, 1]]) * p[0] + matrix([[2, 2], [2, 2]]) * p[1] <= matrix([[3, 3], [3, 3]]))
    if third:
        p.add_constraint(matrix([[1, 0], [0, 0]]) * p[0] + matrix([[0, 0], [0, 1]]) * p[1] >= 0)
    return p


def digits(tag, make, value, how, places):
    # (a program whose solutions have no interior: known to fewer digits, and that is said)
    got = (value, how) if _algos is None else attempt(make())
    show(tag, *((round(got[0], places), got[1]) if len(got) == 2 else got))


digits("the manual's first example", lambda: manual(True), 1.0, "warned", 4)
digits("without its third constraint", lambda: manual(False), 3.0, "warned", 5)


def far_apart(rows, costs, right, equal, *others):
    """maximize costs * p where the diagonal matrices with these rows are below, or equal to, the one of `right`"""
    def make():
        p = SemidefiniteProgram()
        d = lambda v: matrix(RDF, np.diag(np.array(v, float)).tolist())
        for rows_, right_, equal_ in ((rows, right, equal), *others):
            left = p.sum(d(v) * p[i] for i, v in enumerate(rows_))
            p.add_constraint(left == d(right_) if equal_ else left <= d(right_))
        p.set_objective(p.sum(c * p[i] for i, c in enumerate(costs)))
        return p
    return make


# Numbers of very different sizes.  Each equation, and each row of a constraint, must hold beside its own terms; and an objective that
# grows for ever, but so slowly that rounding could have made it, is no optimum.
none, shown = "the constraints have no solution", ", as far as the solver's tolerance shows"
unsure = ("rounding hides whether the objective is bounded: along a direction that the constraints leave free it is 0 but for the last digits "
          "of the numbers")
for big in (1e10, 1e17):
    program("x = %g, y = 1 and y = 2" % big, far_apart([[1, 0, 0], [0, 1, 1]], [0, 1], [big, 1, 2], True), none + ": the equations contradict each other")
    program("x = %g, y = 2" % big, far_apart([[1, 0, 0], [0, 1, 1]], [0, 1], [big, 2, 2], True), 2.0, "confirmed")
program("0 <= -1 beside x <= 1e10", far_apart([[1, 0]], [1], [1e10, -1], False), none + shown)
program("0 <= -1 beside x = 1e10", far_apart([[1, 0]], [1], [1e10, 0], True, ([[1, 0]], [1e10, -1], False)), none)
program("x <= 1e10, 2 <= y <= 1", far_apart([[1, 0, 0], [0, 1, -1]], [1, 0], [1e10, 1, -2], False), none + shown)
program("x - y = 1, slowly growing", far_apart([[1, 2], [-1, -2]], [10 ** 9, -999999999], [1, 2], True), unsure)
program("x - y <= 1, slowly growing", far_apart([[1, 2], [-1, -2]], [10 ** 9, -999999999], [1, 2], False), unsure)
program("x - y = 1, constant", far_apart([[1, 2], [-1, -2]], [10 ** 9, -10 ** 9], [1, 2], True), 1e9, "confirmed")
program("x - y <= 1, growing", far_apart([[1, 2], [-1, -2]], [3, -2], [1, 2], False), "the objective is unbounded, or the constraints have no solution")


a, b = [[2, 1], [1, 3]], [[1, 0], [0, 2]]


def with_two(f):
    def make():
        p = SemidefiniteProgram()
        f(p, matrix(ZZ, a), matrix(ZZ, b))
        return p
    return make


def an_equation(p, a, b):
    p.add_constraint(a * p[0] + b * p[1] == 2 * a + 5 * b)
    p.set_objective(p[0] + p[1] + 1)


def part_equation(p, a, b):
    p.add_constraint(p[0] - 2 * p[1] == 1)
    p.add_constraint(-1 <= a * p[0] <= 6)
    p.set_objective(p[1])


def dependent(p, a, b):
    p[9]  # (a variable that nothing uses)
    p.add_constraint(a * p[0] + 2 * a * p[1] <= 6)
    p.set_objective(p[0] + 2 * p[1])


def direction(p, a, b):
    dependent(p, a, b)
    p.set_objective(p[0])


def contradiction(p, a, b):
    p.add_constraint(p[0] == 1)
    p.add_constraint(b * p[0] == 2 * b)


def outside(p, a, b):
    p.add_constraint(p[0] == 1)
    p.add_constraint(b * p[0] <= 1)


def no_objective(p, a, b):
    p.add_constraint(a * p[0] + b * p[1] >= 1)


top = float(np.linalg.eigvalsh(np.array(a))[1])
program("an equation of matrices", with_two(an_equation), 8.0, "confirmed")
program("an equation and a matrix", with_two(part_equation), (6 / top - 1) / 2, "confirmed")
program("dependent matrices", with_two(dependent), 6 / top, "confirmed")
program("a free direction", with_two(direction), "the objective is unbounded, or the constraints have no solution")
program("contradiction", with_two(contradiction), "the constraints have no solution: the equations contradict each other")
program("a point outside", with_two(outside), "the constraints have no solution")
program("no objective", with_two(no_objective), 0.0, "confirmed")


def zero(side):
    def add(p, a, b):
        p.add_constraint(0 * a * p[0] <= side * b)
    return add


def nothing(p, a, b):
    p.add_constraint(matrix(RDF, 0, 0) * p[0] <= matrix(RDF, 0, 0))


def zero_beside(p, a, b):
    p.add_constraint(a * p[0] + 0 * b * p[1] <= 6)
    p.add_constraint(0 * a * p[0] + b * p[1] <= 4)
    p.set_objective(p[0] + p[1])


program("only zero matrices", with_two(zero(1)), 0.0, "confirmed")
program("and no solution", with_two(zero(-1)), "the constraints have no solution")
program("matrices of no rows", with_two(nothing), 0.0, "confirmed")
program("zero matrices beside others", with_two(zero_beside), 6 / top + 2, "confirmed")

# a call that starts is never refused memory halfway: under a bound of just what the kernel says it needs
late = 0
if _algos is not None:
    import _skltree

    def whole(a):
        return np.ascontiguousarray(a, dtype=np.uint32)

    # (each needs more than the one before, so that no memory of an earlier call helps)
    for sizes, diagonal, m in [([1], [0], 1), ([40], [0], 10), ([1] * 300, [1] * 300, 9), ([12] * 10, [0] * 10, 60), ([3000], [1], 40), ([2] * 500, [0] * 500, 30),
                               ([24], [0], 200), ([5] * 300, [0, 1] * 150, 60), ([90], [0], 40), ([170, 50], [0, 1], 5)]:
        sizes = np.array(sizes)
        at = np.repeat(np.arange(len(sizes)), sizes)
        i = np.concatenate([np.arange(n) for n in sizes])
        # C between I and 2 I, and A_k of ten elements each or one, in places that differ, with <A_k, I> = b_k
        put = {(0, block, col, col): 1 + rng.rand() for block, col in zip(at, i)}
        for k in range(m):
            for _ in range(10 if len(at) > 9 else 1):
                block = rng.randint(len(sizes))
                r, s = rng.randint(sizes[block], size=2)
                put[k + 1, block, max(r, s), r if diagonal[block] else min(r, s)] = rng.randn()
        put = {(k, t, c, r if not diagonal[t] else c): v for (k, t, c, r), v in put.items()}
        keys = sorted(put)
        where, value = np.array(keys), np.array([put[k] for k in keys])
        right = np.zeros(m)
        for (k, _, c, r), v in put.items():
            if k and c == r:
                right[k - 1] += v
        cells = [n if d else n * n for n, d in zip(sizes.tolist(), diagonal)]
        call = lambda: _algos.call("cones", "sdp-ipm", (whole(sizes), whole(diagonal), right, whole(where[:, 0]), whole(where[:, 1]), whole(where[:, 3]), whole(where[:, 2]), value),
                                   (m, sum(cells), max(cells), 1e-8, -1))
        # a refusal before the start says what the call needs, to 0.1 MB (more, once, if it gave an earlier call's memory back): with
        # that it runs.  One halfway asks for the next array only, again and again
        bound, refused, got = 1 << 21, 0, ()
        while not got and refused < 3:
            _skltree._test_bound(bound)
            try:
                got = call()
            except MemoryError as e:
                refused += 1
                says = str(e).split("needs about ")[1].split()
                bound = int(float(says[0]) * {"MB": 1e6, "GB": 1e9}[says[1].strip(",.")]) + 60000
            _skltree._test_bound(None)
        late += refused > 2
        assert refused > 2 or len(got) > 1 and got[0][0] == 0, (sizes[:3], m, got)
print("refused after the start:", late)
