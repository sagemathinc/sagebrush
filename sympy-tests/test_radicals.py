# Powers of a perfect power n == m**k to an exponent p/q: SymPy writes them as
# m**(p*k/q), reduced (4**(1/4) is sqrt(2), 8**(1/4) is 2**(3/4)), in
# construction and subs alike (issue #5397).
from sympy import Integer, Rational
from sympy.abc import X

for n, p, q in [(4, 1, 4), (16, 1, 8), (16, 3, 8), (8, 1, 4), (9, 1, 4), (27, 1, 6), (32, 1, 10), (36, 1, 4),
                (64, 1, 12), (64, 1, 4), (100, 1, 4), (4, 3, 4), (4, -1, 4), (-4, 1, 4), (-8, 1, 6), (-16, 1, 8)]:
    e = Integer(n)**Rational(p, q)
    print(n, p, q, e, e._repr_latex_())
print((X**Rational(1, 4)).subs(X, -4), (X**Rational(1, 4) + 1).subs(X, 9), X*Integer(100)**Rational(1, 4))
print(Integer(4)**Rational(1, 4) == Integer(2)**Rational(1, 2))
