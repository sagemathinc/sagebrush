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

# a callable's inputs by how the frame was made: read-only where pandas' constructor consolidated the columns (a
# dict of lists or of Series, a 2-D array, rows) or a deep copy did, and in what astype, head or a selection of
# columns derives from such a frame; a column added or replaced, pd.concat's columns, copy=False's, read_csv's or a
# frame of such a frame keep several blocks, and the arrays passed are writable (test_corr_divergences.py: the
# frames other methods derive from those)
def write7(a, b):
    a[0] = 9.0
    return 7


import io
ser_a, ser_b = pd.Series([1.0, 2.0]), pd.Series([2.0, 1.0])
for name, make in [("dict-lists", lambda: D({"a": [1.0, 2.0], "b": [2.0, 1.0]})),
                   ("dict-series", lambda: D({"a": ser_a, "b": ser_b})),
                   ("array", lambda: D(np.array([[1.0, 2.0], [2.0, 1.0]]))),
                   ("rows", lambda: D([[1.0, 2.0], [2.0, 1.0]])),
                   ("frame-of-frame", lambda: D(D({"a": [1.0, 2.0], "b": [2.0, 1.0]}))),
                   ("concat", lambda: pd.concat([ser_a, ser_b], axis=1)),
                   ("dict-copy-false", lambda: D({"a": [1.0, 2.0], "b": [2.0, 1.0]}, copy=False)),
                   ("dict-series-copy-false", lambda: D({"a": ser_a, "b": ser_b}, copy=False)),
                   ("assign-replaced", lambda: D({"a": [1.0, 2.0], "b": [2.0, 1.0]}).assign(b=[3.0, 1.0])),
                   ("assign-added", lambda: D({"a": [1.0, 2.0]}).assign(b=[3.0, 1.0])),
                   ("read-csv", lambda: pd.read_csv(io.StringIO("a,b\n1.5,2.5\n3.5,1.5\n"))),
                   ("frame-of-concat", lambda: D(pd.concat([ser_a, ser_b], axis=1))),
                   ("frame-of-concat-copy", lambda: D(pd.concat([ser_a, ser_b], axis=1), copy=True)),
                   ("concat-copied", lambda: pd.concat([ser_a, ser_b], axis=1).copy()),
                   ("concat-shallow-copy", lambda: pd.concat([ser_a, ser_b], axis=1).copy(deep=False)),
                   ("concat-astype", lambda: pd.concat([ser_a, ser_b], axis=1).astype("float32")),
                   ("astype", lambda: D({"a": [1.0, 2.0], "b": [2.0, 1.0]}).astype("float32")),
                   ("mixed-astype", lambda: D({"a": [1, 2], "b": [2.0, 1.0]}).astype("float64")),
                   ("head", lambda: D({"a": [1.0, 2.0, 0.0], "b": [2.0, 1.0, 0.0]}).head(2)),
                   ("columns", lambda: D({"a": [1.0, 2.0], "s": ["x", "y"], "b": [2.0, 1.0]})[["a", "b"]])]:
    case("blocks.flags-" + name, lambda make=make: exact(make().corr(flags)))
    case("blocks.write-" + name, lambda make=make: exact(make().corr(write7)))

# min_periods: nancorr's int64 takes any number's __int__ (a Decimal, a Fraction, a 0-d array), not a 1-d array
from decimal import Decimal
from fractions import Fraction
d3 = D({"x": [0.0, 1.0, 4.0], "y": [2.0, 0.0, 5.0]})
for name, mp in [("decimal", Decimal("2.1")), ("0d-float", np.array(2.5)), ("0d-int-high", np.array(4)),
                 ("fraction", Fraction(5, 2)), ("1d", np.array([2])), ("complex", 2 + 0j), ("bytes", b"2")]:
    case("min-periods-objects.pearson-" + name, lambda mp=mp: exact(d3.corr(min_periods=mp)))
    case("min-periods-objects.spearman-" + name, lambda mp=mp: exact(d3.corr("spearman", min_periods=mp)))
    case("min-periods-objects.cov-missing-" + name,
         lambda mp=mp: exact(D({"a": [1.0, 2.0, np.nan], "b": [5.0, 8.0, 3.0]}).cov(min_periods=mp)))
    case("min-periods-objects.cov-" + name, lambda mp=mp: g12(d3.cov(min_periods=mp)))
