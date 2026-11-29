# Datetime containers (audit B88): reductions of datetime columns, partial-date labels and slices on a
# DatetimeIndex, NaT lookups, DatetimeIndex(dtype=), fractional dropna thresholds and how=None, a mixed
# transpose's scalars, datetime64[us] from strings, setting and filling with strings, NaT strings in
# comparisons, NaT's order, an index's fields with NaT, Timestamp's properties and the display precision.
# Compared with pandas 3.1 itself.  Generic data only.
import datetime as dt
import warnings
import numpy as np
import pandas as pd
from _cases import case


def warned(fn):
    """fn's value (or exception) and the warnings it gave."""
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = fn()
        except Exception as e:
            r = "!! %s: %s" % (type(e).__name__, e)
    return [r, [(x.category.__name__, str(x.message)) for x in w]]


def kinds(fn):
    """fn's value with its type's name."""
    r = fn()
    return [r, type(r).__name__]


# reductions of a datetime column: Timestamps (NaT for no values, all NaT, or NaT with skipna=False); no sum
s = pd.Series(pd.to_datetime(["2020-01-03", None, "2020-01-01"]))
for op in ["min", "max", "mean"]:
    case("reduce.%s" % op, lambda: kinds(lambda: getattr(s, op)()))
    case("reduce.%s-skipna-false" % op, lambda: kinds(lambda: getattr(s, op)(skipna=False)))
    case("reduce.%s-empty" % op, lambda: kinds(lambda: getattr(s.iloc[:0], op)()))
    case("reduce.%s-all-nat" % op, lambda: kinds(lambda: getattr(s.iloc[1:2], op)()))
case("reduce.sum", lambda: s.sum())
case("reduce.sum-skipna-false", lambda: s.sum(skipna=False))
case("reduce.count", lambda: s.count())
case("reduce.mean-fraction", lambda: pd.Series([dt.datetime(2020, 1, 1), dt.datetime(2020, 1, 2, 3, 0, 0, 500000), dt.datetime(2021, 1, 1)]).mean())
case("reduce.mean-truncated", lambda: pd.Series([dt.datetime(2020, 1, 1), None, dt.datetime(2021, 1, 1, 0, 0, 0, 3)]).mean())
case("reduce.mean-before-1970", lambda: pd.Series([dt.datetime(1969, 12, 31, 23, 59, 59, 999999), dt.datetime(1970, 1, 1)]).mean())
f = pd.DataFrame({"t": pd.to_datetime(["1970-01-01", None]), "u": pd.to_datetime(["2020-01-01", "2021-06-30"]), "v": [1, 2]})
for op in ["min", "max", "mean"]:
    case("frame.%s" % op, lambda: getattr(f, op)())
    case("frame.%s-times" % op, lambda: getattr(f[["t", "u"]], op)())
    case("frame.%s-times-skipna-false" % op, lambda: getattr(f[["t", "u"]], op)(skipna=False))
    case("frame.%s-numeric-only" % op, lambda: getattr(f, op)(numeric_only=True))
case("frame.sum", lambda: f.sum())
case("frame.sum-numeric-only", lambda: f.sum(numeric_only=True))
case("frame.count", lambda: f.count())
case("frame.min-mixed-str", lambda: pd.DataFrame({"t": pd.to_datetime(["2020-01-01"]), "s": ["a"]}).min())

