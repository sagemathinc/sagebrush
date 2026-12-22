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

