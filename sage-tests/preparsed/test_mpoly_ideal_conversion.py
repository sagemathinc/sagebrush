# Generated from ../test_mpoly_ideal_conversion.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_536870923 = Integer(536870923); _sage_const_3 = Integer(3)# Sage 10.10. Ring products use explicit conversion, including changes of arity.
def show(fn):
    try:
        print(fn())
    except Exception as e:
        print(type(e).__name__, str(e))

R = ZZ['x,y']
x,y = R.gens()
for K in (RR, AA, QQbar):
    A = K['y,x']
    show(lambda: (((x-y,x)*A).gens(), (A*K(_sage_const_2 )).gens(), K['y,x,w'](x)))
    show(lambda: A(ZZ['x,y,w'].gen()))
    P = ZZ['w,x,y']
    show(lambda: (K['x,y'](P.gen(_sage_const_1 )), A(P.gen(_sage_const_2 ))))
    show(lambda: A(P.gen(_sage_const_1 )))
    show(lambda: K['x,y'](P.gen()))
B = QQ['x,y']
show(lambda: ((B*GF(_sage_const_7 )(_sage_const_5 )).gens(), (QQ['x'].gen()*B).gens()))
for K in (QQ, ZZ, GF(_sage_const_7 )):
    A = K['x,y']
    S = GF(_sage_const_5 )['y,z,w']
    show(lambda: (A*(S.gen()-_sage_const_1 )).gens())
    show(lambda: A(S(_sage_const_4 )))
    show(lambda: [A(GF(p)['x,y,z'].gen()-_sage_const_1 ) for p in (_sage_const_5 ,_sage_const_536870923 )])

# List reduction, ideal normal form and exact membership can give different answers.
for f,G in [(_sage_const_3 *x,[_sage_const_2 ,x-y]), (_sage_const_3 *x,[_sage_const_4 ,_sage_const_2 *x+_sage_const_2 *y]), (_sage_const_3 *x,[_sage_const_2 *x+_sage_const_1 ,_sage_const_4 ]), (-_sage_const_5 *x,[_sage_const_2 *x+_sage_const_1 ,_sage_const_4 ])]:
    show(lambda: (f.reduce(G), R.ideal(G).reduce(f), f in R.ideal(G)))
show(lambda: (B.gen()**_sage_const_2 ).reduce([B.gen()+_sage_const_1 ,_sage_const_2 *B.gen()+_sage_const_1 ]))
implicit_multiplication(_sage_const_2 )
show(lambda: (LatexExpr('xyz'), sage_eval('(x+1)2', locals={'x':_sage_const_3 })))
implicit_multiplication(False)