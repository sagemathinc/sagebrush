"""SciPy 1.18.1 constrained minimization. Compare the full fields as well
as the rounded OptimizeResult repr. Hold the clock fixed for verbose output.
"""
import sys
import time
import numpy as np
from scipy import optimize
from scipy.optimize import minimize

sys.tracebacklimit = 0


def check_case(f, *args):
    try:
        f(*args)
    except Exception as e:
        print(type(e).__name__, str(e))
        raise SystemExit(1)


def error(f):
    try:
        f()
    except Exception as e:
        print(type(e).__name__, str(e))


def qualified(c):
    # Default object repr includes a process-specific address.
    print(repr(c).split(" at ")[0], type(c).__module__)


# sp-optimize 587-647, 672-688, 728
from scipy.optimize import Bounds
bounds = Bounds([0, -0.5], [1.0, 2.0])
from scipy.optimize import LinearConstraint
linear_constraint = LinearConstraint([[1, 2], [2, 1]], [-np.inf, 1], [1, 1])


def cons_f(x):
    return [x[0]**2 + x[1], x[0]**2 - x[1]]


def cons_J(x):
    return [[2*x[0], 1], [2*x[0], -1]]


def cons_H(x, v):
    return v[0]*np.array([[2, 0], [0, 0]]) + v[1]*np.array([[2, 0], [0, 0]])


from scipy.optimize import NonlinearConstraint
nonlinear_constraint = NonlinearConstraint(cons_f, -np.inf, 1, jac=cons_J, hess=cons_H)
from scipy.optimize import BFGS
from scipy.optimize import SR1
x0 = np.array([0.5, 0])


def guide():
    print(bounds, bounds.residual(x0))
    b = Bounds(0, [1., 2.], [True, False])
    print(b, b.lb, b.ub, b.keep_feasible, b.residual(x0))
    c = linear_constraint
    qualified(c)
    print(c.A, c.lb, c.ub, c.keep_feasible, c.residual(x0), c.lb.flags.writeable)
    c = nonlinear_constraint
    qualified(c)
    print(c.fun(x0), c.jac(x0), c.hess(x0, [2., -1.]), c.lb, c.ub, c.keep_feasible)
    print(c.finite_diff_rel_step, c.finite_diff_jac_sparsity)
    c = NonlinearConstraint(cons_f, -np.inf, 1, jac=cons_J, hess=BFGS())
    qualified(c.hess)
    c = NonlinearConstraint(cons_f, -np.inf, 1, jac=cons_J, hess='2-point')
    print(c.jac(x0), c.hess)
    c = NonlinearConstraint(cons_f, -np.inf, 1, jac='2-point', hess=BFGS())
    print(c.jac, c.hess.exception_strategy, c.hess.min_curvature)
    other = NonlinearConstraint(cons_f, 0, 0)
    print(type(other.hess).__name__, other.hess is NonlinearConstraint(cons_f, 0, 0).hess)

    # sp-optimize 1946-1966
    sizes = np.array([21, 11, 15, 9, 34, 25, 41, 52])
    values = np.array([22, 12, 16, 10, 35, 26, 42, 53])
    b = optimize.Bounds(0, 1)
    integrality = np.full_like(values, True)
    capacity = 100
    constraints = optimize.LinearConstraint(A=sizes, lb=0, ub=capacity)
    print(b, integrality, constraints.A, constraints.residual(integrality))
    error(lambda: Bounds([], []))
    error(lambda: Bounds([1, 2], [3, 4, 5]))
    error(lambda: LinearConstraint([[[1]]]))
    error(lambda: LinearConstraint([1, 2], [0, 1]))
    error(lambda: BFGS('bad'))
    error(lambda: SR1().initialize(2, 'bad'))


def strategies():
    for update in [BFGS(), BFGS('damp_update'), SR1(), SR1(init_scale=np.eye(2))]:
        qualified(update)
        if isinstance(update, BFGS):
            print(update.exception_strategy, update.min_curvature)
        else:
            print(update.min_denominator)
        for kind in ('hess', 'inv_hess'):
            update.initialize(2, kind)
            for x, y in [([1., 2.], [3., 4.]), ([.37, .8], [.13, .2]), ([.23, .41], [.15, .36])]:
                update.update(np.array(x), np.array(y))
                print(kind, update.first_iteration, update.get_matrix().tolist(),
                      (update @ np.array([.35, .7])).tolist())


def full(value):
    if isinstance(value, list):
        return [full(v) for v in value]
    if isinstance(value, np.ndarray):
        return value.tolist()
    return str(value)


def show(r):
    print(r)
    for key in r:
        print(key, full(r[key]))


def objective(x, center):
    return ((x-center)**2).sum()


def gradient(x, center):
    return 2*(x-center)


def hessian(x, center):
    return 2.*np.eye(len(x))


def product(x, p, center):
    return 2.*p


def nonlinear(x):
    return [x[0]**2 + x[1]]


def jacobian(x):
    return [[2*x[0], 1.]]


def curvature(x, v):
    return np.diag([2.*v[0], 0.])


