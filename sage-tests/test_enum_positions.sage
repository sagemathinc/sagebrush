# Sage 10.10. Compare scalar access before and after explicit listing.
import sys
sys.tracebacklimit = int(0)


def row(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def positions(C):
    return all(C.rank(tuple(x)) == i and C.unrank(i) == x for i, x in enumerate(C))


def listed_ranks(C):
    before = C.unrank(-1)
    C.list()
    return before, C.unrank(-1)


def fixed_rank():
    C = Combinations(4, 2)
    C.list()
    return C.unrank(-1)


row(lambda: Combinations(4, 2).rank((1, 2)))
row(lambda: (positions(Combinations([7, 4, 8, 1])), positions(Combinations(6, 3))))
row(lambda: Combinations(4, 2).rank([1, 0]))
row(lambda: Combinations(4).rank((2, 2)))
row(lambda: Combinations(4, 2).rank([1, 5]))
row(lambda: Combinations([2, 1, 2], 2).rank((2, 1)))
row(lambda: Combinations(52, 13)[-1])
row(lambda: Combinations(52, 13)[-2])
row(lambda: Combinations(52, 13).rank(tuple(range(39, 52))))
row(lambda: listed_ranks(Combinations(3)))
row(fixed_rank)
row(lambda: (Combinations(4, 2).last(), Combinations(3).last(), Combinations(3, 0).last()))
row(lambda: Combinations(2, 3).last())


def live_family():
    v = [8, 9]
    F = Family([0, 1], v.__getitem__, lazy=True)
    F.list()
    v[1] = int(7)
    # Iteration and endpoints are live. Explicit list and unrank keep the snapshot.
    return F[1], F.last(), list(F), F.unrank(1), F.list()


def nested_product():
    F = Family([3, 1, 3], lambda i: i*i)
    P = cartesian_product([F])
    Q = cartesian_product([[0, 1], P])
    R = cartesian_product([[2, 3], Q])
    P.list()
    return Q.cardinality(), Q[2], R.cardinality(), R[5]


row(live_family)
row(nested_product)
row(lambda: Partition([2, 1]).centralizer_size(t=SR(1), q=SR(1)))
row(lambda: Partition([2, 1]).centralizer_size(t=SR(-1), q=SR(-1)))
row(lambda: Partition([3]).centralizer_size(t=SR(-1), q=SR(-1)))
row(lambda: (Partitions(-2).first(), Partitions(-2).an_element()))
row(lambda: (Partitions(-7), Partitions(-7).cardinality(), Partitions(-7).list()))
row(lambda: Partitions(-2, length=2).first())
row(lambda: Compositions(3, length=2).first().parent() == Compositions(3, length=2))
row(lambda: Partitions(5, max_slope=-1) == Partitions(5, max_slope=-1))
row(lambda: (Compositions(3, length=2) == Compositions(3, length=1),
             Partitions(5, max_slope=-1) == Partitions(5, max_slope=-2)))
row(lambda: Compositions(3, length=2) == Compositions(3, min_length=2, max_length=2))
row(lambda: Compositions(3) == Compositions(3, min_part=1))
