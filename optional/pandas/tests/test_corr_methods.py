# corr's other methods and arguments, and cov: Spearman's and Kendall's correlations (exact floats: pandas'
# nancorr_spearman and nancorr_kendall steps), min_periods as pandas converts it per method, a callable's inputs
# (read-only where pandas passes a view of its one float block) and results (stored as NumPy stores a scalar),
# the order of pandas' checks, and DataFrame.cov / Series.cov. Covariances without missing values go through
# NumPy's dot (OpenBLAS, whose last bits depend on the machine), so those are printed to 12 significant digits;
# with missing values they are pandas' nancorr, exact.
import numpy as np
import pandas as pd
from _cases import case

D = pd.DataFrame
d1 = D({"a": [0.0], "b": [1.0]})
d2 = D({"a": [0.0, 1.0, 3.0], "b": [1.0, 0.5, 2.0]})
rng = np.random.RandomState(4)
wide = D(rng.standard_normal((300, 4)), columns=["a", "b", "c", "d"])
wide.loc[[3, 50, 51], "b"] = np.nan
wide.loc[[7, 9], "d"] = np.inf
wide.loc[[11], "c"] = -np.inf
ties = D({"x": rng.randint(0, 5, 2000).astype(float), "y": rng.randint(0, 3, 2000).astype(float),
          "z": np.round(rng.standard_normal(2000), 1)})
ties.loc[[5, 6, 700], "y"] = np.nan


def exact(f):
    return f.to_numpy().tolist()


def g12(f):
    return [["%.12g" % v for v in row] for row in f.to_numpy().tolist()]


def flags(a, b):
    return float(a.flags.writeable) + 2 * float(b.flags.writeable)


def write(a, b):
    a[0] = 5.0
    return 0.5


# a callable's inputs: read-only where pandas' array is a view of its one block of floats
case("callable.writeable-float64", lambda: exact(d2.corr(flags)))
case("callable.writeable-float32", lambda: exact(d2.astype("float32").corr(flags)))
case("callable.writeable-int", lambda: exact(D({"a": [0, 1, 3], "b": [1, 0, 2]}).corr(flags)))
case("callable.writeable-bool", lambda: exact(D({"a": [True, False], "b": [False, True]}).corr(flags)))
case("callable.writeable-mixed", lambda: exact(D({"a": [0, 1, 3], "b": [1.0, 0.5, 2.0]}).corr(flags)))
case("callable.writeable-str", lambda: exact(D({"a": ["0", "1"], "b": [1.0, 0.5]}).corr(flags)))
case("callable.writeable-numeric-only", lambda: exact(D({"a": [0.0, 1.0], "s": ["x", "y"], "b": [1.0, 0.5]}).corr(flags, numeric_only=True)))
case("callable.writeable-missing", lambda: exact(D({"a": [0.0, np.nan, 3.0], "b": [1.0, 0.5, 2.0]}).corr(flags)))
case("callable.write", lambda: d2.corr(write))
case("callable.write-int", lambda: exact(D({"a": [0, 1, 3], "b": [1.0, 0.5, 2.0]}).corr(write)))
case("callable.input-dtype", lambda: exact(D({"a": [1, 2], "b": [True, False]}).corr(lambda a, b: float(a.dtype == np.float64))))
case("callable.series-writeable", lambda: d2["a"].corr(d2["b"], method=flags))
case("callable.series-writeable-int", lambda: pd.Series([1, 2, 3]).corr(d2["b"], method=flags))
case("callable.series-writeable-missing", lambda: pd.Series([1.0, np.nan, 3]).corr(d2["b"], method=flags))

# what a callable returns, stored into a float64 matrix
for name, value in [("none", None), ("str", "3"), ("bool", True), ("int", 7), ("0d-array", np.array(2.5)),
                    ("float32", np.float32(0.1)), ("nan", np.nan)]:
    case("callable.returns-" + name, lambda value=value: exact(d1.corr(lambda a, b: value)))
for name, value in [("array", np.array([2.5])), ("list", [2.5]), ("tuple", (1.0, 2.0)), ("complex", 1j),
                    ("huge-int", 2 ** 1100), ("bad-str", "x"), ("object", object())]:
    case("callable.returns-" + name, lambda value=value: d1.corr(lambda a, b: value))

