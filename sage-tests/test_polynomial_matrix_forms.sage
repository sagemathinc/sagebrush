# Matrices taken from or into a ring of polynomials: conversions to and from
# SR, sums with symbolic matrices, the characteristic polynomial, and the
# normal forms of matrices of constants.  The .out is SageMath 10.10's output.
def show(name, f):
    try:
        r = f()
    except (TypeError, ValueError, ArithmeticError, RuntimeError) as e:
        print(name, 'refused', type(e).__name__)
        return
    print(name, '|', str(r).replace('\n', ' / '))


def ring(name, f):
    show(name, lambda: str(f()) + ' in ' + str(f().base_ring()))


K = QuadraticField(2, 'r'); r = K.gen()
t = QQ['t'].gen(); z = ZZ['z'].gen(); X, Y = QQ['X, Y'].gens(); w = RR['w'].gen(); p = K['p'].gen(); g = GF(7)['g'].gen(); q = 1/t
gens = [('QQ[t]', t), ('ZZ[z]', z), ('QQ[X,Y]', X), ('K[p]', p), ('QQ(t)', q)]

# into and out of the symbolic ring
for n, u in gens + [('RR[w]', w), ('GF(7)[g]', g)]:
    A = matrix([[u, 1], [2, 3]])
    if u is not g:
        ring(n + ' change_ring(SR)', lambda: matrix([[u, 1]]).change_ring(SR))
        ring(n + ' its subs', lambda: A.change_ring(SR).subs({SR(u): 5}) if u is not q else A.change_ring(SR))
    show(n + ' change_ring(QQ)', lambda: A.change_ring(QQ))
    ring(n + ' constants to QQ', lambda: matrix(ZZ, [[2, 3]]).change_ring(u.parent()).change_ring(QQ))
    ring(n + ' symbolic numbers', lambda: matrix(SR, [[1, 2], [3, 4]]).change_ring(u.parent()))
show('X inverse', lambda: (lambda A: (A*A.change_ring(SR).inverse()).simplify_rational())(matrix([[X, 1], [2, 3]])))

# beside symbolic matrices, vectors and scalars
S = matrix(SR, [[1, pi], [0, 1]]); O = matrix(SR, 2, 2)
for n, u in gens:
    A = matrix([[u, 1], [2, 3]]); v = vector([u, 1])
    ring(n + ' A + S', lambda: A + S)
    ring(n + ' S + A', lambda: S + A)
    ring(n + ' A - S', lambda: A - S)
    ring(n + ' S - A', lambda: S - A)
    ring(n + ' A + 0', lambda: A + O)
    ring(n + ' 0*A', lambda: O*A)
    ring(n + ' A*0', lambda: A*O)
    ring(n + ' v + s', lambda: v + S[1])
    ring(n + ' v - s', lambda: v - S[1])
    ring(n + ' 0*v', lambda: O*v)
    show(n + ' v*s', lambda: v*S[1])
    ring(n + ' u*0', lambda: u*O)
    ring(n + ' 0*u', lambda: O*u)
show('g + S', lambda: matrix([[g, 1], [2, 3]]) + S)
show('S + g', lambda: S + matrix([[g, 1], [2, 3]]))

# a matrix over a number field
A = matrix([[r + 1, r]])
for P in (K['p'], K['p'].fraction_field()):
    ring('over K', lambda: A.change_ring(P))
    ring('over K, integers', lambda: matrix(K, [[1, 2]]).change_ring(P))
    show('over K, equal', lambda: A.change_ring(P) == A)
show('r in QQ[t]', lambda: A.change_ring(QQ['t']))
show('r in GF(7)[g]', lambda: A.change_ring(GF(7)['g']))
show('SR vector * matrix', lambda: vector([pi, 1])*matrix([[X, 1], [2, 3]]))
show('matrix * SR vector', lambda: matrix([[X, 1], [2, 3]])*vector([pi, 1]))
show('SR matrix - matrix', lambda: (matrix([[pi, 1]]) - matrix([[X, 1]])).subs({SR(X): 5}))
show('SR matrix * matrix', lambda: matrix([[pi, 1], [0, 1]])*matrix([[X, 1], [2, 3]]))

