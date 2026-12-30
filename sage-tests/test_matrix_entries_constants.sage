# Sage 10.10: change_ring of matrices whose entries are constants, out of power and Laurent series, classes of polynomials
# and p-adic numbers; and which vectors are in a kernel or a row space over intervals. 'refused' is any exception.
# SKIP: rows recorded in test_matrix_entries_constants.deviations.md.
SKIP = set('''
U2_SR UZ2_SR U3_RR L3_RR W3_RR I3_RR U3_R100 L3_R100 W3_R100 I3_R100 U3_CC L3_CC W3_CC I3_CC U3_RIF L3_RIF W3_RIF I3_RIF L3_Sx W3_Sx I3_Sx
W2_GF7 I2_GF7 J2_GF7 K2_SR K3_SR Zp2_SR Zp3_SR 53_b_row_off 100_b_row_off
53_b_row_V==V 53_c_row_V==V 53_d_row_V==V 53_f_row_V==V 53_h_row_V==V 53_j_row_V==V
100_b_row_V==V 100_c_row_V==V 100_d_row_V==V 100_f_row_V==V 100_h_row_V==V 100_j_row_V==V
'''.split())
def ask(n, f):
    if n.replace(' ', '_') in SKIP: return
    try: r = str(f())
    except Exception: r = 'refused'
    print(n + ' | ' + r.replace('\n', '/'))
def show(M, R): return '%s %s %s' % (M.list(), M.base_ring() == R, all(e.parent() == R for e in M.list()))

s = polygen(QQ, 's'); u = polygen(ZZ, 's')
rings = [('U', QQ[['t']]), ('UZ', ZZ[['t']]), ('L', LaurentSeriesRing(QQ, 'l')), ('W', s.parent().quotient(s^2, 'w')), ('I', s.parent().quotient(s^2 + 1, 'i')), ('J', u.parent().quotient(u^2 + 1, 'j')), ('K', Qp(5, 6)), ('Zp', Zp(5, 6))]
into = [('SR', SR), ('RR', RR), ('R100', RealField(100)), ('CC', CC), ('RIF', RIF), ('Qxy', QQ['x', 'y']), ('Qst', QQ['s', 't']), ('Zxy', ZZ['x', 'y']), ('Fxy', Frac(QQ['x', 'y'])), ('Fx', Frac(QQ['x'])), ('Qx', QQ['x']), ('Rx', RR['x']), ('Sx', SR['x']),
 ('QQ', QQ), ('ZZ', ZZ), ('RDF', RDF), ('AA', AA), ('GF7', GF(7)), ('K7', QuadraticField(7, 'c')), ('U', QQ[['t']]), ('L', LaurentSeriesRing(QQ, 'l'))]
for n, R in rings:
    for m, S in into:
        ask('%s2 %s' % (n, m), lambda: show(matrix(QQ, 2, 2, [2, -3, 0, 1]).change_ring(R).change_ring(S), S))
        if n not in ('UZ', 'J'): ask('%s3 %s' % (n, m), lambda: show(matrix(QQ, 1, 2, [1/3, 2/7]).change_ring(R).change_ring(S), S))
for n, R in rings[:6]:
    for m, S in into[1:10]:
        if (n, m) not in (('U', 'Qst'), ('UZ', 'Qst')): ask('%s gen %s' % (n, m), lambda: show(matrix(R, [[R.gen(), 1]]).change_ring(S), S))
A = matrix(QQ, [[1, 2], [3, 4]]).change_ring(QQ[['t']]); A.subdivide(1, 1)
for m, S in into[1:9]: ask('lines %s' % m, lambda: A.change_ring(S))

# --- classes among each other, in characteristic 5 and 7
F = GF(25, 'c'); G = GF(5)
Q = [('A', F, 2), ('B', G, 2), ('Z', ZZ, 2), ('Q', QQ, 2), ('7', GF(7), 2)]
Q = [(n, B['s'].quotient(B['s'].0^2 + c, 'h')) for n, B, c in Q] + [('C', G['s'].quotient(G['s'].0^3, 'h')), ('D', G['z'].quotient(G['z'].0^2 + 2, 'h'))]
for n, R in Q:
    for m, S in Q:
        for i, e in enumerate((0, 2, 7, R.gen() + 1)):
            ask('class %s %s %s' % (n, m, i), lambda: '%s %s' % (matrix(R, [[e]]).change_ring(S), matrix(S, [[R(e)]])))

# --- spaces over intervals
for bits in (53, 100):
    P = RealIntervalField(bits)
    for n, rows in (('a', [[0, 1, 2, 3]]), ('b', [[1, 2, 3], [4, 5, 6]]), ('c', [[3, 1, 1]]), ('d', [[1, 1/3, 2/7]]), ('f', [[7, 1, 3], [1, 7, 3]]), ('g', [[0, 0, 0]]), ('h', [[3, 5, 11, 13], [1, 2, 9, 17]]), ('i', [[1, 2]]), ('j', [[3, 1]])):
        M = matrix(QQ, rows).change_ring(P); k = M.ncols()
        for w in ('kernel', 'row'):
            V = M.right_kernel() if w == 'kernel' else M.row_space(); B = V.basis()
            for t, f in (('V==V', lambda: V == (M.right_kernel() if w == 'kernel' else M.row_space())), ('basis', lambda: [b in V for b in B]), ('twice', lambda: [2*b in V for b in B]), ('sum', lambda: sum(B[1:], B[0]) in V),
             ('zero', lambda: vector(P, k) in V), ('off', lambda: [vector(P, [x + 1 for x in b]) in V for b in B])):
                ask('%s %s %s %s' % (bits, n, w, t), f)
