# Sage 10.10 oracle rows (audit B1415): a permutation group needs its
# generators (an empty list is the trivial group).
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__, e)


show('none', lambda: PermutationGroup().is_solvable())
show('None', lambda: PermutationGroup(None))
show('gens=None', lambda: PermutationGroup(gens=None, domain=[1, 2]))
show('[]', lambda: (PermutationGroup([]).is_solvable(), PermutationGroup([]).order(), PermutationGroup([]).degree()))
show('[] domain', lambda: (PermutationGroup([], domain=[1, 2, 3]).degree(), PermutationGroup([], domain=[1, 2, 3]).order()))
