# A datetime Series' min and max, a day (month, year) looked up in an index of times, and a date string as a new
# label, as pandas 3.1.
import pandas as pd
from _cases import case


def times(*v):
    return pd.DatetimeIndex([pd.NaT if x is None else pd.Timestamp(x) for x in v])


def setting(obj, how, key, value):
    if how == "loc":
        obj.loc[key] = value
    else:
        obj[key] = value
    return obj


for name, v in [("some", ["2020-01-02 05:00", None, "2020-01-01"]), ("all", ["2020-01-02", "2020-01-01"]), ("nat", [None]), ("none", [])]:
    s = pd.Series(times(*v))
    for op in ("min", "max", "sum"):
        if op == "sum" and len(v) < 2:
            continue
        case("reduce.%s.%s" % (name, op), lambda: getattr(s, op)())
        case("reduce.%s.%s.keep" % (name, op), lambda: getattr(s, op)(skipna=False))
d = pd.DataFrame({"t": times("2020-01-02", None, "2020-01-01"), "v": [1, 2, 3]})
case("reduce.frame", lambda: d.min())
case("reduce.frame.times", lambda: d[["t"]].max())
case("reduce.frame.sum", lambda: d.sum())

INDEXES = {
    "hours": times("2020-01-01", "2020-01-01 12:00", "2020-01-02"), "falling": times("2020-01-02", "2020-01-01 12:00", "2020-01-01"),
    "mixed": times("2020-01-02 01:00", "2020-01-01", "2020-01-02 03:00"), "days": times("2019-12-31", "2020-01-31", "2020-02-01"),
    "nat": times("2020-01-01 05:00", None), "seconds": times("2020-01-01 10:00:30"), "gap": times("2020-01-01", "2020-01-03 01:00"),
}
for name, ix in INDEXES.items():
    s = pd.Series(range(1, len(ix) + 1), index=ix)
    f = pd.DataFrame({"x": s, "y": s * 2.5})
    for key in ["2020-01-01", "2020-01-02", "2020-01", "2020", "2021", "2020-01-01 10:00", "2020-01-01 12:00:00"]:
        case("%s.%s.loc" % (name, key), lambda: s.loc[key])
        case("%s.%s.getitem" % (name, key), lambda: s[key])
        case("%s.%s.frame" % (name, key), lambda: f.loc[key])
        case("%s.%s.cell" % (name, key), lambda: f.loc[key, "x"])
        case("%s.%s.in" % (name, key), lambda: key in ix)
        case("%s.%s.set" % (name, key), lambda: setting(s.copy(), "loc", key, 9))
for key in ["2020-01-03", " 2020-01-03", "bad"]:
    s = pd.Series([1, 2], index=pd.DatetimeIndex(["2020-01-01", "2020-01-02"], name="when"))
    case("grow.%s.series" % key, lambda: setting(s.copy(), "", key, 3).index)
    case("grow.%s.cell" % key, lambda: setting(pd.DataFrame({"x": s}), "loc", (key, "x"), 3).index)
    case("grow.%s.row" % key, lambda: setting(pd.DataFrame({"x": s}), "loc", key, 3).index)
case("compare.nat", lambda: (pd.Series(times("2020-01-01", None)) == "NaT").tolist())
# (string labels naming months, aligned with an index of times)
on = pd.Series([10, 20], index=pd.DatetimeIndex(["2024-01-01", "2024-02-01"]))
months = ["2024-01", "2024-02"]
case("months.loc", lambda: setting(pd.Series([1., 2.], index=months), "loc", slice(None), on).tolist())
case("months.ctor", lambda: pd.Series(on, index=months).tolist())
case("months.repeat", lambda: pd.Series(on, index=["2024-01-01", "2024-01"]).tolist())
