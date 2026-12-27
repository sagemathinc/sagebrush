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
# Direct indexing before the canonical parent materializes its list.
row(lambda: IntegerVectors(0, 0).unrank(0))
row(lambda: IntegerVectors(0, 0)[0])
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


# Construction, membership and rank need not accept the same inputs.
P = IntegerListsLex(3, min_part=1)
A = cartesian_product([P])
row(lambda: (P.rank(P([1, 2])), P([1, 2]) == P.unrank(2)))
row(lambda: P([0, 3]))
row(lambda: A == cartesian_product([IntegerListsLex(3, min_part=1)]))
row(lambda: A.rank(A(([3],))))
row(lambda: IntegerListsLex(2, min_part=1, length=-1).list())
row(lambda: IntegerListsLex(2, min_part=1, min_length=-1).list())
row(lambda: IntegerVectors(2, max_part=1).unrank(3))
row(lambda: IntegerVectors(2, max_slope=0).cardinality())
row(lambda: IntegerVectors(0, 0).unrank(0))
row(lambda: IntegerVectors(0, 0)[0])
V = IntegerVectors(3, 2, max_part=2)
W = WeightedIntegerVectors(2, [1, 1])
row(lambda: (V.rank(V([2, 1])), W.rank(W([2, 0]))))
I = IntegerVectors(2, 2)
L = IntegerListsLex(2, length=2)
row(lambda: (I.first() == L.first(), L.rank(I.first()), W.rank(I.first())))
row(lambda: [2, 0, 0] in IntegerListsLex(2, max_slope=0))
row(lambda: IntegerListsLex(2, max_part=0).list())
row(lambda: OrderedSetPartitions([10, 20, 30, 40], [1, 3]).first()[0])
row(lambda: BinaryTrees(1)([]))
row(lambda: SetPartitions(3)([[3], [1, 2]]))
row(lambda: OrderedSetPartitions(3, 2)([[1, 2], [3]]))
T = StandardTableaux([2, 1])
row(lambda: T.first().parent() == T)
row(lambda: T.rank([[1, 3], [2]]))
M = AlternatingSignMatrices(2)
row(lambda: M.first().to_matrix() in M)
row(lambda: [[1, 0], [0, 1]] in M)
row(lambda: Poset(([0, 1], [(0, 1)])) in Posets(2))
row(lambda: len(set(Posets(3))))
row(lambda: (BinaryTree([]).parent() == BinaryTrees(), SetPartitions(3) == SetPartitions(3),
             IntegerVectors(2, 2) == IntegerVectors(2, 2)))
p = SymmetricFunctions(QQ).powersum()
f = p.sum_of_terms([(Partition([2]), 1)])
row(lambda: f.expand(2, 'a,b')(a=1, b=2))
row(lambda: f.expand(2, 'ab'))
row(lambda: f.expand(1, 'z'))
row(lambda: (f / 1 == f, p.sum_of_terms([]) == 0))
row(lambda: f.expand(2, ['a', 'a']))

row(lambda: (P([0, 3]) in P, P.rank([1, 2]), P([1, 2]).parent() == P))
row(lambda: IntegerListsLex(2, length=2) == IntegerListsLex(2, min_length=2, max_length=2))
row(lambda: IntegerListsLex(2, length=2) == IntegerListsLex(2, length=2, max_part=2))
row(lambda: ([2, 0, 0] in IntegerListsLex(2, max_slope=0, max_length=2),
             IntegerListsLex(2, max_slope=0).list()))
U = IntegerVectors(2, max_part=1)
row(lambda: (U[:4], U.rank(U[3])))
row(lambda: IntegerVectors(2, max_slope=0)[:4])
row(lambda: IntegerVectors(2, max_part=0)[:2])
row(lambda: IntegerVectors(0, 0, max_part=1)[0])
row(lambda: (V.rank([2, 1]), W.rank([2, 0]), W([2, 0]).parent() == W))
row(lambda: BinaryTrees(2)([]))
row(lambda: SetPartitions(3)([[1, 2], [2, 3]]))
row(lambda: OrderedSetPartitions([10, 20, 30, 40], [1, 3]).list())
row(lambda: OrderedSetPartitions(3, [1, 2])([[1, 2], [3]]))
row(lambda: (T.first() == [[1, 3], [2]], T.rank(Tableau([[1, 3], [2]])),
             StandardTableaux(3).unrank(1).parent() == T))
