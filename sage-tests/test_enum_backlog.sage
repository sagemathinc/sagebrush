# Sage 10.10. For the marked rows, .out uses fresh Sage lookups even
# after list() or a full slice. Sage's cache can switch unrank to list
# order without switching rank. Sagebrush keeps the fresh inverse pair.
import itertools
import sys
sys.tracebacklimit = int(0)


def row(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def attempt(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__


def multiset():
    P = Permutations([2, 1, 2])
    before = list(P)
    xs = P.list()
    return before, xs, P.unrank(0), attempt(lambda: P.unrank(-1))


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


P = Permutations([2, 1, 2])
row(lambda: (P.unrank(0), P.rank(P.unrank(0))))
row(lambda: Permutations([2, 1, 2]).first())
# After P.list(), Sage 10.10 unrank(0), unrank(-1) -> [2,2,1], [1,2,2].
# Sagebrush (fresh) -> [1,2,2], ValueError. Both list [221, 212, 122].
row(multiset)
# After listing Sage gives True, Sagebrush False. Both rank by value.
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
# After listing [a,1,a] for a=3,4,5, cached Sage 10.10 looks up [a,a,1]
# via P.unrank, Family(P)[0] and the first factor of C.unrank.
# Sagebrush keeps [1,a,a] for all three. The listed first stays [a,a,1].
row(lambda: (Permutations([3, 1, 3]).list()[0], Permutations([3, 1, 3]).unrank(0)))
row(lambda: (Permutations([4, 1, 4]).list()[0], Family(Permutations([4, 1, 4]))[0]))
row(lambda: (Permutations([5, 1, 5]).list()[0], cartesian_product([Permutations([5, 1, 5]), [0]]).unrank(0)))
row(endpoints)
row(lambda: (Permutations([3, 2, 3]).first(), Permutations([3, 2, 3]).last()))
row(lambda: Permutations([1, "x", 1]).unrank(0))
row(lambda: Permutations([1, "x", 1]).unrank(-1))
# Cached Sage 10.10 unrank -> [1,1,'x'], [1,2]. Fresh/Sagebrush ->
# TypeError (incomparable values), ValueError (negative partial rank).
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


def fresh_orders(values):
    P = Permutations(values)
    F = Family(P)
    C = cartesian_product([P, [0]])
    xs = list(P)
    fresh = [P.unrank(i) for i in range(len(xs))]
    before = (fresh, [P.rank(x) for x in fresh], P.first(), P.last(), P[-1],
              F[0], F.unrank(0), C.first(), C.last(), C[-1], C.unrank(0))
    ys = P.list()
    ys.pop()
    Q = Permutations(tuple(values))
    return (before, Q is P, attempt(lambda: Q.unrank(-1)), Q.unrank(0), Q.rank(Q.unrank(0)),
            Q[-1], F[0], C.unrank(0), P.unrank(0) is Q.unrank(0))


def list_product():
    P = Permutations([7, 1, 7])
    C = cartesian_product([P])
    xs = C.list()
    return C.unrank(0), P.unrank(0), xs[-1]


def inverse_snapshot():
    v = [8, 9]
    F = Family([0, 1], lambda i: v[i], lazy=True)
    old = F.inverse_family()
    v[0] = int(7)
    return old is F.inverse_family(), F.inverse_family(), F[0]


def repeated_keys():
    F = Family([3, 1, 3], lambda i: i*i)
    P = cartesian_product([F])
    before = P.cardinality(), P[-1], P.last()
    return before, P.list(), P.cardinality(), P[-1]


# For [a,b,a] with a>b, after listing the tail starting at Q.unrank(-1)
# in Sage 10.10 is (baa, aab, 2, baa, aab, (aab,0), True).
# Sagebrush keeps ('ValueError', baa, 0, aab, baa, (baa,0), False).
# For [2,1,2] below the cached -1 is [1,2,2], ours raises ValueError.
row(lambda: fresh_orders([6, 1, 6]))
row(lambda: fresh_orders(["b", "a", "b"]))
row(lambda: fresh_orders([2, QQ(1)/2, 2]))
row(lambda: (Permutations([2, 1, 2]).list()[0], Permutations([2, 1, 2]).unrank(-1)))
row(lambda: Permutations([6, 6, 1]).unrank(0))
row(lambda: Permutations([6, 1, 6], 3).unrank(0))
row(lambda: Permutations([1, "y", 1]).unrank(0))
row(lambda: Family(Permutations([1, "y", 1]))[0])
row(lambda: cartesian_product([Permutations([1, "y", 1])]).unrank(0))
row(lambda: fresh_orders([1, "y", 1]))
# Cached Sage 10.10 returns ['y',1,1], fresh/Sagebrush raise ValueError.
row(lambda: listed(Permutations([1, "y", 1]), -1))
row(lambda: Permutations([1, "y", 1]).rank([1, 1, "y"]))
# C.list() alone changes C.unrank(0) in Sage 10.10 to ([7,7,1],).
# Sagebrush keeps ([1,7,7],). P.unrank(0) stays [1,7,7] in both.
row(list_product)
row(lambda: cartesian_product([Partitions(5, parts_in=[2])]).last())
row(lambda: cartesian_product([[3], Family([])]).last())
row(inverse_snapshot)
row(lambda: listed(Family([10, 20]), -1))
row(repeated_keys)
row(lambda: listed(Subsets(3), -1))
row(lambda: Subsets(3).unrank(-1))
row(lambda: Combinations(3, 2).unrank(-1))
row(lambda: Combinations(3, 2)[-4])
row(lambda: Combinations(3, 2)[-1])
row(lambda: cartesian_product([])[0])
row(lambda: cartesian_product([QQ, [1]])[0])
P = product()
row(lambda: P.cartesian_projection(1) is P.cartesian_projection(1))


def positions(P):
    F = Family(P)
    C = cartesian_product([P, [0, 1]])
    xs, ys = list(P), list(C)

    def check():
        return (attempt(lambda: all(P.rank(P.unrank(i)) == i and P.unrank(P.rank(x)) == x
                                    and P[i] == F[i] == P.unrank(i) for i, x in enumerate(xs))),
                all(F.unrank(i) == x and F.rank(x) == i for i, x in enumerate(xs)),
                attempt(lambda: all(C.unrank(i) == C[i] and C.unrank(C.rank(y)) == y
                                    for i, y in enumerate(ys))),
                attempt(lambda: F[::-1]), attempt(lambda: F[-1]),
                attempt(lambda: P.unrank(-1)), attempt(lambda: F.unrank(-1)),
                attempt(lambda: C.unrank(-1)))

    before = check()
    slices = P[:2] == xs[:2], P[::-1] == xs[::-1], C[::-2] == ys[::-2]
    return before, slices, P.list() == F.list() == xs, C.list() == ys, check()


# After listing P, F and C, Sage 10.10 returns the reversed tuple for F[::-1]
# and the last listed entries for F[-1] and all three unrank(-1) calls.
# Sagebrush keeps TypeError, ValueError, ValueError, ValueError, IndexError.
# The full P and C inverse checks then fail in Sage (TypeError for mixed
# entries), while Sagebrush repeats the fresh results.
row(lambda: positions(Permutations([4, 2, 4, 1, 2])))
row(lambda: positions(Permutations([1, "x", 1])))
row(lambda: positions(Permutations([4, 2, 4, 1, 2], 3)))

row(lambda: positions(Permutations([2, 1, 2], 3)))
row(lambda: positions(Permutations([1, "x", 1], 2)))


def access(P):
    F = Family(P)
    C = cartesian_product([P, [0, 1]])
    return ([P.rank(x) for x in P], [P.unrank(i) for i in range(3)],
            P[0], P[-1], P.first(), P.last(), F[0], F.unrank(0),
            C[0], C[-1], C.first(), C.last(), [C.rank(y) for y in C])


# Same cached split as multiset() above. After listing, Sage 10.10
# reads 221 then 122 for indices 0 and -1 in P and the product factor,
# and 221 for F[0]. Fresh/Sagebrush read 122 then 221 and 122 for F[0].
row(lambda: access(Permutations([2, 1, 2])))
row(lambda: access(Permutations([2, 1, 2], 2)))
row(lambda: access(Permutations([2, 1, 2], 3)))


def bounds(P):
    F = Family(P)
    C = cartesian_product([[0, 1], P])
    return [(attempt(lambda: X[0]), attempt(lambda: X[-1]),
             attempt(lambda: X[-X.cardinality()-1]), attempt(lambda: X.unrank(0)),
             attempt(lambda: X.unrank(-1)), attempt(lambda: X.unrank(X.cardinality())))
            for X in (P, F, C)]


# Explicit zero length has one element. Oversize lengths have none.
# Cached Sage 10.10 raises ValueError for empty P[0] and F[0] after
# P.list(). Fresh Sage and Sagebrush raise UnboundLocalError.
row(lambda: bounds(Permutations([4, 2, 4, 1, 2], 0)))
row(lambda: bounds(Permutations([4, 2, 4, 1, 2], 6)))
row(lambda: bounds(Permutations([3, 3, 3])))
