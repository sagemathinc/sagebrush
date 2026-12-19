# Missing labels when setting aligns a Series value on labels (issue #17832).  .loc, df[col] = and the constructors'
# index= align as pandas' reindex: equal indexes (pandas' equals: None and a float NaN of any width alike) set by
# position; else the value's labels must be unique, and each label is found as pandas' get_indexer finds it: None only
# None, a Python float NaN (a float or str index's NaN) any Python float NaN, NaT only NaT, a complex NaN one with the
# same parts, any other NaN (numpy's float64, float32, a Decimal NaN) only itself; a DatetimeIndex reads an object or
# str index as times where pandas converts it (strings that all parse, or times and dates; None and NaN then NaT).
# s[mask] = Series aligns as pandas' left join instead: with both indexes unique, by those keys with no conversion;
# else every missing label alike, and where a label then finds two values pandas sets the values by position.
import decimal
import math

import numpy as np
import pandas as pd
from _cases import case

S = pd.Series
D = pd.DataFrame
NaT = pd.NaT
nan = float("nan")


def O(*labels):
    return pd.Index(list(labels), dtype=object)


def DT(*labels):
    return pd.DatetimeIndex(list(labels))


def lab(v):
    if v is NaT:
        return "NaT"
    if isinstance(v, float) and math.isnan(v):
        return "nan"
    return str(v)


def val(v):
    return "nan" if isinstance(v, float) and math.isnan(v) else repr(float(v))


def shown(s):
    # (the dtype, then label:value pairs: free of the repr's own spacing)
    return "%s %s" % (s.dtype, " ".join("%s:%s" % (lab(k), val(x)) for k, x in zip(list(s.index), s.tolist())))


TARGETS = {
    "dt-nat-mid": lambda: DT("2024-01-01", None, "2024-01-03"),
    "dt-nat-first": lambda: DT(None, "2024-01-02", "2024-01-03"),
    "str-empty": lambda: pd.Index(["a", "b", ""]),
    "obj-none": lambda: O("a", None, 3),
    "obj-nan": lambda: O("a", nan, "c"),
    "flt-nan": lambda: pd.Index([1.5, nan, 3.5]),
}
VALUES = {
    "nat": lambda: S([5., 6.], index=DT(None, "2024-01-01")),
    "none": lambda: S([5., 6.], index=O(None, "a")),
    "nanlab": lambda: S([5., 6.], index=[nan, 10]),
}
MASKS = {"all": [True, True, True], "mid": [False, True, False], "ends": [True, False, True]}


def put(target, mask, how, value):
    s = S([1., 2., 3.], index=TARGETS[target]())
    m = np.array(MASKS[mask])
    if how == "loc":
        s.loc[m] = VALUES[value]()
    else:
        s[m] = VALUES[value]()
    return shown(s)


# --- the 30 silent wrong values the issue lists
for t, m, how, v in [
        ("dt-nat-mid", "all", "loc", "none"), ("dt-nat-mid", "all", "loc", "nanlab"),
        ("dt-nat-mid", "all", "br", "none"), ("dt-nat-mid", "all", "br", "nanlab"),
        ("dt-nat-mid", "mid", "loc", "none"), ("dt-nat-mid", "mid", "loc", "nanlab"),
        ("dt-nat-mid", "mid", "br", "none"), ("dt-nat-mid", "mid", "br", "nanlab"),
        ("dt-nat-first", "all", "loc", "none"), ("dt-nat-first", "all", "loc", "nanlab"),
        ("dt-nat-first", "all", "br", "none"), ("dt-nat-first", "all", "br", "nanlab"),
        ("dt-nat-first", "ends", "loc", "none"), ("dt-nat-first", "ends", "loc", "nanlab"),
        ("dt-nat-first", "ends", "br", "none"), ("dt-nat-first", "ends", "br", "nanlab"),
        ("str-empty", "all", "loc", "nat"), ("str-empty", "ends", "loc", "nat"),
        ("obj-none", "all", "loc", "nanlab"), ("obj-none", "all", "br", "nanlab"),
        ("obj-none", "mid", "loc", "nanlab"), ("obj-none", "mid", "br", "nanlab"),
        ("obj-nan", "all", "loc", "none"), ("obj-nan", "all", "br", "none"),
        ("obj-nan", "mid", "loc", "none"), ("obj-nan", "mid", "br", "none"),
        ("flt-nan", "all", "loc", "none"), ("flt-nan", "all", "br", "none"),
        ("flt-nan", "mid", "loc", "none"), ("flt-nan", "mid", "br", "none")]:
    case("issue.%s.%s.%s.%s" % (t, m, how, v), lambda t=t, m=m, how=how, v=v: put(t, m, how, v))

