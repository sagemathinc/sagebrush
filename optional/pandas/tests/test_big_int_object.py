# An int outside int64 beside a str, a bool, a time or another object makes an
# object column, as pandas infers it (#6148): a numpy uint64 column label, as in
# seaborn's pairplot(hue=...), and Series and Index values.
import datetime
import decimal
import numpy as np
import pandas as pd
from _cases import case

k = np.uint64(2 ** 63)
df = pd.DataFrame({"x": [1, 2, 3, 4], k: ["a", "a", "b", "b"]})
case("frame.uint64-label", lambda: df)
case("frame.uint64-label-columns", lambda: df.columns)
case("frame.uint64-label-get", lambda: df[k].tolist())
case("frame.uint64-label-in", lambda: (k in df.columns, 2 ** 63 in df.columns, df.columns.get_loc(k)))
case("frame.uint64-label-groupby", lambda: df.groupby(k)["x"].sum())
case("index.str-uint64", lambda: pd.Index(["x", k]))
case("series.str-int-past-int64", lambda: pd.Series(["a", 2 ** 63]))
case("series.str-int-past-uint64", lambda: pd.Series(["a", 2 ** 64]))
case("series.str-int-below-int64", lambda: pd.Series(["a", -2 ** 63 - 1]))
case("series.str-nan-int-past-int64", lambda: pd.Series(["a", float("nan"), 2 ** 63]).tolist())
case("series.bool-int-past-int64", lambda: pd.Series([True, 2 ** 63]))
case("series.tuple-int-past-int64", lambda: pd.Series([(1,), 2 ** 63]).tolist())
case("series.datetime-int-past-int64", lambda: pd.Series([datetime.datetime(2020, 1, 1), 2 ** 63]).dtype)
case("series.int-past-int64-counts", lambda: pd.Series(["a", 2 ** 63, 2 ** 63]).value_counts())
case("series.int-past-int64-eq", lambda: pd.Series(["a", 2 ** 63]) == 2 ** 63)
# (complex numbers beside it make complex128, refused: test_unsupported.py; with a str,
# a bool or a Decimal as well, object again)
case("series.complex-str-int-past-int64", lambda: pd.Series([2 ** 63, 1j, "a"]).tolist())
case("series.complex-bool-int-past-int64", lambda: pd.Series([2 ** 63, True, 1j]).tolist())
case("series.decimal-int-past-int64", lambda: pd.Series([2 ** 63, decimal.Decimal(1)]).tolist())
