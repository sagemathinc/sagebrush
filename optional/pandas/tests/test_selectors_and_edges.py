# Callable .loc/.iloc keys (each evaluated on the object), a one-item .iloc tuple, groupby(as_index=False) where a
# result already has the key's name, Timestamp.dayofweek as a property, vertical concat with an empty object
# lacking a column, an empty callable groupby agg keeping its dtype, NaT and Timestamp on the left of a Series
# comparison, cat.codes unnamed, and an object sum that fills a missing value with 0, all as pandas'.
import warnings
import pandas as pd
from _cases import case

warnings.simplefilter("ignore")
s = pd.Series([10, 20, 30], index=["a", "b", "c"])
f = pd.DataFrame({"x": [10, 20, 30], "y": [1, 2, 3]}, index=["a", "b", "c"])


def set_loc():
    t = s.copy()
    t.loc[lambda v: v > 10] = 0
    return t


def set_iloc():
    g = f.copy()
    g.iloc[lambda d: [0], 0] = -1
    return g


case("s.loc-callable", lambda: s.loc[lambda v: v > 10])
case("s.iloc-callable", lambda: s.iloc[lambda v: [0, 2]])
case("f.loc-callable", lambda: f.loc[lambda d: d.x > 10])
case("f.loc-callable-pair", lambda: f.loc[lambda d: d.x > 10, lambda d: ["y"]])
case("f.iloc-callable", lambda: f.iloc[lambda d: [0, 2]])
case("f.iloc-callable-pair", lambda: f.iloc[lambda d: [1], lambda d: [0]])
case("s.loc-set-callable", set_loc)
case("f.iloc-set-callable", set_iloc)
case("s.iloc-one-tuple", lambda: pd.Series([10, 20, 30]).iloc[(0,)])
case("f.iloc-one-tuple", lambda: pd.DataFrame({"x": [10, 20, 30]}).iloc[(0,)])
case("s.iloc-two-tuple", lambda: pd.Series([10, 20, 30]).iloc[(0, 1)])
case("f.iloc-three-tuple", lambda: f.iloc[(0, 1, 2)])

g = pd.DataFrame({"k": [1, 1, 2], "v": [2, 3, 4]}).groupby("k", as_index=False)
case("groupby-named-key-name", lambda: g.agg(k=("v", "sum")))
case("groupby-selected-key", lambda: g[["k", "v"]].sum())
case("groupby-named-two", lambda: g.agg(k=("v", "sum"), w=("v", "max")))
case("groupby-dict", lambda: g.agg({"v": "sum"}))
case("groupby-sum", lambda: g.sum())

t = pd.Timestamp("2024-02-29")
case("dayofweek", lambda: (callable(t.dayofweek), t.dayofweek + 1, t.day_of_week))

case("concat-empty-int.dtypes", lambda: pd.concat([pd.DataFrame({"a": [1]}), pd.DataFrame({"b": pd.Series([], dtype="int64")})]).dtypes)
case("concat-empty-bool.dtypes", lambda: pd.concat([pd.DataFrame({"a": [True]}), pd.DataFrame({"b": pd.Series([], dtype="bool")})]).dtypes)
case("concat-both-empty.dtypes", lambda: pd.concat([pd.DataFrame({"a": pd.Series([], dtype="int64")}), pd.DataFrame({"b": pd.Series([], dtype="int64")})]).dtypes)
case("concat-empty-float.dtypes", lambda: pd.concat([pd.DataFrame({"a": [1.5]}), pd.DataFrame({"b": pd.Series([], dtype="float64")})]).dtypes)

for dt in ("float64", "float32", "int64", "bool"):
    case("empty-agg-%s.dtype" % dt, lambda: pd.Series([], dtype=dt).groupby([]).agg(lambda v: v.sum()).dtype)

u = pd.Series([t, pd.NaT], dtype="datetime64[us]", index=["row1", "row2"])
case("NaT==s", lambda: pd.NaT == u)
case("t==s", lambda: t == u)
case("NaT!=s", lambda: pd.NaT != u)
case("t!=s", lambda: t != u)
case("NaT<s", lambda: pd.NaT < u)
case("t<s", lambda: t < u)
case("t==t", lambda: t == pd.Timestamp("2024-02-29"))

case("codes.name", lambda: pd.Series(["a", "b", None], dtype="category", name="grade").cat.codes.name)
case("object-sum-x-None", lambda: pd.Series(["x", None], dtype="object").sum())
case("object-sum-None-x", lambda: pd.Series([None, "x"], dtype="object").sum())
case("object-sum-1-None", lambda: pd.Series([1, None], dtype="object").sum())
case("object-sum-None-None", lambda: pd.Series([None, None], dtype="object").sum())
case("object-sum-x-y", lambda: pd.Series(["x", "y"], dtype="object").sum())
case("object-sum-skipna-false", lambda: pd.Series(["x", None], dtype="object").sum(skipna=False))

# (the selected key column with as_index=False: one column of the results; NaT and Timestamp against a NumPy array)
import numpy as np
case("groupby-key-column-sum", lambda: g["k"].sum())
case("groupby-other-column-sum", lambda: g["v"].sum())
case("groupby-key-column-max", lambda: g["k"].agg("max"))
arr = np.array([1.0, 2.0])
case("NaT==array", lambda: pd.NaT == arr)
case("NaT!=array", lambda: pd.NaT != arr)
case("NaT<array", lambda: pd.NaT < arr)
case("t==array", lambda: t == arr)
case("t!=array", lambda: t != arr)
case("NaT==2d-array", lambda: pd.NaT == np.ones((2, 2)))
# (NaT's ordering against an array: an object array compared element by element, any other array a TypeError)
for name, x in (("NaT-objects", np.array([[pd.NaT, pd.NaT]], dtype=object)), ("times", np.array([t, pd.Timestamp("2025-01-01")], dtype=object)),
                ("mixed-objects", np.array([1, "x"], dtype=object)), ("floats", np.array([1.0, 2.0]))):
    case("NaT<%s" % name, lambda: pd.NaT < x)
    case("NaT>=%s" % name, lambda: pd.NaT >= x)
