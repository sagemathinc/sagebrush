# Polynomials in one variable: partial fractions over ZZ, gcds, inverses,
# roots and factors with their parents, resultants beside RR, and AA beside
# QQbar, as Sage 10.10 gives them.

def P(v):
    print(v, "|", parent(v))

def show(f):
    try:
        v = f()
    except Exception as e:
        print(type(e).__name__)
        return
    P(v)

R.<x> = QQ[]; Z.<z> = ZZ[]; K.<a> = QuadraticField(2); S.<t> = K[]
A.<u> = AA[]; B.<v> = QQbar[]; G.<g> = GF(7)[]; X = SR.var('x')

print("# partial fractions over ZZ: the parts add up to the fraction")
def parts(f):
    q, p = f.partial_fraction_decomposition()
    print(q, p, q.parent() is Z, q + sum(p) == f)
parts((-z^2 - 5*z - 3)/((z + 3)*(2*z + 7)))
parts((z^3 + 1)/((z + 1)*(2*z + 1)))
parts((8*z^2 - 4*z - 1)/((3*z + 1)*(2*z + 1)))
parts((4*z^5 - 2*z^4 + 2*z^3 - 9*z^2 + 6*z + 4)/((3*z + 1)*(2*z + 1)))
parts((-6*z^4 + z^3 + 3*z^2 - 6*z + 9)/((3*z - 2)*(4*z - 3)))
parts((z^5 + 3)/((z - 1)*(z - 2)^2))
parts((2*z^4 - z)/(-z^2 - z))
parts(z/(2*z + 1))
parts(z^2/(z + 1))
n = 0
for c in range(-4, 5):
    for d in range(-4, 5):
        for k in range(1, 5):
            f = (z^2*c + z*d + k)/((k*z + 1)*((k + 1)*z + 1))
            q, p = f.partial_fraction_decomposition()
            n += q + sum(p) == f
print(n)

print("# gcd and lcm with zero, and of one polynomial")
for w in (gcd(2*u + 2, A(0)), gcd(B(0), 2*v + 2), A(0).gcd(2*u + 2), (2*v + 2).gcd(0), gcd([2*x + 2]), gcd([2*x + 2, 0, 0]),
          gcd([2*t + 2]), gcd([2*u + 2]), gcd([2*z + 2]), gcd([-z]), gcd([3*g + 3]), gcd(3*g + 3, 0), gcd(3/2, Z(0)),
          gcd(3/2, R(0)), gcd([3/2, 1/2, R(4)]), gcd(1/2, 2*z + 2), gcd(QQ(0), 2*z + 2), gcd(6, B(0)), gcd(6, A(0)), gcd(A(0), 0),
          lcm([2*x + 2]), lcm([2*v + 2]), lcm([2*t + 2]), lcm([2*z + 2]), lcm(1/2, 2*x + 2)):
    P(w)

print("# inverses and powers modulo a polynomial")
for f in (lambda: inverse_mod(v, v^2 + 1), lambda: inverse_mod(v, v^2), lambda: v.inverse_mod(v^2), lambda: inverse_mod(2*u + 1, u^3 + 2),
          lambda: inverse_mod(u, u^2), lambda: inverse_mod(A(3), u^2), lambda: inverse_mod(B(0), v), lambda: inverse_mod(t, t^2 + 1),
          lambda: inverse_mod(g, g^2 + 1), lambda: inverse_mod(g, g^2), lambda: power_mod(v, -1, v^2 + 1), lambda: power_mod(v, -3, v^2 + 2),
          lambda: power_mod(g, -2, g^2 + 2), lambda: power_mod(v, 3, v^2 + 2), lambda: power_mod(v, -2, v^2)):
    show(f)