# (the same labels, of one kind on both sides, still meet; and a mask's br form on a str index)
for t, m, how, v in [("dt-nat-mid", "all", "loc", "nat"), ("dt-nat-first", "ends", "br", "nat"),
                     ("str-empty", "all", "br", "nat"), ("obj-none", "mid", "loc", "none"),
                     ("obj-nan", "all", "br", "nanlab"), ("flt-nan", "mid", "loc", "nanlab")]:
    case("kin.%s.%s.%s.%s" % (t, m, how, v), lambda t=t, m=m, how=how, v=v: put(t, m, how, v))

# --- a grid: each kind of missing label in the target against each in the value's index, by .loc[:]
GT = {
    "dt": lambda: DT("2024-01-01", None),
    "obj-none": lambda: O("x", None),
    "obj-nan": lambda: O("x", nan),
    "obj-nat": lambda: O("x", NaT),
    "obj-dec": lambda: O("x", decimal.Decimal("nan")),
    "flt": lambda: pd.Index([0.5, nan]),
    "str": lambda: pd.Index(["x", nan], dtype="str"),
    "obj-times": lambda: O(pd.Timestamp("2024-01-01"), None),
}
GV = {
    "dt": lambda: DT(None, "2023-06-01", "2023-06-02"),
    "obj-none": lambda: O(None, "p", "q"),
    "obj-nan": lambda: O(nan, "p", "q"),
    "obj-nat": lambda: O(NaT, "p", "q"),
    "obj-dec": lambda: O(decimal.Decimal("nan"), "p", "q"),
    "flt": lambda: pd.Index([nan, 7.5, 8.5]),
    "str": lambda: pd.Index([nan, "p", "q"], dtype="str"),
}


def grid(t, v):
    s = S([1., 2.], index=GT[t]())
    s.loc[:] = S([5., 6., 7.], index=GV[v]())
    return shown(s)


for t in GT:
    for v in GV:
        case("grid.%s.%s" % (t, v), lambda t=t, v=v: grid(t, v))


# --- equal indexes set by position; reordered ones look each label up
def at(target, value):
    s = S([1.] * len(target), index=target)
    s.loc[:] = S([5., 6., 7.][:len(value)], index=value)
    return shown(s)


