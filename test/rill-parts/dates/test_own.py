"""The author's tests of the dates part, on Rill's values and through whole programs: calendar, examples of the help pages, our own choices, odd values for every argument, size."""
import datetime
import itertools
import json
import math
import os
import random
import sys
import time
from fractions import Fraction

import tools
from _memguard import SagebrushMemoryError
from _rill.parts.dates import dateletters as dl, daycount as dc, rdates
from tools import (BUILTINS, FORMALS, NULL, SESSION, NotSupported, RError, RList, RVector, chr_, dbl, int_, lgl)

passed = failed = 0


def check(what, got, want):
    global passed, failed
    if got == want:
        passed += 1
    else:
        failed += 1
        print("FAILED", what, "\n  got ", repr(got), "\n  want", repr(want))


def r(src):
    try:
        return "\n".join(x.rstrip() for x in tools.run_program(src).rstrip().split("\n"))
    except NotSupported:
        return "REFUSED"


def refused(before, call):
    """what a method called at once refuses in Rill's own words, "" for anything else"""
    try:
        tools.by_method(before, call)
    except NotSupported as e:
        return str(e)
    return ""


def shows(src, want):
    check(src, r(src), want)


def fails(src):
    check(src + "  [error]", r(src).startswith("Error"), True)


def calendar():
    y, m, d, k = -400, 1, 1, 0
    day = dc.day_number(-400, 1, 1)
    ok = True
    for _ in range(4 * 146097):
        ok = ok and dc.civil(day) == (y, m, d, k) and dc.day_number(y, m, d) == day
        leap = (y % 4 == 0) and (y % 100 != 0 or y % 400 == 0)
        day, d, k = day + 1, d + 1, k + 1
        if d > (31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)[m - 1]:
            m, d = m + 1, 1
        if m == 13:
            y, m, k = y + 1, 1, 0
    check("1600 years day by day", ok, True)
    check("they end on 1200-01-01", (y, m, d), (1200, 1, 1))
    base = datetime.date(1970, 1, 1).toordinal()
    ok = True
    for n in range(1, datetime.date.max.toordinal() + 1, 7):
        t = datetime.date.fromordinal(n)
        z = n - base
        iso = t.isocalendar()
        c = dc.civil(z)
        ok = ok and c[:3] == (t.year, t.month, t.day) and dc.iso_week(z) == (iso[0], iso[1])
        ok = ok and dc.weekday(z) == t.isoweekday() % 7
        ok = ok and "%02d" % dc.week_from(z, c[3], 0) == t.strftime("%U") and "%02d" % dc.week_from(z, c[3], 1) == t.strftime("%W")
    check("years 1 to 9999 against datetime", ok, True)
    ok = all(dc.day_number(y, *md) + 1 == dc.day_number(y + (md == (12, 31)), *nx)
             for y in range(-9999, 10000) for md, nx in (((12, 31), (1, 1)), ((2, 28), (2, 29) if dc.is_leap(y) else (3, 1))))
    check("ends of February and of the year, -9999 to 9999", ok, True)
    rng = random.Random(1)
    ok = True
    for _ in range(20000):
        z = rng.randrange(dc.FIRST_DAY, dc.LAST_DAY)
        y, m, d, _ = dc.civil(z)
        ok = ok and dc.day_number(y, m, d) == z and 1 <= d <= dc.month_length(y, m)
    check("round trip over the whole range", ok, True)


def pages():
    shows('x <- c("1jan1960", "2jan1960", "31mar1960", "30jul1960")\nas.Date(x, "%d%b%Y")',
          '[1] "1960-01-01" "1960-01-02" "1960-03-31" "1960-07-30"')
    shows('as.Date(c("02/27/92", "02/27/92", "01/14/92", "02/28/92", "02/01/92"), "%m/%d/%y")',
          '[1] "1992-02-27" "1992-02-27" "1992-01-14" "1992-02-28" "1992-02-01"')
    shows('as.Date(32768, origin = "1900-01-01")', '[1] "1989-09-19"')
    shows('as.Date(35981, origin = "1899-12-30"); as.Date(34519, origin = "1904-01-01")', '[1] "1998-07-05"\n[1] "1998-07-05"')
    shows('as.Date(734373) - 719529', '[1] "2010-08-23"')
    shows('z <- as.Date("01-01-01"); z; z - 365; as.Date("00-02-29")', '[1] "1-01-01"\n[1] "0-01-02"\n[1] "0-02-29"')
    shows('z <- as.Date("01-01-01"); format(z, "%04Y-%m-%d"); format(z, "%_4Y-%m-%d"); format(z, "%_Y-%m-%d")',
          '[1] "0001-01-01"\n[1] "   1-01-01"\n[1] "1-01-01"')
    shows('julian(as.Date("2024-01-01"), -2440588)', '[1] 2460311\nattr(,"origin")\n[1] -2440588')
    shows('as.difftime(c("0:3:20", "11:23:15"))', 'Time differences in mins\n[1]   3.333333 683.250000')
    shows('as.difftime(c("3:20", "23:15", "2:"), format = "%H:%M")', 'Time differences in hours\n[1]  3.333333 23.250000        NA')
    shows('z <- as.difftime(c(0,30,60), units = "mins"); z; as.numeric(z, units = "secs"); as.numeric(z, units = "hours"); format(z)',
          'Time differences in mins\n[1]  0 30 60\n[1]    0 1800 3600\n[1] 0.0 0.5 1.0\n[1] " 0 mins" "30 mins" "60 mins"')
    shows('length(seq.Date(as.Date("1910/1/1"), as.Date("1999/1/1"), "years"))', '[1] 90')
    shows('seq.Date(as.Date("2000/1/1"), by = "month", length.out = 12)[12]', '[1] "2000-12-01"')
    shows('seq.Date(as.Date("2000/1/1"), as.Date("2003/1/1"), by = "quarter")[13]', '[1] "2003-01-01"')
    shows('seq.Date(to = as.Date("2024-06-18"), by = "day", length.out = 21)[1]', '[1] "2024-05-29"')
    shows('st <- as.Date("1998-12-17"); en <- as.Date("2000-1-7"); ll <- seq.Date(en, st, by = "-1 month")\n'
          'x <- rev(ll[st < ll]); x[1]; length(x)', '[1] "1999-01-07"\n[1] 13')
    shows('st <- as.Date("1998-12-17"); en <- as.Date("2000-1-7"); sum(seq.Date(st, en, by = "m") != seq.Date(st, en, by = "1 month"))', '[1] 0')
    shows('d <- as.Date("2024-05-17"); trunc.Date(d, "months"); trunc.Date(d, "years"); trunc.Date(d, "year")',
          '[1] "2024-05-01"\n[1] "2024-01-01"\n[1] "2024-01-01"')
    shows('diff(as.Date(c("2024-01-01", "2024-01-15")), units = "weeks")', 'Time difference of 2 weeks')


