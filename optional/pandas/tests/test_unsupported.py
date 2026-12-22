# Expected divergences (plan-pandas r7 §C4, §D4): every NotImplementedError
# the package raises on purpose, one case each, raised before any work.
# The oracle computes a value for these, so this test's .out is
# Sagebrush's; known.json names each case with its reason.
import builtins
import io
import math
from decimal import Decimal
import numpy as np
import pandas as pd
from _cases import case

s = pd.Series([1, 2])
ss = pd.Series(["a", None])
so = pd.Series(["a", 1])
df = pd.DataFrame({"a": [1, 2]})
dfs = pd.DataFrame({"a": [1, 2], "s": ["x", "y"]})
dfb = pd.DataFrame({"a": [1, 2], "b": [True, False]})

# the r7 §C3 ownership table's rejected rows
case("c3.series-ndarray-copy-false", lambda: pd.Series(np.arange(3), copy=False))
case("c3.frame-ndarray-copy-false", lambda: pd.DataFrame(np.zeros((2, 2)), copy=False))
case("c3.frame-dict-ndarray-copy-false", lambda: pd.DataFrame({"a": np.arange(3)}, copy=False))
case("c3.series-str-to_numpy", lambda: ss.to_numpy())
case("c3.series-str-values", lambda: ss.values)
# (a datetime column's values: pandas gives numpy datetime64, which Sagebrush's numpy lacks; PR A)
sdt = pd.to_datetime(pd.Series(["2020-01-01", "2020-02-01"]))
case("dt.series-values", lambda: sdt.values)
case("dt.series-to_numpy", lambda: sdt.to_numpy())
case("dt.series-to_numpy-copy", lambda: sdt.to_numpy(copy=True))
case("dt.frame-values", lambda: pd.DataFrame({"d": sdt}).values)
case("dt.series-diff", lambda: sdt.diff())
case("dt.timestamp-sub", lambda: pd.Timestamp("2020-01-02") - pd.Timestamp("2020-01-01"))
case("dt.number-without-unit", lambda: pd.to_datetime([1, 2]))
case("dt.timezone", lambda: pd.to_datetime("2020-01-01", utc=True))
case("dt.outside-exact-years", lambda: pd.Timestamp("1600-01-01"))
case("dt.fraction-origin", lambda: pd.to_datetime([43831.5], unit="D", origin="1899-12-30"))
case("dt.fraction-seconds", lambda: pd.to_datetime([0.0, 0.5], unit="s"))
case("dt.all-nat-text", lambda: pd.to_datetime(["NaT", ""]))
case("dt.exact-false-format", lambda: pd.to_datetime(["2020-01-01 extra"], format="%Y-%m-%d", exact=False))
case("dt.far-december", lambda: pd.Timestamp("9999-12-31"))
from datetime import datetime as _dt, timezone as _tz
case("dt.far-datetime", lambda: pd.Timestamp(_dt(2300, 1, 1)))
case("dt.far-list", lambda: pd.to_datetime([_dt(1600, 1, 1)]))
case("dt.far-number", lambda: pd.to_datetime(10 ** 17, unit="us"))
case("dt.tz-list", lambda: pd.to_datetime([_dt(2020, 1, 1, tzinfo=_tz.utc)]))
case("dt.sub-microsecond", lambda: pd.to_datetime(0.0000015, unit="s"))
case("dt.origin-no-unit", lambda: pd.to_datetime(1, origin="2000-01-01"))
case("dt.day-of-year-past-2255", lambda: pd.to_datetime("2255-366", format="%Y-%j"))
case("dt.format-directive-b", lambda: pd.to_datetime("2020-Jan", format="%Y-%b"))
case("dt.format-year-0", lambda: pd.to_datetime("0000-01-01", format="%Y-%m-%d"))
case("c3.series-str-to_numpy-object", lambda: ss.to_numpy(dtype=object))
case("c3.series-object-to_numpy", lambda: so.to_numpy())
case("c3.series-object-values", lambda: so.values)
# (a Decimal or complex NaN in an object column is missing in pandas, not in the subset's isna: a frame export with
# na_value would keep it, so it is refused, as before)
case("c3.frame-object-decimal-nan-na-value", lambda: pd.DataFrame({"a": pd.Series([Decimal("NaN")], dtype=object), "b": [np.nan]}).to_numpy(na_value="missing"))
case("c3.frame-object-complex-nan-na-value", lambda: pd.DataFrame({"a": pd.Series([complex(float("nan"), 1)], dtype=object), "b": [np.nan]}).to_numpy(na_value="missing"))
case("c3.frame-str-to_numpy", lambda: dfs.to_numpy())
case("c3.frame-str-values", lambda: dfs.values)
case("c3.frame-numeric-to_numpy-object", lambda: df.to_numpy(dtype=object))
case("c3.frame-int-bool-to_numpy", lambda: dfb.to_numpy())
case("c3.series-array", lambda: s.array)
case("c3.series-str-to_numpy-copy", lambda: ss.to_numpy(copy=True))

# dtypes and values outside the subset
case("dtype.string", lambda: pd.Series(["a"], dtype="string"))
case("dtype.Int64", lambda: pd.Series([1], dtype="Int64"))
case("value.int-beyond-int64", lambda: pd.Series([2 ** 63]))
case("value.int-beyond-int64-complex", lambda: pd.Series([2 ** 63 + 1, 1 + 2j]))
case("value.int64-beyond-2-53", lambda: pd.Series([2 ** 53 + 1]))
case("value.sum-beyond-2-53", lambda: pd.Series([2 ** 52, 2 ** 52, 1]).sum())
case("frame.ragged-rows", lambda: pd.DataFrame([[1, 2], [3]]))
# (complex values with only numbers and missing values: pandas infers complex128, or complex64 from numpy's
# complex64 with float32; with a str, bool, time or other value it gives object, as Sagebrush does)
def _enlarged(v):
    t = pd.Series([1, 2])
    t.loc[5] = v
    return t
case("value.complex-assign", lambda: df.assign(b=1 + 2j))
case("value.complex-assign-list", lambda: df.assign(b=[1 + 2j, 3 + 4j]))
case("value.complex-assign-array", lambda: df.assign(b=np.array([1 + 2j, 3 + 4j])))
case("value.complex-with-missing", lambda: pd.Series([1j, None, float("nan"), 2]))
case("value.complex64", lambda: pd.Series([np.complex64(1j), np.float32(2)]))
case("value.complex-rows", lambda: pd.DataFrame([[1j, 2]]))
case("value.complex-enlarge", lambda: _enlarged(1j))
def _row_enlarged(v):
    t = pd.DataFrame({"a": [1], "s": ["x"]})
    t.loc[5] = v
    return t
case("value.complex-enlarge-row", lambda: _row_enlarged(1j))
def _empty_enlarged(v):
    t = pd.Series([], dtype=bool)
    t.loc[0] = v
    return t
def _empty_row_enlarged(v):
    t = pd.DataFrame({"a": pd.Series([], dtype=bool)})
    t.loc[0] = v
    return t
