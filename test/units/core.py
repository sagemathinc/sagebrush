# lib/_units, the exact core of units: its table, the common cases, NIST's printed factors, the reader, temperatures.
# Run by test/units.test.ts in Sagebrush and in CPython; prints "ok" and counts, or each failure.
import decimal  # noqa: F401  (CPython divides very long integers with it: its own, not lib's)
import math
import os
import random
import sys
import time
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
from _units.table import NOTES, SOURCES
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
hp_water 746.043|perm_0 5.72135e-11|perm_23 5.74525e-11|water_4C 999.972|water_60F 999.001|mercury_60F 13556.8|sidereal_year 365.256363004|tropical_year 365.242190402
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

# NIST SP 811: our factor rounds to the printed digits; one of at most five digits is exact, but for
# the British horsepower, 745.70 W there and 550 ft lbf/s in its law
nist = lines("sp811.txt")
for a, b, printed in nist:
    ours, digits = U.parse(a).factor(U.parse(b)), printed.partition("e")[0]
    want, last = F(printed), F("1" + printed[len(digits):]) / 10 ** len(digits.partition(".")[2])
    if len(digits) <= 6 and ours.exact and a != "horsepower_uk":
        check(ours.rational == want, "SP 811:", a, "->", b, ours, printed)
    else:
        check(abs(ours.approx() - want) <= last / 2, "SP 811:", a, "->", b, float(ours), printed)

check(not U.is_unit("hyl") and "petroleum" in U.note("barrel") and U.note("foot") == "" and set(NOTES) <= set(T.rows), "two sizes, no unit; what a name doesn't say")
used = {s.partition("n")[0] for r in T.rows.values() for s in r.source.split()} | {c[2] for c in T.constants.values() if c}
check({"C" if s[0] == "C" and s[1:].isdigit() else s for s in used} == set(SOURCES), "a source that no row names:", sorted(set(SOURCES) - used))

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
    for no in (0, 0.0, "", F(0)):
        check(A.conversion(B, no) == (f, 0) and A.conversion(B, not no) == (f, s), "a front end's own false and true", a, "->", b)
    if s or a == "reaumur":
        refused(lambda: A.conversion(B), M.OffsetError, "difference")
check(U.parse("degR").conversion(U.parse("K")) == (F(5, 9), 0) and U.parse("degC").conversion(U.parse("celsius")) == (1, 0), "no question to ask")
for t in ("degC/m", "J/degC", "degC^2", "2 degC", "m degF"):
    k = t.replace("degC", "K").replace("degF", "K")
    refused(lambda: U.parse(t).conversion(U.parse(k)), M.OffsetError, "deg", "difference")
    refused(lambda: U.parse(t).conversion(U.parse(k), True), M.OffsetError)
    check(U.parse(t).conversion(U.parse(k), False)[1] == 0, "difference in", t)

# factors
check([M.Factor(7 ** 5, 5).q, M.Factor(6 ** 7, 14)] == [7, M.Factor(6, 2)] and [M._without(72, 2), M._without(48, 2), M._without(45, 2)] == [(9, 3), (3, 4), (45, 0)] and list(M._primes(2 * 7 * 11, 7)) == [2, 7], "roots of any degree")
check(M.Factor(8, 3) == 2 and M.Factor(4, 6) == M.Factor(2, 3) and hash(M.Factor(4, 6)) == hash(M.Factor(2, 3)), "roots")
check(float(M.Factor(2, 2)) == 2 ** .5 and float(M.Factor(1, 1, {"pi": 1})) == 3.141592653589793 and float(M.Factor(1, 1, {"pi": F(1, 2)})) == 1.772453850905516, "nearest doubles")
check(float(M.Factor(F(1, 10 ** 300), 3)) == 1e-100 and float(M.Factor(F(1, 3))) == 1 / 3, "small ones")
d = U.unit("dalton").si
check(not d.exact and d.rational is None and abs(d.uncertainty() / 3.1e-10 - 1) < .02 and (d / d).exact, "a measured one")
check(U.unit("hefnerkerze").si.uncertainty() is None and U.unit("foot").si.uncertainty() == 0, "an uncertainty nobody states")
refused(lambda: M.Factor(0))
check(float(U.parse("-1 degree").si) == -0.017453292519943295, "a negative factor")
refused(lambda: U.parse("-1 degree") ** F(1, 2))


