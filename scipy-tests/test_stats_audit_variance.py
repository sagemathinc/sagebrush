"""scipy.stats' k-sample variance tests and Fisher's exact test against SciPy (scipy-tests/run.py; the Codex audits
B1368 and B1878): levene, bartlett and fligner with each center, proportiontocut's edges, axis (an int, a tuple, None,
invalid ones), keepdims, nan_policy, empty samples, the samples' dtypes (integer, float32, complex) and large values;
fisher_exact's alternatives on small and larger 2x2 tables, its zero margins and its errors.  The statistics are
compared exactly (SciPy's arithmetic, step for step); the p-values, which come from the special functions, to a
relative tolerance."""
import warnings
import numpy as np
import scipy.stats as st
from _check import check

warnings.simplefilter("ignore")


def fmt(v):
    a = np.asarray(v)
    if a.dtype == np.float32:
        # (float32 statistics to a tolerance: NumPy's float32 scalar power, powf, rounds some squares the other way)
        return "%s %s %s" % (type(v).__name__, a.dtype, list(a.shape))
    if a.dtype.kind in "fc":
        vals = " ".join(repr(complex(x)) if a.dtype.kind == "c" else float(x).hex() for x in a.ravel().tolist())
    else:
        vals = " ".join(repr(x) for x in a.ravel().tolist())
    return "%s %s %s %s" % (type(v).__name__, a.dtype, list(a.shape), vals)


def out(label, f, small=False):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
        except Exception as e:
            print(label, "raises", type(e).__name__)
            return
    if small:
        print(label, "SmallSampleWarning", any(x.category.__name__ == "SmallSampleWarning" for x in w))
    print(label, type(r).__name__, "statistic", fmt(r[0]))
    if np.asarray(r[0]).dtype == np.float32:
        check(label + " statistic", np.asarray(r[0], dtype=float), 1e-6)
    p = np.asarray(r[1])
    print(label, "pvalue", type(r[1]).__name__, p.dtype, list(p.shape))
    pf = np.asarray(p, dtype=float).ravel()
    if pf.size:
        check(label + " p", pf, 1e-6 if p.dtype == np.float32 else 1e-12)


rng = np.random.default_rng(20261104)
TESTS = (("levene", st.levene, True), ("fligner", st.fligner, True), ("bartlett", st.bartlett, False))

# 1. 1-d samples: each center and cut, offsets that make the summation order matter
x = [7, 15, 7, -6, 17, 18, -10, -12, 11]
y = [-4, -8]
for off in (0.0, 2.0 ** 52, 1e3):
    xs = [np.array(x) + off, np.array(y) + off]
    for name, f, centered in TESTS:
        if centered:
            for c in ("median", "mean", "trimmed"):
                out("%s offset %r %s" % (name, off, c), lambda: f(*xs, center=c))
        else:
            out("%s offset %r" % (name, off), lambda: f(*xs))
for trial in range(25):
    k = int(rng.integers(2, 5))
    xs = [np.round(rng.standard_normal(int(rng.integers(2, 30))) * 10.0 ** rng.integers(0, 15)) + 2.0 ** 50
          if trial % 2 else rng.standard_normal(int(rng.integers(2, 30))) * (i + 1) for i in range(k)]
    for name, f, centered in TESTS:
        if centered:
            for c, cut in (("median", 0.05), ("mean", 0.05), ("trimmed", 0.05), ("trimmed", 0.2), ("trimmed", 0.45)):
                out("%s random %d %s %g" % (name, trial, c, cut), lambda: f(*xs, center=c, proportiontocut=cut))
        else:
            out("%s random %d" % (name, trial), lambda: f(*xs))

# 2. dtypes: integer, boolean, float32, complex samples, kept as they are
dtyped = {"int": ([1, 2, 3, 9], [1, 2, 5]), "bool": ([True, False, True], [True, True, False, False]),
          "float32": (np.array([0, 1e20, 2e20], np.float32), np.array([0, 1e20, 3e20], np.float32)),
          "float32 small": (np.array([1, 2, 3], np.float32), np.array([1, 2, 5, 7], np.float32)),
          "complex": (np.array([0, 1 + 1j, 2]), np.array([0, 1 + 7j, 2])),
          "complex nan": (np.array([0, np.nan, 2]), np.array([0, 1 + 7j, 2]))}
for label, xs in dtyped.items():
    for name, f, centered in TESTS:
        for c in (("median", "mean", "trimmed") if centered else (None,)):
            kw = {"center": c} if c else {}
            out("%s %s %s" % (name, label, c), lambda: f(*xs, **kw))

