# The dtypes of frames joined end to end, as pandas 3.1 joins their blocks: ints and bools, a column some frames lack.
import pandas as pd
from _cases import case

KINDS = {"int": [1, 2], "bool": [True, False], "float": [0.5, 2.0], "int8": pd.Series([1, 2], dtype="int8"),
         "float32": pd.Series([0.5, 2.0], dtype="float32"), "str": ["a", None], "object": pd.Series([1, "z"], dtype=object),
         "time": pd.to_datetime(["2020-01-01", None]), "no-floats": [], "no-bools": pd.Series([], dtype=bool),
         "no-ints": pd.Series([], dtype="int64"), "no-objects": pd.Series([], dtype=object)}


def shown(d):
    return [str(t) for t in d.dtypes], [d[c].tolist() for c in d.columns]


for a, x in KINDS.items():
    for b, y in KINDS.items():
        case("%s.%s" % (a, b), lambda: shown(pd.concat([pd.DataFrame({"v": x}), pd.DataFrame({"v": y})])))
        case("%s.%s.gap" % (a, b), lambda: shown(pd.concat([pd.DataFrame({"v": x}), pd.DataFrame({"w": y})])))
    case("%s.three" % a, lambda: shown(pd.concat([pd.DataFrame({"v": x}), pd.DataFrame({"v": [True]}), pd.DataFrame({"v": [3]})])))
    case("%s.empty-frame" % a, lambda: shown(pd.concat([pd.DataFrame(), pd.DataFrame({"v": x})])))
    case("%s.rows-only" % a, lambda: shown(pd.concat([pd.DataFrame({"v": x}), pd.DataFrame(index=[8])])))
case("series", lambda: pd.concat([pd.Series([1]), pd.Series([True])]))
