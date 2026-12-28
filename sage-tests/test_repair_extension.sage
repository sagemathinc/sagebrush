# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    for q in (9,25,27,49):
        K = GF(q,'a')
        for k in (2,0,1,-1):
            show(lambda: binomial(5,K(k)))
        show(lambda: binomial(5,K.gen()))
    for v in (5,6,0,-1,5/2,1/3,x,x+1,SR(2),SR(-3),SR(5/2),pi):
        show(lambda: binomial(v,SR(RR('NaN'))))
except Exception as err:
    print(type(err).__name__)
