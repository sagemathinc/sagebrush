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
    K = NumberField(x^2+5,'a')
    for F in (K, QuadraticField(5,'s'), CyclotomicField(3), NumberField(x^3-2,'d')):
        R = F['x,y']
        for P in (QQ[['q']], LaurentSeriesRing(QQ,'q')):
            q = P.gen()
            for v in (P(3),P(0),P(-7),P(1/2),P(-2/3),P(1),P(3)+O(q^2),O(q^3),q,q+2,3*q^2):
                print(result(lambda: F(v)), result(lambda: v in F),
                      result(lambda: R(v)), result(lambda: v in R))
except Exception as err:
    print(type(err).__name__, str(err))
