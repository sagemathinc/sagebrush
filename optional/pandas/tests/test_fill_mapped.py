"""fillna with a dict of labels, alone or in a frame's dict (pandas makes a Series of it, aligned on the index), and
with NumPy scalars, in place and not: values, their types, dtypes and warnings."""
import warnings

import numpy as np
import pandas as pd

nan = float("nan")
T = pd.Timestamp


def show(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
        except Exception as e:
            r = type(e).__name__
        else:
            if isinstance(r, pd.DataFrame):
                r = r["x"]
            if isinstance(r, pd.Series):
                r = "%s %r %s" % (r.dtype, r.tolist(), " ".join(type(v).__name__ for v in r.tolist()))
            else:
                r = "%s %r" % (type(r).__name__, r)
    return r + "".join(" [%s]" % str(x.message)[:75] for x in w if "fill value" in str(x.message))


def filled(s, value, frame):
    s = pd.DataFrame({"x": s}) if frame else s.copy()
    s.fillna({"x": value} if frame else value, inplace=True)
    return s


columns = {
    "float32": pd.Series([1., nan, nan], dtype="float32"), "float64": pd.Series([1., nan, nan]),
    "str": pd.Series(["a", None, None]), "object": pd.Series(["a", None, 2], dtype=object),
    "times": pd.to_datetime(pd.Series(["2024-01-01", None, None])), "int64": pd.Series([1, 2, 3]),
    "no gap": pd.Series([1., 2., 3.]),
}
maps = [
    {}, {1: 5}, {0: 5, 1: 6, 2: 7}, {1: 5.5, 2: 0.1}, {0: .1, 1: 5, 2: nan}, {1: True}, {0: True, 1: False, 2: True},
    {1: "x"}, {1: "x", 2: "y"}, {0: 1, 1: "y", 2: "z"}, {1: None}, {1: nan}, {0: None, 1: None, 2: None},
    {1: T("2024-01-02")}, {0: T("2024-01-02"), 1: T("2024-01-02"), 2: T("2024-01-02")}, {1: pd.NaT}, {1: 1e40},
    {0: 1e40, 1: 1., 2: 1.}, {9: 9}, {True: 9}, {1.0: 9}, {"a": 1}, {1: [1]}, {1: b"x"},
    {0: np.float32(.1), 1: np.float32(.1), 2: np.float32(.1)}, {0: np.int8(3), 1: np.int8(3), 2: np.int8(3)},
]
for name, s in columns.items():
    for m in maps:
        print(name, m, "|", show(lambda: s.fillna(m)))
        print("   frame |", show(lambda: pd.DataFrame({"x": s}).fillna({"x": m})), "|", show(lambda: filled(s, m, True)))
        print("   in place |", show(lambda: filled(s, m, False)))

columns = [pd.Series([None, None], dtype=object), pd.Series([1, None], dtype=object), pd.Series([1., 2.], dtype="float32"),
           pd.Series([1., nan], dtype="float32"), pd.Series([1., nan]), pd.Series(["a", None]), pd.Series([1, 2]),
           pd.Series([True, False])]
for s in columns:
    for v in (np.int8(100), np.True_, np.float32(1.5), np.str_("x"), np.str_("x\x00"), np.int64(7), np.float64(0.1), 5, "y"):
        print(s.dtype, s.tolist(), repr(v), "|", show(lambda: s.fillna(v)), "|", show(lambda: filled(s, v, False)), "|",
              show(lambda: s.fillna(v).sum()), "|", show(lambda: filled(s, v, False).sum()), "|",
              show(lambda: len(s.fillna(v).iloc[1])))

for s in (pd.Series(["a", None]), pd.Series([None, None], dtype=object), pd.Series([1., nan])):
    for m in ({1: np.str_("x")}, {0: np.str_("x"), 1: "y"}, {0: 1, 1: np.str_("x")}, {1: np.str_("x\x00")}):
        print(s.dtype, m, "|", show(lambda: s.fillna(m)), "|", show(lambda: pd.DataFrame({"x": s}).fillna({"x": m})), "|",
              show(lambda: filled(s, m, False)))

# a dict's date strings, read where the column is of times and every string names one
two, three = pd.to_datetime(pd.Series(["2024-01-01", None])), pd.to_datetime(pd.Series(["2024-01-01", None, None]))
for m in ({1: "2024-01-02"}, {1: "2024-01-02 05:00"}, {1: "2024-1-2"}, {1: "2024"}, {1: "1/2/2024"}, {1: "NaT"}, {1: ""}, {1: "x"},
          {1: "2024-02-30"}, {1: np.str_("2024-01-03")}, {0: "2024-01-02", 1: "2024-01-03"}, {0: "x", 1: "2024-01-03"},
          {0: None, 1: "2024-01-03"}, {0: "2024-01-02", 1: None}, {0: "x", 1: None}, {0: 5, 1: "2024-01-03"}, {1: "2024-01-03", 9: 5},
          {1: "2024-01-03", 9: "x"}, {0: T("2024-01-02"), 1: "2024-01-03"}, {1: "2024-01-03", 2: "2024-1-4 05:06"}, {1: "x", 2: None},
          {1: "2024-01-03", 2: "x"}, {1: "2024-01-03", 2: 5}):
    for s in (two, three):
        print(len(s), m, "|", show(lambda: s.fillna(m)), "|", show(lambda: pd.DataFrame({"x": s}).fillna({"x": m})), "|",
              show(lambda: filled(s, m, False)))
