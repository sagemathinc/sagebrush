# Generated from ../test_vector_beside_series.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_100 = Integer(100); _sage_const_3p14159265358979323846 = RealNumber('3.14159265358979323846'); _sage_const_3p15 = RealNumber('3.15'); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0p1 = RealNumber('0.1'); _sage_const_30 = Integer(30); _sage_const_0p2 = RealNumber('0.2'); _sage_const_7 = Integer(7)# (vectors over series beside other vectors, both ways round: #23518's review)
def rows(u, v):
    return ''.join(str(b)[_sage_const_0 ] for b in (u == v, v == u, u != v, v != u))

for F in (GF(_sage_const_5 ), GF(_sage_const_2 ), Zmod(_sage_const_6 ), GF(_sage_const_4 , 'a'), QQ):
    L = LaurentSeriesRing(F, 't'); t = L.gen()
    print(F, [rows(vector(e), vector(L, e)) for e in ([t, _sage_const_1 ], [t, _sage_const_2 ], [_sage_const_1 , t], [t, t], [t + _sage_const_1 , _sage_const_3 ])], rows(vector([t, _sage_const_1 ]), vector(L, [_sage_const_1 , t])))

K = QuadraticField(_sage_const_2 )
for F in (K, RR, CC, RDF, CDF, QQbar, RealField(_sage_const_100 ), RIF):
    for B in (QQ, ZZ, K):
        print(F, '|', B, [rows(vector(F, [_sage_const_1 , _sage_const_2 ]), vector(R(B, 't'), e)) for R in (LaurentSeriesRing, PowerSeriesRing) for e in ([_sage_const_1 , _sage_const_2 ], [_sage_const_1 , _sage_const_3 ], [_sage_const_0 , _sage_const_0 ])])
print([rows(vector(RIF, [_sage_const_1 , _sage_const_2 ]), vector(LaurentSeriesRing(B, 't'), [_sage_const_1 , _sage_const_2 ])) for B in (RR, RDF, CC)])

# (the coefficient rings, by the first letters of their names; the endpoints of intervals)
S = {n: PowerSeriesRing(F, 't') for n, F in dict(ZZ=ZZ, QQ=QQ, RR=RR, R100=RealField(_sage_const_100 ), CC=CC, QQbar=QQbar, AA=AA, RIF=RIF, SR=SR, G5=GF(_sage_const_5 ), K=K).items()}
for n, A in S.items():
    print(n, ''.join(str(vector(A, [_sage_const_1 , _sage_const_2 ]) == vector(B, [_sage_const_1 , _sage_const_2 ]))[_sage_const_0 ] for B in S.values()),
          ''.join(str(vector(LaurentSeriesRing(A.base_ring(), 't'), [_sage_const_1 , _sage_const_2 ]) == vector(B.base_ring()['t'], [_sage_const_1 , _sage_const_2 ]))[_sage_const_0 ] for m, B in S.items() if m != 'RIF'))
third = [vector(S[n], [S[n](_sage_const_1 /_sage_const_3 ) + S[n].gen(), _sage_const_1 ]) for n in ('QQ', 'RR', 'R100', 'CC')]
print([u == v for u in third for v in third], [vector(S['RIF'], [_sage_const_1 /_sage_const_3 , _sage_const_1 ])] * _sage_const_2 )
for names in ('t,u', 'u,t'):
    for R in (QQ[names], Frac(QQ[names]), SR[names]):
        t, u = R('t'), R('u')
        for n in ('QQ', 'RIF', 'SR'):
            s = S[n].gen()
            print(names, n, [rows(vector(S[n], [a, _sage_const_1 ]), vector(R, [b, _sage_const_1 ])) for a, b in ((s, t), (s + s**_sage_const_2 , t + t**_sage_const_2 ), (s, u), (_sage_const_1 , _sage_const_1 ), (_sage_const_2 , _sage_const_1 ))])
print(rows(vector(S['SR'], [SR('t'), _sage_const_1 ]), vector(QQ['t,u'], [QQ['t,u']('t'), _sage_const_1 ])), rows(vector(S['SR'], [_sage_const_0 , _sage_const_0 ]), vector(GF(_sage_const_5 ), [_sage_const_0 , _sage_const_0 ])))
s = S['QQ'].gen()
print([rows(vector([s + O(s**k), _sage_const_1 ]), vector(RR['t'], [RR['t'].gen() + RR['t'].gen()**_sage_const_2 , _sage_const_1 ])) for k in (_sage_const_2 , _sage_const_3 )])
for a, b in ((_sage_const_3p14159265358979323846 , _sage_const_3p15 ), (_sage_const_3 , _sage_const_3p14159265358979323846 ), (_sage_const_1 /_sage_const_3 , _sage_const_0p5 ), (RealField(_sage_const_100 )(_sage_const_1 /_sage_const_3 ), _sage_const_1 ), (_sage_const_0p1 , RealField(_sage_const_30 )(_sage_const_0p2 ))):
    print(RIF(a, b).endpoints(), RIF(a) == RIF(a), a in RIF(a, b))

# (intervals beside Laurent series: equal where they overlap)
for F in (RIF, RealIntervalField(_sage_const_100 )):
    L, P = LaurentSeriesRing(QQ, 't'), PowerSeriesRing(QQ, 't')
    print([(vector(F, [a, _sage_const_2 ]) == vector(L, [b, _sage_const_2 ]), vector(L, [b, _sage_const_2 ]) == vector(F, [a, _sage_const_2 ]), vector(F, [a, _sage_const_2 ]) == vector(P, [b, _sage_const_2 ])) for a, b in ((_sage_const_1 /_sage_const_3 , _sage_const_1 /_sage_const_3 ), (_sage_const_1 /_sage_const_2 , _sage_const_1 /_sage_const_2 ), (F(_sage_const_1 , _sage_const_2 ), _sage_const_1 ), (F(_sage_const_1 , _sage_const_2 ), _sage_const_3 ), (_sage_const_1 /_sage_const_3 , _sage_const_1 /_sage_const_7 ))])
print(vector(LaurentSeriesRing(RIF, 't'), [_sage_const_1 /_sage_const_3 , _sage_const_1 ]) == vector(QQ, [_sage_const_1 /_sage_const_3 , _sage_const_1 ]), vector(QQbar, [_sage_const_1 /_sage_const_3 , _sage_const_1 ]) == vector(LaurentSeriesRing(RIF, 't'), [_sage_const_1 /_sage_const_3 , _sage_const_1 ]))