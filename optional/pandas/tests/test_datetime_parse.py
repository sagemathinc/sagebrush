# to_datetime's parsing (B88): exact formats, inferred formats, numbers with a unit and an origin, and
# frames of date fields, compared with pandas 3.1 itself.  Generic data only.
import datetime as dt
import warnings
import numpy as np
import pandas as pd
from _cases import case


def warned(fn):
    # (the result, then each warning's category and text)
    def run():
        with warnings.catch_warnings(record=True) as ws:
            warnings.simplefilter("always")
            r = fn()
        return [r, [(w.category.__name__, str(w.message)) for w in ws]]
    return run


def short(fn):
    # (an error's first sentence: pandas' advice after it is pinned once, by fmt.advice)
    def run():
        try:
            return fn()
        except Exception as e:
            return "%s: %s" % (type(e).__name__, str(e).split(". You might")[0])
    return run


# a format is matched exactly: nothing left over, nothing skipped
case("fmt.trailing-space-coerce", lambda: pd.to_datetime("2020-01-01 ", format="%Y-%m-%d", errors="coerce"))
case("fmt.trailing-space", lambda: pd.to_datetime("2020-01-01 ", format="%Y-%m-%d"))
case("fmt.leading-space", short(lambda: pd.to_datetime(" 2020-01-01", format="%Y-%m-%d")))
case("fmt.leading-space-in-format", lambda: [pd.to_datetime(" 2020-01-01", format=" %Y-%m-%d"), pd.to_datetime("  2020-01-01", format=" %Y-%m-%d")])
case("fmt.spaces-dotted", short(lambda: [pd.to_datetime("01.02.2020 ", format="%d.%m.%Y")]))
case("fmt.advice", lambda: pd.to_datetime(["2020-01-01", "2020-02-30"], format="%Y-%m-%d"))
# a space in a format matches any run of whitespace; letters match in either case
case("fmt.space-run", lambda: [pd.to_datetime("2020  01 01", format="%Y %m %d", errors="coerce"), pd.to_datetime("2020\t01 01", format="%Y %m %d"), pd.to_datetime("2020 01 01", format="%Y  %m %d")])
case("fmt.letter-case", lambda: [pd.to_datetime("2020T01", format="%Yt%m", errors="coerce"), pd.to_datetime("2020-01-02t03:04", format="%Y-%m-%dT%H:%M")])
# pandas' ISO 8601 reader takes an ISO format first: unpadded fields, an empty fraction
case("fmt.iso-unpadded", lambda: pd.to_datetime(["2020-1-2", "2020-01-3 4:05"], format="%Y-%m-%d %H:%M", errors="coerce"))
case("fmt.iso-fraction", lambda: [pd.to_datetime("2020-01-01 00:00:59.", format="%Y-%m-%d %H:%M:%S.%f"), pd.to_datetime("2020-01-01 00:00:00.123456", format="%Y-%m-%d %H:%M:%S.%f")])
case("fmt.ymd-backtrack", lambda: pd.to_datetime(["20200102", "202011", "2020011"], format="%Y%m%d"))
case("fmt.dotted-fraction", lambda: pd.to_datetime("01.02.2020 00:00:00.5", format="%d.%m.%Y %H:%M:%S.%f"))
case("fmt.fraction-ten", short(lambda: pd.to_datetime("01.02.2020 00:00:00.1234567890", format="%d.%m.%Y %H:%M:%S.%f")))
case("fmt.nan-text", lambda: pd.to_datetime(["2020-01-01", "nan", "NaN", ""], format="%Y-%m-%d"))
case("fmt.spaced-nat", short(lambda: pd.to_datetime(["2020-01-01", " NaT"], format="%Y-%m-%d")))
# numbers with a format are parsed as text (deprecated); format and unit together are an error
case("fmt.number", warned(lambda: pd.to_datetime(2020, format="%Y")))
case("fmt.numbers", warned(lambda: [pd.to_datetime(2020.5, format="%Y"), pd.to_datetime(20200102, format="%Y%m%d"), pd.to_datetime([2020, "2021"], format="%Y")]))
case("fmt.number-series", warned(lambda: pd.to_datetime(pd.Series([2020.0, np.nan]), format="%Y")))
case("fmt.number-array", warned(lambda: pd.to_datetime(np.array([2020, 2021]), format="%Y")))
case("fmt.float-in-list", short(lambda: pd.to_datetime([2020.0, np.nan], format="%Y")))
case("fmt.nan-number", warned(lambda: pd.to_datetime(np.nan, format="%Y")))
case("fmt.bool", lambda: pd.to_datetime(True, format="%Y"))
case("fmt.bad-directive", lambda: [short(lambda: pd.to_datetime([], format="%Q"))(), short(lambda: pd.to_datetime("2020", format="%Y%"))(), short(lambda: pd.to_datetime(["2020 1"], format="%Y %E"))(), short(lambda: pd.to_datetime("2020", format="%Y %O"))()])
case("fmt.and-unit", lambda: pd.to_datetime("2020-01-01", format="%Y-%m-%d", unit="s"))
case("fmt.and-unit-list", lambda: pd.to_datetime([1], format="%Y", unit="s"))

