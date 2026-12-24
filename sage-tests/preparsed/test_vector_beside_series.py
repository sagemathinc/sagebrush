# Generated from ../test_vector_beside_series.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_100 = Integer(100)# (vectors over series beside other vectors, both ways round: #23518's review)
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