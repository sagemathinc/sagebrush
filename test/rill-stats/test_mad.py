"""Tests of mad(): CASES.md, the help pages' examples, and what R was observed to do
(run by test/rill-stats.test.ts).

Labels such as "a1.6" name the program whose answer is expected here, as in rill-tests/basis/mad/BASIS.md.
"""

import datetime
import decimal
import math
import random
from fractions import Fraction

from _rill import mad as module
from _rill.values import cplx_of
from rill_stub import (
    BUILTINS, NULL, NotSupported, RError, RList, RVector, chr_, dbl, int_, lgl,
)

INF, NAN, NA = math.inf, math.nan, None
groups, current = {}, None


def group(name):
    global current
    current = groups.setdefault(name, [0, 0])


def check(label, ok):
    current[1] += 1
    current[0] += bool(ok)
    if not ok:
        print("FAIL", label)


def vec(v):
    if not isinstance(v, (list, int, float)) or isinstance(v, bool):
        return lgl([v]) if isinstance(v, bool) else v
    v = v if isinstance(v, list) else [v]
    whole = all(type(e) is int for e in v) and v
    return int_(v) if whole else dbl(v)


class Session:
    warnings = 0

    def warn(self, message, call):
        Session.warnings += 1


def call_mad(x, **named):
    args = [("x", vec(x))]
    for formal in ("center", "constant", "na_rm", "low", "high"):
        if formal in named:
            args.append((formal.replace("_", "."), vec(named[formal])))
    Session.warnings = 0
    return BUILTINS["mad"](Session(), "the call", args)


def mad(x, **named):
    result = call_mad(x, **named)
    assert result.type == "double" and not result.attrs and len(result.data) == 1
    return result.data[0]


def shown(v):
    """How R prints one double, for the simple values used here."""
    if v is None:
        return "NA"
    if v != v:
        return "NaN"
    return {INF: "Inf", -INF: "-Inf"}.get(v) or "%.7g" % v


def outcome(x, **named):
    try:
        return shown(mad(x, **named))
    except RError as e:
        return "error: " + e.message
    except NotSupported:
        return "refused"


def same(label, got, want):
    check(f"{label}: got {got}, want {want}", got == want)


R14 = [1, 2, 3, 4]

group("CASES.md")
for label, got, want in [
    ("1.1", outcome([1., 2., 3., 4., 100.]), "1.4826"),
    ("1.2", outcome(R14), "1.4826"),
    ("1.3", outcome(R14, low=True), "0.7413"),
    ("1.4", outcome(R14, high=True), "2.2239"),
    ("1.5", outcome([1., NA]), "NA"),
    ("1.6", outcome([1., NA, 3.], na_rm=True), "1.4826"),
    ("1.7", outcome([]), "NA"),
    ("1.8", outcome([1.]), "0"),
    ("1.9", outcome(R14, center=0.), "3.7065"),
    ("1.10", outcome(R14, constant=1.), "1"),
    ("2", outcome(R14, low=True, high=True), "error: 'low' and 'high' cannot be both TRUE"),
    ("3.1", outcome([INF, -INF]), "NA"),
    ("3.2 (not NaN)", str(mad([INF, -INF]) is None), "True"),
    ("3.3", outcome([1., NAN]), "NA"),
    ("4.1", outcome([1, 2, 3], low=True, high=True), "1.4826"),
    ("4.2", outcome([1., 5., 9., 20., 3.], low=True, high=True), "5.9304"),
    ("5.1", outcome([1., INF], low=True), "Inf"),
    ("5.2", outcome([1., 2., 3., INF], center=INF, high=True), "Inf"),
    ("5.3", outcome([1., INF], constant=0., low=True), "NaN"),
]:
    same(label, got, want)
# 3.4 is median(c(NaN, 1)), another function; it is a basis, not a case for mad().

group("help page examples")
nine, x = list(range(1, 10)), [1., 2., 3., 5., 7., 8.]
same("mad(1:9)", outcome(nine), shown(1.4826 * 2))
same("constant = 1", mad(nine, constant=1.), 2.0)
same("outlier", mad([1., 2., 3., 4., 5., 6., 7., 8., 100.], constant=1.), 2.0)
# median 4, distances 3 2 1 1 3 4, sorted 1 1 2 3 3 4
same("x", mad(x, constant=1.), 2.5)
same("x low", mad(x, constant=1., low=True), 2.0)
same("x high", mad(x, constant=1., high=True), 3.0)
# The median page's examples, through distances from 0
same("median(1:4)", mad(R14, center=0, constant=1), 2.5)
same("median robust", mad([1., 2., 3., 100., 1000.], center=0, constant=1), 3.0)

group("observed: plain results")
ERR = "error"


def observed(label, x, want, warnings=0, **named):
    try:
        r = call_mad(x, **named)
        got = " ".join(shown(v) if not isinstance(v, complex) else str(v) for v in r.data)
        for key in ("names", "units", "class"):
            if r.attrs and key in r.attrs:
                got += f" {key}=" + ",".join(e or "NA" for e in r.attrs[key].data)
        if r.type != "double":
            got += " " + r.type
    except RError:
        got = ERR
    except NotSupported as e:
        got = "refused " + str(e)
    same(label, (got, Session.warnings), (want, warnings))
    assert got != ERR and not got.startswith("refused") or not warnings, label      # row 105


def named(values, names, **more):
    return RVector("double", values, {"names": chr_(names), **more})


def of_class(values, *classes, **more):
    return RVector("double", values, {"class": chr_(classes), **more})


def table(values, names):
    return RVector("integer", values, {"dim": int_([len(values)]), "dimnames": RList([chr_(names)]),
                                       "class": chr_(["table"])})