# constants into the ring of the coefficients, and numbers beside a matrix
K5 = GF(5)
Rs = [('QQ', QQ), ('ZZ', ZZ), ('K', K), ('GF(5)', K5)]
for n, R in Rs:
    for m, P in (('[t]', R['t']), ('[t,u]', R['t,u']), ('(t)', R['t'].fraction_field())):
        for M in ([[0]], [[-3]], [[3, 0], [1, 2]], [[1, 2, 3]], [[2], [4]]):
            A = matrix([[P(x) for x in r] for r in M])
            ring(n + m + ' to its coefficients', lambda: A.change_ring(R))
            for k, S in Rs:
                if R in (QQ, ZZ) and S is not ZZ and m != '(t)':
                    ring(n + m + ' to ' + k, lambda: A.change_ring(S))
            if R is not K5:
                for c in (SR.var('w'), pi, sqrt(2)):
                    for B in (A*c, c*A, A/c, A.row(0)*c, A.row(0)/c):
                        ring(n + m + ' beside %s' % c, lambda: B)
                if A.is_square():
                    ring(n + m + ' + w', lambda: A + SR.var('w'))
    ring(n + ' t*w', lambda: matrix([[P.gen()]])*SR.var('w'))
show('t to K', lambda: matrix([[t, 1]]).change_ring(K))
show('F4 + 2', lambda: matrix([[GF(4, 'b')['t'].gen(), 1]]) + 2)
for n, P in (('ZZ[z]', ZZ['z']), ('ZZ[u,v]', ZZ['u,v']), ('QQ[t]', QQ['t']), ('ZZ(z)', ZZ['z'].fraction_field())):
    for M in ([[2], [4]], [[1, 0], [0, 1], [1, 2]], [[0], [0]], [[2, 4]]):
        A = matrix(ZZ, M).change_ring(P)
        show(n + ' elementary divisors %dx%d' % A.dimensions(), lambda: A.elementary_divisors())
        ring(n + ' smith', lambda: A.smith_form()[0])
    for d in ((0, 3), (3, 0), (0, 0)):
        show(n + ' smith %dx%d' % d, lambda: [B.dimensions() for B in matrix(ZZ, *d).change_ring(P).smith_form()])

# only a constant goes into a field, unless its coefficients do and the
# polynomial is read in the field's generator
Fs = [('QQ', QQ), ('ZZ', ZZ), ('K', K), ('cubic', NumberField(polygen(QQ)^3 - 2, 'c')), ('Q(zeta5)', CyclotomicField(5)), ('GF(2)', GF(2)), ('GF(5)', K5),
      ('Zmod(6)', Zmod(6))] + [('GF(%d)' % n, GF(n, 'b')) for n in (4, 8, 9, 16, 25)]
for n, R in Fs + [('RR', RR)]:
    P = R['t']; u = P.gen()
    for x in [P(0), P(3), u, u^3 + 1, u^2 - 2] + ([P(R.gen()), R.gen()*u + 1] if n[0] in 'KcQG' and n not in ('QQ', 'GF(2)', 'GF(5)') else []):
        for m, S in Fs:
            if S is not R and (x.degree() < 1 or m in ('K', 'cubic', 'Q(zeta5)') and n not in ('QQ', 'ZZ')):
                continue
            for w0, f in (('', lambda: S(x)), (' matrix', lambda: matrix(S, [[x]])), (' change_ring', lambda: matrix([[x]]).change_ring(S)), (' vector', lambda: vector(S, [x]))):
                show('%s[t] to %s%s: %s' % (n, m, w0, x), f)
    show(n + '[t,u] to QQ', lambda: matrix(QQ, [[R['t,u'].gen(0)]]))
    if R is not RR:
        show(n + '[t,u] to itself', lambda: matrix(R, [[R['t,u'].gen(0) + 1]]))
for S in (QQ, GF(4, 'b')):
    show('a series', lambda: S(GF(2)[['t']].gen()))
    show('a fraction', lambda: vector(S, [1/QQ['t'].gen()]))
