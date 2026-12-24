"""scipy.stats' statistics functions against SciPy (scipy-tests/run.py; the Codex audit B1408): describe, skew,
kurtosis, zscore, iqr, sem, rankdata, pearsonr, spearmanr, kendalltau and linregress.  Each finding's witness, then
controls: ties, the NaN policies, axes (ints, tuples, None), keepdims, float32 (SciPy computes in the samples' type),
integer, string and complex samples, the warnings SciPy gives (SmallSampleWarning, ConstantInputWarning,
NearConstantInputWarning) and the result objects (len, fields, copy, pickle).  Statistics are compared exactly;
p-values, which come from the special functions, to a relative tolerance."""
import copy
import pickle
import warnings
import numpy as np
import scipy.stats as st
from _check import check

warnings.simplefilter("ignore")
f32 = np.float32
SHOWN = ("SmallSampleWarning", "ConstantInputWarning", "NearConstantInputWarning")


def fmt(v):
    a = np.asarray(v)
    if a.dtype.kind == "f":
        vals = " ".join(float(x).hex() for x in a.ravel().tolist())
    elif a.dtype.kind == "c":
        vals = " ".join(repr(complex(x)) for x in a.ravel().tolist())
    else:
        vals = " ".join(repr(x) for x in a.ravel().tolist())
    return "%s %s %s %s" % (type(v).__name__, a.dtype, list(a.shape), vals)


def call(label, f):
    """f(), its exception's type printed; the warnings SciPy's statistics give, by category"""
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
        except Exception as e:
            print(label, "raises", type(e).__name__)
            return None, True
    cats = sorted({x.category.__name__ for x in w if x.category.__name__ in SHOWN})
    if cats:
        print(label, "warns", cats)
    return r, False


def val(label, f):
    """a statistic (or an array of them), compared exactly"""
    r, err = call(label, f)
    if not err:
        print(label, fmt(r))


def valc(label, f):
    """a complex result: its type and shape exactly, its parts to a tolerance (NumPy multiplies complex numbers with
    fused multiply-adds: |z|^2 keeps a rounding error's imaginary part)"""
    r, err = call(label, f)
    if not err:
        a = np.asarray(r)
        print(label, type(r).__name__, a.dtype, list(a.shape))
        check(label, np.concatenate([a.real.ravel(), a.imag.ravel()]).astype(float), 1e-13, 1e-15)


def test(label, f, ptol=1e-12, exact=True):
    """(statistic, pvalue, ...): the statistic exactly (exact=False: to float32's precision), the p-value to ptol
    (its type and shape exactly)"""
    r, err = call(label, f)
    if err:
        return
    if exact:
        print(label, type(r).__name__, len(r), "statistic", fmt(r[0]))
    else:
        a = np.asarray(r[0])
        print(label, type(r).__name__, len(r), "statistic", type(r[0]).__name__, a.dtype, list(a.shape))
        check(label + " statistic", a.astype(float).ravel(), 1e-6)
    p = np.asarray(r[1])
    print(label, "pvalue", type(r[1]).__name__, p.dtype, list(p.shape))
    pf = np.asarray(p, dtype=float).ravel()
    if pf.size:
        check(label + " p", pf, ptol if p.dtype != np.float32 else 1e-6)


def lin(label, f):
    r, err = call(label, f)
    if err:
        return
    print(label, type(r).__name__, len(r))
    for name in ("slope", "intercept", "rvalue", "stderr", "intercept_stderr"):
        print(label, name, fmt(getattr(r, name)))
    p = np.asarray(r.pvalue)
    print(label, "pvalue", type(r.pvalue).__name__, p.dtype, list(p.shape))
    check(label + " p", np.asarray(p, dtype=float).ravel(), 1e-6 if p.dtype == np.float32 else 1e-12)


def roundtrip(label, r, pickled=True):
    """len, the fields, and a copy, a deep copy and a pickle round trip"""
    hows = (("copy", copy.copy), ("deepcopy", copy.deepcopy), ("pickle", lambda v: pickle.loads(pickle.dumps(v))))
    for how, g in hows[:3 if pickled else 2]:
        try:
            c = g(r)
            print(label, how, type(c).__name__, len(c), fmt(c[0]), fmt(getattr(c, "correlation", 0.0)))
            check(label + " " + how + " p", np.asarray(c[1], dtype=float).ravel(), 1e-12)
        except Exception as e:
            print(label, how, "raises", type(e).__name__)


