# Alignment on date-like labels (#15948): data whose labels are Timestamps, datetimes, dates or date strings (dict
# keys, or a Series' index, a DatetimeIndex among them) placed on an explicit index= of each of those kinds, by
# Series(dict, index=), Series(Series, index=), DataFrame({k: Series}, index=) and DataFrame({k: dict}, index=), with
# and without dtype=. pandas matches some kinds of label across and not others (a str index never finds a time, a
# DatetimeIndex finds a list of strings only when all of them read as times, a nested dict's keys only by equality):
# each cell is printed with its values, dtype, and the index's dtype and labels.  (np.datetime64 and Series.reindex
# are not in Sagebrush: the oracle, probed by hand, treats them as a DatetimeIndex and as Series(Series, index=).)
import datetime as dt
import numpy as np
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
# format Sagebrush can't read yet, "Jan 1 2024" or "2024-01", is refused: test_unsupported.py)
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
    "review-none": lambda: pd.DataFrame({"a": {TB: 20, pd.Timestamp(2024, 1, 3): 30}},
                                        index=["2024-01-02", None, "2024-01-03"])["a"],
    "review-nan": lambda: pd.DataFrame({"a": {TB: 20, pd.Timestamp(2024, 1, 3): 30}}, index=["2024-01-02", NAN])["a"],
    "date-midnight-nat": lambda: pd.DataFrame({"a": {DB: 20}}, index=[N, TB])["a"],
}
for wn, fn in WITNESS.items():
    case("witness/" + wn, lambda fn=fn: out(fn()))


def missing_keys_grid():
    # missing keys in the source (#15967 reviews): None, NaN, NaT and None+NaN beside int, float, str, date, Timestamp
    # and mixed keys, on targets of each missing kind (alone, together, beside a label of each kind) and on the
    # source's own labels as an object index (as given and reversed), by the four constructors with and without
    # dtype=. pandas: a target equal to the index (None and NaN alike) is the index itself; else a missing label
    # finds only one of its kind, the target's taking its dtype's (NaN in a float or str target, NaT in a datetime
    # one, a list of only missing labels with a NaT being datetime64)
    A, B = "2024-01-01", "2024-01-02"
    T, U = pd.Timestamp(A), pd.Timestamp(B)
    D, E = dt.date(2024, 1, 1), dt.date(2024, 1, 2)
    N = pd.NaT
    NAN = float("nan")
    BASE = {"int": [1, 2], "float": [1.5, 2.5], "str": ["a", "b"], "date": [D, E], "ts": [T, U], "mixed": [1, "a"]}
    ADD = {"": [], "+none": [None], "+nan": [NAN], "+nat": [N], "+none+nan": [None, NAN]}
    TGT = {"nan": [NAN], "none": [None], "nat": [N], "none-nan": [None, NAN], "nat-none": [N, None]}
    for xn, x in {"1": 1, "a": "a", "date": D, "ts": T, "dstr": A, "flt": 1.5}.items():
        TGT[xn + "-nan"] = [x, NAN]
        TGT[xn + "-none"] = [x, None]
        TGT[xn + "-nat"] = [x, N]
    CTORS = {
        "sd": lambda d, t: pd.Series(d, index=t),
        "ss": lambda d, t: pd.Series(pd.Series(d), index=t),
        "fs": lambda d, t: pd.DataFrame({"x": pd.Series(d)}, index=t)["x"],
        "fd": lambda d, t: pd.DataFrame({"x": d}, index=t)["x"],
        "sd-float": lambda d, t: pd.Series(d, index=t, dtype=float),
        "ss-float": lambda d, t: pd.Series(pd.Series(d), index=t, dtype=float),
        "fs-float": lambda d, t: pd.DataFrame({"x": pd.Series(d)}, index=t, dtype=float)["x"],
        "fd-float": lambda d, t: pd.DataFrame({"x": d}, index=t, dtype=float)["x"],
    }
    for bn, base in BASE.items():
        for an, add in ADD.items():
            keys = base + add
            d = dict(zip(keys, range(10, 10 + 10 * len(keys), 10)))
            tg = dict(TGT)
            tg["same-obj"] = pd.Index(list(d), dtype=object)
            tg["rev-obj"] = pd.Index(list(d)[::-1], dtype=object)
            for tn, t in tg.items():
                for cn, c in CTORS.items():
                    case("g4/%s/%s%s-on-%s" % (cn, bn, an, tn), lambda c=c, d=d, t=t: c(d, t).tolist())


missing_keys_grid()


