# rewritten from public sources: Sage 10.10 printed answers
import operator,sys
from fractions import Fraction
sys.tracebacklimit=0

def show(f):
    try: print(f())
    except Exception as err: print(type(err).__name__)

def check(a,b):
    row=[]
    for f in [operator.eq,operator.ne,operator.lt,operator.le,operator.gt,operator.ge]:
        for u,v in [(a,b),(b,a)]:
            try: row.append(str(f(u,v)))
            except Exception as err:row.append(type(err).__name__)
    print(" ".join(row))

def exercise():
    x=QQ['x'].gen()
    j=QuadraticField(-1,'j').gen()
    z=CyclotomicField(8).gen()
    for a,b in [(I,I),(-I,I),(I/3,j/3),(1+2*I,2*j+1),(I^2,-1),(0*I,0),
                (I,z^2),(I,QQbar(-1).sqrt()),(I,AA(1)),(I,CC(0,1)),(I,CDF(0,1)),
                (I,ComplexField(91)(0,1)),(I,complex(0,1)),(I,GF(5)(2)),(I,x),(I,None)]:
        check(a,b)
    print([1,I,j].index(I),[1,I,j].count(I),I in [z^2],sum(w!=I for w in (I,j,z,z^2)))
    print({I:2}[I],len({I,1*I,I+0}),{True:5}[I==I])
    print(matrix([[I,1],[2,I]])==matrix([[I,1],[2,I]]),vector([1,I])==vector([1,I]))
    t=QQbar['t'].gen()
    print([r==I for r in sorted((t^2+1).roots(multiplicities=False))])
    print(I==SR.var('r'),I<sqrt(2),I<oo)
    y=SR.var('y')
    a=QuadraticField(3,'v').gen()
    c=CyclotomicField(7).gen()
    for w in [a,c,AA(3).sqrt(),QQbar(-3).sqrt()]:
        check(w,y==1)
        check(w,y<2)
    check(a,oo)
    check(AA(2),-oo)
    print(c==oo,oo!=c)
    for k in [1,2,4,6]:
        w=e^(2*pi*I*k/7)
        print(bool(c^k==w),bool(w==c^k),bool(c^k!=w))
    check(a,AA(3).sqrt())
    check(a,QuadraticField(12,'u').gen()/2)
    check(j,c)
    check(z+z^-1,QQbar(2).sqrt())
    q=3+2^-1050000
    for K in [RR,RDF,RealField(83),CC,CDF,ComplexField(101)]:
        check(K(3),q)
        check(K(1/2),Fraction(int(1),int(2)))
    check(AA(1/2),Fraction(int(1),int(2)))
    H=ComplexField(110)
    for u in [2^-1300,2^1300]:
        check(CC(u),u)
        check(CDF(u),u)
        check(H(u),CDF(u))
        check(H(u),complex(float(RDF(u))))
        check(H(0,u),CDF(0,u))
    check(H(1,2),complex(1,2))
    check(CC(1,2),complex(1,2))
    check(RDF(5^900),5^900)
    check(AA(1/3),CC(1/3,1))
    check(QQbar(-1).sqrt(),complex(0,1))
    check(QQbar(-1).sqrt(),CC(0,1))
    for A in (AA,QQbar):
        P=A['t']
        t=P.gen()
        for B in (RR,CC,CDF):
            S=B['t']
            check(P(1/3),S(1/3))
            check(t/3+1,S.gen()/3+1)
            check(P(1/3),B(1/3))
        check(t,float('nan'))
        check(P(2),complex(2))
        check(P(2),complex(0,1))
    check(AA['t'](2),float('nan'))
    for u in [CDF(2),H(2)]:
        check(a.parent()['t'](2),u)
    for i in [SR(1),SR(2),SR(1/2),pi,a,a.parent()(2)]:
        show(lambda:(x^2+3*x+4)[i])
    for B in (GF(3),GF(11),GF(25,'w')):
        p,r=PolynomialRing(B,'p,r').gens()
        L=[p,-p+r,r-1]
        for k in range(3): print(sorted(L[k:]+L[:k]))
        print(sorted([p/r,r/p,1/p,1/(p+r)]))
        print((p*(p-r)*(r-1)).factor())
    p,r,s=PolynomialRing(GF(5),'p,r,s').gens()
    print(((p^2+r*s)*(p+r+s)*(p-r+2*s)).factor())
    for K in [QuadraticField(-2,'d'),CyclotomicField(7),NumberField(x^3-5,'d'),NumberField(x^2-6,'d')]:
        d=K.gen()
        for f in [lambda:srange(d),lambda:srange(K(0),d,1/2),lambda:[1..d],lambda:[d..4],
                  lambda:[d,2*d..5*d],lambda:srange(K(0),5*d/2,d),lambda:srange(d,d+1,0),
                  lambda:(K['t'].gen()^2+d)[d],lambda:(K['t'].gen()^2+d)[:d],lambda:floor(d)]:
            show(f)
    for n in [5,7,13]:
        G=DirichletGroup(n,CyclotomicField(4))
        L=list(DirichletGroup(n,CyclotomicField(8)))
        for chi in G:
            k=3 if chi(-1)==-1 else 4
            print(chi in L,L.index(chi),chi==ModularForms(chi,k).character(),sum(chi(i)==I for i in range(n)))
    K=NumberField(x^3-2,'u')
    check(K(1),1)
    check(K(2),K(2))
    print(srange(K(4)),srange(K(1),K(3),K(1/2)))
    check(CC(0,1),I^2)
    check(CC(0),0*I)
    check(CC(0),I/2^1500)
    check(CC(1),I-I+1)
    p,r=PolynomialRing(GF(5),'p,r').gens()
    print((p+2*r).factor())
    p,q,r=PolynomialRing(GF(5),'p,q,r').gens()
    print((p+2*q+3*r).factor())
    check(CC(0),QQ(3)/2^1500)
    check(CC(3),3+2^-1500)
    for C in [RealField(24),ComplexField(24),RealField(52),ComplexField(52),CC]:
        check(C(2^-1100),complex(0))
        check(C(2^1200),complex(float('inf')))
        check(C(1),complex(1,2))
try:exercise()
except Exception as err: print('FATAL',type(err).__name__,str(err))