u = 2.0 ** -23

# ------------------------------------------------------------------ the findings' witnesses
lin("P1.1 linregress float32 residual", lambda: st.linregress(np.array([0, 1, 2], f32), np.array([0, 0.300001, 0.6], f32)))
test("P1.2 pearsonr columns", lambda: st.pearsonr([[0, 1], [1, 0]], [[0, 1], [1, 0]]))
test("P1.3 spearmanr omit with inf", lambda: st.spearmanr([np.inf, np.nan, 1, 2], [0, 2, 1, 5], nan_policy="omit"))
val("P1.4 rankdata strings", lambda: st.rankdata(["01", "1"]))
test("P1.4 spearmanr strings", lambda: st.spearmanr(["2", "10", "3"], [1, 3, 2]))
val("P1.5 zscore underflow", lambda: st.zscore([-1e-200, 1e-200]))
val("P1.6 describe copy len", lambda: len(copy.copy(st.describe([1]))))
test("P1.7 pearsonr float32 near-constant", lambda: st.pearsonr(np.array([1 - 5 * u, 1 + 11 * u, 1 + 13 * u], f32),
                                                                np.array([-1 + 11 * u, -1 - 9 * u, -1 - 12 * u], f32)))
lin("P2.8 linregress omit sizes", lambda: st.linregress([np.nan, 0], [1], axis=None, nan_policy="omit"))
lin("P2.9 linregress object", lambda: st.linregress(np.array([1., 2.], dtype="object"), [1, 2]))
roundtrip("P2.10 pearsonr", st.pearsonr([1, 2], [2, 1]))
roundtrip("P2.10 spearmanr", st.spearmanr([1, 2], [2, 1]))
test("P2.11 pearsonr alternative", lambda: st.pearsonr([1, 2], [2, 1], alternative="bad"))
test("P2.11 spearmanr alternative", lambda: st.spearmanr([1, 2], [2, 1], alternative="bad"))
val("P2.12 zscore inf raise", lambda: st.zscore([np.inf], nan_policy="raise"))
val("P2.13 zscore complex", lambda: st.zscore(np.array([1j, 2j])))
valc("P2.13 zscore complex mixed", lambda: st.zscore(np.array([1 + 2j, 3 - 1j, -2 + 0.5j])))
val("P2.14 skew tuple axis", lambda: st.skew([[1, 2, 4]], axis=(0, 1)))
val("P2.14 kurtosis tuple axis", lambda: st.kurtosis([[1, 2, 4]], axis=(0, 1)))
val("P2.14 zscore tuple axis", lambda: st.zscore([[0., 1.]], axis=(0, 1)))
val("P2.15 rankdata empty axis", lambda: st.rankdata([], axis=1))
test("P2.16 spearmanr axis 2", lambda: st.spearmanr([1, 2], [2, 1], axis=2))
val("P2.17 iqr omit", lambda: st.iqr([0, np.nan, 2], nan_policy="omit"))
val("P2.17 sem omit", lambda: st.sem([0, np.nan, 2], nan_policy="omit"))
test("P2.17 kendalltau ties", lambda: st.kendalltau([1, 1, 2], [1, 2, 3]))
test("P3.18 pearsonr constant", lambda: st.pearsonr([0, 0], [0, 1]))

