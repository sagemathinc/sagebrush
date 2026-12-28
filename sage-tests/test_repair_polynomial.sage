# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    u,v = ZZ['u,v'].gens()
    for p in (u+v, u-v, 2*u+v, u+v+1, u^2+v^2, u*v):
        for k in (2,3,4):
            show(lambda: binomial(p,k))
    s = QQ['s'].gen()
    for k in (2,0,1,-1,3,4,5):
        show(lambda: binomial(s,s-k))
        show(lambda: binomial(5,s.parent()(k)))
    for k in (2,3):
        show(lambda: binomial(u+v,u+v-k))
        show(lambda: binomial(7,u.parent()(k)))
except Exception as err:
    print(type(err).__name__)
