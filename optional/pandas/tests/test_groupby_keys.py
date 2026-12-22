# groupby's keys: a GroupBy keeps the keys it was made with (a later write to the frame's key column, or to the
# Series given as the key, doesn't relabel its groups, while the values it aggregates are read when it does), an
# Index of one key per row, a selection of repeated column labels, integer sums that wrap in int64 as pandas'
# (no warning, so none under warnings-as-errors either), and the key's column of an unnamed key with as_index=False.
import warnings

import numpy as np
import pandas as pd
from _cases import case


def items(s):
    return [(k, v) for k, v in s.items()]


def frame(d):
    return [(str(k), str(c.dtype), c.tolist()) for k, c in d.items()] + [d.index.tolist(), d.index.name]


# --- the keys as they were when grouped ------------------------------------------------------------------------
def relabel_size():
    d = pd.DataFrame({"k": [0, 0]})
    g = d.groupby("k")
    d.loc[0, "k"] = 1
    return items(g.size())


def relabel_sum():
    d = pd.DataFrame({"k": [0, 0, 1], "v": [1, 2, 3]})
    g = d.groupby("k")
    d.loc[1, "k"] = 1
    return frame(g.sum())


def values_live():
    # (the values are read when aggregated: a write to v shows)
    d = pd.DataFrame({"k": [0, 0, 1], "v": [1, 2, 3]})
    g = d.groupby("k")
    d.loc[0, "v"] = 10
    return frame(g.sum())


def column_replaced():
    d = pd.DataFrame({"k": [0, 0, 1], "v": [1, 2, 3]})
    g = d.groupby("k")
    d["k"] = [5, 5, 5]
    d["v"] = [7, 8, 9]
    return frame(g.sum())


def selected_after_write():
    d = pd.DataFrame({"k": ["a", "b", "a"], "v": [1.5, 2.5, 3.5]})
    gv = d.groupby("k")["v"]
    d.loc[2, "k"] = "b"
    return items(gv.mean())


def series_key_written():
    s = pd.Series([1, 2, 3])
    k = pd.Series([0, 0, 1])
    g = s.groupby(k)
    k[0] = 1
    s[2] = 100
    return items(g.sum())


def iterate_after_write():
    d = pd.DataFrame({"k": [0, 0, 1], "v": [1, 2, 3]})
    g = d.groupby("k")
    d.loc[2, "k"] = 0
    return [(lab, part["v"].tolist(), part["k"].tolist()) for lab, part in g]


def get_group_after_write():
    d = pd.DataFrame({"k": ["x", "y"], "v": [1, 2]})
    g = d.groupby("k")
    d.loc[0, "k"] = "y"
    return g.get_group("x")["v"].tolist()


def as_index_false_after_write():
    d = pd.DataFrame({"k": [0, 0, 1], "v": [1, 2, 3]})
    g = d.groupby("k", as_index=False)
    d.loc[0, "k"] = 9
    return frame(g.sum())


def index_level_after_write():
    d = pd.DataFrame({"v": [1, 2, 3]}, index=pd.Index([0, 0, 1], name="i"))
    g = d.groupby(level=0)
    d.index = [1, 1, 1]
    return frame(g.sum())


case("relabel-size", relabel_size)
case("relabel-sum", relabel_sum)
case("values-live", values_live)
case("column-replaced", column_replaced)
case("selected-after-write", selected_after_write)
case("series-key-written", series_key_written)
case("iterate-after-write", iterate_after_write)
case("get-group-after-write", get_group_after_write)
case("as-index-false-after-write", as_index_false_after_write)
case("index-level-after-write", index_level_after_write)

# --- an Index as the key ----------------------------------------------------------------------------------------
case("index-key", lambda: pd.Series([2]).groupby(pd.Index([0])).sum().tolist())
case("index-key-named", lambda: (lambda r: (items(r), r.index.name))(
    pd.Series([2, 3, 4]).groupby(pd.Index(["a", "b", "a"], name="g")).sum()))