def cutting():
    d = 'd <- as.Date(c("2024-01-31", "2024-03-01", "2024-01-05", NA)); '
    shows(d + 'cut.Date(d, "month")', '[1] 2024-01-01 2024-03-01 2024-01-01 <NA>\nLevels: 2024-01-01 2024-02-01 2024-03-01')
    shows(d + 'cut.Date(d, "month", labels = FALSE)', '[1]  1  3  1 NA')
    shows(d + 'cut.Date(d, "month", labels = c("J", "F", "M"))', '[1] J    M    J    <NA>\nLevels: J F M')
    shows(d + 'cut.Date(d, "quarter")', '[1] 2024-01-01 2024-01-01 2024-01-01 <NA>\nLevels: 2024-01-01')
    shows(d + 'cut.Date(d, "years", labels = FALSE)', '[1]  1  1  1 NA')
    shows(d + 'cut.Date(d, "2 months")', '[1] 2024-01-01 2024-03-01 2024-01-01 <NA>\nLevels: 2024-01-01 2024-03-01')
    shows('cut.Date(as.Date(c("2024-02-29", "2024-03-04", "2024-03-03")), "week")',
          '[1] 2024-02-26 2024-03-04 2024-02-26\nLevels: 2024-02-26 2024-03-04')
    shows('cut.Date(as.Date(c("2024-02-29", "2024-03-04", "2024-03-03")), "week", start.on.monday = FALSE)',
          '[1] 2024-02-25 2024-03-03 2024-03-03\nLevels: 2024-02-25 2024-03-03')
    b = 'b <- as.Date(c(20, 0, 10)); x <- as.Date(c(-1, 0, 9, 10, 20, 21)); '
    shows(b + 'cut.Date(x, b, labels = FALSE)', '[1] NA  1  1  2 NA NA')
    shows(b + 'cut.Date(x, b, labels = FALSE, right = TRUE)', '[1] NA NA  1  1  2 NA')
    shows(b + 'cut.Date(x, b, labels = FALSE, include.lowest = TRUE)', '[1] NA  1  1  2  2 NA')
    shows(b + 'cut.Date(x, b, labels = FALSE, right = TRUE, include.lowest = TRUE)', '[1] NA  1  1  1  2 NA')
    shows(b + 'cut.Date(x, 3, labels = FALSE)', '[1] 1 1 2 2 3 3')
    check("labels on which R and its page disagree", r(b + 'cut.Date(x, 3)'), "REFUSED")
    fails(b + 'cut.Date(x, "month", labels = c("a", "b", "c", "d"))')
    fails(b + 'cut.Date(x, "hour")')


def choices():
    shows('as.Date(c("2024-01-32", "2024-13-01", "2024-00-10", "2024-1", "24", "x"), "%Y-%m-%d")', '[1] NA NA NA NA NA NA')
    shows('as.Date("2024-02-30")', 'Error: ' + "this text can't be read as a date with any of the usual formats")
    shows('as.Date(c("31.12.2024", "1.1.2025"), "%d.%m.%Y")', '[1] "2024-12-31" "2025-01-01"')
    shows('as.Date("March 5, 2024", "%B %d, %Y")', '[1] "2024-03-05"')
    shows('as.Date("5 SEP 2024", format = "%d %b %Y")', '[1] "2024-09-05"')
    shows('as.Date("2024-01-31 11:30 PM -0100", "%Y-%m-%d %I:%M %p %z")', '[1] "2024-02-01"')
    shows('as.Date("2024-1-5 7", "%Y-%m-%e"); as.Date("2024-1- 5", "%Y-%m-%e")', '[1] "2024-01-05"\n[1] "2024-01-05"')
    shows('as.Date(c("2024-01-05", "zz"), optional = TRUE); as.Date("zz", optional = TRUE)', '[1] "2024-01-05" NA\n[1] NA')
    fails('as.Date("hello")')
    fails('as.Date(TRUE)')
    check("today", (r('as.Date("06-15", "%m-%d")'), r("Sys.Date()")), ("REFUSED", "REFUSED"))
    for f in "aAbBCdeFgGhHIjmMpSuUVwWyYDTRxXrc":
        got = [r('format(as.Date(%d), "%%%s")' % (n, f)) for n in range(18000, 20200, 97)]
        want = [datetime.datetime.combine(datetime.date.fromordinal(719163 + n), datetime.time()).strftime("%" + f) for n in range(18000, 20200, 97)]
        check("%" + f, got, ['[1] "%s"' % w for w in want])
    for f in ("%d.%m.%Y", "%Y%m%d", "%d%b%y", "%A, %d %B %Y", "%Y-%j", "%m/%d/%y"):
        ok = all(rdates.read_days([dl.write_day(n, dl.compile_writer(f))], [f]) == [float(n)] for n in range(0, 30000, 13) if n < 36159)
        check("write and read back " + f, ok, True)
    shows('format(as.Date("-5-01-02"))', 'Error: ' + "this text can't be read as a date with any of the usual formats")
    shows('as.Date(-1e6)', '[1] "-768-02-04"')
    shows('quarters(as.Date(c("2024-01-01", "2024-03-31", "2024-04-01", "2024-12-31")))', '[1] "Q1" "Q1" "Q2" "Q4"')
    shows('d <- as.Date(c("2024-01-05", "2024-01-01")); max(d); min(d); range(d); d[1] > "2024-01-02"', '[1] "2024-01-05"\n[1] "2024-01-01"\n[1] "2024-01-01" "2024-01-05"\n[1] TRUE')
    fails('as.Date(0) + as.Date(1)')
    fails('as.Date(0) * 2')
    fails('-as.Date(0)')
    fails('1 - as.Date(0)')
    fails('as.Date(0) == "zz"')
    fails('as.difftime(1, units = "days") * as.difftime(1, units = "days")')
    fails('x <- as.difftime(1, units = "days"); units(x) <- "h"; x')
    fails('difftime(as.Date(1), as.Date(0), units = "")')
    shows('as.difftime(7, units = "days") == as.difftime(1, units = "weeks")', '[1] TRUE')
    shows('as.difftime(3, units = "days") - as.difftime(1, units = "days")', 'Time difference of 2 days')
    shows('as.difftime(90, units = "mins"); as.difftime("90", "%M", "mins"); as.difftime("45", "%M", "mins")',
          'Time difference of 90 mins\nTime difference of NA mins\nTime difference of 45 mins')
    shows('format(as.difftime(c(1, 2.5), units = "hours"), with.units = FALSE); format(as.difftime(2/3, units = "hours"), digits = 3)', '[1] "1.0" "2.5"\n[1] "0.667 hours"')
    shows('round.Date(as.Date(c(0.4, 0.6, NA))); trunc.Date(as.Date(1.9))', '[1] "1970-01-01" "1970-01-02" NA\n[1] "1970-01-02"')
    fails('seq.Date(as.Date(0), as.Date(9), by = 1, length.out = 3)')
    fails('seq.Date(as.Date(0))')
    fails('seq.Date(as.Date(0), as.Date(9), by = -1)')
    fails('seq.Date(as.Date(0), as.Date(9), by = "hour")')
    fails('seq.Date(as.Date(0), by = "day", length.out = -1)')
    shows('seq.Date(as.Date("2024-01-31"), by = "month", length.out = 3)[2]', '[1] "2024-03-02"')
    shows('seq.Date(as.Date(0), as.Date(1), by = 0.1)[11]; length(seq.Date(as.Date(0), as.Date(1), by = 0.1))', '[1] "1970-01-02"\n[1] 11')
    shows('mean(as.Date(c("2024-01-01", "2024-01-03")))', '[1] "2024-01-02"')


