# Generated from ../test_permgroup_cosets.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_11 = Integer(11); _sage_const_7 = Integer(7); _sage_const_6 = Integer(6)# Sage 10.10's answers: each row names what it covers.
import sys
sys.tracebacklimit = _sage_const_0 

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def as_sets(groups):
    return sorted(sorted(str(g) for g in group) for group in groups)

S3 = SymmetricGroup(_sage_const_3 ); S4 = SymmetricGroup(_sage_const_4 ); D4 = DihedralGroup(_sage_const_4 ); A4 = AlternatingGroup(_sage_const_4 )
H = S3.stabilizer(_sage_const_1 )

row('right cosets in S3', lambda: S3.cosets(H))
row('left cosets in S3', lambda: S3.cosets(H, side='left'))
row('side by position', lambda: S3.cosets(H, 'left'))
row('left cosets in D4', lambda: D4.cosets(D4.stabilizer(_sage_const_1 ), side='left'))
row('right cosets of a 3-cycle in S4', lambda: S4.cosets(S4.subgroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )])))
row('right cosets of D4 in S4', lambda: S4.cosets(D4))
row('left cosets of D4 in S4', lambda: S4.cosets(D4, side='left'))
row('left cosets in A4', lambda: A4.cosets(A4.stabilizer(_sage_const_2 ), side='left'))
row('right cosets of A4 in A5', lambda: AlternatingGroup(_sage_const_5 ).cosets(A4))
row("left cosets of a smaller degree's product", lambda: SymmetricGroup(_sage_const_5 ).cosets(SymmetricGroup(_sage_const_5 ).subgroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ),(_sage_const_4 ,_sage_const_5 )]), side='left'))
row('left cosets in PSL(2,5)', lambda: PSL(_sage_const_2 ,_sage_const_5 ).cosets(PSL(_sage_const_2 ,_sage_const_5 ).stabilizer(_sage_const_1 ), side='left')[_sage_const_2 :_sage_const_4 ])
row('a coset of M11', lambda: MathieuGroup(_sage_const_11 ).cosets(MathieuGroup(_sage_const_11 ).stabilizer(_sage_const_3 ))[_sage_const_5 ][:_sage_const_7 ])
row('the group itself', lambda: S3.cosets(S3))
row('the trivial group', lambda: SymmetricGroup(_sage_const_1 ).cosets(SymmetricGroup(_sage_const_1 )))
row("a representative's parent", lambda: S3.cosets(H)[_sage_const_1 ][_sage_const_0 ].parent())
row('number of cosets', lambda: len(SymmetricGroup(_sage_const_6 ).cosets(SymmetricGroup(_sage_const_6 ).stabilizer(_sage_const_1 ))))
row('unknown side', lambda: S3.cosets(H, side='middle'))
row('not a subgroup', lambda: SymmetricGroup(_sage_const_2 ).cosets(S3))
row('an element', lambda: S3.cosets(S3('(1,2)')))
row('a list', lambda: S3.cosets([S3.one()]))

