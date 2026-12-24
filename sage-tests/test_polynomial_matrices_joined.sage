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
