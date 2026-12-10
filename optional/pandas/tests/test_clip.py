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
