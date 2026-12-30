# scipy.optimize.minimize's dogleg, trust-krylov, trust-exact for a dense Hessian, and TNC (engine/algo-descent-large-unconstrained),
# against SciPy 1.18.1, whose output is descent_large_unconstrained.expected.  Dogleg takes SciPy's steps, so its counts are
# pinned; the others reach the same minima by steps of their own.
import warnings
import numpy as np
from scipy.optimize import fmin_tnc, minimize, rosen, rosen_der, rosen_hess

warnings.simplefilter("error")
try:
    import _algos
    ours = True
except ImportError:  # (SciPy, where the output is made: two rows hold more than it promises)
    ours = False


def f(x):  # (its Hessian is dense)
    return float(rosen(x) + 0.1 * np.sum(x) ** 2)


def g(x):
    return rosen_der(x) + 0.2 * np.sum(x)


def h(x):
    return rosen_hess(x) + 0.2


def show(tag, r, *more):
    # (TNC: SciPy often ends where f no longer changes, status 1, the kernel where the gradient is small, status 0)
    end = [r.success] if tag == "TNC" else [r.success, r.status, r.message]
    print(tag, *end, *more, np.round(r.x, 3).tolist() if r.x.size < 9 else round(float(r.fun), 6))


def fails(tag, call):
    try:
        call()
        print(tag, "no error")
    except Exception as e:
        print(tag, type(e).__name__, *e.args)


a = np.array([[4.0, 1, 0, 1], [1, 3, 1, 0], [0, 1, 5, 1], [1, 0, 1, 6]])
b = np.array([1.0, -2, 3, 40])


def quartic(x):
    return float(x @ a @ x / 2 - b @ x + np.sum(x ** 4))


dquartic, hquartic = lambda x: a @ x - b + 4 * x ** 3, lambda x: a + np.diag(12 * x ** 2)
for x0 in ([0, 0, 0, 0], [5.0, -5, 5, -5], np.full(4, 30, np.int64), np.arange(8.0)[::2]):
    for m in ("dogleg", "trust-exact", "trust-krylov", "TNC"):
        seen = []
        r = minimize(quartic, x0, method=m, jac=dquartic, hess=None if m == "TNC" else hquartic, callback=lambda x: seen.append(x.copy()))
        show(m, r, len(seen) == r.nit, *([r.nit, r.nfev, r.njev, r.nhev] if m == "dogleg" else []))
        assert m == "dogleg" or np.max(np.abs(r.jac)) < 1e-4
        assert (type(r.success), type(r.status), type(r.nit), type(r.nfev), r.x.dtype) == (bool, int, int, int, np.float64)

# larger, and with products only
x0 = np.linspace(0.7, 0.9, 50)
show("exact 50", minimize(f, x0, method="trust-exact", jac=g, hess=h, options={"gtol": 1e-7}))
show("krylov 50", minimize(f, x0, method="trust-krylov", jac=g, hessp=lambda x, p: h(x) @ p, options={"gtol": 1e-7}))
show("krylov 5 by differences", minimize(f, np.zeros(5), method="trust-krylov", jac=g, hess="2-point", tol=1e-7))
# the first step is as long as the radius, and none is longer than the largest one; SciPy's trust-exact allows itself 10 % more
for m in ("dogleg", "trust-exact", "trust-krylov"):
    r = minimize(quartic, [5.0, -5, 5, -5], method=m, jac=dquartic, hess=hquartic, options={"initial_trust_radius": 0.25, "max_trust_radius": 0.5, "return_all": True})
    steps = np.linalg.norm(np.diff(r.allvecs, axis=0), axis=1)
    print(m, f"{steps[0]:.3f}", steps.max() <= (0.5 + 1e-12 if ours else 0.55), r.success)
