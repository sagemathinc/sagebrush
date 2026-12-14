# DataFrame reductions over both axes (axis=None): pandas 3 reduces the
# frame's values to one scalar, in their common dtype; the scalar's type and
# value, skipna, numeric_only, mixed dtypes, empty frames and all-NaN columns,
# the order of a long float sum (bit for bit), and count's refusal of
# axis=None.  axis=0 and axis=1 stay a Series per column or per row.
import numpy as np
import pandas as pd
from _cases import case


def typed(v):
    return (type(v).__name__, repr(v))


frames = [
    ("int", pd.DataFrame({"a": [1, 2], "b": [3, 4]})),
    ("float-nan", pd.DataFrame({"a": [1.5, np.nan], "b": [3.0, 4.25]})),
    ("all-nan-col", pd.DataFrame({"a": [np.nan, np.nan], "b": [3.0, 4.25]})),
    ("all-nan", pd.DataFrame({"a": [np.nan, np.nan], "b": [np.nan, np.nan]})),
    ("bool", pd.DataFrame({"a": [True, False], "b": [True, True]})),
    ("bool-int", pd.DataFrame({"a": [True, False], "b": [3, 4]})),
    ("bool-float", pd.DataFrame({"a": [True, False], "b": [1.5, 2.0]})),
    ("int-float", pd.DataFrame({"a": [1, 2], "b": [0.5, np.nan]})),
    ("float32", pd.DataFrame({"a": np.array([1.5, 2.5], dtype="float32"), "b": np.array([0.1, np.nan], dtype="float32")})),
    ("float32-all-nan", pd.DataFrame({"a": np.array([np.nan, np.nan], dtype="float32")})),
    ("int32-float32", pd.DataFrame({"a": np.array([1, 2], dtype="int32"), "b": np.array([0.1, 0.2], dtype="float32")})),
    ("int16-float32", pd.DataFrame({"a": np.array([1, 2], dtype="int16"), "b": np.array([0.1, 0.2], dtype="float32")})),
    ("uint8", pd.DataFrame({"a": np.array([200, 100], dtype="uint8"), "b": np.array([100, 1], dtype="uint8")})),
    ("int8-uint8", pd.DataFrame({"a": np.array([-1, 100], dtype="int8"), "b": np.array([100, 1], dtype="uint8")})),
    ("str-int", pd.DataFrame({"a": ["x", "y"], "b": [3, 4]})),
    ("int-str", pd.DataFrame({"a": [3, 4], "b": ["x", "y"]})),
    ("int-float-str", pd.DataFrame({"a": [1, 2], "b": [1.5, 2.5], "s": ["x", "y"]})),
    ("str", pd.DataFrame({"a": ["x", "y"], "b": ["p", "q"]})),
    ("str-missing", pd.DataFrame({"a": ["x", None], "b": ["p", "q"]})),
    ("object-int", pd.DataFrame({"a": pd.Series([1, 2], dtype=object), "b": [3, 4]})),
    ("object-mixed", pd.DataFrame({"a": pd.Series([1, "x"], dtype=object), "b": [3, 4]})),
    ("object-order", pd.DataFrame({"a": pd.Series([1e16, 1.0], dtype=object), "b": pd.Series([-1e16, 1.0], dtype=object)})),
    ("object-first-str", pd.DataFrame({"a": pd.Series([1, "p"], dtype=object), "b": pd.Series(["q", 2], dtype=object)})),
    ("rows0", pd.DataFrame({"a": pd.Series([], dtype="int64"), "b": pd.Series([], dtype="float64")})),
    ("rows0-int", pd.DataFrame({"a": pd.Series([], dtype="int64")})),
    ("rows0-bool", pd.DataFrame({"a": pd.Series([], dtype="bool")})),
    ("rows0-bool-int", pd.DataFrame({"a": pd.Series([], dtype="bool"), "b": pd.Series([], dtype="int64")})),
    ("rows0-str", pd.DataFrame({"a": pd.Series([], dtype="str")})),
    ("rows0-str-int", pd.DataFrame({"a": pd.Series([], dtype="int64"), "b": pd.Series([], dtype="str")})),
    ("cols0", pd.DataFrame(index=[0, 1])),
    ("empty", pd.DataFrame()),
]
for name, df in frames:
    for op in ("sum", "mean", "min", "max"):
        f = getattr(df, op)
        case("%s.%s" % (name, op), lambda f=f: typed(f(axis=None)))
        case("%s.%s-noskip" % (name, op), lambda f=f: typed(f(axis=None, skipna=False)))
        case("%s.%s-numeric" % (name, op), lambda f=f: typed(f(axis=None, numeric_only=True)))

