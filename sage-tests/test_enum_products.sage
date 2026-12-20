# Sage 10.10. Check random draws by parent, membership and rank.
import sys
import itertools
sys.tracebacklimit = int(0)


def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def check(P):
    xs = P.list()
    return (P.cardinality(), P.first(), P.an_element(), P[-1],
            xs == list(P), all(P.rank(x) == i and P.unrank(i) == x
                               for i, x in enumerate(xs)),
            all(x in P and P.unrank(P.rank(x)) == x
                for x in [P.random_element() for _ in range(6)]))


def element(P):
    x = P.unrank(3)
    return (x, x.parent() is P, x.value, x.cartesian_projection(1),
            x == tuple(x), tuple(x) in P, list(x) in P, isinstance(x, tuple))


def lazy():
    calls = []
    def square(i):
        calls.append(i)
        return i*i
    F = Family([4, 1], square)
    G = Family(range(4), square)
    H = Family([2, 7], square, lazy=True)
    return (list(calls), F[1], G[2], H[7], H[7], calls)


def union(facade, keepkey):
    U = DisjointUnionEnumeratedSets([IntegerRange(2), IntegerRange(3, 5)],
                                    facade=facade, keepkey=keepkey)
    x = U.unrank(2)
    return (U.list(), x in U, U.rank(x), 3 in U, (1, 3) in U,
            U.rank(3), U.rank((1, 3)), facade or x.parent() is U)


def grid():
    A = Graph([(1, 2, 'a')])
    A.add_vertex(4)
    P = A.cartesian_product(graphs.PathGraph(2))
    return (P, P.vertices(sort=True), P.edges(sort=True))


show(lambda: FiniteEnumeratedSet([5, 1, 5, 3]))
show(lambda: check(FiniteEnumeratedSet(['z', 'x', 'y'])))
show(lambda: FiniteEnumeratedSet([3, 1, 3]).rank(3))
show(lambda: FiniteEnumeratedSet([1]).rank(0))
show(lambda: FiniteEnumeratedSet([1]).unrank(1))
show(lambda: FiniteEnumeratedSet([]).random_element())
show(lambda: FiniteEnumeratedSet([[1]]))
show(lambda: [IntegerRange(n) for n in (0, 1, 5, 6)])
show(lambda: (IntegerRange(12, -6, -3), IntegerRange(2, 24, 4).list()))
show(lambda: check(IntegerRange(14, -5, -4)))
show(lambda: IntegerRange(8, 1, -2).rank(3))
show(lambda: IntegerRange(2, 9, 0))
show(lambda: IntegerRange(5).unrank(-6))
show(lambda: IntegerRange(5)[:2])
show(lambda: (IntegerRange(7, oo, 3), IntegerRange(7, oo, 3).cardinality(),
              IntegerRange(7, oo, 3).rank(100), IntegerRange(7, oo, 3).an_element()))
show(lambda: list(itertools.islice(IntegerRange(5, -oo, -2), 5)))
show(lambda: IntegerRange(oo).list())
show(lambda: IntegerRange(oo).unrank(-1))
show(lambda: (Family((4, 7)), Family([3, 1]).keys(), Family([])))
show(lambda: (Family({'z': 1, 'a': 2}), Family({'z': 1, 'a': 2}).keys(),
              Family({'z': 1, 'a': 2}).list()))
