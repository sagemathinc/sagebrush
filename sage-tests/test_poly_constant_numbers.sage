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
          lambda c: fibonacci(c), lambda c: vector(RR, [c, 1]), lambda c: matrix(RDF, 1, 1, [c]), lambda c: identity_matrix(c).nrows(),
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