# ------------------------------------------------------------------ skew, kurtosis
rng = np.random.default_rng(1408)
A = rng.normal(size=(5, 4)) * 10 + 3
A[1, 2] = 7.0
A32 = A.astype(f32)
An = A.copy()
An[2, 1] = np.nan
An[:, 3] = np.nan
Ai = rng.integers(-5, 9, size=(4, 6))
for name, f in (("skew", st.skew), ("kurtosis", st.kurtosis)):
    for lab, arr in (("f64", A), ("f32", A32), ("int", Ai), ("nan", An)):
        for axis in (0, 1, -1, None, (0, 1), (1, 0)):
            for bias in (True, False):
                val("%s %s axis %r bias %r" % (name, lab, axis, bias), lambda: f(arr, axis=axis, bias=bias))
    for pol in ("propagate", "omit", "raise"):
        for axis in (0, 1, None):
            val("%s nan %s axis %r" % (name, pol, axis), lambda: f(An, axis=axis, nan_policy=pol))
            val("%s nan %s axis %r keepdims" % (name, pol, axis), lambda: f(An, axis=axis, nan_policy=pol, keepdims=True))
    for lab, arr in (("constant", [2.5] * 6), ("two", [1.0, 4.0]), ("three", [1.0, 2.0, 7.0]), ("empty", []),
                     ("nan all", [np.nan, np.nan]), ("big", np.linspace(-3, 40, 37) ** 2)):
        for bias in (True, False):
            val("%s %s bias %r" % (name, lab, bias), lambda: f(arr, bias=bias))
            val("%s %s omit bias %r" % (name, lab, bias), lambda: f(arr, bias=bias, nan_policy="omit"))
    val("%s axis 2" % name, lambda: f(A, axis=2))
    val("%s axis (0, 0)" % name, lambda: f(A, axis=(0, 0)))
    val("%s nan_policy bad" % name, lambda: f(A, nan_policy="bad"))
val("kurtosis pearson", lambda: st.kurtosis(A, fisher=False))
val("kurtosis pearson unbiased", lambda: st.kurtosis(A, axis=1, fisher=False, bias=False))

# ------------------------------------------------------------------ zscore
Z = np.array([[1.0, 4.0, 2.0, 8.0], [3.0, 3.0, 3.0, 3.0], [np.nan, 1.0, 5.0, 2.0]])
for lab, arr in (("f64", A), ("f32", A32), ("int", Ai), ("nan", Z), ("complex", A[:3] + 1j * A[1:4])):
    for axis in (0, 1, -1, None, (0, 1)):
        for ddof in (0, 1):
            for pol in ("propagate", "omit", "raise"):
                (valc if lab == "complex" else val)("zscore %s axis %r ddof %d %s" % (lab, axis, ddof, pol),
                                                   lambda: st.zscore(arr, axis=axis, ddof=ddof, nan_policy=pol))
for lab, arr in (("constant", [5.0, 5.0, 5.0]), ("one", [3.0]), ("nan only", [np.nan, np.nan]), ("tiny", [1e-300, 3e-300]),
                 ("near constant", [1.0, 1.0 + 2 ** -52, 1.0]), ("inf", [1.0, np.inf]), ("empty", [])):
    for pol in ("propagate", "omit"):
        for ddof in (0, 1):
            val("zscore %s %s ddof %d" % (lab, pol, ddof), lambda: st.zscore(arr, ddof=ddof, nan_policy=pol))
val("zscore all-nan row omit", lambda: st.zscore([[np.nan, np.nan], [1.0, 2.0]], axis=1, nan_policy="omit"))
val("zscore ddof 5", lambda: st.zscore([1.0, 2.0, 4.0], ddof=5))
val("zscore axis 3", lambda: st.zscore(A, axis=3))

# ------------------------------------------------------------------ sem
for lab, arr in (("f64", A), ("f32", A32), ("int", Ai), ("nan", An)):
    for axis in (0, 1, None, (0, 1)):
        for pol in ("propagate", "omit", "raise"):
            val("sem %s axis %r %s" % (lab, axis, pol), lambda: st.sem(arr, axis=axis, nan_policy=pol))
    val("sem %s ddof 0 keepdims" % lab, lambda: st.sem(arr, ddof=0, keepdims=True))
    val("sem %s ddof 2" % lab, lambda: st.sem(arr, axis=1, ddof=2))
for lab, arr in (("one", [3.0]), ("empty", []), ("two", [1.0, 2.0]), ("nan one left", [np.nan, 1.0])):
    for pol in ("propagate", "omit"):
        val("sem %s %s" % (lab, pol), lambda: st.sem(arr, nan_policy=pol))
val("sem 2-d one row", lambda: st.sem(np.ones((1, 3)), axis=0))

