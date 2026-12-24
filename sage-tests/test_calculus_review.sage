# Edge cases of ranges, continued fractions, substitution, coefficients,
# radicals, and arithmetic between different parents
from itertools import islice
x, y = var('x y')
def T(name, f):
    try:
        print(name, f())
    except Exception as e:
        print(name, type(e).__name__)

# the value of a list's fraction is its quotients'
T("cf", lambda: (continued_fraction([0, 2], 3).value(), continued_fraction([1, 2, 3], 10).value(), continued_fraction([3]).value().parent()))
T("cf order", lambda: continued_fraction(1/2) < (0, 3))
T("cf order", lambda: (0, 3) > continued_fraction(1/2))
T("cf order", lambda: sorted([continued_fraction(1/2), continued_fraction(1/3)]))

# radicals, by value
def V(f, *pts):
    g = f.canonicalize_radical()
    return [bool(abs(CC(f.subs(x=a, y=b)) - CC(g.subs(x=a, y=b))) < 1e-9) for a, b in pts]
T("radical", lambda: sqrt(-y/x).canonicalize_radical())
T("radical", lambda: sqrt(-y/x).canonicalize_radical().subs(x=1, y=1))
T("radical", lambda: (sqrt(-x)*sqrt(-y)*sqrt(-x*y)).canonicalize_radical())
T("radical", lambda: (sqrt(-x)*sqrt(-y)*sqrt(-x*y)).canonicalize_radical().subs(x=-1, y=1))
T("radical", lambda: sqrt(-x*sqrt(-x)).canonicalize_radical())
T("radical", lambda: sqrt(-x*sqrt(-x)).canonicalize_radical().subs(x=-1))
T("radical", lambda: sqrt(-x*sqrt(-x*sqrt(-x))).canonicalize_radical())
T("radical", lambda: (sqrt(-x*y)*sqrt(-x)*sqrt(y)).canonicalize_radical())
T("radical", lambda: (sqrt(-x)*sqrt(-y/x)).canonicalize_radical())
T("radical", lambda: V(sqrt(x*sqrt(-x)), (2/3, 1), (-2/3, 1)))
T("radical", lambda: V(sqrt(-1/x^3), (2/3, 1), (-2/3, 1)))
T("radical", lambda: V(sqrt(-x/sqrt(-x)), (2/3, 1), (-2/3, 1)))
T("radical", lambda: V(sqrt(-x*y)*sqrt(-x), (2/3, 1), (-2/3, 1), (2/3, -1)))

# exponents and orders that are real numbers
T("coefficient", lambda: ((x^2).coefficient(x, RealField(100)(2) - 2^-60), (x^2).coefficient(x, RealField(100)(2))))
T("coefficient", lambda: ((x^2).coefficient(x, 2.000000000000000), (2*x^2).coefficient(x, 2.500000000000000000000), (x^2).coefficient(x, CC(2))))
T("coefficient", lambda: ((x^(1/3)).coefficient(x, 1/3.), (x^(RealField(100)(1)/3)).coefficient(x, 1/3.), (x^pi).coefficient(x, pi.n())))
T("taylor", lambda: (taylor(sin(x), x, 0, 3.000000000000000), taylor(sin(x), x, 0, RealField(100)(3))))
T("taylor", lambda: taylor(sin(x), x, 0, 3.500000000000000000))
T("taylor", lambda: (taylor(sin(x), (x, 0), 0), taylor(exp(x), (x, 0), 2)))
T("coefficients", lambda: (x^0.5 + 1 + x).coefficients(x))
T("coefficients", lambda: (x^0.5 + x^(1/3) + 1 + x).coefficients(x))
T("coefficients", lambda: (x^-0.5 + 1 + x).coefficients(x))
T("coefficients", lambda: (x^pi + x^3 + x^4).coefficients(x))
T("dense", lambda: ((x^2*sin(x)).coefficients(x, sparse=False), (x^2*sin(x) + x + 3).list(x), sin(x).list(x)))
T("dense", lambda: (x^2.0 + x).coefficients(x, sparse=False))
T("dense", lambda: (1/x + x).coefficients(x, sparse=False))
T("dense", lambda: sqrt(x).coefficients(x, sparse=False))

# None is a substitution only as the first argument
T("subs", lambda: (x.subs(None), x.subs(None, x=2), x.subs(None, x == 1)))
T("subs", lambda: x.subs([None]))
T("subs", lambda: x.subs(x == 1, None))
T("subs", lambda: x.subs({x: 1}, None))
T("subs", lambda: x.subs(None, None))

# logarithms to a base that is or isn't 1
T("log", lambda: (RR(0).log(7/8), RR(0).log(AA(7/8)), RR(2).log(RealField(100)(1)), RealField(2)(0).log(RealField(2)(7/8))))