row(lambda: [x in M for x in ([[1, 1], [0, 0]], [[1]], [[2, -1], [-1, 2]], [1, 0, 0, 1])])
row(lambda: all(m.to_matrix() in AlternatingSignMatrices(3) for m in AlternatingSignMatrices(3)))
row(lambda: (Poset() in Posets(2), Posets(3).first() in Posets(2)))
row(lambda: (len({P, IntegerListsLex(3, min_part=1)}), V == IntegerVectors(3, 2),
             SetPartitions(3) == OrderedSetPartitions(3)))
row(lambda: (f.expand(2, 'a, b'), f.expand(2, 'aa'), f.expand(2, 'xyz')))
row(lambda: (f == 0, f / 2 == f, p.sum_of_terms([(Partition([]), 2)]) == 2))
row(lambda: f.expand(2, 'a,a'))

# Coercion and membership are separate from element equality.
row(lambda: W([2.5, 0]))
row(lambda: W(['2', 0]))
row(lambda: [x in T for x in ([[1, 3], [2]], [(1, 3), (2,)], [[2, 3], [1]],
                              [[1, 2], [2]], [[1, 2, 3]])])
row(lambda: (T([[1, 3], [2]]).parent() == T, T.rank(T([[1, 3], [2]]))))
row(lambda: T([[2, 1], [3]]))
row(lambda: [x in OrderedSetPartitions(3, 2) for x in
             ([[1], [2, 3]], [frozenset([1]), frozenset([2, 3])], [{1, 2}, {2, 3}])])


# Subset labels must survive conversion to engine coordinates and back.
D = Subsets(3, 2)
a, b, c = D
G = PermutationGroup([[b, c, a]], domain=D)
g = G.gen()
row(lambda: (G.is_transitive(D), G.is_primitive(D), g.tuple()))
row(lambda: G.stabilizer(a).order())
u = SymmetricGroup(3)('(1,2,3)')
row(lambda: (g == u, u in G))
row(lambda: G([(a, b, c)]) == g)
row(lambda: G.subgroup([g]).gen()(a))
row(lambda: (g * PermutationGroup([[b, a, c]], domain=D).gen())(a))
row(lambda: (g.domain(), g.dict()[a], set(G.orbit(a)) == set(D), g(1)))
row(lambda: (g in SymmetricGroup(3), G.identity() == SymmetricGroup(3).identity()))
row(lambda: (G((a, b, c)) == g, G([b, c, a]) == g, G.subgroup([g]) == G))
row(lambda: (G.stabilizer(a).identity()(b), (g * g.inverse())(b)))
H = PermutationGroup([[(a, b, c)]], domain=Subsets([3, 2, 1], 2))
row(lambda: (H.gen() == g, g in H, (g * H.gen())(a)))

# Rank compares the tableau's tuple rows, while construction accepts lists too.
x = list(T.first())
row(lambda: (x in T, T.rank(x), T.rank(T(x))))
row(lambda: (T.rank(list(T[1])), T.rank(tuple(x)), T.rank([list(r) for r in x])))
y = [[1, 0], [0, 1]]
row(lambda: (y in M, M(y) == M.first(), M.rank(M(y))))
row(lambda: (M(y).parent() == M, M.rank(y), M([1, 0, 0, 1]) == M(M.first().to_matrix())))
row(lambda: M([[1, 1], [0, 0]]))

# A vector must be nonnegative even when construction skips the bounds.
row(lambda: IntegerVectors(3, 2, max_part=2)([-1, 4]))
row(lambda: IntegerVectors(3, 2, max_part=2)([0, 3]))
row(lambda: IntegerVectors(3, min_part=2)[:4])
row(lambda: IntegerVectors(3, min_part=2)[0:4])
row(lambda: IntegerVectors(3, 2, max_part=2)[:4])
row(lambda: IntegerVectors(3, max_part=0).unrank(1))
V = IntegerVectors(3, 2, max_part=0)
row(lambda: V.unrank(1))
row(lambda: V.list())
row(lambda: V.unrank(1))
row(lambda: [2, 1] in IntegerVectors(3, outer=[2, 2]))
row(lambda: [2, 1] in IntegerVectors(3, inner=[1, 1]))
V = IntegerVectors(3, 2, inner=[1, 1])
row(lambda: ([1] in V, V.first() in V, V.rank(V.first())))

row(lambda: len({f, f / 1}))
row(lambda: len({f, f / 2, p.sum_of_terms([(Partition([2]), 1)])}))
row(lambda: f.expand(3, ['z']))
row(lambda: f.expand(2, ('z',)))
row(lambda: f.expand(3, 'z'))

