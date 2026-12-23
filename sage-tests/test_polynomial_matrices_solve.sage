# Systems with a solution in the ring only (extend=False), subs and charpoly for
# matrices over polynomial rings and their fractions (Sage 10.10).
def r(n, f):
    try: print(n, str(f()).replace('\n', '/'))
    except Exception as e: print(n, type(e).__name__)
x = GF(5)['x'].gen(); t = GF(5)['t'].gen(); X, Y = QQ['x,y'].gens(); p, q = GF(5)['x,y'].gens(); U = QQ['x'].gen(); Z = ZZ['x'].gen(); b = vector([1])
for n, A, c in (('w', [[x, 1]], [1]), ('none', [[x]], [1]), ('two', [[x, x + 1]], [1]), ('div', [[x]], [x^2]), ('square', [[x^2 + 1, x], [x, 1]], [1, x]), ('over', [[x], [x]], [x, 0]),
                ('QQ', [[U, 1]], [1]), ('QQ2', [[U, U^2]], [U^3]), ('QQ3', [[U]], [1]), ('ZZ', [[2*Z]], [4*Z]), ('ZZ2', [[2*Z]], [3*Z]),
                ('XY', [[X]], [1]), ('XY2', [[X]], [X*Y]), ('pq', [[p]], [1]), ('pq2', [[p, 0], [0, q]], [p*q, q^2]), ('frac', [[1/X]], [1])):
    M = matrix(A); r(n + ' right', lambda: M.solve_right(vector(c), extend=False)); r(n + ' left', lambda: M.transpose().solve_left(vector(c), extend=False))
r('extend', lambda: matrix([[x]]).solve_right(b)); r('extend XY', lambda: matrix([[X]]).solve_right(b)); r('Q', lambda: matrix(QQ, [[2]]).solve_right(b, extend=False)); r('Z', lambda: matrix(ZZ, [[2]]).solve_right(b, extend=False))
r('matrix', lambda: matrix([[x, 0], [0, x + 1]]).solve_right(matrix([[x], [x^2 + x]]), extend=False)); r('matrix QQ', lambda: matrix([[U, 0], [0, U]]).solve_right(matrix([[U, U^2], [0, U]]), extend=False))
for n, M in (('1/x', matrix([[1/x]])), ('row', matrix([[1/x, x]])), ('t', matrix([[t, t^2 + 1]])), ('one', matrix([[x]])), ('vec', vector([1/x, x])), ('vec t', vector([t]))):
    for a in (2, 0, x + 1): r('%s x=%s' % (n, a), lambda: M.subs(x=a)); r('%s {x:%s}' % (n, a), lambda: M.subs({x: a}))
    r(n + ' y', lambda: M.subs(y=2)); r(n + ' t', lambda: M.subs(t=2)); r(n + ' {t}', lambda: M.subs({t: 2}))
for n, M in (('X', matrix([[1/X, Y]])), ('XY', matrix([[X, Y]])), ('v', vector([X, Y]))):
    r(n, lambda: M.subs(x=2)); r(n, lambda: M.subs({X: 2})); r(n, lambda: M.subs(x=Y, y=X)); r(n, lambda: M.subs({X: 2, Y: X}))
r('X 0', lambda: matrix([[1/X, Y]]).subs(x=0)); r('scalar', lambda: ((1/x).subs(x=2), (1/U).subs(x=2), (X/Y).subs(x=2), (1/x).subs(y=2))); r('scalar 0', lambda: (1/x).subs(x=0))
for n, A in (('x', [[x, 1], [1, 2*x]]), ('t', [[t, 1], [1, t]]), ('U', [[U, 1], [1, U]]), ('Z', [[Z, 1], [1, 2]]), ('XY', [[X, Y], [1, X]]), ('pq', [[p, 1], [1, q]]), ('3', [[x, 1, 2], [x^2, x, 1], [0, 1, x]])):
    f = matrix(A).charpoly('T'); print(n, f, '|', f.base_ring())
print("numbers beside polynomials over a finite ring are in the ring, and is_invertible is over the ring")
k = GF(25, 'a')['x'].gen(); m = Zmod(6)['x'].gen(); y = QuadraticField(2, 'd')['x'].gen(); u = p
def put(e, i, c):
    A = matrix([[1, e]]); A[0, i] = c
    return A, A[0, i] + e
def block(e):
    A = matrix([[1, e], [e, 1]]); A[0] = [7, 8]; A[:, 1] = 6
    return A
for n, e in (('GF5[x,y]', u), ('GF5[x]', x), ('its fractions', 1/u), ('GF25[x]', k), ('Z/6[x]', m), ('QQ[x]', U), ('K[x]', y), ('QQ[x,y]', X)):
    for c in (7, -1): r('%s put %s' % (n, c), lambda: put(e, 0, c)); r('%s put %s' % (n, c), lambda: put(e, 1, c))
    A = matrix([[7, e]]); r(n, lambda: (A, vector([7, e]), A*7, block(e), A[0, 0] == 2, A == matrix([[2, e]]), A.stack(vector([8, e])), A.transpose()*A, A + matrix([[6, 6]]), vector([7, e])*vector([e, 8])))
    r(n + ' invertible', lambda: [matrix(R).is_invertible() for R in ([[e]], [[e, 1], [-1, 0]], [[2, 2], [e, e + 1]], [[e, e], [1, 1]], [[3, e], [0, 1]], [[1, e], [0, 1]], [[e, 1]])])
