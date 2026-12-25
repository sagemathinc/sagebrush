# Generated from ../test_quotient_audit.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_1p0 = RealNumber('1.0'); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_1p5 = RealNumber('1.5'); _sage_const_25 = Integer(25); _sage_const_10 = Integer(10); _sage_const_24 = Integer(24); _sage_const_16 = Integer(16)# Quotients of polynomial rings (operands, division, ideals), dimension, varieties and MILP arguments (audit B174), as Sage 10.10.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


R = PolynomialRing(GF(_sage_const_2 ), 'x,y'); x,y = R.gens(); Q = R.quo([x**_sage_const_2 -x,y**_sage_const_2 -y]); a = Q.gen()
S = PolynomialRing(QQ, 'u,v'); u,v = S.gens(); T = S.quo([u**_sage_const_2 -_sage_const_2 ,v**_sage_const_2 -_sage_const_3 ]); c,d = T.gens()
Z5 = PolynomialRing(GF(_sage_const_5 ), 's,t'); s,t = Z5.gens(); W = Z5.quo([s**_sage_const_2 -_sage_const_2 ]); w = W.gen(_sage_const_0 )
S = PolynomialRing(QQ, 'u,v'); u,v = S.gens()

row(lambda: ([Q.one()==z for z in (_sage_const_1 ,_sage_const_3 ,GF(_sage_const_2 )(_sage_const_1 ),GF(_sage_const_3 )(_sage_const_1 ),GF(_sage_const_4 ,'z').one(),QQ(_sage_const_1 ),QQ(_sage_const_1 )/_sage_const_3 ,_sage_const_1p0 ,Zmod(_sage_const_4 )(_sage_const_1 ),Zmod(_sage_const_6 )(_sage_const_1 ),True,'1',None,x,ZZ(_sage_const_1 ),int(_sage_const_1 ),float(_sage_const_1 ),RDF(_sage_const_1 ),CC(_sage_const_1 ),SR(_sage_const_1 ))]))
row(lambda: ([T.one()==z for z in (_sage_const_1 ,_sage_const_3 ,GF(_sage_const_2 )(_sage_const_1 ),QQ(_sage_const_1 ),QQ(_sage_const_1 )/_sage_const_3 ,_sage_const_1p0 ,'1',None,u,int(_sage_const_1 ),float(_sage_const_1 ),RDF(_sage_const_1 ))]))
row(lambda: T.one()==QQbar(_sage_const_1 ))
row(lambda: a+GF(_sage_const_3 )(_sage_const_1 ))
row(lambda: a+QQ(_sage_const_1 ))
row(lambda: a+_sage_const_1 /_sage_const_3 )
row(lambda: a+_sage_const_1p0 )
row(lambda: a+'x')
row(lambda: a+None)
row(lambda: a+True)
row(lambda: a+Zmod(_sage_const_4 )(_sage_const_1 ))
row(lambda: a+Zmod(_sage_const_6 )(_sage_const_3 ))
row(lambda: a+GF(_sage_const_2 )(_sage_const_1 ))
row(lambda: (a+GF(_sage_const_4 ,'z').gen()))
row(lambda: ((a+GF(_sage_const_4 ,'z').gen()).parent()))
row(lambda: a+x)
row(lambda: a+R.base_ring().one())
row(lambda: a+int(_sage_const_3 ))
row(lambda: a+float(_sage_const_1 ))
row(lambda: a*_sage_const_1 /_sage_const_3 )
row(lambda: QQ(_sage_const_1 )/_sage_const_3 +a)
row(lambda: GF(_sage_const_3 )(_sage_const_1 )*a)
row(lambda: 'x'+a)
row(lambda: a-QQ(_sage_const_1 ))
row(lambda: (c+_sage_const_1 /_sage_const_2 , c*_sage_const_2 /_sage_const_3 , c-QQ(_sage_const_7 )))
row(lambda: c+_sage_const_1p5 )
row(lambda: (c+RR(_sage_const_3 /_sage_const_2 )).parent())
row(lambda: c+GF(_sage_const_5 )(_sage_const_1 ))
row(lambda: c+QQbar(_sage_const_2 ).sqrt())
row(lambda: c+'u')
row(lambda: (w+_sage_const_3 , w+GF(_sage_const_5 )(_sage_const_3 ), w+Zmod(_sage_const_25 )(_sage_const_3 )))
row(lambda: w+QQ(_sage_const_1 )/_sage_const_2 )
row(lambda: w+Zmod(_sage_const_10 )(_sage_const_3 ))
row(lambda: (w+GF(_sage_const_25 ,'g').gen()))
row(lambda: w+GF(_sage_const_7 )(_sage_const_3 ))
row(lambda: c+sqrt(_sage_const_2 ))
row(lambda: (a+PolynomialRing(GF(_sage_const_2 ),'z').gen()))
row(lambda: (a+PolynomialRing(GF(_sage_const_2 ),'x').gen()))
row(lambda: (a+PolynomialRing(ZZ,'x,y').gen(_sage_const_0 )))
row(lambda: (c+PolynomialRing(ZZ,'u,v').gen(_sage_const_0 )))
row(lambda: (a+PolynomialRing(QQ,'x,y').gen(_sage_const_0 )))
row(lambda: (c+PolynomialRing(ZZ,'u').gen()))
row(lambda: (w+PolynomialRing(ZZ,'s,t').gen(_sage_const_0 )))
row(lambda: (w+PolynomialRing(GF(_sage_const_5 ),'t,s').gen(_sage_const_0 )))
row(lambda: (a+PolynomialRing(GF(_sage_const_2 ),'y,x').gen(_sage_const_0 )))
row(lambda: ([Q(z) for z in (_sage_const_1 ,_sage_const_3 ,-_sage_const_1 ,GF(_sage_const_2 )(_sage_const_1 ),QQ(_sage_const_3 ),QQ(_sage_const_1 )/_sage_const_3 ,'x+y',None,x*y,True,int(_sage_const_5 ))]))
row(lambda: Q(_sage_const_1p0 ))
row(lambda: Q(GF(_sage_const_3 )(_sage_const_1 )))
row(lambda: (Q(GF(_sage_const_4 ,'z').gen())))
row(lambda: Q(Zmod(_sage_const_4 )(_sage_const_1 )))
row(lambda: Q(QQ(_sage_const_1 )/_sage_const_2 ))
row(lambda: Q(_sage_const_1p5 ))
row(lambda: Q(float(_sage_const_1 )))
row(lambda: Q(float('nan')))
row(lambda: Q(oo))
row(lambda: Q([_sage_const_1 ]))
row(lambda: Q('q'))
row(lambda: (Q(PolynomialRing(QQ,'x,y').gen(_sage_const_0 ))))
row(lambda: Q(Zmod(_sage_const_6 )(_sage_const_1 )))
row(lambda: ([T(z) for z in (_sage_const_1 ,QQ(_sage_const_1 )/_sage_const_3 ,'u+v',None,u*v,True)]))
row(lambda: T(_sage_const_1p5 ))
row(lambda: T(sqrt(_sage_const_2 )))
row(lambda: (a**True, a**int(_sage_const_2 ), a**_sage_const_0 , a**_sage_const_2 ))
row(lambda: a**(_sage_const_1 /_sage_const_2 ))
row(lambda: a**-_sage_const_1 )
row(lambda: (c**-_sage_const_1 , c**-_sage_const_2 , (c+d)**-_sage_const_1 , _sage_const_1 /c))
row(lambda: a**_sage_const_1p0 )
row(lambda: a**(_sage_const_4 /_sage_const_2 ))
row(lambda: a**None)
row(lambda: (a/Q.one(), a/_sage_const_1 , a/_sage_const_3 ))
row(lambda: a/a)
row(lambda: a/_sage_const_2 )
row(lambda: a/_sage_const_0 )
row(lambda: Q.one()/a)
row(lambda: (c/d, d/c, c/_sage_const_2 , _sage_const_2 /c, c/(c+d)))
row(lambda: (c*d)/c)
row(lambda: Q(x*y)/Q(x))
row(lambda: (_sage_const_1 +a)/a)
row(lambda: c/_sage_const_0 )
row(lambda: (w/_sage_const_3 , _sage_const_1 /w, w/(w+_sage_const_1 )))
row(lambda: w/W.gen(_sage_const_1 ))
row(lambda: (W.gen(_sage_const_1 )*w)/W.gen(_sage_const_1 ))
row(lambda: (a/x, a/(x+_sage_const_1 )))
row(lambda: (Q.one().is_unit(), a.is_unit(), Q.zero().is_unit()))
row(lambda: (c.is_unit(), (c-_sage_const_2 ).is_unit()))
row(lambda: (W.gen(_sage_const_1 )).is_unit())
row(lambda: (~c, ~Q.one()))
row(lambda: ~a)
row(lambda: ~Q.zero())
row(lambda: c.inverse_of_unit())
row(lambda: (T.quo if False else S.quo([u**_sage_const_2 -_sage_const_1 ])).gen(_sage_const_0 ).is_unit())
row(lambda: (S.quo([u**_sage_const_2 -_sage_const_1 ]).gen(_sage_const_0 )-_sage_const_1 ).is_unit())
row(lambda: S.quo([u**_sage_const_2 -_sage_const_1 ]).gen(_sage_const_0 )**-_sage_const_1 )
row(lambda: S.quo([S(_sage_const_1 )]).one().is_unit())
row(lambda: Q.ideal(a).gens())
row(lambda: Q.ideal(a))
row(lambda: (Q.ideal([a,a+_sage_const_1 ]).gens(), Q.ideal(_sage_const_0 ).gens(), Q.ideal().gens()))
row(lambda: (a in Q.ideal(a), Q.one() in Q.ideal(a)))
row(lambda: (Q.ideal(a)==Q.ideal(a), Q.ideal(a)==Q.ideal(a+_sage_const_1 )))
row(lambda: Q.ideal(x*y).gens())
row(lambda: (a==float('inf'), a==float('nan'), a!=float('inf'), a==oo))
row(lambda: (a==x, x==a, a=='x', a=='xbar', hash(a)==hash(a)))
row(lambda: (Q.one()==PolynomialRing(GF(_sage_const_2 ),'x,y')(_sage_const_1 ), T.one()==Q.one()))
row(lambda: (a(_sage_const_0 ,_sage_const_1 )))
row(lambda: (bool(a), a.is_zero(), a.lift(), a.lift().parent()))
row(lambda: (-a, a-a, +a))
row(lambda: (Q==R.quo([x**_sage_const_2 -x,y**_sage_const_2 -y],names='x,y'), Q==R, Q==_sage_const_0 ))
row(lambda: (hash(Q)==hash(R.quo([x**_sage_const_2 -x,y**_sage_const_2 -y]))))
row(lambda: S.quo([u*v]).gen(_sage_const_0 )/S.quo([u*v]).gen(_sage_const_0 ))
row(lambda: (Q(x*y+x)/Q(x*y+x), Q(x+y)/Q(x+y+_sage_const_1 )))
row(lambda: (Q(x*y+x)/Q(x), Q(x*y)/Q(x+y)))
row(lambda: (Q.ideal([a,Q.gen(_sage_const_1 )]), Q.ideal(a,Q.gen(_sage_const_1 )), Q.ideal((a,Q.gen(_sage_const_1 )))))
row(lambda: (x in Q.ideal(a), _sage_const_1  in Q.ideal(a), _sage_const_0  in Q.ideal(a)))
row(lambda: (Q.ideal(a) <= Q.ideal(_sage_const_1 ), Q.ideal(_sage_const_1 ) <= Q.ideal(a)))
row(lambda: (Q.ideal(a).reduce(a+_sage_const_1 ), Q.ideal(a).reduce(Q.gen(_sage_const_1 )*a+Q.gen(_sage_const_1 ))))
row(lambda: ([MixedIntegerLinearProgram(solver=z).number_of_variables() for z in (None,'GLPK','glpk','HiGHS','PPL','GLPK/exact')]))
row(lambda: MixedIntegerLinearProgram(solver='not-a-solver'))
row(lambda: Q.one() == GF(_sage_const_3 )(_sage_const_1 ))
row(lambda: a + GF(_sage_const_3 )(_sage_const_1 ))
row(lambda: a + _sage_const_1 /_sage_const_2 )
row(lambda: a + 'x')
row(lambda: (a + GF(_sage_const_4 ,'z').gen()))
row(lambda: a + _sage_const_1 /_sage_const_3 )
row(lambda: (a == 'xbar', a == _sage_const_1 /_sage_const_1 , Q.one()==_sage_const_1 , Q.one()==_sage_const_3 , Q.one()==QQ(_sage_const_1 ), Q.one()==_sage_const_1 /_sage_const_3 ))
row(lambda: R.ideal(_sage_const_1 ).variety())
row(lambda: Q(None))
row(lambda: a == float('inf'))
row(lambda: a**True)
row(lambda: a/Q.one())
row(lambda: Q.one().is_unit())


