# An Index compared label by label (#2556): a bool array, from either side, as pandas 3.1.0; and an index of a mask.
import operator
from datetime import date, datetime

import numpy as np
import pandas as pd

T = pd.Timestamp
LEFT = {
    "times": pd.to_datetime(["2024-01-01", "2024-01-02", "2024-01-01"]),
    "times-nat": pd.to_datetime(["2024-01-01", None, "2024-01-03"]),
    "no-times": pd.DatetimeIndex([]),
    "one-time": pd.to_datetime(["2024-01-02"]),
    "int": pd.Index([1, 2, 3]),
    "float": pd.Index([1.5, float("nan"), 3.0]),
    "bool": pd.Index([True, False, True]),
    "str": pd.Index(["a", "b", "2024-01-01"]),
    "str-nan": pd.Index(["a", None, "c"]),
    "object": pd.Index([1, "a", None], dtype=object),
    "dates": pd.Index([date(2024, 1, 1), date(2024, 1, 2), date(2024, 1, 3)]),
    "range": pd.RangeIndex(3),
    "empty": pd.Index([]),
}
RIGHT = {
    "Timestamp": T("2024-01-01"), "NaT": pd.NaT, "datetime": datetime(2024, 1, 2), "date": date(2024, 1, 2),
    "'2024-01-01'": "2024-01-01", "'2024-01-02 00:00'": "2024-01-02 00:00", "'x'": "x", "'NaT'": "NaT", "''": "", "'a'": "a",
    "None": None, "nan": float("nan"), "2": 2, "1.5": 1.5, "True": True, "int64": np.int64(2), "float32": np.float32(1.5),
    "list": [1, 2, 3], "list-times": [T("2024-01-01"), T("2024-01-02"), pd.NaT], "list-dates": ["2024-01-01", "2024-01-02", "2024-01-03"],
    "list-str": ["a", "b", "c"], "list-mixed": [T("2024-01-01"), 1, "2024-01-01"], "list-2": [1, 2], "list-0": [],
    "array": np.array([1, 2, 3]), "array-float": np.array([1.5, 2, 3]), "array-str": np.array(["a", "b", "c"]),
    "array-object": np.array([T("2024-01-01"), None, "a"], dtype=object), "array-1": np.array([2]), "array-0d": np.array(2),
    "Series": pd.Series([1, 2, 3]), "Series-times": pd.Series(pd.to_datetime(["2024-01-01", "2024-01-02", "2024-01-05"])),
    "frame": pd.DataFrame({"a": [1, 2, 3]}),
}
for name, index in LEFT.items():
    RIGHT["Index-" + name] = index
OPS = [operator.eq, operator.ne, operator.lt, operator.le, operator.gt, operator.ge]


def show(f):
    try:
        r = f()
    except (TypeError, ValueError) as e:
        return "TypeError" if isinstance(e, TypeError) else "ValueError"
    if isinstance(r, pd.DataFrame):
        return "DataFrame %s" % ["".join("FT"[v] for v in row) for row in r.values.tolist()]
    if isinstance(r, bool) or getattr(r, "ndim", 0) == 0:
        return "%s %s" % (type(r).__name__, r)
    return "%s %s %s" % (type(r).__name__, r.dtype, "".join("FT"[v] for v in np.ravel(r).tolist()) or "empty")


for name, index in LEFT.items():
    print("== " + name)
    for rname, right in RIGHT.items():
        if (name, rname) == ("float", "Index-object"):
            continue  # (NaN < "a": pandas' TypeError, False here)
        print("%s: %s" % (rname, " | ".join(show(lambda: op(index, right)) for op in OPS)))
        if not isinstance(right, pd.Index):
            print("%s, left: %s" % (rname, " | ".join(show(lambda: op(right, index)) for op in OPS)))
print("== tuples")
LEFT["tuple"] = pd.Index([1, (1, 2, 3), "x"], dtype=object)
for name in ("object", "tuple", "dates"):
    for t in ((1, 2, 3), range(1, 4), (1, 2)):
        print(name, t, show(lambda: LEFT[name] == t), show(lambda: LEFT[name] != t), show(lambda: pd.Series(LEFT[name]) == t))
