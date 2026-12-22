# Quotients of polynomial rings (operands, division, ideals), dimension, varieties and MILP arguments (audit B174), as Sage 10.10.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


R = PolynomialRing(GF(2), 'x,y'); x,y = R.gens(); Q = R.quo([x^2-x,y^2-y]); a = Q.gen()
S = PolynomialRing(QQ, 'u,v'); u,v = S.gens(); T = S.quo([u^2-2,v^2-3]); c,d = T.gens()
Z5 = PolynomialRing(GF(5), 's,t'); s,t = Z5.gens(); W = Z5.quo([s^2-2]); w = W.gen(0)
S = PolynomialRing(QQ, 'u,v'); u,v = S.gens()

row(lambda: ([Q.one()==z for z in (1,3,GF(2)(1),GF(3)(1),GF(4,'z').one(),QQ(1),QQ(1)/3,1.0,Zmod(4)(1),Zmod(6)(1),True,'1',None,x,ZZ(1),int(1),float(1),RDF(1),CC(1),SR(1))]))
row(lambda: ([T.one()==z for z in (1,3,GF(2)(1),QQ(1),QQ(1)/3,1.0,'1',None,u,int(1),float(1),RDF(1))]))
row(lambda: T.one()==QQbar(1))
row(lambda: a+GF(3)(1))
row(lambda: a+QQ(1))
row(lambda: a+1/3)
row(lambda: a+1.0)
row(lambda: a+'x')
row(lambda: a+None)
row(lambda: a+True)
row(lambda: a+Zmod(4)(1))
row(lambda: a+Zmod(6)(3))
row(lambda: a+GF(2)(1))
row(lambda: (a+GF(4,'z').gen()))
row(lambda: ((a+GF(4,'z').gen()).parent()))
row(lambda: a+x)
row(lambda: a+R.base_ring().one())
row(lambda: a+int(3))
row(lambda: a+float(1))
row(lambda: a*1/3)
row(lambda: QQ(1)/3+a)
row(lambda: GF(3)(1)*a)
row(lambda: 'x'+a)
row(lambda: a-QQ(1))
row(lambda: (c+1/2, c*2/3, c-QQ(7)))
row(lambda: c+1.5)
row(lambda: (c+RR(3/2)).parent())
row(lambda: c+GF(5)(1))
row(lambda: c+QQbar(2).sqrt())
row(lambda: c+'u')
row(lambda: (w+3, w+GF(5)(3), w+Zmod(25)(3)))
row(lambda: w+QQ(1)/2)
row(lambda: w+Zmod(10)(3))
row(lambda: (w+GF(25,'g').gen()))
row(lambda: w+GF(7)(3))
row(lambda: c+sqrt(2))
row(lambda: (a+PolynomialRing(GF(2),'z').gen()))
row(lambda: (a+PolynomialRing(GF(2),'x').gen()))
row(lambda: (a+PolynomialRing(ZZ,'x,y').gen(0)))
row(lambda: (c+PolynomialRing(ZZ,'u,v').gen(0)))
row(lambda: (a+PolynomialRing(QQ,'x,y').gen(0)))
row(lambda: (c+PolynomialRing(ZZ,'u').gen()))
row(lambda: (w+PolynomialRing(ZZ,'s,t').gen(0)))
row(lambda: (w+PolynomialRing(GF(5),'t,s').gen(0)))
row(lambda: (a+PolynomialRing(GF(2),'y,x').gen(0)))
row(lambda: ([Q(z) for z in (1,3,-1,GF(2)(1),QQ(3),QQ(1)/3,'x+y',None,x*y,True,int(5))]))
row(lambda: Q(1.0))
row(lambda: Q(GF(3)(1)))
row(lambda: (Q(GF(4,'z').gen())))
row(lambda: Q(Zmod(4)(1)))
row(lambda: Q(QQ(1)/2))
row(lambda: Q(1.5))
row(lambda: Q(float(1)))
row(lambda: Q(float('nan')))
row(lambda: Q(oo))
row(lambda: Q([1]))
row(lambda: Q('q'))
row(lambda: (Q(PolynomialRing(QQ,'x,y').gen(0))))
row(lambda: Q(Zmod(6)(1)))
row(lambda: ([T(z) for z in (1,QQ(1)/3,'u+v',None,u*v,True)]))
row(lambda: T(1.5))
row(lambda: T(sqrt(2)))
row(lambda: (a^True, a^int(2), a^0, a^2))
row(lambda: a^(1/2))
row(lambda: a^-1)
row(lambda: (c^-1, c^-2, (c+d)^-1, 1/c))
row(lambda: a^1.0)
row(lambda: a^(4/2))
row(lambda: a^None)
row(lambda: (a/Q.one(), a/1, a/3))
row(lambda: a/a)
row(lambda: a/2)
row(lambda: a/0)
row(lambda: Q.one()/a)
row(lambda: (c/d, d/c, c/2, 2/c, c/(c+d)))
row(lambda: (c*d)/c)
row(lambda: Q(x*y)/Q(x))
row(lambda: (1+a)/a)
row(lambda: c/0)
row(lambda: (w/3, 1/w, w/(w+1)))
row(lambda: w/W.gen(1))
row(lambda: (W.gen(1)*w)/W.gen(1))
row(lambda: (a/x, a/(x+1)))
row(lambda: (Q.one().is_unit(), a.is_unit(), Q.zero().is_unit()))
row(lambda: (c.is_unit(), (c-2).is_unit()))
row(lambda: (W.gen(1)).is_unit())
row(lambda: (~c, ~Q.one()))
row(lambda: ~a)
row(lambda: ~Q.zero())
row(lambda: c.inverse_of_unit())
row(lambda: (T.quo if False else S.quo([u^2-1])).gen(0).is_unit())
row(lambda: (S.quo([u^2-1]).gen(0)-1).is_unit())
row(lambda: S.quo([u^2-1]).gen(0)^-1)
row(lambda: S.quo([S(1)]).one().is_unit())
row(lambda: Q.ideal(a).gens())
row(lambda: Q.ideal(a))
row(lambda: (Q.ideal([a,a+1]).gens(), Q.ideal(0).gens(), Q.ideal().gens()))
row(lambda: (a in Q.ideal(a), Q.one() in Q.ideal(a)))
row(lambda: (Q.ideal(a)==Q.ideal(a), Q.ideal(a)==Q.ideal(a+1)))
row(lambda: Q.ideal(x*y).gens())
row(lambda: (a==float('inf'), a==float('nan'), a!=float('inf'), a==oo))
row(lambda: (a==x, x==a, a=='x', a=='xbar', hash(a)==hash(a)))
row(lambda: (Q.one()==PolynomialRing(GF(2),'x,y')(1), T.one()==Q.one()))
row(lambda: (a(0,1)))
row(lambda: (bool(a), a.is_zero(), a.lift(), a.lift().parent()))
row(lambda: (-a, a-a, +a))
row(lambda: (Q==R.quo([x^2-x,y^2-y],names='x,y'), Q==R, Q==0))
row(lambda: (hash(Q)==hash(R.quo([x^2-x,y^2-y]))))
row(lambda: S.quo([u*v]).gen(0)/S.quo([u*v]).gen(0))
row(lambda: (Q(x*y+x)/Q(x*y+x), Q(x+y)/Q(x+y+1)))
row(lambda: (Q(x*y+x)/Q(x), Q(x*y)/Q(x+y)))
row(lambda: (Q.ideal([a,Q.gen(1)]), Q.ideal(a,Q.gen(1)), Q.ideal((a,Q.gen(1)))))
row(lambda: (x in Q.ideal(a), 1 in Q.ideal(a), 0 in Q.ideal(a)))
row(lambda: (Q.ideal(a) <= Q.ideal(1), Q.ideal(1) <= Q.ideal(a)))
row(lambda: (Q.ideal(a).reduce(a+1), Q.ideal(a).reduce(Q.gen(1)*a+Q.gen(1))))
row(lambda: ([MixedIntegerLinearProgram(solver=z).number_of_variables() for z in (None,'GLPK','glpk','HiGHS','PPL','GLPK/exact')]))
row(lambda: MixedIntegerLinearProgram(solver='not-a-solver'))
row(lambda: Q.one() == GF(3)(1))
row(lambda: a + GF(3)(1))
row(lambda: a + 1/2)
row(lambda: a + 'x')
row(lambda: (a + GF(4,'z').gen()))
row(lambda: a + 1/3)
row(lambda: (a == 'xbar', a == 1/1, Q.one()==1, Q.one()==3, Q.one()==QQ(1), Q.one()==1/3))
row(lambda: R.ideal(1).variety())
row(lambda: Q(None))
row(lambda: a == float('inf'))
row(lambda: a^True)
row(lambda: a/Q.one())
row(lambda: Q.one().is_unit())


