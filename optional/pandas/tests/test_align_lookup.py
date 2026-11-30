# Label lookup and alignment as pandas 3.1.0 does them (B115): which labels
# match (an integral float matches an int label, a bool never matches a
# numeric index), the order of aligned labels (mixed labels sorted numbers
# first), duplicates, boolean Series masks, positional lists of floats,
# callable keys, a category row, RangeIndex slices, pandas' KeyError messages
# and the constructors' shared Index.
import warnings
import numpy as np
import pandas as pd
from _cases import case


def warned(fn):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        out = fn()
    return out, [(x.category.__name__, str(x.message)) for x in w]


def S(labels, values=None, **kw):
    return pd.Series(list(range(1, len(labels) + 1)) if values is None else values, index=labels, **kw)


# --- which labels match ------------------------------------------------------
case("float-labels-on-range", lambda: pd.Series(pd.Series([7]), index=[0.0, 1.0]))
case("float-labels-on-int", lambda: pd.Series(S([3, 4]), index=[4.0, 2.5]))
case("int-labels-on-float", lambda: pd.Series(S([1.0, 2.5]), index=[1, 2]))
case("bool-labels-on-int", lambda: pd.Series(S([0, 1]), index=[False, True, 2]))
case("int-labels-on-bool", lambda: pd.Series(S([False, True]), index=[0, 5]))
case("bool-labels-on-object", lambda: pd.Series(S([0, "a"]), index=[False, "a"]))
case("equal-labels-positional", lambda: pd.Series(S([False, True]), index=[0, 1]))


def set_column(index, value):
    d = pd.DataFrame(index=index)
    d["x"] = value
    return d


case("column-bool-into-int", lambda: set_column([0, 2], pd.Series([7], index=[False])))
case("column-bool-into-object", lambda: set_column(pd.Index([0, "a"]), pd.Series([7], index=[False])))
case("column-float-into-bool", lambda: set_column([False, True], pd.Series([7, 8], index=[1.0, 0])))
case("column-float-into-range", lambda: set_column(pd.RangeIndex(3), pd.Series([7, 8], index=[2.0, 0.0])))
case("dict-frame-float-index", lambda: pd.DataFrame({"x": pd.Series([7, 8])}, index=[1.0, 5.0]))

s2 = pd.Series([10, 20])
sb = pd.Series([10, 20], index=[False, True])
so = pd.Series([10, 20], index=[0, "a"])
sob = pd.Series([10, 20], index=pd.Index([False, True], dtype=object))
for nm, ser in [("range", s2), ("bool", sb), ("object", so), ("object-bool", sob)]:
    for kname, key in [("0", 0), ("0.0", 0.0), ("False", False), ("np-int8", np.int8(0)), ("np-False", np.False_),
                       ("list-0.0", [0.0]), ("list-0", [0]), ("list-0-1.0", [0, 1.0])]:
        case("loc-%s-%s" % (nm, kname), lambda: ser.loc[key])
    case("getitem-%s-False" % nm, lambda: ser[False])
    case("contains-%s-False" % nm, lambda: False in ser)
    case("contains-%s-0" % nm, lambda: 0 in ser)
case("frame-column-False", lambda: pd.DataFrame({0: [1], 1: [2]})[False])
case("frame-column-0.0", lambda: pd.DataFrame({0: [1], 1: [2]})[0.0])
case("frame-loc-column-False", lambda: pd.DataFrame({0: [1], 1: [2]}).loc[:, False])
case("frame-bool-columns-0", lambda: pd.DataFrame({False: [1], True: [2]})[0])
case("drop-range-0.0", lambda: pd.Series([1, 2]).drop([0.0]))
case("drop-bool-0", lambda: sb.drop(0))


def set_label(index, key):
    s = pd.Series([1, 2], index=index)
    s.loc[key] = 7
    return s


case("set-bool-index-1.0", lambda: set_label([False, True], 1.0))
case("set-bool-index-2", lambda: set_label([False, True], 2))
case("set-range-0.0", lambda: set_label(None, 0.0))
case("set-int-np-False", lambda: set_label([0, 1], np.False_))

# --- the order of aligned labels ----------------------------------------------
pairs = [([0, "x"], [1, "y"]), (["x", 0], ["y", 1]), ([0, "x", np.nan], [1, "y"]), ([2, "b", 1.5], ["a", 0, True]),
         (["b", "a"], ["c"]), ([3, 1], [2]), ([1, "a"], [None, "b"]), ([True, "a"], [0, "b"]), ([1, 2], ["a"]),
         (["a"], [1, 2]), ([1.5, "a"], [1, "b"]), ([False, True], [2]), ([0, "x"], [0, "x", "y"]),
         ([2, 1, "a"], [2, 1, "a", 3]), ([2, 1], [3, 0]), ([np.nan, 1.0], [2.0]), ([b"a", "a"], ["b"]),
         ([0, 2], [False, True]), ([False, True], [0, 2]), ([True], [1.0, 3.0]), ([1.0, 2.5], [1, 3]),
         (["b", 1], [1, "b"]), (["b", 1], [])]
for a, b in pairs:
    tag = "%r+%r" % (a, b)
    case("add-fill " + tag, lambda: S(a, dtype=float).add(S(b, dtype=float), fill_value=0))
    case("add " + tag, lambda: S(a, dtype=float) + S(b, dtype=float))
    case("eq " + tag, lambda: S(a, dtype=float).eq(S(b, dtype=float)))
    case("frame " + tag, lambda: pd.DataFrame({"p": S(a, dtype=float), "q": S(b, dtype=float)}))
