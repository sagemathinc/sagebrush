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

# --- second round. Each case prints the object's values, dtypes and axes after the setting, and after an
# exception the object as it is then (a refused setting writes nothing).
A = np.array
I = pd.Index
M = [True, False, True]


def state(x):
    if isinstance(x, D):
        cols = ", ".join("%r: %r %s" % (c, x[c].tolist(), x[c].dtype) for c in x.columns)
        return "{%s} index=%r columns=%r" % (cols, x.index, x.columns)
    return "%r %s index=%r" % (x.tolist(), x.dtype, x.index)


def after(make, how, key, value):
    def run():
        obj = make()
        try:
            put(obj, how, key, value)
        except Exception as e:
            return "%s: %s | %s" % (type(e).__name__, e, state(obj))
        return state(obj)
    return run


def s3(dtype=None):
    return lambda: S([1, 2, 3], dtype=dtype)


def o3():
    return S([1, 2, 3], dtype=object)


def d1(dtype=None):
    return lambda: D({"x": [1, 2, 3]}, dtype=dtype)


def d2():
    return D({"x": [1, 2, 3], "y": [4, 5, 6]})


def dmix():
    return D({"x": [1, 2, 3], "y": [4., 5., 6.]})


def str4():
    return S(["a", "b", "c", "d"], dtype="str")


# (.iloc's one value for a whole column: broadcast where the frame's block holds it, else pandas' ValueError)
case("r2.iloc-one-none-series", after(d1(), "iloc", (slice(None), 0), S([None])))
case("r2.iloc-one-object-series", after(d1(), "iloc", (slice(None), 0), S([7], dtype=object)))
case("r2.iloc-one-float-series", after(d1(), "iloc", (slice(None), 0), S([8.5])))
case("r2.iloc-one-nan-series", after(d1(), "iloc", (slice(None), 0), S([np.nan])))
case("r2.iloc-one-bool-series", after(d1(), "iloc", (slice(None), 0), S([True])))
case("r2.iloc-one-str-series-int", after(d1(), "iloc", (slice(None), 0), S(["p"])))
case("r2.iloc-one-int-series", after(d1(), "iloc", (slice(None), 0), S([8])))
case("r2.iloc-one-str-series-str", after(lambda: D({"x": ["a", "b", "c"]}), "iloc", (slice(None), 0), S(["p"])))
case("r2.iloc-one-list", after(d1(), "iloc", (slice(None), 0), [8]))
case("r2.iloc-one-tuple", after(d1(), "iloc", (slice(None), 0), (8,)))
case("r2.iloc-one-array", after(d1(), "iloc", (slice(None), 0), A([8])))
case("r2.iloc-one-object-array", after(d1(), "iloc", (slice(None), 0), A([8], dtype=object)))
case("r2.iloc-one-index", after(d1(), "iloc", (slice(None), 0), I([8])))
case("r2.iloc-one-two-columns", after(d2, "iloc", (slice(None), 0), S([8])))
case("r2.iloc-one-list-of-columns", after(d1(), "iloc", (slice(None), [0]), S([8])))
case("r2.iloc-one-rows", after(d1(), "iloc", ([0, 1], 0), S([8])))
case("r2.iloc-one-mixed-frame", after(dmix, "iloc", (slice(None), 0), [8]))
case("r2.iloc-one-mixed-frame-list", after(dmix, "iloc", (slice(None), [0]), [8]))

# (s[mask] = a value of the Series' length: pandas' where, which checks the whole value, then the values set)
case("r2.mask-floats-whole", after(s3(), "[]", [True] * 3, [7., 8., 9.]))
case("r2.mask-floats-nan-whole", after(s3(), "[]", [True] * 3, [7, np.nan, 9]))
case("r2.mask-floats-nan-set", after(s3(), "[]", M, [7., np.nan, 9.]))
case("r2.mask-floats-nan-fraction-set", after(s3(), "[]", M, [7., np.nan, 9.5]))
case("r2.mask-fraction-unset", after(s3(), "[]", M, [7.5, np.nan, 9]))
case("r2.mask-none-unset", after(s3(), "[]", M, [8, None, 7]))
case("r2.mask-object-index", after(s3(), "[]", M, I([8, 9, 7], dtype=object)))
case("r2.mask-object-array", after(s3(), "[]", M, A([7, 8, 9], dtype=object)))
case("r2.mask-str-unset", after(s3(), "[]", M, [7, "a", 9]))
case("r2.mask-bools", after(s3(), "[]", M, [True, False, True]))
case("r2.mask-nones", after(s3(), "[]", M, [None, None, None]))
case("r2.mask-nans", after(s3(), "[]", M, [np.nan] * 3))
case("r2.mask-tuple", after(s3(), "[]", M, (7, 8, 9)))
case("r2.mask-float-series-nan-unset", after(s3(), "[]", M, S([7., np.nan, 9.])))
case("r2.mask-float-series-fraction", after(s3(), "[]", M, S([7., 8., 9.5])))
case("r2.mask-series-aligned", after(s3(), "[]", M, S([7, 8], index=[2, 0])))
case("r2.mask-none-set", after(s3(), "[]", [False] * 3, [7, 8, 9]))
case("r2.mask-2d-column", after(s3(), "[]", M, A([[8], [9], [7]])))
case("r2.mask-object-2d-column", after(o3, "[]", M, A([[8], [9], [7]])))
case("r2.mask-object-series-aligned", after(o3, "[]", M, S([7, 8], index=[2, 0])))
case("r2.mask-object-one", after(o3, "[]", M, [7]))
case("r2.mask-object-as-set", after(o3, "[]", M, [7, 8]))
case("r2.mask-object-longer", after(o3, "[]", M, [7, 8, 9, 10]))
case("r2.mask-object-tuple", after(o3, "[]", M, (7, 8, 9)))

