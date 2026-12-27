# Sage 10.10: matrices over series, quotient rings, intervals and Qp beside numbers, elements, matrices and vectors of
# other rings: where they meet, what is refused, ==, and what is computed from them. 'refused' is any exception.
# SKIP: rows recorded in test_matrix_entries_ops.deviations.md.
SKIP = set('''
m2_11 t6_Us_mp t6_T_mp t6_RIF_cp t6_RIF_mp p_SR== p_pred p_aug p_st 3b pow1 MZZ/cL MZZ/cLT MZZ/cQi MZZ/cRIF MZZ+cRIF MZZ+cAA MQQ/cL MQQ/cLT MQQ/cQi
MQQ/cRIF MQQ+cRIF MQQ+cAA vU*MU MU*vU MU/cU vU*MUZ MU*vUZ MU/cUZ MU==cUZ MU*cT vU*ML MU/cL MU==cL MU*cLT MU/cLT MU==cQi U+RIF U*RIF vU+RIF vU.RIF
vU*MRIF MU*vRIF cU*MRIF MU*cRIF MU/cRIF MU+cRIF cU*vRIF MU==cRIF MU/cG U+AA U*AA vU+AA vU*MAA MU*vAA cU*MAA MU/cAA MU+cAA cU*vAA MU==cAA U==K U+K U*K
vU==K cU*MK MU/cK MU+cK MU==cK vUZ*MU MUZ*vU MUZ==cU vUZ*MUZ MUZ*vUZ MUZ/cUZ vUZ*MT MUZ*vT MUZ==cT vUZ*ML MUZ/cL MUZ==cL vUZ*MLT MUZ/cLT MUZ==cLT
MUZ==cQi MUZ==cQ5 UZ+RIF UZ*RIF vUZ+RIF vUZ.RIF vUZ*MRIF MUZ*vRIF cUZ*MRIF MUZ*cRIF MUZ/cRIF MUZ+cRIF cUZ*vRIF MUZ==cRIF UZ+G UZ*G vUZ.G vUZ*MG MUZ*vG
cUZ*MG MUZ/cG MUZ+cG MUZ==cG UZ+AA UZ*AA vUZ+AA vUZ*MAA MUZ*vAA cUZ*MAA MUZ/cAA MUZ+cAA cUZ*vAA MUZ==cAA UZ==K UZ+K UZ*K vUZ==K cUZ*MK MUZ/cK MUZ+cK
MUZ==cK MT/cZZ cT*vQQ cT*MU cT*vU vT*MUZ MT*vUZ MT/cUZ MT==cUZ vT*MT MT*vT MT/cT cT*ML cT*vL vT*MLT MT/cLT MT==cLT MT==cQ5 T+G T*G vT.G vT*MG MT*vG
cT*MG MT/cG MT+cG ML*vU ML/cU ML==cU ML*vUZ ML/cUZ ML==cUZ ML*cT ML/cL ML*cLT ML/cLT ML==cQi L+RIF L*RIF vL+RIF vL.RIF vL*MRIF ML*vRIF cL*MRIF ML*cRIF
ML/cRIF ML+cRIF cL*vRIF ML==cRIF ML/cG L+AA L*AA vL*MAA ML*vAA cL*MAA ML/cAA ML+cAA cL*vAA ML==cAA L==K L+K L*K vL*MK cL*MK ML/cK ML+cK ML==cK MLT/cZZ
cLT*vQQ cLT*MU cLT*vU MLT*vUZ MLT/cUZ MLT==cUZ MLT*vT MLT/cT MLT==cT cLT*ML cLT*vL MLT/cLT MLT==cQ5 LT+G LT*G vLT+G vLT.G vLT*MG MLT*vG cLT*MG MLT/cG
MLT+cG MQi==cU MQi==cUZ MQi==cL MQi/cQi Qi==RIF vQi==RIF MQi==cRIF Qi==AA Qi+AA Qi*AA vQi==AA vQi*MAA MQi*vAA cQi*MAA MQi/cAA MQi+cAA MQi==cAA Qi==K
Qi+K Qi*K vQi==K vQi+K vQi.K vQi*MK MQi*vK cQi*MK MQi*cK MQi/cK MQi+cK cQi*vK MQi==cK MQ5/cZZ MQ5==cUZ MQ5==cT MQ5==cLT Q5+G Q5*G vQ5+G vQ5.G vQ5*MG
MQ5*vG cQ5*MG MQ5/cG MQ5+cG cQ5*vG cRIF*MZZ cRIF*vZZ cRIF*MQQ cRIF*vQQ RIF+U RIF*U vRIF+U vRIF.U vRIF*MU MRIF*vU cRIF*MU MRIF*cU MRIF+cU cRIF*vU
MRIF==cU RIF+UZ RIF*UZ vRIF+UZ vRIF.UZ vRIF*MUZ MRIF*vUZ cRIF*MUZ MRIF*cUZ MRIF+cUZ cRIF*vUZ MRIF==cUZ RIF+L RIF*L vRIF+L vRIF.L vRIF*ML MRIF*vL
cRIF*ML MRIF*cL MRIF/cL MRIF+cL cRIF*vL MRIF==cL RIF==Qi vRIF==Qi MRIF==cQi cRIF*MRIF MRIF/cRIF MRIF+cRIF cRIF*vRIF RIF==AA vRIF==AA vRIF*MAA cRIF*MAA
MRIF/cAA MRIF+cAA cRIF*vAA MRIF==cAA vRIF==K MRIF==cK cG*vU G+UZ G*UZ vG+UZ vG.UZ vG*MUZ MG*vUZ MG*cUZ MG+cUZ MG==cUZ G+T G*T vG+T vG.T vG*MT MG*vT
MG*cT MG+cT G+LT G*LT vG+LT vG.LT vG*MLT MG*vLT MG*cLT MG/cLT MG+cLT G+Q5 G*Q5 vG+Q5 vG.Q5 vG*MQ5 MG*vQ5 MG*cQ5 MG+cQ5 AA+U AA*U vAA*MU MAA*vU MAA*cU
MAA+cU MAA==cU AA+UZ AA*UZ vAA*MUZ MAA*vUZ MAA*cUZ MAA+cUZ MAA==cUZ AA+L AA*L vAA*ML MAA*vL MAA*cL MAA/cL MAA+cL MAA==cL AA==Qi AA+Qi AA*Qi vAA==Qi
vAA*MQi MAA*vQi MAA*cQi MAA/cQi MAA+cQi MAA==cQi AA==RIF vAA==RIF vAA+RIF vAA.RIF vAA*MRIF MAA*vRIF MAA*cRIF MAA/cRIF MAA+cRIF MAA==cRIF AA==K vAA==K
MAA==cK K==U K+U K*U vK==U vK*MU MK*cU MK+cU K==UZ K+UZ K*UZ vK==UZ vK*MUZ MK*cUZ MK+cUZ K==L K+L K*L vK*ML MK*vL MK*cL MK/cL MK+cL K==Qi K+Qi K*Qi
vK==Qi vK+Qi vK.Qi vK*MQi MK*vQi cK*MQi MK*cQi MK/cQi MK+cQi cK*vQi vK==RIF vK==AA k_Laurent_Series_Ring_in_t_over_Rational_Field_rk2
k_Laurent_Series_Ring_in_t_over_Rational_Field_rs k_Power_Series_Ring_in_t_over_Rational_Field_rk k_Power_Series_Ring_in_t_over_Rational_Field_rk2
k_Power_Series_Ring_in_t_over_Rational_Field_rs k_Power_Series_Ring_in_t_over_Rational_Field_b k_Power_Series_Ring_in_t_over_Rational_Field_dim
k_Real_Interval_Field_with_53_bits_of_precision_rk k_Real_Interval_Field_with_53_bits_of_precision_rk2
k_Real_Interval_Field_with_53_bits_of_precision_rs k_Real_Interval_Field_with_53_bits_of_precision_b
k_Real_Interval_Field_with_53_bits_of_precision_cp2 k_5-adic_Field_with_capped_relative_precision_6_rk2
k_5-adic_Field_with_capped_relative_precision_6_rs p_Q_1_inv p_Q_9_inv p_Q_10_inv p_Q_11_rank p_Q_11_unit p_Q_11_solve p_Q_11_left p_Q_11_ker
p_Q_13_det p_Q_15_inv p_Q_15_det p_Q_15_solve p_Q_15_left p_Q_18_det p_Q_19_det p_Z_0_rank p_Z_0_unit p_Z_1_rank p_Z_1_unit p_Z_2_solve p_Z_2_left
p_Z_3_rank p_Z_3_unit p_Z_4_rank p_Z_4_unit p_Z_5_rank p_Z_5_unit p_Z_6_rank p_Z_6_unit p_Z_7_rank p_Z_7_unit p_Z_8_rank p_Z_8_unit p_Z_9_inv
p_Z_9_rank p_Z_9_unit p_Z_10_rank p_Z_10_unit p_Z_11_rank p_Z_11_unit p_Z_12_rank p_Z_12_unit p_Z_13_inv p_Z_13_rank p_Z_13_unit p_Z_13_solve
p_Z_14_rank p_Z_14_unit p_Z_15_rank p_Z_15_unit p_Z_16_rank p_Z_16_unit p_Z_17_rank p_Z_17_unit p_Z_18_inv p_Z_18_rank p_Z_18_unit p_Z_18_solve
p_Z_18_left p_Z_19_rank p_Z_19_unit p_Z_20_rank p_Z_20_unit p_Z_21_rank p_Z_21_unit p_Z_22_rank p_Z_22_unit p_Z_23_rank p_Z_23_unit'''.split())
def ask(n, f):
    if n.replace(' ', '_') in SKIP: return
    try: r = f()
    except Exception: r = 'refused'
    print(n, '|', ' '.join(str(r).split())[:400], flush=True)

