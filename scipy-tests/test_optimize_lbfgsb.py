# minimize(method='L-BFGS-B') and fmin_l_bfgs_b: SciPy's L-BFGS-B (lbfgsb.c)
# followed line for line, so the counts (nit, nfev, njev), the status and the
# message must be SciPy's exactly.  The iterates agree with SciPy's to the last
# bit only where no BLAS call can round differently: SciPy's ddot, daxpy,
# dpotrf and dtrtrs are OpenBLAS's (fused multiply-adds, kernels chosen per
# CPU), Sagebrush's plain loops in the reference order.  So the small cases are
# printed whole, and in the longer ones x, fun and jac are compared within a
# tolerance (check()).
import warnings
import numpy as np
from _check import check
from scipy.optimize import minimize, fmin_l_bfgs_b, rosen, rosen_der, Bounds

np.set_printoptions(precision=17)


def show(label, res):
    print("==", label)
    print(res)


def show_tol(label, res, jatol=1e-6):
    # (a finite-difference gradient near the minimum is mostly rounding: compared within jatol)
    print("==", label, res.nit, res.nfev, res.njev, res.status, res.success, res.message)
    check(label + " x", res.x, 1e-6, 1e-9)
    check(label + " fun", [res.fun], 1e-6, 1e-12)
    check(label + " jac", res.jac, 1e-3, jatol)


def quad(x):
    return (x[0] - 1.5) ** 2 + 3 * (x[1] + 0.5) ** 2 + 0.1 * x[0] * x[1]


def quad_grad(x):
    return np.array([2 * (x[0] - 1.5) + 0.1 * x[1], 6 * (x[1] + 0.5) + 0.1 * x[0]])


def quad_fg(x):
    return quad(x), quad_grad(x)


# unbounded: the Rosenbrock function with its gradient, and by finite differences
show_tol("rosen 5", minimize(rosen, [1.3, 0.7, 0.8, 1.9, 1.2], method="L-BFGS-B", jac=rosen_der))
show_tol("rosen 2 fd", minimize(rosen, [-1.2, 1.0], method="L-BFGS-B"), jatol=1e-4)
# a quadratic: jac=True, a callable jac, finite differences ('2-point' default, '3-point')
show("quad jac=True", minimize(quad_fg, [0.0, 0.0], method="L-BFGS-B", jac=True))
show("quad jac", minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad))
show_tol("quad fd", minimize(quad, [3.0, -2.0], method="L-BFGS-B"), jatol=1e-4)
show("quad 3-point", minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac="3-point"))
show_tol("quad args", minimize(lambda x, a: (x[0] - a) ** 2 + (x[1] + a) ** 4, [0.0, 0.0], args=(1.5,),
                               method="L-BFGS-B"), jatol=1e-4)

# bounds: active on some coordinates, None for a missing side, a Bounds object, the default method with bounds
show("quad bounds active", minimize(quad, [0.0, 0.0], method="L-BFGS-B", jac=quad_grad,
                                    bounds=[(None, 1.0), (0.0, None)]))
show("quad bounds inactive", minimize(quad, [0.0, 0.0], method="L-BFGS-B", jac=quad_grad,
                                      bounds=[(-5, 5), (-5, 5)]))
show("quad Bounds", minimize(quad, [0.0, 0.0], jac=quad_grad, bounds=Bounds([2.0, -np.inf], [np.inf, -1.0])))
show_tol("rosen 6 bounds", minimize(rosen, np.linspace(-1.0, 2.0, 6), method="L-BFGS-B", jac=rosen_der,
                                    bounds=[(0.0, 0.8), (None, 0.5), (None, None), (1.2, None), (0.0, 3.0), (-1, 1)]))
show("bounds fixed variable fd", minimize(quad, [0.0, 0.0], method="L-BFGS-B", bounds=[(0.5, 0.5), (None, 0.2)]))
show("bounds fixed variable jac", minimize(quad, [0.0, 0.0], method="L-BFGS-B", jac=quad_grad,
                                           bounds=[(0.5, 0.5), (None, 0.2)]))
show("bounds all fixed", minimize(quad, [0.0, 0.0], method="L-BFGS-B", bounds=[(1, 1), (2, 2)]))
# x0 outside the bounds: clipped into them
show("x0 outside", minimize(quad, [10.0, -10.0], method="L-BFGS-B", jac=quad_grad, bounds=[(-1, 1), (-1, 1)]))

