# concat's other axis as pandas 3.1's get_objs_combined_axis builds it (the
# distinct indexes' union or intersection, then safe_sort_index with sort=,
# objects reindexed only where their labels differ, exact object values),
# concat's dtypes for frames (np.concatenate's promotion of numpy blocks),
# groupby's min_count on every dtype path, as_index=False and its key column,
# a Series key that is the frame's own column, agg's casts, drop's labels
# (None and NaN distinct), get_dummies with dummy_na and categories that
# don't hold a value, and reset_index keeping the columns' name.
import warnings
import numpy as np
import pandas as pd
from pandas import Series, DataFrame, Index
from _cases import case

N = np.nan
C = pd.concat
K = pd.CategoricalDtype


def state(o):
    if isinstance(o, Series):
        return (o.name, o.index.tolist(), str(o.index.dtype), type(o.index).__name__, o.tolist(), str(o.dtype))
    return (o.shape, o.index.tolist(), str(o.index.dtype), type(o.index).__name__, o.columns.tolist(),
            o.columns.name, [o.iloc[:, i].tolist() for i in range(o.shape[1])], [str(t) for t in o.dtypes])


def _try(fn):
    try:
        return fn()
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


def warned(fn):
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter("always")
        out = fn()
    return out, [(w.category.__name__, str(w.message)) for w in ws]


# --- concat: the other axis ------------------------------------------------------
case("concat.object-exact", lambda: state(C([Series([2 ** 53 + 1], dtype=object), Series([0], index=[1])], axis=1)))
case("concat.object-mixed", lambda: state(C([Series([2 ** 53 + 1, "x"], dtype=object), Series([0], index=[1])], axis=1)))
case("concat.frame-object-exact", lambda: state(C([DataFrame({"a": [2 ** 53 + 1]}, dtype=object), DataFrame({"b": [0]}, index=[1])], axis=1)))
case("concat.bool-gap", lambda: state(C([Series([True]), Series([0], index=[1])], axis=1)))
case("concat.str-gap", lambda: state(C([Series(["a"]), Series([0], index=[1])], axis=1)))
case("concat.inner-bool-int", lambda: state(C([Series([1, 2], index=[True, False]), Series([3], index=[1])], axis=1, join="inner")))
case("concat.outer-bool-int", lambda: state(C([Series([1, 2], index=[True, False]), Series([3], index=[1])], axis=1)))
case("concat.inner-int-dtype", lambda: state(C([Series([1], index=[0]), Series([2], index=[1])], axis=1, join="inner")))
case("concat.inner-range", lambda: state(C([Series([1, 2, 3]), Series([3, 4])], axis=1, join="inner")))
case("concat.inner-range-int", lambda: state(C([Series([1, 2, 3]), Series([3, 4], index=[2, 0])], axis=1, join="inner")))
case("concat.inner-ranges-steps", lambda: state(C([Series(range(10), index=pd.RangeIndex(0, 20, 2)),
                                                    Series(range(5), index=pd.RangeIndex(1, 16, 3))], axis=1, join="inner")))
case("concat.inner-ranges-down", lambda: state(C([Series(range(10), index=pd.RangeIndex(18, -2, -2)),
                                                   Series(range(5), index=pd.RangeIndex(13, -2, -3))], axis=1, join="inner")))
case("concat.inner-object-int", lambda: state(C([Series([1, 2], index=Index([1, 2], dtype=object)), Series([3], index=[2])],
                                                axis=1, join="inner")))
case("concat.inner-names", lambda: [C([Series([1], index=Index([0], name="a")), Series([2], index=Index([k], name=n))],
                                      axis=1, join="inner").index.name for k, n in ((1, "a"), (0, "b"), (0, "a"))])
case("concat.outer-range", lambda: state(C([Series([1, 2, 3]), Series([3, 4])], axis=1)))
case("concat.identical-sort", lambda: (lambda s: state(C([s, s], axis=1, sort=True)))(Series([10, 20], index=[1, 0])))
case("concat.identical-nosort", lambda: (lambda s: state(C([s, s], axis=1)))(Series([10, 20], index=[1, 0])))
case("concat.equal-sort", lambda: state(C([Series([10, 20], index=[1, 0]), Series([10, 20], index=[1, 0])], axis=1, sort=True)))
case("concat.frames-equal-sort", lambda: state(C([DataFrame({"a": [1, 2]}, index=[1, 0]), DataFrame({"b": [0, 1]}, index=[1, 0])],
                                                 axis=1, sort=True)))
case("concat.mixed-sort", lambda: [C([Series([1], index=ix), Series([2], index=[0])], axis=1, sort=True).index.tolist()
                                   for ix in (["a"], [N])])
case("concat.mixed-sort-2", lambda: state(C([Series([1, 2], index=["b", 2]), Series([3, 4], index=[1, "a"])], axis=1, sort=True)))
case("concat.mixed-inner-sort", lambda: state(C([Series([1, 2], index=["b", 2]), Series([3, 4], index=[2, "b"])], axis=1,
                                                sort=True, join="inner")))
case("concat.mixed-inner", lambda: state(C([Series([1, 2], index=["b", 2]), Series([3, 4], index=[2, "b"])], axis=1, join="inner")))
case("concat.nan-sort", lambda: C([Series([1, 2], index=[N, 1.0]), Series([2], index=[0.5])], axis=1, sort=True).index.tolist())
case("concat.range-sort", lambda: state(C([Series([1, 2], index=[2, 1]), Series([3, 4])], axis=1, sort=True)))
case("concat.repeated-series", lambda: state(C([Series([1, 2], index=[0, 0]), Series([3], index=[1])], axis=1)))
case("concat.repeated-series-inner", lambda: state(C([Series([1, 2], index=[0, 0]), Series([3], index=[0])], axis=1, join="inner")))
case("concat.repeated-frame", lambda: state(C([DataFrame({"a": [1, 2]}, index=[0, 0]), DataFrame({"b": [3]}, index=[1])], axis=1)))
case("concat.repeated-frame-equal", lambda: state(C([DataFrame({"a": [1, 2]}, index=[0, 0]), DataFrame({"b": [3, 4]}, index=[0, 0])],
                                                    axis=1)))
