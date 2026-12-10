# Sage 10.10 oracle rows (audit B1415): a point repeated in the cycles of a
# generator; each cycle's maps apply in turn, and the result must be a
# permutation.
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__)


for g in [(1,1), (1,1,1), (1,2,2), (1,1,2), (2,1,1), (2,2), [(4,4)], [(1,1),(1,2)], [(2,2),(1,2)],
          [(1,1),(1,1)], [(3,3),(3,)], [(1,),(1,2)], [(1,2),(5,5)], '(1,1)', '(3,3)', '(1,1)(1,2)', '(1,2,2)',
          (1,2,1), [(1,2),(2,3)], [(1,2),(2,2)], [(1,1),(2,3)]]:
    show(g, lambda: (list(PermutationGroup([g]).gens()), PermutationGroup([g]).degree(), PermutationGroup([g]).is_solvable()))
for g in [(1,1), (1,2,2), [(1,),(1,2)], '(3,3)', [(1,1),(2,3)]]:
    show('elt %r' % (g,), lambda: PermutationGroupElement(g))
show('elt bad', lambda: PermutationGroupElement((1,2,1)))
show('S3', lambda: [SymmetricGroup(3)(g) for g in [(1,1), (2,3,3), '(1,1)(2,3)']])
show('in', lambda: [(1,1) in SymmetricGroup(3), [(1,2),(2,2)] in SymmetricGroup(3)])
