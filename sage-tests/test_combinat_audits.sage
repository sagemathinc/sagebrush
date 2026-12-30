# Sage 10.10. Points of audits of the combinatorics layer: the order of permutations, tableaux and set partitions,
# membership in Combinations, unions of infinite sets, unrank after a slice, the order of OrderedSetPartitions,
# the power-sum basis, compositions with a least slope, equal families of refinements.
def show(name, *rows):
    print(name)
    for f in rows:
        try:
            print("  ", f())
        except Exception as e:
            print("  ", type(e).__name__)

p = Permutation([1,3,2]); q = Permutation([2,1,3])
show("permutations in order",
     lambda: sorted(Permutations(3)), lambda: (min(Permutations(3)), max(Permutations(3))),
     lambda: (p < q, p <= q, p > q, p >= q, p <= p, p < p), lambda: (p < [2,1,3], [1,2,3] < p, [3,2,1] <= p),
     lambda: sorted([Permutation([3,1,2]), Permutation([1]), Permutation([2,1])]), lambda: sorted(Permutations(3), reverse=True)[0],
     lambda: (Permutation([1,2]) < Permutation([1,2,3]), Permutation([2,1]) < Permutation([1,2,3])),
     lambda: p < (2,1,3), lambda: p < 5, lambda: p < None)

A = Tableau([[1,2],[3]]); B = Tableau([[1,3],[2]])
show("tableaux and set partitions in order",
     lambda: (A < B, A <= B, A > B, A >= B), lambda: sorted([B, A]), lambda: sorted(StandardTableaux(3)), lambda: max(StandardTableaux(4)),
     lambda: (Tableau([[1]]) < Tableau([[1,2]]), Tableau([[1,2]]) < Tableau([[1],[2]])), lambda: A < 5,
     lambda: sorted(SetPartitions(3)), lambda: max(SetPartitions(3)), lambda: sorted(SetPartitions(4)),
     lambda: [[a < b for a in SetPartitions(3)] for b in SetPartitions(3)], lambda: [[a >= b for a in SetPartitions(3)] for b in SetPartitions(3)])

show("combinations in any order",
     lambda: [x in Combinations(2,2) for x in ([1,0], [0,1], (0,1), {0,1}, [0,2], [0], [0,0])],
     lambda: [x in Combinations([1,2,3]) for x in ([3,1], (1,2), [], [1,2,2], [4], [3,2,1])],
     lambda: [x in Combinations([1,1,2],2) for x in ([2,1], [1,2], [2,2])],
     lambda: ['b','a'] in Combinations(['a','b'],2), lambda: (0,) in Combinations(1,1), lambda: 5 in Combinations(3,2))

S = Set(ZZ); T = Set(QQ)
show("unions of infinite sets",
     lambda: S + S, lambda: (S + S == S, S|S == S, S|T == T|S, S|Set([]) == Set([])|S, S|T == S, S|Set([1]) == S|Set([2])),
     lambda: S|Set([1/2]), lambda: 1/2 in S|T)

def sliced(P, *k):
    L = P[0:2]
    return L, [P.unrank(i) for i in k]
show("unrank after a slice",
     lambda: Combinations(4).unrank(-1), lambda: sliced(Combinations(4), -1, -2, 0, 3), lambda: sliced(Combinations(1), -1),
     lambda: sliced(Compositions(6), -1, 1), lambda: sliced(Partitions(7), -1, -3), lambda: sliced(Permutations(5), -1),
     lambda: sliced(Permutations([7,8,9],2), -1), lambda: sliced(Subsets(6), -1), lambda: sliced(Compositions(5,max_part=2), -1),
     lambda: sliced(Combinations(5,2), -1), lambda: Permutations(5).unrank(-121))

O = OrderedSetPartitions
def order(L):
    return [list(x[0])[0] for x in O(L, [1, len(L) - 1])]
# (nobody states an order for the partitions of a list: only their set is compared; for 1, ..., n the manual shows it)
def blocks(P):
    return sorted([sorted(b) for b in x] for x in P)
