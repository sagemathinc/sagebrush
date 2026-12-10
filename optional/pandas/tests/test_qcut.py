# pd.qcut: quantile bins (int q and lists of quantiles), the Interval categories and their printing, labels (None,
# a list, False), retbins, precision, duplicates, missing values, the input containers (list, tuple, range, array,
# Series, Index) and pandas' errors; Interval, IntervalIndex and IntervalDtype as qcut makes them.
import numpy as np
import pandas as pd
from _cases import case


def parts(r):
    """A Categorical's codes, categories and ordered, as plain values."""
    return (r.codes.tolist(), [str(v) for v in r.categories], r.ordered, str(r.codes.dtype))


def edges(r):
    """The bins' float64 edges, exactly."""
    return [float(v).hex() for v in r[1].tolist()], str(r[1].dtype)


def ends(r):
    """The Interval categories' float64 ends, exactly."""
    return [(type(v.left).__name__, float(v.left).hex(), float(v.right).hex(), v.closed) for v in r.categories]


data = [0, 4, 8, 12, 16, 20, 24, 28, 32]
case("int-q", lambda: pd.qcut(data, 4))
case("int-q-repr-str", lambda: str(pd.qcut(data, 4)))
case("int-q-parts", lambda: parts(pd.qcut(data, 4)))
case("int-q-ends", lambda: ends(pd.qcut(data, 4)))
case("quantile-list", lambda: parts(pd.qcut(data, [0, 0.1, 0.5, 0.9, 1])))
case("quantile-array", lambda: parts(pd.qcut(data, np.array([0, 0.5, 1]))))
case("quantile-tuple", lambda: parts(pd.qcut(data, (0, 1))))
case("many-q", lambda: ends(pd.qcut(list(range(100)), 10)))
case("q-7", lambda: edges(pd.qcut(np.arange(50) * 1.1, 7, retbins=True)))
case("q-100", lambda: edges(pd.qcut(np.arange(1000) * 0.37, 100, retbins=True))[0][:12])
case("thirds-edges", lambda: edges(pd.qcut([0., 2., 5., 11., 16., 23.], 3, retbins=True)))
case("negative-floats", lambda: ends(pd.qcut([-3.5, -1.25, 0., 0.5, 4.75, 9.], 3)))
case("small-floats", lambda: ends(pd.qcut([0.001, 0.0012, 0.0013, 0.0031, 0.004], 2)))
case("tiny-spread", lambda: ends(pd.qcut([1.0, 1.0001, 1.0002, 1.0003], 3)))
case("large", lambda: ends(pd.qcut([1e6, 2.5e6, 3e6, 7.25e6], 2)))
case("precision-1", lambda: pd.qcut([0., 0.12, 0.37, 0.58, 0.83, 1.], 3, precision=1))
case("precision-0", lambda: ends(pd.qcut([0, 10, 20, 30], 2, precision=0)))
case("zero-edge", lambda: ends(pd.qcut([-2, -1, 0, 0, 1, 2], 2)))
case("tuple-input", lambda: parts(pd.qcut((1, 2, 3, 4), 2)))
case("range-input", lambda: parts(pd.qcut(range(5), 4)))
case("bool-input", lambda: pd.qcut([True, False, True, True], 2, duplicates="drop"))
case("float-nan-list", lambda: pd.qcut([1.0, np.nan, 3.0, np.nan, 5.0], 2))
case("float-nan-codes", lambda: parts(pd.qcut([1.0, np.nan, 3.0, np.nan, 5.0], 2)))
case("unsorted", lambda: parts(pd.qcut([5, 1, 4, 2, 3], 5)))
case("outside-partial", lambda: parts(pd.qcut(np.arange(10.), [0.2, 0.8])))
case("index-input", lambda: pd.qcut(pd.Index([2, 4, 6, 8, 10], name="m"), 2))

s = pd.Series([1, 3, 5, 7, 9, 11], index=list("abcdef"), name="x")
case("series", lambda: pd.qcut(s, 3))
case("series-dtype", lambda: pd.qcut(s, 3).dtype)
case("series-categories", lambda: pd.qcut(s, 3).cat.categories)
case("series-codes", lambda: pd.qcut(s, 3).cat.codes)
case("series-labels", lambda: pd.qcut(s, 2, labels=["lo", "hi"]))
case("series-labels-false", lambda: pd.qcut(s, 2, labels=False))
case("series-missing", lambda: pd.qcut(pd.Series([np.nan, 1., 2., 3., np.nan]), 2))
case("series-missing-false", lambda: pd.qcut(pd.Series([np.nan, 1., 2., 3., np.nan]), 2, labels=False))
case("series-unchanged", lambda: (pd.qcut(s, 2), s)[1])
case("series-retbins", lambda: pd.qcut(s, 2, retbins=True))
frame = pd.DataFrame({"v": [3, 1, 2, 5]})
frame["b"] = pd.qcut(frame["v"], 2)
case("frame-column", lambda: frame)
case("frame-column-dtypes", lambda: frame.dtypes)

