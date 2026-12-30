# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def sizes(G):
    try:
        classes = G.conjugacy_classes()
        print(G.order(), sorted(c.cardinality() for c in classes),
              all(c.representative() in G and c.cardinality() == len(c) for c in classes))
    except Exception as e:
        print(type(e).__name__, str(e))

for q in (2,3,5,7,11):
    try:
        F = GF(q)
        x = matrix(F, [[1,1],[0,1]])
        w = matrix(F, [[0,1],[1,0]])
        sizes(MatrixGroup([x]))
        sizes(MatrixGroup([w]))
        sizes(MatrixGroup([x**0]))
        sizes(MatrixGroup([w, matrix(F, [[-1,0],[0,1]])]))
        sizes(MatrixGroup([matrix(F, [[1,1,0],[0,1,0],[0,0,1]]), matrix(F, [[1,0,0],[0,1,1],[0,0,1]])]))
    except Exception as e:
        print(type(e).__name__, str(e))
