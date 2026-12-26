# scipy.optimize.quadratic_assignment (engine/algo-optimize-qap) against SciPy 1.18.1, whose output is the first part of
# optimize_qap.expected.  In the second part SciPy is wrong or refuses: there each row says whether the result is right
# by the definition.
import warnings
from itertools import combinations
import numpy as np
from scipy.optimize import quadratic_assignment


def show(tag, A, B, method="faq", **options):
    with warnings.catch_warnings(record=True) as said:
        warnings.simplefilter("always")
        try:
            r = quadratic_assignment(A, B, method, options)
        except Exception as e:
            print(tag, method, type(e).__name__, e)
            return
    print(tag, method, r.col_ind.tolist(), r.col_ind.dtype, ("" if isinstance(r.fun, complex) or r.fun >= 0 else "-") + "%.10g" % abs(r.fun), type(r.fun).__name__, repr(r.nit), list(r),
          *(f"{w.category.__name__}: {w.message}" for w in said))


# random problems without ties, every option; "2opt" on integers too
r = np.random.default_rng(20)
for k in range(90):
    n = int(r.integers(1, 14))
    A, B = r.random((n, n)), r.normal(size=(n, n))
    method = "2opt" if k % 2 else "faq"
    if k % 6 == 1:
        A, B = r.integers(0, 10, (n, n)), r.integers(-5, 5, (n, n)).tolist()
    if k % 5 == 0:
        A = A + A.T
    options = {"rng": k, "maximize": k % 3 == 0}
    s = int(r.integers(n)) if k % 4 > 1 else 0
    rows, cols = np.sort(r.permutation(n)[:s]), r.permutation(n)[:s]
    if s:
        options["partial_match"] = np.stack([rows, cols], 1)
    if method == "2opt" and k % 7 < 3:
        i, j = np.setdiff1d(np.arange(n), rows)[::2], np.setdiff1d(np.arange(n), cols)
        options["partial_guess"] = np.stack([i, j[-len(i):]], 1)
    if method == "faq":
        m = n - s
        options.update([{}, {"P0": "randomized"}, {"P0": np.eye(m) / 2 + 0.5 / m}, {"shuffle_input": True, "maxiter": 3},
                        {"P0": "randomized", "shuffle_input": True, "tol": 1e-4, "maxiter": 200}][k // 2 % 5])
    show(k, A, B, method, **options)

# the examples of the documentation, and the type of fun
A = np.array([[0, 80, 150, 170], [80, 0, 130, 100], [150, 130, 0, 120], [170, 100, 120, 0]])
B = np.array([[0, 5, 2, 7], [0, 0, 3, 8], [0, 0, 0, 3], [0, 0, 0, 0]])
for method in ("faq", "2opt", "FAQ"):
    for d in ("int64", "uint64", "int32", "float32", "bool", "complex128", "object"):
        show(d, A.astype(d), B.astype(d), method, rng=1)
    show("mixed", A, B.astype("uint64"), method, rng=1)
    show("0", np.empty((0, 0)), np.empty((0, 0)), method)
    show("1", 3, [[4]], method)
    X, Y = np.zeros((8, 12)), B.astype(float)
    X[::2, ::3], Y.flags.writeable = A, False
    show("views", X[::2, ::3], Y, method, rng=1)
    show("fortran", np.asfortranarray(A + 0.5), B.T, method, rng=1)
    show("all matched", A, B, method, partial_match=[[0, 1], [1, 2], [2, 0], [3, 3]])
    X = A.astype(float)
    X[0, 1] = np.inf
    show("inf, matched", X, B + 1, method, rng=1, partial_match=[[0, 0], [1, 1]])
    X[0, 1] = np.nan
    show("nan", X, B, method, rng=1)
show("inf", [[np.inf, 1.0], [2, 3]], [[1, 2], [3, 4]], "2opt", rng=1)

# wrong arguments
for a, b in (([], []), ([[1, 2]], B), (A, [[1, 2]]), (A, B[:3, :3]), (np.zeros((2, 2, 2)),) * 2, ([[1, 2], [3]], B)):
    show("shape", a, b)
for method, name in (("faq", "partial_match"), ("2opt", "partial_match"), ("2opt", "partial_guess")):
    for pairs in ([], [[0, 1, 2]], [[-1, 0]], [[4, 0]], [[0, 1], [0, 2]], [[1, 0], [2, 0]], [[0, 1]] * 5, "ab", 5):
        show(name, A, B, method, **{name: pairs})
for option in ({"maxiter": 0}, {"maxiter": 2.5}, {"maxiter": "3"}, {"tol": 0}, {"tol": "a"}, {"P0": "x"}, {"P0": np.eye(3)}, {"P0": None},
               {"P0": np.ones((4, 4))}, {"P0": -np.eye(4)}, {"P0": np.full((4, 4), np.nan)}, {"rng": -1}, {"maximize": np.array([1, 0])},
               {"foo": 1, "bar": 2}, {"maxiter": 10 ** 30}, {"tol": np.inf}, {"P0": "randomized", "rng": 1, "partial_match": A[:0, :2]}):
    show(list(option), A, B, **option)
show("unknown", A, B, "2opt", rng=1, maxiter=3)
try:
    quadratic_assignment(A, B, "x")
except ValueError as e:
    print(str(e)[:30])


def value(A, B, p):
    n = range(len(p))
    return sum(int(A[i, j]) * int(B[p[i], p[j]]) for i in n for j in n)


print("right by the definition")


def check(tag, A, B, method, **options):
    try:
        r = quadratic_assignment(A, B, method, options)
    except Exception as e:
        print(tag, method, type(e).__name__, e)
        return
    p = r.col_ind.tolist()
    right = sorted(p) == list(range(len(p))) and all(p[i] == j for i, j in options.get("partial_match", []))
    v = value(A, B, p)
    right = right and r.fun == v
    if method == "2opt":  # (no exchange of two free nodes is better)
        free = [i for i in range(len(p)) if i not in [i for i, _ in options.get("partial_match", [])]]
        for i, j in combinations(free, 2):
            q = p[:]
            q[i], q[j] = q[j], q[i]
            right = right and value(A, B, q) >= v
    print(tag, method, right, type(r.fun).__name__)


for method in ("faq", "2opt"):
    check("bytes", A.astype(np.uint8), B.astype(np.uint8), method, rng=1)
    check("sum beyond 2**53", A * 2 ** 40 + 1, B * 2 ** 9 + 1, method, rng=1)
    check("entries beyond 2**53", A * 2 ** 50, B, method, rng=1)
    check("sum beyond int64", A * 2 ** 40, B * 2 ** 30, method, rng=1)
    check("match in any order", A, B, method, partial_match=[[2, 0], [0, 1], [1, 2], [3, 3]])
    print("large", method, quadratic_assignment(A * 2.0 ** 505, B * 2.0 ** 505, method, {"rng": 1}).fun / 2.0 ** 1010)
    check("too large", A * 1e200, B * 1e200, method, rng=1)
check("guess of a matched column", A, B, "2opt", partial_match=[[1, 1]], partial_guess=[[0, 1], [2, 3]], rng=1)
check("guess of a matched row", A, B, "2opt", partial_match=[[0, 1]], partial_guess=[[0, 2]], rng=1)
check("tol", A, B, "faq", tol=np.nan)
check("inf", A + np.diag([np.inf, 0, 0, 0]), B + 1, "faq")
# tenths: an exchange is made only where it improves the exact sum (the entries are float64 numbers, so the sum is of fractions)
from fractions import Fraction
better = 0
for k in range(40):
    A, B = (r.integers(0, 4, (6, 6)) / 10 for _ in "AB")
    p = quadratic_assignment(A, B, "2opt", {"rng": k}).col_ind.tolist()
    a, b = ([[Fraction(x) for x in row] for row in M.tolist()] for M in (A, B))
    f = lambda p: sum(a[i][j] * b[p[i]][p[j]] for i in range(6) for j in range(6))
    v = f(p)
    for i, j in combinations(range(6), 2):
        q = p[:]
        q[i], q[j] = q[j], q[i]
        better += f(q) < v
print("improving exchanges left:", better)
