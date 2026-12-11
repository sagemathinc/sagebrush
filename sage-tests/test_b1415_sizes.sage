# Sage 10.10 oracle rows (audit B1415): the size of a named permutation
# group must be an integer (a fraction is not truncated).
import sys
sys.tracebacklimit = 0


def show(item, probe):
    try:
        print(item, repr(probe()))
    except Exception as e:
        print(item, type(e).__name__)


show('S 3/2', lambda: SymmetricGroup(QQ(3)/QQ(2)).is_solvable())
show('A 3/2', lambda: AlternatingGroup(QQ(3)/QQ(2)).is_solvable())
for n in [3/2, 2.5, 7/3, -1, -3, 0, 1, 3, 3.0, '3', QQ(4), int(4), RR(5)]:
    show('S %r' % (n,), lambda: (SymmetricGroup(n), SymmetricGroup(n).order()))
    show('A %r' % (n,), lambda: (AlternatingGroup(n), AlternatingGroup(n).order()))
for n in [11.5, 23/2, 11, QQ(12), 22.0]:
    show('M %r' % (n,), lambda: MathieuGroup(n).order())
for q in [7/2, 2.5, 7, QQ(5), 7.0]:
    show('PSL %r' % (q,), lambda: PSL(2, q).order())
for q in [5, QQ(7)]:
    show('PGL %r' % (q,), lambda: PGL(2, q).order())
