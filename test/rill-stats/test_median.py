"""Tests of median(): every recorded median result that can be checked by value (CASES.md), the page's examples, and own
choices (run by test/rill-stats.test.ts)."""
import math
import random
import struct
from fractions import Fraction

from _rill import collate, median as unit
from rill_stub import (BUILTINS, NULL, NotSupported, RError, RList, RVector, Session,
                       chr_, dbl, int_, lgl)
from _rill.values import Lang, sym

NAN, INF = math.nan, math.inf
tally = {}


def cplx(*values):
    return RVector("complex", list(values))


def run(x, **options):
    sess = Session()
    args = [("x", x)] + [(k.replace("_", "."), v) for k, v in options.items()]
    return BUILTINS["median"](sess, None, args), sess.warnings


def exact(v):
    return repr(v)  # tells 0 from -0, nan, None, 1 from 1.0 and True


def plain(attrs):
    return {k: a.data for k, a in (attrs or {}).items()}


def check(group, label, got, want):
    good, total, bad = tally.setdefault(group, [0, 0, []])
    tally[group][1] += 1
    if got == want:
        tally[group][0] += 1
    else:
        bad.append(f"{label}: got {got}, want {want}")


def value(group, label, x, type, want, attrs=None, warns=0, **options):
    try:
        r, warnings = run(x, **options)
        got = (r.type, exact(r.data[0]), len(r.data), plain(r.attrs), len(warnings))
    except (RError, NotSupported) as e:
        got = repr(e)
    check(group, label, got, (type, exact(want), 1, attrs or {}, warns))


def stops(group, label, x, kind, **options):
    try:
        got = repr(run(x, **options)[0])
    except (RError, NotSupported) as e:
        got = type(e).__name__
    check(group, label, got, kind.__name__)


def with_attrs(v, **attrs):
    return RVector(v.type, v.data, attrs)


C = "CASES.md"
T, F = lgl([True]), lgl([False])
# 1, 2
value(C, "1a", int_([1, 2, 3]), "integer", 2)
value(C, "1b", int_([1, 2, 3, 4]), "double", 2.5)
value(C, "1c", lgl([True, False]), "double", 0.5)
value(C, "1d", T, "logical", True)
value(C, "1e", lgl([True, False, True]), "logical", True)
value(C, "1f", with_attrs(dbl([1.0, 2.0, 3.0]), names=chr_(["a", "b", "c"])), "double", 2.0)
for label, x, want in (("2a", int_([1, 2, 3, 4]), "double"), ("2b", int_([1, 2, 3]), "integer"),
                       ("2c", lgl([True, False, True]), "logical"), ("2d", int_([]), "integer")):
    check(C, label, run(x)[0].type, want)
# 3
value(C, "3a", dbl([1.0, None]), "double", None)
value(C, "3b", int_([1, None]), "integer", None)
value(C, "3c", dbl([1.0, NAN]), "double", None)
value(C, "3d", dbl([1.0, None]), "double", 1.0, na_rm=T)
value(C, "3e", int_([]), "integer", None)
check(C, "3f", run(NULL)[0], NULL)
# 4, 5
value(C, "4a", chr_(["b", "a", "c"]), "character", "b")
value(C, "4b", chr_([None, "a"]), "character", None)
value(C, "4c", cplx(1+2j, 3+4j), "complex", 2+3j)
value(C, "4d", cplx(1j), "complex", 1j)
value(C, "5", chr_(["b", "a", "c", "d"]), "double", None, warns=1)
# 6, 7: exact() tells the sign of zero, which is what 1 / median(...) prints
value(C, "6a", dbl([-2.264, 7.894]), "double", (-2.264 + 7.894) / 2)
value(C, "6b", dbl([0.105, 7.388]), "double", (0.105 + 7.388) / 2)
value(C, "6c", dbl([0.0, -5e-324]), "double", -0.0)
value(C, "7", dbl([-0.0, -0.0]), "double", 0.0)
# 8
for i, (re, im, want) in enumerate((((1, 2), (-0.0, 0.0), (1.5, 0.0)), ((1, 2), (0.0, -0.0), (1.5, 0.0)),
                                    ((0.0, -0.0), (1, 2), (0.0, 1.5)), ((-0.0, 0.0), (2, 1), (0.0, 1.5)),
                                    ((-0.0, 0.0), (-0.0, 0.0), (0.0, 0.0)))):
    value(C, f"8.{i + 1}", cplx(*map(complex, re, im)), "complex", complex(*want))
