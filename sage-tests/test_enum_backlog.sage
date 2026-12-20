# Sage 10.10. Explicit .list() can change later unrank lookups.
import itertools
import sys
sys.tracebacklimit = int(0)


def row(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def multiset():
    P = Permutations([2, 1, 2])
    before = list(P)
    xs = P.list()
    return before, xs, P.unrank(0), P.unrank(-1)


def roundtrip():
    P = Permutations([3, 1, 3, 2])
    xs = P.list()
    return (all(P.unrank(i) == x for i, x in enumerate(xs)),
            [P.rank(x) for x in xs])


def groups(n):
    G = SymmetricGroup(n)
    xs = list(G)
    return xs == G.list(), len(set(xs)), xs[:6], xs[-1]


def mapped():
    F = Family([3, 1], lambda i: i*i)
    G = F.map(lambda x: x+1)
    return G.keys(), G.list(), Family(IntegerRange(oo)).map(lambda x: x+1)[5]


def product():
    return cartesian_product([IntegerRange(2), IntegerRange(5, 7)])


def cached():
    P = product()
    xs = P.list()
    xs.pop()
    return P.unrank(-1), P.unrank(-4), P.unrank(-1).parent() is P


def tagged():
    return DisjointUnionEnumeratedSets([IntegerRange(2), IntegerRange(5, 7)], keepkey=True)


row(lambda: Permutations([2, 1, 2]).first())
row(multiset)
row(roundtrip)
row(lambda: [Permutations([2, 1, 2], 2).unrank(i) for i in range(3)])
row(lambda: list(SymmetricGroup(3)))
row(lambda: list(SymmetricGroup(4)))
row(lambda: [groups(n) for n in (0, 1, 2, 5)])
row(lambda: list(itertools.islice(SymmetricGroup(6), 28, 33)))
row(lambda: [CyclicPermutationGroup(n).an_element() for n in range(1, 6)])
row(lambda: [AlternatingGroup(n).an_element() for n in range(8)])
row(lambda: (IntegerListsLex(3, length=2).cardinality(), IntegerListsLex(3, length=2).list()))
row(lambda: Family([10, 11]).map(lambda i: i+1).list())
row(mapped)
row(lambda: Family([10, 11]).inverse_family())
row(lambda: (Family([1, 1]).inverse_family(), Family([3, 1], lambda i: i*i).inverse_family()))
row(lambda: [P.is_finite() for P in (IntegerRange(oo), IntegerRange(2), IntegerRange(0), product())])
row(lambda: (FiniteEnumeratedSet([1, 2]).last(), IntegerRange(9, 0, -2).last(), product().last()))
row(lambda: FiniteEnumeratedSet([]).last())
row(lambda: product().cartesian_projection(1)(product().first()))
row(lambda: product().cartesian_projection(-1))
row(lambda: product().unrank(-1))
row(cached)
row(lambda: (IntegerRange(0) == FiniteEnumeratedSet([]), IntegerRange(0) == IntegerRange(3, 3)))
row(lambda: (Family(FiniteEnumeratedSet([1, 2]))[:2], FiniteEnumeratedSet([1, 2])[:2]))
row(lambda: Family([10, 11])(10))
row(lambda: ((1, 5, 0) in tagged(), (1, 0, 5) in tagged(), [1, 5] in tagged()))
row(lambda: (1,) in tagged())
row(lambda: cartesian_product([[], IntegerRange(oo)]).first())
row(lambda: cartesian_product([IntegerRange(oo)]*2)[3])
row(lambda: Family([3, 1]).map(f=lambda i: 2*i))


def mapped_products():
    F = Family(IntegerRange(3))
    A = cartesian_product([F.map(lambda x: x+1)])
    B = cartesian_product([F.map(lambda x: x+2)])
    return A.list(), B.list()


def endpoints():
    P = cartesian_product([Permutations([2, 1, 2]), [0]])
    return P.first(), P.last(), P.list()[-1]


def listed(P, i):
    xs = P.list()
    return xs, P.unrank(i)


row(mapped_products)
row(lambda: (Permutations([3, 1, 3]).list()[0], Permutations([3, 1, 3]).unrank(0)))
row(lambda: (Permutations([4, 1, 4]).list()[0], Family(Permutations([4, 1, 4]))[0]))
row(lambda: (Permutations([5, 1, 5]).list()[0], cartesian_product([Permutations([5, 1, 5]), [0]]).unrank(0)))
row(endpoints)
row(lambda: (Permutations([3, 2, 3]).first(), Permutations([3, 2, 3]).last()))
row(lambda: Permutations([1, "x", 1]).unrank(-1))
row(lambda: listed(Permutations([1, "x", 1]), 0))
row(lambda: listed(Permutations([2, 1, 2], 2), -1))
row(lambda: listed(Permutations([2, 1, 2], 2), -4))
row(lambda: listed(Permutations([3, 1, 3]), 3))
row(lambda: listed(product(), -5))
row(lambda: Family([]).last())
row(lambda: DisjointUnionEnumeratedSets([IntegerRange(0)]).last())
row(lambda: cartesian_product([Family([3, 1, 3], lambda i: i*i)]).last())
row(lambda: cartesian_product([[], [1]]).last())
row(lambda: Family(IntegerRange(oo)).last())
row(lambda: [SymmetricGroup(n).rank() for n in range(6)])
row(lambda: cartesian_product([SymmetricGroup(3), [1]]).rank((SymmetricGroup(3).identity(), 1)))
row(lambda: cartesian_product([CyclicPermutationGroup(3), [1]]).rank((CyclicPermutationGroup(3).identity(), 1)))
row(lambda: list(itertools.islice(SymmetricGroup(8), 150, 155)))


def infinite_maps():
    F = Family(IntegerRange(oo))
    A, B = F.map(lambda i: i+1), F.map(lambda i: i+2)
    return A == B, A[3], B[3]


def past_start(P):
    xs = P.list()
    return P[-len(xs)-1]


row(infinite_maps)
row(lambda: past_start(Permutations([4, 1, 4])))
row(lambda: past_start(Compositions(4, length=2)))
row(lambda: past_start(Partitions(5, parts_in=[2, 3])))