# options: maxiter, maxfun, maxcor, maxls, ftol, gtol, eps; tol
show_tol("rosen maxiter", minimize(rosen, [-1.2, 1.0], method="L-BFGS-B", jac=rosen_der, options={"maxiter": 5}))
show_tol("rosen maxfun", minimize(rosen, [-1.2, 1.0], method="L-BFGS-B", jac=rosen_der, options={"maxfun": 7}))
show_tol("rosen maxcor", minimize(rosen, [1.3, 0.7, 0.8, 1.9, 1.2], method="L-BFGS-B", jac=rosen_der,
                                  options={"maxcor": 2}))
show_tol("rosen maxls", minimize(rosen, [-1.2, 1.0], method="L-BFGS-B", jac=rosen_der, options={"maxls": 1}))
show_tol("rosen gtol ftol", minimize(rosen, [-1.2, 1.0], method="L-BFGS-B", jac=rosen_der,
                                     options={"gtol": 1e-10, "ftol": 1e-14}))
# (finite differences with a fixed eps: the gradient's last bit follows the oracle machine's BLAS kernels, so within a tolerance)
show_tol("quad eps", minimize(quad, [3.0, -2.0], method="L-BFGS-B", options={"eps": 1e-6}), jatol=1e-4)
show("quad tol", minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad, tol=1e-12))
show("maxcor 0", minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad, options={"maxcor": 0}))

# a 1-D problem, bounded and not
show("1-D", minimize(lambda x: (x[0] - 3.0) ** 4 + x[0], 0.0, method="L-BFGS-B"))
show("1-D bounded", minimize(lambda x: np.cos(x[0]), 1.0, method="L-BFGS-B", bounds=[(0.5, 2.5)]))

# hess_inv: the limited-memory inverse Hessian, as a matrix and applied
r = minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad)
print("hess_inv", r.hess_inv, r.hess_inv.shape)
check("hess_inv todense", r.hess_inv.todense(), 1e-10, 1e-12)
check("hess_inv matvec", r.hess_inv.matvec(np.array([1.0, 2.0])), 1e-10, 1e-12)
check("hess_inv dot", r.hess_inv.dot(np.eye(2)), 1e-10, 1e-12)

# callbacks: the classic form, intermediate_result, StopIteration
seen = []
r = minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad, callback=lambda xk: seen.append(xk.copy()))
print("callback xk", len(seen), r.nit)
check("callback xk", np.array(seen), 1e-12, 1e-12)
funs = []


def by_result(intermediate_result):
    funs.append(intermediate_result.fun)
    if len(funs) == 3:
        raise StopIteration


r = minimize(rosen, [-1.2, 1.0], method="L-BFGS-B", jac=rosen_der, callback=by_result)
print("callback stop", r.nit, r.nfev, r.status, r.success, r.message, len(funs))
check("callback stop funs", funs, 1e-12, 1e-12)

# a stress energy of 5 points in the plane (distances to fit), its gradient by jac=True
D = np.array([[0.0, 1.0, 1.4, 2.0, 1.0],
              [1.0, 0.0, 1.0, 1.4, 1.4],
              [1.4, 1.0, 0.0, 1.0, 2.0],
              [2.0, 1.4, 1.0, 0.0, 1.4],
              [1.0, 1.4, 2.0, 1.4, 0.0]])


def stress(z):
    P = z.reshape(5, 2)
    f = 0.0
    g = np.zeros((5, 2))
    for i in range(5):
        for j in range(i + 1, 5):
            d = P[i] - P[j]
            r = np.sqrt(d[0] * d[0] + d[1] * d[1])
            e = r - D[i, j]
            f += e * e / (D[i, j] * D[i, j])
            gg = 2.0 * e / (D[i, j] * D[i, j]) * d / r
            g[i] += gg
            g[j] -= gg
    return f, g.ravel()


z0 = np.array([0.1, 0.0, 0.9, 0.2, 1.1, 1.0, 0.3, 1.2, -0.4, 0.6])
show_tol("stress 5", minimize(stress, z0, method="L-BFGS-B", jac=True))
show_tol("stress 5 bounded", minimize(stress, z0, method="L-BFGS-B", jac=True, bounds=[(-0.5, 1.0)] * 10))