case("concat.repeated-columns", lambda: state(C([DataFrame([[1, 2]], columns=["a", "a"]), DataFrame({"b": [1]})])))
case("concat.repeated-columns-equal", lambda: state(C([DataFrame([[1, 2]], columns=["a", "a"]), DataFrame([[3, 4]], columns=["a", "a"])])))
case("concat.rows-sort-equal", lambda: state(C([DataFrame({"b": [1], "a": [2]}), DataFrame({"b": [1], "a": [2]})], sort=True)))
case("concat.rows-sort-mixed", lambda: C([DataFrame({"b": [1], 1: [2]}), DataFrame({"a": [1]})], sort=True).columns.tolist())
case("concat.rows-inner", lambda: C([DataFrame({"b": [1], "a": [2]}), DataFrame({"a": [1], "b": [3]})], join="inner").columns.tolist())
case("concat.rows-inner-sort", lambda: C([DataFrame({"b": [1], "a": [2]}), DataFrame({"a": [1], "b": [3]})], join="inner",
                                         sort=True).columns.tolist())
case("concat.rows-inner-dtype", lambda: str(C([DataFrame({0: [1]}), DataFrame({1: [1]})], join="inner").columns.dtype))
case("concat.empty-frame", lambda: state(C([DataFrame({"a": [1, 2]}), DataFrame()])))
case("concat.empty-frame-columns", lambda: state(C([DataFrame({"a": [1, 2]}), DataFrame()], axis=1)))
case("concat.empty-frame-inner", lambda: C([DataFrame({"a": [1, 2]}), DataFrame()], join="inner").shape)
case("concat.empty-frame-index", lambda: C([DataFrame({"a": [1, 2]}), DataFrame(index=[5])]).index.tolist())
case("concat.empty-frames", lambda: C([DataFrame(), DataFrame()]).shape)
case("concat.datetime-default-sort", lambda: warned(lambda: state(C([Series([1], index=pd.to_datetime(["2020-01-02"])),
                                                                     Series([2], index=pd.to_datetime(["2020-01-01"]))], axis=1))))
case("concat.datetime-sorted-already", lambda: warned(lambda: state(C([Series([1], index=pd.to_datetime(["2020-01-01"])),
                                                                       Series([2], index=pd.to_datetime(["2020-01-02"]))], axis=1))))

# --- concat: frames' dtypes --------------------------------------------------------
_vals = {"i64": Series([1]), "i8": Series([1]).astype("int8"), "u8": Series([1]).astype("uint8"), "f64": Series([1.5]),
         "f32": Series([1.5]).astype("float32"), "b": Series([True]), "o": Series(["a"], dtype=object), "s": Series(["a"])}
for _a in _vals:
    for _b in _vals:
        if _a != _b:
            case("concat.dtype.%s-%s" % (_a, _b), lambda x=_vals[_a], y=_vals[_b]: [
                (str(r.dtype), r.tolist()) for r in (C([x, y]), C([DataFrame({"x": x}), DataFrame({"x": y})])["x"],
                                                     C([DataFrame({"x": x}), DataFrame({"x": y}), DataFrame({"z": [1]})])["x"],
                                                     C([DataFrame({"x": x}), DataFrame({"x": y.iloc[:0]})])["x"])])
case("concat.dtype.gap-no-rows", lambda: [str(C([DataFrame({"x": v}), DataFrame({"y": []})])["x"].dtype) for v in ([1], [True], [1.5])])

# --- groupby: min_count ------------------------------------------------------------
_cols = {"i64": Series([1, 2, 3]), "i8": Series([1, 2, 3]).astype("int8"), "u8": Series([1, 2, 3]).astype("uint8"),
         "b": Series([True, False, True]), "f64": Series([1.5, N, 3.0]), "f64-full": Series([1.5, 2.5, 3.0]),
         "f32": Series([1.5, 2.5, 3.0]).astype("float32"), "f32-nan": Series([1.5, N, 3.0]).astype("float32"),
         "s": Series(["a", "b", N]), "o-mixed": Series([1, "x", 2], dtype=object), "o-int": Series([1, 2, 3], dtype=object)}
for _name, _s in _cols.items():
    for _keys in ([0, 0, 1], [1, 0, 1], [0, 1, 0]):
        case("groupby.min_count.%s.%s" % (_name, "".join(map(str, _keys))), lambda s=_s, k=_keys: [
            (str(r.dtype), r.tolist()) for r in (s.groupby(k).sum(min_count=m) for m in (0, 1, 2, 3, -1))])
case("groupby.min_count.frame", lambda: state(DataFrame({"k": [0, 0, 1], "a": Series([1, 2, 3], dtype=object), "b": [1, 2, 3],
                                                         "c": [1.0, 2, 3], "s": ["a", "b", "c"],
                                                         "d": Series([1.0, 2, 3]).astype("float32")}).groupby("k").sum(min_count=2)))
case("groupby.min_count.datetime", lambda: Series(pd.to_datetime(["2020-01-01", "2020-01-02"])).groupby([0, 0]).sum(min_count=2))
for _vals2 in ([1, 2, 3], [1.5, 2, 3], [1, N, 3], [N, N, 3], ["a", "b", N], [True, False, True]):
    case("groupby.object.%s" % ",".join(map(str, _vals2)), lambda v=_vals2: [
        (op, k, (lambda r: (str(r.dtype), r.tolist()))(getattr(Series(v, dtype=object).groupby(k), op)()))
        for op in ("sum", "min", "max", "count") for k in ([0, 0, 1], [0, 1, 1])])