def f():
    R2=PolynomialRing(GF(2),'y,x')
    Q1=R.quo([x^2-x,y^2-y],names='x,y')
    Q2=R2.quo([g^2-g for g in R2.gens()],names='y,x')
    r=Q1(x)+Q2(R2.gen(1))
    return (r, r.parent()==Q1, r.parent()==Q2)


row(f)


def f():
    R2=PolynomialRing(GF(2),'y,x')
    Q1=R.quo([x^2-x,y^2-y],names='x,y')
    Q2=R2.quo([g^2-g for g in R2.gens()],names='y,x')
    r=Q2(R2.gen(1))+Q1(x)*Q1(y)
    return (r, r.parent()==Q1, r.parent()==Q2)


row(f)


def f():
    R2=PolynomialRing(GF(2),'y,x')
    Q1=R.quo([x^2-x,y^2-y],names='x,y')
    Q2=R2.quo([g^2-g for g in R2.gens()],names='y,x')
    return Q1(x)==Q2(R2.gen(1)), Q1(x)==Q2(R2.gen(0)), Q1(x)*Q2(R2.gen(0))


row(f)


def f():
    Q3=R.quo([x^2-x])
    return (Q3(x)+a, a+Q3(x), a==Q3(x), (Q3(x)+a).parent()==Q)