# numbers too large to compute, and ordinary decimal powers: kept as powers, so each of these is done at once
LIMIT = 5


def quick(f, *a):
    t = time.time()
    r = f(*a)
    check(time.time() - t < LIMIT, "took %.0f s:" % (time.time() - t), a)
    return r


for t, text in (("1e999999999 m", "10^999999999*m"), ("1e-999999999 m", "(1/10)^999999999*m"), ("2^1000000000 m", "2^1000000000*m"), ("(1/3)^1000000000 m", "(1/3)^1000000000*m"),
                ("1e" + "9" * 60 + " m", "10^" + "9" * 60 + "*m"), ("(2 m)^1000000000", "2^1000000000*m^1000000000"), ("-2^(-1000000001) m", "-1*(1/2)^1000000001*m"),
                ("((1000^1000)^1000)^1000 m", "1000^1000000000*m"), ("2^(1/1000000007) 3^(1/1000000009) m", "2^(1/1000000007)*3^(1/1000000009)*m"), ("6^1234567 / 10^1234567", "(3/5)^1234567")):
    # (kept as powers: nothing large is computed, and the text is read back)
    u = quick(U.parse, t)
    check(quick(u.text) == text and quick(U.parse, u.text()) == u and quick(U.parse, u.text("exponents")) == u and hash(U.parse(text)) == hash(u), "a large number:", t[:40], u.text()[:80])
    check(quick(lambda: (u / u).scale == 1 and (u * u / u ** 2).scale == 1), "a large number cancels", t[:40])
refused(lambda: quick(lambda: U.parse("2^2000000000 m").si.q), M.UnitError, "too large to write out")
refused(lambda: quick(lambda: U.parse("1e999999999 m").si.rational), M.UnitError, "415 MB")
quick(refused, lambda: U.parse("m^(1e999999999)"), M.UnitError, "too large")
for t, v in (("1e-999999999 m", 0.0), ("km^-1000000000", 0.0), ("2^(1/1000000007) 3^(1/1000000009)", 1.0000000017917594), ("ft^0.1234", .3048 ** .1234), ("lb^0.7567", .45359237 ** .7567), ("ft^0.333333", .3048 ** .333333),
             ("(ft^0.7567 lb^0.123456789 inch^-3.14159)^0.271828", (.3048 ** .7567 * .45359237 ** .123456789 * .0254 ** -3.14159) ** .271828)):
    check(math.isclose(quick(lambda: float(U.parse(t).si)), v, rel_tol=1e-15), "the float of", t, float(U.parse(t).si))
try:
    check(False, "a float for", quick(float, U.parse("km^1000000000").si))
except OverflowError:
    pass
check(quick(lambda: U.parse("ft^0.7567").factor(U.parse("inch^0.7567")) == M.Factor(12) ** F(7567, 10000)) and U.parse("ft") ** 0.7567 == U.parse("ft^0.7567") and U.parse("ft") ** 2.0 == U.parse("ft2"), "a decimal power")
check(quick(lambda: U.parse("foot^100000").factor(U.parse("meter^100000")).q) == F(381, 1250) ** 100000, "100000 feet of dimension")
for e in (float("inf"), float("nan")):
    refused(lambda: U.parse("m") ** e, M.UnitError, "exponent")
quick(refused, lambda: M.Units().define("hot", "K @ 1e999999999"), M.UnitError, "too large")
quick(refused, lambda: U.parse("10^(10^9) m"), M.UnitError, "exponent")
quick(refused, lambda: U.parse("m" + "1" * 5000 + "x"), M.UnitError)
check(quick(U.parse, "m^1000000000").dimension == {"L": 10 ** 9} and U.parse("m^1000000000").si == 1, "a large power of a base unit")
check(quick(U.parse, "m^(1/1000000007)").si == 1 and U.parse("m^(1/1000000007)").dimension == {"L": F(1, 1000000007)}, "a large root of a base unit")
for p in (1000000007, 10 ** 18 + 9, 10 ** 4000 + 1):
    r = quick(M.Factor, 2, p)
    check((r.q, r.n) == (2, p) and quick(pow, r, p) == 2 and quick(float, r) == (1.0000000006931472 if p == 1000000007 else 1.0), "a large root of 2", p)
