# integer functions of numbers that are not integers: refused or answered as in Sage, never truncated (#22601, #22488)
def T(s, f):
    try: print(s, '|', f())
    except Exception as e: print(s, '|', type(e).__name__)
v = SR.var('v')
for n in (2.5, RDF(2.5), float(2.5), -2.5, RealField(100)(5/2), sqrt(10), 12.0, RDF(12), float(12), -12.0, SR(12), 12/1, 12/5, QQbar(12), 2.0^70, '12'):
    T(('valuation', n), lambda: (valuation(n, 2), valuation(n, 3), valuation(n, 6)))
T('valuation by 2.5', lambda: valuation(12, 2.5))
for n in (30, 12, -30, 1, 0, 5/2, 7/3, -3/2, 9/2, 6/1, 12/1, 0/1, 2.5, 12.0): T(('is_squarefree', n), lambda: is_squarefree(n))
T('is_squarefree(5/2) is that of its factorization', lambda: list(factor(5/2)))
for k in (sqrt(10), pi, v, SR(2), SR(-1), SR(7), I): T(('binomial', k), lambda: (binomial(5, k), binomial(5/2, k), binomial(5.0, k)))
# algebraic and symbolic numbers, NumPy's; a constant order is one only when n - k is a whole number
import numpy as np
K = QuadraticField(5, 'a')
S = [AA(5/2), QQbar(5/2), AA(12), K(1/2), K(5/2), SR(5/2), SR(12.0), SR(2.5), SR(0.0), SR(RDF(4)), SR(RealField(100)(12)), sqrt(SR(4)), pi, np.float32(2.5), np.float64(2.5), np.int64(12)]
for n in S:
    if n: T(('valuation', n), lambda: valuation(n, 2))
for n in (AA(5/2), QQbar(5/2), AA(12), AA(2).sqrt(), AA(0), K(1/2), K(5/2), SR(0.0), pi): T(('is_squarefree', n), lambda: is_squarefree(n))
for n, k in ((5, AA(5/2)), (5, QQbar(5/2)), (5, AA(2)), (2.5, AA(5/2)), (2.5, K(1/2)), (K(5/2), K(5/2)), (AA(5), pi), (pi, pi), (pi, pi + 1), (pi + 1, pi), (sqrt(10), pi), (pi, SR(1/2)), (pi, SR(2.5)), (SR(12), pi), (SR(5), oo), (5/2, oo), (pi, oo), (5, e), (5, SR(2.0))):
    T(('binomial', n, k), lambda: binomial(n, k))
for n, k in ((5, K(5/2)), (12, SR(5/2)), (SR(12), SR(5/2)), (SR(12), SR(2.5))):
    try: print(binomial(n, k))
    except TypeError: print('TypeError')