# (.iloc with a mask: a value of the mask's length set at fewer positions is numpy's error, another length pandas')
case("r2.iloc-mask-one", after(s3(), "iloc", M, [7]))
case("r2.iloc-mask-longer", after(s3(), "iloc", M, [7, 8, 9, 10]))
case("r2.iloc-mask-array-one", after(s3(), "iloc", M, A([7])))
case("r2.iloc-mask-object-one", after(o3, "iloc", M, [7]))
case("r2.iloc-mask-all-two", after(s3(), "iloc", [True] * 3, [7, 8]))
case("r2.iloc-mask-empty", after(s3(), "iloc", M, []))

# (a list-like at one label of an object Series: stored as the one object it is)
case("r2.object-label-index", after(o3, "loc", 0, I([8])))
case("r2.object-label-index-two", after(o3, "loc", 0, I([8, 7])))
case("r2.object-label-series", after(o3, "loc", 0, S([8, 7])))
case("r2.object-label-array", after(o3, "loc", 0, A([8, 7])))
case("r2.object-iloc-index", after(o3, "iloc", 0, I([8, 7])))
case("r2.object-str-label-index", after(lambda: S([1, 2, 3], dtype=object, index=["x", "y", "z"]), "loc", "y",
                                        I(["q", "q"])))
case("r2.object-new-label-index", after(lambda: S([1, 2, 3], dtype=object, index=["x", "y", "z"]), "[]", 2,
                                        I(["q", "q"])))
case("r2.int-new-label-list", after(s3(), "loc", "z", [8]))
case("r2.object-new-label-tuple", after(o3, "loc", 5, (1, 2)))
case("r2.int-label-object-index", after(s3(), "loc", 0, I([8], dtype=object)))
case("r2.int-label-none-index", after(s3(), "loc", 0, I([None])))
case("r2.int-label-index", after(s3(), "loc", 0, I([8])))
case("r2.int-label-fraction-array", after(s3(), "loc", 0, A([8.5])))
case("r2.int-label-series-aligned", after(s3(), "loc", 0, S([8], index=["q"])))
case("r2.int-label-series-two", after(s3(), "loc", 0, S([8, 7])))

# (a 2-D object array at frame rows: pandas sets it column by column, each column's values as a list)
case("r2.frame-iloc-2d-object", after(d2, "iloc", (slice(None, 2), slice(None)), A([[8, 9], [7, 6]], dtype=object)))
case("r2.frame-iloc-2d-floats", after(d2, "iloc", (slice(None, 2), slice(None)), A([[8., np.nan], [7., 6.]])))

# (a frame's new row: the index and the label concatenated, a RangeIndex kept where the ints stay evenly spaced;
# a Series' new label and a frame's new column: pandas' Index.insert)
case("r2.frame-row-float-label", after(d1(), "loc", 3.0, 4))
case("r2.frame-row-object-index-int", after(lambda: D({"x": [1, 2]}, index=I([0, 1], dtype=object)), "loc", 2, 3))
case("r2.frame-row-object-index-str", after(lambda: D({"x": [1., 2.]}, index=I(["a", "b"], dtype=object)), "loc", "c",
                                            2.))
