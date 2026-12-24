# Sage 10.10's answers: a named permutation group's degree must be an integer; 5/2 was cut down to 2.
# (Sage keeps the groups it made: after TransitiveGroup(4, 1), numpy.complex128(4) finds it. The rows ask first.)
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
# strings, as Integer() reads them: a prefix without a space inside, then digits
for s in ('4', ' 4 ', '+4', '-4', '0x4', '0X4', '0x 4', '+0x4', '- 0x4', '0b100', '0o4', '04', '4 4', '0x_4', '0_x4', '0xb1', '0x+4', '0x-4', '0x+b', '0X+4', '0b+100', '0o-4', '0 x 4', '0 x4', '-0 x4', '0x0x4', '0o0o4', '0b0b1', '0x', '', '+', '  0x4', '+  0x4', ' ' * 100000 + '0 x4', '4.0', '1/2', '0xg'):
    row('Integer(%r)' % (s[-20:],), lambda: Integer(s))
    if s != '0xb1': row('SymmetricGroup(%r)' % (s[-20:],), lambda: str(SymmetricGroup(s)))
for s in ('0x+b', '0xb'): row('MathieuGroup(%r)' % (s,), lambda: MathieuGroup(s).order())
for s in ('0x+2', '0x2'): row('TransitiveGroup(4, %r)' % (s,), lambda: TransitiveGroup(4, s).order())
# symbolic integers that == does not decide, and near ones that are none
one = sqrt(e^2)/e; un = sqrt(pi^2)/pi
for name, v in (('sqrt(e^2)/e*5', 5*one), ('sqrt(pi^2)/pi*5', 5*un), ('5 + 10^-40', SR(5) + 10^-40), ('5 + 10^-40*pi', 5 + 10^-40*pi), ('5 + 10^-400*pi', 5 + SR(10)^-400*pi), ('sqrt(25 + 10^-30)', sqrt(SR(25) + 10^-30)), ('one + 1/2', one + 1/2), ('sqrt(2)*sqrt(8) + 1', sqrt(2)*sqrt(8) + 1), ('floor(pi) + 2', floor(pi) + 2), ('log(e^5)', log(e^5)), ('5 + I', 5 + I),
                ('5 + 10^-700', SR(5) + 10^-700), ('a product of 29 undecided ones', 5*prod(one + k for k in range(1, 30))/factorial(30)), ('((one + 1)/2)^(10^6)*5', 5*((one + 1)/2)^(10^6)), ('floor(5*one)', floor(5*one)), ('floor(5*one)*one', floor(5*one)*one), ('floor(5*one) + 1/2', floor(5*one) + 1/2), ('floor(5*un)', floor(5*un)), ('floor(11*one) - 6', floor(11*one) - 6), ('ceil(7*un) - 2', ceil(7*un) - 2), ('floor(5*one) + 10^-20*pi', floor(5*one) + 10^-20*pi), ('floor(log(1000)/log(10)) + 2', floor(log(SR(1000))/log(SR(10))) + 2), ('ceil(3*one) + 2', ceil(3*one) + 2), ('floor(5*one)^2/5', floor(5*one)^2/5), ('(-1)^floor(2*one)*5', (-1)^floor(2*one)*5),
                ('ceil(5*one)', ceil(5*one)), ('log(100000)/log(10)', log(SR(100000))/log(SR(10))), ('5 + 10^-400*I', 5 + SR(10)^-400*I), ('x', SR.var('x'))):
    row(name, lambda: [SymmetricGroup(v).order(), AlternatingGroup(v).order(), CyclicPermutationGroup(v).order(), DihedralGroup(v).order(), TransitiveGroup(v, 1).order(), TransitiveGroups(v).cardinality()])
    row(name + ' in PGL and PSL', lambda: [PGL(2, v).order(), PSL(v - 3, 3).order()])
# read as doubles by int(): decimals, and what has no value to 200 bits
for name, v in (('floor(4.9999999999999*one) + 1', floor(4.9999999999999*one) + 1), ('5.0*one', 5.0*one), ('(0.1 + 0.2)*10*one + 2', (SR(0.1) + SR(0.2))*10*one + 2), ('5*one + I*(one - 1)', 5*one + I*(one - 1)), ('factorial(5*one)/24', factorial(5*one)/24),
                ('floor(4.35*100*one) - 430', floor(SR(4.35)*100*one) - 430), ('floor(one - 1) + 5', floor(one - 1) + 5), ('4.5*one', 4.5*one)):
    row(name, lambda: [SymmetricGroup(v).order(), AlternatingGroup(v).order(), TransitiveGroup(v, 1).order(), TransitiveGroups(v).cardinality()])
row('MathieuGroup of a symbolic 12', lambda: MathieuGroup(12*one).order())
row('PSL and PGL of a symbolic 2', lambda: (PSL(2*one, 5).order(), PGL(2*one, 5).order()))
for name, v in (('numpy.bool_', np.bool_(True)), ('numpy.complex128', np.complex128(6)), ('bytearray', bytearray(b'6')), ('memoryview', memoryview(b'6')), ('bytes', b'6')):
    row(name, lambda: str(SymmetricGroup(v)))
    row(name + ' as a transitive degree', lambda: TransitiveGroups(v).cardinality())
    row(name + ' as a number', lambda: TransitiveGroup(9, v).order())
