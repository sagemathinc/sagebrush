# A frame built from columns alone (audit B2099): the columns kept as given (an object Index of numbers stays object,
# its name and a RangeIndex kept, a range made one), the cells missing and object unless dtype= says otherwise (an
# integer dtype float64 where there are rows); those object cells in means, arithmetic and exports.
from decimal import Decimal
import numpy as np
import pandas as pd
from _cases import case, dtypes


def shape(d):
    return (str(d.columns.dtype), type(d.columns).__name__, d.columns.name, d.columns.tolist(), dtypes(d), d.shape)


case("object-float", lambda: shape(pd.DataFrame(columns=pd.Index([0.001], dtype=object))))
case("object-float-named", lambda: shape(pd.DataFrame(columns=pd.Index([0.001], dtype=object, name="c"))))
case("list-float", lambda: shape(pd.DataFrame(columns=[0.001])))
case("object-int", lambda: shape(pd.DataFrame(columns=pd.Index([1, 2], dtype=object))))
case("object-bool", lambda: shape(pd.DataFrame(columns=pd.Index([True, False], dtype=object))))
case("object-mixed", lambda: shape(pd.DataFrame(columns=pd.Index([1, "a"]))))
case("int", lambda: shape(pd.DataFrame(columns=pd.Index([1, 2]))))
case("float", lambda: shape(pd.DataFrame(columns=pd.Index([1.5, 2.5]))))
case("range", lambda: shape(pd.DataFrame(columns=pd.RangeIndex(3))))
case("object-empty", lambda: shape(pd.DataFrame(columns=pd.Index([], dtype=object))))
case("object-int-dtype", lambda: shape(pd.DataFrame(columns=pd.Index([1, 2], dtype=object), dtype="int64")))
case("object-int-index", lambda: shape(pd.DataFrame(index=[1, 2], columns=pd.Index([1, 2], dtype=object))))
case("object-int-index.frame", lambda: pd.DataFrame(index=[1, 2], columns=pd.Index([1, 2], dtype=object)))
case("list-index-float", lambda: shape(pd.DataFrame(index=["a"], columns=["x"], dtype="float64")))
case("object-float.frame", lambda: pd.DataFrame(columns=pd.Index([0.001], dtype=object)))
case("object-float.transpose", lambda: shape(pd.DataFrame(columns=pd.Index([0.001], dtype=object)).T))


def shown(how, **kw):
    with pd.option_context("display.precision", 2):
        d = pd.DataFrame(**kw)
        return d._repr_html_() if how == "html" else repr(d)


case("precision-2.object-float.repr", lambda: shown("repr", columns=pd.Index([0.001], dtype=object)))
case("precision-2.object-float.html", lambda: shown("html", columns=pd.Index([0.001], dtype=object)))
case("precision-2.list-float.html", lambda: shown("html", columns=[0.001]))


# The missing cells (object) in use: means, arithmetic (Python's operators on the values, NaN where they raise
# TypeError), exports as object arrays; an integer dtype with rows is float64; an empty dict is no data; a range
# stays a RangeIndex.
def blank(rows=("r",), cols=("x",), **kw):
    return pd.DataFrame(index=list(rows), columns=list(cols), **kw)


def frame(d):
    return (dtypes(d), d.values.tolist())


def series(s):
    return (str(s.dtype), s.index.tolist(), s.tolist())


def array(a):
    return (str(a.dtype), a.shape, a.tolist(), [type(v).__name__ for v in a.ravel().tolist()], a.flags.writeable)


