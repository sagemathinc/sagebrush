"""The Rosenbrock function's derivatives at integer points: float64, nothing truncated or overflowed, against SciPy
(scipy-tests/run.py)."""
import math
import warnings
import numpy as np

from scipy.optimize import rosen_der, rosen_hess, rosen_hess_prod

warnings.simplefilter("ignore")


def out(label, f):
    try:
        v = f()
    except Exception as e:
        print(label, "raises", type(e).__name__)
        return
    for a in (v if isinstance(v, tuple) else (v,)):
        a = np.asarray(a)
        print(label, a.dtype, list(a.shape), repr(a.tolist()))


for x in ([0, 0], [1, 2, 3], [2 ** 31, 2], [-3, 5, 0, 7], [True, False], [1.5, 2.0, -0.5]):
    for dt in (None, "int64", "int8", "float32"):
        if dt == "int8" and max(x) > 100:
            continue
        a = np.array(x) if dt is None else np.array(x).astype(dt)
        p = [0.25 * (i + 1) for i in range(len(x))]
        out("rosen_der %s %s" % (x, dt), lambda: rosen_der(a))
        out("rosen_hess %s %s" % (x, dt), lambda: rosen_hess(a))
        out("rosen_hess_prod %s %s" % (x, dt), lambda: rosen_hess_prod(a, p))