show("ordered set partitions",
     lambda: blocks(O([1,2,3,4,16], [1,4])), lambda: blocks(O([14,15,16,17,18], 2))[:3], lambda: blocks(O([1,2,16], [1,2]).list()),
     lambda: [O(L, k).cardinality() == len(O(L, k).list()) for L, k in (([1,2,3,4,16], [1,4]), ([14,15,16,17,18], 2))],
     lambda: [sorted(order(L)) == sorted(L) for L in ([1,2,3,4,5,32], [100,200,300,400,500], [25,33,1,9,17], [130,98,66,34,2], Set([131,99,67,35,3]))],
     lambda: [x in O([1,2,3,4,16], [1,4]) for x in ([{16},{1,2,3,4}], [{1},{2,3,4,16}], [{1,2},{3,4,16}], [{1,2,3,4},{16}])],
     lambda: O([16,4,3,2,1], [1,4]) == O([1,2,3,4,16], [1,4]), lambda: O([1,2,16]).last(), lambda: O(3).list())

Sym = SymmetricFunctions(QQ); p = Sym.powersum()
show("power sums",
     lambda: p == SymmetricFunctions(QQ).powersum(), lambda: p is Sym.p(), lambda: Sym is SymmetricFunctions(QQ), lambda: p != Sym.power(),
     lambda: hash(p) == hash(Sym.p()), lambda: (p[2], p[2,1], p[[2,1]], p[Partition([3,1])], p[[]]),
     lambda: (p([2,1]), p(3), p(0), p(1/2), p(p[2]), p.one()), lambda: p[1,2], lambda: p([1,2]), lambda: p[-1],
     lambda: (p[2]*p[1], p[3]*p[1]*p[2], p[10,2]*p[3], p[2]*p[1] == p[2,1]),
     lambda: (p[2]+p[1], p[2]-p[1], p[2]-p[2], -p[2], 2*p[2], p[2]*(1/2), 1/2*p[2]+p[1], 1-p[2], p[2]+1/2),
     lambda: (p[2]^2, (p[1]+p[2])^3, p[2]^0, (p[1]+1)*(p[1]-1)), lambda: p[2]^-1, lambda: p[2]+"a",
     lambda: (sum([p[1],p[2]]), prod([p[1],p[2]])), lambda: (p[2]*p[1]).expand(2), lambda: (p[2].parent(), p[1,1].degree()))

show("compositions with a least slope",
     lambda: Compositions(3, min_slope=0).list(), lambda: Compositions(3, min_slope=0, max_slope=0).list(), lambda: Compositions(3, min_slope=1).list(),
     lambda: Compositions(4, min_slope=0).list(), lambda: Compositions(4, min_slope=-1).list(), lambda: Compositions(4, min_slope=0, length=2).list(),
     lambda: Compositions(4, min_slope=0, min_part=2).list(), lambda: Compositions(5, min_slope=0, max_part=3).list(),
     lambda: Compositions(3, min_slope=0), lambda: [Compositions(n, min_slope=0).cardinality() == Partitions(n).cardinality() for n in range(9)],
     lambda: [c in Compositions(3, min_slope=0) for c in ([1,2], [2,1], [3])], lambda: Compositions(5, min_slope=1).last(),
     lambda: Compositions(7, min_slope=-1, max_slope=1).cardinality())

c = Composition([1,2])
show("refinements",
     lambda: c.finer() == Composition([1,2]).finer(), lambda: c.finer() == Composition([3]).finer(), lambda: c.finer() != Composition([1,2]).finer(),
     lambda: c.finer() == Composition([2,1]).finer(), lambda: hash(c.finer()) == hash(Composition([1,2]).finer()), lambda: c.finer() == c.finer().list())

# [:k] short of the end changes nothing; after another slice a rank is a place in a list
def ranks(P, *k):
    out = []
    for i in k:
        try:
            out.append(P.unrank(i))
        except Exception as e:
            out.append(type(e).__name__)
    return out
def after(P, s, *k):
    P[s]
    return ranks(P, *k)