case("min-periods-objects.kendall-0d", lambda: exact(d3.corr("kendall", min_periods=np.array(3))))

# the method compared as pandas compares it: an array of the name too
for name, m in [("0d-pearson", np.array("pearson")), ("1d-pearson", np.array(["pearson"])), ("2d-pearson", np.array([["pearson"]])),
                ("0d-spearman", np.array("spearman")), ("1d-spearman", np.array(["spearman"])), ("np-str-kendall", np.str_("kendall")),
                ("0d-kendall", np.array("kendall")), ("two", np.array(["pearson", "pearson"])), ("0d-bogus", np.array("x")),
                ("list", ["pearson"])]:
    case("method-arrays." + name, lambda m=m: exact(d3.corr(m)))
case("method-arrays.series", lambda: d3.x.corr(d3.y, method=np.array("pearson")))

# a covariance whose sums cancel: OpenBLAS's order (in blocks of 256 rows, each in order), so pandas' value
xc = [1.0, -1e8, 1e8, 1e8, -1e8, -1.0] + [0.0] * 4
yc = [1.0, -1e8, 1e8, -1e8, 1e8, -1.0] + [0.0] * 4
case("cov-order.frame", lambda: exact(D({"a": xc, "b": yc}).cov()))
case("cov-order.series", lambda: pd.Series(xc).cov(pd.Series(yc)))
case("cov-order.six", lambda: exact(D({"a": xc[:6], "b": yc[:6]}).cov()))
case("cov-order.70", lambda: exact(D({"a": xc * 7, "b": yc * 7}).cov()))
case("cov-order.300", lambda: exact(D({"a": xc * 30, "b": yc * 30}).cov()))
case("cov-order.1000", lambda: exact(D({"a": xc * 100, "b": yc * 100, "c": yc * 100}).cov()))
case("cov-order.series-300", lambda: pd.Series(xc * 30).cov(pd.Series(yc * 30)))

# Series.cov and Series.corr align as pandas' inner join: self's labels in order, each with every match in other
for name, (ia, ib) in [("repeated-self", (["a", "a", "b"], ["a", "b"])), ("repeated-both", (["a", "a", "b", "c"], ["b", "a", "a", "c"])),
                       ("repeated-other", ([3, 1, 2], [1, 3, 3])), ("nan-labels", ([1, 1, np.nan], [np.nan, 1, 3])),
                       ("disjoint", (["a", "b"], ["c", "c"]))]:
    va = [1.0, 3.0, 5.0, 7.0][:len(ia)]
    vb = [2.0, 5.0, 4.0, 1.0][:len(ib)]
    case("align.cov-" + name, lambda va=va, vb=vb, ia=ia, ib=ib: "%.12g" % pd.Series(va, index=ia).cov(pd.Series(vb, index=ib)))
    case("align.corr-" + name, lambda va=va, vb=vb, ia=ia, ib=ib: pd.Series(va, index=ia).corr(pd.Series(vb, index=ib)))

# ddof as numpy's cov takes it: int() of a 0-d array only, a numpy unsigned integer wrapping around, an object refused
for name, dd in [("1d", np.array([0])), ("0d", np.array(0)), ("0d-float", np.array(1.0)), ("uint64", np.uint64(4)),
                 ("uint8", np.uint8(4)), ("uint64-small", np.uint64(1)), ("fraction", Fraction(2)), ("decimal", Decimal(1)),
                 ("bool", True), ("half", Fraction(1, 2))]:
    case("ddof-objects.frame-" + name, lambda dd=dd: g12(d3.cov(ddof=dd)))
    case("ddof-objects.series-" + name, lambda dd=dd: (lambda r: (type(r).__name__, "%.12g" % r))(d3.x.cov(d3.y, ddof=dd)))


