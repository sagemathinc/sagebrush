# minimize(method="SLSQP"), fmin_slsqp and the constraints over the kernel engine/algo-nonlinear-sqp-filter, against SciPy 1.18.1, whose
# output is nonlinear_sqp_filter.expected, but for "farther".  The method is another one than SciPy's, so the number of its steps isn't printed.
# (LAPACK's complaints that SciPy prints about NaN are left out of the output.)
import warnings
import numpy as np
from scipy.optimize import Bounds, LinearConstraint, NonlinearConstraint, fmin_slsqp, minimize, rosen, rosen_der

S = dict(method="SLSQP")


def r(v, digits=4):
    return (np.round(np.asarray(v, dtype=float), digits) + 0.0).tolist()


def show(tag, f, digits=4):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            s = f()
            print(tag, s.success, s.get("status"), s.message, r(s.fun, digits), r(s.x, digits), *((r(s.multipliers, 3),) if "multipliers" in s else ()))
        except Exception as e:
            print(tag, type(e).__name__, e)
    for x in w:
        print("  ", x.category.__name__, str(x.message).rstrip())


# random convex programs: every form of the constraints, bounds, derivatives and start
rng = np.random.default_rng(1)
for k in range(18):
    n = 1 + k % 5
    G, q, z, t = rng.normal(size=(n, n)), rng.normal(size=n), rng.normal(size=n), k % 2 * 0.1
    Q = G @ G.T + 0.5 * np.eye(n)
    f = lambda x: float(x @ Q @ x / 2 + q @ x + t * np.sum(x ** 4))
    g = lambda x: Q @ x + q + 4 * t * x ** 3
    A, E = rng.normal(size=(2, n)), rng.normal(size=(1, n))
    b, e = A @ z + 0.1, E @ z
    if k % 3 == 0:
        cons = [{"type": "ineq", "fun": lambda x: b - A @ x - x @ x / 4 + z @ z / 4}]
    elif k % 3 == 1:
        cons = [LinearConstraint(A, -np.inf, b), NonlinearConstraint(lambda x: x @ x, -np.inf, z @ z + 0.1, jac=lambda x: 2 * x)]
    else:
        cons = ({"type": "ineq", "fun": lambda x, s: s * (b - A @ x), "jac": lambda x, s: -s * A, "args": (2.0,)},)
    if n > 1:
        cons = [*cons, {"type": "eq", "fun": lambda x: E @ x - e}]
    box = [None, Bounds(z - 0.5, z + 2), [(None, v) for v in (z + 0.05).tolist()]][k // 2 % 3]
    x0 = rng.normal(size=2 * n)[::2]
    x0 = [x0, x0.tolist(), np.rint(x0).astype(int)][k % 3]
    s = minimize(f, x0, jac=[None, g, "3-point"][k // 3 % 3], bounds=box, constraints=cons, options={"ftol": 1e-10}, **S)
    print(k, n, s.x.dtype, type(s.success).__name__, type(s.nit).__name__, s.multipliers.shape, r(s.fun), r(s.x, 3))

# the example of SciPy's tutorial, and what `minimize` takes by itself
cons = ({"type": "ineq", "fun": lambda x: x[0] - 2 * x[1] + 2}, {"type": "ineq", "fun": lambda x: -x[0] - 2 * x[1] + 6},
        {"type": "ineq", "fun": lambda x: -x[0] + 2 * x[1] + 2})
f = lambda x: (x[0] - 1) ** 2 + (x[1] - 2.5) ** 2
show("tutorial", lambda: minimize(f, (2, 0), bounds=((0, None), (0, None)), constraints=cons))
# where the step of 1.5e-8 is less than the rounding of x.  At "farther" SciPy says success where it reads the gradient 0: at
# 1e8 104886525 without eps (the digits depend on the machine), and near 1e8 1e8 with it
show("far away", lambda: minimize(lambda x: -(x[0] + x[1]), [1, 1], bounds=[(0, 1e8)] * 2, **S))
for eps in {}, {"eps": np.array([1.5e-8, 1e-8])}:
    show("farther", lambda: minimize(lambda x: -(x[0] + x[1]), [1, 1], bounds=[(0, 1e8), (0, 3e8)], options=eps, **S))
# (SciPy refuses this too, with another message and x)
s = minimize(lambda x: -x[0] - x[1], [3, 1], constraints={"type": "ineq", "fun": lambda x: x[0] - 2})
print("no minimum", s.success)
show("rosen", lambda: minimize(rosen, [-1.2, 1.0], jac=rosen_der, tol=1e-12, **S))
show("circle", lambda: minimize(lambda x: x[0] + x[1], [1.0, 0.2], constraints=NonlinearConstraint(lambda x: x[0] ** 2 + x[1] ** 2, 2, 2), tol=1e-12, **S))
show("two sides", lambda: minimize(f, [0.0, 0.0], constraints=LinearConstraint([[1, 1], [1, -1]], [-1, 0], [2, 0]), **S))
show("no limit", lambda: minimize(f, [0.0, 0.0], constraints=LinearConstraint([[1, 1], [1, -1]], [-np.inf, 0], [np.inf, 0]), **S))
show("no values", lambda: minimize(f, [0.0, 0.0], constraints={"type": "eq", "fun": lambda x: np.zeros(0)}, **S))
show("no variables", lambda: minimize(lambda x: 3.0, [], **S))
show("fixed", lambda: minimize(f, [0.0, 0.0], bounds=[(3, 3), (0, 1)], constraints=cons[2], **S))
show("all fixed", lambda: minimize(f, [0.0, 0.0], bounds=[(1, 1), (1, 1)], constraints=cons, **S))
show("all fixed, violated", lambda: minimize(f, [0.0, 0.0], bounds=[(9, 9), (1, 1)], constraints=cons, **S))

# no function is called outside the bounds
low = []
def entropy(x):
    low.append(float(np.min(x)))
    return float(np.sum(x * np.log(x)))
show("entropy", lambda: minimize(entropy, [0.8, 0.1, 0.1], bounds=[(1e-9, 1)] * 3, constraints={"type": "eq", "fun": lambda x: np.sum(x) - 1}, **S), 3)
print(min(low) >= 1e-9)

# what is no solution doesn't pass for one
apart = [{"type": "ineq", "fun": lambda x: x[0] - 2}, {"type": "ineq", "fun": lambda x: -x[0] - 2}]
for tag, f1, cs in [("contradictory", f, apart), ("NaN", lambda x: np.nan, ()), ("unbounded", lambda x: -x[0], ()),
                    ("NaN constraint", f, {"type": "eq", "fun": lambda x: np.nan})]:
    s = minimize(f1, [0.0, 0.0], constraints=cs, **S)
    print(tag, s.success, s.status != 0)
s = minimize(f, [0.0, 0.0], jac=lambda x: [2 - 2 * x[0], 5 - 2 * x[1]], **S)
print("a gradient of the wrong sign", s.success, s.status != 0)
s = minimize(rosen, [0.0, 0.0], options={"maxiter": 2}, **S)
print("maxiter", s.success, s.status, s.message, s.nit)


# callbacks, the older form, printing
def halt(x):
    raise StopIteration
s = minimize(rosen, [0.0, 0.0], callback=halt, **S)
print(s.success, s.status, s.message, s.nit)
seen = []
s = minimize(rosen, [0.0, 0.0], callback=lambda intermediate_result: seen.append(intermediate_result.fun), **S)
print(len(seen) == s.nit, seen[-1] == s.fun)
x, fx, its, mode, said = fmin_slsqp(f, [0, 0], ieqcons=[lambda x: 1 - x[0]], f_eqcons=lambda x: [x[0] + x[1] - 1], bounds=[(-5, 5)] * 2, iprint=0, full_output=1, acc=1e-10)
print(r(x), r(fx), mode, said)
show("refused options", lambda: minimize(f, [0.0, 0.0], options={"gtol": 1}, **S))

# wrong arguments
for tag, c in [("no type", {"fun": f}), ("type", {"type": "le", "fun": f}), ("type 3", {"type": 3, "fun": f}), ("no fun", {"type": "eq"}), ("no dict", [3])]:
    show(tag, lambda: minimize(f, [0.0, 0.0], constraints=c, **S))
show("crossed", lambda: minimize(f, [0.0, 0.0], bounds=[(1, 0), (0, 1)], **S))
show("bounds", lambda: minimize(f, [0.0, 0.0], bounds=[(0, 1)] * 3, **S))
show("vector", lambda: minimize(lambda x: x, [0.0, 0.0], **S))
show("rows", lambda: minimize(f, [0.0, 0.0], constraints={"type": "eq", "fun": lambda x: x[0], "jac": lambda x: np.zeros((2, 2))}, **S))
for tag, a in [("limits", ([[1, 2]], [0, 0], [1, 1])), ("matrix", (np.zeros((2, 2, 2)),))]:
    show(tag, lambda: LinearConstraint(*a))

# few variables and many constraints: the least polynomial of degree 2 above sin(5 t), and the point nearest to 1 in a polytope
t = np.linspace(0, 1, 10000)
s = minimize(lambda x: x @ x, [3.0, 0.0, 0.0], constraints={"type": "ineq", "fun": lambda x: x[0] + x[1] * t + x[2] * t * t - np.sin(5 * t)}, **S)
print("10000 constraints", s.success, r(s.fun), r(s.x, 3))
A = rng.normal(size=(8000, 10))
low = -np.abs(rng.normal(size=8000)) - 1
s = minimize(lambda x: np.sum((x - 1) ** 2), np.zeros(10), constraints={"type": "ineq", "fun": lambda x: A @ x - low}, **S)
print("8000 constraints", s.success, r(s.fun), r(s.x, 3))

# the memory a call says it needs (engine/algos-nonlinear/src/sqp_filter.rs) is enough: with no more than that, no call that has started is
# refused for the memory of a step.  The restoration phase, which most of these enter, asks for its own when it is there: a call that
# is refused then has not used more than it had, so its instance is not given up.  The least bound that lets a call start is looked for first; the
# shapes are large enough that the matrices count and not the products' scratch, and each needs more than the one before, whose memory it gets.
late = 0
try:
    import _skltree
    from _packs import nonlinear_sqp_filter as side
except ImportError:  # (SciPy)
    _skltree = None
else:
    import _algos
for n, m, contradictory in [(1, 0, 0), (1, 1, 1), (2, 40, 1), (3, 110, 0), (3, 250, 0), (100, 60, 1), (150, 100, 0), (40, 150, 1), (4, 200, 1), (6, 260, 1), (300, 0, 0)] if _skltree else []:
    G, A = rng.normal(size=(n, n)), rng.normal(size=(m, n))
    if contradictory:
        A[m // 2:] = -A[:m - m // 2]
    called = []
    f, g, c, J = (lambda x: called.append(1) or x @ x / 2), (lambda x: x), (lambda x: A @ x - 1 - x @ x * (m == 1)), (lambda x: A - 2 * x * (m == 1))

    def starts(bound, first):
        _skltree._test_bound(bound)
        try:
            called.clear()
            side.minimize(first, g, c, J, lambda v: np.eye(n) * (v[n] + 2 * (m == 1) * np.sum(v[n + 1:])), np.zeros(m), np.full(m, 1.0), np.full(n, -np.inf), np.full(n, np.inf), G[0], (1e-7,) * 3, 4)
        except MemoryError:
            return False
        except ZeroDivisionError:
            pass
        finally:
            _skltree._test_bound(None)
        return True
    low, high = 0, 2 ** 26
    while high - low > high // 64:
        middle = (low + high) // 2
        if starts(middle, lambda x: 1 / 0):
            high = middle
        else:
            low = middle
    given_up = _algos._state()[1]
    done = starts(high, f)
    late += not called
    # (and the least bound for all of it, between the one for the steps and one that is large enough)
    low, high = high, 2 ** 28
    while not done and high - low > high // 8:
        middle = (low + high) // 2
        if starts(middle, f):
            high = middle
        else:
            low = middle
    late += _algos._state()[1] - given_up
print("refused after the start:", late)

# a restoration phase too large for the bound is refused in words, and the next call is right
G = rng.normal(size=(200, 3))
G = np.concatenate([G, -G])


def contrary():
    return minimize(lambda x: x @ x, np.zeros(3), constraints={"type": "ineq", "fun": lambda x: G @ x - 1}, **S)


if _skltree:
    _skltree._test_bound(_algos._state()[0] + 3 * 2 ** 20)
    try:
        contrary()
        print("not refused")
    except MemoryError as e:
        print("restoration:", "Constrained minimization needs about" in str(e))
    finally:
        _skltree._test_bound(None)
else:
    print("restoration: True")
s = contrary()
print(s.success)

# NaN beside a violation, with nothing left to vary and with something
for bounds in ([(0., 0.)], [(-5., 5.)]):
    for g in ([-1., np.nan], [np.nan, -1.], [np.nan]):
        print("NaN and a violation", bounds, minimize(lambda x: 0., [0.], bounds=bounds, constraints={"type": "ineq", "fun": lambda x: np.array(g)}, **S).success)
