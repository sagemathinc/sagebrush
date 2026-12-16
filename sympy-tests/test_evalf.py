"""N and evalf against SymPy 1.14, including the binary value behind the display."""
import sys
from decimal import Decimal
from fractions import Fraction
import numpy as np
from sympy import Float, Integer, N, Rational, pi, sqrt, symbols

sys.tracebacklimit = 0
x, y, z = symbols("x y z")

# Issue 16006
print(N(sqrt(2)))
print(N(Rational(1, 3), 5))
print(N(pi * 2))
print(N((x**2 + 1).subs(x, Rational(3, 2))))

tiny = Rational(1, 2)**1075.0
for q in (Integer(0), Float(0), Integer(-42), Integer(10**200 + 1), Float(0.1), tiny, -tiny,
          Rational(1, 3), Rational(13, 4), Rational(-1, 7), Rational(1, 3*10**6),
          Rational(10**20, 3), Rational(1277, 500), Rational(1, 2**1030 + 1),
          Rational(-1, 3*10**320), Rational(1, 10**400), Rational(1, 11),
          Rational(2**57 + 17, 2**57), Rational(3, 2**1075), Integer(1234567890123455)):
    for n in (0, 1, 2, 3, 5, 15, 20, 30):
        try:
            r = N(q, n)
            # See test_evalf.deviations.md for integer-valued mixed keys.
            mixed = isinstance(q, Integer) != isinstance(r, Integer)
            same = None if mixed and not (r < q or r > q) else r == q
            f = float(r)
            as_float = None if f.is_integer() and (not r or (f and n != 15)) else r == f
            print(n, r, float(r).hex(), bool(r), same, r < q, r > q,
                  r == q.evalf(n), r == q.n(n), as_float, r > 0, r < 0)
        except Exception as e:
            print(type(e).__name__)

for q in (sqrt(2), pi, pi*2, sqrt(2) - Rational(141421356, 10**8),
          (1 + sqrt(3))*(sqrt(2) - 2), Integer(2)**Rational(1, 3),
          Rational(7, 3)**1.25, (x**2.5 + 1).subs(x, 1.5)):
    for n in (1, 3, 15, 30):
        try:
            r = q.n(n)
            print(n, r, float(r).hex(), r < q, r > q, q < r, q > r)
        except Exception as e:
            print(type(e).__name__)

for expr, values in ((x, {x: tiny}), (x**2 + 1, {x: Rational(3, 2)}),
                     (x + y - z, {x: 1e16, y: 1, z: 1e16}),
                     (x**2 + y**3, {x: 0.1, y: Rational(2, 3)}),
                     (x - 1, {x: 1}), ((x - y)*(x + 1), {x: 1, y: 1}),
                     (x**0.5, {x: 2}), (x*y + 1, {x: 2, y: 3})):
    try:
        print(expr.evalf(subs=values), N(expr, 30, subs=values), expr.n(5, values))
    except Exception as e:
        print(type(e).__name__)

print(Integer(123).n(n=5), N(10**400, 30), N(0.125).n(3))
print(N("0.1", 30), N(0.1, 30), N(0), N(-42), N(2) == 2.0)
print(N(0.5, 5) == N(0.5, 3), N(1, 5) == N(1, 5), N(1, 5).evalf())
print(N(1, maxn=100, strict=False, quad=None, chop=False, verbose=False))
for f in (lambda: x.evalf(subs=[(x, 1)]), lambda: N(1, unknown=True)):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

# Mixed keys, in both orders. Check the hash contract without printing
# process-dependent hashes. Include underflow and non-default precisions.
# Equal integer and floating keys are pinned in sympy-facade.test.ts.
numbers = (0, 2.0, Integer(0), Float(2), 1, 3.0, Integer(1), Float(3),
           Rational(1, 2), 0.5, Float(0.5), tiny, N(tiny), Float(0.5, 5),
           N(0.5, 5), N(0.5, 30), sqrt(2), pi, True, False)
for i, a in enumerate(numbers):
    for j, b in enumerate(numbers):
        try:
            print(i, j, a == b, a != b, a != b or hash(a) == hash(b),
                  len({a, b}), len({a: 1, b: 2}), {a: 1, b: 2}[a])
        except Exception as e:
            print(type(e).__name__, str(e))

# Integer indexing and reflected operations.
try:
    i, j = Integer(5), Integer(2)
    print(numbers[j], i/j, divmod(i, j), divmod(5, j), i << j, 1 << j, i & j, ~j)
except Exception as e:
    print(type(e).__name__, str(e))

# Integer participates in reflected comparisons, including elementwise masks.
a = np.array([1, 2, 3])
i = Integer(2)
for mask in (a == i, i == a):
    print(mask, a[mask])
for v in (Fraction(2), Fraction(5, 2), Decimal("2.5")):
    print(i == v, v == i, len({i, v}), len({v, i}))
# The other order for Decimal("2") is a documented deviation.
print(Decimal("2") == i, len({Decimal("2"), i}))

