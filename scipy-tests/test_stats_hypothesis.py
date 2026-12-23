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
for n in ([3, 10], (3, 10), [[3], [10]], range(3, 6), np.array([3, 10])):
    for d in (stats.kstwo(n), stats.kstwo(n=n)):
        check("frozen with a sequence", d.cdf(.3), 1e-13)
        check("frozen support", np.asarray(np.broadcast_arrays(*d.support())), 0)
try:
    stats.kstwo(0).support()
except ZeroDivisionError as e:
    print("kstwo(0).support()", type(e).__name__)
print("kstwo.a, kstwo.b", stats.kstwo.a, stats.kstwo.b)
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

# Include the dtype of every scalar, especially when CDF and sample differ.
for name, a, args in (("uniform", np.arange(3, dtype=np.float32), (0, 3)),
                      ("expon", np.array([1], dtype=np.float32), ()),
                      ("norm", np.arange(3, dtype=np.float32), ())):
    r = stats.kstest(a, name, args=args)
    ks("float32 " + name, r)
    print("types", *(type(v).__name__ for v in (r.statistic, r.pvalue, r.statistic_location, r.statistic_sign)))
ks("symmetric", stats.kstest([-.3, .3], "norm"))
ks("symmetric tail", stats.kstest([-1.5, 1.5], "norm"))
ks("symmetric tie", stats.ks_1samp([-.4, .4], stats.norm.cdf))
ks("gamma", stats.kstest([1, 2, 3], "gamma", args=(1,)))
ks("gamma shifted", stats.kstest([0, 2, 3, 5], "gamma", args=(2., 1., 2.)))

a = np.array([[0., 1.], [2., 3.]])
for test in (stats.ks_1samp, stats.kstest):
    ks("batch mean", test(a, lambda z: stats.norm.cdf(z, z.mean()), axis=1))
    ks("batch loc", test(a, stats.norm.cdf, args=(np.array([[0.], [2.]]),), axis=1))
    ks("batch transposed", test(a[:, ::-1].T, lambda z: stats.norm.cdf(z, z.mean()), axis=0,
                                alternative="less", keepdims=True))
    ks("batch omit", test([[0., np.nan], [2., 3.]], stats.norm.cdf, axis=1, nan_policy="omit"))

# Five-point derivative in the near-flat and saturated CDF regions.
for v, n in ((.35, 139), (.35, 140), (.4, 141), (.2, 500)):
    check("kstwo tail pdf %d" % n, stats.kstwo.pdf(v, n), 1e-12)
    print("kstwo tail logpdf", n, round(float(stats.kstwo.logpdf(v, n)), 10))
check("kstwo saturated isf", stats.kstwo.isf(1e-20, [10, 100, 500]), 2e-14)
check("kstwo near saturation", stats.kstwo.isf([1e-16, 1e-12], 100), 2e-11)
check("kstwo Pelz-Good derivative", stats.kstwo.pdf(3.9/141**.5, 141), 1e-12)
check("kstwo large n isf", stats.kstwo.isf([1e-16, 1e-12, 1e-10], [141, 500, 1000]), 2e-11)

# A strided float32 reduction can fall on the other side of p=0.05
# from a separate test of the same column.
columns = np.random.default_rng(42).normal(size=(1000, 2)).astype(np.float32)
columns[0, 1] = 4.6254
for label, values, axis in (("columns", columns, 0), ("odd columns", columns[:-1], 0),
                            ("single column", columns[:, 1], 0), ("rows", columns.T.copy(), 1)):
    r = stats.shapiro(values, axis=axis)
    check("shapiro " + label + " W", r.statistic, 0)
    check("shapiro " + label + " p", r.pvalue, 0)

# With fewer products the rounding of each pair in strided sdot
# remains visible after the final float32 conversion.
short = np.random.default_rng(31).normal(size=(31, 3)).astype(np.float32)
check("shapiro strided pairs", stats.shapiro(short, axis=0).statistic, 0)

for z in (.8, 1., 1.2, 1.5, 3.):
    ks("symmetric t", stats.kstest([-z, z], "t", args=(2,)))
ks("symmetric cauchy", stats.kstest([-.3, .3], "cauchy"))
ks("symmetric callable", stats.ks_1samp([-.3, .3], stats.cauchy.cdf))

# One ulp below 1/2, the derivative straddles the Pomeranz/Smirnov switch.
left = np.nextafter(.5, 0.)
check("kstwo left pdf", stats.kstwo.pdf(left, np.arange(4, 17)), 0)
check("kstwo left logpdf", stats.kstwo.logpdf(left, [8, 9]), 1e-15)

for r in (stats.ks_2samp([0, 1, 2], [1, 2, 3], keepdims=True),
          stats.kstest([0, 1, 2], "norm", keepdims=True),
          stats.ks_1samp([[0., 1.], [2., 3.]], stats.norm.cdf, axis=None, keepdims=True)):
    print("kept metadata", repr(r.statistic_location), repr(r.statistic_sign))

fit = stats.anderson([1, 2, 3]).fit_result
print("invalid data", fit.nllf(data=[1., np.nan]))
print("invalid location", fit.nllf((np.nan, 1.)))