# --- numbers, constructors, assignments
T = GF(5)[['t']]; t = T.gen(); P = QQ['z']; z = P.gen(); U = QQ[['z']]; u = U.gen(); L = LaurentSeriesRing(QQ, 'z'); l = L.gen(); Q = P.quotient(z^2, 's')
R5 = Qp(5, 6); Z5 = Zp(5, 6); A = matrix(QQ, [[1, 2], [3, 4]]); AZ = matrix(ZZ, [[1, 2], [3, 4]])
def br(M): return (M.list(), M.base_ring())
ask('m2 1', lambda: br(R5(6).sqrt()*AZ)); ask('m2 2', lambda: br((R5(0) + O(5^3))*AZ)); ask('m2 3', lambda: br(AZ*R5(6).sqrt())); ask('m2 4', lambda: br(Z5(6).sqrt()*AZ)); ask('m2 5', lambda: br(Z5(6).sqrt()*A)); ask('m2 6', lambda: br(A*Z5(2)))
ask('m2 7', lambda: br(R5(2)*matrix(QQ, [[1/5, 2]]))); ask('m2 8', lambda: br(AZ + R5(2))); ask('m2 9', lambda: br(R5(2) - AZ)); ask('m2 10', lambda: br(AZ/R5(5))); ask('m2 11', lambda: br(AZ/Z5(5)))
ask('m2 v1', lambda: br(R5(2)*vector([1, 2]))); ask('m2 v2', lambda: br(vector(QQ, [1, 1/5])*Z5(2))); ask('m2 v3', lambda: br(vector([1, 2])/R5(5))); ask('m2 v4', lambda: br(R5(0, 3)*vector([1, 2])))
Rs = [('Us', QQ[['t']]), ('T', T), ('L', LaurentSeriesRing(QQ, 't')), ('Qi', P.quotient(z^2 + 1, 'w')), ('RIF', RIF), ('P', P), ('LT', LaurentSeriesRing(GF(5), 't'))]
for n, R in Rs:
    ask('t6 %s cp' % n, lambda: (lambda f: (f, f.parent()))(A.change_ring(R).charpoly()))
    ask('t6 %s mp' % n, lambda: (lambda f: (f, f.parent()))(A.change_ring(R).minpoly()))
    ask('t6 %s be' % n, lambda: (lambda M: (M.base_extend(R) == M, M.base_extend(R).base_ring() == R))(A.change_ring(R)))
    ask('t6 %s be0' % n, lambda: A.base_extend(R).base_ring() == R)
