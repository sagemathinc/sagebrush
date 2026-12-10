# Sage 10.10 oracle rows (audit B1415): the degree of a group made from
# elements of another group is their largest moved point.
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__)


S2, S4 = SymmetricGroup(2), SymmetricGroup(4)
show('one', lambda: [H.degree() for H in PermutationGroup([S2.one()]).derived_series()])
show('one gens', lambda: (list(PermutationGroup([S2.one()]).gens()), list(PermutationGroup([S2.one()]).domain())))
show('one S4', lambda: (PermutationGroup([S4.one()]).degree(), PermutationGroup([S4.one()]).order()))
show('(2,3)', lambda: PermutationGroup([S4('(2,3)')]).degree())
show('(1,2)', lambda: PermutationGroup([S4('(1,2)')]).degree())
show('mixed', lambda: [PermutationGroup(g).degree() for g in [[S4('(2,3)'), '(1,5)'], [S4.one(), [(3,)]], [S4.one(), [2,1,3]], [S4.one(), S4('(1,2)')]]])
show('lone', lambda: [PermutationGroup([PermutationGroupElement(g)]).degree() for g in ['(1,2)', [2,1,3], [(1,2),(4,)]]])
show('series', lambda: [H.degree() for H in S4.derived_series()])
show('V4', lambda: PermutationGroup(S4.derived_series()[2].gens()).degree())
show('trivial', lambda: [PermutationGroup(S4.derived_series()[3].gens()).degree(), PermutationGroup(S4.derived_series()[3].gens()).order()])
show('domain', lambda: (PermutationGroup([S4('(1,2)')], domain=[1,2,3,4]).degree(), PermutationGroup([S4.one()], domain=[1,2]).degree()))
show('elements', lambda: sorted(str(g) for g in PermutationGroup([S4('(2,3)')])))