# ------------------------------------------------------------------ iqr
Q = np.array([[3.0, 1.0, 4.0, 1.0, 5.0, 9.0, 2.0], [6.0, 5.0, 3.0, 5.0, 8.0, 9.0, 7.0], [9.0, 3.0, 2.0, 3.0, 8.0, 4.0, 6.0]])
Qn = Q.copy()
Qn[1, 3] = np.nan
for lab, arr in (("f64", Q), ("f32", Q.astype(f32)), ("int", Q.astype(int)), ("nan", Qn)):
    for axis in (None, 0, 1, (0, 1)):
        for pol in ("propagate", "omit", "raise"):
            val("iqr %s axis %r %s" % (lab, axis, pol), lambda: st.iqr(arr, axis=axis, nan_policy=pol))
    for interp in ("linear", "lower", "higher", "midpoint", "nearest", "hazen", "weibull", "median_unbiased",
                   "inverted_cdf", "closest_observation"):
        val("iqr %s %s" % (lab, interp), lambda: st.iqr(arr, axis=1, interpolation=interp))
    for r in ((10, 90), (90, 10), (0, 100), (50, 50), (33.3, 66.7)):
        val("iqr %s rng %r" % (lab, r), lambda: st.iqr(arr, rng=r, axis=1))
    for sc in (1.0, 2.0, "normal", "Normal"):
        val("iqr %s scale %r" % (lab, sc), lambda: st.iqr(arr, scale=sc))
    val("iqr %s keepdims" % lab, lambda: st.iqr(arr, axis=0, keepdims=True))
for bad in ({"rng": (1, 2, 3)}, {"rng": (np.nan, 50)}, {"rng": (-1, 50)}, {"rng": (50, 101)}, {"scale": "bad"},
            {"interpolation": "bad"}):
    val("iqr bad %r" % (bad,), lambda: st.iqr(Q, **bad))
for lab, arr in (("empty", []), ("one", [2.0]), ("nan only", [np.nan]), ("inf", [1.0, np.inf, 2.0, 3.0])):
    for pol in ("propagate", "omit"):
        val("iqr %s %s" % (lab, pol), lambda: st.iqr(arr, nan_policy=pol))
val("iqr complex", lambda: st.iqr(np.array([1j, 2.0])))

# ------------------------------------------------------------------ rankdata
R = np.array([[3.0, 1.0, 3.0, 2.0, 1.0, 3.0], [5.0, np.nan, 4.0, 4.0, 1.0, np.nan], [2.0, 2.0, 2.0, 2.0, 2.0, 2.0]])
for method in ("average", "min", "max", "dense", "ordinal"):
    for axis in (None, 0, 1, -1):
        for pol in ("propagate", "omit", "raise"):
            val("rankdata %s axis %r %s" % (method, axis, pol), lambda: st.rankdata(R, method=method, axis=axis, nan_policy=pol))
    val("rankdata %s float32" % method, lambda: st.rankdata(R[0].astype(f32), method=method))
    val("rankdata %s int" % method, lambda: st.rankdata([4, 1, 4, 4, -2], method=method))
    val("rankdata %s strings" % method, lambda: st.rankdata(["b", "a", "b", "10", "9", "a"], method=method))
for lab, kw in (("empty axis 1", {"axis": 1}), ("empty axis 5", {"axis": 5}), ("empty 2-d axis 0", {"axis": 0})):
    val("rankdata %s" % lab, lambda: st.rankdata(np.empty((0, 3)) if "2-d" in lab else [], **kw))
val("rankdata axis 2", lambda: st.rankdata(R, axis=2))
val("rankdata method bad", lambda: st.rankdata(R, method="bad"))
val("rankdata nan_policy bad", lambda: st.rankdata(R, nan_policy="bad"))
val("rankdata scalar", lambda: st.rankdata(5.0))

