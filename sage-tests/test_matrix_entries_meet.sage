# Sage 10.10: == of matrices and vectors over two rings (False where no ring has both), what is computed from a p-adic
# vector made by arithmetic, p-adic numbers read into ZZ and QQ by every constructor, and spaces of vectors: equal when
# they have the same span, and which vectors are in them. 'refused' is any exception.
# SKIP: rows recorded in test_matrix_entries_meet.deviations.md.
SKIP = set('''
x_Z0_AL x_Z1_AL x_Z2_AL x_Q0_AL x_Q1_AL x_Q2_AL x_A0_AL x_A1_AL x_A2_AL m_W_RR i_W m_W2_RR i_W2 m_Z_RR i_Z m_Ux_RR i_Ux v_I2_K v_I2_J v_I2_QQ m_K_RIF v_K_RIF
i_K v_E_I2 v_AA_X v_AA_Zx v_AA_Rz v_AA_Fx v_AA_Mpq m_RR_W v_RR_W m_RR_W2 v_RR_W2 m_RR_Z v_RR_Z m_RR_Ux v_RR_Ux i_RR m_RIF_K i_RIF p_chr_id p_chr_A*b p_chr_b*B
p_chr_solve p_chr_left p_chr_M*b p_chr_dot p_chr_b+w in_W_ker_RDF in_W_ker_K in_W_ker_K7 in_W_ker_Zp in_W_full_RDF in_W_full_K in_W_full_K7 in_W_full_Zp
in_W_k3_RDF in_W_k3_K in_W_k3_K7 in_W_k3_Zp in_W_g_RDF in_W_g_K in_W_g_K7 in_W_g_Zp in_W_row3_RDF in_W_row3_K in_W_row3_K7 in_W_row3_Zp in_K_ker_GF49
in_K_ker_Zz in_K_ker_Qz in_K_ker_Qt in_K_full_GF49 in_K_full_Zz in_K_full_Qz in_K_full_Qt in_K_k3_GF49 in_K_k3_Zz in_K_k3_Qz in_K_k3_Qt in_K_g_GF49 in_K_g_Zz
in_K_g_Qz in_K_g_Qt in_K_row3_GF49 in_K_row3_Zz in_K_row3_Qz in_K_row3_Qt in_RIF_ker_AA in_RIF_ker_Zz in_RIF_ker_Qz in_RIF_ker_Qt in_RIF_ker_Qxy in_RIF_ker_Ut
in_RIF_full_L in_RIF_full_AA in_RIF_full_Zz in_RIF_full_Qz in_RIF_full_Qt in_RIF_full_Qxy in_RIF_full_Ut in_RIF_full_RIF in_RIF_k3_L in_RIF_k3_AA in_RIF_k3_Zz
in_RIF_k3_Qz in_RIF_k3_Qt in_RIF_k3_Qxy in_RIF_k3_Ut in_RIF_row3_L in_RIF_row3_AA in_RIF_row3_Zz in_RIF_row3_Qz in_RIF_row3_Qt in_RIF_row3_Qxy in_RIF_row3_Ut
s_L3_row_space s_L3_column_space s_L3_right_kernel s_L3_left_kernel s_L3_eq1 s_L3_eq2 s_L3_ne s_L3_eqr s_L3_eqs s_L3_eqx s_L3_in s_L3_inp s_L3_inr s_L3_ink
s_L3_inother s_L3_ingf s_L5_row_space s_L5_column_space s_L5_right_kernel s_L5_left_kernel s_L5_eq1 s_L5_eq2 s_L5_ne s_L5_eqr s_L5_eqs s_L5_eqx s_L5_in
s_L5_inp s_L5_inr s_L5_ink s_L5_inother s_L5_ingf s_L6_row_space s_L6_column_space s_L6_right_kernel s_I2_row_space s_I2_eqs s_I2_inr s_R0_row_space
v_AA_t v_AA_Zt
'''.split())
def ask(n, f):
    if n.replace(' ', '_') in SKIP: return
    try: r = str(f())
    except Exception: r = 'refused'
    print(n + ' | ' + r.replace('\n', '/'))
