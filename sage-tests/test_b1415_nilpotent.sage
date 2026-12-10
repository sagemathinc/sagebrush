# Sage 10.10 oracle rows (audit B1415): PermutationGroup.is_nilpotent().
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__)


groups = [
    ('S3', lambda: SymmetricGroup(3)), ('S4', lambda: SymmetricGroup(4)), ('S1', lambda: SymmetricGroup(1)),
    ('A4', lambda: AlternatingGroup(4)), ('A5', lambda: AlternatingGroup(5)),
    ('C12', lambda: CyclicPermutationGroup(12)), ('D4', lambda: DihedralGroup(4)), ('D6', lambda: DihedralGroup(6)),
    ('D8', lambda: DihedralGroup(8)), ('D16', lambda: DihedralGroup(16)), ('D3', lambda: DihedralGroup(3)),
    ('K4', lambda: KleinFourGroup()), ('M11', lambda: MathieuGroup(11)), ('PSL27', lambda: PSL(2, 7)),
    ('trivial', lambda: PermutationGroup([()])), ('empty', lambda: PermutationGroup([])),
    ('C3xC2', lambda: PermutationGroup(['(1,2,3)', '(4,5)'])),
    ('C3wrC2', lambda: PermutationGroup(['(1,2,3)', '(1,4)(2,5)(3,6)'])),
    ('C2wrC2', lambda: PermutationGroup(['(1,2)', '(1,3)(2,4)'])),
    ('Q8', lambda: PermutationGroup(['(1,2,3,4)(5,6,7,8)', '(1,5,3,7)(2,8,4,6)'])),
    ('D4xC3', lambda: PermutationGroup(['(1,2,3,4)', '(1,3)', '(5,6,7)'])),
    ('D4xS3', lambda: PermutationGroup(['(1,2,3,4)', '(1,3)', '(5,6,7)', '(5,6)'])),
    ('C2wrC4', lambda: PermutationGroup(['(1,2)', '(1,3,5,7)(2,4,6,8)'])),
    ('C3wrC3', lambda: PermutationGroup(['(1,2,3)', '(1,4,7)(2,5,8)(3,6,9)'])),
    ('AGL13', lambda: PermutationGroup(['(1,2,3)', '(2,3)'])),
    ('Heis3', lambda: PermutationGroup(['(1,2,3)(4,5,6)(7,8,9)', '(1,4,7)(2,5,8)(3,6,9)', '(4,5,6)(7,9,8)'])),
    ('S2wrS2wrS2', lambda: PermutationGroup(['(1,2)', '(1,3)(2,4)', '(1,5)(2,6)(3,7)(4,8)'])),
    ('C5:C4', lambda: PermutationGroup(['(1,2,3,4,5)', '(2,3,5,4)'])),
    ('S2wrS3', lambda: PermutationGroup(['(1,2)', '(1,3,5)(2,4,6)', '(1,3)(2,4)'])),
]
for name, G in groups:
    show(name, lambda: G().is_nilpotent())
show('series', lambda: [H.is_nilpotent() for H in SymmetricGroup(4).derived_series()])
# (nilpotency does not depend on the labelling, so Sagebrush's own
# transitive groups compare)
show('transitive', lambda: [[TransitiveGroup(n, k).is_nilpotent() for k in range(1, TransitiveGroups(n).cardinality() + 1)] for n in [4, 6, 8, 9, 10, 12]])
