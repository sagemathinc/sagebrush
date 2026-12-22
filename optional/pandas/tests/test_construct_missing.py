# Construction where values are missing or come lazily, as pandas 3.1 builds them: a Series or dict of values given
# with index= and dtype= is cast first, then aligned (a label it lacks is missing in the cast dtype's way: bool
# becomes object, int64 float64, an int cast to str stays '1'); records and rows are inferred column by column, then
# cast (1 with a missing value is 1.0, so '1.0' as str; a fraction or None to an integer pandas' error, as is a value
# outside a smaller integer dtype, never wrapped; an integer past 2**53 its own cast); iterators and dict views are consumed (not those of a column columns= leaves out), a set refused
# by a Series but a frame's one column; and a label the data lacks (an empty list, None or {} with index= and columns=)
# is a column of missing values.
import numpy as np
import pandas as pd
from _cases import case

S, D, N = pd.Series, pd.DataFrame, np.nan


def col(s):
    return (str(s.dtype), s.tolist())


def cols(d):
    return [(str(k), str(c.dtype), c.tolist()) for k, c in d.items()] + [d.index.tolist()]


# --- dict of Series with index= and dtype=: cast, then aligned ---------------------------------------------------
case("dict-series-bool-missing", lambda: col(D({"x": S([False])}, index=[0, 1], dtype=bool)["x"]))
case("dict-series-bool-full", lambda: col(D({"x": S([False, True])}, index=[0, 1], dtype=bool)["x"]))
case("dict-series-bool-reordered", lambda: col(D({"x": S([False, True])}, index=[1, 0], dtype=bool)["x"]))
case("dict-series-int-to-bool-missing", lambda: col(D({"x": S([0])}, index=[0, 1], dtype=bool)["x"]))
case("dict-series-int64-missing", lambda: col(D({"x": S([1])}, index=[0, 1], dtype="int64")["x"]))
case("dict-series-float-missing", lambda: col(D({"x": S([1])}, index=[0, 1], dtype="float64")["x"]))
case("dict-series-str-missing", lambda: col(D({"x": S([1])}, index=[0, 1], dtype=str)["x"]))
case("dict-series-object-missing", lambda: col(D({"x": S([1])}, index=[0, 1], dtype=object)["x"]))
case("dict-series-union", lambda: cols(D({"x": S([False]), "y": S([True, False])}, dtype=bool)))
case("dict-series-no-dtype", lambda: col(D({"x": S([1])}, index=[0, 1])["x"]))
case("dict-of-dict-bool", lambda: col(D({"x": {0: False}}, index=[0, 1], dtype=bool)["x"]))
case("series-of-series-bool", lambda: col(S(S([False]), index=[0, 1], dtype=bool)))
case("series-dict-bool-missing", lambda: col(S({0: False}, index=[0, 1], dtype=bool)))
case("series-dict-int64-missing", lambda: col(S({0: 1}, index=[0, 1], dtype="int64")))
case("series-dict-str-missing", lambda: col(S({0: 1}, index=[0, 1], dtype=str)))
case("series-dict-str-full", lambda: col(S({0: 1, 1: 2}, index=[1, 0], dtype=str)))
case("series-dict-float", lambda: col(S({"a": 1.5}, index=["b", "a"], dtype="float64")))
case("series-dict-no-dtype", lambda: col(S({0: True}, index=[0, 1])))
case("list-bool-none", lambda: col(D({"x": [False, None]}, dtype=bool)["x"]))
case("list-bool-nan", lambda: col(D({"x": [False, N]}, dtype=bool)["x"]))