def one(f):
    try: r = f()
    except Exception: return 'r'
    return {True: 'T', False: 'F'}.get(r, '?')

# --- == over each pair of rings: the entries 1, a generator and 1/2 against the same ones of the other ring
R.<x> = QQ[]
Zx = ZZ['x']; Rz = QQ['z']; Rw = QQ['w']; Zz = ZZ['z']
W = Rw.quotient(Rw.0^2+1, 'w'); W2 = Rw.quotient(Rw.0^2, 'w'); Z2 = Zz.quotient(Zz.0^2-2, 'z'); Zq = Rz.quotient(Rz.0^2-2, 'z'); Ux = R.quotient(x^2-3, 'u')
G7 = GF(7)['z']; Zg = G7.quotient(G7.0^2-3, 'z')
K = NumberField(x^2-2, 'a'); E = QuadraticField(2, 's'); J = QuadraticField(-1, 'j'); C5 = CyclotomicField(5)
M2 = QQ['p,q']; I2 = M2.quotient(M2.ideal(M2.0^2+1, M2.1^2-2), 'pp,qq')
rings = [('W', W), ('W2', W2), ('Z', Z2), ('Ux', Ux), ('I2', I2), ('K', K), ('E', E), ('J', J), ('ZZ', ZZ), ('QQ', QQ), ('SR', SR), ('AA', AA), ('QQbar', QQbar),
 ('RR', RR), ('RDF', RDF), ('CC', CC), ('CDF', CDF), ('GF7', GF(7)), ('Z6', Zmod(6)), ('GF5', GF(5)), ('Qp', Qp(5)), ('Zp', Zp(5)),
 ('X', R), ('Zx', Zx), ('Rz', Rz), ('Fx', R.fraction_field()), ('Mpq', M2),
 ('t', PowerSeriesRing(QQ, 't')), ('Zt', PowerSeriesRing(ZZ, 't')), ('Lt', LaurentSeriesRing(QQ, 't')), ('G7t', PowerSeriesRing(GF(7), 't')), ('Kt', PowerSeriesRing(K, 't')), ('Qt', PowerSeriesRing(Qp(5), 't')),
 ('RIF', RIF)]
L = {}
for n, P in rings:
    E = [[P(1), P(0), P(0), P(1)]]
    if P is not SR and hasattr(P, 'gen') and n not in ('ZZ', 'QQ', 'RIF', 'RR', 'RDF', 'AA', 'CC', 'CDF', 'QQbar'): E.append([P.gen(0), P(1), P(0), P(1)])
    try: E.append([P(1/2), P(0), P(0), P(1/2)])
    except Exception: pass
    L[n] = E
for n, P in rings:
    for m, Q in rings:
        ask('m %s %s' % (n, m), lambda: ''.join(one(lambda: matrix(P, 2, 2, a) == matrix(Q, 2, 2, b)) for a in L[n] for b in L[m]))
        if n < m: ask('v %s %s' % (n, m), lambda: ''.join(one(lambda: vector(P, a) == vector(Q, b)) for a in L[n] for b in L[m]))
    ask('i %s' % n, lambda: ''.join(one(lambda: matrix(P, 2, 2, L[n][0]) in [identity_matrix(Q, 2)]) for m, Q in rings))

# --- classes of polynomials in x beside series in x: by a modulus f with f(0) != 0 all series are 0
for n, B in (('Z', ZZ), ('Q', QQ), ('5', GF(5)), ('25', GF(25, 'c')), ('A', AA)):
    p = PolynomialRing(B, 'x').gen()
    for m, C in (('Z', ZZ), ('Q', QQ), ('5', GF(5)), ('A', AA)):
        for k, f in enumerate((p^2 - 2, p^3 + p + 1, p - 1)):
            Y = p.parent().quotient(f)
            for U in (PowerSeriesRing(C, 'x'), LaurentSeriesRing(C, 'x')):
                e = [[0, 0], [1, 0], [2, 1]]
                ask('x %s%s %s%s' % (n, k, m, 'UL'[U.is_field()]), lambda: ''.join(one(lambda: vector(Y, a) == vector(U, b)) + one(lambda: matrix(Y, [a]) == matrix(U, [b])) for a in e for b in e))

