# powers with a fraction in the exponent, square roots; series beside real intervals
def t(n, f):
    try: r = f(); print(n, '|', r, '|', parent(r))
    except Exception as e: print(n, '|', type(e).__name__)
for kn, k in (('QQ', QQ), ('RR', RR), ('GF7', GF(7)), ('Qi', QuadraticField(-1, 'i'))):
    A = PowerSeriesRing(k, 's', default_prec=5); s = A.gen(); S = PowerSeriesRing(A, 'y', default_prec=4); y = S.gen(); L = LaurentSeriesRing(A, 'y', default_prec=4)
    for n, f in (('1+O(s^3)', S([1 + O(s^3)])), ('1+s+O(s^3)', S([1 + s + O(s^3)])), ('1+y+O(y^2)', S([1 + O(s^3), 1], 2)), ('4+s', S([4 + s + O(s^2)])), ('1+s', 1 + s), ('1+y', 1 + y), ('L 1+y', L(1 + y)), ('1+s+y', 1 + s + y + O(y^3))):
        for e in (1/2, -1/2, 1/3, 2/3): t('%s (%s)^(%s)' % (kn, n, e), lambda: f^e)
        t('%s sqrt(%s)' % (kn, n), lambda: f.sqrt()); t('%s (%s)^-1' % (kn, n), lambda: f^-1)
for bn, B in (('RR', RR), ('RDF', RDF), ('R100', RealField(100)), ('QQ', QQ), ('RIF', RIF)):
    for an, A in (('P', PowerSeriesRing), ('L', LaurentSeriesRing)):
        for S in (A(B, 't'), A(PowerSeriesRing(B, 's'), 't'), A(B['x'] if bn != 'RIF' else B, 't')):
            for c in (1, 1/2, S.gen(), 1 + S.gen()):
                for j in (RIF(1), RIF(0), RIF(1, 2)): t('%s ; %s %s' % (S, c, j.lower() + 0), lambda: (S(c) == j, j == S(c), S(c) != j))
for bn, x in (('RR 1', RR(1)), ('RR 1/2', RR(1/2)), ('RDF 1', RDF(1)), ('CC 1', CC(1)), ('R100 1', RealField(100)(1)), ('RR 0', RR(0))):
    for A in (PowerSeriesRing, LaurentSeriesRing):
        S = A(SR, 't')
        for j in (RIF(1), RIF(0), RIF(2), RIF(3)): t('SR of %s ; %s %s ==' % (bn, S, j.lower() + 0), lambda: S(SR(x)) == j); t('SR of %s ; %s %s == rev' % (bn, S, j.lower() + 0), lambda: j == S(SR(x))); t('SR of %s ; %s %s !=' % (bn, S, j.lower() + 0), lambda: S(SR(x)) != j)