show("unrank after [:k]",
     lambda: [Combinations([10,11,12])[:2], after(Combinations([13,14,15]), slice(None, 2), -1, 1)],
     lambda: after(Permutations([20,21,22]), slice(None, 2), -1, 2.0, 3), lambda: after(Permutations([23,24,25]), slice(None, 0), -1),
     lambda: after(Subsets([26,27,28]), slice(None, 2), -1, 1/2, 1), lambda: after(Compositions(4), slice(None, 2), -1, 2.0),
     lambda: after(Partitions(4), slice(None, 2), -1), lambda: after(SetPartitions([30,31,32]), slice(None, 2), -1),
     lambda: after(OrderedSetPartitions([33,34,35]), slice(None, 2), -1),
     lambda: after(Combinations([36,37,38]), slice(None, 8), -1), lambda: after(Permutations([39,40]), slice(None, 2), -1))
show("ranks after a slice",
     lambda: after(Subsets(3,2), slice(0, 2), 2.0, 1/2, 2, -1), lambda: after(Permutations([41,42,43]), slice(0, 2), 2.0, 1/2, 2, -1, -7),
     lambda: after(Combinations([44,45,46]), slice(1, None), 2.0, 1/2, 2, -1), lambda: after(Compositions(5), slice(None, None, 2), 2.0, 1/2, -1),
     lambda: after(SetPartitions([47,48,49]), slice(0, 2), 2.0, 1/2, 2, -1), lambda: after(OrderedSetPartitions([50,51,52]), slice(0, 2), 2.0, -1),
     lambda: after(Combinations([53,54,55]), slice(None, 2, 1), -1), lambda: after(Permutations([56,57,58]), slice(None, -1), -1))

# (in the order in which Python lists the set)
show("ordered partitions of Python's sets",
     lambda: O({1,2,3,4,48}, [1,4]).first(), lambda: O({1,8}, [1,1]).list(), lambda: O({3,1,2}).first(),
     lambda: [order(L) for L in ({100,200,300,400,501}, {33,1,9,17,26}, frozenset({34,2,10,18,27}), Set({1,2,3,4,20}))])

def orders(L, M):
    return [(a < b, a > b, a <= b, a >= b, a == b) for a in SetPartitions(L) for b in SetPartitions(M)]
show("set partitions of tuples and texts",
     lambda: orders([(2,)], [(10,)]), lambda: orders([(2,),(3,)], [(10,),(3,)]), lambda: orders([(1,(2,))], [(1,(10,))]), lambda: orders([(2,1)], [(2,)]),
     lambda: orders([(1,'b')], [(1,'a')]), lambda: orders(['a10'], ['a9']), lambda: orders([1/2], [1/10]),
     lambda: orders([1], [(1,)]), lambda: orders([1], ['a']),
     lambda: SetPartitions([(2,),(10,),(1,5)]).list(), lambda: sorted(SetPartitions([(2,),(10,),(1,5)])), lambda: sorted(SetPartitions([(1,2),(1,2,0),(1,)])),
     lambda: SetPartitions([(2,),(10,),(3,)], 2).list(), lambda: SetPartitions([(2,),(10,)])([[(10,)],[(2,)]]), lambda: SetPartitions(["b'","b"]).list(),
     lambda: max(SetPartitions([(2,),(10,),(3,)])), lambda: OrderedSetPartitions([(2,),(10,)])([[(10,),(2,)]]))

show("compositions without a least slope",
     lambda: Compositions(3, min_slope=None), lambda: Compositions(3, min_slope=None).list(), lambda: Compositions(3, min_slope=-Infinity),
     lambda: Compositions(3, min_slope=-Infinity).list(), lambda: Compositions(5, min_slope=float('-inf')).cardinality(),
     lambda: Compositions(4, min_slope=None, max_part=2).list(), lambda: Compositions(4, min_slope=-oo, max_part=2).list(),
     lambda: Compositions(4, min_slope=None, max_slope=0).list(), lambda: Compositions(4, min_slope=-oo, max_slope=0).list(),
     lambda: [[2,1] in Compositions(3, min_slope=s) for s in (None, -oo, 0, -1)], lambda: Compositions(3, min_slope=Infinity),
     lambda: Compositions(4, min_slope=None) == Compositions(4, min_slope=0), lambda: Compositions(4, min_slope=-oo) == Compositions(4),
     lambda: (Compositions(3, min_slope=-oo).unrank(1), Compositions(3, min_slope=-oo).last(), Compositions(3, min_slope=None).cardinality()),
     lambda: Compositions(3, min_slope=1/2), lambda: Compositions(0, min_slope=None).list())

