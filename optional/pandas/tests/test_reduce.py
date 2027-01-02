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

# (a total of int64 values past 2**53, which no float64 holds)
case("past-2-53.sum", lambda: typed(pd.Series([2 ** 52, 2 ** 52, 1]).sum()))
case("past-2-53.sum-negative", lambda: typed(pd.Series([-2 ** 52, -2 ** 52, -1]).sum()))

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


# (review of #6833: a column replaced in a transposed frame splits its block, so a deep copy, head and tail
# consolidate it into one whose columns are contiguous; a column added keeps the block; drop keeps a slice of it;
# transposing twice gives contiguous columns; with skipna a block holding a NaN is summed from a filled C-ordered
# copy; the means printed exactly, as the repr rounds 79.99999999999999 to 80.0)
def _exact(s):
    # (the row means exactly: the repr rounds 79.99999999999999 to 80.0)
    return s.tolist()


def _witness():
    d = pd.DataFrame([[70.1, 85.0], [0.0, 0.0], [89.8, 85.0]]).T
    d[1] = [80.1, 85.0]
    return d


def _inserted():
    d = pd.DataFrame([[70.1, 85.0], [0.0, 0.0], [89.8, 85.0]]).T
    d[3] = [80.1, 85.0]
    return d


case("df.mean-axis1-replaced-transposed-copy", lambda: (_exact(_witness().copy().mean(axis=1)), (_witness().copy().mean(axis=1) >= 80).tolist()))
case("df.mean-axis1-replaced-transposed-head", lambda: _exact(_witness().head().mean(axis=1)))
case("df.mean-axis1-replaced-transposed-tail", lambda: _exact(_witness().tail(2).mean(axis=1)))
case("df.mean-axis1-replaced-transposed-columns", lambda: _exact(_witness()[[0, 1, 2]].mean(axis=1)))
case("df.mean-axis1-replaced-transposed-columns-reversed", lambda: _exact(_witness()[[2, 1, 0]].mean(axis=1)))
case("df.mean-axis1-replaced-transposed-iloc-columns", lambda: _exact(_witness().iloc[:, [0, 1, 2]].mean(axis=1)))
case("df.mean-axis1-inserted-transposed", lambda: _exact(_inserted().mean(axis=1)))
case("df.mean-axis1-inserted-transposed-copy", lambda: _exact(_inserted().copy().mean(axis=1)))
case("df.mean-axis1-inserted-transposed-head", lambda: _exact(_inserted().head().mean(axis=1)))
case("df.mean-axis1-inserted-transposed-columns", lambda: _exact(_inserted()[[0, 1, 2, 3]].mean(axis=1)))
_w = [79.9] * 9 + [80.9]
case("df.mean-axis1-transposed-drop", lambda: _exact(pd.DataFrame([[x, 85.0] for x in _w + [0.0]]).T.drop(columns=[10]).mean(axis=1)))
case("df.mean-axis1-transposed-twice", lambda: _exact(pd.DataFrame([_w, [85.0] * 10]).T.T.mean(axis=1)))






def _replaced_middle():
    f = pd.DataFrame({"a": [1e16, 1e16], "b": [2.0, 2.0], "c": [-1e16, -1e16]})
    f["b"] = [1.0, 1.0]
    return f


case("df.mean-axis1-replaced-middle-of-block", lambda: _exact(_replaced_middle().mean(axis=1)))
case("df.mean-axis1-consolidated-copy-order", lambda: _exact(pd.DataFrame({"i": [2 ** 53, 2 ** 53], "f": [1.0, 1.0], "b": [True, True]}).copy().mean(axis=1)))
_v12 = [1e16] + [1.0] * 10 + [-1e16]
case("df.mean-axis1-nan-few-rows", lambda: _exact(pd.DataFrame([_v12 + [np.nan]] * 2).mean(axis=1)))
case("df.mean-axis1-nan-transposed", lambda: _exact(pd.DataFrame([[x, x] for x in _v12 + [np.nan]]).T.mean(axis=1)))
case("df.mean-axis1-nan-transposed-noskip", lambda: _exact(pd.DataFrame([[x, x] for x in _v12 + [np.nan]]).T.mean(axis=1, skipna=False)))


def _cell_written():
    d = pd.DataFrame([[x, x] for x in _v12]).T.copy()
    d.iloc[0, 3] = 1.0
    return d


