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

# Samples of strings: ttest_ind and fligner convert them (each number by way of its string), looking for no NaN.
S = {"strings": ["1", "2.5", " 4 ", "1e1"], "nan strings": ["1", "nan", "4", "9"], "2-d strings": [["1", "2"], ["3", "5"], ["4", "4"]],
     "not numbers": ["1", "x"], "complex strings": ["1j", "2"], "float32": np.array([0.1, 0.2, 0.7], np.float32), "bools": [True, False], "floats": [1.5, 2.0, 9.25],
     "objects": np.array(["1", 2], object), "one": ["3"]}


def out_value(label, f, fields, rtol=1e-10):
    """out, a ValueError (a string that isn't a number's) by name"""
    try:
        f()
    except ValueError as e:
        print(label, "ValueError", str(e).startswith("could not convert string to float"))
        return
    except Exception:
        pass
    out(label, f, fields, rtol)


for name, x in S.items():
    for other in ("strings", "2-d strings", "nan strings"):
        for k in ({}, {"axis": None}, {"nan_policy": "omit"}, {"nan_policy": "raise"}, {"equal_var": False}, {"trim": 0.25}):
            out_value("ttest_ind(%s, %s, %r)" % (name, other, k), lambda: stats.ttest_ind(x, S[other], **k), T)
            out_value("ttest_ind(%s, %s, %r)" % (other, name, k), lambda: stats.ttest_ind(S[other], x, **k), T)
        out_value("fligner(%s, %s)" % (name, other), lambda: stats.fligner(x, S[other]), P)

# Integers beyond 2**53: float64 arithmetic, the smallest and largest exact.
BIG = {"big": [2 ** 53 + 1, 2 ** 53 + 2, 2 ** 53 + 3], "uint64": [2 ** 63 + 1, 2 ** 63 + 5000, 2 ** 63 + 90000], "int64": [-2 ** 63, 5, 2 ** 63 - 1],
       "both": [2 ** 63, -1, 3], "beyond": [2 ** 64, 1, 2], "below": [-2 ** 63 - 1, 1, 2]}
for name, x in BIG.items():
    try:
        print("describe", name, *("%s %d" % (np.asarray(v).dtype if isinstance(v, np.float64) else "int64" if isinstance(v, np.int64) else "uint64", int(v))
                                  for v in stats.describe(x).minmax))
    except TypeError:
        print("describe", name, "raises")
    except AttributeError:
        print("describe", name, "raises")
    out("describe(%s)" % name, lambda: stats.describe(x), ("nobs", "mean", "variance", "skewness", "kurtosis"))
    out("jarque_bera(%s)" % name, lambda: stats.jarque_bera(x), P)
    out("ttest_ind(%s, itself)" % name, lambda: stats.ttest_ind(x, x), T)
    out("ttest_ind(%s, y)" % name, lambda: stats.ttest_ind(x, Y), T)
    out("levene(%s, y)" % name, lambda: stats.levene(x, Y), P)
for axis in (0, 1, None):
    out("jarque_bera(2-d big, %r)" % axis, lambda: stats.jarque_bera([BIG["big"], [1, 2, 7]], axis=axis), P)


# Complex samples: describe, skew and kurtosis in complex arithmetic (NumPy's order); jarque_bera has no p-value.
def parts(label, f):
    try:
        v = np.asarray(f())
    except Exception as e:
        print(label, "raises", isinstance(e, (TypeError, AttributeError)))
        return
    print(label, v.dtype, list(v.shape), np.isnan(v).tolist())
    tol = 1e-5 if v.dtype in (np.float32, np.complex64) else 1e-12
    if not np.isnan(v).any():
        check(label, [float(q) for z in v.ravel().tolist() for q in (complex(z).real, complex(z).imag)], tol, tol)


C = {"ordered": np.array([1, 2, 3], complex), "complex": np.array([1 + 2j, 3, 4 - 1j, 2j]), "complex64": np.array([1 + 2j, 3, 4 - 1j, 2j], np.complex64),
     "2-d complex": np.array([[1, 2], [3j, 4], [2, 2]]), "constant": np.array([1j, 1j, 1j]), "nan": np.array([1, nan, 3, 2j])}
for name, x in C.items():
    for k in ({}, {"bias": False}, {"ddof": 0}, {"axis": None}):
        for i in range(1, 6):
            for j in (0, 1) if i == 1 else (None,):
                parts("describe(%s, %r) %d %r" % (name, k, i, j), lambda: stats.describe(x, **k)[i] if j is None else stats.describe(x, **k)[i][j])
    parts("skew " + name, lambda: stats.skew(x))
    parts("kurtosis " + name, lambda: stats.kurtosis(x))
    if name != "nan":
        parts("jarque_bera " + name, lambda: stats.jarque_bera(x)[1])
for alt in ("less", "greater", "two-sided"):
    for x, y in (([1j, 2, 4, nan], [2, 4, 3, 7]), ([1 + 1j, 1 + 2j, 3, nan, 4, 2], [1 + 5j, 2 - 1j, 3j, 5, nan, 1]), ([1, 2, 4, nan], [2, 4, 3, 7])):
        parts("spearmanr omit %s" % alt, lambda: stats.spearmanr(x, y, nan_policy="omit", alternative=alt)[0])
        parts("spearmanr omit p %s" % alt, lambda: stats.spearmanr(x, y, nan_policy="omit", alternative=alt)[1])

