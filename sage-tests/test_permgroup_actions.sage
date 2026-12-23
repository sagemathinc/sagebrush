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

S2 = SymmetricGroup(2); S3 = SymmetricGroup(3); S4 = SymmetricGroup(4)
def strings(group): return sorted(str(g) for g in group)

row('orbit of a tuple in S2', lambda: S2.orbit((1,2), action='OnTuples'))
row('orbit of a tuple in S4', lambda: S4.orbit((3,1), action='OnTuples'))
row('orbit of a tuple with a repeated point', lambda: S3.orbit((1,1), action='OnTuples'))
row('orbit of a tuple with 2.0', lambda: S3.orbit((1,2.0), action='OnTuples'))
row('orbit of a set in S3', lambda: S3.orbit((1,2), action='OnSets'))
row('orbit of a set in S4', lambda: S4.orbit((3,1), action='OnSets'))
row('orbit of a Set', lambda: S3.orbit(Set([1,2]), action='OnSets'))
row('orbit of a frozenset', lambda: S3.orbit(frozenset([1,2]), action='OnSets'))
row('orbit of a set in C5', lambda: PermutationGroup([(1,2,3,4,5)]).orbit((1,3), action='OnSets'))
row('orbit of a set in PSL(2,5)', lambda: PSL(2,5).orbit((1,2), action='OnSets'))
row('orbit of a set in M24, as a set', lambda: len(set(MathieuGroup(24).orbit((1,2,3), action='OnSets'))))
row('orbit of a tuple in D4, as a set', lambda: sorted(DihedralGroup(4).orbit((1,3), action='OnTuples')))
row('orbit of the empty tuple and set', lambda: (S3.orbit((), action='OnTuples'), S3.orbit((), action='OnSets')))
row('orbit on points by name', lambda: S3.orbit(1, action='OnPoints'))
row('orbit of a set with a repeated point', lambda: S3.orbit((1,1,2), action='OnSets'))
row('orbit of a list', lambda: S2.orbit([1,2], action='OnTuples'))
row('orbit of a set literal', lambda: S3.orbit({1,2}, action='OnSets'))
row('orbit of a point as a tuple', lambda: S3.orbit(1, action='OnTuples'))
row('orbit of a point outside', lambda: (S3.orbit((1,9), action='OnTuples')))
row('orbit of a set outside', lambda: (S3.orbit((1,9), action='OnSets')))
row('orbit of 2.5', lambda: S3.orbit((1,2.5), action='OnTuples'))
row('orbit of a nested tuple', lambda: S3.orbit((1,(2,3)), action='OnTuples'))
row('orbit under an unknown action', lambda: S4.orbit(1, action='OnRight'))
row('stabilizer of a set in S2 and S3', lambda: (S2.stabilizer([1,2], action='OnSets').order(), S3.stabilizer([1,2], action='OnSets').order()))
row('stabilizer of a set in S4', lambda: strings(S4.stabilizer([1,2], action='OnSets')))
row('stabilizer of three points in S4', lambda: strings(S4.stabilizer([1,2,3], action='OnSets')))
row('stabilizer of a set in PSL(2,7)', lambda: strings(PSL(2,7).stabilizer([1,2], action='OnSets')))
row('stabilizers of sets in M24', lambda: [MathieuGroup(24).stabilizer(s, action='OnSets').order() for s in ([1,2,3], [1,2,3,4,5,6,7,8])])
row('stabilizers of sets in M12', lambda: [MathieuGroup(12).stabilizer(s, action='OnSets').order() for s in ([1,2,3], [1,2,3,4,5,6], range(1,10))])
row('stabilizer of ten points in S20', lambda: SymmetricGroup(20).stabilizer(range(1,11), action='OnSets').order())
row('stabilizers of sets in D30', lambda: [DihedralGroup(30).stabilizer(s, action='OnSets').order() for s in ([1,3,7,20], [1,11,21])])
row('stabilizer of four points in PGL(2,7)', lambda: PGL(2,7).stabilizer([1,2,3,4], action='OnSets').order())
row('stabilizer of all points and of none', lambda: (S4.stabilizer([1,2,3,4], action='OnSets') == S4, S4.stabilizer((), action='OnSets') == S4))
row('stabilizer of a set literal', lambda: S4.stabilizer({1,2}, action='OnSets').order())
row('stabilizer of a set with a repeated point', lambda: S4.stabilizer([1,1], action='OnSets'))
row('stabilizer of a set outside', lambda: S4.stabilizer((1,9), action='OnSets'))
row('stabilizer of a set with a letter', lambda: S4.stabilizer([1,'a'], action='OnSets'))
row('stabilizer of a point as a set', lambda: S4.stabilizer(1, action='OnSets'))
row('stabilizer of a tuple', lambda: S4.stabilizer((1,2), action='OnTuples'))
row('stabilizer under an unknown action', lambda: S4.stabilizer(1, action='Foo'))

