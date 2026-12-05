# numpy.asarray / numpy.array of a Series or DataFrame with dtype=, and
# to_numpy(dtype=) of str, object and category columns: numpy's casts (a
# str or object value converted as numpy converts it, numpy's errors), and
# whether the result is pandas' read-only view or a new writable array.
import warnings

import numpy as np
import pandas as pd
from _cases import case

warnings.simplefilter("ignore", RuntimeWarning)


def show(a):
    return (type(a).__name__, str(a.dtype), a.shape, a.tolist(), a.flags.writeable)


SERIES = [("int", lambda: pd.Series([1, 2, 3])), ("float", lambda: pd.Series([1.5, np.nan])),
          ("bool", lambda: pd.Series([True, False])), ("int32", lambda: pd.Series([1, 2]).astype("int32")),
          ("str-num", lambda: pd.Series(["1.5", "2"])), ("str", lambda: pd.Series(["a", "b"])),
          ("str-missing", lambda: pd.Series(["1", None])), ("object", lambda: pd.Series([1, "a"], dtype=object)),
          ("object-num", lambda: pd.Series([1, 2.5], dtype=object)),
          ("object-none", lambda: pd.Series([1, None], dtype=object)), ("empty", lambda: pd.Series([], dtype=float)),
          ("category", lambda: pd.Series([1, 2, 1], dtype="category"))]
for name, mk in SERIES:
    for dt in [float, "float64", "int64", int, bool, "float32", np.int32]:
        case("series-%s.asarray-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: show(np.asarray(mk(), dtype=dt)))
    case("series-%s.array-float" % name, lambda mk=mk: show(np.array(mk(), dtype=float)))
    case("series-%s.to_numpy-float" % name, lambda mk=mk: show(mk().to_numpy(dtype=float)))
    case("series-%s.to_numpy-int64" % name, lambda mk=mk: show(mk().to_numpy(dtype="int64")))

FRAMES = [("int-int", lambda: pd.DataFrame({"a": [1, 2], "b": [3, 4]})),
          ("int-float", lambda: pd.DataFrame({"a": [1, 2], "b": [1.5, np.nan]})),
          ("int-bool", lambda: pd.DataFrame({"a": [1, 2], "b": [True, False]})),
          ("int-str", lambda: pd.DataFrame({"a": [1, 2], "b": ["x", "y"]})),
          ("int-str-num", lambda: pd.DataFrame({"a": [1, 2], "b": ["3", "4"]})),
          ("no-columns", lambda: pd.DataFrame(index=[0, 1])), ("empty", lambda: pd.DataFrame({"a": []}, dtype=float))]
for name, mk in FRAMES:
    for dt in [float, "int64", bool, "float32"]:
        case("frame-%s.asarray-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: show(np.asarray(mk(), dtype=dt)))
    case("frame-%s.array-float" % name, lambda mk=mk: show(np.array(mk(), dtype=float)))
    case("frame-%s.to_numpy-float" % name, lambda mk=mk: show(mk().to_numpy(dtype=float)))

# (a column of a frame, as seaborn and the course labs take it)
df = pd.DataFrame({"x": [1, 2, 3], "y": [0.5, np.nan, 2.5], "g": ["a", "b", "a"]})
case("column.asarray-float", lambda: show(np.asarray(df["x"], dtype=float)))
case("column-missing.asarray-float", lambda: show(np.asarray(df["y"], dtype=float).ravel()))
case("columns.asarray-float", lambda: show(np.asarray(df[["x", "y"]], dtype=float)))
case("str-column.asarray-float", lambda: show(np.asarray(df["g"], dtype=float)))
case("to_numeric.asarray-float", lambda: show(np.asarray(pd.to_numeric(pd.Series(["1", "2.5"])), dtype=float)))
case("asarray-float-write", lambda: (lambda s: (lambda a: (a.__setitem__(0, 9.0), s.tolist())[1])(np.asarray(s, dtype=float)))(pd.Series([1, 2])))
case("array-copy-int64", lambda: show(np.array(pd.Series([1, 2]), dtype="int64")))
case("frame-array-copy-int64", lambda: show(np.array(pd.DataFrame({"a": [1, 2]}), dtype="int64")))
case("series.__array__-copy-false-cast", lambda: show(pd.Series([1, 2]).__array__(np.dtype(float), copy=False)))
case("series.__array__-copy-false-same", lambda: show(pd.Series([1, 2]).__array__(np.dtype("int64"), copy=False)))
case("frame.__array__-copy-false-cast", lambda: show(pd.DataFrame({"a": [1, 2]}).__array__(np.dtype(float), copy=False)))
# (refused before numpy had object arrays and NaN casts: numpy's results now, as pandas')
case("reshape.to_numpy-nan-to-int", lambda: pd.Series([1.5, np.nan]).to_numpy(dtype="int64"))
case("reshape.frame-to_numpy-str-to-float", lambda: pd.DataFrame({"a": [1, 2], "s": ["x", "y"]}).to_numpy(dtype=float))
case("reshape.to_numpy-str-to-float", lambda: pd.Series(["1.5"]).to_numpy(dtype=float))