# 10-13: the median lines; the groups are the ones the calls make
value(C, "10", int_([1, 2]), "double", 1.5)
value(C, "11a group 1", int_([1, 2]), "double", 1.5)
value(C, "11a group 2", int_([5]), "integer", 5)
value(C, "11b group 1", int_([1]), "integer", 1)
value(C, "11b group 2", int_([5, 6]), "double", 5.5)
value(C, "12 group 1", int_([1, 3]), "double", 2.0)
value(C, "12 group 2", int_([5, 7, 9]), "integer", 7)
value(C, "13", dbl([3.0, 1.0, 4.0, 1.0, 5.0, 9.0]), "double", 3.5)
# 14-16
BIG = 1.7976931348623157e308
value(C, "14a", dbl([BIG, BIG]), "double", BIG)
value(C, "14b", dbl([-INF, INF]), "double", NAN)
value(C, "14c", int_([2147483646, 2147483647]), "double", 2147483646.5)
value(C, "15a", cplx(2+3j, 1-5j), "complex", 1.5-1j)
value(C, "15b", cplx(1+1j, 1-1j, 4+0j, 9j), "complex", 1+0j)
value(C, "15c", dbl([-0.0, 0.0]), "double", 0.0)
value(C, "15d", dbl([0.0, -0.0]), "double", 0.0)
value(C, "16", dbl([1e308, 1.5e308]), "double", 1.25e308)
# 17
DAYS = {"class": chr_(["difftime"]), "units": chr_(["days"])}
DATE = {"class": chr_(["Date"])}
value(C, "17a", RVector("double", [1.0, 5.0, 9.0, 20.0], DAYS), "double", 7.0, plain(DAYS))
value(C, "17b", RVector("double", [1.0, 5.0, 9.0, 20.0, None], DAYS), "double", None, plain(DAYS))
value(C, "17c", RVector("double", [0.0, 10.0], DATE), "double", 5.0, plain(DATE))
# 18, 19
Z = cplx(complex(1, NAN), 2+0j, 3+1j)
value(C, "18a", Z, "complex", None)
value(C, "18b", Z, "complex", 2.5+0.5j, na_rm=T)
value(C, "18c", cplx(complex(NAN, 0)), "complex", None)
value(C, "19", dbl([NAN, 1.0]), "double", None)
# 21
TAB = {"class": chr_(["table"]), "dim": int_([3]), "dimnames": RList([chr_(["a", "b", "c"])])}
value(C, "21", RVector("integer", [1, 3, 1], TAB), "integer", 1)
# 20: the program doesn't show what l carries; modelled here as two TRUE with extents, without and with a class
M = "case 20, modelled"
TAB2 = {"class": chr_(["table"]), "dim": int_([2]), "dimnames": RList([chr_(["a", "b"])])}
value(M, "class table", RVector("logical", [True, True], TAB2), "double", 1.0)
value(M, "no class", with_attrs(lgl([True, True]), dim=int_([2]), dimnames=TAB2["dimnames"]), "double", 1.0)

P = "help page"
value(P, "1:4", int_([1, 2, 3, 4]), "double", 2.5)
value(P, "c(1:3, 100, 1000)", dbl([1.0, 2.0, 3.0, 100.0, 1000.0]), "double", 3.0)
value(P, "no values, Date", RVector("double", [], DATE), "double", None, plain(DATE))
value(P, "no values, logical", lgl([]), "logical", None)
value(P, "all stripped", dbl([None, NAN]), "double", None, na_rm=T)
value(P, "even logical", lgl([True, True]), "double", 1.0)
value(P, "... not used", dbl([1.0, 2.0]), "double", 1.5, weights=dbl([9.0]))

O = "own choices"
value(O, "integer Date, odd", RVector("integer", [3, 1, 2], DATE), "integer", 2, plain(DATE))
value(O, "integer Date, even", RVector("integer", [3, 2], DATE), "double", 2.5, plain(DATE))
value(O, "matrix", with_attrs(int_([1, 2, 3, 4, 5, 6]), dim=int_([2, 3])), "double", 3.5)
value(O, "NaN stripped", dbl([NAN, 1.0]), "double", 1.0, na_rm=T)
value(O, "NaN in real part stripped", cplx(complex(NAN, 0), 1+1j), "complex", 1+1j, na_rm=T)
value(O, "Inf twice", dbl([INF, INF]), "double", INF)
value(O, "Inf and a number", dbl([INF, 1.0]), "double", INF)
value(O, "opposite numbers", dbl([-1.5, 1.5]), "double", 0.0)
value(O, "opposite largest", dbl([-BIG, BIG]), "double", 0.0)
value(O, "zero, no minus", dbl([-1.0, 0.0, 1.0]), "double", 0.0)
value(O, "smallest twice", dbl([5e-324, 5e-324]), "double", 5e-324)
value(O, "complex, odd", cplx(3+0j, 1+5j, 2+9j), "complex", 2+9j)
value(O, "complex, equal values", cplx(1+1j, 1+1j, 1+1j), "complex", 1+1j)
NAMES = {"names": chr_(["a", "b"])}
value(O, "complex tie", cplx(1+1j, 1-1j, 4+0j), "complex", 1+1j)
value(O, "complex tie at one edge", cplx(0j, 1+1j, 1-1j, 1+2j), "complex", 1+0j)
value(O, "complex minus zero", cplx(complex(0, -0.0)), "complex", 0j)
value(O, "complex minus zero twice", cplx(complex(1, -0.0), complex(2, -0.0)), "complex", 1.5+0j)
value(O, "complex Inf", cplx(complex(INF, 0), 1j), "complex", complex(INF, 0.5))
FACTOR = {"class": chr_(["factor"]), "levels": chr_(["a"])}
stops(O, "factor", RVector("integer", [1], FACTOR), RError)
stops(O, "ordered factor", RVector("integer", [1], {**FACTOR, "class": chr_(["ordered", "factor"])}), RError)
value(O, "date-time", RVector("double", [1.0], {"class": chr_(["POSIXct", "POSIXt"])}), "double", 1.0, {"class": ["POSIXct", "POSIXt"]})
value(O, "string with a class", RVector("character", ["a"], {"class": chr_(["noquote"])}), "character", "a", {"class": ["noquote"]})
stops(O, "list", RList([dbl([1.0])]), RError)
value(O, "other attribute", with_attrs(dbl([1.0]), **{"na.action": int_([2])}), "double", 1.0)
value(O, "named Date", RVector("double", [1.0], {**DATE, "names": chr_(["a"])}), "double", 1.0, plain(DATE))
stops(O, "na.rm = NA", dbl([1.0]), RError, na_rm=lgl([None]))
value(O, "na.rm = 1", dbl([1.0, None]), "double", 1.0, na_rm=dbl([1.0]))
try:
    BUILTINS["median"](Session(), None, [])
    check(O, "no x", "a value", "RError")