# --- a p-adic vector made by arithmetic, beside matrices
def show(v):
    if hasattr(v, 'rows') or hasattr(v, 'dot_product'): return '%s %s' % (v.base_ring(), v.list())
    return '%s %s' % (v.parent(), v)
K = Qp(5, 6); Z = Zp(5, 6); r = K(6).sqrt(); s = Z(6).sqrt()
v = vector(K, [r, 2]); u = vector(Z, [s, 5]); A = matrix(QQ, [[1, 2], [3, 5]]); B = matrix(ZZ, [[1, 2], [3, 7]]); M = matrix(K, [[r, 1], [2, 3]]); N = matrix(Z, [[s, 1], [2, 4]]); w = vector(QQ, [1/2, 3]); z = vector(ZZ, [1, 2])
ways = [('v', lambda: v), ('u', lambda: u), ('2v', lambda: 2*v), ('v2', lambda: v*2), ('2u', lambda: 2*u), ('u/2', lambda: u/2), ('v/2', lambda: v/2), ('hv', lambda: (1/2)*v), ('hu', lambda: (1/2)*u), ('rv', lambda: r*v), ('vr', lambda: v*r), ('ru', lambda: r*u), ('rz', lambda: r*z), ('wr', lambda: w*r), ('sw', lambda: s*w), ('sz', lambda: s*z), ('v+v', lambda: v+v), ('v-v', lambda: v-v), ('v+z', lambda: v+z), ('z+v', lambda: z+v), ('w-v', lambda: w-v), ('w+u', lambda: w+u), ('z-u', lambda: z-u), ('u+v', lambda: u+v), ('-v', lambda: -v), ('-u', lambda: -u), ('Av', lambda: A*v), ('Bv', lambda: B*v), ('Bu', lambda: B*u), ('Au', lambda: A*u), ('vA', lambda: v*A), ('uB', lambda: u*B), ('Mz', lambda: M*z), ('wM', lambda: w*M), ('Nw', lambda: N*w), ('Mv', lambda: M*v), ('v[:]', lambda: v[:]), ('2v[:]', lambda: (2*v)[:]), ('slice', lambda: vector(K, [1, r, 2])[1:]), ('sl2', lambda: (3*vector(K, [1, r, 2]))[1:]), ('row', lambda: M.row(0)), ('col', lambda: M.column(1)), ('M[0]', lambda: M[0]), ('rows', lambda: M.rows()[1]), ('cols', lambda: N.columns()[0]), ('Nrow', lambda: N[1]), ('list', lambda: vector([r, 2])), ('list0', lambda: vector([2, r])), ('listh', lambda: vector([1/2, s])), ('tup', lambda: vector((s, 1))), ('copy', lambda: copy(2*v)), ('sum', lambda: sum([v, z, v])), ('0v', lambda: 0*v), ('neg2', lambda: -(2*v)+v), ('chr', lambda: z.change_ring(K)), ('kerb', lambda: matrix(K, [[1, r]]).right_kernel().basis()[0]), ('diag', lambda: vector(M.diagonal())), ('cross', lambda: vector(K, [1, r, 2]).cross_product(vector(ZZ, [1, 2, 3]))[1:]), ('sol', lambda: M.solve_right(z)), ('gen', lambda: vector(r*i for i in (1, 2))), ('dict', lambda: vector(K, {0: r, 1: 3})), ('AsV', lambda: (A*(2*v))[0:2]), ('iadd', lambda: (lambda q: q.__add__(v))(2*v))]
ops = [('id', lambda b: b), ('A*b', lambda b: A*b), ('b*B', lambda b: b*B), ('solve', lambda b: A.solve_right(b)), ('left', lambda b: A.solve_left(b)), ('M*b', lambda b: M*b), ('dot', lambda b: b*w), ('b+w', lambda b: b+w)]
for n, f in ways:
    for o, g in ops: ask('p %s %s' % (n, o), lambda: show(g(f())))

