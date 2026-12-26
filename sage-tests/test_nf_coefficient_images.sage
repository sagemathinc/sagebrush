# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def result(f):
    try:
        return str(f())
    except Exception as err:
        return type(err).__name__

try:
    x = polygen(QQ, 'x')
    X, Y = SR.var('x'), SR.var('y')
    K = QuadraticField(5,'s')
    J = QuadraticField(-1,'i')
    C = CyclotomicField(3)
    for F in (K, J, C, NumberField(x^3-2,'d')):
        Q = F['x,y']
        for v in (I, SR(I), I*X, I+X, sqrt(5), sqrt(5)*X, sqrt(2)*X+Y, X+Y,
                  1+2*I, sqrt(-3)*Y, pi, pi*X, (X-Y)^2, 3*X*Y/2+1, -Y^2,
                  AA(2), QQbar(I), QQbar(2), Zp(5)(3), Zp(7)(-2), Qp(5)(1/3),
                  RIF(-2), RIF(1/2), RIF(1,3)):
            print(result(lambda: Q(v)), result(lambda: v in Q))
    for F,v in ((J,I), (J,I*X+Y), (K,sqrt(5)*X), (C,sqrt(-3)*Y), (K,I), (C,I)):
        P = F['x,y'].fraction_field()
        print(result(lambda: P(v)), result(lambda: v in P))
    for F,v in ((K,sqrt(5)), (K,SR(2)), (J,I), (J,1+2*I), (K,I), (K,SR(I))):
        P = MatrixSpace(F,2)
        print(result(lambda: P(v)), result(lambda: v in P))
    for P in (VectorSpace(K,2), FreeModule(K,2), FreeModule(J,2)):
        for v in (K.gen(), J.gen(), QQ[['t']].gen(), None, vector(ZZ,[1,2])):
            print(result(lambda: P(v)), result(lambda: v in P))
    for P in (K[['q']], LaurentSeriesRing(K,'q')):
        for v in (vector(ZZ,[1,2]),vector(GF(7),[5,6])):
            print(result(lambda: P(v)), result(lambda: v in P))
except Exception as err:
    print(type(err).__name__, str(err))
