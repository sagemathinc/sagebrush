# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    t = Qp(3)['v'].gen()
    N = t.newton_polygon().parent()
    show(lambda: (bool(N.zero()),N.zero()==0,(N.zero()^0).vertices()))
    show(lambda: (t+1).newton_polygon()(oo))
    for P in (N.zero(),N.one(),N([1,2]),N([(1,2)]),N([-2,0,3]),N([1,2],last_slope=4)):
        show(lambda: (bool(P),P==0,P==1,P==None))
        for k in (1/2,-1,0,-2/3,3/2,2):
            show(lambda: (P^k).vertices())
        for k in (1,0,-1,2):
            show(lambda: P+k)
            show(lambda: k+P)
            show(lambda: P*k)
            show(lambda: k*P)
        show(lambda: (P(oo),P(-oo)))
except Exception as err:
    print(type(err).__name__)
