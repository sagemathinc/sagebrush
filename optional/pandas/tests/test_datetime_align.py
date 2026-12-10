# Times as labels, compared with pandas 3.1 itself: a DatetimeIndex looking up another index's labels when a
# Series is aligned (apply, assign, a dict of Series), label slices of a DatetimeIndex (string periods, NaT,
# increasing, decreasing and unsorted indexes), DatetimeIndex.equals, a frame without rows given a column,
# Timestamp.fold and isoformat(timespec=), qcut with no quantiles, and the column axis' name kept.  Generic data.
import datetime as dt
import warnings
import pandas as pd
from _cases import case

warnings.simplefilter("ignore")
T = pd.Timestamp


def cols(d):
    return [(c, d[c].tolist(), str(d[c].dtype)) for c in d.columns]


def one():
    return pd.Series([7], index=pd.DatetimeIndex(["2024-01-01"]))


def two():
    return pd.Series([1, 2], index=pd.DatetimeIndex(["2024-01-01", None]))


# A Series on a DatetimeIndex aligned to other labels: strings and dates converted when all are, a mix as it is
case("apply.str-and-time", lambda: pd.DataFrame({"a": [1], "b": [2]}).apply(
    lambda s: pd.Series(s.tolist(), index=["2024-01-01" if s.name == "a" else T("2024-01-01")])))
case("dict.str-and-time", lambda: cols(pd.DataFrame({"a": pd.Series([1], index=["2024-01-01"]), "b": one()})))
case("assign.dates", lambda: cols(pd.DataFrame(index=[dt.date(2024, 1, 1)]).assign(x=one())))
case("assign.dates-none", lambda: cols(pd.DataFrame(index=[dt.date(2024, 1, 1), None]).assign(a=two())))
case("assign.strs", lambda: cols(pd.DataFrame(index=["2024-01-01", "2024-01-01 00:00:00"]).assign(a=one())))
case("assign.strs-none", lambda: cols(pd.DataFrame(index=["2024-01-01", None]).assign(a=two())))
case("assign.strs-mdy", lambda: cols(pd.DataFrame(index=["01/01/2024"]).assign(a=one())))
case("assign.strs-bad", lambda: cols(pd.DataFrame(index=["2024-01-01", "x"]).assign(a=one())))
case("assign.strs-bad-day", lambda: cols(pd.DataFrame(index=["2024-01-01", "2024-13-01"]).assign(a=one())))
case("assign.time-and-date", lambda: cols(pd.DataFrame(index=[T("2024-01-01"), dt.date(2024, 1, 1)]).assign(a=one())))
case("assign.time-and-str", lambda: cols(pd.DataFrame(index=[T("2024-01-01"), "x"]).assign(a=one())))
case("assign.datetime-and-str", lambda: cols(pd.DataFrame(index=[dt.datetime(2024, 1, 1), "2024-01-01"]).assign(a=one())))
case("assign.ints", lambda: cols(pd.DataFrame(index=[1, 2]).assign(a=two())))
case("assign.nat", lambda: cols(pd.DataFrame(index=pd.DatetimeIndex([None, "2024-01-01"])).assign(a=two())))
case("dict.nat", lambda: cols(pd.DataFrame({"a": two()}, index=pd.DatetimeIndex([None, "2024-01-01"]))))
case("assign.onto-times-strs", lambda: cols(pd.DataFrame(index=pd.DatetimeIndex(["2024-01-01"])).assign(a=pd.Series([7], index=["2024-01-01"]))))
case("assign.onto-times-dates", lambda: cols(pd.DataFrame(index=pd.DatetimeIndex(["2024-01-01"])).assign(a=pd.Series([7], index=[dt.date(2024, 1, 1)]))))
case("add.float-and-str", lambda: (pd.Series([1.0, 2.0], index=pd.DatetimeIndex(["2024-01-01", "2024-01-02"])) + pd.Series([1.0], index=["2024-01-01"])).tolist())
case("add.int-and-str", lambda: (pd.Series([1, 2], index=pd.DatetimeIndex(["2024-01-01", "2024-01-02"])) + pd.Series([1], index=["2024-01-01"])).tolist())
case("series.index-mixed", lambda: pd.Series(one(), index=["2024-01-01", T("2024-01-01")]).tolist())

# .loc with a list of labels on a DatetimeIndex: converted as a reindex converts them
three = pd.Series([1.0, 2.0, 3.0], index=pd.DatetimeIndex(["2024-01-01", "2024-01-02", "2024-01-03"]))
for key in [["2024-01-01", T("2024-01-03")], ["2024-01-01", "2024-01-03 00:00"], [dt.date(2024, 1, 1), T("2024-01-03")],
            [dt.datetime(2024, 1, 1), "x"], [T("2024-01-02")], []]:
    case("loc.list %r" % (key,), lambda: three.loc[key].tolist())
