# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    G = PermutationGroup([(1,2,3)])
    x = PermutationGroup([(1,2,3)], domain=[2,3,1]).gen(0)
    print(x in G, G.trivial_character()(x), G.conjugacy_class(x).cardinality())
except Exception as e:
    print(type(e).__name__, str(e))

for points in [[1,2,3,4], ['a','b','c','d'], [8,4,11,6]]:
    a,b,c,d = points
    for order,cycles in [([c,d,a,b],[(a,b)]), ([d,c,b,a],[(b,d,c)]),
                         ([b,c,a,d],[(a,b),(c,d)]), ([b,a,c,d],[(a,b,c,d)])]:
        try:
            gens = [(a,b,c,d), (a,b)]
            G = PermutationGroup(gens, domain=points)
            H = PermutationGroup(gens, domain=order)
            x,y = H(cycles),G(cycles)
            C = G.conjugacy_class(x)
            print(order, cycles, x in G, G.trivial_character()(x), C.cardinality(),
                  all(f(x) == f(y) for f in G.irreducible_characters()), x in C,
                  len(set(tuple(u(p) for p in points) for u in C)))
        except Exception as e:
            print(type(e).__name__, str(e))
