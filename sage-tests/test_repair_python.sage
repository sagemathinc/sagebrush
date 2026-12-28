# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    S = type('S',(int,),{})
    for n in (S(5),int(5),True,False,S(0),S(-3)):
        for k in (int(2),S(2),True,False):
            show(lambda: type(binomial(n,k)).__name__)
except Exception as err:
    print(type(err).__name__)
