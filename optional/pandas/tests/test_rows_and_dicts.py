# A frame of nested dicts (rows in the keys' order), rows given to apply (Python's values), get_dummies' labels of ints
# beside a missing value, as pandas 3.1.
import pandas as pd
from _cases import case

nan = float("nan")
DICTS = {"int": {"x": {2: 7, 1: 8}, "y": {1: 9}}, "same": {"x": {2: 7, 1: 8}, "y": {1: 9, 2: 0}},
         "str": {"x": {"b": 1, "a": 2}, "y": {"c": 1}}, "mixed": {"x": {1: 1, "a": 2}, "y": {0: 3}},
         "scalar": {"x": {2: 1, 0: 4}, "y": 3}, "list": {"x": {0: 1}, "y": [4]}, "series": {"x": {2: 1}, "y": pd.Series([5, 6])},
         "time": {"x": {pd.Timestamp("2020-01-02"): 1, pd.Timestamp("2020-01-01"): 2}, "y": {pd.Timestamp("2019-01-01"): 1}}}
for name, data in DICTS.items():
    case("dicts.%s" % name, lambda: pd.DataFrame(data))
    case("dicts.%s.columns" % name, lambda: pd.DataFrame(data, columns=["y", "x"]))
    if name != "list":
        case("dicts.%s.index" % name, lambda: pd.DataFrame(data, index=[1, 2]))
case("dict.no-rows", lambda: pd.DataFrame({"x": [], "w": 1}).dtypes)

FRAMES = {"bool-int": pd.DataFrame({"a": [True, False], "b": [True, True], "c": [0, 5]}),
          "bool-float": pd.DataFrame({"a": [True, False], "b": [1.5, 2.0]}), "int-str": pd.DataFrame({"a": [1, 2], "b": ["x", "y"]}),
          "int8-bool": pd.DataFrame({"a": pd.Series([1], dtype="int8"), "b": [True]}), "int-float": pd.DataFrame({"a": [1], "b": [0.5]})}
FUNCS = {"sum": lambda r: r.sum(), "add": lambda r: r["a"] + r["b"], "mul": lambda r: r["a"] * r["b"], "max": lambda r: r.max(),
         "types": lambda r: str([type(v).__name__ for v in r]), "name": lambda r: type(r.name).__name__, "first": lambda r: r.iloc[0]}
for name, d in FRAMES.items():
    for f, func in FUNCS.items():
        if (name, f) != ("int-str", "max"):
            case("apply.%s.%s" % (name, f), lambda: d.apply(func, axis=1))
    case("row.%s" % name, lambda: d.iloc[0])
    case("row.%s.types" % name, lambda: [type(v).__name__ for v in d.iloc[0]] + [type(d.iloc[0].name).__name__])

for name, v in {"int": [1, 2], "int8": pd.Series([1, 2], dtype="int8"), "float": [1.5, nan], "whole": [1.0, None], "str": ["b", None],
                "category": pd.Series([1, 2], dtype="category")}.items():
    for na in (False, True):
        case("dummies.%s.%s" % (name, na), lambda: pd.get_dummies(v, prefix="p", dummy_na=na))
        case("dummies.%s.%s.frame" % (name, na), lambda: pd.get_dummies(pd.DataFrame({"k": v, "m": [0, 1]}), columns=["k"], dummy_na=na))