def point1():
    """Which parts of a text make the day: against a search through the days, not against our own formula."""
    read = lambda text, f: r('as.Date("%s", "%s")' % (text, f))
    rng = random.Random(17)
    ok = True
    for _ in range(6000):  # a year, a week and a weekday: the day that the writer gives these numbers, or none
        y, week, wd, letter = rng.randrange(0, 10000), rng.randrange(54), rng.randrange(7), rng.choice("UW")
        want = [d for d in range(dc.day_number(y, 1, 1), dc.day_number(y + 1, 1, 1))
                if dc.weekday(d) == wd and dc.week_from(d, dc.civil(d)[3], letter == "W") == week]
        got = rdates.read_days(["%d %d %d" % (y, week, wd)], ["%%Y %%%s %%w" % letter])
        ok = ok and got == [float(want[0]) if want else None] and len(want) < 2
    check("a week and a weekday against a search", ok, True)
    for text, f, want in (
            ("2024 10 Mon", "%Y %U %a", "2024-03-11"), ("2024 10 Mon", "%Y %W %a", "2024-03-04"),
            ("2024 10 10 1", "%Y %U %W %u", None), ("2024 9 10 1", "%Y %U %W %u", "2024-03-04"),
            ("2024 0 1", "%Y %W %u", None), ("2023 0 0", "%Y %W %w", "2023-01-01"), ("2024 53 7", "%Y %W %u", None),
            ("2020 366", "%Y %j", "2020-12-31"), ("2019 366", "%Y %j", None), ("2020 60 5", "%Y %j %d", "2020-02-29"),
            ("2024-03-05 099 10 1", "%F %j %U %w", "2024-03-05"),
            ("19 85-03-04", "%C %y-%m-%d", "1985-03-04"), ("85 19-03-04", "%y %C-%m-%d", "1985-03-04"), ("18 03/04/05", "%C %D", "1805-03-04"),
            ("85 1999-03-04", "%y %Y-%m-%d", "1999-03-04"), ("1999 85-03-04", "%Y %y-%m-%d", "1985-03-04"),
            ("2024-01-02 5", "%F %d", "2024-01-05"), ("2024 5", "%Y %m", None), ("99/3/4", "%x", "1999-03-04"),
            ("86400", "%s", "1970-01-02"), ("1700000000", "%s", "2023-11-14"), ("x", "%s", None),
            ("2024-01-02 23:59:60.5", "%F %H:%M:%OS", "2024-01-02"), ("2024-01-02 1:2:61.1", "%F %H:%M:%OS", None),
            ("2024-01-02 1:2:.5", "%F %H:%M:%OS", None), ("2024-01-02 24:00:0.0", "%F %H:%M:%OS", "2024-01-03"), ("2024-01-02 24:00:0.1", "%F %H:%M:%OS", None)):
        check(f + " of " + text, read(text, f), '[1] "%s"' % want if want else "[1] NA")
    for text, f in (("10 1", "%U %u"), ("20 2024-01-02", "%C %F"), ("86400 5", "%s %H"), ("-5", "%s"), ("5.5", "%OS3"), ("9" * 40, "%s")):
        check(f + " of " + text, read(text, f), "REFUSED")
    # what is missing is today's, and today's date is refused (BASIS.md, J1)
    for text, f in (("15", "%d"), ("2024", "%Y"), ("2024 10", "%Y %U"), ("32", "%j")):
        check(f + " needs today", read(text, f), "REFUSED")
    check("the last digits of a time", BUILTINS["as.difftime"](SESSION, None, [(None, chr_(["0:0:1.1"])), ("format", chr_(["%H:%M:%OS"])), ("units", chr_(["secs"]))]).data, [1.1])


def point2():
    shows('format(as.Date(1.5), "%H:%M:%OS2 %OS0 %OS %%OS3 %OS6")', '[1] "00:00:00.00 00 00 %OS3 00.000000"')
    for f in ("%OS7", "%OS12", "%5OS3", "%_OS"):
        check(f, r('format(as.Date(0), "%s")' % f), "REFUSED")
    shows('format(as.Date(c(0, NA)), ""); strftime(as.Date(0), ""); format(as.Date(0:1), c("", "%d"))',
          '[1] "1970-01-01" NA\n[1] "1970-01-01"\n[1] "1970-01-01" "02"')


def point3():
    """Each result is the exact value, rounded once."""
    rng = random.Random(3)
    units = rdates.UNIT_SECONDS
    ok = True
    for _ in range(4000):
        x, a, b = rng.uniform(-1, 1) * 10.0 ** rng.randrange(-9, 12), rng.choice(list(units)), rng.choice(list(units))
        got = BUILTINS["units<-"](SESSION, None, [("x", rdates.new_span([x], a)), ("value", chr_([b]))])
        ok = ok and got.data == [float(Fraction(x) * units[a] / units[b])] and got.attrs["units"].data == [b]
    check("change of units", ok, True)
    for _ in range(2000):
        a, b, n = rng.randrange(-10**6, 10**6), rng.randrange(-10**6, 10**6), rng.randrange(2, 40)
        got = BUILTINS["seq.Date"](SESSION, None, [("from", days(a)), ("to", days(b)), ("length.out", dbl([float(n)]))]).data
        ok = ok and got == [float(a + Fraction(k * (b - a), n - 1)) for k in range(n)] and got[-1] == b
    check("equal division", ok, True)
    shift = {1: 0, 2: 0, 3: Fraction(-1, 2), 4: 0, 5: Fraction(1, 2), 6: None, 7: None, 8: None, 9: None}
    for _ in range(4000):
        data = sorted(rng.uniform(-1e4, 1e4) for _ in range(rng.randrange(1, 12)))
        n, q, way = len(data), rng.randrange(5), rng.randrange(1, 10)
        p = Fraction(q, 4)
        m = {6: p, 7: 1 - p, 8: (p + 1) / 3, 9: p / 4 + Fraction(3, 8)}.get(way, shift[way])
        j = math.floor(n * p + m)
        g = n * p + m - j
        c = (g != 0) * 1 if way == 1 else (Fraction(1, 2) if g == 0 else 1) if way == 2 else (0 if g == 0 and j % 2 == 0 else 1) if way == 3 else g
        low, high = (Fraction(data[min(max(k, 1), n) - 1]) for k in (j, j + 1))
        ok = ok and rdates.quartile(data, q, way) == float((1 - c) * low + c * high)
    check("quartiles of nine types", ok, True)
    q = rdates.quartile
    check("quartiles with infinities", (q([1.0, math.inf], 1, 7), q([-math.inf, 1.0], 1, 7), str(q([-math.inf, math.inf], 2, 7))), (math.inf, -math.inf, "nan"))
    shows('summary(as.Date(c("2024-01-01", "2024-01-04")))', '        Min.      1st Qu.       Median         Mean      3rd Qu.         Max.\n'
          '"2024-01-01" "2024-01-01" "2024-01-02" "2024-01-02" "2024-01-03" "2024-01-04"')


def days(*data):
    return BUILTINS["as.Date"](SESSION, None, [(None, dbl(map(float, data)))])


