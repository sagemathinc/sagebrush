"""scipy.special's limits, branches and result types at degenerate arguments, against SciPy (scipy-tests/run.py).
binom(inf, 20) and beta(inf, inf) aren't here: SciPy gives nan, Sagebrush the limits, inf and 0."""
import math
import warnings
import numpy as np

import scipy.special as sp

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


nan, inf = math.nan, math.inf
for z in (0, 0.0, complex(0, -0.0), [0, 0j]):
    for k in (-2, -1, 0, 1, 3):
        out("lambertw %r %d" % (z, k), lambda: sp.lambertw(z, k))
W = sp.lambertw(np.array([complex(-0.25, -0.0), complex(-0.25, 0.0), complex(-0.1, -0.0)]), -1)
print("lambertw real branch", W.imag.tolist(), np.round(W.real, 12).tolist())
out("lambertw tol", lambda: sp.lambertw(1, tol=[0.01, 1e-8]).real.round(12))
out("lambertw tol 2-d", lambda: sp.lambertw([1, 2], tol=[[1e-8], [1e-8]]).real.round(12))
for n in (0, -1, 0.0, -1.0, 2, 2.0, 3, True, np.int8(2), np.float32(2)):
    # (P_3(0.5) is -0.4375, which SciPy misses by one unit in the last place: test/packs/polynomials_orthopoly.py)
    h = 0.75 if n == 3 else 0.5
    for x in (nan, h, np.float32(h), np.array([h, 0.25], dtype=np.float32), [h, nan]):
        out("eval_legendre %r %r" % (n, x), lambda: sp.eval_legendre(n, x))
for a in (-1.0, -3.0, -1e5, nan, 0.0, 2.0):
    for m in (0.0, 1e10, 12.0):
        if a != 2.0 and not (a == -1e5 and m == 12.0):
            out("poch %r %r" % (a, m), lambda: sp.poch(a, m))
for n in (1.0, 2.5, 3.0, inf):
    for k in (inf, -inf, 0.0, 1.0, -1.0, -2.0, 2.5):
        if math.isinf(n) or math.isinf(k):
            out("binom %r %r" % (n, k), lambda: sp.binom(n, k))
for dt in ("float32", "float64", "int32"):
    out("logsumexp empty %s" % dt, lambda: sp.logsumexp(np.empty(0, dtype=dt)))
    out("logsumexp empty axis %s" % dt, lambda: sp.logsumexp(np.empty((0, 2), dtype=dt), axis=0))
