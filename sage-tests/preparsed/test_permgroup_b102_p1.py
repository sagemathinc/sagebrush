# Generated from ../test_permgroup_b102_p1.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7)# Sage 10.10 oracle. The row numbers identify the audit findings.
import sys
sys.tracebacklimit = _sage_const_0

def row(number, evaluate):
    try:
        print(number, evaluate())
    except Exception as error:
        print(number, type(error).__name__)

def swap(a, b):
    return PermutationGroupElement([(a, b)])

small = SymmetricGroup(_sage_const_2 )
large = SymmetricGroup(_sage_const_3 )
x = small('(1,2)')
narrow = PermutationGroup([(_sage_const_1 ,_sage_const_2 )], domain=[_sage_const_1 ,_sage_const_2 ])
wide = PermutationGroup([(_sage_const_1 ,_sage_const_2 )], domain=[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ])

row(_sage_const_1 , lambda: (swap(_sage_const_1 ,_sage_const_2 ) in KleinFourGroup(), swap(_sage_const_3 ,_sage_const_4 ) in KleinFourGroup(),
                swap(_sage_const_1 ,_sage_const_3 ) in KleinFourGroup(), KleinFourGroup().order()))
row(_sage_const_2 , lambda: (PermutationGroupElement('(1,2,3,4)') in TransitiveGroup(_sage_const_4 ,_sage_const_1 ),
                swap(_sage_const_1 ,_sage_const_2 ) in TransitiveGroup(_sage_const_4 ,_sage_const_1 ), TransitiveGroup(_sage_const_4 ,_sage_const_1 ).order()))
row(_sage_const_3 , lambda: (PermutationGroup([], domain=[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]).blocks_all(),
                wide.blocks_all(representatives=False)))
row(_sage_const_4 , lambda: (narrow == wide, wide == narrow, narrow == PermutationGroup([(_sage_const_2 ,_sage_const_3 )]),
                hash(narrow) == hash(wide)))
row(_sage_const_5 , lambda: ((x * large.one()).parent().degree(), (large.one() * x).parent().degree(),
                (x / large.one()).parent().degree(), (x / x).parent().degree(),
                (x * AlternatingGroup(_sage_const_3 ).one()).parent().order()))
row(_sage_const_6 , lambda: (PermutationGroup([]).degree(), PermutationGroup([()]).degree(),
                PermutationGroup([], domain=[]).degree()))
row(_sage_const_7 , lambda: (x == [_sage_const_2 ,_sage_const_1 ], x == (_sage_const_1 ,_sage_const_2 ), x == '(1,2)', x == large('(1,2)'),
                x != large('(2,3)')))