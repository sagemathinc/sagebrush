"""Rows pinned against CPython 3.14.10 with libmpdec 4.0.0."""

import sys
sys.tracebacklimit = 0

# Exercise the lazy dependency before explicitly importing decimal.
from fractions import Fraction
print("fraction int", repr(Fraction.from_decimal(1)))
import decimal as d


def show(label, case, ctx=None):
    try:
        result = repr(case())
    except Exception as e:
        result = type(e).__name__ + ": " + str(e).replace("\n", " ")
    if ctx is None:
        print(label, result)
    else:
        print(label, result, sorted(s.__name__ for s in ctx.flags if ctx.flags[s]))


D = d.Decimal
print("fraction decimal", repr(Fraction.from_decimal(D("-0.1250"))))
print("fraction type", repr(Fraction.from_decimal(True)))
show("fraction float", lambda: Fraction.from_decimal(0.5))


def scoped():
    outer = d.getcontext()
    outer.clear_flags()
    template = d.Context(prec=6, rounding=d.ROUND_DOWN, traps=[])
    try:
        with d.localcontext(template, prec=3) as ctx:
            print("local", ctx is d.getcontext(), ctx is template, D(2) / D(3))
            with d.localcontext(rounding=d.ROUND_UP) as inner:
                print("nested", inner.prec, D(2) / D(3), inner.flags[d.Inexact] is True)
            print("restored inner", d.getcontext() is ctx)
            raise ValueError("leave context")
    except ValueError:
        print("restored outer", d.getcontext() is outer, outer.flags[d.Inexact], template.prec)


scoped()
outer = d.getcontext()
saved = d.localcontext(prec=5)
d.setcontext(d.Context(prec=7))
with saved as entered:
    print("deferred context", entered.prec)
print("deferred restore", d.getcontext() is outer)
show("localcontext type", lambda: d.localcontext(1))
show("localcontext prec", lambda: d.localcontext(prec=0))
show("localcontext huge prec", lambda: d.localcontext(prec=10**100))
show("localcontext kwarg", lambda: d.localcontext(bad=1))
show("setcontext type", lambda: d.setcontext(None))

modes = (
    d.ROUND_CEILING, d.ROUND_FLOOR, d.ROUND_UP, d.ROUND_DOWN,
    d.ROUND_HALF_UP, d.ROUND_HALF_DOWN, d.ROUND_HALF_EVEN, d.ROUND_05UP,
)
for rounding in modes:
    ctx = d.Context(prec=2, rounding=rounding, traps=[])
    show(rounding + " create", lambda: tuple(ctx.create_decimal(s) for s in ("2.450", "-2.550")), ctx)
    ctx.clear_flags()
    show(rounding + " integral", lambda: tuple(D(s).to_integral_value(context=ctx) for s in ("2.5", "-0.5")), ctx)
    show(rounding + " exact", lambda: tuple(D(s).to_integral_exact(context=ctx) for s in ("2.5", "-0.5")), ctx)

ctx = d.Context(prec=3, Emin=-2, Emax=2, traps=[d.Underflow, d.Inexact, d.Rounded, d.Clamped])
show("trapped conditions", lambda: ctx.create_decimal("1.5e-20"), ctx)
with d.localcontext(flags=[d.Rounded]) as ctx:
    print("signal mapping", ctx.flags[d.Rounded] is True, ctx.flags[d.Inexact] is False)
    show("signal delete", lambda: ctx.flags.__delitem__(d.Rounded))
    show("signal key", lambda: ctx.flags[d.ConversionSyntax])

for value in ("-0E-40", "1E-4", "1.1E-4", "1E-10", "9.99E+2", "1E+20", "1E+2",
              "NaN123", "-sNaN01", "Infinity", "İnf", " 1", "1_2", "١٢.٣٤", "\U0001d7d9.25",
              (1, (1, 2, 5, 0), -3), 0.1):
    ctx = d.Context(prec=3, Emin=-2, Emax=2, clamp=1, traps=[])
    show("create " + repr(value), lambda: ctx.create_decimal(value), ctx)

ctx = d.Context(prec=19, Emin=-5, Emax=1, clamp=1, traps=[])
show("subnormal fold-down", lambda: ctx.create_decimal("13771643e-13"), ctx)

for value in ("99e999999999999999999", "1e-1999999999999999998",
              "1e" + "9" * 80, (True, (True, False), False), (0, "12", 0)):
    show("exact constructor " + repr(value), lambda: D(value))
    ctx = d.Context(prec=3, traps=[])
    show("rounded constructor " + repr(value), lambda: ctx.create_decimal(value), ctx)

for signal, value in ((d.InvalidOperation, "bad"), (d.Overflow, "1e40"),
                      (d.Underflow, "1.5e-20"), (d.Subnormal, "1e-4"),
                      (d.Inexact, "1.2345"), (d.Rounded, "1.2300"),
                      (d.Clamped, "-0E-40"), (d.FloatOperation, 0.1)):
    ctx = d.Context(prec=3, Emin=-2, Emax=2, traps=[signal])
    show("trap " + signal.__name__, lambda: ctx.create_decimal(value), ctx)

for value in ("2.00", "sNaN7", "NaN7", "-Infinity", "-0E-10", "2E+6"):
    ctx = d.Context(traps=[d.Inexact])
    show("integral " + value, lambda: ctx.to_integral_exact(D(value)), ctx)
ctx.clear_flags()
show("integral trap", lambda: D("1.1").to_integral_exact(context=ctx), ctx)
show("integral invalid rounding", lambda: D("2").to_integral(rounding="bad"))
show("integral invalid context", lambda: D("2.5").to_integral(context=2))

with d.localcontext(traps=[d.FloatOperation]) as ctx:
    for value in (0.1, -0.0, float("inf"), float("-inf"), float("nan"), 12, True, "1.25"):
        show("float " + repr(value), lambda: D.from_float(value), ctx)
    show("float subnormal", lambda: D.from_float(float.fromhex("0x0.0000000000001p-1022")).as_tuple().exponent, ctx)
    show("float subnormal rounded", lambda: d.Context(prec=4).create_decimal_from_float(float.fromhex("0x0.0000000000001p-1022")))
    show("float implicit", lambda: D(0.1), ctx)


class OverriddenFloat(float):
    def __abs__(self):
        return 3.0
    def __repr__(self):
        return "99"
    def __float__(self):
        return 4.0


class OverriddenInt(int):
    def __abs__(self):
        return 1
    def __int__(self):
        return 2


show("float subclass", lambda: D.from_float(OverriddenFloat(0.25)))
show("float subclass special", lambda: D.from_float(OverriddenFloat(float("inf"))))
show("int subclass", lambda: D.from_float(OverriddenInt(-7)))


def large():
    n = 262144
    x = "9" * n
    return (D(x).adjusted(), str(D(x)) == x, d.Context(prec=4).create_decimal(x),
            d.Context(prec=4).create_decimal("-" + x + "e-" + str(n)),
            D("0." + "0" * n + "5").to_integral_exact())


show("large coefficient", large)

from statistics import mean
show("statistics decimal", lambda: mean([D("0.2"), D("0.3"), D("0.7")]))