case("finding-11", lambda: pd.Series([7, 8], index=[0, "x"]).add(pd.Series([4, 3], index=[1, "y"]), fill_value=0))

R = pd.RangeIndex
for a, b in [(R(3), R(2, 5)), (R(3), R(5, 8)), (R(3), pd.Index([2, 1, 0])), (pd.Index([2, 1, 0]), R(3)),
             (R(0, 6, 2), R(1, 7, 2)), (R(3), pd.Index([3, 4])), (pd.Index([3, 4]), R(3)), (R(3), pd.Index([1.0])),
             (pd.Index([1.0]), R(3)), (R(2), R(0)), (R(0), pd.Index([2, 1])), (pd.Index([0, 1]), R(3)),
             (R(3), pd.Index(["a"])), (R(3), R(1, 3)), (pd.Index(["b", 1]), pd.Index([], dtype=object))]:
    case("ranges %r+%r" % (a, b), lambda: (pd.Series(np.arange(len(a)) + 1.0, index=a) +
                                          pd.Series(np.arange(len(b)) + 1.0, index=b)).index)
    case("frame ranges %r+%r" % (a, b), lambda: pd.DataFrame({"p": pd.Series(np.arange(len(a)) + 1.0, index=a),
                                                             "q": pd.Series(np.arange(len(b)) + 1.0, index=b)}).index)
pa = pd.Series([1, 2], index=pd.Index(["a", "b"], name="p"))
pb = pd.Series([1], index=pd.Index(["c"], name="q"))
case("names-left", lambda: (pa + pb).index.name)
case("names-right", lambda: (pb + pa).index.name)
case("names-unnamed-right", lambda: (pa + pd.Series([1], index=["c"])).index.name)
case("names-empty-left", lambda: (pd.Series([], index=pd.Index([], name="p", dtype=object), dtype=float) + pb).index.name)
case("frame-arith-mixed-rows", lambda: pd.DataFrame({"v": [1.0, 2.0]}, index=[0, "x"]) +
     pd.DataFrame({"v": [3.0]}, index=[1]))
case("dicts-first-appearance", lambda: pd.DataFrame({"a": {"y": 1, "x": 2}, "b": {"z": 3, "x": 4}}))

# --- duplicates -------------------------------------------------------------
s3 = pd.Series([4, 7, 9], index=[0, 1, 1])
case("dup-reindex", lambda: pd.Series(s3, index=[0]))
case("dup-equal-axis", lambda: pd.Series(s3, index=[0, 1, 1]))
case("dup-equal-index", lambda: pd.Series(s3, index=pd.Index([0, 1, 1])))
case("dup-reordered", lambda: pd.Series(s3, index=[1, 0, 1]))
case("dup-frame-index", lambda: pd.DataFrame({"x": s3}, index=[0]))
case("dup-frame-union", lambda: pd.DataFrame({"x": s3, "y": pd.Series([1], index=[0])}))
case("dup-column", lambda: set_column([0], s3))

# --- dtypes kept by alignment ---------------------------------------------------
i8 = pd.Series([4, 9], index=["a", "b"]).astype("int8")
case("int8-reordered", lambda: pd.Series(i8, index=["b", "a"]))
case("int8-frame", lambda: pd.DataFrame({"c": i8}, index=["b", "a"]).dtypes)
case("int8-column", lambda: set_column(["b", "a"], i8).dtypes)
case("int8-missing", lambda: pd.Series(i8, index=["b", "z"]))
case("int8-arith", lambda: i8 + pd.Series([1, 1], index=["b", "a"]).astype("int8"))
case("object-reordered", lambda: pd.Series(pd.Series([1, 2], dtype=object), index=[1, 0]).dtype)
case("object-missing", lambda: pd.Series(pd.Series([1, 2], dtype=object), index=[1, 5]))
case("bool-missing", lambda: pd.Series(pd.Series([True, False]), index=[1, 5]))
case("float32-missing", lambda: pd.Series(pd.Series([1.5, 2]).astype("float32"), index=[1, 5]))
case("uint8-missing", lambda: pd.Series(pd.Series([1, 2]).astype("uint8"), index=[1, 5]))
case("str-all-missing", lambda: pd.Series(pd.Series(["a"]), index=[5]))

# --- boolean Series masks ---------------------------------------------------------
sm = pd.Series([10, 20], index=["a", "b"])
case("mask-loc-aligned", lambda: sm.loc[pd.Series([True, False], index=["b", "a"])])
case("mask-getitem-aligned", lambda: sm[pd.Series([True, False], index=["b", "a"])])
case("mask-unalignable", lambda: sm.loc[pd.Series([True, False], index=["b", "c"])])
case("mask-extra-labels", lambda: sm.loc[pd.Series([True, False, True], index=["b", "a", "c"])])
case("mask-short", lambda: sm.loc[pd.Series([True], index=["b"])])
case("mask-nan-labels", lambda: pd.Series([1, 2], index=[np.nan, "a"]).loc[pd.Series([True, False], index=[np.nan, "a"])])
case("mask-nan-float", lambda: pd.Series([1, 2], index=[0.0, np.nan]).loc[pd.Series([False, True], index=[np.nan, 0.0])])
case("mask-equal-bool-labels", lambda: pd.Series([1, 2]).loc[pd.Series([True, False], index=[False, True])])
dm = pd.DataFrame({"a": [1, 2]}, index=["x", "y"])
mm = pd.Series([True, False], index=["y", "x"])
case("mask-frame-getitem", lambda: warned(lambda: dm[mm]))
case("mask-frame-loc", lambda: warned(lambda: dm.loc[mm]))
case("mask-frame-loc-column", lambda: dm.loc[mm, "a"])