# partial-date labels: a string coarser than the index's resolution is every label in its period
H = pd.DatetimeIndex(["2020-01-01 00:00", "2020-01-01 01:00", "2020-01-02 00:00", "2020-02-01 00:00", "2021-03-01 00:00"])
D = pd.DatetimeIndex(["2020-01-01", "2020-01-02", "2020-02-01", "2021-03-01"])
N = pd.DatetimeIndex(["2020-02-01", "2020-01-01", "2020-01-02", "2021-03-01"])
R = pd.DatetimeIndex(["2021-03-01", "2020-02-01", "2020-01-02", "2020-01-01"])
T = pd.DatetimeIndex(["2020-01-01", "NaT", "2020-01-02"])
indexes = [("hourly", H), ("daily", D), ("unsorted", N), ("decreasing", R), ("nat", T)]
for nm, ix in indexes:
    sx = pd.Series(range(len(ix)), index=ix)
    for k in ["2020", "2020-01", "2020-01-01", "2020-01-02", "2020-01-01 01", "2020-01-01T01:00", "2020-01-01 01:00:00",
              "2019", "2022", "2020-06", "2020-01-01 00:00:00.000", "2020/01", "1/2/2020", "20200102", "xx"]:
        case("label.%s-loc[%s]" % (nm, k), lambda: sx.loc[k])
        case("label.%s-[%s]" % (nm, k), lambda: sx[k])
        case("label.%s-in[%s]" % (nm, k), lambda: k in ix)
    for a, b in [(None, "2020-01-01"), ("2020-01-01", None), ("2020-01", "2020-01"), ("2020-01-02", "2020"), ("2019", "2020-01-01"),
                 (None, "2020-01-03"), ("2020-01-01 00:30", None), ("2021", "2020"), ("2020-02-01", "2020-01-01"),
                 ("2020-01-01", "2021-03-01"), (None, "2019"), ("xx", None)]:
        case("slice.%s-loc[%s:%s]" % (nm, a, b), lambda: sx.loc[a:b])
        case("slice.%s-[%s:%s]" % (nm, a, b), lambda: sx[a:b])
    case("slice.%s-ts-and-str" % nm, lambda: sx.loc[pd.Timestamp("2020-01-01"):"2020-01-01"])
    fx = pd.DataFrame({"a": range(len(ix))}, index=ix)
    case("frame-label.%s-loc[2020-01]" % nm, lambda: fx.loc["2020-01"])
    case("frame-label.%s-loc[:2020-01-01]" % nm, lambda: fx.loc[:"2020-01-01"])
    case("frame-label.%s-[2020-01:2020-01]" % nm, lambda: fx["2020-01":"2020-01"])
    case("frame-label.%s-loc[2020-01-01,a]" % nm, lambda: fx.loc["2020-01-01", "a"])
sh = pd.Series([1, 2, 3], index=H[:3])
case("label.list-exact", lambda: sh.loc[["2020-01-01"]])
case("label.get_loc-partial", lambda: H.get_loc("2020-01-01"))
case("label.get_loc-exact", lambda: H.get_loc("2020-01-01 01:00"))
case("label.get_loc-partial-empty", lambda: H.get_loc("2020-06"))
case("label.get_loc-partial-unsorted", lambda: N.get_loc("2020-01"))
case("label.get_loc-partial-decreasing", lambda: R.get_loc("2020-01"))
case("label.get_loc-missing", lambda: H.get_loc("2019"))
def set_partial(via):
    t = sh.copy()
    if via == "loc":
        t.loc["2020-01-01"] = 9
    elif via == "slice":
        t.loc[:"2020-01-01"] = 9
    else:
        t["2020-01-01"] = 9
    return t
for via in ["loc", "slice", "item"]:
    case("label.set-%s" % via, lambda: set_partial(via))
sd = pd.Series([1, 2, 3], index=pd.DatetimeIndex(["2020-01-01", "2020-01-01", "2020-01-02"]))
case("label.repeated", lambda: sd.loc["2020-01-01"])
case("label.repeated-slice", lambda: sd.loc["2020-01-01":"2020-01-01"])
case("label.repeated-month", lambda: sd.loc["2020-01"])
case("label.before-1685", lambda: sh.loc["1684"])
case("slice.before-1685", lambda: sh.loc["1684":])
case("slice.one-missing-stop", lambda: pd.Series([1], index=pd.DatetimeIndex(["2020-01-01"])).loc["2020-01-01":"2020-01-02"])
s2 = pd.Series([7, 8], index=pd.DatetimeIndex(["2024-01-01", "2024-01-03"]))
case("slice.missing-start", lambda: s2.loc["2024-01-02":"2024-01-03"])
case("slice.missing-start-open", lambda: s2.loc["2024-01-02":])
case("slice.missing-both", lambda: s2["2023-12-31":"2024-01-02"])
case("slice.missing-start-frame", lambda: pd.DataFrame({"a": [7, 8]}, index=s2.index).loc["2024-01-02":"2024-01-03"])

# NaT as a label: None, NaN, NaT and 'NaT' find it
for nm, ix in [("with-nat", T), ("without-nat", D)]:
    sx = pd.Series(range(len(ix)), index=ix)
    case("nat.%s-in-NaT" % nm, lambda: pd.NaT in ix)
    case("nat.%s-in-None" % nm, lambda: None in ix)
    case("nat.%s-in-nan" % nm, lambda: np.nan in ix)
    case("nat.%s-loc-NaT" % nm, lambda: sx.loc[pd.NaT])
    case("nat.%s-loc-str" % nm, lambda: sx.loc["NaT"])