check(quick(M.Factor, 3 ** 100, 10 ** 11) == M.Factor(3, 10 ** 9) and M.Factor(F(2 ** 30, 3 ** 30), 45) == M.Factor(F(4, 9), 3), "a power under a large root")
big = quick(M.Factor, 7 ** 99991 * 3, 99991)
check((big.q, big.n) == (7 ** 99991 * 3, 99991) and quick(M.Factor, 7 ** 99991, 99991) == 7, "a large prime root")
check(quick(lambda: U.parse("1e100000 m").si) == 10 ** 100000, "100000 digits are no large number")
check(quick(lambda: U.parse("2^300000000 m").si.q) == F(1 << 300000000), "nor are 90 million")
check(quick(float, M.Factor(1, 1, {"pi": 100})) == 5.187848314319613e+49 and quick(float, M.Factor(1, 1, {"pi": -10 ** 9})) == 0.0, "powers of pi")
try:
    check(False, "a float for", quick(float, M.Factor(1, 1, {"pi": 10 ** 9})))
except OverflowError:
    pass
quick(refused, lambda: M.Factor(1, 1, {"pi": 10 ** 9}).approx(), M.UnitError, "too large")
for q, n, c in ((F(2), 2, {}), (F(10 ** 40 + 1, 7), 5, {"pi": F(3, 7)}), (F(3, 10 ** 60), 1, {"m_u": -2, "pi": F(-1, 3)}), (F(1), 1, {"G": F(1, 2)})):
    # (the number to the power that makes it rational, but for pi's own digits)
    f = M.Factor(q, n, c)
    m, want = 42 * n, q ** 42
    for k, e in c.items():
        want *= (F(M._pi(400), 1 << 400) if k == "pi" else T.constants[k][0]) ** int(e * m)
    check(abs(f.approx(120) ** m / want - 1) < F(m, 2 ** 119), "digits of", f)

# random products, quotients and powers against the exponents of the primes and decimal's 60 digits; signs
decimal.getcontext().prec = 60
rnd = random.Random(26960)
for _ in range(1500):
    f, sign, e = M.Factor(), 1, dict.fromkeys((2, 3, 5, 7, 127), F(0))
    for _ in range(rnd.randrange(1, 5)):
        a, b = (rnd.choice((2, 3, 5, 7, 381, 1250)) ** rnd.randrange(4) for _ in "ab")
        r, divide = rnd.choice((1, 1, 2, -1, -3, F(1, 2), F(-2, 3), F(7567, 10000))), rnd.random() < .3
        s = rnd.choice((1, -1)) if r in (1, -1, 2, -3) else 1
        g = M.Factor(F(s * a, b)) ** r
        f = f / g if divide else f * g
        sign *= s if r % 2 else 1
        for p in e:
            for x, d in ((a, 1), (b, -1)):
                while x % p == 0:
                    x //= p
                    e[p] += -d * r if divide else d * r
    n = math.lcm(*(x.denominator for x in e.values()))
    want, again = decimal.Decimal(sign), M.Factor(sign)
    for p in rnd.sample(sorted(e), len(e)):
        want *= decimal.Decimal(p) ** (decimal.Decimal(e[p].numerator) / e[p].denominator)
        again = again * M.Factor(p) ** e[p]
    check(f.n == n and f == again and hash(f) == hash(again) and f != again * 2 and f != again * -1 and abs(float(f) / float(want) - 1) < 3e-16, "a random factor:", f, again, float(want))
    if n < 100:
        check(f.q == sign * math.prod(F(p) ** int(x * n) for p, x in e.items()), "its q:", f)
        check(M.Factor(f.q, n) == f, "from its parts:", f)
    check(U.parse(repr(f)).scale == f, "read back:", f)
