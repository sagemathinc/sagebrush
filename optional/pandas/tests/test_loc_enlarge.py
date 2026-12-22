# .loc as pandas 3.1: a new row label (setting with enlargement) casts each column as pandas does, with its
# Pandas4Warning where the column's dtype can't hold the value (a frame's bool column with an int becomes int64, a
# Series' object; an empty column keeps its dtype where it holds the value, a smaller integer where the value fits, a
# float32 NaN or a smaller numpy integer by pandas' own rules); a new row with a column key, ":" too, is a row of
# missing values whose cells are then set as setting does (pandas' TypeError for True into a number column); a
# NaN slice bound absent from a monotonic numeric index sorts after every number (so it selects nothing from an
# increasing index, and setting through it changes nothing), an object or str index refuses a number it lacks, and []
# on an integer index refuses a float bound; a number looks up the interval that holds it in qcut's IntervalIndex.
import warnings

import numpy as np
import pandas as pd
from _cases import case

S, D, N = pd.Series, pd.DataFrame, np.nan


def recorded(fn):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r = fn()
    return r, ["%s: %s" % (x.category.__name__, x.message) for x in w]


def frame(d):
    return [(str(k), str(c.dtype), c.tolist()) for k, c in d.items()] + [d.index.tolist()]


# --- setting with enlargement ------------------------------------------------------------------------------------------
def fr(data, value, label=9):
    d = D(data)
    d.loc[label] = value
    return frame(d)


def se(data, value, dtype=None, label=9):
    s = S(data, dtype=dtype)
    s.loc[label] = value
    return (str(s.dtype), s.tolist(), s.index.tolist())


case("bool-row-int", lambda: recorded(lambda: fr({"x": [True]}, [2])))
case("bool-row-int-dtype", lambda: recorded(lambda: (lambda d: (d.loc.__setitem__(1, [2]), str(d["x"].dtype), d["x"].tolist())[1:])(D({"x": [True]}))))

columns = {"bool": [True, False], "int": [1, 2], "float": [1.5, 2.5], "str": ["a", "b"], "obj": [1, "a"],
           "f32": np.array([1.5, 2.5], dtype="float32")}
values = [True, 0, 2, -1, 2.5, 1.0, "a", None, N, np.int64(2), np.float64(2.0), np.bool_(True), np.float32(1.5)]
for cname, cvals in columns.items():
    for v in values:
        case("frame-%s-%r" % (cname, v), lambda cvals=cvals, v=v: recorded(lambda: fr({"x": cvals}, [v])))
        case("frame2-%s-%r" % (cname, v), lambda cvals=cvals, v=v: recorded(lambda: fr({"x": cvals, "y": [1, 2]}, [v, 3])))
        case("scalar-%s-%r" % (cname, v), lambda cvals=cvals, v=v: recorded(lambda: fr({"x": cvals}, v)))
        case("series-%s-%r" % (cname, v), lambda cvals=cvals, v=v: recorded(lambda: se(cvals, v)))

