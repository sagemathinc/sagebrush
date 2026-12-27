# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

for q in (2, 3, 5, 7, GF(4), GF(8,'a'), GF(9), GF(16), GF(25), Integers(2), Integers(3), Integers(5)):
    try:
        G = SL(2,q)
        g = G.gen(0)
        H = G.subgroup([g])
        x = H.gen(0)
        M = x.matrix()
        print(x == g, x == M, M == x, hash(g) == hash(x) == hash(M),
              {x: 5}[M], {M: 7}[x], len({g,x,M}), x == 0, x == None)
    except Exception as e:
        print(type(e).__name__)
