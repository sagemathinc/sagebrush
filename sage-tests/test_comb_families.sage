# Sage 10.10. Compare random elements by membership and round trip.
import sys
sys.tracebacklimit = int(0)


def row(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def protocol(P):
    xs = P.list()
    return (P.cardinality(), P.an_element(), len(xs), xs == list(P),
            all(P.rank(x) == i and P.unrank(i) == x for i, x in enumerate(xs)),
            all(x in P and P.unrank(P.rank(x)) == x for x in
                [P.random_element() for i in range(4)]))


row(lambda: (BinaryTree(), BinaryTree([]), BinaryTree([None, [[], None]])))
row(lambda: BinaryTree([None]))
row(lambda: protocol(BinaryTrees(3)))
row(lambda: BinaryTrees(3).list())
row(lambda: BinaryTrees(10).cardinality())
row(lambda: SetPartitions([2, 3, 1]).list())
row(lambda: protocol(SetPartitions(4)))
row(lambda: SetPartitions(4, 2).list())
row(lambda: list(OrderedSetPartitions(3)))
row(lambda: protocol(OrderedSetPartitions(3, 2)))
row(lambda: OrderedSetPartitions(4, [1, 2, 1]).unrank(5))
row(lambda: (SetPartitions(0).list(), OrderedSetPartitions(0).list()))
row(lambda: IntegerVectors(3, 3).list())
row(lambda: protocol(IntegerVectors(4, 3)))
row(lambda: IntegerVectors(4, 3).rank([1, 2, 1]))
row(lambda: IntegerVectors(9, 3, min_part=1, max_part=4, inner=[2, 3, 1]).list())
row(lambda: IntegerVectors(4, 3, outer=[2, 1, 2]).list())
row(lambda: IntegerVectors(5, 3, min_part=2).list())
row(lambda: IntegerVectors(0, 0).list())
row(lambda: [(P.rank(P.unrank(9)), P.unrank(9)) for P in (IntegerVectors(0), IntegerVectors(3))])
row(lambda: [list(P.first()) in P for P in (IntegerListsLex(4, length=2),
                                            WeightedIntegerVectors(4, [1, 2]), IntegerVectors(4, 2))])
row(lambda: WeightedIntegerVectors(12, [2, 3, 5]).list())
row(lambda: WeightedIntegerVectors(4, [1, 2, 1]).list())
row(lambda: protocol(WeightedIntegerVectors(6, [2, 1, 3])))
row(lambda: IntegerListsLex(7, length=3, min_part=1, max_part=4, floor=[1, 3, 1]).list())
row(lambda: IntegerListsLex(2, max_length=3).list())
row(lambda: IntegerListsLex(0, length=2).list())
row(lambda: protocol(IntegerListsLex(5, min_part=1, max_slope=-1)))
row(lambda: StandardTableaux([3, 2]).list())
row(lambda: protocol(StandardTableaux([3, 2, 1])))
row(lambda: protocol(StandardTableaux(4)))
row(lambda: [AlternatingSignMatrices(i).cardinality() for i in range(6)])
row(lambda: protocol(AlternatingSignMatrices(3)))
row(lambda: [m.to_matrix().list() for m in AlternatingSignMatrices(3)])
row(lambda: AlternatingSignMatrices(4).unrank(14))
row(lambda: [(P.cardinality(), len(list(P))) for P in [Posets(i) for i in range(6)]])
row(lambda: protocol(Posets(3)))
row(lambda: (Posets(8), Posets(8).cardinality(), Posets(8).unrank(20)))


def qfacts():
    try:
        from sage.combinat.q_analogues import q_factorial
    except ModuleNotFoundError:
        # Plain CPython does not install the sage.* import shim.
        from _sage_families import q_factorial
    return q_factorial(0).parent(), q_factorial(4), [q_factorial(5, i) for i in [-1, 0, 1, 2, 3]]


def powersums():
    p = SymmetricFunctions(QQ).powersum()
    f = (p.sum_of_terms([(Partition([2]), 1), (Partition([1, 1]), 1)]) / 2)
    return p, f, f.expand(2), f.expand(2)(x0=2, x1=3)


def pair_action(n):
    pairs = Subsets(range(1, n + 1), 2)
    def images(g):
        return [Set(g(i) for i in e) for e in pairs]
    S = SymmetricGroup(n)
    G = PermutationGroup([images(g) for g in S.gens()], domain=pairs)
    p = SymmetricFunctions(QQ).powersum()
    z = p.sum_of_terms((G(images(c.representative())).cycle_type(), c.cardinality())
                       for c in S.conjugacy_classes()) / factorial(n)
    a, b = QQ['a,b'].gens()
    f = z.expand(2, [a, b])
    return f, f(a=1, b=1)


row(qfacts)
row(powersums)
row(lambda: pair_action(5))
