# Series.clip and DataFrame.clip, and numpy's clip on them (it calls the method): scalar bounds (missing ones
# dropped, two put in order, the dtype a replaced value needs), Series bounds lined up by label (with a frame, on
# the rows or the columns by axis), list-likes and 2-D arrays, a missing bound value or label, the keywords numpy
# passes on; and a column named as a pandas method doesn't hide the method.
import numpy as np
import pandas as pd
from _cases import case

D, S = pd.DataFrame, pd.Series


def t(name, f):
    case(name, f)
    case(name + ".dtypes", lambda: [str(d) for d in f().dtypes] if isinstance(f(), D) else str(f().dtype))


ab = S([0, 0], index=["a", "b"])
fr = D({"x": [0, 5], "y": [5, 0]}, index=["a", "b"])
z2 = D({"x": [0, 0], "y": [0, 0]}, index=["a", "b"])

# numpy's clip: the Series' or frame's own clip, labels lined up, a pandas object back
t("np-series-labels", lambda: np.clip(ab, S([2, 1], index=["b", "a"]), None))
t("np-frame-rows", lambda: np.clip(z2, S([1, 2], index=["a", "b"]), None, axis=0))
t("np-frame-rows-reordered", lambda: np.clip(z2, S([2, 1], index=["b", "a"]), None, axis=0))
t("np-scalars", lambda: np.clip(S([0, 5]), 1, 3))
t("np-list", lambda: np.clip(S([0, 5]), [1, 2], None))
t("np-both", lambda: np.clip(S([0, 5], index=["a", "b"]), S([1, 2], index=["b", "a"]), S([9, 9], index=["a", "b"])))
t("np-frame-scalars", lambda: np.clip(fr, 1, 3))
t("np-min-max", lambda: np.clip(S([0.0, 5.0]), min=1, max=3))
case("np-casting", lambda: np.clip(S([0, 5]), 1, 3, casting="unsafe"))
case("np-out", lambda: np.clip(S([0, 5]), 1, 3, out=np.zeros(2)))
case("np-array", lambda: np.clip(np.array([0, 5]), 1, 3))
case("np-list-arg", lambda: np.clip([0, 5], 1, 3))

# scalar bounds
t("scalars", lambda: S([0, 5]).clip(1, 3))
t("scalars-swapped", lambda: S([0, 5]).clip(3, 1))
t("lower-float", lambda: S([0, 5]).clip(1.5))
t("upper-integral-float", lambda: S([0, 5]).clip(upper=2.0))
t("missing-lower", lambda: S([0, 5]).clip(np.nan, 3))
t("missing-values", lambda: S([0.0, np.nan]).clip(1))
t("zerodim", lambda: S([0, 5]).clip(lower=np.array(2)))
t("int8-wide", lambda: S([0, 5]).astype("int8").clip(300))
t("int8-both-wide", lambda: D({"x": [0, 5]}).astype("int8").clip(-300, 300))
t("uint8-negative", lambda: S([0, 5]).astype("uint8").clip(-1))
t("uint8-wide", lambda: S([0, 5]).astype("uint8").clip(300))
t("float32-scalar", lambda: S([0.0, 5.0], dtype="float32").clip(1.1))
t("axis-index", lambda: S([0, 5]).clip(1, axis="index"))
case("axis-bad", lambda: S([0, 5]).clip(1, axis=1))
case("frame-axis-bad", lambda: fr.clip(1, axis=2))
case("out-array", lambda: S([0, 5]).clip(1, out=np.zeros(2)))
case("bad-keyword", lambda: S([0, 5]).clip(1, foo=1))

