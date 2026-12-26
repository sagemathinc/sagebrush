# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-10
import sys
import operator
sys.tracebacklimit = 0

def check(label, f):
    try:
        print(label, f())
    except Exception as err:
        print(label, type(err).__name__)

x, y = SR.var('x y')
t = QQ['t'].gen()
a = SR(AA(2))
b = NumberField(t^3-2,'b',embedding=1).gen()

for i, K in enumerate([QQ, ZZ, GF(5), GF(4,'j'), QuadraticField(2,'d')]):
    z = K['z'].gen()
    for j, p in enumerate([(z-1)^2*(z^2+1), z^3*(z+1)^3*(z^2+z+1),
                           (z^2+z+1)^2*z^5, z^2*(z+1)^3, z^4*(z+1)^6]):
        check(('1', i, j), lambda: p.squarefree_decomposition())
    check(('1 factor', i), lambda: (z^2*(z^2+z+1)).factor())

check('2 example', lambda: (a*x+1).subs({SR(AA(2)):3}))
root = (t^2-2).roots(AA)[1][0]
for i, (c, d) in enumerate([(AA(2), QQbar(2)), (AA(2).sqrt(), AA(2).sqrt()),
                            (root, AA(2).sqrt()), (root, QQbar(2).sqrt()),
                            (QQbar(-3).sqrt(), QQbar(-3).sqrt()), (AA(3/2), 3/2),
                            (AA(5).sqrt(), AA(7).sqrt()), (QQbar(-1).sqrt(), I)]):
    for u, v in [(SR(c), SR(d)), (SR(d), SR(c))]:
        check(('2', i), lambda: (u.subs({v:7}) == 7 and bool((u*x+1).subs({v:7}) == 7*x+1)))

check('3 example', lambda: a.subs({1:3}))
for i, c in enumerate([a, SR(QQbar(2)), SR(AA(3).sqrt()), SR(QQbar(-3).sqrt())]):
    for j, f in enumerate([c, x+c, x*c, c^x, sin(c*x), x<c, c<x, x^c]):
        check(('3',i,j), lambda: (str(f.subs({1:3})) == str(f), str(f.subs({0:1})) == str(f)))
    check(('3 replace',i), lambda: c.subs({2:5}) == 5 and True)
check('3 simultaneous', lambda: (a*x+1).subs({x:1,1:3}))
check('3 both', lambda: (x+a).subs({x:a,a:3}))

check('4 example', lambda: ((x^a).degree(x), (x^a).coefficient(x,2), (SR(AA(1))^x).variables()))
for K in [AA, QQbar]:
    for n in [0,1,2,3,5,-1,1/2]:
        c = SR(K(n))
        f = x^c
        check(('4',n), lambda: (f.degree(x),f.coefficient(x,2),f.coefficients(x),diff(f,x),((x+1)^c).expand()))
        check(('4 poly',n), lambda: f.polynomial(QQ))
        check(('4 dense',n), lambda: f.coefficients(x,sparse=False))
        check(('4 base',n), lambda: (c^x).variables())
check('4 sum', lambda: (2*x^a+x+4).coefficients(x))
check('4 product', lambda: ((x+1)^a*x).expand())

check('5 example', lambda: bool((b<pi)==(b<pi)))
for i, op in enumerate([operator.lt,operator.gt,operator.le,operator.ge,operator.eq,operator.ne]):
    for p,q in [(b,pi),(pi,b)]:
        r = op(p,q)
        check(('5 relation',i), lambda: (str(r), repr(r), latex(r), r.variables(), r.lhs(), r.rhs(), r.operator()==op))
        check(('5 operations',i), lambda: (r.subs(x=3), r.negation(), r.simplify(), hash(r)==hash(op(p,q))))
        check(('5 arithmetic',i), lambda: (r+2, 2+r, r-2, 2*r, r*2, r/2))
check('5 mirror', lambda: (bool((b<pi)==(pi>b)),hash(b<pi)==hash(pi>b)))

