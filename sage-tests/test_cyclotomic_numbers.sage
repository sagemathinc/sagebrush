# Elements of cyclotomic and quadratic fields as numbers: the values of Dirichlet characters
# (in Q(zeta_2) for a character of order 2), rational elements of larger fields, which ZZ, QQ
# and everything they coerce into take, and irrational ones, which ZZ and QQ refuse.
# Each line is Sage 10.10's value or exception class.  Rows left out by SKIP are recorded in
# test_cyclotomic_numbers.deviations.md.
def show(label, case):
    try:
        print(label, "|", repr(case()).replace("\n", " ; "))
    except Exception as e:
        print(label, "|", type(e).__name__)

VALUES = [
    ('c3(2)', DirichletGroup(3).gen()(2)),
    ('c3(0)', DirichletGroup(3).gen()(0)),
    ('c5(4)', DirichletGroup(5).gen()(4)),
    ('c5(2)', DirichletGroup(5).gen()(2)),
    ('c7(6)', DirichletGroup(7).gen()(6)),
    ('Z5(3)', CyclotomicField(5)(3)),
    ('Z5(-3/2)', CyclotomicField(5)(-3/2)),
    ('zeta5', CyclotomicField(5).gen()),
    ('Q(sqrt2)(3/4)', QuadraticField(2)(3/4)),
]
OPS = [
    ('QQ(v)', lambda v: QQ(v)),
    ('ZZ(v)', lambda v: ZZ(v)),
    ('Integer(v)', lambda v: Integer(v)),
    ('Rational(v)', lambda v: Rational(v)),
    ('RR(v)', lambda v: RR(v)),
    ('RDF(v)', lambda v: RDF(v)),
    ('CC(v)', lambda v: CC(v)),
    ('CDF(v)', lambda v: CDF(v)),
    ('QQbar(v)', lambda v: QQbar(v)),
    ('AA(v)', lambda v: AA(v)),
    ('SR(v)', lambda v: SR(v)),
    ('RealField(100)(v)', lambda v: RealField(100)(v)),
    ('ComplexField(80)(v)', lambda v: ComplexField(80)(v)),
    ('int(v)', lambda v: int(v)),
    ('float(v)', lambda v: float(v)),
    ('complex(v)', lambda v: complex(v)),
    ('v in ZZ', lambda v: v in ZZ),
    ('v in QQ', lambda v: v in QQ),
    ('v in RR', lambda v: v in RR),
    ('v in QQbar', lambda v: v in QQbar),
    ('GF(7)(v)', lambda v: GF(7)(v)),
    ('Mod(v,7)', lambda v: Mod(v,7)),
    ('Zmod(9)(v)', lambda v: Zmod(9)(v)),
    ('Qp(5)(v)', lambda v: Qp(5)(v)),
    ('gcd(v,4)', lambda v: gcd(v,4)),
    ('lcm(v,4)', lambda v: lcm(v,4)),
    ('kronecker(v,7)', lambda v: kronecker(v,7)),
    ('floor(v)', lambda v: floor(v)),
    ('ceil(v)', lambda v: ceil(v)),
    ('round(v)', lambda v: round(v)),
    ('sign(v)', lambda v: sign(v)),
    ('sqrt(v)', lambda v: sqrt(v)),
    ('abs(v)', lambda v: abs(v)),
    ('v//1', lambda v: v//1),
    ('v%5', lambda v: v%5),
    ('+v', lambda v: +v),
    ('-v', lambda v: -v),
    ('v.n()', lambda v: v.n()),
    ('n(v)', lambda v: n(v)),
    ('N(v,digits=20)', lambda v: N(v,digits=20)),
    ('v.n(100)', lambda v: v.n(100)),
    ('v.conjugate()', lambda v: v.conjugate()),
    ('v.is_zero()', lambda v: v.is_zero()),
    ('v.is_one()', lambda v: v.is_one()),
    ('v.is_rational()', lambda v: v.is_rational()),
    ('v.is_integral()', lambda v: v.is_integral()),
    ('v.is_integer()', lambda v: v.is_integer()),
    ('v.denominator()', lambda v: v.denominator()),
    ('v.numerator()', lambda v: v.numerator()),
    ('v.norm()', lambda v: v.norm()),
    ('v.trace()', lambda v: v.trace()),
    ('v.minpoly()', lambda v: v.minpoly()),
    ('v.charpoly()', lambda v: v.charpoly()),
    ('v.multiplicative_order()', lambda v: v.multiplicative_order()),
    ('v.additive_order()', lambda v: v.additive_order()),
    ('v.is_unit()', lambda v: v.is_unit()),
    ('v.is_square()', lambda v: v.is_square()),
    ('v.is_root_of_unity()', lambda v: v.is_root_of_unity()),
    ('v.list()', lambda v: v.list()),
    ('v.abs()', lambda v: v.abs()),
    ('v.sign()', lambda v: v.sign()),
    ('v.floor()', lambda v: v.floor()),
    ('v.ceil()', lambda v: v.ceil()),
    ('v.inverse()', lambda v: v.inverse()),
    ('v.real()', lambda v: v.real()),
    ('v.imag()', lambda v: v.imag()),
    ('v.complex_embedding()', lambda v: v.complex_embedding()),
    ('v.matrix()', lambda v: v.matrix()),
    ('v.vector()', lambda v: v.vector()),
    ('v.polynomial()', lambda v: v.polynomial()),
    ('v^2', lambda v: v^2),
    ('v^-1', lambda v: v^-1),
    ('v<1', lambda v: v<1),
    ('bool(v)', lambda v: bool(v)),
    ('hash(v)==hash(v+0)', lambda v: hash(v)==hash(v+0)),
    ('matrix(ZZ,1,1,[v])', lambda v: matrix(ZZ,1,1,[v])),
    ('matrix(QQ,1,1,[v])', lambda v: matrix(QQ,1,1,[v])),
    ('vector(QQ,[v])', lambda v: vector(QQ,[v])),
    ('vector(ZZ,[v])', lambda v: vector(ZZ,[v])),
    ("QQ['t']([v,1])", lambda v: QQ['t']([v,1])),
    ("ZZ['t']([v,1])", lambda v: ZZ['t']([v,1])),
    ("PowerSeriesRing(QQ,'q')([v,1])", lambda v: PowerSeriesRing(QQ,'q')([v,1])),
    ("PowerSeriesRing(ZZ,'q')([v,1])", lambda v: PowerSeriesRing(ZZ,'q')([v,1])),
    ("LaurentSeriesRing(QQ,'q')([v,1])", lambda v: LaurentSeriesRing(QQ,'q')([v,1])),
    ("QQ['a,b'](v)", lambda v: QQ['a,b'](v)),
    ("QQ['t'].gen()+v", lambda v: QQ['t'].gen()+v),
    ("v*QQ['t'].gen()", lambda v: v*QQ['t'].gen()),
    ("QQ['a,b'].gen(0)+v", lambda v: QQ['a,b'].gen(0)+v),
    ("PowerSeriesRing(QQ,'q').gen()+v", lambda v: PowerSeriesRing(QQ,'q').gen()+v),
    ('exp(v)', lambda v: exp(v)),
    ('cos(v)', lambda v: cos(v)),
    ('log(v)', lambda v: log(v)),
    ('factorial(v)', lambda v: factorial(v)),
    ('binomial(5,v)', lambda v: binomial(5,v)),
    ('divisors(v)', lambda v: divisors(v)),
    ('is_prime(v)', lambda v: is_prime(v)),
    ('v*pi', lambda v: v*pi),
    ('v*QQbar(2)', lambda v: v*QQbar(2)),
    ('QQbar(2)*v', lambda v: QQbar(2)*v),
    ('v+AA(1)', lambda v: v+AA(1)),
    ('v==QQ(1)', lambda v: v==QQ(1)),
    ('v==QQbar(1)', lambda v: v==QQbar(1)),
    ('v+1/3', lambda v: v+1/3),
    ('v*c5(2)', lambda v: v*c5(2)),
    ('v*matrix([[1,2],[3,4]])', lambda v: v*matrix([[1,2],[3,4]])),
    ('matrix([[v]]).det()', lambda v: matrix([[v]]).det()),
    ('matrix([[v,1],[1,v]]).det()', lambda v: matrix([[v,1],[1,v]]).det()),
    ('range(10)[v]', lambda v: range(10)[v]),
    ('[1,2,3][v]', lambda v: [1,2,3][v]),
    ('latex(v)', lambda v: latex(v)),
    ('continued_fraction(v)', lambda v: continued_fraction(v)),
]
SKIP = {
    'CC(v)': ['c5(2)'],
    'CDF(v)': ['c5(2)'],
    'SR(v)': ['zeta5'],
    'ComplexField(80)(v)': ['c5(2)'],
    'complex(v)': ['c5(2)'],
    'v in RR': ['c3(2)', 'c3(0)'],
    'sign(v)': ['zeta5'],
    'sqrt(v)': ['c5(4)', 'Z5(-3/2)', 'zeta5'],
    'v.n()': ['c5(2)'],
    'n(v)': ['c5(2)'],
    'N(v,digits=20)': ['c5(2)'],
    'v.n(100)': ['c5(2)'],
    'v.numerator()': ['c5(4)', 'c5(2)', 'c7(6)', 'Q(sqrt2)(3/4)'],
    'v.real()': ['c5(4)', 'c5(2)', 'c7(6)', 'Q(sqrt2)(3/4)'],
    'v.imag()': ['c5(4)', 'c5(2)', 'c7(6)', 'Q(sqrt2)(3/4)'],
    'v.complex_embedding()': ['c5(2)'],
    'v<1': ['c3(2)', 'c3(0)', 'c5(2)', 'Z5(-3/2)', 'zeta5'],
    'exp(v)': ['c3(2)', 'c5(4)', 'c7(6)', 'zeta5'],
    'cos(v)': ['c5(2)', 'zeta5'],
    'log(v)': ['Z5(-3/2)', 'zeta5'],
    'factorial(v)': ['zeta5'],
    'binomial(5,v)': ['zeta5'],
    'divisors(v)': ['c5(2)', 'zeta5'],
    'v*pi': ['zeta5'],
    'v+AA(1)': ['c3(2)', 'c3(0)'],
    'matrix([[v]]).det()': ['c5(2)', 'zeta5'],
    'matrix([[v,1],[1,v]]).det()': ['zeta5'],
}
for name, v in VALUES:
    for op, f in OPS:
        if name not in SKIP.get(op, []):
            show(name + " :: " + op, lambda: f(v))

# sums, products and quotients with polynomials, series, matrices and vectors over ZZ and QQ
t, a, q, w = QQ['t'].gen(), QQ['a,b'].gen(0), PowerSeriesRing(QQ, 'q').gen(), LaurentSeriesRing(QQ, 'w').gen()
RINGS = [("t", t), ("Z", ZZ['t'].gen()), ("a", a), ("q", q), ("w", w)]
M = [("A", matrix([[1, 2], [3, 4]])), ("B", matrix(QQ, [[1, 2], [3, 4/3]])), ("V", vector([1, 2]))]
for name, v in VALUES:
    if name in ("c3(0)", "Z5(-3/2)", "c7(6)"):
        continue
    for n, f in RINGS:
        show("%s+%s" % (name, n), lambda: v + f)
        show("%s+%s" % (n, name), lambda: f + v)
        show("%s*%s" % (name, n), lambda: v * f)
        show("%s*%s" % (n, name), lambda: f * v)
        show("%s-%s" % (name, n), lambda: v - f)
        show("%s-%s" % (n, name), lambda: f - v)
        show("%s/%s" % (n, name), lambda: f / v)
        if name not in ("c3(2)", "c5(4)") or n not in "tZ":  # (printed (-1)/t in Sage)
            show("%s/%s" % (name, n), lambda: v / f)
    for n, f in M:
        show("%s*%s" % (name, n), lambda: v * f)
        show("%s*%s" % (n, name), lambda: f * v)
        show("%s/%s" % (n, name), lambda: f / v)
        if n != "V":
            show("%s+%s" % (n, name), lambda: f + v)
            show("%s-%s" % (name, n), lambda: v - f)

# inexact numbers: in the complex field of their precision, by zeta_n = e^(2*pi*i/n)
X = [("2.0r", 2.0r), ("2.5", 2.5), ("RDF(2)", RDF(2)), ("CC(2,1)", CC(2, 1)), ("RealField(100)(2)", RealField(100)(2)), ("ComplexField(30)(2)", ComplexField(30)(2)), ("2.0jr", 2.0jr)]
for name, v in VALUES:
    if name not in ("c3(2)", "c5(4)", "Z5(3)", "zeta5"):
        continue
    for n, x in X:
        if name == "zeta5" and n[0] == "R" and n[1] == "e":
            continue  # (the last of 100 bits)
        show("%s+%s" % (name, n), lambda: parent(v + x))
        show("%s+%s" % (name, n), lambda: v + x)
        show("%s-%s" % (n, name), lambda: x - v)
        show("%s*%s" % (n, name), lambda: x * v)
        show("%s/%s" % (name, n), lambda: v / x)
        show("%s==%s" % (name, n), lambda: v == x)

# sequences, gcds, factorizations
for name, v in VALUES:
    show("xgcd(%s,4)" % name, lambda: xgcd(v, 4))
    show("prod %s" % name, lambda: prod([v, 2]))
c = DirichletGroup(3).gen()
show("factor", lambda: factor(c(2)))
show("series", lambda: PowerSeriesRing(QQ, 'q')([c(n) for n in range(8)]))
show("matrix function", lambda: matrix(ZZ, 2, 2, lambda i, j: c(i + j)).det())
show("float quotient", lambda: c(2)/3.0)
show("float sum", lambda: sum(c(n)/n.n() for n in [1, 2, 3, 4]))
show("float product", lambda: prod(1/(1 - c(p)*p^-2.0) for p in [2, 5]))
show("is_prime", lambda: [[is_prime(CyclotomicField(n)(p)) for p in (2, 3, 5)] for n in range(1, 8)])

# discrete logarithms where the parent has no one() or zero()
chi = DirichletGroup(13).gen()
show("log character", lambda: discrete_log(chi^7, chi, 12))
show("log character product", lambda: discrete_log(chi^4*chi^2, chi, 12))
R = GF(5)['x']; x = R.gen(); u = R.quotient(x^3 + x + 1, 't').gen()
for alg in ("bsgs", "rho"):
    show("log quotient ring " + alg, lambda: discrete_log(u^17, u, 124, algorithm=alg))
show("log quotient ring additive", lambda: discrete_log(3*u, u, 5, operation='+'))

# large moduli
for d in (10^20 + 39, -4*(10^20 + 39), 10^30 + 57):
    show("kronecker_character(%s)" % d, lambda: (kronecker_character(d).modulus(), kronecker_character(d).conductor()))
show("kronecker_character_upside_down", lambda: kronecker_character_upside_down(10^20 + 39).modulus())
