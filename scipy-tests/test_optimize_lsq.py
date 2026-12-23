"""Dense least-squares results, including verbose text, masks, counts and raw values."""
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy.optimize import least_squares


def show(r):
    print(r)
    for k, v in r.items():
        if isinstance(v, np.ndarray):
            print(k, v.dtype, v.tolist())


# sp-optimize 1131-1153. Exercise the same model and analytic Jacobian
# with LM. The bounded multi-column TRF path needs gesdd.

def model(x, u):
    return x[0] * (u ** 2 + x[1] * u) / (u ** 2 + x[2] * u + x[3])


def fun(x, u, y):
    return model(x, u) - y


def jac(x, u, y):
    J = np.empty((u.size, x.size))
    den = u ** 2 + x[2] * u + x[3]
    num = u ** 2 + x[1] * u
    J[:, 0] = num / den
    J[:, 1] = x[0] * u / den
    J[:, 2] = -x[0] * num * u / den ** 2
    J[:, 3] = -x[0] * num / den ** 2
    return J


u = np.array([4.0, 2.0, 1.0, 5.0e-1, 2.5e-1, 1.67e-1, 1.25e-1, 1.0e-1,
              8.33e-2, 7.14e-2, 6.25e-2])
y = np.array([1.957e-1, 1.947e-1, 1.735e-1, 1.6e-1, 8.44e-2, 6.27e-2,
              4.56e-2, 3.42e-2, 3.23e-2, 2.35e-2, 2.46e-2])
x0 = np.array([2.5, 3.9, 4.15, 3.9])


def guide_model():
    res = least_squares(fun, x0, jac=jac, args=(u, y), method='lm', verbose=1)
    show(res)
    u_test = np.linspace(0, 5)
    print(model(res.x, u_test).tolist())


def residual(x, a, b):
    return a * x[0] - b


def derivative(x, a, b):
    return a[:, None]


def seeded(method, seed):
    rng = np.random.default_rng(seed)
    for i in range(12):
        a = rng.uniform(-1, 2, 3)
        b = rng.uniform(-2, 1, 3)
        loss = ['linear', 'soft_l1', 'huber', 'cauchy', 'arctan'][i % 5] if method == 'trf' else 'linear'
        bounds = (-1., 1.) if method == 'trf' and i % 2 else (-np.inf, np.inf)
        print(method, i)
        show(least_squares(residual, [1. if i == 1 else 0.25], args=(a, b),
                           method=method, jac=['2-point', '3-point', derivative][i % 3],
                           x_scale=['jac', [2.0], None][i % 3], loss=loss,
                           f_scale=1.5, bounds=bounds, verbose=i % 3,
                           max_nfev=2 if i == 7 else None))


def reductions():
    rng = np.random.default_rng(98)
    for n in [2, 5, 17, 32]:
        a = rng.uniform(-2., 2., n)
        b = rng.uniform(-3., 3., n)
        show(least_squares(lambda x: a*x[0]**2 + x[1] + b, [0.2, 0.1], method='lm', jac='3-point'))
        show(least_squares(lambda x: a*x[0] + b, [0.1], method='trf'))


def diagonal():
    rng = np.random.default_rng(120)
    for i in range(4):
        n = 2 + i
        a = rng.uniform(0.1, 2., n)
        b = rng.uniform(0.1, 3., n)
        bounds = (-2., 2.) if i % 2 else (-np.inf, np.inf)
        show(least_squares(lambda x: a*x**2 - b, np.full(n, 0.5), bounds=bounds,
                           loss=['linear', 'soft_l1', 'huber', 'arctan'][i],
                           x_scale='jac' if i else 0.375, verbose=2))


def edges():
    calls = []

    def counted(x):
        calls.append(x[0].item())
        return x*x - 2.

    show(least_squares(counted, [1.], method='lm', jac='3-point'))
    print(calls)

    def custom(z):
        return np.vstack((np.log1p(z), 1 / (1 + z), -1 / (1 + z)**2))

    show(least_squares(lambda x: x-1., 0., loss=custom, f_scale=0.75))
    show(least_squares(lambda x: x - 2, 0., x_scale=0.25, max_nfev=2, verbose=2))
    for jac in ['2-point', '3-point']:
        show(least_squares(lambda x: [10*(x[1]-x[0]**2), 1-x[0]], [-2, 1],
                           method='lm', jac=jac, verbose=2))
    show(least_squares(lambda x: x-3, 0., bounds=(0., 1.), verbose=2))
    show(least_squares(lambda x: x-3, 0.5, bounds=(0., 1.), jac='3-point', verbose=1))
    show(least_squares(lambda x: x-3, 0.5, x_scale=0.125, method='lm', verbose=1))
    show(least_squares(lambda x, c: x**2-c, 1., kwargs=dict(c=2), diff_step=1e-5))
    show(least_squares(lambda x: x, [1., 2.], max_nfev=1, verbose=2))


