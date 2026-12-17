# Missing labels when setting aligns a Series value on labels (pandas' reindex): a missing label finds only one of
# its own kind (None, a float NaN, NaT, a Decimal NaN), a float or str index's missing labels being NaN and a
# DatetimeIndex's NaT; equal indexes (pandas' equals: None and NaN alike) set by position; an object index of times
# looked up in a DatetimeIndex has its missing labels NaT; a str label never finds a time.  Through .loc, a mask,
# the Series and DataFrame constructors and DataFrame setting (issue #17832).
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
