"""Hypothesis tests against SciPy 1.18.1."""
import sys
sys.tracebacklimit = 0
import warnings
import numpy as np
from scipy import stats
from _check import check

warnings.simplefilter("ignore")


def result(label, r, tol=2e-12):
    print(label, type(r).__name__, r._fields, len(r))
    check(label + " statistic", r.statistic, tol, 2e-15)
    check(label + " pvalue", r.pvalue, tol, 2e-15)


x = [1, 2, 3, 4, 5, 6, 7, 8]
for test in (stats.skewtest, stats.kurtosistest, stats.normaltest, stats.shapiro):
    name = test.__name__
    result(name, test(x))
    result(name + " outlier", test(x[:-1] + [8000]))
    result(name + " short", test([1, 2]))
    result(name + " constant", test([3]*10))
    result(name + " rows", test(np.arange(8).reshape(2, 4), axis=1))
    a = np.array([x + [np.nan], x + [50]])
    result(name + " omit", test(a, axis=1, nan_policy="omit", keepdims=True))
    result(name + " propagate", test(a.T, axis=0))
for alt in ("less", "greater"):
    result("skew " + alt, stats.skewtest(x, alternative=alt))
    result("kurtosis " + alt, stats.kurtosistest(list(range(20)), alternative=alt))
result("three", stats.shapiro([1., 2., 4.]))
result("five", stats.shapiro([8, 3, 1, 9, 10]))
result("large", stats.shapiro(np.arange(40)**2))
for a in (x, x + [20], x + [8000], [1]*5):
    r = stats.anderson(a)
    print(type(r).__name__, r._fields, r.fit_result.success, r.fit_result.message)
    check("fit", r.fit_result.params, 2e-14)
    print(r.critical_values.tolist(), r.significance_level.tolist())
    check("anderson", r.statistic, 2e-12)
    result("interpolation", stats.anderson(a, "norm", method="interpolate"))


def ks(label, r):
    result(label, r)
    print("location", r.statistic_location, "sign", r.statistic_sign)


print(stats.ks_1samp([.5], lambda x: x))
print(stats.ks_2samp([1, 2], [1, 2]))
sample = [-2., -1., -.2, .1, .2, .3, .45, .5, .8, 1.5]
for method in ("auto", "exact", "approx", "asymp"):
    ks(method, stats.kstest(sample, "norm", method=method))
    ks("callable " + method, stats.ks_1samp(sample, stats.norm.cdf, args=(0.25, .9), method=method))
ks("cdf tie", stats.ks_1samp([.25, .75], lambda x: x, alternative="two-sided"))
ks("uniform", stats.kstest([1, 2, 3, 4, 7], "uniform", args=(1, 7)))
ks("expon", stats.kstest(x, "expon", args=(0, 5)))
ks("omit", stats.ks_1samp(sample + [np.nan], stats.norm.cdf, nan_policy="omit"))
for alt in ("two-sided", "less", "greater"):
    ks(alt, stats.ks_1samp(sample, stats.norm.cdf, alternative=alt))
    for method in ("exact", "asymp"):
        ks("equal " + alt + method, stats.ks_2samp(x, np.arange(4, 12), alt, method))
        ks("ties " + alt + method, stats.kstest(x, [3, 3, 5, 7, 7, 8, 10], alternative=alt, method=method))
ks("two axis", stats.ks_2samp([x, x], [x, x[::-1]], axis=1, keepdims=True))
ks("empty", stats.ks_2samp([], x))
for dist, values in [(stats.kstwo(10), [.04, .05, .07, .1, .2, .3, .5, .75, .95, 1.]),
                     (stats.kstwobign, [0, .1, .5, .82, .95, 1, 2, 4, 10])]:
    check("cdf", dist.cdf(values), 2e-12)
    check("sf", dist.sf(values), 2e-12)
    check("density", dist.pdf(values), 1e-8)
    check("ppf", dist.ppf([.001, .5, .999]), 2e-11)
    check("isf", dist.isf([.001, .5, .999]), 2e-11)
check("finite upper quantiles", stats.kstwo.isf([.0001, .001], [150, 501]), 2e-11)
check("finite", stats.kstwo.sf([.018, .15, .12, .17, .011, .03, .07, .1, .3],
                              [80, 90, 141, 141, 500, 1000, 1000, 1000, 0]), 3e-11)


