"""SciPy 1.18.1, all printed fields and the unrounded contents of every array."""
import sys
import warnings
sys.tracebacklimit = 0
import numpy as np
from scipy.optimize import root


def show(r):
    print(r)
    for k, v in r.items():
        if isinstance(v, np.ndarray):
            print(k, v.dtype, v.tolist())


# sp-optimize 1393-1419
def func(x):
    return x + 2 * np.cos(x)


def func2(x):
    f = [x[0] * np.cos(x[1]) - 4,
         x[1]*x[0] - x[1] - 5]
    df = np.array([[np.cos(x[1]), -x[0] * np.sin(x[1])],
                   [x[1], x[0] - 1]])
    return f, df


def guide():
    sol = root(func, 0.3)
    print(sol.x)
    print(sol.fun)
    show(sol)
    for method in ('hybr', 'lm'):
        show(root(func2, [1, 1], method=method, jac=True))
        show(root(lambda x: func2(x)[0], [1, 1], method=method))


def pair(x, a, b):
    return [x[0]**2 + x[1] - a, b * (x[0] - x[1]**2)]


def derivative(x, a, b):
    return np.array([[2*x[0], 1.0], [b, -2*b*x[1]]])


def seeded(method, seed):
    rng = np.random.default_rng(seed)
    for i in range(12):
        a, b, u, v = rng.uniform(0.125, 3.0, 4)
        opts = dict(factor=0.1 if i % 2 else 100, eps=1e-10 if i == 2 else 0)
        if i % 4 == 1:
            opts['diag'] = [1.0, 2.0]
        if i == 8:
            opts['maxfev' if method == 'hybr' else 'maxiter'] = 4
        jac = None if i % 2 == 0 else derivative
        if i == 3:
            opts['col_deriv'] = True
            jac = lambda x, a, b: derivative(x, a, b).T
        print(method, i)
        show(root(pair, [u, v], (a, b), method, jac, tol=1e-11, options=opts))


def covariance():
    rng = np.random.default_rng(98)
    for n in [2, 4, 5]:
        a = rng.uniform(-2., 2., n)
        b = rng.uniform(-3., 3., n)
        show(root(lambda x: x**2 + a*np.roll(x, 1) - b, np.ones(n)*2., method='lm'))


def edges():
    for method in ('hybr', 'lm'):
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter('always')
            root(lambda x: x-1, 0., method=method, options={'disp': True}, callback=lambda x: None)
            print([(w.category.__name__, str(w.message)) for w in caught])
    show(root(lambda x: x**2 - 2, [1., 2., 3.], options={'band': (0, 0)}))
    show(root(lambda x: np.ones(2), [0., 0.]))
    show(root(lambda x: x**2 - 2, [-1., 1.], options={'xtol': 0}))
    show(root(lambda x: [x[0] - 1, 2*x[0] + 1], 0, method='lm'))
    show(root(lambda x: [x[0], 0.0], [2., 1.], method='lm'))


class Index:
    def __init__(self, n):
        self.n = n

    def __index__(self):
        return self.n

    def __repr__(self):
        return f"Index({self.n})"


def attempt(name, call):
    print(name)
    try:
        show(call())
    except Exception as exc:
        print(type(exc).__name__, str(exc))


def arguments():
    """What _minpackmodule.c accepts, and the paths NaN, zero and huge data take."""
    f = lambda x: np.array([x[0]**2 + x[1] - 3, x[0] - x[1]**2 + 1])
    J = lambda x: np.array([[2*x[0], 1.], [1., -2*x[1]]])
    nan, inf = float('nan'), float('inf')

    def mutate(x):
        r = f(x)
        x.fill(9)
        return r

    for m in ('hybr', 'lm'):
        limit = 'maxfev' if m == 'hybr' else 'maxiter'
        for value in (Index(5), np.int64(6), True, -1, 5.0, None, '5', [1, 1]):
            attempt(f'{m} {limit}', lambda: root(f, [1., 2.], method=m, options={limit: value}))
        for value in (0, 1, Index(1), 1.0, None):
            attempt(f'{m} col_deriv', lambda: root(f, [1., 2.], method=m, jac=J, options={'col_deriv': value}))
        for name, value in (('eps', nan), ('eps', Index(1)), ('eps', '1'), ('factor', Index(5)), ('factor', '5'),
                            ('xtol', nan), ('xtol', inf), ('diag', 1.0), ('diag', (1, 1)), ('diag', np.array([1., 2.]))):
            attempt(f'{m} {name}', lambda: root(f, [1., 2.], method=m, options={name: value}))
        if m == 'hybr':
            for value in ((1, 1), (1.5, 0), (Index(1), Index(1)), (1,), 1):
                attempt('band', lambda: root(f, [1., 2.], options={'band': value}))
        for x0 in (range(1, 3), [True, True], [[1., 2.]], np.array([1, 2], 'f'), np.array([1.5, 2], dtype=object),
                   [1j, 2.], [nan, 1.], [inf, 1.], [-0.0, 0.0]):
            attempt(f'{m} x0', lambda: root(f, x0, method=m))
        for g in (lambda x: f(x).astype('f'), lambda x: np.round(f(x)).astype(int), mutate, lambda x: f(x)[None],
                  lambda x: f(x) + 0j, lambda x: np.full(2, nan), lambda x: np.array([nan, 0.]),
                  lambda x: f(x) * 1e160, lambda x: f(x) * 1e-170, lambda x: -np.zeros(2), lambda x: range(2)):
            attempt(f'{m} fun', lambda: root(g, [1., 2.], method=m))
            attempt(f'{m} fun, jac', lambda: root(g, [1., 2.], method=m, jac=J))
        attempt(f'{m} scalar fun', lambda: root(lambda x: float(x[0]**2 - 2), 3.0, method=m))
        # A zero or rank-one Jacobian: the rotation with tau = 1 is sin = 1, cos = 0.
        for K in (np.zeros((2, 2)), np.ones((2, 2)), np.array([[0., 1.], [0., 1.]]), np.full((2, 2), nan)):
            attempt(f'{m} singular', lambda: root(f, [1., 2.], method=m, jac=lambda x: K))
        attempt(f'{m} singular 3', lambda: root(lambda x: np.floor(x*x) - 2, [1., 2.5, 3.], method=m))
    # The forward step of lm: eps=0 means the double epsilon whatever the dtype.
    attempt('lm f4', lambda: root(lambda x: (x**2 - 2).astype('f'), np.array([1, 3], 'f'), method='lm'))


