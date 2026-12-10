# rank: Series.rank, DataFrame.rank, SeriesGroupBy.rank and DataFrameGroupBy.rank as pandas 3.1's rank_1d, rank_2d
# and group_rank compute them: the five tie methods, na_option keep/top/bottom, pct, ascending, axis and
# numeric_only, float64 results with the input's labels, and pandas' validation errors.
from decimal import Decimal

import numpy as np
import pandas as pd
from _cases import case

METHODS = ["average", "min", "max", "first", "dense"]


def vals(r):
    return [repr(x) for x in r.tolist()], str(r.dtype)


f = pd.Series([3.0, 1.0, np.nan, 3.0, -0.0, 0.0, np.inf, np.nan, -np.inf, 1.0], name="v",
              index=list("abcdefghij"))
i = pd.Series([5, 2, 2, 9, -1, 5, 5], name="i")
for m in METHODS:
    for na in ["keep", "top", "bottom"]:
        for asc in [True, False]:
            for pct in [False, True]:
                tag = "%s.%s.%s.%s" % (m, na, "asc" if asc else "desc", "pct" if pct else "n")
                case("float." + tag, lambda m=m, na=na, asc=asc, pct=pct:
                     vals(f.rank(method=m, na_option=na, ascending=asc, pct=pct)))
                case("int." + tag, lambda m=m, na=na, asc=asc, pct=pct:
                     vals(i.rank(method=m, na_option=na, ascending=asc, pct=pct)))
case("float.repr", lambda: f.rank())
case("int.repr", lambda: i.rank(pct=True))
case("witness-dense-top-pct", lambda: vals(pd.Series([2, None, 2, -1]).rank(method="dense", na_option="top", pct=True)))
case("one", lambda: pd.Series([1]).rank())
case("empty", lambda: pd.Series([], dtype=float).rank())
case("empty-object", lambda: pd.Series([], dtype=object).rank())
case("all-missing", lambda: vals(pd.Series([np.nan, np.nan]).rank(pct=True)))
case("all-missing-dense-top", lambda: vals(pd.Series([np.nan, np.nan]).rank(method="dense", na_option="top", pct=True)))
case("bool", lambda: vals(pd.Series([True, False, True]).rank()))
case("bool-first-desc", lambda: vals(pd.Series([True, False, True, False]).rank(method="first", ascending=False)))
case("str", lambda: vals(pd.Series(["b", "a", None, "b", "B"]).rank()))
case("str-dense-bottom", lambda: vals(pd.Series(["b", "a", None, "b"]).rank(method="dense", na_option="bottom")))
case("str-first-desc-top", lambda: vals(pd.Series(["b", None, "a", "b", None]).rank(method="first", ascending=False,
                                                                                  na_option="top")))
case("object-numbers", lambda: vals(pd.Series([1, 2.5, True, None, 0], dtype=object).rank()))
case("object-mixed", lambda: pd.Series([1, "a", 2], dtype=object).rank())
case("datetime", lambda: vals(pd.Series(pd.to_datetime(["2020-01-02", None, "2020-01-01", "2020-01-02"])).rank(pct=True)))
case("datetime-min-top", lambda: vals(pd.Series(pd.to_datetime(["2020-01-02", None, "2020-01-01"])).rank(
    method="min", na_option="top")))
case("float32", lambda: vals(pd.Series([0.5, 0.25, np.nan, 0.5], dtype="float32").rank(method="max")))
case("int8", lambda: vals(pd.Series([3, 1, 3], dtype="int64").astype("int8").rank(method="dense", ascending=False)))
case("big-ints", lambda: vals(pd.Series([2 ** 53, 2 ** 53 - 1, 2 ** 53]).rank()))
case("index-and-name", lambda: f.rank().index.tolist() + [f.rank().name])
case("original-kept", lambda: (f.rank(), f)[1])
case("axis-index", lambda: vals(i.rank(axis="index")))
case("axis-rows", lambda: vals(i.rank(axis="rows")))
case("axis-1", lambda: i.rank(axis=1))
case("axis-1-before-na-option", lambda: i.rank(axis=1, na_option="x"))
case("bad-na-option", lambda: i.rank(na_option="bad"))
case("bad-na-option-and-method", lambda: i.rank(na_option="bad", method="bad"))
case("bad-method", lambda: i.rank(method="bad"))
case("bad-method-str", lambda: pd.Series(["a"]).rank(method="bad"))
case("ascending-array", lambda: i.rank(ascending=np.array([True, False])))
case("ascending-array-before-method", lambda: i.rank(ascending=np.array([True, False]), method="bad"))
case("ascending-none", lambda: vals(i.rank(ascending=None)))
case("ascending-str", lambda: vals(i.rank(ascending="x")))
case("ascending-empty-list", lambda: vals(i.rank(ascending=[])))
case("pct-str", lambda: vals(i.rank(pct="x")))
case("pct-array", lambda: i.rank(pct=np.array([1, 2])))
case("numeric-only-str", lambda: pd.Series(["a"]).rank(numeric_only=True))
case("numeric-only-object", lambda: pd.Series([1], dtype=object).rank(numeric_only=True))
case("numeric-only-datetime", lambda: pd.Series(pd.to_datetime(["2020-01-01"])).rank(numeric_only=True))
case("numeric-only-bool", lambda: vals(pd.Series([True]).rank(numeric_only=True)))
case("numeric-only-none", lambda: vals(pd.Series([1]).rank(numeric_only=None)))
case("numeric-only-array", lambda: pd.Series([1]).rank(numeric_only=np.array([1, 2])))

