# Figure.update_traces with pandas values (PR #9684's review): a pandas Series or Index of marker sizes or symbols
# is checked as plotly checks it. update-traces-pandas-7.1.0.txt is this program's output under CPython 3.14.10
# with plotly 7.1.0, NumPy 2.5.1 and pandas 3.1.0; test/plotly-update-traces.test.ts compares Sagebrush's with it
# (with Sagebrush's optional pandas package on the path).
import pandas as pd
import plotly.express as px

def case(cid, **kw):
    print("== " + cid)
    try:
        px.line_3d(x=[0, 1, 2], y=[0, 1, 4], z=[1, 2, 3]).update_traces(**kw)
        print("set")
    except Exception as e:
        print("!! %s: %s" % (type(e).__name__, e))

case("bad-msize-series-str", marker_size=pd.Series(["a", "b"]))
case("bad-msize-series-object", marker_size=pd.Series([-1, 2], dtype=object))
case("bad-msize-index-str", marker_size=pd.Index(["a", "b"]))
case("bad-msize-series-bool", marker_size=pd.Series([True, False]))
case("bad-msize-series-int", marker_size=pd.Series([-1, 2]))
case("bad-msize-index-float", marker_size=pd.Index([-1.5, 2.0]))
case("bad-msymbol-series", marker_symbol=pd.Series(["a", "star", "x"]))
case("bad-msymbol-index", marker_symbol=pd.Index(["star"]))
