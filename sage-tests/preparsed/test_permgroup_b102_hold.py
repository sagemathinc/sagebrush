# Generated from ../test_permgroup_b102_hold.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_9 = Integer(9); _sage_const_100001 = Integer(100001); _sage_const_20000 = Integer(20000)# Sage 10.10 oracle. Row numbers identify the review findings.
import sys
sys.tracebacklimit = _sage_const_0

def row(number, evaluate):
    try:
        print(number, evaluate())
    except Exception as error:
        print(number, type(error).__name__)

s2 = SymmetricGroup(_sage_const_2 )
s3 = SymmetricGroup(_sage_const_3 )
s4 = SymmetricGroup(_sage_const_4 )
turn = s3('(1,2,3)')
labelled = PermutationGroup([('a','b','c')], domain=['c','b','a'])

row('1a', lambda: s3('(0)'))
row('1b', lambda: s3('(4)'))
row('1c', lambda: (s3('(1)(2,3)'), s3([(_sage_const_4 ,)])))
row('2a', lambda: turn ** QQ(_sage_const_2 ))
row('2b', lambda: (turn ** ZZ(_sage_const_2 ), turn ** (-_sage_const_1 ), turn ** _sage_const_0 ))
row('3a', lambda: labelled.orbit('a'))
row('3b', lambda: PermutationGroup([('a','c'), ('a','b')], domain=['c','b','a'],
                                    canonicalize=False).orbit('a'))
row('4', lambda: s3.orbit((_sage_const_1 ,_sage_const_1 ,_sage_const_2 ), action='OnSets'))
row('5', lambda: s3.cayley_graph(side='twosided').edge_label(s3('(1,3)'), s3('(1,3,2)')))
row('6a', lambda: (s3.cosets(s3.stabilizer(_sage_const_1 )), s3.cosets(s3.stabilizer(_sage_const_1 ), side='left')))
dihedral = DihedralGroup(_sage_const_4 )
row('6b', lambda: dihedral.cosets(dihedral.stabilizer(_sage_const_1 ), side='left'))
row('7', lambda: (s2.centralizer(s4('(3,4)')).order(),
                  s2.centralizer(s4('(1,3)')).order(),
                  s2.centralizer(s3).order()))
row('8a', lambda: (list(s4.intersection(s2).domain()), list(s2.intersection(s4).domain())))
row('8b', lambda: (list(s4.intersection(s4.subgroup([(_sage_const_2 ,_sage_const_3 )])).domain()),
                   list(s4.intersection(s4.subgroup([])).domain())))
row('8c', lambda: (list(labelled.intersection(labelled).domain()),
                   labelled.intersection(labelled).order()))
row('9', lambda: sorted(len(c) for c in s3.conjugacy_classes()))
row('10a', lambda: MatrixGroup(matrix(ZZ, [[_sage_const_0 ,-_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]]),
                               matrix(QQ, [[-_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_1 ]])).order())
row('10b', lambda: (MatrixGroup(matrix(QQ, [[_sage_const_1 ]]), matrix(ZZ, [[_sage_const_2 ]])).is_finite(),
                    MatrixGroup(matrix(ZZ, [[_sage_const_0 ,-_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]]),
                                matrix(GF(_sage_const_3 ), [[-_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_1 ]])).order(),
                    MatrixGroup(matrix(GF(_sage_const_3 ), [[_sage_const_0 ,-_sage_const_1 ],[_sage_const_1 ,_sage_const_0 ]]),
                                matrix(GF(_sage_const_9 ), [[-_sage_const_1 ,_sage_const_0 ],[_sage_const_0 ,_sage_const_1 ]])).order()))
row('10c', lambda: MatrixGroup(matrix(QQ, [[_sage_const_1 ]]), matrix(GF(_sage_const_3 ), [[_sage_const_1 ]])).order())
row('11', lambda: MatrixGroup(identity_matrix(ZZ, _sage_const_0 )).order())
row('13', lambda: PermutationGroup([tuple(range(_sage_const_1 , _sage_const_100001 ))]).degree())
row('round2-4', lambda: PermutationGroup([(_sage_const_1 , _sage_const_2 , _sage_const_3 )] * _sage_const_20000 , domain=range(_sage_const_1 , _sage_const_4 )).degree())