df = pd.DataFrame({"a": [1, 2, 2, 7], "b": ["x", "y", None, "x"], "c": [1.5, np.nan, 0.5, 1.5],
                   "d": [True, False, True, True]}, index=[10, 20, 30, 40])
num = pd.DataFrame({"p": [1, 2, 2, 3], "q": [2.0, 2.0, np.nan, 0.5], "r": [3, 2, 2, 3]})
case("frame", lambda: df.rank())
case("frame.dtypes", lambda: [str(t) for t in df.rank().dtypes])
for m in METHODS:
    case("frame." + m, lambda m=m: df.rank(method=m, na_option="bottom", ascending=False))
    case("frame-axis1." + m, lambda m=m: num.rank(axis=1, method=m, pct=True))
    case("frame-axis1-top." + m, lambda m=m: num.rank(axis="columns", method=m, na_option="top", ascending=False))
case("frame-pct", lambda: df.rank(pct=True))
case("frame-numeric-only", lambda: df.rank(numeric_only=True))
case("frame-numeric-only-axis1", lambda: df.rank(numeric_only=True, axis=1))
case("frame-axis1-mixed", lambda: df.rank(axis=1))
case("frame-axis1-int-bool", lambda: pd.DataFrame({"a": [True, False], "b": [1, 0]}).rank(axis=1))
case("frame-axis1-int-float", lambda: pd.DataFrame({"a": [2 ** 53], "b": [float(2 ** 53)],
                                                     "c": [2 ** 53 - 1]}).rank(axis=1))
case("frame-big-int-alone", lambda: pd.DataFrame({"a": [2 ** 53, 2 ** 53 - 1]}).rank())
case("frame-int-with-float", lambda: pd.DataFrame({"a": [2 ** 53, 2 ** 53 - 1], "f": [0.5, 0.5]}).rank())
case("frame-str-axis1", lambda: pd.DataFrame({"a": ["b", "a"], "b": ["a", None]}).rank(axis=1))
case("frame-datetime", lambda: pd.DataFrame({"t": pd.to_datetime(["2021-01-01", None, "2020-01-01"]),
                                             "u": pd.to_datetime(["2020-01-01", "2020-01-01", "2021-01-01"])}).rank(axis=1))
case("frame-empty", lambda: pd.DataFrame().rank())
case("frame-no-columns", lambda: pd.DataFrame(index=[1, 2]).rank())
case("frame-no-rows", lambda: pd.DataFrame({"a": pd.Series([], dtype=float)}).rank())
case("frame-rank-column", lambda: pd.DataFrame({"rank": [3, 1]}).rank())
case("frame-rank-column-item", lambda: pd.DataFrame({"rank": [3, 1]})["rank"].tolist())
case("frame-axis-2", lambda: df.rank(axis=2))
case("frame-axis-2-before-na-option", lambda: df.rank(axis=2, na_option="x"))
case("frame-bad-na-option", lambda: df.rank(na_option="x"))
case("frame-bad-method", lambda: df.rank(method="bad"))
case("frame-ascending-array", lambda: df.rank(ascending=np.array([1, 2])))
case("frame-numeric-only-none", lambda: df.rank(numeric_only=None))
case("frame-original-kept", lambda: (df.rank(), df)[1])

g = pd.DataFrame({"g": ["a", "b", "a", None, "b", "a", "b"], "x": [3, 1, 3, 5, np.nan, 1, 1],
                  "s": ["q", "p", None, "r", "p", "z", "a"], "i": [4, 4, 4, 4, 2, 2, 9]},
                 index=list("ABCDEFG"))
for m in METHODS:
    for na in ["keep", "top", "bottom"]:
        case("sgb.%s.%s" % (m, na), lambda m=m, na=na: vals(g.groupby("g")["x"].rank(method=m, na_option=na)))
        case("sgb-desc-pct.%s.%s" % (m, na), lambda m=m, na=na: vals(g.groupby("g")["x"].rank(
            method=m, na_option=na, ascending=False, pct=True)))
    case("dgb." + m, lambda m=m: g.groupby("g").rank(method=m, pct=True))
