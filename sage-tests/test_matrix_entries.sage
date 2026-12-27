# Sage 10.10: which ring an entry of a matrix or vector is turned into, what is refused, and that every entry is
# in base_ring() afterwards: it adds there, whether it came as a number, a symbol or an element of another ring, by
# the constructor or by an assignment. 'refused' is any exception. SKIP: test_matrix_entries.deviations.md.
SKIP = set('''
series5_set_GF25 series_set_series5 series_set_GF5 series_set_GF25 series_and_RR series,_RR_vector seriesZ_set_GF25 seriesZ_and_RR seriesZ,_RR_vector
laurent5_set_GF25 laurent_set_series5 laurent_set_laurent5 laurent_set_GF5 laurent_set_GF25 quo5_set_tower quo5_set_GF25 quo_and_tower
quo,_tower_vector quo_set_tower quo_set_GF25 quoxy_set_GF5 RIF_and_poly RIF,_poly_vector RIF_and_polyxy RIF,_polyxy_vector RIF_and_frac
RIF,_frac_vector RIF_set_GF5 RIF_and_SR RIF90_and_poly RIF90,_poly_vector RIF90_and_polyxy RIF90,_polyxy_vector RIF90_and_frac RIF90,_frac_vector
RIF90_set_GF5 RIF90_and_SR tower_and_quo tower,_quo_vector tower_set_poly5 tower_and_polyxy tower_and_frac tower,_frac_vector tower_set_frac
tower_set_AA poly5_set_GF25 poly_and_RIF poly,_RIF_vector poly_and_RIF90 poly,_RIF90_vector poly_set_GF25 polyxy_and_RIF polyxy,_RIF_vector
polyxy_and_RIF90 polyxy,_RIF90_vector polyxy_and_tower polyxy_and_frac polyxy,_frac_vector polyxy_set_GF5 frac_and_RIF frac,_RIF_vector frac_and_RIF90
frac,_RIF90_vector frac_and_tower frac,_tower_vector frac_and_polyxy frac,_polyxy_vector frac_set_GF25 frac_and_nf frac,_nf_vector nf_set_poly5
nf_and_frac nf,_frac_vector nf_set_frac nf_set_GF5 nf_and_RR nf,_RR_vector AA_and_RR AA,_RR_vector RR_and_series RR,_series_vector RR_and_seriesZ
RR,_seriesZ_vector RR_and_nf RR,_nf_vector RR_set_nf RR_and_AA RR,_AA_vector RR_set_AA SR_set_series SR_set_seriesZ SR_set_laurent SR_set_quo
SR_and_RIF SR_set_RIF SR_and_RIF90 SR_set_RIF90 GF5_<-_1/2:_change GF5_<-_4/2:_change GF5_<-_None:_rows GF5_<-_None:_scalar GF5_<-_None:_vector
GF5_<-_None:_set_vector RR_<-_None:_scalar RR_<-_nf RR_<-_AA RR_<-_poly_1/2:_rows RR_<-_poly_1/2:_scalar RR_<-_poly_1/2:_vector RR_<-_poly_1/2:_set
RR_<-_poly_1/2:_set_vector RDF_<-_None:_scalar RDF_<-_sqrt_2 RDF_<-_nf RDF_<-_AA RDF_<-_poly_1/2:_rows RDF_<-_poly_1/2:_scalar RDF_<-_poly_1/2:_vector
RDF_<-_poly_1/2:_set RDF_<-_poly_1/2:_set_vector SR_<-_float_0.1:_set SR_<-_series SR_<-_laurent SR_<-_RIF_1/3 SR_<-_matrix:_rows SR_<-_matrix:_vector
SR_<-_matrix:_change AA_<-_None:_scalar AA_<-_poly_1/2:_rows AA_<-_poly_1/2:_scalar AA_<-_poly_1/2:_vector AA_<-_poly_1/2:_set
AA_<-_poly_1/2:_set_vector nf_<-_None:_rows nf_<-_None:_scalar nf_<-_None:_vector nf_<-_None:_set nf_<-_GF5_3 nf_<-_GF7_3 nf_<-_poly5 nf_<-_frac
tower_<-_AA tower_<-_poly5 tower_<-_frac poly_<-_GF25 poly5_<-_GF25 polyxy_<-_None:_vector polyxy_<-_None:_set polyxy_<-_GF5_3 polyxy_<-_GF7_3
frac_<-_GF25 series_<-_str_3:_vector series_<-_GF5_3 series_<-_GF7_3 series_<-_GF25 series5_<-_str_3:_vector series5_<-_GF7_3:_vector
series5_<-_GF7_3:_set_vector series5_<-_GF25 laurent_<-_GF5_3 laurent_<-_GF7_3 laurent_<-_GF25 quo_<-_I quo_<-_GF25 quoxy_<-_GF5_3 quoxy_<-_GF7_3
RIF_<-_None:_vector RIF_<-_GF5_3 RIF_<-_GF7_3 RIF_<-_nf_3 RIF_<-_poly_1/2 Qp_<-_7:_vector Qp_<-_7:_set_vector Qp_<-_1/2:_vector Qp_<-_1/2:_set_vector
Qp_<-_4/2:_vector Qp_<-_4/2:_set_vector Qp_<-_1/5:_vector Qp_<-_1/5:_set_vector Qp_<-_0.5:_vector Qp_<-_0.5:_set_vector Qp_<-_2.0:_vector
Qp_<-_2.0:_set_vector Qp_<-_0.1:_vector Qp_<-_0.1:_set_vector Qp_<-_float_0.1:_vector Qp_<-_float_0.1:_set_vector Qp_<-_None:_rows Qp_<-_None:_scalar
Qp_<-_None:_vector Qp_<-_None:_set Qp_<-_None:_set_vector Qp_<-_str_3:_vector Qp_<-_str_3:_set_vector Qp_<-_SR_3:_vector Qp_<-_SR_3:_set_vector
Qp_<-_sqrt_4:_vector Qp_<-_sqrt_4:_set_vector Qp_<-_GF5_3:_vector Qp_<-_GF5_3:_set_vector Qp_<-_nf_3:_vector Qp_<-_nf_3:_set_vector Qp_<-_AA_3:_vector
Qp_<-_AA_3:_set_vector Qp_<-_poly_1/2:_rows Qp_<-_poly_1/2:_scalar Qp_<-_poly_1/2:_vector Qp_<-_poly_1/2:_set Qp_<-_poly_1/2:_set_vector
Qp_<-_big:_vector Qp_<-_big:_set_vector float_beside_series'''.split())
def ask(n, f):
    if n.replace(' ', '_') in SKIP or n.replace(' ', '_').split(':')[0] in SKIP: return
    try: r = f()
    except Exception: r = 'refused'
    print(n, '|', r, flush=True)
