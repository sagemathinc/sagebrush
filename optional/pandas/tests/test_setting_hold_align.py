# Setting list-likes into Series and frames as pandas 3.1 does: whether the column's dtype can hold the value as a
# whole (an object array, Series or Index, a list with None, or a list of floats into int64 is refused with a
# TypeError, nothing written), a Series value aligned on the labels by .loc and by a mask (never by .iloc), the
# axis an enlargement keeps (a RangeIndex, the columns' name), a 2-D array at one column, a list-like at one label,
# s[mask] = a list of the Series' length, and the messages of .iloc's positions out of bounds.
import numpy as np
import pandas as pd
from _cases import case

S = pd.Series
D = pd.DataFrame


def put(obj, how, key, value):
    if how == "[]":
        obj[key] = value
    else:
        getattr(obj, how)[key] = value
    return obj


def ser(data, how, key, value, **kw):
    return lambda: put(S(data, **kw), how, key, value)


def frm(data, how, key, value, **kw):
    return lambda: put(D(data, **kw), how, key, value)


# --- the dtype holds the value as a whole, or nothing is written
case("hold.float-object-series-missing", ser([1., 2., 3.], "loc", [0, 1], S([8, None], dtype=object)))
case("hold.int-object-array-missing", ser([1, 2, 3], "loc", [0, 1], np.array([8, None], dtype=object)))
case("hold.int-object-array", ser([1, 2, 3], "loc", [0, 1], np.array([8, 9], dtype=object)))
case("hold.int-object-series-iloc", ser([1, 2, 3], "iloc", [0, 1], S([8, 9], dtype=object)))
case("hold.float-object-array-iloc", ser([1., 2., 3.], "iloc", [0, 1], np.array([8, None], dtype=object)))
case("hold.float-object-array-empty", ser([1., 2., 3.], "loc", [], np.array([], dtype=object)))
case("hold.bool-object-array", ser([True, False, True], "loc", [0, 1], np.array([8, None], dtype=object)))
case("hold.bool-object-bools", ser([True, False, True], "loc", [0, 1], np.array([True, False], dtype=object)))
case("hold.int-object-index", ser([1, 2, 3], "loc", [0, 1], pd.Index([8, None], dtype=object)))
case("hold.int-object-index-str", ser([1, 2, 3], "loc", [0, 1], pd.Index([8, "y"], dtype=object)))
case("hold.int-mask-object-array", ser([1, 2, 3], "[]", [True, True, False], np.array([8, 9], dtype=object)))
case("hold.int-slice-object-array", ser([1, 2, 3], "loc", slice(0, 1), np.array([8, 9], dtype=object)))
case("hold.int-list-missing", ser([1, 2, 3], "loc", [0, 1], [8, None]))
case("hold.int-list-nan", ser([1, 2, 3], "loc", [0, 1], [8, np.nan]))
case("hold.int-list-floats", ser([1, 2, 3], "loc", [0, 1], [8.0, 9.0]))
case("hold.int-list-ints", ser([1, 2, 3], "loc", [0, 1], [8, 9]))
case("hold.int-list-int-and-bool", ser([1, 2, 3], "loc", [0, 1], [8, True]))
case("hold.int-list-bools", ser([1, 2, 3], "loc", [0, 1], [True, False]))
case("hold.int-list-str", ser([1, 2, 3], "loc", [0, 1], [8, "a"]))
case("hold.int-tuple-missing", ser([1, 2, 3], "loc", [0, 1], (8, None)))
case("hold.int-float-array", ser([1, 2, 3], "loc", [0, 1], np.array([8., 9.])))
case("hold.int-float-array-fraction", ser([1, 2, 3], "loc", [0, 1], np.array([8., 9.5])))
case("hold.int-float-array-nan", ser([1, 2, 3], "loc", [0, 1], np.array([8., np.nan])))
case("hold.int-float-series-nan", ser([1, 2, 3], "loc", [0, 1], S([8., np.nan])))
case("hold.int-bool-array", ser([1, 2, 3], "loc", [0, 1], np.array([True, False])))
case("hold.float-list-missing", ser([1., 2., 3.], "loc", [0, 1], [8, None]))
case("hold.float-list-nan", ser([1., 2., 3.], "loc", [0, 1], [8, np.nan]))
case("hold.float-list-int-and-bool", ser([1., 2., 3.], "loc", [0, 1], [8, True]))
case("hold.float-object-series", ser([1., 2., 3.], "loc", [0, 1], S([8, 9], dtype=object)))
case("hold.bool-list-ints", ser([True, False, True], "loc", [0, 1], [8, 9]))
case("hold.str-object-array", ser(["a", "b", "c"], "loc", [0, 1], np.array(["p", "q"], dtype=object)))
case("hold.scalar-none-into-int", ser([1, 2, 3], "loc", 0, None))
case("hold.scalar-none-list-key", ser([1, 2, 3], "loc", [0, 1], None))
case("hold.frame-loc-object-index", frm({"x": [1, 2, 3]}, "loc", ([0, 1], "x"), pd.Index([8, None], dtype=object)))
case("hold.frame-iloc-object-index", frm({"x": [1, 2, 3]}, "iloc", ([0, 1], 0), pd.Index([8, None], dtype=object)))
case("hold.frame-loc-list-col-object-index", frm({"x": [1, 2, 3]}, "loc", ([0, 1], ["x"]), pd.Index([8, None], dtype=object)))
case("hold.frame-loc-object-series", frm({"x": [1, 2, 3]}, "loc", ([0, 1], "x"), S([8, None], dtype=object)))
case("hold.frame-loc-object-array", frm({"x": [1, 2, 3]}, "loc", ([0, 1], "x"), np.array([8, 9], dtype=object)))
case("hold.frame-loc-all-object-array", frm({"x": [1, 2, 3]}, "loc", (slice(None), "x"), np.array([8, 9, 7], dtype=object)))
case("hold.frame-loc-list-missing", frm({"x": [1, 2, 3]}, "loc", ([0, 1], "x"), [8, None]))
case("hold.frame-loc-list-floats", frm({"x": [1, 2, 3]}, "loc", ([0, 1], "x"), [8.0, 9.0]))
case("hold.frame-loc-float-array-nan", frm({"x": [1, 2, 3]}, "loc", ([0, 1], "x"), np.array([8.0, np.nan])))
case("hold.frame-loc-rows-of-two", frm({"x": [1, 2, 3], "y": [1., 2., 3.]}, "loc", ([0, 1], ["x", "y"]), [[8, None], [1, 2]]))
case("hold.frame-mask-object-array", frm({"x": [1, 2, 3]}, "[]", [True, True, False], np.array([8, 9], dtype=object)))
case("hold.frame-row-list-missing", frm({"x": [1, 2, 3], "y": [1., 2., 3.]}, "iloc", 0, [8, None]))

