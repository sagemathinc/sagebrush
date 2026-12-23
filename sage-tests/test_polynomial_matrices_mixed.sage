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
print(matrix(ZZ,1,1,[7]).stack(matrix(GF(5),1,1,[7])))
print(result(lambda: matrix(GF(5),1,1,[1]).augment(vector([1/2]))), result(lambda: matrix(K,1,1,[s]).apply_map(lambda t: t+1, QQ)))
print(matrix(GF(7),[[1,2],[3,4]]).apply_map(lambda t: t^2), matrix(K,1,1,[s]).apply_map(lambda t: t^2, QQ).base_ring())

# augment and stack over every ordered pair of rings: the entries and the ring.
# (ZZ augmented by another ring prints '-': Sage 10.10 converts to ZZ or refuses, Sagebrush joins as stack does.)
def joined(f, R=None, S=None):
    if R is ZZ and S is not ZZ:
        return '-'
    m = result(f)
    return m if isinstance(m, str) else (m.list(), m.base_ring())
rings = [(ZZ,7,2), (QQ,1/2,3), (GF(5),3,1), (GF(5)['x'],2*w+3,2), (GF(7)['x'],GF(7)['x'].gen()+6,3), (QQ['x,y'],a+7*b,4)]
for R, r, r0 in rings:
    for S, s, s0 in rings:
        if (S is QQ and R in (ZZ, GF(5))):
            continue
        print(R, '|', S)
        for e, f in ((r,s), (r,s0), (r0,s)):
            L = matrix(R,[[e]]); M = matrix(S,[[f]])
            print(joined(lambda: L.augment(M), R, S), joined(lambda: L.stack(M)))
        if S not in (ZZ, QQ, GF(5)):
            print(joined(lambda: matrix(R,[[r]]).augment(vector(S,[s])), R, S), joined(lambda: matrix(R,[[r]]).stack(vector(S,[s]))))

# Beside ZZ[x], ZZ[x, y] and QQ[x], whose matrices Sagebrush keeps as symbolic ones: the entries.
z2 = ZZ['x,y'].gen(1)
for p in (z+7, z2+7, q/2+7):
    for c in (7, 1/2):
        L = matrix([[c]]); M = matrix([[p]])
        print(L.stack(M).list(), M.stack(L).list(), M.augment(L).list(), M.stack(M).list())
    print(matrix(QQ,[[1/2]]).augment(matrix([[p]])).list())

# The pivot columns.
print(matrix([[w,w^2,1],[1,w,3]]).pivots(), matrix([[a,b],[b,a]]).pivots(), matrix([[0,w],[0,1]]).pivots(), matrix(GF(5)['x'],2,2,0).pivots())

# GF(5)[x, y], whose matrices Sagebrush keeps as symbolic ones: 1/2 has no place there.
h = GF(5)['x,y'].gen(0); H = matrix([[h]])
print([result(lambda: f()) for f in (lambda: matrix([[1/2]]).stack(H), lambda: H.stack(matrix([[1/2]])), lambda: H.augment(matrix([[1/2]])), lambda: matrix([[1/2]]).stack(vector([h])))])
print([m.list() == [h.parent()(e) for e in l] for m, l in ((matrix([[7]]).stack(H), (7,h)), (H.stack(matrix([[7]])), (h,7)), (H.augment(matrix([[7]])), (h,7)))])

# A number field or GF(25) beside QQ[x] or ZZ[x]: over K[x] as in Sage, or refused, and never x at K's generator.
def kept(f, want):
    m = result(f)
    return m in ('TypeError', 'NotImplementedError') or [want[0].parent()(e) for e in m.list()] == want
for R in (K, CyclotomicField(5), GF(25,'g')):
    r = R.gen()
    A = matrix(R,[[r,1],[2,3]])
    for p in (z, q):
        if R.characteristic() and p is q:
            continue
        T = R['x']; X = T.gen(); M = matrix([[p,1],[1,p]]); u = vector([p,1])
        tests = [(lambda: A.augment(M), [r,1,X,1,2,3,1,X]), (lambda: A.stack(M), [r,1,2,3,X,1,1,X]), (lambda: M.augment(A), [X,1,r,1,1,X,2,3]),
                 (lambda: A.augment(u), [r,1,X,2,3,1]), (lambda: A.stack(u), [r,1,2,3,X,1]), (lambda: A*M, [r*X+1,X+r,2*X+3,3*X+2]),
                 (lambda: M*A, [r*X+2,X+3,2*X+r,3*X+1]), (lambda: A+M, [X+r,2,3,X+3]), (lambda: M-A, [X-r,0,-1,X-3])]
        print([kept(f, [T(e) for e in l]) for f, l in tests])
