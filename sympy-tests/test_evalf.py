"""N and evalf against SymPy 1.14, including the binary value behind the display."""
import sys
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
            print(n, r, float(r).hex(), bool(r), r == q, r < q, r > q,
                  r == q.evalf(n), r == q.n(n), r == float(r), r > 0, r < 0)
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
print(N("0.1", 30), N(0.1, 30), N(0), N(-42), N(2) == 2, N(2) == 2.0)
print(N(1, 5) == N(1, 3), N(1, 5) == N(1, 5), N(1, 5).evalf())
print(N(1, maxn=100, strict=False, quad=None, chop=False, verbose=False))
for f in (lambda: x.evalf(subs=[(x, 1)]), lambda: N(1, unknown=True)):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
