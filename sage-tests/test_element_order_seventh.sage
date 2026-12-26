# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-8
import sys
sys.tracebacklimit = 0

def result(f):
    try:
        return f()
    except Exception as err:
        return type(err).__name__

def run():
    x = SR.var('x')
    y = QQ['y'].gen()
    q = (y^5-y-1).roots(AA)[0][0]
    s, h = AA(2).sqrt(), QQbar(-3).sqrt()
    m = (s+h)/(1-s*h)
    a, b = SR(m), SR(q)
    print(a, a.pyobject() == m)
    print(complex(a), CDF(a), result(lambda: RR(a)))
    print(complex((a*x+pi).subs(x=2)))
    print((a+pi).n(100), (a+pi).n(100).parent())
    print(CC(a+sqrt(3)), (pi/a).n())
    print((sin(a)+1).n(), exp(a).n(), sqrt(a+pi).n())
    print((2^a).n(), ((-a)^SR(1/3)).n())
    print((a^x).subs(x=1/2).n(), (a^x).subs(x=2))
    print(a^a, a^0, a^SR(0.0), SR(1)^a, 1.0^a)
    print(RR(b), (b+pi).n(100), (b+pi/3).n(128))
    print((exp(b)+cos(b)).n(87), (b^b).n(73))
    print(RealField(100)(b+pi), ComplexField(100)(a+pi))
    print(matrix(SR,[[x,a],[1,a]]).det().subs(x=3).n())
    print(matrix(SR,[[x,a],[1,2]]).inverse()[0,0].subs(x=5).n())
    print(integrate(cos(b*x),x,0,1).n())
    print(diff(sin(b*x),x), bool(b*x == x*b), bool(b+pi > 3))
    c = fast_callable(a*x+1,vars=[x],domain=CDF)(2.0)
    print(CC(c), c.parent())
    print(fast_callable(b*x+pi,vars=[x],domain=RR)(3.0))
    print(fast_callable(a*x+pi,vars=[x],domain=ComplexField(100))(3))
    print(result(lambda: fast_callable(a*x+1,vars=[x],domain=RR)(2)))
    print(abs(find_root(a.real()*x-1,-9,9) + 2.47487373415292) < 10^-12)
    print(abs(find_root(b*x-1,-9,9) - 0.85667488385450) < 10^-12)
    print(a.real().n(100), a.pyobject() == m)
    print(fast_callable(a*x+pi,vars=[x],domain=ComplexField(150))(2.0))
    print(abs(a+pi).n(80), log(a+pi).n(130))
    print(RealField(100)((SR(s)-sqrt(2)+10^-30).n(240)))
    print(RealField(100)((SR(s+h)-sqrt(2)-I*sqrt(3)+10^-50).n(320).real()))
    for z in (SR(0), SR(0.0), SR(CC(0)), SR(RDF(0)), SR(RealField(100)(0)), QQbar(0), 0):
        print(z^b, result(lambda: z^(-b)), result(lambda: z^a), z^(-a),
              result(lambda: z^SR(h)), result(lambda: z^SR((s+h)^2)))
    print(bool(CC(0)^b == 0), bool(CC(0)^SR(s) == 0))
    print(SR(0)^SR(AA(0)), SR(AA(0))^SR(1/2), result(lambda: SR(AA(0))^(-1)))
    for v in (s, AA(2), q, AA(0), QQbar(2), 2):
        print(result(lambda: bool(v < pi+I)), result(lambda: bool(pi+I < v)),
              result(lambda: bool(v == pi+I)), result(lambda: bool(v != pi+I)),
              result(lambda: bool(v >= sqrt(2)+I)), result(lambda: bool(SR(v) < pi+I)))
    for u in (exp(I*pi/6), 1-exp(-I*pi/6)):
        print(bool(QQbar(u) == u), bool(u == QQbar(u)))
    print((s < pi+I).rhs(), result(lambda: bool(AA(1) < sqrt(3)-2*I)))

try:
    run()
except Exception as err:
    print(type(err).__name__, str(err))
