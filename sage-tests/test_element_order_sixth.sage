# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-7
import sys
sys.tracebacklimit = 0

def run():
    x, y = SR.var('x y')
    r = AA(3).sqrt()
    a = SR(r)
    q = SR(QQbar(-3).sqrt())
    for b in (r, q.pyobject(), AA(5)^(1/3), QQbar.zeta(5), AA(2).sqrt()+r,
              AA(3/4), QQbar(-1).sqrt(), QQbar(r)):
        v = SR(b)
        print(v, v.parent(), v.pyobject().parent(), v.pyobject() == b)
        print(v.operator(), v.operands(), v.is_numeric(), v.is_real())
        print(QQbar(v) == b, (v/2).pyobject() == b/2, (v^3).pyobject() == b^3)
        print((v^-1).pyobject() == 1/b, (v+2).pyobject().parent(), (v*x).coefficient(x).pyobject() == b)
    print(a + 1.0, 1.0 - a, a*(1/2), 2/a)
    print(a + RDF(2), a*CC(1,2), CC(1,2) - a)
    print(a + AA(5).sqrt(), (AA(5).sqrt() - a).parent())
    print(q + 1.0, q*CC(1,2), q/2, -q)
    print(q + SR(I), q*SR(I), (SR(I)/q).pyobject() == QQbar(I)/q.pyobject())
    try:
        print(a + SR(I))
    except TypeError as err:
        print(type(err).__name__)
    print(a == sqrt(3), bool(a == sqrt(3)), a < 2)
    print(a + sqrt(3), a*sqrt(3), a/sqrt(3), sqrt(3)/a)
    print(r*x + a*x, x*r, x/r, QQbar(-3).sqrt() + x)
    print(a + pi, pi/a, a^x, 2^a, a.sqrt())
    print(sin(a), sin(SR(QQbar(-3).sqrt())), exp(a), log(a))
    print(a.simplify(), q.simplify(), a.expand(), q.expand())
    print(a.pyobject() == r, AA(a) == r, hash(a) == hash(SR(AA(3).sqrt())))
    print((a*x + 1.0).subs(x=2), (a*x+x).collect(x), diff(a*x^2,x))
    print((a*x).subs(x=r), (a*x).subs(x=a), a*x+(-a)*x)
    print((x+a)^2, ((x+a)^2).expand(), a*(x+1))
    print((x+a)/(y+a), (a*x+1).subs(x=2).pyobject().parent())
    print(diff(sin(SR(QQbar(-3).sqrt())*x),x), diff((a*x+2)^2,x))
    print((q*x+x).collect(x), diff(q*x^2,x), (q*x).coefficient(x))
    for K in (AA,QQbar):
        w = K(3).sqrt()
        u = K['x'].gen()
        s,t = K['x,y'].gens()
        for p in (w*u, w*s*t):
            h = SR(p)
            c = h.subs(y=1).coefficient(x)
            print(h, c.pyobject().parent(), c.pyobject() == w)
            print(h.subs(x=1.0,y=2), diff(h,x), bool(h^2 == SR(p*p)))
    t = AA['t'].gen()
    print(t(y) < y + 1, y + SR(AA(0)), SR(AA(0)) + y)
    print((SR(AA(-1/2))*x + 1).subs(x=2).pyobject().parent())
    M = matrix(SR,[[a]])
    R = matrix(RR,[[2]])
    S = matrix(SR,[[sqrt(3)]])
    print(M*R, R*M, M*matrix(QQ,[[1/2]]), M+matrix(AA,[[AA(5).sqrt()]]))
    print(matrix(SR,[[a,1],[1,a]]).inverse())
    print(vector([a,x]), vector(SR,[a])*vector(RR,[2]))
    print(S*R, S+R, S*matrix(QQ,[[1/2]]), S+matrix(AA,[[AA(5).sqrt()]]))
    print(matrix([[sqrt(3), 2.0]]), a + 1.0, sqrt(3) + 1.0)

try:
    run()
except Exception as err:
    print(type(err).__name__, str(err))
