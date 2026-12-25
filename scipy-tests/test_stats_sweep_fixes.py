"""SciPy 1.18.1 stats sweep. Compare scalar types and float32 values exactly, including p-values."""
import math
import sys
import warnings

import numpy as np
from scipy import stats

sys.tracebacklimit = 0
warnings.simplefilter("ignore")


def show(name, *values):
    for v in values:
        if isinstance(v, tuple):
            show(name, *v)
        elif isinstance(v, np.ndarray):
            print(name, type(v).__name__, v.dtype, v.shape, v.tolist())
        else:
            print(name, type(v).__name__, float(v).hex() if isinstance(v, np.floating) else int(v))


b = stats.binom
k = np.arange(5)
show("cdf ties", b.ppf(b.cdf(k, 5, 0.4), 5, 0.4))
show("literal", b.ppf(0.91296, 5, 0.4))
show("sf tie", b.isf(b.sf(3, 5, 0.4), 5, 0.4))
for fn, q in ((b.ppf, 0.91296), (b.isf, 0.08704000000000002)):
    show("adjacent", fn([math.nextafter(q, 0), q, math.nextafter(q, 1)], 5, 0.4, loc=2))
show("median", b.median(99, 0.5), b.median(np.arange(3, 202, 2), 0.5), b.median([2003, 5001, 99999], 0.5))
for n, p in ((2, 0.4), (4, 0.875)):
    show("zero mass", b.ppf(math.nextafter(float(b.cdf(0, n, p)), 1), n, p))
k = np.arange(36, 45)
show("central", b.ppf(b.cdf(k, 100, 0.4), 100, 0.4), b.isf(b.sf(k, 100, 0.4), 100, 0.4))
show("draw", b.rvs(10, 0.3, random_state=42), b(10, 0.3).rvs(size=(), random_state=42),
     b.rvs(10, 0.3, size=1, random_state=42))

f = np.float32
a = np.array([1, 2, 3], f)
b = np.array([2, 4, 3], f)
x = np.array([10000.01, 10000.02, 10000.04, 10000.07], f)
y = np.array([10000.02, 10000.05, 10000.03, 10000.09], f)
for label, u, v in (("simple", a, b), ("offset", x, y), ("rows", np.stack([x, y]), np.stack([y, x]))):
    r = stats.ttest_ind(u, v, axis=-1)
    show(label, r, r.df)
for n in (4, 5):
    u = np.arange(n, dtype=f)
    r = stats.ttest_ind(u**2, (u + 1)**2, equal_var=False)
    show("Welch", r, r.df)
show("describe", stats.describe(x))
show("JB", stats.jarque_bera(np.array([1, 2, 3, 4, 5], f)))
show("JB rows", stats.jarque_bera(np.stack([x, y]), axis=-1, keepdims=True))
p = np.array([2, 4, 1, 8, 5, 4, 7, 3], f)
q = np.array([3, 1, 5, 6, 9, 2, 8, 7], f)
show("Levene", stats.levene(p, q))
r = stats.linregress(p, q)
show("regression", r, r.intercept_stderr)

show("ordinary", stats.describe([1, 2, 3]).minmax)
show("wide", stats.describe([2**53 + 1, 2**53 + 2, 2**53 + 3]).minmax)
show("negative", stats.describe([-2**53 - 3, -2**53 - 1]).minmax)
show("axis", stats.describe(np.array([[1, 4], [-2, 3]], np.int16)).minmax)
for sample in ([1, 2, np.nan, 4], [np.nan], np.array([[np.nan, 4], [np.nan, 2]], f)):
    for v in stats.describe(sample, nan_policy="omit").minmax:
        # (SciPy's masked array as a plain one, nan where masked: Sagebrush has no numpy.ma)
        v = v.filled(np.nan)[()] if hasattr(v, "filled") else v
        print("omitted", type(v).__name__, v.dtype, v.shape, v.tolist())

for cls in (stats.ConstantInputWarning, stats.NearConstantInputWarning, stats.DegenerateDataWarning):
    print(cls.__name__, str(cls()), str(cls(None)), str(cls("custom")), repr(str(cls(""))))

# float32 F tails whose recurrence's prefactor underflows while its sum overflows
for k, n in ((60, 50), (80, 50), (45, 90), (30, 50)):
    show("many groups", stats.levene(*[((np.arange(n) - n // 2) * (1. + i)).astype("f4") for i in range(k)]).pvalue)

# samples are converted: strings, booleans, objects; complex ones are refused
for label, u in (("strings", ["1", "2", "4"]), ("string array", np.array(["1.5", "2", "4e0"])), ("mixed", ["1", 2, 4.5]),
                 ("booleans", [True, False, True]), ("tuple", (1, 2, 4)), ("range", range(3)), ("words", ["a", "b"]),
                 ("rows", [["1", "2", "4"], ["2", "3", "7"]]), ("complex", [1 + 1j, 2, 4]),
                 ("complex64", np.array([1 + 1j, 2, 4], "c8"))):
    for call in (lambda: stats.ttest_ind(u, [3, 1, 4.5]), lambda: stats.ttest_ind([3, 1, 4.5], u, equal_var=False),
                 lambda: stats.ttest_ind(u, u, nan_policy="omit")):
        try:
            print(label, ["%.10g %.10g" % v for v in zip(*[np.atleast_1d(v) for v in call()])])
        except Exception as exc:
            print(label, type(exc).__name__)

# a confidence interval has the samples' type; NaNs dropped slice by slice
rng = np.random.default_rng(3)
u, v = rng.normal(size=(6, 9)).astype(f), rng.normal(size=(6, 7)).astype(f) + 1
gaps, first = u.copy(), u.copy()
gaps[[1, 1, 2, 4], [0, 3, 5, 5]], first[0, 0], gaps[5] = np.nan, np.nan, np.nan
for x in (u, gaps, first, gaps.astype(float), u[0], gaps[1]):
    for policy in ("propagate", "omit"):
        for alternative in ("two-sided", "less", "greater"):
            for equal_var in (True, False):
                r = stats.ttest_ind(x, v if x.ndim > 1 else v[0], axis=-1, nan_policy=policy, alternative=alternative,
                                    equal_var=equal_var)
                for w in (*r, r.df, *r.confidence_interval(0.9)):
                    print("interval", type(w).__name__, w.dtype, ["%.4g" % z for z in np.ravel(w)])

# many binomial tails at once are the ones computed one by one
b = stats.binom
for n, p in ((100000, .5), (100000, .01), (2000, .3), (60, .9)):
    k = np.arange(0, n + 1, max(n // 4000, 1))
    q = np.linspace(0, 1, 401)
    for name, w in (("cdf", b.cdf(k, n, p)), ("sf", b.sf(k, n, p)), ("ppf", b.ppf(q, n, p)), ("isf", b.isf(q, n, p))):
        print("binom", name, n, p, w.size, [float(z).hex() for z in w[w.size * 9 // 20:w.size * 11 // 20:7]], "%.12g" % w.sum())
k = [0, 29, 30, 49000, 50000, 50100, 99999, 100000]
print("one by one", b.cdf(k, 100000, .5).tolist() == [b.cdf(i, 100000, .5) for i in k])
