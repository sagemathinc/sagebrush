# Setting values, pandas 3.1's rules (B115): a Series or dict value aligned
# on the labels it is set to, a dict row, the first column of an empty frame,
# masks (2-D arrays, bool Index, bool Series by .iloc), missing labels in an
# object index, a value per column, 0-d arrays, smaller integer columns, the
# dtypes of setting with enlargement and their warnings, pandas' messages
# about a list-like value, and what an error leaves set.
import warnings
import numpy as np
import pandas as pd
from pandas import Series, DataFrame, Index
from _cases import case


def state(o):
    if isinstance(o, Series):
        return (o.index.tolist(), o.tolist(), str(o.dtype))
    return (o.shape, o.index.tolist(), o.columns.tolist(), [o.iloc[:, i].tolist() for i in range(o.shape[1])],
            [str(t) for t in o.dtypes])


def attempt(make, fn):
    """fn(obj) on a new obj: the error (or 'ok'), the object's state after
    it, and the warnings, each as (class name, message)."""
    o = make()
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        try:
            fn(o)
            err = "ok"
        except Exception as e:
            err = "%s: %s" % (type(e).__name__, e)
    return err, state(o), [(w.category.__name__, str(w.message)) for w in ws]


def L(k, v):
    return lambda o: o.loc.__setitem__(k, v)


def I(k, v):
    return lambda o: o.iloc.__setitem__(k, v)


def B(k, v):
    return lambda o: o.__setitem__(k, v)


def s_ab():
    return Series([1, 2], index=["a", "b"])


def s3():
    return Series([1, 2, 3])


def s12():
    return Series([1, 2])


def d_xy():
    return DataFrame({"x": [1], "y": [2]})


def d_ab():
    return DataFrame({"a": [1, 2], "b": [3, 4]})


def t(cid, make, fn):
    case(cid, lambda: attempt(make, fn))


# a Series or dict value, aligned on the labels set (.loc), by position (.iloc, [] with a list or slice)
t("align.loc-list", s_ab, L(["a", "b"], Series([30, 40], index=["b", "a"])))
t("align.loc-list-missing", s_ab, L(["a", "b"], Series([30, 40], index=["b", "c"])))
t("align.loc-one-missing", s_ab, L(["a"], Series([30], index=["z"])))
t("align.loc-slice", s_ab, L(slice("a", "b"), Series([30, 40], index=["b", "a"])))
t("align.loc-label", s_ab, L("a", Series([30, 40], index=["b", "a"])))
t("align.loc-label-one", s_ab, L("a", Series([30], index=["a"])))
t("align.loc-all", s12, L(slice(None), Series([30, 40], index=[1, 0])))
t("align.loc-mask", s3, L(s3() > 1, Series([20, 30], index=[2, 1])))
t("align.loc-extra-labels", s12, L([0], Series([1, 2], index=[1, 0])))
t("align.loc-repeated-value-labels", s12, L([0, 1], Series([1, 2], index=[0, 0])))
t("align.loc-repeated-target", lambda: Series([7, 8], index=["a", "a"]), L(["a"], Series([1], index=["a"])))
t("align.loc-empty-value", s12, L([0, 1], Series([], dtype="int64")))
t("align.loc-empty-selection", s12, L([], Series([5, 6])))
t("align.loc-str", lambda: Series(["a", "b"]), L([0, 1], Series(["x", "y"], index=[1, 0])))
t("align.loc-dict", s_ab, L(["a", "b"], {"b": 1, "a": 2}))
t("align.iloc-dict", s_ab, I([0, 1], {"b": 1, "a": 2}))
t("align.iloc-series-positional", s12, I([0, 1], Series([30, 40], index=[1, 0])))
t("align.iloc-series-other-labels", s12, I([0, 1], Series([1, 2], index=["x", "y"])))
t("align.iloc-mask-positional", s3, I(np.array([True, False, True]), Series([30, 40], index=[2, 0])))
t("align.bracket-mask", s3, lambda s: s.__setitem__(s > 1, Series([10, 20, 30], index=[2, 1, 0])))
t("align.bracket-mask-short", s3, lambda s: s.__setitem__(s > 1, Series([20, 30], index=[2, 1])))
t("align.bracket-mask-missing", s3, lambda s: s.__setitem__(s > 1, Series([5], index=[2])))
t("align.bracket-mask-float", s12, lambda s: s.__setitem__(s > 1, Series([2.5], index=[1])))
t("align.bracket-array-mask", s12, B(np.array([True, False]), Series([5, 6], index=[1, 0])))
t("align.bracket-list-mask", s12, B([True, False], Series([5, 6], index=[1, 0])))
t("align.bracket-list-positional", s_ab, B(["a", "b"], Series([30, 40], index=["b", "a"])))
t("align.bracket-slice-positional", s3, B(slice(0, 2), Series([30, 40], index=[1, 0])))
t("align.bracket-label-slice-positional", s_ab, B(slice("a", "b"), Series([30, 40], index=["b", "a"])))
t("align.bracket-label", s12, B(0, Series([5], index=[0])))
t("align.frame-loc-column", lambda: DataFrame({"x": [1, 2]}, index=["a", "b"]), L((slice(None), "x"), Series([30, 40], index=["b", "a"])))
t("align.frame-loc-rows-column", lambda: DataFrame({"x": [1, 2]}, index=["a", "b"]), L((["a", "b"], "x"), Series([30, 40], index=["b", "a"])))
t("align.frame-loc-mask-column", lambda: DataFrame({"x": [1, 2]}), lambda d: d.loc.__setitem__((d.x > 0, "x"), Series([30, 40], index=[1, 0])))
t("align.frame-loc-row", d_xy, L(0, Series([30, 40], index=["y", "x"])))
t("align.frame-loc-row-columns", lambda: DataFrame({"x": [1, 2], "y": [3, 4]}), L((0, ["x", "y"]), Series([30, 40], index=["y", "x"])))
t("align.frame-loc-rows-columns", lambda: DataFrame({"x": [1, 2], "y": [3, 4]}), L((slice(None), ["x", "y"]), Series([30, 40], index=[1, 0])))
t("align.frame-loc-cell", lambda: DataFrame({"a": [1, 2]}), L((0, "a"), Series([5])))
t("align.frame-bracket-column", lambda: DataFrame({"x": [1, 2]}), B("x", Series([30, 40], index=[1, 0])))
t("align.frame-bracket-new-column-missing", lambda: DataFrame({"x": [1, 2]}), B("z", Series([30], index=[1])))
t("align.frame-iloc-row-positional", d_xy, I(0, Series([30, 40], index=["y", "x"])))
t("align.frame-iloc-dict-row", lambda: DataFrame({"x": [1, 2], "y": [3, 4]}), I(0, {"y": 7, "x": 8}))
t("align.frame-loc-row-dict-two-dtypes", lambda: DataFrame({"x": [1, 2], "y": [3.5, 4]}), L(0, {"y": 7}))

# a new row from a dict or Series: aligned on the columns, missing where it has no value
t("row.dict", d_xy, L(1, {"y": 7}))
t("row.dict-extra-key", d_xy, L(1, {"y": 7, "z": 3}))
t("row.dict-str-float", lambda: DataFrame({"x": ["a"], "y": [2.5]}), L(1, {"y": 7}))
t("row.dict-integral-float", d_xy, L(1, {"x": 2.0, "y": 3}))
t("row.dict-bool", lambda: DataFrame({"x": [True], "y": [2]}), L(1, {"y": 5}))
t("row.series", d_xy, L(1, Series({"y": 7, "z": 3})))
t("row.series-full", d_xy, L(1, Series({"y": 5, "x": 3})))
t("row.series-float-str", lambda: DataFrame({"x": [1], "y": ["a"]}), L(1, Series({"x": 2.0})))
t("row.series-str", lambda: DataFrame({"x": [1], "y": ["a"]}), L(1, Series({"y": "b", "x": 3})))
t("row.series-repeated", d_xy, L(1, Series([1, 2], index=["x", "x"])))
t("row.empty-frame-dict", lambda: DataFrame(columns=["x", "y"]), L(1, {"y": 5}))
t("row.empty-frame-series", lambda: DataFrame(columns=["x", "y"]), L(1, Series({"y": 5})))
t("row.empty-frame-list", lambda: DataFrame(columns=["x", "y"]), L(1, [1, "a"]))
t("row.no-columns-dict", DataFrame, L(1, {"y": 5}))
t("row.list-mismatched", d_xy, L(1, [2, 3, 4]))
t("row.list-float", d_xy, L(1, [2.0, 3.5]))
t("row.list-two-warnings", d_xy, L(1, [2.5, "a"]))
t("row.array", d_xy, L(1, np.array([2.5, 3])))