case("groupby.object.mixed-errors", lambda: [_try(lambda op=op: getattr(Series([1, "x", N], dtype=object).groupby([0, 0, 1]), op)()
                                                  .tolist()) for op in ("sum", "min", "max")])

# --- groupby: the key ----------------------------------------------------------------
_d = DataFrame({"k": [1, 1, 2], "v": [1, 2, 3]})
case("groupby.series-key.as_index-false", lambda: state(_d.groupby(_d.k, as_index=False).sum()))
case("groupby.series-key.minimal", lambda: (lambda d: d.groupby(d.k, as_index=False).sum().iloc[0].tolist())(DataFrame({"k": [1, 1]})))
case("groupby.series-key", lambda: state(_d.groupby(_d.k).sum()))
case("groupby.series-key.getitem", lambda: state(_d.groupby(_d["k"], as_index=False).mean()))
case("groupby.series-key.copy", lambda: state(_d.groupby(_d.k.copy(), as_index=False).sum()))
case("groupby.series-key.copy-index", lambda: state(_d.groupby(_d.k.copy()).sum()))
case("groupby.series-key.derived", lambda: state(_d.groupby(_d.k + 0, as_index=False).sum()))
case("groupby.series-key.renamed", lambda: state(_d.groupby(_d.k.rename("z"), as_index=False).sum()))
case("groupby.series-key.new-same-name", lambda: state(_d.groupby(Series([0, 0, 1], name="k"), as_index=False).sum()))
case("groupby.series-key.new-name", lambda: state(_d.groupby(Series([0, 0, 1], name="q"), as_index=False).sum()))
case("groupby.series-key.unnamed", lambda: state(_d.groupby(Series([0, 0, 1]), as_index=False).sum()))
case("groupby.array-key", lambda: state(_d.groupby(np.array([0, 0, 1]), as_index=False).sum()))
for _op in ("size", "count", "std", "agg-sum", "agg-func"):
    case("groupby.series-key.%s" % _op, lambda op=_op: state(
        _d.groupby(_d.k, as_index=False).agg("sum") if op == "agg-sum" else
        _d.groupby(_d.k, as_index=False).agg(lambda x: x.sum()) if op == "agg-func" else
        getattr(_d.groupby(_d.k, as_index=False), op)()))
case("groupby.series-key.select", lambda: [state(_d.groupby(_d.k, as_index=False)[c].sum()) for c in ("v", ["v"], ["k", "v"])])
case("groupby.label-key.select-key", lambda: state(_d.groupby("k", as_index=False)[["k", "v"]].sum()))
case("groupby.series-key.select-key", lambda: state(_d.groupby(_d.k)[["k", "v"]].sum()))
for _op in ("size", "sum", "count", "mean", "min", "std", "median"):
    case("groupby.as_index-false.%s" % _op, lambda op=_op: [
        state(getattr(_d.groupby("k", as_index=False)["v"], op)()), state(getattr(_d.groupby("k", as_index=False)["k"], op)()),
        state(getattr(_d.groupby(_d.k, as_index=False)["k"], op)())])
case("groupby.as_index-false.agg-size", lambda: [state(_d.groupby("k", as_index=False)["v"].agg("size")),
                                                 state(_d.groupby("k", as_index=False).agg("size"))])
case("groupby.agg-size", lambda: [state(_d.groupby("k")["v"].agg("size")), state(_d.groupby("k").agg("size"))])
case("groupby.size-minimal", lambda: DataFrame({"k": [0], "v": [2]}).groupby("k", as_index=False)["v"].size().columns.tolist())
case("groupby.size-named-column", lambda: state(DataFrame({"k": [1, 1, 2], "size": [1, 2, 3]}).groupby("k", as_index=False).size()))
case("groupby.size-key-named-size", lambda: state(DataFrame({"size": [1, 1, 2], "v": [1, 2, 3]}).groupby("size", as_index=False).size()))
case("groupby.level-unnamed", lambda: state(DataFrame({"v": [1, 2, 3]}, index=[1, 1, 2]).groupby(level=0, as_index=False).sum()))
case("groupby.level-named", lambda: state(DataFrame({"v": [1, 2, 3]}, index=Index([1, 1, 2], name="k"))
                                          .groupby(level=0, as_index=False).sum()))
case("groupby.index-name", lambda: state(DataFrame({"v": [1, 2, 3]}, index=Index([1, 1, 2], name="k")).groupby("k", as_index=False).sum()))
case("groupby.ambiguous", lambda: DataFrame({"k": [1]}, index=Index([0], name="k")).groupby("k").size().tolist())
case("groupby.ambiguous-2", lambda: DataFrame({"v": [1, 2, 3]}, index=Index([1, 1, 2], name="v")).groupby("v", as_index=False).sum())

# --- groupby: agg's casts ------------------------------------------------------------
for _dt in ("int8", "int16", "int32", "float32", "float64", "bool"):
    case("groupby.agg-cast.%s" % _dt, lambda dt=_dt: [
        (lambda r: (str(r.dtype), r.tolist()))(Series([1, 2, 3]).astype(dt).groupby([0, 0, 1]).agg(f))
        for f in (lambda x: x.sum(), lambda x: x.sum() * 100, lambda x: -1, lambda x: x.mean(), lambda x: x.mean() / 3,
                  lambda x: x.iloc[0], lambda x: np.nan, lambda x: "a")])
case("groupby.agg-cast.minimal", lambda: str(Series([1]).astype("int8").groupby([0]).agg(lambda x: x.sum()).dtype))
case("groupby.agg-cast.frame", lambda: state(DataFrame({"k": [0, 0, 1], "a": Series([1, 2, 3]).astype("int8")}).groupby("k")
                                             .agg(lambda x: x.sum())))