case("labels-false", lambda: pd.qcut(data, 4, labels=False))
case("labels-false-dtype", lambda: str(pd.qcut(data, 4, labels=False).dtype))
case("labels-false-nan", lambda: pd.qcut([1., np.nan, 3.], 2, labels=False))
case("labels-strings", lambda: pd.qcut(data, 3, labels=["a", "b", "c"]))
case("labels-ints", lambda: pd.qcut(data, 2, labels=[20, 10]))
case("labels-floats", lambda: pd.qcut(data, 2, labels=[0.5, 1.5]).categories)
case("labels-array", lambda: parts(pd.qcut(data, 2, labels=np.array([7, 8]))))
case("labels-index", lambda: parts(pd.qcut(data, 2, labels=pd.Index(["x", "y"]))))
case("labels-tuple", lambda: parts(pd.qcut(data, 2, labels=("x", "y"))))
case("labels-retbins", lambda: pd.qcut(data, 2, labels=["x", "y"], retbins=True))

case("interval", lambda: pd.qcut(data, 4)[0])
case("interval-str", lambda: str(pd.qcut(data, 4)[0]))
case("interval-fields", lambda: (lambda i: (i.left, i.right, i.closed, i.mid, i.length, i.closed_left, i.closed_right, i.open_left, i.open_right))(pd.qcut(data, 4)[1]))
case("interval-contains", lambda: (lambda i: (8.0 in i, 16 in i, 12 in i, 17 in i))(pd.qcut(data, 4)[3]))
case("interval-eq", lambda: pd.qcut(data, 4)[3] == pd.Interval(8.0, 16.0))
case("interval-hash", lambda: hash(pd.qcut(data, 4)[3]) == hash(pd.Interval(8.0, 16.0, closed="right")))
case("interval-new", lambda: pd.Interval(0, 5, closed="both"))
case("interval-new-str", lambda: str(pd.Interval(0, 5, closed="left")))
case("interval-new-bad", lambda: pd.Interval(5, 0))
case("interval-new-closed", lambda: pd.Interval(0, 5, closed="up"))
case("interval-isinstance", lambda: isinstance(pd.qcut(data, 4)[0], pd.Interval))
case("intervalindex", lambda: pd.qcut(data, 4).categories)
case("intervalindex-type", lambda: type(pd.qcut(data, 4).categories))
case("intervalindex-closed", lambda: pd.qcut(data, 4).categories.closed)
case("intervalindex-left", lambda: pd.qcut(data, 4).categories.left)
case("intervalindex-right", lambda: pd.qcut(data, 4).categories.right)
case("intervalindex-slice", lambda: pd.qcut(data, 4).categories[1:3])
case("intervalindex-len", lambda: len(pd.qcut(data, 4).categories))
# (the predicates: is_monotonic_*, is_overlapping and is_non_overlapping_monotonic, on qcut's categories, reversed,
# a stepped slice, one interval and none)
preds = lambda ix: (ix.is_overlapping, ix.is_monotonic_increasing, ix.is_monotonic_decreasing, ix.is_non_overlapping_monotonic)
case("intervalindex-predicates", lambda: preds(pd.qcut([0, 1, 2], 2).categories))
case("intervalindex-predicates-reversed", lambda: preds(pd.qcut(data, 4).categories[::-1]))
case("intervalindex-predicates-step", lambda: preds(pd.qcut(data, 4).categories[3::-2]))
case("intervalindex-predicates-one", lambda: preds(pd.qcut(data, 4).categories[:1]))
case("intervalindex-predicates-empty", lambda: preds(pd.qcut(data, 4).categories[:0]))
# (repeated intervals, by Series.take: overlapping, and neither non-overlapping nor monotonic once out of order)
taken = lambda pos: pd.Series(range(4), index=pd.qcut(data, 4).categories).take(pos).index
case("intervalindex-predicates-take-dup", lambda: (type(taken([0, 0])).__name__,) + preds(taken([0, 0])))
case("intervalindex-predicates-take-mixed", lambda: preds(taken([1, 0, 1])))
case("intervalindex-predicates-types", lambda: [type(v).__name__ for v in preds(pd.qcut(data, 4).categories)])
case("intervaldtype", lambda: pd.qcut(data, 4).categories.dtype)
case("intervaldtype-str", lambda: str(pd.qcut(data, 4).categories.dtype))
case("intervaldtype-subtype", lambda: pd.qcut(data, 4).categories.dtype.subtype)
case("intervaldtype-eq", lambda: pd.qcut(data, 4).categories.dtype == "interval")
case("categorical-getitem", lambda: (pd.qcut([1., np.nan, 3.], 2)[1], pd.qcut(data, 4)[-1]))
case("categorical-slice", lambda: pd.qcut(data, 4)[2:5])
case("categorical-shape", lambda: pd.qcut(data, 4).shape)
case("categorical-dtype", lambda: pd.qcut(data, 4).dtype)