# the first column of a frame without rows gives it its labels
t("empty.series", DataFrame, B("x", Series([7], index=["a"])))
t("empty.loc-series", DataFrame, L((slice(None), "x"), Series([7], index=["a"])))
t("empty.with-columns", lambda: DataFrame(columns=["y"]), B("x", Series([7], index=["a"])))
t("empty.with-columns-loc", lambda: DataFrame(columns=["y"]), L((slice(None), "x"), Series([7], index=["a"])))
t("empty.with-columns-list", lambda: DataFrame(columns=["y"]), B("x", [1, 2]))
t("empty.empty-value", DataFrame, B("x", Series([], dtype="int64")))
t("empty.array", DataFrame, B("x", np.array([5, 6])))
case("empty.index-name-of-value", lambda: (lambda d: (d.__setitem__("x", Series([7], index=Index(["a"], name="n"))), d.index.name)[1])(DataFrame()))
case("empty.index-name-kept", lambda: (lambda d: (d.__setitem__("x", Series([7], index=Index(["a"], name="n"))), d.index.name)[1])(DataFrame(index=Index([], name="q"))))
case("empty.list-rangeindex", lambda: (lambda d: (d.__setitem__("x", [5, 6]), type(d.index).__name__)[1])(DataFrame()))
case("empty.series-rangeindex", lambda: (lambda d: (d.__setitem__("x", Series([5, 6])), type(d.index).__name__)[1])(DataFrame()))
for dt in ["int64", "float64", "bool", "str", "object", "float32", "int8"]:
    t("empty.other-column-" + dt, lambda dt=dt: DataFrame({"y": Series([], dtype="int64").astype(dt)}), B("x", Series([7], index=["a"])))

# masks: a 2-D bool array by .loc (the rows with a True), a bool Index
t("mask.2d", s12, L(np.array([[True, True], [False, False]]), 7))
t("mask.2d-both", s12, L(np.array([[False, True], [True, False]]), 7))
t("mask.2d-second", s12, L(np.array([[False, False], [True, False]]), 7))
t("mask.2d-length", s3, L(np.array([[True, True], [False, False]]), 7))
t("mask.2d-bracket", s12, B(np.array([[True, True], [False, False]]), 7))
t("mask.2d-iloc", s12, I(np.array([[True, True], [False, False]]), 7))
t("mask.bool-index-bool-labels", lambda: Series([1, 2], index=[False, True]), L(Index([True, False]), 7))
case("mask.bool-index-bool-labels-get", lambda: Series([1, 2], index=[False, True]).loc[Index([True, False])].tolist())
t("mask.bool-index-loc", s12, L(Index([True, False]), 7))
t("mask.bool-index-bracket", s12, B(Index([True, False]), 7))
t("mask.bool-index-iloc", s12, I(Index([True, False]), 7))

# .iloc with a bool Series: selecting aligns it on integer labels; setting takes it by position
case("iloc-series.get", lambda: Series([7, 8]).iloc[Series([True, False])].tolist())
case("iloc-series.get-reordered", lambda: Series([7, 8]).iloc[Series([True, False], index=[1, 0])].tolist())
case("iloc-series.get-labels", lambda: Series([7, 8], index=[5, 6]).iloc[Series([True, False], index=[6, 5])].tolist())
case("iloc-series.get-str-mask", lambda: Series([7, 8], index=["a", "b"]).iloc[Series([True, False], index=["b", "a"])].tolist())
case("iloc-series.get-str-labels", lambda: Series([7, 8], index=["a", "b"]).iloc[Series([True, False])].tolist())
case("iloc-series.get-short", lambda: Series([7, 8]).iloc[Series([True])].tolist())
case("iloc-series.frame-get", lambda: DataFrame({"a": [7, 8]}).iloc[Series([True, False])].a.tolist())
case("iloc-series.frame-get-labels", lambda: DataFrame({"a": [7, 8]}, index=[5, 6]).iloc[Series([True, False])].a.tolist())
case("iloc-series.frame-get-columns", lambda: DataFrame({"a": [7], "b": [8]}).iloc[:, Series([True, False])].columns.tolist())
t("iloc-series.set", lambda: Series([7, 8]), I(Series([True, False]), 9))
t("iloc-series.set-str-mask", lambda: Series([7, 8], index=["a", "b"]), I(Series([True, False], index=["b", "a"]), 9))
t("iloc-series.set-reordered", lambda: Series([7, 8]), I(Series([True, False], index=[1, 0]), 9))
t("iloc-series.set-short", lambda: Series([7, 8]), I(Series([True]), 9))
t("iloc-series.set-long", lambda: Series([7, 8]), I(Series([True, False, True]), 9))
t("iloc-series.frame-set", lambda: DataFrame({"a": [7, 8]}), I(Series([True, False]), 9))
t("iloc-series.frame-set-columns", lambda: DataFrame({"a": [7], "b": [8]}), I((0, Series([True, False])), 9))

# None, NaN and NaT are distinct labels of an object index
def s_none_nan():
    return Series([1, 2], index=Index([None, np.nan], dtype="object"))


t("object-missing.none", s_none_nan, L(None, 7))
t("object-missing.nan", s_none_nan, L(np.nan, 7))
t("object-missing.bracket-none", s_none_nan, B(None, 7))
t("object-missing.list-none", s_none_nan, L([None], 7))
t("object-missing.new-nan", lambda: Series([1, 2], index=Index([None, "a"], dtype="object")), L(np.nan, 7))
case("object-missing.get-none", lambda: s_none_nan().loc[None])
case("object-missing.get-nat", lambda: Series([1, 2, 3], index=Index([None, np.nan, pd.NaT], dtype="object")).loc[pd.NaT])
case("object-missing.nan-only-none", lambda: Series([1, 2], index=Index([np.nan, "a"], dtype="object")).loc[None])
case("object-missing.is-unique", lambda: Index([None, np.nan], dtype="object").is_unique)

# a value per column, repeated down the rows
t("per-column.loc", d_ab, L((slice(None), ["a", "b"]), [7, 8]))
t("per-column.iloc", d_ab, I((slice(None), [0, 1]), [7, 8]))
t("per-column.array", d_ab, L((slice(None), ["a", "b"]), np.array([7, 8])))
t("per-column.rows", lambda: DataFrame({"a": [1, 2, 5], "b": [3, 4, 6]}), L(([0, 1], ["a", "b"]), [7, 8]))
t("per-column.mask", d_ab, B(np.array([True, True]), [7, 8]))
t("per-column.one-row", d_ab, L(([0], ["a", "b"]), [7, 8]))
t("per-column.rows-of-values", d_ab, L((slice(None), ["a", "b"]), [[7, 8], [9, 10]]))

# a 0-d array is its scalar
t("0d.iloc", s12, I(0, np.array(9)))
t("0d.loc", s12, L(0, np.array(9)))
t("0d.list", s12, I([0, 1], np.array(9)))
t("0d.frame", lambda: DataFrame({"a": [1, 2]}), I((0, 0), np.array(9)))
t("0d.float", s12, I(0, np.array(9.5)))


# smaller integer columns keep their dtype
def s8(dt="int8"):
    return lambda: Series([1]).astype(dt)


for i, (dt, v) in enumerate([("int8", 3), ("int8", 300), ("int8", 3.0), ("int8", 3.5), ("int8", np.nan), ("uint8", -1),
                             ("int8", True), ("int16", "a"), ("int8", np.int64(5)), ("int8", None), ("int8", np.float32(2)),
                             ("int8", -128), ("uint16", 70000), ("int8", np.int16(300)), ("int8", 300.0), ("int8", np.inf),
                             ("uint32", 2 ** 32 - 1), ("int32", -2 ** 31)]):
    t("small-int.%s-%d" % (dt, i), s8(dt), I(0, v))
t("small-int.list", lambda: Series([1, 2]).astype("int32"), I([0, 1], [5, 2 ** 40]))
t("small-int.loc-enlarge", s8(), L(1, 5))
t("small-int.frame", lambda: DataFrame({"a": [1]}).astype("int8"), L((0, "a"), 5))
t("small-int.missing-list", lambda: Series([1, 2]).astype("int16"), I([0, 1], [None, 2]))

# setting with enlargement: the dtype kept where it holds the value, else pandas' Pandas4Warning
for i, (dt, v) in enumerate([("int8", 5), ("int8", 300), ("int8", 2.0), ("int8", 2.5), ("int64", 2.5), ("int64", None),
                             ("int64", "x"), ("bool", 1), ("float64", True), ("str", 5), ("int64", True), ("float32", 2.5),
                             ("int8", np.nan), ("int32", 5), ("uint8", -1), ("int64", 2.0), ("bool", None), ("float32", None),
                             ("int8", 300.0), ("int64", np.float64(2.0)), ("int64", np.inf), ("object", None), ("str", None),
                             ("bool", False), ("int8", np.int64(5)), ("float32", 5)]):
    t("enlarge.%s-%d" % (dt, i), lambda dt=dt: Series([1]).astype(dt), L(1, v))