check(hash(M.Factor(F(-7, 3))) == hash(F(-7, 3)) and hash(M.Factor(2 ** 61 - 1)) == hash(2 ** 61 - 1) and hash(M.Factor(F(1, 2 ** 61 - 1))) == hash(F(1, 2 ** 61 - 1)) and hash(M.Factor(-1)) == hash(-1), "hashes of whole numbers and fractions")
check(M.Factor(-2) * M.Factor(2, 2) == M.Factor(8, 2) * -1 and float(M.Factor(-2) * M.Factor(2, 2)) == -8 ** .5 and U.parse("-1 ft^(1/2)").factor(U.parse("m^(1/2)")) == M.Factor(F(381, 1250), 2) * -1, "a negative number beside a root")

# every unit under each of its names and symbols, with every prefix it takes, to eight powers, in every format: read back
# as itself; and products of several units with a number.  (All of it in CPython, 130000 texts in 14 seconds; Sagebrush is
# slower and gets every name with two of the powers.)
POWERS, FULL = (1, 2, 3, -1, -2, F(1, 2), F(-3, 2), 10), len(sys.argv) > 1
FORMATS = [(style, symbols) for style in ("expression", "exponents") for symbols in (False, True)]


def back(V, u, seen={}):
    """u's texts are read by V as u"""
    for f in FORMATS:
        t = u.text(*f)
        try:
            if (V, t) not in seen:
                seen[V, t] = V.parse(t)
            check(seen[V, t] == u, "written as another unit:", u, f, t, seen[V, t])
        except M.UnitError as x:
            check(False, "not read back:", u, f, t, x)


asked, every = 0, []
for name, row in T.rows.items():
    for words, prefixes in (((name,) + row.aliases, T.prefixes), (row.symbols, T.prefix_symbols)):
        for w in [p + n for n in words for p in ([""] + list(prefixes) if row.prefixes else [""])]:
            if w != "dB":
                u = U.unit(w)
                every.append(w)
                for e in POWERS if FULL else POWERS[len(every) % 4::4]:
                    back(U, u ** e)
                    asked += len(FORMATS)
check(set(meaning) <= set(every) and asked > (130000 if FULL else 32000), "every name was asked:", asked)
for _ in range(3000 if FULL else 500):
    u = U.parse(rnd.choice(("", "", "3", "1/7", "-2/3", "1e40", "pi", "2^(1/3)", "1/pi", "3 pi^2")))
    for w in rnd.sample(every, rnd.randrange(1, 4)):
        u = u * U.unit(w) ** rnd.choice((1, 1, 2, 3, -1, -2, F(1, 2)))
    back(U, u)
    back(U, u * M.Factor(1, 1, {rnd.choice([k for k in T.constants if k != "pi"]): rnd.choice((1, 2, -1, F(1, 2)))}))
check([U.parse("degree^2").text("exponents", True), U.parse("percent^3 m^2").text("exponents", True), U.parse("℃^2").text("exponents")] == ["°^2", "%^3.m2", "℃^2"], "a power of a sign")
check((U.parse("m") * M.Factor(1, 1, {"G": 1})).text() == "@G*m" and U.parse("@m_u kg").same_size(U.unit("dalton")), "a measured constant is no unit")
refused(lambda: U.parse("@foot m"), M.UnitError, "character 1")
for t, symbols in (("dekameter", "dam"), ("decameter", "dam"), ("millicelsius", "millidegree_celsius"), ("gigabarn", "gigabarn"), ("micrometer", "µm"), ("celsius", "°C"), ("kilogram", "kg")):
    check(U.parse(t).text(symbols=True) == symbols, "the symbol of", t, U.parse(t).text(symbols=True))
check(U.parse("dekameter") == U.parse("decameter") and not U.is_unit("dB") and U.unit("decibyte").si == F(1, 10) * U.unit("byte").si, "deka is deca; dB is no tenth of a byte")
check(U.parse("10² m").si == 100 and U.parse("m²").si == 1, "10² is 100")
for t in ("²", "m^²", "½ m", "m^(²)", "1e² m"):
    refused(lambda: U.parse(t), M.UnitError)

