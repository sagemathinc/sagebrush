# Matrices of fractions over QQ[x] and ZZ[x]: elimination in lowest terms.  The reduced echelon form had zeros
# written out as differences, and A.solve_right(B) for a 3 x 3 matrix A took a minute.
def r(name, f):
    try:
        print(name, f())
    except (TypeError, ValueError, ArithmeticError) as e:
        print(name, type(e).__name__)

for R in (QQ['x'], ZZ['x']):
    x = R.gen()
    print(R)
    M = [matrix([[1/x, (x-2)/(x^2+x)], [1/(x+1), (x-2)*x/((x^2+x)*(x+1))], [1, (x-2)/(x+1)]]),
         matrix([[1/x, 1/(x+1), x], [(x-1)/(x^2+1), 2, 1/(x-3)], [x/(x+2), 1/x^2, 3]]),
         matrix([[x, 1], [x^2, x]]), matrix([[1/x, 2, 3], [x, 1/(2*x), 0]]), matrix([[x, 1, 2], [0, x, 3], [x, x+1, 5]]),
         matrix([[x-x, 1/x-1/x], [x, 1/x]])]
    for i, A in enumerate(M):
        m, n = A.dimensions()
        B = A * matrix([[x, 1/x], [1, 2], [1/(x+1), 0]])[:n]
        v = B.column(0)
        for name in ('rref', 'rank', 'pivots', 'inverse', 'determinant'):
            r('%d %s' % (i, name), lambda: getattr(A, name)())
        r('%d solve' % i, lambda: (A*A.solve_right(B) == B, A*A.solve_right(v) == v, A.solve_right(v)))
        r('%d solve integers' % i, lambda: A.solve_right(vector([1]*m)))
        r('%d solve_left' % i, lambda: A.T.solve_left(B.T).T == A.solve_right(B))
        r('%d lengths' % i, lambda: A.solve_right(vector([1]*(m + 1))))

# a number field's elements beside symbolic ones go in by their embedding, also among polynomials
K = QuadraticField(2, 'a'); a = K.gen(); k = K['x'].gen(); s = SR.var('s')
A = matrix([[pi, s]]); B = matrix([[k, a]])
print(A.stack(B).list(), B.stack(A).list(), A.augment(B).list(), B.augment(A).list(), A.stack(vector([k, a])).list())
print(A.stack(matrix([[k, 1/(k + a)]])).list())

# a characteristic polynomial over an inexact field at a polynomial
for F in (RR, RDF, CC, RealField(100)):
    p = matrix(F, [[1.5, 2], [3, 4]]).charpoly()
    for y in (ZZ['x'].gen(), QQ['x'].gen(), ZZ['x'](3)):
        print(p(y), p(y).parent())

# change_ring of polynomials over GF(p): the representatives of the coefficients
x = GF(7)['x'].gen(); G = matrix([[x, 3]]); C = matrix([[x^0*2, 3]]); T = GF(2)['x'].gen()
for R in (QQ['x'], ZZ['x'], K['x'], GF(7)['y'], GF(49, 'c')['x'], QQ['y'], Frac(QQ['x']), RR['x'], Zmod(49)['x']):
    print(G.change_ring(R).list(), C.change_ring(R).list(), G.change_ring(R)[0, 0].parent())
for R in (QQ, ZZ, K, RR, GF(7), GF(49, 'c')):
    print(C.change_ring(R).list(), C.change_ring(R).base_ring())
r('GF(2)[x] to QQ', lambda: matrix([[T, 1]]).change_ring(QQ))
r('GF(2)[x] constants to QQ', lambda: matrix(GF(2)['x'], [[1, 1]]).change_ring(QQ))
print(matrix([[QQ['x'].gen(), 3]]).change_ring(QQ['y']).list(), matrix([[QQ['x'].gen(), 3]]).change_ring(RR['x']).list())
