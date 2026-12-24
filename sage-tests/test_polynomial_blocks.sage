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
# (several variables: each entry goes into the ring where the blocks meet, so 7 beside GF(7) is 0; and fractions)
x, y = ZZ['x,y'].gens(); A = matrix([[x,7],[1,y]]); B = identity_matrix(GF(7),2)
T("c1", lambda: block_matrix([[A,B]]).list()); T("c2", lambda: [c == 0 for c in block_matrix([[A,B]]).list()]); T("c3", lambda: block_diagonal_matrix(A,B).list()); T("c4", lambda: block_matrix([[B],[A]], subdivide=False).list())
T("c5", lambda: block_matrix([[A, GF(7)(3)]]).list()); T("c6", lambda: block_matrix([[A, B], [matrix([[7/2,x],[1,7]]), 1]])); T("c7", lambda: block_matrix([[matrix([[7,1],[0,14]]), GF(7)['x,y'].gen(1)]]).list())
Z = ('ZZxy',ZZ['x,y'].gens()), ('QQxy',QQ['x,y'].gens()), ('7xy',GF(7)['x,y'].gens()), ('Kxy',QuadraticField(2,'a')['x,y'].gens())
for n, (x, y) in Z:
    T((n,"d1"), lambda: block_matrix([[matrix([[1/x]]), matrix([[y]])]]).list()); T((n,"d2"), lambda: block_diagonal_matrix(matrix([[1/x]]), matrix([[y]])).list()); T((n,"d3"), lambda: matrix([[1/x,y]]).list()); T((n,"d4"), lambda: vector([1/x,y]))
    T((n,"d5"), lambda: block_matrix([[matrix([[1/x, y], [7, x/y]]), x]]).list())
    for m, (u, v) in Z:
        T((n,m,1), lambda: [(c, c == 0) for c in block_matrix([[matrix([[x*y, 7]]), matrix([[u + 7, 14]])]]).list()]); T((n,m,2), lambda: [(c, c == 0) for c in block_matrix([[matrix([[1/x, 7]]), matrix([[v, 14]])]]).list()])
        T((n,m,3), lambda: block_diagonal_matrix(matrix([[x/y]]), matrix([[1/u]])).list()); T((n,m,4), lambda: matrix([[1/x, v], [u, 1/v]]).list())
    for m, w in (('7x',GF(7)['x'].gen()), ('7y',GF(7)['y'].gen()), ('Qx',QQ['x'].gen()), ('Zz',ZZ['z'].gen()), ('Qyz',QQ['y,z'].gen(1)), ('1/2',1/2), ('G7',GF(7)(2)), ('G49',GF(49,'c').gen()), ('5',GF(5)(2)), ('Z4',Zmod(4)(2))):
        T((n,m,1), lambda: [(c, c == 0) for c in block_matrix([[matrix([[x, 7]]), matrix([[w]])]]).list()]); T((n,m,2), lambda: block_diagonal_matrix(matrix([[w]]), matrix([[x, 7]])).list())
T("e1", lambda: block_matrix([[matrix([[QQ['y,z'].gen(0)]]), matrix([[QQ['y,x'].gen(0)]])]]))
u = GF(7)['x'].gen(); X = GF(7)['x,y'].gen()
T("f1", lambda: block_matrix([[matrix([[1/u]]), 1/2]]).list()); T("f2", lambda: matrix([[1/u, 1/2]]).list()); T("f3", lambda: vector([1/2, 1/u])); T("f4", lambda: block_matrix([[matrix([[1/X]]), 1/2]]).list()); T("f5", lambda: vector([1/X, 1/2]))
T("f6", lambda: block_matrix([[matrix([[u]]), 1/2]]))
x = RR['x'].gen()
for n, s in (('AA',AA(2)), ('QQbar',QQbar(I)), ('1/3',1/3)):
    T((n,"g1"), lambda: [c == d for c, d in zip(block_matrix([[matrix([[x, 1]]), matrix([[s]])]]).list(), [x, 1, s])]); T((n,"g2"), lambda: [c == d for c, d in zip(block_diagonal_matrix(matrix([[s]]), matrix([[x]])).list(), [s, 0, 0, x])])