# --- positional lists of floats -----------------------------------------------------
sp = pd.Series([7, 8])
for k in [[0.9], [1.0], [0.5, 1.7], np.array([0.9]), [True, 0], [np.float64(1.2)], [-0.5], [1.9999], [2.5], [-1.5],
          [-2.5], [np.int8(1)], [0, 1.5], ["1"], ["a"], [0, "a"]]:
    case("iloc %r" % (k,), lambda: sp.iloc[k])
for k in [[np.nan], [1.5, np.nan], [1e20]]:
    case("iloc %r" % (k,), lambda: warned(lambda: sp.iloc[k]))
case("iloc-frame-floats", lambda: pd.DataFrame({"a": [1, 2]}).iloc[[0.9]])
case("iloc-frame-column-floats", lambda: pd.DataFrame({"a": [1, 2]}).iloc[:, [0.9]])
case("iloc-index-floats", lambda: sp.iloc[pd.Index([0.9])])

# --- callable keys -------------------------------------------------------------------
dc = pd.DataFrame({"a": [1, 2], "b": [3, 4]})
case("callable-loc", lambda: sp.loc[lambda s: [0]])
case("callable-iloc", lambda: sp.iloc[lambda s: [1]])
case("callable-getitem", lambda: sp[lambda s: s > 7])
case("callable-loc-scalar", lambda: sp.loc[lambda s: 1])
case("callable-iloc-scalar", lambda: sp.iloc[lambda s: 1])
case("callable-iloc-tuple", lambda: sp.iloc[lambda s: (0,)])
case("callable-frame-getitem", lambda: dc[lambda f: "b"])
case("callable-frame-loc", lambda: dc.loc[lambda f: f.a > 1])
case("callable-frame-loc-tuple", lambda: dc.loc[lambda f: [0], lambda f: ["b"]])
case("callable-frame-iloc", lambda: dc.iloc[lambda f: [1]])
case("callable-frame-iloc-tuple", lambda: dc.iloc[lambda f: 0, lambda f: 1])
case("callable-frame-iloc-returns-tuple", lambda: dc.iloc[lambda f: (0, 1)])

# --- a row through category columns ---------------------------------------------------
cat = pd.Series(["a", "b"], dtype="category")
case("row-category", lambda: pd.DataFrame({"x": cat}).iloc[0])
case("row-category-cats", lambda: pd.DataFrame({"x": cat}).iloc[0].cat.categories.tolist())
case("row-category-loc", lambda: pd.DataFrame({"x": cat}).loc[1])
case("row-two-same", lambda: pd.DataFrame({"x": cat, "y": cat}).iloc[0])
case("row-two-other", lambda: pd.DataFrame({"x": cat, "y": pd.Series(["a", "c"], dtype="category")}).iloc[0])
case("row-ordered", lambda: pd.DataFrame({"x": cat, "y": cat.astype(pd.CategoricalDtype(["a", "b"], ordered=True))}).iloc[0])
case("row-with-int", lambda: pd.DataFrame({"x": cat, "y": [1, 2]}).iloc[0])
case("row-with-str", lambda: pd.DataFrame({"x": cat, "y": ["a", "b"]}).iloc[0])
case("row-int-categories", lambda: pd.DataFrame({"x": pd.Series([1, 2], dtype="category")}).iloc[1])
case("row-missing", lambda: pd.DataFrame({"x": pd.Series(["a", None], dtype="category")}).iloc[1])
case("row-reordered-categories", lambda: pd.DataFrame({"x": cat, "y": cat.astype(pd.CategoricalDtype(["b", "a"]))}).iloc[1])

# --- RangeIndex slices -------------------------------------------------------------------
sr = pd.Series([4, 7, 9], index=pd.RangeIndex(10, 16, 2))
for nm, fn in [("iloc[1:2]", lambda: sr.iloc[1:2]), ("iloc[[1]]", lambda: sr.iloc[[1]]), ("iloc[1:3]", lambda: sr.iloc[1:3]),
               ("iloc[::2]", lambda: sr.iloc[::2]), ("iloc[::-1]", lambda: sr.iloc[::-1]), ("iloc[::-2]", lambda: sr.iloc[::-2]),
               ("head(1)", lambda: sr.head(1)), ("tail(1)", lambda: sr.tail(1)), ("loc[12:12]", lambda: sr.loc[12:12]),
               ("loc[20:30]", lambda: sr.loc[20:30]), ("iloc[[2,0]]", lambda: sr.iloc[[2, 0]]), ("iloc[[0,2]]", lambda: sr.iloc[[0, 2]]),
               ("iloc[[0,0]]", lambda: sr.iloc[[0, 0]]), ("iloc[2:1]", lambda: sr.iloc[2:1]), ("iloc[5:9]", lambda: sr.iloc[5:9]),
               ("iloc[[]]", lambda: sr.iloc[[]]), ("mask", lambda: sr[sr > 5]), ("mask-one", lambda: sr[sr > 8]),
               ("[1:2]", lambda: sr[1:2]), ("iloc[-1:]", lambda: sr.iloc[-1:]),
               ("frame iloc[1:2]", lambda: pd.DataFrame({"x": sr}).iloc[1:2]), ("frame iloc[::2]", lambda: pd.DataFrame({"x": sr}).iloc[::2])]:
    case("range " + nm, lambda: repr(fn().index))