for case in [guide, covariance, lambda: seeded('hybr', 327), lambda: seeded('lm', 328), edges, arguments,
             lambda: root(func, 1., method='bad'), lambda: root(lambda x: 1, [1, 2]),
             lambda: root(lambda x: 1, [1, 2], method='lm')]:
    try:
        case()
    except Exception as exc:
        print(type(exc).__name__, str(exc))


# Values near both ends of the float range, NaN at a later call, sizes, a
# covariance beyond the floats, and options named as a parameter.
warnings.simplefilter('always')
warnings.showwarning = lambda message, category, *rest, **more: str(message).endswith('matmul') and print(message)


def row(name, call):
    try:
        r = call()
        cov = r.get('cov_x')
        print(name, r.success, r.status, r.nfev, r.x.tolist(), r.fun.tolist(), r.fjac.tolist(), r.qtf.tolist(),
              None if cov is None else cov.tolist())
    except Exception as exc:
        print(name, type(exc).__name__, exc)


for s in (1e-320, 5e-324, 1e-310, 1e-300, 1e-200, 1e-160, 1e-155, 1., 1e155, 1e200, 1e300, 1e308):
    f = lambda x: np.array([s*(x[0] + x[1] - 3), x[0]*x[1] - 2])
    J = lambda x: np.array([[s, s], [x[1], x[0]]])
    for method in ('hybr', 'lm'):
        for x0 in (0., 1., -3., 1e-320, 1e300, 1e-300):
            row(f'range {s} {x0} {method}', lambda: root(lambda x: s*(x - 2), [x0], method=method))
        for x0 in ([1., 5.], [0., 0.]):
            for jac in (None, J):
                row(f'range 2 {s} {x0} {method}', lambda: root(f, x0, method=method, jac=jac))
for method in ('hybr', 'lm'):
    for bad in (np.nan, np.inf, -np.inf):
        for at in (1, 2, 3, 4, 5, 6, 7, 9):
            calls = []

            def late(x):
                calls.append(0)
                return np.array([bad, x[1]]) if len(calls) >= at else np.array([x[0] - 2, x[1] - 3])
            row(f'late {bad} {at} {method}', lambda: root(late, [1., 1.], method=method))
    for n in (1, 2, 3):
        for m in range(5):
            row(f'size {method} {n} {m}', lambda: root(lambda x: [x[0] - i - 1 for i in range(m)], [0.]*n, method=method))
            row(f'jac size {method} {n} {m}', lambda: root(lambda x: [x[0] - i - 1 for i in range(n)], [0.]*n,
                                                           method=method, jac=lambda x: np.ones((n, m))))
r = root(lambda x: [], [1.], jac=lambda x: [[1.]])
print([k for k in r], r.njev, r.nfev, r.message, r.fjac.shape, r.r.shape, r.fun.shape)
with np.errstate(over='raise'):
    row('covariance', lambda: root(lambda x: 1e-160*(x - 2), [1.], method='lm'))
warnings.showwarning = lambda message, category, *rest, **more: print(category.__name__, message)
for method in ('hybr', 'lm'):
    for name in ('meth', 'fun', 'x0', 'args', 'jac', 'func', 'method', 'opts', 'options', 'callback', 'tol', 'ftol',
                 'x', 'self', 'col_deriv', 'band', 'epsfcn', 1):
        row(f'option {name} {method}', lambda: root(lambda x: x - 2, [1.], method=method, options={name: None}))
