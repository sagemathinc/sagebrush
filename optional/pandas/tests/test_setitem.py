# Setting through [], .loc and .iloc, adding a column or a row, and pandas
# 3's refusal to upcast (plan-pandas-m1-r1 §0).
import numpy as np
import pandas as pd
from _cases import case, assign, dtypes


def df():
    return pd.DataFrame({"x": [1, 2, 3], "y": [1.5, 2.5, 3.5], "z": ["p", "q", "r"]})


def s():
    return pd.Series([10, 20, 30], index=["a", "b", "c"])


case("df.add-column", lambda: assign(df(), "w", [7, 8, 9]))
case("df.add-scalar", lambda: assign(df(), "w", 5))
case("df.add-series", lambda: assign(df(), "w", pd.Series([1, 2], index=[2, 0])))
case("df.add-ndarray", lambda: assign(df(), "w", np.array([0.5, 1.5, 2.5])))
case("df.replace-column", lambda: dtypes(assign(df(), "x", ["a", "b", "c"])))
case("df.bad-length", lambda: assign(df(), "x", [1, 2]))
case("df.loc-cell", lambda: assign(df(), (1, "x"), 100, "loc"))
case("df.loc-float-into-int", lambda: assign(df(), (1, "x"), 1.5, "loc"))
case("df.iloc-cell", lambda: assign(df(), (0, 0), 9, "iloc"))
case("df.loc-new-row", lambda: assign(df(), 5, [0, 0.0, "n"], "loc"))
case("df.loc-new-row-dtypes", lambda: dtypes(assign(df(), 5, [0, 0.0, "n"], "loc")))
case("df.loc-mask", lambda: assign(df(), (df().x > 1, "y"), 0, "loc"))
case("df.loc-new-column", lambda: assign(df(), (slice(None), "q"), 1, "loc"))
case("df.str-set-int", lambda: assign(df(), (1, "z"), 5, "loc"))
case("df.float-set-int", lambda: assign(df(), (1, "y"), 7, "loc"))
case("df.iloc-row", lambda: assign(df(), 1, [0, 0.5, "w"], "iloc"))
case("df.int-set-nan", lambda: assign(df(), (1, "x"), np.nan, "loc"))
case("df.mask-all-columns", lambda: assign(df(), df().x > 1, 0))
case("df.mask-numeric", lambda: assign(df()[["x", "y"]], df().x > 1, 0))
case("df.slice-rows", lambda: assign(df()[["x"]], slice(0, 2), 0))
case("df.loc-list-values", lambda: assign(df(), ([0, 2], "x"), [7, 9], "loc"))
case("df.loc-list-wrong", lambda: assign(df(), ([0, 2], "x"), [7, 8, 9], "loc"))
case("df.iloc-block", lambda: assign(df()[["x", "y"]], (slice(0, 2), slice(0, 2)), [[0, 0.0], [1, 1.0]], "iloc"))
case("df.loc-row-scalar", lambda: assign(df()[["x", "y"]], 0, 0, "loc"))
case("df.empty-add", lambda: assign(pd.DataFrame(), "a", [1, 2]))
case("s.enlarge", lambda: assign(s(), "d", 40))
case("s.upcast", lambda: assign(s(), "a", 1.5))
case("s.upcast-str", lambda: assign(s(), 0, "x", "iloc"))
case("s.label", lambda: assign(s(), "b", 0))
case("s.mask", lambda: assign(s(), s() > 15, 0))
case("s.slice", lambda: assign(s(), slice(0, 2), 1))
case("s.list", lambda: assign(s(), ["a", "c"], [1, 3]))
case("s.loc-enlarge-float", lambda: assign(pd.Series([1.5]), 1, 2, "loc"))
case("s.loc-enlarge-str", lambda: assign(pd.Series([1, 2]), 2, "x", "loc"))

