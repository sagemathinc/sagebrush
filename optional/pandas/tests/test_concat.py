# pd.concat: Series and DataFrames end to end (axis=0: rows, the union of their columns in order of first appearance,
# or the shared ones with join="inner"; missing cells NaN, an integer column becoming float64 and a bool one object)
# or side by side (axis=1: columns aligned on the row labels); the index joined, or a new RangeIndex.
import numpy as np
import pandas as pd
from _cases import case, dtypes

a = pd.DataFrame({"a": [1, 2], "b": ["u", "v"]})
b = pd.DataFrame({"b": ["w"], "c": [0.5]}, index=[7])
s1 = pd.Series([1, 2], name="p")
s2 = pd.Series([3.5], name="p")

case("rows", lambda: pd.concat([a, b]))
case("rows.dtypes", lambda: dtypes(pd.concat([a, b])))
case("rows.index", lambda: pd.concat([a, b]).index)
case("rows-ignore-index", lambda: pd.concat([a, b], ignore_index=True))
case("rows-ignore-index.index", lambda: pd.concat([a, b], ignore_index=True).index)
case("rows-inner", lambda: pd.concat([a, b], join="inner"))
case("rows-same", lambda: pd.concat([a, a]))
case("rows-same.index", lambda: pd.concat([a, a]).index)
case("rows-range-continues", lambda: pd.concat([a.iloc[:1], a.iloc[1:]]).index)
case("rows-range-continues-2", lambda: pd.concat([a, pd.DataFrame({"a": [3], "b": ["x"]}, index=[2])]).index)
for other in ([2], [3, 5], [3], [2, 4], [2, 3, 4], []):
    case("rows-range-then-labels-%s" % "-".join(map(str, other)),
         lambda other=other: pd.concat([a, pd.DataFrame({"a": [0] * len(other), "b": ["z"] * len(other)}, index=pd.Index(other, dtype="int64"))]).index)
