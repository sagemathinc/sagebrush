# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    for a in (I,2*I,1+I,1-I,-I,3+2*I):
        for k in (2,0,1,3):
            show(lambda: (parent(binomial(SR(a),k))==SR,binomial(SR(a),k)))
except Exception as err:
    print(type(err).__name__)
