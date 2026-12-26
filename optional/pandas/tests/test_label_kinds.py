"""True and 1 as labels, and a period's name for datetime columns: what each lookup, setting and drop finds."""
import numpy as np
import pandas as pd

KEYS = [True, False, 1, 0, 1.0, 0.0, np.int64(1), np.True_, 2]


def show(f):
    try:
        r = f()
    except Exception as e:
        return type(e).__name__
    if isinstance(r, pd.DataFrame):
        return "%r %r" % (r.columns.tolist(), r.values.tolist())
    if isinstance(r, pd.Series):
        return "%r %r" % (r.index.tolist(), r.tolist())
    return repr(r)


def put(s, k, loc):
    s = s.copy()
    if loc:
        s.loc[k] = 9
    else:
        s[k] = 9
    return s


for ix in ([False], [True], [1], [0], [True, False], [5, 1], [1.0, 2.5]):
    for dtype in (None, object):
        s = pd.Series(range(5, 5 + len(ix)), index=pd.Index(ix, dtype=dtype))
        for k in KEYS:
            rows = [show(lambda: put(s, k, True)), show(lambda: put(s, k, False)), show(lambda: s.loc[[k]]),
                    show(lambda: s[[k]]), show(lambda: s.drop(k)), show(lambda: s.drop([k])), show(lambda: k in s)]
            print(ix, s.index.dtype, repr(k), "|", " | ".join(rows))
    d = pd.DataFrame([list(range(5, 5 + len(ix)))] * 2, columns=ix)
    for k in KEYS:
        def column():
            e = d.copy()
            e[k] = 9
            return e
        print("columns", ix, repr(k), "|", show(column), "|", show(lambda: d[k]), "|", show(lambda: d[[k]]))

s = pd.Series([5], index=[False])
s.loc[1] = 9
print(s.loc[1], s.index.tolist())

for ix in ([True, False, True], [False, False, True], [1, 1, 2], [0, 1, 0], [1.0, 1.0, 0.0], [True, True], [True, False], [True, 1, 2]):
    s = pd.Series(range(len(ix)), index=ix)
    for k in (True, False, 1, 0, 1.0, np.int64(1), 2, [0], [1], [True], [1, 0], [True, 1], [True, 2]):
        print("repeated", ix, repr(k), "|", show(lambda: s.drop(k)), "|", show(lambda: s.drop(k, errors="ignore")), "|",
              show(lambda: s.loc[k] if isinstance(k, list) else put(s, k, True)))

for ix in (pd.RangeIndex(2), pd.Index([5, 6]), pd.Index(["a"]), pd.DatetimeIndex(["2024-01-01"])):
    for k in (True, np.True_, 0, np.int64(0), 1.0, "a", None, 5):
        try:
            r = ix[k]
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, e)
        print(type(ix).__name__, repr(k), r)

times = pd.DataFrame([[5, 6, 7]], columns=pd.DatetimeIndex([pd.Timestamp("2024-01-01 05:00"), pd.Timestamp("2024-02-02"),
                                                            pd.Timestamp("2024-01-01")]))
days = pd.DataFrame([[5, 6]], columns=pd.DatetimeIndex(["2024-01-01", "2024-01-02"]))
for k in ("2024-01", "2024", "2024-01-01", "2024-01-02", "2024-01-01 05:00", "x", pd.Timestamp("2024-01-01")):
    print(repr(k), "|", show(lambda: days[k]), "|", show(lambda: days.groupby(k).sum()))
for k in ("2024-01", "2024", "2024-01-01", "2024-01-01 05:00", pd.Timestamp("2024-02-02")):
    print(repr(k), "|", show(lambda: times[k]), "|", show(lambda: times.groupby(k).sum()))