# a list's format is inferred from its first string, kept exact
case("infer.unpadded", lambda: [pd.to_datetime(["2020-01-01", "2020-1-2"], errors="coerce"), pd.to_datetime(["2020-1-2", "2020-01-01"])])
case("infer.unpadded-time", lambda: [pd.to_datetime(["2020-01-01 01:02", "2020-01-01 1:2"]), pd.to_datetime(["2020-01-01 01:02:03", "2020-01-01 1:2:3"])])
case("infer.compact-backtrack", lambda: pd.to_datetime(["20200102", "202011"], errors="coerce"))
case("infer.trailing-space", lambda: pd.to_datetime(["2020-01-01", "2020-01-01 "], errors="coerce"))
case("infer.spaces", short(lambda: [pd.to_datetime([" 2020-01-01", "2020-01-02"])]))
case("infer.spaces-scalar", lambda: [pd.to_datetime(" 2020-01-01"), pd.to_datetime("2020-01-01 "), pd.to_datetime([" 2020-01-01"])])
case("infer.letter-case", lambda: [pd.to_datetime(["2020-01-01T00:00", "2020-01-02t00:00"], errors="coerce"), pd.to_datetime("2020-01-02t03:04")])
case("infer.double-space", lambda: pd.to_datetime(["2020-01-01  10:00", "2020-01-02  11:00"]))
case("infer.empty-fraction", lambda: pd.to_datetime(["2020-01-01 00:00:00.123", "2020-01-01 00:00:59."]).tolist())
case("infer.after-date", lambda: pd.to_datetime([dt.date(2020, 1, 1), "2020-01-01", "2020-01-01 01:00"], errors="coerce"))
case("infer.after-datetime", lambda: pd.to_datetime([None, dt.datetime(2020, 1, 1), "2020-01-01", "3/1/2020"]))
case("infer.after-nan", short(lambda: pd.to_datetime([np.nan, "2020-01-01", "2020-01-01 01:00"])))
case("infer.calendar", lambda: pd.to_datetime(["2020-01-01", "2020-02-30"]))
case("infer.calendar-first", warned(short(lambda: pd.to_datetime(["2020-02-30", "2020-01-01"]))))
case("infer.month-13", short(lambda: pd.to_datetime(["2020-01-01", "2020-13-01"])))
case("infer.hour-25", short(lambda: pd.to_datetime(["2020-01-01 10:00", "2020-01-01 25:00"])))
case("infer.leap-second", lambda: pd.to_datetime(["2020-01-01 00:00:00", "2020-01-01 00:00:60"]))
case("infer.nan-text", lambda: pd.to_datetime(["nan", "2020-01-01", "NaN", ""]))
case("infer.space-only", warned(short(lambda: pd.to_datetime([" ", "2020-01-01"]))))
case("infer.space-only-scalar", lambda: pd.to_datetime(" "))
case("infer.nan-scalar", lambda: pd.to_datetime("nan"))
# M/D/YYYY, read D/M/YYYY when the first number can't be a month (with pandas' warning)
case("slash.day-first", warned(lambda: pd.to_datetime("13/2/2020", errors="coerce")))
case("slash.day-first-raise", warned(lambda: pd.to_datetime("13/2/2020")))
case("slash.day-first-list", warned(lambda: [pd.to_datetime(["13/2/2020", "1/2/2020"]), pd.to_datetime(["13/2/2020", "2/13/2020"], errors="coerce")]))
case("slash.month-first-list", warned(lambda: pd.to_datetime(["1/2/2020", "13/2/2020"], errors="coerce")))
case("slash.unpadded", lambda: pd.to_datetime(["01/02/2020", "1/2/2020", "2/13/2020"]))
case("slash.neither", lambda: [pd.to_datetime("13/13/2020", errors="coerce"), short(lambda: pd.to_datetime("13/13/2020"))(), short(lambda: pd.to_datetime("0/1/2020"))()])
case("slash.past-month", lambda: [short(lambda: pd.to_datetime("2/30/2020"))(), short(lambda: pd.to_datetime("31/4/2020"))(), pd.to_datetime("4/31/2020", errors="coerce")])
case("slash.in-list", short(lambda: pd.to_datetime(["1/2/2020", "2/30/2020"])))
case("slash.timestamp", lambda: [pd.Timestamp("13/2/2020"), pd.Timestamp("2020-1-2"), short(lambda: pd.Timestamp("2/30/2020"))()])
# no format inferred: each string read alone, after pandas' warning
case("fallback.warning", warned(lambda: pd.to_datetime(["invalid", "2020-01-01"], errors="coerce")))
case("fallback.warning-raise", warned(short(lambda: pd.to_datetime(["invalid", "2020-01-01"]))))
case("fallback.no-warning", warned(lambda: [short(lambda: pd.to_datetime(["x", None]))(), short(lambda: pd.to_datetime(["x", "NaT", ""]))(), short(lambda: pd.to_datetime([None, "x"]))()]))
case("fallback.mixed", warned(lambda: pd.to_datetime(["x", "13/2/2020", "2020-1-2", "2020-01-01 10:00", "2/13/2020"], errors="coerce")))
# DatetimeIndex reads each string alone
case("index.mixed", lambda: [pd.DatetimeIndex(["2020-01-01", "2020-01-02 01:00"]), pd.DatetimeIndex(["2020-01-01", "3/1/2020", "2020-1-2"])])
case("index.errors", lambda: [short(lambda: pd.DatetimeIndex(["x"]))(), short(lambda: pd.DatetimeIndex(["2020-02-30"]))()])
case("index.name", lambda: [pd.to_datetime(pd.Index(["2020-01-01"], name="t")).name, pd.to_datetime(pd.DatetimeIndex(["2020-01-01"], name="t")).name, pd.to_datetime(pd.Index(["2020-01-01"], name="t"))])
# the years whose microseconds are exact, whatever the input
case("range.edges", lambda: [pd.to_datetime("1684-12-31"), pd.to_datetime("2255-05-31"), pd.to_datetime(["1684-12-31", "2255-05-31"]), pd.to_datetime("1/2/1690"), pd.to_datetime("1684-12-31", format="%Y-%m-%d")])