# --- pandas' KeyError messages ----------------------------------------------------------
sk = pd.Series([7], index=["a"])
dk = pd.DataFrame({"a": [1], "b": [2]})
for nm, fn in [("loc", lambda: sk.loc[["b"]]), ("getitem", lambda: sk[["b"]]), ("frame-columns", lambda: dk[["z"]]),
               ("frame-loc-columns", lambda: dk.loc[:, ["z"]]), ("frame-loc-rows", lambda: dk.loc[["z"]]),
               ("partial", lambda: dk[["a", "z"]]), ("mixed", lambda: sk.loc[["b", "c", 1]]), ("ints", lambda: sk.loc[[1, 2]]),
               ("array", lambda: sk.loc[np.array(["b"])]), ("named-index", lambda: sk.loc[pd.Index(["b"], name="q")]),
               ("series", lambda: sk.loc[pd.Series(["b"])]), ("nan", lambda: sk.loc[[np.nan]]), ("range", lambda: sk.loc[range(2)]),
               ("float", lambda: pd.Series([1], index=[0]).loc[[1.5]]), ("none", lambda: sk.loc[[None]]),
               ("partial-repeated", lambda: sk.loc[["a", "b", "b", 1]]), ("partial-float", lambda: pd.Series([1], index=[0.5]).loc[[0.5, 1]]),
               ("bool-index", lambda: sb.loc[[0, 1.0]])]:
    case("keyerror " + nm, fn)

# --- the constructors share the Index ----------------------------------------------------
def renamed_shared():
    s = pd.Series([1], index=pd.Index(["a"], name="before"))
    d = pd.DataFrame({"x": s})
    d.index.name = "after"
    return d.index is s.index, s.index.name


case("shared-dict-of-series", renamed_shared)
s5 = pd.Series([1], index=pd.Index(["a"], name="b"))
s6 = pd.Series([2], index=pd.Index(["a"], name="b"))
case("shared-series", lambda: pd.Series(s5).index is s5.index)
case("shared-frame-of-series", lambda: pd.DataFrame(s5).index is s5.index)
case("shared-two-same", lambda: pd.DataFrame({"x": s5, "y": s5}).index is s5.index)
case("shared-two-equal", lambda: pd.DataFrame({"x": s5, "y": s6}).index is s5.index)
case("shared-index-given", lambda: pd.DataFrame({"x": s5}, index=s5.index).index is s5.index)
case("shared-series-index-given", lambda: pd.Series(s5, index=s5.index).index is s5.index)
case("shared-with-list", lambda: pd.DataFrame({"x": s5, "y": [2]}).index is s5.index)
case("not-shared-copy", lambda: s5.copy().index is s5.index)
case("reindexed-name", lambda: pd.Series(s5, index=["a"]).index.name)

# --- an Index of tuples ------------------------------------------------------------------
case("flat-tuple-index-series", lambda: pd.Series([1], index=[("a", 0)]))
case("flat-tuple-index-frame", lambda: pd.DataFrame([[1]], index=[("a", 0)], columns=[("b", 1)]))
case("flat-tuple-index-lookup", lambda: pd.Series([1, 2], index=[("a", 0), ("b", 1)]).loc[[("b", 1)]])


def tuple_column(frame, label):
    frame[label] = 1
    return frame


case("flat-tuple-column-empty-frame", lambda: tuple_column(pd.DataFrame(index=[0]), ("a", 0)))
case("flat-tuple-column-added", lambda: tuple_column(pd.DataFrame([[1]], columns=[("a", 0)]), ("b", 1)))

# None and NaT are distinct missing labels when aligning (array_equivalent: NaT equals only NaT)
def none_nat(order):
    return pd.Index(order, dtype=object)


