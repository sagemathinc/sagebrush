# Generated from ../test_permgroup_actions.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_2p0 = RealNumber('2.0'); _sage_const_5 = Integer(5); _sage_const_24 = Integer(24); _sage_const_9 = Integer(9); _sage_const_2p5 = RealNumber('2.5'); _sage_const_7 = Integer(7); _sage_const_6 = Integer(6); _sage_const_8 = Integer(8); _sage_const_12 = Integer(12); _sage_const_10 = Integer(10); _sage_const_20 = Integer(20); _sage_const_11 = Integer(11); _sage_const_30 = Integer(30); _sage_const_21 = Integer(21); _sage_const_60 = Integer(60); _sage_const_31 = Integer(31); _sage_const_61 = Integer(61); _sage_const_32 = Integer(32); _sage_const_36 = Integer(36); _sage_const_51 = Integer(51)# Sage 10.10's answers: each row names what it covers.
import sys
sys.tracebacklimit = _sage_const_0 

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def as_sets(groups):
    return sorted(sorted(str(g) for g in group) for group in groups)

S2 = SymmetricGroup(_sage_const_2 ); S3 = SymmetricGroup(_sage_const_3 ); S4 = SymmetricGroup(_sage_const_4 )
def strings(group): return sorted(str(g) for g in group)