# numbers with a unit: pandas' rounding of a float's fraction, to the nanosecond (below a microsecond:
# refused here, shown as "sub-us")
def ts(x, unit, **kw):
    try:
        t = pd.to_datetime(x, unit=unit, **kw)
    except NotImplementedError:
        return "sub-us"
    return "sub-us" if t is not pd.NaT and t.nanosecond else str(t)


case("unit.floats", lambda: [ts(x, u) for x, u in [(1.5, "s"), (0.25, "ms"), (2.5, "us"), (1.75, "D"), (27.53648, "s"), (-1.5, "s"), (-0.000001, "s"), (5.367268518518519e-06, "D"), (0.1, "s"), (0.3, "ms")]])
case("unit.adjacent-s", lambda: [ts(x, "s") for x in [k / 1000000 for k in range(1, 400, 3)]])
case("unit.adjacent-ms", lambda: [ts(x, "ms") for x in [k / 1000 + 12345 for k in range(1, 400, 3)]])
case("unit.adjacent-D", lambda: [ts(x, "D") for x in [k / 86400 for k in range(1, 200, 7)] + [18262 + k / 86400000000 for k in range(0, 50000, 997)]])
case("unit.nextafter", lambda: [ts(np.nextafter(x, d), "s") for x in [1.5, 27.53648, 1000.000001, 0.000003] for d in (np.inf, -np.inf)])
case("unit.half-ns", lambda: [ts(x, u) for x in [0.0000000005, 1.0000000005, 3.0000000015, 0.0000025, 0.0000035] for u in ("s", "ms")])
case("unit.inf-coerce", lambda: [pd.to_datetime(np.inf, unit="s", errors="coerce"), pd.to_datetime(-np.inf, unit="s", errors="coerce"), pd.to_datetime(np.nan, unit="s"), pd.to_datetime(1e19, unit="s", errors="coerce")])
case("unit.inf", lambda: pd.to_datetime(np.inf, unit="s"))
case("unit.past-int64", lambda: pd.to_datetime(1e19, unit="s"))
case("unit.inf-list", lambda: pd.to_datetime([np.inf, 1], unit="s"))
case("unit.inf-array", lambda: pd.to_datetime(np.array([np.inf, 1.0]), unit="s"))
case("unit.big-int-coerce", lambda: [pd.to_datetime(10 ** 15, unit="s", errors="coerce"), pd.to_datetime(10 ** 14, unit="D", errors="coerce")])
case("unit.whole-floats", lambda: [pd.to_datetime([1.0, 2.0, np.nan], unit="s"), pd.to_datetime(np.array([86400.0]), unit="s"), pd.to_datetime(pd.Series([1.0, None]), unit="D")])
# an origin: the origin plus to_timedelta(arg, unit)
case("origin.string-input", lambda: pd.to_datetime(["2020-01-01"], unit="s", origin="1980-01-01"))
case("origin.string-scalar", lambda: pd.to_datetime("2020-01-01", unit="s", origin="1980-01-01"))
case("origin.none-in-list", lambda: pd.to_datetime([1, None], unit="s", origin="2000-01-01"))
case("origin.number", lambda: [pd.to_datetime(0, unit="s", origin=1), pd.to_datetime(0, unit="s", origin=1.5), pd.to_datetime([0, 1], unit="D", origin=1), pd.to_datetime(5, unit="D", origin=0.5), pd.to_datetime(np.int64(5), unit="s", origin=np.int64(1))])
case("origin.number-too-far", lambda: pd.to_datetime(5, unit="s", origin=1e30))
case("origin.fraction", lambda: [pd.to_datetime(0, unit="s", origin="2000-01-01 00:00:00.5"), pd.to_datetime(0, unit="D", origin="2000-01-01 00:00:00.5"), pd.to_datetime(1.5, unit="s", origin="2000-01-01")])
case("origin.types", lambda: [pd.to_datetime(0, unit="s", origin=pd.Timestamp("2000-01-01")), pd.to_datetime(0, unit="s", origin=dt.datetime(2000, 1, 1)), pd.to_datetime(0, unit="D", origin=dt.date(2000, 1, 1))])
case("origin.containers", lambda: [pd.to_datetime([1, 2], unit="s", origin="2000-01-01"), pd.to_datetime([1.0, np.nan], unit="s", origin="2000-01-01"), pd.to_datetime(np.array([1, 2]), unit="D", origin="2000-01-01"), pd.to_datetime([np.nan], unit="s", origin="2000-01-01")])
case("origin.series", lambda: pd.to_datetime(pd.Series([1, 2], name="a", index=[5, 6]), unit="s", origin="2000-01-01"))
case("origin.inf-coerce", lambda: pd.to_datetime(np.inf, unit="s", origin="2000-01-01", errors="coerce"))
case("origin.bad", lambda: pd.to_datetime(0, unit="s", origin="bad"))
case("origin.format-ignored", lambda: pd.to_datetime([1], unit="s", origin="2000-01-01", format="%Y"))
case("origin.julian", lambda: [pd.to_datetime(2440587.5, unit="D", origin="julian"), pd.to_datetime(2440588, unit="D", origin="julian"), pd.to_datetime([2440587.5, 2440588.5], unit="D", origin="julian")])
case("origin.julian-unit", lambda: pd.to_datetime(2440587.5, unit="s", origin="julian"))
case("origin.julian-no-unit", lambda: pd.to_datetime(0, origin="julian"))
case("origin.julian-text", lambda: [short(lambda: pd.to_datetime("5", unit="s", origin="julian"))(), short(lambda: pd.to_datetime(["5"], unit="D", origin="julian"))()])
case("origin.julian-far", lambda: pd.to_datetime(1e10, unit="D", origin="julian"))

