# Blocks, systems and base rings of matrices of polynomials over different rings.
def show(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)

t = QQ['t'].gen(); z = ZZ['z'].gen(); s = Zmod(6)['s'].gen(); w = Zmod(4)['w'].gen()
X, Y = QQ['X,Y'].gens(); zx, zy = ZZ['X,Y'].gens(); U, V = GF(5)['U,V'].gens(); g = GF(5)['t'].gen()
K.<i> = QuadraticField(-1)

# echelon forms over a field of fractions
show('ech t', lambda: matrix([[1/t, 2, t], [1, t+1, 1]]).echelon_form())
show('ech z', lambda: matrix([[1/z, 2]]).echelon_form())
for F in (K['u'], CyclotomicField(5)['u'], GF(5)['u']):
    u = F.gen()
    show('ech', lambda: [bool(a == b) for a, b in zip(matrix([[1/u, 2, u], [1, u + 1, 1]]).echelon_form().list(), [1, 0, -u^2 - 2*u, 0, 1, u + 1])])

# block matrices: the ring where all blocks meet, or a TypeError
entries = [('t', t), ('s', s), ('w', w), ('U', U), ('X', X), ('zx', zx), ('z', z), ('g', g), ('1/2', 1/2), ('m', Mod(1, 5)), ('p', SR.var('p'))]
for a, x in entries:
    for b, y in entries:
        A, B = matrix([[x]]), matrix([[y]])
        show('blocks %s %s' % (a, b), lambda: (6*block_matrix([[A, B]])).list())
        show('diagonal %s %s' % (a, b), lambda: block_diagonal_matrix(A, B).list())
        show('scalars %s %s' % (a, b), lambda: block_matrix([[A, y], [1, B]]).list())
print(block_matrix([[matrix([[t, 1], [0, t]]), 2], [0, matrix([[1/2, 0], [3, t^2]])]]))
print(block_diagonal_matrix(matrix([[X, Y]]), matrix([[zx], [zy]])))

# systems whose right side is over another ring
for a, A in (('XY', matrix([[1, X*Y]])), ('sq', matrix([[X, 1], [1, Y]])), ('i', matrix([[i]])), ('i2', matrix([[i, 1], [1, 2]])), ('i3', matrix([[i, 1, 2], [0, 1, i]])), ('t', matrix([[t, 1], [1, t]])), ('z', matrix([[z]]))):
    m = A.nrows()
    for b, B in (('zy', [zy, 1]), ('X', [X, Y]), ('iX', [i*X, -X]), ('t', [t, 2]), ('g', [g, 1])):
        if b != 'iX' or a[0] == 'i':
            show('solve %s %s' % (a, b), lambda: A.solve_right(vector(B[:m])))
show('several right sides', lambda: matrix([[1, X*Y]]).solve_right(matrix([[zy, zx]])))
show('number field, several', lambda: matrix([[i, 1], [1, 2]]).solve_right(matrix([[X, 1], [Y, X]])))
show('no solution', lambda: matrix([[i], [1]]).solve_right(vector([X, Y])))
show('in the ring', lambda: matrix(ZZ, [[1, 2], [3, 4]]).solve_right(matrix([[2*zx, 0], [2*zy, 2]]), extend=False))

# change_ring keeps the ring, also of constants, and so do sums, products and transposes
for a, M in (('t', matrix([[t, 1], [2, t]])), ('n', matrix([[1, 2], [3, 4]])), ('zero', matrix([[0/(t + 1), 0/t], [0, 0]]))):
    for R in (QQ['t'], ZZ['z'], Frac(QQ['t']), Frac(ZZ['z']), GF(5)['u,v'], Frac(GF(5)['u,v']), QQ['X,Y'], ZZ['X,Y'], Zmod(6)['t'], K['t'], RR['t']):
        def ring():
            N = M.change_ring(R)
            return [P is R or P == R for P in (N.base_ring(), N[0, 0].parent(), N.parent().base_ring(), N.transpose().base_ring(), (N + N).base_ring(), (N*N).base_ring())], N.list(), N.charpoly('q') if R != Zmod(6)['t'] and (a == 'n' or R not in (K['t'], RR['t'])) else None
        show('change %s %s:' % (a, R), ring)
