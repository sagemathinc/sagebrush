# Constructors: Series, DataFrame, Index and RangeIndex (plan-pandas-m1-r1 §0).
import numpy as np
import pandas as pd
from _cases import case, dtypes

case("series.list", lambda: pd.Series([1, 2, 3]))
case("series.floats-none", lambda: pd.Series([1.5, None, 3]))
case("series.str-none", lambda: pd.Series(["a", None, "ccc"]))
case("series.bool-name", lambda: pd.Series([True, False], name="x"))
case("series.mixed", lambda: pd.Series(["a", 1]))
case("series.empty-float", lambda: pd.Series([], dtype=float))
case("series.empty", lambda: pd.Series())
case("series.dict", lambda: pd.Series({"a": 1, "b": 2}))
case("series.dict-index", lambda: pd.Series({"a": 1, "b": 2}, index=["b", "c"]))
case("series.scalar-index", lambda: pd.Series(5, index=["a", "b"]))
case("series.scalar", lambda: pd.Series(5))
case("series.length-mismatch", lambda: pd.Series([1, 2, 3], index=["a", "b"]))
case("series.ndarray", lambda: pd.Series(np.arange(3)))
case("series.ndarray-float", lambda: pd.Series(np.linspace(0, 1, 3), index=["p", "q", "r"]))
case("series.from-series", lambda: pd.Series(pd.Series([1, 2], name="s")))
case("series.from-series-index", lambda: pd.Series(pd.Series([1, 2], index=["a", "b"]), index=["b", "z"]))
case("series.range", lambda: pd.Series(range(4)))
case("series.tuple", lambda: pd.Series((1.5, 2.5)))
case("series.dtype-float", lambda: pd.Series([1, 2], dtype="float64"))
case("series.dtype-str", lambda: pd.Series([1, 2], dtype=str))
case("series.dtype-object", lambda: pd.Series(["a", None], dtype="object"))
case("series.dtype-int-bad", lambda: pd.Series([1.5, None], dtype="int64"))
case("series.int64-numpy-scalars", lambda: pd.Series([np.int64(3), np.int64(4)]))
case("series.int-float", lambda: pd.Series([1, 2.5]))
case("series.bool-int", lambda: pd.Series([True, 1]))
case("series.bool-none", lambda: pd.Series([True, None]))
case("series.only-none", lambda: pd.Series([None, None]))
case("series.nan-str", lambda: pd.Series(["a", float("nan")]))
case("series.ndarray-copied", lambda: (lambda a: (pd.Series(a), a.__setitem__(0, 99))[0])(np.array([1, 2])))

case("frame.dict", lambda: pd.DataFrame({"x": [1, 2, 3], "y": [1.5, 2.5, 3.5], "z": ["p", "q", "r"]}))
case("frame.dict-unequal", lambda: pd.DataFrame({"a": [1, 2], "b": [1]}))
case("frame.dict-index-mismatch", lambda: pd.DataFrame({"a": [1, 2]}, index=["x", "y", "z"]))
case("frame.dict-scalars", lambda: pd.DataFrame({"a": 1, "b": 2}))
case("frame.dict-scalar-list", lambda: pd.DataFrame({"a": 1, "b": [1, 2]}))
case("frame.dict-scalars-index", lambda: pd.DataFrame({"a": 1}, index=[0, 1]))
case("frame.dict-columns", lambda: pd.DataFrame({"a": [1, 2], "b": [3, 4]}, columns=["b", "c"]))
case("frame.dict-columns-dtypes", lambda: dtypes(pd.DataFrame({"a": [1, 2], "b": [3, 4]}, columns=["b", "c"])))
case("frame.lists", lambda: pd.DataFrame([[1, 2], [3, 4]]))
case("frame.lists-columns", lambda: pd.DataFrame([[1, "a"], [3, "b"]], columns=["n", "s"]))
case("frame.lists-columns-mismatch", lambda: pd.DataFrame([[1, 2], [3, 4]], columns=["a"]))
case("frame.dicts", lambda: pd.DataFrame([{"a": 1, "b": 2}, {"b": 3, "c": 4}]))
case("frame.dicts-columns", lambda: pd.DataFrame([{"a": 1}], columns=["a", "b"]))
case("frame.dict-columns-name", lambda: pd.DataFrame({"u": [2, 5], "v": [1, 4]}, index=pd.Index(["y", "x"], name="rows"), columns=pd.Index(["v", "u"], name="cols")))
case("frame.dict-columns-name-attr", lambda: pd.DataFrame({"u": [2, 5]}, columns=pd.Index(["u", "w"], name="cols")).columns)
case("frame.dicts-columns-name", lambda: pd.DataFrame([{"u": 1}], columns=pd.Index(["u", "w"], name="cols")).columns)


