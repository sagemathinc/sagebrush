"""Exact SciPy 1.18.1 comparisons for discrete tails, masked extrema and sample reductions."""
import sys
import warnings

import numpy as np
from scipy import stats

sys.tracebacklimit = 0
warnings.simplefilter("ignore")
f = np.float32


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
lo, hi = stats.describe([1, np.nan, 4], nan_policy="omit").minmax
check("diff", lambda: hi - lo)
check("equal", lambda: lo == 1)
check("reverse", lambda: 5 - hi)
lo, hi = stats.describe([[1, np.nan], [3, np.nan]], nan_policy="omit").minmax
check("sum", lambda: np.sum(lo))
check("add", lambda: np.add(lo, 1))
check("masked diff", lambda: hi - lo)
check("masked comparison", lambda: hi >= 2)
check("mean", lambda: np.mean(lo))
check("sum keepdims", lambda: np.sum(lo, keepdims=True))
check("masked scalar", lambda: np.sum(lo[1]))
for convert in (np.array, np.asarray):
    for flag in (np.bool_(True), 1):
        copy = convert(lo, copy=flag)
        copy[0] = 100
        check("source after copy", lambda: lo)

sample = np.array([[1, np.nan, 0], [2, np.nan, 4]], f)
lo, hi = stats.describe(sample, nan_policy="omit").minmax
check("reverse array", lambda: np.arange(3) + lo)
check("reverse compare", lambda: np.arange(3) < lo)
check("division", lambda: hi / lo)
check("power", lambda: lo**2)
check("min", lambda: np.min(lo))
check("max", lambda: np.max(hi))
check("masked columns", lambda: stats.describe(sample, nan_policy="omit").mean)

r = stats.describe([[1, np.nan, 3], [3, np.nan, 5]], nan_policy="omit")
lo, hi = r.minmax
check("all nonzero", lambda: np.all(lo != 0))
check("max negative", lambda: np.max(lo < 0))
check("any negative", lambda: np.any(lo < 0))
check("min positive", lambda: np.min(lo > 0))
check("all missing", lambda: np.all(lo[1:2] != 0))
check("max missing", lambda: np.max(lo[1:2] < 0))
check("std means", lambda: np.std(r.mean))
check("var widths", lambda: np.var(hi - lo))
check("var ddof", lambda: np.var(lo, ddof=1, keepdims=True))
check("std missing", lambda: np.std(lo[1:2]))
sample = np.array([[[1, np.nan], [0, 2]], [[2, np.nan], [3, 4]]], f)
lo = stats.describe(sample, nan_policy="omit").minmax[0]
check("all rows", lambda: np.all(lo != 0, axis=1, keepdims=True))
check("max rows", lambda: np.max(lo < 1, axis=1))
check("var columns", lambda: np.var(lo, axis=0, ddof=1))
lo = stats.describe([[-1, np.nan], [1, 4]], nan_policy="omit").minmax[0]
check("power ufunc", lambda: np.sum(np.power(lo, .5)))
check("power operator", lambda: np.sum(lo**.5))
check("sqrt", lambda: np.sum(np.sqrt(lo)))
check("sqrt NaN", lambda: np.sqrt(np.power(lo, .5)))

a = [1, 2, 2**53 + 1]
check("wide JB", lambda: stats.jarque_bera(a).pvalue)
check("wide t", lambda: stats.ttest_ind(a, [1, 2, 3], axis=None).statistic)
a = [[2**53 + 1, 2], [2**53 + 5, 3]]
# Pin the oracle's exact arrays and the named refusal on the runtime
# whose integer arrays cannot represent these values.
for sample, expected in ((a, [[9007199254740993, 2], [9007199254740997, 3]]),
                         ([[-2**53 - 1, 2], [0, 3]], [[-9007199254740993, 2], [0, 3]])):
    try:
        extrema = stats.describe(sample).minmax
    except NotImplementedError as exc:
        assert sys.implementation.name == "pyjs"
        assert str(exc) == "scipy.stats.describe: extrema do not fit exact integer array storage"
    else:
        assert all(v.dtype == np.int64 for v in extrema)
        assert [v.tolist() for v in extrema] == expected
for i in (0, 1):
    check("wide scalar", lambda: stats.describe(a, axis=None).minmax[i])
    check("wide interior", lambda: stats.describe([[1, 2], [2**53 + 1, 3], [2**53 + 4, 4]]).minmax[i])
x = 1e6 + np.arange(40, dtype=f).reshape(20, 2)/16
check("columns t", lambda: stats.ttest_ind(x, x + .5).statistic)
check("columns p", lambda: stats.ttest_ind(x, x + .5).pvalue)
a = np.array([[1, 2, 3], [1, 2, np.nan]], f)
c = np.array([[4, 5, 6], [4, 5, 6]], f)
for policy in ("omit", "propagate"):
    for key in ("statistic", "pvalue", "df"):
        check(policy + " " + key, lambda: getattr(stats.ttest_ind(a, c, axis=-1, nan_policy=policy), key))
check("masked mean", lambda: stats.describe(np.array([np.nan, 1e8, 1, 1, -1e8], f), nan_policy="omit").mean)
x = np.arange(2, dtype=f)
check("student", lambda: stats.ttest_ind(x, x + 2).pvalue)
u = np.arange(20, dtype=f)
check("F", lambda: stats.levene(u, 2*u, 3*u, 4*u).pvalue)
check("F near center", lambda: stats.levene(u, 1.1*u, 1.2*u, 1.3*u).pvalue)
x = 1e6 + np.arange(200, dtype=f).reshape(100, 2)/16
check("shifted means", lambda: np.mean(x.T + .5, axis=1))
check("transposed t", lambda: stats.ttest_ind(x.T, x.T + .5, axis=1).statistic)
check("transposed p", lambda: stats.ttest_ind(x.T, x.T + .5, axis=1).pvalue)
check("strided p", lambda: stats.ttest_ind(x.T, (x + .5).T, axis=1).pvalue)
x = np.arange(50, dtype=f)
check("JB columns", lambda: stats.jarque_bera(np.stack([x, x], axis=1), axis=0).statistic)

cycle = []
cycle.append(cycle)
check("cycle describe", lambda: stats.describe(cycle))
check("cycle JB", lambda: stats.jarque_bera(cycle))
check("cycle t", lambda: stats.ttest_ind(cycle, [1, 2]))


# A ufunc override sees the original masked fields, including when out or where overrides.
class Override:
    def __array_ufunc__(self, ufunc, method, *args, **kw):
        return ufunc.__name__, method, tuple(type(x).__name__ for x in args), sorted(kw)


field = stats.describe([[1., np.nan], [3., np.nan]], nan_policy="omit").minmax[0]
for call in (lambda: np.add(field, Override()), lambda: np.add(Override(), field),
             lambda: np.add(field, 1, out=Override()), lambda: np.add(field, 1, where=Override())):
    try:
        print("masked override", call())
    except Exception as exc:
        print(type(exc).__name__, str(exc))
a = np.array([3., 7.])
check("masked reflected", lambda: a.__rsub__(field))
check("masked inplace", lambda: a.__iadd__(field))
check("inplace target", lambda: a)
for reduce in (np.sum, np.mean, np.var, np.std, np.min, np.max, np.all, np.any):
    check("explicit where", lambda: reduce(field, where=True))
