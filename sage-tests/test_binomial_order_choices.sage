# rewritten from public sources: Sage 10.10 printed answers, Concrete Mathematics §5.1
import sys
sys.tracebacklimit = 0
for a,b in [(x,SR(2.0)), (x,SR(RDF(3))), (x,SR(AA(2))), (x,AA(3/2)),
            (x,QQbar(I)), (QQbar(5),SR(-1.0)), (QQbar(5/2),SR(RDF(-2)))]:
    try:
        result = binomial(a,b)
        print(result,parent(result))
    except Exception as e:
        print(type(e).__name__, str(e))
