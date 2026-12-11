# rcParams date.epoch and boolean keys as Matplotlib 3.11.1 validates them (expected output: test/mpl-date-settings.test.ts).
import matplotlib as mpl, datetime
import numpy as np
V = ("2000-02-29T00:00:00", "1970-01-01T00:00:00Z", "2000-01-01T00:00+01:30", "NaT", "today", "now", "42", "", " 2000", None, b"2000", "10001-02-29", "2001-01-01\n", "nope", 0, "2000-13-01", "2000-02-30", "2001-02-29", "1970-01-01T25:00", "2000-01-01 12:00", "2000-01-01T12", "2000-01-01T12:30:15.123456789", "-0042-01-01", "+2000-01-01", "2000-01-01T24:00", "2000-01-01T23:59:60", "2000-01-01T00:00-0130", "2000-01-01T00:00+01", "TODAY", "nat", "2000-1-1", "20000101", "2000-01-01 ", "\t2000", "2000-01-01T00:00:00.5Z", datetime.date(2000, 1, 1), 2000.0, "1900-02-29", "2000-02-29")
for v in V:
    try:
        mpl.rcParams["date.epoch"] = v; print("epoch", repr(v), "ok")
    except Exception as e:
        print("epoch", repr(v), "!!", type(e).__name__, e)
    mpl.rcdefaults()
for v in ("BAD", "None", np.array([1, 2]), [1], "T", "Y", "No", "OFF", 1.0, 2, 1.5, np.True_, "t", "y", "no", "off", "yes", "on"):
    try:
        mpl.rcParams["axes.grid"] = v; print("bool", repr(v), "->", repr(mpl.rcParams["axes.grid"]))
    except Exception as e:
        print("bool", repr(v), "!!", type(e).__name__, e)
    mpl.rcdefaults()
