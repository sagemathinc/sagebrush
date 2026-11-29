# A sort by several keys, one of object numbers and strings (the numbers first), an object Series of strings
# sorted into a new order becoming a str Series, and horizontal concat: only Series ignoring verify_integrity, a
# repeated index label rejected even where the result has none of its labels, and an aligned column keeping its
# object, str or category dtype, all as pandas'.
import datetime
import warnings
import pandas as pd
from _cases import case, dtypes

warnings.simplefilter("ignore")


def by_two(k, **kw):
    f = pd.DataFrame({"k": pd.Series(k, dtype="object"), "t": [0] * len(k)})
    return lambda: f.sort_values(["k", "t"], **kw)


for k in ([1, "x"], ["x", 1], [2, "a", 1, "b"], ["b", 2.5, None, "a", 1], [1.5, "a", True, 0],
          ["a", None, 1, "a", 1.0], [datetime.date(2020, 1, 1), "a"], [None, "x", 1], ["b", "a"], [3, 1, 2]):
    for kw in ({}, {"ascending": False}, {"na_position": "first"}, {"ascending": [False, True], "na_position": "first"}):
        case("sort-two-%r-%r" % (k, kw), by_two(k, **kw))
case("sort-two-unordered", by_two([1, datetime.date(2020, 1, 1)]))
case("sort-two-unordered-str", by_two([1, datetime.date(2020, 1, 1), "a"]))
case("sort-two-second-key", lambda: pd.DataFrame({"a": [0, 0, 1], "k": ["x", 1, 2]}).sort_values(["a", "k"]))
case("sort-two-ties", lambda: pd.DataFrame({"k": [1, "x", 1, "x"], "t": [3, 2, 1, 0]}).sort_values(["k", "t"]))
case("sort-one-list-mixed", lambda: pd.DataFrame({"k": [1, "x"], "t": [0, 0]}).sort_values(["k"]))
case("sort-series-mixed", lambda: pd.Series(["b", "a", 1], dtype="object").sort_values(kind="stable"))


def sorted_object(vals, **kw):
    def f():
        s = pd.Series(vals, dtype="object").sort_values(kind="stable", **kw)
        return str(s.dtype), s.tolist(), s.index.tolist()
    return f


for vals in (["b", "a", None], ["a", "b", None], ["a", "b"], ["b", "a"], [None, "a", "b"], ["b", None, "a"],
             ["b", "a", float("nan")], ["b", None], [2, 1, None], [2, 1], [2.0, 1.0], [True, False], [], ["a"],
             [None], [None, None], ["b", "a", pd.NaT]):
    for kw in ({}, {"ascending": False}, {"na_position": "first"}, {"ignore_index": True}):
        case("sort-object-%r-%r" % (vals, kw), sorted_object(vals, **kw))
case("sort-str", sorted_object(["b", "a", None]))
case("sort-str-dtype", lambda: pd.Series(["b", "a", None], dtype="str").sort_values(kind="stable"))
case("sort-object-repr", lambda: pd.Series(["b", "a", None], dtype="object").sort_values(kind="stable"))
case("sort-frame-object", lambda: dtypes(pd.DataFrame({"k": pd.Series(["b", "a", None], dtype="object")})
                                         .sort_values("k", kind="stable")))


def concat(objs, **kw):
    def f():
        r = pd.concat(objs, axis=1, **kw)
        return r, dtypes(r), [r.iloc[:, j].tolist() for j in range(r.shape[1])]
    return f


S, F = pd.Series, pd.DataFrame
a, b, u = S([1], name="k"), S([2], name="k"), S([3])
fa, fb = F({"k": [1]}), F({"k": [2]})
case("verify-series", concat([a, b], verify_integrity=True))
case("verify-series-unnamed", concat([u, S([4])], verify_integrity=True))
case("verify-series-mixed-names", concat([a, u, b], verify_integrity=True))
case("verify-series-ignore", concat([a, b], verify_integrity=True, ignore_index=True))
case("verify-series-inner", concat([a, b], verify_integrity=True, join="inner"))
case("verify-frames", concat([fa, fb], verify_integrity=True))
case("verify-series-frame", concat([a, fb], verify_integrity=True))
case("verify-frame-series", concat([fa, b], verify_integrity=True))
case("verify-rows-series", lambda: pd.concat([a, b], verify_integrity=True))
case("verify-frames-distinct", concat([fa, F({"j": [2]})], verify_integrity=True))
case("verify-frames-before-rows", concat([F({"a": [1, 2]}, index=[0, 0]), F({"a": [3]}, index=[1])], verify_integrity=True))
case("verify-frames-before-rows-inner", concat([F({"a": [1, 2]}, index=[0, 0]), F({"a": [3]}, index=[1])], join="inner",
                                               verify_integrity=True))