# numpy's floating-point errors and warnings, under np.errstate
def caught(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r = f()
    return r, [(x.category.__name__, str(x.message)) for x in w]


def raising(f, **modes):
    with np.errstate(**modes):
        return f()


import warnings
inf2 = D({"a": [1.0, np.inf], "b": [2.0, 3.0]})
case("fp.raise-subtract", lambda: raising(lambda: exact(inf2.cov()), invalid="raise"))
case("fp.raise-subtract-series", lambda: raising(lambda: inf2.a.cov(inf2.b), invalid="raise"))
case("fp.raise-divide", lambda: raising(lambda: exact(D({"a": [1.0], "b": [2.0]}).cov()), divide="raise"))
case("fp.raise-invalid-multiply", lambda: raising(lambda: exact(D({"a": [1.0], "b": [2.0]}).cov()), invalid="raise"))
case("fp.raise-over-reduce", lambda: raising(lambda: exact(D({"a": [1e308, 1e308], "b": [1.0, 2.0]}).cov()), over="raise"))
case("fp.ignore", lambda: raising(lambda: caught(lambda: exact(inf2.cov())), all="ignore"))
case("fp.warn-one-row", lambda: caught(lambda: exact(D({"a": [1.0], "b": [2.0]}).cov())))
case("fp.warn-one-row-series", lambda: caught(lambda: pd.Series([1.0]).cov(pd.Series([2.0]))))
case("fp.warn-ddof", lambda: caught(lambda: exact(d3.cov(ddof=3))))
case("fp.warn-inf", lambda: caught(lambda: exact(inf2.cov())))
case("fp.warn-no-rows", lambda: caught(lambda: exact(D({"a": [], "b": []}).cov())))
case("fp.warn-empty", lambda: caught(lambda: D().cov().shape))
case("fp.warn-mean-overflow", lambda: caught(lambda: exact(D({"a": [1e308, 1e308], "b": [1.0, 2.0]}).cov())))
case("fp.warn-infinities", lambda: caught(lambda: exact(D({"a": [np.inf, -np.inf], "b": [1.0, 2.0]}).cov())))
case("fp.warn-dot-overflow", lambda: caught(lambda: exact(D({"a": [1e308, -1e308, 0.0], "b": [1.0, 2.0, 3.0]}).cov())))
case("fp.warn-uint8", lambda: caught(lambda: g12(d3.cov(ddof=np.uint8(4)))))

# what a callable returns, as NumPy stores it: a NumPy complex's real part (a ComplexWarning per store), bytes parsed
for name, value in [("complex64", np.complex64(2 + 3j)), ("0d-complex", np.array(2 + 3j)), ("complex128", np.complex128(1 + 1j)),
                    ("bytes", b"2.5"), ("bytearray", bytearray(b"1.5")), ("bad-bytes", b"x"), ("spaced-str", " 2.5 "),
                    ("decimal", Decimal("1.5")), ("python-complex", 2 + 3j)]:
    case("callable.stores-" + name, lambda value=value: caught(lambda: exact(d3.corr(lambda a, b: value))))

# a callable's min_periods: a numpy int64's comparison (elementwise with a list or an array, by parts with a complex)
for name, mp in [("list", [2]), ("list-high", [4]), ("tuple", (2,)), ("1d", np.array([2])), ("complex", 2 + 0j),
                 ("complex-imag", 3 + 1j), ("complex-low", 3 - 1j), ("list-two", [1, 2])]:
    case("callable.min-periods-" + name, lambda mp=mp: exact(d3.corr(lambda a, b: 7, min_periods=mp)))

# the columns converted to floats in pandas' block order (a dtype's columns together, the dtypes in order of first
# appearance), so the first failure named is pandas'
O = lambda v: pd.Series(v, dtype="object")
for name, make in [("object-str-object", lambda: D({"a": O([1]), "b": ["a"], "c": O(["b"])})),
                   ("str-object", lambda: D({"a": ["x"], "b": O(["y"])})),
                   ("object-str", lambda: D({"a": O(["y"]), "b": ["x"]})),
                   ("float-str-object", lambda: D({"a": [1.0], "b": ["x"], "c": O([object()])}))]:
    case("convert-order.corr-" + name, lambda make=make: make().corr("invalid"))
    case("convert-order.cov-" + name, lambda make=make: make().cov())

# numeric bytes in an object column convert as NumPy converts them
ob = D({"a": O([b"1", b"2", b"3"]), "b": [3.0, 1.0, 2.0]})
case("bytes.cov", lambda: exact(ob.cov()))
case("bytes.corr", lambda: exact(ob.corr()))
case("bytes.spearman", lambda: exact(ob.corr("spearman")))
case("bytes.kendall", lambda: exact(ob.corr("kendall")))
case("bytes.series-cov", lambda: ob.a.cov(ob.b))
case("bytes.series-corr", lambda: ob.a.corr(ob.b))
case("bytes.missing", lambda: exact(D({"a": O([b"1", None, b"3"]), "b": [3.0, 1.0, 2.0]}).cov()))
case("bytes.bad", lambda: D({"a": O([b"x"])}).cov())
case("bytes.non-ascii", lambda: D({"a": O([b"\xb2"])}).cov())

# a frame cast in the constructor keeps its blocks as astype does: several where the columns had several dtypes
mixed = lambda: D({"a": [1, 2, 3], "b": [2.0, 3.0, 1.0]})
for name, make in [("mixed", mixed), ("float32", lambda: D({"a": np.array([1.0, 2.0], dtype="float32"), "b": [2.0, 1.0]})),
                   ("int", lambda: D({"a": [1, 2, 3], "b": [2, 3, 1]})), ("float", lambda: D({"a": [1.0, 2.0], "b": [2.0, 1.0]}))]:
    for dt in ["float64", "float32"]:
        for cp in [None, True, False]:
            case("blocks.constructor-%s-%s-copy-%s" % (name, dt, cp), lambda make=make, dt=dt, cp=cp: exact(D(make(), dtype=dt, copy=cp).corr(flags)))
case("blocks.constructor-cast-write", lambda: exact(D(mixed(), dtype="float64").corr(write)))

# a cell written in a frame whose block another frame still holds: pandas copies that column into a block of its own
src = D({"a": [1.0, 2.0, 3.0], "b": [2.0, 3.0, 1.0]})
shallow = src.copy(deep=False)
shallow.loc[0, "a"] = 4.0
case("blocks.shallow-written", lambda: exact(shallow.corr(flags)))
case("blocks.shallow-written-write", lambda: exact(shallow.corr(write)))
case("blocks.shallow-source", lambda: exact(src.corr(flags)))
src2 = D({"a": [1.0, 2.0, 3.0], "b": [2.0, 3.0, 1.0]})
shallow2 = src2.copy(deep=False)
src2.iloc[1, 1] = 0.0
case("blocks.shallow-source-written", lambda: exact(src2.corr(flags)))
case("blocks.shallow-unwritten", lambda: exact(shallow2.corr(flags)))
src3 = D({"a": [1.0, 2.0, 3.0], "b": [2.0, 3.0, 1.0]})
passed = D(src3)
passed.loc[2, "b"] = 5.0
case("blocks.passed-written", lambda: exact(passed.corr(flags)))
own = D({"a": [1.0, 2.0, 3.0], "b": [2.0, 3.0, 1.0]})
own.loc[0, "a"] = 4.0
own.iloc[1, 1] = 0.0
case("blocks.own-written", lambda: exact(own.corr(flags)))

# Series.corr / Series.cov align labels by value (a float label finds a RangeIndex's int), and match a NaN label
# with None where each index has one kind of missing label
def pair(ia, ib, da=None, db=None):
    a = pd.Series([1.0, 3.0, 5.0, 4.0][:len(ia)], index=pd.Index(ia, dtype=da))
    b = pd.Series([2.0, 5.0, 7.0, 6.0][:len(ib)], index=None if ib is None else pd.Index(ib, dtype=db))
    return a, b
for name, ia, ib, da, db in [("float-range", [0.0, 1.0], None, None, None), ("float-int", [0.0, 1.0], [0, 1, 2], None, None),
                             ("half-range", [0.5, 1.0, 2.0], None, None, None), ("negzero-range", [-0.0, 1.0], None, None, None),
                             ("nan-none", [np.nan, "x", "y"], [None, "x", "y"], "object", "object"),
                             ("none-nans", [None, "x", "y"], [np.nan, np.nan, "x", "y"], "object", "object"),
                             ("float-nan-object-none", [np.nan, 1.0, 2.0], [None, 1, 2], None, "object"),
                             # (reordered, so joined: two unique indexes through a hash table, where a str index's NaN,
                             # an object NaN and None are different keys; the same kind matches itself)
                             ("str-none-reordered", [None, "x", "y"], [None, "y", "x"], None, "object"),
                             ("nan-none-reordered", [np.nan, "x", "y"], [None, "y", "x"], "object", "object"),
                             ("none-none-reordered", [None, "x", "y"], [None, "y", "x"], "object", "object")]:
    if ib is None:
        ib = [0, 1, 2]
        mk = lambda ia=ia: (pd.Series([1.0, 3.0, 5.0][:len(ia)], index=pd.Index(ia)), pd.Series([2.0, 5.0, 7.0]))
    else:
        mk = lambda ia=ia, ib=ib, da=da, db=db: pair(ia, ib, da, db)
    case("align.cov-" + name, lambda mk=mk: "%.12g" % mk()[0].cov(mk()[1]))
    case("align.cov-reversed-" + name, lambda mk=mk: "%.12g" % mk()[1].cov(mk()[0]))
    case("align.corr-" + name, lambda mk=mk: "%.12g" % mk()[0].corr(mk()[1]))

# which writes split a shared block: pandas sets cells of one column (a column label or position) through its
# column_setitem, which copies that column into a block of its own before the value is checked, so a failing or
# unchanging write splits it too; cells of several columns copy the whole block, which stays one
def written(op, share, typed=True):
    f = D({"x": [1.0, 2.0, 3.0], "y": [3.0, 4.0, 8.0]})
    keep = f.copy(deep=False) if share else None
    try:
        op(f)
        r = "ok"
    except (ValueError, TypeError) as e:
        # (untyped: a column given a list of the wrong length, pandas' TypeError, Sagebrush's ValueError)
        r = type(e).__name__ if typed else "raised"
    return r, exact(f.corr(flags)), exact(f), keep is None


def iset(key, v):
    return lambda f: f.iloc.__setitem__(key, v)


def lset(key, v):
    return lambda f: f.loc.__setitem__(key, v)


ALL = slice(None)
for name, op in [("row-list-length", iset((0, ALL), [1.0, 2.0, 3.0])), ("row-list", iset((0, ALL), [5.0, 6.0])),
                 ("row-scalar", iset((0, ALL), 5.0)), ("row-same", iset((0, ALL), [1.0, 3.0])),
                 ("cell-str", iset((0, 0), "a")), ("cell-object", iset((0, 0), object())), ("cell-list", iset((0, 0), [1, 2])),
                 ("cell", iset((0, 0), 5.0)), ("cell-same", iset((0, 0), 1.0)), ("cell-int", iset((0, 0), 5)),
                 ("cell-bool", iset((0, 1), True)), ("column-list-length", lset((ALL, "x"), [1.0, 2.0])),
                 ("column-list", lset((ALL, "y"), [7.0, 8.0, 9.0])), ("column-no-rows", lambda f: f.loc.__setitem__((f["x"] > 10, "x"), 0.0)),
                 ("label-cell", lset((1, "y"), 0.0)), ("label-cell-str", lset((1, "y"), "a")),
                 ("column-slice", iset((0, slice(0, 1)), 5.0)), ("columns-list", lset((0, ["x", "y"]), 5.0)),
                 ("frame-mask", lambda f: f.__setitem__(f["x"] > 1, 0.0)), ("frame-mask-none", lambda f: f.__setitem__(f["x"] > 10, 0.0))]:
    for share in [True, False]:
        case("blocks.write-%s-%s" % (name, "shared" if share else "own"),
             lambda op=op, share=share, typed=name != "column-list-length": written(op, share, typed))
