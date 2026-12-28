# Fractions over real and complex numbers with very small or large coefficients: which are numbers
for K in (RDF, RR, CDF, CC, RealField(100), ComplexField(100)):
    x = K['x'].gen(); F = Frac(K['x'])
    for e in (-200, 0, 1, 150, 200) if K in (RDF, RR, RealField(100)) else (-200, 0, 1):
        c = K(10)^e
        for n, d in ((c*x + c, c*x + 2*c), (c*x, c*x), (4*c*x, c*x), (c*x^2 + c*x, c*x + c), (c*x, 2*c*x + c), (c, c*x)):
            try: f = F(n, d); print(e, f in QQ, f in ZZ, f in K, end='; ')
            except Exception as err: print(e, type(err).__name__, end='; ')
        print('.')
x = RDF['x'].gen(); c = RDF('1e-200')
print([Frac(RDF['x'])(n, d) in QQ for n, d in ((c*x, 3*c*x + RDF('1e-320')), (c*x + c, 2*c*x + 2*c), (0*x, c*x + c))])
# the numbers n/d where n and d are proportional
for K in (RR, RDF, CC, CDF, RealField(100), ComplexField(100)):
    x = K['x'].gen()
    print([(n*g)/(d*g) in F for F in (QQ, K) for n, d in ((1, 1), (7, 10), (3, 4), (5, 2)) for g in (x + 1, x^2 - 3*x + 2) if K not in (CC, CDF, ComplexField(100)) or n == 1])
    print([f in F for F in (QQ, K) for f in ((x + 1)/(x + 2), (x^2 + 1)/(x^2 + x + 1), (2*x + 2)/(x + 3), (x + 1)/(x^2 + 1), (x^2 + 1)/(x + 1), (3*x + 3)/(2*x + 2.5))])
x = CC['x'].gen(); i = CC(0, 1); print([(a*x + b)/(x + 1) in F for F in (QQ, RR, CC) for a, b in ((i, i), (2, 2), (i, 1), (1 + i, 1 + i))])
