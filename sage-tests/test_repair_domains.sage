# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    w = GF(5)['w'].gen()
    t = PowerSeriesRing(GF(5),'t').gen()
    a,b = GF(7)['a,b'].gens()
    for v in (1/w, w/(w+1), 1/(w^2+1), a/b, (a+1)/(a+b), t, t+1, t+O(t^3),
              matrix(GF(5),[[2]]), matrix(ZZ,[[2]]), matrix(QQ,[[1,2],[3,4]]), Qp(5)(6), Qp(7)(3)):
        show(lambda: binomial(v,2))
    for a in (SR(2),5/2,x,SR(I)):
        for b in (None,b'2','2',[2]):
            show(lambda: binomial(a,b))
except Exception as err:
    print(type(err).__name__)