row('stabilizer of thirty points in S60 and A60', lambda: (SymmetricGroup(60).stabilizer(range(1,60,2), action='OnSets').order(), AlternatingGroup(60).stabilizer(range(1,31), action='OnSets').order()))
row('stabilizer of thirty points in S2 wr S30', lambda: PermutationGroup([(1,2), [tuple(range(1,60,2)), tuple(range(2,61,2))], [(1,3),(2,4)]]).stabilizer(range(1,31), action='OnSets').order())
row('stabilizer in S30 acting twice', lambda: PermutationGroup([[tuple(range(1,31)), tuple(range(31,61))], [(1,2),(31,32)]]).stabilizer(list(range(1,11)) + list(range(36,51)), action='OnSets').order())
row('a repeated point under S1', lambda: (SymmetricGroup(1).orbit((1,1), action='OnSets'), SymmetricGroup(1).stabilizer([1,1], action='OnSets').order()))
row('a repeated point under A2', lambda: (AlternatingGroup(2).orbit((1,1,2), action='OnSets'), AlternatingGroup(2).stabilizer([2,2], action='OnSets').order()))
row('a repeated point under a trivial subgroup', lambda: (S3.subgroup([]).orbit((3,1,3), action='OnSets'), S3.subgroup([]).stabilizer([2,2], action='OnSets').order()))
row('a repeated point under a trivial stabilizer', lambda: S2.stabilizer(1).orbit((1,1), action='OnSets'))
row('a repeated point under a trivial intersection', lambda: CyclicPermutationGroup(3).intersection(PermutationGroup([(1,2)])).orbit((1,1), action='OnSets'))
row('a repeated point under a trivial commutator', lambda: [(H.orbit((1,1), action='OnSets'), H.stabilizer([1,1], action='OnSets').order()) for H in (S2.commutator(), CyclicPermutationGroup(5).commutator(), S3.subgroup([(1,2,3)]).commutator())])
row('a repeated point under a commutator that is not trivial', lambda: S3.commutator().orbit((1,1), action='OnSets'))
row('a repeated point under C1', lambda: CyclicPermutationGroup(1).orbit((1,1), action='OnSets'))
row('a repeated point under a group made from no generators', lambda: PermutationGroup([]).orbit((1,1), action='OnSets'))
row('a repeated point under a group made from the identity', lambda: PermutationGroup([()]).stabilizer([1,1], action='OnSets'))
row('a repeated point in S2', lambda: S2.orbit((1,1), action='OnSets'))
row('a repeated point in M11', lambda: MathieuGroup(11).orbit((1,2,2), action='OnSets'))
row('a repeated point outside', lambda: SymmetricGroup(1).orbit((2,2), action='OnSets'))
import copy, pickle
def repeated(G):
    try:
        return (G.orbit((1,1), action='OnSets'), G.stabilizer([1,1], action='OnSets').order())
    except Exception as error:
        return type(error).__name__
def unpickled(G): return repeated(pickle.loads(pickle.dumps(G)))
row('a repeated point under pickled named groups', lambda: [unpickled(G) for G in (SymmetricGroup(1), AlternatingGroup(2), CyclicPermutationGroup(1), S2)])
row('a repeated point under pickled groups with generators', lambda: [unpickled(G) for G in (PermutationGroup([]), PermutationGroup([()]), S3.subgroup([S3.one()]), PermutationGroup([(1,2)]))])
row('a repeated point under copied groups', lambda: [repeated(copy.copy(G)) for G in (S3.subgroup([]), S2.stabilizer(1), CyclicPermutationGroup(3).intersection(PermutationGroup([(1,2)])), SymmetricGroup(1), PermutationGroup([]), S2)])