q = GF(2)['x'].gen()
show('constants', lambda: [matrix([[X - X, X - X + 2]]).change_ring(QQ), matrix([[q/q, (q + 1)/(q + 1)]]).change_ring(QQ), matrix([[X/X, 6*X/X]]).change_ring(ZZ), matrix([[z/z]]).change_ring(QQ['X,Y'])])
show('spaces', lambda: [matrix([[1, 2], [3, 4]]).change_ring(R).parent() == MatrixSpace(R, 2, 2) for R in (QQ['t'], ZZ['z'], Frac(QQ['t']), K['t'], RR['t'])])
print(matrix([[t, 1]]).base_ring(), '|', matrix([[1/t, 1/2]]).base_ring(), '|', matrix([[zx, 3]]).base_ring())
# matrix(R, ...), MatrixSpace(R, ...) and base_ring() for a ring R of polynomials or fractions
def shown(f):
    try:
        v = f()
        return '%s | %s | %s' % (str(v).replace('\n', '/'), v.base_ring(), v.parent().base_ring() is v.base_ring() or v.parent().base_ring() == v.base_ring())
    except Exception as e:
        return type(e).__name__
K.<a> = QuadraticField(2); A = matrix([[1, 2], [3, 4]])
for R in (QQ['x'], ZZ['x'], GF(4, 'c')['x'], Zmod(6)['x'], K['x'], AA['x'], QQ['x,y'], ZZ['x,y'], GF(5)['x,y'], Frac(QQ['x']), Frac(ZZ['x'])):
    g = R.gen()
    for f in (lambda: matrix(R, [[1, 2], [3, g]]), lambda: matrix(R, 2, 2, [1, 2, 3, g]), lambda: matrix(R, 2, [1, 2, 3, g]), lambda: matrix(R, 2, g), lambda: matrix(R, 2, 3), lambda: matrix(R, 2, 2, lambda i, j: i + j*g),
              lambda: matrix(R, {(0, 1): g, (2, 0): 1}), lambda: matrix(R, 2, 3, g), lambda: matrix(R, 0, 3, []), lambda: matrix(R, [1, g]), lambda: matrix(R, A), lambda: matrix(R, [vector([g, 1]), vector([1, 2])]), lambda: matrix(R, 2, 2, [1, 2, 3]),
              lambda: identity_matrix(R, 2)*g, lambda: zero_matrix(R, 1, 2), lambda: diagonal_matrix(R, [g, 1]), lambda: column_matrix(R, [[1, g]]), lambda: MatrixSpace(R, 2)(g), lambda: MatrixSpace(R, 2).one() + matrix([[g, 1], [1, g]]),
              lambda: g*identity_matrix(matrix([[g, 1], [1, g]]).base_ring(), 2) - A, lambda: block_diagonal_matrix(matrix([[g]]), identity_matrix(R, 1)), lambda: A.change_ring(R).transpose()*A):
        print(shown(f))