# a frame (or dict) of date fields: a Series of datetime64[us]
case("fields.dict", lambda: pd.to_datetime({"year": [2020], "month": [1], "day": [2]}, errors="coerce"))
case("fields.frame", lambda: pd.to_datetime(pd.DataFrame({"year": [2020, 2021], "month": [1, 2], "day": [2, 3]}, index=["a", "b"])))
case("fields.time", lambda: pd.to_datetime({"year": [2020], "month": [1], "day": [2], "hour": [3], "minute": [4], "second": [5]}))
case("fields.sub-second", lambda: pd.to_datetime({"year": [2020], "month": [1], "day": [2], "ms": [3], "us": [4]}))
case("fields.names", lambda: pd.to_datetime({"Year": [2020], "MONTH": [1], "days": [2], "Hours": [1]}))
case("fields.missing-key", lambda: pd.to_datetime({"year": [2020], "month": [1]}))
case("fields.extra-key", lambda: pd.to_datetime({"year": [2020], "month": [1], "day": [2], "foo": [1]}))
case("fields.bad-month", lambda: [short(lambda: pd.to_datetime({"year": [2020], "month": [13], "day": [2]}))(), pd.to_datetime({"year": [2020], "month": [13], "day": [2]}, errors="coerce")])
case("fields.bad-day-time", lambda: pd.to_datetime({"year": [2020], "month": [2], "day": [30], "hour": [1]}))
case("fields.carry", lambda: [pd.to_datetime({"year": [2020], "month": [1], "day": [1], "hour": [25]}), pd.to_datetime({"year": [2020], "month": [1], "day": [1], "minute": [61]}), pd.to_datetime({"year": [2020], "month": [1], "day": [1], "second": [-1]})])
case("fields.nan-year", lambda: pd.to_datetime({"year": [2020.0, np.nan], "month": [1, 1], "day": [2, 3]}))
case("fields.fraction", lambda: [short(lambda: pd.to_datetime({"year": [2020.5], "month": [1], "day": [2]}))(), pd.to_datetime({"year": [2020.5], "month": [1], "day": [2]}, errors="coerce")])
case("fields.bool", lambda: pd.to_datetime({"year": [True], "month": [1], "day": [2]}))
case("fields.whole-float-hour", lambda: pd.to_datetime({"year": [2020], "month": [1], "day": [2], "hour": [2.0]}))
case("fields.coerce-row", lambda: [pd.to_datetime({"year": [2020, 2021], "month": [1, 1], "day": [2, 40]}, errors="coerce"), short(lambda: pd.to_datetime({"year": [2020, 2021], "month": [1, 1], "day": [2, 40]}))()])
case("fields.int32", lambda: pd.to_datetime({"year": np.array([2020], dtype=np.int32), "month": [1], "day": [2]}))
case("fields.empty", lambda: pd.to_datetime({"year": [], "month": [], "day": []}))
case("fields.format-unit-ignored", lambda: [pd.to_datetime({"year": [2020], "month": [1], "day": [2]}, format="%Y"), pd.to_datetime({"year": [2020], "month": [1], "day": [2]}, unit="s")])
case("fields.old-year", lambda: pd.to_datetime({"year": [1684], "month": [12], "day": [31]}))

