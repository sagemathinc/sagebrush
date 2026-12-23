"""groupby of keys that mix bools, numbers, strings, times and missing ones, as a list and as a column: which keys
group together and their order; sum's min_count; what agg makes of an array of one value; rows with a category."""
import itertools

import numpy as np
import pandas as pd

nan = float("nan")


def show(f):
    try:
        r = f()
    except Exception as e:
        return type(e).__name__
    if isinstance(r, pd.DataFrame):
        r = r["v"]
    return "%s %r %r" % (r.dtype, r.index.tolist(), r.tolist())


KEYS = [True, False, nan, None, 1, 2, 0, 1.5, "a", "b", pd.Timestamp("2024-01-01")]
for n in (2, 3):
    for at, keys in enumerate(itertools.permutations(KEYS, n)):
        if n == 3 and at % 4:
            continue
        frame = pd.DataFrame({"v": [1, 2, 4][:n]})
        column = pd.DataFrame({"k": pd.Series(list(keys), dtype=object), "v": [1, 2, 4][:n]})
        print(keys, "|", *(show(lambda: frame.groupby(list(keys), dropna=drop).sum()) for drop in (True, False)), "|",
              *(show(lambda: column.groupby("k", dropna=drop)["v"].sum()) for drop in (True, False)))

rng = np.random.default_rng(3)
for n in (5, 8, 12, 25):
    for trial in range(12):
        keys = [KEYS[i] for i in rng.integers(0, 10, n)] + [int(v) for v in rng.integers(0, 40, n)]
        column = pd.DataFrame({"k": pd.Series(keys, dtype=object), "v": range(2 * n)})
        print(show(lambda: column.groupby("k", dropna=False)["v"].sum()))

for m in (1, 2, 0, -1, True, np.int64(2), 1.5, 1.0, np.float64(1), "1", None, nan):
    print("min_count", repr(m), "|", show(lambda: pd.Series([1, 2, 3]).groupby([0, 1, 0]).sum(min_count=m)), "|",
          show(lambda: pd.DataFrame({"k": [0, 1, 0], "v": [1, 2, nan]}).groupby("k").sum(min_count=m)))
    for values in ([1, 2, 3], [1., 2., 3.], [1., nan, 3.], [True, False, True]):
        print("   sorted", values, show(lambda: pd.Series(values).groupby([0, 0, 1]).sum(min_count=m)), "|",
              show(lambda: pd.DataFrame({"k": ["a", "a", "b"], "v": values}).groupby("k").sum(min_count=m)))

for s in (pd.Series([1, 2, 3]), pd.Series([1.5, 2, 3]), pd.Series(["a", "b", "c"])):
    for name, f in (("index", lambda x: x.index), ("range", lambda x: pd.RangeIndex(len(x))),
                    ("Index", lambda x: pd.Index([len(x)])), ("str Index", lambda x: pd.Index(["a"])),
                    ("array", lambda x: np.array([1.5]))):
        r = s.groupby([0, 0, 1]).agg(f)
        print("agg", s.dtype, name, r.dtype, [type(v).__name__ + str(getattr(v, "dtype", "")) for v in r])

one = pd.Series(["x"], dtype="category")
three = pd.Series([3], dtype="category")
for a, b, c in ((True, True, one), (True, 2, one), (True, True, three), (1, 2, three), (1.5, True, three), ("q", True, one),
                (np.int8(100), np.int8(100), one), (1.5, 2.5, one)):
    d = pd.DataFrame({"a": [a], "b": [b], "c": c})
    r = d.apply(lambda row: row["b"] + row["b"], axis=1)
    print("row", repr(a), repr(b), c.dtype.categories.dtype, r.dtype, r.tolist(),
          d.apply(lambda row: str([type(v).__name__ for v in row]), axis=1).tolist())
