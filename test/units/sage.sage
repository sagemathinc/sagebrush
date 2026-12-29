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

failures, ran, skipped = [], 0, 0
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
            continue
        size = u.convert()
        F, base = C.unit(n).base()
        if not same(size, S._number(F)*S._base(C.unit(n))):
            failures.append("%s.%s: %s" % (kind, n, size))
        if size.is_numeric() or "." in str(size):
            continue
        back = size.convert(u)
        if not (back - u).is_trivial_zero():
            failures.append("%s.%s there and back: %s" % (kind, n, back))

# what .n() makes of a power: meter^2.00000000000000
f2 = (pi*units.length.foot^2).n()
if str(f2.convert()) != "0.291863507960159*meter^2" or str((f2/units.time.second^4).n().convert(units.length.inch^2/units.time.second^4)) != "452.389342116930*(inch^2/second^4)":
    failures.append("after .n(): %s, %s" % (f2.convert(), (f2/units.time.second^4).n().convert(units.length.inch^2/units.time.second^4)))

for f in failures:
    print("FAILED", f)
print("%s: %d units, %d cases, %d with a unit Sage lacks" % ("ok" if not failures else "%d failures" % len(failures), len(every), ran, skipped))
