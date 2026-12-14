# DataFrame.T of columns whose dtypes differ: the transposed object columns hold the Python scalars
# pandas 3.1.0 puts there (int, bool, float, str), not NumPy's; a single-dtype frame keeps its dtype
# (issue #15460)
import numpy as np
import pandas as pd


def show(label, t):
    print(label, [str(d) for d in t.dtypes])
    for j in range(t.shape[1]):
        col = t.iloc[:, j]
        print("  col", j, [type(v).__name__ for v in col], [repr(v) for v in col])
    print("  iloc[0, 0]", type(t.iloc[0, 0]).__name__, repr(t.iloc[0, 0]))
    print("  rows", [[type(v).__name__ for v in t.iloc[i]] for i in range(t.shape[0])])


show("int-bool", pd.DataFrame({"a": [1, 0], "b": [True, False]}).T)
show("int-bool transpose()", pd.DataFrame({"a": [1, 0], "b": [True, False]}).transpose())
show("float-bool", pd.DataFrame({"a": [1.5, 2.0], "b": [True, False]}).T)
show("int-float", pd.DataFrame({"a": [1, 2], "b": [0.5, 1.5]}).T)
show("int-str", pd.DataFrame({"a": [1, 2], "s": ["x", "y"]}).T)
show("int32-bool", pd.DataFrame({"a": np.array([7, 8], dtype=np.int32), "b": [True, False]}).T)
show("uint8-bool", pd.DataFrame({"a": np.array([200, 1], dtype=np.uint8), "b": [False, True]}).T)
show("int-int", pd.DataFrame({"a": [1, 2], "b": [3, 4]}).T)
show("bool-bool", pd.DataFrame({"a": [True, False], "b": [False, False]}).T)
show("int-bool T.T", pd.DataFrame({"a": [1, 0], "b": [True, False]}).T.T)
show("object of NumPy scalars-int", pd.DataFrame({"o": pd.Series([np.int64(5), "x"], dtype=object), "n": [1, 2]}).T)
show("object of NumPy scalars-bool", pd.DataFrame({"o": pd.Series([np.float32(1.5), np.True_], dtype=object), "b": [True, False]}).T)
# (a NumPy scalar already stored as an object, in an object column or as a categorical label, is kept as it is:
# the same object, its arithmetic NumPy's)
x = np.float32(2 ** 24)
for a in ([x, "s"], pd.Categorical([x, "s"])):
    v = pd.DataFrame({"a": a, "b": [True, False]}).T.iloc[0, 0]
    print("stored", type(v).__name__, v is x, float(v + 1))
