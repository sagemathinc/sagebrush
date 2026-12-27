# QuadraticField(D, embedding=z) and NumberField(f, embedding=z): the generator is the root nearest to z
# (embedding= was dropped without a word, so QuadraticField(5, embedding=-2.2) had a = +sqrt(5)), and what
# an element of a field with an embedding is as a number (RR(a), a + 1.5, a.n(), ... were refused).
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def s(f):
    try:
        return repr(f()).replace(chr(10), ';')
    except Exception as e:
        return type(e).__name__
x = polygen(QQ, 'x')
# 1. which root
for D in (5, 12, -1, -3, -4):
    for t, e in (('True', True), ('False', False), ('None', None), ('1', 1), ('-1', -1), ('0', 0), ('2.2', 2.2), ('-2.2', -2.2), ('1/2', 1/2),
                 ('CC(1,1)', CC(1, 1)), ('CC(1,-1)', CC(1, -1)), ('CC(0,-5)', CC(0, -5)), ('RDF(-3)', RDF(-3)), ('sqrt', QQbar(D).sqrt()),
                 ('-sqrt', -QQbar(D).sqrt()), ('AA(2)', AA(2)), ('QQbar(I)', QQbar(I)), ('RealField(100)(-2)', RealField(100)(-2)), ('CDF(3,-1)', CDF(3, -1))):
        print(D, t, s(lambda: QuadraticField(D, embedding=e)))
    for t, e in (('I', I), ('-I', -I), ('symbolic sqrt', sqrt(SR(D))), ('minus it', -sqrt(SR(D))), ('sqrt(7)', sqrt(7)), ('pi', pi), ('oo', oo), ('nan', RR('nan')),
                 ('RIF(-2.3,-2.2)', RIF(-2.3, -2.2)), ('RIF(0,1)', RIF(0, 1)), ('text', 'x'), ('float', float(-2))):
        print(D, t, s(lambda: CC(QuadraticField(D, embedding=e).gen())))
fs = (x^2 - 5, x^2 - x - 1, x^2 + x + 1, x^3 - 2, x^3 - 3*x + 1, x^4 + 1, 2*x^2 - 3, x^2 - 1/2, x^4 - 10*x^2 + 1, x^5 - x - 1, 4*x^3 - 3*x + 1/3)
for f in fs:
    for e in (None, 1.2, -1.2, 0, CC(0, 1), CC(-1, -1), CC(0, -2), RR(100), -1, AA(5).sqrt(), -AA(5).sqrt(), f.roots(QQbar)[0][0], f.roots(QQbar)[-1][0]):
        print(f, e, s(lambda: NumberField(f, 'c', embedding=e)))
# 2. the field: its embedding is part of it, and its elements meet by their values
K = QuadraticField(5, embedding=-2.2); a = K.gen(); L = QuadraticField(5); b = L.gen()
print(K == L, K is QuadraticField(5, embedding=-1), L is QuadraticField(5, embedding=3), QuadraticField(5, embedding=None) == NumberField(x^2 - 5, 'a'))
print(a < 0, b > 0, a + sqrt(5), b + sqrt(5), a == -sqrt(5), b == sqrt(5), a == AA(5).sqrt(), b == AA(5).sqrt(), abs(a), abs(1 + a), floor(a), ceil(a), round(a))
print(a.sign(), K(3).sign(), max(a, 1), sorted([a, K(0), K(-3), 1 + a]), SR(a), SR((1 + a)/2), sqrt(6 - 2*a) == 1 - sqrt(5), bool(a^2 == 5))
K.<g> = NumberField(x^2 - x - 1, embedding=-0.6); print(g, RR(g), g^10, RR(g^10), g < 0, abs(g), SR(g), K((1 - sqrt(5))/2), K(sqrt(5)), g == (1 - sqrt(5))/2)
K.<g> = NumberField(x^2 - x - 1, embedding=1.6); print(g, RR(g), g^10, RR(g^10), g < 0, abs(g), SR(g), K((1 - sqrt(5))/2), K(sqrt(5)), g == (1 + sqrt(5))/2)
K.<c> = NumberField(x^3 - 3*x + 1, embedding=0); print(c > 0, c < 1/2, c - 1 < 0, floor(10*c), ceil(10*c), round(10*c), sorted([c, c^2, 1 - c, K(0)]), abs(c - 1), (c - 1).abs(), (c^2 - 3).sign())
K.<c> = NumberField(x^3 - 2, embedding=1); print(SR(c), SR(1 + c^2/3), c == 2^(1/3), c + sqrt(2), AA(c), AA(c)^3 == 2, c < 1.5, c > 5/4, c*AA(2))
K.<c> = NumberField(4*x^3 - 3*x + 1/3, embedding=0); print(4*c^3 - 3*c + 1/3, c.n(), 4*c.n(200)^3 - 3*c.n(200) + 1/3 < 1e-50)
# 3. as numbers
def values(K):
    b = K.gen()
    print(K)
    for t, f in (('RR', lambda: RR(b)), ('CC', lambda: CC(b)), ('RealField(100)', lambda: RealField(100)(b)), ('ComplexField(100)', lambda: ComplexField(100)(b)), ('RIF', lambda: RIF(b)),
                 ('b + RR(1)', lambda: b + RR(1)), ('RR(1) - b', lambda: RR(1) - b), ('b + 1.5', lambda: b + 1.5), ('b + CC(1, 1)', lambda: b + CC(1, 1)), ('b/RDF(2)', lambda: b/RDF(2)), ('RR(2)/b', lambda: RR(2)/b),
                 ('RealField(100)(3)*b', lambda: RealField(100)(3)*b), ('b.n()', lambda: b.n()), ('b.n(100)', lambda: b.n(100)), ('b.n(digits=30)', lambda: b.n(digits=30)), ('N(1/b, 80)', lambda: N(1/b, 80)),
                 ('b == QQbar(b)', lambda: b == QQbar(b)), ('b == RR(1)', lambda: b == RR(1)), ('b == b.n()', lambda: b == b.n()), ('b != RR(1)', lambda: b != RR(1)),
                 ('matrix', lambda: matrix([[b, 1]]).change_ring(RR)), ('matrix CC', lambda: matrix([[b, 1]]).change_ring(CC)), ('vector', lambda: vector([b, 1]).n()),
                 ('polynomial', lambda: (b*polygen(K, 't') + 1).change_ring(CC)), ('polynomial RR', lambda: (b*polygen(K, 't') + 1).change_ring(RR)), ('AA', lambda: AA(b)),
                 ('(b^2 + b + 1).n()', lambda: (b^2 + b + 1).n()), ('b in RR', lambda: b in RR), ('b in CC', lambda: b in CC), ('RR(b/2 + 1/3)', lambda: RR(b/2 + 1/3)), ('int(b)', lambda: int(b)), ('QQ(b)', lambda: QQ(b)),
                 ('2^b', lambda: 2^b), ('2.0^b', lambda: 2.0^b), ('exp(b.n())', lambda: exp(b.n())), ('RR(K(2))', lambda: RR(K(2)))):
        print('  ', t, '|', s(f))