def held(M):
    S = M.base_ring(); L = M.list(); return L, [c + 1 for c in L], all(parent(c) == S for c in L), S
def after(M, f): f(M); return held(M)
def setit(M, i, v): M[i] = v

# --- the witnesses
t = GF(5)[['t']].gen()
ask('witness', lambda: matrix([[t, 7]])[0, 1] + 1)
ask('witness set', lambda: after(matrix([[t, t]]), lambda M: setit(M, (0, 1), 7)))
ask('witness vector', lambda: vector([t, 7])[1] + 1)
ask('witness decimal', lambda: matrix(QQ, [[0.1, 1]]))
ask('witness pi', lambda: matrix(QQ, [[pi, 1]]))
ask('witness 5-adic', lambda: matrix(ZZ, [[7]]).change_ring(Qp(5, 4))[0, 0]/5)

z = polygen(QQ, 'z'); K = QuadraticField(2, 's'); L = K.extension(polygen(K)^2 - 3, 'v'); P5 = GF(5)['z']; Pxy = QQ['x', 'y']; x = QQ['x'].gen()
E = [('series5', t), ('series', QQ[['t']].gen()), ('seriesZ', ZZ[['t']].gen()), ('laurent5', LaurentSeriesRing(GF(5), 'l').gen()), ('laurent', LaurentSeriesRing(QQ, 'l').gen()), ('quo5', P5.quotient(P5.gen()^2 + 2, 'q').gen()), ('quo', QQ['z'].quotient(z^2 + 1, 'w').gen()), ('quoxy', Pxy.quotient(Pxy.gen(0)^2, names=('u', 'v')).gen()), ('RIF', RIF(1/3)), ('RIF90', RealIntervalField(90)(1/3)), ('tower', L.gen()),
     ('poly5', GF(5)['x'].gen()), ('poly', x), ('polyxy', Pxy.gen(1)), ('frac', 1/x), ('GF5', GF(5)(3)), ('GF25', GF(25, 'c').gen()), ('nf', K.gen()), ('AA', AA(2).sqrt()), ('RR', RR(1/3)), ('SR', pi), ('ZZ', 3), ('QQ', 1/3)]

