# scipy.optimize's newton_krylov, broyden1 and anderson and root's methods of these names (engine/algo-solvers-nonlinear-systems),
# against SciPy 1.18.1, whose output is solvers_nonlinear_systems.expected.  The steps are not SciPy's, so what is printed is what the two
# must share: the root to the digits asked for, types, shapes, messages, and how the function and the callback are called.
import warnings
import numpy as np
from scipy.optimize import NoConvergence, anderson, broyden1, newton_krylov, root

warnings.simplefilter("ignore", RuntimeWarning)
ALL = newton_krylov, broyden1, anderson


def tried(tag, f):
    try:
        r = f()
    except Exception as e:
        # (the last point of a search that failed is each program's own)
        r = type(e).__name__, "" if type(e) is NoConvergence else str(e)
    print(tag, r)


def rounded(x):
    return (np.round(np.asarray(x, dtype=float), 5) + 0.0).reshape(-1)[:4].tolist()


def bratu(u):  # u'' + e^u = 0, u = 0 at both ends
    y, h = np.r_[0, u, 0], 1 / (u.size + 1)
    return (y[:-2] - 2 * u + y[2:]) / h**2 + np.exp(u)


def tridiagonal(x):
    y = np.r_[0, x, 0]
    return (3 - 2 * x) * x - y[:-2] - 2 * y[2:] + 1


r = np.random.RandomState(5)
A = r.standard_normal((40, 40))
A *= 0.8 / np.linalg.norm(A, 2)
d = 1 + np.arange(1500) / 500
PROBLEMS = {
    "contraction": (lambda x: np.cos(A @ x) - x, np.zeros(40)),
    # (the same with the other sign: a mixing that takes the sign for granted walks away)
    "contraction, negated": (lambda x: x - np.cos(A @ x), np.zeros(40)),
    "kepler": (lambda x: x - 0.9 * np.sin(x) - 0.5, np.ones(1)),
    "circle": (lambda x: np.array([x[0]**2 + x[1]**2 - 4, x[0] - x[1]]), np.array([1.0, 1.0])),
    "exponentials": (lambda x: np.array([2 * x[0] - x[1] - np.exp(-x[0]), 2 * x[1] - x[0] - np.exp(-x[1])]), np.zeros(2)),
    "large": (lambda x: d * x + 0.1 * x**3 - 1, np.zeros(1500)),
}
for name, (F, x0) in PROBLEMS.items():
    for g in ALL:
        x = g(F, x0, f_tol=1e-9)
        print(name, g.__name__, rounded(x), abs(F(x)).max() <= 1e-9, x0.tolist() == PROBLEMS[name][1].tolist())
# (slow enough that a test of the wrong size or of the wrong number ends the search too early)
F = PROBLEMS["contraction"][0]
for g in ALL:
    x = g(F, np.zeros(40), f_tol=1e-6, tol_norm=lambda f: 1e6 * abs(f).max())
    y = g(F, np.zeros(40), f_tol=1, x_tol=1e-9)
    print("tests", g.__name__, abs(F(x)).max() <= 1e-12, abs(F(y)).max() <= 1e-8, np.array_equal(np.round(x, 7), np.round(y, 7)))
print("tridiagonal", [rounded(g(tridiagonal, -np.ones(50), f_tol=1e-8)) for g in (newton_krylov, anderson)])

# types and shapes; arrays that can't be written to, or have gaps
square = lambda x: np.asarray(x) * np.asarray(x) - 2
frozen = np.array([1.0, 1.5, 1.2])
frozen.flags.writeable = False
starts = {"float": 1.0, "int": 1, "list": [1, 1.5], "2-d list": [[1, 1.2], [1.1, 1.3]], "float32": np.array([1, 1.5], "f4"), "frozen": frozen,
          "gaps": np.array([1.0, 9, 1.5, 9])[::2], "columns": np.asfortranarray([[1, 1.2], [1.1, 1.3]]), "bool": np.array([True])}
for name, x0 in starts.items():
    for g in ALL:
        x = g(square, x0)
        print(name, g.__name__, type(x).__name__, x.dtype, x.shape, np.round(np.abs(np.float64(x)), 3).tolist())

# wrong input, and errors on the way
def raises(x):
    raise KeyError("mine")


