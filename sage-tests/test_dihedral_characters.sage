# Dihedral groups: generators, and the characters in Sage's order, which doesn't depend on which reflection generates.
# (D1 and D3 are symmetric groups, whose order in Sage changes with what the session did before)
for n in [2] + list(range(4, 17)):
    D = DihedralGroup(n); L = [c for c in D.irreducible_characters() if c.degree() == 1]
    print(n, D.gens(), D.conjugacy_classes_representatives())
    print([c.values() for c in L], [[c(g) for g in D.gens()] for c in L], [c.determinant_character().values() for c in L], [r for r in D.character_table().rows() if r[0] == 1])
    if n < 9:
        print(D.character_table()); print([c.values() for c in D.irreducible_characters()], [[c(g) for g in D.gens()] for c in D.irreducible_characters()], D.list() if n < 7 else D.order())
        print([c.determinant_character().values() for c in D.irreducible_characters()], [(D.centralizer(g).order(), D.normalizer(g).order(), len(D.conjugacy_class(g))) for g in D.gens()], D.subgroup([D.gens()[-1]]))
D = DihedralGroup(4); print(D.character_table()[2, 1], D.irreducible_characters()[2](D('(1,4)(2,3)')))
