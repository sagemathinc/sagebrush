# Sage 10.10 oracle rows (audit B1415): a fixed point named outside an
# explicit domain.
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__)


show('series', lambda: [H.degree() for H in PermutationGroup([[(2,)]], domain=[1]).derived_series()])
for g in [[(2,)], [(2,),(1,)], (2,), [(1,),(2,)], [(5,),(1,2)], '(2)', [(2,2)], [(1,2),(2,)], [(1,2)]]:
    show('dom1 %r' % (g,), lambda: (list(PermutationGroup([g], domain=[1]).gens()), PermutationGroup([g], domain=[1]).degree()))
for g in [[(1,2),(3,)], [(3,),(4,)], [(1,2),(3,4)], '(1,2)(3)']:
    show('dom2 %r' % (g,), lambda: (list(PermutationGroup([g], domain=[1,2]).gens()), PermutationGroup([g], domain=[1,2]).order()))
show('elements', lambda: PermutationGroup([SymmetricGroup(3)('(1,2)')], domain=[1,2]).order())