show("exponents of power sums",
     lambda: p[1]^2.0, lambda: p[1]^QQ(2), lambda: p[1]^(1/2), lambda: p(2)^2.0, lambda: p[1]^"2", lambda: p[1]^None,
     lambda: (p[1]^int(2), p[1]^True, p[1]^Mod(2,5), p[1]^GF(5)(2)),
     lambda: (p(2)^-2, p(2)^-1, p(2/3)^-3, p(1)^-1, p(2)^0, p(0)^0), lambda: p(0)^-1, lambda: p[1]^-2, lambda: (p[1]+1)^-1)

# a bound at its own default is no bound: neither for == nor for hash; a finite one that excludes nothing is one
def same(A, B):
    return (A == B, hash(A) == hash(B) if A == B else None, len({A, B}), B.first().parent() == A)
W = Compositions
show("bounds given at their defaults",
     lambda: same(W(4, length=2), W(4, length=2, min_slope=-Infinity)), lambda: same(W(4, length=2), W(4, length=2, max_slope=Infinity)),
     lambda: same(W(4, length=2), W(4, length=2, min_slope=-Infinity, max_slope=Infinity)), lambda: same(W(4, length=2), W(4, length=2, min_slope=float('-inf'))),
     lambda: [same(W(4, length=2), W(4, length=2, **k)) for k in ({'min_part':1}, {'max_part':Infinity}, {'min_length':0}, {'max_length':Infinity})],
     lambda: [same(W(4, max_part=2), W(4, max_part=2, **k)) for k in ({'min_length':0}, {'max_length':Infinity}, {'min_part':1}, {'min_slope':-Infinity}, {'max_slope':Infinity})],
     lambda: [same(W(4, min_part=1), W(4, **k)) for k in ({'min_length':0}, {'min_slope':-Infinity}, {'max_slope':Infinity}, {'max_part':Infinity}, {'max_length':Infinity})],
     lambda: [same(W(4, length=2), W(4, length=2, max_part=k)) for k in (3, 4)], lambda: same(W(4, max_part=2), W(4, max_part=2, max_length=4)),
     lambda: same(W(4, max_part=2), W(4, max_part=2, min_length=1)), lambda: [same(W(4), W(4, **k)) for k in ({'min_part':1}, {'min_slope':-Infinity}, {'max_part':Infinity}, {'max_part':4})],
     lambda: same(W(4, min_slope=0), W(4, min_slope=0, max_slope=Infinity)), lambda: same(W(4, max_slope=0), W(4, max_slope=0, min_slope=-Infinity)),
     lambda: same(W(4, min_slope=-3), W(4, min_slope=-Infinity)), lambda: same(W(4, length=2), W(4, min_length=2, max_length=2)))
show("infinite bounds",
     lambda: [W(4, **k) for k in ({'max_slope':Infinity}, {'max_part':Infinity}, {'max_length':Infinity}, {'length':2, 'min_slope':-Infinity})],
     lambda: [W(4, **{k: v}).list() == W(4, min_part=1).list() for k in ('max_slope', 'max_part', 'max_length') for v in (Infinity, float('inf'))],
     lambda: W(4, max_part=Infinity, min_length=3).list(), lambda: [[3,1] in W(4, **{k: Infinity}) for k in ('max_slope', 'max_part', 'max_length')],
     lambda: W(4, max_slope=Infinity).cardinality(), lambda: W(4, min_length=-Infinity).cardinality(),
     lambda: W(4, length=Infinity), lambda: W(4, min_length=Infinity), lambda: W(4, max_slope=-Infinity).list(), lambda: W(4, max_part=-Infinity).list(), lambda: W(4, min_part=-Infinity).list())