# min_periods as each method converts it
for name, mp in [("none", None), ("str", "2"), ("float", 1.5), ("float-2.5", 2.5), ("np-float", np.float64(2.0)),
                 ("bool", True), ("np-int8", np.int8(2)), ("negative", -1), ("huge", 2 ** 70), ("nan", float("nan")),
                 ("inf", float("inf"))]:
    for m in ["pearson", "spearman", "kendall"]:
        case("min-periods.%s.%s" % (m, name), lambda m=m, mp=mp: exact(d2.corr(m, min_periods=mp)))
    case("min-periods.cov.%s" % name, lambda mp=mp: g12(d2.cov(min_periods=mp)))
    case("min-periods.cov-missing.%s" % name, lambda mp=mp: exact(D({"a": [0.0, np.nan, 1.0]}).cov(min_periods=mp)))
case("min-periods.callable-float", lambda: exact(D({"a": [1.0]}).corr(lambda a, b: 7, min_periods=1.5)))
case("min-periods.callable-none", lambda: exact(d1.corr(lambda a, b: 7, min_periods=None)))
case("min-periods.callable-high", lambda: exact(d2.corr(lambda a, b: 7, min_periods=4)))
case("min-periods.callable-unused", lambda: D().corr(lambda a, b: 7, min_periods="x").shape)

# pandas converts the columns to floats before checking the method, and checks numeric_only's truth
case("order.convert-before-method", lambda: D({"a": [object()]}).corr(method="bogus"))
case("order.bad-str-before-method", lambda: D({"a": ["x"]}).corr(method="bogus"))
case("order.method-before-min-periods", lambda: D({"a": [1.0]}).corr(method="bogus", min_periods="x"))
case("order.min-periods-on-empty", lambda: D().corr(min_periods="x"))
case("order.spearman-min-periods-on-empty", lambda: D().corr("spearman", min_periods=None))
case("numeric-only.array", lambda: D().corr(numeric_only=np.array([True, False])).shape)
case("numeric-only.one-array", lambda: D({"a": [1.0], "s": ["x"]}).corr(numeric_only=np.array([True])).shape)
case("numeric-only.empty-str", lambda: D({"a": [1.0, 2.0]}).corr(numeric_only=""))
case("numeric-only.cov-array", lambda: D().cov(numeric_only=np.array([True, False])).shape)

# the columns' labels after numeric_only: a RangeIndex keeps its step
R = pd.RangeIndex
for name, cols, row in [("one-of-two", R(2, 6, 2), [1, "0"]), ("none", R(2, 6, 2), ["1", "0"]), ("all", R(2, 6, 2), [1, 2.0]),
                        ("evenly", R(0, 9, 3), [1, "x", 2.0]), ("last-two", R(0, 9, 3), ["x", 1, 2.0]),
                        ("uneven", R(0, 4, 1), [1, "x", 2.0, 3]), ("descending", R(10, 0, -2), [1, "x", 2.0, 3, "y"]),
                        ("named", R(0, 3, 1, name="nm"), [1, "x", 2.0])]:
    case("labels." + name, lambda cols=cols, row=row: D([row], columns=cols).corr(numeric_only=True).columns)
    case("labels.cov-" + name, lambda cols=cols, row=row: D([row], columns=cols).cov(numeric_only=True).index)
case("labels.str-none", lambda: D({"a": ["x"]}).corr(numeric_only=True).columns)

# Pearson's on finite extremes: pandas' Welford updates overflow to NaN, never an error
case("pearson.extremes", lambda: exact(D({"a": [-1e308, 1e308], "b": [0.0, 1.0]}).corr()))
case("pearson.extremes-three", lambda: exact(D({"a": [1e308, 1e308, -1e308], "b": [1e308, 0.0, 1.0]}).corr()))
case("pearson.tiny", lambda: exact(D({"a": [5e-324, 0.0, 1e-320], "b": [0.0, 1.0, 2.0]}).corr()))
case("pearson.min-periods-zero", lambda: exact(D({"a": [np.nan, 1.0], "b": [1.0, np.nan]}).corr(min_periods=0)))