x = QQ['x'].gen(); z = ZZ['x'].gen(); u = GF(25, 'c')['x'].gen(); c = GF(25, 'c').gen(); kx = K['x'].gen(); h = Frac(ZZ['x'])(1)/2; W = QQ['x']['y'].gen()
for M, R in ((matrix([[a*kx/kx]]), QQ), (matrix([[kx - kx + a]]), QQ), (matrix([[u - u + c]]), QQ), (matrix([[x - x + 1/2]]), ZZ), (matrix([[kx - kx + 3]]), ZZ), (matrix([[h, 1]]), QQ), (matrix([[W - W, 1]]), QQ), (matrix([[W^0, 2*W^0]]), QQ), (matrix([[W^0, W]]), QQ), (matrix([[Frac(ZZ['x,y'])(3)/2, 1]]), QQ),
             (matrix([[u, 1]]), ZZ['x']), (matrix([[GF(4, 'c')['x'].gen(), 1]]), QQ['x,y']), (matrix([[u, 1]]), Frac(ZZ['x'])), (matrix([[u, 1]]), ZZ['t']), (matrix([[RR(1/2), 1]]), ZZ['x']), (matrix([[RR(2), 1]]), ZZ['x']),
             (matrix([[K(1/2), 1]]), ZZ['x']), (matrix([[K(1/2), 1]]), GF(5)['x,y']), (matrix([[RR(1/2), 1]]), GF(5)['x,y']), (matrix([[1/2, 1]]), GF(5)['x,y']), (matrix([[1/2, 1]]), Frac(ZZ['x'])), (matrix(GF(5), [[2, 1]]), QQ['x']),
             (matrix(GF(3), [[2, 1]]), Zmod(6)['x']), (matrix([[AA(1/2), 1]]), QQ['x']), (matrix([[SR(2), 1]]), ZZ['x']), (matrix([[SR.var('x'), 1]]), QQ['x']), (matrix([[SR.var('x') + 1/2, 1]]), QQ['x'])):
    print(shown(lambda: M.change_ring(R)))
G = GF(5)['x'].gen()
for f in (lambda: matrix([[1/z, 1], [1, z]]).echelon_form(), lambda: matrix([[z, 1], [1, z]]).rref(), lambda: matrix([[x, 1], [2, x]]).rref(), lambda: matrix([[1/G, 1], [1, G]]).rref(), lambda: block_diagonal_matrix(matrix([[G]]), matrix([[W]])),
          lambda: block_matrix([[matrix([[G]]), matrix([[PowerSeriesRing(QQ, 't').gen()]])]]), lambda: matrix([[G]]).stack(matrix([[W]])), lambda: block_matrix([[matrix([[x]]), Frac(QQ['x'])(1/x)]]), lambda: block_diagonal_matrix(*[matrix([[z]])]*4)):
    print(shown(f))
print(block_matrix([[matrix([[x]]), W]]), block_diagonal_matrix(matrix([[W]]), matrix([[x]])).list())
# an entry that is set is converted into the matrix's ring, or refused: the ring stays
R = QQ['x']; x = R.gen(); Q2 = QQ['X,Y']; X, Y = Q2.gens(); F = GF(5)['x,y']; kx = K['x'].gen(); U, V = K['X,Y'].gens()
for M in (lambda: matrix(R, [[0, x], [x, x]]), lambda: matrix(R, [[0, 1], [1, 1]]), lambda: zero_matrix(R, 2), lambda: matrix(ZZ['x'], [[0, 1], [1, 2]]), lambda: matrix(Q2, [[X, Y], [1, X]]), lambda: identity_matrix(F, 2), lambda: matrix(Frac(R), [[1/x, 1], [1, x]]), lambda: A.change_ring(R)):
    for v in (QQ['y'].gen(), x, ZZ['x'].gen(), 3, 1/2, K(2), 1.5, SR(2), pi, I, 1/x, a):
        def assigned():
            N = M(); N[0, 0] = v
            return N
        print(shown(assigned))
def ranked():
    N = matrix(R, [[0, x], [x, x]]); N[0, 0] = QQ['y'].gen()
    return N.base_ring() == R, N.det(), N.rank()
