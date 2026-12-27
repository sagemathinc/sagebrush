# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    A = AdditiveAbelianGroup([2,3], remember_generators=False)
    x = A.gen(0)
    print(A.submodule([x]) == A)
    A = AdditiveAbelianGroup([4,6])
    print(A.submodule([A.gen(0)]).is_cyclic())
except Exception as e:
    print(type(e).__name__)

def check(A, x):
    cs = [x[i] for i in range(A.ngens())]
    y = sum(c*g for c, g in zip(cs, A.gens()))
    print(A.invariants(), A.order(), A.is_cyclic(), x.order(), list(x) == cs,
          x == y, x == 0, x == None, x in A, A.submodule(A.gens()) == A)

# Random products and lifts, seed 1103
for orders, lift in [
        ([12,9,12], [5,-15,16]), ([5,3,4,4], [1,8,2,16]), ([4,6,11], [-17,19,20]),
        ([4,7,9], [5,9,21]), ([12,2], [-2,18]), ([9,3,11], [6,-24,-12]),
        ([7,9,11,2], [22,18,-12,-21]), ([11,4,3,8], [-6,-4,-9,-9]),
        ([6,5,8], [-23,-13,-6]), ([3,6,6], [7,-6,6]), ([5,6], [11,15]),
        ([5,2], [-20,23]), ([7,3,9,9], [-10,-7,-19,-18]),
        ([12,4,6,4], [17,23,-12,-14]), ([12,10,4,5], [23,-8,3,4]),
        ([1], [9]), ([], []), ([2,3], [5,8]), ([4,6], [1,2])]:
    try:
        A = AdditiveAbelianGroup(orders, remember_generators=False)
        x = A(lift)
        H = A.submodule(A.gens())
        K = A.submodule([x])
        L = A.submodule([x] + [2*g for g in A.gens()])
        print(orders, H == A, A == H, K == A, H == K, L == A, H == L,
              A.submodule([]) == A, L == A.submodule(list(reversed(L.gens()))))
        for B in (A,H,K,L):
            check(B, B(x))
    except Exception as e:
        print(type(e).__name__)