# Spearman's: rank_1d's average ranks, re-ranked where two columns' missing rows differ
case("spearman.frame", lambda: D({"a": [1.0, 2, 3, 4], "b": [1.0, 3, 2, 4]}).corr("spearman"))
case("spearman.ties", lambda: exact(D({"a": [1.0, 1, 3, 4, 4], "b": [1.0, 3, 3, 4, 2]}).corr("spearman")))
case("spearman.missing", lambda: exact(D({"a": [1.0, np.nan, 3, 4, 0], "b": [2.0, 3, np.nan, 1, 0], "c": [1.0, 2, 3, 4, 5]}).corr("spearman")))
case("spearman.same-missing", lambda: exact(D({"a": [1.0, np.nan, 3, 4], "b": [2.0, np.nan, 1, 0]}).corr("spearman")))
case("spearman.inf", lambda: exact(D({"a": [1.0, np.inf, 3, 4], "b": [2.0, 3, 1, 0]}).corr("spearman")))
case("spearman.neg-inf-both", lambda: exact(D({"a": [-np.inf, 2.0, 3, 4], "b": [-np.inf, 3.0, 1, 0]}).corr("spearman")))
case("spearman.neg-inf-one", lambda: exact(D({"a": [-np.inf, 2.0, 3, 4], "b": [1.0, 3.0, 1, 0]}).corr("spearman")))
case("spearman.constant", lambda: exact(D({"a": [1.0, 1, 1], "b": [1.0, 2, 3]}).corr("spearman")))
case("spearman.all-missing", lambda: exact(D({"a": [np.nan, np.nan], "b": [1.0, 2]}).corr("spearman")))
case("spearman.min-periods", lambda: exact(D({"a": [1.0, np.nan, 3, 4], "b": [2.0, 3, 1, 0]}).corr("spearman", min_periods=4)))
case("spearman.min-periods-rows", lambda: exact(d2.corr("spearman", min_periods=5)))
case("spearman.one-row", lambda: exact(d1.corr("spearman")))
case("spearman.empty", lambda: D().corr("spearman"))
case("spearman.no-rows", lambda: exact(D({"a": [], "b": []}).corr("spearman")))
case("spearman.ints-bools", lambda: exact(D({"a": [1, 5, 3], "b": [True, False, True], "c": [0.5, 0.25, 1.0]}).corr("spearman")))
case("spearman.signed-zero", lambda: exact(D({"a": [0.0, -0.0, 1.0], "b": [1.0, 2.0, 3.0]}).corr("spearman")))
case("spearman.wide", lambda: exact(wide.corr("spearman")))
case("spearman.ties-large", lambda: exact(ties.corr("spearman")))
case("spearman.numeric-only", lambda: D({"s": ["a", "b"], "x": [1.0, 2.0], "y": [2.0, 1.0]}).corr("spearman", numeric_only=True))
case("spearman.str", lambda: D({"s": ["cat", "ant"], "x": [1.0, 2.0]}).corr("spearman"))

# Kendall's tau-b
case("kendall.frame", lambda: D({"a": [1.0, 2, 3, 4], "b": [1.0, 3, 2, 4]}).corr("kendall"))
case("kendall.ties", lambda: exact(D({"a": [1.0, 1, 3, 4], "b": [1.0, 3, 3, 4]}).corr("kendall")))
case("kendall.ties-both", lambda: exact(D({"a": [1.0, 1, 1, 2, 2, 3], "b": [1.0, 1, 2, 2, 3, 3]}).corr("kendall")))
case("kendall.anti", lambda: exact(D({"a": [1.0, 2, 3], "b": [3.0, 2, 1]}).corr("kendall")))
case("kendall.missing", lambda: exact(D({"a": [1.0, np.nan, 3, 4, 0], "b": [2.0, 3, np.nan, 1, 0], "c": [1.0, 2, 3, 4, 5]}).corr("kendall")))
case("kendall.inf", lambda: exact(D({"a": [1.0, np.inf, 2], "b": [1.0, 3, 4]}).corr("kendall")))
case("kendall.constant", lambda: exact(D({"a": [1.0, 1, 1], "b": [1.0, 3, 3]}).corr("kendall")))
case("kendall.min-periods", lambda: exact(D({"a": [1.0, 2, np.nan], "b": [1.0, 3, 4]}).corr("kendall", min_periods=3)))
case("kendall.min-periods-two", lambda: exact(D({"a": [1.0, 2, np.nan], "b": [1.0, 3, 4]}).corr("kendall", min_periods=2)))
case("kendall.min-periods-zero", lambda: exact(D({"a": [np.nan, np.nan], "b": [1.0, np.nan]}).corr("kendall", min_periods=0)))
case("kendall.one-row", lambda: exact(d1.corr("kendall")))
case("kendall.empty", lambda: D().corr("kendall"))
case("kendall.no-rows", lambda: exact(D({"a": [], "b": []}).corr("kendall")))
case("kendall.ints-bools", lambda: exact(D({"a": [1, 5, 3, 2], "b": [True, False, True, True], "c": [0.5, 0.25, 1.0, 0.0]}).corr("kendall")))
case("kendall.wide", lambda: exact(wide.corr("kendall")))
case("kendall.ties-large", lambda: exact(ties.corr("kendall")))
case("kendall.numeric-only", lambda: D({"s": ["a", "b"], "x": [1.0, 2.0], "y": [2.0, 1.0]}).corr("kendall", numeric_only=True))

