# minimize (BFGS, CG, Nelder-Mead) and minimize_scalar (Brent, bounded,
# golden): SciPy's algorithms followed line for line, so the results, the
# iterates and the counts (nfev, njev, nit) must be SciPy's exactly, each
# result printed whole as SciPy prints an OptimizeResult.  Except BFGS in two
# or more dimensions: its inverse Hessian update is a matrix product, which
# NumPy hands to OpenBLAS, whose kernels (fused multiply-adds, chosen per CPU)
# round differently from Sagebrush's in the last bit, and from each other on
# different machines; so its results are compared within a tolerance (check()).
import math
import warnings
from functools import partial
import numpy as np
from _check import check
from scipy.optimize import (Bounds, minimize, minimize_scalar, rosen, rosen_der, rosen_hess, rosen_hess_prod, approx_fprime,
                            brent, golden, bracket, fminbound, fmin, fmin_bfgs, fmin_cg, line_search, OptimizeResult)

np.set_printoptions(precision=17)


def quad(x):
    return (x[0] - 1.5) ** 2 + 3 * (x[1] + 0.5) ** 2 + 0.1 * x[0] * x[1]


def quad_grad(x):
    return np.array([2 * (x[0] - 1.5) + 0.1 * x[1], 6 * (x[1] + 0.5) + 0.1 * x[0]])


def show(label, res):
    print("==", label)
    print(res)


def show_bfgs(label, res):
    print("==", label, res.success, res.message)
    check(label + " x", res.x, 1e-6, 1e-9)
    check(label + " fun", [res.fun], 1e-6, 1e-12)


# BFGS, the default: finite-difference gradients, an analytic one, jac=True, args, tol, options
show_bfgs("bfgs rosen 5", minimize(rosen, [1.3, 0.7, 0.8, 1.9, 1.2]))
show_bfgs("bfgs rosen jac", minimize(rosen, [1.3, 0.7, 0.8], jac=rosen_der))
show_bfgs("bfgs jac=True", minimize(lambda x: (quad(x), quad_grad(x)), [0.0, 0.0], jac=True))
show_bfgs("bfgs args", minimize(lambda x, a, b: (x[0] - a) ** 2 + (x[1] - b) ** 4, [0.0, 0.0], args=(1.0, -2.0)))
show_bfgs("bfgs tol", minimize(quad, [3.0, 3.0], jac=quad_grad, tol=1e-10))
show_bfgs("bfgs maxiter", minimize(rosen, [-1.2, 1.0], options={"maxiter": 5}))
show_bfgs("bfgs 3-point", minimize(quad, [0.0, 0.0], jac="3-point"))
show_bfgs("bfgs cs", minimize(quad, [0.0, 0.0], jac="cs"))
show("bfgs scalar x0", minimize(lambda x: (x[0] - 3.0) ** 2, 1.0))
# CG
show("cg quad", minimize(quad, [0.0, 0.0], method="CG"))
# (2-D CG over 36 iterations: NumPy's OpenBLAS dot differs from ours in the last bit, as BFGS's does, so its
# values are compared within a tolerance, its counts exactly)
r = minimize(rosen, [-1.2, 1.0], method="CG", jac=rosen_der)
print("== cg rosen jac", r.success, r.message, r.nit, r.nfev, r.njev)
check("cg rosen jac x", r.x, 1e-6, 1e-9)
check("cg rosen jac fun", [r.fun], 1e-6, 1e-12)
check("cg rosen jac jac", r.jac, 1e-2, 1e-8)
show("cg gtol", minimize(quad, [5.0, -5.0], method="cg", options={"gtol": 1e-8}))
# Nelder-Mead
show("nm rosen", minimize(rosen, [1.3, 0.7], method="Nelder-Mead"))
show("nm tol", minimize(quad, [0.0, 0.0], method="nelder-mead", tol=1e-8))
show("nm adaptive", minimize(rosen, [1.3, 0.7, 0.8], method="Nelder-Mead", options={"adaptive": True}))

# SciPy 1.18.1, sp-optimize. Ties near 1.0 make the order of the vertices
# observable. Check the guide's display and round-trippable values as well.
np.set_printoptions(precision=8)


def rosen_with_args(x, a, *, b):
    return sum(a * (x[1:] - x[:-1]**2.0)**2.0 + (1 - x[:-1])**2.0) + b


def wrapped_rosen_without_args(x):
    return rosen_with_args(x, 0.5, b=1.)


def nm_result(r):
    print(repr(r.x), r.x.tolist(), float(r.fun), r.nit, r.nfev, r.status, r.message)


x0 = np.array([1.3, 0.7, 0.8, 1.9, 1.2])
for fun in (rosen, wrapped_rosen_without_args, partial(rosen_with_args, a=0.5, b=1.)):
    r = minimize(fun, x0, method="nelder-mead", options={"xatol": 1e-8, "disp": fun is rosen})
    print(r.x)
    nm_result(r)

np.set_printoptions(precision=17)

# Two seeded quadratics per dimension. Compare every trial point, including
# rejected steps and a maxfev stop partway through the initial simplex.
rng = np.random.default_rng(712)
for n in range(1, 7):
    for bounded in (False, True):
        start = rng.integers(-8, 9, size=n) / 8.0
        target = rng.integers(-16, 17, size=n) / 8.0
        weights = rng.integers(1, 10, size=n)
        opts = {"adaptive": bounded if n % 2 == 0 else not bounded}
        bounds = None
        if bounded:
            start[0] = 1.0
            bounds = Bounds(-1, 1) if n % 2 else [(-1, 1)] * n
        else:
            start[0] = 0.0
        if n in (2, 5):
            opts["initial_simplex"] = np.vstack((start, start + np.eye(n) / 4))
        if n == 4:
            opts["maxiter"] = 27
        if n == 6:
            opts["maxfev"] = 43 if bounded else 4

        def objective(x):
            print("nm trial", x.tolist())
            return np.sum(weights * (x - target)**2)

        print("nm", n, bounded)
        nm_result(minimize(objective, start, method="Nelder-Mead", bounds=bounds, options=opts))