# --- records and rows: inferred, then cast --------------------------------------------------------------------------
case("records-str-missing-first", lambda: col(D([{}, {"x": 1}], dtype=str)["x"]))
case("records-str-missing-last", lambda: col(D([{"x": 1}, {}], dtype=str)["x"]))
case("records-str-full", lambda: col(D([{"x": 1}, {"x": 2}], dtype=str)["x"]))
case("records-str-none", lambda: col(D([{"x": 1}, {"x": None}], dtype=str)["x"]))
case("records-str-nan", lambda: col(D([{"x": 1}, {"x": N}], dtype=str)["x"]))
case("records-str-text", lambda: col(D([{"x": "a"}, {}], dtype=str)["x"]))
case("records-str-bool", lambda: col(D([{"x": True}, {}], dtype=str)["x"]))
case("records-str-float", lambda: col(D([{"x": 1.5}, {}], dtype=str)["x"]))
case("records-str-mixed", lambda: col(D([{"x": 1}, {"x": "a"}], dtype=str)["x"]))
case("records-str-int-float", lambda: col(D([{"x": 1}, {"x": 2.5}], dtype=str)["x"]))
case("records-object", lambda: col(D([{"x": 1}, {}], dtype=object)["x"]))
case("records-int64-missing", lambda: col(D([{"x": 1}, {}], dtype="int64")["x"]))
case("records-float64", lambda: col(D([{"x": 1}, {}], dtype="float64")["x"]))
case("records-no-dtype", lambda: col(D([{"x": 1}, {}])["x"]))
case("records-bool-missing", lambda: col(D([{"x": False}, {}], dtype=bool)["x"]))
case("records-two-columns", lambda: cols(D([{"x": 1, "y": "a"}, {"y": "b"}], dtype=str)))
case("rows-str-none", lambda: col(D([[1], [None]], dtype=str)[0]))
case("rows-float32", lambda: col(D([[1], [None]], dtype="float32")[0]))
case("rows-bool-from-int", lambda: col(D([[1], [0]], dtype=bool)[0]))
case("rows-float-from-str", lambda: col(D([["1.5"], ["2"]], dtype=float)[0]))
case("tuples-str", lambda: [str(t) for t in D([(1, "a"), (2.5, None)], dtype=str).dtypes.tolist()])
case("dict-lists-str", lambda: col(D({"x": [1, None]}, dtype=str)["x"]))
case("series-list-str", lambda: col(S([1, None], dtype=str)))
case("scalars-str", lambda: col(D([1, None], dtype=str)[0]))

# --- iterators and views ---------------------------------------------------------------------------------------------
case("series-iter", lambda: col(S(iter([1, 2]))))
case("series-generator", lambda: col(S(x for x in [1, 2])))
case("series-iter-index", lambda: (lambda s: (col(s), s.index.tolist()))(S(iter([1, 2]), index=["a", "b"])))
case("series-map", lambda: col(S(map(int, "12"))))
case("series-iter-dtype", lambda: col(S(iter([1, 2]), dtype=float)))
case("series-iter-empty", lambda: col(S(iter([]))))
case("series-iter-name", lambda: (lambda s: (col(s), s.name))(S(iter([1.5, None]), name="n")))
case("series-zip", lambda: col(S(zip([1, 2], [3, 4]))))
case("series-dict-keys", lambda: col(S({"a": 1}.keys())))
case("series-dict-values", lambda: col(S({"a": 1}.values())))
case("series-dict-items", lambda: col(S({"a": 1}.items())))
case("series-set", lambda: S({1, 2}))
case("series-frozenset", lambda: S(frozenset([1])))
case("frame-dict-iter", lambda: cols(D({"x": iter([1, 2])})))
case("frame-iter-rows", lambda: cols(D(iter([[1, 2], [3, 4]]))))
case("frame-generator-rows", lambda: cols(D([i, i + 1] for i in range(2))))
case("frame-iter-records", lambda: cols(D(iter([{"a": 1}, {"a": 2}]))))
case("frame-dict-set", lambda: D({"x": {1, 2}}))
case("frame-iter-length-check", lambda: D({"x": iter([1, 2]), "y": [1]}))

# --- labels the data lacks ---------------------------------------------------------------------------------------------
for data, dname in (([], "list"), (None, "none"), ({}, "dict")):
    for dt, tname in ((None, "none"), ("int64", "int64"), ("float64", "float64"), (bool, "bool"), (str, "str"),
                      (object, "object"), ("float32", "float32")):
        case("missing-%s-%s" % (dname, tname), lambda data=data, dt=dt: cols(D(data, index=[0, 1], columns=["x"], dtype=dt)))
        case("missing-%s-%s-no-rows" % (dname, tname), lambda data=data, dt=dt: cols(D(data, columns=["x"], dtype=dt)))
case("missing-list-iloc", lambda: D([], index=[0], columns=["x"]).iloc[0, 0])
case("missing-list-two", lambda: cols(D([], index=[0, 1], columns=["x", "y"])))
case("missing-tuple", lambda: cols(D((), index=[0], columns=["x"])))
case("missing-list-no-columns", lambda: (D([], index=[0]).shape, D([], index=[0]).index.tolist()))
case("missing-dict-partial", lambda: cols(D({"x": [1, 2]}, columns=["x", "y"])))
case("missing-dict-partial-int64", lambda: cols(D({"x": [1, 2]}, columns=["x", "y"], dtype="int64")))