# review of the B88 PR: the last of %Y and %y sets the year; numbers among strings in an inferred format; an
# origin past timedelta64's range; int64's minimum as NaT; a lowercase t read alone
case("review.year-order", lambda: [pd.to_datetime("2001-20-10-18", format="%Y-%y-%m-%d"), pd.to_datetime("20-2001-10-18", format="%y-%Y-%m-%d"), pd.to_datetime("2001-10-18-20", format="%Y-%m-%d-%y")])
case("review.inferred-numbers", warned(lambda: [pd.to_datetime(["20200101", 20200102], errors="coerce"), pd.to_datetime(["20200101", np.int64(20200102)]),
                                                 pd.to_datetime(["2020-01-01", 5], errors="coerce"), pd.to_datetime(["2020-01-01", 5.5], errors="coerce"),
                                                 pd.to_datetime(["2020", 2021.0], errors="coerce"), pd.to_datetime(["2020", 2021])]))
case("review.inferred-number-error", short(lambda: pd.to_datetime(["2020-01-01", 5])))
case("review.origin-overflow-coerce", lambda: pd.to_datetime(10000000000.5, unit="s", origin="2000-01-01", errors="coerce"))
case("review.origin-overflow", lambda: pd.to_datetime(10000000000.5, unit="s", origin="2000-01-01"))
case("review.int-nat", lambda: [pd.to_datetime([-(2 ** 63), 0], unit="us"), pd.to_datetime([-(2 ** 63), 0], unit="s"), pd.to_datetime(-(2 ** 63), unit="us"),
                                pd.to_datetime(np.array([-(2 ** 63), 0]), unit="ms"), pd.to_datetime([float(-(2 ** 63)), 0.0], unit="us")])
