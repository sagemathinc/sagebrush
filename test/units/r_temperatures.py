# Chains of 2 to 5 operations over temperatures and differences of temperatures in K, °C, °F and °R through R, beside exact
# fractions: each answer is the right one or a refusal in words, and a temperature is never moved by the zero of a scale it
# isn't on.  A value that was a temperature all along is never refused.  Run by test/rill-units.test.ts; prints "ok" and counts, or each failure.
import math
import os
import random
import re
import sys
from fractions import Fraction as F

if len(sys.argv) > 1:
    sys.path.insert(0, sys.argv[1])
import _rill

SCALES = {"K": (F(1), F(0)), "degC": (F(1), F(27315, 100)), "degF": (F(5, 9), F(45967, 100)), "degR": (F(5, 9), F(0))}
# (what a value may be converted by, times 1: each is a value with units, and what is left has none)
CANCEL = ["%s * set_units(2, m) / set_units(2, m)", "%s / set_units(4, s) * set_units(4, s)", "%s * set_units(100, \"%%\")",
          "set_units(1, J) * %s / set_units(1, J)"]
CHAINS = int(os.environ.get("CHAINS", 3000))


class Value:
    """x in a unit, which is `zeros` times a temperature: 1 a temperature, 0 a difference, None or another number neither."""

    def __init__(self, x, unit, zeros):
        self.x, self.unit, self.zeros = x, unit, zeros

    def to(self, unit):
        """The number in another unit, or None where no answer is right."""
        (f, s), (g, t) = SCALES[self.unit], SCALES[unit]
        if unit == self.unit:
            return self.x
        if self.zeros == 1:
            return (self.x + s) * f / g - t
        # (K and °R have one zero, so any value may go from one to the other)
        return self.x * f / g if self.zeros == 0 or not s and not t else None

    def size(self, unit):
        """The number in another unit of what is added: only a difference has one there."""
        return self.to(unit) if self.zeros == 0 or unit == self.unit or not SCALES[self.unit][1] and not SCALES[unit][1] else None


def number(r, low, high):
    return F(r.randint(low * 4, high * 4), 4)


def shown(x):
    return repr(float(x)) if x >= 0 else "(%r)" % float(x)