case("value.complex-enlarge-empty", lambda: _empty_enlarged(1j))
case("value.complex-enlarge-empty-row", lambda: _empty_row_enlarged(1j))
case("value.complex-nested-dict", lambda: pd.DataFrame({"a": {0: 1j, 1: 2}}))
case("value.complex-empty-assign", lambda: pd.DataFrame().assign(b=1j))
case("value.complex-empty-series", lambda: pd.Series(1j, index=[]))
case("value.complex-empty-frame-dict", lambda: pd.DataFrame({"a": 1j}, index=[]))
case("value.complex-dict", lambda: pd.Series({"x": 1j, "y": 2}))
case("value.complex-apply", lambda: s.apply(lambda x: x * 1j))
case("value.complex-frame-apply", lambda: df.apply(lambda c: c.sum() * 1j))

# names outside the subset
for name in ["NA", "merge", "crosstab", "Timedelta", "MultiIndex", "read_parquet"]:
    case("name.pd." + name, lambda name=name: getattr(pd, name))
for name in ["pivot", "merge", "query", "pivot_table", "nlargest", "plot", "nsmallest", "value_counts", "to_csv", "where"]:
    case("name.DataFrame." + name, lambda name=name: getattr(df, name)() if name in ("merge", "to_csv") else getattr(df, name))
for name in ["str", "rolling", "cummax", "mode", "map", "nlargest", "plot", "nunique", "quantile"]:
    case("name.Series." + name, lambda name=name: getattr(s, name))
case("name.Index.sort_values", lambda: getattr(pd.Index([1]), "sort_values"))
case("name.pd.unknown-is-AttributeError", lambda: getattr(pd, "no_such_name"))
case("name.DataFrame.unknown-is-AttributeError", lambda: df.no_such_name)
# (a column named as a pandas method outside the subset: the method's refusal, not the column)
for name in ["where", "mask"]:
    case("name.DataFrame.column-" + name, lambda name=name: getattr(pd.DataFrame({name: [-3]}), name))

# clip's refusals: inplace, columns other than numbers, a bool bound (a 2-D one too), a frame bound of other labels
case("clip.inplace", lambda: pd.Series([0, 5]).clip(1, inplace=True))
case("clip.bool-column", lambda: pd.Series([True, False]).clip(1))
case("clip.str-column", lambda: pd.DataFrame({"s": ["a"]}).clip("b"))
case("clip.bool-bound", lambda: pd.Series([0, 5]).clip(True))
case("clip.frame-other-labels", lambda: pd.DataFrame({"x": [0]}).clip(pd.DataFrame({"y": [1]})))
case("clip.bool-2d-bound", lambda: pd.DataFrame({"a": [0]}).clip(np.array([[True]])))

# Sorting and reshaping's refusals: forms of those methods outside the subset, and the dtypes they don't take yet
su = pd.Series([1, 2]).astype("uint8")
case("cast.astype-float-beyond-int32", lambda: pd.Series([1.5, 3e9], dtype="float32").astype("int32"))
case("cast.astype-float-beyond-int64", lambda: pd.Series([1e19]).astype("int64"))
case("cast.astype-float-below-int8", lambda: pd.Series([-200.0]).astype("int8"))
case("cast.astype-float32-below-int32", lambda: pd.Series([-3e9], dtype="float32").astype("int32"))
case("cast.astype-float-beyond-uint8", lambda: pd.Series([300.0]).astype("uint8"))
case("d1.astype-errors", lambda: s.astype("float64", errors="ignore"))
case("d1.small-int-setitem", lambda: su.__setitem__(0, 5))
case("d1.sort_values-key", lambda: s.sort_values(key=lambda v: v))
case("d1.apply-func-name", lambda: s.apply("sum"))
case("d1.apply-returns-series", lambda: s.apply(lambda v: pd.Series([v, v])))
case("d1.frame-apply-raw", lambda: df.apply(sum, raw=True))
case("d1.unique-str-missing", lambda: ss.unique())
case("d1.frame-to_numpy-str-missing", lambda: pd.DataFrame({"x": ["a", None]}).to_numpy())
case("d1.rename-level", lambda: df.rename(columns={"a": "b"}, level=0))
case("d1.reset_index-level", lambda: df.reset_index(level=0))
case("d1.fillna-limit", lambda: s.fillna(0, limit=1))
case("d1.asarray-str", lambda: np.asarray(pd.Series(["a", "b"])))
case("d1.frame-asarray-str", lambda: np.asarray(pd.DataFrame({"x": ["a"]})))

# Counting, joining and reshaping's refusals: forms outside the subset (a MultiIndex, an IntervalIndex, the sizes of
# Python objects) and conversions that need an object array or numpy's cast of NaN
case("reshape.value_counts-bins", lambda: pd.Series([1.0, 2.0]).value_counts(bins=2))
case("reshape.concat-keys", lambda: pd.concat([df, df], keys=["p", "q"]))
case("reshape.concat-dict", lambda: pd.concat({"p": df}))
case("reshape.concat-repeated-column", lambda: pd.concat([pd.DataFrame([[1, 2]], columns=["a", "a"]), pd.DataFrame({"b": [1]})]))
case("reshape.concat-union_categories", lambda: pd.concat([df, df], union_categories=True))
case("reshape.drop-level", lambda: df.drop(0, level=0))
case("reshape.series-drop-level", lambda: s.drop(0, level=0))
case("reshape.melt-col_level", lambda: df.melt(col_level=0))
case("reshape.melt-repeated-id", lambda: pd.DataFrame([[1, 2, 3]], columns=["a", "a", "b"]).melt(id_vars="a"))
case("reshape.melt-series", lambda: pd.melt(s))
case("reshape.memory_usage-deep-str", lambda: dfs.memory_usage(deep=True))
case("reshape.series-memory_usage-deep-str", lambda: pd.Series(["a"]).memory_usage(deep=True))
case("reshape.info-deep-str", lambda: dfs.info(memory_usage="deep"))
case("reshape.to_numpy-datetime-to-int", lambda: sdt.to_numpy(dtype="int64"))
case("reshape.to_numpy-kwargs", lambda: s.to_numpy(foo=1))

# describe and corr's refusals: datetime columns, a Series' rank correlations, and the forms outside the subset
case("stats.describe-datetime", lambda: pd.DataFrame({"t": sdt, "a": [1, 2]}).describe())
case("stats.series-describe-datetime", lambda: sdt.describe())
case("stats.describe-include-unknown", lambda: df.describe(include=["timedelta"]))
case("stats.series-corr-spearman", lambda: s.corr(s, method="spearman"))
case("stats.series-corr-kendall", lambda: s.corr(s, method="kendall"))
case("stats.corr-datetime", lambda: pd.DataFrame({"t": sdt, "a": [1.0, 2.0]}).corr())
case("stats.series-corr-frame", lambda: s.corr(df))
case("stats.series-cov-missing-labels", lambda: pd.Series([1., 3., 5.], index=pd.Index([None, np.nan, "x"], dtype="object"))
     .cov(pd.Series([2., 5.], index=pd.Index([None, "x"], dtype="object"))))

