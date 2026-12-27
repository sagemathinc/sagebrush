# == and != between generated groups, their subgroups and named groups, in both
# orders. A subgroup on the left compares its ambient group first, so the
# relation is not symmetric in Sage.
S = SymmetricGroup(3)
P = PermutationGroup([(1,2,3)])
R = PermutationGroup([(1,2,3), (1,2)])
H = S.subgroup([S((1,2,3))])
K = S.subgroup([S((1,2,3)), S((1,2))])
groups = [
    ('P', P), ('Q', PermutationGroup([(1,3,2)])),
    ('H', H), ('H2', S.subgroup([S((1,3,2))])),
    ('L', P.subgroup([P((1,2,3))])), ('HH', H.subgroup([H((1,2,3))])),
    ('A', AlternatingGroup(3)), ('C', CyclicPermutationGroup(3)),
    ('S', S), ('K', K), ('R', R), ('D', DihedralGroup(3)), ('RR', R.subgroup([R((1,2,3)), R((1,2))])),
]
for a, G in groups:
    print(a, 'equals', ' '.join(b for b, H1 in groups if G == H1))
for a, G in groups:
    print(a, 'differs from', ' '.join(b for b, H1 in groups if G != H1))
print(P == H, H == P, P != H, H != P)
print(P == PermutationGroup([(1,2)]), H == S.subgroup([S((1,2))]), P == 3, H == None)
# as dict keys: look a group up under an equal one on the left
print({P: 'found'}.get(PermutationGroup([(1,3,2)])), {H: 'found'}.get(S.subgroup([S((1,3,2))])))
print(hash(P) == hash(PermutationGroup([(1,3,2)])), hash(H) == hash(S.subgroup([S((1,3,2))])))
print(len({P, H}), len({H, P}), len(set([S, K])))
print(DihedralGroup(n=4).order())
import pickle
P1 = pickle.loads(pickle.dumps(P))
print(P1 == P, P == P1, P1 == H, H == P1, copy(P) == H)
H1 = pickle.loads(pickle.dumps(H))
print(H1 == H, H == H1, H1 == P, P == H1, H1)
# point stabilizers and the derived series are subgroups of G, commutator() is
# a group of its own
S4 = SymmetricGroup(4)
D4 = S4.subgroup([S4((1,2,3,4)), S4((1,3))])
for G in [S4, PermutationGroup([(1,2,3,4), (1,2)]), DihedralGroup(4), D4, PSL(2,5), PGL(2,3)]:
    for H1 in [G.stabilizer(1), G.stabilizer(4)] + list(G.derived_series()) + [G.commutator()]:
        K1 = G.subgroup(H1.gens())
        print(H1.order(), K1 == H1, H1 == K1, K1 != H1, H1 != K1, len({K1, H1}))
A4 = AlternatingGroup(4)
print(S4.stabilizer(4) == S, S == S4.stabilizer(4), S4.stabilizer(1) == S4.stabilizer(1))
print(S4.stabilizer(1).stabilizer(2) == S4.stabilizer(2).stabilizer(1), A4.stabilizer(4) == S4.derived_series()[1].stabilizer(4))
print(S4 == S4.derived_series()[0], S4.derived_series()[0] == S4, A4 == S4.derived_series()[1], S4.derived_series()[1] == A4)
print(S4.stabilizer(4).ambient_group(), PSL(2,5).stabilizer(2).ambient_group() == PSL(2,5))
H1 = pickle.loads(pickle.dumps(D4.stabilizer(1)))
print(H1 == D4.stabilizer(1), H1)
x = polygen(QQ)
for G in [PSL(2,7), PGL(2,5), PSL(3,2), NumberField(x^3 - 2, 'a').galois_group()]:
    for H1 in [G, G.stabilizer(1), G.derived_series()[0], G.subgroup([G.gen(0)]), G.stabilizer(1).gen(0)]:
        print(pickle.loads(pickle.dumps(H1)) == H1)