def object_index_grid():
    # an object index (dtype=object) holding None, NaN or NaT beside other labels, and the reviews' reproductions
    # (the TESTS, Codex and numeric review rounds on #15967), each as pandas gives it
    A, B = "2024-01-01", "2024-01-02"
    T, U = pd.Timestamp(A), pd.Timestamp(B)
    D, E = dt.date(2024, 1, 1), dt.date(2024, 1, 2)
    N = pd.NaT
    NAN = float("nan")
    OSRC = {"1-nan-a": [1, NAN, "a"], "1-none-a": [1, None, "a"], "1-none-nan": [1, None, NAN], "d-none-z": [D, None, "z"],
            "d-nan-z": [D, NAN, "z"], "a-none-b": ["a", None, "b"], "1-nat-a": [1, N, "a"], "none-nan-nat": [None, NAN, N],
            "d-none": [D, None], "d-nan": [D, NAN], "d-e-none": [D, E, None], "d-none-nan": [D, None, NAN], "d-nat": [D, N]}
    OTGT = {"nan": [NAN], "none": [None], "nat": [N], "nan-none": [NAN, None], "none-nan": [None, NAN], "none-a": [None, "a"],
            "nan-a": [NAN, "a"], "none-1": [None, 1], "nan-1": [NAN, 1], "nat-none": [N, None], "nat-nan": [N, NAN],
            "1-none-a-nan": [1, None, "a", NAN], "d-nan": [D, NAN], "d-none": [D, None], "d-nat": [D, N],
            "none-none": [None, None], "nan-nan": [NAN, NAN], "nat-a": [N, "a"], "d-nan-none": [D, NAN, None]}
    for sn, src in OSRC.items():
        s = pd.Series(range(10, 10 + 10 * len(src), 10), index=pd.Index(src, dtype=object))
        d = dict(zip(src, range(10, 10 + 10 * len(src), 10)))
        for tn, t in OTGT.items():
            case("object/ss/%s-on-%s" % (sn, tn), lambda s=s, t=t: pd.Series(s, index=t).tolist())
            case("object/fs/%s-on-%s" % (sn, tn), lambda s=s, t=t: pd.DataFrame({"x": s}, index=t)["x"].tolist())
            case("object/sd/%s-on-%s" % (sn, tn), lambda d=d, t=t: pd.Series(d, index=t).tolist())
            case("object/fd/%s-on-%s" % (sn, tn), lambda d=d, t=t: pd.DataFrame({"x": d}, index=t)["x"].tolist())

    R = {}
    # the TESTS review (comment 7731110560)
    for src in [[1, NAN, "a"], [1, None, NAN], [1, None, "a"]]:
        s = pd.Series([10, 20, 30], index=pd.Index(src, dtype=object))
        for t in [[NAN], [NAN, None], [None, NAN], [None], [1, None, "a", NAN]]:
            R["review %r on %r" % (src, t)] = lambda s=s, t=t: pd.Series(s, index=t)
    # Codex (comment 7731148636)
    data = {A: 10, None: 20}
    for name, idx in [("same", pd.Index(list(data), dtype=object)), ("reordered", pd.Index([None, A], dtype=object)),
                      ("same-nan", pd.Index([A, NAN], dtype=object)), ("reordered-nan", pd.Index([NAN, A], dtype=object))]:
        R["codex equal-index %s dict" % name] = lambda idx=idx: pd.Series(data, index=idx)
        R["codex equal-index %s series" % name] = lambda idx=idx: pd.Series(pd.Series(data), index=idx)
        R["codex equal-index %s frame-dict" % name] = lambda idx=idx: pd.DataFrame({"x": data}, index=idx)["x"]
    R["codex dup ts on dup str"] = lambda: pd.Series(pd.Series([1, 2], index=[T, T]), index=[A, A])
    R["codex dup ts on dup date"] = lambda: pd.Series(pd.Series([1, 2], index=[T, T]), index=[D, D])
    R["codex date+ts keys on ts"] = lambda: pd.Series({D: 1, T: 2}, index=[T])
    R["codex date+ts keys on ts,ts2"] = lambda: pd.Series({D: 1, T: 2}, index=[T, U])
    R["codex ts+date keys on ts"] = lambda: pd.Series({T: 1, D: 2}, index=[T])
    R["codex date+ts keys on ts,date"] = lambda: pd.Series({D: 1, T: 2}, index=[T, D])
    R["codex nat source on str,none"] = lambda: pd.Series(pd.Series([1], index=[N]), index=[A, None])
    R["codex nat source on str,nan"] = lambda: pd.Series(pd.Series([1], index=[N]), index=[A, NAN])
    R["codex nat key on str,nat"] = lambda: pd.Series({N: 1}, index=[A, N])
    # the numeric review (comments at 33a04e8c and 783bde72)
    R["numeric ts key on str,...,nat"] = lambda: pd.Series({U: 1.5}, index=[A, "2024-03-05", B, N])
    R["numeric nan key mixed"] = lambda: pd.Series({"a": 2, "b": 7, np.nan: 2, N: 2}, index=[1, np.nan])
    R["numeric nan label series"] = lambda: pd.Series(pd.Series([2, 2, 1.5], index=["a", 1, np.nan]), index=["b", "c", "a", np.nan])
    dd = {D: -1, E: 1.5, dt.date(2024, 3, 5): 7, np.nan: 1.5}
    R["numeric date+nan keys on nan,1"] = lambda: pd.Series(dd, index=[np.nan, 1])
    R["numeric date+nan keys on none"] = lambda: pd.Series(dd, index=[None])
    R["numeric int+none keys on nat"] = lambda: pd.Series({1: 2, 2: 2, None: 7}, index=[N])
    R["numeric nested nan+none keys"] = lambda: pd.DataFrame({"a": dict(zip(["2024-01-02", "2024-03-05", np.nan, None], [-1, 7, 7, -1]))},
                                                             index=[1, "nat"])["a"]
    R["numeric dup ts on its strings"] = lambda: pd.Series(pd.Series([0, 1, 2], index=pd.Index([U, T, U])), index=[str(U), str(T), str(U)])
    R["numeric non-iso with none"] = lambda: pd.Series({U: 1}, index=["2024/01/02", None])
    R["numeric nested non-iso with nan"] = lambda: pd.DataFrame({"x": {dt.datetime(2024, 1, 2): 1}}, index=["2024/01/02", np.nan])["x"]
    for name, fn in R.items():
        case("review/" + name, lambda fn=fn: (fn().tolist(), str(fn().dtype)))