# --- a number beside elements of a ring
for a, e in E:
    R = e.parent()
    for k in (7, 1/2):
        n = '%s %s ' % (a, k)
        ask(n + 'list', lambda: held(matrix([[e, k]])))
        ask(n + 'list, number first', lambda: held(matrix([[k, 0], [k, e]])))
        ask(n + 'flat', lambda: held(matrix(1, 2, [e, k])))
        ask(n + 'function', lambda: held(matrix(2, 2, lambda i, j: e if i == j else k)))
        ask(n + 'dict', lambda: held(matrix({(0, 0): e, (1, 1): k})))
        ask(n + 'diagonal', lambda: held(diagonal_matrix([e, k])))
        ask(n + 'vectors', lambda: held(matrix([vector([e, k]), vector([k, k])])))
        ask(n + 'vector', lambda: held(vector([e, k])))
        ask(n + 'block', lambda: held(block_matrix([[matrix([[e, k]])], [matrix([[k, k]])]], subdivide=False)))
        ask(n + 'set', lambda: after(matrix([[e, e], [e, e]]), lambda M: setit(M, (0, 1), k)))
        ask(n + 'set row', lambda: after(matrix([[e, e], [e, e]]), lambda M: setit(M, 0, [k, k])))
        ask(n + 'set slice', lambda: after(matrix([[e, e], [e, e]]), lambda M: setit(M, (slice(None), 0), matrix(2, 1, [k, k]))))
        ask(n + 'set_column', lambda: after(matrix([[e, e], [e, e]]), lambda M: M.set_column(0, [k, k])))
        ask(n + 'set vector', lambda: after(vector([e, e]), lambda v: setit(v, 0, k)))
        ask(n + 'apply_map', lambda: held(matrix([[e, e]]).apply_map(lambda c: k)))
    ask(a + ' identity', lambda: held(identity_matrix(R, 2)))
    ask(a + ' zero', lambda: held(zero_matrix(R, 1, 2)))
    ask(a + ' scalar', lambda: held(matrix(2, 2, e)))
    ask(a + ' power 0', lambda: held(matrix([[e, 1], [1, e]])^0))
    ask(a + ' plus ZZ', lambda: held(matrix([[e, 7]]) + matrix(ZZ, [[1, 7]])))
    ask(a + ' times', lambda: held(matrix([[e, 7], [7, 1]])*matrix([[7, e], [1, 7]])))
    ask(a + ' det', lambda: matrix([[e, 7], [7, 1]]).det())
    ask(a + ' apply', lambda: held(matrix([[e, 7]]).apply_map(lambda c: c + 1)))

# --- elements of two rings
for a, e in E:
    for b, f in E:
        if a != b:
            ask('%s and %s' % (a, b), lambda: held(matrix([[e, f]])))
            ask('%s, %s vector' % (a, b), lambda: (lambda v: (v.list(), v.base_ring()))(vector([e, f])))
            ask('%s set %s' % (a, b), lambda: after(matrix([[e, e]]), lambda M: setit(M, (0, 0), f)))