# Samples of objects, and None: errors, a NaN among them too, whatever the policy and the function.
for name, x in {"objects": np.array([1.0, 2.0, 4.0], object), "a nan": np.array([1.0, nan, 3.0], object), "empty": np.array([], object), "2-d": np.array([[1.0, nan], [3.0, 4.0]], object),
                "None": None}.items():
    for k in ({}, {"nan_policy": "omit"}, {"nan_policy": "raise"}, {"axis": None}):
        for f in (stats.describe, stats.jarque_bera, stats.skew, stats.kurtosis, lambda v, **kw: stats.ttest_ind(v, Y, **kw), lambda v, **kw: stats.ttest_ind(Y, v, **kw),
                  lambda v, **kw: stats.levene(v, Y, **kw), lambda v, **kw: stats.bartlett(Y, v, **kw), lambda v, **kw: stats.fligner(v, Y, **kw)):
            try:
                print(name, k, f(x, **k))
            except Exception as e:
                print(name, k, "raises", isinstance(e, (TypeError, AttributeError, ValueError)))

# The trimmed mean is summed in the Winsorized sample's order: float32 samples far from zero show it.
z = np.arange(15, dtype=np.float32) + 1e7
a = np.arange(135).reshape(45, 3)
u, v = np.float32(1e7 + (a * 71) % 17), np.float32(1e7 + (a * 37) % 19)
for label, x, y, axis in (("1-d", z.astype(np.float32), (z + 1).astype(np.float32), 0), ("2-d", u, v, 0), ("2-d transposed", u.T, v.T, 1)):
    for trim in (0.1, 0.2):
        for ev in (True, False):
            r = stats.ttest_ind(x, y, axis=axis, trim=trim, equal_var=ev)
            print(label, trim, ev, np.asarray(r.statistic).dtype)
            check("trimmed %s" % label, np.asarray(r.statistic, dtype=float).ravel().tolist() + np.asarray(r.df, dtype=float).ravel().tolist(), 1e-6)
            check("trimmed %s p" % label, np.asarray(r.pvalue, dtype=float).ravel().tolist(), 1e-6)

# Confidence intervals in the statistic's type.
f, g = np.array([1, 2, 4, 8, 3], np.float32), np.array([3, 5, 1, 9, 7, 7], np.float32)
for x, y in ((f, g), (f, g.astype(float)), (np.stack([f, f * 2]).T, np.stack([g, g + 1]).T)):
    for alt in ("less", "greater", "two-sided"):
        for level in (0.95, 0.1, 0.999):
            ci = stats.ttest_ind(x, y, alternative=alt, equal_var=False).confidence_interval(level)
            print(alt, level, ci.low.dtype, ci.high.dtype, np.shape(ci.low), np.shape(ci.high))
            single = ci.low.dtype == np.float32
            check("interval %s %r" % (alt, level), [q for q in np.ravel(ci).tolist() if math.isfinite(q)], 1e-5 if single else 1e-10, 1e-5 if single else 0.0)

# Integers beyond 2**53 in the other functions with float64 arithmetic; and shapiro's, whose first step subtracts the
# integers themselves: SciPy's value, or refused, never the statistic of the rounded sample.
W = [2 ** 53 + i * i for i in range(1, 10)]
for f in (stats.normaltest, stats.skewtest, stats.kurtosistest):
    out("%s(big)" % f.__name__, lambda: f(W), P, 1e-9)
check("sem(big)", [stats.sem(W)], 1e-12)
try:
    right = abs(stats.shapiro(W).statistic - 0.9248146093286026) < 1e-9
except NotImplementedError:
    right = True
print("shapiro(big)", right)
check("kendalltau of objects", list(stats.kendalltau(np.array([1.0, 2.0, 3.0, 5.0, 9.0, 2.5], object), [1.0, 2.0, 4.0, 8.0, 9.0, 3.0])), 1e-12)

# describe with NaNs dropped drops infinities too; a float32 sample's extrema are float32.
for name, x in {"inf and nan": [1.0, inf, nan, 3.0, 7.0, 2.0], "float32": np.array([1.1, nan, 3.3, 7.7, 2.2], np.float32), "2-d": np.array([[1.0, inf], [nan, 2.0], [3.0, 5.0], [4.0, -inf]])}.items():
    r = stats.describe(x, nan_policy="omit")
    print("describe omit", name, np.asarray(r.nobs).tolist(), *(np.asarray(v).dtype for v in r.minmax))
    check("describe omit " + name, [float(q) for v in (*r.minmax, r.mean, r.variance, r.skewness, r.kurtosis) for q in np.ravel(np.asarray(v))], 1e-6 if name == "float32" else 1e-12)
for x in ([np.uint64(3), 1], [np.uint64(3), -1], [1, 2.5], [2 ** 53, 1.5], range(2 ** 53 + 1, 2 ** 53 + 9), [np.int64(2 ** 53) + 1, np.int64(3), 5]):
    r = stats.describe(x)
    print("describe extrema", type(r.minmax[0]).__name__.replace("ulonglong", "uint64"), type(r.minmax[1]).__name__.replace("ulonglong", "uint64"), int(r.minmax[0]), int(r.minmax[1]))
for level in (np.array([0.9]),):
    ci = stats.ttest_ind([1, 2, 5.0], [3.0, 4, 9]).confidence_interval(level)
    print(np.shape(ci.low))
    check("array of levels", [q for v in ci for q in np.ravel(v).tolist()], 1e-10)
