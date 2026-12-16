# DataFrame.T and row reads (iloc, loc) across a categorical column and other columns, in pandas 3.1.0's common dtype:
# the categories' dtype with the other columns' (CategoricalDtype._get_common_dtype), so float categories with an
# int column are float64, int categories with an int column int64 (issue #15481)
import numpy as np
import pandas as pd
cases = {
 "f cat + int": pd.DataFrame({"c": pd.Categorical([1.5, 2.5, 1.5]), "n": [1, 2, 3]}),
 "i cat + int": pd.DataFrame({"c": pd.Categorical([1, 2, 1]), "n": [1, 2, 3]}),
 "i cat + float": pd.DataFrame({"c": pd.Categorical([1, 2, 1]), "n": [1.5, 2, 3]}),
 "b cat + bool": pd.DataFrame({"c": pd.Categorical([True, False, True]), "n": [True, True, False]}),
 "b cat + int": pd.DataFrame({"c": pd.Categorical([True, False, True]), "n": [1, 2, 3]}),
 "f cat + f cat": pd.DataFrame({"c": pd.Categorical([1.5, 2.5]), "d": pd.Categorical([3.5, 1.5])}),
 "i cat + i cat same": pd.DataFrame({"c": pd.Categorical([1, 2]), "d": pd.Categorical([1, 2])}),
 "i cat + other i cat": pd.DataFrame({"c": pd.Categorical([1, 2]), "d": pd.Categorical([3, 2])}),
 "i cat alone": pd.DataFrame({"c": pd.Categorical([1, 2, 1])}),
 "s cat + int": pd.DataFrame({"c": pd.Categorical(["a", "b"]), "n": [1, 2]}),
 "f cat nan + int": pd.DataFrame({"c": pd.Categorical([1.5, None]), "n": [1, 2]}),
 "i cat + f32": pd.DataFrame({"c": pd.Categorical([1, 2]), "n": np.array([1, 2], dtype=np.float32)}),
 "i cat + i8": pd.DataFrame({"c": pd.Categorical([1, 2]), "n": np.array([1, 2], dtype=np.int8)}),
}
for name, df in cases.items():
    t = df.T
    v = t.iloc[0, 0]
    print(name, "| T", list(map(str, t.dtypes)), type(v).__name__, repr(v))
    for what, f in (("iloc row", lambda: df.iloc[1]), ("loc row", lambda: df.loc[0]), ("T col", lambda: t[1])):
        r = f()
        print(name, "|", what, r.dtype, [repr(x) for x in r])
# (a bool categorical with a missing value next to a bool column: its row is an object one, the NaN kept)
df = pd.DataFrame({"c": pd.Categorical([True, None]), "n": [True, False]})
r = df.iloc[1]
print("b cat nan + bool | iloc row", r.dtype, [repr(x) for x in r])
