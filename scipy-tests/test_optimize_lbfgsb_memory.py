"""L-BFGS-B's working memory, bounded apart from its formula: under CPython this
repository's lib/scipy/optimize.py itself, loaded by path with real NumPy, is
traced with tracemalloc, and each minimize call's peak, everything it holds at
once (its work arrays, the result's s, y and rho, a finite-difference gradient's
scratch, the function's own temporaries), must be at most the one admission
L-BFGS-B charges.  Under Sagebrush the same calls run admitted.  Either way each
line is the case and "ok", so the two runs print the same."""
import os
import numpy as np
try:
    import tracemalloc
    import importlib.util
    spec = importlib.util.spec_from_file_location("sb_optimize", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib", "scipy", "optimize.py"))
    opt = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(opt)
except ImportError:
    tracemalloc = None
    from scipy import optimize as opt

WHAT = "L-BFGS-B's working memory"
charged = [0]
admit = opt._admit


def spy(nbytes, what):
    if what == WHAT:
        charged[0] = max(charged[0], nbytes)
    admit(nbytes, what)


opt._admit = spy


def q(x):
    return float(np.dot(x - 1.0, x - 1.0))


def qfg(x):
    return q(x), 2.0 * (x - 1.0)


def ros(x):
    return float(np.sum(100.0 * (x[1:] - x[:-1] ** 2) ** 2 + (1 - x[:-1]) ** 2))


CASES = []
for n in (2, 64, 1024):
    for m in (1, 10, 30):
        CASES.append(("jac=True n=%d m=%d" % (n, m), qfg, np.zeros(n), dict(jac=True, options={"maxcor": m})))
        CASES.append(("rosen_der bounds n=%d m=%d" % (n, m), ros, np.full(n, 0.5),
                      dict(jac=opt.rosen_der, bounds=[(0.6, 2.0)] * n, options={"maxcor": m, "maxiter": 40})))
    CASES.append(("2-point bounds n=%d" % n, q, np.zeros(n), dict(bounds=[(0.5, 2.0)] * n, options={"maxiter": 20})))
    CASES.append(("3-point bounds n=%d" % n, ros, np.full(n, 0.5),
                  dict(jac="3-point", bounds=[(0.6, 2.0)] * n, options={"maxiter": 10, "maxcor": 3})))
# fixed variables removed (finite differences): each evaluation rebuilds the whole x around the free ones
CASES.append(("fixed bounds 2-point n=2048", lambda x: (x[0] - 1.0) ** 2, np.zeros(2048),
              dict(jac="2-point", bounds=opt.Bounds(np.zeros(2048), np.array([2.0] + [0.0] * 2047)),
                   options={"maxcor": 1})))
for name, f, x0, kw in CASES:
    charged[0] = 0
    if tracemalloc is not None:
        tracemalloc.start()
        base = tracemalloc.get_traced_memory()[0]
    r = opt.minimize(f, x0, method="L-BFGS-B", **kw)
    if tracemalloc is not None:
        peak = tracemalloc.get_traced_memory()[1] - base
        tracemalloc.stop()
        assert charged[0] > 0 and peak <= charged[0], (name, peak, charged[0])
    print(name, "ok", r.x.shape)
