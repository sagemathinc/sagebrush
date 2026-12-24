# The parts of a factorization are elements of the right ring; options of factor.
def attempt(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__

R.<x> = ZZ[]
F = (6*x^2 - 6).factor()
print(F, F.value() == 6*x^2 - 6, prod(p^e for p, e in F) == 6*x^2 - 6)
print([(p.degree(), p.parent() is R, e) for p, e in F])
for c in (-12, -4, -1, 1, 7, -7, 12):
    F = R(c).factor()
    print(F, "|", list(F), "|", latex(F), "|", F.value() == c)
print((12*x^3).factor(), [p.degree() for p, _ in (12*x^3).factor()])
for f in (12*x^3, 6*x^2 - 6, R(4), 4*x, x^2 + 1, 2*x^2 + 2, R(3)):
    print(f, f.is_squarefree(), f.is_irreducible(), attempt(lambda: f.roots()), attempt(lambda: len(f.roots(QQbar))))

S.<y> = QQ[]
for f in (y, 3*y + 3, S(4), S(1/2), y^2/2 - 2, -y):
    F = f.factor()
    print(F, F.unit(), F.unit().parent(), F.value() == f)

print(factor(x, algorithm="pari"), attempt(lambda: factor(x, bogus=1)), attempt(lambda: factor(y, bogus=1)), attempt(lambda: factor(10, bogus=1)))

P.<a,b> = QQ[]
print(P(0).divides(P(0)), P(0).divides(a), a.divides(P(0)), (a + b).divides(a^2 - b^2))
Q.<c,d> = Zmod(4)[]
print((2*c).divides(2*c), Q(0).divides(Q(0)), (2*c).divides(Q(0)))

T = TermOrder("wdegrevlex", (1, 1))
print(T == TermOrder("wdegrevlex", (1, 1)), T == TermOrder("degrevlex", 2), T == TermOrder(T), TermOrder("lex", 2) == TermOrder("lex", 3))
I = P.ideal(a^2 + b, a*b - 1)
for name in (None, "toy:buchberger", "libsingular:std", "singular", "bogus", "bogus:std"):
    print(name, attempt(lambda: I.groebner_basis(name) == I.groebner_basis() if name else I.groebner_basis()))
