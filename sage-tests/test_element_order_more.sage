# rewritten from public sources: Sage 10.10 printed answers
import sys, operator
sys.tracebacklimit=0
def check(label, f):
    try: print(label, f())
    except Exception as e: print(label, type(e).__name__)
def directions(label, a, b):
    for f in (operator.lt,operator.le,operator.eq,operator.ne,operator.gt,operator.ge):
        check(label,lambda:f(a,b))
        check(label,lambda:f(b,a))
try:
    t = QQ['t'].gen()
    K = NumberField(t^2-11,'b')
    b = K.gen()
    h = NumberField(t^2+5,'h').gen()
    check('quadratic',lambda:(sorted([b,K(2),-b]),abs(b),abs(1-b),b.floor(),(-b).sign(),K(0).sign()))
    check('imaginary',lambda:(h>0,h<1,h>-h,abs(h)))
    check('not real',lambda:h.sign())
    check('not real floor',lambda:h.floor())
    check('not real abs',lambda:abs(1-h))
    check('cubic sign',lambda:NumberField(t^3-2,'c').gen().sign())
    directions('unembedded',b,RR(2))
    directions('unembedded poly',K['t'].gen()+b,RR['t'].gen())
    y=var('y')
    for a in [CC(2,1),CDF(1),ComplexField(31)(2),QQbar(1+I),AA(2),QuadraticField(3,'g').gen(),t,RR['t'].gen(),b,GF(11)(1),Qp(7)(2),RIF(2)]:
        directions('symbolic',a,y)
    check('relation',lambda:(t(y)<y+1, y<t, SR['t'].gen()>t^2))
    for a in (AA,QQbar,QQ,QuadraticField(7,'g')):
        for F in (RR,RDF,RealField(20),CC,CDF,ComplexField(31)):
            check('third',lambda:(a(1/3)==F(1/3),a(1/3)<F(1/3),F(1/3)<a(1/3)))
    check('irrational',lambda: AA(7).sqrt()==RR(AA(7).sqrt()))
    check('range',lambda:(AA(2^5000)>CDF(1),AA(-2^5000)<RDF(0),QQbar(1)>RR(2)^-5000,QQbar(1)<CC(infinity)))
    g=QuadraticField(3,'g').gen()
    z=CyclotomicField(12).gen()
    check('cyclotomic',lambda:(g==z+z^-1,CyclotomicField(3).gen()==z^4))
    check('extension',lambda:g==NumberField(t^4-3,'a',embedding=1.3).gen()^2)
    check('unrelated',lambda:K(1)==QuadraticField(5,'d')(1))
    for P in (Qp(7,5),Zp(11,4)):
        w=P['w'].gen()
        directions('padic',w+1,w+2)
        check('padic degree',lambda:(w>1,w<w^2,w^2+w<w^2))
        check('padic factor',lambda:(w-1).factor())
        check('padic split',lambda:list(((w-1)*(w-2)).factor()))
    for A in (GF(5),GF(9,'a'),QQ,ZZ):
        u,v=PolynomialRing(A,'u,v').gens()
        check('order',lambda:sorted([v,u+v,u,u^2,v^2]))
        for f in (u*v,u^3*v^2,u*(u+2*v)*(u+v),u^2-v^2,(u+1)*(v+1)):
            check('multiple',lambda:(f.factor(),f.factor().unit(),f.factor().value()==f))
    for a in (RR,CC,AA,QQbar):
        T=a['T'].gen()
        check('split',lambda:(T^2+1).factor())
        check('power',lambda:((T+1)^2).factor())
    check('composite',lambda:(Zmod(6)['t'].gen()^2+1).factor())
    for f in (Factorization([(-t^2,1),(-t,2)],sort=False),Factorization([(t+1,2),(t+2,1)],unit=-1),Factorization([(-2,1),(3,2)]),factor(12),Factorization([(2,-1),(3,1)])):
        check('powers',lambda:(f,latex(f),f.value(),f^2,f^0,f^-1,~f,f*f,f/f))
        check('operations',lambda:(-f,f*3,f/3,f-1,f.gcd(f),f.lcm(f),f.is_integral(),f.is_commutative()))
        check('radical',lambda:f.radical())
        check('evaluate',lambda:(f.subs(t=2),f(2)))
        check('assignment',lambda:f.__setitem__(0,(2,1)))
        check('append',lambda:f.append((2,1)))
        check('reverse',lambda:1/f)
    L = QuadraticField(-5,'a')
    F = L.ideal(6).factor()
    check('ideal',lambda:(F,F^2,F*L.ideal(3).factor(),F.value(),latex(F)))
except Exception as e: print('FATAL',type(e).__name__,str(e))

try:
    u = SR['t'](2)
    check('mixed',lambda:(u<t,t<u,u==t,t==u,u!=t,t!=u))
    check('order',lambda: (SR['t'].gen()==t,SR['t'].gen()!=t))
    check('exact',lambda: (AA(2).sqrt()<y).variables())
    check('integral',lambda: (AA(2).nth_root(3)<y).variables())
    check('large',lambda:(AA(1)<RR(2)^10000000,QQbar(1)>RR(2)^-10000000))
    c=AA['c'].gen()
    check('radical roots',lambda:(c^2-AA(2).sqrt()).factor())
    check('irrational coefficient',lambda:(c^3+c+AA(2).sqrt()).factor())
    check('fractional ideals',lambda:(~L.ideal(2)).factor()<L.ideal(3).factor())
    check('relative',lambda:(K.extension(K['s'].gen()^2+1,'d')['z'].gen()^2+1).factor())
    check('symbolic refusal',lambda:(SR['t'].gen()^2+1).factor())
    check('mixed padic',lambda:(t<Qp(5)['t'].gen(),Qp(5)['t'].gen()<t))
except Exception as e: print('FATAL',type(e).__name__,str(e))
try:
    u,v=PolynomialRing(GF(7),'u,v').gens()
    check('exponent order',lambda:(u*v^2).factor())
    check('rational left',lambda:(1/2<h,1/2>h,1/2<b,1/2>b))
except Exception as e:print('FATAL',type(e).__name__,str(e))
try:
    check('binomial',lambda:(c^3-AA(2).sqrt()).factor())
    check('two radicals',lambda:(c^2+AA(2).sqrt()*c-AA(3).sqrt()).factor())
    check('interval',lambda:(t<RIF(2),RIF(1)<t,QQ['t'](2)!=RIF(2,3)))
    check('interval algebraic',lambda:c<RIF(3))
    check('interval real',lambda:RR['t'].gen()<RIF(3))
    for A in (AA,QQbar):
        u,v=PolynomialRing(A,'u,v').gens()
        check('separable',lambda:((u+1)*(v+1)).factor())
        check('homogeneous',lambda:(u^2-v^2).factor())
        check('monic',lambda:(2*u+3*v^3).factor())
except Exception as e:print('FATAL',type(e).__name__,str(e))
try:
    z=var('z')
    for a,b in ((z+2,z+1),(z,z-2),(z^2,z),(z+1,-z)):
        f=Factorization([(a,1),(b,2)],sort=False)
        check('symbolic powers',lambda:(list(Factorization(list(f))),list(~f)))
except Exception as e:print('FATAL',type(e).__name__,str(e))