# --- rows and records cast to an integer dtype: a fraction or None is pandas' error, never truncated -------------------
case("rows-int-fraction", lambda: col(D([[1.5], [2.5]], dtype=int)[0]))
case("rows-int-none", lambda: col(D([[None]], dtype=int)[0]))
case("rows-int-none-then-one", lambda: col(D([[None], [1]], dtype=int)[0]))
case("rows-int-integral", lambda: col(D([[1.0], [2.0]], dtype=int)[0]))
case("rows-int-nan", lambda: col(D([[N]], dtype=int)[0]))
case("rows-int-inf", lambda: col(D([[float("inf")]], dtype=int)[0]))
case("rows-int-bool", lambda: col(D([[True]], dtype=int)[0]))
case("rows-int8-fraction", lambda: col(D([[1.5]], dtype="int8")[0]))
case("records-int-fraction", lambda: col(D([{"x": 1.5}], dtype=int)["x"]))
case("records-int-none", lambda: col(D([{"x": None}], dtype=int)["x"]))
case("records-int-fraction-missing", lambda: col(D([{"x": 1.5}, {}], dtype=int)["x"]))

# --- integers past 2**53 cast to another dtype: their own cast ----------------------------------------------------------
for dt in (str, bool, float, "float32", object):
    case("rows-big-%s" % getattr(dt, "__name__", dt), lambda dt=dt: col(D([[2 ** 53 + 1]], dtype=dt)[0]))
    case("records-big-%s" % getattr(dt, "__name__", dt), lambda dt=dt: col(D([{"x": 2 ** 53 + 1}], dtype=dt)["x"]))
case("rows-big-str-two", lambda: col(D([[2 ** 53 + 1], [-(2 ** 60)]], dtype=str)[0]))


# --- columns left out by columns=: never consumed or checked ------------------------------------------------------------
def raising():
    raise RuntimeError("consumed")
    yield 1


def excluded_left_unconsumed():
    g = iter([1, 2])
    D({"x": [1, 2], "u": g}, columns=["x"])
    return list(g)


case("excluded-set", lambda: col(D({"x": [1, 2], "unused": {3, 4}}, columns=["x"])["x"]))
case("excluded-generator-raising", lambda: col(D({"x": [1, 2], "u": raising()}, columns=["x"])["x"]))
case("excluded-generator-unconsumed", excluded_left_unconsumed)
case("excluded-keys-view", lambda: col(D({"x": [1, 2], "u": {"a": 1}.keys()}, columns=["x"])["x"]))
case("excluded-short-list", lambda: col(D({"x": [1, 2], "u": [1]}, columns=["x"])["x"]))
case("included-set-control", lambda: D({"x": {1, 2}}, columns=["x"]))

# --- a set as a frame's data: one column of its values -------------------------------------------------------------------
case("frame-set", lambda: cols(D({1, 2})))
case("frame-frozenset", lambda: cols(D(frozenset([1, 2]))))
case("frame-set-empty", lambda: D(set()).shape)
case("frame-set-str", lambda: cols(D({"a"})))
case("frame-set-columns", lambda: cols(D({1}, columns=["c"])))
case("frame-set-dtype", lambda: cols(D({1}, dtype=float)))
case("series-set-control", lambda: S({1, 2}))

# --- rows and records cast to a smaller integer dtype: a value out of its range is pandas' error, never wrapped -------
for dt in ("int8", "uint8", "int16", "uint16", "int32", "uint32"):
    for v in (127, 128, -1, -129, 255, 256, 65535, 65536, 2 ** 31, 2 ** 32, 1.0, 128.0, -1.0, 300.0, -1.5, True):
        case("rows-%s %r" % (dt, v), lambda dt=dt, v=v: col(D([[v]], dtype=dt)[0]))
        case("rows-two-%s %r" % (dt, v), lambda dt=dt, v=v: col(D([[1, v]], dtype=dt)[1]))
        case("records-%s %r" % (dt, v), lambda dt=dt, v=v: col(D([{"x": v}], dtype=dt)["x"]))
    case("rows-%s mixed" % dt, lambda dt=dt: col(D([[1], [2.0], [300]], dtype=dt)[0]))
    case("rows-%s nan-negative" % dt, lambda dt=dt: col(D([[N], [-1]], dtype=dt)[0]))
    case("rows-%s -inf" % dt, lambda dt=dt: col(D([[-float("inf")]], dtype=dt)[0]))
    case("rows-%s int16-300" % dt, lambda dt=dt: col(D([[np.int16(300)]], dtype=dt)[0]))
case("rows-int8-witness", lambda: col(D([[128]], dtype="int8")[0]))
case("rows-uint8-witness", lambda: col(D([[-1]], dtype="uint8")[0]))
case("rows-tuple-int8", lambda: col(D([(128,)], dtype="int8")[0]))
