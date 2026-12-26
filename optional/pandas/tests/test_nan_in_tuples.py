# Tuples with NaN as keys: pandas' object hash table has a tuple's NaNs alike (in tuples within it too), though a NaN
# made by itself is a different object and equal to none. A NaN in a frozenset, or numpy's own NaN, is only itself.
import numpy as np
import pandas as pd
from _cases import case


def nan():
    return float("nan")


d = pd.DataFrame([{"a": "x", "b": nan(), "v": i} for i in range(5)])
k = d[["a", "b"]].apply(tuple, axis=1)
case("groupby rows as tuples", lambda: d.groupby(k).v.sum().tolist())
case("unique rows", lambda: k.unique().tolist())
case("value_counts rows", lambda: k.value_counts().tolist())
case("rank", lambda: pd.Series([("x", nan()) for _ in range(3)]).rank().tolist())
s = pd.Series([("x", nan()), ("x", nan())])
case("category codes", lambda: s.astype("category").cat.codes.tolist())
case("category count", lambda: len(pd.Categorical(s).categories))
case("groupby itself", lambda: s.groupby(s).size().tolist())
x = pd.Series([(1, nan()), (1, nan()), (1, 2), ((1, nan()), 3), ((1, nan()), 3), nan(), nan(), None], dtype=object)
case("mixed: unique", lambda: len(x.unique()))
case("mixed: value_counts", lambda: x.value_counts(dropna=False).tolist())
case("complex parts", lambda: len(pd.Series([(complex(nan(), 1),), (complex(nan(), 1),), (complex(1, nan()),)]).unique()))
case("None and NaN apart", lambda: len(pd.Series([(1, None), (1, nan()), (1, None)]).unique()))
case("frozensets", lambda: len(pd.Series([frozenset([nan()]), frozenset([nan()])]).unique()))
case("numpy's NaN", lambda: len(pd.Series([(np.float64("nan"),), (np.float64("nan"),)]).unique()))
case("None, NaN and NaT", lambda: len(pd.Series([None, nan(), pd.NaT, nan(), None, 1], dtype=object).unique()))
# values without a hash are refused, whatever else is in the column
for name, v in [("lists", [["red"], ["red"]]), ("dicts", [{"a": 1}, {"a": 1}]), ("tuples with lists", [(1, [2]), (1, [2])]),
                ("sets", [{1}, {1}]), ("a list among others", [1, nan(), ["red"]]), ("NaN beside a list", [(nan(), [1]), 1])]:
    u = pd.Series(v, dtype=object)
    f = pd.DataFrame({"k": u, "v": range(len(v))})
    for what, run in [("unique", lambda: len(u.unique())), ("groupby column", lambda: f.groupby("k").v.sum().tolist()), ("groupby Series", lambda: f.groupby(u).v.sum().tolist()),
                      ("category", lambda: u.astype("category").cat.codes.tolist()), ("Categorical", lambda: len(pd.Categorical(v).categories)), ("get_dummies", lambda: pd.get_dummies(u).shape)]:
        try:
            print(name, what, run())
        except TypeError:
            print(name, what, "TypeError")
