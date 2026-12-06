# Alignment that brings in a missing label keeps a float column's dtype: float32 stays float32 (NaN is one of its
# values), so later arithmetic rounds in float32, as pandas'; int, bool and str columns still change dtype.
import numpy as np
import pandas as pd
from _cases import case

s = pd.Series([1.0, 2.0], index=[0, 1], dtype="float32")
t = pd.Series([3.5], index=[5], dtype="float32")

case("frame-new-row.dtypes", lambda: pd.DataFrame({"a": s}, index=[0, 1, 2]).dtypes)
case("frame-new-row-sum", lambda: (pd.DataFrame({"a": s}, index=[0, 1, 2])["a"] + 16777216.0).sum())
case("series-new-row", lambda: pd.Series(s, index=[0, 1, 2]))
case("series-new-row-add", lambda: pd.Series(s, index=[0, 1, 2]) + 16777216.0)
case("concat-outer.dtypes", lambda: pd.concat([s, t], axis=1).dtypes)
case("concat-outer", lambda: pd.concat([s, t], axis=1))
case("frame-two-columns.dtypes", lambda: pd.DataFrame({"a": s, "b": t}).dtypes)
case("frame-reorder.dtypes", lambda: pd.DataFrame({"a": s}, index=[1, 0]).dtypes)
case("frame-subset.dtypes", lambda: pd.DataFrame({"a": s}, index=[0]).dtypes)
case("float64-new-row", lambda: pd.Series(pd.Series([1.0, 2.0]), index=[0, 1, 2]))
case("int-new-row", lambda: pd.Series(pd.Series([1, 2]), index=[0, 1, 2]))
case("bool-new-row", lambda: pd.Series(pd.Series([True, False]), index=[0, 1, 2]))
case("str-new-row", lambda: pd.Series(pd.Series(["a", "b"]), index=[0, 2]))
case("float32-sum-with-nan", lambda: pd.Series(pd.Series(np.array([16777216.0, 1.0, 1.0], dtype="float32")), index=[0, 1, 2, 3]).sum())