case("sgb.repr", lambda: g.groupby("g")["x"].rank())
case("dgb.repr", lambda: g.groupby("g").rank())
case("dgb-dropna-false", lambda: g.groupby("g", dropna=False).rank())
case("dgb-sort-false", lambda: g.groupby("g", sort=False).rank(method="dense"))
case("dgb-as-index-false", lambda: g.groupby("g", as_index=False).rank())
case("dgb-selected", lambda: g.groupby("g")[["i", "x"]].rank(ascending=False))
case("dgb-by-int-column", lambda: g.groupby("i").rank(method="first"))
case("sgb-by-series", lambda: g["x"].groupby(g["i"]).rank(pct=True))
case("sgb-by-list", lambda: pd.Series([3, 1, 2, 2]).groupby([0, 1, 0, 1]).rank())
case("sgb-one", lambda: pd.Series([1]).groupby([0]).rank())
case("dgb-one", lambda: pd.DataFrame({"g": [0], "x": [1]}).groupby("g").rank())
case("sgb-bool", lambda: vals(pd.Series([True, False, True]).groupby([1, 1, 2]).rank()))
case("sgb-datetime", lambda: vals(pd.Series(pd.to_datetime(["2020-01-01", "2019-01-01", None, "2018-01-01"])).groupby(
    [1, 1, 1, 2]).rank()))
case("sgb-str", lambda: vals(g.groupby("g")["s"].rank(method="dense", na_option="top")))
case("dgb-bad-na-option", lambda: g.groupby("g").rank(na_option="x"))
case("dgb-bad-method", lambda: g.groupby("g").rank(method="x"))
case("dgb-axis", lambda: g.groupby("g").rank(axis=1))
case("sgb-ascending-array", lambda: g.groupby("g")["x"].rank(ascending=np.array([1, 2])))
case("sgb-ascending-str", lambda: vals(g.groupby("g")["x"].rank(ascending="x")))
case("dgb-object-mixed", lambda: pd.DataFrame({"g": [1, 1, 2], "o": pd.Series([1, "a", 2], dtype=object)}).groupby(
    "g").rank())
# (pandas' checknull: a Decimal NaN is a missing value, so it is never compared; a signaling one raises in the check)
dn = pd.Series([Decimal("2"), Decimal("NaN"), Decimal("1")], dtype=object)
case("decimal-nan", lambda: vals(dn.rank()))
case("decimal-nan-frame", lambda: vals(pd.DataFrame({"x": dn}).rank()["x"]))
case("decimal-nan-sgb", lambda: vals(dn.groupby([0, 0, 0]).rank()))
case("decimal-nan-axis1", lambda: pd.DataFrame({"x": dn, "y": [1, 2, 3]}).rank(axis=1))
for k, kw in enumerate([dict(na_option="top"), dict(na_option="bottom", pct=True),
                        dict(ascending=False, method="first"), dict(method="dense", na_option="bottom")]):
    case("decimal-nan-kw%d" % k, lambda kw=kw: vals(dn.rank(**kw)))
    case("decimal-nan-sgb-kw%d" % k, lambda kw=kw: vals(dn.groupby([0, 1, 0]).rank(**kw)))
case("decimal-nan-mixed-top", lambda: vals(pd.Series([Decimal("NaN"), None, Decimal("-NaN"), Decimal(3), 2.5],
                                                     dtype=object).rank(na_option="top")))
case("decimal-snan", lambda: pd.Series([Decimal("sNaN"), Decimal(1)], dtype=object).rank())
case("complex-nan", lambda: pd.Series([complex("nan"), 1 + 0j], dtype=object).rank())
# (the axis is looked up as pandas' _get_axis_number looks it up, in a dict)
for k, ax in enumerate([np.array([0]), np.array(0), [0], np.int64(0), np.int64(1), 0.0, True, "columns",
                        np.str_("index"), None]):
    case("axis-lookup-%d-series" % k, lambda ax=ax: vals(pd.Series([2, 1]).rank(axis=ax)))
    case("axis-lookup-%d-frame" % k, lambda ax=ax: pd.DataFrame({"x": [2, 1]}).rank(axis=ax))


class StrSub(str):
    pass


# (group_rank types ties_method and na_option as str: exactly a str, or None; rank_1d doesn't)
for k, kw in enumerate([dict(method=np.str_("first")), dict(na_option=np.str_("keep")), dict(method=StrSub("first")),
                        dict(na_option=StrSub("keep")), dict(method=np.str_("bad")), dict(na_option=np.str_("bad")),
                        dict(method=np.str_("first"), na_option=np.str_("keep")), dict(method=1),
                        dict(method=np.str_("first"), na_option="bad"), dict(method="bad", na_option=np.str_("keep")),
                        dict(method=None), dict(method=np.str_("first"), ascending=np.array([1, 2])),
                        dict(method=np.str_("first"), pct=pd.Index([1]))]):
    case("str-flags-%d-series" % k, lambda kw=kw: vals(pd.Series([2, 1]).rank(**kw)))
    case("str-flags-%d-frame" % k, lambda kw=kw: pd.DataFrame({"x": [2, 1]}).rank(**kw))
    case("str-flags-%d-sgb" % k, lambda kw=kw: vals(pd.Series([2, 1]).groupby([0, 0]).rank(**kw)))
    case("str-flags-%d-dgb" % k, lambda kw=kw: pd.DataFrame({"k": [0, 0], "x": [2, 1]}).groupby("k").rank(**kw))