f32 = np.array([1.5], dtype="float32")
case("f32-close", lambda: recorded(lambda: fr({"x": f32}, [0.1])))
case("f32-far", lambda: recorded(lambda: fr({"x": f32}, [2 ** 24 + 1])))
case("f32-huge", lambda: recorded(lambda: fr({"x": f32}, [1e300])))
case("series-f32-close", lambda: recorded(lambda: se(f32, 0.1)))
case("series-f32-far", lambda: recorded(lambda: se(f32, 2 ** 24 + 1)))
case("row-float-cast", lambda: recorded(lambda: fr({"b": [True], "i": [1]}, [1, 2.5])))
case("row-object", lambda: recorded(lambda: fr({"b": [True], "i": [1]}, [True, 2])))
case("row-ints", lambda: recorded(lambda: fr({"b": [True], "i": [1]}, [1, 2])))
case("row-float-int", lambda: recorded(lambda: fr({"b": [True], "i": [1]}, [2.5, 2])))
case("row-str-none", lambda: recorded(lambda: fr({"s": ["x"], "i": [1]}, ["a", None])))
case("row-nones", lambda: recorded(lambda: fr({"s": ["x"], "i": [1]}, [None, None])))
case("row-none-number", lambda: recorded(lambda: fr({"b": [True], "f": [1.5]}, [None, 1])))
case("row-bool-none", lambda: recorded(lambda: fr({"b": [True], "c": [False]}, [True, None])))
case("row-tuple", lambda: recorded(lambda: fr({"b": [True]}, (2,))))
case("row-array", lambda: recorded(lambda: fr({"b": [True]}, np.array([2]))))
case("row-series", lambda: recorded(lambda: fr({"b": [True], "c": [1.5]}, S([2], index=["b"]))))
case("row-dict", lambda: recorded(lambda: fr({"b": [True], "c": [1]}, {"b": 2})))
case("row-length", lambda: fr({"b": [True]}, [1, 2]))
case("empty-frame", lambda: recorded(lambda: fr({"x": S([], dtype="bool")}, [2])))
case("empty-frame-object", lambda: recorded(lambda: (lambda d: (d.loc.__setitem__(0, [1]), frame(d))[1])(D(columns=["x"]))))
case("no-columns", lambda: recorded(lambda: (lambda d: (d.loc.__setitem__(5, [1, 2]), d.shape, d.index.tolist())[1:])(D(index=[0]))))
case("empty-series-bool", lambda: recorded(lambda: se([], 2, dtype=bool)))
case("empty-series-float", lambda: recorded(lambda: se([], 2, dtype="float64")))
case("existing-label", lambda: fr({"b": [True]}, [2], label=0))
case("series-existing-label", lambda: se([True], 2, label=0))
case("datetime-int", lambda: recorded(lambda: fr({"t": pd.to_datetime(["2020-01-01"])}, [2])))
case("datetime-none", lambda: recorded(lambda: fr({"t": pd.to_datetime(["2020-01-01"])}, [None])))
case("datetime-time", lambda: recorded(lambda: fr({"t": pd.to_datetime(["2020-01-01"])}, [pd.Timestamp("2021-01-01")])))
case("series-int-nan", lambda: recorded(lambda: se([1, 2], N)))
case("series-str-none", lambda: recorded(lambda: se(["a"], None)))
case("series-bool-bool", lambda: recorded(lambda: se([True], False)))
case("named-index", lambda: recorded(lambda: (lambda d: (d.loc.__setitem__("z", [1.5]), d.index.name, d.index.tolist())[1:])(
    D({"x": [1]}, index=pd.Index(["y"], name="n")))))

# --- NaN as a label slice bound ----------------------------------------------------------------------------------------
for idx in (None, [0, 1, 2], [2, 1, 0], [0.5, 1.5, 2.5], [2.5, 1.5, 0.5], [0.5, N, 2.5], [1.0, 2.0, N], ["a", "b", "c"],
            [0, 2, 1]):
    s = S([10, 20, 30], index=idx)
    for sl in (slice(N, None), slice(None, N), slice(N, N), slice(1, N), slice(N, 2), slice(np.float64("nan"), None)):
        case("loc-nan %r %r" % (idx, sl), lambda s=s, sl=sl: s.loc[sl].tolist())


def set_through(key):
    s = S([1, 2])
    s.loc[key] = 7
    return s.tolist()


def frame_set_through():
    d = D({"a": [1, 2]})
    d.loc[N:, "a"] = 7
    return d["a"].tolist()


case("set-nan-start", lambda: set_through(slice(N, None)))
case("set-nan-stop", lambda: set_through(slice(None, N)))
case("frame-set-nan-start", frame_set_through)
case("frame-loc-nan", lambda: (D({"a": [1, 2]}).loc[N:].shape, D({"a": [1, 2]}).loc[:N].shape))
case("frame-loc-columns-nan", lambda: D({"a": [1, 2]}).loc[:, N:].shape)
case("getitem-nan-range", lambda: S([1, 2])[N:].tolist())
case("getitem-nan-int-index", lambda: S([1, 2], index=[0, 1])[N:].tolist())
case("getitem-nan-stop", lambda: S([1, 2])[:N].tolist())
case("getitem-float-range", lambda: S([1, 2])[0.5:].tolist())
case("getitem-float-int-index", lambda: S([1, 2], index=[0, 1])[0.5:].tolist())
case("getitem-integral-float", lambda: S([1, 2])[1.0:].tolist())
case("getitem-numpy-float", lambda: S([1, 2])[np.float64(1.0):].tolist())
case("getitem-bool-bound", lambda: S([1, 2])[True:].tolist())
case("getitem-int-then-nan", lambda: S([1, 2])[0:N].tolist())
case("getitem-float-index-nan", lambda: S([1, 2], index=[0.5, 1.5])[N:].tolist())
case("getitem-str-index-nan", lambda: S([1, 2], index=["a", "b"])[N:].tolist())
case("getitem-frame-nan", lambda: D({"a": [1, 2]})[N:].shape)
case("getitem-frame-float-index-nan", lambda: D({"a": [1, 2]}, index=[0.5, 1.5])[N:].shape)
case("getitem-ints-control", lambda: S([1, 2, 3])[1:].tolist())
for idx, iname in ((pd.Index([1, 2], dtype=object), "object-ints"), (pd.Index([1.5, 2.5], dtype=object), "object-floats"),
                   (pd.Index(["a", "b"], dtype=object), "object-str"), (pd.Index([1, "a"], dtype=object), "object-mixed"),
                   (["a", "b"], "str"), (pd.Index([], dtype=str), "empty-str"), (pd.Index([], dtype=object), "empty-object"),
                   (pd.Index([], dtype="int64"), "empty-int"), (pd.Index([], dtype="float64"), "empty-float")):
    s2 = S([10, 20][:len(idx)], index=idx, dtype=float)
    for key, kname in ((slice(N, None), "nan:"), (slice(None, N), ":nan"), (slice(1.5, None), "1.5:"), (slice(3, None), "3:"),
                       (slice(1, None), "1:")):
        case("loc-bound %s %s" % (iname, kname), lambda s2=s2, key=key: s2.loc[key].tolist())
