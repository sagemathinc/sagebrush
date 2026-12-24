"""scipy.special, scipy.stats and scipy.integrate at the edges of the doubles (subnormal and huge arguments, infinities,
NaN), and the types of their results, against SciPy (scipy-tests/run.py).  Where SciPy loses a value there,
design/python-deviations.md says what Sagebrush gives, and test/scipy-deviations.test.ts pins it."""
import math
import warnings
import numpy as np

import scipy.special as sp
from scipy.integrate import simpson, trapezoid
from scipy.stats import binom, chi2

from _check import check

warnings.simplefilter("ignore")
nan, inf = math.nan, math.inf


def out(label, f):
    try:
        v = f()
    except Exception as e:
        print(label, "raises", type(e).__name__)
        return
    a = np.asarray(v)
    print(label, type(v).__name__, a.dtype, repr(a.tolist()))


# log densities at subnormal x or p, and at a huge n
for x in (5e-324, 1.5e-323, 1e-300, 1e-290, 1e-200, 1.0, 1e4):
    for df in (1e4, 2e4, 1e6, 1e300):
        check("chi2.logpdf %r %r" % (x, df), chi2.logpdf(x, df), 1e-12)
for n in (1000, 1e5):
    for k in (1, 2, 10, 667, 999):
        check("binom.logpmf %r %r" % (k, n), binom.logpmf(k, n, [5e-324, 1e-310, 1e-290, 1e-279, 1e-5, 0.5]), 1e-11, 2e-10)
check("binom.logpmf huge n", binom.logpmf(1, [1e300, 1e301], 0.5), 1e-15)
# digamma beside a pole
for x in (-1, -2, -5, 0):
    for y in (8e-163, 1e-150, 1e-100, -8e-163):
        z = complex(sp.digamma(complex(x, y)))
        check("digamma %d %r" % (x, y), [z.real, z.imag], 1e-14)
# the incomplete beta function of tiny a and b
h = 2.0 ** -58
for a in (1e-313, 1e-300, 3 * h, 1e-20, 1e-10):
    for b in (5 * h, 1e-10, 1e-4, 0.5, 1.0, 3.0):
        check("betaincc %r %r" % (a, b), sp.betaincc(a, b, [1e-5, 0.3, 0.75, 0.99]), 1e-13, 1e-323)
# erf beside the imaginary axis, past |y| = 26
for x in (1e-310, 1e-300, 1e-200, 1e-20):
    for y in (26, 26.5, -26.0):
        z, w = complex(sp.erf(complex(x, y))), complex(sp.erfi(complex(y, x)))
        check("erf %r %r" % (x, y), [z.real, z.imag, w.real, w.imag], 1e-13)
# lambertw's branch, types and infinities
for z in (0, 1, inf, -inf, nan, complex(inf, 1), complex(-inf, 2), complex(nan, 1), complex(-0.0, 0.0)):
    for k in (0, 1, -1, 0.5, -1.7, 1j, nan, inf, 2 ** 70, np.int32(1), True):
        if z == 1:
            out("lambertw %r %r" % (z, k), lambda: "%.12f %.12f" % (sp.lambertw(z, k).real, sp.lambertw(z, k).imag))
        else:
            out("lambertw %r %r" % (z, k), lambda: sp.lambertw(z, k))
for z in (np.complex64(1), np.float32(1), 1.0, np.array([1, 2], "F")):
    for tol in (1e-8, np.float32(1e-8), np.float64(1e-8), 1):
        out("lambertw type %r %r" % (z, tol), lambda: sp.lambertw(z, np.int32(0), tol).dtype.name)
for bad in ("1", None):
    out("lambertw of %r" % (bad,), lambda: sp.lambertw(bad))
out("lambertw tol 1j", lambda: sp.lambertw(1, 0, 1j))
# NaN and infinite degrees and orders
for n in (nan, 0.0, 1.0, 5, inf):
    out("eval_legendre %r 1" % n, lambda: sp.eval_legendre(n, 1.0))
out("eval_legendre nan .5", lambda: sp.eval_legendre(nan, 0.5))
for a, m in ((0, -inf), (-1.0, -inf), (-inf, inf), (-inf, -inf), (inf, -inf), (inf, -1.0), (inf, -0.5), (inf, 2.0), (1.0, -1e5), (2.0, -1e5)):
    out("poch %r %r" % (a, m), lambda: sp.poch(a, m))
for n, k in ((-inf, 1), (-inf, 0.5), (-inf, 0), (-inf, -1.0), (2.0, 1e300), (2.5, 1e300)):
    out("binom %r %r" % (n, k), lambda: sp.binom(n, k) + 0.0)
# the sample rules' types
for y in (np.float32([1, 2, 3, 4]), np.float32([1, 2, 5]), np.int8([100, 100, 50, 100]), np.array([1, 2, 3], "F"), [1.0, 2.0, 5.0, 7.0, 1.0]):
    for dx in (1, 2.5, np.int8(100), np.float32(0.5), np.float64(0.5), True, np.uint8(200)):
        t = "%s %d %r" % (np.asarray(y).dtype, len(y), dx)
        if np.asarray(y).dtype != "int8":
            out("trapezoid " + t, lambda: trapezoid(y, dx=dx))
        out("simpson type " + t, lambda: np.asarray(simpson(y, dx=dx)).dtype.name)
        # (SciPy's simpson of int8 samples 100 or 200 apart in int8 or uint8 wraps around)
        if np.asarray(y).dtype != "int8" or not isinstance(dx, (np.int8, np.uint8)):
            check("simpson " + t, np.real(simpson(y, dx=dx)), 1e-6)
out("simpson", lambda: simpson(np.float32([1, 2, 3, 4]), dx=np.int8(100)))
for x in ([0.0, 1.0, 2.0], [0, 1, 2], np.float32([0, 1, 2])):
    out("trapezoid complex64 %r" % (x,), lambda: trapezoid(np.array([1, 2, 3], "F"), x=x))
    out("trapezoid float32 %r" % (x,), lambda: trapezoid(np.array([1, 2, 3], "f"), x=x))
# logsumexp's type
for a in (np.empty(0, "f"), np.empty(0), np.float32([1, 2]), [1, 2]):
    for b in (None, 2, 2.0, np.float32(2), np.float64(2), np.int8(2), True, np.array(2)):
        out("logsumexp type %r %r" % (a, b), lambda: sp.logsumexp(a, b=b).dtype.name)
out("logsumexp empty b", lambda: sp.logsumexp(np.empty(0, "f"), b=2))