# ------------------------------------------------------------------ pearsonr
X = np.array([[1.0, 2.0, 3.5], [2.0, 0.5, 4.0], [3.0, 7.0, 1.0], [4.5, 1.0, 1.5], [5.0, 3.0, 2.0]])
Y = np.array([[2.0, 1.0, 2.5], [1.0, 3.5, 3.0], [4.0, 6.0, 0.5], [3.0, 2.0, 2.0], [6.0, 2.5, 1.0]])
for alt in ("two-sided", "less", "greater"):
    for axis in (0, 1, -1, None):
        test("pearsonr axis %r %s" % (axis, alt), lambda: st.pearsonr(X, Y, axis=axis, alternative=alt))
        # (axis 0: each slice strided in memory, where OpenBLAS's sdot sums in an order Sagebrush doesn't follow)
        test("pearsonr f32 axis %r %s" % (axis, alt), lambda: st.pearsonr(X.astype(f32), Y.astype(f32), axis=axis, alternative=alt),
             exact=axis != 0)
    test("pearsonr broadcast %s" % alt, lambda: st.pearsonr(X[:, :1], Y, alternative=alt))
    test("pearsonr 1-d %s" % alt, lambda: st.pearsonr(X[:, 0], Y[:, 2], alternative=alt))
    test("pearsonr two %s" % alt, lambda: st.pearsonr([1.0, 3.0], [5.0, 4.0], alternative=alt))
    test("pearsonr int %s" % alt, lambda: st.pearsonr([1, 2, 3, 5], [2, 1, 4, 4], alternative=alt))
    for cl in (0.9, 0.95):
        for xs, ys in ((X[:, 0], Y[:, 0]), (X[:4, 0], Y[:4, 1]), (X[:3, 0], Y[:3, 0]), (X, Y), (X.astype(f32), Y.astype(f32))):
            r, err = call("pearsonr ci", lambda: st.pearsonr(xs, ys, alternative=alt).confidence_interval(cl))
            if not err:
                print("pearsonr ci %s %r" % (alt, cl), type(r).__name__, fmt(r.low)[:24], fmt(r.high)[:24])
                # (float32 slices strided in memory: r to float32's precision only, see above)
                check("pearsonr ci %s %r" % (alt, cl), np.concatenate([np.ravel(r.low), np.ravel(r.high)]).astype(float),
                      1e-5 if np.asarray(r.low).dtype == f32 else 1e-6)
test("pearsonr constant column", lambda: st.pearsonr(np.column_stack([X[:, 0], np.ones(5)]), Y[:, :2]))
test("pearsonr near constant", lambda: st.pearsonr([1.0, 1.0 + 2 ** -50, 1.0 - 2 ** -51, 1.0], [1.0, 2.0, 3.0, 4.0]))
test("pearsonr nan", lambda: st.pearsonr([1.0, np.nan, 3.0], [1.0, 2.0, 4.0]))
test("pearsonr perfect", lambda: st.pearsonr([1.0, 2.0, 3.0], [2.0, 4.0, 6.0]))
for bad, kw in (("one", ([1.0], [2.0], {})), ("lengths", ([1.0, 2.0, 3.0], [1.0, 2.0], {})),
                ("shapes", (np.ones((2, 3)), np.ones((3, 2)), {})), ("axis float", (X, Y, {"axis": 1.5})),
                ("axis tuple", (X, Y, {"axis": (0, 1)})), ("axis 2", (X, Y, {"axis": 2})),
                ("complex", ([1j, 2.0, 3.0], [1.0, 2.0, 4.0], {})), ("method", (X, Y, {"method": "bad"}))):
    test("pearsonr %s" % bad, lambda: st.pearsonr(kw[0], kw[1], **kw[2]))
r = st.pearsonr(X[:, 0], Y[:, 1])
roundtrip("pearsonr result", r)
print("pearsonr fields", r.statistic == r[0], r.pvalue == r[1], fmt(r.correlation))
roundtrip("pearsonr nd result", st.pearsonr(X, Y), pickled=False)
r = copy.copy(st.pearsonr(X[:, 0], Y[:, 1]))
print("pearsonr copy ci", fmt(r.confidence_interval().low))

# ------------------------------------------------------------------ spearmanr
S1 = [3.0, 1.0, 4.0, 1.0, 5.0, 9.0, 2.0, 6.0]
S2 = [2.0, 7.0, 1.0, 8.0, 2.0, 8.0, 1.0, 8.0]
for alt in ("two-sided", "less", "greater"):
    test("spearmanr ties %s" % alt, lambda: st.spearmanr(S1, S2, alternative=alt))
    test("spearmanr 2-d columns %s" % alt, lambda: st.spearmanr(np.column_stack([S1, S2]), alternative=alt))
    test("spearmanr 2-d rows %s" % alt, lambda: st.spearmanr(np.vstack([S1, S2]), axis=1, alternative=alt))
    test("spearmanr axis None %s" % alt, lambda: st.spearmanr(S1, S2, axis=None, alternative=alt))
    for pol in ("propagate", "omit", "raise"):
        test("spearmanr nan %s %s" % (pol, alt), lambda: st.spearmanr(S1 + [np.nan, 3.0], S2 + [4.0, np.inf], nan_policy=pol, alternative=alt))
    test("spearmanr omit three left %s" % alt, lambda: st.spearmanr([1.0, np.nan, 2.0, 5.0], [3.0, 1.0, 1.0, 0.0], nan_policy="omit", alternative=alt))
