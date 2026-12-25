# A frame compared with labels or values of several kinds, by operator and by ufunc, from either side.
import datetime
import numpy as np
import pandas as pd
T = pd.Timestamp("2024-01-01")
D = datetime.datetime(2024, 1, 1)
rows = {"time, str": [T, "region"], "str, time": ["2024-01-01", T], "datetime, str": [D, "a"], "int, str": [1, "a"],
        "float, None": [1.5, None], "int, float": [1, 2.5], "bool, int": [True, 2], "time, NaT": [T, pd.NaT], "time, None": [T, None],
        "str, None": ["a", None], "times": [T, T], "strs": ["2024-01-01", "region"], "date, str": [datetime.date(2024, 1, 1), "region"]}
frames = {"strs": [["2024-01-01", "region"], ["2024-01-02", "East"]], "times": [[T, T], [pd.Timestamp("2024-01-02"), T]],
          "time, str": [[T, "region"], [pd.NaT, "a"]], "ints": [[1, 2], [3, 1]], "floats": [[1.5, 2.5], [np.nan, 1.0]],
          "str, time": [["2024-01-01", T], ["a", T]], "bools": [[True, False], [False, True]]}


def show(label, f):
    try:
        r = f()
        print(label, "|", r.values.tolist(), [str(t) for t in r.dtypes])
    except Exception as e:
        print(label, "|", type(e).__name__)


for fn, data in frames.items():
    for rn, row in rows.items():
        df = pd.DataFrame(data, columns=["p", "q"])
        for op in ("equal", "not_equal", "less"):
            u = getattr(np, op)
            o = {"equal": lambda a, b: a == b, "not_equal": lambda a, b: a != b, "less": lambda a, b: a < b}[op]
            show("%s %s [%s]" % (fn, op, rn), lambda: o(df, row))
            show("%s %s Series [%s]" % (fn, op, rn), lambda: o(df, pd.Series(row, index=["p", "q"])))
            show("%s %s Index [%s]" % (fn, op, rn), lambda: u(df, pd.Index(row)))
            show("Index [%s] %s %s" % (rn, op, fn), lambda: u(pd.Index(row), df))
        show("%s eq [%s]" % (fn, rn), lambda: df.eq(row))
df = pd.DataFrame([["2024-01-01", "region"], ["2024-01-02", "East"]], columns=[T, "region"])
mask = np.equal(df, df.columns).values
print(mask.tolist(), np.equal(df.columns, df).values.tolist(), df[~mask.all(axis=1)].values.tolist())
