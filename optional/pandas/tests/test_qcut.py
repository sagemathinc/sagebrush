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



def _try(fn):
    """fn()'s value, or its exception's type and message."""
    try:
        return fn()
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)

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
# (astype of qcut's Interval categories: to str, each interval's text with missing values kept; to object, the
# Intervals; to a number, pandas' error, a missing value's first for an integer)
case("astype-str", lambda: pd.qcut(pd.Series([0, 1, 2]), 2).astype(str).tolist())
case("astype-str-missing", lambda: pd.qcut(pd.Series([np.nan, 1., 2., 3.]), 2).astype(str))
case("astype-str-frame", lambda: pd.DataFrame({"b": pd.qcut(pd.Series([np.nan, 1., 2., 3.]), 2)}).astype(str).dtypes)
case("astype-object", lambda: pd.qcut(pd.Series([np.nan, 1., 2., 3.]), 2).astype(object).tolist())
case("astype-float", lambda: pd.qcut(pd.Series([0, 1, 2]), 2).astype(float))
case("astype-int", lambda: pd.qcut(pd.Series([0, 1, 2]), 2).astype("int8"))
case("astype-int-missing", lambda: pd.qcut(pd.Series([np.nan, 1., 2., 3.]), 2).astype(int))
case("astype-categories-str", lambda: pd.qcut(data, 4).categories.astype(str))
# (to a number, an empty result casts, whatever its categories; values all missing with no categories cast to a
# float as NaN, to an integer pandas' NaN error; all missing with categories, the cast error)
case("astype-empty-float", lambda: pd.qcut(pd.Series([0, 1, 2]), 2).iloc[:0].astype(float))
case("astype-empty-int8", lambda: pd.qcut(pd.Series([0, 1, 2]), 2).iloc[:0].astype("int8"))
case("astype-empty-qcut-uint8", lambda: pd.qcut(pd.Series([], dtype="float64"), 2, duplicates="drop").astype("uint8"))
case("astype-no-categories-float32", lambda: pd.qcut(pd.Series([5, 5, 5]), 3, duplicates="drop").astype("float32"))
case("astype-no-categories-float", lambda: pd.qcut(pd.Series([5, 5, 5]), 3, duplicates="drop").astype(float))
case("astype-no-categories-int", lambda: pd.qcut(pd.Series([5, 5, 5]), 3, duplicates="drop").astype(int))
case("astype-all-missing-float", lambda: pd.qcut(pd.Series([np.nan, 0, 1, 2]), 2).iloc[:1].astype(float))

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
# (bools as the numbers 0 and 1; an interval inside another, its ends' closedness counting; a non-number refused)
case("interval-contains-bool", lambda: (True in pd.Interval(0, 2), False in pd.Interval(0, 2), np.True_ in pd.Interval(0, 2),
                                        True in pd.Interval(1, 2), np.False_ in pd.Interval(0, 2, closed="both")))
case("interval-contains-interval", lambda: [k in i for k, i in [
    (pd.Interval(1, 2), pd.Interval(0, 3)), (pd.Interval(0, 1, closed="both"), pd.Interval(0, 3)),
    (pd.Interval(0, 1, closed="neither"), pd.Interval(0, 3)), (pd.Interval(0, 3, closed="left"), pd.Interval(0, 3)),
    (pd.Interval(0, 3), pd.Interval(0, 3)), (pd.Interval(0, 3, closed="both"), pd.Interval(0, 3, closed="both")),
    (pd.Interval(0, 3, closed="neither"), pd.Interval(0, 3, closed="neither")), (pd.Interval(1, 1), pd.Interval(1, 2)),
    (pd.Interval(0, 0, closed="neither"), pd.Interval(0, 3)), (pd.Interval(1, 1, closed="neither"), pd.Interval(5, 6)),
    (pd.Interval(-1, 1), pd.Interval(0, 3)), (pd.Interval(0, 4), pd.Interval(0, 3)), (pd.Interval(5, 6), pd.Interval(0, 3)),
    (pd.Interval(0.5, 1.5), pd.Interval(0, 3)), (pd.Interval(1, 2), pd.Interval(0, 3, closed="neither"))]])
