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
T('nb 1', lambda: [list(R.ideal(x, y^2).normal_basis(d)) for d in range(4)])
T('nb 2', lambda: (list(R.ideal(x, y^2).normal_basis()), list(R.ideal(x*y).normal_basis(3)), list(R.ideal(x^2, y^3).normal_basis(degree=2))))
T('nb 3', lambda: (list(R.ideal(R(1)).normal_basis()), list(R.ideal(R(0)).normal_basis(2))))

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