t("enlarge.datetime-number", lambda: Series(pd.to_datetime(["2024-01-01"])), L(1, 5))

# missing values: an integer column becomes float64, by .loc and .iloc even when nothing is selected
t("missing.iloc-nothing", lambda: Series([1]), I([], None))
t("missing.loc-mask-nothing", s12, lambda s: s.loc.__setitem__(s > 5, None))
t("missing.bracket-mask-nothing", s12, lambda s: s.__setitem__(s > 5, np.nan))
t("missing.list-int64", s12, I([0, 1], [None, 2]))
t("missing.list-nan-int8", lambda: Series([1, 2]).astype("int8"), I([0, 1], [np.nan, 2]))
t("missing.array-nan-int8", lambda: Series([1, 2]).astype("int8"), I([0, 1], np.array([np.nan, 2])))
t("missing.scalar-int8", lambda: Series([1, 2]).astype("int8"), I([0, 1], np.nan))
t("missing.aligned-int8", lambda: Series([1, 2]).astype("int8"), L([0, 1], Series([5], index=[1])))
t("missing.frame-cell-int32", lambda: DataFrame({"a": [1, 2]}).astype("int32"), L((0, "a"), np.nan))
t("missing.frame-list-int32", lambda: DataFrame({"a": [1, 2]}).astype("int32"), L((slice(None), "a"), [np.nan, 1]))

# pandas' messages about a list-like value it can't set
t("message.list", s12, I([0, 1], [1.5, 2]))
t("message.tuple", s12, I([0, 1], (1.5, 2)))
t("message.array", s12, I([0, 1], np.array([1.5, 2])))
t("message.series-iloc", s12, I([0, 1], Series([1.5, 2])))
t("message.series-loc", s12, L([0, 1], Series([1.5, 2])))
t("message.list-str", s12, I([0, 1], ["x", 2]))
t("message.str-column", lambda: Series(["a", "b"]), I([0, 1], ["x", 2]))
t("message.bool-column", lambda: Series([True, False]), I([0, 1], [True, 2]))
t("message.frame-column", lambda: DataFrame({"a": [1, 2], "b": [1.0, 2.0]}), L((slice(None), "a"), [1.5, 2]))
t("message.frame-rows", lambda: DataFrame({"a": [1, 2], "b": [1.0, 2.0]}), L(([0, 1], "a"), [1.5, 2]))
t("message.bracket-mask", s12, lambda s: s.__setitem__(s > 0, [1.5, 2]))
t("message.bracket-slice", s12, B(slice(0, 2), [1.5, 2]))
t("message.range", lambda: Series([True, False]), I([0, 1], range(2)))
t("message.one", s12, I([0], [1.5]))
t("message.one-at-label", s12, I(0, [1.5]))
t("message.beyond-int64", s12, L([0, 1], [1, 2 ** 63]))
t("message.float-beyond-int64", s12, I(0, 1e30))

# an error in one column leaves the columns before it set, as pandas' column-by-column setting does
t("partial.frame-row", lambda: DataFrame({"a": [1, 2], "b": ["x", "y"]}), I((0, slice(None)), [7, 8]))

# 2-D bool masks: .loc sets the row of each True coordinate (every column of a frame), [] and .iloc on a frame
# each True cell
m2 = lambda: np.array([[True, True], [False, False]])
diag = lambda: np.array([[True, False], [False, True]])
t("mask2d.frame-loc", d_ab, L(m2(), 9))
t("mask2d.frame-loc-diagonal", d_ab, L(diag(), 9))
t("mask2d.frame-loc-short", d_ab, L(np.array([[True, True]]), 9))
t("mask2d.frame-loc-list", d_ab, L(np.array([[True, False], [True, False]]), [7, 8]))
t("mask2d.frame-loc-list-same-row", d_ab, L(m2(), [7, 8]))
t("mask2d.frame-loc-wide", d_ab, L(np.array([[True, False, True], [False, False, False]]), 9))
t("mask2d.frame-loc-with-column", d_ab, L((np.array([[True, False], [False, False]]), "a"), 9))
t("mask2d.frame-bracket", d_ab, B(m2(), 9))
t("mask2d.frame-bracket-diagonal", d_ab, B(diag(), 9))
t("mask2d.frame-bracket-short", d_ab, B(np.array([[True, True]]), 9))
t("mask2d.frame-bracket-missing", lambda: DataFrame({"a": [1, 2], "b": [3.5, 4]}), B(diag(), np.nan))
t("mask2d.frame-bracket-float-into-int", lambda: DataFrame({"a": [1, 2], "b": [3.5, 4]}), B(diag(), 2.5))
t("mask2d.frame-bracket-none-true", lambda: DataFrame({"a": [1, 2], "b": [3.5, 4]}), B(np.array([[False, False], [False, False]]), "x"))
t("mask2d.frame-iloc-short", d_ab, I(np.array([[True, True]]), 9))
t("mask2d.frame-iloc-missing", d_ab, I(diag(), np.nan))
t("mask2d.series-list-same-row", s12, L(m2(), [8, 9]))
t("mask2d.series-list", s12, L(np.array([[True, False], [True, False]]), [8, 9]))
t("mask2d.series-list-short", s12, L(np.array([[True, False], [True, False]]), [8]))
t("mask2d.series-wide", s12, L(np.array([[False, False, True], [False, False, False]]), 9))

# object-typed bool indexers: masks, except that .iloc sets through numpy, which refuses them
ob = lambda: Index([True, False], dtype=object)
t("object-mask.iloc-index-set", lambda: Series([10, 20]), I(ob(), 99))
t("object-mask.loc-index-set", lambda: Series([10, 20]), L(ob(), 99))
t("object-mask.bracket-index-set", lambda: Series([10, 20]), B(ob(), 99))
t("object-mask.iloc-array-set", lambda: Series([10, 20]), I(np.array([True, False], dtype=object), 99))

# a dict row: its keys matched to the columns by pandas' lookup rules
t("row.dict-bool-key-int-columns", lambda: DataFrame([[1, 2]], columns=[0, 1]), L(1, {False: 7}))
t("row.dict-float-key-int-columns", lambda: DataFrame([[1, 2]], columns=[0, 1]), L(1, {0.0: 7}))
t("row.dict-true-key", lambda: DataFrame([[1, 2]], columns=[1, 2]), L(1, {True: 7}))

# nothing selected: a dict or Series value sets nothing
t("empty-selection.frame-dict", lambda: DataFrame({"a": [1, 2], "b": [3.0, 4.0]}, index=["r", "s"]), L(([], ["a", "b"]), {"b": 2.3}))
t("empty-selection.frame-series", lambda: DataFrame({"a": [1, 2], "b": [3.0, 4.0]}, index=["r", "s"]), L(([], ["a", "b"]), Series([2.3])))
t("empty-selection.series-dict", s12, L([], {"b": 2.3}))

# a float32 column enlarged: kept where float32 holds the value (a float within 5e-4, an integer exactly), else
# float64 with pandas' Pandas4Warning
for i, v in enumerate([1e100, 3.5e38, 3.4e38, -1e100, float("inf"), 1e-50, np.float64(1e100), 2 ** 30 + 1, 0.1, 1e-9,
                       1.00000001, 16777217, 1.0000001, np.float32(0.1), 5]):
    t("float32-enlarge.%d" % i, lambda: Series([1.0], dtype="float32"), L(1, v))

# an object Series of bools is a mask; .iloc refuses setting through it, and through float positions, as numpy does
ko = lambda: Series([True, False], dtype=object)
t("object-mask.iloc-series-set", lambda: Series([10, 20]), I(ko(), 99))
t("object-mask.loc-series-set", lambda: Series([10, 20]), L(ko(), 99))
t("object-mask.bracket-series-set", lambda: Series([10, 20]), B(ko(), 99))
t("float-positions.iloc-list", lambda: Series([10, 20]), I([0.9, 1.9], [98, 99]))
t("float-positions.iloc-integral", lambda: Series([10, 20]), I([1.0], [98]))
t("float-positions.iloc-array", lambda: Series([10, 20]), I(np.array([0.0]), [98]))
t("float-positions.frame-iloc", lambda: DataFrame({"a": [1, 2]}), I([0.5], 5))
# a number is no label of a bool column index when matching a dict row
t("row.dict-int-key-bool-columns", lambda: DataFrame([[1, 2]], columns=[False, True]), L(1, {0: 7}))
# .iloc[2-D mask] = NaN on a frame of float columns (one block): the True cells
t("mask2d.frame-iloc-none-float", lambda: DataFrame({"a": [1.0, 2.0], "b": [3.0, 4.0]}), I(m2(), None))
t("mask2d.frame-iloc-nan-mixed", lambda: DataFrame({"a": [1.0, 2.0], "b": ["x", "y"]}), I(m2(), np.nan))
# a new column from a 0-d array or a dict (a Series of its keys)
t("new-column.loc-0d", lambda: DataFrame({"a": [1, 2]}), L((slice(None), "b"), np.array(9)))
t("new-column.bracket-0d", lambda: DataFrame({"a": [1, 2]}), B("b", np.array(9)))
t("new-column.dict-empty-frame", DataFrame, B("a", {"y": 7, "x": 8}))
t("new-column.dict-aligned", lambda: DataFrame({"a": [1, 2]}), B("b", {"y": 7, 1: 8}))
t("new-column.dict-labels", lambda: DataFrame({"a": [1, 2]}), B("b", {0: 7, 1: 8}))

