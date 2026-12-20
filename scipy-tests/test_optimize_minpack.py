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


for case in [guide, covariance, lambda: seeded('hybr', 327), lambda: seeded('lm', 328), edges,
             lambda: root(func, 1., method='bad'), lambda: root(lambda x: 1, [1, 2]),
             lambda: root(lambda x: 1, [1, 2], method='lm')]:
    try:
        case()
    except Exception as exc:
        print(type(exc).__name__, str(exc))
