# Multivariate polynomials: rings over rings of polynomials, constants in
# smaller rings and at matrices, ideals in two term orders, comparisons with
# numbers.
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def T(name, fun):
    try: print(name, '::', fun())
    except Exception as e: print(name, '::', type(e).__name__)

# An element of the base ring is a constant, not a variable by position.
A.<s,u> = QQ[]; B.<x,y> = A[]
T('base 1', lambda: (B(s), B(u), B(s*u), B(s^2) == s^2, B(s) == s, B(s*u + 3) - 3 == s*u))
T('base 2', lambda: (x + B(s) - s, (x*y).subs({x: B(s)}), B(s).degree(), B(s).is_constant()))
T('base 3', lambda: [g == x - s for g in B.ideal(x - B(s)).gens()])
T('base 4', lambda: (A(B(s)), A(B(7))))
T('base 5', lambda: (B(x), B(x*y + s*x) == x*y + s*x, B(QQ['x,y'].0)))
F = Frac(A); C = F['x,y']
T('base 6', lambda: (C(s) == s, C(1/s) == 1/s, C(s).degree(), s*C.0 - C.0*s))
A1.<w> = QQ[]; B1.<x1,y1> = A1[]
T('base 7', lambda: (B1(w), B1(w) == w, x1 + w - B1(w), A1['w','z'](w).degree()))
T('base 8', lambda: (QQ['x,y'](QQ['a,b'].0), QQ['x,y'](QQ['y,x'].0)))

