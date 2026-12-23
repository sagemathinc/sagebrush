"""to_datetime of strings in unusual forms, alone and in pairs: spaces around a year, unpadded ISO times, words that
are no part of a date."""
import warnings

import pandas as pd

warnings.simplefilter("ignore")
FORMS = ["2024-02-30", "2024-xx-01", "bad", " 2020", "2021", "2020 ", "2020-01 ", "2020-02", "2020-01", "2024-01-02",
         "2020-1-2T03:04:05", "2020-1-2", "2020-01-02 3:04", "2020-1-2 03:04:05", "2020-01-02T3:04", "2020-1-02T03:04",
         "2020-13-01", "", "NaT", None, "2020-1-2T03:04:05.5", "2020-01-02 foo", "1st bar 2020"]
# (forms with a q, and words, that are no date either)
WORDS = ["q", "q1", "2024q5", "2024q0", "2024q12", "seq1", "2024q", "20241q", "2024q1 x", "2024-01-0q", "tomorrow", "noon", "Today", "NOW", "Now", "today ", " now", "now.", "xjan", "bad mar", "jan feb",
         "mar am", "?"]
for errors in ("raise", "coerce"):
    for x in FORMS + WORDS:
        try:
            r = pd.to_datetime(x, errors=errors)
        except Exception as e:
            r = type(e).__name__
        print(errors, repr(x), "|", r)
    for x in ("Today", "NOW", "now "):
        for y in ([x, "2024-01-01"], ["2024-01-01", x], [x, x]):
            try:
                r = [str(t) for t in pd.to_datetime(y, errors=errors)]
            except Exception as e:
                r = type(e).__name__
            print(errors, y, "|", r)
    print(errors, (pd.Series(pd.to_datetime(["2024-01-01"])) == "Today").tolist())
    for x in FORMS:
        for y in FORMS:
            if x in ("", "NaT", None) and y in ("", "NaT", None):
                continue
            try:
                r = [str(t) for t in pd.to_datetime([x, y], errors=errors)]
            except Exception as e:
                r = type(e).__name__
            print(errors, repr(x), repr(y), "|", r)

# (pandas reads these; a build that doesn't must refuse them, never take them for NaT or for no date)
READ = ["2024q1", "2024Q2", "24q1", "24-q4", "2024-q3", "1q2024", "4q-2024", "1q24", "1 q1", "4q 4", "mar", "MAR", "of mar", "september", "Jan 5 2024",
        "2024 may", "now", "today"]
for errors in ("raise", "coerce"):
    for x in READ:
        # (after an ISO date only the last two are read, and only the day's name gives pandas a format of its own)
        for arg in [x, [x], [x, x], [x, "bad"]] + [["2024-01-01", x]] * (x in ("now", "today")) + [[x, "2024-01-01"]] * (x != "Jan 5 2024"):
            try:
                r = pd.to_datetime(arg, errors=errors)
                ok = r is not pd.NaT if arg is x else r[arg.index(x)] is not pd.NaT
            except NotImplementedError:
                ok = True
            except Exception as e:
                ok = errors == "raise" and "bad" in arg
            print(errors, arg, ok)