except RError:
    check(O, "no x", "RError", "RError")

V = "second version"
ONE = {"dim": int_([1, 1])}
TAB1 = {"class": chr_(["table"]), "dim": int_([1]), "dimnames": RList([chr_(["a"])])}
# 1: length one with extents
value(V, "matrix(5)", RVector("double", [5.0], ONE), "double", 5.0)
value(V, "matrix(5), na.rm", RVector("double", [5.0], ONE), "double", 5.0, na_rm=T)
value(V, "table of one cell", RVector("integer", [2], TAB1), "integer", 2)
value(V, "length one with a name", RVector("double", [5.0], {"names": chr_(["a"])}), "double", 5.0)
value(V, "one value left of a matrix", with_attrs(dbl([5.0, None]), dim=int_([1, 2])), "double", 5.0, na_rm=T)
# 2: a zero in the middle never has a minus sign
value(V, "-0 alone", dbl([-0.0]), "double", 0.0)
value(V, "-0 in the middle", dbl([-1.0, -0.0, 2.0]), "double", 0.0)
value(V, "both zeros", dbl([-0.0, 0.0, 0.0]), "double", 0.0)
value(V, "-c(0, 0, 1, 2, 0)", dbl([-0.0, -0.0, -1.0, -2.0, -0.0]), "double", 0.0)
value(V, "Date -0", RVector("double", [-0.0], DATE), "double", 0.0, plain(DATE))


# 3: a missing result (programs a8, b1 to b3, b18): bare, but an empty x with names gives the name NA
value(V, "NA with names", RVector("double", [1.0, None], NAMES), "double", None)
value(V, "no values, with names", RVector("double", [], {"names": chr_([])}), "double", None, {"names": [None]})
value(V, "NA in a table", RVector("integer", [1, None, 1], TAB), "integer", None)
value(V, "NA in a matrix", with_attrs(int_([1, None]), dim=int_([1, 2])), "integer", None)
value(V, "matrix(NA_real_)", RVector("double", [None], ONE), "double", None)
value(V, "Date with names and NA", RVector("double", [1.0, None], {**DATE, **NAMES}), "double", None, plain(DATE))
value(V, "no values, matrix, na.rm", with_attrs(dbl([]), dim=int_([0, 2])), "double", None, na_rm=T)
value(V, "all stripped, names", RVector("double", [None, None], NAMES), "double", None, na_rm=T)
value(V, "all stripped, table", RVector("integer", [None, None, None], TAB), "integer", None, na_rm=T)
value(V, "all stripped, one cell", RVector("double", [None], ONE), "double", None, na_rm=T)
value(V, "all stripped, matrix", with_attrs(dbl([None, None]), dim=int_([1, 2])), "double", None, na_rm=T)
value(V, "NA and an unknown attribute", with_attrs(dbl([1.0, None]), tsp=dbl([1.0, 2.0, 1.0])), "double", None)
# at the join: Rill's order of strings, letters before case; one warning, then the error, for what is no vector
check(V, "order of strings", sorted(["zz", "TRUE", "NA", "\u00e9", "c", "B", "b", "apple", "a"], key=collate.key),
      ["a", "apple", "b", "B", "c", "\u00e9", "NA", "TRUE", "zz"])
value(V, "strings in that order", chr_(["b", "B", "a"]), "character", "b")
for words, want in ((["a", "a\001", "a"], "a\001"), (["a\001", "a", "a"], "a"), (["b", "a", "\002b", "c\001", "a"], "b")):
    value(V, "strings with one key keep the order of x", chr_(words), "character", want)
for what in (object(), Lang(sym("~"), [(None, sym("y")), (None, sym("x"))], {"class": chr_(["formula"])})):
    sess = Session()
    try:
        BUILTINS["median"](sess, None, [("x", what)])
    except RError:
        check(V, "no vector: one warning, then the error", len(sess.warnings), 1)
# 5: the new rows
value(V, "length after stripping, odd", int_([None, 5, 3, 4]), "integer", 4, na_rm=T)
value(V, "length after stripping, even", int_([None, 5, 3]), "double", 4.0, na_rm=T)
check(V, "the warning", run(chr_(["b", "a"]))[1], [("argument is not numeric or logical: returning NA", None)])
value(V, "time difference without units", RVector("double", [1.0], {"class": chr_(["difftime"])}), "double", 1.0, {"class": ["difftime"]})
value(V, "difftime, odd", RVector("double", [9.0, 1.0, 5.0], DAYS), "double", 5.0, plain(DAYS))
value(V, "integer difftime, odd", RVector("integer", [9, 1, 5], DAYS), "integer", 5, plain(DAYS))
value(V, "integer difftime, even", RVector("integer", [1, 2], DAYS), "double", 1.5, plain(DAYS))
value(V, "time series", RVector("double", [1.0, 2.0, 3.0], {"class": chr_(["ts"]), "tsp": dbl([1.0, 3.0, 1.0])}), "double", 2.0)

