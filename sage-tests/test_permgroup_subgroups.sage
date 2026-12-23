# Sage 10.10's answers: each row names what it covers.
import sys
sys.tracebacklimit = 0

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def as_sets(groups):
    return sorted(sorted(str(g) for g in group) for group in groups)

S3 = SymmetricGroup(3); S4 = SymmetricGroup(4); D4 = DihedralGroup(4)
def orders(groups): return sorted(H.order() for H in groups)

row('subgroups of S3', lambda: as_sets(S3.subgroups()))
row('subgroups of S4', lambda: as_sets(S4.subgroups()))
row('subgroups of D4', lambda: as_sets(D4.subgroups()))
row('orders of the subgroups of S2 and C4', lambda: (orders(SymmetricGroup(2).subgroups()), orders(CyclicPermutationGroup(4).subgroups())))
row('orders of the subgroups of C2^3', lambda: orders(PermutationGroup([(1,2),(3,4),(5,6)]).subgroups()))
row('orders of the subgroups of A5', lambda: orders(AlternatingGroup(5).subgroups()))
row('numbers of subgroups', lambda: [len(G.subgroups()) for G in (SymmetricGroup(5), DihedralGroup(12), PSL(2,7), MathieuGroup(9), MathieuGroup(10), AlternatingGroup(6), SymmetricGroup(6))])
row('subgroups of the trivial group', lambda: (orders(SymmetricGroup(1).subgroups()), orders(SymmetricGroup(0).subgroups())))
row('normal subgroups of S4', lambda: as_sets(S4.normal_subgroups()))
row('normal subgroups of D4', lambda: as_sets(D4.normal_subgroups()))
row('orders of normal subgroups', lambda: [orders(G.normal_subgroups()) for G in (S3, SymmetricGroup(5), MathieuGroup(9), MathieuGroup(10), PSL(2,3), DihedralGroup(6), DihedralGroup(8), PGL(2,7), CyclicPermutationGroup(12), SymmetricGroup(8))])
row('orders of the normal subgroups of large groups', lambda: [orders(G.normal_subgroups()) for G in (SymmetricGroup(10), AlternatingGroup(20), MathieuGroup(24))])
row('orders of the normal subgroups of D4 x S3', lambda: orders(PermutationGroup([(1,2,3,4),(1,3),(5,6,7),(5,6)]).normal_subgroups()))
row('normal subgroups, the largest first', lambda: [H.order() for H in S4.normal_subgroups()])
row('a set stabilizer prints as a subgroup', lambda: S3.stabilizer([1,2], action='OnSets'))
row('the ambient group of a set stabilizer', lambda: S3.stabilizer([1,2], action='OnSets').ambient_group())
row('a set stabilizer that is the whole group', lambda: S3.stabilizer([1,2,3], action='OnSets'))
row('a trivial set stabilizer', lambda: QuaternionGroup().stabilizer([1], action='OnSets'))
row('subgroups of the trivial group print', lambda: (SymmetricGroup(1).subgroups(), SymmetricGroup(1).normal_subgroups()))
row('normal subgroups of C3 print', lambda: CyclicPermutationGroup(3).normal_subgroups())
row('ambient groups of normal subgroups', lambda: [H.ambient_group() for H in S4.normal_subgroups()])
row('a subgroup of a set stabilizer', lambda: S4.stabilizer([1,2,3], action='OnSets').subgroup(['(1,2)']).ambient_group() == S4.stabilizer([1,2,3], action='OnSets'))
row('an intersection has no ambient group', lambda: (CyclicPermutationGroup(3).intersection(S3), hasattr(CyclicPermutationGroup(3).intersection(S3), 'ambient_group')))
row('subgroups equal to named groups', lambda: (S4.normal_subgroups()[0] == S4, S4 == S4.normal_subgroups()[0], S4.normal_subgroups()[1] == AlternatingGroup(4), AlternatingGroup(4) == S4.normal_subgroups()[1]))
row('normal subgroups of A4 are not those of S4', lambda: any(H == K for H in AlternatingGroup(4).normal_subgroups() for K in S4.normal_subgroups()))
row('a set stabilizer among the subgroups', lambda: S4.stabilizer([1,2], action='OnSets') in S4.subgroups())
row('subgroups of the quaternion group', lambda: (orders(QuaternionGroup().subgroups()), orders(QuaternionGroup().normal_subgroups())))
W = S3.stabilizer([1,2,3], action='OnSets'); R = PermutationGroup([(1,2,3),(1,2)]); P = PermutationGroup([(1,2,3)])
row('the whole group as a set stabilizer, on the left', lambda: [W == G for G in (W, S3, R, P, S3.subgroup(S3.gens()), R.subgroup(R.gens()), DihedralGroup(3))])
row('the whole group as a set stabilizer, on the right', lambda: [G == W for G in (W, S3, R, P, S3.subgroup(S3.gens()), R.subgroup(R.gens()), DihedralGroup(3))])
row('a generated group and normal subgroups', lambda: ([P == H for H in S3.normal_subgroups()], [H == P for H in S3.normal_subgroups()], [P != H for H in S3.normal_subgroups()]))
row('a generated group among the subgroups', lambda: (P in S3.subgroups(), S3.subgroup([(1,2,3)]) in S3.subgroups()))
# every method that gives a subgroup of G gives one that knows G; commutator() and intersection() give a group of their own
import copy, pickle
x = polygen(QQ)
def made(G):
    g = G.gens()[0]
    return [('center', [G.center()]), ('centralizer', [G.centralizer(g), G.centralizer(G)]),
            ('normalizer', [G.normalizer(G.subgroup([g])), G.normalizer(G)]),
            ('stabilizer', [G.stabilizer(1), G.stabilizer(2), G.stabilizer(1).stabilizer(2)]),
            ('set stabilizer', [G.stabilizer(s, action='OnSets') for s in ([], [1], [1,2], (1,2), list(G.domain()))]),
            ('derived_series', G.derived_series()), ('subgroups', G.subgroups()), ('normal_subgroups', G.normal_subgroups()),
            ('commutator', [G.commutator()]), ('intersection', [G.intersection(H) for H in (G, G.stabilizer(1), PermutationGroup([(1,2)]))])]