case("missing-labels.reindex-none-nat", lambda: pd.Series(pd.Series([10, 20], index=none_nat([None, pd.NaT])), index=none_nat([pd.NaT, None])).tolist())
case("missing-labels.mask-none-nat", lambda: pd.Series([10, 20], index=none_nat([None, pd.NaT]))[pd.Series([False, True], index=none_nat([pd.NaT, None]))].tolist())
case("missing-labels.equals-none-nan", lambda: none_nat([None]).equals(none_nat([np.nan])))
case("missing-labels.equals-none-nat", lambda: none_nat([None]).equals(none_nat([pd.NaT])))
case("missing-labels.equals-nan-nat", lambda: none_nat([np.nan]).equals(none_nat([pd.NaT])))
case("missing-labels.reindex-none-nan", lambda: pd.Series(pd.Series([1], index=none_nat([None])), index=none_nat([np.nan])).tolist())
# a tuple label is never taken for a missing one
tup = lambda: pd.Index([None, ("None",)], dtype=object, tupleize_cols=False)
case("missing-labels.tuple-unique", lambda: tup().is_unique)
case("missing-labels.tuple-get-none", lambda: tup().get_loc(None))
case("missing-labels.tuple-get-tuple", lambda: tup().get_loc(("None",)))
case("missing-labels.tuple-nan-unique", lambda: pd.Index([np.nan, ("NaN",)], dtype=object, tupleize_cols=False).is_unique)
# a dict of dicts: the dicts' keys distinct as Python's dicts tell them, then one Index of them
fr = lambda d: (d.index.tolist(), [d[c].tolist() for c in d.columns], str(d.index.dtype))
case("dict-of-dicts.none-nan", lambda: fr(pd.DataFrame({"a": {None: 1, np.nan: 2}})))
case("dict-of-dicts.nan-none-str", lambda: fr(pd.DataFrame({"a": {np.nan: 1, None: 2, "a": 3}})))
case("dict-of-dicts.two", lambda: fr(pd.DataFrame({"a": {None: 1, "x": 2}, "b": {np.nan: 3}})))
case("dict-of-dicts.str-none", lambda: fr(pd.DataFrame({"a": {"x": 1, None: 2}})))
case("dict-of-dicts.int-none", lambda: fr(pd.DataFrame({"a": {1: 1, None: 2}})))
# an Index given as columns= is the frame's columns, its name kept
cols = pd.Index(["x"], name="cols")
case("columns-index.kept", lambda: (lambda d: (d.columns is cols, d.columns.name, d.index.name))(pd.DataFrame({"x": [1]}, index=pd.Index(["r"], name="rows"), columns=cols)))
case("columns-index.missing-key", lambda: (lambda d: (d.columns.tolist(), d.columns.name, d["y"].tolist(), d["z"].tolist()))(pd.DataFrame({"x": [1], "y": [2]}, columns=pd.Index(["y", "z"], name="cols"))))
case("columns-index.range", lambda: (lambda d: (d.columns.tolist(), d.columns.name, type(d.columns).__name__))(pd.DataFrame({0: [1], 1: [2]}, columns=pd.RangeIndex(2, name="r"))))
case("columns-index.list", lambda: (lambda d: (d.columns.tolist(), d.columns.name))(pd.DataFrame({"x": [1]}, columns=["x"])))
# object-typed bool indexers are masks
ob = lambda: pd.Index([True, False], dtype=object)
case("object-mask.iloc-index", lambda: pd.Series([10, 20]).iloc[ob()].tolist())
case("object-mask.loc-index", lambda: pd.Series([10, 20]).loc[ob()].tolist())
case("object-mask.bracket-index", lambda: pd.Series([10, 20])[ob()].tolist())
case("object-mask.iloc-array", lambda: pd.Series([10, 20]).iloc[np.array([True, False], dtype=object)].tolist())
case("object-mask.iloc-series", lambda: pd.Series([10, 20]).iloc[pd.Series([True, False], dtype=object)].tolist())
case("object-mask.loc-series", lambda: pd.Series([10, 20]).loc[pd.Series([True, False], dtype=object)].tolist())
case("float-positions.iloc-read", lambda: pd.Series([10, 20]).iloc[[0.9]].tolist())
# reading a bool index takes bools only
case("bool-labels.bracket-number", lambda: pd.Series([10, 20], index=[False, True])[1])
case("bool-labels.loc-number", lambda: pd.Series([10, 20], index=[False, True]).loc[1])
# 2-D bool masks read the row of each True coordinate
m2 = lambda: np.array([[True, True], [False, False]])
dab = lambda: pd.DataFrame({"a": [1, 2], "b": [3, 4]})
case("mask2d.frame-loc-read", lambda: dab().loc[m2()].index.tolist())
case("mask2d.frame-iloc-read", lambda: dab().iloc[m2()].index.tolist())
case("mask2d.frame-bracket-read", lambda: dab()[m2()].index.tolist())
case("mask2d.frame-loc-read-diagonal", lambda: dab().loc[np.array([[True, False], [False, True]])].index.tolist())
case("mask2d.series-loc-read", lambda: pd.Series([1, 2]).loc[m2()].tolist())
case("mask2d.series-iloc-read", lambda: pd.Series([1, 2]).iloc[m2()].tolist())
# NaT is no label of a str (or float) index
xs = lambda: pd.Series([10, 20], index=[None, "a"])
ys = lambda: pd.Series([1, 2], index=[pd.NaT, "a"])
case("nat-label.add-fill", lambda: (lambda r: (r.index.tolist(), r.tolist()))(xs().add(ys(), fill_value=0)))
case("nat-label.add", lambda: (lambda r: (r.index.tolist(), r.tolist()))(xs() + ys()))
case("nat-label.frame", lambda: (lambda d: (d.index.tolist(), d["x"].tolist(), d["y"].tolist()))(pd.DataFrame({"x": xs(), "y": ys()})))
# a dict left out by columns= is never read
case("dict-of-dicts.excluded-column", lambda: (lambda d: (d.index.tolist(), d["b"].tolist(), d.columns.tolist()))(pd.DataFrame({"a": {None: 1, pd.NaT: 2}, "b": {0: 8}}, columns=["b"])))
# a bool Series reindexed with missing labels is object, even all missing
case("reindex.bool-all-missing", lambda: (lambda s: (s.tolist(), str(s.dtype)))(pd.Series(pd.Series([True], index=["a"]), index=["b"])))
case("reindex.bool-some-missing", lambda: (lambda s: (s.tolist(), str(s.dtype)))(pd.Series(pd.Series([True, False], index=["a", "c"]), index=["b", "a"])))
# an empty frame keeps the Index objects given, its columns object
ri, rc = pd.Index(["r"], name="rows"), pd.Index(["x"], name="cols")
case("empty-frame.indexes-kept", lambda: (lambda d: (d.index is ri, d.columns is rc, d.columns.name, d.shape, [str(t) for t in d.dtypes]))(pd.DataFrame(index=ri, columns=rc)))
case("empty-frame.list-columns", lambda: (lambda d: (d.index is ri, d.columns.tolist(), d.columns.name))(pd.DataFrame(index=ri, columns=["x"])))
case("frame.indexes-kept", lambda: (lambda d: (d.index is ri, d.columns is rc))(pd.DataFrame([[1]], index=ri, columns=rc)))
case("empty-frame.dtype-given", lambda: [str(t) for t in pd.DataFrame(index=[0], columns=["x"], dtype="float64").dtypes])
# None is no label of a typed index when reindexing (get_loc finds NaN; get_indexer doesn't)
s5 = lambda: pd.Series([10, 20], index=[1.0, np.nan])
case("none-label.reindex-float", lambda: pd.Series(s5(), index=pd.Index([None, np.nan], dtype=object)).tolist())
case("none-label.reindex-float-one", lambda: pd.Series(s5(), index=pd.Index([None], dtype=object)).tolist())
case("none-label.add", lambda: (lambda r: (r.index.tolist(), r.tolist()))(s5().add(pd.Series([30, 40], index=pd.Index([None, "x"], dtype=object)), fill_value=0)))
case("none-label.reindex-object-to-float", lambda: pd.Series(pd.Series([10, 20], index=pd.Index([None, "a"], dtype=object)), index=[np.nan, 1.0]).tolist())
case("none-label.reindex-str", lambda: pd.Series(pd.Series([10, 20], index=["a", None]), index=pd.Index([None, np.nan], dtype=object)).tolist())
# None, NaN and NaT stay three labels in a union of object indexes, missing labels sorted last
p6 = lambda: pd.Series([1, 2, 3], index=pd.Index([None, np.nan, "a"], dtype=object))
q6 = lambda: pd.Series([10, 11, 12], index=pd.Index([pd.NaT, np.nan, "a"], dtype=object))
case("union-missing.frame", lambda: (lambda d: (d.index.tolist(), d["p"].tolist(), d["q"].tolist()))(pd.DataFrame({"p": p6(), "q": q6()})))
case("union-missing.add", lambda: (lambda r: (r.index.tolist(), r.tolist()))(p6().add(q6(), fill_value=0)))
for nm, lab in [("nat", pd.NaT), ("none", None), ("nan", np.nan)]:
    case("join-order.%s" % nm, lambda lab=lab: (lambda r: (r.index.tolist(), r.tolist()))(pd.Series([1, 2], index=pd.Index([lab, "a"], dtype=object)).add(pd.Series([10], index=["b"]), fill_value=0)))