# Division over a ring of polynomials stays in the ring.
B.<x,y> = A1[]; s = w
T('div 1', lambda: ((s*x).divides(x), (s*x).divides(s^2*x*y), (2*x).divides(x), (x + s).divides(x^2 - s^2)))
T('div 2', lambda: ((x + 1) % (s*x), (x + 1)//(s*x), ((s^2 + 1)*x).quo_rem(s*x), ((s^2 + 1)*x)//(s*x)))
T('div 3', lambda: ((x^2 - s^2)//(x + s) == x - s, (x^2 - s^2) % (x + s), (s*x*y + s*y)//(s*y)))
T('div 4', lambda: ((x/2 + s/3).denominator(), (x + s).denominator(), (x/s).parent() is Frac(A1)['x','y']))
T('div 5', lambda: ((x/2).parent() is B, x/s*s == x, (s*x)/s))
D.<t> = ZZ[]; E.<p,q> = D[]
T('div 6', lambda: ((q^3)//(3 - 5*q) == -q^2 - q - 1, p//E(2), (2*p).divides(p), (4*p)//2, (-7*q)//E(5)))
T('div 7', lambda: [(a, b, ((a*q).quo_rem(b*q + 1)[0])) for a in (1, 2, 3, 7, -1, -2, -3, -7) for b in (3, -3, 5, -5)])
T('div 8', lambda: [((a*t + c)*q).quo_rem(b*q + 1)[0].constant_coefficient() for a in (-8, -1, 1, 7) for c in (-3, -1, 1, 2) for b in (3, 5, -5)])
T('div 9', lambda: ((x*y + s).quo_rem(B(s)), B(s^2).divides(B(s^3)), B(s).divides(B(1))))
T('dim', lambda: (B.krull_dimension(), E.krull_dimension(), ZZ['a,b'].krull_dimension(), QQ['a,b'].krull_dimension(), A['x','y'].krull_dimension(), C.krull_dimension()))
T('ideal', lambda: (x + 1).reduce([s*x]))

# A constant is in the smaller ring.
R.<x,y> = QQ[]
T('in 1', lambda: [R(5) in K for K in (QQ, ZZ, RR, RDF, AA, QQbar, CC, GF(5), QuadraticField(2, 'a'))])
T('in 2', lambda: (x in QQ, R(1/2) in ZZ, R(1/2) in QQ, R(0) in ZZ, x - x in QQ))
T('in 3', lambda: (QQ['t'](5) in QQ, ZZ['t'](5) in ZZ, QQbar(2) in QQ, QQbar(2).sqrt() in QQ, QQbar['x,y'].0 in R))
T('in 4', lambda: (Frac(R)(2) in QQ, x/y in QQ, Frac(R)(1/2) in ZZ, Frac(ZZ['x,y'])(3) in ZZ))
T('in 5', lambda: (GF(5)['x,y'](2) in GF(5), GF(5)['x,y'](2) in QQ, ZZ['x,y'](7) in GF(5), R.quotient(R.ideal(x^2))(3) in QQ))
X = QQ['x'].0
T('in 6', lambda: (X in QQ['x'], X in QQ['y'], X in ZZ['x'], X/2 in ZZ['x'], X in GF(5)['x'], X in GF(5)['y'], ZZ['x'].0 in GF(5)['x']))
T('in 7', lambda: (QQ['x'](3) in QQ['y'], 3 in QQ['y'], 1/2 in ZZ['y'], 'x' in QQ['x'], [1, 2] in QQ['x'], R(3) in QQ['x'], X in R, x in QQ['x']))
T('in 8', lambda: (GF(5)['x'].0 in GF(5)['y'], GF(5)['x'].0 in GF(7)['x'], GF(5)['x'].0 in GF(5)['x'], Frac(QQ['x']).0 in QQ['x'], Frac(QQ['x']).0 in QQ['y']))

# A constant at matrices and at elements of other rings.
M = matrix(QQ, 2, [1, 1, 0, 1])
T('at 1', lambda: (R(3)(M, M), R(0)(M, M), x(M, M), (x*y + 1)(M, M)))
T('at 2', lambda: (ZZ['x,y'](12)(GF(5)(2), GF(5)(3)), R(1/3)(1.5, 1.5), x(2, 1.5), R(3)(1, 2), R(3)(x, y).parent() is R))
T('at 3', lambda: (R(3)(1, 2).parent(), ZZ['x,y'](3)(1/2, 1).parent(), R(3)(RDF(1), 1).parent(), R(3)(AA(1), 1).parent()))
T('at 4', lambda: (R(3)(GF(5)(1), 1),))

# The monomials of a normal basis in one degree.
T('nb 1', lambda: [R.ideal(x, y^2).normal_basis(d) for d in range(4)])
T('nb 2', lambda: (R.ideal(x, y^2).normal_basis(), R.ideal(x*y).normal_basis(3), R.ideal(x^2, y^3).normal_basis(degree=2)))
T('nb 3', lambda: (R.ideal(R(1)).normal_basis(), R.ideal(R(0)).normal_basis(2)))

# Ideals in two term orders.
L = PolynomialRing(QQ, 'x,y', order='lex'); a, b = L.gens()
T('order 1', lambda: (R.ideal(x) == L.ideal(a), R.ideal(x) != L.ideal(a), R.ideal(x) == L.ideal(b), L.ideal(a^2 - b, b^2 - a) == R.ideal(y^2 - x, x^2 - y)))
T('order 2', lambda: (R.ideal(x) == GF(5)['x,y'].ideal(GF(5)['x,y'].0), R.ideal(x) == QQ['x,z'].ideal(QQ['x,z'].0)))

# Numbers and polynomials compare alike from both sides.
K.<c> = QuadraticField(2); S.<v,z> = K[]
T('eq 1', lambda: (c == S(c), S(c) == c, c != S(c), S(c) in [c], K(1) == v/v, c == v, K(2) == S(c)))
T('eq 2', lambda: (CDF(2) == R(2), R(2) == CDF(2), CDF(2) == x, CyclotomicField(5).gen() == CyclotomicField(5)['x,y'](CyclotomicField(5).gen())))
for P in (QQ['t'], ZZ['t']):
    T('eq 3', lambda: [P(2) == G(2) for G in (RR, RDF, CC, CDF, AA, QQbar, RIF, RealField(100), ComplexField(100), Qp(5))])
    T('eq 4', lambda: [G(2) == P(2) for G in (RR, RDF, CC, CDF, AA, QQbar, RIF, RealField(100), ComplexField(100), Qp(5))])
    T('eq 5', lambda: (P(2) == 2.0, 2.0 == P(2), P(2) != 2.0, P(2) == 2.5, P.gen() == 2.0, P(2) in [2.0], P(0) == 0.0, P(7) == GF(5)(2)))
T('eq 6', lambda: (K['t'](2) == '2', '2' == K['t'](2), K['t'](2) != '2', QQ['t'](2) == '2', R(2) == '2', QQ['s']['t'](2) == '2', K['t'](2) == 2))

# Elements of the base ring are no units.
B.<x,y> = A1[]
T('gcd 1', lambda: (gcd(s*x, s*y), gcd(B(s), B(s^2)), gcd(s*x^2, x), gcd(6*t*p, 4*p), gcd(E(6*t), E(4)), gcd(x + 1, x^2 - 1)))
T('gcd 2', lambda: ((s*x)/(s*y), (s*x + s)/(s*y), (x^2 - 1)/(x + 1) == x - 1, (2*p)/(4*q), s/x, x/y))
T('factor', lambda: (list((s*x).factor()), list(x.factor()), B(6).factor(), list((x^2 - 1).factor()) == [(x - 1, 1), (x + 1, 1)]))

# Coefficients of ZZ[t] that don't divide: ties and quotients that round to 0, all variables together.
T('div 10', lambda: ((q^2).quo_rem(2*q + 1) == (-1, q^2 + 2*q + 1), (q^2)//(p + q) == q - p, (-3*q^2)//(2*q + 3) == 3 - 2*q, (t*q)//(2*q + 1), (2*t*q)//(4*q + 1)))
T('div 11', lambda: [(a, b, d, k) for a in range(-3, 4) for b in (-4, -2, 2, 4) for d in (0, 1, 3) for k in (1, 2, 3)
                     if (a*q^k)//(b*q + d) != (a*y^k)//(b*y + d) and 0 or ((a*q^k).quo_rem(b*q + d)[0](1, 1) + 2*(a*q^k).quo_rem(b*q + d)[1](1, 1)) % 5 == 1])
T('div 12', lambda: ((t^2*p*q + 3*p - t)//(2*t*p + q), ((7*t^2 + 2*t - 1)*p*q - 8*p + 5*q - 6)//((-3*t + 4)*p + (-t + 3)*q - t^2 - 4*t - 1) == -7*p*q))
# Over the fractions of QQ[s] the terms divide in the order of the ring.
F = Frac(A1); U.<h,j> = F[]; g = F(s)
T('frac 1', lambda: (j//(h + g*j), j % (h + g*j), (h*j + j^2)//(j + g) == h + j - g, (h^2 - g^2*j^2)//(h - g*j) == h + g*j))
P.<w1,z1> = QQ[]; G = Frac(P); W.<m,n> = G[]
T('frac 2', lambda: ((m/G(2*w1) + n/G(4*w1)).denominator(), (n/G(4*w1) + m/G(2*w1)).denominator(), (m/G(2*w1)).denominator(), (h/(2*g) + j/(g + 1)).denominator(), (h - h).denominator()))
T('frac 3', lambda: [Frac(B)(1/s) in K for K in (QQ, ZZ, RR, CDF, AA, GF(5), QuadraticField(2, 'a'))] + [1/B(s) in QQ, B(2*s)/B(s) in QQ, 1/E(3) in QQ, 1/E(3) in ZZ, 1/E(t) in QQ])
T('frac 4', lambda: [Frac(GF(5)['x,y'])(2) in K for K in (GF(5), GF(25, 'b'), GF(7), ZZ)] + [Frac(ZZ['t'])(2) in K for K in (GF(5), GF(25, 'b'), Zmod(6), ZZ)])

# Values at matrices are where the ring and all the arguments meet.
I2 = identity_matrix(ZZ, 2); R.<x,y> = QQ[]
T('at 5', lambda: R(3)(M, GF(5)(1)))
T('at 6', lambda: (R(3)(M, I2) == 3*I2, R(3)(1, M) == 3*I2, R(0)(I2, 1).base_ring(), R(1/2)(I2, I2).base_ring(), x(I2, 1).base_ring(), x(2, M) == 2*I2))
T('at 7', lambda: R(0)(matrix(QQ, 2, 3), 1))
T('at 8', lambda: R(3)(M, identity_matrix(QQ, 3)))
T('at 9', lambda: (B.0(2, M), B.1(M, 2) == 2, (x*y + 2)(M, 1/2) == 1/2*M + 2, GF(5)['x,y'](7)(identity_matrix(GF(5), 2), 1) == 2))
T('at 10', lambda: (R(3)(M, RDF(1)).base_ring(), R(3)(I2, RR(1)).base_ring(), S(c)(M, 1).base_ring() is K))

# CDF(sqrt(2)) in Sage is not the double nearest to it (nor is RR(c) for c = sqrt(2), so the row for RR takes sqrt(3)).
T('eq 7', lambda: (CDF(2).sqrt() == S(c), S(1/2) == CDF(1/2), CDF(1/2) == S(1/2), CDF(1/3) == R(1/3), CDF(2) == Frac(R)(2), CDF(2) == AA['x,y'](2), QuadraticField(3).gen() == RR['x,y'](RR(3).sqrt()), K(2) == RR['x,y'](2)))
T('eq 9', lambda: [z == w for z in (B(3), Frac(B)(3), U(3), Frac(U)(3), h, Frac(B)(1/s)) for w in (CDF(3), CDF(0), K(3), c)])
T('eq 10', lambda: [w == z for z in (B(3), Frac(B)(3), U(3), Frac(U)(3), Frac(E)(3), h, Frac(B)(1/s)) for w in (CDF(3), CDF(0), K(3), c)])
T('eq 8', lambda: (RIF(2) == QQ['t'](2), RIF(2) != QQ['t'](2), QQ['t'](2) != RIF(2)))

# Normal bases are sequences.
T('nb 4', lambda: (R.ideal(x^2, y^3).normal_basis(2).ring() is R, R.ideal(x^2, y^3).normal_basis().ring() is R, R.ideal(x^2, y^3).normal_basis(2).ideal() == R.ideal(x*y, y^2), R.ideal(R(1)).normal_basis(2).ring() is R))
T('nb 5', lambda: (R.ideal(x^2, y^3).normal_basis(2), R.ideal(x*y).normal_basis(18), R.ideal(R(0)).normal_basis(18), R.ideal(R(0)).normal_basis(19)))

# What Sage refuses over a ring of polynomials.
import contextlib, io
def err(f):
    with contextlib.redirect_stdout(io.StringIO()):  # (Sage warns of its slow Groebner bases)
        try: return f()
        except Exception as e: return type(e).__name__, str(e)
J = B.ideal(s*B.0)
T('ideal 2', lambda: [err(f) for f in (lambda: J.elimination_ideal([B.0]), lambda: J.dimension(), lambda: J.normal_basis(2), lambda: J.vector_space_dimension(), lambda: J.groebner_basis(), lambda: J.reduce(B.0), lambda: J.basis_is_groebner(), lambda: B.quotient(J)(B.0))])
T('ideal 3', lambda: [err(f)[0] for f in (lambda: J.intersection(B.ideal(B.1)), lambda: J.quotient(B.ideal(B.1)))])

# division over polynomials with inexact coefficients, and of those polynomials
def divided(n, f):
    try:
        print(n, '->', f())
    except Exception as e:
        print(n, '->', type(e).__name__)

for k in (RR, RDF, CC):
    B = k['s']; s = B.gen()
    for a, b in ((s, 2), (s^2 + 1, s - 1), (s^3 + 2*s + 1, 3*s^2 + 1), (B(3), B(2)), (B(3), s), (B(0), s), (5, s), (s^2 + 1, 1/3), (s, B(0))):
        divided(f'{k}: {a} by {b}', lambda: (a // b, a % b, B(a).quo_rem(b), divmod(a, b)))
    divided(f'{k}: divides', lambda: (s.divides(B(0)), B(0).divides(s), s.divides(B(3)), B(2).divides(s)))
    R = B['x,y']; x, y = R.gens()
    divided(f'{k}: x by x', lambda: (x // x, x % x, x.quo_rem(x), x.divides(x), x.divides(y), (x - 1).divides(x^2 - 1)))
    divided(f'{k}: by x', lambda: ((s*x*y + y) // x, (s*x*y + y) % x, ((x + 1)*(y + 3)).quo_rem(x)))
A = QQ['s']['x,y']; x, y = A.gens(); s = A.base_ring().gen()
X, Y = RR['x,y'].gens()
for f in ((x + 1)*(y + 3), s*x*y + x + 1, s*x^2):
    for g in (X, X*Y):
        divided(f'{f} by {g} over RR', lambda: (f // g, f % g, f.divides(g)))
# the zero ideal, units and generators in a local term order over a ring of polynomials; normal_basis needs a field
for B in (QQ['s'], ZZ['t'], GF(7)['r'], QQ['a,b']):
    for o in ('negdegrevlex', 'neglex'):
        Rl = PolynomialRing(B, 'x,y', order=o); xl, yl = Rl.gens(); Z = Rl.ideal(0); X = Rl.ideal(xl)
        T('local 0', lambda: (xl in Z, 1 in Z, xl + 1 in Z, Z <= Z, Z == Z, Z == Rl.ideal(0, 0), Z.is_zero()))
        T('local 1', lambda: (Rl.ideal(1).is_one(), Rl.ideal(1) <= Rl.ideal(1), X <= X, X == X))
R6 = PolynomialRing(Zmod(6), 'x,y'); x6, y6 = R6.gens()
for g in ([x6, y6], [x6^2, y6^2], [2*x6, 3*y6], [R6(1)]): T('Z6 nb', lambda: [err(lambda: R6.ideal(g).normal_basis(d)) for d in (0, 1, 2)])
# constants of a quotient ring, and of a ramified extension of the p-adic integers
P3 = QQ['x,y']; Q3 = P3.quotient(P3.ideal(P3.gen(0)^2)); T('in 6', lambda: [Q3(c) in K for c in (3, 1/2, P3.gen(0), P3.gen(0)^2) for K in (ZZ, QQ, RR, AA, GF(5))])
W = Zp(5, 10).extension(ZZ['t'].gen()^2 - 5, names='w'); T('in 7', lambda: [c in W for c in (1, 1/2, W.gen(), 0.5, RR(1), 1/5)])
T('in 8', lambda: [Q3(c) in K for c in (0, 3, 1/2) for K in (QQ['t'], QQ['x'], QQ['x,y'], Frac(P3), LaurentSeriesRing(QQ, 't'), PowerSeriesRing(QQ, 't'))] + [Q3(3) in QQ['s']['x,y']])
T('in 9', lambda: [c in W for c in (QQ['x,y'](2), ZZ['x,y'](2), QQ['x,y'](0), Frac(QQ['x'])(2), Frac(QQ['x,y'])(2), QQ['s']['x'](2), QQ['s']['x'](0), QQ['x'](2), Q3(3))])
# an element of a number field and a constant polynomial with inexact coefficients, on both sides of == and !=
def sides(e, f): return (e == f, f == e, e != f, f != e)
Ki = QuadraticField(-1, 'i'); K2 = QuadraticField(2, 'a'); K3 = NumberField(QQ['z']([-2, 0, 0, 1]), 'c', embedding=RR(1.26)); K0 = NumberField(QQ['z']([-2, 0, 1]), 'd')
for K, Bs in ((Ki, (CC, CDF, ComplexField(100))), (K2, (RR, RDF, RealField(100), CC)), (K3, (RR, RDF, CC)), (K0, (RR, CC))):
    g = K.gen()
    for B in Bs:
        for v in ('x', 'x,y'):
            R = B[v]
            for e in (g, g/3, g + 1, K(2), K(1)/3)[3 if K is K0 else 0:]:
                T(f'eq {v} {e} {B}', lambda: (sides(e, R(e)), sides(e, R(2)), sides(e, R(e) + R.gen(0))))
        T(f'eq F {g} {B}', lambda: sides(g, Frac(B['x,y'])(g)))
f = CC['x,y'](Ki.gen()); T('eq CC', lambda: (Ki.gen() == f, f == Ki.gen(), Ki.gen() == CC(Ki.gen()), Ki.gen() == Frac(CC['x,y'])(Ki.gen()), Ki.gen() == CC['x,y'](CC(0, 1.0000001))))
