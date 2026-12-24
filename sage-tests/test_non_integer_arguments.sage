# integer functions of numbers that are not integers: refused or answered as in Sage, never truncated (#22601, #22488)
def T(s, f):
    try: print(s, '|', f())
    except Exception as e: print(s, '|', type(e).__name__, e)
v = SR.var('v')
for n in (2.5, RDF(2.5), float(2.5), -2.5, RealField(100)(5/2), sqrt(10), 12.0, RDF(12), float(12), -12.0, SR(12), 12/1, 12/5, QQbar(12), 2.0^70, '12'):
    T(('valuation', n), lambda: (valuation(n, 2), valuation(n, 3), valuation(n, 6)))
T('valuation by 2.5', lambda: valuation(12, 2.5))
for n in (30, 12, -30, 1, 0, 5/2, 7/3, -3/2, 9/2, 6/1, 12/1, 0/1, 2.5, 12.0): T(('is_squarefree', n), lambda: is_squarefree(n))
T('is_squarefree(5/2) is that of its factorization', lambda: list(factor(5/2)))
for k in (sqrt(10), pi, v, SR(2), SR(-1), SR(7), I): T(('binomial', k), lambda: (binomial(5, k), binomial(5/2, k), binomial(5.0, k)))
for n in (2.5, 0, 4, 30, 0.5, -0.5, -1.5, -1, -2, 171, 'inf'): T(('factorial', n), lambda: factorial(float(n)))
T('type', lambda: type(factorial(float(4))))
# rising and falling factorials: poles, the field of the result, symbolic arguments
for f in (rising_factorial, falling_factorial):
    for x, a in ((1.0, -1), (1.0, -1.0), (2.0, -3), (0.0, 2.5), (0.0, 5.0), (0.0, -1), (0, 2.5), (-2, 2.5), (5.0, 2.5), (5, -1.0), (2.5, -2), (3, 1/2), (-1, 3), (-2, 5), (5, SR(3)), (5, SR(12)), (3, SR(-2)), (1.0, v), (2.5, v), (v, 2.5), (v, 2), (SR(5), 2), (1.0, sqrt(10)*v)):
        T((f.__name__[:7], x, a), lambda: f(x, a))
    for x, a in ((RDF(5), 5/2), (5, float(-2)), (RealField(100)(5/2), 5/2), (RealField(100)(5/2), -2)):
        T((f.__name__[:7], x, a), lambda: (parent(f(x, a)), abs(f(x, a)*1.0 - f(RR(x), a)) < 1e-12*abs(f(RR(x), a))))
# 1/gamma is 0 at 0, -1, ..., and two poles have a limit: the value of the finite product (deviations.md)
T('limit', lambda: [rising_factorial(-2, 1.0) == rising_factorial(-2, 1), falling_factorial(-2, 5.0) == falling_factorial(-2, 5), rising_factorial(-3, RDF(2)) == rising_factorial(-3, 2)])
# a symbolic decimal beside an irrational or algebraic number stays symbolic; two inexact poles are refused
K = QuadraticField(5, 'a')
for f in (rising_factorial, falling_factorial):
    for x, a in ((SR(2.5), pi), (SR(2.5), sqrt(2)), (SR(2.5), AA(2)), (SR(12), K(2)), (SR(12), QQbar(2))):
        T((f.__name__[:7], x, a), lambda: (f(x, a), parent(f(x, a))))
try: print(rising_factorial(-3.0, CC(2)))
except ValueError: print('ValueError')
