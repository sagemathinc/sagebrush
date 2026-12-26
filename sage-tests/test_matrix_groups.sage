# Sage 10.10. Matrix groups over finite fields.
def show(*rows):
    for f in rows:
        try:
            print(f())
        except Exception as e:
            print(type(e).__name__)

# Lists first: Sage lists SL(2,3) in another order once its center is known.
for G in (SL(2,2), GL(2,2), SL(2,3), GL(2,3), SL(3,2), GL(1,7)):
    print([g.matrix().list() for g in G])
print([[str(x) for x in g.matrix().list()] for g in SL(2,4)])
print([g.matrix().list() for g in SL(2,5)][:40])
print([g.matrix().list() for g in MatrixGroup(matrix(GF(7), [[1,1],[0,1]]))])

print("parents")
print(SL(2,3) is SL(2,GF(3)), GL(2,3) is GL(2,3), Sp(4,3) is Sp(4,3), SL(2,3) is GL(2,3))
print(SL(2,2) == GL(2,2), SL(2,3) == Sp(2,3), GL(2,3) == SL(2,3), SL(4,3) == Sp(4,3))
print(SL(2,3) == MatrixGroup(SL(2,3).gens()), hash(SL(2,3)) == hash(SL(2,3)))

print("classical generators")
for n, qs in ((1, (2,3,4,5,7)), (2, (2,3,4,5,7,8,9,11)), (3, (2,3,4,5)), (4, (2,3,4,5))):
    for q in qs:
        print(SL(n,q).gens(), GL(n,q).gens())
for n, qs in ((2, (2,3,4,5)), (4, (2,3,4,5)), (6, (2,3,4)), (8, (2,3,4))):
    for q in qs:
        print(Sp(n,q).gens())
print(Sp(2,3).invariant_form(), Sp(4,7).invariant_form())

print("classical groups")
for G in (SL(1,5), SL(2,2), SL(2,3), SL(2,5), SL(3,4), SL(3,GF(2)), GL(1,5), GL(2,3), GL(3,4), Sp(2,3), Sp(4,3)):
    print(G, G.order(), G.cardinality(), G.degree(), G.base_ring(), G.ngens(), G.is_abelian(), G.is_finite())
    print(G.one() in G, G.random_element() in G, G.random_element().parent() == G, G.one().parent() == G)
for G in (SL(2,2), SL(2,3), SL(2,5), SL(3,3), SL(3,4), SL(3,7), SL(4,3), SL(4,5), SL(1,3), GL(2,2), GL(2,3), GL(2,7),
          GL(3,3), GL(3,4), GL(3,7), GL(1,5), Sp(2,2), Sp(2,5), Sp(4,3)):
    print(G.center(), G.center().order())
print(len(GL(2,2)), SL(2,3).gen(0).order(), SL(2,GF(4,"b")).gens(), SL(2.0,3))
show(lambda: SL(0,3), lambda: SL(-1,3), lambda: SL(2,6), lambda: GL(2,6), lambda: SL(2,1), lambda: Sp(3,3),
     lambda: SL(1/2,3), lambda: SL("a",3), lambda: SL(2,3).gen(2), lambda: SL(2,3).gen(-1),
     lambda: SL(2,3).invariant_form(), lambda: SL(2,3).field_of_definition())

print("matrix elements")
S, L = SL(2,3), GL(2,3)
g, h = S.gens()
M = g.matrix()
show(lambda: g.det(), lambda: g.trace(), lambda: g.rank(), lambda: g[0], lambda: g[0,1], lambda: list(g), lambda: len(g),
     lambda: Sp(4,3).random_element().det(), lambda: [x.det() for x in GL(2,2)], lambda: MatrixGroup(M).gen(0).det())
print(M, M.parent(), M.is_immutable(), M.det(), g.parent() is S, g.list(), g.base_ring())
print(g*h, g/h, ~h, h.inverse(), h^-1, h^5, h^0, h.order(), g.multiplicative_order(), prod(S.gens()), g.powers(3))
print(g*M, M*h, parent(g*M), g*vector(GF(3),[1,2]), vector(GF(3),[1,2])*g, g+M)
print(g == g, g != g, g == 1, S.one() == 1, g == M, M == g, g == L(M), hash(g) == hash(M), len(set(S)), g < h, S.one().is_one())
print(parent(g*Sp(2,3).gens()[0]), S.center().gens()[0]*g, bool(g))
show(lambda: 1*g, lambda: 2*g, lambda: g*2, lambda: 1/g, lambda: g+h, lambda: -g, lambda: g-h, lambda: h^(1/2),
     lambda: g^h, lambda: g*L.gens()[0], lambda: L.gens()[0]*g, lambda: g*SL(2,5).gens()[0], lambda: g*SL(3,3).gens()[0])