# ranges
T("iter", lambda: (list(islice((1, 1..), 5)), list(islice((1/2, 1/2..), 3))))
T("iter", lambda: list(islice((1..5, step=0), 3)))
T("symbolic", lambda: (srange(0, -5*x, 2*x), srange(0, 5*x, 2*x), srange(0, 5*x, 2*x, include_endpoint=True)))
T("symbolic", lambda: (srange(0, 4*x, 2*x), srange(0, 4*x, 2*x, include_endpoint=True), srange(0, x/2, x), srange(0, sqrt(2)*x, x), srange(0, pi*x, x)))
T("symbolic", lambda: ([0, 2*x..5*x], [0, 2*x..6*x], srange(x, x + 5/2)))
T("symbolic", lambda: srange(x, y))
T("polynomial", lambda: srange(0, 5*QQ['t'].gen(), 2*QQ['t'].gen()))
T("keywords", lambda: srange(0, 4, check=True))
T("keywords", lambda: srange(0, 4, 1, None, True))
T("keywords", lambda: list(xsrange(0, 4, check=True)))
T("coerce", lambda: (srange(0, 4, coerce=False), srange(4, coerce=False), list(xsrange(0, 4, coerce=False))))
T("coerce", lambda: [parent(t) for t in srange(1, 4, 1/2, coerce=False)])
T("coerce", lambda: (srange(0, 1, 0.25, coerce=False), srange(0, 2, 0.5, coerce=False, include_endpoint=True), srange(0, 4, 1, RR, coerce=False)))
T("infinite", lambda: list(xsrange(1, RR('-infinity'))))
T("infinite", lambda: srange(1, RR('+infinity')))
T("infinite", lambda: srange(1, RDF('infinity')))
T("infinite", lambda: srange(1, oo))
T("infinite", lambda: [0..RR('+infinity')])

# algebraic numbers
T("round", lambda: [hasattr(QQbar(I), f) for f in ("round", "floor", "ceil", "trunc")])
T("round", lambda: QQbar(I).round())
T("round", lambda: round(QQbar(5/2)))
T("round", lambda: (AA(5/2).round(), AA(2).sqrt().trunc(), floor(QQbar(5/2)), ceil(QQbar(2).sqrt())))

# a fraction or a power series times a vector
g = 1/GF(5)['t'].gen()
w = vector(GF(5), [1, 2])
T("fraction", lambda: ((g*w).base_ring() == g.parent(), (g*w).parent()))
T("fraction", lambda: ((g*w).dot_product(w), w.dot_product(g*w), (g*w)*(g*w), (g*w)*w, w*g))
T("fraction", lambda: (g*w + g*w, g*w + w, w + g*w, g*w - g*w, -(g*w), (g*w)/g, sum([g*w]*3), g*w == g*w, (g*w).is_zero()))
T("fraction", lambda: ((g*w)*matrix(GF(5), 2, [1, 2, 3, 4]), matrix(GF(5), 2, [1, 2, 3, 4])*(g*w)))
q = 1/QQ['t'].gen()
T("fraction", lambda: ((q*vector(ZZ, [1, 2])).parent(), (q*vector(QQ, [1, 2])).dot_product(vector(QQ, [1, 3])), vector([q, q^2]).base_ring()))
T("fraction", lambda: q*vector(GF(5), [1, 2]))
T("fraction", lambda: vector([q, g]))
z = ZZ[['t']].gen()
for B in (GF(5), Zmod(6), GF(9, 'a'), QQ, ZZ):
    T("series", lambda: (z*vector(B, [1, 2]), vector(B, [1, 2])*z, (z*vector(B, [1, 2])).base_ring()))
T("series", lambda: QQ[['t']].gen()*vector(GF(5), [1, 2]))
T("series", lambda: GF(5)[['t']].gen()*vector(GF(7), [1, 7]))
T("series", lambda: GF(5)[['t']].gen()*GF(7)(1))
T("series", lambda: (z*GF(9, 'a').gen(), QQ[['t']].gen()*GF(5)(2), Zmod(6)[['t']].gen()*GF(3)(2)))
T("series", lambda: ((z*vector(ZZ, [1, 2]))/2, (z*vector(ZZ, [1, 2])).dot_product(vector(ZZ, [1, 3]))))
T("quotient", lambda: z/Zmod(6)['t'](5))
T("quotient", lambda: Zmod(6)[['t']].gen()/Zmod(6)['t'](5))
T("quotient", lambda: (z/GF(5)['t'](2), z/GF(5)(2), z/Zmod(6)(5), Zmod(6)[['t']].gen()/5))

# division by an exact zero
for M in (matrix(RR, [[1]]), matrix(RDF, [[1]]), matrix(CC, [[1]]), matrix(QQ, [[1]]), vector(RR, [1]), vector(CDF, [1])):
    for c in (0, QQ(0), AA(0), QQbar(0), SR(0)):
        T("zero", lambda: M/c)
T("zero", lambda: (matrix(RR, [[1]])/RR(0), vector(RR, [1])/RR(0)))
T("residue", lambda: matrix(QQ, [[1]])/Zmod(6)(5))
T("residue", lambda: matrix(ZZ, [[1]])/Zmod(6)(5))

# derivatives of numbers
T("diff", lambda: (diff(1, 0), diff(1, 0).parent(), diff(1, 0).subs(x=1), diff(5), diff(5, x).parent(), diff(1/2, 0).parent(), diff(1/2, x).parent()))

# assumptions
def S(kind, v):
    assume(x, kind)
    try:
        return solve(x == v, x) != [] and list(solve(x == v, x)) != []
    finally:
        forget()
T("rational", lambda: [S('rational', v) for v in (pi^2, 1/pi, sqrt(pi), sin(1), cos(2), tan(1), arctan(2), 1/2, sin(pi))])
T("irrational", lambda: [S('irrational', v) for v in (0.5, 1/2, pi, sin(1))])
T("subnormal", lambda: 0 < abs(erfc(CC(26.7))) < 10^-310)
