# scipy-userguide-full, sp-optimize. Compare disp and the full result,
# plus round-tripping values so the result formatter cannot hide a changed bit.
import sys
import warnings
sys.tracebacklimit = 0
import numpy as np  # [sp-optimize:52]
from scipy.optimize import minimize  # [sp-optimize:53]


def show(res):
    print(res)
    print(res.x.tolist(), res.fun, None if res.jac is None else res.jac.tolist())
    if 'hess' in res:
        print(res.hess.tolist())


# [sp-optimize:55]
def rosen(x):
    """The Rosenbrock function"""
    return sum(100.0*(x[1:]-x[:-1]**2.0)**2.0 + (1-x[:-1])**2.0)


# [sp-optimize:59]
x0 = np.array([1.3, 0.7, 0.8, 1.9, 1.2])


# [sp-optimize:158]
def rosen_der(x):
    xm = x[1:-1]
    xm_m1 = x[:-2]
    xm_p1 = x[2:]
    der = np.zeros_like(x)
    der[1:-1] = 200*(xm-xm_m1**2) - 400*(xm_p1 - xm**2)*xm - 2*(1-xm)
    der[0] = -400*x[0]*(x[1]-x[0]**2) - 2*(1-x[0])
    der[-1] = 200*(x[-1]-x[-2]**2)
    return der


# [sp-optimize:304]
def rosen_hess(x):
    x = np.asarray(x)
    H = np.diag(-400*x[:-1],1) - np.diag(400*x[:-1],-1)
    diagonal = np.zeros_like(x)
    diagonal[0] = 1200*x[0]**2-400*x[1]+2
    diagonal[-1] = 200
    diagonal[1:-1] = 202 + 1200*x[1:-1]**2 - 400*x[2:]
    H = H + np.diag(diagonal)
    return H


# [sp-optimize:351]
def rosen_hess_p(x, p):
    x = np.asarray(x)
    Hp = np.zeros_like(x)
    Hp[0] = (1200*x[0]**2 - 400*x[1] + 2)*p[0] - 400*x[0]*p[1]
    Hp[1:-1] = -400*x[:-2]*p[:-2]+(202+1200*x[1:-1]**2-400*x[2:])*p[1:-1] \
               -400*x[1:-1]*p[2:]
    Hp[-1] = -400*x[-2]*p[-2] + 200*p[-1]
    return Hp


# [sp-optimize:314]
try:
    res = minimize(rosen, x0, method='Newton-CG',
                   jac=rosen_der, hess=rosen_hess,
                   options={'xtol': 1e-8, 'disp': True})
    print(res.x)  # [sp-optimize:323]
    show(res)
except Exception as exc:
    print(type(exc).__name__, str(exc))
    raise

# [sp-optimize:360]
try:
    res = minimize(rosen, x0, method='Newton-CG',
                   jac=rosen_der, hessp=rosen_hess_p,
                   options={'xtol': 1e-8, 'disp': True})
    print(res.x)  # [sp-optimize:369]
    show(res)
except Exception as exc:
    print(type(exc).__name__, str(exc))
    raise

# [sp-optimize:405]
try:
    res = minimize(rosen, x0, method='trust-ncg',
                   jac=rosen_der, hess=rosen_hess,
                   options={'gtol': 1e-8, 'disp': True})
    print(res.x)  # [sp-optimize:414]
    show(res)
except Exception as exc:
    print(type(exc).__name__, str(exc))
    raise

# [sp-optimize:419]
try:
    res = minimize(rosen, x0, method='trust-ncg',
                   jac=rosen_der, hessp=rosen_hess_p,
                   options={'gtol': 1e-8, 'disp': True})
    print(res.x)  # [sp-optimize:428]
    show(res)
except Exception as exc:
    print(type(exc).__name__, str(exc))
    raise

# [sp-optimize:513]
try:
    res = minimize(rosen, x0, method='trust-exact',
                   jac=rosen_der, hess=rosen_hess,
                   options={'gtol': 1e-8, 'disp': True})
    show(res)
except Exception as exc:
    print(type(exc).__name__, str(exc))
    raise


# Independent starts, Hessians and translations from a fixed LCG seed.
def problem(seed, n):
    def sample(k):
        nonlocal seed
        values = []
        for _ in range(k):
            seed = (1664525 * seed + 1013904223) % 2**32
            values.append(seed / 2**31 - 1.0)
        return np.array(values)

    off = np.diag(0.25 * sample(n - 1), 1)
    return sample(n) * 3, np.diag(3 + 2 * sample(n)) + off + off.T, sample(n)


