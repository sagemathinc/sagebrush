# Times as labels, compared with pandas 3.1 itself: a DatetimeIndex looking up another index's labels when a
# Series is aligned (apply, assign, a dict of Series), label slices of a DatetimeIndex (string periods, NaT,
# increasing, decreasing and unsorted indexes), DatetimeIndex.equals, a frame without rows given a column,
# Timestamp.fold and isoformat(timespec=), qcut with no quantiles, and the column axis' name kept; dates beside
# missing labels, NaT, None and NaN kept apart in joins and lookups, the order of a join's labels, reindexing
# repeated labels, a failed assignment changing nothing, slice bounds that aren't times, numpy scalars' dtypes in
# a new column; an empty operand's index taking no part in a join (arithmetic, frames, concat).  Generic data.
import datetime as dt
import warnings
import numpy as np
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


# Missing labels and dates beside a DatetimeIndex, as pandas keeps them: an object index of dates with a None (or
# NaN) is not converted to times, and NaT, None and NaN are three different labels
def labels(r):
    return (r.tolist(), [repr(v) for v in r.index])


def onto_two_days(lab):
    frame = pd.DataFrame(index=pd.DatetimeIndex(["2024-01-01", "2024-01-02"]))
    frame["a"] = pd.Series([7, 8], index=lab)
    return cols(frame)


for lab in [[dt.date(2024, 1, 1), None], [dt.date(2024, 1, 1), float("nan")], [dt.date(2024, 1, 1), pd.NaT],
            [T("2024-01-01"), None], ["2024-01-01", None], [dt.date(2024, 1, 1), dt.date(2024, 1, 2)]]:
    case("onto-days %r" % (lab,), lambda: onto_two_days(lab))
an = pd.Series([1.0, 2.0], index=pd.DatetimeIndex([T("2024-01-01"), None]))
an_int = pd.Series([1, 2], index=pd.DatetimeIndex(["2024-01-01", None]))
days = pd.Series([1, 2], index=pd.DatetimeIndex(["2024-01-01", "2024-01-02"]))
OTHERS = [[dt.date(2024, 1, 1), None], [dt.date(2024, 1, 1), float("nan")], pd.Index([dt.date(2024, 1, 1), pd.NaT], dtype=object),
          pd.Index([T("2024-01-01"), None], dtype=object), pd.Index([pd.NaT], dtype=object), pd.Index([None], dtype=object),
          pd.Index([float("nan")], dtype=object), pd.Index([float("nan")]), [dt.date(2024, 1, 1), dt.date(2024, 1, 2)],
          pd.Index([None, T("2024-01-01")], dtype=object), pd.Index([T("2024-01-01"), pd.NaT], dtype=object), ["2024-01-01", None],
          pd.Index([1, None], dtype=object)]
for k, idx in enumerate(OTHERS):
    o = pd.Series([10.0, 20.0][:len(idx)], index=idx)
    case("add.an %d" % k, lambda: labels(an + o))
    case("radd.an %d" % k, lambda: labels(o + an))
    case("add.an-int %d" % k, lambda: labels(an_int + pd.Series([10, 20][:len(idx)], index=idx)))
case("sub.fill", lambda: labels(an.sub(pd.Series([10.0, 20.0], index=[dt.date(2024, 1, 1), None]), fill_value=0)))
for idx in [[dt.date(2024, 1, 1)], [dt.datetime(2024, 1, 1)], pd.Index([T("2024-01-01")], dtype=object), ["2024-01-01"],
            [dt.date(2024, 1, 2), dt.date(2024, 1, 3)]]:
    case("add.days %r" % (idx,), lambda: labels(days + pd.Series([10, 20][:len(idx)], index=idx)))
    case("radd.days %r" % (idx,), lambda: labels(pd.Series([10, 20][:len(idx)], index=idx) + days))

# The order of such a join's labels: merged where both indexes increase, else sorted by kind (missing ones last)
# where they compare, else as they came
T2 = T("2024-01-02")
for k, (a, b) in enumerate([(["b", "a"], pd.DatetimeIndex([T("2024-01-01")])), (pd.DatetimeIndex([T2, T("2024-01-01")]), ["x"]),
             (pd.DatetimeIndex([T2, T("2024-01-01")]), [1]), ([2, 1], pd.DatetimeIndex([T2, T("2024-01-01")])),
             ([1, 2], pd.DatetimeIndex([T2, T("2024-01-01")])), (pd.DatetimeIndex([T("2024-01-01"), T2]), pd.Index([None, 2], dtype=object)),
             (pd.DatetimeIndex([T("2024-01-01"), T2]), pd.Index([2, None], dtype=object)), (pd.DatetimeIndex([T("2024-01-01"), None]), ["b", "a"]),
             (pd.DatetimeIndex([T("2024-01-01"), T2]), ["b", "a"])]):
    case("order %d" % k, lambda: labels(pd.Series(range(len(a)), index=a) + pd.Series(range(len(b)), index=b)))


