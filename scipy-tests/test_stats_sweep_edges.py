"""Exact SciPy 1.18.1 comparisons for discrete tails, masked extrema and sample reductions."""
import sys
import warnings

import numpy as np
from scipy import stats

sys.tracebacklimit = 0
warnings.simplefilter("ignore")


def check(label, fn):
    try:
        v = fn()
        print(label, type(v).__name__, v.dtype, v.shape, v.tolist())
    except Exception as exc:
        print(label, type(exc).__name__, str(exc))


b = stats.binom
check("upper", lambda: b.ppf(0.9999999999999999, 1000, .5))
check("sparse", lambda: b.cdf([31, 32], 8*10**15, 4.05e-15))
check("upper adjacent", lambda: b.ppf([1 - 2.**-i for i in range(46, 54)], 1000, .5))
for fn in (b.ppf, b.isf):
    check("plateau " + fn.__name__, lambda: fn(1 - 2.**-53, [500, 1000, 2000, 5000, 10000], .5))
check("sparse sf", lambda: b.sf([1, 29, 30, 31, 32, 33], 10**10, 3.24e-9))