# Series bounds: by label, a label the bound lacks NaN, a missing bound value no bound
t("series-integral", lambda: S([0, 5]).clip(S([1.0, 2.0])))
t("series-fractional", lambda: S([0, 5]).clip(S([1.5, 2.0])))
t("series-not-needed", lambda: S([3, 5]).clip(S([1.5, 2.0])))
t("series-missing-value", lambda: S([0, 5]).clip(S([1.0, np.nan])))
t("series-all-missing", lambda: S([0, 5]).clip(S([np.nan, np.nan])))
t("series-missing-label", lambda: S([0, 5]).clip(S([1], index=[0])))
t("series-other-labels", lambda: S([0, 5]).clip(S([1, 2], index=[1, 2])))
t("series-reordered-named", lambda: S([0, 5], name="n").clip(S([1, 2], index=[1, 0], name="t")))
t("series-empty", lambda: S([0, 5]).clip(lower=S([], dtype="float64")))
t("series-int8-bound", lambda: S([0, 5]).clip(S([1, 2]).astype("int8")))
t("int8-int16-bound", lambda: S([0, 5]).astype("int8").clip(S([1, 2]).astype("int16")))
t("int8-wide-bound", lambda: S([0, 5]).astype("int8").clip(S([1, 300])))
t("float32-float64-bound", lambda: S([0.0, 5.0], dtype="float32").clip(S([1.1, 1.1])))
t("float32-int-bound", lambda: S([0, 5]).astype("float32").clip(S([1, 2])))
t("float32-float32-bound", lambda: S([0, 5]).astype("float32").clip(S([1.5, 2.0], dtype="float32")))
t("series-both", lambda: S([1, 5]).clip(S([0, 2]), S([3, 4])))
t("series-crossed", lambda: S([1, 5]).clip(S([5, 0]), S([3, 3])))
t("series-then-scalar", lambda: S([1, 5]).clip(S([5, 0]), 3))
t("series-missing-upper", lambda: S([0, np.nan, 5]).clip(S([1, 1, 1]), S([np.nan, 2, 2])))
t("list", lambda: S([0, 5]).clip([1, 2]))
t("lists", lambda: S([0, 5]).clip([1, 2], [3, 4]))
t("list-empty", lambda: S([0, 5]).clip(lower=[]))
t("array", lambda: S([0, 5]).clip(np.array([1, 2])))
case("list-long", lambda: S([0, 5]).clip([1, 2, 3]))

# frames: a Series on the rows (axis=0) or the columns (axis=1), lists, 2-D arrays, a frame
t("frame-scalars", lambda: fr.clip(1, 3))
t("frame-rows", lambda: fr.clip(S([1, 2], index=["b", "a"]), axis=0))
t("frame-columns", lambda: fr.clip(S([1, 2], index=["y", "x"]), axis=1))
case("frame-series-no-axis", lambda: fr.clip(S([1, 2], index=["y", "x"])))
t("frame-list-rows", lambda: fr.clip([1, 2], axis=0))
t("frame-list", lambda: fr.clip([1, 2]))
t("frame-list-columns", lambda: fr.clip([1, 2], axis=1))
t("frame-frame", lambda: fr.clip(D({"x": [1, 1], "y": [2, 2]}, index=["a", "b"])))
t("frame-block", lambda: fr.clip(np.array([[1, 2], [3, 4]])))
t("frame-column-block", lambda: D({"x": [0, 5]}).clip(np.array([[1], [2]])))
t("frame-row-block-rows", lambda: D({"x": [0, 5], "y": [1, 1]}).clip(np.array([[1, 2]]), axis=0))
case("frame-block-bad", lambda: D({"x": [0, 5], "y": [1, 1]}).clip(np.array([[3]])))
t("frame-rows-fractional", lambda: fr.clip(S([1.5, 2], index=["b", "a"]), axis=0))
t("frame-rows-missing-label", lambda: fr.clip(S([1], index=["a"]), axis=0))
t("frame-rows-missing-value", lambda: fr.clip(S([np.nan, 2], index=["b", "a"]), axis=0))
t("frame-rows-extra-label", lambda: fr.clip(S([1, 2, 3], index=["b", "a", "c"]), axis=0))
t("frame-rows-and-scalar", lambda: fr.clip(S([1, 2], index=["a", "b"]), 3, axis=0))
t("frame-columns-fractional", lambda: D({"x": [0, 5]}).clip(S([1.5], index=["x"]), axis=1))
t("frame-columns-missing-label", lambda: D({"x": [0, 5], "y": [0, 0]}).clip(S([1], index=["x"]), axis=1))
t("frame-missing-values", lambda: D({"x": [0.0, np.nan]}).clip(1))

# a column named as a pandas method: the method, not the column
t("column-clip", lambda: D({"clip": [-3]}).clip(0))
t("column-eq", lambda: D({"eq": [1]}).eq(1))
case("column-where-item", lambda: D({"where": [-3]})["where"])
case("column-attribute", lambda: D({"b": [1]}).b)

