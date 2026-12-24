# Generated from ../test_vector_named_ring.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0); _sage_const_0p0 = RealNumber('0.0')# vector(R, n, entries), vector(R, n) and vector(R, {i: x}) keep the ring R; a number 0 among generators is the zero vector.
def t(f):
    try: return repr(f()).replace('\n',';')
    except Exception as e: return type(e).__name__
x=QQ['x'].gen(); y=GF(_sage_const_5 )['x'].gen()
for R in [GF(_sage_const_2 )['x,y'], QQ['x,y'], Frac(QQ['x,y']), LaurentSeriesRing(QQ,'q'), QQ['x'].quotient(x**_sage_const_2 +_sage_const_1 ), GF(_sage_const_5 )['x'].quotient(y**_sage_const_2 +_sage_const_2 ), RIF, RDF, CC, GF(_sage_const_4 ,'b'), Zmod(_sage_const_6 ), QQ['x'], GF(_sage_const_3 )['x'], QQ[['s']], ZZ, SR]:
    for a in [(R,_sage_const_2 ,[_sage_const_1 ,_sage_const_0 ]), (R,_sage_const_2 ), (R,{_sage_const_1 :_sage_const_1 }), (R,_sage_const_3 ,{_sage_const_1 :_sage_const_1 }), (R,[_sage_const_1 ,_sage_const_0 ])]:
        print(R, len(a), t(lambda: vector(*a).base_ring() is R), t(lambda: vector(*a)[_sage_const_0 ].parent() == R), t(lambda: vector(*a)), t(lambda: vector(*a)+vector(*a)), t(lambda: _sage_const_5 *vector(*a)))
    print(t(lambda: vector(R,_sage_const_3 ,[_sage_const_1 ,_sage_const_2 ])), t(lambda: vector(R,['a',_sage_const_1 ])))
for V in [QQ**_sage_const_3 , QQ**_sage_const_1 , GF(_sage_const_5 )**_sage_const_3 , VectorSpace(GF(_sage_const_4 ,'b'),_sage_const_2 ), VectorSpace(RDF,_sage_const_2 ), (QQ**_sage_const_3 ).subspace([[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]]), (GF(_sage_const_5 )**_sage_const_3 ).subspace([[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]])]:
    n=V.degree()
    for g in [[_sage_const_0 ], [_sage_const_0 ,_sage_const_0 ], (_sage_const_0 ,), [], [QQ(_sage_const_0 )], [_sage_const_0p0 ], [_sage_const_1 ], [_sage_const_0 ,[_sage_const_0 ]*n], [_sage_const_0 ,V.basis()[_sage_const_0 ]], _sage_const_0 ]:
        print(n, g, t(lambda: V.subspace(g).dimension()), t(lambda: V.span(g).dimension()), t(lambda: V.subspace(g).base_ring() is V.base_ring()))
    print(t(lambda: V.subspace(z for z in [_sage_const_0 ,_sage_const_0 ]).dimension()), t(lambda: V.span(z for z in [_sage_const_0 ,_sage_const_0 ]).dimension()))