def point4():
    x = 'x <- as.difftime(c(1, 2.34567), units = "hours"); y <- x[2]; z <- x[0]; d <- as.Date(0:2); '
    shows(x + 'format(x, digits = 2); format(y, dig = 2); format(x, nsmall = 7, with.units = FALSE); format(y, FALSE, 3); format(y, foo = 1)',
          '[1] "1.0 hours" "2.3 hours"\n[1] "2.3 hours"\n[1] "1.0000000" "2.3456700"\n[1] "2.35 hours"\n[1] "2.34567 hours"')
    shows(x + 'print(x, digits = 2); print(y, 2); print(z, digits = 3)',
          'Time differences in hours\n[1] 1.0 2.3\nTime difference of 2.3 hours\ndifftime of length 0')
    check("print, an unknown name", tools.by_method(x, 'print(y, foo = 1)'), 'Time difference of 2.34567 hours')
    check("na.print", "na.print" in refused("", 'print(as.Date(c(0, NA)), na.print = "-")'), True)
    shows('print(as.Date(0:2), max = 1); print(as.Date(0:1), quote = FALSE, digits = 3)',
          '[1] "1970-01-01"\n [ reached \'max\' / getOption("max.print") -- omitted 2 entries ]\n[1] 1970-01-01 1970-01-02')
    for v in ("x", "y", "z"):  # the same error for one, several and no elements
        for bad in ("digits = 0", "digits = 23", "digits = 2.5", "digits = NA", 'digits = "3"', "digits = c(1, 2)", "digits = TRUE"):
            fails(x + "print(%s, %s)" % (v, bad))
            fails(x + "format(%s, %s)" % (v, bad))
        for bad in ("print.gap = 1025", "print.gap = -1", "width = 9", "width = 10001", "max = -1", "max = NA", "quote = NA", "right = 1", "na.print = 1"):
            fails(x + "print(%s, %s)" % (v, bad))
        for bad in ("nsmall = 21", "nsmall = -1", "nsmall = NULL", "trim = 3", "d = 1", "big = 1", 'justify = "up"', "width = -1"):
            fails(x + "format(%s, %s)" % (v, bad))
        check("a value too many " + v, (r(x + "print(%s, 3, 4)" % v), r(x + "format(%s, FALSE, 3, 4)" % v)), ("REFUSED", "REFUSED"))
    for bad in ("width = 9", "digits = 0", "print.gap = 2.5", "max = -1", "right = NA"):
        fails("print(as.Date(0), %s)" % bad)
        fails("print(as.Date(0)[0], %s)" % bad)
        fails("print(summary(as.Date(0:2)), %s)" % bad)
    check("as.character() with a format by place", r('as.character(as.Date(0), "%d")'), "REFUSED")
    n = len(SESSION.warnings)
    BUILTINS["as.character.Date"](SESSION, None, [(None, days(0, 1)), ("format", chr_(["%d"]))])
    check("one warning", len(SESSION.warnings) - n, 1)
    del SESSION.warnings[n:]
    shows('s <- summary(as.difftime(c(1, 2, 4.56789), units = "mins")); s; print(s, digits = 2); format(s, digits = 2)',
          'Time differences in mins\n   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.\n  1.000   1.500   2.000   2.523   3.284   4.568\n'
          'Time differences in mins\n   Min. 1st Qu.  Median    Mean 3rd Qu.    Max.\n    1.0     1.5     2.0     2.5     3.3     4.6\n'
          '      Min.    1st Qu.     Median       Mean    3rd Qu.       Max.\n"1.0 mins" "1.5 mins" "2.0 mins" "2.5 mins" "3.3 mins" "4.6 mins"')
    for bad in ("0", "23", "2.5", "NA", '"3"', "c(1, 2)"):
        fails("summary(as.Date(0:3), digits = %s)" % bad)
        fails(x + "signif(x, %s)" % bad if bad != "c(1, 2)" else "summary(as.Date(0), quantile.type = 10)")
    for bad in ("NA", "0.5", "NULL", '"months"', "Inf", "TRUE"):
        fails(x + "round(x, %s)" % bad)
        fails("round(as.Date(0:3), %s)" % bad)
    check("zdigits", r("print(summary(as.Date(0:3)), zdigits = 3)"), "REFUSED")
    shows('round(as.difftime(123.456, units = "days"), -1); signif(as.difftime(123.456, units = "days"), 2)', 'Time difference of 120 days\nTime difference of 120 days')


def point5():
    shows('quarters(as.Date(c(NA, "2024-05-01", NA))); quarters(as.Date(character(0))); quarters(as.Date(Inf))', '[1] NA   "Q2" NA\ncharacter(0)\n[1] NA')
    shows('julian(as.Date(c(a = 3)), origin = as.Date(c(b = 1)))', 'a\n2\nattr(,"origin")\n[1] "1970-01-02"')
    shows('d <- as.Date(0:3) + matrix(0, 2, 2); for (u in c("days", "months", "years")) print(dim(trunc(d, u))); names(trunc(as.Date(c(a = 40)), "month"))',
          '[1] 2 2\n[1] 2 2\n[1] 2 2\n[1] "a"')
    shows('d <- as.Date(c(a = 40)); names(seq(d, by = "quarter", length.out = 2)); names(seq(d, d + 9, by = "month")); names(seq(d, d + 9, by = "year")); '
          'names(seq(d, by = "year", length.out = 2)); names(seq(d, by = 1, length.out = 2)); names(seq(d, by = "month", length.out = 1))',
          '[1] "a" NA\n[1] "a"\n[1] "a"\nNULL\nNULL\n[1] "a"')
    empty = RVector("double", [], {"names": chr_([]), "class": chr_(["Date"])})
    check("no empty names", [("names" in BUILTINS[f](SESSION, None, [("x", empty)]).attrs) for f in ("julian", "trunc.Date")], [False, False])


def point6():
    d = 'd <- as.Date(c(0, 7, 21)); '
    shows(d + 'diff(d, units = "weeks"); diff(d, units = "h"); diff(d, units = "auto"); diff(d, units = "secs", differences = 2); diff(d, unit = "secs", differences = 2); diff(d, units = NULL)',
          'Time differences in weeks\n[1] 1 2\nTime differences in hours\n[1] 168 336\nTime differences in days\n[1]  7 14\nTime difference of 604800 secs\nTime difference of 7 days\nTime differences in days\n[1]  7 14')
    none = BUILTINS["diff.Date"](SESSION, None, [("x", days(1)), ("units", chr_(["mins"]))])
    check("nothing left", (none.type, none.data, sorted(none.attrs), none.attrs["units"].data), ("double", [], ["class", "units"], ["mins"]))
    for bad in ("0", "-1", "1.5", "NA", "Inf", "c(1, 2)", '"1"', "TRUE", "NULL"):
        fails(d + "diff(d, lag = %s)" % bad)
        fails(d + "diff(d - d[1], differences = %s)" % bad)
    for v in ("d", "d[1]"):
        for bad in ('"foo"', '"m2"', "NA", "3", 'c("days", "weeks")', '""'):
            fails(d + "diff(%s, units = %s)" % (v, bad))
        check("a fourth value", r(d + 'diff(%s, 1, 1, "weeks")' % v), "REFUSED")