row('orbit of a tuple in S2', lambda: S2.orbit((_sage_const_1 ,_sage_const_2 ), action='OnTuples'))
row('orbit of a tuple in S4', lambda: S4.orbit((_sage_const_3 ,_sage_const_1 ), action='OnTuples'))
row('orbit of a tuple with a repeated point', lambda: S3.orbit((_sage_const_1 ,_sage_const_1 ), action='OnTuples'))
row('orbit of a tuple with 2.0', lambda: S3.orbit((_sage_const_1 ,_sage_const_2p0 ), action='OnTuples'))
row('orbit of a set in S3', lambda: S3.orbit((_sage_const_1 ,_sage_const_2 ), action='OnSets'))
row('orbit of a set in S4', lambda: S4.orbit((_sage_const_3 ,_sage_const_1 ), action='OnSets'))
row('orbit of a Set', lambda: S3.orbit(Set([_sage_const_1 ,_sage_const_2 ]), action='OnSets'))
row('orbit of a frozenset', lambda: S3.orbit(frozenset([_sage_const_1 ,_sage_const_2 ]), action='OnSets'))
row('orbit of a set in C5', lambda: PermutationGroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ,_sage_const_5 )]).orbit((_sage_const_1 ,_sage_const_3 ), action='OnSets'))
row('orbit of a set in PSL(2,5)', lambda: PSL(_sage_const_2 ,_sage_const_5 ).orbit((_sage_const_1 ,_sage_const_2 ), action='OnSets'))
row('orbit of a set in M24, as a set', lambda: len(set(MathieuGroup(_sage_const_24 ).orbit((_sage_const_1 ,_sage_const_2 ,_sage_const_3 ), action='OnSets'))))
row('orbit of a tuple in D4, as a set', lambda: sorted(DihedralGroup(_sage_const_4 ).orbit((_sage_const_1 ,_sage_const_3 ), action='OnTuples')))
row('orbit of the empty tuple and set', lambda: (S3.orbit((), action='OnTuples'), S3.orbit((), action='OnSets')))
row('orbit on points by name', lambda: S3.orbit(_sage_const_1 , action='OnPoints'))
row('orbit of a set with a repeated point', lambda: S3.orbit((_sage_const_1 ,_sage_const_1 ,_sage_const_2 ), action='OnSets'))
row('orbit of a list', lambda: S2.orbit([_sage_const_1 ,_sage_const_2 ], action='OnTuples'))
row('orbit of a set literal', lambda: S3.orbit({_sage_const_1 ,_sage_const_2 }, action='OnSets'))
row('orbit of a point as a tuple', lambda: S3.orbit(_sage_const_1 , action='OnTuples'))
row('orbit of a point outside', lambda: (S3.orbit((_sage_const_1 ,_sage_const_9 ), action='OnTuples')))
row('orbit of a set outside', lambda: (S3.orbit((_sage_const_1 ,_sage_const_9 ), action='OnSets')))
row('orbit of 2.5', lambda: S3.orbit((_sage_const_1 ,_sage_const_2p5 ), action='OnTuples'))
row('orbit of a nested tuple', lambda: S3.orbit((_sage_const_1 ,(_sage_const_2 ,_sage_const_3 )), action='OnTuples'))
row('orbit under an unknown action', lambda: S4.orbit(_sage_const_1 , action='OnRight'))
row('stabilizer of a set in S2 and S3', lambda: (S2.stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets').order(), S3.stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets').order()))
row('stabilizer of a set in S4', lambda: strings(S4.stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets')))
row('stabilizer of three points in S4', lambda: strings(S4.stabilizer([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ], action='OnSets')))
row('stabilizer of a set in PSL(2,7)', lambda: strings(PSL(_sage_const_2 ,_sage_const_7 ).stabilizer([_sage_const_1 ,_sage_const_2 ], action='OnSets')))
row('stabilizers of sets in M24', lambda: [MathieuGroup(_sage_const_24 ).stabilizer(s, action='OnSets').order() for s in ([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ], [_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ,_sage_const_5 ,_sage_const_6 ,_sage_const_7 ,_sage_const_8 ])])
row('stabilizers of sets in M12', lambda: [MathieuGroup(_sage_const_12 ).stabilizer(s, action='OnSets').order() for s in ([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ], [_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ,_sage_const_5 ,_sage_const_6 ], range(_sage_const_1 ,_sage_const_10 ))])
row('stabilizer of ten points in S20', lambda: SymmetricGroup(_sage_const_20 ).stabilizer(range(_sage_const_1 ,_sage_const_11 ), action='OnSets').order())
row('stabilizers of sets in D30', lambda: [DihedralGroup(_sage_const_30 ).stabilizer(s, action='OnSets').order() for s in ([_sage_const_1 ,_sage_const_3 ,_sage_const_7 ,_sage_const_20 ], [_sage_const_1 ,_sage_const_11 ,_sage_const_21 ])])
row('stabilizer of four points in PGL(2,7)', lambda: PGL(_sage_const_2 ,_sage_const_7 ).stabilizer([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ], action='OnSets').order())
row('stabilizer of all points and of none', lambda: (S4.stabilizer([_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ], action='OnSets') == S4, S4.stabilizer((), action='OnSets') == S4))
row('stabilizer of a set literal', lambda: S4.stabilizer({_sage_const_1 ,_sage_const_2 }, action='OnSets').order())
row('stabilizer of a set with a repeated point', lambda: S4.stabilizer([_sage_const_1 ,_sage_const_1 ], action='OnSets'))
row('stabilizer of a set outside', lambda: S4.stabilizer((_sage_const_1 ,_sage_const_9 ), action='OnSets'))
row('stabilizer of a set with a letter', lambda: S4.stabilizer([_sage_const_1 ,'a'], action='OnSets'))
row('stabilizer of a point as a set', lambda: S4.stabilizer(_sage_const_1 , action='OnSets'))
row('stabilizer of a tuple', lambda: S4.stabilizer((_sage_const_1 ,_sage_const_2 ), action='OnTuples'))
row('stabilizer under an unknown action', lambda: S4.stabilizer(_sage_const_1 , action='Foo'))

row('stabilizer of thirty points in S60 and A60', lambda: (SymmetricGroup(_sage_const_60 ).stabilizer(range(_sage_const_1 ,_sage_const_60 ,_sage_const_2 ), action='OnSets').order(), AlternatingGroup(_sage_const_60 ).stabilizer(range(_sage_const_1 ,_sage_const_31 ), action='OnSets').order()))
row('stabilizer of thirty points in S2 wr S30', lambda: PermutationGroup([(_sage_const_1 ,_sage_const_2 ), [tuple(range(_sage_const_1 ,_sage_const_60 ,_sage_const_2 )), tuple(range(_sage_const_2 ,_sage_const_61 ,_sage_const_2 ))], [(_sage_const_1 ,_sage_const_3 ),(_sage_const_2 ,_sage_const_4 )]]).stabilizer(range(_sage_const_1 ,_sage_const_31 ), action='OnSets').order())
row('stabilizer in S30 acting twice', lambda: PermutationGroup([[tuple(range(_sage_const_1 ,_sage_const_31 )), tuple(range(_sage_const_31 ,_sage_const_61 ))], [(_sage_const_1 ,_sage_const_2 ),(_sage_const_31 ,_sage_const_32 )]]).stabilizer(list(range(_sage_const_1 ,_sage_const_11 )) + list(range(_sage_const_36 ,_sage_const_51 )), action='OnSets').order())
row('a repeated point under S1', lambda: (SymmetricGroup(_sage_const_1 ).orbit((_sage_const_1 ,_sage_const_1 ), action='OnSets'), SymmetricGroup(_sage_const_1 ).stabilizer([_sage_const_1 ,_sage_const_1 ], action='OnSets').order()))
row('a repeated point under A2', lambda: (AlternatingGroup(_sage_const_2 ).orbit((_sage_const_1 ,_sage_const_1 ,_sage_const_2 ), action='OnSets'), AlternatingGroup(_sage_const_2 ).stabilizer([_sage_const_2 ,_sage_const_2 ], action='OnSets').order()))
row('a repeated point under a trivial subgroup', lambda: (S3.subgroup([]).orbit((_sage_const_3 ,_sage_const_1 ,_sage_const_3 ), action='OnSets'), S3.subgroup([]).stabilizer([_sage_const_2 ,_sage_const_2 ], action='OnSets').order()))
row('a repeated point under a trivial stabilizer', lambda: S2.stabilizer(_sage_const_1 ).orbit((_sage_const_1 ,_sage_const_1 ), action='OnSets'))
row('a repeated point under a trivial intersection', lambda: CyclicPermutationGroup(_sage_const_3 ).intersection(PermutationGroup([(_sage_const_1 ,_sage_const_2 )])).orbit((_sage_const_1 ,_sage_const_1 ), action='OnSets'))
row('a repeated point under a trivial commutator', lambda: [(H.orbit((_sage_const_1 ,_sage_const_1 ), action='OnSets'), H.stabilizer([_sage_const_1 ,_sage_const_1 ], action='OnSets').order()) for H in (S2.commutator(), CyclicPermutationGroup(_sage_const_5 ).commutator(), S3.subgroup([(_sage_const_1 ,_sage_const_2 ,_sage_const_3 )]).commutator())])
row('a repeated point under a commutator that is not trivial', lambda: S3.commutator().orbit((_sage_const_1 ,_sage_const_1 ), action='OnSets'))
row('a repeated point under C1', lambda: CyclicPermutationGroup(_sage_const_1 ).orbit((_sage_const_1 ,_sage_const_1 ), action='OnSets'))
row('a repeated point under a group made from no generators', lambda: PermutationGroup([]).orbit((_sage_const_1 ,_sage_const_1 ), action='OnSets'))
row('a repeated point under a group made from the identity', lambda: PermutationGroup([()]).stabilizer([_sage_const_1 ,_sage_const_1 ], action='OnSets'))
row('a repeated point in S2', lambda: S2.orbit((_sage_const_1 ,_sage_const_1 ), action='OnSets'))
row('a repeated point in M11', lambda: MathieuGroup(_sage_const_11 ).orbit((_sage_const_1 ,_sage_const_2 ,_sage_const_2 ), action='OnSets'))
row('a repeated point outside', lambda: SymmetricGroup(_sage_const_1 ).orbit((_sage_const_2 ,_sage_const_2 ), action='OnSets'))
import copy, pickle
def repeated(G):
    try:
        return (G.orbit((_sage_const_1 ,_sage_const_1 ), action='OnSets'), G.stabilizer([_sage_const_1 ,_sage_const_1 ], action='OnSets').order())
    except Exception as error:
        return type(error).__name__
def unpickled(G): return repeated(pickle.loads(pickle.dumps(G)))
row('a repeated point under pickled named groups', lambda: [unpickled(G) for G in (SymmetricGroup(_sage_const_1 ), AlternatingGroup(_sage_const_2 ), CyclicPermutationGroup(_sage_const_1 ), S2)])
row('a repeated point under pickled groups with generators', lambda: [unpickled(G) for G in (PermutationGroup([]), PermutationGroup([()]), S3.subgroup([S3.one()]), PermutationGroup([(_sage_const_1 ,_sage_const_2 )]))])
row('a repeated point under copied groups', lambda: [repeated(copy.copy(G)) for G in (S3.subgroup([]), S2.stabilizer(_sage_const_1 ), CyclicPermutationGroup(_sage_const_3 ).intersection(PermutationGroup([(_sage_const_1 ,_sage_const_2 )])), SymmetricGroup(_sage_const_1 ), PermutationGroup([]), S2)])