both_even = "error: 'low' and 'high' cannot be both TRUE"
same("a1.6 both, NA", outcome([1., 2., 3., NA], low=True, high=True), both_even)
same("even after strip, both", outcome([1., NA, 3.], na_rm=True, low=True, high=True), both_even)
abcd = named([1., 2., 4., 8.], list("abcd"))
matrix = RVector("integer", R14, {"dim": int_([2, 2])})
factor = RVector("integer", [1, 2], {"levels": chr_(["a", "b"]), "class": chr_(["factor"])})
for row in [
    ("a1.1 names", abcd, "2.2239"),
    ("a1.1 names, low", abcd, "1.4826", 0, dict(low=True)),
    ("a1.1 empty, names", named([], []), "NA names=NA"),
    ("a1.2 matrix", matrix, "1.4826"),
    ("a1.3 constant with a name", R14, "1 names=k", 0, dict(constant=named([1.], ["k"]))),
    ("a1.4 logical", lgl([True, False, True]), "0"),
    ("a1.4 logical, even", lgl([True, False, True, False]), "0.7413"),
    ("a1.5 NULL", NULL, "NA"),
    ("109 NULL, low", NULL, "refused mad() with 'low' or 'high' and no values", 0, dict(low=True)),
    ("a1.6 NA, center, low", [1., 2., 3., NA], "2.9652", 0, dict(center=0., low=True)),
    ("a1.6 NA, center, high", [1., 2., 3., NA], "4.4478", 0, dict(center=0., high=True)),
    ("a1.6 NA, center, odd", [1., 2., NA], "NA", 0, dict(center=0., low=True)),
    ("a1.6 NA, default center, low", [1., 2., 3., NA], ERR, 0, dict(low=True)),
    ("a1.7 rank undefined", [1., 2., INF, INF, INF, INF], ERR, 0, dict(center=INF, low=True)),
    ("a1.7 odd, undefined, low", [1., 2., INF], "NA", 0, dict(center=INF, low=True)),
    ("109 no value, low", [], "refused mad() with 'low' or 'high' and no values", 0, dict(low=True)),
    ("a1.8 one value, high", [5.], "0", 0, dict(high=True)),
    ("107 low = NA", R14, "refused mad() with 'low' anything but TRUE or FALSE", 0, dict(low=lgl([NA]))),
    ("107 high = 1", R14, "refused mad() with 'high' anything but TRUE or FALSE", 0, dict(high=dbl([1.]))),
    ("107 low = \"TRUE\"", R14, "refused mad() with 'low' anything but TRUE or FALSE", 0, dict(low=chr_(["TRUE"]))),
    ("107 low = NA, odd", [1, 2, 3], "refused mad() with 'low' anything but TRUE or FALSE", 0, dict(low=lgl([NA]))),
    ("a1.10 na.rm = NA", R14, ERR, 0, dict(na_rm=lgl([NA]))),
    ("a1.10 na.rm = 1", [1., NA, 3.], "1.4826", 0, dict(na_rm=dbl([1.]))),
    ("a2.8 na.rm = \"T\"", [1., NA, 3.], "1.4826", 0, dict(na_rm=chr_(["T"]))),
    ("a1.11 undefined, na.rm", [INF, -INF], "NA", 0, dict(na_rm=True)),
    ("a1.12 center NA", R14, "NA", 0, dict(center=dbl([NA]))),
    ("a1.12 center NA, low", R14, ERR, 0, dict(center=dbl([NA]), low=True)),
    ("a1.12 two centers", R14, "1.4826", 0, dict(center=[1., 2.])),
    ("a1.12 three centers", R14, "0", 1, dict(center=[1, 2, 3])),
    ("a1.12 center NULL", R14, "NA", 0, dict(center=NULL)),
    ("a1.13 constant NA", R14, "NA", 0, dict(constant=dbl([NA]))),
    ("a1.13 constant NaN", R14, "NaN", 0, dict(constant=NAN)),
    ("a1.13 two constants", R14, "1 2", 0, dict(constant=[1., 2.])),
    ("a1.13 constant 1i", R14, "1j complex", 0, dict(constant=RVector("complex", [1j]))),
    ("a1.14 strings", chr_(["a", "b"]), ERR, 0),
    ("a1.14 strings, odd", chr_(["a", "b", "c"]), ERR),
    ("a1.14 factor", factor, ERR),
    ("a2.11 factor, center", factor, "NA", 1, dict(center=1.)),
    ("a1.17 list", RList([dbl([1.])]), ERR),
    ("a1.17 something else", object(), ERR, 0),
    ("a1.16 Date", of_class([20454., 20455., 20457., 20461.], "Date"), "2.2239 units=days class=difftime"),
    ("a3.1 Date, number", of_class([1., 2.], "Date"), ERR, 0, dict(center=1.)),
    ("a3.3 hours", of_class([0., 3600., 10800., 25200.], "POSIXct", "POSIXt"), "2.2239 units=hours class=difftime"),
    ("a3.3 odd: secs", of_class([0., 3600., 10800.], "POSIXct", "POSIXt"), "5337.36 units=secs class=difftime"),
    ("a4.3 difftime, low", named([1., 2., 4., 8.], list("abcd"), **{"class": chr_(["difftime"]), "units": chr_(["hours"])}),
     "1.4826 names=c units=hours class=difftime", 0, dict(low=True)),
    ("a4.4 other unit", of_class([1., 2., 4., 8.], "difftime", units=chr_(["mins"])), "5070.492 units=secs class=difftime", 0,
     dict(center=of_class([1.], "difftime", units=chr_(["hours"])))),
    ("a2.3 table, low", table([1, 2, 3, 1], "abcd"), "0.7413 names=b", 0, dict(low=True)),
    ("a2.3 table, high", table([1, 2, 3, 1], "abcd"), "0.7413 names=d", 0, dict(high=True)),
    ("a2.14 matrix, two centers", matrix, "1.4826", 0, dict(center=[1, 2])),
    ("a2.14 matrix, six centers", matrix, ERR, 0, dict(center=[1, 2, 3, 4, 5, 6])),
    ("a6.1 AsIs", of_class([1., 2., 5.], "AsIs"), "1.4826 class=AsIs"),
    ("a3.7 data frame", RList([dbl([1., 2., 4.])], {"names": chr_(["a"]), "class": chr_(["data.frame"])}), ERR),
    ("a3.7 data frame, na.rm", RList([dbl([1., 2., 4.]), dbl([1., NA, 3.])], {"names": chr_(["a", "b"]), "class": chr_(["data.frame"])}),
     "1.4826", 0, dict(na_rm=True)),
    ("a3.12 integers", [1, 2, 3], "2 integer", 0, dict(constant=2)),
    ("a3.12 integer difference too large", [2147483647, -2147483647], "NA", 1, dict(center=5)),
    ("a3.12 integer product too large", R14, "NA integer", 1, dict(center=0, low=True, constant=2147483647)),
    ("a3.11 complex", RVector("complex", [1 + 1j, 2 - 1j, 4 + 0j, 8 + 2j]), "2.682049"),
    ("infinite, negative constant", [1., 2.], "-Inf", 0, dict(center=INF, constant=-1.)),
    ("0 * Inf", [1.], "NaN", 0, dict(constant=INF)),
    ("overflow", [-1.7e308, 1.7e308], "-Inf", 0, dict(constant=-2.)),
    ("no overflow on the way", [1.7e308, 1.6e308], "5e+306", 0, dict(constant=1.)),
    ("a9.1 empty constant", [1, 2, 3], "", 0, dict(constant=of_class([], "noquote"))),
    ("a10.1 empty centre, both named", named([1., 2.], ["a", "b"]), "NA names=NA", 0, dict(center=named([], []))),
    ("a10.1 empty centre, x not named", [1., 2.], "NA", 0, dict(center=named([], []))),
    ("a12.2 empty date, date-time", of_class([], "Date"), "NA", 1, dict(center=of_class([1.], "POSIXct", "POSIXt"))),
    ("a3.1 date, date-time", of_class([1.], "Date"), ERR, 0, dict(center=of_class([1.], "POSIXct", "POSIXt"))),
    ("a class we don't know", of_class([1.], "foo"), "refused mad() with 'x' of class foo"),
]:
    label, x, want, warnings, options = (*row, *(0, {})[len(row) - 3:])
    observed(label, x, want, warnings, **options)
# The example of DIFFERENCES.md: exact centre 1 + u/2, as a double 1
u = 2.0 ** -52
near = [1 - 5 * u, 1., 1 + u, 1 + 5 * u]
same("rounded centre", (near[1] + near[2]) / 2, 1.0)
same("exact centre", mad(near, constant=1.), 2.5 * u)
same("centre given as a double", mad(near, center=1., constant=1.), 3 * u)
for label, args in [("no x", [])]:
    try:
        BUILTINS["mad"](None, "the call", args)
        check(label, False)
    except RError as e:
        check(label, e.call == "the call")