W = "round 11"
# every wrong type for each argument ends in a value, an R error or a refusal, never a Python exception
THINGS = [NULL, RList([]), RList([NULL]), RList([RList([]), NULL]), object(), lgl([]), lgl([None]), lgl([True, None]),
          int_([2**31 - 1] * 2), int_([10**400]), dbl([NAN]), dbl([INF, -INF]), dbl([]), dbl([1e308] * 3), chr_([]), chr_([None]),
          chr_(["x", "y"]), chr_(["TRUE"]), cplx(), cplx(None), cplx(complex(NAN, 1)), cplx(complex(INF, -INF), 1j),
          RVector("raw", []), RVector("raw", [1]), RVector("double", [1.0], {"class": chr_([])}),
          RVector("double", [1.0, 2.0], {"class": chr_(["foo"])}), RList([dbl([1.0])], {"class": chr_(["foo"])}),
          RVector("character", ["a"], DATE), RVector("raw", [1], DATE), RVector("odd type", [1])]
broken = []
for i, a in enumerate(THINGS):
    for j, b in enumerate([None] + THINGS):
        try:
            BUILTINS["median"](Session(), None, [("x", a)] + ([("na.rm", b)] if b else []))
        except (RError, NotSupported):
            pass
        except Exception as e:
            broken.append((i, j, repr(e)))
check(W, "no Python exception", broken, [])
LAST = {"class": chr_(["table"])}
value(W, "table without extents, odd (b5)", RVector("double", [1.0, 3.0, 2.0], LAST), "double", 2.0, plain(LAST))
value(W, "table without extents, even (b5)", RVector("double", [1.0, 3.0], LAST), "double", 2.0)
NOTE = {"class": chr_(["noquote"]), "note": chr_(["n"])}
value(W, "noquote keeps a note, odd (e2)", RVector("integer", [1, 2, 3], NOTE), "integer", 2, plain(NOTE))
value(W, "noquote, even (e2)", RVector("integer", [1, 2, 3, 4], NOTE), "double", 2.5)
value(W, "AsIs, odd (a17)", RVector("integer", [1, 2, 3], {"class": chr_(["AsIs"])}), "integer", 2, {"class": ["AsIs"]})
value(W, "AsIs, even (a17)", RVector("integer", [1, 2], {"class": chr_(["AsIs"])}), "double", 1.5)
value(W, "AsIs Date, even (b9)", RVector("double", [1.0, 5.0], {"class": chr_(["AsIs", "Date"])}), "double", 3.0, plain(DATE))
value(W, "two equal strings (a5)", chr_(["a", "a"]), "double", None, warns=1)
stops(W, "unknown class", RVector("double", [1.0], {"class": chr_(["foo"])}), NotSupported)

X = "round 12"
import utc_stub

# finding 1: a missing class name, alone, first, last and doubled, on every kind of object
stops(X, "class c(a, NA) (report 1, g1)", RVector("integer", [1, 2, 3], {"class": chr_(["a", None])}), NotSupported)
stops(X, "list of class NA (report 1, g1)", RList([dbl([1.0])], {"class": chr_([None])}), NotSupported)
broken = []
for names in ([None], ["a", None], [None, "a"], ["AsIs", None], [None, None], ["Date", None], ["POSIXlt", None],
              [None, "factor"], ["AsIs", "POSIXlt", None], ["numeric_version", None], ["formula", None], [""]):
    for x in (RList([]), RList([dbl([1.0]), NULL]), *(RVector(t, v) for t, v in (
            ("double", []), ("double", [1.0, None]), ("integer", [1, 2]), ("logical", [None]), ("raw", [1]),
            ("character", ["a"]), ("character", ["a", "b"]), ("complex", [1j])))):
        x.attrs = {"class": chr_(names)}
        for args in ([("x", x)], [("x", x), ("na.rm", T)], [("x", dbl([1.0])), ("na.rm", x)]):
            try:
                BUILTINS["median"](Session(), None, args)
            except (RError, NotSupported) as e:
                str(e)
            except Exception as e:
                broken.append((names, repr(e)))
check(X, "missing class names, no Python exception", broken, [])
value(X, "complex tie, other order (S25.3)", cplx(1-1j, 1+1j, 4+0j), "complex", 1+1j)
# finding 4: the refusals that had no row
stops(X, "strings with a class of times", RVector("character", ["a"], DATE), NotSupported)
stops(X, "raw values with a class", RVector("raw", [1], {"class": chr_(["foo"])}), NotSupported)
stops(X, "list with a class", RList([dbl([1.0])], {"class": chr_(["AsIs"])}), NotSupported)


def whole(x, **options):
    """A list result with everything on it, as plain Python values."""
    try:
        r, warnings = run(x, **options)
    except (RError, NotSupported) as e:
        return type(e).__name__
    if r.type != "list":
        return r.type, r.data, plain(r.attrs), len(warnings)
    return [(e.type, e.data, plain(e.attrs)) for e in r.data], plain(r.attrs)


