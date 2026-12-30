def t(n, f):
    try: r = f(); print(n, '|', str(r).replace('\n', ' '), '|', str(parent(r)).replace('\n', ' '))
    except Exception as e: print(n, '| ERR', type(e).__name__)
def beside(n, C, B, x, z):
    s = C(B, 't').gen()
    for op, f in (('x*t', lambda: x*s), ('t*x', lambda: s*x), ('x + t', lambda: x + s), ('t - x', lambda: s - x), ('1/(1 - x*t)', lambda: 1/(1 - x*s + O(s^3))), ('sum', lambda: sum(x^k*s^k for k in range(4))),
                  ('t/x', lambda: s/x), ('x/(1 + t)', lambda: x/(1 + s + O(s^3))), ('vector*t', lambda: vector([x, z])*s), ('fraction*t', lambda: B(x)*s)):
        t(n + ' ' + op, f)
    if C is PowerSeriesRing and x.parent().ngens() > 1: t(n + ' matrix*t', lambda: matrix([[x, z], [z, x]])*s)
P, L = PowerSeriesRing, LaurentSeriesRing
# a polynomial in several variables beside a series over their field of fractions
for n, k in (('QQ', QQ), ('ZZ', ZZ), ('GF7', GF(7)), ('RR', RR), ('CC', CC), ('RDF', RDF), ('CDF', CDF)):
    for m, C in (('P', P), ('L', L)): beside(n + ' ' + m, C, Frac(k['x,z']), *k['x,z'].gens())
beside('three', P, Frac(QQ['x,y,z']), *QQ['x,y,z'].gens()[::2])
beside('three L', L, Frac(QQ['x,y,z']), *QQ['x,y,z'].gens()[:2])
beside('two of three', P, Frac(QQ['x,y,z']), *QQ['x,z'].gens())
beside('ZZ in QQ', P, Frac(QQ['x,z']), *ZZ['x,z'].gens())
beside('QQ in RR', P, Frac(RR['x,z']), *QQ['x,z'].gens())
for n, k, d in (('RR in RDF', RR, RDF), ('CC in CDF', CC, CDF)):
    x, z = k['x,z'].gens(); s = P(Frac(d['x,z']), 't').gen()
    t(n + ' x*t', lambda: x*s); t(n + ' x + t', lambda: x + s); t(n + ' matrix*t', lambda: matrix([[x, z], [z, x]])*s); t(n + ' t*matrix', lambda: s*matrix([[x, z], [z, x]]))
beside('RR in CC', L, Frac(CC['x,z']), *RR['x,z'].gens())
x = QQ['x'].gen(); beside('one', P, Frac(QQ['x']), x, x + 1)
# the elements of polynomials over a field of fractions among series over more variables, or over their own fractions
F = Frac(QQ['x']); y = F['y'].gen(); K = Frac(F['y'])
for n, B in (('F[y,z]', F['y,z']), ('F[z,y]', F['z,y']), ('F[y]', F['y']), ('F[z]', F['z']), ('F(y)', K), ('F(x,y)', Frac(QQ['x,y'])), ('F(z)', Frac(F['z']))):
    for m, C in (('P', P), ('L', L)):
        S = C(B, 't')
        for en, p in (('y', y), ('x', F.gen()), ('gen of F(y)', K.gen()), ('1/y', 1/K.gen())): t(' '.join((en, 'in', n, m)), lambda: p in S)