case("join-order.nat-none", lambda: (lambda r: (r.index.tolist(), r.tolist()))(pd.Series([1, 2, 3], index=pd.Index([pd.NaT, None, "a"], dtype=object)).add(pd.Series([10], index=["b"]), fill_value=0)))
# a Series key keeps its dtype: an object Series of ints matches a bool index, an int64 one doesn't
s8 = lambda: pd.Series([10, 20], index=[False, True])
case("series-key.object-ints-bool-index", lambda: s8().loc[pd.Series([0, 1], dtype=object)].tolist())
case("series-key.object-index-ints-bool-index", lambda: s8().loc[pd.Index([0, 1], dtype=object)].tolist())
case("series-key.int64-bool-index", lambda: s8().loc[pd.Series([0, 1])].tolist())
case("series-key.list-bool-index", lambda: s8().loc[[0, 1]].tolist())
# DataFrame(dict, columns=): each column looked up among the dict's keys by get_loc
fr2 = lambda d: (d.index.tolist(), d.columns.tolist(), [d[c].tolist() for c in d.columns], [str(t) for t in d.dtypes])
case("dict-columns.int-key-bool-column", lambda: fr2(pd.DataFrame({0: [7]}, columns=[False], index=[0])))
case("dict-columns.mixed", lambda: fr2(pd.DataFrame({0: [7], 1: [8]}, columns=[1, False])))
case("dict-columns.float-key", lambda: fr2(pd.DataFrame({1.0: [7]}, columns=[1])))
case("dict-columns.bool-key-int-column", lambda: fr2(pd.DataFrame({True: [7]}, columns=[1])))
# the Index given as columns= stays the frame's for rows of dicts, lists and arrays
c10 = pd.Index(["x"], name="cols")
for nm, mk in [("dicts", lambda: pd.DataFrame([{"x": 1}], columns=c10)), ("lists", lambda: pd.DataFrame([[1]], columns=c10)),
               ("array", lambda: pd.DataFrame(np.array([[1]]), columns=c10)), ("empty", lambda: pd.DataFrame([], columns=c10))]:
    case("columns-index.%s" % nm, lambda mk=mk: (lambda d: (d.columns is c10, d.columns.name))(mk()))
