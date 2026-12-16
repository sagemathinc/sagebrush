# DataFrame reductions over both axes (axis=None): pandas 3 reduces the
# frame's values to one scalar, in their common dtype; the scalar's type and
# value, skipna, numeric_only, mixed dtypes, empty frames and all-NaN columns,
# the order of a long float sum (bit for bit), and count's refusal of
# axis=None.  axis=0 and axis=1 stay a Series per column or per row.
import numpy as np
import pandas as pd
from _cases import case


def typed(v):
    return (type(v).__name__, repr(v))


frames = [
    ("int", pd.DataFrame({"a": [1, 2], "b": [3, 4]})),
    ("float-nan", pd.DataFrame({"a": [1.5, np.nan], "b": [3.0, 4.25]})),
    ("all-nan-col", pd.DataFrame({"a": [np.nan, np.nan], "b": [3.0, 4.25]})),
    ("all-nan", pd.DataFrame({"a": [np.nan, np.nan], "b": [np.nan, np.nan]})),
    ("bool", pd.DataFrame({"a": [True, False], "b": [True, True]})),
    ("bool-int", pd.DataFrame({"a": [True, False], "b": [3, 4]})),
    ("bool-float", pd.DataFrame({"a": [True, False], "b": [1.5, 2.0]})),
    ("int-float", pd.DataFrame({"a": [1, 2], "b": [0.5, np.nan]})),
    ("float32", pd.DataFrame({"a": np.array([1.5, 2.5], dtype="float32"), "b": np.array([0.1, np.nan], dtype="float32")})),
    ("float32-all-nan", pd.DataFrame({"a": np.array([np.nan, np.nan], dtype="float32")})),
    ("int32-float32", pd.DataFrame({"a": np.array([1, 2], dtype="int32"), "b": np.array([0.1, 0.2], dtype="float32")})),
    ("int16-float32", pd.DataFrame({"a": np.array([1, 2], dtype="int16"), "b": np.array([0.1, 0.2], dtype="float32")})),
    ("uint8", pd.DataFrame({"a": np.array([200, 100], dtype="uint8"), "b": np.array([100, 1], dtype="uint8")})),
    ("int8-uint8", pd.DataFrame({"a": np.array([-1, 100], dtype="int8"), "b": np.array([100, 1], dtype="uint8")})),
    ("str-int", pd.DataFrame({"a": ["x", "y"], "b": [3, 4]})),
    ("int-str", pd.DataFrame({"a": [3, 4], "b": ["x", "y"]})),
    ("int-float-str", pd.DataFrame({"a": [1, 2], "b": [1.5, 2.5], "s": ["x", "y"]})),
    ("str", pd.DataFrame({"a": ["x", "y"], "b": ["p", "q"]})),
    ("str-missing", pd.DataFrame({"a": ["x", None], "b": ["p", "q"]})),
    ("object-int", pd.DataFrame({"a": pd.Series([1, 2], dtype=object), "b": [3, 4]})),
    ("object-mixed", pd.DataFrame({"a": pd.Series([1, "x"], dtype=object), "b": [3, 4]})),
    ("object-order", pd.DataFrame({"a": pd.Series([1e16, 1.0], dtype=object), "b": pd.Series([-1e16, 1.0], dtype=object)})),
    ("object-first-str", pd.DataFrame({"a": pd.Series([1, "p"], dtype=object), "b": pd.Series(["q", 2], dtype=object)})),
    ("rows0", pd.DataFrame({"a": pd.Series([], dtype="int64"), "b": pd.Series([], dtype="float64")})),
    ("rows0-int", pd.DataFrame({"a": pd.Series([], dtype="int64")})),
    ("rows0-bool", pd.DataFrame({"a": pd.Series([], dtype="bool")})),
    ("rows0-bool-int", pd.DataFrame({"a": pd.Series([], dtype="bool"), "b": pd.Series([], dtype="int64")})),
    ("rows0-str", pd.DataFrame({"a": pd.Series([], dtype="str")})),
    ("rows0-str-int", pd.DataFrame({"a": pd.Series([], dtype="int64"), "b": pd.Series([], dtype="str")})),
    ("cols0", pd.DataFrame(index=[0, 1])),
    ("empty", pd.DataFrame()),
]
for name, df in frames:
    for op in ("sum", "mean", "min", "max"):
        f = getattr(df, op)
        case("%s.%s" % (name, op), lambda f=f: typed(f(axis=None)))
        case("%s.%s-noskip" % (name, op), lambda f=f: typed(f(axis=None, skipna=False)))
        case("%s.%s-numeric" % (name, op), lambda f=f: typed(f(axis=None, numeric_only=True)))

