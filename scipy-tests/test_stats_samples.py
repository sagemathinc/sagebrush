"""scipy.stats.describe, jarque_bera and ttest_ind on samples of every type and shape against SciPy
(scipy-tests/run.py): results in the sample's own type (an integer sample's smallest and largest are integers, a float32
one's statistics float32), errors for samples that aren't numbers, axis, nan_policy, keepdims, trim, and samples too
small to have a statistic."""
import math
import warnings
from decimal import Decimal
from fractions import Fraction
import numpy as np
from scipy import stats
from _check import check

warnings.simplefilter("ignore")
inf, nan = math.inf, math.nan


def show(label, v, rtol):
    a = np.asarray(v)
    vals = a.ravel().tolist()
    if a.dtype.kind in "iub":
        print(label, type(v).__name__, a.dtype, list(a.shape), vals)
        return
    print(label, type(v).__name__, a.dtype, list(a.shape), " ".join("f" if math.isfinite(x) else repr(x) for x in vals))
    fin = [x for x in vals if math.isfinite(x)]
    if fin:
        check(label, fin, 1e-5 if a.dtype == np.float32 else rtol, 1e-6 if a.dtype == np.float32 else 1e-14)


def out(label, f, fields, rtol=1e-12):
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            r = f()
    except Exception as e:
        # (for a sample that isn't numbers, only that there is an error: SciPy's for objects is an AttributeError from
        # NumPy's insides, Sagebrush's for strings a NotImplementedError)
        print(label, "raises", isinstance(e, (TypeError, AttributeError, NotImplementedError)) or (type(e).__name__, str(e)))
        return
    print(label, sorted({x.category.__name__ for x in w if "Sample" in x.category.__name__}))
    for name in fields:
        v = getattr(r, name)
        if name == "minmax":
            show(label + " min", v[0], 0.0)
            show(label + " max", v[1], 0.0)
        else:
            show(label + " " + name, v, rtol)


D = ("nobs", "minmax", "mean", "variance", "skewness", "kurtosis")
P = ("statistic", "pvalue")
T = ("statistic", "pvalue", "df")
Y = [2.0, 7.0, 1.0, 8.0, 2.5, 8.5, 1.75]
A2 = np.array([[1.0, 2, 3], [4, 9, 6], [7, 1, 8], [2, 2, 5], [3, 8, 1]])
N2 = np.where(A2 == 9, nan, A2)
A3 = np.arange(60.0).reshape(3, 4, 5) ** 1.5 % 7
SAMPLES = {
    "floats": [3.0, 1.0, 4.0, 1.0, 5.0, 9.0, 2.6], "ints": [3, 1, 4, 1, 5, 9, 2], "range": range(6), "tuple": (1, 2, 4, 8),
    "int8": np.array([120, 100, -128, 7, 90], np.int8), "uint8": np.array([250, 3, 200, 7, 9], np.uint8),
    "int32": np.array([2 ** 31 - 1, 5, -2 ** 31, 7], np.int32), "float32": np.array([1.1, 2.2, 3.7, 9.5], np.float32),
    "bools": [True, False, True, True], "strings": ["1", "2", "7"], "string array": np.array(["1", "2", "7"]), "None": [1, None, 3],
    "objects": np.array([1, 2.5, 7], object), "mixed": np.array(["1", 2, 7], object), "fractions": [Fraction(1, 3), Fraction(2, 3), Fraction(5, 3)],
    "decimals": [Decimal("1.5"), Decimal("2.5"), Decimal("7")], "a nan": [1.0, nan, 3.0, 7.0, 2.0], "all nan": [nan, nan], "an inf": [1.0, inf, 3.0, 2.0],
    "empty": [], "one": [4.0], "two": [4.0, 5.0], "constant": [2.0, 2.0, 2.0, 2.0], "0-d": 3.0, "offset": [1e10 + 1, 1e10 + 2, 1e10 + 4, 1e10 + 7],
    "tiny": [1e-60, 3e-60, -5e-60, 1e-61], "2-d": A2, "2-d nan": N2, "2-d ints": A2.astype(int), "2-d float32": A2.astype(np.float32), "3-d": A3,
    "0 rows": np.zeros((0, 3)), "0 columns": np.zeros((3, 0)),
}
for name, x in SAMPLES.items():
    for k in ({}, {"axis": None}, {"axis": -1}, {"axis": 1}, {"ddof": 0}, {"ddof": 4}, {"ddof": 5}, {"bias": False}, {"nan_policy": "raise"}):
        out("describe(%s, %r)" % (name, k), lambda: stats.describe(x, **k), D)
    for k in ({}, {"axis": 0}, {"axis": -1}, *(() if "string" in name else ({"axis": 1},)), {"axis": 0, "keepdims": True}, {"keepdims": True}, {"nan_policy": "omit"}, {"axis": 0, "nan_policy": "omit"},
              {"nan_policy": "raise"}):
        out("jarque_bera(%s, %r)" % (name, k), lambda: stats.jarque_bera(x, **k), P)
    if "string" in name:
        continue  # (refused; SciPy promotes them to the other sample's floats)
    y = Y[:len(x)] if np.ndim(x) == 1 else Y if np.ndim(x) == 0 else np.flip(np.asarray(x), 0) * 2
    for k in ({}, {"equal_var": False}, {"axis": None}, {"axis": -1}, {"alternative": "less"}, {"alternative": "greater", "equal_var": False}, {"trim": 0.2},
              {"trim": 0.3, "equal_var": False}, {"trim": 0.01}, {"keepdims": True}, {"nan_policy": "omit"}, {"nan_policy": "raise"}):
        out("ttest_ind(%s, y, %r)" % (name, k), lambda: stats.ttest_ind(x, y, **k), T, 1e-10)
    out("ttest_ind(y, %s)" % name, lambda: stats.ttest_ind(Y, x) if np.ndim(x) < 2 else stats.ttest_ind(y, x), T, 1e-10)