# Equality of groups, membership of generators and the product parent
# use different information about the domain and ambient group.
F = PermutationGroup([[(a, b, c)], [(a, b)]], domain=D)
G = PermutationGroup([[b, c, a]], domain=D)
h = F.stabilizer(a).gen()
row(lambda: (F.order(), (F.identity() * h).parent().order(), (h * F.identity()).parent().order()))
row(lambda: ((F.identity() * h).parent() is F, (h * F.identity()).parent() is F))
U = PermutationGroup(['(1,2,3)'])
row(lambda: (G == U, G.is_subgroup(U)))
row(lambda: (F.subgroup([G.gen()]) == G, F.subgroup([G.gen()]).gen() == G.gen()))
B = F.subgroup([G.gen()])
row(lambda: (G == B, B == F.subgroup([G.gen()^2]), G.subgroup([G.gen()]) == G))
row(lambda: (G.orbit(a), G.orbits()))
J = PermutationGroup([[b, c, a]], domain=D)
row(lambda: (J.orbit(a), J.orbit(b), J.orbits()))
row(lambda: (J.stabilizer(b).order(), J.orbit(c), J.orbit(a)))
row(lambda: G.gen()(Set([1, 4])))
row(lambda: (G.gen()(1), G.gen()('abcd'), G.gen()([1, 2, 3])))
row(lambda: G([a, b]))
row(lambda: (F([b, a])(c), F([b, a])(a)))
row(lambda: G([b, c]))
row(lambda: U.identity() * G.gen())
row(lambda: G.gen() * U.identity() == G.gen())

# A composite cycle distinguishes coercion from a point stabilizer.
D4 = Subsets(4, 1)
i, j, k, l = D4
P4 = PermutationGroup([[(i, j, k, l)], [(i, j)]], domain=D4)
Q4 = PermutationGroup([[j, k, l, i]], domain=D4)
row(lambda: (P4.subgroup([Q4.gen()]) == Q4, Q4.orbit(i)))
row(lambda: (Q4.stabilizer(i).order(), Q4.orbit(j)))
row(lambda: len({p.sum_of_terms([]), 0}))

# A commutator compares by the group it generates, including within a series.
S = SymmetricGroup(3)
row(lambda: (S.commutator() == U, U == S.commutator(), F.commutator() == G))
row(lambda: (S == PermutationGroup([(1, 2, 3), (1, 2)]), S.subgroup(S.gens()) == S))
for K in (S, SymmetricGroup(4), AlternatingGroup(4), DihedralGroup(4), F):
    L = K.derived_series()
    row(lambda: [X.commutator() == Y for X, Y in zip(L, L[1:])])

# Equal elements from different parents occupy one set entry.
A = PermutationGroup([(1, 3)])
q = S('(1,3)')
row(lambda: (A.gen() in S, A.is_subgroup(S), q in A, S.is_subgroup(A)))
row(lambda: (A == S.stabilizer(2), A == S.subgroup([q]), A == S.stabilizer(1)))
for K in (A, S.subgroup([q]), S.stabilizer(2), S.commutator()):
    t = K.gen()
    row(lambda: (t in S, K.is_subgroup(S), t == S(t), hash(t) == hash(S(t)), len({t, S(t)})))
row(lambda: (A.gen() == q, len({A.gen(), q, SymmetricGroup(4)('(1,3)')})))

# Permutation-group equality is decided by the left operand, as in Sage:
# a subgroup compares its ambient, an ordinary group compares permutations.
# Row a == column b, both orders, 1 for True.
_S4 = SymmetricGroup(4); _A4 = AlternatingGroup(4); _S3 = SymmetricGroup(3)
_eq = [
    _S4.subgroup([_S4('(1,2,3)')]), _A4.subgroup([_A4('(1,2,3)')]),
    PermutationGroup(['(1,2,3)']), PermutationGroup(['(1,2,3)'], domain=[1,2,3,4]),
    _S3.commutator(), _S3.subgroup([_S3('(1,2,3)')]), _S4.stabilizer(4), _S3,
    _S4.stabilizer(2), _A4, _S4.derived_series()[1], PermutationGroup([(1,3)]),
    _S3.subgroup([_S3('(1,3)')]), _S3.stabilizer(2)]
for _a in _eq:
    print(''.join('1' if _a == _b else '.' for _b in _eq), ''.join('1' if _a != _b else '.' for _b in _eq))
