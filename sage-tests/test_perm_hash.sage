# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for D in [[1,2,3,4], ['a','b','c','d'], [8,4,11,6]]:
    a,b,c,d = D
    for order in [[b,c,d,a], [d,b,a,c], ['z']+D, D+['z']]:
        try:
            G = PermutationGroup([(a,b,c,d),(a,b)],domain=D)
            H = PermutationGroup([(a,b,c,d),(a,b)],domain=order)
            x,y = G((a,b)),H((a,b))
            print(order, x == y, y == x, hash(x)==hash(y), y in set([x]), len(set([x,y])))
        except Exception as e:
            print(type(e).__name__,str(e))