case("loc.list-nat", lambda: two().loc[[pd.NaT]].tolist())

# Label slices of a DatetimeIndex
inc = pd.Series([1, 2, 3, 4], index=pd.DatetimeIndex(["2024-01-01 01:00", "2024-01-01 02:00", "2024-01-02 00:00", "2024-02-01 00:00"]))
dec = inc.iloc[::-1]
uns = pd.Series([1, 2, 3, 4], index=pd.DatetimeIndex(["2024-01-02 00:00", "2024-01-01 01:00", "2024-02-01 00:00", "2024-01-01 02:00"]))
nat = pd.Series([1, 2, 3], index=pd.DatetimeIndex(["2024-01-01 00:00", None, "2024-01-02 00:00"]))
dup = pd.Series([1, 2, 3, 4], index=pd.DatetimeIndex(["2024-01-01", "2024-01-01", "2024-01-02", "2024-01-01"]))
frac = pd.Series([1, 2, 3, 4], index=pd.DatetimeIndex([T("2024-01-01 02:00:00"), T("2024-01-01 02:00:00.5"), T("2024-01-01 02:00:00.5005"), T("2024-01-01 02:00:00.6")]))
BOUNDS = [
    ("2024-01-01 02:00:00", None), (None, "2024-01-01 02:00"), ("2024-01-01", "2024-01-01"), ("2024-01", None),
    (None, "2024-01"), ("2024-01-01 01:30", None), (None, "2024-01-01 01:30"), ("2024-01-01 02:00", "2024-01-02"),
    ("2024-01-02 00:00", "2024-01-01 02:00"), ("2023", "2025"), ("2025", None), (T("2024-01-01 02:00"), None),
    (None, T("2024-01-01 02:00")), (T("2024-01-01 01:30"), None), (dt.datetime(2024, 1, 1, 2), None), (pd.NaT, None),
    (None, pd.NaT), (pd.NaT, pd.NaT), ("2024-01-01 02:00", T("2024-01-02")), ("NaT", None), (dt.date(2024, 1, 1), None),
    ("x", None), ("2024-13-01", None), (1, None),
]
for name, s in [("inc", inc), ("dec", dec), ("uns", uns), ("nat", nat), ("dup", dup)]:
    for a, b in BOUNDS:
        case("loc.%s[%r:%r]" % (name, a, b), lambda: s.loc[a:b].tolist())
case("getitem.dec", lambda: dec["2024-01-01 02:00:00":].tolist())
case("frame.dec", lambda: pd.DataFrame({"v": [1, 2]}, index=pd.DatetimeIndex(["2024-01-01 02:00", "2024-01-01 01:00"])).loc["2024-01-01 02:00:00":, "v"].tolist())
case("loc.dup[T:]", lambda: dup.loc[T("2024-01-02"):].tolist())
for b in ["2024-01-01 02:00:00.5", "2024-01-01 02:00:00.500", "2024-01-01 02:00:00.5005", "2024-01-01 02:00:00", "2024-01-01T02:00", "01/01/2024", "20240101"]:
    case("loc.frac[:%r]" % b, lambda: frac.loc[:b].tolist())
case("loc.frac[ms:]", lambda: frac.loc["2024-01-01 02:00:00.5":].tolist())
case("loc.empty", lambda: [pd.Series([], index=pd.DatetimeIndex([]), dtype=float).loc[k].tolist() for k in [slice("2024-01-01", None), slice(pd.NaT, None)]])
case("loc.all-nat", lambda: pd.Series([1, 2], index=pd.DatetimeIndex([None, None])).loc[pd.NaT:].tolist())
case("loc.all-nat-str", lambda: pd.Series([1, 2], index=pd.DatetimeIndex([None, None])).loc["2024-01-01":].tolist())

# DatetimeIndex.equals
D = pd.DatetimeIndex
case("equals", lambda: [
    D([]).equals(pd.Index([], dtype=object)), pd.Index([], dtype=object).equals(D([])), D([]).equals(pd.Index([])),
    D([]).equals(pd.Index([], dtype="int64")), D([]).equals(pd.RangeIndex(0)), pd.RangeIndex(0).equals(D([])), D([]).equals(D([])),
    D(["2024-01-01"]).equals(pd.Index([T("2024-01-01")], dtype=object)), D(["2024-01-01"]).equals(pd.Index([dt.date(2024, 1, 1)])),
    pd.Index([dt.date(2024, 1, 1)]).equals(D(["2024-01-01"])), D(["2024-01-01"]).equals(pd.Index(["2024-01-01"])),
    pd.Index(["2024-01-01"]).equals(D(["2024-01-01"])), D(["2024-01-01", None]).equals(D(["2024-01-01", None])),
    D([]).equals(pd.Index([], dtype=float)), pd.Index([], dtype=float).equals(D([])), pd.Index([], dtype="str").equals(D([])),
    D([]).equals(pd.Index([], dtype="str")), D(["2024-01-01"]).equals([T("2024-01-01")]), D([None]).equals(pd.Index([None])),
    D(["2024-01-01", None]).equals(pd.Index([T("2024-01-01"), None])), D(["2024-01-01"]).equals(D(["2024-01-02"]))])


