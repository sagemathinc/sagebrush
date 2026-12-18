# Series(dict, index=) without dtype (issue #15948): pandas makes the dict a Series on its keys, then reindexes it on
# index, each label found as its get_indexer finds it; a date string matches a Timestamp key, a label it lacks is
# missing.  With dtype= the values are cast first (the other branch), shown here for comparison.
import datetime
import math

import pandas as pd
from _cases import case

TS = pd.Timestamp
nan = float("nan")


def vals(s):
    return (str(s.dtype), [None if isinstance(v, float) and math.isnan(v) else v for v in s.tolist()])


def ts_keys():
    return {TS("2024-01-01"): 1, TS("2024-01-02"): 2}


case("ts-keys date-strings", lambda: vals(pd.Series(ts_keys(), index=["2024-01-01", "2024-01-03"])))
case("ts-keys date-strings all", lambda: vals(pd.Series(ts_keys(), index=["2024-01-02", "2024-01-01"])))
case("ts-keys date-strings none", lambda: vals(pd.Series(ts_keys(), index=["2024-02-01", "2024-02-02"])))
case("ts-keys timestamps", lambda: vals(pd.Series(ts_keys(), index=[TS("2024-01-02"), TS("2024-01-05")])))
case("ts-keys dates", lambda: vals(pd.Series(ts_keys(), index=[datetime.date(2024, 1, 2)])))
case("ts-keys float-values", lambda: vals(pd.Series({TS("2024-01-01"): 1.5}, index=["2024-01-01", "x"])))
case("ts-keys str-values", lambda: vals(pd.Series({TS("2024-01-01"): "a"}, index=["2024-01-01", "2024-01-09"])))
case("ts-keys dtype float", lambda: vals(pd.Series(ts_keys(), index=["2024-01-01", "2024-01-03"], dtype=float)))
case("str-keys timestamps", lambda: vals(pd.Series({"2024-01-01": 1}, index=[TS("2024-01-01")])))
case("str-keys", lambda: vals(pd.Series({"a": 1, "b": 2}, index=["b", "c", "a"])))
case("str-keys bool-values", lambda: vals(pd.Series({"a": True, "b": False}, index=["b", "c"])))
case("int-keys float-labels", lambda: vals(pd.Series({1: 10, 2: 20}, index=[1.0, 3.0])))
case("nan-key", lambda: vals(pd.Series({nan: 1, "a": 2}, index=[nan, "a", "b"])))
case("none-key", lambda: vals(pd.Series({None: 1, "a": 2}, index=[None, "a"])))
case("empty dict", lambda: vals(pd.Series({}, index=["a", "b"])))