# DataFrame.cov: numpy's cov without missing values (to 12 digits), pandas' nancorr with them (exact)
case("cov.frame", lambda: D({"a": [1.0, 2, 4], "b": [3.0, 1, 2]}).cov())
case("cov.dtypes", lambda: D({"a": [1, 2, 4], "b": [True, False, True]}).cov().dtypes.tolist())
case("cov.wide", lambda: g12(wide[["a", "c"]].cov()))
case("cov.wide-missing", lambda: exact(wide.cov()))
case("cov.ties-missing", lambda: exact(ties.cov()))
case("cov.missing-ddof-unused", lambda: exact(D({"a": [1.0, np.nan, 3], "b": [1.0, 3, 5]}).cov(ddof=3)))
case("cov.min-periods-rows", lambda: exact(d2.cov(min_periods=4)))
case("cov.min-periods-rows-equal", lambda: g12(d2.cov(min_periods=3)))
case("cov.min-periods-missing", lambda: exact(D({"a": [1.0, np.nan, 3], "b": [1.0, 3, 5]}).cov(min_periods=3)))
case("cov.ddof-0", lambda: g12(d2.cov(ddof=0)))
case("cov.ddof-2", lambda: g12(d2.cov(ddof=2)))
case("cov.ddof-float", lambda: g12(d2.cov(ddof=2.0)))
case("cov.ddof-none", lambda: g12(d2.cov(ddof=None)))
case("cov.ddof-too-big", lambda: exact(d2.cov(ddof=3)))
case("cov.ddof-bad-float", lambda: d2.cov(ddof=1.5))
case("cov.ddof-str", lambda: d2.cov(ddof="1"))
case("cov.one-row", lambda: exact(d1.cov()))
case("cov.no-rows", lambda: exact(D({"a": [], "b": []}).cov()))
case("cov.empty", lambda: D().cov())
case("cov.one-column", lambda: D({"a": [1.0, 2.0]}).cov())
case("cov.inf", lambda: exact(D({"a": [1.0, np.inf], "b": [2.0, 3.0]}).cov()))
case("cov.extremes-missing", lambda: exact(D({"a": [-1e308, 1e308, np.nan], "b": [0.0, 1.0, 2.0]}).cov()))
case("cov.numeric-only", lambda: D({"s": ["a", "b"], "x": [1.0, 2.0], "y": [2.0, 1.0]}).cov(numeric_only=True))
case("cov.str", lambda: D({"s": ["cat", "ant"], "x": [1.0, 2.0]}).cov())
case("cov.str-numbers", lambda: g12(D({"s": ["1.5", "2.5", "0.5"], "x": [1.0, 2.0, 4.0]}).cov()))
case("cov.min-periods-str", lambda: d2.cov(min_periods="2"))
case("cov.original-kept", lambda: (d2.cov(), d2)[1])

# Series.cov
s1 = pd.Series([1.0, 2.0, 4.0, 7.0])
s2 = pd.Series([3.0, 1.0, 2.0, 0.5])
case("series-cov.basic", lambda: "%.12g" % s1.cov(s2))
case("series-cov.type", lambda: type(s1.cov(s2)).__name__)
case("series-cov.missing", lambda: "%.12g" % pd.Series([1.0, np.nan, 4.0, 7.0]).cov(s2))
case("series-cov.aligned", lambda: "%.12g" % s1.cov(pd.Series([2.0, 1.0, 5.0], index=[3, 1, 0])))
case("series-cov.no-overlap", lambda: s1.cov(pd.Series([1.0], index=[9])))
case("series-cov.min-periods", lambda: s1.cov(s2, min_periods=5))
case("series-cov.ddof", lambda: "%.12g" % s1.cov(s2, ddof=0))
case("series-cov.ddof-too-big", lambda: s1.cov(s2, ddof=4))
case("series-cov.one", lambda: pd.Series([1.0]).cov(pd.Series([2.0])))
case("series-cov.ints", lambda: "%.12g" % pd.Series([1, 2, 4]).cov(pd.Series([3, 1, 2])))