group("observed: round 12")
six = [0., 2., 5., 9., 14., 20.]
six_named = named(six, list("abcdef"), **{"class": chr_(["AsIs"])})
as_is = named([1., 5., 9., 20.], list("abcd"), **{"class": chr_(["AsIs"])})
codes = RVector("integer", [1, 2, 1, 2], {"levels": chr_(["a", "b"]), "class": chr_(["factor"])})
one_code = RVector("integer", [1], {"levels": chr_(["a", "b"]), "class": chr_(["factor"])})
no_code = RVector("integer", [], {"levels": chr_(["a", "b"]), "class": chr_(["factor"])})
mins = named([1., 5., 9., 20.], list("abcd"), **{"class": chr_(["difftime"]), "units": chr_(["mins"])})
days = named([1., 5., 9., 20.], list("abcd"), **{"class": chr_(["Date"])})


def cells(values, *extents, type="double", **more):
    return RVector(type, values, {"dim": int_(extents), **more})


def series(values, start=1., **more):
    return RVector("double", values, {"tsp": dbl([start, start + len(values) - 1, 1.]), "class": chr_(["ts"]), **more})


def frame(*columns):
    return RList(columns, {"names": chr_(list("abc")[:len(columns)]), "class": chr_(["data.frame"])})


def in_parts(*times, zone="UTC", names=None):
    """A POSIXlt from (year, month, day, hour, minute, second), None for NA."""
    columns = [[None if t is None else t[i] for t in times] for i in range(6)]
    year = int_([None if y is None else y - 1900 for y in columns[0]])
    year.attrs = {"names": chr_(names)} if names else None
    month = int_([None if m is None else m - 1 for m in columns[1]])
    parts = [dbl(columns[5]), int_(columns[4]), int_(columns[3]), int_(columns[2]), month, year]
    return RList(parts, {"names": chr_(["sec", "min", "hour", "mday", "mon", "year"]),
                         "class": chr_(["POSIXlt", "POSIXt"]), "tzone": chr_([zone])})


january = [(2024, 1, d, 0, 0, 0.) for d in (1, 3, 4, 9)]
hours = "units=hours class=difftime"
top, low_top = 2147483647, -2147483647
for row in [
    ("a15.8 centre 4", as_is, "4.4478 names=a class=AsIs", 0, dict(center=4., low=True)),
    ("a16.16 function, factor as centre", object(), "refused mad() of something of unknown length beside a factor", 0,
     dict(center=one_code)),
    ("a16.17 the same, na.rm", object(), "refused mad() of something of unknown length beside a factor", 0,
     dict(center=one_code, na_rm=True)),
    ("a17.3 POSIXlt", in_parts(*january), "53.3736 " + hours),
    ("a17.3 POSIXlt, low", in_parts(*january), "17.7912 " + hours, 0, dict(low=True)),
    ("a17.3 POSIXlt, odd", in_parts(*january[:3]), "128096.6 units=secs class=difftime"),
    ("a17.3 POSIXlt with NA", in_parts(january[0], None, january[1]), "1.4826 units=days class=difftime", 0, dict(na_rm=True)),
    ("a17.4 names of the year", in_parts(january[0], (2024, 1, 5, 0, 0, 0.), names=["a", "b"]),
     "2.9652 names=a units=days class=difftime", 0, dict(low=True)),
    ("a20.4 year 99", in_parts((99, 3, 1, 0, 0, 0.)), "683309 units=days class=difftime", 0,
     dict(center=of_class([0.], "POSIXct", "POSIXt"), constant=1.)),
    ("a20.4 year 1900", in_parts((1900, 3, 1, 0, 0, 0.)), "25508 units=days class=difftime", 0,
     dict(center=of_class([0.], "POSIXct", "POSIXt"), constant=1.)),
    ("a19.2 POSIXlt, date", in_parts(), ERR, 0, dict(center=of_class([1.], "Date"))),
    ("a19.2 POSIXlt, number", in_parts(*january), ERR, 0, dict(center=1.)),
    ("a19.2 POSIXlt as constant", [1, 2, 3], ERR, 0, dict(constant=in_parts(*january))),
    ("another time zone", in_parts(*january, zone="Europe/Berlin"),
     "refused mad() with 'x' a POSIXlt outside UTC (as.POSIXct() helps)"),
    ("30 February", in_parts((2024, 2, 30, 0, 0, 0.)), "refused mad() with 'x' a POSIXlt with parts outside their range"),
    ("a18.3 difftime, date", mins, "8.8956 units=mins class=difftime", 1, dict(center=of_class([1.], "Date"))),
    ("a18.3 one difftime, dates", of_class([1.], "difftime", units=chr_(["mins"])), ERR, 0, dict(center=days)),
    ("a18.3 no date", mins, "NA names=NA", 1, dict(center=named([], [], **{"class": chr_(["Date"])}))),
    ("a18.3 date, difftime", days, ERR, 0, dict(center=mins)),
    ("a20.1 date, factor", days, ERR, 0, dict(center=codes)),
    ("a20.1 date, empty factor", days, "NA", 1, dict(center=no_code)),
    ("a20.1 series, factor", series([1., 5., 9., 20.]), "8.1543", 1, dict(center=codes)),
    ("a20.1 difftime, factor", mins, "4.4478 names=b units=mins class=difftime", 1, dict(center=codes, low=True)),
    ("a20.1 factor, difftime", codes, ERR, 0, dict(center=mins)),
    ("a20.1 one code, difftime", one_code, "8.8956 units=mins class=difftime", 1, dict(center=mins)),
    ("a20.2 date, series", days, "0 names=b", 1, dict(center=series([1., 5., 9., 20.]), low=True)),
    ("a20.2 date, short series", days, ERR, 0, dict(center=series([3.]))),
    ("a20.2 series, date", series([1., 5., 9., 20.]), "5.9304", 1, dict(center=of_class([1.], "Date"), low=True)),
    ("a18.1 difftime, matrix", mins, "4.4478 units=mins class=difftime", 0, dict(center=cells([1, 2, 3, 4], 2, 2, type="integer"), low=True)),
    ("a18.1 difftime, shorter matrix", mins, ERR, 0, dict(center=cells([1., 2.], 2, 1))),
    ("a18.2 table, difftime", table([1, 2, 3, 1], "1234"), "1.4826 names=2 units=mins class=difftime", 0,
     dict(center=of_class([1.], "difftime", units=chr_(["mins"])), high=True)),
    ("a18.5 series, column", series([1., 5., 9., 20.]), "6.6717", 0, dict(center=cells([1, 2, 3, 4], 4, 1, type="integer"))),
    ("a18.5 series, square", series([1., 5., 9., 20.]), ERR, 0, dict(center=cells([1, 2, 3, 4], 2, 2, type="integer"))),
    ("a18.4 two series", series([1., 5.]), "5.9304", 0,
     dict(center=series([1., 5.], start=2.))),
    ("a17.2 dates and numbers, na.rm", frame(of_class([1., 3., NA, 9.], "Date"), dbl([1., 2., NA, 4.])), ERR, 0, dict(na_rm=True)),
    ("a17.2 dates, na.rm", frame(of_class([1., 3., NA, 9.], "Date")), ERR, 0, dict(na_rm=True)),
    ("a17.2 AsIs, na.rm", frame(of_class([1., 2., NA, 4.], "AsIs")), "1.4826", 0, dict(na_rm=True)),
    ("a20.3 difftime times 2i", mins, "4j names=c units=mins class=difftime complex", 0,
     dict(constant=RVector("complex", [2j]), low=True)),
    ("a20.3 empty factor as constant", [1., 5., 9.], "NA logical", 1, dict(constant=no_code)),
    ("a20.3 data frame, difftime", mins, ERR, 0, dict(constant=frame(dbl([2.])))),
    ("a20.3 data frame as constant", [1.], "refused mad() with this kind of 'constant'", 0, dict(constant=frame(dbl([2.])))),
]:
    label, x, want, warnings, options = (*row, *(0, {})[len(row) - 3:])
    observed(label, x, want, warnings, **options)