# a language's names, and a user's units
L = M.Units({"cup": "1/2 imperial_pint", "m": "meter", "year": "year_365", "foot": "survey_foot"}, plain=False)
check(L.unit("cup").si == F(454609, 1600000000) and L.unit("foot").si == F(1200, 3937) and L.parse("km").si == 1000 and not L.is_unit("inch"), "a language's names")
check(L.unit("cup").base()[1].text() == "m^3", "a language's base units")
P = M.Units({"m": "meter", "s": "second"}, plain=False, prefixes={"k": 3, "kilo": 3}, prefixable={"m"})
check(P.parse("kilom").si == 1000 and not P.is_unit("ks") and not P.is_unit("mm"), "a language's prefixes")
Q = M.Units(prefixes={"k": 3, "kilo": 3, "u": -6, "myria": 4})
check([Q.parse(t).text(symbols=True) for t in ("kilom", "um", "umeter", "myriam")] == ["km", "um", "um", "myriam"] and Q.parse("kmeter") == Q.parse("kilom"), "the symbols of a language's prefixes")
A = M.Units(prefixes="all")
check(all(A.parse(A.unit(p + n).text(symbols=True)) == A.unit(p + n) for n in ("barn", "celsius", "day", "foot", "inch", "minute", "year_julian") for p in T.prefixes), "a prefix on every unit, read back")
kilo = M.Units(prefixes={"k": 3})
for f in (lambda: kilo.parse("km") * U.parse("km"), lambda: U.parse("km/s") / kilo.parse("km")):
    refused(f, M.UnitError, "the prefix k", "is not one of this set of units")
check(kilo.parse("km") != U.parse("km") and kilo.parse("km").factor(U.parse("km")) == 1 and (kilo.parse("km") * U.parse("s")).si == 1000, "a prefix of another set of units")
# names and symbols with another meaning in a language: never written for the unit that has them in the table
N = M.Units({"coulomb": "coulomb", "C": "celsius", "meter": "foot", "q": "3 joule", "q2": "5 joule", "min": "1/60 degree"}, plain=False)
for t, text, symbols in (("coulomb", "coulomb", "coulomb"), ("coulomb^2/C", "coulomb2.C-1", "coulomb2.°C-1"), ("q^2", "q^2", "q^2"), ("q^3 q2^2", "q3.q2^2", "q3.q2^2"), ("meter^2", "meter2", "ft2")):
    u = N.parse(t)
    check((u.text("exponents"), u.text("exponents", True)) == (text, symbols), "in a language of its own:", t, u.text("exponents"), u.text("exponents", True))
    check(all(N.parse(u.text(style)) == u for style in ("expression", "exponents")), "not read back in a language of its own:", t)
for u, text, symbols in ((N.parse("meter").base()[1], "metre", "m"), (N.parse("C^2") * U.parse("C min"), "C^2*coulomb*minute", "°C^2*coulomb*minute"),
                         (N.parse("q") * M.Units({"q": "joule"}, plain=False).parse("q"), "q*joule", "q*J"), (M.Units({"C": "celsius"}).parse("coulomb"), "coulomb", "coulomb"),
                         (U.parse("s") * M.Units({"m2": "meter"}).parse("m2"), "s*meter", "s*m")):
    check((u.text(), u.text(symbols=True)) == (text, symbols), "a unit of another set of units:", u.text(), u.text(symbols=True), text)
B = M.Units({"b": "barn"})
check([B.parse(t).text(symbols=True) for t in ("Gb", "gigabarn", "kb")] == ["Gb", "gigabarn", "kb"], "a prefix with a name of the language's")
V = M.Units()
smoot = V.define("smoot", "67 inch", symbols=("smt",))
check(V.parse("smt").factor(V.parse("ft")) == F(67, 12) and V.parse("smt") == smoot, "a user's unit")
V.define("widget", "base", symbols=("wd",), prefixes=True)
check(V.parse("kwd/h").dimension_text() == "widget/time" and V.parse("kilowidget").factor(V.parse("wd")) == 1000, "a user's kind of unit")
V.define("pace", "2 smoot")
V.define("crate", "12 widget")
V.remove("smoot")
V.remove("widget")
check(V.parse("pace").si == 2 * 67 * F(127, 5000) and V.parse("crate").dimension_text() == "widget", "a unit keeps its size when the one it came from is removed")
V.define("smoot", "70 inch", symbols=("smt",))
V.define("widget", "3 m")
check(V.parse("pace").factor(V.parse("inch")) == 134 and V.parse("smoot").factor(V.parse("inch")) == 70 and smoot.factor(V.parse("inch")) == 70, "... and when that is defined anew")
refused(lambda: V.parse("crate").factor(V.parse("widget")), M.Incompatible, "crate (widget)", "widget (length)")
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
refused(lambda: V.define("ell2x", "2 m", symbols=("m",)), M.UnitError, "m is already")
refused(lambda: V.define("ell2x", "2 m", symbols=("yyy", "yyy2", "ft")), M.UnitError, "ft is already")
refused(lambda: V.define("m2", "2 m"), M.UnitError, "m^2")
for name in ("per", "Per", "pi", "", "2x", "a b", "x-1", "x²", "a/b", " x", "@", "1"):
    refused(lambda: V.define(name, "2 m"), M.UnitError, "cannot name a unit" if name != "a b" else "")
    refused(lambda: V.define("fine", "2 m", symbols=(name,)), M.UnitError)
