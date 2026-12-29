# A constant polynomial or a constant fraction converts into the fields of numbers, and to float, int and complex, as its
# number does; any other polynomial is refused. The operations with numbers stay in the ring of the polynomial.
# The expected output is what Sage 10.10 prints.
def show(g):
    try:
        return ' '.join(str(g()).split())
    except Exception as e:
        return type(e).__name__

q = QQ['x'].gen(); t = QQ['s,t'].gen(0); K = QuadraticField(3, 'a'); a = K.gen()
values = [('QQ[x](7/3)', QQ['x'](7/3)), ('0', q*0), ('ZZ[x](-5)', ZZ['x'](-5)), ('x', q), ('RR[x](2.5)', RR['x'](2.5)),
          ('CC[x](1+I)', CC['x'](1 + I)), ('CC[x](2)', CC['x'](2)), ('RealField(100)[x](1/4)', RealField(100)['x'](1/4)),
          ('QQ[s,t](7/3)', QQ['s,t'](7/3)), ('RR[s,t](2.5)', RR['s,t'](2.5)), ('s', t), ('Frac(QQ[x])(7/3)', Frac(QQ['x'])(7/3)),
          ('1/x', 1/q), ('Frac(QQ[s,t])(7/3)', Frac(QQ['s,t'])(7/3)), ('Frac(ZZ[x])(6)', Frac(ZZ['x'])(6)),
          ('GF(5)[x](2)', GF(5)['x'](2)), ('K[x](a)', K['x'](a)), ('K[x](2)', K['x'](2)), ('QQ[s][x](7/3)', QQ['s']['x'](7/3)),
          ('QQ[[x]](7/3)', QQ[['x']](7/3)), ('7/3+O(x^3)', 7/3 + O(QQ[['x']].gen()^3)), ('AA[x](sqrt(3))', AA['x'](sqrt(AA(3)))),
          ('SR[x](pi)', SR['x'](pi))]
fields = [('RR', RR), ('CC', CC), ('RDF', RDF), ('CDF', CDF), ('RealField(100)', RealField(100)), ('ComplexField(100)', ComplexField(100)),
          ('RIF', RIF), ('AA', AA), ('QQbar', QQbar), ('QQ', QQ), ('ZZ', ZZ), ('float', float), ('int', int), ('complex', complex)]
for name, v in values:
    print(name)
    for field, f in fields:
        if name[:2] == 'GF' and field in ('RIF', 'QQ'):
            continue  # (as for an element of GF(5) itself: Sage takes 2, Sagebrush refuses it)
        print('   ', field, show(lambda: f(v)))

# numbers past the doubles
for e in (400, -400):
    big = QQ['x'](QQ(10)^e)
    print(show(lambda: RR(big)), show(lambda: RDF(big)), show(lambda: float(big)), show(lambda: RealField(100)(big)))

# where an integer is wanted, 5/2 is not cut to 2
two, half = QQ['x'](2), QQ['x'](5/2)
for f in (lambda c: ZZ(c), lambda c: GF(7)(c), lambda c: binomial(5, c), lambda c: matrix(GF(5), 1, 1, [3])^c, lambda c: factorial(c),
          lambda c: vector(RR, [c, 1]), lambda c: matrix(RDF, 1, 1, [c]), lambda c: identity_matrix(c).nrows(),
          lambda c: ZZ.random_element(c, c + 1)):
    print(show(lambda: f(two)), '|', show(lambda: f(half)))
print(show(lambda: ZZ.random_element(5/2, 7/2)))

print(show(lambda: RIF(K(2))), show(lambda: RIF(K['x'](5/2))), show(lambda: RIF(NumberField(q^3 - 2, 'b')(1/4))))

# operations with numbers are those of the polynomial's ring, as before
def where(g):
    try:
        v = g()
        return '%s in %s' % (v, v.parent())
    except Exception as e:
        return type(e).__name__
y = QQ['y'].gen()
r = QQ['y'].quotient(y^2 + 1).gen()
for g in (lambda: RR(2) + two, lambda: two*RDF(3), lambda: CC(1, 2)*two, lambda: RealField(100)(2) - half, lambda: two^2,
          lambda: AA(2)*two, lambda: QQbar(I) + two, lambda: AA['y'].gen() + QQ['s,t'](2), lambda: r^two,
          lambda: r + QQ['s']['x'](2), lambda: ZZ[['u']].gen()/SR['x'](5/2), lambda: AA['y'].gen()/SR['x'](5/2)):
    print(where(g))
print(two == 2, two == 2.0, half == RDF(2.5), 2 in RR, two in RR, half in ZZ, q in RR)

# an integer argument of a function or a method is not int() of a constant: 5/2 is refused, not cut to 2
q = QQ['x'].gen()
def kind(f):
    try:
        v = f()
    except Exception as e:
        return type(e).__name__
    return v
