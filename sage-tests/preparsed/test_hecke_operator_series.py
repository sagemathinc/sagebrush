# Generated from ../test_hecke_operator_series.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_11 = Integer(11); _sage_const_0 = Integer(0); _sage_const_25 = Integer(25)# A cusp converted by diagonal_matrix, and a Hecke operator beside constants of nested polynomials, series and matrices (outputs from Sage 10.10)
def tried(f):
    try:
        return f()
    except (TypeError, ValueError, AttributeError, ArithmeticError):
        return 'refused'
c = Cusp(_sage_const_1 /_sage_const_2 )
print(diagonal_matrix(QQ, [c, _sage_const_1 ]))
print(diagonal_matrix(QQ, [_sage_const_1 , c]).det(), diagonal_matrix(QQ, [c]), diagonal_matrix(QQ, [c, _sage_const_1 ]).base_ring(), diagonal_matrix(ZZ, [Cusp(_sage_const_3 ), _sage_const_1 ]).list(), diagonal_matrix(GF(_sage_const_5 ), [c, _sage_const_1 ]).list())
print([tried(lambda: diagonal_matrix(*a)) for a in [(QQ, [Cusp(oo), _sage_const_1 ]), (ZZ, [c, _sage_const_1 ]), ([c, _sage_const_1 ],)]])
# a series and a polynomial take no cusp, by * or by /
rings = [ZZ[['q']], QQ[['q']], GF(_sage_const_5 )[['q']], LaurentSeriesRing(ZZ, 'q'), LaurentSeriesRing(QQ, 'q'), ZZ['q'], QQ['q'], ZZ['q,r'], QQ['q,r']]
print([tried(lambda: R.gen()/c) for R in rings], [tried(lambda: R.gen()*c) for R in rings])
# x equals an operator over QQ when x is a constant, at every level of its ring
T = CuspForms(_sage_const_11 ).T(_sage_const_1 ); T5 = CuspForms(_sage_const_11 , _sage_const_2 , base_ring=GF(_sage_const_5 )).T(_sage_const_1 )
Z = ZZ[['q']]; Q = QQ[['q']]; LZ = LaurentSeriesRing(ZZ, 'q'); LQ = LaurentSeriesRing(QQ, 'q'); q = Z.gen(); x = ZZ['x'].gen()
def both(T, xs):
    print([(T == a, a == T, T != a, a != T) for a in xs])
both(T, [Q['x'](_sage_const_1 ), Q['x,y'](_sage_const_1 ), LQ['x'](_sage_const_1 ), LQ['x,y'](_sage_const_1 ), LZ(_sage_const_1 ), LQ(_sage_const_1 ), QQ['x'][['t']](_sage_const_1 ), QQ['x']['y'](_sage_const_1 ), Z['x'](_sage_const_1 ), Z['x,y'](_sage_const_1 ), LZ['x'](_sage_const_1 )])
both(T, [Q['x'](_sage_const_2 ), Q['x']([_sage_const_1 , Q.gen()]), Q['x'](_sage_const_1  + Q.gen()), Q['x'].gen(), Q['x,y'].gen(_sage_const_0 ) + _sage_const_1 , Z['x'](_sage_const_1  + _sage_const_5 *q), Z['x,y'](_sage_const_1  + _sage_const_5 *q), _sage_const_1  + _sage_const_5 *q, _sage_const_1  + _sage_const_5 *LZ.gen(), _sage_const_1  + _sage_const_5 *x])
both(T, [matrix([[a]]) for a in [Z(_sage_const_1 ), Q(_sage_const_1 ), LQ(_sage_const_1 ), ZZ['x'](_sage_const_1 ), QQ['x'](_sage_const_1 )]])
both(T, [matrix([[a]]) for a in [_sage_const_1  + _sage_const_5 *q, Q.gen(), Q(_sage_const_2 ), _sage_const_1  + _sage_const_5 *x]])
both(T, [matrix([[Q(a) for a in r] for r in m]) for m in [[[_sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_1 ]], [[_sage_const_1 , Q.gen()], [_sage_const_0 , _sage_const_1 ]], [[_sage_const_1 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 ]]]])
# over GF(5) each coefficient goes to GF(5) first; no ring over QQ maps there
both(T5, [_sage_const_1  + _sage_const_5 *q, _sage_const_1  + q, Z['x'](_sage_const_1  + _sage_const_5 *q), Z['x,y'](_sage_const_1 ), Z['x'](q), _sage_const_1  + _sage_const_5 *x, matrix([[_sage_const_1  + _sage_const_5 *q]]), matrix([[Z(_sage_const_1 )]]), matrix([[_sage_const_1  + _sage_const_5 *x]]), matrix([[_sage_const_1  + q]]), Zmod(_sage_const_25 )['x'](_sage_const_1 )])
both(T5, [Q['x'](_sage_const_1 ), Q['x,y'](_sage_const_1 ), LQ['x'](_sage_const_1 ), QQ['x'](_sage_const_1 ), matrix([[Q(_sage_const_1 )]]), matrix([[QQ['x'](_sage_const_1 )]])])