# numpy.asarray / numpy.array of a Series or DataFrame with dtype=, and
# to_numpy(dtype=) of str, object and category columns: numpy's casts (a
# str or object value converted as numpy converts it, numpy's errors), and
# whether the result is pandas' read-only view or a new writable array.
import warnings

import numpy as np
import pandas as pd
from _cases import case



def show(a):
    return (type(a).__name__, str(a.dtype), a.shape, a.tolist(), a.flags.writeable)


def warned(f):
    """f's result as show gives it, and the classes of the warnings it gave."""
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        a = f()
    return show(a), sorted({type(x.message).__name__ for x in w})


SERIES = [("int", lambda: pd.Series([1, 2, 3])), ("float", lambda: pd.Series([1.5, np.nan])),
          ("bool", lambda: pd.Series([True, False])), ("int32", lambda: pd.Series([1, 2]).astype("int32")),
          ("str-num", lambda: pd.Series(["1.5", "2"])), ("str", lambda: pd.Series(["a", "b"])),
          ("str-missing", lambda: pd.Series(["1", None])), ("object", lambda: pd.Series([1, "a"], dtype=object)),
          ("object-num", lambda: pd.Series([1, 2.5], dtype=object)),
          ("object-none", lambda: pd.Series([1, None], dtype=object)), ("empty", lambda: pd.Series([], dtype=float)),
          ("category", lambda: pd.Series([1, 2, 1], dtype="category"))]