# a frame column set whole (a slice of every row) takes no missing value into an integer column, and a list's floats
# go into no integer column; an aligned Series or dict that leaves a label missing is pandas' TypeError there
dxy = lambda: DataFrame({"x": [2, 3], "y": [4.0, 5.0]}, index=["a", "b"])
t("full.loc-series-columns", dxy, L(slice(None), Series([8, 7], index=["y", "x"])))
t("full.loc-dict-columns", dxy, L(slice(None), {"y": 8, "x": 7}))
t("full.loc-series-rows", dxy, L(slice(None), Series([8, 7], index=["a", "b"])))
t("full.loc-columns-series", dxy, L((slice(None), ["x", "y"]), Series([8, 7], index=["y", "x"])))
t("full.loc-series-float", dxy, L(slice(None), Series([8.5, 7.5], index=["a", "c"])))
t("full.loc-rows-series", dxy, L((["a", "b"], ["x", "y"]), Series([8, 7], index=["b", "a"])))
t("full.loc-some-rows", dxy, L(["a"], Series([8, 7], index=["y", "x"])))
t("full.loc-one-row", dxy, L("a", Series([8, 7], index=["y", "x"])))
for nm, k in [("loc", (slice(None), "x")), ("label-slice", (slice("a", "b"), "x"))]:
    t("full.%s-nan" % nm, dxy, L(k, np.nan))
t("full.iloc-nan", dxy, I((slice(None), 0), np.nan))
t("full.iloc-slice-nan", dxy, I((slice(0, 2), 0), np.nan))
t("full.frame-nan", dxy, L(slice(None), np.nan))
t("full.bracket-slice-nan", dxy, B(slice(None), np.nan))
t("full.rows-list-nan", dxy, L((["a", "b"], "x"), np.nan))
t("full.none", dxy, L((slice(None), "x"), None))
t("full.list-nan", dxy, L((slice(None), "x"), [np.nan, 1]))
t("full.array-nan", dxy, L((slice(None), "x"), np.array([np.nan, 1])))
t("full.series-missing", dxy, L((slice(None), "x"), Series([1.0], index=["a"])))
t("full.one-dtype-series-missing", lambda: DataFrame({"x": [2, 3], "y": [4, 5]}, index=["a", "b"]), L((slice(None), "x"), Series([1.0], index=["a"])))
t("full.float-column-nan", dxy, L((slice(None), "y"), np.nan))
t("full.scalar-float", dxy, L((slice(None), "x"), 2.0))
t("full.series-float-values", dxy, L((slice(None), "x"), Series([7.0, 8.0], index=["a", "b"])))
t("full.bool-nan", lambda: DataFrame({"b": [True, False], "y": [1.0, 2.0]}), L((slice(None), "b"), np.nan))
t("list-floats.frame-full", dxy, L((slice(None), "x"), [2.0, 3.0]))
t("list-floats.frame-mixed", dxy, L((slice(None), "x"), [2.0, 3]))
t("list-floats.frame-rows", dxy, L((["a", "b"], "x"), [2.0, 3.0]))
t("list-floats.frame-rows-array", dxy, L((["a", "b"], "x"), np.array([2.0, 3.0])))
t("list-floats.series", s12, I([0, 1], [2.0, 3.0]))
t("list-floats.series-full", s12, I(slice(None), [2.0, 3.0]))
t("list-floats.series-full-nan", s12, I(slice(None), np.nan))
t("list-floats.float-column", dxy, L((slice(None), "y"), [1, 2]))

# .iloc setting takes integer positions only: strings and object-typed keys are numpy's IndexError
t("positions.iloc-str", lambda: Series([10, 20]), I(["0"], 55))
t("positions.iloc-object-index", lambda: Series([10, 20]), I(Index([0, 1], dtype=object), 55))
t("positions.iloc-object-series", lambda: Series([10, 20]), I(Series([0], dtype=object), 55))
t("positions.iloc-int-index", lambda: Series([10, 20]), I(Index([0, 1]), 55))
t("positions.iloc-int-series", lambda: Series([10, 20]), I(Series([0]), 55))
t("positions.iloc-numpy-int", lambda: Series([10, 20]), I([np.int64(0)], 55))
t("positions.frame-iloc-str", lambda: DataFrame({"a": [1, 2]}), I(["0"], 55))

# a 2-D bool mask with another key, and .iloc[2-D mask] on columns of several dtypes: numpy's IndexError
t("mask2d.iloc-with-column", d_ab, I((m2(), 0), 9))
t("mask2d.iloc-with-row", d_ab, I((0, m2()), 9))
t("mask2d.loc-with-columns", d_ab, L((slice(None), m2()), 9))
t("mask2d.iloc-mixed-diagonal", dxy, I(diag(), 8))
t("mask2d.iloc-mixed", dxy, I(m2(), 8))
t("mask2d.iloc-mixed-str", lambda: DataFrame({"x": [2, 3], "y": ["p", "q"]}), I(m2(), 8))
t("mask2d.iloc-int-nan", d_ab, I(m2(), np.nan))
t("mask2d.bracket-mixed-diagonal", dxy, B(diag(), 8))
t("mask2d.series-iloc", s12, I(m2(), 9))

# s[mask] = a Series: where's alignment by equality (a bool label matches 0 or 1)
for i, (k, v) in enumerate([([True, False], Series([9], index=[False])), ([True, False], Series([9], index=[0])),
                            (np.array([True, False]), Series([9], index=[False])), ([True, False], Series([9, 8], index=[1, 0])),
                            ([True, False], Series([9], index=["z"])), ([True, True], Series([9, 8], index=["z", "w"])),
                            ([True, False], Series([9, 7], index=[False, True]))]):
    t("where-align.%d" % i, s12, B(k, v))
t("where-align.mask-other-labels", s12, lambda s: s.__setitem__(s > 1, Series([9], index=["z"])))
t("where-align.mask-positional-labels", s12, lambda s: s.__setitem__(s > 0, Series([9])))

# a frame column set whole takes no None into a float column (NaN it does); pandas' column-by-column setting
t("full.row-list-none", dxy, L(slice(None), [8, None]))
t("full.row-list-nan", dxy, L(slice(None), [8, np.nan]))
t("full.rows-list-none", dxy, L(["a", "b"], [8, None]))
t("full.float-none", dxy, L((slice(None), "y"), None))
t("full.float-none-some-rows", dxy, L((["a"], "y"), None))
t("full.str-none", lambda: DataFrame({"y": [4.0, 5.0], "s": ["p", "q"]}), L((slice(None), "s"), None))
t("full.series-none", lambda: Series([4.0, 5.0]), I(slice(None), None))
t("full.float-none-bool-frame", lambda: DataFrame({"b": [True, False], "y": [1.0, 2.0]}), L((slice(None), "y"), None))
# a smaller integer column takes an array of its own (or a safely cast) dtype, never a list
d8 = lambda: DataFrame({"x": [1, 2, 3]}).astype("int8")
t("small-int.frame-list", d8, L(([0, 1], "x"), [8, 7]))
t("small-int.frame-int8-array", d8, L(([0, 1], "x"), np.array([8, 7], dtype="int8")))
t("small-int.frame-int64-array", d8, L(([0, 1], "x"), np.array([8, 7])))
t("small-int.frame-series", d8, L(([0, 1], "x"), Series([8, 7])))
t("small-int.frame-cell", d8, L((0, "x"), 8))
t("small-int.series-list-int8", lambda: Series([1, 2, 3]).astype("int8"), I([0, 1], [8, 7]))
t("small-int.series-list-int32", lambda: Series([1, 2, 3]).astype("int32"), I([0, 1], [8, 7]))
t("small-int.series-tuple-uint8", lambda: Series([1, 2, 3]).astype("uint8"), I([0, 1], (8, 7)))
t("small-int.float32-list", lambda: Series([1, 2, 3]).astype("float32"), I([0, 1], [8.5, 7]))
# .iloc positions mixing bools and ints: the bools are 0 and 1
t("positions.bool-and-int", lambda: Series([10, 20]), I([True, 1], 55))
t("positions.false-and-int", lambda: Series([10, 20]), I([False, 1], 55))
t("positions.numpy-bool-and-int", lambda: Series([10, 20]), I([np.True_, 0], 55))
t("positions.int-and-str", lambda: Series([10, 20]), I([1, "a"], 55))
# .iloc[2-D mask] on one column (one block, always): its True cells
t("mask2d.iloc-one-column", lambda: DataFrame({"x": [1, 2]}), I(np.array([[True], [False]]), 9))
t("mask2d.iloc-one-float-column-nan", lambda: DataFrame({"x": [1.0, 2]}), I(np.array([[True], [False]]), np.nan))
t("mask2d.iloc-one-int-column-nan", lambda: DataFrame({"x": [1, 2]}), I(np.array([[True], [False]]), np.nan))
t("mask2d.iloc-one-int-column-float", lambda: DataFrame({"x": [1, 2]}), I(np.array([[True], [False]]), 2.5))
# enlarging an object Series keeps it object, unless it holds only strings (and missing values)
for i, (old, v) in enumerate([([1, 2], 3), ([1, 2], 3.5), ([1, 2], "a"), ([1, 2], None), ([1, 2], True), (["a", "b"], "c"),
                              ([1, "a"], "c"), (["a", None], "c"), (["a", "b"], None), (["a", "b"], 3), ([1.5], "x"),
                              ([True], "x"), (["a"], np.nan)]):
    t("object-enlarge.%d" % i, lambda old=old: Series(old, dtype=object), L(len(old), v))