group("observed: round 13")


def way(values, *names, start=1., type="double", frequency=1.):
    """A series made from a one-way array."""
    more = {"dimnames": RList([chr_(names)])} if names else {}
    return RVector(type, values, {"dim": int_([len(values)]), **more, "class": chr_(["ts"]),
                                  "tsp": dbl([start, start + (len(values) - 1) / frequency, frequency])})


def columns(values, k, start=1., type="double"):
    """A series with k columns."""
    n = len(values) // k
    return RVector(type, values, {"dim": int_([n, k]), "tsp": dbl([start, start + n - 1, 1.]),
                                  "class": chr_(["ts"] if k == 1 else ["mts", "ts", "matrix", "array"])})


def at(start, frequency=1.):
    """Nine values 9 to 1 from a time on."""
    return RVector("double", [float(v) for v in range(9, 0, -1)], {
        "tsp": dbl([start, start + 8 / frequency, frequency]), "class": chr_(["ts"])})


nine = RVector("double", [float(v) for v in range(1, 10)], {"tsp": dbl([1., 9., 1.]), "class": chr_(["ts"])})
gap, four, pair_two = way([1., 2., NA, 4.]), way([1., 2., 3., 4.]), series([1., 1., 2., 2.])
letters = way([5., 1., 2., 9.], *"abcd")
gap5 = way([5., 1., NA, 2., 9.], *"abcde")
walk = series([1., 5., 9., 20., 3., 7.])
near = "refused mad() with two time series whose times are nearly the same"
yes = dict(na_rm=True)
for row in [
    ("report 12, finding 1: series", gap, "1.4826", 0, dict(center=series([1., 1., 1.]), **yes)),
    ("report 12, finding 1: date", four, ERR, 0, dict(center=of_class([19723.], "Date"), **yes)),
    ("report 12, finding 1: factor", four, "NA", 1, dict(center=one_code, **yes)),
    ("report 12, finding 1: difftime", way([NA, 56., NA, 7.]), "49 units=mins class=difftime", 0,
     dict(center=of_class([11.6], "difftime", units=chr_(["mins"])), constant=cells([2.], 1, 1), **yes)),
    ("report 12, finding 1: no name", way([2, 1], "2", "3", type="integer"), "1.4826", 0, dict(high=True, center=dbl([1.]), **yes)),
    ("a25.4 names of the centre", gap, "1.4826", 0, dict(center=series([1., 1., 2.]), low=True, **yes)),
    ("a25.4 own names", gap5, "1.4826 names=d", 0, dict(center=series([1., 2., 3., 3.]), low=True, **yes)),
    ("a25.4 two names", gap5, "1.4826 names=d", 0, dict(center=way([1., 2., 3., 3.], *"ABCD"), low=True, **yes)),
    ("report 12, finding 2: name of the centre", four, "1.4826 names=c", 0, dict(center=letters, low=True, **yes)),
    ("a25.4 matrix as centre", gap5, ERR, 0, dict(center=columns([1., 2., 3., 4.], 1), low=True, **yes)),
    ("report 12, finding 2: two columns", four, "2.9652", 0, dict(center=columns([1, 2, 3, 4, 5, 6, 7, 8], 2, type="integer"))),
    ("a25.2 two names", letters, "0", 0, dict(center=letters, low=True)),
    ("report 12, finding 2: no name", letters, "0", 0, dict(center=pair_two, low=True)),
    ("a25.2 two matrices", columns([3., 1., 4., 1.], 1), ERR, 0, dict(center=columns([1., 2., 3., 4., 5., 6., 7., 8.], 2))),
    ("a25.3 one series keeps names", letters, "2.9652 names=c", 0, dict(center=0., low=True)),
    ("a25.6 common times", walk, "4.4478", 0, dict(center=series([2., 2., 3., 1., 4., 4.], start=2.))),
    ("a25.6 three common times", walk, "26.6868", 0, dict(center=series([2., 2., 3.], start=3.), low=True)),
    ("a25.6 rank beyond them", walk, "NA", 0, dict(center=series([2., 2., 3.], start=3.), high=True)),
    ("a25.6 none", walk, ERR, 0, dict(center=series([1., 2., 3.], start=9.))),
    ("a26.2 columns", columns([float(v * v) for v in range(1, 13)], 2), "83.0256", 0,
     dict(center=series([1., 2., 3., 4., 5., 6.], start=3.))),
    ("a26.2 one common time", walk, "5.9304", 0, dict(center=series([5.], start=3.))),
    *[(f"a26.3 start {s}", nine, want, w, dict(center=at(s))) for s, want, w in [
        (1 + 1e-9, "5.9304", 0), (2 + 1e-9, "5.9304", 0), (2 + 1e-6, near, 0), (2.001, near, 0), (2.02, ERR, 0), (2.5, ERR, 0),
        (9., "0", 0), (10., ERR, 0), (-7., "0", 0), (-8., ERR, 0), (20.5, ERR, 0)]],
    ("a26.3 other frequency", nine, ERR, 0, dict(center=at(20., 4.))),
    ("a26.3 frequency 1.0001", nine, near, 0, dict(center=at(1., 1.0001))),
    ("a32.1 none, a matrix", series([1., 2.]), "NA", 1, dict(center=columns([1., 2., 3., 4.], 2, start=20.))),
    ("a32.1 none, a matrix, low", series([1., 2.]), ERR, 0, dict(center=columns([1., 2., 3., 4.], 2, start=20.), low=True)),
    ("a33.3 complex series", RVector("complex", [1j, 2 + 0j, 3 + 0j, 4 + 1j], {
        "names": chr_(list("abcd")), "tsp": dbl([1., 4., 1.]), "class": chr_(["ts"])}), "0.7413 names=c", 0, dict(low=True)),
    ("a25.3 series without times", RVector("character", ["a"], {"class": chr_(["ts"])}),
     "refused mad() with a time series whose times don't fit its values", 0, dict(center=series([1.]))),
]:
    label, x, want, warnings, options = (*row, *(0, {})[len(row) - 3:])
    observed(label, x, want, warnings, **options)