for name, mk in SERIES:
    for dt in [float, "float64", "int64", int, bool, "float32", np.int32]:
        case("series-%s.asarray-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: warned(lambda: np.asarray(mk(), dtype=dt)))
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
        case("frame-%s.asarray-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: warned(lambda: np.asarray(mk(), dtype=dt)))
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
case("reshape.to_numpy-nan-to-int", lambda: warned(lambda: pd.Series([1.5, np.nan]).to_numpy(dtype="int64")))
case("reshape.frame-to_numpy-str-to-float", lambda: pd.DataFrame({"a": [1, 2], "s": ["x", "y"]}).to_numpy(dtype=float))
case("reshape.to_numpy-str-to-float", lambda: pd.Series(["1.5"]).to_numpy(dtype=float))

# (a frame of mixed column dtypes: pandas interleaves them in their common dtype first, object when a column is str or
# object or bool is mixed with numbers, so numpy's checked casts apply: no silent wrap of a column's own cast)
MIXED = [("int128-str", lambda: pd.DataFrame({"a": [128], "b": ["1"]})),
         ("int300-str", lambda: pd.DataFrame({"a": [300], "b": ["1"]})),
         ("intbig-float", lambda: pd.DataFrame({"a": [2147483649, 17], "b": [1.5, 0.0]})),
         ("int-bool", lambda: pd.DataFrame({"a": [1, 200], "b": [True, False]})),
         ("float-bool", lambda: pd.DataFrame({"a": [1.5, np.nan], "b": [True, False]})),
         ("int32-int64", lambda: pd.DataFrame({"a": pd.Series([1, 2]).astype("int32"), "b": [3, 2 ** 40]})),
         ("float32-int", lambda: pd.DataFrame({"a": pd.Series([1.5, 2.5]).astype("float32"), "b": [3, 4]})),
         ("uint8-int8", lambda: pd.DataFrame({"a": pd.Series([200, 1]).astype("uint8"), "b": pd.Series([-1, 5]).astype("int8")})),
         ("str-object", lambda: pd.DataFrame({"a": ["1", "2"], "b": pd.Series([3, None], dtype=object)})),
         ("category-category", lambda: pd.DataFrame({"a": pd.Series([1, 2], dtype="category"), "b": pd.Series([1, 2], dtype="category")})),
         ("int-int", lambda: pd.DataFrame({"a": [128, 1], "b": [3, 4]})),
         ("no-rows", lambda: pd.DataFrame({"a": pd.Series([], dtype="int64"), "b": pd.Series([], dtype=float)})),
         ("no-columns", lambda: pd.DataFrame(index=[0, 1]))]
for name, mk in MIXED:
    for dt in ["int8", "uint8", "int64", "float64", "float32", bool]:
        case("mixed-%s.asarray-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: warned(lambda: np.asarray(mk(), dtype=dt)))
    for dt in ["float64", "int64"]:
        case("mixed-%s.array-copy-false-%s" % (name, dt), lambda mk=mk, dt=dt: warned(lambda: np.array(mk(), dtype=dt, copy=False)))
# (a category column through its categories' values: float64 with NaN where values are missing, then numpy's cast)
CATS = [("int-missing", lambda: pd.Series([1, 2, None], dtype="category")), ("int", lambda: pd.Series([1, 300], dtype="category")),
        ("float-missing", lambda: pd.Series([1.5, None]).astype("category")), ("str", lambda: pd.Series(["1", "x"], dtype="category")),
        ("all-missing", lambda: pd.Series([None, None], dtype="category")), ("int-series", lambda: pd.Series([1, 2])),
        ("empty-int", lambda: pd.Series([], dtype="int64"))]
for name, mk in CATS:
    for dt in ["int8", "uint8", "int64", "float64", bool]:
        case("category-%s.asarray-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: warned(lambda: np.asarray(mk(), dtype=dt)))
        case("category-%s.to_numpy-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: warned(lambda: mk().to_numpy(dtype=dt)))
    for dt in ["float64", "int8"]:
        case("category-%s.array-copy-false-%s" % (name, dt), lambda mk=mk, dt=dt: warned(lambda: np.array(mk(), dtype=dt, copy=False)))
# (category columns among others: a category column brings its categories' dtype to the interleave, float64 for one of
# only missing values; one category dtype in every column interleaves as object. A frame of one category column alone
# is pandas' view of its values, which Sagebrush doesn't give while numpy.asarray drops copy= (#4101): not here)
C = lambda v: pd.Series(v, dtype="category")
CATFRAMES = [("int-category", lambda: pd.DataFrame({"a": [3, 4], "b": C([1, 2])})),
             ("int-category-missing", lambda: pd.DataFrame({"a": [3, 4], "b": C([1, None])})),
             ("float-category-missing", lambda: pd.DataFrame({"a": [3.5, 4.0], "b": C([1, None])})),
             ("bool-category", lambda: pd.DataFrame({"a": [True, False], "b": C([1, 2])})),
             ("str-category", lambda: pd.DataFrame({"a": ["1", "2"], "b": C([1, 2])})),
             ("int-float-category", lambda: pd.DataFrame({"a": [3, 4], "b": pd.Series([1.5, None]).astype("category")})),
             ("int-str-category", lambda: pd.DataFrame({"a": [3, 4], "b": C(["1", "2"])})),
             ("int-no-categories", lambda: pd.DataFrame({"a": [3, 4], "b": C([None, None])})),
             ("same-categories", lambda: pd.DataFrame({"a": C([1, 2]), "b": C([1, 2])})),
             ("same-categories-missing", lambda: pd.DataFrame({"a": C([1, None]), "b": C([1, None])})),
             ("other-categories", lambda: pd.DataFrame({"a": C([1, 2]), "b": C([3, 4])})),
             ("other-categories-missing", lambda: pd.DataFrame({"a": C([1, None]), "b": C([3, 4])})),
             ("empty-int-category", lambda: pd.DataFrame({"a": pd.Series([], dtype="int64"), "b": C([])})),
             ("empty-bool-int", lambda: pd.DataFrame({"a": pd.Series([], dtype="bool"), "b": pd.Series([], dtype="int64")})),
             ("empty-str-int", lambda: pd.DataFrame({"a": pd.Series([], dtype="str"), "b": pd.Series([], dtype="int64")})),
             ("empty-float-int", lambda: pd.DataFrame({"a": pd.Series([], dtype="float64"), "b": pd.Series([], dtype="int64")})),
             ("empty-category", lambda: pd.DataFrame({"a": C([])}))]
for name, mk in CATFRAMES:
    for dt in ["int8", "int64", "float64", bool]:
        case("catframe-%s.asarray-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: warned(lambda: np.asarray(mk(), dtype=dt)))
    for dt in ["int64", "float64"]:
        case("catframe-%s.array-copy-false-%s" % (name, dt), lambda mk=mk, dt=dt: warned(lambda: np.array(mk(), dtype=dt, copy=False)))
# (bool categories in the interleave: NaN cast to bool is True; to_numpy's view is of one block only: numpy columns of
# one dtype or a single column, not two str or category columns)
MORE = [("bool-category-bool", lambda: pd.DataFrame({"a": C([True, False]), "b": [True, False]})),
        ("bool-category-missing-bool", lambda: pd.DataFrame({"a": C([True, None]), "b": [True, False]})),
        ("bool-category-int", lambda: pd.DataFrame({"a": C([True, False]), "b": [1, 2]})),
        ("same-categories", lambda: pd.DataFrame({"a": C([1, 2]), "b": C([1, 2])})),
        ("two-str", lambda: pd.DataFrame({"a": ["1"], "b": ["2"]})),
        ("one-str", lambda: pd.DataFrame({"a": ["1", "2"]})),
        ("int-int", lambda: pd.DataFrame({"a": [1, 2], "b": [3, 4]})),
        ("two-object-added", lambda: (lambda d: (d.__setitem__("b", pd.Series([3, 4], dtype=object)), d)[1])(pd.DataFrame({"a": [1, 2]}, dtype=object)))]
# (to_numpy with an explicit na_value, NaN too: a new, writable array)
case("to_numpy-na_value-zero", lambda: warned(lambda: pd.DataFrame({"a": [1.5, 2.5], "b": [3.5, None]}).to_numpy(dtype="float32", na_value=0)))
for name, mk in MORE:
    for dt in ["int64", "float64", "float32", bool]:
        case("more-%s.asarray-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: warned(lambda: np.asarray(mk(), dtype=dt)))
        case("more-%s.to_numpy-%s" % (name, getattr(dt, "__name__", dt)), lambda mk=mk, dt=dt: warned(lambda: mk().to_numpy(dtype=dt)))
    # (an object frame built column by column is several blocks in pandas, whose copy=False message is pandas' own
    # one line; Sagebrush doesn't track blocks and gives numpy's: the same ValueError, not compared here)
    for cp in ([True] if name == "two-object-added" else [True, False]):
        case("more-%s.array-copy-%s" % (name, cp), lambda mk=mk, cp=cp: warned(lambda: np.array(mk(), dtype="float64", copy=cp)))
# (to_numpy(dtype=, na_value=) of a numeric frame: pandas casts, then fills what is NaN in the result; str, object and
# category columns with na_value are refused, in test_unsupported. With any na_value the result is a writable copy:
# pandas' is sometimes still its view (na_value NaN), a flag-only difference not compared here, #4103)
FILL = [("float-nan", lambda: pd.DataFrame({"a": [1.5, np.nan], "b": [2.5, 3.5]})),
        ("int-float-nan", lambda: pd.DataFrame({"a": [1, 2], "b": [2.5, np.nan]}))]
for name, mk in FILL:
    for dt in ["float32", "float64", bool]:
        for nv in [0, -1.5]:
            case("fill-%s.to_numpy-%s-na_value-%r" % (name, getattr(dt, "__name__", dt), nv),
                 lambda mk=mk, dt=dt, nv=nv: warned(lambda: mk().to_numpy(dtype=dt, na_value=nv)))


def valued(f):
    """f's result without its writeable flag, and its warnings: with na_value Sagebrush gives a writable copy where
    pandas sometimes keeps its view (#4103)."""
    (kind, dt, shape, vals, _), w = warned(f)
    return (kind, dt, shape, vals), w


# (to_numpy(dtype=, na_value=) in pandas' order: str and object columns fill first, then numpy's checked cast; category
# columns and numeric ones whose values can't hold na_value cast first, then na_value is set (checked); a frame's
# NaN left in the result is filled last)
C2 = lambda v: pd.Series(v, dtype="category")
NV = [("str", lambda: pd.Series(["1", None])), ("str-nan-text", lambda: pd.Series(["1", "nan"])), ("category", lambda: C2([1, None])),
      ("category-big", lambda: C2([2147483649, None])), ("object", lambda: pd.Series([1, None], dtype=object)),
      ("object-str", lambda: pd.Series(["1", None], dtype=object)), ("float", lambda: pd.Series([1.5, np.nan]))]
for name, mk in NV:
    for dt in ["int8", "float64", bool]:
        for nv in [0, np.nan, None, 300, "7"]:
            case("nv-series-%s.%s-%r" % (name, getattr(dt, "__name__", dt), nv), lambda mk=mk, dt=dt, nv=nv: valued(lambda: mk().to_numpy(dtype=dt, na_value=nv)))
            case("nv-frame-%s.%s-%r" % (name, getattr(dt, "__name__", dt), nv), lambda mk=mk, dt=dt, nv=nv: valued(lambda: pd.DataFrame({"a": mk()}).to_numpy(dtype=dt, na_value=nv)))
for dt in ["int8", "float32", bool]:
    for nv in [0, None, "7"]:
        case("nv-frame-mixed.%s-%r" % (getattr(dt, "__name__", dt), nv), lambda dt=dt, nv=nv: valued(lambda: pd.DataFrame(
            {"a": ["1", "nan"], "b": pd.Series([3, None], dtype=object), "c": C2([1, None]), "d": [1.5, np.nan]}).to_numpy(dtype=dt, na_value=nv)))
case("nv-frame-object-str-nan.float32-0", lambda: valued(lambda: pd.DataFrame({"a": ["1", "nan"], "b": ["3", "nan"]}, dtype=object).to_numpy(dtype="float32", na_value=0)))
case("reshape.frame-to_numpy-nan-to-int", lambda: valued(lambda: pd.DataFrame({"a": [1.5, np.nan]}).to_numpy(dtype="int64", na_value=0)))
# (na_value as numpy's assignment converts it: a NumPy scalar by numpy's cast, unchecked; a category column converts it
# even with no value missing, so an invalid one raises; a frame's NaN-free float result leaves it unconverted)
for nv in [np.float32(-1.5), np.float64(np.nan), np.int64(300), "bad", -1.5, 300]:
    for dt in ["uint8", "int8", "float64"]:
        case("nv-assign-category-big.%s-%r" % (dt, nv), lambda dt=dt, nv=nv: valued(lambda: pd.DataFrame(
            {"a": C2([9007199254740991, None])}).to_numpy(dtype=dt, na_value=nv)))
        case("nv-assign-category-complete.%s-%r" % (dt, nv), lambda dt=dt, nv=nv: valued(lambda: C2([1, 2]).to_numpy(dtype=dt, na_value=nv)))
        case("nv-assign-float-complete.%s-%r" % (dt, nv), lambda dt=dt, nv=nv: valued(lambda: pd.DataFrame({"a": [1.5, 2.5]}).to_numpy(dtype=dt, na_value=nv)))
# (a NumPy-scalar na_value on an object or str column, filled first: cast as numpy casts it in an object array,
# unchecked into an unsigned or float dtype, checked into a signed one)
for mk_name, mk in [("object", lambda: pd.Series([1, None], dtype=object)), ("str", lambda: pd.Series(["1", None]))]:
    for nv in [np.float32(-1.5), np.float64(300.0), np.int64(-1), np.float32("nan")]:
        for dt in ["uint8", "int8", "float32", bool]:
            case("nv-scalar-%s.%s-%r" % (mk_name, getattr(dt, "__name__", dt), nv), lambda mk=mk, dt=dt, nv=nv: valued(lambda: mk().to_numpy(dtype=dt, na_value=nv)))
# (to_numpy(dtype=str, na_value=): master's path, the missing values filled, then the export)
for mk_name, mk in [("str", lambda: pd.Series(["abc", None])), ("str-complete", lambda: pd.Series(["abc", "d"])),
                    ("frame-str", lambda: pd.DataFrame({"a": ["abc", None], "b": ["x", "y"]}))]:
    for nv in ["", "NA", "-"]:
        case("nv-str-%s.%r" % (mk_name, nv), lambda mk=mk, nv=nv: (lambda a: (str(a.dtype), a.tolist()))(mk().to_numpy(dtype=str, na_value=nv)))
# (a NumPy integer na_value through its exact int, a uint64 past 2**53 too; into a signed dtype the fill keeps its place
# among the values, so the first bad element raises first)
for nv in [np.uint64(2 ** 53 + 1), np.uint64(2 ** 64 - 1), np.uint64(300), np.int64(-1)]:
    for dt in ["float32", "float64", bool, "uint8"]:
        case("nv-u64-object.%s-%r" % (getattr(dt, "__name__", dt), nv), lambda dt=dt, nv=nv: valued(lambda: pd.Series([0.0, None], dtype=object).to_numpy(dtype=dt, na_value=nv)))
        case("nv-u64-category.%s-%r" % (getattr(dt, "__name__", dt), nv), lambda dt=dt, nv=nv: valued(lambda: pd.Series([1, None], dtype="category").to_numpy(dtype=dt, na_value=nv)))
case("nv-order-object.int8-300", lambda: valued(lambda: pd.Series([None, "bad"], dtype=object).to_numpy(dtype="int8", na_value=np.float64(300))))
case("nv-order-object.int8-bad-first", lambda: valued(lambda: pd.Series(["bad", None], dtype=object).to_numpy(dtype="int8", na_value=np.float64(300))))
# (a NumPy integer fill past 2**53 into float32 rounded once from the exact int, as numpy's cast, half to even)
for v in [2 ** 60 + 2 ** 36 + 1, 2 ** 60 + 2 ** 36, 2 ** 60 + 3 * 2 ** 36, 2 ** 64 - 1, 2 ** 54 + 2 ** 30 + 1, 2 ** 24 + 1]:
    for ty in [np.uint64, np.int64]:
        if ty is np.int64 and v >= 2 ** 63:
            continue
        case("nv-float32-round.category-%s-%d" % (ty.__name__, v), lambda v=v, ty=ty: valued(lambda: pd.Series([1, None], dtype="category").to_numpy(dtype="float32", na_value=ty(v))))
        case("nv-float32-round.float-%s-%d" % (ty.__name__, v), lambda v=v, ty=ty: valued(lambda: pd.Series([1.5, np.nan]).to_numpy(dtype="float32", na_value=ty(v))))
# (into a float32 column, a NumPy integer is set after the cast, rounded once: into float32, float64 or no dtype; the
# same-dtype result is pandas' read-only array, whatever na_value is)
F32 = lambda: pd.Series([1.5, np.nan], dtype="float32")
F32F = lambda: pd.DataFrame({"a": pd.Series([1.5, np.nan], dtype="float32"), "b": pd.Series([np.nan, 2.5], dtype="float32")})
for v in [np.uint64(2 ** 60 + 2 ** 36 + 1), np.int64(-(2 ** 60 + 2 ** 36 + 1)), np.uint64(2 ** 64 - 1), np.int64(2 ** 53 + 1),
          np.uint64(2 ** 24 + 1), np.int64(3), 2 ** 24 + 1, 2 ** 60 + 2 ** 36 + 1]:
    for cp in [False, True]:
        k = "%s-%d-%s" % (type(v).__name__, v, cp)
        case("nv-f32col.series-float32-" + k, lambda v=v, cp=cp: warned(lambda: F32().to_numpy(dtype="float32", na_value=v, copy=cp)))
        case("nv-f32col.series-none-" + k, lambda v=v, cp=cp: warned(lambda: F32().to_numpy(na_value=v, copy=cp)))
        case("nv-f32col.series-float64-" + k, lambda v=v, cp=cp: valued(lambda: F32().to_numpy(dtype="float64", na_value=v, copy=cp)))
        case("nv-f32col.frame-none-" + k, lambda v=v, cp=cp: warned(lambda: F32F().to_numpy(na_value=v, copy=cp)))
        case("nv-f32col.frame-float32-" + k, lambda v=v, cp=cp: warned(lambda: F32F().to_numpy(dtype="float32", na_value=v, copy=cp)))
# (read-only as pandas': a numeric Series' same-dtype to_numpy with any na_value; a frame's with NaN as na_value only
# when its columns are float)
RO = [("float32", lambda: pd.Series([1.5, np.nan], dtype="float32")), ("float64", lambda: pd.Series([1.5, np.nan])),
      ("int64", lambda: pd.Series([1, 2])), ("bool", lambda: pd.Series([True, False])),
      ("frame-col", lambda: pd.DataFrame({"a": [1.5, np.nan], "b": [2.5, 3.5]})["a"])]
for name, mk in RO:
    for nv in [np.uint64(1), 1, 1.0, np.nan, np.float32(2.5), None]:
        case("nv-readonly.series-%s-%r" % (name, nv), lambda mk=mk, nv=nv: warned(lambda: mk().to_numpy(dtype=mk().dtype, na_value=nv)))
ROF = [("float", lambda: pd.DataFrame({"a": [1.5, np.nan], "b": [np.nan, 2.5]})), ("int", lambda: pd.DataFrame({"a": [1, 2], "b": [3, 4]})),
       ("bool", lambda: pd.DataFrame({"a": [True, False]})), ("float32", F32F)]
for name, mk in ROF:
    for dt in [None, "float64"]:
        for nv in [np.nan, np.float64("nan"), 1.0]:
            case("nv-readonly.frame-%s-%s-%r" % (name, dt, nv), lambda mk=mk, dt=dt, nv=nv: warned(lambda: mk().to_numpy(dtype=dt, na_value=nv)))


def values_only(f):
    """f's result without its flag and warnings (pandas warns of an overflow in a cast it makes along the way, which
    Sagebrush doesn't yet, #4103)."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        a = f()
    return show(a)[:4]


# (a NumPy number into a float32 column is set after the cast, rounded once from its value: np.float64(1e40) into a
# float64 target stays 1e40; float and integer frame columns of more than one dtype are interleaved, then filled)
MIX = [("f32-f64", ("float32", "float64")), ("f64-f32", ("float64", "float32")), ("f32-i64", ("float32", "int64")),
       ("f64-i64", ("float64", "int64")), ("f32-f32", ("float32", "float32"))]
for v in [np.float64(1e40), np.float64(0.1), 0.1, 1e40, -1e300, np.float64(3.4028235677973366e38), np.uint64(2 ** 24 + 1),
          2 ** 24 + 1, np.float32(0.1)]:
    for td in [None, "float32", "float64"]:
        case("nv-numpy-f32col.series-%s-%r" % (td, v), lambda v=v, td=td: values_only(lambda: pd.Series([1.5, np.nan], dtype="float32").to_numpy(dtype=td, na_value=v)))
        for name, (d1, d2) in MIX:
            mk = lambda d1=d1, d2=d2: pd.DataFrame({"a": pd.Series([1.5, np.nan], dtype=d1), "b": pd.Series([np.nan, 2.5] if d2[0] == "f" else [1, 2], dtype=d2)})
            case("nv-mixed-frame.%s-%s-%r" % (name, td, v), lambda mk=mk, v=v, td=td: values_only(lambda: mk().to_numpy(dtype=td, na_value=v)))

# (a NumPy number into a float32 Series' integer or bool target: pandas fills first where the column holds it (its float32
# value equal to it as numpy compares them), else it casts first and sets the number, as numpy casts it (pandas' result is
# then read-only, a flag-only difference not compared here); #4103)
for v in [np.uint64(2 ** 24 + 1), np.int64(2 ** 53 + 1), np.int32(2 ** 24 + 1), np.uint64(2 ** 64 - 1), np.uint64(2 ** 63),
          np.float64(0.1), np.float64(300.5), np.float64(np.nan), np.int64(3), 2 ** 24 + 1]:
    for dt in ["int64", "int32", "int8", "uint8", "uint32", bool]:
        case("nv-f32col-int.%s-%r" % (getattr(dt, "__name__", dt), v), lambda v=v, dt=dt: valued(lambda: F32().to_numpy(dtype=dt, na_value=v)))
# (past 2**53 only into a narrower target: Sagebrush's numpy has no int64 values beyond 2**53 yet)
for v in [np.uint64(2 ** 60 + 2 ** 36 + 1), np.int64(-(2 ** 60 + 2 ** 36 + 1))]:
    for dt in ["int32", "int8", "uint8", "uint32", bool]:
        case("nv-f32col-int.%s-%r" % (getattr(dt, "__name__", dt), v), lambda v=v, dt=dt: valued(lambda: F32().to_numpy(dtype=dt, na_value=v)))
# (an integer past int64 into a float Series: filled as numpy assigns it, rounded once; #4103)
for v in [np.uint64(2 ** 64 - 1), np.uint64(2 ** 63), np.uint64(2 ** 63 + 2 ** 40 + 1), 2 ** 64 - 1]:
    for mk_name, mk in [("float64", lambda: pd.Series([1.5, np.nan])), ("float32", F32)]:
        for dt in [None, "float64", "float32", "int8", bool]:
            case("nv-past-int64.%s-%s-%r" % (mk_name, getattr(dt, "__name__", dt), v), lambda mk=mk, v=v, dt=dt: warned(lambda: mk().to_numpy(dtype=dt, na_value=v)))
# (a frame without columns, without a dtype: pandas' writable float64 array of shape (rows, 0); #4103)
for name, mk in [("rows", lambda: pd.DataFrame(index=[0, 1])), ("none", lambda: pd.DataFrame()), ("str-index", lambda: pd.DataFrame(index=["a"]))]:
    case("no-columns-%s.asarray" % name, lambda mk=mk: show(np.asarray(mk())))
    case("no-columns-%s.array" % name, lambda mk=mk: show(np.array(mk())))
    case("no-columns-%s.array-copy-false" % name, lambda mk=mk: show(np.array(mk(), copy=False)))
    case("no-columns-%s.values" % name, lambda mk=mk: show(mk().values))
    case("no-columns-%s.to_numpy" % name, lambda mk=mk: show(mk().to_numpy()))
    case("no-columns-%s.to_numpy-copy" % name, lambda mk=mk: show(mk().to_numpy(copy=True)))
    case("no-columns-%s.to_numpy-na_value" % name, lambda mk=mk: show(mk().to_numpy(na_value=0)))


def counted(f):
    """f's values, and each warning it gave, in order (a repeated warning counts)."""
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        a = f()
    return show(a)[:4], [type(x.message).__name__ for x in w]


# (a Python integer past int64 into a float32 column: through float64, then rounded again to float32, so a value just
# past a float32 midpoint lands on the even side; #8266)
for v in [2 ** 63 + 2 ** 39 + 1, 2 ** 63 + 2 ** 39, 2 ** 63 + 3 * 2 ** 39 + 1, 2 ** 64 - 2 ** 39 - 1]:
    for dt in [None, "float64", "float32", bool]:
        case("nv-past-int64-midpoint.series-%s-%d" % (dt, v), lambda v=v, dt=dt: valued(lambda: F32().to_numpy(dtype=dt, na_value=v)))
        case("nv-past-int64-midpoint.frame-%s-%d" % (dt, v), lambda v=v, dt=dt: valued(lambda: pd.DataFrame({"a": F32()}).to_numpy(dtype=dt, na_value=v)))
# (a NaN na_value into a float32 Series' integer target is filled first: the NaN cast warns once; #8266)
for v in [np.float64(np.nan), np.float32(np.nan), np.uint64(2 ** 24 + 1), np.float64(300.5)]:
    for dt in ["int32", "int8", "uint8", "int64", bool]:
        case("nv-f32col-warnings.%s-%r" % (getattr(dt, "__name__", dt), v), lambda v=v, dt=dt: counted(lambda: F32().to_numpy(dtype=dt, na_value=v)))
