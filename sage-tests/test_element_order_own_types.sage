# rewritten from public sources: Sage 10.10 printed answers
import sys, operator
from fractions import Fraction
sys.tracebacklimit = 0

def show(op, a, b):
    try:
        v = op(a, b)
        if type(v) is bool:
            return 'T' if v else 'F'
        return str(v)
    except Exception as e:
        return type(e).__name__

def probe(label, a, b):
    ops = (operator.eq, operator.ne, operator.lt, operator.le, operator.gt, operator.ge)
    def row(x, y):
        return ' '.join(show(op, x, y) for op in ops)
    print(label, row(a, b), '|', row(b, a))

P = QQ['x']
Q = type(P)(QQ, 'x')
assert Q == P and Q is not P
x = P.gen()
q = 1/3

s = AA(2).sqrt()

class DerivedPolynomial(type(x)):
    def __getitem__(self, i):
        return -super().__getitem__(i)

class DerivedRational(type(q)):
    @property
    def numerator(self):
        return -super().numerator

class DerivedInt(int):
    @property
    def numerator(self):
        return -int(self)

probe('equal-rings', x/2, Q.gen()/2)
probe('equal-rings-tail', x^2+1/5, Q.gen()^2+1/4)
probe('subclass-poly', DerivedPolynomial(P, [1,2]), P([1,3]))
probe('subclass-QQ', q, DerivedRational((1,3)))
probe('subclass-int', QQ(2), DerivedInt(2))
probe('subclass-poly-pair', DerivedPolynomial(P, [1,2]), DerivedPolynomial(P, [1,3]))
probe('subclass-QQ-pair', DerivedRational((1,3)), DerivedRational((1,3)))
probe('native', q, Fraction(1,3))
probe('RR-native', Fraction(1,2), RR(1/2))
probe('RDF-native', Fraction(1,2), RDF(1/2))
probe('CC-native', Fraction(1,2), CC(1/2))
probe('AA-native', s, Fraction(1,3))