case("r2.frame-row-step", after(lambda: D({"x": [1.]}), "loc", 3, 2.))
case("r2.frame-row-gap", after(lambda: D({"x": [1., 2., 3.]}), "loc", 5, 2.))
case("r2.frame-row-range-step", after(lambda: D({"x": [1., 2.]}, index=pd.RangeIndex(0, 3, 2)), "loc", 4, 2.))
case("r2.frame-row-integral-float-next", after(lambda: D({"x": [1.]}), "loc", 1.0, 2.))
case("r2.frame-cell-new-row", after(lambda: D({"x": [1., 2.]}), "loc", (2.0, "x"), 5.))
case("r2.frame-no-rows-new-row", after(lambda: D({"x": []}, dtype=float), "loc", 5, 2.))
case("r2.series-range-step", after(lambda: S([1., 2.], index=pd.RangeIndex(0, 3, 2)), "loc", 4, 5.))
case("r2.series-range-off-step", after(lambda: S([1., 2.], index=pd.RangeIndex(0, 3, 2)), "loc", 3, 5.))
case("r2.series-integral-float-gap", after(lambda: S([1., 2.]), "loc", 4.0, 2.))
case("r2.series-integral-float-next", after(lambda: S([1., 2.]), "loc", 2.0, 2.))
case("r2.series-empty-float-label", after(lambda: S([], dtype=float), "loc", 5.0, 2.))
case("r2.series-empty-int-label", after(lambda: S([], dtype=float), "loc", 5, 2.))
case("r2.series-object-index-int", after(lambda: S([1., 2.], index=I([0, 1], dtype=object)), "loc", 2, 2.))
case("r2.frame-new-column-empty", after(lambda: D(), "[]", 5, [2]))
case("r2.frame-new-column-next", after(lambda: D({0: [1]}), "[]", 1, [2]))

# (a str column refuses a numeric array, a Series' too, and a list of other than strings and missing values)
case("r2.str-loc-unaligned-numbers", after(str4, "loc", [1, 2], S([5, 6], index=["n1", "n2"])))
case("r2.str-frame-loc-unaligned-numbers", after(lambda: D({"a": str4()}), "loc", ([1, 2], "a"),
                                                 S([5, 6], index=["n1", "n2"])))
case("r2.str-mask-unaligned-numbers", after(str4, "[]", [False, True, True, False], S([5, 6], index=["n1", "n2"])))
case("r2.str-nan-array", after(str4, "loc", [1, 2], A([np.nan, np.nan])))
case("r2.str-nan-list", after(str4, "loc", [1, 2], [np.nan, np.nan]))
case("r2.str-int-list", after(str4, "loc", [1, 2], [5, 6]))
case("r2.str-int-series", after(str4, "loc", [1, 2], S([5, 6], index=[1, 2])))
case("r2.str-iloc-int-series", after(str4, "iloc", [1, 2], S([5, 6], index=["n1", "n2"])))
case("r2.str-aligned", after(str4, "loc", [1, 2], S(["x", "y"], index=[2, 5])))
case("r2.str-mask-nan-series", after(str4, "[]", [False, True, True, False], S([np.nan] * 4)))
case("r2.str-object-none", after(str4, "loc", [1, 2], A(["x", None], dtype=object)))

# (.loc aligns a Series: duplicate labels refused, a bool label never an int, a label it lacks missing in the
# Series' own way (bool and str ones are then refused by an int64 Series))
case("r2.align-duplicates", after(s3(), "loc", [2], S([8, 9, 7], index=[0, 0, 2])))
case("r2.align-bool-labels", after(s3(), "loc", [0, 1], S([7, 8], index=[True, False])))
case("r2.align-bools-missing", after(s3(), "loc", [2], S([True, False])))
case("r2.float32-overflow", after(lambda: S([1., 2., 3.], dtype="float32"), "loc", [0, 1], A([8., 1e100])))
case("r2.float32-inexact-int", after(lambda: S([1., 2., 3.], dtype="float32"), "loc", [0, 1], A([8, 16777217])))
case("r2.float32-exact", after(lambda: S([1., 2., 3.], dtype="float32"), "loc", [0, 1], A([8., 0.5])))

# (a frame's .loc with a Series value)
case("r2.frame-cell-series", after(lambda: D({"x": [1, 2], "y": [3, 4]}), "loc", (0, "x"), S([8], index=["x"])))
case("r2.frame-cell-series-object", after(lambda: D({"x": [1, 2], "y": [3, 4]}, dtype=object), "loc", (0, "x"),
                                          S([8], index=["x"])))
case("r2.frame-cell-series-iloc", after(lambda: D({"x": [1, 2], "y": [3, 4]}), "iloc", (0, 0), S([8], index=["x"])))
case("r2.frame-rows-series-one-block", after(d2, "loc", [0, 1], S([8, 9], index=[1, 0])))
case("r2.frame-rows-series-slice", after(d2, "loc", slice(0, 1), S([8, 9], index=[1, 0])))
case("r2.frame-rows-series-three-columns", after(lambda: D({"x": [1, 2, 3], "y": [4, 5, 6], "z": [7, 8, 9]}), "loc",
                                                 [0, 1], S([8, 9], index=[1, 0])))