def onto_objects(idx):
    frame = pd.DataFrame(index=pd.Index(idx, dtype=object))
    frame["a"] = an_int
    return cols(frame)


for idx in [[1, pd.NaT], ["x", pd.NaT], [1, None], [1, float("nan")], [1, T("2024-01-01")]]:
    case("onto-objects %r" % (idx,), lambda: onto_objects(idx))
for key in [[1, pd.NaT], ["x", pd.NaT], [1, T("2024-01-01")], [pd.NaT, None], [None, pd.NaT]]:
    case("loc.an %r" % (key,), lambda: an_int.loc[key].tolist())

# A Series with repeated labels is reindexed only onto its very labels, else pandas' ValueError
rep = pd.Series([1, 2], index=pd.DatetimeIndex(["2024-01-01", "2024-01-01"]))
for idx in [["2024-01-01", "invalid"], ["2024-01-01", "2024-01-02"], ["2024-01-01", 1], [1, 2], [], rep.index,
            [T("2024-01-01"), T("2024-01-01")]]:
    case("reindex.rep %r" % (idx,), lambda: pd.Series(rep, index=idx).tolist())
case("reindex.rep-assign", lambda: cols(setcol(pd.DataFrame(index=["2024-01-01", "invalid"]), rep)))
case("reindex.rep-frame", lambda: pd.DataFrame(rep, index=["x"]).shape)
case("reindex.rep-objects", lambda: pd.Series(pd.Series([1, 2], index=["a", "a"]), index=["b"]).tolist())


# A failed assignment leaves the frame as it was
def failed(frame, value):
    try:
        frame["x"] = value
    except Exception:
        pass
    return frame.shape, frame.index.tolist(), frame.columns.tolist()


case("failed.repeated", lambda: failed(pd.DataFrame([], columns=["x", "x"]), pd.Series([1, 2], index=["a", "b"])))

# Slice bounds that aren't times
one_day = pd.Series([1], index=pd.DatetimeIndex(["2024-01-01"]))
for b in ["", " ", "2024-00", "2024-13", "2024-00-01", "2024-01-00", "2024-01-32", "2024-02-30", "nat"]:
    case("loc.bound %r:" % b, lambda: one_day.loc[b:].tolist())
    case("loc.bound :%r" % b, lambda: one_day.loc[:b].tolist())


# A numpy scalar keeps its dtype in a new column, with rows or without
def scalar_column(n, v):
    frame = pd.DataFrame({"a": range(n)}) if n else pd.DataFrame()
    frame["v"] = v
    return cols(frame)


for v in [np.int8(2), np.uint8(255), np.int16(2), np.uint16(2), np.int32(2), np.uint32(2), np.float32(2), np.bool_(True), np.float64(2)]:
    case("scalar.empty %s" % type(v).__name__, lambda: scalar_column(0, v))
    case("scalar.rows %s" % type(v).__name__, lambda: scalar_column(2, v))
case("scalar.assign", lambda: cols(pd.DataFrame().assign(v=np.int8(2))))
case("scalar.beside", lambda: cols(setcol(pd.DataFrame({"v": []}), np.int8(2))))

# qcut with no quantiles checks duplicates= first
for x, q, d in [(["a", "b"], [], "bad"), (["a", "b"], [], "raise"), ([1, 2], [], "bad"), (["a", "b"], [0, 1], "bad")]:
    case("qcut %r %r %r" % (x, q, d), lambda: pd.qcut(x, q, duplicates=d))

# ... except of a str column with no strings, which fails first (with no quantiles, naming their float64 dtype)
QCUT_STRS = [("str", lambda: pd.Series(["a", "b"])), ("object", lambda: pd.Series(["a", "b"], dtype=object)),
             ("str-index", lambda: pd.Index(["a", "b"])), ("str-empty", lambda: pd.Series([], dtype="str")),
             ("str-none", lambda: pd.Series([None, None], dtype="str")),
             ("str-index-none", lambda: pd.Index([None], dtype="str"))]
for xn, xf in QCUT_STRS:
    for qn, qf in [("[]", lambda: []), ("array", lambda: np.array([])), ("[0.5]", lambda: [0.5])]:
        for d in ["raise", "drop", "bad"]:
            case("qcut.strs %s %s %s" % (xn, qn, d), lambda: pd.qcut(xf(), qf(), labels=False, duplicates=d))


