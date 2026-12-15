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

# missing labels (#15967): the target's (None, NaN, NaT, and the strings pandas reads as NaT) and the source's
# (a NaT, None or NaN key) across the four constructors, with and without dtype=. None, NaN and NaT are told apart:
# NaT finds a DatetimeIndex's NaT, a str index's NaN is found by NaN (and None among strings), an index of objects
# finds None and NaN by each other; a target of strings with a None or NaN is read as times on a DatetimeIndex, with
# a NaT it is not; a nested dict on a target holding a missing label aligns as the other constructors do
A, B = "2024-01-01", "2024-01-02"
TA, TB = pd.Timestamp(A), pd.Timestamp(B)
DA, DB = dt.date(2024, 1, 1), dt.date(2024, 1, 2)
N = pd.NaT
NAN = float("nan")


def out(obj):
    return (obj.tolist(), str(obj.dtype))


SRC = {
    "ts": {TA: 1, TB: 2},
    "ts-nat": {TA: 1, N: 2},
    "ts-none": {TA: 1, None: 2},
    "ts-nan": {TA: 1, NAN: 2},
    "date": {DA: 1, DB: 2},
    "date-none": {DA: 1, None: 2},
    "date-nat": {DA: 1, N: 2},
    "str": {A: 1, B: 2},
    "str-none": {A: 1, None: 2},
}
MISS = {"none": None, "nan": NAN, "nat": N, "sNaT": "NaT", "sNaN": "NaN", "snan": "nan", "empty": ""}
TGT = {"str": [A, B], "str-junk-none": [A, "x", None], "str-junk-nan": [A, "x", NAN], "str-blank-none": [A, " ", None]}
for mn, m in MISS.items():
    TGT["str-" + mn] = [A, m]
    TGT["ts-" + mn] = [TA, m]
    TGT["date-" + mn] = [DA, m]
    TGT[mn] = [m]
CTORS = {
    "series-dict": lambda d, t, f: pd.Series(d, index=t, dtype=f),
    "series-series": lambda d, t, f: pd.Series(pd.Series(d), index=t, dtype=f),
    "frame-series": lambda d, t, f: pd.DataFrame({"x": pd.Series(d)}, index=t, dtype=f)["x"],
    "frame-dict": lambda d, t, f: pd.DataFrame({"x": d}, index=t, dtype=f)["x"],
}
for sn, d in SRC.items():
    for tn, t in TGT.items():
        for cn, c in CTORS.items():
            for f in [None, float]:
                case("missing/%s%s/%s-on-%s" % (cn, "-float" if f else "", sn, tn),
                     lambda c=c, d=d, t=t, f=f: out(c(d, t, f)))

# strings a DatetimeIndex's target holds beside a date string: pandas' NaT strings, blanks, junk, a day first (a
# format Sagebrush can't read yet, "Jan 1 2024", "2024-01" or "junk1", is refused: test_unsupported.py)
NATTED = pd.Series([1, 2], index=pd.DatetimeIndex([A, None]))
for st in ["NaT", "nat", "NAT", "NaN", "nan", "NAN", "Nan", "", " ", "x", "None", "null", "NA", "31/01/2024",
           "13/01/2024", "01/02/2024", "20240101"]:
    case("strings/%r" % st, lambda st=st: pd.Series(NATTED, index=[A, st]).tolist())

# the reviews' witnesses (#15967)
D = DA
s = pd.Series([1, 2], index=[TA, N])
dup = pd.Series([1, 2], index=[TA, TA])
WITNESS = {
    "codex1-dict": lambda: pd.Series({TA: 1, N: 2}, index=[TA, N]),
    "codex1-series": lambda: pd.Series(s, index=[A, "NaT"]),
    "codex2": lambda: pd.DataFrame({"x": {TA: 1}}, index=[A, None])["x"],
    "codex2-float": lambda: pd.DataFrame({"x": {TA: 1}}, index=[A, None], dtype=float)["x"],
    "codex3-frame": lambda: pd.DataFrame({"x": {TA: 1, N: 2}}, index=[None])["x"],
    "codex3-dict": lambda: pd.Series({D: 1, None: 2}, index=[N]),
    "codex3-none-nan": lambda: pd.Series({D: 1, None: 2, NAN: 3}, index=[None]),
    "codex4": lambda: pd.Series({TA: 1}, index=[A, N]),
    "codex5-x": lambda: pd.Series({TA: 1}, index=[A, "x"]),
    "codex6-NaN": lambda: pd.Series(pd.Series([1], index=[TA]), index=[A, "NaN"]),
    "codex6-dayfirst": lambda: pd.Series(pd.Series([1], index=[TA]), index=[A, "31/01/2024"]),
    "codex6-blank": lambda: pd.Series({TA: 1}, index=[A, " "]),
    "codex7": lambda: pd.Series(dup, index=[A, "x"]),
    "codex8": lambda: pd.Series(dup, index=[D, D]),
    "codex9-ts": lambda: pd.Series({D: 1, TB: 2}, index=[TA, TB]),
    "codex9-nat": lambda: pd.Series({D: 1, N: 2}, index=[TA, N]),
    "codex10": lambda: pd.Series({TA: 1, TB: None}, index=[B]),
    "codex11": lambda: pd.Series(pd.Series([TA], index=[TA]), index=[A, "x"]),
    "tests4-none": lambda: pd.DataFrame({"a": {TB: 20, pd.Timestamp(2024, 1, 3): 30}},
                                        index=["2024-01-02", None, "2024-01-03"])["a"],
    "tests4-nan": lambda: pd.DataFrame({"a": {TB: 20, pd.Timestamp(2024, 1, 3): 30}}, index=["2024-01-02", NAN])["a"],
    "date-midnight-nat": lambda: pd.DataFrame({"a": {DB: 20}}, index=[N, TB])["a"],
}
for wn, fn in WITNESS.items():
    case("witness/" + wn, lambda fn=fn: out(fn()))