A = matrix(ZZ,[[1,1],[0,1]])
B = matrix(ZZ,[[1,0],[1,1]])
check('7 example', lambda: Factorization([(A,1),(B,1)]).value().list())
for U,V in [(A,B),(B,A)]:
    for j, k in [(1,1),(2,1),(1,2),(3,2),(2,3),(-1,1)]:
        check(('7',j,k), lambda: Factorization([(U,j),(V,k)]).value().list())
    check('7 adjacent', lambda: list(e for p,e in Factorization([(U,1),(U,2),(V,1)])))
    check('7 unit', lambda: Factorization([(U,1),(V,1)]).unit().list())

A.set_immutable()
B.set_immutable()
check('8 example', lambda: Factorization([(A,1),(B,1),(A,1)],sort=False).value().list())
S = SymmetricGroup(3)
P,Q = S('(1,2)'), S('(2,3)')
for U,V in [(A,B),(B,A),(P,Q),(Q,P)]:
    L = Factorization([(U,1),(V,1)])
    M = Factorization([(U,1),(V,1),(U,1)],sort=False)
    for i, op in enumerate([lambda:L,lambda:M,lambda:L*M,lambda:M*L,lambda:L^2,
                            lambda:M^3,lambda:~L,lambda:L^-2,lambda:L/L,
                            lambda:L.subs(x=2),lambda:M.base_change(U.parent())]):
        check(('8 word',i), lambda: [(p==U,e) for p,e in op()])
    check('8 powers',lambda: ((L^2).value()==(U*V)^2, (~L).value()*(U*V)==U^0))
    check('8 commutes',lambda: L.is_commutative())
    check('8 left',lambda: (V*L).value()==V*U*V)
    check('8 right',lambda: (L*V).value()==U*V*V)
check('8 change',lambda: Factorization([(B,1),(A,1),(B,1)]).base_change(MatrixSpace(QQ,2)).value().list())

G = factor(t^2-1)
check('10 example',lambda: (G.subs(t=1)==0, G(0).value()))
def evaluated(g):
    return 0 if g==0 else g.value()
for H in [G, factor(3*(t-2)^2*(t+1)), Factorization([(t-1,2)],unit=t), factor(t^3)]:
    for k in [0,1,-1,2,3]:
        check(('10',k),lambda: (evaluated(H(k)),evaluated(H.subs(t=k)),evaluated(H({t:k}))))
u,v = QQ['u,v'].gens()
for H in [factor(u*v),factor((u-1)^2*(v+1)),factor((u+v)*(u-v))]:
    for i,j in [(0,0),(1,1),(1,-1),(3,2),(2,3)]:
        check(('10 multi',i,j),lambda:(evaluated(H.subs(u=i,v=j)),evaluated(H({v:j,u:i}))))

check('11 example',lambda: factor(1/2).gcd(factor(1/3)).value())
for p,q in [(1/2,1/3),(1/2,1/4),(1/2,2),(1/6,1/10),(3/4,5/6),(-4,-6),(-4,6),(1,1/2),
            (3*(t+1)^2,2*(t+1)), (-2*(t-1)^2,-2*(t+1)^3)]:
    for g,h in [(factor(p),factor(q)),(factor(q),factor(p))]:
        check('11 values',lambda:(g.gcd(h).value(),g.lcm(h).value()))
for m,n in [(-2,-1),(1,-1),(-1,1),(-1,-2)]:
    g,h = Factorization([(t-1,m),(t+1,-1)],unit=2), Factorization([(t-1,n)],unit=3)
    check('11 signs',lambda:(list(g.gcd(h)),list(g.lcm(h)),list(h.gcd(g)),list(h.lcm(g))))

check('14 example',lambda:fast_callable(x-2^54,vars=[x],domain=RR)(2^54+1))
check('14 nonreal',lambda:fast_callable(x^2+1,vars=[x],domain=RR)(I))
for i,D in enumerate([RR,RDF,CDF,CC,RealField(100),ZZ,QQ,RIF,None]):
    for j,(f,v) in enumerate([(x-2^54,2^54+1),(x-(2^54+1),2^54),(x^2+1,I),(x^2,2/3),(x+1/2,1/2)]):
        check(('14',i,j),lambda:fast_callable(f,vars=[x],domain=D)(v))
    for f in [x-y,y-x]:
        check(('14 pair',i),lambda:fast_callable(f,vars=[y,x],domain=D)(2^54+1,2^54))
