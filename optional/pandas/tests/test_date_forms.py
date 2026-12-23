"""to_datetime of strings in unusual forms, alone and in pairs: spaces around a year, unpadded ISO times, words that
are no part of a date."""
import warnings

import pandas as pd

warnings.simplefilter("ignore")
FORMS = ["2024-02-30", "2024-xx-01", "bad", " 2020", "2021", "2020 ", "2020-01 ", "2020-02", "2020-01", "2024-01-02",
         "2020-1-2T03:04:05", "2020-1-2", "2020-01-02 3:04", "2020-1-2 03:04:05", "2020-01-02T3:04", "2020-1-02T03:04",
         "2020-13-01", "", "NaT", None, "2020-1-2T03:04:05.5", "2020-01-02 foo", "1st bar 2020"]
for errors in ("raise", "coerce"):
    for x in FORMS:
        try:
            r = pd.to_datetime(x, errors=errors)
        except Exception as e:
            r = type(e).__name__
        print(errors, repr(x), "|", r)
    for x in FORMS:
        for y in FORMS:
            if x in ("", "NaT", None) and y in ("", "NaT", None):
                continue
            try:
                r = [str(t) for t in pd.to_datetime([x, y], errors=errors)]
            except Exception as e:
                r = type(e).__name__
            print(errors, repr(x), repr(y), "|", r)