# --- a Series value aligned on the labels by .loc and by a mask; never by .iloc, nor by [] with a list or slice
R = S([9, 8], index=[1, 0])
for how in ("loc", "iloc", "[]"):
    case("align.%s-list-reordered" % how, ser([1, 2, 3], how, [0, 1], R))
    case("align.%s-slice-reordered" % how, ser([1, 2, 3], how, slice(0, 2), R))
    case("align.%s-mask-reordered" % how, ser([1, 2, 3], how, [True, True, False], R))
    case("align.%s-extra-label" % how, ser([1, 2, 3], how, [0, 1], S([9, 8, 7], index=[1, 0, 5])))
    case("align.%s-missing-label" % how, ser([1, 2, 3], how, [0, 1], S([9], index=[1])))
case("align.loc-mask-whole-series", ser([1, 2, 3], "loc", [True, False, True], S([7, 8, 9], index=[2, 1, 0])))
case("align.mask-whole-series", ser([1, 2, 3], "[]", [True, False, True], S([7, 8, 9], index=[2, 1, 0])))
case("align.mask-all", ser([1, 2, 3], "[]", [True, True, True], S([7, 8, 9], index=[2, 1, 0])))
case("align.no-overlap", ser([1., 2., 3.], "loc", [0, 1], S([9., 8.], index=[5, 6])))
case("align.repeated-target", ser([1, 2, 3], "loc", ["a"], S([9], index=["a"]), index=["a", "a", "b"]))
case("align.repeated-value-labels", ser([1, 2, 3], "loc", [0, 1], S([9, 8], index=[0, 0])))
case("align.object-missing-label", ser([1, 2, 3], "loc", [0, 1], S([9], index=[1], dtype=object)))
case("align.object-into-object", ser([1, "a", 3], "loc", [0, 1], S(["q", 7], index=[1, 0], dtype=object), dtype=object))
case("align.frame-loc-column", frm({"x": [1, 2, 3]}, "loc", ([0, 1], "x"), R))
case("align.frame-loc-column-two-dtypes", frm({"x": [1, 2, 3], "y": [1., 2., 3.]}, "loc", ([0, 1], "x"), R))
case("align.frame-iloc-column", frm({"x": [1, 2, 3]}, "iloc", ([0, 1], 0), R))
case("align.frame-loc-mask-column", frm({"x": [1, 2, 3]}, "loc", ([True, True, False], "x"), R))
case("align.frame-loc-column-missing-label", frm({"x": [1, 2, 3]}, "loc", ([0, 1], "x"), S([9], index=[1])))
case("align.frame-loc-list-column", frm({"x": [1, 2, 3]}, "loc", ([0, 1], ["x"]), R))
case("align.frame-loc-all-rows", frm({"x": [1, 2, 3]}, "loc", (slice(None), "x"), S([7, 8, 9], index=[2, 1, 0])))
case("align.frame-loc-row-over-columns", frm({"x": [1, 2, 3], "y": [4, 5, 6]}, "loc", (0, ["x", "y"]), S([9, 8], index=["y", "x"])))
case("align.frame-loc-row", frm({"x": [1, 2, 3], "y": [4, 5, 6]}, "loc", 0, S([9, 8], index=["y", "x"])))
case("align.frame-loc-rows-and-columns", frm({"x": [1, 2, 3], "y": [4, 5, 6]}, "loc", ([0, 1], ["x", "y"]), R))