# DatetimeIndex(dtype=)
for d in ["datetime64[us]", "M8[us]", "int64", np.dtype("int64"), "object", "float64", "str", "category", "datetime64",
          "datetime64[D]", "timedelta64[us]"]:
    case("dtype.dti-%s" % (d,), lambda: pd.DatetimeIndex(["2020-01-01"], dtype=d))
case("dtype.index-of-dti-object", lambda: pd.Index(pd.DatetimeIndex(["2020-01-01 03:00"]), dtype=object))
case("dtype.index-of-dti-object-item", lambda: pd.Index(pd.DatetimeIndex(["2020-01-01"]), dtype=object)[0])
case("dtype.index-of-timestamps-object", lambda: pd.Index([pd.Timestamp("2020-01-01"), pd.Timestamp("2020-01-02 03:00")], dtype=object))
case("dtype.index-of-dti-same", lambda: pd.Index(pd.DatetimeIndex(["2020-01-01"]), dtype="datetime64[us]"))
case("dtype.index-strings", lambda: pd.Index(["2020-01-01", None], dtype="datetime64[us]"))
case("dtype.series-astype-object", lambda: [type(v).__name__ for v in pd.Series(pd.to_datetime(["2020-01-01", None])).astype(object).tolist()])

# dropna: a thresh compared as given; how and thresh given at all (None too); how=None checked
g = pd.DataFrame({"t": pd.to_datetime(["2020-01-01", None, None]), "v": [1, 2, None], "w": [1.0, None, None]})
for kw in [dict(thresh=1.5), dict(thresh=2.0), dict(thresh=0.5), dict(thresh=-1), dict(thresh=np.float64(1.5)), dict(thresh=True),
           dict(thresh=None), dict(thresh=float("nan")), dict(thresh=3.5), dict(thresh="1"), dict(how=None), dict(how="any", thresh=None),
           dict(how=None, thresh=None), dict(how=None, thresh=1), dict(thresh=1.5, subset=["t", "v"]), dict(how="all", subset="w")]:
    case("dropna.%s" % sorted(kw.items()), lambda: g.dropna(**kw).index.tolist())
case("dropna.series-how-none", lambda: pd.Series([1, None]).dropna(how=None))

# a mixed frame's transpose holds Python scalars (pandas goes through an object array); a row keeps numpy's
mixed = pd.DataFrame({"t": pd.to_datetime(["2020-01-01"]), "n": [1], "x": [1.5], "b": [True], "s": ["a"],
                      "f": np.array([2.5], dtype="float32")})
case("transpose.types", lambda: [type(v).__name__ for v in mixed.T.iloc[:, 0].tolist()])
case("transpose.values", lambda: mixed.T)
case("transpose.str-int", lambda: type(pd.DataFrame({"s": ["a"], "n": [1]}).T.iloc[1, 0]).__name__)
case("transpose.row-keeps-numpy", lambda: type(mixed.iloc[0]["n"]).__name__)

# datetime64[us] from strings, numbers and dates; setting and filling with strings
for v in ["2020-01-01", "2020-01-01 01:02:03.000004", "NaT", "", None, float("nan"), 2.0, np.int64(3), -1, True,
          pd.Timestamp("2020-01-01"), dt.datetime(2020, 1, 1), dt.date(2020, 1, 2), "xx"]:
    case("dtype.series-%r" % (v,), lambda: pd.Series([v], dtype="datetime64[us]"))
case("dtype.series-mixed", lambda: pd.Series(["2020-01-01", dt.datetime(2020, 1, 2), None, 5], dtype="datetime64[us]"))
case("dtype.series-formats", lambda: pd.Series(["2020-01-01", "1/2/2020"], dtype="datetime64[us]"))
case("dtype.series-array", lambda: pd.Series(np.array([1, 2]), dtype="datetime64[us]"))
case("dtype.frame", lambda: pd.DataFrame({"a": ["2020-01-01"]}, dtype="datetime64[us]").dtypes.tolist())
case("dtype.astype-str", lambda: pd.Series(["2020-01-01", "1/2/2020"]).astype("datetime64[us]"))
case("dtype.astype-int", lambda: pd.Series([1, 2]).astype("datetime64[us]"))
st = pd.Series(pd.to_datetime(["2020-01-01", None]))
def mutate(via, v):
    t = st.copy()
    if via == "iloc":
        t.iloc[0] = v
    elif via == "loc":
        t.loc[1] = v
    else:
        t[1] = v
    return t