case("r2.frame-rows-series-mixed", after(dmix, "loc", [0, 1], S([8, 9], index=[1, 0])))
case("r2.frame-rows-series-one-column", after(d1(), "loc", [0, 1], S([8, 9], index=[1, 0])))
case("r2.frame-rows-columns-series", after(d2, "loc", ([0, 1], ["x", "y"]), S([8, 9], index=[1, 0])))
case("r2.frame-rows-all-columns-series", after(d2, "loc", ([0, 1], slice(None)), S([8, 9], index=[0, 1])))
case("r2.frame-rows-columns-series-missing", after(d2, "loc", ([0, 1], slice(None)), S([8], index=[0])))
case("r2.frame-rows-columns-object-series", after(d2, "loc", ([0, 1], ["x", "y"]),
                                                  S([8, 9], index=[1, 0], dtype=object)))
case("r2.frame-row-series-missing", after(d2, "loc", 0, S([8], index=["x"])))
case("r2.frame-row-series-missing-mixed", after(dmix, "loc", 0, S([8], index=["x"])))
case("r2.frame-all-rows-series-missing", after(d1(), "loc", (slice(None), "x"), S([8, 9], index=[1, 0])))
case("r2.frame-all-rows-series-missing-mixed", after(lambda: D({"x": [1, 2, 3], "y": ["a", "b", "c"]}), "loc",
                                                     (slice(None), "x"), S([8, 9], index=[1, 0])))
case("r2.frame-all-rows-nan-array", after(d1(), "loc", (slice(None), "x"), A([7., np.nan, 9.])))
case("r2.frame-all-rows-floats", after(d1(), "loc", (slice(None), "x"), S([7., 8., 9.])))
case("r2.frame-rows-nan-array", after(d1(), "loc", ([0, 1], "x"), A([7., np.nan])))
case("r2.frame-rows-series-missing-one-column", after(d1(), "loc", ([0, 1], "x"), S([7, 8], index=[0, 5])))
case("r2.frame-rows-list-columns-series-missing", after(d1(), "loc", ([0, 1], ["x"]), S([8, 9], index=[1, 5])))

# (one row's list: split over the columns, each value alone, only for a row given as one label)
case("r2.frame-one-row-label-none", after(d1(), "loc", 0, [None]))
case("r2.frame-one-row-label-list-none", after(d1(), "loc", (0, ["x"]), [None]))
case("r2.frame-one-row-list-none", after(d1(), "loc", ([0], "x"), [None]))
case("r2.frame-one-row-list-none-tuple", after(d1(), "loc", ([0], "x"), (None,)))
case("r2.frame-one-row-list-all", after(d1(), "loc", [0], [None]))
case("r2.frame-one-row-iloc-list", after(d1(), "iloc", ([0], 0), [None]))
case("r2.frame-one-row-list-fraction", after(d1(), "loc", ([0], "x"), [8.5]))
case("r2.frame-one-row-mixed-list-none", after(dmix, "loc", ([0], "x"), [None]))

# (.iloc's list of columns out of bounds: numpy's message where the frame is one block, else pandas')
case("r2.oob-column-list-mixed", after(dmix, "iloc", (0, [99]), 1))
case("r2.oob-column-list-one-block", after(d2, "iloc", (0, [99]), 1))
case("r2.oob-column-list-rows-mixed", after(dmix, "iloc", ([0], [99]), 1))

# (a 2-D array at one column: the frame's one block (one int column, two, or one object column) or column by
# column (int and float columns); at a column label or a list of one, by label or by position)
FRAMES = [("int", d1()), ("two", d2), ("mixed", dmix), ("object", d1(object))]
VALUES = [("n1", A([[8], [7]])), ("1n", A([[8, 7]])), ("11", A([[8]])), ("n1-object", A([[8], [7]], dtype=object)),
          ("1n-object", A([[8, 7]], dtype=object)), ("n1-float", A([[8.], [7.]]))]
KEYS = [("loc-label", "loc", ([0, 1], "x")), ("loc-list", "loc", ([0, 1], ["x"])), ("iloc-position", "iloc", ([0, 1], 0)),
        ("iloc-list", "iloc", ([0, 1], [0]))]
for fname, fmake in FRAMES:
    for vname, v in VALUES:
        for kname, how, key in KEYS:
            case("r2.array2d.%s.%s.%s" % (fname, vname, kname), after(fmake, how, key, v))
    for vname, v in [("n1", A([[8], [7], [6]])), ("1n", A([[8, 7, 6]])), ("11", A([[8]])), ("short", A([[8], [7]]))]:
        if fname == "object" and vname == "n1" or vname == "short" and fname in ("mixed", "object"):
            # (pandas' messages for these differ by its block layout: not modelled)
            continue
        case("r2.array2d-all-rows.%s.%s" % (fname, vname), after(fmake, "loc", (slice(None), "x"), v))