# --- an enlargement keeps the axis: a RangeIndex while the label is its next value, the columns' name
def grow_series(s, label, how="loc"):
    def go():
        put(s, how, label, 5.)
        return s
    return go


case("enlarge.series-float32", grow_series(S([1.], dtype="float32"), 1))
case("enlarge.series-next", grow_series(S([1., 2.]), 2))
case("enlarge.series-next-getitem", grow_series(S([1., 2.]), 2, "[]"))
case("enlarge.series-gap", grow_series(S([1., 2.]), 5))
case("enlarge.series-before", grow_series(S([1., 2.]), -1))
case("enlarge.series-integral-float", grow_series(S([1., 2.]), 2.0))
case("enlarge.series-numpy-int", grow_series(S([1., 2.]), np.int64(2)))
case("enlarge.series-str-label", grow_series(S([1., 2.]), "a"))
case("enlarge.series-empty", grow_series(S([], dtype=float), 1))
case("enlarge.series-start-2", grow_series(S([1., 2.], index=pd.RangeIndex(2, 4)), 4))
case("enlarge.series-step-2", grow_series(S([1., 2.], index=pd.RangeIndex(0, 4, 2)), 4))
case("enlarge.series-named-range", grow_series(S([1., 2.], index=pd.RangeIndex(0, 2, name="r")), 2))
case("enlarge.series-named-index", grow_series(S([1., 2.], index=pd.Index([0, 1], name="n")), 2))


def grow_frame(d, label, row=False):
    def go():
        if row:
            d.loc[label] = 5
        else:
            d[label] = 5
        return d.columns, d.index
    return go