# a union of object indexes: one None, then NaN and NaT where only one side has them
case("union-missing.none-both", lambda: (lambda d: (d.index.tolist(), d["p"].tolist(), d["q"].tolist()))(pd.DataFrame({"p": pd.Series([1, 2, 3], index=pd.Index([None, pd.NaT, "a"], dtype=object)), "q": pd.Series([10, 11, 12], index=pd.Index([None, np.nan, "b"], dtype=object))})))
case("union-missing.none-both-add", lambda: (lambda r: (r.index.tolist(), r.tolist()))(pd.Series([1, 2, 3], index=pd.Index([None, pd.NaT, "a"], dtype=object)).add(pd.Series([10, 11, 12], index=pd.Index([None, np.nan, "b"], dtype=object)), fill_value=0)))
# DataFrame([], index=, columns=): all missing cells, object unless a dtype is given
st6 = lambda d: (d.index.tolist(), d.columns.tolist(), [d[c].tolist() for c in d.columns], [str(t) for t in d.dtypes])
case("empty-list.cell", lambda: pd.DataFrame([], index=["r"], columns=pd.Index(["x"], name="cols")).iloc[0, 0])
case("empty-list.columns", lambda: st6(pd.DataFrame([], index=["r"], columns=["x"])))
case("empty-list.no-columns", lambda: st6(pd.DataFrame([], index=["r", "s"])))
case("empty-list.no-index", lambda: st6(pd.DataFrame([], columns=["x"])))
case("empty-list.dtype", lambda: st6(pd.DataFrame([], index=["r"], columns=["x"], dtype="float64")))
case("empty-dict.columns", lambda: st6(pd.DataFrame({}, index=["r"], columns=["x"])))
# .loc reads take no Python bool as a slice bound (numpy bools and setting do)
for nm, mk, k in [("int", lambda: pd.Series([10, 20]), slice(False, True)), ("int-start", lambda: pd.Series([10, 20]), slice(0, True)),
                  ("float", lambda: pd.Series([10, 20], index=[1.0, 2.0]), slice(False, True)),
                  ("str", lambda: pd.Series([10, 20], index=["a", "b"]), slice(False, True)),
                  ("bool", lambda: pd.Series([10, 20], index=[False, True]), slice(False, True)),
                  ("bool-index-ints", lambda: pd.Series([10, 20], index=[False, True]), slice(0, 1)),
                  ("numpy-bools", lambda: pd.Series([10, 20]), slice(np.False_, np.True_)),
                  ("object", lambda: pd.Series([10, 20], index=pd.Index([0, "a"], dtype=object)), slice(False, "a"))]:
    case("bool-slice.%s" % nm, lambda mk=mk, k=k: mk().loc[k].tolist())
case("bool-slice.frame", lambda: pd.DataFrame({"a": [1, 2]}).loc[False:True])
case("bool-slice.set", lambda: (lambda s: (s.loc.__setitem__(slice(False, True), 5), s.tolist())[1])(pd.Series([10, 20])))
# a DatetimeIndex finds NaT at NaT (reindexing, aligning and looking up)
sdt = lambda: pd.Series([10, 20], index=pd.DatetimeIndex(["2020-01-01", pd.NaT]))
case("datetime-nat.frame-same", lambda: pd.DataFrame({"x": sdt()}, index=pd.DatetimeIndex(["2020-01-01", pd.NaT]))["x"].tolist())
case("datetime-nat.frame-reordered", lambda: pd.DataFrame({"x": sdt()}, index=pd.DatetimeIndex([pd.NaT, "2020-01-01"]))["x"].tolist())
case("datetime-nat.reindex", lambda: pd.Series(sdt(), index=pd.DatetimeIndex([pd.NaT])).tolist())
case("datetime-nat.loc", lambda: sdt().loc[pd.NaT])
case("datetime-nat.add", lambda: (lambda r: (r.index.tolist(), r.tolist()))(sdt().add(pd.Series([1], index=pd.DatetimeIndex([pd.NaT])), fill_value=0)))
case("datetime-nat.object-target", lambda: pd.Series(sdt(), index=pd.Index([pd.NaT], dtype=object)).tolist())
case("datetime-nat.none-nan-target", lambda: pd.Series(sdt(), index=pd.Index([None, np.nan], dtype=object)).tolist())
# an object target's strings are no times (a str target's are parsed)
sd2 = lambda: pd.Series([10, 20], index=pd.DatetimeIndex(["2020-01-01", "2020-01-02"]))
case("datetime-str.object-target", lambda: pd.DataFrame({"x": sd2()}, index=pd.Index([pd.Timestamp("2020-01-01"), "2020-01-01"], dtype=object))["x"].tolist())
case("datetime-str.object-target-reordered", lambda: pd.Series(sd2(), index=pd.Index(["2020-01-02", pd.Timestamp("2020-01-01")], dtype=object)).tolist())
case("datetime-str.str-target", lambda: pd.Series(sd2(), index=["2020-01-02"]).tolist())
case("datetime-str.loc", lambda: sd2().loc["2020-01-02"])
case("datetime-str.loc-list", lambda: sd2().loc[["2020-01-02"]].tolist())
# a mask of bools and missing values (an object Series, Index or array; a list by .iloc): pandas' ValueError
sbn = lambda: pd.Series([10, 20], index=pd.Index([True, None], dtype=object))
for nm, mk in [("series", lambda: pd.Series([True, None], dtype=object)), ("index", lambda: pd.Index([True, None], dtype=object)),
               ("array", lambda: np.array([True, None], dtype=object)), ("list", lambda: [True, None]),
               ("index-nan", lambda: pd.Index([np.nan, np.nan], dtype=object))]:
    case("na-mask.loc-%s" % nm, lambda mk=mk: sbn().loc[mk()].tolist())
    case("na-mask.bracket-%s" % nm, lambda mk=mk: sbn()[mk()].tolist())
    case("na-mask.iloc-%s" % nm, lambda mk=mk: sbn().iloc[mk()].tolist())