# An empty operand has no labels to join: the other side's index is the result (a DatetimeIndex stays one,
# sorted with NaT last; dates beside an empty DatetimeIndex converted first), as pandas' join with an empty
# index; concat drops an empty index's dtype; then a lookup by a string date
def found(r, key="2024-01-02"):
    try:
        v = r.loc[key]
        return [float(x) for x in v.tolist()] if isinstance(v, pd.Series) else float(v)
    except Exception as e:
        return type(e).__name__


def shown(r, dtype=True):
    vals = r.values.tolist() if isinstance(r, pd.DataFrame) else r.tolist()
    return type(r.index).__name__, str(r.index.dtype) if dtype else "", r.index.tolist(), vals, found(r)


EMPTY = [("float", lambda: pd.Series([], dtype=float)),
         ("object", lambda: pd.Series([], index=pd.Index([], dtype=object), dtype=float)),
         ("range", lambda: pd.Series([], index=pd.RangeIndex(0), dtype=float)),
         ("int64", lambda: pd.Series([], index=pd.Index([], dtype="int64"), dtype=float)),
         ("datetime", lambda: pd.Series([], index=pd.DatetimeIndex([]), dtype=float)),
         ("str", lambda: pd.Series([], index=pd.Index([], dtype="str"), dtype=float)),
         ("object-values", lambda: pd.Series([], dtype=object))]
FULL = [("days", lambda: pd.Series([1.0, 2.0], index=pd.DatetimeIndex(["2024-01-02", "2024-01-03"]))),
        ("nat", lambda: pd.Series([1.0, 2.0], index=pd.DatetimeIndex(["NaT", "2024-01-02"]))),
        ("unsorted", lambda: pd.Series([1.0, 2.0], index=pd.DatetimeIndex(["2024-01-03", "2024-01-02"]))),
        ("ints", lambda: pd.Series([1, 2], index=pd.DatetimeIndex(["2024-01-03", "2024-01-02"])))]
for fn, f in FULL:
    for en, e in EMPTY:
        case("empty.add %s %s" % (fn, en), lambda: shown(f() + e()))
        case("empty.rsub %s %s" % (fn, en), lambda: shown(e() - f()))
        if fn != "ints" and en not in ("int64", "str"):
            case("empty.concat1 %s %s" % (fn, en), lambda: shown(pd.concat([e(), f()], axis=1)))
        case("empty.frame %s %s" % (fn, en), lambda: shown(pd.DataFrame({"a": f()}) + pd.DataFrame({"a": e()})))
        case("empty.rframe %s %s" % (fn, en), lambda: shown(pd.DataFrame({"a": e()}) - pd.DataFrame({"a": f()})))
for en, e in EMPTY:
    case("empty.concat %s" % en, lambda: shown(pd.concat([FULL[0][1](), e()])))
    case("empty.rconcat %s" % en, lambda: shown(pd.concat([e(), FULL[0][1]()])))
# Others beside an empty DatetimeIndex, and both empty
for k, idx in enumerate([["b", "a"], [2, 1], [dt.date(2024, 1, 3), dt.date(2024, 1, 2)], [None, "a"], ["a", 1]]):
    case("empty.other %d" % k, lambda: shown(pd.Series([1.0, 2.0], index=idx) + EMPTY[4][1](), False))
    case("empty.rother %d" % k, lambda: shown(EMPTY[4][1]() + pd.Series([1.0, 2.0], index=idx), False))
for an, a in EMPTY[:6]:
    case("empty.both %s" % an, lambda: [shown(a() + EMPTY[4][1](), False), shown(EMPTY[4][1]() + a(), False)])
case("empty.names", lambda: [(r.index.name, r.index.tolist()) for e in [pd.Series([], index=pd.Index([], dtype=object, name="u"), dtype=float), pd.Series([], index=pd.Index([], dtype=object, name="t"), dtype=float)]
                             for r in [pd.Series([1.0, 2.0], index=pd.DatetimeIndex(["2024-01-03", "2024-01-02"], name="t")) + e, e + pd.Series([1.0, 2.0], index=pd.DatetimeIndex(["2024-01-03", "2024-01-02"], name="t"))]])
for k, idx in enumerate([pd.RangeIndex(2), pd.RangeIndex(2, 0, -1), pd.Index([3, 1, 2])]):
    case("empty.range %d" % k, lambda: [repr((pd.Series([1.0, 2.0, 3.0][:len(idx)], index=idx) + e()).index) for e in [EMPTY[4][1], EMPTY[0][1]]])