# --- drop ------------------------------------------------------------------------------
case("drop.nan-none", lambda: DataFrame([[1]], columns=[N]).drop(columns=[None], errors="ignore").shape)
case("drop.none-nan", lambda: DataFrame([[1]], columns=[None]).drop(columns=[N]).shape)
for _ix in ([None, 1], [N, 1], [None, N, 1], [None], [None, None], [N, "a"], [None, "a"], ["a", None, N]):
    for _dt in (None, object):
        case("drop.%s.%s" % (_ix, _dt), lambda ix=_ix, dt=_dt: [
            _try(lambda lab=lab: (str(Index(ix, dtype=dt).dtype), Series(range(len(ix)), index=Index(ix, dtype=dt))
                                  .drop(lab).index.tolist()))
            for lab in (N, [None], [N], [None, 1], [N, "a"], pd.NaT)])
case("drop.object-equal", lambda: [_try(lambda ix=ix, lab=lab: Series(range(len(ix)), index=Index(ix, dtype=object)).drop(lab)
                                        .index.tolist())
                                   for ix, lab in (([None, 1], [N, 1]), ([N, 1], [None, 1]), ([None, "a"], [None, "a"]),
                                                   ([1, "a"], [1, "a"]), ([None, True], [N, True]), ([N, None], [None, N]))])
case("drop.repeated-messages", lambda: [_try(lambda lab=lab: Series(range(3), index=["a", "a", "b"]).drop(lab))
                                        for lab in ("c", ["c", "d"], 1, [1.5], list(range(30)))])

# --- get_dummies -------------------------------------------------------------------------
case("dummies.category-foreign-bool", lambda: warned(lambda: pd.get_dummies(Series([True], dtype=K([0, 1])), prefix="k",
                                                                            dummy_na=True).iloc[0].tolist()))
case("dummies.int-dummy_na", lambda: pd.get_dummies(Series([0]), prefix="q", dummy_na=True).columns.tolist())
for _k, _s in (("i64", Series([0, 2])), ("i8", Series([0, 2]).astype("int8")), ("u8", Series([0, 2]).astype("uint8")),
               ("b", Series([True, False])), ("f64", Series([0.5, 1.0])), ("cat", Series([0, 2], dtype="category")),
               ("o", Series([1, "a"], dtype=object)), ("s", Series(["a", N])), ("in", Series([0, N]))):
    case("dummies.labels.%s" % _k, lambda s=_s: [
        (lambda d: (d.columns.tolist(), d.iloc[0].tolist()))(pd.get_dummies(s, prefix="q", dummy_na=na)) for na in (False, True)]
        + [pd.get_dummies(DataFrame({"x": s}), columns=["x"], dummy_na=True, drop_first=df).columns.tolist() for df in (False, True)])
case("category.foreign-values", lambda: [warned(lambda f=f: f().tolist()) for f in (
    lambda: Series([True, 1, "x"], dtype=K([0, 1])), lambda: Series([5], dtype=K([0, 1])), lambda: Series([True], dtype=K([1, "a"])),
    lambda: Series([1.0, 0], dtype=K([0, 1])), lambda: Series([1], dtype=K([True, False])), lambda: Series(["a", N], dtype=K(["a"])),
    lambda: Series([0, 1]).astype(K([0])), lambda: pd.Categorical([True], categories=[0, 1]),
    lambda: Series(["a", "b"], dtype="category").astype(K(["a"])), lambda: Series([True, False], dtype="category").astype(K([0, 1])))])

# --- reset_index and the columns' name ---------------------------------------------------
case("reset_index.columns-name", lambda: DataFrame({"x": [1]}, columns=Index(["x"], name="c")).reset_index().columns.name)
case("reset_index.columns-name-drop", lambda: DataFrame({"x": [1]}, columns=Index(["x"], name="c")).reset_index(drop=True).columns.name)
case("reset_index.range-columns", lambda: state(DataFrame([[1]], columns=pd.RangeIndex(1, name="r")).reset_index()))
case("reset_index.repr", lambda: DataFrame({"x": [1]}, columns=Index(["x"], name="c"), index=Index([5], name="i")).reset_index())
case("frame.columns-index-kept", lambda: [DataFrame({"x": [1], "y": [2]}, columns=Index(["y", "z"], name="c")).columns.name,
                                          DataFrame(columns=Index(["x"], name="c")).columns.name,
                                          str(DataFrame({"x": [1]}, columns=Index(["x"], dtype=object)).columns.dtype)])

# --- review cases ------------------------------------------------------------------------
case("review.inner-incomparable", lambda: state(C([Series([1], index=pd.to_datetime(["2020-01-02"])), Series([2], index=["2020-01-02"])],
                                                  axis=1, join="inner")))
case("review.outer-incomparable", lambda: C([Series([1], index=pd.to_datetime(["2020-01-02"])), Series([2], index=["2020-01-02"])],
                                            axis=1).index.tolist())
_ma = Series([1, 2, 3], index=Index([None, N, pd.NaT], dtype=object))
_mb = Series([1, 2, 3, 4], index=Index([N, None, pd.NaT, 0], dtype=object))
case("review.missing-labels-outer", lambda: (lambda r: (r.index.tolist(), [r.iloc[:, j].tolist() for j in (0, 1)]))(C([_ma, _mb], axis=1)))
case("review.missing-labels-inner", lambda: (lambda r: (r.index.tolist(), [r.iloc[:, j].tolist() for j in (0, 1)]))(
    C([_ma, _mb], axis=1, join="inner")))
case("review.range-strides", lambda: state(C([Series([1, 2], index=pd.RangeIndex(0, 2000000014, 1000000007)),
                                              Series([1, 2], index=pd.RangeIndex(2, 2000000020, 1000000009))], axis=1, join="inner")))
case("review.range-mixed-signs", lambda: C([Series(range(7), index=pd.RangeIndex(-5, 30, 5)),
                                            Series(range(6), index=pd.RangeIndex(30, -6, -6))], axis=1, join="inner").index)
