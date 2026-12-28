# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    s = QQ['s'].gen()
    for n in (-1,-2,-5,-7):
        for k in (0,1,2,3):
            try:
                print(binomial(n,s.parent()(k)))
            except Exception as err:
                print(type(err).__name__)
except Exception as err:
    print(type(err).__name__)
