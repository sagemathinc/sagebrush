# DataFrame.assign: values, Series and callables set in keyword order (a callable
# sees the columns assigned before it), into a new frame.
import numpy as np
import pandas as pd
from _cases import case, dtypes


def df():
    return pd.DataFrame({"a": [1, 2, 3]})


def unchanged():
    d = df()
    out = d.assign(b=d["a"] * 2, a=0)
    return [list(d.columns), d["a"].tolist(), out is d, list(out.columns), out["a"].tolist()]


def owned():
    d = df()
    out = d.assign()
    out.loc[0, "a"] = 99
    return [d["a"].tolist(), out["a"].tolist(), out is d]


def calls():
    seen = []
    d = df()

    def f(x):
        seen.append(list(x.columns))
        return x["a"] + 10
    d.assign(b=1, c=f, e=f)
    return seen


case("issue", lambda: df().assign(b=df()["a"] * 2, c=lambda d: d["a"] + 1))
case("chain", lambda: df().assign(b=lambda d: d["a"] * 2, c=lambda d: d["b"] + d["a"]))
case("chain-dtypes", lambda: dtypes(df().assign(b=lambda d: d["a"] / 2, c=lambda d: d["b"] > 1, s="x")))
case("scalar", lambda: df().assign(b=1.5, c="t", e=True, n=None))
case("list", lambda: df().assign(b=[4, 5, 6], c=(7.5, 8.5, 9.5)))
case("range", lambda: df().assign(b=range(3)))
case("ndarray", lambda: df().assign(b=np.array([0.5, 1.5, 2.5]), c=np.arange(3, dtype=np.int32)))
case("ndarray-dtypes", lambda: dtypes(df().assign(c=np.arange(3, dtype=np.int32), f=np.ones(3, dtype=np.float32))))
case("series-aligned", lambda: df().assign(b=pd.Series([10, 20], index=[2, 0])))
case("series-named", lambda: df().assign(b=pd.Series([7, 8, 9], name="zz")))
case("callable-series-aligned", lambda: df().assign(b=lambda d: pd.Series([5.5], index=[1])))
case("callable-scalar", lambda: df().assign(b=lambda d: len(d)))
case("callable-builtin", lambda: df().assign(b=len))
case("callable-list", lambda: df().assign(b=lambda d: [x * x for x in d["a"]]))
case("replace-keeps-position", lambda: pd.DataFrame({"a": [1, 2], "b": [3, 4], "c": [5, 6]}).assign(a=lambda d: d["c"], z=0, b="q"))
case("replace-then-use", lambda: df().assign(a=lambda d: d["a"] * 100, b=lambda d: d["a"] + 1))
case("repeat-key-order", lambda: list(df().assign(z=1, y=2, x=3).columns))
case("none", lambda: df().assign())
case("unchanged", unchanged)
case("owned", owned)
case("calls-see-earlier", calls)
case("labelled-index", lambda: pd.DataFrame({"a": [1, 2]}, index=["p", "q"]).assign(b=lambda d: d.index, c=pd.Series({"q": 1.0})))
case("str-column", lambda: pd.DataFrame({"s": ["x", "yy"]}).assign(t=lambda d: d["s"] + "!"))
case("empty-frame", lambda: pd.DataFrame().assign(a=[1, 2]))
case("empty-frame-scalar", lambda: pd.DataFrame().assign(a=1))
case("bad-length", lambda: df().assign(b=[1, 2]))
case("callable-bad-length", lambda: df().assign(b=lambda d: [1, 2, 3, 4]))
case("callable-raises", lambda: df().assign(b=lambda d: d["nope"]))
case("positional", lambda: df().assign({"b": 1}))
# (complex values: with a str, bool or other value pandas makes an object column, as Sagebrush does; with only
# numbers and missing values pandas makes complex128, which Sagebrush refuses: test_unsupported.py)
case("complex-object", lambda: df().assign(b=[1j, "x", True], c=[2j, True, 3], d=[1j, None, pd.NaT]))
case("complex-object-dtypes", lambda: dtypes(df().assign(b=[1j, "x", True], c=[2j, True, 3], d=[1j, None, pd.NaT])))
case("complex-object-dtype", lambda: dtypes(df().assign(b=pd.Series([1j, 2, 3], dtype=object))))