# (one value for several rows of a str column in a frame of more columns: column by column, pandas' ValueError at
# a column label, one per row at a list of columns; a frame of one str column broadcasts it for all its rows only)
def dstrmix():
    return D({"a": str4(), "b": range(4)})


MS = lambda: S([False, True, True, False])
case("r3.str-mixed-loc-mask-series", after(dstrmix, "loc", (MS(), "a"), ["q"]))
case("r3.str-mixed-loc-labels", after(dstrmix, "loc", ([1, 2], "a"), ["q"]))
case("r3.str-mixed-loc-all", after(dstrmix, "loc", (slice(None), "a"), ["q"]))
case("r3.str-mixed-iloc-slice", after(dstrmix, "iloc", (slice(1, 3), 0), ["q"]))
case("r3.str-mixed-iloc-mask", after(dstrmix, "iloc", ([True, False, True, False], 0), ["q"]))
case("r3.str-mixed-iloc-positions", after(dstrmix, "iloc", ([0, 3], 0), ["q"]))
case("r3.str-mixed-loc-list-of-columns", after(dstrmix, "loc", ([1, 2], ["a"]), ["q"]))
case("r3.str-mixed-iloc-list-of-columns", after(dstrmix, "iloc", (slice(1, 3), [0]), ["q"]))
case("r3.str-two-loc-all", after(lambda: D({"a": str4(), "b": str4()}), "loc", (slice(None), "a"), ["q"]))
case("r3.str-one-loc-all", after(lambda: D({"a": str4()}), "loc", (slice(None), "a"), ["q"]))

# (a Series at one label: aligned on all the labels and the value there taken, but a Series on exactly the
# Series' own labels is taken whole, numpy's sequence error unless it has one value for a numpy dtype; an object
# Series stores it)
for dt, vals in [("float64", [1.5, 2.5, 3.5, 4.5]), ("bool", [True, False, True, False]), ("str", ["a", "b", "c", "d"]),
                 ("category", ["a", "b", "a", "b"]), ("int64", [1, 2, 3, 4])]:
    for iname, idx in [("labels", ["w", "x", "y", "z"]), ("ints", [10, 20, 30, 40])]:
        case("r3.series-at-label.%s.%s.same" % (dt, iname),
             after(lambda dt=dt, vals=vals, idx=idx: S(vals, index=idx, dtype=dt), "loc", idx[1],
                   S([vals[0]] * 4, index=idx)))
    case("r3.series-at-label.%s.one" % dt,
         after(lambda dt=dt, vals=vals: S(vals[:1], index=["w"], dtype=dt), "loc", "w", S(vals[:1], index=["w"], dtype=dt)))
    if dt == "category":
        # (a category Series as the value: refused, a Sagebrush subset limit)
        continue
    case("r3.series-at-label.%s.reversed" % dt,
         after(lambda dt=dt, vals=vals: S(vals, index=["w", "x", "y", "z"], dtype=dt), "loc", "x",
               S(vals[::-1], index=["z", "y", "x", "w"], dtype=dt)))
case("r3.series-at-label.object.same",
     after(lambda: S([1, "a", 2.5, None], index=["w", "x", "y", "z"], dtype=object), "loc", "x",
           S([7] * 4, index=["w", "x", "y", "z"])))

# (a column added or replaced after the constructor is a block of its own in pandas, so a Series set through .loc or
# a mask is aligned column by column there; the constructor's frame, and a deep copy, are one block, which take the
# Series as one row per position)
def dadded():
    f = D({"x": [1, 2]})
    f["y"] = [3, 4]
    return f


def dreplaced():
    f = D({"x": [1, 2], "y": [3, 4]})
    f["y"] = [5, 6]
    return f


# (the layout Sagebrush can prove: the constructor's frame, then columns set by df[label] = value. A frame derived
# from another whose answer would depend on pandas' block layout (a deep copy, head, a copying or casting
# constructor, an operation, a column selection, ...) refuses instead: test_unsupported's setting.layout-* cases)
BLOCKS = [("ctor", lambda: D({"x": [1, 2], "y": [3, 4]})), ("added", dadded), ("replaced", dreplaced),
          ("assigned", lambda: D({"x": [1, 2]}).assign(y=[3, 4])),
          ("frame-of-added", lambda: D(dadded())),
          ("added-plus-0", lambda: dadded() + 0),
          ("added-astype", lambda: dadded().astype("int64")), ("added-columns", lambda: dadded()[["x", "y"]]),
          ("added-iloc-rows", lambda: dadded().iloc[:2]), ("added-fillna", lambda: dadded().fillna(0)),
          ("added-abs", lambda: dadded().abs()), ("added-rename", lambda: dadded().rename(columns=str.upper)),
          ("added-shallow-copy", lambda: dadded().copy(deep=False)),
          ("concat-columns", lambda: pd.concat([D({"x": [1, 2]}), D({"y": [3, 4]})], axis=1)),
          ("mixed-astype", lambda: D({"x": [1, 2], "y": [3.5, 4.5]}).astype("float64"))]
