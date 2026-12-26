# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    x = polygen(QQ)
    K = NumberField(x^3-2, 'a')
    a = K.gen()
    for p in (x^3-2, x^3-3, x^2-2, x^3+2, 2*x^3-4, x^3+x-2, (x^3-2)^2):
        Q = QQ['x'].quotient(p,'u')
        for v in (Q(0), Q(1), Q.gen(), Q.gen()^2+1):
            show(lambda: K(v))
    for R in (QQ['y'], ZZ['x'], GF(5)['x']):
        show(lambda: K(R.quotient(R.gen()^3-2,'b').gen()))
    for s in ('Mod(y,y^3-3)', 'Mod(y,y^3-2)', 'Mod(1,y^3-3)', 'Mod(1+y^2,y^3-2)',
              'Mod(z^5+1,z^3-2)', 'Mod(y/2,y^3-2)', 'Mod(x,2*x^3-4)'):
        show(lambda: K(pari(s)))
except Exception as err:
    print(type(err).__name__, str(err))
