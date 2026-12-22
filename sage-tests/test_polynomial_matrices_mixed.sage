# Integer and rational matrices beside polynomial ones, whose ring is inferred
# from the entries, and the sparse and random rows (Sage 10.10).
def result(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__
def shown(m):
    return (m.nrows(), m.ncols(), m.list())
for R, B in ((QQ['x,y'], QQ), (QQ['x,y'], ZZ), (GF(7)['x'], ZZ), (GF(5)['x,y'], ZZ)):
    print(R)
    x = R.gens()[0]; y = R.gens()[-1] if R.ngens() == 2 else x + 1
    P = matrix([[x,y],[y,x]]); M = matrix(B,[[1,2],[3,4]]); I2 = identity_matrix(B,2)
    v = vector([x,y])
    print(shown(M.stack(P)), shown(P.stack(M)), shown(P.augment(M)))
    print(shown(x*M), shown(M*x), shown(x*I2 - M), shown(M - x*I2))
    print(M*v, v*M, P*vector([1,2]), vector([1,2])*P, x*vector([1,2]))
    print(shown(M*P), shown(P*M), shown(M+P), shown(P-M))
    print(result(lambda: matrix(B,[[1,2]]).stack(matrix([[x],[y]]))), shown(matrix(B,[[1,2]]).stack(matrix([[x,y]]))))
    print(shown(M.stack(v)), shown(P.augment(v)), shown(P.stack(v)))
    print(shown(block_matrix([[M,P]])), shown(block_matrix([[M],[P]])))
    if R.characteristic() == 5:
        continue  # (no determinants over GF(5)[x, y] here yet)
    print(P.det(), (x*I2 - M).det(), matrix([[x,x],[y,y]]).det(),
          matrix([[x,y,1],[y,x,2],[1,x*y,3]]).det())
    print(shown(P.rref()), P.rank() if R.ngens() == 1 or B is QQ else 2, P.is_singular(),
          P.is_invertible(), matrix([[x,1],[x-1,1]]).is_invertible(), matrix([[x]]).is_singular())
    print(shown(P.apply_map(lambda e: e^2)))
x, y = QQ['x,y'].gens()
P = matrix([[x,y],[y,x]]); M = matrix(QQ,[[1,2],[3,4]])
print(shown(M.augment(P)), shown(M.augment(vector([x,y]))), shown(identity_matrix(QQ,2).augment(P)))
print(M.augment(P,subdivide=True))
print(M.augment(P).base_ring(), (x*M).base_ring(), (M*vector([x,y])).base_ring())

# The integers: a unit is 1 or -1, and x is none.
x, y = ZZ['x,y'].gens()
P = matrix([[x,y],[y,x]]); M = matrix(ZZ,[[1,2],[3,4]])
# (Sage 10.10 refuses M.augment(P) here, and joins M.stack(P))
print(shown(M.stack(P)), shown(P.augment(M)), shown(x*M), M*vector([x,y]), P.det())
print(shown(P(1,2)), shown(P.subs({x: 1})))
print(shown(P.rref()), shown(matrix([[x]]).rref()), result(lambda: matrix([[x,y],[y,x]]).echelon_form()))

# A sparse entry set to 0, the transpose of a sparse matrix, and a density below 1.
R = GF(7)['u']; u = R.gen()
D = matrix(R,2,2,[u,1,0,u],sparse=True)
D[0,0] = 0
print(D.list(), D.det(), D == matrix(R,2,2,[0,1,0,u]), D.nonzero_positions())
print(D.transpose().is_sparse(), D.transpose().list(), matrix(R,2,2,[u,1,0,u]).transpose().is_sparse())
set_random_seed(7)
r = random_matrix(R,40,density=0.1)
print(0 < sum(1 for e in r.list() if e != 0) < 400)

# Two polynomial rings: into the one that takes the other's elements.
z = ZZ['x'].gen(); Zm = matrix([[1,z],[3,4]]); zv = vector([1,z])
q = QQ['x'].gen(); Qm = matrix([[1,q/2],[3,4]]); qv = vector([1,q/2])
a, b = QQ['x,y'].gens(); A = matrix([[a,b],[b,a]]); av = vector([a,b])
w = GF(5)['x'].gen(); W = matrix([[1,w],[w,4]]); wv = vector([1,w])
for M, v, N, u in ((A,av,Zm,zv), (A,av,Qm,qv), (W,wv,Zm,zv)):
    print(shown(M*N), shown(N*M), shown(M+N), shown(M-N))
    print(shown(M.augment(N)), shown(M.stack(N)), shown(M.augment(u)), shown(M.stack(u)))
    print(M*u, u*M, N*v, v*N, shown(N[0,1]*M), shown(M*N[0,1]))

# Rings other than polynomial ones: the join's ring and values.
K.<s> = QuadraticField(2)
print(matrix(GF(25,'g'),1,1,[1]).augment(vector(GF(5),[2])), matrix(CC,1,1,[1]).stack(vector(QQbar,[1/2])))
print(matrix([[pi]]).augment(vector(RealField(100),[3])), matrix(RR,1,1,[2]).stack(vector([pi])))
print(matrix(ZZ,1,1,[7]).augment(matrix(GF(5),1,1,[7])), matrix(ZZ,1,1,[7]).stack(matrix(GF(5),1,1,[7])))
print(result(lambda: matrix(GF(5),1,1,[1]).augment(vector([1/2]))), result(lambda: matrix(K,1,1,[s]).apply_map(lambda t: t+1, QQ)))
print(matrix(GF(7),[[1,2],[3,4]]).apply_map(lambda t: t^2), matrix(K,1,1,[s]).apply_map(lambda t: t^2, QQ).base_ring())
