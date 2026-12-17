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
 "i cat + other i cat": pd.DataFrame({"c": pd.Categorical([1, 2]), "d": pd.Categorical([3, 2])}),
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
# (one row read where a categorical's value is missing: float64 for integer categories, object for bool ones, the
# NaN kept; the other rows in the common dtype)
for name, df in {"i cat nan + int": pd.DataFrame({"c": pd.Categorical([1, None]), "n": [1, 2]}),
                 "b cat nan + bool": pd.DataFrame({"c": pd.Categorical([True, None]), "n": [True, False]})}.items():
    for i in (0, 1):
        for what, r in (("iloc", df.iloc[i]), ("loc", df.loc[i])):
            print(name, "|", what, i, r.dtype, [repr(x) for x in r])
# (categories of equal values but different dtypes: their common dtype, not one categorical)
for name, df in {"i cat + b cat": pd.DataFrame({"a": pd.Categorical([0, 1]), "b": pd.Categorical([True, False])}),
                 "i cat + f cat": pd.DataFrame({"a": pd.Categorical([1, 2]), "b": pd.Categorical([2.0, 1.0])})}.items():
    r = df.iloc[0]
    print(name, "| iloc", r.dtype, [repr(x) for x in r], "| T", [str(d) for d in df.T.dtypes], repr(df.T.iloc[1, 0]))
# (str categories with str columns: a row read is str, the transpose object)
for name, df in {"s cat + str": pd.DataFrame({"c": pd.Categorical(["x", "y"]), "s": ["a", "b"]}),
                 "s cat + s cat": pd.DataFrame({"c": pd.Categorical(["x", "y"]), "s": pd.Categorical(["a", "b"])})}.items():
    print(name, "|", df.iloc[0].dtype, df.loc[1].dtype, df.T[0].dtype, df.iloc[0].tolist())
# (apply's rows, which pandas takes from the whole frame's values: an integer categorical's missing value leaves
# the other columns' integers as they are; pandas' row is int64 there, its NaN cast to an integer, Sagebrush's object)
for name, df in {"i cat nan + int": pd.DataFrame({"c": pd.Categorical([1, None]), "id": [10, 20]}),
                 "f cat nan + int": pd.DataFrame({"c": pd.Categorical([1.5, None]), "id": [10, 20]}),
                 "i cat + int": pd.DataFrame({"c": pd.Categorical([1, 2]), "id": [10, 20]}),
                 "s cat + str": pd.DataFrame({"c": pd.Categorical(["x", "y"]), "id": ["a", "b"]})}.items():
    print(name, "| apply", df.apply(lambda r: repr(r["id"]), axis=1).tolist())