# groupby's refusals: several keys and lists of functions need a MultiIndex; the methods outside the subset
gdf = pd.DataFrame({"k": ["a", "a", "b"], "j": [1, 2, 1], "n": [1, 2, 3]})
case("groupby.several-keys", lambda: gdf.groupby(["k", "j"]))
case("groupby.frame-agg-list", lambda: gdf.groupby("k").agg(["sum", "mean"]))
case("groupby.agg-dict-of-lists", lambda: gdf.groupby("k").agg({"n": ["sum", "max"]}))
case("groupby.transform", lambda: gdf.groupby("k")["n"].transform("mean"))
case("groupby.apply", lambda: gdf.groupby("k")["n"].apply(lambda v: v.sum()))
case("groupby.frame-prod", lambda: gdf.groupby("k").prod())
case("groupby.agg-name-outside", lambda: gdf.groupby("k")["n"].agg("prod"))
case("groupby.by-function", lambda: gdf.groupby(len))
case("groupby.observed", lambda: gdf.groupby("k", observed=False))
case("groupby.series-other-labels", lambda: gdf["n"].groupby(pd.Series(["a", "b", "a"], index=[5, 6, 7])))
case("groupby.mixed-keys", lambda: pd.Series([1, 2, 3]).groupby(pd.Series(["a", 1, "a"], dtype=object)).sum())
case("groupby.uint8-sum-beyond", lambda: pd.Series([200, 100, 200]).astype("uint8").groupby(pd.Series([0, 1, 0])).sum())
case("groupby.uint8-sum-beyond-sorted", lambda: pd.Series([200, 200, 5]).astype("uint8").groupby(pd.Series([0, 0, 1])).sum())
case("groupby.datetime-sum", lambda: pd.Series(pd.to_datetime(["2020-01-01", "2020-01-02"])).groupby(pd.Series([0, 0])).sum())
case("groupby.level-other", lambda: gdf.groupby(level=1))
case("groupby.std-engine", lambda: gdf.groupby("k")["n"].std(engine="numba"))
case("groupby.median-datetime", lambda: pd.Series(pd.to_datetime(["2020-01-01", "2020-01-03"])).groupby(pd.Series([0, 0])).median())

# take, any/all and Index exports outside the subset
case("reach.index-asarray-str", lambda: np.asarray(pd.Index(["a", "b"])))
case("reach.index-asarray-dtype", lambda: np.asarray(pd.Index([1, 2]), dtype="float64"))
case("reach.any-datetime", lambda: sdt.any())
case("reach.frame-any-axis1", lambda: df.any(axis=1))
case("reach.series-all-bool-only", lambda: s.all(bool_only=True))
case("reach.take-kwargs", lambda: s.take([0], is_copy=False))

