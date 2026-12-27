# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    G = SL(2,3)
    x = G.subgroup([G.gen(0)]).gen(0)
    print(x == G.gen(0), x*G.one() == x)
except Exception as e:
    print(type(e).__name__)

def check(G, a):
    H = G.subgroup([a])
    b = H.gen(0)
    c = H.subgroup([b]).gen(0)
    for x in (b,c):
        print(x == a, a == x, x == b, x*G.one() == x, G.one()*x == a,
              x**2 == a**2, hash(x) == hash(a), len({a,b,c}), x == 0, x == None,
              x == a.matrix(), G(x) == x, x in G, x != G.one())

for f in (lambda: GL(2,2), lambda: GL(2,3), lambda: SL(2,5), lambda: GL(2,7),
          lambda: SL(3,2), lambda: GL(3,3), lambda: Sp(2,5), lambda: Sp(4,2),
          lambda: GL(2,GF(4)), lambda: SL(2,GF(9)), lambda: GL(2,GF(8,'a')),
          lambda: GL(2,Integers(3)), lambda: SL(2,Integers(5)),
          lambda: MatrixGroup([matrix(GF(5),[[1,1],[0,1]]),matrix(GF(5),[[1,0],[1,1]])])):
    try:
        G = f()
        check(G, G.gen(0))
        check(G, G.gen(0)*G.gen(1))
    except Exception as e:
        print(type(e).__name__)
