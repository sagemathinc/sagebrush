# Series(dict, index=) without dtype (issue #15948): pandas makes the dict a Series on its keys, then reindexes it on
# index, each label found as its get_indexer finds it; a date string matches a Timestamp key, a label it lacks is
# missing.  With dtype= the values are cast first (the other branch), shown here for comparison.  Strings are read
# as times all or none: one of only spaces, or one that isn't a time, leaves them all strings.  Other keys are
# looked up as given.
import datetime
import math

import numpy as np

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
case("empty dict", lambda: vals(pd.Series({}, index=["a", "b"])))
case("ts-keys whitespace label", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=["2024-01-01", " "])))
case("ts-keys empty and NaT labels", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=["2024-01-01", "", "NaT"])))
case("ts-keys non-date label", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=["2024-01-01", "x"])))
case("ts-keys padded label", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=[" 2024-01-01"])))
case("none-key nat-nan labels", lambda: vals(pd.Series({None: 1, "x": 2}, index=[pd.NaT, nan])))
case("uint8 key", lambda: vals(pd.Series({np.uint8(1): 7, 2: 8}, index=[1, 2])))
case("big value unselected", lambda: vals(pd.Series({"x": 7, "y": 2**53 + 1}, index=["x"])))
case("big key missed", lambda: vals(pd.Series({2**53 + 1: 4}, index=[0])))
case("ts-keys none label", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=["2024-01-01", None])))
case("ts-keys nan label", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=["2024-01-01", nan])))
case("ts-keys date and timestamp", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=[datetime.date(2024, 1, 1), TS("2024-01-01")])))
case("ts-keys date and none", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=[datetime.date(2024, 1, 1), None])))
case("ts-keys padded NaT", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=["2024-01-01", "NaT "])))
case("ts-keys digit label", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=["2024-01-01", "item1"])))
case("ts-keys none value unselected", lambda: vals(pd.Series({TS("2024-01-01"): None, TS("2024-01-02"): 2}, index=["2024-01-01"])))
case("ts-keys float value unselected", lambda: vals(pd.Series({TS("2024-01-01"): 1, TS("2024-01-02"): 1.5}, index=["2024-01-01"])))
case("ts-keys repeated label", lambda: vals(pd.Series({TS("2024-01-01"): 1}, index=["2024-01-01", "2024-01-01"])))


def two_days():
    return {TS("2024-01-01"): 1.0, TS("2024-01-02"): 2.0}


# (strings alongside NaT, a Timestamp or a date: pandas reads none of the strings as times)
case("ts-keys NaT then string", lambda: vals(pd.Series(two_days(), index=[pd.NaT, "2024-01-01"])))
case("ts-keys string then NaT", lambda: vals(pd.Series(two_days(), index=["2024-01-01", pd.NaT])))
case("ts-keys NaT then string dtype float", lambda: vals(pd.Series(two_days(), index=[pd.NaT, "2024-01-01"], dtype="float64")))
case("ts-keys string then NaT dtype float", lambda: vals(pd.Series(two_days(), index=["2024-01-01", pd.NaT], dtype="float64")))
case("ts-keys timestamp and string", lambda: vals(pd.Series(two_days(), index=[TS("2024-01-01"), "2024-01-02"])))
case("ts-keys date and string", lambda: vals(pd.Series(two_days(), index=[datetime.date(2024, 1, 1), "2024-01-02"])))
case("ts-keys NaT and timestamp", lambda: vals(pd.Series(two_days(), index=[pd.NaT, TS("2024-01-01")])))
case("ts-keys NaT and date", lambda: vals(pd.Series(two_days(), index=[pd.NaT, datetime.date(2024, 1, 1)])))
case("ts-keys none then string", lambda: vals(pd.Series(two_days(), index=[None, "2024-01-01"])))
case("ts-keys string then timestamp", lambda: vals(pd.Series(two_days(), index=["2024-01-01", TS("2024-01-02")])))
# (the strings pandas reads as NaT beside dates; others of those letters aren't times)
for nat_text in ("nat", "NAT", "nan", "NaN", "NAN", "Nat", "nAn", "nat "):
    case("ts-keys label %r" % nat_text, lambda: vals(pd.Series(two_days(), index=["2024-01-01", nat_text])))
# (issue #18294, fixed by its reindex rules: the dtype comes from all the dict's values, a bool label never finds a
# number key nor a number label a bool key, a None key is found by a NaN or None label, and a NaT key sits apart)
case("no label matches: dtype of all values", lambda: vals(pd.Series({1: "x", "1": "y", 2.0: "z"}, index=["q"])))
case("empty index: dtype of all values", lambda: vals(pd.Series({"a": 1, "b": 2}, index=[])))
case("bool labels, number keys", lambda: vals(pd.Series({1: 10, 2: 20, 3: 30}, index=[True, False])))
case("number labels, bool keys", lambda: vals(pd.Series({True: 1, False: 0}, index=[1, 2, 4])))
case("none key, nan label", lambda: vals(pd.Series({None: 1.0, "a": 2.0}, index=[nan, "a"])))
case("none key, none label", lambda: vals(pd.Series({None: 1.0, "a": 2.0}, index=[None, "a"])))
case("NaT key, date-string labels", lambda: vals(pd.Series({pd.NaT: 5.0, TS("2024-01-01"): 1.0}, index=["2024-01-01", "2024-01-02", "2024-01-03"])))
# (and more Series(dict, index=) rows without dtype from #15967's merge with #18463: None among the values, a float
# among them cast to str, bool keys with 0/1 and int labels, int and float keys with bool labels, str values unfound)
case("merge-18463.none-value-selected", lambda: vals(pd.Series({"a": 1, "b": None}, index=["b"])))
case("merge-18463.float-among-values-astype-str", lambda: pd.Series({"a": 1, "b": 2.5}, index=["a"]).astype(str).tolist())
case("merge-18463.bool-keys-zero-one-labels", lambda: vals(pd.Series({True: 4, False: 5}, index=[0, 1])))
case("merge-18463.bool-key-int-labels", lambda: vals(pd.Series({True: 7.0}, index=[2, 1])))
case("merge-18463.int-key-bool-label", lambda: vals(pd.Series({1: 7.0, 0: 8.0}, index=[True, 2])))
case("merge-18463.float-key-bool-label", lambda: vals(pd.Series({1.0: 7.0}, index=[True, False])))
case("merge-18463.str-values-no-key", lambda: vals(pd.Series({"a": "x", "b": "y"}, index=["c"])))