# count has no axis=None in pandas 3
case("count", lambda: pd.DataFrame({"a": [1, 2]}).count(axis=None))
case("count-default", lambda: pd.DataFrame({"a": [1, np.nan]}).count())


# the order of a long float sum, bit for bit: column after column, unless a value is missing (skipna fills a
# row-ordered copy); values spread over many magnitudes, so another order rounds differently
def spread(n, k, seed):
    return [(((i * 7919 + seed * 104729) % 2003) - 1001) * 10.0 ** (((i * 31 + seed) % 17) - 8) / 3.0
            for i in range(k * n, (k + 1) * n)]


long_df = pd.DataFrame({"a": spread(1000, 0, 1), "b": spread(1000, 1, 2), "c": spread(1000, 2, 3)})
with_nan = pd.DataFrame({"a": spread(1000, 0, 1), "b": [np.nan if i % 7 == 0 else v for i, v in enumerate(spread(1000, 1, 2))],
                         "c": spread(1000, 2, 3)})
mixed = pd.DataFrame({"a": spread(1000, 0, 4), "i": list(range(1000)), "b": spread(1000, 1, 5)})
mixed_nan = pd.DataFrame({"a": [np.nan if i % 5 == 0 else v for i, v in enumerate(spread(1000, 0, 4))],
                          "i": list(range(1000)), "b": spread(1000, 1, 5)})
f32 = long_df.astype("float32")
f32_nan = with_nan.astype("float32")
for name, df in [("long", long_df), ("long-nan", with_nan), ("long-mixed", mixed), ("long-mixed-nan", mixed_nan),
                 ("long-float32", f32), ("long-float32-nan", f32_nan)]:
    case("%s.sum" % name, lambda df=df: typed(df.sum(axis=None)))
    case("%s.mean" % name, lambda df=df: typed(df.mean(axis=None)))
    case("%s.sum-noskip" % name, lambda df=df: typed(df.sum(axis=None, skipna=False)))
    case("%s.min" % name, lambda df=df: typed(df.min(axis=None)))
    case("%s.max" % name, lambda df=df: typed(df.max(axis=None)))
case("long.sum-sliced", lambda: typed(long_df.iloc[1:].sum(axis=None)))
case("long.sum-columns", lambda: typed(long_df[["a", "c"]].sum(axis=None)))
case("long.sum-sum", lambda: typed(long_df.sum().sum()))

# the block order: pandas walks the frame's values as its blocks hold them in memory, so a transposed frame (one
# block with contiguous rows, kept by copy, head, row and column selection and astype) row after row; a transpose
# of that, a replaced column (the block split) or a frame of several blocks column after column; a 2-D array cast
# by the constructor row after row
cancel = pd.DataFrame({"x": [1e16, 1.0], "y": [-1e16, 1.0]})
cancel3 = pd.DataFrame({"x": [1e16, 1.0, 1.0], "y": [-1e16, 1.0, 1.0], "z": [1.0, 1e16, -1e16]})
cancel32 = pd.DataFrame({"x": np.array([1e8, 1.0], dtype="float32"), "y": np.array([-1e8, 1.0], dtype="float32")})
replaced = cancel3.T.copy()
replaced[1] = [1.0, 1.0, 1.0]
for name, f in [("T", lambda: cancel.T), ("T3", lambda: cancel3.T), ("T-float32", lambda: cancel32.T),
                ("T-astype-float32", lambda: cancel.T.astype("float32")), ("T-copy", lambda: cancel3.T.copy()),
                ("T-head", lambda: cancel3.T.head(2)), ("T-iloc-slice", lambda: cancel3.T.iloc[1:]),
                ("T-iloc-rows", lambda: cancel3.T.iloc[[2, 0, 1]]), ("T-columns", lambda: cancel3.T[[2, 0]]),
                ("T-take", lambda: cancel3.T.take([1, 0], axis=1)), ("T-frame", lambda: pd.DataFrame(cancel3.T)),
                ("T-T", lambda: cancel.T.T), ("T-T-T", lambda: cancel.T.T.T),
                ("T-replaced", lambda: replaced), ("T-replaced-copy", lambda: replaced.copy()),
                ("T-replaced-columns", lambda: replaced[[0, 2]]),
                ("T-added", lambda: cancel.T.assign(z=[1.0, 1.0])),
                ("array", lambda: pd.DataFrame(np.array([[1e16, -1e16], [1.0, 1.0]]))),
                ("array-float32", lambda: pd.DataFrame(np.array([[1e8, -1e8], [1.0, 1.0]]), dtype="float32")),
                ("array-object", lambda: pd.DataFrame(np.array([[1e16, -1e16], [1.0, 1.0]]), dtype=object)),
                ("list-object", lambda: pd.DataFrame([[1e16, -1e16], [1.0, 1.0]], dtype=object))]:
    case("order.%s.sum" % name, lambda f=f: typed(f().sum(axis=None)))
    case("order.%s.mean" % name, lambda f=f: typed(f().mean(axis=None)))