case("loc-bound-frame-object", lambda: D({"a": [10, 20]}, index=pd.Index([1, 2], dtype=object)).loc[N:].shape)
case("getitem-bound-object", lambda: S([10, 20], index=pd.Index([1, 2], dtype=object))[N:].tolist())

# --- a number in qcut's IntervalIndex ------------------------------------------------------------------------------------
iv = pd.qcut([0, 1, 2, 3], 2).categories
si = S([3, 4], index=iv)
for key in (0, 1.5, -0.001, -0.0005, 3, 3.5, np.float64(2.0), np.int64(1), True, N, "a"):
    case("interval-loc %r" % (key,), lambda key=key: si.loc[key])
case("interval-loc-interval", lambda: si.loc[iv[0]])
case("interval-in", lambda: (0 in iv, 5 in iv, 1.5 in iv, iv[0] in iv))
case("interval-getitem", lambda: si[0])
case("interval-loc-list", lambda: si.loc[[0, 3]].tolist())
case("interval-frame-row", lambda: (lambda r: (r.tolist(), str(r.name)))(D({"a": [3, 4]}, index=iv).loc[0]))
case("interval-qcut-eight", lambda: int(S(range(4), index=pd.qcut(range(8), 4).categories).loc[4.5]))
case("interval-witness", lambda: int(S([3, 4], index=pd.qcut([0, 1], 2).categories).loc[0]))


# --- an empty column's first value: the column's dtype where it holds the value, else the value's own ----------------
def se_empty(s, value):
    s.loc[4] = value
    return (str(s.dtype), s.tolist(), s.index.tolist())


def fr_empty(d, value):
    d.loc[4] = value
    return frame(d)


empty_values = [1.0, 0.1, 1e300, 1.5, 1, 200, -1, 2 ** 31, -2 ** 31 - 1, 2 ** 24 + 1, True, None, N, "a", np.float32(1.5),
                np.float64(1.0), np.int64(2)]
for dt in ("float32", "float64", "int64", "bool", "str", "object", "int8", "uint8", "int32", "uint32"):
    def empty(dt=dt):
        return S([], dtype="int64").astype(dt) if dt.startswith(("int", "uint")) and dt != "int64" else S([], dtype=dt)
    for v in empty_values:
        case("empty-series-%s %r" % (dt, v), lambda empty=empty, v=v: recorded(lambda: se_empty(empty(), v)))
        case("empty-frame-%s %r" % (dt, v), lambda empty=empty, v=v: recorded(lambda: fr_empty(D({"x": empty()}), [v])))
    case("empty-frame-scalar-%s None" % dt, lambda empty=empty: recorded(lambda: fr_empty(D({"x": empty()}), None)))
case("empty-series-datetime-none", lambda: recorded(lambda: se_empty(S(pd.to_datetime(["2020-01-01"])).iloc[:0], None)))
case("empty-series-datetime-nan", lambda: recorded(lambda: se_empty(S(pd.to_datetime(["2020-01-01"])).iloc[:0], N)))
case("empty-frame-datetime-nan", lambda: recorded(lambda: fr_empty(D({"t": pd.to_datetime(["2020-01-01"])}).iloc[:0], [N])))
case("empty-frame-two", lambda: recorded(lambda: fr_empty(D({"x": S([], dtype="float32"), "y": S([], dtype="int64")}), [1.0, 2.5])))


