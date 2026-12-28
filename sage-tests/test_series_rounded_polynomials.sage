# polynomials beside power series over a ring of polynomials with rounded coefficients: QQ['x'] lies in RR['x'], by the name of the variable
def t(n, f):
    try: r = f(); print(n, '|', r, '|', parent(r))
    except Exception as e: print(n, '|', type(e).__name__)
sources = [('ZZ x', ZZ['x'].gen()), ('QQ x', QQ['x'].gen()), ('QQ x^2/2+3', QQ['x'].gen()^2/2 + 3), ('QQ y', QQ['y'].gen()), ('QQ 1/x', 1/QQ['x'].gen())]
for bn, B in (('RR', RR), ('CC', CC), ('RDF', RDF), ('R100', RealField(100))):
    V = PowerSeriesRing(B['x'], 't'); L = LaurentSeriesRing(B['x'], 't'); s = 1 + V.gen(); z = B['x'].gen()
    for pn, p in sources + [('own x', z)]:
        n = '%s %s ' % (bn, pn)
        t(n + 'V(p)', lambda: V(p)); t(n + 'L(p)', lambda: L(p)); t(n + 'V([p, 1])', lambda: V([p, 1]))
        if pn != 'QQ 1/x':
            t(n + 'p*s', lambda: p*s); t(n + 's+p', lambda: s + p); t(n + 's-1+p == p+t', lambda: s - 1 + p == p + V.gen())
    x = QQ['x'].gen()
    t(bn + ' vector([x, 1])*s', lambda: vector([x, 1])*s); t(bn + ' s*vector([x, 1])', lambda: s*vector([x, 1])); t(bn + ' vector([z, 1])*s', lambda: vector([z, 1])*s)
for bn, B in (('Qp', Qp(5, 4)), ('Zp', Zp(5, 4))):
    V = PowerSeriesRing(B['x'], 't'); s = 1 + V.gen()
    for pn, p in (('ZZ x', ZZ['x'].gen()), ('ZZ 2*x+5', 2*ZZ['x'].gen() + 5)):
        n = '%s %s ' % (bn, pn)
        t(n + 'V(p)', lambda: V(p)); t(n + 'p*s', lambda: p*s); t(n + 's+p', lambda: s + p)
