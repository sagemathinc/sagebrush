# Sage 10.10 oracle rows (audit B1415): a combinatorial Permutation as a
# permutation group's generator or element.
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__)


show('solvable', lambda: PermutationGroup([Permutation([2,1])]).is_solvable())
for l in [[2,1], [2,1,3], [1,3,2], [1,2,3], [2,3,1,4], [1]]:
    show('gens %r' % (l,), lambda: (list(PermutationGroup([Permutation(l)]).gens()), PermutationGroup([Permutation(l)]).degree(), PermutationGroup([Permutation(l)]).order()))
show('cycles', lambda: list(PermutationGroup([Permutation('(1,3)(2,4)')]).gens()))
show('mixed', lambda: PermutationGroup([Permutation([2,1]), '(3,4)']).order())
show('domain', lambda: list(PermutationGroup([Permutation([1,3,2])], domain=[1,2,3]).gens()))
show('domain small', lambda: PermutationGroup([Permutation([1,3,2])], domain=[1,2]))
show('parent', lambda: SymmetricGroup(3)(Permutation([2,3,1])))
show('parent 4', lambda: SymmetricGroup(4)(Permutation([2,3,1])))
show('element', lambda: PermutationGroupElement(Permutation([2,3,1])))
show('in', lambda: [Permutation([2,1,3]) in AlternatingGroup(3), Permutation([2,3,1]) in AlternatingGroup(3)])