case("df.mean-axis1-transposed-cell-written", lambda: _exact(_cell_written().mean(axis=1)))


def _view_cell_written():
    d = pd.DataFrame([[x, x] for x in _v12]).T
    d.iloc[0, 3] = 1.0
    return d


case("df.mean-axis1-transposed-view-cell-written", lambda: _exact(_view_cell_written().mean(axis=1)))


def _nan_added():
    # (review 2 of #6833: a NaN in the transposed block, a column added, then copied: one block in pandas)
    d = pd.DataFrame({"a": [0.8] * 10, "b": [np.nan] + [0.8] * 9}).T
    d["final"] = 0.8
    return d


case("df.mean-axis1-nan-transposed-added-copy", lambda: (_exact(_nan_added().copy().mean(axis=1)), (_nan_added().copy().mean(axis=1) >= 0.8).tolist()))
case("df.mean-axis1-nan-transposed-added-head", lambda: _exact(_nan_added().head().mean(axis=1)))
case("df.mean-axis1-nan-transposed-added-tail", lambda: _exact(_nan_added().tail().mean(axis=1)))


def _nan_wide(scores, final, added=None, replace=None):
    # (review 3 of #6833: a NaN in a wide transposed block, columns added (or one replaced), then mean(axis=1))
    d = pd.DataFrame({"a": scores, "b": [np.nan] + scores[1:]}).T
    d["final"] = final
    for k, v in (added or {}).items():
        d[k] = v
    if replace is not None:
        d[replace] = scores[replace]
    return d


_s15 = [80.1] * 15
_mixed = [0.9] * 12 + [0.85, 0.85, 0.95]


def _thresholds(f, t):
    r = f.mean(axis=1)
    return (_exact(r), (r >= t).tolist())


case("df.mean-axis1-nan-wide-added-copy", lambda: _thresholds(_nan_wide(_s15, 80.1).copy(), 80.1))
case("df.mean-axis1-nan-wide-added-head", lambda: _thresholds(_nan_wide(_s15, 80.1).head(), 80.1))
case("df.mean-axis1-nan-wide-added-tail", lambda: _thresholds(_nan_wide(_s15, 80.1).tail(), 80.1))
case("df.mean-axis1-nan-wide-added", lambda: _thresholds(_nan_wide(_s15, 80.1), 80.1))
case("df.mean-axis1-nan-mixed-added-copy", lambda: _thresholds(_nan_wide(_mixed, 0.95).copy(), 0.9))
case("df.mean-axis1-nan-mixed-added-head", lambda: _thresholds(_nan_wide(_mixed, 0.95).head(), 0.9))
case("df.mean-axis1-nan-mixed-added-tail", lambda: _thresholds(_nan_wide(_mixed, 0.95).tail(), 0.9))
case("df.mean-axis1-nan-mixed-added", lambda: _thresholds(_nan_wide(_mixed, 0.95), 0.9))
case("df.mean-axis1-nan-transposed-added", lambda: _exact(_nan_added().mean(axis=1)))
case("df.mean-axis1-nan-transposed-two-added-copy", lambda: _exact(_nan_wide([0.8] * 10, 0.8, {"final2": 0.8}).copy().mean(axis=1)))
case("df.mean-axis1-nan-wide-added-int-copy", lambda: _exact(_nan_wide(_s15, 80.1, {"n": 80}).copy().mean(axis=1)))
case("df.mean-axis1-nan-wide-replaced-copy", lambda: _exact(_nan_wide(_s15, 80.1, replace=3).copy().mean(axis=1)))


def _wide_added():
    # (no NaN: 15 columns of a transposed block and one added; a copy merges them into one block)
    d = pd.DataFrame([[x, x] for x in [80.1] * 9 + [0.1] * 6]).T
    d["final"] = 80.1
    return d


case("df.mean-axis1-wide-added-copy", lambda: (_exact(_wide_added().copy().mean(axis=1)), _exact(_wide_added().mean(axis=1))))


# (review 4 of #6833: .iloc and .loc keep a transposed frame's block of contiguous rows)
def _scores():
    return pd.DataFrame({"a": [0.8] * 10, "b": [0.8] * 10, "c": [0.8] * 10}).T


def _cancel3():
    return pd.DataFrame([[x, x, x] for x in _v]).T