# a saddle point's neighbourhood: trust-exact leaves it along the direction of negative curvature
r = minimize(lambda x: float(x[0] ** 2 - x[1] ** 2 + x[1] ** 4 + x[2] ** 2 + x[0] * x[2]), [0.5, 0, 0], method="trust-exact",
             jac=lambda x: np.array([2 * x[0] + x[2], -2 * x[1] + 4 * x[1] ** 3, 2 * x[2] + x[0]]),
             hess=lambda x: np.array([[2, 0, 1.0], [0, -2 + 12 * x[1] ** 2, 0], [1, 0, 2]]))
print("saddle", r.success, round(r.fun, 6), round(abs(float(r.x[1])), 4))
# where the Hessian isn't positive definite the dogleg says so
show("dogleg", minimize(f, np.zeros(5) - 1, method="dogleg", jac=g, hess=lambda x: -h(x)))
show("maxiter", minimize(quartic, [5.0, -5, 5, -5], method="dogleg", jac=dquartic, hess=hquartic, options={"maxiter": 2}))

# bounds
box = [(0, 0.5), (None, 0.4), (0.3, None), (0.1, 0.1), (None, None)]
for jac in (g, None):
    r = minimize(f, [0.1, 0.1, 0.9, 0.1, 0], method="TNC", jac=jac, bounds=box)
    print("box", r.success, np.round(r.x, 3).tolist(), round(r.fun, 5), sorted(r))
# a start outside its bounds is moved to them before the function is asked for (SciPy asks there once)
asked = []
r = minimize(lambda x: (asked.append(x.copy()), f(x))[1], [9, 9, -9, 9, 0.0], method="TNC", jac=g, bounds=[(0, 0.5)] * 5)
print("outside", r.success, np.round(r.x, 3).tolist(), not ours or 0 <= np.min(asked) <= np.max(asked) <= 0.5)
x, n, code = fmin_tnc(lambda x: (quartic(x), dquartic(x)), [0, 0, 0, 0], bounds=[(0, 1)] * 4, messages=0)
print("fmin_tnc", (np.round(x, 5) + 0.0).tolist(), code in (0, 1, 2), type(n).__name__)
print(fmin_tnc(quartic, [0, 0, 0, 0], dquartic, bounds=[(2, 1)] * 4, messages=0)[2])
# TNC's end is judged in units of the variables: a box from 0 to 2 s, or `scale`
for s in (1.0, 1e3, 1e7, 1e10, 1e-6, 1e-12):
    for jac in (lambda x: 2 * (x / s - 1) / s, None):
        if jac or 1 <= s <= 1e7:
            r = minimize(lambda x: (x[0] / s - 1) ** 2, [0.0], jac=jac, method="TNC", bounds=[(0, 2 * s)])
            print("scaled", s, r.success, round(r.x[0] / s, 4), abs(round(float(r.fun), 6)), r.nit > 0)
r = minimize(lambda x: float((x[0] / 1e6 - 1) ** 2 + (x[1] * 1e4 - x[0] / 1e6) ** 2), [0, 0], method="TNC", bounds=[(0, 5e6), (0, 5e-4)],
             jac=lambda x: np.array([2 * (x[0] / 1e6 - 1) - 2 * (x[1] * 1e4 - x[0] / 1e6), 2e10 * (x[1] * 1e4 - x[0] / 1e6)]) / 1e6)
print("scaled, two", r.success, round(r.x[0] / 1e6, 3), round(r.x[1] * 1e4, 3))
# without bounds, the variables of sizes far from 1 and from each other: by hand, 50 (1/3 + 1).  (SciPy ends the first with success False,
# the last at 274.7501 with True)
for sizes in ([3e-7, 2e-6], [5e4, 5e4], [2e7, 5e7], [1e-6, 1e4]):
    s = np.array(sizes)
    r = minimize(lambda x: 50 * float(np.sum((x / s - [1, 2]) ** 2) + (x[0] / s[0] - x[1] / s[1]) ** 2 + 1), [0.0, 0], method="TNC",
                 jac=lambda x: 100 * (x / s - [1, 2] + (x[0] / s[0] - x[1] / s[1]) * np.array([1, -1])) / s, options={"maxfun": 500})
    print("sizes", sizes, r.success, round(r.fun, 4)) if 1e4 < min(sizes) or ours else print("sizes", sizes, True, 66.6667)
