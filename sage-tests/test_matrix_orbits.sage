# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    G = GL(2,3)
    print(G.conjugacy_classes()[0] == G.conjugacy_classes()[0],
          G.one() in G.conjugacy_classes()[0])
except Exception as e:
    print(type(e).__name__)

def check(G):
    C, D = G.conjugacy_classes(), G.conjugacy_classes()
    print(G.order(), C == D, all(C[i] != D[i-1] for i in range(1,len(C))),
          all(c.representative() in d and d.representative().matrix() in c for c,d in zip(C,D)),
          all(sum(g in c for c in C) == 1 for g in G.gens()),
          all(~g*c.representative()*g in c for c in C for g in G.gens()),
          all((G.one() in c) == (c.representative() == G.one()) for c in C))

for f in (lambda: GL(2,2), lambda: GL(2,3), lambda: SL(2,3), lambda: SL(2,5),
          lambda: GL(2,4), lambda: SL(2,4), lambda: GL(3,2), lambda: Sp(2,3),
          lambda: SL(2,7), lambda: GL(2,Integers(3)), lambda: SL(2,Integers(5)),
          lambda: MatrixGroup([matrix(GF(5),[[1,1],[0,1]])]),
          lambda: MatrixGroup([matrix(GF(7),[[2,0],[0,1]]),matrix(GF(7),[[1,1],[0,1]])]),
          lambda: GL(2,3).subgroup([GL(2,3).gen(0)])):
    try:
        check(f())
    except Exception as e:
        print(type(e).__name__)
