# Sage 10.10. For random draws compare the element kind and membership.
import sys
import itertools
sys.tracebacklimit = 0


def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def protocol(P):
    xs = P.list()
    return (P.cardinality(), P.an_element(), P[-1], P[:2],
            all(P.rank(x) == i and P.unrank(i) == x for i, x in enumerate(xs)),
            all(P.random_element() in P for _ in range(8)))


def draw(P):
    x = P.random_element()
    return (type(x) == type(next(iter(P))), x in P)


show(lambda: protocol(Subsets([7, 1, 5, 4])))
show(lambda: protocol(Subsets(5, 3)))
show(lambda: [Subsets(6, k).an_element() for k in range(7)])
show(lambda: Subsets(5, 2).rank(Subsets(5, 2)([5, 3])))
show(lambda: Subsets(4)([4, 2, 2]))
show(lambda: Subsets(4, 2)([1]))
show(lambda: Subsets(3).rank([2, 2]))
show(lambda: Subsets(3, 2).rank([1, 7]))
show(lambda: Subsets(5).unrank(-1))
show(lambda: Subsets(4, 3).unrank(4))
show(lambda: Subsets(1, 2).random_element())
show(lambda: Subsets(1, 2).an_element())
show(lambda: Subsets(Subsets(4)).unrank(1703))
show(lambda: Subsets(Subsets(Subsets(4))).unrank(12000000))
show(lambda: protocol(Partitions(6)))
show(lambda: protocol(Partitions(8, max_slope=-1)))
show(lambda: Partitions(10, max_slope=-2).list())
show(lambda: Partitions(7, length=3, max_slope=-1).list())
show(lambda: Partitions(6)([3, 2, 1]).conjugate())
show(lambda: Partitions(6)([2, 3, 1]))
show(lambda: Partitions(6).rank([4, 1]))
show(lambda: Partitions(4).unrank(5))
show(lambda: Partitions(4).unrank(-1))
show(lambda: protocol(Compositions(5)))
show(lambda: protocol(Compositions(0)))
show(lambda: protocol(Compositions(7, length=3)))
show(lambda: Compositions(8, length=3).cardinality)
show(lambda: Compositions(7, min_length=2, max_length=3, max_part=4).list())
show(lambda: IntegerListsLex(6, min_part=1, max_length=3, max_part=3).list())
show(lambda: list(Compositions(4, max_length=2)))
show(lambda: Compositions(6, length=7).list())
show(lambda: Compositions(6, length=0).cardinality())
show(lambda: Compositions(6, min_part=0))
show(lambda: Compositions(3).unrank(4))
show(lambda: Compositions(5, length=2).rank([5]))
show(lambda: protocol(Permutations(4)))
show(lambda: protocol(Permutations([4, 7, 1], 2)))
show(lambda: protocol(Permutations([1, 2, 1])))
show(lambda: protocol(Permutations(4, 2)))
show(lambda: Permutations(3).unrank(-1))
show(lambda: Permutations(3).unrank(6))
show(lambda: Permutations(3).rank([2, 2, 3]))
show(lambda: Permutations(4, 2).rank([1, 3]))
show(lambda: [draw(P) for P in (Subsets(4), Subsets(5, 2), Permutations(5),
                                Permutations(range(30)), Partitions(5))])
show(lambda: list(map(attrcall("length"), Permutations(3))))
show(lambda: list(itertools.imap(attrcall("length"), Permutations(4))))
show(lambda: (Permutation([4, 1, 2, 3]).length(), Permutation([1, 2, 3]).length()))
show(lambda: (hasattr(Partition([2]), "sum_of_terms"), hasattr(Subsets(1), "gens"),
              hasattr(Subsets(2), "conjugacy_classes")))
show(lambda: [(SymmetricGroup(n).gens(), SymmetricGroup(n).an_element()) for n in range(5)])
show(lambda: [SymmetricGroup([1, 2, 3, 4, 5]).an_element()(i) for i in range(1, 6)])
show(lambda: SymmetricGroup(range(1, 4)).conjugacy_classes())
show(lambda: [(c.representative(), c.cardinality()) for c in SymmetricGroup(6).conjugacy_classes()])
show(lambda: [isinstance(P.random_element(), list) for P in
              (Compositions(3), Compositions(4, length=2), Permutations(range(5)), Permutations(5, 3))])
show(lambda: [(x == list(x), x in P, list(x) in P) for P in
              (Permutations(range(3)), Compositions(3), Permutations(3), Permutations(3, 2))
              for x in [P.an_element()]])
show(lambda: Subsets(3, 1).unrank(1.5))
show(lambda: Permutations(3).unrank(1.5))
# Sage 10.10 gives [2, 1, 0]. Rank by list position to invert unrank.
show(lambda: [Permutations([2, 1, 2]).rank(x) for x in Permutations([2, 1, 2])])
show(lambda: Subsets([6, 3, 8, 1, 0], 3).list())
show(lambda: [Subsets([9, 1, 17, 25], 2).unrank(i) for i in range(6)])