print("== a time and an array")
for t in (T("2024-01-01"), pd.NaT):
    for a in (np.array([1, 2]), np.array([[1.5]]), np.array([t, 1, None], dtype=object)):
        print(show(lambda: t == a), show(lambda: t != a), (t == a).shape)
    print(t == "x", t != 1, t == None, [t].count(t), t in (1, t))
print("== a Series of times")
s = pd.Series(LEFT["times-nat"])
for right in (pd.NaT, T("2024-01-01"), "NaT", ""):
    print(show(lambda: right == s), show(lambda: right != s), show(lambda: s == right), show(lambda: s >= right))
print("== times against object and str values")
D, D2, N, nan = date(2024, 1, 1), date(2024, 1, 2), pd.NaT, float("nan")
t = T("2024-01-01")
times = pd.to_datetime(["2024-01-01", "2024-01-02", None])
VALUES = {"dates": [D, D2, D2], "dates-None": [D, D2, None], "dates-nan": [D, D2, nan], "dates-NaT": [D, D2, N], "dates-times": [D, t, D2],
          "times-None": [t, None, t], "date-str": [D, "2024-01-02", D], "time-str": [t, "2024-01-02", t], "date-int": [D, 1, D],
          "missing": [None] * 3, "strs": ["2024-01-01", "2024-01-03", None], "strs-x": ["2024-01-01", "x", None], "strs-x-nat": ["2024-01-01", None, "x"], "strs-NaT": ["2024-01-01", "x", N]}
for name, v in VALUES.items():
    for dtype in (object, "str") if name in ("strs", "strs-x", "strs-x-nat") else (object,):
        a, i, b = pd.Series(v, dtype=dtype), pd.Index(v, dtype=dtype), pd.Series(times)
        for op in (operator.eq, operator.ne, operator.lt, operator.ge):
            print(name, op.__name__, " | ".join(show(f) for f in (
                lambda: op(a, b), lambda: op(b, a), lambda: op(i, times), lambda: op(times, i), lambda: op(times, v),
                lambda: op(pd.DataFrame({"a": a}), pd.DataFrame({"a": b})), lambda: op(b, np.array(v, dtype=object)))))
for dtype in (object, "str", "float64"):
    a, b = pd.Series([], dtype=dtype), pd.Series(pd.DatetimeIndex([]))
    print(show(lambda: a < b), show(lambda: b < a), show(lambda: a.lt(b)), show(lambda: b.lt(a)), show(lambda: b < []))
print("== lengths")
for name in ("times", "str", "int"):
    for right in ([1, 2], np.array([1, 2]), pd.Index([1, 2])):
        try:
            LEFT[name] == right
        except ValueError as e:
            print(name, type(right).__name__, e)
print("== an index of a mask or of positions")
for name, index in LEFT.items():
    if len(index) != 3 or name == "tuple":
        continue
    for key in (index == index[0], [True, False, True], [False] * 3, [2, 0], np.array([-1]), [], range(2), pd.Series([True, False, False]),
                pd.Index([1, 2]), np.int64(1), -1):
        r = index[key]
        print(name, type(r).__name__, r.tolist() if isinstance(r, pd.Index) else r)
    for key in ([True, False], [3], np.array([], dtype=float)):
        if name == "range" and len(key) == 0:
            continue  # (a RangeIndex takes a float key: refused here)
        try:
            print(index[key])
        except IndexError as e:
            print(name, type(e).__name__)
print("== a range index of a slice or of one position")
r = pd.RangeIndex(0, 8, 2, name="q")
q = pd.Series([1, 2, 3, 4], index=r)
for x in (r[1:2], r[::-1], r[3:1], r[1:], r[[1]], r[r > 2], q.iloc[[1]].index, q[q == 2].index, q.head(1).index, q.loc[[2]].index):
    print(repr(x))
print("== uses")
t = LEFT["times"]
d = pd.DataFrame({"a": [1, 2, 3], "b": [4, 5, 6]}, index=t)
print(t[t == T("2024-01-01")])
print((t == "2024-01-01").sum(), (t >= T("2024-01-02")).any())
print(d[d.index == "2024-01-02"])
print(d.loc[:, d.columns != "a"])
print(d.loc[(d.index >= "2024-01-01") & (d["a"] > 1)])
print(d["a"][d.index < T("2024-01-02")])
print(list(d.columns) == ["a", "b"], d.columns.equals(pd.Index(["a", "b"])), "a" in d.columns)
