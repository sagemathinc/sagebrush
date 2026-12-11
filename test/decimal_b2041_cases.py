"""Rows pinned against CPython 3.14.10 with libmpdec 4.0.0 (the C module):
the B2041 audit's correctness findings."""

import random
import sys
sys.tracebacklimit = 0

from decimal import *
D = Decimal


def flags(ctx):
    return ",".join(sorted(s.__name__ for s in ctx.flags if ctx.flags[s]))


def floordiv(ctx, a, b):
    with localcontext(ctx):
        return a // b


def truediv(ctx, a, b):
    with localcontext(ctx):
        return a / b


def show(label, case, ctx=None):
    try:
        result = repr(case())
    except Exception as e:
        result = type(e).__name__
    print(label, result, flags(ctx) if ctx is not None else "")


# 1. integer quotients are rounded into the context's exponent range
for name, op in [("divide_int", lambda c: c.divide_int(100, 1)),
                 ("divmod", lambda c: c.divmod(100, 1)),
                 ("floordiv", lambda c: floordiv(c, D(100), D(1))),
                 ("divide_int clamp", lambda c: c.divide_int(D("1E+1"), 1)),
                 ("divide_int small", lambda c: c.divide_int(D(5), D(2)))]:
    for clamp in (0, 1):
        for traps in ([], [Overflow]):
            c = Context(prec=3, Emax=1, clamp=clamp, traps=traps)
            show("1 %s clamp=%d traps=%s" % (name, clamp, [t.__name__ for t in traps]), lambda: op(c), c)

# 2. integer powers as libmpdec computes them (intermediate underflow)
for r in (ROUND_UP, ROUND_DOWN, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_EVEN, ROUND_05UP):
    for base in ("0.1", "-0.1", "0.01", "0.2", "10"):
        for n in (4, 6, 7, 10, -7):
            c = Context(prec=2, Emin=-2, Emax=2, rounding=r, traps=[])
            show("2 %s %s**%d" % (r, base, n), lambda: c.power(D(base), n), c)
rng = random.Random(2041)
for i in range(300):
    c = Context(prec=rng.choice([1, 2, 3, 9, 28]), Emin=-rng.choice([2, 5, 30, 999999]),
                Emax=rng.choice([2, 5, 30, 999999]), clamp=rng.choice([0, 1]), traps=[],
                rounding=rng.choice([ROUND_UP, ROUND_DOWN, ROUND_CEILING, ROUND_FLOOR,
                                     ROUND_HALF_UP, ROUND_HALF_DOWN, ROUND_HALF_EVEN, ROUND_05UP]))
    b = D((rng.choice([0, 1]), tuple(int(x) for x in str(rng.randrange(1, 10 ** rng.randrange(1, 20)))),
           rng.randrange(-12, 6)))
    n = rng.choice([rng.randrange(-40, 41), rng.randrange(-300, 301), 64, 65, 127])
    show("2r %s**%s" % (b, n), lambda: c.power(b, n), c)


# 3. Context methods do not dispatch to a subclass's overrides
class T(D):
    def __add__(self, other, context=None): return D(7)
    def __mul__(self, other, context=None): return D(7)
    def exp(self, context=None): return D(7)
    def sqrt(self, context=None): return D(7)
    def copy_abs(self): return D(7)


for name in ("add", "multiply"):
    show("3 " + name, lambda: getattr(Context(), name)(T(1), 2))
for name in ("exp", "sqrt", "copy_abs"):
    show("3 " + name, lambda: getattr(Context(), name)(T(4)))


# 4. a falsey subclass is not a zero operand
class F(D):
    def __bool__(self): return False


c = Context(traps=[])
show("4 truediv", lambda: truediv(c, D(6), F(2)), c)
c = Context(traps=[])
show("4 floordiv", lambda: floordiv(c, D(6), F(2)), c)
c = Context(traps=[])
show("4 multiply", lambda: c.multiply(F(2), D(3)), c)
c = Context(traps=[])
show("4 power", lambda: c.power(F(2), 3), c)


# 5. mixed comparisons use values, not overridden properties
class I(int):
    @property
    def numerator(self): return 7


class Fl(float):
    @property
    def real(self): return 5.0
    @property
    def imag(self): return 1.0


class Cx(complex):
    @property
    def real(self): return 5.0
    @property
    def imag(self): return 1.0


for name, v in [("int", I(1)), ("float", Fl(1.0)), ("complex", Cx(1 + 0j))]:
    show("5 %s ==" % name, lambda: D(1) == v)
    show("5 %s !=" % name, lambda: D(1) != v)
    show("5 %s <" % name, lambda: D(1) < v)


# 6. a dict subclass's __getitem__ does not change assigned signals
class Inv(dict):
    def __getitem__(self, k): return not dict.__getitem__(self, k)


c = Context()
d = {s: False for s in c.traps}
d[Inexact] = True
c.traps = Inv(d)
show("6 traps", lambda: (c.traps[Inexact], sum(bool(v) for v in c.traps.values())))
c.flags = Inv(d)
show("6 flags", lambda: (c.flags[Inexact], sum(bool(v) for v in c.flags.values())))

# 7. IEEEContext sets every field itself
DefaultContext.flags[Inexact] = True
DefaultContext.capitals = 0
for bits in (32, 64, 128):
    show("7 IEEEContext(%d)" % bits, lambda: str(IEEEContext(bits)))
DefaultContext.flags[Inexact] = False
DefaultContext.capitals = 1
for bits in (0.5, 2 ** 70, 48):
    show("7 IEEEContext(%r)" % bits, lambda: IEEEContext(bits))
