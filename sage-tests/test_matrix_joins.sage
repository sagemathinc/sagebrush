# A.augment(B) and A.stack(B): the ring of the result, entries, sizes, lines, arguments, copies.
# test_matrix_joins.out has the answers of Sage 10.10; where ours is another on purpose, the question
# isn't here but in test_matrix_joins.deviations.md
def ask(name, f):
    try:
        r = f()
        if hasattr(r, 'subdivisions'):
            r = '%s x %s over %s: %s' % (r.nrows(), r.ncols(), r.base_ring(), r.list())
    except Exception as e:
        r = '!' + type(e).__name__
    print(name, '|', r, flush=True)

F4 = GF(4, 'a'); Qs2 = QuadraticField(2, 's'); Qi = QuadraticField(-1, 'i'); z = polygen(QQ, 'z'); NF2 = NumberField(z^2 - 2, 'r'); x = QQ['x'].gen()

# --- pairs of rings: the ring of the result, and the four entries
R = [('ZZ', ZZ, 3), ('QQ', QQ, 1/3), ('GF2', GF(2), 1), ('GF5', GF(5), 4), ('GF7', GF(7), 6), ('GF4', F4, F4.gen()), ('GF16', GF(16, 'b'), GF(16, 'b').gen()), ('GF25', GF(25, 'c'), GF(25, 'c').gen()), ('Z6', Integers(6), 5),
     ('Z12', Integers(12), 7), ('RR', RR, RR(5/2)), ('RR100', RealField(100), RealField(100)(1)/3), ('RR30', RealField(30), RealField(30)(1)/3), ('RDF', RDF, RDF(5/2)), ('CDF', CDF, CDF(1, 2)), ('CC', CC, CC(1, 2)), ('AA', AA, AA(2).sqrt()), ('QQbar', QQbar, QQbar(-1).sqrt()),
     ('SR', SR, pi), ('Qs2', Qs2, Qs2.gen()), ('Qi', Qi, Qi.gen()), ('NF2', NF2, NF2.gen()), ('ZZx', ZZ['x'], ZZ['x'].gen()), ('QQx', QQ['x'], x), ('ZZy', ZZ['y'], ZZ['y'].gen()), ('GF5x', GF(5)['x'], GF(5)['x'].gen()), ('QQxy', QQ['x', 'y'], QQ['x', 'y'].gen(1)), ('FrQQx', Frac(QQ['x']), 1/x)]