case("interval-contains-str", lambda: "a" in pd.Interval(0, 2))
# (an array key: its comparison's truth as a scalar's, so only a 0-d array is a key; the right end compared only
# when the key is past the left one; an Interval subclass's own ends; inclusive ends compared with <=)
case("interval-contains-array", lambda: (np.array(1) in pd.Interval(0, 2), np.array(5.0) in pd.Interval(0, 2)))
case("interval-contains-array-1", lambda: np.array([1]) in pd.Interval(0, 2))
case("interval-contains-array-1-out", lambda: np.array([-5]) in pd.Interval(0.0, 2.0, closed="both"))
case("interval-contains-array-2", lambda: np.array([1, 2]) in pd.Interval(0, 2))
case("interval-contains-short-circuit", lambda: type("BelowOnly", (), {"__gt__": lambda s, o: False})() in pd.Interval(0, 2))
case("interval-contains-subclass", lambda: type("InteriorView", (pd.Interval,), {"left": property(lambda s: 1)})(-1, 2)
     in pd.Interval(0, 3))
case("interval-contains-le", lambda: pd.Interval(type("TaggedInt", (int,), {"__eq__": lambda s, o: False,
                                                                            "__hash__": int.__hash__})(0), 1)
     in pd.Interval(0, 2, "both"))
case("interval-contains-open-right", lambda: [pd.Interval(1, 3, closed=c) in pd.Interval(0, 3, "left")
                                              for c in ("right", "left", "both", "neither")])
# (a Decimal key: compared with a NumPy integer right end, refused as CPython's Decimal refuses it; else compared)
case("interval-contains-decimal", lambda: [_try(lambda: __import__("decimal").Decimal(k) in i) for k, i in [
    ("0.5", pd.Interval(np.int64(0), np.int64(1))), ("-1", pd.Interval(np.int64(0), np.int64(1))),
    ("5", pd.Interval(np.int64(0), np.int64(1))), ("0.5", pd.Interval(0, np.int64(1))), ("0.5", pd.Interval(np.int64(0), 1)),
    ("0.5", pd.Interval(np.uint8(0), np.uint8(1))), ("0.5", pd.Interval(0, 1)), ("0.5", pd.Interval(np.float64(0), np.float64(1)))]])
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
# (a Categorical's labels when duplicates='drop' leaves no bins: every value missing, its categories kept; and its
# codes taken for the binned values only, beside missing values, values outside the bins and a missing label)
case("dup-drop-categorical-labels", lambda: parts(pd.qcut([3, 3, 3], 2, duplicates="drop", labels=pd.Categorical([], categories=["a", "b"]))))
case("dup-drop-categorical-labels-ordered", lambda: parts(pd.qcut([3., np.nan, 3.], 2, duplicates="drop",
                                                                  labels=pd.Categorical([], categories=["a", "b"], ordered=True))))
case("dup-drop-categorical-labels-series", lambda: pd.qcut(pd.Series([np.nan, np.nan], index=["x", "y"]), 2, duplicates="drop",
                                                           labels=pd.Categorical([], categories=["a"])))
case("categorical-labels-missing", lambda: parts(pd.qcut([1., np.nan, 3., 5.], 2, labels=pd.Categorical(["y", "x"], categories=["x", "y", "z"]))))
case("categorical-labels-outside", lambda: parts(pd.qcut(np.arange(10.), [0.2, 0.8], labels=pd.Categorical(["q"], categories=["p", "q"]))))
case("categorical-labels-missing-label", lambda: parts(pd.qcut([1, 2, 3, 4], 2, labels=pd.Categorical(["a", np.nan], categories=["a"]))))
# (labels left when bins remain: the codes taken for every value at once, an unused category kept; and one label with
# no value binned, the input empty or all missing)
case("categorical-labels-reordered-retbins", lambda: (lambda r: (parts(r[0]), edges(r)))(pd.qcut(
    list(range(7)), 2, duplicates="drop", retbins=True, labels=pd.Categorical(["low", "high"], categories=["high", "low", "unused"]))))
case("categorical-labels-one-empty", lambda: parts(pd.qcut(np.array([], dtype="float64"), 1, labels=pd.Categorical(["only"], categories=["z", "only"]))))
case("categorical-labels-one-all-nan", lambda: parts(pd.qcut([np.nan, np.nan], 1, labels=pd.Categorical(["only"], categories=["z", "only"]))))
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
