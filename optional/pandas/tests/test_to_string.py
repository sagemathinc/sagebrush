# to_string() of a Series and a frame, as pandas 3.1: every row and column, a frame's texts in full, no footer.
import pandas as pd
from _cases import case

FRAMES = {"rows": pd.DataFrame({"a": range(70)}), "columns": pd.DataFrame([list(range(100, 130))] * 2),
          "text": pd.DataFrame({"t": ["q" * 80, "z"]}), "names": pd.DataFrame([[1, 2]], columns=["c" * 70, "d" * 70]),
          "label": pd.DataFrame({"a": [1]}, index=["r" * 90]), "empty": pd.DataFrame(), "no-rows": pd.DataFrame(columns=["a"]),
          "index-name": pd.DataFrame({"a": [1.5, None]}, index=pd.Index(["x", "y"], name="i"))}
SERIES = {"rows": pd.Series(range(70)), "name": pd.Series([1.5, 2], name="foo"), "text": pd.Series(["q" * 80]),
          "empty": pd.Series([], dtype="float64", name="k"), "index-name": pd.Series([1, 2], index=pd.Index(["x", "y"], name="i")),
          "category": pd.Series(["a", "b"], dtype="category")}
for name, d in FRAMES.items():
    case("frame.%s" % name, lambda: d.to_string())
    case("frame.%s.repr" % name, lambda: repr(d))
for name, s in SERIES.items():
    case("series.%s" % name, lambda: s.to_string())
    case("series.%s.repr" % name, lambda: repr(s))
with pd.option_context("display.max_rows", 3, "display.max_colwidth", 5, "display.width", 10):
    case("options.frame", lambda: FRAMES["text"].to_string() + FRAMES["columns"].to_string())
    case("options.series", lambda: SERIES["rows"].iloc[:9].to_string())
