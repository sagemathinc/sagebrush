# Which rows, keys and columns a groupby has, as pandas 3.1: min_count, missing and object keys, a list of one key,
# a frame's own column as the key, agg's functions and names, and an object column's reductions.
import warnings

import numpy as np
import pandas as pd
from _cases import case as _case


def case(name, f):
    # (a frame as its lines: an index's name leaves spaces at the end of its own)
    def lines():
        r = f()
        return [line.rstrip() for line in repr(r).split("\n")] if isinstance(r, (pd.Series, pd.DataFrame)) else r
    _case(name, lines)

nan = float("nan")


def pairs(g):
    return [(k, v.index.tolist()) for k, v in g]


d = pd.DataFrame({"k": ["b", "a", "b", None, "c"], "v": [1.5, 2.0, nan, 4.0, nan], "n": [1, 2, 3, 4, 5],
                  "s": ["x", "y", None, "z", None], "b": [True, False, True, True, False]})
for m in (0, 1, 2, 3):
    case("min_count.%d" % m, lambda: d.groupby("k").sum(min_count=m))
    for c in ("v", "n", "s", "b"):
        case("min_count.%s.%d" % (c, m), lambda: d.groupby("k")[c].sum(min_count=m))
case("min_count.negative", lambda: d.groupby("k")["v"].sum(min_count=-1))
case("numeric_only.str", lambda: d.groupby("k")["s"].sum(numeric_only=True))

v = pd.Series([1, 2, 3, 4])
KEYS = {"object-str": pd.Series(["b", None, "a", None], dtype=object), "object-int": pd.Series([2, None, 1, 2], dtype=object),
        "object-bool": pd.Series([None, True, None, False], dtype=object), "str": pd.Series(["b", None, "a", None]),
        "float": pd.Series([2.0, nan, 1.0, nan]), "object-whole": pd.Series([2, 1, 2, 1], dtype=object)}
for name, k in KEYS.items():
    for dropna in (True, False):
        for sort in (True, False):
            case("keys.%s.%s.%s" % (name, dropna, sort), lambda: v.groupby(k, dropna=dropna, sort=sort).sum())
        case("keys.%s.%s.pairs" % (name, dropna), lambda: pairs(v.groupby(k, dropna=dropna)))
case("keys.none-list", lambda: v.groupby(["a", None, "a", None], dropna=False).sum())
case("get_group.nan", lambda: v.groupby(KEYS["float"], dropna=False).get_group(nan))

case("listed.pairs", lambda: pairs(d.groupby(["k"])))
case("listed.get_group", lambda: d.groupby(["k"]).get_group(("b",)))
case("listed.get_group.scalar", lambda: d.groupby(["k"]).get_group("b"))
case("listed.sum", lambda: d.groupby(["k"])["n"].sum())

case("own.series", lambda: d.groupby(d["k"]).count())
case("own.loc", lambda: d.groupby(d.loc[:, "k"]).count())
case("own.loc-list", lambda: d.groupby(d.loc[[0, 1, 2, 3, 4], "k"]).count())
case("own.loc-mask", lambda: d.groupby(d.loc[[True] * 5, "k"]).count())
case("own.copy", lambda: d.groupby(d["k"].copy())["n"].sum())
case("own.changed", lambda: d.groupby(d["n"] + 1).count())
case("own.as_index", lambda: d.groupby(d["k"], as_index=False).count())
case("own.agg", lambda: d.groupby(d["k"]).agg({"k": "count", "n": "sum"}))
case("ambiguous", lambda: pd.DataFrame({"k": [1, 2], "v": [3, 4]}, index=pd.Index([5, 6], name="k")).groupby("k").sum())
case("missing-column", lambda: d.groupby("k")[["v"]].agg({"n": "sum"}))
case("size.as_index", lambda: d.groupby("k", as_index=False)["n"].size())
case("size.agg", lambda: d.groupby("k").agg("size"))

e = pd.DataFrame({"k": [0, 0, 1, 1], "f": [1e16, 1.0, -1e16, 1.0], "f32": pd.Series([0.1, 0.2, nan, 0.4], dtype="float32"),
                  "i8": pd.Series([100, 27, 100, 100], dtype="int8"), "o": pd.Series(["x", "y", "z", "w"], dtype=object)})
for fn in (np.sum, np.mean, np.min, np.max):
    for c in ("f", "f32", "i8"):
        case("agg.%s.%s" % (fn.__name__.lstrip("a"), c), lambda: e.groupby("k")[c].agg(fn))
    case("agg.%s" % fn.__name__.lstrip("a"), lambda: e.groupby("k")[["f", "i8"]].agg(fn))
case("agg.list", lambda: e.groupby("k")["f"].agg(["sum", np.max, lambda x: x.iloc[0], lambda x: len(x)]))
case("agg.list.one", lambda: e.groupby("k")["f"].agg([lambda x: x.iloc[0]]))
case("agg.named", lambda: e.groupby("k").agg(a=("f", "sum"), b=("i8", np.max), c=("k", "count")))
case("agg.narrow", lambda: e.groupby("k")["i8"].agg(lambda x: x.iloc[0]))
for op in ("sum", "min", "max", "count"):
    case("object.%s" % op, lambda: getattr(e.groupby("k")["o"], op)())
    case("object.frame.%s" % op, lambda: getattr(e.groupby("k")[["o"]], op)())
w = pd.Series([1, None, 2, None], dtype=object)
for op in ("sum", "min", "max", "count"):
    case("object.missing.%s" % op, lambda: getattr(w.groupby([0, 1, 0, 0]), op)())
# (no groups: the function is never called, and the column's dtype stays)
z = e.iloc[:0]
for fn in (np.sum, np.mean, len, lambda x: 1):
    for c in ("f", "f32", "i8", "o"):
        case("empty.%s" % c, lambda: str(z.groupby("k")[c].agg(fn).dtype))
    case("empty.list", lambda: str(z.groupby("k")["i8"].agg([fn]).dtypes.iloc[0]))
    case("empty.dict", lambda: str(z.groupby("k").agg({"f32": fn}).dtypes.iloc[0]))
    case("empty.named", lambda: str(z.groupby("k").agg(y=("i8", fn)).dtypes.iloc[0]))
case("empty.no-key", lambda: str(e["i8"].groupby(pd.Series([None] * 4)).agg(np.sum).dtype))
case("mean.overflow", lambda: pd.Series([1e308, 1e308, 1.0, nan]).groupby([0, 0, 0, 1]).mean())