def quad(x, A, center):
    d = x - center
    return 0.5 * np.dot(d, A.dot(d))


def grad(x, A, center):
    return A.dot(x - center)


def both(x, A, center):
    return quad(x, A, center), grad(x, A, center)


def matrix(x, A, center):
    return A


def product(x, p, A, center):
    return A.dot(p)


def stop(intermediate_result):
    print('stop', intermediate_result.fun, intermediate_result.x.tolist())
    raise StopIteration


def seeded(method, i):
    x, A, center = problem(2900 + i, i % 6 + 1)
    opts = {'maxiter': [0, 1, 2, 5, None, 30][i % 6], 'disp': i % 3 == 1,
            'return_all': i in (1, 3, 6)}
    if i % 3:
        opts['xtol' if method == 'Newton-CG' else 'gtol'] = 1e-9 if i % 2 else 0.01
    if method != 'Newton-CG':
        opts.update(initial_trust_radius=0.25 + i / 8, max_trust_radius=3., eta=0.2)
    if method == 'trust-exact' and i == 8:
        opts['subproblem_maxiter'] = 2
    combined = i in (2, 5, 9)
    use_product = method != 'trust-exact' and i % 2 == 1
    print(method, i)
    r = minimize(both if combined else quad, x, args=(A, center), method=method,
                 jac=True if combined else grad, hess=None if use_product else matrix,
                 hessp=product if use_product else None, tol=0.1 if i % 3 == 0 else 1e-5,
                 callback=stop if i == 11 else None, options=opts)
    show(r)
    if 'allvecs' in r:
        print([v.tolist() for v in r.allvecs])


methods = ('Newton-CG', 'trust-ncg', 'trust-exact')
for method in methods:
    for i in range(12):
        try:
            seeded(method, i)
        except Exception as exc:
            print(type(exc).__name__, str(exc))
            raise


# Cross the Haswell dot kernel's block and tail in the residuals, slopes and
# trust-boundary intersection. Use an elementwise objective for this probe.
for method in methods:
    try:
        start = np.arange(35.) / 13 - 1.
        weights = 1. + np.arange(35.) / 21
        show(minimize(lambda x: np.sum(weights * x * x), start, method=method,
                      jac=lambda x: 2 * weights * x, hess=lambda x: np.diag(2 * weights),
                      options={'maxiter': 2}))
    except Exception as exc:
        print(type(exc).__name__, str(exc))
        raise


# No Hessian (difference of gradients), a stationary point, an indefinite
# initial Hessian and rejected steps, with the two methods' product priority.
def check_call(method, x, **kw):
    try:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter('always')
            r = minimize(rosen, x, method=method, **kw)
        print([(w.category.__name__, str(w.message)) for w in caught])
        show(r)
    except (ValueError, TypeError) as exc:
        print(type(exc).__name__, str(exc))
    except Exception as exc:
        print(type(exc).__name__, str(exc))
        raise


check_call('newton-cg', [0.5, 1.], jac=rosen_der, options={'eps': 1e-7, 'maxiter': 3})
for method in methods:
    check_call(method, [1, 1], jac=rosen_der, hess=rosen_hess, options={'disp': True, 'verbose': 1})
    check_call(method, [0.1, 1.], jac=rosen_der, hess=rosen_hess, hessp=rosen_hess_p,
               options={'maxiter': 4, 'disp': True})
    check_call(method, x0)
    if method != 'Newton-CG':
        check_call(method, x0, jac=rosen_der)
        check_call(method, x0, jac=rosen_der, hess=rosen_hess, options={'initial_trust_radius': 0.})

check_call('trust-ncg', [1., 1.], jac=rosen_der, hess=rosen_hess,
           options={'gtol': 0., 'maxiter': 1})


# A callback can return a column view. Haswell accumulates strided
# products differently even for short vectors.
def column(x):
    buf = np.zeros((len(x), 2))
    buf[:, 1] = x
    return buf[:, 1]


for method in methods[:2]:
    try:
        x, A, center = problem(350, 9)
        show(minimize(quad, x, args=(A, center), method=method,
                      jac=lambda *args: column(grad(*args)),
                      hessp=lambda *args: column(product(*args)),
                      options={'maxiter': 4}))
    except Exception as exc:
        print(type(exc).__name__, str(exc))
        raise
