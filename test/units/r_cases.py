# The common cases of units (cases.txt) through R: set_units(set_units(1, a), b) under UDUNITS-2's names and under its
# symbols, against the exact factor of the case; and the size of every name (r-names.txt).  Run by test/rill-units.test.ts; prints "ok" and counts, or each failure.
import json
import os
import re
import sys
from fractions import Fraction as F

HERE = os.path.dirname(os.path.abspath(__file__))
if len(sys.argv) > 1:
    sys.path.insert(0, sys.argv[1])
import _rill
import _units
from _rill.parts.units.names import NAMES, PREFIXES

U, T = _units.Units(), _units._table()
PI = F("3.14159265358979323846264338327950288419716939937510")
IDENTIFIER = re.compile(r"[^\W\d]\w*")

# the table's name of a unit -> UDUNITS-2's names, then its symbols
known = {}
for line in NAMES.split("\n"):
    if line and line[0] != "#":
        text, symbols, names = ([c.strip() for c in line.split("|")] + ["", ""])[:3]
        found = U.lookup(text) if IDENTIFIER.fullmatch(text) else None
        if found and not found[0]:
            row = known.setdefault(found[1], ([], []))
            row[0].extend(n.partition("/")[0] for n in names.split())
            row[1].extend(symbols.split())
PREFIX = {"deca": "deka"}


def renamed(text, way):
    """The text with UDUNITS-2's names (way 0) or symbols (way 1) for the table's, or None where it lacks one."""
    missing = []

    def one(m):
        prefix, key = U.lookup(m.group())
        names = known.get(key, ([], []))[way]
        prefix = PREFIX.get(prefix, prefix)
        if prefix and prefix not in PREFIXES.split() or not names or way and not all(c.isalnum() or c == "_" for c in names[0]):
            missing.append(m.group())
            return "?"
        if way and prefix:
            prefix = PREFIXES.split()[PREFIXES.split().index(prefix) + 1]
        return prefix + names[0]
    out = IDENTIFIER.sub(one, text)
    return None if missing else out


def exact(text):
    """The factor of a case: 1/180*pi, m_e^-1*m_u."""
    value = F(1)
    for term in text.split("*"):
        name, _, power = term.partition("^")
        base = PI if name == "pi" else F(T.constants[name][0]) if name in T.constants else F(name)
        value *= base ** int(power or 1)
    return value


cases, skipped, roots, scales = [], 0, 0, 0
with open(os.path.join(HERE, "cases.txt"), encoding="utf-8") as f:
    for line in f:
        if line.strip() and line[0] != "#":
            a, b, factor = line.rstrip("\n").split(" | ")
            ways = [(renamed(a, w), renamed(b, w)) for w in (0, 1)]
            ways = [(x, y) for x, y in ways if x and y]
            if ways and "/3)" in a + b:
                roots, ways = roots + 1, []         # (UDUNITS-2 has whole powers only)
            elif ways and any(U.parse(t).zero for t in (a, b)):
                scales, ways = scales + 1, []       # (a temperature, not a difference: r-programs.txt)
            else:
                skipped += not ways
            for x, y in ways:
                cases += [(x, y, exact(factor)), (y, x, 1 / exact(factor))]

program = "library(units)\n" + "".join(
    'cat(format(as.numeric(set_units(set_units(1, %s, mode = "standard"), %s, mode = "standard")), digits = 17), "\\n")\n'
    % tuple('"%s"' % t for t in (x, y)) for x, y, _ in cases)
result = _rill.run_cases([[0, program]])[0]
got = result["stdout"].split("\n")[:-1]
failures = [] if len(got) == len(cases) else ["%d answers to %d cases" % (len(got), len(cases)), result["stderr"][:2000]]
for (x, y, want), text in zip(cases, got):
    # (at most two roundings of a double, and the 17 digits)
    if abs(F(text.strip()) / want - 1) > F(5, 10 ** 16):
        failures.append("%s -> %s is %s, not %r" % (x, y, text.strip(), float(want)))

# every name and symbol of the database, its size to the digits the database has; ours are exact, and footcandle is 1 lm/ft^2
names = []
with open(os.path.join(HERE, "r-names.txt"), encoding="utf-8") as f:
    for line in f:
        if line[0] != "#":
            texts, size = line.rstrip("\n").split(" | ")
            names += [(n, F(size) * (100 if texts.startswith("footcandle") else 1)) for n in texts.split()]
program = "library(units)\n" + "".join(
    'cat(format(as.numeric(convert_to_base(as_units(%s) / set_units(1, rad))), digits = 17), "\\n")\n' % json.dumps(n, ensure_ascii=False)
    for n, _ in names)
result = _rill.run_cases([[0, program]])[0]
got = result["stdout"].split("\n")[:-1]
if len(got) != len(names):
    failures += ["%d answers to %d names" % (len(got), len(names)), result["stderr"][:2000]]
for (n, want), text in zip(names, got):
    if abs(F(text.strip()) / want - 1) > F(1, 10 ** 6):
        failures.append("%s is %s, not %r" % (n, text.strip(), float(want)))
print("\n".join(failures) or "ok: %d names, %d conversions; left out: %d cases without a name in UDUNITS-2, %d with a root, %d of temperatures"
      % (len(names), len(cases), skipped, roots, scales))
