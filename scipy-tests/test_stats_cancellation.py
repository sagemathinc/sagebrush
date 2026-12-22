"""scipy.stats and scipy.special where an answer is the small difference of large numbers: the binomial pmf for large n
and the incomplete beta function's small tail for a tiny shape, against SciPy (scipy-tests/run.py).  SciPy's chi2.pdf loses
digits for a large df (chi2.pdf(1e10, 1e10) is off by 3e-6): test/scipy-stats.test.ts has it, against mpmath."""
import math
import warnings
import numpy as np

import scipy.special as sp
import scipy.stats as st
from _check import check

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


def near(label, f, rtol=2e-13):
    v = np.asarray(f(), dtype=float)
    print(label, v.dtype, list(v.shape), np.isfinite(v).tolist())
    check(label, v[np.isfinite(v)] if v.ndim else [v] if np.isfinite(v) else [], rtol)


# (SciPy's own pmf is off by up to 1e-8 above n = 10^6)
for n in (1000, 1001, 10 ** 4, 10 ** 6, 10 ** 9, 10 ** 12, 2 ** 53):
    for p in (0.5, 0.3, 1e-3, 0.999):
        sd = math.sqrt(n * p * (1 - p))
        k = np.floor(n * p + np.array([-2.0, -1.0, 0.0, 0.5, 2.0]) * sd)
        near("binom.pmf n %d p %s" % (n, p), lambda: st.binom.pmf(k, n, p), 1e-6 if n > 10 ** 6 else 1e-11)
near("binom.pmf n 2**53", lambda: st.binom.pmf(2 ** 52, 2 ** 53, 0.5))
near("binom.logpmf small", lambda: st.binom.logpmf([0, 1, 2, 999, 1000], 1000, 1e-7))
out("binom.pmf ends", lambda: st.binom.pmf([0, 5000, 5001, -1, 2.5], 5000, [[0.0], [1.0]]))
for a in (1e-300, 1e-100, 1e-20, 1e-10, 1e-5, 9e-4):
    for b in (1e-20, 1e-4, 0.5, 1.0, 1.5, 7.0):
        x = np.array([1e-300, 1e-100, 1e-21, 1e-6, 0.01, 0.1])
        near("betaincc %s %s" % (a, b), lambda: sp.betaincc(a, b, x))
        near("betainc %s %s" % (a, b), lambda: sp.betainc(a, b, x))
        if a < 1e-20 and b < 1e-3:
            continue  # (SciPy's I_x(1e-20, 1e-300) isn't b / (a + b), all the mass being at 0 and 1)
        near("betainc swapped %s %s" % (b, a), lambda: sp.betainc(b, a, [0.5, 0.75, 1 - 2.0 ** -20, 1 - 2.0 ** -53]))
        near("betaincc swapped %s %s" % (b, a), lambda: sp.betaincc(b, a, [0.5, 0.75, 1 - 2.0 ** -20, 1 - 2.0 ** -53]))
near("f tails", lambda: [st.f.sf(1, 1e-20, 1), st.f.sf(1, 1e-5, 1), st.f.cdf(1, 2, 1e-16), st.f.cdf(1, 2, 1e-6)])
out("f infinite", lambda: st.f.cdf(1.0, [1.0, math.inf, 2.0, math.inf], [math.inf, 1.0, 3.0, math.inf])[[0, 1, 3]])
out("f infinite sf", lambda: st.f.sf(1.0, [1.0, math.inf], [math.inf, 1.0]))