case("review.frame-series-repeated", lambda: C([DataFrame({"a": [1]}, index=[1]), Series([2, 3], index=[0, 0])], axis=1))
case("review.frame-series-repeated-inner", lambda: C([DataFrame({"a": [1]}, index=[0]), Series([2, 3], index=[0, 0])], axis=1, join="inner"))


def _gb(how):
    d = DataFrame({"k": [1, 1, 2], "v": [10, 20, 30]})
    if how == "loc":
        k = d.loc[:, "k"]
    elif how == "iloc":
        k = d.iloc[:, 0]
    elif how == "loc-rows":
        k = d.loc[[0, 1, 2], "k"]
    else:
        k = d["k"]
        if how == "set-key":
            k.iloc[0] = 2
        elif how == "set-key-same":
            k.iloc[0] = 1
        elif how == "replace-column":
            d["k"] = [5, 5, 5]
    return state(d.groupby(k, as_index=False).sum())


for _how in ("loc", "iloc", "loc-rows", "set-key", "set-key-same", "replace-column"):
    case("review.groupby-key.%s" % _how, lambda how=_how: _gb(how))
case("review.drop-repeated", lambda: [_try(lambda lab=lab: Series(range(3), index=[1, 1, 2]).drop(lab).tolist())
                                      for lab in ([True, 2], True, [1.0])])
case("review.drop-bool-index", lambda: [_try(lambda ix=ix: Series(range(3), index=ix).drop([1]).tolist())
                                        for ix in ([True, True, False], [True, False, None])])
case("review.drop-missing", lambda: [_try(lambda ix=ix, lab=lab: Series(range(len(ix)), index=Index(ix, dtype=object)).drop(lab)
                                          .index.tolist())
                                     for ix, lab in (([None, N, pd.NaT], [N, pd.NaT]), ([None, N, pd.NaT], [None, pd.NaT]),
                                                     ([None, N, 1], [N, pd.NaT]), ([None, N, pd.NaT, pd.NaT], [N, pd.NaT]),
                                                     ([None, N, pd.NaT], pd.NaT), ([None, N, N], [N]), ([None, None, N], [None]))])
case("review.drop-ignore", lambda: [_try(lambda ix=ix, lab=lab: Series(range(3), index=ix).drop(lab, errors="ignore").index.tolist())
                                    for ix in ([N, N, 1.0], [1, 1, 2], [True, True, False], ["a", "a", N], [N, None, None])
                                    for lab in ([None], [pd.NaT], [True], [1], [N], ["a", None], [N, pd.NaT])])

# --- second review's cases ------------------------------------------------------------------
case("review2.min_count-wraps", lambda: [Series([2 ** 52, 1] + [2 ** 52] * 2047).groupby([0, 1] + [0] * 2047).sum(min_count=m).tolist()
                                         for m in (0, 2)])
case("review2.drop-index-target", lambda: [Series(range(3), index=Index([None, N, pd.NaT], dtype=object)).drop(lab).index.tolist()
                                           for lab in (Index([N, pd.NaT], dtype=object), [N, pd.NaT])])
case("review2.category-object-source", lambda: [warned(lambda f=f: f()) for f in (
    lambda: pd.get_dummies(Series([1], dtype=object).astype(K([True, False])), prefix="q", dummy_na=True).iloc[0].tolist(),
    lambda: Series([1, "x"], dtype=object).astype(K([True, False])).tolist(),
    lambda: Series([1]).astype(K([True, False])).tolist())])


def _gb2(how):
    d = DataFrame({"k": [1, 1, 2], "v": [10, 20, 30]})
    if how == "iloc-all":
        k = d.k.iloc[:]
    elif how == "slice-all":
        k = d.k[:]
    elif how == "take-all":
        k = d.k.iloc[[0, 1, 2]]
    else:
        k = d.k
        try:
            k.iloc[10] = 2
        except IndexError:
            pass
    return state(d.groupby(k, as_index=False).sum())


for _how in ("iloc-all", "slice-all", "take-all", "failed-set"):
    case("review2.groupby-key.%s" % _how, lambda how=_how: _gb2(how))
case("review2.agg-no-groups", lambda: [(lambda r: (str(r.dtype), r.tolist()))(Series([1, 2]).astype(dt).groupby([N, N]).agg(lambda s: s.sum()))
                                       for dt in ("int8", "float32", "int64", "bool")])

# --- third review --------------------------------------------------------------
# drop: NaT is no missing value of a str Index, so with strings the targets are an object Index
case("review3.drop-nat-str", lambda: [_try(lambda f=f: (lambda r: (r.tolist(), r.index.tolist()))(f())) for f in (
    lambda: Series([10, 20, 30, 40], index=Index([None, N, pd.NaT, "x"], dtype=object)).drop([pd.NaT, "x"]),
    lambda: Series([10, 20, 30, 40], index=Index([None, N, pd.NaT, "x"], dtype=object)).drop([pd.NaT, None, "x"]),
    lambda: Series([10, 20, 30, 40], index=Index([None, N, pd.NaT, "x"], dtype=object)).drop([None, "x"]),
    lambda: Series([1, 2], index=["x", N]).drop([pd.NaT, "x"]),
    lambda: DataFrame([[1, 2, 3]], columns=Index(["x", None, pd.NaT], dtype=object)).drop(columns=[pd.NaT, "x"]).T[0])])