for via in ["iloc", "loc", "item"]:
    for v in ["2020-01-02", "2020-01-02 03:04", "NaT", "", "xx", 1, dt.date(2020, 1, 3)]:
        case("set.%s-%r" % (via, v), lambda: mutate(via, v))
def frame_loc_set():
    h = pd.DataFrame({"t": st})
    h.loc[0, "t"] = "2020-01-05"
    return h
case("set.frame-loc", frame_loc_set)
for v in ["2020-01-02", "2020-01-02 03:04:05.5", "NaT", "", "1/2/2020", "xx", 1, dt.date(2020, 1, 3)]:
    case("fillna.%r" % (v,), lambda: warned(lambda: st.fillna(v)))
case("fillna.frame", lambda: pd.DataFrame({"t": st}).fillna("2020-01-02"))
case("fillna.frame-dict", lambda: pd.DataFrame({"t": st}).fillna({"t": "2020-01-02"}))

# comparisons with strings pandas reads as NaT
for v in ["NaT", "", "nan", "NaN", "None", "xx", "2020-01-01"]:
    for op in ["__eq__", "__ne__", "__lt__", "__ge__"]:
        case("compare.%s-%r" % (op, v), lambda: getattr(pd.Series(pd.to_datetime(["2020-01-01", None])), op)(v).tolist())
case("compare.list-nat-strings", lambda: (pd.Series(pd.to_datetime(["2020-01-01", "2020-01-02"])) == ["NaT", "2020-01-02"]).tolist())

# NaT's order: only with times; a bare date is pandas' TypeError; anything else Python's
for o in [1, 1.5, "a", None, float("nan"), pd.NaT, pd.Timestamp("2020-01-01"), dt.datetime(2020, 1, 1), dt.date(2020, 1, 1)]:
    for op in ["<", "<=", ">", ">=", "==", "!="]:
        case("nat-order.NaT%s%r" % (op, o), lambda: eval("pd.NaT %s o" % op))
        case("nat-order.%r%sNaT" % (o, op), lambda: eval("o %s pd.NaT" % op))

# an index's fields with NaT: float64, NaN for NaT
ixn = pd.DatetimeIndex(["2020-03-04", None])
for fld in ["year", "month", "day"]:
    case("fields.%s" % fld, lambda: getattr(ixn, fld))
    case("fields.%s-without-nat" % fld, lambda: getattr(ixn[:1], fld))

# Timestamp's properties and methods
ts = pd.Timestamp("2020-01-01 12:00:00.123456")
case("timestamp.day_of_week", lambda: ts.day_of_week)
case("timestamp.dayofweek", lambda: warned(lambda: ts.dayofweek))
case("timestamp.day_of_year", lambda: pd.Timestamp("2020-03-01").day_of_year)
case("timestamp.dayofyear", lambda: warned(lambda: pd.Timestamp("2020-03-01").dayofyear))
case("timestamp.weekday", lambda: ts.weekday())
case("timestamp.isoweekday", lambda: ts.isoweekday())
for spec in ["auto", "hours", "minutes", "seconds", "milliseconds", "microseconds", "nanoseconds", "xx"]:
    case("timestamp.isoformat-%s" % spec, lambda: ts.isoformat(timespec=spec))
case("timestamp.isoformat-sep", lambda: ts.isoformat(" ", "seconds"))
case("timestamp.lt-date", lambda: ts < dt.date(2020, 1, 1))
case("timestamp.date-gt", lambda: dt.date(2020, 1, 1) > ts)
case("timestamp.eq-date", lambda: ts == dt.date(2020, 1, 1))
case("timestamp.lt-int", lambda: ts < 1)

# display: the precision the values need (milliseconds or microseconds); an Index's labels each by itself
for vals in [[dt.datetime(2020, 1, 1, 0, 0, 0, 1000)], [dt.datetime(2020, 1, 1), dt.datetime(2020, 1, 1, 0, 0, 0, 1000)],
             [dt.datetime(2020, 1, 1), dt.datetime(2020, 1, 1, 0, 0, 0, 1500)], [dt.datetime(2020, 1, 1, 0, 0, 1), None],
             [dt.datetime(2020, 1, 1, 5), None], [dt.datetime(2020, 1, 1, 0, 0, 0, 123000), dt.datetime(2020, 1, 1, 0, 0, 0, 10000)],
             [dt.datetime(2020, 1, 1), None]]:
    case("display.series-%s" % len(vals), lambda: pd.Series(vals))
    case("display.index-%s" % len(vals), lambda: pd.DatetimeIndex(vals))
    case("display.index-labels-%s" % len(vals), lambda: pd.Series(range(len(vals)), index=pd.DatetimeIndex(vals)))
    case("display.frame-%s" % len(vals), lambda: pd.DataFrame({"t": vals, "n": range(len(vals))}))