# 3. large values, cut edges, one-observation samples
for name, f, centered in TESTS:
    out("%s overflow" % name, lambda: f([0.0, 0.0], [0.0, 1e155]))
    out("%s singletons" % name, lambda: f([1.0], [2.0], [4.0]))
    out("%s one singleton" % name, lambda: f([1.0], [2.0, 4.0, 5.0]))
    out("%s constant" % name, lambda: f([1.0, 1.0], [1.0, 1.0]))
    out("%s scalar" % name, lambda: f(1.0, [1.0, 2.0]))
    if centered:
        for cut in (0.5, -0.5, -0.2, 0.7, 1.5, 0.34):
            out("%s cut %r" % (name, cut), lambda: f([0, 1, 4], [0, 1, 8], center="trimmed", proportiontocut=cut))
        out("%s cut 0.5 pairs" % name, lambda: f([0, 1], [0, 2], center="trimmed", proportiontocut=0.5))
        out("%s bad center" % name, lambda: f([0, 1, 4], [0, 1, 8], center="middle"))

# 4. too few samples, empty samples
for name, f, centered in TESTS:
    out("%s one empty sample" % name, lambda: f([]), small=True)
    out("%s one sample" % name, lambda: f([1.0, 2.0]))
    out("%s no samples" % name, lambda: f())
    out("%s an empty sample" % name, lambda: f([1.0, 2.0, 4.0], []), small=True)
    out("%s empty columns" % name, lambda: f(np.zeros((0, 3)), np.ones((2, 3))), small=True)
    out("%s empty rows" % name, lambda: f(np.zeros((2, 0)), np.zeros((2, 0))))

# 5. axis: ints, tuples, None, invalid; keepdims
a2 = rng.standard_normal((12, 3)) * 1e3
b2 = rng.standard_normal((9, 3)) + 5
c2 = rng.standard_normal((1, 3))
for name, f, centered in TESTS:
    for ax in (0, -2, 1, -1, None, (0, 1), (1, 0), (-1, 0)):
        for kd in (False, True):
            for c in (("median", "trimmed", "mean") if centered else (None,)):
                kw = {"center": c} if c else {}
                out("%s axis %r keepdims %r %s" % (name, ax, kd, c), lambda: f(a2, b2[:, :1], axis=ax, keepdims=kd, **kw))
                out("%s 3 samples axis %r keepdims %r %s" % (name, ax, kd, c),
                    lambda: f(a2, b2, c2, axis=ax, keepdims=kd, **kw))
    out("%s transposed axis 1" % name, lambda: f(a2.T.copy(), b2.T.copy(), axis=1))
    out("%s tuple keepdims" % name, lambda: f([[0, 1, 4]], [[0, 1, 8]], axis=(0, 1), keepdims=True))
    for ax in (0.5, 1, (0, 0), "a", -2, (0, 3)):
        out("%s 1-d axis %r" % (name, ax), lambda: f([0, 1, 4], [0, 1, 8], axis=ax))
    out("%s mismatched shapes" % name, lambda: f(np.zeros((3, 2)), np.zeros((3, 4))))
    a3 = rng.standard_normal((4, 5, 6))
    b3 = rng.standard_normal((4, 7, 6)) * 3
    for ax in (1, -2, (1, 2), (0, 1), None):
        out("%s 3-d axis %r" % (name, ax), lambda: f(a3, b3[:, :, :1], axis=ax))

# 6. nan_policy, 1-d and n-d
an = a2.copy()
an[0, 0] = np.nan
an[1:, 2] = np.nan
for name, f, centered in TESTS:
    for pol in ("propagate", "omit", "raise"):
        out("%s nan 1-d %s" % (name, pol), lambda: f([1.0, np.nan, 3.0, 4.0], [1.0, 2.0, 5.0], nan_policy=pol))
        out("%s nan only %s" % (name, pol), lambda: f([np.nan, np.nan], [1.0, 2.0, 5.0], nan_policy=pol), small=True)
        for ax in (0, None):
            out("%s nan n-d axis %r %s" % (name, ax, pol), lambda: f(an, b2, axis=ax, nan_policy=pol), small=True)
    out("%s bad nan_policy" % name, lambda: f([1.0, 2.0, 4.0], [1.0, 2.0, 5.0], nan_policy="ignore"))

# 7. fisher_exact: every small table, larger ones, the three alternatives
tables = [[[a, b], [c, d]] for a in range(4) for b in range(4) for c in range(3) for d in range(3)]
tables += [rng.integers(0, s, size=(2, 2)).tolist() for s in (20, 80, 170, 500, 5000, 25000) for _ in range(6)]
tables += [[[1, 0], [0, 1]], [[8, 2], [1, 5]], [[100, 2], [1000, 5]], [[3000, 2900], [2950, 3100]],
           [[40000, 1], [1, 40000]]]
for t in tables:
    for alt in ("two-sided", "less", "greater"):
        out("fisher_exact %r %s" % (t, alt), lambda: st.fisher_exact(t, alternative=alt))
