# Reductions: sum, mean, min, max, count with skipna, on Series and
# DataFrame (plan-pandas-m1-r1 §0), and their result types (r7 §B: a
# scalar, never a 0-d array).
from decimal import Decimal

import numpy as np
import pandas as pd
from _cases import case


def getattr_op(s, op):
    return {"sum": s.sum, "mean": s.mean, "min": s.min, "max": s.max, "count": s.count}[op]

df = pd.DataFrame({"i": [1, 2], "f": [1.5, np.nan], "b": [True, False], "s": ["a", "b"]})


def typed(v):
    return (type(v).__name__, repr(v))


for name, s in [("int", pd.Series([1, 2, 3])), ("float", pd.Series([1.5, np.nan, 2.5])),
                ("bool", pd.Series([True, False, True])), ("str", pd.Series(["b", None, "a"])),
                ("empty-float", pd.Series([], dtype=float)), ("empty-int", pd.Series([], dtype="int64")),
                ("all-nan", pd.Series([np.nan, np.nan])), ("near-2-53", pd.Series([2 ** 52, 2 ** 51, -5])),
                ("neg-zero", pd.Series([-0.0, -0.0])), ("inf", pd.Series([np.inf, 1.0, -np.inf])),
                ("cancel", pd.Series([1e16, 1.0, -1e16]))]:
    for op in ("sum", "mean", "min", "max", "count"):
        case("%s.%s" % (name, op), lambda s=s, op=op: typed(getattr_op(s, op)()))
    case("%s.sum-noskip" % name, lambda s=s: typed(s.sum(skipna=False)))
    case("%s.mean-noskip" % name, lambda s=s: typed(s.mean(skipna=False)))
    case("%s.min-noskip" % name, lambda s=s: typed(s.min(skipna=False)))

case("df.sum", lambda: df.sum())
case("df.sum-numeric", lambda: df.sum(numeric_only=True))
case("df.mean", lambda: df.mean())
case("df.mean-numeric", lambda: df.mean(numeric_only=True))
case("df.min", lambda: df.min())
case("df.max-numeric", lambda: df.max(numeric_only=True))
case("df.count", lambda: df.count())
case("df.int-bool-min", lambda: df[["i", "b"]].min())
case("df.int-bool-sum", lambda: df[["i", "b"]].sum())
case("df.int-sum", lambda: df[["i"]].sum())
case("df.int-float-max", lambda: df[["i", "f"]].max())
case("df.sum-noskip", lambda: df[["i", "f"]].sum(skipna=False))
case("df.big", lambda: pd.DataFrame({"a": np.arange(100000, dtype="float64") * 0.1, "b": np.arange(100000)}).sum())
case("df.big-mean", lambda: pd.DataFrame({"a": np.arange(100000, dtype="float64") * 0.1}).mean())
case("df.empty-sum", lambda: pd.DataFrame({"a": []}, dtype="float64").sum())

# Row-wise reductions (axis=1 or "columns", #3885): each row in numpy's common
# dtype of the frame's (numeric) columns, on the frame's index.
rows = pd.DataFrame({"i": [1, 2], "f": [1.5, np.nan], "b": [True, False]}, index=["x", "y"])
case("rows.float-sum", lambda: pd.DataFrame({"u": [2.0, 4.0, 6.0], "v": [1.0, 3.0, 5.0]}).sum(axis=1))
for op in ("sum", "mean", "min", "max", "count"):
    case("rows.%s" % op, lambda op=op: getattr_op(rows, op)(axis=1))
    case("rows.%s-columns" % op, lambda op=op: getattr_op(rows[["i", "f"]], op)(axis="columns"))
    case("rows.%s-int" % op, lambda op=op: getattr_op(rows[["i"]], op)(axis=1))
    case("rows.%s-bool" % op, lambda op=op: getattr_op(rows[["b"]], op)(axis=1))
    case("rows.%s-int-bool" % op, lambda op=op: getattr_op(rows[["i", "b"]], op)(axis=1))
    case("rows.%s-no-columns" % op, lambda op=op: getattr_op(pd.DataFrame(index=[0, 1]), op)(axis=1))