case("dup-raise", lambda: pd.qcut([1, 1, 1, 1, 2, 3], 4))
case("dup-drop", lambda: pd.qcut([1, 1, 1, 1, 2, 3], 4, duplicates="drop", retbins=True))
case("dup-two-edges", lambda: pd.qcut([5, 5, 5], 1, retbins=True))
case("dup-constant-drop", lambda: pd.qcut([5, 5, 5], 3, duplicates="drop", retbins=True))
case("empty-raise", lambda: pd.qcut(np.array([], dtype="float64"), 2))
case("empty-drop", lambda: pd.qcut([], 2, duplicates="drop", retbins=True))
case("all-nan-drop", lambda: pd.qcut(pd.Series([np.nan, np.nan]), 2, duplicates="drop"))
case("one-value", lambda: pd.qcut([1.5], 2))
case("bad-duplicates", lambda: pd.qcut(data, 2, duplicates="keep"))
case("bad-labels-true", lambda: pd.qcut(data, 2, labels=True))
case("bad-labels-str", lambda: pd.qcut(data, 2, labels="ab"))
case("bad-labels-count", lambda: pd.qcut(data, 3, labels=["a", "b"]))
case("bad-labels-dup", lambda: pd.qcut(data, 2, labels=["a", "a"]))
case("bad-q-zero", lambda: pd.qcut(data, 0))
case("bad-q-float", lambda: pd.qcut(data, 2.0))
case("bad-q-str", lambda: pd.qcut(data, "4"))
case("bad-q-bool", lambda: pd.qcut(data, True))
case("bad-quantile-range", lambda: pd.qcut(data, [-0.1, 0.5, 1]))
case("bad-quantile-nan", lambda: pd.qcut(data, [0, np.nan, 1]))
case("bad-quantile-order", lambda: pd.qcut(data, [0, 0.75, 0.25, 1]))
case("bad-quantile-orders", lambda: pd.qcut([1, 2, 3, 4, 5, 6], [0, 0.6, 0.2, 0.9, 0.1]))
case("bad-quantile-order-false", lambda: pd.qcut(data, [0, 0.75, 0.25, 1], labels=False))
case("bad-2d", lambda: pd.qcut(np.array([[1, 2], [3, 4]]), 2))
case("bad-nested", lambda: pd.qcut([[1, 2], [3, 4]], 2))
case("bad-strings", lambda: pd.qcut(["a", "b", "c"], 2))
case("bad-strings-series", lambda: pd.qcut(pd.Series(["a", None, "c"]), 2))
case("bad-strings-q", lambda: pd.qcut(["a", "b"], 0))
case("bad-scalar", lambda: pd.qcut(5, 2))
case("bad-str-x", lambda: pd.qcut("abc", 2))
case("bad-set", lambda: pd.qcut({1, 2, 3}, 2))

# (#4529: a list of bools and numbers is numpy's numeric array; an object Series, array or Index of them is binned
# as float64, its edges an object Index)
case("mixed-bool-list", lambda: parts(pd.qcut([False, 1, 2, 3], 2)))
case("mixed-bool-float-list", lambda: ends(pd.qcut([True, 1.5, 2, 3], 2)))
case("mixed-list-nan-false", lambda: pd.qcut([False, 1, 2, 3.5, np.nan], 2, labels=False))
case("mixed-list-retbins", lambda: edges(pd.qcut([True, False, 2, 3], 2, retbins=True)))
case("mixed-np-scalars", lambda: parts(pd.qcut([np.bool_(False), np.int64(1), np.float32(2), 3], 2)))
case("object-series", lambda: pd.qcut(pd.Series([False, 1, 2, 3], name="s"), 2))
case("object-series-retbins", lambda: pd.qcut(pd.Series([False, 1, 2, 3]), 2, retbins=True)[1])
case("object-ints-retbins", lambda: pd.qcut(pd.Series([1, 2, 3], dtype=object), 2, retbins=True)[1])
case("object-bools", lambda: pd.qcut(pd.Series([True, False, True, False], dtype=object), 2, retbins=True))
case("object-array", lambda: pd.qcut(np.array([False, 1, 2.5, 3], dtype=object), 2, retbins=True))
case("object-index", lambda: pd.qcut(pd.Index([False, 1, 2, 3], dtype=object), 2, retbins=True))
case("object-dup-drop", lambda: pd.qcut(pd.Series([False, 0, 0, 3]), 4, duplicates="drop", retbins=True))
case("object-dup-raise", lambda: pd.qcut([False, 0, 0, 3], 4))
# (#4529: no labels left after the edges collapse, from a Categorical with no values)
case("labels-empty-categorical", lambda: pd.qcut([3, 3, 3], 2, duplicates="drop",
                                                 labels=pd.Categorical([], categories=["a", "b"])))
