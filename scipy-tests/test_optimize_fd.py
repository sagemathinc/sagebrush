"""B3626. Compare every OptimizeResult field, including the gradient's last
bit at gtol, and the dtypes that determine the next finite difference."""
import sys
import numpy as np
import scipy.optimize as opt

sys.tracebacklimit = 0


def square(x):
    return x[0] ** 2


def batch(fn, it):
    return np.array(list(it))[:, 0] ** 2


def as_list(fn, it):
    return list(map(fn, it))


def lazy(fn, it):
    return (fn(x) for x in it)


def fields(r):
    row = []
    for k in sorted(r):
        v = r[k]
        if k == 'hess_inv' and hasattr(v, 'todense'):
            v = v.todense()
        if isinstance(v, np.ndarray):
            v = (str(v.dtype), v.tolist())
        elif k == 'fun':
            v = (type(v).__name__, float(v))
        row.append((k, v))
    return repr(row)


def run(solver, dtype, start, method, jac, worker, **options):
    try:
        x = np.array([start], dtype)
        r = solver(square, x, method=method, jac=jac, options=dict(workers=worker, **options))
    except Exception as e:
        if method == 'Newton-CG' and type(e) is ValueError and str(e) == 'Jacobian is required for Newton-CG method':
            return type(e).__name__ + ' ' + str(e)
        print(type(e).__name__, str(e))
        sys.exit(1)
    assert method != 'Newton-CG'
    return fields(r)


def show(dtype, start, method, jac, worker, **options):
    label = (dtype.__name__, start, method, jac, getattr(worker, '__name__', None))
    print(label, run(opt.minimize, dtype, start, method, jac, worker, **options))


# The two reported calls, their serial/map controls, and an explicit weak
# Python float step (which does trigger the fallback at x = 1).
for worker in (map, None):
    show(np.float32, 1., None, None, worker)
for worker in (batch, map):
    show(np.float32, .05, None, 'cs', worker, gtol=.1, maxiter=1)
show(np.float32, 1., None, None, map, eps=2.0 ** -26, maxiter=1)
show(np.float32, 0., None, None, map)
show(np.float32, -.05, None, 'cs', batch, gtol=.099, maxiter=2)

# Exercise both failure modes at different scales and on both sides of zero.
rng = np.random.default_rng(3626)
workers = (map, as_list, batch, lazy)
for i in range(12):
    a = float(rng.uniform(.5, 2.)) * (-1 if i % 2 else 1)
    show(np.float32, a, 'BFGS' if i % 3 else 'CG', None, workers[i % 4], maxiter=1)
    show(np.float32, a / 16, 'BFGS', 'cs', batch, gtol=abs(a / 8), maxiter=1)

# Sagebrush's NumPy refuses half arrays at construction. Check the solver
# port with real binary16 arithmetic under CPython (as in test_optimize_memory)
# and separately check the named refusal in the runtime.
if sys.implementation.name == 'cpython':
    import importlib.util
    import os
    path = os.path.join(os.path.dirname(__file__), '..', 'lib', 'scipy', 'optimize.py')
    spec = importlib.util.spec_from_file_location('sb_optimize', path)
    port = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(port)
else:
    try:
        np.array([1.], np.float16)
    except NotImplementedError as e:
        assert 'float16' in str(e)
    else:
        raise AssertionError('run the float16 rows directly once the dtype is supported')

for method in ('BFGS', 'CG', 'L-BFGS-B', 'Newton-CG'):
    # Newton-CG rejects the Jacobian before calling any worker.
    mappers = (map,) if method == 'Newton-CG' else workers
    for jac in (None, '2-point', '3-point', 'cs'):
        for worker in mappers:
            start = float(rng.uniform(-1.5, 1.5))
            for dtype in (np.float32, np.float64):
                show(dtype, start, method, jac, worker, maxiter=1)
            if sys.implementation.name == 'cpython':
                args = (np.float16, start, method, jac, worker)
                ref = run(opt.minimize, *args, maxiter=1)
                got = run(port.minimize, *args, maxiter=1)
                assert ref == got, (args, ref, got)