# --- p-adic numbers in ZZ and QQ
for K in (Qp(5,6),Zp(5,6)):
  for nm,x in (('m1',K(-1)),('O',K(0,3)),('p',K(K.prime())),('half',K(1/3)),('m13',K(-7/3)),('sq',K(1+K.prime()^3).sqrt() if K.prime()!=2 else K(17).sqrt()),('O1',K(1,1)),('inv2',K(3)/K.prime()^2)):
    for bn,B in (('ZZ',ZZ),('QQ',QQ)):
        t='c %s%s%s %s '%(K.prime(),'f' if K.is_field() else 'r',nm,bn)
        ask(t+'conv',lambda: B(x))
        ask(t+'list',lambda: matrix(B,[[x,1]]))
        ask(t+'flat',lambda: matrix(B,1,2,[x,1]))
        ask(t+'fun',lambda: matrix(B,1,2,lambda i,j: x if j==0 else 1))
        ask(t+'funall',lambda: matrix(B,2,2,lambda i,j: x))
        ask(t+'dict',lambda: matrix(B,1,2,{(0,0):x}))
        ask(t+'sc',lambda: matrix(B,2,2,x))
        ask(t+'diag',lambda: diagonal_matrix(B,[x,1]))
        ask(t+'space',lambda: MatrixSpace(B,1,2)([x,1]))
        ask(t+'spacesc',lambda: MatrixSpace(B,2)(x))
        ask(t+'cr',lambda: matrix([[x,x]]).change_ring(B))
        ask(t+'mm',lambda: matrix(B,matrix([[x,x]])))
        def st():
            A=matrix(B,1,2); A[0,0]=x; return A
        ask(t+'set',st)
        def ss():
            A=matrix(B,2,2); A[0]=[x,x]; return A
        ask(t+'setrow',ss)
        ask(t+'map',lambda: matrix(B,[[1,2]]).apply_map(lambda e: x*e, B))
        ask(t+'rows',lambda: matrix(B,[vector([x,x])]))
        ask(t+'cols',lambda: column_matrix(B,[[x,1]]))
        ask(t+'ident',lambda: identity_matrix(B,2)*0+matrix(B,2,2,[x,0,0,x]))

# --- spaces: the bases, equality and membership
Ls=LaurentSeriesRing(QQ,'t'); G=LaurentSeriesRing(GF(5),'t'); W=QQ['z'].quotient(QQ['z'].0^2+1); W7=GF(7)['z'].quotient(GF(7)['z'].0^2+1); K=Qp(5,6); K7=Qp(7,4)
B=[('L',Ls),('G',G),('W',W),('W7',W7),('K',K),('RIF',RIF)]
V=[('ZZ',ZZ),('QQ',QQ),('GF7',GF(7)),('GF49',GF(49,'b')),('Z49',Integers(49)),('GF5',GF(5)),('Z6',Integers(6)),('RR',RR),('RDF',RDF),('CC',CC),('CDF',CDF),('SR',SR),('L',Ls),('G',G),('W',W),('W7',W7),('K',K),('K7',K7),('Zp',Zp(5,6)),('AA',AA),('QQb',QQbar),('Zz',ZZ['z']),('Qz',QQ['z']),('Qt',QQ['t']),('Gz',GF(7)['z']),('G5t',GF(5)['t']),('Qxy',QQ['x','y']),('Ut',QQ[['t']]),('G5U',GF(5)[['t']]),('RIF',RIF),('NF',QuadraticField(-1)),('NF2',QuadraticField(2)),('F',QQ['t'].fraction_field()),('Fz',QQ['z'].fraction_field())]
for b,R in B:
    S={'ker':lambda: matrix([[R(1),R(2)]]).right_kernel(),'full':lambda: matrix([[R(1),R(0)],[R(1),R(1)]]).row_space(),'k3':lambda: matrix([[R(1),R(3)]]).right_kernel(),'g':lambda: matrix([[R.gen(),R(1)]]).right_kernel(),'row3':lambda: matrix([[R(3),R(1)]]).row_space()}
    for s in S:
        if s == 'g' and b == 'RIF': continue
        for v,T in V:
            row = []
            for en,e in (('0',lambda:[T(0),T(0)]),('a',lambda:[T(2),T(-1)]),('b',lambda:[T(3),T(-1)]),('c',lambda:[T(3),T(1)]),('g',lambda:[T(1),-T.gen()]),('h',lambda:[T.gen(),T(2)]),('q',lambda:[T(1),T(-1/3)]),('d',lambda: [T(0.1),T(0.1)])):
                if en in 'gh' and v in ('ZZ','RR','RDF','RIF'): continue
                try: w=vector(T,e())
                except Exception: continue
                row.append(one(lambda: w in S[s]()))
            ask('in %s %s %s'%(b,s,v), lambda: ''.join(row))
        ask('in %s %s obj'%(b,s), lambda: ''.join(one(lambda: x in S[s]()) for x in (0,QQ(0),1,R(0),R(1),[0,0],[2,-1],(0,0),[R(2),R(-1)],vector([0,0,0]),matrix([[0,0]]))))
