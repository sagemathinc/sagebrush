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

S3 = SymmetricGroup(3); S4 = SymmetricGroup(4); D4 = DihedralGroup(4); A4 = AlternatingGroup(4)
H = S3.stabilizer(1)

row('right cosets in S3', lambda: S3.cosets(H))
row('left cosets in S3', lambda: S3.cosets(H, side='left'))
row('side by position', lambda: S3.cosets(H, 'left'))
row('left cosets in D4', lambda: D4.cosets(D4.stabilizer(1), side='left'))
row('right cosets of a 3-cycle in S4', lambda: S4.cosets(S4.subgroup([(1,2,3)])))
row('right cosets of D4 in S4', lambda: S4.cosets(D4))
row('left cosets of D4 in S4', lambda: S4.cosets(D4, side='left'))
row('left cosets in A4', lambda: A4.cosets(A4.stabilizer(2), side='left'))
row('right cosets of A4 in A5', lambda: AlternatingGroup(5).cosets(A4))
row("left cosets of a smaller degree's product", lambda: SymmetricGroup(5).cosets(SymmetricGroup(5).subgroup([(1,2,3),(4,5)]), side='left'))
row('left cosets in PSL(2,5)', lambda: PSL(2,5).cosets(PSL(2,5).stabilizer(1), side='left')[2:4])
row('a coset of M11', lambda: MathieuGroup(11).cosets(MathieuGroup(11).stabilizer(3))[5][:7])
row('the group itself', lambda: S3.cosets(S3))
row('the trivial group', lambda: SymmetricGroup(1).cosets(SymmetricGroup(1)))
row("a representative's parent", lambda: S3.cosets(H)[1][0].parent())
row('number of cosets', lambda: len(SymmetricGroup(6).cosets(SymmetricGroup(6).stabilizer(1))))
row('unknown side', lambda: S3.cosets(H, side='middle'))
row('not a subgroup', lambda: SymmetricGroup(2).cosets(S3))
row('an element', lambda: S3.cosets(S3('(1,2)')))
row('a list', lambda: S3.cosets([S3.one()]))