stops(X, "POSIXlt without Rill's as.POSIXct", utc_stub.lt([0.0]), NotSupported)
utc_stub.register()
lt = utc_stub.lt
check(X, "POSIXlt, odd (a11)", whole(lt([0.0, 30.0, 10.0])), whole(lt([10.0])))
check(X, "POSIXlt, odd, gmtoff stays NA (h2)", whole(lt([0.0, 30.0, 10.0], True))[0][10], ("integer", [None], {}))
check(X, "POSIXlt, even, gmtoff is known (h2)", whole(lt([0.0, 10.0], True))[0][10], ("integer", [0], {}))
check(X, "POSIXlt, even (b26)", whole(lt([1704067200.0, 1704412800.0])), whole(lt([1704240000.0])))
gone = ([(t, [None], {}) for t in utc_stub.TYPES], {**plain(lt([]).attrs), "balanced": [None]})
check(X, "POSIXlt, missing (b26)", whole(lt([0.0, None, 1.0])), gone)
check(X, "POSIXlt, no elements (a11)", whole(lt([])), gone)
check(X, "POSIXlt, NA stripped (b26)", whole(lt([0.0, None, 30.0, 10.0]), na_rm=T), whole(lt([10.0])))
ASIS = ("AsIs", "POSIXlt", "POSIXt")
check(X, "I(POSIXlt), odd (g4)", whole(lt([5.0], cls=ASIS)), (whole(lt([5.0]))[0], {**plain(lt([]).attrs), "class": list(ASIS)}))
check(X, "I(POSIXlt), even (g4)", whole(lt([0.0, 10.0], cls=ASIS)), whole(lt([5.0])))
named = lt([0.0, 10.0, 30.0], balanced=None)
named.data[5].attrs = {"names": chr_(["a", "b", "c"])}
check(X, "named POSIXlt, odd (j1)", whole(named), whole(lt([10.0], balanced=None)))
empty = lt([], balanced=None)
empty.data[5].attrs = {"names": chr_([])}
check(X, "named POSIXlt, no elements (j1)", whole(empty)[0][5], ("integer", [None], {"names": [None]}))
stops(X, "POSIXlt, bad na.rm (g4)", lt([0.0]), RError, na_rm=lgl([None]))
ragged = lt([0.0, 10.0, 30.0])
ragged.data[1] = int_([0])
stops(X, "ragged POSIXlt", ragged, NotSupported)
stops(X, "POSIXlt, balanced FALSE", lt([0.0], balanced=False), NotSupported)
stops(X, "POSIXlt, no parts", RList([], lt([]).attrs), NotSupported)
stops(X, "POSIXlt, nine parts", RList(lt([0.0]).data[:9], {**lt([]).attrs, "names": chr_(list(utc_stub.PARTS[:9]))}), NotSupported)
twice = lt([10.0, 10.0, 10.0])
check(X, "POSIXlt, equal instants", whole(twice), whole(lt([10.0])))


def versions(*parts, cls=("numeric_version",), **attrs):
    return RList([int_(list(p)) for p in parts], {"class": chr_(list(cls)), **attrs})


NUM = {"class": ["numeric_version"]}
check(X, "versions, odd (a29)", whole(versions((1, 2), (1, 10), (1, 3))), ([("integer", [1, 3], {})], NUM))
check(X, "versions, equal but for zeros, the shorter first in x (g5)", whole(versions((1, 2), (1, 2, 0), (1, 1))), ([("integer", [1, 2], {})], NUM))
check(X, "versions, even (a29)", whole(versions((1, 2), (1, 10))), ("double", [None], {}, 1))
check(X, "versions, missing (g5)", whole(versions((1, 2), (), (3,))), ([("integer", [], {})], NUM))
check(X, "versions, NA stripped, odd (g5)", whole(versions((1, 2), ()), na_rm=T), ([("integer", [1, 2], {})], NUM))
check(X, "versions, NA stripped, even (g5)", whole(versions((1, 2), (), (3,)), na_rm=T), ("double", [None], {}, 1))
check(X, "versions, names (j2)", whole(versions((1, 2), names=chr_(["a"]))), ([("integer", [1, 2], {})], NUM))
check(X, "versions, none, with names (i3)", whole(versions(names=chr_([]))), ([("integer", [], {})], {**NUM, "names": [None]}))
SYSTEM = ("R_system_version", "package_version", "numeric_version")
check(X, "R versions (i3)", whole(versions((4, 1, 2), (4, 0, 0), (3, 6, 1), cls=SYSTEM)), ([("integer", [4, 0, 0], {})], {"class": list(SYSTEM)}))
stops(X, "versions of doubles", RList([dbl([1.5])], {"class": chr_(["numeric_version"])}), NotSupported)

# round 13: equal ones keep their order in x (k1 to k7)
Y = "round 13"


def written(text):
    return versions(*(tuple(map(int, w.split("."))) if w != "NA" else () for w in text.split()))


def middle_version(text, **more):
    return ".".join(map(str, whole(written(text), **more)[0][0][1]))