# Clipping to an equal lower bound must preserve -0.0, even on trial steps.
trials = []


def signed_angle(x):
    trials.append(x[0].item())
    return math.atan2(x[0], -1.)


with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    r = minimize(signed_angle, [-0.], method="Nelder-Mead", bounds=[(0., 1.)])
    print("nm signed zero", trials[0], r.x.dtype, r.success, [(c.category.__name__, str(c.message)) for c in w])
    nm_result(r)

# Stop during a shrink with all values tied. Only one of the two
# shrunken vertices is evaluated and the iteration is incomplete.
r = minimize(lambda x: 1., [1., 1.], method="Nelder-Mead", bounds=Bounds(0, 1), options={"maxfev": 6})
nm_result(r)
print(r.final_simplex[0].tolist())
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    r = minimize(quad, [3., -3.], method="Nelder-Mead", bounds=[(None, 1.), (-2., None)], options={"maxiter": 3})
    print([(c.category.__name__, str(c.message)) for c in w])
    nm_result(r)

# callbacks: the classic form and intermediate_result, and StopIteration
seen = []
minimize(quad, [0.0, 0.0], method="BFGS", callback=lambda xk: seen.append(xk.copy()))
print("callback xk", len(seen))
check("callback xk", seen[-1], 1e-6, 1e-9)
stops = []


def stop(intermediate_result):
    stops.append(intermediate_result.fun)
    if len(stops) == 2:
        raise StopIteration


r = minimize(rosen, [-1.2, 1.0], callback=stop)
show_bfgs("bfgs callback stop", r)
print("bfgs callback stop status", r.status)
# (the test review's pins on #671: each changes under the mutant it names)
r = minimize(lambda x: (x[0] - 3.0) ** 4, 1.0, tol=1e-10)  # B4: tol passed on as gtol
print("pin B4", r.nit, r.nfev, r.x)
r = minimize(lambda x: np.cos(x[0]) + 0.1 * x[0] ** 3, 0.5, jac="3-point")  # D1: the 3-point step
print("pin D1", r.nit, r.nfev, r.x, r.fun)
r = minimize(lambda x: 1e6 * ((x[0] - 1.5) ** 2 + 3 * (x[1] + 0.5) ** 2), [0.0, 0.0], method="Nelder-Mead", tol=1e-3)  # N7
print("pin N7", r.nit, r.nfev)
r = minimize(lambda x: float(np.floor(abs(x[0]) + abs(x[1]))), [3.0, 2.0], method="Nelder-Mead")  # N6, N3
print("pin N6 N3", r.nit, r.nfev, r.x)
with warnings.catch_warnings(record=True) as w:  # R1: unknown options warned of
    warnings.simplefilter("always")
    minimize(lambda x: float(x[0] ** 2), [1.0], options={"bogus": 1})
print("pin R1", [(c.category.__name__, str(c.message)) for c in w])
# minimize_scalar
f3 = lambda x: (x - 2) * x * (x + 2) ** 2
show("brent", minimize_scalar(f3))
show("brent bracket", minimize_scalar(f3, bracket=(0, 1, 2)))
show("bounded", minimize_scalar(f3, bounds=(-3, -1), method="bounded"))
show("golden", minimize_scalar(lambda x: (x - 1) ** 2, method="golden"))
show("brent tol", minimize_scalar(lambda x: np.cos(x) + 0.1 * x, tol=1e-12))
print("brent fn", brent(f3, full_output=True))
print("golden fn", golden(lambda x: (x - 1) ** 2, full_output=True))
print("bracket", bracket(f3))
print("fminbound", fminbound(np.cos, 3, 4, full_output=True))
# the classic interfaces
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    print("fmin", fmin(rosen, [1.3, 0.7], disp=False, full_output=True))
    r = fmin_bfgs(quad, [0.0, 0.0], disp=False, full_output=True)
    check("fmin_bfgs", list(r[0]) + [r[1]], 1e-6, 1e-9)
    print("fmin_cg", fmin_cg(quad, [0.0, 0.0], disp=False, full_output=True))
# helpers
x = np.array([0.5, 1.5, -0.3])
print("rosen", rosen(x), rosen_der(x), rosen_hess(x), rosen_hess_prod(x, np.array([1.0, 2.0, 3.0])))
print("approx_fprime", approx_fprime(x, rosen), approx_fprime(x, rosen, 1e-6))
print("line_search", line_search(quad, quad_grad, np.array([0.0, 0.0]), -quad_grad(np.array([0.0, 0.0]))))
r = OptimizeResult(x=np.array([1.0, 2.0]), fun=3.0, success=True)
print("result", r.x, r.fun, sorted(r.keys()))
# errors: SciPy's messages
for label, f in [("nm bounds", lambda: minimize(quad, [0., 0.], method="Nelder-Mead", bounds=[(1., 0.)])),
                 ("bad x0", lambda: minimize(quad, [[1.0, 2.0]])), ("bounded no bounds", lambda: minimize_scalar(f3, method="bounded")),
                 ("brent bounds", lambda: minimize_scalar(f3, bounds=(0, 1), method="brent")), ("unknown", lambda: minimize_scalar(f3, method="nope"))]:
    try:
        f()
        print(label, "no error")
    except Exception as e:
        print(label, type(e).__name__, e)