def mgc(label, x, y, seed, **kw):
    r = stats.multiscale_graphcorr(x, y, reps=11, random_state=seed, **kw)
    print(label, type(r).__name__, r._fields, r.stat == r.statistic, r.statistic, r.pvalue, r.mgc_dict["opt_scale"])
    check(label + " map", r.mgc_dict["mgc_map"], 0)
    print(label, "permutation bytes", r.mgc_dict["null_dist"].tobytes().hex())


a = np.arange(8)
b = np.array([0, 2, 6, 1, 3, 4, 7, 5])
mgc("local", a, a**2, 1234)
mgc("generator", a, b, np.random.default_rng(765))
mgc("two sample", a, b[:6], np.random.RandomState(19))
mgc("explicit two sample", a, b, 22, is_twosamp=True)
mgc("constant", a, np.zeros(8), 42)
mgc("distance", np.abs(a[:, None]-a), np.abs(b[:, None]-b), 27, compute_distance=None)
mgc("multivariate", np.column_stack((a, b)), b/3, 71)

# Pin result representations and edge cases independently of the numeric checks.
for test in (stats.normaltest, stats.skewtest, stats.kurtosistest, stats.shapiro):
    print(test([1, 2]))
    result("float32 " + test.__name__, test(np.arange(8, dtype=np.float32)), 3e-6)
print(stats.anderson(np.arange(8)))
check("fit nllf", stats.anderson(np.arange(8)).fit_result.nllf(), 2e-13)
print(stats.multiscale_graphcorr(np.arange(5), np.arange(5), reps=0, random_state=1))
print(stats.shapiro([2, 3, 5, 1, 2]))
print(stats.ks_2samp(np.arange(8), np.arange(9), alternative="less"))
ks("unequal overflow", stats.ks_2samp(np.arange(600), np.arange(601)+10, alternative="greater"))
ks("two ties", stats.ks_2samp([3, 5, 7], [1, 4, 8]))
ks("t cdf", stats.kstest(sample, "t", args=(5,)))
ks("two small", stats.ks_2samp([1], [3], method="asymp"))
ks("cdf axis", stats.kstest(np.array([sample, sample]).T, "norm", axis=0))
result("interior p", stats.anderson([1, 2, 3, 4, 5, 6, 7, 15], method="interpolate"))
for bad in (lambda: stats.shapiro([[1, 2], [3, 4]], axis=1),
            lambda: stats.skewtest(x, alternative="invalid"),
            lambda: stats.normaltest(x + [np.nan], nan_policy="raise"),
            lambda: stats.ks_1samp(x, stats.norm.cdf, method="invalid"),
            lambda: stats.ks_2samp(x, x, method="approx"),
            lambda: stats.kstest(x, "unknown"),
            lambda: stats.multiscale_graphcorr(a, b, reps=-1),
            lambda: stats.multiscale_graphcorr(a[:4], b[:4])):
    try:
        bad()
    except Exception as exc:
        print(type(exc).__name__, str(exc))

# Reproducible versions of the docstring examples.
rng = np.random.default_rng(9781234521)
result("anderson uniform", stats.anderson(rng.random(size=35), dist="norm", method="interpolate"))
mixture = np.concatenate((rng.normal(0, 1, size=1000), rng.normal(2, 1, size=1000)))
result("normal mixture", stats.normaltest(mixture))
result("normal sample", stats.shapiro(stats.norm.rvs(loc=5, scale=3, size=100, random_state=rng)))
ks("shifted", stats.ks_1samp(stats.norm.rvs(size=100, loc=.5, random_state=rng), stats.norm.cdf,
                            alternative="less"))
ks("unequal", stats.ks_2samp(rng.normal(size=105), rng.normal(size=95)))

# The weight correction starts at six, the p-value approximation at twelve.
for n in (5, 6, 7, 11, 12):
    result("shapiro n=%d" % n, stats.shapiro(list(range(n))))
for n in (31, 32, 50, 64):
    result("shapiro float32 n=%d" % n, stats.shapiro(np.arange(n, dtype=np.float32)), 3e-6)
fit = stats.anderson([1, 1, 1]).fit_result
print("degenerate nllf", fit.nllf(), fit.nllf((1, -1)))
check("override scale", fit.nllf((0, 1)), 2e-14)