class Index:
    def __init__(self, n):
        self.n = n

    def __index__(self):
        return self.n


def limits():
    f = lambda x: x**2 - 2
    for method in ('trf', 'lm'):
        for value in (Index(3), 4.0, np.int64(4), True, float('inf')):
            print(method, type(value).__name__)
            try:
                show(least_squares(f, [1.], method=method, max_nfev=value))
            except Exception as exc:
                print(type(exc).__name__, str(exc))


def wide():
    """Diagonal Jacobians either side of n = 25, where dbdsdc changes from
    dbdsqr to divide and conquer, with columns that vanish at the solution."""
    for n, seed, bounds in [(24, 1, 0), (26, 2, 0), (28, 3, 0), (29, 4, 1), (30, 5, 0), (30, 6, 1), (33, 7, 0)]:
        rng = np.random.default_rng(seed)
        a = np.round(rng.standard_normal(n) * 4)
        b = rng.standard_normal(n)
        x0 = rng.uniform(-1, 1, n)
        for jac in ('2-point', lambda x: np.diag(a + 0.75*x*x)):
            r = least_squares(lambda x: a*x - b + 0.25*x*x*x, x0, jac=jac, loss=['linear', 'soft_l1'][seed % 2],
                              bounds=(x0 - 0.5, x0 + 0.7) if bounds else (-np.inf, np.inf))
            show(r)


for case in [guide_model, reductions, diagonal, lambda: seeded('lm', 329), lambda: seeded('trf', 330), edges, limits, wide,
             lambda: least_squares(lambda x: x, 1., method='lm', bounds=(0, 3)),
             lambda: least_squares(lambda x: x, 1., method='lm', loss='huber'),
             lambda: least_squares(lambda x: x, 1., x_scale=0),
             lambda: least_squares(lambda x: x, 1., bounds=(2., 3.)),
             lambda: least_squares(lambda x: [np.nan], 1.),
             lambda: least_squares(lambda x: x, 1., verbose=3)]:
    try:
        case()
    except Exception as exc:
        print(type(exc).__name__, str(exc))


# workers is read first, for every method and Jacobian; tr_options is copied by
# trf; max_nfev may be an array of one number.
def row(name, call):
    try:
        r = call()
        print(name, r.success, r.status, r.nfev, r.njev, r.x.tolist(), r.fun.tolist(), r.jac.tolist())
    except Exception as exc:
        print(name, type(exc).__name__, exc)


for w in (0, 1, -2, 1.5, None, 'a', True, False, [], np.array([1]), np.array([1, 2]), np.int64(1), map, float('nan')):
    for method in ('trf', 'lm', 'no'):
        for jac in ('2-point', lambda x: np.eye(1)):
            row(f'workers {w!r} {method} {callable(jac)}', lambda: least_squares(lambda x: x - 2, [1.], jac=jac,
                                                                                method=method, workers=w))
for method in ('trf', 'lm'):
    for t in (True, False, 0, None, {}, {'a': 1}, [], (1,), 'a', np.ones(2), {'regularize': False}, 1.5, set()):
        row(f'tr_options {t!r} {method}', lambda: least_squares(lambda x: x - 2, [1.], method=method, tr_options=t))
    for limit in (np.array([2]), np.array([1]), np.array([100]), np.array(2), np.array([2, 3]), np.array([[2]]), [2],
                  np.array([np.inf]), 1e300, 2**70, '2'):
        row(f'max_nfev {limit!r} {method}', lambda: least_squares(lambda x: x - 10, [1.], method=method, max_nfev=limit))
for s in (1e-320, 1e-300, 1e-160, 1e160, 1e300, 1e308):
    for x0 in (0., 1., 1e-320, 1e300):
        row(f'range {s} {x0}', lambda: least_squares(lambda x: s*(x - 2), [x0], method='lm'))

# The names of keyword arguments are the residual function's own.
def named(p, x, self, fun):
    return p[0]*x - self + fun


kw = {'x': np.array([1., 2.]), 'self': np.array([3., 6.]), 'fun': 0.}
for method in ('trf', 'lm'):
    for jac in ('2-point', '3-point', lambda p, x, self, fun: x[:, None]):
        row(f'names {method} {callable(jac) or jac}', lambda: least_squares(named, [1.], jac=jac, method=method, kwargs=kw))
