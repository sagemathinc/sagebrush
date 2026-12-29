# lib/_units, the exact core of units: its table, the common cases, NIST's printed factors, the reader, temperatures.
# Run by test/units.test.ts in Sagebrush and in CPython; prints "ok" and counts, or each failure.
import os
import sys
from fractions import Fraction as F

HERE = os.path.dirname(os.path.abspath(__file__))
if len(sys.argv) > 1:
    sys.path.insert(0, sys.argv[1])
import _units as M

failures = []


def check(ok, *what):
    if not ok:
        failures.append(" ".join(map(str, what)))


def refused(f, kind=M.UnitError, *said):
    try:
        v = f()
    except kind as e:
        check(all(s in str(e) for s in said), "refused in other words:", e, "| expected", said)
    else:
        check(False, "not refused:", v)


def lines(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as f:
        return [l.split(" | ") for l in f.read().split("\n") if l and l[0] != "#"]


U = M.Units()
T = M._table()

# the table: each unit has its section's dimension; a name or a symbol is one unit's; sources are known
meaning = {}
for name, row in T.rows.items():
    want = {}
    for w in T.sections[row.kind].split():
        if w != "1":
            k, _, e = w.partition("^")
            want[k] = F(e or 1)
    check(U.unit(name).dimension == want, "dimension of", name, U.unit(name).dimension, "in the section", row.kind)
    for n in (name,) + row.aliases + row.symbols:
        check(meaning.setdefault(n, name) == name, "two meanings of", n, meaning[n], name)
from _units.table import SOURCES
for row in list(T.rows.values()):
    for s in row.source.split():
        s = s.partition("n")[0]
        check(s in SOURCES or s[0] == "C" and s[1:].isdigit(), "no such source:", row.name, s)
for name, c in T.constants.items():
    check(c is None or c[2] in SOURCES, "no such source:", name)

from _units.table import PREFIXES
powers = {l.split()[0]: int(l.split()[2]) for l in PREFIXES.split("\n") if l}
check(all(int(l.split()[2]) == powers[l.split()[0]] for l in PREFIXES.split("\n") if l), "a prefix with two powers")

# the measured constants: value and standard uncertainty in SI units, and CODATA's again from scipy.constants
MEASURED = """m_u 1.66053906892e-27 5.2e-37|m_e 9.1093837139e-31 2.8e-40|m_p 1.67262192595e-27 5.2e-37|R_inf 10973731.568157 1.2e-5|G 6.67430e-11 1.5e-15
mu_0 1.25663706127e-6 2.0e-16|a_0 5.29177210544e-11 8.2e-21|mu_B 9.2740100657e-24 2.9e-33|mu_N 5.0507837393e-27 1.6e-36|gamma_e 1.76085962784e11 55|gamma_p 2.6752218708e8 0.11
xu_Cu 1.00207697e-13 2.8e-20|xu_Mo 1.00209952e-13 5.3e-20|btu_mean 1055.87|btu_39 1059.67|btu_59 1054.80|btu_60 1054.68|cal_mean 4.19002|cal_15 4.1858|cal_20 4.1819|hp_boiler 9809.5
hp_water 746.043|hp_uk 745.7|perm_0 5.72135e-11|perm_23 5.74525e-11|water_4C 999.972|water_60F 999.001|mercury_60F 13556.8|sidereal_year 365.256363004|tropical_year 365.242190402
lunar_month 29.530589|sidereal_month 27.321661|tropical_month 27.321582|hefner 0.903|libra 0.325971|pondus 0.325969|shekel 0.0141|drachma 0.00429234"""
measured = {n: (F(v), F(u[0]) if u else None) for n, v, *u in (l.split() for l in MEASURED.replace("\n", "|").split("|"))}
check(measured == {n: c[:2] for n, c in T.constants.items() if c}, "a constant differs:",
      [n for n in set(measured) ^ (set(T.constants) - {"pi"})] or [n for n in measured if measured[n] != T.constants[n][:2]])
CODATA = {"m_u": "atomic mass constant", "m_e": "electron mass", "m_p": "proton mass", "R_inf": "Rydberg constant", "G": "Newtonian constant of gravitation", "mu_0": "vacuum mag. permeability",
          "a_0": "Bohr radius", "mu_B": "Bohr magneton", "mu_N": "nuclear magneton", "gamma_e": "electron gyromag. ratio", "gamma_p": "proton gyromag. ratio", "xu_Cu": "Copper x unit", "xu_Mo": "Molybdenum x unit"}
try:
    from scipy.constants import physical_constants
except ImportError:
    physical_constants = None
for n, long in CODATA.items() if physical_constants else ():
    v, _, u = physical_constants[long]
    check((v, u) == tuple(float(x) for x in measured[n]), "scipy.constants differs:", n, v, u)

# the common cases, exact; and both ways
cases = lines("cases.txt")
named = set()
for a, b, f in cases:
    g = U.parse(a).factor(U.parse(b))
    check(repr(g) == f, a, "->", b, "is", g, "not", f)
    h = U.parse(b).factor(U.parse(a))
    check(g * h == 1, "not inverse:", a, b)
    named.add(a)
check(not set(T.rows) - named, "units without a case:", sorted(set(T.rows) - named))

# NIST SP 811: our factor rounds to the printed digits; one of at most five digits is exact
nist = lines("sp811.txt")
for a, b, printed in nist:
    ours, digits = U.parse(a).factor(U.parse(b)), printed.partition("e")[0]
    want, last = F(printed), F("1" + printed[len(digits):]) / 10 ** len(digits.partition(".")[2])
    if len(digits) <= 6 and ours.exact:
        check(ours.rational == want, "SP 811:", a, "->", b, ours, printed)
    else:
        check(abs(ours.approx() - want) <= last / 2, "SP 811:", a, "->", b, float(ours), printed)

# reading: the same unit however it is written
for texts, value, dimension in (
        ("m/s^2|m s^-2|m.s-2|m·s⁻²|meter/second**2|m / (s s)|metre per second^2|m/s/s", 1, "length/time^2"),
        ("kg.m2.s-2|kg*m^2/s^2|kg m²/s²|J|N m|N·m|N-m", 1, "length^2*mass/time^2"),
        ("km/h|km / hour|kilometer/h|3.6e3 m/h * 1/3.6", F(5, 18), "length/time"),
        ("1/2 ft|0.5 ft|.5 ft|ft/2|6 in|50e-2 ft", F(381, 2500), "length"),
        ("m^(1/2)|m^0.5|m^(2/4)", 1, "length^(1/2)"),
        ("J/kg/K|J/(kg K)|J/(kg*K)|J kg-1 K-1", 1, "length^2/(time^2*temperature)"),
        ("µm|μm|um|micrometer|1e-6m", F(1, 10 ** 6), "length"),
        ("mm2|mm^2|(mm)^2|1e-6 m2", F(1, 10 ** 6), "length^2"),
        ("cmH2O|98.0665 Pa", F(196133, 2000), "mass/(length*time^2)"),
        ("1|m/m|", 1, "number"),
        ("%|1/100", F(1, 100), "number"),
        ("hPa|mbar|100 Pa", 100, "mass/(length*time^2)"),
        ("m/s s|m", 1, "length"),
        ("mm3^2|mm6", F(1, 10 ** 18), "length^6")):
    for t in texts.split("|"):
        try:
            u = U.parse(t)
        except M.UnitError as e:
            check(t == "mm3^2" and "" or False, "not read:", repr(t), e)
            continue
        check(u.si == value and u.dimension_text() == dimension, "read wrongly:", repr(t), u.si, u.dimension_text())
for t, said in (("m/", "character 3"), ("m^", "exponent"), ("(m", "character 3"), ("m)", "character 2"), ("0 m", "zero"), ("m//s", "character 3"),
                ("m2.5", "character 4"), ("5..2 m", "character"), ("m^x", "exponent"), ("m^(1/0)", "exponent"), ("kmeter", "kmeter"), ("kilom", "kilom"),
                ("foo/s", "foo"), ("M", "M"), ("kkm", "kkm"), ("m -2", "character"), ("m, s", "character 2")):
    refused(lambda: U.parse(t), M.UnitError, said)

# writing
for t, expression, exponents, symbols in (
        ("kg m^2/s^2", "kg*m^2/s^2", "kg.m2.s-2", "kg*m^2/s^2"), ("joule per mole per kelvin", "joule/(mole*kelvin)", "joule.mole-1.kelvin-1", "J/(mol*K)"),
        ("1/s", "1/s", "s-1", "1/s"), ("3 ft", "3*ft", "3.ft", "3*ft"), ("2/s", "2/s", "2.s-1", "2/s"), ("m^(1/2)", "m^(1/2)", "m^(1/2)", "m^(1/2)"), ("cmH2O^2", "cmH2O^2", "cmH2O2", "cmH2O^2"),
        ("kilogram", "kilogram", "kilogram", "kg"), ("1", "1", "1", "1")):
    u = U.parse(t)
    check((u.text(), u.text("exponents"), u.text(symbols=True)) == (expression, exponents, symbols), "written:", t, u.text(), u.text("exponents"), u.text(symbols=True))
    check(U.parse(u.text()) == u and U.parse(u.text("exponents")) == u, "not read back:", t)
check(U.parse("m s") == U.parse("s m") and U.parse("m") != U.parse("cm") and U.parse("N m").same_size(U.parse("J")), "equality")

# different kinds
refused(lambda: U.parse("m").factor(U.parse("s")), M.Incompatible, "m (length)", "s (time)")
refused(lambda: U.parse("rpm").factor(U.parse("Hz")), M.Incompatible, "angle/time")
check(M.Units(equate={"A": {}}).parse("rpm").factor(U.parse("Hz")) == M.Factor(F(1, 30), 1, {"pi": 1}), "radians as numbers")
check(M.Units(equate={"S": {"A": 2}}).parse("sr").convertible(U.parse("rad^2")), "sr as rad^2")
W = M.Units({"beam": "W/sr"}, equate={"S": {"A": 2}})
check(W.parse("beam^2").convertible(U.parse("W^2/rad^4")), "a power of a unit with sr as rad^2")

# temperatures: points on a scale, and differences
for a, b, f, s in (("degC", "K", 1, F(5463, 20)), ("K", "degC", 1, F(-5463, 20)), ("degF", "degC", F(5, 9), F(-160, 9)), ("degC", "degF", F(9, 5), 32), ("degF", "K", F(5, 9), F(45967, 180)),
                   ("degR", "K", F(5, 9), 0), ("degF", "degR", 1, F(45967, 100)), ("reaumur", "degC", F(5, 4), 0), ("mK", "degC", F(1, 1000), F(-5463, 20)), ("degC", "millicelsius", 1000, 0)):
    A, B = U.parse(a), U.parse(b)
    check(A.conversion(B, True) == (f, s), a, "->", b, A.conversion(B, True))
    check(A.conversion(B, False) == (f, 0), "difference", a, "->", b)
    if s or a == "reaumur":
        refused(lambda: A.conversion(B), M.OffsetError, "difference")
check(U.parse("degR").conversion(U.parse("K")) == (F(5, 9), 0) and U.parse("degC").conversion(U.parse("celsius")) == (1, 0), "no question to ask")
for t in ("degC/m", "J/degC", "degC^2", "2 degC", "m degF"):
    k = t.replace("degC", "K").replace("degF", "K")
    refused(lambda: U.parse(t).conversion(U.parse(k)), M.OffsetError, "deg", "difference")
    refused(lambda: U.parse(t).conversion(U.parse(k), True), M.OffsetError)
    check(U.parse(t).conversion(U.parse(k), False)[1] == 0, "difference in", t)

# factors
check(M.Factor(8, 3) == 2 and M.Factor(4, 6) == M.Factor(2, 3) and hash(M.Factor(4, 6)) == hash(M.Factor(2, 3)), "roots")
check(float(M.Factor(2, 2)) == 2 ** .5 and float(M.Factor(1, 1, {"pi": 1})) == 3.141592653589793 and float(M.Factor(1, 1, {"pi": F(1, 2)})) == 1.772453850905516, "nearest doubles")
check(float(M.Factor(F(1, 10 ** 300), 3)) == 1e-100 and float(M.Factor(F(1, 3))) == 1 / 3, "small ones")
d = U.unit("dalton").si
check(not d.exact and d.rational is None and abs(d.uncertainty() / 3.1e-10 - 1) < .02 and (d / d).exact, "a measured one")
check(U.unit("hefnerkerze").si.uncertainty() is None and U.unit("foot").si.uncertainty() == 0, "an uncertainty nobody states")
refused(lambda: M.Factor(0))
check(float(U.parse("-1 degree").si) == -0.017453292519943295, "a negative factor")
refused(lambda: U.parse("-1 degree") ** F(1, 2))

# a language's names, and a user's units
L = M.Units({"cup": "1/2 imperial_pint", "m": "meter", "year": "year_365", "foot": "survey_foot"}, plain=False)
check(L.unit("cup").si == F(454609, 1600000000) and L.unit("foot").si == F(1200, 3937) and L.parse("km").si == 1000 and not L.is_unit("inch"), "a language's names")
check(L.unit("cup").base()[1].text() == "m^3", "a language's base units")
P = M.Units({"m": "meter", "s": "second"}, plain=False, prefixes={"k": 3, "kilo": 3}, prefixable={"m"})
check(P.parse("kilom").si == 1000 and not P.is_unit("ks") and not P.is_unit("mm"), "a language's prefixes")
V = M.Units()
smoot = V.define("smoot", "67 inch", symbols=("smt",))
check(V.parse("smt").factor(V.parse("ft")) == F(67, 12) and V.parse("smt") == smoot, "a user's unit")
V.define("widget", "base", symbols=("wd",), prefixes=True)
check(V.parse("kwd/h").dimension_text() == "widget/time" and V.parse("kilowidget").factor(V.parse("wd")) == 1000, "a user's kind of unit")
V.define("tenC", "2 K @ 10")
check(V.parse("tenC").conversion(V.parse("K"), True) == (2, 20), "a user's scale")
for text in ("celsius", "degree_celsius", "°C", "1 degC", "1000 millicelsius"):
    N = M.Units({"t": text, "k": "K", "f": "fahrenheit"}, plain=False)
    if text == "1000 millicelsius":
        refused(lambda: N.parse("t").si, M.UnitError, "zero of its own")
    else:
        check(N.parse("f").conversion(N.parse("t"), True) == (F(5, 9), F(-160, 9)) and N.parse("t").conversion(N.parse("k"), True)[1] == F(5463, 20), "another name of celsius:", text)
V.define("chill", "degF")
check(V.parse("chill").conversion(V.parse("degC"), True) == (F(5, 9), F(-160, 9)), "a user's name of fahrenheit")
refused(lambda: V.define("twoC", "2 degC"), M.UnitError, "zero of its own")
refused(lambda: V.define("foot", "2 m"), M.UnitError, "already")
refused(lambda: V.define("aa", "3 aa"), M.UnitError)
refused(lambda: V.define("bb", "3 zz"), M.UnknownUnit, "zz")
refused(lambda: V.remove("foot"), M.UnknownUnit)
V.remove("smoot")
check(not V.is_unit("smt") and not V.is_unit("aa") and not U.is_unit("widget"), "taken back")
refused(lambda: smoot.si, M.UnknownUnit, "smoot")
f, u = U.express(U.parse("J"), [U.parse(x) for x in ("cm", "g", "s")])
check(f == 10 ** 7 and u.text() == "cm^2*g/s^2", "in a system of units", f, u)
f, u = U.express(U.parse("W/m^2"), [U.parse(x) for x in ("ft", "lbf", "s")])
check(u.text() == "lbf/(ft*s)", "in a system of units", f, u)
refused(lambda: U.express(U.parse("A"), [U.parse("m"), U.parse("s")]), M.Incompatible, "A (current)")

for f in failures:
    print("FAILED", f)
print("%s: %d units, %d cases, %d factors of SP 811%s" % ("ok" if not failures else "%d failures" % len(failures), len(T.rows), len(cases), len(nist),
      ", CODATA 2022 as scipy.constants" if physical_constants else ""))