check('14 native',lambda:fast_callable(x+1/2,vars=[x])(2))
check('14 integer',lambda:fast_callable(x^2/2,vars=[x],domain=ZZ)(2))
check('14 interval',lambda: 0 in fast_callable(x-2^54,vars=[x],domain=RIF)(2^54+1))

for c in [a,SR(AA(3).sqrt())]:
    for i,g in enumerate([c*x, c*x+1, x+c, c*x+c, x^c, c^x, sin(c), sin(c*x), c*x==c, c*x==c*x+c]):
        check(('3 shape',i),lambda:g.subs({c:7}))
for n in [-1,0,1]:
    c=SR(AA(n))
    check(('3 scalar',n),lambda:(c.subs({n:7}), (x^c).subs({n:7})))
for n in [2,3,4]:
    c=SR(QQbar(n))
    check(('4 held',n),lambda: ((x^c).operands()[1].pyobject().parent(),(x^c).coefficient(x,c)))
    check(('4 other',n),lambda: ((x^c*x^3).degree(x),(y*x^c).coefficients(x),(x^c+x^n).coefficient(x,n)))
for poly in [t^3-3*t+1,t^4-2]:
    d=NumberField(poly,'d',embedding=1).gen()
    for r in [d<pi,pi>d,d<sqrt(2),sqrt(2)>d]:
        check('5 embedded',lambda:(bool(r==r),hash(r)==hash(r),bool(r.subs(x=3)==r),
                                   bool(latex(r)),r.simplify().variables(),(r+2).variables()))
for K in [ZZ,QQ,GF(3),SR]:
    h=x if K is SR else 1
    U,V=matrix(K,[[1,h],[0,1]]),matrix(K,[[1,0],[h,1]])
    for g,h in [(U,V),(V,U)]:
        check('7 matrix',lambda:(Factorization([(g,1),(h,1)]).value().list(),
                                 Factorization([(g,1),(h,1)]).subs(x=2).value().list()))
for i,j in [(2,3),(3,2)]:
    U,V=matrix(ZZ,[[i]]),matrix(ZZ,[[j]])
    check('7 scalar',lambda:Factorization([(U,1),(V,1),(U,1)]).value().list())
check('8 zero',lambda:(Factorization([(A,1),(B,2)])^0).value())
check('8 gcd',lambda:Factorization([(A,1)]).gcd(Factorization([(B,1)])))
check('10 parent',lambda:parent(G.subs(t=-1)))
check('10 positional',lambda:G.subs(0).value())
check('10 several',lambda:G(1,2))
for D in [RR,CC,RDF,CDF,RealField(100),QQ,ZZ,RIF,None]:
    for f in [sqrt(x),sin(x),x^(-2)]:
        check('14 unary',lambda:fast_callable(f,vars=[x],domain=D)(2))
check('14 constant',lambda:fast_callable(x+I,vars=[x],domain=RR)(-I))
check('14 high',lambda:fast_callable(x-(2^101+1),vars=[x],domain=RealField(100))(2^101))
check('14 interval input',lambda:fast_callable(x^2,vars=[x],domain=RIF)(RIF(-1,1)))
check('14 unused',lambda:fast_callable(x+1,vars=[x,y],domain=RR)(2,I))
for K in [AA,QQbar]:
    c=SR(K(2^54+1))
    for D in [RR,RDF,RealField(100),QQ,ZZ,None]:
        for f in [x-c,c-x]:
            check('14 held',lambda:fast_callable(f,vars=[x],domain=D)(2^54))
check('14 cube',lambda:fast_callable(x^(1/3),vars=[x],domain=RIF)(2))
for r in [b<pi,pi>b,b<=pi,pi>=b,b<sqrt(2),sqrt(2)>b]:
    check('5 increasing',lambda:(r^2,r^3))
T=GroupAlgebra(S,QQ)
for g,h in [(T(P),T(Q)),(T(Q),T(P))]:
    L=Factorization([(g,1),(h,1),(g,1)])
    check('8 algebra',lambda: (L.is_commutative(),L.value()==g*h*g,(L^2).value()==(g*h*g)^2))