for text, want in (("1 1.0 99", "1.0"), ("1.0 1 99", "1"), ("99 1 1.0", "1.0"), ("99 1.0 1", "1"), ("0 0.0 99", "0.0"), ("0.0 0 99", "0"),
                   ("1.2 1.2.0.0 0.1", "1.2"), ("1.2.0.0 1.2 0.1", "1.2.0.0"), ("1.2 1.2.0.1 0.1", "1.2"),
                   ("1.2.0.1 1.2 0.1", "1.2"), ("1.2.0.1 1.2 99", "1.2.0.1"),
                   ("1.0 1.0.0.0 1.0.0", "1.0.0.0"), ("1.0.0.0.0 1.0 1 1.0.0.0 1.0.0 2 0.1", "1"),
                   ("1.0.0.0.0 1.0.0 1.0.0.0 0.1 0.1", "1.0.0.0.0"), ("1.0.0 1.0 1.0.0.0 0.1 2", "1.0"),
                   ("1.0 1 0.9", "1.0"), ("2.0.0 2.0 1.5", "2.0.0"), ("11.0 11 99", "11")):
    check(Y, "versions " + text, middle_version(text), want)
check(Y, "versions, NA stripped, equal (k4)", middle_version("NA 2.0 NA 2 1.0 1 2.0", na_rm=T), "2.0")
check(Y, "versions, equal, even (k6)", whole(written("1 1.0")), ("double", [None], {}, 1))
mixed = random.Random(13)
forms = ["1", "1.0", "1.0.0", "2.1", "2.1.0", "0.9", "0.9.0"]
many = [mixed.choice(forms) for _ in range(6001)]  # long enough for the narrowing
check(Y, "6001 versions", middle_version(" ".join(many)), sorted(many, key=lambda w: w[:3].ljust(3, "0") if w != "1" else "1.0")[3000])
stops(Y, "version with a missing number (34c)", RList([int_([1, None])], {"class": chr_(["numeric_version"])}), NotSupported)
for hours, minutes, want in (((1, 0, 1), (0, 60, 0), (0, 60)), ((0, 1, 1), (60, 0, 0), (1, 0)), ((1, 1, 0), (0, 0, 60), (1, 0)),
                             ((1, 0, 5), (0, 60, 0), (0, 60)), ((0, 1, 5), (60, 0, 0), (1, 0)), ((5, 1, 0), (0, 0, 60), (0, 60)),
                             ((5, 0, 1), (0, 60, 0), (1, 0)), ((0, 1, 0), (5, 0, 60), (1, 0)), ((0, 0, 1), (5, 60, 0), (0, 60))):
    p = lt([0.0, 0.0, 0.0], balanced=None)
    p.data[2], p.data[1] = int_(list(hours)), int_(list(minutes))
    got = whole(p)[0]
    check(Y, f"POSIXlt {hours} {minutes} (k7)", (got[2][1][0], got[1][1][0]), want)
p = lt([None, 3600.0, 0.0, None, 0.0], balanced=None)
p.data[1].data[4], p.data[2].data[4] = 60, 0
got = whole(p, na_rm=T)[0]
check(Y, "POSIXlt, equal instants among missing ones", (got[2][1][0], got[1][1][0]), (1, 0))

# round 14: POSIXlt whose parts were written anew (steps 33g to 33m)
Z = "round 14"
BASE = [1704881472.75, 1705749133.75, 1706616794.75]  # 10, 20 and 30 January 2024, the x of programs m to t


def rewritten(new, balanced="gone", base=BASE, cls=("POSIXlt", "POSIXt")):
    """The x of those programs with some parts replaced, and "balanced" absent (as after two assignments) or as given."""
    p = utc_stub.lt(base, balanced=None if balanced == "gone" else balanced, cls=cls)
    for name, vector in new.items():
        p.data[utc_stub.PARTS.index(name)] = vector
    if balanced == "gone":
        del p.attrs["balanced"]
    return p


def parts_of(p, **options):
    got = whole(p, **options)
    return {n: (t, v[0]) for n, (t, v, _) in zip(utc_stub.PARTS, got[0])}


def differ(p, **options):
    """The parts of the result that aren't those of the plain element of 20 January."""
    plain_one = parts_of(rewritten({}))
    return {n: v for n, v in parts_of(p, **options).items() if v != plain_one[n]}


HALF = dbl([10.5, 11.5, 12.5])
check(Z, "two decimal parts (m32)", differ(rewritten({"hour": HALF, "min": dbl([11.5, 12.5, 13.5])})), {})
check(Z, "one decimal part, two assignments (n1)", differ(rewritten({"hour": HALF})), {})
check(Z, "report 13, first program", differ(rewritten({"mon": dbl([1.0] * 3), "mday": dbl([11.0, 21.0, 31.0])})),
      {"mon": ("integer", 1), "mday": ("integer", 21)})
for v, want in ((-1.75, -1), (-0.5, 0), (0.99999999999, 0), (2147483647.0, 2147483647), (-2147483647.5, -2147483647), (math.nan, None)):
    check(Z, f"yday {v} (m47 to m74)", differ(rewritten({"yday": dbl([v] * 3)})), {"yday": ("integer", want)})
check(Z, "whole seconds (n4)", differ(rewritten({"sec": int_([12, 13, 14])})), {"sec": ("double", 13.0)})
check(Z, "gmtoff NA (m39)", differ(rewritten({"gmtoff": lgl([None] * 3)})), {"gmtoff": ("integer", None)})
check(Z, "gmtoff logical (s15)", differ(rewritten({"gmtoff": lgl([False, True, False])})), {"gmtoff": ("integer", 1)})
check(Z, "decimal part, missing (m32)", whole(rewritten({"hour": dbl([1.5, None, 2.5])}, base=[0.0, None, 1.0])), gone)
check(Z, "decimal parts, even (s9)", whole(rewritten({"hour": dbl([1.0, 3.0])}, base=[0.0, 0.0])), whole(lt([7200.0])))
check(Z, "decimal part, I() (m80)", plain(BUILTINS["median"](Session(), None, [("x", rewritten({"hour": HALF}, cls=ASIS))]).attrs)["class"], list(ASIS))
check(Z, "balanced is NA (n20)", whole(rewritten({}))[1]["balanced"], [None])

