# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit=0
for n in (4,5,6,8,9,10,12,14,15,18):
    try:
        a=CyclicPermutationGroup(n).gens()[0]
        E=CyclotomicField(n).gen()
        roots=[E^i for i in range(n)]
        for k in (1,-1):
            G=PermutationGroup([a^k])
            print(n,k,[roots.index(x(G.gens()[0])) for x in G.irreducible_characters()])
    except Exception as e:
        print(type(e).__name__, str(e))
