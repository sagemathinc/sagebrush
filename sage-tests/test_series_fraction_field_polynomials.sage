# Polynomials over fraction fields, their fractions, and quotients beside sparse rings, put into series: Sage 10.10's answers.
def t(n, f):
    try: r = f(); print(n, '|', r, '|', parent(r))
    except (TypeError, ValueError, ArithmeticError, RuntimeError, NotImplementedError) as e: print(n, '|', type(e).__name__)
P = PowerSeriesRing; L = LaurentSeriesRing; R100 = RealField(100)
# a polynomial over a fraction field gives its coefficients: it lies in no ring of polynomials
for n, K in (('QQ', QQ), ('ZZ', ZZ), ('RR', RR), ('CC', CC)):
    F = Frac(K['x']); x = F.gen(); y = F['y'].gen()
    for m, B in (('RR', RR['x,y']), ('CC', CC['x,y']), ('RDF', RDF['x,y']), ('R100', R100['x,y'])):
        V = P(B, 't'); k = n + ' ' + m + ' '
        t(k + 'V(y)', lambda: V(y)); t(k + 'V(y+1)', lambda: V(y + 1)); t(k + 'V(y).valuation()', lambda: V(y).valuation())
        t(k + 'in', lambda: [p in V for p in (y, y/x, F['y'](x), x)]); t(k + 'in L', lambda: [p in L(B, 't') for p in (y, y/x, F['y'](x))])
F = Frac(QQ['x']); x = F.gen(); y = F['y'].gen(); V = P(RR['x,y'], 't'); s = V.gen()
t('x*y', lambda: V(x*y)); t('y^2+x', lambda: V(y^2 + x)); t('[x,1]', lambda: V([x, 1])); t('[y,1]', lambda: V([y, 1])); t('y,2', lambda: V(y, 2)); t('Frac x', lambda: V(x)); t('1/x', lambda: V(1/x))
t('t==y', lambda: s == y); t('Frac x,y', lambda: V(Frac(QQ['x,y']).gen(1)))
t('QQ[x,y] x*y', lambda: P(QQ['x,y'], 't')(x*y)); t('QQ[x,y] y^2+x', lambda: P(QQ['x,y'], 't')(y^2 + x)); t('RR[x] x*y', lambda: P(RR['x'], 't')(x*y)); t('levels', lambda: V(Frac(F['y']).gen())); t('levels in', lambda: Frac(F['y']).gen() in V)
# an element of a fraction field in polynomials over series
x = Frac(RR['x']).gen(); q = Frac(QQ['x']).gen()
for n, B in (('RR', RR), ('CC', CC), ('RR[x]', RR['x']), ('RR[y]', RR['y']), ('RR[x][y]', RR['x']['y']), ('QQ[x]', QQ['x'])):
    W = P(B, 't')['u']; M = L(B, 't')['u']
    t(n + ' u x-1', lambda: W(x - 1)); t(n + ' u q-1', lambda: M(q - 1)); t(n + ' u 1/x', lambda: M(1/x)); t(n + ' u 2', lambda: W(q - q + 2))
t('u y of QQ[y]', lambda: P(QQ['x']['y'], 't')['u'](Frac(QQ['y']).gen())); t('u 1/t', lambda: L(QQ, 't')['u'](1/QQ['t'].gen())); t('u levels', lambda: P(RR['x'], 't')['u'](Frac(F['y']).gen()))
# 1/x is a Laurent series over its own numbers alone
for n, K in (('QQ', QQ), ('ZZ', ZZ), ('RR', RR), ('CC', CC), ('AA', AA), ('GF7', GF(7))):
    t('1/x ' + n + ' RR', lambda: L(RR, 't')(1/K['x'].gen())); t('1/x ' + n + ' QQ', lambda: L(QQ, 't')(1/K['x'].gen())); t('in ' + n, lambda: [p in L(QQ, 't') for p in (1/K['t'].gen(), Frac(K['t']).gen())])
t('GF7 Frac x', lambda: P(RR['x'], 't')(Frac(GF(7)['x']).gen())); t('GF7 x', lambda: P(RR['x'], 't')(GF(7)['x'].gen()))
# a rounded 1 before the series variable, in polynomials over series
s = P(RR['x'], 't').gen(); u = s.parent()['u'].gen()
t('u+t', lambda: u + s); t('t*u-t', lambda: s*u - s); t('u+11*t', lambda: u + 11*s)
# quotients beside sparse rings
for n, B, KK in (('ZZ', ZZ, (('QQ', QQ), ('QQbar', QQbar), ('GF7', GF(7)), ('CC', CC))), ('QQ', QQ, (('QQ', QQ), ('GF7', GF(7)), ('CC', CC))), ('RR', RR, (('QQ', QQ), ('QQbar', QQbar), ('CC', CC)))):
    s = P(PolynomialRing(B, 'x', sparse=True), 't').gen()
    for m, K in KK:
        x = K['x'].gen(); t(n + ' ' + m + ' x/s', lambda: x/(1 + s + O(s^3))); t(n + ' ' + m + ' x*s', lambda: x*(1 + s))
s = P(PolynomialRing(ZZ, 'x', sparse=True), 't').gen()
for m, K in (('QQ', QQ), ('QQbar', QQbar), ('GF7', GF(7))):
    x = K['x'].gen(); t(m + ' s/x', lambda: (1 + s)/x); t(m + ' x/t', lambda: x/s)