# (a list, an array or .iloc's Series set along the rows of a square frame: pandas broadcasts it across the columns,
# a Sagebrush refusal on master too, tracked as backlog; these rows pin the .loc Series alignment only)
for bname, bmake in BLOCKS:
    for kname, how, key in [("loc-all", "loc", slice(None)), ("loc-rows", "loc", [0, 1]),
                            ("loc-mask", "loc", [True, True])]:
        case("r4.blocks.%s.%s.series" % (bname, kname), after(bmake, how, key, S([8, 9])))

# (a column selection keeps each selected column's block, so the columns of one block are one again, and a frame of
# one column is always one block, which refuses a Series of two values; a constructor that casts (dtype=) and
# astype of a dict consolidate, or split, as pandas does: Codex round 3's three witnesses and their variants)
def dadded3():
    f = D({"x": [1, 2], "y": [3, 4]})
    f["z"] = [5, 6]
    return f


DERIVED = [("select-xz", lambda: dadded3()[["x", "z"]]),
           ("select-zx", lambda: dadded3()[["z", "x"]]),
           ("drop-y", lambda: dadded3().drop(columns="y")), ("select-x", lambda: dadded3()[["x"]]),
           ("select-x-astype-dict", lambda: dadded3()[["x"]].astype({"x": "int64"})),
           ("select-x-astype", lambda: dadded3()[["x"]].astype("int64")),
           ("ctor-astype-dict", lambda: D({"x": [1, 2], "y": [3, 4]}).astype({"x": "float64", "y": "float64"})),
           ("mixed-plus-half", lambda: D({"x": [1, 2], "y": [3.5, 4.5]}) + 0.5),
           ("concat-series", lambda: pd.concat([S([1, 2], name="x"), S([3, 4], name="y")], axis=1)),
           ("ctor-plus-added", lambda: D({"x": [1, 2], "y": [3, 4]}) + dadded())]
for bname, bmake in DERIVED:
    for kname, key in [("loc-all", slice(None)), ("loc-rows", [0, 1])]:
        case("r5.blocks.%s.%s.series" % (bname, kname), after(bmake, "loc", key, S([8, 9])))

# (a Series set column by column into whole columns (a slice of all the rows): a column that can't hold its aligned
# values, an int64 one with a missing value or a fraction, refuses them with pandas' TypeError, the columns before it
# set; a part of the rows instead upcasts the int64 column)
def dmixadded(order=("a", "b")):
    f = D({c: {"a": [1, 2, 3, 4], "b": [1.5, 2.5, 3.5, 4.5]}[c] for c in order})
    f["f"] = [0.25, 0.5, 0.75, 1.0]
    return f


for name, make, key, value in [
        ("b-a-part", lambda: dmixadded(("b", "a")), (slice(None), ["b", "a"]), S([5., 6.], index=[1, 2])),
        ("a-b-part", dmixadded, (slice(None), ["a", "b"]), S([5., 6.], index=[1, 2])),
        ("a-f-part", dmixadded, (slice(None), ["a", "f"]), S([5., 6.], index=[1, 2])),
        ("a-f-foreign", dmixadded, (slice(None), ["a", "f"]), S([5., 6.], index=["x1", "x2"])),
        ("a-f-whole", dmixadded, (slice(None), ["a", "f"]), S([5., 6., 7., 8.])),
        ("a-f-fraction", dmixadded, (slice(None), ["a", "f"]), S([5.5, 6., 7., 8.])),
        ("a-f-some-rows", dmixadded, ([0, 1], ["a", "f"]), S([5.], index=[1])),
        ("ints-part", lambda: D({"a": [1, 2, 3, 4], "c": [5, 6, 7, 8]}), (slice(None), ["a", "c"]), S([5., 6.], index=[1, 2]))]:
    case("r5.whole-columns.%s" % name, after(make, "loc", key, value))


# (a Series with missing values set into the int64 column of a one-column frame: by a list of columns, pandas' one
# block refuses it with a TypeError; by one column label, a frame as the constructor built it becomes float64;
# all the rows by ":" refuse it. Round 5: the numeric review's row-subset witnesses)
def dsub():
    f = D({"a": [1, 2, 3, 4], "b": [1.5, 2.5, 3.5, 4.5]}, index=list("wxyz"))
    f["e"] = [7, 8, 9, 10]
    return f


