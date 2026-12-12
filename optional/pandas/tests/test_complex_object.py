# Complex values where pandas keeps object or gives supported dtypes: labels,
# operands, keys, realigned object Series, and length errors before any dtype.
# (Where pandas makes a complex128 column, Sagebrush refuses: test_unsupported.py.)
import warnings
import pandas as pd
from _cases import case, dtypes

warnings.simplefilter("ignore")


def refused_label_then_write():
    # (a write at a complex label, then one at 2: the second reads back its own value; the labels themselves are a
    # complex128 Index in pandas, an object one in Sagebrush, so only the values are shown)
    d = pd.DataFrame([[1]])
    d[1j] = [7]
    d[2] = [9]
    return (len(d.columns), d[2].tolist(), d[1j].tolist())


def series_label_then_write():
    s = pd.Series([1, 2])
    s.loc[1j] = 7
    s.loc[2] = 9
    return (len(s.index), s.tolist(), s.loc[2], s.loc[1j])


def object_enlarge():
    s = pd.Series([1j, 2], dtype=object)
    s.loc[3] = 3
    return (str(s.dtype), s.tolist())


def bool_enlarge():
    s = pd.Series([True, False])
    s.loc[3] = 1j
    return (str(s.dtype), s.tolist())


def object_axes_append():
    d = pd.DataFrame([[1, 2]], columns=pd.Index([1j, 2], dtype=object))
    d[3] = [5]
    return d.columns.tolist()


def object_column_enlarge_row():
    d = pd.DataFrame({"s": pd.Series([1j], dtype=object)})
    d.loc[4] = 2
    return (dtypes(d), d["s"].tolist())


o = pd.Series([1j, 2], index=[1, 0], dtype=object)
case("complex-label-then-write", refused_label_then_write)
case("series-complex-label-then-write", series_label_then_write)
case("assign-object-series-aligned", lambda: pd.DataFrame({"a": [10, 20]}).assign(b=o))
case("assign-object-series-aligned-dtypes", lambda: dtypes(pd.DataFrame({"a": [10, 20]}).assign(b=o)))
case("object-series-enlarge", object_enlarge)
case("bool-series-enlarge", bool_enlarge)
case("series-object-realigned", lambda: (str(pd.Series(o, index=[0, 1, 5]).dtype), pd.Series(o, index=[0, 1, 5]).tolist()))
case("frame-object-realigned", lambda: dtypes(pd.DataFrame({"x": o}, index=[1, 0, 5])))
case("concat-object-missing", lambda: dtypes(pd.concat([pd.DataFrame({"x": o}), pd.DataFrame({"y": [1]}, index=[7])], axis=1)))
case("object-columns-axis", lambda: pd.DataFrame(columns=pd.Index([1j, 2], dtype=object)).columns.tolist())
case("object-columns-append", object_axes_append)
case("object-column-enlarge-row", object_column_enlarge_row)
case("series-eq-list", lambda: pd.Series([1, 2]).eq([1 + 0j, 2j]).tolist())
case("series-eq-op", lambda: (pd.Series([1, 2]) == [1 + 0j, 2j]).tolist())
case("series-ne-tuple", lambda: pd.Series([1, 2]).ne((1 + 0j, 2j)).tolist())
case("frame-eq-list-columns", lambda: pd.DataFrame({"a": [1, 2], "b": [3, 4]}).eq([1j, 4]))
case("frame-ne-tuple-columns", lambda: pd.DataFrame({"a": [1, 2], "b": [3, 4]}).ne((1j, 4)))
case("frame-eq-list-index", lambda: pd.DataFrame({"a": [1, 2]}).eq([1j, 2], axis=0))
case("frame-eq-object-series", lambda: pd.DataFrame({"a": [1, 2]}).eq(pd.Series([1j, 2], dtype=object), axis=0))
case("get-dummies", lambda: pd.get_dummies([1j, 2j], prefix="x"))
case("groupby-complex-keys", lambda: pd.Series([1, 2, 3]).groupby([1j, 2j, 1j], sort=False).get_group(1j))
case("assign-short-list", lambda: pd.DataFrame({"a": [1, 2]}).assign(b=[1j]))
case("series-short-list", lambda: pd.Series([1j], index=[0, 1]))
case("frame-short-list", lambda: pd.DataFrame({"a": [1, 2], "b": [1j]}))
oi = pd.Index([1j, 2], dtype=object)
case("assign-object-index", lambda: pd.DataFrame({"a": [0, 1]}).assign(b=oi))
case("assign-object-index-dtypes", lambda: dtypes(pd.DataFrame({"a": [0, 1]}).assign(b=oi)))
case("frame-dict-object-index", lambda: dtypes(pd.DataFrame({"b": oi})))
case("series-dict-mixed-selected", lambda: pd.Series({"x": 1j, "y": "text"}, index=["x"]))
case("frame-nested-dict-object", lambda: pd.DataFrame({"a": {0: 1j}}, dtype=object))
case("frame-nested-dict-selected", lambda: pd.DataFrame({"a": {0: 1j, 1: 2}}, index=[1]))
case("frame-nested-dict-mixed", lambda: dtypes(pd.DataFrame({"a": {0: 1j, 1: "x"}})))
case("frame-complex-then-short-list", lambda: pd.DataFrame({"a": [1j, 2j, 3j], "b": [1, 2]}, index=[0, 1, 2]))
case("frame-complex-scalar-then-short-list", lambda: pd.DataFrame({"a": 1j, "b": [1, 2]}, index=[0, 1, 2]))
