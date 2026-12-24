# Columns of strings beside times: a string with a zone, a label, a word or a number is no time here, and one such string
# makes a column unequal to every time (pandas 3.1.0's output)
import warnings
import numpy as np
import pandas as pd
import datetime as D
warnings.simplefilter("ignore")
t = pd.Timestamp("2024-01-01"); u = pd.Timestamp("2024-01-02")
def f(g):
    try: r = g(); return repr(r.tolist() if hasattr(r, "tolist") else r)
    except Exception as e: return type(e).__name__ + ": " + str(e).split("\n")[0][:60]
T = pd.Series([t, u], name="when")
ROWS = [[a, b] for a in ("2024-01-01", "2024-01-01T00:00:00Z", None, "A1", "M1") for b in
        ("2024-01-02", "2024-01-02T00:00:00Z", "2024-01-02 00:00:00+00:00", "2024-01-02T00:00:00.000Z", "2024-01-02 00:00:00 +0100", "2024-01-02 00:00 UTC", "2024-01-02 UTC", "2024-01-02 EST", "2024-01-02 00:00 EST", "A1", "ID-7", "item 3", "1",
         "12", "999.5", "+5", "12345", "1704067200", "Q1 2024", "2024 Q1", "FY2024", "W1 2024", "unknown", "N/A", "TBD", "", "nan", "3M", "7UP", "10%", "#3", "$5", "5PM", "05", "M1", "9999-12-31", "0001-01-01", "3000", "1000", "2024-13-01", None)]
UNSURE = ("3M", "5PM", "05", "M1")
for r in ROWS:
    if r[1] in UNSURE and r[0] == "2024-01-01" or r[0] == "M1" and r[1] == "2024-01-02":
        continue  # (the answer depends on whether pandas reads the label as a time of the year 1: refused)
    for d in ("str", object):
        s = pd.Series(r, dtype=d)
        print(r, d if d == "str" else "object", *[f(g) for g in (lambda: s == T, lambda: T == s, lambda: s != T, lambda: T.eq(s), lambda: s.ne(T), lambda: pd.Index(r, dtype=d) == pd.Index([t, u]), lambda: pd.Index([t, u]) != pd.Index(r, dtype=d), lambda: T == r[1], lambda: T != r[1], lambda: T == r)])
    df = pd.DataFrame({"when": T, "raw": r})
    print(f(lambda: df[df["raw"] == df["when"]].index), f(lambda: (df["raw"] != df["when"]).sum()), f(lambda: (df == pd.DataFrame({"when": r, "raw": T})).values))
for v in ((D.date(2024, 1, 1), D.date(2024, 1, 2)), (t, D.date(2024, 1, 2)), (D.date(2024, 1, 1), None), (D.date(2024, 1, 1), "a"), (D.datetime(2024, 1, 1), u), (t, None)):
    print(v, *[f(g) for g in (lambda: T == v, lambda: T != v, lambda: T == list(v), lambda: T != list(v))])
a, b, c = pd.Index([1, 5], name="a"), pd.Index([2, 3], name="b"), pd.Index([1, 2])
for u in ("add", "subtract", "multiply", "true_divide", "floor_divide", "remainder", "power", "maximum", "minimum", "fmax", "fmin", "hypot", "arctan2", "copysign", "logaddexp"):
    print(u, [getattr(np, u)(x, y).name for x, y in ((a, b), (b, a), (a, c), (c, b), (a, a), (a, [1, 2]), ([1, 2], b))])
