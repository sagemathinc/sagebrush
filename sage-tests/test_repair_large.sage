# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    b = binomial(x,10001)
    for a in (-1,-2,-3,-4,-10,0,1,10000,10001,10002,10003):
        show(lambda: b.subs(x=a))
    for a in (1/2,-1/2,3/2):
        show(lambda: bool(b.subs(x=a) == binomial(a,10001)))
    show(lambda: (b+1).subs(x=-2))
    show(lambda: binomial(x+1,10002).subs(x=-2))
except Exception as err:
    print(type(err).__name__)
