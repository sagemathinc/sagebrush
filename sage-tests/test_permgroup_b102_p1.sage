# Sage 10.10 oracle. The row numbers identify the audit findings.
import sys
sys.tracebacklimit = 0

def row(number, evaluate):
    try:
        print(number, evaluate())
    except Exception as error:
        print(number, type(error).__name__)

def swap(a, b):
    return PermutationGroupElement([(a, b)])

small = SymmetricGroup(2)
large = SymmetricGroup(3)
x = small('(1,2)')
narrow = PermutationGroup([(1,2)], domain=[1,2])
wide = PermutationGroup([(1,2)], domain=[1,2,3])

row(1, lambda: (swap(1,2) in KleinFourGroup(), swap(3,4) in KleinFourGroup(),
                swap(1,3) in KleinFourGroup(), KleinFourGroup().order()))
row(2, lambda: (PermutationGroupElement('(1,2,3,4)') in TransitiveGroup(4,1),
                swap(1,2) in TransitiveGroup(4,1), TransitiveGroup(4,1).order()))
row(3, lambda: (PermutationGroup([], domain=[1,2,3]).blocks_all(),
                wide.blocks_all(representatives=False)))
row(4, lambda: (narrow == wide, wide == narrow, narrow == PermutationGroup([(2,3)]),
                hash(narrow) == hash(wide)))
row(5, lambda: ((x * large.one()).parent().degree(), (large.one() * x).parent().degree(),
                (x / large.one()).parent().degree(), (x / x).parent().degree(),
                (x * AlternatingGroup(3).one()).parent().order()))
row(6, lambda: (PermutationGroup([]).degree(), PermutationGroup([()]).degree(),
                PermutationGroup([], domain=[]).degree()))
row(7, lambda: (x == [2,1], x == (1,2), x == '(1,2)', x == large('(1,2)'),
                x != large('(2,3)')))
