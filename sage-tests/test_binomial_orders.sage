# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def choose(a, b):
    try:
        c = binomial(a, b)
        print(c, parent(c))
    except Exception as e:
        print(type(e).__name__, str(e))

for a, b in [(5,2.0), (x,2.0), (5,SR(RDF(2))), (5,QQbar(5/2)),
             (AA(5),pi), (QQbar(5),pi), (AA(5/2),pi), (AA(5),x), (5,pi),
             (AA(2).sqrt(),2), (AA(2).sqrt(),AA(2).sqrt())]:
    choose(a, b)
K = QuadraticField(5, 'w')
for a in (5, SR(5), 5/2, 2.5, AA(5)):
    for b in (SR(2.0), SR(2.5), SR(2), SR(5/2), AA(2), AA(5/2), K(2), K(5/2)):
        choose(a, b)
