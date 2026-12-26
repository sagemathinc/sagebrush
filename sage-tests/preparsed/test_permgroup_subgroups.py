# Generated from ../test_permgroup_subgroups.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_12 = Integer(12); _sage_const_7 = Integer(7); _sage_const_9 = Integer(9); _sage_const_10 = Integer(10); _sage_const_8 = Integer(8); _sage_const_20 = Integer(20); _sage_const_24 = Integer(24)# Sage 10.10's answers: each row names what it covers.
import sys
sys.tracebacklimit = _sage_const_0 

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def as_sets(groups):
    return sorted(sorted(str(g) for g in group) for group in groups)

S3 = SymmetricGroup(_sage_const_3 ); S4 = SymmetricGroup(_sage_const_4 ); D4 = DihedralGroup(_sage_const_4 )
def orders(groups): return sorted(H.order() for H in groups)

row('subgroups of S3', lambda: as_sets(S3.subgroups()))
row('subgroups of S4', lambda: as_sets(S4.subgroups()))
row('subgroups of D4', lambda: as_sets(D4.subgroups()))
row('orders of the subgroups of S2 and C4', lambda: (orders(SymmetricGroup(_sage_const_2 ).subgroups()), orders(CyclicPermutationGroup(_sage_const_4 ).subgroups())))
row('orders of the subgroups of C2^3', lambda: orders(PermutationGroup([(_sage_const_1 ,_sage_const_2 ),(_sage_const_3 ,_sage_const_4 ),(_sage_const_5 ,_sage_const_6 )]).subgroups()))
row('orders of the subgroups of A5', lambda: orders(AlternatingGroup(_sage_const_5 ).subgroups()))
row('numbers of subgroups', lambda: [len(G.subgroups()) for G in (SymmetricGroup(_sage_const_5 ), DihedralGroup(_sage_const_12 ), PSL(_sage_const_2 ,_sage_const_7 ), MathieuGroup(_sage_const_9 ), MathieuGroup(_sage_const_10 ), AlternatingGroup(_sage_const_6 ), SymmetricGroup(_sage_const_6 ))])
row('subgroups of the trivial group', lambda: (orders(SymmetricGroup(_sage_const_1 ).subgroups()), orders(SymmetricGroup(_sage_const_0 ).subgroups())))
row('normal subgroups of S4', lambda: as_sets(S4.normal_subgroups()))
row('normal subgroups of D4', lambda: as_sets(D4.normal_subgroups()))
row('orders of normal subgroups', lambda: [orders(G.normal_subgroups()) for G in (S3, SymmetricGroup(_sage_const_5 ), MathieuGroup(_sage_const_9 ), MathieuGroup(_sage_const_10 ), PSL(_sage_const_2 ,_sage_const_3 ), DihedralGroup(_sage_const_6 ), DihedralGroup(_sage_const_8 ), PGL(_sage_const_2 ,_sage_const_7 ), CyclicPermutationGroup(_sage_const_12 ), SymmetricGroup(_sage_const_8 ))])
row('orders of the normal subgroups of large groups', lambda: [orders(G.normal_subgroups()) for G in (SymmetricGroup(_sage_const_10 ), AlternatingGroup(_sage_const_20 ), MathieuGroup(_sage_const_24 ))])
row('orders of the normal subgroups of D4 x S3', lambda: orders(PermutationGroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ),(_sage_const_1 ,_sage_const_3 ),(_sage_const_5 ,_sage_const_6 ,_sage_const_7 ),(_sage_const_5 ,_sage_const_6 )]).normal_subgroups()))
row('normal subgroups, the largest first', lambda: [H.order() for H in S4.normal_subgroups()])
row('a set stabilizer prints as a subgroup', lambda: S3.stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets'))
row('the ambient group of a set stabilizer', lambda: S3.stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets').ambient_group())
row('a set stabilizer that is the whole group', lambda: S3.stabilizer([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ], action='OnSets'))
row('a trivial set stabilizer', lambda: QuaternionGroup().stabilizer([_sage_const_1 ], action='OnSets'))
row('subgroups of the trivial group print', lambda: (SymmetricGroup(_sage_const_1 ).subgroups(), SymmetricGroup(_sage_const_1 ).normal_subgroups()))
row('normal subgroups of C3 print', lambda: CyclicPermutationGroup(_sage_const_3 ).normal_subgroups())
row('ambient groups of normal subgroups', lambda: [H.ambient_group() for H in S4.normal_subgroups()])
row('a subgroup of a set stabilizer', lambda: S4.stabilizer([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ], action='OnSets').subgroup(['(1,2)']).ambient_group() == S4.stabilizer([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ], action='OnSets'))
row('an intersection has no ambient group', lambda: (CyclicPermutationGroup(_sage_const_3 ).intersection(S3), hasattr(CyclicPermutationGroup(_sage_const_3 ).intersection(S3), 'ambient_group')))
row('subgroups equal to named groups', lambda: (S4.normal_subgroups()[_sage_const_0 ] == S4, S4 == S4.normal_subgroups()[_sage_const_0 ], S4.normal_subgroups()[_sage_const_1 ] == AlternatingGroup(_sage_const_4 ), AlternatingGroup(_sage_const_4 ) == S4.normal_subgroups()[_sage_const_1 ]))
row('normal subgroups of A4 are not those of S4', lambda: any(H == K for H in AlternatingGroup(_sage_const_4 ).normal_subgroups() for K in S4.normal_subgroups()))
row('a set stabilizer among the subgroups', lambda: S4.stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets') in S4.subgroups())
row('subgroups of the quaternion group', lambda: (orders(QuaternionGroup().subgroups()), orders(QuaternionGroup().normal_subgroups())))
W = S3.stabilizer([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ], action='OnSets'); R = PermutationGroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ),(_sage_const_1 ,_sage_const_2 )]); P = PermutationGroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )])
row('the whole group as a set stabilizer, on the left', lambda: [W == G for G in (W, S3, R, P, S3.subgroup(S3.gens()), R.subgroup(R.gens()), DihedralGroup(_sage_const_3 ))])
row('the whole group as a set stabilizer, on the right', lambda: [G == W for G in (W, S3, R, P, S3.subgroup(S3.gens()), R.subgroup(R.gens()), DihedralGroup(_sage_const_3 ))])
row('a generated group and normal subgroups', lambda: ([P == H for H in S3.normal_subgroups()], [H == P for H in S3.normal_subgroups()], [P != H for H in S3.normal_subgroups()]))
row('a generated group among the subgroups', lambda: (P in S3.subgroups(), S3.subgroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )]) in S3.subgroups()))
# every method that gives a subgroup of G gives one that knows G; commutator() and intersection() give a group of their own
import copy, pickle
x = polygen(QQ)
def made(G):
    g = G.gens()[_sage_const_0 ]
    return [('center', [G.center()]), ('centralizer', [G.centralizer(g), G.centralizer(G)]),
            ('normalizer', [G.normalizer(G.subgroup([g])), G.normalizer(G)]),
            ('stabilizer', [G.stabilizer(_sage_const_1 ), G.stabilizer(_sage_const_2 ), G.stabilizer(_sage_const_1 ).stabilizer(_sage_const_2 )]),
            ('set stabilizer', [G.stabilizer(s, action='OnSets') for s in ([], [_sage_const_1 ], [_sage_const_1 ,_sage_const_2 ], (_sage_const_1 ,_sage_const_2 ), list(G.domain()))]),
            ('derived_series', G.derived_series()), ('subgroups', G.subgroups()), ('normal_subgroups', G.normal_subgroups()),
            ('commutator', [G.commutator()]), ('intersection', [G.intersection(H) for H in (G, G.stabilizer(_sage_const_1 ), PermutationGroup([(_sage_const_1 ,_sage_const_2 )]))])]