case("rows.sum-numeric", lambda: df.sum(axis=1, numeric_only=True))
case("rows.count-str", lambda: df.count(axis=1))
case("rows.sum-noskip", lambda: rows.sum(axis=1, skipna=False))
case("rows.mean-noskip", lambda: rows[["i", "f"]].mean(axis=1, skipna=False))
case("rows.all-nan", lambda: (pd.DataFrame({"a": [np.nan], "b": [np.nan]}).sum(axis=1), pd.DataFrame({"a": [np.nan], "b": [np.nan]}).min(axis=1)))
case("rows.empty", lambda: (pd.DataFrame({"a": []}, dtype="float64").sum(axis=1), pd.DataFrame({"a": []}, dtype="float64").count(axis=1)))
case("rows.float32", lambda: pd.DataFrame({"a": np.array([1, 2], dtype="float32"), "b": np.array([3, 4], dtype="float32")}).mean(axis=1))
# (review of #6838) sum and mean take NumPy's result_type of all the columns
# (int16, uint16 and float32: float32), min and max promote column by column
# (int32, then float64); a frame with no rows; float64 missing values count
# as 0 in the pairwise sum; an int64 sum passing 2**53 on the way; complex and
# Decimal NaNs are missing.
mixed = pd.DataFrame({"a": np.array([0], dtype="int16"), "b": np.array([1], dtype="uint16"),
                      "c": np.array([1234], dtype="float32")})
for op in ("sum", "mean", "min", "max"):
    case("rows.%s-int16-uint16-float32" % op, lambda op=op: getattr_op(mixed, op)(axis=1))
    case("rows.%s-float32-int16-uint16" % op, lambda op=op: getattr_op(mixed[["c", "a", "b"]], op)(axis=1))
    for ds in (("int64",), ("float32",), ("int8",), ("bool",), ("int8", "uint8"), ("float32", "int8"),
               ("int64", "float64"), ("float64", "float32")):
        case("rows.%s-no-rows-%s" % (op, "-".join(ds)),
             lambda op=op, ds=ds: getattr_op(pd.DataFrame({"c%d" % k: np.array([], dtype=d) for k, d in enumerate(ds)}), op)(axis=1))
cancel = [1e16, 1., 1e16, np.nan, 1., 1., -1., -1e16, -1e16]
case("rows.cancel-nan", lambda: (pd.DataFrame([cancel]).sum(axis=1), pd.DataFrame([cancel]).mean(axis=1)))
case("cancel-nan.sum-mean", lambda: (typed(pd.Series(cancel).sum()), typed(pd.Series(cancel).mean())))
case("rows.int-past-2-53", lambda: pd.DataFrame({"a": [2 ** 53], "b": [1], "c": [-2 ** 53]}).sum(axis=1))
case("past-2-53.sum", lambda: typed(pd.Series([2 ** 53, 1, -2 ** 53]).sum()))
nan_objs = pd.DataFrame({"x": pd.Series([complex(float("nan"), 0), 1j], dtype="object"),
                         "y": pd.Series([Decimal("NaN"), 2], dtype="object")})
case("rows.count-object-nan", lambda: (nan_objs.count(axis=1), nan_objs.count(), nan_objs["y"].isna()))
# (review 2 of #6838) with skipna=False a complex or Decimal NaN is summed with
# the rest, not a float NaN; a signaling Decimal NaN raises, as pandas.
case("object.sum-noskip-complex-nan", lambda: typed(pd.Series([complex(float("nan"), 1), 1j], dtype="object").sum(skipna=False)))
case("object.sum-noskip-decimal-nan", lambda: typed(pd.Series([Decimal("NaN"), Decimal(1)], dtype="object").sum(skipna=False)))
case("object.sum-snan", lambda: pd.Series([Decimal("sNaN"), Decimal(1)], dtype="object").sum())
case("rows.count-snan", lambda: pd.DataFrame({"x": pd.Series([Decimal("sNaN"), Decimal(1)], dtype="object")}).count(axis=1))