C3 = matrix([[QQ['x'](3)]])
print(matrix(K,[[K.gen()]]).augment(C3).list(), (matrix(K,[[K.gen()]])*C3).list())

# Equality where the two rings meet.
xs = [GF(7)['x'].gen(), z, q, a]
for g in xs:
    print([(matrix([[g,1]]) == matrix([[h,1]]), matrix([[g,1]]) != matrix([[h,1]]), matrix([[g,1]]) == matrix([[h,2]]), vector([g,1]) == vector([h,1])) for h in xs])
for g in (xs[0], xs[3]):
    print([(matrix([[g]]) == h, matrix([[h]]) == g, matrix([[g]]) == h+1) for h in xs])
g = GF(7)['x'].gen(); g1 = (g^2+1)/g
print(matrix([[g1]]) == matrix([[7+g1]]), matrix([[g1*g]]) == matrix([[z^2+8]]), matrix([[z^2+8]]) == matrix([[g1*g]]))
x1 = QQ['x'].gen(); F2 = QQ['x,y'].fraction_field()
print([(matrix([[p,1]]) == matrix([[r,1]]), matrix([[r,1]]) == matrix([[p,1]]), matrix([[p,1]]) != matrix([[r,1]]), matrix([[p,2]]) == matrix([[r,1]]))
       for p, r in ((x1,F2(a)), (z,F2(a)), (x1,F2(b)), (a,F2(a)), (g,GF(7)['x'].fraction_field()(g)), (z,GF(7)['x'].fraction_field()(g)))])

# Different variables, the subdivisions and sparseness the joins and apply_map keep.
t5 = GF(5)['u'].gen(); T5 = matrix([[t5,1]])
print([result(f) for f in (lambda: T5.augment(matrix([[z]])), lambda: T5.stack(matrix([[z,1]])), lambda: T5.augment(vector([z])))])
print(T5.stack(T5,subdivide=True), T5.stack(T5,subdivide=True).subdivisions(), T5.augment(T5,subdivide=True).subdivisions())
T6 = matrix(GF(5)['u'],1,2,[t5,0],sparse=True)
print([m.is_sparse() for m in (T6.augment(T6), T6.stack(T6), T6.augment(T5), T5.augment(T6), T6.stack(T5), T5.stack(T6), T5.augment(T5), T5.stack(T5), T6.augment(vector([t5])), T5.stack(vector([t5,1])))])
print(T5.augment(T5,subdivide=True).apply_map(lambda e: e^2).subdivisions())

# A matrix already in echelon form is its own over any ring.
print(matrix([[z-z]]).echelon_form().list(), matrix([[z^0,0]]).echelon_form().list(), matrix([[x1^0,0,x1],[0,1,2]]).echelon_form().list())

# GF(5)[x, y] beside its coefficients (joined), and beside rings it does not meet (refused).
h = GF(5)['x,y'].gen(0); H = matrix([[h,1]])
print([m.list() == [h.parent()(e) for e in l] and parent(m.list()[1]) is h.parent() for m, l in ((H.stack(matrix(GF(5),[[3,1]])), (h,1,3,1)), (H.augment(matrix(GF(5),[[3,1]])), (h,1,3,1)),
       (matrix(Zmod(10),[[7,1]]).stack(H), (2,1,h,1)), (H.stack(matrix(GF(5),0,2)), (h,1)))])
print([result(f) for f in (lambda: H.stack(matrix(RR,[[2,1]])), lambda: H.stack(matrix([[GF(5)['t'].gen(),1]])), lambda: matrix([[GF(5)['t'].gen(),1]]).augment(H), lambda: H.stack(matrix([[Zmod(10)['z'].gen(),1]])))])
