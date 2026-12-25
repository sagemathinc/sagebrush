# (vectors over series beside other vectors, both ways round: #23518's review)
def rows(u, v):
    return ''.join(str(b)[0] for b in (u == v, v == u, u != v, v != u))

for F in (GF(5), GF(2), Zmod(6), GF(4, 'a'), QQ):
    L = LaurentSeriesRing(F, 't'); t = L.gen()
    print(F, [rows(vector(e), vector(L, e)) for e in ([t, 1], [t, 2], [1, t], [t, t], [t + 1, 3])], rows(vector([t, 1]), vector(L, [1, t])))

K = QuadraticField(2)
for F in (K, RR, CC, RDF, CDF, QQbar, RealField(100), RIF):
    for B in (QQ, ZZ, K):
        print(F, '|', B, [rows(vector(F, [1, 2]), vector(R(B, 't'), e)) for R in (LaurentSeriesRing, PowerSeriesRing) for e in ([1, 2], [1, 3], [0, 0])])
print([rows(vector(RIF, [1, 2]), vector(LaurentSeriesRing(B, 't'), [1, 2])) for B in (RR, RDF, CC)])

# (the coefficient rings, by the first letters of their names; the endpoints of intervals)
S = {n: PowerSeriesRing(F, 't') for n, F in dict(ZZ=ZZ, QQ=QQ, RR=RR, R100=RealField(100), CC=CC, QQbar=QQbar, AA=AA, RIF=RIF, SR=SR, G5=GF(5), K=K).items()}
for n, A in S.items():
    print(n, ''.join(str(vector(A, [1, 2]) == vector(B, [1, 2]))[0] for B in S.values()),
          ''.join(str(vector(LaurentSeriesRing(A.base_ring(), 't'), [1, 2]) == vector(B.base_ring()['t'], [1, 2]))[0] for m, B in S.items() if m != 'RIF'))
third = [vector(S[n], [S[n](1/3) + S[n].gen(), 1]) for n in ('QQ', 'RR', 'R100', 'CC')]
print([u == v for u in third for v in third], [vector(S['RIF'], [1/3, 1])] * 2)
for names in ('t,u', 'u,t'):
    for R in (QQ[names], Frac(QQ[names]), SR[names]):
        t, u = R('t'), R('u')
        for n in ('QQ', 'RIF', 'SR'):
            s = S[n].gen()
            print(names, n, [rows(vector(S[n], [a, 1]), vector(R, [b, 1])) for a, b in ((s, t), (s + s^2, t + t^2), (s, u), (1, 1), (2, 1))])
print(rows(vector(S['SR'], [SR('t'), 1]), vector(QQ['t,u'], [QQ['t,u']('t'), 1])), rows(vector(S['SR'], [0, 0]), vector(GF(5), [0, 0])))
s = S['QQ'].gen()
print([rows(vector([s + O(s^k), 1]), vector(RR['t'], [RR['t'].gen() + RR['t'].gen()^2, 1])) for k in (2, 3)])
for a, b in ((3.14159265358979323846, 3.15), (3, 3.14159265358979323846), (1/3, 0.5), (RealField(100)(1/3), 1), (0.1, RealField(30)(0.2))):
    print(RIF(a, b).endpoints(), RIF(a) == RIF(a), a in RIF(a, b))

# (intervals beside Laurent series: equal where they overlap)
for F in (RIF, RealIntervalField(100)):
    L, P = LaurentSeriesRing(QQ, 't'), PowerSeriesRing(QQ, 't')
    print([(vector(F, [a, 2]) == vector(L, [b, 2]), vector(L, [b, 2]) == vector(F, [a, 2]), vector(F, [a, 2]) == vector(P, [b, 2])) for a, b in ((1/3, 1/3), (1/2, 1/2), (F(1, 2), 1), (F(1, 2), 3), (1/3, 1/7))])
print(vector(LaurentSeriesRing(RIF, 't'), [1/3, 1]) == vector(QQ, [1/3, 1]), vector(QQbar, [1/3, 1]) == vector(LaurentSeriesRing(RIF, 't'), [1/3, 1]))