d00, d1 = S([1, 2], index=[0, 0]), S([3], index=[1])
case("dup-inner-empty", concat([d00, d1], join="inner"))
case("dup-inner-empty-second", concat([d1, d00], join="inner"))
case("dup-inner-avoided", concat([S([1, 2, 5], index=[0, 0, 1]), d1], join="inner"))
case("dup-inner-hit", concat([S([1, 2, 5], index=[0, 0, 1]), S([3, 4], index=[0, 1])], join="inner"))
case("dup-outer", concat([d00, d1]))
case("dup-outer-sort", concat([d00, d1], sort=True))
case("dup-same", concat([d00, S([3, 4], index=[0, 0])]))
case("dup-same-inner", concat([d00, S([3, 4], index=[0, 0])], join="inner"))
case("dup-same-inner-three", concat([d00, S([3, 4], index=[0, 0]), S([5, 6], index=[0, 0])], join="inner"))
case("dup-alone-inner", concat([d00], join="inner"))
case("dup-frames-inner-empty", concat([F({"a": [1, 2]}, index=[0, 0]), F({"b": [3]}, index=[1])], join="inner"))
case("dup-frames-outer", concat([F({"a": [1, 2]}, index=[0, 0]), F({"b": [3]}, index=[1])]))
case("dup-frames-same", concat([F({"a": [1, 2]}, index=[0, 0]), F({"b": [3, 4]}, index=[0, 0])]))
case("dup-frames-same-inner", concat([F({"a": [1, 2]}, index=[0, 0]), F({"b": [3, 4]}, index=[0, 0])], join="inner"))
case("dup-frames-inner-hit", concat([F({"a": [1, 2, 5]}, index=[0, 0, 1]), F({"b": [3]}, index=[1])], join="inner"))
case("dup-mixed-inner-empty", concat([d00, F({"b": [3]}, index=[1])], join="inner"))
case("dup-empty-inner", concat([d00, S([], dtype="float64")], join="inner"))
case("dup-both-inner", concat([d00, S([3, 4], index=[1, 1])], join="inner"))
case("dup-inner-ignore", concat([d00, d1], join="inner", ignore_index=True))
case("dup-labels-str", concat([S([1, 2], index=["a", "a"]), S([3], index=["b"])], join="inner"))
case("unique-inner-empty", concat([S([1, 2], index=[0, 1]), S([3], index=[2])], join="inner"))
case("unique-reordered", concat([S([1, 2], index=[0, 1]), S([3, 4], index=[1, 0])]))

D = datetime.datetime
aligned = [
    ("object-None", S([None, 2], dtype="object")),
    ("object-str", S(["a", None], dtype="object")),
    ("object-nan", S([float("nan"), "a"], dtype="object")),
    ("object-all-None", S([None, None], dtype="object")),
    ("object-int", S([1, 2], dtype="object")),
    ("object-bool", S([True, False], dtype="object")),
    ("str", S(["a", "b"])),
    ("str-nan", S(["a", None])),
    ("str-all-nan", S([None, None], dtype="str")),
    ("int", S([1, 2])),
    ("int32", S([1, 2]).astype("int32")),
    ("bool", S([True, False])),
    ("float32", S([1, 2], dtype="float32")),
    ("datetime", S([D(2020, 1, 1), D(2021, 1, 1)])),
    ("category", S(["a", "b"], dtype="category")),
]
for name, s in aligned:
    case("align-%s" % name, concat([s, S([3], index=[2], dtype="object")]))
    case("align-%s-second" % name, concat([S([3], index=[2], dtype="object"), s]))
    case("align-%s-frame" % name, concat([F({"x": s}), F({"y": [3]}, index=[2])]))
    case("align-%s-inner" % name, concat([s, S([3, 4], index=[1, 0])], join="inner"))
    case("align-%s-empty" % name, concat([s, S([], dtype="float64")], join="inner"))
