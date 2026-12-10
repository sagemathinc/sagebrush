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

# (PR #8555 review: each subs pair sees SymPy's radicals, root notation in LaTeX, numeric terms by their value)
from sympy import Matrix
from sympy.abc import Y
r = Rational(1, 4)
print((X**r).subs([(X, 4), (Integer(4)**r, Y)]), Matrix([X**r]).subs([(X, 4), (Integer(4)**r, Y)]))
s2, s3 = Integer(2)**Rational(1, 2), Integer(3)**Rational(1, 2)
for e in [Integer(4)**Rational(1, 6), X**Rational(1, 3), 1/(X + 1)**Rational(1, 3), X**Rational(2, 3), 1 + s3, s2 + 3,
          1 - s2, Rational(1, 2) - s2, X + 1 + s2, X + s2*X, X**2 + X + s2*X, -s3 + s2, 2 + Integer(-4)**r,
          1 + Integer(2)**Rational(3, 4), Integer(2)**Rational(3, 4) + 2, (X**r + 1).subs(X, 9)]:
    print(e, e._repr_latex_())
