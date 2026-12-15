# Alignment on date-like labels (#15948): data whose labels are Timestamps, datetimes, dates or date strings (dict
# keys, or a Series' index, a DatetimeIndex among them) placed on an explicit index= of each of those kinds, by
# Series(dict, index=), Series(Series, index=), DataFrame({k: Series}, index=) and DataFrame({k: dict}, index=), with
# and without dtype=. pandas matches some kinds of label across and not others (a str index never finds a time, a
# DatetimeIndex finds a list of strings only when all of them read as times, a nested dict's keys only by equality):
# each cell is printed with its values, dtype, and the index's dtype and labels.  (np.datetime64 and Series.reindex
# are not in Sagebrush: the oracle, probed by hand, treats them as a DatetimeIndex and as Series(Series, index=).)
import datetime as dt
import pandas as pd
from _cases import case

DAYS = [(2024, 1, 1), (2024, 1, 2)]
WANT = [(2024, 1, 2), (2024, 1, 1), (2024, 1, 3)]

KINDS = {
    "ts": lambda d: pd.Timestamp(*d),
    "datetime": lambda d: dt.datetime(*d),
    "date": lambda d: dt.date(*d),
    "str": lambda d: "%04d-%02d-%02d" % d,
}


def labels(kind, days):
    if kind == "dtindex":
        return pd.DatetimeIndex([KINDS["ts"](d) for d in days])
    return [KINDS[kind](d) for d in days]


def series_of(obj):
    return (obj.tolist(), str(obj.dtype), str(obj.index.dtype), [repr(v) for v in obj.index.tolist()])


def frame_of(obj):
    return series_of(obj["x"])


TARGETS = ["ts", "dtindex", "datetime", "date", "str"]
SOURCES = ["ts", "datetime", "date", "str"]

for src in SOURCES:
    for tgt in TARGETS:
        cell = "%s-on-%s" % (src, tgt)
        d = dict(zip(labels(src, DAYS), [1, 2]))
        case("series-dict/" + cell, lambda d=d, tgt=tgt: series_of(pd.Series(d, index=labels(tgt, WANT))))
        case("series-dict-float/" + cell,
             lambda d=d, tgt=tgt: series_of(pd.Series(d, index=labels(tgt, WANT), dtype=float)))
        case("frame-dict/" + cell, lambda d=d, tgt=tgt: frame_of(pd.DataFrame({"x": d}, index=labels(tgt, WANT))))
        case("frame-dict-float/" + cell,
             lambda d=d, tgt=tgt: frame_of(pd.DataFrame({"x": d}, index=labels(tgt, WANT), dtype=float)))

for src in SOURCES + ["dtindex"]:
    for tgt in TARGETS:
        cell = "%s-on-%s" % (src, tgt)
        s = pd.Series([1, 2], index=labels(src, DAYS))
        case("series-series/" + cell, lambda s=s, tgt=tgt: series_of(pd.Series(s, index=labels(tgt, WANT))))
        case("series-series-float/" + cell,
             lambda s=s, tgt=tgt: series_of(pd.Series(s, index=labels(tgt, WANT), dtype=float)))
        case("frame-series/" + cell, lambda s=s, tgt=tgt: frame_of(pd.DataFrame({"x": s}, index=labels(tgt, WANT))))
        case("frame-series-float/" + cell,
             lambda s=s, tgt=tgt: frame_of(pd.DataFrame({"x": s}, index=labels(tgt, WANT), dtype=float)))

# the issue's two witnesses
case("issue-series-dict", lambda: pd.Series({pd.Timestamp("2024-01-01"): 1, pd.Timestamp("2024-01-02"): 2},
                                            index=["2024-01-01", "2024-01-03"]).tolist())
case("issue-frame-series", lambda: pd.DataFrame({"x": pd.Series([1, 2], index=pd.DatetimeIndex(["2024-01-01", "2024-01-02"]))},
                                                index=[dt.date(2024, 1, 2), dt.date(2024, 1, 1)], dtype=float)["x"].tolist())

# a list of labels of mixed kinds on a DatetimeIndex, and on an index of dates or of mixed objects
T1, T2 = pd.Timestamp(2024, 1, 1), pd.Timestamp(2024, 1, 2)
D1, D2 = dt.date(2024, 1, 1), dt.date(2024, 1, 2)
ON = {
    "dtindex": pd.Series([1, 2], index=pd.DatetimeIndex([T1, T2])),
    "dates": pd.Series([1, 2], index=[D1, D2]),
    "mixed": pd.Series([1, 2, 3], index=pd.Index([D1, "foo", T2], dtype=object)),
    "ts-object": pd.Series([1, 2], index=pd.Index([T1, T2], dtype=object)),
}
EDGES = {
    "str-and-junk": ["2024-01-02", "x"],
    "ts-and-junk": [T2, "x"],
    "str-and-int": ["2024-01-02", 5],
    "date-and-junk": [D2, "x"],
    "date-and-ts": [D2, T1],
    "date-and-str": [D2, "2024-01-01"],
    "str-formats": ["2024-01-02T00:00", "2024-01-01 00:00:00"],
    "str-and-none": ["2024-01-02", None],
    "str-and-nan": ["2024-01-02", float("nan")],
    "ts-and-none": [T2, None],
    "datetime-off": [dt.datetime(2024, 1, 2, 0, 0, 1), T1],
    "dtindex": pd.DatetimeIndex([T2, T1]),
    "dates": [D2, D1],
    "ts": [T2, T1],
    "str": ["2024-01-02", "2024-01-01"],
    "foo-and-date": ["foo", D1],
}
for on, s in ON.items():
    for name, target in EDGES.items():
        case("edge/%s-on-%s" % (name, on), lambda s=s, target=target: pd.Series(s, index=target).tolist())
        case("edge-frame-float/%s-on-%s" % (name, on),
             lambda s=s, target=target: pd.DataFrame({"x": s}, index=target, dtype=float)["x"].tolist())