case("index-key-frame", lambda: frame(pd.DataFrame({"v": [1, 2, 3]}).groupby(pd.Index([1, 1, 2], name="g")).sum()))
case("index-key-list", lambda: pd.Series([2]).groupby([pd.Index([0])]).sum().tolist())
case("index-key-range", lambda: items(pd.Series([2, 3]).groupby(pd.RangeIndex(2)).sum()))
case("index-key-length", lambda: pd.Series([2, 3]).groupby(pd.Index([0])).sum())
case("index-key-mean", lambda: items(pd.Series([1.0, 2.0, 4.0]).groupby(pd.Index([1, 0, 1])).mean()))
case("index-key-sort-false", lambda: items(pd.Series([1, 2, 3]).groupby(pd.Index([2, 1, 2]), sort=False).sum()))
case("index-key-as-index-false", lambda: frame(pd.DataFrame({"v": [1, 2, 3]}).groupby(pd.Index([1, 1, 2]), as_index=False).sum()))
case("array-key-as-index-false", lambda: frame(pd.DataFrame({"v": [1, 2, 3]}).groupby(np.array([1, 1, 2]), as_index=False).sum()))
case("series-key-as-index-false", lambda: frame(pd.DataFrame({"v": [1, 2, 3]}).groupby(pd.Series([1, 1, 2]), as_index=False).sum()))
case("named-series-key-as-index-false", lambda: frame(pd.DataFrame({"v": [1, 2, 3]}).groupby(pd.Series([1, 1, 2], name="s"), as_index=False).sum()))

# --- repeated column labels selected by a list --------------------------------------------------------------------
rep = pd.DataFrame([[0, 1, 2], [0, 3, 4], [5, 6, 7]], columns=["k", "v", "v"])
case("repeated-sum", lambda: frame(rep.groupby("k")[["v"]].sum()))
case("repeated-mean", lambda: frame(rep.groupby("k")[["v"]].mean()))
case("repeated-twice", lambda: list(rep.groupby("k")[["v", "v"]].sum().columns))
case("repeated-with-other", lambda: frame(pd.DataFrame([[0, 1, 2, 3]], columns=["k", "v", "w", "v"]).groupby("k")[["v", "w"]].sum()))
case("repeated-max-as-index-false", lambda: frame(rep.groupby("k", as_index=False)[["v"]].max()))
case("unique-list-control", lambda: frame(pd.DataFrame({"k": [0, 0], "v": [1, 2], "w": [3, 4]}).groupby("k")[["w", "v"]].sum()))
case("missing-label", lambda: rep.groupby("k")[["z"]])


# --- integer sums wrap in int64 ------------------------------------------------------------------------------------
def strict(fn):
    with warnings.catch_warnings():
        warnings.simplefilter("error", RuntimeWarning)
        return fn()


def recorded(fn):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r = fn()
    return r, ["%s: %s" % (x.category.__name__, x.message) for x in w]


low = pd.Series([-2 ** 63, -2 ** 63])
case("wrap-agg-np-sum", lambda: strict(lambda: low.groupby([0, 0]).agg(np.sum).tolist()))
case("wrap-sum", lambda: strict(lambda: low.groupby([0, 0]).sum().tolist()))
case("wrap-sum-recorded", lambda: recorded(lambda: low.groupby([0, 0]).sum().tolist()))
case("wrap-run", lambda: strict(lambda: pd.Series([2 ** 62] * 3).groupby([0, 0, 0]).sum().tolist()))
case("wrap-unordered", lambda: strict(lambda: pd.Series([2 ** 62, 2 ** 62, 1, 2 ** 62]).groupby([0, 0, 1, 0]).sum().tolist()))
case("wrap-unordered-agg", lambda: strict(lambda: pd.Series([2 ** 62, 2 ** 62, 1, 2 ** 62]).groupby([0, 0, 1, 0]).agg(np.sum).tolist()))
case("wrap-frame", lambda: strict(lambda: frame(pd.DataFrame({"k": [1, 0, 1], "v": [2 ** 62, 5, 2 ** 62]}).groupby("k").sum())))
case("mean-no-wrap", lambda: strict(lambda: pd.Series([2 ** 62, 2 ** 62]).groupby([0, 0]).mean().tolist()))
case("int8-sum-widens", lambda: strict(lambda: (lambda r: (str(r.dtype), r.tolist()))(pd.Series([100, 100]).astype("int8").groupby([0, 0]).sum())))
case("small-sum-control", lambda: strict(lambda: pd.Series([1, 2, 3]).groupby([0, 1, 0]).sum().tolist()))