case("labels-empty-categorical-nan", lambda: parts(pd.qcut([np.nan, np.nan], 2, duplicates="drop",
                                                           labels=pd.Categorical([], categories=["a", "b"]))))
case("labels-categorical-nan", lambda: parts(pd.qcut([1, np.nan, 3], 2, labels=pd.Categorical(["b", "a"], categories=["a", "b"]))))
# (#4529: edges whose rounded labels overflow to inf or underflow to NaN: the distinct labels left are the categories)
case("huge-floats", lambda: parts(pd.qcut([1e306, 2e306, 3e306], 2)))
case("huge-floats-drop", lambda: pd.qcut([1e306, 2e306, 3e306], 2, duplicates="drop", retbins=True))
case("huge-floats-negative", lambda: ends(pd.qcut([-1e306, -2e306, -3e306], 2)))
case("huge-floats-series", lambda: pd.qcut(pd.Series([1e306, np.nan, 3e306]), 2))
case("huge-floats-mixed", lambda: ends(pd.qcut([1, 2, 1e306, 2e306, 3e306], 4)))
case("huge-floats-three", lambda: parts(pd.qcut([1e306, 2e306, 3e306, 4e306], 3)))
case("huge-floats-labels", lambda: parts(pd.qcut([1e306, 2e306, 3e306], 2, labels=["a", "b"])))
case("huge-floats-false", lambda: pd.qcut([1e306, 2e306, 3e306], 2, labels=False))
case("huge-floats-one-bin", lambda: parts(pd.qcut([1e306, 2e306], 1)))
case("tiny-floats", lambda: parts(pd.qcut([1e-310, 2e-310, 3e-310], 2)))
case("tiny-floats-series", lambda: pd.qcut(pd.Series([1e-310, 2e-310, 3e-310]), 2))
case("tiny-floats-negative", lambda: parts(pd.qcut([-1e-310, -2e-310, -3e-310], 2, duplicates="drop")))
case("tiny-floats-one-bin", lambda: pd.qcut([1e-310, 2e-310], 1))
case("tiny-floats-mixed", lambda: pd.qcut([0, 1e-310, 2e-310], 2))
case("tiny-floats-1e-300", lambda: ends(pd.qcut([1e-300, 2e-300, 3e-300], 2)))
# (#4529: quantiles checked as pandas checks numpy's array of them)
case("bad-quantile-empty", lambda: pd.qcut([0, 1, 2, 3], []))
case("bad-quantile-empty-array", lambda: pd.qcut([0, 1, 2, 3], np.array([]), labels=False))
case("bad-quantile-empty-strs", lambda: pd.qcut(["a", "b"], []))
case("bad-quantile-empty-duplicates", lambda: pd.qcut([0, 1], [], duplicates="keep"))
case("bad-quantile-0d", lambda: pd.qcut([0, 1, 2, 3], np.array(0.5)))
case("bad-quantile-0d-int", lambda: pd.qcut([0, 1, 2, 3], np.array(2)))
case("bad-quantile-2d", lambda: pd.qcut([0, 1, 2, 3], np.array([[0., 1.]])))
case("bad-quantile-2d-column", lambda: pd.qcut([0, 1, 2], np.array([[0.], [1.]])))
case("bad-quantile-nested", lambda: pd.qcut([0, 1, 2], [[0, 1]]))
case("bad-quantile-strs", lambda: pd.qcut([0, 1, 2, 3], ["0", "1"]))
case("bad-quantile-str-mixed", lambda: pd.qcut([0, 1, 2], [0, "1"]))
case("bad-quantile-complex", lambda: pd.qcut([0, 1, 2, 3], [0, 1 + 0j]))
case("bad-quantile-complex-imag", lambda: pd.qcut([0, 1, 2], [0, 0.5j]))
case("bad-quantile-complex-range", lambda: pd.qcut([0, 1, 2], [0, 2 + 0j]))
case("bad-quantile-none", lambda: pd.qcut([0, 1, 2, 3], [0, None]))
case("bad-quantile-set", lambda: pd.qcut([0, 1, 2], {0, 1}))
case("bad-quantile-frozenset", lambda: pd.qcut([0, 1, 2], frozenset([0, 1])))
case("bad-quantile-descending", lambda: pd.qcut([0, 1, 2, 3], [1, 0.5, 0]))
case("quantile-bools", lambda: parts(pd.qcut([0, 1, 2], np.array([False, True]))))
case("quantile-range", lambda: parts(pd.qcut([0, 1, 2], range(2))))
case("quantile-object-array", lambda: parts(pd.qcut([0, 1, 2], np.array([0, 1], dtype=object))))
case("quantile-big-int", lambda: pd.qcut([0, 1, 2], [0, 10 ** 400]))
case("quantile-np-int", lambda: parts(pd.qcut([0, 1, 2], np.int64(2))))