case("rows-labels-then-range", lambda: pd.concat([pd.DataFrame({"a": [0]}, index=[-1]), a]).index)
case("rows-float-then-range", lambda: pd.concat([pd.DataFrame({"a": [0]}, index=[0.0]), a]).index)
case("rows-range-then-float", lambda: pd.concat([a, pd.DataFrame({"a": [0]}, index=[2.0])]).index)
case("rows-ranges-apart", lambda: pd.concat([a, pd.DataFrame({"a": [5, 6]}, index=pd.RangeIndex(4, 6))]).index)
case("rows-ranges-step", lambda: pd.concat([pd.DataFrame({"a": [1, 2]}, index=pd.RangeIndex(0, 4, 2)), pd.DataFrame({"a": [3]}, index=pd.RangeIndex(4, 5))]).index)
case("rows-one-range", lambda: pd.concat([pd.DataFrame({"a": [1]}, index=pd.RangeIndex(3, 9, 6)), pd.DataFrame({"a": []}, index=pd.RangeIndex(0))]).index)
case("rows-empty-int-column", lambda: dtypes(pd.concat([pd.DataFrame({"a": [1]}), pd.DataFrame({"a": pd.Series([], dtype="int64")})])))
case("rows-empty-float-column", lambda: dtypes(pd.concat([pd.DataFrame({"a": [1]}), pd.DataFrame({"a": []})])))
case("rows-empty-str-column", lambda: dtypes(pd.concat([pd.DataFrame({"a": ["x"]}), pd.DataFrame({"a": []})])))
case("rows-nan-int", lambda: dtypes(pd.concat([pd.DataFrame({"a": [1]}), pd.DataFrame({"a": [np.nan]})])))
case("rows-nan-bool", lambda: dtypes(pd.concat([pd.DataFrame({"a": [True]}), pd.DataFrame({"a": [np.nan]})])))
case("rows-nan-str", lambda: dtypes(pd.concat([pd.DataFrame({"a": ["x"]}), pd.DataFrame({"a": [np.nan]})])))
case("series-empty-object", lambda: pd.concat([pd.Series([1, 2]), pd.Series([], dtype=object)]).dtype)
case("series-empty-float", lambda: pd.concat([pd.Series([1, 2]), pd.Series([], dtype=float)]))
case("rows-columns-order", lambda: pd.concat([pd.DataFrame({"b": [1], "a": [2]}), pd.DataFrame({"c": [1], "a": [2]})]))
case("rows-columns-sort", lambda: pd.concat([pd.DataFrame({"b": [1], "a": [2]}), pd.DataFrame({"c": [1], "a": [2]})], sort=True))
case("rows-columns-reordered", lambda: pd.concat([pd.DataFrame({"b": [1], "a": [2]}), pd.DataFrame({"a": [1], "b": [2]})]))
case("rows-bool-gap", lambda: dtypes(pd.concat([pd.DataFrame({"f": [True]}), pd.DataFrame({"g": [1]})])))
case("rows-bool-gap.values", lambda: pd.concat([pd.DataFrame({"f": [True]}), pd.DataFrame({"g": [1]})]))
case("rows-str-gap", lambda: dtypes(pd.concat([a, pd.DataFrame({"a": [9]})])))
case("rows-datetime-gap", lambda: pd.concat([pd.DataFrame({"t": pd.to_datetime(["2020-01-01"])}), pd.DataFrame({"u": [1]})]))
case("rows-uint8-gap", lambda: dtypes(pd.concat([pd.DataFrame({"a": [1]}).astype("uint8"), pd.DataFrame({"b": [1]})])))
case("rows-empty-frame", lambda: pd.concat([a, pd.DataFrame()]))
case("rows-empty-object-column", lambda: dtypes(pd.concat([a, pd.DataFrame({"a": []})])))
case("rows-named-index", lambda: pd.concat([a.set_index("b"), a.set_index("b")]))
case("rows-none-skipped", lambda: pd.concat([a, None]))
case("rows-tuple", lambda: pd.concat((a, a)).shape)
case("rows-generator", lambda: pd.concat(x for x in [a, a]).shape)
case("rows-frame-and-series", lambda: pd.concat([a, pd.Series([9])]))
case("rows-verify-ok", lambda: pd.concat([a, a], ignore_index=True, verify_integrity=True).shape)
case("rows-verify", lambda: pd.concat([a, a], verify_integrity=True))
case("series", lambda: pd.concat([s1, s2]))
case("series.index", lambda: pd.concat([s1, s2]).index)
case("series-names-differ", lambda: pd.concat([s1, s2.rename("q")]))
case("series-ignore-index", lambda: pd.concat([s1, s2], ignore_index=True))
case("series-str-int", lambda: pd.concat([pd.Series(["a"]), pd.Series([1])]))
case("series-bool-int", lambda: pd.concat([pd.Series([True]), pd.Series([1])]))
case("series-uint8-int8", lambda: pd.concat([pd.Series([1]).astype("uint8"), pd.Series([2]).astype("int8")]))
case("series-datetime-float", lambda: pd.concat([pd.Series(pd.to_datetime(["2020-01-01"])), pd.Series([1.5])]))
case("series-index-str-int", lambda: pd.concat([pd.Series([1], index=["a"]), pd.Series([2])]).index)
case("columns", lambda: pd.concat([a, pd.DataFrame({"c": [True, False]})], axis=1))
case("columns-axis-name", lambda: pd.concat([a, a], axis="columns"))
case("columns-misaligned", lambda: pd.concat([a, pd.DataFrame({"c": [True]}, index=[1])], axis=1))
case("columns-misaligned.dtypes", lambda: dtypes(pd.concat([a, pd.DataFrame({"c": [True]}, index=[1])], axis=1)))
case("columns-series", lambda: pd.concat([s1, pd.Series([3, 4])], axis=1))
case("columns-unnamed-series", lambda: pd.concat([pd.Series([1]), pd.Series([2]), pd.Series([3], name="z")], axis=1))
case("columns-frame-and-series", lambda: pd.concat([a, pd.Series([5, 6])], axis=1))
case("columns-union-order", lambda: pd.concat([pd.Series([1, 2], index=[2, 1], name="p"), pd.Series([3], index=[3], name="q")], axis=1))
case("columns-union-sort", lambda: pd.concat([pd.Series([1, 2], index=[2, 1], name="p"), pd.Series([3], index=[3], name="q")], axis=1, sort=True))
case("columns-inner", lambda: pd.concat([pd.Series([1, 2], index=[2, 1], name="p"), pd.Series([3, 4], index=[1, 3], name="q")], axis=1, join="inner"))
case("columns-ignore-index", lambda: pd.concat([a, a], axis=1, ignore_index=True))
case("columns-verify", lambda: pd.concat([a, a], axis=1, verify_integrity=True))
case("empty-list", lambda: pd.concat([]))
case("all-none", lambda: pd.concat([None, None]))
case("not-pandas", lambda: pd.concat([a, 5]))
case("one-frame", lambda: pd.concat(a))
case("bad-join", lambda: pd.concat([a, a], join="left"))
case("bad-axis", lambda: pd.concat([a, a], axis=2))
case("originals-kept", lambda: (pd.concat([a, b]), a, b)[1:])