object_index_grid()


def equal_day_grid():
    # the master merge after #17833 (#15967): a nested dict's keys are matched by equality alone even where the index
    # equals the target as Index.equals has it (a Timestamp key on a date label, a date key on a DatetimeIndex), and
    # an object index of dates is read as times only by a Series, not by a nested dict, on a DatetimeIndex; a target
    # string with a word no date holds is no time (none of the strings is read)
    day = (2024, 3, 5)
    keys = {"ts": pd.Timestamp(*day), "datetime": dt.datetime(*day), "date": dt.date(*day)}
    tgts = {"date": [dt.date(*day)], "ts": [pd.Timestamp(*day)], "dtindex": pd.DatetimeIndex([pd.Timestamp(*day)]),
            "datetime": [dt.datetime(*day)]}
    for kn, k in keys.items():
        for tn, t in tgts.items():
            for f in [None, float]:
                case("equal-day/frame-dict%s/%s-on-%s" % ("-float" if f else "", kn, tn),
                     lambda k=k, t=t, f=f: frame_of(pd.DataFrame({"x": {k: 7}}, index=t, dtype=f)))
                case("equal-day/frame-series%s/%s-on-%s" % ("-float" if f else "", kn, tn),
                     lambda k=k, t=t, f=f: frame_of(pd.DataFrame({"x": pd.Series([7], index=[k])}, index=t, dtype=f)))
    two = pd.DatetimeIndex(["2024-01-01", "2024-01-02"])
    dates = [dt.date(2024, 1, 2), dt.date(2024, 1, 1)]
    for f in [None, float]:
        sfx = "-float" if f else ""
        case("dates-on-times/frame-dict%s" % sfx,
             lambda f=f: frame_of(pd.DataFrame({"x": dict(zip(dates, [1.5, 7]))}, index=two, dtype=f)))
        case("dates-on-times/frame-series%s" % sfx,
             lambda f=f: frame_of(pd.DataFrame({"x": pd.Series([1.5, 7], index=dates)}, index=two, dtype=f)))
        case("dates-on-times/series-dict%s" % sfx, lambda f=f: series_of(pd.Series(dict(zip(dates, [1.5, 7])), index=two, dtype=f)))
        case("dates-on-times/series-series%s" % sfx,
             lambda f=f: series_of(pd.Series(pd.Series([1.5, 7], index=dates), index=two, dtype=f)))
    on_time = pd.Series([1], index=pd.DatetimeIndex(["2024-01-01"]))
    for st in ["junk1", "item", "noon", "tomorrow", "1 jan 2024 xyz", "Jan 1 2024 EST", "NaT ", " nat"]:
        case("foreign-word/series-series/%r" % st, lambda st=st: out(pd.Series(on_time, index=["2024-01-01", st])))
        case("foreign-word/series-dict/%r" % st,
             lambda st=st: out(pd.Series({pd.Timestamp("2024-01-01"): 1}, index=["2024-01-01", st])))