B = A.change_ring(R5)
for n, f in {'B==A': lambda: (B == A, A == B, B != A, A != B, B in [A], A in [B], B == AZ, B == 1, B - A == 0, B == 2*A), 'v*B': lambda: br(vector([1, 2])*B), 'vQ*B': lambda: br(vector(QQ, [1/5, 2])*B), 'vK*B': lambda: br(vector(R5, [1, 2])*B), 'vK*A': lambda: br(vector(R5, [1, 2])*A), 'A*vK': lambda: br(A*vector(R5, [1, 2])), 'B*v': lambda: br(B*vector([1, 2])), 'sym': lambda: (B.is_symmetric(), matrix(R5, [[1, 2], [2, 1]]).is_symmetric()), 'rank': lambda: (B.rank(), B.is_invertible(), B.is_singular(), B.nullity(), B.pivots()), 'rk': lambda: B.right_kernel(), 'B0': lambda: (B[0], B.rows(), B.column(0), B[:, 1], B[-1], B[0, 1]), 'inv': lambda: B.inverse(), 'solve': lambda: (B.solve_right(vector([1, 2])), B.solve_left(vector([1, 2]))), 'A+B': lambda: br(A + B), 'A-B': lambda: br(A - B), 'A*B': lambda: br(A*B), 'B*A': lambda: br(B*A), 'QB': lambda: br(matrix(QQ, B)), 'ZB': lambda: br(matrix(ZZ, B)), 'cQ': lambda: br(B.change_ring(QQ)), 'mrows': lambda: br(matrix(B.rows())), 'im': lambda: (B.image().dimension(), B.right_kernel().dimension()), 'minp': lambda: B.minpoly(), 'm2': lambda: B^-2, 'half': lambda: B/2, 'A/B': lambda: br(A/B), 'B/A': lambda: br(B/A), '1/B': lambda: br(1/B), 'solveA': lambda: br(A.solve_right(vector(R5, [1, 2]))), 'dot': lambda: (vector(R5, [1, 2])*vector([1, 2]), vector([1, 2]).dot_product(vector(R5, [1, 2]))), 'vv': lambda: br(vector(R5, [1, 2]) + vector([1, 2])), 'v==': lambda: (vector(R5, [1, 2]) == vector([1, 2]), vector([1, 2]) == vector(R5, [1, 2])), 'par': lambda: vector(R5, [1, 2]).parent(), 'SR': lambda: matrix(SR, [[x, 1], [1, 1]])*B, 'SR==': lambda: matrix(SR, [[x, 1], [1, 1]]) == B, 'G': lambda: matrix(GF(5), [[1, 2], [3, 4]])*B, 'G=': lambda: matrix(GF(5), [[1, 2], [3, 4]]) == B, 'Q7': lambda: B*matrix(Qp(7, 3), [[1, 2], [3, 4]]), 'Q7=': lambda: B == matrix(Qp(7, 3), [[1, 2], [3, 4]]), 'pred': lambda: matrix(R5, 2, 2, [1, 2, 2, 4]).rank(), 'aug': lambda: B.augment(A), 'st': lambda: B.stack(A), 'set': lambda: (B.is_mutable(), B.set_immutable(), B.is_mutable())}.items(): ask('p ' + n, f)
ask('str2', lambda: matrix([['2', z]])); ask('str3', lambda: matrix([['2', Q.gen()]]))
ask('1a', lambda: matrix([[None, t]])); ask('1b', lambda: matrix([['1', t]])); ask('1c', lambda: vector(['1', t])); ask('1d', lambda: matrix([[(1, 2), t]]))
ask('2a', lambda: br(vector(U, [l]))); ask('2b', lambda: vector(U, [1/(1 + z)])[0][3])
def seta(v, k, x): v[k] = x; return (br(v), v[k].parent() == v.base_ring())
ask('2c', lambda: seta(vector(U, [0]), 0, l)); ask('2d', lambda: seta(vector(U, [0]), 0, 1/(1 + z))); ask('2e', lambda: seta(vector(U, [0]), 0, 1/l)); ask('2f', lambda: seta(matrix(U, 1, 1), (0, 0), 1/(1 + z)))
def m3(x): M = matrix([[RIF(2), pi]]); M[0, 1] = x; return (M.base_ring(), 3*M[0, 1] - 1)
ask('3', lambda: m3(1/3)); ask('3b', lambda: m3(RIF(2))); ask('3c', lambda: m3(None))
for n, R in Rs + [('F', P.fraction_field()), ('Q', Q)]: ask('4 ' + n, lambda: br(block_matrix(R, [[matrix([[1]]), 0.1]], subdivide=False)))
ask('5a', lambda: br(matrix(ZZ, [[2, 3]]).apply_map(lambda c: ~c))); ask('5b', lambda: br(matrix(ZZ, [[2, 3]]).apply_map(lambda c: c/(c + c + c)))); ask('5c', lambda: (~2, ~5, ~(-3), ~True, ~(1/2), ~ZZ(4))); ask('5d', lambda: ~0); ask('5e', lambda: (lambda M: M[0, 0]/M[0, 1])(matrix(ZZ, [[2, 3]])))
def six(M): a = (parent(M[0, 0]) == T, M[0, 0] + 7); M[0, 0] = 7; return (a, M[0, 0] + 1)
ask('6', lambda: six(matrix(T, 1, 0)*matrix(T, 0, 1)))
ask('7', lambda: seta(vector([u, u]), 1, 1/z)); ask('8', lambda: matrix(ZZ, 0, 2).apply_map(lambda c: c/2, QQ).base_ring())
cf = continued_fraction(3/2)
ask('9a', lambda: vector(QQ, [cf])); ask('9b', lambda: matrix(QQ, 1, 1, lambda i, j: cf)); ask('9c', lambda: matrix(QQ, 1, 1, lambda i, j: SR(1/3))); ask('9d', lambda: matrix(ZZ, 1, 1, lambda i, j: 1/2)); ask('9e', lambda: matrix(ZZ, [[continued_fraction(2)]]))
ask('10a', lambda: seta(matrix([[z]]), (0, 0), cf)); ask('10b', lambda: vector(P, [cf])); ask('11', lambda: matrix(T, [[Q(7)]]))
ask('pow', lambda: [matrix([[1 + t, t], [0, 1]])^k for k in range(5)]); ask('pow1', lambda: (lambda M: (M^1 is M, M^1 == M))(matrix([[t]])))
ask('A*RIF', lambda: br(A*RIF(2))); ask('T', lambda: (lambda M: (br(M.T()), M.T(0).list()))(A.change_ring(LaurentSeriesRing(QQ, 't'))))
ask('Tim', lambda: [A.change_ring(R).image().dimension() for n, R in Rs[2:5]])
Qi = Rs[3][1]; ask('quo', lambda: (A.change_ring(Qi).LU(), A.change_ring(Qi).elementary_divisors(), matrix(QQ, [[2, 1], [1, 2]]).change_ring(Qi).jordan_form()))
ask('T==', lambda: (A.change_ring(T) == A, A == A.change_ring(T), AZ == A.change_ring(T), A.change_ring(U) == A, A in [A.change_ring(T)], A.change_ring(LaurentSeriesRing(GF(5), 't')) == A, A.change_ring(GF(5)['z']) == A, A.change_ring(T) == A.change_ring(GF(5))))

