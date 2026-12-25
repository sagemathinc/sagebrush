# Series over a fraction field beside elements of ZZ['x']['y'].
def P(n, e):
    try: r = e(); print(n, '=>', r, '|', parent(r))
    except Exception as x: print(n, '=>', type(x).__name__)
# the fractions that contain ZZ['x']['y']
for A, B in ((ZZ, ZZ), (QQ, ZZ), (GF(5), ZZ)):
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
U = PowerSeriesRing(ZZ['x']['y'], 't'); P('U(y) == S(Y)', lambda: U(y) == Y); P('U(y) == S(2*Y)', lambda: U(y) == 2*Y)
# equal, or unequal, in rings that have no smaller one
for B in (QQ, GF(5)):
    T = B['x']['y']; y = T.gen(); U = PowerSeriesRing(T, 't')
    P('%s S(Y) == y' % B, lambda: Y == y); P('%s S(Y) - y == 0' % B, lambda: Y - y == 0); P('%s S(Y) == U(y)' % B, lambda: Y == U(y))
T = QQ['x']['y']; y = T.gen(); P('S(2*Y) == y', lambda: 2*Y == y); P('S(Y) != y', lambda: Y != y)