# --- as_index=False: the key's column only where the result has no column of its label -----------------------------
idx_col = pd.DataFrame({"index": [3, 4], "v": [5, 6]})
gv = pd.DataFrame({"g": [1, 2], "v": [5, 6]})
case("index-column-array-key", lambda: frame(idx_col.groupby(np.array([0, 1]), as_index=False).sum()))
case("index-column-witness", lambda: type(idx_col.groupby(np.array([0, 1]), as_index=False).sum()["index"]).__name__)
case("index-column-series-key", lambda: frame(idx_col.groupby(pd.Series([0, 1]), as_index=False).sum()))
case("index-column-index-key", lambda: frame(idx_col.groupby(pd.Index([0, 1]), as_index=False).sum()))
case("index-column-mean", lambda: frame(idx_col.groupby(np.array([0, 0]), as_index=False).mean()))
case("index-column-agg", lambda: frame(idx_col.groupby(np.array([0, 0]), as_index=False).agg("sum")))
case("index-column-count", lambda: frame(idx_col.groupby(np.array([0, 1]), as_index=False).count()))
case("index-column-max", lambda: frame(idx_col.groupby(np.array([0, 1]), as_index=False).max()))
case("index-column-size", lambda: frame(idx_col.groupby(np.array([0, 1]), as_index=False).size()))
case("index-column-select-v", lambda: frame(idx_col.groupby(np.array([0, 1]), as_index=False)["v"].sum()))
case("index-column-select-index", lambda: frame(idx_col.groupby(np.array([0, 1]), as_index=False)["index"].sum()))
case("index-column-select-list", lambda: frame(idx_col.groupby(np.array([0, 1]), as_index=False)[["v"]].sum()))
case("named-index-key-match", lambda: frame(gv.groupby(pd.Index([0, 1], name="g"), as_index=False).sum()))
case("named-index-key-other", lambda: frame(pd.DataFrame({"h": [1, 2], "v": [5, 6]}).groupby(pd.Index([0, 1], name="g"), as_index=False).sum()))
case("named-series-key-match", lambda: frame(gv.groupby(pd.Series([0, 1], name="g"), as_index=False).sum()))
case("named-series-key-match-v", lambda: frame(gv.groupby(pd.Series([0, 1], name="v"), as_index=False).sum()))
case("named-index-key-select-key", lambda: frame(gv.groupby(pd.Index([0, 1], name="g"), as_index=False)["g"].sum()))
case("column-key-select-key", lambda: frame(gv.groupby("g", as_index=False)["g"].sum()))
case("column-key-select-key-list", lambda: frame(gv.groupby("g", as_index=False)[["g", "v"]].sum()))
case("series-named-index", lambda: frame(pd.Series([1, 2], name="index").groupby(np.array([0, 1]), as_index=False).sum()))
case("series-unnamed-control", lambda: frame(pd.Series([1, 2]).groupby(np.array([0, 1]), as_index=False).sum()))

# --- missing labels in a selection: each once -----------------------------------------------------------------------
one = pd.DataFrame({"k": [1]})
case("missing-repeated", lambda: one.groupby("k")[["b", "b"]])
case("missing-repeated-with-present", lambda: one.groupby("k")[["k", "b", "b"]])
case("missing-repeated-ints", lambda: one.groupby("k")[[1, 3, 1]])
case("missing-one-label", lambda: one.groupby("k")["b"])