# groupby: a key sharing the frame column's values in pandas (a shallow copy, all the rows in order, not a list of
# labels) leaves the column out; a set copy or a reindexed one doesn't
_M = [True, True, True]
_GB3 = {
    "copy-shallow": lambda d: (d.k.copy(deep=False), d), "copy-deep": lambda d: (d.k.copy(), d),
    "loc-mask": lambda d: (d.loc[_M, "k"], d), "loc-array-mask": lambda d: (d.loc[np.array(_M), "k"], d),
    "loc-series-mask": lambda d: (d.loc[Series(_M), "k"], d), "iloc-mask": lambda d: (d.iloc[_M, 0], d),
    "iloc-list": lambda d: (d.iloc[[0, 1, 2], 0], d), "loc-labels": lambda d: (d.loc[[0, 1, 2], "k"], d),
    "series-labels": lambda d: (d.k[[0, 1, 2]], d), "series-loc-labels": lambda d: (d.k.loc[[0, 1, 2]], d),
    "series-take": lambda d: (d.k.take([0, 1, 2]), d), "astype-same": lambda d: (d.k.astype("int64"), d),
    "astype-float": lambda d: (d.k.astype("float64"), d), "rename": lambda d: (d.k.rename("k"), d),
    "head": lambda d: (d.k.head(3), d), "frame-mask": lambda d: (d[_M].k, d), "frame-slice": lambda d: (d[:].k, d),
    "frame-columns": lambda d: (d[["k", "v"]]["k"], d), "frame-copy-shallow": lambda d: (d.k, d.copy(deep=False)),
    "frame-copy-deep": lambda d: (d.k, d.copy()), "frame-loc-labels": lambda d: (d.loc[[0, 1, 2]].k, d),
}


def _gb3(how):
    d = DataFrame({"k": [1, 1, 2], "v": [10, 20, 30]})
    if how == "view-set":
        d2 = d[_M]
        d2.loc[0, "k"] = 2
        k, obj = d2.k, d
    elif how == "frame-set":
        k = d[_M].k
        d.loc[0, "k"] = 2
        obj = d
    else:
        k, obj = _GB3[how](d)
    return state(obj.groupby(k, as_index=False).sum())


for _how in list(_GB3) + ["view-set", "frame-set"]:
    case("review3.groupby-key.%s" % _how, lambda how=_how: _gb3(how))

# categories: bools never meet numbers (pandas' get_indexer), a list's missing values dropped first; a category
# column recodes through its categories (equal ones keep the codes, an equal dtype the column)
case("review3.dummies-recode", lambda: [warned(lambda f=f: pd.get_dummies(f(), prefix="q", dummy_na=True).values.tolist()) for f in (
    lambda: Series([True], dtype="category").astype(K([0, 1])), lambda: Series([N, True], dtype=K([0, 1])))])
case("review3.category-recode", lambda: [warned(lambda f=f: (lambda r: (r.tolist(), r.cat.categories.tolist(), r.cat.codes.tolist()))(f()))
                                         for f in (
    lambda: Series([True, False, 1.0, 0], dtype=K([0, 1])), lambda: Series([True], dtype="category").astype(K([1, 0])),
    lambda: Series([1.0, 0.0], dtype="category").astype(K([0, 1])), lambda: Series(["1", 1], dtype="category").astype(K([1, "1"])),
    lambda: Series([1, 0], dtype=K([True, False])), lambda: Series([True, False], dtype="category").astype(K([1, 0])),
    lambda: Series([0, 1], dtype="category").astype(K([False, True])), lambda: Series([1, N], dtype="category").astype(K([True, False])),
    lambda: Series([True, "a"], dtype="category").astype(K([1, "a"])), lambda: Series([2, 1], dtype="category").astype(K([2, 1])),
    lambda: Series(["b", "a", None], dtype="category").astype(K(["a", "c"], ordered=True)),
    lambda: Series([True, N, False], dtype=K([0, 1])), lambda: Series([None, True], dtype=K([0, 1])),
    lambda: Series(pd.Categorical([N, True], categories=[0, 1])))])

# concat: a DatetimeIndex looks up an object target of times, NaT and missing values as times (each missing value
# NaT), of strings and missing values parsed, else as objects; a union of such object labels is a DatetimeIndex
_T = pd.Timestamp("2020-01-01")
case("review3.concat-nat-none", lambda: [state(C(p, axis=1)) for p in (
    [Series([10], index=pd.DatetimeIndex([pd.NaT])), Series([20], index=Index([None], dtype=object))],
    [Series([20], index=Index([None], dtype=object)), Series([10], index=pd.DatetimeIndex([pd.NaT]))],
    [Series([10], index=pd.DatetimeIndex([pd.NaT])), Series([30], index=Index([N], dtype=object))])])
case("review3.datetime-object-target", lambda: [
    Series(Series([10, 11], index=pd.DatetimeIndex([_T, pd.NaT])), index=Index(lab, dtype=object)).tolist() for lab in (
        [None], [N], [pd.NaT], [pd.NaT, N], [None, None], [_T, None], [_T, N], [_T, "2020-01-01"], [None, "2020-01-01"],
        [N, None], [pd.NaT, None, N], [pd.NaT, "x"], [_T, 1], [None, pd.NaT, _T], ["2020-01-01", "x"])])
_UNIONS = (([pd.NaT], [None]), ([_T], [None]), ([pd.NaT], [N]), ([pd.NaT], ["x"]), ([_T], [pd.NaT]), ([None], [N]))


def _union3(a, b):
    # (not the index's dtype: pandas' unit for labels that are all NaT is seconds, Sagebrush's always microseconds)
    x, y = Series([1], index=Index(a, dtype=object)), Series([2], index=Index(b, dtype=object))
    return [(lambda st: st[:2] + st[3:])(state(r)) for r in (C([x, y], axis=1), DataFrame({"a": x, "b": y}))]


case("review3.object-union-times", lambda: [_union3(a, b) for a, b in _UNIONS])

# concat's other axis: a union with no new labels keeps the first's distinct labels as they are (no inference again);
# a DatetimeIndex equals an object Index of the same times (missing values NaT), so their intersection is the
# DatetimeIndex and neither is reindexed
_UNIONS4 = (([pd.NaT, None], [None]), ([pd.NaT, None], [pd.NaT]), ([_T, None], [None]), ([None], [_T]),
            ([pd.NaT, None], [_T]), ([pd.NaT, None], [None, _T]))