case("equal.none-nan", lambda: at(O(None, "a", "b"), O(nan, "a", "b")))
case("equal.none-nan-reordered", lambda: at(O(None, "a", "b"), O(nan, "b", "a")))
case("equal.str-none", lambda: at(pd.Index([nan, "a", "b"], dtype="str"), O(None, "a", "b")))
case("equal.str-none-other", lambda: at(pd.Index([nan, "a", "b"], dtype="str"), O(None, "a", "c")))
case("equal.flt-none-ints", lambda: at(pd.Index([nan, 1.0, 2.0]), O(None, 1, 2)))
case("equal.flt-none-reordered", lambda: at(pd.Index([1.0, 2.0, nan]), O(None, 1.0, 2.0)))
case("equal.times-dt", lambda: at(O(pd.Timestamp("2024-01-01"), nan), DT("2024-01-01", None)))
case("equal.dt-times", lambda: at(DT("2024-01-01", None), O(pd.Timestamp("2024-01-01"), None)))
case("equal.dt-flt-nat-alone", lambda: at(DT(None), pd.Index([nan])))
case("equal.flt-dt-nat-alone", lambda: at(pd.Index([nan]), DT(None)))
case("equal.dt-flt", lambda: at(DT(None, "2024-01-01"), pd.Index([nan, 1.0])))
case("lookup.times-in-dt", lambda: at(O(pd.Timestamp("2024-01-01"), None), DT("2024-01-02", None)))
case("lookup.dt-in-times", lambda: at(DT("2024-01-01", None), O(pd.Timestamp("2024-01-02"), None)))
case("lookup.strings-in-dt", lambda: at(O("2024-01-01", "x"), DT("2024-01-01", None)))
case("lookup.nat-string-in-dt", lambda: at(O("NaT", "x"), DT(None, "2024-01-01")))
case("lookup.none-and-nan-apart", lambda: at(O(None, "a"), O(nan, None)))
case("lookup.nan-and-none-apart", lambda: at(O(nan, "a"), O(None, nan)))
case("lookup.none-twice", lambda: at(O(None, "a"), O(None, None)))
DEC = decimal.Decimal("nan")
case("lookup.decimal-itself", lambda: at(O("x", DEC), O(DEC, "p")))
case("lookup.decimal-another", lambda: at(O("x", DEC), O(decimal.Decimal("nan"), "p")))
case("lookup.complex-another", lambda: at(O("x", complex(nan, 0)), O(complex(nan, 0), "p")))
case("lookup.complex-nan", lambda: at(O("x", complex(nan, 0)), O(nan, "p")))
case("equal.decimal-another", lambda: at(O("x", DEC), O("x", decimal.Decimal("nan"))))
case("equal.decimal-none", lambda: at(O("x", DEC), O("x", None)))
case("equal.complex-none", lambda: at(O("x", complex(nan, 0)), O("x", None)))
case("equal.complex-nan", lambda: at(O("x", complex(nan, 0)), O("x", nan)))
case("equal.nat-none", lambda: at(O("x", NaT), O("x", None)))


# --- the constructors and DataFrame setting align the same way
def paths(target, value):
    s = S([5., 6.], index=value)
    out = [shown(S(s, index=target)), shown(D({"x": s}, index=target)["x"])]
    f = D({"y": [1.] * len(target)}, index=target)
    f["x"] = s
    out.append(shown(f["x"]))
    f = D({"y": [1.] * len(target)}, index=target)
    f.loc[:, "y"] = s
    out.append(shown(f["y"]))
    return out


case("paths.dt-none", lambda: paths(DT("2024-01-01", None), O(None, "a")))
case("paths.dt-nan", lambda: paths(DT("2024-01-01", None), pd.Index([nan, 1.0])))
case("paths.dt-nat", lambda: paths(DT("2024-01-01", None), DT(None, "2024-01-01")))
case("paths.obj-none-nan", lambda: paths(O("a", None), pd.Index([nan, 1.0])))
case("paths.obj-nan-none", lambda: paths(O("a", nan), O(None, "b")))
case("paths.flt-none", lambda: paths(pd.Index([1.5, nan]), O(None, "a")))
case("paths.empty-str-nat", lambda: paths(O("", "b"), DT(None, "2024-01-01")))
case("paths.equal-none-nan", lambda: paths(O(None, "a"), O(nan, "a")))
case("paths.times-dt", lambda: paths(O(pd.Timestamp("2024-01-01"), None), DT("2024-01-02", None)))


# --- labels pandas' equals takes as equal (True and 1), and repeated ones in an equal index, set by position
def bools(target, value):
    s = S([1.] * len(target), index=target)
    s.loc[:] = S([5., 6.], index=value)
    return shown(s)


