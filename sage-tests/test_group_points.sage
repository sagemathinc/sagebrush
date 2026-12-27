# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def check(a, b):
    points = list(a.domain())
    for x in list(b.gens()) + [b.one(), b]:
        try:
            left, right = a, x
            for z in (left.centralizer(right), left.normalizer(right)):
                print(list(z.domain()) == list(left.domain()), z.order(), sorted(tuple(g(p) for p in points) for g in z))
        except Exception as e:
            print(type(e).__name__, str(e))

try:
    S = SymmetricGroup
    A = AlternatingGroup
    for a,b in [(S([3,4,5]), S(4)), (S(3), S([2,3,4])), (A([2,3,4,5]), S(3)),
                (DihedralGroup(5), S([2,3])), (S(list('abc')), S(list('bcd'))),
                (S([2,5,7]), S([5,2,7])), (A(4), S([6,7,8])), (S(list('qua')), S(list('uqa'))),
                (S([0,1,2]), S(3)), (DihedralGroup(4), S([2,4])),
                (S(list('abc')), S(3)), (S([1,4,8]), S([0,1,4,8])),
                (S([5,3,1]), S([1,2,3])), (S([3,2,1]), S(3)), (A(4), S(4)),
                (S(4), A(4)), (S(3), S(3)), (S(list('abc')), S(list('abc'))),
                (S([-3,-7,-9]), S([-7,-9,-2])), (S([1,5,9]), A([9,5,1,2]))]:
        print(list(a.domain()), list(b.domain()))
        check(a,b)
except Exception as e:
    print(type(e).__name__, str(e))
