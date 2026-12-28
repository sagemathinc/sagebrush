# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def choose(a, b):
    try:
        c = binomial(a, b)
        print(c, parent(c))
    except Exception as e:
        print(type(e).__name__, str(e))

for a, b in [(7,SR(RealField(110)(3) + 2^(-90))), (QQbar(7),SR(3.0)),
             (QQbar(5/2),SR(2.0)), (AA(7/2),SR(3.0)), (8,SR(RDF(2.25))),
             (5/3,SR(RDF(3))), (-7,SR(3.0)), (4,SR(-3.0)), (3,SR(RDF(9))), (5/3,SR(3.0)),
             (SR(7),SR(3.0)), (7,SR(3.0)), (AA(7),SR(2.0)),
             (11,SR(RealField(110)(4))), (7,SR(13/4)),
             (8,SR(2.25)), (9/2,SR(3.5)), (9/2,QQbar(7/2)),
             (QQbar(4),x+1), (AA(8),SR(3/2)), (QQbar(9),QQbar(3)),
             (7,QQbar(I)), (AA(4),AA(3).sqrt()), (7,AA(3).sqrt()),
             (AA(5/2),5/2), (5/2,SR(0.0)), (6,SR(1.0)),
             (AA(5),SR(-1.0)), (AA(5),SR(RDF(-2))), (SR(5),SR(-1.0)),
             (x,SR(0.0)), (x,SR(RDF(0))), (x,SR(-1.0)), (5,SR(AA(5/2))),
             (AA(7/2),SR(2.5)), (QQbar(7/2),SR(2.5)), (QQbar(7/2),2.5),
             (3.5,AA(5/2)), (3.5,QQbar(5/2)), (RDF(7/2),QQbar(5/2)),
             (QQbar(7/2),SR(3.0)), (3.5,QQbar(3))]:
    choose(a, b)
