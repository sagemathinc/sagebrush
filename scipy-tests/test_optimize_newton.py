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


# Tridiagonal problems past one BLAS block. dnrm2 keeps 80-bit sums, dtrsv
# fuses complete groups of 16 rows, and dlange adds each row in order.
def tridiagonal(seed):
    rng = np.random.default_rng(seed)
    n = 17 + seed % 30
    d = rng.uniform(-1.5, 4, n)
    o = rng.uniform(-1, 1, n - 1)
    center = rng.uniform(-2, 2, n)

    def g(x):
        z = x - center
        r = d * z + 0.3 * z**3
        r[:-1] = r[:-1] + o * z[1:]
        r[1:] = r[1:] + o * z[:-1]
        return r

    def f(x):
        z = x - center
        return float(np.sum(0.5 * d * z * z + 0.075 * z**4) + np.sum(o * z[1:] * z[:-1]))

    def h(x):
        return np.diag(d + 0.9 * (x - center)**2) + np.diag(o, 1) + np.diag(o, -1)

    return f, rng.uniform(-3, 3, n), g, h


# Seeds that notice each of the three: 80-bit norms, fused rows, dlange's order.
for seed in [70, 956, 1861, 1912, 42, 71, 74, 85, 97, 162, 21, 144, 176, 190, 218]:
    f, x, g, h = tridiagonal(seed)
    for radius in (0.05 + seed % 40 / 16, 1.0):
        r = minimize(f, x, method='trust-exact', jac=g, hess=h,
                     options={'initial_trust_radius': radius, 'gtol': 1e-7, 'maxiter': 25})
        print('tridiagonal', seed, radius, r.nit, r.nfev, r.njev, r.nhev, r.fun, r.x.tolist())


# Bad shapes and values are errors, never an answer.
def bowl(x):
    return float(((x - 1)**2).sum())


def attempt(name, method, jac=lambda x: 2 * (x - 1), hess=lambda x: 2 * np.eye(2), **options):
    try:
        r = minimize(bowl, [0.3, -0.4], method=method, jac=jac, hess=hess, options=options)
        print(name, method, r.nit, r.nfev, r.x.tolist(), None if r.jac is None else r.jac.dtype)
    except (ValueError, TypeError) as exc:
        print(name, method, type(exc).__name__, exc)
    except Exception as exc:
        # f2py's own error class for the wrapper's shape check
        print(name, method, type(exc).__name__, exc)
        if type(exc).__name__ != 'error':
            raise


for method in methods:
    attempt('hess 3x3', method, hess=lambda x: np.eye(3))
    attempt('hess 2x3', method, hess=lambda x: np.ones((2, 3)))
    attempt('hess scalar', method, hess=lambda x: 2.0)
    attempt('hess nan', method, hess=lambda x: np.full((2, 2), np.nan))
    attempt('hess int', method, hess=lambda x: 2 * np.eye(2, dtype=int))
    attempt('hess list', method, hess=lambda x: [[2, 0], [0, 2]])
    attempt('hess fortran', method, hess=lambda x: np.asfortranarray([[2., .5], [.25, 2.]]))
    attempt('jac row', method, jac=lambda x: 2 * (x - 1)[None])
    attempt('jac column', method, jac=lambda x: 2 * (x - 1)[:, None])
    attempt('jac short', method, jac=lambda x: np.ones(1))
    attempt('jac tuple', method, jac=lambda x: tuple(2 * (x - 1)))
    attempt('maxiter 2.5', method, maxiter=2.5)
    attempt('-0 start', method, jac=lambda x: -np.zeros(2))
attempt('hess 1-d', 'trust-exact', hess=lambda x: np.ones(2))
for method in methods[1:]:
    for radius in (float('nan'), 0.0, 2, 1000):
        attempt('radius %r' % radius, method, initial_trust_radius=radius)
    for eta in (0.25, -1e-3):
        try:
            minimize(bowl, [0., 0.], method=method, jac=lambda x: x, hess=lambda x: np.eye(2), options={'eta': eta})
        except Exception as exc:
            print(type(exc).__name__, exc)
            if type(exc) is not Exception:
                raise
for limit in (-1, 1, 1.5, float('inf')):
    attempt('subproblem %r' % limit, 'trust-exact', subproblem_maxiter=limit, initial_trust_radius=0.01)