def chain(r):
    """(lines of R, the value or None, whether it was a temperature all along): None where a refusal alone is right."""
    lines, unit, always = ["library(units)"], r.choice(list(SCALES)), True

    def fresh(unit):
        x, name = number(r, 250, 350), "set_units(%s, %s)"
        if r.random() < .55:
            return name % (shown(x), unit), Value(x, unit, 1)
        y = number(r, 250, 350)
        if r.random() < .3:
            return "diff(set_units(c(%s, %s), %s))" % (shown(y), shown(x), unit), Value(x - y, unit, 0)
        return "(%s - %s)" % (name % (shown(x), unit), name % (shown(y), unit)), Value(x - y, unit, 0)

    text, value = fresh(unit)
    lines.append("x <- " + text)
    for _ in range(r.randint(2, 5)):
        what = r.choice(["add", "add", "less", "less", "from", "times", "over", "cancel", "root", "mean", "convert", "convert", "choose",
                         "sum", "minus", "ratio", "ratio"])
        x, z, u = value.x, value.zeros, value.unit
        if what in ("add", "less", "from", "mean", "choose", "sum"):
            text, other = fresh(u if r.random() < .6 else r.choice(list(SCALES)))
            if what in ("add", "sum"):
                y = other.size(u)
                zeros = None if z is None else 1 if z == other.zeros == 1 else z + other.zeros
                line, value = "x + " + text if what == "add" else "sum(x, %s)" % text, y is not None and Value(x + y, u, zeros)
            elif what == "less":
                y = other.size(u)
                line, value = "x - " + text, y is not None and Value(x - y, u, None if z is None else z - other.zeros)
            elif what == "from":
                y = value.size(other.unit)
                line, value = text + " - x", y is not None and Value(other.x - y, other.unit, None if z is None else other.zeros - z)
            else:
                y = other.to(u)
                both = z if z == other.zeros else None
                if what == "mean":
                    line, value = "mean(c(x, %s))" % text, y is not None and Value((x + y) / 2, u, both)
                else:
                    line, value = "sort(c(x, %s))[1]" % text, y is not None and Value(min(x, y), u, both)
        elif what in ("times", "over"):
            k = F(r.choice([1, 2, 3, 5, 6]), r.choice([1, 2, 4]))
            line = "x * " + shown(k) if what == "times" else "x / " + shown(k)
            value = Value(x * k if what == "times" else x / k, u, z)       # (a number times a temperature is one)
        elif what == "minus":
            line, value = "-x" if r.random() < .5 else "-1 * x", Value(-x, u, None if z is None else -z)
        elif what == "cancel":
            line, value = r.choice(CANCEL) % "x", Value(x, u, 0 if z == 0 else None)
        elif what == "ratio":
            # (two of x, y and z make a number without units, and that times the third is no temperature)
            (top, y), (other, w) = fresh(u), fresh(r.choice(list(SCALES)))
            way = r.randrange(4) if x else 0
            zeros = 0 if z == y.zeros == w.zeros == 0 else None
            if not y.x:
                continue
            if way == 0:
                line, value = "x / %s * %s" % (top, other), Value(x / y.x * w.x, w.unit, zeros)
            elif way == 1:
                line, value = "%s * (%s / x)" % (other, top), Value(y.x / x * w.x, w.unit, zeros)
            elif way == 2:
                line, value = "%s / x * x" % top, Value(y.x, u, 0 if z == y.zeros == 0 else None)
            else:
                line, value = "prod(set_units(set_units(x / %s, \"%%\"), 1)) * %s" % (top, other), Value(x / y.x * w.x, w.unit, zeros)
        elif what == "root":
            line, value = "sqrt(x * x)" if r.random() < .5 else "sqrt(mean(x^2))", Value(abs(x), u, 0 if z == 0 else None)
        else:
            to = r.choice(list(SCALES))
            y = value.to(to)
            line, value = "set_units(x, %s)" % to, y is not None and Value(y, to, z)
        lines.append("x <- " + line)
        if not value:
            return lines, None, False
        always = always and z == value.zeros == 1
    to = r.choice(list(SCALES))
    lines.append("x <- set_units(x, %s)" % to)
    y = value.to(to)
    return lines, None if y is None else Value(y, to, value.zeros), always


def main():
    r, failures, right, refused = random.Random(int(os.environ.get("SEED", 20260104))), [], [0, 0], [0, 0]
    chains = [chain(r) for _ in range(CHAINS)]
    outputs = _rill.run_cases([[i, "\n".join(lines) + "\ncat(sprintf(\"%.17g\", drop_units(x)), deparse_unit(x), \"\\n\")\n"]
                               for i, (lines, _, _) in enumerate(chains)])
    for (lines, value, always), out in zip(chains, outputs):
        said, error = out["stdout"], out["stderr"]
        m = re.fullmatch(r"(\S+) (\S+) \n", said)
        if m and not error:
            here = {"K": "K", "°C": "degC", "°F": "degF", "°R": "degR", "degC": "degC", "degF": "degF", "degR": "degR"}.get(m.group(2))
            if value is None or here != value.unit or not math.isclose(float(m.group(1)), value.x, rel_tol=1e-9, abs_tol=1e-8):
                failures.append("%s\n  gives %s, not %s" % ("\n".join(lines), said.strip(), value and "%s %s" % (float(value.x), value.unit)))
            else:
                right[value.zeros == 1] += 1
        elif not said and not always and re.match(r"Error: (one of these values, in |adding or subtracting temperatures on different scales)", error):
            refused[value is not None] += 1
        else:
            failures.append("%s\n  says %s" % ("\n".join(lines), said + error))
    for f in failures[:20]:
        print(f)
    print("%s: %d chains: %d temperatures and %d other values right, %d refused that have no answer, %d refused that have one"
          % ("%d FAILED" % len(failures) if failures else "ok", len(chains), right[1], right[0], refused[0], refused[1]))


main()