R = QQ[['t']]; t = R.gen(); L = LaurentSeriesRing(QQ, 't'); l = L.gen(); Q = QQ['z'].quotient(QQ['z'].0^2+1); q = Q.gen(); Q2 = QQ['z'].quotient(QQ['z'].0^2); G = GF(5)[['t']]; ZT = ZZ[['t']]; ZL = LaurentSeriesRing(ZZ, 't'); Z2 = ZZ['z'].quotient(ZZ['z'].0^2-2); P = QQ['x']; x = P.gen(); F = P.fraction_field()
rows = {'L': (L, [[[l,1]], [[1/l,1]], [[1,2]], [[1,l],[l,l^2]], [[1,2],[3,4]], [[0,0]], [[1+l,1,l]]]), 'Q': (Q, [[[q,1]], [[1,2]], [[1,q,0],[q,-1,1]], [[1,2],[3,4]], [[0,0]], [[2*q+1,1,q]]]), 'I': (RIF, [[[1,2]], [[0.5,1]], [[1,2],[3,4]]])}
for n in rows:
    B, Ms = rows[n]
    for i, m in enumerate(Ms):
        k = '%s%d ' % (n, i)
        try: M = matrix(B, m)
        except Exception: continue
        for o in ('row_space', 'column_space', 'right_kernel', 'left_kernel'): ask('s ' + k + o, lambda: (getattr(M, o)().base_ring(), getattr(M, o)().basis_matrix().list()))
        ask('s ' + k + 'eq1', lambda: M.right_kernel(basis='pivot') == M.right_kernel())
        ask('s ' + k + 'eq2', lambda: M.right_kernel() == M.right_kernel(basis='pivot'))
        ask('s ' + k + 'ne', lambda: M.right_kernel() != M.right_kernel(basis='pivot'))
        ask('s ' + k + 'eqr', lambda: M.right_kernel() == M.right_kernel())
        ask('s ' + k + 'eqs', lambda: M.row_space() == (2*M).row_space())
        ask('s ' + k + 'eqx', lambda: M.row_space() == M.right_kernel())
        ask('s ' + k + 'in', lambda: [v in M.right_kernel() for v in M.right_kernel(basis='pivot').basis()])
        ask('s ' + k + 'inp', lambda: [v in M.right_kernel(basis='pivot') for v in M.right_kernel().basis()])
        ask('s ' + k + 'inr', lambda: [v in M.row_space() for v in M.rows()])
        ask('s ' + k + 'ink', lambda: [v in M.right_kernel(basis='pivot') for v in M.rows()])
        ask('s ' + k + 'inother', lambda: vector(QQ, range(M.ncols())) in M.right_kernel(basis='pivot'))
        ask('s ' + k + 'ingf', lambda: vector(GF(7), range(M.ncols())) in M.right_kernel(basis='pivot'))
ask('s R0 row_space', lambda: (matrix([[t, 1]]).row_space().base_ring(), matrix([[t, 1]]).row_space().basis_matrix().list()))
W = QQ['z'].quotient(QQ['z'].0^2 + 1); z = W.gen()
for n, e in (('0', [0, 1]), ('2', [2, -3]), ('h', [1/2, 1]), ('z', [z, 1])):
    for P in (QQ['x', 'y'], QQ['z', 'y'], QQ['x']): ask('cr %s %s' % (n, P), lambda: show(matrix(W, [e]).change_ring(P)))