case("equal.ints-bools", lambda: bools(pd.Index([1, 0]), pd.Index([True, False])))
case("equal.bools-ints", lambda: bools(pd.Index([True, False]), pd.Index([1, 0])))
case("equal.repeated", lambda: bools(pd.Index(["a", "a"]), pd.Index(["a", "a"])))
case("equal.none-repeated", lambda: bools(O(None, None), O(nan, None)))
case("ctor.repeated", lambda: shown(S(S([5., 6.], index=O(None, None)), index=O(None, None))))


# --- a numpy float64 NaN in an object index finds only itself (as a float32 or Decimal NaN does), never a Python
# float NaN, a float index's NaN or None; a Python float NaN in an object index finds a float NaN
F64 = np.float64("nan")


def f64(target_labels, value_index):
    s = S([0.0] * len(target_labels), index=pd.Index(target_labels, dtype=object))
    s.loc[:] = S([float(i + 1) for i in range(len(value_index))], index=value_index)
    return shown(s)


case("f64.obj-nan-src", lambda: f64([F64], O("a", nan, "c")))
case("f64.float-index-src", lambda: f64([F64], pd.Index([1.5, nan, 3.5])))
case("f64.str-none-src", lambda: f64([F64], pd.Index(["a", None, "c"], dtype="str")))
case("f64.mixed-src", lambda: f64([F64], O("a", None, nan, NaT)))
case("f64.same-object", lambda: f64([F64], O("x", F64)))
case("f64.other-f64", lambda: f64([F64], O("x", np.float64("nan"))))
case("f64.float-target-f64-src", lambda: f64([nan], O("x", F64)))
case("f64.float-target-float-src", lambda: f64([nan], O("x", float("nan"))))



# --- the reviews' reproductions: repeated labels under a mask, date strings, Decimal and float32 NaNs, a tuple that
# looks like a missing label, all-missing time labels, complex NaNs, an all-missing result keeping its dtype
TS = pd.Timestamp("2024-01-01")


def put2(target, value, how="loc"):
    s = S([1.] * len(target), index=target)
    v = S([5., 6., 7.][:len(value)], index=value)
    if how == "loc":
        s.loc[:] = v
    elif how == "mask":
        s[np.array([True] * len(target))] = v
    elif how == "first":
        s[np.array([True] + [False] * (len(target) - 1))] = v
    elif how == "last":
        s[np.array([False] * (len(target) - 1) + [True])] = v
    elif how == "ctor":
        s = S(v, index=target)
    elif how == "frame":
        s = D({"a": v}, index=target)["a"]
    elif how == "column":
        f = D({"z": [1.] * len(target)}, index=target)
        f["a"] = v
        s = f["a"]
    return shown(s)


def mask_repeated_ordinary():
    s = S([1., 2., 3.], index=[1, 1, np.nan])
    s[s > 1] = S([5., 6.], index=pd.Index([1, np.float64("nan")], dtype=object))
    return shown(s)


