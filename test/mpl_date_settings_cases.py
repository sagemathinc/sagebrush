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
# (round 2: the seconds' point alone, up to 18 fraction digits, offsets that are times, ASCII digits and whitespace,
# whitespace only before a date; numpy's warnings passed on: time zones (anything after a time), the generic unit)
import warnings
for v in ("1970-01-01T00:00:00.", "1970-01-01T00:00:00.+01:30", "1970-01-01T00:00:00.Z", "1970-01-01T00:00.", "1970-01-01T00.",
          "1970-01-01.", "2000-01-01T00:00+24:00", "2000-01-01T00:00-00:60", "2000-01-01T00:00+23:59",
          "2000-01-01T00:00:00.123456789012345678", "2000-01-01T00:00:00.1234567890123456789", " NaT", " now", " ",
          " 2000", "٢٠٠٠-01-01", "2000-01-01T00:00:00 ", "2000-01-01 00:00x", "2000-01-01T0",
          "2000-01-01Tx", "nat", "", None, "2000-01-01T00:00:00Z"):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            mpl.rcParams["date.epoch"] = v; r = "ok"
        except Exception as e:
            r = "!! %s" % type(e).__name__
    print("epoch2", repr(v), r, [x.category.__name__ for x in w])
    mpl.rcdefaults()