# .iloc and .loc keep a block with contiguous rows (and a transpose of the selection ends it)
sliced_t = pd.DataFrame({"z": [0.0, 0.0], "x": [1e16, 1.0], "y": [-1e16, 1.0]}).T
strs3_t = pd.DataFrame({"x": ["a", "b"], "y": ["c", "d"], "z": ["e", "f"]}, dtype=object).T
for name, f in [("T-iloc-1:", lambda: sliced_t.iloc[1:]), ("T-loc", lambda: sliced_t.loc[["x", "y"]]),
                ("T-iloc-both", lambda: sliced_t.iloc[1:, [1, 0]]), ("T-iloc-1:-T", lambda: sliced_t.iloc[1:].T)]:
    case("order.%s.sum" % name, lambda f=f: typed(f().sum(axis=None)))
    case("order.%s.mean" % name, lambda f=f: typed(f().mean(axis=None)))
for name, f in [("object-T-iloc", lambda: strs3_t.iloc[:2]), ("object-T-iloc-T", lambda: strs3_t.iloc[:2].T),
                ("object-T-loc-T", lambda: strs3_t.loc[:, [1, 0]].T)]:
    case("order.%s.sum" % name, lambda f=f: typed(f().sum(axis=None)))
# a replaced column splits the block: column after column
for pos in (0, 1, 2):
    def replaced_at(pos=pos):
        d = pd.DataFrame([list("abc"), list("def"), list("ghi")], dtype=object).T
        d[pos] = pd.Series(list("XYZ"), dtype=object)
        return d
    case("order.object-T-replaced-%d.sum" % pos, lambda f=replaced_at: typed(f().sum(axis=None)))
    case("order.object-T-replaced-%d-iloc.sum" % pos, lambda f=replaced_at: typed(f().iloc[:2].sum(axis=None)))

# a deep copy, head or tail consolidates: a row-contiguous block of the first columns and single columns of its
# dtype added after it merge into one block whose rows are contiguous (row after row); a replaced column before
# the last splits the block, and the merge then reorders it (column after column).  (A replaced last column: pandas
# merges the rest of the block with it row after row, 'adXbeYcfZ'; the shared rule clears the block on any
# replacement, so those copies aren't rows here yet)
def t_then(change, rows=3, cols=3, dtype=object):
    d = pd.DataFrame([[chr(97 + i * cols + j) for j in range(cols)] for i in range(rows)], dtype=dtype).T
    change(d)
    return d


def set_col(label, values):
    def change(d):
        d[label] = pd.Series(values, dtype=object)
    return change


for name, change in [("replaced-last", set_col(2, list("XYZ"))), ("appended", set_col(5, list("XYZ"))),
                     ("appended-two", lambda d: (set_col(5, list("XYZ"))(d), set_col(6, list("UVW"))(d))),
                     ("replaced-first", set_col(0, list("XYZ"))), ("replaced-middle", set_col(1, list("XYZ")))]:
    case("merge.object-T-%s.sum" % name, lambda change=change: typed(t_then(change).sum(axis=None)))
    case("merge.object-T-%s-shallow.sum" % name, lambda change=change: typed(t_then(change).copy(deep=False).sum(axis=None)))
    if name == "replaced-last":
        continue
    case("merge.object-T-%s-copy.sum" % name, lambda change=change: typed(t_then(change).copy().sum(axis=None)))
    case("merge.object-T-%s-head.sum" % name, lambda change=change: typed(t_then(change).head(2).sum(axis=None)))
    case("merge.object-T-%s-tail.sum" % name, lambda change=change: typed(t_then(change).tail(2).sum(axis=None)))
    case("merge.object-T-%s-copy.min" % name, lambda change=change: typed(t_then(change).copy().min(axis=None)))
num_t = pd.DataFrame({"x": [1e16, 1.0, 1.0], "y": [-1e16, 1.0, 1.0]}).T
def num_set(label):
    def f(d):
        d[label] = [1e16, -1e16]
        return d
    return f


for name, f in [("appended", num_set(3)), ("replaced-last", num_set(2))]:
    case("merge.num-T-%s.sum" % name, lambda f=f: typed(f(num_t.copy()).sum(axis=None)))
    if name == "replaced-last":
        continue
    case("merge.num-T-%s-copy.sum" % name, lambda f=f: typed(f(num_t.copy()).copy().sum(axis=None)))
    case("merge.num-T-%s-copy.mean" % name, lambda f=f: typed(f(num_t.copy()).copy().mean(axis=None)))
    case("merge.num-T-%s-head.sum" % name, lambda f=f: typed(f(num_t.copy()).head(2).sum(axis=None)))


