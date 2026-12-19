# drop on a repeated DatetimeIndex, and reset_index's columns, as pandas':
# - a repeated DatetimeIndex drops by isin, which never matches a string to a time, while the missing-label check
#   parses the string: such a label is found (no KeyError) yet drops no row; a Timestamp label drops every row of it,
#   and strings mixed with times are missing; strings with None or a NaN stay strings (None is found when the index
#   has a NaT, and drops nothing), while in a mixed list only pd.NaT itself matches the NaT labels;
# - reset_index inserts the old index's label into the columns' index: its name is kept, and an object index stays
#   object (a str or an int index, or an empty object one, infers as before).
import warnings
import pandas as pd
from _cases import case

rep = pd.DatetimeIndex(["2020-01-01", "2020-01-01", "2020-01-02"])
uniq = pd.DatetimeIndex(["2020-01-01", "2020-01-02"])

case("drop-repeated-str-list", lambda: pd.Series([10, 20, 30], index=rep).drop(["2020-01-01"]))
case("drop-repeated-str", lambda: pd.Series([10, 20, 30], index=rep).drop("2020-01-01"))
case("drop-repeated-timestamp", lambda: pd.Series([10, 20, 30], index=rep).drop([pd.Timestamp("2020-01-01")]))
def error_type(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__


# (strings mixed with times are compared as objects: missing; the message's layout is pandas' array repr)
case("drop-repeated-mixed", lambda: error_type(lambda: pd.Series([10, 20, 30], index=rep).drop(["2020-01-02", pd.Timestamp("2020-01-01")])))
case("drop-repeated-mixed-ignore", lambda: pd.Series([10, 20, 30], index=rep).drop(["2020-01-02", pd.Timestamp("2020-01-01")], errors="ignore"))
case("drop-repeated-missing-str", lambda: pd.Series([10, 20, 30], index=rep).drop(["2020-01-05"]))
case("drop-repeated-missing-ignore", lambda: pd.Series([10, 20, 30], index=rep).drop(["2020-01-05"], errors="ignore"))
case("drop-unique-str", lambda: pd.Series([10, 20], index=uniq).drop(["2020-01-01"]))
nat = pd.DatetimeIndex(["2020-01-01", "2020-01-01", None])
case("drop-repeated-strs-nat-ignore", lambda: pd.Series([10, 20, 30], index=nat).drop(["NaT", pd.NaT], errors="ignore"))
case("drop-repeated-strs-nat", lambda: error_type(lambda: pd.Series([10, 20, 30], index=nat).drop(["NaT", pd.NaT])))
case("drop-repeated-str-nat-ignore", lambda: pd.Series([10, 20, 30], index=nat).drop(["2020-01-01", pd.NaT], errors="ignore"))
case("drop-repeated-str-ts-none-ignore", lambda: pd.Series([10, 20, 30], index=nat).drop(["2020-01-01", pd.Timestamp("2020-01-01"), None], errors="ignore"))
case("drop-repeated-str-none", lambda: pd.Series([10, 20, 30], index=nat).drop(["2020-01-01", None]))
case("drop-repeated-str-nan", lambda: pd.Series([10, 20, 30], index=nat).drop(["2020-01-01", float("nan")]))
case("drop-repeated-none-first", lambda: pd.Series([10, 20, 30], index=nat).drop([None, "2020-01-01"]))
case("drop-repeated-str-none-no-nat", lambda: error_type(lambda: pd.Series([10, 20, 30], index=rep).drop(["2020-01-01", None])))
case("drop-repeated-str-none-no-nat-ignore", lambda: pd.Series([10, 20, 30], index=rep).drop(["2020-01-01", None], errors="ignore"))
case("drop-repeated-missing-str-none", lambda: error_type(lambda: pd.Series([10, 20, 30], index=nat).drop(["x", None])))
case("frame-drop-columns-strs-nat", lambda: pd.DataFrame([[1, 2, 3]], columns=nat).drop(columns=["NaT", pd.NaT], errors="ignore"))
def drop_inplace(d, **kw):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        d.drop(inplace=True, **kw)
    return d


case("frame-drop-columns-strs-nat-inplace", lambda: drop_inplace(pd.DataFrame([[1, 2, 3]], columns=nat), columns=["NaT", pd.NaT], errors="ignore"))
case("frame-drop-repeated-str", lambda: pd.DataFrame({"v": [10, 20, 30]}, index=rep).drop(index=["2020-01-02"]))
case("frame-drop-repeated-timestamp", lambda: pd.DataFrame({"v": [10, 20, 30]}, index=rep).drop(index=pd.Timestamp("2020-01-02")))
case("drop-repeated-str-index", lambda: pd.Series([1, 2, 3], index=["a", "a", "b"]).drop(["a"]))


def cols(f):
    c = f.columns
    return (list(c), c.name, str(c.dtype))


case("reset-object-named", lambda: cols(pd.DataFrame([[1]], columns=pd.Index(["x"], dtype=object, name="fields")).reset_index()))
case("reset-str-named", lambda: cols(pd.DataFrame([[1]], columns=pd.Index(["x"], name="fields")).reset_index()))
case("reset-int-named", lambda: cols(pd.DataFrame([[1, 2]], columns=pd.Index([5, 6], name="n")).reset_index()))
case("reset-level0-named", lambda: cols(pd.DataFrame({"index": [1]}, columns=pd.Index(["index"], name="f")).reset_index()))
case("reset-object-unnamed", lambda: cols(pd.DataFrame([[1]], columns=pd.Index(["x"], dtype=object)).reset_index()))
case("reset-str", lambda: cols(pd.DataFrame({"x": [1]}).reset_index()))
case("reset-range", lambda: cols(pd.DataFrame([[1, 2]]).reset_index()))
case("reset-empty-columns", lambda: cols(pd.DataFrame(columns=[]).reset_index()))
case("reset-no-columns", lambda: cols(pd.DataFrame(index=[1, 2]).reset_index()))
case("reset-named-index", lambda: cols(pd.DataFrame({"x": [1]}, index=pd.Index([7], name="key")).reset_index()))
case("reset-drop", lambda: cols(pd.DataFrame([[1]], columns=pd.Index(["x"], dtype=object, name="fields")).reset_index(drop=True)))
case("reset-frame", lambda: pd.DataFrame([[1]], columns=pd.Index(["x"], dtype=object, name="fields")).reset_index())


# (pd.NaT drops every NaT label of a DatetimeIndex, unique or repeated, in a Series' index or a frame's either axis;
# None and a float NaN alone don't (their KeyError); a unique DatetimeIndex takes a list as pandas' Index of it:
# strings with NaT or a Timestamp stay objects, so they are missing, while strings with None or a NaN are times, the
# None or NaN its NaT)
nat_u = pd.DatetimeIndex(["2020-01-01", None, "2020-01-02"])
nat_r = pd.DatetimeIndex([None, "2020-01-01", None])
case("drop-nat-unique", lambda: pd.Series([10, 20, 30], index=nat_u).drop(pd.NaT))
case("drop-nat-unique-list", lambda: pd.Series([10, 20, 30], index=nat_u).drop([pd.NaT]))
case("drop-nat-repeated", lambda: pd.Series([10, 20, 30], index=nat_r).drop(pd.NaT))
case("drop-nat-none-alone", lambda: error_type(lambda: pd.Series([10, 20, 30], index=nat_u).drop([None])))
case("drop-nat-nan-alone", lambda: error_type(lambda: pd.Series([10, 20, 30], index=nat_u).drop([float("nan")])))
case("drop-nat-missing", lambda: error_type(lambda: pd.Series([10, 20], index=uniq).drop(pd.NaT)))
case("drop-nat-missing-ignore", lambda: pd.Series([10, 20], index=uniq).drop(pd.NaT, errors="ignore"))
case("frame-drop-nat-index", lambda: pd.DataFrame({"v": [10, 20, 30]}, index=nat_u).drop(index=pd.NaT))
case("frame-drop-nat-columns", lambda: pd.DataFrame([[1, 2, 3]], columns=nat_u).drop(columns=pd.NaT))
case("drop-unique-nat-str", lambda: error_type(lambda: pd.Series([10, 20, 30], index=nat_u).drop([pd.NaT, "2020-01-01"])))
case("drop-unique-nat-str-ignore", lambda: pd.Series([10, 20, 30], index=nat_u).drop([pd.NaT, "2020-01-01"], errors="ignore"))
case("drop-unique-ts-str", lambda: error_type(lambda: pd.Series([10, 20, 30], index=nat_u).drop([pd.Timestamp("2020-01-01"), "2020-01-02"])))
case("drop-unique-ts-str-ignore", lambda: pd.Series([10, 20, 30], index=nat_u).drop([pd.Timestamp("2020-01-01"), "2020-01-02"], errors="ignore"))
case("drop-unique-none-str", lambda: pd.Series([10, 20, 30], index=nat_u).drop([None, "2020-01-01"]))
case("drop-unique-nan-str", lambda: pd.Series([10, 20, 30], index=nat_u).drop([float("nan"), "2020-01-01"]))
