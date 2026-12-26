# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-5
import sys, operator
sys.tracebacklimit = 0

def compare(a,b):
    values = []
    for f in (operator.lt,operator.le,operator.eq,operator.ne,operator.gt,operator.ge):
        for u,v in ((a,b),(b,a)):
            try:
                r = f(u,v)
                values.append(('FT' if type(r) is bool else 'ft')[bool(r)])
            except Exception as err:
                values.append(type(err).__name__)
    print(' '.join(values))

def run():
    for u,v in [(SR(CC(5,0)),RR(1)),(SR(CC(1,1)),AA(2)),(SR(CDF(1,2)),1/2),
                (SR(CC(0,1)),QQbar(-1).sqrt()),(SR(CDF(0,-1)),RDF(0)),
                (SR(CC(-1,2)),3),(SR(ComplexField(90)(0,-2)),AA(3).sqrt()),
                (SR(CDF(0,1)),QQbar.zeta(5)),(SR(CC(1,2)),pi)]:
        compare(u,v)
        r = u <= v
        print(r.lhs(),r.rhs(),r.operator(),r.negation())
        print(r.lhs().parent(),r.rhs().parent(),bool(r),bool(r.negation()))
    print((SR(CC(1,1))>AA(2)).negation())
    print((SR(CC(0,1))==QQbar(-1).sqrt()).negation())
    print((SR(CDF(1,2))!=RR(1)).negation())
    for v in [1,1/2,RR(1),RDF(0),RealField(100)(-1),float(1),AA(2),QQbar(2)]:
        compare(I,v)
    compare(QuadraticField(-1,'j').gen(),1.0*I)
    compare(DirichletGroup(5).gen()(4),I*RDF(1))

    x,y = SR.var('a b')
    for K in (AA,QQbar):
        a,b = K['a,b'].gens()
        u = K['a'].gen()
        r = K(2).sqrt()
        for p in (r*a,r*a+b,a/3+r,u*r,u^2+r*u,r^3*a*b):
            f = SR(p)
            print(f,f.parent(),bool(f^2==SR(p*p)))
        print(bool(SR(r*a).subs(a=3)==3*sqrt(2)))
        for p in (u*r-2,r*a+b,(u-r)^2,(a-r*b)^2):
            f = SR(p)
            print(bool(f.expand()==f),bool(f.simplify()==f),bool(f.collect(x)==f))
            print(bool(f.coefficient(x,1)==diff(f,x).subs(a=0)),bool(diff(integrate(f,x),x)==f))
            print(len(solve(f==0,x)),len(f.roots(x)))
        s = (K(3).sqrt()-1)/3
        print(bool(SR(u+s)^2==SR((u+s)^2)),bool(SR(u+s).subs(a=0)==SR(s)))
    j = QQbar(-3).sqrt()
    print(bool(SR(j*a)^2==-3*x^2),bool(SR(j*u).subs(a=2)==2*sqrt(-3)))

    for r in (AA(3)^(1/3),AA(3).sqrt()-AA(2).sqrt(),QQbar.zeta(5)):
        v = r.parent()['a'].gen()
        f = SR(r*v)
        print(f.parent(),bool(f.subs(a=2)==SR(2*r)),bool(diff(f,x)==SR(r)))

    t = polygen(QQ,'t')
    d = NumberField(t^3-3*t+1,'d',embedding=0).gen()
    print((d>pi).operator(),(pi>d).operator(),(d<sqrt(2)).is_relational())
    c = NumberField(t^3-3*t+1,'c',embedding=2).gen()
    h = NumberField(t^4-2,'h',embedding=-1).gen()
    k = NumberField(t^5-t-1,'k',embedding=1).gen()
    z = CyclotomicField(7).gen()
    for v in [c,h,h^2,k,k^2+2,z+1/z]:
        for w in [pi,e,sqrt(2),log(2),pi^2/7]:
            compare(v,w)
            print(min(v,w) is v,max(v,w) is v,sorted([w,v])[0] is w)
    q = NumberField(t^3-2,'q',embedding=1).gen()
    for v in [q,q+2^-180,q-2^-180]:
        compare(v,SR(2)^(1/3))
    for sign in (-1,1):
        w = SR(2)^(1/3)+sign*pi/2^200
        print(bool(q<w),bool(w<q),bool(q==w))
    print((k<pi).lhs().parent(),(k<pi).rhs(),bool((k<pi).negation()))

try:
    run()
except Exception as err:
    print(type(err).__name__,str(err))