case("review.mask-repeated-ordinary", mask_repeated_ordinary)
case("review.date-strings-loc", lambda: put2(O("2024-01-01", "NaT"), DT(TS, None)))
case("review.date-strings-ctor", lambda: put2(O("2024-01-01", "NaT"), DT(TS, None), "ctor"))
case("review.date-strings-column", lambda: put2(O("2024-01-01", "NaT"), DT(TS, None), "column"))
case("review.dup-source-ctor", lambda: put2(O(nan, "x"), O(None, None), "ctor"))
case("review.dup-source-frame", lambda: put2(O(nan, "x"), O(None, None), "frame"))
case("review.dup-source-column", lambda: put2(O(nan, "x"), O(None, None), "column"))
case("review.repeated-target-mask", lambda: put2(O(None, None), O(nan, "x"), "mask"))
case("review.repeated-target-mask-two", lambda: put2(O(None, None, "x"), O(nan, None), "mask"))
case("review.mask-times", lambda: put2(O(TS, None), DT(None, TS), "mask"))
case("review.loc-times", lambda: put2(O(TS, None), DT(None, TS), "loc"))
case("review.decimal-not-nat", lambda: put2(O(TS, decimal.Decimal("NaN")), DT(TS, None)))
case("review.float32-equal", lambda: put2(O(np.float32("nan"), "x"), O(None, "x")))
case("review.tuple-mask", lambda: put2(O(None, "x"), O(("NaN", "None"), None), "mask"))
case("review.tuple-loc", lambda: put2(O(None, "x"), O(("NaN", "None"), None)))
case("review.nat-none-times", lambda: put2(O(NaT, None), DT(None, TS)))
case("review.float-nan-mask-nat", lambda: put2(pd.Index([nan]), DT(None), "mask"))
case("review.nan-f64", lambda: put2(O(nan, "y"), O(np.float64("nan"), "x")))
case("review.complex-parts", lambda: put2(O(complex(nan, 1), "y"), O(complex(nan, 0), "x")))
case("review.none-complex", lambda: put2(O(None, "x"), O(complex(nan, 0), "x")))
case("review.partial-mask-equal-repeated", lambda: put2(O(None, None), O(nan, nan), "first"))
case("review.bool-int-object", lambda: put2(O(1, nan, "b"), O(True, None)))
case("review.bare-date", lambda: put2(O(__import__("datetime").date(2024, 1, 1), None), DT(None, TS)))
case("review.mask-unrelated-dups", lambda: put2(O(None, "y"), O("x", "x", None), "mask"))


def mask_ambiguous():
    a = np.float64("nan")
    s = S([1.] * 3, index=O(a, a, "y"))
    s[np.array([True] * 3)] = S([5., 6.], index=O(np.nan, a))
    return shown(s)


case("review.mask-ambiguous-f64", mask_ambiguous)


def scalar_label():
    s = S([1., 1.], index=O("x", nan))
    s.loc["x"] = S([5., 6.], index=O("x", None))
    return shown(s)


case("review.scalar-label-equal-index", scalar_label)


def many_dups():
    m = 3000
    try:
        S(S([5.] * m, index=O(*([None] * m))), index=O(*([None] * (m + 1))))
    except ValueError as e:
        return str(e)


case("review.many-dups", many_dups)


def kept(values, how, first):
    src = S(values, index=O(first, "x"))
    target = O(nan, "y")
    if how == "ctor":
        s = S(src, index=target)
    elif how == "frame":
        s = D({"a": src}, index=target)["a"]
    else:
        f = D({"z": [1., 1.]}, index=target)
        f["a"] = src
        s = f["a"]
    return "%s %s" % (s.dtype, [lab(v) for v in s.tolist()])


for vn, vals in [("times", [TS, TS]), ("str", ["a", "b"]), ("bool", [True, False]), ("int", [1, 2])]:
    for how in ["ctor", "frame", "column"]:
        for fn, first in [("none", None), ("f64", np.float64("nan"))]:
            case("kept.%s.%s.%s" % (vn, how, fn), lambda vals=vals, how=how, first=first: kept(vals, how, first))