case("df.mean-axis1-transposed-iloc-rows-slice", lambda: _thresholds(_scores().iloc[:2], 0.8))
case("df.mean-axis1-transposed-iloc-rows-from", lambda: _exact(_cancel3().iloc[1:].mean(axis=1)))
case("df.mean-axis1-transposed-iloc-rows-list", lambda: _exact(_cancel3().iloc[[2, 0]].mean(axis=1)))
case("df.mean-axis1-transposed-loc-rows-slice", lambda: _exact(_cancel3().loc[:1].mean(axis=1)))
case("df.mean-axis1-transposed-iloc-columns-slice", lambda: _exact(_cancel3().iloc[:, 0:12].mean(axis=1)))
case("df.mean-axis1-transposed-iloc-both-slices", lambda: _exact(_cancel3().iloc[1:, :12].mean(axis=1)))
case("df.mean-axis1-transposed-loc-columns", lambda: _exact(_cancel3().loc[:, list(range(12))].mean(axis=1)))
case("df.mean-axis1-transposed-loc-both", lambda: _exact(_cancel3().loc[1:, 0:11].mean(axis=1)))


# (review 5 of #6833: rows by a list or a mask out of a slice of a transposed block's columns: pandas copies that
# view in C order, so it is no longer summed pairwise; a slice of rows, or all the columns, keep the block)
def _scores16(added=True):
    d = pd.DataFrame({"a": [80.1] * 16, "b": [80.1] * 16, "c": [80.1] * 16}).T
    if added:
        d["final"] = 80.1
    return d


_m3 = [True, False, True]
_m17 = [True] * 3 + [False] + [True] * 13
case("df.mean-axis1-iloc-rows-list-columns-slice", lambda: _thresholds(_scores16().iloc[[0, 2], 1:], 80.1))
case("df.mean-axis1-loc-rows-list-columns-slice", lambda: _thresholds(_scores16().loc[["a", "c"], 1:], 80.1))
case("df.mean-axis1-iloc-rows-mask-columns-slice", lambda: _thresholds(_scores16().iloc[_m3, 1:], 80.1))
case("df.mean-axis1-loc-rows-mask-columns-slice", lambda: _thresholds(_scores16().loc[_m3, 1:], 80.1))
case("df.mean-axis1-iloc-rows-slice-columns-slice", lambda: _exact(_scores16().iloc[1:, 1:].mean(axis=1)))
case("df.mean-axis1-loc-rows-slice-columns-slice", lambda: _exact(_scores16().loc["b":, 1:].mean(axis=1)))
case("df.mean-axis1-iloc-rows-list-columns-list", lambda: _exact(_scores16().iloc[[0, 2], list(range(1, 17))].mean(axis=1)))
case("df.mean-axis1-iloc-rows-list-columns-mask", lambda: _exact(_scores16().iloc[[0, 2], _m17].mean(axis=1)))
case("df.mean-axis1-iloc-rows-mask-columns-mask", lambda: _exact(_scores16().iloc[_m3, _m17].mean(axis=1)))
case("df.mean-axis1-iloc-rows-slice-columns-mask", lambda: _exact(_scores16().iloc[1:, _m17].mean(axis=1)))
case("df.mean-axis1-iloc-rows-list-columns-all", lambda: _exact(_scores16().iloc[[0, 2], :].mean(axis=1)))
case("df.mean-axis1-iloc-rows-list-columns-slice-no-added", lambda: _exact(_scores16(False).iloc[[0, 2], 1:].mean(axis=1)))
case("df.mean-axis1-loc-rows-list-columns-list", lambda: _exact(_scores16().loc[["a", "c"], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, "final"]].mean(axis=1)))


def _mixed16():
    d = pd.DataFrame({"a": _mixed + [0.9], "b": _mixed + [0.9], "c": _mixed + [0.9]}).T
    d["final"] = 0.95
    return d


case("df.mean-axis1-iloc-rows-list-columns-slice-mixed", lambda: _thresholds(_mixed16().iloc[[0, 2], 1:], 0.9))


# (review 6 of #6833: after such a take, pandas' copy of the block's columns is one block, the columns set since
# blocks of their own after it)
def _assigned_mid_final():
    d = pd.DataFrame({"a": [80.1] * 4, "b": [80.1] * 4, "c": [80.1] * 4}).T
    d["mid"] = 80
    d["final"] = 79.7
    return d