print(ranked())
# polynomials beside SR, numbers of a fixed precision and AA; K[x] to QQ[x]; fractions over GF(5) beside a rational number
S = matrix(SR, [[1, 2], [0, 1]]); m = matrix([[U, 1], [2, U + 1]]); w5 = Frac(GF(5)['x'])(1); P.<S1,S2> = SR[]; p, q = QQ['p,q'].gens(); r2 = AA(2).sqrt()
for f in (lambda: S + m, lambda: m - S, lambda: m*S, lambda: S*vector([U, 1]), lambda: S.solve_right(vector([U, 1])), lambda: S.solve_right(m), lambda: S.augment(m), lambda: S*matrix([[1/X, 1], [1, X]]),
          lambda: matrix([[kx, kx^2], [1, kx]]).change_ring(R), lambda: matrix([[kx, 1/kx]]).change_ring(Frac(R)), lambda: matrix([[a*kx, 1]]).change_ring(R), lambda: matrix([[1/X, 1]]).change_ring(Frac(K['X,Y'])),
          lambda: matrix([[w5, QQ(2)]]), lambda: matrix([[S1, S2]]), lambda: matrix([[p, q], [1, 2]])*r2, lambda: r2*matrix([[p, q], [1, 2]]), lambda: matrix(R, 0, 2, []).transpose()):
    print(shown(f))
for B in (vector(RDF, [2, 1]), vector(RR, [2, 1]), vector(AA, [2, 1])):
    s = matrix([[X, 1], [0, 1]]).solve_right(B)
    print(s[0].numerator()/s[0].denominator() == 1/X if B.base_ring() is AA else len(s), s[1])
print([bool(v == I) for v in (U, p, p + 2, p - p, kx)], [bool(I == v) for v in (U, p)], p + 2 != I, bool(K(2)*U^0 == SR(2)))
# solving beside other rings: real matrices with polynomials on the right, fractions with a right side over ZZ[X,Y], K, SR
t = QQ['t'].gen(); rr = RR['t'].gen(); zy = ZZ['X,Y'].gen(1); kt = K['t'].gen(); KW.<X1,Y1> = K[]
for R in (RR, RDF, CC, CDF):
    M = matrix(R, [[2, 0], [0, 4]])
    for b in (matrix([[t], [t]]), matrix([[kt], [1]]), vector([t, 1])) + ((matrix([[rr], [rr]]),) if R is not CDF else ()):
        s = M.solve_right(b); print(R, list(s.list()))
    s = M.solve_right(matrix([[X], [Y]])); print(M.nrows(), s.nrows(), [bool(c.numerator()(1, 1)/c.denominator()(1, 1) == d) for c, d in zip(s.list(), (0.5, 0.25))] if hasattr(s[0, 0], 'numerator') and not s.base_ring() is SR else [True, True])
for f in (lambda: matrix([[1, X/Y]]).solve_right(vector([zy])), lambda: matrix([[1, 1/X]]).solve_right(vector([1/zy])), lambda: matrix([[1, X/Y]]).solve_right(vector([V])), lambda: matrix([[1, X/Y]]).solve_right(matrix([[zy]])),
          lambda: matrix([[X1, 1], [a, Y1]]).solve_right(vector(K, [2, 1])), lambda: matrix([[X1, 1], [a, Y1]]).solve_left(vector([X1, 1])), lambda: matrix([[X, 1]]).solve_right(vector([RR(1/4)])), lambda: matrix([[X, 1]]).solve_right(vector([0.25])),
          lambda: matrix(RR, [[1/4, 1]]).solve_right(vector([t])), lambda: matrix(GF(7), 0, 2).change_ring(SR), lambda: matrix(K, 0, 2).change_ring(SR), lambda: zero_matrix(SR, 2), lambda: zero_matrix(SR, 0, 2),
          lambda: matrix([[X, 1], [0, 1]]).solve_right(vector(AA, [1, 1]), extend=False), lambda: matrix([[t, 1], [0, 1]]).solve_right(vector(AA, [1, 1]), extend=False),
          lambda: matrix([[2*kt, 1], [0, kt^2]]).change_ring(QQ['t,y']), lambda: matrix([[2*kt, 1/kt], [0, kt^2]]).change_ring(Frac(QQ['t,y']))):
    try: s = f(); print(s.list())
    except Exception as e: print(type(e).__name__)