# --- two rings: ==, +, * of matrices, vectors and numbers
import operator
P = QQ['z']; z = P.gen()
Rs = [('ZZ', ZZ), ('QQ', QQ), ('U', QQ[['t']]), ('UZ', ZZ[['t']]), ('T', GF(5)[['t']]), ('L', LaurentSeriesRing(QQ, 't')), ('LT', LaurentSeriesRing(GF(5), 't')), ('Qi', P.quotient(z^2 + 1, 'w')), ('Q5', GF(5)['z'].quotient(GF(5)['z'].gen()^2, 'r')), ('RIF', RIF), ('G', GF(5)), ('AA', AA), ('K', Qp(5, 6))]
A = matrix(ZZ, [[1, 2], [3, 4]]); br = lambda c: (c.list(), c.base_ring())
for n, R in Rs:
    for m, S in Rs:
        a, b = A.change_ring(R), A.change_ring(S); u, v = lambda: vector(R, [1, 2]), lambda: vector(S, [1, 2])
        for k, f in (('%s==%s', lambda: a == b), ('%s+%s', lambda: br(a + b)), ('%s*%s', lambda: br(a*b)), ('v%s==%s', lambda: u() == v()), ('v%s+%s', lambda: br(u() + v())), ('v%s.%s', lambda: (u()*v(), parent(u()*v()))),
                     ('v%s*M%s', lambda: br(u()*b)), ('M%s*v%s', lambda: br(a*v())), ('c%s*M%s', lambda: br(R(2)*b)), ('M%s*c%s', lambda: br(a*S(2))), ('M%s/c%s', lambda: br(a/S(2))), ('M%s+c%s', lambda: br(a + S(2))), ('c%s*v%s', lambda: br(R(2)*v())), ('M%s==c%s', lambda: identity_matrix(R, 2)*R(2) == S(2))):
            ask(k % (n, m), f)

