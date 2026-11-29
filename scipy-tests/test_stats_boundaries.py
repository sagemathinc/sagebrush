"""scipy.stats and scipy.special at their boundaries against SciPy (scipy-tests/run.py):
zscore and describe when ddof exhausts or exceeds the observations, beta and betaln with a NaN beside a pole, and
the binomial quantile at an exact cdf value.  Every value is compared exactly (repr)."""
import math
import warnings
import numpy as np
import scipy.stats as st
import scipy.special as sp

warnings.simplefilter("ignore")


def out(label, f):
    try:
        v = f()
    except Exception as e:
        print(label, "raises", type(e).__name__)
        return
    a = np.asarray(v)
    print(label, a.dtype, list(a.shape), repr(a.tolist()))


# 1. zscore: no degrees of freedom left (count <= ddof) is nan, as SciPy's std there
for ddof in (0, 1, 1.5, 2, 3, 5):
    out("zscore [1, 2] ddof %s" % ddof, lambda: st.zscore([1.0, 2.0], ddof=ddof))
    out("zscore [1, 2] axis None ddof %s" % ddof, lambda: st.zscore([1.0, 2.0], axis=None, ddof=ddof))
out("zscore constant", lambda: st.zscore([1.0, 1.0]))
out("zscore constant ddof 2", lambda: st.zscore([1.0, 1.0], ddof=2))
out("zscore single ddof 1", lambda: st.zscore([3.0], ddof=1))
M = np.array([[1.0, 2.0, 4.0], [3.0, 5.0, np.nan]])
for axis in (0, 1, -1, None):
    for ddof in (1, 2, 3):
        out("zscore 2-d axis %s ddof %d" % (axis, ddof), lambda: st.zscore(M, axis=axis, ddof=ddof))
        out("zscore 2-d omit axis %s ddof %d" % (axis, ddof), lambda: st.zscore(M, axis=axis, ddof=ddof, nan_policy="omit"))
out("zscore omit two values ddof 2", lambda: st.zscore([1.0, 2.0, np.nan], ddof=2, nan_policy="omit"))
out("zscore omit three values ddof 2", lambda: st.zscore([1.0, 2.0, np.nan, 4.0], ddof=2, nan_policy="omit"))

# 2. describe's variance: the second moment times n / (n - ddof), inf at ddof = n, negative past it
for ddof in (0, 1, 2, 3, 4):
    out("describe [1, 2] ddof %d" % ddof, lambda: st.describe([1.0, 2.0], ddof=ddof).variance)
    out("describe [5] ddof %d" % ddof, lambda: st.describe([5.0], ddof=ddof).variance)
    out("describe [5, 5] ddof %d" % ddof, lambda: st.describe([5.0, 5.0], ddof=ddof).variance)
D = np.array([[1.0, 2.0], [3.0, 5.0], [0.25, 7.5]])
for axis in (0, 1, None):
    for ddof in (0, 1, 2, 3, 4, 7):
        out("describe 2-d axis %s ddof %d" % (axis, ddof), lambda: st.describe(D, axis=axis, ddof=ddof).variance)
out("describe ordinary", lambda: st.describe([0.1, 0.7, 0.3, 1.9, 2.2, 0.15]).variance)
out("describe ordinary ddof 0", lambda: st.describe([0.1, 0.7, 0.3, 1.9, 2.2, 0.15], ddof=0).variance)
out("describe axis None", lambda: st.describe(np.arange(10.0) / 7, axis=None).variance)

# 3. beta and betaln: a nonpositive integer (or -inf) beside a NaN is the pole, inf; any other NaN is nan
V = [0.0, -0.0, -1.0, -2.0, -1e20, -np.inf, 0.5, -1.5, 1.0, np.inf, np.nan]
for f in ("beta", "betaln"):
    for v in V:
        out("%s(%r, nan)" % (f, v), lambda: getattr(sp, f)(v, np.nan))
        out("%s(nan, %r)" % (f, v), lambda: getattr(sp, f)(np.nan, v))
    out("%s broadcast" % f, lambda: getattr(sp, f)([[0.0], [1.0], [-2.0]], [np.nan, 2.0]))

# 4. the binomial quantile where q is exactly a cdf value (p = 1/2: a sum of binomial coefficients over 2^n, exact
# as a double): the least k with cdf(k) >= q
for n, k in ((3, 1), (4, 1), (5, 2), (7, 3), (9, 4), (20, 9)):
    q = sum(math.comb(n, j) for j in range(k + 1)) / 2 ** n
    out("binom.ppf at cdf(%d), n %d" % (k, n), lambda: st.binom.ppf(q, n, 0.5))
out("binom.ppf(.5, 3, .5)", lambda: st.binom.ppf(0.5, 3, 0.5))
out("binom.ppf(.875, 3, .5)", lambda: st.binom.ppf(0.875, 3, 0.5))
out("binom.ppf(.125, 3, .5)", lambda: st.binom.ppf(0.125, 3, 0.5))
out("binom.isf(.5, 3, .5)", lambda: st.binom.isf(0.5, 3, 0.5))
out("binom.ppf grid", lambda: st.binom.ppf([0.001, 0.1, 0.5, 0.9, 0.999], [[10], [50], [200], [1000]], [[0.3], [0.77], [0.01], [0.4]]))
out("binom.isf grid", lambda: st.binom.isf([0.001, 0.1, 0.5, 0.9, 0.999], [[10], [50], [200], [1000]], [[0.3], [0.77], [0.01], [0.4]]))
out("binom.isf edges", lambda: st.binom.isf([0.0, 1.0, 1.5, -0.1], 5, 0.5))
for n, p, k in ((5, 0.5, 1), (50, 0.3, 15), (200, 0.01, 2), (1000, 0.4, 400)):
    out("binom.ppf(cdf(%d)), n %d, p %r" % (k, n, p), lambda: st.binom.ppf(st.binom.cdf(k, n, p), n, p))