for d, vals in [("int64", [1, 2]), ("float64", [1.0, 2.0]), ("bool", [True, False]), ("str", ["a", "b"]), ("object", ["a", 1])]:
    for i, v in enumerate([5, 2.0, 2.5, True, np.nan, None, "x", np.int64(3), np.float64(4.0), np.bool_(False), 2 ** 70]):
        case("hold.%s-%d" % (d, i), lambda d=d, vals=vals, v=v: assign(pd.Series(vals, dtype=d), 0, v, "iloc"))

# A refused list leaves the column as it was (every value checked before any is written), and pandas' TypeError
# names the whole value; a float past int64 is refused as an int past it is (#3929)
def frame_after(key, value):
    d = pd.DataFrame([[1, 2], [3, 4]])
    try:
        d.iloc[key] = value
    except Exception as e:
        print("!! %s: %s" % (type(e).__name__, e))
    return d


def series_after(key, value, base=(1, 2, 3), dtype=None):
    t = pd.Series(list(base), dtype=dtype)
    try:
        t[key] = value
    except Exception as e:
        print("!! %s: %s" % (type(e).__name__, e))
    return t


for i, v in enumerate([float(2 ** 63), 2 ** 63, -(2 ** 63) - 1, 2 ** 70, float(-(2 ** 64)), np.float64(2 ** 63), float("inf"), 1.5, "a"]):
    case("partial.frame-col-%d" % i, lambda v=v: frame_after((slice(None), 0), [99, v]))
    case("partial.series-%d" % i, lambda v=v: series_after(slice(None), [99, 98, v]))
case("partial.frame-tuple", lambda: frame_after((slice(None), 0), (99, float(2 ** 63))))
case("partial.frame-ndarray", lambda: frame_after((slice(None), 0), np.array([99.0, 2.0 ** 63])))
case("partial.frame-series", lambda: frame_after((slice(None), 0), pd.Series([99.0, 2.0 ** 63])))
case("partial.frame-block", lambda: frame_after((slice(None), slice(None)), [[99, 98], [97, float(2 ** 63)]]))
case("partial.frame-scalar-float", lambda: frame_after((slice(None), 0), float(2 ** 63)))
case("partial.series-positions", lambda: series_after([0, 2], [99, 2 ** 63]))
case("partial.series-mask", lambda: series_after(np.array([True, False, True]), [99, float(2 ** 63)]))
case("partial.series-ndarray", lambda: series_after(slice(None), np.array([99.0, 98.0, 2.0 ** 63])))
case("partial.series-ndarray-fits", lambda: series_after(slice(None), np.array([99.0, 98.0, 2.0 ** 62])))
case("partial.float32-list", lambda: series_after(slice(None), [9.0, "x", 7.0], dtype="float32"))
case("partial.bool-list", lambda: series_after(slice(None), [False, "x", True], (True, False, True)))
case("partial.str-list", lambda: series_after(slice(None), ["c", 5, "d"], ("a", "b", "e")))
case("partial.datetime-list", lambda: series_after(slice(None), [pd.Timestamp("2021-01-01"), 5], pd.to_datetime(["2020-01-01", "2020-01-02"])))
for v in [float(-(2 ** 63)), float(2 ** 62), float(2 ** 53 + 2)]:
    case("partial.scalar-fits-%r" % v, lambda v=v: assign(pd.Series([1, 2, 3]), 0, v, "iloc"))


def _apply_after_refused_write():
    # (the refused write changes nothing, so DataFrame.apply's check that its func left the frame alone passes)
    d = pd.DataFrame([[1, 2], [3, 4]])

    def f(row):
        try:
            d.iloc[:, 0] = [99, float(2 ** 63)]
        except TypeError:
            pass
        return d.iloc[0, 0]
    return d.apply(f, axis=1)


case("partial.apply-refused-write-axis1", _apply_after_refused_write)