for name, make, key in [
        ("sub-list-mask", lambda: dsub()[["a"]], ([True, False, True, True], ["a"])),
        ("sub-list-labels", lambda: dsub()[["a"]], (["w", "y"], ["a"])),
        ("sub-iloc-list-mask", lambda: dsub().iloc[:, [0]], ([True, False, True, True], ["a"])),
        ("ctor-list-mask", lambda: D({"a": [1, 2, 3, 4]}, index=list("wxyz")), ([True, False, True, True], ["a"])),
        ("ctor-label-mask", lambda: D({"a": [1, 2, 3, 4]}, index=list("wxyz")), ([True, False, True, True], "a")),
        ("ctor-label-slice", lambda: D({"a": [1, 2, 3, 4]}, index=list("wxyz")), (slice("w", "y"), "a")),
        ("sub-label-all", lambda: dsub()[["a"]], (slice(None), "a"))]:
    for vname, value in [("part", S([5.0, 6.0], index=["x", "y"])), ("foreign", S([5.0, 6.0], index=["x1", "x2"]))]:
        case("r6.one-column.%s.%s" % (name, vname), after(make, "loc", key, value))
# (by one label, rows that get no missing value: set as int64)
case("r6.one-column.sub-label-no-missing.part", after(lambda: dsub()[["a"]], "loc", (["x", "y"], "a"),
                                                       S([5.0, 6.0], index=["x", "y"])))


# (round 6, Codex's derived-frame search. A Series set by rows alone into a frame of int64 columns pandas holds in one
# block: aligned on the rows, then each row of the block takes those values, one per column; a float Series is held
# where its aligned values are whole numbers, the block becomes float64 for a missing one, and a fraction is refused,
# nothing written. Witness 1's constructor frame; its derived frames refuse: test_unsupported's setting.derived-*)
def dsq():
    return D({"x": [1, 2], "y": [3, 4]})


for vname, value in [("floats", lambda: S([8., 9.])), ("floats-shifted", lambda: S([8., 9.], index=[1, 2])),
                     ("fraction", lambda: S([8.5, 9.])), ("nan-fraction", lambda: S([np.nan, 8.5])),
                     ("one-float", lambda: S([8.])), ("ints-shifted", lambda: S([8, 9], index=[1, 2]))]:
    for kname, key in [("loc-rows", [0, 1]), ("loc-all", slice(None)), ("loc-mask", [True, True])]:
        case("r7.int-block-rows.%s.%s" % (vname, kname), after(dsq, "loc", key, value()))
case("r7.int-block-rows.three-rows.floats", after(lambda: D({"x": [1, 2, 3], "y": [3, 4, 5]}), "loc", [0, 1], S([8., 9.])))
case("r7.int-block-rows.three-rows.floats-shifted",
     after(lambda: D({"x": [1, 2, 3], "y": [3, 4, 5]}), "loc", [0, 1], S([8., 9.], index=[1, 2])))
case("r7.int-block-rows.three-columns.floats",
     after(lambda: D({"x": [1, 2], "y": [3, 4], "z": [5, 6]}), "loc", [0, 1], S([8., 9.])))
case("r7.int-block-rows.three-columns.fraction",
     after(lambda: D({"x": [1, 2], "y": [3, 4], "z": [5, 6]}), "loc", [0, 1], S([8.5, 9.])))
# (the block upcast to float64 stays one block: a second Series is again one row per position)
def dsq_upcast():
    f = dsq()
    f.loc[[0, 1]] = S([8., 9.], index=[1, 2])
    return f


case("r7.int-block-rows.upcast-then-floats", after(dsq_upcast, "loc", [0, 1], S([5., 6.])))
case("r7.int-block-rows.added.floats", after(dadded, "loc", [0, 1], S([8., 9.])))
case("r7.int-block-rows.added.floats-shifted", after(dadded, "loc", [0, 1], S([8., 9.], index=[1, 2])))


# (one value for both rows of one column by .iloc: broadcast where pandas holds the frame in one block, its ValueError
# where it holds the columns in blocks of their own (a horizontal concat and what keeps its blocks: assign, an
# operation, astype of a dict, a shallow copy, rename), nothing written. Witness 2; a frame whose layout Sagebrush
# can't tell refuses: test_unsupported's setting.derived-*)
def dconcat():
    return pd.concat([D({"x": [1, 2]}), D({"y": [3, 4]})], axis=1)