def _set_col(df, key):
    df[key] = [99]
    return df.columns, df.iloc[0].tolist()


case("frame.dict-rangeindex-float-key", lambda: pd.DataFrame({0: [10], 1: [20]}, columns=pd.RangeIndex(2, name="fields"))[1.0].tolist())
case("frame.dict-rangeindex-float-set", lambda: _set_col(pd.DataFrame({0: [10], 1: [20]}, columns=pd.RangeIndex(2, name="fields")), 1.0))
case("frame.dicts-rangeindex-np-key", lambda: pd.DataFrame([{0: 10, 1: 20}], columns=pd.RangeIndex(2, name="fields"))[np.int64(1)].tolist())
case("frame.dicts-rangeindex-np-set", lambda: _set_col(pd.DataFrame([{0: 10, 1: 20}], columns=pd.RangeIndex(2, name="fields")), np.int64(1)))
case("frame.rangeindex-key-misses", lambda: [k in pd.RangeIndex(2) for k in (1.5, True, np.float64(1.0), np.int64(2))])

case("frame.ndarray", lambda: pd.DataFrame(np.arange(6).reshape(2, 3)))
case("frame.ndarray-labels", lambda: pd.DataFrame(np.arange(6.0).reshape(2, 3), columns=list("xyz"), index=["r", "s"]))
case("frame.series", lambda: pd.DataFrame(pd.Series([1, 2], name="q")))
case("frame.series-noname", lambda: pd.DataFrame(pd.Series([1, 2])))
case("frame.dict-of-series-aligned", lambda: pd.DataFrame({"a": pd.Series([1, 2], index=["x", "y"]), "b": pd.Series([3, 4], index=["y", "z"])}))
case("frame.dict-of-series-list", lambda: pd.DataFrame({"a": pd.Series([1, 2], index=["x", "y"]), "b": [3, 4]}))
case("frame.dict-of-dicts", lambda: pd.DataFrame({"a": {"x": 1, "y": 2}}))
case("frame.empty", lambda: pd.DataFrame())
case("frame.empty-columns", lambda: pd.DataFrame(columns=["a", "b"]))
case("frame.empty-columns-dtypes", lambda: dtypes(pd.DataFrame(columns=["a", "b"])))
case("frame.dtype", lambda: pd.DataFrame({"a": [1, 2]}, dtype=float))
case("frame.lists-dtype", lambda: pd.DataFrame([[1, 2]], dtype="float64"))
case("frame.tuples", lambda: pd.DataFrame([(1, 2), (3, 4)]))
case("frame.flat-list", lambda: pd.DataFrame([1, 2, 3]))
case("frame.mixed-labels", lambda: pd.DataFrame({1: [1], "a": [2]}).columns)
case("frame.from-frame", lambda: pd.DataFrame(pd.DataFrame({"a": [1]})))
case("frame.ndarray-copied", lambda: (lambda a: (pd.DataFrame(a), a.__setitem__((0, 0), 99))[0])(np.zeros((2, 2))))

case("index.ints", lambda: pd.Index([1, 2]))
case("index.strs", lambda: pd.Index(["a", "b"]))
case("index.floats", lambda: pd.Index([1.5, 2]))
case("index.mixed", lambda: pd.Index([1, "a"]))
case("index.named", lambda: pd.Index(["a", "b"], name="nm"))
case("range.stop", lambda: pd.RangeIndex(5))
case("range.step-name", lambda: pd.RangeIndex(0, 10, 2, name="r"))
case("range.zero-step", lambda: pd.RangeIndex(0, 10, 0))
case("range.len", lambda: len(pd.RangeIndex(1, 10, 3)))
case("range.list", lambda: list(pd.RangeIndex(1, 10, 3)))

for i, (v, d) in enumerate([
        ([1.5, None], "int64"), ([1.5], "int64"), ([float("nan"), 1.0], "int64"), ([None], "int64"),
        ([1.0, 2.0], "int64"), (["1", "2"], "int64"), (["x"], "int64"), ([True, False], "int64"),
        ([2 ** 70], "int64"), (["x"], "float64"), (["1.5"], "float64"), ([True], "float64"),
        ([None, "a"], "float64"), ([1, 0], bool), (["a"], bool), ([None], bool), ([1.5, 0.0], bool),
        ([1, None], str), ([1.5, True], str)]):
    case("series.cast-%d-%s" % (i, d if isinstance(d, str) else d.__name__),
         lambda v=v, d=d: pd.Series(v, dtype=d).tolist())

