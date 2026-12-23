# The sum of an object Series with missing values, as pandas 3.1's nansum adds it: a missing value is 0 beside others.
import pandas as pd
from _cases import case

nan = float("nan")
for name, v in {"int": [1, None, 2], "whole": [1, 2], "float": [1.5, nan, 2], "str": ["a", "b"], "str-none": ["a", None],
                "none-str": [None, "a"], "tuple": [(1,), (2,)], "tuple-none": [(1,), None], "bool": [True, None, True],
                "all": [None, nan], "big": [10 ** 30, None], "empty": []}.items():
    case(name, lambda: pd.Series(v, dtype=object).sum())
    case(name + ".keep", lambda: pd.Series(v, dtype=object).sum(skipna=False))
case("frame", lambda: pd.DataFrame({"a": pd.Series([1, None], dtype=object), "b": pd.Series(["x", "y"], dtype=object)}).sum())
