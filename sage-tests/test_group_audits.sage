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
     lambda: [(P([[1,8]], domain=D).order(), P([[1,8]], domain=D)) for D in ([8,1], (8,1), {8:0,1:0}, Set([1,8]))],
     lambda: [P(L, domain={1,8}) for L in ([(1,8)], ["(1,8)"], [[(8,1)]], [])],
     lambda: [list(P([(1,8)], domain=D).domain()) for D in ({1,8}, {1,2,8}, {1,8,16}, {1,9,8}, {1,2,3,4,8,16})],
     lambda: P([[1,2,8]], domain=[8,1,2]), lambda: P([[2,1,8]], domain=[8,1,2]),
     lambda: P([[1,2,3]], domain={1,2,3}), lambda: P([[2,3,1]], domain={1,2,3}))

show("points 1/2 and 0.5",
     lambda: len({1/2, 0.5}),
     lambda: P([(1/2,0.5)]).degree(), lambda: P([(1/2,0.5)]).order(), lambda: P([(1/2,0.5,1)]).order(),
     lambda: P([(1/2,1),(0.5,1)]).degree(), lambda: P([(1/2,1),(0.5,1)]).order(), lambda: P([(1/3,1),(1/3+0.0,1)]).order(),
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

# (the order of a class's elements and of the classes is nobody's rule: only what doesn't depend on it is compared)
G = GL(2,2); x = G.gen(0); C = G.conjugacy_classes(); I = G.one().matrix()
def entries(c):
    return sorted([int(t) for t in g.matrix().list()] for g in c)
one = lambda G: G.conjugacy_class(G.one())
J = SL(2,3); j = J(matrix(GF(3), 2, [1,1,0,1]))
show("matrix classes",
     lambda: sorted(len(list(c)) for c in C), lambda: sorted(len(c.list()) for c in C), lambda: sorted(entries(c.list()) for c in C),
     lambda: [set(c) == set(c.list()) == set(c.set()) for c in C], lambda: sorted(c.set().cardinality() for c in C), lambda: [all(g in c for g in c) for c in C],
     lambda: [c.representative() in c.list() for c in C], lambda: [(c.is_real(), c.is_rational()) for c in C],
     lambda: sorted(len(c.list()) for c in J.conjugacy_classes()), lambda: entries(J.conjugacy_class(j).list()),
     lambda: entries(J.conjugacy_class(j)) == entries(J.conjugacy_class(j).set()), lambda: j^-1 in J.conjugacy_class(j).list(),
     lambda: G.conjugacy_class(x).cardinality(), lambda: x in G.conjugacy_class(x))
v = vector(GF(2), [1,1,0,1])
show("vectors as matrices",
     lambda: G(v).order(), lambda: sum(v in c for c in C), lambda: sum(G(v) in c for c in C),
     lambda: vector(GF(2), [1,0,0,1]) in one(G), lambda: [vector(GF(2), r) for r in I] in one(G))
show("quotients",
     lambda: x.matrix()/x, lambda: x.matrix()/x == I, lambda: matrix(GF(2), 2, [1,1,1,1])/x, lambda: (x.matrix()/x).parent(),
     lambda: x/x.matrix(), lambda: x.matrix()/x.matrix())

# is_subgroup of anything that has members, and of what has none
C4 = CyclicPermutationGroup(4); c = C4.gen(); D = AdditiveAbelianGroup([4]); M = MatrixGroup([matrix(GF(3), 2, [1,1,0,1])]); m = M.gen(0)
T = AbelianGroup([]); U = AbelianGroup([1])
show("an abelian group in groups of other kinds",
     lambda: [A.is_subgroup(K) for K in (C4, SymmetricGroup(3), GL(2,2), M, D, PermutationGroup([(1,2)]))],
     lambda: [H.is_subgroup(K) for K in (C4, GL(2,2), D)], lambda: B.is_subgroup(C4),
     lambda: [A.is_subgroup(K) for K in (B, AbelianGroup([4]), AbelianGroup([4], names="g"), H, ZZ, QQ, GF(5))])
show("an abelian group in collections",
     lambda: [A.is_subgroup(K) for K in (Set([a]), Family([a]), Family({1:a}), {a:1}, frozenset([a]), {a:1}.keys(), {1:a}.values(), list(A), tuple(A))],
     lambda: [A.is_subgroup(K) for K in (Set([a^2]), Family([a^2]), {a^2:1}, {1:a}, Set([]), {}, A.subgroups(), range(3), Set(ZZ), Primes(), IntegerRange(3), vector([1,2]))],
     lambda: (A.is_subgroup(iter([a])), A.is_subgroup(x for x in [a^2, a])),
     lambda: [A.is_subgroup(K) for K in ([a,"x"], [None,a], [c,a], [vector([1,2]),a], [1], [(1,2)], [m])],
     lambda: [H.is_subgroup(K) for K in (Set([a^2]), Family([a^2]), {a^2:1}, Set([a]))],
     lambda: [B.is_subgroup(K) for K in (Set(B.gens()), {B.0:1, B.1:2}, Set([B.0]))])
show("no members",
     lambda: A.is_subgroup(None), lambda: A.is_subgroup("a"), lambda: A.is_subgroup(5), lambda: A.is_subgroup(a), lambda: A.is_subgroup(int),
     lambda: H.is_subgroup(None), lambda: H.is_subgroup("a"), lambda: U.is_subgroup(None))
show("trivial groups",
     lambda: [T.is_subgroup(K) for K in (C4, [], None, "a", 5)], lambda: [U.is_subgroup(K) for K in (C4, [], {}, [U.one()])])
show("a permutation group in other things",
     lambda: [C4.is_subgroup(K) for K in ([c], (c,), Set([c]), {c:1}, Family([c]), C4.list(), SymmetricGroup(4))],
     lambda: [C4.is_subgroup(K) for K in ([c^2], [], Set([]), A, GL(2,2), D, SymmetricGroup(3))],
     lambda: C4.is_subgroup(None), lambda: C4.is_subgroup("a"), lambda: C4.is_subgroup(5), lambda: C4.is_normal(A))
show("elements in groups of other kinds",
     lambda: [a in K for K in (C4, GL(2,2), M, D, ZZ, H, Set([a]), Family([a]), {a:1})],
     lambda: [g in A for g in (c, m, D.0, 1, "f", None, [1], (1,), a)], lambda: [g in H for g in (a, a^2, c)],
     lambda: [g in C4 for g in (a, m, D.0)], lambda: [g in GL(2,2) for g in (a, c, D.0)])
show("subgroups from collections",
     lambda: [A.subgroup(K).order() for K in (Set([a]), {a:1}, Family([a^2]), iter([a]))], lambda: A.subgroup([c]), lambda: A.subgroup(None))

# image lists on sets that the command line lists as Python does; texts of images; vectors in matrix classes
show("image lists on sets",
     lambda: [P([[2,3,1]], domain=D).order() for D in ({1,2,3}, frozenset([1,2,3]), set(range(1,4)), {8,1,2} & {1,2,3} | {3})],
     lambda: [P([L], domain={8,1,2}).order() for L in ([8,1,2], [1,8,2], [1,2,8])], lambda: [P([[1,8]], domain={8,1}).order(), P([[8,1]], domain={8,1}).order()],
     lambda: [P([list(D)], domain=D).order() for D in ({8,1,2}, frozenset({8,1,2}), {17,2,3}, {32,1,2,3,4}, {1,2,3,4} | {4,5,6})],
     lambda: [P([L], domain={3,5,7}).order() for L in ([3,5,7], [5,3,7], [5,7,3])], lambda: P([[2,3,0,1]], domain={0,1,2,3}).order(),
     lambda: P([[2,3,1,4,5,6,7,8,9,10,11,12]], domain=set([1..12])).order(), lambda: P([[8]], domain={8}).order(),
     lambda: [2,3,1] in P([(1,2)], domain={1,2,3}), lambda: P([(1,8)], domain=[1,8])([8,1]))
show("texts of images", lambda: [P([t]).order() for t in ("2,1", " 2 , 1 ", "2,1,", "10,2,3,4,5,6,7,8,9,1")], lambda: P(["0,1"]), lambda: P(["00,1"]))
def where(v, G):
    return [(c.representative().order(), c.cardinality()) for c in G.conjugacy_classes() if v in c]
show("vectors in matrix classes",
     lambda: [where(vector(R, v), GL(2,2)) for R in (RR,QQ,GF(2),GF(3)) for v in ([1,0,0,1],[0,1,1,0],[0,1,1,1])],
     lambda: [where(vector(R, v), GL(2,3)) for R in (RR,ZZ,GF(3)) for v in ([1,0,0,1],[0,1,1,0],[2,0,0,2])],
     lambda: [vector(RR, v) in one(GL(2,2)) for v in ([1,0,0,1],[0,1,1,0])],
     lambda: sorted((c.representative().order(), c.is_rational()) for c in GL(2,3).conjugacy_classes() if c.representative().order() not in (4,6)))