test("spearmanr omit one left", lambda: st.spearmanr([1.0, np.nan], [2.0, 3.0], nan_policy="omit"))
test("spearmanr omit zeros", lambda: st.spearmanr([0.0, np.nan, 0.0], [0.0, 1.0, 0.0], nan_policy="omit"))
test("spearmanr omit axis None", lambda: st.spearmanr([1.0, np.nan, 2.0, 3.0], [3.0, 1.0, 1.0, 0.0], axis=None, nan_policy="omit"))
test("spearmanr constant", lambda: st.spearmanr([1.0, 1.0, 1.0], [1.0, 2.0, 3.0]))
test("spearmanr strings", lambda: st.spearmanr(["b", "a", "c", "ab"], ["x", "y", "w", "z"]))
test("spearmanr one", lambda: st.spearmanr([1.0], [2.0]))
test("spearmanr empty", lambda: st.spearmanr([], []))
test("spearmanr 1-d only", lambda: st.spearmanr([1.0, 2.0, 3.0]))
test("spearmanr 3-d", lambda: st.spearmanr(np.ones((2, 2, 2))))
test("spearmanr int", lambda: st.spearmanr([1, 5, 2, 4], [3, 1, 2, 2]))
test("spearmanr float32", lambda: st.spearmanr(np.array(S1, f32), np.array(S2, f32)))
r = st.spearmanr(S1, S2)
roundtrip("spearmanr result", r)
print("spearmanr fields", r.statistic == r[0], fmt(r.correlation))

# ------------------------------------------------------------------ kendalltau
K1 = [12.0, 2.0, 1.0, 12.0, 2.0, 7.0, 3.0, 5.0]
K2 = [1.0, 4.0, 7.0, 1.0, 0.0, 2.0, 2.0, 9.0]
N1 = list(rng.permutation(12).astype(float))
N2 = list(rng.permutation(12).astype(float))
B1 = rng.normal(size=40)
B2 = B1 + rng.normal(size=40)
for alt in ("two-sided", "less", "greater"):
    for method in ("auto", "asymptotic", "exact"):
        for variant in ("b", "c"):
            for lab, (a, b) in (("ties", (K1, K2)), ("no ties", (N1, N2)), ("large", (B1, B2)), ("sorted", ([1, 2, 3, 4], [1, 2, 3, 4])),
                                ("one swap", ([1, 2, 3, 4, 5], [1, 2, 4, 3, 5]))):
                test("kendalltau %s %s %s %s" % (lab, alt, method, variant),
                     lambda: st.kendalltau(a, b, alternative=alt, method=method, variant=variant), 1e-10)
KN = np.array([K1, K2, N1[:8]])
KM = np.array([K2, N2[:8], K1])
for axis in (None, 0, 1, -1, (0, 1)):
    for pol in ("propagate", "omit", "raise"):
        kn = KN.copy()
        kn[1, 2] = np.nan
        test("kendalltau 2-d axis %r %s" % (axis, pol), lambda: st.kendalltau(kn, KM, axis=axis, nan_policy=pol), 1e-10)
    test("kendalltau 2-d axis %r keepdims" % (axis,), lambda: st.kendalltau(KN, KM, axis=axis, keepdims=True), 1e-10)
