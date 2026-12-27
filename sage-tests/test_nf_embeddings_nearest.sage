# Which root embedding=z chooses for a z of every kind, decided exactly; elements of two embedded fields compared,
# divided and in gcd; matrices, continued fractions and square roots by the embedding.
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def s(f):
    try:
        return str(f()).replace(chr(10), ';')
    except Exception as e:
        return type(e).__name__
def value(f, z):
    try:
        g = NumberField(f, 'g', embedding=z()).gen(); c = CC(g)
        return '%.5f' % c.real() + ('%+.5fi' % c.imag() if c.imag() else '') + (' in RR' if g.n().parent() is RR else ' in CC')
    except Exception as e:
        return type(e).__name__
x = polygen(QQ, 'x')
# 1. fields of degree 2 to 6 and cyclotomic ones, by numbers of every kind
fs = (x^2 - 2, x^2 + 2, x^2 - x - 1, x^3 - 2, x^3 - 3*x + 1, 2*x^3 + x - 5, x^4 - 2, x^4 + 1, x^4 - 10*x^2 + 1, 3*x^4 - x + 1/2, x^5 - x - 1, x^6 - 3, x^6 + x^3 + 1)
r2 = QuadraticField(2, 'r2').gen(); i = QuadraticField(-1, 'i').gen(); c = NumberField(x^3 - 2, 'c', embedding=1).gen(); z8 = CyclotomicField(8).gen(); z9 = CyclotomicField(9).gen()
T = (('0', lambda: 0), ('-7/5', lambda: -7/5), ('1.3', lambda: 1.3), ('RDF', lambda: RDF(-1)), ('R200', lambda: RealField(200)(-1.25)), ('CC', lambda: CC(1, 1)), ('CC-', lambda: CC(-1, -0.5)), ('CC(1)', lambda: CC(1)), ('CDF', lambda: CDF(0, -1)),
     ('AA(1)', lambda: AA(1)), ('AA sqrt2', lambda: AA(2).sqrt()), ('AA -sqrt3', lambda: -AA(3).sqrt()), ('QQbar(-1)', lambda: QQbar(-1)), ('QQbar sqrt2', lambda: QQbar(2).sqrt()), ('QQbar I', lambda: QQbar(-1).sqrt()), ('QQbar zeta9', lambda: QQbar.zeta(9)),
     ('SR(1)', lambda: SR(1)), ('SR(-1/2)', lambda: SR(-1/2)), ('SR(I)', lambda: SR(I)), ('SR sqrt3', lambda: sqrt(3)), ('pi', lambda: pi),
     ('r2', lambda: r2), ('-r2 + 1', lambda: 1 - r2), ('field(1)', lambda: r2.parent()(1)), ('i', lambda: i), ('i field(1)', lambda: i.parent()(1)), ('c', lambda: c), ('-c', lambda: -c), ('z8', lambda: z8), ('z9^4', lambda: z9^4))
for t, z in T:
    print(t, '|', ', '.join(value(f, z) for f in fs))
# 2. a number of SR is a root or refused; the root it is
for f, z in ((x^2 - 2, sqrt(2)), (x^2 - 2, -sqrt(2)), (x^4 - 2, -SR(2)^(1/4)), (x^2 + 1, I), (x^2 + 1, -I), (x^2 + 2, I), (x^2 - x - 1, (1 - sqrt(5))/2)):
    print(f, z, s(lambda: NumberField(f, 'g', embedding=z)))
# 3. near and at equal distances
e = 1/10^300
for z in (e, -e, 1/10^2000, AA(2).sqrt()*e, -AA(2).sqrt()*e, QQbar(e)):
    print(CC(QuadraticField(3, embedding=z).gen()).real() > 0)
print([NumberField(x^2 - x - 1, 'g', embedding=1/2 + z).gen().n() > 0 for z in (0, e, -e)], [NumberField(x^2 + 2, 'g', embedding=QQbar(-1).sqrt()*z).gen().n().imag() > 0 for z in (e, -e)])
for f, z in ((x^4 - 2, CC(1, 1)), (x^4 - 2, CC(0)), (x^6 - 3, QQbar.zeta(3)), (x^6 - 3, QQbar.zeta(4)), (x^12 - 3, CC(1, 1)), (x^12 - 3, 0), (x^8 - 3, CC(1, 1)), (x^10 - 3, CC(0, 1)), (x^4 + 1, AA(3).sqrt()*QQbar(-1).sqrt()),
             (sum(x^k for k in range(17)), CC(0)), (sum(x^k for k in range(17)), CC(-1)), (sum(x^k for k in range(13)), QQbar.zeta(26)), ((x - 1/3)^4 - 2, CC(1/3, 2)), ((x - 1/2)^6 - 2, CC(1.5, 1)), (x^10 - x - 1, CC(-1))):
    print(f, '|', value(f, lambda: z))
