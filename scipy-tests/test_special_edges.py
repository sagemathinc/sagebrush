"""scipy.stats and scipy.special at edges against SciPy (scipy-tests/run.py): Student's t with df = inf (the
standard normal, to a tolerance: Sagebrush's normal is not SciPy's ndtr to the last bit), Pochhammer's symbol past
100 recurrence steps, xlogy and xlog1py at log(0) with NaN and complex arguments, and the Cauchy density where
pi (1 + x^2) would overflow.  Each value's kind is compared exactly, finite values by check()."""
import math
import warnings
import numpy as np
import scipy.stats as st
import scipy.special as sp
from _check import check

warnings.simplefilter("ignore")


def kind(x):
    if x != x:
        return "nan"
    if math.isinf(x):
        return "+inf" if x > 0 else "-inf"
    if x == 0:
        return "-0" if math.copysign(1, x) < 0 else "+0"
    return "f"


def out(label, f, rtol=0.0):
    try:
        v = f()
    except Exception as e:
        print(label, "raises", type(e).__name__)
        return
    a = np.asarray(v)
    if a.dtype.kind == "c":
        print(label, a.dtype, list(a.shape), repr(a.tolist()))
        return
    vals = [float(x) for x in a.ravel().tolist()]
    print(label, a.dtype, list(a.shape), " ".join(kind(x) for x in vals))
    fin = [x for x in vals if kind(x) == "f"]
    if fin:
        if rtol:
            check(label, fin, rtol)
        else:
            print(label, "values", repr(fin))


# 1. t with df = inf: the standard normal, scalar, mixed and frozen
for x in (0.0, 1.0, -2.5, 40.0):
    for m in ("pdf", "logpdf", "cdf", "sf"):
        out("t.%s(%r, inf)" % (m, x), lambda: getattr(st.t, m)(x, np.inf), 1e-14)
for q in (1e-300, 0.01, 0.5, 0.975):
    out("t.ppf(%r, inf)" % q, lambda: st.t.ppf(q, np.inf), 1e-14)
    out("t.isf(%r, inf)" % q, lambda: st.t.isf(q, np.inf), 1e-14)
out("t.cdf mixed df", lambda: st.t.cdf([0.5, 0.5, 0.5], [1, np.inf, 30]), 1e-14)
out("t.stats(inf)", lambda: st.t.stats(np.inf, moments="mvsk"))
out("t(inf).cdf(1)", lambda: st.t(np.inf).cdf(1.0), 1e-14)

# 2. poch: integer orders past 100 steps are finite products where they are, negative orders too
for a, m in ((-200.0, 101.0), (-300.0, -101.0), (-200.0, 100.0), (3.5, 250.0), (-3.5, -250.0), (1e5, 0.5),
             (-5.0, 2.0), (-5.0, 7.0), (0.0, 3.0), (-2.0, -1.0), (-2.5, 101.0), (-150.0, 150.0), (-150.0, 151.0)):
    out("poch(%r, %r)" % (a, m), lambda: sp.poch(a, m), 1e-13)
# (infinite and NaN arguments: each returns at once, Cephes's IEEE values)
inf, nan = np.inf, np.nan
for a, m in ((1.0, inf), (inf, 1.0), (-inf, 2.0), (nan, 1.0), (1.0, nan), (inf, 1e300), (inf, 3.0), (1.0, -inf),
             (1e300, 1e300), (2.0, 1e20), (1e5, 0.5), (1e5, 2.5), (1e8, -0.5), (2e4, -0.75)):
    out("poch(%r, %r)" % (a, m), lambda: sp.poch(a, m), 1e-13)

# 3. xlogy and xlog1py: NaN multipliers, log(0), and complex log(0) as C99's clog with the plain complex product
for f in (sp.xlogy, sp.xlog1py):
    for x, y in [(np.nan, 0.0), (np.nan, -1.0), (1.0, 0.0), (-1.0, 0.0), (np.inf, 0.0), (0.0, 0.0), (0.0, np.nan),
                 (1 + 0j, 0j), (1 + 0j, -1 + 0j), (0j, 0j), (np.nan + 0j, 0j), (-1 + 0j, 0j), (2 + 1j, 0j), (1j, 0j),
                 (1 + 0j, complex(-1, -0.0)), (1 + 0j, -2 + 0j)]:
        out("%s(%r, %r)" % (f.__name__, x, y), lambda: f(x, y))

# 4. the Cauchy density far out: 1/pi/(1 + x^2), subnormal before x^2 overflows
for x in (1e154, 1.3e154, -1e154, 1e150, 5.0, 0.0):
    out("cauchy.pdf(%r)" % x, lambda: st.cauchy.pdf(x))
