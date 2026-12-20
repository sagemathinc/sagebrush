# Sage 10.10. For random draws compare the element kind and membership.
import sys
import itertools
sys.tracebacklimit = int(0)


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
show(lambda: [Permutations([2, 1, 2]).rank(x) for x in Permutations([2, 1, 2])])
show(lambda: Subsets([6, 3, 8, 1, 0], 3).list())
show(lambda: [Subsets([9, 1, 17, 25], 2).unrank(i) for i in range(6)])

# Ordering and sequence operations on the elements returned by enumeration.
show(lambda: sorted(Compositions(2))[0])
show(lambda: sorted(Permutations(3, 2))[0])
show(lambda: [(a < b, a <= b, b > a, b >= a, a <= a) for a, b in
              [(Compositions(3)[1], [2, 1]), (Permutations(3, 2)[0], Permutations(3, 2)[1])]])
show(lambda: next(iter(Compositions(4))).count(1))
show(lambda: next(iter(Permutations(3, 2))).index(2))
show(lambda: list(Compositions(2))[0] + [1])
show(lambda: (Compositions(3)[1].index(2), Permutations(3, 2)[0].count(1),
              Permutations(3, 2)[0].index(2, 1), (Compositions(2)[0] + (1,)).count(1)))
show(lambda: Permutations(3, 2)[0].index(3))
show(lambda: Compositions(2)[0] + [-1])

# Equality, membership and rank use different rules for the same entries.
show(lambda: list(Compositions(3))[2] == Partition([2, 1]))
show(lambda: list(Compositions(3))[1] in Permutations(2))
show(lambda: Partition([2, 1]) in Permutations([2, 1]))
show(lambda: [(x == Partition([2, 1]), Permutation([2, 1]) == x,
               x in Compositions(3), x in Partitions(3), x in Permutations(2))
              for x in (Compositions(3)[2], Partition([2, 1]), Permutation([2, 1]),
                        Permutations(3, 2)[2], (2, 1))])
show(lambda: Partitions(4)(iter([3, 1])))
show(lambda: Partitions(4)(Compositions(4)([3, 1])))
show(lambda: Partitions(4, max_slope=-1)([2, 2]))
show(lambda: [2, 2] in Partitions(4, max_slope=-1))
show(lambda: Partitions(4)(iter([1, 3])))
show(lambda: Partitions(4).rank(Compositions(4)([3, 1])))
show(lambda: Compositions(4).rank(Partition([3, 1])))
show(lambda: Permutations(2).rank(Partition([2, 1])))
show(lambda: [P.rank(Permutation([2, 1])) for P in (Partitions(3), Compositions(3), Compositions(3, length=2))])
show(lambda: Permutations(3, 2)[0] == Permutations(4, 2)[0])
show(lambda: Permutations(3, 2).rank(Permutations(4, 2)[0]))
show(lambda: Permutations(3, 2)[0] < Permutations(4, 2)[0])
show(lambda: [(Permutations(3, 2)[0] == x, Permutations(3, 2).rank(x)) for x in
              (Permutations([1, 2, 3], 2)[0], Permutations([1, 2, 4], 2)[0], [1, 2])])
show(lambda: type(Permutations(3, 2).random_element()) == type(Permutations([1, 3, 4], 2).random_element()))
show(lambda: [draw(P) for P in (Permutations([1, 3, 4], 2), Permutations([2, 1, 2]), Permutations([2, 1, 2], 2))])
show(lambda: Compositions(4, length=2)([-1, 5]))
show(lambda: (Compositions(4, length=2)([0, 4]), Compositions(4, length=2)([4])))
show(lambda: IntegerListsLex(3, min_part=1, length=2).rank([2, 1]))
show(lambda: IntegerListsLex(3, min_part=1, length=2)[0] == [2, 1])
show(lambda: [(x == y, x in P, P.rank(x)) for P in [IntegerListsLex(3, min_part=1, length=2)]
              for y in [P[0]] for x in (P([2, 1]), IntegerListsLex(3, min_part=1, max_part=2)[0],
                                         Compositions(3, length=2)[0])])
show(lambda: Partitions(4, min_length=2, max_length=3).list())
show(lambda: Partitions(4, min_slope=-1).list())
show(lambda: protocol(Partitions(7, min_length=2, max_length=3, min_slope=-2, max_slope=-1)))
show(lambda: Partitions(4, length=2, min_length=1))
show(lambda: Partitions(4, min_slope=1))