for dividend, divisor, expected in ((5, 2.0, 2), (-5, 2.0, -3), (5, -2.0, -3), (7, 1.5, 4), (1, 2.0, 0)):
    q, r = divmod(Integer(dividend), divisor)
    t = Integer(dividend) // divisor
    print(q == expected, expected == q, t == expected, expected == t, float(r))

# A zero factor cannot mask a pole, in either order.
for q, divisor in ((1 + x/y, 0), (1 + y/x, 0), (x/y**2, 0),
                   (1 + x*y/z, 0), ((1 + x/y)**2, 0), (x/y, 0.0)):
    try:
        r = N(q, subs={x: 0, y: divisor, z: 0})
        print(r, float(r).hex())
    except Exception as e:
        print(type(e).__name__, str(e))

# Even a result displayed as 0.e+0 has a specific binary value.
for p in (100, 250, 300, 350):
    for q in (x - y + 1, x - y - 3):
        try:
            r = N(q, subs={x: 10**p, y: 10**p})
            print(p, r, float(r).hex())
        except Exception as e:
            print(type(e).__name__, str(e))

for q in (sqrt(2), 2*pi, Rational(1, 3), sqrt(3) - 1):
    for n in (5, 15, 30):
        try:
            r = N(q, n)
            print(n, r <= q, r >= q, q <= r, q >= r)
        except Exception as e:
            print(type(e).__name__, str(e))

for q, values in ((x, {"x": 2}), (x + 1, {"x": 2}), (x + y, {"x": Rational(1, 7), y: 3}),
                  (x + 1, {"x": 3, x: 4}), (x - y + 1, {"x": 10**300, "y": 10**300})):
    try:
        print(N(q, 5, subs=values), q.evalf(subs=values), q.n(30, values))
    except Exception as e:
        print(type(e).__name__, str(e))

for a, b in ((1, 7), (7, 13), (8, 27)):
    for n in (5, 15, 30):
        try:
            q = Rational(a, b)
            r = N(sqrt(q), n)
            print(n, r, float(r).hex(), r == N(sqrt(a*b)/b, n), r == N(q**Rational(1, 2), n))
        except Exception as e:
            print(type(e).__name__, str(e))

for q in (sqrt(2)*sqrt(3) - sqrt(6), 2*sqrt(3)*sqrt(6) - 6*sqrt(2),
          sqrt(2)/sqrt(3) - sqrt(Rational(2, 3)), sqrt(2)*sqrt(3) - sqrt(6) + Rational(1, 10**50)):
    try:
        r = N(q)
        print(r, r == 0, float(r).hex())
    except Exception as e:
        print(type(e).__name__, str(e))

# An input Float is already rounded, even if the next evaluation asks
# for more digits. Include rounded rationals and floating outer powers.
for q in (Float("1.2", 3), Float(1.2345, 3), Float("1.234567890123456789", 25),
          round(Rational(1, 3), 3), round(Rational(1234, 10**8), 6),
          (Integer(9)**Rational(1, 3))**2.0, (Integer(2)**Rational(1, 3))**0.5):
    try:
        print(N(q), float(N(q)).hex(), q.evalf(30))
    except Exception as e:
        print(type(e).__name__, str(e))

# A rational to a rational power is SymPy's canonical form before it is
# evaluated: (2/3)**(1/3) is 2**(1/3)*3**(2/3)/3 and 4**(1/3) is 2**(2/3), and
# that product rounds differently from the direct power (TESTS on #16063).
q = Rational(1, 3)
r = N(Rational(2, 3)**q, 2)
print(r, float(r), r < 0.8735)
print(N(Rational(132, 5)**q))
for e in (Rational(1, 3), Rational(2, 3), Rational(-1, 3), Rational(4, 3), Rational(1, 5), Rational(3, 4)):
    for a, b in ((2, 3), (132, 5), (4, 1), (16, 1), (24, 1), (1, 3), (4, 9), (8, 27), (12, 35), (100, 7), (72, 5)):
        for n in (2, 3, 5, 15):
            try:
                r = N(Rational(a, b)**e, n)
                print(e, a, b, n, r, float(r).hex())
            except Exception as ex:
                print(type(ex).__name__, str(ex))

# The same canonical form inside a product with other factors, and the
# engine's own forms of a power, 2*2**(-2/3) for (1/2)**(-1/3).
for q in (x*Rational(2, 3)**Rational(1, 3), (x + 1)*Rational(132, 5)**Rational(-2, 3), pi*Rational(4, 9)**Rational(1, 3),
          Rational(7, 12)**Rational(1, 3)*Rational(3, 7)**Rational(1, 3), Rational(1, 2)**Rational(-1, 3), Rational(1, 9)**Rational(-1, 3)):
    for n in (2, 5, 15):
        try:
            r = N(q, n, subs={x: Rational(5, 3)})
            print(n, r, float(r).hex())
        except Exception as ex:
            print(type(ex).__name__, str(ex))