test("kendalltau float32", lambda: st.kendalltau(np.array(K1, f32), np.array(K2, f32)))
test("kendalltau int", lambda: st.kendalltau([3, 1, 2, 5], [1, 2, 4, 3]))
test("kendalltau constant", lambda: st.kendalltau([1.0, 1.0, 1.0], [1.0, 2.0, 3.0]))
test("kendalltau one", lambda: st.kendalltau([1.0], [2.0]))
test("kendalltau empty", lambda: st.kendalltau([], []))
test("kendalltau nan propagate", lambda: st.kendalltau([1.0, np.nan, 3.0, 4.0], [1.0, 2.0, 4.0, 3.0]))
test("kendalltau nan omit", lambda: st.kendalltau([1.0, np.nan, 3.0, 4.0], [1.0, 2.0, 4.0, 3.0], nan_policy="omit"))
test("kendalltau nan omit one left", lambda: st.kendalltau([1.0, np.nan], [1.0, 2.0], nan_policy="omit"))
test("kendalltau sizes", lambda: st.kendalltau([1.0, 2.0, 3.0], [1.0, 2.0]))
test("kendalltau exact ties", lambda: st.kendalltau(K1, K2, method="exact"))
test("kendalltau method bad", lambda: st.kendalltau(N1, N2, method="bad"))
test("kendalltau variant bad", lambda: st.kendalltau(N1, N2, variant="a"))
test("kendalltau alternative bad", lambda: st.kendalltau(B1, B2, alternative="bad"))
test("kendalltau asymptotic two", lambda: st.kendalltau([1.0, 2.0], [2.0, 1.0], method="asymptotic"))
r = st.kendalltau(K1, K2)
roundtrip("kendalltau result", r)
print("kendalltau fields", r.statistic == r[0], fmt(r.correlation))

# ------------------------------------------------------------------ linregress
LX = np.array([[0.0, 1.0, 2.0, 3.0, 4.5], [1.0, 1.5, 4.0, 2.0, 0.5], [2.0, 3.0, 5.0, 8.0, 13.0]])
LY = np.array([[1.0, 2.5, 2.0, 4.0, 5.5], [0.5, 1.0, 2.0, 1.5, 3.0], [3.0, 1.0, 4.0, 1.0, 5.0]])
for alt in ("two-sided", "less", "greater"):
    for axis in (0, 1, -1, None, (0, 1)):
        lin("linregress axis %r %s" % (axis, alt), lambda: st.linregress(LX, LY, axis=axis, alternative=alt))
        lin("linregress f32 axis %r %s" % (axis, alt), lambda: st.linregress(LX.astype(f32), LY.astype(f32), axis=axis, alternative=alt))
    lin("linregress broadcast %s" % alt, lambda: st.linregress(LX[0], LY, axis=1, alternative=alt))
for pol in ("propagate", "omit", "raise"):
    ln = LY.copy()
    ln[1, 2] = np.nan
    for axis in (0, 1, None):
        lin("linregress nan %s axis %r" % (pol, axis), lambda: st.linregress(LX, ln, axis=axis, nan_policy=pol))
    lin("linregress nan %s keepdims" % pol, lambda: st.linregress(LX, ln, axis=1, nan_policy=pol, keepdims=True))
    lin("linregress omit one left %s" % pol, lambda: st.linregress([1.0, np.nan, 3.0], [np.nan, 2.0, 1.0], nan_policy=pol))
for lab, (a, b, kw) in (("two", ([1.0, 2.0], [3.0, 1.0], {})), ("one", ([1.0], [2.0], {})),
                        ("sizes none", ([1.0, 2.0, 3.0], [1.0, 2.0], {"axis": None})),
                        ("sizes none short", ([1.0, 2.0, 3.0], [1.0], {"axis": None})),
                        ("constant x", ([1.0, 1.0, 1.0], [1.0, 2.0, 3.0], {})), ("constant y", ([1.0, 2.0, 3.0], [2.0] * 3, {})),
                        ("both constant", ([1.0] * 3, [2.0] * 3, {})), ("int", ([1, 2, 4, 5], [2, 3, 3, 9], {})),
                        ("object floats", (np.array([1.0, 2.0, 3.0], dtype=object), [1.0, 2.0, 4.0], {})),
                        ("object one", (np.array([1.0], dtype=object), [1.0], {})),
                        ("close fit", ([0.0, 1.0, 2.0, 3.0], [1.0, 3.0, 5.0, 7.0 + 2 ** -40], {})),
                        ("f32 close", (np.array([0, 1, 2, 3], f32), np.array([0.1, 0.2, 0.3, 0.4000001], f32), {})),
                        ("axis 2", (LX, LY, {"axis": 2})), ("alternative bad", ([1.0, 2.0, 4.0], [1.0, 3.0, 2.0], {"alternative": "bad"})),
                        ("nan_policy bad", ([1.0, 2.0, 4.0], [1.0, 3.0, 2.0], {"nan_policy": "bad"}))):
    lin("linregress %s" % lab, lambda: st.linregress(a, b, **kw))
