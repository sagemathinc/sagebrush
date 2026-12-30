# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    D = [1,2,3,4]
    G = PermutationGroup([(1,2)], domain=D)
    H = PermutationGroup([(3,4)], domain=D)
    print(G.conjugacy_class(G.gen(0)) == H.conjugacy_class(H.gen(0)))
except Exception as e:
    print(type(e).__name__, str(e))

for a,b,c,d,e in [(1,2,3,4,5), (3,1,5,4,2), (6,5,4,3,1)]:
    D = list(range(1,max(a,b,c,d,e)+1))
    for left,right in [([(a,b)],[(b,c)]), ([(a,b)],[(a,b),(c,d)]),
                       ([(a,b),(b,c)],[(a,b),(b,d)]), ([(a,b,c)],[(a,c,b)]),
                       ([(a,b),(b,c)],[(b,c),(a,b),(d,e)]), ([(a,b,c,d,e)],[(a,c,d,e,b)])]:
        try:
            G = PermutationGroup(left, domain=D)
            H = PermutationGroup(right, domain=D)
            u = G.conjugacy_class(G(left[0]))
            v = H.conjugacy_class(H(right[0]))
            print(left, right, u == v, v == u, G.conjugacy_class(G.one()) == H.conjugacy_class(H.one()))
        except Exception as e:
            print(type(e).__name__, str(e))

try:
    G = PermutationGroup([('a','b','c')])
    H = PermutationGroup([('b','a')])
    print(G.conjugacy_class(G.one()) == H.conjugacy_class(H.one()))
except Exception as e:
    print(type(e).__name__, str(e))
