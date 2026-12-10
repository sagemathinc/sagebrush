# Sage 10.10 oracle rows (audit B1415): an integral p-adic converts to an
# Integer (its lift), so a named group takes it as its size.
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__, e)


for x in [Qp(5)(3), Zp(5)(-1), Qp(5)(-1), Qp(5)(25), Qp(5)(0), Zp(5)(7), Zp(5, 10)(-1), Qp(5)(3).add_bigoh(2),
          Qp(5)(0).add_bigoh(-2), Qp(5)(1/5), Qp(5)(1/5) * 5, Qp(7)(-7)]:
    show(x, lambda: (Integer(x), Integer(x) + 1))
show('ZZ', lambda: ZZ(Qp(5)(3)))
show('cyclic', lambda: CyclicPermutationGroup(Qp(5)(1)).is_solvable())
show('cyclic 3', lambda: CyclicPermutationGroup(Zp(5)(3)).order())
show('dihedral', lambda: DihedralGroup(Qp(5)(3)).order())
show('cyclic 1/5', lambda: CyclicPermutationGroup(Qp(5)(1/5)))