print(Frac(ZZ['z,x'])(1/QQ['x,y'].gen()), Frac(QQ['x,y'])(1/ZZ['z,x'].gen(1)), Frac(K['X,Y'])(1/X).parent())
print([bool(v) for v in (sqrt(2) == KW(a), sqrt(2) != KW(a), sqrt(3) == KW(a), I == KW(a), I == QQbar['x,y'](QQbar(-1).sqrt()))])
# a right side over a number field is one of numbers: the solution is over the matrix's field
K = QuadraticField(2, 'a'); a = K.gen(); z = CyclotomicField(5).gen()
for F in (QQbar, AA, RR, RDF):
    M = matrix(F, [[2, 1], [1, 3]])
    for r in (vector(K, [a, 1]), matrix(K, [[a], [1]]), vector([z, 1]), vector(K, [1, 2])):
        try:
            print(M.solve_right(r).base_ring())
        except TypeError:
            print("TypeError")
# a rational or integer matrix with a right side over K[X,Y] or its fractions
R = K['X,Y']; U, V = R.gens()
for F in (QQ, ZZ):
    M = matrix(F, [[1, 2], [3, 4]])
    print(M.solve_right(matrix([[U, 2], [0, V]])).list(), M.solve_right(vector([U, V])), M.solve_right(matrix([[a*U^2, 2], [0, V]])).list())
    print(M.solve_left(matrix([[U, 2], [0, V]])).list(), matrix(F, [[1, 2], [2, 4]]).solve_right(vector([U, 2*U])), matrix(F, [[1, 2, 3]]).solve_right(matrix([[U]])).list())
    X = M.solve_right(matrix([[1/U, 1], [0, V]])); print(M*X == matrix([[1/U, 1], [0, V]]))
    try:
        matrix(F, [[1, 2], [2, 4]]).solve_right(matrix([[U], [U]]))
    except ValueError as e:
        print(e)
    try:
        M.solve_right(matrix([[U]]))
    except ValueError as e:
        print(e)
# the field of a solution beside polynomials: M over QQ or ZZ, the right side over K[X, Y], K[X], QQ[X] or fractions
def solution(f):
    try: S = f()
    except (TypeError, ValueError) as e: return print(type(e).__name__, e)
    print(S.list(), S.base_ring(), [S.is_invertible(), S.rank(), S.det()] if hasattr(S, 'is_invertible') and S.is_square() else '')
for R in [QuadraticField(2, 'a')['X,Y'], QuadraticField(-1, 'j')['X'], QQ['X'], QQ['X,Y']]:
    F = R.fraction_field(); U = R.gen(0); V = R.gen(1) if R.ngens() > 1 else U^2
    for M in [matrix(QQ, [[1, 2], [3, 4]]), matrix(ZZ, [[1, 2], [3, 4]])]:
        solution(lambda: M.solve_right(matrix([[U, 2], [0, V]])))
        solution(lambda: M.solve_right(matrix(F, [[U, 2], [0, V]])))
        solution(lambda: M.solve_left(matrix([[U, 2], [0, V]])))
        solution(lambda: M.solve_right(matrix(R, [[1, 2], [0, 1]])))
        solution(lambda: M.solve_right(matrix(R, 2, 2)))
        solution(lambda: M.solve_right(vector([U, V])))
        solution(lambda: M.solve_left(vector([U, V])))
    solution(lambda: matrix(QQ, [[1, 2, 3], [2, 4, 1]]).solve_right(vector([U, 1])))
    solution(lambda: matrix(QQ, [[1], [2]]).solve_right(vector([U, 2*U])))
    solution(lambda: matrix(QQ, [[1], [2]]).solve_right(vector([U, U])))
    if not (R.base_ring() is QQ and R.ngens() == 2):  # (refused there)
        solution(lambda: matrix(QQ, [[1], [2]]).solve_right(vector([U, U]), check=False))
    solution(lambda: matrix(QQ, 2, 2).solve_right(vector([U, 0])))
    solution(lambda: matrix(QQ, [[1, 2]]).solve_right(vector([U, U])))