# --- s[mask] = Series, pandas' left join: unique indexes by their keys (no conversion of times), else every missing
# label alike; a label finding two values sets the values by position (or pandas' ValueError); an index of tuples
# alone joins as a MultiIndex
case("join.unique-none-nan-apart", lambda: put2(O(None, "y"), O(nan, None), "mask"))
case("join.unique-reordered", lambda: put2(O(None, "y", "z"), O("z", nan, None), "mask"))
case("join.target-repeats", lambda: put2(O("z", "y", "z"), O("z", "y"), "first"))
case("join.source-repeats-unmatched", lambda: put2(O(None, "y", "z"), O("x", "x"), "first"))
case("join.source-repeats-matched", lambda: put2(O(None, "y", "z"), O("z", "z"), "mask"))
case("join.source-repeats-matched-part", lambda: put2(O(None, "y", "z"), O("z", "z"), "first"))
case("join.int-repeats-by-position", lambda: put2(pd.Index([1, 2]), O(1., 1.), "mask"))
case("join.nat-merged", lambda: put2(O(NaT, "y"), O(None, None), "mask"))
case("join.decimal-merged", lambda: put2(O(decimal.Decimal("NaN"), "x"), O(nan, nan), "mask"))
case("join.dt-target-merged", lambda: put2(DT(None, None, TS), O(nan, "x"), "mask"))
case("join.strings-never-times", lambda: put2(DT(TS, None), O("2024-01-01", "NaT"), "mask"))
case("join.float-nan-dt-nat-part", lambda: put2(pd.Index([nan, nan]), DT(None, None), "first"))
case("join.float-nan-dt-nat-all", lambda: put2(pd.Index([nan, nan]), DT(None, None), "mask"))
case("join.complex-none-part", lambda: put2(O(None, "x"), O(complex(nan, 0), "x"), "last"))
case("join.tuples-reordered", lambda: put2(O(("a", 1), ("b", 2)), O(("b", 2), ("a", 1)), "mask"))
case("join.tuples-target", lambda: put2(O(("a", 1), ("b", 2)), O(("a", 1), "y"), "mask"))
case("join.tuples-value", lambda: put2(O("x", "y"), O(("a", 1), ("b", 2)), "mask"))
case("join.tuples-value-repeats", lambda: put2(O("x", "y", "x"), O(("a", 1),), "mask"))
case("join.bool-int-unique", lambda: put2(pd.Index([0, 1]), pd.Index([True, False]), "mask"))
case("join.bool-int-merged", lambda: put2(pd.Index([3, 1]), pd.Index([True, True, True]), "mask"))
case("loc.bool-int-apart", lambda: put2(pd.Index([0, 1]), pd.Index([True, False])))
case("loc.bool-object-int", lambda: put2(pd.Index([True, False, True]), O(1.0, "y"), "ctor"))
case("loc.str-index-times", lambda: put2(pd.Index([nan, "2024-01-01"], dtype="str"), DT(None, "2024-01-02"), "column"))
case("loc.object-times-mixed", lambda: put2(O("2024-01-01", NaT), DT(TS, None)))
case("loc.object-times-complex", lambda: put2(O(TS, complex(nan, 0)), DT(None, TS)))


def mask_times(how):
    # (a datetime Series under a mask aligns the same way)
    s = S(pd.to_datetime(["2020-01-01", "2020-01-02", "2020-01-03"]), index=O(None, None, "x"))
    v = S(pd.to_datetime(["2024-01-01", "2024-01-02"]), index=O(nan, "x"))
    if how == "loc":
        s.loc[:] = v
    else:
        s[np.array([True, False, True])] = v
    return [str(t) for t in s.tolist()]


case("join.datetime-values-mask", lambda: mask_times("mask"))
case("join.datetime-values-loc", lambda: mask_times("loc"))


# --- a grid: target and value indexes of each kind, by .loc[:], a whole and a partial mask, and the constructor
F64 = np.float64("nan")
GRID_T = {
    "none-none": lambda: O(None, None), "none-x": lambda: O(None, "x"), "nan-y": lambda: O(nan, "y"),
    "f64-y": lambda: O(F64, "y"), "nat-none": lambda: O(NaT, None), "ts-none": lambda: O(TS, None),
    "str-nat": lambda: O("2024-01-01", "NaT"), "flt-rep": lambda: pd.Index([1., 1., nan]),
    "dt-nat": lambda: DT(None, TS), "dt-nat-rep": lambda: DT(None, None, TS),
}
GRID_V = {
    "nan-x": lambda: O(nan, "x"), "none-none": lambda: O(None, None), "x-x-none": lambda: O("x", "x", None),
    "nan-none": lambda: O(nan, None), "nat-x": lambda: O(NaT, "x"), "dt-nat": lambda: DT(None, TS),
    "one-f64": lambda: O(1, F64), "cplx-x": lambda: O(complex(nan, 0), "x"),
}
for t in GRID_T:
    for v in GRID_V:
        for how in ["loc", "mask", "first", "ctor"]:
            case("g.%s.%s.%s" % (t, v, how), lambda t=t, v=v, how=how: put2(GRID_T[t](), GRID_V[v](), how))


