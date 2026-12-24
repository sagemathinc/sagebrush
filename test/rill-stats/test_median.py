"""Tests of median(): every recorded median result that can be checked by value (CASES.md), the page's examples, and own
choices (run by test/rill-stats.test.ts)."""
import math
import random
import struct
from fractions import Fraction

from _rill import median as unit
from rill_stub import (BUILTINS, NULL, NotSupported, RError, RList, RVector, Session,
                       chr_, dbl, int_, lgl)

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
value(C, "5", chr_(["b", "a", "c", "d"]), "character", None, warns=1)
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
stops(O, "complex tie", cplx(1+1j, 1-1j, 4+0j), NotSupported)
stops(O, "complex tie at one edge", cplx(0j, 1+1j, 1-1j, 1+2j), NotSupported)
stops(O, "complex minus zero", cplx(complex(0, -0.0)), NotSupported)
stops(O, "complex minus zero twice", cplx(complex(1, -0.0), complex(2, -0.0)), NotSupported)
stops(O, "complex Inf", cplx(complex(INF, 0), 1j), NotSupported)
FACTOR = {"class": chr_(["factor"]), "levels": chr_(["a"])}
stops(O, "factor", RVector("integer", [1], FACTOR), RError)
stops(O, "ordered factor", RVector("integer", [1], {**FACTOR, "class": chr_(["ordered", "factor"])}), NotSupported)
stops(O, "date-time", RVector("double", [1.0], {"class": chr_(["POSIXct", "POSIXt"])}), NotSupported)
stops(O, "string with a class", RVector("character", ["a"], {"class": chr_(["noquote"])}), NotSupported)
stops(O, "list", RList([dbl([1.0])]), NotSupported)
stops(O, "other attribute", with_attrs(dbl([1.0]), **{"na.action": int_([2])}), NotSupported)
stops(O, "named Date", RVector("double", [1.0], {**DATE, "names": chr_(["a"])}), NotSupported)
stops(O, "na.rm = NA", dbl([1.0]), NotSupported, na_rm=lgl([None]))
stops(O, "na.rm = 1", dbl([1.0]), NotSupported, na_rm=dbl([1.0]))
try:
    BUILTINS["median"](Session(), None, [])
    check(O, "no x", "a value", "RError")
except RError:
    check(O, "no x", "RError", "RError")

V = "second version"
ONE = {"dim": int_([1, 1])}
TAB1 = {"class": chr_(["table"]), "dim": int_([1]), "dimnames": RList([chr_(["a"])])}
# 1: length one with extents
stops(V, "matrix(5)", RVector("double", [5.0], ONE), NotSupported)
stops(V, "matrix(5), na.rm", RVector("double", [5.0], ONE), NotSupported, na_rm=T)
stops(V, "table of one cell", RVector("integer", [2], TAB1), NotSupported)
value(V, "length one with a name", RVector("double", [5.0], {"names": chr_(["a"])}), "double", 5.0)
value(V, "one value left of a matrix", with_attrs(dbl([5.0, None]), dim=int_([1, 2])), "double", 5.0, na_rm=T)
# 2: a zero in the middle never has a minus sign
value(V, "-0 alone", dbl([-0.0]), "double", 0.0)
value(V, "-0 in the middle", dbl([-1.0, -0.0, 2.0]), "double", 0.0)
value(V, "both zeros", dbl([-0.0, 0.0, 0.0]), "double", 0.0)
value(V, "-c(0, 0, 1, 2, 0)", dbl([-0.0, -0.0, -1.0, -2.0, -0.0]), "double", 0.0)
value(V, "Date -0", RVector("double", [-0.0], DATE), "double", 0.0, plain(DATE))


# 3: a missing result for x with names or extents is Rill's x[NA], returned untouched
rills_own, unit.element = unit.element, lambda x, i: ("element", x, i)


def asks_element(label, x, **options):
    try:
        r = run(x, **options)[0]
        got = isinstance(r, tuple) and r[0] == "element" and r[1] is x and r[2] is None
    except (RError, NotSupported) as e:
        got = repr(e)
    check(V, label, got, True)


asks_element("NA with names", RVector("double", [1.0, None], NAMES))
asks_element("no values, with names", RVector("double", [], {"names": chr_([])}))
asks_element("NA in a table", RVector("integer", [1, None, 1], TAB))
asks_element("NA in a matrix", with_attrs(int_([1, None]), dim=int_([1, 2])))
asks_element("matrix(NA_real_)", RVector("double", [None], ONE))
asks_element("Date with names and NA", RVector("double", [1.0, None], {**DATE, **NAMES}))
asks_element("no values, matrix, na.rm", with_attrs(dbl([]), dim=int_([0, 2])), na_rm=T)
stops(V, "all stripped, names", RVector("double", [None, None], NAMES), NotSupported, na_rm=T)
stops(V, "all stripped, table", RVector("integer", [None, None, None], TAB), NotSupported, na_rm=T)
stops(V, "all stripped, one cell", RVector("double", [None], ONE), NotSupported, na_rm=T)
value(V, "all stripped, matrix", with_attrs(dbl([None, None]), dim=int_([1, 2])), "double", None, na_rm=T)
stops(V, "NA and an unknown attribute", with_attrs(dbl([1.0, None]), tsp=dbl([1.0, 2.0, 1.0])), NotSupported)
unit.element = rills_own
r = run(RVector("double", [1.0, None], NAMES))[0]
check(V, "NA with names, by Rill's own x[NA]", (r.type, r.data, plain(r.attrs)), ("double", [None], {"names": [None]}))
r = run(RVector("integer", [1, None], NAMES))[0]
check(V, "the same, whole numbers", (r.type, r.data, len(r.data)), ("integer", [None], 1))
stops(V, "a table with names", RVector("integer", [1, 3, 2], {"class": chr_(["table"]), **{"names": chr_(["a", "b", "c"])}}), NotSupported)
# 5: the new rows
value(V, "length after stripping, odd", int_([None, 5, 3, 4]), "integer", 4, na_rm=T)
value(V, "length after stripping, even", int_([None, 5, 3]), "double", 4.0, na_rm=T)
check(V, "the warning", run(chr_(["b", "a"]))[1], [("argument is not numeric or logical: returning NA", None)])
stops(V, "time difference without units", RVector("double", [1.0], {"class": chr_(["difftime"])}), NotSupported)
value(V, "difftime, odd", RVector("double", [9.0, 1.0, 5.0], DAYS), "double", 5.0, plain(DAYS))
value(V, "integer difftime, odd", RVector("integer", [9, 1, 5], DAYS), "integer", 5, plain(DAYS))
value(V, "integer difftime, even", RVector("integer", [1, 2], DAYS), "double", 1.5, plain(DAYS))
stops(V, "time series", RVector("double", [1.0, 2.0, 3.0], {"class": chr_(["ts"]), "tsp": dbl([1.0, 3.0, 1.0])}),
      NotSupported)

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

for group, (good, total, bad) in tally.items():
    print(f"{group}: {good} of {total} pass")
    for line in bad:
        print("  ", line)
