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

S2 = SymmetricGroup(2); S3 = SymmetricGroup(3); S4 = SymmetricGroup(4); D4 = DihedralGroup(4)
def strings(group): return sorted(str(g) for g in group)
K = PermutationGroup([(1,2,3,4),(1,3),(5,6,7),(5,6)])

row('with a contained group', lambda: (S4.intersection(S4), S4.intersection(S2)))
row('order with A3', lambda: S3.stabilizer(1).intersection(AlternatingGroup(3)).order())
row('domain with S2', lambda: (list(S4.intersection(S2).domain()), list(S2.intersection(S4).domain())))
row('domain ends at the last point moved', lambda: (list(S4.intersection(S4.subgroup([(2,3)])).domain()), list(S4.intersection(S4.subgroup([])).domain())))
row('of A4 and D4', lambda: strings(AlternatingGroup(4).intersection(D4)))
row('of A5 and S4', lambda: strings(AlternatingGroup(5).intersection(S4)) == strings(AlternatingGroup(4)))
row('of PSL(2,7) and D8', lambda: strings(PSL(2,7).intersection(DihedralGroup(8))))
row('of M9 and a group of order 27', lambda: MathieuGroup(9).intersection(PermutationGroup([(1,2,3),(4,5,6),(7,8,9),[(1,4,7),(2,5,8),(3,6,9)]])).order())
row('of intransitive groups', lambda: strings(K.intersection(PermutationGroup([[(1,3),(5,6)],[(2,4),(6,7)],(1,2,3,4)]))))
row('of disjoint transpositions', lambda: PermutationGroup([(1,2),(3,4)]).intersection(PermutationGroup([(2,3)])))
row('of S12 and M12', lambda: SymmetricGroup(12).intersection(MathieuGroup(12)) == MathieuGroup(12))
row('of M24 and S20', lambda: MathieuGroup(24).intersection(SymmetricGroup(20)).order())
row('of degree 0', lambda: (SymmetricGroup(0).intersection(S3).order(), list(SymmetricGroup(0).intersection(S3).domain())))
row('with an integer', lambda: S4.intersection(5))
row('with an element', lambda: S4.intersection(S4('(1,2)')))

def on(points): return [tuple(points), tuple(points[:2])]
W = PermutationGroup([(1,2), [tuple(range(1,60,2)), tuple(range(2,61,2))], [(1,3),(2,4)]])
row('of S30 x S30 and Sym(odds) x Sym(evens)', lambda: PermutationGroup(on(range(1,31)) + on(range(31,61))).intersection(PermutationGroup(on(range(1,60,2)) + on(range(2,61,2)))).order())
row('of S2 wr S30 and S30 wr S2', lambda: W.intersection(PermutationGroup(on(range(1,31)) + [[(i, i+30) for i in range(1,31)]])).order())
row('of S2 wr S30 and S25 x S35', lambda: W.intersection(PermutationGroup(on(range(1,26)) + on(range(26,61)))).order())
swap = PermutationGroupElement('(1,2)')
row('of M24 and its conjugate by (1,2)', lambda: MathieuGroup(24).intersection(PermutationGroup([swap*g*swap for g in MathieuGroup(24).gens()])).order())
P = PermutationGroup([(1,2,3)]); H = SymmetricGroup(3).subgroup([(1,2,3)])
row('an intersection compared with its groups', lambda: (P.intersection(H) == P, P == P.intersection(H), H == P.intersection(H), P.intersection(H) == H, H.intersection(P) == P.intersection(H)))
