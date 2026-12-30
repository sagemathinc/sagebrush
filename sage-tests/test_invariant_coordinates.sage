# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    A = AdditiveAbelianGroup([2,3], remember_generators=False)
    x = A.gen(0)
    print((2*x)[0], (2*x)[0]*x == 2*x)
    z = AdditiveAbelianGroup([2,3])([5,8])
    print(z.lift(), (2*z-z).lift(), (-z).lift(), z.lift() == 0, z.lift() == None)
except Exception as e:
    print(type(e).__name__)

for orders, lift in [
        ([2,3], [1,1]), ([3,2], [5,8]), ([4,6], [1,0]), ([6,4], [0,1]),
        ([2,2], [2,3]), ([9,6], [15,8]), ([5,3], [1,2]), ([2,4], [7,9]),
        ([4,2], [-1,1]), ([1,3], [1,2]), ([3,1], [4,4]), ([6], [14])]:
    try:
        for remember in (False, True):
            A = AdditiveAbelianGroup(orders, remember_generators=remember)
            x = A(lift)
            print(orders, x.lift(), list(x), x[0], x[-1], x.order(), x == 0, x == None)
    except Exception as e:
        print(type(e).__name__)