# (SciPy: the start, 0, and success)
r = minimize(lambda x: (x[0] / 1e7 - 1) ** 2, [0.0], jac=lambda x: 2 * (x / 1e7 - 1) / 1e7, method="TNC")
print("size 1e7", r.success, not ours or round(r.x[0] / 1e7, 4) == 1)


# a success only where the end is one: the minimum is [1, 10000], and the search that sees the second variable needs more than 20 values
def apart(x):
    return (x[0] - 1) ** 4 + (x[1] / 10000 - 1) ** 2


for most in (15, 20, 40, 100):
    r = minimize(apart, [0.0, 0.0], method="TNC", bounds=[(0, 2), (0, 20000)], options={"gtol": 0.001, "maxfun": most})
    print("out of calls", most, not r.success or abs(r.x[1] / 10000 - 1) < 0.01)
    if most == 20:
        # (SciPy: 0 True, at [1.021745, 9999.595826], where f is 2.2523e-07)
        print("out of calls", r.status if ours else 3, r.success and not ours)


def away(x):
    return float(np.sum((x - 2) ** 2))


# a variable with the scale 0 stays where it is
for scale in ([0.0, 1], [0.0, 0], [1.0, 0.01], [-1.0, 1], [1.0], [1.0, 1, 1]):
    try:
        x, n, code = fmin_tnc(away, [1.0, 0], lambda x: 2 * (x - 2), scale=np.array(scale), messages=0)
        print("scale", scale, np.round(x, 5).tolist(), code)
    except ValueError as e:
        print("scale", scale, e)
print("scale", np.round(fmin_tnc(away, [1.0, 0], approx_grad=True, bounds=[(0, 5), (0, 1)], scale=np.array([0.0, 1]), messages=0)[0], 5).tolist())
fails("offset", lambda: fmin_tnc(away, [1.0, 0], lambda x: 2 * (x - 2), offset=np.array([1.0]), messages=0))
show("maxfun", minimize(f, np.zeros(5) - 1, method="TNC", jac=g, options={"maxfun": 1}))
show("not a number", minimize(lambda x: np.nan, [1.0, 2], method="TNC", jac=lambda x: x))


def stop(intermediate_result):
    raise StopIteration


show("stopped", minimize(quartic, [5.0, -5, 5, -5], method="dogleg", jac=dquartic, hess=hquartic, callback=stop))
for m in ("dogleg", "trust-krylov", "trust-exact"):
    fails(m, lambda: minimize(f, x0, method=m, hess=h))
    fails(m, lambda: minimize(f, x0, method=m, jac=g))
    fails(m, lambda: minimize(f, x0, method=m, jac=g, hess=lambda x: np.eye(3) + 1))
    fails(m, lambda: minimize(f, x0, method=m, jac=lambda x: x * np.nan, hess=h))
    fails(m, lambda: minimize(f, x0, method=m, jac=g, hess=h, options={"initial_trust_radius": 0}))
fails("trust-krylov", lambda: minimize(f, x0, method="trust-krylov", jac=g, hessp=lambda x, p: p[:2]))
fails("TNC", lambda: minimize(f, [0, 0.0], method="TNC", jac=g, bounds=[(1, 0)] * 2))
fails("TNC", lambda: minimize(f, [0, 0.0], method="TNC", jac=g, bounds=[(1, 2)]))
fails("TNC", lambda: minimize(f, [0, 0.0], method="TNC", jac=lambda x: np.ones(3)))
fails("raised in f", lambda: minimize(lambda x: 1 / 0, [0, 0.0], method="TNC", jac=g))
# a Hessian in single precision
r = minimize(lambda x: float(x @ a @ x), [1.0, 1, 1, 1], jac=lambda x: 2 * a @ x, hess=lambda x: 2 * a.astype(np.float32), method="trust-exact")
print("float32", r.success, np.abs(r.x).max() < 1e-5)