dbn = lambda: pd.DataFrame({"x": [10, 20]}, index=pd.Index([True, None], dtype=object))
case("na-mask.frame-bracket", lambda: dbn()[pd.Series([True, None], dtype=object, index=dbn().index)].shape)
case("na-mask.frame-loc", lambda: dbn().loc[pd.Index([True, None], dtype=object), "x"].tolist())
# a dict of Series: the others' labels inferred again (floats never match a bool label)
case("union-missing.bool-float", lambda: (lambda d: (d.index.tolist(), d["p"].tolist(), d["q"].tolist()))(pd.DataFrame({"p": pd.Series([1, 2], index=[False, True]), "q": pd.Series([10, 11], index=[1.0, np.nan])})))
# DataFrame([] or {}, index=, columns=, dtype=an integer): float64 NaN cells where there are rows (pandas falls back)
for nm, dt in [("int64", "int64"), ("int8", "int8"), ("int", int), ("uint16", "uint16")]:
    case("empty-list.dtype-%s" % nm, lambda dt=dt: st6(pd.DataFrame([], index=["r"], columns=["x"], dtype=dt)))
    case("empty-dict.dtype-%s" % nm, lambda dt=dt: st6(pd.DataFrame({}, index=["r"], columns=["x"], dtype=dt)))
case("empty-list.dtype-int64-no-rows", lambda: st6(pd.DataFrame([], columns=["x"], dtype="int64")))
# a dict of Series: the others' labels appended into an Index that infers its dtype again ([1, None]: 1.0 and NaN,
# which no None label matches; ints, floats and NaN: float64; strings and missing values: str)
ufr = lambda **kw: (lambda d: (d.index.tolist(), str(d.index.dtype), [d[c].tolist() for c in d.columns]))(pd.DataFrame(kw))
case("union-infer.bool-object-none", lambda: ufr(x=S([False, True]), y=S(pd.Index([1, None], dtype=object), [8, 9])))
case("union-infer.object-ints-none", lambda: ufr(x=S(pd.Index([1, 2], dtype=object)), y=S(pd.Index([2, None], dtype=object), [8, 9])))
case("union-infer.object-str-missing", lambda: ufr(x=S(pd.Index(["a", None], dtype=object)), y=S(pd.Index([np.nan, "a"], dtype=object), [8, 9])))
case("union-infer.bool-object-bools", lambda: ufr(x=S([False, True]), y=S(pd.Index([True, None], dtype=object), [8, 9])))
# outer joins: labels merged from an object index infer their dtype again (pandas' _with_infer), unless one side's
# labels are the result
jfr = lambda a, b: (lambda r: (r.index.tolist(), str(r.index.dtype), r.tolist()))(a.add(b, fill_value=0))
case("join-infer.int-object-bool", lambda: jfr(S([1, 2]), S(pd.Index([0, True], dtype=object), [10, 11])))
case("join-infer.object-bool-int", lambda: jfr(S(pd.Index([0, True], dtype=object), [10, 11]), S([1, 2])))
case("join-infer.int-object-bool.get-loc-false", lambda: S([1, 2]).add(S(pd.Index([0, True], dtype=object), [10, 11]), fill_value=0).index.get_loc(False))
case("join-infer.float-object-ints", lambda: jfr(S([1.5, 2.0]), S(pd.Index([0, 1], dtype=object))))
case("join-infer.object-object-ints", lambda: jfr(S(pd.Index([0, 1], dtype=object)), S(pd.Index([2, 3], dtype=object))))
case("join-infer.object-object-bools", lambda: jfr(S(pd.Index([True], dtype=object)), S(pd.Index([False], dtype=object))))
case("join-infer.int-object-subset", lambda: jfr(S([0, 1, 2]), S(pd.Index([0, 1], dtype=object))))
case("join-infer.int-object-strings", lambda: jfr(S([1, 2]), S(pd.Index(["a", "b"], dtype=object))))
# a dict of Series: the others' labels appended into an Index that infers its dtype again (strings and None: a str index,
# whose NaN the first's NaN label matches)
O_ = lambda v: pd.Index(v, dtype=object)
case("union-infer.nan-str-none", lambda: ufr(x=S(O_([np.nan]), [8]), y=S(O_(["a", None]), [8, 9])))
case("union-infer.none-str-nan", lambda: ufr(x=S(O_([None]), [8]), y=S(O_(["a", np.nan]), [8, 9])))
case("union-infer.nan-ints-none", lambda: ufr(x=S(O_([np.nan]), [8]), y=S(O_([1, None]), [8, 9])))
case("union-infer.nan-str-two", lambda: ufr(x=S(O_([np.nan, "b"]), [8, 7]), y=S(O_(["a", None]), [8, 9])))
case("union-infer.nan-str-none-nan", lambda: ufr(x=S(O_([np.nan]), [8]), y=S(O_(["a", None, np.nan]), [8, 9, 7])))
case("union-infer.nan-bool-none", lambda: ufr(x=S(O_([np.nan]), [8]), y=S(O_([True, None]), [8, 9])))