for R in (K5, GF(2), Zmod(6), ZZ, K):
    show('constants to QQ', lambda: (matrix(QQ, [[R['t'](3), 1]]), vector(QQ, [R['t'](3), R['t,u'](0)])))

# the characteristic polynomial
for n, u in gens + [('GF(7)[g]', g)]:
    for M in ([[u]], [[u, 1], [2, 3]], [[u, 1, 0], [u + 1, 2, u], [3, 0, u^2]], [[0, 1, u], [0, 0, 1], [0, 0, 0]], [[1, u, 2, 0], [0, 1, 1, u], [u, 0, 3, 1], [1, 1, 0, u]]):
        A = matrix(M)
        f = A.charpoly()
        ring(n + ' charpoly %d' % A.nrows(), lambda: f)
        print(f.parent().base_ring() is A.base_ring(), A.nrows() > 3 or f(0) == (-1)^A.nrows()*A.det(), A.charpoly('y').variable_name())
show('var x', lambda: matrix([[polygen(QQ), 1], [2, 3]]).charpoly())
show('RR', lambda: matrix([[w, 1], [2, 3]]).charpoly())
show('not square', lambda: matrix([[t, 1]]).charpoly())

# matrices of constants
Ms = [[[2, 0], [0, 3]], [[1, 2], [3, 4]], [[1, 1], [1, 1]], [[0, 1, 0], [0, 0, 1], [0, 0, 0]], [[0, 2], [0, 6]], [[2, 1], [4, 2], [2, 3]], [[3, 0, 3], [0, 2, 0], [3, 0, 3]],
      [[0, 0], [0, 0]], [[5]], [[2, 1, 0], [0, 2, 0], [0, 0, 2]], [[4, 1], [2, 3]]]
for n, P in (('QQ[t]', QQ['t']), ('ZZ[z]', ZZ['z']), ('QQ[X,Y]', QQ['X, Y']), ('K[p]', K['p']), ('GF(7)[g]', GF(7)['g']), ('QQ(t)', QQ['t'].fraction_field())):
    for i, M in enumerate(Ms):
        A = matrix(ZZ, M).change_ring(P); N = '%s %d ' % (n, i)
        sq = A.nrows() == A.ncols()
        if sq:
            ring(N + 'charpoly', lambda: A.charpoly())
            if n not in ('ZZ[z]', 'QQ[X,Y]'):
                ring(N + 'minpoly', lambda: A.minpoly())
            ring(N + 'jordan_form', lambda: A.jordan_form())
        ring(N + 'hermite_form', lambda: A.hermite_form()) if n != 'ZZ[z]' or i not in (6, 10) else None
        ring(N + 'echelon_form', lambda: A.echelon_form())
        for j, B in enumerate(A.LU()):
            ring(N + 'PLU'[j], lambda: B)
        if n != 'ZZ[z]':
            D, U, V = A.smith_form()
            ring(N + 'smith_form', lambda: D)
            print(U*A*V == D, U.base_ring() is P, V.base_ring() is P, [W.nrows() > 3 or W.det().degree() == 0 if n != 'QQ(t)' else W.det() != 0 for W in (U, V)])
            show(N + 'elementary_divisors', lambda: A.elementary_divisors())
        if sq and n != 'QQ[X,Y]':
            try:
                E = A.eigenvectors_right()
            except NotImplementedError:
                print(N + 'eigenvectors_right: not in the field')
                continue
            F = P if n == 'QQ(t)' else P.fraction_field()
            print(N + 'eigenvectors_right', [(c, [list(v) for v in vs], e) for c, vs, e in E], all(parent(c) is F and v.base_ring() is F and A*v == c*v for c, vs, e in E for v in vs))
show('LU of 1 x 0', lambda: matrix(ZZ, [[2, 4], [1, 3]]).change_ring(QQ['t']).LU(format='compact'))
J, T = matrix(ZZ, [[2, 1], [0, 3]]).change_ring(QQ['t']).jordan_form(transformation=True)
print(J, T, T.base_ring() is QQ['t'].fraction_field(), T.is_invertible())