def strict(fn):
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        return fn()


case("empty-series-witness-strict", lambda: strict(lambda: se_empty(S([], dtype=int), None)))
case("small-series-witness-strict", lambda: strict(lambda: se_empty(S([1]).astype("int8"), None)))

# --- smaller integers: kept where the value fits, else widened as pandas ------------------------------------------------
for dt in ("int8", "uint8", "int16", "uint16", "int32", "uint32"):
    for v in (None, N, 1, -1, 200, 300, 70000, 2 ** 31, 2 ** 33, 1.0, 1.5, 1e300, True, "a", np.float32(1.5), np.int64(2),
              np.uint8(200), np.int8(-1)):
        case("small-series-%s %r" % (dt, v), lambda dt=dt, v=v: recorded(lambda: se_empty(S([1]).astype(dt), v)))
        case("small-frame-%s %r" % (dt, v), lambda dt=dt, v=v: recorded(lambda: fr_empty(D({"x": S([1]).astype(dt)}), [v])))
case("small-frame-two", lambda: recorded(lambda: fr_empty(D({"x": S([1]).astype("int8"), "y": [2]}), [None, 3])))

# --- an empty column's first value as a numpy float32 NaN or a smaller numpy integer ---------------------------------
F32N = np.float32("nan")
numpy_values = [F32N, np.float64("nan"), np.int8(1), np.int8(-1), np.uint8(1), np.uint8(200), np.int16(1), np.int16(300),
                np.uint16(300), np.int32(1), np.int32(70000), np.uint32(1), np.uint32(70000), np.uint64(1)]
for dt in ("float32", "float64", "int64", "bool", "str", "object", "int8", "uint8", "int16", "uint16", "int32", "uint32"):
    def empty(dt=dt):
        return S([], dtype="int64").astype(dt) if dt.startswith(("int", "uint")) and dt != "int64" else S([], dtype=dt)
    for v in numpy_values:
        if isinstance(v, np.uint64) and not dt.startswith(("int", "uint")):
            continue
        case("empty-numpy-series-%s %r" % (dt, v), lambda empty=empty, v=v: recorded(lambda: se_empty(empty(), v)))
        case("empty-numpy-frame-%s %r" % (dt, v), lambda empty=empty, v=v: recorded(lambda: fr_empty(D({"x": empty()}), [v])))
for v in (F32N, np.int8(1), np.uint8(200), np.int32(1)):
    case("empty-numpy-series-datetime %r" % v, lambda v=v: recorded(lambda: se_empty(S(pd.to_datetime(["2020-01-01"])).iloc[:0], v)))
    case("empty-numpy-frame-datetime %r" % v, lambda v=v: recorded(lambda: fr_empty(D({"t": pd.to_datetime(["2020-01-01"])}).iloc[:0], [v])))
case("empty-f32nan-witness", lambda: recorded(lambda: se_empty(S([], dtype=object), np.float32(float("nan")))))
case("empty-f32nan-frame-int64-witness", lambda: recorded(lambda: fr_empty(D({"x": S([], dtype="int64")}), [np.float32(float("nan"))])))
case("empty-int8-witness", lambda: recorded(lambda: se_empty(S([], dtype="int64"), np.int8(1))))


# --- a new row with a column key (":" too): a row of missing values first, then the cells set as setting does --------
def fz(data, key, value):
    d = D(data)
    try:
        d.loc[key] = value
    except Exception as e:
        return ("raised", type(e).__name__, str(e), frame(d))
    return frame(d)


ALL = ("z", slice(None))
zframes = {"i": {"a": [1, 2]}, "f": {"b": [1.5, 2.5]}, "ab": {"a": [1, 2], "b": [1.5, 2.5]}, "ba": {"b": [1.5, 2.5], "a": [1, 2]},
           "ff": {"a": [1.5, 2.5], "b": [3.5, 4.5]}, "f32": {"f": np.array([1.5], dtype="float32")}, "bool": {"c": [True, False]},
           "s": {"s": ["x", "y"]}, "o": {"o": [1, "a"]}, "i8": {"a": S([1, 2]).astype("int8")}, "u8": {"a": S([1, 2]).astype("uint8")},
           "ib": {"a": [1, 2], "c": [True, False]}, "bi": {"c": [True, False], "a": [1, 2]}, "t": {"t": pd.to_datetime(["2020-01-01"])}}