def f():
    R2=PolynomialRing(GF(_sage_const_2 ),'y,x')
    Q1=R.quo([x**_sage_const_2 -x,y**_sage_const_2 -y],names='x,y')
    Q2=R2.quo([g**_sage_const_2 -g for g in R2.gens()],names='y,x')
    r=Q1(x)+Q2(R2.gen(_sage_const_1 ))
    return (r, r.parent()==Q1, r.parent()==Q2)


row(f)


def f():
    R2=PolynomialRing(GF(_sage_const_2 ),'y,x')
    Q1=R.quo([x**_sage_const_2 -x,y**_sage_const_2 -y],names='x,y')
    Q2=R2.quo([g**_sage_const_2 -g for g in R2.gens()],names='y,x')
    r=Q2(R2.gen(_sage_const_1 ))+Q1(x)*Q1(y)
    return (r, r.parent()==Q1, r.parent()==Q2)


row(f)


def f():
    R2=PolynomialRing(GF(_sage_const_2 ),'y,x')
    Q1=R.quo([x**_sage_const_2 -x,y**_sage_const_2 -y],names='x,y')
    Q2=R2.quo([g**_sage_const_2 -g for g in R2.gens()],names='y,x')
    return Q1(x)==Q2(R2.gen(_sage_const_1 )), Q1(x)==Q2(R2.gen(_sage_const_0 )), Q1(x)*Q2(R2.gen(_sage_const_0 ))


