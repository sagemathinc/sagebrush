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
show("ordered set partitions",
     lambda: O([1,2,3,4,16], [1,4]).first(), lambda: O([1,2,3,4,16], [1,4]).list(), lambda: O([1,2,3,4,16], [1,4]).last(),
     lambda: O([14,15,16,17,18], 2).list()[:3], lambda: [order(L) for L in ([1,2,3,4,5,32], [100,200,300,400,500], [25,33,1,9,17])],
     lambda: [order(L) for L in ([130,98,66,34,2], [41,33,1,9,17,65,129], range(14,20), Set([131,99,67,35,3]))],
     lambda: O([1,2,16], [1,2]).list(), lambda: O(3).list())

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
