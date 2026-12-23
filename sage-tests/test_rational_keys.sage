# Rational numbers and the inexact numbers equal to them: as keys of a dictionary, below the normal doubles, past every bound.
def t(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)
from fractions import Fraction
from decimal import Decimal
T = QQ['t']; t0 = T.gen(); r = RealField(20)(1/3)
def d(a, b):
    D = {a: 'a', b: 'b'}; return len(D), D[a], D[b]
t(lambda: d(QQ(2^60+1), RR(2^60))); t(lambda: d(T(1/2), 0.5)); t(lambda: d(T(1), AA(1)))
t(lambda: d(1/2, 0.5)); t(lambda: d(1/2, RealField(100)(1/2))); t(lambda: d(1/2, CC(1/2))); t(lambda: d(1/2, QQbar(1/2))); t(lambda: d(1, AA(1))); t(lambda: d(2/1, 2.0)); t(lambda: d(1/2, float(0.5))); t(lambda: d(1/2, T(1/2))); t(lambda: d(1/2, SR(1/2))); t(lambda: d(SR(1/2), 0.5))
q = QQ(2)^(-1022)/3
t(lambda: (q == CC(q), CC(q) == q, q != CC(q), T(q) == CC(q)))
t(lambda: [r == x for x in ('1/3', Fraction('1/3'), Decimal('0.33333333'))])
Q = 1/(2^1048576 + 1)
t(lambda: (Q > RealField(100)(0), RealField(100)(0) < Q, Q == RealField(100)(0), RealField(100)(0) == Q, Q != RealField(100)(0)))
p = 1 + t0/10^400
t(lambda: (p == RDF(1), CDF(1) == p, p != float(1), p == RR(1)))
n = float('nan')
t(lambda: (T(1) == CDF(1,n), T(0) == complex(n), CDF(n) == T(0), T(1) == CC(1,n)))
t(lambda: ({1/2: 5}.get(1/2), {1/2, 1/2}, len({1/2, 2/4, 3/6}), {T(1/2): 1}[T(1/2)], (1/2, 3) in {(1/2, 3): 0}))
t(lambda: (len({2^60, 2^60 + 1}), len({2^70, 2^70 + 1, 2.0^70}), {2^64: 1}.get(2^64), len({RR(2^60), 2^60})))