# review of the B88 PR: partial labels selecting columns, a repeated label's get_loc, DatetimeIndex of an
# Index, of integers with dtype=, filling with a dict, strings with a lowercase t
cols = pd.DatetimeIndex(["2020-01-01 00:00", "2020-01-01 01:00", "2020-01-02 00:00"])
case("review.columns-partial", lambda: pd.DataFrame([[0, 1, 2]], columns=cols)["2020-01-01"])
case("review.columns-partial-one", lambda: pd.DataFrame([[0, 1, 2]], columns=pd.DatetimeIndex(["2020-01-01 00:00", "2020-01-02 01:00", "2020-01-03 00:00"]))["2020-01-01"])
case("review.columns-partial-month", lambda: pd.DataFrame([[0, 1, 2]], columns=cols)["2020-01"])
case("review.columns-exact", lambda: pd.DataFrame([[0, 1, 2]], columns=pd.DatetimeIndex(["2020-01-01", "2020-01-02", "2020-01-03"]))["2020-01-01"])
case("review.columns-missing", lambda: pd.DataFrame([[0, 1, 2]], columns=cols)["2021-01-01"])
case("review.get_loc-repeated", lambda: [pd.DatetimeIndex(["2020-01-01", "2020-01-01", "2020-01-02"]).get_loc("2020-01-01"),
                                         pd.DatetimeIndex(["2020-01-01", "2020-01-02", "2020-01-01"]).get_loc("2020-01-01"),
                                         pd.DatetimeIndex(["2020-01-01", "2020-01-02", "2020-01-01"]).get_loc("2020-01-02"),
                                         pd.DatetimeIndex(["2020-01-02", "2020-01-01", "2020-01-01"]).get_loc(pd.Timestamp("2020-01-01")),
                                         pd.DatetimeIndex(["2020-01-01", None, "2020-01-01"]).get_loc("2020-01-01")])
case("review.get_loc-repeated-index", lambda: [pd.Index([1, 1, 2]).get_loc(1), pd.Index([1, 2, 1]).get_loc(1), pd.Index(["a", "a", "b"]).get_loc("a"),
                                               pd.Index([2.0, 1.0, 1.0]).get_loc(1.0), pd.Index([1.0, 1.0, np.nan]).get_loc(1.0)])
case("review.dti-of-index", lambda: [pd.DatetimeIndex(pd.Index(["2020-01-01"]), dtype="datetime64[us]"), pd.DatetimeIndex(pd.Index(["2020-01-01"], name="n")),
                                     pd.DatetimeIndex(pd.Series(["2020-01-02"], name="s"))])
case("review.dti-ints", lambda: [pd.DatetimeIndex([0, 1, -1], dtype="datetime64[us]"), pd.DatetimeIndex(np.array([0, 1]), dtype="datetime64[us]"),
                                 pd.DatetimeIndex([-(2 ** 63), 5], dtype="datetime64[us]")])
case("review.dti-none", lambda: pd.DatetimeIndex(None))
case("review.dti-empty-us", lambda: [pd.DatetimeIndex([], dtype="datetime64[us]"), pd.DatetimeIndex([None], dtype="datetime64[us]")])
sn = pd.Series(pd.to_datetime(["2020-01-01", None]))
s3 = pd.Series(pd.to_datetime(["2020-01-01", None, None]))
for i, v in enumerate([{1: np.nan}, {1: None}, {1: pd.NaT}, {0: np.nan}, {1: 5}, {1: "NaT"}, {1: "x"}, {1: "x", 0: "y"}]):
    case("review.fillna-dict-%d" % i, lambda: warned(lambda: sn.fillna(v)))
for i, v in enumerate([{1: "x", 2: None}, {1: "2020-01-02", 2: "x"}, {1: "2020-01-02", 2: None}, {1: pd.Timestamp("2020-01-02"), 2: "x"}, {1: "2020-01-02", 2: np.nan}]):
    case("review.fillna-dict3-%d" % i, lambda: warned(lambda: s3.fillna(v)))
case("review.fillna-dict-no-missing", lambda: warned(lambda: pd.Series(pd.to_datetime(["2020-01-01"])).fillna({0: 5})))