# --- Series(dict, index=, dtype=): the dict's values cast, then aligned on index as reindex aligns them (equal
# indexes by position, pandas' equals taking None and any float NaN alike), under each dtype=
def dshow(s):
    return "%s %s" % (s.dtype, " ".join("%s:%s" % (lab(k), lab(x)) for k, x in zip(list(s.index), s.tolist())))


DICT_K = {
    "none-x": lambda: {None: 5, "x": 6}, "nan-x": lambda: {nan: 5, "x": 6}, "f64-x": lambda: {F64: 5, "x": 6},
    "nat-x": lambda: {NaT: 5, "x": 6}, "none-nan": lambda: {None: 5, nan: 6}, "x-none": lambda: {"x": 5, None: 6},
}
DICT_T = {
    "none-x": lambda: O(None, "x"), "nan-x": lambda: O(nan, "x"), "f64-x": lambda: O(F64, "x"),
    "nat-x": lambda: O(NaT, "x"), "list-x-none": lambda: ["x", None], "none-x-y": lambda: O(None, "x", "y"),
    "none": lambda: [None],
}
def dvals(d, dt):
    # (a datetime dtype's values Timestamps: 5 and 6 as 2024-01-05 and 2024-01-06)
    return {k: pd.Timestamp("2024-01-%02d" % v) for k, v in d.items()} if dt == "datetime64[us]" else d


DICT_DT = [float, object, "int64", "float32", "bool", "str", "category", "datetime64[us]"]
case("dict.review", lambda: dshow(S({None: 5., "x": 6.}, index=O(None, "x"), dtype=float)))
for k in DICT_K:
    for t in DICT_T:
        for dt in DICT_DT:
            case("dict.%s.%s.%s" % (k, t, getattr(dt, "__name__", dt)),
                 lambda k=k, t=t, dt=dt: dshow(S(dvals(DICT_K[k](), dt), index=DICT_T[t](), dtype=dt)))
# (the same grid with dtype omitted: pandas infers the dtype from all of the dict's values, then aligns them as above;
# #17987)
case("dict.review.untyped", lambda: dshow(S({None: 5., "x": 6.}, index=O(None, "x"))))
for k in DICT_K:
    for t in DICT_T:
        case("dict.%s.%s.untyped" % (k, t), lambda k=k, t=t: dshow(S(DICT_K[k](), index=DICT_T[t]())))
# (Index(keys) and a list index= inferred as pandas infers them, the result's index the keys' where reindex finds the
# two identical (equal, of one type, dtype and name), else index=: None and NaT keys alone a DatetimeIndex of NaTs,
# so equal to [None, NaT] by position, a duplicate against [None]; a Decimal or complex NaN never NaT; on a
# DatetimeIndex of keys, strings all times or none (' ' none); #17987)
TS = pd.Timestamp("2024-01-01")
DEC = decimal.Decimal("NaN")
CPX = complex(nan, 0)
case("dict.untyped.equal.none-nat", lambda: dshow(S({None: 10, NaT: 11}, index=[None, NaT])))
case("dict.untyped.equal.nat-nan", lambda: dshow(S({NaT: 10, nan: 11}, index=[NaT, nan])))
case("dict.untyped.equal.none-nan", lambda: dshow(S({None: 10, nan: 11}, index=[None, nan])))
case("dict.untyped.decimal-nan", lambda: dshow(S({NaT: 10, "x": 11}, index=[NaT, DEC])))
case("dict.untyped.complex-nan", lambda: dshow(S({NaT: 10, "x": 11}, index=[NaT, CPX])))
for t in ["2024-01-01", " ", " NaT ", "NaT", "", "nan"]:
    case("dict.untyped.dated.%r" % t, lambda t=t: dshow(S({TS: 10, None: 11}, index=["2024-01-01", t])))
