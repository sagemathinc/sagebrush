# The generator of a field with embedding=z is one exact root, also where two roots print alike; its elements in
# other embedded fields, in matrices of numbers, in continued fractions and beside infinity and pi.
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def s(f):
    try:
        return str(f()).replace(chr(10), ';')
    except Exception as e:
        return type(e).__name__
x = polygen(QQ, 'x'); a = QuadraticField(2).gen(); q = QuadraticField(-2, 'q').gen()
# 1. small imaginary parts and small coordinates: which of the two roots
for f in ((x - 1/10^7)^2 + 2, 10^12*x^2 + 2, (x - 1/3)^2 + 2/10^12, (x + 1/3)^2 + 2/10^12, -3*x^2 + x - 5):
    for z in (CC(0, 1), CC(0, -1)):
        b = NumberField(f, 'b', embedding=z).gen()
        print(f, '|', s(lambda: q + b), '|', s(lambda: q.parent()(b)), '|', CC(b).imag() > 0)
# 2. two real roots that agree to every printed digit are two fields
for g in ((x - 31/10)^2 - 1/10^40/3, x^2 - 2*31*10^25*x + (31*10^25)^2 - 3, (x - 3)^2 - 2/10^30, x^2 - 3*x + 1):
    b, c = [NumberField(g, 'b', embedding=r).gen() for r in g.roots(AA, multiplicities=False)]
    m = -g[1]/2
    print(b < m, c > m, b.parent() == c.parent(), len({b.parent(), c.parent()}), b == c, b + c == 2*m if b.parent() == c.parent() else '', RealField(300)(b) < m, RealField(300)(c) > m)
print([NumberField(x^2 - 2*31*10^25*x + (31*10^25)^2 - 3, 'b', embedding=z).gen() > 31*10^25 for z in (0, 10^30)])
# 3. two roots at one distance from z: the real ones first, then by real part, then by imaginary part
for f in (x^4 - 2, x^4 - 3, x^4 - 7/3, x^4 + x + 1, x^5 - x - 1, x^8 - x - 1, x^7 - x - 1, x^10 - x - 1, x^6 - 3):
    print(f, [s(lambda: NumberField(f, 'c', embedding=z).gen().n(40)) for z in (CC(1, 1), CC(1, -1), CC(2, 2), CC(0, 1), CC(-1, 0.5), 0.5, -3)])
# 4. matrices of elements beside inexact numbers
M = matrix([[a, 1], [2, a]]); d = NumberField(x^3 - 2, 'b', embedding=1).gen()
for f in (lambda: M*1.5, lambda: 1.5*M, lambda: M*RR(1/3), lambda: (M*RDF(1.1)).base_ring(), lambda: M/1.5, lambda: M + 1.5, lambda: M - 1.5, lambda: M*CC(0, 1), lambda: M*matrix(RR, [[1, 2], [3, 4]]),
          lambda: matrix([[d, 1], [2, d]])*1.5, lambda: (matrix([[q, 1]])*1.5).base_ring()):
    print(s(f))
# 5. continued fractions, exact
c = continued_fraction(a)
print(c, c.convergent(30), c.quotient(30), c == continued_fraction(a), c.value() == a, continued_fraction(QuadraticField(2)(7/3)), s(lambda: continued_fraction(q)))
print(s(lambda: continued_fraction(d).convergent(30)), [continued_fraction(d).quotient(i) for i in range(12)])
for D in (5, 13, 7, 61):
    b = QuadraticField(D).gen()
    print(continued_fraction(b), continued_fraction((b + 1)/2), continued_fraction(1 - b/3))
# 6. beside infinity, pi and other constants
d = NumberField(x^3 - 3*x + 1, 'd', embedding=0).gen()
print([s(f) for f in (lambda: d == oo, lambda: d in [oo, 1], lambda: d == I, lambda: bool(I == d), lambda: bool(I != d), lambda: bool(pi == d), lambda: bool(d != pi))])
print([s(f) for f in (lambda: d < oo, lambda: d > oo, lambda: oo > d, lambda: -oo < d, lambda: a < oo, lambda: d < 1.5, lambda: 1.5 < d, lambda: d < AA(2).sqrt(), lambda: d > AA(2).sqrt())])
print([s(f) for f in (lambda: bool(d > pi), lambda: bool(pi > d), lambda: bool(d < sqrt(2)), lambda: bool(sqrt(2) < d))])
# 7. cyclotomic fields of a large degree
z = CyclotomicField(101).gen()
print(CC(z + 2), z.n(100), (z^50 + 1/3).n(60), QQbar(CyclotomicField(7).gen() + 1/3), QuadraticField(1009).gen() == CyclotomicField(1009).gen())
print((QQbar.zeta(101)^101, QQbar.zeta(101)^50 == QQbar.zeta(101)^-51, QQbar.zeta(9)^3 == QQbar.zeta(3), sum(QQbar.zeta(7)^i for i in range(7))))
# 8. one number in several fields is one key of a dictionary
K = QuadraticField(5); a = K.gen(); i = QuadraticField(-1).gen(); w = QuadraticField(-3).gen(); r = QuadraticField(2).gen()
z3, z4, z5, z8, z24 = [CyclotomicField(m).gen() for m in (3, 4, 5, 8, 24)]
n8 = NumberField(x^4 + 1, 'n8', embedding=CC(1, 1)).gen()
for u, v in ((i, z4), (1 + i/2, 1 + z8^2/2), ((-1 + w)/2, z3), ((-1 + a)/4, (z5 + z5^4)/2), ((-1 - a)/2, z5^2 + z5^3), (r, z8 + z8^7), (r, z24^3 + z24^21), (n8 + 2, z8 + 2), (z8, z24^3), (n8 + n8^7, r), (i, -z4)):
    print((u == v, v == u, hash(u) == hash(v), len({u, v}), {u: 7}.get(v)))
print([(len({c^k for k in range(m)}), hash(c^2 + c) == hash(c*c + c)) for m in (7, 15, 101) for c in [CyclotomicField(m).gen()]])
# 9. beside AA the sum is in AA
print([parent(f()) for f in (lambda: a + AA(2), lambda: AA(2)/a, lambda: AA(2) - a, lambda: K(3) + AA(2), lambda: a + QQbar(2))])
