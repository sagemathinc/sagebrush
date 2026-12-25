# Series over a fraction field beside elements of ZZ['x']['y'].
def P(n, e):
    try: r = e(); print(n, '=>', r, '|', parent(r))
    except Exception as x: print(n, '=>', type(x).__name__)
# Frac(ZZ['x,y']) contains ZZ['x']['y']; over GF(5) the two meet in the fractions over GF(5)
for A, B in ((ZZ, ZZ), (QQ, ZZ), (ZZ, QQ), (ZZ, GF(5)), (GF(5), ZZ)):
    for v in ('x,y', 'x,y,z'):
        F = Frac(A[v]); Y = F('y'); T = B['x']['y']; y = T.gen(); x = T(T.base_ring().gen())
        for R in (PowerSeriesRing, LaurentSeriesRing):
            S = R(F, 't'); U = R(T, 't')
            n = '%s[%s] %s ' % (A, v, B)
            P(n + 'S(Y) - y', lambda: S(Y) - y); P(n + 'y - S(Y)', lambda: y - S(Y)); P(n + 'S(Y) == y', lambda: S(Y) == y)
            P(n + 'S(Y) - y == 0', lambda: S(Y) - y == 0); P(n + 'S(Y) + y', lambda: S(Y) + y); P(n + 'y*S(Y)', lambda: y*S(Y))
            P(n + 'S([1, Y])*(x + y)', lambda: S([1, Y])*(x + y)); P(n + 'y/S(Y)', lambda: y/S(Y)); P(n + 'S(Y) - U(y)', lambda: S(Y) - U(y))
S = PowerSeriesRing(Frac(ZZ['x,y']), 't'); Y = S(S.base_ring().gen(1)); y = ZZ['x']['y'].gen()
P('S(Y)/y', lambda: Y/y)
# the fractions in y alone: those of ZZ['x']['y']
for A in (ZZ, QQ, GF(5)):
    for B in (ZZ, QQ, GF(5)):
        F = Frac(A['y']); Y = F.gen(); S = PowerSeriesRing(F, 't'); T = B['x']['y']; y = T.gen(); x = T(T.base_ring().gen()); U = PowerSeriesRing(T, 't'); n = '%s[y] %s ' % (A, B)
        P(n + 'S(Y) == U(y)', lambda: S(Y) == U(y)); P(n + 'U(y) == S(Y)', lambda: U(y) == S(Y)); P(n + 'S(Y) == U(x)', lambda: S(Y) == U(x))
        P(n + 'S(Y) - y', lambda: S(Y) - y); P(n + 'y + S(1/Y)', lambda: y + S(1/Y)); P(n + 'S(1/Y)*U(x*y + y)', lambda: S(1/Y)*U(x*y + y)); P(n + 'S(Y)/U(y)', lambda: S(Y)/U(y))