# 4. roots of unity
for m in (5, 8, 12, 64, 101, 256, 360, 499, 512):
    z = CyclotomicField(m).gen(); v = z.n(100)
    print(m, abs(v^m - 1) < 1e-26, z.n(20), (z + z^(m - 1)).n(20).real(), QQbar.zeta(m)^m == 1, CC(z^2 + 1/2).real() < 3/2 + 1e-9)
print([(w.real(), w.imag(), w.conjugate()*w == 1) for w in (QQbar.zeta(8)^3, QQbar.zeta(12), QQbar.zeta(16)^5)])
# 5. the keywords
for f in (lambda: QuadraticField(2, embeding=-1), lambda: NumberField(x^3 - 2, 'c', embeding=1), lambda: NumberField([x^3 - 2, x^2 - 3], 'c', foo=1), lambda: NumberField(x^3 - 2, 'c', check=False), lambda: NumberField(x^3 - 2, 'c', maximize_at_primes=None)):
    print(s(f))
# 6. in SR the same root
d = NumberField(x^4 - 2, 'd', embedding=-1).gen(); h = NumberField(x^4 - 2, 'h', embedding=1).gen(); w = NumberField(x^4 - 2, 'w', embedding=d).gen(); v = NumberField(2*x^3 - 1/3, 'v', embedding=1).gen()
print(w.n(), SR(d), SR(h), SR(d).n(), SR(1 + d - d^2/3 + d^3).n(), SR(v).n(), d < 0, floor(d), 2.0^d)
u = NumberField(x^3 + 2, 'u', embedding=-1).gen(); t = NumberField(x^4 - 2, 't', embedding=d).gen()
print(s(lambda: SR(u).n().real()), s(lambda: SR(t)), s(lambda: SR(t).n()))
# 7. one element in another's field
a = QuadraticField(2, 'a').gen(); b = QuadraticField(8, 'b').gen(); y = z8 + z8^(-1); n = NumberField(x^2 - 3, 'n').gen(); q = QuadraticField(3, 'q').gen()
print(a == y, y <= a, a <= y, y >= a, a >= y, y < a, a < y, a < b, b < a, a <= b, b >= a + 1, s(lambda: a < q), s(lambda: a < n))
print(a//b, b//a, a.gcd(b), b.gcd(a), a.lcm(b), a.xgcd(b), a//z8, z8//a, gcd(a, z8), gcd(a - a, b - b), a//2, a//AA(2), AA(2)//a, s(lambda: a.gcd(n)), s(lambda: a//q))
# 8. square roots
H = NumberField(x^4 - 10*x^2 + 1, 'h', embedding=3); N = NumberField(x^4 - 10*x^2 + 1, 'h')
print([s(lambda: H(k).sqrt()) for k in (2, 3, 6, 5, 9/4, 2/3)], H(2).sqrt() + H.gen(), sqrt(H(2))^2, N(2).sqrt()^2, s(lambda: N(5).sqrt()), NumberField(x^4 - 2, 'd', embedding=-1)(2).sqrt(), NumberField(x^4 - x^2 + 4, 'f', embedding=CC(1, 1))(-3).sqrt().n())
# 9. matrices beside inexact numbers
K = a.parent(); A = matrix(K, [[a, 1], [0, 2]]); M = matrix([[a, 1], [0, a]]); Z = matrix(CyclotomicField(8), [[z8]])
for f in (lambda: A*RR('1.5'), lambda: RR('1.5')*A, lambda: A*float(1.5), lambda: (M*float(1.5)).base_ring(), lambda: (M*complex(0, 1)).base_ring(), lambda: (A*CC(0, 1)).base_ring(), lambda: A + RealField(30)(1), lambda: RealField(30)(1) - A, lambda: A/RealField(30)(3),
          lambda: Z*RealField(30)(2), lambda: A*matrix(RealField(30), [[1, 2], [3, 4]]), lambda: matrix(RealField(30), [[1, 2], [3, 4]])*A, lambda: (A + matrix(CDF, [[1, 2], [3, 4]])).base_ring(), lambda: matrix(N, [[1]])*RR(2)):
    print(s(f))
# 10. continued fractions
f = continued_fraction(a); g = continued_fraction(sqrt(2))
print(f.value(), g.value(), [continued_fraction(K(r)).value() for r in (1/10^15, 832040/514229, 7/3)], continued_fraction(K(832040/514229)), continued_fraction(n.parent()(7/3)), continued_fraction(AA(2).sqrt()), continued_fraction(AA(-5/7)), continued_fraction(QQbar(3).sqrt()))
print(f == g, s(lambda: len({f, g, continued_fraction(AA(2).sqrt()), continued_fraction(b/2), continued_fraction(sqrt(3))})), s(lambda: hash(f) == hash(g)))
