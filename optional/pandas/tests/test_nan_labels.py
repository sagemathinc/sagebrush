# Missing labels: pandas hands out the one np.nan for each missing label or value of a str index or column, and finds
# a NaN label by value (whichever NaN object it is) where it aligns columns, casts with a dict and builds a frame
# from one; rename and map look the label itself up, so they go by its identity. NaNs made apart (float("nan")) are
# different objects, as CPython's are.
import numpy as np
import pandas as pd
from _cases import case

other = float("nan")
KINDS = [("str", ["b", np.nan]), ("str-other", ["b", other]), ("str-none", ["b", None]), ("float", [1.5, np.nan]),
         ("mixed", ["b", np.nan, 1])]


def frame(cols, m=1):
    return pd.DataFrame([[m * (j + 1) for j in range(len(cols))]], columns=cols)


case("is np.nan: index", lambda: [v is np.nan for v in pd.Index(["b", None, other]).tolist()])
case("is np.nan: series", lambda: [v is np.nan for v in pd.Series(["b", None, other]).tolist()])
case("one label in a set", lambda: len(set(pd.Index(["b", None, np.nan, other]).tolist())))
for name, cols in KINDS:
    back = cols[::-1]
    case(name + ": frame + series", lambda: frame(cols) + pd.Series([10 * (j + 1) for j in range(len(cols))], index=back))
    case(name + ": frame + frame", lambda: frame(cols) + frame(back, 10))
    case(name + ": frame == frame", lambda: frame(cols).eq(frame(back, 10)))
    case(name + ": frame.lt(series)", lambda: frame(cols).lt(pd.Series(range(len(cols)), index=back)))
    for key_name, key in (("np.nan", np.nan), ("another NaN", other)):
        case("%s: astype {%s}" % (name, key_name), lambda: frame(cols).astype({key: "float64"}))
        case("%s: DataFrame({%s}, columns=)" % (name, key_name), lambda: pd.DataFrame({key: [1], "b": [2]}, columns=cols))
for name, cols in KINDS[:3]:
    case(name + ": rename np.nan", lambda: list(frame(cols).rename(columns={np.nan: "z"}).columns))
    case(name + ": rename another NaN", lambda: list(frame(cols).rename(columns={other: "z"}).columns))
