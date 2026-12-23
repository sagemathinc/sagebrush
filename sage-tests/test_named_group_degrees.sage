# Sage 10.10's answers: a named permutation group's degree must be an integer; 5/2 was cut down to 2.
import numpy as np
from fractions import Fraction
def row(name, f):
    try: print(name + ':', f())
    except Exception as error: print(name + ':', type(error).__name__)
kinds = [('SymmetricGroup', SymmetricGroup, 4), ('AlternatingGroup', AlternatingGroup, 4), ('MathieuGroup', MathieuGroup, 11),
         ('CyclicPermutationGroup', CyclicPermutationGroup, 4), ('DihedralGroup', DihedralGroup, 4),
         ('TransitiveGroup(n, 1)', lambda n: TransitiveGroup(n, 1), 4), ('TransitiveGroup(4, n)', lambda n: TransitiveGroup(4, n), 4), ('TransitiveGroups', TransitiveGroups, 4)]
half = 1/2
for name, make, n in kinds:
    row(name + ', halves', lambda: 'no error for %s' % make(n + half))
    row(name + ', a decimal', lambda: 'no error for %s' % make(n + 0.5))
    row(name + ', a float', lambda: 'no error for %s' % make(float(n + 0.5)))
    row(name + ', RealField(100)', lambda: 'no error for %s' % make(RealField(100)(n) + half))
    row(name + ', a symbolic half', lambda: 'no error for %s' % make(SR(n + half)))
    row(name + ', sqrt', lambda: 'no error for %s' % make(sqrt(n^2 + 1)))
    row(name + ', pi', lambda: 'no error for %s' % make(n - 3 + pi))
    row(name + ', 1 + I', lambda: 'no error for %s' % make(1 + I))
    row(name + ', a Fraction', lambda: 'no error for %s' % make(Fraction(int(2*n + 1), int(2))))
    row(name + ', a NumPy float', lambda: 'no error for %s' % make(np.float64(n + 0.5)))
    row(name + ', integers', lambda: [make(k) == make(n) or str(make(k)) == str(make(n)) for k in (int(n), QQ(n), SR(n), RR(n), np.int64(n))])
row('orders', lambda: (SymmetricGroup(QQ(5)).order(), AlternatingGroup(SR(5)).order(), MathieuGroup(QQ(12)).order(), TransitiveGroup(QQ(5), SR(3)).order(), TransitiveGroups(QQ(5)).cardinality()))
row('small and negative degrees', lambda: (SymmetricGroup(0).order(), SymmetricGroup(1).order(), AlternatingGroup(1).order(), AlternatingGroup(2).order()))
row('other points', lambda: (SymmetricGroup([2,3,5]).order(), SymmetricGroup(['a','b']).order()))
for bad in (None, -1, -1/2, 'x', 7): row('MathieuGroup(%r)' % (bad,), lambda: MathieuGroup(bad))
for bad in (None, -1, -1/2, 'x'):
    row('SymmetricGroup(%r)' % (bad,), lambda: SymmetricGroup(bad))
    row('AlternatingGroup(%r)' % (bad,), lambda: AlternatingGroup(bad))
