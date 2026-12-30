# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    P = PermutationGroup([])
    print(P.character_table(), P.trivial_character().values())
    S = SymmetricGroup(4)
    print(S.character_table())
    f = S.irreducible_characters()[3]
    print(f, f.domain() == S, f.degree(), f.values())
    print(f.is_irreducible(), (-f).is_irreducible(), (f*f).norm())
    print((f**2 - f*f).values(), (2*f - f) == f, list(f**0))
    print(sorted((d,h.degree()) for d,h in (f*f).decompose()))
    print(sorted(h.degree() for h in (f*f).irreducible_constituents()))
    print(f.central_character().values())
    print(f.symmetric_power(2).values(), f.exterior_power(2).values(), f.determinant_character().values())
    K = CyclicPermutationGroup(3)
    g = K.irreducible_characters()[1]
    print(g.values(), (g*g).values(), g.determinant_character() == g)
    print(g.norm(), g.scalar_product(K.character([1,2,3])))
    print(K.character_table().base_ring())
    C = CyclicPermutationGroup(9)
    h = C.irreducible_characters()[-1]
    print(h(C.gen(0))**3 == h(C.gen(0)**3), h.norm(), h.degree())
    for G in [AlternatingGroup(5), DihedralGroup(4), QuaternionGroup(), PermutationGroup([('a','b','c')])]:
        rows = G.irreducible_characters()
        reps = G.conjugacy_classes_representatives()
        print(sorted(t.degree() for t in rows), all(t.norm() == 1 for t in rows))
        print(all([t(x) for x in reps] == t.values() for t in rows))
        print(all(list(r) == t.values() for r,t in zip(G.character_table().rows(),rows)))
    for operation in [lambda:K.character([1]), lambda:g(S('(1,2)')), lambda:f.exterior_power(0)]:
        try:
            print(operation())
        except Exception as e:
            print(type(e).__name__, str(e))
    import pickle
    D = DihedralGroup(4)
    t = D.character_table()
    print(pickle.loads(pickle.dumps(D)).character_table() == t)
    print(K.character([1,2,3]).norm(), K.character([QQ(1)/2,2,3]).degree())
    print((-g).determinant_character().values(), (g**(-1)).values())
    print((f-f).decompose(), f.exterior_power(5).values())
    print(ClassFunction(K, g.values()) == g, hash(g) == hash(K.character(g.values())))
    T = SymmetricGroup(14).character_table()
    print(T.nrows(), T.ncols(), sum(row[0]**2 for row in T.rows()))
except Exception as e:
    print(type(e).__name__, str(e))