for g in ALL:
    n = g.__name__
    tried(n + " NaN start", lambda: g(square, [np.nan]))
    tried(n + " NaN value", lambda: g(lambda x: x * np.nan, [1.0]))
    tried(n + " no root", lambda: g(lambda x: x * x + 1, [1.0], maxiter=5))
    tried(n + " error", lambda: g(raises, [1.0]))
    tried(n + " line search", lambda: g(square, [1.0], line_search="x"))
    tried(n + " argument", lambda: g(square, [1.0], foo=1))
    tried(n + " text", lambda: g(square, "a"))
    tried(n + " no steps", lambda: g(square, [1.0], maxiter=0))
    tried(n + " at the root", lambda: g(lambda x: x - 1, [1.0]).tolist())
    seen = []
    x = g(square, [[1.0, 1.5]], callback=lambda x, f: seen.append((x.shape, f.shape, np.array_equal(f, square(x)), x.tolist())))
    print(n, "callback", set(s[:3] for s in seen), seen[-1][3] == x.reshape(-1).tolist())
    seen = []
    g(square, [1.0, 1.5], iter=3, callback=lambda x, f: seen.append(1))
    print(n, "iter", len(seen))
    # (a start that is good enough gets one step all the same)
    seen = []
    x = g(square, [1.41421356, 1.41421356], callback=lambda x, f: seen.append(1))
    print(n, "near", len(seen), rounded(x))
    # (every criterion must hold)
    print(n, "x_tol", rounded(abs(g(square, [1.0, 1.5], x_tol=1e-9))), rounded(abs(g(square, [1.0, 1.5], f_tol=1, x_rtol=1e-9))))
    print(n, "norm", rounded(abs(g(square, [1.0, 1.5], f_tol=1e-9, tol_norm=np.linalg.norm))))
tried("method", lambda: newton_krylov(square, [1.0], method="foo"))
tried("reduction", lambda: broyden1(square, [1.0], reduction_method="q"))
tried("wrong size", lambda: newton_krylov(lambda x: x[:1], [1.0, 2.0]))

# a preconditioner, SciPy's own difference step, options of the linear solver, the memory of Broyden's and Anderson's methods
n = 60
L = (np.diag(np.full(n, -2.0)) + np.diag(np.ones(n - 1), 1) + np.diag(np.ones(n - 1), -1)) * (n + 1)**2
calls = [0]
def counted(u):
    calls[0] += 1
    return bratu(u)
u = newton_krylov(counted, np.zeros(n), inner_M=np.linalg.inv(L), f_tol=1e-8)
print("preconditioned", rounded(u), calls[0] < 60)
print("gmres", rounded(newton_krylov(square, [1.0, 1.5], method="gmres", inner_restart=2, inner_rtol=1e-3, f_tol=1e-9)))
print("rdiff", rounded(newton_krylov(square, [1.0, 1.5], rdiff=1e-6, f_tol=1e-9)))
print("max_rank", [rounded(broyden1(PROBLEMS["exponentials"][0], [0.0, 0.0], max_rank=k, reduction_method=m, f_tol=1e-9)) for k, m in ((2, "svd"), (5, "simple"), (4, "restart"))])
print("M", [rounded(anderson(PROBLEMS["contraction"][0], np.zeros(40), M=k, f_tol=1e-9)) for k in (1, 5, 30)])
print("inside", rounded(anderson(lambda x: x - 0.5 * np.cos(broyden1(lambda y: y + 0.1 * y**3 - x, x, f_tol=1e-12)), np.zeros(1), f_tol=1e-9)))

# root
for m in ("krylov", "Broyden1", "anderson"):
    calls = [0]
    def F(x, a):
        calls[0] += 1
        return x * x - a
    s = root(F, [[1.0, 1.5]], args=(3,), method=m, tol=1e-10)
    print(sorted(s), s.method, s.success, s.success is True, type(s.status).__name__, s.status, s.message, s.x.shape, s.fun.shape, rounded(s.x), s.nfev == calls[0], type(s.nit).__name__)
    s = root(lambda x: x * x - 2, [1.0], method=m, options={"nit": 1})
    print(s.success, s.status, s.message, s.nit)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        root(square, [1.0], method=m, jac=lambda x: 2 * x, options={"foo": 1})
    print([(x.category.__name__, str(x.message)) for x in w])
print(root(square, [1.0]).success, root(square, [1.0], method="lm").success)
tried("unknown", lambda: root(square, [1.0], method="foo"))

# a float32 start for a function in float64: x is the point that has the residual
steep = lambda x: np.array([3e6 * float(x[0]) - 1e6])
for m in ("broyden1", "anderson", "krylov"):
    s = root(steep, np.array([.5], "f4"), method=m)
    print("steep", m, s.x.dtype, s.success, bool(abs(steep(s.x)[0]) < 6e-6), bool(abs(s.fun - steep(s.x)).max() < 1e-8))
# also where the start is taken as it is
wave = lambda x: 1000 * np.sin(np.pi * x)
for m in ("krylov", "broyden1", "anderson"):
    for x0 in (np.array([1.], np.float32), np.array([1., 2.], np.float32), np.array([1.], np.float64), np.array([1])):
        s = root(wave, x0, method=m)
        # (SciPy's other two stay in float32 and fail)
        solved = (s.x.dtype, s.success, bool(abs(s.fun).max() < 6e-6)) if m == "krylov" or x0.dtype != np.float32 else ()
        print("at the start", m, x0.dtype, bool(np.array_equal(s.fun, wave(s.x))), *solved)