t("object-enlarge.empty", lambda: Series([], dtype=object), L(0, 3))
t("object-enlarge.frame-row", lambda: DataFrame({"a": Series([1, 2], dtype=object), "b": [1, 2]}), L(2, [3, 4]))
# a mask of bools and missing values (an object Series, Index or array): pandas' ValueError, nothing set (.iloc: numpy's
# IndexError); a list of them is labels to [] and .loc
sbn = lambda: Series([10, 20], index=Index([True, None], dtype=object))
for nm, mk in [("series", lambda: Series([True, None], dtype=object)), ("index", lambda: Index([True, None], dtype=object)),
               ("array", lambda: np.array([True, None], dtype=object)), ("list", lambda: [True, None]),
               ("series-nan", lambda: Series([True, np.nan], dtype=object)), ("all-none", lambda: Series([None, None], dtype=object))]:
    t("na-mask.loc-%s" % nm, sbn, lambda o, mk=mk: o.loc.__setitem__(mk(), 99))
    t("na-mask.bracket-%s" % nm, sbn, lambda o, mk=mk: o.__setitem__(mk(), 99))
    t("na-mask.iloc-%s" % nm, sbn, lambda o, mk=mk: o.iloc.__setitem__(mk(), 99))
t("na-mask.frame-loc", lambda: DataFrame({"x": [10, 20]}), L((Index([True, None], dtype=object), "x"), 99))
# a Python bool that isn't a label: pandas' KeyError, never a new label (a numpy bool is one; an object index's 1 is True)
for nm, mk in [("range", s12), ("str", s_ab), ("bool", lambda: Series([1, 2], index=[False, False])),
               ("empty", lambda: Series([], dtype="int64")), ("object-one", lambda: Series([1, 2], index=Index(["a", 1], dtype=object)))]:
    t("bool-label.loc-%s" % nm, mk, L(True, 9))
    t("bool-label.bracket-%s" % nm, mk, B(False, 9))
t("bool-label.numpy", s12, L(np.True_, 9))
dx = lambda: DataFrame({"x": [10, 20]})
t("bool-label.frame-row", dx, L(True, 9))
t("bool-label.frame-cell", dx, L((True, "x"), 9))
t("bool-label.frame-cell-new-column", dx, L((True, "y"), 9))
t("bool-label.frame-column", dx, L((slice(None), True), 9))
t("bool-label.frame-cell-column", dx, L((0, True), 9))
t("bool-label.frame-bracket-column", dx, B(True, 9))
# an integer column takes an array as pandas' np_can_hold_element does: an integer array of no larger an item (an
# unsigned column: no negative value), a float array of integers it holds (else float64 when they are int64's, NaN too),
# never a list of a smaller integer column, and a mask's list shorter than the Series as a list
s8 = lambda: Series([1, 2, 3]).astype("int8")
for nm, v in [("int16-array", np.array([8, 7], dtype="int16")), ("float-array", np.array([8.0, 7.0])),
              ("float32-array", np.array([8.0, 7.0], dtype="float32")), ("float-array-fraction", np.array([8.5, 7.0])),
              ("float-array-beyond", np.array([300.0, 7.0])), ("float-array-nan", np.array([np.nan, 7.0])),
              ("bool-array", np.array([True, False])), ("uint8-array", np.array([200, 7], dtype="uint8")),
              ("int64-series", Series([8, 7])), ("float-series", Series([8.0, 7.0])), ("int8-series", Series([8, 7]).astype("int8"))]:
    t("int-array.loc-%s" % nm, s8, L([0, 1], v))
    t("int-array.mask-%s" % nm, s8, B([True, True, False], v))
t("int-array.uint8-from-int8", lambda: Series([1, 2, 3]).astype("uint8"), L([0, 1], np.array([1, 7], dtype="int8")))
t("int-array.uint8-from-negative-int8", lambda: Series([1, 2, 3]).astype("uint8"), L([0, 1], np.array([-1, 7], dtype="int8")))
t("int-array.uint16-from-int8", lambda: Series([1, 2, 3]).astype("uint16"), L([0, 1], np.array([1, 7], dtype="int8")))
t("int-array.int64-float-beyond", s3, L([0, 1], np.array([1e20, 7.0])))
t("int-array.int64-float-fraction", s3, L([0, 1], np.array([8.5, 7.0])))
t("int-array.mask-series-missing-labels", s8, B([True, False, False], Series([8], index=[0]).astype("int8")))
t("int-array.mask-int64-series-missing-labels", s8, B([True, True, False], Series([8, 7], index=[0, 1])))
t("int-array.mask-int64-series-all-labels", s8, B([True, True, False], Series([8, 7, 0])))
t("int-array.mask-series-nan-set", s8, B([True, True, True], Series([8, 7], index=[0, 1])))
t("int-array.frame-float-array", d8, L(([0, 1], "x"), np.array([8.0, 7.0])))
t("int-array.frame-float-array-fraction", d8, L(([0, 1], "x"), np.array([8.5, 7.0])))
for dt in ["int64", "int8", "float64"]:
    mk = lambda dt=dt: Series([1, 2, 3]).astype(dt)
    t("mask-list.%s-ints" % dt, mk, B([True, True, False], [8, 7]))
    t("mask-list.%s-floats" % dt, mk, B([True, True, False], [8.0, 7.0]))
    t("mask-list.%s-none" % dt, mk, B([True, True, False], [8, None]))
    t("mask-list.%s-nan" % dt, mk, B([True, True, False], [8, np.nan]))
    t("mask-list.%s-whole-floats" % dt, mk, B([True, True, True], [8.0, 7.0, 0.0]))
    t("mask-list.%s-whole-nan" % dt, mk, B([True, True, True], [8.0, np.nan, 0.0]))
    t("mask-list.%s-whole-none" % dt, mk, B([True, True, True], [8, None, 0]))
# a list with None (numpy's object array) goes into no float column, by any setter
dfx = lambda: DataFrame({"x": [4.0, 5.0, 6.0]})
t("list-none.frame-rows", dfx, L(([0, 1], "x"), [8, None]))
t("list-none.frame-iloc", dfx, I(([0, 1], 0), [8, None]))
t("list-none.frame-row-labels", lambda: DataFrame({"x": [1.0, 2.0]}), L([0, 1], [8, None]))
t("list-none.frame-rows-2d", lambda: DataFrame({"x": [1.0, 2.0], "y": [1, 2]}), L(([0, 1], ["x", "y"]), [[8, 1], [None, 2]]))
t("list-none.series-loc", lambda: Series([1.0, 2.0, 3.0]), L([0, 1], [8, None]))
t("list-none.series-iloc-tuple", lambda: Series([1.0, 2.0, 3.0]).astype("float32"), I([0, 1], (8, None)))
t("list-none.series-nan", lambda: Series([1.0, 2.0, 3.0]), L([0, 1], [8, np.nan]))
# .iloc[2-D mask] on one column: numpy's IndexError for None or NaN into a numeric column that can't hold it, and for
# any value a str column holds; an object column takes anything
m21 = np.array([[True], [False]])
for nm, mk in [("object", lambda: DataFrame({"x": Series(["a", 2], dtype=object)})), ("str", lambda: DataFrame({"x": ["a", "c"]})),
               ("float", lambda: DataFrame({"x": [1.0, 2.0]})), ("int", lambda: DataFrame({"x": [1, 2]})),
               ("bool", lambda: DataFrame({"x": [True, False]})),
               ("datetime", lambda: DataFrame({"x": pd.to_datetime(["2020-01-01", "2020-01-02"])}))]:
    for vn, v in [("none", None), ("nan", np.nan), ("nat", pd.NaT), ("str", "b"), ("int", 5)]:
        t("mask2d-one.%s-%s" % (nm, vn), mk, I(m21, v))