# fmin_l_bfgs_b: func returning f and g, fprime, approx_grad, bounds, m and factr
x, f, d = fmin_l_bfgs_b(quad_fg, [3.0, -2.0])
print("fmin_l_bfgs_b", x, f, d["funcalls"], d["nit"], d["warnflag"], d["task"], d["grad"])
x, f, d = fmin_l_bfgs_b(quad, [3.0, -2.0], fprime=quad_grad, bounds=[(2.0, None), (None, None)], m=3, factr=10.0)
print("fmin_l_bfgs_b fprime", x, f, d["funcalls"], d["nit"], d["warnflag"], d["task"], d["grad"])
x, f, d = fmin_l_bfgs_b(quad, [3.0, -2.0], approx_grad=True, pgtol=1e-8)
print("fmin_l_bfgs_b approx_grad", d["funcalls"], d["nit"], d["warnflag"], d["task"])
check("fmin_l_bfgs_b approx_grad x", x, 1e-6, 1e-9)
check("fmin_l_bfgs_b approx_grad f", [f], 1e-6, 1e-12)
check("fmin_l_bfgs_b approx_grad grad", d["grad"], 1e-3, 1e-4)
x, f, d = fmin_l_bfgs_b(rosen, [-1.2, 1.0], fprime=rosen_der, maxiter=4)
print("fmin_l_bfgs_b maxiter", d["funcalls"], d["nit"], d["warnflag"], d["task"])
check("fmin_l_bfgs_b maxiter x", x, 1e-6, 1e-9)

# options L-BFGS-B doesn't know, and return_all: warned
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    r = minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad, options={"disp": True, "return_all": True})
print("warnings", sorted(str(x.message) for x in w), r.nit)

# one bound for every variable (broadcast), and errors with SciPy's messages
show("bounds broadcast", minimize(quad, [0.0, 0.0], method="L-BFGS-B", jac=quad_grad, bounds=[(0, 1)]))
cases = [
    lambda: minimize(quad, [0.0, 0.0], method="L-BFGS-B", bounds=[(0, 1), (0, 1), (0, 1)]),
    lambda: minimize(quad, [0.0, 0.0], method="L-BFGS-B", bounds=[(0, 1), (2, 1)]),
    lambda: minimize(quad, [0.0, 0.0], method="L-BFGS-B", bounds=Bounds([0, 0], [1, -1])),
    lambda: minimize(quad, [0.0, 0.0], method="L-BFGS-B", options={"maxls": 0}),
    lambda: fmin_l_bfgs_b(quad, [0.0, 0.0], approx_grad=True, bounds=[(0, 1)]),
    lambda: fmin_l_bfgs_b(quad, [0.0, 0.0], approx_grad=True, bounds=[(1, 0), (0, 1)]),
]
for c in cases:
    try:
        c()
        print("no error")
    except ValueError as e:
        print("ValueError", e)

# NumPy scalars as options, taken as setulb takes them (C ints and doubles): a float32 gtol compared as a double, an
# int64 maxcor and int32 maxls, float32 ftol and eps; a non-integer maxcor refused
c = 0.5 * (1 + 2 ** -26)
show("gtol float32", minimize(lambda x: c * (x[0] + 1) ** 2, [0.0], jac=lambda x: np.array([2 * c * (x[0] + 1)]),
                              method="L-BFGS-B", options={"gtol": np.float32(1)}))
show("maxcor int64", minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad,
                              options={"maxcor": np.int64(3), "maxls": np.int32(5)}))
show_tol("ftol eps float32", minimize(quad, [3.0, -2.0], method="L-BFGS-B",
                                      options={"ftol": np.float32(1e-3), "eps": np.float32(1e-6)}), jatol=1e-4)
for bad in (3.0, "3"):
    try:
        minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad, options={"maxcor": bad})
        print("no error")
    except TypeError:
        print("TypeError")
# constraints=None, empty, and given (warned, then ignored)
show("constraints None", minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad, constraints=None))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad, constraints=[{"type": "eq", "fun": lambda x: x[0]}])
    minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad, constraints=[])
    minimize(quad, [3.0, -2.0], method="L-BFGS-B", jac=quad_grad, constraints={})
print("constraints warnings", sorted(str(x.message) for x in w))

# a gradient component changing by 1e-320 (subnormal): the curvature update's norm at the bottom of the double range
t = 1e-320
show("subnormal gradient change", minimize(lambda x: (x[0] + t * x[0] * x[1], np.array([1.0 + t * x[1], t * x[0]])),
                                           [0.0, 1.0], jac=True, method="L-BFGS-B", bounds=[(-1.0, 1.0), (None, None)],
                                           options={"gtol": 0.0, "ftol": 0.0, "maxiter": 3}))