# Brackets coerce the index before calling the family's unrank.
show(lambda: Permutations(3)[-7])
show(lambda: Partitions(4)[-6])
show(lambda: Compositions(4)[-9])
show(lambda: [P[-P.cardinality()] for P in (Permutations(3), Partitions(4), Compositions(4))])
show(lambda: Subsets(3).unrank(1.0))
show(lambda: Subsets(3, 2)[1.0])
show(lambda: Subsets(3, 2).unrank(1.0))
show(lambda: Subsets(3).unrank(1.5))
show(lambda: Subsets(3)(1))
show(lambda: Subsets(3).rank(iter([1, 2])))
show(lambda: Subsets(3, 2).rank(iter([1, 2])))
show(lambda: Permutations([2, 1, 2]).unrank(1.0))
show(lambda: (Permutations([2, 1, 2])[1.0], Permutations([2, 1, 2], 2).unrank(1.0)))
show(lambda: attrcall('count', 1) == attrcall('count', 1))
show(lambda: [attrcall('count', 1) == f for f in
              (attrcall('index', 1), attrcall('count', 2), attrcall('count', 1, x=2))])
show(lambda: SymmetricGroup(3).conjugacy_classes()[1] == SymmetricGroup(3).conjugacy_classes()[1])
show(lambda: SymmetricGroup(3).conjugacy_classes()[1] == SymmetricGroup(3).conjugacy_classes()[2])
# list(P) traverses without populating Sage 10.10's P.list() cache.
# For [2,1,1], after P.list(), Sage 10.10 brackets -3..2 repeat
# [2,1,1], [1,2,1], [1,1,2]. Sagebrush repeats [1,1,2], [1,2,1], [2,1,1].
P = Permutations([2, 1, 1])
xs = list(P)
show(lambda: [Permutations([2, 1, 1])[i] for i in range(-3, 3)])
show(lambda: Permutations([2, 1, 2], 2).unrank(1.5))
show(lambda: Subsets(3, 2).unrank(4.0))
show(lambda: Compositions(3)([1.0, 2]))
show(lambda: Compositions(3, length=2)([1.0, 2]))

# After P.list() the next two rows in Sage 10.10 give
# ([2,1,1], [2,1,1], [2,1,1]) and [1,1,2]. Sagebrush keeps the fresh
# ([2,1,1], [1,1,2], [1,1,2]) and ValueError, independent of that cache.
show(lambda: (xs[0], P[0], P.unrank(0)))
show(lambda: P.unrank(-1))
show(lambda: Permutations([3, 1, 1])[-2:])
# P[:] fills the same cache as P.list() in Sage 10.10. Read scalar
# positions first. After either call the results are
#                              Sage 10.10               Sagebrush
# P.unrank(0), P[0]            [2,2,1]                  [1,2,2]
# P[-1]                        [1,2,2]                  [2,2,1]
# P.unrank(-1)                 [1,2,2]                  ValueError
# [P.rank(x) for x in P]       [2,1,0]                  [2,1,0]
# Keeping fresh ranks and positions preserves both inverse identities.


def multiset_access(P):
    xs = list(P)
    n = len(xs)
    positions = all(P[i] == P.unrank(i % n) for i in range(-n, n))
    inverse = all(P.rank(P.unrank(i)) == i and P.unrank(P.rank(x)) == x
                  for i, x in enumerate(xs))
    return (P.list() == xs, P[::-2] == xs[::-2], positions and inverse)


# A fresh parent for each constructor. With an explicit length even k=n
# uses iteration order for rank and unrank. After P.list() the k=2 negative
# unrank gives [1,2] in Sage 10.10 vs ValueError in Sagebrush.
def access_rows(P):
    show(lambda: ([P.rank(x) for x in P], [P.unrank(i) for i in range(3)]))
    show(lambda: (P.first(), P.last(), P[-3], P[-1], P[0], P[:2]))
    show(lambda: P[-4])
    show(lambda: P[3])
    show(lambda: P.unrank(-1))
    show(lambda: P.unrank(-3))
    show(lambda: P.unrank(3))
    show(lambda: P.unrank(4.0))
    show(lambda: P.unrank(float(4)))


P = Permutations([2, 1, 2])
access_rows(P)
access_rows(Permutations([2, 1, 2], 2))
show(lambda: Permutations([2, 1, 2]).unrank(0))
show(lambda: (P[0], P[-1], P[::-1], P[::2]))
show(lambda: P[:])
show(lambda: (P.list(), list(P), [P.rank(x) for x in P]))
show(lambda: multiset_access(Permutations([3, 1, 3, 2, 1])))
show(lambda: multiset_access(Permutations([2, 1, 2], 2)))
show(lambda: Permutations([3, 1, 3, 2, 1])[1::7])
show(lambda: Permutations([2, 'x', 2]).unrank(0))
show(lambda: Permutations([2, 'x', 2]).unrank(float(4)))
show(lambda: Permutations([2, 'x', 2])[:])
show(lambda: Permutations([2, 'x', 2], 3).unrank(0))
show(lambda: multiset_access(Permutations([3, 1, 3, 2, 1], 3)))
show(lambda: multiset_access(Permutations([2, 1, 2], 3)))
show(lambda: multiset_access(Permutations([2, 1, 2], 0)))
show(lambda: Permutations([2, 1, 2], 4).first())
show(lambda: Permutations([2, 1, 2], 4).last())
show(lambda: Permutations([2, 1, 2], 4).unrank(0))
show(lambda: Permutations(['z', 'a', 'z']).unrank(0))
show(lambda: [(Q.first(), Q.last()) for Q in
              (Permutations(0), Permutations(3), Permutations([3, 1, 4], 2),
               Permutations([2, 1, 2], 0), Permutations([3, 1, 3, 2, 1], 3))])