row(f)


def f():
    Q3=R.quo([x**_sage_const_2 -x])
    return (Q3(x)+a, a+Q3(x), a==Q3(x), (Q3(x)+a).parent()==Q)


row(f)


def f():
    Q3=R.quo([x**_sage_const_2 -y])
    return Q3(x)+a


row(f)


def f():
    Q3=R.quo([x**_sage_const_2 -x,y**_sage_const_2 -y],names='p,q')
    return Q3(x)+a


row(f)


def f():
    B=S.quo([u*v])
    p,q=B.gens()
    return (p**_sage_const_2 +q)/(p+q)


row(f)


def f():
    B=S.quo([u*v])
    p,q=B.gens()
    return (p**_sage_const_2 +q**_sage_const_2 )/(p+q), (p**_sage_const_3 *_sage_const_2 )/p, B(_sage_const_0 )/p


row(f)


def f():
    B=S.quo([u*v])
    p,q=B.gens()
    return p/q


row(f)


def f():
    B=S.quo([u**_sage_const_2 -v**_sage_const_3 ])
    p,q=B.gens()
    return (p*q+p**_sage_const_2 )/p, (p**_sage_const_2 )/q, (q**_sage_const_3 )/p


row(f)


def f():
    B=S.quo([u**_sage_const_2 -v**_sage_const_3 ])
    p,q=B.gens()
    return (_sage_const_1 +p).is_unit(), (B(_sage_const_3 )).is_unit(), _sage_const_1 /B(_sage_const_3 )