# a scalar bound's dtype: kept when the column holds it (np.int64(5) in int8); else a Python number (or an
# integral float) weak, a numpy number strong (int8 at np.int16(200) is int16); pandas' AssertionError where its
# pick still can't hold the bound (int8 at 128)
i8, u8, f32 = S([0]).astype("int8"), S([0]).astype("uint8"), S([0.0], dtype="float32")
for name, f in [("int8-np-int16", lambda: i8.clip(np.int16(200))), ("int8-128", lambda: i8.clip(128)),
                ("int8-np-int16-fits", lambda: i8.clip(np.int16(100))), ("int8-np-int16-below", lambda: i8.clip(np.int16(-200))),
                ("int8-upper-np-int16", lambda: i8.clip(upper=np.int16(-200))), ("int8-np-uint8", lambda: i8.clip(np.uint8(200))),
                ("int8-np-int64-fits", lambda: i8.clip(np.int64(5))), ("int8-np-float32-integral", lambda: i8.clip(np.float32(5.0))),
                ("int8-np-float64", lambda: i8.clip(np.float64(5.5))), ("int8-np-float32", lambda: i8.clip(np.float32(5.5))),
                ("int8-300", lambda: i8.clip(300)), ("int8-minus-129", lambda: i8.clip(-129)), ("int8-127", lambda: i8.clip(127)),
                ("int8-200.0", lambda: i8.clip(200.0)), ("int8-128.0", lambda: i8.clip(128.0)),
                ("int16-32768", lambda: S([0]).astype("int16").clip(32768)), ("int16-40000", lambda: S([0]).astype("int16").clip(40000)),
                ("int64-np-uint64", lambda: S([0]).clip(np.uint64(2 ** 63))), ("int64-2**63", lambda: S([0]).clip(2 ** 63)),
                ("uint8-256", lambda: u8.clip(256)), ("uint8-np-int8", lambda: u8.clip(np.int8(5))),
                ("uint8-upper-np-int8", lambda: u8.clip(upper=np.int8(-1))), ("uint8-upper-minus-1", lambda: u8.clip(upper=-1)),
                ("float32-np-float64-big", lambda: f32.clip(np.float64(1e39))), ("float32-np-int64", lambda: f32.clip(np.int64(16777217))),
                ("float32-big", lambda: f32.clip(1e39)), ("float32-int", lambda: f32.clip(16777217)),
                ("float32-np-float64-exact", lambda: f32.clip(np.float64(0.5))), ("float32-np-float64", lambda: f32.clip(np.float64(0.1))),
                ("float32-np-int8", lambda: f32.clip(np.int8(1))), ("float32-np-int32", lambda: f32.clip(np.int32(16777217))),
                ("float32-np-float32", lambda: f32.clip(np.float32(0.1))), ("float32-float", lambda: f32.clip(0.1)),
                ("float32-np-uint64", lambda: f32.clip(np.uint64(3))), ("float64-np-float32", lambda: S([0.0]).clip(np.float32(0.1))),
                ("float32-upper-np-float64", lambda: f32.clip(upper=np.float64(-1e39))),
                ("frame-int8-np-int16", lambda: D({"a": [0]}).astype("int8").clip(np.int16(200)))]:
    t("scalar-" + name, f)

# a 0-d array bound: an array of its dtype, as pandas' where takes it
for name, f in [("int8-uint8", lambda: i8.clip(np.array(200, dtype="uint8"))), ("int8-int16", lambda: i8.clip(np.array(200, dtype="int16"))),
                ("float32-float64", lambda: f32.clip(np.array(1e39))), ("int8-int64", lambda: i8.clip(np.array(5, dtype="int64"))),
                ("int8-float", lambda: i8.clip(np.array(5.5))), ("frame-int8-int64", lambda: D({"a": [0]}).astype("int8").clip(np.array(5))),
                ("frame-kept", lambda: D({"a": [5]}).clip(np.array(2))), ("frame-upper", lambda: D({"a": [0]}).clip(upper=np.array(2))),
                ("frame-missing", lambda: D({"a": [0]}).clip(np.array(np.nan))),
                ("both", lambda: S([0, 5]).clip(np.array(3), np.array(1)))]:
    t("zerodim-" + name, f)

