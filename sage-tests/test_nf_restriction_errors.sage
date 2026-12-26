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
    for n,m,k in ((3,9,1),(3,9,3),(1,3,1),(2,12,1),(4,12,1),(4,12,3),(12,4,1),(9,4,1),
                  (3,12,1),(6,9,1),(5,15,1),(6,15,1),(8,16,1),(2,7,1),(3,5,1),(3,6,1),
                  (4,8,2),(6,18,1),(5,10,3),(1,8,1),(8,12,1),(12,8,1)):
        show(lambda: CyclotomicField(n)(CyclotomicField(m).gen()^k))
    w = SR.var('x')
    E = NumberField(x^2-2, 's', embedding=1.4)
    M = NumberField(x^2+1, 'b')
    for F in (K, E, M):
        for p in (I*w, w-I, I, sqrt(3)*w, pi*w, (w+1)*I):
            show(lambda: F['x'](p))
    show(lambda: E['x'](sqrt(2)*w))
except Exception as err:
    print(type(err).__name__, str(err))