def _nan_eleven():
    d = pd.DataFrame({"a": [0.8] * 11, "b": [0.8] * 11, "c": [0.8, np.nan] + [0.8] * 9}).T
    d["final"] = 0.8
    return d


case("df.mean-axis1-iloc-rows-list-columns-slice-assigned", lambda: _thresholds(_assigned_mid_final().iloc[[0, 2], 1:], 80))
case("df.mean-axis1-loc-rows-list-columns-slice-assigned", lambda: _thresholds(_assigned_mid_final().loc[["a", "c"], 1:], 80))
case("df.mean-axis1-iloc-rows-mask-columns-slice-assigned", lambda: _thresholds(_assigned_mid_final().iloc[_m3, 1:], 80))
case("df.mean-axis1-iloc-rows-list-columns-slice-nan", lambda: _thresholds(_nan_eleven().iloc[[0, 2], 1:], 0.8))
case("df.mean-axis1-loc-rows-mask-columns-slice-nan", lambda: _thresholds(_nan_eleven().loc[_m3, 1:], 0.8))
case("df.mean-axis1-iloc-rows-list-columns-slice-assigned-wide", lambda: _exact(
    _nan_wide(_s15, 80.1, {"i1": 80, "i2": 79}).iloc[[0, 1], 2:].mean(axis=1)))


# (review 7 of #6833: a second selection, a filter, head or tail of such a selection keeps its blocks)
def _scores4():
    d = pd.DataFrame({"a": [80.1] * 4, "b": [80.1] * 4, "c": [80.1] * 4, "d": [80.1] * 4}).T
    d["mid"] = [80, 75, 80, 70]
    d["final"] = 79.7
    return d.iloc[[0, 2, 3], 1:]


def _nan_four():
    d = pd.DataFrame({"a": [0.8] * 11, "b": [0.8] * 11, "c": [0.8, np.nan] + [0.8] * 9, "d": [0.8] * 11}).T
    d["final"] = 0.8
    return d.iloc[[0, 2, 3], 1:]


case("df.mean-axis1-selected-filtered", lambda: (lambda f: _thresholds(f[f["mid"] >= 80], 80))(_scores4()))
case("df.mean-axis1-selected-iloc-rows", lambda: _thresholds(_scores4().iloc[:2], 80))
case("df.mean-axis1-selected-loc-rows", lambda: _thresholds(_scores4().loc[["a", "c"]], 80))
case("df.mean-axis1-selected-iloc-list", lambda: _thresholds(_scores4().iloc[[0, 1]], 80))
case("df.mean-axis1-selected-columns", lambda: _thresholds(_scores4()[[1, 2, 3, "mid", "final"]], 80))
case("df.mean-axis1-selected-copy", lambda: _thresholds(_scores4().copy(), 80))
case("df.mean-axis1-selected-head", lambda: _thresholds(_scores4().head(2), 80))
case("df.mean-axis1-selected-tail", lambda: _thresholds(_scores4().tail(2), 80))
case("df.mean-axis1-selected-nan-iloc-rows", lambda: _thresholds(_nan_four().iloc[:2], 0.8))
case("df.mean-axis1-selected-nan-filtered", lambda: (lambda f: _thresholds(f[[True, True, False]], 0.8))(_nan_four()))
case("df.mean-axis1-selected-nan-head", lambda: _thresholds(_nan_four().head(2), 0.8))


# (review 8 of #6833: a column replaced splits pandas' block into pieces; a later take isn't summed as one block)
def _replaced_one():
    d = pd.DataFrame([[79.8, 0.0, 80.1, 80.1, 80.1, 80.1]] * 3)
    d[1] = [79.8] * 3
    return d


case("df.mean-axis1-replaced-take", lambda: _thresholds(_replaced_one().take([0, 2]), 80))
case("df.mean-axis1-replaced-iloc-rows", lambda: _thresholds(_replaced_one().iloc[[0, 2]], 80))
case("df.mean-axis1-replaced-loc-rows", lambda: _thresholds(_replaced_one().loc[[0, 2]], 80))


def _selected_assigned():
    f = _scores4()
    f["mid"] = [80, 80, 70]
    return f


case("df.mean-axis1-selected-assigned-then-filtered", lambda: (lambda f: _thresholds(f[f["mid"] >= 80], 80))(_selected_assigned()))