# --- a ring that is given, and any entry
def show(M):
    S = M.base_ring(); L = M.list(); return L, all(parent(c) == S for c in L), S
R = [('ZZ', ZZ), ('QQ', QQ), ('GF5', GF(5)), ('RR', RR), ('RDF', RDF), ('SR', SR), ('AA', AA), ('nf', K), ('tower', L), ('poly', QQ['x']), ('poly5', GF(5)['x']), ('polyxy', Pxy), ('frac', QQ['x'].fraction_field()), ('series', QQ[['t']]), ('series5', GF(5)[['t']]), ('laurent', LaurentSeriesRing(QQ, 'l')), ('quo', QQ['z'].quotient(z^2 + 1, 'w')), ('quoxy', Pxy.quotient(Pxy.gen(0)^2, names=('u', 'v'))), ('RIF', RIF), ('Qp', Qp(5, 4))]
V = [('7', 7), ('1/2', 1/2), ('4/2', 4/2), ('1/5', 1/5), ('0.5', 0.5), ('2.0', 2.0), ('0.1', 0.1), ('float 0.1', float(0.1)), ('CC 2', CC(2)), ('I', I), ('None', None), ('str 3', '3'), ('str bad', '3+'), ('pi', pi), ('SR 3', SR(3)), ('sqrt 4', sqrt(4)), ('sqrt 2', sqrt(2)), ('GF5 3', GF(5)(3)), ('GF7 3', GF(7)(3)), ('GF25', GF(25, 'c').gen()), ('nf', K.gen()), ('nf 3', K(3)), ('AA', AA(2).sqrt()), ('AA 3', AA(3)), ('poly', x), ('poly 1/2', QQ['x'](1/2)), ('poly5', GF(5)['x'].gen()), ('frac', 1/x), ('series', QQ[['t']].gen()), ('laurent', LaurentSeriesRing(QQ, 'l').gen()), ('RIF 1/3', RIF(1/3)), ('matrix', matrix([[1]])), ('big', 2^70)]
for a, S in R:
    for b, v in V:
        n = '%s <- %s: ' % (a, b)
        ask(n + 'rows', lambda: show(matrix(S, [[v, 0]])))
        ask(n + 'scalar', lambda: show(matrix(S, 2, 2, v)))
        ask(n + 'vector', lambda: show(vector(S, [v, 0])))
        ask(n + 'set', lambda: (lambda M: (setit(M, (0, 1), v), show(M))[1])(matrix(S, [[1, 0]])))
        ask(n + 'set vector', lambda: (lambda M: (setit(M, 1, v), show(M))[1])(vector(S, [1, 0])))
        ask(n + 'change', lambda: show(matrix([[v, v]]).change_ring(S)))

