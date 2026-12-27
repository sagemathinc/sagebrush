# A constant polynomial equals a number of the same value, exact or not.
P = [PolynomialRing(ZZ,'t'), PolynomialRing(QQ,'t'), PolynomialRing(QQ,'t,u'), PolynomialRing(ZZ,'t,u')]
N = [1.0, float(1), RR(1), RealField(100)(1), CC(1), complex(1), RDF(1), CDF(1), RIF(1), 1.5, -1, 1, 1/1, True, QQbar(1), AA(1), None, 'a', float('nan'), CC(1,1), GF(5)(1), Integers(3)(1)]
def e(f):
    try: return 'TF'[int(not f())] if isinstance(f(), bool) else repr(f())
    except Exception as z: return type(z).__name__
for R in P:
    p = R(1); g = R.gen() if R.ngens() == 1 else R.gen(0)
    print(R); print('  ', [e(lambda: p == n) for n in N]); print('  ', [e(lambda: n == p) for n in N])
    print('  ', [e(lambda: p != n) for n in N]); print('  ', [e(lambda: g == n) for n in N], [e(lambda: R(0) == z) for z in [0.0, float(0), 0, CC(0)]])
R = PolynomialRing(QQ,'t'); t = R.gen()
print([R(1/2) == 0.5, 0.5 == R(1/2), R(1/3) == RR(1/3), R(1/3) == 0.3333, R(1/10) == 0.1, R(2^60+1) == RR(2^60), R(2^60+1) == float(2^60), R(1/3) == float(1/3), R(1/2) == CC(0.5)])
S = PolynomialRing(RR,'t'); print([t == S.gen(), t/2 == S.gen()*0.5, S.gen() == t, t + 0.5 == t + 1/2, t^2/3 == S.gen()^2/3])
T.<a,b> = ZZ[]; print([T(6) == GF(5)(1), 5*a+1 == GF(5)(1), 3*a+1 == GF(5)(1), T(4) == Integers(3)(1), 0*a == GF(3)(0), GF(9,'z')(1) == T(4), a*b == 1.0, T(2^60+1) == RR(2^60)])
Z.<z> = ZZ[]; print([Z(6) == GF(5)(1), 5*z+1 == GF(5)(1), 3*z+1 == GF(5)(1), Z(4) == GF(9,'w')(1), Z(-1) == Integers(2^70)(-1), Z(2) == QQbar(2).sqrt()^2, Z(2) == AA(2).sqrt()^2, Z(2) == QQbar(2).sqrt()])
print(1.0 in [R(1)], R(1) in [1.0], [1.0, 2.0].index(R(2)), 0.5 in R)
B = 10^400; four = lambda p, n: ''.join('TF'[int(not c)] for c in (p == n, p != n, n == p, n != p))
for p in (R, T, Z):
    print([four(p(B), n) for n in (CC(1), CDF(1), complex(1), RR(1), RDF(1), RR(B), ComplexField(100)(B))], [four(p(1), n) for n in (ComplexField(100)(1), ComplexField(20)(1), RealField(20)(1), RIF(1), RIF(0, 2), RIF(2), QQbar(2))], four(p.gen(0), RIF(0, 2)))
print([four(R(1/B), n) for n in (CC(0), RR(0), CDF(0), RealField(30)(0))], [four(q(1/3), n) for q in (R, T.change_ring(QQ)) for n in (RIF(1/3), ComplexField(100)(1/3), ComplexField(20)(1/3), CC(1/3), RealField(200)(1/3))])
print(R(B) in [CC(1)], [CC(1), R(B)].index(R(B)))