# (a smaller integer dtype from values: pandas' range check names the dtype; #3888)
case("index.int32-iloc", lambda: pd.DataFrame({"u": [11, 22, 33]}, index=pd.Index([1, 2, 3], dtype="int32")).iloc[[2, 0]].index)
case("index.int8-overflow", lambda: pd.Index([300], dtype="int8"))
case("series.uint8", lambda: pd.Series([1, 2], dtype="uint8"))
case("series.uint32-negative", lambda: pd.Series([-1], dtype="uint32"))
case("series.int32-floats", lambda: pd.Series([1.0, 2.0], dtype="int32").tolist())
case("series.int8-fractional", lambda: pd.Series([1.5], dtype="int8"))
case("frame.int16", lambda: dtypes(pd.DataFrame({"a": [1, 2]}, dtype="int16")))

# (a smaller integer dtype from a list: numpy converts each value in turn, so the first value None, NaN, infinity or
# out of range raises; then pandas' lossless check: str values, a negative value into an unsigned dtype, a float)
for i, (v, d) in enumerate([
        ([1.5, 128], "int8"), ([128, None], "int8"), ([float("inf")], "int8"), ([128, None], "uint8"),
        ([None, -1], "uint8"), ([-1, None], "uint8"), ([-0.5], "uint8"), ([-0.5, True], "uint16"), ([300.0], "int8"),
        (["1", 2.0], "int8"), (["01"], "uint32"), (["1", 1], "int16"), ([b"1"], "int8"), ([np.int64(300)], "uint8"),
        ([np.int32(-5)], "uint16"), ([np.float64(300.0)], "uint8"), ([np.uint8(200)], "int8"),
        (["2", np.int64(300)], "uint8"), ([1.5, float("inf")], "int64"), ([1.5, 2 ** 63], "int64")]):
    case("series.small-int-%d-%s" % (i, d), lambda v=v, d=d: pd.Series(v, dtype=d).tolist())
case("index.small-int-none-first", lambda: pd.Index([None, 300], dtype="int8"))
case("frame.dict-small-int-str", lambda: dtypes(pd.DataFrame({"a": ["1", 2]}, dtype="int8")))

# (rows, records and a flat list: pandas infers each column's array first, then casts it, with other errors)
for i, (rows, d) in enumerate([
        ([[128]], "int8"), ([[128.0]], "int8"), ([[1], [None]], "int8"), ([[None], [None]], "int8"),
        ([["1"], [2]], "int8"), ([["1"], [2]], "uint8"), ([[1], ["a"]], "int8"), ([[-1.0]], "uint8"),
        ([[-0.5], [None]], "uint16"), ([[128]], "uint8"), ([[2 ** 63]], "uint16"), ([[2 ** 63]], "int32"),
        ([[np.uint8(200)]], "int8"), ([[-129], [np.uint8(200)], [float("inf")]], "uint32"),
        ([[np.float64(-2.5)], ["1"]], "uint32"), ([[2 ** 70]], "int8"), ([[True, 2]], "int8"), ([["1"]], "int64"),
        ([[1], [None]], "int64")]):
    case("frame.rows-small-int-%d-%s" % (i, d), lambda rows=rows, d=d: pd.DataFrame(rows, dtype=d).values.tolist())
case("frame.records-small-int", lambda: pd.DataFrame([{"a": 300}], dtype="int16").values.tolist())
case("frame.records-missing-key", lambda: pd.DataFrame([{"a": 1}, {"b": 2}], dtype="int8"))
case("frame.flat-small-int", lambda: pd.DataFrame([1, None], dtype="uint8"))

# (an ndarray: the array's own rules)
for i, (a, d) in enumerate([
        (np.array([256]), "uint8"), (np.array([-1]), "uint8"), (np.array([1.5]), "uint8"),
        (np.array([float("nan")]), "uint8"), (np.array([300.0]), "int8"), (np.array([True, False]), "int8"),
        (np.array([1.0, -2.0]), "int16"), (np.array([300], dtype="int16"), "uint8")]):
    case("series.ndarray-small-int-%d-%s" % (i, d), lambda a=a, d=d: pd.Series(a, dtype=d).tolist())
case("frame.ndarray-small-int", lambda: pd.DataFrame(np.array([[1.0, 2.5]]), dtype="int8"))

# (str and bytes together: numpy's str array holds the bytes as their text, so they read back losslessly)
for i, (v, d) in enumerate([
        (["1", b"2"], "int64"), ([b"2", "1"], "int8"), (["1", b"2", 3], "uint8"), (["1", b"02"], "int32"),
        (["1", b"300"], "int8"), (["-1", b"2"], "uint8")]):
    case("series.str-bytes-%d-%s" % (i, d), lambda v=v, d=d: pd.Series(v, dtype=d).tolist())
case("index.str-bytes", lambda: pd.Index(["1", b"2"], dtype="int64"))
case("frame.dict-str-bytes", lambda: (lambda df: (dtypes(df), df.values.tolist()))(pd.DataFrame({"a": ["1", b"2"]}, dtype="int64")))
