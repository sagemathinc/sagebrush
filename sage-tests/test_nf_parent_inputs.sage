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
    K = QuadraticField(5,'s')
    J = QuadraticField(-1,'i')
    D = NumberField(x^3-2,'d')
    L = D.extension(x^2-7,'l')
    z = K['x'].gen()
    for F in (K,J,D,L):
        for f in (3*z/z, z/z, K(3), 0*I, SR(0), SR(2), QQbar(0), AA(0)):
            print(result(lambda: f in F), result(lambda: f in F['x,y']))
        for v in (vector(GF(7),[5,6]), vector(ZZ,[1,2])):
            for P in (F['x'], F['x,y'], F[['q']], LaurentSeriesRing(F,'q')):
                print(result(lambda: P(v)), result(lambda: v in P))
        for t in (I, SR(I), SR(2), GF(7)(3), None, QQ[['q']](3)):
            print(result(lambda: F(t)), result(lambda: t in F), result(lambda: F['x,y'](t)))
    for B in (K,J):
        for P in (B['x'].fraction_field(),B['x,y'].fraction_field(),MatrixSpace(B,2)):
            for y in (AA(2), 3*z/z, QQ[['q']](3), LaurentSeriesRing(QQ,'q')(3)):
                print(result(lambda: y in P))
        for P in (B[['q']],LaurentSeriesRing(B,'q')):
            for y in (I, SR(I), 0*I, SR(2), 3*z/z, LaurentSeriesRing(QQ,'q')(3)):
                print(result(lambda: y in P))
    for F in (K, J, D, L):
        t = GF(7)['t'].gen()
        for v in (t/t, 3*t/t, 0/t):
            print(result(lambda: F(v)), result(lambda: v in F))
        for P in (F[['q']], LaurentSeriesRing(F,'q'), F['x,y'], F['x,y'].fraction_field()):
            for v in (QQ[['x']](3), LaurentSeriesRing(QQ,'q')(3), QQ[['t']](2), SR(2)):
                print(result(lambda: P(v)), result(lambda: v in P))
        print(result(lambda: 3*z/z in MatrixSpace(F,2)))
except Exception as err:
    print(type(err).__name__, str(err))