out("jarque_bera(3-d, axis=(0, 2))", lambda: stats.jarque_bera(A3, axis=(0, 2)), P)
out("jarque_bera(3-d, axis=(0, 2), keepdims)", lambda: stats.jarque_bera(A3, axis=(0, 2), keepdims=True), P)
out("ttest_ind(3-d, axis=(0, 2))", lambda: stats.ttest_ind(A3, A3[:2] + 1, axis=(0, 2)), T, 1e-10)
out("ttest_ind broadcast", lambda: stats.ttest_ind(A3, A3[:1, :, :2] + 1, axis=2), T, 1e-10)
for k in ({"alternative": "neither"}, {"trim": 0.5}, {"trim": -0.1}, {"axis": 2}):
    out("ttest_ind(%r)" % k, lambda: stats.ttest_ind(A2, A2 + 1, **k), T)
for k in ({"axis": 2}, {"axis": -3}):
    out("describe(%r)" % k, lambda: stats.describe(A2, **k), D)
    out("jarque_bera(%r)" % k, lambda: stats.jarque_bera(A2, **k), P)
for k in ({}, {"equal_var": False}, {"trim": 0.2}, {"alternative": "less"}):
    r = stats.ttest_ind([1.0, 2.0, 4.0, 8.0, 3.0], Y, **k)
    ci = r.confidence_interval(0.9)
    check("confidence interval %r" % k, [x for x in ci if math.isfinite(x)], 1e-9)
N32, B32 = N2.astype(np.float32), A2.astype(np.float32)
for k in ({}, {"nan_policy": "omit"}, {"axis": None}, {"axis": 1}):
    out("ttest_ind(2-d float32 with a nan, %r)" % k, lambda: stats.ttest_ind(N32, B32 + 1, **k), T, 1e-6)
G = (((np.arange(600) * 37) % 101) / 7.0).reshape(30, 20)
for n in (3, 5, 9, 11):
    for ev in (True, False):
        out("ttest_ind(trim to one value of %d, %r)" % (n, ev), lambda: stats.ttest_ind(G, G[:n] / 3, trim=0.49, equal_var=ev), T, 1e-3)
for d in (None, "1", 1.5, np.float32(1), np.int64(2)):
    out("describe(ddof=%r)" % d, lambda: stats.describe([1.0, 2.0, 4.0, 7.0], ddof=d), D)
    out("describe(float32, ddof=%r)" % d, lambda: stats.describe(np.float32([1, 2, 4, 7]), ddof=d), D)
for x, y in (([1j, 2], [1.0, 2]), ([1.0, 2, 3], [1j, 2, 4])):
    out("ttest_ind complex", lambda: stats.ttest_ind(x, y), T)