# parts of unequal length: filled up if some part is shorter than an earlier one
check(Z, "min one value (t10)", differ(rewritten({"min": int_([1])})), {"min": ("integer", 1)})
check(Z, "sec and hour one value (t11)", differ(rewritten({"sec": int_([1]), "hour": int_([1])})), {"sec": ("double", 1.0), "hour": ("integer", 1)})
for name in ("hour", "mday", "mon", "year", "wday", "yday", "isdst"):
    check(Z, f"{name} one value (t12 to t24)", parts_of(rewritten({name: int_([1])}))[name], ("integer", 1))
check(Z, "min one value, even (s7)", whole(rewritten({"min": dbl([0.0])}, base=[0.0, 86400.0])), whole(lt([43200.0])))
check(Z, "min one NA (s42)", whole(rewritten({"min": int_([None])}, base=[None] * 3)), gone)
short = ("sec", "min", "hour", "mday", "mon", "year", "wday", "yday", "isdst")
for k in range(1, 10):
    stops(Z, f"the first {k} parts one value (t1 to t9)", rewritten({n: int_([1]) for n in short[:k]}), NotSupported)
stops(Z, "sec one value, even (s8)", rewritten({"sec": dbl([0.0])}, base=BASE[:2]), NotSupported)
stops(Z, "sec one value, then two (t28)", rewritten({"sec": dbl([0.0]), "min": int_([1, 2])}), NotSupported)
stops(Z, "yday longer than the rest", rewritten({"yday": int_([1, 2, 3])}, base=[0.0]), NotSupported)
stops(Z, "unequal lengths with balanced", rewritten({"min": int_([1])}, balanced=None), NotSupported)

# with "balanced" R's answer for unusual types isn't settled by x
for b in (None, True):
    stops(Z, f"decimal part, balanced {b}, odd (o6, o17)", rewritten({"hour": HALF}, balanced=b), NotSupported)
    stops(Z, f"decimal part, balanced {b}, missing", rewritten({"hour": HALF}, balanced=b, base=[0.0, None, 1.0]), NotSupported)
check(Z, "decimal part, balanced, even (m9)", whole(rewritten({"hour": dbl([1.0, 3.0])}, None, [0.0, 0.0])), whole(lt([7200.0])))
stops(Z, "huge part, balanced, even", rewritten({"wday": dbl([3e9, 3e9])}, None, BASE[:2]), NotSupported)
stops(Z, "zone NA, balanced, even", rewritten({"zone": lgl([None, None])}, None, BASE[:2]), NotSupported)

# errors and refusals
for v in (NULL, lgl([]), lgl([False]), lgl([True, True]), chr_(["a"])):
    p = rewritten({}, None)
    p.attrs["balanced"] = v
    stops(Z, "odd balanced", p, NotSupported)
stops(Z, "sec beyond the whole numbers", rewritten({"sec": int_([10**400] * 3)}), NotSupported)
for b in ("gone", None):
    for name in short:
        for v in (lgl([None] * 3), chr_(["1"] * 3), RList([int_([1])] * 3), NULL, RVector("complex", [1j] * 3)):
            stops(Z, f"{name} no numbers (m2 to m27)", rewritten({name: v}, b), RError)
for v in (lgl([None] * 3), int_([1, 2, 3])):
    stops(Z, "zone no text (m28, m29)", rewritten({"zone": v}), RError)
for name, v in (("sec", dbl([])), ("hour", int_([])), ("zone", chr_([])), ("gmtoff", int_([]))):
    stops(Z, f"{name} empty (s21 to s24)", rewritten({name: v}), RError)
stops(Z, "only gmtoff not empty", rewritten({"gmtoff": int_([1])}, base=[]), NotSupported)
stops(Z, "only zone and gmtoff not empty", rewritten({"gmtoff": dbl([44.0, 31.0]), "zone": chr_(["UTC"])}, base=[]), NotSupported)
stops(Z, "only wday not empty (compared/lt)", rewritten({"wday": int_([1])}, base=[]), RError)
for v in (3e9, -3e9, INF, 2147483648.0, -2147483648.0):
    stops(Z, f"yday {v} (m56 to m79)", rewritten({"yday": dbl([v] * 3)}), NotSupported)
stops(Z, "gmtoff text (s16)", rewritten({"gmtoff": chr_(["a"] * 3)}), NotSupported)
for b in ("gone", None):
    for a in ({"names": chr_(["a", "b", "c"])}, {"levels": chr_(["1", "2", "3"]), "class": chr_(["factor"])}, {"class": chr_(["Date"])}):
        stops(Z, "hour with attributes (s25, s29, s30, s44)", rewritten({"hour": RVector("integer", [1, 2, 3], a)}, b), NotSupported)

