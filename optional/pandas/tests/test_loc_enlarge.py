# .loc as pandas 3.1: a new row label (setting with enlargement) casts each column as pandas does, with its
# Pandas4Warning where the column's dtype can't hold the value (a frame's bool column with an int becomes int64, a
# Series' object); a NaN slice bound absent from a monotonic index sorts after every number (so it selects nothing
# from an increasing index, and setting through it changes nothing), and [] on an integer index refuses a float bound;
# a number looks up the interval that holds it in qcut's IntervalIndex.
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
