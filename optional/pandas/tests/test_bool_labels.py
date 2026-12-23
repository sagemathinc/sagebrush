# True and 1 as labels, as pandas 3.1: neither is the other, but in an object index.
import pandas as pd
from _cases import case

INDEXES = {"int": [1, 0], "float": [1.0, 0.0], "str": ["a", "b"], "bool": [True, False], "range": None,
           "object": pd.Index([True, "a"], dtype=object), "object-int": pd.Index([1, 0], dtype=object)}


def put(obj, key):
    obj.loc[key] = 99
    return obj


for name, index in INDEXES.items():
    s = pd.Series([10, 20], index=index)
    d = pd.DataFrame({"v": [1, 2], "w": [3, 4]}, index=index)
    for k in (True, False, 1, 1.0):
        case("%s.%r.loc" % (name, k), lambda: s.loc[k])
        case("%s.%r.row" % (name, k), lambda: d.loc[k])
        case("%s.%r.column" % (name, k), lambda: pd.DataFrame([[1, 2]], columns=index).loc[:, k])
        case("%s.%r.get" % (name, k), lambda: s[k])
        case("%s.%r.in" % (name, k), lambda: k in s)
        case("%s.%r.set" % (name, k), lambda: put(s.copy(), k))
    case("%s.slice" % name, lambda: s.loc[True:])