print("# roots over QQ are rational numbers")
P((x - 5).roots()[0][0]//3)
print([r//2 for r in (x^2 - 5*x + 6).roots(multiplicities=False)], [r/2 for r in (z^2 - 5*z + 6).roots(multiplicities=False)])
P((z - 5).roots(QQ)[0][0]//3); P((z - 5).roots()[0][0]//3); P((x - 5).roots(ZZ)[0][0]//3)
P((6*x + 12).factor().unit()//4); P((x + 12).factor().unit()//4); P(R(6).factor().unit())
print((x - 5).roots(), (x^2 - 1/4).roots(), (6*x + 12).factor(), 5 in (x - 5).roots(multiplicities=False))

print("# factors over ZZ are polynomials")
for f in (6*z + 12, -6*z + 12, 12*z^2 - 12, 8*(z - 1)^3, z^2 - 1):
    F = f.factor()
    print(F, [(p.degree(), p.parent() is Z, e) for p, e in F], F.unit(), F.unit().parent() is Z, prod(F) == f, F.value() == f)
F = (6*z + 12).factor()
print([p in ZZ for p, e in F], [p in QQ for p, e in F], [ZZ(p) for p, e in F if p.degree() == 0], F[0] == (2, 1), latex(F))
print(Z(12).factor(), [parent(p) for p, e in Z(12).factor()], factor(6*z + 12, proof=True))
print((3 - 6*z).content(), (-z).content(), Z(-4).content(), Z(0).content(), (6*z^2 + 4).content())

print("# resultants beside an inexact or algebraic polynomial")
RX = RR['x']
for h in (RX([1.5, 2]), RX([1, 2]), RX([0.1, 2, 1]), RX([0]), RDF['x']([1.5, 2]), RealField(100)['x']([1.5, 2]), AA['x']([1, 1])):
    P(R([3, 1]).resultant(h))
P(ZZ['x']([3, 1]).resultant(RX([1.5, 2]))); P(R([3, 1]).resultant(ZZ['x']([1, 1])))

print("# AA beside QQbar")
i = QQbar(-1).sqrt(); V = QQbar['u'].gen()
for w in (u*QQbar(2), QQbar(2)*u, u + QQbar(2), QQbar(2) - u, u/QQbar(2), QQbar(2)/u, u % QQbar(2), u//QQbar(2), u*i, i*u, u + i, u/i,
          u + V, V*u, u.gcd(V), (1/u)*QQbar(2), (1/u) + i, (1/u) + V, u*AA(2), v*AA(2)):
    P(w)
print(u == QQbar(2), A(2) == QQbar(2), A(2) == i, u != i, u == V)

print("# fractions beside symbolic expressions")
print(bool(1/x == 1/X), bool(1/X == 1/x), bool(1/x != 1/X), bool(1/x == X), bool((x + 1)/(x - 1) == (X + 1)/(X - 1)), bool(x/x == SR(1)))
print(bool(1/t == 1/SR.var('t')), bool(1/v == 1/SR.var('v')), bool(1/GF(7)['x'].gen() == 1/X), bool(1/x == pi), 1/x == I, 1/X in [1/x])
print(1/x == 2/X, "|", 1/x != 1/X)

print("# constants of QQ(i)")
for w in ((i*v)/v, v/v, ((1 + i)*v)/v, (v + i)/v, x/x, (3*x)/x):
    print(w, [(bool(w == c), bool(c == w), bool(w != c)) for c in (I, 1 + I, I/2, SR(1), SR(3))])

print("# // has no common ring for AA and QQbar")
for f in (lambda: u//V, lambda: (u + 1)//(V + i), lambda: V//u, lambda: u//QQ['u'].gen(), lambda: (u^2).quo_rem(V + i), lambda: u.divides(V),
          lambda: (V + i).divides(u)):
    show(f)

print("# exact resultants")
for h in (RX([-1 + 2^(-52), 1]), RDF['x']([0.1, 3]), RealField(100)['x']([1/3, 1]), AA['x']([AA(2).sqrt(), 1]), QQbar['x']([i, 1])):
    P((2^52*(x - 1)).resultant(h)); P((x - 2).resultant(h))

print("# units of square-free decompositions")
for f in (2*x^2, x^2 - 1, R(3), 3*t^2*(t + 1), 3*t^2, -2*u^2, 3*v^2, 3*g^2, -2*z^2):
    P(f.squarefree_decomposition().unit()); print(f.squarefree_decomposition(), prod(f.squarefree_decomposition()) == f)
P(lcm(QQ(0), x)); P(lcm([QQ(0), z, z + 1]))

print("# real resultants: both polynomials over the real ring first")
f = x - 100/3
for B in (RR, RDF, RealField(100), RealField(20)):
    h = B['x'](f)
    P(f.resultant(h)); P((x^10*f).resultant(h)); P((x/3 + 1/7).resultant(B['x'](x/3 + 1/7))); P((x^2 - 1/3).resultant(h)); P(f.resultant(B['x'](1/3)))

print("# the leading coefficient of a square-free decomposition")
for A in (AA, QQbar):
    c = A['u'].gen()
    for f in (2*c, 2*c - 2, 3*c^2 - 3*c, 2*c^2, 2*c^2*(c - 1), 3*c^3*(c - 1)^2, -(c^2 + 1)^2, A(2).sqrt()*c, (3*c - 1)*(c + 2)^2):
        d = f.squarefree_decomposition()
        print(d, list(d), d.unit()[0], d.unit().parent() is f.parent(), prod(d) == f)
    print(parent(A['u'](2).squarefree_decomposition().unit()))
f = 2*t; print(f.squarefree_decomposition(), f.squarefree_decomposition().unit()[0])