def point7():
    d = 'd <- as.Date("2024-01-31"); '
    for bad in ("to = NULL", "to = c(d, d)", 'to = "2025-01-01"', "to = TRUE", "to = list(d)", "to = NA", "to = as.Date(Inf)", "to = d[0]"):
        for by in ("", ', by = "month"', ", by = 1", ", length.out = 3"):
            fails(d + "seq(d, %s%s)" % (bad, by))
    fails(d + "seq(d, d + 5, by = Inf)")
    fails(d + "seq(d, d + 5, by = 0)")
    shows(d + 'seq(d, d, by = 0); seq(d, d, by = Inf); seq(d, by = 0, length.out = 2); seq(d, by = Inf, length.out = 0); seq(d, 19755)',
          '[1] "2024-01-31"\n[1] "2024-01-31"\n[1] "2024-01-31" "2024-01-31"\nDate of length 0\n[1] "2024-01-31" "2024-02-01" "2024-02-02"')
    check("no month at all", r(d + 'seq(d, by = "month", length.out = 0)'), "REFUSED")
    n = len(SESSION.warnings)
    fails(d + 'seq(d, by = "9e99 months", length.out = 2)')
    check("no warning beside an error", len(SESSION.warnings), n)


def point8():
    d = 'd <- as.Date("2024-01-01") + 0:9; '
    shows('e <- as.Date("2024-01-01") + 0:8; levels(cut(e, 2)); levels(cut(e, 2, dig.lab = 9)); levels(cut(e, 4))',
          '[1] "2024-01-01" "2024-01-05"\n[1] "2024-01-01" "2024-01-05"\n[1] "2024-01-01" "2024-01-03" "2024-01-05" "2024-01-07"')
    check("labels between dates", (r(d + 'levels(cut(d, 3, right = TRUE))'), r(d + 'levels(cut(d, 2))')), ("REFUSED", "REFUSED"))
    shows(d + 'levels(cut(d, "week", labels = c(1.5, 2))); levels(cut(d, 2, labels = d[1:2])); levels(cut(d, 2, labels = factor(c("u", "v")))); levels(cut(d, 3, labels = c("a", "b", "a")))',
          '[1] "1.5" "2"\n[1] "2024-01-01" "2024-01-02"\n[1] "u" "v"\n[1] "a" "b"')
    check("labels alike", (r(d + "cut(d[1:2], 5)"), r("cut(as.Date(c(1, 2)), as.Date(c(1, 1.5, 3)))"), r(d + "cut(d[1], 2)")), ("REFUSED",) * 3)
    shows(d + 'cut(d[1:2], 5, labels = FALSE)', '[1] 1 5')
    for bad in ("labels = TRUE", "labels = NA", 'labels = c("a", NA)', 'labels = "a"', "right = NA", "right = 1", "right = c(TRUE, FALSE)", 'start.on.monday = "T"',
                "include.lowest = NULL", "ordered_result = NA"):
        fails(d + "cut(d, 2, %s)" % bad)
    for bad in ('"h"', '"auto"', '"months"', "NA", "NULL", "3", 'c("days", "days")', 'factor("days")', '""'):
        fails('x <- as.difftime(1, units = "days"); units(x) <- ' + bad)


def round18():
    """The reader's findings of round 17 and what was found beside them."""
    s = 's <- as.difftime(c(a = 2), units = "days"); d <- as.Date(c(a = 3)); '
    # c() with an argument named recursive joins only what stands beside it
    for given in ("recursive = s", "recursive = s, NULL", "recursive = s[0]"):
        shows(s + "x <- c(%s); x; units(x); typeof(x)" % given, 'difftime of length 0\n[1] "secs"\n[1] "double"')
    shows(s + 'c(recursive = s, as.difftime(1, units = "hours"), 5); c(s, recursive = d); c(recursive = d, 5)', 'Time differences in hours\n[1] 1 5\n'
          'Time difference of 2 days\n[1] "1970-01-06"')
    for bad in ("c(recursive = s, 5)", 'c(recursive = s, "01:00:00")', "c(recursive = s, numeric(0))", "c(recursive = s, TRUE)", "c(recursive = d)", "c(recursive = d, NULL)",
                "c(recursive = s, recursive = s)", "c(d, recursive = d, recursive = d)", "range(d, recursive = d + 5)", "range(recursive = d, d)", "range(d, recursive = TRUE)",
                "range(s, recursive = s + 5)"):
        fails(s + bad)
    shows(s + "range(d, recursive = NULL); max(d, recursive = d + 5)", '[1] "1970-01-04" "1970-01-04"\n[1] "1970-01-09"')
    # ends and steps of extreme size
    seq = lambda a, b, **more: BUILTINS["seq.Date"](SESSION, None, [(k, v) for k, v in (("from", a), ("to", b)) if v] + [(k.replace("_", "."), v) for k, v in more.items()])
    top = 1.7e308
    for a, b, by in ((-top, top, 0.5), (-top, top, 1), (top, -top, -1), (0, 1e300, 1), (0, 2.0**53, 1), (0.5, top, 0.25), (0, 5e-324 * 2**60, 5e-324)):
        try:
            seq(days(a), days(b), by=dbl([float(by)]))
            got = "a value"
        except RError as e:
            got = str(e)
        check("too long %g %g %g" % (a, b, by), "too long" in got, True)
    check("a huge step", (seq(days(-top), days(top), by=dbl([1e308])).data, seq(days(0.5), None, by=dbl([1e308]), length_out=dbl([3.0])).data,
                          seq(None, days(0.5), by=dbl([1e308]), length_out=dbl([3.0])).data, seq(days(3), None, by=dbl([-1e308]), length_out=dbl([3.0])).data),
          ([float(int(-top) + k * int(1e308)) for k in range(4)], [0.5, 1e308, math.inf], [-math.inf, -1e308, 0.5], [3, -1e308, -math.inf]))
    # the end: from + k by belongs if it passes the end by at most 1e-10 abs(to - from), and is then the end itself
    rng = random.Random(18)
    ok, passing = True, 0
    for _ in range(6000):
        a = rng.choice([0.0, float(rng.randrange(-50, 50)), rng.uniform(-9, 9)])
        by = rng.choice([1, 1, 2, 7, 0.5, 0.1, 2.5, rng.uniform(0.01, 3)]) * rng.choice([1, -1])
        b = a + rng.randrange(1, 300) * by
        b -= (b - a) * rng.choice([0, 0, rng.uniform(0, 3e-10), 1e-10, -rng.uniform(0, 3e-10), rng.uniform(0, 0.5)])
        if a == b or (b > a) != (by > 0):
            continue
        n, margin, inside = 0, abs(Fraction(b) - Fraction(a)) / 10**10, 0
        while (Fraction(a) + Fraction(by) * n - Fraction(b)) * (1 if by > 0 else -1) <= margin:
            inside += (Fraction(a) + Fraction(by) * n - Fraction(b)) * (1 if by > 0 else -1) <= 0
            n += 1
        got = seq(days(a), days(b), by=dbl([float(by)])).data
        passing += n > inside
        one = len(got) == n and (n == inside or got[-1] == b) and all((v - b) * by <= 0 for v in got) and got[0] == a
        if not one and ok:
            print("   ", a, b, by, len(got), n, inside, got[-2:])
        ok = ok and one
    check("how near the end counts, against steps taken one by one", (ok, passing > 500), (True, True))
    for text, n in (("as.Date(1000 - 5e-8), by = 1", 1001), ("as.Date(1000 - 2e-7), by = 1", 1000), ('as.Date(1000 - 5e-9), by = "day"', 1001), ("as.Date(10 - 2e-9), by = 1", 10),
                    ('as.Date(100 - 5e-9), by = as.difftime(1, units = "days")', 101), ("as.Date(10 - 5e-10), by = 2", 6), ("as.Date(10 - 2e-9), by = 2", 5)):
        shows("length(seq(as.Date(0), %s))" % text, "[1] %d" % n)
    # seconds
    for f in ("%S", "%OS"):
        for sec, want in (("59", '"2024-01-31"'), ("60", '"2024-01-31"'), ("61", "NA"), ("62", "NA")):
            check(f + " " + sec, r('as.Date("2024-01-31 23:59:%s", "%%F %%H:%%M:%s")' % (sec, f)), "[1] " + want)
        check(f + " beside an offset", r('as.Date("2024-01-31 23:59:61 +0000", "%%F %%H:%%M:%s %%z")' % f), "[1] NA")
        check(f + " of a difference", r('as.difftime(c("60", "61"), "%s", units = "secs")' % f), "Time differences in secs\n[1] 60 NA")
    check("%OS between 60 and 61", r('as.Date("2024-01-31 60.999", "%F %OS"); as.Date("2024-01-31 61.0", "%F %OS")'), '[1] "2024-01-31"\n[1] NA')
    # names that are none
    g = 'g <- as.difftime(1.26, units = "days"); s <- as.difftime(c(3, 1), units = "days"); d <- as.Date(c(3, 1))'
    for call, want in (("round(g, 1, foo = 2)", "Time difference of 1.3 days"), ("round(g, foo = 2)", "Time difference of 1 days"), ('signif(g, foo = "x", dig = 2)', "Time difference of 1.3 days"),
                       ("round(as.Date(1.76), 1, foo = NULL)", '[1] "1970-01-02"'), ("round(as.Date(1.26), foo = 2)", '[1] "1970-01-02"'), ("round(d, foo = 2)", '[1] "1970-01-04" "1970-01-02"'),
                       ('round(s, unitsx = "days")', "Time differences in days\n[1] 3 1"), ('signif(s, Units = "days")', "Time differences in days\n[1] 3 1")):
        check(call, tools.by_method(g, call), want)
    for x in ("as.difftime(1.26, units = \"days\")", "as.Date(1.26)"):
        check("a third value", refused("", "round(%s, 1, 2)" % x) != "", True)
        fails("round(%s, digits = NA, foo = 1)" % x)
        fails('round(%s, "month")' % x)
    check("a third value of signif()", refused("", 'signif(as.difftime(1, units = "days"), 1, 2)') != "", True)
    # cut(): words and whole parts
    e = 'e <- as.Date("2024-01-01") + 0:9; '
    shows(e + "cut(e, 2.7, labels = FALSE); cut(e, 4.999, labels = FALSE); cut(e, 4.5, labels = FALSE, right = TRUE)",
          " [1] 1 1 1 1 1 2 2 2 2 2\n [1] 1 1 1 2 2 3 3 4 4 4\n [1] 1 1 1 2 2 3 3 4 4 4")
    for bad in ("1", "1.9", "0", "-3"):
        check("at least 2: " + bad, "at least 2" in r(e + "cut(e, %s)" % bad), True)
    for bad in ("0 months", "0 days", "-1 month", "-2 days", "0.5 days"):
        check("at least 1: " + bad, "at least 1" in r(e + 'cut(e, "%s")' % bad), True)
    check("& of a date and a difference", (r("as.Date(1) & as.difftime(1, units = \"days\")"), r("as.Date(1) | factor(\"a\")")), ("REFUSED", "REFUSED"))