def trust(i, center, start):
    cases = [LinearConstraint([1., 1.], 1., 1.),
             NonlinearConstraint(nonlinear, .4, .4, jac=jacobian, hess=curvature),
             LinearConstraint([1., 0.], -np.inf, .2),
             NonlinearConstraint(nonlinear, -np.inf, .4, jac='2-point', hess=BFGS())]
    options = {'maxiter': 8, 'verbose': i % 4 if i < 4 else 0}
    kw = [dict(hess=hessian), dict(hessp=product), dict(hess=SR1()), dict(hess=BFGS())][i % 4]
    show(minimize(objective, start, args=(center,), method='trust-constr',
                  jac=gradient if i % 3 else '2-point', constraints=cases[i % 4],
                  options=options, **kw))


def slsqp(i, center, start):
    cases = [LinearConstraint([1., 1.], 1., 1.),
             NonlinearConstraint(nonlinear, .4, .4, jac=jacobian),
             {'type': 'ineq', 'fun': lambda x, b: b-x[0], 'args': (.2,)},
             {'type': 'eq', 'fun': lambda x: x[1]-.5, 'jac': lambda x: [0., 1.]},
             LinearConstraint([1., 2.], -100., 100.),
             ()]
    b = None
    if i % 6 == 5:
        b = Bounds(-10, 10) if i == 5 else [(None, 10.), (-10., None)]
    show(minimize(objective, start, args=(center,), method='SLSQP', bounds=b,
                  jac=gradient if i % 3 else '2-point', constraints=cases[i % 6],
                  options={'maxiter': 8, 'disp': i < 3, 'iprint': 2 if i else 1}))


def guide_solvers():
    from scipy.sparse.linalg import LinearOperator
    from scipy.optimize import rosen, rosen_der, rosen_hess

    def rosen_hess_p(x, p):
        return np.array([(1200*x[0]**2 - 400*x[1] + 2)*p[0] - 400*x[0]*p[1],
                         -400*x[0]*p[0] + 200*p[1]])

    def rosen_hess_linop(x):
        return LinearOperator((2, 2), matvec=lambda p: rosen_hess_p(x, p))

    # sp-optimize 689, 704, 715, 729. The last constraint definition
    # before the solves uses differences and BFGS. Also test cons_J/H.
    numerical = NonlinearConstraint(cons_f, -np.inf, 1, jac='2-point', hess=BFGS())
    for constraint in (numerical, nonlinear_constraint):
        for kw in (dict(jac=rosen_der, hess=rosen_hess),
                   dict(jac=rosen_der, hess=rosen_hess_linop),
                   dict(jac=rosen_der, hessp=rosen_hess_p),
                   dict(jac='2-point', hess=SR1())):
            r = minimize(rosen, x0, method='trust-constr', bounds=bounds,
                         constraints=[linear_constraint, constraint], options={'verbose': 1}, **kw)
            print(r.x)
            show(r)

    # sp-optimize SLSQP, with the guide's dictionary Jacobians.
    ineq = dict(type='ineq', fun=lambda x: np.array([1-x[0]-2*x[1], 1-x[0]**2-x[1], 1-x[0]**2+x[1]]),
                jac=lambda x: np.array([[-1., -2.], [-2*x[0], -1.], [-2*x[0], 1.]]))
    eq = dict(type='eq', fun=lambda x: np.array([2*x[0]+x[1]-1]), jac=lambda x: np.array([2., 1.]))
    r = minimize(rosen, x0, method='SLSQP', jac=rosen_der, constraints=[eq, ineq],
                 options={'ftol': 1e-9, 'disp': True}, bounds=bounds)
    print(r.x)
    show(r)

    for c in (LinearConstraint(np.eye(2), 1., 1.), LinearConstraint([1., 0.], 3., np.inf),
              LinearConstraint([[1., 2.], [3., 1.]], 1., 1.), LinearConstraint(np.eye(2), 3., np.inf)):
        show(minimize(lambda x: float(np.sum((x-1.)**2)), [0., 0.], method='SLSQP', constraints=c))


