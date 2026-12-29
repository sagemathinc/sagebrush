"""MATLAB's units (lib/_matlab_fn/symbolic_units.py) against the common cases, cases.txt: every pair both of whose units
MATLAB has a name for goes through symunit, unitConvert and separateUnits, under each of the names.  Run by
test/matlab-fn-units.test.ts in Sagebrush; prints ok and how many, or what differs."""
import os
import sys
from fractions import Fraction as F

import _matlab as m
import _units

HERE = os.path.dirname(os.path.abspath(__file__))
call = lambda name, *args, out=1: m._B[name].call(out, list(args))
C = m.Char
u = call("symunit")
import _matlab_fn.symbolic_units as S  # noqa: E402

failed = []


def check(ok, *what):
    if not ok:
        failed.append(" ".join(str(w) for w in what))


# the table's name of a unit -> MATLAB's names of it
NAMES = {}
for name, definition in S.names().definitions.items():
    NAMES.setdefault(definition, []).append(name)
LETTER = {"micro": "u", **{w: p for w, p in S.PREFIX_NAMES.items()}}
U = _units.Units()


def spelled(text, k):
    """the units of a case under MATLAB's names, the k-th of each where there are several; None if one has none"""
    v = U.parse(text)
    out = []
    for _, (prefix, name), e in v.items:
        if name == "kilogram":      # (the table's base unit; MATLAB's is g with a prefix)
            prefix, name = "kilo", "gram"
        names = NAMES.get(name)
        if names is None or prefix and (prefix not in LETTER or names[k % len(names)] not in S.names()._prefixable):
            return None, 0
        out.append("%s%s^(%s)" % (LETTER[prefix] if prefix else "", names[k % len(names)], e))
    if v.scale.rational is None:
        return None, 0
    return "*".join(out), v.scale.rational


def value(text):
    """the factor of a case: (Fraction or None if it has pi, a root or a measured constant, a value good to 40 digits)"""
    f = _units.Factor()
    for p in text.replace("*(", "\n(").replace("*", "\n").split("\n"):
        base, _, e = p.partition("^")
        root = 1
        if base[:1] == "(":
            base, e, root = base.strip("()"), "1", int(e.strip("()").split("/")[1])
        e = F(e.strip("()") or 1)
        if base[:1].isdigit() or base[:1] == "-":
            f = f * _units.Factor(F(base), root)
        else:
            f = f * _units.Factor(1, 1, {base: e})
    return f.rational, f.approx(140)


pairs = 0
for line in open(os.path.join(HERE, "cases.txt"), encoding="utf-8"):
    if line[:1] == "#" or not line.strip():
        continue
    a, b, f = [c.strip() for c in line.split("|")]
    seen = set()
    for k in range(3):
        (x, p), (y, q) = spelled(a, k), spelled(b, k)
        if x is None or y is None:
            continue
        if (x, y) in seen:
            continue
        seen.add((x, y))
        pairs += 1
        exact, near = value(f)
        # (the case's own numbers: 1/100 liter/km)
        exact, near = None if exact is None else exact * q / p, near * q / p
        got = call("unitConvert", call("symunit", C(x)), call("symunit", C(y)) if y else 1.0)
        data, units = call("separateUnits", got, out=2)
        if y:
            check(call("isequal", units, call("symunit", C(y))) is True, "units:", a, b, got.texts(), "not", y)
        e = data.a[0]
        if exact is not None:
            check(data.texts()[0] == str(exact), a, "->", b, "as", x, "->", y, "is", data.texts()[0], "not", exact)
        else:
            g = call("vpa", data, 30.0).a[0]
            check(abs(F(str(g)) - near) <= abs(near) * F(1, 10 ** 28), a, "->", b, "as", x, "->", y, "is", g, "not", float(near))
        check(call("unitConversionFactor", C(x), C(y)).texts() == data.texts() if y else True, "unitConversionFactor:", x, y)

# the size of every unit against matlab_sizes.txt, which was written by hand, not made from lib/_units
sizes = {}
for line in open(os.path.join(HERE, "matlab_sizes.txt"), encoding="utf-8"):
    if line[:1] != "#":
        name, si, size = [c.strip() for c in line.split("|")]
        sizes[name] = size
        head = size.partition("e")[0]
        half = F("1e" + (size.partition("e")[2] or "0")) / 10 ** len(head.partition(".")[2])
        data = call("separateUnits", call("unitConvert", call("symunit", C(name)), 1.0 if si == "1" else call("symunit", C(si))))
        got = F(str(call("vpa", data, 30.0).a[0]))
        # (a round size is exact; another is good to its last digit, a measured one to CODATA's uncertainty)
        exact = len(head.replace(".", "")) <= 5 or name in ("au", "ft", "mi", "lbm", "gal", "c_0")
        check(abs(got - F(size)) <= (F(size) / 10 ** 25 if exact and name != "G_c" else half), name, "in", si, "is", float(got), "not", size)
check(sorted(sizes) == sorted(S.names().definitions), "units without a size:", sorted(set(sizes) ^ set(S.names().definitions)))

# temperatures: points on the scales with a zero of their own, and differences
P = [("Celsius", "K", 0, "5463/20"), ("Celsius", "Fahrenheit", 100, "212"), ("Fahrenheit", "Celsius", -40, "-40"), ("K", "Celsius", 0, "-5463/20"), ("Fahrenheit", "K", 32, "5463/20"),
     ("Reaumur", "Celsius", 80, "100"), ("Rankine", "K", 9, "5"), ("mCelsius", "K", 1000, "5483/20"), ("Fahrenheit", "Rankine", 0, "45967/100")]
D = [("Celsius", "K", 1, "1"), ("Celsius", "Fahrenheit", 5, "9"), ("Fahrenheit", "K", 9, "5"), ("Reaumur", "K", 4, "5"), ("K", "Rankine", 5, "9")]
for rows, mode in ((P, "absolute"), (D, "difference")):
    for a, b, x, y in rows:
        c = m.Cell([float(x), call("symunit", C(a))], (1, 2))
        r = call("unitConvert", c, call("symunit", C(b)), C("Temperature"), C(mode))
        check(r.texts() == ["[%s]" % b if y == "1" else "%s*[%s]" % ("(%s)" % y if "/" in y and y[0] != "-" else y if "/" not in y else "-(%s)" % y[1:], b)], a, b, x, mode, r.texts())
# (another name of a scale keeps its zero: part A's repair of a name for celsius)
call("newUnit", C("chill"), call("symunit", C("Fahrenheit")))
r = call("unitConvert", m._B["mtimes"].call(1, [50.0, call("symunit", C("chill"))]), call("symunit", C("Celsius")), C("Temperature"), C("absolute"))
check(r.texts() == ["10*[Celsius]"], "chill", r.texts())
call("removeUnit", call("symunit", C("chill")))

if failed:
    print("\n".join(failed[:40]))
    sys.exit("%d failed" % len(failed))
print("ok: %d units, %d pairs of the common cases, %d temperatures" % (len(S.names().definitions), pairs, len(P) + len(D) + 1))