# (pickle round trips the classes this change gave a module: a str Series, Series.cat's class, a numpy dtype's class)
import pickle
case("pickle-str-series", lambda: pickle.loads(pickle.dumps(pd.Series(["x"]))).tolist())
case("pickle-str-series-dtype", lambda: str(pickle.loads(pickle.dumps(pd.Series(["x", None]))).dtype))
case("pickle-cat-accessor-class", lambda: (lambda T: pickle.loads(pickle.dumps(T)) is T)(type(pd.Series(["x"], dtype="category").cat)))
case("pickle-qcut-cat-accessor-class", lambda: (lambda T: pickle.loads(pickle.dumps(T)) is T)(type(pd.Series(pd.qcut(data, 2)).cat)))
case("pickle-dtype-class", lambda: (lambda T: pickle.loads(pickle.dumps(T)) is T)(type(np.dtype("f8"))))
# (the str dtype's class by either protocol, and two of its instances: two restored, equal; a pickled str Series' dtype
# still works as the str dtype)
case("pickle-str-dtype-class", lambda: (lambda T: [pickle.loads(pickle.dumps(T, protocol=p)) is T for p in (0, 2, 4)])(
    type(pd.Series(["x"]).dtype)))
case("pickle-str-dtype-instances", lambda: (lambda T: (lambda r: (r[0] is not r[1], r[0] == r[1], type(r[0]) is T))(
    pickle.loads(pickle.dumps((T(na_value=np.nan), T(na_value=np.nan)), protocol=4))))(type(pd.Series(["x"]).dtype)))
case("pickle-str-series-ops", lambda: (pickle.loads(pickle.dumps(pd.Series(["x", "y"]))) + "!").tolist())


def _pickle_own_table(objs):
    import io
    buf = io.BytesIO()
    p = pickle.Pickler(buf, protocol=4)
    p.dispatch_table = {}
    for o in objs:
        p.dump(o)
    buf.seek(0)
    u = pickle.Unpickler(buf)
    return [u.load() for _ in objs]


# (a Pickler with its own dispatch table, and a subclass with an abstract base class as a mixin, as for any class)
case("pickle-str-dtype-own-dispatch-table", lambda: (lambda T: (lambda r: (r[0] is T, type(r[1]) is T, r[2].tolist()))(
    _pickle_own_table([T, T(na_value=np.nan), pd.Series(["q"])])))(type(pd.Series(["x"]).dtype)))
case("str-dtype-abc-mixin", lambda: (lambda T: isinstance(type("Mixed", (T, __import__("abc").ABC), {})(na_value=np.nan), T))(
    type(pd.Series(["x"]).dtype)))
# (pandas.StringDtype: the str dtype with na_value=np.nan; its other forms, pd.NA's 'string' and pyarrow, refused)
case("str-dtype-constructor", lambda: (pd.StringDtype(na_value=np.nan) == pd.Series(["x"]).dtype,
                                       pd.StringDtype("python", np.nan) == "str", type(pd.Series(["x"]).dtype) is pd.StringDtype))
case("str-dtype-bad-storage", lambda: pd.StringDtype("disk", np.nan))
case("str-dtype-bad-na", lambda: pd.StringDtype(na_value=0))
# (the dtype's class called with no arguments, and a subclass of it with an ABC mixin: usable as a Series' dtype)
case("str-dtype-no-args", lambda: (lambda T: (pd.Series(["x"], dtype=T()).tolist(),
                                              isinstance(type("Mixed", (T, __import__("abc").ABC), {})(), T)))(
    type(pd.Series(["x"]).dtype)))
