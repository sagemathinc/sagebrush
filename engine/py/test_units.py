"""Units of measurement (design/units.md) in the CPython package: sage_all's units and .convert(), the common cases of
all front ends, and that the table is only read at the first conversion.

    python engine/py/test_units.py
"""
import os
import pickle
import subprocess
import sys
from copy import deepcopy

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CASES = os.path.join(ROOT, "test", "units")

from sagebrush.sage import *  # noqa: E402,F401,F403
from sagebrush.sage import QQ, sage_eval, solve, sqrt, units, var  # noqa: E402

assert "_units" not in sys.modules, "the table of units is loaded at the package's start"

u = units
second, foot, meter, joule = u.time.second, u.length.foot, u.length.meter, u.energy.joule
C, F = u.temperature.celsius, u.temperature.fahrenheit
x = var("x")
kWh = 1000 * u.power.watt * u.time.hour


def refused(f):
    try:
        return repr(f())
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


failures = 0
for got, want in (
        (u.length.meter, "meter"),
        (type(meter), "<class 'sage.symbolic.units.UnitExpression'>"),
        (foot.convert(), "381/1250*meter"),
        ((foot ** 3).convert(u.area.acre * u.length.inch), "1/3630*(acre*inch)"),
        ((QQ(1) / 3 * foot).convert(), "127/1250*meter"),
        (kWh.convert(joule), "3600000*joule"),
        ((68 * F).convert(C), "20*celsius"),
        ((0 * C).convert(), "273.150000000000*kelvin"),
        (sqrt(u.area.acre).convert(foot), "foot*(66*sqrt(10))"),
        (solve(foot * x == 3 * meter, x)[0], "x == 3*meter/foot"),
        (u.power, "Collection of units of power: cheval_vapeur horsepower watt"),
        (pickle.loads(pickle.dumps(meter)).convert(foot), "1250/381*foot"),
        (pickle.loads(pickle.dumps(0 * C)).convert(), "273.150000000000*kelvin"),
        ([t.convert() for t in deepcopy([0 * C, (32 * F).convert(C)])], "[273.150000000000*kelvin, 273.150000000000*kelvin]"),
        (u.force.dyne.__doc__, repr("Unit of force.\nEqual to 1/100000*kilogram*meter/second^2.\nSource: NIST SP 811 (2008), appendix B.8.")),
        (type(meter).__doc__.split("\n")[0], repr("A unit of measurement, as a symbolic variable; its help text says what it is.")),
        (dir(u.velocity), "['knot']")):
    if repr(got) != want:
        failures += 1
        print("got %r, expected %s" % (got, want))
for f, want in (
        (lambda: foot.convert(second), "ValueError: Incompatible units"),
        (lambda: (joule / C).convert(), "ValueError: cannot convert"),
        (lambda: u.length.metre, "AttributeError: no unit metre in units.length; similar: meter")):
    if refused(f) != want:
        failures += 1
        print("got %s, expected %s" % (refused(f), want))

# the core, and the common cases by .convert(): the programs that Sagebrush itself runs
import _units  # noqa: E402

r = subprocess.run([sys.executable, os.path.join(CASES, "core.py"), os.path.dirname(os.path.dirname(_units.__file__))], capture_output=True, text=True)
print(r.stdout + r.stderr, end="")
failures += not r.stdout.startswith("ok")
r = subprocess.run([sys.executable, "-m", "sagebrush", os.path.join(CASES, "sage.sage"), os.path.join(CASES, "cases.txt")], capture_output=True, text=True)
print(r.stdout + r.stderr, end="")
failures += not r.stdout.startswith("ok")

print("units: %s" % ("ok" if not failures else "%d failures" % failures))
sys.exit(bool(failures))
