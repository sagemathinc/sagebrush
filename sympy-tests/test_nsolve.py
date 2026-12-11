# nsolve: one equation in one variable from a starting point, a Float as SymPy's
# (classroom's course A lab 6 cell first; #4152)
from sympy import diff, nsolve, symbols, Rational
from sympy.abc import X
fx = 14*107**4.5/(107**4.5 + X**4.5)
d_fx = diff(fx, X)
r = nsolve(40*d_fx - (fx.subs(X, X + 40) - fx), 80)
print(r, type(r).__name__)
x = symbols('x')
print(nsolve(x**2 - 2, 1))
print(nsolve(x**2 - 2, -1))
print(nsolve(x**3 - x - 1, 1.5))
print(nsolve(x - Rational(1, 3), 0))
print(nsolve(x**0.5 - 2, 3))
print(nsolve(x**2 - 2, x, 1))
print(nsolve(2.5*x**3.2/(1.5 + x**3.2) - 1, 1))
# no root to converge to: SymPy's ValueError (the residual in its message depends on the iteration)
for f, x0 in [(x**2 + 1, 1), (x**2 + 1, 0.5), (1/x, 1)]:
    try:
        print(nsolve(f, x0))
    except ValueError as e:
        m = str(e)
        print("ValueError", m.split(" (")[0], "|", m.split("\n")[-1])
# a multiple root: SymPy stops at its secant's 30th step or its tolerance (TESTS review of #12095)
print(nsolve(x**3, 1))
print(nsolve(x**2 - Rational(1, 10**20), 1))
print(nsolve(x**4, 1))
print(nsolve(x**2, 0.5))
# a root far from the start, and high powers (ENGINE review of #12095)
print(nsolve(x - 1e17, 0))
print(nsolve(x - 1e20, 0))
for n in (1000, 10000):
    try:
        print(nsolve(x**n - 2, 1.01))
    except ValueError as e:
        m = str(e)
        print("ValueError", m.split(" (")[0], "|", m.split("\n")[-1])
