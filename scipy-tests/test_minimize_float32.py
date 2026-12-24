"""minimize and its fmin forms from a float32 x0 without a gradient: the finite differences' step is a float64."""
import warnings
import numpy as np
from scipy import optimize as o

warnings.simplefilter("ignore")
tests = {"rosen": (o.rosen, [-1.2, 1]), "far": (lambda x: (x[0] - 1)**2 + (x[1] - 2.5)**2, [2, 0]),
         "squares": (lambda x: (x**2).sum(), [1, 2, 3, 4])}
for name, (f, x0) in tests.items():
    for method in ("CG", "BFGS", "L-BFGS-B", "Nelder-Mead", None):
        r = o.minimize(f, np.array(x0, dtype="f4"), method=method)
        print(name, method, r.success, r.status, r.x.dtype, np.round(r.x, 2).tolist())
    r = o.minimize(f, np.array(x0, dtype=float), method="BFGS")
    print(name, "float64", r.success, r.status, (np.round(r.x, 3) + 0.0).tolist())
print(np.round(o.fmin_cg(tests["far"][0], np.array([2, 0], "f4"), disp=0), 3).tolist())
print(np.round(o.fmin_bfgs(tests["far"][0], np.array([2, 0], "f4"), disp=0), 3).tolist())
print(np.round(o.approx_fprime(np.array([1, 2], "f4"), o.rosen), 3).tolist())