# --- kernels, row spaces, polynomials
A=matrix(QQ,[[1,2,3],[4,5,6],[7,8,9]]); K=Qp(5,6)
for R in (QQ['z'].quotient(polygen(QQ)^2+1,'w'), LaurentSeriesRing(QQ,'t'), QQ[['t']], RIF, K):
    B=A.change_ring(R); C=matrix(QQ,[[1,2,3],[4,5,7]]).change_ring(R)
    for n,f in dict(rk=lambda: C.right_kernel(), rk2=lambda: B.right_kernel(), rs=lambda: B.row_space(), b=lambda: (C.right_kernel().basis(), type(C.right_kernel().basis()[0][0])==type(R(1))), z=lambda: (B-B==0, C-C==0, C==0, C-C==0.0), cp=lambda: B[:2,:2].charpoly(0), cp2=lambda: B[:2,:2].charpoly('y'), cl=lambda: B.column([0,1]), j=lambda: C[:2,:2].jordan_form(QQ), dim=lambda: C.right_kernel().dimension()).items():
        ask('k %s %s' % (parent(R(1)), n), f)

# --- over Qp and Zp: inverses, ranks and solutions, with their precision
import random as rnd
rnd.seed(int(5))
def rel(A): return [(ZZ(x.lift()) if x.valuation() >= 0 else x.lift(), x.precision_absolute()) for x in A.list()]
for R, rn in ((Qp(5, 6), 'Q'), (Zp(5, 6), 'Z')):
    for t in range(24):
        n = 2 if t < 12 else 3
        L = [[int(rnd.choice([0, 1, 2, 3, 4, 5, 7, 10, 25, 30, 1])) for j in range(n)] for i in range(n)]
        pr = [[int(rnd.choice([3, 4, 5, 6, 9, 9])) for j in range(n)] for i in range(n)]
        A = matrix(R, [[R(L[i][j], pr[i][j]) if t % 4 else R(L[i][j]) for j in range(n)] for i in range(n)]); b = vector(R, [1, 2, 3][:n])
        for k, f in (('inv', lambda: rel(A.inverse())), ('det', lambda: (A.det().lift(), A.det().precision_absolute())), ('rank', lambda: (A.rank(), A.nullity(), A.pivots())), ('unit', lambda: (A.is_invertible(), A.is_singular())),
                     ('solve', lambda: rel(matrix(A.solve_right(b)))), ('left', lambda: rel(matrix(A.solve_left(b)))), ('ker', lambda: A.right_kernel()), ('sym', lambda: A.is_symmetric())):
            ask('p %s %s %s' % (rn, t, k), f)