case("blank.mean", lambda: series(blank().mean()))
case("blank.mean-skipna-false", lambda: series(blank().mean(skipna=False)))
case("blank.mean-two", lambda: series(blank(("r", "s"), ("x", "y")).mean()))
case("blank.sum", lambda: series(blank().sum()))
case("blank.count", lambda: series(blank().count()))
case("blank.series-mean", lambda: blank()["x"].mean())
case("blank.series-mean-skipna-false", lambda: blank()["x"].mean(skipna=False))
case("empty-object.mean", lambda: pd.Series([], dtype=object).mean())
case("none.mean", lambda: pd.Series([None], dtype=object).mean())
case("blank.mean.repr", lambda: blank().mean())
case("blank.add", lambda: frame(blank().add(2)))
case("blank.plus", lambda: frame(blank() + 1))
case("blank.rsub", lambda: frame(2 - blank()))
case("blank.radd", lambda: frame(blank().radd(2)))
case("blank.times-str", lambda: frame(blank() * "a"))
case("blank.plus-blank", lambda: frame(blank() + blank()))
case("blank.plus-true", lambda: frame(blank() + True))
case("blank.pow", lambda: frame(blank() ** 2))
case("blank.pow-zero", lambda: frame(blank() ** 0))
case("blank.rpow-one", lambda: frame(1 ** blank()))
case("blank.floordiv", lambda: frame(blank() // 2))
case("blank.mod", lambda: frame(blank() % 2))
case("blank.truediv-zero", lambda: frame(blank() / 0))
case("blank.floordiv-zero", lambda: frame(blank() // 0))
case("blank.rtruediv-zero", lambda: frame(0 / blank()))
case("blank.neg", lambda: frame(-blank()))
case("blank.abs", lambda: frame(abs(blank())))
case("blank.sub-fill", lambda: frame(blank().sub(1, fill_value=0)))
case("blank.add-two", lambda: frame(blank(("r", "s"), ("x", "y")) + 1))
case("blank.series-plus", lambda: series(blank()["x"] + 1))
case("blank.series-plus-np-int8", lambda: series(blank()["x"] + np.int8(1)))
case("blank.series-plus-float-series", lambda: series(blank()["x"] + pd.Series([1.0], index=["r"])))
case("blank.float-series-plus", lambda: series(pd.Series([1.0], index=["r"]) + blank()["x"]))
case("blank.series-plus-list", lambda: series(blank()["x"] + [1]))
case("blank.series-plus-array", lambda: series(blank()["x"] + np.array([1.0])))
case("blank.series-eq", lambda: series(blank()["x"] == 1))
case("blank.add.repr", lambda: blank().add(2))
case("none.plus", lambda: series(pd.Series([None, None], dtype=object) + 1))
case("empty-object.plus", lambda: series(pd.Series([], dtype=object) + 1))
case("filled.plus", lambda: series(blank()["x"].fillna(0) + 1))
case("filled.truediv", lambda: series(blank()["x"].fillna(3) / 2))
case("numbers-none.plus", lambda: series(pd.Series([1, None, 2.5], dtype=object) + 1))
case("numbers-none.times-str", lambda: series(pd.Series([2, None], dtype=object) * "ab"))
case("numbers-none.neg", lambda: series(-pd.Series([1, 2.5, True], dtype=object)))
case("numbers.int-floordiv-zero", lambda: series(pd.Series([1, 2], dtype=object) // 0))
case("blank.to_numpy", lambda: array(blank().to_numpy()))
case("blank.values", lambda: array(blank().values))
case("blank.to_numpy-copy", lambda: array(blank().to_numpy(copy=True)))
case("blank.to_numpy-two", lambda: array(blank(("r", "s"), ("x", "y")).to_numpy()))
case("blank.to_numpy-na-value", lambda: array(blank().to_numpy(na_value=0)))
case("blank.to_numpy-float", lambda: array(blank().to_numpy(dtype=float)).__getitem__(slice(0, 4)))
case("blank.asarray", lambda: array(np.asarray(blank())))
case("blank.no-rows.to_numpy", lambda: array(pd.DataFrame(columns=["x"]).to_numpy()))
case("blank.fillna.to_numpy", lambda: array(blank().fillna(0).to_numpy()))
case("blank.transpose.to_numpy", lambda: array(blank().T.to_numpy()))
case("blank.series.to_numpy", lambda: array(blank()["x"].to_numpy()))
case("blank.series.values", lambda: array(blank()["x"].values))
case("object-values.to_numpy", lambda: array(pd.DataFrame({"x": [1, "a", None]}, dtype=object).to_numpy()))
case("object-series.to_numpy", lambda: array(pd.Series([1, "a", None], dtype=object).to_numpy()))
case("blank-with-float.to_numpy", lambda: array(blank().add(pd.DataFrame({"x": [1.5]}, index=["r"])).to_numpy()))
for dt in ("int64", "int8", "uint8", "float32", "float64", "object"):
    case("dtype-%s.rows" % dt, lambda: (dtypes(blank(dtype=dt)), blank(dtype=dt).values.tolist()))
    case("dtype-%s.no-rows" % dt, lambda: dtypes(blank((), dtype=dt)))
case("empty-dict.columns", lambda: shape(pd.DataFrame({}, columns=pd.Index([0.001], dtype=object, name="c"))))
case("empty-dict.index-columns", lambda: shape(pd.DataFrame({}, index=["r"], columns=["x"])))
case("empty-dict.int-dtype", lambda: dtypes(pd.DataFrame({}, index=["r"], columns=["x"], dtype="int64")))
case("empty-dict.alone", lambda: (repr(pd.DataFrame({}).columns), repr(pd.DataFrame({}, index=["r"]).columns)))
case("range-columns", lambda: shape(pd.DataFrame(columns=range(2, 7, 2))))
case("range-index", lambda: repr(pd.DataFrame(index=range(2), columns=["a"]).index))
case("range-index-alone", lambda: repr(pd.DataFrame(index=range(1, 3)).index))


# to_numpy(na_value=) without dtype of a frame with object columns: pandas' object array, missing values na_value
# (NaN and None too); with dtype=str beside numeric columns, the fill's text.
def objects(**cols):
    return pd.DataFrame({k: pd.Series(v, dtype=object) if k.startswith("o") else v for k, v in cols.items()})


case("object-none.na-value-nan", lambda: array(pd.DataFrame({"x": [None]}, dtype=object).to_numpy(na_value=np.nan)))
case("object-none-int.na-value-nan", lambda: array(pd.DataFrame({"x": [None, 1]}, dtype=object).to_numpy(na_value=np.nan)))
case("object-none.na-value-none", lambda: array(pd.DataFrame({"x": [None]}, dtype=object).to_numpy(na_value=None)))
case("object-none.na-value-0", lambda: array(pd.DataFrame({"x": [None]}, dtype=object).to_numpy(na_value=0)))
case("object-str.na-value", lambda: array(pd.DataFrame({"x": [None, "a"]}, dtype=object).to_numpy(na_value="z")))
case("object-float.na-value-nan", lambda: array(objects(o=[None], y=[1.5]).to_numpy(na_value=np.nan)))
case("object-float.na-value-0", lambda: array(objects(o=[None], y=[1.5]).to_numpy(na_value=0)))
case("object-float-nan.na-value-0", lambda: array(objects(o=[None, 2], y=[1.5, np.nan]).to_numpy(na_value=0)))
case("blank.to_numpy-na-value-nan", lambda: array(blank().to_numpy(na_value=np.nan)))
f32 = pd.DataFrame({"a": [None], "b": [0.1], "c": [5]}).astype({"b": "float32", "c": "int32"})
for na in (3, 3.5, 0):
    case("object-none-f32-i32.str-%r" % na, lambda: array(f32.to_numpy(dtype=str, na_value=na)))
    case("object-none-bool.str-%r" % na, lambda: array(pd.DataFrame({"a": [None], "c": [True]}).to_numpy(dtype=str, na_value=na)))
    case("object-none-int64.float-%r" % na, lambda: array(pd.DataFrame({"a": [None], "c": [5]}).to_numpy(dtype=float, na_value=na)))
case("object-decimal-none.na-value-0", lambda: array(pd.DataFrame({"a": pd.Series([Decimal("1"), None], dtype=object)}).to_numpy(na_value=0)))
case("object-decimal-nan.no-na-value", lambda: array(pd.DataFrame({"a": pd.Series([Decimal("NaN")], dtype=object)}).to_numpy()))