equal_day_grid()


def parser_words_grid():
    # strings pandas reads as times with a word of its parser's (#15967 Codex HOLD at 070a4889): quarters, am/pm and
    # hour, minute and second words, which Sagebrush doesn't read and refuses (test_unsupported.py's
    # align.str-target-quarter and the others), here beside a string with a word no time holds ('junk1', 'item1'),
    # when pandas reads none of the target's strings as times; and the words no time holds beside a date string
    quarters = ["2024Q1", "2024q1", "2024-Q1", "2024-q1", "1Q2024", "1q2024", "1Q24", "1q24", "24Q1", "24q1", "1Q-2024",
                "1q-24", "2024Q2", "2024Q3", "2024Q4"]
    alone = ["12a", "12p", "12a.m.", "3 p.m.", "12:00P", "1:15 p", "1:30:00 a.m.", "1hour", "1minute", "1second"]
    ampm = ["2024-01-01 " + x for x in ["1 a", "1 P", "1a.m.", "1p.m.", "1:30 a.m.", "1:30 p.m.", "12 a.m.", "12 p.m.",
                                        "1a", "1p", "1A", "1P", "12a", "12p", "1 p.m.", "1 a.m."]]
    units = ["2024-01-01 " + x for x in ["1 hour 2 minutes 3 seconds", "1 hour", "1 HOURS", "1hour", "1hours",
                                         "1Hour", "1hOuRs", "1minute", "1minutes", "1second", "1seconds", "1 hours"]]
    on_time = pd.Series([7], index=pd.DatetimeIndex(["2024-01-01"]))
    # (and date words with no digit, or a month and year: pandas reads 'Jan', 'January 2024', 'today' and 'now'; a
    # weekday alone it doesn't, which Sagebrush refuses too)
    for st in quarters + alone + ampm + units + ["Jan", "January 2024", "Monday", "today", "now"]:
        case("parser-word/series-series/%r-junk1" % st, lambda st=st: out(pd.Series(on_time, index=[st, "junk1"])))
        case("parser-word/series-dict/item1-%r" % st,
             lambda st=st: out(pd.Series({pd.Timestamp("2024-01-01"): 7}, index=["item1", st, "2024-01-01"])))
        case("parser-word/frame-series-float/%r-x1" % st,
             lambda st=st: frame_of(pd.DataFrame({"x": on_time}, index=["2024-01-01", st, "x1"], dtype=float)))
    for st in ["item1", "junk", "junk1", "x1", "x", "a", "pm", "hour", "Q", "v2", "abc", "item 2024", "2024Q1 item",
               "12 a.m. junk", "1hour x", "Jan 1 2024 foo", "None", "null", "NA", "Nan", "tomorrow", "yesterday", "noon",
               "midnight", "1 day", "1 week", "1 year", "2024 EST"]:
        case("never-a-time/series-series/%r" % st, lambda st=st: out(pd.Series(on_time, index=["2024-01-01", st])))
        case("never-a-time/series-dict/%r" % st,
             lambda st=st: out(pd.Series({pd.Timestamp("2024-01-01"): 7}, index=[st, "2024-01-01"])))
        case("never-a-time/frame-dict-float/%r" % st,
             lambda st=st: frame_of(pd.DataFrame({"x": {pd.Timestamp("2024-01-01"): 7}}, index=["2024-01-01", st],
                                                 dtype=float)))
    # (a date-like string with such a word: the constructors from a Series or dict refuse (test_unsupported's
    # align.str-target-date-like-word, #15967 Codex round 3), a frame's dict column finds no time either)
    for st in ["2024-01-01 foo", "2024-01-01 junk", "2024-01-01 1 day", "2024-01-01 12:00 EST"]:
        case("never-a-time/frame-dict-float/%r" % st,
             lambda st=st: frame_of(pd.DataFrame({"x": {pd.Timestamp("2024-01-01"): 7}}, index=["2024-01-01", st],
                                                 dtype=float)))


parser_words_grid()