# Products of another dtype are cast to contiguous doubles before the dot;
# reversed and broadcast gradients are copied.
x, A, center = problem(911, 21)
for method in methods[:2]:
    for name, convert in [('f4', lambda v: v.astype(np.float32)), ('int', lambda v: np.round(8 * v).astype(int)),
                          ('reversed', lambda v: np.array(v[::-1])[::-1]), ('repeat', lambda v: np.repeat(v, 2)[::2])]:
        r = minimize(lambda x, A, c: float(np.sum(0.5 * (x - c) * A.dot(x - c))), x, args=(A, center), method=method, jac=grad,
                     hessp=lambda x, p, A, center: convert(product(x, p, A, center)), options={'maxiter': 5})
        print(name, method, r.nit, r.fun, r.x.tolist())
    r = minimize(lambda x: float(np.sum(x)), x, method=method, jac=lambda x: np.broadcast_to(1 / 3, 21),
                 hessp=lambda x, p: p / 7, options={'maxiter': 3})
    print('broadcast', method, r.nit, r.fun, r.x.tolist())


# A Hessian of a small integer type is factored in single precision.
def banded(n, dtype, seed, x):
    rng = np.random.default_rng(seed)
    d = rng.integers(1, 9, n) if seed % 2 else rng.integers(-3, 9, n)
    o = rng.integers(0, 3, n - 1)
    H = (np.diag(d) + np.diag(o, 1) + np.diag(o, -1)).astype(dtype)
    K, v = H.astype(float), rng.standard_normal(n)
    r = minimize(lambda x: float(np.sum(x**4)) / 100 + float(np.sum(x * v)), x, method='trust-exact',
                 jac=lambda x: K.dot(x) + v + .04 * x**3, hess=lambda x: H, options={'maxiter': 4})
    print(dtype, n, seed, r.status, r.nit, r.x.tolist(), r.fun)


for dtype in ('b', 'h', 'i', 'l'):
    for n in (1, 2, 3, 8, 33):
        for seed in range(4):
            banded(n, dtype, seed, np.full(n, .5))
r = minimize(lambda x: float(np.sum(x*x)), [.3, .4], method='trust-exact', jac=lambda x: 2*x,
             hess=lambda x: 2*np.eye(2, dtype=np.int16), options={'gtol': 1e-10, 'maxiter': 1})
print(r.success, r.status, r.x.tolist(), r.fun)

# Gradients of every wrong shape
half = [lambda x: float(.5 * np.sum(x*x)), lambda x: np.eye(len(x))]
for method in methods:
    for x in ([1.], [2., 3.]):
        for shape in ((), (0,), (1,), (3,), (1, 1), (1, 2), (2, 1), (2, 2), (3, 3), (1, 3), (3, 1), (2, 0),
                      (1, 1, 1), (2, 1, 1), (1, 2, 2), (2, 1, 2), (2, 2, 2)):
            for product in (None, lambda x, p: p)[:1 if method == 'trust-exact' else 2]:
                try:
                    r = minimize(half[0], x, method=method, jac=lambda x: np.ones(shape),
                                 hess=None if product else half[1], hessp=product, options={'maxiter': 3})
                    print(method, len(x), shape, r.success, r.status, r.x.tolist())
                except Exception as exc:
                    # (NumPy names the output's shape too in this one message)
                    print(method, len(x), shape, type(exc).__name__, str(exc).replace('(2,) (3,) (2,)', '(2,) (3,)'))

from scipy.optimize import line_search
try:
    line_search(lambda x: x[0]**2, lambda x: 2*x, np.ones(1), -np.ones(1), _dot=np.dot)
except TypeError as exc:
    print('unexpected' in str(exc))

# Under CPython each method's peak is traced against what it admits, as in test_optimize_assignment.
try:
    import tracemalloc
    import importlib.util
    import os
except ImportError:
    pass
else:
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib", "scipy", "optimize.py")
    spec = importlib.util.spec_from_file_location("sb_optimize", path)
    opt = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(opt)
    charged = []
    opt._admit = lambda nbytes, what: charged.append(nbytes)
    for method in methods:
        for n in (2, 16, 150) + ((8192,) if method != 'trust-exact' else ()):
            for x in (np.random.default_rng(1).standard_normal(n), np.full(n, 1e-300)):
                for given in ({'hess': half[1]}, {'hessp': lambda x, p: p.copy()}):
                    if ('hess' in given) == (n == 8192) or method == 'trust-exact' and 'hessp' in given:
                        continue
                    charged.clear()
                    tracemalloc.start()
                    opt.minimize(half[0], x, method=method, jac=lambda x: x.copy(), options={'maxiter': 3}, **given)
                    peak = tracemalloc.get_traced_memory()[1]
                    tracemalloc.stop()
                    assert peak <= max(charged), (method, n, peak, max(charged))