case("review.lowercase-t", warned(lambda: [pd.to_datetime(["x", "2020-01-01t01:02:03"], errors="coerce"), pd.to_datetime("2020-01-01t01:02:03")]))
case("review.year-alone", lambda: [pd.to_datetime("2020"), pd.to_datetime(["2020", "2021"])])

# second review of the B88 PR: int64's minimum with an origin, past datetime64[us] in a list, a year and month
case("review2.origin-int-nat", lambda: [pd.to_datetime([-2 ** 63, 1], unit="us", origin="2000-01-01"), pd.to_datetime(-2 ** 63, unit="us", origin="2000-01-01")])
case("review2.list-overflow-coerce", lambda: [pd.to_datetime([1, 10 ** 15], unit="s", errors="coerce"), pd.to_datetime(np.array([1, 10 ** 15]), unit="s", errors="coerce"),
                                              pd.to_datetime([1, 10 ** 15 * 1.0], unit="s", errors="coerce"), pd.to_datetime([1, 10 ** 19], unit="s", errors="coerce"),
                                              pd.to_datetime([1, 10 ** 14], unit="D", errors="coerce"), pd.to_datetime([1, 10 ** 15], unit="s", origin="2000-01-01", errors="coerce")])
case("review2.list-overflow", lambda: pd.to_datetime([1, 10 ** 15], unit="s"))
case("review2.year-month", lambda: [pd.to_datetime(["2020-01", "2020-02"]), pd.to_datetime("2020-01"), pd.to_datetime(["2020-1", "2020-02"]), pd.Timestamp("2020-01"), pd.Timestamp("2020")])
case("review2.year-month-mismatch", short(lambda: pd.to_datetime(["2020-01", "2020-02-03"])))

# third review of the B88 PR: int64's minimum as a float with an origin, a month past 12 read alone, an ISO
# hour, date fields with whole-float or missing milliseconds
case("review3.origin-float-nat", lambda: pd.to_datetime([float(-(2 ** 63)), 1.0], unit="us", origin="2000-01-01"))
case("review3.year-month-13", warned(lambda: [pd.to_datetime(["2020-13", "2020-01"], errors="coerce"), short(lambda: pd.to_datetime(["2020-13", "2020-01"]))(),
                                               short(lambda: pd.to_datetime("2020-13"))(), short(lambda: pd.to_datetime("2020-00"))()]))
case("review3.hour", warned(lambda: [pd.to_datetime("2020-01-01T01"), pd.to_datetime(["2020-01-01T01", "2020-01-02T03"]), pd.to_datetime(["2020-01-01 01", "2020-01-02 03"]),
                                     pd.to_datetime(["x", "2020-01-01T01"], errors="coerce"), short(lambda: pd.to_datetime(["2020-01-01T01", "2020-01-02"]))()]))
case("review3.fields-ms", lambda: [pd.to_datetime({"year": [2020], "month": [1], "day": [1], "ms": [1.0]}), pd.to_datetime({"year": [2020], "month": [1], "day": [1], "ms": [np.nan]}),
                                   pd.to_datetime({"year": [2020, 2020], "month": [1, 1], "day": [1, 1], "ms": [1.0, np.nan], "us": [2.0, 3.0]}),
                                   pd.to_datetime({"year": [2020], "month": [1], "day": [1], "us": [np.nan]}),
                                   pd.to_datetime({"year": [2020, 2020], "month": [1, 1], "day": [1, 2], "hour": [np.nan, 25.0]})])
case("review3.fields-bool-ms", lambda: pd.to_datetime({"year": [2020], "month": [1], "day": [1], "ms": [True]}))
case("review3.fields-bool-hour", lambda: pd.to_datetime({"year": [2020], "month": [1], "day": [1], "hour": [True]}))
case("review3.fields-bool-after-date", lambda: pd.to_datetime({"year": [2020], "month": [13], "day": [1], "ms": [True]}))