# Review follow-ups (#8518): a Series value of any dtype sets as before; a scalar key keeps its own error; a 2-D array
# names its column as numpy prints it; .loc aligns a Series value; a refused list names the column's own dtype; an
# Index or a non-numpy Series is named as pandas names it
def after(obj, setter):
    try:
        setter(obj)
    except Exception as e:
        print("!! %s: %s" % (type(e).__name__, e))
    return obj


def iloc_set(key, value):
    def f(o):
        o.iloc[key] = value
    return f


def loc_set(key, value):
    def f(o):
        o.loc[key] = value
    return f


case("review.series-object", lambda: after(pd.Series(["old", 2], dtype=object), iloc_set(slice(None), pd.Series(["new", 3], dtype=object))))
case("review.series-datetime", lambda: after(pd.Series(pd.to_datetime(["2020-01-01"])), iloc_set(slice(None), pd.Series(pd.to_datetime(["2021-01-01"])))))
case("review.series-str-missing", lambda: after(pd.Series(["a", "b"]), iloc_set(slice(None), pd.Series(["x", None]))))
case("review.series-category", lambda: after(pd.Series(["a", "b"]), iloc_set(slice(None), pd.Series(["a", "b"], dtype="category"))))
case("review.frame-cell-list", lambda: after(pd.DataFrame([[1, 2], [3, 4]]), iloc_set((0, 0), [1.5])))
case("review.series-cell-list", lambda: after(pd.Series([1, 2]), iloc_set(0, [1.5])))
case("review.block-ndarray", lambda: after(pd.DataFrame([[1, 2], [3, 4]]), iloc_set((slice(None), slice(None)), np.array([[99, 98], [97, 1.5]]))))
case("review.block-tuple", lambda: after(pd.DataFrame([[1, 2], [3, 4]]), iloc_set((slice(None), slice(None)), ((99, 98), (97, 1.5)))))
case("review.series-loc-refused", lambda: after(pd.Series([1, 2]), loc_set(slice(None), pd.Series([99.0, 1.5], index=[1, 0]))))
case("review.series-loc-aligned", lambda: after(pd.Series([1, 2]), loc_set(slice(None), pd.Series([99, 98], index=[1, 0]))))
case("review.series-loc-aligned-longer", lambda: after(pd.Series([1, 2], index=["a", "b"]), loc_set(["b"], pd.Series([7, 8], index=["b", "a"]))))
case("review.series-iloc-positional", lambda: after(pd.Series([1, 2]), iloc_set(slice(None), pd.Series([99, 98], index=[1, 0]))))
case("review.frame-loc-refused", lambda: after(pd.DataFrame([[1, 2], [3, 4]]), loc_set((slice(None), 0), pd.Series([1.5, 2.0]))))
case("review.frame-loc-aligned", lambda: after(pd.DataFrame([[1, 2], [3, 4]]), loc_set((slice(None), 0), pd.Series([99, 98], index=[1, 0]))))
case("review.missing-and-str", lambda: series_after(slice(None), [np.nan, "x"], (1, 2)))
case("review.frame-index", lambda: after(pd.DataFrame({"a": [1, 2]}), iloc_set((slice(None), 0), pd.Index([99, "x"]))))
case("review.series-str-values", lambda: after(pd.Series([1, 2]), iloc_set(slice(None), pd.Series(["x", "y"]))))
case("review.series-str-missing-values", lambda: after(pd.Series([1, 2]), iloc_set(slice(None), pd.Series(["x", None]))))
case("review.series-object-values", lambda: after(pd.Series([1, 2]), iloc_set(slice(None), pd.Series(["x", 1], dtype=object))))
case("review.series-datetime-values", lambda: after(pd.Series([1, 2]), iloc_set(slice(None), pd.Series(pd.to_datetime(["2021-01-01", None])))))
case("review.series-category-values", lambda: after(pd.Series([1, 2]), iloc_set(slice(None), pd.Series(["a", "b"], dtype="category"))))
case("review.frame-str-series", lambda: after(pd.DataFrame([[1, 2], [3, 4]]), iloc_set((slice(None), 0), pd.Series(["x", "y"]))))
