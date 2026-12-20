# Finite enumeration and lazy parents, pinned with Sage 10.10.
import sys
sys.tracebacklimit = int(0)


def check(probe):
    try:
        print(probe())
    except Exception as e:
        print(type(e).__name__)


def ranks(s):
    return len(s), s.cardinality(), s.list(), [s[j] for j in range(len(s))], s[-1], s[::-2]


def powers(s):
    if not s:
        return Set([s])
    tail = powers(Set(s[1:]))
    return Set(t + Set([s[0]]) for t in tail) + tail


check(lambda: ranks(Set([4, 16, 2, 1, 4])))
check(lambda: Set([11, 3, 27, 19]))
check(lambda: Set([1, 9, 2, 17, 0]))
check(lambda: Set([1, 3, 2/3, 1]))
check(lambda: Set([-1/3, 3/2, 1/2, -2, 8, 42]))
check(lambda: latex(Set([3, 1/2, 1])))
check(lambda: Set([(3,), (4,), (3, 4), ()]))
check(lambda: Set(Subsets([3, 4])))
check(lambda: Set([16, 1, 2]).subsets(2).list())
check(lambda: powers(Set([1, 2, 4])))
check(lambda: Set(list(GF(9, 'b'))))
check(lambda: Set(range(10, 1, -2)))
check(lambda: ranks(Set(range(6))))
check(lambda: Set([8, 3, 1]) + Set([8, 2]))
check(lambda: Set([8, 3, 1]) - Set([1, 2]))
check(lambda: Set([8, 3, 1]) & Set([1, 2]))
check(lambda: Set([0, 16, 4, 8]) ^^ Set([4, 1, 17]))
check(lambda: Set([0, 8, 16, 24]) ^^ Set([5, 8, 24, 0, 32, 64]))
check(lambda: Set([8, 0, 24, 4, 5, 9, 16, 11, 27, 19, 3]) - Set([16]))
check(lambda: Set([2, 3])[2])
check(lambda: Set([])[0])
check(lambda: Set([2, 3])[-3])
check(lambda: Set([2, 3])[1/2])
check(lambda: Set([2, 3])[::0])
check(lambda: Set([2]) + [3])
check(lambda: Set(ZZ))
check(lambda: (Set(ZZ).cardinality(), Set(ZZ).is_finite(), 1/2 in Set(ZZ), Set(ZZ)[2:8:2]))
check(lambda: len(Set(ZZ)))
check(lambda: Set(ZZ)[-1])
check(lambda: Set(QQ))
check(lambda: len(Set(QQ)))
check(lambda: Set(Primes())[:4])
try:
    show(set([1, 3, 2/3, 1]))
except Exception as e:
    print(type(e).__name__)
# Directly frozen subsets and copied sets can differ after a resize.
check(lambda: Subsets({1, 9, 2, 17, 0}, 1).list())
check(lambda: Subsets(Set([1, 9, 2, 17, 0]), 1).list())
check(lambda: Subsets([1, 9, 2, 17, 0], 5).list())
check(lambda: Subsets([1, 9, 2, 17, 0], 5).unrank(0))
check(lambda: FiniteEnumeratedSet(Set([1, 9, 2, 17, 0])).list())
check(lambda: cartesian_product([Set([1, 9, 2, 17, 0]), [7]]).list())
check(lambda: cartesian_product([{1, 9, 2, 17, 0}, [7]]).list())
check(lambda: Subsets([1, 9, 2, 17, 0], 5)([1, 9, 2, 17, 0]))
check(lambda: (Set(IntegerRange(oo)), Set(IntegerRange(2, oo, 3))[1:5]))
check(lambda: Set(NonNegativeIntegers())[1:6])
check(lambda: Set(cartesian_product([ZZ, [0]])))