group("round 14")
cell = cells([4.], 1, 1)
two_codes = RVector("integer", [1, 2], {"levels": chr_(["a", "b"]), "class": chr_(["factor"])})
letters_text = RVector("character", list("abcd"), {"dim": int_([2, 2]), "tsp": dbl([1., 2., 1.]), "class": chr_(["mts", "ts", "matrix", "array"])})
no_name = "refused mad() with 'low' or 'high', names, and an array of one value as 'center'"
far_apart = columns([1., 2., 3., 4.], 2, start=20.)
of_unknown = "refused mad() of something of unknown length beside a factor"
unlike = "refused mad() with two time series without a common time and a whole 'constant'"
for row in [
    # 105: no warning before an error; the same warnings beside a value
    ("105 strings, even", chr_(["a", "b"]), ERR),
    ("105 lengths, then the constant", [1., 2., 3.], ERR, 0, dict(center=[1., 2.], constant=chr_(["a"]))),
    ("105 the same with a value", [1., 2., 3.], "0", 1, dict(center=[1., 2.])),
    ("105 too large, then too few", [top, low_top], ERR, 0, dict(center=[5], high=True)),
    ("105 factor, low", codes, ERR, 0, dict(center=1., low=True)),
    ("105 lengths, then a refusal", [1., 2., 3.], "refused mad() with this kind of 'constant'", 0,
     dict(center=[1., 2.], constant=frame(dbl([1.])))),
    ("105 series beside its ends", series([1., 5., 9., 2.]), ERR, 0, dict(center=cells([1., 2., 3.], 3))),
    ("105 series of one value", way([3.]), ERR, 0, dict(center=[1, 2, 3])),
    ("105 series and factor", way([3.]), ERR, 0, dict(center=codes)),
    # 106: data frames
    *[(f"106 beside {what}", frame(dbl([1., 5.]), codes), ERR, 0, dict(center=center)) for what, center in [
        ("a number", 1.), ("a factor", two_codes), ("a date", of_class([1.], "Date")), ("itself", frame(dbl([1., 5.]), codes)),
        ("integers", [top, low_top]), ("a list", RList([codes])), ("a series", series([1., 2.]))]],
    ("106 as centre", [top, low_top], ERR, 0, dict(center=frame(int_([1, 2, 3])))),
    ("106 odd columns", RList([of_class([1.], "foo")], {"class": chr_(["data.frame"])}), ERR, 0, dict(center=1.)),
    ("106 NA out, a number", frame(dbl([1., NA, 5.])), "5.9304", 0, dict(center=1., high=True, na_rm=True)),
    # 107: both are always looked at
    *[(f"107 {what} = {shown_as}, {len(x)} values", x, f"refused mad() with '{what}' anything but TRUE or FALSE", 0, {what: value})
      for x in (R14, [1, 2, 3]) for what in ("low", "high") for shown_as, value in [
          ("NA", lgl([NA])), ("1", dbl([1.])), ("0L", int_([0])), ("text", chr_(["TRUE"])), ("NULL", NULL), ("none", lgl([])),
          ("two", lgl([True, False])), ("list", RList([lgl([True])])), ("raw", RVector("raw", [1])),
          ("complex", RVector("complex", [1 + 0j])), ("function", object()), ("class", RVector("logical", [True], {"class": chr_(["foo"])}))]],
    ("107 low TRUE, high = NA", R14, "refused mad() with 'high' anything but TRUE or FALSE", 0, dict(low=True, high=lgl([NA]))),
    ("107 low TRUE, high = NA, odd", [1, 2, 3], "refused mad() with 'high' anything but TRUE or FALSE", 0, dict(low=True, high=lgl([NA]))),
    ("107 both FALSE", R14, "1.4826", 0, dict(low=False, high=False)),
    ("107 a name", R14, "0.7413", 0, dict(low=RVector("logical", [True], {"names": chr_(["k"])}))),
    # 109
    ("109 no date", of_class([], "Date"), "refused mad() with 'low' or 'high' and no values", 0, dict(high=True)),
    ("109 no difftime", of_class([], "difftime", units=chr_(["mins"])), "refused mad() with 'low' or 'high' and no values", 0, dict(low=True)),
    ("109 none left", [NA, NAN], "refused mad() with 'low' or 'high' and no values", 0, dict(low=True, na_rm=True)),
    ("109 both", [], ERR, 0, dict(low=True, high=True)),
    ("109 FALSE", [], "NA", 0, dict(low=False)),
    # 110
    ("110 a class and names", as_is, no_name, 0, dict(center=cell, low=True)),
    ("110 difftime", mins, no_name, 0, dict(center=cell, high=True)),
    ("110 logical beside double", RVector("logical", [True, NA], {"names": chr_(["a", "b"]), "class": chr_(["AsIs"])}), no_name, 0,
     dict(center=cell, low=True)),
    ("110 NA named NA", RVector("double", [1., NA, NA, NA], {"names": chr_(list("abcd")), "class": chr_(["AsIs"])}), no_name, 0,
     dict(center=cell, low=True)),
    ("110 no low", as_is, "5.9304", 1, dict(center=cell)),
    ("110 no names", of_class([1., 5., 9., 20.], "AsIs"), "4.4478 class=AsIs", 1, dict(center=cell, low=True)),
    ("110 no class", abcd, "2.9652", 1, dict(center=cell, low=True)),
    ("110 two constants", as_is, "3 6", 1, dict(center=cell, constant=[1., 2.], low=True)),
    ("110 a constant with a name", as_is, "3 names=k class=AsIs", 1, dict(center=cell, constant=named([1.], ["k"]), low=True)),
    ("110 a plain centre", as_is, "4.4478 names=a class=AsIs", 0, dict(center=4., low=True)),
    # 111, 112
    ("111 one common time", series([1., 2.]), "2.9652", 0, dict(center=series([4.], start=2.), low=True)),
    ("112 numbers", series([1., 2.]), "NA", 1, dict(center=far_apart)),
    ("112 like kinds, whole constant", columns([1, 2, 3, 4], 2, type="integer"), "NA integer", 1,
     dict(center=columns([1, 2], 1, start=9., type="integer"), constant=[2])),
    ("112 unlike kinds, whole constant", columns([1, 2, 3, 4], 2, type="integer"), unlike, 0, dict(center=at(20.), constant=[2])),
    ("112 unlike kinds", columns([1, 2, 3, 4], 2, type="integer"), "NA", 1, dict(center=at(20.))),
    ("112 text matrix", letters_text, "refused mad() with a series that isn't of numbers and no time in common", 0, dict(center=at(20.))),
    ("112 text series, no matrix", RVector("character", ["a", "b"], {"tsp": dbl([1., 2., 1.]), "class": chr_(["ts"])}), ERR, 0,
     dict(center=at(20.))),
    # 113: the reader's example; the count is that of the whole x
    ("113", series([1., 2., 4., 8., 16.]), "4.4478", 0, dict(center=series([1., 2., 4., 8., 16.], start=2.), low=True)),
    # 114
    ("114 NA in a list, factor", RList([dbl([1.]), dbl([NA])]), of_unknown, 0, dict(center=one_code, na_rm=True)),
    ("114 both, an even count with the NA", RList([dbl([1.]), dbl([NA])]), of_unknown, 0,
     dict(center=one_code, na_rm=True, low=True, high=True, constant=dbl([]))),
    ("114 no NA in the list", RList([dbl([1.]), dbl([2.])]), "NA", 1, dict(center=one_code, na_rm=True)),
    ("114 NA in a list", RList([dbl([1.]), dbl([NA])]), ERR, 0, dict(center=1., na_rm=True)),
    ("85 times that don't fit", RVector("double", [1., 2., 3.], {"tsp": dbl([1., 9., 1.]), "class": chr_(["ts"])}),
     "refused mad() with a time series whose times don't fit its values", 0, dict(center=series([1., 2., 3.]))),
]:
    label, x, want, warnings, options = (*row, *(0, {})[len(row) - 3:])
    observed(label, x, want, warnings, **options)

