# Generated from ../test_permgroup_intersection.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_12 = Integer(12); _sage_const_24 = Integer(24); _sage_const_20 = Integer(20); _sage_const_60 = Integer(60); _sage_const_61 = Integer(61); _sage_const_31 = Integer(31); _sage_const_30 = Integer(30); _sage_const_26 = Integer(26)# Sage 10.10's answers: each row names what it covers.
import sys
sys.tracebacklimit = _sage_const_0

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def as_sets(groups):
    return sorted(sorted(str(g) for g in group) for group in groups)

S2 = SymmetricGroup(_sage_const_2 ); S3 = SymmetricGroup(_sage_const_3 ); S4 = SymmetricGroup(_sage_const_4 ); D4 = DihedralGroup(_sage_const_4 )
def strings(group): return sorted(str(g) for g in group)
K = PermutationGroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ),(_sage_const_1 ,_sage_const_3 ),(_sage_const_5 ,_sage_const_6 ,_sage_const_7 ),(_sage_const_5 ,_sage_const_6 )])

row('with a contained group', lambda: (S4.intersection(S4), S4.intersection(S2)))
row('order with A3', lambda: S3.stabilizer(_sage_const_1 ).intersection(AlternatingGroup(_sage_const_3 )).order())
row('domain with S2', lambda: (list(S4.intersection(S2).domain()), list(S2.intersection(S4).domain())))
row('domain ends at the last point moved', lambda: (list(S4.intersection(S4.subgroup([(_sage_const_2 ,_sage_const_3 )])).domain()), list(S4.intersection(S4.subgroup([])).domain())))
row('of A4 and D4', lambda: strings(AlternatingGroup(_sage_const_4 ).intersection(D4)))
row('of A5 and S4', lambda: strings(AlternatingGroup(_sage_const_5 ).intersection(S4)) == strings(AlternatingGroup(_sage_const_4 )))
row('of PSL(2,7) and D8', lambda: strings(PSL(_sage_const_2 ,_sage_const_7 ).intersection(DihedralGroup(_sage_const_8 ))))
row('of M9 and a group of order 27', lambda: MathieuGroup(_sage_const_9 ).intersection(PermutationGroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ),(_sage_const_4 ,_sage_const_5 ,_sage_const_6 ),(_sage_const_7 ,_sage_const_8 ,_sage_const_9 ),[(_sage_const_1 ,_sage_const_4 ,_sage_const_7 ),(_sage_const_2 ,_sage_const_5 ,_sage_const_8 ),(_sage_const_3 ,_sage_const_6 ,_sage_const_9 )]])).order())
row('of intransitive groups', lambda: strings(K.intersection(PermutationGroup([[(_sage_const_1 ,_sage_const_3 ),(_sage_const_5 ,_sage_const_6 )],[(_sage_const_2 ,_sage_const_4 ),(_sage_const_6 ,_sage_const_7 )],(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 )]))))
row('of disjoint transpositions', lambda: PermutationGroup([(_sage_const_1 ,_sage_const_2 ),(_sage_const_3 ,_sage_const_4 )]).intersection(PermutationGroup([(_sage_const_2 ,_sage_const_3 )])))
row('of S12 and M12', lambda: SymmetricGroup(_sage_const_12 ).intersection(MathieuGroup(_sage_const_12 )) == MathieuGroup(_sage_const_12 ))
row('of M24 and S20', lambda: MathieuGroup(_sage_const_24 ).intersection(SymmetricGroup(_sage_const_20 )).order())
row('of degree 0', lambda: (SymmetricGroup(_sage_const_0 ).intersection(S3).order(), list(SymmetricGroup(_sage_const_0 ).intersection(S3).domain())))
row('with an integer', lambda: S4.intersection(_sage_const_5 ))
row('with an element', lambda: S4.intersection(S4('(1,2)')))

def on(points): return [tuple(points), tuple(points[:_sage_const_2 ])]
W = PermutationGroup([(_sage_const_1 ,_sage_const_2 ), [tuple(range(_sage_const_1 ,_sage_const_60 ,_sage_const_2 )), tuple(range(_sage_const_2 ,_sage_const_61 ,_sage_const_2 ))], [(_sage_const_1 ,_sage_const_3 ),(_sage_const_2 ,_sage_const_4 )]])
row('of S30 x S30 and Sym(odds) x Sym(evens)', lambda: PermutationGroup(on(range(_sage_const_1 ,_sage_const_31 )) + on(range(_sage_const_31 ,_sage_const_61 ))).intersection(PermutationGroup(on(range(_sage_const_1 ,_sage_const_60 ,_sage_const_2 )) + on(range(_sage_const_2 ,_sage_const_61 ,_sage_const_2 )))).order())
row('of S2 wr S30 and S30 wr S2', lambda: W.intersection(PermutationGroup(on(range(_sage_const_1 ,_sage_const_31 )) + [[(i, i+_sage_const_30 ) for i in range(_sage_const_1 ,_sage_const_31 )]])).order())
row('of S2 wr S30 and S25 x S35', lambda: W.intersection(PermutationGroup(on(range(_sage_const_1 ,_sage_const_26 )) + on(range(_sage_const_26 ,_sage_const_61 )))).order())
swap = PermutationGroupElement('(1,2)')
row('of M24 and its conjugate by (1,2)', lambda: MathieuGroup(_sage_const_24 ).intersection(PermutationGroup([swap*g*swap for g in MathieuGroup(_sage_const_24 ).gens()])).order())
P = PermutationGroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )]); H = SymmetricGroup(_sage_const_3 ).subgroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )])
row('an intersection compared with its groups', lambda: (P.intersection(H) == P, P == P.intersection(H), H == P.intersection(H), P.intersection(H) == H, H.intersection(P) == P.intersection(H)))