# missing row labels of object indexes: None, NaN and NaT are distinct labels (pandas' object hashtable), and the
# outer union's labels, inferred as str when they can be, hold NaN for None
def labels_of(r):
    return (r.shape, str(r.index.dtype), [(type(v).__name__, v) for v in r.index])


xo = pd.DataFrame({"x": [1, 2]}, index=pd.Index([None, "a"], dtype=object))
yo = pd.DataFrame({"y": [3, 4]}, index=pd.Index([np.nan, "b"], dtype=object))
to = pd.DataFrame({"t": [5, 6]}, index=pd.Index([pd.NaT, "c"], dtype=object))
case("columns-none-nan-inner", lambda: labels_of(pd.concat([xo, yo], axis=1, join="inner")))
case("columns-nat-nan", lambda: labels_of(pd.concat([yo, to], axis=1)))
# (indexes pandas' Index.equals finds equal, a None matching a float NaN, the first index asked: an unsorted concat
# keeps the first and lines the values up by position, named as all of them; an inner join of equal indexes whose
# labels differ with a repeated one refuses it, a ValueError for Series and InvalidIndexError for frames)
O = lambda labs, name=None: pd.Index(labs, dtype=object, name=name)
eq_rows = [("none-nan", [None], [np.nan]), ("nan-none", [np.nan], [None]), ("none-a-nan-a", [None, "a"], [np.nan, "a"]),
           ("a-none-a-nan", ["a", None], ["a", np.nan]), ("none-1-nan-1", [None, 1], [np.nan, 1])]
for name, left, right in eq_rows:
    sl = pd.Series([2 + i for i in range(len(left))], index=O(left, "k"))
    sr = pd.Series([60 + i for i in range(len(right))], index=O(right, "k"))
    case("columns-equal-%s" % name, lambda sl=sl, sr=sr: (labels_of(pd.concat([sl, sr], axis=1)), pd.concat([sl, sr], axis=1).to_numpy().tolist()))
    case("columns-equal-%s-inner" % name, lambda sl=sl, sr=sr: (labels_of(pd.concat([sl, sr], axis=1, join="inner")), pd.concat([sl, sr], axis=1, join="inner").to_numpy().tolist()))
    fl = pd.DataFrame([[2 + i for i in range(len(left))]], columns=O(left))
    fr = pd.DataFrame([[60 + i for i in range(len(right))]], columns=O(right))
    case("rows-equal-columns-%s" % name, lambda fl=fl, fr=fr: (pd.concat([fl, fr]).columns.tolist(), pd.concat([fl, fr]).to_numpy().tolist()))
case("columns-equal-names-differ", lambda: pd.concat([pd.Series([1, 2], index=O([None, "a"], "x")), pd.Series([3, 4], index=O([np.nan, "a"], "y"))], axis=1).index.name)
case("columns-equal-complex-nan-left", lambda: (lambda r: (r.index.tolist(), r.to_numpy().tolist()))(pd.concat([pd.Series([1, 2], index=O([complex(0, np.nan), 1])), pd.Series([3, 4], index=O([None, 1]))], axis=1, join="inner")))


def refusal(f):
    try:
        r = f()
        return labels_of(r), r.to_numpy().tolist()
    except Exception as ex:
        return type(ex).__name__


for join in ("inner", "outer"):
    case("columns-equal-repeated-frames-%s" % join, lambda join=join: refusal(lambda: pd.concat(
        [pd.DataFrame({"x": [2, 7, 5]}, index=O([None, "a", "a"])), pd.DataFrame({"y": [60, 3, 9]}, index=O([np.nan, "a", "a"]))], axis=1, join=join)))
    case("columns-equal-repeated-series-%s" % join, lambda join=join: refusal(lambda: pd.concat(
        [pd.Series([2, 7], index=O([None, None])), pd.Series([60, 3], index=O([np.nan, np.nan]))], axis=1, join=join)))
case("columns-same-unhashable-inner", lambda: (lambda x: pd.concat([x, x], axis=1, join="inner").to_numpy().tolist())(pd.Series([1, 2], index=O([[1], [2]]))))