def mat(S, m, n, L):  # a matrix over S, also where matrix(S, ...) takes no ring of polynomials
    M = matrix(ZZ, m, n).change_ring(S)
    for i in range(len(L)): M[i // n, i % n] = S(L[i])
    return M
def left_out(a, b, how):  # see the deviations: Sage's augment keeps the ring of the first, or ends; and pairs where ours has a ring or a nearer number
    if how == 'augment' and (a in ('GF4', 'GF16') or a == 'ZZ' != b or a == 'GF2' and b in ('QQ', 'GF5', 'GF7', 'GF4', 'GF16', 'AA', 'QQbar', 'ZZx', 'ZZy')):
        return True
    for S in (('AA', 'Qs2'), ('RR', 'RDF', 'CDF', 'CC')), (('AA',), ('Qi',)), (('FrQQx',), ('Qs2', 'Qi', 'NF2', 'QQxy')):
        if a in S[0] and b in S[1] or b in S[0] and a in S[1]: return True
    return False
def two(S, m, n, e): return mat(S, m, n, [S(e), S(0)])
for a, S, e in R:
    for b, T, f in R:
        for how in ('augment', 'stack'):
            m, n = (2, 1) if how == 'augment' else (1, 2)
            if not left_out(a, b, how):
                ask('%s %s %s' % (a, how, b), lambda: getattr(two(S, m, n, e), how)(two(T, m, n, f)))
            if not left_out(a, b, how):
                ask('%s %s vector %s' % (a, how, b), lambda: getattr(two(S, m, n, e), how)(vector(T, [T(f), T(0)])))

# --- rings of series, quotients, towers, intervals: matrices given by their entries
K = QuadraticField(2, 's'); L = K.extension(polygen(K)^2 - 3, 'u'); t = QQ[['t']].gen(); w = QQ['x'].quotient(x^2 + 1, 'w').gen(); Y = QQ['x']['y']; q = LaurentSeriesRing(QQ, 'q').gen(); F = Frac(QQ['x', 'y'])
for a, e in (('series', t), ('tower', L.gen()), ('quotient', w), ('nested', Y.gen()*x), ('Laurent', 1/q), ('fractions', 1/F.gen(1)), ('intervals', RIF(2)/3), ('series mod 5', GF(5)[['t']].gen())):
    P = e.parent(); A = matrix([[e, e + 1]])
    ask(a, lambda: A.augment(A)); ask(a + ' constants', lambda: matrix([[P(1), P(0)]]).stack(matrix([[P(2), P(1)]]))); ask(a + ' none', lambda: (lambda C: C.stack(C))(A.stack(A)[:, :0]).base_ring() == P)
    ask(a + ' with lines', lambda: [list(l) for l in A.stack(A, subdivide=True).subdivisions()]); ask(a + ' sum', lambda: A.stack(A) + A.stack(A)); ask(a + ' transpose', lambda: A.stack(A).transpose())
    for b, B, v in (('ZZ', matrix(ZZ, 1, 2, [2, 3]), vector(ZZ, [2, 3])), ('QQ', matrix(QQ, 1, 2, [1/2, 3]), vector(QQ, [1/2, 3])), ('GF5', matrix(GF(5), 1, 2, [2, 4]), vector(GF(5), [2, 4])), ('GF7', matrix(GF(7), 1, 2, [2, 4]), vector(GF(7), [2, 4])),
                    ('K', matrix(K, 1, 2, [K.gen(), 1]), vector(K, [K.gen(), 1])), ('QQ[x]', mat(QQ['x'], 1, 2, [x, 1]), vector(QQ['x'], [x, 1]))):
        if (a, b) in (('fractions', 'K'), ('intervals', 'QQ[x]')): continue  # see the deviations
        ask('%s augment %s' % (a, b), lambda: A.augment(B)); ask('%s stack vector %s' % (a, b), lambda: A.stack(v))
        if b not in ('ZZ', 'GF5', 'K'): ask('%s augment %s' % (b, a), lambda: B.augment(A))
        ask('%s stack %s' % (b, a), lambda: B.stack(A))

# --- a number beside elements of a ring, as in matrix([[t, 7]]): every entry of the join is in its ring, and adds there (fractions mod 5 beside QQ: see the deviations)
def held(M): S = M.base_ring(); return M.list(), [c + 1 for c in M.list()], [c.parent() == S for c in M.list()], S
P5 = GF(5)['z']; Q5 = P5.quotient(P5.gen()^2 + 2, 'q'); Pxy = QQ['x', 'y']
for a, e in (('series mod 5', GF(5)[['t']].gen()), ('series', t), ('series over ZZ', ZZ[['t']].gen()), ('Laurent mod 5', LaurentSeriesRing(GF(5), 'l').gen()), ('Laurent', q), ('quotient mod 5', Q5.gen()), ('quotient', w), ('quotient in x, y', Pxy.quotient(Pxy.gen(0)^2, names=('u', 'v')).gen()),
             ('intervals', RIF(1/3)), ('intervals of 90 bits', RealIntervalField(90)(1/3)), ('polynomials mod 5', GF(5)['x'].gen()), ('polynomials', x), ('polynomials in x, y', Pxy.gen(1)), ('nested', Y.gen()*x), ('fractions', 1/x), ('fractions mod 5', 1/GF(5)['x'].gen()), ('fractions in x, y', 1/Pxy.gen(1)),
             ('GF(5)', GF(5)(3)), ('GF(25)', GF(25, 'c').gen()), ('number field', K.gen()), ('tower', L.gen()), ('AA', AA(2).sqrt()), ('QQbar', QQbar(-1).sqrt()), ('RR', RR(1/3)), ('RDF', RDF(1/4)), ('CC', CC(1, 2)), ('SR', pi)):
    for k in (7, -6, int(8), 1/2, True):
        A = lambda: matrix([[e, k]])
        ask('%s and %s, stack ZZ' % (a, k), lambda: held(A().stack(matrix(ZZ, 1, 2, [1, 7]))))
        ask('%s and %s, ZZ stack' % (a, k), lambda: held(matrix(ZZ, 1, 2, [1, 7]).stack(A())))
        ask('%s and %s, stack its rows changed' % (a, k), lambda: held(A().stack(matrix([[k, e]]))))
        ask('%s and %s, augment vector ZZ' % (a, k), lambda: held(A().augment(vector(ZZ, [8]))))
        if a != 'fractions mod 5': ask('%s and %s, stack QQ' % (a, k), lambda: held(A().stack(matrix(QQ, 1, 2, [1/3, 7]))))
        ask('%s and %s, as a vector' % (a, k), lambda: held(matrix([[e, e]]).stack(vector([e, k]))))
        ask('%s and %s, as a column' % (a, k), lambda: held(matrix([[e], [e]]).augment(vector([e, k]))))

# --- pairs that have a sum or a ring, but not for both
G = Frac(GF(5)['x'])
for a, A, b, B in (('intervals', matrix([[RIF(1)]]), 'RR', matrix(RR, 1, 1, [1])), ('intervals', matrix([[RIF(1)]]), 'RDF', matrix(RDF, 1, 1, [1])), ('intervals', matrix([[RIF(1)]]), 'CC', matrix(CC, 1, 1, [1])),
                   ('fractions mod 5', matrix([[1/G.gen()]]), 'ZZ', matrix(ZZ, 1, 1, [3])),
                   ('SR', matrix(SR, 1, 1, [1]), 'NF2', mat(NF2, 1, 1, [1])), ('SR', matrix(SR, 1, 1, [1]), 'GF5', matrix(GF(5), 1, 1, [1])), ('AA', matrix(AA, 1, 1, [1]), 'NF2', mat(NF2, 1, 1, [1])), ('RR', matrix(RR, 1, 1, [1]), 'NF2', mat(NF2, 1, 1, [1]))):
    ask('%s augment %s, constants' % (a, b), lambda: A.augment(B)); ask('%s stack %s, constants' % (b, a), lambda: B.stack(A))

# --- symbolic matrices: every entry of the join is symbolic
S1 = matrix(SR, 1, 2, [1, 1/2]); S2 = matrix(SR, 1, 2, [AA(2).sqrt(), AA(2).sqrt() + 1]); S3 = matrix(SR, 2, 2, [1, 2, 3, 4])
for a, A in (('numbers', S1), ('a sum', S1 + S1), ('zero', matrix(SR, 1, 2)), ('identity', identity_matrix(SR, 2)), ('inverse', S3.inverse()), ('algebraic', S2)):
    ask('symbolic, %s' % a, lambda: A.stack(A).base_ring())
    ask('symbolic, %s, and series' % a, lambda: A.stack(matrix([[t, t]])).base_ring())
    for b, B in (('ZZ', matrix(ZZ, 1, 2, [3, 4])), ('QQ', matrix(QQ, 1, 2, [3, 4/5])), ('QQ[x]', mat(QQ['x'], 1, 2, [x, 1]))):
        ask('symbolic, %s, and %s' % (a, b), lambda: (lambda C: (C.base_ring(), C.nrows(), [c.parent() for c in C.list()[-2:]]))(A.stack(B)))

# --- over a prime field, reduced from integers (ours holds those as words)
for p in (2, 3, 5, 101, 65537, next_prime(2^40)):
    for m, a, b in ((1, 1, 2), (3, 2, 4), (20, 7, 30)):
        L = [i*i + i // m for i in range(m*a)]; N = [i^3 + 1 for i in range(m*b)]; F = GF(p)
        ask('GF(%s), %s: beside and below' % (p, m), lambda: (lambda A, B, C, D: [A.augment(B).list() == sum([[F(e) for e in L[i*a:(i + 1)*a] + N[i*b:(i + 1)*b]] for i in range(m)], []), C.stack(D).list() == [F(e) for e in L + N], A.augment(B, subdivide=True).subdivisions()[1] == [a], A.augment(B)*A.augment(B).transpose() == A*A.transpose() + B*B.transpose(), A.list() == [F(e) for e in L]])(
            matrix(ZZ, m, a, L).change_ring(F), matrix(ZZ, m, b, N).change_ring(F), matrix(ZZ, a, m, L).change_ring(F), matrix(ZZ, b, m, N).change_ring(F)))
A = matrix(GF(2), 8, 8, [i*i // 3 for i in range(64)]); B = A*A
ask('GF(2): products', lambda: [B.augment(B) == A*A.augment(A), B.stack(B) == A.stack(A)*A, A.augment(B).augment(A) == A.augment(B.augment(A))])

# --- sizes
A = matrix(QQ, 2, 3, range(6))
for r in range(4):
    for c in range(5):
        ask('2x3 augment %dx%d' % (r, c), lambda: A.augment(matrix(QQ, r, c, range(r*c))))
        ask('2x3 stack %dx%d' % (r, c), lambda: A.stack(matrix(QQ, r, c, range(r*c))))
    ask('2x3 augment vector of %d' % r, lambda: A.augment(vector(QQ, range(r))))
    ask('2x3 stack vector of %d' % r, lambda: A.stack(vector(QQ, range(r))))
for S in (QQ, GF(5), RDF, SR, QQ['x']):
    for m, n in ((0, 0), (0, 2), (2, 0)):
        for r, c in ((0, 0), (0, 2), (2, 0), (2, 2)):
            E, F = mat(S, m, n, []), mat(S, r, c, [])
            ask('%s %dx%d augment %dx%d' % (S, m, n, r, c), lambda: E.augment(F))
            ask('%s %dx%d stack %dx%d' % (S, m, n, r, c), lambda: E.stack(F))
        ask('%s %dx%d augment ()' % (S, m, n), lambda: E.augment(vector(S, [])))
        ask('%s %dx%d stack ()' % (S, m, n), lambda: E.stack(vector(S, [])))
ask('no rows, other ring', lambda: matrix(QQ, 0, 2).stack(mat(QQ['x'], 0, 2, [])))
ask('no columns, other ring', lambda: matrix(QQ, 2, 0).augment(matrix(RR, 2, 0)))
ask('constant polynomials', lambda: mat(QQ['x'], 1, 1, [1]).stack(matrix(QQ, 1, 1, [2])))
ask('integers of QQ', lambda: matrix(QQ, 1, 2, [1, 2]).stack(matrix(ZZ, 1, 2, [3, 4])))
ask('zero of GF(5)', lambda: matrix(ZZ, 1, 2, [5, 6]).stack(vector(GF(5), [0, 1])))

# --- lines
def lines(M): return tuple(list(t) for t in M.subdivisions())
def lined(S, m, n, r, c):
    M = matrix(S, m, n, [i % 2 for i in range(m*n)]); M.subdivide(r, c); return M
P = ([], [0], [1], [2], [1, 2], [1, 1])
for S in (QQ, GF(5)):
    for r in P:
        for q in P:
            ask('%s lines: rows %s and %s, columns %s and %s' % (S, r, q, q, r), lambda: [lines(getattr(lined(S, 2, 2, r, q), h)(lined(S, 2, 2, q, r), subdivide=True)) for h in ('augment', 'stack')])
            ask('%s lines: rows %s and %s, columns %s and %s' % (S, r, r, q, q), lambda: [lines(getattr(lined(S, 2, 2, r, q), h)(lined(S, 2, 2, r, q), subdivide=True)) for h in ('augment', 'stack')])
        ask('%s lines %s with a vector' % (S, r), lambda: [lines(getattr(lined(S, 2, 2, r, r), h)(vector(S, [1, 0]), subdivide=True)) for h in ('augment', 'stack')])
B = lined(QQ, 2, 2, [1], [1])
ask('lines, no subdivide', lambda: [lines(B.augment(B)), lines(B.stack(B)), lines(B.augment(vector(QQ, [1, 2]))), lines(B.stack(B, subdivide=False))])
ask('lines, other ring', lambda: lines(B.stack(lined(RR, 2, 2, [1], [1]), subdivide=True)))
ask('lines, no rows', lambda: lines(matrix(QQ, 0, 2).stack(B, subdivide=True)))
ask('lines, no columns', lambda: lines(matrix(QQ, 2, 0).augment(B, subdivide=True)))
C = B.augment(B, subdivide=True); C.subdivide(None, None)
ask('lines of the first after a change of the result', lambda: lines(B))
print(B.augment(vector(QQ, [7, 1/2]), subdivide=True)); print(B.stack(B, subdivide=True))
print(matrix(ZZ, 1, 3, [1, 2, 3]).stack(matrix(GF(5), 1, 3, [4, 4, 6]), subdivide=True))
print(matrix(QQ, 3, range(12)).augment(matrix(QQ, 3, range(15)), subdivide=True))

# --- arguments
A = matrix(QQ, 2, 2, [1, 2, 3, 4]); B = matrix(QQ, 2, 2, [5, 6, 7, 8]); v = vector(QQ, [5, 6])
for s in ('A.augment()', 'A.stack()', 'A.augment(right=B)', 'A.stack(bottom=B)', 'A.augment(bottom=B)', 'A.stack(right=B)', 'A.augment(B, True, True)', 'A.stack(B, foo=1)', 'A.stack(None)', 'A.stack(5)', 'A.stack([5, 6])', 'A.stack([[5, 6]])',
          'A.stack("56")', 'A.stack((5, 6))', 'A.stack(range(2))', 'A.augment(A)', 'A.stack(A)', 'A.augment(v)', 'A.stack(v)', 'A.augment(matrix(QQ, 2, 1, [5, 6]))', 'A.stack(matrix(QQ, 1, 2, [5, 6]))', 'A.augment(matrix(QQ, 1, 2, [5, 6]))', 'A.stack(matrix(QQ, 2, 1, [5, 6]))', 'A.augment(v).augment(v)', 'A.augment(B[0])', 'A.stack(B[0])',
          'lines(A.augment(B, True))', 'lines(A.stack(B, True))', 'lines(A.augment(B, subdivide=1))', 'lines(A.stack(B, subdivide=0))', 'lines(A.augment(B, subdivide=None))', 'lines(A.stack(B, subdivide="no"))', 'lines(A.stack(B, subdivide=[]))', 'lines(A.stack(subdivide=True, bottom=v))'):
    ask(s, lambda: eval(s))

# --- exact entries into RDF, RR, CDF, AA
big = [2^53 + 1, 2^60 + 129, 2^70 + 2^18, -10^30, 10^400, 3]; rat = [1/3, -2/7, 10^40/3, 1/10^400, 1/2^1074, 5]
def exact(T, S, L, how):
    one = matrix(T, 1, len(L), [1]*len(L))
    G = one.stack(matrix(S, 1, len(L), L)) if how == 'matrix' else one.stack(vector(S, L))
    return [G[1, j] == T(L[j]) or (G[1, j], T(L[j])) for j in range(len(L))], G[1].list()
for t, T in (('RR', RR), ('RR30', RealField(30)), ('RR100', RealField(100))):
    ask(t + ' of integers', lambda: exact(T, ZZ, big, 'matrix')); ask(t + ' of a vector of integers', lambda: exact(T, ZZ, big, 'vector'))
for t, T in (('RR', RR), ('RR30', RealField(30)), ('RR100', RealField(100)), ('RDF', RDF)):
    ask(t + ' of rationals', lambda: exact(T, QQ, rat, 'matrix')); ask(t + ' of a vector of rationals', lambda: exact(T, QQ, rat, 'vector'))
ask('RDF of small integers', lambda: exact(RDF, ZZ, [1, -2, 2^53, 10^15], 'matrix'))
ask('RR of RR100', lambda: matrix(RealField(100), 1, 1, [1]).stack(matrix(RR, 1, 1, [1/3])))
ask('AA of rationals', lambda: matrix(AA, 1, 1, [AA(2).sqrt()]).stack(matrix(QQ, 1, 1, [1/3]))[0, 0]^2)
ask('minus zero', lambda: matrix(RR, 1, 1, [RR(-1)*RR(0)]).stack(matrix(RR, 1, 1, [1])))

# --- the result can be changed, and nothing else changes with it
for s, S in (('ZZ', ZZ), ('QQ', QQ), ('GF2', GF(2)), ('GF5', GF(5)), ('RDF', RDF), ('SR', SR), ('QQx', QQ['x'])):
    for how in ('augment', 'stack'):
        for kind in ('matrix', 'vector', 'itself'):
            def f():
                A = mat(S, 2, 2, [1, 0, 1, 1]); A.set_immutable()
                B = {'matrix': mat(S, 2, 2, [0, 1, 1, 0]), 'vector': vector(S, [1, 0]), 'itself': A}[kind]
                C = getattr(A, how)(B); D = getattr(A, how)(B)
                m = C.is_mutable()
                for i in range(C.nrows()):
                    for j in range(C.ncols()): C[i, j] = C[i, j] + 1
                return m, A.is_immutable(), A.list(), list(B), D.list(), C == D
            ask('%s %s %s' % (s, how, kind), f)
def g():
    A = matrix(ZZ, 1, 2, [1, 2]); C = A.stack(A); A[0, 0] = 9; return C.list()
ask('the first changed afterwards', g)
M = matrix(GF(7), 3, 3, [1, 2, 3, 0, 1, 4, 5, 6, 0])
ask('inverse', lambda: M.inverse()); ask('echelon form of a join', lambda: M.augment(identity_matrix(GF(7), 3)).echelon_form())

# --- quotient rings: modulo both, whatever the names of the classes
PQ = QQ['z']; zz = PQ.gen(); quo = lambda f, n: PQ.quotient(f, n).gen()
for a, f, g in (('z^2 + 1 twice', zz^2 + 1, zz^2 + 1), ('z^2 + 1 and z^4 - 1', zz^2 + 1, zz^4 - 1), ('z^4 - 1 and z^2 + 1', zz^4 - 1, zz^2 + 1), ('z^4 - 1 and z^6 - 1', zz^4 - 1, zz^6 - 1), ('z^2 + 1 and z^2 + 2', zz^2 + 1, zz^2 + 2)):
    for n in ('q', 'r'):
        if n == 'r' and a == 'z^4 - 1 and z^6 - 1': continue  # see the deviations
        for how in ('augment', 'stack'):
            for v, F in (('matrix', lambda c: matrix([[c, 3]]) if how == 'stack' else matrix([[c], [3]])), ('vector', lambda c: vector([c, 3]))):
                ask('%s, %s, %s a %s' % (a, n, how, v), lambda: (lambda M, S: (S.modulus(), M.list()[0]*M.list()[2 if how == 'stack' else 1], [c^4 for c in M.list()], [c.parent() == S for c in M.list()]))(*(lambda M: (M, M.base_ring()))(getattr(matrix([[quo(f, 'q'), 3]]) if how == 'stack' else matrix([[quo(f, 'q')], [3]]), how)(F(quo(g, n))))))
Px, Py = Pxy.gens(); mquo = lambda I, n: Pxy.quotient(I, names=n).gens()
for a, I, n, J, m in (('x^2 and y^2', Px^2, ('u', 'v'), Py^2, ('u', 'v')), ('x^2 and (x^2, y^2)', Px^2, ('u', 'v'), Pxy.ideal(Px^2, Py^2), ('u', 'v')), ('(x^2, y^2) and x^2', Pxy.ideal(Px^2, Py^2), ('u', 'v'), Px^2, ('u', 'v')), ('x and x - 1', Px, ('u', 'v'), Px - 1, ('u', 'v'))):
    for how in ('augment', 'stack'):
        ask('%s, %s' % (a, how), lambda: (lambda M: (M.list(), [c^2 for c in M.list()], [c.parent() == M.base_ring() for c in M.list()], M.base_ring()))(getattr(matrix([[mquo(I, n)[0]]]), how)(matrix([[mquo(J, m)[1]]]))))
ask('x^2, other names', lambda: (lambda M: ([c^3 for c in M.list()][0], (M[0, 0]*M[1, 0])^2, [c.parent() == M.base_ring() for c in M.list()], M.base_ring()))(matrix([[mquo(Px^2, ('u', 'v'))[0]]]).stack(matrix([[mquo(Px^2, ('c', 'd'))[1]]]))))
ask('quotient in x, y and polynomials in one', lambda: (lambda M: (M.list(), M.base_ring()))(matrix([[mquo(Px^2, ('u', 'v'))[0]]]).stack(mat(x.parent(), 1, 1, [x^3 + 1]))))
ask('quotient in x, y and GF(7)', lambda: matrix([[mquo(Px^2, ('u', 'v'))[0]]]).stack(matrix(GF(7), 1, 1, [1])))
ask('quotient in x, y and in z', lambda: matrix([[mquo(Px^2, ('u', 'v'))[0]]]).stack(matrix([[quo(zz^2 + 1, 'u')]])))

# --- intervals of two precisions: the lower one
for p in (53, 90, 20):
    for r in (53, 90, 20):
        E, F = RealIntervalField(p)(1)/3, RealIntervalField(r)(2)/7
        for how in ('augment', 'stack'):
            ask('intervals of %s and %s bits, %s' % (p, r, how), lambda: (lambda M: (M.list(), M.base_ring(), 1/3 in M[0, 0], 2/7 in M.list()[1], [c.parent() == M.base_ring() for c in M.list()]))(getattr(matrix([[E]]), how)(matrix([[F]]))))
            ask('intervals of %s and %s bits, %s a vector' % (p, r, how), lambda: getattr(matrix([[E]]), how)(vector([F])).base_ring())

# --- two finite fields, neither in the other
for a, b in ((4, 8), (8, 4), (4, 32), (8, 16), (16, 64), (9, 27), (27, 9), (25, 125), (4, 9), (9, 25)):
    A, B = GF(a), GF(b)
    for how in ('augment', 'stack'):
        if how == 'augment' and a % 2 == 0: continue  # see the deviations
        ask('GF(%s) %s GF(%s)' % (a, how, b), lambda: (lambda M: (M.list(), M.base_ring(), M[0, 0]*M.list()[1] + 1))(getattr(matrix(A, 1, 1, [A.gen()]), how)(matrix(B, 1, 1, [B.gen()]))))
        ask('GF(%s) %s vector over GF(%s)' % (a, how, b), lambda: getattr(matrix(A, 1, 1, [A.gen()]), how)(vector(B, [B.gen()])).base_ring().order())
ask('fields with names of their own', lambda: matrix(GF(4, 'a'), 1, 1, [1]).stack(matrix(GF(8, 'b'), 1, 1, [1])))

# --- lines beside p-adic numbers
for a, F in (('Qp', Qp(5, 4)), ('Zp', Zp(5, 4))):
    B = matrix(F, 2, 2, [1, 5, 7, 25]); A = matrix(QQ, 2, 2, [1, 2, 3, 4]); C = matrix(QQ, 2, 2, [1, 2, 3, 4]); C.subdivide([1], [1])
    for b, X in (('', A), (' lines', C)):
        for how in ('augment', 'stack'):
            ask('QQ%s %s %s' % (b, how, a), lambda: [lines(getattr(X, how)(B, subdivide=s)) for s in (True, False)]); print(getattr(X, how)(B, subdivide=True)); print(getattr(X, how)(B))
    M = A.stack(B, subdivide=True); N = copy(M); N.subdivide(1, 1)
    ask(a + ' transpose, copy, sum', lambda: [lines(m) for m in (M.transpose(), copy(M), M + M, N, M)])
    ask(a + ' without rows', lambda: lines(matrix(QQ, 0, 2).stack(matrix(F, 0, 2), subdivide=True)))

# --- matrices of functions f(x) = ...: every entry of a join, and what is made of it, is a function
var('a b'); y = var('y'); x = var('x'); f(x) = a*x; h(x) = x^2; g(x, y) = a*x + y; r(y, x) = x - 2*y
def called(name, v, M):  # each entry of M() called with v
    ask(name, lambda: (lambda A: [SR(u(*v)).expand() for u in (A.list() if hasattr(A, 'nrows') else A if isinstance(A, (list, tuple)) else [A])])(M()))
print(matrix([[f], [1]]).augment(matrix([[1], [f]])).det()(3), matrix([[f, 1]]).stack(matrix([[1, f]])).det()(3))
for n, v, A, B in (('f, 1', (3,), [f, 1], [1, f]), ('f, functions', (3,), [f, h], [h, f]), ('f, expressions', (3,), [f, 1], [b, x]), ('f, rationals', (3,), [f, 1], [1/2, 3]),
                   ('g, 1', (3, 5), [g, 1], [2, g]), ('f, g', (3, 5), [f, 1], [b, g]), ('r, f', (3, 5), [r, 1], [f, y])):
    for how, M in (('augment', lambda: matrix([[e] for e in A]).augment(matrix([[e] for e in B]))), ('stack', lambda: matrix([A]).stack(matrix([B])))):
        s = n + ', ' + how
        print(s); print(M())
        for w, G in (('entries', lambda M: M), ('det', lambda M: M.det()), ('trace', lambda M: M.trace()), ('transpose', lambda M: M.transpose()), ('column', lambda M: M[:, 1]), ('product', lambda M: M*M), ('sum', lambda M: M + M.transpose()), ('multiples', lambda M: f*M*2), ('charpoly', lambda M: M.charpoly('T').list()), ('adjugate', lambda M: M.adjugate()),
                     ('sum of the entries', lambda M: sum(M.list())), ('joined again', lambda M: M.augment(M)[:, 1:3].det())):
            called(s + ', ' + w, v, lambda: G(M()))
called('a vector on the right', (3,), lambda: matrix([[f], [1]]).augment(vector([b, x]))); called('a vector of functions on the right', (3,), lambda: matrix([[f], [1]]).augment(vector([h, f])).det())
for n, B in (('RR', RR), ('CDF', CDF), ('QQbar', QQbar), ('a number field', QuadraticField(2, 's'))):
    called('functions beside ' + n, (3,), lambda: matrix(B, [[1]]).augment(matrix([[f, 1]]))); called('functions beside ' + n + ', vectors', (3,), lambda: matrix(B, [[1]]).augment(vector([f])).list() + matrix(B, [[1, 2]]).stack(vector([f, h])).list())
called('blocks', (3, 5), lambda: block_matrix([[matrix([[f, 1]]), matrix([[g]])]], subdivide=False)); called('diagonal blocks', (3,), lambda: block_diagonal_matrix(matrix([[f, 1]]), matrix([[h]]), subdivide=False))
called('typed in', (3,), lambda: matrix([[f, b, x], [2, 1/2, h]])); called('typed in, two arguments', (3, 5), lambda: matrix([[g, f], [b, 1]])); called('typed in, det', (3,), lambda: matrix([[f, 1], [1, f]]).det())
def put():
    M = matrix([[f, 1]]).stack(matrix([[1, f]])); M[0, 1] = b; return M
called('an entry replaced', (3,), put); print(matrix(SR, [[f, 1]]), matrix([[f, 1]]).change_ring(SR)); called('f + g, f*g', (3, 5), lambda: [f + g, g*f, f - r, r*f])

# --- elimination after a join: the same answers as for the same entries typed in
q = QQ[['q']].gen(); w = QQ['z'].quotient(z^2 - 2, 'w').gen(); L.<l> = LaurentSeriesRing(QQ); C = matrix(QQ, 2, 1, [-1/3, 2]); Q3.<u, v> = QQ[]
OPS = {'rank': lambda M: M.rank(), 'pivots': lambda M: M.pivots(), 'rref': lambda M: M.rref(), 'echelon_form': lambda M: M.echelon_form(), 'inverse': lambda M: M[0:2, 0:2].inverse(), 'det': lambda M: M[0:2, 0:2].det(), 'right_kernel': lambda M: M.right_kernel().dimension(), 'left_kernel': lambda M: M.left_kernel().dimension(),
       'solve_right': lambda M: (M*M.solve_right(M.column(0)) - M.column(0)).is_zero(), 'charpoly': lambda M: M[0:2, 0:2].charpoly('T').list()}
def answer(f, M):
    try: return str(f(M))
    except Exception as e: return '!' + type(e).__name__
some = ('rref', 'echelon_form', 'inverse', 'det', 'charpoly', 'solve_right')
for n, A, shown in (('quotient', matrix([[w, 1], [1, 1]]), OPS), ('quotient of rank 1', matrix([[w, 1], [w, 1]]), OPS), ('series', matrix([[q, 1], [0, 1]]), some), ('series of rank 1', matrix([[q, 1], [q, 1]]), ('det', 'charpoly')), ('Laurent series', matrix([[l, 1], [0, 1]]), some), ('polynomials', matrix([[u, 1], [v, 1]]), ('rank', 'pivots', 'rref', 'inverse', 'det')),
                    ('intervals', matrix([[RIF(1, 2), 1], [0, 1]]), ('rank', 'pivots', 'inverse', 'det')), ('intervals of rank 1', matrix([[RIF(1, 2), 1], [RIF(1, 2), 1]]), ('det',))):
    for how, M in (('augment 0', A.augment(matrix(QQ, 2, 1))), ('augment QQ', A.augment(C)), ('augment 1', A.augment(identity_matrix(2))), ('augment itself', A.augment(A)), ('stack itself', A.stack(A)), ('stack QQ', A.stack(C.transpose()))):
        T = matrix([list(row) for row in M.rows()])
        ask('%s, %s: unlike the same matrix typed in' % (n, how), lambda: sorted(k for k, G in OPS.items() if answer(G, M) != answer(G, T)))
        ask('%s, %s' % (n, how), lambda: ', '.join('%s %s' % (k, answer(OPS[k], M).replace('\n', ' ')) for k in shown))
ask('intervals of rank 1, augment QQ', lambda: matrix([[RIF(1, 2), 1], [RIF(1, 2), 1]]).augment(C).rank())

# --- a join beside numbers, vectors and matrices over other rings of series
q = QQ[["q"]].gen(); L.<l> = LaurentSeriesRing(QQ)
u = 1/q; zs = ZZ[['q']].gen()
for n, A in (('series', matrix([[q, 1], [1 + q, 2]])), ('series over ZZ', matrix([[zs, 1], [1 + zs, 2]])), ('Laurent series', matrix([[l, 1], [1 + l, 2]]))):
    b = 1/l if n[0] == 'L' else u; M = A.augment(identity_matrix(2))[:, 0:2]; N = matrix([[b, 1], [0, 1]])
    for w, G in (('times 1/q', lambda: M*b), ('1/q times', lambda: b*M), ('plus 1/q', lambda: M + b), ('1/q minus', lambda: b - M), ('times a vector', lambda: M*vector([b, 1])), ('a vector times', lambda: vector([b, 1])*M), ('times a matrix', lambda: M*N), ('a matrix times', lambda: N*M), ('plus a matrix', lambda: M + N), ('a matrix minus', lambda: N - M)):
        ask(n + ' ' + w, lambda: str(G()))
    ask(n + ' equal', lambda: [M == 3, 3 == M, M == 1/2, M == N, N == M, M == A, M != A, M == matrix(SR, [[pi, 1], [1, 2]]), matrix(QQ, 2) == M])
    ask(n + ' solved', lambda: [(M*M.solve_right(X) - X).is_zero() for X in (M.column(0), M, vector([b, 0]))])