# --- single cases
t5 = t; t = QQ[['t']].gen(); Z = ZZ[['t']]
for n, f in [('ZZ series 1/2', lambda: show(matrix(Z, [[1/2]]))), ('ZZ series vector 1/2', lambda: show(vector(Z, [1/2]))), ('float beside series', lambda: show(matrix([[t, float(1/2)]]))), ('float beside poly', lambda: show(matrix([[x, float(1/2)]]))),
             ('scalar none', lambda: show(matrix(2, 2, None))), ('scalar 0.5', lambda: show(matrix(QQ, 2, 2, 0.5))), ('scalar pi', lambda: show(matrix(RR, 2, 2, pi))), ('scalar pi no ring', lambda: show(matrix(2, 2, pi))), ('scalar not square', lambda: matrix(QQ, 2, 3, 0.5)), ('scalar 0.0', lambda: show(matrix(QQ, 2, 3, 0.0))), ('scalar 5 mod 5', lambda: show(matrix(GF(5)[['t']], 2, 3, 5))),
             ('scalar RIF', lambda: show(matrix(2, 2, RIF(1/3)))), ('scalar float', lambda: show(matrix(2, 2, float(0.5)))), ('scalar AA', lambda: show(matrix(2, 2, AA(2).sqrt()))),
             ('function 0.1', lambda: show(matrix(QQ, 2, 2, lambda i, j: 0.1*i))), ('function pi', lambda: matrix(QQ, 2, 2, lambda i, j: pi)), ('function RR', lambda: show(matrix(RR, 2, 2, lambda i, j: pi))),
             ('ZZ 2.0', lambda: show(matrix(ZZ, [[2.0, SR(3)]]))), ('ZZ 1.5', lambda: matrix(ZZ, [[1.5]])), ('ZZ pi', lambda: matrix(ZZ, [[pi]])), ('QQ pi rank', lambda: matrix(QQ, [[pi, 1]]).rank()), ('QQ 1/3 float', lambda: show(matrix(QQ, [[1/3.0, 1e-20, 1e20, 0.25]]))), ('QQ RR100', lambda: show(matrix(QQ, [[RealField(100)(1/3), RR(pi)]]))), ('QQ I^2', lambda: show(matrix(QQ, [[I^2, sqrt(4)]]))),
             ('apply ZZ', lambda: show(matrix(ZZ, [[1, 2]]).apply_map(lambda c: c^2))), ('apply QQ', lambda: show(matrix(QQ, [[1, 2]]).apply_map(lambda c: c^2))), ('apply half', lambda: show(matrix(ZZ, [[1, 2]]).apply_map(lambda c: c/2))), ('apply SR', lambda: show(matrix(SR, [[1, 2]]).apply_map(lambda c: c))), ('apply ring', lambda: show(matrix(ZZ, [[1, 2]]).apply_map(lambda c: c, GF(5)))), ('apply R', lambda: show(matrix(ZZ, [[1, 2]]).apply_map(lambda c: c, R=QQ))), ('apply sqrt', lambda: show(matrix(ZZ, [[4, 2]]).apply_map(sqrt))), ('apply poly', lambda: show(matrix([[x, 1]]).apply_map(lambda c: c.derivative()))), ('apply empty', lambda: show(matrix(ZZ, 0, 2).apply_map(lambda c: c/2))), ('apply empty dims', lambda: matrix(ZZ, 0, 2).apply_map(lambda c: c/2, QQ).dimensions()), ('apply mixed', lambda: show(matrix(ZZ, [[1, 2]]).apply_map(lambda c: c/2 if c == 1 else pi))),
             ('apply lines', lambda: block_matrix(ZZ, [[1, 2]]).apply_map(lambda c: c)), ('Qp', lambda: show(matrix(QQ, [[1/2, 5]]).change_ring(Qp(5, 4)))), ('Zp', lambda: matrix(QQ, [[1/5]]).change_ring(Zp(5, 4))), ('Qp empty', lambda: matrix(ZZ, 0, 3).change_ring(Qp(5, 4)).dimensions()), ('Qp + 1', lambda: matrix(ZZ, [[7]]).change_ring(Qp(5, 4))[0, 0]/5), ('Qp from GF', lambda: matrix(GF(5), [[7]]).change_ring(Zp(5, 4))), ('Qp from SR', lambda: matrix(SR, [[7, 1/2]]).change_ring(Qp(5, 4))), ('extend Qp', lambda: show(matrix(ZZ, [[7]]).base_extend(Qp(5, 4)))),
             ('sr entry', lambda: (matrix([[pi, 7]])[0, 1] % 2)), ('sr entries', lambda: [type(c) is type(pi) for c in matrix([[pi, 7]]).row(0)]), ('sr columns', lambda: [parent(c) for v in matrix([[pi, 7]]).columns() for c in v]), ('sr dict', lambda: [parent(c) for c in matrix([[pi, 7]]).dict().values()]), ('sr diagonal', lambda: [parent(c) for c in matrix([[pi, 7], [1, 1/2]]).diagonal()]), ('sr trace', lambda: parent(matrix(SR, [[1, 7], [1, 2]]).trace())), ('sr det', lambda: parent(matrix(SR, [[1, 7], [1, 2]]).det())), ('sr rows', lambda: [parent(c) for v in matrix(SR, [[1, 7]]).rows() for c in v]), ('sr sum', lambda: parent(sum(vector(SR, [1, 2])))), ('sr dot', lambda: parent(vector(SR, [1, 2])*vector(SR, [1, 2]))), ('sr norm', lambda: (vector(SR, [3, 4]).norm(), parent(vector(SR, [3, 4]).norm()))), ('ragged', lambda: matrix([[t5, 1], [1]])), ('ragged, a ring', lambda: matrix(QQ['x'], [[x, 1], [1]])), ('ragged polynomials', lambda: matrix([[x], [1, 2]])), ('ragged intervals', lambda: matrix(RIF, [[1, 2], [3]])), ('wrong length', lambda: matrix(QQ['x'], 2, 2, [x, 1, 1])),
             ('empty', lambda: [(matrix(R, 0, 3).dimensions(), matrix(R, 0, 3).base_ring(), matrix(R, 2, 0).base_ring()) for R in (GF(5)[['t']], QQ['x'], RIF, SR, QQ)]), ('one row', lambda: (matrix(RIF, [1, 2]).dimensions(), matrix(QQ[['t']], 2, [t, 1]).dimensions())),
             ('copies', lambda: [(lambda M, f: (setit(f(M), (0, 0), 0), M.list())[1])(matrix([[e, e]]), f) for e in (t, x, RIF(2), pi, 7) for f in (copy, lambda M: M.change_ring(M.base_ring()), lambda M: M.apply_map(lambda c: c))]), ('own list', lambda: (lambda l: (setit(matrix(QQ[['t']], l), (0, 0), 0), l)[1])([[t, t]])),
             ('lines and a map', lambda: (lambda M: (M.subdivide([], [1]), str(M.apply_map(lambda c: 2*c)))[1])(matrix([[x, 7]]))), ('space of series', lambda: (MatrixSpace(QQ[['t']], 1, 2)([t, 1]).list(), MatrixSpace(QQ[['t']], 2).one().list(), MatrixSpace(RIF, 1, 2).zero().list())),
             ('tower rref', lambda: (lambda M: (held(M.rref()), M.det(), M.inverse()*M == 1))(matrix([[L.gen(), 1], [1, L.gen()]]))), ('tower and base', lambda: held(matrix([[L.gen(), K.gen()]]))), ('tower vector', lambda: (vector([L.gen(), 1])/x).list()),
             ('series inverse', lambda: matrix([[1 + t, 1], [0, 1]]).inverse().list()), ('quotient det', lambda: (lambda w: matrix([[w, 1], [1, w]]).det())(QQ['z'].quotient(z^2 + 1, 'w').gen())), ('interval det', lambda: matrix([[RIF(2), 1], [1, 3]]).det()),
             ('invertible over quotients', lambda: [matrix([[f, 7], [0, 1]]).is_invertible() for g in (z^2, z^2 + 1) for f in (lambda q: (q, 1 + q, q - q))(QQ['z'].quotient(g, 's').gen())]), ('invertible over x^2 = 0', lambda: (lambda Q: [matrix([[f, 7], [0, 1]]).is_invertible() for f in (Q.gen(0), Q.gen(1), 1 + Q.gen(0), Q(2))])(QQ['x', 'y'].quotient(QQ['x', 'y'].gen(0)^2, names=('u', 'v')))), ('latex', lambda: str(latex(matrix([[RIF(1/3), 7]]))).split()),
             ('continued fraction', lambda: (QQ(continued_fraction(3/2)), matrix(QQ, [[continued_fraction(17/5), 1]]))), ('group algebra', lambda: (lambda v: (v, v[1] + v[1]))(vector([SymmetricGroup(3).algebra(QQ).one(), 7]))), ('points', lambda: vector([EllipticCurve('37a').gens()[0], 7])), ('permutations', lambda: matrix(2, 2, SymmetricGroup(3).gen(0))),
             ('poly xy', lambda: QQ['x', 'y'](0.1) + 1), ('poly xy inf', lambda: QQ['x', 'y'](float('inf')))]: ask(n, f)