case("dict.untyped.dup.none-nat", lambda: dshow(S({None: 10, NaT: 11}, index=[None])))
case("dict.untyped.dup.nat-nan", lambda: dshow(S({NaT: 10, nan: 11}, index=[nan])))
case("dict.untyped.nat-target", lambda: (lambda s: (dshow(s), type(s.index).__name__, s.index.is_unique))(
    S({None: 1, "x": 2}, index=[NaT, nan])))
case("dict.untyped.identical", lambda: (lambda s: (dshow(s), s.loc[None]))(S({None: 10}, index=O(nan))))
case("dict.untyped.equal-float", lambda: dshow(S({None: 10}, index=[nan])))
case("dict.untyped.equal-named", lambda: (lambda s: (dshow(s), s.index.name))(
    S({None: 10, "x": 11}, index=pd.Index([None, "x"], name="k"))))
UNTYPED_MISSING = {"none": None, "nan": nan, "nat": NaT, "dec": DEC}
UNTYPED_T = {
    "dt": lambda m: DT(TS, NaT), "obj": lambda m: O(m, "x"), "str": lambda m: pd.Index(["x", "NaT"]),
    "eqobj": lambda m: O(m),
}
for k, kv in UNTYPED_MISSING.items():
    for m, mv in list(UNTYPED_MISSING.items()) + [("cpx", CPX)]:
        for t, tf in UNTYPED_T.items():
            case("dict.untyped.%s.%s.%s" % (k, m, t), lambda kv=kv, mv=mv, tf=tf: dshow(S({kv: 10, TS: 11}, index=tf(mv))))
        if m != "cpx":
            case("dict.untyped.%s.%s.list" % (k, m), lambda kv=kv, mv=mv: dshow(S({kv: 10, TS: 11}, index=[mv, TS])))
            case("dict.untyped.%s.%s.single" % (k, m), lambda kv=kv, mv=mv: dshow(S({kv: 10}, index=[mv])))
            case("dict.untyped.%s.%s.x" % (k, m), lambda kv=kv, mv=mv: dshow(S({kv: 10, "x": 11}, index=[mv, "x"])))
# (a Series on a DatetimeIndex aligned on string labels (.loc[:] =, Series(Series, index=), df[col] =): pandas parses
# them all or none, ' ' none, so then finds nothing; 'NaT' is NaT; #18463 Codex round 2)
ALIGN_DT = lambda: S([10, 20], index=DT("2024-01-01", "2024-02-01"))


def align_loc(labels):
    d = S([1., 2.], index=labels)
    d.loc[:] = ALIGN_DT()
    return d.tolist()


def align_col(labels):
    df = D({"a": [1., 2.]}, index=labels)
    df["b"] = ALIGN_DT()
    return df["b"].tolist()


for name, labels in [("iso", ["2024-01-01", "2024-02-01"]), ("blank", ["2024-01-01", " "]),
                     ("month-blank", ["2024-01", " "]), ("nat", ["2024-01-01", "NaT"]), ("junk", ["x", "y"])]:
    case("align.dated.%s.loc" % name, lambda labels=labels: align_loc(labels))
    case("align.dated.%s.ctor" % name, lambda labels=labels: S(ALIGN_DT(), index=labels).tolist())
    case("align.dated.%s.column" % name, lambda labels=labels: align_col(labels))
