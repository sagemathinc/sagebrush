# A frame built from columns alone (audit B2099): the columns kept as given (an object Index of numbers stays object,
# its name and a RangeIndex kept), the cells missing and object unless dtype= says otherwise.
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
