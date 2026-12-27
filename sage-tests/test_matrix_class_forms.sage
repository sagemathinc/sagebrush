# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def check(name, G):
    try:
        R = G.conjugacy_classes_representatives()
        C = G.conjugacy_classes()
        print(name, [g.matrix().list() for g in R])
        print([c.cardinality() for c in C], sum(len(c) for c in C) == G.order(),
              [c.representative() for c in C] == list(R))
    except Exception as e:
        print(type(e).__name__, str(e))

for q in (2, 3, 4, 5, 7, 11, 13):
    try:
        F = GF(q, 'a')
        a = F.gen() if q == 4 else F(1)
        x = matrix(F, [[1,1],[0,1]])
        y = matrix(F, [[1,0],[1,1]])
        t = matrix(F, [[1,a],[0,1]])
        w = matrix(F, [[0,-1],[1,0]])
        check(('SLx', q), MatrixGroup([x,w,t]))
        check(('two', q), MatrixGroup([t,y]))
        check(('reverse', q), MatrixGroup([y,x**(-1)]))
        check(('affine', q), MatrixGroup([x, matrix(F, [[F.multiplicative_generator(),0],[0,1]])]))
        check(('SL', q), SL(2,F))
        if q < 11:
            check(('GL', q), GL(2,F))
    except Exception as e:
        print(type(e).__name__, str(e))

for q in (8,9,16,25,27,49):
    try:
        F = GF(q,'a')
        check(('subfield', q), MatrixGroup([matrix(F,[[1,1],[0,1]]),matrix(F,[[1,0],[1,1]])]))
    except Exception as e:
        print(type(e).__name__, str(e))
