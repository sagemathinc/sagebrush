# Reductions: sum, mean, min, max, count with skipna, on Series and
# DataFrame (plan-pandas-m1-r1 §0), and their result types (r7 §B: a
# scalar, never a 0-d array).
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
# (row-wise mean, axis=1: issue #3886)
case("df.mean-axis1", lambda: pd.DataFrame({"u": [2.0, None], "v": [4.0, 6.0]}).mean(axis=1))
case("df.mean-axis1-noskip", lambda: pd.DataFrame({"u": [2.0, None], "v": [4.0, 6.0]}).mean(axis=1, skipna=False))
case("df.mean-columns-int", lambda: pd.DataFrame({"a": [1, 2], "b": [2, 5]}, index=["x", "y"]).mean(axis="columns"))
case("df.mean-axis1-int-float", lambda: df[["i", "f"]].mean(axis=1))
case("df.mean-axis1-bool", lambda: df[["i", "f", "b"]].mean(axis=1))
case("df.mean-axis1-numeric", lambda: df.mean(axis=1, numeric_only=True))
case("df.mean-axis1-float32", lambda: pd.DataFrame({"a": np.array([1, 2], dtype="float32"),
                                                    "b": np.array([2, 4], dtype="int16")}).mean(axis=1))
case("df.mean-axis1-all-nan", lambda: pd.DataFrame({"a": [np.nan, 1.0], "b": [np.nan, 2.0]}).mean(axis=1))
case("df.mean-axis1-no-columns", lambda: pd.DataFrame(index=[0, 1]).mean(axis=1))
case("df.mean-axis1-no-rows", lambda: pd.DataFrame({"a": []}, dtype="int64").mean(axis=1))
case("df.mean-axis1-pairwise", lambda: pd.DataFrame({"c%d" % k: [1e16 if k == 0 else -1e16 if k == 11 else 1.0]
                                                     for k in range(12)}).mean(axis=1))
case("df.mean-axis1-named-index", lambda: pd.DataFrame({"a": [1.0, 3.0]}, index=pd.Index([5, 6], name="k")).mean(axis=1))
# (each dtype's columns summed together, in the order of the dtype's first column; several rows left to right)
case("df.mean-axis1-cancel-2rows", lambda: pd.DataFrame([[1e16] + [1.0] * 10 + [-1e16]] * 2).mean(axis=1))
case("df.mean-axis1-float32-bool", lambda: pd.DataFrame({"a": np.array([3e38], dtype="float32"),
                                                         "b": np.array([3e38], dtype="float32"), "c": [True]}).mean(axis=1))
case("df.mean-axis1-int-bool", lambda: pd.DataFrame({"a": [2 ** 53], "b": [True], "c": [-2 ** 53]}).mean(axis=1))
case("df.mean-axis1-float-int-float", lambda: pd.DataFrame({"x": [float(2 ** 53)] * 2, "a": [1] * 2,
                                                            "c": [-float(2 ** 53)] * 2}).mean(axis=1))
case("df.mean-axis1-no-rows-float32", lambda: pd.DataFrame({"a": np.array([], dtype="float32")}).mean(axis=1))
case("df.mean-axis1-skipna-None", lambda: pd.DataFrame([[np.nan, 3.0]]).mean(axis=1, skipna=None))
case("df.mean-axis-ndarray", lambda: pd.DataFrame([[1, 3]]).mean(axis=np.array([1])))
# (pandas' blocks: a transposed frame is one block whose rows are contiguous, summed pairwise; a column set by
# df[label] = value is a block of its own, after the others; the sum starts at +0.0)
_v = [1e16] + [1.0] * 10 + [-1e16]
case("df.mean-axis1-transposed", lambda: pd.DataFrame([[x, x] for x in _v]).T.mean(axis=1))
case("df.mean-axis1-transposed-copy", lambda: pd.DataFrame([[x, x] for x in _v]).T.copy().head(2).mean(axis=1))


def _set_columns():
    f = pd.DataFrame({"a": [1e16, 1e16]})
    f["b"] = [1, 1]
    f["c"] = [-1e16, -1e16]
    return f


case("df.mean-axis1-set-columns", lambda: _set_columns().mean(axis=1))
case("df.mean-axis1-set-columns-select", lambda: _set_columns()[["c", "a", "b"]].mean(axis=1))
case("df.mean-axis1-set-columns-copy", lambda: _set_columns().copy().mean(axis=1))
case("df.mean-axis1-negative-zero", lambda: [bool(np.signbit(x)) for x in pd.DataFrame({"a": [-0.0, -0.0]}).mean(axis=1)])
case("df.mean-axis1-negative-zero-noskip", lambda: [bool(np.signbit(x)) for x in
                                                    pd.DataFrame({"a": [-0.0], "b": [-0.0]}).mean(axis=1, skipna=False)])
