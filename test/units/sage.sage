# The common cases (cases.txt) by Sage mode's own .convert(), under Sage's names; and every one of its units.
# Run by test/units.test.ts with the path of cases.txt; prints "ok" and counts, or each failure.
import sys
from fractions import Fraction
import _sage_units as S
from _units import Units
from sage.symbolic.units import convert, is_unit, str_to_unit

T, C = Units(), S._units()
kinds, every = S._tables()
prefixes = {n: d for n, d in kinds["si_prefixes"].items()}
sage_name = {}
for n in every:
    k = C.lookup(n)[1]
    if every[n] not in prefixes.values() and not k.startswith("="):
        sage_name.setdefault(k, n)

def in_sage(u):
    """a core unit written with the table's names, as an expression in Sage's units; None if Sage lacks one of them"""
    e = SR(1) if u.scale == 1 else S._number(u.scale)
    for shown, (prefix, name), x in u.items:
        if name not in sage_name or prefix and prefix not in prefixes or name in ("degree_celsius", "degree_fahrenheit"):
            return None
        e = e*(str_to_unit(prefix) if prefix else 1)^QQ(x)*str_to_unit(sage_name[name])^QQ(x)
    return e

def same(e, f):
    """equal; where a measured constant is in them, to a double's precision"""
    d = e - f
    if d.is_trivial_zero():
        return True
    q = (e/f).simplify()
    return "." in str(q) and q.is_numeric() and abs(float(q) - 1) < 1e-15

failures, ran, skipped, back_again = [], 0, 0, 0
with open(sys.argv[1]) as f:
    cases = [l.split(" | ") for l in f.read().split("\n") if l and l[0] != "#"]
for a, b, factor in cases:
    ua, ub = T.parse(a), T.parse(b)
    ea, eb = in_sage(ua), in_sage(ub)
    if ea is None or eb is None:
        skipped += 1
        continue
    ran += 1
    F = ua.factor(ub)
    want = S._number(F)
    got = (ea.convert(eb)/eb).simplify() if not eb.is_numeric() else ea.convert()/eb
    if not (same(got, want) and F.exact == ("." not in str(got))):
        failures.append("%s -> %s: %s, not %s" % (a, b, got, factor))

# every unit: its own size, and there and back
for kind in kinds:
    for n in kinds[kind]:
        u = getattr(getattr(units, kind), n)
        if kind == "temperature":
            if abs(float((20*u).convert().convert(u)/u) - 20) > 1e-12:
                failures.append("20 %s there and back: %s" % (n, (20*u).convert().convert(u)))
            back_again += 1
            continue
        size = u.convert()
        F, base = C.unit(n).base()
        if not same(size, S._number(F)*S._base(C.unit(n))):
            failures.append("%s.%s: %s" % (kind, n, size))
        back = size.convert(u)
        back_again += 1
        if not (same(back, u) if "." in str(size) else (back - u).is_trivial_zero()):
            failures.append("%s.%s there and back: %s" % (kind, n, back))

# .n() keeps a whole exponent; meter^2.0 is meter^2 again
f2 = (pi*units.length.foot^2).n()
v = (pi*units.length.foot/units.time.second^2).convert(units.length.meter/units.time.second^2).n()
for got, want in ((f2, "3.14159265358979*foot^2"), (f2.convert(), "0.291863507960159*meter^2"), (v, "0.957557440814169*meter/second^2"), (v.convert(units.length.foot/units.time.second^2), "3.14159265358979*(foot/second^2)"),
                  ((f2/units.time.second^4).n().convert(units.length.inch^2/units.time.second^4), "452.389342116930*(inch^2/second^4)"), ((2*units.length.foot^2.0).convert(units.length.inch^2), "288.000000000000*inch^2"), ((units.length.foot^0.5).convert(units.length.meter^0.5)*2, "1.10417389934738*meter^0.500000000000000"), (((units.length.foot + units.time.second)^2.0).convert(), "(0.304800000000000*meter + 1.00000000000000*second)^2.00000000000000")):
    if str(got) != want:
        failures.append("after .n(): %s, not %s" % (got, want))

# large powers and roots: each at once, but for the digits of (381/1250)^100000
import time
foot, meter = units.length.foot, units.length.meter
t = time.time()
if str((meter^100000).convert()) != "meter^100000" or str((meter^100000).convert(meter^100000)) != "meter^100000" or str((units.length.inch^20000).convert(foot^20000)/foot^20000) != str(SR(1/12^20000)):
    failures.append("meter^100000")
if str((foot^(1/(10^12 + 39))).convert(meter^(1/(10^12 + 39)))) != "(381/1250)^(1/1000000000039)*meter^(1/1000000000039)":
    failures.append("foot^(1/(10^12 + 39)): %s" % (foot^(1/(10^12 + 39))).convert(meter^(1/(10^12 + 39))))
if time.time() - t > 10:
    failures.append("large powers and roots took %.0f s" % (time.time() - t))
if not ((foot^100000).convert(meter^100000)/meter^100000 - (381/1250)^100000).is_trivial_zero():
    failures.append("foot^100000")

for f in failures:
    print("FAILED", f)
print("%s: %d units, %d there and back, %d cases, %d with a unit Sage lacks" % ("ok" if not failures else "%d failures" % len(failures), len(every), back_again, ran, skipped))