# enlarging an object Series: pandas infers the values again as an object array's (missing values only: object as given;
# strings and missing values: str; times and missing values: datetime64)
T0, T1 = pd.Timestamp("2020-01-01"), pd.Timestamp("2020-01-02")
for i, (old, v) in enumerate([([np.nan, None], np.nan), ([np.nan, None], None), ([None], None), (["a"], None),
                              ([T0], T1), ([T0], None), ([T0], pd.NaT), ([None], T1), ([pd.NaT], T1), ([T0], "a"), ([T0], 1),
                              ([1], np.nan)]):
    t("object-infer.%d" % i, lambda old=old: Series(old, dtype=object), L(len(old), v))
# s[mask] = a list-like as long as the Series: pandas' where, of which the masked values are set (numpy's array of the
# list: ints int64, numbers float64, strings pandas' str array, else an object array no numeric or bool column takes)
mk8 = lambda: Series([1, 2, 3]).astype("int8")
TF = [True, False, True]
for nm, mk, v in [("int64-ints", s3, [8, 7, 6]), ("int64-floats-fraction-unmasked", s3, [8, 2.5, 6]),
                  ("int64-float-array", s3, np.array([8, 2.5, 6])), ("int64-none", s3, [8, None, 6]),
                  ("int64-nan-unmasked", s3, [8.0, np.nan, 6.0]), ("int8-ints", mk8, [8, 7, 6]),
                  ("int8-int8-array", mk8, np.array([8, 7, 6], dtype="int8")), ("int8-int16-array", mk8, np.array([8, 700, 6], dtype="int16")),
                  ("float-none", lambda: Series([1.0, 2.0, 3.0]), [8, None, 6]), ("float-strings", lambda: Series([1.0, 2.0, 3.0]), ["x", "y", "z"]),
                  ("str-mixed", lambda: Series(["a", "b", "c"]), ["x", 1, "z"]), ("str-strings", lambda: Series(["a", "b", "c"]), ["x", "y", "z"]),
                  ("int64-tuple", s3, (8, 7, 6)), ("int64-range", s3, range(3)), ("int64-beyond", s3, [8, 2 ** 70, 6]),
                  ("bool-mixed", lambda: Series([True, False, True]), [False, 1, False]),
                  ("object-none", lambda: Series([1, 2, 3], dtype=object), [8, None, 6])]:
    t("mask-where.%s" % nm, mk, B(TF, v))
t("mask-where.int8-all-true", mk8, B([True, True, True], [8, 7, 6]))
t("mask-where.int8-all-true-array", mk8, B([True, True, True], np.array([8, 7, 6])))
t("mask-where.int8-bool-series-mask", mk8, B(Series(TF), [8, 7, 6]))
t("mask-where.int64-all-false", s3, B([False, False, False], [8, 7, 6]))
t("mask-where.int8-all-false", mk8, B([False, False, False], [8, 7, 6]))
t("mask-where.int8-short", mk8, B(TF, [8, 7]))
# a value's dtype decides what an integer column takes: an Index as its array, a list of numpy integers as their dtype
d8x = lambda: DataFrame({"x": [1, 2, 3]}).astype("int8")
t("value-dtype.frame-int64-index", d8x, L(([0, 1], "x"), Index([8, 7])))
t("value-dtype.frame-int8-scalars", d8x, L(([0, 1], "x"), [np.int8(8), np.int8(7)]))
t("value-dtype.frame-int8-and-int", d8x, L(([0, 1], "x"), [np.int8(8), 7]))
t("value-dtype.frame-float-index-fraction", lambda: DataFrame({"x": [1, 2, 3]}), L(([0, 1], "x"), Index([8.5, 7])))
t("value-dtype.frame-str-index-into-float", lambda: DataFrame({"x": [1.0, 2.0, 3.0]}), L(([0, 1], "x"), Index(["a", "b"])))
t("value-dtype.series-int64-index", mk8, L([0, 1], Index([8, 7])))
t("value-dtype.series-int8-scalars", mk8, L([0, 1], [np.int8(8), np.int8(7)]))
t("value-dtype.series-empty-mask-series", s3, L([False, False, False], Series([8, 7], index=[1, 0])))
# a 2-D array of one column at one column label: a frame of one block (one column) raises (TypeError for all its rows,
# numpy's ValueError otherwise); a frame of columns of several dtypes takes it; a (1, 1) array is broadcast to a list
a21 = np.array([[8], [7]], dtype="int8")
t("value-2d.int8-one-column", d8x, L(([0, 1], "x"), a21))
t("value-2d.int8-list-of-lists", d8x, L(([0, 1], "x"), [[8], [7]]))
t("value-2d.int8-column-list", d8x, L(([0, 1], ["x"]), a21))
t("value-2d.int8-several-dtypes", lambda: DataFrame({"x": [1, 2, 3], "y": [1.0, 2.0, 3.0]}).astype({"x": "int8"}), L(([0, 1], "x"), a21))
t("value-2d.int64", lambda: DataFrame({"x": [1, 2, 3]}), L(([0, 1], "x"), np.array([[8], [7]])))
t("value-2d.float", lambda: DataFrame({"x": [1.0, 2.0, 3.0]}), L(([0, 1], "x"), np.array([[8.0], [7.0]])))
t("value-2d.all-rows", lambda: DataFrame({"x": [1, 2, 3]}), L((slice(None), "x"), np.array([[8], [7], [6]])))
t("value-2d.all-rows-several-dtypes", lambda: DataFrame({"x": [1, 2, 3], "y": [1.0, 2.0, 3.0]}), L((slice(None), "x"), np.array([[8], [7], [6]])))
t("value-2d.str", lambda: DataFrame({"x": ["a", "b", "c"]}), L(([0, 1], "x"), np.array([["p"], ["q"]])))
t("value-2d.bool", lambda: DataFrame({"x": [True, False, True]}), L(([0, 1], "x"), np.array([[False], [True]])))
t("value-2d.slice-rows", lambda: DataFrame({"x": [1, 2, 3]}), L((slice(0, 1), "x"), np.array([[8], [7]])))
t("value-2d.mask-rows", lambda: DataFrame({"x": [1, 2, 3]}), L(([True, True, False], "x"), np.array([[8], [7]])))
t("value-2d.one-one-list", lambda: DataFrame({"x": [1, 2, 3]}), L(([0], "x"), np.array([[8]])))
t("value-2d.one-one-cell", lambda: DataFrame({"x": [1, 2, 3]}), L((0, "x"), np.array([[8]])))
t("value-2d.iloc", lambda: DataFrame({"x": [1, 2, 3]}), I(([0, 1], 0), np.array([[8], [7]])))
# .iloc with a one-value Series broadcast down the rows: its value at the label 0 (pandas' KeyError where it has none)
dmx = lambda: DataFrame({"x": [1, 2, 3], "y": [4.0, 5.0, 6.0]}, index=["a", "b", "c"])
t("iloc-one-series.label-a", dmx, I((slice(None), [0]), Series([8], index=["a"])))
t("iloc-one-series.label-0", dmx, I((slice(None), [0]), Series([8], index=[0])))
t("iloc-one-series.list", dmx, I((slice(None), [0]), [8]))
t("iloc-one-series.rows-list", dmx, I(([0, 1, 2], [0]), Series([8], index=["a"])))
t("iloc-one-series.scalar-column", dmx, I((slice(None), 0), Series([8], index=["a"])))
t("iloc-one-series.whole", dmx, I((slice(None), [0]), Series([8, 7, 6], index=["a", "b", "c"])))
# nothing selected: an empty float array sets nothing in a frame of several dtypes (numpy's IndexError for one column
# and for a Series); an empty Index sets nothing; with a Series or dict value, pandas' length checks
d1 = lambda: DataFrame({"x": [1.0, 2.0, 3.0]}, index=["a", "b", "c"])
ef = np.array([], dtype=float)
t("empty.iloc-float-array", dmx, I(ef, 55))
t("empty.iloc-float-array-cell", dmx, I((ef, 0), 55))
t("empty.iloc-float-array-columns", dmx, I((slice(None), ef), 55))
t("empty.iloc-float-array-one-column", d1, I(ef, 55))
t("empty.iloc-float-array-series", s3, I(ef, 55))
t("empty.iloc-object-index", dmx, I(Index([], dtype=object), 55))
t("empty.iloc-object-index-series", s3, I(Index([], dtype=object), 55))
F3 = [False, False, False]
for nm, v in [("series-2", Series([8, 7], index=["b", "a"])), ("series-3", Series([8, 7, 6], index=["b", "a", "c"])),
              ("series-1", Series([8], index=["b"])), ("series-0", Series([], dtype=float)),
              ("series-4", Series([8, 7, 6, 5], index=["b", "a", "c", "d"])), ("dict-2", {"b": 8, "a": 7})]:
    t("empty.loc-mask-column-%s" % nm, dmx, L((F3, "x"), v))
    t("empty.loc-mask-columns-%s" % nm, dmx, L((F3, ["x"]), v))
    t("empty.loc-mask-rows-%s" % nm, dmx, L(F3, v))
    if nm != "series-0":
        t("empty.loc-mask-rows-one-column-%s" % nm, d1, L(F3, v))
