# The entries of matrices and block matrices where a number field, polynomial rings and other rings meet, as in
# Sage 10.10 (its base_ring() of a matrix of polynomials is the polynomial ring; here it is not recorded, so not asked).
def T(n, f):
    try: print(n, '|', f())
    except Exception as e: print(n, '|', type(e).__name__)
for nm, K in (("Q2", QuadraticField(2,'a')), ("C5", CyclotomicField(5,'a')), ("NF", NumberField(ZZ['z'].gen()^3-2,'a'))):
    a = K.gen(); x = K['x'].gen()
    T((nm,4), lambda: matrix([[a,x],[x,1-a]]).det() == a*(1-a)-x^2); T((nm,5), lambda: diagonal_matrix([a,x]).det()); T((nm,6), lambda: matrix(2,2,[a,x,x,1]).list()); T((nm,7), lambda: matrix([[x,a],[a,x]]).list())
    T((nm,10), lambda: block_matrix([[identity_matrix(2), matrix([[x,a],[a,x]])]], subdivide=False).list()); T((nm,11), lambda: (matrix([[a,x],[x,1-a]])[0,0] == a, vector([a, x])))
x = GF(7)['x'].gen(); A = matrix(ZZ,[[7,0],[0,7]]); B = matrix([[x,0],[0,x]])
T("b1", lambda: block_matrix([[A],[B]],subdivide=False).list()); T("b2", lambda: block_matrix([[A],[B]],subdivide=False)[0,0]==0)
T("b4", lambda: block_diagonal_matrix(A,B,subdivide=False).list()); T("b5", lambda: block_matrix([[A,B]])); T("b6", lambda: block_diagonal_matrix(A,B))
for R in (RDF, QQbar, SR, RR, CC, QQ, GF(5), GF(7), Zmod(14)):
    C = matrix(R,[[1,0],[0,1]]); T(("over",R), lambda: block_matrix([[C],[B]],subdivide=False).list()); T(("beside",R), lambda: block_diagonal_matrix(B,C,subdivide=False).list())
K = QuadraticField(2,'a')
E = [('1',1),('Kx',K['x'].gen()),('Qx',QQ['x'].gen()),('7x',GF(7)['x'].gen()),('1/7x',1/GF(7)['x'].gen()),('9x',GF(9,'u')['x'].gen()),('AA',AA(2)),('SR',SR.var('w')),('Kq',PowerSeriesRing(K,'q',4).gen())]
for m, s in E:
    for n, t in E:
        A = matrix([[s, 0], [0, s]]); B = matrix([[t, 1], [0, t]])
        T((m,n,'matrix'), lambda: matrix([[s, t], [t, 1]]).list()); T((m,n,'diagonal'), lambda: diagonal_matrix([s, t]).list()); T((m,n,'above'), lambda: block_matrix([[A], [B]], subdivide=False).list())
        T((m,n,'block diagonal'), lambda: block_diagonal_matrix(A, B, subdivide=False).list()); T((m,n,'scalar block'), lambda: block_matrix([[A, t], [0, 1]], subdivide=False).list())
