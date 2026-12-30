# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit=0
for n in range(2,14):
    try:
        G=SymmetricGroup(n)
        C=G.conjugacy_classes()
        R=G.conjugacy_classes_representatives()
        print(n, len(C), [c.cardinality() for c in C], [c.representative() for c in C]==R)
        if n<=8:
            T=G.character_table()
            print(T.ncols(),list(T.column(0)),[sum(x*x for x in row) for row in T.rows()])
    except Exception as e:
        print(type(e).__name__, str(e))
try:
    for G in [PSL(2,7), MathieuGroup(11)]:
        C=G.conjugacy_classes()
        print(sorted((c.representative().order(), c.cardinality()) for c in C))
        T=G.character_table()
        print(T.ncols(),sorted(T.column(0)))
except Exception as e:
    print(type(e).__name__, str(e))