# A tuple label such as ("NaT",) is its own label beside NaT, None and NaN in an object join
TUP = [("NaT",), ("None",), ("NaN",)]
for k, t in enumerate(TUP):
    case("tuple.add %d" % k, lambda: shown(two().astype(float) + pd.Series([10.0, 20.0], index=pd.Index([t, "other"], dtype=object)), False))
    case("tuple.radd %d" % k, lambda: shown(pd.Series([10.0, 20.0], index=pd.Index([t, "other"], dtype=object)) + two().astype(float), False))
    case("tuple.sub-fill %d" % k, lambda: shown(two().astype(float).sub(pd.Series([10.0, 20.0], index=pd.Index([t, "z" if k == 2 else None], dtype=object)), fill_value=0), False))
# Reindexing by a DatetimeIndex: None, NaN and NaT are three labels, not repeats; two of one kind repeat
for k, labs in enumerate([[None, pd.NaT], [None, float("nan")], [float("nan"), pd.NaT], [None, None], [pd.NaT, pd.NaT], [float("nan"), float("nan")]]):
    case("reindex.missing %d" % k, lambda: pd.Series(pd.Series([7, 8], index=pd.Index(labs, dtype=object)), index=pd.DatetimeIndex(["2024-01-01", None])).tolist())
    case("reindex.missing-assign %d" % k, lambda: cols(pd.DataFrame({"v": [1, 2]}, index=pd.DatetimeIndex(["2024-01-01", None])).assign(
        x=pd.Series([7, 8], index=pd.Index(labs, dtype=object)))))
# concat(axis=1) with a repeated NaT label: the dated row is still found
REP = lambda: pd.Series([4.0, 5.0, 6.0], index=pd.DatetimeIndex(["2024-01-01", None, None]))
ONE = lambda: pd.Series([11.0], index=pd.DatetimeIndex(["2024-01-01"]))
case("concat1.nat-repeated", lambda: pd.concat([REP(), ONE()], axis=1).loc["2024-01-01"].tolist())
case("concat1.nat-repeated-rev", lambda: pd.concat([ONE(), REP()], axis=1).loc["2024-01-01"].tolist())
# Frame arithmetic with a DatetimeIndex and dates: the rows and the values from one alignment
DLAB = lambda: pd.DatetimeIndex(["2024-01-02", "2024-01-01"])
DOBJ = [("dates", lambda: [dt.date(2024, 1, 1), dt.date(2024, 1, 2)]),
        ("dates-other", lambda: [dt.date(2024, 1, 1), dt.date(2024, 1, 3)]),
        ("times-obj", lambda: pd.Index([T("2024-01-02"), T("2024-01-03")], dtype=object)),
        ("datetimes", lambda: [dt.datetime(2024, 1, 3), dt.datetime(2024, 1, 1)])]
case("frame-dates.hold-fill", lambda: pd.DataFrame({"v": [1]}, index=pd.DatetimeIndex(["2024-01-02"])).add(
    pd.DataFrame({"v": [10]}, index=[dt.date(2024, 1, 1)]), fill_value=0).loc[T("2024-01-02"), "v"])
def hold_add():
    r = pd.DataFrame({"v": [1, 2]}, index=DLAB()) + pd.DataFrame({"v": [10, 20]}, index=DOBJ[0][1]())
    return r.shape, r.loc[T("2024-01-02"), "v"], r.iloc[-1, 0]
case("frame-dates.hold-add", hold_add)
for dn, d in DOBJ:
    for oname, op in [("add", lambda a, b: a + b), ("add-fill", lambda a, b: a.add(b, fill_value=0)),
                      ("rsub-fill", lambda a, b: a.rsub(b, fill_value=0)), ("mul", lambda a, b: a * b)]:
        case("frame-dates.%s %s" % (oname, dn), lambda: shown(op(pd.DataFrame({"v": [1, 2], "w": [3, 4]}, index=DLAB()),
                                                                  pd.DataFrame({"w": [30, 40], "v": [10, 20]}, index=d()))))
        case("frame-dates.r%s %s" % (oname, dn), lambda: shown(op(pd.DataFrame({"v": [10, 20]}, index=d()),
                                                                   pd.DataFrame({"v": [1, 2]}, index=DLAB()))))
case("frame-dates.nat", lambda: shown(pd.DataFrame({"v": [1, 2]}, index=pd.DatetimeIndex(["2024-01-02", None])).sub(
    pd.DataFrame({"v": [10, 20]}, index=DOBJ[0][1]()), fill_value=0)))
case("frame-dates.ints", lambda: shown(pd.DataFrame({"v": [1, 2]}, index=[2, 1]) + pd.DataFrame({"v": [10, 20]}, index=[1, 3])))