case("enlarge.frame-column-name", grow_frame(D([[1]], columns=pd.Index(["x"], name="cols")), "y"))
case("enlarge.frame-loc-column-name", lambda: (lambda d: (d.loc.__setitem__((slice(None), "y"), 2), d.columns)[1])(D([[1]], columns=pd.Index(["x"], name="cols"))))
case("enlarge.frame-int-columns-name", grow_frame(D([[1]], columns=pd.Index([0], name="c")), 1))
case("enlarge.frame-object-columns", grow_frame(D([[1]], columns=pd.Index(["x"], dtype=object, name="c")), "y"))
case("enlarge.frame-range-columns-next", grow_frame(D([[1]]), 1))
case("enlarge.frame-range-columns-gap", grow_frame(D([[1]]), 3))
case("enlarge.frame-range-columns-str", grow_frame(D([[1]]), "a"))
case("enlarge.frame-empty-column", grow_frame(D(), "a"))
case("enlarge.frame-empty-column-0", grow_frame(D(), 0))
case("enlarge.frame-row-next", grow_frame(D({"x": [1, 2]}), 2, True))
case("enlarge.frame-row-gap", grow_frame(D({"x": [1, 2]}), 3, True))
case("enlarge.frame-row-named-range", grow_frame(D({"x": [1, 2]}, index=pd.RangeIndex(2, name="i")), 2, True))
case("enlarge.frame-row-keeps-columns-name", grow_frame(D([[1]], columns=pd.Index(["x"], name="cols")), 1, True))
case("enlarge.frame-cell-next-row", lambda: (lambda d: (d.loc.__setitem__((2, "x"), 5), d)[1])(D({"x": [1, 2]})))

# --- a 2-D array at one column: (n, 1) one value per row, (1, 1) one for all, (1, n) in a frame of one column
TWO = {"x": [1, 2, 3], "y": [4., 5., 6.]}
case("array2d.one-column-1-by-n", frm({"x": [1, 2, 3]}, "loc", ([0, 1], "x"), np.array([[8, 7]])))
case("array2d.1-by-1", frm(TWO, "loc", ([0, 1], "x"), np.array([[8]])))
case("array2d.n-by-1", frm(TWO, "loc", ([0, 1], "x"), np.array([[8], [7]])))
case("array2d.no-rows", frm(TWO, "loc", ([], "x"), np.array([[8], [7]])))
case("array2d.1-by-n-two-columns", frm(TWO, "loc", ([0, 1], "x"), np.array([[8, 7]])))
case("array2d.iloc-n-by-1", frm(TWO, "iloc", ([0, 1], 0), np.array([[8], [7]])))

# --- .iloc: a one-value Series at the one column of a frame is broadcast
case("iloc.one-value-series", frm({"x": [1, 2, 3]}, "iloc", (slice(None), 0), S([8], index=["a"])))
case("iloc.one-value-series-str", frm({"x": ["a", "b", "c"]}, "iloc", (slice(None), 0), S(["p"], index=["a"])))

# --- a list-like at one label or position
case("one.list-of-two", ser([1, 2, 3], "loc", 0, [8, 7]))
case("one.list-of-one", ser([1., 2., 3.], "loc", 0, [8]))
case("one.array-of-one", ser([1., 2., 3.], "loc", 0, np.array([8])))
case("one.index-of-one", ser([1., 2., 3.], "loc", 0, pd.Index([8])))
case("one.index-of-two", ser([1, 2, 3], "loc", 0, pd.Index([8, 7])))
case("one.iloc-list-of-two", ser([1, 2, 3], "iloc", 0, [8, 7]))
case("one.getitem-list-of-two", ser([1, 2, 3], "[]", 0, [8, 7]))
case("one.str-list-of-two", ser(["a", "b", "c"], "loc", 0, ["p", "q"]))
case("one.object-list", ser([1, "a", 3], "loc", 0, [8, 7], dtype=object))
case("one.object-list-of-one", ser([1, "a", 3], "loc", 0, [8], dtype=object))
case("one.object-tuple", ser([1, "a", 3], "loc", 0, (8, 7), dtype=object))
case("one.object-iloc-list", ser([1, "a", 3], "iloc", 0, [8, 7], dtype=object))
case("one.object-getitem-list", ser([1, "a", 3], "[]", 0, [8, 7], dtype=object))
case("one.empty-list", ser([1, 2, 3], "loc", 0, []))

