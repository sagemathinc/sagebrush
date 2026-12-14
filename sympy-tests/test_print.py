# Printed and LaTeX forms: SymPy's order of terms and factors, its Floats
# (15 digits alone, short inside an expression), quotients and powers.
from sympy.abc import X, Y, N, P, a, b


def show(e):
    lx = getattr(e, "_repr_latex_", None)
    print(str(e), "|", lx() if lx else "")


k = 2.5 ** 3.2
for e in [
    X**2 + X**3, 4*X**3 - 2*X + 7, X**2 - X, -X**3 + X**2, X - 1, -X + 1, -X**2 + 1, -2*X + 3,
    -X*Y + 1, -X + Y, Y - X, 1 - X - Y, -X**2 + Y, 2*X**2 - X,
    X**0.5 + X + 1, X**2 + X**0.5 + 1, X**1.5 + X, X**1.5 + X**2, X**3.5 + X**8.0, Y**0.5 + X,
    1.25 * X**3.2 / (k + X**3.2), 0.4 * Y**1.5 / (0.6**1.5 + Y**1.5), 6.0 / (1 + X**2.5),
    X / (X + 1), X**2 / (X + 1) + X, X / (X + 1) + X**2, 1 / (X + 1) + X, 1 / X, 1 / X**2, 1 / X + 1 / X**2 + 3,
    (X + 1)**2 + X, X*(2 - X) - 3*X, N*(1 - N) - N*P, 0.3*N*(1 - N/50), P*(N - 1),
    X / 2, 3*X/2 + Y/3, X**2/2 + X/3, a*X + b, b*X**2 + a*X, 3*X*Y, 2.5*X + 0.1, 1e-7*X + 1, 1e20*X,
    -X, -X / (X + 1) + 1, 2 - (X + 1)**2, 4.0 + 1.5*(X - 2.0), X**(-2.5) + 1,
]:
    show(e)

# A product to a Float power: the number factor's absolute value comes out as a
# Float, its sign stays with the rest (SymPy's Mul._eval_power).
from sympy import Rational
for e in [
    (X*Y/2)**0.5, (2*X)**0.5, (-X/2)**0.5, (-2*X*Y)**1.5, (X/2)**-0.5, (-3*X)**-1.5, (2*X)**2.0, (2*X)**1.0,
    (X/3)**0.25, (2.5*X)**0.5, (-1.5*X)**3.0, (1.0*X)**0.5, (-1.0*X)**0.5, (-X)**0.5, (X*Y)**0.5,
    (2*X)**Rational(1, 2), (2*X**2)**0.5, (2*X + 1)**0.5, (2*X)**0.5 + 1, Rational(1, 2)**-0.5, Rational(78, 283)**0.3,
]:
    show(e)

# The power of a number factor as SymPy's Float power rounds it (mpmath's), a power of a power whose exponent is
# below 1 in size, a value past a float's range on the way through subs, and an infinite or NaN factor.
from sympy import Float
for e in [
    (2*X**0.5)**0.5, (X**0.5)**0.5, (X**-0.5)**0.5, (X**0.5)**-1.5, (X**(Rational(1, 3)))**0.5, (X**0.5)**2.0,
    (2*X**0.5)**2.0, (X**1.0)**0.5, (X**1.5)**0.5, (X**2)**2.0, (X**-1.0)**0.5, (X**0.5)**Float(1.0),
    ((1e150*X)**2.0).subs(X, 1e-200), ((1e-150*X)**2.0).subs(X, 1e200), ((1e150*X)**2.0).subs(X, -1e-200),
    ((1e150*X*Y)**2.0).subs([(X, 1e-200), (Y, 2)]), ((1e200*X)**1.5).subs(X, 1e-250), (1e300*X**2.0 + X).subs(X, 1e-200),
    Rational(1, 2)**1075.0,
]:
    show(e)
print(((Float("inf")*X)**0.5).subs(X, 4), ((Float("nan")*X)**0.5).subs(X, 4), ((Float("-inf")*X)**2.0).subs(X, 1))
for q, x in [(Rational(9384, 3007), 0.46938775510204084), (Rational(9051, 5681), 2.306122448979592), (Rational(2, 3), 2.5),
             (Rational(5, 7), -1.5), (Rational(3, 11), 7.0), (Rational(3, 11), -3.0), (Rational(10, 3), 0.5)]:
    print(float(q**x).hex(), float(((q*X)**x).subs(X, 1)).hex())
print(((X**1e-200)**1e-200).subs(X, 0), ((X**Rational(1, 10**400))**1e300).subs(X, 0), ((X**(10**400))**0.5).subs(X, 1),
      ((1e15*X)**20.0).subs(X, 1e-20), (((2.0**500*X)**2.0) - 2.0**-200).subs(X, 2.0**-600), (1.1*X)**40.0,
      Rational(7, 3)**31.0, (Rational(7, 3)*X)**-31.0)