def _union4(a, b):
    # (as _union3, of labels of any length)
    x, y = Series(range(len(a)), index=Index(a, dtype=object)), Series(range(len(b)), index=Index(b, dtype=object))
    return [(lambda st: st[:2] + st[3:])(state(r)) for r in (C([x, y], axis=1), DataFrame({"a": x, "b": y}))]


case("review4.object-union-no-new", lambda: [_union4(a, b) for a, b in _UNIONS4])
case("review4.concat-nat-none-frames", lambda: state(C([DataFrame({"x": [10, 11]}, index=Index([pd.NaT, None], dtype=object)),
                                                        DataFrame({"y": [20]}, index=Index([None], dtype=object))], axis=1)))
case("review4.concat-datetime-equals-object", lambda: [
    state(C([Series([10, 11], index=pd.DatetimeIndex([_T, pd.NaT])), Series([20, 21], index=Index([_T, x], dtype=object))],
            axis=1, join=j, sort=s)) for x in (None, N) for j in ("inner", "outer") for s in (True, False)])

# drop: a repeated axis takes an Index target as an object array its missing-label check infers again; its isin
# matches a datetime index's NaT with any missing label among times; a list mixing bools and numbers is numbers
# (pandas' numpy array), which a unique bool axis never holds
_D4_IDX = (["x", "x", N], ["x", "y", N], Index(["x", "x", None], dtype=object), Index(["x", "x", pd.NaT], dtype=object),
           pd.DatetimeIndex(["2020-01-01", "2020-01-01", None]), [1.0, 1.0, N])
_D4_LAB = (Index([None, "x"], dtype=object), Index([N, "x"], dtype=object), Index([pd.NaT, "x"], dtype=object),
           Index([None], dtype=object), Index([None, 1.0], dtype=object), Index([None, _T], dtype=object), [None, "x"])
case("review4.drop-typed-repeated", lambda: [[_try(lambda: state(Series([10, 20, 30], index=ix).drop(lab, errors=e)))
                                              for lab in _D4_LAB for e in ("raise", "ignore")] for ix in _D4_IDX])
case("review4.drop-bools-numbers", lambda: [[_try(lambda: state(Series(list(range(len(ix))), index=ix).drop(lab, errors=e)))
                                             for lab in ([0.0, True], [True, 0.0], [0, True], [True, 1], [True, N],
                                                         [np.True_, 0.0], [False, 1.5], [True, 2], Index([0.0, True], dtype=object))
                                             for e in ("raise", "ignore")]
                                            for ix in ([False, True], [False, True, True], [0, 1, 2], [0, 1, 1], [0.0, 1.5, 1.0])])

# categories: a str source parses against datetime categories all at once (one string that isn't a time leaves
# every value out, with pandas' warning)
case("review4.datetime-categories-str", lambda: [warned(lambda v=v: (lambda c: (c.cat.codes.tolist(),
                                                                                 pd.get_dummies(c, dummy_na=True).values.tolist()))(
    Series(v).astype(K(pd.DatetimeIndex(["2020-01-01"]))))) for v in (["2020-01-01", "bad"], ["2020-01-01", None], ["2020-01-01"])])


# groupby: a Series of a frame's column is a view of it where pandas shares the values (Series(s) without a copy or
# a dtype change, take or iloc of the positions 0, 1, ... as given), not after negative positions or a setting
# into the frame
def _gb4(mk):
    d = DataFrame({"k": [1, 1, 2], "v": [10, 20, 30]})
    return state(d.groupby(mk(d), as_index=False).sum())


def _set4(how):
    def mk(d):
        k = d.k
        how(d)
        return k
    return mk


_GB4 = {
    "series-copy-false": lambda d: Series(d.k, copy=False), "series": lambda d: Series(d.k),
    "series-copy-true": lambda d: Series(d.k, copy=True), "series-int64": lambda d: Series(d.k, dtype="int64"),
    "series-float": lambda d: Series(d.k, dtype="float64"), "series-index": lambda d: Series(d.k, index=[0, 1, 2]),
    "iloc-negative": lambda d: d.iloc[[-3, -2, -1], 0], "iloc-mixed": lambda d: d.iloc[[0, 1, -1], 0],
    "iloc-in-order": lambda d: d.iloc[[0, 1, 2], 0], "series-iloc-negative": lambda d: d.k.iloc[[-3, -2, -1]],
    "series-take-negative": lambda d: d.k.take([-3, -2, -1]), "frame-iloc-negative": lambda d: d.iloc[[-3, -2, -1]].k,
    "frame-take-negative": lambda d: d.take([-3, -2, -1]).k, "frame-take": lambda d: d.take([0, 1, 2]).k,
    "set-same-loc": _set4(lambda d: d.loc.__setitem__((0, "k"), 1)), "set-same-iloc": _set4(lambda d: d.iloc.__setitem__((0, 0), 1)),
    "set-other-column": _set4(lambda d: d.loc.__setitem__((0, "v"), 10)),
}
for _how in _GB4:
    case("review4.groupby-key.%s" % _how, lambda how=_how: _gb4(_GB4[how]))

# concat's other axis: a DatetimeIndex never equals object labels that are all NaT or missing (pandas leaves them
# objects), so a repeated axis on either side raises as pandas does (InvalidIndexError between frames, ValueError
# between Series)
_C5 = [(ov, dv) for ov in ([pd.NaT, None], [None, pd.NaT], [pd.NaT], [None]) for dv in ([pd.NaT, pd.NaT], [pd.NaT])]