for c in (QQ['x'](5/2), QQ['s']['x'](5/2), QQ['x,y'](5/2), RR['x'](5/2)):
    print(kind(lambda: random_prime(c)), kind(lambda: randint(c, c)), kind(lambda: randrange(c, c + 1)), kind(lambda: len(random_vector(ZZ, c))),
          kind(lambda: len(random_vector(GF(7), c))), kind(lambda: PowerSeriesRing(QQ, 'y', default_prec=c).default_prec()),
          kind(lambda: LaurentSeriesRing(QQ, 'y', default_prec=c).default_prec()), kind(lambda: QQ['x,y'].random_element(degree=c).degree() <= 2),
          kind(lambda: QuadraticField(3, 'b')['x'].random_element(degree=c).degree() <= 2), kind(lambda: binomial(5, c)))
print(binomial(5, QQ['x'](2)), binomial(1/2, QQ['x'](2)), binomial(2.5, QQ['x'](5/2)), kind(lambda: binomial(5, SR['x'](pi))),
      kind(lambda: binomial(5, SR['x'](sqrt(2)))), binomial(5, SR['x'](2)), kind(lambda: binomial(1/2, GF(7)['x'](2))), kind(lambda: binomial(5, AA['x'](5/2))))

# fractions: a denominator at any level, and none over a finite field for int(), float(), complex(), RDF and CDF
for F in (Frac(ZZ['x']), Frac(ZZ['x'])['y'], Frac(QQ['x'])['y'], Frac(ZZ['x'])['y,z'], Frac(Frac(ZZ['x'])['y']), Frac(ZZ['x,y']), Frac(QQ['x,y']),
          Frac(GF(7)['x']), Frac(GF(7)['x'])['y'], Frac(GF(7)['x,y']), GF(7)['x']):
    for v in (2, 5/2):
        h = F(v)
        print([str(kind(lambda: f(h))) for f in (int, float, complex, RR, RDF, CC, CDF, RealField(100))])

# digits: past the doubles, below the normal ones, more than 53 bits, both parts of a complex number
v = RR['x'](10^400)
print(RR(v), vector(RR, [v]), RDF(v), CC(v), float(v), CC(RR['x'](1), v))
print(RealField(100)(RR['x'](0.1)), ComplexField(100)(RR['x'](0.1)), RealField(100)(RR['x'](1/10)), RealField(100)(Frac(RR['x'])(0.1)),
      RealField(100)(RR['x,y'](0.1)), QQ(RR['x'](0.1)))
print(CC(1, QQ['x'](10^-320)).imag() == RR(10^-320), CC(QQ['x'](10^-320), 1).real() == RR(10^-320), CDF(QQ['x'](1), QQ['x'](2)), kind(lambda: CC(1, q)))

# == of constants whose rings have no common parent, in both orders
s = SR['x'].gen(); i = SR['x'].quotient(s^2 + 1, 'i').gen()
n = Frac(QQ['s']['y,z'])(2); h = Frac(GF(5)['y,z'])(2)
print(i == s, s == i, i == i.lift(), n == QQ['x'](2), QQ['x'](2) == n, n == h, h == n, n == 2, n == CDF(2), CDF(2) == n, n == QQ['s'](2))
print(where(lambda: n + SR[['t']].gen()), '|', where(lambda: SR[['t']].gen()*Frac(QQ['x,y']).gen(0)))

# a constant of a ring whose variables have one order with the fraction's
n = Frac(QQ['s']['y,z'])(2)
print([(n == a, a == n, n != a) for a in (RR['z,w'](2), RDF['y'](2), CC['z'](2), RR['z,y'](2), QQ['x'](2), GF(5)['y'](2), RR['z,w'](3))])

# over the symbolic ring a constant is equal whatever the variables are; over a number field in the fraction's own ones
for F in (Frac(QQ['t']['x,y']), Frac(Frac(QQ['s'])['y,z'])):
    for S in (SR['x,z'], SR['w'], Frac(SR['z,y']), QuadraticField(2, 'b')['z,y'], QuadraticField(2, 'b')['x'], QuadraticField(2, 'b')['w']):
        print([[bool(b) for b in (n == a, a == n, n != a, a != n)] for n, a in ((F(c), S(d)) for c, d in ((2, 2), (0, 0), (1, 1), (-1, -1), (1/2, 1/2), (2, 3)))])
s = SR['x,z']; t = QQ['y'].quotient(QQ['y'].gen()^2 + 1)
print(s(0) == t(0), s(0) != t(0), s(2) == t(3), Frac(RR['x,y'])(2) == Frac(QQ['t']['x,y'])(2), Frac(QQ['t']['x,y'])(2) == Frac(RR['x,y'])(2))
# binomial() with a constant beside symbols, polynomials, number fields, residues and rounded numbers
K3 = QuadraticField(2, 'a')(3)
for n in (sqrt(2), SR.var('x'), QQ['x'].gen(), K3, 5, 2.5):
    print([kind(lambda: (binomial(n, c), parent(binomial(n, c)))) for c in (QQ['x'](5/2), QQ['x']['y'](2), Frac(QQ['x,y'])(-1), RR['x'](0), RR['x,y'](0), GF(7)['x']['y'](2), AA['x'](5/2), QQ['x'].gen())])
print(binomial(5, SR['x'](2)), binomial(2.5, SR['x'](2)), binomial(CC(2,1), SR['x'](2)))