show(lambda: Family([3, 1], lambda i: i + 1))
show(lambda: Family([3, 1], lambda i: i + 1)[0])
show(lambda: Family(range(4), lambda i: i + 1))
show(lazy)
show(lambda: Family(NonNegativeIntegers(), Permutations))
show(lambda: Family(NonNegativeIntegers(), Permutations)[37])
show(lambda: [union(f, k) for f in (False, True) for k in (False, True)])
show(lambda: DisjointUnionEnumeratedSets({'z': IntegerRange(1), 'a': IntegerRange(2)}, keepkey=True).list())
show(lambda: check(DisjointUnionEnumeratedSets([Compositions(3), Permutations(2)], keepkey=True)))
show(lambda: DisjointUnionEnumeratedSets(Family(NonNegativeIntegers(), Permutations)).cardinality())
show(lambda: DisjointUnionEnumeratedSets(Family(NonNegativeIntegers(), Permutations)).list())
show(lambda: (Permutations(), list(itertools.islice(Permutations(), 6))))
show(lambda: Arrangements([3, 1, 3], 2).list())
show(lambda: cartesian_product([[4, 2], range(3)]).list())
show(lambda: cartesian_product([range(2)] * 3))
show(lambda: cartesian_product([QQ, QQ]))
show(lambda: list(itertools.islice(cartesian_product([QQ, QQ]), 6)))
show(lambda: check(cartesian_product([IntegerRange(2, 8, 2), ['x', 'y']])))
show(lambda: check(cartesian_product([Subsets(3, 1), Permutations(3)])))
show(lambda: check(cartesian_product([Compositions(3), Partitions(4)])))
show(lambda: check(cartesian_product([Set([1, 3]), {4, 5}])))
show(lambda: element(cartesian_product([[3, 7], range(3)])))
show(lambda: cartesian_product([range(2), range(3)]).rank((1, 2)))
show(lambda: cartesian_product([range(2), range(3)]).rank((1, 3)))
show(lambda: cartesian_product([[1]]).unrank(-1))
show(lambda: cartesian_product([[1]]).unrank(1))
show(lambda: cartesian_product([[1], []]).first())
show(lambda: cartesian_product([[1], []]).random_element())
show(lambda: cartesian_product([[1], []]).list())
show(lambda: list(cartesian_product([])))
show(lambda: list(itertools.islice(cartesian_product([IntegerRange(oo)] * 2), 8)))
show(lambda: cartesian_product([DihedralGroup(3)] * 2).cardinality())
show(lambda: cartesian_product([Permutations(18), Compositions(9)]).cardinality())
show(lambda: cartesian_product([Arrangements([5, 7, 4], 2), IntegerRange(3)]).first())
show(lambda: Subsets(cartesian_product([range(4), range(3)]), 3).cardinality())
show(grid)
show(lambda: graphs.PathGraph(3).cartesian_product(graphs.PathGraph(2)).is_isomorphic(graphs.GridGraph([3, 2])))
show(lambda: DiGraph(2).cartesian_product(Graph(3)))
show(lambda: list(itertools.islice(cartesian_product([IntegerRange(oo), range(3)]), 6)))
show(lambda: list(itertools.islice(cartesian_product([range(3), IntegerRange(oo)]), 6)))
show(lambda: cartesian_product([Permutations(3), Permutations(3)]))
show(lambda: cartesian_product([Compositions(3), Permutations(2)]).rank(([1, 2], [2, 1])))
show(lambda: Subsets(FiniteEnumeratedSet([1, 1, 2]), 1).list())
show(lambda: Subsets(cartesian_product([[3, 1], [4, 7]]), 2))
show(lambda: Subsets(cartesian_product([[3, 1], [4, 7]]), 2).rank(Set([(3, 1), (3, 4)])))
show(lambda: NonNegativeIntegers()[:4])
show(lambda: Family(ZZ, lambda i: i + 2).cardinality())
show(lambda: DisjointUnionEnumeratedSets([IntegerRange(3)], keepkey=True)((0, 1)))
show(lambda: FiniteEnumeratedSet([4, 5])[-3])
show(lambda: Family(IntegerRange(2), lambda i: i + 1, name="successor"))
show(lambda: DisjointUnionEnumeratedSets([]))
show(lambda: DisjointUnionEnumeratedSets([FiniteEnumeratedSet([])]).random_element())
show(lambda: IntegerRange(4).unrank("1"))
show(lambda: cartesian_product([IntegerRange(2), Permutations(3)]).rank((1, [3, 2, 1])))
show(lambda: list(itertools.islice(cartesian_product([IntegerRange(oo), []]), 2)))
show(lambda: cartesian_product([IntegerRange(10^12), range(3)]).unrank(3*10^12 - 1))
show(lambda: IntegerRange(4, oo, 5).unrank(10^22))
show(lambda: DiGraph([(1, 2)]).cartesian_product(DiGraph([(3, 4)])).edges(sort=True))
show(lambda: [cartesian_product([DihedralGroup(i)] * 2).an_element() for i in range(1, 7)])
show(lambda: [cartesian_product([DihedralGroup(i), [0]]).list() for i in (1, 2, 4)])
show(lambda: [x[0](1) for x in cartesian_product([DihedralGroup(12), [0]])])
show(lambda: check(cartesian_product([DihedralGroup(4), [1, 2]])))