def _concat5(ov, dv, j, frames):
    a = DataFrame({"x": list(range(len(ov)))}, index=Index(ov, dtype=object))
    b = DataFrame({"y": list(range(10, 10 + len(dv)))}, index=pd.DatetimeIndex(dv))
    if not frames:
        a, b = a.x, b.y
    # (not the index's dtype: pandas' unit for labels that are all NaT is seconds, Sagebrush's always microseconds)
    return [_try(lambda o=o: (lambda st: st[:2] + st[3:])(state(C(o, axis=1, join=j, sort=False)))) for o in ([a, b], [b, a])]


case("review5.concat-datetime-all-missing-object", lambda: [_concat5(ov, dv, j, f) for ov, dv in _C5
                                                            for j in ("inner", "outer") for f in (True, False)])

# drop: a list with an int beyond int64 and uint64 is an object array to numpy, where bools stay bools (and match a
# bool axis); a complex one is numbers, which a unique bool axis never holds
case("review5.drop-bools-object-array", lambda: [[_try(lambda: state(Series(list(range(len(ix))), index=ix).drop(lab, errors="ignore")))
                                                  for lab in ([np.float32(0), True, 10 ** 20], [0, True, -2 ** 63 - 1], [0, True, 2 ** 64],
                                                              [0, True, 2 ** 63], [0, True, 1j], [True, 0.5j])]
                                                 for ix in ([False, True], [False, True, False], [0, 1], [0.0, 1.0])])


# groupby: setting no row (labels or an array giving none, or an empty slice) leaves a column of a frame of several
# blocks as it is, so a key that is a view of it stays one (pandas' null setter); a list by .iloc, a mask of all
# False, a slice with other bounds, or a frame of one block that holds the value, copy it
def _gb5(how, dt="int8", extra=False):
    d = DataFrame({"k": [1, 1, 2], "v": [10, 20, 30]})
    if dt:
        d["k"] = d["k"].astype(dt)
    if extra:
        d["w"] = [0.5, 1.5, 2.5]
    k = d.k
    how(d)
    return state(d.groupby(k, as_index=False).sum())


_L = lambda key, v=1: lambda d: d.loc.__setitem__(key, v)  # noqa: E731
_I = lambda key, v=1: lambda d: d.iloc.__setitem__(key, v)  # noqa: E731
_GB5 = {
    "loc-list": (_L(([], "k")),), "loc-list-one-block": (_L(([], "k")), None), "loc-list-float": (_L(([], "k"), 1.5),),
    "loc-list-one-block-float": (_L(([], "k"), 1.5), None), "loc-list-one-block-none": (_L(([], "k"), None), None),
    "loc-list-several-blocks": (_L(([], "k")), None, True), "loc-list-str": (_L(([], "k"), "x"),),
    "loc-list-empty-value": (_L(([], "k"), []),), "loc-list-columns": (_L(([], ["k", "v"])),),
    "loc-rows-only": (_L([]),), "loc-index": (_L((Index([], dtype="int64"), "k")),),
    "loc-array": (_L((np.array([], dtype=np.int64), "k")),), "loc-mask": (_L(([False] * 3, "k")),),
    "loc-empty-slice": (_L((slice(5, None), "k")),), "loc-decreasing-slice": (_L((slice(2, 0), "k")),),
    "iloc-list": (_I(([], 0)),), "iloc-array": (_I((np.array([], dtype=np.int64), 0)),),
    "iloc-rows-only-array": (_I(np.array([], dtype=np.int64)),), "iloc-equal-slice": (_I((slice(1, 1), 0)),),
    "iloc-equal-negative-slice": (_I((slice(-1, -1), 0)),), "iloc-open-slice": (_I((slice(3, None), 0)),),
    "iloc-slice-past-end": (_I((slice(5, 7), 0)),), "loc-other-column": (_L(([], "v")),),
}
for _how in _GB5:
    case("review5.groupby-key-no-row.%s" % _how, lambda how=_how: _gb5(*_GB5[how]))

# groupby: take's tuple of positions is read as given, as its list (negative positions a copy)
_GB5T = {
    "series-take-negative": lambda d: d.k.take((-3, -2, -1)), "series-take": lambda d: d.k.take((0, 1, 2)),
    "frame-take-negative": lambda d: d.take((-3, -2, -1)).k, "frame-take": lambda d: d.take((0, 1, 2)).k,
    "series-take-mixed": lambda d: d.k.take((0, 1, -1)),
}
for _how in _GB5T:
    case("review5.groupby-key-tuple.%s" % _how, lambda how=_how: _gb4(_GB5T[how]))

# (review 6) setting no row of a frame with no column leaves it as it is
def _set6(how):
    d = DataFrame(index=[0, 1, 2])
    how(d)
    return state(d)


_SET6 = {"loc-list": _L([]), "iloc-array": _I(np.array([], dtype=np.int64)), "loc-list-none": _L([], None)}
for _how in _SET6:
    case("review6.no-column-no-row.%s" % _how, lambda how=_how: _set6(_SET6[how]))

# (review 6) take's positions cast to integers first: floats and strings of negative integers make a copy too
_GB6T = {
    "series-tuple-float": lambda d: d.k.take((-3., -2., -1.)),
    "series-tuple-str": lambda d: d.k.take(("-3", "-2", "-1")),
    "series-list-float": lambda d: d.k.take([-3., -2., -1.]),
    "series-array-float": lambda d: d.k.take(np.array([-3., -2., -1.])),
    "frame-tuple-float": lambda d: d.take((-3., -2., -1.)).k, "frame-list-str": lambda d: d.take(["-3", "-2", "-1"]).k,
    "series-truncated-to-zero": lambda d: d.k.take((-0.5, 1, 2)),
    "series-str-range": lambda d: d.k.take(("0", "1", "2")),
    "series-float-range": lambda d: d.k.take((0., 1., 2.)),
}
for _how in _GB6T:
    case("review6.groupby-key-take-cast.%s" % _how, lambda how=_how: _gb4(_GB6T[how]))