# Run the cached inputs too. Pin each side of the deliberate difference
# without asking the fresh Sage stdout rows to depend on a warmed parent.
try:
    import sage_all
    using_sagebrush = True
except ImportError:
    using_sagebrush = False


def after_listing(f, sage, sagebrush):
    try:
        result = f()
    except Exception as e:
        result = type(e).__name__
    print(result == (sagebrush if using_sagebrush else sage))


def listed_access(P):
    xs = P.list()
    return (list(P) == xs, P[::-2] == xs[::-2],
            all(P[i] == P.unrank(i) == xs[i] for i in range(-len(xs), len(xs))))


P = Permutations([2, 1, 1])
xs = P.list()
after_listing(lambda: [Permutations([2, 1, 1])[i] for i in range(-3, 3)],
              xs * 2, xs[::-1] * 2)
after_listing(lambda: (xs[0], P[0], P.unrank(0)),
              (xs[0], xs[0], xs[0]), (xs[0], xs[-1], xs[-1]))
after_listing(lambda: P.unrank(-1), xs[-1], 'ValueError')
P = Permutations([2, 1, 2])
xs = P[:]
after_listing(lambda: Permutations([2, 1, 2]).unrank(0), xs[0], xs[-1])
after_listing(lambda: (P[0], P[-1], P[::-1], P[::2]),
              (xs[0], xs[-1], xs[::-1], xs[::2]), (xs[-1], xs[0], xs[::-1], xs[::2]))
after_listing(lambda: listed_access(Permutations([3, 1, 3, 2, 1])), (True, True, True), 'ValueError')
after_listing(lambda: listed_access(Permutations([2, 1, 2], 2)), (True, True, True), 'ValueError')

# Range and slope constraints share the guarded iterator in both directions.
show(lambda: [(P, P.first(), P.last()) for P in
              (Partitions(6, min_length=2, max_length=3), Partitions(6, min_length=2, max_length=4, min_slope=-1),
               Partitions(6, min_length=1, max_length=4, min_part=2, max_part=3))])
show(lambda: (Partitions(5, min_length=2, max_length=2), Partitions(5, max_length=0),
              Partitions(5, min_length=6).last(), Partitions(0, min_length=1)))
show(lambda: (Partitions(5, min_slope=-1) is Partitions(5, min_slope=-1),
              Partitions(5, max_slope=0) is Partitions(5)))
show(lambda: [(P([4, 1]), [4, 1] in P, [3, 2] in P, [2, 2, 1] in P)
              for P in [Partitions(5, min_slope=-1, max_length=2)]])
show(lambda: Partitions(5, parts_in=[2, 3], min_length=1))
show(lambda: Partitions(5, parts_in=[2, 3])([4, 1]))

# Element operations keep the right parent and distinguish foreign arrangements.
show(lambda: [(c.parent(), c.reversed().parent(), c == Partition([3, 1]), (c + [1]).parent())
              for c in [Compositions(4, length=2)([3, 1])]])
show(lambda: [P[0].parent() is P for P in (Permutations(3, 2), Permutations([1, 3, 4], 2),
                                           Permutations([2, 1, 2]), Permutations([2, 1, 2], 2))])
show(lambda: Permutations([2, 1, 2], 3).rank(Permutations([1, 2, 2], 3)[0]))

# Set partitions compare across parents: B's elements are elements of A.
A = SetPartitions(3); B = SetPartitions(3, 2)
print(len(set(A) & set(B)), B.first() in A, A.rank(B.first()))

# Feasible part and length ranges at zero share the unrestricted parent.
print(Partitions(0, max_length=2) == Partitions(0))
print([P is Partitions(0) for P in (Partitions(0, max_length=0), Partitions(0, min_part=2),
                                    Partitions(0, length=0, max_part=1), Partitions(0, min_length=1),
                                    Partitions(0, length=0), Partitions(0, parts_in=[1]),
                                    Partitions(0, max_length=2, min_slope=-1))])
print(Partitions(2, max_length=2) == Partitions(2))