zvalues = [True, np.True_, False, "q", 5, 2.5, 1.0, None, N, pd.NaT, 300, -1, 2 ** 63, np.int8(3)]
for name, data in zframes.items():
    for v in zvalues:
        if name in ("bool", "ib", "bi", "o") and isinstance(v, np.generic):
            continue
        case("cells-%s %r" % (name, v), lambda data=data, v=v: recorded(lambda: fz(data, ALL, v)))
case("cells-ts", lambda: recorded(lambda: fz(zframes["t"], ALL, pd.Timestamp("2021-01-01"))))
case("cells-ts-float", lambda: recorded(lambda: fz(zframes["f"], ALL, pd.Timestamp("2021-01-01"))))
for name, row in [("ab", [True, 1.5]), ("ab", [1, "q"]), ("ab", [1.5, 2]), ("ab", [None, None]), ("ab", (3, 4.5)),
                  ("ab", np.array([1, 2])), ("ab", np.array([1.5, 2])), ("ab", [1]), ("ab", [1, 2, 3]), ("ab", {"a": 3, "b": 4.5}),
                  ("ab", {"a": 3}), ("ib", [3, False]), ("ib", [3, 1]), ("ib", [3.5, True]), ("bi", [1, 2]), ("bi", ["q", True]),
                  ("i", [3]), ("bool", [1]), ("s", [1])]:
    case("cells-row-%s %r" % (name, row), lambda name=name, row=row: recorded(lambda: fz(zframes[name], ALL, row)))
case("cells-row-series", lambda: recorded(lambda: fz(zframes["ab"], ALL, S({"b": 7.5, "a": 3}))))
case("cells-row-series-partial", lambda: recorded(lambda: fz(zframes["ab"], ALL, S({"a": 3}))))
for name, key, v in [("ab", ("z", "a"), 5), ("ab", ("z", "a"), 2.5), ("ab", ("z", "a"), True), ("ab", ("z", "b"), 2.5),
                     ("ab", ("z", ["a"]), 5), ("ab", ("z", ["b", "a"]), [1.5, 3]), ("ab", ("z", ["a", "b"]), 5), ("ab", ("z", "a"), None),
                     ("ib", ("z", "a"), 5), ("ib", ("z", "c"), True), ("bool", ("z", "c"), True), ("i", ("z", "a"), 5),
                     ("i8", ("z", "a"), 300), ("s", ("z", "s"), "q"), ("ab", ("z", slice("a", "a")), 5),
                     ("ab", ("z", slice("b", None)), 2.5), ("ab", ("z", [True, False]), 5)]:
    case("cells-cols-%s %r %r" % (name, key, v), lambda name=name, key=key, v=v: recorded(lambda: fz(zframes[name], key, v)))
for dt in ("int64", "float64", "bool", "object", "str", "float32", "int8"):
    for v in (1, 2.5, True, None, "q"):
        case("cells-empty-%s %r" % (dt, v), lambda dt=dt, v=v: recorded(lambda: fz({"x": S([], dtype="int64").astype(dt) if dt == "int8" else S([], dtype=dt)}, ALL, v)))
case("cells-witness", lambda: fz({"a": [1, 2], "b": [1.5, 2.5]}, ALL, True))
case("cells-witness-q", lambda: fz({"a": [1.5, 2.5]}, ALL, "q"))
case("cells-row-key-control", lambda: recorded(lambda: fz({"a": [1, 2], "b": [1.5, 2.5]}, "z", True)))


# (a list of column keys takes a list-like value one item per key, on an empty frame too; a list-like value at one
# column key is refused, test_unsupported.py)
def fe(columns, key, value):
    d = D(columns=columns)
    d.loc[key] = value
    return frame(d)


case("cells-keys-empty-control", lambda: recorded(lambda: fe(["a", "b"], (0, ["a", "b"]), [1, 2])))
case("cells-one-key-list-empty-control", lambda: recorded(lambda: fe(["tags"], (0, ["tags"]), ["blue"])))
case("cells-one-key-list-object-control", lambda: recorded(lambda: fz(zframes["o"], ("z", ["o"]), ["blue"])))
case("cells-scalar-key-str-object-control", lambda: recorded(lambda: fz(zframes["o"], ("z", "o"), "blue")))