def related(G, H):
    K = G.subgroup(H.gens())
    return (K == H, H == K, K != H, len({K, H}), hasattr(H, 'ambient_group') and H.ambient_group() == G)
def copies(H):
    return all(y == H and H == y and str(y) == str(H) and hasattr(y, 'ambient_group') == hasattr(H, 'ambient_group')
               for y in [copy.copy(H)] + [pickle.loads(pickle.dumps(H, k)) for k in range(2, 6)])
places = [('S4', S4), ('a generated group', PermutationGroup([(1,2,3,4),(1,2)])), ('a subgroup', S4.subgroup([(1,2,3,4),(1,3)])), ('a set stabilizer', S4.stabilizer([1,2,3], action='OnSets')),
          ('PSL(2,5)', PSL(2,5)), ('PGL(2,3)', PGL(2,3)), ('PSL(3,2)', PSL(3,2)), ('a stabilizer in PSL(2,7)', PSL(2,7).stabilizer(3)), ('a Galois group', NumberField(x^3 - 2, 'a').galois_group())]
for name, G in places:
    for method, groups in made(G):
        row('%s of %s' % (method, name), lambda: (sorted(set(related(G, H) for H in groups)), all(copies(H) for H in groups)))
row('methods that agree', lambda: (all(S4.stabilizer(i) == S4.stabilizer([i], action='OnSets') and S4.stabilizer(i) in S4.subgroups() for i in (1,2,3,4)), all(H in S4.normal_subgroups() for H in S4.derived_series()), D4.center() == D4.derived_series()[1], D4.center() in D4.normal_subgroups()))
row('commutator() and the same subgroup', lambda: (S4.commutator() == S4.derived_series()[1], S4.derived_series()[1] == S4.commutator(), S4.commutator() in S4.normal_subgroups()))
row('intersection() and the same subgroup', lambda: (S4.stabilizer(1).intersection(S4.stabilizer(2)) == S4.stabilizer(1).stabilizer(2), S4.stabilizer(1).stabilizer(2) == S4.stabilizer(1).intersection(S4.stabilizer(2))))
row('a commutator of a subgroup prints', lambda: (S4.stabilizer(1).commutator(), S4.commutator().derived_series()[0].ambient_group() == S4.commutator()))