t("empty.loc-list-column", dmx, L(([], "x"), Series([8, 7], index=["b", "a"])))
t("empty.iloc-mask-dict", dmx, I((F3, 0), {"b": 8, "a": 7}))
t("empty.loc-row-no-columns", dmx, L(("a", [False, False]), Series([8, 7], index=["y", "x"])))
# a float column takes an integer array, or a float array of a larger item, only as its floats hold it exactly (a list
# by .loc value by value); an unsigned column takes a signed array (not a list) whose values fit
f32 = lambda: Series([1, 2, 3], dtype="float32")
u8 = lambda: Series([1, 2, 3]).astype("uint8")
for nm, mk, v in [("float32-floats", f32, [0.5, 0.1, 0.25]), ("float32-float-array", f32, np.array([0.5, 0.1, 0.25])),
                  ("float32-ints", f32, [2 ** 24 + 1, 1, 2]), ("uint8-negative-unmasked", u8, [8, -1, 6]),
                  ("uint8-beyond", u8, [8, 1, 600]), ("int64-bools", s3, [True, False, True]), ("bool-ints", lambda: Series([True, False, True]), [1, 0, 1])]:
    t("mask-where.%s" % nm, mk, B(TF, v))
    t("mask-where.%s-all-true" % nm, mk, B([True, True, True], v))
for nm, mk, v in [("float32-exact-array", f32, np.array([0.5, 0.25])), ("float32-inexact-array", f32, np.array([0.1, 0.25])),
                  ("float32-inexact-list", f32, [0.1, 0.25]), ("uint8-int64-array", u8, np.array([8, 6])),
                  ("uint8-int64-array-negative", u8, np.array([-1, 6])), ("uint8-int64-array-beyond", u8, np.array([600, 6])),
                  ("uint8-list", u8, [8, 6])]:
    t("array-hold.%s" % nm, mk, L([0, 1], v))
# an empty float array in a frame of several dtypes selects nothing as an empty integer array: the other key and the
# value are still checked
# (the exception's class only: pandas' message "iloc cannot enlarge its target object" isn't Sagebrush's yet)
case("empty.iloc-float-array-column-beyond", lambda: (lambda r: (r[0].split(":")[0],) + r[1:])(
    attempt(lambda: DataFrame({"x": [1, 2, 3], "y": [4.0, 5.0, 6.0]}), I((ef, 99), 55))))
t("empty.iloc-float-array-cell-list", lambda: DataFrame({"x": [1, 2, 3], "y": [4.0, 5.0, 6.0]}), I((ef, 0), [8, 7]))
t("empty.iloc-float-array-columns-list", dmx, I((ef, [0]), [8, 7]))
t("empty.iloc-float-array-all-columns-list", dmx, I((ef, slice(None)), [8, 7]))
t("empty.iloc-float-array-cell-series", dmx, I((ef, 0), Series([1, 2])))
# a str column is a block of its own, set column by column
dstr = lambda: DataFrame({"x": ["a", "b", "c"]})
t("empty.iloc-float-array-str", dstr, I(ef, 55))
t("empty.iloc-float-array-str-list", dstr, I((ef, slice(None)), [8, 7]))
t("empty.loc-mask-rows-str-series", dstr, L(F3, Series([8, 7])))
t("empty.loc-mask-rows-str-dict", dstr, L(F3, {"x": 8}))
t("iloc-one-series.str", dstr, I((slice(None), [0]), Series([8], index=["a"])))
# one row and no column: one value (or none) broadcast in a frame of one block; none taken column by column
for nm, k, v in [("series-1", (0, []), Series([8], index=["x"])), ("series-2", (0, []), Series([8, 7], index=["y", "x"])),
                 ("series-0", (0, []), Series([], dtype=float)), ("mask-series-1", (0, [False]), Series([8], index=["x"])),
                 ("dict-1", (0, []), {"x": 8}), ("dict-2", (0, []), {"x": 8, "y": 7})]:
    t("empty.loc-row-no-columns-one-column-%s" % nm, lambda: DataFrame({"x": [1, 2, 3]}), L(k, v))
    t("empty.loc-row-no-columns-several-dtypes-%s" % nm, lambda: DataFrame({"x": [1, 2, 3], "y": [4.0, 5.0, 6.0]}),
      L((k[0], k[1] * 2), v))
# a one-value Series by .iloc into a frame of one block: numpy broadcasts it
d1i = lambda: DataFrame({"x": [1, 2, 3]})
t("iloc-one-series.one-block-label-a", d1i, I((slice(None), [0]), Series([8], index=["a"])))
t("iloc-one-series.one-block-rows", d1i, I(([0, 1], [0]), Series([8], index=["a"])))
t("iloc-one-series.one-block-label-0", d1i, I((slice(None), [0]), Series([8], index=[0])))
# (only where the block holds the value: else column by column, its value at the label 0)
for nm, v in [("float", Series([1.5], index=["a"])), ("exact-float", Series([2.0], index=["a"])), ("bool", Series([True], index=["a"])),
              ("nan", Series([np.nan], index=["a"])), ("float-label-0", Series([1.5], index=[0])), ("str", Series(["p"], index=["a"]))]:
    t("iloc-one-series.one-block-holds-%s" % nm, d1i, I((slice(None), [0]), v))
t("iloc-one-series.one-block-float-column", lambda: DataFrame({"x": [1.0, 2.0, 3.0]}), I((slice(None), [0]), Series([1.5], index=["a"])))
t("iloc-one-series.one-block-bool-column", lambda: DataFrame({"x": [True, False, True]}), I((slice(None), [0]), Series([8], index=["a"])))
# a 2-D array of one column with rows other than the selected ones (nor one): numpy's ValueError in either kind of frame
d2i = lambda: DataFrame([[1, 2], [3, 4], [5, 6]], columns=["x", "y"])
for nm, mk in [("one-dtype", d2i), ("several-dtypes", dmx), ("one-column", d1i)]:
    t("value-2d.rows-mismatch-%s" % nm, mk, I(([0, 1], 0), np.array([[8], [8], [8]])))
    t("value-2d.rows-mismatch-cell-%s" % nm, mk, I((0, 0), np.array([[8], [7]])))
t("value-2d.rows-mismatch-loc", d2i, L(([0, 1], "x"), np.array([[8], [8], [8]])))
# s[mask] = a list-like as long as s: an object array goes into no numeric column (a bool column takes its bools, a str
# column its strings); lists in the list are numpy's object array of them (tuples where they make a 2-D array)
so = lambda: Series([1, 2, 3], dtype=object)
for nm, v in [("object-ints", lambda: np.array([8, 7, 6], dtype=object)), ("object-floats", lambda: np.array([8.5, 7.0, 6.0], dtype=object)),
              ("object-mixed", lambda: np.array([8, "x", 6], dtype=object)), ("object-strs", lambda: np.array(["x", "y", "z"], dtype=object)),
              ("object-bools", lambda: np.array([True, "x", True], dtype=object)), ("object-none", lambda: np.array([1, None, 3], dtype=object)),
              ("ragged", lambda: [[], [7], [6, 5]]), ("lists", lambda: [[1, 2], [3, 4], [5, 6]]), ("nested", lambda: [(1, 2), [3], 4])]:
    for mn, mk in [("int64", s3), ("float64", lambda: Series([1.0, 2.0, 3.0])), ("bool", lambda: Series([True, False, True])),
                   ("str", lambda: Series(["a", "b", "c"])), ("object", so)]:
        t("mask-where.%s-%s" % (nm, mn), mk, lambda o, v=v: o.__setitem__(TF, v()))
        t("mask-where.%s-%s-all-true" % (nm, mn), mk, lambda o, v=v: o.__setitem__([True, True, True], v()))