# (issue #19254: concat side by side of pieces that all have a DatetimeIndex, as pandas 3's union of times: each label
# as often as the index that has it most, sorted (NaT last) unless sort=False is given, and when sort=True even for
# equal indexes; an empty index adds nothing to the union but empties an inner join; a piece whose index is the
# result's keeps its rows by position; an inner join with a repeated label, or a repeated label to reindex, is
# refused: ValueError for Series, InvalidIndexError for frames)
def times_concat(shapes, frames=False, **kw):
    def piece(i, x):
        idx = pd.DatetimeIndex(x) if x else pd.DatetimeIndex([])
        vals = [float(10 * (i + 1) + k) for k in range(len(x))]
        return pd.DataFrame({"x%d" % i: vals}, index=idx) if frames else pd.Series(vals, index=idx, name="s%d" % i)

    def run():
        try:
            r = pd.concat([piece(i, x) for i, x in enumerate(shapes)], axis=1, **kw)
        except Exception as ex:
            return type(ex).__name__
        return [str(v) for v in r.index.tolist()], r.to_numpy().tolist()
    return run


TU, TT, NT, TW = "2024-01-02", "2024-01-01", None, "2024-01-03"
for name, shapes, kw in [
        ("unsorted", [[TU, TT], [TT]], {}), ("unsorted-sort-false", [[TU, TT], [TT]], {"sort": False}),
        ("unsorted-sort-true", [[TU, TT], [TT]], {"sort": True}), ("nat-twice-once", [[NT, NT], [NT]], {}),
        ("nat-once-twice", [[NT], [NT, NT]], {}), ("t-twice-once", [[TT, TT], [TT]], {}),
        ("nat-last", [[NT, TT], [TT, NT]], {}), ("equal-unsorted", [[TU, TT], [TU, TT]], {}),
        ("equal-sort-true", [[TU, TT], [TU, TT]], {"sort": True}), ("equal-and-empty", [[TU, TT], [TU, TT], []], {}),
        ("repeats-and-empty", [[TT, NT, NT], []], {}), ("t-twice-and-empty", [[TT, TT], []], {}),
        ("empty-sort-true", [[TU, TT], []], {"sort": True}), ("inner-nat-twice-once", [[NT, NT], [NT]], {"join": "inner"}),
        ("inner-empty", [[TU, TT], []], {"join": "inner"}), ("inner-empty-repeats", [[], [NT, NT]], {"join": "inner"}),
        ("reindex-repeats", [[NT, NT], [TT]], {}), ("reindex-repeats-sorted", [[NT, TT, NT], [TT]], {}),
        ("repeats-in-place", [[NT, TT, NT], [TT]], {"sort": False}), ("repeats-sort-true-empty", [[NT, TT, NT], []], {"sort": True})]:
    case("times-%s" % name, times_concat(shapes, **kw))
    case("times-%s-frames" % name, times_concat(shapes, frames=True, **kw))
# (the union is pandas' Index.union of each index in turn: where the next repeats a label, each label together as
# often as the side that has it most, in order of first appearance; with sort not given, unsorted where each
# non-empty index next to a non-empty one is increasing and ends at or before the next one starts and the last index
# is increasing (an empty index between two others breaks the chain, NaT is in no order), else each union in turn
# sorted, but for an equal or empty operand; a frame without columns is checked for repeats too; verify_integrity's
# columns come first)
for name, shapes, kw in [
        ("grouped-repeat-sort-false", [[TT, TU], [TT, TT, TU]], {"sort": False}),
        ("interleaved-repeat-sort-false", [[TT, TU], [TT, TU, TT]], {"sort": False}),
        ("equal-third-sort-false", [[TT, TU, TT], [TT], [TT, TU, TT]], {"sort": False}),
        ("empty-between", [[TU, TT], [], [TT]], {}), ("empty-between-new", [[TU, TT], [], ["2024-01-03"]], {}),
        ("empty-last", [[TU, TT], [TT], []], {}), ("empty-first", [[], [TU, TT], [TT]], {}),
        ("empty-between-nat", [[TU, TT], [], [NT]], {}), ("nat-empty-between", [[NT], [], [TU, TT]], {}),
        ("nat-empty-between-later", [[NT], [], [TT]], {}), ("empty-between-repeats", [[TT, TU, TT], [], [TU, TT]], {}),
        ("empty-between-out-of-order", [[TW], [], [TW], [TT]], {}), ("empty-after-out-of-order", [[TW], [TW], [], [TT]], {}),
        ("empty-around-unsorted", [[TW], [], [TU, TT], []], {})]:
    case("times-%s" % name, times_concat(shapes, **kw))
    case("times-%s-frames" % name, times_concat(shapes, frames=True, **kw))


