# A polynomial over ZZ, QQ or a number field beside one over SR in the same variables is a constant there, whose x isn't
# the variable x; == compares the coefficients over a real or complex field, AA and QQbar.
def s(n, f):
    try:
        v = f(); print(n, '|', v, '|', parent(v))
    except Exception as e: print(n, '|', type(e).__name__)
for B in (ZZ, QQ, QuadraticField(2, 'b'), CyclotomicField(5, 'z'), RR, RealField(100), CC, RDF, CDF, AA, QQbar, GF(7), GF(4, 'g')):
    R = B['x,y']; x, y = R.gens(); S = SR['x,y']; X, Y = S.gens(); n = '%s: ' % B
    s(n + 'x == X', lambda: x == X)
    s(n + 'X == x', lambda: X == x)
    s(n + 'x != X', lambda: x != X)
    s(n + 'x*y + 2 == X*Y + 2', lambda: x*y + 2 == X*Y + 2)
    s(n + 'x == Y', lambda: x == Y)
    s(n + '2*x == X', lambda: 2*x == X)
    s(n + 'x in [X]', lambda: x in [X])
    s(n + 'x == X, lex', lambda: x == PolynomialRing(SR, 'x,y', order='lex').gen(0))
    s(n + 'x == the constant x', lambda: x == S(SR.var('x')))
    s(n + 'R(3) == S(3)', lambda: R(3) == S(3))
    s(n + 'x/y == X/Y', lambda: x/y == X/Y)
    s(n + 'x/y != X/Y', lambda: x/y != X/Y)
    s(n + 'X + x', lambda: X + x)
    s(n + 'x*X', lambda: x*X)
    s(n + 'x - X', lambda: x - X)
    s(n + 'S(x)', lambda: S(x))
    s(n + 'S(x*y + 1), degree', lambda: S(x*y + 1).degree())
    s(n + 'S(x*y + 1) - X*Y', lambda: S(x*y + 1) - X*Y)
    if B.characteristic() == 0:
        s(n + 'x.change_ring(SR) == X', lambda: x.change_ring(SR) == X)
        s(n + '(x*y + 1).change_ring(SR), degree', lambda: (x*y + 1).change_ring(SR).degree())