out("fisher_exact default", lambda: st.fisher_exact(np.array([[12, 5], [3, 9]])))
for label, t, kw in (("bad alternative", [[1, 2], [3, 4]], {"alternative": "both"}),
                     ("negative", [[1, -2], [3, 4]], {}), ("1-d", [1, 2, 3, 4], {}), ("3-d", [[[1, 2], [3, 4]]], {}),
                     ("one row", [[1, 2, 3]], {}), ("one column", [[1], [2]], {}), ("zeros 2x3", [[0, 0, 0], [0, 0, 0]], {}),
                     ("2x3 alternative", [[1, 2, 3], [3, 4, 5]], {"alternative": "less"}),
                     ("empty", np.zeros((0, 3)), {}), ("floats", [[1.7, 2.0], [3.0, 4.2]], {}),
                     ("zero margin", [[0, 0], [3, 4]], {}), ("zero column", [[0, 5], [0, 4]], {})):
    out("fisher_exact %s" % label, lambda: st.fisher_exact(t, **kw))

# 8. review round: Bartlett's nearly equal float32 samples (NumPy's float32 log, its own AVX2 loop, decides whether
# the statistic cancels to 0 or a tiny negative, whose p-value is NaN), the result types' named-tuple methods, an
# invalid axis with keepdims, a mean center along a strided axis
x32 = np.array([1, 2, 4], dtype=np.float32)
for k in range(8):
    for label, y32 in (("2^-22", x32 * (1 + k * 2 ** -22)), ("2^-23", x32 * np.float32(1 + k * 2 ** -23))):
        r = st.bartlett(x32, y32)
        print("bartlett float32 near %s %d" % (label, k), type(r[0]).__name__, np.asarray(r[0]).dtype, float(r[0]).hex(),
              "p nan", bool(np.isnan(r[1])), np.asarray(r[1]).dtype)
        check("bartlett float32 near %s %d p" % (label, k), [float(r[1])], 1e-6)
print("bartlett float32 three", float(st.bartlett(x32, x32, x32 * (1 + 3 * 2 ** -22))[0]).hex())
lg = np.array([2.333336591720581, 2.3333334922790527, 2.333335, 2.333336114883423, 0.5, 1e-40, 3.0, 7.0, 1e30, 0.7071067,
               0.7071068, 1.0000001, 0.99999994, 2.0 ** -126, 2.0 ** -149], dtype=np.float32)
print("float32 log", " ".join(float(v).hex() for v in np.log(lg).tolist()), float(np.log(lg[0])).hex(),
      " ".join(float(v).hex() for v in np.log(lg[::-3]).tolist()), np.log(np.array([7, 300], np.int16)).dtype)
with np.errstate(all="ignore"):
    print("float32 log special", np.log(np.array([0.0, -1.0, np.inf, np.nan, -np.inf], np.float32)).tolist(),
          np.signbit(np.log(np.array([0.0, -1.0, np.inf, np.nan, -np.inf], np.float32))).tolist())
for name, f, centered in TESTS:
    r = f([1., 2., 4.], [1., 2., 8.])
    print(name, "named tuple", type(r).__name__, r._fields, sorted(r._asdict()), type(r._replace(pvalue=0.5)).__name__,
          r._replace(pvalue=0.5)[1], len(r), r.statistic == r[0], r.pvalue == r[1])
    check(name + " _asdict", [r._asdict()["statistic"], r._asdict()["pvalue"]], 1e-12)
    for ax in ([0], np.array([0]), np.array(0), [0.0], (0,), [-1]):
        for kd in (True, False):
            out("%s axis %r keepdims %r" % (name, ax, kd), lambda: f([0, 1, 4], [0, 1, 8], axis=ax, keepdims=kd))
    out("%s 2-d axis list keepdims" % name, lambda: f([[0, 1, 4]], [[0, 1, 8]], axis=[0, 1], keepdims=True))
r = st.fisher_exact([[8, 2], [1, 5]])
print("fisher_exact named", type(r).__name__, sorted(r._asdict()))


def col(v):
    return [[2. ** 52 + t, 0.] for t in v]


ca, cb = [-11, 32, -41, 1, 28, -10, 19, -36, -35, -47], [-300, -80, -160, -160, 290, 20]
for name, f, centered in TESTS:
    for c in ("mean", "median", "trimmed") if centered else ("",):
        kw = {"center": c} if c else {}
        out("%s strided column %s" % (name, c), lambda: f(col(ca), col(cb), **kw))
        out("%s strided column 1-d %s" % (name, c), lambda: f(np.array(col(ca))[:, 0], np.array(col(cb))[:, 0], **kw))
        out("%s strided column axis 1 %s" % (name, c), lambda: f(np.array(col(ca)).T, np.array(col(cb)).T, axis=1, **kw))
        out("%s float32 column %s" % (name, c), lambda: f(np.array(col(ca), np.float32) - 2. ** 52,
                                                          np.array(col(cb), np.float32), **kw))