# --- s[mask] = a list-like of the Series' length: the value at each position set; nested lists as pandas' where takes them
case("mask.whole-list", ser([1, 2, 3], "[]", [True, False, True], [7, 8, 9]))
case("mask.whole-array", ser([1, 2, 3], "[]", np.array([True, False, True]), np.array([7, 8, 9])))
case("mask.series-key-whole-list", ser([1, 2, 3], "[]", S([True, False, True]), [7, 8, 9]))
case("mask.whole-list-float", ser([1., 2., 3.], "[]", [True, False, True], [7., 8., 9.]))
case("mask.whole-list-str", ser(["a", "b", "c"], "[]", [True, False, True], ["x", "y", "z"]))
case("mask.longer-list", ser([1, 2, 3], "[]", [True, False, True], [7, 8, 9, 10]))
case("mask.loc-whole-list", ser([1, 2, 3], "loc", [True, False, True], [7, 8, 9]))
case("mask.iloc-whole-list", ser([1, 2, 3], "iloc", [True, False, True], [7, 8, 9]))
case("mask.object-rows-as-tuples", ser([1, 2, 3], "[]", [True] * 3, [["x"], ["y"], [7]], dtype=object))
case("mask.object-wide-rows-as-tuples", ser([1, 2, 3], "[]", [True] * 3, [["x", 1], ["y", 2], [7, 3]], dtype=object))
case("mask.object-rows-partial", ser([1, 2, 3], "[]", [True, False, True], [["x"], [7]], dtype=object))
case("mask.object-rows-whole-partial", ser([1, 2, 3], "[]", [True, False, True], [["x"], ["y"], [7]], dtype=object))
case("mask.object-ragged-lists", ser([1, 2, 3], "[]", [True] * 3, [[1, 2], [3], [4]], dtype=object))
case("mask.object-nested-one-each", ser([1, 2, 3], "[]", [True] * 3, [[[True]], [["b"]], [[7]]], dtype=object))
case("mask.object-nested-one-each-tuple", ser([1, 2, 3], "[]", [True] * 3, ([[True]], [["b"]], [[7]]), dtype=object))
case("mask.object-nested-whole-partial", ser([1, 2, 3], "[]", [True, False, True], [[["x"]], [["y"]], [[7]]], dtype=object))
case("mask.int-nested-one-each", ser([1, 2, 3], "[]", [True] * 3, [[[1]], [[2]], [[7]]]))
case("mask.int-rows-as-tuples", ser([1, 2, 3], "[]", [True] * 3, [[1], [2], [7]]))
case("mask.loc-nested-kept", ser([1, 2, 3], "loc", [0, 1, 2], [[["x"]], [["y"]], [[7]]], dtype=object))

# --- .iloc setting out of bounds
case("oob.frame-column", frm(TWO, "iloc", (0, 99), 55))
case("oob.frame-column-list-row", frm(TWO, "iloc", ([0], 99), 55))
case("oob.frame-column-all-rows", frm({"x": [1, 2, 3]}, "iloc", (slice(None), 99), 5))
case("oob.frame-column-list", frm({"x": [1, 2, 3]}, "iloc", (0, [99]), 5))
case("oob.frame-column-negative", frm({"x": [1, 2, 3]}, "iloc", (0, -5), 5))
case("oob.frame-row", frm({"x": [1, 2, 3]}, "iloc", (99, 0), 5))
case("oob.frame-row-list", frm({"x": [1, 2, 3]}, "iloc", ([99], 0), 5))
case("oob.series", ser([1, 2, 3], "iloc", 99, 5))
case("oob.series-list", ser([1, 2, 3], "iloc", [99], 5))
case("oob.series-negative", ser([1, 2, 3], "iloc", -5, 5))