def round19():
    """The reader's findings of round 18, by the points P18.1 to P18.5 of BASIS.md."""
    # every kept answer about types, recursive and use.names; left out are the wanted differences (DIFFERENCES.md)
    wanted = ["r18-k18 k%d" % k for k in range(208, 215)] + ["r18-m18 m15"]
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "answers.json")) as f:
        for name, code, out in json.load(f):
            if name not in wanted + ["r18-k18 k205"]:     # (k205: the first value of c() is NULL, which Rill's c() refuses)
                # (Rill has no suppressWarnings(), identical() and unclass() yet; warnings aren't compared here)
                ours = r("suppressWarnings <- function(e) e; identical <- function(a, b) typeof(a) == typeof(b) && all(a == b); unclass <- function(x) x; " + code)
                stops = ours.startswith("Error") or '"ERROR"' in ours
                check(name + " " + code, "error" if stops else ours, "error" if out is None else out)
    # 1: the type between two ends
    a = 'a <- as.Date("2024-03-10"); i <- as.Date(19000L); '
    for by in ("1", "-1", "1L", "-1L", '"1 day"', '"-1 day"', 'as.difftime(-1440, units = "mins")', 'as.difftime(24, units = "hours")'):
        for start in ("a", "i"):
            end = start + (" - 4" if "-" in by else " + 4")
            check("one day, " + end + ", " + by, r(a + "typeof(seq(%s, %s, by = %s))" % (start, end, by)), '[1] "integer"')
    for by in ("2", "-2", '"2 days"', '"-2 days"', '"week"', 'as.difftime(-2, units = "days")', "0.5", "-0.5"):
        for start in ("a", "i"):
            check("another step, " + start + ", " + by, r(a + "typeof(seq(%s, %s %s 14L, by = %s))" % (start, start, "-" if "-" in by else "+", by)), '[1] "integer"' if start == "i" and '"' in by and "as." not in by else '[1] "double"')
    for ends, by, want in (("i, i + 10L", "2L", "integer"), ("i, i + 10", "2L", "double"), ("as.Date(19000), i + 10L", "2L", "double"), ("i, i + 10L", "2", "double"), ("i, i - 10L", "-5L", "integer"),
                           ("i, i - 10", "-5L", "double"), ("i, 19010L", "2L", "integer"), ("i, 19010", "2L", "double"), ("as.Date(3e9), as.Date(3e9 - 2)", "-1", "double"),
                           ("as.Date(0.5), as.Date(-3)", "-1", "double"), ("as.Date(0), as.Date(-3.5)", "-1", "integer")):
        shows("i <- as.Date(19000L); typeof(seq(%s, by = %s))" % (ends, by), '[1] "%s"' % want)
    shows(a + "seq(a, a - 2, by = -1); typeof(rev(seq(a - 2, a, by = 1)))", '[1] "2024-03-10" "2024-03-09" "2024-03-08"\n[1] "integer"')
    # 2 and 3: names that c() and range() know
    s = 's <- as.difftime(c(3, 1), units = "days"); d <- as.Date(c(3, 1)); '
    for bad in ('range(s, use.names = as.difftime(9, units = "days"))', "range(use.names = s)", "range(s, use.names = TRUE)", "range(use.names = s, s)", "range(d, use.names = s)", "range(d, recursive = NULL, recursive = d)",
                "c(d, recursive = NULL, recursive = d, recursive = 1)", "c(s, recursive = TRUE, recursive = NULL, recursive = FALSE)", "c(recursive = d, recursive = NULL)"):
        fails(s + bad)
    shows(s + "range(d, use.names = as.Date(9)); range(d, recursive = NULL, recursive = NULL); c(d, recursive = NULL, recursive = TRUE, recursive = NULL); c(s, recursive = NULL, recursive = s)",
          '[1] "1970-01-02" "1970-01-10"\n[1] "1970-01-02" "1970-01-04"\n[1] "1970-01-04" "1970-01-02"\nTime differences in days\n[1] 3 1')
    # 4: units in round() and signif()
    for x, word in (("d", "rounded to days"), ("s", "units<-")):
        for f in ("round", "signif"):
            for more in ('units = "months"', 'unit = "days"', 'u = "years"', "units = NULL", 'digits = 1, units = "days"', "units = d"):
                check("%s(%s, %s)" % (f, x, more), word in refused(s, "%s(%s, %s)" % (f, x, more)), True)
    shows(s + 'trunc(d, units = "months")', '[1] "1970-01-01" "1970-01-01"')
    fails(s + "signif(d)")
    fails(s + "signif(d, 2)")


