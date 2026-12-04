# Sage 10.10 oracle. Row numbers identify the review findings.
import sys
sys.tracebacklimit = 0

def row(number, evaluate):
    try:
        print(number, evaluate())
    except Exception as error:
        print(number, type(error).__name__)

s2 = SymmetricGroup(2)
s3 = SymmetricGroup(3)
s4 = SymmetricGroup(4)
turn = s3('(1,2,3)')
labelled = PermutationGroup([('a','b','c')], domain=['c','b','a'])

row('1a', lambda: s3('(0)'))
row('1b', lambda: s3('(4)'))
row('1c', lambda: (s3('(1)(2,3)'), s3([(4,)])))
row('2a', lambda: turn ** QQ(2))
row('2b', lambda: (turn ** ZZ(2), turn ** (-1), turn ** 0))
row('3a', lambda: labelled.orbit('a'))
row('3b', lambda: PermutationGroup([('a','c'), ('a','b')], domain=['c','b','a'],
                                    canonicalize=False).orbit('a'))
row('4', lambda: s3.orbit((1,1,2), action='OnSets'))
row('5', lambda: s3.cayley_graph(side='twosided').edge_label(s3('(1,3)'), s3('(1,3,2)')))
row('6a', lambda: (s3.cosets(s3.stabilizer(1)), s3.cosets(s3.stabilizer(1), side='left')))
dihedral = DihedralGroup(4)
row('6b', lambda: dihedral.cosets(dihedral.stabilizer(1), side='left'))
row('7', lambda: (s2.centralizer(s4('(3,4)')).order(),
                  s2.centralizer(s4('(1,3)')).order(),
                  s2.centralizer(s3).order()))
row('8a', lambda: (list(s4.intersection(s2).domain()), list(s2.intersection(s4).domain())))
row('8b', lambda: (list(s4.intersection(s4.subgroup([(2,3)])).domain()),
                   list(s4.intersection(s4.subgroup([])).domain())))
row('8c', lambda: (list(labelled.intersection(labelled).domain()),
                   labelled.intersection(labelled).order()))
row('9', lambda: sorted(len(c) for c in s3.conjugacy_classes()))
row('10a', lambda: MatrixGroup(matrix(ZZ, [[0,-1],[1,0]]),
                               matrix(QQ, [[-1,0],[0,1]])).order())
row('10b', lambda: (MatrixGroup(matrix(QQ, [[1]]), matrix(ZZ, [[2]])).is_finite(),
                    MatrixGroup(matrix(ZZ, [[0,-1],[1,0]]),
                                matrix(GF(3), [[-1,0],[0,1]])).order(),
                    MatrixGroup(matrix(GF(3), [[0,-1],[1,0]]),
                                matrix(GF(9), [[-1,0],[0,1]])).order()))
row('10c', lambda: MatrixGroup(matrix(QQ, [[1]]), matrix(GF(3), [[1]])).order())
row('11', lambda: MatrixGroup(identity_matrix(ZZ, 0)).order())
row('13', lambda: PermutationGroup([tuple(range(1, 100001))]).degree())
row('round2-4', lambda: PermutationGroup([(1, 2, 3)] * 20000, domain=range(1, 4)).degree())