# an array bound: np.where's promotion for integers of another kind or size, the column's dtype for one it holds
for name, f in [("int8-uint8", lambda: i8.clip(np.array([200], dtype="uint8"))),
                ("uint8-int8", lambda: u8.clip(upper=np.array([-1], dtype="int8"))),
                ("frame-int8-uint8", lambda: D({"a": [0]}).astype("int8").clip(np.array([200], dtype="uint8"))),
                ("int8-uint8-fits", lambda: i8.clip(np.array([100], dtype="uint8"))),
                ("int8-int16-fits", lambda: i8.clip(np.array([100], dtype="int16"))),
                ("int8-int16", lambda: i8.clip(np.array([1000], dtype="int16"))),
                ("int8-uint8-series", lambda: i8.clip(S([200]).astype("uint8"))),
                ("uint8-int8-fits", lambda: u8.clip(np.array([5], dtype="int8"))),
                ("uint16-int8", lambda: S([0]).astype("uint16").clip(upper=np.array([-1], dtype="int8"))),
                ("uint32-int64", lambda: S([0]).astype("uint32").clip(upper=np.array([-1], dtype="int64"))),
                ("int64-float32", lambda: S([0]).clip(np.array([1.5], dtype="float32"))),
                ("int8-float32", lambda: i8.clip(np.array([1.5], dtype="float32"))),
                ("int32-float32", lambda: S([0]).astype("int32").clip(np.array([1.5], dtype="float32"))),
                ("int8-list", lambda: i8.clip([200])), ("int8-float64", lambda: i8.clip(np.array([300.0]))),
                ("frame-2d-uint64", lambda: D({"a": [0]}).clip(np.array([[3]], dtype="uint64"))),
                ("frame-2d-uint8", lambda: D({"a": [0]}).clip(np.array([[3]], dtype="uint8"))),
                ("frame-int8-2d-uint8", lambda: D({"a": [0]}).astype("int8").clip(np.array([[3]], dtype="uint8"))),
                ("frame-float32-2d-float64", lambda: D({"a": [0.0]}, dtype="float32").clip(np.array([[0.1]]))),
                ("frame-2d-float", lambda: D({"a": [0]}).clip(np.array([[3.5]])))]:
    t("array-" + name, f)

# repeated labels: the bound lines up when the target's repeated labels are already the sorted join
for name, f in [("series-target", lambda: S([0, 0], index=["a", "a"]).clip(S([1], index=["a"]))),
                ("series-target-two", lambda: S([0, 0, 5], index=["a", "a", "b"]).clip(S([1, 2], index=["b", "a"]))),
                ("series-target-extra", lambda: S([0, 0], index=["a", "a"]).clip(S([1, 2], index=["a", "b"]))),
                ("series-target-missing", lambda: S([0, 0], index=["a", "a"]).clip(S([1], index=["b"]))),
                ("series-same", lambda: S([0, 0], index=["a", "a"]).clip(S([1, 2], index=["a", "a"]))),
                ("series-unsorted", lambda: S([0, 0, 0], index=["b", "a", "a"]).clip(S([1], index=["a"]))),
                ("series-unsorted-two", lambda: S([0, 0, 0], index=["b", "a", "a"]).clip(S([1, 2], index=["a", "b"]))),
                ("series-sorted-two", lambda: S([0, 0, 0], index=["a", "a", "b"]).clip(S([1, 2], index=["a", "b"]))),
                ("series-bound-repeats-other", lambda: S([0, 0], index=["a", "b"]).clip(S([1, 2, 3], index=["c", "c", "a"]))),
                ("series-int-labels", lambda: S([0, 0], index=[1, 1]).clip(S([1.5], index=[1]))),
                ("series-upper-unsorted", lambda: S([0, 0, 0], index=["b", "a", "a"]).clip(upper=S([-1], index=["a"]))),
                ("series-list", lambda: S([0, 0], index=["a", "a"]).clip([1, 2])),
                ("frame-columns-list", lambda: D([[0, 0]], columns=["a", "a"]).clip([1, 2])),
                ("frame-columns-series", lambda: D([[0, 0]], columns=["a", "a"]).clip(S([1], index=["a"]), axis=1)),
                ("frame-rows-series", lambda: D({"x": [0, 0]}, index=["a", "a"]).clip(S([1], index=["a"]), axis=0)),
                ("frame-columns-extra", lambda: D([[0, 0]], columns=["a", "a"]).clip(S([1, 2], index=["a", "b"]), axis=1)),
                ("frame-scalar", lambda: D([[0, 0]], columns=["a", "a"]).clip(1)),
                ("frame-2d", lambda: D([[0, 0]], columns=["a", "a"]).clip(np.array([[1, 2]])))]:
    t("repeated-" + name, f)