for name, make in [("ctor", dsq), ("added", dadded), ("concat", dconcat), ("concat-assign", lambda: dconcat().assign(y=[3, 4])),
                   ("concat-plus-0", lambda: dconcat() + 0), ("concat-astype-dict", lambda: dconcat().astype({"x": "int64"})),
                   ("concat-shallow-copy", lambda: dconcat().copy(deep=False)),
                   ("concat-rename", lambda: dconcat().rename(columns={"x": "x"}))]:
    case("r7.iloc-one-value.%s" % name, after(make, "iloc", (slice(None), 0), S([8])))


# (a Series with a missing value set by one column label into some rows of a one-column int64 frame whose data no
# other object holds: upcast to float64. Witness 3's frames built from fresh data; those holding another frame's
# data refuse: test_unsupported's setting.derived-*)
def fresh_one(make):
    def run():
        f = D({"x": [1, 2, 3], "y": [4, 5, 6]})
        g = make(f)
        try:
            g.loc[[0, 1], "x"] = S([8., 9.], index=[1, 2])
        except Exception as e:
            return "%s: %s | %s | source %s" % (type(e).__name__, e, state(g), state(f))
        return "%s | source %s" % (state(g), state(f))
    return run


case("r7.one-column-missing.ctor", fresh_one(lambda f: D({"x": [1, 2, 3]})))
case("r7.one-column-missing.dict-of-series", fresh_one(lambda f: D({"x": f["x"]})))
case("r7.one-column-missing.series-copied", fresh_one(lambda f: D(f["x"], copy=True)))


# (round 7, Codex's second derived-frame search. pandas checks the float Series' own values, all of them, before
# aligning: a missing value, a fraction or an infinity anywhere in it (even at a label the alignment drops) sets it
# column by column (each column aligning it, upcast for a missing value in some rows, pandas' TypeError for all of
# them by ":" or for a value no column holds), all whole numbers in one go, one row per position)
for vname, value in [("nan", lambda: S([8., np.nan])), ("nan-first", lambda: S([np.nan, 8.])),
                     ("fraction-dropped", lambda: S([8., 9.5], index=[0, 2])), ("fraction-beyond", lambda: S([8., 9., 10.5])),
                     ("inf", lambda: S([8., np.inf])), ("whole-dropped", lambda: S([8., 9.], index=[0, 2]))]:
    for kname, key in [("loc-rows", [0, 1]), ("loc-all", slice(None)), ("loc-mask", [True, True])]:
        case("r8.int-block-series-values.%s.%s" % (vname, kname), after(dsq, "loc", key, value()))
    case("r8.int-block-series-values.%s.three-rows" % vname,
         after(lambda: D({"x": [1, 2, 3], "y": [3, 4, 5]}), "loc", [0, 1], value()))
case("r8.int-block-series-values.nan.list-ctor",
     after(lambda: D([[1, 3], [2, 4]], columns=["x", "y"]), "loc", [0, 1], S([8., np.nan])))


# (cells written into all the columns of the block keep it one block, a Series then one row per position)
def dsq_row_written():
    f = dsq()
    f.loc[0] = 7
    return f


case("r8.int-block-row-written.floats", after(dsq_row_written, "loc", [0, 1], S([8., 9.])))


# (round 8: a write, then one or two more, the state after each. A float Series written into an int64 block in one go
# (whole numbers, a value missing only by alignment) keeps one block, upcast as a whole; one refused (pandas'
# TypeError for all the rows by ":") leaves it as it was: later Series are again one row per position, one value for
# a column broadcast. A write column by column that upcasts splits the block: test_unsupported's setting.upcast-*)
def steps(*writes):
    def run():
        g = D({"x": [1, 2, 3], "y": [4, 5, 6]})
        out = []
        for how, key, value in writes:
            try:
                put(g, how, key, value())
                out.append(state(g))
            except Exception as e:
                out.append("%s: %s | %s" % (type(e).__name__, e, state(g)))
        return " ;; ".join(out)
    return run


FIRSTS = [("one-go-aligned-nan", ("loc", [0, 1], lambda: S([8., 9.], index=[1, 2]))),
          ("one-go-whole", ("loc", [0, 1], lambda: S([8., 9.]))),
          ("refused-all-rows", ("loc", slice(None), lambda: S([8., np.nan, 9.])))]
NEXTS = [("loc-rows", [("loc", [0, 1], lambda: S([5., 6.]))]),
         ("iloc-one-value", [("iloc", (slice(None), 0), lambda: S([5]))]),
         ("loc-rows-then-iloc-one-value", [("loc", [0, 1], lambda: S([5., 6.])), ("iloc", (slice(None), 0), lambda: S([5]))])]
for fname, first in FIRSTS:
    for nname, nexts in NEXTS:
        case("r9.after.%s.%s" % (fname, nname), steps(first, *nexts))