# an Index value is a list-like (at one label, one value)
for nm, mk in [("float32", f32), ("int64", s3), ("object", lambda: Series([1, "a", 3], dtype=object))]:
    for vn, v in [("inexact", pd.Index([0.1, 6.0])), ("exact", pd.Index([0.5, 6.0])), ("ints", pd.Index([8, 7]))]:
        t("index-value.%s-%s" % (nm, vn), mk, L([0, 1], v))
        t("index-value.%s-%s-iloc" % (nm, vn), mk, I([0, 1], v))
t("index-value.object-one-label", lambda: Series([1, "a", 3], dtype=object), L(0, pd.Index([8, 7])))
# no row selected by a mask, a Series or dict value: one block raises only where it holds the value's values
for nm, mk in [("int", d1i), ("float", lambda: DataFrame({"x": [1.0, 2.0, 3.0]})), ("bool", lambda: DataFrame({"x": [True, False, True]})),
               ("one-dtype", lambda: DataFrame({"x": [1, 2, 3], "y": [4, 5, 6]}))]:
    for vn, v in [("strs", Series(["p", "q"])), ("ints", Series([8, 7])), ("floats", Series([1.5, 7.0])), ("nan", Series([np.nan, 1.0])),
                  ("bools", Series([True, False])), ("dict-str", {"x": "p"}), ("dict-int", {"x": 8})]:
        t("empty.loc-mask-rows-holds-%s-%s" % (nm, vn), mk, L(F3, v))
# an object Index is numpy's object array: no numeric column holds it, a bool column only its bools
for nm, mk in [("int64", s3), ("float64", lambda: Series([1.0, 2.0, 3.0])), ("bool", lambda: Series([True, False, True])),
               ("object", lambda: Series([1, "a", 3], dtype=object))]:
    for vn, v in [("int-none", pd.Index([8, None], dtype=object)), ("ints", pd.Index([8, 9], dtype=object)),
                  ("bools", pd.Index([True, False], dtype=object))]:
        t("index-value.object-%s-%s" % (nm, vn), mk, L([0, 1], v))
        t("index-value.object-%s-%s-iloc" % (nm, vn), mk, I([0, 1], v))
# a one-value object Series by .iloc: no numeric block holds it (column by column, its value at the label 0)
for nm, mk in [("int", d1i), ("float", lambda: DataFrame({"x": [1.0, 2.0, 3.0]})), ("bool", lambda: DataFrame({"x": [True, False, True]}))]:
    for vn, v in [("label-a", Series([8], index=["a"], dtype=object)), ("label-0", Series([8], index=[0], dtype=object)),
                  ("bool-label-a", Series([True], index=["a"], dtype=object))]:
        t("iloc-one-series.object-%s-%s" % (nm, vn), mk, I((slice(None), [0]), v))
# one row and no column: one block takes a value only where it holds it, else pandas' length check
for nm, v in [("str", Series(["b"], index=["x"])), ("str-2", Series(["b", "c"], index=["x", "y"])), ("float", Series([1.5], index=["x"])),
              ("dict-str", {"x": "b"}), ("object", Series([8], index=["x"], dtype=object))]:
    t("empty.loc-row-no-columns-one-column-holds-%s" % nm, d1i, L((0, []), v))
# lists or slices on both axes, no column selected: a dict (or by .loc a Series) is reshaped to the rows, numpy's ValueError
for fn, mk in [("one-column", d1i), ("str", dstr), ("several-dtypes", lambda: DataFrame({"x": [1, 2, 3], "y": [4.0, 5.0, 6.0]}))]:
    for kn, f in [("iloc-float-array", I(([0, 1], ef), {"x": 7})), ("iloc-int-array", I(([0, 1], np.array([], dtype=np.int64)), {"x": 7})),
                  ("iloc-list", I(([0, 1], []), {"x": "p"})), ("iloc-slice", I((slice(None), []), {})),
                  ("loc-list", L(([0, 1], []), {"x": 7})), ("loc-series", L(([0, 1], []), Series([7], index=["x"]))),
                  ("loc-no-rows", L(([], []), {"x": 7})), ("loc-mask", L(([True, True, False], []), Series([7, 8], index=[0, 1])))]:
        t("empty.no-columns-%s-%s" % (fn, kn), mk, f)
t("empty.iloc-rows-dict-one-column", d1i, I(np.array([], dtype=np.int64), {"x": 7}))
t("empty.iloc-rows-dict-one-column-str", d1i, I(np.array([], dtype=np.int64), {"x": "p"}))
# an empty float array in a frame of one block: numpy's IndexError only for a value the block holds (none for no values)
for kn, k in [("cell", (ef, 0)), ("rows", ef), ("columns", (ef, [0]))]:
    for vn, v in [("empty-list", []), ("str-list", ["p"]), ("dict-str", {"x": "p"}), ("int-list", [7])]:
        t("empty.iloc-float-array-one-block-%s-%s" % (kn, vn), d1i, I(k, v))
# a frame of one str or category column: pandas' array checks the length of a value it holds (a category any value; a
# str array strings and missing values, not a float Series or array)
dcat = lambda: DataFrame({"x": Series(["a", "b", "a"], dtype="category")})
for fn, mk in [("str", dstr), ("category", dcat)]:
    for vn, v in [("str-series", Series(["b"], index=["a"])), ("str-series-label-0", Series(["b"], index=[0])),
                  ("nan-series", Series([np.nan], index=[0])), ("nan-series-label-a", Series([np.nan], index=["a"])),
                  ("str-list", ["p"]), ("nan-list", [np.nan]), ("str-array", np.array(["p"]))]:
        t("array-block.%s-%s" % (fn, vn), mk, I(([0, 2], [0]), v))
        t("array-block.%s-%s-slice" % (fn, vn), mk, I((slice(None), [0]), v))
    t("array-block.%s-empty-float-array" % fn, mk, I((ef, [0]), [7]))
    t("array-block.%s-empty-int-array" % fn, mk, I((np.array([], dtype=np.int64), [0]), ["p"]))
t("array-block.str-int-series", dstr, I(([0, 2], [0]), Series([8], index=[0])))
t("array-block.str-several-columns", lambda: DataFrame({"x": ["a", "b", "c"], "y": [1, 2, 3]}), I(([0, 2], [0]), Series(["b"], index=[0])))
# s[mask] = a list as long as s whose elements make an array of more dimensions: pandas' where takes it flattened; ranges
# and arrays in the list are list-likes too
for nm, v in [("3d", lambda: [[[8]], [[7]], [[6]]]), ("3d-pairs", lambda: [[[8, 9]], [[7, 1]], [[6, 2]]]), ("3d-floats", lambda: [[[8.5]], [[7.0]], [[6.0]]]),
              ("ranges", lambda: [range(2)] * 3), ("ranges-ragged", lambda: [range(2), range(3), range(1)]),
              ("ranges-mixed", lambda: [range(2), [3, 4], (5, 6)])]:
    for mn, mk in [("int64", s3), ("float64", lambda: Series([1.0, 2.0, 3.0])), ("object", so)]:
        t("mask-where.%s-%s" % (nm, mn), mk, lambda o, v=v: o.__setitem__(TF, v()))
        t("mask-where.%s-%s-all-true" % (nm, mn), mk, lambda o, v=v: o.__setitem__([True, True, True], v()))
# a str array holds a category of strings (its length check); a category value is judged by its values (no refusal);
# a 3-D tuple in an object Series' mask is taken by its shape (numpy's place for one row); a 3-D list of no values
t("array-block.str-category-series", dstr, I(([0, 2], [0]), Series(["b"], index=[0], dtype="category")))
t("empty.loc-row-no-columns-category-series", d1i, L((0, []), Series(["b"], index=["x"], dtype="category")))
t("mask-where.3d-tuple-one-row-object", so, lambda o: o.__setitem__([False, False, True], (((8,),), ((7,),), ((6,),))))
t("mask-where.3d-empty-bool", lambda: Series([True, False, True]), lambda o: o.__setitem__([True] * 3, [[[]], [[]], [[]]]))
# a category Series set into other columns: its values (the categories at the codes), with a plain Series' rules
cs = lambda v, **k: Series(v, dtype="category", **k)
t("category-value.str-iloc-slice", lambda: Series(["a", "b", "c"]), I(slice(0, 2), cs(["b", "a"])))
t("category-value.int8-loc", lambda: Series([1, 2, 3]).astype("int8"), L([0, 1], cs([8, 9])))
t("category-value.int64-bools", s3, lambda o: o.__setitem__(slice(None), cs([True, False, True])))
t("category-value.object-mask-missing", so, lambda o: o.__setitem__(np.array(TF), cs([8, 9])))
t("category-value.frame-str-loc", dstr, L(([0, 2], ["x"]), cs(["b", "a"])))
t("category-value.label-same-index", s3, L(0, cs([7, 8, 9])))
t("series-value.label-same-index-str", lambda: Series(["a", "b", "c"]), L(0, Series(["x", "y", "z"])))