# count has no axis=None in pandas 3
case("count", lambda: pd.DataFrame({"a": [1, 2]}).count(axis=None))
case("count-default", lambda: pd.DataFrame({"a": [1, np.nan]}).count())


# the order of a long float sum, bit for bit: column after column, unless a value is missing (skipna fills a
# row-ordered copy); values spread over many magnitudes, so another order rounds differently
def spread(n, k, seed):
    return [(((i * 7919 + seed * 104729) % 2003) - 1001) * 10.0 ** (((i * 31 + seed) % 17) - 8) / 3.0
            for i in range(k * n, (k + 1) * n)]


long_df = pd.DataFrame({"a": spread(1000, 0, 1), "b": spread(1000, 1, 2), "c": spread(1000, 2, 3)})
with_nan = pd.DataFrame({"a": spread(1000, 0, 1), "b": [np.nan if i % 7 == 0 else v for i, v in enumerate(spread(1000, 1, 2))],
                         "c": spread(1000, 2, 3)})
mixed = pd.DataFrame({"a": spread(1000, 0, 4), "i": list(range(1000)), "b": spread(1000, 1, 5)})
mixed_nan = pd.DataFrame({"a": [np.nan if i % 5 == 0 else v for i, v in enumerate(spread(1000, 0, 4))],
                          "i": list(range(1000)), "b": spread(1000, 1, 5)})
f32 = long_df.astype("float32")
f32_nan = with_nan.astype("float32")
for name, df in [("long", long_df), ("long-nan", with_nan), ("long-mixed", mixed), ("long-mixed-nan", mixed_nan),
                 ("long-float32", f32), ("long-float32-nan", f32_nan)]:
    case("%s.sum" % name, lambda df=df: typed(df.sum(axis=None)))
    case("%s.mean" % name, lambda df=df: typed(df.mean(axis=None)))
    case("%s.sum-noskip" % name, lambda df=df: typed(df.sum(axis=None, skipna=False)))
    case("%s.min" % name, lambda df=df: typed(df.min(axis=None)))
    case("%s.max" % name, lambda df=df: typed(df.max(axis=None)))
case("long.sum-sliced", lambda: typed(long_df.iloc[1:].sum(axis=None)))
case("long.sum-columns", lambda: typed(long_df[["a", "c"]].sum(axis=None)))
case("long.sum-sum", lambda: typed(long_df.sum().sum()))

# axis=0 (the default) and axis=1 unchanged: a Series
d = pd.DataFrame({"a": [1, 2], "b": [3.5, np.nan]})
case("axis0.sum", lambda: d.sum())
case("axis0.mean-index", lambda: d.mean(axis="index"))
case("axis0.min", lambda: d.min(axis=0))
case("axis1.max", lambda: d.max(axis=1))
case("axis1.sum-columns", lambda: d.sum(axis="columns"))

# a Series' axis=None is its one axis: a scalar
s = pd.Series([1.5, np.nan, 2.0])
for op in ("sum", "mean", "min", "max"):
    case("series.%s" % op, lambda op=op: typed(getattr(s, op)(axis=None)))