def extreme_values(share=1, of=1):
    """Numbers at the edges of the doubles and of whole numbers in every function that takes a number: no Python exception."""
    rng = random.Random(180 + share)
    big = [0.0, -0.0, 0.5, 1.0, -1.0, 2.0, 5e-324, 1e-300, 1e-10, 2.0**31 - 1, 2.0**31, 2.0**53, 2.0**53 + 2, 1e15 + 0.5, 1e22, 1e100, 1e300, 1e308, 1.7976931348623157e308]
    big += [-v for v in big[2:]] + [math.inf, -math.inf, math.nan, None]
    some = lambda n: [rng.choice(big) for _ in range(n)]
    kinds = [lambda v: RVector("double", v, {"class": chr_(["Date"])}), lambda v: RVector("double", v, {"class": chr_(["difftime"]), "units": chr_([rng.choice(["secs", "mins", "days", "weeks"])])}), dbl]
    names = {"seq.Date": ["from", "to", "by", "length.out"], "cut.Date": ["x", "breaks", "labels", "right"], "c.Date": ["recursive", "use.names", None], "c.difftime": ["recursive", None, "recursive"],
             "range.Date": ["recursive", None, "na.rm"], "range.difftime": ["recursive", "use.names", None, None], "round.Date": ["x", "digits", "foo"], "round.difftime": ["x", "digits", "foo"],
             "signif.difftime": ["x", "digits", "units"], "signif.Date": ["x", "units"], "difftime": ["time1", "time2", "units"], "diff.Date": ["x", "lag", "units"], "diff.difftime": ["x", "lag"], "summary.Date": ["object", "quantile.type"],
             "trunc.Date": ["x", "units"], "mean.Date": ["x", "trim"], "mean.difftime": ["x", "trim"], "julian": ["x", "origin"], "format.Date": ["x"], "as.character.Date": ["x"], "months": ["x"],
             "quarters": ["x"], "weekdays": ["x"], "units<-": ["x", "value"], "max.Date": [None], "sum.difftime": [None], "+.Date": [None], "-.Date": [None], "-.difftime": [None], "*.difftime": [None], "/.difftime": [None]}
    bad = runs = 0
    for _ in range(60000 // of):
        name = rng.choice(list(names))
        args = []
        for n in names[name] if names[name] != [None] else [None, None]:
            if rng.random() < 0.8:
                v = rng.choice(kinds)(some(rng.choice([1, 1, 1, 2, 3, 0])))
                if n in ("units", "value", "by") and rng.random() < 0.7:
                    v = chr_([rng.choice(["mins", "weeks", "secs", "day", "2147483647 days", "-2147483647 years", "2147483647 months", "9 weeks"])])
                args.append((n, v))
        if not args or name == "seq.Date" and any(n == "length.out" and v.data and v.data[0] and 1e4 < v.data[0] < 1e9 for n, v in args):
            continue
        runs += 1
        try:
            BUILTINS[name](SESSION, None, args)
        except (RError, NotSupported, SagebrushMemoryError):
            pass
        except Exception as e:
            bad += 1
            if bad < 8:
                print("PYTHON", name, [(n, v.type, v.data, sorted(v.attrs or {})) for n, v in args], type(e).__name__, e, lines(e))
    SESSION.out, SESSION.warnings = [], []
    check("extreme values, Python exceptions", bad, 0)
    print("extreme values:", runs, "calls")


def odd_values(share=1, of=1):
    """Every function, every argument, every odd value: a value, RError or NotSupported."""
    env = tools.Env()
    day = BUILTINS["as.Date"](SESSION, None, [(None, chr_(["2024-01-31"]))])
    days = BUILTINS["as.Date"](SESSION, None, [(None, dbl([1.0, None, 19000.5]))])
    gap = BUILTINS["as.difftime"](SESSION, None, [(None, dbl([1.5, None])), ("units", chr_(["hours"]))])
    fac = tools.factor(chr_(["2024-01-01", "b"]))
    empty_date, broken = BUILTINS["as.Date"](SESSION, None, [(None, NULL)]), RVector("character", ["x"], {"class": chr_(["Date"])})
    grid = RVector("double", [1.0, 2.0, 3.0, 4.0], {"dim": int_([2, 2])})
    sheet = RVector("double", [1.0, None, 3.0, 4.5], {"dim": int_([2, 2]), "dimnames": RList([chr_(["r", "s"]), NULL], None), "class": chr_(["Date"])})
    row = RVector("double", [1.0, math.inf], {"dim": int_([2]), "dimnames": RList([chr_(["r", None])], None), "class": chr_(["difftime"]), "units": chr_(["days"])})
    cube = RVector("double", [1.0, 2.0], {"dim": int_([1, 1, 2]), "class": chr_(["Date"])})
    odd = [sheet, row, cube, chr_([None, None]), dbl([0.0, -math.inf]), RList([chr_(["a"]), chr_([None])], None), NULL, dbl([]), chr_([]), lgl([]), lgl([None]), lgl([True]), lgl([False]), int_([None]), int_([3]), int_([-2]), dbl([2.5]),
           dbl([math.nan]), dbl([math.inf]), dbl([-math.inf]), dbl([1e308]), dbl([-1e308, 1e15]), dbl([5e-324]), int_([2**31 - 1]),
           chr_([None]), chr_([""]), chr_(["a"]), chr_(["%Y"]), chr_(["%"]), chr_(["%E", "%99999999999d", "%OS9"]), chr_(["%Y %U %w", "%w %F", "%OS"]), chr_(["2024 0 0", "0 2024-01-01", "75"]), chr_(["Inf"]), chr_(["month"]),
           chr_(["-1 month"]), chr_(["9e99 days"]), chr_(["0 day"]), chr_(["2024-01-05", None]), chr_(["\u0662024-01-01", "\U0001f600"]), chr_(["days"]), chr_(["auto"]),
           RVector("complex", [1j], None), RList([], None), RList([dbl([1.0]), NULL], None), RList([day], None), fac, grid, day, days, gap, empty_date, broken,
           RVector("complex", [1j], {"class": chr_(["Date"])}), RList([dbl([1.0])], {"class": chr_(["Date"])}),
           RVector("double", [1.0], {"class": chr_(["difftime"])}), RVector("double", [1.0], {"class": chr_(["POSIXct"])}), RVector("double", [1.0], {"names": chr_(["n"])}),
           tools.function_value(), env]
    mine = list(FORMALS)[share - 1::of]
    runs = bad = 0
    rng = random.Random(7 + share)

    def attempt(name, args):
        nonlocal runs, bad
        runs += 1
        try:
            BUILTINS[name](SESSION, None, args)
        except (RError, NotSupported, SagebrushMemoryError):
            pass
        except Exception as e:
            bad += 1
            if bad <= 12:
                print("EXCEPTION", name, args, type(e).__name__, e, "line", e.__traceback__.tb_next and lines(e))
    for name in mine:
        formals = [f for f in FORMALS[name].formals]
        cls = name.rsplit(".", 1)[-1]
        first = [days, day, empty_date, broken] if cls == "Date" else [gap, broken] if cls == "difftime" else odd
        first = [v for v in first if cls not in ("Date", "difftime") or tools.has_class(v, cls)] or [NULL]
        extra = {"as.Date": ["format", "tryFormats", "optional", "origin"], "format.Date": ["format", "digits", "usetz", "use"], "seq.Date": ["by", "length.out", "to"],
                 "cut.Date": ["breaks", "include.lowest", "ordered_result", "include", "ord", "dig.lab"], "summary.Date": ["quantile.type", "digits", "quantile"], "summary.difftime": ["quantile.type", "digits"], "format.summaryDefault": ["digits", "format"], "print.summaryDefault": ["digits", "format", "max", "quote", "width"], "mean.Date": ["trim", "na.rm"], "mean.difftime": ["trim", "na.rm"], "julian": ["origin"],
                 "sort.Date": ["na.last"], "diff.Date": ["units"], "format.difftime": ["digits", "with.units"], "round.difftime": ["digits", "dig"],
                 "range.Date": ["finite"], "print.Date": ["quote", "digits"], "print.difftime": ["digits", "quote", "print.gap", "width", "max", "na.print", "right"], "format.difftime": ["digits", "with.units", "nsmall", "width", "big.mark", "big.interval", "small.mark", "small.interval", "scientific", "zero.print", "drop0trailing", "justify", "decimal.mark"]}.get(name, [])
        names = [None if f == "..." else f for f in formals[1:]] + extra
        attempt(name, [])
        for x in first:
            attempt(name, [(None, x)])
            for n in names + [None, "zzz"]:
                for v in odd:
                    attempt(name, [(None, x), (n, v)])
        for x in odd:  # any first value, as when the method is called by its full name; and x a second time by its name
            attempt(name, [(None, x)])
            attempt(name, [(None, first[0]), ("x", x)])
            for v in odd:
                attempt(name, [(None, x), (None, v)])
        if name[0] == "[":  # two subscripts of a matrix
            table = RVector("double", grid.data, dict(first[0].attrs, dim=int_([2, 2])))
            for v, w in itertools.product(odd, odd):
                attempt(name, [(None, table), (None, v), (None, w)] + ([("value", dbl([1.0]))] if "<-" in name else []))
        for _ in range(400):
            k = rng.randint(1, 4)
            attempt(name, [(None, rng.choice(first))] + [(rng.choice(names + [None]), rng.choice(odd)) for _ in range(k)])
        if name.endswith("<-.Date") or name.endswith("<-.difftime") or name.split(".")[0] in tools.OPS:
            for v, w in itertools.product(odd, odd):
                attempt(name, [(None, first[0]), (None, v), ("value", w)] if "<-" in name else [(None, v), (None, w)])
    for _ in range(60000 // of):  # round 12: several odd arguments of the changed functions at once
        name, names = rng.choice([("cut.Date", ["breaks", "labels", "right", "include.lowest"]), ("summary.Date", ["quantile.type", "digits"]),
                                  ("diff.Date", ["lag", "differences", "units"]), ("diff.difftime", ["lag", "differences"]), ("sort.Date", ["decreasing", "na.last"]),
                                  ("sort.difftime", ["decreasing", "na.last"]), ("seq.Date", ["to", "by", "length.out"])])
        x = rng.choice([day, days, sheet, cube, empty_date] if name.endswith("Date") else [gap, row])
        breaks = [("breaks", rng.choice([chr_(["month"]), dbl([2.0]), dbl([1.0, math.inf]), RVector("double", [-math.inf, 2.0, math.inf], {"class": chr_(["Date"])})]))] if name == "cut.Date" and rng.random() < .7 else []
        attempt(name, [(None, x)] + breaks + [(n, rng.choice(odd)) for n in names if rng.random() < .5 and not (breaks and n == "breaks")])
    SESSION.out, SESSION.warnings = [], []
    check("odd values, %d calls, Python exceptions" % runs, bad, 0)
    print("odd values:", runs, "calls")


def lines(e):
    out, tb = [], e.__traceback__
    while tb:
        out.append("%s:%d" % (tb.tb_frame.f_code.co_name, tb.tb_lineno))
        tb = tb.tb_next
    return out[-3:]


def size():
    n = 10**6
    x = dbl([float(i % 40000) for i in range(n)])
    d = BUILTINS["as.Date"](SESSION, None, [(None, x)])
    for what, f in {
        "format": lambda: BUILTINS["format.Date"](SESSION, None, [(None, d)]),
        "format %d %B %Y": lambda: BUILTINS["format.Date"](SESSION, None, [(None, d), (None, chr_(["%d %B %Y"]))]),
        "read": lambda: BUILTINS["as.Date"](SESSION, None, [(None, chr_([dl.iso_text(i) for i in range(-n // 2, n // 2)][719600 // 2:]))]),
        "seq by day": lambda: BUILTINS["seq.Date"](SESSION, None, [("from", d_one), ("by", chr_(["day"])), ("length.out", dbl([1e6]))]),
        "seq by month": lambda: BUILTINS["seq.Date"](SESSION, None, [("from", d_one), ("by", chr_(["month"])), ("length.out", dbl([1e6]))]),
        "cut by month": lambda: BUILTINS["cut.Date"](SESSION, None, [("x", d), ("breaks", chr_(["month"]))]),
        "cut into 7": lambda: BUILTINS["cut.Date"](SESSION, None, [("x", d), ("breaks", dbl([7.0])), ("labels", lgl([False]))]),
        "sort": lambda: BUILTINS["sort.Date"](SESSION, None, [("x", d)]),
        "diff": lambda: BUILTINS["diff.Date"](SESSION, None, [("x", d)]),
    }.items():
        t = time.time()
        try:
            f()
        except NotSupported as e:
            print("  refused:", e)
        took = time.time() - t
        print("  a million, %-16s %.1f s" % (what, took))
        check(what + " in under 30 s", took < 30, True)


d_one = BUILTINS["as.Date"](SESSION, None, [(None, chr_(["2024-01-31"]))])
if __name__ == "__main__":
    # Names of parts as arguments run only those, so that two processes can share the work.
    asked = [word.partition(":") for word in sys.argv[1:]]
    for part in (calendar, pages, cutting, choices, point1, point2, point3, point4, point5, point6, point7, point8, round18, round19, extreme_values, odd_values, size):
        for word, _, share in asked or [(part.__name__, "", "")]:
            if word == part.__name__:
                part(*(int(n) for n in share.split("/") if n))
    print("passed", passed, "failed", failed)