def _no_columns_repeats():
    try:
        r = pd.concat([pd.DataFrame(index=pd.DatetimeIndex([TT, TT])), pd.DataFrame({"y": [20.0, 21.0]}, index=pd.DatetimeIndex([TT, TU]))], axis=1)
        return [str(v) for v in r.index], r.to_numpy().tolist()
    except Exception as ex:
        return type(ex).__name__


def _integrity_first():
    try:
        pd.concat([pd.DataFrame({"x": [1, 2]}, index=pd.DatetimeIndex([TT, TT])), pd.DataFrame({"x": [3]}, index=pd.DatetimeIndex([TU]))],
                  axis=1, join="inner", verify_integrity=True)
        return "joined"
    except Exception as ex:
        return type(ex).__name__, str(ex).split(":")[0]


case("times-no-columns-repeats", _no_columns_repeats)
case("times-integrity-before-rows", _integrity_first)
# (a sorted concat of indexes pandas' Index.equals finds equal (None against a float NaN), where the sort leaves the
# first index's order: pandas reindexes no piece whose index equals the sorted one, so the values stay by position)
def sorted_pair(a, b):
    def run():
        r = pd.concat([pd.Series([2.0 + i for i in range(len(a))], index=a), pd.Series([60.0 + i for i in range(len(b))], index=b)],
                      axis=1, sort=True)
        return [(type(v).__name__, v) for v in r.index], r.to_numpy().tolist()
    return run


case("sorted-equal-none-nan", sorted_pair([None], [np.nan]))
case("sorted-equal-object-none-nan", sorted_pair(O([None]), O([np.nan])))
case("sorted-equal-object-nan-none", sorted_pair(O([np.nan]), O([None])))
case("sorted-equal-a-none-a-nan", sorted_pair(O(["a", None]), O(["a", np.nan])))
case("sorted-equal-1-none-1-nan", sorted_pair(O([1, None]), O([1, np.nan])))
case("sorted-equal-frames-columns", lambda: pd.concat([pd.DataFrame([[1, 2]], columns=O(["a", None])),
                                                       pd.DataFrame([[3, 4]], columns=O(["a", np.nan]))], sort=True).to_numpy().tolist())
# (the same check on numbers: [1, nan] inferred float against object [1, None])
case("sorted-equal-float-object", lambda: (lambda r: (r.index.tolist(), r.to_numpy().tolist()))(
    pd.concat([pd.Series([1, 2], index=[1, np.nan]), pd.Series([3, 4], index=O([1, None]))], axis=1, sort=True)))
case("sorted-equal-float-object-inner", lambda: (lambda r: (r.index.tolist(), r.to_numpy().tolist()))(
    pd.concat([pd.Series([1, 2], index=[1, np.nan]), pd.Series([3, 4], index=O([1, None]))], axis=1, sort=True, join="inner")))
case("sorted-equal-float-object-axis0", lambda: pd.concat([pd.DataFrame([[1, 2]], columns=[1, np.nan]),
                                                          pd.DataFrame([[3, 4]], columns=O([1, None]))], sort=True).to_numpy().tolist())
# (float64 indexes with NaN labels, as lists with None or NaN make them: a NaN matches a NaN in an inner join and is
# one label in an outer one, on both axes and with any sort; pandas' intersection keeps the indexes' common dtype,
# float64 for integers with floats and object for numbers with an object or str index)
def nan_pair(a, b, axis=1, **kw):
    def run():
        if axis == 1:
            r = pd.concat([pd.Series([10.0 + k for k in range(len(a))], index=a),
                           pd.Series([20.0 + k for k in range(len(b))], index=b)], axis=1, **kw)
            return [str(v) for v in r.index], str(r.index.dtype), r.to_numpy().tolist()
        r = pd.concat([pd.DataFrame([[10.0 + k for k in range(len(a))]], columns=a),
                       pd.DataFrame([[20.0 + k for k in range(len(b))]], columns=b)], **kw)
        return [str(v) for v in r.columns], str(r.columns.dtype), r.to_numpy().tolist() if r.shape[1] else r.shape
    return run