# A frame without rows given a column: it takes the column's rows, its other columns missing on them
def setcol(frame, value):
    frame["t"] = value
    return frame


case("empty.times", lambda: cols(pd.DataFrame({"v": []}).assign(t=[T("2024-01-01")])))
case("empty.ints", lambda: cols(pd.DataFrame({"v": []}).assign(t=[1, 2])))
case("empty.ints-index", lambda: pd.DataFrame({"v": []}).assign(t=[1, 2]).index)
case("empty.named-index", lambda: pd.DataFrame({"v": []}, index=pd.Index([], name="nm")).assign(t=[1, 2]).index)
case("empty.times-index", lambda: pd.DataFrame({"v": []}, index=pd.DatetimeIndex([])).assign(t=[1, 2]).index)
case("empty.empty", lambda: cols(pd.DataFrame({"v": []}).assign(t=[])))
case("empty.tuple", lambda: cols(pd.DataFrame({"v": [], "w": []}).assign(t=("x",))))
case("empty.dtypes", lambda: [cols(pd.DataFrame({"v": pd.Series([], dtype=d)}).assign(t=[1]))
                              for d in ["int64", "float32", "bool", "datetime64[us]", "str", "category"]])
case("empty.scalar", lambda: cols(setcol(pd.DataFrame({"v": []}), 5)))
case("empty.replace", lambda: cols(pd.DataFrame({"v": []}).assign(v=[1, 2])))
case("empty.series", lambda: setcol(pd.DataFrame({"v": []}), pd.Series([1, 2], index=["a", "b"])))
case("empty.series-named", lambda: setcol(pd.DataFrame({"v": []}, index=pd.Index([], name="nm")), pd.Series([1, 2], index=pd.Index(["a", "b"], name="q"))).index)
case("empty.no-columns", lambda: setcol(pd.DataFrame(index=pd.Index([], name="nm")), [1, 2]).index)

# Timestamp.fold and isoformat
case("fold", lambda: [T(dt.datetime(2024, 11, 3, 1, 30, fold=1)).fold, T("2024-01-01").fold,
                      T(dt.datetime(2024, 11, 3, 1, 30, fold=1)) == T(dt.datetime(2024, 11, 3, 1, 30)),
                      T(dt.datetime(2024, 11, 3, 1, 30, fold=1)).to_pydatetime().fold])
for ts in ["2024-01-01 00:00:01.5", "2024-01-01", "2024-01-01 00:00:01.000123"]:
    case("isoformat %s" % ts, lambda: [T(ts).isoformat(timespec=spec) for spec in
                                       ["auto", "hours", "minutes", "seconds", "milliseconds", "microseconds", "nanoseconds"]])
case("isoformat.bad", lambda: T("2024-01-01").isoformat(timespec="bogus"))
case("isoformat.sep", lambda: [T("2024-01-01 00:00:01.5").isoformat(" ", "seconds"), T("2024-01-01").isoformat(sep="_")])
case("isoformat.nat", lambda: [pd.NaT.isoformat(), pd.NaT.isoformat(timespec="seconds"), pd.NaT.isoformat(sep=" ")])

# qcut with no quantiles
case("qcut.epoch", lambda: pd.qcut(pd.to_numeric(pd.to_datetime([0], unit="us")), [], labels=False).tolist())
case("qcut.ints", lambda: pd.qcut([1, 2, 3], []))
case("qcut.empty", lambda: pd.qcut([], [], labels=False))
case("qcut.strs", lambda: pd.qcut(["a", "b"], []))
case("qcut.labels", lambda: pd.qcut([1, 2], [], labels=["a"]))
case("qcut.duplicates", lambda: pd.qcut([1, 2], [], duplicates="bogus"))


# The column axis keeps its name when a column is added
def named(frame, key, value):
    frame.columns.name = "fields"
    frame[key] = value
    return [frame.columns.name, frame.columns.tolist()]


def named_assign():
    frame = pd.DataFrame({"v": [1]})
    frame.columns.name = "fields"
    return frame.assign(t=T("2024-01-01")).columns.name


case("name.assign", named_assign)
case("name.time", lambda: named(pd.DataFrame({"v": [1]}), "t", T("2024-01-01")))
case("name.time-label", lambda: named(pd.DataFrame({"v": [1]}), T("2024-01-01"), 3))
case("name.replace", lambda: named(pd.DataFrame({"v": [1]}), "v", 3))
case("name.first", lambda: named(pd.DataFrame(index=[0]), "v", 3))
case("name.empty", lambda: named(pd.DataFrame(), "v", [3]))