# round 15: strings with equal keys keep the order of x. The key here ignores "\001", as Rill's shared order can
R15 = "round 15"
A, A1 = "a", "a\001"
own_key = unit.collate.key
unit.collate.key = staticmethod(lambda text: own_key(text.replace("\001", "")))
for words, want in (((A, A1, A), A1), ((A1, A, A), A), ((A, A, A1), A), ((A1, A, A1), A), ((A,), A), ((A1,), A1),
                    ((A, A1, A, A1, A1), A), ((A1, A1, A1, A, A), A1), (("b", A1, "0", A, "c"), A), (("b", A, "0", A1, "c"), A1),
                    ((A, "b", A1), A1), ((A1, "b", A), A), (("0", A, A1), A), (("0", A1, A), A1)):
    value(R15, f"equal keys {words}", chr_(list(words)), "character", want)
    value(R15, f"equal keys, na.rm {words}", chr_([None, *words, None]), "character", want, na_rm=T)
    value(R15, f"equal keys, NA kept {words}", chr_([*words, None]), "character", None)
    value(R15, f"equal keys, noquote {words}", with_attrs(chr_(list(words)), **{"class": chr_(["noquote"])}),
          "character", want, {"class": ["noquote"]})
check(R15, "nchar of the example", len(run(chr_([A, A1, A]))[0].data[0]), 2)
for words in ((A, A), (A1, A1), (A, A1), (A1, A), (A, A1, A, A1), (A1, A, A, "b"), ("0", A, A1, "b")):  # rows 26, 27
    value(R15, f"even count {words}", chr_(list(words)), "double", None, warns=1)
    value(R15, f"even count, na.rm {words}", chr_([*words, None]), "double", None, warns=1, na_rm=T)
many = [word + "\001" * (i % 3) for i, word in enumerate(random.Random(15).choices("abcde", k=9001))]
places = sorted(range(9001), key=lambda i: (many[i][0], i))
value(R15, "9001 strings, many equal keys", chr_(list(many)), "character", many[places[4500]])
unit.collate.key = staticmethod(own_key)
value(R15, "a list of words", chr_("pear apple fig cherry banana kiwi plum".split()), "character", "fig")
value(R15, "a list of words, na.rm", chr_(["pear", None, "apple", "fig"]), "character", "fig", na_rm=T)
value(R15, "a list of words, even", chr_("pear apple fig kiwi".split()), "double", None, warns=1)

# the mean of two doubles against the definition: no neighbouring double is nearer to the exact mean
rng = random.Random(1)


def any_double():
    return rng.choice((-1, 1)) * math.ldexp(rng.random(), rng.choice((rng.randint(-1080, 1024), rng.randint(-3, 3))))


def last_bit(v):
    return struct.unpack("<Q", struct.pack("<d", v))[0] & 1


wrong = 0
for _ in range(3000):
    a, b = any_double(), any_double()
    m, want = unit.mean_of_two(a, b), (Fraction(a) + Fraction(b)) / 2
    gap = abs(Fraction(m) - want)
    for near in (math.nextafter(m, INF), math.nextafter(m, -INF)):
        if math.isfinite(near):
            other = abs(Fraction(near) - want)
            wrong += other < gap or (other == gap > 0 and last_bit(m) == 1)  # a tie goes to the even one
check(O, "3000 random means rounded correctly", wrong, 0)

# selection against a plain sort: spread, many equals, sorted, and patterns that defeat the sample
shapes = {"random": [rng.random() for _ in range(20001)], "even": [rng.gauss(0, 1) for _ in range(20000)],
          "equals": [rng.randint(0, 5) for _ in range(20000)], "sorted": list(range(20001)),
          "reversed": list(range(20000, 0, -1)), "periodic": [i % 5 for i in range(20000)],
          "bad sample": [i if i % 5 else -1 for i in range(20000)], "constant": [7] * 9001,
          "just over short": [rng.random() for _ in range(4001)]}
for label, keys in shapes.items():
    s, n = sorted(keys), len(keys)
    check(O, "selection, " + label, unit.at_middle_ranks(keys), (s[(n - 1) // 2], s[n // 2]))

R = "second reading"
stops(R, "list with NA and a number, na.rm", RList([dbl([None]), dbl([1.0])]), RError, na_rm=T)
# the selection of 8,000 numbers looks at every second one: the 2,101st smallest of those and the 1,901st are its bounds.
# Orders of 0 to 7999 in which the bounds miss the middle, or end just beside it
def in_order(looked_at):
    """0 to 7999, these 4,000 at the places the selection looks at."""
    rest = sorted(set(range(8000)) - set(looked_at))
    return [float(v) for pair in zip(looked_at, rest) for v in pair]


for label, looked_at in (
        ("the smaller half looked at", range(4000)), ("the larger half looked at", range(4000, 8000)),
        ("the upper bound at rank 3999", [*range(2100), 3999, *range(6101, 8000)]),
        ("the upper bound at rank 4000", [*range(2100), 4000, *range(6101, 8000)]),
        ("the lower bound at rank 4000", [*range(1900), 4000, *range(5901, 8000)]),
        ("the lower bound at rank 3999", [*range(1900), 3999, *range(5901, 8000)])):
    value(R, "8,000 numbers, " + label, dbl(in_order(looked_at)), "double", 3999.5)

for group, (good, total, bad) in tally.items():
    print(f"{group}: {good} of {total} pass")
    for line in bad:
        print("  ", line)