row(f)


def f():
    B=S.quo([u**_sage_const_2 +v**_sage_const_2 -_sage_const_1 ])
    p,q=B.gens()
    return ((_sage_const_1 -p)*(_sage_const_1 +p))/q, _sage_const_1 /(p**_sage_const_2 +q**_sage_const_2 ), (q**_sage_const_2 )/(_sage_const_1 -p)


row(f)


def f():
    R3=PolynomialRing(GF(_sage_const_7 ),'a,b,c',order='lex')
    B=R3.quo([R3.gen(_sage_const_0 )**_sage_const_3 -_sage_const_2 ,R3.gen(_sage_const_1 )**_sage_const_2 -_sage_const_3 ,R3.gen(_sage_const_2 )**_sage_const_2 -R3.gen(_sage_const_1 )])
    p,q,r=B.gens()
    e=p+q*r+_sage_const_3 
    return (e.is_unit(), e*(_sage_const_1 /e))


row(f)


def f():
    R3=PolynomialRing(GF(_sage_const_7 ),'a,b,c',order='lex')
    B=R3.quo([R3.gen(_sage_const_0 )**_sage_const_3 -_sage_const_2 ,R3.gen(_sage_const_1 )**_sage_const_2 -_sage_const_3 ,R3.gen(_sage_const_2 )**_sage_const_2 -R3.gen(_sage_const_1 )])
    p,q,r=B.gens()
    e=p+q*r+_sage_const_3 
    return ~e, p/(q+_sage_const_1 )


row(f)


def f():
    I=Q.ideal(a)
    J=Q.ideal(Q.gen(_sage_const_1 ))
    return (I+J, I*J)


row(f)


def f():
    I=Q.ideal(a)
    return (I.ring()==Q, I.ngens(), I.gen(_sage_const_0 ), I.is_zero(), Q.ideal(_sage_const_0 ).is_zero(), Q.ideal(_sage_const_1 ).is_one())


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.new_variable(binary=True, integer=True)[_sage_const_0 ]


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.new_variable(real=True, integer=True)[_sage_const_0 ]


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.new_variable(binary=True, real=True)[_sage_const_0 ]


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.is_real(p.new_variable()[_sage_const_0 ]), p.is_binary(p.new_variable(binary=True)[_sage_const_0 ])


row(f)


def f():
    R24=PolynomialRing(GF(_sage_const_2 ),_sage_const_24 ,'x')
    return R24.ideal(R24.gens()).dimension()


row(f)


def f():
    R16=PolynomialRing(GF(_sage_const_2 ),_sage_const_16 ,'x',order='lex')
    return R16.quo([g**_sage_const_2 -g for g in R16.gens()]).gen()


row(f)


def f():
    R2=PolynomialRing(GF(_sage_const_2 ),'y,x')
    Q1=R.quo([x**_sage_const_2 -x,y**_sage_const_2 -y],names='x,y')
    Q2=R2.quo([g**_sage_const_2 -g for g in R2.gens()],names='y,x')
    return Q1(x)+Q2(R2.gen(_sage_const_1 ))


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.is_binary(p.new_variable(binary=True, integer=True)[_sage_const_0 ])


row(f)