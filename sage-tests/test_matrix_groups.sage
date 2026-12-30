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

print("one element, two parents")
S = SL(2,11); g, h = S.gens()
H = S.subgroup([g]); k = H.gen(0); J = H.subgroup([k^2]); j = J.gen(0)
print(g == k, k == g, g != k, j == g^2, k^2 == j, h == k, H.one() == S.one(), J.one() == S.one(), len(set([g, k, j])), k in [g], {g: 1}[k])
print(k <= g, k < g, k >= g, k^2 == j, parent(k*g) is S, parent(j*k) == H, parent(j/g) is S)
K = SL(2,13).subgroup([SL(2,13).gen(1)])
print(K.gen(0) == SL(2,13).gen(0), K.one() == GL(2,13).one())
# (equal groups with other ambients do not share their subgroups)
A = SL(2,17); a = A.subgroup([A.gen(0)]).gen(0); B = MatrixGroup(A.gens())
print(A == B, B.gen(0) == A.gen(0), a == A.gen(0)); show(lambda: a*B.gen(0))

print("order of the elements")
def table(G, n):
    L = [G.one()]
    for i in range(n):
        L.append(L[i // 2]*G.gen(i % 2))
    return "".join(str(int(x < y) + 2*int(x <= y) + 4*int(x > y) + 8*int(x >= y)) for x in L for y in L)
for G in (GL(2,2), GL(3,2), Sp(4,2), GL(2,4), SL(3,4), GL(3,8), SL(2,16), SL(2,2^10), GL(2,GF(8,"c")), GL(2,9), SL(3,9), Sp(4,9), GL(2,25), SL(2,3^10),
          GL(3,3), SL(2,65537)):
    print(G, table(G, 9))
g = SL(2,3).gen(0); d = matrix(GF(3), [[2,0],[0,1]])
print(g < d, g <= d, g > d, g >= d, g < g.matrix(), g <= g.matrix(), sorted(MatrixGroup(d, g))[:4])
show(lambda: g < GL(2,3)(g), lambda: g < matrix(ZZ,[[1,1],[0,1]]), lambda: g < 1, lambda: g < matrix(GF(3),1,2))

print("printed generators")
for m in (5, 6, 11):
    print(SL(2,3).subgroup([g]*m), MatrixGroup([d]*m))
print(MatrixGroup([matrix(GF(5),[[2]])]*6), latex(MatrixGroup([matrix(GF(5),[[2]])]*6)))

print("arguments")
print([Sp(4,9,v).base_ring().gen() for v in ("b", "a", "b1", None)], Sp(4,9,"b") == Sp(4,9), Sp(4,9,"b") is Sp(4,GF(9,"b")), Sp(2,9,var="c"))
print(Sp(4,3,"b"), Sp(4,GF(9,"c"),"b"), Sp(2,3,2), Sp(4,GF(9,"c"),""), GL(2,9,"b"), SL(2,9,var="b"))
show(lambda: Sp(4,9,""), lambda: Sp(4,3,"_x"), lambda: Sp(4,9,2), lambda: Sp(4,9,"b c"), lambda: Sp(4,9,1.0), lambda: Sp(4,3,"1"))
show(lambda: GL(2,7/2), lambda: GL(2,3.5), lambda: GL(2,None), lambda: GL(2,6/2), lambda: SL(2,"3"))
show(lambda: g^None, lambda: g^"2", lambda: g^2, lambda: g^True, lambda: g^Mod(2,5), lambda: g.powers(-1), lambda: g.powers(None), lambda: g.powers(4/2), lambda: g.powers(1/2))
M = matrix(GF(3), [[1,2],[1,1]]); F9 = GF(9,"a")
show(lambda: M/g, lambda: matrix(ZZ,[[1,2],[3,4]])/g, lambda: matrix(F9,[[1,F9.gen()],[0,1]])/g, lambda: g/M, lambda: g/matrix(GF(3),2,3), lambda: matrix(QQ,[[1/2,0],[0,1]])/g,
     lambda: vector(GF(3),[1,2])/g, lambda: 1/g, lambda: matrix(GF(5),[[1,2],[1,1]])/g)
show(lambda: g + matrix(ZZ,[[1,2],[3,4]]), lambda: g - matrix(Zmod(9),[[1,2],[3,4]]), lambda: g + matrix(F9,[[1,F9.gen()],[0,1]]), lambda: M - g, lambda: g + vector(GF(3),[1,2]))
S = SL(2,3); v = vector(GF(3), [1,1]); w = vector(ZZ, [0,1])
show(lambda: S([v,w]), lambda: S((v,[0,1])), lambda: S([v]), lambda: S([vector(GF(3),[1,1,0]),vector(GF(3),[0,1,0])]), lambda: S([1,1]), lambda: S(v), lambda: S([range(2),range(2)]))
show(lambda: S({}), lambda: S({1:2}), lambda: S({1,2}), lambda: S([1,1,1]), lambda: GL(3,2)([1,1,1]), lambda: SL(1,3)([1]), lambda: S.subgroup([[v,w]]))

print("generators of MatrixGroup")
u = matrix(GF(3), [[1,1],[0,1]]); U = matrix(F9, [[1,F9.gen()],[0,1]])
for x in (2, int(2), True, Mod(2,9), Mod(2,15), GF(3)(2), (1,0,0,2), [1,0,0,Mod(2,6)], [1,0,0,F9(2)], [(1,0),[0,2]], vector(F9,[1,0,0,2]), range(4),
          2/1, 1/2, F9(2), 2.0, "2", None, Mod(2,5), GF(9,"b")(1), [2/1,0,0,1], [1.0,0,0,1], [1,0,0,Mod(1,5)], ["1",0,0,1], [None,0,0,1], 0, Mod(3,9), [1,0,0]):
    print(x); show(lambda: MatrixGroup([u, x]), lambda: MatrixGroup([U, x]).gen(1), lambda: MatrixGroup([x, u]).base_ring())
show(lambda: MatrixGroup(matrix(Zmod(6),[[1,1],[0,1]]), u), lambda: MatrixGroup(matrix(Zmod(9),[[1,1],[0,1]]), U).order(), lambda: MatrixGroup(matrix(Zmod(10),[[1,1],[0,1]]), u),
     lambda: MatrixGroup(matrix(Zmod(9),[[3,1],[0,1]]), u), lambda: MatrixGroup(matrix(GF(3),0,0,[])), lambda: MatrixGroup(u, matrix(GF(3),0,0,[])))

print("methods")
T = S.subgroup([])
N = MatrixGroup(matrix(GF(3),[[2,0],[0,1]]), u)
groups = (S, GL(2,3), Sp(4,2), GL(1,5), N, S.subgroup(S.gens()), S.subgroup([g]), T)
for G in groups:
    print(G.an_element(), G.gens_dict(), G.some_elements(), G.is_trivial(), G.exponent(), G.is_solvable(), G.is_perfect())
print([G.ambient() is G for G in groups], T.center(), T.center().order(), S.subgroup([g]).center().ngens())
print([[A.is_isomorphic(B) for B in (SL(2,3), Sp(2,3), GL(2,2), GL(1,7), GL(3,2), SymmetricGroup(3), CyclicPermutationGroup(6), SymmetricGroup(4), PSL(2,7))]
       for A in (SL(2,3), SL(2,2), GL(1,7), SL(3,2))])
print([G.is_simple() for G in (S, GL(2,3), GL(2,2), S.subgroup([g]), T, SL(2,5), GL(1,5), SL(2,4), SL(3,2), GL(3,2), Sp(4,2), Sp(4,3), Sp(6,2), SL(3,4), GL(3,4), GL(1,4), MatrixGroup(SL(2,5).gens()))])

print("elements of groups over other fields")
for A, B in ((SL(2,4), SL(2,16)), (SL(2,8), SL(2,16)), (SL(2,9), SL(2,81)), (SL(2,27), GL(2,9)), (GL(2,9), SL(2,81)), (Sp(4,9), Sp(4,81)),
             (SL(2,GF(9,"b")), SL(2,9)), (SL(2,9), MatrixGroup(SL(2,81).gens())), (SL(2,9), MatrixGroup(U, u)), (SL(2,27), MatrixGroup(U, u)), (SL(2,25), SL(2,9))):
    print([x in B for x in (A.gen(0), A.gen(1), A.gen(0)*A.gen(1), A.one())], [x.matrix() in B for x in A.gens()] if A.base_ring() != B.base_ring() else None)

print("matrices and vectors over other fields")
F9, N9, N27 = GF(9,"a"), GF(9), GF(27)
rings = (GF(3), F9, N9, GF(81), N27, GF(5), Zmod(3), Zmod(9), ZZ, QQ)
def ask(f):
    try:
        x = f()
        return (x.base_ring(), x.list()) if hasattr(x, "base_ring") else x
    except Exception as e:
        return type(e).__name__
for G in (GL(2,3), GL(2,F9), GL(2,N9), MatrixGroup(GL(2,3).gens())):
    g = G.gen(0); print(G.base_ring())
    for R in rings:
        M, W, v = matrix(R,[[1,1],[0,1]]), matrix(R,2,3,[1,1,0,0,1,1]), vector(R,[1,1])
        print(R, [ask(f) for f in (lambda: g*M, lambda: g*W, lambda: g*v, lambda: M/g, lambda: g/M, lambda: g+M, lambda: M+g, lambda: g-M, lambda: M-g,
                                   lambda: g == M, lambda: g < M, lambda: M <= g, lambda: G.one() == identity_matrix(R,2), lambda: g*W.transpose(), lambda: g+W)])
        if R is not ZZ:
            print([ask(f) for f in (lambda: M*g, lambda: W.transpose()*g, lambda: v*g)])

print("generators as lists")
F, a = GF(3), F9.gen()
show(lambda: MatrixGroup([[[F(1),1],[0,1]]]), lambda: MatrixGroup([vector(F,[1,1,0,1])]), lambda: MatrixGroup(vector(F,[1,1,0,1])), lambda: MatrixGroup([(F(1),1,0,1)]),
     lambda: MatrixGroup([[a,0,0,1],[F(1),1,0,1]]), lambda: MatrixGroup([[F(2)]]), lambda: MatrixGroup([[F(1),1,0,1],2]), lambda: MatrixGroup([((F(1),1),(0,1))]),
     lambda: MatrixGroup([vector(F,[1,1,0,1]),[1,0,1,1]]), lambda: MatrixGroup([[F(1),0,0,0,1,0,0,0,1]]).degree())
show(lambda: MatrixGroup([[F(1),1,0]]), lambda: MatrixGroup([F(2)]), lambda: MatrixGroup(F(2)), lambda: MatrixGroup([[[F(1),1],[0]]]), lambda: MatrixGroup([[vector(F,[1,1]),vector(F,[0,1])]]),
     lambda: MatrixGroup([[F(0),1,0,1]]), lambda: MatrixGroup([[F(1),1],[0,1]]), lambda: MatrixGroup([[]]), lambda: MatrixGroup([[GF(5)(1),1,0,1],[F(1),1,0,1]]), lambda: MatrixGroup(["1101"]),
     lambda: MatrixGroup(identity_matrix(F,2),[1,2]), lambda: MatrixGroup(identity_matrix(F9,2),identity_matrix(GF(81,"a"),2)))
print(MatrixGroup(identity_matrix(GF(4),2),identity_matrix(GF(8),2)).base_ring(), MatrixGroup(identity_matrix(N9,2),identity_matrix(N27,2),identity_matrix(F,2)).base_ring(), Sp(2,3,True))

print("larger groups")
print([G.is_solvable() for G in (SL(2,73), SL(2,81), GL(2,3), GL(2,4), Sp(4,2), GL(8,3), Sp(6,9), GL(1,101))])
print([G.is_perfect() for G in (SL(2,73), SL(2,81), SL(2,3), GL(2,2), GL(2,4), Sp(4,2), GL(5,2), Sp(4,3))])
print([G.exponent() for G in (SL(2,47), SL(2,3), GL(2,9), SL(3,3), GL(3,4), GL(4,2), Sp(4,2), Sp(4,3))])
P = [MatrixGroup(G.gens()) for G in (SL(2,4), SL(2,8), SL(2,73), GL(8,2))]
print([G.is_simple() for G in P[:2]], [G.is_solvable() for G in P[2:]], [G.is_perfect() for G in P[2:]], P[2].exponent())
print(SL(2,73).is_isomorphic(P[2]), identity_matrix(GF(81),2) in SL(2,GF(9)), GL(2,Zmod(3)).gen(0) in GL(2,3), GL(2,3).gen(0) in GL(2,Zmod(3)))
def gl2(q, *v): return MatrixGroup([matrix(GF(q),2,2,x) for x in v])
C = [gl2(127,[3,0,0,27],[1,1,0,1]), gl2(6007,[0,1,1,0],[3,0,0,4005]), gl2(73,[5,0,0,1],[1,1,0,1]), gl2(5051,[1,1,0,1]), gl2(31,[1,1,0,1],[1,0,1,1],[1,0,0,-1])]
print([(G.order(), G.is_solvable(), G.is_perfect(), G.is_simple()) for G in C])
print(C[2].is_isomorphic(gl2(73,[1,0,0,11],[1,0,1,1])), C[3].is_isomorphic(gl2(5051,[1,2,0,1])), C[3].is_isomorphic(CyclicPermutationGroup(5051)), GL(4,2).is_isomorphic(AlternatingGroup(8)))
E = [SymmetricGroup(3).subgroup([SymmetricGroup(3).one()]), SymmetricGroup(3).center(), PermutationGroup([()]), PermutationGroup([]), SymmetricGroup(1), AlternatingGroup(2), CyclicPermutationGroup(1), SL(1,7), SL(2,3).subgroup([SL(2,3).one()]), GL(1,2)]
print([[int(G.is_isomorphic(X)) for X in E if G in E[7:] or X in E[:7]] for G in E], [G.is_isomorphic(CyclicPermutationGroup(2)) for G in E])
# (generators whose images are found only after many wrong ones)
A = [MatrixGroup([matrix(GF(3), 3, 3, v) for v in L]) for L in ([[2,1,1,2,0,0,2,2,0],[0,2,2,1,1,1,0,2,0],[0,0,2,2,1,1,1,0,1],[1,1,0,1,0,0,0,2,1]], [[1,2,2,1,0,1,0,2,2],[0,1,1,1,0,0,1,1,2]])]
B = [MatrixGroup([matrix(GF(11), 2, 2, v) for v in L]) for L in ([[5,0,0,2],[0,10,5,2]], [[4,9,3,0],[9,0,1,5],[0,3,7,5]])]
print([[G.is_isomorphic(H) for G in L for H in L] for L in (A, B)])
