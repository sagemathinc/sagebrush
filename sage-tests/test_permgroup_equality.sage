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
