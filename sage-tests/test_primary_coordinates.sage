# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    A = AbelianGroup([4])
    H = A.subgroup([A.gen(0)**2])
    print(H([2]).order(), H([1]).order())
except Exception as e:
    print(type(e).__name__)

for orders, rows in [
        ([4], [[2]]), ([8], [[2]]), ([12], [[4],[6]]), ([16], [[4]]),
        ([21], [[7]]), ([9], [[3]]), ([18], [[3]]), ([3], []),
        ([6], [[2],[4]]), ([4,6], [[1,2]]), ([4,6], [[2,0],[0,3]]),
        ([2,6,3], [[1,1,0],[0,3,2]]), ([4,6], [[1,0],[0,1]]),
        ([7,9,11,2], [[22,18,-12,-21]]), ([6,5,8], [[-23,-13,-6]])]:
    try:
        A = AbelianGroup(orders)
        H = A.subgroup([A(row) for row in rows])
        basis = [H([int(i == j) for j in range(H.ngens())]) for i in range(H.ngens())]
        x = H([3*i-7 for i in range(H.ngens())])
        y = H([0]*H.ngens())
        for g, c in zip(basis, x.exponents()):
            y = y * g**c
        print(orders, H.gens_orders(), [g.order() for g in basis], x.exponents(),
              x.order(), x == y, x in H, x.parent() is H, x == 0, x == None)
        try:
            print(H([0]*(H.ngens()+1)))
        except Exception as e:
            print(type(e).__name__)
    except Exception as e:
        print(type(e).__name__)
