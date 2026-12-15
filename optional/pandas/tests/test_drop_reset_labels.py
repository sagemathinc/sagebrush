# drop on a repeated DatetimeIndex, and reset_index's columns, as pandas':
# - a repeated DatetimeIndex drops by isin, which never matches a string to a time, while the missing-label check
#   parses the string: such a label is found (no KeyError) yet drops no row; a Timestamp label drops every row of it,
#   and strings mixed with times are missing;
# - reset_index inserts the old index's label into the columns' index: its name is kept, and an object index stays
#   object (a str or an int index infers as before).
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
case("reset-no-columns", lambda: cols(pd.DataFrame(index=[1, 2]).reset_index()))
case("reset-named-index", lambda: cols(pd.DataFrame({"x": [1]}, index=pd.Index([7], name="key")).reset_index()))
case("reset-drop", lambda: cols(pd.DataFrame([[1]], columns=pd.Index(["x"], dtype=object, name="fields")).reset_index(drop=True)))
case("reset-frame", lambda: pd.DataFrame([[1]], columns=pd.Index(["x"], dtype=object, name="fields")).reset_index())