check(not V.is_unit("fine") and not V.is_unit("yyy") and not V.is_unit("ell2x") and V.parse("m") == U.parse("m"), "nothing is left of a refused definition")
for zero in ("1/0", "bad", "", "1e5000000000"):
    refused(lambda: V.define("cold", "K @ " + zero), M.UnitError)
V.define("gradient", "degC/m")
V.define("slope", "gradient")
for t in ("gradient", "slope", "degC/m"):
    check(V.parse(t).conversion(V.parse("K/m"), False) == (1, 0) and V.parse(t).zero is None, "a difference in", t)
    refused(lambda: V.parse(t).conversion(V.parse("K/m"), True), M.OffsetError, "difference")
    refused(lambda: V.parse(t).conversion(V.parse("K/m")), M.OffsetError, "difference")
refused(lambda: V.define("warm", "degC/m @ 3"), M.UnitError, "zero of its own")
W1, W2, W3 = M.Units(), M.Units(), M.Units()
a, b, c = W1.define("pace", "2 ft"), W2.define("pace", "3 ft"), W3.define("pace", "24 inch")
check(a != b and a == c and hash(a) == hash(c) and a.factor(b) == F(2, 3) and (a / c).scale == 1 and W1.parse("m") == W2.parse("m") and (W1.parse("m") / W2.parse("s")).si == 1, "one name in two sets of units")
refused(lambda: a / b, M.UnitError, "pace is not the same one")
refused(lambda: W1.parse("m") * U.parse("m") * V.parse("gradient"), M.UnitError, "gradient is not the same one")
refused(lambda: V.define("aa", "3 aa"), M.UnitError)
refused(lambda: V.define("bb", "3 zz"), M.UnknownUnit, "zz")
refused(lambda: V.remove("foot"), M.UnknownUnit)
V.remove("smoot")
check(not V.is_unit("smt") and not V.is_unit("aa") and not U.is_unit("widget"), "taken back")
refused(lambda: smoot.si, M.UnknownUnit, "smoot")
zap = V.define("zap", "2 m", prefixes=True)
check(zap.si == 2 and V.parse("kilozap").si == 2000, "a prefix before a user's unit")
V.remove("zap")
refused(lambda: zap.si, M.UnknownUnit, "zap")
V.define("steep", "degC/m", prefixes=True)
check(V.parse("kilosteep").factor(V.parse("K/m")) == 1000 and V.parse("kilosteep").zero is None, "a prefix before a compound unit")
f, u = U.express(U.parse("J"), [U.parse(x) for x in ("cm", "g", "s")])
check(f == 10 ** 7 and u.text() == "cm^2*g/s^2", "in a system of units", f, u)
f, u = U.express(U.parse("W/m^2"), [U.parse(x) for x in ("ft", "lbf", "s")])
check(u.text() == "lbf/(ft*s)", "in a system of units", f, u)
refused(lambda: U.express(U.parse("A"), [U.parse("m"), U.parse("s")]), M.Incompatible, "A (current)")

for f in failures:
    print("FAILED", f)
print("%s: %d units, %d cases, %d factors of SP 811%s" % ("ok" if not failures else "%d failures" % len(failures), len(T.rows), len(cases), len(nist),
      ", CODATA 2022 as scipy.constants" if physical_constants else ""))