def related(G, H):
    K = G.subgroup(H.gens())
    return (K == H, H == K, K != H, len({K, H}), hasattr(H, 'ambient_group') and H.ambient_group() == G)
def copies(H):
    return all(y == H and H == y and str(y) == str(H) and hasattr(y, 'ambient_group') == hasattr(H, 'ambient_group')
               for y in [copy.copy(H)] + [pickle.loads(pickle.dumps(H, k)) for k in range(_sage_const_2 , _sage_const_6 )])
places = [('S4', S4), ('a generated group', PermutationGroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ),(_sage_const_1 ,_sage_const_2 )])), ('a subgroup', S4.subgroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ),(_sage_const_1 ,_sage_const_3 )])), ('a set stabilizer', S4.stabilizer([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ], action='OnSets')),
          ('PSL(2,5)', PSL(_sage_const_2 ,_sage_const_5 )), ('PGL(2,3)', PGL(_sage_const_2 ,_sage_const_3 )), ('PSL(3,2)', PSL(_sage_const_3 ,_sage_const_2 )), ('a stabilizer in PSL(2,7)', PSL(_sage_const_2 ,_sage_const_7 ).stabilizer(_sage_const_3 )), ('a Galois group', NumberField(x**_sage_const_3  - _sage_const_2 , 'a').galois_group())]
for name, G in places:
    for method, groups in made(G):
        row('%s of %s' % (method, name), lambda: (sorted(set(related(G, H) for H in groups)), all(copies(H) for H in groups)))
row('methods that agree', lambda: (all(S4.stabilizer(i) == S4.stabilizer([i], action='OnSets') and S4.stabilizer(i) in S4.subgroups() for i in (_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 )), all(H in S4.normal_subgroups() for H in S4.derived_series()), D4.center() == D4.derived_series()[_sage_const_1 ], D4.center() in D4.normal_subgroups()))
row('commutator() and the same subgroup', lambda: (S4.commutator() == S4.derived_series()[_sage_const_1 ], S4.derived_series()[_sage_const_1 ] == S4.commutator(), S4.commutator() in S4.normal_subgroups()))
row('intersection() and the same subgroup', lambda: (S4.stabilizer(_sage_const_1 ).intersection(S4.stabilizer(_sage_const_2 )) == S4.stabilizer(_sage_const_1 ).stabilizer(_sage_const_2 ), S4.stabilizer(_sage_const_1 ).stabilizer(_sage_const_2 ) == S4.stabilizer(_sage_const_1 ).intersection(S4.stabilizer(_sage_const_2 ))))
row('a commutator of a subgroup prints', lambda: (S4.stabilizer(_sage_const_1 ).commutator(), S4.commutator().derived_series()[_sage_const_0 ].ambient_group() == S4.commutator()))