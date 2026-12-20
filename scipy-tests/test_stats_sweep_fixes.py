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
        print("masked", type(v).__name__, v.dtype, v.shape, v.tolist(), np.asarray(v.mask).tolist(),
              v.data.tolist(), v.filled(-1).tolist(), type(v[()]).__name__)

for cls in (stats.ConstantInputWarning, stats.NearConstantInputWarning, stats.DegenerateDataWarning):
    print(cls.__name__, str(cls()), str(cls(None)), str(cls("custom")), repr(str(cls(""))))