for name, a, b, kw in [
        ("nan-inner", [np.nan, 1], [1, np.nan], {"join": "inner"}),
        ("nan-inner-sort", [np.nan, 1], [1, np.nan], {"join": "inner", "sort": True}),
        ("nan-equal-inner-sort", [np.nan, 1], [np.nan, 1], {"join": "inner", "sort": True}),
        ("none-nan-inner", [None, 1], [1, np.nan], {"join": "inner"}),
        ("nan-only-inner", [np.nan, 1], [np.nan], {"join": "inner"}),
        ("nan-outer", [1, np.nan], [2, None], {}), ("nan-outer-sort", [np.nan, 1], [2, None], {"sort": True}),
        ("nan-numbers-inner", [1, 2], [np.nan, 1], {"join": "inner"}),
        ("nan-str-inner", [np.nan, 1], [None, "a"], {"join": "inner"}),
        ("numbers-none-inner", [1, 2], [None], {"join": "inner"})]:
    case("float-%s" % name, nan_pair(a, b, **kw))
    case("float-%s-axis0" % name, nan_pair(a, b, axis=0, **kw))


# (pandas' intersection of each index in turn, its equal-index shortcut keeping the result (None against a NaN too)
# and its dtype; NaN labels matched as its hash tables do: every Python float NaN one label, any other NaN object
# only itself, None only None; a piece whose index equals the joined one kept by position; an object index sorted
# as numpy's argsort leaves a NaN; a NaT column found by the sort's lookup)
O = lambda v: pd.Index(v, dtype=object)


def side(*ixs, join="inner", sort=False, axis=1):
    def run():
        if axis == 1:
            r = pd.concat([pd.Series([10.0 * (k + 1) + i for i in range(len(x))], index=x) for k, x in enumerate(ixs)],
                          axis=1, join=join, sort=sort)
            ix = r.index
        else:
            r = pd.concat([pd.DataFrame([[10.0 * (k + 1) + i for i in range(len(x))]], columns=x) for k, x in enumerate(ixs)],
                          join=join, sort=sort)
            ix = r.columns
        return [str(v) for v in ix], str(ix.dtype), r.to_numpy().tolist() if r.shape[0] and r.shape[1] else r.shape
    return run


for name, ixs, kw in [
        ("float32-nans", (O([np.float32("nan"), 1]), O([np.float32("nan"), 2])), {}),
        ("float64-nan-objects", (O([np.float64("nan"), 1]), O([np.float64("nan"), 2])), {}),
        ("three-way-none-nan", (O([None]), O([np.nan]), O([None, 1])), {}),
        ("three-way-none-nan-sort", (O([None]), O([np.nan]), O([None, 1])), {"sort": True}),
        ("none-nan-with-float-nan", (O([None, np.nan]), [np.nan]), {"join": "outer"}),
        ("equal-object-sorted", (O([None, np.nan, 1]), O([1, np.nan, None])), {"sort": True}),
        ("empty-float-intersection", ([np.nan], [1.5]), {}), ("object-nan-intersection", (O([np.nan, 1]), O([np.nan, 2])), {}),
        ("str-nan-intersection", ([np.nan, "a"], [np.nan, "b"]), {}),
        ("equal-sorted-keeps-dtype", ([np.nan, 1], O([np.nan, 1])), {"sort": True}),
        ("object-argsort", (O([2, 1, np.nan]), O([2, 1, np.nan])), {"sort": True}),
        ("object-argsort-nan-first", ([np.nan, 1], O([np.nan, 1, 2])), {"sort": True})]:
    case("missing-%s" % name, side(*ixs, **kw))
    case("missing-%s-axis0" % name, side(*ixs, axis=0, **kw))
nat_columns = pd.DataFrame([[10, 11]], columns=pd.to_datetime([None, "2024-01-01"]))
case("nat-columns-sorted", lambda: pd.concat([nat_columns], sort=True).to_numpy().tolist())
case("nat-columns-sorted-inner", lambda: pd.concat([nat_columns], sort=True, join="inner").to_numpy().tolist())
# (equal object indexes sorted: the union is the first index, dtype and all; numpy's argsort partitions labels past
# 16, so the sorted order of more shared labels isn't an insertion sort's)
for name, ixs, kw in [
        ("equal-object-outer-sorted", (O([np.nan, 2, 1]), O([np.nan, 2, 1])), {"sort": True, "join": "outer"}),
        ("object-argsort-17", (O([17, np.nan] + list(range(16, 0, -1)) + ["a"]), O([17, np.nan] + list(range(16, 0, -1)) + ["b"])),
         {"sort": True}),
        ("object-argsort-32", (O([32, np.nan] + list(range(31, 0, -1))), O([32, np.nan] + list(range(31, 0, -1)))), {"sort": True})]:
    case("missing-%s" % name, side(*ixs, **kw))
    case("missing-%s-axis0" % name, side(*ixs, axis=0, **kw))