group("round 15")


def whole(values, *classes, names=None, units=None):
    more = {"class": chr_(classes)} if classes else {}
    if names:
        more["names"] = chr_(names)
    if units:
        more["units"] = chr_([units])
    return RVector("integer", values, more)


def stamps(*values, type="integer", names=None):
    """Date-times."""
    x = whole(values, "POSIXct", "POSIXt", names=names)
    x.type = type
    return x


def seconds(*values):
    return whole(values, "difftime", units="secs")


def fine(start, frequency, step=0.):
    """A series of six values, `step` steps after start."""
    first = start + step / frequency
    return RVector("double", [1., 5., 2., 9., 4., 7.], {"tsp": dbl([first, first + 5 / frequency, frequency]), "class": chr_(["ts"])})


too_fine = "refused mad() with two time series of very high frequency"
in_secs, one, day = "units=secs class=difftime", [1], whole([1, 5], "Date")
far = stamps(top, low_top, 5)
missing = "units=secs class=difftime integer"
for row in [
    # 115: halves. Ranks n/2 and n/2 + 1 tried for every n from 2 to 9; then with undefined distances
    *[(f"115 {n} values, {what}", [float(v) for v in range(n, 0, -1)], str(n // 2 + (what == "high")) if n % 2 == 0 else str((n + 1) // 2),
       0, {"center": 0., "constant": 1., what: True}) for n in range(1, 10) for what in ("low", "high")],
    ("115 lower half just full", [1., 2., NA, NA], "2", 0, dict(center=0., constant=1., low=True)),
    ("115 lower half not full", [1., NA, NA, NA], ERR, 0, dict(center=0., constant=1., low=True)),
    ("115 upper half empty", [1., 2., NA, NA], ERR, 0, dict(center=0., constant=1., high=True)),
    ("115 upper half of one", [1., 2., 3., NA], "3", 0, dict(center=0., constant=1., high=True)),
    ("115 more distances than values", [1., 2.], "1", 0, dict(center=[0., 0., 0., 0.], constant=1., low=True)),
    ("115 ties in the order of x", named([3., 1., 1., 1.], list("abcd"), **{"class": chr_(["AsIs"])}), "1 names=c class=AsIs", 0,
     dict(center=0., constant=1., low=True)),
    ("115 the same, high", named([3., 1., 1., 1.], list("abcd"), **{"class": chr_(["AsIs"])}), "1 names=d class=AsIs", 0,
     dict(center=0., constant=1., high=True)),
    # 116, 117
    ("report 14, remark 2", stamps(28, 27, 13), "1 " + missing, 0, dict(constant=one)),
    ("report 14, remark 2, too large", stamps(-3, 0, 7, 8, 4), "NA " + missing, 1, dict(constant=[top])),
    ("a35.1 constant TRUE", stamps(28, 27, 13), "1 " + missing, 0, dict(constant=lgl([True]))),
    ("a35.1 constant 1", stamps(28, 27, 13), "1 " + in_secs, 0, dict(constant=1.)),
    ("a35.1 even", stamps(28, 27), "0.5 " + in_secs, 0, dict(constant=one)),
    ("a35.2 just small enough", stamps(-3, 0, 7, 8, 4), "2.147484e+09 " + missing, 0, dict(constant=[536870911])),
    ("a35.2 just too large", stamps(-3, 0, 7, 8, 4), "NA " + missing, 1, dict(constant=[536870912])),
    ("a35.3 a double as centre", stamps(0, 60, 300), "60 " + in_secs, 0, dict(center=stamps(0., type="double"), constant=one)),
    ("a35.4 hours", stamps(0, 3600, 18000), "2 " + hours, 0, dict(center=stamps(-3600), constant=one)),
    ("a35.5 NA", stamps(3, 9, NA, 4), "NA " + missing, 0, dict(constant=one)),
    ("a35.6 dates", whole([3, 9, 4], "Date"), "1 units=days class=difftime", 0, dict(constant=one)),
    ("a35.9 none", stamps(), "NA " + missing, 0, dict(constant=one)),
    ("a35.10 POSIXlt", in_parts(january[0]), "0 " + in_secs, 0, dict(constant=one)),
    ("a35.12 difference too large", far, "NA " + missing, 1, dict(constant=one)),
    ("a37.1 difference too large", far, "NA " + in_secs, 1),
    ("a37.1 one of two too large", stamps(top, low_top), "0 " + in_secs, 1, dict(center=stamps(low_top), low=True)),
    ("a37.1 doubles aren't too large", far, "3.183859e+09 " + in_secs, 0, dict(center=stamps(float(low_top), type="double"))),
    ("a37.5 dates aren't too large", whole([top, low_top, 5], "Date"), "3.183859e+09 units=days class=difftime"),
    ("a37.8 low", stamps(3, 9, 4, 30, names=list("pqrs")), "3 names=r " + missing, 0, dict(center=stamps(1), constant=one, low=True)),
    ("a37.3 difftime", seconds(3, 9, 4), "1 " + missing, 0, dict(constant=one)),
    ("a37.3 difftime, number", seconds(3, 9, 4), "3 " + missing, 0, dict(center=one, constant=one)),
    ("a37.3 difftime, mins", seconds(3, 9, 4), "56 " + in_secs, 0, dict(center=whole([1], "difftime", units="mins"), constant=one)),
    ("a37.3 difftime too large", seconds(top, low_top, 5), "NA " + in_secs, 1),
    ("a37.4 difftime as constant", [3, 9, 4], "2 " + missing, 0, dict(constant=seconds(2))),
    ("a37.4 the same, doubles", [3., 9., 4.], "2 " + in_secs, 0, dict(constant=seconds(2))),
    ("a37.7 difftime, date", seconds(3, 9, 4), "2 " + missing, 1, dict(center=whole([1, 5, 2], "Date"), constant=one)),
    ("a37.11 mins", whole([3, 9, 4], "difftime", units="mins"), "1 units=mins class=difftime integer", 0, dict(constant=one)),
    # 118
    ("a37.2 whole numbers", stamps(), "NA integer", 1, dict(center=day, constant=one)),
    ("a37.2 a double", stamps(type="double"), "NA", 1, dict(center=day, constant=one)),
    ("a37.6 date, no factor", day, "NA integer", 1, dict(center=no_code, constant=one)),
    ("a37.6 factor, no difftime", codes, "NA", 1, dict(center=of_class([], "difftime", units=chr_(["secs"])), constant=one)),
    # 119
    ("report 14, remark 3", fine(2020., 1e5), too_fine, 0, dict(center=fine(2020., 1e5, 1))),
    ("119 the same with start 1", fine(1., 1e5), too_fine, 0, dict(center=fine(1., 1e5, 1))),
    ("119 above the limit", fine(1., 50001.), too_fine, 0, dict(center=fine(1., 50001., 1))),
    ("a36.1 the limit", fine(2020., 5e4), "5.9304", 0, dict(center=fine(2020., 5e4, 1))),
    ("a37.9 three steps", fine(2020., 5e4), "7.413", 0, dict(center=fine(2020., 5e4, 3))),
    ("120 the same times", fine(2020., 1e5), too_fine, 0, dict(center=fine(2020., 1e5))),
    ("120 only the centre", fine(1., 5e4), too_fine, 0, dict(center=fine(1., 1e6))),
    ("a38.2 the same times, the limit", fine(2020., 5e4), "0", 0, dict(center=fine(2020., 5e4))),
    ("a38.3 one series", fine(2020., 1e7), "3.7065"),
    ("a38.4 one series, a number", fine(2020., 1e7), "5.1891", 0, dict(center=1.)),
]:
    label, x, want, warnings, options = (*row, *(0, {})[len(row) - 3:])
    observed(label, x, want, warnings, **options)

# the three large values above, to the last digit
same("a35.2 exactly", call_mad(stamps(-3, 0, 7, 8, 4), constant=int_([536870911])).data, [2147483644])
same("a37.1 exactly", "%.10g" % call_mad(far, center=stamps(float(low_top), type="double")).data[0], "3183859262")
same("a37.5 exactly", "%.10g" % call_mad(whole([top, low_top, 5], "Date")).data[0], "3183859248")

group("round 16")


def z(*values):
    return RVector("complex", list(values))


def result(x, **named):
    """What mad() gives: (type, values), "error" or "refused"."""
    try:
        r = call_mad(x, **named)
    except RError:
        return "error"
    except NotSupported:
        return "refused"
    return r.type, r.data


def gives(label, want, x, **named):
    got = result(x, **named)
    check(f"{label}: {got}", got == want if isinstance(want, str) else got == ("double", [want]))


# 1: complex values near the largest double. [121 to 123, 126]
for far in (1e308, -1e308):
    p = [complex(far, k) for k in range(5)]
    gives("one value", 0., z(p[1]))
    gives("two values", .5, z(p[1], p[2]), constant=1.)
    gives("three values", 1., z(p[1], p[2], p[3]), constant=1.)
    gives("three values, usual constant", 1.4826, z(p[1], p[2], p[3]))
    gives("four values", 1., z(*p[1:]), constant=1.)
    gives("four values, low", .5, z(*p[1:]), constant=1., low=True)
    gives("four values, high", 1.5, z(*p[1:]), constant=1., high=True)
    gives("imaginary parts", 1., z(complex(1, far), complex(2, far), complex(3, far)), constant=1.)
    gives("real centre", 2., z(p[1], p[2], p[3]), center=far, constant=1.)
    gives("complex centre", 1., z(p[1], p[2], p[3]), center=z(p[2]), constant=1.)
    gives("real x, complex centre", 3., [far] * 3, center=z(p[3]), constant=1.)
    for k in (1, 2, 3, 4):
        check(f"real x, {k} values, complex constant", result([far] * k, constant=z(1j)) == ("complex", [0j]))
        gives(f"{k} values, distance too large", "refused", z(*p[1:k + 1]), center=-far)
        gives(f"{k} values, distance too large, complex centre", "refused", z(*p[1:k + 1]), center=z(-p[1]), constant=1e-3)
        gives(f"real x, {k} values, distance too large", "refused", [far] * k, center=z(complex(-far, 1)))
    check("complex constant", result(z(p[1], p[2], p[3]), constant=z(2 + 1j)) == ("complex", [2 + 1j]))
    gives("only one distance too large", "refused", z(1j, 2j, 3j, p[1]), center=-far)
    wide = z(complex(far, 1), 1j, complex(-far, 1))
    gives("opposite values", 1e308, wide, constant=1.)
    gives("opposite values, usual constant", float(Fraction(1.4826) * Fraction(1e308)), wide)
    for constant in (2., -2., [1., 2.], z(2 + 0j), z(1j, 2j)):
        gives("product too large", "refused", wide, constant=constant)
    gives("infinite constant", INF, wide, constant=INF)
    gives("no product with a missing middle", None, z(p[1], NA), constant=2.)
gives("an infinite value", INF, z(complex(INF, 1), 1j, 2j), center=0., high=True, constant=INF)
gives("a distance that is infinite", INF, z(complex(-INF, 1)), center=0.)
gives("no distance to an infinite centre", None, z(complex(INF, 1)), constant=1.)
top_double = 1.7976931348623157e308
gives("the largest distance", top_double, z(complex(top_double, 0)), center=0., constant=1.)
gives("just above the largest distance", "refused", z(complex(top_double, top_double)), center=0., constant=1.)
gives("smallest numbers", 5e-324, z(5e-324 + 0j, 0j, 5e-324j), center=0., constant=1.)
gives("real x, product too large", INF, [1e308], center=0., constant=2.)
gives("real x, exact product", float(2 * Fraction(1.7e308) * Fraction(.1)), [-1.7e308], center=1.7e308, constant=.1)
gives("real x, middle too large, complex constant", "refused", [-1.7e308], center=1.7e308, constant=z(.1 + 0j))
check("real x, a4.9", result([1, 2, 3, 4], center=0, constant=z(complex(1e308, 2))) == ("complex", [complex(INF, 5)]))

rng, wrong = random.Random(16), 0
with decimal.localcontext(decimal.Context(prec=2300, Emax=99999, Emin=-99999)):
    for i in range(500):
        a, b, c, d = (rng.choice([-1, 1]) * math.ldexp(rng.random(), rng.choice([0, 1, 1024, -1022, -1060, rng.randint(-1074, 1024)]))
                      for _ in range(4))
        D = decimal.Decimal
        want = float(((D(a) - D(c)) ** 2 + (D(b) - D(d)) ** 2).sqrt())
        wrong += result(z(complex(a, b)), center=z(complex(c, d)), constant=1.) != ("refused" if want == INF else ("double", [want]))
        wrong += module._mean(a, c) != float((D(a) + D(c)) / 2)
check(f"distances and means against 2300 digits: {wrong} wrong", not wrong)

# 2: missing complex constants and centres. [124, 125]
for x in ([1, 2, 3], [1., 2., 4., 9.], [NA, 1.], [], z(1j, 2j, 5j), z(NA), [1e308]):
    check("constant NA", result(x, constant=z(NA)) == ("complex", [NA]))
    for part in (complex(NAN, 0), complex(0, NAN), complex(NAN, NAN), complex(NAN, INF)):
        gives("constant with NaN in a part", "refused", x, constant=z(part))
        gives("one of several", "refused", x, constant=z(1j, NA, part))
        gives("centre with NaN in a part", None if x == [] else "refused", x, center=z(part))
    gives("centre NA", None, x, center=z(NA))
# (what as.complex(NA) is in Rill: a missing real part and 0i)
check("constant as.complex(NA)", result([1, 2, 3], constant=z(cplx_of(None, 0.), 1j)) == ("complex", [NA, 1j]))
for a, b in ((None, 1.), (1., None), (0., None)):
    gives("constant with NA in one part", "refused", [1, 2, 3], constant=z(cplx_of(a, b)))
check("one of two constants NA", result([1, 2, 3], constant=z(1j, NA)) == ("complex", [1j, NA]))
gives("a real constant NA", None, z(1j, 2j, 5j), constant=dbl([NA]))
check("a real constant NaN", math.isnan(mad(z(1j, 2j, 5j), constant=NAN)))
gives("a real centre NaN", None, z(1j, 2j, 5j), center=NAN)

# 3: data frames, their columns and memory. [127]
gives("columns are pooled", 1.4826, frame(int_([1, 2]), dbl([NA, 3.]), dbl([]), lgl([NA])), na_rm=True)
gives("a text column", "error", frame(int_([1, 2]), chr_(["a", "b"])), na_rm=True)
gives("a special column", "refused", frame(int_([1, 2]), RVector("integer", [1, 2], {"class": chr_(["foo"])})), na_rm=True)
gives("without na.rm", "error", frame(int_([1, 2]), RVector("integer", [1, 2], {"class": chr_(["foo"])})))

group("count of days")
start = datetime.date(1970, 1, 1).toordinal()
dates = [datetime.date.fromordinal(n) for n in range(1, datetime.date.max.toordinal() + 1, 5)]
check("count of days", all(module._days_since_1970(d.year, d.month - 1, d.day) == d.toordinal() - start for d in dates))

group("no Python exception")
FAR = {"double": [1., 2., 0., -3.5, INF, -INF, NAN, NA, 1e308, 5e-324], "integer": [1, 2, -3, NA, top, low_top],
       "logical": [True, False, NA], "complex": [1 + 2j, 0j, NA, complex(NAN, 0), complex(INF, 1), complex(1e308, 1e308)],
       "character": ["a", "1", "T", NA, ""], "raw": [0, 255]}
CLASSES = [["Date"], ["POSIXct", "POSIXt"], ["POSIXlt", "POSIXt"], ["difftime"], ["factor"], ["table"], ["ts"], ["AsIs"],
           ["noquote"], ["summaryDefault", "table"], ["foo"], ["mts", "ts", "matrix", "array"], ["data.frame"], []]


def anything(rng, depth=0):
    kind = rng.random()
    if kind < .08:
        return NULL if kind < .04 else object()
    if kind < .13:
        times = [rng.choice([None, *january, (2024, 13, 1, 0, 0, 0.), (10 ** 7, 1, 1, 25, 0, INF), (NAN, 1, 1, 0, .5, 0.)])
                 for _ in range(rng.randint(0, 4))]
        return RList([RVector("double", [t and t[i] for t in times]) for i in (5, 4, 3, 2, 1, 0)][:rng.choice([6, 6, 6, 5])], {
            "names": chr_(["sec", "min", "hour", "mday", "mon", "year"]), "class": chr_(["POSIXlt", "POSIXt"]),
            "tzone": rng.choice([chr_(["UTC"]), chr_(["GMT", "", ""]), chr_([]), NULL])})
    n = rng.choice([0, 1, 1, 2, 3, 4, 6])
    attrs = {"class": chr_(rng.choice(CLASSES))} if rng.random() < .4 else {}
    if rng.random() < .3:
        attrs["names"] = chr_([rng.choice(["a", NA]) for _ in range(n)])
    if kind < .22 and depth < 2:
        return RList([anything(rng, depth + 1) for _ in range(n)], attrs)
    if rng.random() < .2:
        attrs["dim"] = int_(rng.choice([[n], [1, n], [n, 1]]))
    if "class" in attrs and rng.random() < .8:
        attrs.update(units=chr_(["mins"]), tsp=dbl([1., float(max(n, 1)), 1.]))
        if rng.random() < .4:                                       # shorter, longer, shifted and broken times
            start = rng.choice([1., 2., 0., -3., 1.5, 1 + 1e-6])
            attrs["tsp"] = rng.choice([dbl([start, start + max(n, 1) - 1, 1.])] * 6 + [
                dbl([1., INF, 1.]), dbl([1., 2.]), dbl([NA, 1., 1.]), dbl([1., 1., 0.]), chr_(["a", "b", "c"]), NULL, dbl([1., 1., 1e300])])
    type = rng.choice(["double"] * 4 + list(FAR))
    return RVector(type, [rng.choice(FAR[type]) for _ in range(n)], attrs)


rng = random.Random(12)
failed = None
for i in range(40000):
    args = [("x", anything(rng))] + [(k, anything(rng)) for k in ("center", "constant") if rng.random() < .5]
    args += [(k, rng.choice([anything(rng), lgl([True]), dbl([rng.choice([-.5, -7., 1e300, 2.])])]))
             for k in ("na.rm", "low", "high") if rng.random() < .25]
    try:
        Session.warnings = 0
        BUILTINS["mad"](Session(), "the call", args)
    except (RError, NotSupported):
        failed = failed or (Session.warnings and "a warning before an error") or None
    except Exception as e:
        failed = failed or repr(e)
check(f"40,000 calls: {failed}", failed is None)

group("second reading")
observed("a data frame with NaN, na.rm", frame(dbl([1., NAN, 3., 8., 20.])), "5.1891", na_rm=True)
observed("date-times, the least distance 60 seconds", of_class([60., 120., 240.], "POSIXct", "POSIXt"),
         "2 units=mins class=difftime", center=of_class([0.], "POSIXct", "POSIXt"), constant=1.)
observed("date-times, the least distance below 60 seconds", of_class([math.nextafter(60., 0.), 120., 240.], "POSIXct", "POSIXt"),
         "120 units=secs class=difftime", center=of_class([0.], "POSIXct", "POSIXt"), constant=1.)
observed("a difference of 2^31, one beyond an integer", [-2147483647] * 3, "NA", 1, center=1)
observed("a difference of 2^31 - 1", [-2147483647] * 3, "3.183859e+09", center=0)

group("nearest double")


def by_fractions(values, center, constant, pick):
    """The definition, written directly with fractions."""
    def middle(v, pick):
        v = sorted(v)
        lo, hi = v[(len(v) - 1) // 2], v[len(v) // 2]
        return {"mean": (lo + hi) / 2, "low": lo, "high": hi}[pick]
    f = [Fraction(v) for v in values]
    c = middle(f, "mean") if center is None else Fraction(center)
    return Fraction(constant) * middle([abs(v - c) for v in f], pick)


rng = random.Random(20261224)
for i in range(600):
    size = rng.choice([1e-320, 1e-300, 1e-5, 1., 1e10, 1e300])
    values = [rng.choice([0., 1.]) * size + rng.uniform(-1, 1) * size * rng.choice([1., 1e-15])
              for _ in range(rng.randint(2, 12))]
    pick = rng.choice(["mean", "low", "high"])
    options = {} if pick == "mean" else {pick: True}
    constant = 1.4826
    if i % 2:
        constant = options["constant"] = rng.uniform(-3, 3)
    center = None
    if i % 3 == 0:
        center = options["center"] = rng.uniform(-1, 1) * size
    got = mad(values, **options)
    true = by_fractions(values, center, constant, pick)
    error = abs(Fraction(got) - true)
    check(f"random {i}", all(error <= abs(Fraction(math.nextafter(got, way)) - true) for way in (-INF, INF)))

total = [sum(c) for c in zip(*groups.values())]
for name, (good, of) in groups.items():
    print(f"{name}: {good} of {of} pass")
print(f"all: {total[0]} of {total[1]} pass")
