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
    before = [P.unrank(i) for i in range(3)]
    xs = P.list()
    return before, xs, P.unrank(0), P.unrank(-1)


def roundtrip():
    P = Permutations([3, 1, 3, 2])
    return all(P.unrank(P.rank(x)) == x for x in P)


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


row(lambda: Permutations([2, 1, 2]).unrank(0))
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