# Series arithmetic outside the subset
case("arith.with-frame", lambda: s + df)
case("arith.datetime", lambda: sdt - sdt)
case("arith.level", lambda: s.add(s, level=0))
case("arith.matmul", lambda: s @ s)
case("arith.object-numpy-zero-divisor", lambda: pd.Series([np.int8(2), np.uint8(3)]) // 0)
case("arith.object-neg", lambda: -pd.Series([1, None], dtype=object))
# (more than 16 repeated str labels out of order against an empty index: numpy's introsort orders their rows;
# not refused where only the join's labels count: a frame of those rows takes pandas' ValueError, a zero-column
# frame the sorted labels)
sl = pd.Series(np.arange(18.0), index=pd.Index(list("bdxdbcdbdddccxxdac"), dtype="str"))
se = pd.Series([], dtype=float, index=pd.Index([], dtype="str"))
case("arith.empty-repeated-unsorted", lambda: pd.Series([], dtype="float64") + pd.Series([1, 2, 3], index=[1, 0, 1]))
case("arith.empty-repeated-str", lambda: se.add(sl, fill_value=0))
case("arith.repeated-str-empty", lambda: sl.add(se, fill_value=0))
case("arith.empty-repeated-str-frames", lambda: pd.DataFrame({"a": se}).add(pd.DataFrame({"a": sl}), fill_value=0))
case("arith.empty-repeated-str-frame-series", lambda: pd.DataFrame({"a": se}).add(sl, axis=0))
case("arith.repeated-str-frame-empty-series", lambda: pd.DataFrame({"a": sl}).add(se, axis=0))
case("arith.empty-repeated-str-zero-columns", lambda: pd.DataFrame(index=se.index) + pd.DataFrame(index=sl.index))

# the frame arithmetic whose added all-missing columns take pandas' block-dependent dtype, and comparisons outside
# the subset
case("compare.repeated-columns", lambda: pd.DataFrame([[1, 2]], columns=["a", "a"]).eq(pd.DataFrame([[1]], columns=["a"])))
cat = pd.Series(["b", "a", None]).astype("category")
case("category.sort_values", lambda: cat.sort_values())
case("category.value_counts", lambda: cat.value_counts())
case("category.fillna", lambda: cat.fillna("a"))
case("category.groupby", lambda: pd.DataFrame({"k": cat, "v": [1, 2, 3]}).groupby("k")["v"].sum())
case("category.set_index", lambda: pd.DataFrame({"k": cat, "v": [1, 2, 3]}).set_index("k"))
case("category.info", lambda: pd.DataFrame({"k": cat}).info())
case("category.to_numpy", lambda: cat.to_numpy())
case("category.describe", lambda: cat.describe())
case("category.rank", lambda: cat.rank())
case("category.frame-rank", lambda: pd.DataFrame({"k": cat, "v": [1, 2, 3]}).rank())
case("category.groupby-rank", lambda: pd.DataFrame({"g": [1, 1, 2], "k": cat}).groupby("g").rank())
case("category.order-comparison-ordered", lambda: pd.Series(["b"]).astype(pd.CategoricalDtype(["a", "b"], ordered=True)) < "b")
case("category.cat-method", lambda: cat.cat.add_categories("z"))
case("category.float32", lambda: pd.Series([1.0], dtype="float32").astype("category"))
case("category.int8", lambda: pd.Series([1, 2]).astype("int8").astype("category"))
case("category.datetime", lambda: pd.to_datetime(pd.Series(["2020-01-01"])).astype("category"))
case("category.key", lambda: pd.Series([1, 2], index=["u", "v"])[pd.Categorical(["v", "u"])])
case("category.set-values", lambda: (lambda x: x.__setitem__(slice(None), pd.Categorical([7, 8])))(pd.Series([1, 2])))
case("category.index", lambda: pd.Series([1, 2], index=pd.Categorical(["u", "v"])))
case("category.compare-categorical", lambda: pd.Series(["u", "x"]) == pd.Categorical(["u", "v"]))
# (a new row into a category column, and a smaller numpy integer or NaT into an empty column: pandas keeps those
# dtypes by rules of its own, or makes datetime64[s])
case("category.enlarge", lambda: (lambda f: f.loc.__setitem__(1, ["a"]))(pd.DataFrame({"c": pd.Categorical(["a"])})))
case("cast.enlarge-empty-numpy-uint64", lambda: (lambda s: s.loc.__setitem__(1, np.uint64(2)))(pd.Series([], dtype="float64")))
case("cast.enlarge-empty-nat", lambda: (lambda s: s.loc.__setitem__(1, pd.NaT))(pd.Series([], dtype="float64")))
# (a list-like value at a new row label and one column key: pandas stores it in one cell, as one object, of an
# object column; refused before the frame changes, which keeps no new row)
_cell_list = pd.DataFrame(columns=["tags"])
case("enlarge.cell-list-empty", lambda: _cell_list.loc.__setitem__((0, "tags"), ["blue"]))
case("enlarge.cell-list-unchanged", lambda: (_cell_list.shape, _cell_list.index.tolist(), _cell_list["tags"].tolist()))
case("enlarge.cell-tuple-object", lambda: pd.DataFrame({"o": [1, "a"]}).loc.__setitem__(("z", "o"), ("blue", "red")))
case("get_dummies.sparse", lambda: pd.get_dummies(pd.Series(["a"]), sparse=True))
case("get_dummies.series-list-prefix", lambda: pd.get_dummies(pd.Series(["a"]), prefix=["p"]))
case("get_dummies.series-dict-prefix", lambda: pd.get_dummies(pd.Series(["a"]), prefix={"a": "p"}))
case("get_dummies.series-list-prefix-sep", lambda: pd.get_dummies(pd.Series(["a"]), prefix="p", prefix_sep=["-"]))
case("get_dummies.dtype", lambda: pd.get_dummies(pd.Series(["a"]), dtype="int8"))
case("get_dummies.series-int8-labels", lambda: pd.get_dummies(pd.Series([1, 2]).astype("int8")))
case("compare.series-repeated-labels", lambda: df.eq(pd.Series([1, 2], index=["a", "a"])))
case("compare.level", lambda: df.eq(1, level=0))
case("compare.series-level", lambda: s.eq(1, level=0))
case("compare.3d", lambda: df == np.ones((2, 1, 1)))
case("frame-arith.other-columns", lambda: df + pd.DataFrame({"b": [1, 2]}))
case("frame-arith.series-other-labels", lambda: df + pd.Series({"a": 1, "z": 2}))
case("frame-arith.repeated-columns", lambda: pd.DataFrame([[1, 2]], columns=["a", "a"]) + pd.DataFrame([[1, 2]], columns=["a", "a"]))
case("frame-arith.level", lambda: df.add(1, level=0))
case("frame-arith.3d", lambda: df + np.ones((2, 1, 1)))
case("frame-arith.matmul", lambda: df @ df)
case("frame-arith.object-block-rpow-one", lambda: pd.DataFrame({"a": [None, 2], "b": [1, 3]}, dtype=object).rpow(1))
case("frame-arith.object-block-pow-zero", lambda: pd.DataFrame({"a": [None, 2], "b": [np.nan, 3]}, dtype=object) ** 0)
case("frame-arith.object-block-add", lambda: pd.DataFrame({"a": [None, 2], "b": [None, 3]}, dtype=object) + 1)
case("frame-arith.object-block-frame", lambda: pd.DataFrame({"a": [1], "b": [None]}, dtype=object) + pd.DataFrame({"a": [1], "b": [1]}))
case("frame-arith.object-block-row", lambda: pd.DataFrame({"a": [1], "b": [None]}, dtype=object) + pd.Series([1, 1], index=["a", "b"]))
case("frame-arith.object-block-column", lambda: pd.DataFrame({"a": [1], "b": [None]}, dtype=object).add(pd.Series([1]), axis=0))
case("frame-arith.object-block-object-row", lambda: pd.DataFrame({"a": [1], "b": [2]}) + pd.Series([1, None], index=["a", "b"], dtype=object))

# parameters outside the subset
case("param.Series.sum-min_count", lambda: s.sum(min_count=1))
case("param.Series.sum-axis", lambda: s.sum(axis=1))
case("param.DataFrame.sum-axis1-str", lambda: dfs.sum(axis=1))
case("param.DataFrame.sum-axis1-unsigned", lambda: pd.DataFrame({"a": np.array([255], dtype="uint8"), "b": np.array([2], dtype="uint8")}).sum(axis=1))
case("param.DataFrame.mean-axis1-str", lambda: dfs.mean(axis=1))
# (axis=None, over both axes: datetime and category columns, and the mean of object values that are neither
# numbers nor str)
case("param.DataFrame.sum-axis-none-datetime", lambda: pd.DataFrame({"a": [1, 2], "d": sdt}).sum(axis=None))
case("param.DataFrame.min-axis-none-category", lambda: pd.DataFrame({"c": pd.Categorical(["a", "b"])}).min(axis=None))
case("param.DataFrame.mean-axis-none-object", lambda: pd.DataFrame({"a": [1, 2], "o": pd.Series([__import__("decimal").Decimal(1), __import__("decimal").Decimal(2)], dtype=object)}).mean(axis=None))
# (a row across a categorical holding missing values whose common dtype is an integer or bool: pandas casts them to it)
case("param.DataFrame.T-category-missing-int", lambda: pd.DataFrame({"c": pd.Categorical([1, None]), "n": [1, 2]}).T)
case("param.sample-frac", lambda: s.sample(frac=0.5))
case("param.sample-unseeded-random_state", lambda: s.sample(1, random_state=np.random.RandomState(0)))
case("param.to_string", lambda: df.to_string(index=False))
case("param.loc-tuple-label", lambda: s.loc[("a", "b")])
case("param.loc-step-slice", lambda: pd.Series([1, 2, 3], index=["a", "b", "c"]).loc["a":"c":2])


def rc(text, **kw):
    return pd.read_csv(io.StringIO(text), **kw)


case("csv.sep-regex", lambda: rc("a  b\n1  2\n", sep=r"\s+"))
case("csv.sep-none", lambda: rc("a,b\n1,2\n", sep=None))
# (an implicit index of more than one column is pandas' MultiIndex; with usecols by position, a label as index_col or
# a position past the labels, pandas' results depend on its internals)
case("csv.implicit-multiindex", lambda: rc("a\n1,2,3\n"))
case("csv.implicit-index-label", lambda: rc("a\n1,2\n", index_col="a"))
case("csv.implicit-index-usecols", lambda: rc("a,b\n1,2,3\n", usecols=[1]))
case("csv.implicit-index-usecols-empty", lambda: rc("a,b\n1,2,3\n", usecols=[]))
case("csv.implicit-index-label-dtype", lambda: rc("a\n1,false\n", index_col=1, dtype={"a": "object"}))
case("csv.usecols-negative", lambda: rc("a\n1\n", usecols=[-1]))
case("csv.usecols-past-labels", lambda: rc("a\n1,2\n", usecols=[1]))
case("csv.usecols-past-labels-no-rows", lambda: rc("a\n", usecols=[1]))
# (a callable usecols is read, except where pandas calls it with labels of its own: without a header or names, and
# with an implicit index)
case("csv.usecols-callable-no-header", lambda: rc("1,2\n", header=None, usecols=lambda c: c == 1))
case("csv.usecols-callable-implicit-index", lambda: rc("a\n1,2\n", usecols=lambda c: True))
case("csv.uint64", lambda: rc("a\n9223372036854775808\n"))
case("csv.below-int64", lambda: rc("a\n-9223372036854775809\n"))
# (a missing value before an integer outside int64 and then only negative floats' texts: pandas keeps the column's
# texts, the missing value's too, whose text is gone here)
case("csv.missing-then-uint64-negative-float", lambda: rc("a\nNA\n9223372036854775808\n-1.5\n"))
# (after an integer and a missing value too: pandas' str or object, so refused, not a float column)
for text in ("1\nNA\n18446744073709551615", "1\nNA\n-9223372036854775809", "NA\n1\n18446744073709551615"):
    case("csv.wide-after-na %r" % text, lambda: pd.read_csv(io.StringIO("a\n%s\n" % text)))
# (an integer beyond uint64 before a float's text: pandas' str of every text, a missing value's included)
case("csv.beyond-uint64-before-float", lambda: rc("a\nNA\n18446744073709551616\n1.5\n"))
case("csv.int64-beyond-2-53", lambda: rc("a\n9007199254740993\n"))
case("csv.skip_blank_lines", lambda: rc("a\n1\n", skip_blank_lines=False))
case("csv.engine", lambda: rc("a\n1\n", engine="python"))
case("csv.encoding", lambda: rc("a\n1\n", encoding="latin-1"))
case("csv.parse_dates", lambda: rc("a\n1\n", parse_dates=True))
case("csv.header-list", lambda: rc("a\nb\n1\n", header=[0, 1]))
case("csv.index_col-list", lambda: rc("a,b\n1,2\n", index_col=[0, 1]))
case("csv.na_values-dict", lambda: rc("a\nzz\n", na_values={"a": ["zz"]}))
case("csv.dtype-category", lambda: rc("a\nx\n", dtype="category"))
case("csv.binary-file", lambda: pd.read_csv(io.BytesIO(b"a\n1\n")))
# (a separator or quote character of more than one UTF-8 byte: pandas' python engine, not its tokenizer)
case("csv.sep-non-ascii", lambda: rc("a\u00e9b\n1\u00e92\n", sep="\u00e9"))
case("csv.quotechar-non-ascii", lambda: rc("a\n\u00abx\u00ab\n", quotechar="\u00ab"))

# read_excel's refusals (PR B), on workbooks this program writes (tests/_xlsx.py)
from _xlsx import workbook as _wb, zip_bytes as _zb
_x = lambda **kw: pd.read_excel(io.BytesIO(_wb([("S", [["a", "b"], [1, "x"], [2, "y"]])])), **kw)
_long = io.BytesIO(_wb([("S", [["k"]] + [[i] for i in range(8)])]))
case("xl.skiprows-list-nrows", lambda: pd.read_excel(_long, skiprows=[1, 3], nrows=2))
case("xl.int-past-int64", lambda: pd.read_excel(io.BytesIO(_wb([("S", [["a"], [2 ** 63], [1]])]))))
case("xl.skiprows-callable", lambda: _x(skiprows=lambda i: i == 1))
case("xl.header-list", lambda: _x(header=[0, 1]))
case("xl.usecols-callable", lambda: _x(usecols=lambda c: c == "a"))
case("xl.index_col-list", lambda: _x(index_col=[0, 1]))
case("xl.engine", lambda: _x(engine="calamine"))
case("xl.dtype", lambda: _x(dtype={"a": "float64"}))
case("xl.na_filter", lambda: _x(na_filter=False))
case("xl.usecols-negative", lambda: _x(usecols=[-1]))
case("xl.usecols-none", lambda: _x(usecols=[]))
case("xl.usecols-none-letters", lambda: _x(usecols="A:"))
case("xl.nrows-negative-float", lambda: _x(nrows=-1.0))
case("xl.xls", lambda: pd.read_excel(io.BytesIO(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 100)))
_ok = _wb([("S", [["a"], [1]])])
_multi = bytearray(_ok)
_e = _multi.rfind(b"PK\x05\x06")
_multi[_e + 4] = 1
case("xl.multi-disk", lambda: pd.read_excel(io.BytesIO(bytes(_multi))))

# a URL is refused before any open or fetch: open() is watched
opened = []
real_open = builtins.open


def spy(*args, **kwargs):
    opened.append(args[0] if args else kwargs.get("file"))
    return real_open(*args, **kwargs)


builtins.open = spy
try:
    case("csv.url-https", lambda: pd.read_csv("https://example.com/data.csv"))
    case("csv.url-http-upper", lambda: pd.read_csv("HTTP://example.com/data.csv"))
    case("csv.url-s3", lambda: pd.read_csv("s3://bucket/data.csv"))
    case("xl.url-https", lambda: pd.read_excel("https://example.com/data.xlsx"))
finally:
    builtins.open = real_open
case("csv.url-nothing-opened", lambda: opened)
# (float32 or a smaller integer for an index column: pandas makes that index its own way (an int64 RangeIndex for
# consecutive integers, numeric missing markers after the cast); refused rather than mis-built)
case("csv.dtype-narrow-index-col", lambda: rc("a,b\n1,2\n3,4\n", dtype="int8", index_col=0))
case("csv.dtype-narrow-dict-index", lambda: rc("a,b\n1,2\n", dtype={"a": "float32"}, index_col=0))
case("csv.dtype-narrow-position-usecols-index", lambda: rc("a,b,c\n1,2,5\n", usecols=["b", "c"], index_col=0, dtype={0: "float32"}))

# to_numeric's refusals: pandas gives a dtype outside the subset (uint64, complex128, an object array, a nullable
# dtype) or a value of another kind, so these raise rather than give another dtype
from fractions import Fraction as _Fr
case("num.int-beyond-int64-str", lambda: pd.to_numeric(["9223372036854775808", "1"]))
case("num.int-beyond-int64", lambda: pd.to_numeric([2 ** 64, 1]))
case("num.int-beyond-int64-coerce", lambda: pd.to_numeric(pd.Series(["-9223372036854775809", "x"]), errors="coerce"))
case("num.complex", lambda: pd.to_numeric([1j, 2]))
case("num.fraction", lambda: pd.to_numeric([_Fr(1, 2), 1]))
case("num.nested", lambda: pd.to_numeric([[1, 2], [3, 4]]))
case("num.dtype-backend", lambda: pd.to_numeric(["1"], dtype_backend="numpy_nullable"))
case("num.timestamp", lambda: pd.to_numeric(pd.Timestamp("2020-01-01")))
case("num.object", lambda: pd.to_numeric(object()))
case("num.array-0d-downcast", lambda: pd.to_numeric(np.array(5), downcast="integer"))
case("num.series-uint64", lambda: pd.to_numeric(pd.to_datetime(pd.Series(["2020-01-01"])), downcast="unsigned"))
case("num.int64-beyond-2-53", lambda: pd.to_numeric(["9007199254740993"]))
case("num.int64-beyond-2-53-integer", lambda: pd.to_numeric(pd.Series(["-9007199254740993", "1"]), downcast="integer"))
case("num.frame-apply-axis1", lambda: pd.DataFrame({"a": ["1"], "b": ["x"]}).apply(pd.to_numeric, axis=1, errors="coerce"))


# a func that changes the frame it is applied over (its columns, values, index, or the index's name): refused
# after the call that changed it, since pandas reads some of the frame before the first call and some as it is then
def changing(change, result, axis=0):
    df = pd.DataFrame([[1, 2], [3, 4]], columns=["a", "b"])
    seen = []

    def f(s):
        seen.append(str(s.name))
        if len(seen) == 1:
            change(df)
        return result(s)
    return df.apply(f, axis=axis)


def add_column(df):
    df["extra"] = [5, 6]


def delete_column(df):
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        df.drop(columns="b", inplace=True)


def rename_columns(df):
    df.columns = ["x", "y"]


def replace_column(df):
    df["b"] = [10, 20]


def set_cell(df):
    df.iloc[1, 0] = 100


def rename_index(df):
    df.index = [7, 8]


def delete_row(df):
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        df.drop(index=1, inplace=True)


for _name, _change in [("add-column", add_column), ("delete-column", delete_column), ("rename-columns", rename_columns),
                       ("replace-column", replace_column), ("set-cell", set_cell), ("rename-index", rename_index),
                       ("delete-row", delete_row)]:
    case("apply.changing-frame-%s-other" % _name, lambda: changing(_change, lambda s: pd.Series(s.tolist(), index=[9, 8])))
    case("apply.changing-frame-%s-same" % _name, lambda: changing(_change, lambda s: s * 1))
    case("apply.changing-frame-%s-sum" % _name, lambda: changing(_change, lambda s: s.sum()))
    case("apply.changing-frame-%s-axis1" % _name, lambda: changing(_change, lambda s: s.sum(), axis=1))


def _index_name_new():
    df = pd.DataFrame([[1, 2], [3, 4]], index=pd.Index(["i", "j"], name="old"))

    def f(row):
        df.index.name = "new"
        return row.sum()
    return df.apply(f, axis=1)


def _index_replaced_restored():
    df = pd.DataFrame({"a": ["first", "second"]}, index=["i", "j"])
    calls = []

    def f(row):
        calls.append(row.name)
        df.index = ["x", "y"] if len(calls) == 1 else ["i", "j"]
        return row.name
    return df.apply(f, axis=1)


case("apply.changing-frame-index-name-axis1", _index_name_new)
case("apply.changing-frame-index-replaced-restored-axis1", _index_replaced_restored)


def _columns_name_signed_zero():
    df = pd.DataFrame([[1, 2], [3, 4]], columns=pd.Index(["a", "b"], name=0.0))
    calls = []

    def f(row):
        r = math.copysign(1.0, row.index.name)
        calls.append(r)
        if len(calls) == 1:
            df.columns.name = -0.0
        return r
    return df.apply(f, axis=1)


case("apply.changing-frame-columns-name-signed-zero-axis1", _columns_name_signed_zero)


def _columns_name_signed_nan():
    df = pd.DataFrame([[1, 2], [3, 4]], columns=pd.Index(["a", "b"], name=math.copysign(math.nan, 1.0)))
    calls = []

    def f(row):
        r = math.copysign(1.0, row.index.name)
        calls.append(r)
        if len(calls) == 1:
            df.columns.name = math.copysign(math.nan, -1.0)
        return r
    return df.apply(f, axis=1)


case("apply.changing-frame-columns-name-signed-nan-axis1", _columns_name_signed_nan)


def _partial_write():
    df = pd.DataFrame([[1, 2], [3, 4]])

    def f(row):
        try:
            df.iloc[:, 0] = [99, float(2 ** 63)]
        except (TypeError, OverflowError):
            pass
        return df.iloc[0, 0]
    return df.apply(f, axis=1)


case("apply.changing-frame-partial-write-axis1", _partial_write)

# qcut's refusals: inputs whose bins pandas computes from types the subset doesn't hold here, and the interval
# constructors beyond qcut's
case("qcut.category", lambda: pd.qcut(pd.Series([1, 2, 3]).astype("category"), 2))
case("qcut.datetime", lambda: pd.qcut(pd.to_datetime(pd.Series(["2020-01-01", "2020-02-01"])), 2))
case("qcut.object", lambda: pd.qcut(pd.Series([1, None, True], dtype=object), 2))
case("qcut.object-float32", lambda: pd.qcut(np.array([False, np.float32(1), np.float32(2)], dtype=object), 2))
case("qcut.object-uint8", lambda: pd.qcut(np.array([False, np.uint8(254), 256], dtype=object), 2))
case("qcut.object-mixed-bools", lambda: pd.qcut(np.array([np.bool_(False), True], dtype=object), 2))
case("qcut.float32", lambda: pd.qcut(np.array([1, 2, 3], dtype="float32"), 2))
case("qcut.int32-column", lambda: pd.qcut(pd.Series([1, 2, 3]).astype("int32"), 2))
case("qcut.list-none", lambda: pd.qcut([1.0, None, 3.0], 2))
case("interval.timestamp-ends", lambda: pd.Interval(pd.Timestamp("2020-01-01"), pd.Timestamp("2020-01-02")))
case("interval.dtype-new", lambda: pd.IntervalDtype("float64", "right"))
case("interval.index-new", lambda: pd.IntervalIndex([pd.Interval(0, 1)]))
case("categorical.getitem-list", lambda: pd.Categorical(["a", "b"])[[0, 1]])
# a DatetimeIndex's target of strings with one in a format Sagebrush doesn't read yet (#15967): pandas reads them all
# as times (1, 1 below); a string with a word no time holds ("junk1", _pd_series._NEVER) is none
# (test_dict_series_labels' "item1"), so only these refuse rather than match nothing
_on_time = pd.Series([1], index=[pd.Timestamp("2024-01-01")])
case("align.str-target-month-name", lambda: pd.Series(_on_time, index=["2024-01-01", "Jan 1 2024"]))
case("align.str-target-year-month", lambda: pd.Series(_on_time, index=["2024-01-01", "2024-01"]))
# (and with a word of pandas' parser, the Codex HOLD at 070a4889: a quarter, am/pm, an hour word, a word alone)
case("align.str-target-quarter", lambda: pd.Series(_on_time, index=["2024-01-01", "2024Q1"]))
case("align.str-target-am-pm", lambda: pd.Series(_on_time, index=["2024-01-01", "2024-01-01 12 a.m."]))
case("align.str-target-hour-word", lambda: pd.Series(_on_time, index=["2024-01-01", "2024-01-01 1hour"]))
case("align.str-target-word-alone", lambda: pd.Series(_on_time, index=["2024-01-01", "today"]))
case("align.str-target-now", lambda: pd.Series(_on_time, index=["2024-01-01", "now"]))
case("align.str-target-month-alone", lambda: pd.Series(_on_time, index=["2024-01-01", "Jan"]))
case("align.str-target-month-year", lambda: pd.Series(_on_time, index=["January 2024"]))
case("align.str-target-weekday", lambda: pd.Series(_on_time, index=["2024-01-01", "Monday"]))
# (a date-like string, digits on both sides of a date or time separator, that the parser fails on refuses whatever
# its words, #15967 Codex round 3: pandas reads day-first dates with a time, which Sagebrush doesn't yet)
_day_first = pd.Series([7, 8], index=pd.DatetimeIndex(["2024-01-13 12:00", "2024-01-14 00:00"]))
case("align.str-target-day-first-time", lambda: pd.Series(_day_first, index=["13/01/2024 12:00", "14/01/2024"]))
case("align.str-target-day-first-dict",
     lambda: pd.Series(dict(zip(_day_first.index, [7, 8])), index=["13/01/2024 12:00", "2024-01-14"]))
case("align.str-target-day-first-frame",
     lambda: pd.DataFrame({"x": _day_first}, index=["14/01/2024", "13/01/2024 12:00"], dtype=float))
case("align.str-target-date-like-word", lambda: pd.Series(_on_time, index=["2024-01-01", "2024-01-01 junk"]))
case("align.str-target-date-like-word-dict",
     lambda: pd.Series({pd.Timestamp("2024-01-01"): 1}, index=["2024-01-01 12:00 EST", "2024-01-01"]))


def _hold_strings():
    # (the HOLD's 53 strings, each beside a date string: those Sagebrush doesn't refuse, with what it gives; pandas
    # reads each as a time, so none may be listed)
    q = ["2024Q1", "2024q1", "2024-Q1", "2024-q1", "1Q2024", "1q2024", "1Q24", "1q24", "24Q1", "24q1", "1Q-2024",
         "1q-24", "2024Q2", "2024Q3", "2024Q4"]
    alone = ["12a", "12p", "12a.m.", "3 p.m.", "12:00P", "1:15 p", "1:30:00 a.m.", "1hour", "1minute", "1second"]
    day = ["2024-01-01 " + x for x in ["1 a", "1 P", "1a.m.", "1p.m.", "1:30 a.m.", "1:30 p.m.", "12 a.m.", "12 p.m.",
                                       "1a", "1p", "1A", "1P", "12a", "12p", "1 p.m.", "1 a.m.",
                                       "1 hour 2 minutes 3 seconds", "1 hour", "1 HOURS", "1hour", "1hours", "1Hour",
                                       "1hOuRs", "1minute", "1minutes", "1second", "1seconds", "1 hours"]]
    given = []
    for st in q + alone + day:
        for ctor in [lambda t: pd.Series(_on_time, index=t), lambda t: pd.Series({pd.Timestamp("2024-01-01"): 1}, index=t),
                     lambda t: pd.DataFrame({"x": _on_time}, index=t, dtype=float)["x"]]:
            try:
                given.append((st, ctor(["2024-01-01", st]).tolist()))
            except NotImplementedError:
                pass
    return (len(q + alone + day), given)


case("align.str-target-parser-words-refused", _hold_strings)


# (a Series set through .loc across the columns of a frame derived from another: pandas' answer depends on its
# internal block layout (one block takes the Series as one row per position, several align it in each column),
# which Sagebrush proves only for a frame as the constructor built it, then columns set by df[label] = value;
# elsewhere it refuses, nothing written. Round 5 of the setting fix: the derived frames of rounds 3 and 4)
def _layout_set(make):
    def run():
        g = make()
        g.loc[:] = pd.Series([8, 9])
        return g
    return run


def _added():
    f = pd.DataFrame({"x": [1, 2]})
    f["y"] = [3, 4]
    return f


def _added3():
    f = pd.DataFrame({"x": [1, 2], "y": [3, 4]})
    f["z"] = [5, 6]
    return f


def _replaced_middle():
    f = pd.DataFrame({"x": [1, 2], "y": [3, 4], "z": [5, 6]})
    f["y"] = [7, 8]
    return f[["x", "z"]]


def _block_bounds():
    a = pd.DataFrame({"x": [1, 2], "y": [3, 4]})
    a["z"] = [5, 6]
    b = pd.DataFrame({"x": [1, 2], "y": [3, 4], "z": [5, 6]})
    b["x"] = [7, 8]
    return (a + b)[["x", "y"]]


def _reordered():
    f = pd.DataFrame({"y": [3, 4]})
    f["x"] = [1, 2]
    return f + pd.DataFrame({"x": [1, 2], "y": [3, 4]})


def _cast_mixed():
    f = pd.DataFrame({"x": [1, 2]})
    f["y"] = [3., 4.]
    return pd.DataFrame(f, dtype="float64")


def _aggregated():
    f = pd.DataFrame({"k": [0, 0, 1], "x": [1, 2, 3], "y": [4, 5, 6]}).groupby("k").agg({"x": "sum", "y": "sum"})
    return f.assign(z=[5, 6])[["x", "y"]]


for _name, _make in [("deep-copy", lambda: _added().copy()), ("head", lambda: _added().head(2)),
                     ("frame-copy", lambda: pd.DataFrame(_added(), copy=True)),
                     ("frame-dtype-float", lambda: pd.DataFrame(_added(), dtype="float64")),
                     ("frame-dtype-int", lambda: pd.DataFrame(_added(), dtype="int64")),
                     ("ctor-plus-0", lambda: pd.DataFrame({"x": [1, 2], "y": [3, 4]}) + 0),
                     ("select", lambda: _added3()[["x", "y"]]), ("select-loc", lambda: _added3().loc[:, ["x", "y"]]),
                     ("select-iloc", lambda: _added3().iloc[:, [0, 1]]), ("drop", lambda: _added3().drop(columns="z")),
                     ("replaced-middle", _replaced_middle), ("cast-mixed", _cast_mixed), ("reordered-sum", _reordered),
                     ("block-bounds-sum", _block_bounds), ("aggregated-assign", _aggregated)]:
    case("setting.layout-%s" % _name, _layout_set(_make))


# (a Series with missing values set by one column label into some rows of the int64 column of a one-column frame
# derived from another: pandas copies the column out to upcast it, and loses the write while the frame it shares
# its data with is alive (the column unchanged), or upcasts once it isn't; Sagebrush can't tell which)
def _shared_one_column():
    f = pd.DataFrame({"a": [1, 2, 3, 4], "b": [1.5, 2.5, 3.5, 4.5]}, index=list("wxyz"))
    f["e"] = [7, 8, 9, 10]
    g = f[["a"]]
    g.loc[[True, False, True, True], "a"] = pd.Series([5.0, 6.0], index=["x", "y"])
    return g


case("setting.shared-one-column-missing", _shared_one_column)


# (round 6, Codex's derived-frame search: a write whose answer in pandas depends on whether it holds the frame in
# one block (or on another object holding its data), into a frame derived from another, where Sagebrush can't prove
# the layout: refused, nothing written. Each refusal's .state row records the frame after it: values and dtypes kept)
def _state(g):
    return ", ".join("%r: %r %s" % (c, g[c].tolist(), g[c].dtype) for c in g.columns)


def _derived(make, write):
    def run():
        g = make()
        write(g)
        return _state(g)

    def after():
        g = make()
        try:
            write(g)
        except NotImplementedError:
            return "refused | " + _state(g)
        return "written | " + _state(g)
    return run, after


def _sq():
    return pd.DataFrame({"x": [1, 2], "y": [3, 4]})


def _concat():
    return pd.concat([pd.DataFrame({"x": [1, 2]}), pd.DataFrame({"y": [3, 4]})], axis=1)


def _rows(value):
    return lambda g: g.loc.__setitem__([0, 1], value())


_live = pd.DataFrame({"x": [1, 2, 3], "y": [4, 5, 6]})


def _select_set():
    g = _live[["x"]]
    g["x"] = _live["y"]
    return g


_DERIVED = [("copy", lambda: _sq().copy()), ("plus-0", lambda: _sq() + 0),
            ("groupby-sum", lambda: pd.DataFrame({"k": [0, 1], "x": [1, 2], "y": [3, 4]}).groupby("k").sum()),
            ("rename", lambda: pd.DataFrame({"a": [1, 2], "b": [3, 4]}).rename(columns={"a": "x", "b": "y"})),
            ("transpose", lambda: pd.DataFrame([[1, 2], [3, 4]], index=["x", "y"]).T)]
_CASES = []
for _name, _make in _DERIVED:
    _CASES.append(("%s.rows-floats" % _name, _make, _rows(lambda: pd.Series([8., 9.]))))
    _CASES.append(("%s.rows-floats-shifted" % _name, _make, _rows(lambda: pd.Series([8., 9.], index=[1, 2]))))
_CASES += [("concat-groupby-sum.iloc-one-value", lambda: _concat().groupby(level=0).sum(),
            lambda g: g.iloc.__setitem__((slice(None), 0), pd.Series([8]))),
           ("assign-live.one-column-missing", lambda: _live[["x"]].assign(x=_live["y"]),
            lambda g: g.loc.__setitem__(([0, 1], "x"), pd.Series([8., 9.], index=[1, 2]))),
           ("series-frame.one-column-missing", lambda: pd.DataFrame(_live["x"]),
            lambda g: g.loc.__setitem__(([0, 1], "x"), pd.Series([8., 9.], index=[1, 2]))),
           ("select-setitem.one-column-missing", _select_set,
            lambda g: g.loc.__setitem__(([0, 1], "x"), pd.Series([8., 9.], index=[1, 2])))]
for _name, _make, _write in _CASES:
    _run, _after = _derived(_make, _write)
    case("setting.derived-%s" % _name, _run)
    case("setting.derived-%s.state" % _name, _after)
case("setting.derived-live-source.state", lambda: _state(_live))


# (round 7: cells written into some of the columns of a one-block frame. pandas writes them in place, or, while
# another object still holds the block (a column taken as a Series, a view), copies those columns out into a block
# of their own; Sagebrush can't tell which, so a later write whose answer depends on the layout refuses)
_KEPT = []


def _cell_then(keep, write_cell):
    def make():
        g = _sq()
        _KEPT.append(keep(g))
        write_cell(g)
        return g
    return make


_CELL = [("column-kept", lambda g: g["x"], lambda g: g.loc.__setitem__((0, "x"), 7), lambda: pd.Series([8., 9.])),
         ("view-kept", lambda g: g.loc[:, :], lambda g: g.loc.__setitem__((0, "x"), 7), lambda: pd.Series([8., 9.])),
         ("nothing-kept", lambda g: None, lambda g: g.loc.__setitem__((0, "x"), 7), lambda: pd.Series([8., 9.])),
         ("iloc-other-column-kept", lambda g: g["y"], lambda g: g.iloc.__setitem__((0, 0), 7), lambda: pd.Series([8, 9]))]
for _name, _keep, _cell, _value in _CELL:
    _run, _after = _derived(_cell_then(_keep, _cell), _rows(_value))
    case("setting.cell-written-%s" % _name, _run)
    case("setting.cell-written-%s.state" % _name, _after)


# (round 8: a Series written column by column into an int64 block, upcasting it (a missing value or a fraction in the
# Series sets it column by column): pandas splits the block, which blocks it then holds Sagebrush doesn't model, so a
# later write whose answer depends on the layout refuses. The first write is pandas' (test_setting_hold_align's r8
# rows); each .state row records the frame after the refused one)
def _upcast(first):
    def make():
        g = pd.DataFrame({"x": [1, 2, 3], "y": [4, 5, 6]})
        g.loc[first[0]] = first[1]()
        return g
    return make


_UP = [("nan-all", ([0, 1, 2], lambda: pd.Series([8., np.nan, 9.]))),
       ("nan-mask", ([True, True, True], lambda: pd.Series([8., np.nan, 9.]))),
       ("nan-two", ([0, 1], lambda: pd.Series([8., np.nan]))),
       ("fraction-dropped", ([0, 1], lambda: pd.Series([8., 9.5], index=[0, 2])))]
_NEXT = [("loc-rows", lambda g: g.loc.__setitem__([0, 1], pd.Series([5., 6.]))),
         ("iloc-one-value", lambda g: g.iloc.__setitem__((slice(None), 0), pd.Series([5])))]
for _fname, _first in _UP:
    for _nname, _write in _NEXT:
        _run, _after = _derived(_upcast(_first), _write)
        case("setting.upcast-%s.%s" % (_fname, _nname), _run)
        case("setting.upcast-%s.%s.state" % (_fname, _nname), _after)
# A Series on a DatetimeIndex aligned on string labels in a date format Sagebrush doesn't parse ('2024-01',
# '2024/01/01'): pandas parses them and finds the dates; Sagebrush refuses, never looks them up as strings (which
# would set NaN silently, #18463 Codex round 2), and .loc[:] = keeps the target's values (the .state rows)
_ALIGN_DT = lambda: pd.Series([10, 20], index=pd.DatetimeIndex(["2024-01-01", "2024-02-01"]))
for _aname, _alabels in [("month", ["2024-01", "2024-02"]), ("slash", ["2024/01/01", "2024/02/01"])]:
    def _aloc(_alabels=_alabels, _keep=None):
        d = pd.Series([1., 2.], index=_alabels)
        try:
            d.loc[:] = _ALIGN_DT()
        finally:
            if _keep is not None:
                _keep.append(d.tolist())
        return d.tolist()

    def _astate(_aloc=_aloc):
        kept = []
        try:
            _aloc(_keep=kept)
        except NotImplementedError:
            pass
        return kept

    def _adf(_alabels=_alabels):
        df = pd.DataFrame({"a": [1., 2.]}, index=_alabels)
        df["b"] = _ALIGN_DT()
        return df["b"].tolist()
    case("align.dates-format-%s.loc" % _aname, _aloc)
    case("align.dates-format-%s.loc.state" % _aname, _astate)
    case("align.dates-format-%s.ctor" % _aname, lambda _alabels=_alabels: pd.Series(_ALIGN_DT(), index=_alabels).tolist())
    case("align.dates-format-%s.column" % _aname, _adf)
case("c3.frame-str-na-value", lambda: pd.DataFrame({"s": ["a", None], "n": [1, 2]}).to_numpy(na_value=None))
case("c3.frame-str-missing-na-value", lambda: pd.DataFrame({"s": ["a", None]}).to_numpy(na_value="?"))

# Audits B2011/B1921: lookup is a callable method, and invocation keeps the clean subset refusal.
case("merge.column-refusal", lambda: pd.DataFrame({"merge": [7]}).merge(pd.DataFrame({"merge": [7]}), on="merge", indicator=True))
case("to_csv.empty-column-refusal", lambda: pd.DataFrame({"to_csv": []}).to_csv(index=False))
case("to_csv.duplicate-column-refusal", lambda: pd.DataFrame([[1, 2]], columns=["to_csv", "to_csv"]).to_csv(index=False))
case("to_csv.assigned-column-refusal", lambda: pd.DataFrame({"x": [1]}).assign(to_csv=7).to_csv(index=False))


def method_refusal_class(name):
    try:
        getattr(pd.DataFrame({name: [1]}), name)()
    except Exception as e:
        return [isinstance(e, NotImplementedError), isinstance(e, AttributeError), type(e) is NotImplementedError]


# Call-time refusals are not missing attributes: an AttributeError fallback must not swallow them.
case("merge.refusal-class", lambda: method_refusal_class("merge"))
case("to_csv.refusal-class", lambda: method_refusal_class("to_csv"))
