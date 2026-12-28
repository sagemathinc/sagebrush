# polynomials beside series over polynomials with rounded coefficients: which ring lies in which, and what a series ring does with the others
def t(n, f):
    try: r = f(); print(n, '|', str(r).replace('\n', ' '), '|', str(parent(r)).replace('\n', ' '))
    except Exception as e: print(n, '|', type(e).__name__)
P = PowerSeriesRing; L = LaurentSeriesRing; sp = lambda K: PolynomialRing(K, 'x', sparse=True)
q = QQ['x'].gen()^2/2 + 3
for n, K in (('RR', RR), ('CC', CC), ('RDF', RDF), ('CDF', CDF), ('R70', RealField(70)), ('Qp', Qp(5, 4)), ('Zp', Zp(5, 4))):
    p = q if n != 'Zp' else 2*ZZ['x'].gen() + 5; V = P(K['x'], 't'); u = V.gen(); w = L(K['x'], 't').gen()
    t(n + ' V(p)', lambda: V(p)); t(n + ' p*u', lambda: p*u); t(n + ' u-p', lambda: u - p); t(n + ' w^-1+p', lambda: w^-1 + p); t(n + ' p*(w+O(w^2))', lambda: p*(w + O(w^2)))
    t(n + ' vec', lambda: vector([p, 1])*(1 + u)); t(n + ' ==', lambda: V(p) == p); t(n + ' in', lambda: p in V); t(n + ' 0*O', lambda: (u + O(u^2))*p.parent()(0))
# precision: into fewer bits, into Qp with as many digits or more; the others by their coefficients
rings = {'RR': RR['x'], 'RDF': RDF['x'], 'R24': RealField(24)['x'], 'R100': RealField(100)['x'], 'CC': CC['x'], 'CDF': CDF['x'], 'Qp4': Qp(5, 4)['x'], 'Qp8': Qp(5, 8)['x'], 'Zp4': Zp(5, 4)['x'], 'Zp8': Zp(5, 8)['x']}
for ab in ('RR RDF', 'RDF RR', 'RR R100', 'R100 RR', 'R24 RR', 'RR R24', 'CC RR', 'RR CC', 'CDF CC', 'CC R24', 'Qp4 Qp8', 'Qp8 Qp4', 'Qp4 Zp8', 'Zp4 Zp8', 'Zp8 Zp4', 'Zp4 Qp4'):
    a, b = ab.split(); V = P(rings[a], 't'); x = rings[b].gen()
    t(ab + ' V(x)', lambda: V(x)); t(ab + ' in', lambda: x in V)
# several variables, polynomials over polynomials
x = RR['x'].gen(); y = RR['y'].gen(); z = QQ['x'].gen()
V = P(RR['x,y'], 't'); u = V.gen(); N = RR['y']['x'].gen()
t('xy x', lambda: V(x)); t('xy y*u', lambda: y*u); t('xy L', lambda: L(RR['x,y'], 't')(x)); t('xy vec', lambda: vector([x, 1])*(1 + u)); t('xy ==', lambda: V(z) == z); t('xy z*u', lambda: z*u)
t('xy nested', lambda: V(N)); t('xy nested*u', lambda: N*u); t('xy nested in', lambda: N in V); t('xy nested vec', lambda: vector([N, 1])*u); t('xy nested vec 2', lambda: vector([RR['x']['y'].gen(), 1])*u)
W = P(RR['y']['x'], 't'); v = W.gen()
t('y,x x', lambda: W(x)); t('y,x y*v', lambda: y*v); t('y,x z+v', lambda: z + v); t('y,x in', lambda: y in W); t('x,y nested', lambda: W(RR['x']['y'].gen())); t('y,x QQxy', lambda: QQ['x,y'].gen(0)*v)
t('x[y] vec', lambda: vector([y, 1])*(1 + P(RR['x']['y'], 't').gen())); t('other name', lambda: P(RR['y'], 't')(x)); t('other name *', lambda: P(RR['y'], 't').gen()*x)
# sparse rings: a dense one lies in none, the two meet in a dense one
for n, K in (('RR', RR), ('QQ', QQ), ('Qp', Qp(5, 4))):
    V = P(sp(K), 't'); u = V.gen(); d = ZZ['x'].gen(); s = sp(ZZ).gen()
    t(n + ' sparse V(d)', lambda: V(d)); t(n + ' sparse V(s)', lambda: V(s)); t(n + ' sparse d*u', lambda: d*u); t(n + ' sparse d+u', lambda: d + u)
t('sparse vec', lambda: vector([sp(RR).gen(), 1])*P(sp(RR), 't').gen()); t('sparse vec dense', lambda: vector([x, 1])*P(sp(RR), 't').gen()); t('dense vec sparse', lambda: vector([sp(RR).gen(), 1])*P(RR['x'], 't').gen())
# coefficients that are series, exact ones, polynomials over the series
S = P(P(RR['x'], 's'), 't'); T = P(P(RR, 'x'), 't')
t('[[s]] x', lambda: S(z)); t('[[s]] x*t', lambda: z*S.gen())
t('AA', lambda: z*P(AA['x'], 't').gen()); t('[u]', lambda: P(RR['x'], 't')['u'](z)); t('[u] 2', lambda: P(QQ['x'], 't')['u'](Qp(5, 4)['x'].gen())); t('t', lambda: P(RR['x'], 't')(RR['t'].gen()^2 + 1))
# vectors of p-adic polynomials beside series over p-adic and rational numbers
for n, K in (('Qp', Qp(5, 4)), ('Zp', Zp(5, 4)), ('QQ', QQ)):
    p = Qp(5, 4)['x'].gen(); q = Zp(5, 4)['t'].gen(); u = P(K, 't').gen() + 1
    t('vec over ' + n, lambda: vector([p, 1])*u); t('vec in t over ' + n, lambda: vector([q, 1])*u)