print(S(1), S(-1), S([1,0,0,1]), S([[1,1],[0,1]]), S(matrix(ZZ,[[4,1],[0,1]])), L(g).parent(), S(L.gens()[0]^2), L(2))
show(lambda: S(0), lambda: S([1,1,1]), lambda: S([2,0,0,1]), lambda: S(matrix(GF(3),3,1)), lambda: S("a"),
     lambda: S(None), lambda: S(L.gens()[0]), lambda: L([1,1,1,1]), lambda: Sp(2,3)([2,0,0,1]),
     lambda: MatrixGroup(M)([1,0,1,1]), lambda: MatrixGroup(M)([1,2,0,1]), lambda: S(matrix(QQ,[[1/2,0],[0,2]])))

print("matrix membership")
F3, F9 = GF(3), GF(9,"a")
print([matrix(F3, r) in S for r in ([[1,1],[0,1]], [[2,0],[0,1]], [[1,1],[1,1]], [[1,0,0],[0,1,0]])])
print([matrix(F3, r) in L for r in ([[1,1],[0,1]], [[2,0],[0,1]], [[1,1],[1,1]], [[1,0,0],[0,1,0]])])
print([matrix(R, [[1,1],[0,1]]) in S for R in (ZZ, QQ, GF(5), F9)], matrix(F9, [[1,F9.gen()],[0,1]]) in S)
print([x in S for x in (0, 1, 2, "a", None, [1,0,0,1], [[1,0],[0,1]])], (L.gens()[0] in S), (L.gens()[0]^2 in S))
print((g in L), (g in SL(2,5)), (g in SL(2,9)), (g in MatrixGroup(M)), (h in MatrixGroup(M)), (h in Sp(2,3)))
print(matrix(F3, [[1,1],[0,1]]) in SL(2,9), matrix(GF(9,"b"), [[1,1],[0,1]]) in SL(2,9))
print(identity_matrix(F3,4) in Sp(4,3), matrix(F3, 4, 4, [2,0,0,0,0,1,0,0,0,0,1,0,0,0,0,2]) in Sp(4,3))

print("generated groups")
M5 = matrix(GF(5), [[1,1],[0,1]])
G = MatrixGroup(M5, identity_matrix(ZZ,2))
print(G, G.order(), G.gens(), G.ngens(), G.degree(), G.base_ring(), G.is_abelian())
print(MatrixGroup(matrix(ZZ,[[1,5],[0,2]]), M5).gens(), MatrixGroup(matrix(ZZ,[[1,0],[0,2]]), M5).order())
print(MatrixGroup(M, matrix(F9,[[1,1],[0,1]])).base_ring(), MatrixGroup([M5, 1]).order(), MatrixGroup([M5, [[1,0],[0,2]]]).order())
print(MatrixGroup(S.gens()), MatrixGroup(g, L.gens()[0]).order(), MatrixGroup(GL(4,3).gens()).order())
show(lambda: MatrixGroup(matrix(ZZ,[[1,0],[0,5]]), M5), lambda: MatrixGroup(M, M5), lambda: MatrixGroup(M, identity_matrix(F3,3)),
     lambda: MatrixGroup(matrix(GF(4,"a"),[[1,1],[0,1]]), matrix(GF(8,"b"),[[1,1],[0,1]])),
     lambda: MatrixGroup(matrix(QQ,[[1,0],[0,1/2]]), M5), lambda: MatrixGroup(matrix(F3,2,3)),
     lambda: MatrixGroup(matrix(F3,[[1,1],[1,1]])), lambda: MatrixGroup(), lambda: MatrixGroup([]), lambda: MatrixGroup("a"))
print(S.subgroup([g]), S.subgroup([g]).order(), S.subgroup([]), S.subgroup(S.gens()) == S)
show(lambda: S.subgroup([matrix(F3,[[2,1],[0,1]])]))
for G in (MatrixGroup(M), MatrixGroup(S.gens()), MatrixGroup(matrix(F3,[[2,0],[0,1]]), matrix(F3,[[0,1],[1,0]]))):
    print(G.center(), G.center().order(), G.center().ambient() == G)

print("gen")
print(GL(2,2).gen(), GL(2,3).gen(), SL(2,3).gen(), Sp(2,2).gen(), Sp(4,3).gen(), MatrixGroup(M).gen(), S.center().gen(), S.gen(2/2))
show(lambda: S.gen(1.0), lambda: S.gen(0.5), lambda: S.gen("a"), lambda: S.gen(None), lambda: S.gen(5.0), lambda: MatrixGroup(M).gen(1.0))