r = st.linregress([1.0, 2.0, 4.0], [1.0, 3.0, 2.0])
for how, g in (("copy", copy.copy), ("pickle", lambda v: pickle.loads(pickle.dumps(v)))):
    c = g(r)
    print("linregress", how, type(c).__name__, len(c), fmt(c.intercept_stderr), c == r)

# ------------------------------------------------------------------ describe's result
d = st.describe([1.0, 2.0, 4.0, 7.0])
for how, g in (("copy", copy.copy), ("deepcopy", copy.deepcopy), ("pickle", lambda v: pickle.loads(pickle.dumps(v)))):
    c = g(d)
    print("describe", how, type(c).__name__, len(c), c._fields, fmt(c.mean), fmt(c.minmax[1]), fmt(c.kurtosis))
print("describe one", len(copy.copy(st.describe([1.0]))), len(pickle.loads(pickle.dumps(st.describe([1.0])))))

# ------------------------------------------------------------------ review round: NaN signs of an inf sample
# (x - inf's NaN is negative; NumPy's clip, maximum and minimum keep the NaN operand itself, sign and all)
for lab, a, b in (("x inf", [0.0, 1.0, np.inf], [1.0, 2.0, 3.0]), ("y inf", [1.0, 2.0, 3.0], [0.0, 1.0, np.inf]),
                  ("x -inf", [0.0, 1.0, -np.inf], [1.0, 2.0, 3.0]), ("both inf", [np.inf, 1.0, 2.0], [-np.inf, 3.0, 4.0]),
                  ("inf 4", [0.0, 1.0, np.inf, 3.0], [1.0, 2.0, 3.0, 4.0]), ("y -inf 4", [1.0, 2.0, 3.0, 4.0], [5.0, -np.inf, 7.0, 8.0])):
    for dt in (np.float64, f32):
        r, err = call("linregress signs %s %s" % (lab, dt.__name__), lambda: st.linregress(np.array(a, dt), np.array(b, dt)))
        if not err:
            print("linregress signs %s %s" % (lab, dt.__name__),
                  [bool(np.signbit(v)) for v in (r.slope, r.intercept, r.rvalue, r.pvalue, r.stderr, r.intercept_stderr)])
NEG_NAN = np.array([np.inf]) - np.inf
for dt in (np.float64, f32):
    n1, one = NEG_NAN.astype(dt), np.ones(1, dt)
    for name, g in (("maximum", np.maximum), ("minimum", np.minimum)):
        print("nan sign", name, dt.__name__, np.signbit(g(n1, one)).tolist(), np.signbit(g(one, n1)).tolist(),
              np.signbit(g(n1, np.abs(n1))).tolist(), np.signbit(g(np.abs(n1), n1)).tolist(),
              np.signbit(g(np.repeat(n1, 9), 1.0)).tolist(), np.signbit(g(n1[0], 1.0)).tolist())
    print("nan sign clip", dt.__name__, np.signbit(np.clip(n1, -1, 1)).tolist(), np.signbit(np.clip(np.repeat(n1, 9), -1.0, 1.0)).tolist())
for alt in ("two-sided", "less", "greater"):
    test("pearsonr arcsine %s" % alt, lambda: st.pearsonr([-1.3, 1.0, -2.0], [-3.967547, 1.78464, -2.0], alternative=alt))


# (sem, iqr and kendalltau by a star import, as SciPy exports them: issue #19365)
def _star():
    ns = {}
    exec("from scipy.stats import *", ns)
    return ns


_ns = _star()
print("star import has", [n for n in ("sem", "iqr", "kendalltau") if n in _ns])
check("star sem", _ns["sem"]([1.0, 2.0, 3.0, 4.0]), 1e-14)
check("star iqr", _ns["iqr"]([1.0, 2.0, 3.0, 4.0, 10.0]), 1e-14)
check("star kendalltau", _ns["kendalltau"]([1, 2, 3, 4], [1, 3, 2, 4]).statistic, 1e-14)