for K in (QuadraticField(5), QuadraticField(5, embedding=-1), QuadraticField(-5), QuadraticField(-1, embedding=CC(0, -1)), QuadraticField(5, embedding=None), NumberField(x^2 - 5, 'b'), CyclotomicField(5),
          NumberField(2*x^2 - 3, 'b', embedding=-1), NumberField(-x^2 + 5, 'b', embedding=-3), NumberField(x^2 + x + 1, 'b', embedding=CC(0, -1)), NumberField(x^4 - 10*x^2 + 1, 'b', embedding=-3),
          NumberField(x^3 - 2, 'b', embedding=1), NumberField(x^3 - 2, 'b', embedding=CC(0, 1)), QQ[sqrt(2)], QQ[-sqrt(2)], QQ[2^(1/3)]):
    values(K)
# the nearest double, or number of the field: no other of its numbers is closer (the squares and cubes decide)
def nearest(v, n, c):
    v = v.exact_rational(); u = v*2^-52
    return all(sgn((v + t*u)^n - c) == t for t in (1, -1))
for K, n, c in ((QuadraticField(2), 2, 2), (QuadraticField(3), 2, 3), (QuadraticField(5), 2, 5), (NumberField(x^3 - 2, 'b', embedding=1), 3, 2), (NumberField(x^3 - 7, 'b', embedding=1), 3, 7), (NumberField(x^4 - 11, 'b', embedding=1), 4, 11)):
    v = RR(K.gen()); q = v.exact_rational(); h = v.ulp().exact_rational()/2
    print(c, n, (q - h)^n < c < (q + h)^n, RR(float(K.gen())) == v, RR(RDF(K.gen())) == v)
# 4. elements of two fields with embeddings are numbers: one that lies in the other's field goes there
a = QuadraticField(2, 'a').gen(); b = QuadraticField(8, 'b').gen(); q = NumberField(x^4 - 2, 'q', embedding=1).gen(); r = NumberField(x^4 - 2, 'r', embedding=-1).gen()
m = QuadraticField(2, 'a', embedding=-1).gen(); i = QuadraticField(-1, 'i').gen(); w = NumberField(x^2 + x + 1, 'w', embedding=CC(0, 1)).gen(); z = CyclotomicField(24).gen()
h = NumberField(x^2 - 1/2, 'h', embedding=1).gen(); g = NumberField(4*x^2 - 4*x - 7, 'g', embedding=2).gen(); n = NumberField(x^2 - 2, 'n').gen()
E = (a, b, m, h, g, a + 1, i, w, z^3 + z^-3, z^6, z^8, q, q^2, r, r^2, n)
for u in E:
    print(u, [int(u == v) for v in E], [int(v != u) for v in E], [int(v.parent().has_coerce_map_from(u.parent())) for v in E[:11]])
    print(' ', [s(lambda: u + v) for v in E[:11]], [s(lambda: v/u) for v in E[:11]])
    print(' ', [s(lambda: v.parent()(u)) for v in E[:6]], [int(u in v.parent()) for v in E[:3]])
print([hash(u) == hash(v) for u in (a, b, m, h, g, i, w, q^2, r^2) for v in (a, b, m, h, g, i, w, q^2, r^2) if u == v], len(set((a, b/2, 2*h, -m, q^2))))
for e in (i, i + 1, 2*i + 3, w, w + 1, 2*w + 3, w - 1, 5*i, z, z + 1, q, r, r - 2):
    print(e, abs(e), e.abs(), bool(sqrt(e^2) == abs(e)), CC(sqrt(e^2)))
