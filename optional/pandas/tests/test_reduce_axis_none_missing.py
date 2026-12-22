# DataFrame reductions over both axes (axis=None) of object values with missing ones, as pandas 3.1.0's nanops
# treats them: NaN with skipna=False; with skipna=True the sum fills them with 0, the mean leaves them out, min and
# max skip them (NaN when none are left) (issue #15459)
import numpy as np
import pandas as pd
frames = {
 "obj int None": pd.DataFrame({"x": [1, None, 3]}, dtype=object),
 "obj int nan": pd.DataFrame({"x": [1, np.nan, 3]}, dtype=object),
 "bool None": pd.DataFrame({"x": [True, None]}),
 "obj all None": pd.DataFrame({"x": [None, None]}, dtype=object),
 "obj float None": pd.DataFrame({"x": [1.5, None, 2.5]}, dtype=object),
 "int col + obj None": pd.DataFrame({"a": [5, 6], "x": pd.Series([1, None], dtype=object)}),
 "str + None": pd.DataFrame({"x": ["a", None, "b"]}, dtype=object),
 "str col + int": pd.DataFrame({"s": ["a", None], "n": [1, 2]}),
 "obj neg None": pd.DataFrame({"x": [-2, None, -7]}, dtype=object),
 "bool col + obj None": pd.DataFrame({"b": [True, False], "x": pd.Series([3, None], dtype=object)}),
 "float nan + str": pd.DataFrame({"f": [1.0, np.nan], "s": ["a", "b"]}),
 "int + str None": pd.DataFrame({"a": [1, 2], "s": ["x", None]}),
}
for name, df in frames.items():
    for op in ("sum", "mean", "min", "max"):
        for skipna in (True, False):
            try:
                r = getattr(df, op)(axis=None, skipna=skipna)
                out = "%r %s" % (r, type(r).__name__)
            except Exception as e:
                out = "!! %s %s" % (type(e).__name__, str(e)[:90])
            print("%s | %s skipna=%s | %s" % (name, op, skipna, out))
