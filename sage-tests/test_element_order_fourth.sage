# rewritten from public sources: Sage 10.10 printed answers
import sys, operator
sys.tracebacklimit = 0

def check(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

def directions(a,b):
    row=[]
    for cmp in (operator.lt,operator.le,operator.eq,operator.ne,operator.gt,operator.ge):
        for u,v in ((a,b),(b,a)):
            try:
                r=cmp(u,v)
                row.append(('FT' if type(r) is bool else 'ft')[bool(r)])
            except Exception as err:
                row.append(type(err).__name__)
    print(' '.join(row))

def run():
    R=ZZ['p','q']
    p,q=R.gens()
    K=QuadraticField(3,'s')
    for T in [QQ['p'],K['q'],GF(7)['p'],K['w'],K['p','q'],QQ['q','w']]:
        v=T.gen(0)
        directions(p+2,v+2)
        directions(q-1,v-1)
        directions(R(1),T(1))
        directions(R(0),T(0))
    directions(7*p+1,GF(7)['p'](1))
    print([p,q,p+1,q+1].index(K['q'].gen()+1))

    z=QQbar.zeta(5)
    for a in [z,QQbar(I),-QQbar(I)]:
        for w in [sqrt(2),pi,e/3,SR(3/4),SR(1.5),oo,-oo]:
            directions(a,w)
        print([max(a,w) is a for w in [sqrt(2),SR(1/2),SR(-1/2)]])
        print([min(a,w) is a for w in [sqrt(2),SR(1/2),SR(-1/2)]])
        print([sorted([a,w])[0] is a for w in [sqrt(2),SR(1/2),SR(-1/2)]])
    print(z<sqrt(2))
    directions(SR(1.5),CC(1,2))
    directions(oo,3/4)
    print(bool(z==exp(2*pi*I/5)),bool(z!=exp(4*pi*I/5)))

    A=matrix(ZZ,[[1,5],[3,1]])
    for d in [sqrt(3)/2,AA(2).sqrt()/2,pi/4,e/3]:
        check(lambda:(A.LLL(delta=d).list(),A.is_LLL_reduced(delta=d)))
    for h in [sqrt(3)/3,pi/6,e/5]:
        check(lambda:(A.LLL(eta=h).list(),A.is_LLL_reduced(eta=h)))
    for d in [sqrt(3),SR(1/4),pi]:
        check(lambda:A.is_LLL_reduced(delta=d))
    B=matrix(ZZ,[[3,0],[0,2]])
    print([B.is_LLL_reduced(delta=d) for d in [sqrt(3)/4,SR(4/9),sqrt(2)/3]])
    for L in [K,CyclotomicField(7),QuadraticField(-5,'r')]:
        f=L.gen()*L['u'].gen()
        check(lambda:bool(SR(f)^2==SR(f^2)))

    t=polygen(QQ)
    for n in [3,4,7,8]:
        for L in [NumberField(t^2+1,'j'),NumberField(t^2-7,'b')]:
            c=DirichletGroup(n,L).gen(0)
            H=DirichletGroup(n,CyclotomicField(4))
            check(lambda:(H(c).order(),c in H,H(c)==c))
    c=DirichletGroup(5).gen()
    j=QuadraticField(-1,'h').gen()
    for v in [1.0*I,I*RDF(1),I*RealField(90)(1)]:
        directions(c(4),v)
        directions(j,v)
        directions(CC(0,1),v)
        directions(CC(1,2),v)
        directions(1+j,1+v)
    print(c(4)!=oo,bool(c(4)!=oo))

    for d in [2,3]:
        fs=[factor(F['u'].gen()^2-d) for F in [ZZ,QQ,GF(5),GF(7),AA,QQbar,K]]
        for f in fs:
            check(lambda:([i for i,g in enumerate(fs) if f==g],f==list(f),fs.index(f)))
        directions(fs[2],fs[4])
        directions(fs[5],fs[3])

    for w in [exp(2*pi*I/5),cos(2*pi/9),sin(pi/7),sqrt(2)+sqrt(3),sqrt(-3),2^(1/5),SR(3/2)]:
        check(lambda:(w in QQbar,w in AA,bool(QQbar(w)==w),bool(w==QQbar(w)),QQbar(w).minpoly()))
    for w in [pi,e,log(2),sin(1)]:
        check(lambda:(w in QQbar,w in AA))
        check(lambda:QQbar(w))

    for n in [5,17,257]:
        C=CyclotomicField(n)
        u=C([i+1 for i in range(C.degree())])
        v=CyclotomicField(2*n)(u)
        print(u==v,v!=u,u!=v+1,u in [v],[v].index(u),len({v,v+1}),{v:3}[v+0])
    a=CyclotomicField(8).gen()
    b=CyclotomicField(12).gen()
    directions(a^2,b^3)
    print(a==b,a!=b,b^3 in [a,a^2])
    A=matrix(ZZ,[[2,0],[1,3]])
    h=1/2+pi/2^100
    print(A.LLL(eta=h).list(),A.is_LLL_reduced(eta=h))

try:
    run()
except Exception as err:
    print(type(err).__name__,str(err))