def qr_grid():
    # Newly supported rows from the 666-case grid. Compare every field,
    # including unrounded iterates, multipliers and evaluation counts.
    def solve(method, constraint, bound=None, **kwargs):
        r = minimize(objective, start, args=(center,), method=method, constraints=constraint,
                     jac=jac, options={'maxiter': limit}, bounds=bound, **kwargs)
        print(i, method, [(k, full(r[k])) for k in r])

    sl = 'SLSQP'
    limit = 8
    for i in range(12):
        center = np.array([.2*i-.3, .5*i+.7])
        start = np.array([.3*i, .1])
        jac = gradient if i % 3 else '2-point'
        c = NonlinearConstraint(nonlinear, -np.inf, .4)
        if i != 7:
            solve(sl, c)
        if i == 3:
            solve('trust-constr', c)

    limit = 12
    rng = np.random.default_rng(137)
    for i in range(24):
        center = rng.random(2)*2
        start = rng.random(2)
        a = rng.random(2)*2
        jac = gradient if i % 3 else '2-point'
        if i in (2, 12):
            solve('trust-constr', LinearConstraint(a, -np.inf, .45),
                  hess=SR1() if i == 2 else hessian)
        if i in (2, 6, 9, 11, 14):
            solve(sl, NonlinearConstraint(nonlinear, -np.inf, .4))
        if i in (4, 7, 10, 12, 14, 16):
            solve(sl, LinearConstraint([1., 0.], -np.inf, .25), Bounds(-2., 2.))
        if i in (5, 11, 15, 17, 21):
            solve(sl, LinearConstraint(a, .35, 4.))
        if i == 19:
            solve(sl, LinearConstraint([1., 1.], 1., 1.), Bounds(-2., 2.))

    limit = 6
    for i in range(18):
        n = 1 + i % 4
        center = np.array([.2*i-.3, .5*i+.7, .4-i, .13][:n])
        start = np.array([.3*i, .1, .5, -2.][:n])
        a = np.array([.3, 1., -2., .35][:n])
        jac = gradient if i % 2 else '2-point'
        if n >= 3:
            solve(sl, LinearConstraint(a, .8, .8))
        if i == 3:
            solve(sl, LinearConstraint(a, -np.inf, .2))
        if i in (1, 2, 6, 7, 10, 11, 14, 15):
            solve(sl, NonlinearConstraint(lambda x: x.dot(x), -np.inf, 1.))

    # Mixed active constraint with a fused multiplier update, and four
    # slack variables making an eight-entry projected step.
    limit = 5
    jac = gradient
    for seed in (131, 299):
        rng = np.random.default_rng(seed)
        for i in range(4):
            n = 2 + i % 3
            center = rng.random(n)*3
            start = rng.random(n)
            a = rng.random((2, n))
            if seed == 131 and i == 3:
                solve(sl, LinearConstraint(a, [-np.inf, .6], [.4, .6]))
            if seed == 299 and i == 2:
                solve('trust-constr', LinearConstraint(np.eye(n), 2., np.inf))


def edges():
    f = lambda x: x.dot(x)
    c = LinearConstraint([1, 1], 1, 1)
    # Active upper limits, an initially infeasible point, mixed rows
    # and a fixed coordinate removed for finite differences.
    target = lambda x: ((x - 2.)**2).sum()
    for start, b in [([.5], [(None, 1.)]), ([5.], Bounds(-2., 1.))]:
        show(minimize(target, start, method='SLSQP', bounds=b))
    show(minimize(target, [.1, .2],
                  constraints=LinearConstraint([[1., 1.], [0, 1]], [1., -3.], [1., 3.])))
    show(minimize(target, [.25, 1.], bounds=Bounds([-3., .25], [2., .25]),
                  constraints=LinearConstraint([1., 0.], -.5, .5)))
    show(minimize(target, [.5], constraints=NonlinearConstraint(lambda x: x[0]**2, -np.inf, 1.)))
    # The guide's Rosenbrock objective with a single equality.
    print(optimize.rosen_hess_prod(x0, np.array([1, 2], dtype=np.int8)))
    show(minimize(optimize.rosen, x0, method='trust-constr', jac=optimize.rosen_der,
                  hessp=optimize.rosen_hess_prod, constraints=LinearConstraint([2., 1.], 1., 1.)))
    show(minimize(optimize.rosen, x0, method='trust-constr', jac=optimize.rosen_der,
                  hess=optimize.rosen_hess, constraints=LinearConstraint([2., 1.], 1., 1.),
                  options={'verbose': 3}))
    for b in [[(1., 1.), (0., 0.)], Bounds([1., 2.], [1., 2.])]:
        show(minimize(f, x0, bounds=b, constraints=c))
    show(minimize(f, x0, constraints={'type': 'eq', 'fun': lambda x: x[1]-1.}))
    show(minimize(f, x0, method='trust-constr', constraints=c, jac=lambda x: 2*x,
                  hess='2-point', callback=lambda x, state: state.nit == 2))
    show(minimize(f, x0, method='trust-constr', jac=lambda x: 2*x, hess=SR1(),
                  constraints=NonlinearConstraint(nonlinear, .4, .4, jac=jacobian, hess='2-point'),
                  options={'maxiter': 4, 'disp': True}))
    show(minimize(f, x0, method='trust-constr', bounds=[(None, 1.), (None, None)],
                  options={'sparse_jacobian': False, 'maxiter': 3}))
    error(lambda: minimize(f, x0, constraints={'type': 'other', 'fun': f}))
    error(lambda: minimize(f, x0, method='trust-constr', jac='2-point', hess='2-point'))
    error(lambda: minimize(f, x0, constraints=LinearConstraint([1, 0], 1., 2., True)))


check_case(guide)
check_case(strategies)
clock = time.time
try:
    time.time = lambda: 12.0
    rng = np.random.default_rng(27)
    for i in range(12):
        center = rng.random(2) * 2
        start = rng.random(2)
        print(i, center.tolist(), start.tolist())
        check_case(trust, i, center, start)
        check_case(slsqp, i, center, start)
    check_case(edges)
    check_case(guide_solvers)
    check_case(qr_grid)
finally:
    time.time = clock
