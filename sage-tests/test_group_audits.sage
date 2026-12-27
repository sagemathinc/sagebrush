# Sage 10.10. Points of audits of the group layer: names for generators, points and texts that a permutation group
# reads, blocks of a group with fixed points, conjugacy classes of matrix groups.
def show(name, *rows):
    print(name)
    for f in rows:
        try:
            print("  ", f())
        except Exception as e:
            print("  ", type(e).__name__)

G.<g> = AbelianGroup([4])
print(g, g^2, g^5, G)
G.<a,b> = AbelianGroup([4,6])
print(a, b, a*b^2, (a*b).order(), G)
F.<x,y> = AbelianGroup(2)
print(x*y^-1, F)
G.<a,b> = PermutationGroup([(1,2,3),(3,4)], canonicalize=False)
print(a, b, a*b, G)
G.<a,b> = PermutationGroup([(1,2),(3,4)])
print(a, b, G.order())
show("names", lambda: PermutationGroup([(1,2)], names="x"), lambda: PermutationGroup([(1,2)], names="x") == PermutationGroup([(1,2)]))

P = PermutationGroup
A = AbelianGroup([4]); a = A.gen(); H = A.subgroup([a^2]); B = AbelianGroup([4,6])
show("abelian subgroups",
     lambda: [A.is_subgroup(L) for L in ([a], [a^2], (a,), [], {a}, A.gens())],
     lambda: [H.is_subgroup(L) for L in ([a], [a^2], [a^3], A)],
     lambda: (B.is_subgroup(B.gens()), B.is_subgroup([B.gen(0)])),
     lambda: A.is_subgroup(5),
     lambda: (A.subgroup([a], names="g").variable_names(), A.subgroup([a^2], names="g").gens()),
     lambda: A.subgroup([a^2], "g").variable_names())

show("points of a set",
     lambda: [(P([[1,8]], domain=D).order(), P([[1,8]], domain=D)) for D in ({1,8}, {8,1}, frozenset([1,8]), [8,1], (8,1))],
     lambda: [P(L, domain={1,8}) for L in ([[8,1]], [(1,8)], [[1,8],[8,1]])],
     lambda: [list(P([(1,8)], domain=D).domain()) for D in ({1,8}, {1,2,8}, {1,8,16}, {1,9,8}, {1,2,3,4,8,16})],
     lambda: P([[1,2,8]], domain={1,2,8}), lambda: P([[2,1,8]], domain={1,2,8}),
     lambda: P([[1,2,3]], domain={1,2,3}), lambda: P([[2,3,1]], domain={3,2,1}))

show("points 1/2 and 0.5",
     lambda: len({1/2, 0.5}),
     lambda: P([(1/2,0.5)]), lambda: P([(1/2,0.5)]).order(), lambda: P([(1/2,0.5,1)]).order(),
     lambda: P([(1/2,1),(0.5,1)]), lambda: P([(1/2,1),(0.5,1)]).order(), lambda: P([(1/3,1),(1/3+0.0,1)]).order(),
     lambda: P([(1/2,1)], domain=[1/2,0.5,1]).degree(), lambda: SymmetricGroup([1/2,0.5]).order(),
     lambda: P([(1/2,1)], domain=[0.5,1]),
     lambda: [P([c]).order() for c in ((1,1.0), (1/2,1/2), (1,1.0,2), (QQ(1),2))])

show("texts",
     lambda: P(['2,1']), lambda: P(['2,1']).gen(), lambda: P(['1,2,3']), lambda: P(['3, 1, 2']), lambda: P(['2,1,']),
     lambda: P(['2,1','(1,2,3)']), lambda: P(['2,2']), lambda: P(['1,3']), lambda: P(['0,1']), lambda: P(['(1,2),(3,4)']),
     lambda: P(gap_group='Group([(1,2),])').order(), lambda: P(gap_group='Group([(1,2),(3,4)(5,6),])'))

show("blocks",
     lambda: P([(2,3,4,5)]).blocks_all(), lambda: P([(2,3,4,5)]).blocks_all(representatives=False),
     lambda: P([(1,2,3,4)], domain=[1,2,3,4,5]).blocks_all(), lambda: P([(1,2,3,4),(5,6,7,8)]).blocks_all(),
     lambda: P([(8,2,5,3)]).blocks_all(False), lambda: P([(2,3)]).blocks_all(), lambda: P([()]).blocks_all(),
     lambda: P([('b','c','d','e')], domain=['a','b','c','d','e']).blocks_all(False),
     lambda: SymmetricGroup(5).stabilizer(1).blocks_all(), lambda: DihedralGroup(4).blocks_all())

G = GL(2,2); x = G.gen(0); C = G.conjugacy_classes(); I = G.one().matrix()
show("matrix classes",
     lambda: [len(list(c)) for c in C], lambda: [len(c.list()) for c in C], lambda: [c.list() for c in C],
     lambda: [set(c) == set(c.list()) == set(c.set()) for c in C], lambda: [all(g in c for g in c) for c in C],
     lambda: [c.list()[0] == c.representative() for c in C], lambda: [(c.is_real(), c.is_rational()) for c in C],
     lambda: [len(c.list()) for c in SL(2,3).conjugacy_classes()], lambda: SL(2,3).conjugacy_classes()[2].list(),
     lambda: G.conjugacy_class(x).cardinality(), lambda: x in G.conjugacy_class(x))
v = vector(GF(2), [1,1,0,1])
show("vectors as matrices",
     lambda: G(v).order(), lambda: sum(v in c for c in C), lambda: sum(G(v) in c for c in C),
     lambda: vector(GF(2), [1,0,0,1]) in C[0], lambda: [vector(GF(2), r) for r in I] in C[0])
show("quotients",
     lambda: x.matrix()/x, lambda: x.matrix()/x == I, lambda: matrix(GF(2), 2, [1,1,1,1])/x, lambda: (x.matrix()/x).parent(),
     lambda: x/x.matrix(), lambda: x.matrix()/x.matrix())
