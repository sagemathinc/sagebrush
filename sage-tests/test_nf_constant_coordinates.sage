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
    D = NumberField(x^2-2,'d')
    d = D.gen()
    y = D['y'].gen()
    for p in (y^2-d, y^3-d-1, y^2-d*y-1):
        L = D.extension(p,'e')
        e = L.gen()
        for v in (L(d), L(d)+1, L(2*d-7), L(1/3), L((1-d)/2), L(0),
                  e, 2*e+L(d), e^2, e*L(d-1), (e-1)*(e+1)):
            print(result(lambda: v in D), result(lambda: D(v)))
except Exception as err:
    print(type(err).__name__, str(err))
