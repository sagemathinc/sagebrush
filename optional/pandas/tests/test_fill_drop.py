# fillna's values, in place too, and dropna's how and thresh, as pandas 3.1.
import warnings

import numpy as np
import pandas as pd
from _cases import case

warnings.simplefilter("ignore")
nan = float("nan")
COLUMNS = {"float": pd.Series([1.5, nan]), "float32": pd.Series([1.5, nan], dtype="float32"), "str": pd.Series(["a", None]),
           "object": pd.Series(["a", None, nan], dtype=object), "int": pd.Series([1, 2])}
VALUES = {"0": 0, "0.1": 0.1, "np0.1": np.float64(0.1), "np0.5": np.float64(0.5), "np1e39": np.float64(1e39), "np7": np.int64(7),
          "nan": nan, "None": None, "NaT": pd.NaT, "True": True, "npTrue": np.True_, "x": "x"}


def typed(s):
    return str(s.dtype), [(type(v).__name__, v) for v in s.tolist()]


def in_place(obj, value):
    try:
        same = obj.fillna(value, inplace=True) is obj
    except TypeError as e:
        same = str(e)
    return same, typed(obj if isinstance(obj, pd.Series) else obj["c"])


for name, s in COLUMNS.items():
    for v, value in VALUES.items():
        case("fill.%s.%s" % (name, v), lambda: typed(s.fillna(value)))
        case("fill.%s.%s.frame" % (name, v), lambda: typed(pd.DataFrame({"c": s}).fillna({"c": value})["c"]))
        if not (name == "object" and v.startswith("np")):
            case("fill.%s.%s.in-place" % (name, v), lambda: in_place(s.copy(), value))
            case("fill.%s.%s.frame-in-place" % (name, v), lambda: in_place(pd.DataFrame({"c": s}), value))
case("fill.nested", lambda: pd.DataFrame({"c": [nan, nan]}).fillna({"c": {1: 7.0}}))
case("fill.in-place.not-bool", lambda: COLUMNS["float"].fillna(0, inplace=1))

d = pd.DataFrame({"a": [1, nan, nan], "b": ["x", "y", None], "c": [1, 2, 3]})
for t in (0, 1, 1.5, 2, 2.5, 3, 4, None, True, nan):
    case("thresh.%r" % (t,), lambda: d.dropna(thresh=t))
for how in ("any", "all", None, "x"):
    case("how.%r" % (how,), lambda: d.dropna(how=how))
    case("how.%r.thresh" % (how,), lambda: d.dropna(how=how, thresh=2))
