# Sage 10.10 oracle rows (audit B1415): an index of TransitiveGroup outside
# 1..(the number of groups of that degree) is a ValueError.
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__)


show('1,-1', lambda: TransitiveGroup(1, -1).is_solvable())
for n, k in [(1, 0), (1, 2), (4, -1), (4, 0), (4, 6), (5, -3), (4, 5), (1, 1)]:
    show((n, k), lambda: TransitiveGroup(n, k).order())