row(f)


def f():
    Q3=R.quo([x^2-y])
    return Q3(x)+a


row(f)


def f():
    Q3=R.quo([x^2-x,y^2-y],names='p,q')
    return Q3(x)+a


row(f)


def f():
    B=S.quo([u*v])
    p,q=B.gens()
    return (p^2+q)/(p+q)


row(f)


def f():
    B=S.quo([u*v])
    p,q=B.gens()
    return (p^2+q^2)/(p+q), (p^3*2)/p, B(0)/p


row(f)


def f():
    B=S.quo([u*v])
    p,q=B.gens()
    return p/q


row(f)


def f():
    B=S.quo([u^2-v^3])
    p,q=B.gens()
    return (p*q+p^2)/p, (p^2)/q, (q^3)/p


row(f)


def f():
    B=S.quo([u^2-v^3])
    p,q=B.gens()
    return (1+p).is_unit(), (B(3)).is_unit(), 1/B(3)


row(f)


def f():
    B=S.quo([u^2+v^2-1])
    p,q=B.gens()
    return ((1-p)*(1+p))/q, 1/(p^2+q^2), (q^2)/(1-p)


row(f)


def f():
    R3=PolynomialRing(GF(7),'a,b,c',order='lex')
    B=R3.quo([R3.gen(0)^3-2,R3.gen(1)^2-3,R3.gen(2)^2-R3.gen(1)])
    p,q,r=B.gens()
    e=p+q*r+3
    return (e.is_unit(), e*(1/e))


row(f)


def f():
    R3=PolynomialRing(GF(7),'a,b,c',order='lex')
    B=R3.quo([R3.gen(0)^3-2,R3.gen(1)^2-3,R3.gen(2)^2-R3.gen(1)])
    p,q,r=B.gens()
    e=p+q*r+3
    return ~e, p/(q+1)


row(f)


def f():
    I=Q.ideal(a)
    J=Q.ideal(Q.gen(1))
    return (I+J, I*J)


row(f)


def f():
    I=Q.ideal(a)
    return (I.ring()==Q, I.ngens(), I.gen(0), I.is_zero(), Q.ideal(0).is_zero(), Q.ideal(1).is_one())


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.new_variable(binary=True, integer=True)[0]


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.new_variable(real=True, integer=True)[0]


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.new_variable(binary=True, real=True)[0]


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.is_real(p.new_variable()[0]), p.is_binary(p.new_variable(binary=True)[0])


row(f)


def f():
    R24=PolynomialRing(GF(2),24,'x')
    return R24.ideal(R24.gens()).dimension()


row(f)


def f():
    R16=PolynomialRing(GF(2),16,'x',order='lex')
    return R16.quo([g^2-g for g in R16.gens()]).gen()


row(f)


def f():
    R2=PolynomialRing(GF(2),'y,x')
    Q1=R.quo([x^2-x,y^2-y],names='x,y')
    Q2=R2.quo([g^2-g for g in R2.gens()],names='y,x')
    return Q1(x)+Q2(R2.gen(1))


row(f)


def f():
    p=MixedIntegerLinearProgram(solver='GLPK')
    return p.is_binary(p.new_variable(binary=True, integer=True)[0])


row(f)
