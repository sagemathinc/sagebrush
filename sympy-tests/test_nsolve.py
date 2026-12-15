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
# the stop is on the previous step, one more secant step than the new step's (TESTS review of #12095)
print(nsolve(x**2 + x - Rational(1, 10**14), 1))
print(nsolve(x**2 - Rational(1, 10**10), 0.001))
# a start that is a root is the root, and no second point is evaluated (Codex review of #12095)
print(nsolve((x - 1)*(4*x - 5), 1.0))
print(nsolve((1 - x)**0.5, 1))
# an exact zero root prints 0 (an Integer here, SymPy's Zero there); a pole at the start is a ZeroDivisionError (Codex review)
print(nsolve(x, 1))
try:
    nsolve(1/x, 0)
except ZeroDivisionError:
    print("ZeroDivisionError")
# equal values of f at the two starting points: no secant step, SymPy's ValueError (Codex final round)
try:
    print(nsolve(((x - Rational(1, 8))**2 - 1)/10**12, 0))
except ValueError as e:
    m = str(e)
    print("ValueError", m.split(" (")[0], "|", m.split("\n")[-1])
# a non-ASCII name with an escaped separator, as with an ASCII one (#14215)
for nm in [r"α\:3", r"x\:3", "β", "x_é"]:
    y = symbols(nm)
    print(nm, nsolve(y - 2, 0), nsolve(y**2 - 2, y, 1))
# a symbol renamed after it was made: its token is the one in the expression (Codex review of #14288)
from sympy import Symbol
z = Symbol("z")
z.name = "α"
print(nsolve(z - 2, z, 0), nsolve(z**2 - 2, 1))