def set_t():
    s = sn.copy()
    s.iloc[1] = "2020-01-01t01:02:03"
    return s


case("review.set-lowercase-t", set_t)
case("review.fillna-lowercase-t", lambda: sn.fillna("2020-01-01t01:02:03"))
case("review.timestamp-lowercase-t", lambda: pd.Timestamp("2020-01-01t01:02:03"))

# second review of the B88 PR: a lowercase t in a partial label, a dict of integers filling times, DatetimeIndex
# of whole floats with dtype= and of a named datetime Series, skipna's type
sl = pd.Series([10, 20, 30], index=pd.DatetimeIndex(["2020-01-01 01:02:00", "2020-01-01 01:02:03", "2020-01-01 01:03:00"]))
case("review2.partial-lowercase-t", lambda: [sl.loc["2020-01-01t01:02"], sl.loc[:"2020-01-01t01:02"], sl.loc["2020-01-01t01"], "2020-01-01t01:02" in sl.index])
for i, v in enumerate([{0: 0, 1: 2 ** 53 + 1}, {1: 2 ** 53 + 1}, {1: 3, 0: 2.5}, {1: np.int64(3), 0: np.int64(1)}]):
    case("review2.fillna-ints-%d" % i, lambda: warned(lambda: sn.fillna(v).tolist()))
case("review2.fillna-ints-labels", lambda: warned(lambda: [pd.Series(pd.to_datetime(["2020-01-01", None]), index=["a", "b"]).fillna({"a": 1, "b": 3}).tolist(),
                                                          pd.Series(pd.to_datetime(["2020-01-01", None]), index=["a", "b"]).fillna({"b": 3, "c": 4}).tolist()]))
case("review2.dti-floats", lambda: [pd.DatetimeIndex([0.0, 1.0, -1.0], dtype="datetime64[us]"), pd.DatetimeIndex([np.nan, 1.0], dtype="datetime64[us]"),
                                    pd.DatetimeIndex(np.array([0.0, 2.0]), dtype="datetime64[us]")])
case("review2.dti-series-name", lambda: [pd.DatetimeIndex(pd.Series(pd.to_datetime(["2020-01-01"]), name="date")).name,
                                         pd.DatetimeIndex(pd.Series(pd.to_datetime(["2020-01-01"]), name="date"), name="x").name])
for f in ["sum", "mean", "min", "max"]:
    case("review2.skipna-%s" % f, lambda: [warned(lambda: getattr(sn, f)(skipna=None)), warned(lambda: getattr(pd.Series([1.0, None]), f)(skipna=1)),
                                           warned(lambda: getattr(pd.DataFrame({"a": [1.0, None]}), f)(skipna="x")), getattr(pd.Series([1.0, None]), f)(skipna=np.bool_(False))])

# third review of the B88 PR: day-first partial labels, a dict of integers past int64 filling times, int64's
# minimum as NaT in DatetimeIndex and Series with dtype=, an ISO hour in DatetimeIndex
sd = pd.Series([10, 20, 30], index=pd.DatetimeIndex(["2020-02-13 00:00", "2020-02-13 01:00", "2020-02-14 00:00"]))
case("review3.partial-day-first", lambda: [sd.loc["13/2/2020"], sd.loc[:"13/2/2020"], sd.loc["2/13/2020"], sd.loc["13/2/2020 01:00"]])
for i, v in enumerate([{1: 2 ** 64 + 13}, {0: 1, 1: 2 ** 64 + 13}, {1: -2 ** 63 - 1}, {0: 1, 1: 2 ** 63}, {1: 2 ** 63}]):
    case("review3.fillna-big-%d" % i, lambda: warned(lambda: s3.fillna(v).tolist() if i != 1 and i != 3 else sn.fillna(v).tolist()))
case("review3.nat-sentinel", lambda: [pd.DatetimeIndex([float(-(2 ** 63)), 1.0], dtype="datetime64[us]"), pd.Series([-(2 ** 63), 1], dtype="datetime64[us]"),
                                      pd.Series([float(-(2 ** 63)), 1.0], dtype="datetime64[us]")])
case("review3.dti-hour", lambda: [pd.DatetimeIndex(["2020-01-01T01"]), pd.DatetimeIndex(["2020-01-01 01"]), pd.Timestamp("2020-01-01T23")])
case("review3.dti-hour-25", lambda: pd.Timestamp("2020-01-01T25"))