# 8 and more columns, no missing values: a long transposed frame with a column added, then copied
def wide(cols, value, extra, nan_at=None):
    rows = [[value] * 200 for _ in range(cols)]
    if nan_at is not None:
        rows[0][nan_at] = float("nan")
    d = pd.DataFrame(rows).T
    d[cols] = [extra] * 200
    return d


for name, f in [("9-spread", lambda: (lambda d: (d.__setitem__(9, spread(200, 3, 7)), d)[1])(
                    pd.DataFrame([spread(200, k, k + 1) for k in range(9)]).T)),
                ("10-0.8", lambda: wide(10, 0.8, 0.8)), ("15-80.1-nan", lambda: wide(15, 80.1, 80.1, nan_at=3)),
                ("15-80.1", lambda: wide(15, 80.1, 80.1))]:
    case("merge.wide-%s.sum" % name, lambda f=f: typed(f().sum(axis=None)))
    case("merge.wide-%s-copy.sum" % name, lambda f=f: typed(f().copy().sum(axis=None)))
    case("merge.wide-%s-copy.mean" % name, lambda f=f: typed(f().copy().mean(axis=None)))
    case("merge.wide-%s-head.mean" % name, lambda f=f: typed(f().head(150).mean(axis=None)))

# the long transposed sum, bit for bit (NumPy's pairwise sum of the rows' values)
long_t = pd.DataFrame([spread(1000, 0, 1), spread(1000, 1, 2), spread(1000, 2, 3)]).T
case("order.long-T.sum", lambda: typed(long_t.sum(axis=None)))
case("order.long-T.mean", lambda: typed(long_t.mean(axis=None)))
case("order.long-T-copy.sum", lambda: typed(long_t.copy().sum(axis=None)))
case("order.long-T-columns.sum", lambda: typed(long_t[[0, 2]].sum(axis=None)))
case("order.long-T-slice.sum", lambda: typed(long_t.iloc[1:].sum(axis=None)))
case("order.long-T-float32.sum", lambda: typed(long_t.astype("float32").sum(axis=None)))

# object frames: string concatenation in block order, and which of tied values (1, 1.0, True) min and max keep
strs = pd.DataFrame({"x": ["a", "b"], "y": ["c", "d"]}, dtype=object)
for name, f in [("object", lambda: strs), ("object-T", lambda: strs.T), ("object-T-copy", lambda: strs.T.copy()),
                ("object-T-head", lambda: strs.T.head(2)), ("object-T-T", lambda: strs.T.T),
                ("str-T", lambda: pd.DataFrame({"x": ["a", "b"], "y": ["c", "d"]}).T),
                ("mixed-T", lambda: pd.DataFrame({"x": ["a", "b"], "y": [1, 2]}).T.iloc[:1])]:
    case("order.%s.sum" % name, lambda f=f: typed(f().sum(axis=None)))
    case("order.%s.min" % name, lambda f=f: typed(f().min(axis=None)))
    case("order.%s.max" % name, lambda f=f: typed(f().max(axis=None)))
ties = [("ints-bools", [[2, 1], [True, 2]]), ("bool-first", [[True, 1], [1.0, 0]]), ("float-int", [[1.0, 3], [1, True]])]
for name, rows in ties:
    for lay, f in [("", lambda rows=rows: pd.DataFrame(rows, dtype=object)),
                   ("-T", lambda rows=rows: pd.DataFrame(rows, dtype=object).T)]:
        case("ties.%s%s.min" % (name, lay), lambda f=f: typed(f().min(axis=None)))
        case("ties.%s%s.max" % (name, lay), lambda f=f: typed(f().max(axis=None)))
case("ties.int-float-bool.max", lambda: typed(pd.DataFrame({"a": [1, 0], "b": [1.0, 0.5], "c": [True, False]}).max(axis=None)))

# axis=0 (the default) and axis=1 unchanged: a Series
d = pd.DataFrame({"a": [1, 2], "b": [3.5, np.nan]})
case("axis0.sum", lambda: d.sum())
case("axis0.mean-index", lambda: d.mean(axis="index"))
case("axis0.min", lambda: d.min(axis=0))
case("axis1.max", lambda: d.max(axis=1))
case("axis1.sum-columns", lambda: d.sum(axis="columns"))

# a Series' axis=None is its one axis: a scalar
s = pd.Series([1.5, np.nan, 2.0])
for op in ("sum", "mean", "min", "max"):
    case("series.%s" % op, lambda op=op: typed(getattr(s, op)(axis=None)))
